import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Messages } from '../i18n';
import {
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  type BusLine,
  type GraphLayout,
  type PositionedNode,
} from '../types';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.2;
const CULL_MARGIN = 48;

interface GraphCanvasProps {
  layout: GraphLayout | null;
  rootNodeId: string;
  selectedNodeId: string;
  reverseTurns: boolean;
  fullscreen: boolean;
  messages: Messages;
  focusRequest: { nodeId: string; nonce: number } | null;
  fitRequest: number;
  resetViewRequest: number;
  onSelectNode: (nodeId: string) => void;
  onToggleCollapse: (nodeId: string) => void;
  onToggleFullSteps: (parentNodeId: string) => void;
  onExpandAll: () => void;
  onSmartFold: () => void;
  onToggleOrder: () => void;
  onToggleFullscreen: () => void;
  onScanNow: () => void;
}

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function computeReadingViewport(layout: GraphLayout, vw: number, vh: number) {
  if (!layout.nodes.length || vw <= 20 || vh <= 20) {
    return { panX: 20, panY: 20, zoom: 1 };
  }
  const zoom = vw >= 620 ? 1 : clampZoom(Math.max(0.72, (vw - 36) / Math.max(layout.width, 760)));
  return { panX: 20, panY: 18, zoom };
}

function computeFitViewport(layout: GraphLayout, vw: number, vh: number) {
  if (!layout.nodes.length || vw <= 20 || vh <= 20) {
    return { panX: 20, panY: 20, zoom: 1 };
  }
  const pad = 28;
  const zx = (vw - pad * 2) / Math.max(layout.width, 1);
  const zy = (vh - pad * 2) / Math.max(layout.height, 1);
  const zoom = clampZoom(Math.min(zx, zy, 1.05));
  const panX = Math.round((vw - layout.width * zoom) * 0.5);
  const panY = Math.round(Math.max(18, (vh - layout.height * zoom) * 0.5));
  return { panX, panY, zoom };
}

function edgeColor(line: BusLine, active: boolean, zoom: number): { color: string; width: number } {
  let color = 'rgba(100, 116, 139, 0.45)';
  let width = Math.max(1.2, 1.4 * zoom);
  if (line.kind === 'SPINE') {
    color = 'rgba(59, 130, 246, 0.62)';
    width = Math.max(1.5, 1.8 * zoom);
  } else if (line.kind === 'SPAWN') {
    color = 'rgba(168, 85, 247, 0.85)';
    width = Math.max(1.7, 2.0 * zoom);
  } else if (line.kind === 'TURN') {
    color = 'rgba(59, 130, 246, 0.68)';
    width = Math.max(1.4, 1.6 * zoom);
  }
  if (active) {
    color = line.kind === 'SPAWN' ? '#c084fc' : '#2563eb';
    width = Math.max(2.0, 2.3 * zoom);
  }
  return { color, width: Math.min(width, 3.0) };
}

// Align vertical/horizontal strokes onto half-pixels so 1-2px orthogonal lines stay razor sharp.
function snapCoord(v: number): number {
  return Math.round(v) + 0.5;
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  layout,
  rootNodeId,
  selectedNodeId,
  reverseTurns,
  fullscreen,
  messages: m,
  focusRequest,
  fitRequest,
  resetViewRequest,
  onSelectNode,
  onToggleCollapse,
  onToggleFullSteps,
  onExpandAll,
  onSmartFold,
  onToggleOrder,
  onToggleFullscreen,
  onScanNow,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ panX: 20, panY: 18, zoom: 1 });
  const [hoveredNodeId, setHoveredNodeId] = useState('');
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setCanvasSize({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const clampPan = useCallback(
    (panX: number, panY: number, zoom: number) => {
      const el = containerRef.current;
      if (!el || !layout) return { panX, panY };
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      const scaledW = layout.width * zoom;
      const scaledH = layout.height * zoom;
      const marginX = Math.max(80, vw * 0.25);
      const marginY = Math.max(60, vh * 0.2);

      let nextX = panX;
      let nextY = panY;
      if (scaledW < vw) {
        nextX = Math.max(-marginX * 0.5, Math.min(vw - scaledW + marginX * 0.5, nextX));
      } else {
        nextX = Math.max(vw - scaledW - marginX, Math.min(marginX, nextX));
      }
      if (scaledH < vh) {
        nextY = Math.max(-marginY * 0.5, Math.min(vh - scaledH + marginY * 0.5, nextY));
      } else {
        nextY = Math.max(vh - scaledH - marginY, Math.min(marginY, nextY));
      }
      return { panX: Math.round(nextX), panY: Math.round(nextY) };
    },
    [layout],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      const el = containerRef.current;
      if (!el || !layout || !nodeId) return;
      const target = layout.nodes.find((n) => n.node.nodeId === nodeId);
      if (!target) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      setViewport((prev) => {
        const z = prev.zoom;
        const cx = target.x + target.width * 0.5;
        const cy = target.y + target.height * 0.5;
        const clamped = clampPan(vw * 0.5 - cx * z, vh * 0.38 - cy * z, z);
        return { panX: clamped.panX, panY: clamped.panY, zoom: z };
      });
    },
    [layout, clampPan],
  );

  // Reset to readable top-left viewport when switching sessions
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !layout || !layout.nodes.length) return;
    setViewport(computeReadingViewport(layout, el.clientWidth, el.clientHeight));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetViewRequest]);

  // Fit entire graph
  useEffect(() => {
    if (!fitRequest) return;
    const el = containerRef.current;
    if (!el || !layout || !layout.nodes.length) return;
    setViewport(computeFitViewport(layout, el.clientWidth, el.clientHeight));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitRequest]);

  // Focus specific node on demand
  useEffect(() => {
    if (!focusRequest?.nodeId) return;
    focusNode(focusRequest.nodeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const zoomAt = useCallback(
    (nextZoom: number, anchorX?: number, anchorY?: number) => {
      const el = containerRef.current;
      if (!el) return;
      const cx = anchorX ?? el.clientWidth * 0.5;
      const cy = anchorY ?? el.clientHeight * 0.5;
      setViewport((prev) => {
        const clampedZ = clampZoom(nextZoom);
        const worldX = (cx - prev.panX) / prev.zoom;
        const worldY = (cy - prev.panY) / prev.zoom;
        const rawPanX = cx - worldX * clampedZ;
        const rawPanY = cy - worldY * clampedZ;
        const clamped = clampPan(rawPanX, rawPanY, clampedZ);
        return { panX: clamped.panX, panY: clamped.panY, zoom: clampedZ };
      });
    },
    [clampPan],
  );

  // Wheel handler registered non-passive so Ctrl+Wheel prevents browser zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!layout || !layout.nodes.length) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        zoomAt(viewport.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        const dx = e.shiftKey ? e.deltaY : e.deltaX;
        const dy = e.shiftKey ? 0 : e.deltaY;
        setViewport((prev) => {
          const clamped = clampPan(prev.panX - dx, prev.panY - dy, prev.zoom);
          return { ...prev, panX: clamped.panX, panY: clamped.panY };
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [layout, viewport.zoom, zoomAt, clampPan]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.node-card, .node-step-more, .canvas-floating-bar, .empty-state')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: viewport.panX,
      origPanY: viewport.panY,
      moved: false,
    };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) st.moved = true;
    setViewport((prev) => {
      const clamped = clampPan(st.origPanX + dx, st.origPanY + dy, prev.zoom);
      return { ...prev, panX: clamped.panX, panY: clamped.panY };
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  const gridStyle = useMemo<React.CSSProperties>(() => {
    const step = Math.max(12, Math.round(24 * viewport.zoom));
    return {
      backgroundImage: `radial-gradient(circle, var(--grid-dot) 1px, transparent 1px)`,
      backgroundSize: `${step}px ${step}px`,
      backgroundPosition: `${viewport.panX % step}px ${viewport.panY % step}px`,
    };
  }, [viewport.panX, viewport.panY, viewport.zoom]);

  const nodes = layout?.nodes ?? [];
  const busLines = layout?.busLines ?? [];
  const vw = canvasSize.width || 2000;
  const vh = canvasSize.height || 1400;
  const z = viewport.zoom;

  const visibleLines = useMemo(() => {
    if (!busLines.length) return [];
    const out: Array<{
      bl: BusLine;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      idx: number;
    }> = [];
    for (let i = 0; i < busLines.length; i++) {
      const bl = busLines[i];
      const x1 = snapCoord(viewport.panX + bl.x1 * z);
      const y1 = snapCoord(viewport.panY + bl.y1 * z);
      const x2 = snapCoord(viewport.panX + bl.x2 * z);
      const y2 = snapCoord(viewport.panY + bl.y2 * z);
      if (
        Math.max(x1, x2) < -CULL_MARGIN ||
        Math.min(x1, x2) > vw + CULL_MARGIN ||
        Math.max(y1, y2) < -CULL_MARGIN ||
        Math.min(y1, y2) > vh + CULL_MARGIN
      ) {
        continue;
      }
      out.push({ bl, x1, y1, x2, y2, idx: i });
    }
    return out;
  }, [busLines, viewport.panX, viewport.panY, z, vw, vh]);

  const visibleNodes = useMemo(() => {
    if (!nodes.length) return [];
    const out: Array<{
      pn: PositionedNode;
      left: number;
      top: number;
      width: number;
      height: number;
    }> = [];
    for (let i = 0; i < nodes.length; i++) {
      const pn = nodes[i];
      const left = Math.round(viewport.panX + pn.x * z);
      const top = Math.round(viewport.panY + pn.y * z);
      const width = Math.round(pn.width * z);
      const height = Math.round(pn.height * z);
      if (
        left + width < -CULL_MARGIN ||
        left > vw + CULL_MARGIN ||
        top + height < -CULL_MARGIN ||
        top > vh + CULL_MARGIN
      ) {
        continue;
      }
      out.push({ pn, left, top, width, height });
    }
    return out;
  }, [nodes, viewport.panX, viewport.panY, z, vw, vh]);

  return (
    <div
      ref={containerRef}
      className={`canvas-shell${dragging ? ' dragging' : ''}`}
      style={{ ...gridStyle, '--z': z } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {nodes.length === 0 ? (
        <div className="empty-state">
          <h3>{m.emptyTitle}</h3>
          <p>{m.emptyDescription}</p>
          <button className="chip-btn primary" onClick={onScanNow}>
            {m.emptyAction}
          </button>
        </div>
      ) : (
        <>
          <svg
            className="canvas-edges"
            width={canvasSize.width || '100%'}
            height={canvasSize.height || '100%'}
          >
            {visibleLines.map(({ bl, x1, y1, x2, y2, idx }) => {
              const active =
                (selectedNodeId !== '' &&
                  (bl.ownerId === selectedNodeId || bl.targetId === selectedNodeId)) ||
                (hoveredNodeId !== '' &&
                  (bl.ownerId === hoveredNodeId || bl.targetId === hoveredNodeId));
              const { color, width } = edgeColor(bl, active, z);
              const aw = Math.max(3.5, 4.5 * z);
              const ah = Math.max(4.0, 5.2 * z);
              const dotR = Math.max(2.2, 2.8 * z);
              return (
                <g key={idx}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={color}
                    strokeWidth={width}
                    strokeLinecap="round"
                  />
                  {bl.arrow &&
                    z >= 0.42 &&
                    (bl.kind === 'SPINE' ? (
                      <polyline
                        points={`${x2 - aw},${y2 - ah - 1.5} ${x2},${y2 - 1.5} ${x2 + aw},${y2 - ah - 1.5}`}
                        fill="none"
                        stroke={color}
                        strokeWidth={width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <circle cx={x2} cy={y2} r={dotR} fill={color} />
                    ))}
                </g>
              );
            })}
          </svg>

          {visibleNodes.map(({ pn, left, top, width, height }) => (
            <NodeCard
              key={pn.node.nodeId}
              pn={pn}
              left={left}
              top={top}
              width={width}
              height={height}
              zoom={z}
              selected={pn.node.nodeId === selectedNodeId}
              messages={m}
              onSelect={() => onSelectNode(pn.node.nodeId)}
              onToggleCollapse={() => onToggleCollapse(pn.node.nodeId)}
              onToggleFullSteps={() => onToggleFullSteps(pn.node.parentNodeId)}
              onHover={(enter) => setHoveredNodeId(enter ? pn.node.nodeId : '')}
            />
          ))}

          <div className="canvas-floating-bar">
            <button
              className="float-btn"
              title={m.zoomOut}
              onClick={() => zoomAt(viewport.zoom / 1.2)}
            >
              −
            </button>
            <button
              className="float-btn"
              title={m.zoomReset}
              onClick={() => zoomAt(1)}
            >
              {Math.round(viewport.zoom * 100)}%
            </button>
            <button
              className="float-btn"
              title={m.zoomIn}
              onClick={() => zoomAt(viewport.zoom * 1.2)}
            >
              +
            </button>
            <div className="float-sep" />
            <button
              className="float-btn"
              title={m.fitGraph}
              onClick={() => {
                const el = containerRef.current;
                if (el && layout) {
                  setViewport(computeFitViewport(layout, el.clientWidth, el.clientHeight));
                }
              }}
            >
              {m.fitGraph}
            </button>
            <button
              className="float-btn"
              title={m.focusRoot}
              onClick={() => {
                if (rootNodeId) focusNode(rootNodeId);
              }}
            >
              {m.focusRoot}
            </button>
            <div className="float-sep" />
            <button className="float-btn" title={m.expandAll} onClick={onExpandAll}>
              {m.expandAll}
            </button>
            <button className="float-btn" title={m.collapseBranches} onClick={onSmartFold}>
              {m.collapseBranches}
            </button>
            <button
              className={`float-btn${reverseTurns ? ' active' : ''}`}
              onClick={onToggleOrder}
            >
              {reverseTurns ? m.orderNewestFirst : m.orderOldestFirst}
            </button>
            <div className="float-sep" />
            <button
              className={`float-btn${fullscreen ? ' active' : ''}`}
              onClick={onToggleFullscreen}
            >
              {fullscreen ? m.exitFullscreen : m.fullscreen}
            </button>
          </div>

          <div className="canvas-hint">{m.canvasHint}</div>
        </>
      )}
    </div>
  );
};

interface NodeCardProps {
  pn: PositionedNode;
  left: number;
  top: number;
  width: number;
  height: number;
  zoom: number;
  selected: boolean;
  messages: Messages;
  onSelect: () => void;
  onToggleCollapse: () => void;
  onToggleFullSteps: () => void;
  onHover: (enter: boolean) => void;
}

const NodeCard: React.FC<NodeCardProps> = React.memo(
  ({
    pn,
    left,
    top,
    width,
    height,
    zoom,
    selected,
    messages: m,
    onSelect,
    onToggleCollapse,
    onToggleFullSteps,
    onHover,
  }) => {
    const node = pn.node;

    if (node.kind === 'STEP_MORE') {
      return (
        <button
          className="node-step-more"
          title={node.plainExplanation}
          style={{ left, top, width, height }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFullSteps();
          }}
        >
          {node.title}
        </button>
      );
    }

    const accent = nodeAccent(node);
    const failed = isNodeFailed(node);
    const running = node.status === 'RUNNING';
    const dur = formatDuration(node.durationMs);
    const totalTokens = node.inputTokens + node.outputTokens;
    const badgeText =
      node.badgeLabel ||
      (node.kind === 'SESSION' && node.delegationDepth > 0 ? m.badgeSubagent : '');

    return (
      <div
        className={`node-card kind-${node.kind}${selected ? ' selected' : ''}${failed ? ' failed' : ''}`}
        title={node.plainExplanation || node.title}
        style={
          {
            left,
            top,
            width,
            height,
            '--node-accent': accent,
          } as React.CSSProperties
        }
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onMouseEnter={() => onHover(true)}
        onMouseLeave={() => onHover(false)}
      >
        <div className="node-stripe" style={{ background: accent }} />

        <div className="node-header">
          {running && <span className="pulse-dot" />}
          {badgeText && (
            <span
              className="node-badge"
              style={{
                background: `${accent}24`,
                color: accent,
              }}
            >
              {badgeText}
            </span>
          )}
          <span className="node-title">{node.title}</span>
        </div>

        {(node.subtitle || node.promptText) && height >= 46 && (
          <div className="node-subtitle">{node.subtitle || node.promptText}</div>
        )}

        {height >= 34 && (
          <div
            className="node-footer"
            style={{ paddingRight: pn.childCount > 0 ? Math.round(40 * zoom) : 0 }}
          >
            <span className="node-footer-digest">
              {node.kind === 'SESSION'
                ? `${node.turnCount}T · ${node.stepCount}S${node.subagentCount > 0 ? ` · ${node.subagentCount} sub` : ''}`
                : node.actionDigest || node.toolName || ''}
            </span>
            {dur && <span className="node-pill">{dur}</span>}
            {node.hasUsage && totalTokens > 0 && (
              <span className="node-pill">{formatTokens(totalTokens)} tok</span>
            )}
            {failed && (
              <span
                className="node-pill"
                style={{ color: '#ef4444', background: 'rgba(239,68,68,0.14)' }}
              >
                {node.exitCode !== null && node.exitCode !== undefined
                  ? `exit ${node.exitCode}`
                  : m.statusFailed}
              </span>
            )}
          </div>
        )}

        {pn.childCount > 0 && (
          <button
            className="branch-toggle-btn"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse();
            }}
          >
            {pn.collapsed ? `+${pn.descendantCount}` : '▾'}
          </button>
        )}
      </div>
    );
  },
);
