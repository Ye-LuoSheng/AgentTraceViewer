---
name: agent-trace-viewer
description: Inspect local AI agent execution traces (Antigravity, DeepSeek DSH, Codex) in an interactive multi-level tree viewer or list sessions with status, turn, step, and subagent counts.
---

# Agent Trace Viewer

Use the `agent-trace-viewer_viewer` MCP tools when the user wants to inspect or visualize what local AI agents did:

- Call **`open_trace_viewer`** (optionally passing `sessionId`, `source`, or `query`) to open the interactive multi-level execution graph UI in the side pane or global view.
- Call **`list_agent_sessions`** (optionally passing `source`, `query`, or `limit`) when the user asks for a text summary of recent, running, or failed agent sessions across Antigravity, DeepSeek DSH, and Codex.

Valid `source` filter values: `ANTIGRAVITY`, `DEEPSEEK_DSH`, `CODEX`.
