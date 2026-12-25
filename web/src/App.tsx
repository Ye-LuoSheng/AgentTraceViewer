import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DetailDrawer } from './components/DetailDrawer';
import { GraphCanvas } from './components/GraphCanvas';
import { SyncModal } from './components/SyncModal';
import { getMessages, statusLabel, type Lang } from './i18n';
import { initTransport, type TraceTransport } from './transport';
import {
  compactPath,
  formatRelativeTime,
  sourceAccent,
  sourceLabel,
  type GetGraphResponse,
  type Session,
  type Source,
  type SyncCandidate,
} from './types';

const SOURCES: Source[] = [
  '',
  'ANTIGRAVITY',
  'DEEPSEEK_DSH',
  'CODEX',
];

function detectLang(locale?: string): Lang {
  const raw = (locale || navigator.language || 'zh').toLowerCase();
  return raw.startsWith('zh') ? 'zh' : 'en';
}

export const App: React.FC = () => {
  const [transport, setTransport] = useState<TraceTransport | null>(null);
  const [lang, setLang] = useState<Lang>(() => detectLang());
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  const [sessions, setSessions] = useState<Session[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [runningCount, setRunningCount] = useState(0);
  const [runningSubCount, setRunningSubCount] = useState(0);
  const [firstRunningId, setFirstRunningId] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [hostSource, setHostSource] = useState<Source>('');
  const [syncAllAgents, setSyncAllAgents] = useState(true);

  const [sourceFilter, setSourceFilter] = useState<Source>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [graphResp, setGraphResp] = useState<GetGraphResponse | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  const [reverseTurns, setReverseTurns] = useState<boolean | undefined>(undefined);
  const [collapsed, setCollapsed] = useState<Record<string, boolean> | undefined>(undefined);
  const [fullSteps, setFullSteps] = useState<Record<string, boolean>>({});
  const [useDefaultFold, setUseDefaultFold] = useState(true);

  const [resetViewSeq, setResetViewSeq] = useState(0);
  const [fitSeq, setFitSeq] = useState(0);
  const [focusReq, setFocusReq] = useState<{ nodeId: string; nonce: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncCandidates, setSyncCandidates] = useState<SyncCandidate[]>([]);
  const [syncManualOnly, setSyncManualOnly] = useState(false);

  const lastLoadedSessionRef = useRef('');
  const m = useMemo(() => getMessages(lang), [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchQuery), 180);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Initialize dual transport (MCP App when inside Antigravity iframe, HTTP otherwise)
  useEffect(() => {
    let active = true;
    initTransport({
      onThemeChange: (t) => {
        if (active) setTheme(t);
      },
      onLocaleChange: (loc) => {
        if (active) setLang(detectLang(loc));
      },
      onToolInput: (args) => {
        if (!active) return;
        if (typeof args.source === 'string') setSourceFilter(args.source as Source);
        if (typeof args.query === 'string') setSearchQuery(args.query);
        if (typeof args.sessionId === 'string' && args.sessionId) {
          setSelectedSessionId(args.sessionId);
          setUseDefaultFold(true);
          setReverseTurns(undefined);
          setCollapsed(undefined);
          setFullSteps({});
        }
      },
      onToolResult: (payload) => {
        if (!active) return;
        if (payload.sessions) setSessions(payload.sessions);
        if (typeof payload.totalCount === 'number') setTotalCount(payload.totalCount);
        if (typeof payload.runningCount === 'number') setRunningCount(payload.runningCount);
        if (typeof payload.runningSubagentCount === 'number') {
          setRunningSubCount(payload.runningSubagentCount);
        }
        if (typeof payload.firstRunningSessionId === 'string') {
          setFirstRunningId(payload.firstRunningSessionId);
        }
        if (typeof payload.revision === 'number') setRevision(payload.revision);
        if (typeof payload.syncing === 'boolean') setSyncing(payload.syncing);
        if (typeof payload.hostSource === 'string') setHostSource(payload.hostSource as Source);
        if (typeof payload.syncAllAgents === 'boolean') setSyncAllAgents(payload.syncAllAgents);
        if (typeof payload.source === 'string') setSourceFilter(payload.source as Source);
        if (typeof payload.query === 'string') setSearchQuery(payload.query);
        if (payload.selectedSessionId) {
          setSelectedSessionId(payload.selectedSessionId);
          setUseDefaultFold(true);
          setReverseTurns(undefined);
          setCollapsed(undefined);
          setFullSteps({});
        }
      },
    }).then((t) => {
      if (active) setTransport(t);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadSessions = useCallback(async () => {
    if (!transport) return;
    try {
      const res = await transport.listSessions({
        source: sourceFilter,
        query: debouncedQuery,
        limit: 200,
      });
      setSessions(res.sessions);
      setTotalCount(res.totalCount);
      setRunningCount(res.runningCount);
      setRunningSubCount(res.runningSubagentCount);
      setFirstRunningId(res.firstRunningSessionId);
      setRevision(res.revision);
      setSyncing(res.syncing);
      setHostSource(res.hostSource ?? '');
      setSyncAllAgents(res.syncAllAgents ?? true);
      setErrorMsg('');
      setSelectedSessionId((cur) => {
        if (cur && res.sessions.some((s) => s.id === cur)) return cur;
        if (res.sessions.length > 0) return res.sessions[0].id;
        return '';
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [transport, sourceFilter, debouncedQuery]);

  // Initial & filter-driven session list fetch
  useEffect(() => {
    if (!transport) return;
    loadSessions();
  }, [transport, sourceFilter, debouncedQuery, loadSessions]);

  // Live revision subscription (SSE in HTTP mode, polling in MCP App mode)
  useEffect(() => {
    if (!transport?.subscribeRevision) return;
    return transport.subscribeRevision((nextRev, nextSyncing) => {
      setSyncing(nextSyncing);
      setRevision((prev) => {
        if (nextRev > prev) {
          loadSessions();
          return nextRev;
        }
        return prev;
      });
    });
  }, [transport, loadSessions]);

  // Fetch & layout graph when session, revision, or fold state changes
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
      const targetId = opts?.sessionId ?? selectedSessionId;
      if (!targetId) {
        setGraphResp(null);
        return;
      }
      try {
        const res = await transport.getGraph({
          sessionId: targetId,
          reverseTurns: opts?.reverse ?? reverseTurns,
          collapsed: opts?.collapsedMap ?? collapsed,
          fullSteps: opts?.fullStepsMap ?? fullSteps,
          useDefaultFold: opts?.defaultFold ?? useDefaultFold,
        });
        setGraphResp(res);
        setReverseTurns(res.reverseTurns);
        setCollapsed(res.collapsed);
        setFullSteps(res.fullSteps);
        setUseDefaultFold(false);
        setErrorMsg('');
        if (opts?.resetViewport || lastLoadedSessionRef.current !== res.rootSessionId) {
          lastLoadedSessionRef.current = res.rootSessionId;
          setResetViewSeq((n) => n + 1);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    },
    [transport, selectedSessionId, reverseTurns, collapsed, fullSteps, useDefaultFold],
  );

  useEffect(() => {
    if (!transport || !selectedSessionId) {
      if (!selectedSessionId) setGraphResp(null);
      return;
    }
    fetchGraph({ sessionId: selectedSessionId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, selectedSessionId, revision]);

  const handleSelectSession = (id: string) => {
    if (id === selectedSessionId) return;
    setSelectedSessionId(id);
    setSelectedNodeId('');
    setDetailOpen(false);
    setReverseTurns(undefined);
    setCollapsed(undefined);
    setFullSteps({});
    setUseDefaultFold(true);
  };

  const handleRefresh = async () => {
    if (!transport) return;
    setSyncing(true);
    try {
      await transport.refreshSync();
      await loadSessions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSession = async (id: string) => {
    if (!transport) return;
    try {
      await transport.deleteSession(id);
      if (selectedSessionId === id) {
        setSelectedSessionId('');
        setGraphResp(null);
        setDetailOpen(false);
      }
      await loadSessions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenSyncModal = async () => {
    if (!transport) return;
    setSyncModalOpen(true);
    setSyncLoading(true);
    setSyncCandidates([]);
    try {
      const res = await transport.discoverConversations();
      setSyncCandidates(res.candidates);
      setSyncManualOnly(res.manualOnly);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncLoading(false);
    }
  };

  const handleApplySync = async (
    selectedIds: string[],
    unselectedIds: string[],
    manualOnly: boolean,
  ) => {
    if (!transport) return;
    setSyncModalOpen(false);
    setSyncing(true);
    try {
      await transport.applySelectiveSync(selectedIds, unselectedIds, manualOnly);
      await loadSessions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleSyncAll = async () => {
    if (!transport || !hostSource) return;
    const next = !syncAllAgents;
    try {
      const st = await transport.setSyncAllAgents(next);
      setSyncAllAgents(st.syncAllAgents);
      setHostSource(st.hostSource ?? hostSource);
      setSourceFilter('');
      setSyncing(st.syncing);
      const res = await transport.listSessions({
        source: '',
        query: debouncedQuery,
        limit: 200,
      });
      setSessions(res.sessions);
      setTotalCount(res.totalCount);
      setRunningCount(res.runningCount);
      setRunningSubCount(res.runningSubagentCount);
      setFirstRunningId(res.firstRunningSessionId);
      setRevision(res.revision);
      setSyncing(res.syncing);
      setSelectedSessionId((cur) => {
        if (cur && res.sessions.some((s) => s.id === cur)) return cur;
        return res.sessions[0]?.id ?? '';
      });
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const showSourceFilters = !hostSource || syncAllAgents;

  const handleToggleCollapse = (nodeId: string) => {
    const next = { ...(collapsed ?? {}) };
    next[nodeId] = !next[nodeId];
    setCollapsed(next);
    fetchGraph({ collapsedMap: next, defaultFold: false });
  };

  const handleToggleFullSteps = (parentNodeId: string) => {
    const next = { ...fullSteps, [parentNodeId]: !fullSteps[parentNodeId] };
    setFullSteps(next);
    fetchGraph({ fullStepsMap: next, defaultFold: false });
  };

  const handleExpandAll = () => {
    setCollapsed({});
    fetchGraph({ collapsedMap: {}, defaultFold: false });
  };

  const handleSmartFold = () => {
    setFullSteps({});
    setUseDefaultFold(true);
    fetchGraph({ collapsedMap: undefined, fullStepsMap: {}, defaultFold: true });
  };

  const handleToggleOrder = () => {
    const nextRev = !reverseTurns;
    setReverseTurns(nextRev);
    fetchGraph({ reverse: nextRev, defaultFold: true });
  };

  const handleJumpRunning = () => {
    if (!firstRunningId) return;
    if (selectedSessionId !== firstRunningId) {
      handleSelectSession(firstRunningId);
    } else if (graphResp) {
      const runningNode = graphResp.layout.nodes.find((n) => n.node.status === 'RUNNING');
      if (runningNode) {
        setSelectedNodeId(runningNode.node.nodeId);
        setDetailOpen(true);
        setFocusReq({ nodeId: runningNode.node.nodeId, nonce: Date.now() });
      }
    }
  };

  const selectedNode = useMemo(() => {
    if (!graphResp || !selectedNodeId) return null;
    return graphResp.layout.nodes.find((n) => n.node.nodeId === selectedNodeId)?.node ?? null;
  }, [graphResp, selectedNodeId]);

  const statsText = graphResp
    ? m.treeStats(
        graphResp.totalTurns,
        graphResp.totalSteps,
        graphResp.layout.visibleNodes,
        graphResp.layout.totalNodes,
      )
    : m.description;

  return (
    <div className={`app-shell${fullscreen ? ' fullscreen' : ''}`}>
      {!fullscreen && (
        <>
          <header className="top-bar">
            <h1 className="app-title">{m.title}</h1>
            <span className="mode-badge">
              {transport?.mode === 'mcp-app' ? m.modeMcp : m.modeHttp}
            </span>
            <span className="top-stats" title={statsText}>
              {statsText}
            </span>
            <div className="top-actions">
              <span className="status-summary">{m.totalSessions(totalCount)}</span>
              {runningCount > 0 ? (
                <button className="status-running-btn" onClick={handleJumpRunning}>
                  <span className="pulse-dot" />
                  {runningSubCount > 0
                    ? m.runningWithSub(runningCount, runningSubCount)
                    : m.runningBadge(runningCount)}
                </button>
              ) : (
                <span className="status-summary">{m.idleBadge}</span>
              )}
              <button
                className="icon-btn"
                title="ZH / EN"
                onClick={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
              >
                {lang === 'zh' ? 'EN' : '中'}
              </button>
              {transport?.mode !== 'mcp-app' && (
                <button
                  className="icon-btn"
                  title={m.toggleTheme}
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                >
                  {theme === 'dark' ? '☀' : '☾'}
                </button>
              )}
            </div>
          </header>

          <div className="header-bar">
            <button
              className={`icon-btn${sidebarOpen ? ' active' : ''}`}
              title={m.toggleSidebar}
              onClick={() => setSidebarOpen((o) => !o)}
            >
              ◧
            </button>

            <div className="search-box">
              <span className="search-icon">⌕</span>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={m.searchPlaceholder}
              />
              {searchQuery && (
                <button className="search-clear" onClick={() => setSearchQuery('')}>
                  ✕
                </button>
              )}
            </div>

            {showSourceFilters ? (
              <div className="filter-pills">
                {SOURCES.map((src) => (
                  <button
                    key={src || 'all'}
                    className={`pill-btn${sourceFilter === src ? ' active' : ''}`}
                    onClick={() => setSourceFilter(src)}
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
                  style={{ background: sourceAccent(hostSource) }}
                />
                {m.hostOnlyBadge(sourceLabel(hostSource))}
              </span>
            )}

            <div className="header-right">
              {hostSource && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={syncAllAgents}
                  className={`sync-all-switch${syncAllAgents ? ' on' : ''}`}
                  title={syncAllAgents ? m.syncAllTipOn : m.syncAllTipOff}
                  onClick={handleToggleSyncAll}
                >
                  <span className="switch-track">
                    <span className="switch-thumb" />
                  </span>
                  <span>{m.syncAllLabel}</span>
                </button>
              )}
              <button className="chip-btn" onClick={handleOpenSyncModal}>
                {m.selectSync}
              </button>
              <button className="chip-btn primary" onClick={handleRefresh}>
                <span className={syncing ? 'spinning' : undefined}>↻</span>
                {m.refresh}
              </button>
            </div>
          </div>
        </>
      )}

      {errorMsg && <div className="error-banner">{errorMsg}</div>}

      <main className="workspace-main">
        {sidebarOpen && !fullscreen && (
          <aside className="session-sidebar">
            <div className="sidebar-list">
              {sessions.length === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                  {m.emptyTitle}
                </div>
              ) : (
                sessions.map((s) => {
                  const selected = s.id === selectedSessionId;
                  const active = s.status === 'RUNNING' || s.runningSubagentCount > 0;
                  const accent = sourceAccent(s.source);
                  return (
                    <div
                      key={s.id}
                      className={`session-item${selected ? ' selected' : ''}`}
                      onClick={() => handleSelectSession(s.id)}
                    >
                      <div className="session-stripe" style={{ background: accent }} />
                      <div className="session-row-top">
                        {active && <span className="pulse-dot" />}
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
                          {formatRelativeTime(s.updatedAtMs, lang)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        <GraphCanvas
          layout={graphResp?.layout ?? null}
          rootNodeId={graphResp?.rootNodeId ?? ''}
          selectedNodeId={selectedNodeId}
          reverseTurns={Boolean(reverseTurns)}
          fullscreen={fullscreen}
          messages={m}
          focusRequest={focusReq}
          fitRequest={fitSeq}
          resetViewRequest={resetViewSeq}
          onSelectNode={(nodeId) => {
            setSelectedNodeId(nodeId);
            setDetailOpen(true);
          }}
          onToggleCollapse={handleToggleCollapse}
          onToggleFullSteps={handleToggleFullSteps}
          onExpandAll={handleExpandAll}
          onSmartFold={handleSmartFold}
          onToggleOrder={handleToggleOrder}
          onToggleFullscreen={() => {
            setFullscreen((f) => !f);
            window.setTimeout(() => setFitSeq((n) => n + 1), 60);
          }}
          onScanNow={handleRefresh}
        />

        {detailOpen && selectedNode && (
          <DetailDrawer
            node={selectedNode}
            messages={m}
            canOpenFile={Boolean(transport?.openFileInHost)}
            onOpenFile={(path) => {
              transport?.openFileInHost?.(path);
            }}
            onClose={() => setDetailOpen(false)}
          />
        )}
      </main>

      {syncModalOpen && (
        <SyncModal
          loading={syncLoading}
          candidates={syncCandidates}
          initialManualOnly={syncManualOnly}
          showSourceFilters={showSourceFilters}
          lang={lang}
          messages={m}
          onCancel={() => setSyncModalOpen(false)}
          onApply={handleApplySync}
        />
      )}
    </div>
  );
};
