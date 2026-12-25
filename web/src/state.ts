import type { Lang } from './i18n';
import type {
  GetGraphResponse,
  GraphFilterState,
  ListSessionsResponse,
  ResolvedTheme,
  Session,
  Source,
  StatusResponse,
  SyncCandidate,
  ThemePreference,
  ToolCategoryValue,
  ViewMode,
} from './types';

const THEME_PREF_KEY = 'atv-theme-pref';

function detectLang(locale?: string): Lang {
  const raw = (locale || (typeof navigator !== 'undefined' ? navigator.language : 'zh')).toLowerCase();
  return raw.startsWith('zh') ? 'zh' : 'en';
}

function detectSystemTheme(): ResolvedTheme {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

function loadThemePref(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_PREF_KEY);
    if (raw === 'auto' || raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // Ignore storage errors inside restricted iframes
  }
  return 'auto';
}

function saveThemePref(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_PREF_KEY, pref);
  } catch {
    // Ignore storage errors inside restricted iframes
  }
}

export interface AppState {
  lang: Lang;
  themePref: ThemePreference;
  hostTheme: ResolvedTheme;
  viewMode: ViewMode;

  sessions: Session[];
  totalCount: number;
  runningCount: number;
  runningSubCount: number;
  firstRunningId: string;
  syncing: boolean;
  revision: number;
  hostSource: Source;
  syncAllAgents: boolean;

  sourceFilter: Source;
  searchQuery: string;
  graphFilter: GraphFilterState;

  selectedSessionId: string;
  graphResp: GetGraphResponse | null;
  selectedNodeId: string;
  detailOpen: boolean;
  sidebarOpen: boolean;
  fullscreen: boolean;

  reverseTurns: boolean | undefined;
  collapsed: Record<string, boolean> | undefined;
  fullSteps: Record<string, boolean>;
  useDefaultFold: boolean;

  resetViewSeq: number;
  fitSeq: number;
  focusReq: { nodeId: string; nonce: number } | null;
  errorMsg: string;

  syncModalOpen: boolean;
  syncLoading: boolean;
  syncCandidates: SyncCandidate[];
  syncManualOnly: boolean;
}

export const initialAppState: AppState = {
  lang: detectLang(),
  themePref: loadThemePref(),
  hostTheme: detectSystemTheme(),
  viewMode: 'graph',

  sessions: [],
  totalCount: 0,
  runningCount: 0,
  runningSubCount: 0,
  firstRunningId: '',
  syncing: false,
  revision: 0,
  hostSource: '',
  syncAllAgents: true,

  sourceFilter: '',
  searchQuery: '',
  graphFilter: { keyword: '', failedOnly: false, category: null },

  selectedSessionId: '',
  graphResp: null,
  selectedNodeId: '',
  detailOpen: false,
  sidebarOpen: false,
  fullscreen: false,

  reverseTurns: undefined,
  collapsed: undefined,
  fullSteps: {},
  useDefaultFold: true,

  resetViewSeq: 0,
  fitSeq: 0,
  focusReq: null,
  errorMsg: '',

  syncModalOpen: false,
  syncLoading: false,
  syncCandidates: [],
  syncManualOnly: false,
};

export type AppAction =
  | { type: 'SET_LANG'; lang: Lang }
  | { type: 'TOGGLE_LANG' }
  | { type: 'SET_HOST_THEME'; theme: ResolvedTheme }
  | { type: 'SET_THEME_PREF'; pref: ThemePreference }
  | { type: 'CYCLE_THEME_PREF' }
  | { type: 'SET_VIEW_MODE'; viewMode: ViewMode }
  | { type: 'SET_SIDEBAR_OPEN'; open: boolean }
  | { type: 'TOGGLE_SIDEBAR' }
  | { type: 'TOGGLE_FULLSCREEN' }
  | { type: 'SET_SOURCE_FILTER'; source: Source }
  | { type: 'SET_SEARCH_QUERY'; query: string }
  | { type: 'SET_GRAPH_FILTER'; patch: Partial<GraphFilterState> }
  | { type: 'CLEAR_GRAPH_FILTER' }
  | { type: 'SET_GRAPH_CATEGORY'; category: ToolCategoryValue | null }
  | { type: 'SET_SYNCING'; syncing: boolean }
  | { type: 'SET_REVISION'; revision: number; syncing?: boolean }
  | { type: 'SET_ERROR'; message: string }
  | { type: 'APPLY_SESSIONS'; payload: ListSessionsResponse; forceSelectFirst?: boolean }
  | { type: 'APPLY_STATUS'; status: StatusResponse }
  | { type: 'SELECT_SESSION'; sessionId: string; force?: boolean }
  | { type: 'APPLY_GRAPH'; resp: GetGraphResponse; resetViewport?: boolean }
  | { type: 'CLEAR_GRAPH' }
  | { type: 'SELECT_NODE'; nodeId: string; openDetail?: boolean; focus?: boolean }
  | { type: 'CLOSE_DETAIL' }
  | { type: 'SET_FOLD_STATE'; collapsed?: Record<string, boolean>; fullSteps?: Record<string, boolean>; useDefaultFold?: boolean; reverseTurns?: boolean }
  | { type: 'TRIGGER_FIT' }
  | { type: 'OPEN_SYNC_MODAL' }
  | { type: 'SET_SYNC_CANDIDATES'; candidates: SyncCandidate[]; manualOnly: boolean }
  | { type: 'CLOSE_SYNC_MODAL' }
  | { type: 'APPLY_TOOL_INPUT'; source?: Source; query?: string; sessionId?: string }
  | {
      type: 'APPLY_TOOL_RESULT';
      sessions?: Session[];
      selectedSessionId?: string;
      source?: Source;
      query?: string;
      revision?: number;
      syncing?: boolean;
      totalCount?: number;
      runningCount?: number;
      runningSubagentCount?: number;
      firstRunningSessionId?: string;
      hostSource?: Source;
      syncAllAgents?: boolean;
    };

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_LANG':
      return { ...state, lang: action.lang };
    case 'TOGGLE_LANG':
      return { ...state, lang: state.lang === 'zh' ? 'en' : 'zh' };
    case 'SET_HOST_THEME':
      return { ...state, hostTheme: action.theme };
    case 'SET_THEME_PREF':
      saveThemePref(action.pref);
      return { ...state, themePref: action.pref };
    case 'CYCLE_THEME_PREF': {
      const next: ThemePreference =
        state.themePref === 'auto' ? 'dark' : state.themePref === 'dark' ? 'light' : 'auto';
      saveThemePref(next);
      return { ...state, themePref: next };
    }
    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.viewMode };
    case 'SET_SIDEBAR_OPEN':
      return { ...state, sidebarOpen: action.open };
    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarOpen: !state.sidebarOpen };
    case 'TOGGLE_FULLSCREEN':
      return { ...state, fullscreen: !state.fullscreen };
    case 'SET_SOURCE_FILTER':
      return { ...state, sourceFilter: action.source };
    case 'SET_SEARCH_QUERY':
      return { ...state, searchQuery: action.query };
    case 'SET_GRAPH_FILTER':
      return { ...state, graphFilter: { ...state.graphFilter, ...action.patch } };
    case 'SET_GRAPH_CATEGORY':
      return {
        ...state,
        graphFilter: {
          ...state.graphFilter,
          category: state.graphFilter.category === action.category ? null : action.category,
        },
      };
    case 'CLEAR_GRAPH_FILTER':
      return { ...state, graphFilter: { keyword: '', failedOnly: false, category: null } };
    case 'SET_SYNCING':
      return { ...state, syncing: action.syncing };
    case 'SET_REVISION':
      return {
        ...state,
        revision: action.revision,
        syncing: action.syncing ?? state.syncing,
      };
    case 'SET_ERROR':
      return { ...state, errorMsg: action.message };
    case 'APPLY_SESSIONS': {
      const p = action.payload;
      let nextSelected = state.selectedSessionId;
      if (action.forceSelectFirst || !nextSelected || !p.sessions.some((s) => s.id === nextSelected)) {
        nextSelected = p.sessions[0]?.id ?? '';
      }
      const changed = nextSelected !== state.selectedSessionId;
      return {
        ...state,
        sessions: p.sessions,
        totalCount: p.totalCount,
        runningCount: p.runningCount,
        runningSubCount: p.runningSubagentCount,
        firstRunningId: p.firstRunningSessionId,
        revision: p.revision,
        syncing: p.syncing,
        hostSource: p.hostSource ?? '',
        syncAllAgents: p.syncAllAgents ?? true,
        selectedSessionId: nextSelected,
        errorMsg: '',
        ...(changed
          ? {
              selectedNodeId: '',
              detailOpen: false,
              reverseTurns: undefined,
              collapsed: undefined,
              fullSteps: {},
              useDefaultFold: true,
            }
          : {}),
      };
    }
    case 'APPLY_STATUS':
      return {
        ...state,
        revision: action.status.revision,
        syncing: action.status.syncing,
        hostSource: action.status.hostSource ?? state.hostSource,
        syncAllAgents: action.status.syncAllAgents,
      };
    case 'SELECT_SESSION': {
      if (!action.force && action.sessionId === state.selectedSessionId) {
        return state;
      }
      return {
        ...state,
        selectedSessionId: action.sessionId,
        selectedNodeId: '',
        detailOpen: false,
        reverseTurns: undefined,
        collapsed: undefined,
        fullSteps: {},
        useDefaultFold: true,
        ...(action.sessionId === '' ? { graphResp: null } : {}),
      };
    }
    case 'APPLY_GRAPH':
      return {
        ...state,
        graphResp: action.resp,
        reverseTurns: action.resp.reverseTurns,
        collapsed: action.resp.collapsed,
        fullSteps: action.resp.fullSteps,
        useDefaultFold: false,
        errorMsg: '',
        resetViewSeq: action.resetViewport ? state.resetViewSeq + 1 : state.resetViewSeq,
      };
    case 'CLEAR_GRAPH':
      return { ...state, graphResp: null };
    case 'SELECT_NODE':
      return {
        ...state,
        selectedNodeId: action.nodeId,
        detailOpen: action.openDetail ?? state.detailOpen,
        focusReq: action.focus ? { nodeId: action.nodeId, nonce: Date.now() } : state.focusReq,
      };
    case 'CLOSE_DETAIL':
      return { ...state, detailOpen: false };
    case 'SET_FOLD_STATE':
      return {
        ...state,
        ...(action.collapsed !== undefined ? { collapsed: action.collapsed } : {}),
        ...(action.fullSteps !== undefined ? { fullSteps: action.fullSteps } : {}),
        ...(action.useDefaultFold !== undefined ? { useDefaultFold: action.useDefaultFold } : {}),
        ...(action.reverseTurns !== undefined ? { reverseTurns: action.reverseTurns } : {}),
      };
    case 'TRIGGER_FIT':
      return { ...state, fitSeq: state.fitSeq + 1 };
    case 'OPEN_SYNC_MODAL':
      return { ...state, syncModalOpen: true, syncLoading: true, syncCandidates: [] };
    case 'SET_SYNC_CANDIDATES':
      return {
        ...state,
        syncLoading: false,
        syncCandidates: action.candidates,
        syncManualOnly: action.manualOnly,
      };
    case 'CLOSE_SYNC_MODAL':
      return { ...state, syncModalOpen: false };
    case 'APPLY_TOOL_INPUT':
      return {
        ...state,
        ...(action.source !== undefined ? { sourceFilter: action.source } : {}),
        ...(action.query !== undefined ? { searchQuery: action.query } : {}),
        ...(action.sessionId
          ? {
              selectedSessionId: action.sessionId,
              selectedNodeId: '',
              detailOpen: false,
              useDefaultFold: true,
              reverseTurns: undefined,
              collapsed: undefined,
              fullSteps: {},
            }
          : {}),
      };
    case 'APPLY_TOOL_RESULT':
      return {
        ...state,
        ...(action.sessions ? { sessions: action.sessions } : {}),
        ...(typeof action.totalCount === 'number' ? { totalCount: action.totalCount } : {}),
        ...(typeof action.runningCount === 'number' ? { runningCount: action.runningCount } : {}),
        ...(typeof action.runningSubagentCount === 'number'
          ? { runningSubCount: action.runningSubagentCount }
          : {}),
        ...(typeof action.firstRunningSessionId === 'string'
          ? { firstRunningId: action.firstRunningSessionId }
          : {}),
        ...(typeof action.revision === 'number' ? { revision: action.revision } : {}),
        ...(typeof action.syncing === 'boolean' ? { syncing: action.syncing } : {}),
        ...(action.hostSource !== undefined ? { hostSource: action.hostSource } : {}),
        ...(typeof action.syncAllAgents === 'boolean'
          ? { syncAllAgents: action.syncAllAgents }
          : {}),
        ...(action.source !== undefined ? { sourceFilter: action.source } : {}),
        ...(action.query !== undefined ? { searchQuery: action.query } : {}),
        ...(action.selectedSessionId
          ? {
              selectedSessionId: action.selectedSessionId,
              selectedNodeId: '',
              detailOpen: false,
              useDefaultFold: true,
              reverseTurns: undefined,
              collapsed: undefined,
              fullSteps: {},
            }
          : {}),
      };
    default:
      return state;
  }
}

export { detectLang };
