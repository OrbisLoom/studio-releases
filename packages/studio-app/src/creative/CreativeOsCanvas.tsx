import {
  CopyIcon,
  FocusIcon,
  LayersIcon,
  LockIcon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  WorkflowIcon,
} from '@orbisloom/icons';
import type {
  CreativeBoardCardLayout,
  CreativeDeliverableKind,
  CreativeDeliverableStatus,
  CreativeWorkspaceInfo,
  DeliverableDoc,
  ScratchItemDoc,
  WorkshopManifest,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  FloatingToolbar,
  Input,
  Spinner,
  ToolbarDivider,
} from '@orbisloom/ui';
import { memo, useCallback, useMemo, useRef, useState } from 'react';

import { useSmoothCanvasCamera } from '../canvas/useSmoothCanvasCamera';

export const DELIVERABLE_STATUS_META: Record<
  CreativeDeliverableStatus,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'ai' | 'success' }
> = {
  draft: { label: '草稿', tone: 'neutral' },
  ready: { label: '待制作', tone: 'info' },
  in_progress: { label: '制作中', tone: 'ai' },
  in_review: { label: '待验收', tone: 'warning' },
  accepted: { label: '已定稿', tone: 'success' },
};

export const DELIVERABLE_KIND_LABELS: Record<CreativeDeliverableKind, string> = {
  'asset-3d': '3D 模型资产',
  'ui-theme': '界面主题与组件',
  gameplay: '玩法循环与规则',
  level: '关卡与空间布局',
  character: '角色、动作与音效',
  persona: '角色设定档案',
  'video-shot': '镜头与分镜脚本',
  doc: '设计规格文档',
};

export interface CreativeOsCanvasProps {
  workspace: CreativeWorkspaceInfo | null;
  workshops: WorkshopManifest[];
  selectedId: string | null;
  leftInset: number;
  rightInset: number;
  pendingOps: Record<string, { label: string }>;
  onSelect: (id: string | null) => void;
  onOpen3DStage: (deliverableId: string) => void;
  onCreateScratch: (input: { title: string; scratchKind: ScratchItemDoc['scratchKind']; colors?: string[]; bodyMarkdown?: string }) => void;
  onDeleteScratch: (scratchId: string) => void;
  onPromoteScratch: (scratchId: string, milestone: string, kind: CreativeDeliverableKind) => void;
  onCreateMilestone: (input: { id: string; title: string; goal?: string }) => void;
  onCreateDeliverable: (input: {
    title: string;
    milestone: string;
    kind: CreativeDeliverableKind;
    workshopId?: string;
  }) => void;
  onChangeDeliverableStatus: (deliverableId: string, status: CreativeDeliverableStatus) => void;
  onToggleDod: (deliverableId: string, index: number, done: boolean) => void;
  onRunWorkshop: (deliverableId: string) => void;
  onCopyWorkOrder: (deliverableId: string) => void;
  onPushOverlay: (deliverableId: string) => void;
  onRejectDeliverable: (deliverableId: string, reason: string) => void;
  onSignOffDeliverable: (deliverableId: string) => void;
  onCardMove?: (cardKey: string, rect: CreativeBoardCardLayout) => void;
}

export function CreativeOsCanvas({
  workspace,
  workshops,
  selectedId,
  leftInset,
  rightInset,
  pendingOps,
  onSelect,
  onOpen3DStage,
  onCreateScratch,
  onDeleteScratch,
  onPromoteScratch,
  onCreateMilestone,
  onCreateDeliverable,
  onChangeDeliverableStatus,
  onToggleDod,
  onRunWorkshop,
  onCopyWorkOrder,
  onPushOverlay,
  onRejectDeliverable,
  onSignOffDeliverable,
}: CreativeOsCanvasProps) {
  const boardContentRef = useRef<HTMLDivElement | null>(null);
  const {
    containerRef,
    gridLayerRef,
    planeRef,
    camRef,
    spaceHeldRef,
    zoomPercent,
    isPanning,
    spaceHeld,
    animateCameraTo,
    zoomBy,
    beginPanSession,
    updatePanSession,
    endPanSession,
  } = useSmoothCanvasCamera({
    storageKey: 'creative-os-canvas',
    initial: { x: 0, y: 0, zoom: 1 },
    minZoom: 0.38,
    maxZoom: 1.9,
    wheelBehavior: 'pan',
  });

  // Quick dialogs
  const [scratchDialogKind, setScratchDialogKind] = useState<ScratchItemDoc['scratchKind'] | null>(null);
  const [scratchTitle, setScratchTitle] = useState('');
  const [scratchBody, setScratchBody] = useState('');
  const [scratchColors, setScratchColors] = useState('#2B1D12, #E07A38, #FFF6E5, #2A9D8F');

  const [newDelivOpen, setNewDelivOpen] = useState(false);
  const [newDelivTitle, setNewDelivTitle] = useState('');
  const [newDelivMilestone, setNewDelivMilestone] = useState('');
  const [newDelivKind, setNewDelivKind] = useState<CreativeDeliverableKind>('asset-3d');
  const [newDelivWorkshop, setNewDelivWorkshop] = useState('orbis.clay-diorama');

  const [newMilestoneOpen, setNewMilestoneOpen] = useState(false);
  const [newMilestoneId, setNewMilestoneId] = useState('');
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneGoal, setNewMilestoneGoal] = useState('');

  const [promoteScratchItem, setPromoteScratchItem] = useState<ScratchItemDoc | null>(null);
  const [promoteMilestone, setPromoteMilestone] = useState('');
  const [promoteKind, setPromoteKind] = useState<CreativeDeliverableKind>('asset-3d');

  const [rejectTarget, setRejectTarget] = useState<DeliverableDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const snap = workspace?.snapshot;
  const milestones = snap?.milestones ?? [];
  const deliverables = snap?.deliverables ?? [];
  const scratchItems = snap?.scratchItems ?? [];
  const defaultMilestoneId = milestones[0]?.id ?? 'M1-pier-slice';

  const workshopTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of workshops) map.set(w.workshopId, w.title);
    return map;
  }, [workshops]);

  const deliverableTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deliverables) map.set(d.id, d.title);
    return map;
  }, [deliverables]);

  const fitBoardToViewport = useCallback(() => {
    const container = containerRef.current;
    const board = boardContentRef.current;
    if (!container || !board) {
      animateCameraTo({ x: 0, y: 0, zoom: 1 }, 200);
      return;
    }
    const vw = container.clientWidth || 1440;
    const vh = container.clientHeight || 900;
    const contentW = Math.max(400, board.offsetWidth);
    const contentH = Math.max(320, board.offsetHeight);
    const padLeft = 336;
    const padTop = 78;
    const availW = Math.max(360, vw - leftInset - rightInset - 72);
    const availH = Math.max(260, vh - 168);
    const targetZoom = Math.min(1.05, Math.max(0.42, Math.min(availW / contentW, availH / contentH)));
    const targetScreenLeft = leftInset + 36 + (availW - contentW * targetZoom) / 2;
    const targetScreenTop = 72 + Math.max(0, (availH - contentH * targetZoom) * 0.25);
    animateCameraTo(
      {
        zoom: targetZoom,
        x: targetScreenLeft - padLeft * targetZoom,
        y: targetScreenTop - padTop * targetZoom,
      },
      210,
    );
  }, [containerRef, leftInset, rightInset, animateCameraTo]);

  const handleBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('[data-canvas-hud]')) return;

    const isFormInput = Boolean(
      target.closest('input, textarea, select, [contenteditable="true"]'),
    );
    if (isFormInput && !spaceHeldRef.current && e.button !== 1) return;

    // Middle mouse or Space + Left mouse pans immediately anywhere (even over cards/buttons)
    if (e.button === 1 || (e.button === 0 && spaceHeldRef.current)) {
      e.preventDefault();
      beginPanSession(e, { immediate: true, startedOnCardOrButton: true });
      return;
    }

    if (e.button !== 0) return;

    // Let buttons, links & checkbox labels receive crisp native clicks without pan interception
    if (target.closest('button, a, label')) return;

    // Pressing on a card: click/dblclick works normally if < 5px, seamlessly pans canvas if dragged >= 5px
    if (target.closest('[data-creative-card]')) {
      beginPanSession(e, { immediate: false, startedOnCardOrButton: true });
      return;
    }

    // Pressing anywhere on empty canvas, swimlane surface, scratch container, or gaps: 0px instant 1:1 grab!
    beginPanSession(e, { immediate: true, startedOnPureBackdrop: true });
  };

  const handleBackgroundPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    updatePanSession(e);
  };

  const handleBackgroundPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    endPanSession(e, () => onSelect(null));
  };

  const charter = snap?.charter;

  // O(1) React bailout: panning/zooming/cursor changes never re-reconcile the board cards subtree
  const boardTree = useMemo(() => {
    if (!snap || !charter) return null;
    return (
        <div ref={boardContentRef} data-canvas-bg="true" className="flex items-start gap-7 min-w-max">
          {/* ================================================================= */}
          {/* COLUMN 1: North Star Charter + Freeform Scratch / Moodboard Zone  */}
          {/* ================================================================= */}
          <section className="w-[388px] shrink-0 flex flex-col gap-5">
            {/* North Star Charter Card */}
            <article
              data-creative-card="charter"
              onClick={() => onSelect('charter')}
              className={cn(
                'rounded-ol-16 border p-4 bg-ol-bg-float shadow-ol-200 transition-colors cursor-pointer',
                selectedId === 'charter'
                  ? 'border-ol-border-highlight ring-2 ring-ol-border-highlight/25'
                  : 'border-ol-border-l2 hover:border-ol-border-highlight/60',
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-ol-body-xs font-semibold uppercase tracking-wider text-ol-text-highlight">
                  项目总纲
                </span>
                <Badge size="sm" tone="info">
                  {charter.engine === 'vertecs' ? 'Vertecs 3D' : charter.engine === 'godot' ? 'Godot 4' : charter.engine}
                </Badge>
              </div>
              <h2 className="text-ol-heading-sm font-bold text-ol-text-default mb-1">{charter.title}</h2>
              {charter.summary && (
                <p className="text-ol-body-xs text-ol-text-secondary leading-relaxed mb-3">{charter.summary}</p>
              )}

              {charter.pillars.length > 0 && (
                <div className="mb-3 space-y-1">
                  <div className="text-[11px] font-semibold text-ol-text-tertiary">核心体验支柱</div>
                  {charter.pillars.slice(0, 3).map((p, idx) => (
                    <div key={idx} className="text-ol-body-xs text-ol-text-default flex items-start gap-1.5">
                      <span className="text-ol-text-highlight shrink-0">✦</span>
                      <span>{p}</span>
                    </div>
                  ))}
                </div>
              )}

              {charter.nonGoals.length > 0 && (
                <div className="mb-3 space-y-1 rounded-ol-10 bg-ol-bg-overlay px-2.5 py-2 border border-ol-border-l1">
                  <div className="text-[11px] font-semibold text-ol-text-tertiary">范围边界（本阶段不做）</div>
                  {charter.nonGoals.slice(0, 2).map((ng, idx) => (
                    <div key={idx} className="text-ol-body-xs text-ol-text-secondary flex items-start gap-1.5">
                      <span className="text-ol-status-danger shrink-0">✕</span>
                      <span>{ng}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Global Craft Locks & Palette */}
              <div className="pt-2.5 border-t border-ol-border-l1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {charter.craftLocks.motif && (
                    <Badge size="sm" tone="neutral">
                      {charter.craftLocks.motif}
                    </Badge>
                  )}
                  {charter.craftLocks.humanScaleM && (
                    <Badge size="sm" tone="neutral">
                      比例基准 {charter.craftLocks.humanScaleM}m
                    </Badge>
                  )}
                </div>
                {charter.craftLocks.palette && charter.craftLocks.palette.length > 0 && (
                  <div className="flex items-center gap-1">
                    {charter.craftLocks.palette.map((hex) => (
                      <span
                        key={hex}
                        title={hex}
                        className="size-4 rounded-full border border-black/15 shadow-xs"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </article>

            {/* Freeform Scratch / Moodboard Zone */}
            <div className="rounded-ol-16 border border-dashed border-ol-border-l2 bg-ol-bg-float/60 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-ol-body-sm font-semibold text-ol-text-default">
                    灵感与参考
                  </div>
                  <div className="text-[11px] text-ol-text-tertiary">
                    记录初期构想、参考资料与配色方案，成熟后可转为正式交付项
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="subtle"
                  leadIcon={<PlusIcon size={12} />}
                  onClick={() => {
                    setScratchTitle('');
                    setScratchBody('');
                    setScratchDialogKind('idea');
                  }}
                >
                  新建便签
                </Button>
              </div>

              {scratchItems.length === 0 ? (
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/50 px-3 py-4 text-center text-ol-body-xs text-ol-text-tertiary">
                  暂无参考便签，可通过上方「新建便签」或底部工具栏添加。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {scratchItems.map((item) => {
                    const cardId = `scratch:${item.id}`;
                    const isSelected = selectedId === cardId;
                    return (
                      <div
                        key={item.id}
                        data-creative-card={cardId}
                        onClick={() => onSelect(cardId)}
                        className={cn(
                          'rounded-ol-12 border p-3 bg-ol-bg-float shadow-ol-100 transition-colors cursor-pointer',
                          isSelected
                            ? 'border-ol-border-highlight ring-2 ring-ol-border-highlight/20'
                            : 'border-ol-border-l1 hover:border-ol-border-l2',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div className="text-ol-body-sm font-medium text-ol-text-default leading-snug">
                            {item.title}
                          </div>
                          <button
                            type="button"
                            title="删除便签"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteScratch(item.id);
                            }}
                            className="text-ol-text-tertiary hover:text-ol-status-danger p-0.5 cursor-pointer"
                          >
                            <TrashIcon size={12} />
                          </button>
                        </div>

                        {item.bodyMarkdown.trim() && (
                          <p className="text-ol-body-xs text-ol-text-secondary line-clamp-3 mb-2">
                            {item.bodyMarkdown.trim()}
                          </p>
                        )}

                        {item.colors && item.colors.length > 0 && (
                          <div className="flex items-center gap-1.5 mb-2">
                            {item.colors.map((c) => (
                              <span
                                key={c}
                                title={c}
                                className="h-3.5 w-6 rounded-ol-4 border border-black/15"
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-ol-border-l1">
                          <div className="flex items-center gap-1 flex-wrap">
                            {item.tags.map((tag) => (
                              <Badge key={tag} size="sm" tone="neutral">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                          {item.promotedToDeliverableId ? (
                            <Badge size="sm" tone="success">
                              已转交付 → {item.promotedToDeliverableId}
                            </Badge>
                          ) : (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPromoteScratchItem(item);
                                setPromoteMilestone(defaultMilestoneId);
                                setPromoteKind('asset-3d');
                              }}
                            >
                              转为交付项
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* ================================================================= */}
          {/* COLUMN 2..N: Milestone Swimlanes & 5-State Deliverable Cards      */}
          {/* ================================================================= */}
          {milestones.map((m) => {
            const laneDeliverables = deliverables.filter((d) => d.milestone === m.id);
            const acceptedCount = laneDeliverables.filter((d) => d.status === 'accepted').length;
            const pct = laneDeliverables.length > 0 ? Math.round((acceptedCount / laneDeliverables.length) * 100) : 0;

            return (
              <section
                key={m.id}
                className="w-[708px] shrink-0 rounded-ol-20 border border-ol-border-l2 bg-ol-bg-surface shadow-ol-200 p-4 flex flex-col gap-4"
              >
                {/* Milestone Header */}
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-ol-border-l1">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-ol-heading-sm font-bold text-ol-text-default">{m.title}</span>
                      <Badge size="sm" tone={acceptedCount === laneDeliverables.length && laneDeliverables.length > 0 ? 'success' : 'info'}>
                        已完成 {acceptedCount}/{laneDeliverables.length} ({pct}%)
                      </Badge>
                    </div>
                    {m.goal && <p className="text-ol-body-xs text-ol-text-secondary">{m.goal}</p>}
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    leadIcon={<PlusIcon size={12} />}
                    onClick={() => {
                      setNewDelivTitle('');
                      setNewDelivMilestone(m.id);
                      setNewDelivKind('asset-3d');
                      setNewDelivWorkshop('orbis.clay-diorama');
                      setNewDelivOpen(true);
                    }}
                  >
                    新建交付项
                  </Button>
                </div>

                {/* 2-Column Grid of Handcrafted Deliverable Cards */}
                {laneDeliverables.length === 0 ? (
                  <div className="py-10 text-center text-ol-body-xs text-ol-text-tertiary">
                    当前里程碑暂无交付项，可点击右上角「新建交付项」或从左侧参考区转换。
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3.5">
                    {laneDeliverables.map((d) => {
                      const cardKey = `deliverable:${d.id}`;
                      const isSelected = selectedId === cardKey;
                      const statusMeta = DELIVERABLE_STATUS_META[d.status];
                      const latestCand = d.candidates[d.candidates.length - 1];
                      const runningWs = Boolean(pendingOps[`creative.ws:${d.id}`]);
                      const workshopName = d.workshopId ? (workshopTitleById.get(d.workshopId) ?? d.workshopId) : null;
                      const canOpen3DStage = d.kind === 'asset-3d' || d.kind === 'character' || d.kind === 'level';

                      return (
                        <article
                          key={d.id}
                          data-creative-card={cardKey}
                          onClick={() => onSelect(cardKey)}
                          onDoubleClick={() => {
                            if (canOpen3DStage) onOpen3DStage(d.id);
                          }}
                          className={cn(
                            'rounded-ol-14 border p-3.5 bg-ol-bg-float shadow-ol-100 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer',
                            isSelected
                              ? 'border-ol-border-highlight ring-2 ring-ol-border-highlight/25'
                              : 'border-ol-border-l1 hover:border-ol-border-highlight/50',
                            d.status === 'accepted' && 'bg-emerald-500/[0.03] border-emerald-500/30',
                          )}
                        >
                          <div className="space-y-2">
                            {/* Card Top Meta Row */}
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-medium text-ol-text-tertiary">
                                {DELIVERABLE_KIND_LABELS[d.kind]}
                              </span>
                              <Badge size="sm" tone={statusMeta.tone}>
                                {statusMeta.label}
                              </Badge>
                            </div>

                            {/* Deliverable Title */}
                            <h3 className="text-ol-body-md font-semibold text-ol-text-default leading-snug">
                              {d.title}
                            </h3>

                            {/* Prerequisites (`dependsOn`) */}
                            {d.dependsOn.length > 0 && (
                              <div className="text-[11px] text-ol-text-tertiary flex items-center gap-1 flex-wrap">
                                <span>前置依赖:</span>
                                {d.dependsOn.map((dep) => (
                                  <span key={dep} className="px-1.5 py-0.5 rounded-ol-4 bg-ol-bg-overlay text-ol-text-secondary">
                                    {deliverableTitleById.get(dep) ?? dep}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Attached Workshop & Latest Candidate QA Summary */}
                            {workshopName && (
                              <div className="rounded-ol-8 bg-ol-bg-overlay px-2.5 py-1.5 border border-ol-border-l1 space-y-1">
                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                  <span className="font-medium text-ol-text-secondary truncate">{workshopName}</span>
                                  {latestCand && (
                                    <Badge size="sm" tone={latestCand.qaPassed ? 'success' : 'warning'}>
                                      候选 {latestCand.id}
                                    </Badge>
                                  )}
                                </div>
                                {latestCand?.qaSummary && (
                                  <div className="text-[11px] text-ol-text-tertiary leading-tight">
                                    {latestCand.qaSummary}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Interactive DoD Checklist */}
                            {d.dodItems.length > 0 && (
                              <div className="space-y-1 pt-0.5">
                                {d.dodItems.slice(0, 3).map((dod, idx) => (
                                  <label
                                    key={idx}
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex items-start gap-1.5 text-ol-body-xs text-ol-text-secondary cursor-pointer select-none"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={dod.done}
                                      disabled={d.status === 'accepted'}
                                      onChange={(e) => onToggleDod(d.id, idx, e.target.checked)}
                                      className="mt-0.5 accent-emerald-500 cursor-pointer"
                                    />
                                    <span className={cn('leading-snug', dod.done && 'line-through text-ol-text-tertiary')}>
                                      {dod.text}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            )}

                            {/* Latest Decision Log Craft Memory */}
                            {d.decisionLog.length > 0 && (
                              <div className="rounded-ol-8 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                                修订记录：{d.decisionLog[d.decisionLog.length - 1]}
                              </div>
                            )}
                          </div>

                          {/* Card Footer Actions (Contextual 5-State Craft Flow) */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="pt-2 border-t border-ol-border-l1 flex flex-wrap items-center gap-1.5"
                          >
                            {d.status === 'draft' && (
                              <Button
                                size="xs"
                                variant="invert"
                                onClick={() => onChangeDeliverableStatus(d.id, 'ready')}
                              >
                                确认规格
                              </Button>
                            )}

                            {d.workshopId && d.status !== 'accepted' && (
                              <Button
                                size="xs"
                                variant="subtle"
                                loading={runningWs}
                                leadIcon={<WorkflowIcon size={11} />}
                                onClick={() => onRunWorkshop(d.id)}
                              >
                                运行工坊
                              </Button>
                            )}

                            {(d.status === 'ready' || d.status === 'in_progress') && (
                              <Button
                                size="xs"
                                variant="outline"
                                leadIcon={<CopyIcon size={11} />}
                                onClick={() => onCopyWorkOrder(d.id)}
                              >
                                复制指令
                              </Button>
                            )}

                            {canOpen3DStage && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => onOpen3DStage(d.id)}
                              >
                                3D 检视
                              </Button>
                            )}

                            {d.adoptedArtifact && d.status !== 'accepted' && (
                              <Button
                                size="xs"
                                variant="outline"
                                leadIcon={<PlayIcon size={10} />}
                                onClick={() => onPushOverlay(d.id)}
                              >
                                实机预览
                              </Button>
                            )}

                            {d.status === 'in_review' && (
                              <>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => {
                                    setRejectTarget(d);
                                    setRejectReason('');
                                  }}
                                >
                                  退回修改
                                </Button>
                                <Button
                                  size="xs"
                                  variant="invert"
                                  onClick={() => onSignOffDeliverable(d.id)}
                                >
                                  确认定稿
                                </Button>
                              </>
                            )}

                            {d.status === 'accepted' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                <LockIcon size={11} />
                                {d.publishedRepoPath ? `已归档 · ${d.publishedRepoPath.split('/').pop()}` : '已锁定为定稿基线'}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
    );
  }, [
    snap,
    charter,
    scratchItems,
    milestones,
    deliverables,
    selectedId,
    pendingOps,
    workshopTitleById,
    deliverableTitleById,
    defaultMilestoneId,
    onSelect,
    onDeleteScratch,
    onOpen3DStage,
    onToggleDod,
    onChangeDeliverableStatus,
    onRunWorkshop,
    onCopyWorkOrder,
    onPushOverlay,
    onSignOffDeliverable,
  ]);

  if (!workspace || !snap || !charter) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-ol-bg-canvas text-ol-text-secondary">
        <Spinner size="md" />
        <span className="text-ol-body-sm">正在加载 .creative 创作空间…</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-canvas-bg="true"
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handleBackgroundPointerMove}
      onPointerUp={handleBackgroundPointerUp}
      onPointerCancel={handleBackgroundPointerUp}
      className={cn(
        'fixed inset-0 overflow-hidden bg-ol-bg-canvas select-none',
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

      {/* Hardware-Composited Spatial Transform Plane (Constant padding prevents layout reflow when drawers toggle) */}
      <div
        ref={planeRef}
        data-canvas-bg="true"
        className="origin-top-left will-change-transform"
        style={{
          paddingLeft: 336,
          paddingRight: 96,
          paddingTop: 78,
          paddingBottom: 96,
          transform: `translate3d(${camRef.current.x.toFixed(2)}px, ${camRef.current.y.toFixed(2)}px, 0) scale(${camRef.current.zoom.toFixed(4)})`,
        }}
      >
        {boardTree}
      </div>

      {/* Bottom Floating Canvas Creation & Navigation Dock */}
      <div data-canvas-hud="true" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-25 pointer-events-auto">
        <FloatingToolbar className="rounded-ol-round px-3 gap-1.5 shadow-ol-300">
          <Button
            size="xs"
            variant="ghost"
            leadIcon={<SparklesIcon size={12} />}
            onClick={() => {
              setScratchTitle('');
              setScratchBody('');
              setScratchDialogKind('idea');
            }}
          >
            新建便签
          </Button>
          <Button
            size="xs"
            variant="ghost"
            leadIcon={<PaletteIcon size={12} />}
            onClick={() => {
              setScratchTitle('');
              setScratchBody('');
              setScratchDialogKind('palette');
            }}
          >
            新建色板
          </Button>
          <ToolbarDivider />
          <Button
            size="xs"
            variant="subtle"
            leadIcon={<PlusIcon size={12} />}
            onClick={() => {
              setNewDelivTitle('');
              setNewDelivMilestone(defaultMilestoneId);
              setNewDelivKind('asset-3d');
              setNewDelivWorkshop('orbis.clay-diorama');
              setNewDelivOpen(true);
            }}
          >
            新建交付项
          </Button>
          <Button
            size="xs"
            variant="ghost"
            leadIcon={<LayersIcon size={12} />}
            onClick={() => {
              setNewMilestoneId(`M${milestones.length + 1}-slice`);
              setNewMilestoneTitle(`M${milestones.length + 1} · 新阶段里程碑`);
              setNewMilestoneGoal('');
              setNewMilestoneOpen(true);
            }}
          >
            新建里程碑
          </Button>
          <ToolbarDivider />
          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              aria-label="缩小画布"
              onClick={() => zoomBy(0.86, leftInset)}
              className="size-7 rounded-ol-round text-ol-body-sm text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer"
            >
              −
            </button>
            <button
              type="button"
              title="重置为 100%"
              onClick={() => animateCameraTo({ x: 0, y: 0, zoom: 1 }, 190)}
              className="h-7 px-2 rounded-ol-round text-ol-mono-xs font-mono text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer tabular-nums"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              aria-label="放大画布"
              onClick={() => zoomBy(1.16, leftInset)}
              className="size-7 rounded-ol-round text-ol-body-sm text-ol-text-secondary hover:text-ol-text-default hover:bg-ol-bg-overlay-hover cursor-pointer"
            >
              +
            </button>
          </div>
          <Button
            size="xs"
            variant="ghost"
            leadIcon={<FocusIcon size={12} />}
            onClick={fitBoardToViewport}
          >
            适配视图
          </Button>
        </FloatingToolbar>
      </div>

      {/* Dialog 1: Create Freeform Scratch Note / Palette */}
      <Dialog open={scratchDialogKind !== null} onOpenChange={(o) => !o && setScratchDialogKind(null)}>
        <DialogContent
          title={scratchDialogKind === 'palette' ? '新建色板参考' : '新建灵感便签'}
          description="保存在独立的灵感与参考区，未转为正式交付项前不会写入代码库。"
        >
          <DialogBody className="space-y-3">
            <Input
              autoFocus
              value={scratchTitle}
              onChange={(e) => setScratchTitle(e.target.value)}
              placeholder={scratchDialogKind === 'palette' ? '例如：黄昏渔港暖橘色板' : '例如：雨天海鸥躲在屋檐下避雨'}
            />
            {scratchDialogKind === 'palette' && (
              <Input
                value={scratchColors}
                onChange={(e) => setScratchColors(e.target.value)}
                placeholder="色值列表（逗号分隔，如 #2B1D12, #E07A38, #FFF6E5）"
              />
            )}
            <textarea
              rows={3}
              value={scratchBody}
              onChange={(e) => setScratchBody(e.target.value)}
              placeholder="补充画面氛围、玩法直觉或参考链接…"
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-3 py-2 text-ol-body-sm text-ol-text-default outline-none focus:border-ol-border-highlight"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScratchDialogKind(null)}>
              取消
            </Button>
            <Button
              variant="invert"
              disabled={!scratchTitle.trim()}
              onClick={() => {
                if (!scratchDialogKind) return;
                const colors =
                  scratchDialogKind === 'palette'
                    ? scratchColors
                        .split(',')
                        .map((s) => s.trim())
                        .filter((s) => s.startsWith('#'))
                    : undefined;
                onCreateScratch({
                  title: scratchTitle.trim(),
                  scratchKind: scratchDialogKind,
                  colors,
                  bodyMarkdown: scratchBody.trim(),
                });
                setScratchDialogKind(null);
              }}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 2: Promote Scratch -> Deliverable */}
      <Dialog open={promoteScratchItem !== null} onOpenChange={(o) => !o && setPromoteScratchItem(null)}>
        <DialogContent
          title="转为正式交付项"
          description="归入指定里程碑，完善验收标准后即可运行工坊或交由 Agent 执行。"
        >
          <DialogBody className="space-y-3">
            <div className="text-ol-body-sm font-medium text-ol-text-default">
              {promoteScratchItem?.title}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-ol-body-xs text-ol-text-secondary">
                <span>归属里程碑</span>
                <select
                  value={promoteMilestone}
                  onChange={(e) => setPromoteMilestone(e.target.value)}
                  className="w-full h-9 rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 text-ol-body-sm text-ol-text-default"
                >
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-ol-body-xs text-ol-text-secondary">
                <span>交付件类型</span>
                <select
                  value={promoteKind}
                  onChange={(e) => setPromoteKind(e.target.value as CreativeDeliverableKind)}
                  className="w-full h-9 rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 text-ol-body-sm text-ol-text-default"
                >
                  {Object.entries(DELIVERABLE_KIND_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPromoteScratchItem(null)}>
              取消
            </Button>
            <Button
              variant="invert"
              onClick={() => {
                if (!promoteScratchItem) return;
                onPromoteScratch(promoteScratchItem.id, promoteMilestone || defaultMilestoneId, promoteKind);
                setPromoteScratchItem(null);
              }}
            >
              确认转换
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 3: Create New Deliverable */}
      <Dialog open={newDelivOpen} onOpenChange={setNewDelivOpen}>
        <DialogContent
          title="新建交付项"
          description="每个交付项对应一项可独立制作、可实机预览与验收的内容单元。"
        >
          <DialogBody className="space-y-3">
            <Input
              autoFocus
              value={newDelivTitle}
              onChange={(e) => setNewDelivTitle(e.target.value)}
              placeholder="交付件名称（如：海港石砌灯塔 / 稀有鱼图鉴弹窗）"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 text-ol-body-xs text-ol-text-secondary">
                <span>所属里程碑</span>
                <select
                  value={newDelivMilestone}
                  onChange={(e) => setNewDelivMilestone(e.target.value)}
                  className="w-full h-9 rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 text-ol-body-sm text-ol-text-default"
                >
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-ol-body-xs text-ol-text-secondary">
                <span>交付件类型</span>
                <select
                  value={newDelivKind}
                  onChange={(e) => {
                    const k = e.target.value as CreativeDeliverableKind;
                    setNewDelivKind(k);
                    if (k === 'asset-3d') setNewDelivWorkshop('orbis.clay-diorama');
                    else if (k === 'ui-theme') setNewDelivWorkshop('orbis.game-ui-motif');
                    else if (k === 'gameplay') setNewDelivWorkshop('orbis.gameplay-sim');
                    else if (k === 'level') setNewDelivWorkshop('orbis.level-craft');
                    else setNewDelivWorkshop('');
                  }}
                  className="w-full h-9 rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 text-ol-body-sm text-ol-text-default"
                >
                  {Object.entries(DELIVERABLE_KIND_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
              <span>绑定生产工坊（可选）</span>
              <select
                value={newDelivWorkshop}
                onChange={(e) => setNewDelivWorkshop(e.target.value)}
                className="w-full h-9 rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 text-ol-body-sm text-ol-text-default"
              >
                <option value="">不绑定工坊（纯 Agent 代码/文档交付）</option>
                {workshops.map((w) => (
                  <option key={w.workshopId} value={w.workshopId}>
                    {w.title}
                  </option>
                ))}
              </select>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewDelivOpen(false)}>
              取消
            </Button>
            <Button
              variant="invert"
              disabled={!newDelivTitle.trim()}
              onClick={() => {
                onCreateDeliverable({
                  title: newDelivTitle.trim(),
                  milestone: newDelivMilestone || defaultMilestoneId,
                  kind: newDelivKind,
                  workshopId: newDelivWorkshop || undefined,
                });
                setNewDelivOpen(false);
              }}
            >
              创建交付项
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 4: Create Milestone Swimlane */}
      <Dialog open={newMilestoneOpen} onOpenChange={setNewMilestoneOpen}>
        <DialogContent title="新建里程碑" description="按阶段拆解产品目标与可交付成果。">
          <DialogBody className="space-y-3">
            <Input
              value={newMilestoneId}
              onChange={(e) => setNewMilestoneId(e.target.value)}
              placeholder="里程碑短标识（如 M2-harbor-festival）"
            />
            <Input
              autoFocus
              value={newMilestoneTitle}
              onChange={(e) => setNewMilestoneTitle(e.target.value)}
              placeholder="里程碑名称（如 M2 · 海港庆典与稀有订单）"
            />
            <Input
              value={newMilestoneGoal}
              onChange={(e) => setNewMilestoneGoal(e.target.value)}
              placeholder="一句话验收目标…"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewMilestoneOpen(false)}>
              取消
            </Button>
            <Button
              variant="invert"
              disabled={!newMilestoneId.trim() || !newMilestoneTitle.trim()}
              onClick={() => {
                onCreateMilestone({
                  id: newMilestoneId.trim(),
                  title: newMilestoneTitle.trim(),
                  goal: newMilestoneGoal.trim(),
                });
                setNewMilestoneOpen(false);
              }}
            >
              创建里程碑
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 5: Reject Deliverable & Append Immutable Decision Log */}
      <Dialog open={rejectTarget !== null} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent
          title={`退回修改 · ${rejectTarget?.title ?? ''}`}
          description="修改意见将记录至该交付项的修订记录（Decision Log）并生成待处理批注，供后续迭代遵循。"
        >
          <DialogBody>
            <textarea
              autoFocus
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="例如：屋檐挑出再加宽 10cm，门框木纹颜色调暖一点，不要太灰…"
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-3 py-2 text-ol-body-sm text-ol-text-default outline-none focus:border-ol-border-highlight"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>
              取消
            </Button>
            <Button
              variant="invert"
              disabled={!rejectReason.trim()}
              onClick={() => {
                if (!rejectTarget) return;
                onRejectDeliverable(rejectTarget.id, rejectReason.trim());
                setRejectTarget(null);
              }}
            >
              提交修改意见
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
