<div align="center">

<img alt="Agent Trace Viewer" src="./docs/assets/en/hero-light.svg" width="100%" />

<details>
  <summary>Dark</summary>
  <br />
  <img alt="Agent Trace Viewer (dark)" src="./docs/assets/en/hero-dark.svg" width="100%" />
</details>

<br />

Reads local session logs from Antigravity, DeepSeek DSH, Codex, and Claude Code, and plots every tool call, duration, and token count per turn.

<p>
  <a href="https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest">
    <img alt="Release" src="https://img.shields.io/github/v/release/Ye-LuoSheng/AgentTraceViewer?style=flat-square&color=3b82f6" />
  </a>
  <img alt="Go 1.26+" src="https://img.shields.io/badge/Go-1.26%2B-00ADD8?style=flat-square&logo=go&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=0f172a" />
  <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-475569?style=flat-square" />
  <a href="https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/">
    <img alt="awesome · DSH plugin" src="https://awesome-dsh-plugin.com/badge.svg" />
  </a>
  <a href="https://m8ven.ai/mcp/ye-luosheng/agenttraceviewer?s=readme">
    <img alt="M8ven Verified" src="https://m8ven.ai/badge/mcp/ye-luosheng/agenttraceviewer?variant=verified" />
  </a>
  <a href="https://github.com/Ye-LuoSheng/AgentTraceViewer/stargazers">
    <img alt="GitHub Stars" src="https://img.shields.io/github/stars/Ye-LuoSheng/AgentTraceViewer?style=flat-square&color=f59e0b" />
  </a>
</p>

<p>
  <a href="#why">Why</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#install">Install</a> ·
  <a href="#usage">Usage</a> ·
  <a href="./README.md">中文</a>
</p>

</div>

## Why

An Agent run can easily hit dozens of tool calls, and it is hard to tell from a chat thread which files were read, which commands ran, or where it failed. This tool reads your local logs and lays the run out visually.

## Features

- Graph view: session → turn → tool step → subagent, with zoom-based detail levels, minimap, search, and highlighting.
- Timeline: waterfall bars showing step durations, parallel work, and failures (such as `exit 1`).
- Stats: per-turn tokens, tool breakdown, total duration, failure rate, and per-model cost estimation.
- Chat flow: prompt → steps → reply, with merged repeated steps, collapsible internal tools, and a turn rail on the right.
- Files view: aggregates file writes/edits/deletes (optionally reads) by path with diff-aware code blocks.
- Export & MCP self-inspection: export Markdown reports or self-contained HTML snapshots; MCP tools let agents inspect failed steps, slowest steps, and modified files.
- Live updates & full EN/ZH labels: active runs refresh faster with content-hash skipping; node labels localize completely in English or Chinese.
- Theme & scoping: light, dark, or follow host/system; defaults to the current client's sessions with a "Sync all Agents" toggle.

## Screenshots

Mockups with synthetic sample data.

### Graph and live updates

<img alt="Live graph demo" src="./docs/assets/en/live-demo-light.svg" width="100%" />

<details>
  <summary>Dark</summary>
  <br />
  <img alt="Live graph demo (dark)" src="./docs/assets/en/live-demo-dark.svg" width="100%" />
</details>

### Core views

In addition to the four views below, the top bar includes a Files view grouping all file edits and diffs by path.

<img alt="Core views" src="./docs/assets/en/views-light.svg" width="100%" />

<details>
  <summary>Dark</summary>
  <br />
  <img alt="Four views (dark)" src="./docs/assets/en/views-dark.svg" width="100%" />
</details>

## Supported clients

| Client | Log path | Sidebar UI |
| :--- | :--- | :--- |
| Antigravity | `~/.gemini/antigravity` | Yes (MCP App) |
| DeepSeek DSH | `~/.dsh` | Yes ([listed on awesome-dsh-plugin](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)) |
| EnsoCode | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | Yes ([listed in `enso-plugins`](https://github.com/J3n5en/enso-plugins)) |
| Paseo | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | Yes ([listed in `getpaseo/plugins`](https://github.com/getpaseo/plugins)) |
| Orca | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | Yes ([listed in `orca-community-plugins`](https://github.com/stablyai/orca-community-plugins)) |
| Codex | `~/.codex` | No, open in browser |
| Claude Code | `~/.claude/projects` | No, view in browser / Antigravity / DSH / Paseo / Orca / EnsoCode |

## Install

### Download prebuilt binaries (recommended)

Grab prebuilt packages from [GitHub Releases](https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest) (Windows / macOS arm64 & amd64 / Linux):

- **Antigravity plugin**: Download `agent-trace-viewer-plugin-<os>-<arch>.zip` / `.tar.gz`, extract `agent-trace-viewer/` into `~/.gemini/config/plugins/` (Windows: `%USERPROFILE%\.gemini\config\plugins\`), and restart the `agent-trace-viewer_viewer` server in the Plugins tab.
- **Standalone app**: Download `agent-trace-viewer-<os>-<arch>(.exe)` and run `serve --open`.
- Verify checksums with `SHA256SUMS.txt`.

### Build from source

Requires Go 1.26+ and Node.js 20+.

```bash
git clone https://github.com/Ye-LuoSheng/AgentTraceViewer.git
cd AgentTraceViewer
```

Windows (PowerShell):

```powershell
.\scripts\build.ps1
```

macOS / Linux:

```bash
./scripts/build.sh
```

Pushing a `v*` tag triggers GitHub Actions to build Windows, macOS, and Linux binaries, Antigravity plugin bundles, and `SHA256SUMS.txt` for Releases.

<details>
  <summary>Antigravity plugin (MCP App)</summary>

  <br />

  ```powershell
  # Windows
  .\scripts\install-antigravity-plugin.ps1
  ```

  ```bash
  # macOS / Linux
  ./scripts/install-antigravity-plugin.sh
  ```

  Copies `plugin/` to `~/.gemini/config/plugins/agent-trace-viewer/`. Open Agent Trace from the sidebar or call `open_trace_viewer`, `list_agent_sessions`, `get_failed_steps`, `get_slowest_steps`, or `get_modified_files`. Uses `plugin/bin/launcher.mjs` to spawn the Go binary reliably without relying on `${PLUGIN_ROOT}` expansion in `command`.

</details>

<details>
  <summary>DeepSeek DSH plugin</summary>

  <br />

  - **Install from plugin market (recommended)**: search **`AgentTraceViewer`** in `dsh-market` (listed on [awesome-dsh-plugin](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)).
  - **Install via CLI**: defaults to DSH sessions only, stores data in `~/.dsh/storages/agent-trace-viewer/`, and assigns a free port. On first launch it automatically downloads and SHA-256 verifies the matching backend binary from GitHub Releases into `~/.dsh/cache/agent-trace-viewer/`:

  ```bash
  # Prebuilt release tarball (recommended)
  dsh plugin --profile web add https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest/download/dsh-agent-trace-viewer.tgz

  # Or link from a local clone (development)
  dsh plugin --profile web add link:./dsh-plugin
  ```

  The `desktop` profile is managed by the Electron app, so the CLI refuses to edit it. Add the Release `.tgz` URL above or `link:<your-repo-path>/dsh-plugin` on the Plugins page inside DSH Desktop. Restart DSH and click "Agent Graph" in the sidebar.

</details>

<details>
  <summary>EnsoCode plugin</summary>

  <br />

  Install **Agent Trace Viewer** from **Settings → Plugins → Market** inside EnsoCode, or install from the repository subdirectory:

  `https://github.com/Ye-LuoSheng/AgentTraceViewer/tree/main/enso-plugin`

  After enabling, open **Agent Trace** in the sidebar and click **Download & Start** to fetch the matching backend binary (64 MiB cap, verified against hardcoded per-platform SHA-256 digests) into the plugin's private data directory. The host worker proxies all calls using a random 32-byte per-launch Bearer token, and MCP runs with `--read-only` exposing only the 4 read-only tools. Listed in the official [`J3n5en/enso-plugins`](https://github.com/J3n5en/enso-plugins) market.

</details>

<details>
  <summary>Paseo plugin</summary>

  <br />

  Listed in the official [`getpaseo/plugins`](https://github.com/getpaseo/plugins) registry, or install directly from GitHub:

  ```bash
  paseo plugin add git:Ye-LuoSheng/AgentTraceViewer:paseo-plugin
  ```

  Open **Agent Trace** in the sidebar and confirm **Download & Start** on first run to fetch and SHA-256 verify the matching backend binary from GitHub Releases. Web and desktop clients render the full five-view UI; mobile clients show a session summary list.

</details>

<details>
  <summary>Orca plugin</summary>

  <br />

  Listed in the official Orca community plugin directory [`stablyai/orca-community-plugins`](https://github.com/stablyai/orca-community-plugins) (plugin ID: `ye-luosheng.agent-trace-viewer`) — search **Agent Trace Viewer** in the Orca plugin market to install. Standalone plugin repository: [`Ye-LuoSheng/orca-agent-trace-viewer`](https://github.com/Ye-LuoSheng/orca-agent-trace-viewer) (pinned per-platform SHA-256 verification and per-session Bearer token authentication).

</details>

<details>
  <summary>Codex (MCP stdio)</summary>

  <br />

  Codex logs are collected automatically and can be viewed in the browser, Antigravity, or DSH. To query sessions from Codex via MCP, add this to `config.toml`:

  ```toml
  [mcp_servers.agent_trace_viewer]
  command = "/path/to/agent-trace-viewer"
  args = ["mcp", "--host-source", "CODEX"] # append "--read-only" to expose only the 4 read-only tools
  ```

</details>

<details>
  <summary>Standalone browser</summary>

  <br />

  ```bash
  ./bin/agent-trace-viewer serve --addr 127.0.0.1:18765 --open
  ```

  Then visit `http://127.0.0.1:18765`.

</details>

## Usage

Command: `agent-trace-viewer [serve|mcp|version] [flags]`

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--addr` | `127.0.0.1:18765` | HTTP listen address (`127.0.0.1:0` picks a free port) |
| `--data-dir` | OS config dir | Directory for `agent-graph.db` |
| `--host-source` | empty (all) | Limit default sync to `ANTIGRAVITY`, `DEEPSEEK_DSH`, `CODEX`, or `CLAUDE_CODE` |
| `--retention-days` | `30` | Prune non-running, unpinned sessions older than N days (`0` disables) |
| `--max-sessions` | `200` | Keep at most N non-running, unpinned root sessions (`0` disables) |
| `--no-redact` | `false` | Disable secret redaction before persisting command/output previews |
| `--html` | embedded | Hot-load an external `index.html` (or set `AGENT_TRACE_VIEWER_HTML`) |
| `--open` | `false` | Open browser on startup |

The `mcp` subcommand accepts `--data-dir`, `--host-source`, `--read-only` (exposes only the 4 read-only query tools, disabling UI resources and mutating `app_*` tools), `--retention-days`, `--max-sessions`, `--no-redact`, and `--html`.

The `serve` subcommand supports optional Bearer token authentication via the `AGENT_TRACE_VIEWER_AUTH_TOKEN` environment variable (recommended when spawned by plugin hosts instead of CLI flags).

Default database path:
- Windows: `%APPDATA%\AgentTraceViewer\agent-graph.db`
- macOS: `~/Library/Application Support/AgentTraceViewer/agent-graph.db`
- Linux: `~/.config/AgentTraceViewer/agent-graph.db`

Shortcuts:

| Input | Action |
| :--- | :--- |
| `J` / `K` | Previous / next turn |
| `Enter` | Open selected node details |
| `Esc` | Close details or clear highlight |
| `Ctrl + wheel` | Zoom canvas |
| Left drag | Pan canvas (pauses follow mode) |
| Follow button | Keep the running step in view |

## Architecture

<img alt="Architecture" src="./docs/assets/en/architecture-light.svg" width="100%" />

<details>
  <summary>Dark</summary>
  <br />
  <img alt="Architecture (dark)" src="./docs/assets/en/architecture-dark.svg" width="100%" />
</details>

```text
AgentTraceViewer/
├── cmd/agent-trace-viewer/   # CLI entry (serve / mcp / version)
├── internal/
│   ├── agentgraph/           # Collectors, SQLite store, semantics, layout
│   ├── api/                  # REST / SSE server
│   ├── mcpserver/            # MCP JSON-RPC 2.0 stdio server
│   └── webui/                # go:embed single-file HTML
├── web/                      # React 19 + TypeScript + Vite frontend
├── plugin/                   # Antigravity plugin bundle
├── dsh-plugin/               # DeepSeek DSH plugin bundle
├── enso-plugin/              # EnsoCode plugin bundle
├── paseo-plugin/             # Paseo plugin bundle
├── orca-plugin/              # Orca plugin bundle (mirrored to orca-agent-trace-viewer)
├── scripts/                  # Build and install scripts
├── docs/assets/              # README SVG images
└── .github/workflows/        # Release workflow
```

## Privacy & Security

Source logs are opened read-only and never modified. Indexed traces live in a local SQLite file (`agent-graph.db`) with automatic retention pruning and periodic `VACUUM`. Session titles as well as common API keys, tokens, private keys, and passwords are redacted before persistence (override with `--no-redact`), and unredacted legacy snippets are masked client-side until revealed. Nothing is uploaded. The HTTP server binds to `127.0.0.1` by default, enforces strict loopback `Host` validation, checks `Origin`, `Sec-Fetch-Site`, and `application/json` `Content-Type` on mutating requests (`POST`/`PUT`/`PATCH`/`DELETE`) to prevent DNS rebinding and CSRF, and supports constant-time Bearer token auth via `AGENT_TRACE_VIEWER_AUTH_TOKEN`.

## FAQ

<details>
  <summary>Why doesn't Codex Desktop have a sidebar view?</summary>

  <br />

  Embedding a sidebar view requires host UI slots and a webview (like Antigravity's MCP App or DSH's Cordis slots). Codex Desktop currently only exposes stdio MCP tools, so logs can be collected and queried there, while the UI runs in a browser or another host.

</details>

<details>
  <summary>Do I need to restart Antigravity after updating the plugin?</summary>

  <br />

  After re-running `.\scripts\install-antigravity-plugin.ps1`, restart `agent-trace-viewer_viewer` from the Plugins tab. When editing only the frontend, point `AGENT_TRACE_VIEWER_HTML` to `internal/webui/dist/index.html` and reopen the panel.

</details>

<details>
  <summary>go build fails on Windows because GOTMPDIR does not exist?</summary>

  <br />

  Override it in the current PowerShell session:

  ```powershell
  $env:GOTMPDIR = $env:TEMP
  .\scripts\build.ps1
  ```

</details>

## Plans

- [x] Claude Code local session log collector (`~/.claude/projects`)
- [ ] More local Agent collectors (e.g. Cursor, Windsurf)
- [ ] Side-by-side session comparison view
- [ ] Keyword filter in Timeline view

## License

[MIT](./LICENSE) © 2026 Ye-LuoSheng

## Development

```bash
# Backend
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765

# Frontend (proxies /api)
cd web && npm run dev
```

---

Author: [Ye-LuoSheng](https://github.com/Ye-LuoSheng). Star the repo if you find it useful.
