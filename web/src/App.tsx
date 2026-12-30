import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import {
  BarChart3,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  GitBranch,
  ListFilter,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeft,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { ConversationView } from './components/ConversationView';
import { DetailDrawer } from './components/DetailDrawer';
import { FilesView } from './components/FilesView';
import { GraphCanvas } from './components/GraphCanvas';
import { PixelLoader } from './components/PixelLoader';
import { SessionPicker } from './components/SessionPicker';
import { StatsView } from './components/StatsView';
import { SyncModal } from './components/SyncModal';
import { TimelineView } from './components/TimelineView';
import { exportSessionHTML, exportSessionMarkdown } from './export';
import { useGlideIndicator } from './hooks/useGlideIndicator';
import { getMessages, statusLabel } from './i18n';
import { appReducer, detectLang, initialAppState } from './state';
import { initTransport, type EnsoSetupState, type TraceTransport } from './transport';
import {
  compactPath,
  formatRelativeTime,
  sourceAccent,
  sourceLabel,
  type Source,
  type ViewMode,
} from './types';

const SOURCES: Source[] = ['', 'ANTIGRAVITY', 'DEEPSEEK_DSH', 'CODEX', 'CLAUDE_CODE'];

export const App: React.FC = () => {
  const [state, dispatch] = useReducer(appReducer, initialAppState);
  const [transport, setTransport] = React.useState<TraceTransport | null>(null);
  const [ensoSetup, setEnsoSetup] = React.useState<EnsoSetupState | null>(null);
  const [ensoInstalling, setEnsoInstalling] = React.useState(false);
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [exportOpen, setExportOpen] = React.useState(false);
  const lastLoadedSessionRef = useRef('');
  const lastGraphHashRef = useRef('');
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const segContainerRef = useRef<HTMLDivElement | null>(null);
  const segBtnRefs = useRef<Partial<Record<ViewMode, HTMLButtonElement | null>>>({});
  const [segActiveRect, setSegActiveRect] = React.useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [segHoverRect, setSegHoverRect] = React.useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 0,
    visible: false,
  });
  const sidebarGlide = useGlideIndicator<HTMLDivElement>();

  const m = useMemo(() => getMessages(state.lang), [state.lang]);

  useLayoutEffect(() => {
    const container = segContainerRef.current;
    if (!container) return;
    const measure = () => {
      const btn = segBtnRefs.current[state.viewMode];
      if (!btn) return;
      setSegActiveRect({ left: btn.offsetLeft, width: btn.offsetWidth, ready: true });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [state.viewMode, state.lang, state.fullscreen]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [exportOpen]);

  const effectiveTheme = state.themePref === 'auto' ? state.hostTheme : state.themePref;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', effectiveTheme);
    if (state.themePref === 'auto') {
      root.removeAttribute('data-theme-override');
    } else {
      root.setAttribute('data-theme-override', state.themePref);
    }
  }, [effectiveTheme, state.themePref]);

  // Listen for live system color-scheme changes (standalone browser)
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (e: MediaQueryListEvent) => {
      if (transport?.mode !== 'mcp-app' && transport?.mode !== 'enso' && transport?.mode !== 'orca') {
        dispatch({ type: 'SET_HOST_THEME', theme: e.matches ? 'light' : 'dark' });
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [transport?.mode]);

  // Listen for live theme updates from DSH parent iframe
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; theme?: string } | null;
      if (data?.type === 'atv:host-theme' && (data.theme === 'light' || data.theme === 'dark')) {
        dispatch({ type: 'SET_HOST_THEME', theme: data.theme });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(state.searchQuery), 180);
    return () => window.clearTimeout(t);
  }, [state.searchQuery]);

  // Initialize dual transport (MCP App when inside Antigravity iframe, HTTP otherwise)
  useEffect(() => {
    let active = true;
    initTransport({
      onThemeChange: (t) => {
        if (active) dispatch({ type: 'SET_HOST_THEME', theme: t });
      },
      onLocaleChange: (loc) => {
        if (active) dispatch({ type: 'SET_LANG', lang: detectLang(loc) });
      },
      onToolInput: (args) => {
        if (!active) return;
        dispatch({
          type: 'APPLY_TOOL_INPUT',
          source: typeof args.source === 'string' ? (args.source as Source) : undefined,
          query: typeof args.query === 'string' ? args.query : undefined,
          sessionId: typeof args.sessionId === 'string' ? args.sessionId : undefined,
        });
      },
      onToolResult: (payload) => {
        if (!active) return;
        dispatch({
          type: 'APPLY_TOOL_RESULT',
          sessions: payload.sessions,
          selectedSessionId: payload.selectedSessionId,
          source: typeof payload.source === 'string' ? (payload.source as Source) : undefined,
          query: typeof payload.query === 'string' ? payload.query : undefined,
          revision: payload.revision,
          syncing: payload.syncing,
          totalCount: payload.totalCount,
          runningCount: payload.runningCount,
          runningSubagentCount: payload.runningSubagentCount,
          firstRunningSessionId: payload.firstRunningSessionId,
          hostSource: typeof payload.hostSource === 'string' ? (payload.hostSource as Source) : undefined,
          syncAllAgents: payload.syncAllAgents,
        });
      },
    }).then((t) => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      const embedMode = params.get('embed');
      const queryTheme = params.get('theme');
      const queryLang = params.get('lang');
      if (queryTheme === 'light' || queryTheme === 'dark') {
        dispatch({ type: 'SET_HOST_THEME', theme: queryTheme });
      }
      if (queryLang === 'zh' || queryLang === 'en') {
        dispatch({ type: 'SET_LANG', lang: queryLang });
      }
      setTransport(t);
      if (t.getHostSetupState) {
        t.getHostSetupState()
          .then((st) => {
            if (active) setEnsoSetup(st);
          })
          .catch((err) => {
            if (active) {
              setEnsoSetup({
                ready: false,
                installed: false,
                url: null,
                version: '',
                assetName: null,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          });
      }
      // Hide duplicate left session sidebar inside embedded hosts; keep open in standalone browser
      dispatch({
        type: 'SET_SIDEBAR_OPEN',
        open: t.mode === 'http' && embedMode !== 'dsh' && embedMode !== 'paseo',
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const isRpcHost = transport?.mode === 'enso' || transport?.mode === 'orca';

  const loadSessions = useCallback(async () => {
    if (!transport) return;
    if (isRpcHost && !ensoSetup?.ready) return;
    try {
      const res = await transport.listSessions({
        source: state.sourceFilter,
        query: debouncedQuery,
        limit: 200,
      });
      dispatch({ type: 'APPLY_SESSIONS', payload: res });
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  }, [transport, isRpcHost, ensoSetup?.ready, state.sourceFilter, debouncedQuery]);

  const handleEnsoInstall = useCallback(async () => {
    if (!transport?.installHostBinary || ensoInstalling) return;
    setEnsoInstalling(true);
    try {
      const next = await transport.installHostBinary();
      setEnsoSetup(next);
      if (next.ready) {
        dispatch({ type: 'SET_ERROR', message: '' });
      }
    } catch (err) {
      setEnsoSetup((prev) => ({
        ready: false,
        installed: prev?.installed ?? false,
        url: null,
        version: prev?.version ?? '',
        assetName: prev?.assetName ?? null,
        error: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setEnsoInstalling(false);
    }
  }, [transport, ensoInstalling]);

  useEffect(() => {
    if (!transport) return;
    if (isRpcHost && !ensoSetup?.ready) return;
    loadSessions();
  }, [transport, isRpcHost, ensoSetup?.ready, state.sourceFilter, debouncedQuery, loadSessions]);

  useEffect(() => {
    if (!transport?.subscribeRevision) return;
    if (isRpcHost && !ensoSetup?.ready) return;
    return transport.subscribeRevision((nextRev, nextSyncing) => {
      if (nextRev > state.revision) {
        dispatch({ type: 'SET_REVISION', revision: nextRev, syncing: nextSyncing });
        loadSessions();
      } else if (nextSyncing !== state.syncing) {
        dispatch({ type: 'SET_SYNCING', syncing: nextSyncing });
      }
    });
  }, [transport, isRpcHost, ensoSetup?.ready, state.revision, state.syncing, loadSessions]);

  const fetchGraph = useCallback(
    async (opts?: {
      sessionId?: string;
      reverse?: boolean;
      collapsedMap?: Record<string, boolean>;
      fullStepsMap?: Record<string, boolean>;
      defaultFold?: boolean;
      resetViewport?: boolean;
    }) => {
      if (!transport) return;
      const targetId = opts?.sessionId ?? state.selectedSessionId;
      if (!targetId) {
        lastGraphHashRef.current = '';
        dispatch({ type: 'CLEAR_GRAPH' });
        return;
      }
      const switchingSession = Boolean(opts?.resetViewport) || (opts?.sessionId !== undefined && opts.sessionId !== lastLoadedSessionRef.current);
      const hasExplicitFold =
        opts?.reverse !== undefined ||
        opts?.collapsedMap !== undefined ||
        opts?.fullStepsMap !== undefined ||
        opts?.defaultFold !== undefined;
      if (switchingSession || hasExplicitFold) {
        lastGraphHashRef.current = '';
      }
      try {
        const res = await transport.getGraph({
          sessionId: targetId,
          reverseTurns: opts?.reverse ?? state.reverseTurns,
          collapsed: opts?.collapsedMap ?? state.collapsed,
          fullSteps: opts?.fullStepsMap ?? state.fullSteps,
          useDefaultFold: opts?.defaultFold ?? state.useDefaultFold,
          ifNoneMatch: lastGraphHashRef.current || undefined,
        });
        if (res.notModified) {
          return;
        }
        if (res.contentHash) {
          lastGraphHashRef.current = res.contentHash;
        }
        const isNewSession =
          Boolean(opts?.resetViewport) || lastLoadedSessionRef.current !== res.rootSessionId;
        if (isNewSession) {
          lastLoadedSessionRef.current = res.rootSessionId;
        }
        dispatch({ type: 'APPLY_GRAPH', resp: res, resetViewport: isNewSession });
      } catch (err) {
        dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
      }
    },
    [
      transport,
      state.selectedSessionId,
      state.reverseTurns,
      state.collapsed,
      state.fullSteps,
      state.useDefaultFold,
    ],
  );

  useEffect(() => {
    if (!transport || !state.selectedSessionId) {
      if (!state.selectedSessionId) dispatch({ type: 'CLEAR_GRAPH' });
      return;
    }
    fetchGraph({ sessionId: state.selectedSessionId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, state.selectedSessionId, state.revision]);

  const handleToggleCollapse = useCallback(
    (nodeId: string) => {
      const next = { ...(state.collapsed ?? {}) };
      next[nodeId] = !next[nodeId];
      dispatch({ type: 'SET_FOLD_STATE', collapsed: next, useDefaultFold: false });
      fetchGraph({ collapsedMap: next, defaultFold: false });
    },
    [state.collapsed, fetchGraph],
  );

  // Global keyboard shortcuts: J/K navigate turns, Enter expand/collapse or open detail, Esc close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (state.syncModalOpen) dispatch({ type: 'CLOSE_SYNC_MODAL' });
        else if (state.detailOpen) dispatch({ type: 'CLOSE_DETAIL' });
        return;
      }

      if (inInput || state.syncModalOpen || state.viewMode !== 'graph' || !state.graphResp) {
        return;
      }

      const turnNodes = state.graphResp.layout.nodes.filter((n) => n.node.kind === 'TURN');
      if (!turnNodes.length) return;

      if (e.key === 'j' || e.key === 'J' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        const dir = e.key === 'j' || e.key === 'J' ? 1 : -1;
        const curIdx = turnNodes.findIndex((n) => n.node.nodeId === state.selectedNodeId);
        const nextIdx =
          curIdx === -1
            ? dir > 0
              ? 0
              : turnNodes.length - 1
            : (curIdx + dir + turnNodes.length) % turnNodes.length;
        const nextId = turnNodes[nextIdx].node.nodeId;
        dispatch({ type: 'SELECT_NODE', nodeId: nextId, openDetail: state.detailOpen, focus: true });
      } else if (e.key === 'Enter' && state.selectedNodeId) {
        const pn = state.graphResp.layout.nodes.find(
          (n) => n.node.nodeId === state.selectedNodeId,
        );
        if (pn && pn.childCount > 0) {
          e.preventDefault();
          handleToggleCollapse(pn.node.nodeId);
        } else if (pn) {
          e.preventDefault();
          dispatch({ type: 'SELECT_NODE', nodeId: pn.node.nodeId, openDetail: true });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    state.syncModalOpen,
    state.detailOpen,
    state.viewMode,
    state.graphResp,
    state.selectedNodeId,
    handleToggleCollapse,
  ]);

  const handleRefresh = async () => {
    if (!transport) return;
    dispatch({ type: 'SET_SYNCING', syncing: true });
    try {
      await transport.refreshSync();
      await loadSessions();
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteSession = async (id: string) => {
    if (!transport) return;
    try {
      await transport.deleteSession(id);
      if (state.selectedSessionId === id) {
        dispatch({ type: 'SELECT_SESSION', sessionId: '', force: true });
      }
      await loadSessions();
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleOpenSyncModal = async () => {
    if (!transport) return;
    dispatch({ type: 'OPEN_SYNC_MODAL' });
    try {
      const res = await transport.discoverConversations();
      dispatch({
        type: 'SET_SYNC_CANDIDATES',
        candidates: res.candidates,
        manualOnly: res.manualOnly,
      });
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleApplySync = async (
    selectedIds: string[],
    unselectedIds: string[],
    manualOnly: boolean,
  ) => {
    if (!transport) return;
    dispatch({ type: 'CLOSE_SYNC_MODAL' });
    dispatch({ type: 'SET_SYNCING', syncing: true });
    try {
      await transport.applySelectiveSync(selectedIds, unselectedIds, manualOnly);
      await loadSessions();
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleToggleSyncAll = async () => {
    if (!transport || !state.hostSource) return;
    try {
      const st = await transport.setSyncAllAgents(!state.syncAllAgents);
      dispatch({ type: 'APPLY_STATUS', status: st });
      dispatch({ type: 'SET_SOURCE_FILTER', source: '' });
      const res = await transport.listSessions({
        source: '',
        query: debouncedQuery,
        limit: 200,
      });
      dispatch({ type: 'APPLY_SESSIONS', payload: res });
    } catch (err) {
      dispatch({ type: 'SET_ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleToggleFullSteps = (parentNodeId: string) => {
    const next = { ...state.fullSteps, [parentNodeId]: !state.fullSteps[parentNodeId] };
    dispatch({ type: 'SET_FOLD_STATE', fullSteps: next, useDefaultFold: false });
    fetchGraph({ fullStepsMap: next, defaultFold: false });
  };

  const handleExpandAll = () => {
    dispatch({ type: 'SET_FOLD_STATE', collapsed: {}, useDefaultFold: false });
    fetchGraph({ collapsedMap: {}, defaultFold: false });
  };

  const handleSmartFold = () => {
    dispatch({ type: 'SET_FOLD_STATE', collapsed: undefined, fullSteps: {}, useDefaultFold: true });
    fetchGraph({ collapsedMap: undefined, fullStepsMap: {}, defaultFold: true });
  };

  const handleToggleOrder = () => {
    const nextRev = !state.reverseTurns;
    dispatch({ type: 'SET_FOLD_STATE', reverseTurns: nextRev, useDefaultFold: true });
    fetchGraph({ reverse: nextRev, defaultFold: true });
  };

  const handleJumpRunning = () => {
    if (!state.firstRunningId) return;
    if (state.selectedSessionId !== state.firstRunningId) {
      dispatch({ type: 'SELECT_SESSION', sessionId: state.firstRunningId });
    } else if (state.graphResp) {
      const runningNode = state.graphResp.layout.nodes.find((n) => n.node.status === 'RUNNING');
      if (runningNode) {
        dispatch({ type: 'SET_VIEW_MODE', viewMode: 'graph' });
        dispatch({ type: 'SELECT_NODE', nodeId: runningNode.node.nodeId, openDetail: true, focus: true });
      }
    }
  };

  const showSourceFilters = !state.hostSource || state.syncAllAgents;
  const allNodes = state.graphResp?.allNodes ?? [];

  const selectedNode = useMemo(() => {
    if (!state.graphResp || !state.selectedNodeId) return null;
    return (
      state.graphResp.allNodes?.find((n) => n.nodeId === state.selectedNodeId) ??
      state.graphResp.layout.nodes.find((n) => n.node.nodeId === state.selectedNodeId)?.node ??
      null
    );
  }, [state.graphResp, state.selectedNodeId]);

  const viewTabs: Array<{ id: ViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'graph', label: m.viewGraph, icon: <GitBranch size={13} /> },
    { id: 'timeline', label: m.viewTimeline, icon: <Clock size={13} /> },
    { id: 'stats', label: m.viewStats, icon: <BarChart3 size={13} /> },
    { id: 'conversation', label: m.viewConversation, icon: <MessageSquare size={13} /> },
    { id: 'files', label: m.viewFiles, icon: <FileCode2 size={13} /> },
  ];

  const activeSessionObj = useMemo(
    () => state.sessions.find((s) => s.id === state.selectedSessionId) ?? null,
    [state.sessions, state.selectedSessionId],
  );

  return (
    <div className={`app-shell${state.fullscreen ? ' fullscreen' : ''}`}>
      {!state.fullscreen && (
        <header className="unified-topbar">
          <div className="topbar-left">
            <button
              className={`icon-btn${state.sidebarOpen ? ' active' : ''}`}
              title={m.toggleSidebar}
              onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })}
            >
              <PanelLeft size={14} />
            </button>

            <h1 className="app-title">{m.title}</h1>

            <SessionPicker
              sessions={state.sessions}
              selectedSessionId={state.selectedSessionId}
              lang={state.lang}
              messages={m}
              onSelect={(id) => dispatch({ type: 'SELECT_SESSION', sessionId: id })}
              onDelete={handleDeleteSession}
            />

            <div
              className="view-segmented"
              role="tablist"
              ref={segContainerRef}
              onMouseLeave={() => setSegHoverRect((cur) => (cur.visible ? { ...cur, visible: false } : cur))}
            >
              <span
                className="seg-hover-pill"
                aria-hidden="true"
                style={{
                  transform: `translateX(${segHoverRect.left}px)`,
                  width: segHoverRect.width,
                  opacity: segHoverRect.visible ? 1 : 0,
                }}
              />
              {segActiveRect.ready && (
                <span
                  className="seg-active-pill"
                  aria-hidden="true"
                  style={{
                    transform: `translateX(${segActiveRect.left}px)`,
                    width: segActiveRect.width,
                  }}
                />
              )}
              {viewTabs.map((tab) => (
                <button
                  key={tab.id}
                  ref={(el) => {
                    segBtnRefs.current[tab.id] = el;
                  }}
                  role="tab"
                  aria-selected={state.viewMode === tab.id}
                  className={`seg-btn${state.viewMode === tab.id ? ' active' : ''}`}
                  onMouseEnter={(e) => {
                    const el = e.currentTarget;
                    setSegHoverRect({ left: el.offsetLeft, width: el.offsetWidth, visible: true });
                  }}
                  onClick={() => dispatch({ type: 'SET_VIEW_MODE', viewMode: tab.id })}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="topbar-right">
            {showSourceFilters ? (
              <div className="compact-source-pills">
                {SOURCES.map((src) => (
                  <button
                    key={src || 'all'}
                    className={`pill-btn sm${state.sourceFilter === src ? ' active' : ''}`}
                    onClick={() => dispatch({ type: 'SET_SOURCE_FILTER', source: src })}
                  >
                    {src && (
                      <span
                        className="pill-dot"
                        style={{ background: sourceAccent(src) }}
                      />
                    )}
                    {src ? sourceLabel(src) : m.filterAll}
                  </button>
                ))}
              </div>
            ) : (
              <span className="host-only-pill">
                <span
                  className="pill-dot"
                  style={{ background: sourceAccent(state.hostSource) }}
                />
                {m.hostOnlyBadge(sourceLabel(state.hostSource))}
              </span>
            )}

            {state.runningCount > 0 && (
              <button className="status-running-btn" onClick={handleJumpRunning}>
                <PixelLoader size={12} />
                <span className="shimmer-text">
                  {state.runningSubCount > 0
                    ? m.runningWithSub(state.runningCount, state.runningSubCount)
                    : m.runningBadge(state.runningCount)}
                </span>
              </button>
            )}

            {state.hostSource && (
              <button
                type="button"
                role="switch"
                aria-checked={state.syncAllAgents}
                className={`sync-all-switch${state.syncAllAgents ? ' on' : ''}`}
                title={state.syncAllAgents ? m.syncAllTipOn : m.syncAllTipOff}
                onClick={handleToggleSyncAll}
              >
                <span className="switch-track">
                  <span className="switch-thumb" />
                </span>
                <span className="switch-label">{m.syncAllLabel}</span>
              </button>
            )}

            <button
              className="icon-btn"
              title={m.selectSync}
              onClick={handleOpenSyncModal}
            >
              <ListFilter size={14} />
            </button>

            <div className="export-menu-wrap" ref={exportMenuRef}>
              <button
                className={`icon-btn${exportOpen ? ' active' : ''}`}
                title={m.exportMenu}
                disabled={allNodes.length === 0}
                onClick={() => setExportOpen((v) => !v)}
              >
                <Download size={14} />
              </button>
              {exportOpen && (
                <div className="export-popover">
                  <button
                    type="button"
                    className="export-item"
                    onClick={() => {
                      exportSessionMarkdown(activeSessionObj, allNodes, state.lang, m);
                      setExportOpen(false);
                    }}
                  >
                    <FileText size={13} />
                    <span>{m.exportMarkdown}</span>
                  </button>
                  <button
                    type="button"
                    className="export-item"
                    onClick={() => {
                      exportSessionHTML(activeSessionObj, allNodes, state.lang, m, effectiveTheme);
                      setExportOpen(false);
                    }}
                  >
                    <FileCode2 size={13} />
                    <span>{m.exportHTML}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              className="icon-btn primary-icon"
              title={m.refresh}
              onClick={handleRefresh}
            >
              <RefreshCw size={13} className={state.syncing ? 'spinning' : undefined} />
            </button>

            <button
              className="icon-btn lang-btn"
              title="ZH / EN"
              onClick={() => dispatch({ type: 'TOGGLE_LANG' })}
            >
              {state.lang === 'zh' ? 'EN' : '中'}
            </button>

            <button
              className={`icon-btn${state.themePref !== 'auto' ? ' active' : ''}`}
              title={
                state.themePref === 'auto'
                  ? m.themeAuto
                  : state.themePref === 'dark'
                    ? m.themeDark
                    : m.themeLight
              }
              onClick={() => dispatch({ type: 'CYCLE_THEME_PREF' })}
            >
              {state.themePref === 'auto' ? (
                <Monitor size={14} />
              ) : state.themePref === 'dark' ? (
                <Moon size={14} />
              ) : (
                <Sun size={14} />
              )}
            </button>
            {transport?.openExternal && (!isRpcHost || ensoSetup?.ready) && (
              <button
                className="icon-btn"
                title={state.lang === 'zh' ? '在浏览器中打开' : 'Open in browser'}
                onClick={() => void transport.openExternal?.()}
              >
                <ExternalLink size={14} />
              </button>
            )}
          </div>
        </header>
      )}

      {state.errorMsg && <div className="error-banner">{state.errorMsg}</div>}

      {isRpcHost && ensoSetup && !ensoSetup.ready ? (
        <main
          className="workspace-main"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <div
            style={{
              maxWidth: 440,
              width: '100%',
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              boxShadow: '0 8px 28px rgba(0,0,0,0.08)',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              {state.lang === 'zh' ? '安装本地采集服务' : 'Download local backend'}
            </div>
            <div style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
              {state.lang === 'zh'
                ? `点击下方按钮将从 GitHub Releases 下载 agent-trace-viewer v${ensoSetup.version || '0.2.4'}${ensoSetup.assetName ? `（${ensoSetup.assetName}）` : ''}，对照 SHA256SUMS.txt 校验后缓存到插件私有目录（卸载插件时一并删除）。仅监听 127.0.0.1 本地回环端口，只读读取本地 Agent 日志。`
                : `Click below to download agent-trace-viewer v${ensoSetup.version || '0.2.4'}${ensoSetup.assetName ? ` (${ensoSetup.assetName})` : ''} from GitHub Releases, verify its SHA-256 against SHA256SUMS.txt, and store it in the plugin data directory (removed on uninstall). It binds to 127.0.0.1 only and reads local agent logs read-only.`}
            </div>
            {ensoSetup.error && (
              <div
                style={{
                  fontSize: 12,
                  color: '#ef4444',
                  background: 'rgba(239,68,68,0.08)',
                  border: '1px solid rgba(239,68,68,0.22)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  wordBreak: 'break-word',
                }}
              >
                {ensoSetup.error}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={ensoInstalling}
                onClick={() => void handleEnsoInstall()}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#3b82f6',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: ensoInstalling ? 'wait' : 'pointer',
                  opacity: ensoInstalling ? 0.72 : 1,
                }}
              >
                {ensoInstalling
                  ? state.lang === 'zh'
                    ? '正在下载并校验…'
                    : 'Downloading & verifying…'
                  : state.lang === 'zh'
                    ? '下载并启动'
                    : 'Download & Start'}
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {state.lang === 'zh' ? '也可设置 AGENT_TRACE_VIEWER_BIN' : 'Or set AGENT_TRACE_VIEWER_BIN'}
              </span>
            </div>
          </div>
        </main>
      ) : (
      <main className="workspace-main">
        {state.sidebarOpen && !state.fullscreen && (
          <aside className="session-sidebar">
            <div
              className="sidebar-list"
              ref={sidebarGlide.listRef}
              onMouseLeave={sidebarGlide.onListLeave}
            >
              <div className="glide-pill" style={sidebarGlide.glideStyle} aria-hidden="true" />
              {state.sessions.length === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                  {m.emptyTitle}
                </div>
              ) : (
                state.sessions.map((s) => {
                  const selected = s.id === state.selectedSessionId;
                  const active = s.status === 'RUNNING' || s.runningSubagentCount > 0;
                  const accent = sourceAccent(s.source);
                  return (
                    <div
                      key={s.id}
                      className={`session-item${selected ? ' selected' : ''}`}
                      onMouseEnter={(e) => sidebarGlide.onItemEnter(e.currentTarget)}
                      onClick={() => dispatch({ type: 'SELECT_SESSION', sessionId: s.id })}
                    >
                      <div className="session-stripe" style={{ background: accent }} />
                      <div className="session-row-top">
                        {active && <PixelLoader size={11} className="pixel-running" />}
                        <span className="session-title" title={s.title || s.nativeSessionId}>
                          {s.title || s.nativeSessionId}
                        </span>
                        <button
                          className="session-del-btn"
                          title={m.deleteSession}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSession(s.id);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                      {s.cwd && (
                        <div className="session-cwd" title={s.cwd}>
                          {compactPath(s.cwd)}
                        </div>
                      )}
                      <div className="session-meta">
                        <span className="src-badge" style={{ color: accent }}>
                          {sourceLabel(s.source)}
                        </span>
                        <span>
                          {s.turnCount}T · {s.stepCount}S
                        </span>
                        {s.subagentCount > 0 && <span>{s.subagentCount} sub</span>}
                        {active && (
                          <span style={{ color: '#10b981', fontWeight: 600 }}>
                            {statusLabel('RUNNING', m)}
                          </span>
                        )}
                        <span className="session-time">
                          {formatRelativeTime(s.updatedAtMs, state.lang)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {state.viewMode === 'graph' && (
          <GraphCanvas
            layout={state.graphResp?.layout ?? null}
            rootNodeId={state.graphResp?.rootNodeId ?? ''}
            selectedNodeId={state.selectedNodeId}
            reverseTurns={Boolean(state.reverseTurns)}
            fullscreen={state.fullscreen}
            filter={state.graphFilter}
            lang={state.lang}
            messages={m}
            focusRequest={state.focusReq}
            fitRequest={state.fitSeq}
            resetViewRequest={state.resetViewSeq}
            onSelectNode={(nodeId) =>
              dispatch({ type: 'SELECT_NODE', nodeId, openDetail: true })
            }
            onToggleCollapse={handleToggleCollapse}
            onToggleFullSteps={handleToggleFullSteps}
            onExpandAll={handleExpandAll}
            onSmartFold={handleSmartFold}
            onToggleOrder={handleToggleOrder}
            onToggleFullscreen={() => dispatch({ type: 'TOGGLE_FULLSCREEN' })}
            onChangeFilter={(patch) => dispatch({ type: 'SET_GRAPH_FILTER', patch })}
            onToggleCategory={(category) => dispatch({ type: 'SET_GRAPH_CATEGORY', category })}
            onClearFilter={() => dispatch({ type: 'CLEAR_GRAPH_FILTER' })}
            onScanNow={handleRefresh}
          />
        )}

        {state.viewMode === 'timeline' && (
          <TimelineView
            nodes={allNodes}
            selectedNodeId={state.selectedNodeId}
            lang={state.lang}
            messages={m}
            onSelectNode={(nodeId) =>
              dispatch({ type: 'SELECT_NODE', nodeId, openDetail: true })
            }
          />
        )}

        {state.viewMode === 'stats' && (
          <StatsView
            nodes={allNodes}
            lang={state.lang}
            messages={m}
            onSelectNode={(nodeId) =>
              dispatch({ type: 'SELECT_NODE', nodeId, openDetail: true })
            }
          />
        )}

        {state.viewMode === 'conversation' && (
          <ConversationView
            nodes={allNodes}
            reverseTurns={Boolean(state.reverseTurns)}
            selectedNodeId={state.selectedNodeId}
            lang={state.lang}
            messages={m}
            onSelectNode={(nodeId) =>
              dispatch({ type: 'SELECT_NODE', nodeId, openDetail: true })
            }
          />
        )}

        {state.viewMode === 'files' && (
          <FilesView
            nodes={allNodes}
            lang={state.lang}
            messages={m}
            canOpenFile={Boolean(transport?.openFileInHost)}
            onOpenFile={(path) => {
              transport?.openFileInHost?.(path);
            }}
            onSelectNode={(nodeId) =>
              dispatch({ type: 'SELECT_NODE', nodeId, openDetail: true })
            }
          />
        )}

        {state.detailOpen && selectedNode && (
          <DetailDrawer
            node={selectedNode}
            lang={state.lang}
            messages={m}
            canOpenFile={Boolean(transport?.openFileInHost)}
            onOpenFile={(path) => {
              transport?.openFileInHost?.(path);
            }}
            onClose={() => dispatch({ type: 'CLOSE_DETAIL' })}
          />
        )}
      </main>
      )}

      {state.syncModalOpen && (
        <SyncModal
          loading={state.syncLoading}
          candidates={state.syncCandidates}
          initialManualOnly={state.syncManualOnly}
          showSourceFilters={showSourceFilters}
          lang={state.lang}
          messages={m}
          onCancel={() => dispatch({ type: 'CLOSE_SYNC_MODAL' })}
          onApply={handleApplySync}
        />
      )}
    </div>
  );
};
