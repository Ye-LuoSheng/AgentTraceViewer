Agent Trace Viewer adds a sidebar screen that visualizes local AI agent execution logs from Claude Code, Codex, DeepSeek DSH, and Antigravity. It provides five views: graph, timeline, stats, chat flow, and modified files.

## How it works

The plugin server runs the local `agent-trace-viewer` Go binary bound strictly to `127.0.0.1` on an ephemeral free port. On web and desktop clients, the plugin displays the local web UI inside a frame matching the host theme. On mobile clients, it displays a compact session summary list fetched through daemon RPCs.

## Setup

No backend binary is bundled inside this package, and nothing is downloaded during plugin activation or status checks. When the binary is absent, the plugin screen displays the exact asset name, GitHub Releases source URL (`https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download/v0.2.3/`), and target path under `$PASEO_HOME/data/agent-trace-viewer/bin/v0.2.3/` (defaulting to `~/.paseo/data/agent-trace-viewer/bin/v0.2.3/`). Downloading only begins after a daemon owner clicks Download & Start. The binary is checked against `SHA256SUMS.txt` before saving. Declining leaves nothing downloaded.

To use an existing binary instead, set `AGENT_TRACE_VIEWER_BIN` in the daemon environment. Set `AGENT_TRACE_VIEWER_RELEASE_BASE` to override the download base URL. Supported prebuilt platforms are Windows x64, macOS arm64, macOS x64, Linux x64, and Linux arm64. Requires Paseo 0.11.0 or later.

## Capabilities, data access, and limitations

The plugin reads local session directories read-only: `~/.claude/projects`, `~/.codex`, `~/.dsh`, and `~/.gemini/antigravity`. Indexed summaries are written to a local SQLite file under `$PASEO_HOME/data/agent-trace-viewer/data/agent-graph.db` with automatic retention pruning. Common API keys, tokens, private keys, and password fields are redacted before storage.

All trace reading and rendering stays on the daemon host; the backend sends no telemetry and does not contact external services other than the user-confirmed release download. Status and session list RPCs require `workspace.read`. Download and restart RPCs require `daemon.manage`. The full interactive graph canvas requires a web or desktop client on the daemon host because it connects to `127.0.0.1`.
