package agentgraph

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	maxRecentClaudeSessions = 80
	maxClaudeDiscoverItems  = 200
)

var reClaudeExitCode = regexp.MustCompile(`(?i)exit\s+code[:\s]+(-?\d+)`)

type claudeFileStamp struct {
	modNano int64
	size    int64
}

type claudeFileEntry struct {
	nativeID string
	parentID string
	isSub    bool
	path     string
	modTime  time.Time
	size     int64
}

type claudeCodeSyncer struct {
	projectsDir      string
	stamps           map[string]claudeFileStamp
	parentTitlesByID map[string]string
}

func newClaudeCodeSyncer() *claudeCodeSyncer {
	base := strings.TrimSpace(os.Getenv("CLAUDE_CONFIG_DIR"))
	if base == "" {
		home, err := os.UserHomeDir()
		if err != nil || home == "" {
			home = os.Getenv("USERPROFILE")
		}
		if home == "" {
			return &claudeCodeSyncer{}
		}
		base = filepath.Join(home, ".claude")
	}
	return &claudeCodeSyncer{
		projectsDir:      filepath.Join(base, "projects"),
		stamps:           make(map[string]claudeFileStamp),
		parentTitlesByID: make(map[string]string),
	}
}

func (cs *claudeCodeSyncer) scanFiles() []claudeFileEntry {
	if cs == nil || cs.projectsDir == "" {
		return nil
	}
	projDirs, err := os.ReadDir(cs.projectsDir)
	if err != nil {
		return nil
	}
	var out []claudeFileEntry
	for _, proj := range projDirs {
		if !proj.IsDir() {
			continue
		}
		projPath := filepath.Join(cs.projectsDir, proj.Name())
		entries, readErr := os.ReadDir(projPath)
		if readErr != nil {
			continue
		}
		for _, ent := range entries {
			name := ent.Name()
			full := filepath.Join(projPath, name)
			if ent.IsDir() {
				// Newer Claude Code stores subagents under <parent-uuid>/subagents/*.jsonl
				subDir := filepath.Join(full, "subagents")
				subEnts, subErr := os.ReadDir(subDir)
				if subErr != nil {
					continue
				}
				for _, se := range subEnts {
					if se.IsDir() || !strings.HasSuffix(se.Name(), ".jsonl") {
						continue
					}
					sf := filepath.Join(subDir, se.Name())
					info, statErr := os.Stat(sf)
					if statErr != nil || info.IsDir() || info.Size() == 0 {
						continue
					}
					nid := strings.TrimSuffix(se.Name(), ".jsonl")
					out = append(out, claudeFileEntry{
						nativeID: nid,
						parentID: name,
						isSub:    true,
						path:     sf,
						modTime:  info.ModTime(),
						size:     info.Size(),
					})
				}
				continue
			}
			if !strings.HasSuffix(name, ".jsonl") {
				continue
			}
			info, statErr := os.Stat(full)
			if statErr != nil || info.IsDir() || info.Size() == 0 {
				continue
			}
			nid := strings.TrimSuffix(name, ".jsonl")
			out = append(out, claudeFileEntry{
				nativeID: nid,
				isSub:    strings.HasPrefix(name, "agent-"),
				path:     full,
				modTime:  info.ModTime(),
				size:     info.Size(),
			})
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		return out[i].modTime.After(out[j].modTime)
	})
	return out
}

func (cs *claudeCodeSyncer) discover() []SyncCandidate {
	files := cs.scanFiles()
	if len(files) == 0 {
		return nil
	}
	var out []SyncCandidate
	for _, fe := range files {
		if fe.isSub {
			continue
		}
		cwd, title := quickReadClaudeMeta(fe.path)
		if title == "" {
			if pt := cs.parentTitlesByID[fe.nativeID]; pt != "" {
				title = pt
			}
		}
		if title == "" {
			short := fe.nativeID
			if len(short) > 8 {
				short = short[:8]
			}
			title = "Claude Code (" + short + ")"
		}
		out = append(out, SyncCandidate{
			ID:          "claude:" + fe.nativeID,
			NativeID:    fe.nativeID,
			Source:      SourceClaudeCode,
			Title:       TruncateRunes(title, 48),
			Cwd:         cwd,
			UpdatedAtMs: fe.modTime.UnixMilli(),
		})
		if len(out) >= maxClaudeDiscoverItems {
			break
		}
	}
	return out
}

func (cs *claudeCodeSyncer) clearStampsFor(ids map[string]bool) {
	if cs == nil || len(ids) == 0 {
		return
	}
	for id := range ids {
		if strings.HasPrefix(id, "claude:") {
			delete(cs.stamps, strings.TrimPrefix(id, "claude:"))
		}
	}
}

func (cs *claudeCodeSyncer) sync(store *Store, allowedIDs map[string]bool) (bool, error) {
	return cs.syncWithCutoff(store, allowedIDs, time.Time{})
}

func (cs *claudeCodeSyncer) syncWithCutoff(store *Store, allowedIDs map[string]bool, minModTime time.Time) (bool, error) {
	files := cs.scanFiles()
	if len(files) == 0 {
		return false, nil
	}

	var persisted map[string]PersistedStamp
	if len(cs.stamps) == 0 && store != nil {
		persisted = store.LoadPersistedStamps(SourceClaudeCode)
		for nid, ps := range persisted {
			if ps.ParentID == "" && ps.Title != "" {
				cs.parentTitlesByID[nid] = ps.Title
			}
		}
	}

	limit := maxRecentClaudeSessions
	if allowedIDs != nil {
		limit = 300
	}

	var roots []claudeFileEntry
	var subs []claudeFileEntry
	for _, fe := range files {
		if allowedIDs == nil && !minModTime.IsZero() && fe.modTime.Before(minModTime) {
			continue
		}
		if fe.isSub {
			subs = append(subs, fe)
		} else {
			if len(roots) < limit || allowedIDs != nil {
				roots = append(roots, fe)
			}
		}
	}
	ordered := make([]claudeFileEntry, 0, len(roots)+len(subs))
	ordered = append(ordered, roots...)
	ordered = append(ordered, subs...)

	anyChanged := false
	for _, fe := range ordered {
		if allowedIDs != nil {
			matchSelf := allowedIDs["claude:"+fe.nativeID]
			matchParent := fe.parentID != "" && allowedIDs["claude:"+fe.parentID]
			if !matchSelf && !matchParent {
				continue
			}
		}

		modNano := fe.modTime.UnixNano()
		if prev, seen := cs.stamps[fe.nativeID]; seen && prev.modNano == modNano && prev.size == fe.size {
			continue
		}
		if ps, ok := persisted[fe.nativeID]; ok && ps.EventCount > 0 && ps.Status != StatusRunning && ps.UpdatedAtMs >= fe.modTime.UnixMilli() {
			if allowedIDs == nil || !allowedIDs["claude:"+fe.nativeID] {
				cs.stamps[fe.nativeID] = claudeFileStamp{modNano: modNano, size: fe.size}
				continue
			}
		}

		sess, evs, parseErr := cs.parseClaudeFile(fe)
		if parseErr != nil || (len(evs) == 0 && sess.Title == "") {
			cs.stamps[fe.nativeID] = claudeFileStamp{modNano: modNano, size: fe.size}
			continue
		}
		if sess.DelegationDepth == 0 && sess.Title != "" {
			cs.parentTitlesByID[fe.nativeID] = sess.Title
		}
		changed, upsertErr := store.UpsertSessionBundle(sess, evs)
		if upsertErr == nil {
			cs.stamps[fe.nativeID] = claudeFileStamp{modNano: modNano, size: fe.size}
			if changed {
				anyChanged = true
			}
		}
	}
	return anyChanged, nil
}

type claudeLine struct {
	Type          string          `json:"type"`
	UUID          string          `json:"uuid"`
	ParentUUID    string          `json:"parentUuid"`
	SessionID     string          `json:"sessionId"`
	Cwd           string          `json:"cwd"`
	Timestamp     string          `json:"timestamp"`
	IsSidechain   bool            `json:"isSidechain"`
	IsMeta        bool            `json:"isMeta"`
	Summary       string          `json:"summary"`
	Message       *claudeMessage  `json:"message"`
	ToolUseResult json.RawMessage `json:"toolUseResult"`
}

type claudeMessage struct {
	ID      string          `json:"id"`
	Role    string          `json:"role"`
	Model   string          `json:"model"`
	Content json.RawMessage `json:"content"`
	Usage   *claudeUsage    `json:"usage"`
}

type claudeUsage struct {
	InputTokens              int `json:"input_tokens"`
	OutputTokens             int `json:"output_tokens"`
	CacheCreationInputTokens int `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int `json:"cache_read_input_tokens"`
}

type claudeContentBlock struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	Content   json.RawMessage `json:"content"`
	IsError   bool            `json:"is_error"`
}

type claudePendingCall struct {
	toolName string
	turnNum  int
	stepNum  int
	callMs   int64
}

func parseClaudeTimestampMs(raw string, fallback int64) int64 {
	s := strings.TrimSpace(raw)
	if s == "" {
		return fallback
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.UnixMilli()
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UnixMilli()
	}
	return fallback
}

func cleanClaudePrompt(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// Skip internal CLI command wrappers with no user prompt text
	if strings.HasPrefix(s, "<local-command-") || strings.HasPrefix(s, "<command-name>") {
		return ""
	}
	return collapseSpaces(s)
}

func extractClaudeTextFromRaw(raw json.RawMessage) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return ""
	}
	if strings.HasPrefix(trimmed, `"`) {
		var s string
		if json.Unmarshal(raw, &s) == nil {
			return strings.TrimSpace(s)
		}
		return ""
	}
	if strings.HasPrefix(trimmed, "[") {
		var blocks []claudeContentBlock
		if json.Unmarshal(raw, &blocks) == nil {
			var parts []string
			for _, b := range blocks {
				if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
					parts = append(parts, strings.TrimSpace(b.Text))
				}
			}
			return strings.Join(parts, "\n")
		}
	}
	return ""
}

func quickReadClaudeMeta(path string) (cwd string, title string) {
	f, err := os.Open(path)
	if err != nil {
		return "", ""
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	for i := 0; i < 200 && sc.Scan(); i++ {
		var line claudeLine
		if json.Unmarshal(sc.Bytes(), &line) != nil {
			continue
		}
		if cwd == "" && line.Cwd != "" {
			cwd = line.Cwd
		}
		if line.Type == "summary" && strings.TrimSpace(line.Summary) != "" {
			return cwd, strings.TrimSpace(line.Summary)
		}
		if title == "" && line.Type == "user" && !line.IsMeta && line.Message != nil {
			txt := cleanClaudePrompt(extractClaudeTextFromRaw(line.Message.Content))
			if txt != "" {
				title = txt
			}
		}
		if cwd != "" && title != "" {
			return cwd, title
		}
	}
	return cwd, title
}

func extractClaudeToolInput(toolName string, raw json.RawMessage) (targetPath, cmdRaw, summary string) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || !strings.HasPrefix(trimmed, "{") {
		return "", "", ""
	}
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return "", "", ""
	}
	str := func(keys ...string) string {
		for _, k := range keys {
			if v, ok := m[k]; ok {
				if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
					return strings.TrimSpace(s)
				}
			}
		}
		return ""
	}
	lower := strings.ToLower(toolName)
	targetPath = str("file_path", "notebook_path", "path")
	cmdRaw = str("command", "cmd")
	summary = str("description", "pattern", "query", "url", "prompt", "subject")
	if lower == "bash" && summary == "" && cmdRaw != "" {
		summary = TruncateRunes(strings.ReplaceAll(cmdRaw, "\n", " ; "), 90)
	}
	return targetPath, cmdRaw, summary
}

func extractClaudeAgentID(raw json.RawMessage) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || !strings.HasPrefix(trimmed, "{") {
		return ""
	}
	var m struct {
		AgentID string `json:"agentId"`
	}
	if json.Unmarshal(raw, &m) == nil {
		return strings.TrimSpace(m.AgentID)
	}
	return ""
}

func (cs *claudeCodeSyncer) parseClaudeFile(fe claudeFileEntry) (Session, []Event, error) {
	f, err := os.Open(fe.path)
	if err != nil {
		return Session{}, nil, err
	}
	defer f.Close()

	sessID := "claude:" + fe.nativeID
	parentNativeID := fe.parentID
	isSub := fe.isSub
	cwd := ""
	summaryTitle := ""
	firstPrompt := ""
	startedMs := int64(0)
	lastMs := int64(0)
	turnNum := 0
	stepNum := 0
	turnOpen := false
	lastAssistantReply := ""
	hasRealTurn := false

	seenToolCalls := make(map[string]bool)
	seenToolResults := make(map[string]bool)
	pendingCalls := make(map[string]claudePendingCall)
	usageByMsg := make(map[string]claudeUsage)
	var msgUsageOrder []string
	var events []Event

	closeTurn := func(atMs int64) {
		if !turnOpen || turnNum <= 0 {
			return
		}
		reply := TruncateRunes(lastAssistantReply, 320)
		events = append(events, Event{
			DedupKey:      fmt.Sprintf("%s:turn-end:%d", sessID, turnNum),
			SessionID:     sessID,
			EventType:     EventTurnEnd,
			TurnNum:       turnNum,
			Status:        StatusSuccess,
			DurationMs:    -1,
			StdoutPreview: reply,
			OccurredAtMs:  atMs,
		})
		turnOpen = false
		lastAssistantReply = ""
	}

	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 128*1024), 16*1024*1024)
	for sc.Scan() {
		var line claudeLine
		if json.Unmarshal(sc.Bytes(), &line) != nil {
			continue
		}
		tsMs := parseClaudeTimestampMs(line.Timestamp, fe.modTime.UnixMilli())
		if startedMs == 0 && tsMs > 0 {
			startedMs = tsMs
		}
		if tsMs > lastMs {
			lastMs = tsMs
		}
		if cwd == "" && line.Cwd != "" {
			cwd = line.Cwd
		}
		if fe.isSub && parentNativeID == "" && line.SessionID != "" && line.SessionID != fe.nativeID {
			parentNativeID = line.SessionID
		}

		switch line.Type {
		case "summary":
			if strings.TrimSpace(line.Summary) != "" {
				summaryTitle = strings.TrimSpace(line.Summary)
			}

		case "user":
			if line.Message == nil {
				continue
			}
			// Check for tool_result blocks first
			trimmed := strings.TrimSpace(string(line.Message.Content))
			if strings.HasPrefix(trimmed, "[") {
				var blocks []claudeContentBlock
				if json.Unmarshal(line.Message.Content, &blocks) == nil {
					var promptParts []string
					for _, b := range blocks {
						switch b.Type {
						case "tool_result":
							if b.ToolUseID == "" || seenToolResults[b.ToolUseID] {
								continue
							}
							seenToolResults[b.ToolUseID] = true
							pc, ok := pendingCalls[b.ToolUseID]
							delete(pendingCalls, b.ToolUseID)
							tNum := turnNum
							sNum := stepNum
							tName := "tool"
							dur := int64(-1)
							if ok {
								tNum = pc.turnNum
								sNum = pc.stepNum
								tName = pc.toolName
								if pc.callMs > 0 && tsMs >= pc.callMs {
									dur = tsMs - pc.callMs
								}
							}
							outText := extractClaudeTextFromRaw(b.Content)
							status := StatusSuccess
							var exitCode *int
							if m := reClaudeExitCode.FindStringSubmatch(outText); len(m) > 1 {
								if code, cErr := strconv.Atoi(m[1]); cErr == nil {
									exitCode = &code
									if code != 0 {
										status = StatusFailed
									}
								}
							}
							if b.IsError {
								status = StatusFailed
							}
							spawnedID := ""
							if agID := extractClaudeAgentID(line.ToolUseResult); agID != "" {
								spawnedID = "claude:agent-" + agID
							}
							events = append(events, Event{
								DedupKey:         fmt.Sprintf("%s:result:%s", sessID, b.ToolUseID),
								SessionID:        sessID,
								EventType:        EventToolResult,
								TurnNum:          tNum,
								StepNum:          sNum,
								ToolName:         tName,
								ToolCallID:       b.ToolUseID,
								Status:           status,
								DurationMs:       dur,
								ExitCode:         exitCode,
								StdoutPreview:    TruncateRunes(outText, 1200),
								SpawnedSessionID: spawnedID,
								OccurredAtMs:     tsMs,
							})
						case "text":
							if !line.IsMeta {
								if cleaned := cleanClaudePrompt(b.Text); cleaned != "" {
									promptParts = append(promptParts, cleaned)
								}
							}
						}
					}
					if len(promptParts) > 0 {
						prompt := strings.Join(promptParts, " ")
						closeTurn(tsMs)
						turnNum++
						stepNum = 0
						turnOpen = true
						hasRealTurn = true
						if firstPrompt == "" {
							firstPrompt = prompt
						}
						events = append(events, Event{
							DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, turnNum),
							SessionID:    sessID,
							EventType:    EventTurnStart,
							TurnNum:      turnNum,
							Status:       StatusSuccess,
							DurationMs:   -1,
							Summary:      TruncateRunes(prompt, 400),
							OccurredAtMs: tsMs,
						})
					}
					continue
				}
			}

			if !line.IsMeta {
				prompt := cleanClaudePrompt(extractClaudeTextFromRaw(line.Message.Content))
				if prompt != "" {
					closeTurn(tsMs)
					turnNum++
					stepNum = 0
					turnOpen = true
					hasRealTurn = true
					if firstPrompt == "" {
						firstPrompt = prompt
					}
					events = append(events, Event{
						DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, turnNum),
						SessionID:    sessID,
						EventType:    EventTurnStart,
						TurnNum:      turnNum,
						Status:       StatusSuccess,
						DurationMs:   -1,
						Summary:      TruncateRunes(prompt, 400),
						OccurredAtMs: tsMs,
					})
				}
			}

		case "assistant":
			if line.Message == nil {
				continue
			}
			// Deduplicate token usage across streaming chunks with the same message.id
			if line.Message.Usage != nil && line.Message.ID != "" {
				u := *line.Message.Usage
				if prev, exists := usageByMsg[line.Message.ID]; !exists {
					msgUsageOrder = append(msgUsageOrder, line.Message.ID)
					usageByMsg[line.Message.ID] = u
				} else {
					if u.InputTokens > prev.InputTokens {
						prev.InputTokens = u.InputTokens
					}
					if u.OutputTokens > prev.OutputTokens {
						prev.OutputTokens = u.OutputTokens
					}
					if u.CacheCreationInputTokens > prev.CacheCreationInputTokens {
						prev.CacheCreationInputTokens = u.CacheCreationInputTokens
					}
					if u.CacheReadInputTokens > prev.CacheReadInputTokens {
						prev.CacheReadInputTokens = u.CacheReadInputTokens
					}
					usageByMsg[line.Message.ID] = prev
				}
			}

			trimmed := strings.TrimSpace(string(line.Message.Content))
			if strings.HasPrefix(trimmed, "[") {
				var blocks []claudeContentBlock
				if json.Unmarshal(line.Message.Content, &blocks) == nil {
					for _, b := range blocks {
						switch b.Type {
						case "text":
							if t := strings.TrimSpace(b.Text); t != "" {
								lastAssistantReply = t
							}
						case "tool_use":
							if b.ID == "" || seenToolCalls[b.ID] {
								continue
							}
							seenToolCalls[b.ID] = true
							if turnNum == 0 {
								turnNum = 1
								turnOpen = true
								events = append(events, Event{
									DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, turnNum),
									SessionID:    sessID,
									EventType:    EventTurnStart,
									TurnNum:      turnNum,
									Status:       StatusSuccess,
									DurationMs:   -1,
									Summary:      firstText(summaryTitle, "Claude Code session"),
									OccurredAtMs: tsMs,
								})
							}
							stepNum++
							tName := firstText(b.Name, "tool")
							targetPath, cmdRaw, summary := extractClaudeToolInput(tName, b.Input)
							pendingCalls[b.ID] = claudePendingCall{
								toolName: tName,
								turnNum:  turnNum,
								stepNum:  stepNum,
								callMs:   tsMs,
							}
							events = append(events, Event{
								DedupKey:     fmt.Sprintf("%s:call:%s", sessID, b.ID),
								SessionID:    sessID,
								EventType:    EventToolCall,
								TurnNum:      turnNum,
								StepNum:      stepNum,
								ToolName:     tName,
								ToolCallID:   b.ID,
								Status:       StatusRunning,
								DurationMs:   -1,
								TargetPath:   targetPath,
								CommandRaw:   cmdRaw,
								Summary:      TruncateRunes(summary, 240),
								OccurredAtMs: tsMs,
							})
						}
					}
				}
			} else if t := extractClaudeTextFromRaw(line.Message.Content); t != "" {
				lastAssistantReply = t
			}
		}
	}

	if len(events) == 0 && !hasRealTurn {
		return Session{}, nil, nil
	}

	// Assign deduplicated token usage totals to the last event so session calibration captures exact totals
	var totalIn, totalOut, totalCache int
	for _, msgID := range msgUsageOrder {
		u := usageByMsg[msgID]
		totalIn += u.InputTokens + u.CacheCreationInputTokens
		totalOut += u.OutputTokens
		totalCache += u.CacheReadInputTokens
	}
	if len(events) > 0 && (totalIn > 0 || totalOut > 0 || totalCache > 0) {
		last := &events[len(events)-1]
		last.InputTokens += totalIn
		last.OutputTokens += totalOut
		last.CacheReadTokens += totalCache
	}

	recentWrite := time.Since(fe.modTime) <= 12*time.Second
	status := StatusEnded
	if recentWrite && (len(pendingCalls) > 0 || (turnOpen && strings.TrimSpace(lastAssistantReply) == "")) {
		status = StatusRunning
	}

	if status != StatusRunning {
		for id, pc := range pendingCalls {
			events = append(events, Event{
				DedupKey:     fmt.Sprintf("%s:result:%s", sessID, id),
				SessionID:    sessID,
				EventType:    EventToolResult,
				TurnNum:      pc.turnNum,
				StepNum:      pc.stepNum,
				ToolName:     pc.toolName,
				ToolCallID:   id,
				Status:       StatusSuccess,
				DurationMs:   -1,
				OccurredAtMs: max(lastMs, pc.callMs),
			})
		}
		closeTurn(lastMs)
	}

	if startedMs == 0 {
		startedMs = fe.modTime.UnixMilli()
	}
	if lastMs < startedMs {
		lastMs = startedMs
	}

	depth := 0
	parentSessID := ""
	if isSub && parentNativeID != "" {
		depth = 1
		parentSessID = "claude:" + parentNativeID
	}

	title := cs.formatTitle(fe, isSub, parentNativeID, cwd, summaryTitle, firstPrompt)
	endedAtMs := int64(0)
	if status != StatusRunning {
		endedAtMs = lastMs
	}

	sess := Session{
		ID:              sessID,
		Source:          SourceClaudeCode,
		NativeSessionID: fe.nativeID,
		ParentSessionID: parentSessID,
		DelegationDepth: depth,
		Title:           title,
		Cwd:             cwd,
		Status:          status,
		StartedAtMs:     startedMs,
		EndedAtMs:       endedAtMs,
		UpdatedAtMs:     max(lastMs, fe.modTime.UnixMilli()),
	}
	return sess, events, nil
}

func (cs *claudeCodeSyncer) formatTitle(fe claudeFileEntry, isSub bool, parentID, cwd, summaryTitle, firstPrompt string) string {
	if isSub {
		parentTitle := cs.parentTitlesByID[parentID]
		if parentTitle == "" && cwd != "" {
			if fp, ok := ParseFriendlyPath(cwd); ok && fp.Base != "" {
				parentTitle = fp.Base
			}
		}
		if parentTitle == "" {
			parentTitle = "Claude Code"
		}
		role := firstText(summaryTitle, firstPrompt)
		if role != "" {
			return fmt.Sprintf("%s · 子代理（%s）", TruncateRunes(parentTitle, 18), TruncateRunes(role, 26))
		}
		return parentTitle + " · 子代理"
	}
	title := firstText(summaryTitle, firstPrompt)
	if title != "" {
		return TruncateRunes(collapseSpaces(title), 38)
	}
	short := fe.nativeID
	if len(short) > 8 {
		short = short[:8]
	}
	return fmt.Sprintf("Claude Code (%s)", short)
}
