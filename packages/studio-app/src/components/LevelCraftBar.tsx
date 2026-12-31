import {
  EyeIcon,
  GlobeIcon,
  LayersIcon,
  MagnetIcon,
  PlusIcon,
  RefreshIcon,
  SlidersIcon,
  SparklesIcon,
  SunIcon,
  TrashIcon,
} from '@orbisloom/icons';
import type {
  AssetEntryWithUsage,
  BiomeCraftRule,
  BiomeRulesDoc,
  LevelLayoutDoc,
  StudioSurfaceStyle,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  FloatingToolbar,
  Input,
  Slider,
  Spinner,
  ToolbarDivider,
} from '@orbisloom/ui';
import { memo, useMemo, useState } from 'react';

export type LevelShotKey = 'hero' | 'harbor' | 'plaza' | 'bluff' | 'aerial';
export type LevelMoodKey = 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter';
export type LevelScatterPreset = 'coastal_palms' | 'lush_forest' | 'meadow_shrubs' | 'camp_clutter';
export type LevelDebugViewKey = 'final' | 'no-ink' | 'albedo' | 'lighting' | 'wireframe';

export interface LevelPaletteOption {
  id: string;
  name: string;
  category: string;
  file: string;
  externalPath: string;
}

export interface LevelCraftBarProps {
  stageMode: 'single' | 'level-craft';
  stagedAsset: AssetEntryWithUsage | null;
  stageGlbCount: number;
  stageShowHumanScale: boolean;
  style: StudioSurfaceStyle;
  layout: LevelLayoutDoc | null;
  palette: LevelPaletteOption[];
  biomeRules: BiomeRulesDoc | null;
  levelMood: LevelMoodKey;
  levelTerrainSnap: boolean;
  levelDirty: boolean;
  levelUseRealViewport: boolean;
  levelViewMode: 'island' | 'biome';
  levelBiomePreview: string;
  levelDebugView: LevelDebugViewKey;
  levelPostAo: boolean;
  levelPostBloom: boolean;
  levelSeed: number;
  realViewportUrl: string | null;
  saving: boolean;
  scattering: boolean;
  onSetStageMode: (mode: 'single' | 'level-craft') => void;
  onCycleStagedGlb: (delta: number) => void;
  onToggleHumanScale: () => void;
  onSetStyle: (style: StudioSurfaceStyle) => void;
  onSelectShot: (shot: LevelShotKey) => void;
  onSelectMood: (mood: LevelMoodKey) => void;
  onToggleTerrainSnap: () => void;
  onSetUseRealViewport: (useReal: boolean) => void;
  onSetViewMode: (viewMode: 'island' | 'biome', biome?: string) => void;
  onSetDebugOptions: (patch: { view?: LevelDebugViewKey; ao?: boolean; bloom?: boolean; seed?: number }) => void;
  onSpawnAsset: (assetId: string) => void;
  onScatter: (preset: LevelScatterPreset, count: number, seed: number) => void;
  onClearScatter: () => void;
  onUpdateBiomeRule: (biome: string, patch: Partial<Omit<BiomeCraftRule, 'biome'>>) => void;
  onSaveToRepo: () => void;
  onReloadFromRepo: () => void;
}

const SHOTS: Array<{ key: LevelShotKey; label: string }> = [
  { key: 'hero', label: '英雄' },
  { key: 'harbor', label: '渔港' },
  { key: 'plaza', label: '广场' },
  { key: 'bluff', label: '高地' },
  { key: 'aerial', label: '俯瞰' },
];

const MOODS: Array<{ key: LevelMoodKey; label: string }> = [
  { key: 'morning', label: '清晨' },
  { key: 'afternoon', label: '午后' },
  { key: 'dusk', label: '黄昏' },
  { key: 'night', label: '月夜' },
  { key: 'winter', label: '寒冬' },
];

const SCATTER_PRESETS: Array<{ key: LevelScatterPreset; label: string; desc: string }> = [
  { key: 'coastal_palms', label: '海岸椰林', desc: '低海拔沙滩/海湾 · 拱形椰树 + 灌木 + 椰果' },
  { key: 'lush_forest', label: '苍翠林岭', desc: '高地/后山脊 · 塔松 + 云冠橡树 + 柏树' },
  { key: 'meadow_shrubs', label: '生态微景', desc: '中层草甸 · 灌木丛 + 绘本蘑菇 + 浆果草药' },
  { key: 'camp_clutter', label: '营地烟火', desc: '广场周边 · 雨水桶 + 原木堆 + 歪木篱笆' },
];

type PopoverKind = 'none' | 'scatter' | 'add' | 'biomes' | 'render';

const DEBUG_VIEWS: Array<{ key: LevelDebugViewKey; label: string }> = [
  { key: 'final', label: '成品 ink' },
  { key: 'no-ink', label: '去墨线' },
  { key: 'albedo', label: '固有色' },
  { key: 'lighting', label: '受光色阶' },
  { key: 'wireframe', label: '地形线框' },
];

export const LevelCraftBar = memo(function LevelCraftBar({
  stageMode,
  stagedAsset,
  stageGlbCount,
  stageShowHumanScale,
  style,
  layout,
  palette,
  biomeRules,
  levelMood,
  levelTerrainSnap,
  levelDirty,
  levelUseRealViewport,
  levelViewMode,
  levelBiomePreview,
  levelDebugView,
  levelPostAo,
  levelPostBloom,
  levelSeed,
  realViewportUrl,
  saving,
  scattering,
  onSetStageMode,
  onCycleStagedGlb,
  onToggleHumanScale,
  onSetStyle,
  onSelectShot,
  onSelectMood,
  onToggleTerrainSnap,
  onSetUseRealViewport,
  onSetViewMode,
  onSetDebugOptions,
  onSpawnAsset,
  onScatter,
  onClearScatter,
  onUpdateBiomeRule,
  onSaveToRepo,
  onReloadFromRepo,
}: LevelCraftBarProps) {
  const [popover, setPopover] = useState<PopoverKind>('none');
  const [scatterPreset, setScatterPreset] = useState<LevelScatterPreset>('coastal_palms');
  const [scatterCount, setScatterCount] = useState(10);
  const [scatterSeed, setScatterSeed] = useState(2026);
  const [assetSearch, setAssetSearch] = useState('');
  const [selectedBiome, setSelectedBiome] = useState(levelBiomePreview || 'coast');
  const [seedDraft, setSeedDraft] = useState(String(levelSeed));

  const togglePopover = (next: PopoverKind) => setPopover((cur) => (cur === next ? 'none' : next));

  const filteredPalette = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return palette.filter(
      (p) =>
        p.id !== 'island_cove_base' &&
        (!q || p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)),
    );
  }, [palette, assetSearch]);

  const biomeKeys = useMemo(() => Object.keys(biomeRules?.biomes ?? {}), [biomeRules]);
  const activeBiomeRule = biomeRules?.biomes?.[selectedBiome] ?? (biomeKeys[0] ? biomeRules?.biomes?.[biomeKeys[0]] : null);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex flex-col items-center gap-2 max-w-[94vw]">
      {/* Floating Popover Drawer (Scatter / Add Asset / 12-Biome Rules) */}
      {stageMode === 'level-craft' && popover !== 'none' && (
        <div className="pointer-events-auto w-[460px] max-w-[92vw] rounded-ol-12 border border-ol-border-l2 bg-ol-bg-float-glass-strong backdrop-blur-2xl shadow-ol-300 p-3.5 space-y-3 ol-animate-fade-in">
          {popover === 'scatter' && (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SparklesIcon size={14} className="text-ol-text-ai" />
                  <span className="text-ol-body-sm font-semibold text-ol-text-default">生态泊松撒点（自动避让建筑与陡崖）</span>
                </div>
                <Button size="xs" variant="ghost" onClick={() => setPopover('none')}>
                  收起
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SCATTER_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setScatterPreset(p.key)}
                    className={cn(
                      'text-left p-2 rounded-ol-8 border transition-colors cursor-pointer',
                      scatterPreset === p.key
                        ? 'border-ol-border-ai bg-ol-bg-overlay-active text-ol-text-default'
                        : 'border-ol-border-l1 bg-ol-bg-overlay/40 hover:bg-ol-bg-overlay-hover text-ol-text-secondary',
                    )}
                  >
                    <div className="text-ol-body-xs font-semibold">{p.label}</div>
                    <div className="text-ol-body-xs text-ol-text-tertiary mt-0.5 leading-snug">{p.desc}</div>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="space-y-1">
                  <div className="flex justify-between text-ol-body-sm text-ol-text-secondary">
                    <span>撒点数量</span>
                    <span className="font-mono text-ol-text-default">{scatterCount} 件</span>
                  </div>
                  <Slider
                    min={3}
                    max={25}
                    step={1}
                    value={[scatterCount]}
                    onValueChange={([v]) => setScatterCount(v)}
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-ol-body-sm text-ol-text-secondary">随机种子</div>
                  <div className="flex items-center gap-1">
                    <Input
                      size="sm"
                      type="number"
                      value={String(scatterSeed)}
                      onChange={(e) => setScatterSeed(Number(e.target.value) || 1)}
                      className="font-mono"
                    />
                    <Button size="xs" variant="outline" onClick={() => setScatterSeed(Math.floor(Math.random() * 99999))}>
                      换种
                    </Button>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-ol-border-l1">
                <Button
                  size="xs"
                  variant="dangerSubtle"
                  leadIcon={<TrashIcon size={12} />}
                  onClick={onClearScatter}
                >
                  清空撒点物件
                </Button>
                <Button
                  size="xs"
                  variant="ai"
                  disabled={scattering}
                  leadIcon={scattering ? <Spinner size="xs" /> : <SparklesIcon size={12} />}
                  onClick={() => onScatter(scatterPreset, scatterCount, scatterSeed)}
                >
                  立即撒点并写入岛屿
                </Button>
              </div>
            </>
          )}

          {popover === 'add' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ol-body-sm font-semibold text-ol-text-default">
                  添加 env-v2 物件（自动贴合岛屿曲面）
                </span>
                <Button size="xs" variant="ghost" onClick={() => setPopover('none')}>
                  收起
                </Button>
              </div>
              <Input
                size="sm"
                placeholder="搜索建筑 / 树 / 道具（如 hut、palm、campfire）…"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
              />
              <div className="max-h-52 overflow-y-auto grid grid-cols-2 gap-1.5 pr-1">
                {filteredPalette.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSpawnAsset(item.id);
                      setPopover('none');
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-ol-6 border border-ol-border-l1 bg-ol-bg-overlay/50 hover:bg-ol-bg-overlay-hover hover:border-ol-border-ai/60 text-left cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-ol-body-xs font-medium text-ol-text-default truncate">{item.name}</div>
                      <div className="text-ol-body-xs font-mono text-ol-text-tertiary truncate">{item.id}</div>
                    </div>
                    <Badge tone="neutral" size="sm">
                      {item.category}
                    </Badge>
                  </button>
                ))}
              </div>
            </>
          )}

          {popover === 'biomes' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GlobeIcon size={14} className="text-ol-text-ai" />
                  <span className="text-ol-body-sm font-semibold text-ol-text-default">
                    程序化星球 · 12 群系地编规则
                  </span>
                </div>
                <Button size="xs" variant="ghost" onClick={() => setPopover('none')}>
                  收起
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                {biomeKeys.map((b) => {
                  const rule = biomeRules?.biomes?.[b];
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSelectedBiome(b)}
                      className={cn(
                        'px-2 py-0.5 rounded-ol-6 text-ol-body-sm border cursor-pointer transition-colors',
                        selectedBiome === b
                          ? 'border-ol-border-ai bg-ol-bg-overlay-active text-ol-text-default font-medium'
                          : 'border-ol-border-l1 bg-ol-bg-overlay/40 text-ol-text-secondary hover:text-ol-text-default',
                      )}
                    >
                      {rule?.label || b}
                    </button>
                  );
                })}
              </div>
              {activeBiomeRule && (
                <div className="space-y-2 pt-1">
                  {(
                    [
                      ['grassMul', '草地覆盖密度'],
                      ['flowerMul', '野花点缀密度'],
                      ['treeDensityMul', '林木疏密倍率'],
                      ['rockDensityMul', '露头与散石密度'],
                      ['reliefMul', '地形明暗起伏'],
                      ['roadWearMul', '建筑踩实土路/墙脚贴花'],
                      ['doodadMul', '倒木/苔石微景密度'],
                    ] as const
                  ).map(([field, label]) => {
                    const val = activeBiomeRule[field];
                    return (
                      <div key={field} className="grid grid-cols-[140px_1fr_42px] items-center gap-2">
                        <span className="text-ol-body-xs text-ol-text-secondary truncate">{label}</span>
                        <Slider
                          min={0}
                          max={2.5}
                          step={0.05}
                          value={[val]}
                          onValueChange={([v]) => onUpdateBiomeRule(activeBiomeRule.biome, { [field]: v })}
                        />
                        <span className="text-right font-mono text-ol-body-sm text-ol-text-default">
                          {val.toFixed(2)}×
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-ol-border-l1">
                    <span className="text-ol-body-xs text-ol-text-tertiary">
                      自动写回 <code className="font-mono">biome-rules.json</code>
                    </span>
                    <Button
                      size="xs"
                      variant={levelViewMode === 'biome' && levelBiomePreview === activeBiomeRule.biome ? 'ai' : 'outline'}
                      onClick={() => {
                        onSetUseRealViewport(true);
                        onSetViewMode('biome', activeBiomeRule.biome);
                      }}
                    >
                      实机预览「{activeBiomeRule.label || activeBiomeRule.biome}」
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}

          {popover === 'render' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <EyeIcon size={14} className="text-ol-text-ai" />
                  <span className="text-ol-body-sm font-semibold text-ol-text-default">
                    真实引擎渲染管线 · 诊断与双视图
                  </span>
                </div>
                <Button size="xs" variant="ghost" onClick={() => setPopover('none')}>
                  收起
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-ol-body-sm text-ol-text-secondary">渲染引擎</span>
                <div className="inline-flex items-center gap-1">
                  <Button
                    size="xs"
                    variant={levelUseRealViewport ? 'ai' : 'outline'}
                    onClick={() => onSetUseRealViewport(true)}
                  >
                    Style-B 实机管线 (4×MSAA)
                  </Button>
                  <Button
                    size="xs"
                    variant={!levelUseRealViewport ? 'subtle' : 'ghost'}
                    onClick={() => onSetUseRealViewport(false)}
                  >
                    轻量 PBR
                  </Button>
                </div>
              </div>

              {levelUseRealViewport && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ol-body-sm text-ol-text-secondary">场景视图</span>
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="xs"
                        variant={levelViewMode === 'island' ? 'ai' : 'outline'}
                        onClick={() => onSetViewMode('island')}
                      >
                        精编海岸岛
                      </Button>
                      <Button
                        size="xs"
                        variant={levelViewMode === 'biome' ? 'ai' : 'outline'}
                        onClick={() => onSetViewMode('biome', selectedBiome)}
                      >
                        星球 12 群系实景
                      </Button>
                    </div>
                  </div>

                  {levelViewMode === 'island' && (
                    <>
                      <div className="space-y-1">
                        <div className="text-ol-body-sm text-ol-text-secondary">着色诊断视图</div>
                        <div className="flex flex-wrap gap-1">
                          {DEBUG_VIEWS.map((dv) => (
                            <Button
                              key={dv.key}
                              size="xs"
                              variant={levelDebugView === dv.key ? 'ai' : 'outline'}
                              onClick={() => onSetDebugOptions({ view: dv.key })}
                            >
                              {dv.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ol-body-sm text-ol-text-secondary">后处理开关</span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="xs"
                            variant={levelPostAo ? 'subtle' : 'ghost'}
                            onClick={() => onSetDebugOptions({ ao: !levelPostAo })}
                          >
                            GTAO {levelPostAo ? '开' : '关'}
                          </Button>
                          <Button
                            size="xs"
                            variant={levelPostBloom ? 'subtle' : 'ghost'}
                            onClick={() => onSetDebugOptions({ bloom: !levelPostBloom })}
                          >
                            Bloom {levelPostBloom ? '开' : '关'}
                          </Button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ol-body-sm text-ol-text-secondary">程序化岛屿种子 (0=标准湾)</span>
                        <div className="flex items-center gap-1">
                          <Input
                            size="sm"
                            type="number"
                            value={seedDraft}
                            onChange={(e) => setSeedDraft(e.target.value)}
                            className="w-20 font-mono"
                          />
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              const parsed = Number(seedDraft);
                              onSetDebugOptions({ seed: Number.isFinite(parsed) ? Math.trunc(parsed) : 0 });
                            }}
                          >
                            应用
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              const s = Math.floor(Math.random() * 9999) + 1;
                              setSeedDraft(String(s));
                              onSetDebugOptions({ seed: s });
                            }}
                          >
                            随机
                          </Button>
                        </div>
                      </div>
                    </>
                  )}

                  {realViewportUrl && (
                    <div className="flex items-center justify-between pt-1.5 border-t border-ol-border-l1 text-ol-body-xs text-ol-text-tertiary">
                      <span className="truncate font-mono">{realViewportUrl}</span>
                      <a
                        href={realViewportUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-ol-text-ai hover:underline shrink-0 ml-2"
                      >
                        独立窗口打开 ↗
                      </a>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Main Bottom Floating Control Bar (crisp single non-wrapping line) */}
      <FloatingToolbar density="compact" className="pointer-events-auto rounded-ol-round px-2 gap-1 flex-nowrap whitespace-nowrap">
        {/* Stage Mode Switcher: 地编场景 vs 单品检视 */}
        <div className="inline-flex items-center rounded-ol-round bg-ol-bg-base/70 p-0.5 border border-ol-border-l1 shrink-0">
          <button
            type="button"
            onClick={() => onSetStageMode('level-craft')}
            disabled={!layout}
            className={cn(
              'px-2 h-6 rounded-ol-round text-ol-body-sm font-medium transition-colors cursor-pointer',
              stageMode === 'level-craft'
                ? 'bg-ol-bg-ai-subtle text-ol-text-ai'
                : 'text-ol-text-secondary hover:text-ol-text-default disabled:opacity-40',
            )}
          >
            地编
          </button>
          <button
            type="button"
            onClick={() => onSetStageMode('single')}
            className={cn(
              'px-2 h-6 rounded-ol-round text-ol-body-sm font-medium transition-colors cursor-pointer',
              stageMode === 'single'
                ? 'bg-ol-bg-ai-subtle text-ol-text-ai'
                : 'text-ol-text-secondary hover:text-ol-text-default',
            )}
          >
            单品
          </button>
        </div>

        <ToolbarDivider />

        {stageMode === 'level-craft' ? (
          <>
            {/* Camera Shots */}
            <div className="flex items-center gap-0.5 shrink-0">
              {SHOTS.map((s) => (
                <Button key={s.key} size="xs" variant="ghost" className="px-1.5" onClick={() => onSelectShot(s.key)}>
                  {s.label}
                </Button>
              ))}
            </div>

            <ToolbarDivider />

            {/* Mood Lighting */}
            <div className="flex items-center gap-0.5 shrink-0">
              <SunIcon size={12} className="text-ol-text-tertiary" />
              <select
                value={levelMood}
                onChange={(e) => onSelectMood(e.target.value as LevelMoodKey)}
                aria-label="时段光照"
                className="h-6 px-1.5 rounded-ol-6 bg-ol-bg-base/80 border border-ol-border-l1 text-ol-body-sm text-ol-text-default cursor-pointer focus:outline-none"
              >
                {MOODS.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <ToolbarDivider />

            {/* Level-Craft Tools */}
            <Button
              size="xs"
              variant={popover === 'scatter' ? 'ai' : 'ghost'}
              className="px-1.5 shrink-0"
              leadIcon={<SparklesIcon size={12} />}
              onClick={() => togglePopover('scatter')}
            >
              撒点
            </Button>
            <Button
              size="xs"
              variant={popover === 'add' ? 'subtle' : 'ghost'}
              className="px-1.5 shrink-0"
              leadIcon={<PlusIcon size={12} />}
              onClick={() => togglePopover('add')}
            >
              加物件
            </Button>
            <Button
              size="xs"
              variant={popover === 'biomes' ? 'subtle' : 'ghost'}
              className="px-1.5 shrink-0"
              leadIcon={<SlidersIcon size={12} />}
              onClick={() => togglePopover('biomes')}
            >
              群系
            </Button>
            <Button
              size="xs"
              variant={levelTerrainSnap ? 'subtle' : 'ghost'}
              className="px-1.5 shrink-0"
              leadIcon={<MagnetIcon size={12} />}
              onClick={onToggleTerrainSnap}
              title="拖拽物件时自动贴合海岛真实高度场"
            >
              贴地
            </Button>
            <Button
              size="xs"
              variant={popover === 'render' || levelUseRealViewport ? 'ai' : 'ghost'}
              className="px-1.5 shrink-0"
              leadIcon={<EyeIcon size={12} />}
              onClick={() => togglePopover('render')}
              title="实机 Style-B 渲染管线、诊断视图与星球群系切换"
            >
              {levelUseRealViewport ? (levelViewMode === 'biome' ? '星球实景' : '实机') : 'PBR'}
            </Button>

            <ToolbarDivider />

            <Button
              size="xs"
              variant="ghost"
              className="px-1 shrink-0"
              leadIcon={<RefreshIcon size={11} />}
              onClick={onReloadFromRepo}
              title="从代码仓重新加载岛屿布局"
            />
            <Button
              size="xs"
              variant={levelDirty ? 'highlight' : 'outline'}
              className="px-2 shrink-0"
              disabled={saving}
              leadIcon={saving ? <Spinner size="xs" /> : <LayersIcon size={12} />}
              onClick={onSaveToRepo}
            >
              {levelDirty ? '保存到游戏仓 *' : `已同步 (${layout?.placements.length ?? 0})`}
            </Button>
          </>
        ) : (
          <>
            <span className="text-ol-body-xs font-medium text-ol-text-default max-w-[180px] truncate">
              {stagedAsset?.name ?? '未选择 3D 资产'}
            </span>
            {stageGlbCount > 1 && (
              <div className="flex items-center gap-0.5">
                <Button size="xs" variant="ghost" onClick={() => onCycleStagedGlb(-1)}>
                  上一个
                </Button>
                <Button size="xs" variant="ghost" onClick={() => onCycleStagedGlb(1)}>
                  下一个
                </Button>
              </div>
            )}
            <ToolbarDivider />
            <Button
              size="xs"
              variant={stageShowHumanScale ? 'subtle' : 'ghost'}
              onClick={onToggleHumanScale}
            >
              1.75m 比例尺
            </Button>
            <div className="flex items-center gap-0.5">
              {(
                [
                  ['celestial-ink', '墨线'],
                  ['obsidian', 'PBR'],
                  ['greybox', '白模'],
                ] as const
              ).map(([s, label]) => (
                <Button
                  key={s}
                  size="xs"
                  variant={style === s ? 'subtle' : 'ghost'}
                  onClick={() => onSetStyle(s)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </>
        )}
      </FloatingToolbar>
    </div>
  );
});
