<div align="center">

<img alt="Agent Trace Viewer" src="./docs/assets/hero-light.svg" width="100%" />

<details>
  <summary>深色</summary>
  <br />
  <img alt="Agent Trace Viewer (dark)" src="./docs/assets/hero-dark.svg" width="100%" />
</details>

<br />

在本机读取 Antigravity、DeepSeek DSH、Codex 和 Claude Code 的会话日志，把 Agent 每一轮调用了哪些工具、花了多久、用了多少 Token 画成图。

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
  <a href="#为什么写这个">介绍</a> ·
  <a href="#截图">截图</a> ·
  <a href="#安装">安装</a> ·
  <a href="#使用">使用</a> ·
  <a href="./README.en.md">English</a>
</p>

</div>

## 为什么写这个

Agent 一次任务经常跑几十上百步，聊天窗口里很难看清它到底读了哪些文件、执行了什么命令、在哪一步卡住或报错。写了这个工具，直接读本机日志，把整个执行过程摊开来看。

## 功能

- 图谱视图：按 会话 → 轮次 → 工具步骤 → 子代理 排列，支持缩放（按比例切换详略）、小地图、搜索和高亮。
- 时间线：瀑布图展示每一步的耗时、并行关系和失败位置（比如 `exit 1`）。
- 统计：查看每轮 Token 消耗、工具类型占比、总耗时、失败率和按模型估算费用。
- 对话流：按 提问 → 工具步骤 → 回复 阅读，合并连续重复步骤，可折叠内部流程工具，右侧带轮次导航条。
- 文件改动：按文件路径汇总写/改/删记录（可选包含读取），复用 Diff 代码块展示每次变更。
- 导出与自查：支持导出 Markdown 复盘报告或自包含 HTML 快照；提供 MCP 工具让 Agent 查询失败步骤、最慢步骤与修改文件。
- 实时状态与双语：运行中的会话自动加快刷新并支持内容指纹跳过无变化重绘；节点文案完整支持中英文切换。
- 主题与隔离：支持浅色 / 深色 / 跟随宿主或系统；默认只看当前客户端会话，右上角可一键打开“同步全部 Agent”。

## 截图

示意图，数据为虚构。

### 图谱与实时动效

<img alt="Live graph demo" src="./docs/assets/live-demo-light.svg" width="100%" />

<details>
  <summary>深色</summary>
  <br />
  <img alt="Live graph demo (dark)" src="./docs/assets/live-demo-dark.svg" width="100%" />
</details>

### 核心视图

除下面四个视图外，顶栏还提供「文件」视图，按路径汇总所有写/改/删记录与 Diff。

<img alt="Core views" src="./docs/assets/views-light.svg" width="100%" />

<details>
  <summary>深色</summary>
  <br />
  <img alt="Four views (dark)" src="./docs/assets/views-dark.svg" width="100%" />
</details>

## 支持的客户端

| 客户端 | 日志位置 | 侧边栏界面 |
| :--- | :--- | :--- |
| Antigravity | `~/.gemini/antigravity` | 支持（MCP App） |
| DeepSeek DSH | `~/.dsh` | 支持（[awesome-dsh-plugin 已收录](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)） |
| EnsoCode | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | 支持（[`enso-plugins` 官方市场已收录](https://github.com/J3n5en/enso-plugins)） |
| Paseo | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | 支持（[`getpaseo/plugins` 已收录](https://github.com/getpaseo/plugins)） |
| Orca | `~/.claude` / `~/.codex` / `~/.dsh` / `~/.gemini/antigravity` | 支持（[`orca-community-plugins` 官方市场已收录](https://github.com/stablyai/orca-community-plugins)） |
| Codex | `~/.codex` | 不支持，可用浏览器打开 |
| Claude Code | `~/.claude/projects` | 不支持，可用浏览器 / Antigravity / DSH / Paseo / Orca / EnsoCode 打开 |

## 安装

### 直接下载（推荐，无需编译）

前往 [GitHub Releases](https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest) 下载对应平台的预编译包（支持 Windows / macOS arm64 & amd64 / Linux）：

- **Antigravity 插件**：下载 `agent-trace-viewer-plugin-<os>-<arch>.zip` / `.tar.gz`，将其中的 `agent-trace-viewer/` 解压到 `~/.gemini/config/plugins/`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\`），然后在 Antigravity 的 Plugins 页签重启 `agent-trace-viewer_viewer` 即可。
- **独立运行**：下载 `agent-trace-viewer-<os>-<arch>(.exe)`，执行 `serve --open` 启动本地 Web 服务。
- 可对照同页面的 `SHA256SUMS.txt` 校验文件完整性。

### 从源码构建

需要 Go 1.26+ 和 Node.js 20+。

```bash
git clone https://github.com/Ye-LuoSheng/AgentTraceViewer.git
cd AgentTraceViewer
```

Windows（PowerShell）：

```powershell
.\scripts\build.ps1
```

macOS / Linux：

```bash
./scripts/build.sh
```

推送 `v*` tag 后，GitHub Actions 会自动编译 Windows / macOS / Linux 单文件二进制、打包各平台 Antigravity 插件压缩包并生成 `SHA256SUMS.txt` 发布到 Release。

<details>
  <summary>Antigravity 插件（MCP App）</summary>

  <br />

  ```powershell
  # Windows
  .\scripts\install-antigravity-plugin.ps1
  ```

  ```bash
  # macOS / Linux
  ./scripts/install-antigravity-plugin.sh
  ```

  脚本会把 `plugin/` 复制到 `~/.gemini/config/plugins/agent-trace-viewer/`。安装后可以从侧边栏打开 Agent Trace，也可以在对话里调用 `open_trace_viewer`、`list_agent_sessions`、`get_failed_steps`、`get_slowest_steps`、`get_modified_files`。内部通过 `plugin/bin/launcher.mjs` 启动 Go 二进制，避免 `${PLUGIN_ROOT}` 展开兼容问题。

</details>

<details>
  <summary>DeepSeek DSH 插件</summary>

  <br />

  - **插件市场一键安装（推荐）**：在 `dsh-market` 中搜索 **`AgentTraceViewer`** 即可直接安装（已收录于 [awesome-dsh-plugin](https://awesome-dsh-plugin.com/p/Ye-LuoSheng/AgentTraceViewer--dsh-plugin/)）。
  - **命令行安装**：默认只同步 DSH 会话，数据放在 `~/.dsh/storages/agent-trace-viewer/`，端口自动分配；首次启动会自动从 GitHub Releases 下载并校验当前平台的后端二进制到 `~/.dsh/cache/agent-trace-viewer/`：

  ```bash
  # 直接安装预构建插件包（推荐，免源码编译）
  dsh plugin --profile web add https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/latest/download/dsh-agent-trace-viewer.tgz

  # 或从本地仓库链接（开发调试）
  dsh plugin --profile web add link:./dsh-plugin
  ```

  DSH Desktop 的 `desktop` profile 由 Electron 应用管理，CLI 会拒绝修改。请在桌面端的「插件」页面添加上面的 Release `.tgz` 地址或本地路径 `link:<你的仓库目录>/dsh-plugin`。重启 DSH 后，点左侧栏的「Agent 图谱」即可打开。

</details>

<details>
  <summary>EnsoCode 插件</summary>

  <br />

  在 EnsoCode 中打开 **设置 → 插件 → 市场** 搜索 `Agent Trace Viewer`，或通过仓库子目录安装：

  `https://github.com/Ye-LuoSheng/AgentTraceViewer/tree/main/enso-plugin`

  启用后打开侧栏「Agent Trace」，点击「下载并启动」即可从 GitHub Releases 下载当前平台二进制（限 64 MiB，并使用源码硬编码的各平台 SHA-256 摘要校验，缓存于插件私有目录，卸载时自动清理）。插件主进程每次启动随机生成 32 字节 Bearer Token 代理通信，MCP 默认以 `--read-only` 模式仅暴露 4 个只读工具。已收录于 [`J3n5en/enso-plugins`](https://github.com/J3n5en/enso-plugins) 官方市场。

</details>

<details>
  <summary>Paseo 插件</summary>

  <br />

  已收录于官方注册表 [`getpaseo/plugins`](https://github.com/getpaseo/plugins)，也可直接从仓库安装：

  ```bash
  paseo plugin add git:Ye-LuoSheng/AgentTraceViewer:paseo-plugin
  ```

  打开侧栏「Agent Trace」，首次使用需显式点击「Download & Start」确认后才会从 GitHub Releases 下载并校验当前平台二进制。Web/桌面端提供完整五视图画布，移动端提供会话摘要列表。

</details>

<details>
  <summary>Orca 插件</summary>

  <br />

  已正式收录于 Orca 官方社区插件目录 [`stablyai/orca-community-plugins`](https://github.com/stablyai/orca-community-plugins)（插件 ID：`ye-luosheng.agent-trace-viewer`），可在 Orca 插件市场直接搜索 **Agent Trace Viewer** 安装。独立插件仓库：[`Ye-LuoSheng/orca-agent-trace-viewer`](https://github.com/Ye-LuoSheng/orca-agent-trace-viewer)（内置各平台固定 SHA-256 摘要校验与每会话随机 Bearer Token 鉴权）。

</details>

<details>
  <summary>Codex（MCP stdio）</summary>

  <br />

  Codex 会话会被自动采集，在浏览器或 Antigravity / DSH 中查看。想在 Codex 里用 MCP 查询会话，在 `config.toml` 加入：

  ```toml
  [mcp_servers.agent_trace_viewer]
  command = "/path/to/agent-trace-viewer"
  args = ["mcp", "--host-source", "CODEX"] # 如需仅暴露 4 个只读工具，可追加 "--read-only"
  ```

</details>

<details>
  <summary>独立浏览器模式</summary>

  <br />

  ```bash
  ./bin/agent-trace-viewer serve --addr 127.0.0.1:18765 --open
  ```

  访问 `http://127.0.0.1:18765` 即可使用。

</details>

## 使用

命令格式：`agent-trace-viewer [serve|mcp|version] [flags]`

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--addr` | `127.0.0.1:18765` | HTTP 监听地址（`127.0.0.1:0` 自动分配端口） |
| `--data-dir` | 系统配置目录 | `agent-graph.db` 存放目录 |
| `--host-source` | 空（全部） | 默认只同步指定客户端：`ANTIGRAVITY` / `DEEPSEEK_DSH` / `CODEX` / `CLAUDE_CODE` |
| `--retention-days` | `30` | 自动清理超过 N 天的非运行/未固定会话（`0` 禁用） |
| `--max-sessions` | `200` | 最多保留 N 个非运行/未固定根会话（`0` 禁用） |
| `--no-redact` | `false` | 关闭入库前的敏感凭据自动脱敏 |
| `--html` | 内嵌单文件 | 热加载外部 `index.html`（也可用 `AGENT_TRACE_VIEWER_HTML`） |
| `--open` | `false` | 启动后自动打开浏览器 |

`mcp` 子命令支持 `--data-dir`、`--host-source`、`--read-only`（仅暴露 4 个只读查询工具，禁用 UI 资源与 `app_*` 写/删工具）、`--retention-days`、`--max-sessions`、`--no-redact`、`--html`。

`serve` 子命令支持通过环境变量 `AGENT_TRACE_VIEWER_AUTH_TOKEN` 启用 Bearer Token 鉴权（建议由插件宿主随机生成并传入，避免经命令行参数暴露）。

默认数据目录：
- Windows：`%APPDATA%\AgentTraceViewer\agent-graph.db`
- macOS：`~/Library/Application Support/AgentTraceViewer/agent-graph.db`
- Linux：`~/.config/AgentTraceViewer/agent-graph.db`

快捷键：

| 操作 | 作用 |
| :--- | :--- |
| `J` / `K` | 切换上一轮 / 下一轮 |
| `Enter` | 查看选中节点详情 |
| `Esc` | 关闭详情或取消高亮 |
| `Ctrl + 滚轮` | 缩放画布 |
| 左键拖拽 | 平移画布（开启跟随时会自动暂停） |
| 跟随按钮 | 自动定位到当前运行的步骤 |

## 架构

<img alt="Architecture" src="./docs/assets/architecture-light.svg" width="100%" />

<details>
  <summary>深色</summary>
  <br />
  <img alt="Architecture (dark)" src="./docs/assets/architecture-dark.svg" width="100%" />
</details>

```text
AgentTraceViewer/
├── cmd/agent-trace-viewer/   # CLI 入口（serve / mcp / version）
├── internal/
│   ├── agentgraph/           # 采集器、SQLite 存储、语义翻译和布局
│   ├── api/                  # REST / SSE 服务
│   ├── mcpserver/            # MCP JSON-RPC 2.0 stdio 服务
│   └── webui/                # go:embed 单文件 HTML
├── web/                      # React 19 + TypeScript + Vite 前端
├── plugin/                   # Antigravity 插件包
├── dsh-plugin/               # DeepSeek DSH 插件包
├── enso-plugin/              # EnsoCode 插件包
├── paseo-plugin/             # Paseo 插件包
├── orca-plugin/              # Orca 插件包（同步至 orca-agent-trace-viewer）
├── scripts/                  # 构建和安装脚本
├── docs/assets/              # README SVG 图
└── .github/workflows/        # Release 自动构建
```

## 隐私与安全

只读取本地 Agent 日志，不修改或删除原文件。索引数据存在本机 SQLite（`agent-graph.db`），默认自动清理超期会话并定期执行 `VACUUM`。入库前默认对会话标题以及常见 API Key、Token、私钥和密码字段脱敏（可用 `--no-redact` 关闭），前端对历史未脱敏记录默认遮罩并支持点击显隐。不上传任何数据。HTTP 服务默认只监听 `127.0.0.1`，在回环地址下强制校验 `Host` 头，对 `POST`/`PUT`/`PATCH`/`DELETE` 校验 `Origin`、`Sec-Fetch-Site` 与 `application/json` `Content-Type`（防 DNS rebinding 与 CSRF），并支持通过 `AGENT_TRACE_VIEWER_AUTH_TOKEN` 开启恒定时间 Bearer Token 鉴权。

## 常见问题

<details>
  <summary>为什么 Codex 桌面端没有侧边栏画面？</summary>

  <br />

  内嵌画布需要客户端提供插件 UI 插槽和网页容器（如 Antigravity 的 MCP App 或 DSH 的 Cordis 插槽）。Codex 桌面端目前只提供 stdio MCP 工具调用，所以只能采集日志和查数据，界面需要在浏览器或其他宿主里打开。

</details>

<details>
  <summary>更新 Antigravity 插件后要重启吗？</summary>

  <br />

  重新运行 `.\scripts\install-antigravity-plugin.ps1` 后，在 Plugins 页签重启 `agent-trace-viewer_viewer` 服务即可。只改前端时，把 `AGENT_TRACE_VIEWER_HTML` 指向 `internal/webui/dist/index.html`，重新打开面板就能生效。

</details>

<details>
  <summary>Windows 上 go build 报 GOTMPDIR 不存在怎么办？</summary>

  <br />

  在当前 PowerShell 窗口临时覆盖即可：

  ```powershell
  $env:GOTMPDIR = $env:TEMP
  .\scripts\build.ps1
  ```

</details>

## 计划

- [x] 支持 Claude Code 本地会话日志采集（`~/.claude/projects`）
- [ ] 支持更多本地 Agent 日志（如 Cursor、Windsurf）
- [ ] 会话对比视图
- [ ] 时间线关键字筛选

## 许可证

[MIT](./LICENSE) © 2026 Ye-LuoSheng

## 开发

```bash
# 后端
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765

# 前端（自动代理 /api）
cd web && npm run dev
```

---

作者：[Ye-LuoSheng](https://github.com/Ye-LuoSheng)。觉得有用可以点个 Star。
