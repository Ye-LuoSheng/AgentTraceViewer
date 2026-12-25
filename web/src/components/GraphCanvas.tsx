import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  Crosshair,
  Expand,
  FoldVertical,
  Loader2,
  Maximize2,
  Radio,
  Search,
  Shrink,
  UnfoldVertical,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLiveNow } from '../hooks/useLiveNow';
import type { Messages } from '../i18n';
import {
  ToolCategory,
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  type BusLine,
  type GraphFilterState,
  type GraphLayout,
  type GraphNode,
  type PositionedNode,
  type ToolCategoryValue,
} from '../types';
import { NodeIcon } from './NodeIcon';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.2;
const CULL_MARGIN = 48;
const MINIMAP_W = 168;
const MINIMAP_H = 112;

interface GraphCanvasProps {
  layout: GraphLayout | null;
  rootNodeId: string;
  selectedNodeId: string;
  reverseTurns: boolean;
  fullscreen: boolean;
  filter: GraphFilterState;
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
  onChangeFilter: (patch: Partial<GraphFilterState>) => void;
  onToggleCategory: (category: ToolCategoryValue) => void;
  onClearFilter: () => void;
  onScanNow: () => void;
}

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function computeReadingViewport() {
  return { panX: 24, panY: 54, zoom: 1 };
}

function computeFitViewport(layout: GraphLayout, vw: number, vh: number) {
  if (!layout.nodes.length || vw <= 20 || vh <= 20) {
    return computeReadingViewport();
  }
  const padTop = 54;
  const pad = 28;
  const zx = (vw - pad * 2) / Math.max(layout.width, 1);
  const zy = (vh - padTop - pad) / Math.max(layout.height, 1);
  const zoom = clampZoom(Math.min(zx, zy, 1.05));
  const panX = Math.round((vw - layout.width * zoom) * 0.5);
  const panY = Math.round(Math.max(padTop, (vh - layout.height * zoom) * 0.5));
  return { panX, panY, zoom };
}

function edgeColor(
  line: BusLine,
  active: boolean,
  dimmed: boolean,
  zoom: number,
): { color: string; width: number; opacity: number } {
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
  return { color, width: Math.min(width, 3.0), opacity: dimmed && !active ? 0.2 : 1 };
}

function snapCoord(v: number): number {
  return Math.round(v) + 0.5;
}

function matchesFilter(node: GraphNode, filter: GraphFilterState): boolean {
  if (node.kind === 'STEP_MORE') return false;
  if (filter.failedOnly && !isNodeFailed(node)) return false;
  if (filter.category !== null) {
    if (filter.category === ToolCategory.FileRead) {
      if (node.category !== ToolCategory.FileRead && node.category !== ToolCategory.Search) {
        return false;
      }
    } else if (filter.category === ToolCategory.Subagent) {
      if (
        node.category !== ToolCategory.Subagent &&
        !(node.kind === 'SESSION' && node.delegationDepth > 0)
      ) {
        return false;
      }
    } else if (node.category !== filter.category) {
      return false;
    }
  }
  const kw = filter.keyword.trim().toLowerCase();
  if (kw) {
    const hay = `${node.title} ${node.subtitle} ${node.promptText} ${node.actionDigest} ${node.toolName} ${node.targetPath}`.toLowerCase();
    if (!hay.includes(kw)) return false;
  }
  return true;
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  layout,
  rootNodeId,
  selectedNodeId,
  reverseTurns,
  fullscreen,
  filter,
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
  onChangeFilter,
  onToggleCategory,
  onClearFilter,
  onScanNow,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState(() => computeReadingViewport());
  const [hoveredNodeId, setHoveredNodeId] = useState('');
  const [dragging, setDragging] = useState(false);
  const [showHint, setShowHint] = useState(true);
  const [followLive, setFollowLive] = useState(true);
  const [enteringIds, setEnteringIds] = useState<Set<string>>(() => new Set());
  const [flashMap, setFlashMap] = useState<Record<string, 'success' | 'fail'>>({});

  const prevStatusRef = useRef<Map<string, string>>(new Map());
  const prevSessionRootRef = useRef('');
  const lastFollowedNodeRef = useRef('');
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  const hasFilter = Boolean(filter.keyword.trim() || filter.failedOnly || filter.category !== null);

  const nodes = layout?.nodes ?? [];
  const busLines = layout?.busLines ?? [];

  // Derive live running paths & accents
  const {
    hasRunning,
    liveNodeIds,
    livePathSet,
    liveParentSet,
    targetAccentById,
    latestRunningNodeId,
    runningStepNumByTurn,
  } = useMemo(() => {
    const runningIds = new Set<string>();
    const pathSet = new Set<string>();
    const parentSet = new Set<string>();
    const accentById = new Map<string, string>();
    const parentById = new Map<string, string>();
    const stepByTurn = new Map<string, number>();

    let latestTool = '';
    let latestTurn = '';
    for (const pn of nodes) {
      const n = pn.node;
      accentById.set(n.nodeId, nodeAccent(n));
      if (n.parentNodeId) parentById.set(n.nodeId, n.parentNodeId);
      if (n.status === 'RUNNING') {
        runningIds.add(n.nodeId);
        if (n.kind === 'TOOL' || n.kind === 'SERVER_OP') {
          latestTool = n.nodeId;
          if (n.parentNodeId) {
            const cur = stepByTurn.get(n.parentNodeId) ?? 0;
            if (n.stepNumber > cur) stepByTurn.set(n.parentNodeId, n.stepNumber);
          }
        } else if (n.kind === 'TURN') {
          latestTurn = n.nodeId;
        }
      }
    }

    // Walk ancestors of every running node so root -> turn -> step path animates continuously
    for (const id of runningIds) {
      let cur: string | undefined = id;
      let guard = 0;
      while (cur && guard < 16) {
        pathSet.add(cur);
        const parent = parentById.get(cur);
        if (parent) parentSet.add(parent);
        cur = parent;
        guard++;
      }
    }

    return {
      hasRunning: runningIds.size > 0,
      liveNodeIds: runningIds,
      livePathSet: pathSet,
      liveParentSet: parentSet,
      targetAccentById: accentById,
      latestRunningNodeId: latestTool || latestTurn || '',
      runningStepNumByTurn: stepByTurn,
    };
  }, [nodes]);

  const nowMs = useLiveNow(hasRunning);

  // Track newly entered nodes & RUNNING -> SUCCESS/FAILED completion flashes
  useEffect(() => {
    if (!nodes.length) return;
    if (prevSessionRootRef.current !== rootNodeId) {
      prevSessionRootRef.current = rootNodeId;
      const seed = new Map<string, string>();
      for (const pn of nodes) seed.set(pn.node.nodeId, pn.node.status);
      prevStatusRef.current = seed;
      lastFollowedNodeRef.current = '';
      setEnteringIds(new Set());
      setFlashMap({});
      return;
    }

    const prev = prevStatusRef.current;
    const nextMap = new Map<string, string>();
    const newlyAdded: string[] = [];
    const flashed: Record<string, 'success' | 'fail'> = {};

    for (const pn of nodes) {
      const id = pn.node.nodeId;
      const status = pn.node.status;
      nextMap.set(id, status);
      const oldStatus = prev.get(id);
      if (oldStatus === undefined && pn.node.kind !== 'STEP_MORE') {
        newlyAdded.push(id);
      } else if (oldStatus === 'RUNNING' && status !== 'RUNNING') {
        flashed[id] = isNodeFailed(pn.node) ? 'fail' : 'success';
      }
    }
    prevStatusRef.current = nextMap;

    let enterTimer: number | undefined;
    let flashTimer: number | undefined;
    if (newlyAdded.length > 0 && newlyAdded.length <= 12) {
      setEnteringIds(new Set(newlyAdded));
      enterTimer = window.setTimeout(() => setEnteringIds(new Set()), 360);
    }
    const flashKeys = Object.keys(flashed);
    if (flashKeys.length > 0) {
      setFlashMap((cur) => ({ ...cur, ...flashed }));
      flashTimer = window.setTimeout(() => {
        setFlashMap((cur) => {
          const copy = { ...cur };
          for (const k of flashKeys) delete copy[k];
          return copy;
        });
      }, 900);
    }
    return () => {
      if (enterTimer) window.clearTimeout(enterTimer);
      if (flashTimer) window.clearTimeout(flashTimer);
    };
  }, [nodes, rootNodeId]);

  // Auto-hide interaction hint after 6 seconds
  useEffect(() => {
    if (!showHint) return;
    const t = window.setTimeout(() => setShowHint(false), 6000);
    return () => window.clearTimeout(t);
  }, [showHint]);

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
      const marginY = Math.max(70, vh * 0.22);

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
        const clamped = clampPan(vw * 0.48 - cx * z, vh * 0.42 - cy * z, z);
        return { panX: clamped.panX, panY: clamped.panY, zoom: z };
      });
    },
    [layout, clampPan],
  );

  // Auto-follow camera when enabled and active running step changes
  useEffect(() => {
    if (!followLive || !hasRunning || !latestRunningNodeId) return;
    if (lastFollowedNodeRef.current === latestRunningNodeId) return;
    lastFollowedNodeRef.current = latestRunningNodeId;
    focusNode(latestRunningNodeId);
  }, [followLive, hasRunning, latestRunningNodeId, focusNode]);

  // Reset to 100% reading viewport when switching sessions
  useEffect(() => {
    setViewport(computeReadingViewport());
  }, [resetViewRequest]);

  // Fit entire graph only on explicit request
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
        const clamped = clampPan(cx - worldX * clampedZ, cy - worldY * clampedZ, clampedZ);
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
      if (showHint) setShowHint(false);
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
  }, [layout, viewport.zoom, zoomAt, clampPan, showHint]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        '.node-card, .node-step-more, .canvas-floating-bar, .canvas-filter-bar, .minimap-card, .empty-state, .canvas-hint',
      )
    ) {
      return;
    }
    if (showHint) setShowHint(false);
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
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      if (!st.moved && followLive && hasRunning) {
        // Pause auto-follow as soon as the user manually pans the canvas
        setFollowLive(false);
      }
      st.moved = true;
    }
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

  const vw = canvasSize.width || 2000;
  const vh = canvasSize.height || 1400;
  const z = viewport.zoom;
  const lod: 'full' | 'compact' | 'block' = z >= 0.9 ? 'full' : z >= 0.6 ? 'compact' : 'block';

  const { matchedSet, matchCount, realNodeCount } = useMemo(() => {
    if (!hasFilter) {
      return { matchedSet: null as Set<string> | null, matchCount: 0, realNodeCount: nodes.length };
    }
    const s = new Set<string>();
    let real = 0;
    for (const pn of nodes) {
      if (pn.node.kind === 'STEP_MORE') continue;
      real++;
      if (matchesFilter(pn.node, filter)) {
        s.add(pn.node.nodeId);
      }
    }
    return { matchedSet: s, matchCount: s.size, realNodeCount: real };
  }, [nodes, hasFilter, filter]);

  const gridStyle = useMemo<React.CSSProperties>(() => {
    const step = Math.max(12, Math.round(24 * z));
    return {
      backgroundImage: `radial-gradient(circle, var(--grid-dot) 1px, transparent 1px)`,
      backgroundSize: `${step}px ${step}px`,
      backgroundPosition: `${viewport.panX % step}px ${viewport.panY % step}px`,
    };
  }, [viewport.panX, viewport.panY, z]);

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

  // Minimap geometry
  const minimap = useMemo(() => {
    if (!layout || !nodes.length || canvasSize.width < 320 || canvasSize.height < 220) {
      return null;
    }
    const worldW = Math.max(layout.width, 1);
    const worldH = Math.max(layout.height, 1);
    const scale = Math.min((MINIMAP_W - 12) / worldW, (MINIMAP_H - 12) / worldH);
    const offsetX = (MINIMAP_W - worldW * scale) * 0.5;
    const offsetY = (MINIMAP_H - worldH * scale) * 0.5;
    const viewX = offsetX + (-viewport.panX / z) * scale;
    const viewY = offsetY + (-viewport.panY / z) * scale;
    const viewW = (canvasSize.width / z) * scale;
    const viewH = (canvasSize.height / z) * scale;
    return { scale, offsetX, offsetY, viewX, viewY, viewW, viewH };
  }, [layout, nodes.length, canvasSize, viewport.panX, viewport.panY, z]);

  const jumpFromMinimap = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!minimap || !layout) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const worldX = (mx - minimap.offsetX) / minimap.scale;
    const worldY = (my - minimap.offsetY) / minimap.scale;
    setViewport((prev) => {
      const clamped = clampPan(
        canvasSize.width * 0.5 - worldX * prev.zoom,
        canvasSize.height * 0.5 - worldY * prev.zoom,
        prev.zoom,
      );
      return { ...prev, panX: clamped.panX, panY: clamped.panY };
    });
  };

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
              const dimmed =
                matchedSet !== null &&
                !matchedSet.has(bl.ownerId) &&
                !matchedSet.has(bl.targetId);

              const isLiveEdge =
                lod !== 'block' &&
                hasRunning &&
                ((bl.targetId !== '' && livePathSet.has(bl.targetId)) ||
                  (bl.targetId === '' && liveParentSet.has(bl.ownerId)));
              const flowColor =
                (bl.targetId && targetAccentById.get(bl.targetId)) ||
                (bl.kind === 'SPAWN' ? '#a855f7' : '#3b82f6');

              const { color, width, opacity } = edgeColor(bl, active, dimmed, z);
              const aw = Math.max(3.5, 4.5 * z);
              const ah = Math.max(4.0, 5.2 * z);
              const dotR = Math.max(2.2, 2.8 * z);
              const segLen = Math.hypot(x2 - x1, y2 - y1);
              return (
                <g key={idx} opacity={opacity}>
                  {isLiveEdge && (
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={flowColor}
                      strokeWidth={width + 3}
                      strokeOpacity={0.18}
                      strokeLinecap="round"
                    />
                  )}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={isLiveEdge ? flowColor : color}
                    strokeWidth={isLiveEdge ? Math.max(width, 2) : width}
                    strokeLinecap="round"
                  />
                  {isLiveEdge && (
                    <line
                      className="edge-flow-dash"
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#ffffff"
                      strokeOpacity={0.78}
                      strokeWidth={Math.max(1.2, width * 0.72)}
                      strokeDasharray="6 6"
                      strokeLinecap="round"
                    />
                  )}
                  {isLiveEdge && segLen >= 18 && bl.targetId !== '' && (
                    <circle r={Math.max(2.8, 3.4 * z)} fill={flowColor}>
                      <animateMotion
                        dur="1.15s"
                        repeatCount="indefinite"
                        path={`M ${x1} ${y1} L ${x2} ${y2}`}
                      />
                    </circle>
                  )}
                  {bl.arrow &&
                    z >= 0.42 &&
                    (bl.kind === 'SPINE' ? (
                      <polyline
                        points={`${x2 - aw},${y2 - ah - 1.5} ${x2},${y2 - 1.5} ${x2 + aw},${y2 - ah - 1.5}`}
                        fill="none"
                        stroke={isLiveEdge ? flowColor : color}
                        strokeWidth={width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <circle cx={x2} cy={y2} r={dotR} fill={isLiveEdge ? flowColor : color} />
                    ))}
                </g>
              );
            })}
          </svg>

          {visibleNodes.map(({ pn, left, top, width, height }) => {
            const matched = matchedSet === null || matchedSet.has(pn.node.nodeId);
            const highlighted = matchedSet !== null && matchedSet.has(pn.node.nodeId);
            return (
              <NodeCard
                key={pn.node.nodeId}
                pn={pn}
                left={left}
                top={top}
                width={width}
                height={height}
                lod={lod}
                nowMs={nowMs}
                runningStepNum={runningStepNumByTurn.get(pn.node.nodeId) ?? 0}
                selected={pn.node.nodeId === selectedNodeId}
                dimmed={matchedSet !== null && !matched}
                highlighted={highlighted}
                entering={enteringIds.has(pn.node.nodeId)}
                flash={flashMap[pn.node.nodeId]}
                messages={m}
                onSelect={() => onSelectNode(pn.node.nodeId)}
                onToggleCollapse={() => onToggleCollapse(pn.node.nodeId)}
                onToggleFullSteps={() => onToggleFullSteps(pn.node.parentNodeId)}
                onHover={(enter) => setHoveredNodeId(enter ? pn.node.nodeId : '')}
              />
            );
          })}

          {/* In-graph search & semantic filter bar (top-left) */}
          <div className="canvas-filter-bar">
            <div className="canvas-search">
              <Search size={12} className="canvas-search-icon" />
              <input
                value={filter.keyword}
                onChange={(e) => onChangeFilter({ keyword: e.target.value })}
                placeholder={m.graphSearchPlaceholder}
              />
              {filter.keyword && (
                <button
                  type="button"
                  className="canvas-search-clear"
                  onClick={() => onChangeFilter({ keyword: '' })}
                >
                  <X size={11} />
                </button>
              )}
            </div>
            <button
              type="button"
              className={`mini-filter-pill danger${filter.failedOnly ? ' active' : ''}`}
              onClick={() => onChangeFilter({ failedOnly: !filter.failedOnly })}
            >
              {m.filterFailedOnly}
            </button>
            <button
              type="button"
              className={`mini-filter-pill${filter.category === ToolCategory.Command ? ' active' : ''}`}
              onClick={() => onToggleCategory(ToolCategory.Command)}
            >
              {m.filterCatCmd}
            </button>
            <button
              type="button"
              className={`mini-filter-pill${filter.category === ToolCategory.FileWrite ? ' active' : ''}`}
              onClick={() => onToggleCategory(ToolCategory.FileWrite)}
            >
              {m.filterCatWrite}
            </button>
            <button
              type="button"
              className={`mini-filter-pill${filter.category === ToolCategory.FileRead ? ' active' : ''}`}
              onClick={() => onToggleCategory(ToolCategory.FileRead)}
            >
              {m.filterCatRead}
            </button>
            <button
              type="button"
              className={`mini-filter-pill${filter.category === ToolCategory.Subagent ? ' active' : ''}`}
              onClick={() => onToggleCategory(ToolCategory.Subagent)}
            >
              {m.filterCatSubagent}
            </button>
            {hasFilter && (
              <>
                <span className="filter-match-count">
                  {m.matchCount(matchCount, realNodeCount)}
                </span>
                <button
                  type="button"
                  className="mini-filter-clear"
                  title={m.clearFilters}
                  onClick={onClearFilter}
                >
                  <X size={11} />
                </button>
              </>
            )}
          </div>

          {/* Compact icon-only floating controls (top-right) */}
          <div className="canvas-floating-bar">
            {hasRunning && (
              <>
                <button
                  className={`float-btn${followLive ? ' follow-active' : ''}`}
                  title={followLive ? m.followLiveOn : m.followLive}
                  onClick={() => {
                    const next = !followLive;
                    setFollowLive(next);
                    if (next && latestRunningNodeId) {
                      focusNode(latestRunningNodeId);
                    }
                  }}
                >
                  <Radio size={14} />
                </button>
                <div className="float-sep" />
              </>
            )}
            <button
              className="float-btn"
              title={m.zoomOut}
              onClick={() => zoomAt(viewport.zoom / 1.2)}
            >
              <ZoomOut size={14} />
            </button>
            <button
              className="float-btn float-zoom-label"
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
              <ZoomIn size={14} />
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
              <Maximize2 size={14} />
            </button>
            <button
              className="float-btn"
              title={m.focusRoot}
              onClick={() => {
                if (rootNodeId) focusNode(rootNodeId);
              }}
            >
              <Crosshair size={14} />
            </button>
            <div className="float-sep" />
            <button className="float-btn" title={m.expandAll} onClick={onExpandAll}>
              <UnfoldVertical size={14} />
            </button>
            <button className="float-btn" title={m.collapseBranches} onClick={onSmartFold}>
              <FoldVertical size={14} />
            </button>
            <button
              className={`float-btn${reverseTurns ? ' active' : ''}`}
              title={reverseTurns ? m.orderNewestFirst : m.orderOldestFirst}
              onClick={onToggleOrder}
            >
              <ArrowUpDown size={14} />
            </button>
            <div className="float-sep" />
            <button
              className={`float-btn${fullscreen ? ' active' : ''}`}
              title={fullscreen ? m.exitFullscreen : m.fullscreen}
              onClick={onToggleFullscreen}
            >
              {fullscreen ? <Shrink size={14} /> : <Expand size={14} />}
            </button>
          </div>

          {showHint && (
            <div className="canvas-hint">
              <span>{m.canvasHint}</span>
              <button
                type="button"
                className="canvas-hint-close"
                onClick={() => setShowHint(false)}
              >
                <X size={11} />
              </button>
            </div>
          )}

          {minimap && (
            <div className="minimap-card" title={m.minimapLabel}>
              <svg width={MINIMAP_W} height={MINIMAP_H} onClick={jumpFromMinimap}>
                {nodes.map((pn) => {
                  if (pn.node.kind === 'STEP_MORE') return null;
                  const acc = nodeAccent(pn.node);
                  const isRun = liveNodeIds.has(pn.node.nodeId);
                  const dimmed = matchedSet !== null && !matchedSet.has(pn.node.nodeId);
                  return (
                    <rect
                      key={pn.node.nodeId}
                      className={isRun ? 'minimap-running' : undefined}
                      x={minimap.offsetX + pn.x * minimap.scale}
                      y={minimap.offsetY + pn.y * minimap.scale}
                      width={Math.max(2, pn.width * minimap.scale)}
                      height={Math.max(2, pn.height * minimap.scale)}
                      rx={1.2}
                      fill={acc}
                      opacity={isRun ? 1 : dimmed ? 0.18 : 0.72}
                    />
                  );
                })}
                <rect
                  x={minimap.viewX}
                  y={minimap.viewY}
                  width={Math.max(8, minimap.viewW)}
                  height={Math.max(8, minimap.viewH)}
                  rx={2}
                  fill="rgba(59,130,246,0.14)"
                  stroke="#3b82f6"
                  strokeWidth={1.3}
                />
              </svg>
            </div>
          )}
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
  lod: 'full' | 'compact' | 'block';
  nowMs: number;
  runningStepNum: number;
  selected: boolean;
  dimmed: boolean;
  highlighted: boolean;
  entering: boolean;
  flash?: 'success' | 'fail';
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
    lod,
    nowMs,
    runningStepNum,
    selected,
    dimmed,
    highlighted,
    entering,
    flash,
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
          style={{ left, top, width, height, opacity: dimmed ? 0.25 : 1 }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFullSteps();
          }}
        >
          {lod === 'block' ? `+${Math.abs(node.hiddenStepCount)}` : node.title}
        </button>
      );
    }

    const accent = nodeAccent(node);
    const failed = isNodeFailed(node);
    const running = node.status === 'RUNNING';
    const extraCls = `${running ? ' is-running' : ''}${entering ? ' node-enter' : ''}${flash === 'success' ? ' flash-success' : flash === 'fail' ? ' flash-fail' : ''}`;

    // Block LOD (<60%): clean structural color block
    if (lod === 'block') {
      return (
        <div
          className={`node-card lod-block kind-${node.kind}${selected ? ' selected' : ''}${failed ? ' failed' : ''}${highlighted ? ' highlighted' : ''}${dimmed ? ' dimmed' : ''}${extraCls}`}
          title={node.title}
          style={
            {
              left,
              top,
              width,
              height,
              '--node-accent': accent,
              background: `${accent}24`,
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
          {running && <span className="pulse-dot" style={{ marginLeft: 4 }} />}
        </div>
      );
    }

    const elapsedMs =
      running && node.startedAtMs > 0 ? Math.max(0, nowMs - node.startedAtMs) : node.durationMs;
    const dur = formatDuration(elapsedMs);
    const totalTokens = node.inputTokens + node.outputTokens;
    const iconOnlyFooter =
      node.kind === 'TURN' && running && runningStepNum > 0
        ? m.turnStepRunning(runningStepNum)
        : node.kind === 'SESSION'
          ? `${node.turnCount}T · ${node.stepCount}S${node.subagentCount > 0 ? ` · ${node.subagentCount} sub` : ''}`
          : node.actionDigest || '';

    // Compact LOD (60%-90%): icon + title + status dot + branch toggle only
    if (lod === 'compact') {
      return (
        <div
          className={`node-card lod-compact kind-${node.kind}${selected ? ' selected' : ''}${failed ? ' failed' : ''}${highlighted ? ' highlighted' : ''}${dimmed ? ' dimmed' : ''}${extraCls}`}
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
          <div className="node-header" style={{ paddingRight: pn.childCount > 0 ? 34 : 0 }}>
            <span className="node-icon-badge" style={{ background: `${accent}20`, color: accent }}>
              {running ? (
                <Loader2 size={12} className="spinning" />
              ) : (
                <NodeIcon node={node} size={13} />
              )}
            </span>
            <span className="node-title" style={{ fontSize: 12 }}>
              {node.title}
            </span>
            {failed && <span className="node-fail-dot" title={m.statusFailed} />}
          </div>
          {pn.childCount > 0 && (
            <button
              className="branch-toggle-btn"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse();
              }}
            >
              {pn.collapsed ? `+${pn.descendantCount}` : <ChevronDown size={11} />}
            </button>
          )}
        </div>
      );
    }

    // Full LOD (>=90%): deduplicated card with Lucide icon badge & live running feedback
    return (
      <div
        className={`node-card lod-full kind-${node.kind}${selected ? ' selected' : ''}${failed ? ' failed' : ''}${highlighted ? ' highlighted' : ''}${dimmed ? ' dimmed' : ''}${extraCls}`}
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
          <span className="node-icon-badge" style={{ background: `${accent}20`, color: accent }}>
            {running ? (
              <Loader2 size={12} className="spinning" />
            ) : (
              <NodeIcon node={node} size={13} />
            )}
          </span>
          <span className="node-title">{node.title}</span>
        </div>

        {(node.subtitle || node.promptText) && height >= 54 && (
          <div className="node-subtitle">{node.subtitle || node.promptText}</div>
        )}

        <div
          className="node-footer"
          style={{ paddingRight: pn.childCount > 0 ? 40 : 0 }}
        >
          <span className="node-footer-digest">{iconOnlyFooter}</span>
          {running ? (
            <span className="node-pill live">
              <Loader2 size={10} className="spinning" />
              {dur ? m.runningElapsed(dur) : m.statusRunning}
            </span>
          ) : (
            dur && <span className="node-pill">{dur}</span>
          )}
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

        {pn.childCount > 0 && (
          <button
            className="branch-toggle-btn"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse();
            }}
          >
            {pn.collapsed ? `+${pn.descendantCount}` : <ChevronDown size={11} />}
          </button>
        )}
      </div>
    );
  },
);
