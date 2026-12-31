import {
  ArrowDownToLineIcon,
  BoxIcon,
  CheckCircleIcon,
  CopyIcon,
  DatabaseIcon,
  FolderIcon,
  ImageIcon,
  LockIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from '@orbisloom/icons';
import type {
  AssetAuditSummary,
  AssetEntryWithUsage,
  AssetHealthStatus,
  AssetKind,
  AssetTrashRecord,
  BlobRef,
  HubItem,
  HubItemKind,
  SceneEntityDef,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  IconButton,
  Input,
  SegmentedControl,
  Switch,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';

export interface AssetsGcPreview {
  dryRun: boolean;
  scannedBlobs: number;
  protectedBlobs: number;
  orphanBlobs: string[];
  freedBytes: number;
}

export interface AssetsWorkspaceProps {
  connected: boolean;
  assets: AssetEntryWithUsage[];
  assetAudit?: AssetAuditSummary | null;
  assetTrash?: AssetTrashRecord[];
  hubItems: HubItem[];
  selectedEntity: SceneEntityDef | null;
  resolveAssetBlobUrl: (ref: BlobRef) => string;
  resolveHubBlobUrl: (ref: BlobRef) => string;
  onRefreshAssets: () => void;
  onImportFiles: (files: File[], opts?: { groupId?: string; variantKey?: string; name?: string }) => void;
  onUpdateAsset: (
    id: string,
    patch: { name?: string; tags?: string[]; locked?: boolean },
  ) => void;
  onActivateAssetVersion: (id: string) => void;
  onForkAsset: (id: string) => void;
  onDeleteAsset: (id: string) => void;
  onInspectAssetOnStage?: (asset: AssetEntryWithUsage) => void;
  onTrashOrphanAsset?: (relPath: string) => void;
  onRestoreTrashedAsset?: (id: string) => void;
  onSaveAssetToHub: (asset: AssetEntryWithUsage) => void;
  onPlaceAssetInScene: (asset: AssetEntryWithUsage) => void;
  onApplyAssetTexture: (asset: AssetEntryWithUsage) => void;
  onJumpToEntity: (entityId: string) => void;
  onGcAssets: (dryRun: boolean) => Promise<AssetsGcPreview | null>;
  onRefreshHub: (opts?: { query?: string; kind?: HubItemKind }) => void;
  onSaveSelectedEntityToHub: () => void;
  onInstallHubItem: (id: string) => void;
  onDeleteHubItem: (id: string) => void;
}

type AssetsTab = 'project' | 'hub';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function kindIcon(kind: AssetKind, size = 16) {
  if (kind === 'glb') return <BoxIcon size={size} className="text-ol-text-highlight" />;
  if (kind === 'image') return <ImageIcon size={size} className="text-ol-text-ai" />;
  if (kind === 'forge-blueprint' || kind === 'cast-actor') {
    return <DatabaseIcon size={size} className="text-ol-status-info" />;
  }
  return <SparklesIcon size={size} className="text-ol-text-secondary" />;
}

export const AssetsWorkspace = memo(function AssetsWorkspace({
  connected,
  assets,
  assetAudit = null,
  assetTrash = [],
  hubItems,
  selectedEntity,
  resolveAssetBlobUrl,
  resolveHubBlobUrl,
  onRefreshAssets,
  onImportFiles,
  onUpdateAsset,
  onActivateAssetVersion,
  onForkAsset,
  onDeleteAsset,
  onInspectAssetOnStage,
  onTrashOrphanAsset,
  onRestoreTrashedAsset,
  onSaveAssetToHub,
  onPlaceAssetInScene,
  onApplyAssetTexture,
  onJumpToEntity,
  onGcAssets,
  onRefreshHub,
  onSaveSelectedEntityToHub,
  onInstallHubItem,
  onDeleteHubItem,
}: AssetsWorkspaceProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<AssetsTab>('project');
  const [kindFilter, setKindFilter] = useState<AssetKind | 'all'>('all');
  const [healthFilter, setHealthFilter] = useState<AssetHealthStatus | 'all'>('active');
  const [showTrashList, setShowTrashList] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [gcPreview, setGcPreview] = useState<AssetsGcPreview | null>(null);
  const [hubQuery, setHubQuery] = useState('');
  const [hubKind, setHubKind] = useState<HubItemKind | 'all'>('all');

  const importInputRef = useRef<HTMLInputElement>(null);
  const newVersionInputRef = useRef<HTMLInputElement>(null);

  // Group assets into active version cards while keeping full stack available for Detail Drawer
  const { activeCards, versionsByGroupKey } = useMemo(() => {
    const groups = new Map<string, AssetEntryWithUsage[]>();
    for (const a of assets) {
      const gk = `${a.groupId}::${a.variantKey}`;
      const list = groups.get(gk) ?? [];
      list.push(a);
      groups.set(gk, list);
    }
    const cards: AssetEntryWithUsage[] = [];
    for (const list of groups.values()) {
      list.sort((a, b) => b.version - a.version);
      const active = list.find((x) => x.isActiveVersion) ?? list[0];
      if (active) cards.push(active);
    }
    cards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { activeCards: cards, versionsByGroupKey: groups };
  }, [assets]);

  const healthCounts = useMemo(() => {
    const counts = { active: 0, staged: 0, orphan: 0, missing: 0 };
    for (const a of activeCards) {
      const h = a.healthStatus ?? (a.usedBy.length > 0 ? 'active' : 'orphan');
      counts[h]++;
    }
    return counts;
  }, [activeCards]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Auto-fallback to showing all if healthFilter is 'active' and zero active assets exist (e.g., empty starter project)
    const effectiveHealth =
      healthFilter === 'active' && healthCounts.active === 0 ? 'all' : healthFilter;
    return activeCards.filter((a) => {
      const h = a.healthStatus ?? (a.usedBy.length > 0 ? 'active' : 'orphan');
      if (effectiveHealth !== 'all' && h !== effectiveHealth) return false;
      if (kindFilter !== 'all' && a.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.kind.toLowerCase().includes(q) ||
        (a.externalPath && a.externalPath.toLowerCase().includes(q)) ||
        a.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [activeCards, kindFilter, search, healthFilter, healthCounts.active]);

  const selectedAsset = useMemo(() => {
    if (!selectedGroupKey) return filteredCards[0] ?? null;
    const stack = versionsByGroupKey.get(selectedGroupKey);
    if (stack && stack.length > 0) {
      return stack.find((x) => x.isActiveVersion) ?? stack[0];
    }
    return filteredCards[0] ?? null;
  }, [filteredCards, selectedGroupKey, versionsByGroupKey]);

  const selectedStack = useMemo(() => {
    if (!selectedAsset) return [];
    return versionsByGroupKey.get(`${selectedAsset.groupId}::${selectedAsset.variantKey}`) ?? [selectedAsset];
  }, [selectedAsset, versionsByGroupKey]);

  const filteredHubItems = useMemo(() => {
    const q = hubQuery.trim().toLowerCase();
    return hubItems.filter((item) => {
      if (hubKind !== 'all' && item.kind !== hubKind) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [hubItems, hubKind, hubQuery]);

  const handleRunGcPreview = async () => {
    const res = await onGcAssets(true);
    if (res) setGcPreview(res);
  };

  const handleConfirmGc = async () => {
    await onGcAssets(false);
    setGcPreview(null);
  };

  const handleAddTag = () => {
    if (!selectedAsset) return;
    const next = tagDraft.trim();
    if (!next) return;
    if (!selectedAsset.tags.includes(next)) {
      onUpdateAsset(selectedAsset.id, { tags: [...selectedAsset.tags, next] });
    }
    setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    if (!selectedAsset) return;
    onUpdateAsset(selectedAsset.id, {
      tags: selectedAsset.tags.filter((x) => x !== tag),
    });
  };

  return (
    <div
      className="h-full flex flex-col min-h-0"
      onDragOver={(e) => {
        if (tab === 'project') {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        if (tab !== 'project') return;
        e.preventDefault();
        setDragActive(false);
        const dropped = Array.from(e.dataTransfer.files);
        if (dropped.length > 0) onImportFiles(dropped);
      }}
    >
      {/* Hidden native file inputs */}
      <input
        ref={importInputRef}
        type="file"
        multiple
        accept=".glb,.gltf,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.mp4,.json"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) onImportFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={newVersionInputRef}
        type="file"
        accept=".glb,.gltf,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.mp4,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && selectedAsset) {
            onImportFiles([file], {
              groupId: selectedAsset.groupId,
              variantKey: selectedAsset.variantKey,
              name: selectedAsset.name,
            });
          }
          e.target.value = '';
        }}
      />

      {/* Header */}
      <div className="px-4 py-3 border-b border-ol-border-l1 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ImageIcon size={15} className="text-ol-text-highlight shrink-0" />
            <h2 className="text-ol-heading-sm text-ol-text-default m-0">{t('assets.title')}</h2>
            <Badge size="sm" tone="neutral">
              {activeCards.length}
            </Badge>
          </div>
          <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5 truncate">
            {t('assets.subtitle')}
          </p>
        </div>

        <SegmentedControl<AssetsTab>
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'project', label: t('assets.tabProject') },
            { value: 'hub', label: `${t('assets.tabHub')} (${hubItems.length})` },
          ]}
        />
      </div>

      {/* PROJECT ASSETS TAB */}
      {tab === 'project' && (
        <div className="flex-1 min-h-0 flex">
          {/* Left + Center: Toolbar + Grid */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {/* Filter & Action Toolbar */}
            <div className="px-4 py-2.5 border-b border-ol-border-l1 flex flex-wrap items-center gap-2 shrink-0 bg-ol-bg-overlay/30">
              <div className="flex-1 min-w-[180px] max-w-xs">
                <Input
                  size="sm"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('assets.searchPlaceholder')}
                  leadIcon={<SearchIcon size={13} />}
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {activeCards.length > 0 && (
                  <>
                    {(
                      [
                        ['active', `正式在用 (${healthCounts.active})`, 'bg-ol-status-success-surface border-ol-status-success/40 text-ol-status-success'],
                        ['staged', `待接入 (${healthCounts.staged})`, 'bg-ol-status-warning-surface border-ol-status-warning/40 text-ol-status-warning'],
                        ['orphan', `游离废稿 (${healthCounts.orphan})`, 'bg-ol-bg-overlay border-ol-border-l2 text-ol-text-default'],
                        ['missing', `断链 (${healthCounts.missing})`, 'bg-ol-status-danger-surface border-ol-status-danger/40 text-ol-status-danger'],
                        ['all', `全部 (${activeCards.length})`, 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight'],
                      ] as const
                    ).map(([hKey, label, activeCls]) => (
                      <button
                        key={`h-${hKey}`}
                        type="button"
                        onClick={() => setHealthFilter(hKey)}
                        className={cn(
                          'px-2 py-1 rounded-ol-6 text-ol-body-xs border transition-colors cursor-pointer',
                          healthFilter === hKey
                            ? `${activeCls} font-medium`
                            : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                    <span className="w-px h-4 bg-ol-border-l1 mx-0.5" />
                  </>
                )}
                {(
                  [
                    ['all', t('assets.filterAll')],
                    ['glb', t('assets.filterGlb')],
                    ['image', t('assets.filterImage')],
                    ['audio', t('assets.filterAudio')],
                    ['video', t('assets.filterVideo')],
                    ['forge-blueprint', t('assets.filterBlueprint')],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={cn(
                      'px-2 py-1 rounded-ol-6 text-ol-body-xs border transition-colors cursor-pointer',
                      kindFilter === k
                        ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight font-medium'
                        : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="ml-auto flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="highlight"
                  disabled={!connected}
                  leadIcon={<UploadIcon size={13} />}
                  onClick={() => importInputRef.current?.click()}
                >
                  {t('assets.importBtn')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!connected}
                  onClick={() => void handleRunGcPreview()}
                >
                  {t('assets.gcBtn')}
                </Button>
                <Tooltip content={t('common.refresh')}>
                  <IconButton size="sm" variant="ghost" aria-label={t('common.refresh')} onClick={onRefreshAssets}>
                    <RefreshIcon size={13} />
                  </IconButton>
                </Tooltip>
              </div>
            </div>

            {/* Unindexed Historical Folders & Safe Trash Banner */}
            {((assetAudit?.unindexedFolders.length ?? 0) > 0 || assetTrash.length > 0) && (
              <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-overlay/50 flex flex-wrap items-center justify-between gap-2 text-ol-body-sm">
                <div className="text-ol-text-secondary space-y-0.5">
                  {assetAudit?.unindexedFolders.map((uf) => (
                    <div key={uf.relPath}>
                      <span className="font-mono text-ol-text-default">{uf.relPath}</span> · {uf.reason}
                    </div>
                  ))}
                </div>
                {assetTrash.length > 0 && (
                  <Button size="xs" variant="outline" onClick={() => setShowTrashList((v) => !v)}>
                    {showTrashList ? '隐藏回收站' : `.orbis/trash/ 可还原 (${assetTrash.length})`}
                  </Button>
                )}
              </div>
            )}

            {showTrashList && assetTrash.length > 0 && (
              <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-canvas/70 space-y-1.5 max-h-36 overflow-y-auto text-ol-body-sm">
                {assetTrash.map((tr) => (
                  <div key={tr.id} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-ol-text-secondary truncate">{tr.originalRelPath}</span>
                    {onRestoreTrashedAsset && (
                      <Button size="xs" variant="subtle" onClick={() => onRestoreTrashedAsset(tr.id)}>
                        一键还原
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Optional GC Dry-Run Banner */}
            {gcPreview && (
              <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-overlay/60 flex items-center justify-between gap-2 text-ol-body-xs">
                <span className="text-ol-text-default">
                  {gcPreview.orphanBlobs.length > 0
                    ? t('assets.gcPreview', {
                        count: gcPreview.orphanBlobs.length,
                        kb: Math.max(1, Math.round(gcPreview.freedBytes / 1024)),
                      })
                    : t('assets.gcClean', { protected: gcPreview.protectedBlobs })}
                </span>
                <div className="flex items-center gap-1.5">
                  {gcPreview.orphanBlobs.length > 0 && (
                    <Button size="xs" variant="danger" onClick={() => void handleConfirmGc()}>
                      {t('assets.gcConfirm')}
                    </Button>
                  )}
                  <Button size="xs" variant="ghost" onClick={() => setGcPreview(null)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </div>
            )}

            {/* Asset Grid */}
            <div
              className={cn(
                'flex-1 min-h-0 overflow-y-auto p-4 transition-colors',
                dragActive && 'bg-ol-bg-highlight-subtle/30 ring-2 ring-inset ring-ol-border-highlight',
              )}
            >
              {filteredCards.length === 0 ? (
                <EmptyState
                  icon={<FolderIcon size={24} />}
                  title={t('assets.emptyTitle')}
                  description={t('assets.emptyDesc')}
                  action={
                    <Button
                      size="sm"
                      variant="highlight"
                      disabled={!connected}
                      leadIcon={<UploadIcon size={13} />}
                      onClick={() => importInputRef.current?.click()}
                    >
                      {t('assets.importBtn')}
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                  {filteredCards.map((asset) => {
                    const stack = versionsByGroupKey.get(`${asset.groupId}::${asset.variantKey}`) ?? [asset];
                    const isSelected = selectedAsset?.id === asset.id;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => setSelectedGroupKey(`${asset.groupId}::${asset.variantKey}`)}
                        className={cn(
                          'text-left rounded-ol-10 border bg-ol-bg-base overflow-hidden transition-all cursor-pointer flex flex-col',
                          isSelected
                            ? 'border-ol-border-highlight ring-1 ring-ol-border-highlight shadow-ol-200'
                            : 'border-ol-border-l1 hover:border-ol-border-l2',
                        )}
                      >
                        <div className="aspect-[16/10] w-full bg-ol-bg-overlay flex items-center justify-center relative overflow-hidden">
                          {asset.kind === 'image' ? (
                            <img
                              src={resolveAssetBlobUrl(asset.blobRef)}
                              alt={asset.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-1 text-ol-text-tertiary">
                              {kindIcon(asset.kind, 24)}
                              <span className="text-ol-body-xs uppercase tracking-wider font-mono">
                                {asset.kind}
                              </span>
                            </div>
                          )}

                          {/* Top-left health / version badge */}
                          <div className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-ol-6 bg-ol-bg-float/90 backdrop-blur-sm px-0.5 py-0.5 shadow-ol-100">
                            {asset.healthStatus === 'missing' ? (
                              <Badge size="sm" tone="danger">
                                断链
                              </Badge>
                            ) : asset.healthStatus === 'staged' ? (
                              <Badge size="sm" tone="warning">
                                待接入
                              </Badge>
                            ) : asset.healthStatus === 'orphan' && asset.externalPath ? (
                              <Badge size="sm" tone="neutral">
                                废稿
                              </Badge>
                            ) : asset.externalPath ? (
                              <Badge size="sm" tone="success">
                                在用
                              </Badge>
                            ) : (
                              <Badge size="sm" tone={stack.length > 1 ? 'ai' : 'neutral'}>
                                v{asset.version}
                                {stack.length > 1 ? `/${stack.length}` : ''}
                              </Badge>
                            )}
                          </div>

                          {/* Top-right lock / usage indicators */}
                          <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                            {asset.locked && (
                              <span className="size-5 rounded-ol-6 bg-ol-bg-float/90 border border-ol-border-l1 flex items-center justify-center text-ol-text-default">
                                <LockIcon size={11} />
                              </span>
                            )}
                            {asset.usedBy.length > 0 && (
                              <Badge size="sm" tone="success">
                                {asset.usedBy.length}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="p-2.5 space-y-1">
                          <div className="text-ol-body-sm font-medium text-ol-text-default truncate">
                            {asset.name}
                          </div>
                          <div className="flex items-center justify-between text-ol-body-sm text-ol-text-tertiary">
                            <span className="uppercase">{asset.kind}</span>
                            <span className="font-mono">{formatBytes(asset.sizeBytes)}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 text-center text-ol-body-sm text-ol-text-tertiary">
                {t('assets.dropHint')} · <code>imports/</code>
              </div>
            </div>
          </div>

          {/* Right Detail Drawer */}
          <aside className="w-[320px] shrink-0 border-l border-ol-border-l1 bg-ol-bg-base/70 flex flex-col min-h-0">
            {!selectedAsset ? (
              <div className="flex-1 flex items-center justify-center p-5 text-center text-ol-body-xs text-ol-text-tertiary">
                {t('assets.selectHint')}
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-ol-body-xs font-semibold uppercase tracking-wider text-ol-text-tertiary">
                    {t('assets.detailTitle')}
                  </span>
                  <Badge size="sm" tone={selectedAsset.externalPath ? 'info' : 'neutral'}>
                    {selectedAsset.externalPath ? 'EXT' : `v${selectedAsset.version}`} · {formatBytes(selectedAsset.sizeBytes)}
                  </Badge>
                </div>

                {selectedAsset.externalPath && (
                  <div className="px-2 py-1.5 rounded-ol-6 bg-ol-bg-overlay border border-ol-border-l1 text-ol-body-sm font-mono text-ol-text-secondary break-all">
                    {selectedAsset.externalPath}
                  </div>
                )}

                {/* Preview Box */}
                <div className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay aspect-[16/10] flex items-center justify-center overflow-hidden">
                  {selectedAsset.kind === 'image' ? (
                    <img
                      src={resolveAssetBlobUrl(selectedAsset.blobRef)}
                      alt={selectedAsset.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-ol-text-tertiary">
                      {kindIcon(selectedAsset.kind, 28)}
                      <span className="text-ol-body-xs font-mono">{selectedAsset.mimeType}</span>
                    </div>
                  )}
                </div>

                {/* Primary Scene & Stage Actions */}
                <div className="flex flex-wrap gap-1.5">
                  {selectedAsset.kind === 'glb' && onInspectAssetOnStage && selectedAsset.healthStatus !== 'missing' && (
                    <Button
                      size="sm"
                      variant="invert"
                      className="flex-1"
                      leadIcon={<BoxIcon size={13} />}
                      onClick={() => onInspectAssetOnStage(selectedAsset)}
                    >
                      展台检视
                    </Button>
                  )}
                  {selectedAsset.kind === 'glb' && !onInspectAssetOnStage && (
                    <Button
                      size="sm"
                      variant="highlight"
                      className="flex-1"
                      leadIcon={<PlusIcon size={13} />}
                      onClick={() => onPlaceAssetInScene(selectedAsset)}
                    >
                      {t('assets.placeInScene')}
                    </Button>
                  )}
                  {selectedAsset.externalPath && selectedAsset.healthStatus === 'orphan' && onTrashOrphanAsset && (
                    <Button
                      size="sm"
                      variant="dangerSubtle"
                      className="flex-1"
                      leadIcon={<TrashIcon size={13} />}
                      onClick={() => onTrashOrphanAsset(selectedAsset.externalPath)}
                    >
                      安全移入回收站
                    </Button>
                  )}
                  {selectedAsset.kind === 'image' && (
                    <Button
                      size="sm"
                      variant="highlight"
                      className="flex-1"
                      disabled={!selectedEntity || selectedEntity.kind === 'data'}
                      onClick={() => onApplyAssetTexture(selectedAsset)}
                    >
                      {t('assets.applyTexture')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!connected}
                    onClick={() => onSaveAssetToHub(selectedAsset)}
                  >
                    {t('assets.saveToHub')}
                  </Button>
                </div>

                {/* Inline Rename */}
                <div className="space-y-1">
                  <label className="text-ol-body-sm font-medium text-ol-text-tertiary">
                    {t('assets.rename')}
                  </label>
                  <Input
                    key={`${selectedAsset.id}-${selectedAsset.name}`}
                    size="sm"
                    defaultValue={selectedAsset.name}
                    disabled={!connected || selectedAsset.locked}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      if (next && next !== selectedAsset.name) {
                        onUpdateAsset(selectedAsset.id, { name: next });
                      }
                    }}
                  />
                </div>

                {/* Lock Toggle */}
                <div className="flex items-center justify-between gap-2 py-1 border-y border-ol-border-l1">
                  <span className="inline-flex items-center gap-1.5 text-ol-body-xs text-ol-text-secondary">
                    {selectedAsset.locked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
                    {t('assets.locked')}
                  </span>
                  <Switch
                    checked={selectedAsset.locked}
                    disabled={!connected}
                    onCheckedChange={(checked) => onUpdateAsset(selectedAsset.id, { locked: checked })}
                  />
                </div>

                {/* Tags */}
                <div className="space-y-1.5">
                  <label className="text-ol-body-sm font-medium text-ol-text-tertiary">
                    {t('assets.tags')}
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {selectedAsset.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-round text-ol-body-sm bg-ol-bg-overlay border border-ol-border-l1 text-ol-text-secondary"
                      >
                        #{tag}
                        {!selectedAsset.locked && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(tag)}
                            className="bg-transparent border-0 p-0 text-ol-text-tertiary hover:text-ol-text-default cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <Input
                    size="sm"
                    value={tagDraft}
                    disabled={!connected || selectedAsset.locked}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder={t('assets.tagPlaceholder')}
                  />
                </div>

                {/* Version Stack (v3 / v2 / v1) */}
                <div className="space-y-2 pt-2 border-t border-ol-border-l1">
                  <div className="flex items-center justify-between">
                    <span className="text-ol-body-sm font-semibold text-ol-text-tertiary uppercase tracking-wider">
                      {t('assets.versionStack')} ({selectedStack.length})
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!connected}
                        leadIcon={<UploadIcon size={11} />}
                        onClick={() => newVersionInputRef.current?.click()}
                      >
                        {t('assets.uploadNewVersion')}
                      </Button>
                      <Tooltip content={t('assets.forkVersion')}>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label={t('assets.forkVersion')}
                          disabled={!connected}
                          onClick={() => onForkAsset(selectedAsset.id)}
                        >
                          <CopyIcon size={12} />
                        </IconButton>
                      </Tooltip>
                    </div>
                  </div>

                  <div className="space-y-1">
                    {selectedStack.map((ver) => (
                      <div
                        key={ver.id}
                        className={cn(
                          'flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-8 border text-ol-body-xs',
                          ver.isActiveVersion
                            ? 'bg-ol-bg-highlight-subtle/60 border-ol-border-highlight text-ol-text-default'
                            : 'bg-ol-bg-overlay/40 border-ol-border-l1 text-ol-text-secondary',
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold">v{ver.version}</span>
                            {ver.isActiveVersion && (
                              <Badge size="sm" tone="success">
                                {t('assets.activeVersion')}
                              </Badge>
                            )}
                          </div>
                          <div className="text-ol-body-xs font-mono text-ol-text-tertiary truncate">
                            {ver.blobRef.slice(0, 22)}…
                          </div>
                        </div>

                        {!ver.isActiveVersion && (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={!connected}
                            onClick={() => onActivateAssetVersion(ver.id)}
                          >
                            {t('assets.switchVersion')}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Used By References (Clickable Entity Jump!) */}
                <div className="space-y-1.5 pt-2 border-t border-ol-border-l1">
                  <span className="text-ol-body-sm font-semibold text-ol-text-tertiary uppercase tracking-wider">
                    {t('assets.usedBy', { count: selectedAsset.usedBy.length })}
                  </span>
                  {selectedAsset.usedBy.length === 0 ? (
                    <p className="text-ol-body-xs text-ol-text-tertiary m-0">{t('assets.unused')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedAsset.usedBy.map((consumer) => {
                        const isEntity = consumer.startsWith('entity:');
                        const entityId = isEntity ? consumer.slice('entity:'.length) : '';
                        return (
                          <button
                            key={consumer}
                            type="button"
                            disabled={!isEntity}
                            onClick={() => isEntity && onJumpToEntity(entityId)}
                            className={cn(
                              'inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-6 text-ol-body-sm border font-mono',
                              isEntity
                                ? 'bg-ol-bg-overlay border-ol-border-l2 text-ol-text-default hover:border-ol-border-highlight cursor-pointer'
                                : 'bg-ol-bg-overlay/50 border-ol-border-l1 text-ol-text-tertiary cursor-default',
                            )}
                          >
                            <CheckCircleIcon size={10} className="text-ol-status-success" />
                            <span>{consumer}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Reference-Guarded Delete */}
                <div className="pt-2 border-t border-ol-border-l1 space-y-1.5">
                  {selectedAsset.usedBy.length > 0 && (
                    <p className="text-ol-body-sm text-ol-status-warning m-0">
                      {t('assets.deleteBlocked', { count: selectedAsset.usedBy.length })}
                    </p>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    className="w-full"
                    disabled={!connected || selectedAsset.locked || selectedAsset.usedBy.length > 0}
                    leadIcon={<TrashIcon size={13} />}
                    onClick={() => onDeleteAsset(selectedAsset.id)}
                  >
                    {t('assets.delete')}
                  </Button>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* PERSONAL HUB TAB (Cross-Project Library) */}
      {tab === 'hub' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-4 py-2.5 border-b border-ol-border-l1 flex flex-wrap items-center gap-2 shrink-0 bg-ol-bg-overlay/30">
            <div className="flex-1 min-w-[200px] max-w-xs">
              <Input
                size="sm"
                value={hubQuery}
                onChange={(e) => setHubQuery(e.target.value)}
                placeholder={t('hub.searchPlaceholder')}
                leadIcon={<SearchIcon size={13} />}
              />
            </div>

            <div className="flex items-center gap-1">
              {(['all', 'asset', 'entity-template', 'editor-pipeline', 'process'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setHubKind(k)}
                  className={cn(
                    'px-2 py-1 rounded-ol-6 text-ol-body-xs border transition-colors cursor-pointer',
                    hubKind === k
                      ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-highlight font-medium'
                      : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-secondary hover:text-ol-text-default',
                  )}
                >
                  {k === 'all' ? t('assets.filterAll') : k}
                </button>
              ))}
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {selectedEntity && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!connected}
                  onClick={onSaveSelectedEntityToHub}
                >
                  {t('hub.saveSelected', { name: selectedEntity.name })}
                </Button>
              )}
              <Tooltip content={t('common.refresh')}>
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label={t('common.refresh')}
                  onClick={() => onRefreshHub()}
                >
                  <RefreshIcon size={13} />
                </IconButton>
              </Tooltip>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            {filteredHubItems.length === 0 ? (
              <EmptyState
                icon={<DatabaseIcon size={24} />}
                title={t('assets.hubEmptyTitle')}
                description={t('assets.hubEmptyDesc')}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredHubItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-3 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-2">
                      {item.blobRef && item.mimeType.startsWith('image/') && (
                        <div className="aspect-[16/9] rounded-ol-8 bg-ol-bg-overlay overflow-hidden">
                          <img
                            src={resolveHubBlobUrl(item.blobRef)}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-ol-body-md font-semibold text-ol-text-default truncate">
                            {item.name}
                          </div>
                          {item.description && (
                            <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5 line-clamp-2">
                              {item.description}
                            </p>
                          )}
                        </div>
                        <Badge size="sm" tone="neutral">
                          {item.kind}
                        </Badge>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-ol-border-l1">
                      <Button
                        size="xs"
                        variant="highlight"
                        disabled={!connected}
                        leadIcon={<ArrowDownToLineIcon size={12} />}
                        onClick={() => onInstallHubItem(item.id)}
                      >
                        {t('hub.install')}
                      </Button>
                      <Tooltip content={t('common.delete')}>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label={t('common.delete')}
                          disabled={!connected}
                          onClick={() => onDeleteHubItem(item.id)}
                        >
                          <TrashIcon size={12} />
                        </IconButton>
                      </Tooltip>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
