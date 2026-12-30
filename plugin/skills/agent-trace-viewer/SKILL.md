---
name: agent-trace-viewer
description: Inspect local AI agent execution traces (Antigravity, DeepSeek DSH, Codex, Claude Code) in an interactive multi-level tree viewer, list sessions, or query failed steps, slowest steps, and modified files.
---

# Agent Trace Viewer

Use the `agent-trace-viewer_viewer` MCP tools when the user wants to inspect or visualize what local AI agents did:

- Call **`open_trace_viewer`** (optionally passing `sessionId`, `source`, or `query`) to open the interactive multi-level execution UI (Graph, Timeline, Stats, Chat, Files) in the side pane or global view.
- Call **`list_agent_sessions`** (optionally passing `source`, `query`, or `limit`) when the user asks for a text summary of recent, running, or failed agent sessions across Antigravity, DeepSeek DSH, Codex, and Claude Code.
- Call **`get_failed_steps`** (optionally passing `sessionId`, `limit`) to inspect failed tool or command steps in the active/latest or specified session.
- Call **`get_slowest_steps`** (optionally passing `sessionId`, `turnNumber`, `limit`) to find latency bottlenecks across a session or single turn.
- Call **`get_modified_files`** (optionally passing `sessionId`, `includeReads`) to review all files written, edited, deleted (and optionally read) in a session.

Valid `source` filter values: `ANTIGRAVITY`, `DEEPSEEK_DSH`, `CODEX`, `CLAUDE_CODE`.
