Agent Trace Viewer 在侧边栏新增执行轨迹画面，可视化本机 Claude Code、Codex、DeepSeek DSH 与 Antigravity 的会话日志，提供图谱、时间线、统计、对话流与文件改动五个视图。

## 工作方式

插件服务端在守护进程机器上启动本地 `agent-trace-viewer` Go 二进制，仅绑定 `127.0.0.1` 的随机空闲端口。在 Web 与桌面客户端中，界面通过内嵌框架展示并跟随宿主主题；在移动端，界面通过 RPC 展示会话摘要列表。

## 配置说明

本插件包不内嵌二进制文件，也不会在激活或状态检查时自动联网下载。若本机未找到二进制，插件画面会列出目标文件名、GitHub Releases 来源地址（`https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download/v0.2.3/`）以及保存位置 `$PASEO_HOME/data/agent-trace-viewer/bin/v0.2.3/`（默认 `~/.paseo/data/agent-trace-viewer/bin/v0.2.3/`）。只有具备 `daemon.manage` 权限的用户显式点击「Download & Start」后才会开始下载，并在写入前对照 `SHA256SUMS.txt` 校验；点击拒绝不会下载任何文件。

也可在守护进程环境中设置 `AGENT_TRACE_VIEWER_BIN` 指向已编译的二进制，或设置 `AGENT_TRACE_VIEWER_RELEASE_BASE` 指定镜像前缀。预构建支持 Windows x64、macOS arm64、macOS x64、Linux x64 与 Linux arm64。需要 Paseo 0.11.0 或更高版本。

## 能力、数据访问与限制

插件以只读方式读取本地会话日志目录：`~/.claude/projects`、`~/.codex`、`~/.dsh` 与 `~/.gemini/antigravity`。索引数据写入本地 SQLite 文件 `$PASEO_HOME/data/agent-trace-viewer/data/agent-graph.db` 并自动清理过期会话；入库前默认对常见 API Key、Token、私钥与密码脱敏。

所有日志采集与页面渲染均在本地完成，不上传任何遥测数据，除用户确认的 Release 二进制下载外不访问外部网络。状态与会话查询 RPC 需要 `workspace.read` 权限，下载与重启 RPC 需要 `daemon.manage` 权限。完整交互画布依赖访问 `127.0.0.1`，仅在 Web 与桌面端提供，移动端显示会话列表。
