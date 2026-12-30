package agentgraph

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

const storeSchemaVersion = 2

const storeSchemaSQL = `
CREATE TABLE IF NOT EXISTS graph_sessions (
	id                 TEXT PRIMARY KEY,
	source             TEXT NOT NULL,
	native_session_id  TEXT NOT NULL,
	parent_session_id  TEXT NOT NULL DEFAULT '',
	delegation_depth   INTEGER NOT NULL DEFAULT 0,
	title              TEXT NOT NULL,
	cwd                TEXT NOT NULL DEFAULT '',
	host_id            TEXT NOT NULL DEFAULT '',
	status             TEXT NOT NULL,
	started_at_ms      INTEGER NOT NULL,
	ended_at_ms        INTEGER NOT NULL DEFAULT 0,
	turn_count         INTEGER NOT NULL DEFAULT 0,
	step_count         INTEGER NOT NULL DEFAULT 0,
	event_count        INTEGER NOT NULL DEFAULT 0,
	input_tokens       INTEGER NOT NULL DEFAULT 0,
	output_tokens      INTEGER NOT NULL DEFAULT 0,
	cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
	updated_at_ms      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_sessions_started ON graph_sessions(started_at_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_graph_sessions_parent  ON graph_sessions(parent_session_id);

CREATE TABLE IF NOT EXISTS graph_events (
	id                 INTEGER PRIMARY KEY AUTOINCREMENT,
	dedup_key          TEXT NOT NULL UNIQUE,
	session_id         TEXT NOT NULL REFERENCES graph_sessions(id) ON DELETE CASCADE,
	event_type         TEXT NOT NULL,
	turn_num           INTEGER NOT NULL DEFAULT 1,
	step_num           INTEGER NOT NULL DEFAULT 0,
	tool_name          TEXT NOT NULL DEFAULT '',
	tool_call_id       TEXT NOT NULL DEFAULT '',
	status             TEXT NOT NULL DEFAULT 'SUCCESS',
	duration_ms        INTEGER NOT NULL DEFAULT -1,
	exit_code          INTEGER,
	target_path        TEXT NOT NULL DEFAULT '',
	command_raw        TEXT NOT NULL DEFAULT '',
	summary            TEXT NOT NULL DEFAULT '',
	stdout_preview     TEXT NOT NULL DEFAULT '',
	spawned_session_id TEXT NOT NULL DEFAULT '',
	input_tokens       INTEGER NOT NULL DEFAULT 0,
	output_tokens      INTEGER NOT NULL DEFAULT 0,
	cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
	occurred_at_ms     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_events_session ON graph_events(session_id, occurred_at_ms ASC, id ASC);

CREATE TABLE IF NOT EXISTS graph_hidden_sessions (
	session_id   TEXT PRIMARY KEY,
	hidden_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS graph_pinned_sync (
	session_id  TEXT PRIMARY KEY,
	added_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS graph_prefs (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
`

// Store manages the local SQLite database agent-graph.db.
type Store struct {
	mu            sync.Mutex
	db            *sql.DB
	redactEnabled bool
}

// OpenStore opens or initializes agent-graph.db at path with owner-only permissions.
func OpenStore(path string) (*Store, error) {
	if path == "" || strings.ContainsAny(path, "?#") {
		return nil, errors.New("agentgraph: invalid database path")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("agentgraph: mkdir: %w", err)
	}
	f, err := os.OpenFile(path, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, fmt.Errorf("agentgraph: create db: %w", err)
	}
	_ = f.Close()

	dsn := path + "?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=journal_mode(DELETE)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("agentgraph: sql open: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)

	s := &Store{db: db, redactEnabled: true}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) migrate() error {
	var ver int
	if err := s.db.QueryRow(`PRAGMA user_version`).Scan(&ver); err != nil {
		return fmt.Errorf("agentgraph: read user_version: %w", err)
	}
	if ver < storeSchemaVersion {
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(storeSchemaSQL); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("agentgraph: schema init: %w", err)
		}
		if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, storeSchemaVersion)); err != nil {
			_ = tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// SetRedactEnabled controls whether command/output/summary fields are redacted before persistence.
func (s *Store) SetRedactEnabled(enabled bool) {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.redactEnabled = enabled
	s.mu.Unlock()
}

// Close closes the underlying SQLite handle.
func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return nil
	}
	err := s.db.Close()
	s.db = nil
	return err
}

// UpsertSessionBundle idempotently writes a session and its events in a single transaction,
// calibrating turn, step, event, and token totals from persisted events.
func (s *Store) UpsertSessionBundle(sess Session, events []Event) (bool, error) {
	if s == nil || sess.ID == "" {
		return false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return false, errors.New("agentgraph: store closed")
	}

	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	var hiddenMarker int
	if tx.QueryRow(`SELECT 1 FROM graph_hidden_sessions WHERE session_id = ?`, sess.ID).Scan(&hiddenMarker) == nil {
		return false, nil
	}
	if sess.ParentSessionID != "" {
		if tx.QueryRow(`SELECT 1 FROM graph_hidden_sessions WHERE session_id = ?`, sess.ParentSessionID).Scan(&hiddenMarker) == nil {
			return false, nil
		}
	}

	var prevTitle, prevStatus, prevParent, prevCwd string
	var prevEvents int
	hasPrev := false
	err = tx.QueryRow(`SELECT title, status, parent_session_id, cwd, event_count FROM graph_sessions WHERE id = ?`, sess.ID).
		Scan(&prevTitle, &prevStatus, &prevParent, &prevCwd, &prevEvents)
	if err == nil {
		hasPrev = true
	} else if !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}

	title := sess.Title
	if s.redactEnabled {
		title = RedactSecrets(title)
	}
	_, err = tx.Exec(`
		INSERT INTO graph_sessions (
			id, source, native_session_id, parent_session_id, delegation_depth,
			title, cwd, host_id, status, started_at_ms, ended_at_ms, updated_at_ms
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			parent_session_id = CASE WHEN excluded.parent_session_id <> '' THEN excluded.parent_session_id ELSE graph_sessions.parent_session_id END,
			delegation_depth  = CASE WHEN excluded.delegation_depth > 0 THEN excluded.delegation_depth ELSE graph_sessions.delegation_depth END,
			title             = CASE WHEN excluded.title <> '' THEN excluded.title ELSE graph_sessions.title END,
			cwd               = CASE WHEN excluded.cwd <> '' THEN excluded.cwd ELSE graph_sessions.cwd END,
			host_id           = CASE WHEN excluded.host_id <> '' THEN excluded.host_id ELSE graph_sessions.host_id END,
			status            = excluded.status,
			started_at_ms     = CASE WHEN excluded.started_at_ms > 0 AND (graph_sessions.started_at_ms = 0 OR excluded.started_at_ms < graph_sessions.started_at_ms) THEN excluded.started_at_ms ELSE graph_sessions.started_at_ms END,
			ended_at_ms       = CASE WHEN excluded.ended_at_ms > graph_sessions.ended_at_ms THEN excluded.ended_at_ms ELSE graph_sessions.ended_at_ms END,
			updated_at_ms     = excluded.updated_at_ms
	`,
		sess.ID, string(sess.Source), sess.NativeSessionID, sess.ParentSessionID, sess.DelegationDepth,
		title, sess.Cwd, sess.HostID, sess.Status, sess.StartedAtMs, sess.EndedAtMs, sess.UpdatedAtMs,
	)
	if err != nil {
		return false, err
	}

	if len(events) > 0 {
		stmt, err := tx.Prepare(`
			INSERT INTO graph_events (
				dedup_key, session_id, event_type, turn_num, step_num,
				tool_name, tool_call_id, status, duration_ms, exit_code,
				target_path, command_raw, summary, stdout_preview, spawned_session_id,
				input_tokens, output_tokens, cache_read_tokens, occurred_at_ms
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(dedup_key) DO UPDATE SET
				status             = excluded.status,
				duration_ms        = CASE WHEN excluded.duration_ms >= 0 THEN excluded.duration_ms ELSE graph_events.duration_ms END,
				exit_code          = COALESCE(excluded.exit_code, graph_events.exit_code),
				target_path        = CASE WHEN excluded.target_path <> '' THEN excluded.target_path ELSE graph_events.target_path END,
				command_raw        = CASE WHEN excluded.command_raw <> '' THEN excluded.command_raw ELSE graph_events.command_raw END,
				summary            = CASE WHEN excluded.summary <> '' THEN excluded.summary ELSE graph_events.summary END,
				stdout_preview     = CASE WHEN excluded.stdout_preview <> '' THEN excluded.stdout_preview ELSE graph_events.stdout_preview END,
				spawned_session_id = CASE WHEN excluded.spawned_session_id <> '' THEN excluded.spawned_session_id ELSE graph_events.spawned_session_id END,
				input_tokens       = MAX(graph_events.input_tokens, excluded.input_tokens),
				output_tokens      = MAX(graph_events.output_tokens, excluded.output_tokens),
				cache_read_tokens  = MAX(graph_events.cache_read_tokens, excluded.cache_read_tokens)
		`)
		if err != nil {
			return false, err
		}
		for _, ev := range events {
			var exitVal any
			if ev.ExitCode != nil {
				exitVal = *ev.ExitCode
			}
			cmdRaw := ev.CommandRaw
			summary := ev.Summary
			stdoutPreview := ev.StdoutPreview
			if s.redactEnabled {
				cmdRaw = RedactSecrets(cmdRaw)
				summary = RedactSecrets(summary)
				stdoutPreview = RedactSecrets(stdoutPreview)
			}
			if _, err := stmt.Exec(
				ev.DedupKey, sess.ID, ev.EventType, ev.TurnNum, ev.StepNum,
				ev.ToolName, ev.ToolCallID, ev.Status, ev.DurationMs, exitVal,
				ev.TargetPath, cmdRaw, summary, stdoutPreview, ev.SpawnedSessionID,
				ev.InputTokens, ev.OutputTokens, ev.CacheReadTokens, ev.OccurredAtMs,
			); err != nil {
				_ = stmt.Close()
				return false, err
			}
		}
		_ = stmt.Close()
	}

	var maxTurn, toolCalls, totalEvents, inTok, outTok, cacheTok int
	err = tx.QueryRow(`
		SELECT
			COALESCE(MAX(turn_num), 0),
			COALESCE(SUM(CASE WHEN event_type = 'TOOL_CALL' THEN 1 ELSE 0 END), 0),
			COUNT(*),
			COALESCE(SUM(input_tokens), 0),
			COALESCE(SUM(output_tokens), 0),
			COALESCE(SUM(cache_read_tokens), 0)
		FROM graph_events
		WHERE session_id = ?
	`, sess.ID).Scan(&maxTurn, &toolCalls, &totalEvents, &inTok, &outTok, &cacheTok)
	if err != nil {
		return false, err
	}
	if maxTurn == 0 && totalEvents > 0 {
		maxTurn = 1
	}

	if _, err := tx.Exec(`
		UPDATE graph_sessions
		SET turn_count = ?, step_count = ?, event_count = ?,
		    input_tokens = ?, output_tokens = ?, cache_read_tokens = ?
		WHERE id = ?
	`, maxTurn, toolCalls, totalEvents, inTok, outTok, cacheTok, sess.ID); err != nil {
		return false, err
	}

	if err := tx.Commit(); err != nil {
		return false, err
	}
	changed := !hasPrev || prevTitle != sess.Title || prevStatus != sess.Status ||
		prevParent != sess.ParentSessionID || prevCwd != sess.Cwd || prevEvents != totalEvents
	return changed, nil
}

// PersistedStamp summarizes a stored session's freshness for fast cold-start skip checks.
type PersistedStamp struct {
	UpdatedAtMs int64
	Status      string
	Title       string
	ParentID    string
	EventCount  int
}

// LoadPersistedStamps returns stored session metadata for source so unchanged finished
// sessions do not need to be re-decompressed and re-inserted on every cold app launch.
func (s *Store) LoadPersistedStamps(source Source) map[string]PersistedStamp {
	out := make(map[string]PersistedStamp)
	if s == nil {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return out
	}
	rows, err := s.db.Query(`
		SELECT native_session_id, updated_at_ms, status, title, parent_session_id, event_count
		FROM graph_sessions
		WHERE source = ?
	`, string(source))
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var nid string
		var ps PersistedStamp
		if rows.Scan(&nid, &ps.UpdatedAtMs, &ps.Status, &ps.Title, &ps.ParentID, &ps.EventCount) == nil && nid != "" {
			out[nid] = ps
		}
	}
	return out
}

// ExistingSessionIDSet returns all session IDs currently stored in graph_sessions.
func (s *Store) ExistingSessionIDSet() map[string]bool {
	out := make(map[string]bool)
	if s == nil {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return out
	}
	rows, err := s.db.Query(`SELECT id FROM graph_sessions`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil && id != "" {
			out[id] = true
		}
	}
	return out
}

// ManualSyncOnly reports whether background sync is restricted to user-selected sessions.
func (s *Store) ManualSyncOnly() bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return false
	}
	var val string
	if s.db.QueryRow(`SELECT value FROM graph_prefs WHERE key = 'manual_sync_only'`).Scan(&val) != nil {
		return false
	}
	return val == "1"
}

// SyncAllAgents reports whether syncing all local agent runtimes is enabled.
// When the preference has not been saved yet, defaultVal is returned.
func (s *Store) SyncAllAgents(defaultVal bool) bool {
	if s == nil {
		return defaultVal
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return defaultVal
	}
	var val string
	if s.db.QueryRow(`SELECT value FROM graph_prefs WHERE key = 'sync_all_agents'`).Scan(&val) != nil {
		return defaultVal
	}
	return val == "1"
}

// SetSyncAllAgents persists whether to sync all local agent runtimes.
func (s *Store) SetSyncAllAgents(enabled bool) error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return errors.New("agentgraph: store closed")
	}
	val := "0"
	if enabled {
		val = "1"
	}
	_, err := s.db.Exec(`
		INSERT INTO graph_prefs(key, value) VALUES('sync_all_agents', ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value
	`, val)
	return err
}

// HasRunningSessions reports whether any persisted session is currently RUNNING.
func (s *Store) HasRunningSessions() bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return false
	}
	var exists int
	if s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM graph_sessions WHERE status = ?)`, StatusRunning).Scan(&exists) != nil {
		return false
	}
	return exists == 1
}

// PruneOldSessions deletes expired or excess top-level sessions (and their descendants)
// while protecting RUNNING and pinned sessions. It does NOT mark deleted rows as hidden
// so users can revisit them if they raise retention limits later.
func (s *Store) PruneOldSessions(retentionDays, maxSessions int) (int, error) {
	if s == nil || (retentionDays <= 0 && maxSessions <= 0) {
		return 0, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return 0, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	protected := make(map[string]bool)
	if rows, rErr := tx.Query(`SELECT session_id FROM graph_pinned_sync`); rErr == nil {
		for rows.Next() {
			var sid string
			if rows.Scan(&sid) == nil && sid != "" {
				protected[sid] = true
			}
		}
		_ = rows.Close()
	}
	if rows, rErr := tx.Query(`SELECT id FROM graph_sessions WHERE status = ?`, StatusRunning); rErr == nil {
		for rows.Next() {
			var sid string
			if rows.Scan(&sid) == nil && sid != "" {
				protected[sid] = true
			}
		}
		_ = rows.Close()
	}

	type rootInfo struct {
		id          string
		updatedAtMs int64
	}
	var roots []rootInfo
	rows, err := tx.Query(`
		SELECT id, CASE WHEN updated_at_ms > started_at_ms THEN updated_at_ms ELSE started_at_ms END AS ts
		FROM graph_sessions
		WHERE parent_session_id = '' OR NOT EXISTS (SELECT 1 FROM graph_sessions p WHERE p.id = graph_sessions.parent_session_id)
		ORDER BY ts DESC, id DESC
	`)
	if err != nil {
		return 0, err
	}
	for rows.Next() {
		var ri rootInfo
		if rows.Scan(&ri.id, &ri.updatedAtMs) == nil && ri.id != "" {
			roots = append(roots, ri)
		}
	}
	_ = rows.Close()

	toDelete := make(map[string]bool)
	cutoffMs := int64(0)
	if retentionDays > 0 {
		cutoffMs = time.Now().Add(-time.Duration(retentionDays) * 24 * time.Hour).UnixMilli()
	}

	kept := 0
	for _, ri := range roots {
		if protected[ri.id] {
			kept++
			continue
		}
		expired := cutoffMs > 0 && ri.updatedAtMs > 0 && ri.updatedAtMs < cutoffMs
		excess := maxSessions > 0 && kept >= maxSessions
		if expired || excess {
			toDelete[ri.id] = true
			continue
		}
		kept++
	}

	if len(toDelete) == 0 {
		return 0, nil
	}

	pruned := 0
	for rootID := range toDelete {
		family := s.collectDescendantSessionIDsTx(tx, rootID)
		skip := false
		for _, sid := range family {
			if protected[sid] {
				skip = true
				break
			}
		}
		if skip {
			continue
		}
		for _, sid := range family {
			if _, err := tx.Exec(`DELETE FROM graph_sessions WHERE id = ?`, sid); err != nil {
				return 0, err
			}
		}
		pruned++
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return pruned, nil
}

// MaybeVacuum runs VACUUM when enough rows were pruned or the DB exceeded 64 MiB
// and has not been vacuumed within the last 24 hours.
func (s *Store) MaybeVacuum(pruned int, dbPath string) error {
	if s == nil {
		return nil
	}
	const bigDBBytes = 64 * 1024 * 1024
	const vacuumCooldownMs = int64(24 * 60 * 60 * 1000)

	shouldVacuum := pruned >= 5
	nowMs := time.Now().UnixMilli()

	s.mu.Lock()
	if s.db == nil {
		s.mu.Unlock()
		return nil
	}
	if !shouldVacuum && dbPath != "" {
		if info, err := os.Stat(dbPath); err == nil && info.Size() > bigDBBytes {
			var lastStr string
			_ = s.db.QueryRow(`SELECT value FROM graph_prefs WHERE key = 'last_vacuum_ms'`).Scan(&lastStr)
			var lastMs int64
			_, _ = fmt.Sscanf(lastStr, "%d", &lastMs)
			if nowMs-lastMs > vacuumCooldownMs {
				shouldVacuum = true
			}
		}
	}
	if !shouldVacuum {
		s.mu.Unlock()
		return nil
	}
	_, err := s.db.Exec(`VACUUM`)
	if err == nil {
		_, _ = s.db.Exec(`
			INSERT INTO graph_prefs(key, value) VALUES('last_vacuum_ms', ?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value
		`, fmt.Sprintf("%d", nowMs))
	}
	s.mu.Unlock()
	return err
}

// SessionContentSignature returns a lightweight fingerprint of a session family
// (root + descendants) so unchanged graphs can skip full BuildGraph + Layout.
func (s *Store) SessionContentSignature(sessionID string) (string, error) {
	if s == nil || sessionID == "" {
		return "", errors.New("agentgraph: invalid session id")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return "", errors.New("agentgraph: store closed")
	}

	rootID := sessionID
	for i := 0; i < 8; i++ {
		var parent string
		if err := s.db.QueryRow(`SELECT parent_session_id FROM graph_sessions WHERE id = ?`, rootID).Scan(&parent); err != nil {
			if errors.Is(err, sql.ErrNoRows) && i == 0 {
				return "", err
			}
			break
		}
		if parent == "" {
			break
		}
		var exists int
		if s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM graph_sessions WHERE id = ?)`, parent).Scan(&exists) != nil || exists == 0 {
			break
		}
		rootID = parent
	}

	seen := map[string]bool{rootID: true}
	queue := []string{rootID}
	var b strings.Builder
	for len(queue) > 0 && len(seen) < 128 {
		cur := queue[0]
		queue = queue[1:]

		var status string
		var evCount int
		var updMs int64
		if err := s.db.QueryRow(`SELECT status, event_count, updated_at_ms FROM graph_sessions WHERE id = ?`, cur).Scan(&status, &evCount, &updMs); err == nil {
			fmt.Fprintf(&b, "%s|%s|%d|%d;", cur, status, evCount, updMs)
		}
		if rows, err := s.db.Query(`SELECT id FROM graph_sessions WHERE parent_session_id = ? ORDER BY id ASC`, cur); err == nil {
			for rows.Next() {
				var cid string
				if rows.Scan(&cid) == nil && cid != "" && !seen[cid] {
					seen[cid] = true
					queue = append(queue, cid)
				}
			}
			_ = rows.Close()
		}
	}
	return b.String(), nil
}

// PinnedSyncIDs returns the set of explicitly selected root session IDs.
func (s *Store) PinnedSyncIDs() map[string]bool {
	out := make(map[string]bool)
	if s == nil {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return out
	}
	rows, err := s.db.Query(`SELECT session_id FROM graph_pinned_sync`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil && id != "" {
			out[id] = true
		}
	}
	return out
}

// DeleteSession removes a session (and all of its descendant subagent sessions) from
// agent-graph.db and records them in graph_hidden_sessions so auto-sync will not
// resurrect them unless the user explicitly re-selects them later.
func (s *Store) DeleteSession(sessionID string) error {
	if s == nil || sessionID == "" {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return errors.New("agentgraph: store closed")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := s.deleteSessionTreeTx(tx, sessionID, time.Now().UnixMilli()); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) deleteSessionTreeTx(tx *sql.Tx, rootID string, nowMs int64) error {
	family := s.collectDescendantSessionIDsTx(tx, rootID)
	for _, sid := range family {
		if _, err := tx.Exec(`INSERT INTO graph_hidden_sessions (session_id, hidden_at_ms) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET hidden_at_ms = excluded.hidden_at_ms`, sid, nowMs); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM graph_pinned_sync WHERE session_id = ?`, sid); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM graph_sessions WHERE id = ?`, sid); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) collectDescendantSessionIDsTx(tx *sql.Tx, rootID string) []string {
	seen := map[string]bool{rootID: true}
	queue := []string{rootID}
	out := make([]string, 0, 8)
	for len(queue) > 0 && len(out) < 128 {
		cur := queue[0]
		queue = queue[1:]
		out = append(out, cur)

		if rows, err := tx.Query(`SELECT id FROM graph_sessions WHERE parent_session_id = ?`, cur); err == nil {
			for rows.Next() {
				var cid string
				if rows.Scan(&cid) == nil && cid != "" && !seen[cid] {
					seen[cid] = true
					queue = append(queue, cid)
				}
			}
			_ = rows.Close()
		}
		if rows, err := tx.Query(`SELECT DISTINCT spawned_session_id FROM graph_events WHERE session_id = ? AND spawned_session_id != ''`, cur); err == nil {
			for rows.Next() {
				var raw string
				if rows.Scan(&raw) == nil && raw != "" {
					cid := qualifyChildSessionID(cur, raw)
					if !seen[cid] {
						seen[cid] = true
						queue = append(queue, cid)
					}
				}
			}
			_ = rows.Close()
		}
	}
	return out
}

// ApplySelectiveSyncPlan persists the user's selective sync choices: selectedIDs are
// unhidden and pinned, unselected candidate IDs are hidden and removed from the graph,
// and manualOnly controls whether background auto-sync ignores unselected sessions.
func (s *Store) ApplySelectiveSyncPlan(selectedIDs, unselectedIDs []string, manualOnly bool) error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return errors.New("agentgraph: store closed")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	nowMs := time.Now().UnixMilli()
	prefVal := "0"
	if manualOnly {
		prefVal = "1"
	}
	if _, err := tx.Exec(`INSERT INTO graph_prefs (key, value) VALUES ('manual_sync_only', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, prefVal); err != nil {
		return err
	}

	for _, sid := range selectedIDs {
		if sid == "" {
			continue
		}
		if _, err := tx.Exec(`DELETE FROM graph_hidden_sessions WHERE session_id = ?`, sid); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM graph_hidden_sessions WHERE session_id IN (SELECT id FROM graph_sessions WHERE parent_session_id = ?)`, sid); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO graph_pinned_sync (session_id, added_at_ms) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET added_at_ms = excluded.added_at_ms`, sid, nowMs); err != nil {
			return err
		}
	}

	for _, sid := range unselectedIDs {
		if sid == "" {
			continue
		}
		if err := s.deleteSessionTreeTx(tx, sid, nowMs); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// ListSessions returns sessions matching source and optional search text, newest first.
func (s *Store) ListSessions(source Source, search string, limit int) ([]Session, error) {
	if s == nil {
		return nil, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return nil, nil
	}
	if limit <= 0 {
		limit = 200
	}

	var clauses []string
	var args []any
	if source != SourceAll {
		clauses = append(clauses, "graph_sessions.source = ?")
		args = append(args, string(source))
	}
	q := strings.TrimSpace(search)
	if q != "" {
		like := "%" + strings.ToLower(q) + "%"
		clauses = append(clauses, "(LOWER(graph_sessions.title) LIKE ? OR LOWER(graph_sessions.cwd) LIKE ? OR LOWER(graph_sessions.native_session_id) LIKE ?)")
		args = append(args, like, like, like)
	} else {
		// Default session list shows root/top-level conversations cleanly without subagent clutter;
		// subagents are rendered directly inside their parent session's tree!
		clauses = append(clauses, "(graph_sessions.parent_session_id = '' OR NOT EXISTS (SELECT 1 FROM graph_sessions p WHERE p.id = graph_sessions.parent_session_id))")
	}
	whereSQL := ""
	if len(clauses) > 0 {
		whereSQL = "WHERE " + strings.Join(clauses, " AND ")
	}
	args = append(args, limit)

	rows, err := s.db.Query(`
		SELECT
			graph_sessions.id, graph_sessions.source, graph_sessions.native_session_id,
			graph_sessions.parent_session_id, graph_sessions.delegation_depth,
			graph_sessions.title, graph_sessions.cwd, graph_sessions.host_id, graph_sessions.status,
			graph_sessions.started_at_ms, graph_sessions.ended_at_ms,
			graph_sessions.turn_count, graph_sessions.step_count, graph_sessions.event_count,
			(SELECT COUNT(*) FROM graph_sessions c WHERE c.parent_session_id = graph_sessions.id) AS subagent_count,
			graph_sessions.input_tokens, graph_sessions.output_tokens, graph_sessions.cache_read_tokens,
			graph_sessions.updated_at_ms
		FROM graph_sessions
		`+whereSQL+`
		ORDER BY
			CASE WHEN graph_sessions.status = 'RUNNING' THEN 0 ELSE 1 END ASC,
			CASE WHEN graph_sessions.updated_at_ms > graph_sessions.started_at_ms THEN graph_sessions.updated_at_ms ELSE graph_sessions.started_at_ms END DESC,
			graph_sessions.id DESC
		LIMIT ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Session
	for rows.Next() {
		var item Session
		var src string
		if err := rows.Scan(
			&item.ID, &src, &item.NativeSessionID, &item.ParentSessionID, &item.DelegationDepth,
			&item.Title, &item.Cwd, &item.HostID, &item.Status, &item.StartedAtMs, &item.EndedAtMs,
			&item.TurnCount, &item.StepCount, &item.EventCount, &item.SubagentCount,
			&item.InputTokens, &item.OutputTokens, &item.CacheReadTokens, &item.UpdatedAtMs,
		); err != nil {
			return nil, err
		}
		item.Source = Source(src)
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Roll up descendant subagent counts, active RUNNING states, and latest update timestamps
	// onto parent sessions so a root session paused waiting on a running subagent reflects
	// its live running status in both the left session list and top-right summary badge.
	if len(out) > 0 {
		type childMeta struct {
			id          string
			parentID    string
			status      string
			updatedAtMs int64
		}
		childrenByParent := make(map[string][]childMeta)
		childByID := make(map[string]childMeta)
		cRows, cErr := s.db.Query(`
			SELECT id, parent_session_id, status, CASE WHEN updated_at_ms > started_at_ms THEN updated_at_ms ELSE started_at_ms END
			FROM graph_sessions
		`)
		if cErr == nil {
			for cRows.Next() {
				var cm childMeta
				if cRows.Scan(&cm.id, &cm.parentID, &cm.status, &cm.updatedAtMs) == nil && cm.id != "" {
					childByID[cm.id] = cm
					if cm.parentID != "" {
						childrenByParent[cm.parentID] = append(childrenByParent[cm.parentID], cm)
					}
				}
			}
			_ = cRows.Close()
		}

		// Also include spawn links from graph_events for subagents without parent_session_id set
		sRows, sErr := s.db.Query(`
			SELECT DISTINCT session_id, spawned_session_id
			FROM graph_events
			WHERE spawned_session_id != ''
		`)
		if sErr == nil {
			for sRows.Next() {
				var pID, rawSpawn string
				if sRows.Scan(&pID, &rawSpawn) == nil && pID != "" && rawSpawn != "" {
					candID := qualifyChildSessionID(pID, rawSpawn)
					if cm, exists := childByID[candID]; exists && cm.parentID == "" {
						cm.parentID = pID
						childrenByParent[pID] = append(childrenByParent[pID], cm)
					}
				}
			}
			_ = sRows.Close()
		}

		for idx := range out {
			rootID := out[idx].ID
			visited := map[string]bool{rootID: true}
			queue := make([]childMeta, 0, len(childrenByParent[rootID]))
			for _, ch := range childrenByParent[rootID] {
				if !visited[ch.id] {
					visited[ch.id] = true
					queue = append(queue, ch)
				}
			}
			totalDesc := 0
			runningDesc := 0
			maxUpd := out[idx].UpdatedAtMs
			for len(queue) > 0 {
				cur := queue[0]
				queue = queue[1:]
				totalDesc++
				if strings.EqualFold(cur.status, StatusRunning) {
					runningDesc++
				}
				if cur.updatedAtMs > maxUpd {
					maxUpd = cur.updatedAtMs
				}
				for _, gc := range childrenByParent[cur.id] {
					if !visited[gc.id] {
						visited[gc.id] = true
						queue = append(queue, gc)
					}
				}
			}
			if totalDesc > out[idx].SubagentCount {
				out[idx].SubagentCount = totalDesc
			}
			out[idx].RunningSubagentCount = runningDesc
			if maxUpd > out[idx].UpdatedAtMs {
				out[idx].UpdatedAtMs = maxUpd
			}
			if runningDesc > 0 && !strings.EqualFold(out[idx].Status, StatusRunning) {
				out[idx].Status = StatusRunning
			}
		}

		sort.SliceStable(out, func(i, j int) bool {
			ri := strings.EqualFold(out[i].Status, StatusRunning)
			rj := strings.EqualFold(out[j].Status, StatusRunning)
			if ri != rj {
				return ri
			}
			ti := max(out[i].UpdatedAtMs, out[i].StartedAtMs)
			tj := max(out[j].UpdatedAtMs, out[j].StartedAtMs)
			if ti != tj {
				return ti > tj
			}
			return out[i].ID > out[j].ID
		})
	}
	return out, nil
}

func (s *Store) getSessionLocked(id string) (Session, bool) {
	var item Session
	var src string
	err := s.db.QueryRow(`
		SELECT
			id, source, native_session_id, parent_session_id, delegation_depth,
			title, cwd, host_id, status, started_at_ms, ended_at_ms,
			turn_count, step_count, event_count,
			input_tokens, output_tokens, cache_read_tokens, updated_at_ms
		FROM graph_sessions
		WHERE id = ?
	`, id).Scan(
		&item.ID, &src, &item.NativeSessionID, &item.ParentSessionID, &item.DelegationDepth,
		&item.Title, &item.Cwd, &item.HostID, &item.Status, &item.StartedAtMs, &item.EndedAtMs,
		&item.TurnCount, &item.StepCount, &item.EventCount,
		&item.InputTokens, &item.OutputTokens, &item.CacheReadTokens, &item.UpdatedAtMs,
	)
	if err != nil {
		return Session{}, false
	}
	item.Source = Source(src)
	return item, true
}

// BuildGraph assembles the complete multi-level SessionGraph for targetSessionID.
// When targetSessionID is a subagent whose parent is present in the store, it loads
// the full parent-child tree from the root session and returns focusNodeID pointing
// at the clicked subagent's SESSION card.
func (s *Store) BuildGraph(targetSessionID string) (SessionGraph, string, error) {
	if s == nil || targetSessionID == "" {
		return SessionGraph{}, "", nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return SessionGraph{}, "", nil
	}

	targetSess, ok := s.getSessionLocked(targetSessionID)
	if !ok {
		return SessionGraph{}, "", nil
	}

	// 1. Walk up parent_session_id to find the root session of the family.
	rootSess := targetSess
	seenUp := map[string]bool{rootSess.ID: true}
	for hops := 0; hops < 8 && rootSess.ParentSessionID != ""; hops++ {
		if seenUp[rootSess.ParentSessionID] {
			break
		}
		parent, exists := s.getSessionLocked(rootSess.ParentSessionID)
		if !exists {
			break
		}
		seenUp[parent.ID] = true
		rootSess = parent
	}

	// 2. Discover all sessions in the tree (via parent_session_id and spawned_session_id).
	family := map[string]Session{rootSess.ID: rootSess}
	queue := []string{rootSess.ID}
	eventsBySess := make(map[string][]Event)

	for len(queue) > 0 && len(family) < 64 {
		curID := queue[0]
		queue = queue[1:]

		// Load events for curID
		evs, err := s.loadEventsLocked(curID)
		if err == nil {
			eventsBySess[curID] = evs
			for _, ev := range evs {
				if ev.SpawnedSessionID == "" {
					continue
				}
				candID := qualifyChildSessionID(curID, ev.SpawnedSessionID)
				if _, already := family[candID]; !already {
					if child, exists := s.getSessionLocked(candID); exists {
						if child.ParentSessionID == "" {
							child.ParentSessionID = curID
						}
						if child.DelegationDepth <= family[curID].DelegationDepth {
							child.DelegationDepth = family[curID].DelegationDepth + 1
						}
						family[candID] = child
						queue = append(queue, candID)
					}
				}
			}
		}

		// Load direct children from graph_sessions
		rows, err := s.db.Query(`SELECT id FROM graph_sessions WHERE parent_session_id = ? ORDER BY started_at_ms ASC`, curID)
		if err == nil {
			var childIDs []string
			for rows.Next() {
				var cid string
				if rows.Scan(&cid) == nil && cid != "" {
					childIDs = append(childIDs, cid)
				}
			}
			_ = rows.Close()
			for _, cid := range childIDs {
				if _, already := family[cid]; !already {
					if child, exists := s.getSessionLocked(cid); exists {
						if child.DelegationDepth <= family[curID].DelegationDepth {
							child.DelegationDepth = family[curID].DelegationDepth + 1
						}
						family[cid] = child
						queue = append(queue, cid)
					}
				}
			}
		}
	}

	// Sort sessions in deterministic topological / chronological order (root first).
	orderedSessions := make([]Session, 0, len(family))
	orderedSessions = append(orderedSessions, rootSess)
	var others []Session
	for id, sess := range family {
		if id != rootSess.ID {
			others = append(others, sess)
		}
	}
	sort.Slice(others, func(i, j int) bool {
		if others[i].DelegationDepth != others[j].DelegationDepth {
			return others[i].DelegationDepth < others[j].DelegationDepth
		}
		if others[i].StartedAtMs != others[j].StartedAtMs {
			return others[i].StartedAtMs < others[j].StartedAtMs
		}
		return others[i].ID < others[j].ID
	})
	orderedSessions = append(orderedSessions, others...)

	// Precompute active RUNNING state across the family hierarchy so parent sessions,
	// turns, and delegating tool steps stay marked RUNNING while a child subagent is active.
	effectivelyRunningSess := make(map[string]bool, len(orderedSessions))
	runningDescCountBySess := make(map[string]int, len(orderedSessions))
	for _, s := range orderedSessions {
		if strings.EqualFold(s.Status, StatusRunning) {
			effectivelyRunningSess[s.ID] = true
		}
	}
	// Propagate upward from deepest subagents to root
	for i := len(orderedSessions) - 1; i >= 0; i-- {
		ch := orderedSessions[i]
		if !effectivelyRunningSess[ch.ID] {
			continue
		}
		pID := ch.ParentSessionID
		if pID != "" && pID != ch.ID {
			if _, ok := family[pID]; ok {
				effectivelyRunningSess[pID] = true
				runningDescCountBySess[pID]++
			}
		}
	}

	// 3. Assemble GraphNodes & GraphEdges.
	var nodes []GraphNode
	var edges []GraphEdge
	spawnToolNodeForChild := make(map[string]string) // child session.ID -> parent TOOL nodeID
	totalTurns := 0
	totalSteps := 0

	type mergedStep struct {
		stepIdx          int
		turnNum          int
		toolName         string
		toolCallID       string
		status           string
		durationMs       int64
		exitCode         *int
		targetPath       string
		commandRaw       string
		summary          string
		stdoutPreview    string
		spawnedSessionID string
		occurredAtMs     int64
		inputTokens      int
		outputTokens     int
		cacheReadTokens  int
	}

	type turnBucket struct {
		turnNum      int
		prompt       string
		reply        string
		startedAtMs  int64
		endedAtMs    int64
		inTokens     int
		outTokens    int
		cacheTokens  int
		steps        []*mergedStep
		stepByCallID map[string]*mergedStep
		serverOps    []Event
	}

	for _, sess := range orderedSessions {
		sessNodeID := "session:" + sess.ID
		parentNodeID := ""
		if sess.ID != rootSess.ID {
			if toolNodeID, ok := spawnToolNodeForChild[sess.ID]; ok {
				parentNodeID = toolNodeID
			} else if sess.ParentSessionID != "" {
				if _, parentInFamily := family[sess.ParentSessionID]; parentInFamily {
					parentNodeID = "session:" + sess.ParentSessionID
				}
			}
			if parentNodeID == "" {
				parentNodeID = "session:" + rootSess.ID
			}
		}

		evs := eventsBySess[sess.ID]
		turnsMap := make(map[int]*turnBucket)
		var turnNums []int
		getTurn := func(t int, atMs int64) *turnBucket {
			if t <= 0 {
				t = 1
			}
			b, exists := turnsMap[t]
			if !exists {
				b = &turnBucket{
					turnNum:      t,
					startedAtMs:  atMs,
					endedAtMs:    atMs,
					stepByCallID: make(map[string]*mergedStep),
				}
				turnsMap[t] = b
				turnNums = append(turnNums, t)
			}
			if atMs > 0 && (b.startedAtMs == 0 || atMs < b.startedAtMs) {
				b.startedAtMs = atMs
			}
			if atMs > b.endedAtMs {
				b.endedAtMs = atMs
			}
			return b
		}

		stepSeq := 0
		for _, ev := range evs {
			b := getTurn(ev.TurnNum, ev.OccurredAtMs)
			b.inTokens += ev.InputTokens
			b.outTokens += ev.OutputTokens
			b.cacheTokens += ev.CacheReadTokens

			switch ev.EventType {
			case EventTurnStart:
				if ev.Summary != "" && b.prompt == "" {
					b.prompt = ev.Summary
				}
			case EventTurnEnd:
				if ev.OccurredAtMs > b.endedAtMs {
					b.endedAtMs = ev.OccurredAtMs
				}
				if ev.StdoutPreview != "" {
					b.reply = ev.StdoutPreview
				}
			case EventToolCall:
				stepSeq++
				ms := &mergedStep{
					stepIdx:          stepSeq,
					turnNum:          b.turnNum,
					toolName:         ev.ToolName,
					toolCallID:       ev.ToolCallID,
					status:           ev.Status,
					durationMs:       ev.DurationMs,
					exitCode:         ev.ExitCode,
					targetPath:       ev.TargetPath,
					commandRaw:       ev.CommandRaw,
					summary:          ev.Summary,
					stdoutPreview:    ev.StdoutPreview,
					spawnedSessionID: ev.SpawnedSessionID,
					occurredAtMs:     ev.OccurredAtMs,
					inputTokens:      ev.InputTokens,
					outputTokens:     ev.OutputTokens,
					cacheReadTokens:  ev.CacheReadTokens,
				}
				b.steps = append(b.steps, ms)
				if ev.ToolCallID != "" {
					b.stepByCallID[ev.ToolCallID] = ms
				}
			case EventToolResult:
				var target *mergedStep
				if ev.ToolCallID != "" {
					target = b.stepByCallID[ev.ToolCallID]
				}
				if target == nil && len(b.steps) > 0 {
					// Pair with most recent unfinished step of matching tool name
					for i := len(b.steps) - 1; i >= 0; i-- {
						if b.steps[i].durationMs < 0 && (ev.ToolName == "" || b.steps[i].toolName == ev.ToolName) {
							target = b.steps[i]
							break
						}
					}
				}
				if target != nil {
					target.status = ev.Status
					if ev.DurationMs >= 0 {
						target.durationMs = ev.DurationMs
					}
					if ev.ExitCode != nil {
						code := *ev.ExitCode
						target.exitCode = &code
					}
					if ev.StdoutPreview != "" {
						target.stdoutPreview = ev.StdoutPreview
					}
					if ev.SpawnedSessionID != "" {
						target.spawnedSessionID = ev.SpawnedSessionID
					}
				}
			case EventServerOp:
				b.serverOps = append(b.serverOps, ev)
			}
		}

		sort.Ints(turnNums)

		sessTurnCount := max(len(turnNums), sess.TurnCount)
		sessSubCount := 0
		if sess.ID == rootSess.ID {
			sessSubCount = max(0, len(orderedSessions)-1)
		} else {
			for _, other := range orderedSessions {
				if other.ParentSessionID == sess.ID {
					sessSubCount++
				}
			}
		}
		runningSubCount := runningDescCountBySess[sess.ID]
		effectiveSessStatus := sess.Status
		if effectivelyRunningSess[sess.ID] && !strings.EqualFold(effectiveSessStatus, StatusRunning) {
			effectiveSessStatus = StatusRunning
		}

		badge := "根会话"
		explain := "顶层用户会话：左侧沿时间轴串联每轮对话，右侧展开该轮具体执行的工具步骤与子代理分支。"
		digest := fmt.Sprintf("%d 轮对话 · %d 个步骤", sessTurnCount, stepSeq)
		if sessSubCount > 0 {
			digest += fmt.Sprintf(" · %d 个子代理", sessSubCount)
		}
		if runningSubCount > 0 {
			digest += fmt.Sprintf("（%d 运行中）", runningSubCount)
		}
		sessPrompt := ""
		if sess.DelegationDepth > 0 || sess.ID != rootSess.ID {
			badge = "子代理会话"
			explain = fmt.Sprintf("第 %d 层协作子代理：由上层工具步骤派发，独立执行任务并返回核验结果。", max(1, sess.DelegationDepth))
			digest = fmt.Sprintf("独立子会话 · %d 轮 · %d 个步骤", sessTurnCount, stepSeq)
			if len(turnNums) > 0 {
				if firstTurn := turnsMap[turnNums[0]]; firstTurn != nil && firstTurn.prompt != "" {
					sessPrompt = TruncateRunes(firstTurn.prompt, 92)
				}
			}
		}
		sub := sourceDisplayLabel(sess.Source)
		if sess.Cwd != "" {
			if fp, ok := ParseFriendlyPath(sess.Cwd); ok {
				sub += " · " + fp.CompactFull
			}
		}

		nodes = append(nodes, GraphNode{
			NodeID:               sessNodeID,
			ParentNodeID:         parentNodeID,
			Kind:                 NodeSession,
			SessionID:            sess.ID,
			DelegationDepth:      sess.DelegationDepth,
			Title:                sess.Title,
			Subtitle:             sub,
			PromptText:           sessPrompt,
			ActionDigest:         digest,
			BadgeLabel:           badge,
			PlainExplanation:     explain,
			Category:             CatSubagent,
			Source:               sess.Source,
			Status:               effectiveSessStatus,
			Cwd:                  sess.Cwd,
			HostID:               sess.HostID,
			DurationMs:           durationBetween(sess.StartedAtMs, sess.EndedAtMs),
			StartedAtMs:          sess.StartedAtMs,
			EndedAtMs:            sess.EndedAtMs,
			TurnCount:            sessTurnCount,
			StepCount:            stepSeq,
			SubagentCount:        sessSubCount,
			RunningSubagentCount: runningSubCount,
			InputTokens:          sess.InputTokens,
			OutputTokens:         sess.OutputTokens,
			CacheReadTokens:      sess.CacheReadTokens,
			HasUsage:             sess.InputTokens > 0 || sess.OutputTokens > 0,
		})
		if parentNodeID != "" {
			edges = append(edges, GraphEdge{From: parentNodeID, To: sessNodeID, Kind: EdgeSpawn})
		}

		for _, tn := range turnNums {
			b := turnsMap[tn]
			if sess.ID == rootSess.ID {
				totalTurns++
			}
			turnNodeID := fmt.Sprintf("turn:%s:%d", sess.ID, tn)

			stepDescs := make([]ToolDescription, len(b.steps))
			turnFailed := false
			turnHasRunningStep := false
			for i, st := range b.steps {
				if st.spawnedSessionID != "" {
					candChild := qualifyChildSessionID(sess.ID, st.spawnedSessionID)
					if effectivelyRunningSess[candChild] {
						st.status = StatusRunning
					}
				}
				if effectiveSessStatus != StatusRunning && strings.EqualFold(st.status, StatusRunning) {
					st.status = StatusEnded
				}
				if strings.EqualFold(st.status, StatusRunning) {
					turnHasRunningStep = true
				}
				stepDescs[i] = DescribeToolStep(st.toolName, st.targetPath, st.commandRaw, st.summary, i+1)
				if (st.exitCode != nil && *st.exitCode != 0) || st.status == StatusFailed || st.status == "FAILURE" || st.status == "ERROR" {
					turnFailed = true
				}
			}
			turnStatus := StatusSuccess
			if turnHasRunningStep || (strings.EqualFold(sess.Status, StatusRunning) && tn == turnNums[len(turnNums)-1]) {
				turnStatus = StatusRunning
			} else if turnFailed {
				turnStatus = StatusFailed
			}

			turnExplain := fmt.Sprintf("第 %d 轮对话，包含 %d 个工具调用步骤。", tn, len(b.steps))
			if b.prompt != "" {
				turnExplain = fmt.Sprintf("第 %d 轮用户指令：「%s」", tn, b.prompt)
			}

			nodes = append(nodes, GraphNode{
				NodeID:           turnNodeID,
				ParentNodeID:     sessNodeID,
				Kind:             NodeTurn,
				SessionID:        sess.ID,
				TurnNumber:       tn,
				DelegationDepth:  sess.DelegationDepth,
				Title:            fmt.Sprintf("第 %d 轮对话", tn),
				Subtitle:         SummarizeTurnActions(b.prompt, stepDescs),
				PromptText:       TruncateRunes(b.prompt, 400),
				ActionDigest:     SummarizeTurnActionCounts(stepDescs),
				BadgeLabel:       fmt.Sprintf("第 %d 轮", tn),
				PlainExplanation: turnExplain,
				Category:         CatOther,
				Source:           sess.Source,
				Status:           turnStatus,
				Cwd:              sess.Cwd,
				HostID:           sess.HostID,
				StdoutPreview:    b.reply,
				DurationMs:       durationBetween(b.startedAtMs, b.endedAtMs),
				StartedAtMs:      b.startedAtMs,
				EndedAtMs:        b.endedAtMs,
				StepCount:        len(b.steps),
				ServerOpCount:    len(b.serverOps),
				InputTokens:      b.inTokens,
				OutputTokens:     b.outTokens,
				CacheReadTokens:  b.cacheTokens,
				HasUsage:         b.inTokens > 0 || b.outTokens > 0,
			})
			edges = append(edges, GraphEdge{From: sessNodeID, To: turnNodeID, Kind: EdgeTurn})

			for i, st := range b.steps {
				totalSteps++
				turnStepIdx := i + 1
				desc := stepDescs[i]
				toolNodeID := fmt.Sprintf("tool:%s:%d:%d", sess.ID, tn, turnStepIdx)
				nodes = append(nodes, GraphNode{
					NodeID:           toolNodeID,
					ParentNodeID:     turnNodeID,
					Kind:             NodeTool,
					SessionID:        sess.ID,
					TurnNumber:       tn,
					StepNumber:       turnStepIdx,
					DelegationDepth:  sess.DelegationDepth,
					Title:            desc.Title,
					Subtitle:         desc.Subtitle,
					BadgeLabel:       desc.BadgeLabel,
					PlainExplanation: desc.PlainExplanation,
					Category:         desc.Category,
					Source:           sess.Source,
					Status:           st.status,
					Cwd:              sess.Cwd,
					HostID:           sess.HostID,
					ToolName:         st.toolName,
					TargetPath:       st.targetPath,
					CommandRaw:       st.commandRaw,
					StdoutPreview:    st.stdoutPreview,
					DurationMs:       st.durationMs,
					ExitCode:         st.exitCode,
					StartedAtMs:      st.occurredAtMs,
					InputTokens:      st.inputTokens,
					OutputTokens:     st.outputTokens,
					CacheReadTokens:  st.cacheReadTokens,
					HasUsage:         st.inputTokens > 0 || st.outputTokens > 0,
				})
				edges = append(edges, GraphEdge{From: turnNodeID, To: toolNodeID, Kind: EdgeStep})

				if st.spawnedSessionID != "" {
					childID := qualifyChildSessionID(sess.ID, st.spawnedSessionID)
					spawnToolNodeForChild[childID] = toolNodeID
				}
			}

			for opIdx, op := range b.serverOps {
				opNodeID := fmt.Sprintf("serverop:%s:%d:%d", sess.ID, tn, opIdx+1)
				nodes = append(nodes, GraphNode{
					NodeID:           opNodeID,
					ParentNodeID:     turnNodeID,
					Kind:             NodeServerOp,
					SessionID:        sess.ID,
					TurnNumber:       tn,
					DelegationDepth:  sess.DelegationDepth,
					Title:            firstText(op.Summary, "服务器实测变更"),
					Subtitle:         firstText(op.TargetPath, op.CommandRaw, "OS 级审计归因"),
					BadgeLabel:       "OS 归因",
					PlainExplanation: "来自远程 Linux Collector 的系统实测证据。",
					Category:         CatMCP,
					Source:           sess.Source,
					Status:           op.Status,
					HostID:           sess.HostID,
					TargetPath:       op.TargetPath,
					CommandRaw:       op.CommandRaw,
					StdoutPreview:    op.StdoutPreview,
					DurationMs:       op.DurationMs,
					StartedAtMs:      op.OccurredAtMs,
				})
				edges = append(edges, GraphEdge{From: turnNodeID, To: opNodeID, Kind: EdgeServerOp})
			}
		}
	}

	rootNodeID := "session:" + rootSess.ID
	focusNodeID := "session:" + targetSess.ID
	return SessionGraph{
		RootSessionID:  rootSess.ID,
		RootNodeID:     rootNodeID,
		Nodes:          nodes,
		Edges:          edges,
		TotalTurns:     totalTurns,
		TotalSteps:     totalSteps,
		TotalSubagents: max(0, len(orderedSessions)-1),
	}, focusNodeID, nil
}

func (s *Store) loadEventsLocked(sessionID string) ([]Event, error) {
	rows, err := s.db.Query(`
		SELECT
			id, dedup_key, session_id, event_type, turn_num, step_num,
			tool_name, tool_call_id, status, duration_ms, exit_code,
			target_path, command_raw, summary, stdout_preview, spawned_session_id,
			input_tokens, output_tokens, cache_read_tokens, occurred_at_ms
		FROM graph_events
		WHERE session_id = ?
		ORDER BY occurred_at_ms ASC, id ASC
	`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Event
	for rows.Next() {
		var ev Event
		var exitNull sql.NullInt64
		if err := rows.Scan(
			&ev.ID, &ev.DedupKey, &ev.SessionID, &ev.EventType, &ev.TurnNum, &ev.StepNum,
			&ev.ToolName, &ev.ToolCallID, &ev.Status, &ev.DurationMs, &exitNull,
			&ev.TargetPath, &ev.CommandRaw, &ev.Summary, &ev.StdoutPreview, &ev.SpawnedSessionID,
			&ev.InputTokens, &ev.OutputTokens, &ev.CacheReadTokens, &ev.OccurredAtMs,
		); err != nil {
			return nil, err
		}
		if exitNull.Valid {
			code := int(exitNull.Int64)
			ev.ExitCode = &code
		}
		out = append(out, ev)
	}
	return out, rows.Err()
}

func durationBetween(startMs, endMs int64) int64 {
	if startMs <= 0 || endMs <= 0 || endMs < startMs {
		return -1
	}
	return endMs - startMs
}

func sourceDisplayLabel(src Source) string {
	switch src {
	case SourceAntigravity:
		return "Antigravity"
	case SourceDeepSeekDSH:
		return "DeepSeek DSH"
	case SourceCodex:
		return "Codex"
	case SourceClaudeCode:
		return "Claude Code"
	default:
		return string(src)
	}
}

func qualifyChildSessionID(parentSessionID, rawChildID string) string {
	if strings.Contains(rawChildID, ":") {
		return rawChildID
	}
	if idx := strings.IndexByte(parentSessionID, ':'); idx > 0 {
		return parentSessionID[:idx+1] + rawChildID
	}
	return "ag:" + rawChildID
}

func firstText(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
