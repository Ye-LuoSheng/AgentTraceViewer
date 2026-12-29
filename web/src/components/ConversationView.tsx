import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  ChevronRight,
  Search,
  User,
  Workflow,
  X,
} from 'lucide-react';
import { useLiveNow } from '../hooks/useLiveNow';
import type { Lang, Messages } from '../i18n';
import { localizeNode } from '../localize';
import {
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  type GraphNode,
} from '../types';
import { NodeIcon } from './NodeIcon';
import { PixelLoader } from './PixelLoader';

const INTERNAL_TOOLS = new Set([
  'exit_plan_mode',
  'enter_plan_mode',
  'update_steps',
  'update_focus',
]);

interface ConversationViewProps {
  nodes: GraphNode[];
  reverseTurns: boolean;
  selectedNodeId: string;
  lang: Lang;
  messages: Messages;
  onSelectNode: (nodeId: string) => void;
}

type DisplayEntry =
  | { kind: 'single'; key: string; node: GraphNode }
  | { kind: 'merged'; key: string; title: string; failed: boolean; items: GraphNode[]; totalDurMs: number }
  | { kind: 'internal'; key: string; items: GraphNode[]; totalDurMs: number };

function isInternalStep(node: GraphNode): boolean {
  const tool = (node.toolName || '').toLowerCase();
  if (INTERNAL_TOOLS.has(tool)) return true;
  const title = node.title || '';
  return (
    title.includes('exit_plan_mode') ||
    title.includes('enter_plan_mode') ||
    title.includes('update_steps') ||
    title.includes('update_focus')
  );
}

function buildStepEntries(steps: GraphNode[], showInternal: boolean): DisplayEntry[] {
  const entries: DisplayEntry[] = [];
  let i = 0;
  while (i < steps.length) {
    const cur = steps[i];
    if (!showInternal && isInternalStep(cur) && !isNodeFailed(cur)) {
      const group: GraphNode[] = [cur];
      let dur = cur.durationMs > 0 ? cur.durationMs : 0;
      i++;
      while (i < steps.length && isInternalStep(steps[i]) && !isNodeFailed(steps[i])) {
        group.push(steps[i]);
        if (steps[i].durationMs > 0) dur += steps[i].durationMs;
        i++;
      }
      entries.push({
        kind: 'internal',
        key: `int:${cur.nodeId}`,
        items: group,
        totalDurMs: dur,
      });
      continue;
    }

    const failed = isNodeFailed(cur);
    const same: GraphNode[] = [cur];
    let dur = cur.durationMs > 0 ? cur.durationMs : 0;
    i++;
    while (
      i < steps.length &&
      steps[i].title === cur.title &&
      isNodeFailed(steps[i]) === failed &&
      (showInternal || !isInternalStep(steps[i]) || isNodeFailed(steps[i]))
    ) {
      same.push(steps[i]);
      if (steps[i].durationMs > 0) dur += steps[i].durationMs;
      i++;
    }

    if (same.length === 1) {
      entries.push({ kind: 'single', key: cur.nodeId, node: cur });
    } else {
      entries.push({
        kind: 'merged',
        key: `grp:${cur.nodeId}`,
        title: cur.title,
        failed,
        items: same,
        totalDurMs: dur,
      });
    }
  }
  return entries;
}

function formatClock(ms: number): string {
  if (!ms || ms <= 0) return '';
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatGap(diffMs: number, m: Messages): string {
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return m.convTimeGapMin(mins);
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return m.convTimeGapHour(h, rem);
}

export const ConversationView: React.FC<ConversationViewProps> = ({
  nodes,
  reverseTurns,
  selectedNodeId,
  lang,
  messages: m,
  onSelectNode,
}) => {
  const [search, setSearch] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const [showInternal, setShowInternal] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [inlineOpen, setInlineOpen] = useState<Record<string, boolean>>({});
  const [activeTurnId, setActiveTurnId] = useState('');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnRefs = useRef<Map<string, HTMLElement>>(new Map());
  const hasRunning = useMemo(
    () => nodes.some((n) => n.status === 'RUNNING'),
    [nodes],
  );
  const nowMs = useLiveNow(hasRunning);

  const { allTurns, maxTokens, maxDurMs } = useMemo(() => {
    const list = nodes.filter((n) => n.kind === 'TURN');
    list.sort((a, b) =>
      reverseTurns ? b.turnNumber - a.turnNumber : a.turnNumber - b.turnNumber,
    );
    const stepsByTurn = new Map<string, GraphNode[]>();
    for (const n of nodes) {
      if (n.kind !== 'TOOL' && n.kind !== 'SERVER_OP') continue;
      const arr = stepsByTurn.get(n.parentNodeId) ?? [];
      arr.push(n);
      stepsByTurn.set(n.parentNodeId, arr);
    }

    let maxTok = 1;
    let maxDur = 1;
    const mapped = list.map((turn) => {
      const steps = stepsByTurn.get(turn.nodeId) ?? [];
      const tok = turn.inputTokens + turn.outputTokens;
      if (tok > maxTok) maxTok = tok;
      if (turn.durationMs > maxDur) maxDur = turn.durationMs;
      const failedSteps = steps.filter((s) => isNodeFailed(s));
      const rawReply = (turn.stdoutPreview || '').trim();
      const rawPrompt = (turn.promptText || '').trim();
      const reply = rawReply && rawReply !== rawPrompt ? rawReply : '';
      return {
        turn,
        steps,
        failedSteps,
        reply,
        tokens: tok,
      };
    });

    return { allTurns: mapped, maxTokens: maxTok, maxDurMs: maxDur };
  }, [nodes, reverseTurns]);

  const visibleTurns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTurns.filter(({ turn, steps, failedSteps, reply }) => {
      if (failedOnly && !isNodeFailed(turn) && failedSteps.length === 0) return false;
      if (!q) return true;
      if (
        (turn.promptText || '').toLowerCase().includes(q) ||
        (turn.subtitle || '').toLowerCase().includes(q) ||
        reply.toLowerCase().includes(q) ||
        `t${turn.turnNumber}`.includes(q)
      ) {
        return true;
      }
      return steps.some(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          (s.commandRaw || '').toLowerCase().includes(q) ||
          (s.targetPath || '').toLowerCase().includes(q),
      );
    });
  }, [allTurns, search, failedOnly]);

  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container || !visibleTurns.length) return;
    const topEdge = container.getBoundingClientRect().top + 80;
    let closestId = visibleTurns[0].turn.nodeId;
    let bestDist = Infinity;
    for (const item of visibleTurns) {
      const el = turnRefs.current.get(item.turn.nodeId);
      if (!el) continue;
      const dist = Math.abs(el.getBoundingClientRect().top - topEdge);
      if (dist < bestDist) {
        bestDist = dist;
        closestId = item.turn.nodeId;
      }
    }
    setActiveTurnId(closestId);
  }, [visibleTurns]);

  useEffect(() => {
    if (!activeTurnId && visibleTurns.length > 0) {
      setActiveTurnId(visibleTurns[0].turn.nodeId);
    }
  }, [visibleTurns, activeTurnId]);

  const jumpToTurn = (nodeId: string) => {
    const el = turnRefs.current.get(nodeId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveTurnId(nodeId);
    }
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleInline = (nodeId: string) => {
    setInlineOpen((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const renderSingleStep = (s: GraphNode) => {
    const loc = localizeNode(s, lang, m);
    const acc = nodeAccent(s);
    const failed = isNodeFailed(s);
    const running = s.status === 'RUNNING';
    const open = Boolean(inlineOpen[s.nodeId]);
    const internal = isInternalStep(s);
    const hasInline = Boolean(s.commandRaw || s.stdoutPreview || s.targetPath);
    const stepDurMs =
      running && s.startedAtMs > 0 ? Math.max(0, nowMs - s.startedAtMs) : s.durationMs;

    return (
      <div key={s.nodeId}>
        <button
          type="button"
          className={`conv-step-row${selectedNodeId === s.nodeId ? ' selected' : ''}${failed ? ' failed' : ''}${internal ? ' internal' : ''}${running ? ' is-running' : ''}`}
          onClick={() => {
            if (hasInline) {
              toggleInline(s.nodeId);
            } else {
              onSelectNode(s.nodeId);
            }
          }}
        >
          {hasInline && (
            <ChevronRight
              size={12}
              className={`conv-chevron${open ? ' open' : ''}`}
              style={{ color: 'var(--text-muted)', flexShrink: 0 }}
            />
          )}
          <span className="node-icon-badge sm" style={{ background: `${acc}20`, color: acc }}>
            {running ? <PixelLoader size={10} /> : <NodeIcon node={s} size={11} />}
          </span>
          <span className="conv-step-title">{loc.title}</span>
          {running ? (
            <span className="node-pill live">
              <span className="live-dot" />
              <span className="shimmer-text tabular-nums">
                {stepDurMs > 0 ? m.runningElapsed(formatDuration(stepDurMs)) : m.statusRunning}
              </span>
            </span>
          ) : (
            stepDurMs > 0 && <span className="node-pill">{formatDuration(stepDurMs)}</span>
          )}
          {failed && (
            <span className="node-pill fail">
              {s.exitCode !== null && s.exitCode !== undefined
                ? `exit ${s.exitCode}`
                : m.statusFailed}
            </span>
          )}
        </button>

        {hasInline && (
          <div className={`conv-accordion${open ? ' open' : ''}`}>
            <div className="conv-accordion-inner">
              <div className="conv-step-inline" style={{ marginTop: 4 }}>
                {s.targetPath && (
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                    {s.targetPath}
                  </div>
                )}
                {s.commandRaw && <pre className="conv-inline-code">{s.commandRaw}</pre>}
                {s.stdoutPreview && <pre className="conv-inline-code">{s.stdoutPreview}</pre>}
                <div className="conv-inline-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => onSelectNode(s.nodeId)}
                  >
                    {m.convViewDetail}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (!allTurns.length) {
    return (
      <div className="panel-view">
        <div className="panel-empty">{m.convEmpty}</div>
      </div>
    );
  }

  return (
    <div className="panel-view">
      <div className="panel-toolbar">
        <div className="panel-toolbar-left">
          <div className="conv-toolbar-search">
            <Search size={12} className="canvas-search-icon" style={{ left: 8 }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={m.convSearchPlaceholder}
            />
            {search && (
              <button
                type="button"
                className="canvas-search-clear"
                onClick={() => setSearch('')}
              >
                <X size={11} />
              </button>
            )}
          </div>
          <span className="filter-match-count">
            {m.matchCount(visibleTurns.length, allTurns.length)}
          </span>
        </div>

        <div className="panel-toolbar-right">
          <button
            type="button"
            className={`mini-filter-pill danger${failedOnly ? ' active' : ''}`}
            onClick={() => setFailedOnly((v) => !v)}
          >
            {m.filterFailedOnly}
          </button>
          <button
            type="button"
            className={`mini-filter-pill${showInternal ? ' active' : ''}`}
            onClick={() => setShowInternal((v) => !v)}
          >
            {showInternal ? m.convHideInternal : m.convShowInternal}
          </button>
        </div>
      </div>

      <div className="conv-shell">
        <div className="conv-scroll" ref={scrollRef} onScroll={handleScroll}>
          {visibleTurns.length === 0 ? (
            <div className="panel-empty">{m.convEmpty}</div>
          ) : (
            <div className="conv-list">
              {visibleTurns.map(({ turn, steps, failedSteps, reply, tokens }, idx) => {
                const failedTurn = isNodeFailed(turn) || failedSteps.length > 0;
                const tokPct = maxTokens > 0 ? Math.min(100, (tokens / maxTokens) * 100) : 0;
                const clock = formatClock(turn.startedAtMs);
                const entries = buildStepEntries(steps, showInternal);

                let gapLabel = '';
                if (idx > 0) {
                  const prevTurn = visibleTurns[idx - 1].turn;
                  const t1 = prevTurn.startedAtMs;
                  const t2 = turn.startedAtMs;
                  if (t1 > 0 && t2 > 0) {
                    const diff = Math.abs(t1 - t2);
                    if (diff >= 10 * 60 * 1000) {
                      gapLabel = formatGap(diff, m);
                    }
                  }
                }

                const failDetail = failedSteps[0]
                  ? `${localizeNode(failedSteps[0], lang, m).title}${failedSteps[0].exitCode !== null && failedSteps[0].exitCode !== undefined ? ` (exit ${failedSteps[0].exitCode})` : ''}`
                  : m.statusFailed;

                return (
                  <React.Fragment key={turn.nodeId}>
                    {gapLabel && <div className="conv-time-gap">{gapLabel}</div>}
                    <article
                      ref={(el) => {
                        if (el) turnRefs.current.set(turn.nodeId, el);
                        else turnRefs.current.delete(turn.nodeId);
                      }}
                      className={`conv-turn${failedTurn ? ' failed' : ''}${activeTurnId === turn.nodeId ? ' active-nav' : ''}`}
                    >
                      <div
                        className={`conv-prompt-card${selectedNodeId === turn.nodeId ? ' selected' : ''}`}
                        onClick={() => onSelectNode(turn.nodeId)}
                      >
                        <div className="conv-prompt-head">
                          <span className="conv-avatar">
                            <User size={12} />
                          </span>
                          <span className="conv-turn-badge">T{turn.turnNumber}</span>
                          {clock && <span className="conv-turn-clock">{clock}</span>}
                          <span className="conv-prompt-label">{m.convUserPrompt}</span>
                          <span className="conv-prompt-meta">
                            {turn.durationMs > 0 && <span>{formatDuration(turn.durationMs)}</span>}
                            {turn.hasUsage && tokens > 0 && (
                              <>
                                <span className="conv-tok-bar">
                                  <span
                                    className="conv-tok-bar-fill"
                                    style={{ width: `${Math.max(4, tokPct)}%` }}
                                  />
                                </span>
                                <span>{formatTokens(tokens)} tok</span>
                              </>
                            )}
                          </span>
                        </div>
                        <div className="conv-prompt-text">
                          {turn.promptText || turn.subtitle || turn.title}
                        </div>
                      </div>

                      {failedSteps.length > 0 && (
                        <div
                          className="conv-fail-banner"
                          onClick={() => onSelectNode(failedSteps[0].nodeId)}
                        >
                          <AlertCircle size={13} style={{ flexShrink: 0 }} />
                          <span>{m.convFailedBanner(failedSteps.length, failDetail)}</span>
                        </div>
                      )}

                      {entries.length === 0 ? (
                        <div className="conv-no-steps">{m.convNoSteps}</div>
                      ) : (
                        <div className="conv-steps-wrap">
                          <div className="conv-steps-label">{m.convStepsSummary(steps.length)}</div>
                          <div className="conv-steps">
                            {entries.map((entry) => {
                              if (entry.kind === 'single') {
                                return renderSingleStep(entry.node);
                              }
                              const isExp = Boolean(expandedGroups[entry.key]);
                              if (entry.kind === 'internal') {
                                return (
                                  <div key={entry.key}>
                                    <button
                                      type="button"
                                      className="conv-step-row internal"
                                      onClick={() => toggleGroup(entry.key)}
                                    >
                                      <ChevronRight
                                        size={12}
                                        className={`conv-chevron${isExp ? ' open' : ''}`}
                                      />
                                      <Workflow size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                      <span className="conv-step-title">
                                        {m.convInternalGroup(entry.items.length)}
                                      </span>
                                      {entry.totalDurMs > 0 && (
                                        <span className="node-pill">{formatDuration(entry.totalDurMs)}</span>
                                      )}
                                    </button>
                                    <div className={`conv-accordion${isExp ? ' open' : ''}`}>
                                      <div className="conv-accordion-inner">
                                        <div className="conv-step-children" style={{ marginTop: 4 }}>
                                          {entry.items.map(renderSingleStep)}
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }

                              const first = entry.items[0];
                              const acc = nodeAccent(first);
                              return (
                                <div key={entry.key}>
                                  <button
                                    type="button"
                                    className={`conv-step-row merged-group${entry.failed ? ' failed' : ''}`}
                                    onClick={() => toggleGroup(entry.key)}
                                  >
                                    <ChevronRight
                                      size={12}
                                      className={`conv-chevron${isExp ? ' open' : ''}`}
                                    />
                                    <span
                                      className="node-icon-badge sm"
                                      style={{ background: `${acc}20`, color: acc }}
                                    >
                                      <NodeIcon node={first} size={11} />
                                    </span>
                                    <span className="conv-step-title">{localizeNode(first, lang, m).title}</span>
                                    <span className="conv-step-count">×{entry.items.length}</span>
                                    {entry.totalDurMs > 0 && (
                                      <span className="node-pill">{formatDuration(entry.totalDurMs)}</span>
                                    )}
                                    {entry.failed && <span className="node-pill fail">{m.statusFailed}</span>}
                                  </button>
                                  <div className={`conv-accordion${isExp ? ' open' : ''}`}>
                                    <div className="conv-accordion-inner">
                                      <div className="conv-step-children" style={{ marginTop: 4 }}>
                                        {entry.items.map(renderSingleStep)}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {reply && (
                        <div className="conv-reply-card">
                          <div className="conv-reply-head">
                            <Bot size={12} />
                            <span>{m.convAgentReply}</span>
                          </div>
                          <pre className="conv-output-preview">{reply}</pre>
                        </div>
                      )}
                    </article>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Right-hand Turn Navigation Rail */}
        {visibleTurns.length > 0 && (
          <aside className="conv-rail">
            <div className="conv-rail-title">{m.convRailTitle}</div>
            <div className="conv-rail-list">
              {visibleTurns.map(({ turn, failedSteps, tokens }) => {
                const failed = isNodeFailed(turn) || failedSteps.length > 0;
                const running = turn.status === 'RUNNING';
                const active = activeTurnId === turn.nodeId;
                const ratio =
                  tokens > 0
                    ? Math.max(8, (tokens / maxTokens) * 100)
                    : turn.durationMs > 0
                      ? Math.max(8, (turn.durationMs / maxDurMs) * 100)
                      : 8;
                const snippet = (turn.promptText || turn.title || '').slice(0, 24);
                const tip = `T${turn.turnNumber}${turn.durationMs > 0 ? ` · ${formatDuration(turn.durationMs)}` : ''}${tokens > 0 ? ` · ${formatTokens(tokens)} tok` : ''}\n${snippet}`;
                return (
                  <button
                    key={turn.nodeId}
                    type="button"
                    className={`conv-rail-item${active ? ' active' : ''}${failed ? ' failed' : ''}${running ? ' running' : ''}`}
                    title={tip}
                    onClick={() => jumpToTurn(turn.nodeId)}
                  >
                    <span className="conv-rail-label">T{turn.turnNumber}</span>
                    <span className="conv-rail-bar-track">
                      <span
                        className="conv-rail-bar-fill"
                        style={{ width: `${Math.min(100, ratio)}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
