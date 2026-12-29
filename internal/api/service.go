package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"sort"
	"strings"

	"agent-trace-viewer/internal/agentgraph"
)

// Service is the shared backend facade used by both HTTP/SSE and MCP transports.
type Service struct {
	engine *agentgraph.Engine
	dbPath string
}

// NewService wraps an initialized agentgraph Engine.
func NewService(engine *agentgraph.Engine, dbPath string) *Service {
	return &Service{
		engine: engine,
		dbPath: dbPath,
	}
}

// StatusResponse reports sync state and database location.
type StatusResponse struct {
	Revision      uint64            `json:"revision"`
	Syncing       bool              `json:"syncing"`
	RunningCount  int               `json:"runningCount"`
	DBPath        string            `json:"dbPath"`
	DBSizeBytes   int64             `json:"dbSizeBytes"`
	HostSource    agentgraph.Source `json:"hostSource"`
	SyncAllAgents bool              `json:"syncAllAgents"`
}

// ListSessionsRequest filters persisted sessions.
type ListSessionsRequest struct {
	Source string `json:"source"`
	Query  string `json:"query"`
	Limit  int    `json:"limit"`
}

// ListSessionsResponse returns matching sessions plus global running totals.
type ListSessionsResponse struct {
	Sessions              []agentgraph.Session `json:"sessions"`
	Revision              uint64               `json:"revision"`
	Syncing               bool                 `json:"syncing"`
	TotalCount            int                  `json:"totalCount"`
	RunningCount          int                  `json:"runningCount"`
	RunningSubagentCount  int                  `json:"runningSubagentCount"`
	FirstRunningSessionID string               `json:"firstRunningSessionId"`
	HostSource            agentgraph.Source    `json:"hostSource"`
	SyncAllAgents         bool                 `json:"syncAllAgents"`
}

// GetGraphRequest controls graph fetching and layout folding options.
type GetGraphRequest struct {
	SessionID      string          `json:"sessionId"`
	ReverseTurns   *bool           `json:"reverseTurns,omitempty"`
	Collapsed      map[string]bool `json:"collapsed,omitempty"`
	FullSteps      map[string]bool `json:"fullSteps,omitempty"`
	UseDefaultFold bool            `json:"useDefaultFold,omitempty"`
	IfNoneMatch    string          `json:"ifNoneMatch,omitempty"`
}

// GetGraphResponse returns the laid-out execution tree plus effective folding state.
type GetGraphResponse struct {
	RootSessionID  string                 `json:"rootSessionId"`
	RootNodeID     string                 `json:"rootNodeId"`
	ReverseTurns   bool                   `json:"reverseTurns"`
	Collapsed      map[string]bool        `json:"collapsed"`
	FullSteps      map[string]bool        `json:"fullSteps"`
	TotalTurns     int                    `json:"totalTurns"`
	TotalSteps     int                    `json:"totalSteps"`
	TotalSubagents int                    `json:"totalSubagents"`
	Layout         agentgraph.GraphLayout `json:"layout"`
	AllNodes       []agentgraph.GraphNode `json:"allNodes"`
	Revision       uint64                 `json:"revision"`
	NotModified    bool                   `json:"notModified,omitempty"`
	ContentHash    string                 `json:"contentHash,omitempty"`
}

// FailedStepItem describes one failed tool or server-op step.
type FailedStepItem struct {
	SessionID     string `json:"sessionId"`
	TurnNumber    int    `json:"turnNumber"`
	StepNumber    int    `json:"stepNumber"`
	Title         string `json:"title"`
	ToolName      string `json:"toolName"`
	Status        string `json:"status"`
	ExitCode      *int   `json:"exitCode"`
	DurationMs    int64  `json:"durationMs"`
	TargetPath    string `json:"targetPath"`
	CommandRaw    string `json:"commandRaw"`
	StdoutPreview string `json:"stdoutPreview"`
}

// SlowestStepItem describes one high-latency tool or server-op step.
type SlowestStepItem struct {
	SessionID    string `json:"sessionId"`
	TurnNumber   int    `json:"turnNumber"`
	StepNumber   int    `json:"stepNumber"`
	Title        string `json:"title"`
	ToolName     string `json:"toolName"`
	Status       string `json:"status"`
	DurationMs   int64  `json:"durationMs"`
	InputTokens  int    `json:"inputTokens"`
	OutputTokens int    `json:"outputTokens"`
	TargetPath   string `json:"targetPath"`
	CommandRaw   string `json:"commandRaw"`
}

// ModifiedFileItem aggregates file-level tool actions across a session.
type ModifiedFileItem struct {
	Path       string   `json:"path"`
	WriteCount int      `json:"writeCount"`
	ReadCount  int      `json:"readCount"`
	Turns      []int    `json:"turns"`
	Tools      []string `json:"tools"`
	LastStatus string   `json:"lastStatus"`
	Failed     bool     `json:"failed"`
}

// DiscoverResponse returns local discoverable conversations and selective-sync mode.
type DiscoverResponse struct {
	Candidates []agentgraph.SyncCandidate `json:"candidates"`
	ManualOnly bool                       `json:"manualOnly"`
}

// ApplySyncRequest applies selective conversation synchronization.
type ApplySyncRequest struct {
	SelectedIDs   []string `json:"selectedIds"`
	UnselectedIDs []string `json:"unselectedIds"`
	ManualOnly    bool     `json:"manualOnly"`
}

// Status returns the current engine revision and sync status.
func (s *Service) Status() StatusResponse {
	if s == nil || s.engine == nil {
		return StatusResponse{DBPath: s.safeDBPath()}
	}
	var dbSize int64
	if s.dbPath != "" {
		if info, err := os.Stat(s.dbPath); err == nil {
			dbSize = info.Size()
		}
	}
	runningCount := 0
	if st := s.engine.Store(); st != nil {
		hostSource := s.HostSource()
		summarySource := agentgraph.SourceAll
		if hostSource != agentgraph.SourceAll && !s.SyncAllAgents() {
			summarySource = hostSource
		}
		if sessions, err := st.ListSessions(summarySource, "", 200); err == nil {
			for i := range sessions {
				if sessions[i].Status == agentgraph.StatusRunning || sessions[i].RunningSubagentCount > 0 {
					runningCount++
				}
			}
		}
	}
	return StatusResponse{
		Revision:      s.engine.Revision(),
		Syncing:       s.engine.Syncing(),
		RunningCount:  runningCount,
		DBPath:        s.dbPath,
		DBSizeBytes:   dbSize,
		HostSource:    s.engine.HostSource(),
		SyncAllAgents: s.engine.SyncAllAgents(),
	}
}

// HostSource returns the configured host runtime source.
func (s *Service) HostSource() agentgraph.Source {
	if s == nil || s.engine == nil {
		return agentgraph.SourceAll
	}
	return s.engine.HostSource()
}

// SyncAllAgents reports whether syncing all local agent runtimes is enabled.
func (s *Service) SyncAllAgents() bool {
	if s == nil || s.engine == nil {
		return true
	}
	return s.engine.SyncAllAgents()
}

// SetSyncAllAgents persists the sync-all preference and returns updated status.
func (s *Service) SetSyncAllAgents(enabled bool) (StatusResponse, error) {
	if s == nil || s.engine == nil {
		return StatusResponse{}, errors.New("agent graph engine is unavailable")
	}
	if err := s.engine.SetSyncAllAgents(enabled); err != nil {
		return StatusResponse{}, err
	}
	return s.Status(), nil
}

func (s *Service) safeDBPath() string {
	if s == nil {
		return ""
	}
	return s.dbPath
}

// ListSessions returns sessions matching source/query plus global running counters.
func (s *Service) ListSessions(req ListSessionsRequest) (ListSessionsResponse, error) {
	if s == nil || s.engine == nil || s.engine.Store() == nil {
		return ListSessionsResponse{Sessions: []agentgraph.Session{}}, nil
	}
	store := s.engine.Store()
	limit := req.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}

	hostSource := s.HostSource()
	syncAll := s.SyncAllAgents()
	effectiveSource := agentgraph.Source(strings.TrimSpace(req.Source))
	summarySource := agentgraph.SourceAll
	if hostSource != agentgraph.SourceAll && !syncAll {
		effectiveSource = hostSource
		summarySource = hostSource
	}

	sessions, err := store.ListSessions(effectiveSource, strings.TrimSpace(req.Query), limit)
	if err != nil {
		return ListSessionsResponse{}, err
	}
	if sessions == nil {
		sessions = []agentgraph.Session{}
	}

	allSessions := sessions
	if effectiveSource != summarySource || strings.TrimSpace(req.Query) != "" {
		if all, err := store.ListSessions(summarySource, "", 500); err == nil {
			allSessions = all
		}
	}

	runningCount := 0
	runningSubagentCount := 0
	firstRunning := ""
	for i := range allSessions {
		sess := &allSessions[i]
		if sess.Status == agentgraph.StatusRunning || sess.RunningSubagentCount > 0 {
			runningCount++
			if firstRunning == "" {
				firstRunning = sess.ID
			}
		}
		runningSubagentCount += sess.RunningSubagentCount
	}

	return ListSessionsResponse{
		Sessions:              sessions,
		Revision:              s.engine.Revision(),
		Syncing:               s.engine.Syncing(),
		TotalCount:            len(allSessions),
		RunningCount:          runningCount,
		RunningSubagentCount:  runningSubagentCount,
		FirstRunningSessionID: firstRunning,
		HostSource:            hostSource,
		SyncAllAgents:         syncAll,
	}, nil
}

// GetGraph builds and lays out the execution tree for a session.
func (s *Service) GetGraph(req GetGraphRequest) (GetGraphResponse, error) {
	if s == nil || s.engine == nil || s.engine.Store() == nil {
		return GetGraphResponse{}, errors.New("agent graph store is unavailable")
	}
	sessionID := strings.TrimSpace(req.SessionID)
	if sessionID == "" {
		return GetGraphResponse{}, errors.New("sessionId is required")
	}

	contentHash := ""
	if sig, sigErr := s.engine.Store().SessionContentSignature(sessionID); sigErr == nil {
		foldBlob, _ := json.Marshal(struct {
			ReverseTurns   *bool           `json:"r,omitempty"`
			Collapsed      map[string]bool `json:"c,omitempty"`
			FullSteps      map[string]bool `json:"f,omitempty"`
			UseDefaultFold bool            `json:"d,omitempty"`
		}{
			ReverseTurns:   req.ReverseTurns,
			Collapsed:      req.Collapsed,
			FullSteps:      req.FullSteps,
			UseDefaultFold: req.UseDefaultFold,
		})
		sum := sha256.Sum256(append([]byte(sig+"|"), foldBlob...))
		contentHash = hex.EncodeToString(sum[:8])
		if req.IfNoneMatch != "" && req.IfNoneMatch == contentHash {
			return GetGraphResponse{
				NotModified: true,
				ContentHash: contentHash,
				Revision:    s.engine.Revision(),
			}, nil
		}
	}

	graph, rootSessionID, err := s.engine.Store().BuildGraph(sessionID)
	if err != nil {
		return GetGraphResponse{}, err
	}

	reverseTurns := agentgraph.DefaultReverseTurns(graph)
	if req.ReverseTurns != nil {
		reverseTurns = *req.ReverseTurns
	}

	collapsed := req.Collapsed
	if req.UseDefaultFold || collapsed == nil {
		collapsed = agentgraph.ComputeDefaultCollapsedForOrder(graph, reverseTurns)
	}
	fullSteps := req.FullSteps
	if fullSteps == nil {
		fullSteps = map[string]bool{}
	}

	layout := agentgraph.LayoutWithOptions(graph, agentgraph.LayoutOptions{
		Collapsed:    collapsed,
		FullSteps:    fullSteps,
		ReverseTurns: reverseTurns,
	})
	if layout.Nodes == nil {
		layout.Nodes = []agentgraph.PositionedNode{}
	}
	if layout.BusLines == nil {
		layout.BusLines = []agentgraph.BusLine{}
	}
	if layout.Edges == nil {
		layout.Edges = []agentgraph.PositionedEdge{}
	}
	if layout.CollapsibleIDs == nil {
		layout.CollapsibleIDs = []string{}
	}

	allNodes := graph.Nodes
	if allNodes == nil {
		allNodes = []agentgraph.GraphNode{}
	}

	return GetGraphResponse{
		RootSessionID:  rootSessionID,
		RootNodeID:     graph.RootNodeID,
		ReverseTurns:   reverseTurns,
		Collapsed:      collapsed,
		FullSteps:      fullSteps,
		TotalTurns:     graph.TotalTurns,
		TotalSteps:     graph.TotalSteps,
		TotalSubagents: graph.TotalSubagents,
		Layout:         layout,
		AllNodes:       allNodes,
		Revision:       s.engine.Revision(),
		ContentHash:    contentHash,
	}, nil
}

func (s *Service) resolveTargetSessionID(sessionID string) (string, error) {
	sid := strings.TrimSpace(sessionID)
	if sid != "" {
		return sid, nil
	}
	resp, err := s.ListSessions(ListSessionsRequest{Limit: 10})
	if err != nil {
		return "", err
	}
	if resp.FirstRunningSessionID != "" {
		return resp.FirstRunningSessionID, nil
	}
	if len(resp.Sessions) > 0 {
		return resp.Sessions[0].ID, nil
	}
	return "", errors.New("no synced agent sessions found")
}

// GetFailedSteps returns failed tool/server-op steps for a session (default: active/latest).
func (s *Service) GetFailedSteps(sessionID string, limit int) (string, []FailedStepItem, error) {
	if s == nil || s.engine == nil || s.engine.Store() == nil {
		return "", nil, errors.New("agent graph store is unavailable")
	}
	sid, err := s.resolveTargetSessionID(sessionID)
	if err != nil {
		return "", nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	graph, rootID, err := s.engine.Store().BuildGraph(sid)
	if err != nil {
		return "", nil, err
	}
	var out []FailedStepItem
	for _, n := range graph.Nodes {
		if n.Kind != agentgraph.NodeTool && n.Kind != agentgraph.NodeServerOp {
			continue
		}
		if !n.IsFailed() {
			continue
		}
		preview := n.StdoutPreview
		if len(preview) > 400 {
			preview = preview[:400] + "…"
		}
		out = append(out, FailedStepItem{
			SessionID:     n.SessionID,
			TurnNumber:    n.TurnNumber,
			StepNumber:    n.StepNumber,
			Title:         n.Title,
			ToolName:      n.ToolName,
			Status:        n.Status,
			ExitCode:      n.ExitCode,
			DurationMs:    n.DurationMs,
			TargetPath:    n.TargetPath,
			CommandRaw:    n.CommandRaw,
			StdoutPreview: preview,
		})
		if len(out) >= limit {
			break
		}
	}
	if out == nil {
		out = []FailedStepItem{}
	}
	return rootID, out, nil
}

// GetSlowestSteps returns the highest-latency tool/server-op steps for a session.
func (s *Service) GetSlowestSteps(sessionID string, turnNumber, limit int) (string, []SlowestStepItem, error) {
	if s == nil || s.engine == nil || s.engine.Store() == nil {
		return "", nil, errors.New("agent graph store is unavailable")
	}
	sid, err := s.resolveTargetSessionID(sessionID)
	if err != nil {
		return "", nil, err
	}
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	graph, rootID, err := s.engine.Store().BuildGraph(sid)
	if err != nil {
		return "", nil, err
	}
	var out []SlowestStepItem
	for _, n := range graph.Nodes {
		if n.Kind != agentgraph.NodeTool && n.Kind != agentgraph.NodeServerOp {
			continue
		}
		if turnNumber > 0 && n.TurnNumber != turnNumber {
			continue
		}
		if n.DurationMs <= 0 {
			continue
		}
		out = append(out, SlowestStepItem{
			SessionID:    n.SessionID,
			TurnNumber:   n.TurnNumber,
			StepNumber:   n.StepNumber,
			Title:        n.Title,
			ToolName:     n.ToolName,
			Status:       n.Status,
			DurationMs:   n.DurationMs,
			InputTokens:  n.InputTokens,
			OutputTokens: n.OutputTokens,
			TargetPath:   n.TargetPath,
			CommandRaw:   n.CommandRaw,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].DurationMs > out[j].DurationMs
	})
	if len(out) > limit {
		out = out[:limit]
	}
	if out == nil {
		out = []SlowestStepItem{}
	}
	return rootID, out, nil
}

// GetModifiedFiles aggregates written (and optionally read) file paths for a session.
func (s *Service) GetModifiedFiles(sessionID string, includeReads bool) (string, []ModifiedFileItem, error) {
	if s == nil || s.engine == nil || s.engine.Store() == nil {
		return "", nil, errors.New("agent graph store is unavailable")
	}
	sid, err := s.resolveTargetSessionID(sessionID)
	if err != nil {
		return "", nil, err
	}
	graph, rootID, err := s.engine.Store().BuildGraph(sid)
	if err != nil {
		return "", nil, err
	}

	type agg struct {
		item    ModifiedFileItem
		turnSet map[int]bool
		toolSet map[string]bool
	}
	byPath := make(map[string]*agg)
	for _, n := range graph.Nodes {
		if n.Kind != agentgraph.NodeTool || strings.TrimSpace(n.TargetPath) == "" {
			continue
		}
		isWrite := n.Category == agentgraph.CatFileWrite
		isRead := n.Category == agentgraph.CatFileRead
		if !isWrite && !(includeReads && isRead) {
			continue
		}
		p := strings.TrimSpace(n.TargetPath)
		a, ok := byPath[p]
		if !ok {
			a = &agg{
				item:    ModifiedFileItem{Path: p},
				turnSet: make(map[int]bool),
				toolSet: make(map[string]bool),
			}
			byPath[p] = a
		}
		if isWrite {
			a.item.WriteCount++
		} else if isRead {
			a.item.ReadCount++
		}
		if n.TurnNumber > 0 && !a.turnSet[n.TurnNumber] {
			a.turnSet[n.TurnNumber] = true
			a.item.Turns = append(a.item.Turns, n.TurnNumber)
		}
		if n.ToolName != "" && !a.toolSet[n.ToolName] {
			a.toolSet[n.ToolName] = true
			a.item.Tools = append(a.item.Tools, n.ToolName)
		}
		a.item.LastStatus = n.Status
		if n.IsFailed() {
			a.item.Failed = true
		}
	}

	out := make([]ModifiedFileItem, 0, len(byPath))
	for _, a := range byPath {
		sort.Ints(a.item.Turns)
		sort.Strings(a.item.Tools)
		out = append(out, a.item)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].WriteCount != out[j].WriteCount {
			return out[i].WriteCount > out[j].WriteCount
		}
		if out[i].ReadCount != out[j].ReadCount {
			return out[i].ReadCount > out[j].ReadCount
		}
		return out[i].Path < out[j].Path
	})
	return rootID, out, nil
}

// RefreshSync triggers an immediate background sync pass.
func (s *Service) RefreshSync() StatusResponse {
	if s != nil && s.engine != nil {
		s.engine.RefreshNow()
	}
	return s.Status()
}

// DiscoverConversations scans local agent runtimes for selectable conversations.
func (s *Service) DiscoverConversations() DiscoverResponse {
	if s == nil || s.engine == nil {
		return DiscoverResponse{Candidates: []agentgraph.SyncCandidate{}}
	}
	candidates, manualOnly := s.engine.DiscoverConversations()
	if candidates == nil {
		candidates = []agentgraph.SyncCandidate{}
	}
	return DiscoverResponse{
		Candidates: candidates,
		ManualOnly: manualOnly,
	}
}

// ApplySelectiveSync applies user-selected conversation syncing.
func (s *Service) ApplySelectiveSync(req ApplySyncRequest) error {
	if s == nil || s.engine == nil {
		return errors.New("agent graph engine is unavailable")
	}
	return s.engine.ApplySelectiveSync(req.SelectedIDs, req.UnselectedIDs, req.ManualOnly)
}

// DeleteSession removes a session and its descendants from agent-graph.db only.
func (s *Service) DeleteSession(sessionID string) error {
	if s == nil || s.engine == nil {
		return errors.New("agent graph engine is unavailable")
	}
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return errors.New("sessionId is required")
	}
	return s.engine.DeleteSession(sessionID)
}

// Subscribe registers a callback triggered when synced data changes.
func (s *Service) Subscribe(fn func()) func() {
	if s == nil || s.engine == nil {
		return func() {}
	}
	return s.engine.Subscribe(fn)
}
