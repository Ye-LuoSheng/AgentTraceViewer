package api

import (
	"errors"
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
	DBPath        string            `json:"dbPath"`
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
	return StatusResponse{
		Revision:      s.engine.Revision(),
		Syncing:       s.engine.Syncing(),
		DBPath:        s.dbPath,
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
	}, nil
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
