export type Source =
  | ''
  | 'ANTIGRAVITY'
  | 'DEEPSEEK_DSH'
  | 'CODEX'
  | 'CLAUDE_CODE';

export type NodeKind = 'SESSION' | 'TURN' | 'TOOL' | 'STEP_MORE' | 'SERVER_OP';
export type EdgeKind = 'SPINE' | 'TURN' | 'STEP' | 'SPAWN' | 'SERVER_OP';

export const ToolCategory = {
  Other: 0,
  Command: 1,
  FileRead: 2,
  FileWrite: 3,
  Search: 4,
  Browser: 5,
  Subagent: 6,
  Task: 7,
  MCP: 8,
} as const;

export type ToolCategoryValue = (typeof ToolCategory)[keyof typeof ToolCategory];

export interface Session {
  id: string;
  source: Source;
  nativeSessionId: string;
  parentSessionId: string;
  delegationDepth: number;
  title: string;
  cwd: string;
  hostId: string;
  status: string;
  startedAtMs: number;
  endedAtMs: number;
  turnCount: number;
  stepCount: number;
  eventCount: number;
  subagentCount: number;
  runningSubagentCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  updatedAtMs: number;
}

export interface GraphNode {
  nodeId: string;
  parentNodeId: string;
  kind: NodeKind;
  sessionId: string;
  turnNumber: number;
  stepNumber: number;
  delegationDepth: number;
  title: string;
  subtitle: string;
  promptText: string;
  actionDigest: string;
  badgeLabel: string;
  plainExplanation: string;
  category: ToolCategoryValue;
  source: Source;
  status: string;
  cwd: string;
  hostId: string;
  toolName: string;
  targetPath: string;
  commandRaw: string;
  stdoutPreview: string;
  durationMs: number;
  exitCode: number | null;
  startedAtMs: number;
  endedAtMs: number;
  turnCount: number;
  stepCount: number;
  subagentCount: number;
  runningSubagentCount: number;
  hiddenStepCount: number;
  serverOpCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  hasUsage: boolean;
}

export interface PositionedNode {
  node: GraphNode;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  childCount: number;
  descendantCount: number;
  collapsed: boolean;
}

export interface BusLine {
  ownerId: string;
  targetId: string;
  kind: EdgeKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  arrow: boolean;
}

export interface GraphLayout {
  nodes: PositionedNode[];
  busLines: BusLine[];
  collapsibleIds: string[];
  totalNodes: number;
  visibleNodes: number;
  maxDepth: number;
  width: number;
  height: number;
}

export interface ListSessionsResponse {
  sessions: Session[];
  revision: number;
  syncing: boolean;
  totalCount: number;
  runningCount: number;
  runningSubagentCount: number;
  firstRunningSessionId: string;
  hostSource: Source;
  syncAllAgents: boolean;
}

export interface GetGraphRequest {
  sessionId: string;
  reverseTurns?: boolean;
  collapsed?: Record<string, boolean>;
  fullSteps?: Record<string, boolean>;
  useDefaultFold?: boolean;
  ifNoneMatch?: string;
}

export interface GetGraphResponse {
  rootSessionId: string;
  rootNodeId: string;
  reverseTurns: boolean;
  collapsed: Record<string, boolean>;
  fullSteps: Record<string, boolean>;
  totalTurns: number;
  totalSteps: number;
  totalSubagents: number;
  layout: GraphLayout;
  allNodes: GraphNode[];
  revision: number;
  notModified?: boolean;
  contentHash?: string;
}

export type ViewMode = 'graph' | 'timeline' | 'stats' | 'conversation' | 'files';
export type ThemePreference = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface GraphFilterState {
  keyword: string;
  failedOnly: boolean;
  category: ToolCategoryValue | null;
}

export interface SyncCandidate {
  id: string;
  nativeId: string;
  source: Source;
  title: string;
  cwd: string;
  updatedAtMs: number;
  synced: boolean;
}

export interface DiscoverResponse {
  candidates: SyncCandidate[];
  manualOnly: boolean;
}

export interface StatusResponse {
  revision: number;
  syncing: boolean;
  runningCount?: number;
  dbPath: string;
  dbSizeBytes?: number;
  hostSource: Source;
  syncAllAgents: boolean;
}

export function isNodeFailed(node: GraphNode): boolean {
  if (node.exitCode !== null && node.exitCode !== undefined && node.exitCode !== 0) {
    return true;
  }
  switch (node.status) {
    case 'FAILED':
    case 'FAILURE':
    case 'ERROR':
    case 'TIMEOUT':
    case 'CANCELED':
    case 'CANCELLED':
      return true;
    default:
      return false;
  }
}

export function sourceAccent(src: Source): string {
  switch (src) {
    case 'ANTIGRAVITY':
      return '#14b8a6';
    case 'DEEPSEEK_DSH':
      return '#4f6ef7';
    case 'CODEX':
      return '#10b981';
    case 'CLAUDE_CODE':
      return '#d97706';
    default:
      return '#64748b';
  }
}

export function nodeAccent(node: GraphNode): string {
  if (isNodeFailed(node)) return '#ef4444';
  if (node.kind === 'SESSION') {
    return node.delegationDepth > 0 ? '#9b6cff' : '#14b8a6';
  }
  if (node.kind === 'TURN') return '#3b82f6';
  if (node.kind === 'SERVER_OP') return '#f97316';
  switch (node.category) {
    case ToolCategory.FileRead:
    case ToolCategory.Search:
      return '#38bdf8';
    case ToolCategory.FileWrite:
      return '#f59e0b';
    case ToolCategory.Command:
      return '#10b981';
    case ToolCategory.Browser:
      return '#06b6d4';
    case ToolCategory.Subagent:
      return '#a855f7';
    case ToolCategory.MCP:
      return '#ec4899';
    default:
      return '#6366f1';
  }
}

export function sourceLabel(src: Source): string {
  switch (src) {
    case 'ANTIGRAVITY':
      return 'Antigravity';
    case 'DEEPSEEK_DSH':
      return 'DeepSeek DSH';
    case 'CODEX':
      return 'Codex';
    case 'CLAUDE_CODE':
      return 'Claude Code';
    default:
      return 'All';
  }
}

export function formatDuration(ms: number): string {
  if (ms < 0 || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${m}m ${s}s`;
}

export function formatTokens(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

export function formatRelativeTime(ms: number, lang: 'zh' | 'en'): string {
  if (!ms || ms <= 0) return '';
  const diff = Date.now() - ms;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return lang === 'zh' ? '刚刚' : 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return lang === 'zh' ? `${min}分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return lang === 'zh' ? `${hr}小时前` : `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return lang === 'zh' ? `${day}天前` : `${day}d ago`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function compactPath(p: string): string {
  if (!p) return '';
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 2) return p;
  return `…/${parts.slice(-2).join('/')}`;
}
