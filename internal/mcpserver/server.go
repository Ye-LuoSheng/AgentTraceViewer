package mcpserver

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"strings"
	"sync"

	"agent-trace-viewer/internal/api"
)

const (
	appResourceURI = "ui://agent-trace-viewer/app.html"
	appMimeType    = "text/html;profile=mcp-app"
	serverName     = "agent-trace-viewer"
	serverVersion  = "0.2.5"
)

// Options configures optional MCP server behavior.
type Options struct {
	ReadOnly bool
}

var readOnlyToolNames = map[string]bool{
	"list_agent_sessions": true,
	"get_failed_steps":    true,
	"get_slowest_steps":   true,
	"get_modified_files":  true,
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// Server implements a pure-Go MCP JSON-RPC 2.0 server with MCP App UI resources.
type Server struct {
	svc        *api.Service
	htmlLoader func() string
	readOnly   bool
	writeMu    sync.Mutex
	out        io.Writer
}

// New creates a Server backed by svc and htmlLoader.
func New(svc *api.Service, htmlLoader func() string) *Server {
	return NewWithOptions(svc, htmlLoader, Options{})
}

// NewWithOptions creates a Server with optional read-only tool restriction.
func NewWithOptions(svc *api.Service, htmlLoader func() string, opts Options) *Server {
	return &Server{
		svc:        svc,
		htmlLoader: htmlLoader,
		readOnly:   opts.ReadOnly,
		out:        os.Stdout,
	}
}

// RunStdio processes newline-delimited JSON-RPC messages from os.Stdin until EOF.
func RunStdio(svc *api.Service, htmlLoader func() string) error {
	return RunStdioWithOptions(svc, htmlLoader, Options{})
}

// RunStdioWithOptions processes newline-delimited JSON-RPC messages with optional configuration.
func RunStdioWithOptions(svc *api.Service, htmlLoader func() string, opts Options) error {
	s := NewWithOptions(svc, htmlLoader, opts)
	scanner := bufio.NewScanner(os.Stdin)
	// Allow up to 10 MiB per incoming JSON-RPC request.
	scanner.Buffer(make([]byte, 64*1024), 10*1024*1024)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var req rpcRequest
		if err := json.Unmarshal([]byte(line), &req); err != nil {
			s.writeError(json.RawMessage("null"), -32700, "parse error: "+err.Error())
			continue
		}
		s.handleRequest(req)
	}
	return scanner.Err()
}

func (s *Server) handleRequest(req rpcRequest) {
	hasID := len(req.ID) > 0 && string(req.ID) != "null"

	switch req.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &params)
		version := strings.TrimSpace(params.ProtocolVersion)
		if version == "" {
			version = "2025-03-26"
		}
		capabilities := map[string]any{
			"tools": map[string]any{"listChanged": false},
		}
		if !s.readOnly {
			capabilities["resources"] = map[string]any{"subscribe": false, "listChanged": false}
			capabilities["experimental"] = map[string]any{
				"io.modelcontextprotocol/ui": map[string]any{},
			}
		}
		s.writeResult(req.ID, map[string]any{
			"protocolVersion": version,
			"serverInfo": map[string]any{
				"name":    serverName,
				"version": serverVersion,
			},
			"capabilities": capabilities,
		})

	case "notifications/initialized", "initialized", "notifications/cancelled":
		return

	case "ping":
		if hasID {
			s.writeResult(req.ID, map[string]any{})
		}

	case "resources/list":
		if s.readOnly {
			s.writeResult(req.ID, map[string]any{"resources": []map[string]any{}})
			return
		}
		s.writeResult(req.ID, map[string]any{
			"resources": []map[string]any{
				{
					"uri":         appResourceURI,
					"name":        "Agent Trace Viewer",
					"description": "Interactive multi-level execution graph for local AI agent sessions.",
					"mimeType":    appMimeType,
					"_meta": map[string]any{
						"ui": map[string]any{"prefersBorder": false},
					},
				},
			},
		})

	case "resources/read":
		if s.readOnly {
			s.writeError(req.ID, -32002, "resources disabled in read-only mode")
			return
		}
		var params struct {
			URI string `json:"uri"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			s.writeError(req.ID, -32602, "invalid params: "+err.Error())
			return
		}
		if params.URI != appResourceURI {
			s.writeError(req.ID, -32002, "resource not found: "+params.URI)
			return
		}
		html := s.htmlLoader()
		if len(html) == 0 {
			s.writeError(req.ID, -32603, "embedded UI HTML is empty")
			return
		}
		s.writeResult(req.ID, map[string]any{
			"contents": []map[string]any{
				{
					"uri":      appResourceURI,
					"mimeType": appMimeType,
					"text":     html,
					"_meta": map[string]any{
						"ui": map[string]any{"prefersBorder": false},
					},
				},
			},
		})

	case "tools/list":
		s.writeResult(req.ID, map[string]any{"tools": s.toolDefinitions()})

	case "tools/call":
		var params struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			s.writeError(req.ID, -32602, "invalid params: "+err.Error())
			return
		}
		s.writeResult(req.ID, s.callTool(params.Name, params.Arguments))

	default:
		if hasID {
			s.writeError(req.ID, -32601, "method not found: "+req.Method)
		}
	}
}

func toolAnnotations(readOnly, destructive, idempotent, openWorld bool) map[string]any {
	return map[string]any{
		"readOnlyHint":    readOnly,
		"destructiveHint": destructive,
		"idempotentHint":  idempotent,
		"openWorldHint":   openWorld,
	}
}

func toolDefinitions() []map[string]any {
	appOnly := map[string]any{
		"ui": map[string]any{"visibility": []string{"app"}},
	}
	return []map[string]any{
		{
			"name":        "open_trace_viewer",
			"title":       "Agent Trace Viewer",
			"description": "Open the interactive Agent Trace Viewer to inspect multi-level execution trees for local Antigravity, DeepSeek DSH, Codex, and Claude Code sessions.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId": map[string]any{"type": "string", "description": "Optional session ID to open immediately."},
					"source":    map[string]any{"type": "string", "description": "Optional source filter (ANTIGRAVITY, DEEPSEEK_DSH, CODEX, CLAUDE_CODE)."},
					"query":     map[string]any{"type": "string", "description": "Optional search query for session title, cwd, or ID."},
				},
			},
			"_meta": map[string]any{
				"ui": map[string]any{"resourceUri": appResourceURI},
				"com.google.antigravity/ui": map[string]any{
					"entrypoints": []map[string]any{
						{"type": "aux_pane", "title": "Agent Trace", "hideFloatingComposer": true},
						{"type": "global", "title": "Agent Trace"},
					},
				},
			},
		},
		{
			"name":        "list_agent_sessions",
			"title":       "List Agent Sessions",
			"description": "List locally collected AI agent sessions (Antigravity, DeepSeek DSH, Codex, Claude Code) with status, turn count, step count, and subagent count.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"source": map[string]any{"type": "string", "description": "Optional source filter."},
					"query":  map[string]any{"type": "string", "description": "Optional search query."},
					"limit":  map[string]any{"type": "integer", "description": "Maximum number of sessions to return (default 50)."},
				},
			},
		},
		{
			"name":        "get_failed_steps",
			"title":       "Get Failed Steps",
			"description": "Inspect failed tool or command steps in an agent session (defaults to the active or latest session).",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId": map[string]any{"type": "string", "description": "Optional session ID (defaults to active/latest)."},
					"limit":     map[string]any{"type": "integer", "description": "Maximum number of failed steps (default 20)."},
				},
			},
		},
		{
			"name":        "get_slowest_steps",
			"title":       "Get Slowest Steps",
			"description": "List the slowest tool or command steps in an agent session or specific turn.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId":  map[string]any{"type": "string", "description": "Optional session ID (defaults to active/latest)."},
					"turnNumber": map[string]any{"type": "integer", "description": "Optional turn number filter."},
					"limit":      map[string]any{"type": "integer", "description": "Maximum number of steps (default 10)."},
				},
			},
		},
		{
			"name":        "get_modified_files",
			"title":       "Get Modified Files",
			"description": "Aggregate files written/edited/deleted (and optionally read) during an agent session.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId":    map[string]any{"type": "string", "description": "Optional session ID (defaults to active/latest)."},
					"includeReads": map[string]any{"type": "boolean", "description": "Include file read operations (default false)."},
				},
			},
		},
		{
			"name":        "app_status",
			"description": "App-only: lightweight sync revision and running session count for polling.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
			"_meta":       appOnly,
		},
		{
			"name":        "app_list_sessions",
			"description": "App-only: list synced sessions for the Agent Trace Viewer UI.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"source": map[string]any{"type": "string"},
					"query":  map[string]any{"type": "string"},
					"limit":  map[string]any{"type": "integer"},
				},
			},
			"_meta": appOnly,
		},
		{
			"name":        "app_get_graph",
			"description": "App-only: build and lay out the multi-level execution graph for a session.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId":      map[string]any{"type": "string"},
					"reverseTurns":   map[string]any{"type": "boolean"},
					"collapsed":      map[string]any{"type": "object", "additionalProperties": map[string]any{"type": "boolean"}},
					"fullSteps":      map[string]any{"type": "object", "additionalProperties": map[string]any{"type": "boolean"}},
					"useDefaultFold": map[string]any{"type": "boolean"},
					"ifNoneMatch":    map[string]any{"type": "string"},
				},
				"required": []string{"sessionId"},
			},
			"_meta": appOnly,
		},
		{
			"name":        "app_refresh_sync",
			"description": "App-only: trigger an immediate background incremental sync pass.",
			"annotations": toolAnnotations(false, false, true, false),
			"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
			"_meta":       appOnly,
		},
		{
			"name":        "app_discover_conversations",
			"description": "App-only: discover local conversations available for selective sync.",
			"annotations": toolAnnotations(true, false, true, false),
			"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
			"_meta":       appOnly,
		},
		{
			"name":        "app_apply_selective_sync",
			"description": "App-only: apply selective conversation synchronization.",
			"annotations": toolAnnotations(false, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"selectedIds":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"unselectedIds": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"manualOnly":    map[string]any{"type": "boolean"},
				},
			},
			"_meta": appOnly,
		},
		{
			"name":        "app_delete_session",
			"description": "App-only: remove a session from agent-graph.db without deleting source files.",
			"annotations": toolAnnotations(false, true, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"sessionId": map[string]any{"type": "string"},
				},
				"required": []string{"sessionId"},
			},
			"_meta": appOnly,
		},
		{
			"name":        "app_set_sync_all",
			"description": "App-only: toggle syncing all local agent runtimes vs host-only mode.",
			"annotations": toolAnnotations(false, false, true, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"syncAllAgents": map[string]any{"type": "boolean"},
				},
				"required": []string{"syncAllAgents"},
			},
			"_meta": appOnly,
		},
	}
}

func (s *Server) toolDefinitions() []map[string]any {
	all := toolDefinitions()
	if !s.readOnly {
		return all
	}
	filtered := make([]map[string]any, 0, len(readOnlyToolNames))
	for _, t := range all {
		if name, ok := t["name"].(string); ok && readOnlyToolNames[name] {
			filtered = append(filtered, t)
		}
	}
	return filtered
}

func (s *Server) callTool(name string, rawArgs json.RawMessage) map[string]any {
	if s.readOnly && !readOnlyToolNames[name] {
		return toolError("tool not permitted in read-only mode: " + name)
	}
	if len(rawArgs) == 0 {
		rawArgs = json.RawMessage("{}")
	}
	switch name {
	case "open_trace_viewer":
		var args struct {
			SessionID string `json:"sessionId"`
			Source    string `json:"source"`
			Query     string `json:"query"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		resp, err := s.svc.ListSessions(api.ListSessionsRequest{
			Source: args.Source,
			Query:  args.Query,
			Limit:  100,
		})
		if err != nil {
			return toolError(err.Error())
		}
		selected := strings.TrimSpace(args.SessionID)
		if selected == "" {
			if resp.FirstRunningSessionID != "" {
				selected = resp.FirstRunningSessionID
			} else if len(resp.Sessions) > 0 {
				selected = resp.Sessions[0].ID
			}
		}
		summary := fmt.Sprintf("Opened Agent Trace Viewer: %d sessions (%d active, %d active subagents).",
			resp.TotalCount, resp.RunningCount, resp.RunningSubagentCount)
		if selected != "" {
			summary += fmt.Sprintf(" Selected session: %s.", selected)
		}
		return toolOK(summary, map[string]any{
			"sessions":              resp.Sessions,
			"selectedSessionId":     selected,
			"source":                strings.TrimSpace(args.Source),
			"query":                 strings.TrimSpace(args.Query),
			"revision":              resp.Revision,
			"syncing":               resp.Syncing,
			"totalCount":            resp.TotalCount,
			"runningCount":          resp.RunningCount,
			"runningSubagentCount":  resp.RunningSubagentCount,
			"firstRunningSessionId": resp.FirstRunningSessionID,
			"hostSource":            resp.HostSource,
			"syncAllAgents":         resp.SyncAllAgents,
		})

	case "list_agent_sessions":
		var args api.ListSessionsRequest
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		if args.Limit <= 0 {
			args.Limit = 50
		}
		resp, err := s.svc.ListSessions(args)
		if err != nil {
			return toolError(err.Error())
		}
		var b strings.Builder
		fmt.Fprintf(&b, "Found %d matching sessions (%d total, %d active):\n", len(resp.Sessions), resp.TotalCount, resp.RunningCount)
		for _, sess := range resp.Sessions {
			title := sess.Title
			if title == "" {
				title = sess.NativeSessionID
			}
			fmt.Fprintf(&b, "- [%s] %s (%s) | turns=%d steps=%d sub=%d | id=%s\n",
				sess.Status, title, sess.Source, sess.TurnCount, sess.StepCount, sess.SubagentCount, sess.ID)
		}
		return toolOK(strings.TrimSpace(b.String()), resp)

	case "get_failed_steps":
		var args struct {
			SessionID string `json:"sessionId"`
			Limit     int    `json:"limit"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		rootID, items, err := s.svc.GetFailedSteps(args.SessionID, args.Limit)
		if err != nil {
			return toolError(err.Error())
		}
		var b strings.Builder
		fmt.Fprintf(&b, "Found %d failed steps in session %s:\n", len(items), rootID)
		for _, it := range items {
			exitStr := ""
			if it.ExitCode != nil {
				exitStr = fmt.Sprintf(" exit=%d", *it.ExitCode)
			}
			target := it.TargetPath
			if target == "" {
				target = it.CommandRaw
			}
			if len(target) > 120 {
				target = target[:120] + "…"
			}
			fmt.Fprintf(&b, "- T%d Step %d [%s%s] %s (%s) %s\n", it.TurnNumber, it.StepNumber, it.Status, exitStr, it.Title, it.ToolName, target)
		}
		return toolOK(strings.TrimSpace(b.String()), map[string]any{"sessionId": rootID, "items": items})

	case "get_slowest_steps":
		var args struct {
			SessionID  string `json:"sessionId"`
			TurnNumber int    `json:"turnNumber"`
			Limit      int    `json:"limit"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		rootID, items, err := s.svc.GetSlowestSteps(args.SessionID, args.TurnNumber, args.Limit)
		if err != nil {
			return toolError(err.Error())
		}
		var b strings.Builder
		fmt.Fprintf(&b, "Top %d slowest steps in session %s:\n", len(items), rootID)
		for _, it := range items {
			fmt.Fprintf(&b, "- %dms | T%d Step %d | %s (%s) | status=%s\n", it.DurationMs, it.TurnNumber, it.StepNumber, it.Title, it.ToolName, it.Status)
		}
		return toolOK(strings.TrimSpace(b.String()), map[string]any{"sessionId": rootID, "items": items})

	case "get_modified_files":
		var args struct {
			SessionID    string `json:"sessionId"`
			IncludeReads bool   `json:"includeReads"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		rootID, items, err := s.svc.GetModifiedFiles(args.SessionID, args.IncludeReads)
		if err != nil {
			return toolError(err.Error())
		}
		var b strings.Builder
		fmt.Fprintf(&b, "Found %d files in session %s:\n", len(items), rootID)
		for _, it := range items {
			fmt.Fprintf(&b, "- %s (writes=%d reads=%d failed=%t turns=%v)\n", it.Path, it.WriteCount, it.ReadCount, it.Failed, it.Turns)
		}
		return toolOK(strings.TrimSpace(b.String()), map[string]any{"sessionId": rootID, "items": items})

	case "app_status":
		return toolOK("ok", s.svc.Status())

	case "app_list_sessions":
		var args api.ListSessionsRequest
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		resp, err := s.svc.ListSessions(args)
		if err != nil {
			return toolError(err.Error())
		}
		return toolOK("ok", resp)

	case "app_get_graph":
		var args api.GetGraphRequest
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		resp, err := s.svc.GetGraph(args)
		if err != nil {
			return toolError(err.Error())
		}
		return toolOK("ok", resp)

	case "app_refresh_sync":
		return toolOK("sync triggered", s.svc.RefreshSync())

	case "app_discover_conversations":
		return toolOK("ok", s.svc.DiscoverConversations())

	case "app_apply_selective_sync":
		var args api.ApplySyncRequest
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		if err := s.svc.ApplySelectiveSync(args); err != nil {
			return toolError(err.Error())
		}
		return toolOK("applied", map[string]any{"ok": true, "status": s.svc.Status()})

	case "app_delete_session":
		var args struct {
			SessionID string `json:"sessionId"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		if err := s.svc.DeleteSession(args.SessionID); err != nil {
			return toolError(err.Error())
		}
		return toolOK("deleted", map[string]any{"ok": true, "status": s.svc.Status()})

	case "app_set_sync_all":
		var args struct {
			SyncAllAgents bool `json:"syncAllAgents"`
		}
		if err := json.Unmarshal(rawArgs, &args); err != nil {
			return toolError(err.Error())
		}
		st, err := s.svc.SetSyncAllAgents(args.SyncAllAgents)
		if err != nil {
			return toolError(err.Error())
		}
		return toolOK("ok", st)

	default:
		return toolError("unknown tool: " + name)
	}
}

func toolOK(text string, structured any) map[string]any {
	return map[string]any{
		"content": []map[string]any{
			{"type": "text", "text": text},
		},
		"structuredContent": structured,
		"isError":           false,
	}
}

func toolError(msg string) map[string]any {
	return map[string]any{
		"content": []map[string]any{
			{"type": "text", "text": msg},
		},
		"isError": true,
	}
}

func (s *Server) writeResult(id json.RawMessage, result any) {
	s.writePacket(rpcResponse{
		JSONRPC: "2.0",
		ID:      id,
		Result:  result,
	})
}

func (s *Server) writeError(id json.RawMessage, code int, message string) {
	s.writePacket(rpcResponse{
		JSONRPC: "2.0",
		ID:      id,
		Error:   &rpcError{Code: code, Message: message},
	})
}

func (s *Server) writePacket(resp rpcResponse) {
	data, err := json.Marshal(resp)
	if err != nil {
		log.Printf("agent-trace-viewer mcp: marshal error: %v", err)
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.out.Write(append(data, '\n'))
}
