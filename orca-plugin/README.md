# Agent Trace Viewer for Orca

Sidebar panel plugin for [Orca](https://github.com/stablyai/orca) powered by [Agent Trace Viewer](https://github.com/Ye-LuoSheng/AgentTraceViewer).

Inspect local execution traces from **Claude Code**, **Codex**, **DeepSeek DSH**, and **Antigravity** across five interactive views:

- **Graph**: multi-level execution tree (session → turn → tool step → subagent) with zoom-based detail levels, minimap, search, filters, and live data-flow animations.
- **Timeline**: waterfall chart highlighting step durations, parallel work, and failures.
- **Stats**: per-turn token bars, tool-type breakdown, failure rate, and estimated cost by model.
- **Chat flow**: turn-by-turn transcript with merged duplicate steps and a turn navigation rail.
- **Files**: modified files summary with diff view and secret redaction toggle.

## How it works

The plugin ships a self-contained single-file HTML panel (`panel.html`, built from [`Ye-LuoSheng/AgentTraceViewer@v0.2.4`](https://github.com/Ye-LuoSheng/AgentTraceViewer/tree/v0.2.4/web) `web/`) and a lightweight Node worker (`worker/main.mjs`) that manages the local `agent-trace-viewer` Go backend bound strictly to `127.0.0.1` on an ephemeral free port.

No binary is bundled inside this repository, and nothing is downloaded on plugin activation. When you open the panel for the first time and click **Download & Start**, the worker downloads the matching release binary from `https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download/v0.2.4/`, verifies its SHA-256 against the digests hardcoded in `worker/main.mjs` (`PINNED_SHA256`, no remote checksum fetch or base-URL override), and caches it under the plugin data directory (`ORCA_PLUGIN_DATA`, or `~/.cache/orca-agent-trace-viewer/`).

### Supported platforms

- Windows `x64` (`agent-trace-viewer-windows-amd64.exe`)
- macOS `arm64` (`agent-trace-viewer-darwin-arm64`)
- macOS `x64` (`agent-trace-viewer-darwin-amd64`)
- Linux `x64` (`agent-trace-viewer-linux-amd64`)
- Linux `arm64` (`agent-trace-viewer-linux-arm64`)

### Environment variables

- `AGENT_TRACE_VIEWER_BIN`: path to a prebuilt/custom `agent-trace-viewer` binary (skips download).

## Privacy & security

- Source session logs are opened read-only and never modified.
- Common API keys, tokens, private keys, and passwords are redacted before indexing into the local SQLite database.
- Each worker launch generates a random 32-byte bearer token passed to the backend via `AGENT_TRACE_VIEWER_AUTH_TOKEN` (not CLI flags). All routes require this token (constant-time comparison) and strict `Host` header validation (`127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`). The raw loopback URL is never exposed to the panel UI.
- The backend listens only on `127.0.0.1` and uploads no data or telemetry.

## License

MIT — source code lives at [Ye-LuoSheng/AgentTraceViewer](https://github.com/Ye-LuoSheng/AgentTraceViewer).
