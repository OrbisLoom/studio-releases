import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  BiomeCraftRule,
  BiomeRulesDoc,
  LevelLayoutDoc,
  LevelPlacementItem,
} from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

export type LevelScatterPresetId = 'coastal_palms' | 'lush_forest' | 'meadow_shrubs' | 'camp_clutter';

export interface LevelScatterInput {
  preset: LevelScatterPresetId;
  count?: number;
  seed?: number;
  centerX?: number;
  centerZ?: number;
  radius?: number;
  minSpacing?: number;
  save?: boolean;
}

export interface LevelPaletteAsset {
  id: string;
  name: string;
  category: string;
  file: string;
  externalPath: string;
}

function islandSmoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Exact 1:1 analytical mirror of `islandHeightAt(x, z)` in `game-engine/src/presentation/coastal-island-showcase.ts`
 * so Studio 3D Level-Craft and server-side ecological scatter snap to the curved island terrain with 0mm error!
 */
export function islandHeightAt(x: number, z: number): number {
  const ox = x;
  const oz = z + 10.0;
  const ang = Math.atan2(oz, ox);
  const baseRad =
    42.5 +
    4.2 * Math.sin(2.0 * ang + 0.35) +
    2.8 * Math.cos(3.0 * ang - 0.65) +
    1.6 * Math.sin(5.0 * ang + 0.9);
  const r = Math.hypot(ox * 0.94, oz * 1.06);

  const bayD = Math.hypot((x - 3.5) * 0.72, (z - 22.5) * 1.05);
  const bayCarve = 1.0 - islandSmoothstep(6.5, 19.5, bayD);
  const landMask = 1.0 - islandSmoothstep(baseRad - 9.0, baseRad + 3.5, r + bayCarve * 18.5);
  const beachH = -2.4 + 2.82 * islandSmoothstep(0.02, 0.44, landMask);

  const bayTerraceCut = 1.0 - islandSmoothstep(9.5, 16.5, Math.hypot((x - 3.5) * 0.76, (z - 20.5) * 1.05));
  const t1Mask = (1.0 - islandSmoothstep(baseRad - 13.5, baseRad - 6.5, r)) * (1.0 - bayTerraceCut);
  const ramp1 = 1.0 - islandSmoothstep(2.6, 5.8, Math.hypot((x - 3.5) * 0.85, (z - 11.2) * 0.95));
  const t1Eff = Math.max(t1Mask, ramp1 * 0.56);

  const bluffD = Math.hypot((x + 3.0) * 0.7, (z + 15.5) * 1.02);
  const bluffAng = Math.atan2(z + 15.5, x + 3.0);
  const bluffRad = 16.5 + 2.2 * Math.sin(2.0 * bluffAng + 0.5) + 1.3 * Math.cos(3.0 * bluffAng - 0.4);
  const t2Mask = (1.0 - islandSmoothstep(bluffRad - 3.6, bluffRad + 1.2, bluffD)) * islandSmoothstep(0.55, 0.85, landMask);
  const ramp2 = 1.0 - islandSmoothstep(2.2, 5.0, Math.hypot((x + 3.8) * 0.9, (z + 4.5) * 0.9));
  const t2Eff = Math.max(t2Mask, ramp2 * 0.48);

  const ridgeD = Math.hypot((x - 2.0) * 0.56, (z + 31.0) * 1.05);
  const ridgeAng = Math.atan2(z + 31.0, x - 2.0);
  const ridgeRad = 15.0 + 2.4 * Math.cos(2.0 * ridgeAng + 0.3) + 1.5 * Math.sin(3.0 * ridgeAng);
  const t3Mask = (1.0 - islandSmoothstep(ridgeRad - 6.5, ridgeRad + 2.5, ridgeD)) * islandSmoothstep(0.6, 0.9, landMask);

  const knollW = (1.0 - islandSmoothstep(4.0, 12.5, Math.hypot(x + 25.0, z - 6.0))) * 2.1 * islandSmoothstep(0.3, 0.7, landMask);
  const knollE = (1.0 - islandSmoothstep(4.0, 12.5, Math.hypot(x - 26.0, z - 5.5))) * 1.9 * islandSmoothstep(0.3, 0.7, landMask);

  let h = beachH;
  h = h + (1.85 - h) * islandSmoothstep(0.08, 0.92, t1Eff);
  h = h + (3.9 - h) * islandSmoothstep(0.08, 0.92, t2Eff);
  h = h + (7.6 - h) * islandSmoothstep(0.06, 0.94, t3Mask);
  h += knollW + knollE;

  const micro =
    (0.12 * Math.sin(x * 0.14 + 0.4) * Math.cos(z * 0.13 - 0.3) + 0.06 * Math.sin((x + z) * 0.24)) *
    islandSmoothstep(0.45, 0.92, landMask);
  return h + micro;
}

function makeRng(seed: number): () => number {
  let s = (seed >>> 0) || 1337;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SCATTER_PRESETS: Record<
  LevelScatterPresetId,
  {
    zone: string;
    minH: number;
    maxH: number;
    minSpacing: number;
    avoidBuilding: number;
    defaultCenter: [number, number];
    defaultRadius: number;
    assets: Array<{ id: string; weight: number; scale: [number, number]; yOff: number }>;
  }
> = {
  coastal_palms: {
    zone: 'scatter-coast',
    minH: 0.25,
    maxH: 2.3,
    minSpacing: 3.2,
    avoidBuilding: 3.6,
    defaultCenter: [2, 12],
    defaultRadius: 24,
    assets: [
      { id: 'abs_arch_palm', weight: 5, scale: [0.88, 1.15], yOff: -0.1 },
      { id: 'abs_cloud_shrub', weight: 3, scale: [0.85, 1.12], yOff: -0.05 },
      { id: 'drop_coconut', weight: 2, scale: [0.95, 1.15], yOff: 0 },
      { id: 'drop_coir_fiber', weight: 1, scale: [0.95, 1.1], yOff: 0 },
    ],
  },
  lush_forest: {
    zone: 'scatter-forest',
    minH: 2.1,
    maxH: 8.2,
    minSpacing: 3.8,
    avoidBuilding: 4.5,
    defaultCenter: [0, -16],
    defaultRadius: 28,
    assets: [
      { id: 'abs_tiered_pine', weight: 5, scale: [1.02, 1.32], yOff: -0.14 },
      { id: 'abs_cloud_oak', weight: 4, scale: [1.0, 1.26], yOff: -0.12 },
      { id: 'abs_swirl_cypress', weight: 3, scale: [0.95, 1.2], yOff: -0.08 },
      { id: 'drop_log_pine', weight: 1, scale: [0.9, 1.1], yOff: 0 },
    ],
  },
  meadow_shrubs: {
    zone: 'scatter-meadow',
    minH: 1.2,
    maxH: 5.2,
    minSpacing: 2.4,
    avoidBuilding: 2.8,
    defaultCenter: [0, 2],
    defaultRadius: 26,
    assets: [
      { id: 'abs_cloud_shrub', weight: 5, scale: [0.82, 1.14], yOff: -0.05 },
      { id: 'abs_graphic_shroom', weight: 3, scale: [0.7, 1.05], yOff: -0.08 },
      { id: 'drop_berry_basket', weight: 2, scale: [0.95, 1.08], yOff: 0 },
      { id: 'drop_herb_seed', weight: 2, scale: [0.95, 1.1], yOff: 0 },
      { id: 'drop_glow_shroom', weight: 1, scale: [0.9, 1.1], yOff: 0 },
    ],
  },
  camp_clutter: {
    zone: 'scatter-camp',
    minH: 1.3,
    maxH: 4.4,
    minSpacing: 2.2,
    avoidBuilding: 2.6,
    defaultCenter: [0, 2],
    defaultRadius: 18,
    assets: [
      { id: 'rainbarrel_v2', weight: 3, scale: [0.95, 1.06], yOff: -0.04 },
      { id: 'drop_log_oak', weight: 3, scale: [0.95, 1.1], yOff: 0 },
      { id: 'drop_timber_fine', weight: 3, scale: [0.95, 1.1], yOff: 0 },
      { id: 'drop_acorn_fruit', weight: 2, scale: [0.95, 1.1], yOff: 0 },
      { id: 'fence_v2', weight: 2, scale: [0.95, 1.05], yOff: -0.04 },
    ],
  },
};

const LAYOUT_REL_PATH = 'assets/level-craft/island-layout.json';
const BIOME_RULES_REL_PATH = 'assets/level-craft/biome-rules.json';
const ENV_MANIFEST_REL_PATH = 'assets/models3d/env-v2/manifest.json';

/**
 * R5 Two-Way Level-Craft Service:
 * Reads & writes `assets/level-craft/island-layout.json` and `assets/level-craft/biome-rules.json`
 * directly inside the attached game repository so edits in Studio's 3D 地编台 or via MCP
 * immediately take effect in `game-engine /play/`.
 */
export class LevelCraftService {
  constructor(private readonly storage: NodeFsStorage) {}

  private resolveRepoFile(relPath: string): string | null {
    const root = this.storage.getActiveRootPath();
    if (!root) return null;
    return path.join(path.resolve(root), relPath);
  }

  async listPaletteAssets(): Promise<LevelPaletteAsset[]> {
    const manifestPath = this.resolveRepoFile(ENV_MANIFEST_REL_PATH);
    if (!manifestPath || !fs.existsSync(manifestPath)) return [];
    try {
      const parsed = JSON.parse(await fsp.readFile(manifestPath, 'utf8')) as {
        assets?: Record<string, { id?: string; name?: string; category?: string; file?: string }>;
      };
      const out: LevelPaletteAsset[] = [];
      for (const [key, item] of Object.entries(parsed.assets ?? {})) {
        if (!item?.file) continue;
        const id = item.id || key;
        out.push({
          id,
          name: item.name || id,
          category: item.category || 'prop',
          file: item.file,
          externalPath: `assets/models3d/env-v2/${item.file}`,
        });
      }
      return out.sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
    } catch {
      return [];
    }
  }

  async getLayout(): Promise<{ layout: LevelLayoutDoc | null; palette: LevelPaletteAsset[] }> {
    const palette = await this.listPaletteAssets();
    const layoutPath = this.resolveRepoFile(LAYOUT_REL_PATH);
    if (!layoutPath || !fs.existsSync(layoutPath)) {
      return { layout: null, palette };
    }
    try {
      const parsed = JSON.parse(await fsp.readFile(layoutPath, 'utf8')) as LevelLayoutDoc;
      if (parsed && Array.isArray(parsed.placements)) {
        return { layout: parsed, palette };
      }
    } catch {
      // malformed
    }
    return { layout: null, palette };
  }

  async saveLayout(doc: LevelLayoutDoc): Promise<LevelLayoutDoc> {
    const layoutPath = this.resolveRepoFile(LAYOUT_REL_PATH);
    if (!layoutPath) throw new Error('No active repository');
    await fsp.mkdir(path.dirname(layoutPath), { recursive: true });
    const cleaned: LevelLayoutDoc = {
      schema: 'orbis-level-layout/v1',
      id: doc.id || 'coastal-island-showcase',
      name: doc.name || '余烬孤港 · 海岸聚落岛屿',
      updatedAt: new Date().toISOString(),
      assetManifest: doc.assetManifest || ENV_MANIFEST_REL_PATH,
      mood: doc.mood || 'morning',
      placements: doc.placements.map((p, idx) => ({
        uid: p.uid || `plc_${String(idx + 1).padStart(3, '0')}`,
        id: String(p.id),
        x: Math.round(Number(p.x) * 100) / 100,
        z: Math.round(Number(p.z) * 100) / 100,
        ...(typeof p.fixedY === 'number' && Number.isFinite(p.fixedY) ? { fixedY: Math.round(p.fixedY * 100) / 100 } : {}),
        ...(typeof p.yOff === 'number' && Number.isFinite(p.yOff) ? { yOff: Math.round(p.yOff * 100) / 100 } : {}),
        ...(typeof p.rotY === 'number' && Number.isFinite(p.rotY) ? { rotY: Math.round(p.rotY * 1000) / 1000 } : {}),
        ...(typeof p.scale === 'number' && Number.isFinite(p.scale) && p.scale !== 1 ? { scale: Math.round(p.scale * 100) / 100 } : {}),
        ...(p.zone ? { zone: p.zone } : {}),
        ...(p.locked ? { locked: true } : {}),
      })),
    };
    await fsp.writeFile(layoutPath, `${JSON.stringify(cleaned, null, 2)}\n`, 'utf8');
    return cleaned;
  }

  async scatterBiome(input: LevelScatterInput): Promise<{ added: LevelPlacementItem[]; layout: LevelLayoutDoc }> {
    const { layout, palette } = await this.getLayout();
    if (!layout) {
      throw new Error(`Level layout not found at ${LAYOUT_REL_PATH}`);
    }
    const preset = SCATTER_PRESETS[input.preset];
    if (!preset) {
      throw new Error(`Unknown scatter preset: ${String(input.preset)}`);
    }
    const paletteSet = new Set(palette.map((p) => p.id));
    const candidates = preset.assets.filter((a) => paletteSet.size === 0 || paletteSet.has(a.id));
    if (candidates.length === 0) {
      throw new Error(`No matching env-v2 assets found for preset ${input.preset}`);
    }

    const totalWeight = candidates.reduce((acc, a) => acc + a.weight, 0);
    const rng = makeRng(input.seed ?? Date.now());
    const pickAsset = () => {
      let r = rng() * totalWeight;
      for (const c of candidates) {
        r -= c.weight;
        if (r <= 0) return c;
      }
      return candidates[candidates.length - 1];
    };

    const count = Math.max(1, Math.min(40, Math.round(input.count ?? 10)));
    const cx = input.centerX ?? preset.defaultCenter[0];
    const cz = input.centerZ ?? preset.defaultCenter[1];
    const radius = Math.max(4, Math.min(42, input.radius ?? preset.defaultRadius));
    const minSpacing = Math.max(1.2, input.minSpacing ?? preset.minSpacing);

    const existing = layout.placements.filter((p) => p.id !== 'island_cove_base');
    const added: LevelPlacementItem[] = [];
    const maxAttempts = count * 28;

    for (let attempt = 0; attempt < maxAttempts && added.length < count; attempt++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * radius;
      const x = Math.round((cx + Math.cos(angle) * dist) * 100) / 100;
      const z = Math.round((cz + Math.sin(angle) * dist) * 100) / 100;

      const h = islandHeightAt(x, z);
      if (h < preset.minH || h > preset.maxH) continue;

      // Check slope to avoid steep cliffs
      const hx = islandHeightAt(x + 0.8, z);
      const hz = islandHeightAt(x, z + 0.8);
      const slope = Math.hypot(hx - h, hz - h) / 0.8;
      if (slope > 0.42) continue;

      // Avoid buildings & existing placements
      let collides = false;
      for (const ex of existing) {
        const minD = ex.id.includes('_v2') || ex.id.startsWith('arch_') ? preset.avoidBuilding : minSpacing * 0.85;
        if (Math.hypot(ex.x - x, ex.z - z) < minD) {
          collides = true;
          break;
        }
      }
      if (collides) continue;
      for (const ad of added) {
        if (Math.hypot(ad.x - x, ad.z - z) < minSpacing) {
          collides = true;
          break;
        }
      }
      if (collides) continue;

      const picked = pickAsset();
      const sc = picked.scale[0] + rng() * (picked.scale[1] - picked.scale[0]);
      added.push({
        uid: `sct_${crypto.randomBytes(3).toString('hex')}`,
        id: picked.id,
        x,
        z,
        yOff: picked.yOff,
        rotY: Math.round((rng() * Math.PI * 2 - Math.PI) * 1000) / 1000,
        scale: Math.round(sc * 100) / 100,
        zone: preset.zone,
      });
    }

    const nextLayout: LevelLayoutDoc = {
      ...layout,
      placements: [...layout.placements, ...added],
    };
    const saved = input.save !== false ? await this.saveLayout(nextLayout) : nextLayout;
    return { added, layout: saved };
  }

  async clearScattered(zonePrefix = 'scatter-'): Promise<LevelLayoutDoc> {
    const { layout } = await this.getLayout();
    if (!layout) throw new Error('No level layout found');
    const next: LevelLayoutDoc = {
      ...layout,
      placements: layout.placements.filter((p) => !(p.zone && p.zone.startsWith(zonePrefix))),
    };
    return this.saveLayout(next);
  }

  async getBiomeRules(): Promise<BiomeRulesDoc> {
    const p = this.resolveRepoFile(BIOME_RULES_REL_PATH);
    if (p && fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(await fsp.readFile(p, 'utf8')) as BiomeRulesDoc;
        if (parsed && parsed.biomes && typeof parsed.biomes === 'object') {
          return parsed;
        }
      } catch {
        // fallback below
      }
    }
    return {
      schema: 'orbis-biome-rules/v1',
      updatedAt: new Date().toISOString(),
      biomes: {},
    };
  }

  async updateBiomeRule(
    biome: string,
    patch: Partial<Omit<BiomeCraftRule, 'biome'>>,
  ): Promise<{ doc: BiomeRulesDoc; rule: BiomeCraftRule }> {
    const p = this.resolveRepoFile(BIOME_RULES_REL_PATH);
    if (!p) throw new Error('No active repository');
    const doc = await this.getBiomeRules();
    const prev: BiomeCraftRule = doc.biomes[biome] ?? {
      biome,
      label: biome,
      grassMul: 1,
      flowerMul: 1,
      treeDensityMul: 1,
      rockDensityMul: 1,
      reliefMul: 1,
      roadWearMul: 1,
      doodadMul: 1,
    };
    const clampMul = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(4, v)) * 100) / 100 : fallback;

    const nextRule: BiomeCraftRule = {
      biome,
      label: typeof patch.label === 'string' && patch.label.trim() ? patch.label.trim() : prev.label,
      grassMul: clampMul(patch.grassMul, prev.grassMul),
      flowerMul: clampMul(patch.flowerMul, prev.flowerMul),
      treeDensityMul: clampMul(patch.treeDensityMul, prev.treeDensityMul),
      rockDensityMul: clampMul(patch.rockDensityMul, prev.rockDensityMul),
      reliefMul: clampMul(patch.reliefMul, prev.reliefMul),
      roadWearMul: clampMul(patch.roadWearMul, prev.roadWearMul),
      doodadMul: clampMul(patch.doodadMul, prev.doodadMul),
    };
    const nextDoc: BiomeRulesDoc = {
      schema: 'orbis-biome-rules/v1',
      updatedAt: new Date().toISOString(),
      biomes: {
        ...doc.biomes,
        [biome]: nextRule,
      },
    };
    await fsp.mkdir(path.dirname(p), { recursive: true });
    await fsp.writeFile(p, `${JSON.stringify(nextDoc, null, 2)}\n`, 'utf8');
    return { doc: nextDoc, rule: nextRule };
  }
}
