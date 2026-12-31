import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CloseIcon,
  FocusIcon,
  ImageIcon,
  LayersIcon,
  LoomGraphIcon,
  PackageIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  StepForwardIcon,
  TrashIcon,
  UndoIcon,
  WorkflowIcon,
} from '@orbisloom/icons';
import {
  formatLoopFormula,
  type CanvasEdgeKind,
  type CanvasNodeKind,
  type GameplayGoldenTrace,
  type GameplayLoopSpec,
  type OrbisCanvasEdge,
  type OrbisCanvasNode,
  type OrbisCanvasSnapshot,
  type StudioWorkspaceTab,
  type WorkshopManifest,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FloatingToolbar,
  IconButton,
  Input,
  Switch,
  ToolbarDivider,
  Tooltip,
} from '@orbisloom/ui';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { GameplayLoopStepState, PendingOpInfo } from '../state/studioController';
import { type SmoothCameraState, useSmoothCanvasCamera } from './useSmoothCanvasCamera';

export interface WorkbenchCanvasProps {
  snapshot: OrbisCanvasSnapshot;
  workshops: WorkshopManifest[];
  selectedNodeId: string | null;
  leftSidebarInset?: number;
  centerRequest?: { nodeId: string; seq: number } | null;
  activeLoopSandboxNodeId: string | null;
  loopStepStates: Record<string, GameplayLoopStepState>;
  loopTraces: Record<string, GameplayGoldenTrace>;
  inspectArmed: boolean;
  pendingOps: Record<string, PendingOpInfo>;
  getLoopSpec: (node: OrbisCanvasNode) => GameplayLoopSpec;
  onSelectNode: (nodeId: string | null) => void;
  onCreateNode: (kind: CanvasNodeKind, opts?: { x?: number; y?: number; workshopId?: string }) => void;
  onSeedStarterWorkflow: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<OrbisCanvasNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onConnectNodes: (input: {
    fromNode: string;
    fromPort: string;
    toNode: string;
    toPort: string;
    kind?: CanvasEdgeKind;
  }) => void;
  onDisconnectEdge: (edgeId: string) => void;
  onUndo: () => void;
  onRunWorkshopNode: (nodeId: string) => void;
  onAdoptCandidate: (nodeId: string, candidateId: string) => void;
  onPublishNode: (nodeId: string, route: 'shared_vault' | 'game_local') => void;
  onDrillNode: (nodeId: string) => void;
  onCloseLoopSandbox: () => void;
  onOpenSecondaryView?: (tab: StudioWorkspaceTab) => void;
  onMentionNode: (node: OrbisCanvasNode) => void;
  onToggleInspectArm: () => void;
  onStepLoop: (nodeId: string, opts?: { invokedActionId?: string; reset?: boolean }) => void;
  onSimulateLoop: (nodeId: string, opts?: { steps?: number; seed?: number }) => void;
  onToggleLoopModule: (nodeId: string, moduleId: string, enabled: boolean) => void;
  onHandoffLoop: (nodeId: string, note?: string) => void;
}

const EDGE_META: Record<CanvasEdgeKind, { color: string; label: string; dashed?: boolean }> = {
  inspiration_ref: { color: '#38bdf8', label: '参考引用', dashed: true },
  workshop_input: { color: '#a78bfa', label: '工坊输入' },
  workshop_output: { color: '#34d399', label: '产出资产' },
  asset_binding: { color: '#2dd4bf', label: '资产绑定' },
  causal_trigger: { color: '#fbbf24', label: '触发联动' },
};

const NODE_KIND_STYLE: Record<
  CanvasNodeKind,
  {
    label: string;
    tone: 'neutral' | 'info' | 'ai' | 'success' | 'warning';
    accentBg: string;
  }
> = {
  frame: { label: '分组区域', tone: 'neutral', accentBg: 'bg-sky-500/60' },
  reference: { label: '灵感参考', tone: 'info', accentBg: 'bg-sky-400' },
  note: { label: '便签', tone: 'neutral', accentBg: 'bg-slate-400' },
  task: { label: '待办清单', tone: 'warning', accentBg: 'bg-amber-400' },
  workshop: { label: '资产工坊', tone: 'ai', accentBg: 'bg-violet-500' },
  asset: { label: '候选资产', tone: 'success', accentBg: 'bg-emerald-400' },
  gameplay: { label: '玩法循环', tone: 'warning', accentBg: 'bg-amber-400' },
};

const POOL_CHART_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa'];

function defaultEdgeKindForNode(kind: CanvasNodeKind): CanvasEdgeKind {
  if (kind === 'reference' || kind === 'note') return 'inspiration_ref';
  if (kind === 'gameplay') return 'causal_trigger';
  if (kind === 'workshop') return 'workshop_output';
  return 'asset_binding';
}

export function WorkbenchCanvas({
  snapshot,
  workshops,
  selectedNodeId,
  leftSidebarInset = 0,
  centerRequest,
  activeLoopSandboxNodeId,
  loopStepStates,
  loopTraces,
  inspectArmed,
  pendingOps,
  getLoopSpec,
  onSelectNode,
  onCreateNode,
  onSeedStarterWorkflow,
  onUpdateNode,
  onDeleteNode,
  onConnectNodes,
  onDisconnectEdge,
  onUndo,
  onRunWorkshopNode,
  onAdoptCandidate,
  onPublishNode,
  onDrillNode,
  onCloseLoopSandbox,
  onOpenSecondaryView,
  onMentionNode,
  onToggleInspectArm,
  onStepLoop,
  onSimulateLoop,
  onToggleLoopModule,
  onHandoffLoop,
}: WorkbenchCanvasProps) {
  const prevNodeCountRef = useRef(snapshot.nodes.length);
  const [cullCam, setCullCam] = useState<SmoothCameraState>(() => ({
    x: leftSidebarInset > 0 ? leftSidebarInset + 36 : 56,
    y: 84,
    zoom: 1,
  }));

  const {
    containerRef: viewportRef,
    gridLayerRef,
    planeRef,
    camRef,
    spaceHeldRef,
    zoomPercent,
    isPanning,
    spaceHeld,
    animateCameraTo,
    zoomBy: smoothZoomBy,
    beginPanSession,
    updatePanSession,
    endPanSession,
  } = useSmoothCanvasCamera({
    storageKey: 'workbench-process-canvas',
    initial: cullCam,
    minZoom: 0.28,
    maxZoom: 2.2,
    wheelBehavior: 'zoom-or-trackpad-pan',
    onCameraSettle: setCullCam,
  });

  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{
    startWorldX: number;
    startWorldY: number;
    curWorldX: number;
    curWorldY: number;
  } | null>(null);
  const [draggingGroup, setDraggingGroup] = useState<{
    primaryId: string;
    startClientX: number;
    startClientY: number;
    origins: Record<string, { x: number; y: number }>;
    dx: number;
    dy: number;
  } | null>(null);
  const [resizingFrame, setResizingFrame] = useState<{
    frameId: string;
    startClientX: number;
    startClientY: number;
    origW: number;
    origH: number;
    dw: number;
    dh: number;
  } | null>(null);
  const [wireDraft, setWireDraft] = useState<{
    nodeId: string;
    port: string;
    kind: CanvasEdgeKind;
    worldX: number;
    worldY: number;
    moved: boolean;
  } | null>(null);
  const [hoveredTargetNodeId, setHoveredTargetNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [newTaskInputs, setNewTaskInputs] = useState<Record<string, string>>({});
  const [workshopMenuOpen, setWorkshopMenuOpen] = useState(false);
  const [handoffNote, setHandoffNote] = useState('');

  const nodeMap = useMemo(() => new Map(snapshot.nodes.map((n) => [n.id, n])), [snapshot.nodes]);
  const workshopMap = useMemo(() => new Map(workshops.map((w) => [w.workshopId, w])), [workshops]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setViewportSize({ width: r.width, height: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewportRef]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const cam = camRef.current;
    const rect = viewportRef.current?.getBoundingClientRect();
    const lx = rect ? clientX - rect.left : clientX;
    const ly = rect ? clientY - rect.top : clientY;
    return {
      x: (lx - cam.x) / cam.zoom,
      y: (ly - cam.y) / cam.zoom,
    };
  };

  useEffect(() => {
    if (!centerRequest) return;
    const target = snapshot.nodes.find((n) => n.id === centerRequest.nodeId);
    if (!target) return;
    const vw = viewportSize.width || 1280;
    const vh = viewportSize.height || 760;
    const usableCenterX = leftSidebarInset + (vw - leftSidebarInset) / 2;
    const usableCenterY = 64 + (vh - 64) / 2;
    const cardW = target.kind === 'frame' ? target.width : Math.max(target.width, 304);
    const curZoom = camRef.current.zoom;
    animateCameraTo(
      {
        zoom: curZoom,
        x: usableCenterX - (target.x + cardW / 2) * curZoom,
        y: usableCenterY - (target.y + target.height / 2) * curZoom,
      },
      200,
    );
  }, [centerRequest?.seq]);

  const fitToContent = () => {
    if (snapshot.nodes.length === 0) {
      animateCameraTo(
        {
          x: leftSidebarInset > 0 ? leftSidebarInset + 36 : 56,
          y: 84,
          zoom: 1,
        },
        190,
      );
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of snapshot.nodes) {
      const w = n.kind === 'frame' ? n.width : Math.max(n.width, 304);
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + w);
      maxY = Math.max(maxY, n.y + Math.max(n.height, 180));
    }
    const vw = viewportSize.width || 1280;
    const vh = viewportSize.height || 760;
    const availW = Math.max(320, vw - leftSidebarInset - 96);
    const availH = Math.max(240, vh - 168);
    const contentW = Math.max(240, maxX - minX);
    const contentH = Math.max(180, maxY - minY);
    const zoom = Math.min(1.15, Math.max(0.32, Math.min(availW / contentW, availH / contentH)));
    const centerX = leftSidebarInset + 48 + availW / 2;
    const centerY = 76 + availH / 2;
    animateCameraTo(
      {
        zoom,
        x: centerX - ((minX + maxX) / 2) * zoom,
        y: centerY - ((minY + maxY) / 2) * zoom,
      },
      210,
    );
  };

  useEffect(() => {
    if (prevNodeCountRef.current === 0 && snapshot.nodes.length > 0 && viewportSize.width > 0) {
      fitToContent();
    }
    prevNodeCountRef.current = snapshot.nodes.length;
  }, [snapshot.nodes.length, viewportSize.width]);

  const zoomBy = (factor: number) => smoothZoomBy(factor, leftSidebarInset);

  const isManipulatingNode = Boolean(draggingGroup || resizingFrame || marquee || wireDraft);
  const manipLatestRef = useRef({
    draggingGroup,
    resizingFrame,
    marquee,
    wireDraft,
    hoveredTargetNodeId,
    nodes: snapshot.nodes,
    onUpdateNode,
    onSelectNode,
    onConnectNodes,
  });
  manipLatestRef.current = {
    draggingGroup,
    resizingFrame,
    marquee,
    wireDraft,
    hoveredTargetNodeId,
    nodes: snapshot.nodes,
    onUpdateNode,
    onSelectNode,
    onConnectNodes,
  };

  // Single stable listener per drag gesture (rAF-coalesced, never re-attaches mid-drag!)
  useEffect(() => {
    if (!isManipulatingNode) return;
    let rafPending = 0;
    let lastClientX = 0;
    let lastClientY = 0;

    const flushMove = () => {
      rafPending = 0;
      const st = manipLatestRef.current;
      const curZoom = camRef.current.zoom;
      if (st.draggingGroup) {
        const dx = (lastClientX - st.draggingGroup.startClientX) / curZoom;
        const dy = (lastClientY - st.draggingGroup.startClientY) / curZoom;
        setDraggingGroup((prev) => (prev ? { ...prev, dx, dy } : null));
      } else if (st.resizingFrame) {
        const dw = (lastClientX - st.resizingFrame.startClientX) / curZoom;
        const dh = (lastClientY - st.resizingFrame.startClientY) / curZoom;
        setResizingFrame((prev) => (prev ? { ...prev, dw, dh } : null));
      } else if (st.marquee) {
        const w = clientToWorld(lastClientX, lastClientY);
        setMarquee((prev) => (prev ? { ...prev, curWorldX: w.x, curWorldY: w.y } : null));
      } else if (st.wireDraft) {
        const w = clientToWorld(lastClientX, lastClientY);
        setWireDraft((prev) =>
          prev
            ? {
                ...prev,
                worldX: w.x,
                worldY: w.y,
                moved: prev.moved || Math.hypot(w.x - prev.worldX, w.y - prev.worldY) > 6,
              }
            : null,
        );
      }
    };

    const onMove = (ev: PointerEvent) => {
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      if (rafPending === 0) {
        rafPending = requestAnimationFrame(flushMove);
      }
    };

    const onUp = () => {
      if (rafPending !== 0) {
        cancelAnimationFrame(rafPending);
        rafPending = 0;
      }
      const st = manipLatestRef.current;
      if (st.draggingGroup && (Math.abs(st.draggingGroup.dx) > 2 || Math.abs(st.draggingGroup.dy) > 2)) {
        for (const [nid, orig] of Object.entries(st.draggingGroup.origins)) {
          st.onUpdateNode(nid, {
            x: Math.round(orig.x + st.draggingGroup.dx),
            y: Math.round(orig.y + st.draggingGroup.dy),
          });
        }
      }
      if (st.resizingFrame && (Math.abs(st.resizingFrame.dw) > 2 || Math.abs(st.resizingFrame.dh) > 2)) {
        st.onUpdateNode(st.resizingFrame.frameId, {
          width: Math.max(360, Math.round(st.resizingFrame.origW + st.resizingFrame.dw)),
          height: Math.max(240, Math.round(st.resizingFrame.origH + st.resizingFrame.dh)),
        });
      }
      if (st.marquee) {
        const x1 = Math.min(st.marquee.startWorldX, st.marquee.curWorldX);
        const y1 = Math.min(st.marquee.startWorldY, st.marquee.curWorldY);
        const x2 = Math.max(st.marquee.startWorldX, st.marquee.curWorldX);
        const y2 = Math.max(st.marquee.startWorldY, st.marquee.curWorldY);
        if (x2 - x1 > 8 || y2 - y1 > 8) {
          const hits = st.nodes
            .filter((n) => n.kind !== 'frame')
            .filter((n) => {
              const nw = Math.max(n.width, 304);
              return n.x + nw >= x1 && n.x <= x2 && n.y + n.height >= y1 && n.y <= y2;
            })
            .map((n) => n.id);
          setMultiSelectedIds(hits);
          st.onSelectNode(hits[0] ?? null);
        }
      }
      if (st.wireDraft && st.wireDraft.moved) {
        if (st.hoveredTargetNodeId && st.hoveredTargetNodeId !== st.wireDraft.nodeId) {
          st.onConnectNodes({
            fromNode: st.wireDraft.nodeId,
            fromPort: st.wireDraft.port,
            toNode: st.hoveredTargetNodeId,
            toPort: 'in',
            kind: st.wireDraft.kind,
          });
        }
        setWireDraft(null);
      }

      setDraggingGroup(null);
      setResizingFrame(null);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      if (rafPending !== 0) cancelAnimationFrame(rafPending);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isManipulatingNode]);

  const getEffectiveRect = (node: OrbisCanvasNode) => {
    const dragOrigin = draggingGroup?.origins[node.id];
    const x = dragOrigin && draggingGroup ? Math.round(dragOrigin.x + draggingGroup.dx) : node.x;
    const y = dragOrigin && draggingGroup ? Math.round(dragOrigin.y + draggingGroup.dy) : node.y;
    const width =
      resizingFrame?.frameId === node.id
        ? Math.max(360, Math.round(resizingFrame.origW + resizingFrame.dw))
        : node.kind === 'frame'
          ? node.width
          : Math.max(node.width, 304);
    const height =
      resizingFrame?.frameId === node.id
        ? Math.max(240, Math.round(resizingFrame.origH + resizingFrame.dh))
        : node.height;
    return { x, y, width, height };
  };

  const startNodeDrag = (node: OrbisCanvasNode, e: React.PointerEvent) => {
    if (e.button === 1 || spaceHeldRef.current) return;
    e.stopPropagation();
    const isInMulti = multiSelectedIds.includes(node.id);
    if (!isInMulti) {
      setMultiSelectedIds([node.id]);
      onSelectNode(node.id);
    }

    const origins: Record<string, { x: number; y: number }> = {
      [node.id]: { x: node.x, y: node.y },
    };

    if (node.kind === 'frame') {
      for (const child of snapshot.nodes) {
        if (child.id === node.id || child.kind === 'frame') continue;
        const cx = child.x + Math.max(child.width, 304) / 2;
        const cy = child.y + child.height / 2;
        const insideBounds =
          cx >= node.x && cx <= node.x + node.width && cy >= node.y && cy <= node.y + node.height;
        if (child.parentFrameId === node.id || insideBounds) {
          origins[child.id] = { x: child.x, y: child.y };
        }
      }
    } else if (isInMulti && multiSelectedIds.length > 1) {
      for (const id of multiSelectedIds) {
        const peer = nodeMap.get(id);
        if (peer) origins[id] = { x: peer.x, y: peer.y };
      }
    }

    setDraggingGroup({
      primaryId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origins,
      dx: 0,
      dy: 0,
    });
  };

  // Generous 1800px overscan AABB culling synced only when camera settles (0 React re-renders while panning!)
  const visibleNodes = useMemo(() => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return snapshot.nodes;
    const minWorldX = (-cullCam.x - 1800) / cullCam.zoom;
    const minWorldY = (-cullCam.y - 1800) / cullCam.zoom;
    const maxWorldX = (viewportSize.width - cullCam.x + 1800) / cullCam.zoom;
    const maxWorldY = (viewportSize.height - cullCam.y + 1800) / cullCam.zoom;
    return snapshot.nodes.filter((node) => {
      const rect = getEffectiveRect(node);
      return (
        rect.x + rect.width >= minWorldX &&
        rect.x <= maxWorldX &&
        rect.y + rect.height >= minWorldY &&
        rect.y <= maxWorldY
      );
    });
  }, [snapshot.nodes, viewportSize, cullCam, draggingGroup, resizingFrame]);

  const frameNodes = useMemo(() => visibleNodes.filter((n) => n.kind === 'frame'), [visibleNodes]);
  const cardNodes = useMemo(() => visibleNodes.filter((n) => n.kind !== 'frame'), [visibleNodes]);
  const isCompactLod = zoomPercent < 45;

  const spawnWorldCenter = () => {
    const cam = camRef.current;
    const vw = viewportSize.width || 1280;
    const vh = viewportSize.height || 760;
    const cx = leftSidebarInset + (vw - leftSidebarInset) / 2;
    const cy = 64 + (vh - 120) / 2;
    return {
      x: Math.round((cx - cam.x) / cam.zoom - 155),
      y: Math.round((cy - cam.y) / cam.zoom - 115),
    };
  };

  const activeLoopNode = activeLoopSandboxNodeId ? nodeMap.get(activeLoopSandboxNodeId) ?? null : null;
  const usableDockOffset = leftSidebarInset > 0 ? Math.round(leftSidebarInset / 2) : 0;

  return (
    <div
      ref={viewportRef}
      data-testid="workbench-process-canvas"
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-canvas-hud]')) return;

        if (e.button === 1 || (e.button === 0 && spaceHeldRef.current)) {
          e.preventDefault();
          beginPanSession(e, { immediate: true, startedOnCardOrButton: true });
          return;
        }

        if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasBackdrop) return;
        setWireDraft(null);
        setHoveredEdgeId(null);
        setEditingTitleId(null);
        setWorkshopMenuOpen(false);
        if (e.shiftKey) {
          onSelectNode(null);
          setMultiSelectedIds([]);
          const w = clientToWorld(e.clientX, e.clientY);
          setMarquee({ startWorldX: w.x, startWorldY: w.y, curWorldX: w.x, curWorldY: w.y });
          return;
        }
        beginPanSession(e, { immediate: true, startedOnPureBackdrop: true });
      }}
      onPointerMove={(e) => {
        updatePanSession(e);
      }}
      onPointerUp={(e) => {
        endPanSession(e, () => {
          onSelectNode(null);
          setMultiSelectedIds([]);
        });
      }}
      onPointerCancel={(e) => {
        endPanSession(e);
      }}
      className={cn(
        'relative w-full h-full overflow-hidden bg-ol-bg-canvas text-ol-text-default select-none',
        isPanning ? 'cursor-grabbing' : spaceHeld ? 'cursor-grab' : 'cursor-grab',
      )}
    >
      {/* Zero-Repaint GPU-Tiled Infinite Dot & Major Grid Layer */}
      <div
        ref={gridLayerRef}
        aria-hidden="true"
        className="absolute -inset-[240px] pointer-events-none will-change-transform"
        style={{
          backgroundImage: [
            'radial-gradient(circle, var(--ol-canvas-dot) 1.15px, transparent 1.15px)',
            'linear-gradient(to right, var(--ol-canvas-line) 1px, transparent 1px)',
            'linear-gradient(to bottom, var(--ol-canvas-line) 1px, transparent 1px)',
          ].join(', '),
          backgroundSize: '24px 24px, 120px 120px, 120px 120px',
        }}
      />
      {/* Calm, Minimal Empty Canvas State */}
      {snapshot.nodes.length === 0 && (
        <div
          data-canvas-backdrop="true"
          style={{ paddingLeft: leftSidebarInset }}
          className="absolute inset-0 z-10 flex items-center justify-center p-6 pointer-events-none"
        >
          <div className="max-w-md rounded-ol-16 border border-ol-border-l1 bg-ol-bg-float shadow-ol-300 p-7 text-center space-y-4 pointer-events-auto">
            <div className="space-y-1.5">
              <h2 className="text-ol-heading-lg text-ol-text-default m-0">开始构思你的游戏</h2>
              <p className="text-ol-body-md text-ol-text-secondary m-0">
                放置参考色板、资产工坊与玩法循环，验证通过后一键发布至代码仓。
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <Button
                size="md"
                variant="invert"
                leadIcon={<SparklesIcon size={15} />}
                onClick={onSeedStarterWorkflow}
              >
                铺设示例工作流
              </Button>
              <Button
                size="md"
                variant="outline"
                leadIcon={<WorkflowIcon size={15} />}
                onClick={() => {
                  const pos = spawnWorldCenter();
                  onCreateNode('workshop', { ...pos, workshopId: 'orbis.stylized-flora' });
                }}
              >
                新建资产工坊
              </Button>
              <Button
                size="md"
                variant="outline"
                leadIcon={<LoomGraphIcon size={15} />}
                onClick={() => onCreateNode('gameplay', spawnWorldCenter())}
              >
                新建玩法循环
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* GPU-Composited World Plane */}
      <div
        ref={planeRef}
        data-canvas-backdrop="true"
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          transform: `translate3d(${camRef.current.x.toFixed(2)}px, ${camRef.current.y.toFixed(2)}px, 0) scale(${camRef.current.zoom.toFixed(4)})`,
        }}
      >
        {/* 1. Architectural Grouping Frames Layer */}
        {frameNodes.map((frame) => {
          const rect = getEffectiveRect(frame);
          const isSelected = selectedNodeId === frame.id;
          return (
            <div
              key={frame.id}
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode(frame.id);
              }}
              className={cn(
                'group/frame absolute rounded-2xl border transition-[border-color,box-shadow]',
                'bg-ol-bg-float/40',
                isSelected
                  ? 'border-ol-border-highlight ring-2 ring-ol-border-ring'
                  : 'border-ol-border-l2 hover:border-ol-border-l3',
              )}
            >
              <div
                onPointerDown={(e) => startNodeDrag(frame, e)}
                className="px-4 py-2.5 flex items-center justify-between cursor-grab active:cursor-grabbing border-b border-ol-border-l1 bg-ol-bg-overlay/50 rounded-t-2xl"
              >
                {editingTitleId === frame.id ? (
                  <input
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={() => {
                      if (titleDraft.trim()) onUpdateNode(frame.id, { title: titleDraft.trim() });
                      setEditingTitleId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (titleDraft.trim()) onUpdateNode(frame.id, { title: titleDraft.trim() });
                        setEditingTitleId(null);
                      } else if (e.key === 'Escape') {
                        setEditingTitleId(null);
                      }
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="bg-ol-bg-input border border-ol-border-highlight rounded-ol-6 px-2 py-0.5 text-ol-heading-sm text-ol-text-default outline-none"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingTitleId(frame.id);
                      setTitleDraft(frame.title);
                    }}
                    className="text-ol-heading-sm text-ol-text-default flex items-center gap-2"
                    title="双击重命名分组"
                  >
                    <LayersIcon size={15} className="text-ol-text-secondary" />
                    <span>{frame.title}</span>
                  </span>
                )}

                <div className="flex items-center gap-1 opacity-0 group-hover/frame:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMentionNode(frame);
                    }}
                    className="h-6 px-2 rounded-ol-6 text-ol-body-xs font-medium text-ol-text-highlight hover:bg-ol-bg-highlight-subtle cursor-pointer"
                  >
                    @ 批注
                  </button>
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label="删除分组"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteNode(frame.id);
                    }}
                  >
                    <TrashIcon size={13} />
                  </IconButton>
                </div>
              </div>

              {/* Frame Bottom-Right Resize Handle */}
              <div
                title="拖拽调整分组尺寸"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectNode(frame.id);
                  setResizingFrame({
                    frameId: frame.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origW: frame.width,
                    origH: frame.height,
                    dw: 0,
                    dh: 0,
                  });
                }}
                className="absolute right-1.5 bottom-1.5 size-4 cursor-nwse-resize rounded-sm opacity-0 group-hover/frame:opacity-100 flex items-end justify-end p-0.5"
              >
                <span className="size-2.5 border-r-2 border-b-2 border-ol-text-tertiary rounded-br-[2px]" />
              </div>
            </div>
          );
        })}

        {/* 2. Unclipped SVG Bezier Edges + Live Drag-Wire Preview Layer */}
        <svg width="1" height="1" className="absolute top-0 left-0 overflow-visible pointer-events-none z-[12]">
          {snapshot.edges.map((edge: OrbisCanvasEdge) => {
            const fromNode = nodeMap.get(edge.fromNode);
            const toNode = nodeMap.get(edge.toNode);
            if (!fromNode || !toNode) return null;
            const rFrom = getEffectiveRect(fromNode);
            const rTo = getEffectiveRect(toNode);
            const x1 = rFrom.x + rFrom.width;
            const y1 = rFrom.y + 48;
            const x2 = rTo.x;
            const y2 = rTo.y + 48;
            const ctrl = Math.max(64, Math.abs(x2 - x1) * 0.45);
            const d = `M ${x1} ${y1} C ${x1 + ctrl} ${y1}, ${x2 - ctrl} ${y2}, ${x2} ${y2}`;
            const meta = EDGE_META[edge.kind] ?? { color: '#94a3b8', label: '连接' };
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            const isHovered = hoveredEdgeId === edge.id;
            const isRelated = selectedNodeId === edge.fromNode || selectedNodeId === edge.toNode;

            return (
              <g
                key={edge.id}
                onMouseEnter={() => setHoveredEdgeId(edge.id)}
                onMouseLeave={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
              >
                {/* Wide Invisible Hit Area for Easy Hover & Disconnect */}
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  className="pointer-events-auto cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHoveredEdgeId((prev) => (prev === edge.id ? null : edge.id));
                  }}
                />
                <path
                  d={d}
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={isHovered || isRelated ? 2.75 : 2}
                  strokeDasharray={meta.dashed ? '6 5' : undefined}
                  opacity={isHovered || isRelated ? 0.96 : 0.68}
                />
                <circle cx={x1} cy={y1} r={3} fill={meta.color} opacity={0.9} />
                <circle cx={x2} cy={y2} r={3.5} fill={meta.color} opacity={0.95} />

                {isHovered && (
                  <g
                    transform={`translate(${midX}, ${midY})`}
                    className="pointer-events-auto cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDisconnectEdge(edge.id);
                    }}
                  >
                    <rect
                      x={-44}
                      y={-12}
                      width={88}
                      height={24}
                      rx={12}
                      fill="var(--color-ol-bg-float)"
                      stroke={meta.color}
                      strokeWidth={1.25}
                    />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      fill="var(--color-ol-text-default)"
                      fontSize={11.5}
                      fontWeight={500}
                    >
                      {meta.label} ×
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Live Rubber-Band Wire Preview While Dragging/Connecting */}
          {wireDraft && (() => {
            const srcNode = nodeMap.get(wireDraft.nodeId);
            if (!srcNode) return null;
            const rSrc = getEffectiveRect(srcNode);
            const x1 = rSrc.x + rSrc.width;
            const y1 = rSrc.y + 48;
            const x2 = wireDraft.worldX;
            const y2 = wireDraft.worldY;
            const ctrl = Math.max(54, Math.abs(x2 - x1) * 0.42);
            const d = `M ${x1} ${y1} C ${x1 + ctrl} ${y1}, ${x2 - ctrl} ${y2}, ${x2} ${y2}`;
            const meta = EDGE_META[wireDraft.kind];
            return (
              <g>
                <path
                  d={d}
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  opacity={0.92}
                />
                <circle cx={x2} cy={y2} r={4.5} fill={meta.color} />
              </g>
            );
          })()}
        </svg>

        {/* Marquee Selection Box */}
        {marquee && (
          <div
            style={{
              left: Math.min(marquee.startWorldX, marquee.curWorldX),
              top: Math.min(marquee.startWorldY, marquee.curWorldY),
              width: Math.abs(marquee.curWorldX - marquee.startWorldX),
              height: Math.abs(marquee.curWorldY - marquee.startWorldY),
            }}
            className="absolute rounded-lg border border-ol-border-highlight bg-ol-bg-highlight-subtle pointer-events-none z-30"
          />
        )}

        {/* 3. Interactive Protocol Cards Layer */}
        {cardNodes.map((node) => {
          const rect = getEffectiveRect(node);
          const isSelected = selectedNodeId === node.id || multiSelectedIds.includes(node.id);
          const isWireTarget = Boolean(
            wireDraft && wireDraft.nodeId !== node.id && hoveredTargetNodeId === node.id,
          );
          const canDrill = node.kind === 'asset' || node.kind === 'workshop' || node.kind === 'gameplay';
          const cands = node.candidates ?? [];
          const adoptedSha = node.contentRef?.sha256;
          const hasDeliverable = node.status === 'adopted' || Boolean(adoptedSha);
          const delivery = node.extensions?.['orbisloom.delivery'];
          const wsManifest =
            node.kind === 'workshop'
              ? workshopMap.get(String(node.payload?.workshopId ?? ''))
              : undefined;
          const isRunningWs = Boolean(pendingOps[`workshop.run:${node.id}`]);
          const kindStyle = NODE_KIND_STYLE[node.kind];

          return (
            <div
              key={node.id}
              data-testid={`canvas-node-${node.kind}`}
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
              }}
              onPointerEnter={() => {
                if (wireDraft && wireDraft.nodeId !== node.id) {
                  setHoveredTargetNodeId(node.id);
                }
              }}
              onPointerLeave={() => {
                if (hoveredTargetNodeId === node.id) {
                  setHoveredTargetNodeId(null);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (inspectArmed) {
                  onMentionNode(node);
                  return;
                }
                if (wireDraft && !wireDraft.moved && wireDraft.nodeId !== node.id) {
                  onConnectNodes({
                    fromNode: wireDraft.nodeId,
                    fromPort: wireDraft.port,
                    toNode: node.id,
                    toPort: 'in',
                    kind: wireDraft.kind,
                  });
                  setWireDraft(null);
                  return;
                }
                if (e.shiftKey) {
                  setMultiSelectedIds((prev) =>
                    prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
                  );
                } else {
                  setMultiSelectedIds([node.id]);
                }
                onSelectNode(node.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (canDrill) onDrillNode(node.id);
              }}
              className={cn(
                'group/card absolute rounded-2xl border bg-ol-bg-float shadow-ol-200 transition-[border-color,box-shadow]',
                isWireTarget
                  ? 'border-ol-border-highlight ring-2 ring-ol-border-ring z-25'
                  : isSelected
                    ? 'border-ol-border-highlight ring-2 ring-ol-border-ring z-20'
                    : 'border-ol-border-l2 hover:border-ol-border-l3 z-15',
              )}
            >
              {/* Subtle Top Domain Accent Bar */}
              <div className={cn('h-1 w-full rounded-t-2xl opacity-85', kindStyle.accentBg)} />

              {/* Input Port Pin */}
              <button
                type="button"
                title={wireDraft ? '松手或点击完成连接' : '输入端口'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (wireDraft && wireDraft.nodeId !== node.id) {
                    onConnectNodes({
                      fromNode: wireDraft.nodeId,
                      fromPort: wireDraft.port,
                      toNode: node.id,
                      toPort: 'in',
                      kind: wireDraft.kind,
                    });
                    setWireDraft(null);
                  }
                }}
                className={cn(
                  'absolute -left-2 top-[42px] size-3.5 rounded-full border-2 border-ol-bg-float transition-transform cursor-pointer',
                  wireDraft && wireDraft.nodeId !== node.id
                    ? 'bg-sky-400 scale-125 shadow-sm'
                    : 'bg-ol-border-l3 opacity-0 group-hover/card:opacity-100 hover:scale-125 hover:bg-sky-400',
                )}
              />

              {/* Output Port Pin (Supports Both Drag-to-Connect and Click-to-Connect) */}
              <button
                type="button"
                title="拖拽或点击拉出连接线"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const w = clientToWorld(e.clientX, e.clientY);
                  const kind = defaultEdgeKindForNode(node.kind);
                  setWireDraft((prev) =>
                    prev && !prev.moved && prev.nodeId === node.id
                      ? null
                      : {
                          nodeId: node.id,
                          port: 'out',
                          kind,
                          worldX: w.x,
                          worldY: w.y,
                          moved: false,
                        },
                  );
                }}
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  'absolute -right-2 top-[42px] size-3.5 rounded-full border-2 border-ol-bg-float transition-transform cursor-crosshair',
                  wireDraft?.nodeId === node.id
                    ? 'bg-amber-400 scale-125 shadow-sm opacity-100'
                    : 'bg-sky-400 opacity-0 group-hover/card:opacity-100 hover:scale-125',
                )}
              />

              {/* Card Drag Header */}
              <div
                onPointerDown={(e) => startNodeDrag(node, e)}
                className="px-4 py-3 border-b border-ol-border-l1 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Badge tone={kindStyle.tone} size="sm">
                    {kindStyle.label}
                  </Badge>
                  {editingTitleId === node.id ? (
                    <input
                      autoFocus
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={() => {
                        if (titleDraft.trim()) onUpdateNode(node.id, { title: titleDraft.trim() });
                        setEditingTitleId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (titleDraft.trim()) onUpdateNode(node.id, { title: titleDraft.trim() });
                          setEditingTitleId(null);
                        } else if (e.key === 'Escape') {
                          setEditingTitleId(null);
                        }
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className="flex-1 min-w-0 bg-ol-bg-input border border-ol-border-highlight rounded-ol-6 px-2 py-0.5 text-ol-heading-sm text-ol-text-default outline-none"
                    />
                  ) : (
                    <span
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingTitleId(node.id);
                        setTitleDraft(node.title);
                      }}
                      className="text-ol-heading-sm text-ol-text-default truncate"
                      title={`${node.title}（双击标题可重命名）`}
                    >
                      {node.title}
                    </span>
                  )}
                </div>

                <div
                  className={cn(
                    'flex items-center gap-1 shrink-0 transition-opacity',
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100',
                  )}
                >
                  <Tooltip content="生成 @ 批注令牌">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMentionNode(node);
                      }}
                      className="h-7 px-2 rounded-ol-6 bg-ol-bg-overlay hover:bg-ol-bg-highlight-subtle text-ol-body-xs font-mono font-semibold text-ol-text-highlight cursor-pointer"
                    >
                      @
                    </button>
                  </Tooltip>
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label="删除卡片"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteNode(node.id);
                    }}
                  >
                    <TrashIcon size={13} />
                  </IconButton>
                </div>
              </div>

              {/* Card Body (Hidden only at extreme zoomed-out overview < 45%) */}
              {!isCompactLod && (
                <div className="p-4 space-y-3 text-ol-body-md text-ol-text-default">
                  {/* REFERENCE CARD */}
                  {node.kind === 'reference' && (
                    <>
                      <div className="text-ol-body-md text-ol-text-secondary leading-relaxed">
                        {String(node.payload?.moodNote ?? '记录画面基调、材质触感或核心参考氛围')}
                      </div>
                      {Array.isArray(node.payload?.palette) && (
                        <div className="flex items-center gap-2 pt-0.5">
                          {(node.payload.palette as string[]).map((hex) => (
                            <Tooltip key={hex} content={hex}>
                              <div
                                className="flex-1 h-9 rounded-ol-8 border border-ol-border-l2 shadow-xs transition-transform hover:scale-105"
                                style={{ backgroundColor: hex }}
                              />
                            </Tooltip>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* NOTE CARD */}
                  {node.kind === 'note' && (
                    <div className="space-y-2.5">
                      <textarea
                        rows={4}
                        value={String(node.payload?.text ?? node.payload?.markdown ?? '')}
                        placeholder="输入设计灵感或世界观备注…"
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdateNode(node.id, { payload: { ...node.payload, text: e.target.value } })
                        }
                        className="w-full rounded-ol-8 bg-ol-bg-input border border-ol-border-l1 p-2.5 text-ol-body-md text-ol-text-default leading-relaxed resize-none outline-none focus:border-ol-border-highlight"
                      />
                      {Array.isArray(node.payload?.palette) && (
                        <div className="flex items-center gap-1.5">
                          {(node.payload.palette as string[]).map((hex) => (
                            <span
                              key={hex}
                              className="h-5 flex-1 rounded-ol-6 border border-ol-border-l2"
                              style={{ backgroundColor: hex }}
                              title={hex}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TASK CARD */}
                  {node.kind === 'task' && (() => {
                    const checklist = Array.isArray(node.payload?.checklist)
                      ? (node.payload.checklist as Array<{ text: string; done: boolean }>)
                      : [];
                    const doneCount = checklist.filter((i) => i.done).length;
                    const draftItem = newTaskInputs[node.id] ?? '';
                    return (
                      <div className="space-y-2.5">
                        {checklist.length > 0 && (
                          <div className="flex items-center justify-between text-ol-body-xs text-ol-text-tertiary">
                            <span>进度</span>
                            <span className="font-mono">
                              {doneCount}/{checklist.length}
                            </span>
                          </div>
                        )}
                        <div className="space-y-2">
                          {checklist.map((item, idx) => (
                            <label
                              key={idx}
                              onPointerDown={(e) => e.stopPropagation()}
                              className="flex items-start gap-2.5 cursor-pointer group/item"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(item.done)}
                                className="mt-1 size-4 accent-blue-500 rounded cursor-pointer"
                                onChange={(e) => {
                                  const list = [...checklist];
                                  list[idx] = { ...item, done: e.target.checked };
                                  onUpdateNode(node.id, { payload: { ...node.payload, checklist: list } });
                                }}
                              />
                              <span
                                className={cn(
                                  'text-ol-body-md leading-snug',
                                  item.done ? 'line-through text-ol-text-tertiary' : 'text-ol-text-default',
                                )}
                              >
                                {item.text}
                              </span>
                            </label>
                          ))}
                        </div>
                        <form
                          onPointerDown={(e) => e.stopPropagation()}
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!draftItem.trim()) return;
                            onUpdateNode(node.id, {
                              payload: {
                                ...node.payload,
                                checklist: [...checklist, { text: draftItem.trim(), done: false }],
                              },
                            });
                            setNewTaskInputs((prev) => ({ ...prev, [node.id]: '' }));
                          }}
                        >
                          <Input
                            size="sm"
                            value={draftItem}
                            onChange={(e) => setNewTaskInputs((prev) => ({ ...prev, [node.id]: e.target.value }))}
                            placeholder="+ 添加待办项，回车保存"
                          />
                        </form>
                      </div>
                    );
                  })()}

                  {/* WORKSHOP GENERATOR CARD */}
                  {node.kind === 'workshop' && (
                    <div className="space-y-3">
                      {wsManifest?.description && (
                        <div className="text-ol-body-sm text-ol-text-secondary line-clamp-2 leading-relaxed">
                          {wsManifest.description}
                        </div>
                      )}
                      <div className="space-y-2">
                        {(wsManifest?.exposedInputs ?? []).slice(0, 4).map((inp) => {
                          const curInputs =
                            node.payload?.inputs && typeof node.payload.inputs === 'object'
                              ? (node.payload.inputs as Record<string, unknown>)
                              : {};
                          const val = curInputs[inp.name] ?? inp.defaultValue ?? '';
                          return (
                            <div key={inp.name} className="flex items-center justify-between gap-3">
                              <span className="text-ol-body-sm text-ol-text-secondary shrink-0">{inp.label}</span>
                              <input
                                type={inp.type === 'number' ? 'number' : 'text'}
                                value={String(val)}
                                onPointerDown={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const nextVal =
                                    inp.type === 'number' ? Number(e.target.value) : e.target.value;
                                  onUpdateNode(node.id, {
                                    payload: {
                                      ...node.payload,
                                      inputs: { ...curInputs, [inp.name]: nextVal },
                                    },
                                  });
                                }}
                                className="w-[148px] h-8 px-2.5 rounded-ol-8 bg-ol-bg-input border border-ol-border-l1 text-ol-body-sm font-mono text-ol-text-default outline-none focus:border-ol-border-highlight"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {wsManifest && wsManifest.qaGates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {wsManifest.qaGates.map((g) => (
                            <Badge key={g.id} tone="success" size="sm">
                              ✓ {g.title}
                            </Badge>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-ol-border-l1">
                        <Button
                          size="sm"
                          variant="invert"
                          loading={isRunningWs}
                          leadIcon={<PlayIcon size={13} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunWorkshopNode(node.id);
                          }}
                        >
                          生成候选资产
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDrillNode(node.id);
                          }}
                        >
                          3D 展台 ↗
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* ASSET CANDIDATE CARD */}
                  {node.kind === 'asset' && (
                    <div className="space-y-3">
                      {delivery && (
                        <div className="rounded-ol-8 bg-ol-status-success-surface border border-ol-status-success-border px-2.5 py-1.5 text-ol-body-xs text-ol-status-success flex items-center justify-between gap-2">
                          <span className="font-medium shrink-0">
                            ✓ 已发布至{delivery.deliveryRoute === 'shared_vault' ? '共享仓' : '游戏仓'}
                          </span>
                          <span className="font-mono truncate opacity-85" title={delivery.repoRelPath}>
                            {delivery.repoRelPath}
                          </span>
                        </div>
                      )}

                      <div className="space-y-1.5 max-h-[148px] overflow-y-auto" data-canvas-scroll-lock="true">
                        {cands.length === 0 ? (
                          <div className="text-ol-body-sm text-ol-text-secondary py-1">
                            {adoptedSha ? '已关联正式资产文件，可进入 3D 展台检视' : '等待上游工坊生成候选方案'}
                          </div>
                        ) : (
                          cands.map((c) => {
                            const candSha = c.artifactRef.sha256;
                            const isAdopted = Boolean(candSha && adoptedSha === candSha);
                            return (
                              <div
                                key={c.candidateId}
                                className={cn(
                                  'rounded-ol-8 border px-3 py-2 flex items-center justify-between gap-2',
                                  isAdopted
                                    ? 'border-ol-status-success-border bg-ol-status-success-surface'
                                    : 'border-ol-border-l1 bg-ol-bg-overlay',
                                )}
                              >
                                <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                                  {c.label}
                                </span>
                                {isAdopted ? (
                                  <Badge tone="success" size="sm">
                                    已选用
                                  </Badge>
                                ) : (
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onAdoptCandidate(node.id, c.candidateId);
                                    }}
                                  >
                                    选用
                                  </Button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-ol-border-l1">
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDrillNode(node.id);
                          }}
                        >
                          3D 展台检视
                        </Button>
                        {hasDeliverable && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="invert"
                                trailingIcon={<ChevronDownIcon size={13} />}
                                onClick={(e) => e.stopPropagation()}
                              >
                                发布
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-[200px]">
                              <DropdownMenuItem
                                icon={<SparklesIcon />}
                                onSelect={() => onPublishNode(node.id, 'shared_vault')}
                              >
                                发布到共享资产仓 (L3)
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                icon={<PackageIcon />}
                                onSelect={() => onPublishNode(node.id, 'game_local')}
                              >
                                发布到当前游戏仓 (L4)
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>
                  )}

                  {/* SIMULATABLE GAMEPLAY LOOP CARD */}
                  {node.kind === 'gameplay' && (() => {
                    const spec = getLoopSpec(node);
                    const stepState = loopStepStates[node.id];
                    const trace = loopTraces[node.id];
                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-3 gap-2">
                          {spec.pools.slice(0, 3).map((pool) => {
                            const val = stepState ? (stepState.pools[pool.id] ?? pool.initial) : pool.initial;
                            return (
                              <div
                                key={pool.id}
                                className="rounded-ol-8 bg-ol-bg-overlay border border-ol-border-l1 px-2.5 py-2"
                              >
                                <div className="text-ol-body-xs text-ol-text-secondary truncate">{pool.label}</div>
                                <div className="text-ol-body-lg font-mono font-semibold text-ol-text-default tabular-nums mt-0.5">
                                  {val}
                                  {pool.max !== undefined && (
                                    <span className="text-ol-body-xs text-ol-text-tertiary font-normal">
                                      /{pool.max}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {trace && (
                          <div
                            className={cn(
                              'rounded-ol-8 px-3 py-1.5 text-ol-body-xs font-medium flex items-center justify-between',
                              !trace.diagnostics.deadlockFree
                                ? 'bg-ol-status-warning-surface border border-ol-status-warning-border text-ol-status-warning'
                                : 'bg-ol-status-success-surface border border-ol-status-success-border text-ol-status-success',
                            )}
                          >
                            <span>
                              {!trace.diagnostics.deadlockFree
                                ? `第 ${trace.diagnostics.deadlockAtTick} 步出现死锁`
                                : `✓ ${trace.steps.length} 步模拟通过`}
                            </span>
                            {trace.diagnostics.starvedPoolIds.length > 0 && (
                              <span>枯竭: {trace.diagnostics.starvedPoolIds.length}</span>
                            )}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-ol-border-l1">
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="outline"
                              leadIcon={<StepForwardIcon size={12} />}
                              onClick={(e) => {
                                e.stopPropagation();
                                onStepLoop(node.id);
                              }}
                            >
                              单步
                            </Button>
                            <Button
                              size="xs"
                              variant="subtle"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSimulateLoop(node.id, { steps: 150, seed: 42 });
                              }}
                            >
                              模拟 150 步
                            </Button>
                          </div>
                          <Button
                            size="sm"
                            variant="invert"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDrillNode(node.id);
                            }}
                          >
                            进入沙盘 ↗
                          </Button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Subtle Active Click-Wire Hint */}
      {wireDraft && !wireDraft.moved && (
        <div
          style={{ marginLeft: usableDockOffset }}
          className="absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-full border border-ol-border-highlight bg-ol-bg-float px-4 py-1.5 text-ol-body-sm text-ol-text-default shadow-ol-200 flex items-center gap-3"
        >
          <span>点击目标卡片完成连接</span>
          <button
            type="button"
            onClick={() => setWireDraft(null)}
            className="text-ol-body-xs text-ol-text-secondary hover:text-ol-text-default cursor-pointer"
          >
            取消
          </button>
        </div>
      )}

      {/* Bottom-Center Creation Dock */}
      <div
        data-canvas-hud="true"
        data-testid="canvas-bottom-toolbar"
        className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30"
      >
        <FloatingToolbar className="px-2.5 gap-1">
          <Button
            size="sm"
            variant="ghost"
            leadIcon={<LayersIcon size={14} />}
            onClick={() => onCreateNode('frame', spawnWorldCenter())}
          >
            分组
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leadIcon={<ImageIcon size={14} />}
            onClick={() => onCreateNode('reference', spawnWorldCenter())}
          >
            灵感
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leadIcon={<PlusIcon size={14} />}
            onClick={() => onCreateNode('note', spawnWorldCenter())}
          >
            便签
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onCreateNode('task', spawnWorldCenter())}
          >
            待办
          </Button>
          <Button
            size="sm"
            variant="subtle"
            leadIcon={<LoomGraphIcon size={14} />}
            onClick={() => onCreateNode('gameplay', spawnWorldCenter())}
          >
            玩法循环
          </Button>

          <ToolbarDivider />

          {/* Workshop Picker Popover */}
          <div className="relative">
            <Button
              size="sm"
              variant="invert"
              leadIcon={<WorkflowIcon size={14} />}
              trailingIcon={<ChevronDownIcon size={13} />}
              onClick={() => setWorkshopMenuOpen((v) => !v)}
            >
              资产工坊
            </Button>
            {workshopMenuOpen && (
              <div className="absolute bottom-12 left-0 w-[336px] rounded-ol-12 border border-ol-border-l1 bg-ol-bg-float shadow-ol-300 p-2 space-y-1">
                {workshops.map((ws) => (
                  <button
                    key={ws.workshopId}
                    type="button"
                    onClick={() => {
                      onCreateNode('workshop', { ...spawnWorldCenter(), workshopId: ws.workshopId });
                      setWorkshopMenuOpen(false);
                    }}
                    className="w-full text-left rounded-ol-8 p-2.5 hover:bg-ol-bg-overlay-hover transition-colors cursor-pointer space-y-1"
                  >
                    <div className="text-ol-body-md font-semibold text-ol-text-default flex items-center justify-between">
                      <span>{ws.title}</span>
                      <Badge tone="neutral" size="sm">
                        v{ws.version}
                      </Badge>
                    </div>
                    <div className="text-ol-body-xs text-ol-text-secondary line-clamp-2">{ws.description}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <ToolbarDivider />

          <Tooltip content="撤销 (Ctrl+Z)">
            <IconButton size="sm" variant="ghost" aria-label="撤销" onClick={onUndo}>
              <UndoIcon size={15} />
            </IconButton>
          </Tooltip>

          <Tooltip content="点击任意卡片生成 @ 批注令牌">
            <Button
              size="sm"
              variant={inspectArmed ? 'highlight' : 'ghost'}
              leadIcon={<FocusIcon size={14} />}
              onClick={onToggleInspectArm}
            >
              @ 批注
            </Button>
          </Tooltip>
        </FloatingToolbar>
      </div>

      {/* Bottom-Right Zoom & Fit-to-View Navigation Control */}
      <div data-canvas-hud="true" className="absolute bottom-4 right-4 z-30">
        <FloatingToolbar density="compact" className="gap-0.5 px-1.5">
          <button
            type="button"
            aria-label="缩小画布"
            onClick={() => zoomBy(0.86)}
            className="size-7 rounded-ol-6 text-ol-body-md text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => animateCameraTo({ x: camRef.current.x, y: camRef.current.y, zoom: 1 }, 180)}
            className="h-7 px-2 rounded-ol-6 text-ol-mono-xs font-mono text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer tabular-nums"
            title="重置缩放至 100%"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            aria-label="放大画布"
            onClick={() => zoomBy(1.16)}
            className="size-7 rounded-ol-6 text-ol-body-md text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer"
          >
            +
          </button>
          <ToolbarDivider />
          <Button size="xs" variant="ghost" onClick={fitToContent}>
            适配视口
          </Button>
        </FloatingToolbar>
      </div>

      {/* Secondary View: Gameplay Loop Sandbox */}
      {activeLoopNode && (() => {
        const spec = getLoopSpec(activeLoopNode);
        const stepState = loopStepStates[activeLoopNode.id];
        const trace = loopTraces[activeLoopNode.id];
        const actions = spec.nodes.filter((n) => n.kind === 'action');
        const rules = spec.nodes.filter((n) => n.kind !== 'action');
        const fireCounts: Record<string, number> = {};
        if (trace) {
          for (const st of trace.steps) {
            for (const nid of st.triggeredNodeIds) {
              fireCounts[nid] = (fireCounts[nid] ?? 0) + 1;
            }
          }
        }

        return (
          <div
            data-testid="gameplay-loop-sandbox-modal"
            data-canvas-scroll-lock="true"
            className="absolute inset-x-4 top-[64px] bottom-4 z-40 rounded-ol-16 border border-ol-border-l1 bg-ol-bg-float shadow-ol-300 flex flex-col overflow-hidden"
          >
            {/* Sandbox Header */}
            <div className="px-5 py-3.5 border-b border-ol-border-l1 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Button size="sm" variant="subtle" onClick={onCloseLoopSandbox}>
                  ← 返回画布
                </Button>
                <div className="flex items-center gap-2">
                  <LoomGraphIcon size={17} className="text-amber-400" />
                  <span className="text-ol-heading-md text-ol-text-default">{spec.title}</span>
                  <Badge tone="warning" size="sm">
                    玩法循环沙盘
                  </Badge>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {onOpenSecondaryView && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      onCloseLoopSandbox();
                      onOpenSecondaryView('loom');
                    }}
                  >
                    代码域与数值表 ↗
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  leadIcon={<RefreshIcon size={14} />}
                  onClick={() => onStepLoop(activeLoopNode.id, { reset: true })}
                >
                  重置
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  leadIcon={<PlayIcon size={14} />}
                  onClick={() => onSimulateLoop(activeLoopNode.id, { steps: 150, seed: 42 })}
                >
                  运行 150 步模拟
                </Button>
                <IconButton size="sm" variant="ghost" aria-label="关闭沙盘" onClick={onCloseLoopSandbox}>
                  <CloseIcon size={15} />
                </IconButton>
              </div>
            </div>

            {/* Sandbox Two-Column Body */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto">
              {/* Left Column: Interactive Step Playtest & Subsystem Toggles */}
              <div className="lg:col-span-5 p-5 border-r border-ol-border-l1 space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ol-heading-sm text-ol-text-default">
                      单步交互试玩（第 {stepState?.tick ?? 0} 步）
                    </span>
                    {stepState && stepState.availableActionIds.length === 0 && (
                      <Badge tone="danger" size="sm">
                        无可执行动作
                      </Badge>
                    )}
                  </div>

                  {/* Live Pools */}
                  <div className="grid grid-cols-3 gap-2.5">
                    {spec.pools.map((pool, idx) => {
                      const rawVal = stepState ? (stepState.pools[pool.id] ?? pool.initial) : pool.initial;
                      const numVal = Number(rawVal);
                      const pct =
                        Number.isFinite(numVal) && pool.max && pool.max > (pool.min ?? 0)
                          ? Math.min(100, Math.max(0, ((numVal - (pool.min ?? 0)) / (pool.max - (pool.min ?? 0))) * 100))
                          : Number.isFinite(numVal)
                            ? Math.min(100, Math.max(0, numVal))
                            : 100;
                      return (
                        <div
                          key={pool.id}
                          className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-3 space-y-1.5"
                        >
                          <div className="text-ol-body-xs text-ol-text-secondary truncate">{pool.label}</div>
                          <div className="text-ol-heading-md font-mono text-ol-text-default tabular-nums">
                            {rawVal}
                            {pool.max !== undefined && (
                              <span className="text-ol-body-xs text-ol-text-tertiary font-normal"> / {pool.max}</span>
                            )}
                          </div>
                          <div className="h-1.5 rounded-full bg-ol-bg-input overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: POOL_CHART_COLORS[idx % POOL_CHART_COLORS.length],
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2 pt-1">
                    {actions.map((act) => {
                      const isAvailable = stepState ? stepState.availableActionIds.includes(act.id) : true;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => onStepLoop(activeLoopNode.id, { invokedActionId: act.id })}
                          className={cn(
                            'w-full text-left rounded-ol-10 border p-3 transition-colors flex items-center justify-between gap-3',
                            isAvailable
                              ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle/60 hover:bg-ol-bg-highlight-subtle cursor-pointer'
                              : 'border-ol-border-l1 bg-ol-bg-overlay opacity-50 cursor-not-allowed',
                          )}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-ol-body-md font-semibold text-ol-text-default">{act.label}</div>
                            {act.guard && (
                              <div className="text-ol-mono-xs font-mono text-ol-text-secondary truncate">
                                条件：{formatLoopFormula(act.guard)}
                              </div>
                            )}
                          </div>
                          <Badge tone={isAvailable ? 'info' : 'neutral'} size="sm">
                            {isAvailable ? '▶ 执行' : '未满足'}
                          </Badge>
                        </button>
                      );
                    })}
                  </div>

                  {rules.length > 0 && (
                    <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-3 space-y-1.5">
                      <div className="text-ol-body-xs font-semibold text-ol-text-secondary">自动结算规则</div>
                      {rules.map((r) => (
                        <div key={r.id} className="text-ol-body-sm text-ol-text-default flex items-center justify-between">
                          <span>{r.label}</span>
                          <Badge tone="neutral" size="sm">
                            {r.trigger.mode}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Progressive Expansion Modules */}
                <div className="space-y-2.5 pt-3 border-t border-ol-border-l1">
                  <div className="text-ol-heading-sm text-ol-text-default">子系统模块开关</div>
                  {spec.modules.map((mod) => (
                    <div
                      key={mod.id}
                      className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone={mod.stage === 'core_loop' ? 'success' : 'ai'} size="sm">
                          {mod.stage === 'core_loop' ? '核心循环' : '拓展模块'}
                        </Badge>
                        <span className="text-ol-body-md font-medium text-ol-text-default truncate">{mod.title}</span>
                      </div>
                      <Switch
                        checked={mod.enabledInSim}
                        onCheckedChange={(checked) => onToggleLoopModule(activeLoopNode.id, mod.id, checked)}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column: Multi-Step Economy Chart & Coding Agent Handoff */}
              <div className="lg:col-span-7 p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ol-heading-sm text-ol-text-default">资源演化曲线与死锁检查</span>
                    {trace && (
                      <div className="flex items-center gap-2">
                        {trace.diagnostics.deadlockFree ? (
                          <Badge tone="success" size="md">
                            <CheckCircleIcon size={13} /> 零死锁通过 ({trace.steps.length} 步)
                          </Badge>
                        ) : (
                          <Badge tone="warning" size="md">
                            <AlertTriangleIcon size={13} /> 第 {trace.diagnostics.deadlockAtTick} 步死锁
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>

                  {/* SVG Economy Curve */}
                  <div className="rounded-ol-12 border border-ol-border-l1 bg-ol-bg-overlay p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-4 text-ol-body-sm">
                      {spec.pools.map((p, idx) => (
                        <span key={p.id} className="inline-flex items-center gap-2 text-ol-text-default">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: POOL_CHART_COLORS[idx % POOL_CHART_COLORS.length] }}
                          />
                          <span>{p.label}</span>
                        </span>
                      ))}
                    </div>

                    {trace && trace.steps.length > 0 ? (
                      <svg viewBox="0 0 560 190" className="w-full h-[200px] overflow-visible">
                        <line
                          x1={0}
                          y1={175}
                          x2={560}
                          y2={175}
                          stroke="var(--color-ol-border-l2)"
                          strokeWidth={1}
                        />
                        {spec.pools.map((pool, pIdx) => {
                          const values = trace.steps.map((s) => Number(s.expectedPools[pool.id] ?? 0));
                          const maxVal = Math.max(10, pool.max ?? 0, ...values);
                          const pts = values
                            .map((v, i) => {
                              const x = (i / Math.max(1, values.length - 1)) * 552 + 4;
                              const y = 170 - (v / maxVal) * 155;
                              return `${x.toFixed(1)},${y.toFixed(1)}`;
                            })
                            .join(' ');
                          return (
                            <polyline
                              key={pool.id}
                              fill="none"
                              stroke={POOL_CHART_COLORS[pIdx % POOL_CHART_COLORS.length]}
                              strokeWidth={2.25}
                              points={pts}
                            />
                          );
                        })}
                      </svg>
                    ) : (
                      <div className="h-[200px] flex items-center justify-center text-ol-body-md text-ol-text-secondary">
                        点击右上角「运行 150 步模拟」查看资源变化趋势
                      </div>
                    )}
                  </div>

                  {/* Action Firing Distribution */}
                  {trace && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {Object.entries(fireCounts).map(([nodeId, count]) => {
                        const def = spec.nodes.find((n) => n.id === nodeId);
                        return (
                          <div
                            key={nodeId}
                            className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-3 space-y-0.5"
                          >
                            <div className="text-ol-body-xs text-ol-text-secondary truncate">{def?.label ?? nodeId}</div>
                            <div className="text-ol-heading-sm font-mono text-ol-text-default">{count} 次触发</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Handoff to External Coding Agent */}
                <div className="rounded-ol-12 border border-ol-border-ai bg-ol-bg-ai-subtle p-4 space-y-3">
                  <div className="text-ol-heading-sm text-ol-text-default">移交 Agent 生成代码与单测</div>
                  <div className="flex items-center gap-2">
                    <Input
                      size="md"
                      value={handoffNote}
                      onChange={(e) => setHandoffNote(e.target.value)}
                      placeholder="补充落地目录或规则说明（可选）…"
                    />
                    <Button
                      size="md"
                      variant="invert"
                      leadIcon={<SparklesIcon size={14} />}
                      onClick={() => {
                        onHandoffLoop(activeLoopNode.id, handoffNote.trim() || undefined);
                        setHandoffNote('');
                      }}
                    >
                      @ 移交 Agent
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
