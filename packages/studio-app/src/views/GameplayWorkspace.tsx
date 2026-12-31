import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CodeIcon,
  DiceIcon,
  FocusIcon,
  LoomGraphIcon,
  MinusIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
} from '@orbisloom/icons';
import {
  normalizeWorldGenConfig,
  type CollabSlotStateSummary,
  type DerivedWorldContext,
  type GameplayProcessCard,
  type LivePulseEvent,
  type RuntimeIntrospectionReport,
  type WorldGenConfig,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  FloatingToolbar,
  IconButton,
  Input,
  SegmentedControl,
  Slider,
  Switch,
  toast,
  ToolbarDivider,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useI18n } from '../i18n';
import { LoomWorkspace } from './LoomWorkspace';

export interface GameplayWorkspaceProps {
  connected: boolean;
  processes: GameplayProcessCard[];
  worldGen?: WorldGenConfig;
  context: DerivedWorldContext | null;
  runtime: RuntimeIntrospectionReport | null;
  livePulses: LivePulseEvent[];
  collabSlots?: CollabSlotStateSummary[];
  initialFocusProcessId?: string | null;
  onCreateProcess: (rawIdea: string) => void;
  onAnswerQuestions: (id: string, opts: { answers?: Record<string, string>; acceptRecommended?: boolean }) => void;
  onToggleProcess: (card: GameplayProcessCard, enabled: boolean) => void;
  onUpdateParam: (card: GameplayProcessCard, paramKey: string, value: number) => void;
  onDeleteProcess: (id: string) => void;
  onAskAiForProcess: (card: GameplayProcessCard, intent: 'clarify' | 'implement' | 'refresh') => void;
  onEmitTestPulse: (channel: string) => void;
  onRollWorldGenSeed: () => void;
  onSelectEntity: (entityId: string) => void;
  onOpenCode: (relPath?: string) => void;
  onOpenDirector?: () => void;
  onAuditionProposal?: (slot: string, proposalId: string) => void;
  onAdoptProposal?: (slot: string, proposalId: string) => void;
}

type GameplayViewMode = 'story' | 'graph' | 'brief';

interface CausalEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  allEvents: string[];
  kind: 'causal' | 'feedback' | 'data';
  feedbackRank: number;
}

interface PositionedNode {
  id: string;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'phase0' | 'process';
  card?: GameplayProcessCard;
}

const NODE_W = 220;
const NODE_H = 122;
const COL_GAP = 108;
const ROW_GAP = 28;
const LANE_PAD_X = 14;
const PAD_X = 36;
const PAD_Y = 58;
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1.65;

const STAGE_LABELS_ZH = ['开局与入口', '世界生成', '核心生产与建造', '聚落演进', '远航与挑战'];
const STAGE_LABELS_EN = ['Entry', 'World Gen', 'Core Production', 'Progression', 'Endgame & Events'];

/**
 * Pure topological stage layout for any game project:
 * Computes left-to-right stage swimlane columns directly from `triggers <-> emits`
 * causal edges and staggers loop-back feedback arcs so multiple loops never collide.
 */
function computeFlowLayout(
  processes: GameplayProcessCard[],
): {
  nodes: PositionedNode[];
  edges: CausalEdge[];
  colCount: number;
  colCounts: number[];
  laneHeight: number;
  canvasW: number;
  canvasH: number;
  upstreamOf: Map<string, Set<string>>;
  downstreamOf: Map<string, Set<string>>;
  disabledUpstreamOf: Set<string>;
} {
  const upstreamOf = new Map<string, Set<string>>();
  const downstreamOf = new Map<string, Set<string>>();
  const disabledUpstreamOf = new Set<string>();
  const rawEdges: Array<{ from: string; to: string; label: string; allEvents: string[] }> = [];

  for (const p of processes) {
    upstreamOf.set(p.id, new Set());
    downstreamOf.set(p.id, new Set());
  }

  for (const src of processes) {
    if (src.emits.length === 0) continue;
    for (const dst of processes) {
      if (src.id === dst.id) continue;
      const sharedEvents = src.emits.filter((ev) => dst.triggers.includes(ev));
      if (sharedEvents.length > 0) {
        downstreamOf.get(src.id)!.add(dst.id);
        upstreamOf.get(dst.id)!.add(src.id);
        if (!src.enabled) disabledUpstreamOf.add(dst.id);
        rawEdges.push({
          from: src.id,
          to: dst.id,
          label: sharedEvents[0],
          allEvents: sharedEvents,
        });
      }
    }
  }

  // Shortest-path BFS from causal roots gives clean stage progression even in cyclic game loops
  const depth = new Map<string, number>();
  const inDegree = new Map<string, number>(processes.map((p) => [p.id, upstreamOf.get(p.id)?.size ?? 0]));
  const roots = processes.filter((p) => (inDegree.get(p.id) ?? 0) === 0);
  const queue: string[] = [];

  if (roots.length > 0) {
    for (const r of roots) {
      depth.set(r.id, 0);
      queue.push(r.id);
    }
  } else if (processes.length > 0) {
    depth.set(processes[0].id, 0);
    queue.push(processes[0].id);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curD = depth.get(cur) ?? 0;
    for (const nxt of downstreamOf.get(cur) ?? []) {
      if (!depth.has(nxt)) {
        depth.set(nxt, Math.min(4, curD + 1));
        queue.push(nxt);
      }
    }
  }

  for (const p of processes) {
    if (!depth.has(p.id)) depth.set(p.id, 0);
  }

  // Group into stage columns
  const cols = new Map<number, PositionedNode[]>();
  for (const p of processes) {
    const col = depth.get(p.id) ?? 0;
    const list = cols.get(col) ?? [];
    list.push({
      id: p.id,
      col,
      row: list.length,
      x: 0,
      y: 0,
      width: NODE_W,
      height: NODE_H,
      kind: 'process',
      card: p,
    });
    cols.set(col, list);
  }

  const sortedColKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  const nodes: PositionedNode[] = [];
  const colCounts: number[] = [];
  let maxRows = 1;

  sortedColKeys.forEach((origCol, visualCol) => {
    const list = cols.get(origCol) ?? [];
    colCounts.push(list.length);
    maxRows = Math.max(maxRows, list.length);
    list.forEach((n, rowIdx) => {
      n.col = visualCol;
      n.row = rowIdx;
      n.x = PAD_X + visualCol * (NODE_W + COL_GAP);
      n.y = PAD_Y + rowIdx * (NODE_H + ROW_GAP);
      nodes.push(n);
    });
  });

  // Vertically center shorter columns relative to tallest column
  const totalInnerH = maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP;
  for (let c = 0; c < sortedColKeys.length; c++) {
    const colNodes = nodes.filter((n) => n.col === c);
    const colH = colNodes.length * NODE_H + Math.max(0, colNodes.length - 1) * ROW_GAP;
    const offsetY = Math.round((totalInnerH - colH) / 2);
    for (const n of colNodes) n.y += offsetY;
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edges: CausalEdge[] = [];
  let feedbackCount = 0;
  for (let i = 0; i < rawEdges.length; i++) {
    const e = rawEdges[i];
    const a = nodeById.get(e.from);
    const b = nodeById.get(e.to);
    if (!a || !b) continue;
    const isFeedback = b.col < a.col;
    const feedbackRank = isFeedback ? feedbackCount++ : 0;
    edges.push({
      id: `${e.from}->${e.to}-${i}`,
      from: e.from,
      to: e.to,
      label: e.label,
      allEvents: e.allEvents,
      kind: isFeedback ? 'feedback' : 'causal',
      feedbackRank,
    });
  }

  const colCount = Math.max(1, sortedColKeys.length);
  const laneHeight = totalInnerH + 64;
  const feedbackSpace = feedbackCount > 0 ? 52 + feedbackCount * 24 : 56;
  const canvasW = Math.max(680, PAD_X * 2 + colCount * NODE_W + Math.max(0, colCount - 1) * COL_GAP);
  const canvasH = Math.max(380, PAD_Y + totalInnerH + feedbackSpace);

  return { nodes, edges, colCount, colCounts, laneHeight, canvasW, canvasH, upstreamOf, downstreamOf, disabledUpstreamOf };
}

function buildEdgePath(
  from: PositionedNode,
  to: PositionedNode,
  edge: CausalEdge,
  maxNodeBottom: number,
): { d: string; labelX: number; labelY: number } {
  if (edge.kind === 'feedback') {
    const sx = from.x + from.width * 0.5;
    const sy = from.y + from.height;
    const tx = to.x + to.width * 0.5;
    const ty = to.y + to.height;
    // Stagger each feedback loop arc cleanly below all nodes so parallel loops never overlap
    const dip = Math.max(maxNodeBottom, sy, ty) + 34 + edge.feedbackRank * 26;
    return {
      d: `M ${sx} ${sy} C ${sx} ${dip}, ${tx} ${dip}, ${tx} ${ty}`,
      labelX: (sx + tx) / 2,
      labelY: dip - 6,
    };
  }
  if (Math.abs(from.x - to.x) < 40) {
    const goingDown = to.y > from.y;
    const sx = from.x + from.width * 0.5;
    const sy = goingDown ? from.y + from.height : from.y;
    const tx = to.x + to.width * 0.5;
    const ty = goingDown ? to.y : to.y + to.height;
    const bend = goingDown ? 32 : -32;
    return {
      d: `M ${sx} ${sy} C ${sx + bend} ${(sy + ty) / 2}, ${tx + bend} ${(sy + ty) / 2}, ${tx} ${ty}`,
      labelX: sx + bend * 0.82,
      labelY: (sy + ty) / 2,
    };
  }
  const goingRight = to.x >= from.x;
  const sx = goingRight ? from.x + from.width : from.x;
  const sy = from.y + from.height / 2;
  const tx = goingRight ? to.x : to.x + to.width;
  const ty = to.y + to.height / 2;
  const dx = Math.max(32, Math.abs(tx - sx) * 0.45) * (goingRight ? 1 : -1);
  return {
    d: `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`,
    labelX: (sx + tx) / 2,
    labelY: (sy + ty) / 2 - 10,
  };
}

/** Collects full transitive upstream and downstream causal chains for deep impact analysis. */
function collectTransitiveChain(
  startId: string,
  upstreamOf: Map<string, Set<string>>,
  downstreamOf: Map<string, Set<string>>,
): { up: Set<string>; down: Set<string> } {
  const up = new Set<string>();
  const down = new Set<string>();
  const qUp = [startId];
  while (qUp.length > 0) {
    const cur = qUp.shift()!;
    for (const prev of upstreamOf.get(cur) ?? []) {
      if (prev !== startId && !up.has(prev)) {
        up.add(prev);
        qUp.push(prev);
      }
    }
  }
  const qDown = [startId];
  while (qDown.length > 0) {
    const cur = qDown.shift()!;
    for (const nxt of downstreamOf.get(cur) ?? []) {
      if (nxt !== startId && !down.has(nxt)) {
        down.add(nxt);
        qDown.push(nxt);
      }
    }
  }
  return { up, down };
}

export const GameplayWorkspace = memo(function GameplayWorkspace({
  connected,
  processes,
  worldGen,
  context,
  runtime,
  livePulses,
  collabSlots = [],
  initialFocusProcessId = null,
  onCreateProcess,
  onAnswerQuestions,
  onToggleProcess,
  onUpdateParam,
  onDeleteProcess,
  onAskAiForProcess,
  onEmitTestPulse,
  onRollWorldGenSeed,
  onSelectEntity,
  onOpenCode,
  onOpenDirector,
  onAuditionProposal,
  onAdoptProposal,
}: GameplayWorkspaceProps) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const [viewMode, setViewMode] = useState<GameplayViewMode>('story');
  const [ideaDraft, setIdeaDraft] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialFocusProcessId);
  const [drawerDismissed, setDrawerDismissed] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [pinnedFocusId, setPinnedFocusId] = useState<string | null>(null);
  const [activeDataKey, setActiveDataKey] = useState<string | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);

  // Interactive Story Swimlane Canvas Camera (Pan + Zoom) & Draggable Node Offsets
  const [camera, setCamera] = useState<{ x: number; y: number; zoom: number }>({ x: 16, y: 12, zoom: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const [smoothCamera, setSmoothCamera] = useState(false);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const dragNodeRef = useRef<{
    id: string;
    moved: boolean;
    startX: number;
    startY: number;
    origDx: number;
    origDy: number;
  } | null>(null);
  const suppressNextCardClickRef = useRef(false);
  const hasAutoFittedRef = useRef(false);

  const wg = normalizeWorldGenConfig(worldGen);

  const activePulseChannels = useMemo(() => {
    const cutoff = Date.now() - 4000;
    const set = new Set<string>();
    for (const ev of livePulses) {
      if (ev.timestamp >= cutoff) set.add(ev.channel);
    }
    return set;
  }, [livePulses]);

  const layout = useMemo(() => computeFlowLayout(processes), [processes]);

  // Apply user's interactive drag offsets on top of topological layout
  const positionedNodes = useMemo(
    () =>
      layout.nodes.map((n) => {
        const off = nodeOffsets[n.id];
        return off ? { ...n, x: n.x + off.dx, y: n.y + off.dy } : n;
      }),
    [layout.nodes, nodeOffsets],
  );

  const nodeById = useMemo(() => new Map(positionedNodes.map((n) => [n.id, n])), [positionedNodes]);
  const maxNodeBottom = useMemo(
    () => positionedNodes.reduce((acc, n) => Math.max(acc, n.y + n.height), PAD_Y + NODE_H),
    [positionedNodes],
  );

  const hasCustomLayout = Object.keys(nodeOffsets).length > 0;

  // Shared game resources referenced by >= 1 card (displayed as clean filter chips above the canvas)
  const sharedResources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of processes) {
      const unique = new Set([...p.reads, ...p.writes]);
      for (const k of unique) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8);
  }, [processes]);

  const selectedCard = useMemo(() => {
    if (drawerDismissed && !selectedId) return null;
    if (selectedId) {
      return processes.find((p) => p.id === selectedId) ?? null;
    }
    return processes.find((p) => p.status === 'clarifying') ?? null;
  }, [processes, selectedId, drawerDismissed]);

  // Fit entire swimlane graph smoothly inside visible canvas viewport
  const fitToView = useCallback(
    (animate = true) => {
      const el = canvasViewportRef.current;
      if (!el || positionedNodes.length === 0) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      if (vw < 80 || vh < 80) return false;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of positionedNodes) {
        minX = Math.min(minX, n.x - LANE_PAD_X);
        minY = Math.min(minY, n.y - 36);
        maxX = Math.max(maxX, n.x + n.width + LANE_PAD_X);
        maxY = Math.max(maxY, n.y + n.height + 54);
      }
      const contentW = Math.max(200, maxX - minX);
      const contentH = Math.max(160, maxY - minY);
      const pad = 28;
      const nextZoom = Math.min(1.05, Math.max(MIN_ZOOM, Math.min((vw - pad * 2) / contentW, (vh - pad * 2) / contentH)));
      const nextX = Math.round((vw - contentW * nextZoom) / 2 - minX * nextZoom);
      const nextY = Math.round((vh - contentH * nextZoom) / 2 - minY * nextZoom);

      setSmoothCamera(animate);
      setCamera({ x: nextX, y: nextY, zoom: Number(nextZoom.toFixed(3)) });
      if (animate) {
        window.setTimeout(() => setSmoothCamera(false), 220);
      }
      return true;
    },
    [positionedNodes],
  );

  // Smoothly pan camera to center a specific node (used when jumping upstream/downstream from Drawer!)
  const panToNode = useCallback(
    (nodeId: string) => {
      const el = canvasViewportRef.current;
      const target = nodeById.get(nodeId);
      if (!el || !target) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      setSmoothCamera(true);
      setCamera((prev) => ({
        ...prev,
        x: Math.round(vw / 2 - (target.x + target.width / 2) * prev.zoom),
        y: Math.round(vh / 2 - (target.y + target.height / 2) * prev.zoom),
      }));
      window.setTimeout(() => setSmoothCamera(false), 240);
    },
    [nodeById],
  );

  // Auto-fit once when processes first appear in Story mode with valid viewport dimensions
  useEffect(() => {
    if (viewMode !== 'story' || positionedNodes.length === 0) return;
    if (!hasAutoFittedRef.current) {
      const raf = window.requestAnimationFrame(() => {
        if (fitToView(false)) {
          hasAutoFittedRef.current = true;
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [viewMode, positionedNodes.length, fitToView]);

  // Zoom around cursor on wheel inside Story canvas
  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el || viewMode !== 'story') return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;

      // Shift+Wheel pans horizontally; standard wheel / pinch zooms smoothly around pointer
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        setSmoothCamera(false);
        setCamera((prev) => ({
          ...prev,
          x: prev.x - e.deltaY * 0.8 - e.deltaX * 0.8,
        }));
        return;
      }

      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      setSmoothCamera(false);
      setCamera((prev) => {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prev.zoom * factor).toFixed(3))));
        if (nextZoom === prev.zoom) return prev;
        const scaleRatio = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          x: cx - (cx - prev.x) * scaleRatio,
          y: cy - (cy - prev.y) * scaleRatio,
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewMode]);

  const zoomBy = useCallback((factor: number) => {
    const el = canvasViewportRef.current;
    const cx = el ? el.clientWidth / 2 : 360;
    const cy = el ? el.clientHeight / 2 : 240;
    setSmoothCamera(true);
    setCamera((prev) => {
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prev.zoom * factor).toFixed(3))));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: Math.round(cx - (cx - prev.x) * ratio),
        y: Math.round(cy - (cy - prev.y) * ratio),
      };
    });
    window.setTimeout(() => setSmoothCamera(false), 180);
  }, []);

  // Keyboard navigation inside Story canvas (Escape / 0 / + / -)
  const handleCanvasKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pinnedFocusId) {
          setPinnedFocusId(null);
        } else if (activeDataKey) {
          setActiveDataKey(null);
        } else if (selectedCard) {
          setSelectedId(null);
          setDrawerDismissed(true);
        }
        return;
      }
      if (e.key === '0' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fitToView(true);
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomBy(1.15);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomBy(1 / 1.15);
      }
    },
    [activeDataKey, fitToView, pinnedFocusId, selectedCard, zoomBy],
  );

  // Compute transitive highlight sets for pinned focus, hovered edge, hovered node, or shared data filter
  const focusChain = useMemo(() => {
    if (!pinnedFocusId) return null;
    return collectTransitiveChain(pinnedFocusId, layout.upstreamOf, layout.downstreamOf);
  }, [pinnedFocusId, layout.upstreamOf, layout.downstreamOf]);

  const activeFocusId = pinnedFocusId ?? hoveredId;
  const hoveredEdge = useMemo(
    () => (hoveredEdgeId ? layout.edges.find((e) => e.id === hoveredEdgeId) ?? null : null),
    [hoveredEdgeId, layout.edges],
  );

  const highlightedIds = useMemo(() => {
    if (hoveredEdge) {
      return new Set<string>([hoveredEdge.from, hoveredEdge.to]);
    }
    if (activeDataKey) {
      const set = new Set<string>();
      for (const p of processes) {
        if (p.reads.includes(activeDataKey) || p.writes.includes(activeDataKey)) {
          set.add(p.id);
        }
      }
      return set;
    }
    if (pinnedFocusId && focusChain) {
      return new Set<string>([pinnedFocusId, ...focusChain.up, ...focusChain.down]);
    }
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const e of layout.edges) {
      if (e.from === hoveredId) set.add(e.to);
      if (e.to === hoveredId) set.add(e.from);
    }
    return set;
  }, [activeDataKey, focusChain, hoveredEdge, hoveredId, layout.edges, pinnedFocusId, processes]);

  const handleCreateIdea = () => {
    if (!ideaDraft.trim()) return;
    onCreateProcess(ideaDraft.trim());
    setIdeaDraft('');
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow left-button pan on empty canvas or middle-button pan anywhere
    if (e.button !== 0 && e.button !== 1) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    panStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: camera.x,
      origY: camera.y,
    };
    setSmoothCamera(false);
    setIsPanning(true);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragNodeRef.current) {
      const d = dragNodeRef.current;
      const rawDx = e.clientX - d.startX;
      const rawDy = e.clientY - d.startY;
      if (!d.moved && Math.hypot(rawDx, rawDy) > 4) {
        d.moved = true;
        setDraggingNodeId(d.id);
        // Capture pointer ONLY once drag threshold is crossed so normal click/dblclick stay on the card
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
      if (d.moved) {
        const nextDx = Math.round(d.origDx + rawDx / camera.zoom);
        const nextDy = Math.round(d.origDy + rawDy / camera.zoom);
        setNodeOffsets((prev) => ({ ...prev, [d.id]: { dx: nextDx, dy: nextDy } }));
      }
      return;
    }

    const p = panStateRef.current;
    if (!p?.active) return;
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    if (!p.moved && Math.hypot(dx, dy) > 3) {
      p.moved = true;
    }
    if (p.moved) {
      setCamera((prev) => ({ ...prev, x: p.origX + dx, y: p.origY + dy }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragNodeRef.current) {
      const wasDrag = dragNodeRef.current.moved;
      dragNodeRef.current = null;
      setDraggingNodeId(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (wasDrag) {
        suppressNextCardClickRef.current = true;
        window.setTimeout(() => {
          suppressNextCardClickRef.current = false;
        }, 40);
      }
      return;
    }

    const p = panStateRef.current;
    if (!p) return;
    const wasClickOnBlank = !p.moved && e.button === 0;
    panStateRef.current = null;
    setIsPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (wasClickOnBlank && selectedCard) {
      setSelectedId(null);
      setDrawerDismissed(true);
    }
  };

  const handleEdgeTestPulse = (edge: CausalEdge) => {
    onEmitTestPulse(edge.label);
    toast.info(isZh ? `已模拟触发事件：${edge.label}` : `Emitted test pulse: ${edge.label}`);
  };

  const statusMeta = (status: GameplayProcessCard['status']) => {
    switch (status) {
      case 'realized':
        return { label: t('gameplay.statusRealized'), tone: 'success' as const, dot: 'bg-ol-status-success' };
      case 'ready':
        return { label: t('gameplay.statusReady'), tone: 'highlight' as const, dot: 'bg-ol-text-highlight' };
      case 'clarifying':
        return { label: t('gameplay.statusClarifying'), tone: 'ai' as const, dot: 'bg-ol-text-ai' };
      default:
        return { label: t('gameplay.statusDraft'), tone: 'warning' as const, dot: 'bg-ol-status-warning' };
    }
  };

  if (viewMode === 'graph' || viewMode === 'brief') {
    return (
      <div className="h-full flex flex-col min-h-0">
        <div className="px-4 py-2.5 border-b border-ol-border-l1 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <LoomGraphIcon size={15} className="text-ol-text-highlight" />
            <span className="text-ol-heading-sm text-ol-text-default">{t('gameplay.title')}</span>
          </div>
          <SegmentedControl<GameplayViewMode>
            size="sm"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'story', label: t('gameplay.tabStory') },
              { value: 'graph', label: t('gameplay.tabGraph') },
              { value: 'brief', label: t('gameplay.tabBrief') },
            ]}
          />
        </div>
        <div className="flex-1 min-h-0">
          <LoomWorkspace
            context={context}
            initialMode={viewMode === 'brief' ? 'ai-brief' : 'graph'}
            onSelectEntity={onSelectEntity}
            onOpenCode={() => onOpenCode()}
            onOpenLovart={() => onOpenDirector?.()}
          />
        </div>
      </div>
    );
  }

  const stageLabels = isZh ? STAGE_LABELS_ZH : STAGE_LABELS_EN;
  const pinnedCard = pinnedFocusId ? processes.find((p) => p.id === pinnedFocusId) ?? null : null;

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-ol-border-l1 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <LoomGraphIcon size={15} className="text-ol-text-highlight shrink-0" />
            <h2 className="text-ol-heading-sm text-ol-text-default m-0">{t('gameplay.title')}</h2>
            <Badge tone="neutral" size="sm">
              {processes.length}
            </Badge>
            {runtime && runtime.systems.length > 0 && (
              <Badge tone="success" size="sm">
                {runtime.systems.filter((s) => s.enabled).length}/{runtime.systems.length} Systems
              </Badge>
            )}
          </div>
          <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5 truncate">
            {isZh
              ? '拖拽画布平移 · 滚轮缩放 · 拖动卡片自由排布 · 双击锁定因果链 · 点击连线标签模拟事件脉冲'
              : 'Drag canvas to pan · Wheel to zoom · Drag cards to arrange · Double-click to focus causal chain'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {wg.enabled && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-ol-8 border border-ol-border-ai/40 bg-ol-bg-ai-subtle/30 text-ol-body-sm">
              <DiceIcon size={12} className="text-ol-text-ai" />
              <span className="font-mono text-ol-text-default">Seed #{wg.seed}</span>
              <button
                type="button"
                onClick={onRollWorldGenSeed}
                className="text-ol-text-highlight hover:underline cursor-pointer ml-1 bg-transparent border-0 p-0"
              >
                {t('left.rollSeed')}
              </button>
            </div>
          )}
          <SegmentedControl<GameplayViewMode>
            size="sm"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'story', label: t('gameplay.tabStory') },
              { value: 'graph', label: t('gameplay.tabGraph') },
              { value: 'brief', label: t('gameplay.tabBrief') },
            ]}
          />
        </div>
      </div>

      {/* Natural-Language Idea Bar + Shared Resource Highlight Strip */}
      <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-overlay/40 space-y-2 shrink-0">
        <div className="flex items-center gap-2">
          <Input
            size="sm"
            disabled={!connected}
            value={ideaDraft}
            onChange={(e) => setIdeaDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateIdea();
            }}
            placeholder={t('gameplay.ideaPlaceholder')}
            className="flex-1"
          />
          <Button
            size="sm"
            variant="invert"
            disabled={!connected || !ideaDraft.trim()}
            leadIcon={<PlusIcon size={12} />}
            onClick={handleCreateIdea}
          >
            {t('gameplay.addIdea')}
          </Button>
        </div>

        {sharedResources.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-ol-body-sm">
            <span className="text-ol-text-tertiary mr-0.5">
              {isZh ? '按关联数据高亮:' : 'Highlight shared data:'}
            </span>
            <button
              type="button"
              onClick={() => setActiveDataKey(null)}
              className={cn(
                'px-2 py-0.5 rounded-ol-round border transition-colors cursor-pointer',
                activeDataKey === null
                  ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight font-medium'
                  : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
              )}
            >
              {isZh ? '全部流程' : 'All'}
            </button>
            {sharedResources.map(([key, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveDataKey(activeDataKey === key ? null : key)}
                className={cn(
                  'px-2 py-0.5 rounded-ol-round border transition-colors cursor-pointer',
                  activeDataKey === key
                    ? 'bg-ol-bg-ai-subtle border-ol-border-ai text-ol-text-ai font-medium'
                    : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                )}
              >
                {key} <span className="opacity-65">({count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Split: Interactive Story Swimlane Canvas + Right Progressive Detail Drawer */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div
          ref={canvasViewportRef}
          tabIndex={0}
          onKeyDown={handleCanvasKeyDown}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          style={{
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.16) 1px, transparent 1px)',
            backgroundSize: `${Math.max(12, Math.round(22 * camera.zoom))}px ${Math.max(12, Math.round(22 * camera.zoom))}px`,
            backgroundPosition: `${camera.x}px ${camera.y}px`,
          }}
          className={cn(
            'flex-1 min-w-0 relative overflow-hidden bg-ol-bg-canvas/45 outline-none select-none',
            isPanning ? 'cursor-grabbing' : 'cursor-grab',
          )}
        >
          {processes.length === 0 ? (
            <div className="h-full flex items-center justify-center p-6">
              <EmptyState
                icon={<SparklesIcon />}
                title={t('gameplay.emptyTitle')}
                description={t('gameplay.emptyDesc')}
              />
            </div>
          ) : (
            <>
              {/* Pinned Causal Chain Focus Banner */}
              {pinnedCard && focusChain && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="ol-animate-fade-in absolute top-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] z-20 pointer-events-auto"
                >
                  <FloatingToolbar density="compact" className="rounded-ol-round px-3 gap-2 max-w-full">
                    <FocusIcon size={12} className="text-ol-text-ai shrink-0" />
                    <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                      {isZh
                        ? `因果链聚焦「${pinnedCard.title}」· 上游 ${focusChain.up.size} · 下游 ${focusChain.down.size}`
                        : `Impact Focus "${pinnedCard.title}" · ${focusChain.up.size} up · ${focusChain.down.size} down`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPinnedFocusId(null)}
                      className="text-ol-body-sm font-medium text-ol-text-highlight hover:underline cursor-pointer bg-transparent border-0 p-0 whitespace-nowrap shrink-0"
                    >
                      {t('gameplay.clearFocus')}
                    </button>
                  </FloatingToolbar>
                </div>
              )}

              {/* Transformed Pan/Zoom World Layer */}
              <div
                style={{
                  width: layout.canvasW,
                  height: layout.canvasH,
                  transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
                  transformOrigin: '0 0',
                  transition: smoothCamera ? 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)' : undefined,
                }}
                className="relative will-change-transform"
              >
                {/* Translucent Swimlane Stage Columns */}
                {Array.from({ length: layout.colCount }).map((_, colIdx) => {
                  const colX = PAD_X + colIdx * (NODE_W + COL_GAP) - LANE_PAD_X;
                  const label = stageLabels[Math.min(colIdx, stageLabels.length - 1)];
                  const count = layout.colCounts[colIdx] ?? 0;
                  return (
                    <div
                      key={`lane-${colIdx}`}
                      style={{
                        left: colX,
                        top: 10,
                        width: NODE_W + LANE_PAD_X * 2,
                        height: layout.laneHeight + 18,
                      }}
                      className="absolute rounded-ol-16 border border-ol-border-l1/60 bg-ol-bg-overlay/25 pointer-events-none"
                    >
                      <div className="px-3 pt-2.5 flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 text-ol-body-sm font-semibold uppercase tracking-wider text-ol-text-tertiary">
                          <span className="inline-flex items-center justify-center size-4 rounded-full bg-ol-bg-float border border-ol-border-l2 text-ol-body-xs font-mono text-ol-text-secondary shrink-0">
                            {colIdx + 1}
                          </span>
                          <span className="truncate">{label}</span>
                        </div>
                        <span className="text-ol-body-xs font-mono tabular-nums text-ol-text-tertiary shrink-0">
                          {count}
                        </span>
                      </div>
                    </div>
                  );
                })}

                {/* Interactive SVG Causal & Loop-Back Arrows */}
                <svg
                  width={layout.canvasW + 300}
                  height={layout.canvasH + 300}
                  className="absolute inset-0 overflow-visible pointer-events-none"
                >
                  <defs>
                    <marker id="ol-arrow-causal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="rgba(56, 189, 248, 0.78)" />
                    </marker>
                    <marker id="ol-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="rgba(167, 139, 250, 0.98)" />
                    </marker>
                    <marker id="ol-arrow-loop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="rgba(52, 211, 153, 0.85)" />
                    </marker>
                  </defs>

                  {layout.edges.map((edge) => {
                    const fromNode = nodeById.get(edge.from);
                    const toNode = nodeById.get(edge.to);
                    if (!fromNode || !toNode) return null;
                    const { d, labelX, labelY } = buildEdgePath(fromNode, toNode, edge, maxNodeBottom);
                    const isPulsing = edge.allEvents.some((ev) => activePulseChannels.has(ev));
                    const isEdgeHovered = hoveredEdgeId === edge.id;
                    const isEdgeHighlighted =
                      isEdgeHovered ||
                      isPulsing ||
                      Boolean(activeFocusId && (edge.from === activeFocusId || edge.to === activeFocusId)) ||
                      Boolean(selectedCard && (edge.from === selectedCard.id || edge.to === selectedCard.id));
                    const isDimmed = Boolean(
                      highlightedIds && (!highlightedIds.has(edge.from) || !highlightedIds.has(edge.to)),
                    );
                    const stroke = isEdgeHighlighted
                      ? 'rgba(167, 139, 250, 0.96)'
                      : edge.kind === 'feedback'
                        ? 'rgba(52, 211, 153, 0.74)'
                        : 'rgba(56, 189, 248, 0.58)';
                    const markerEnd = isEdgeHighlighted
                      ? 'url(#ol-arrow-active)'
                      : edge.kind === 'feedback'
                        ? 'url(#ol-arrow-loop)'
                        : 'url(#ol-arrow-causal)';

                    const pillText =
                      isEdgeHovered || edge.label.length <= 12 ? edge.label : `${edge.label.slice(0, 11)}…`;
                    const pillW = Math.min(180, Math.max(52, pillText.length * 6.8 + 20));

                    return (
                      <g
                        key={edge.id}
                        opacity={isDimmed ? 0.14 : 1}
                        className="transition-opacity duration-150"
                      >
                        {/* Wide transparent hover hit target */}
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="pointer-events-auto cursor-pointer"
                          onMouseEnter={() => setHoveredEdgeId(edge.id)}
                          onMouseLeave={() => setHoveredEdgeId((cur) => (cur === edge.id ? null : cur))}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => handleEdgeTestPulse(edge)}
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isEdgeHighlighted ? 2.4 : 1.75}
                          strokeDasharray={edge.kind === 'feedback' ? '6 4' : undefined}
                          markerEnd={markerEnd}
                        />
                        {/* Interactive theme-aware event label pill (click to fire test pulse!) */}
                        <g
                          className="pointer-events-auto cursor-pointer"
                          onMouseEnter={() => setHoveredEdgeId(edge.id)}
                          onMouseLeave={() => setHoveredEdgeId((cur) => (cur === edge.id ? null : cur))}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => handleEdgeTestPulse(edge)}
                        >
                          <title>
                            {isZh
                              ? `${edge.allEvents.join(', ')}（点击模拟脉冲）`
                              : `${edge.allEvents.join(', ')} (click to emit test pulse)`}
                          </title>
                          <rect
                            x={labelX - pillW / 2}
                            y={labelY - 9}
                            width={pillW}
                            height={18}
                            rx={9}
                            fill="var(--color-ol-bg-float)"
                            stroke={isEdgeHighlighted ? 'rgba(167, 139, 250, 0.85)' : 'var(--color-ol-border-l2)'}
                            strokeWidth={1}
                          />
                          <text
                            x={labelX}
                            y={labelY + 3.5}
                            textAnchor="middle"
                            fontSize={10}
                            fontFamily="var(--font-mono)"
                            fill={isEdgeHighlighted ? 'var(--color-ol-text-ai)' : 'var(--color-ol-text-secondary)'}
                          >
                            {pillText}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </svg>

                {/* Draggable Flow Node Cards */}
                {positionedNodes.map((node, idx) => {
                  const card = node.card!;
                  const st = statusMeta(card.status);
                  const isSelected = selectedCard?.id === card.id;
                  const isPinned = pinnedFocusId === card.id;
                  const isDragging = draggingNodeId === card.id;
                  const isUpChain = Boolean(focusChain?.up.has(card.id));
                  const isDownChain = Boolean(focusChain?.down.has(card.id));
                  const dimmed = Boolean(highlightedIds && !highlightedIds.has(card.id));
                  const pulsing =
                    card.triggers.some((tr) => activePulseChannels.has(tr)) ||
                    card.emits.some((em) => activePulseChannels.has(em));
                  const upstreamDisabled = layout.disabledUpstreamOf.has(card.id);
                  const upCount = layout.upstreamOf.get(card.id)?.size ?? 0;
                  const dnCount = layout.downstreamOf.get(card.id)?.size ?? 0;
                  const stepNum = String(idx + 1).padStart(2, '0');

                  return (
                    <div
                      key={card.id}
                      role="button"
                      tabIndex={0}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        const off = nodeOffsets[card.id] ?? { dx: 0, dy: 0 };
                        dragNodeRef.current = {
                          id: card.id,
                          moved: false,
                          startX: e.clientX,
                          startY: e.clientY,
                          origDx: off.dx,
                          origDy: off.dy,
                        };
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressNextCardClickRef.current) return;
                        setDrawerDismissed(false);
                        setSelectedId((prev) => (prev === card.id ? null : card.id));
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setPinnedFocusId((prev) => (prev === card.id ? null : card.id));
                        setSelectedId(card.id);
                        setDrawerDismissed(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          setDrawerDismissed(false);
                          setSelectedId((prev) => (prev === card.id ? null : card.id));
                        }
                      }}
                      onMouseEnter={() => setHoveredId(card.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === card.id ? null : prev))}
                      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                      className={cn(
                        'absolute rounded-ol-12 border p-3 flex flex-col justify-between select-none',
                        'bg-ol-bg-float/95 shadow-ol-200 hover:shadow-ol-300',
                        isDragging
                          ? 'z-30 cursor-grabbing shadow-ol-400 border-ol-border-highlight ring-2 ring-ol-bg-highlight-subtle'
                          : 'z-10 cursor-pointer transition-[opacity,border-color,box-shadow] duration-150',
                        pulsing || isPinned
                          ? 'border-ol-border-ai ring-2 ring-ol-bg-ai-subtle'
                          : isSelected
                            ? 'border-ol-border-highlight ring-2 ring-ol-bg-highlight-subtle'
                            : isUpChain
                              ? 'border-ol-border-highlight/70'
                              : isDownChain
                                ? 'border-ol-border-ai/70'
                                : upstreamDisabled
                                  ? 'border-dashed border-ol-status-warning-border'
                                  : 'border-ol-border-l2 hover:border-ol-border-highlight/60',
                        dimmed && 'opacity-20',
                        !card.enabled && 'opacity-55',
                      )}
                    >
                      {/* Top Row: Step Number + Status Dot + Title + Enable Switch */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-ol-body-xs font-mono px-1.5 py-0.5 rounded bg-ol-bg-overlay text-ol-text-tertiary shrink-0">
                            {stepNum}
                          </span>
                          <span className={cn('size-2 rounded-full shrink-0', st.dot)} />
                          <span className="text-ol-body-sm font-semibold text-ol-text-default truncate">
                            {card.title}
                          </span>
                        </div>
                        <div
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className="shrink-0"
                        >
                          <Switch
                            checked={card.enabled}
                            onCheckedChange={(enabled) => onToggleProcess(card, enabled)}
                          />
                        </div>
                      </div>

                      {/* Plain-Language 2-Line Summary */}
                      <p className="text-ol-body-sm text-ol-text-secondary leading-snug line-clamp-2 m-0">
                        {card.summary || card.rawIdea}
                      </p>

                      {/* Clean Bottom Strip: Causal IO + Status/Params hint */}
                      <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-ol-border-l1 text-ol-body-xs text-ol-text-tertiary">
                        <div className="flex items-center gap-1.5 truncate">
                          <span>
                            {isZh ? `上游 ${upCount} · 下游 ${dnCount}` : `In ${upCount} · Out ${dnCount}`}
                          </span>
                          {card.params.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-ol-text-highlight">
                              <SlidersIcon size={10} />
                              {card.params.length}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {pulsing && (
                            <Badge tone="ai" size="sm">
                              {t('gameplay.livePulse')}
                            </Badge>
                          )}
                          {card.status !== 'realized' && (
                            <Badge tone={st.tone} size="sm">
                              {st.label}
                            </Badge>
                          )}
                          {card.drifted && <AlertTriangleIcon size={11} className="text-ol-status-warning" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Floating Bottom-Left Zoom / Fit / Reset Layout Controls */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-3 left-3 z-20 pointer-events-auto"
              >
                <FloatingToolbar density="compact" className="gap-0.5">
                  <Tooltip content={isZh ? '缩小 (-)' : 'Zoom Out (-)'} side="top">
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label={isZh ? '缩小' : 'Zoom out'}
                      onClick={() => zoomBy(1 / 1.15)}
                    >
                      <MinusIcon size={12} />
                    </IconButton>
                  </Tooltip>
                  <button
                    type="button"
                    onClick={() => {
                      setSmoothCamera(true);
                      setCamera((prev) => ({ ...prev, zoom: 1 }));
                      window.setTimeout(() => setSmoothCamera(false), 180);
                    }}
                    title={isZh ? '点击重置为 100%' : 'Reset to 100%'}
                    className="min-w-[44px] h-6 px-1.5 rounded-ol-6 text-ol-body-sm font-mono tabular-nums text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay-hover transition-colors cursor-pointer bg-transparent border-0"
                  >
                    {Math.round(camera.zoom * 100)}%
                  </button>
                  <Tooltip content={isZh ? '放大 (+)' : 'Zoom In (+)'} side="top">
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label={isZh ? '放大' : 'Zoom in'}
                      onClick={() => zoomBy(1.15)}
                    >
                      <PlusIcon size={12} />
                    </IconButton>
                  </Tooltip>
                  <ToolbarDivider />
                  <Tooltip content={isZh ? '适应画布 (F)' : 'Fit to View (F)'} side="top">
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label={isZh ? '适应画布' : 'Fit to view'}
                      onClick={() => fitToView(true)}
                    >
                      <FocusIcon size={12} />
                    </IconButton>
                  </Tooltip>
                  {hasCustomLayout && (
                    <Tooltip content={isZh ? '重置自动排布' : 'Reset Auto-Layout'} side="top">
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label={isZh ? '重置自动排布' : 'Reset layout'}
                        onClick={() => {
                          setNodeOffsets({});
                          window.requestAnimationFrame(() => fitToView(true));
                        }}
                      >
                        <RefreshIcon size={12} />
                      </IconButton>
                    </Tooltip>
                  )}
                </FloatingToolbar>
              </div>

              {/* Compact Bottom-Right Causal Legend */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="hidden sm:flex absolute bottom-3 right-3 z-20 items-center gap-3 h-7 px-2.5 rounded-ol-8 border border-ol-border-l1 bg-ol-bg-float-glass-strong backdrop-blur-xl text-[10.5px] text-ol-text-tertiary pointer-events-none"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-[#38bdf8] rounded-full" />
                  <span>{isZh ? '因果流' : 'Causal'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 border-t-[1.5px] border-dashed border-[#34d399]" />
                  <span>{isZh ? '核心回环' : 'Loop'}</span>
                </span>
              </div>
            </>
          )}
        </div>

        {/* Right Progressive "由表及里" Detail Drawer */}
        {selectedCard && (
          <aside className="w-[316px] shrink-0 border-l border-ol-border-l1 bg-ol-bg-float-glass-strong backdrop-blur-xl flex flex-col min-h-0">
            <div
              style={{ scrollbarGutter: 'stable' }}
              className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4"
            >
              {/* Drawer Header */}
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-ol-heading-xs text-ol-text-default m-0">{selectedCard.title}</h3>
                      <Badge tone={statusMeta(selectedCard.status).tone} size="sm">
                        {statusMeta(selectedCard.status).label}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Tooltip content={pinnedFocusId === selectedCard.id ? t('gameplay.clearFocus') : t('gameplay.impactFocus')}>
                      <IconButton
                        size="xs"
                        variant="ghost"
                        active={pinnedFocusId === selectedCard.id}
                        aria-label={t('gameplay.impactFocus')}
                        onClick={() =>
                          setPinnedFocusId((prev) => (prev === selectedCard.id ? null : selectedCard.id))
                        }
                      >
                        <FocusIcon size={12} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip content={t('common.delete')}>
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label="Delete process"
                        onClick={() => onDeleteProcess(selectedCard.id)}
                        className="hover:text-ol-status-danger"
                      >
                        <TrashIcon size={12} />
                      </IconButton>
                    </Tooltip>
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label="Close details"
                      onClick={() => {
                        setSelectedId(null);
                        setDrawerDismissed(true);
                      }}
                    >
                      <CloseIcon size={12} />
                    </IconButton>
                  </div>
                </div>

                <p className="text-ol-body-xs text-ol-text-secondary leading-relaxed m-0">
                  {selectedCard.summary || selectedCard.rawIdea}
                </p>
                {selectedCard.rawIdea && selectedCard.summary && selectedCard.rawIdea !== selectedCard.summary && (
                  <p className="text-ol-body-sm text-ol-text-tertiary leading-relaxed m-0 bg-ol-bg-overlay/50 rounded-ol-8 p-2 border border-ol-border-l1">
                    {selectedCard.rawIdea}
                  </p>
                )}
              </div>

              {/* Layer 1: Inline AI Clarifying Questions (when clarifying) */}
              {selectedCard.status === 'clarifying' && selectedCard.questions.length > 0 && (
                <div className="rounded-ol-8 border border-ol-border-ai/40 bg-ol-bg-ai-subtle/35 p-2.5 space-y-2">
                  {selectedCard.questions.map((q) => (
                    <div key={q.id} className="space-y-1">
                      <div className="text-ol-body-xs font-medium text-ol-text-default">{q.question}</div>
                      <div className="flex flex-wrap gap-1">
                        {q.options.map((opt) => {
                          const picked = q.answer === opt;
                          return (
                            <Button
                              key={opt}
                              size="xs"
                              variant={picked ? 'invert' : 'outline'}
                              onClick={() => onAnswerQuestions(selectedCard.id, { answers: { [q.id]: opt } })}
                            >
                              {opt}
                              {opt === q.recommended ? ' ★' : ''}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <Button
                    size="xs"
                    variant="ai"
                    leadIcon={<SparklesIcon size={11} />}
                    onClick={() => onAnswerQuestions(selectedCard.id, { acceptRecommended: true })}
                  >
                    {t('gameplay.acceptRecommended')}
                  </Button>
                </div>
              )}

              {/* Layer 1: Tunable Feel & Balance Sliders */}
              {selectedCard.params.length > 0 && (
                <div className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/50 p-2.5 space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-ol-body-sm font-semibold text-ol-text-default">
                    <SlidersIcon size={12} className="text-ol-text-highlight" />
                    <span>{t('gameplay.tuneParams')}</span>
                  </div>
                  {selectedCard.params.map((p) => (
                    <div key={p.key} className="space-y-1">
                      <div className="flex items-center justify-between text-ol-body-sm">
                        <span className="text-ol-text-secondary">{p.label}</span>
                        <span className="font-mono tabular-nums text-ol-text-default">{p.value}</span>
                      </div>
                      <Slider
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        value={[p.value]}
                        onValueChange={([val]) => onUpdateParam(selectedCard, p.key, val)}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Layer 2: Causal Flow (When Triggered -> What It Produces + Jump & Pan to Connected Cards) */}
              <div className="space-y-2.5 pt-1 border-t border-ol-border-l1">
                <div className="text-ol-body-sm font-semibold uppercase tracking-wider text-ol-text-tertiary">
                  {isZh ? '流程连接与影响' : 'Causal Flow & Impact'}
                </div>

                {selectedCard.triggers.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-ol-body-sm text-ol-text-tertiary">{isZh ? '何时触发' : 'Triggered By'}</div>
                    <div className="flex flex-wrap gap-1">
                      {selectedCard.triggers.map((tr) => (
                        <span
                          key={`tr-${tr}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-6 bg-ol-bg-overlay border border-ol-border-l1 text-ol-body-sm text-ol-text-default"
                        >
                          {tr}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {selectedCard.emits.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-ol-body-sm text-ol-text-tertiary">
                      {isZh ? '产生结果（点击可模拟脉冲）' : 'Produces (click to test pulse)'}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedCard.emits.map((em) => (
                        <button
                          key={`em-${em}`}
                          type="button"
                          onClick={() => {
                            onEmitTestPulse(em);
                            toast.info(isZh ? `已模拟触发事件：${em}` : `Emitted test pulse: ${em}`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-6 bg-ol-bg-ai-subtle border border-ol-border-ai/40 text-ol-body-sm text-ol-text-ai cursor-pointer hover:opacity-90"
                        >
                          <PlayIcon size={9} />
                          <span>{em}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Jump + Auto-Center Pan Buttons to Upstream & Downstream Cards */}
                {((layout.upstreamOf.get(selectedCard.id)?.size ?? 0) > 0 ||
                  (layout.downstreamOf.get(selectedCard.id)?.size ?? 0) > 0) && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="space-y-1">
                      <div className="text-ol-body-xs text-ol-text-tertiary">{isZh ? '上游来源' : 'Upstream'}</div>
                      {Array.from(layout.upstreamOf.get(selectedCard.id) ?? []).map((uid) => {
                        const target = processes.find((p) => p.id === uid);
                        if (!target) return null;
                        return (
                          <button
                            key={uid}
                            type="button"
                            onClick={() => {
                              setSelectedId(uid);
                              panToNode(uid);
                            }}
                            className="w-full text-left px-2 py-1 rounded-ol-6 bg-ol-bg-overlay hover:bg-ol-bg-highlight-subtle/40 border border-ol-border-l1 text-ol-body-sm text-ol-text-default truncate cursor-pointer transition-colors"
                          >
                            ← {target.title}
                          </button>
                        );
                      })}
                    </div>
                    <div className="space-y-1">
                      <div className="text-ol-body-xs text-ol-text-tertiary">{isZh ? '下游驱动' : 'Downstream'}</div>
                      {Array.from(layout.downstreamOf.get(selectedCard.id) ?? []).map((did) => {
                        const target = processes.find((p) => p.id === did);
                        if (!target) return null;
                        return (
                          <button
                            key={did}
                            type="button"
                            onClick={() => {
                              setSelectedId(did);
                              panToNode(did);
                            }}
                            className="w-full text-left px-2 py-1 rounded-ol-6 bg-ol-bg-overlay hover:bg-ol-bg-highlight-subtle/40 border border-ol-border-l1 text-ol-body-sm text-ol-text-default truncate cursor-pointer transition-colors"
                          >
                            → {target.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Shared Game Data Pills */}
                {(selectedCard.reads.length > 0 || selectedCard.writes.length > 0) && (
                  <div className="space-y-1 pt-1">
                    <div className="text-ol-body-sm text-ol-text-tertiary">
                      {isZh ? '关联游戏数据（点击高亮耦合玩法）' : 'Shared Game Data'}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedCard.reads.map((d) => (
                        <button
                          key={`r-${d}`}
                          type="button"
                          onClick={() => setActiveDataKey(activeDataKey === d ? null : d)}
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-round text-ol-body-sm border cursor-pointer transition-colors',
                            activeDataKey === d
                              ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight'
                              : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                          )}
                        >
                          <span className="size-1.5 rounded-full bg-ol-text-highlight" />
                          <span>
                            {t('gameplay.reads')}: {d}
                          </span>
                        </button>
                      ))}
                      {selectedCard.writes.map((d) => (
                        <button
                          key={`w-${d}`}
                          type="button"
                          onClick={() => setActiveDataKey(activeDataKey === d ? null : d)}
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-round text-ol-body-sm border cursor-pointer transition-colors',
                            activeDataKey === d
                              ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight'
                              : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                          )}
                        >
                          <span className="size-1.5 rounded-full bg-ol-status-success" />
                          <span>
                            {t('gameplay.writes')}: {d}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* AI Actions */}
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-ol-border-l1">
                {selectedCard.status === 'draft' && (
                  <Button
                    size="xs"
                    variant="ai"
                    className="flex-1"
                    leadIcon={<SparklesIcon size={11} />}
                    onClick={() => onAskAiForProcess(selectedCard, 'clarify')}
                  >
                    {t('gameplay.askClarify')}
                  </Button>
                )}
                {selectedCard.status === 'ready' && (
                  <Button
                    size="xs"
                    variant="invert"
                    className="flex-1"
                    leadIcon={<CheckCircleIcon size={11} />}
                    onClick={() => onAskAiForProcess(selectedCard, 'implement')}
                  >
                    {t('gameplay.startImplement')}
                  </Button>
                )}
                {selectedCard.status === 'realized' && (
                  <Button
                    size="xs"
                    variant="ai"
                    className="flex-1"
                    leadIcon={<SparklesIcon size={11} />}
                    onClick={() => onAskAiForProcess(selectedCard, 'refresh')}
                  >
                    {isZh ? '让 AI 调整此玩法' : 'Ask AI to Refine'}
                  </Button>
                )}
              </div>

              {/* A/B Slot Audition (if active competing proposals) */}
              {(() => {
                const slotKey = selectedCard.slot || `gameplay.${selectedCard.id}`;
                const slotInfo = collabSlots.find(
                  (s) => s.slot === slotKey || selectedCard.scripts.some((sc) => sc.includes(s.slot)),
                );
                if (!slotInfo || slotInfo.proposals.length === 0) return null;
                return (
                  <div className="rounded-ol-8 border border-ol-border-highlight/40 bg-ol-bg-highlight-subtle/30 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-ol-body-sm">
                      <span className="font-medium text-ol-text-highlight">A/B 槽位热切 · {slotInfo.slot}</span>
                      <span className="text-ol-text-tertiary">0ms 切换</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {slotInfo.proposals.map((prop) => {
                        const isActive = slotInfo.activeProposalId === prop.id;
                        return (
                          <div
                            key={prop.id}
                            className="inline-flex items-center gap-1 rounded-ol-6 border border-ol-border-l1 bg-ol-bg-overlay px-1.5 py-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => onAuditionProposal?.(slotInfo.slot, prop.id)}
                              className={cn(
                                'text-ol-body-sm font-medium cursor-pointer bg-transparent border-0 p-0',
                                isActive ? 'text-ol-text-highlight' : 'text-ol-text-default hover:text-ol-text-highlight',
                              )}
                            >
                              {isActive ? '● ' : '▶ '}
                              {prop.label}
                            </button>
                            {onAdoptProposal && (
                              <button
                                type="button"
                                onClick={() => onAdoptProposal(slotInfo.slot, prop.id)}
                                className="text-ol-body-xs px-1 rounded bg-ol-status-success-surface text-ol-status-success cursor-pointer border-0"
                              >
                                采纳
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Layer 3 (Collapsed by Default): Under-the-Hood ECS Systems & Clickable Source Files */}
              {(selectedCard.scripts.length > 0 || selectedCard.systemNames.length > 0) && (
                <div className="pt-2 border-t border-ol-border-l1">
                  <button
                    type="button"
                    onClick={() => setShowTechDetails((v) => !v)}
                    className="w-full flex items-center justify-between text-ol-body-sm font-medium text-ol-text-tertiary hover:text-ol-text-default cursor-pointer bg-transparent border-0 p-0"
                  >
                    <span className="inline-flex items-center gap-1">
                      <CodeIcon size={12} />
                      <span>{isZh ? '底层实现（Systems 与源码）' : 'Under the Hood (Systems & Code)'}</span>
                    </span>
                    {showTechDetails ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                  </button>

                  {showTechDetails && (
                    <div className="mt-2 rounded-ol-8 border border-ol-border-l1 bg-ol-bg-canvas/70 p-2.5 space-y-1.5 text-ol-body-sm font-mono">
                      {selectedCard.systemNames.length > 0 && (
                        <div className="text-ol-text-secondary">
                          Systems: <span className="text-ol-text-default">{selectedCard.systemNames.join(', ')}</span>
                        </div>
                      )}
                      {selectedCard.scripts.length > 0 && (
                        <div className="space-y-1">
                          {selectedCard.scripts.map((sc) => (
                            <button
                              key={sc}
                              type="button"
                              onClick={() => onOpenCode(sc)}
                              title={`Open ${sc}`}
                              className="w-full text-left flex items-center gap-1.5 px-1.5 py-1 rounded-ol-6 text-ol-text-highlight hover:bg-ol-bg-highlight-subtle/50 truncate cursor-pointer bg-transparent border-0 transition-colors"
                            >
                              <CodeIcon size={10} className="shrink-0" />
                              <span className="truncate">{sc}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
});
