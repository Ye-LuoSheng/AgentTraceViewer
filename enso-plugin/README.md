# Agent Trace Viewer (EnsoCode Plugin)

在 EnsoCode 侧栏可视化本地 AI Agent（**Antigravity**、**DeepSeek DSH**、**Codex**、**Claude Code**）的执行轨迹。

- **五视图**：图谱（实时动效 + 缩放分级 + 小地图）、时间线、统计、对话流、文件改动（Diff 汇总）。
- **MCP 自查工具**：内置 `list_agent_sessions`、`get_failed_steps`、`get_slowest_steps`、`get_modified_files` 工具与对应 Skill。
- **沙箱安全**：`view.html` 运行在 EnsoCode `sandbox="allow-scripts"` 侧栏中，通过 `window.enso.call` 与本地 `127.0.0.1` 随机端口的 Go 服务通信，不引入外部脚本资源。

## 首次启动说明

插件不在安装包内嵌二进制文件，也不在激活时静默联网下载。首次打开侧栏面板点击 **「下载并启动」** 后，才会从对应 GitHub Release（`v0.2.2`）拉取当前平台二进制并对照 `SHA256SUMS.txt` 校验，存入插件私有目录（卸载插件时一并删除）。

支持平台：Windows `x64`、macOS `arm64`/`x64`、Linux `x64`/`arm64`。

### 环境变量

- `AGENT_TRACE_VIEWER_BIN`：指定本地预编译的 `agent-trace-viewer` 路径（跳过下载）。
- `AGENT_TRACE_VIEWER_RELEASE_BASE`：自定义 Release 下载镜像前缀。

## 权限说明

- `ui.view`：注册全局侧栏面板「Agent Trace」。
- `ui.openExternal`：点击顶栏外链按钮时在系统浏览器打开完整页面。
- `mcp.server`：按会话拉起本地 `mcp.mjs`（仅在已下载二进制或配置了 `AGENT_TRACE_VIEWER_BIN` 时可用）。

## 隐私

只读读取本地 Agent 日志，所有索引数据存储在插件私有数据目录下（默认脱敏常见 API Key / Token / 密码，自动清理超期会话）。后端仅绑定 `127.0.0.1` 回环地址，不上传任何数据。

## License

MIT
