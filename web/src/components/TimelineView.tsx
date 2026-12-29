import React, { useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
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

interface TimelineViewProps {
  nodes: GraphNode[];
  selectedNodeId: string;
  lang: Lang;
  messages: Messages;
  onSelectNode: (nodeId: string) => void;
}

interface TimelineRow {
  node: GraphNode;
  depth: number;
  offsetMs: number;
  durationMs: number;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  nodes,
  selectedNodeId,
  lang,
  messages: m,
  onSelectNode,
}) => {
  const [failedOnly, setFailedOnly] = useState(false);
  const [slowestFirst, setSlowestFirst] = useState(false);
  const hasRunning = useMemo(
    () => nodes.some((n) => n.status === 'RUNNING'),
    [nodes],
  );
  const nowMs = useLiveNow(hasRunning);

  const { rows, totalSpanMs } = useMemo(() => {
    const actionable = nodes.filter((n) => n.kind === 'TURN' || n.kind === 'TOOL' || n.kind === 'SERVER_OP');
    if (!actionable.length) {
      return { rows: [] as TimelineRow[], totalSpanMs: 0 };
    }

    // Group steps by parent turn while preserving order
    const turns = actionable.filter((n) => n.kind === 'TURN');
    const stepsByParent = new Map<string, GraphNode[]>();
    for (const n of actionable) {
      if (n.kind === 'TURN') continue;
      const list = stepsByParent.get(n.parentNodeId) ?? [];
      list.push(n);
      stepsByParent.set(n.parentNodeId, list);
    }

    // Determine earliest valid timestamp across nodes
    let minStart = Infinity;
    let maxEnd = 0;
    for (const n of actionable) {
      if (n.startedAtMs > 0 && n.startedAtMs < minStart) minStart = n.startedAtMs;
      const d =
        n.status === 'RUNNING' && n.startedAtMs > 0
          ? Math.max(n.durationMs > 0 ? n.durationMs : 0, nowMs - n.startedAtMs)
          : n.durationMs > 0
            ? n.durationMs
            : 0;
      const end = n.endedAtMs > 0 ? n.endedAtMs : n.startedAtMs > 0 ? n.startedAtMs + d : 0;
      if (end > maxEnd) maxEnd = end;
    }
    const hasTimestamps = Number.isFinite(minStart) && maxEnd > minStart;

    let built: TimelineRow[] = [];
    let cursor = 0;

    if (slowestFirst) {
      const stepsOnly = actionable.filter((n) => n.kind !== 'TURN');
      stepsOnly.sort((a, b) => (b.durationMs || 0) - (a.durationMs || 0));
      let maxDur = 1;
      for (const s of stepsOnly) {
        if (s.durationMs > maxDur) maxDur = s.durationMs;
      }
      built = stepsOnly.map((n) => ({
        node: n,
        depth: 0,
        offsetMs: 0,
        durationMs: Math.max(n.durationMs > 0 ? n.durationMs : 0, 0),
      }));
      if (failedOnly) built = built.filter((r) => isNodeFailed(r.node));
      return { rows: built, totalSpanMs: maxDur };
    }

    const pushNode = (n: GraphNode, depth: number) => {
      const dur =
        n.status === 'RUNNING' && n.startedAtMs > 0
          ? Math.max(n.durationMs > 0 ? n.durationMs : 0, nowMs - n.startedAtMs)
          : n.durationMs > 0
            ? n.durationMs
            : 0;
      let offsetMs = cursor;
      if (hasTimestamps && n.startedAtMs > 0) {
        offsetMs = Math.max(0, n.startedAtMs - minStart);
      } else {
        cursor += Math.max(dur, 120);
      }
      built.push({ node: n, depth, offsetMs, durationMs: dur });
    };

    if (turns.length > 0) {
      for (const t of turns) {
        const children = stepsByParent.get(t.nodeId) ?? [];
        const matchTurn = !failedOnly || isNodeFailed(t) || children.some((c) => isNodeFailed(c));
        if (!matchTurn) continue;
        pushNode(t, 0);
        for (const c of children) {
          if (failedOnly && !isNodeFailed(c)) continue;
          pushNode(c, 1);
        }
      }
    } else {
      for (const n of actionable) {
        if (failedOnly && !isNodeFailed(n)) continue;
        pushNode(n, 0);
      }
    }

    const span = hasTimestamps ? Math.max(maxEnd - minStart, 1) : Math.max(cursor, 1);
    return { rows: built, totalSpanMs: span };
  }, [nodes, failedOnly, slowestFirst, nowMs]);

  const ticks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((p) => ({
      pct: p * 100,
      label: formatDuration(Math.round(totalSpanMs * p)) || '0ms',
    }));
  }, [totalSpanMs]);

  return (
    <div className="panel-view">
      <div className="panel-toolbar">
        <div className="panel-toolbar-left">
          <Clock size={14} />
          <span className="panel-span-label">{m.timelineSpan(formatDuration(totalSpanMs) || '0ms')}</span>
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
            className={`mini-filter-pill${slowestFirst ? ' active' : ''}`}
            onClick={() => setSlowestFirst((v) => !v)}
          >
            {slowestFirst ? m.timelineSlowestFirst : m.timelineFilterAll}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="panel-empty">{m.timelineEmpty}</div>
      ) : (
        <div className="timeline-table">
          <div className="timeline-ruler-row">
            <div className="timeline-name-col" />
            <div className="timeline-track-col ruler">
              {ticks.map((t) => (
                <span
                  key={t.pct}
                  className="ruler-tick"
                  style={{ left: `${t.pct}%`, transform: t.pct === 100 ? 'translateX(-100%)' : t.pct === 0 ? 'none' : 'translateX(-50%)' }}
                >
                  {t.label}
                </span>
              ))}
            </div>
            <div className="timeline-dur-col" />
          </div>

          <div className="timeline-body">
            {rows.map(({ node, depth, offsetMs, durationMs }) => {
              const loc = localizeNode(node, lang, m);
              const accent = nodeAccent(node);
              const failed = isNodeFailed(node);
              const selected = node.nodeId === selectedNodeId;
              const startPct = Math.min(99, (offsetMs / totalSpanMs) * 100);
              const widthPct = Math.max(0.8, Math.min(100 - startPct, (durationMs / totalSpanMs) * 100));
              const totalTok = node.inputTokens + node.outputTokens;
              return (
                <div
                  key={node.nodeId}
                  className={`timeline-row depth-${depth}${selected ? ' selected' : ''}${failed ? ' failed' : ''}`}
                  onClick={() => onSelectNode(node.nodeId)}
                >
                  <div className="timeline-name-col" style={{ paddingLeft: 10 + depth * 18 }}>
                    <span className="node-icon-badge sm" style={{ background: `${accent}20`, color: accent }}>
                      <NodeIcon node={node} size={11} />
                    </span>
                    <span className="timeline-row-title" title={loc.title}>
                      {loc.title}
                    </span>
                    {node.hasUsage && totalTok > 0 && (
                      <span className="timeline-tok-pill">{formatTokens(totalTok)}</span>
                    )}
                  </div>
                  <div className="timeline-track-col">
                    <div
                      className={`timeline-bar${node.status === 'RUNNING' ? ' running' : ''}`}
                      style={{
                        left: `${startPct}%`,
                        width: `${widthPct}%`,
                        background: accent,
                      }}
                      title={`${loc.title} · ${formatDuration(durationMs) || '—'}`}
                    />
                  </div>
                  <div className={`timeline-dur-col${failed ? ' fail' : ''}`}>
                    {node.status === 'RUNNING'
                      ? formatDuration(durationMs) || m.statusRunning
                      : durationMs > 0
                        ? formatDuration(durationMs)
                        : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
