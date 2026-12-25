<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.svg" />
  <img alt="Agent Trace Viewer" src="./docs/assets/hero-dark.svg" width="100%" />
</picture>

<br />

**纯本地、零遥测的 AI Agent 执行轨迹可视化工具与 MCP App 插件**

将 Antigravity、DeepSeek DSH 与 Codex 的本地会话日志实时还原为交互式执行树、瀑布时间线、Token 统计看板与对话流。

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
  <a href="#-特性">特性</a> ·
  <a href="#-演示">演示</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-安装">安装</a> ·
  <a href="#-架构">架构</a> ·
  <a href="#-常见问题">常见问题</a> ·
  <a href="./README.en.md"><strong>English</strong></a>
</p>

</div>

---

## ✨ 特性

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>🌳 交互式执行图谱</strong><br />
      屏幕空间整数坐标渲染与半像素对齐正交连线，彻底告别模糊缩放；支持 <code>≥90% / 60–90% / &lt;60%</code> 三档语义 LOD、右下角小地图与节点搜索高亮。
    </td>
    <td width="50%" valign="top">
      <strong>⚡ 实时数据流动效</strong><br />
      运行中的轮次与步骤自动切换流动虚线、按工具类型着色的光点数据包、呼吸边框、扫光效果与前端逐秒计时，支持「跟随镜头」与自适应 1s 同步。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>📊 四视图一体化</strong><br />
      同一份数据自由切换 <strong>图谱（Graph）</strong>、<strong>时间线（Timeline）</strong>、<strong>统计（Stats）</strong> 与 <strong>对话流（Chat）</strong>，覆盖结构排查、性能分析与复盘。
    </td>
    <td width="50%" valign="top">
      <strong>⏱️ 瀑布时间线</strong><br />
      类 DevTools Network 瀑布图，横轴直观看清每一步耗时、并行子代理窗口与失败节点（如 <code>exit 1</code>），运行中步骤条实时延长。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>💬 增强对话流与轮次导航</strong><br />
      按「用户提问 → 工具步骤 → Agent 回复」还原完整对话，自动合并重复步骤、折叠内部流程工具，并在右侧配备按 Token/耗时缩放的轮次导航条。
    </td>
    <td width="50%" valign="top">
      <strong>🌗 三态主题跟随</strong><br />
      内置 <code>跟随宿主/系统</code>、<code>深色</code> 与 <code>浅色</code> 三档主题切换，实时响应系统 <code>prefers-color-scheme</code> 及 Antigravity / DSH 宿主主题变化。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>🎯 宿主隔离与同步开关</strong><br />
      通过 <code>--host-source</code> 默认只展示当前宿主 Agent 会话；右上角一键开启「同步全部 Agent」，随时跨工具汇总查看所有本地对话。
    </td>
    <td width="50%" valign="top">
      <strong>📦 单二进制零依赖部署</strong><br />
      React 19 单文件 UI 通过 <code>go:embed</code> 打入单个 Go 可执行文件，使用纯 Go SQLite（<code>modernc.org/sqlite</code>），开箱即用、跨平台运行。
    </td>
  </tr>
</table>

---

## 🎬 演示

### 实时执行图谱与数据流动效

> 以下为脱敏示例数据生成的动态演示图，展示实时连线流动、光点数据包、完成闪光、实时步骤详情与右下角小地图。

<p align="center">
  <img src="./docs/assets/live-demo.svg" alt="Agent Trace Viewer live graph demo" width="100%" />
</p>

### 四大核心视图

<p align="center">
  <img src="./docs/assets/views.svg" alt="Agent Trace Viewer four views: Graph, Timeline, Stats, Chat" width="100%" />
</p>

---

## 🧩 支持的客户端

| 客户端 | 本地日志路径 | 采集与解析 | 原生侧边栏 4 视图画布 | MCP 工具 | 默认隔离行为 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Antigravity** | `~/.gemini/antigravity` | ✅ | ✅ MCP App | ✅ stdio | 仅展示 Antigravity（可切全部） |
| **DeepSeek DSH** | `~/.dsh` | ✅ | ✅ Cordis 插件 | — | 仅展示 DSH（可切全部） |
| **Codex 桌面端** | `~/.codex` | ✅ | ❌ 不支持宿主侧边栏 UI | ✅ stdio | 可在 Web / 其他宿主中汇总查看 |

---

## 🚀 快速开始

### 前置要求

- **Go** `1.26+`
- **Node.js** `20+`（含 `npm`）

### 克隆并构建

```bash
git clone https://github.com/Ye-LuoSheng/AgentTraceViewer.git
cd AgentTraceViewer
```

**Windows（PowerShell）：**

```powershell
.\scripts\build.ps1
.\bin\agent-trace-viewer.exe serve --open
```

**macOS / Linux：**

```bash
# 1. 构建单文件前端
cd web && npm ci && npm run build && cd ..

# 2. 编译 Go 二进制
go build -trimpath -o ./bin/agent-trace-viewer ./cmd/agent-trace-viewer

# 3. 启动本地 Web 服务并打开浏览器
./bin/agent-trace-viewer serve --open
```

> 仓库已配置 [GitHub Actions Release 工作流](./.github/workflows/release.yml)：推送 `v*` 标签后会自动交叉编译 Windows / macOS（arm64 & amd64）/ Linux 四端单文件二进制并发布到 GitHub Releases。

---

## 📦 安装

<details>
<summary><strong>1. Antigravity 原生插件（MCP App）</strong></summary>

<br />

先完成构建，然后运行安装脚本将 `plugin/` 复制到 `%USERPROFILE%\.gemini\config\plugins\agent-trace-viewer\`：

```powershell
.\scripts\install-antigravity-plugin.ps1
```

安装完成后：
- 通过侧边栏 `+` 菜单或左侧导航栏直接打开 **Agent Trace** 原生 4 视图画布。
- 在对话中可直接让 Agent 调用 `open_trace_viewer` 或 `list_agent_sessions`。
- 内部通过 `plugin/bin/launcher.mjs` 启动内置 Go 二进制，避免 `${PLUGIN_ROOT}` 路径展开兼容问题。

</details>

<details>
<summary><strong>2. DeepSeek DSH 原生侧边栏插件</strong></summary>

<br />

在仓库根目录执行（默认仅同步 DSH 会话，数据存放在 `~/.dsh/storages/agent-trace-viewer/`，端口自动分配，不影响 Antigravity）：

```bash
# Web profile（CLI 管理）
dsh plugin --profile web add link:./dsh-plugin
```

> **DSH Desktop 客户端说明**：`desktop` profile 由 DSH Electron 应用独占管理，CLI 会拒绝直接修改。请在 DSH 桌面端的「插件」页面中添加本地路径 `link:<你的仓库目录>/dsh-plugin`。

安装并重启 DSH 后，点击左侧栏的 **Agent 图谱** 即可打开完整 4 视图画布。

</details>

<details>
<summary><strong>3. Codex（MCP stdio 工具 + 日志采集）</strong></summary>

<br />

Codex 会话数据会自动被本工具采集，可在 Web 版或 Antigravity / DSH 中查看。若希望在 Codex 内直接通过 MCP 查询会话列表，可在 Codex 的 `config.toml` 中添加：

```toml
[mcp_servers.agent_trace_viewer]
command = "/path/to/agent-trace-viewer"
args = ["mcp", "--host-source", "CODEX"]
```

</details>

<details>
<summary><strong>4. 独立浏览器模式（无需任何插件）</strong></summary>

<br />

```bash
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765 --open
```

访问 `http://127.0.0.1:18765` 即可使用完整 4 视图与跨 Agent 会话汇总能力。

</details>

---

## ⚙️ CLI 参数

入口命令：`agent-trace-viewer [serve|mcp|version] [flags]`

| 子命令 | 参数 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `serve` | `--addr` | `127.0.0.1:18765` | HTTP 监听地址（传 `127.0.0.1:0` 可自动分配端口） |
| `serve` | `--data-dir` | 系统配置目录 | `agent-graph.db` 存储目录 |
| `serve` | `--host-source` | 空（同步全部） | 限定默认宿主来源：`ANTIGRAVITY` / `DEEPSEEK_DSH` / `CODEX` |
| `serve` | `--html` | 内嵌单文件 | 热加载外部 `index.html`（等价环境变量 `AGENT_TRACE_VIEWER_HTML`） |
| `serve` | `--open` | `false` | 启动后自动打开默认浏览器 |
| `mcp` | `--data-dir` | 系统配置目录 | 同上 |
| `mcp` | `--host-source` | 空（同步全部） | 同上 |
| `mcp` | `--html` | 内嵌单文件 | 同上 |
| `version` | — | — | 打印版本号（支持 `--version` / `-v`） |

**默认数据目录：**
- **Windows**：`%APPDATA%\AgentTraceViewer\agent-graph.db`
- **macOS**：`~/Library/Application Support/AgentTraceViewer/agent-graph.db`
- **Linux**：`~/.config/AgentTraceViewer/agent-graph.db`

---

## ⌨️ 快捷操作

| 操作 | 作用 |
| :--- | :--- |
| `J` / `K` | 切换上一轮 / 下一轮对话 |
| `Enter` | 展开或聚焦当前选中节点详情 |
| `Esc` | 关闭右侧详情面板或取消高亮 |
| `Ctrl + 滚轮` | 以指针为中心缩放画布（三档 LOD 自动切换） |
| 左键拖拽 | 平移画布（开启「跟随」时手动拖拽会自动暂停跟随） |
| 跟随按钮 | 保持视野自动追踪当前正在执行的最新步骤 |

---

## 🏗️ 架构

<p align="center">
  <img src="./docs/assets/architecture.svg" alt="Agent Trace Viewer local-first architecture" width="100%" />
</p>

### 目录结构

```text
AgentTraceViewer/
├── cmd/agent-trace-viewer/     # 统一 CLI 入口（serve / mcp / version）
├── internal/
│   ├── agentgraph/             # 采集器（Antigravity / DSH / Codex）、SQLite 存储、语义翻译与树布局
│   ├── api/                    # 共享业务层与 REST / SSE HTTP 服务
│   ├── mcpserver/              # 纯 Go MCP JSON-RPC 2.0 stdio 服务与 MCP App 资源
│   └── webui/                  # go:embed 单文件 HTML 加载器
├── web/                        # React 19 + TypeScript + Vite Singlefile 前端
├── plugin/                     # Antigravity MCP App 插件包（manifest / launcher / skill / logo）
├── dsh-plugin/                 # DeepSeek DSH Cordis 侧边栏插件包
├── scripts/                    # Windows 构建与 Antigravity 插件安装脚本
├── docs/assets/                # README 动态 SVG 演示与架构图
└── .github/workflows/          # GitHub Actions 跨平台 Release 构建
```

---

## 🔒 数据与隐私

- **只读源日志**：采集器仅以只读方式扫描本地 Agent 日志目录，不会修改或删除任何原始会话文件。
- **纯本地存储**：归一化后的轨迹索引仅保存在本机 `agent-graph.db` 中。
- **零外部上报**：不包含任何埋点、统计分析或云端同步代码；HTTP 服务默认仅绑定回环地址 `127.0.0.1`。

---

## ❓ 常见问题

<details>
<summary><strong>为什么 Codex 桌面端不支持原生侧边栏内嵌 4 视图画布？</strong></summary>

<br />

原生侧边栏内嵌需要宿主客户端提供插件 UI 挂载点与 iframe 沙箱（如 Antigravity 的 `com.google.antigravity/ui.entrypoints` 或 DSH 的 Cordis UI 插槽）。目前 Codex 桌面端仅开放了 stdio MCP 协议与文本工具调用，因此支持日志采集和 MCP 查询，但不支持把完整交互画布直接嵌进其侧边栏；你可以在独立浏览器模式或 Antigravity / DSH 中查看 Codex 会话。

</details>

<details>
<summary><strong>更新 Antigravity 插件后需要重启软件吗？</strong></summary>

<br />

重新运行 `.\scripts\install-antigravity-plugin.ps1` 后，在 Antigravity 的 Plugins 页签重启 `agent-trace-viewer_viewer` MCP 服务即可加载新版本后端与单文件 UI。若仅调试前端，可设置环境变量 `AGENT_TRACE_VIEWER_HTML` 指向 `internal/webui/dist/index.html`，无需重启或重编译 Go 二进制。

</details>

<details>
<summary><strong>Windows 执行 <code>go build</code> 提示 <code>GOTMPDIR</code> 目录不存在怎么办？</strong></summary>

<br />

部分 Windows 环境配置的自定义 `GOTMPDIR` 路径可能已失效，在当前 PowerShell 会话中临时指定即可：

```powershell
$env:GOTMPDIR = $env:TEMP
.\scripts\build.ps1
```

</details>

---

## 🗺️ Roadmap

- [ ] 更多本地 Agent 采集器适配（如 Claude Code、Cursor 等）
- [ ] 多会话对比与异常轮次快速导出（Markdown / JSON）
- [ ] 时间线视图关键字过滤与关键路径高亮
- [ ] 按模型自定义 Token 费用估算表

---

## 🛠️ 开发

```bash
# 终端 1：启动后端（默认监听 127.0.0.1:18765）
./bin/agent-trace-viewer serve --addr 127.0.0.1:18765

# 终端 2：启动 Vite 开发服务器（自动代理 /api）
cd web && npm run dev
```

调试 Antigravity MCP App 时，将环境变量 `AGENT_TRACE_VIEWER_HTML` 指向 `internal/webui/dist/index.html`，在 `web/` 执行 `npm run build` 后重新打开视图即可热更新前端。

---

<div align="center">

Made with ❤️ by <a href="https://github.com/Ye-LuoSheng">Ye-LuoSheng</a>

如果这个项目帮到了你，欢迎点一个 ⭐ Star 支持！

</div>
