import {
  CopyIcon,
  FolderIcon,
  SidebarLeftIcon,
} from '@orbisloom/icons';
import type {
  CreativeWorkspaceInfo,
  RepoLensReport,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  FloatingPanel,
  FloatingPanelBody,
  IconButton,
  SegmentedControl,
  Tooltip,
} from '@orbisloom/ui';
import { useState } from 'react';
import { DELIVERABLE_STATUS_META } from './CreativeOsCanvas';

export interface CreativeOutlineDrawerProps {
  workspace: CreativeWorkspaceInfo | null;
  selectedId: string | null;
  repoLens: RepoLensReport | null;
  onSelect: (id: string) => void;
  onOpen3DStage: (deliverableId: string) => void;
  onCopyCodeWorkspace: () => void;
  onOpenAttachRepo: () => void;
  onRefreshRepoLens: () => void;
  onCollapse: () => void;
}

export function CreativeOutlineDrawer({
  workspace,
  selectedId,
  repoLens,
  onSelect,
  onOpen3DStage,
  onCopyCodeWorkspace,
  onOpenAttachRepo,
  onRefreshRepoLens,
  onCollapse,
}: CreativeOutlineDrawerProps) {
  const [tab, setTab] = useState<'panorama' | 'repo'>('panorama');
  const snap = workspace?.snapshot;
  const openTickets = (snap?.inboxTickets ?? []).filter((t) => t.status === 'open');

  return (
    <FloatingPanel width={296} className="h-full pointer-events-auto flex flex-col">
      <div className="flex items-center justify-between px-3 py-2 border-b border-ol-border-l1 shrink-0">
        <SegmentedControl<'panorama' | 'repo'>
          size="sm"
          value={tab}
          onChange={(v) => setTab(v)}
          options={[
            { value: 'panorama', label: '项目大纲' },
            { value: 'repo', label: '代码库状态' },
          ]}
        />
        <Tooltip content="收起侧栏" shortcut="Ctrl+\" side="right">
          <IconButton size="xs" variant="ghost" aria-label="收起侧栏" onClick={onCollapse}>
            <SidebarLeftIcon />
          </IconButton>
        </Tooltip>
      </div>

      <FloatingPanelBody className="flex-1 min-h-0 space-y-4">
        {tab === 'panorama' ? (
          <>
            {/* L0 North Star & Global Context */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-ol-text-tertiary px-1">全局上下文</div>
              <button
                type="button"
                onClick={() => onSelect('charter')}
                className={cn(
                  'w-full flex items-center justify-between px-2.5 py-1.5 rounded-ol-8 text-left text-ol-body-xs transition-colors cursor-pointer',
                  selectedId === 'charter'
                    ? 'bg-ol-bg-highlight-subtle text-ol-text-default font-semibold'
                    : 'hover:bg-ol-bg-overlay-hover text-ol-text-secondary',
                )}
              >
                <span>项目总纲</span>
                <span className="text-[10px] text-ol-text-tertiary">CHARTER.md</span>
              </button>
              <button
                type="button"
                onClick={() => onSelect('agents')}
                className={cn(
                  'w-full flex items-center justify-between px-2.5 py-1.5 rounded-ol-8 text-left text-ol-body-xs transition-colors cursor-pointer',
                  selectedId === 'agents'
                    ? 'bg-ol-bg-highlight-subtle text-ol-text-default font-semibold'
                    : 'hover:bg-ol-bg-overlay-hover text-ol-text-secondary',
                )}
              >
                <span>全局上下文概览</span>
                <Badge size="sm" tone="ai">
                  AGENTS.md
                </Badge>
              </button>
            </div>

            {/* Milestones & 5-State Deliverables */}
            {(snap?.milestones ?? []).map((m) => {
              const items = (snap?.deliverables ?? []).filter((d) => d.milestone === m.id);
              return (
                <div key={m.id} className="space-y-1">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold text-ol-text-tertiary truncate">{m.title}</span>
                    <span className="text-[10px] text-ol-text-tertiary">
                      {items.filter((i) => i.status === 'accepted').length}/{items.length}
                    </span>
                  </div>
                  {items.map((d) => {
                    const key = `deliverable:${d.id}`;
                    const meta = DELIVERABLE_STATUS_META[d.status];
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onSelect(key)}
                        onDoubleClick={() => {
                          if (d.kind === 'asset-3d' || d.kind === 'character' || d.kind === 'level') {
                            onOpen3DStage(d.id);
                          }
                        }}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-ol-8 text-left text-ol-body-xs transition-colors cursor-pointer',
                          selectedId === key
                            ? 'bg-ol-bg-highlight-subtle text-ol-text-default font-medium'
                            : 'hover:bg-ol-bg-overlay-hover text-ol-text-secondary',
                        )}
                      >
                        <span className="truncate">{d.title}</span>
                        <Badge size="sm" tone={meta.tone}>
                          {meta.label}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {/* Open @Mention Inbox Tickets */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-ol-text-tertiary">待处理批注</span>
                <Badge size="sm" tone={openTickets.length > 0 ? 'warning' : 'neutral'}>
                  {openTickets.length}
                </Badge>
              </div>
              {openTickets.length === 0 ? (
                <div className="px-2.5 py-2 text-[11px] text-ol-text-tertiary">暂无待处理批注</div>
              ) : (
                openTickets.map((t) => {
                  const key = `ticket:${t.id}`;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelect(key)}
                      className={cn(
                        'w-full flex flex-col gap-0.5 px-2.5 py-1.5 rounded-ol-8 text-left transition-colors cursor-pointer',
                        selectedId === key ? 'bg-ol-bg-highlight-subtle' : 'hover:bg-ol-bg-overlay-hover',
                      )}
                    >
                      <div className="flex items-center justify-between text-ol-body-xs font-medium text-ol-text-default">
                        <span>@{t.id}</span>
                        <span className="text-[10px] text-ol-text-tertiary truncate max-w-[140px]">{t.targetLabel}</span>
                      </div>
                      <div className="text-[11px] text-ol-text-secondary truncate">{t.userNote}</div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Freeform Scratch Summary */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-ol-text-tertiary px-1">
                灵感与参考 ({snap?.scratchItems.length ?? 0})
              </div>
              {(snap?.scratchItems ?? []).map((s) => {
                const key = `scratch:${s.id}`;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelect(key)}
                    className={cn(
                      'w-full flex items-center justify-between px-2.5 py-1.5 rounded-ol-8 text-left text-ol-body-xs transition-colors cursor-pointer',
                      selectedId === key
                        ? 'bg-ol-bg-highlight-subtle text-ol-text-default font-medium'
                        : 'hover:bg-ol-bg-overlay-hover text-ol-text-secondary',
                    )}
                  >
                    <span className="truncate">{s.title}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-ol-text-tertiary">工作区目录映射</div>
              <div className="text-ol-body-xs text-ol-text-secondary break-all">
                <span className="text-ol-text-tertiary">创作空间 (.creative)：</span>
                <br />
                {workspace?.workspaceDir ?? '未就绪'}
              </div>
              <div className="text-ol-body-xs text-ol-text-secondary break-all">
                <span className="text-ol-text-tertiary">关联代码库：</span>
                <br />
                {workspace?.attachedRepoPath ?? '未关联本地代码库'}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  size="xs"
                  variant="outline"
                  leadIcon={<CopyIcon size={11} />}
                  onClick={onCopyCodeWorkspace}
                >
                  复制工作区路径
                </Button>
                <Button
                  size="xs"
                  variant="subtle"
                  leadIcon={<FolderIcon size={11} />}
                  onClick={onOpenAttachRepo}
                >
                  关联代码库
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-ol-text-tertiary">资产引用状态</span>
                <Button size="xs" variant="ghost" onClick={onRefreshRepoLens}>
                  刷新
                </Button>
              </div>
              {repoLens ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay p-2">
                    <div className="text-[10px] text-ol-text-tertiary">已引用资产</div>
                    <div className="text-ol-heading-sm font-bold text-emerald-500">
                      {repoLens.items.filter((i) => i.status === 'healthy_active').length}
                    </div>
                  </div>
                  <div className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay p-2">
                    <div className="text-[10px] text-ol-text-tertiary">未引用 / 待同步</div>
                    <div className="text-ol-heading-sm font-bold text-amber-500">
                      {repoLens.items.filter((i) => i.status !== 'healthy_active').length}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-ol-body-xs text-ol-text-tertiary">
                  关联游戏代码库后，可在此查看定稿资产与代码引用的同步状态。
                </div>
              )}
            </div>
          </div>
        )}
      </FloatingPanelBody>
    </FloatingPanel>
  );
}
