// Package agentgraph collects local AI agent sessions (Antigravity, DeepSeek DSH,
// and Codex), persists them in a dedicated SQLite store (agent-graph.db), and
// builds multi-level interactive session trees.
package agentgraph

// Source identifies which local agent runtime produced a session.
type Source string

const (
	SourceAll         Source = ""
	SourceAntigravity Source = "ANTIGRAVITY"
	SourceDeepSeekDSH Source = "DEEPSEEK_DSH"
	SourceCodex       Source = "CODEX"
	SourceClaudeCode  Source = "CLAUDE_CODE"
)

// SessionStatus is the lifecycle state of a session or step.
const (
	StatusRunning = "RUNNING"
	StatusEnded   = "ENDED"
	StatusSuccess = "SUCCESS"
	StatusFailed  = "FAILED"
)

// EventType classifies one persisted event row in graph_events.
const (
	EventTurnStart  = "TURN_START"
	EventTurnEnd    = "TURN_END"
	EventToolCall   = "TOOL_CALL"
	EventToolResult = "TOOL_RESULT"
	EventServerOp   = "SERVER_OP" // Reserved for Phase 2 SSH collector attribution
	EventError      = "ERROR"
)

// NodeKind classifies a visual card in the session graph tree.
type NodeKind string

const (
	NodeSession  NodeKind = "SESSION"
	NodeTurn     NodeKind = "TURN"
	NodeTool     NodeKind = "TOOL"
	NodeStepMore NodeKind = "STEP_MORE"
	NodeServerOp NodeKind = "SERVER_OP" // Phase 2 seam for OS-level collector attribution
)

// EdgeKind classifies a directed parent-child connection in the tree.
type EdgeKind string

const (
	EdgeSpine    EdgeKind = "SPINE"
	EdgeTurn     EdgeKind = "TURN"
	EdgeStep     EdgeKind = "STEP"
	EdgeSpawn    EdgeKind = "SPAWN"
	EdgeServerOp EdgeKind = "SERVER_OP"
)

// ToolCategory drives semantic color coding and badge labels on tool cards.
type ToolCategory uint8

const (
	CatOther ToolCategory = iota
	CatCommand
	CatFileRead
	CatFileWrite
	CatSearch
	CatBrowser
	CatSubagent
	CatTask
	CatMCP
)

// Session is one root or subagent conversation stored in graph_sessions.
type Session struct {
	ID                   string `json:"id"`
	Source               Source `json:"source"`
	NativeSessionID      string `json:"nativeSessionId"`
	ParentSessionID      string `json:"parentSessionId"`
	DelegationDepth      int    `json:"delegationDepth"`
	Title                string `json:"title"`
	Cwd                  string `json:"cwd"`
	HostID               string `json:"hostId"` // Optional remote host identifier
	Status               string `json:"status"`
	StartedAtMs          int64  `json:"startedAtMs"`
	EndedAtMs            int64  `json:"endedAtMs"`
	TurnCount            int    `json:"turnCount"`
	StepCount            int    `json:"stepCount"`
	EventCount           int    `json:"eventCount"`
	SubagentCount        int    `json:"subagentCount"`
	RunningSubagentCount int    `json:"runningSubagentCount"`
	InputTokens          int    `json:"inputTokens"`
	OutputTokens         int    `json:"outputTokens"`
	CacheReadTokens      int    `json:"cacheReadTokens"`
	UpdatedAtMs          int64  `json:"updatedAtMs"`
}

// Event is one normalized step event stored in graph_events.
type Event struct {
	ID               int64  `json:"id"`
	DedupKey         string `json:"dedupKey"`
	SessionID        string `json:"sessionId"`
	EventType        string `json:"eventType"`
	TurnNum          int    `json:"turnNum"`
	StepNum          int    `json:"stepNum"`
	ToolName         string `json:"toolName"`
	ToolCallID       string `json:"toolCallId"`
	Status           string `json:"status"`
	DurationMs       int64  `json:"durationMs"` // -1 when unknown
	ExitCode         *int   `json:"exitCode"`
	TargetPath       string `json:"targetPath"`
	CommandRaw       string `json:"commandRaw"`
	Summary          string `json:"summary"`
	StdoutPreview    string `json:"stdoutPreview"`
	SpawnedSessionID string `json:"spawnedSessionId"`
	InputTokens      int    `json:"inputTokens"`
	OutputTokens     int    `json:"outputTokens"`
	CacheReadTokens  int    `json:"cacheReadTokens"`
	OccurredAtMs     int64  `json:"occurredAtMs"`
}

// GraphNode is one positioned-ready logical unit in a SessionGraph.
type GraphNode struct {
	NodeID               string       `json:"nodeId"`
	ParentNodeID         string       `json:"parentNodeId"`
	Kind                 NodeKind     `json:"kind"`
	SessionID            string       `json:"sessionId"`
	TurnNumber           int          `json:"turnNumber"`
	StepNumber           int          `json:"stepNumber"`
	DelegationDepth      int          `json:"delegationDepth"`
	Title                string       `json:"title"`
	Subtitle             string       `json:"subtitle"`
	PromptText           string       `json:"promptText"`
	ActionDigest         string       `json:"actionDigest"`
	BadgeLabel           string       `json:"badgeLabel"`
	PlainExplanation     string       `json:"plainExplanation"`
	Category             ToolCategory `json:"category"`
	Source               Source       `json:"source"`
	Status               string       `json:"status"`
	Cwd                  string       `json:"cwd"`
	HostID               string       `json:"hostId"`
	ToolName             string       `json:"toolName"`
	TargetPath           string       `json:"targetPath"`
	CommandRaw           string       `json:"commandRaw"`
	StdoutPreview        string       `json:"stdoutPreview"`
	DurationMs           int64        `json:"durationMs"` // -1 when unknown
	ExitCode             *int         `json:"exitCode"`
	StartedAtMs          int64        `json:"startedAtMs"`
	EndedAtMs            int64        `json:"endedAtMs"`
	TurnCount            int          `json:"turnCount"`
	StepCount            int          `json:"stepCount"`
	SubagentCount        int          `json:"subagentCount"`
	RunningSubagentCount int          `json:"runningSubagentCount"`
	HiddenStepCount      int          `json:"hiddenStepCount"`
	ServerOpCount        int          `json:"serverOpCount"`
	InputTokens          int          `json:"inputTokens"`
	OutputTokens         int          `json:"outputTokens"`
	CacheReadTokens      int          `json:"cacheReadTokens"`
	HasUsage             bool         `json:"hasUsage"`
}

// IsFailed reports whether the node ended in an error or non-zero exit code.
func (n *GraphNode) IsFailed() bool {
	if n == nil {
		return false
	}
	if n.ExitCode != nil && *n.ExitCode != 0 {
		return true
	}
	switch n.Status {
	case StatusFailed, "FAILURE", "ERROR", "TIMEOUT", "CANCELED", "CANCELLED":
		return true
	}
	return false
}

// GraphEdge connects two GraphNodes from left (parent) to right (child).
type GraphEdge struct {
	From string   `json:"from"`
	To   string   `json:"to"`
	Kind EdgeKind `json:"kind"`
}

// SyncCandidate represents one discoverable local conversation across any supported
// agent runtime that the user can selectively sync into or remove from the graph.
type SyncCandidate struct {
	ID          string `json:"id"`
	NativeID    string `json:"nativeId"`
	Source      Source `json:"source"`
	Title       string `json:"title"`
	Cwd         string `json:"cwd"`
	UpdatedAtMs int64  `json:"updatedAtMs"`
	Synced      bool   `json:"synced"`
}

// SessionGraph is the complete multi-level tree for a root session and its subagents.
type SessionGraph struct {
	RootSessionID  string      `json:"rootSessionId"`
	RootNodeID     string      `json:"rootNodeId"`
	Nodes          []GraphNode `json:"nodes"`
	Edges          []GraphEdge `json:"edges"`
	TotalTurns     int         `json:"totalTurns"`
	TotalSteps     int         `json:"totalSteps"`
	TotalSubagents int         `json:"totalSubagents"`
}
