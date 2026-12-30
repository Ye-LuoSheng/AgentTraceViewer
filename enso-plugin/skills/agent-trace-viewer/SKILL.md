---
name: agent-trace-viewer
description: Inspect local AI agent execution traces (Antigravity, DeepSeek DSH, Codex, Claude Code), list sessions, or query failed steps, slowest steps, and modified files.
---

# Agent Trace Viewer

Use the MCP tools provided by this plugin when inspecting local AI agent runs:

- `list_agent_sessions` (optional `source`, `query`, `limit`): list recent, running, or failed sessions across Antigravity, DeepSeek DSH, Codex, and Claude Code.
- `get_failed_steps` (optional `sessionId`, `limit`): inspect failed tool or command steps in a session.
- `get_slowest_steps` (optional `sessionId`, `turnNumber`, `limit`): find latency bottlenecks across a session or single turn.
- `get_modified_files` (optional `sessionId`, `includeReads`): list all files written, edited, deleted (and optionally read) in a session.

Valid `source` filter values: `ANTIGRAVITY`, `DEEPSEEK_DSH`, `CODEX`, `CLAUDE_CODE`.
