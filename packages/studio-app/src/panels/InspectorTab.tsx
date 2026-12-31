import {
  BoxIcon,
  ChevronRightIcon,
  DatabaseIcon,
  DiceIcon,
  ForkIcon,
  LockIcon,
  PackageIcon,
  PlusIcon,
  RedoIcon,
  SunIcon,
  TrashIcon,
  UndoIcon,
  UnlockIcon,
} from '@orbisloom/icons';
import {
  normalizeSceneEnvironment,
  normalizeWorldGenConfig,
  type AssetEntryWithUsage,
  type BlobRef,
  type DrillPath,
  type GameplayProcessCard,
  type SceneEntityDef,
  type SceneEnvironmentDef,
  type Vec3Array,
  type WorldGenConfig,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  ColorField,
  EmptyState,
  IconButton,
  Input,
  InspectorSection,
  NumberScrubInput,
  PropertyRow,
  Select,
  Slider,
  Switch,
  Tooltip,
  Vec3Field,
} from '@orbisloom/ui';
import { memo, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { getComponentPresenter } from '../presenters/componentPresenterRegistry';

export interface InspectorTabProps {
  entity: SceneEntityDef | null;
  allEntities: SceneEntityDef[];
  animationClips?: string[];
  lockedPaths: string[];
  drillPath: DrillPath;
  environment?: SceneEnvironmentDef;
  worldGen?: WorldGenConfig;
  assets: AssetEntryWithUsage[];
  processes?: GameplayProcessCard[];
  onOpenProcess?: (processId: string) => void;
  onDrillToIndex: (index: number) => void;
  onDrillToComponent: (entityId: string, componentKey: string) => void;
  onUpdateEntity: (patch: {
    id: string;
    name?: string;
    position?: Vec3Array;
    rotation?: Vec3Array;
    scale?: Vec3Array;
    color?: string;
    emissive?: string;
    metalness?: number;
    roughness?: number;
    textureBlob?: string;
    normalBlob?: string;
    normalScale?: number;
    modelBlobRef?: BlobRef;
    activeClip?: string;
    assetId?: string;
    scriptTag?: string;
  }) => void;
  onSetParent: (id: string, parentId?: string) => void;
  onUpdateComponent: (id: string, component: string, data: Record<string, unknown>) => void;
  onRemoveComponent: (id: string, component: string) => void;
  onToggleLock: (id: string, locked: boolean) => void;
  onToggleComponentLock: (id: string, component: string, locked: boolean) => void;
  onUpdateEnvironment: (patch: Partial<SceneEnvironmentDef>) => void;
  onUpdateWorldGen: (patch: Partial<WorldGenConfig>) => void;
  onRollWorldGenSeed: () => void;
  onForkAsset: (assetId: string) => void;
  onActivateAssetVersion?: (assetId: string) => void;
  onSaveEntityToHub: (entityId: string) => void;
  onDuplicate?: (ent: SceneEntityDef) => void;
  onDelete: (id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const InspectorTab = memo(function InspectorTab({
  entity,
  allEntities,
  animationClips = [],
  lockedPaths,
  drillPath,
  environment,
  worldGen,
  assets,
  processes = [],
  onOpenProcess,
  onDrillToIndex,
  onDrillToComponent,
  onUpdateEntity,
  onSetParent,
  onUpdateComponent,
  onRemoveComponent,
  onToggleLock,
  onToggleComponentLock,
  onUpdateEnvironment,
  onUpdateWorldGen,
  onRollWorldGenSeed,
  onForkAsset,
  onActivateAssetVersion,
  onSaveEntityToHub,
  onDelete,
  onUndo,
  onRedo,
}: InspectorTabProps) {
  const { t } = useI18n();
  const [nameDraft, setNameDraft] = useState(entity?.name ?? '');
  const [tagDraft, setTagDraft] = useState(entity?.scriptTag ?? '');
  const [newCompName, setNewCompName] = useState('');
  const [addingComp, setAddingComp] = useState(false);

  useEffect(() => {
    setNameDraft(entity?.name ?? '');
    setTagDraft(entity?.scriptTag ?? '');
  }, [entity?.id, entity?.name, entity?.scriptTag]);

  const activeDrill = drillPath[drillPath.length - 1];

  // Tier 1 Dedicated Presenter: Sky, Lighting & Fog Environment
  if (activeDrill?.kind === 'environment') {
    const env = normalizeSceneEnvironment(environment);
    return (
      <div className="space-y-2.5">
        <BreadcrumbStrip drillPath={drillPath} onSelect={onDrillToIndex} />
        <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay px-2.5 py-2 flex items-center gap-2">
          <SunIcon size={14} className="text-ol-status-warning shrink-0" />
          <span className="text-ol-heading-xs text-ol-text-default">{t('inspector.envTitle')}</span>
        </div>

        <InspectorSection title={t('left.environment')}>
          <PropertyRow label={t('inspector.skyColor')}>
            <ColorField value={env.skyColor} onChange={(skyColor) => onUpdateEnvironment({ skyColor })} />
          </PropertyRow>
          <PropertyRow label={t('inspector.fogEnabled')}>
            <div className="flex justify-end">
              <Switch checked={env.fogEnabled} onCheckedChange={(fogEnabled) => onUpdateEnvironment({ fogEnabled })} />
            </div>
          </PropertyRow>
          {env.fogEnabled && (
            <PropertyRow label={t('inspector.fogDensity')}>
              <NumberScrubInput
                value={env.fogDensity}
                step={0.002}
                min={0}
                max={0.2}
                onChange={(fogDensity) => onUpdateEnvironment({ fogDensity })}
              />
            </PropertyRow>
          )}
          <PropertyRow label={t('inspector.sunIntensity')}>
            <NumberScrubInput
              value={env.sunIntensity}
              step={0.1}
              min={0}
              max={6}
              onChange={(sunIntensity) => onUpdateEnvironment({ sunIntensity })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.sunAngle')}>
            <NumberScrubInput
              value={env.sunAngle}
              step={5}
              onChange={(sunAngle) => onUpdateEnvironment({ sunAngle })}
            />
          </PropertyRow>
        </InspectorSection>
      </div>
    );
  }

  // Tier 1 Dedicated Presenter: Phase 0 · World Generator
  if (activeDrill?.kind === 'worldgen') {
    const wg = normalizeWorldGenConfig(worldGen);
    const ParamsPresenter = getComponentPresenter('WorldGenParams');
    return (
      <div className="space-y-2.5">
        <BreadcrumbStrip drillPath={drillPath} onSelect={onDrillToIndex} />
        <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay px-2.5 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <DiceIcon size={14} className="text-ol-text-ai shrink-0" />
            <span className="text-ol-heading-xs text-ol-text-default truncate">{t('inspector.wgTitle')}</span>
          </div>
          <Button size="xs" variant="ai" leadIcon={<DiceIcon size={12} />} onClick={onRollWorldGenSeed}>
            {t('left.rollSeed')}
          </Button>
        </div>

        <InspectorSection title={t('left.worldGen')}>
          <PropertyRow label={t('inspector.wgEnabled')}>
            <div className="flex justify-end">
              <Switch checked={wg.enabled} onCheckedChange={(enabled) => onUpdateWorldGen({ enabled })} />
            </div>
          </PropertyRow>
          <PropertyRow label={t('inspector.wgSeed')}>
            <NumberScrubInput
              value={wg.seed}
              step={1}
              onChange={(seed) => onUpdateWorldGen({ seed: Math.trunc(seed) })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.wgScript')}>
            <Input
              size="sm"
              placeholder="scripts/worldGen.ts"
              value={wg.scriptPath}
              onChange={(e) => onUpdateWorldGen({ scriptPath: e.target.value })}
              className="font-mono text-ol-mono-xs"
            />
          </PropertyRow>
        </InspectorSection>

        <InspectorSection title={t('inspector.wgParams')}>
          <ParamsPresenter
            entityId="__worldGen__"
            componentKey="WorldGenParams"
            data={wg.params}
            disabled={false}
            onChange={(nextParams) =>
              onUpdateWorldGen({ params: nextParams as Record<string, number | string | boolean> })
            }
          />
        </InspectorSection>
      </div>
    );
  }

  if (!entity) {
    return <EmptyState icon={<BoxIcon />} title={t('inspector.emptyTitle')} description={t('inspector.emptyDesc')} />;
  }

  const locked = Boolean(entity.locked) || lockedPaths.includes(`entities.${entity.id}`);
  const transformLocked = locked || lockedPaths.includes(`entities.${entity.id}.Transform`);
  const appearanceLocked = locked || lockedPaths.includes(`entities.${entity.id}.Appearance`);
  const modelLocked = locked || lockedPaths.includes(`entities.${entity.id}.Model`);
  const isDataEntity = entity.kind === 'data';
  const boundTextureAsset = entity.textureBlob
    ? assets.find((a) => a.blobRef === entity.textureBlob && a.isActiveVersion) ??
      assets.find((a) => a.blobRef === entity.textureBlob)
    : undefined;
  const boundTextureVersions = boundTextureAsset
    ? assets
        .filter((a) => a.groupId === boundTextureAsset.groupId && a.variantKey === boundTextureAsset.variantKey)
        .sort((a, b) => b.version - a.version)
    : [];
  const glbAssets = assets.filter((a) => a.kind === 'glb' && a.isActiveVersion !== false);
  const parentOptions = [
    { value: '__root__', label: t('inspector.parentNone') },
    ...allEntities
      .filter((e) => e.id !== entity.id && e.kind !== 'data')
      .map((e) => ({ value: e.id, label: e.name })),
  ];
  const focusedComponent = activeDrill?.kind === 'component' ? activeDrill.id : null;
  const componentEntries = Object.entries(entity.components ?? {});

  const handleAddComponent = () => {
    const clean = newCompName.trim();
    if (!clean) return;
    onUpdateComponent(entity.id, clean, { enabled: true, value: 1 });
    setNewCompName('');
    setAddingComp(false);
  };

  return (
    <div className="space-y-2.5">
      <BreadcrumbStrip drillPath={drillPath} onSelect={onDrillToIndex} />

      <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay px-2.5 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-1.5">
          {isDataEntity ? (
            <DatabaseIcon size={13} className="text-ol-text-ai shrink-0" />
          ) : entity.kind === 'glb' ? (
            <PackageIcon size={13} className="text-ol-text-highlight shrink-0" />
          ) : (
            <BoxIcon size={13} className="text-ol-text-highlight shrink-0" />
          )}
          <span className="text-ol-heading-xs text-ol-text-default truncate">{entity.name}</span>
          {locked && (
            <Badge tone="warning" size="sm">
              {t('inspector.locked')}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <Tooltip content={t('inspector.saveToHub')}>
            <IconButton
              size="xs"
              variant="ghost"
              aria-label={t('inspector.saveToHub')}
              onClick={() => onSaveEntityToHub(entity.id)}
            >
              <PackageIcon />
            </IconButton>
          </Tooltip>
          <Tooltip content={t('dock.undo')} shortcut="Ctrl+Z">
            <IconButton size="xs" variant="ghost" aria-label={t('dock.undo')} onClick={onUndo}>
              <UndoIcon />
            </IconButton>
          </Tooltip>
          <Tooltip content={t('dock.redo')} shortcut="Ctrl+Shift+Z">
            <IconButton size="xs" variant="ghost" aria-label={t('dock.redo')} onClick={onRedo}>
              <RedoIcon />
            </IconButton>
          </Tooltip>
          <Tooltip content={locked ? t('dock.unlock') : t('dock.lock')}>
            <IconButton
              size="xs"
              variant="ghost"
              active={locked}
              aria-label={locked ? t('dock.unlock') : t('dock.lock')}
              onClick={() => onToggleLock(entity.id, !locked)}
            >
              {locked ? <LockIcon className="text-ol-status-warning" /> : <UnlockIcon />}
            </IconButton>
          </Tooltip>
          <Tooltip content={t('dock.delete')}>
            <IconButton
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-label={t('dock.delete')}
              onClick={() => onDelete(entity.id)}
              className="hover:text-ol-status-danger hover:bg-ol-status-danger-surface"
            >
              <TrashIcon />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      {/* Surface Layer 1: Basics (Name + Parent Hierarchy) */}
      {!focusedComponent && (
        <InspectorSection title={t('inspector.identity')}>
          <PropertyRow label={t('inspector.name')}>
            <Input
              size="sm"
              disabled={locked}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => {
                if (nameDraft.trim() && nameDraft !== entity.name) {
                  onUpdateEntity({ id: entity.id, name: nameDraft.trim() });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nameDraft.trim()) {
                  onUpdateEntity({ id: entity.id, name: nameDraft.trim() });
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
          </PropertyRow>
          {!isDataEntity && (
            <PropertyRow label={t('inspector.parent')}>
              <Select
                size="sm"
                disabled={locked}
                value={entity.parentId ?? '__root__'}
                onValueChange={(val) => onSetParent(entity.id, val === '__root__' ? undefined : val)}
                options={parentOptions}
              />
            </PropertyRow>
          )}
        </InspectorSection>
      )}

      {/* Surface Layer 2: 3D Model & Material (Tier 1 Presenters) */}
      {!isDataEntity && (!focusedComponent || focusedComponent === 'Model') && (
        <InspectorSection
          title={t('inspector.model')}
          badge={entity.kind === 'glb' ? 'GLB' : entity.primitive}
          defaultOpen={entity.kind === 'glb' || glbAssets.length > 0}
          actions={
            <IconButton
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-label="Lock Model"
              onClick={() =>
                onToggleComponentLock(entity.id, 'Model', !lockedPaths.includes(`entities.${entity.id}.Model`))
              }
            >
              {modelLocked ? <LockIcon size={11} className="text-ol-status-warning" /> : <UnlockIcon size={11} />}
            </IconButton>
          }
        >
          <PropertyRow label={t('inspector.replaceModel')}>
            {glbAssets.length > 0 ? (
              <Select
                size="sm"
                disabled={modelLocked}
                value={entity.modelBlobRef ?? '__none__'}
                onValueChange={(val) => {
                  const found = glbAssets.find((a) => a.blobRef === val);
                  if (found) {
                    onUpdateEntity({ id: entity.id, modelBlobRef: found.blobRef, assetId: found.id });
                  }
                }}
                options={[
                  { value: '__none__', label: entity.kind === 'glb' ? 'GLB' : t('inspector.modelPrimitive') },
                  ...Array.from(
                    new Map(
                      glbAssets.map((a) => [a.blobRef, { value: a.blobRef, label: `${a.name} v${a.version}` }] as const),
                    ).values(),
                  ),
                ]}
              />
            ) : (
              <span className="text-ol-body-xs text-ol-text-tertiary">{t('inspector.noGlbAssets')}</span>
            )}
          </PropertyRow>
          {entity.kind === 'glb' && animationClips.length > 0 && (
            <PropertyRow label={t('inspector.animationClip')}>
              <Select
                size="sm"
                disabled={modelLocked}
                value={entity.activeClip ?? animationClips[0] ?? '__none__'}
                onValueChange={(activeClip) => onUpdateEntity({ id: entity.id, activeClip })}
                options={[
                  { value: '__none__', label: t('inspector.clipNone') },
                  ...animationClips.map((c) => ({ value: c, label: c })),
                ]}
              />
            </PropertyRow>
          )}
        </InspectorSection>
      )}

      {!isDataEntity && (!focusedComponent || focusedComponent === 'Appearance') && (
        <InspectorSection
          title={t('inspector.appearance')}
          badge={appearanceLocked ? t('inspector.locked') : undefined}
          actions={
            <IconButton
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-label="Lock Appearance"
              onClick={() =>
                onToggleComponentLock(
                  entity.id,
                  'Appearance',
                  !lockedPaths.includes(`entities.${entity.id}.Appearance`),
                )
              }
            >
              {appearanceLocked ? (
                <LockIcon size={11} className="text-ol-status-warning" />
              ) : (
                <UnlockIcon size={11} />
              )}
            </IconButton>
          }
        >
          <PropertyRow label={t('inspector.baseColor')}>
            <ColorField
              value={entity.color}
              disabled={appearanceLocked}
              onChange={(color) => onUpdateEntity({ id: entity.id, color })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.roughness')}>
            <Slider
              min={0}
              max={1}
              step={0.05}
              disabled={appearanceLocked}
              value={[entity.roughness ?? 0.45]}
              onValueChange={([roughness]) => onUpdateEntity({ id: entity.id, roughness })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.metalness')}>
            <Slider
              min={0}
              max={1}
              step={0.05}
              disabled={appearanceLocked}
              value={[entity.metalness ?? 0.2]}
              onValueChange={([metalness]) => onUpdateEntity({ id: entity.id, metalness })}
            />
          </PropertyRow>
          {boundTextureAsset && (
            <div className="mt-1.5 rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/60 px-2 py-1.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-ol-body-xs font-medium text-ol-text-default truncate">
                    {boundTextureAsset.name} (v{boundTextureAsset.version})
                  </div>
                  <div className="text-ol-body-xs text-ol-text-tertiary">
                    {boundTextureAsset.usedBy.length > 1
                      ? t('inspector.sharedBy', { count: boundTextureAsset.usedBy.length })
                      : t('inspector.exclusive')}
                  </div>
                </div>
                {boundTextureAsset.usedBy.length > 1 && (
                  <Button
                    size="xs"
                    variant="outline"
                    leadIcon={<ForkIcon size={11} />}
                    onClick={() => onForkAsset(boundTextureAsset.id)}
                  >
                    {t('inspector.fork')}
                  </Button>
                )}
              </div>
              {boundTextureVersions.length > 1 && onActivateAssetVersion && (
                <PropertyRow label={t('inspector.switchVersion')}>
                  <Select
                    size="xs"
                    disabled={appearanceLocked}
                    value={boundTextureAsset.id}
                    onValueChange={(assetId) => onActivateAssetVersion(assetId)}
                    options={boundTextureVersions.map((v) => ({
                      value: v.id,
                      label: `v${v.version}${v.isActiveVersion ? ' ★' : ''}`,
                    }))}
                  />
                </PropertyRow>
              )}
            </div>
          )}
          {/* Normal Map (PBR Tangent-Space Normal Map + Strength) */}
          <PropertyRow label="法线贴图">
            <Select
              size="xs"
              disabled={appearanceLocked}
              value={entity.normalBlob || '__none__'}
              onValueChange={(val) =>
                onUpdateEntity({
                  id: entity.id,
                  normalBlob: val === '__none__' ? '' : val,
                })
              }
              options={[
                { value: '__none__', label: '无' },
                ...Array.from(
                  new Map(
                    assets
                      .filter((a) => a.kind === 'image' && a.isActiveVersion)
                      .map((a) => [a.blobRef, { value: a.blobRef, label: a.name }] as const),
                  ).values(),
                ),
              ]}
            />
          </PropertyRow>
          {entity.normalBlob && (
            <PropertyRow label="法线强度">
              <Slider
                value={[entity.normalScale ?? 1]}
                min={0}
                max={3}
                step={0.05}
                disabled={appearanceLocked}
                onValueChange={([v]) => onUpdateEntity({ id: entity.id, normalScale: v })}
              />
            </PropertyRow>
          )}
        </InspectorSection>
      )}

      {/* Middle Layer: Transform (collapsible; viewport Gizmo handles direct dragging!) */}
      {!isDataEntity && (!focusedComponent || focusedComponent === 'Transform') && (
        <InspectorSection
          title={t('inspector.transform')}
          badge={transformLocked ? t('inspector.locked') : undefined}
          defaultOpen={false}
          actions={
            <IconButton
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-label="Lock Transform"
              onClick={() =>
                onToggleComponentLock(entity.id, 'Transform', !lockedPaths.includes(`entities.${entity.id}.Transform`))
              }
            >
              {transformLocked ? <LockIcon size={11} className="text-ol-status-warning" /> : <UnlockIcon size={11} />}
            </IconButton>
          }
        >
          <PropertyRow label={t('inspector.position')} stacked>
            <Vec3Field
              value={entity.position}
              step={0.1}
              disabled={transformLocked}
              onChange={(position) => onUpdateEntity({ id: entity.id, position })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.rotation')} stacked>
            <Vec3Field
              value={entity.rotation}
              step={0.1}
              disabled={transformLocked}
              onChange={(rotation) => onUpdateEntity({ id: entity.id, rotation })}
            />
          </PropertyRow>
          <PropertyRow label={t('inspector.scale')} stacked>
            <Vec3Field
              value={entity.scale}
              step={0.05}
              min={0.05}
              disabled={transformLocked}
              onChange={(scale) => onUpdateEntity({ id: entity.id, scale })}
            />
          </PropertyRow>
        </InspectorSection>
      )}

      {/* In-Place Express Lane: Related Gameplay Process Chips */}
      {processes.length > 0 && onOpenProcess && (
        (() => {
          const tag = entity.scriptTag ? `#${entity.scriptTag}` : '';
          const related = processes.filter(
            (p) =>
              (tag && (p.reads.includes(tag) || p.writes.includes(tag))) ||
              p.reads.includes(entity.id) ||
              p.writes.includes(entity.id) ||
              p.reads.includes(entity.name) ||
              p.writes.includes(entity.name),
          );
          if (related.length === 0) return null;
          return (
            <InspectorSection title={t('gameplay.relatedProcesses')} badge={related.length}>
              <div className="flex flex-wrap gap-1.5">
                {related.map((p) => (
                  <Button
                    key={p.id}
                    size="xs"
                    variant="subtle"
                    onClick={() => onOpenProcess(p.id)}
                  >
                    {p.title}
                  </Button>
                ))}
              </div>
            </InspectorSection>
          );
        })()
      )}

      {/* Deep Layer: Behavior Tag + Open ECS Components (Tier 0/1/2 Presenters) */}
      <InspectorSection
        key={`adv-${entity.id}-${addingComp ? 'open' : 'auto'}`}
        title={t('inspector.advanced')}
        badge={componentEntries.length}
        defaultOpen={addingComp || isDataEntity || componentEntries.length > 0}
        actions={
          <Tooltip content={t('inspector.addComponent')}>
            <IconButton
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-label={t('inspector.addComponent')}
              onClick={(e) => {
                e.stopPropagation();
                setAddingComp((v) => !v);
              }}
            >
              <PlusIcon size={12} />
            </IconButton>
          </Tooltip>
        }
      >
        {!focusedComponent && (
          <PropertyRow label={t('inspector.scriptTag')}>
            <Input
              size="sm"
              disabled={locked}
              placeholder={t('inspector.scriptTagPlaceholder')}
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onBlur={() => {
                if (tagDraft !== (entity.scriptTag ?? '')) {
                  onUpdateEntity({ id: entity.id, scriptTag: tagDraft.trim() });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onUpdateEntity({ id: entity.id, scriptTag: tagDraft.trim() });
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="font-mono text-ol-mono-xs"
            />
          </PropertyRow>
        )}

        {addingComp && (
          <div className="space-y-1.5 my-2">
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                autoFocus
                value={newCompName}
                onChange={(e) => setNewCompName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddComponent();
                  if (e.key === 'Escape') setAddingComp(false);
                }}
                placeholder={t('inspector.componentPlaceholder')}
                className="flex-1"
              />
              <Button size="xs" variant="invert" onClick={handleAddComponent}>
                {t('inspector.add')}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-ol-body-sm text-ol-text-tertiary">
              <span>{t('presenter.quickAdd')}:</span>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  onUpdateComponent(entity.id, 'ForgeBlueprint', {
                    parts: [
                      {
                        id: 'part_1',
                        name: 'Base Wall',
                        shape: 'box',
                        width: 4,
                        height: 2.4,
                        depth: 3.2,
                        elevationY: 0,
                        color: '#e5dfd3',
                      },
                      {
                        id: 'part_2',
                        name: 'Thatch Roof',
                        shape: 'roof',
                        width: 4.6,
                        height: 1.8,
                        depth: 3.8,
                        elevationY: 2.4,
                        color: '#d4a359',
                      },
                    ],
                  });
                  setAddingComp(false);
                }}
              >
                + ForgeBlueprint
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  onUpdateComponent(entity.id, 'CastVoice', {
                    waveform: 'triangle',
                    pitchHz: 340,
                    durationMs: 260,
                    vibratoHz: 4.5,
                    gain: 0.35,
                  });
                  setAddingComp(false);
                }}
              >
                + CastVoice
              </Button>
            </div>
          </div>
        )}

        {componentEntries.length === 0 ? (
          <div className="text-ol-body-xs text-ol-text-tertiary py-1">{t('inspector.noComponents')}</div>
        ) : (
          <div className="space-y-2 mt-1.5">
            {componentEntries
              .filter(([key]) => !focusedComponent || focusedComponent === key)
              .map(([compKey, compVal]) => {
                const compLocked = locked || lockedPaths.includes(`entities.${entity.id}.${compKey}`);
                const Presenter = getComponentPresenter(compKey);
                return (
                  <div
                    key={compKey}
                    className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/45 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDrillToComponent(entity.id, compKey)}
                        className="inline-flex items-center gap-1 text-ol-body-xs font-semibold text-ol-text-default hover:text-ol-text-highlight cursor-pointer bg-transparent border-0 p-0"
                      >
                        <span>{compKey}</span>
                        {!focusedComponent && <ChevronRightIcon size={11} className="text-ol-text-tertiary" />}
                      </button>
                      <div className="flex items-center gap-0.5">
                        <IconButton
                          size="xs"
                          variant="ghost"
                          disabled={locked}
                          aria-label={`Lock ${compKey}`}
                          onClick={() =>
                            onToggleComponentLock(
                              entity.id,
                              compKey,
                              !lockedPaths.includes(`entities.${entity.id}.${compKey}`),
                            )
                          }
                        >
                          {compLocked ? (
                            <LockIcon size={11} className="text-ol-status-warning" />
                          ) : (
                            <UnlockIcon size={11} />
                          )}
                        </IconButton>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          disabled={compLocked}
                          aria-label={`Remove ${compKey}`}
                          onClick={() => onRemoveComponent(entity.id, compKey)}
                          className="hover:text-ol-status-danger"
                        >
                          <TrashIcon size={11} />
                        </IconButton>
                      </div>
                    </div>
                    <Presenter
                      entityId={entity.id}
                      componentKey={compKey}
                      data={compVal}
                      disabled={compLocked}
                      onChange={(nextData) => onUpdateComponent(entity.id, compKey, nextData)}
                    />
                  </div>
                );
              })}
          </div>
        )}
      </InspectorSection>
    </div>
  );
});

function BreadcrumbStrip({
  drillPath,
  onSelect,
}: {
  drillPath: DrillPath;
  onSelect: (index: number) => void;
}) {
  const { t } = useI18n();
  if (drillPath.length <= 1) return null;
  return (
    <div className="flex items-center flex-wrap gap-1 px-1 text-ol-body-sm text-ol-text-tertiary">
      {drillPath.map((seg, idx) => {
        const isLast = idx === drillPath.length - 1;
        const label =
          seg.kind === 'world'
            ? t('breadcrumb.world')
            : seg.kind === 'environment'
              ? t('left.environment')
              : seg.kind === 'worldgen'
                ? t('left.worldGen')
                : seg.label;
        return (
          <span key={`${seg.kind}-${seg.id}`} className="inline-flex items-center gap-1">
            {idx > 0 && <ChevronRightIcon size={10} />}
            <button
              type="button"
              onClick={() => onSelect(idx)}
              className={
                isLast
                  ? 'text-ol-text-default font-medium cursor-default bg-transparent border-0 p-0'
                  : 'text-ol-text-secondary hover:text-ol-text-default cursor-pointer bg-transparent border-0 p-0'
              }
            >
              {label}
            </button>
          </span>
        );
      })}
    </div>
  );
}
