# Agent Trace Viewer

独立的本地 AI Agent 执行轨迹可视化工具与 **Antigravity MCP App 插件**。

支持采集并展示以下本地 Agent 的多层级执行树（根会话 → 对话轮次 → 工具步骤 → 子代理）：
- **Antigravity**
- **DeepSeek DSH**
- **Codex**

## 目录结构

```text
AgentTraceViewer/
├── cmd/agent-trace-viewer/   # 统一 CLI 入口（serve / mcp / version）
├── internal/
│   ├── agentgraph/           # 核心采集器、SQLite 存储、语义翻译与树布局引擎
│   ├── api/                  # 共享业务层 + REST/SSE HTTP 服务
│   ├── mcpserver/            # 纯 Go MCP JSON-RPC 2.0 Stdio Server + MCP App UI
│   └── webui/                # go:embed 单文件 HTML 资源加载器
├── web/                      # React + TypeScript + Vite Singlefile 交互画布
├── plugin/                   # Antigravity 插件包（plugin.json / mcp_config.json / skill / logo）
└── scripts/                  # 构建与插件安装脚本
```

## 快速构建

需要 Go 1.26+ 与 Node.js 20+：

```powershell
.\scripts\build.ps1
```

构建完成后会生成：
- `internal/webui/dist/index.html`（单文件自包含前端）
- `bin/agent-trace-viewer.exe`（独立可执行文件）
- `plugin/bin/agent-trace-viewer.exe`（插件内置后端）

## 使用方式

### 1. 作为独立 Web 应用运行

```powershell
.\bin\agent-trace-viewer.exe serve --open
```

常用参数：
- `--addr 127.0.0.1:18765`：监听地址
- `--data-dir <path>`：`agent-graph.db` 存放目录（默认 `%APPDATA%\AgentTraceViewer`）
- `--host-source <SOURCE>`：限定默认只同步并展示指定宿主 Agent（如 `ANTIGRAVITY`、`DEEPSEEK_DSH`、`CODEX`），界面右上角提供「同步全部 Agent」开关
- `--html <path>`：热加载外部 HTML 文件（也支持环境变量 `AGENT_TRACE_VIEWER_HTML`）
- `--open`：启动后自动打开浏览器

### 2. 作为 Antigravity 插件（MCP App）安装

```powershell
.\scripts\install-antigravity-plugin.ps1
```

脚本会将 `plugin/` 复制到 `%USERPROFILE%\.gemini\config\plugins\agent-trace-viewer\`。安装后可：
- 在侧边栏 `+` 菜单或左侧导航栏打开 **Agent Trace**
- 在对话中直接让 Agent 调用 `open_trace_viewer` 或 `list_agent_sessions`

### 3. 作为 DeepSeek DSH 原生侧边栏插件安装

本机已构建过二进制后，直接将 `dsh-plugin/` 挂载到 DSH profile（默认仅同步展示 DSH 会话，数据隔离存放在 `~/.dsh/storages/agent-trace-viewer/`，端口自动分配，完全不影响 Antigravity）：

```powershell
# Web profile（CLI 管理）
dsh plugin --profile web add link:E:/Projects/AI可视化工具/AgentTraceViewer/dsh-plugin
```

> **DSH Desktop 客户端**：`desktop` profile 由 DSH Electron 应用独占管理，CLI 会拒绝直接修改。请在 DSH 桌面端的「插件」页面中添加本地路径 `link:E:/Projects/AI可视化工具/AgentTraceViewer/dsh-plugin`（或直接添加 `E:/Projects/AI可视化工具/AgentTraceViewer/dsh-plugin`）。

安装后重启 DSH，点击左侧栏的 **Agent 图谱** 即可打开完整 4 视图画布。

## 开发调试前端

```powershell
# 终端 1：启动后端
.\bin\agent-trace-viewer.exe serve --addr 127.0.0.1:18765

# 终端 2：启动 Vite dev server（自动代理 /api）
cd web
npm run dev
```

或在 Antigravity 中调试 MCP App UI 时，通过环境变量 `AGENT_TRACE_VIEWER_HTML` 指向 `internal/webui/dist/index.html`，重新打开视图即可热更新前端无需重编译 Go 二进制。
