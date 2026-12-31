# dsh-agent-trace-viewer

[![awesome · DSH plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)

DeepSeek Harness (DSH) sidebar plugin for [Agent Trace Viewer](https://github.com/Ye-LuoSheng/AgentTraceViewer).

Visualize local DSH, Antigravity, Codex, and Claude Code execution traces inside DSH with five views:

- **Graph**: interactive multi-level call tree (root session, turns, tool steps, subagents) with zoom-adaptive cards, minimap, search/filters, and live data-flow animations.
- **Timeline**: waterfall chart showing step durations and parallel execution.
- **Stats**: per-turn token bars, tool-type breakdown, failure rate, and estimated cost by model.
- **Chat flow**: readable turn-by-turn transcript with merged duplicate steps and turn navigation bar.
- **Files**: modified files summary with diff view and secret redaction toggle.

## Previews

![Graph view and live data flow](./assets/screenshot-1-graph-light.png)

![Core views preview](./assets/screenshot-2-views-light.png)

## How it works

On open, the plugin launches the local Go backend bound to `127.0.0.1` on an ephemeral free port, reading `~/.dsh` read-only (`--host-source DEEPSEEK_DSH`) and storing its SQLite index under `~/.dsh/storages/agent-trace-viewer/`. By default it only syncs DSH sessions; syncing other local agent logs is opt-in from the UI.

## Install

Recommended: search **`AgentTraceViewer`** in **dsh-market** (listed on [awesome-dsh-plugin](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)) and install with one click.

Or install via CLI:

```bash
# Web profile (prebuilt release tarball)
dsh plugin --profile web add https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest/download/dsh-agent-trace-viewer.tgz
```

For local development from a cloned repository:

```bash
dsh plugin --profile web add link:./dsh-plugin
```

For DSH Desktop, add the tarball URL or `link:<your-repo-path>/dsh-plugin` from the Plugins page inside the app, then restart DSH and open **Agent Trace** in the sidebar.

## First-run binary download

If no local binary is found (`AGENT_TRACE_VIEWER_BIN`, `../bin/`, `./bin/`, or `~/.dsh/cache/agent-trace-viewer/v<version>/`), the plugin downloads the matching platform binary from the corresponding GitHub Release tag (`v<version>`), verifies its SHA-256 against `SHA256SUMS.txt`, marks it executable on Unix, and caches it under `~/.dsh/cache/agent-trace-viewer/v<version>/`.

### Supported platforms

- Windows `x64` (`agent-trace-viewer-windows-amd64.exe`)
- macOS `arm64` (`agent-trace-viewer-darwin-arm64`)
- macOS `x64` (`agent-trace-viewer-darwin-amd64`)
- Linux `x64` (`agent-trace-viewer-linux-amd64`)
- Linux `arm64` (`agent-trace-viewer-linux-arm64`)

### Environment variables

- `AGENT_TRACE_VIEWER_BIN`: path to a prebuilt/custom `agent-trace-viewer` binary (skips download).
- `AGENT_TRACE_VIEWER_NO_DOWNLOAD=1`: disable automatic download on first run.
- `AGENT_TRACE_VIEWER_RELEASE_BASE`: override the GitHub Releases download base URL (e.g. for an internal mirror).
- `DSH_HOME`: override the default `~/.dsh` directory.

## License

MIT
