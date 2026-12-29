export type Lang = 'zh' | 'en';

export interface Messages {
  title: string;
  description: string;
  searchPlaceholder: string;
  filterAll: string;
  filterAntigravity: string;
  filterDeepSeekDSH: string;
  filterCodex: string;
  refresh: string;
  toggleSidebar: string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
  fitGraph: string;
  focusRoot: string;
  expandAll: string;
  collapseBranches: string;
  orderNewestFirst: string;
  orderOldestFirst: string;
  fullscreen: string;
  exitFullscreen: string;

  statusRunning: string;
  statusEnded: string;
  statusSuccess: string;
  statusFailed: string;

  badgeSubagent: string;
  closeDetail: string;

  emptyTitle: string;
  emptyDescription: string;
  emptyAction: string;

  totalSessions: (n: number) => string;
  runningBadge: (n: number) => string;
  runningWithSub: (n: number, sub: number) => string;
  idleBadge: string;
  treeStats: (turns: number, steps: number, shown: number, total: number) => string;
  canvasHint: string;

  detailTitle: string;
  fieldKind: string;
  fieldSource: string;
  fieldStatus: string;
  fieldTool: string;
  fieldDuration: string;
  fieldExitCode: string;
  fieldTokens: string;
  fieldCwd: string;
  fieldPath: string;
  fieldCommand: string;
  fieldOutput: string;
  copyCommand: string;
  copyPath: string;
  copyOutput: string;
  copied: string;
  noOutputPreview: string;
  openInSidePane: string;

  deleteSession: string;
  selectSync: string;
  syncModalTitle: string;
  syncSearchHint: string;
  syncSelectAll: string;
  syncClearAll: string;
  syncManualOnly: string;
  syncApply: (n: number) => string;
  syncCancel: string;
  syncSelected: (sel: number, total: number) => string;
  syncLoading: string;
  syncEmpty: string;

  modeMcp: string;
  modeHttp: string;
  toggleTheme: string;
  themeAuto: string;
  themeDark: string;
  themeLight: string;
  kindSession: string;
  kindTurn: string;
  kindTool: string;
  kindStepMore: string;
  kindServerOp: string;
  tokenBreakdown: (inp: string, out: string, cache: string) => string;
  syncAllLabel: string;
  syncAllTipOn: string;
  syncAllTipOff: string;
  hostOnlyBadge: (name: string) => string;
  viewGraph: string;
  viewTimeline: string;
  viewStats: string;
  viewConversation: string;
  viewFiles: string;
  exportMenu: string;
  exportMarkdown: string;
  exportHTML: string;
  filesSearchPlaceholder: string;
  filesWritesOnly: string;
  filesWritesAndReads: string;
  filesEmpty: string;
  filesCount: (n: number) => string;
  revealSecret: string;
  hideSecret: string;
  statsModelLabel: string;
  statsCustomRates: string;
  selectSession: string;
  noSessions: string;
  graphSearchPlaceholder: string;
  filterFailedOnly: string;
  filterCatCmd: string;
  filterCatWrite: string;
  filterCatRead: string;
  filterCatSubagent: string;
  clearFilters: string;
  matchCount: (matched: number, total: number) => string;
  timelineEmpty: string;
  timelineFilterAll: string;
  timelineSlowestFirst: string;
  timelineSpan: (dur: string) => string;
  statsTotalDuration: string;
  statsTotalTokens: string;
  statsCacheHit: string;
  statsEstCost: string;
  statsFailRate: string;
  statsTurnTokens: string;
  statsToolBreakdown: string;
  statsSlowestSteps: string;
  statsCostHint: string;
  statsStepsCount: (steps: number, failed: number) => string;
  convEmpty: string;
  convNoSteps: string;
  convUserPrompt: string;
  convStepsSummary: (n: number) => string;
  convSearchPlaceholder: string;
  convShowInternal: string;
  convHideInternal: string;
  convInternalGroup: (n: number) => string;
  convAgentReply: string;
  convFailedBanner: (count: number, detail: string) => string;
  convViewDetail: string;
  convTimeGapMin: (m: number) => string;
  convTimeGapHour: (h: number, m: number) => string;
  convRailTitle: string;
  minimapLabel: string;
  followLive: string;
  followLiveOn: string;
  runningElapsed: (dur: string) => string;
  turnStepRunning: (n: number) => string;
  catCommand: string;
  catFileRead: string;
  catFileWrite: string;
  catSearch: string;
  catBrowser: string;
  catSubagent: string;
  catTask: string;
  catMCP: string;
  catOther: string;
}

export const zhMessages: Messages = {
  title: 'Agent 图谱',
  description: '本机 Antigravity、DeepSeek DSH 与 Codex 会话的多层级执行树（根会话 → 轮次 → 工具步骤 → 子代理）。',
  searchPlaceholder: '搜索对话标题、目录或会话 ID…',
  filterAll: '全部',
  filterAntigravity: 'Antigravity',
  filterDeepSeekDSH: 'DeepSeek DSH',
  filterCodex: 'Codex',
  refresh: '立即同步',
  toggleSidebar: '折叠/展开会话列表',
  zoomIn: '放大画布',
  zoomOut: '缩小画布',
  zoomReset: '重置 100%',
  fitGraph: '自适应全图',
  focusRoot: '定位根会话',
  expandAll: '展开全部',
  collapseBranches: '智能折叠',
  orderNewestFirst: '⇅ 最新在前',
  orderOldestFirst: '⇅ 时间正序',
  fullscreen: '画布全屏',
  exitFullscreen: '退出全屏',

  statusRunning: '运行中',
  statusEnded: '已完结',
  statusSuccess: '成功',
  statusFailed: '失败',

  badgeSubagent: '子代理',
  closeDetail: '关闭节点详情',

  emptyTitle: '暂未发现匹配的 Agent 会话',
  emptyDescription: '在 Antigravity、DSH 或 Codex 中发起对话后，会话执行树将自动同步并在此处实时绘制。',
  emptyAction: '立即扫描同步',

  totalSessions: (n) => `共 ${n} 个会话`,
  runningBadge: (n) => `${n} 个运行中`,
  runningWithSub: (n, sub) => `${n} 个运行中（${sub} 子代理）`,
  idleBadge: '0 个运行中',
  treeStats: (turns, steps, shown, total) => `${turns} 轮对话 · ${steps} 个工具步骤 · 可见 ${shown}/${total} 节点`,
  canvasHint: '滚轮上下滚动时间线 · Ctrl+滚轮缩放 · 左键拖拽平移 · 单击卡片查看详情 · 点击 +N 展开分支',

  detailTitle: '节点详情',
  fieldKind: '节点层级',
  fieldSource: '数据来源',
  fieldStatus: '执行状态',
  fieldTool: '底层工具',
  fieldDuration: '执行耗时',
  fieldExitCode: '退出状态码',
  fieldTokens: 'Token 用量',
  fieldCwd: '工作目录',
  fieldPath: '目标路径',
  fieldCommand: '执行命令 / 原始参数',
  fieldOutput: '输出预览 / 轮次摘要',
  copyCommand: '复制命令',
  copyPath: '复制路径',
  copyOutput: '复制输出',
  copied: '已复制',
  noOutputPreview: '该节点未记录额外输出文本。',
  openInSidePane: '在侧边栏打开',

  deleteSession: '从图谱移除该会话（不删除本地源文件）',
  selectSync: '选择同步对话',
  syncModalTitle: '选择要同步展示的对话',
  syncSearchHint: '搜索对话标题、目录或 ID…',
  syncSelectAll: '全选当前',
  syncClearAll: '清空当前',
  syncManualOnly: '仅同步已选对话',
  syncApply: (n) => `确认同步 (${n})`,
  syncCancel: '取消',
  syncSelected: (sel, total) => `已选 ${sel} / ${total} 个对话`,
  syncLoading: '正在扫描本机 Antigravity / DSH / Codex 对话…',
  syncEmpty: '没有匹配的本地对话记录。',

  modeMcp: 'MCP App',
  modeHttp: 'Web',
  toggleTheme: '切换主题',
  themeAuto: '主题：跟随软件/系统（点击切换为深色）',
  themeDark: '主题：深色（点击切换为浅色）',
  themeLight: '主题：浅色（点击切换为跟随软件/系统）',
  kindSession: '会话',
  kindTurn: '轮次',
  kindTool: '工具步骤',
  kindStepMore: '折叠摘要',
  kindServerOp: '服务端操作',
  tokenBreakdown: (inp, out, cache) => `入 ${inp} / 出 ${out} / 缓存 ${cache}`,
  syncAllLabel: '同步全部 Agent',
  syncAllTipOn: '已开启：同步并展示本机全部 Agent 工具的对话',
  syncAllTipOff: '已关闭：仅同步并展示当前宿主工具的对话图谱',
  hostOnlyBadge: (name) => `仅 ${name}`,
  viewGraph: '图谱',
  viewTimeline: '时间线',
  viewStats: '统计',
  viewConversation: '对话流',
  viewFiles: '文件',
  exportMenu: '导出',
  exportMarkdown: '导出 Markdown',
  exportHTML: '导出 HTML 快照',
  filesSearchPlaceholder: '搜索文件路径…',
  filesWritesOnly: '仅写入/修改',
  filesWritesAndReads: '含读取记录',
  filesEmpty: '当前会话暂无匹配的文件记录。',
  filesCount: (n) => `${n} 个文件`,
  revealSecret: '显示原文',
  hideSecret: '遮罩隐藏',
  statsModelLabel: '计费模型',
  statsCustomRates: '自定义 ($/1M)',
  selectSession: '选择会话',
  noSessions: '暂无匹配会话',
  graphSearchPlaceholder: '高亮节点…',
  filterFailedOnly: '仅失败',
  filterCatCmd: '命令',
  filterCatWrite: '写文件',
  filterCatRead: '读/搜',
  filterCatSubagent: '子代理',
  clearFilters: '清除',
  matchCount: (matched, total) => `${matched}/${total}`,
  timelineEmpty: '当前会话暂无可展示的时间线步骤。',
  timelineFilterAll: '全部步骤',
  timelineSlowestFirst: '最慢优先',
  timelineSpan: (dur) => `总跨度 ${dur}`,
  statsTotalDuration: '总耗时',
  statsTotalTokens: 'Token 总量',
  statsCacheHit: '缓存命中率',
  statsEstCost: '估算费用',
  statsFailRate: '步骤失败率',
  statsTurnTokens: '各轮次 Token 分布',
  statsToolBreakdown: '工具类别占比',
  statsSlowestSteps: '最慢步骤 Top 10',
  statsCostHint: '按混合估算费率计算（输入 $1.5 / 输出 $6 / 缓存 $0.15 每百万 Token），仅供参考',
  statsStepsCount: (steps, failed) => `${steps} 步 · ${failed} 失败`,
  convEmpty: '当前会话暂无对话轮次。',
  convNoSteps: '无工具调用（直接回复）',
  convUserPrompt: '用户提问',
  convStepsSummary: (n) => `${n} 个工具步骤`,
  convSearchPlaceholder: '搜索提问、回复或步骤…',
  convShowInternal: '显示内部流程',
  convHideInternal: '折叠内部流程',
  convInternalGroup: (n) => `内部流程 ×${n}`,
  convAgentReply: 'Agent 回复',
  convFailedBanner: (count, detail) => `${count} 个步骤失败：${detail}`,
  convViewDetail: '查看详情',
  convTimeGapMin: (m) => `${m} 分钟后`,
  convTimeGapHour: (h, m) => (m > 0 ? `${h} 小时 ${m} 分钟后` : `${h} 小时后`),
  convRailTitle: '轮次导航',
  minimapLabel: '缩略图',
  followLive: '跟随运行',
  followLiveOn: '已开启镜头跟随（拖拽画布自动暂停）',
  runningElapsed: (dur) => `运行中 ${dur}`,
  turnStepRunning: (n) => `第 ${n} 步 · 运行中`,
  catCommand: '终端命令',
  catFileRead: '读取文件',
  catFileWrite: '写入文件',
  catSearch: '代码搜索',
  catBrowser: '浏览器',
  catSubagent: '子代理',
  catTask: '任务管理',
  catMCP: 'MCP 工具',
  catOther: '其他',
};

export const enMessages: Messages = {
  title: 'Agent Graph',
  description: 'Multi-level execution tree for local Antigravity, DeepSeek DSH, and Codex sessions (Session → Turn → Tool → Subagent).',
  searchPlaceholder: 'Search conversation title, directory or ID…',
  filterAll: 'All',
  filterAntigravity: 'Antigravity',
  filterDeepSeekDSH: 'DeepSeek DSH',
  filterCodex: 'Codex',
  refresh: 'Sync now',
  toggleSidebar: 'Toggle session list',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomReset: 'Reset 100%',
  fitGraph: 'Fit graph',
  focusRoot: 'Focus root',
  expandAll: 'Expand all',
  collapseBranches: 'Smart fold',
  orderNewestFirst: '⇅ Newest first',
  orderOldestFirst: '⇅ Chronological',
  fullscreen: 'Fullscreen canvas',
  exitFullscreen: 'Exit fullscreen',

  statusRunning: 'Running',
  statusEnded: 'Ended',
  statusSuccess: 'Success',
  statusFailed: 'Failed',

  badgeSubagent: 'Subagent',
  closeDetail: 'Close details',

  emptyTitle: 'No matching Agent sessions yet',
  emptyDescription: 'Start a conversation in Antigravity, DSH, or Codex to visualize its live multi-level execution tree here.',
  emptyAction: 'Scan now',

  totalSessions: (n) => `${n} sessions`,
  runningBadge: (n) => `${n} active`,
  runningWithSub: (n, sub) => `${n} active (${sub} sub)`,
  idleBadge: '0 active',
  treeStats: (turns, steps, shown, total) => `${turns} turns · ${steps} tool steps · ${shown}/${total} nodes shown`,
  canvasHint: 'Scroll timeline · Ctrl+Scroll to zoom · Drag to pan · Click card for details · Click +N to expand',

  detailTitle: 'Node Details',
  fieldKind: 'Node Level',
  fieldSource: 'Source',
  fieldStatus: 'Status',
  fieldTool: 'Tool',
  fieldDuration: 'Duration',
  fieldExitCode: 'Exit Code',
  fieldTokens: 'Token Usage',
  fieldCwd: 'Working Directory',
  fieldPath: 'Target Path',
  fieldCommand: 'Command / Arguments',
  fieldOutput: 'Output Preview / Summary',
  copyCommand: 'Copy command',
  copyPath: 'Copy path',
  copyOutput: 'Copy output',
  copied: 'Copied',
  noOutputPreview: 'No output preview recorded for this node.',
  openInSidePane: 'Open in Side Pane',

  deleteSession: 'Remove from graph (keeps local source files)',
  selectSync: 'Select conversations',
  syncModalTitle: 'Select conversations to sync',
  syncSearchHint: 'Search title, directory, or ID…',
  syncSelectAll: 'Select visible',
  syncClearAll: 'Clear visible',
  syncManualOnly: 'Sync selected only',
  syncApply: (n) => `Apply sync (${n})`,
  syncCancel: 'Cancel',
  syncSelected: (sel, total) => `${sel} / ${total} selected`,
  syncLoading: 'Scanning Antigravity / DSH / Codex conversations…',
  syncEmpty: 'No matching local conversations found.',

  modeMcp: 'MCP App',
  modeHttp: 'Web',
  toggleTheme: 'Toggle theme',
  themeAuto: 'Theme: Follow host/system (click for Dark)',
  themeDark: 'Theme: Dark (click for Light)',
  themeLight: 'Theme: Light (click for Follow host/system)',
  kindSession: 'Session',
  kindTurn: 'Turn',
  kindTool: 'Tool Step',
  kindStepMore: 'Collapsed Group',
  kindServerOp: 'Server Op',
  tokenBreakdown: (inp, out, cache) => `in ${inp} / out ${out} / cache ${cache}`,
  syncAllLabel: 'Sync all agents',
  syncAllTipOn: 'Enabled: syncing & showing conversations from all local agents',
  syncAllTipOff: 'Disabled: syncing & showing only the current host agent',
  hostOnlyBadge: (name) => `${name} only`,
  viewGraph: 'Graph',
  viewTimeline: 'Timeline',
  viewStats: 'Stats',
  viewConversation: 'Chat',
  viewFiles: 'Files',
  exportMenu: 'Export',
  exportMarkdown: 'Export Markdown',
  exportHTML: 'Export HTML Snapshot',
  filesSearchPlaceholder: 'Filter file paths…',
  filesWritesOnly: 'Writes only',
  filesWritesAndReads: 'Include reads',
  filesEmpty: 'No matching file operations in this session.',
  filesCount: (n) => `${n} files`,
  revealSecret: 'Reveal',
  hideSecret: 'Mask',
  statsModelLabel: 'Pricing',
  statsCustomRates: 'Custom ($/1M)',
  selectSession: 'Select session',
  noSessions: 'No matching sessions',
  graphSearchPlaceholder: 'Highlight nodes…',
  filterFailedOnly: 'Failed',
  filterCatCmd: 'Cmd',
  filterCatWrite: 'Write',
  filterCatRead: 'Read',
  filterCatSubagent: 'Subagent',
  clearFilters: 'Clear',
  matchCount: (matched, total) => `${matched}/${total}`,
  timelineEmpty: 'No timeline steps available for this session.',
  timelineFilterAll: 'All steps',
  timelineSlowestFirst: 'Slowest first',
  timelineSpan: (dur) => `Span ${dur}`,
  statsTotalDuration: 'Total Duration',
  statsTotalTokens: 'Total Tokens',
  statsCacheHit: 'Cache Hit Rate',
  statsEstCost: 'Est. Cost',
  statsFailRate: 'Step Failure Rate',
  statsTurnTokens: 'Tokens per Turn',
  statsToolBreakdown: 'Tool Breakdown',
  statsSlowestSteps: 'Top 10 Slowest Steps',
  statsCostHint: 'Estimated with blended rates ($1.5 in / $6 out / $0.15 cache per 1M tokens)',
  statsStepsCount: (steps, failed) => `${steps} steps · ${failed} failed`,
  convEmpty: 'No conversation turns in this session.',
  convNoSteps: 'No tool calls (direct reply)',
  convUserPrompt: 'User Prompt',
  convStepsSummary: (n) => `${n} tool steps`,
  convSearchPlaceholder: 'Search prompts, replies or steps…',
  convShowInternal: 'Show internal',
  convHideInternal: 'Hide internal',
  convInternalGroup: (n) => `Internal workflow ×${n}`,
  convAgentReply: 'Agent Reply',
  convFailedBanner: (count, detail) => `${count} failed: ${detail}`,
  convViewDetail: 'Details',
  convTimeGapMin: (m) => `${m}m later`,
  convTimeGapHour: (h, m) => (m > 0 ? `${h}h ${m}m later` : `${h}h later`),
  convRailTitle: 'Turns',
  minimapLabel: 'Minimap',
  followLive: 'Follow live',
  followLiveOn: 'Auto-follow active (drag canvas to pause)',
  runningElapsed: (dur) => `Running ${dur}`,
  turnStepRunning: (n) => `Step ${n} · Running`,
  catCommand: 'Command',
  catFileRead: 'File Read',
  catFileWrite: 'File Write',
  catSearch: 'Search',
  catBrowser: 'Browser',
  catSubagent: 'Subagent',
  catTask: 'Task',
  catMCP: 'MCP',
  catOther: 'Other',
};

export function getMessages(lang: Lang): Messages {
  return lang === 'zh' ? zhMessages : enMessages;
}

export function statusLabel(status: string, m: Messages): string {
  switch (status) {
    case 'RUNNING':
      return m.statusRunning;
    case 'ENDED':
      return m.statusEnded;
    case 'SUCCESS':
      return m.statusSuccess;
    case 'FAILED':
    case 'FAILURE':
    case 'ERROR':
    case 'TIMEOUT':
      return m.statusFailed;
    default:
      return status || m.statusEnded;
  }
}

export function kindLabel(kind: string, m: Messages): string {
  switch (kind) {
    case 'SESSION':
      return m.kindSession;
    case 'TURN':
      return m.kindTurn;
    case 'TOOL':
      return m.kindTool;
    case 'STEP_MORE':
      return m.kindStepMore;
    case 'SERVER_OP':
      return m.kindServerOp;
    default:
      return kind;
  }
}
