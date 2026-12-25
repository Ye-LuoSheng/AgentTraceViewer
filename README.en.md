<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.svg" />
  <img alt="Agent Trace Viewer" src="./docs/assets/hero-dark.svg" width="100%" />
</picture>

<br />

**Local-first, zero-telemetry AI Agent execution trace visualizer & MCP App plugin**

Turn local session logs from Antigravity, DeepSeek DSH, and Codex into an interactive execution graph, waterfall timeline, token dashboard, and chat flow.

<br />

<p>
  <img alt="Go 1.26+" src="https://img.shields.io/badge/Go-1.26%2B-00ADD8?style=flat-square&logo=go&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=0f172a" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white" />
  <img alt="MCP App" src="https://img.shields.io/badge/MCP_App-stdio-EC4899?style=flat-square" />
</p>
<p>
  <img alt="Antigravity" src="https://img.shields.io/badge/Antigravity-Native_Sidebar-14B8A6?style=flat-square" />
  <img alt="DeepSeek DSH" src="https://img.shields.io/badge/DeepSeek_DSH-Cordis_Plugin-3B82F6?style=flat-square" />
  <img alt="Codex" src="https://img.shields.io/badge/Codex-Collector_%2B_MCP-A855F7?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-475569?style=flat-square" />
  <a href="https://github.com/Ye-LuoSheng/AgentTraceViewer/stargazers">
    <img alt="GitHub Stars" src="https://img.shields.io/github/stars/Ye-LuoSheng/AgentTraceViewer?style=flat-square&color=f59e0b" />
  </a>
</p>

<p>
  <a href="#-features">Features</a> ·
  <a href="#-demo">Demo</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-installation">Installation</a> ·
  <a href="#-architecture">Architecture</a> ·
  <a href="#-faq">FAQ</a> ·
  <a href="./README.md"><strong>中文</strong></a>
</p>

</div>

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>🌳 Crisp Interactive Graph</strong><br />
      Screen-space integer card positioning with half-pixel-snapped orthogonal SVG edges eliminates blurry zoom scaling. Includes 3-tier semantic LOD (<code>≥90% / 60–90% / &lt;60%</code>), minimap, and keyword/type highlighting.
    </td>
    <td width="50%" valign="top">
      <strong>⚡ Live Data-Flow Animations</strong><br />
      Active turns and steps show flowing dashed edges, category-colored packet dots, breathing borders, shimmer sweeps, live elapsed timers, camera auto-follow, and adaptive 1s SSE syncing.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>📊 Four Integrated Views</strong><br />
      Switch seamlessly across <strong>Graph</strong>, <strong>Timeline</strong>, <strong>Stats</strong>, and <strong>Chat</strong> over the exact same indexed trace data for debugging, latency analysis, and retrospectives.
    </td>
    <td width="50%" valign="top">
      <strong>⏱️ Waterfall Timeline</strong><br />
      DevTools-style waterfall chart showing step duration, parallel subagent execution, failure markers (e.g. <code>exit 1</code>), and live-extending bars for running steps.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>💬 Enhanced Chat Flow &amp; Rail</strong><br />
      Reads as Prompt → Tool Steps → Assistant Reply with merged repeated steps, collapsible internal flow tools, inline detail expansion, and a right-side turn navigation rail scaled by tokens or duration.
    </td>
    <td width="50%" valign="top">
      <strong>🌗 3-Mode Theme Sync</strong><br />
      Switch between <code>Auto (host/system)</code>, <code>Dark</code>, and <code>Light</code> palettes with live <code>prefers-color-scheme</code> and Antigravity / DSH host theme synchronization.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>🎯 Host Scoping &amp; Sync Toggle</strong><br />
      Use <code>--host-source</code> to show only the current host Agent by default, and flip the top-right <em>Sync all Agents</em> toggle anytime to inspect every local trace together.
    </td>
    <td width="50%" valign="top">
      <strong>📦 Single-Binary Footprint</strong><br />
      The single-file React 19 UI is embedded via <code>go:embed</code> alongside pure-Go SQLite (<code>modernc.org/sqlite</code>) into one portable cross-platform executable.
    </td>
  </tr>
</table>

---

## 🎬 Demo

### Live Execution Graph &amp; Data-Flow Animations

> Synthetic sample data rendered as a self-contained animated SVG showing flowing edges, packet dots, completion flashes, live step inspection, and minimap tracking.

<p align="center">
  <img src="./docs/assets/live-demo.svg" alt="Agent Trace Viewer live graph demo" width="100%" />
</p>

### Four Core Views

<p align="center">
  <img src="./docs/assets/views.svg" alt="Agent Trace Viewer four views: Graph, Timeline, Stats, Chat" width="100%" />
</p>

---

## 🧩 Supported Clients

| Client | Local Log Path | Trace Collector | Native Sidebar 4-View UI | MCP Tools | Default Scoping |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Antigravity** | `~/.gemini/antigravity` | ✅ | ✅ MCP App | ✅ stdio | Antigravity only (toggleable) |
| **DeepSeek DSH** | `~/.dsh` | ✅ | ✅ Cordis Plugin | — | DSH only (toggleable) |
| **Codex Desktop** | `~/.codex` | ✅ | ❌ No host sidebar UI API | ✅ stdio | Aggregated in Web / other hosts |

---

## 🚀 Quick Start

### Prerequisites

- **Go** `1.26+`
- **Node.js** `20+` (with `npm`)

### Clone &amp; Build

```bash
git clone https://github.com/Ye-LuoSheng/AgentTraceViewer.git
cd AgentTraceViewer
```

**Windows (PowerShell):**

```powershell
.\scripts\build.ps1
.\bin\agent-trace-viewer.exe serve --open
```

**macOS / Linux:**

```bash
# 1. Build single-file frontend
cd web && npm ci && npm run build && cd ..

# 2. Build Go binary
go build -trimpath -o ./bin/agent-trace-viewer ./cmd/agent-trace-viewer

# 3. Start local web server and open browser
./bin/agent-trace-viewer serve --open
```

> Pushing a `v*` tag triggers [GitHub Actions Release](./.github/workflows/release.yml), which cross-compiles standalone binaries for Windows, macOS (arm64 &amp; amd64), and Linux.

---

## 📦 Installation

<details>
<summary><strong>1. Antigravity Native Plugin (MCP App)</strong></summary>

<br />

After building, install `plugin/` into `%USERPROFILE%\.gemini\config\plugins\agent-trace-viewer\`:

```powershell
.\scripts\install-antigravity-plugin.ps1
```

Once installed:
- Open **Agent Trace** from the sidebar `+` menu or left navigation bar.
- Ask your Agent to invoke `open_trace_viewer` or `list_agent_sessions`.
- Uses `plugin/bin/launcher.mjs` to spawn the bundled Go binary reliably regardless of `${PLUGIN_ROOT}` expansion rules.

</details>

<details>
<summary><strong>2. DeepSeek DSH Native Sidebar Plugin</strong></summary>

<br />

Run from the repository root (defaults to DSH-only sync with isolated storage under `~/.dsh/storages/agent-trace-viewer/` and an ephemeral port):

```bash
# Web profile (CLI managed)
dsh plugin --profile web add link:./dsh-plugin
```

> **DSH Desktop note**: The `desktop` profile is managed exclusively by the Electron app, so the CLI refuses to edit it. Add `link:<your-repo-path>/dsh-plugin` via the **Plugins** page inside DSH Desktop.

Restart DSH and click **Agent 图谱** in the sidebar to open the full 4-view canvas.

</details>

<details>
<summary><strong>3. Codex (MCP stdio Tools + Collector)</strong></summary>

<br />

Codex sessions are collected automatically and visible inside the Web app, Antigravity, or DSH. To expose trace query tools directly inside Codex, add this to your Codex `config.toml`:

```toml
[mcp_servers.agent_trace_viewer]
command = "/path/to/agent-trace-viewer"
args = ["mcp", "--host-source", "CODEX"]
```

</details>

<details>
<summary><strong>4. Standalone Browser Mode</strong></summary>

<br />

```bash
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765 --open
```

Open `http://127.0.0.1:18765` to explore all local Agent traces without installing any plugin.

</details>

---

## ⚙️ CLI Flags

Usage: `agent-trace-viewer [serve|mcp|version] [flags]`

| Subcommand | Flag | Default | Description |
| :--- | :--- | :--- | :--- |
| `serve` | `--addr` | `127.0.0.1:18765` | HTTP listen address (use `127.0.0.1:0` for an ephemeral port) |
| `serve` | `--data-dir` | OS config dir | Directory storing `agent-graph.db` |
| `serve` | `--host-source` | empty (all) | Default host scope: `ANTIGRAVITY` / `DEEPSEEK_DSH` / `CODEX` |
| `serve` | `--html` | embedded | Hot-load an external `index.html` (also via `AGENT_TRACE_VIEWER_HTML`) |
| `serve` | `--open` | `false` | Open the default browser after startup |
| `mcp` | `--data-dir` | OS config dir | Same as above |
| `mcp` | `--host-source` | empty (all) | Same as above |
| `mcp` | `--html` | embedded | Same as above |
| `version` | — | — | Print version (`--version` / `-v` also supported) |

**Default data directory:**
- **Windows**: `%APPDATA%\AgentTraceViewer\agent-graph.db`
- **macOS**: `~/Library/Application Support/AgentTraceViewer/agent-graph.db`
- **Linux**: `~/.config/AgentTraceViewer/agent-graph.db`

---

## ⌨️ Controls &amp; Shortcuts

| Control | Action |
| :--- | :--- |
| `J` / `K` | Jump to previous / next conversation turn |
| `Enter` | Expand or focus the selected node's details |
| `Esc` | Close the detail drawer or clear highlight |
| `Ctrl + Wheel` | Zoom around cursor with automatic 3-tier LOD |
| Left Drag | Pan canvas (automatically pauses Follow mode) |
| Follow Toggle | Keep the viewport locked onto the active running step |

---

## 🏗️ Architecture

<p align="center">
  <img src="./docs/assets/architecture.svg" alt="Agent Trace Viewer local-first architecture" width="100%" />
</p>

### Repository Layout

```text
AgentTraceViewer/
├── cmd/agent-trace-viewer/     # Unified CLI entry point (serve / mcp / version)
├── internal/
│   ├── agentgraph/             # Collectors (Antigravity / DSH / Codex), SQLite store, semantics & tree layout
│   ├── api/                    # Shared service layer & REST / SSE HTTP handlers
│   ├── mcpserver/              # Pure-Go MCP JSON-RPC 2.0 stdio server & MCP App UI resources
│   └── webui/                  # go:embed single-file HTML loader
├── web/                        # React 19 + TypeScript + Vite Singlefile frontend
├── plugin/                     # Antigravity MCP App bundle (manifest / launcher / skill / logo)
├── dsh-plugin/                 # DeepSeek DSH Cordis sidebar plugin bundle
├── scripts/                    # Windows build & Antigravity plugin install scripts
├── docs/assets/                # Animated SVG banners & diagrams for README
└── .github/workflows/          # GitHub Actions cross-platform Release workflow
```

---

## 🔒 Data &amp; Privacy

- **Read-only source access**: Collectors only read local Agent log directories and never modify or delete original sessions.
- **Local SQLite index**: Normalized traces live strictly in your local `agent-graph.db`.
- **Zero telemetry**: No analytics, tracking, or cloud uploads; the HTTP server binds to `127.0.0.1` by default.

---

## ❓ FAQ

<details>
<summary><strong>Why doesn't Codex Desktop support the embedded 4-view sidebar canvas?</strong></summary>

<br />

Embedding an interactive sidebar canvas requires host UI extension slots and a sandboxed webview (such as Antigravity's `com.google.antigravity/ui.entrypoints` or DSH's Cordis UI slots). Codex Desktop currently exposes stdio MCP text tools rather than native sidebar webviews, so it supports trace collection and MCP queries while the full visual UI runs in standalone browser mode or inside Antigravity / DSH.

</details>

<details>
<summary><strong>Do I need to restart Antigravity after updating the plugin?</strong></summary>

<br />

After re-running `.\scripts\install-antigravity-plugin.ps1`, restart the `agent-trace-viewer_viewer` server from the **Plugins** tab. When iterating solely on the UI, point `AGENT_TRACE_VIEWER_HTML` at `internal/webui/dist/index.html` and reopen the view without rebuilding the Go binary.

</details>

<details>
<summary><strong>What if <code>go build</code> fails on Windows because <code>GOTMPDIR</code> doesn't exist?</strong></summary>

<br />

Override `GOTMPDIR` for the current PowerShell session before running the build script:

```powershell
$env:GOTMPDIR = $env:TEMP
.\scripts\build.ps1
```

</details>

---

## 🗺️ Roadmap

- [ ] Additional local Agent collectors (e.g. Claude Code, Cursor)
- [ ] Side-by-side session comparison & error turn export (Markdown / JSON)
- [ ] Keyword filtering & critical path highlighting in Timeline view
- [ ] Customizable per-model token cost estimation table

---

## 🛠️ Development

```bash
# Terminal 1: start backend (default 127.0.0.1:18765)
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765

# Terminal 2: start Vite dev server (proxies /api automatically)
cd web && npm run dev
```

For rapid Antigravity MCP App UI iteration, set `AGENT_TRACE_VIEWER_HTML` to `internal/webui/dist/index.html`, run `npm run build` in `web/`, and reopen the panel to hot-reload without recompiling Go.

---

<div align="center">

Made with ❤️ by <a href="https://github.com/Ye-LuoSheng">Ye-LuoSheng</a>

If this project helps you understand your AI Agents, consider giving it a ⭐ Star!

</div>
