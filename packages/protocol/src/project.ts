export type BlobRef = `blob:sha256:${string}`;

export type StudioWorkspaceTab =
  | 'canvas'
  | 'world'
  | 'loom'
  | 'assets'
  | 'workshop'
  | 'code'
  | 'play'
  | 'hub'
  | 'forge'
  | 'cast';

export type StudioSurfaceStyle = 'obsidian' | 'celestial-ink' | 'greybox';

export type PrimitiveKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane';

export interface Vec3Tuple {
  0: number;
  1: number;
  2: number;
  length: 3;
}

export type Vec3Array = [number, number, number];

export type SceneEntityKind =
  | 'primitive'
  | 'glb'
  | 'forge-blueprint'
  | 'cast-actor'
  | 'light'
  | 'group'
  | 'data';

export type TransformGizmoMode = 'translate' | 'rotate' | 'scale';

/**
 * Declarative Entity inside world/scene.json.
 * - Visual entities (`primitive`, `glb`, `forge-blueprint`, `cast-actor`, `light`, `group`) render in 3D.
 * - Data entities (`kind: 'data'`) allocate zero GPU meshes and carry pure gameplay/world state
 *   inside the open `components` dictionary.
 * - `components` is an open plugin container: unrecognized component keys MUST pass through untouched.
 */
export interface SceneEntityDef {
  id: string;
  name: string;
  kind: SceneEntityKind;
  parentId?: string;
  prototypeId?: string;
  primitive?: PrimitiveKind;
  /** Local CAS blob ref for `kind: 'glb'` 3D models */
  modelBlobRef?: BlobRef;
  /** Active skeletal animation clip name for `kind: 'glb'` models (e.g. 'idle', 'walk') */
  activeClip?: string;
  position: Vec3Array;
  rotation: Vec3Array;
  scale: Vec3Array;
  color: string;
  emissive?: string;
  metalness?: number;
  roughness?: number;
  textureBlob?: BlobRef;
  normalBlob?: BlobRef;
  normalScale?: number;
  assetId?: string;
  scriptTag?: string;
  locked?: boolean;
  visible?: boolean;
  /** Open ECS component container (passthrough for user/plugin components) */
  components?: Record<string, Record<string, unknown>>;
  meta?: Record<string, unknown>;
}

/**
 * Scene lighting, sky & fog settings (normalized against SCENE_ENVIRONMENT_DEFAULTS).
 */
export interface SceneEnvironmentDef {
  skyColor: string;
  fogEnabled: boolean;
  fogDensity: number;
  sunIntensity: number;
  sunAngle: number;
}

export const SCENE_ENVIRONMENT_DEFAULTS: SceneEnvironmentDef = {
  skyColor: '#070b14',
  fogEnabled: true,
  fogDensity: 0.024,
  sunIntensity: 1.75,
  sunAngle: 42,
};

export function normalizeSceneEnvironment(raw: unknown): SceneEnvironmentDef {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    skyColor: typeof src.skyColor === 'string' && src.skyColor.trim() ? src.skyColor.trim() : SCENE_ENVIRONMENT_DEFAULTS.skyColor,
    fogEnabled: typeof src.fogEnabled === 'boolean' ? src.fogEnabled : SCENE_ENVIRONMENT_DEFAULTS.fogEnabled,
    fogDensity:
      typeof src.fogDensity === 'number' && Number.isFinite(src.fogDensity) && src.fogDensity >= 0
        ? Math.min(src.fogDensity, 0.2)
        : SCENE_ENVIRONMENT_DEFAULTS.fogDensity,
    sunIntensity:
      typeof src.sunIntensity === 'number' && Number.isFinite(src.sunIntensity) && src.sunIntensity >= 0
        ? Math.min(src.sunIntensity, 6)
        : SCENE_ENVIRONMENT_DEFAULTS.sunIntensity,
    sunAngle:
      typeof src.sunAngle === 'number' && Number.isFinite(src.sunAngle)
        ? src.sunAngle
        : SCENE_ENVIRONMENT_DEFAULTS.sunAngle,
  };
}

/**
 * Phase 0 Pre-Loop World Generation Configuration (e.g. procedural planet / island / dungeon).
 */
export interface WorldGenConfig {
  enabled: boolean;
  seed: number;
  scriptPath: string;
  params: Record<string, number | string | boolean>;
}

export const WORLD_GEN_DEFAULTS: WorldGenConfig = {
  enabled: false,
  seed: 42081,
  scriptPath: '',
  params: {},
};

export function normalizeWorldGenConfig(raw: unknown): WorldGenConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawParams = src.params && typeof src.params === 'object' && !Array.isArray(src.params)
    ? (src.params as Record<string, unknown>)
    : {};
  const params: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(rawParams)) {
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
      params[k] = v;
    }
  }
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : WORLD_GEN_DEFAULTS.enabled,
    seed: typeof src.seed === 'number' && Number.isFinite(src.seed) ? Math.trunc(src.seed) : WORLD_GEN_DEFAULTS.seed,
    scriptPath: typeof src.scriptPath === 'string' ? src.scriptPath : WORLD_GEN_DEFAULTS.scriptPath,
    params,
  };
}

export interface SceneDoc {
  version: 1;
  name: string;
  style: StudioSurfaceStyle;
  ambientColor: string;
  fogColor: string;
  camera: {
    position: Vec3Array;
    target: Vec3Array;
    fov: number;
  };
  environment?: SceneEnvironmentDef;
  worldGen?: WorldGenConfig;
  entities: SceneEntityDef[];
}

export type AssetKind = 'image' | 'video' | 'glb' | 'forge-blueprint' | 'cast-actor' | 'audio' | 'script';

export type AssetSource = 'lovart' | 'media' | 'forge' | 'cast' | 'import' | 'workflow' | 'hub' | 'system';

/**
 * Canonical AssetEntry (single defaults table, zero version-compat shims).
 * Unknown fields inside registered AssetEntry objects are stripped on load/save.
 */
export interface AssetEntry {
  id: string;
  name: string;
  kind: AssetKind;
  mimeType: string;
  blobRef: BlobRef;
  sizeBytes: number;
  width: number;
  height: number;
  source: AssetSource;
  provider: string;
  model: string;
  prompt: string;
  tags: string[];
  /** Logical version-stack group (e.g. "hero_albedo" or "asset_xxx") */
  groupId: string;
  /** Optional variant slot inside group (e.g. "default", "night", "winter") */
  variantKey: string;
  version: number;
  isActiveVersion: boolean;
  /** Parent blobRef when forked or derived from another asset */
  derivedFrom: BlobRef | '';
  /** Reference blobs used to generate this asset */
  refBlobRefs: BlobRef[];
  /** Optional project-relative path for zero-copy external assets under `runtime.assetRoots` */
  externalPath: string;
  locked: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AssetHealthStatus = 'active' | 'staged' | 'orphan' | 'missing';

export interface AssetEntryWithUsage extends AssetEntry {
  usedBy: string[];
  healthStatus?: AssetHealthStatus;
  manifestSource?: string;
}

export interface AssetTrashRecord {
  id: string;
  originalRelPath: string;
  trashedRelPath: string;
  sizeBytes: number;
  trashedAt: string;
}

export interface AssetAuditSummary {
  total: number;
  active: number;
  staged: number;
  orphan: number;
  missing: number;
  unindexedFolders: Array<{ relPath: string; fileCount: number; totalBytes: number; reason: string }>;
  trashCount: number;
}

export interface DomainBalanceParam {
  key: string;
  table: string;
  label: string;
  value: number;
  defaultValue: number;
  sourceFile: string;
  overridden: boolean;
}

export interface DomainAtlasEntry {
  id: string;
  name: string;
  summary: string;
  dirPath: string;
  files: string[];
  systems: string[];
  commands: string[];
  balanceTables: DomainBalanceParam[];
  testFiles: string[];
  designDocs: string[];
  assetRefs: string[];
}

export interface DomainTestRunResult {
  domainId: string;
  ok: boolean;
  durationMs: number;
  passed: number;
  failed: number;
  output: string;
  ranAt: string;
}

export interface DevtoolsPulseEntry {
  channel: string;
  summary: string;
  timestamp: number;
}

export interface DevtoolsGameStatus {
  connected: boolean;
  appName: string | null;
  connectedAt: string | null;
  entityCount: number;
  systems: Array<{ name: string; phase: string; enabled: boolean }>;
  commands: Array<{ op: string; summary: string }>;
  tables: Record<string, Record<string, number | string | boolean>>;
  recentPulses: DevtoolsPulseEntry[];
}

export interface LevelPlacementItem {
  /** Stable unique placement key in the layout (e.g. `plc_001`) */
  uid: string;
  /** Asset ID from `assets/models3d/env-v2/manifest.json` (e.g. `campfire_v2`, `abs_arch_palm`) */
  id: string;
  x: number;
  z: number;
  yOff?: number;
  fixedY?: number;
  rotY?: number;
  scale?: number;
  zone?: string;
  locked?: boolean;
}

export interface LevelLayoutDoc {
  schema: 'orbis-level-layout/v1';
  id: string;
  name: string;
  updatedAt: string;
  assetManifest: string;
  mood: 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter';
  placements: LevelPlacementItem[];
}

export interface BiomeCraftRule {
  biome: string;
  label: string;
  /** 草地覆盖倍率 (default 1.0) */
  grassMul: number;
  /** 野花点缀倍率 (default 1.0) */
  flowerMul: number;
  /** 树木密度倍率 (default 1.0) */
  treeDensityMul: number;
  /** 露头/散石密度倍率 (default 1.0) */
  rockDensityMul: number;
  /** 地形起伏倍率 (default 1.0) */
  reliefMul: number;
  /** 建筑/道路踩实土路与墙脚贴花半径倍率 (default 1.0) */
  roadWearMul: number;
  /** 生态微景（倒木/苔石/漂流木）密度倍率 (default 1.0) */
  doodadMul: number;
}

export interface BiomeRulesDoc {
  schema: 'orbis-biome-rules/v1';
  updatedAt: string;
  biomes: Record<string, BiomeCraftRule>;
}

const VALID_ASSET_KINDS = new Set<AssetKind>([
  'image',
  'video',
  'glb',
  'forge-blueprint',
  'cast-actor',
  'audio',
  'script',
]);

const VALID_ASSET_SOURCES = new Set<AssetSource>([
  'lovart',
  'media',
  'forge',
  'cast',
  'import',
  'workflow',
  'hub',
  'system',
]);

export const ASSET_ENTRY_DEFAULTS: Omit<AssetEntry, 'id' | 'blobRef' | 'createdAt' | 'updatedAt'> = {
  name: 'Untitled Asset',
  kind: 'image',
  mimeType: 'application/octet-stream',
  sizeBytes: 0,
  width: 0,
  height: 0,
  source: 'import',
  provider: '',
  model: '',
  prompt: '',
  tags: [],
  groupId: '',
  variantKey: 'default',
  version: 1,
  isActiveVersion: true,
  derivedFrom: '',
  refBlobRefs: [],
  externalPath: '',
  locked: false,
};

function isBlobRef(value: unknown): value is BlobRef {
  return typeof value === 'string' && /^blob:sha256:[a-f0-9]{64}$/i.test(value);
}

/**
 * Normalizes any raw AssetEntry record against ASSET_ENTRY_DEFAULTS.
 * Strictly drops unknown keys (zero legacy compatibility shims).
 */
export function normalizeAssetEntry(raw: Partial<AssetEntry> & Record<string, unknown>): AssetEntry {
  const now = new Date().toISOString();
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `asset_${Date.now().toString(36)}`;
  const blobRef = isBlobRef(raw.blobRef)
    ? raw.blobRef
    : (`blob:sha256:${'0'.repeat(64)}` as BlobRef);
  const kind: AssetKind =
    typeof raw.kind === 'string' && VALID_ASSET_KINDS.has(raw.kind as AssetKind)
      ? (raw.kind as AssetKind)
      : ASSET_ENTRY_DEFAULTS.kind;
  const source: AssetSource =
    typeof raw.source === 'string' && VALID_ASSET_SOURCES.has(raw.source as AssetSource)
      ? (raw.source as AssetSource)
      : ASSET_ENTRY_DEFAULTS.source;

  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())))
    : [];

  const refBlobRefs = Array.isArray(raw.refBlobRefs)
    ? raw.refBlobRefs.filter(isBlobRef)
    : [];

  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;

  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : ASSET_ENTRY_DEFAULTS.name,
    kind,
    mimeType: typeof raw.mimeType === 'string' && raw.mimeType ? raw.mimeType : ASSET_ENTRY_DEFAULTS.mimeType,
    blobRef,
    sizeBytes: typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0 ? raw.sizeBytes : 0,
    width: typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width >= 0 ? raw.width : 0,
    height: typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height >= 0 ? raw.height : 0,
    source,
    provider: typeof raw.provider === 'string' ? raw.provider : ASSET_ENTRY_DEFAULTS.provider,
    model: typeof raw.model === 'string' ? raw.model : ASSET_ENTRY_DEFAULTS.model,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : ASSET_ENTRY_DEFAULTS.prompt,
    tags,
    groupId: typeof raw.groupId === 'string' && raw.groupId.trim() ? raw.groupId.trim() : id,
    variantKey: typeof raw.variantKey === 'string' && raw.variantKey.trim() ? raw.variantKey.trim() : ASSET_ENTRY_DEFAULTS.variantKey,
    version: typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 1 ? raw.version : 1,
    isActiveVersion: typeof raw.isActiveVersion === 'boolean' ? raw.isActiveVersion : true,
    derivedFrom: isBlobRef(raw.derivedFrom) ? raw.derivedFrom : '',
    refBlobRefs,
    externalPath:
      typeof raw.externalPath === 'string'
        ? raw.externalPath.replace(/\\/g, '/').replace(/^\/+/, '').trim()
        : ASSET_ENTRY_DEFAULTS.externalPath,
    locked: typeof raw.locked === 'boolean' ? raw.locked : false,
    createdAt,
    updatedAt,
  };
}

export interface AssetManifest {
  version: 1;
  updatedAt: string;
  assets: AssetEntry[];
}

export interface DrillSegment {
  kind: 'world' | 'entity' | 'component' | 'worldgen' | 'environment';
  id: string;
  label: string;
}

export type DrillPath = DrillSegment[];

export interface ProjectRuntimeConfig {
  kind: 'studio-slots' | 'vite-app';
  /** Shell command executed inside projectRoot to launch the dev runtime (supports `{port}` placeholder). */
  devCommand?: string;
  /** Optional shell command executed inside projectRoot to compile a standalone production bundle. */
  buildCommand?: string;
  /** Relative output directory produced by `buildCommand` (e.g. "sandbox/dist" or "dist"). */
  buildOutDir?: string;
  /** Relative URL path opened inside Play Mode (e.g. "/play/"). */
  entryPath?: string;
  /** Optional URL path loaded when using the project runtime as the unified Edit Mode 3D viewport (e.g. "/play/?studio-edit=1"). */
  editPath?: string;
  /** When true, Studio mounts this runtime directly as the primary 3D viewport in both Edit and Play modes (WYSIWYG). */
  unifiedViewport?: boolean;
  /** Optional preferred localhost port (automatically falls back to a free port if occupied). */
  port?: number;
  /** Optional relative asset roots for zero-copy discovery (e.g. ["assets/models3d/env-v2"]). */
  assetRoots?: string[];
  /** Optional substring/prefix exclusions when scanning `assetRoots` (e.g. ["_qa/", "review-"]). */
  assetExcludePatterns?: string[];
}

export interface RuntimeBuildResult {
  ok: boolean;
  building: boolean;
  projectId: string | null;
  outDir: string | null;
  durationMs: number;
  fileCount: number;
  totalBytes: number;
  previewUrl: string | null;
  builtAt: string | null;
  logs: string[];
  error?: string;
}

export interface SuggestedPlayableRepo {
  name: string;
  path: string;
}

export interface RuntimeServerStatus {
  kind: 'studio-slots' | 'vite-app';
  running: boolean;
  starting: boolean;
  url: string | null;
  entryUrl: string | null;
  port: number | null;
  projectId: string | null;
  logs: string[];
  error?: string;
  suggestedRepos?: SuggestedPlayableRepo[];
}

export type WorkspaceMode = 'studio-project' | 'companion-repo';

export interface CompanionWorkspaceConfig {
  format: 'orbis-workspace/v1';
  id: string;
  name: string;
  mode: 'companion-repo';
  rev: number;
  createdAt: string;
  updatedAt: string;
  assetRoots: string[];
  assetExcludePatterns?: string[];
  assetManifestGlobs: string[];
  codeScanRoots: string[];
  domainRoot?: string;
  dataTablesGlobs?: string[];
  designDocsRoot?: string;
  processRoot?: string;
  runtime?: ProjectRuntimeConfig;
}

/**
 * Open Sectioned Project Document (aligned with Vertecs SaveRegistry & ActorDocument).
 * Unrecognized sections MUST pass through untouched on load/save.
 */
export interface OrbisProjectDoc {
  format: 'orbis-project/v1';
  id: string;
  name: string;
  workspaceMode?: WorkspaceMode;
  rev: number;
  createdAt: string;
  updatedAt: string;
  entryScript: string;
  entryScene: string;
  lockedPaths: string[];
  runtime?: ProjectRuntimeConfig;
  sections: Record<string, unknown>;
  sectionVersions: Record<string, number>;
}

export interface ProjectSummary {
  id: string;
  name: string;
  rootPath: string;
  workspaceMode?: WorkspaceMode;
  rev: number;
  updatedAt: string;
  storageKind: StorageDriverKind;
}

export type StorageDriverKind = 'node-fs' | 'opfs' | 'cloud-sync';
