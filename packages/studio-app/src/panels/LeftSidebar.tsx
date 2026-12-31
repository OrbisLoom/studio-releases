import {
  BoxIcon,
  ChevronLeftIcon,
  ConeIcon,
  CylinderIcon,
  DatabaseIcon,
  DiceIcon,
  ImageIcon,
  LayersIcon,
  LockIcon,
  PackageIcon,
  PlusIcon,
  RefreshIcon,
  SidebarLeftIcon,
  SphereIcon,
  SunIcon,
  TorusIcon,
  UploadIcon,
} from '@orbisloom/icons';
import {
  normalizeSceneEnvironment,
  normalizeWorldGenConfig,
  type PrimitiveKind,
  type SceneDoc,
  type SceneEntityDef,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelHeader,
  IconButton,
  InspectorSection,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useRef } from 'react';
import { useI18n } from '../i18n';

export function primitiveIcon(kind?: string, size = 13) {
  switch (kind) {
    case 'sphere':
      return <SphereIcon size={size} />;
    case 'cylinder':
      return <CylinderIcon size={size} />;
    case 'cone':
      return <ConeIcon size={size} />;
    case 'torus':
      return <TorusIcon size={size} />;
    case 'glb':
      return <PackageIcon size={size} />;
    case 'data':
      return <DatabaseIcon size={size} />;
    default:
      return <BoxIcon size={size} />;
  }
}

export interface LeftSidebarProps {
  scene: SceneDoc;
  selectedEntityId: string | null;
  drilledEntityId: string | null;
  assetCount: number;
  importingGlb?: boolean;
  refreshing?: boolean;
  width?: number;
  onWidthChange?: (width: number) => void;
  onRefresh?: () => void;
  onCollapse?: () => void;
  onSelectEntity: (id: string) => void;
  onDrillIntoEntity: (id: string) => void;
  onExitDrill: () => void;
  onSpawnPrimitive: (kind: PrimitiveKind, parentId?: string) => void;
  onImportGlb: (file: File, parentId?: string) => void;
  onSpawnDataEntity: () => void;
  onSelectEnvironment: () => void;
  onSelectWorldGen: () => void;
  onRollWorldGenSeed: () => void;
  onOpenAssets: () => void;
}

export const LeftSidebar = memo(function LeftSidebar({
  scene,
  selectedEntityId,
  drilledEntityId,
  assetCount,
  importingGlb = false,
  refreshing = false,
  width = 252,
  onWidthChange,
  onRefresh,
  onCollapse,
  onSelectEntity,
  onDrillIntoEntity,
  onExitDrill,
  onSpawnPrimitive,
  onImportGlb,
  onSpawnDataEntity,
  onSelectEnvironment,
  onSelectWorldGen,
  onRollWorldGenSeed,
  onOpenAssets,
}: LeftSidebarProps) {
  const { t } = useI18n();
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  const visualEntities = scene.entities.filter((e) => e.kind !== 'data');
  const dataEntities = scene.entities.filter((e) => e.kind === 'data');
  const drilledEntity = drilledEntityId ? scene.entities.find((e) => e.id === drilledEntityId) ?? null : null;
  const env = normalizeSceneEnvironment(scene.environment);
  const worldGen = normalizeWorldGenConfig(scene.worldGen);

  // Build parent -> children map for clean hierarchical indentation
  const visualIds = new Set(visualEntities.map((e) => e.id));
  const childrenMap = new Map<string, SceneEntityDef[]>();
  const roots: SceneEntityDef[] = [];
  for (const ent of visualEntities) {
    if (ent.parentId && visualIds.has(ent.parentId)) {
      const list = childrenMap.get(ent.parentId) ?? [];
      list.push(ent);
      childrenMap.set(ent.parentId, list);
    } else {
      roots.push(ent);
    }
  }

  const flattened: Array<{ ent: SceneEntityDef; depth: number }> = [];
  const visit = (list: SceneEntityDef[], depth: number) => {
    for (const ent of list) {
      flattened.push({ ent, depth });
      const kids = childrenMap.get(ent.id);
      if (kids && kids.length > 0 && depth < 6) {
        visit(kids, depth + 1);
      }
    }
  };

  if (drilledEntity) {
    visit(childrenMap.get(drilledEntity.id) ?? [], 0);
  } else {
    visit(roots, 0);
  }

  const spawnParentId = drilledEntity?.id ?? undefined;

  return (
    <FloatingPanel
      width={width}
      minWidth={216}
      maxWidth={360}
      resizeSide="right"
      onWidthChange={onWidthChange}
      className="h-full pointer-events-auto"
    >
      <input
        ref={glbInputRef}
        type="file"
        className="hidden"
        accept=".glb,.gltf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportGlb(f, spawnParentId);
          e.target.value = '';
        }}
      />

      <FloatingPanelHeader
        title={t('left.title')}
        subtitle={t('left.subtitle', { visual: visualEntities.length, data: dataEntities.length })}
        actions={
          <div className="flex items-center gap-0.5">
            <DropdownMenu>
              <Tooltip content={t('left.add')}>
                <DropdownMenuTrigger asChild>
                  <IconButton size="xs" variant="subtle" loading={importingGlb} aria-label={t('left.add')}>
                    <PlusIcon />
                  </IconButton>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent align="end">
                <DropdownMenuItem icon={<UploadIcon />} onSelect={() => glbInputRef.current?.click()}>
                  {t('left.addGlb')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t('left.addPrimitives')}</DropdownMenuLabel>
                <DropdownMenuItem icon={<BoxIcon />} onSelect={() => onSpawnPrimitive('box', spawnParentId)}>
                  {t('left.addCube')}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<SphereIcon />} onSelect={() => onSpawnPrimitive('sphere', spawnParentId)}>
                  {t('left.addSphere')}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<CylinderIcon />} onSelect={() => onSpawnPrimitive('cylinder', spawnParentId)}>
                  {t('left.addCylinder')}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<ConeIcon />} onSelect={() => onSpawnPrimitive('cone', spawnParentId)}>
                  {t('left.addCone')}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<TorusIcon />} onSelect={() => onSpawnPrimitive('torus', spawnParentId)}>
                  {t('left.addTorus')}
                </DropdownMenuItem>
                {selectedEntityId && !drilledEntity && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      icon={<PlusIcon />}
                      onSelect={() => onSpawnPrimitive('box', selectedEntityId)}
                    >
                      {t('left.addChild')}
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t('left.addNonRender')}</DropdownMenuLabel>
                <DropdownMenuItem icon={<DatabaseIcon />} onSelect={onSpawnDataEntity}>
                  {t('left.addDataEntity')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {onRefresh && (
              <Tooltip content={t('left.refresh')}>
                <IconButton
                  size="xs"
                  variant="ghost"
                  loading={refreshing}
                  aria-label={t('left.refresh')}
                  onClick={onRefresh}
                >
                  <RefreshIcon />
                </IconButton>
              </Tooltip>
            )}
            {onCollapse && (
              <Tooltip content={t('nav.toggleLeft')} shortcut="Ctrl+\">
                <IconButton size="xs" variant="ghost" aria-label={t('nav.toggleLeft')} onClick={onCollapse}>
                  <SidebarLeftIcon />
                </IconButton>
              </Tooltip>
            )}
          </div>
        }
      />

      <FloatingPanelBody>
        {drilledEntity && (
          <div className="mb-2 rounded-ol-8 border border-ol-border-highlight bg-ol-bg-highlight-subtle/40 px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ol-body-sm font-medium text-ol-text-highlight">{t('left.drilledHint')}</span>
              <Button size="xs" variant="ghost" leadIcon={<ChevronLeftIcon size={11} />} onClick={onExitDrill}>
                {t('left.backToWorld')}
              </Button>
            </div>
            <div className="text-ol-body-sm font-semibold text-ol-text-default truncate">{drilledEntity.name}</div>
          </div>
        )}

        <InspectorSection
          title={drilledEntity ? t('left.childrenSection', { count: flattened.length }) : t('left.objects')}
          badge={flattened.length}
        >
          {flattened.length === 0 ? (
            <EmptyState
              icon={<LayersIcon />}
              title={drilledEntity ? t('left.childrenSection', { count: 0 }) : t('left.emptyScene')}
              description={drilledEntity ? t('left.noChildren') : t('left.emptySceneDesc')}
            />
          ) : (
            <div className="space-y-0.5">
              {flattened.map(({ ent, depth }) => {
                const selected = ent.id === selectedEntityId;
                const kidCount = childrenMap.get(ent.id)?.length ?? 0;
                return (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => onSelectEntity(ent.id)}
                    onDoubleClick={() => onDrillIntoEntity(ent.id)}
                    style={{ paddingLeft: `${8 + depth * 14}px` }}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 pr-2 py-1.5 rounded-ol-6 text-left transition-colors cursor-pointer border',
                      selected
                        ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-default'
                        : 'bg-transparent border-transparent text-ol-text-secondary hover:bg-ol-bg-overlay-hover hover:text-ol-text-default',
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={cn('shrink-0', selected ? 'text-ol-text-highlight' : 'text-ol-icon-tertiary')}>
                        {primitiveIcon(ent.kind === 'glb' ? 'glb' : ent.primitive)}
                      </span>
                      <span className="text-ol-body-sm truncate font-medium">{ent.name}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {kidCount > 0 && (
                        <Badge tone="neutral" size="sm">
                          {kidCount}
                        </Badge>
                      )}
                      {ent.locked && <LockIcon size={11} className="text-ol-status-warning" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </InspectorSection>

        <InspectorSection title={t('left.worldSettings')} badge={dataEntities.length + 2} defaultOpen={false}>
          <div className="space-y-1">
            <button
              type="button"
              onClick={onSelectEnvironment}
              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-6 text-left text-ol-text-secondary hover:bg-ol-bg-overlay-hover hover:text-ol-text-default transition-colors cursor-pointer bg-transparent border border-transparent"
            >
              <span className="flex items-center gap-2 min-w-0">
                <SunIcon size={13} className="text-ol-status-warning shrink-0" />
                <span className="text-ol-body-xs font-medium truncate">{t('left.environment')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span className="text-ol-body-xs font-mono tabular-nums text-ol-text-tertiary">
                  {Math.round(env.sunAngle)}°
                </span>
                <span
                  className="size-2.5 rounded-full border border-ol-border-l2 shrink-0"
                  style={{ backgroundColor: env.skyColor }}
                  title={env.skyColor}
                />
              </span>
            </button>

            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-ol-6 border border-ol-border-l1 bg-ol-bg-overlay/50">
              <button
                type="button"
                onClick={onSelectWorldGen}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer bg-transparent border-0 p-0"
              >
                <DiceIcon size={13} className="text-ol-text-ai shrink-0" />
                <div className="min-w-0">
                  <div className="text-ol-body-xs font-medium text-ol-text-default truncate">{t('left.worldGen')}</div>
                  <div className="text-ol-body-xs font-mono tabular-nums text-ol-text-tertiary">
                    {t('left.seedLabel', { seed: worldGen.seed })}
                  </div>
                </div>
              </button>
              <Tooltip content={t('left.rollSeed')}>
                <IconButton size="xs" variant="ghost" aria-label={t('left.rollSeed')} onClick={onRollWorldGenSeed}>
                  <DiceIcon size={12} />
                </IconButton>
              </Tooltip>
            </div>

            {dataEntities.map((ent) => {
              const selected = ent.id === selectedEntityId;
              const compCount = Object.keys(ent.components ?? {}).length;
              return (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => onSelectEntity(ent.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-ol-6 text-left transition-colors cursor-pointer border',
                    selected
                      ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-default'
                      : 'bg-transparent border-transparent text-ol-text-secondary hover:bg-ol-bg-overlay-hover hover:text-ol-text-default',
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <DatabaseIcon
                      size={13}
                      className={cn('shrink-0', selected ? 'text-ol-text-highlight' : 'text-ol-text-ai')}
                    />
                    <span className="text-ol-body-xs truncate font-medium">{ent.name}</span>
                  </span>
                  <Badge tone="neutral" size="sm">
                    {compCount}
                  </Badge>
                </button>
              );
            })}
          </div>
        </InspectorSection>

        <div className="pt-1">
          <Button
            size="xs"
            variant="ghost"
            leadIcon={<ImageIcon size={13} />}
            className="w-full justify-between"
            onClick={onOpenAssets}
          >
            <span>{t('left.openAssetManager')}</span>
            <Badge tone="neutral" size="sm">
              {assetCount}
            </Badge>
          </Button>
        </div>
      </FloatingPanelBody>
    </FloatingPanel>
  );
});
