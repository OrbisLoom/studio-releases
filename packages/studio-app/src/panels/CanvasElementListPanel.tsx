import {
  ArrowDownToLineIcon,
  BoxIcon,
  FocusIcon,
  FolderIcon,
  ImageIcon,
  LayersIcon,
  LoomGraphIcon,
  PackageIcon,
  PlusIcon,
  SidebarLeftIcon,
  SparklesIcon,
  TrashIcon,
  WorkflowIcon,
  WorldIcon,
} from '@orbisloom/icons';
import type {
  CanvasNodeKind,
  CanvasWorkspaceSummary,
  OrbisCanvasNode,
  OrbisCanvasSnapshot,
  RepoLensHealth,
  RepoLensItem,
  RepoLensReport,
  StudioWorkspaceTab,
} from '@orbisloom/studio-protocol';
import { Badge, Button, cn, IconButton, Input, SegmentedControl, Tooltip } from '@orbisloom/ui';
import { useMemo, useState } from 'react';

export interface CanvasElementListPanelProps {
  activeSlug: string;
  workspaces: CanvasWorkspaceSummary[];
  snapshot: OrbisCanvasSnapshot;
  selectedNodeId: string | null;
  repoLens: RepoLensReport | null;
  repoLensFilter: 'all' | RepoLensHealth;
  isDesktop: boolean;
  onCollapse?: () => void;
  onOpenSecondaryView?: (tab: StudioWorkspaceTab) => void;
  onSelectNode: (nodeId: string, centerCamera?: boolean) => void;
  onDrillNode: (nodeId: string) => void;
  onMentionNode: (node: OrbisCanvasNode) => void;
  onDeleteNode: (nodeId: string) => void;
  onSwitchWorkspace: (slug: string, title?: string) => void;
  onBindRepoPath: (localRootPath: string) => void;
  onPickRepoFolder: () => void;
  onRefreshRepoLens: (filter?: 'all' | RepoLensHealth) => void;
  onPullRepoItem: (item: RepoLensItem) => void;
}

type LeftLensMode = 'elements' | 'repo-lens';

const KIND_META: Record<CanvasNodeKind, { label: string; badgeTone: 'neutral' | 'info' | 'ai' | 'success' | 'warning' }> = {
  frame: { label: '分组', badgeTone: 'neutral' },
  reference: { label: '灵感', badgeTone: 'info' },
  note: { label: '便签', badgeTone: 'neutral' },
  task: { label: '待办', badgeTone: 'warning' },
  workshop: { label: '工坊', badgeTone: 'ai' },
  asset: { label: '资产', badgeTone: 'success' },
  gameplay: { label: '玩法', badgeTone: 'ai' },
};

const HEALTH_META: Record<RepoLensHealth, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  healthy_active: { label: '在用', tone: 'success' },
  outdated_in_repo: { label: '待同步', tone: 'warning' },
  orphan_in_repo: { label: '未引用', tone: 'neutral' },
  broken_link: { label: '断链', tone: 'danger' },
};

function kindIcon(kind: CanvasNodeKind) {
  switch (kind) {
    case 'frame':
      return <LayersIcon size={15} className="text-ol-text-tertiary shrink-0" />;
    case 'reference':
      return <ImageIcon size={15} className="text-sky-400 shrink-0" />;
    case 'workshop':
      return <WorkflowIcon size={15} className="text-violet-400 shrink-0" />;
    case 'asset':
      return <PackageIcon size={15} className="text-emerald-400 shrink-0" />;
    case 'gameplay':
      return <LoomGraphIcon size={15} className="text-amber-400 shrink-0" />;
    default:
      return <BoxIcon size={15} className="text-ol-text-secondary shrink-0" />;
  }
}

export function CanvasElementListPanel({
  activeSlug,
  workspaces,
  snapshot,
  selectedNodeId,
  repoLens,
  repoLensFilter,
  isDesktop,
  onCollapse,
  onOpenSecondaryView,
  onSelectNode,
  onDrillNode,
  onMentionNode,
  onDeleteNode,
  onSwitchWorkspace,
  onBindRepoPath,
  onPickRepoFolder,
  onRefreshRepoLens,
  onPullRepoItem,
}: CanvasElementListPanelProps) {
  const [mode, setMode] = useState<LeftLensMode>('elements');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | CanvasNodeKind>('all');
  const [newWsSlug, setNewWsSlug] = useState('');
  const [showNewWs, setShowNewWs] = useState(false);
  const [repoInputPath, setRepoInputPath] = useState('');

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.nodes.filter((n) => {
      if (kindFilter !== 'all' && n.kind !== kindFilter) return false;
      if (!q) return true;
      return n.title.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q) || n.id.toLowerCase().includes(q);
    });
  }, [snapshot.nodes, search, kindFilter]);

  const frames = useMemo(() => filteredNodes.filter((n) => n.kind === 'frame'), [filteredNodes]);
  const childrenByFrame = useMemo(() => {
    const map = new Map<string, OrbisCanvasNode[]>();
    for (const n of filteredNodes) {
      if (n.kind === 'frame' || !n.parentFrameId) continue;
      const list = map.get(n.parentFrameId) ?? [];
      list.push(n);
      map.set(n.parentFrameId, list);
    }
    return map;
  }, [filteredNodes]);
  const ungroupedNodes = useMemo(() => {
    const frameIds = new Set(frames.map((f) => f.id));
    return filteredNodes.filter((n) => n.kind !== 'frame' && (!n.parentFrameId || !frameIds.has(n.parentFrameId)));
  }, [filteredNodes, frames]);

  const renderNodeRow = (node: OrbisCanvasNode, indented = false) => {
    const isSelected = selectedNodeId === node.id;
    const cands = node.candidates ?? [];
    const isAdopted = node.status === 'adopted' || Boolean(node.contentRef?.sha256);
    const delivery = node.extensions?.['orbisloom.delivery'];
    const canDrill = node.kind === 'asset' || node.kind === 'workshop' || node.kind === 'gameplay';
    const meta = KIND_META[node.kind];

    return (
      <div
        key={node.id}
        onClick={() => onSelectNode(node.id, false)}
        onDoubleClick={() => {
          if (canDrill) onDrillNode(node.id);
        }}
        className={cn(
          'group rounded-ol-8 px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors border',
          indented && 'ml-4',
          isSelected
            ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle text-ol-text-default'
            : 'border-transparent hover:bg-ol-bg-overlay-hover text-ol-text-default',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          {kindIcon(node.kind)}
          <span className="text-ol-body-md truncate font-medium" title={node.title}>
            {node.title}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {delivery ? (
            <Badge tone="success" size="sm">
              {delivery.deliveryRoute === 'shared_vault' ? '共享仓' : '游戏仓'}
            </Badge>
          ) : isAdopted ? (
            <Badge tone="ai" size="sm">
              已选用
            </Badge>
          ) : cands.length > 0 ? (
            <Badge tone="neutral" size="sm">
              {cands.length} 候选
            </Badge>
          ) : (
            <span className="text-ol-body-xs text-ol-text-tertiary group-hover:hidden">{meta.label}</span>
          )}

          <div className="hidden group-hover:flex items-center gap-0.5">
            <Tooltip content="定位到卡片">
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="聚焦"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode(node.id, true);
                }}
              >
                <FocusIcon size={13} />
              </IconButton>
            </Tooltip>
            <Tooltip content="复制 @ 令牌">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMentionNode(node);
                }}
                className="h-6 px-1.5 rounded-ol-6 text-ol-mono-xs font-mono font-semibold text-ol-text-highlight hover:bg-ol-bg-highlight-subtle cursor-pointer"
              >
                @
              </button>
            </Tooltip>
            <Tooltip content="删除">
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="删除"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteNode(node.id);
                }}
              >
                <TrashIcon size={13} />
              </IconButton>
            </Tooltip>
          </div>
        </div>
      </div>
    );
  };

  return (
    <aside
      data-testid="canvas-element-list-panel"
      className="w-[304px] shrink-0 h-full flex flex-col rounded-ol-16 border border-ol-border-l1 bg-ol-bg-float shadow-ol-300 overflow-hidden select-none"
    >
      {/* Clean Workspace Switcher & Dual-Mode Tabs */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-ol-border-l1 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <LayersIcon size={15} className="text-ol-text-secondary shrink-0" />
            <select
              value={activeSlug}
              onChange={(e) => onSwitchWorkspace(e.target.value)}
              aria-label="切换画布空间"
              className="bg-transparent text-ol-heading-sm text-ol-text-default outline-none cursor-pointer max-w-[200px] truncate"
            >
              {(workspaces.length > 0
                ? workspaces
                : [{ slug: activeSlug, title: activeSlug, nodeCount: snapshot.nodes.length }]
              ).map((ws) => {
                const label =
                  ws.slug === 'default' && (!ws.title || ws.title === 'default')
                    ? '主创作画布'
                    : ws.title || ws.slug;
                return (
                  <option key={ws.slug} value={ws.slug} className="bg-ol-bg-float text-ol-text-default">
                    {label} ({ws.nodeCount})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Tooltip content="新建画布空间">
              <IconButton size="xs" variant="ghost" aria-label="新建画布空间" onClick={() => setShowNewWs((v) => !v)}>
                <PlusIcon size={14} />
              </IconButton>
            </Tooltip>
            {onCollapse && (
              <Tooltip content="收起侧栏 (Ctrl+\)">
                <IconButton size="xs" variant="ghost" aria-label="收起侧栏" onClick={onCollapse}>
                  <SidebarLeftIcon size={14} />
                </IconButton>
              </Tooltip>
            )}
          </div>
        </div>

        {showNewWs && (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newWsSlug.trim()) return;
              onSwitchWorkspace(newWsSlug.trim(), newWsSlug.trim());
              setNewWsSlug('');
              setShowNewWs(false);
            }}
          >
            <Input
              size="sm"
              value={newWsSlug}
              onChange={(e) => setNewWsSlug(e.target.value)}
              placeholder="输入新画布名称…"
            />
            <Button size="sm" variant="invert" type="submit">
              新建
            </Button>
          </form>
        )}

        <SegmentedControl<LeftLensMode>
          size="sm"
          fullWidth
          value={mode}
          onChange={setMode}
          options={[
            { value: 'elements', label: `画布大纲 (${snapshot.nodes.length})` },
            { value: 'repo-lens', label: `代码仓${repoLens ? ` (${repoLens.items.length})` : ''}` },
          ]}
        />
      </div>

      {mode === 'elements' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-ol-border-l1 space-y-2">
            <Input
              size="sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索卡片名称…"
            />
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['all', '全部'],
                  ['workshop', '工坊'],
                  ['asset', '资产'],
                  ['gameplay', '玩法'],
                  ['reference', '灵感'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-ol-body-xs transition-colors cursor-pointer',
                    kindFilter === k
                      ? 'bg-ol-bg-highlight-subtle text-ol-text-highlight font-medium'
                      : 'text-ol-text-secondary hover:bg-ol-bg-overlay-hover hover:text-ol-text-default',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1">
            {filteredNodes.length === 0 ? (
              <div className="py-12 px-4 text-center text-ol-body-sm text-ol-text-secondary">
                暂无匹配的画布卡片
              </div>
            ) : (
              <>
                {frames.map((frame) => {
                  const children = childrenByFrame.get(frame.id) ?? [];
                  return (
                    <div key={frame.id} className="space-y-0.5">
                      {renderNodeRow(frame, false)}
                      {children.map((child) => renderNodeRow(child, true))}
                    </div>
                  );
                })}
                {ungroupedNodes.map((node) => renderNodeRow(node, false))}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Read-Only Result Repo Lens */}
          <div className="px-3.5 py-2.5 border-b border-ol-border-l1 space-y-2.5">
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!repoInputPath.trim()) return;
                onBindRepoPath(repoInputPath.trim());
                setRepoInputPath('');
              }}
            >
              <Input
                size="sm"
                value={repoInputPath}
                onChange={(e) => setRepoInputPath(e.target.value)}
                placeholder={repoLens ? `已绑定：${repoLens.repoName}` : '绑定本地游戏仓路径…'}
              />
              {isDesktop ? (
                <Tooltip content="选择本地游戏目录">
                  <IconButton size="sm" variant="outline" aria-label="选择目录" onClick={onPickRepoFolder}>
                    <FolderIcon size={14} />
                  </IconButton>
                </Tooltip>
              ) : (
                <Button size="sm" variant="outline" type="submit" disabled={!repoInputPath.trim()}>
                  绑定
                </Button>
              )}
            </form>

            {repoLens && (
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['healthy_active', '健康在用'],
                    ['outdated_in_repo', '待同步'],
                    ['orphan_in_repo', '未引用'],
                    ['broken_link', '引用断链'],
                  ] as const
                ).map(([statusKey, label]) => {
                  const active = repoLensFilter === statusKey;
                  const count = repoLens.counts[statusKey] ?? 0;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => onRefreshRepoLens(active ? 'all' : statusKey)}
                      className={cn(
                        'rounded-ol-8 border px-2.5 py-1.5 text-left transition-colors cursor-pointer flex items-center justify-between',
                        active
                          ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle'
                          : 'border-ol-border-l1 bg-ol-bg-overlay hover:bg-ol-bg-overlay-hover',
                      )}
                    >
                      <span className="text-ol-body-xs text-ol-text-secondary">{label}</span>
                      <span className="text-ol-body-sm font-mono font-semibold text-ol-text-default">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
            {!repoLens ? (
              <div className="py-12 px-4 text-center text-ol-body-sm text-ol-text-secondary space-y-2">
                <SparklesIcon size={20} className="mx-auto text-ol-text-tertiary" />
                <div className="font-medium text-ol-text-default">尚未绑定游戏代码仓</div>
                <div className="text-ol-body-xs text-ol-text-tertiary">
                  绑定目录后可查看资产引用状态，或将现有资产拉入画布继续迭代。
                </div>
              </div>
            ) : repoLens.items.length === 0 ? (
              <div className="py-10 px-4 text-center text-ol-body-sm text-ol-text-secondary">当前筛选下暂无条目</div>
            ) : (
              repoLens.items.map((item) => {
                const h = HEALTH_META[item.status];
                return (
                  <div
                    key={item.id}
                    className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ol-body-sm font-medium text-ol-text-default truncate" title={item.label}>
                        {item.label}
                      </span>
                      <Badge tone={h.tone} size="sm">
                        {h.label}
                      </Badge>
                    </div>
                    <div className="text-ol-mono-xs font-mono text-ol-text-tertiary truncate" title={item.relativePath}>
                      {item.relativePath}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-ol-body-xs text-ol-text-secondary truncate">{item.detail}</span>
                      <Button
                        size="xs"
                        variant="subtle"
                        leadIcon={<ArrowDownToLineIcon size={12} />}
                        onClick={() => onPullRepoItem(item)}
                      >
                        拉入画布
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {onOpenSecondaryView && (
            <div className="px-3 py-2.5 border-t border-ol-border-l1 bg-ol-bg-overlay/50 flex items-center justify-between gap-1">
              <Button
                size="xs"
                variant="ghost"
                leadIcon={<WorldIcon size={13} />}
                onClick={() => onOpenSecondaryView('world')}
              >
                3D 场景
              </Button>
              <Button
                size="xs"
                variant="ghost"
                leadIcon={<ImageIcon size={13} />}
                onClick={() => onOpenSecondaryView('assets')}
              >
                资产总表
              </Button>
              <Button
                size="xs"
                variant="ghost"
                leadIcon={<LoomGraphIcon size={13} />}
                onClick={() => onOpenSecondaryView('loom')}
              >
                玩法数值
              </Button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
