import React, { useMemo, useState } from 'react';
import type { Lang, Messages } from '../i18n';
import { localizeNode } from '../localize';
import {
  MODEL_PRICING_PRESETS,
  estimateCostUSD,
  loadPricingPref,
  resolvePricingRates,
  savePricingPref,
  type SavedPricingPref,
} from '../pricing';
import {
  ToolCategory,
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  type GraphNode,
  type ToolCategoryValue,
} from '../types';
import { NodeIcon } from './NodeIcon';

interface StatsViewProps {
  nodes: GraphNode[];
  lang: Lang;
  messages: Messages;
  onSelectNode: (nodeId: string) => void;
}

function categoryLabel(cat: ToolCategoryValue, m: Messages): string {
  switch (cat) {
    case ToolCategory.Command:
      return m.catCommand;
    case ToolCategory.FileRead:
      return m.catFileRead;
    case ToolCategory.FileWrite:
      return m.catFileWrite;
    case ToolCategory.Search:
      return m.catSearch;
    case ToolCategory.Browser:
      return m.catBrowser;
    case ToolCategory.Subagent:
      return m.catSubagent;
    case ToolCategory.Task:
      return m.catTask;
    case ToolCategory.MCP:
      return m.catMCP;
    default:
      return m.catOther;
  }
}

function categoryColor(cat: ToolCategoryValue): string {
  return nodeAccent({
    nodeId: '',
    parentNodeId: '',
    kind: 'TOOL',
    sessionId: '',
    turnNumber: 0,
    stepNumber: 0,
    delegationDepth: 0,
    title: '',
    subtitle: '',
    promptText: '',
    actionDigest: '',
    badgeLabel: '',
    plainExplanation: '',
    category: cat,
    source: '',
    status: 'SUCCESS',
    cwd: '',
    hostId: '',
    toolName: '',
    targetPath: '',
    commandRaw: '',
    stdoutPreview: '',
    durationMs: 0,
    exitCode: null,
    startedAtMs: 0,
    endedAtMs: 0,
    turnCount: 0,
    stepCount: 0,
    subagentCount: 0,
    runningSubagentCount: 0,
    hiddenStepCount: 0,
    serverOpCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    hasUsage: false,
  });
}

export const StatsView: React.FC<StatsViewProps> = ({ nodes, lang, messages: m, onSelectNode }) => {
  const [hoveredCat, setHoveredCat] = useState<ToolCategoryValue | null>(null);
  const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
  const [pricingPref, setPricingPref] = useState<SavedPricingPref>(() => loadPricingPref());

  const rates = useMemo(() => resolvePricingRates(pricingPref), [pricingPref]);
  const updatePricing = (patch: Partial<SavedPricingPref>) => {
    setPricingPref((prev) => {
      const next = { ...prev, ...patch };
      savePricingPref(next);
      return next;
    });
  };

  const stats = useMemo(() => {
    const turns = nodes.filter((n) => n.kind === 'TURN');
    const steps = nodes.filter((n) => n.kind === 'TOOL' || n.kind === 'SERVER_OP');
    const root = nodes.find((n) => n.kind === 'SESSION' && n.delegationDepth === 0);

    let totalDur = root && root.durationMs > 0 ? root.durationMs : 0;
    if (totalDur <= 0) {
      for (const t of turns) if (t.durationMs > 0) totalDur += t.durationMs;
    }

    let inTok = 0;
    let outTok = 0;
    let cacheTok = 0;
    if (root && (root.inputTokens || root.outputTokens || root.cacheReadTokens)) {
      inTok = root.inputTokens;
      outTok = root.outputTokens;
      cacheTok = root.cacheReadTokens;
    } else {
      for (const t of turns) {
        inTok += t.inputTokens;
        outTok += t.outputTokens;
        cacheTok += t.cacheReadTokens;
      }
    }

    const totalTok = inTok + outTok + cacheTok;
    const cacheHitRate = inTok + cacheTok > 0 ? (cacheTok / (inTok + cacheTok)) * 100 : 0;
    const estCost = estimateCostUSD(inTok, outTok, cacheTok, rates);

    let failedSteps = 0;
    const catMap = new Map<ToolCategoryValue, { count: number; failed: number; durMs: number }>();
    for (const s of steps) {
      const f = isNodeFailed(s);
      if (f) failedSteps++;
      const cur = catMap.get(s.category) ?? { count: 0, failed: 0, durMs: 0 };
      cur.count++;
      if (f) cur.failed++;
      if (s.durationMs > 0) cur.durMs += s.durationMs;
      catMap.set(s.category, cur);
    }

    const failRate = steps.length > 0 ? (failedSteps / steps.length) * 100 : 0;
    const categories = Array.from(catMap.entries())
      .map(([cat, data]) => ({ cat, ...data }))
      .sort((a, b) => b.count - a.count);

    const maxTurnTok = Math.max(
      1,
      ...turns.map((t) => t.inputTokens + t.outputTokens + t.cacheReadTokens),
    );

    const slowest = [...steps]
      .filter((s) => s.durationMs > 0)
      .sort((a, b) => b.durationMs - a.durationMs)
      .slice(0, 10);

    return {
      turns,
      stepsCount: steps.length,
      failedSteps,
      failRate,
      totalDur,
      inTok,
      outTok,
      cacheTok,
      totalTok,
      cacheHitRate,
      estCost,
      categories,
      maxTurnTok,
      slowest,
    };
  }, [nodes, rates]);

  const hoveredTurn = useMemo(
    () => (hoveredTurnId ? stats.turns.find((t) => t.nodeId === hoveredTurnId) ?? null : null),
    [hoveredTurnId, stats.turns],
  );
  const hoveredCatItem = useMemo(
    () => (hoveredCat !== null ? stats.categories.find((c) => c.cat === hoveredCat) ?? null : null),
    [hoveredCat, stats.categories],
  );

  return (
    <div className="panel-view stats-scroll">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{m.statsTotalDuration}</div>
          <div className="kpi-value">{formatDuration(stats.totalDur) || '—'}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{m.statsTotalTokens}</div>
          <div className="kpi-value">{formatTokens(stats.totalTok)}</div>
          <div className="kpi-sub">
            {m.tokenBreakdown(
              formatTokens(stats.inTok),
              formatTokens(stats.outTok),
              formatTokens(stats.cacheTok),
            )}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{m.statsCacheHit}</div>
          <div className="kpi-value">{stats.cacheHitRate.toFixed(1)}%</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{m.statsEstCost}</div>
          <div className="kpi-value">${stats.estCost.toFixed(3)}</div>
          <div className="kpi-sub pricing-sub">
            <select
              className="pricing-select"
              aria-label={m.statsModelLabel}
              value={pricingPref.modelId}
              onChange={(e) => updatePricing({ modelId: e.target.value })}
            >
              {MODEL_PRICING_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {pricingPref.modelId === 'custom' && (
            <div className="pricing-custom-row">
              <input
                type="number"
                step="0.05"
                min="0"
                title="Input $/1M"
                value={pricingPref.customInput}
                onChange={(e) => updatePricing({ customInput: Math.max(0, Number(e.target.value) || 0) })}
              />
              <input
                type="number"
                step="0.05"
                min="0"
                title="Output $/1M"
                value={pricingPref.customOutput}
                onChange={(e) => updatePricing({ customOutput: Math.max(0, Number(e.target.value) || 0) })}
              />
              <input
                type="number"
                step="0.01"
                min="0"
                title="Cache $/1M"
                value={pricingPref.customCache}
                onChange={(e) => updatePricing({ customCache: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          )}
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{m.statsFailRate}</div>
          <div className="kpi-value" style={{ color: stats.failedSteps > 0 ? '#ef4444' : undefined }}>
            {stats.failRate.toFixed(1)}%
          </div>
          <div className="kpi-sub">{m.statsStepsCount(stats.stepsCount, stats.failedSteps)}</div>
        </div>
      </div>

      <div className="stats-two-col">
        <section className="stats-card">
          <div className="stats-head-row">
            <h3>{m.statsTurnTokens}</h3>
            {hoveredTurn && (
              <span className="stats-hover-pill">
                T{hoveredTurn.turnNumber} ·{' '}
                {formatTokens(
                  hoveredTurn.inputTokens +
                    hoveredTurn.outputTokens +
                    hoveredTurn.cacheReadTokens,
                )}{' '}
                tok ({formatTokens(hoveredTurn.inputTokens)} / {formatTokens(hoveredTurn.outputTokens)} /{' '}
                {formatTokens(hoveredTurn.cacheReadTokens)})
              </span>
            )}
          </div>
          {stats.turns.length === 0 ? (
            <div className="panel-empty-sm">—</div>
          ) : (
            <div
              className="turn-bar-chart"
              onMouseLeave={() => setHoveredTurnId(null)}
            >
              {stats.turns.map((t) => {
                const tot = t.inputTokens + t.outputTokens + t.cacheReadTokens;
                const hPct = Math.max(4, (tot / stats.maxTurnTok) * 100);
                const inPct = tot > 0 ? (t.inputTokens / tot) * 100 : 0;
                const outPct = tot > 0 ? (t.outputTokens / tot) * 100 : 0;
                const cachePct = tot > 0 ? (t.cacheReadTokens / tot) * 100 : 0;
                const isHov = hoveredTurnId === t.nodeId;
                const isDim = hoveredTurnId !== null && !isHov;
                return (
                  <button
                    key={t.nodeId}
                    type="button"
                    className={`turn-bar-col${isHov ? ' is-hovered' : ''}${isDim ? ' is-dimmed' : ''}`}
                    title={`${t.title} · ${formatTokens(tot)} tok`}
                    onMouseEnter={() => setHoveredTurnId(t.nodeId)}
                    onClick={() => onSelectNode(t.nodeId)}
                  >
                    <div className="turn-bar-track">
                      <div className="turn-bar-stack" style={{ height: `${hPct}%` }}>
                        <div className="seg-out" style={{ height: `${outPct}%` }} />
                        <div className="seg-in" style={{ height: `${inPct}%` }} />
                        <div className="seg-cache" style={{ height: `${cachePct}%` }} />
                      </div>
                    </div>
                    <span className="turn-bar-label">T{t.turnNumber}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="chart-legend">
            <span><i className="legend-dot seg-in" />Input</span>
            <span><i className="legend-dot seg-out" />Output</span>
            <span><i className="legend-dot seg-cache" />Cache</span>
          </div>
        </section>

        <section className="stats-card" onMouseLeave={() => setHoveredCat(null)}>
          <div className="stats-head-row">
            <h3>{m.statsToolBreakdown}</h3>
            {hoveredCatItem && (
              <span className="stats-hover-pill">
                <i
                  className="alloc-pill-dot"
                  style={{ background: categoryColor(hoveredCatItem.cat) }}
                />
                {categoryLabel(hoveredCatItem.cat, m)} · {hoveredCatItem.count} (
                {stats.stepsCount > 0
                  ? ((hoveredCatItem.count / stats.stepsCount) * 100).toFixed(0)
                  : 0}
                %){hoveredCatItem.durMs > 0 ? ` · ${formatDuration(hoveredCatItem.durMs)}` : ''}
              </span>
            )}
          </div>
          {stats.categories.length > 0 && (
            <div className="alloc-bar" role="presentation">
              {stats.categories.map(({ cat, count }) => {
                const pct = stats.stepsCount > 0 ? (count / stats.stepsCount) * 100 : 0;
                const color = categoryColor(cat);
                const isDim = hoveredCat !== null && hoveredCat !== cat;
                const isHov = hoveredCat === cat;
                return (
                  <span
                    key={cat}
                    className={`alloc-seg${isHov ? ' is-hovered' : ''}${isDim ? ' is-dimmed' : ''}`}
                    style={{ width: `${pct}%`, background: color }}
                    onMouseEnter={() => setHoveredCat(cat)}
                  />
                );
              })}
            </div>
          )}
          <div className="cat-breakdown-list">
            {stats.categories.map(({ cat, count, failed, durMs }) => {
              const pct = stats.stepsCount > 0 ? (count / stats.stepsCount) * 100 : 0;
              const color = categoryColor(cat);
              const isDim = hoveredCat !== null && hoveredCat !== cat;
              const isHov = hoveredCat === cat;
              return (
                <div
                  key={cat}
                  className={`cat-row${isHov ? ' is-hovered' : ''}${isDim ? ' is-dimmed' : ''}`}
                  onMouseEnter={() => setHoveredCat(cat)}
                >
                  <div className="cat-row-head">
                    <span className="cat-row-label">
                      <i className="alloc-pill-dot" style={{ background: color }} />
                      {categoryLabel(cat, m)}
                    </span>
                    <span className="cat-row-meta">
                      {count} ({pct.toFixed(0)}%)
                      {durMs > 0 ? ` · ${formatDuration(durMs)}` : ''}
                      {failed > 0 ? ` · ${failed} !` : ''}
                    </span>
                  </div>
                  <div className="cat-bar-track">
                    <div className="cat-bar-fill" style={{ width: `${pct}%`, background: color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="stats-card">
        <h3>{m.statsSlowestSteps}</h3>
        <div className="slowest-list">
          {stats.slowest.map((s) => {
            const loc = localizeNode(s, lang, m);
            const acc = nodeAccent(s);
            const failed = isNodeFailed(s);
            return (
              <div
                key={s.nodeId}
                className="slowest-row"
                onClick={() => onSelectNode(s.nodeId)}
              >
                <span className="node-icon-badge sm" style={{ background: `${acc}20`, color: acc }}>
                  <NodeIcon node={s} size={11} />
                </span>
                <span className="slowest-title">{loc.title}</span>
                <span className="slowest-turn">T{s.turnNumber}</span>
                {failed && <span className="node-pill fail">{m.statusFailed}</span>}
                <span className="slowest-dur">{formatDuration(s.durationMs)}</span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="stats-cost-note">
        ${rates.inputPerM} in / ${rates.outputPerM} out / ${rates.cachePerM} cache per 1M tokens · {m.statsCostHint}
      </div>
    </div>
  );
};
