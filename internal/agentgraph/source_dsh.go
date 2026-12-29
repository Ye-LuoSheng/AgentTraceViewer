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

	"github.com/klauspost/compress/zstd"
)

const maxRecentDSHSessions = 64

var (
	reDSHExitCode        = regexp.MustCompile(`(?i)exit\s+code:\s*(-?\d+)`)
	reDSHStartedSubagent = regexp.MustCompile(`(?i)started\s+subagent\s+([0-9a-f\-]{36})`)
)

type dshFileStamp struct {
	modNano int64
	size    int64
	metaSig string
}

type dshWorkspaceEntry struct {
	Path       string   `json:"path"`
	Title      string   `json:"title"`
	SessionIDs []string `json:"sessionIds"`
}

type dshWorkspaceFile struct {
	Tables struct {
		Workspaces map[string]dshWorkspaceEntry `json:"workspaces"`
	} `json:"tables"`
}

type dshSyncer struct {
	rootDir          string
	sessionsDir      string
	workspacePath    string
	wsModNano        int64
	wsTitleBySess    map[string]string
	wsTitleByPath    map[string]string
	stamps           map[string]dshFileStamp
	parentTitlesByID map[string]string
}

func newDSHSyncer() *dshSyncer {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		home = os.Getenv("USERPROFILE")
	}
	if home == "" {
		return &dshSyncer{}
	}
	root := filepath.Join(home, ".dsh")
	return &dshSyncer{
		rootDir:          root,
		sessionsDir:      filepath.Join(root, "sessions"),
		workspacePath:    filepath.Join(root, "storages", "workspace.json"),
		wsTitleBySess:    make(map[string]string),
		wsTitleByPath:    make(map[string]string),
		stamps:           make(map[string]dshFileStamp),
		parentTitlesByID: make(map[string]string),
	}
}

func (ds *dshSyncer) refreshWorkspaces() {
	info, err := os.Stat(ds.workspacePath)
	if err != nil || info.IsDir() || info.Size() == 0 {
		return
	}
	if info.ModTime().UnixNano() == ds.wsModNano && len(ds.wsTitleBySess) > 0 {
		return
	}
	raw, err := os.ReadFile(ds.workspacePath)
	if err != nil {
		return
	}
	var wf dshWorkspaceFile
	if json.Unmarshal(raw, &wf) != nil {
		return
	}
	bySess := make(map[string]string)
	byPath := make(map[string]string)
	for _, ws := range wf.Tables.Workspaces {
		t := strings.TrimSpace(ws.Title)
		if t == "" {
			continue
		}
		if ws.Path != "" {
			byPath[strings.ToLower(filepath.Clean(ws.Path))] = t
		}
		for _, sid := range ws.SessionIDs {
			bySess[strings.TrimSpace(sid)] = t
		}
	}
	ds.wsTitleBySess = bySess
	ds.wsTitleByPath = byPath
	ds.wsModNano = info.ModTime().UnixNano()
}

func (ds *dshSyncer) discover() []SyncCandidate {
	if ds == nil || ds.sessionsDir == "" {
		return nil
	}
	if _, err := os.Stat(ds.sessionsDir); err != nil {
		return nil
	}
	ds.refreshWorkspaces()
	wsDirs, err := os.ReadDir(ds.sessionsDir)
	if err != nil {
		return nil
	}
	var out []SyncCandidate
	for _, wsEnt := range wsDirs {
		if !wsEnt.IsDir() {
			continue
		}
		wsSub := filepath.Join(ds.sessionsDir, wsEnt.Name())
		sessDirs, readErr := os.ReadDir(wsSub)
		if readErr != nil {
			continue
		}
		for _, sEnt := range sessDirs {
			if !sEnt.IsDir() {
				continue
			}
			sid := sEnt.Name()
			if !strings.HasPrefix(sid, "session-") {
				continue
			}
			lp := filepath.Join(wsSub, sid, "session.v4.jsonl.zstd")
			info, statErr := os.Stat(lp)
			if statErr != nil || info.IsDir() || info.Size() == 0 {
				lpPlain := filepath.Join(wsSub, sid, "session.v4.jsonl")
				info, statErr = os.Stat(lpPlain)
				if statErr != nil || info.IsDir() || info.Size() == 0 {
					continue
				}
			}
			title := ds.wsTitleBySess[sid]
			if pt := ds.parentTitlesByID[sid]; pt != "" {
				title = pt
			}
			if title == "" {
				short := strings.TrimPrefix(sid, "session-")
				if len(short) > 8 {
					short = short[:8]
				}
				title = "DSH 会话 (" + short + ")"
			}
			out = append(out, SyncCandidate{
				ID:          "dsh:" + sid,
				NativeID:    sid,
				Source:      SourceDeepSeekDSH,
				Title:       title,
				UpdatedAtMs: info.ModTime().UnixMilli(),
			})
		}
	}
	return out
}

func (ds *dshSyncer) clearStampsFor(ids map[string]bool) {
	if ds == nil || len(ids) == 0 {
		return
	}
	for id := range ids {
		if strings.HasPrefix(id, "dsh:") {
			delete(ds.stamps, strings.TrimPrefix(id, "dsh:"))
		}
	}
}

func (ds *dshSyncer) sync(store *Store, allowedIDs map[string]bool) (bool, error) {
	return ds.syncWithCutoff(store, allowedIDs, time.Time{})
}

func (ds *dshSyncer) syncWithCutoff(store *Store, allowedIDs map[string]bool, minModTime time.Time) (bool, error) {
	if ds == nil || ds.sessionsDir == "" {
		return false, nil
	}
	if _, err := os.Stat(ds.sessionsDir); err != nil {
		return false, nil
	}

	ds.refreshWorkspaces()

	wsDirs, err := os.ReadDir(ds.sessionsDir)
	if err != nil {
		return false, nil
	}

	type candidate struct {
		nativeID string
		logPath  string
		modTime  time.Time
		size     int64
		isRoot   bool
	}
	var cands []candidate

	for _, wsEnt := range wsDirs {
		if !wsEnt.IsDir() {
			continue
		}
		wsSub := filepath.Join(ds.sessionsDir, wsEnt.Name())
		sessDirs, readErr := os.ReadDir(wsSub)
		if readErr != nil {
			continue
		}
		for _, sEnt := range sessDirs {
			if !sEnt.IsDir() {
				continue
			}
			sid := sEnt.Name()
			lp := filepath.Join(wsSub, sid, "session.v4.jsonl.zstd")
			info, statErr := os.Stat(lp)
			if statErr != nil || info.IsDir() || info.Size() == 0 {
				lpPlain := filepath.Join(wsSub, sid, "session.v4.jsonl")
				info, statErr = os.Stat(lpPlain)
				if statErr != nil || info.IsDir() || info.Size() == 0 {
					continue
				}
				lp = lpPlain
			}
			if allowedIDs == nil && !minModTime.IsZero() && info.ModTime().Before(minModTime) {
				continue
			}
			cands = append(cands, candidate{
				nativeID: sid,
				logPath:  lp,
				modTime:  info.ModTime(),
				size:     info.Size(),
				isRoot:   strings.HasPrefix(sid, "session-"),
			})
		}
	}

	if len(cands) == 0 {
		return false, nil
	}

	sort.Slice(cands, func(i, j int) bool {
		return cands[i].modTime.After(cands[j].modTime)
	})
	if allowedIDs == nil && len(cands) > maxRecentDSHSessions {
		cands = cands[:maxRecentDSHSessions]
	}

	// Process newest root sessions ("session-*") first, then newest subagent sessions,
	// so parent titles are ready and recent work appears immediately!
	sort.SliceStable(cands, func(i, j int) bool {
		if cands[i].isRoot != cands[j].isRoot {
			return cands[i].isRoot
		}
		return cands[i].modTime.After(cands[j].modTime)
	})

	var persisted map[string]PersistedStamp
	if len(ds.stamps) == 0 && store != nil {
		persisted = store.LoadPersistedStamps(SourceDeepSeekDSH)
		for nid, ps := range persisted {
			if ps.ParentID == "" && ps.Title != "" {
				ds.parentTitlesByID[nid] = ps.Title
			}
		}
	}

	anyChanged := false
	syncedParents := make(map[string]bool)
	for _, c := range cands {
		if allowedIDs != nil && c.isRoot && !allowedIDs["dsh:"+c.nativeID] {
			continue
		}
		timeoutIdle := time.Since(c.modTime) > 10*time.Minute
		wsTitle := ds.wsTitleBySess[c.nativeID]
		metaSig := fmt.Sprintf("%s|%t", wsTitle, timeoutIdle)
		modNano := c.modTime.UnixNano()
		if prev, seen := ds.stamps[c.nativeID]; seen && prev.modNano == modNano && prev.size == c.size && prev.metaSig == metaSig {
			if c.isRoot {
				syncedParents[c.nativeID] = true
			}
			continue
		}
		if ps, ok := persisted[c.nativeID]; ok && ps.EventCount > 0 && ps.Status != StatusRunning && ps.UpdatedAtMs >= c.modTime.UnixMilli() {
			if allowedIDs == nil || !allowedIDs["dsh:"+c.nativeID] {
				ds.stamps[c.nativeID] = dshFileStamp{modNano: modNano, size: c.size, metaSig: metaSig}
				if c.isRoot {
					syncedParents[c.nativeID] = true
				}
				continue
			}
		}

		sess, evs, parseErr := ds.parseDSHSession(c.nativeID, c.logPath, c.modTime)
		if parseErr != nil {
			continue
		}
		if allowedIDs != nil && !allowedIDs[sess.ID] && !allowedIDs[sess.ParentSessionID] && !syncedParents[strings.TrimPrefix(sess.ParentSessionID, "dsh:")] {
			continue
		}
		if sess.DelegationDepth == 0 && sess.Title != "" {
			ds.parentTitlesByID[c.nativeID] = sess.Title
			syncedParents[c.nativeID] = true
		}
		changed, upsertErr := store.UpsertSessionBundle(sess, evs)
		if upsertErr == nil {
			ds.stamps[c.nativeID] = dshFileStamp{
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

type dshEnvelope struct {
	Type            string          `json:"type"`
	ID              string          `json:"id"`
	CreatedAt       int64           `json:"createdAt"`
	Cwd             string          `json:"cwd"`
	ParentSession   string          `json:"parentSession"`
	Origin          string          `json:"origin"`
	DelegationDepth int             `json:"delegationDepth"`
	Seq             int             `json:"seq"`
	Time            int64           `json:"time"`
	Data            json.RawMessage `json:"data"`
}

func (ds *dshSyncer) parseDSHSession(fallbackID, logPath string, fileModTime time.Time) (Session, []Event, error) {
	f, err := os.Open(logPath)
	if err != nil {
		return Session{}, nil, err
	}
	defer f.Close()

	var scanner *bufio.Scanner
	var zdec *zstd.Decoder
	if strings.HasSuffix(strings.ToLower(logPath), ".zstd") {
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

	nativeID := fallbackID
	sessID := "dsh:" + nativeID
	parentNativeID := ""
	cwd := ""
	delegationDepth := 0
	isSubagent := false
	subagentLabel := ""
	sessionTitle := ""
	firstPrompt := ""

	startedMs := int64(0)
	lastMs := int64(0)
	curTurn := 0
	openTurn := false
	lastTurnErrored := false

	type jobSettleInfo struct {
		durationMs int64
		exitCode   *int
		failed     bool
	}
	settledByCallID := make(map[string]jobSettleInfo)
	callTimeByID := make(map[string]int64)
	callNameByID := make(map[string]string)
	callSpawnKeyByID := make(map[string]string) // callID -> teammate name or label
	memberIDByName := make(map[string]string)   // teammate name -> child native session ID
	catalogIDByLabel := make(map[string]string) // subagent label -> child native session ID
	pendingCalls := make(map[string]bool)

	var events []Event
	turnHasPrompt := make(map[int]bool)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var env dshEnvelope
		if json.Unmarshal([]byte(line), &env) != nil {
			continue
		}
		atMs := env.Time
		if atMs <= 0 {
			atMs = env.CreatedAt
		}
		if atMs > 0 {
			if startedMs == 0 || atMs < startedMs {
				startedMs = atMs
			}
			if atMs > lastMs {
				lastMs = atMs
			}
		}

		switch env.Type {
		case "session":
			if env.ID != "" {
				nativeID = env.ID
				sessID = "dsh:" + nativeID
			}
			if env.Cwd != "" {
				cwd = env.Cwd
			}
			if env.ParentSession != "" {
				parentNativeID = env.ParentSession
			}
			if env.DelegationDepth > 0 {
				delegationDepth = env.DelegationDepth
			}
			if env.Origin == "subagent" || parentNativeID != "" || delegationDepth > 0 {
				isSubagent = true
				if delegationDepth <= 0 {
					delegationDepth = 1
				}
			}

		case "subagent/descriptor":
			var d struct {
				Label string `json:"label"`
			}
			if json.Unmarshal(env.Data, &d) == nil && strings.TrimSpace(d.Label) != "" {
				subagentLabel = strings.TrimSpace(d.Label)
			}

		case "session/title":
			var d struct {
				Title string `json:"title"`
			}
			if json.Unmarshal(env.Data, &d) == nil && strings.TrimSpace(d.Title) != "" {
				sessionTitle = cleanDSHTitle(d.Title)
			}

		case "team/member":
			var d struct {
				Member struct {
					ID          string `json:"id"`
					Name        string `json:"name"`
					Description string `json:"description"`
				} `json:"member"`
			}
			if json.Unmarshal(env.Data, &d) == nil && d.Member.ID != "" {
				if d.Member.Name != "" {
					memberIDByName[d.Member.Name] = d.Member.ID
				}
				if d.Member.Description != "" {
					catalogIDByLabel[strings.TrimSpace(d.Member.Description)] = d.Member.ID
				}
			}

		case "subagent/catalog":
			var d struct {
				ChildID string `json:"childId"`
				Label   string `json:"label"`
			}
			if json.Unmarshal(env.Data, &d) == nil && d.ChildID != "" && strings.TrimSpace(d.Label) != "" {
				catalogIDByLabel[strings.TrimSpace(d.Label)] = d.ChildID
			}

		case "turn/start":
			var d struct {
				Turn int `json:"turn"`
			}
			_ = json.Unmarshal(env.Data, &d)
			if d.Turn > 0 {
				curTurn = d.Turn
			} else {
				curTurn++
			}
			openTurn = true
			lastTurnErrored = false
			events = append(events, Event{
				DedupKey:     fmt.Sprintf("%s:turn-start:%d", sessID, curTurn),
				SessionID:    sessID,
				EventType:    EventTurnStart,
				TurnNum:      curTurn,
				OccurredAtMs: atMs,
			})

		case "turn/end":
			var d struct {
				Turn   int `json:"turn"`
				Reason struct {
					Kind string `json:"kind"`
				} `json:"reason"`
			}
			_ = json.Unmarshal(env.Data, &d)
			tn := curTurn
			if d.Turn > 0 {
				tn = d.Turn
			}
			openTurn = false
			if d.Reason.Kind == "error" || d.Reason.Kind == "failed" {
				lastTurnErrored = true
			}
			events = append(events, Event{
				DedupKey:     fmt.Sprintf("%s:turn-end:%d", sessID, max(1, tn)),
				SessionID:    sessID,
				EventType:    EventTurnEnd,
				TurnNum:      max(1, tn),
				OccurredAtMs: atMs,
			})

		case "user/message":
			var d struct {
				Turn    int `json:"turn"`
				Message struct {
					Content []struct {
						Type string `json:"type"`
						Text string `json:"text"`
					} `json:"content"`
				} `json:"message"`
			}
			if json.Unmarshal(env.Data, &d) == nil {
				tn := curTurn
				if d.Turn > 0 {
					tn = d.Turn
					if tn > curTurn {
						curTurn = tn
					}
				}
				if tn <= 0 {
					tn = 1
					curTurn = 1
				}
				var parts []string
				for _, c := range d.Message.Content {
					if c.Type == "text" && strings.TrimSpace(c.Text) != "" {
						parts = append(parts, c.Text)
					}
				}
				rawPrompt := strings.Join(parts, " ")
				snippet := cleanDSHPromptSnippet(rawPrompt)
				if firstPrompt == "" && snippet != "" {
					firstPrompt = snippet
				}
				if snippet != "" && !turnHasPrompt[tn] {
					turnHasPrompt[tn] = true
					// Backfill summary onto the turn's TURN_START event if already emitted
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

		case "assistant/message":
			var d struct {
				Turn  int `json:"turn"`
				Step  int `json:"step"`
				Usage struct {
					InputTokens     int `json:"inputTokens"`
					OutputTokens    int `json:"outputTokens"`
					CacheReadTokens int `json:"cacheReadTokens"`
				} `json:"usage"`
			}
			if json.Unmarshal(env.Data, &d) == nil {
				if d.Usage.InputTokens > 0 || d.Usage.OutputTokens > 0 || d.Usage.CacheReadTokens > 0 {
					tn := max(1, curTurn)
					if d.Turn > 0 {
						tn = d.Turn
					}
					events = append(events, Event{
						DedupKey:        fmt.Sprintf("%s:usage:%d", sessID, env.Seq),
						SessionID:       sessID,
						EventType:       EventTurnEnd,
						TurnNum:         tn,
						StepNum:         env.Seq,
						InputTokens:     d.Usage.InputTokens,
						OutputTokens:    d.Usage.OutputTokens,
						CacheReadTokens: d.Usage.CacheReadTokens,
						OccurredAtMs:    atMs,
					})
				}
			}

		case "tool/call":
			var d struct {
				Turn      int    `json:"turn"`
				Step      int    `json:"step"`
				CallID    string `json:"callId"`
				Name      string `json:"name"`
				Arguments string `json:"arguments"`
			}
			if json.Unmarshal(env.Data, &d) == nil {
				tn := max(1, curTurn)
				if d.Turn > 0 {
					tn = d.Turn
				}
				tName := strings.TrimSpace(d.Name)
				if tName == "" {
					tName = "tool"
				}
				callID := d.CallID
				if callID == "" {
					callID = fmt.Sprintf("seq-%d", env.Seq)
				}
				targetPath, cmdRaw, summary, spawnKey := extractDSHToolArgs(tName, d.Arguments)
				callTimeByID[callID] = atMs
				callNameByID[callID] = tName
				if spawnKey != "" {
					callSpawnKeyByID[callID] = spawnKey
				}
				pendingCalls[callID] = true

				events = append(events, Event{
					DedupKey:     fmt.Sprintf("%s:call:%s", sessID, callID),
					SessionID:    sessID,
					EventType:    EventToolCall,
					TurnNum:      tn,
					StepNum:      env.Seq,
					ToolName:     tName,
					ToolCallID:   callID,
					Status:       StatusRunning,
					DurationMs:   -1,
					TargetPath:   targetPath,
					CommandRaw:   cmdRaw,
					Summary:      summary,
					OccurredAtMs: atMs,
				})
			}

		case "job/settled":
			var d struct {
				StartedAt  int64  `json:"startedAt"`
				FinishedAt int64  `json:"finishedAt"`
				Status     string `json:"status"`
				Detail     string `json:"detail"`
				ToolCall   struct {
					CallID string `json:"callId"`
				} `json:"toolCall"`
			}
			if json.Unmarshal(env.Data, &d) == nil && d.ToolCall.CallID != "" {
				dur := int64(-1)
				if d.StartedAt > 0 && d.FinishedAt >= d.StartedAt {
					dur = d.FinishedAt - d.StartedAt
				}
				var exitPtr *int
				if m := reDSHExitCode.FindStringSubmatch(d.Detail); len(m) > 1 {
					if code, convErr := strconv.Atoi(m[1]); convErr == nil {
						exitPtr = &code
					}
				}
				failed := (exitPtr != nil && *exitPtr != 0) || strings.EqualFold(d.Status, "failed") || strings.EqualFold(d.Status, "error")
				settledByCallID[d.ToolCall.CallID] = jobSettleInfo{
					durationMs: dur,
					exitCode:   exitPtr,
					failed:     failed,
				}
			}

		case "tool/result":
			var d struct {
				Turn       int    `json:"turn"`
				Step       int    `json:"step"`
				ToolCallID string `json:"toolCallId"`
				Message    struct {
					ToolCallID string `json:"toolCallId"`
					IsError    bool   `json:"isError"`
					Content    []struct {
						Type string `json:"type"`
						Text string `json:"text"`
					} `json:"content"`
				} `json:"message"`
			}
			if json.Unmarshal(env.Data, &d) == nil {
				callID := d.ToolCallID
				if callID == "" {
					callID = d.Message.ToolCallID
				}
				delete(pendingCalls, callID)
				tn := max(1, curTurn)
				if d.Turn > 0 {
					tn = d.Turn
				}
				dur := int64(-1)
				if startAt, ok := callTimeByID[callID]; ok && startAt > 0 && atMs >= startAt {
					dur = atMs - startAt
				}
				var exitPtr *int
				resStatus := StatusSuccess
				if d.Message.IsError {
					resStatus = StatusFailed
				}
				if js, hasJS := settledByCallID[callID]; hasJS {
					if js.durationMs >= 0 {
						dur = js.durationMs
					}
					if js.exitCode != nil {
						exitPtr = js.exitCode
					}
					if js.failed {
						resStatus = StatusFailed
					}
				}

				var outParts []string
				for _, c := range d.Message.Content {
					if c.Text != "" {
						outParts = append(outParts, c.Text)
					}
				}
				rawOut := strings.Join(outParts, "\n")
				preview := rawOut
				if len(preview) > 2400 {
					preview = strings.ToValidUTF8(preview[:2400], "") + "\n…(已截断)"
				}

				spawnedID := resolveDSHSpawnedSession(rawOut, callSpawnKeyByID[callID], memberIDByName, catalogIDByLabel)

				events = append(events, Event{
					DedupKey:         fmt.Sprintf("%s:res:%s", sessID, firstText(callID, strconv.Itoa(env.Seq))),
					SessionID:        sessID,
					EventType:        EventToolResult,
					TurnNum:          tn,
					StepNum:          env.Seq,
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
		return Session{}, nil, fmt.Errorf("no events in DSH session")
	}

	// Backfill any spawn_teammate calls whose team/member or subagent/catalog event arrived
	// a few sequence numbers AFTER tool/result!
	for i := range events {
		if events[i].EventType == EventToolResult && events[i].SpawnedSessionID == "" {
			if key := callSpawnKeyByID[events[i].ToolCallID]; key != "" {
				events[i].SpawnedSessionID = resolveDSHSpawnedSession("", key, memberIDByName, catalogIDByLabel)
			}
		}
	}

	if startedMs == 0 {
		startedMs = fileModTime.UnixMilli()
	}
	if lastMs == 0 {
		lastMs = fileModTime.UnixMilli()
	}

	// Resolve lifecycle status using actual last event timestamp so historical sessions
	// whose archive files were touched never falsely show RUNNING.
	status := StatusEnded
	isRecent := time.Since(time.UnixMilli(lastMs)) <= 10*time.Minute && time.Since(fileModTime) <= 10*time.Minute
	if (openTurn || len(pendingCalls) > 0) && isRecent {
		status = StatusRunning
	} else if lastTurnErrored {
		status = StatusFailed
	}

	// Resolve clean human-readable title
	title := ds.formatDSHTitle(nativeID, parentNativeID, cwd, isSubagent, subagentLabel, sessionTitle, firstPrompt)
	parentSessID := ""
	if parentNativeID != "" {
		parentSessID = "dsh:" + parentNativeID
	}
	endedAtMs := int64(0)
	if status != StatusRunning {
		endedAtMs = lastMs
	}

	sess := Session{
		ID:              sessID,
		Source:          SourceDeepSeekDSH,
		NativeSessionID: nativeID,
		ParentSessionID: parentSessID,
		DelegationDepth: delegationDepth,
		Title:           title,
		Cwd:             cwd,
		Status:          status,
		StartedAtMs:     startedMs,
		EndedAtMs:       endedAtMs,
		UpdatedAtMs:     max(lastMs, fileModTime.UnixMilli()),
	}
	return sess, events, nil
}

func (ds *dshSyncer) formatDSHTitle(nativeID, parentNativeID, cwd string, isSubagent bool, subagentLabel, sessionTitle, firstPrompt string) string {
	wsTitle := ds.wsTitleBySess[nativeID]
	if wsTitle == "" && cwd != "" {
		wsTitle = ds.wsTitleByPath[strings.ToLower(filepath.Clean(cwd))]
	}

	if isSubagent {
		parentTitle := ds.parentTitlesByID[parentNativeID]
		if parentTitle == "" && parentNativeID != "" {
			parentTitle = ds.wsTitleBySess[parentNativeID]
		}
		if parentTitle == "" && wsTitle != "" {
			parentTitle = wsTitle
		}
		if parentTitle == "" && cwd != "" {
			if fp, ok := ParseFriendlyPath(cwd); ok && fp.Base != "" {
				parentTitle = fp.Base
			}
		}
		if parentTitle == "" {
			parentTitle = "DSH 主会话"
		}
		role := firstText(subagentLabel, sessionTitle, firstPrompt)
		if role != "" {
			return fmt.Sprintf("%s · 协作子代理（%s）", TruncateRunes(parentTitle, 18), TruncateRunes(role, 26))
		}
		return parentTitle + " · 协作子代理"
	}

	base := firstText(sessionTitle, firstPrompt)
	if wsTitle != "" && base != "" && !strings.Contains(base, wsTitle) {
		return fmt.Sprintf("%s · %s", wsTitle, TruncateRunes(base, 26))
	}
	if base != "" {
		return TruncateRunes(base, 34)
	}
	if wsTitle != "" {
		return wsTitle
	}
	short := strings.TrimPrefix(nativeID, "session-")
	if len(short) > 8 {
		short = short[:8]
	}
	return fmt.Sprintf("DSH 会话 (%s)", short)
}

func resolveDSHSpawnedSession(rawResult, spawnKey string, memberByName, catalogByLabel map[string]string) string {
	if m := reDSHStartedSubagent.FindStringSubmatch(rawResult); len(m) > 1 {
		return "dsh:" + m[1]
	}
	if rawResult != "" && strings.HasPrefix(strings.TrimSpace(rawResult), "{") {
		var parsed struct {
			Member struct {
				Target      string `json:"target"`
				Description string `json:"description"`
			} `json:"member"`
		}
		if json.Unmarshal([]byte(rawResult), &parsed) == nil {
			if id := memberByName[parsed.Member.Target]; id != "" {
				return "dsh:" + id
			}
			if id := catalogByLabel[strings.TrimSpace(parsed.Member.Description)]; id != "" {
				return "dsh:" + id
			}
		}
	}
	if spawnKey != "" {
		parts := strings.SplitN(spawnKey, "|", 2)
		if id := memberByName[parts[0]]; id != "" {
			return "dsh:" + id
		}
		if len(parts) > 1 {
			if id := catalogByLabel[parts[1]]; id != "" {
				return "dsh:" + id
			}
		}
		if id := catalogByLabel[spawnKey]; id != "" {
			return "dsh:" + id
		}
	}
	return ""
}

func extractDSHToolArgs(toolName, rawJSON string) (targetPath, cmdRaw, summary, spawnKey string) {
	if strings.TrimSpace(rawJSON) == "" {
		return "", "", "", ""
	}
	var args map[string]any
	if json.Unmarshal([]byte(rawJSON), &args) != nil || len(args) == 0 {
		return "", "", "", ""
	}

	for _, k := range []string{"file_path", "path", "rootPath", "workdir"} {
		if s := unwrapJSONStr(args[k]); s != "" {
			targetPath = s
			break
		}
	}
	if cmd := unwrapJSONStr(args["command"]); cmd != "" {
		if len(cmd) > 2000 {
			cmd = strings.ToValidUTF8(cmd[:2000], "")
		}
		cmdRaw = cmd
	}

	nameField := unwrapJSONStr(args["name"])
	descField := unwrapJSONStr(args["description"])
	lower := strings.ToLower(toolName)
	if lower == "spawn_teammate" || lower == "subagent" {
		spawnKey = nameField + "|" + strings.TrimSpace(descField)
		if nameField != "" && descField != "" {
			summary = fmt.Sprintf("%s：%s", nameField, descField)
		} else {
			summary = firstText(descField, nameField, unwrapJSONStr(args["prompt"]))
		}
		summary = TruncateRunes(summary, 110)
		return targetPath, cmdRaw, summary, spawnKey
	}

	if lower == "present" {
		if filesArr, ok := args["files"].([]any); ok && len(filesArr) > 0 {
			var names []string
			for _, item := range filesArr {
				if fm, ok := item.(map[string]any); ok {
					if p := unwrapJSONStr(fm["path"]); p != "" {
						if fp, pok := ParseFriendlyPath(p); pok {
							names = append(names, fp.Base)
							if targetPath == "" {
								targetPath = p
							}
						}
					}
				}
			}
			if len(names) > 0 {
				return targetPath, cmdRaw, TruncateRunes("产物："+strings.Join(names, ", "), 100), ""
			}
		}
	}

	if lower == "web_search" {
		if qArr, ok := args["queries"].([]any); ok && len(qArr) > 0 {
			return targetPath, cmdRaw, TruncateRunes(unwrapJSONStr(qArr[0]), 100), ""
		}
	}

	for _, k := range []string{"description", "subject", "title", "pattern", "url", "target", "job_id", "task_id", "name", "reason", "prompt"} {
		if s := unwrapJSONStr(args[k]); s != "" {
			summary = TruncateRunes(s, 120)
			break
		}
	}
	return targetPath, cmdRaw, summary, ""
}

func cleanDSHTitle(raw string) string {
	s := strings.ReplaceAll(raw, "#", " ")
	s = strings.ReplaceAll(s, "*", "")
	s = strings.ReplaceAll(s, "`", "")
	return TruncateRunes(collapseSpaces(s), 36)
}

func cleanDSHPromptSnippet(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = reHTMLTag.ReplaceAllString(s, " ")
	s = strings.ReplaceAll(s, "#", " ")
	s = strings.ReplaceAll(s, "**", "")
	return TruncateRunes(collapseSpaces(s), 96)
}
