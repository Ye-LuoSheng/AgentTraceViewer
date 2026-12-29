package agentgraph

import (
	"bufio"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
)

const maxRecentCodexThreads = 80

var (
	reCodexExecCmd  = regexp.MustCompile(`(?s)exec_command\s*\(\s*\{\s*cmd\s*:\s*"((?:[^"\\]|\\.)*)"`)
	reCodexWallTime = regexp.MustCompile(`(?i)Wall time\s+([0-9]+(?:\.[0-9]+)?)\s*seconds`)
	reCodexExitLine = regexp.MustCompile(`(?i)(?:Process exited with code|exit code[:\s]+)\s*(-?\d+)`)
)

type codexThreadRow struct {
	id               string
	rolloutPath      string
	createdAtSec     int64
	updatedAtSec     int64
	source           string
	cwd              string
	title            string
	firstUserMessage string
	agentNickname    string
	agentRole        string
	archived         int
}

type codexFileStamp struct {
	modNano int64
	size    int64
	metaSig string
}

type codexSyncer struct {
	rootDir          string
	stateDBPath      string
	stamps           map[string]codexFileStamp
	parentTitlesByID map[string]string
}

func newCodexSyncer() *codexSyncer {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = os.Getenv("USERPROFILE")
	}
	if home == "" {
		return &codexSyncer{}
	}
	root := filepath.Join(home, ".codex")
	return &codexSyncer{
		rootDir:          root,
		stateDBPath:      filepath.Join(root, "state_5.sqlite"),
		stamps:           make(map[string]codexFileStamp),
		parentTitlesByID: make(map[string]string),
	}
}

func stripWinLongPrefix(p string) string {
	p = strings.TrimSpace(p)
	p = strings.TrimPrefix(p, `\\?\`)
	return p
}

func parseCodexSourceMeta(raw string) (isSubagent bool, isGuardian bool, parentID string, depth int, agentPath string, nickname string) {
	s := strings.TrimSpace(raw)
	if s == "" || !strings.HasPrefix(s, "{") {
		return false, false, "", 0, "", ""
	}
	var parsed struct {
		Subagent *struct {
			Other       string `json:"other"`
			ThreadSpawn *struct {
				ParentThreadID string `json:"parent_thread_id"`
				Depth          int    `json:"depth"`
				AgentPath      string `json:"agent_path"`
				AgentNickname  string `json:"agent_nickname"`
			} `json:"thread_spawn"`
		} `json:"subagent"`
	}
	if json.Unmarshal([]byte(s), &parsed) != nil || parsed.Subagent == nil {
		return false, false, "", 0, "", ""
	}
	if parsed.Subagent.Other == "guardian" {
		return true, true, "", 1, "", ""
	}
	if ts := parsed.Subagent.ThreadSpawn; ts != nil {
		d := ts.Depth
		if d <= 0 {
			d = 1
		}
		return true, false, strings.TrimSpace(ts.ParentThreadID), d, strings.TrimSpace(ts.AgentPath), strings.TrimSpace(ts.AgentNickname)
	}
	return true, false, "", 1, "", ""
}

func (cs *codexSyncer) discover() []SyncCandidate {
	if cs == nil || cs.stateDBPath == "" {
		return nil
	}
	if _, _, ok := sqliteCombinedStamp(cs.stateDBPath); !ok {
		return nil
	}
	dsn := cs.stateDBPath + "?_pragma=busy_timeout(1500)&_pragma=query_only(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil
	}
	db.SetMaxOpenConns(1)
	defer db.Close()

	rows, err := db.Query(`
		SELECT id, updated_at, source, cwd, title, first_user_message
		FROM threads
		WHERE archived = 0
		ORDER BY updated_at DESC
		LIMIT 200
	`)
	if err != nil {
		return nil
	}
	defer rows.Close()

	var out []SyncCandidate
	for rows.Next() {
		var id, src, cwd, title, firstMsg string
		var updSec int64
		if rows.Scan(&id, &updSec, &src, &cwd, &title, &firstMsg) != nil || id == "" {
			continue
		}
		isSub, _, _, _, _, _ := parseCodexSourceMeta(src)
		if isSub {
			continue
		}
		display := firstText(title, cleanCodexPromptSnippet(firstMsg))
		if display == "" {
			display = "Codex (" + id[:min(8, len(id))] + ")"
		}
		out = append(out, SyncCandidate{
			ID:          "codex:" + id,
			NativeID:    id,
			Source:      SourceCodex,
			Title:       TruncateRunes(display, 48),
			Cwd:         stripWinLongPrefix(cwd),
			UpdatedAtMs: updSec * 1000,
		})
	}
	return out
}

func (cs *codexSyncer) clearStampsFor(ids map[string]bool) {
	if cs == nil || len(ids) == 0 {
		return
	}
	for id := range ids {
		if strings.HasPrefix(id, "codex:") {
			delete(cs.stamps, strings.TrimPrefix(id, "codex:"))
		}
	}
}

func (cs *codexSyncer) sync(store *Store, allowedIDs map[string]bool) (bool, error) {
	return cs.syncWithCutoff(store, allowedIDs, time.Time{})
}

func (cs *codexSyncer) syncWithCutoff(store *Store, allowedIDs map[string]bool, minModTime time.Time) (bool, error) {
	if cs == nil || cs.stateDBPath == "" {
		return false, nil
	}
	if _, _, ok := sqliteCombinedStamp(cs.stateDBPath); !ok {
		return false, nil
	}

	dsn := cs.stateDBPath + "?_pragma=busy_timeout(1500)&_pragma=query_only(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return false, nil
	}
	db.SetMaxOpenConns(1)
	defer db.Close()

	// Load spawn edges: childID -> parentID, and parentID -> []childID
	edgeParentOf := make(map[string]string)
	if eRows, eErr := db.Query(`SELECT parent_thread_id, child_thread_id FROM thread_spawn_edges`); eErr == nil {
		for eRows.Next() {
			var p, ch string
			if eRows.Scan(&p, &ch) == nil && p != "" && ch != "" {
				edgeParentOf[ch] = p
			}
		}
		_ = eRows.Close()
	}

	limit := maxRecentCodexThreads
	if allowedIDs != nil {
		limit = 300
	}
	rows, err := db.Query(`
		SELECT id, rollout_path, created_at, updated_at, source, cwd, title, first_user_message,
		       COALESCE(agent_nickname, ''), COALESCE(agent_role, ''), archived
		FROM threads
		WHERE archived = 0
		ORDER BY updated_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return false, nil
	}
	defer rows.Close()

	var allThreads []codexThreadRow
	for rows.Next() {
		var tr codexThreadRow
		if rows.Scan(
			&tr.id, &tr.rolloutPath, &tr.createdAtSec, &tr.updatedAtSec, &tr.source,
			&tr.cwd, &tr.title, &tr.firstUserMessage, &tr.agentNickname, &tr.agentRole, &tr.archived,
		) == nil && tr.id != "" {
			if allowedIDs == nil && !minModTime.IsZero() && tr.updatedAtSec > 0 && time.Unix(tr.updatedAtSec, 0).Before(minModTime) {
				continue
			}
			tr.rolloutPath = stripWinLongPrefix(tr.rolloutPath)
			tr.cwd = stripWinLongPrefix(tr.cwd)
			allThreads = append(allThreads, tr)
		}
	}
	if len(allThreads) == 0 {
		return false, nil
	}

	// Build childAgentPath -> childThreadID lookup per parent so spawn_agent tool calls link cleanly
	childByParentAndTask := make(map[[2]string]string)
	var ordered []codexThreadRow
	var subagents []codexThreadRow

	for _, tr := range allThreads {
		isSub, isGuardian, parentID, _, agentPath, _ := parseCodexSourceMeta(tr.source)
		if parentID == "" {
			parentID = edgeParentOf[tr.id]
		}
		if isGuardian && parentID == "" {
			// Skip internal unlinked Guardian safety-review micro-threads
			continue
		}
		if isSub || parentID != "" {
			if parentID != "" && agentPath != "" {
				childByParentAndTask[[2]string{parentID, agentPath}] = tr.id
				shortName := strings.TrimPrefix(agentPath, "/root/")
				childByParentAndTask[[2]string{parentID, shortName}] = tr.id
			}
			subagents = append(subagents, tr)
		} else {
			ordered = append(ordered, tr)
		}
	}
	ordered = append(ordered, subagents...)

	var persisted map[string]PersistedStamp
	if len(cs.stamps) == 0 && store != nil {
		persisted = store.LoadPersistedStamps(SourceCodex)
		for nid, ps := range persisted {
			if ps.ParentID == "" && ps.Title != "" {
				cs.parentTitlesByID[nid] = ps.Title
			}
		}
	}

	anyChanged := false
	for _, tr := range ordered {
		if allowedIDs != nil {
			_, _, pID, _, _, _ := parseCodexSourceMeta(tr.source)
			if pID == "" {
				pID = edgeParentOf[tr.id]
			}
			if !allowedIDs["codex:"+tr.id] && (pID == "" || !allowedIDs["codex:"+pID]) {
				continue
			}
		}
		if tr.rolloutPath == "" {
			continue
		}
		info, statErr := os.Stat(tr.rolloutPath)
		if statErr != nil || info.IsDir() || info.Size() == 0 {
			continue
		}
		timeoutIdle := time.Since(info.ModTime()) > 10*time.Minute
		metaSig := fmt.Sprintf("%s|%s|%d|%t", tr.title, tr.source, tr.updatedAtSec, timeoutIdle)
		modNano := info.ModTime().UnixNano()
		if prev, seen := cs.stamps[tr.id]; seen && prev.modNano == modNano && prev.size == info.Size() && prev.metaSig == metaSig {
			continue
		}
		if ps, ok := persisted[tr.id]; ok && ps.EventCount > 0 && ps.Status != StatusRunning && ps.UpdatedAtMs >= info.ModTime().UnixMilli() {
			if allowedIDs == nil || !allowedIDs["codex:"+tr.id] {
				cs.stamps[tr.id] = codexFileStamp{modNano: modNano, size: info.Size(), metaSig: metaSig}
				continue
			}
		}

		sess, evs, parseErr := cs.parseCodexRollout(tr, edgeParentOf, childByParentAndTask, info.ModTime())
		if parseErr != nil {
			continue
		}
		if sess.DelegationDepth == 0 && sess.Title != "" {
			cs.parentTitlesByID[tr.id] = sess.Title
		}
		changed, upsertErr := store.UpsertSessionBundle(sess, evs)
		if upsertErr == nil {
			cs.stamps[tr.id] = codexFileStamp{modNano: modNano, size: info.Size(), metaSig: metaSig}
			if changed {
				anyChanged = true
			}
		}
	}

	return anyChanged, nil
}

type codexEnvelope struct {
	Timestamp string          `json:"timestamp"`
	Ordinal   int             `json:"ordinal"`
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
}

func (cs *codexSyncer) parseCodexRollout(
	tr codexThreadRow,
	edgeParentOf map[string]string,
	childByParentAndTask map[[2]string]string,
	fileModTime time.Time,
) (Session, []Event, error) {
	f, err := os.Open(tr.rolloutPath)
	if err != nil {
		return Session{}, nil, err
	}
	defer f.Close()

	var scanner *bufio.Scanner
	var zdec *zstd.Decoder
	if strings.HasSuffix(strings.ToLower(tr.rolloutPath), ".zst") || strings.HasSuffix(strings.ToLower(tr.rolloutPath), ".zstd") {
		zdec, err = zstd.NewReader(f, zstd.WithDecoderConcurrency(1))
		if err != nil {
			return Session{}, nil, err
		}
		defer zdec.Close()
		scanner = bufio.NewScanner(zdec)
	} else {
		scanner = bufio.NewScanner(f)
	}
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)

	sessID := "codex:" + tr.id
	isSub, _, parentID, depth, agentPath, nickname := parseCodexSourceMeta(tr.source)
	if parentID == "" {
		parentID = edgeParentOf[tr.id]
		if parentID != "" {
			isSub = true
			if depth <= 0 {
				depth = 1
			}
		}
	}
	if nickname == "" {
		nickname = tr.agentNickname
	}

	startedMs := tr.createdAtSec * 1000
	if startedMs <= 0 {
		startedMs = fileModTime.UnixMilli()
	}
	lastMs := max(tr.updatedAtSec*1000, startedMs)

	curTurn := 0
	openTurn := false
	lastTurnErrored := false
	firstPrompt := cleanCodexPromptSnippet(tr.firstUserMessage)
	turnHasPrompt := make(map[int]bool)

	callTimeByID := make(map[string]int64)
	callNameByID := make(map[string]string)
	callSpawnTaskByID := make(map[string]string)
	pendingCalls := make(map[string]bool)

	var events []Event
	seqIdx := 0

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		seqIdx++
		var env codexEnvelope
		if json.Unmarshal([]byte(line), &env) != nil {
			continue
		}
		atMs := parseISOMs(env.Timestamp, lastMs)
		if atMs > 0 {
			if startedMs == 0 || atMs < startedMs {
				startedMs = atMs
			}
			if atMs > lastMs {
				lastMs = atMs
			}
		}

		switch env.Type {
		case "event_msg":
			var base struct {
				Type string `json:"type"`
			}
			if json.Unmarshal(env.Payload, &base) != nil {
				continue
			}
			switch base.Type {
			case "task_started":
				curTurn++
				openTurn = true
				lastTurnErrored = false
				events = append(events, Event{
					DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, curTurn),
					SessionID:    sessID,
					EventType:    EventTurnStart,
					TurnNum:      curTurn,
					OccurredAtMs: atMs,
				})

			case "task_complete":
				var tc struct {
					Error json.RawMessage `json:"error"`
				}
				_ = json.Unmarshal(env.Payload, &tc)
				openTurn = false
				if len(tc.Error) > 0 && string(tc.Error) != "null" {
					lastTurnErrored = true
				}
				events = append(events, Event{
					DedupKey:     fmt.Sprintf("%s:turn-end:%d", sessID, max(1, curTurn)),
					SessionID:    sessID,
					EventType:    EventTurnEnd,
					TurnNum:      max(1, curTurn),
					OccurredAtMs: atMs,
				})

			case "item_completed":
				var ic struct {
					Item struct {
						Type    string `json:"type"`
						Content []struct {
							Type string `json:"type"`
							Text string `json:"text"`
						} `json:"content"`
					} `json:"item"`
				}
				if json.Unmarshal(env.Payload, &ic) == nil && ic.Item.Type == "UserMessage" {
					var parts []string
					for _, c := range ic.Item.Content {
						if strings.TrimSpace(c.Text) != "" {
							parts = append(parts, c.Text)
						}
					}
					snippet := cleanCodexPromptSnippet(strings.Join(parts, " "))
					if firstPrompt == "" && snippet != "" {
						firstPrompt = snippet
					}
					tn := max(1, curTurn)
					if snippet != "" && !turnHasPrompt[tn] {
						turnHasPrompt[tn] = true
						updated := false
						for i := len(events) - 1; i >= 0; i-- {
							if events[i].EventType == EventTurnStart && events[i].TurnNum == tn {
								events[i].Summary = snippet
								updated = true
								break
							}
						}
						if !updated {
							events = append(events, Event{
								DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, tn),
								SessionID:    sessID,
								EventType:    EventTurnStart,
								TurnNum:      tn,
								Summary:      snippet,
								OccurredAtMs: atMs,
							})
						}
					}
				}

			case "token_count":
				var tc struct {
					Info *struct {
						LastTokenUsage *struct {
							InputTokens       int `json:"input_tokens"`
							CachedInputTokens int `json:"cached_input_tokens"`
							OutputTokens      int `json:"output_tokens"`
						} `json:"last_token_usage"`
					} `json:"info"`
				}
				if json.Unmarshal(env.Payload, &tc) == nil && tc.Info != nil && tc.Info.LastTokenUsage != nil {
					u := tc.Info.LastTokenUsage
					if u.InputTokens > 0 || u.OutputTokens > 0 || u.CachedInputTokens > 0 {
						events = append(events, Event{
							DedupKey:        fmt.Sprintf("%s:usage:%d", sessID, seqIdx),
							SessionID:       sessID,
							EventType:       EventTurnEnd,
							TurnNum:         max(1, curTurn),
							StepNum:         seqIdx,
							InputTokens:     u.InputTokens,
							OutputTokens:    u.OutputTokens,
							CacheReadTokens: u.CachedInputTokens,
							OccurredAtMs:    atMs,
						})
					}
				}
			}

		case "response_item":
			var base struct {
				Type string `json:"type"`
			}
			if json.Unmarshal(env.Payload, &base) != nil {
				continue
			}
			switch base.Type {
			case "function_call", "custom_tool_call":
				var tc struct {
					CallID    string `json:"call_id"`
					Name      string `json:"name"`
					Arguments string `json:"arguments"`
					Input     string `json:"input"`
				}
				if json.Unmarshal(env.Payload, &tc) != nil {
					continue
				}
				if curTurn == 0 {
					curTurn = 1
					events = append(events, Event{
						DedupKey:     fmt.Sprintf("%s:turn-start:1", sessID),
						SessionID:    sessID,
						EventType:    EventTurnStart,
						TurnNum:      1,
						OccurredAtMs: atMs,
					})
				}
				tName := strings.TrimSpace(tc.Name)
				if tName == "" {
					tName = "tool"
				}
				callID := tc.CallID
				if callID == "" {
					callID = fmt.Sprintf("seq-%d", seqIdx)
				}
				rawPayload := firstText(tc.Arguments, tc.Input)
				targetPath, cmdRaw, summary, spawnTask := extractCodexToolInput(tName, rawPayload)
				callTimeByID[callID] = atMs
				callNameByID[callID] = tName
				if spawnTask != "" {
					callSpawnTaskByID[callID] = spawnTask
				}
				pendingCalls[callID] = true

				events = append(events, Event{
					DedupKey:     fmt.Sprintf("%s:call:%s", sessID, callID),
					SessionID:    sessID,
					EventType:    EventToolCall,
					TurnNum:      curTurn,
					StepNum:      seqIdx,
					ToolName:     tName,
					ToolCallID:   callID,
					Status:       StatusRunning,
					DurationMs:   -1,
					TargetPath:   targetPath,
					CommandRaw:   cmdRaw,
					Summary:      summary,
					OccurredAtMs: atMs,
				})

			case "function_call_output", "custom_tool_call_output":
				var to struct {
					CallID string          `json:"call_id"`
					Output json.RawMessage `json:"output"`
				}
				if json.Unmarshal(env.Payload, &to) != nil {
					continue
				}
				callID := to.CallID
				delete(pendingCalls, callID)
				dur := int64(-1)
				if startAt, ok := callTimeByID[callID]; ok && startAt > 0 && atMs >= startAt {
					dur = atMs - startAt
				}
				rawOut := extractCodexOutputText(to.Output)
				if dur < 0 {
					if wm := reCodexWallTime.FindStringSubmatch(rawOut); len(wm) > 1 {
						if secs, pErr := strconv.ParseFloat(wm[1], 64); pErr == nil {
							dur = int64(secs * 1000)
						}
					}
				}
				var exitPtr *int
				if em := reCodexExitLine.FindStringSubmatch(rawOut); len(em) > 1 {
					if code, cErr := strconv.Atoi(em[1]); cErr == nil {
						exitPtr = &code
					}
				}
				resStatus := StatusSuccess
				if exitPtr != nil && *exitPtr != 0 {
					resStatus = StatusFailed
				}

				spawnedID := ""
				if taskKey := callSpawnTaskByID[callID]; taskKey != "" {
					if cid := childByParentAndTask[[2]string{tr.id, taskKey}]; cid != "" {
						spawnedID = "codex:" + cid
					}
				}
				if spawnedID == "" && callNameByID[callID] == "spawn_agent" && strings.HasPrefix(strings.TrimSpace(rawOut), "{") {
					var spOut struct {
						TaskName string `json:"task_name"`
					}
					if json.Unmarshal([]byte(rawOut), &spOut) == nil && spOut.TaskName != "" {
						if cid := childByParentAndTask[[2]string{tr.id, spOut.TaskName}]; cid != "" {
							spawnedID = "codex:" + cid
						}
					}
				}

				preview := rawOut
				if len(preview) > 2400 {
					preview = strings.ToValidUTF8(preview[:2400], "") + "\n…(已截断)"
				}

				events = append(events, Event{
					DedupKey:         fmt.Sprintf("%s:res:%s", sessID, firstText(callID, strconv.Itoa(seqIdx))),
					SessionID:        sessID,
					EventType:        EventToolResult,
					TurnNum:          max(1, curTurn),
					StepNum:          seqIdx,
					ToolName:         callNameByID[callID],
					ToolCallID:       callID,
					Status:           resStatus,
					DurationMs:       dur,
					ExitCode:         exitPtr,
					StdoutPreview:    preview,
					SpawnedSessionID: spawnedID,
					OccurredAtMs:     atMs,
				})
			}
		}
	}

	if len(events) == 0 {
		return Session{}, nil, fmt.Errorf("empty codex rollout")
	}

	status := StatusEnded
	isRecent := time.Since(time.UnixMilli(lastMs)) <= 10*time.Minute && time.Since(fileModTime) <= 10*time.Minute
	if (openTurn || len(pendingCalls) > 0) && isRecent {
		status = StatusRunning
	} else if lastTurnErrored {
		status = StatusFailed
	}

	title := cs.formatCodexTitle(tr, isSub, parentID, agentPath, nickname, firstPrompt)
	parentSessID := ""
	if parentID != "" {
		parentSessID = "codex:" + parentID
	}
	endedAtMs := int64(0)
	if status != StatusRunning {
		endedAtMs = lastMs
	}

	sess := Session{
		ID:              sessID,
		Source:          SourceCodex,
		NativeSessionID: tr.id,
		ParentSessionID: parentSessID,
		DelegationDepth: depth,
		Title:           title,
		Cwd:             tr.cwd,
		Status:          status,
		StartedAtMs:     startedMs,
		EndedAtMs:       endedAtMs,
		UpdatedAtMs:     max(lastMs, fileModTime.UnixMilli()),
	}
	return sess, events, nil
}

func (cs *codexSyncer) formatCodexTitle(tr codexThreadRow, isSub bool, parentID, agentPath, nickname, firstPrompt string) string {
	if isSub {
		parentTitle := cs.parentTitlesByID[parentID]
		if parentTitle == "" && tr.cwd != "" {
			if fp, ok := ParseFriendlyPath(tr.cwd); ok && fp.Base != "" {
				parentTitle = fp.Base
			}
		}
		if parentTitle == "" {
			parentTitle = "Codex 主会话"
		}
		role := strings.TrimPrefix(agentPath, "/root/")
		if nickname != "" && role != "" {
			role = nickname + " · " + role
		} else {
			role = firstText(nickname, role, tr.title, firstPrompt)
		}
		if role != "" {
			return fmt.Sprintf("%s · 子代理（%s）", TruncateRunes(parentTitle, 18), TruncateRunes(role, 26))
		}
		return parentTitle + " · 子代理"
	}

	title := firstText(tr.title, firstPrompt)
	if title != "" {
		return TruncateRunes(collapseSpaces(title), 38)
	}
	short := tr.id
	if len(short) > 8 {
		short = short[:8]
	}
	return fmt.Sprintf("Codex 会话 (%s)", short)
}

func extractCodexToolInput(toolName, raw string) (targetPath, cmdRaw, summary, spawnTask string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", "", "", ""
	}
	lower := strings.ToLower(toolName)

	// 1. Codex JS-sandbox `exec` tool
	if lower == "exec" && !strings.HasPrefix(trimmed, "{") {
		if m := reCodexExecCmd.FindStringSubmatch(trimmed); len(m) > 1 {
			unq := `"` + m[1] + `"`
			var decoded string
			if json.Unmarshal([]byte(unq), &decoded) == nil {
				cmdRaw = decoded
			} else {
				cmdRaw = m[1]
			}
			cmdRaw = strings.ReplaceAll(cmdRaw, "\n", " ; ")
		} else {
			cmdRaw = TruncateRunes(trimmed, 180)
		}
		return "", cmdRaw, TruncateRunes(cmdRaw, 90), ""
	}

	// 2. JSON-structured arguments
	var args map[string]any
	if json.Unmarshal([]byte(trimmed), &args) == nil && len(args) > 0 {
		for _, k := range []string{"path", "file_path", "target_file", "workdir"} {
			if s := unwrapJSONStr(args[k]); s != "" {
				targetPath = s
				break
			}
		}
		for _, k := range []string{"cmd", "command"} {
			if s := unwrapJSONStr(args[k]); s != "" {
				cmdRaw = s
				break
			}
		}
		if lower == "spawn_agent" {
			spawnTask = unwrapJSONStr(args["task_name"])
			nick := unwrapJSONStr(args["agent_nickname"])
			role := unwrapJSONStr(args["agent_role"])
			summary = firstText(spawnTask, nick, role, "派生协作子代理")
			return targetPath, cmdRaw, summary, spawnTask
		}
		for _, k := range []string{"task_name", "description", "cell_id", "query", "pattern"} {
			if s := unwrapJSONStr(args[k]); s != "" {
				summary = TruncateRunes(s, 96)
				break
			}
		}
		return targetPath, cmdRaw, summary, ""
	}

	return "", TruncateRunes(trimmed, 180), TruncateRunes(trimmed, 90), ""
}

func extractCodexOutputText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var arr []struct {
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &arr) == nil && len(arr) > 0 {
		var parts []string
		for _, item := range arr {
			if strings.TrimSpace(item.Text) != "" {
				parts = append(parts, item.Text)
			}
		}
		return strings.Join(parts, "\n")
	}
	return strings.TrimSpace(string(raw))
}

func cleanCodexPromptSnippet(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = reHTMLTag.ReplaceAllString(s, " ")
	s = strings.ReplaceAll(s, "#", " ")
	return TruncateRunes(collapseSpaces(s), 96)
}
