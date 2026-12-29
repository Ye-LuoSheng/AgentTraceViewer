package agentgraph

import (
	"bufio"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const maxRecentAntigravitySessions = 64

var (
	reUserRequestTag = regexp.MustCompile(`(?is)<USER_REQUEST>(.*?)</USER_REQUEST>`)
	reHTMLTag        = regexp.MustCompile(`<[^>]+>`)
	reExitCode       = regexp.MustCompile(`Command exited with code (\d+)\.`)
	reConvID         = regexp.MustCompile(`(?i)"conversationId"\s*:\s*"([0-9a-f\-]{36})"`)
)

var subagentTypeLabels = map[string]string{
	"browser":         "浏览器子代理",
	"research":        "代码检索子代理",
	"self":            "协作子代理",
	"image-generator": "图像生成子代理",
}

var commonRoleTranslations = map[string]string{
	"web ui inspector":               "页面巡检",
	"no-auth verification inspector": "免密校验",
	"ui verification inspector":      "界面校验",
	"codebase researcher":            "代码调研",
}

type agSummaryRow struct {
	conversationID string
	title          string
	preview        string
	agentName      string
	parentID       string
	nestingDepth   int
	status         string
	killed         int
	cwd            string
}

type agFileStamp struct {
	modNano int64
	size    int64
	metaSig string
}

type antigravitySyncer struct {
	rootDir       string
	brainDir      string
	summaryDBPath string
	summaries     map[string]agSummaryRow
	summaryMod    int64
	summarySize   int64
	stamps        map[string]agFileStamp
	subagentRoles map[[2]string]string // [parentSessionID, childSessionID] -> role label
}

func newAntigravitySyncer() *antigravitySyncer {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = os.Getenv("USERPROFILE")
	}
	if home == "" {
		return &antigravitySyncer{}
	}
	root := filepath.Join(home, ".gemini", "antigravity")
	return &antigravitySyncer{
		rootDir:       root,
		brainDir:      filepath.Join(root, "brain"),
		summaryDBPath: filepath.Join(root, "conversation_summaries.db"),
		summaries:     make(map[string]agSummaryRow),
		stamps:        make(map[string]agFileStamp),
		subagentRoles: make(map[[2]string]string),
	}
}

func (ag *antigravitySyncer) discover() []SyncCandidate {
	if ag == nil || ag.brainDir == "" {
		return nil
	}
	if _, err := os.Stat(ag.brainDir); err != nil {
		return nil
	}
	ag.refreshSummaries()
	entries, err := os.ReadDir(ag.brainDir)
	if err != nil {
		return nil
	}
	var out []SyncCandidate
	for _, ent := range entries {
		if !ent.IsDir() {
			continue
		}
		sid := ent.Name()
		if len(sid) < 16 || strings.HasPrefix(sid, ".") {
			continue
		}
		tp := filepath.Join(ag.brainDir, sid, ".system_generated", "logs", "transcript.jsonl")
		info, statErr := os.Stat(tp)
		if statErr != nil || info.IsDir() || info.Size() == 0 {
			continue
		}
		row, hasRow := ag.summaries[sid]
		if hasRow && (row.parentID != "" || row.nestingDepth > 0) {
			continue
		}
		title := ""
		if hasRow {
			title = firstText(row.title, cleanUserPromptSnippet(row.preview))
		}
		if title == "" {
			title = "Antigravity (" + sid[:8] + ")"
		}
		out = append(out, SyncCandidate{
			ID:          "ag:" + sid,
			NativeID:    sid,
			Source:      SourceAntigravity,
			Title:       title,
			Cwd:         row.cwd,
			UpdatedAtMs: info.ModTime().UnixMilli(),
		})
	}
	return out
}

func (ag *antigravitySyncer) clearStampsFor(ids map[string]bool) {
	if ag == nil || len(ids) == 0 {
		return
	}
	for id := range ids {
		if strings.HasPrefix(id, "ag:") {
			delete(ag.stamps, strings.TrimPrefix(id, "ag:"))
		}
	}
}

func (ag *antigravitySyncer) sync(store *Store, allowedIDs map[string]bool) (bool, error) {
	return ag.syncWithCutoff(store, allowedIDs, time.Time{})
}

func (ag *antigravitySyncer) syncWithCutoff(store *Store, allowedIDs map[string]bool, minModTime time.Time) (bool, error) {
	if ag == nil || ag.brainDir == "" {
		return false, nil
	}
	if _, err := os.Stat(ag.brainDir); err != nil {
		return false, nil
	}

	ag.refreshSummaries()

	entries, err := os.ReadDir(ag.brainDir)
	if err != nil {
		return false, nil
	}

	type candidate struct {
		sessionID      string
		transcriptPath string
		modTime        time.Time
		size           int64
	}
	var cands []candidate
	byID := make(map[string]candidate, len(entries))

	for _, ent := range entries {
		if !ent.IsDir() {
			continue
		}
		sid := ent.Name()
		if len(sid) < 16 || strings.HasPrefix(sid, ".") {
			continue
		}
		tp := filepath.Join(ag.brainDir, sid, ".system_generated", "logs", "transcript.jsonl")
		info, statErr := os.Stat(tp)
		if statErr != nil || info.IsDir() || info.Size() == 0 {
			continue
		}
		if allowedIDs == nil && !minModTime.IsZero() && info.ModTime().Before(minModTime) {
			continue
		}
		c := candidate{
			sessionID:      sid,
			transcriptPath: tp,
			modTime:        info.ModTime(),
			size:           info.Size(),
		}
		cands = append(cands, c)
		byID[sid] = c
	}

	if len(cands) == 0 {
		return false, nil
	}

	sort.Slice(cands, func(i, j int) bool {
		return cands[i].modTime.After(cands[j].modTime)
	})

	// Select the N most recent sessions (or explicit allowedIDs) plus any parent/child sessions linked to them.
	selected := make(map[string]candidate, maxRecentAntigravitySessions+16)
	if allowedIDs != nil {
		for _, c := range cands {
			if allowedIDs["ag:"+c.sessionID] {
				selected[c.sessionID] = c
			}
		}
	} else {
		for i := 0; i < len(cands) && i < maxRecentAntigravitySessions; i++ {
			c := cands[i]
			selected[c.sessionID] = c
			if row, ok := ag.summaries[c.sessionID]; ok && row.parentID != "" {
				if p, pok := byID[row.parentID]; pok {
					selected[p.sessionID] = p
				}
			}
		}
	}
	for sid, row := range ag.summaries {
		if row.parentID != "" {
			if _, parentSelected := selected[row.parentID]; parentSelected {
				if child, cok := byID[sid]; cok {
					selected[sid] = child
				}
			}
		}
	}

	// Process parent sessions before child sessions so subagent role labels are populated first.
	ordered := make([]candidate, 0, len(selected))
	for _, c := range selected {
		ordered = append(ordered, c)
	}
	sort.Slice(ordered, func(i, j int) bool {
		di := ag.summaries[ordered[i].sessionID].nestingDepth
		dj := ag.summaries[ordered[j].sessionID].nestingDepth
		if di != dj {
			return di < dj
		}
		return ordered[i].modTime.Before(ordered[j].modTime)
	})

	var persisted map[string]PersistedStamp
	if len(ag.stamps) == 0 && store != nil {
		persisted = store.LoadPersistedStamps(SourceAntigravity)
	}

	anyChanged := false
	for _, c := range ordered {
		row := ag.summaries[c.sessionID]
		parentTitle := ""
		if row.parentID != "" {
			parentTitle = ag.summaries[row.parentID].title
		}
		roleHint := ""
		if row.parentID != "" {
			roleHint = ag.subagentRoles[[2]string{row.parentID, c.sessionID}]
		}
		timeoutIdle := time.Since(c.modTime) > 10*time.Minute
		metaSig := fmt.Sprintf("%s|%s|%s|%d|%d|%s|%s|%t",
			row.title, row.status, row.parentID, row.killed, row.nestingDepth, parentTitle, roleHint, timeoutIdle)
		prev, seen := ag.stamps[c.sessionID]
		modNano := c.modTime.UnixNano()
		if seen && prev.modNano == modNano && prev.size == c.size && prev.metaSig == metaSig {
			continue
		}
		if ps, ok := persisted[c.sessionID]; ok && ps.EventCount > 0 && ps.Status != StatusRunning &&
			(row.status == "" || row.status == "CASCADE_RUN_STATUS_IDLE") && ps.UpdatedAtMs >= c.modTime.UnixMilli() {
			ag.stamps[c.sessionID] = agFileStamp{modNano: modNano, size: c.size, metaSig: metaSig}
			continue
		}

		sess, evs, spawnedRoles, parseErr := ag.parseSession(c.sessionID, c.transcriptPath, c.modTime)
		if parseErr != nil {
			continue
		}
		for childSID, role := range spawnedRoles {
			ag.subagentRoles[[2]string{c.sessionID, childSID}] = role
		}
		changed, upsertErr := store.UpsertSessionBundle(sess, evs)
		if upsertErr == nil {
			ag.stamps[c.sessionID] = agFileStamp{
				modNano: modNano,
				size:    c.size,
				metaSig: metaSig,
			}
			if changed {
				anyChanged = true
			}
		}
	}

	return anyChanged, nil
}

func sqliteCombinedStamp(dbPath string) (modNano int64, size int64, ok bool) {
	info, err := os.Stat(dbPath)
	if err != nil || info.IsDir() || info.Size() == 0 {
		return 0, 0, false
	}
	modNano = info.ModTime().UnixNano()
	size = info.Size()
	if walInfo, walErr := os.Stat(dbPath + "-wal"); walErr == nil && !walInfo.IsDir() {
		if walMod := walInfo.ModTime().UnixNano(); walMod > modNano {
			modNano = walMod
		}
		size += walInfo.Size()
	}
	return modNano, size, true
}

func (ag *antigravitySyncer) refreshSummaries() {
	modNano, totalSize, ok := sqliteCombinedStamp(ag.summaryDBPath)
	if !ok {
		return
	}
	if modNano == ag.summaryMod && totalSize == ag.summarySize && len(ag.summaries) > 0 {
		return
	}

	dsn := ag.summaryDBPath + "?_pragma=busy_timeout(1200)&_pragma=query_only(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return
	}
	db.SetMaxOpenConns(1)
	defer db.Close()

	rows, err := db.Query(`
		SELECT conversation_id, title, preview, agent_name, parent_conversation_id, nesting_depth, status, killed, workspace_uris
		FROM conversation_summaries
	`)
	if err != nil {
		return
	}
	defer rows.Close()

	fresh := make(map[string]agSummaryRow, 128)
	for rows.Next() {
		var (
			convID, title, preview, agentName, parentID, status, wsURIs sql.NullString
			depth, killed                                               sql.NullInt64
		)
		if err := rows.Scan(&convID, &title, &preview, &agentName, &parentID, &depth, &status, &killed, &wsURIs); err != nil {
			continue
		}
		id := strings.TrimSpace(convID.String)
		if id == "" {
			continue
		}
		fresh[id] = agSummaryRow{
			conversationID: id,
			title:          strings.TrimSpace(title.String),
			preview:        strings.TrimSpace(preview.String),
			agentName:      strings.TrimSpace(agentName.String),
			parentID:       strings.TrimSpace(parentID.String),
			nestingDepth:   int(depth.Int64),
			status:         strings.TrimSpace(status.String),
			killed:         int(killed.Int64),
			cwd:            decodeWorkspaceURI(wsURIs.String),
		}
	}
	if len(fresh) > 0 {
		ag.summaries = fresh
		ag.summaryMod = modNano
		ag.summarySize = totalSize
	}
}

type agLogLine struct {
	StepIndex       int          `json:"step_index"`
	Type            string       `json:"type"`
	Status          string       `json:"status"`
	CreatedAt       string       `json:"created_at"`
	Content         string       `json:"content"`
	InputTokens     int          `json:"input_tokens"`
	OutputTokens    int          `json:"output_tokens"`
	CacheReadTokens int          `json:"cache_read_tokens"`
	ToolCalls       []agToolCall `json:"tool_calls"`
}

type agToolCall struct {
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
}

func (ag *antigravitySyncer) parseSession(sessionID, transcriptPath string, fileModTime time.Time) (Session, []Event, map[string]string, error) {
	f, err := os.Open(transcriptPath)
	if err != nil {
		return Session{}, nil, nil, err
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 8*1024*1024)

	var records []agLogLine
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var rec agLogLine
		if json.Unmarshal([]byte(line), &rec) == nil {
			records = append(records, rec)
		}
	}
	if len(records) == 0 {
		return Session{}, nil, nil, fmt.Errorf("empty transcript")
	}

	spawnedRoles := make(map[string]string)
	var events []Event

	type pendingCall struct {
		name       string
		callID     string
		occurredMs int64
		roleArg    string
	}
	var pending []pendingCall
	turn := 0
	firstUserSnippet := ""
	startedMs := parseISOMs(records[0].CreatedAt, fileModTime.UnixMilli())
	lastMs := startedMs
	lastErrored := false

	for idx, rec := range records {
		atMs := parseISOMs(rec.CreatedAt, lastMs)
		if atMs > lastMs {
			lastMs = atMs
		}
		step := rec.StepIndex
		if step <= 0 {
			step = idx + 1
		}

		switch rec.Type {
		case "USER_INPUT":
			snippet := cleanUserPromptSnippet(rec.Content)
			if firstUserSnippet == "" && snippet != "" {
				firstUserSnippet = snippet
			}
			if turn > 0 {
				events = append(events, Event{
					DedupKey:     fmt.Sprintf("ag:%s:turn-end:%d", sessionID, turn),
					SessionID:    "ag:" + sessionID,
					EventType:    EventTurnEnd,
					TurnNum:      turn,
					OccurredAtMs: atMs,
				})
			}
			turn++
			events = append(events, Event{
				DedupKey:     fmt.Sprintf("ag:%s:turn-start:%d", sessionID, turn),
				SessionID:    "ag:" + sessionID,
				EventType:    EventTurnStart,
				TurnNum:      turn,
				Summary:      snippet,
				OccurredAtMs: atMs,
			})
			lastErrored = false

		case "PLANNER_RESPONSE":
			if turn == 0 {
				turn = 1
				events = append(events, Event{
					DedupKey:     fmt.Sprintf("ag:%s:turn-start:1", sessionID),
					SessionID:    "ag:" + sessionID,
					EventType:    EventTurnStart,
					TurnNum:      1,
					OccurredAtMs: atMs,
				})
			}
			if len(rec.ToolCalls) == 0 {
				replyPreview := TruncateRunes(strings.TrimSpace(rec.Content), 600)
				if replyPreview != "" || rec.InputTokens > 0 || rec.OutputTokens > 0 || rec.CacheReadTokens > 0 {
					events = append(events, Event{
						DedupKey:        fmt.Sprintf("ag:%s:usage:%d", sessionID, step),
						SessionID:       "ag:" + sessionID,
						EventType:       EventTurnEnd,
						TurnNum:         turn,
						StepNum:         step,
						StdoutPreview:   replyPreview,
						InputTokens:     rec.InputTokens,
						OutputTokens:    rec.OutputTokens,
						CacheReadTokens: rec.CacheReadTokens,
						OccurredAtMs:    atMs,
					})
				}
				pending = nil
				continue
			}

			pending = pending[:0]
			for ci, call := range rec.ToolCalls {
				tName := strings.TrimSpace(call.Name)
				if tName == "" {
					tName = "tool"
				}
				callID := fmt.Sprintf("ag:%s:%d:%d", sessionID, step, ci)
				targetPath, cmdRaw, summary, roleArg := extractAntigravityToolArgs(tName, call.Args)
				inTok, outTok, cacheTok := 0, 0, 0
				if ci == 0 {
					inTok, outTok, cacheTok = rec.InputTokens, rec.OutputTokens, rec.CacheReadTokens
				}
				events = append(events, Event{
					DedupKey:        fmt.Sprintf("ag:%s:call:%d:%d", sessionID, step, ci),
					SessionID:       "ag:" + sessionID,
					EventType:       EventToolCall,
					TurnNum:         turn,
					StepNum:         step,
					ToolName:        tName,
					ToolCallID:      callID,
					Status:          StatusRunning,
					DurationMs:      -1,
					TargetPath:      targetPath,
					CommandRaw:      cmdRaw,
					Summary:         summary,
					InputTokens:     inTok,
					OutputTokens:    outTok,
					CacheReadTokens: cacheTok,
					OccurredAtMs:    atMs,
				})
				pending = append(pending, pendingCall{
					name:       tName,
					callID:     callID,
					occurredMs: atMs,
					roleArg:    roleArg,
				})
			}

		case "GENERIC":
			if len(pending) == 0 {
				continue
			}
			paired := pending[0]
			pending = pending[1:]

			dur := int64(-1)
			if paired.occurredMs > 0 && atMs >= paired.occurredMs {
				dur = atMs - paired.occurredMs
			}
			var exitPtr *int
			if m := reExitCode.FindStringSubmatch(rec.Content); len(m) > 1 {
				if code, convErr := strconv.Atoi(m[1]); convErr == nil {
					exitPtr = &code
				}
			}
			spawnedID := ""
			if m := reConvID.FindStringSubmatch(rec.Content); len(m) > 1 {
				spawnedID = m[1]
				if paired.roleArg != "" {
					spawnedRoles[spawnedID] = translateRoleLabel(paired.roleArg)
				}
			}
			resStatus := StatusSuccess
			if strings.EqualFold(rec.Status, "ERROR") || (exitPtr != nil && *exitPtr != 0) {
				resStatus = StatusFailed
				lastErrored = true
			} else {
				lastErrored = false
			}
			preview := rec.Content
			if len(preview) > 2400 {
				preview = strings.ToValidUTF8(preview[:2400], "") + "\n…(已截断)"
			}
			events = append(events, Event{
				DedupKey:         fmt.Sprintf("ag:%s:res:%s", sessionID, paired.callID),
				SessionID:        "ag:" + sessionID,
				EventType:        EventToolResult,
				TurnNum:          max(1, turn),
				StepNum:          step,
				ToolName:         paired.name,
				ToolCallID:       paired.callID,
				Status:           resStatus,
				DurationMs:       dur,
				ExitCode:         exitPtr,
				StdoutPreview:    preview,
				SpawnedSessionID: spawnedID,
				OccurredAtMs:     atMs,
			})
		}
	}

	meta := ag.resolveSessionMeta(sessionID, firstUserSnippet, fileModTime, lastErrored)
	endedAtMs := int64(0)
	if meta.status != StatusRunning {
		endedAtMs = lastMs
	}

	sess := Session{
		ID:              "ag:" + sessionID,
		Source:          SourceAntigravity,
		NativeSessionID: sessionID,
		ParentSessionID: meta.parentSessionID,
		DelegationDepth: meta.depth,
		Title:           meta.title,
		Cwd:             meta.cwd,
		Status:          meta.status,
		StartedAtMs:     startedMs,
		EndedAtMs:       endedAtMs,
		UpdatedAtMs:     max(lastMs, fileModTime.UnixMilli()),
	}
	return sess, events, spawnedRoles, nil
}

type resolvedAGMeta struct {
	title           string
	parentSessionID string
	depth           int
	cwd             string
	status          string
}

func (ag *antigravitySyncer) resolveSessionMeta(sessionID, firstPrompt string, fileModTime time.Time, lastErrored bool) resolvedAGMeta {
	row, hasRow := ag.summaries[sessionID]
	parentID := ""
	depth := 0
	if hasRow && row.parentID != "" {
		parentID = "ag:" + row.parentID
		depth = row.nestingDepth
		if depth <= 0 {
			depth = 1
		}
	}

	// Determine lifecycle status
	isIdle := (hasRow && (row.status == "CASCADE_RUN_STATUS_IDLE" || row.killed == 1)) ||
		time.Since(fileModTime) > 10*time.Minute
	status := StatusRunning
	if isIdle {
		if lastErrored {
			status = StatusFailed
		} else {
			status = StatusEnded
		}
	}

	// 1. Subagent title: <主对话标题> · <子代理类型>（<职责>）
	if depth > 0 || (hasRow && row.parentID != "") {
		if hasRow && row.title != "" {
			return resolvedAGMeta{title: row.title, parentSessionID: parentID, depth: depth, cwd: row.cwd, status: status}
		}
		parentRow := ag.summaries[row.parentID]
		parentLabel := parentRow.title
		if parentLabel == "" {
			parentLabel = cleanUserPromptSnippet(parentRow.preview)
		}
		if parentLabel == "" && len(row.parentID) >= 8 {
			parentLabel = row.parentID[:8]
		}
		if parentLabel == "" {
			parentLabel = "主对话"
		}
		typeLabel, ok := subagentTypeLabels[row.agentName]
		if !ok {
			if row.agentName != "" {
				typeLabel = row.agentName + " 子代理"
			} else {
				typeLabel = "子代理"
			}
		}
		roleLabel := ag.subagentRoles[[2]string{row.parentID, sessionID}]
		title := parentLabel + " · " + typeLabel
		if roleLabel != "" {
			title = fmt.Sprintf("%s · %s（%s）", parentLabel, typeLabel, roleLabel)
		}
		return resolvedAGMeta{title: title, parentSessionID: parentID, depth: depth, cwd: row.cwd, status: status}
	}

	// 2. Root conversation title: Antigravity sidebar title -> preview -> first prompt
	title := ""
	if hasRow && row.title != "" {
		title = row.title
	} else if hasRow && row.preview != "" {
		title = cleanUserPromptSnippet(row.preview)
	}
	if title == "" && firstPrompt != "" {
		title = firstPrompt
	}
	if title == "" {
		short := sessionID
		if len(short) > 8 {
			short = short[:8]
		}
		title = fmt.Sprintf("未命名对话 (%s)", short)
	}
	return resolvedAGMeta{
		title:           title,
		parentSessionID: parentID,
		depth:           0,
		cwd:             row.cwd,
		status:          status,
	}
}

func cleanUserPromptSnippet(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if m := reUserRequestTag.FindStringSubmatch(s); len(m) > 1 {
		s = m[1]
	}
	s = reHTMLTag.ReplaceAllString(s, " ")
	s = strings.ReplaceAll(s, "#", " ")
	s = collapseSpaces(s)
	return TruncateRunes(s, 42)
}

func decodeWorkspaceURI(rawJSON string) string {
	rawJSON = strings.TrimSpace(rawJSON)
	if rawJSON == "" {
		return ""
	}
	var uris []string
	if json.Unmarshal([]byte(rawJSON), &uris) != nil || len(uris) == 0 || uris[0] == "" {
		return ""
	}
	decoded, err := url.PathUnescape(uris[0])
	if err != nil {
		decoded = uris[0]
	}
	decoded = strings.TrimPrefix(decoded, "file:///")
	decoded = strings.TrimPrefix(decoded, "file://")
	if len(decoded) >= 3 && decoded[1] == ':' && decoded[2] == '/' {
		decoded = strings.ReplaceAll(decoded, "/", `\`)
	} else if !strings.HasPrefix(decoded, "/") && (len(decoded) < 2 || decoded[1] != ':') {
		decoded = "/" + decoded
	}
	return decoded
}

func unwrapJSONStr(v any) string {
	if v == nil {
		return ""
	}
	switch val := v.(type) {
	case string:
		s := strings.TrimSpace(val)
		if len(s) >= 2 && s[0] == '"' && s[len(s)-1] == '"' {
			var unq string
			if json.Unmarshal([]byte(s), &unq) == nil {
				return strings.TrimSpace(unq)
			}
			return s[1 : len(s)-1]
		}
		return s
	case float64:
		return strconv.FormatInt(int64(val), 10)
	case bool:
		if val {
			return "true"
		}
		return "false"
	default:
		return ""
	}
}

func extractAntigravityToolArgs(toolName string, args map[string]any) (targetPath, cmdRaw, summary, roleArg string) {
	if len(args) == 0 {
		return "", "", "", ""
	}
	for _, k := range []string{"Path", "AbsolutePath", "TargetFile", "DirectoryPath", "path"} {
		if s := unwrapJSONStr(args[k]); s != "" {
			targetPath = s
			break
		}
	}
	for _, k := range []string{"CommandLine", "command", "cmd", "script", "ScriptPath"} {
		if s := unwrapJSONStr(args[k]); s != "" {
			if len(s) > 2000 {
				s = strings.ToValidUTF8(s[:2000], "")
			}
			cmdRaw = s
			break
		}
	}
	roleArg = unwrapJSONStr(args["Role"])
	for _, k := range []string{"toolSummary", "intention", "Role", "Action", "Query", "Pattern", "Url", "url", "Description", "Recipient", "Prompt"} {
		if s := unwrapJSONStr(args[k]); s != "" {
			summary = TruncateRunes(s, 140)
			break
		}
	}
	if summary == "" && strings.EqualFold(toolName, "search_marketplace") {
		if qArr, ok := args["queries"].([]any); ok && len(qArr) > 0 {
			summary = unwrapJSONStr(qArr[0])
		}
	}
	return targetPath, cmdRaw, summary, roleArg
}

func translateRoleLabel(role string) string {
	r := strings.TrimSpace(role)
	if r == "" {
		return ""
	}
	if zh, ok := commonRoleTranslations[strings.ToLower(r)]; ok {
		return zh
	}
	return r
}

func parseISOMs(iso string, fallback int64) int64 {
	iso = strings.TrimSpace(iso)
	if iso == "" {
		return fallback
	}
	if t, err := time.Parse(time.RFC3339Nano, iso); err == nil {
		return t.UnixMilli()
	}
	if t, err := time.Parse(time.RFC3339, iso); err == nil {
		return t.UnixMilli()
	}
	return fallback
}
