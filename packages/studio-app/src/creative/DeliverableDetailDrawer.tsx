import {
  CloseIcon,
  CopyIcon,
  PlayIcon,
  WorkflowIcon,
} from '@orbisloom/icons';
import type {
  CreativeDeliverableStatus,
  CreativeWorkspaceInfo,
  DeliverableDoc,
  UpdateCharterRequest,
  UpdateDeliverableRequest,
  WorkshopManifest,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  FloatingPanel,
  FloatingPanelBody,
  IconButton,
  Input,
} from '@orbisloom/ui';
import { useEffect, useState } from 'react';
import { DELIVERABLE_KIND_LABELS, DELIVERABLE_STATUS_META } from './CreativeOsCanvas';

export interface DeliverableDetailDrawerProps {
  workspace: CreativeWorkspaceInfo | null;
  agentsMarkdown: string;
  workshops: WorkshopManifest[];
  selectedId: string | null;
  artifactBaseUrl: string;
  pendingOps: Record<string, { label: string }>;
  onClose: () => void;
  onSaveCharter: (patch: UpdateCharterRequest) => void;
  onUpdateDeliverable: (id: string, patch: UpdateDeliverableRequest) => void;
  onRunWorkshop: (deliverableId: string, opts?: { workshopId?: string; inputs?: Record<string, unknown> }) => void;
  onCopyWorkOrder: (deliverableId: string) => void;
  onOpen3DStage: (deliverableId: string) => void;
  onPushOverlay: (deliverableId: string, targetKey?: string) => void;
  onSignOff: (deliverableId: string) => void;
  onResolveTicket: (ticketId: string, summary: string) => void;
}

export function DeliverableDetailDrawer({
  workspace,
  agentsMarkdown,
  workshops,
  selectedId,
  artifactBaseUrl,
  pendingOps,
  onClose,
  onSaveCharter,
  onUpdateDeliverable,
  onRunWorkshop,
  onCopyWorkOrder,
  onOpen3DStage,
  onPushOverlay,
  onSignOff,
  onResolveTicket,
}: DeliverableDetailDrawerProps) {
  const snap = workspace?.snapshot;

  // Charter editing local state
  const [charterSummary, setCharterSummary] = useState('');
  const [charterMotif, setCharterMotif] = useState('');
  const [charterPillarsText, setCharterPillarsText] = useState('');
  const [charterNonGoalsText, setCharterNonGoalsText] = useState('');
  const [charterPaletteText, setCharterPaletteText] = useState('');

  // Deliverable editing local state
  const [wsInputsJson, setWsInputsJson] = useState<Record<string, unknown>>({});
  const [overlaySlotKey, setOverlaySlotKey] = useState('');
  const [specMarkdown, setSpecMarkdown] = useState('');
  const [ticketResolution, setTicketResolution] = useState('');

  const selectedDeliverable: DeliverableDoc | null =
    selectedId?.startsWith('deliverable:')
      ? (snap?.deliverables.find((d) => `deliverable:${d.id}` === selectedId) ?? null)
      : null;

  const selectedTicket =
    selectedId?.startsWith('ticket:')
      ? (snap?.inboxTickets.find((t) => `ticket:${t.id}` === selectedId) ?? null)
      : null;

  useEffect(() => {
    if (selectedId === 'charter' && snap?.charter) {
      setCharterSummary(snap.charter.summary);
      setCharterMotif(snap.charter.craftLocks.motif ?? '');
      setCharterPillarsText(snap.charter.pillars.join('\n'));
      setCharterNonGoalsText(snap.charter.nonGoals.join('\n'));
      setCharterPaletteText((snap.charter.craftLocks.palette ?? []).join(', '));
    }
  }, [selectedId, snap?.charter]);

  useEffect(() => {
    if (selectedDeliverable) {
      setWsInputsJson(selectedDeliverable.workshopInputs ?? {});
      setOverlaySlotKey(selectedDeliverable.id);
      setSpecMarkdown(selectedDeliverable.bodyMarkdown);
    }
  }, [selectedDeliverable?.id]);

  if (!selectedId || !snap) return null;

  // 1. Live `AGENTS.md` L0 Panorama Preview
  if (selectedId === 'agents') {
    return (
      <FloatingPanel width={400} className="h-full pointer-events-auto flex flex-col">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-ol-border-l1 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-ol-heading-xs font-semibold">全局上下文 (AGENTS.md)</span>
            <Badge size="sm" tone="ai">自动生成</Badge>
          </div>
          <IconButton size="xs" variant="ghost" aria-label="关闭" onClick={onClose}>
            <CloseIcon size={13} />
          </IconButton>
        </div>
        <FloatingPanelBody className="flex-1 min-h-0 space-y-2.5">
          <p className="text-ol-body-xs text-ol-text-secondary">
            每次更新项目总纲、里程碑、交付状态或修订记录时自动同步生成，供外部 Coding Agent 读取完整项目进度与设计边界。
          </p>
          <Button
            size="xs"
            variant="outline"
            leadIcon={<CopyIcon size={11} />}
            onClick={() => void navigator.clipboard?.writeText(agentsMarkdown)}
          >
            复制全文
          </Button>
          <pre className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-3 text-[11px] leading-relaxed font-mono text-ol-text-default whitespace-pre-wrap overflow-x-auto">
            {agentsMarkdown}
          </pre>
        </FloatingPanelBody>
      </FloatingPanel>
    );
  }

  // 2. Charter Editor
  if (selectedId === 'charter') {
    return (
      <FloatingPanel width={380} className="h-full pointer-events-auto flex flex-col">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-ol-border-l1 shrink-0">
          <span className="text-ol-heading-xs font-semibold">编辑项目总纲</span>
          <IconButton size="xs" variant="ghost" aria-label="关闭" onClick={onClose}>
            <CloseIcon size={13} />
          </IconButton>
        </div>
        <FloatingPanelBody className="flex-1 min-h-0 space-y-3">
          <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
            <span>项目概述</span>
            <Input value={charterSummary} onChange={(e) => setCharterSummary(e.target.value)} />
          </label>
          <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
            <span>视觉与材质基调</span>
            <Input value={charterMotif} onChange={(e) => setCharterMotif(e.target.value)} />
          </label>
          <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
            <span>标准色板（逗号分隔色值）</span>
            <Input value={charterPaletteText} onChange={(e) => setCharterPaletteText(e.target.value)} />
          </label>
          <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
            <span>核心体验支柱（每行一条）</span>
            <textarea
              rows={4}
              value={charterPillarsText}
              onChange={(e) => setCharterPillarsText(e.target.value)}
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 py-2 text-ol-body-xs text-ol-text-default"
            />
          </label>
          <label className="block space-y-1 text-ol-body-xs text-ol-text-secondary">
            <span>范围边界（本阶段不做，每行一条）</span>
            <textarea
              rows={3}
              value={charterNonGoalsText}
              onChange={(e) => setCharterNonGoalsText(e.target.value)}
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 py-2 text-ol-body-xs text-ol-text-default"
            />
          </label>
          <Button
            size="sm"
            variant="invert"
            className="w-full"
            onClick={() =>
              onSaveCharter({
                summary: charterSummary.trim(),
                pillars: charterPillarsText
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean),
                nonGoals: charterNonGoalsText
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean),
                craftLocks: {
                  motif: charterMotif.trim(),
                  palette: charterPaletteText
                    .split(',')
                    .map((s) => s.trim())
                    .filter((s) => s.startsWith('#')),
                },
              })
            }
          >
            保存总纲
          </Button>
        </FloatingPanelBody>
      </FloatingPanel>
    );
  }

  // 3. `@Mention` Inbox Ticket Detail
  if (selectedTicket) {
    return (
      <FloatingPanel width={368} className="h-full pointer-events-auto flex flex-col">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-ol-border-l1 shrink-0">
          <span className="text-ol-heading-xs font-semibold">批注详情 @{selectedTicket.id}</span>
          <IconButton size="xs" variant="ghost" aria-label="关闭" onClick={onClose}>
            <CloseIcon size={13} />
          </IconButton>
        </div>
        <FloatingPanelBody className="flex-1 min-h-0 space-y-3">
          <div className="text-ol-body-sm font-medium text-ol-text-default">{selectedTicket.targetLabel}</div>
          <div className="rounded-ol-8 bg-ol-bg-overlay p-2.5 text-ol-body-xs text-ol-text-default">
            {selectedTicket.userNote}
          </div>
          {selectedTicket.screenshotRelPath && (
            <img
              src={`${artifactBaseUrl}/${selectedTicket.screenshotRelPath.replace(/^artifacts\//, '')}`}
              alt={selectedTicket.targetLabel}
              className="w-full rounded-ol-10 border border-ol-border-l1"
            />
          )}
          {selectedTicket.status === 'open' && (
            <div className="space-y-2 pt-2 border-t border-ol-border-l1">
              <Input
                value={ticketResolution}
                onChange={(e) => setTicketResolution(e.target.value)}
                placeholder="填写处理备注（可选）…"
              />
              <Button
                size="sm"
                variant="invert"
                className="w-full"
                onClick={() => {
                  onResolveTicket(selectedTicket.id, ticketResolution || '已确认完成');
                  setTicketResolution('');
                }}
              >
                标记为已处理
              </Button>
            </div>
          )}
        </FloatingPanelBody>
      </FloatingPanel>
    );
  }

  // 4. Deliverable Craft Inspector
  if (selectedDeliverable) {
    const d = selectedDeliverable;
    const wsManifest = workshops.find((w) => w.workshopId === d.workshopId) ?? null;
    const runningWs = Boolean(pendingOps[`creative.ws:${d.id}`]);

    return (
      <FloatingPanel width={396} className="h-full pointer-events-auto flex flex-col">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-ol-border-l1 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] text-ol-text-tertiary">{DELIVERABLE_KIND_LABELS[d.kind]}</div>
            <div className="text-ol-heading-xs font-semibold text-ol-text-default truncate">{d.title}</div>
          </div>
          <IconButton size="xs" variant="ghost" aria-label="关闭" onClick={onClose}>
            <CloseIcon size={13} />
          </IconButton>
        </div>

        <FloatingPanelBody className="flex-1 min-h-0 space-y-4">
          {/* Five-State Status Selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-ol-text-tertiary">交付状态</div>
            <div className="flex flex-wrap gap-1">
              {(['draft', 'ready', 'in_progress', 'in_review', 'accepted'] as CreativeDeliverableStatus[]).map((st) => {
                const meta = DELIVERABLE_STATUS_META[st];
                const active = d.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      if (st === 'accepted') onSignOff(d.id);
                      else onUpdateDeliverable(d.id, { status: st });
                    }}
                    className={`px-2.5 py-1 rounded-ol-6 text-ol-body-xs border transition-colors cursor-pointer ${
                      active
                        ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle font-semibold text-ol-text-default'
                        : 'border-ol-border-l1 bg-ol-bg-overlay text-ol-text-secondary hover:border-ol-border-l2'
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Attached Production Workshop Parameter Form */}
          {wsManifest && (
            <div className="rounded-ol-12 border border-ol-border-l1 bg-ol-bg-overlay p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ol-body-xs font-semibold text-ol-text-default">{wsManifest.title}</span>
                <Button
                  size="xs"
                  variant="invert"
                  loading={runningWs}
                  leadIcon={<WorkflowIcon size={11} />}
                  onClick={() => {
                    onUpdateDeliverable(d.id, { workshopInputs: wsInputsJson });
                    onRunWorkshop(d.id, { workshopId: wsManifest.workshopId, inputs: wsInputsJson });
                  }}
                >
                  运行工坊
                </Button>
              </div>
              <p className="text-[11px] text-ol-text-tertiary leading-snug">{wsManifest.description}</p>
              <div className="space-y-2">
                {wsManifest.exposedInputs.map((port) => {
                  const curVal = wsInputsJson[port.name] ?? port.defaultValue ?? '';
                  return (
                    <label key={port.name} className="block space-y-0.5 text-[11px] text-ol-text-secondary">
                      <span>{port.label}</span>
                      <Input
                        size="sm"
                        type={port.type === 'number' ? 'number' : 'text'}
                        value={String(curVal)}
                        onChange={(e) => {
                          const nextVal =
                            port.type === 'number' ? Number(e.target.value) : e.target.value;
                          setWsInputsJson((prev) => ({ ...prev, [port.name]: nextVal }));
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Candidate Stack & Zero-Pollution Live Overlay */}
          {d.candidates.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-ol-text-tertiary">
                候选版本 ({d.candidates.length})
              </div>
              <div className="space-y-1.5">
                {d.candidates.map((c) => {
                  const isAdopted = d.adoptedCandidateId === c.id || (!d.adoptedCandidateId && d.adoptedArtifact === c.relPath);
                  return (
                    <div
                      key={c.id}
                      className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-ol-body-xs font-semibold text-ol-text-default">{c.id}</span>
                          <Badge size="sm" tone={c.qaPassed ? 'success' : 'warning'}>
                            {c.qaPassed ? '校验通过' : '未通过校验'}
                          </Badge>
                        </div>
                        {c.qaSummary && (
                          <div className="text-[11px] text-ol-text-tertiary truncate">{c.qaSummary}</div>
                        )}
                      </div>
                      {!isAdopted ? (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => onUpdateDeliverable(d.id, { adoptedCandidateId: c.id })}
                        >
                          选用此版本
                        </Button>
                      ) : (
                        <Badge size="sm" tone="info">当前版本</Badge>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-2.5 space-y-2">
                <div className="text-[11px] font-semibold text-ol-text-secondary">实机热替换预览</div>
                <div className="flex items-center gap-1.5">
                  <Input
                    size="sm"
                    value={overlaySlotKey}
                    onChange={(e) => setOverlaySlotKey(e.target.value)}
                    placeholder="目标挂点标识（如 pier_fish_stall）"
                  />
                  <Button
                    size="xs"
                    variant="subtle"
                    leadIcon={<PlayIcon size={10} />}
                    onClick={() => onPushOverlay(d.id, overlaySlotKey.trim() || d.id)}
                  >
                    实机预览
                  </Button>
                </div>
                {(d.kind === 'asset-3d' || d.kind === 'character' || d.kind === 'level') && (
                  <Button size="xs" variant="outline" className="w-full" onClick={() => onOpen3DStage(d.id)}>
                    打开 3D 检视视图
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Decision Log History */}
          {d.decisionLog.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-ol-text-tertiary">
                审阅与修订记录 ({d.decisionLog.length})
              </div>
              <div className="rounded-ol-10 border border-amber-500/25 bg-amber-500/10 p-2.5 space-y-1">
                {d.decisionLog.map((line, idx) => (
                  <div key={idx} className="text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                    • {line}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Markdown Spec Body & Bounded Agent Work Order */}
          <div className="space-y-2 pt-2 border-t border-ol-border-l1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-ol-text-tertiary">
                规格说明 ({d.relFilePath})
              </span>
              {d.status !== 'draft' && (
                <Button
                  size="xs"
                  variant="outline"
                  leadIcon={<CopyIcon size={11} />}
                  onClick={() => onCopyWorkOrder(d.id)}
                >
                  复制任务指令
                </Button>
              )}
            </div>
            <textarea
              rows={8}
              value={specMarkdown}
              onChange={(e) => setSpecMarkdown(e.target.value)}
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-2.5 py-2 font-mono text-[11px] text-ol-text-default leading-relaxed"
            />
            <Button
              size="xs"
              variant="subtle"
              onClick={() => onUpdateDeliverable(d.id, { bodyMarkdown: specMarkdown })}
            >
              保存规格说明
            </Button>
          </div>
        </FloatingPanelBody>
      </FloatingPanel>
    );
  }

  return null;
}
