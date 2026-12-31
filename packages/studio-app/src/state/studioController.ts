import {
  compileAgentsPanoramaMarkdown,
  createStarterGameplayLoopSpec,
  derivePluginSlotFromPath,
  formatMentionClipboardToken,
  GameplayLoopSimulator,
  normalizeAgentMentionEnvelope,
  normalizeCanvasNode,
  normalizeCanvasSnapshot,
  normalizeGameplayLoopSpec,
  parseCharterMarkdown,
  parseDeliverableMarkdown,
  parseMilestoneMarkdown,
  parseScratchMarkdown,
  type AgentSetupSnippet,
  type AssetAuditSummary,
  type AssetEntryWithUsage,
  type AssetTrashRecord,
  type BiomeCraftRule,
  type BiomeRulesDoc,
  type BlobRef,
  type CanvasEdgeKind,
  type CanvasNodeKind,
  type CanvasWorkspaceSummary,
  type CollabActor,
  type CollabStatusSnapshot,
  type CreateDeliverableRequest,
  type CreateMentionRequest,
  type CreateMilestoneRequest,
  type CreateScratchRequest,
  type CreativeBoardCardLayout,
  type CreativeWorkspaceInfo,
  type CustomEditorPipeline,
  type DaemonInfo,
  type DeliverableDoc,
  type DerivedWorldContext,
  type DevtoolsGameStatus,
  type DomainAtlasEntry,
  type DomainTestRunResult,
  type DrillPath,
  type EditorCapability,
  type GameplayGoldenTrace,
  type GameplayGoldenTraceStep,
  type GameplayLoopSpec,
  type GameplayProcessCard,
  type HubItem,
  type HubItemKind,
  type LevelLayoutDoc,
  type LevelPlacementItem,
  type LivePulseEvent,
  type MediaJobRecord,
  type MediaModelInfo,
  type MediaProviderStatus,
  type OrbisCanvasEdge,
  type OrbisCanvasNode,
  type OrbisCanvasSnapshot,
  type OrbisMentionEnvelope,
  type PipelineRunRecord,
  type PrimitiveKind,
  type ProcessTunableParam,
  type ProjectRuntimeConfig,
  type ProjectSummary,
  type PromoteScratchRequest,
  type RepoLensHealth,
  type RepoLensItem,
  type RepoLensReport,
  type RuntimeBuildResult,
  type RuntimeIntrospectionReport,
  type RuntimeServerStatus,
  type SceneDoc,
  type SceneEntityDef,
  type StageLookPreset,
  type StudioBridgeRpcRequest,
  type StudioBridgeRpcResponse,
  type StudioSurfaceStyle,
  type TransformGizmoMode,
  type UpdateCharterRequest,
  type UpdateDeliverableRequest,
  type VersionHistoryResponse,
  type WorkbenchCanvasOp,
  type WorkshopManifest,
  type WorkspaceMode,
} from '@orbisloom/studio-protocol';
import { toast } from '@orbisloom/ui';
import { useSyncExternalStore } from 'react';

import { DaemonClient, resolveDaemonClient } from '../host/daemonClient';
import { StudioKernel, type PlayHudState } from '../kernel/studioKernel';

export interface UserViewportDelta {
  summary: string;
  entityId?: string;
  at: string;
}

export interface AgentLogEntry {
  tool: string;
  summary: string;
  ok: boolean;
  timestamp: string;
}

export interface PendingOpInfo {
  key: string;
  label: string;
  startedAt: number;
}

const DEFAULT_MEDIA_PROVIDER: MediaProviderStatus = {
  id: 'lovart',
  displayName: 'Lovart Official MCP',
  connected: false,
  authMode: 'none',
  isDefault: true,
  capabilities: { image: true, video: true, audio: false, oauth: true, aksk: true },
};

export interface GameplayLoopStepState {
  tick: number;
  pools: Record<string, number | string>;
  availableActionIds: string[];
  lastStep: GameplayGoldenTraceStep | null;
}

const FALLBACK_CANVAS_SNAPSHOT: OrbisCanvasSnapshot = normalizeCanvasSnapshot({
  schema: 'open-game.canvas/v1',
  workspaceRef: { uri: 'ogp://local/v1/default/object/main-canvas' },
  revision: 0,
  nodes: [],
  edges: [],
  extensions: {},
});

export interface StudioSnapshot {
  version: number;
  connected: boolean;
  daemonInfo: DaemonInfo | null;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  workspaceMode: WorkspaceMode;
  assets: AssetEntryWithUsage[];
  assetAudit: AssetAuditSummary | null;
  assetTrash: AssetTrashRecord[];
  stagedAsset: AssetEntryWithUsage | null;
  stageShowHumanScale: boolean;
  stageMode: 'single' | 'level-craft';
  levelLayout: LevelLayoutDoc | null;
  levelPalette: Array<{ id: string; name: string; category: string; file: string; externalPath: string }>;
  biomeRules: BiomeRulesDoc | null;
  levelMood: 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter';
  levelTerrainSnap: boolean;
  levelDirty: boolean;
  levelUseRealViewport: boolean;
  levelViewMode: 'island' | 'biome';
  levelBiomePreview: string;
  levelDebugView: 'final' | 'no-ink' | 'albedo' | 'lighting' | 'wireframe';
  levelPostAo: boolean;
  levelPostBloom: boolean;
  levelSeed: number;
  levelViewportReady: boolean;
  scene: SceneDoc;
  selectedEntity: SceneEntityDef | null;
  lockedPaths: string[];
  drillPath: DrillPath;
  drilledEntityId: string | null;
  selectedAnimationClips: string[];
  gizmoMode: TransformGizmoMode;
  gizmoSnap: boolean;
  playing: boolean;
  inPlayMode: boolean;
  style: StudioSurfaceStyle;
  versionHistory: VersionHistoryResponse | null;
  hubItems: HubItem[];
  customEditors: CustomEditorPipeline[];
  editorCapabilities: EditorCapability[];
  editorRuns: PipelineRunRecord[];
  processes: GameplayProcessCard[];
  domains: DomainAtlasEntry[];
  domainTestResults: Record<string, DomainTestRunResult>;
  devtoolsStatus: DevtoolsGameStatus | null;
  runtimeIntrospection: RuntimeIntrospectionReport | null;
  livePulses: LivePulseEvent[];
  mediaProvider: MediaProviderStatus;
  mediaModels: MediaModelInfo[];
  mediaJobs: MediaJobRecord[];
  agentSnippets: AgentSetupSnippet[];
  agentLogs: AgentLogEntry[];
  worldContext: DerivedWorldContext | null;
  entryScriptPath: string;
  scriptPath: string;
  scriptFiles: string[];
  scriptCode: string;
  compileMessage: string;
  playHud: PlayHudState | null;
  projectRuntime: ProjectRuntimeConfig | null;
  runtimeStatus: RuntimeServerStatus | null;
  runtimeBuild: RuntimeBuildResult | null;
  statusMessage: string;
  // W1–W5: External Agent MCP + Five-Domain @Mentions + Independent Process Canvas + Stage + Gameplay Loop
  activeCanvasSlug: string;
  canvasWorkspaces: CanvasWorkspaceSummary[];
  canvasSnapshot: OrbisCanvasSnapshot;
  workshops: WorkshopManifest[];
  mentions: OrbisMentionEnvelope[];
  repoLens: RepoLensReport | null;
  repoLensFilter: 'all' | RepoLensHealth;
  activeStageNodeId: string | null;
  activeStageDeliverableId: string | null;
  creativeWorkspace: CreativeWorkspaceInfo | null;
  creativeAgentsMarkdown: string;
  selectedCreativeId: string | null;
  activeLoopSandboxNodeId: string | null;
  loopStepStates: Record<string, GameplayLoopStepState>;
  loopTraces: Record<string, GameplayGoldenTrace>;
  stageLook: StageLookPreset;
  inspectArmed: boolean;
  playBackgroundRunning: boolean;
  gameAutoHmr: boolean;
  gamePendingUpdates: number;
  gamePendingFiles: string[];
  pendingUserDeltas: UserViewportDelta[];
  // Multi-Agent / Multi-User Collaboration state
  collabStatus: CollabStatusSnapshot | null;
  localActor: CollabActor | null;
  isPrimaryViewport: boolean;
  collabSeq: number;
  /** Centralized in-flight async operations for instant loading indicators & double-click prevention */
  pendingOps: Record<string, PendingOpInfo>;
}

const FALLBACK_SCENE: SceneDoc = {
  version: 1,
  name: 'OrbisLoom Web Preview',
  style: 'obsidian',
  ambientColor: '#1e293b',
  fogColor: '#070b14',
  camera: { position: [6.4, 4.6, 7.2], target: [0, 1.0, 0], fov: 46 },
  entities: [
    {
      id: 'ground_disc',
      name: 'Celestial Stage',
      kind: 'primitive',
      primitive: 'cylinder',
      position: [0, -0.15, 0],
      rotation: [0, 0, 0],
      scale: [5.4, 0.3, 5.4],
      color: '#172033',
      locked: true,
      visible: true,
    },
    {
      id: 'loom_core',
      name: 'Loom Spire',
      kind: 'primitive',
      primitive: 'torus',
      position: [0, 1.45, 0],
      rotation: [0.35, 0.2, 0],
      scale: [1.1, 1.1, 1.1],
      color: '#38bdf8',
      visible: true,
    },
    {
      id: 'orbiter_alpha',
      name: 'Orbiter Alpha',
      kind: 'primitive',
      primitive: 'sphere',
      position: [2.6, 1.25, 0],
      rotation: [0, 0, 0],
      scale: [0.42, 0.42, 0.42],
      color: '#2dd4bf',
      scriptTag: 'orbit',
      visible: true,
    },
  ],
};

function pickPrimaryProvider(providers: MediaProviderStatus[]): MediaProviderStatus {
  return providers.find((p) => p.isDefault) ?? providers[0] ?? DEFAULT_MEDIA_PROVIDER;
}

/**
 * Produces a fresh, referentially-immutable SceneDoc snapshot so `React.memo`
 * consumers (`LeftSidebar`, `InspectorTab`, `GameplayWorkspace`) always re-render
 * immediately whenever `StudioWorldState` mutates entities, environment, or worldGen.
 */
function cloneSceneSnapshot(doc: SceneDoc): SceneDoc {
  return {
    ...doc,
    camera: doc.camera
      ? {
          ...doc.camera,
          position: [...doc.camera.position] as [number, number, number],
          target: [...doc.camera.target] as [number, number, number],
        }
      : doc.camera,
    environment: doc.environment ? { ...doc.environment } : undefined,
    worldGen: doc.worldGen
      ? {
          ...doc.worldGen,
          params: { ...(doc.worldGen.params ?? {}) },
        }
      : undefined,
    entities: doc.entities.map((ent) => ({
      ...ent,
      position: [...ent.position] as [number, number, number],
      rotation: [...ent.rotation] as [number, number, number],
      scale: [...ent.scale] as [number, number, number],
      components: ent.components
        ? Object.fromEntries(
            Object.entries(ent.components).map(([ck, cv]) => [
              ck,
              cv && typeof cv === 'object' ? { ...(cv as Record<string, unknown>) } : cv,
            ]),
          )
        : undefined,
    })),
  };
}

/**
 * Imperative controller bridging Vertecs StudioKernel + Local DaemonClient
 * into React via `useSyncExternalStore` without coupling React to the 60fps loop.
 */
export function islandSmoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
}

/** Exact analytical mirror of `islandHeightAt(x, z)` in `game-engine/src/presentation/coastal-island-showcase.ts`. */
function islandHeightAt(x: number, z: number): number {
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

const LEVEL_CAMERA_SHOTS: Record<
  'hero' | 'harbor' | 'plaza' | 'bluff' | 'aerial',
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  hero: { pos: [20.5, 13.5, 42.0], target: [-0.5, 3.2, -1.5] },
  harbor: { pos: [14.2, 5.2, 24.5], target: [3.2, 1.4, 12.6] },
  plaza: { pos: [9.5, 5.8, 16.5], target: [-0.5, 2.5, 3.8] },
  bluff: { pos: [5.8, 10.2, 6.2], target: [-5.8, 4.8, -11.2] },
  aerial: { pos: [44.0, 36.0, 54.0], target: [0.0, 2.8, -8.0] },
};

const LEVEL_MOOD_PRESETS: Record<
  'morning' | 'afternoon' | 'dusk' | 'night' | 'winter',
  { skyColor: string; fogColor: string; ambientColor: string; oceanColor: string; sunIntensity: number; sunAngle: number }
> = {
  morning: { skyColor: '#8ec6dc', fogColor: '#a6d3e3', ambientColor: '#7eb2c6', oceanColor: '#227996', sunIntensity: 2.55, sunAngle: 38 },
  afternoon: { skyColor: '#7cb8d8', fogColor: '#98c8e0', ambientColor: '#7ca4be', oceanColor: '#1f6f92', sunIntensity: 2.7, sunAngle: 52 },
  dusk: { skyColor: '#d08972', fogColor: '#bf8578', ambientColor: '#976e6a', oceanColor: '#265374', sunIntensity: 2.25, sunAngle: 18 },
  night: { skyColor: '#142238', fogColor: '#172740', ambientColor: '#2d466b', oceanColor: '#112a44', sunIntensity: 0.95, sunAngle: 24 },
  winter: { skyColor: '#b4cde0', fogColor: '#c8dbe8', ambientColor: '#94aec2', oceanColor: '#2f6582', sunIntensity: 2.3, sunAngle: 28 },
};

class StudioController {
  private daemon: DaemonClient | null = null;
  private kernel: StudioKernel | null = null;
  private listeners = new Set<() => void>();
  private persistTimer: number | null = null;
  private sceneReloadTimer: number | null = null;
  private entryScenePath = 'world/scene.json';
  private lastWrittenSceneJson = '';
  private lastSceneWriteAt = 0;
  private bootSeq = 0;
  private applyingRemoteCommand = false;
  private syncingFromUnifiedViewport = false;
  private recentBroadcastTxIds = new Set<string>();
  private viteRuntimeIframe: HTMLIFrameElement | null = null;
  private levelCraftIframe: HTMLIFrameElement | null = null;
  private levelCraftMessageBound = false;
  private biomeReloadTimer: number | null = null;
  private viteRuntimeRpcPending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: number }
  >();
  private viteMessageListenerBound = false;

  private snapshot: StudioSnapshot = {
    version: 0,
    connected: false,
    daemonInfo: null,
    projects: [],
    activeProjectId: null,
    workspaceMode: 'studio-project',
    assets: [],
    assetAudit: null,
    assetTrash: [],
    stagedAsset: null,
    stageShowHumanScale: true,
    stageMode: 'single',
    levelLayout: null,
    levelPalette: [],
    biomeRules: null,
    levelMood: 'morning',
    levelTerrainSnap: true,
    levelDirty: false,
    levelUseRealViewport: true,
    levelViewMode: 'island',
    levelBiomePreview: 'coast',
    levelDebugView: 'final',
    levelPostAo: true,
    levelPostBloom: true,
    levelSeed: 0,
    levelViewportReady: false,
    scene: FALLBACK_SCENE,
    selectedEntity: null,
    lockedPaths: ['entities.ground_disc'],
    drillPath: [{ kind: 'world', id: 'world', label: 'World' }],
    drilledEntityId: null,
    selectedAnimationClips: [],
    gizmoMode: 'translate',
    gizmoSnap: false,
    playing: false,
    inPlayMode: false,
    style: 'obsidian',
    versionHistory: null,
    hubItems: [],
    customEditors: [],
    editorCapabilities: [],
    editorRuns: [],
    processes: [],
    domains: [],
    domainTestResults: {},
    devtoolsStatus: null,
    runtimeIntrospection: null,
    livePulses: [],
    mediaProvider: DEFAULT_MEDIA_PROVIDER,
    mediaModels: [],
    mediaJobs: [],
    agentSnippets: [],
    agentLogs: [],
    worldContext: null,
    entryScriptPath: 'scripts/plugins/gameplay.starter.ts',
    scriptPath: 'scripts/plugins/gameplay.starter.ts',
    scriptFiles: ['scripts/plugins/gameplay.starter.ts'],
    scriptCode: '',
    compileMessage: 'Ready',
    playHud: null,
    projectRuntime: null,
    runtimeStatus: null,
    runtimeBuild: null,
    statusMessage: 'Initializing OrbisLoom Studio...',
    activeCanvasSlug: 'default',
    canvasWorkspaces: [],
    canvasSnapshot: FALLBACK_CANVAS_SNAPSHOT,
    workshops: [],
    mentions: [],
    repoLens: null,
    repoLensFilter: 'all',
    activeStageNodeId: null,
    activeStageDeliverableId: null,
    creativeWorkspace: null,
    creativeAgentsMarkdown: '',
    selectedCreativeId: null,
    activeLoopSandboxNodeId: null,
    loopStepStates: {},
    loopTraces: {},
    stageLook: 'ink',
    inspectArmed: false,
    playBackgroundRunning: false,
    gameAutoHmr: (() => {
      try {
        return typeof window !== 'undefined' && window.localStorage.getItem('orbis.studio.gameAutoHmr') === '1';
      } catch {
        return false;
      }
    })(),
    gamePendingUpdates: 0,
    gamePendingFiles: [],
    pendingUserDeltas: [],
    collabStatus: null,
    localActor: null,
    isPrimaryViewport: true,
    collabSeq: 0,
    pendingOps: {},
  };

  private async trackOp<T>(key: string, label: string, fn: () => Promise<T>): Promise<T | undefined> {
    if (this.snapshot.pendingOps[key]) return undefined;
    const nextStart = {
      ...this.snapshot.pendingOps,
      [key]: { key, label, startedAt: Date.now() },
    };
    this.emit({ pendingOps: nextStart });
    try {
      return await fn();
    } finally {
      const rest = { ...this.snapshot.pendingOps };
      delete rest[key];
      this.emit({ pendingOps: rest });
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): StudioSnapshot => this.snapshot;

  /**
   * Lightweight snapshot update for UI-only state changes.
   * Avoids deep-cloning `SceneDoc` or running `introspectRuntime()` when 3D scene hasn't changed.
   */
  private emitPatchOnly(patch: Partial<StudioSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      version: this.snapshot.version + 1,
    };
    this.listeners.forEach((fn) => fn());
    if (typeof window !== 'undefined') {
      const w = window as unknown as Record<string, unknown>;
      w.__ORBIS_PLAY_ACTIVE__ = Boolean(this.snapshot.inPlayMode || this.snapshot.playBackgroundRunning);
      w.__ORBIS_AUTO_HMR__ = this.snapshot.gameAutoHmr;
    }
  }

  private emit(patch: Partial<StudioSnapshot> = {}): void {
    const k = this.kernel;
    const nextScene = k ? cloneSceneSnapshot(k.getScene()) : (patch.scene ?? this.snapshot.scene);
    const selectedId = k ? (k.getSelectedEntity()?.id ?? null) : null;
    const nextSelected = k
      ? (selectedId ? (nextScene.entities.find((e) => e.id === selectedId) ?? null) : null)
      : (patch.selectedEntity ?? this.snapshot.selectedEntity);

    this.snapshot = {
      ...this.snapshot,
      ...patch,
      scene: nextScene,
      selectedEntity: nextSelected,
      selectedAnimationClips: k && selectedId ? k.getEntityAnimationClips(selectedId) : [],
      lockedPaths: k ? k.getLockedPaths() : (patch.lockedPaths ?? this.snapshot.lockedPaths),
      gizmoMode: k ? k.getGizmoMode() : (patch.gizmoMode ?? this.snapshot.gizmoMode),
      gizmoSnap: k ? k.isGizmoSnapEnabled() : (patch.gizmoSnap ?? this.snapshot.gizmoSnap),
      playing: k ? k.isPlaying() : (patch.playing ?? this.snapshot.playing),
      inPlayMode: k ? k.isInPlayMode() : (patch.inPlayMode ?? this.snapshot.inPlayMode),
      style: k ? k.getTelemetry().style : (patch.style ?? this.snapshot.style),
      runtimeIntrospection: k ? k.introspectRuntime() : (patch.runtimeIntrospection ?? this.snapshot.runtimeIntrospection),
      version: this.snapshot.version + 1,
    };
    this.listeners.forEach((fn) => fn());
    if (typeof window !== 'undefined') {
      const w = window as unknown as Record<string, unknown>;
      w.__ORBIS_PLAY_ACTIVE__ = Boolean(this.snapshot.inPlayMode || this.snapshot.playBackgroundRunning);
      w.__ORBIS_AUTO_HMR__ = this.snapshot.gameAutoHmr;
    }
  }

  getTelemetry() {
    if (!this.kernel) {
      return { fps: 0, entityCount: 0, simTime: 0, playing: true, style: 'obsidian' as StudioSurfaceStyle };
    }
    return this.kernel.getTelemetry();
  }

  blobUrl(ref: BlobRef): string | null {
    if (!this.daemon) return null;
    const refStr = String(ref);
    if (refStr.startsWith('canvas:sha256:')) {
      return this.daemon.canvasBlobUrl(refStr.slice('canvas:sha256:'.length), 'glb');
    }
    if (refStr.startsWith('creative:artifact:')) {
      return this.daemon.creativeArtifactUrl(refStr.slice('creative:artifact:'.length));
    }
    const extAsset = this.snapshot.assets.find((a) => a.blobRef === ref && a.externalPath);
    if (extAsset?.externalPath) {
      return this.daemon.projectAssetUrl(extAsset.externalPath);
    }
    return this.daemon.blobUrl(ref);
  }

  hubBlobUrl(ref: BlobRef): string | null {
    return this.daemon ? this.daemon.hubBlobUrl(ref) : null;
  }

  mentionScreenshotUrl(mentionId: string): string | null {
    if (!this.daemon) return null;
    return `${this.daemon.baseUrl}/api/mentions/${encodeURIComponent(mentionId)}/screenshot.png?token=${encodeURIComponent(this.daemon.token)}`;
  }

  private readonly onViteRuntimeMessage = (ev: MessageEvent): void => {
    const data = ev.data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') return;
    // Accept only localhost / 127.0.0.1 runtime origins
    if (ev.origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(ev.origin)) return;

    if (data.type === 'orbis.hmr.ready' || data.type === 'orbis.hmr.status') {
      if (data.type === 'orbis.hmr.ready') {
        this.postViteRuntimeMessage({ type: 'orbis.hmr.setAuto', auto: this.snapshot.gameAutoHmr });
        this.emitPatchOnly({ gamePendingUpdates: 0, gamePendingFiles: [] });
        return;
      }
      const pendingCount = typeof data.pendingCount === 'number' ? Math.max(0, Math.trunc(data.pendingCount)) : 0;
      const files = Array.isArray(data.files)
        ? data.files.filter((x): x is string => typeof x === 'string')
        : this.snapshot.gamePendingFiles;
      this.emitPatchOnly({
        gamePendingUpdates: pendingCount,
        gamePendingFiles: files,
      });
      return;
    }

    if (data.type === 'orbis.play.rpc.reply' && typeof data.rpcId === 'string') {
      const pending = this.viteRuntimeRpcPending.get(data.rpcId);
      if (!pending) return;
      this.viteRuntimeRpcPending.delete(data.rpcId);
      window.clearTimeout(pending.timer);
      if (data.ok) {
        pending.resolve(data.result);
      } else {
        pending.reject(new Error(typeof data.error === 'string' ? data.error : 'Embedded runtime RPC failed'));
      }
      return;
    }

    if (data.type === 'orbis.play.sceneLoaded' && data.scene && typeof data.scene === 'object') {
      // Never overwrite active Play Mode state (loadScene resets inPlayMode=false)
      if (this.snapshot.inPlayMode) return;
      const incoming = data.scene as SceneDoc;
      if (this.kernel && Array.isArray(incoming.entities)) {
        this.syncingFromUnifiedViewport = true;
        try {
          const lockedPaths = incoming.entities.filter((e) => e.locked).map((e) => `entities.${e.id}`);
          this.kernel.loadScene(incoming, lockedPaths);
        } finally {
          this.syncingFromUnifiedViewport = false;
        }
        this.emit();
      }
      return;
    }

    if (data.type === 'orbis.play.selected') {
      const nextId = typeof data.id === 'string' && data.id ? data.id : null;
      if (this.kernel) {
        this.syncingFromUnifiedViewport = true;
        try {
          this.kernel.selectEntity(nextId);
        } finally {
          this.syncingFromUnifiedViewport = false;
        }
        this.emit({
          drillPath: nextId ? this.buildEntityDrillPath(nextId) : [{ kind: 'world', id: 'world', label: 'World' }],
        });
      }
      return;
    }

    if (data.type === 'orbis.play.overridesChanged' && data.overrides && typeof data.overrides === 'object') {
      if (this.daemon && this.snapshot.isPrimaryViewport) {
        void this.daemon.writeFile('world/showcase-overrides.json', JSON.stringify(data.overrides, null, 2)).catch(() => {});
      }
      return;
    }

    if (data.type === 'orbis.play.telemetry' && data.payload && typeof data.payload === 'object') {
      const payload = data.payload as {
        state?: string;
        entityCount?: number;
        systems?: Array<{ name: string; phase?: string; enabled?: boolean; owner?: string }>;
        worldCount?: number;
      };
      const systems = Array.isArray(payload.systems)
        ? payload.systems.map((s) => ({
            name: String(s.name ?? 'system'),
            phase: String(s.phase ?? 'update'),
            enabled: s.enabled !== false,
          }))
        : [];
      const pulse = {
        channel: 'vite-app.telemetry',
        payload: {
          state: payload.state ?? 'unknown',
          entityCount: Number(payload.entityCount ?? 0),
          systemCount: systems.length,
          worldCount: Number(payload.worldCount ?? 0),
        },
        timestamp: Date.now(),
      };
      this.emitPatchOnly({
        runtimeIntrospection: {
          plugins: [{ id: 'vite-app-runtime', slot: 'runtime', enabled: true }],
          systems,
          commands: ['play.emit', 'shell.newWorld', 'shell.create', 'shell.saveNow'],
          eventCounts: { 'vite-app.telemetry': 1 },
        },
        livePulses: [pulse, ...this.snapshot.livePulses.filter((p) => p.channel !== 'vite-app.telemetry')].slice(0, 24),
      });
    }
  };

  setViteRuntimeIframe(el: HTMLIFrameElement | null): void {
    this.viteRuntimeIframe = el;
    if (el) {
      el.onload = () => {
        this.postViteRuntimeMessage({ type: 'orbis.hmr.setAuto', auto: this.snapshot.gameAutoHmr });
      };
    }
    if (typeof window !== 'undefined' && !(window as unknown as Record<string, unknown>).__ORBIS_SHELL_HMR_BOUND__) {
      (window as unknown as Record<string, unknown>).__ORBIS_SHELL_HMR_BOUND__ = true;
      window.addEventListener('orbis:shell-hmr-held', () => {
        this.emitPatchOnly({
          gamePendingUpdates: this.snapshot.gamePendingUpdates + 1,
        });
      });
    }
    if (el && !this.viteMessageListenerBound) {
      window.addEventListener('message', this.onViteRuntimeMessage);
      this.viteMessageListenerBound = true;
    } else if (!el && this.viteMessageListenerBound) {
      window.removeEventListener('message', this.onViteRuntimeMessage);
      this.viteMessageListenerBound = false;
      for (const [id, pending] of this.viteRuntimeRpcPending) {
        window.clearTimeout(pending.timer);
        pending.reject(new Error('Embedded runtime iframe unmounted'));
        this.viteRuntimeRpcPending.delete(id);
      }
    }
  }

  isUnifiedViewportActive(): boolean {
    return (
      this.snapshot.projectRuntime?.kind === 'vite-app' &&
      Boolean(this.snapshot.projectRuntime.unifiedViewport) &&
      Boolean(this.viteRuntimeIframe?.contentWindow)
    );
  }

  postViteRuntimeMessage(payload: Record<string, unknown>): void {
    const win = this.viteRuntimeIframe?.contentWindow;
    if (!win) return;
    win.postMessage(payload, '*');
  }

  toggleGameAutoHmr(): void {
    const next = !this.snapshot.gameAutoHmr;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('orbis.studio.gameAutoHmr', next ? '1' : '0');
      }
    } catch {
      // ignore storage errors
    }
    this.emitPatchOnly({
      gameAutoHmr: next,
      ...(next ? { gamePendingUpdates: 0, gamePendingFiles: [] } : {}),
    });
    this.postViteRuntimeMessage({ type: 'orbis.hmr.setAuto', auto: next });
    toast.info(
      next ? '已开启实机自动热更新' : '已切换为手动确认更新',
      next ? '代码保存后将自动刷新实机画面' : '检测到代码改动时将在顶栏提示，点击后再更新游戏',
    );
  }

  applyPendingGameHotUpdate(): void {
    const shellHeld =
      typeof window !== 'undefined'
        ? Number((window as unknown as Record<string, unknown>).__ORBIS_SHELL_HELD_HMR__ ?? 0)
        : 0;
    this.emitPatchOnly({ gamePendingUpdates: 0, gamePendingFiles: [] });
    if (this.viteRuntimeIframe?.contentWindow) {
      this.postViteRuntimeMessage({ type: 'orbis.hmr.applyNow' });
      toast.success('正在应用最新改动并保留当前存档…');
    }
    if (shellHeld > 0 && typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__ORBIS_SHELL_HELD_HMR__ = 0;
      setTimeout(() => window.location.reload(), 120);
    }
  }

  async callViteRuntimeRpc(
    method: 'inspect' | 'exec' | 'snapshot',
    params?: Record<string, unknown>,
    timeoutMs = 5000,
  ): Promise<unknown> {
    const win = this.viteRuntimeIframe?.contentWindow;
    if (!win) {
      throw new Error('Embedded vite-app runtime iframe is not mounted');
    }
    const rpcId = `vrpc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.viteRuntimeRpcPending.delete(rpcId);
        reject(new Error(`Embedded runtime RPC "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.viteRuntimeRpcPending.set(rpcId, { resolve, reject, timer });
      win.postMessage({ type: 'orbis.play.rpc', rpcId, method, params: params ?? {} }, '*');
    });
  }

  resizeViewport(): void {
    this.kernel?.resize();
  }

  // Start in warm-standby (WebGL2 context & shaders ready, 0 rAF ticks) until user enters 3D Deliverable Stage
  private viewportSuspended = true;

  setViewportSuspended(suspended: boolean): void {
    this.viewportSuspended = suspended;
    this.kernel?.setSuspended(suspended);
  }

  setPlayOverlayRoot(el: HTMLElement | null): void {
    this.kernel?.setPlayOverlayRoot(el);
  }

  mountViewport(container: HTMLElement): () => void {
    const mySeq = ++this.bootSeq;
    const canvas = document.createElement('canvas');
    canvas.className = 'w-full h-full block';
    container.innerHTML = '';
    container.appendChild(canvas);

    let kernel: StudioKernel | null = null;
    try {
      kernel = new StudioKernel({
        canvas,
        resolveBlobUrl: (ref: BlobRef) => this.blobUrl(ref),
        getAssets: () => this.snapshot.assets,
        getProjectId: () => this.snapshot.activeProjectId ?? 'default',
        onChange: () => this.emit(),
        onScenePersist: (scene) => this.scheduleSceneSave(scene),
        onLockedPathsPersist: (lockedPaths) => void this.persistLockedPaths(lockedPaths),
        onEntityDoubleClick: (entityId) => this.drillIntoEntity(entityId),
        onLivePulse: (ev) => {
          const next = [ev, ...this.snapshot.livePulses].slice(0, 24);
          this.emit({ livePulses: next });
        },
        onPlayHudChange: (playHud) => {
          this.emit({ playHud });
        },
      });
      this.kernel = kernel;
      if (this.viewportSuspended) {
        kernel.setSuspended(true);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emit({
        statusMessage: `3D WebGL viewport unavailable (${msg}) — UI running in headless preview mode`,
      });
    }

    const onResize = () => kernel?.resize();
    window.addEventListener('resize', onResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            kernel?.resize();
          })
        : null;
    resizeObserver?.observe(container);

    void this.bootDaemon(mySeq, kernel);

    return () => {
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
      if (this.persistTimer !== null) {
        window.clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      if (this.sceneReloadTimer !== null) {
        window.clearTimeout(this.sceneReloadTimer);
        this.sceneReloadTimer = null;
      }
      if (kernel) {
        kernel.dispose();
        if (this.kernel === kernel) {
          this.kernel = null;
        }
      }
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }

  private buildFallbackCreativeState(): Pick<StudioSnapshot, 'creativeWorkspace' | 'creativeAgentsMarkdown'> {
    const fbCharter = parseCharterMarkdown('', 'my-first-world');
    fbCharter.title = '鹈鹕垂钓港 (Pelican Harbor)';
    fbCharter.summary = '晨光微缩海港垂钓与码头摊位连携经营手工艺游戏';
    fbCharter.pillars = [
      '温暖手捏粘土与雕花浮木触感，拒绝冰冷工业后台 UI',
      '每一次抛竿、收鱼与摊位连携结算都有清晰的四拍呼吸演出',
    ];
    fbCharter.nonGoals = ['不做复杂多层嵌套背包或数值膨胀放置挂机'];
    fbCharter.craftLocks = {
      motif: '海盐雕花浮木 × 黄铜铆钉 × 暖晒帆布',
      look: 'clay_diorama',
      humanScaleM: 1.6,
      palette: ['#2B1D12', '#E07A38', '#FFF6E5', '#2A9D8F'],
      rules: [],
    };
    const fbMilestone = parseMilestoneMarkdown('', 'M1-pier-slice');
    fbMilestone.title = 'M1 · 晨光栈桥可玩切片';
    fbMilestone.goal = '完成栈桥摊位、海岸植物与核心采集交易循环的闭环签收';
    const d1 = parseDeliverableMarkdown('- [x] 1.60m 角色门框比例尺校准\n- [ ] 粘土倒角与顶面暖光验收', {
      fallbackId: 'pier_fish_stall',
      fallbackMilestone: 'M1-pier-slice',
      relFilePath: 'milestones/M1-pier-slice/pier_fish_stall.md',
    });
    d1.title = '码头鲜鱼木棚摊位';
    d1.kind = 'asset-3d';
    d1.status = 'in_review';
    d1.workshopId = 'orbis.clay-diorama';
    const d2 = parseDeliverableMarkdown('- [x] 150 步经济循环零死锁跑通', {
      fallbackId: 'pier_combo_economy',
      fallbackMilestone: 'M1-pier-slice',
      relFilePath: 'milestones/M1-pier-slice/pier_combo_economy.md',
    });
    d2.title = '港口采集与市集连携循环';
    d2.kind = 'gameplay';
    d2.status = 'ready';
    d2.dependsOn = ['pier_fish_stall'];
    d2.workshopId = 'orbis.gameplay-sim';
    const s1 = parseScratchMarkdown('清晨鹈鹕落在栈桥桩头带来限时稀有鱼种悬赏单。', {
      fallbackId: 'idea_seagull_mail',
      relFilePath: 'notes/idea_seagull_mail.md',
    });
    s1.title = '鹈鹕邮差每日稀有鱼饵订单';
    s1.colors = ['#FFF6E5', '#E07A38', '#1D3E53'];
    s1.tags = ['M2备选'];
    const fbSnap = {
      charter: fbCharter,
      milestones: [fbMilestone],
      deliverables: [d1, d2],
      scratchItems: [s1],
      inboxTickets: [],
      layout: {
        version: 1 as const,
        viewport: { panX: 0, panY: 0, zoom: 1 },
        cards: {},
        edges: [{ id: 'e1', from: 'pier_fish_stall', to: 'pier_combo_economy', kind: 'depends_on' as const }],
      },
    };
    return {
      creativeWorkspace: {
        slug: 'my-first-world',
        workspaceDir: 'web-preview/.creative',
        codeWorkspacePath: 'web-preview/my-first-world.code-workspace',
        agentsMdPath: 'web-preview/.creative/AGENTS.md',
        attachedRepoPath: null,
        snapshot: fbSnap,
      },
      creativeAgentsMarkdown: compileAgentsPanoramaMarkdown(fbSnap),
    };
  }

  private async bootDaemon(seq: number, kernel: StudioKernel | null): Promise<void> {
    const daemon = await resolveDaemonClient();
    if (seq !== this.bootSeq) return;
    this.daemon = daemon;

    if (!daemon) {
      kernel?.loadScene(FALLBACK_SCENE, ['entities.ground_disc']);
      const fb = this.snapshot.creativeWorkspace
        ? {}
        : this.buildFallbackCreativeState();
      this.emit({
        connected: false,
        scene: FALLBACK_SCENE,
        ...fb,
        statusMessage: 'Web Preview Mode — launch Desktop Shell for Local FS, Lovart & MCP',
      });
      return;
    }

    daemon.connectEvents({
      onConnectionChange: (ok) => {
        const wasOffline = !this.snapshot.connected;
        this.emit({ connected: ok });
        if (ok && wasOffline && this.daemon) {
          void this.daemon.getRuntimeStatus().then((runtimeStatus) => {
            this.emitPatchOnly({ runtimeStatus });
          }).catch(() => {});
          void this.daemon.getDevtoolsStatus().then((devtoolsStatus) => {
            this.emitPatchOnly({ devtoolsStatus });
          }).catch(() => {});
        }
      },
      onBridgeRpc: (req) => this.handleBridgeRpc(req),
      onFsChange: async (ev) => {
        const normPath = ev.path.replace(/\\/g, '/');
        if (
          (this.snapshot.inPlayMode || this.snapshot.playBackgroundRunning) &&
          !this.snapshot.gameAutoHmr &&
          this.snapshot.projectRuntime?.kind === 'vite-app' &&
          !normPath.startsWith('.orbis/') &&
          !normPath.startsWith('dist/')
        ) {
          const nextFiles = this.snapshot.gamePendingFiles.includes(normPath)
            ? this.snapshot.gamePendingFiles
            : [...this.snapshot.gamePendingFiles, normPath].slice(-12);
          this.emitPatchOnly({
            gamePendingUpdates: Math.max(this.snapshot.gamePendingUpdates, nextFiles.length, 1),
            gamePendingFiles: nextFiles,
          });
        }
        if (normPath === this.entryScenePath || normPath === 'world/scene.json') {
          this.scheduleExternalSceneSync(false);
        } else if (normPath === 'orbis.project.json') {
          this.scheduleExternalSceneSync(true);
        } else if (normPath.startsWith('scripts/') && /\.(ts|tsx|js)$/.test(normPath)) {
          await this.refreshScriptFiles();
          await this.loadAndHotSwapScript();
          toast.info(`Hot-reloaded ${normPath}`);
        } else if (normPath === 'assets/manifest.json') {
          await this.refreshAssets();
        } else if (normPath === 'logic/processes.json') {
          await this.refreshProcesses();
        }
      },
      onMediaJob: async (job) => {
        const nextJobs = [job, ...this.snapshot.mediaJobs.filter((j) => j.jobId !== job.jobId)];
        this.emit({ mediaJobs: nextJobs });
        if (job.status === 'completed') {
          await this.refreshAssets();
          toast.ai('Generation completed', `${job.savedAssets.length} asset(s) saved to local CAS`);
        } else if (job.status === 'failed') {
          toast.error('Generation failed', job.error);
        }
      },
      onMediaAuth: async (status) => {
        this.emit({ mediaProvider: status });
        if (status.connected && this.daemon) {
          try {
            const res = await this.daemon.listMediaModels({ provider: status.id });
            this.emit({ mediaModels: res.models });
            toast.success(`${status.displayName} connected`, `${res.models.length} models loaded`);
          } catch {
            // keep existing
          }
        }
      },
      onAgentActivity: (ev) => {
        const nextLogs = [ev, ...this.snapshot.agentLogs].slice(0, 40);
        this.emit({ agentLogs: nextLogs, statusMessage: `${ev.tool}: ${ev.summary}` });
      },
      onContextUpdated: (ctx) => {
        this.emit({ worldContext: ctx });
      },
      onVersionChanged: () => {
        void this.loadActiveProjectFiles();
      },
      onAssetsChanged: () => {
        void this.refreshAssets();
      },
      onProcessesChanged: () => {
        void this.refreshProcesses();
      },
      onDomainsChanged: () => {
        void this.refreshDomains();
      },
      onDevtoolsStatus: (status) => {
        this.emitPatchOnly({ devtoolsStatus: status });
      },
      onLevelChanged: () => {
        void this.refreshLevelCraftMetadata();
      },
      onEditorsChanged: () => {
        void this.refreshEditors();
      },
      onProjectChanged: (ev) => {
        if (this.persistTimer !== null) {
          window.clearTimeout(this.persistTimer);
          this.persistTimer = null;
        }
        if (ev.projectId && ev.projectId !== this.snapshot.activeProjectId) {
          void this.loadActiveProjectFiles();
        }
      },
      onCollabWelcome: (ev) => {
        this.emit({
          localActor: ev.actor,
          isPrimaryViewport: ev.isPrimaryViewport,
          collabStatus: ev.status,
          collabSeq: ev.status.room.seq,
        });
        this.syncPeerVisualHighlights(ev.status, ev.actor.actorId);
      },
      onCollabPresence: (status) => {
        const localId = this.snapshot.localActor?.actorId;
        const primary = status.room.primaryClientId === this.daemon?.clientId;
        this.emit({
          collabStatus: status,
          collabSeq: Math.max(this.snapshot.collabSeq, status.room.seq),
          isPrimaryViewport: status.room.primaryClientId ? primary : true,
        });
        this.syncPeerVisualHighlights(status, localId);
      },
      onCollabEphemeral: (ev) => {
        if (ev.draggingEntity && this.kernel) {
          this.kernel.applyEphemeralTransform(
            ev.draggingEntity.entityId,
            ev.draggingEntity.position,
            ev.draggingEntity.rotation,
            ev.draggingEntity.scale,
          );
        }
      },
      onCollabCommandApplied: (ev) => {
        this.emit({ collabSeq: Math.max(this.snapshot.collabSeq, ev.seq) });
        if (!this.kernel) return;
        // Skip echo for commands originated from this client or already executed directly by this primary viewport
        if (ev.originClientId && ev.originClientId === this.daemon?.clientId) return;
        if (this.recentBroadcastTxIds.has(ev.txId)) {
          this.recentBroadcastTxIds.delete(ev.txId);
          return;
        }
        this.applyingRemoteCommand = true;
        try {
          for (const cmd of ev.commands) {
            this.kernel.execCommand(cmd.op, cmd.args ?? {}, ev.actorId, ev.txId);
          }
        } finally {
          this.applyingRemoteCommand = false;
        }
        // Authoritative Primary Viewport persists accepted peer edits & undos to world/scene.json so nothing resurrects
        if (this.snapshot.isPrimaryViewport && !this.snapshot.inPlayMode) {
          this.scheduleSceneSave(this.kernel.getScene());
        }
      },
      onCollabCommandRejected: (ev) => {
        this.emit({ collabSeq: Math.max(this.snapshot.collabSeq, ev.currentSeq) });
        toast.warning(ev.message || `Command rejected (${ev.code})`);
      },
      onSlotSwapped: async (bundle) => {
        if (!this.kernel) return;
        const swapped = await this.kernel.hotSwapCompiledScript(bundle.code, bundle.hash, bundle.slot);
        if (swapped.ok) {
          const tag = bundle.proposalLabel ? ` [${bundle.proposalLabel}]` : '';
          this.emit({
            compileMessage: `Slot ${bundle.slot}${tag} hot-swapped (${bundle.durationMs}ms)`,
            statusMessage: `Hot-swapped slot ${bundle.slot}${tag}`,
          });
        }
      },
      onSlotProposals: (ev) => {
        const prev = this.snapshot.collabStatus;
        if (!prev) return;
        const existing = prev.slots.find((s) => s.slot === ev.slot);
        const nextSlots = existing
          ? prev.slots.map((s) =>
              s.slot === ev.slot ? { ...s, activeProposalId: ev.activeProposalId, proposals: ev.proposals } : s,
            )
          : [
              ...prev.slots,
              {
                slot: ev.slot,
                relPath: `scripts/plugins/${ev.slot}.ts`,
                hash: '',
                updatedAt: new Date().toISOString(),
                activeProposalId: ev.activeProposalId,
                proposals: ev.proposals,
              },
            ];
        this.emit({ collabStatus: { ...prev, slots: nextSlots } });
      },
      onMentionsChanged: () => {
        void this.refreshMentions(true);
      },
      onCanvasChanged: () => {
        void this.refreshCanvasState();
      },
      onCreativeChanged: () => {
        void this.refreshCreativeWorkspace();
      },
    });

    try {
      const [info, projList, agentCfgs, jobsRes, worldCtx, canvasSnapRes, canvasWsRes, mentionsRes, creativeRes] =
        await Promise.all([
          daemon.getInfo(),
          daemon.listProjects(),
          daemon.getAgentConfigs().catch(() => ({ snippets: [] })),
          daemon.listMediaJobs().catch(() => ({ jobs: [] })),
          daemon.getContext().catch(() => null),
          daemon
            .getCanvasSnapshot()
            .catch(() => ({ activeSlug: 'default', snapshot: FALLBACK_CANVAS_SNAPSHOT, workshops: [] })),
          daemon.listCanvasWorkspaces().catch(() => ({ activeSlug: 'default', workspaces: [] })),
          daemon.listMentions('open').catch(() => ({ mentions: [] })),
          daemon.getCreativeWorkspace().catch(() => null),
        ]);
      if (seq !== this.bootSeq) return;
      if (creativeRes) {
        this.emitPatchOnly({
          creativeWorkspace: creativeRes,
          creativeAgentsMarkdown: creativeRes.agentsMarkdown,
          ...(creativeRes.workshops.length > 0 ? { workshops: creativeRes.workshops } : {}),
        });
      }
      this.emit({
        daemonInfo: info,
        projects: projList.projects,
        activeProjectId: projList.active?.summary.id ?? null,
        agentSnippets: agentCfgs.snippets,
        mediaJobs: jobsRes.jobs,
        worldContext: worldCtx,
        activeCanvasSlug: canvasSnapRes.activeSlug,
        canvasSnapshot: canvasSnapRes.snapshot,
        workshops: canvasSnapRes.workshops,
        canvasWorkspaces: canvasWsRes.workspaces,
        mentions: mentionsRes.mentions,
        connected: true,
        statusMessage: `Local Daemon connected · External Agent MCP ready at ${info.mcpHttpUrl}`,
      });
      void this.refreshRepoLens().catch(() => {});
      try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }

      // Fetch external cloud media providers & model catalog non-blockingly so slow/offline third-party APIs never stall local Studio boot!
      void Promise.all([
        daemon.listMediaProviders(true).catch(() => null),
        daemon.listMediaModels().catch(() => null),
      ]).then(([providersRes, modelsRes]) => {
        if (seq !== this.bootSeq) return;
        const patch: Partial<StudioSnapshot> = {};
        if (providersRes) patch.mediaProvider = pickPrimaryProvider(providersRes.providers);
        if (modelsRes) patch.mediaModels = modelsRes.models;
        if (Object.keys(patch).length > 0) this.emitPatchOnly(patch);
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (kernel && kernel.getScene().entities.length === 0) {
        kernel.loadScene(FALLBACK_SCENE, ['entities.ground_disc']);
      }
      const fb = this.snapshot.creativeWorkspace
        ? {}
        : this.buildFallbackCreativeState();
      this.emit({
        connected: false,
        ...fb,
        statusMessage: `Web Preview Mode (${msg})`,
      });
    }
  }

  private async handleBridgeRpc(req: StudioBridgeRpcRequest): Promise<StudioBridgeRpcResponse> {
    if (!this.kernel) {
      return { rpcId: req.rpcId, ok: false, error: 'Viewport kernel not ready' };
    }
    const isLiveVitePlay =
      (this.snapshot.inPlayMode || Boolean(this.snapshot.projectRuntime?.unifiedViewport)) &&
      this.snapshot.projectRuntime?.kind === 'vite-app' &&
      Boolean(this.viteRuntimeIframe?.contentWindow);

    try {
      if (req.method === 'inspect') {
        const baseInspect = this.kernel.inspect();
        if (isLiveVitePlay) {
          try {
            const liveRuntime = await this.callViteRuntimeRpc('inspect');
            return {
              rpcId: req.rpcId,
              ok: true,
              result: {
                ...baseInspect,
                runtimeMode: 'vite-app',
                runtimeEntryUrl: this.snapshot.runtimeStatus?.entryUrl ?? null,
                liveRuntime,
              },
            };
          } catch (err: unknown) {
            return {
              rpcId: req.rpcId,
              ok: true,
              result: {
                ...baseInspect,
                runtimeMode: 'vite-app',
                runtimeEntryUrl: this.snapshot.runtimeStatus?.entryUrl ?? null,
                liveRuntimeError: err instanceof Error ? err.message : String(err),
              },
            };
          }
        }
        return { rpcId: req.rpcId, ok: true, result: baseInspect };
      }
      if (req.method === 'list_commands') {
        return {
          rpcId: req.rpcId,
          ok: true,
          result: { viewportConnected: true, commands: this.kernel.listCommandSchemas() },
        };
      }
      if (req.method === 'exec') {
        const commands = (req.params?.commands as Array<{ op: string; args?: Record<string, unknown> }>) ?? [];
        const source = typeof req.params?.source === 'string' && req.params.source.trim() ? req.params.source : 'agent:mcp';
        const txId = typeof req.params?.txId === 'string' && req.params.txId.trim() ? req.params.txId : undefined;
        if (txId) {
          this.recentBroadcastTxIds.add(txId);
          window.setTimeout(() => this.recentBroadcastTxIds.delete(txId), 15_000);
        }

        const results: Array<Record<string, unknown>> = [];
        const remoteCmds: Array<{ op: string; args?: Record<string, unknown> }> = [];
        for (const cmd of commands) {
          const isPlayScoped =
            cmd.op.startsWith('play.') ||
            cmd.op.startsWith('shell.') ||
            cmd.op.startsWith('studio.') ||
            (isLiveVitePlay && !cmd.op.startsWith('world.'));
          if (isPlayScoped && isLiveVitePlay) {
            remoteCmds.push(cmd);
          } else {
            results.push({
              op: cmd.op,
              ...this.kernel!.execCommand(cmd.op, cmd.args ?? {}, source, txId),
            });
            if (
              isLiveVitePlay &&
              (cmd.op === 'world.updateEntity' ||
                cmd.op === 'world.setEnvironment' ||
                cmd.op === 'world.setLocked' ||
                cmd.op === 'world.focusEntity' ||
                cmd.op === 'world.deleteEntity')
            ) {
              remoteCmds.push(cmd);
            }
          }
        }
        if (remoteCmds.length > 0) {
          const remoteRes = (await this.callViteRuntimeRpc('exec', { commands: remoteCmds })) as {
            results?: Array<Record<string, unknown>>;
          };
          if (Array.isArray(remoteRes?.results)) {
            results.push(...remoteRes.results);
          } else {
            results.push({ op: 'play.exec', ok: true, data: remoteRes });
          }
        }
        return { rpcId: req.rpcId, ok: true, result: { results } };
      }
      if (req.method === 'snapshot') {
        if (isLiveVitePlay) {
          try {
            const snap = await this.callViteRuntimeRpc('snapshot');
            return { rpcId: req.rpcId, ok: true, result: snap };
          } catch {
            // Fall back to Edit canvas snapshot if embedded iframe does not support snapshot
          }
        }
        return { rpcId: req.rpcId, ok: true, result: this.kernel.captureSnapshot() };
      }
      return { rpcId: req.rpcId, ok: false, error: `Unsupported RPC method: ${req.method}` };
    } catch (err: unknown) {
      return { rpcId: req.rpcId, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private syncPeerVisualHighlights(status: CollabStatusSnapshot, localActorId?: string): void {
    if (!this.kernel) return;
    const highlights: Array<{ entityId: string; color: string }> = [];
    for (const actor of status.actors) {
      if (actor.actorId === localActorId) continue;
      if (actor.selectedEntityId) {
        highlights.push({ entityId: actor.selectedEntityId, color: actor.color });
      }
    }
    for (const lease of status.leases) {
      if (lease.holderId === localActorId) continue;
      const m = /^entities\.([^.]+)/.exec(lease.targetPath);
      if (m && m[1] && !highlights.some((h) => h.entityId === m[1])) {
        highlights.push({ entityId: m[1], color: lease.holderColor });
      }
    }
    this.kernel.setPeerEntityHighlights(highlights);
  }

  private scheduleSceneSave(scene: SceneDoc): void {
    if (!this.daemon) return;
    // Only the elected Primary Viewport persists world/scene.json, and never echo-save remote peer deltas, unified viewport syncs, or cross-project stale timers
    if (this.applyingRemoteCommand || this.syncingFromUnifiedViewport || !this.snapshot.isPrimaryViewport) return;
    // In `companion-repo` Level-Craft mode, mark layout dirty & snap moved items onto real island terrain instead of churning stage-scene.json!
    if (this.snapshot.workspaceMode === 'companion-repo' && this.snapshot.stageMode === 'level-craft') {
      if (this.snapshot.levelTerrainSnap && this.kernel) {
        const sel = this.kernel.getSelectedEntity();
        if (sel && !sel.locked && sel.id !== 'level_ocean_plane' && typeof sel.meta?.fixedY !== 'number') {
          const yOff = typeof sel.meta?.yOff === 'number' ? sel.meta.yOff : 0;
          const targetY = Math.round((islandHeightAt(sel.position[0], sel.position[2]) + yOff) * 100) / 100;
          if (Math.abs(sel.position[1] - targetY) > 0.03) {
            this.syncingFromUnifiedViewport = true;
            try {
              this.kernel.execCommand('world.updateEntity', {
                id: sel.id,
                position: [sel.position[0], targetY, sel.position[2]],
              });
            } finally {
              this.syncingFromUnifiedViewport = false;
            }
          }
        }
      }
      if (!this.snapshot.levelDirty) {
        this.emitPatchOnly({ levelDirty: true });
      }
      if (this.snapshot.levelUseRealViewport) {
        this.pushCurrentLayoutToRealViewport();
      }
      return;
    }
    const targetProjectId = this.snapshot.activeProjectId;
    if (this.persistTimer !== null) window.clearTimeout(this.persistTimer);
    this.persistTimer = window.setTimeout(async () => {
      this.persistTimer = null;
      if (this.snapshot.activeProjectId !== targetProjectId) return;
      try {
        const serialized = JSON.stringify(scene, null, 2);
        this.lastWrittenSceneJson = serialized;
        this.lastSceneWriteAt = Date.now();
        await this.daemon?.writeFile(this.entryScenePath, serialized);
      } catch {
        // ignore transient save errors
      }
    }, 220);
  }

  private scheduleExternalSceneSync(includeProjectMeta: boolean): void {
    if (this.sceneReloadTimer !== null) window.clearTimeout(this.sceneReloadTimer);
    this.sceneReloadTimer = window.setTimeout(() => {
      this.sceneReloadTimer = null;
      void this.reloadSceneFromDisk({ silent: false, force: false, includeProjectMeta });
    }, 140);
  }

  /**
   * Reloads `world/scene.json` (and optional project `lockedPaths`) from disk into
   * `StudioKernel` & React while suppressing self-save echoes and preserving current selection.
   */
  async reloadSceneFromDisk(opts?: {
    silent?: boolean;
    force?: boolean;
    includeProjectMeta?: boolean;
  }): Promise<boolean> {
    if (!this.daemon || !this.kernel) return false;
    try {
      let lockedPaths = this.kernel.getLockedPaths();
      if (opts?.includeProjectMeta) {
        const { projects, active } = await this.daemon.listProjects();
        this.entryScenePath = (active?.doc.entryScene ?? 'world/scene.json').replace(/\\/g, '/');
        lockedPaths = active?.doc.lockedPaths ?? lockedPaths;
        this.emit({ projects, activeProjectId: active?.summary.id ?? null });
      }

      const sceneFile = await this.daemon.readFile(this.entryScenePath);
      if (
        !opts?.force &&
        !opts?.includeProjectMeta &&
        sceneFile.content === this.lastWrittenSceneJson &&
        Date.now() - this.lastSceneWriteAt < 2500
      ) {
        return false;
      }

      const parsed = JSON.parse(sceneFile.content) as SceneDoc;
      if (
        !opts?.force &&
        !opts?.includeProjectMeta &&
        JSON.stringify(parsed) === JSON.stringify(this.kernel.getScene())
      ) {
        this.lastWrittenSceneJson = sceneFile.content;
        return false;
      }
      const prevSelectedId = this.kernel.getSelectedEntity()?.id ?? null;
      this.lastWrittenSceneJson = sceneFile.content;
      this.kernel.loadScene(parsed, lockedPaths);
      if (prevSelectedId && parsed.entities.some((e) => e.id === prevSelectedId)) {
        this.kernel.selectEntity(prevSelectedId);
      }

      const worldContext = await this.daemon.getContext().catch(() => null);
      if (worldContext) {
        this.emit({ worldContext });
      }
      if (!opts?.silent) {
        toast.info('已同步最新场景与世界设定');
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * User-triggered explicit refresh for Scene Objects, World Settings (Environment,
   * WorldGen, Data Entities), Assets, and Context.
   */
  async refreshSceneData(): Promise<void> {
    await this.trackOp('scene.refresh', '刷新场景与世界设定…', async () => {
      if (this.daemon && this.kernel) {
        await this.reloadSceneFromDisk({ silent: true, force: true, includeProjectMeta: true });
        await Promise.all([
          this.refreshAssets(),
          this.refreshProcesses(),
          this.refreshVersionHistory(),
        ]);
        toast.success('场景物体与世界设定已刷新');
      } else if (this.kernel) {
        const prevSelectedId = this.kernel.getSelectedEntity()?.id ?? null;
        this.kernel.loadScene(cloneSceneSnapshot(this.kernel.getScene()), this.kernel.getLockedPaths());
        if (prevSelectedId) {
          this.kernel.selectEntity(prevSelectedId);
        }
        this.emit();
        toast.info('已刷新当前场景数据');
      }
    });
  }

  private buildCompanionStageScene(
    projectName: string,
    heroAsset: AssetEntryWithUsage | null,
    showHumanScale: boolean,
  ): SceneDoc {
    const entities: SceneEntityDef[] = [
      {
        id: 'stage_pedestal',
        name: '展台转盘底座 (Stage)',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [0, -0.1, 0],
        rotation: [0, 0, 0],
        scale: [8.5, 0.2, 8.5],
        color: '#1e293b',
        metalness: 0.15,
        roughness: 0.85,
        locked: true,
        visible: true,
      },
      {
        id: 'scale_ref_human',
        name: '1.75m 人类比例尺参考',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [-2.6, 0.875, 0],
        rotation: [0, 0, 0],
        scale: [0.48, 1.75, 0.48],
        color: '#38bdf8',
        metalness: 0.1,
        roughness: 0.5,
        locked: true,
        visible: showHumanScale,
        components: {
          ScaleReference: { heightMeters: 1.75, label: 'Standard Colonist (1.75m)' },
        },
      },
    ];
    if (heroAsset && heroAsset.kind === 'glb') {
      entities.push({
        id: 'stage_hero_asset',
        name: heroAsset.name,
        kind: 'glb',
        modelBlobRef: heroAsset.blobRef,
        assetId: heroAsset.id,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: '#ffffff',
        metalness: 0.1,
        roughness: 0.6,
        visible: true,
        components: {
          StageInspection: {
            externalPath: heroAsset.externalPath || '',
            healthStatus: heroAsset.healthStatus ?? 'active',
            sizeKB: Math.round((heroAsset.sizeBytes || 0) / 1024),
            usedByCount: heroAsset.usedBy.length,
          },
        },
      });
    }
    return {
      version: 1,
      name: `${projectName} · 3D 展台`,
      style: 'celestial-ink',
      ambientColor: '#64748b',
      fogColor: '#0f172a',
      camera: {
        position: [6.5, 4.8, 8.2],
        target: [0, 1.4, 0],
        fov: 42,
      },
      environment: {
        skyColor: '#1e293b',
        fogEnabled: false,
        fogDensity: 0.004,
        sunIntensity: 2.1,
        sunAngle: 45,
      },
      entities,
    };
  }

  inspectAssetOnStage(asset: AssetEntryWithUsage): void {
    if (!this.kernel || asset.kind !== 'glb') return;
    const projectName =
      this.snapshot.projects.find((p) => p.id === this.snapshot.activeProjectId)?.name ?? 'Stage';
    const stageScene = this.buildCompanionStageScene(projectName, asset, this.snapshot.stageShowHumanScale);
    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
      this.kernel.selectEntity('stage_hero_asset');
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
    this.emit({ stagedAsset: asset, stageMode: 'single' });
    toast.info(`展台已加载「${asset.name}」`, asset.externalPath || '');
  }

  private buildLevelCraftScene(
    layout: LevelLayoutDoc,
    assets: AssetEntryWithUsage[],
    palette: Array<{ id: string; name: string; category: string; file: string; externalPath: string }>,
    mood: 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter',
  ): { scene: SceneDoc; lockedPaths: string[] } {
    const moodCfg = LEVEL_MOOD_PRESETS[mood] ?? LEVEL_MOOD_PRESETS.morning;
    const fileById = new Map<string, { file: string; name: string; category: string }>();
    for (const p of palette) {
      fileById.set(p.id, { file: p.file, name: p.name, category: p.category });
    }
    const assetByExtPath = new Map<string, AssetEntryWithUsage>();
    const assetByFile = new Map<string, AssetEntryWithUsage>();
    let envAtlasBlobRef: BlobRef | undefined;
    for (const a of assets) {
      if (a.kind === 'image' && a.externalPath?.toLowerCase().endsWith('/env_atlas_v2.png')) {
        envAtlasBlobRef = a.blobRef;
      }
      if (a.kind !== 'glb') continue;
      if (a.externalPath) {
        assetByExtPath.set(a.externalPath.toLowerCase(), a);
        const base = a.externalPath.split('/').pop()?.toLowerCase();
        if (base) assetByFile.set(base, a);
      }
    }

    const entities: SceneEntityDef[] = [
      {
        id: 'level_ocean_plane',
        name: '浮游碧海平面 (Ocean)',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [0, -0.7, 0],
        rotation: [0, 0, 0],
        scale: [240, 0.3, 240],
        color: moodCfg.oceanColor,
        metalness: 0.08,
        roughness: 0.35,
        locked: true,
        visible: true,
      },
    ];
    const lockedPaths: string[] = ['entities.level_ocean_plane'];

    for (let i = 0; i < layout.placements.length; i++) {
      const p = layout.placements[i];
      const palItem = fileById.get(p.id);
      const extPath = palItem ? `assets/models3d/env-v2/${palItem.file}` : `assets/models3d/env-v2/${p.id}.glb`;
      const asset =
        assetByExtPath.get(extPath.toLowerCase()) ??
        (palItem ? assetByFile.get(palItem.file.toLowerCase()) : undefined) ??
        assetByFile.get(`${p.id.toLowerCase()}.glb`);
      if (!asset) continue;

      const y = typeof p.fixedY === 'number' ? p.fixedY : islandHeightAt(p.x, p.z) + (p.yOff ?? 0);
      const sc = typeof p.scale === 'number' && Number.isFinite(p.scale) ? p.scale : 1;
      const entId = p.uid || `plc_${String(i + 1).padStart(3, '0')}`;
      const isLocked = Boolean(p.locked || p.id === 'island_cove_base');
      if (isLocked) lockedPaths.push(`entities.${entId}`);

      entities.push({
        id: entId,
        name: palItem?.name ? `${palItem.name} (${p.id})` : p.id,
        kind: 'glb',
        modelBlobRef: asset.blobRef,
        ...(envAtlasBlobRef && asset.externalPath?.toLowerCase().includes('env-v2/') ? { textureBlob: envAtlasBlobRef } : {}),
        assetId: asset.id,
        position: [Math.round(p.x * 100) / 100, Math.round(y * 100) / 100, Math.round(p.z * 100) / 100],
        rotation: [0, p.rotY ?? 0, 0],
        scale: [sc, sc, sc],
        color: '#ffffff',
        metalness: 0.04,
        roughness: 0.84,
        locked: isLocked,
        visible: true,
        meta: {
          levelUid: entId,
          levelAssetId: p.id,
          yOff: p.yOff,
          fixedY: p.fixedY,
          zone: p.zone ?? 'custom',
          ...(p.id === 'island_cove_base' ? { doubleSide: true } : {}),
        },
        components: {
          LevelPlacement: {
            assetId: p.id,
            zone: p.zone ?? 'custom',
            category: palItem?.category ?? 'prop',
            terrainSnap: typeof p.fixedY !== 'number',
          },
        },
      });
    }

    const shot = LEVEL_CAMERA_SHOTS.hero;
    return {
      scene: {
        version: 1,
        name: layout.name || '余烬孤港 · 3D 地编场景',
        style: 'celestial-ink',
        ambientColor: moodCfg.ambientColor,
        fogColor: moodCfg.fogColor,
        camera: {
          position: [...shot.pos],
          target: [...shot.target],
          fov: 38,
        },
        environment: {
          skyColor: moodCfg.skyColor,
          fogEnabled: true,
          fogDensity: mood === 'night' ? 0.008 : 0.0045,
          sunIntensity: moodCfg.sunIntensity,
          sunAngle: moodCfg.sunAngle,
        },
        entities,
      },
      lockedPaths,
    };
  }

  private buildPlacementsFromScene(): LevelPlacementItem[] {
    const scene = this.kernel?.getScene() ?? this.snapshot.scene;
    const placements: LevelPlacementItem[] = [];
    for (const ent of scene.entities) {
      if (ent.id === 'level_ocean_plane' || ent.kind !== 'glb') continue;
      const assetId =
        typeof ent.meta?.levelAssetId === 'string'
          ? ent.meta.levelAssetId
          : (ent.components?.LevelPlacement as { assetId?: string } | undefined)?.assetId;
      if (!assetId) continue;
      const x = Math.round(ent.position[0] * 100) / 100;
      const z = Math.round(ent.position[2] * 100) / 100;
      const hasFixedY = typeof ent.meta?.fixedY === 'number';
      const groundH = islandHeightAt(x, z);
      const yOff = Math.round((ent.position[1] - groundH) * 100) / 100;
      const sc = Math.round(((ent.scale[0] + ent.scale[1] + ent.scale[2]) / 3) * 100) / 100;
      placements.push({
        uid: ent.id,
        id: assetId,
        x,
        z,
        ...(hasFixedY ? { fixedY: Math.round(ent.position[1] * 100) / 100 } : { yOff }),
        rotY: Math.round(ent.rotation[1] * 1000) / 1000,
        ...(Math.abs(sc - 1) > 0.005 ? { scale: sc } : {}),
        zone: typeof ent.meta?.zone === 'string' ? ent.meta.zone : 'custom',
        ...(ent.locked ? { locked: true } : {}),
      });
    }
    return placements;
  }

  private postToLevelCraftViewport(payload: Record<string, unknown>): void {
    const win = this.levelCraftIframe?.contentWindow;
    if (!win) return;
    try {
      win.postMessage({ channel: 'orbis-level-craft', ...payload }, '*');
    } catch {
      // ignore cross-origin/unmounted races
    }
  }

  private pushCurrentLayoutToRealViewport(): void {
    if (!this.snapshot.levelLayout) return;
    const placements = this.kernel ? this.buildPlacementsFromScene() : this.snapshot.levelLayout.placements;
    this.postToLevelCraftViewport({
      type: 'syncLayout',
      layout: {
        ...this.snapshot.levelLayout,
        mood: this.snapshot.levelMood,
        placements,
      },
      mood: this.snapshot.levelMood,
      seed: this.snapshot.levelSeed,
    });
  }

  setLevelCraftIframe(el: HTMLIFrameElement | null): void {
    this.levelCraftIframe = el;
    if (!el) {
      if (this.snapshot.levelViewportReady) this.emitPatchOnly({ levelViewportReady: false });
      return;
    }
    if (!this.levelCraftMessageBound) {
      this.levelCraftMessageBound = true;
      window.addEventListener('message', (ev: MessageEvent) => {
        if (!this.levelCraftIframe || ev.source !== this.levelCraftIframe.contentWindow) return;
        const msg = ev.data as Record<string, unknown> | null;
        if (!msg || msg.channel !== 'orbis-level-craft') return;
        const type = String(msg.type ?? '');
        if (type === 'ready') {
          this.emitPatchOnly({ levelViewportReady: true });
          this.pushCurrentLayoutToRealViewport();
          this.postToLevelCraftViewport({ type: 'setGizmoMode', mode: this.snapshot.gizmoMode });
          this.postToLevelCraftViewport({ type: 'setTerrainSnap', enabled: this.snapshot.levelTerrainSnap });
          this.postToLevelCraftViewport({
            type: 'setDebugView',
            view: this.snapshot.levelDebugView,
            ao: this.snapshot.levelPostAo,
            bloom: this.snapshot.levelPostBloom,
            seed: this.snapshot.levelSeed,
            viewMode: this.snapshot.levelViewMode,
            biome: this.snapshot.levelBiomePreview,
          });
          if (this.snapshot.selectedEntity) {
            this.postToLevelCraftViewport({ type: 'selectPlacement', uid: this.snapshot.selectedEntity.id, focus: false });
          }
        } else if (type === 'selectionChanged') {
          const uid = typeof msg.uid === 'string' ? msg.uid : null;
          this.syncingFromUnifiedViewport = true;
          try {
            this.selectEntity(uid);
          } finally {
            this.syncingFromUnifiedViewport = false;
          }
        } else if (type === 'transformChanged' && typeof msg.uid === 'string') {
          const uid = msg.uid;
          const pos = Array.isArray(msg.position) && msg.position.length === 3 ? (msg.position as [number, number, number]) : null;
          const rotY = typeof msg.rotY === 'number' ? msg.rotY : 0;
          const sc = typeof msg.scale === 'number' ? msg.scale : 1;
          if (pos && this.kernel) {
            const existing = this.kernel.getScene().entities.find((e) => e.id === uid);
            if (existing) {
              this.syncingFromUnifiedViewport = true;
              try {
                this.kernel.execCommand('world.updateEntity', {
                  id: uid,
                  position: pos,
                  rotation: [existing.rotation[0], rotY, existing.rotation[2]],
                  scale: [sc, sc, sc],
                  meta: {
                    ...(existing.meta ?? {}),
                    ...(typeof msg.fixedY === 'number' ? { fixedY: msg.fixedY } : { yOff: msg.yOff }),
                  },
                });
              } finally {
                this.syncingFromUnifiedViewport = false;
              }
              if (!this.snapshot.levelDirty) this.emitPatchOnly({ levelDirty: true });
            }
          }
        } else if (type === 'deletePlacement' && typeof msg.uid === 'string') {
          const uid = msg.uid;
          if (this.kernel) {
            this.syncingFromUnifiedViewport = true;
            try {
              this.kernel.execCommand('world.deleteEntity', { id: uid });
            } finally {
              this.syncingFromUnifiedViewport = false;
            }
            this.emit({ levelDirty: true });
          }
        }
      });
    }
  }

  setLevelUseRealViewport(useReal: boolean): void {
    this.emit({ levelUseRealViewport: useReal });
    if (useReal && this.snapshot.projectRuntime?.kind === 'vite-app' && !this.snapshot.runtimeStatus?.running) {
      void this.ensureProjectRuntimeStarted();
    }
  }

  setLevelViewMode(viewMode: 'island' | 'biome', biome?: string): void {
    const nextBiome = biome ?? this.snapshot.levelBiomePreview;
    this.emit({ levelViewMode: viewMode, levelBiomePreview: nextBiome });
    this.postToLevelCraftViewport({
      type: 'setDebugView',
      viewMode,
      biome: nextBiome,
    });
  }

  setLevelDebugOptions(patch: {
    view?: 'final' | 'no-ink' | 'albedo' | 'lighting' | 'wireframe';
    ao?: boolean;
    bloom?: boolean;
    seed?: number;
  }): void {
    const nextView = patch.view ?? this.snapshot.levelDebugView;
    const nextAo = patch.ao ?? this.snapshot.levelPostAo;
    const nextBloom = patch.bloom ?? this.snapshot.levelPostBloom;
    const nextSeed = patch.seed ?? this.snapshot.levelSeed;
    this.emit({
      levelDebugView: nextView,
      levelPostAo: nextAo,
      levelPostBloom: nextBloom,
      levelSeed: nextSeed,
    });
    this.postToLevelCraftViewport({
      type: 'setDebugView',
      view: nextView,
      ao: nextAo,
      bloom: nextBloom,
      seed: nextSeed,
    });
  }

  private loadLevelCraftIntoViewport(
    layout: LevelLayoutDoc,
    palette: Array<{ id: string; name: string; category: string; file: string; externalPath: string }>,
    mood?: 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter',
  ): void {
    if (!this.kernel) return;
    const nextMood = mood ?? layout.mood ?? this.snapshot.levelMood;
    const built = this.buildLevelCraftScene(layout, this.snapshot.assets, palette, nextMood);
    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.loadScene(built.scene, built.lockedPaths);
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
    this.emit({
      stageMode: 'level-craft',
      levelLayout: layout,
      levelPalette: palette,
      levelMood: nextMood,
      levelDirty: false,
    });
    if (this.snapshot.levelUseRealViewport && this.snapshot.projectRuntime?.kind === 'vite-app') {
      if (!this.snapshot.runtimeStatus?.running) {
        void this.ensureProjectRuntimeStarted();
      }
      this.postToLevelCraftViewport({
        type: 'syncLayout',
        layout: { ...layout, mood: nextMood },
        mood: nextMood,
        seed: this.snapshot.levelSeed,
      });
    }
  }

  setStageMode(mode: 'single' | 'level-craft'): void {
    if (!this.kernel) return;
    if (mode === 'level-craft') {
      if (!this.snapshot.levelLayout) {
        toast.info('当前仓库尚未配置 assets/level-craft/island-layout.json');
        return;
      }
      this.loadLevelCraftIntoViewport(this.snapshot.levelLayout, this.snapshot.levelPalette, this.snapshot.levelMood);
      return;
    }
    const hero =
      this.snapshot.stagedAsset ??
      this.snapshot.assets.find((a) => a.kind === 'glb' && a.healthStatus === 'active') ??
      this.snapshot.assets.find((a) => a.kind === 'glb') ??
      null;
    const projectName =
      this.snapshot.projects.find((p) => p.id === this.snapshot.activeProjectId)?.name ?? 'Stage';
    const stageScene = this.buildCompanionStageScene(projectName, hero, this.snapshot.stageShowHumanScale);
    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
      if (hero) this.kernel.selectEntity('stage_hero_asset');
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
    this.emit({ stageMode: 'single', stagedAsset: hero });
  }

  setLevelCameraShot(shot: 'hero' | 'harbor' | 'plaza' | 'bluff' | 'aerial'): void {
    const cfg = LEVEL_CAMERA_SHOTS[shot];
    if (cfg && this.kernel) {
      this.kernel.setCameraPose(cfg.pos, cfg.target);
    }
    this.postToLevelCraftViewport({ type: 'setShot', shot });
  }

  setLevelMood(mood: 'morning' | 'afternoon' | 'dusk' | 'night' | 'winter'): void {
    const cfg = LEVEL_MOOD_PRESETS[mood];
    if (!cfg || !this.kernel) return;
    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.execCommand('world.setEnvironment', {
        skyColor: cfg.skyColor,
        fogEnabled: true,
        fogDensity: mood === 'night' ? 0.008 : 0.0045,
        sunIntensity: cfg.sunIntensity,
        sunAngle: cfg.sunAngle,
      });
      const ocean = this.kernel.getScene().entities.find((e) => e.id === 'level_ocean_plane');
      if (ocean) {
        this.kernel.execCommand('world.updateEntity', { id: 'level_ocean_plane', color: cfg.oceanColor });
      }
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
    this.emit({ levelMood: mood, levelDirty: true });
    this.postToLevelCraftViewport({ type: 'setMood', mood });
  }

  toggleLevelTerrainSnap(): void {
    const next = !this.snapshot.levelTerrainSnap;
    this.emit({ levelTerrainSnap: next });
    this.postToLevelCraftViewport({ type: 'setTerrainSnap', enabled: next });
  }

  spawnLevelAsset(assetId: string): void {
    if (!this.kernel) return;
    const palItem = this.snapshot.levelPalette.find((p) => p.id === assetId);
    const extPath = palItem ? `assets/models3d/env-v2/${palItem.file}` : `assets/models3d/env-v2/${assetId}.glb`;
    const asset = this.snapshot.assets.find(
      (a) =>
        a.kind === 'glb' &&
        (a.externalPath?.toLowerCase() === extPath.toLowerCase() ||
          a.externalPath?.toLowerCase().endsWith(`/${assetId.toLowerCase()}.glb`)),
    );
    if (!asset) {
      toast.warning(`未在已索引资产中找到 ${assetId}`);
      return;
    }
    const tgt = this.kernel.getCameraTarget();
    const x = Math.round((tgt[0] + (Math.random() - 0.5) * 2.5) * 100) / 100;
    const z = Math.round((tgt[2] + (Math.random() - 0.5) * 2.5) * 100) / 100;
    const y = Math.round((islandHeightAt(x, z) - 0.04) * 100) / 100;
    const uid = `plc_${Date.now().toString(36).slice(-5)}`;

    this.kernel.execCommand('world.spawnEntity', {
      id: uid,
      name: palItem?.name ? `${palItem.name} (${assetId})` : assetId,
      kind: 'glb',
      modelBlobRef: asset.blobRef,
      assetId: asset.id,
      position: [x, y, z],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: '#ffffff',
      meta: { levelUid: uid, levelAssetId: assetId, yOff: -0.04, zone: 'custom' },
      components: { LevelPlacement: { assetId, zone: 'custom', category: palItem?.category ?? 'prop', terrainSnap: true } },
    });
    this.kernel.selectEntity(uid);
    this.emit({ levelDirty: true });
    this.pushCurrentLayoutToRealViewport();
    this.postToLevelCraftViewport({ type: 'selectPlacement', uid, focus: true });
    toast.success(`已在岛屿添加「${palItem?.name || assetId}」（已自动贴合地形）`);
  }

  async scatterLevelBiome(
    preset: 'coastal_palms' | 'lush_forest' | 'meadow_shrubs' | 'camp_clutter',
    count: number,
    seed: number,
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('level.scatter', '正在执行生态泊松撒点…', async () => {
      const res = await daemon.scatterLevelBiome({ preset, count, seed, save: true });
      this.loadLevelCraftIntoViewport(res.layout, this.snapshot.levelPalette, this.snapshot.levelMood);
      toast.success(`生态撒点完成：新增 ${res.added.length} 件物件并已写入游戏仓`);
    });
  }

  async clearLevelScatter(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('level.scatter.clear', '正在清空撒点物件…', async () => {
      const res = await daemon.clearLevelScatter('scatter-');
      this.loadLevelCraftIntoViewport(res.layout, this.snapshot.levelPalette, this.snapshot.levelMood);
      toast.info(`已清空所有自动撒点物件（当前共 ${res.layout.placements.length} 件）`);
    });
  }

  async saveLevelCraftToRepo(): Promise<void> {
    if (!this.daemon || !this.kernel || !this.snapshot.levelLayout) return;
    const daemon = this.daemon;
    const placements = this.buildPlacementsFromScene();
    const nextDoc: LevelLayoutDoc = {
      ...this.snapshot.levelLayout,
      mood: this.snapshot.levelMood,
      updatedAt: new Date().toISOString(),
      placements,
    };
    await this.trackOp('level.save', '正在写回 assets/level-craft/island-layout.json…', async () => {
      const res = await daemon.saveLevelLayout(nextDoc);
      this.emit({ levelLayout: res.layout, levelDirty: false });
      this.postToLevelCraftViewport({ type: 'syncLayout', layout: res.layout, mood: this.snapshot.levelMood });
      toast.success(`已写回游戏仓（${res.layout.placements.length} 件物件）`, '刷新 /play/ 即可实时生效');
    });
  }

  async reloadLevelCraftFromRepo(): Promise<void> {
    if (!this.daemon) return;
    const [layoutRes, biomeRules] = await Promise.all([
      this.daemon.getLevelLayout().catch(() => ({ layout: null, palette: [] })),
      this.daemon.getBiomeRules().catch(() => null),
    ]);
    this.emit({ levelLayout: layoutRes.layout, levelPalette: layoutRes.palette, biomeRules });
    if (layoutRes.layout && this.snapshot.stageMode === 'level-craft') {
      this.loadLevelCraftIntoViewport(layoutRes.layout, layoutRes.palette, this.snapshot.levelMood);
      toast.info('已从游戏仓重新加载地编布局');
    }
  }

  async refreshLevelCraftMetadata(): Promise<void> {
    if (!this.daemon) return;
    const [layoutRes, biomeRules] = await Promise.all([
      this.daemon.getLevelLayout().catch(() => ({ layout: null, palette: [] })),
      this.daemon.getBiomeRules().catch(() => null),
    ]);
    this.emitPatchOnly({ levelLayout: layoutRes.layout, levelPalette: layoutRes.palette, biomeRules });
  }

  async updateBiomeRule(biome: string, patch: Partial<Omit<BiomeCraftRule, 'biome'>>): Promise<void> {
    if (!this.daemon) return;
    const res = await this.daemon.updateBiomeRule(biome, patch);
    this.emitPatchOnly({ biomeRules: res.doc });
    if (this.biomeReloadTimer !== null) window.clearTimeout(this.biomeReloadTimer);
    this.biomeReloadTimer = window.setTimeout(() => {
      this.biomeReloadTimer = null;
      this.postToLevelCraftViewport({ type: 'reloadBiomeRules', biome });
    }, 340);
  }

  toggleStageHumanScale(): void {
    const next = !this.snapshot.stageShowHumanScale;
    this.emit({ stageShowHumanScale: next });
    const delivId = this.snapshot.activeStageDeliverableId;
    if (delivId) {
      const deliv = this.snapshot.creativeWorkspace?.snapshot.deliverables.find((d) => d.id === delivId) ?? null;
      if (deliv) {
        this.loadDeliverableOnto3DStage(deliv, this.snapshot.stageLook, next);
      }
      return;
    }
    const stageNodeId = this.snapshot.activeStageNodeId;
    if (stageNodeId) {
      const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === stageNodeId) ?? null;
      if (node) {
        this.loadCanvasNodeOnto3DStage(node, this.snapshot.stageLook, next);
      }
      return;
    }
    if (this.snapshot.workspaceMode === 'companion-repo') {
      const hero = this.snapshot.stagedAsset;
      const projectName =
        this.snapshot.projects.find((p) => p.id === this.snapshot.activeProjectId)?.name ?? 'Stage';
      const stageScene = this.buildCompanionStageScene(projectName, hero, next);
      this.syncingFromUnifiedViewport = true;
      try {
        this.kernel?.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
        if (hero) this.kernel?.selectEntity('stage_hero_asset');
      } finally {
        this.syncingFromUnifiedViewport = false;
      }
    }
  }

  async attachRepository(repoPath: string, name?: string): Promise<void> {
    if (!this.daemon || !repoPath.trim()) return;
    const daemon = this.daemon;
    await this.trackOp('project.open', '正在原地挂载代码仓…', async () => {
      const attached = await daemon.attachRepository(repoPath.trim(), name?.trim() || undefined);
      try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
      toast.success(`已原地挂载代码仓「${attached.summary.name}」`, attached.summary.rootPath);
    });
  }

  async trashOrphanAsset(relPath: string): Promise<void> {
    if (!this.daemon || !relPath) return;
    const daemon = this.daemon;
    await this.trackOp('asset.trash', '移入 .orbis/trash/ …', async () => {
      const res = await daemon.trashExternalAssets([relPath]);
      await this.refreshAssets();
      if (res.trashed.length > 0) {
        toast.success('已安全移入 .orbis/trash/（可随时还原）', relPath);
      } else {
        toast.warning('未能移入回收站', relPath);
      }
    });
  }

  async restoreTrashedAsset(id: string): Promise<void> {
    if (!this.daemon || !id) return;
    const daemon = this.daemon;
    await this.trackOp('asset.restore', '正在还原资产…', async () => {
      const res = await daemon.restoreTrashedAsset(id);
      await this.refreshAssets();
      toast.success('已还原资产到原路径', res.restored.originalRelPath);
    });
  }

  async loadActiveProjectFiles(): Promise<void> {
    if (!this.daemon || !this.kernel) return;
    const { projects, active } = await this.daemon.listProjects();
    const workspaceMode: WorkspaceMode = active?.doc.workspaceMode ?? 'studio-project';
    this.entryScenePath = (active?.doc.entryScene ?? 'world/scene.json').replace(/\\/g, '/');
    const projectRuntime =
      active?.doc.runtime ?? (active?.doc.sections?.runtime as ProjectRuntimeConfig | undefined) ?? null;
    const nextProjectId = active?.summary.id ?? null;
    const switchedProject =
      this.snapshot.activeProjectId !== null && nextProjectId !== this.snapshot.activeProjectId;
    if (switchedProject && this.snapshot.inPlayMode) {
      this.execCommand('world.exitPlayMode', { keepParams: false });
    }
    this.emit({
      projects,
      activeProjectId: nextProjectId,
      workspaceMode,
      projectRuntime,
      ...(switchedProject
        ? {
            playBackgroundRunning: false,
            gamePendingUpdates: 0,
            gamePendingFiles: [],
            inspectArmed: false,
          }
        : {}),
    });

    // Load zero-copy & CAS asset index BEFORE loading scene so external GLB/texture blobRefs resolve immediately to /project-assets/*
    await this.refreshAssets();

    if (workspaceMode === 'companion-repo') {
      const [levelRes, biomeRules] = await Promise.all([
        this.daemon.getLevelLayout().catch(() => ({ layout: null, palette: [] })),
        this.daemon.getBiomeRules().catch(() => null),
      ]);
      const firstGlb =
        this.snapshot.assets.find((a) => a.kind === 'glb' && a.healthStatus === 'active') ??
        this.snapshot.assets.find((a) => a.kind === 'glb') ??
        null;
      this.emit({ stagedAsset: firstGlb, levelLayout: levelRes.layout, levelPalette: levelRes.palette, biomeRules });

      if (levelRes.layout && levelRes.layout.placements.length > 0) {
        // Default directly to the full 3D Island Level-Craft Workbench when a level layout exists!
        this.loadLevelCraftIntoViewport(levelRes.layout, levelRes.palette, levelRes.layout.mood);
      } else {
        // Fallback to Single-Asset Inspection Stage (展台)
        const stageScene = this.buildCompanionStageScene(
          active?.summary.name ?? 'Companion Repo',
          firstGlb,
          this.snapshot.stageShowHumanScale,
        );
        this.syncingFromUnifiedViewport = true;
        try {
          this.kernel.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
          if (firstGlb) this.kernel.selectEntity('stage_hero_asset');
        } finally {
          this.syncingFromUnifiedViewport = false;
        }
        this.emit({ stageMode: 'single' });
      }
    } else {
      try {
        const sceneFile = await this.daemon.readFile(this.entryScenePath);
        this.lastWrittenSceneJson = sceneFile.content;
        const scene = JSON.parse(sceneFile.content) as SceneDoc;
        this.kernel.loadScene(scene, active?.doc.lockedPaths ?? []);
      } catch {
        this.kernel.loadScene(FALLBACK_SCENE, active?.doc.lockedPaths ?? []);
      }
      this.emit({ stagedAsset: null });
    }

    const nextScriptPath = active?.doc.entryScript ?? 'scripts/plugins/gameplay.starter.ts';
    this.emit({ entryScriptPath: nextScriptPath, scriptPath: nextScriptPath });
    await this.refreshScriptFiles();
    await this.loadAndHotSwapScript();
    const [worldContext, daemonInfo, versionHistory, hubRes, editorsRes, procRes, domainsRes, devtoolsStatus, collabStatus, runtimeStatus, runtimeBuild] = await Promise.all([
      this.daemon.getContext(),
      this.daemon.getInfo(),
      this.daemon.getVersionHistory(30).catch(() => null),
      this.daemon.searchHub().catch(() => ({ items: [] })),
      this.daemon.listEditors().catch(() => ({ editors: [], capabilities: [], runs: [] })),
      this.daemon.listProcesses().catch(() => ({ processes: [] })),
      this.daemon.getDomains().catch(() => ({ domains: [], overrides: {} })),
      this.daemon.getDevtoolsStatus().catch(() => null),
      this.daemon.getCollabStatus().catch(() => null),
      this.daemon.getRuntimeStatus().catch(() => null),
      this.daemon.getBuildStatus().catch(() => null),
    ]);
    this.emit({
      worldContext,
      daemonInfo,
      versionHistory,
      hubItems: hubRes.items,
      customEditors: editorsRes.editors,
      editorCapabilities: editorsRes.capabilities,
      editorRuns: editorsRes.runs,
      processes: procRes.processes,
      domains: domainsRes.domains,
      devtoolsStatus,
      runtimeStatus,
      runtimeBuild,
      ...(collabStatus ? { collabStatus, collabSeq: Math.max(this.snapshot.collabSeq, collabStatus.room.seq) } : {}),
      pendingUserDeltas: [],
    });

    // If project uses Unified Real Viewport, start the managed Vite runtime automatically for Edit Mode!
    if (projectRuntime?.kind === 'vite-app' && projectRuntime.unifiedViewport && !runtimeStatus?.running) {
      void this.ensureProjectRuntimeStarted();
    }
    void this.refreshCreativeWorkspace();
    void this.refreshRepoLens('all');
  }

  async refreshProcesses(): Promise<void> {
    if (!this.daemon) return;
    const res = await this.daemon.listProcesses();
    this.emit({ processes: res.processes });
  }

  async refreshDomains(): Promise<void> {
    if (!this.daemon) return;
    const res = await this.daemon.getDomains().catch(() => ({ domains: [], overrides: {} }));
    this.emit({ domains: res.domains });
  }

  async updateDomainBalance(domainId: string, table: string, key: string, value: number | null): Promise<void> {
    if (!this.daemon) return;
    const res = await this.daemon.updateDomainBalance(domainId, table, key, value);
    await this.refreshDomains();
    if (res.pushedLive) {
      toast.success(`已写入覆写并 0ms 实时热推送到实机`, `${table}.${key} = ${value}`);
    } else if (value === null) {
      toast.info(`已恢复代码默认值`, `${table}.${key}`);
    } else {
      toast.success(`已保存数值覆写 (.orbis/balance-overrides.json)`, `${table}.${key} = ${value}`);
    }
  }

  async resetDomainBalance(domainId: string): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.resetDomainBalance(domainId);
    await this.refreshDomains();
    toast.info(`已重置 ${domainId} 域全部数值覆写`);
  }

  async runDomainTests(domainId: string): Promise<DomainTestRunResult | null> {
    if (!this.daemon) return null;
    const daemon = this.daemon;
    const res = await this.trackOp(`domain.test.${domainId}`, `正在运行 ${domainId} 单测 (Vitest)…`, async () => {
      return daemon.runDomainTests(domainId);
    });
    if (!res) return null;
    this.emit({
      domainTestResults: {
        ...this.snapshot.domainTestResults,
        [domainId]: res,
      },
    });
    if (res.ok) {
      toast.success(`${domainId} 单测通过 (${res.passed} passed · ${res.durationMs}ms)`);
    } else {
      toast.error(`${domainId} 单测失败 (${res.failed} failed)`);
    }
    return res;
  }

  async execDevtoolsCommand(
    op: string,
    args: Record<string, unknown> = {},
  ): Promise<{ ok: boolean; data?: unknown; msg?: string; error?: string; code?: string }> {
    if (!this.daemon) return { ok: false, error: 'Daemon offline' };
    const res = await this.daemon.execDevtoolsCommand(op, args);
    if (res.ok) {
      toast.success(`实机命令已执行: ${op}`, res.msg || '');
    } else {
      toast.error(`实机命令失败: ${op}`, res.error || res.msg || res.code || '');
    }
    return res;
  }

  async createGameplayProcess(rawIdea: string, title?: string): Promise<GameplayProcessCard | null> {
    if (!this.daemon || !rawIdea.trim()) return null;
    const created = await this.daemon.createProcess({ rawIdea: rawIdea.trim(), title });
    await this.refreshProcesses();
    toast.success(`已创建玩法想法卡「${created.title}」`);
    return created;
  }

  async answerProcessQuestions(
    id: string,
    opts: { answers?: Record<string, string>; acceptRecommended?: boolean },
  ): Promise<void> {
    if (!this.daemon) return;
    const updated = await this.daemon.answerProcessQuestions(id, opts);
    await this.refreshProcesses();
    if (updated.status === 'ready') {
      toast.success(`「${updated.title}」逻辑已通顺，可开始实现`);
    }
  }

  async toggleGameplayProcess(card: GameplayProcessCard, enabled: boolean): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.toggleProcess(card.id, enabled);
    // Actually disable/enable linked @orbisloom/vertecs runtime systems & plugins!
    for (const sysName of card.systemNames) {
      this.execCommand('world.setSystemEnabled', { name: sysName, enabled });
    }
    for (const pluginId of card.pluginIds) {
      this.execCommand('world.setSystemEnabled', { name: pluginId, enabled, isOwner: true });
    }
    await this.refreshProcesses();
    this.pushGameplayConfigToRuntime();
  }

  private pushGameplayConfigToRuntime(): void {
    if (!this.viteRuntimeIframe?.contentWindow) return;
    const processesMap: Record<string, { enabled: boolean; status: string; params: Record<string, number> }> = {};
    const flatParams: Record<string, number> = {};
    for (const card of this.snapshot.processes) {
      const pMap: Record<string, number> = {};
      for (const p of card.params) {
        pMap[p.key] = p.value;
        flatParams[p.key] = p.value;
      }
      processesMap[card.id] = { enabled: card.enabled, status: card.status, params: pMap };
    }
    this.postViteRuntimeMessage({
      type: 'orbis.play.gameplayConfigChanged',
      config: {
        schema: 'orbis-gameplay-config/v1',
        updatedAt: new Date().toISOString(),
        processes: processesMap,
        params: flatParams,
      },
    });
  }

  async updateProcessParam(card: GameplayProcessCard, paramKey: string, value: number): Promise<void> {
    if (!this.daemon) return;
    const nextParams: ProcessTunableParam[] = card.params.map((p) =>
      p.key === paramKey ? { ...p, value } : p,
    );
    const target = nextParams.find((p) => p.key === paramKey);
    if (target?.targetEntityId && target.targetComponent) {
      this.execCommand('world.updateComponent', {
        id: target.targetEntityId,
        component: target.targetComponent,
        data: { [paramKey]: value },
      });
    }
    await this.daemon.updateProcess(card.id, { params: nextParams });
    await this.refreshProcesses();
    this.pushGameplayConfigToRuntime();
  }

  async deleteGameplayProcess(id: string): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.deleteProcess(id);
    await this.refreshProcesses();
    toast.info('已删除玩法过程卡');
  }

  async refreshAssets(scanDropIn = false): Promise<void> {
    if (!this.daemon) return;
    if (scanDropIn) {
      const scan = await this.daemon.scanImportFolder('imports').catch(() => null);
      if (scan && scan.imported.length > 0) {
        toast.success(`Synced ${scan.imported.length} file(s) from imports/`);
      }
    }
    const [manifest, assetAudit, trashRes] = await Promise.all([
      this.daemon.getAssets(),
      this.daemon.getAssetAudit().catch(() => null),
      this.daemon.listAssetTrash().catch(() => ({ items: [] })),
    ]);
    const sharedAnimRefs = manifest.assets
      .filter((a) => a.kind === 'glb' && a.isActiveVersion && /anim/i.test(a.name))
      .map((a) => a.blobRef);
    this.kernel?.setSharedAnimBlobRefs(sharedAnimRefs);
    this.emit({ assets: manifest.assets, assetAudit, assetTrash: trashRes.items });
  }

  async refreshScriptFiles(): Promise<void> {
    if (!this.daemon) return;
    try {
      const res = await this.daemon.listFiles('scripts/');
      const files = res.files
        .map((f) => f.path)
        .filter((p) => /\.(ts|tsx|js)$/.test(p))
        .sort((a, b) => (a === this.snapshot.entryScriptPath ? -1 : b === this.snapshot.entryScriptPath ? 1 : a.localeCompare(b)));
      this.emit({ scriptFiles: files.length > 0 ? files : [this.snapshot.entryScriptPath] });
    } catch {
      // ignore
    }
  }

  async openScriptFile(relPath: string): Promise<void> {
    if (!this.daemon) return;
    try {
      const file = await this.daemon.readFile(relPath);
      this.emit({ scriptPath: relPath, scriptCode: file.content });
    } catch (err: unknown) {
      toast.error('Failed to open script', err instanceof Error ? err.message : String(err));
    }
  }

  async createScriptFile(relPath: string): Promise<void> {
    if (!this.daemon) return;
    const starter = `// ${relPath}\nexport function createModule() {\n  return {};\n}\n`;
    await this.daemon.writeFile(relPath, starter);
    await this.refreshScriptFiles();
    this.emit({ scriptPath: relPath, scriptCode: starter });
    toast.success(`Created ${relPath}`);
  }

  async loadAndHotSwapScript(): Promise<void> {
    if (!this.daemon || !this.kernel) return;
    try {
      const entry = this.snapshot.entryScriptPath;
      try {
        const file = await this.daemon.readFile(entry);
        if (this.snapshot.scriptPath === entry) {
          this.emit({ scriptCode: file.content });
        }
      } catch {
        // entry script optional
      }
      // Mount ALL independent slot plugins under scripts/plugins/*.ts (and legacy worldPlugin.ts if present)
      const slotRes = await this.daemon.listSlotBundles();
      for (const bundle of slotRes.slots) {
        if (bundle.code) {
          await this.kernel.hotSwapCompiledScript(bundle.code, bundle.hash, bundle.slot);
        }
      }
      if (slotRes.slots.length > 0) {
        this.emit({
          compileMessage: `Loaded ${slotRes.slots.length} slot plugin(s)`,
        });
      }
    } catch {
      // optional script
    }
  }

  setScriptCode(code: string): void {
    this.emit({ scriptCode: code });
  }

  async compileAndSwapScript(source: string, saveFirst: boolean, overridePath?: string): Promise<void> {
    if (!this.daemon || !this.kernel) {
      this.emit({ compileMessage: 'Local daemon required for esbuild hot-swap' });
      return;
    }
    const daemon = this.daemon;
    const kernel = this.kernel;
    const activePath = overridePath ?? this.snapshot.scriptPath;
    const activeSlot = derivePluginSlotFromPath(activePath);
    const targetPath = activeSlot ? activePath : this.snapshot.entryScriptPath;
    await this.trackOp('script.compile', saveFirst ? 'Saving & compiling slot…' : 'Compiling slot…', async () => {
      if (!overridePath) {
        this.emit({ scriptCode: source, compileMessage: 'Compiling…' });
      } else {
        this.emit({ compileMessage: 'Compiling…' });
      }
      if (saveFirst) {
        await daemon.writeFile(activePath, source);
      }
      const targetSource =
        activePath === targetPath
          ? source
          : (await daemon.readFile(targetPath)).content;
      const compiled = await daemon.compileSlot(targetPath, targetSource, {
        actorId: this.snapshot.localActor?.actorId ?? 'user:local',
      });
      if (!compiled.ok || !compiled.code) {
        const msg = `Compile/validate error: ${compiled.error ?? 'Unknown'}`;
        this.emit({ compileMessage: msg });
        if (saveFirst) toast.error('Script compile error', compiled.error);
        return;
      }
      const slotName = compiled.slot || derivePluginSlotFromPath(targetPath) || 'studio.userScript';
      const swapped = await kernel.hotSwapCompiledScript(compiled.code, compiled.hash ?? '', slotName);
      if (!swapped.ok) {
        const msg = `Swap error: ${swapped.error}`;
        this.emit({ compileMessage: msg });
        toast.error('Hot-swap failed', swapped.error);
      } else {
        const msg = `Hot-swapped ${slotName} in ${compiled.durationMs}ms (#${compiled.hash})`;
        this.emit({ compileMessage: msg, statusMessage: msg });
        if (saveFirst) toast.success('Slot hot-swapped', msg);
      }
    });
  }

  // ── CommandBus actions (with Per-Actor Undo + Multi-Window Collab Broadcast) ──
  execCommand(op: string, args: Record<string, unknown> = {}) {
    if (!this.kernel) return { ok: false, msg: 'Kernel not ready' };
    const actorId = this.snapshot.localActor?.actorId ?? 'user:local';
    const effectiveArgs = op === 'world.undo' && !args.source && !args.txId ? { ...args, source: actorId } : args;
    const txId = `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const res = this.kernel.execCommand(op, effectiveArgs, actorId, txId);
    if (!res.ok && res.msg) {
      toast.warning(res.msg);
    } else if (res.ok) {
      // Broadcast scene-mutating commands to peer windows via authoritative WebSocket RoomAuthority
      const shouldSync =
        !this.applyingRemoteCommand &&
        !this.snapshot.inPlayMode &&
        op.startsWith('world.') &&
        op !== 'world.enterPlayMode' &&
        op !== 'world.exitPlayMode' &&
        op !== 'world.setPlaying' &&
        op !== 'world.stepFrame' &&
        op !== 'world.focusEntity' &&
        op !== 'world.undo' &&
        op !== 'world.redo';
      if (shouldSync && this.daemon) {
        const createdId = (res.data as { entity?: { id?: string } } | undefined)?.entity?.id;
        const broadcastArgs =
          createdId &&
          !effectiveArgs.id &&
          (op === 'world.spawnEntity' || op === 'world.spawnGlb' || op === 'world.spawnDataEntity')
            ? { ...effectiveArgs, id: createdId }
            : effectiveArgs;
        this.daemon.sendCollabFrame({
          type: 'command.submit',
          txId,
          baseSeq: this.snapshot.collabSeq,
          commands: [{ op, args: broadcastArgs, txId }],
        });
      } else if (op === 'world.undo' && !this.applyingRemoteCommand && this.daemon) {
        // Propagate the concrete inverse command(s) executed by per-actor undo so peer viewports & Primary persist 100% in sync!
        const returnedInverse = (
          res.data as { undoneCommands?: Array<{ op: string; args: Record<string, unknown> }> } | undefined
        )?.undoneCommands;
        const inverseCmds: Array<{ op: string; args: Record<string, unknown>; txId: string }> = [];
        if (Array.isArray(returnedInverse) && returnedInverse.length > 0) {
          for (const cmd of returnedInverse) {
            inverseCmds.push({ op: cmd.op, args: cmd.args ?? {}, txId });
          }
        } else {
          const hist = this.kernel.game.commands.history;
          const undoneCount = Number((res.data as { undoneCount?: number } | undefined)?.undoneCount ?? 1);
          for (let i = hist.length - 1; i >= 0 && inverseCmds.length < undoneCount; i--) {
            const ev = hist[i];
            if (ev.cmd.isUndo && ev.result.ok) {
              inverseCmds.unshift({
                op: ev.cmd.op,
                args: (ev.cmd.args as Record<string, unknown>) ?? {},
                txId,
              });
            }
          }
        }
        if (inverseCmds.length > 0) {
          this.daemon.sendCollabFrame({
            type: 'command.submit',
            txId,
            baseSeq: this.snapshot.collabSeq,
            commands: inverseCmds,
          });
        }
      }
      // Forward live Edit-Mode transforms/environment updates into the Unified Real Viewport immediately!
      if (
        this.isUnifiedViewportActive() &&
        !this.syncingFromUnifiedViewport &&
        (op === 'world.updateEntity' ||
          op === 'world.setEnvironment' ||
          op === 'world.setLocked' ||
          op === 'world.focusEntity' ||
          op === 'world.deleteEntity')
      ) {
        void this.callViteRuntimeRpc('exec', { commands: [{ op, args: effectiveArgs }] }).catch(() => {});
      }
      const deltaSummary = summarizeManualUiDelta(op, args);
      if (deltaSummary) {
        const nextDeltas = [
          ...this.snapshot.pendingUserDeltas,
          {
            summary: deltaSummary,
            entityId: typeof args.id === 'string' ? args.id : undefined,
            at: new Date().toISOString(),
          },
        ].slice(-8);
        this.emit({ pendingUserDeltas: nextDeltas });
      }
    }
    return res;
  }

  async auditionSlotProposal(slot: string, proposalId: string): Promise<void> {
    if (!this.daemon) return;
    const res = await this.daemon.auditionSlotProposal(slot, proposalId);
    if (res.bundle && this.kernel) {
      await this.kernel.hotSwapCompiledScript(res.bundle.code, res.bundle.hash, res.bundle.slot);
      toast.success(`Swapped "${slot}" -> ${res.bundle.proposalLabel ?? proposalId} (0ms)`);
    }
  }

  async adoptSlotProposal(slot: string, proposalId: string): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.adoptSlotProposal(slot, proposalId);
    await this.refreshScriptFiles();
    toast.success(`Adopted proposal into scripts/plugins/${slot}.ts`);
  }

  async enableLanInvite(): Promise<string | null> {
    if (!this.daemon) return null;
    const res = await this.daemon.enableLanInvite();
    const status = await this.daemon.getCollabStatus().catch(() => null);
    if (status) this.emit({ collabStatus: status });
    const lanBase = res.room.lanUrls[0] ?? this.daemon.baseUrl;
    const inviteUrl = `${window.location.origin}${window.location.pathname}?daemon=${encodeURIComponent(lanBase)}&token=${encodeURIComponent(res.room.inviteToken ?? this.daemon.token)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success('LAN room active — invite link copied!');
    } catch {
      toast.success('LAN room active', inviteUrl);
    }
    return inviteUrl;
  }

  private async persistLockedPaths(lockedPaths: string[]): Promise<void> {
    if (!this.daemon) return;
    try {
      const file = await this.daemon.readFile('orbis.project.json');
      const doc = JSON.parse(file.content) as { lockedPaths?: string[] };
      doc.lockedPaths = lockedPaths;
      await this.daemon.writeFile('orbis.project.json', JSON.stringify(doc, null, 2));
    } catch {
      // ignore transient persist failure
    }
  }

  setGizmoMode(mode: TransformGizmoMode): void {
    this.kernel?.setGizmoMode(mode);
    this.emit({ gizmoMode: mode });
    this.postToLevelCraftViewport({ type: 'setGizmoMode', mode });
  }

  setGizmoSnap(enabled: boolean): void {
    this.kernel?.setGizmoSnap(enabled);
    this.emit({ gizmoSnap: enabled });
  }

  focusSelectedEntity(): void {
    const sel = this.snapshot.selectedEntity;
    if (!sel || sel.kind === 'data') return;
    this.execCommand('world.focusEntity', { id: sel.id });
    this.postToLevelCraftViewport({ type: 'selectPlacement', uid: sel.id, focus: true });
  }

  snapSelectedToGround(): void {
    const sel = this.snapshot.selectedEntity;
    if (!sel || sel.kind === 'data') return;
    if (this.kernel) {
      this.kernel.snapEntityToGround(sel.id);
    } else {
      this.execCommand('world.snapToGround', { id: sel.id });
    }
  }

  reparentEntity(id: string, parentId?: string): void {
    if (this.kernel) {
      this.kernel.reparentEntityKeepWorld(id, parentId);
    } else {
      this.execCommand('world.setParent', { id, parentId, keepWorldTransform: true });
    }
  }

  private buildEntityDrillPath(entityId: string): DrillPath {
    const entities = this.kernel?.getScene().entities ?? this.snapshot.scene.entities;
    const byId = new Map(entities.map((e) => [e.id, e]));
    const chain: DrillPath = [];
    const seen = new Set<string>();
    let cur: string | undefined = entityId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const ent = byId.get(cur);
      if (!ent) break;
      chain.unshift({ kind: 'entity', id: ent.id, label: ent.name });
      cur = ent.parentId;
    }
    return [{ kind: 'world', id: 'world', label: 'World' }, ...chain];
  }

  selectEntity(entityId: string | null): void {
    this.kernel?.selectEntity(entityId);
    if (!this.syncingFromUnifiedViewport && this.snapshot.stageMode === 'level-craft' && this.snapshot.levelUseRealViewport) {
      this.postToLevelCraftViewport({ type: 'selectPlacement', uid: entityId, focus: false });
    }
    if (this.isUnifiedViewportActive() && !this.syncingFromUnifiedViewport) {
      void this.callViteRuntimeRpc('exec', {
        commands: [{ op: 'studio.select', args: { id: entityId } }],
      }).catch(() => {});
    }
    this.daemon?.sendCollabFrame({
      type: 'presence.update',
      selectedEntityId: entityId,
      focusPath: entityId ? `entities.${entityId}` : 'world',
    });
    if (!entityId) {
      if (!this.snapshot.drilledEntityId) {
        this.emit({ drillPath: [{ kind: 'world', id: 'world', label: 'World' }] });
      }
      return;
    }
    this.emit({ drillPath: this.buildEntityDrillPath(entityId) });
  }

  drillIntoEntity(entityId: string): void {
    this.kernel?.selectEntity(entityId);
    this.kernel?.setDrillScopeEntity(entityId);
    this.emit({
      drilledEntityId: entityId,
      drillPath: this.buildEntityDrillPath(entityId),
    });
  }

  drillToComponent(entityId: string, componentKey: string): void {
    this.kernel?.selectEntity(entityId);
    this.emit({
      drillPath: [
        ...this.buildEntityDrillPath(entityId),
        { kind: 'component', id: componentKey, label: componentKey },
      ],
    });
  }

  drillToWorldGen(): void {
    this.kernel?.setDrillScopeEntity(null);
    this.emit({
      drilledEntityId: null,
      drillPath: [
        { kind: 'world', id: 'world', label: 'World' },
        { kind: 'worldgen', id: 'worldGen', label: 'World Generator' },
      ],
    });
  }

  drillToEnvironment(): void {
    this.kernel?.setDrillScopeEntity(null);
    this.emit({
      drilledEntityId: null,
      drillPath: [
        { kind: 'world', id: 'world', label: 'World' },
        { kind: 'environment', id: 'environment', label: 'Environment' },
      ],
    });
  }

  drillToIndex(index: number): void {
    const next = this.snapshot.drillPath.slice(0, Math.max(1, index + 1));
    const tail = next[next.length - 1];
    if (next.length === 1) {
      this.kernel?.setDrillScopeEntity(null);
      this.kernel?.selectEntity(null);
      this.emit({ drillPath: next, drilledEntityId: null });
      return;
    }
    if (tail?.kind === 'entity') {
      const nextDrilled = this.snapshot.drilledEntityId ? tail.id : null;
      this.kernel?.setDrillScopeEntity(nextDrilled);
      this.kernel?.selectEntity(tail.id);
      this.emit({ drillPath: next, drilledEntityId: nextDrilled });
      return;
    }
    this.emit({ drillPath: next });
  }

  drillUp(): boolean {
    if (this.snapshot.drilledEntityId && this.snapshot.drillPath.length === 2) {
      // Stepping out of a top-level drilled entity returns to World overview
      this.kernel?.setDrillScopeEntity(null);
      this.emit({
        drilledEntityId: null,
        drillPath: [{ kind: 'world', id: 'world', label: 'World' }],
      });
      return true;
    }
    if (this.snapshot.drillPath.length <= 1) return false;
    this.drillToIndex(this.snapshot.drillPath.length - 2);
    return true;
  }

  spawnChildPrimitive(parentId: string, primitive: PrimitiveKind = 'box'): void {
    this.execCommand('world.spawnEntity', {
      name: `${primitive[0].toUpperCase()}${primitive.slice(1)} Part`,
      primitive,
      parentId,
      position: [0, 1.0, 0],
      scale: [0.5, 0.5, 0.5],
      color: '#a78bfa',
    });
  }

  private findUnobstructedSpawnPos(): [number, number, number] {
    const entities = (this.kernel?.getScene().entities ?? this.snapshot.scene.entities).filter(
      (e) => e.kind !== 'data' && !e.locked && e.id !== 'ground_disc',
    );
    const isClear = (x: number, z: number): boolean =>
      entities.every((e) => Math.hypot(e.position[0] - x, e.position[2] - z) >= 1.7);

    if (isClear(0, 0)) return [0, 0, 0];
    for (let ring = 1; ring <= 6; ring++) {
      const r = ring * 2.1;
      const steps = ring * 6;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = Math.round(Math.cos(a) * r * 10) / 10;
        const z = Math.round(Math.sin(a) * r * 10) / 10;
        if (isClear(x, z)) return [x, 0, z];
      }
    }
    return [2.2, 0, 2.2];
  }

  async importAndSpawnGlbFile(
    file: File,
    opts: { position?: [number, number, number]; parentId?: string } = {},
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('asset.importGlb', `Importing ${file.name}…`, async () => {
      await toast.promise(
        (async () => {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          const created = await daemon.importAsset({
            name: file.name.replace(/\.[^.]+$/, ''),
            kind: 'glb',
            mimeType: 'model/gltf-binary',
            ext: 'glb',
            dataBase64: btoa(binary),
          });
          await this.refreshAssets();
          this.execCommand('world.spawnGlb', {
            name: created.name,
            blobRef: created.blobRef,
            assetId: created.id,
            parentId: opts.parentId,
            position: opts.position ?? this.findUnobstructedSpawnPos(),
          });
          return created;
        })(),
        {
          loading: `Importing 3D model “${file.name}”…`,
          success: (created) => `Placed 3D model “${created.name}”`,
        },
      );
    });
  }

  async handleViewportFileDrop(file: File, clientX: number, clientY: number): Promise<void> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      const pos = this.kernel?.screenToGroundPoint(clientX, clientY) ?? [0, 0, 0];
      await this.importAndSpawnGlbFile(file, {
        position: pos,
        parentId: this.snapshot.drilledEntityId ?? undefined,
      });
      return;
    }
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(lower)) {
      if (!this.daemon) return;
      const daemon = this.daemon;
      await this.trackOp('asset.dropImage', `Importing ${file.name}…`, async () => {
        await toast.promise(
          (async () => {
            const buf = await file.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
            const created = await daemon.importAsset({
              name: file.name.replace(/\.[^.]+$/, ''),
              kind: 'image',
              mimeType: file.type || 'image/png',
              ext: file.name.split('.').pop() || 'png',
              dataBase64: btoa(binary),
            });
            await this.refreshAssets();
            const hitId = this.kernel?.pickEntityAtClient(clientX, clientY) ?? this.snapshot.selectedEntity?.id;
            if (hitId) {
              this.execCommand('world.applyTexture', { id: hitId, blobRef: created.blobRef });
              return { name: created.name, applied: true };
            }
            return { name: created.name, applied: false };
          })(),
          {
            loading: `Importing texture “${file.name}”…`,
            success: (r) => (r.applied ? `Applied texture “${r.name}”` : `Imported texture “${r.name}”`),
          },
        );
      });
    }
  }

  enterPlaySandbox(): void {
    const alreadyWarmInBg =
      this.snapshot.playBackgroundRunning &&
      this.snapshot.projectRuntime?.kind === 'vite-app' &&
      Boolean(this.snapshot.runtimeStatus?.running) &&
      !this.snapshot.runtimeStatus?.error;

    this.emitPatchOnly({
      playBackgroundRunning: true,
      activeStageDeliverableId: null,
      activeStageNodeId: null,
      activeLoopSandboxNodeId: null,
    });
    if (!this.snapshot.inPlayMode) {
      this.execCommand('world.enterPlayMode', {});
    }

    if (this.snapshot.projectRuntime?.kind === 'vite-app' && this.daemon) {
      // Pause edit-canvas simulation while full Vite game runtime is mounted
      this.execCommand('world.setPlaying', { playing: false });
      if (alreadyWarmInBg) {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => this.viteRuntimeIframe?.contentWindow?.focus());
        }
        return;
      }
      if (this.isUnifiedViewportActive()) {
        this.postViteRuntimeMessage({ type: 'orbis.play.setMode', mode: 'play' });
        return;
      }
      toast.info('正在启动游戏运行环境…', this.snapshot.projectRuntime.entryPath ?? '/');
      void this.ensureProjectRuntimeStarted();
      return;
    }
    if (this.snapshot.workspaceMode === 'companion-repo' && this.daemon) {
      this.execCommand('world.setPlaying', { playing: false });
      void this.daemon
        .getRuntimeStatus()
        .then((runtimeStatus) => this.emitPatchOnly({ runtimeStatus }))
        .catch(() => {});
      return;
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.kernel?.resize());
    }
  }

  /**
   * Switches the foreground view back to the Creative Canvas while keeping the live game
   * running seamlessly in the background (`playBackgroundRunning = true`).
   */
  switchToCanvasFromPlay(): void {
    if (this.snapshot.inspectArmed) {
      this.emitPatchOnly({ inspectArmed: false });
      void this.daemon?.armRuntimeInspect(false).catch(() => {});
    }
    this.viteRuntimeIframe?.blur();
    if (this.snapshot.inPlayMode) {
      this.execCommand('world.exitPlayMode', { keepParams: true });
    }
    this.emitPatchOnly({
      playBackgroundRunning: true,
      activeStageDeliverableId: null,
      activeStageNodeId: null,
    });
  }

  /**
   * Explicitly stops & unmounts the background/foreground Play session.
   */
  stopBackgroundPlay(): void {
    if (this.snapshot.inspectArmed) {
      void this.daemon?.armRuntimeInspect(false).catch(() => {});
    }
    this.viteRuntimeIframe?.blur();
    this.emitPatchOnly({
      playBackgroundRunning: false,
      inspectArmed: false,
      gamePendingUpdates: 0,
      gamePendingFiles: [],
    });
    if (this.isUnifiedViewportActive()) {
      this.postViteRuntimeMessage({ type: 'orbis.play.setMode', mode: 'edit' });
    }
    if (this.snapshot.inPlayMode) {
      this.execCommand('world.exitPlayMode', { keepParams: false });
    }
  }

  async ensureProjectRuntimeStarted(): Promise<RuntimeServerStatus | null> {
    if (!this.daemon) return null;
    const daemon = this.daemon;
    return (
      (await this.trackOp('runtime.start', '正在启动游戏运行环境…', async () => {
        const status = await daemon.startRuntime();
        this.emit({ runtimeStatus: status });
        if (status.error) {
          toast.error('游戏运行环境启动失败', status.error);
        } else if (status.entryUrl) {
          toast.success('游戏运行环境已就绪', status.entryUrl);
        }
        return status;
      })) ?? null
    );
  }

  async buildProjectRuntime(): Promise<RuntimeBuildResult | null> {
    if (!this.daemon) return null;
    const daemon = this.daemon;
    return (
      (await this.trackOp('runtime.build', '正在编译生产游戏包…', async () => {
        toast.info('开始编译独立生产游戏包…', '正在执行 Vite Production Build + 注入最新玩法/场景配置');
        const built = await daemon.buildRuntime();
        this.emit({ runtimeBuild: built });
        if (built.ok) {
          const mb = (built.totalBytes / (1024 * 1024)).toFixed(1);
          const sec = (built.durationMs / 1000).toFixed(1);
          toast.success(
            `编译成功 (${sec}s · ${built.fileCount} 文件 · ${mb} MB)`,
            built.previewUrl ?? built.outDir ?? '',
          );
        } else {
          toast.error('编译构建失败', built.error ?? 'Unknown build error');
        }
        return built;
      })) ?? null
    );
  }

  exitPlaySandbox(keepParams = false): void {
    if (this.isUnifiedViewportActive()) {
      this.postViteRuntimeMessage({ type: 'orbis.play.setMode', mode: 'edit' });
    }
    this.execCommand('world.exitPlayMode', { keepParams });
  }

  spawnDataEntity(name = 'World State'): void {
    this.execCommand('world.spawnDataEntity', {
      name,
      components: {
        Config: { difficulty: 1, enabled: true, theme: '#8b5cf6' },
      },
    });
    toast.success(`Created Data Entity “${name}”`);
  }

  rollWorldGenSeed(): void {
    const seed = Math.floor(10000 + Math.random() * 89999);
    this.execCommand('world.setWorldGen', { enabled: true, seed });
    toast.info(`WorldGen seed rolled to #${seed}`);
  }

  // ── Asset Full Lifecycle actions ───────────────────────────────────────────
  async importLocalAssetFile(
    file: File,
    opts?: { groupId?: string; variantKey?: string; name?: string },
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('asset.import', `Importing ${file.name}…`, async () => {
      await toast.promise(
        (async () => {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          const dataBase64 = btoa(binary);
          const created = await daemon.importAsset({
            name: opts?.name?.trim() || file.name.replace(/\.[^.]+$/, ''),
            mimeType: file.type || undefined,
            ext: file.name.includes('.') ? file.name.split('.').pop() : undefined,
            dataBase64,
            groupId: opts?.groupId,
            variantKey: opts?.variantKey,
          });
          await this.refreshAssets();
          return created;
        })(),
        {
          loading: `Importing “${file.name}”…`,
          success: (created) => ({ title: `Imported “${created.name}”`, description: `v${created.version}` }),
        },
      );
    });
  }

  async importLocalAssetFiles(
    files: File[],
    opts?: { groupId?: string; variantKey?: string; name?: string },
  ): Promise<void> {
    for (const file of files) {
      await this.importLocalAssetFile(file, opts);
    }
  }

  async updateAssetMetadata(
    id: string,
    patch: { name?: string; tags?: string[]; locked?: boolean },
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`asset.update:${id}`, 'Updating asset…', async () => {
      await daemon.updateAsset(id, patch);
      await this.refreshAssets();
    });
  }

  async gcAssets(dryRun = true): Promise<{
    dryRun: boolean;
    scannedBlobs: number;
    protectedBlobs: number;
    orphanBlobs: string[];
    freedBytes: number;
  } | null> {
    if (!this.daemon) return null;
    const daemon = this.daemon;
    let out: {
      dryRun: boolean;
      scannedBlobs: number;
      protectedBlobs: number;
      orphanBlobs: string[];
      freedBytes: number;
    } | null = null;
    await this.trackOp('asset.gc', dryRun ? 'Scanning CAS cache…' : 'Cleaning CAS cache…', async () => {
      out = await daemon.gcAssets(dryRun);
      if (!dryRun && out) {
        toast.success(`Cleaned ${out.orphanBlobs.length} orphan blob(s)`);
      }
    });
    return out;
  }

  placeAssetInScene(asset: { id: string; name: string; kind: string; blobRef: string }): void {
    if (asset.kind === 'glb') {
      this.execCommand('world.spawnGlb', {
        name: asset.name,
        blobRef: asset.blobRef,
        assetId: asset.id,
        position: this.findUnobstructedSpawnPos(),
      });
      toast.success(`Placed “${asset.name}” in scene`);
    }
  }

  applyAssetTextureToSelected(asset: { name: string; blobRef: string }): void {
    const sel = this.snapshot.selectedEntity;
    if (!sel || sel.kind === 'data') return;
    this.execCommand('world.applyTexture', { id: sel.id, blobRef: asset.blobRef });
    toast.success(`Applied “${asset.name}” to “${sel.name}”`);
  }

  assetBlobUrl(ref: BlobRef): string {
    return this.blobUrl(ref) ?? '';
  }

  async forkAsset(id: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`asset.fork:${id}`, 'Forking asset…', async () => {
      await toast.promise(
        (async () => {
          const forked = await daemon.forkAsset(id);
          await this.refreshAssets();
          return forked;
        })(),
        {
          loading: 'Forking asset copy…',
          success: (forked) => ({ title: `Forked “${forked.name}”`, description: 'Independent copy ready to edit' }),
        },
      );
    });
  }

  async activateAssetVersion(id: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`asset.activate:${id}`, 'Switching asset version…', async () => {
      const res = await daemon.activateAssetVersion(id);
      try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
      toast.success(`Activated v${res.asset.version}`, `${res.updatedEntityIds.length} entity updated`);
    });
  }

  async deleteAsset(id: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`asset.delete:${id}`, 'Deleting asset…', async () => {
      try {
        await daemon.deleteAsset(id);
        await this.refreshAssets();
        toast.info('Deleted asset');
      } catch (err: unknown) {
        toast.warning('Delete blocked', err instanceof Error ? err.message : String(err));
      }
    });
  }

  // ── Version Timeline & Parallel Variants ───────────────────────────────────
  async refreshVersionHistory(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('version.refresh', 'Loading history…', async () => {
      const versionHistory = await daemon.getVersionHistory(30);
      this.emit({ versionHistory });
    });
  }

  async createVersionSnapshot(message: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('version.snapshot', 'Saving snapshot…', async () => {
      await toast.promise(
        (async () => {
          const res = await daemon.createVersionSnapshot(message);
          await this.refreshVersionHistory();
          return res;
        })(),
        {
          loading: 'Creating Git × CAS snapshot…',
          success: (res) => ({
            title: res.created ? 'Snapshot saved' : 'Already up to date',
            description: res.snapshot?.message,
          }),
        },
      );
    });
  }

  async restoreVersion(ref: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`version.restore:${ref}`, 'Restoring snapshot…', async () => {
      await toast.promise(
        (async () => {
          const res = await daemon.restoreVersion(ref);
          try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
          return res;
        })(),
        {
          loading: 'Restoring project timeline…',
          success: (res) => ({ title: 'Timeline restored', description: res.snapshot.message }),
        },
      );
    });
  }

  async createVersionBranch(name: string): Promise<void> {
    if (!this.daemon || !name.trim()) return;
    const daemon = this.daemon;
    const trimmed = name.trim();
    await this.trackOp('version.branch.create', `Creating variant ${trimmed}…`, async () => {
      await toast.promise(
        (async () => {
          await daemon.createVersionBranch(trimmed);
          await this.refreshVersionHistory();
        })(),
        {
          loading: `Creating variant “${trimmed}”…`,
          success: `Created variant “${trimmed}”`,
        },
      );
    });
  }

  async switchVersionBranch(name: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`version.branch.switch:${name}`, `Switching to ${name}…`, async () => {
      await toast.promise(
        (async () => {
          await daemon.switchVersionBranch(name);
          try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
        })(),
        {
          loading: `Switching to variant “${name}”…`,
          success: `Switched to variant “${name}”`,
        },
      );
    });
  }

  // ── Personal Hub & Custom Editors ──────────────────────────────────────────
  async refreshHub(opts: { query?: string; kind?: HubItemKind } = {}): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('hub.refresh', 'Refreshing Hub…', async () => {
      const res = await daemon.searchHub(opts);
      this.emit({ hubItems: res.items });
    });
  }

  async saveToHub(kind: HubItemKind, sourceIdOrPath: string, name?: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`hub.save:${sourceIdOrPath}`, 'Saving to Hub…', async () => {
      await toast.promise(
        (async () => {
          const item = await daemon.saveToHub({ kind, sourceIdOrPath, name });
          await this.refreshHub();
          return item;
        })(),
        {
          loading: 'Saving to Personal Hub…',
          success: (item) => `Saved “${item.name}” to Personal Hub`,
        },
      );
    });
  }

  async installHubItem(id: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`hub.install:${id}`, 'Installing from Hub…', async () => {
      await toast.promise(
        (async () => {
          const res = await daemon.installFromHub(id);
          try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
          return res;
        })(),
        {
          loading: 'Installing item into project…',
          success: (res) => ({ title: `Installed “${res.item.name}”`, description: res.installedIdOrPath }),
        },
      );
    });
  }

  async deleteHubItem(id: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`hub.delete:${id}`, 'Removing Hub item…', async () => {
      await daemon.deleteHubItem(id);
      await this.refreshHub();
      toast.info('Removed item from Personal Hub');
    });
  }

  async refreshEditors(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('editors.refresh', 'Loading workshops…', async () => {
      const res = await daemon.listEditors();
      this.emit({
        customEditors: res.editors,
        editorCapabilities: res.capabilities,
        editorRuns: res.runs,
      });
    });
  }

  async createSampleCustomEditor(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('editors.createSample', 'Creating sample workshop…', async () => {
      const sample: CustomEditorPipeline = {
        id: 'prop_blueprint_workshop',
        name: 'Prop Blueprint Workshop',
        description: 'Formats a stylized prompt, pauses at a manual review gate, and saves a structured Forge blueprint.',
        targetKind: 'asset',
        exposedInputs: [
          { key: 'title', label: 'Prop Name', type: 'string', required: true, defaultValue: 'Harbor Beacon' },
          { key: 'style', label: 'Art Style', type: 'string', defaultValue: 'flotsam ink hand-painted' },
        ],
        nodes: [
          {
            id: 'craft_prompt',
            label: 'Craft Prompt',
            capabilityId: 'builtin.text_format',
            inputs: {
              template: 'Stylized 3D game prop: {{subject}}, {{style}}, clean silhouette, orthographic turnaround',
              subject: '$input.title',
              style: '$input.style',
            },
            mode: 'manual-gate',
          },
          {
            id: 'build_json',
            label: 'Compose Blueprint',
            capabilityId: 'builtin.json_compose',
            inputs: {
              title: '$input.title',
              prompt: '$craft_prompt.text',
            },
            mode: 'auto',
          },
          {
            id: 'save_file',
            label: 'Save to Forge',
            capabilityId: 'builtin.save_blueprint',
            inputs: {
              path: 'forge/workshop_prop.blueprint.json',
              data: '$build_json.json',
            },
            mode: 'auto',
          },
        ],
        outputBindings: {
          prompt: '$craft_prompt.text',
          filePath: '$save_file.filePath',
        },
        updatedAt: new Date().toISOString(),
      };
      await daemon.saveEditor(sample);
      await this.refreshEditors();
      toast.success('Created sample Custom Editor pipeline');
    });
  }

  private applyPublishedActionsToViewport(run: PipelineRunRecord): void {
    const actions = run.publishedActions ?? [];
    for (const act of actions) {
      if (act.target === 'entity.textureBlob' && act.entityId && typeof act.value === 'string') {
        this.execCommand('world.applyTexture', { id: act.entityId, blobRef: act.value });
      } else if (act.target === 'entity.modelBlobRef' && act.entityId && typeof act.value === 'string') {
        this.execCommand('world.updateEntity', { id: act.entityId, modelBlobRef: act.value });
      } else if (act.target === 'entity.component' && act.entityId && act.componentKey && act.value) {
        this.execCommand('world.updateComponent', {
          id: act.entityId,
          component: act.componentKey,
          data: act.value as Record<string, unknown>,
        });
      }
    }
  }

  async saveCustomEditor(pipeline: CustomEditorPipeline): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`editors.save:${pipeline.id}`, 'Saving workshop…', async () => {
      try {
        await daemon.saveEditor(pipeline);
        await this.refreshEditors();
        toast.success('Saved workshop pipeline', pipeline.name);
      } catch (err: unknown) {
        toast.error('DAG validation failed', err instanceof Error ? err.message : String(err));
      }
    });
  }

  async deleteCustomEditor(editorId: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`editors.delete:${editorId}`, 'Deleting workshop…', async () => {
      await daemon.deleteEditor(editorId);
      await this.refreshEditors();
      toast.info('Deleted workshop pipeline');
    });
  }

  async saveEditorCapability(capability: EditorCapability): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`editors.cap:${capability.id}`, 'Registering capability…', async () => {
      await daemon.saveCapability(capability);
      await this.refreshEditors();
      toast.success('Registered capability', capability.name);
    });
  }

  async setEditorToolTrusted(capabilityId: string, trusted: boolean): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`editors.trust:${capabilityId}`, 'Updating Trust Gate…', async () => {
      await daemon.setEditorToolTrusted(capabilityId, trusted);
      await this.refreshEditors();
      toast.info(trusted ? `Trusted CLI tool "${capabilityId}"` : `Revoked trust for "${capabilityId}"`);
    });
  }

  async runCustomEditor(
    editorId: string,
    inputs: Record<string, unknown>,
    targetEntityId?: string,
  ): Promise<PipelineRunRecord | null> {
    if (!this.daemon) return null;
    const daemon = this.daemon;
    const res = await this.trackOp(`editors.run:${editorId}`, 'Running pipeline…', async () => {
      const run = await daemon.runEditor(editorId, inputs, { targetEntityId });
      await this.refreshEditors();
      if (run.status === 'waiting_review') {
        toast.ai('Pipeline paused for review', `Approve node “${run.pausedNodeId}” to continue`);
      } else if (run.status === 'completed') {
        this.applyPublishedActionsToViewport(run);
        await this.refreshAssets();
        toast.success('Pipeline completed', run.editorName);
      } else if (run.status === 'failed') {
        toast.error('Pipeline failed', run.error);
      }
      return run;
    });
    return res ?? null;
  }

  async resumeCustomEditorRun(
    runId: string,
    decision: boolean | { approved: boolean; selectedCandidateIndex?: number; reason?: string },
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    const payload = typeof decision === 'boolean' ? { approved: decision } : decision;
    await this.trackOp(
      `editors.resume:${runId}`,
      payload.approved ? 'Approving pipeline…' : 'Rejecting pipeline…',
      async () => {
        const run = await daemon.resumeEditorRun(runId, payload);
        await this.refreshEditors();
        if (run.status === 'completed') {
          this.applyPublishedActionsToViewport(run);
          await this.refreshAssets();
          toast.success('Pipeline approved & completed');
        } else if (run.status === 'rejected') {
          toast.info('Pipeline rejected at gate');
        }
      },
    );
  }

  spawnPrimitive(primitive: PrimitiveKind): void {
    const x = Math.round((Math.random() * 4 - 2) * 10) / 10;
    const z = Math.round((Math.random() * 4 - 2) * 10) / 10;
    const count = this.snapshot.scene.entities.length + 1;
    const name = `${primitive[0].toUpperCase()}${primitive.slice(1)} ${count}`;
    this.execCommand('world.spawnEntity', {
      name,
      primitive,
      position: [x, 1.0, z],
      color: '#38bdf8',
    });
    toast.success(`Spawned ${name}`);
  }

  duplicateEntity(ent: SceneEntityDef): void {
    const res = this.execCommand('world.duplicateEntity', { id: ent.id, includeChildren: true });
    if (res.ok) toast.success(`已复制 ${ent.name}`);
  }

  applyTextureToSelected(blobRef: BlobRef): void {
    const sel = this.snapshot.selectedEntity;
    if (!sel) {
      toast.warning('Select an unlocked entity first');
      return;
    }
    const res = this.execCommand('world.applyTexture', { id: sel.id, blobRef });
    if (res.ok) toast.success(`Applied texture to ${sel.name}`);
  }

  // ── Project management ─────────────────────────────────────────────────────
  async createProject(name: string): Promise<void> {
    if (!this.daemon || !name.trim()) return;
    const daemon = this.daemon;
    const trimmed = name.trim();
    await this.trackOp('project.create', `Creating ${trimmed}…`, async () => {
      await toast.promise(
        (async () => {
          await daemon.createProject(trimmed);
          try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
        })(),
        {
          loading: `Creating project “${trimmed}”…`,
          success: `Created project “${trimmed}”`,
        },
      );
    });
  }

  async openProject(idOrPath: string): Promise<void> {
    if (!this.daemon || !idOrPath) return;
    const daemon = this.daemon;
    await this.trackOp('project.open', 'Opening project…', async () => {
      await toast.promise(
        (async () => {
          await daemon.openProject(idOrPath);
          try {
        await this.loadActiveProjectFiles();
      } catch (loadErr: unknown) {
        const loadMsg = loadErr instanceof Error ? loadErr.message : String(loadErr);
        console.error('[OrbisLoom Studio] loadActiveProjectFiles error:', loadErr);
        this.emit({ statusMessage: `Connected (load warning: ${loadMsg})` });
      }
        })(),
        {
          loading: 'Loading project files & 3D scene…',
          success: 'Switched active project',
        },
      );
    });
  }

  async pickAndOpenFolder(): Promise<void> {
    if (!this.daemon) return;
    if (window.orbisDesktop) {
      const dir = await window.orbisDesktop.pickFolder();
      if (dir) {
        await this.openProject(dir);
      }
    }
  }

  // ── Media Provider / Lovart MCP actions ────────────────────────────────────
  async startMediaOAuth(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('media.oauth', 'Starting OAuth 2.1…', async () => {
      const providerId = this.snapshot.mediaProvider.id || 'lovart';
      const { authorizeUrl } = await daemon.startProviderOAuth(providerId);
      if (window.orbisDesktop) {
        await window.orbisDesktop.openExternal(authorizeUrl);
      } else {
        window.open(authorizeUrl, '_blank', 'noopener,noreferrer');
      }
      toast.ai('Opened OAuth 2.1 authorization in browser');
    });
  }

  async refreshMedia(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('media.refresh', 'Refreshing media models…', async () => {
      const [providersRes, modelsRes] = await Promise.all([
        daemon.listMediaProviders(true),
        daemon.listMediaModels(),
      ]);
      this.emit({
        mediaProvider: pickPrimaryProvider(providersRes.providers),
        mediaModels: modelsRes.models,
      });
      toast.info(`Refreshed ${modelsRes.models.length} models`);
    });
  }

  async disconnectMedia(): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('media.disconnect', 'Disconnecting provider…', async () => {
      const providerId = this.snapshot.mediaProvider.id || 'lovart';
      const mediaProvider = await daemon.disconnectProvider(providerId);
      this.emit({ mediaProvider });
      toast.info(`Disconnected ${mediaProvider.displayName}`);
    });
  }

  async saveMediaAkSk(ak: string, sk: string): Promise<void> {
    if (!this.daemon || !ak.trim() || !sk.trim()) return;
    const daemon = this.daemon;
    await this.trackOp('media.aksk', 'Saving credentials…', async () => {
      const providerId = this.snapshot.mediaProvider.id || 'lovart';
      const mediaProvider = await daemon.setProviderCredentials(providerId, {
        ak: ak.trim(),
        sk: sk.trim(),
      });
      this.emit({ mediaProvider });
      await this.refreshMedia();
      toast.success('Saved local AK:SK credentials');
    });
  }

  async generateMedia(opts: {
    kind: 'image' | 'video';
    prompt: string;
    model: string;
    aspectRatio: string;
    useViewportRef: boolean;
  }): Promise<void> {
    if (!this.daemon || !this.kernel) return;
    const daemon = this.daemon;
    const kernel = this.kernel;
    await this.trackOp('media.generate', `Submitting ${opts.kind} generation…`, async () => {
      const toastId = toast.loading(
        opts.useViewportRef ? 'Uploading 3D viewport & submitting…' : `Submitting to ${opts.model}…`,
      );
      try {
        let viewportBlobRef: BlobRef | undefined;
        if (opts.useViewportRef) {
          const snap = kernel.captureSnapshot();
          const b64 = snap.dataUrl.split(',')[1] ?? '';
          const blob = await daemon.putBlobBase64(b64, 'image/png', 'png');
          viewportBlobRef = blob.ref;
        }
        const provider = this.snapshot.mediaProvider.id || 'lovart';
        const job =
          opts.kind === 'video'
            ? await daemon.generateMediaVideo({
                provider,
                prompt: opts.prompt,
                model: opts.model,
                aspectRatio: opts.aspectRatio,
                firstFrame: viewportBlobRef,
              })
            : await daemon.generateMediaImage({
                provider,
                prompt: opts.prompt,
                model: opts.model,
                aspectRatio: opts.aspectRatio,
                count: 1,
                references: viewportBlobRef ? [viewportBlobRef] : undefined,
              });
        const nextJobs = [job, ...this.snapshot.mediaJobs.filter((j) => j.jobId !== job.jobId)];
        this.emit({ mediaJobs: nextJobs, statusMessage: `Generation job ${job.jobId} submitted` });
        toast.update(toastId, {
          tone: 'ai',
          title: 'Generation queued',
          description: `${opts.model} · ${opts.aspectRatio}`,
          durationMs: 3400,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.update(toastId, {
          tone: 'error',
          title: 'Generation error',
          description: msg,
          durationMs: 5200,
        });
      }
    });
  }

  // ── Forge & Cast quick authoring ───────────────────────────────────────────
  async createSampleForgeBlueprint(): Promise<void> {
    await this.trackOp('forge.sample', 'Creating Forge blueprint…', async () => {
      const sample = {
        version: 1,
        id: 'lantern_post_v1',
        name: 'Harbor Lantern Post',
        coordSpace: 'yup',
        parts: [
          { id: 'post', op: 'carved_box', size: [0.22, 2.2, 0.22], center: [0, 1.1, 0] },
          { id: 'lantern', op: 'hanging_lantern', center: [0.5, 1.9, 0] },
        ],
      };
      if (this.daemon) {
        await this.daemon.writeFile('forge/lantern_post_v1.blueprint.json', JSON.stringify(sample, null, 2));
      }
      this.execCommand('world.spawnEntity', {
        name: 'Harbor Lantern Post',
        primitive: 'cylinder',
        position: [1.6, 1.1, 1.2],
        scale: [0.35, 2.2, 0.35],
        color: '#f59e0b',
      });
      toast.success('Saved forge/lantern_post_v1.blueprint.json');
    });
  }

  async createSampleCastActor(): Promise<void> {
    await this.trackOp('cast.sample', 'Creating Cast actor…', async () => {
      const actorDoc = {
        version: 1,
        id: 'navigator_cat',
        name: 'Navigator Captain',
        lockedPaths: [],
        sections: {
          voice: { flavor: 'feline', basePitchHz: 245, vibrato: 0.14 },
        },
      };
      if (this.daemon) {
        await this.daemon.writeFile('cast/navigator_cat.actor.json', JSON.stringify(actorDoc, null, 2));
      }
      this.execCommand('world.spawnEntity', {
        name: 'Navigator Captain',
        primitive: 'cone',
        position: [-1.4, 0.8, 1.4],
        scale: [0.65, 1.4, 0.65],
        color: '#a78bfa',
      });
      toast.success('Saved cast/navigator_cat.actor.json');
    });
  }

  // ── Agent MCP config ───────────────────────────────────────────────────────
  async installAgentConfig(tool: 'claude-code' | 'codex' | 'antigravity'): Promise<void> {
    if (!window.orbisDesktop) return;
    const bridge = window.orbisDesktop;
    await this.trackOp(`agent.install:${tool}`, `Installing ${tool} MCP…`, async () => {
      const res = await bridge.installAgentConfig(tool);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    });
  }

  clearPendingUserDeltas(): void {
    if (this.snapshot.pendingUserDeltas.length === 0) return;
    this.emitPatchOnly({ pendingUserDeltas: [] });
  }

  focusEntityById(id: string): void {
    this.selectEntity(id);
    this.execCommand('world.focusEntity', { id });
  }

  // ── W2: Five-Domain Runtime Inspect & @Mention Inbox Actions ───────────────
  async refreshMentions(notifyNewRuntime = false): Promise<void> {
    if (!this.daemon) return;
    try {
      const prevIds = new Set(this.snapshot.mentions.map((m) => m.mentionId));
      const res = await this.daemon.listMentions('open');
      const addedRuntime = notifyNewRuntime
        ? res.mentions.find(
            (m) =>
              !prevIds.has(m.mentionId) &&
              (m.sourceDomain === 'runtime_3d' || m.sourceDomain === 'runtime_ui'),
          )
        : undefined;
      this.emitPatchOnly({
        mentions: res.mentions,
        ...(addedRuntime ? { inspectArmed: false } : {}),
      });
      if (addedRuntime) {
        const ctxExt = (addedRuntime.extensions?.['orbisloom.context'] ?? {}) as { screenshotPath?: string };
        const base = formatMentionClipboardToken(addedRuntime);
        const token =
          typeof ctxExt.screenshotPath === 'string' && ctxExt.screenshotPath.trim()
            ? `${base} (截图: ${ctxExt.screenshotPath.trim()})`
            : base;
        void navigator.clipboard?.writeText(token).catch(() => {});
        toast.success(
          `已生成带截图批注 ${base}`,
          ctxExt.screenshotPath ? '批注与本地标注截图路径已一并复制，可直接粘贴给 Agent' : '批注引用已自动复制',
        );
      }
    } catch {
      // ignore transient error
    }
  }

  async submitMention(req: CreateMentionRequest): Promise<OrbisMentionEnvelope | null> {
    if (!this.daemon) {
      const id = `M${this.snapshot.mentions.length + 1}`;
      const slug = this.snapshot.activeCanvasSlug || 'default';
      const localEnv = normalizeAgentMentionEnvelope({
        schema: 'open-game.mention/v1',
        mentionId: id,
        status: 'open',
        createdAt: new Date().toISOString(),
        sourceDomain: req.sourceDomain,
        projectRef: { uri: `ogp://local/v1/${slug}/object/workspace` },
        target: {
          ref: {
            uri: req.targetUri ?? `ogp://local/v1/${slug}/node/${id.toLowerCase()}`,
            ...(req.subKey ? { subKey: req.subKey } : {}),
          },
          label: req.label,
          relatedRepoTargets: req.relatedRepoTargets ?? [],
          ...(req.picked3d ? { picked3d: req.picked3d } : {}),
          ...(req.pickedUi ? { pickedUi: req.pickedUi } : {}),
          ...(req.snapshotData ? { snapshotData: req.snapshotData } : {}),
        },
        userNote: req.userNote ?? '',
        extensions: {},
      }) as OrbisMentionEnvelope;
      const token = formatMentionClipboardToken(localEnv);
      this.emitPatchOnly({ mentions: [localEnv, ...this.snapshot.mentions] });
      void navigator.clipboard?.writeText(token).catch(() => {});
      toast.success(`已复制 ${token}`, '直接粘贴到外置 Coding Agent 即可读取完整上下文');
      return localEnv;
    }

    const daemon = this.daemon;
    let created: OrbisMentionEnvelope | null = null;
    await this.trackOp('mention.create', '发送 @Mention 到收件箱…', async () => {
      const res = await daemon.createMention(req);
      created = res.mention;
      void navigator.clipboard?.writeText(res.clipboardToken).catch(() => {});
      await this.refreshMentions();
      toast.success(
        `已复制 ${res.clipboardToken}`,
        '外置 Agent (Claude Code / Codex / Cursor / AGY) 已可通过 MCP 直接消费',
      );
    });
    return created;
  }

  async mentionCanvasNode(node: OrbisCanvasNode, userNote?: string): Promise<OrbisMentionEnvelope | null> {
    const slug = this.snapshot.activeCanvasSlug || 'default';
    const delivery = node.extensions?.['orbisloom.delivery'];
    return this.submitMention({
      sourceDomain: 'canvas_node',
      label: `${node.kind}:${node.title}`,
      targetUri: `ogp://local/v1/${slug}/node/${node.id}`,
      userNote: userNote?.trim() || undefined,
      relatedRepoTargets: delivery
        ? [{ repositoryId: delivery.targetRepoId, relativePath: delivery.repoRelPath }]
        : undefined,
      snapshotData: {
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        candidates: node.candidates ?? [],
        payload: node.payload,
      },
    });
  }

  async mentionStageViewport(userNote?: string): Promise<OrbisMentionEnvelope | null> {
    const stageNode = this.snapshot.activeStageNodeId
      ? this.snapshot.canvasSnapshot.nodes.find((n) => n.id === this.snapshot.activeStageNodeId) ?? null
      : null;
    const sel = this.snapshot.selectedEntity;
    const snap = this.kernel?.captureSnapshot();
    const camTarget = this.kernel?.getCameraTarget() ?? [0, 1.2, 0];
    const sceneCam = this.snapshot.scene.camera;
    const slug = this.snapshot.activeCanvasSlug || 'default';
    const label = stageNode ? stageNode.title : (sel?.name ?? '3D Stage Viewport');

    return this.submitMention({
      sourceDomain: 'stage_3d',
      label,
      targetUri: stageNode
        ? `ogp://local/v1/${slug}/node/${stageNode.id}`
        : sel
          ? `ogp://local/v1/${slug}/object/${sel.id}`
          : undefined,
      userNote: userNote?.trim() || undefined,
      stageLook: this.snapshot.stageLook,
      screenshotDataUrl: snap?.dataUrl,
      picked3d: {
        objectOrEntityId: sel?.id ?? stageNode?.id ?? 'stage_hero_asset',
        hitWorld: sel?.position ?? [0, 0, 0],
        cameraPose: {
          position: sceneCam?.position ?? [6.5, 4.8, 8.2],
          target: camTarget,
          fov: sceneCam?.fov ?? 42,
        },
      },
    });
  }

  async resolveMention(id: string, summary = '已由外置 Agent 处理'): Promise<void> {
    if (!this.daemon) {
      this.emitPatchOnly({ mentions: this.snapshot.mentions.filter((m) => m.mentionId !== id) });
      return;
    }
    await this.daemon.resolveMention(id, summary);
    await this.refreshMentions();
    toast.success(`已归档 @Mention (${id})`);
  }

  async dismissMention(id: string): Promise<void> {
    if (!this.daemon) {
      this.emitPatchOnly({ mentions: this.snapshot.mentions.filter((m) => m.mentionId !== id) });
      return;
    }
    await this.daemon.dismissMention(id);
    await this.refreshMentions();
  }

  async toggleLiveGameInspectArm(): Promise<void> {
    const next = !this.snapshot.inspectArmed;
    this.emitPatchOnly({ inspectArmed: next });
    if (this.daemon) {
      const res = await this.daemon.armRuntimeInspect(next).catch(() => ({ ok: false }));
      if (next) {
        if (res.ok) {
          toast.info('已进入画面拾取模式', '在游戏画面中单击任意 3D 对象或界面元素即可输入批注');
        } else {
          toast.warning('当前实机尚未完成探针连接', '请稍候片刻，或在游戏画面中按住 Ctrl + Alt + 左键点选');
        }
      }
    }
  }

  // ── W3–W5: Independent Process Canvas, Repo Lens, Stage & Gameplay Loop ────
  async refreshCanvasState(): Promise<void> {
    if (!this.daemon) return;
    try {
      const [snapRes, wsRes, mentionsRes] = await Promise.all([
        this.daemon.getCanvasSnapshot(),
        this.daemon.listCanvasWorkspaces(),
        this.daemon.listMentions('open').catch(() => ({ mentions: this.snapshot.mentions })),
      ]);
      this.emitPatchOnly({
        activeCanvasSlug: snapRes.activeSlug,
        canvasSnapshot: snapRes.snapshot,
        workshops: snapRes.workshops,
        canvasWorkspaces: wsRes.workspaces,
        mentions: mentionsRes.mentions,
      });
    } catch {
      // ignore
    }
  }

  async openCanvasWorkspace(slug: string, title?: string): Promise<void> {
    if (!this.daemon || !slug.trim()) return;
    const daemon = this.daemon;
    await this.trackOp('canvas.openWorkspace', `切换画布空间 ${slug}…`, async () => {
      const opened = await daemon.openCanvasWorkspace(slug.trim(), title);
      const wsRes = await daemon.listCanvasWorkspaces();
      this.emitPatchOnly({
        activeCanvasSlug: opened.activeSlug,
        canvasSnapshot: opened.snapshot,
        canvasWorkspaces: wsRes.workspaces,
        activeStageNodeId: null,
        activeLoopSandboxNodeId: null,
      });
      await this.refreshRepoLens().catch(() => {});
      toast.success(`已切换独立画布空间「${opened.activeSlug}」`, '零代码仓污染 (~/.orbisloom/workspaces/)');
    });
  }

  async bindCanvasRepository(localRootPath: string, name?: string, sharedVaultPath?: string): Promise<void> {
    if (!this.daemon || !localRootPath.trim()) return;
    const daemon = this.daemon;
    await this.trackOp('canvas.bindRepo', '绑定目标结果代码仓…', async () => {
      const summary = await daemon.bindCanvasRepository({
        localRootPath: localRootPath.trim(),
        name: name?.trim() || undefined,
        sharedVaultPath: sharedVaultPath?.trim() || undefined,
        engineKind: 'vertecs',
      });
      const wsRes = await daemon.listCanvasWorkspaces();
      this.emitPatchOnly({ canvasWorkspaces: wsRes.workspaces });
      await this.refreshRepoLens();
      toast.success(
        `已绑定结果代码仓 (${summary.repoBindings[summary.repoBindings.length - 1]?.name ?? 'Repo'})`,
        '只读透视已就绪 · 仅点击发布时才写入正式资产',
      );
    });
  }

  async pickAndBindCanvasRepository(): Promise<void> {
    if (window.orbisDesktop) {
      const folder = await window.orbisDesktop.pickFolder();
      if (folder) {
        await this.bindCanvasRepository(folder);
      }
    }
  }

  async refreshRepoLens(filter?: 'all' | RepoLensHealth): Promise<void> {
    if (!this.daemon) return;
    const nextFilter = filter ?? this.snapshot.repoLensFilter;
    this.emitPatchOnly({ repoLensFilter: nextFilter });
    try {
      const report = await this.daemon.getRepoLens(undefined, nextFilter);
      this.emitPatchOnly({ repoLens: report });
    } catch {
      this.emitPatchOnly({ repoLens: null });
    }
  }

  async pullRepoLensItemToCanvas(item: RepoLensItem): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`canvas.pull:${item.id}`, `拉入画布: ${item.label}…`, async () => {
      const res = await daemon.pullRepoItemToCanvas({
        repoId: item.repoId,
        id: item.id,
        kind: item.kind,
        label: item.label,
        relativePath: item.relativePath,
      });
      await this.refreshCanvasState();
      await this.refreshRepoLens();
      toast.success(`已将「${res.node.title}」拉入过程画布`);
    });
  }

  async applyCanvasOps(ops: WorkbenchCanvasOp[]): Promise<OrbisCanvasSnapshot | null> {
    if (ops.length === 0) return this.snapshot.canvasSnapshot;
    const actorId = this.snapshot.localActor?.actorId ?? 'user:creator';
    const operationId = `cop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    if (!this.daemon) {
      let nodes = [...this.snapshot.canvasSnapshot.nodes];
      let edges = [...this.snapshot.canvasSnapshot.edges];
      for (const op of ops) {
        if (op.op === 'canvas.nodes.create') {
          nodes.push(normalizeCanvasNode(op.node) as OrbisCanvasNode);
        } else if (op.op === 'canvas.nodes.update') {
          nodes = nodes.map((n) =>
            n.id === op.id
              ? ({
                  ...n,
                  ...op.patch,
                  payload: op.patch.payload ? { ...n.payload, ...op.patch.payload } : n.payload,
                  extensions: op.patch.extensions
                    ? ({ ...n.extensions, ...op.patch.extensions } as OrbisCanvasNode['extensions'])
                    : n.extensions,
                } as OrbisCanvasNode)
              : n,
          );
        } else if (op.op === 'canvas.nodes.remove') {
          nodes = nodes.filter((n) => n.id !== op.id);
          edges = edges.filter((e) => e.fromNode !== op.id && e.toNode !== op.id);
        } else if (op.op === 'canvas.edges.connect') {
          edges.push(op.edge as OrbisCanvasEdge);
        } else if (op.op === 'canvas.edges.disconnect') {
          edges = edges.filter((e) => e.id !== op.id);
        } else if (op.op === 'canvas.candidates.adopt') {
          nodes = nodes.map((n) => {
            if (n.id !== op.nodeId) return n;
            const target = n.candidates?.find((c) => c.candidateId === op.candidateId);
            if (!target) return n;
            return { ...n, status: 'adopted', contentRef: target.artifactRef };
          });
        }
      }
      const nextSnap: OrbisCanvasSnapshot = {
        ...this.snapshot.canvasSnapshot,
        revision: this.snapshot.canvasSnapshot.revision + 1,
        nodes,
        edges,
      };
      this.emitPatchOnly({ canvasSnapshot: nextSnap });
      return nextSnap;
    }

    const res = await this.daemon.applyCanvasMutations({
      operationId,
      canvasId: 'main',
      expectedRevision: this.snapshot.canvasSnapshot.revision,
      actorId,
      ops,
    });
    this.emitPatchOnly({ canvasSnapshot: res.snapshot });
    return res.snapshot;
  }

  async createCanvasNode(
    kind: CanvasNodeKind,
    opts: {
      x?: number;
      y?: number;
      title?: string;
      workshopId?: string;
      parentFrameId?: string;
      payload?: Record<string, unknown>;
    } = {},
  ): Promise<OrbisCanvasNode | null> {
    const id = `cn_${kind}_${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`;
    const existingCount = this.snapshot.canvasSnapshot.nodes.filter((n) => n.kind === kind).length;
    const baseOffset = existingCount * 36;
    const x = Math.round(opts.x ?? 120 + baseOffset);
    const y = Math.round(opts.y ?? 110 + baseOffset);

    let width = 280;
    let height = 190;
    let title = opts.title ?? '';
    let payload: Record<string, unknown> = { ...(opts.payload ?? {}) };

    if (kind === 'frame') {
      width = 760;
      height = 460;
      title = title || `分组区域 #${existingCount + 1}`;
      payload = { accent: '#38bdf8', ...payload };
    } else if (kind === 'reference') {
      width = 316;
      height = 215;
      title = title || '视觉参考与色板';
      payload = {
        moodNote: '浮游手绘深蓝墨线与暖陶瓦反差色阶',
        palette: ['#1E3A5F', '#C9643B', '#E8D8B9', '#3B7A57'],
        ...payload,
      };
    } else if (kind === 'note') {
      width = 308;
      height = 190;
      title = title || '设计便签';
      payload = { text: '记录美术比例、拆件细节或玩法想法…', ...payload };
    } else if (kind === 'task') {
      width = 316;
      height = 205;
      title = title || '待办事项';
      payload = {
        checklist: [
          { text: '核对 1.60m 角色门框比例', done: true },
          { text: '验证核心循环数值后生成代码', done: false },
        ],
        ...payload,
      };
    } else if (kind === 'workshop') {
      width = 324;
      height = 270;
      const ws =
        this.snapshot.workshops.find((w) => w.workshopId === opts.workshopId) ??
        this.snapshot.workshops[0];
      const defaultInputs: Record<string, unknown> = {};
      if (ws) {
        for (const inp of ws.exposedInputs) {
          if (inp.defaultValue !== undefined) defaultInputs[inp.name] = inp.defaultValue;
        }
      }
      title = title || (ws?.title ? ws.title.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]\s*/u, '') : '资产工坊');
      payload = {
        workshopId: ws?.workshopId ?? opts.workshopId ?? 'orbis.stylized-flora',
        category: ws?.category ?? '3d-modeling',
        inputs: defaultInputs,
        qaGates: ws?.qaGates ?? [],
        ...payload,
      };
    } else if (kind === 'asset') {
      width = 316;
      height = 235;
      title = title || `候选资产 #${existingCount + 1}`;
      payload = { assetKind: 'glb', targetRoute: 'shared_vault', ...payload };
    } else if (kind === 'gameplay') {
      width = 348;
      height = 285;
      const loopId = `loop_${Date.now().toString(36).slice(-4)}`;
      const loopTitle = title || '核心采集与交易循环';
      title = loopTitle;
      payload = {
        loopSpec: createStarterGameplayLoopSpec(loopId, loopTitle),
        targetDomainName: 'harbor-economy',
        ...payload,
      };
    }

    const node: OrbisCanvasNode = normalizeCanvasNode({
      id,
      kind,
      title,
      x,
      y,
      width,
      height,
      status: 'draft',
      parentFrameId: opts.parentFrameId,
      payload,
      extensions: {},
    });

    await this.applyCanvasOps([{ op: 'canvas.nodes.create', node }]);
    return node;
  }

  async seedStarterCanvasWorkflow(): Promise<void> {
    const frameId = `cn_frame_${Date.now().toString(36).slice(-4)}`;
    const refId = `cn_ref_${Date.now().toString(36).slice(-4)}`;
    const wsId = `cn_ws_${Date.now().toString(36).slice(-4)}`;
    const loopNodeId = `cn_loop_${Date.now().toString(36).slice(-4)}`;
    const floraWs = this.snapshot.workshops.find((w) => w.workshopId === 'orbis.stylized-flora');
    const floraDefaults: Record<string, unknown> = {
      speciesPreset: 'olive_oak',
      canopyStyle: 'clay_cloud',
      targetHeightM: 3.4,
      seed: 108,
    };
    if (floraWs) {
      for (const inp of floraWs.exposedInputs) {
        if (inp.defaultValue !== undefined) floraDefaults[inp.name] = inp.defaultValue;
      }
    }

    const cleanFloraTitle = floraWs?.title
      ? floraWs.title.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]\s*/u, '')
      : '风格化植物工坊';

    const ops: WorkbenchCanvasOp[] = [
      {
        op: 'canvas.nodes.create',
        node: normalizeCanvasNode({
          id: frameId,
          kind: 'frame',
          title: '港口生态与核心经济流程',
          x: 60,
          y: 60,
          width: 1260,
          height: 440,
          status: 'draft',
          payload: { accent: '#38bdf8' },
          extensions: {},
        }),
      },
      {
        op: 'canvas.nodes.create',
        node: normalizeCanvasNode({
          id: refId,
          kind: 'reference',
          title: '晨光粘土与深蓝墨线色板',
          x: 100,
          y: 132,
          width: 316,
          height: 215,
          parentFrameId: frameId,
          status: 'draft',
          payload: {
            moodNote: '叶团层次清晰、根部自然接地、避免高频碎噪点',
            palette: ['#1D3557', '#457B9D', '#588157', '#DDA15E'],
          },
          extensions: {},
        }),
      },
      {
        op: 'canvas.nodes.create',
        node: normalizeCanvasNode({
          id: wsId,
          kind: 'workshop',
          title: cleanFloraTitle,
          x: 500,
          y: 132,
          width: 324,
          height: 270,
          parentFrameId: frameId,
          status: 'draft',
          payload: {
            workshopId: 'orbis.stylized-flora',
            category: '3d-modeling',
            inputs: floraDefaults,
          },
          extensions: {},
        }),
      },
      {
        op: 'canvas.nodes.create',
        node: normalizeCanvasNode({
          id: loopNodeId,
          kind: 'gameplay',
          title: '港口采集与市集循环',
          x: 910,
          y: 132,
          width: 350,
          height: 285,
          parentFrameId: frameId,
          status: 'draft',
          payload: {
            loopSpec: createStarterGameplayLoopSpec('harbor_core_loop', '港口采集与市集循环'),
            targetDomainName: 'harbor-economy',
          },
          extensions: {},
        }),
      },
      {
        op: 'canvas.edges.connect',
        edge: {
          id: `ce_${Date.now().toString(36).slice(-5)}_1`,
          fromNode: refId,
          fromPort: 'out',
          toNode: wsId,
          toPort: 'refImage',
          kind: 'inspiration_ref',
          extensions: {},
        },
      },
      {
        op: 'canvas.edges.connect',
        edge: {
          id: `ce_${Date.now().toString(36).slice(-5)}_2`,
          fromNode: wsId,
          fromPort: 'out',
          toNode: loopNodeId,
          toPort: 'in',
          kind: 'workshop_output',
          extensions: {},
        },
      },
    ];
    await this.applyCanvasOps(ops);
    toast.success('已创建示例工作流');
  }

  async updateCanvasNode(nodeId: string, patch: Partial<OrbisCanvasNode>): Promise<void> {
    await this.applyCanvasOps([{ op: 'canvas.nodes.update', id: nodeId, patch }]);
  }

  async deleteCanvasNode(nodeId: string): Promise<void> {
    const patchState: Partial<StudioSnapshot> = {};
    if (this.snapshot.activeStageNodeId === nodeId) patchState.activeStageNodeId = null;
    if (this.snapshot.activeLoopSandboxNodeId === nodeId) patchState.activeLoopSandboxNodeId = null;
    if (Object.keys(patchState).length > 0) this.emitPatchOnly(patchState);
    await this.applyCanvasOps([{ op: 'canvas.nodes.remove', id: nodeId }]);
  }

  async connectCanvasNodes(input: {
    fromNode: string;
    fromPort: string;
    toNode: string;
    toPort: string;
    kind?: CanvasEdgeKind;
  }): Promise<void> {
    if (input.fromNode === input.toNode) return;
    const edge: OrbisCanvasEdge = {
      id: `ce_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      fromNode: input.fromNode,
      fromPort: input.fromPort || 'out',
      toNode: input.toNode,
      toPort: input.toPort || 'in',
      kind: input.kind ?? 'workshop_input',
      extensions: {},
    };
    await this.applyCanvasOps([{ op: 'canvas.edges.connect', edge }]);
  }

  async disconnectCanvasEdge(edgeId: string): Promise<void> {
    await this.applyCanvasOps([{ op: 'canvas.edges.disconnect', id: edgeId }]);
  }

  async undoCanvasMutation(): Promise<void> {
    if (!this.daemon) return;
    const actorId = this.snapshot.localActor?.actorId ?? 'user:creator';
    const res = await this.daemon.undoCanvas({ actorId });
    this.emitPatchOnly({ canvasSnapshot: res.snapshot });
    if (res.undoneOperationId) {
      toast.info('已撤销画布上一步操作');
    }
  }

  async runCanvasWorkshopNode(nodeId: string): Promise<void> {
    if (!this.daemon) {
      toast.warning('本地 Daemon 未连接 — 启动桌面端或本地守护进程即可运行工坊管线');
      return;
    }
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const workshopId = String(node.payload?.workshopId ?? 'orbis.stylized-flora');
    const inputs =
      node.payload?.inputs && typeof node.payload.inputs === 'object'
        ? (node.payload.inputs as Record<string, unknown>)
        : {};
    const daemon = this.daemon;

    await this.trackOp(`workshop.run:${nodeId}`, `运行工坊 ${node.title}…`, async () => {
      const receipt = await daemon.runWorkshop(workshopId, inputs, {
        sourceCanvasNodeId: nodeId,
      });
      await this.refreshCanvasState();
      const gateCount = Object.keys(receipt.qaReceipt.checks).length;
      toast.success(
        receipt.cached
          ? `命中确定性输入哈希缓存 (#${receipt.inputHash.slice(0, 8)})`
          : `工坊产物已生成并通过 ${gateCount}/${gateCount} 项质检门禁`,
        '候选资产卡已自动派生到画布（双击可进入 3D Stage 检视）',
      );
    });
  }

  async adoptCanvasCandidate(nodeId: string, candidateId: string): Promise<void> {
    await this.applyCanvasOps([{ op: 'canvas.candidates.adopt', nodeId, candidateId }]);
    toast.success('已设为钦定 (Adopted) 候选版本');
  }

  async publishCanvasNodesToRepo(
    nodeIds: string[],
    deliveryRoute: 'shared_vault' | 'game_local' = 'shared_vault',
  ): Promise<void> {
    if (!this.daemon || nodeIds.length === 0) return;
    const daemon = this.daemon;
    await this.trackOp('canvas.publish', '正在向结果代码仓正式发布资产…', async () => {
      try {
        const res = await daemon.publishCanvasToRepo({ nodeIds, deliveryRoute });
        await this.refreshCanvasState();
        await this.refreshRepoLens();
        if (res.receipts.length > 0) {
          const first = res.receipts[0];
          const routeLabel =
            deliveryRoute === 'shared_vault'
              ? 'L3 共享资产仓 (game-assets/shared + catalog.json)'
              : 'L4 游戏私有目录 (public/assets + assets.manifest.json)';
          toast.success(`成功发布 ${res.receipts.length} 件钦定资产 → ${routeLabel}`, first.writtenRelPath);
        } else {
          toast.warning('未找到可发布的 Adopted 候选资产');
        }
      } catch (err: unknown) {
        toast.error('发布入仓失败', err instanceof Error ? err.message : String(err));
      }
    });
  }

  // ── W5: Double-Click Canvas -> Stage Editor Drill-Down & Hot-Plug Look Bar ─
  drillIntoCanvasNode(nodeId: string): void {
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    if (node.kind === 'gameplay') {
      this.emitPatchOnly({ activeLoopSandboxNodeId: nodeId, activeStageNodeId: null });
      if (!this.snapshot.loopStepStates[nodeId]) {
        void this.stepCanvasGameplayLoop(nodeId, { reset: true });
      }
      if (!this.snapshot.loopTraces[nodeId]) {
        void this.simulateCanvasGameplayLoop(nodeId, { steps: 120, seed: 42 });
      }
      return;
    }

    if (node.kind === 'asset' || node.kind === 'workshop') {
      const preferredLook = node.extensions?.['orbisloom.stage']?.preferredLook ?? this.snapshot.stageLook;
      this.loadCanvasNodeOnto3DStage(node, preferredLook, this.snapshot.stageShowHumanScale);
      this.emitPatchOnly({
        activeStageNodeId: nodeId,
        activeLoopSandboxNodeId: null,
        stageLook: preferredLook,
      });
    }
  }

  returnToCanvas(): void {
    if (
      this.snapshot.activeStageNodeId ||
      this.snapshot.activeStageDeliverableId ||
      this.snapshot.activeLoopSandboxNodeId
    ) {
      this.emitPatchOnly({
        activeStageNodeId: null,
        activeStageDeliverableId: null,
        activeLoopSandboxNodeId: null,
      });
    }
  }

  setStageLook(look: StageLookPreset): void {
    this.emitPatchOnly({ stageLook: look });
    const delivId = this.snapshot.activeStageDeliverableId;
    if (delivId) {
      const deliv = this.snapshot.creativeWorkspace?.snapshot.deliverables.find((d) => d.id === delivId) ?? null;
      if (deliv) {
        this.loadDeliverableOnto3DStage(deliv, look, this.snapshot.stageShowHumanScale);
      }
      return;
    }
    const nodeId = this.snapshot.activeStageNodeId;
    const node = nodeId ? this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId) ?? null : null;
    if (node) {
      this.loadCanvasNodeOnto3DStage(node, look, this.snapshot.stageShowHumanScale);
      void this.updateCanvasNode(node.id, {
        extensions: {
          ...node.extensions,
          'orbisloom.stage': {
            ...(node.extensions?.['orbisloom.stage'] ?? { preferredLook: look }),
            preferredLook: look,
            showHumanScale: this.snapshot.stageShowHumanScale,
          },
        },
      });
    }
  }

  private loadCanvasNodeOnto3DStage(
    node: OrbisCanvasNode,
    look: StageLookPreset,
    showHumanScale: boolean,
  ): void {
    if (!this.kernel) return;
    const cands = node.candidates ?? [];
    const adoptedSha =
      node.contentRef?.sha256 ?? cands.find((c) => Boolean(c.artifactRef.sha256))?.artifactRef.sha256;
    const adoptedEntry =
      cands.find((c) => c.artifactRef.sha256 === adoptedSha) ?? cands[0];

    const lookPresets: Record<
      StageLookPreset,
      {
        style: StudioSurfaceStyle;
        sky: string;
        ambient: string;
        pedestal: string;
        sun: number;
        roughness: number;
        heroTint: string;
      }
    > = {
      clay: {
        style: 'celestial-ink',
        sky: '#e8dfd1',
        ambient: '#9c8c78',
        pedestal: '#cbbba4',
        sun: 2.35,
        roughness: 0.88,
        heroTint: '#fffaf2',
      },
      ink: {
        style: 'celestial-ink',
        sky: '#15263d',
        ambient: '#5c7a99',
        pedestal: '#1d324d',
        sun: 2.2,
        roughness: 0.62,
        heroTint: '#ffffff',
      },
      whitebox: {
        style: 'greybox',
        sky: '#1e293b',
        ambient: '#94a3b8',
        pedestal: '#334155',
        sun: 1.9,
        roughness: 0.95,
        heroTint: '#e2e8f0',
      },
      value3: {
        style: 'greybox',
        sky: '#111827',
        ambient: '#6b7280',
        pedestal: '#1f2937',
        sun: 2.6,
        roughness: 0.75,
        heroTint: '#d1d5db',
      },
    };
    const preset = lookPresets[look];

    const entities: SceneEntityDef[] = [
      {
        id: 'stage_pedestal',
        name: 'Stage 检视转盘',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [0, -0.1, 0],
        rotation: [0, 0, 0],
        scale: [8.0, 0.2, 8.0],
        color: preset.pedestal,
        metalness: 0.1,
        roughness: 0.9,
        locked: true,
        visible: true,
      },
      {
        id: 'scale_ref_human',
        name: '1.60m 角色比例尺',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [-2.2, 0.8, 0],
        rotation: [0, 0, 0],
        scale: [0.46, 1.6, 0.46],
        color: '#38bdf8',
        metalness: 0.08,
        roughness: 0.55,
        locked: true,
        visible: showHumanScale,
        components: {
          ScaleReference: { heightMeters: 1.6, label: 'Standard RPG Character (1.60m)' },
        },
      },
    ];

    if (adoptedSha && this.daemon) {
      entities.push({
        id: 'stage_hero_asset',
        name: `${node.title} (${adoptedEntry?.label ?? 'Adopted'})`,
        kind: 'glb',
        modelBlobRef: `canvas:sha256:${adoptedSha}` as BlobRef,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: preset.heroTint,
        metalness: 0.08,
        roughness: preset.roughness,
        visible: true,
        components: {
          CanvasAssetInspection: {
            canvasNodeId: node.id,
            candidateId: adoptedEntry?.candidateId ?? 'head',
            status: node.status,
            sha256Short: adoptedSha.slice(0, 12),
            lookPreset: look,
          },
        },
      });
    } else {
      entities.push({
        id: 'stage_hero_asset',
        name: `${node.title} (白盒体积占位)`,
        kind: 'primitive',
        primitive: 'box',
        position: [0, 1.1, 0],
        rotation: [0, 0.35, 0],
        scale: [1.8, 2.2, 1.8],
        color: preset.heroTint,
        metalness: 0.08,
        roughness: preset.roughness,
        visible: true,
      });
    }

    const stageScene: SceneDoc = {
      version: 1,
      name: `${node.title} · Stage (${look})`,
      style: preset.style,
      ambientColor: preset.ambient,
      fogColor: preset.sky,
      camera: {
        position: [5.8, 4.1, 7.2],
        target: [0, 1.25, 0],
        fov: 42,
      },
      environment: {
        skyColor: preset.sky,
        fogEnabled: false,
        fogDensity: 0.003,
        sunIntensity: preset.sun,
        sunAngle: 44,
      },
      entities,
    };

    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
      this.kernel.selectEntity('stage_hero_asset');
      this.kernel.resize();
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
  }

  // ── W4: Simulatable Gameplay Loop Sandbox Actions ──────────────────────────
  getNodeGameplayLoopSpec(node: OrbisCanvasNode): GameplayLoopSpec {
    if (node.payload?.loopSpec && typeof node.payload.loopSpec === 'object') {
      return normalizeGameplayLoopSpec(node.payload.loopSpec as Partial<GameplayLoopSpec>);
    }
    return createStarterGameplayLoopSpec(`loop_${node.id}`, node.title);
  }

  async stepCanvasGameplayLoop(
    nodeId: string,
    opts: { invokedActionId?: string; reset?: boolean; seed?: number; enabledModuleIds?: string[] } = {},
  ): Promise<void> {
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return;

    if (!this.daemon) {
      const spec = this.getNodeGameplayLoopSpec(node);
      const sim = new GameplayLoopSimulator(spec, {
        seed: opts.seed ?? 42,
        enabledModuleIds: opts.enabledModuleIds,
      });
      const prev = opts.reset ? null : this.snapshot.loopStepStates[nodeId];
      if (prev && !opts.reset) {
        const lastStep = sim.step(opts.invokedActionId);
        this.emitPatchOnly({
          loopStepStates: {
            ...this.snapshot.loopStepStates,
            [nodeId]: {
              tick: sim.getTick(),
              pools: sim.getPoolsSnapshot(),
              availableActionIds: sim.getAvailableManualActions().map((a) => a.id),
              lastStep,
            },
          },
        });
        return;
      }
      this.emitPatchOnly({
        loopStepStates: {
          ...this.snapshot.loopStepStates,
          [nodeId]: {
            tick: 0,
            pools: sim.getPoolsSnapshot(),
            availableActionIds: sim.getAvailableManualActions().map((a) => a.id),
            lastStep: null,
          },
        },
      });
      return;
    }

    const res = await this.daemon.stepGameplayLoop({
      nodeId,
      invokedActionId: opts.invokedActionId,
      reset: opts.reset,
      seed: opts.seed,
      enabledModuleIds: opts.enabledModuleIds,
    });
    this.emitPatchOnly({
      loopStepStates: {
        ...this.snapshot.loopStepStates,
        [nodeId]: res,
      },
    });
  }

  async simulateCanvasGameplayLoop(
    nodeId: string,
    opts: { steps?: number; seed?: number; enabledModuleIds?: string[] } = {},
  ): Promise<GameplayGoldenTrace | null> {
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    const steps = opts.steps ?? 150;
    const seed = opts.seed ?? 42;

    if (!this.daemon) {
      const spec = this.getNodeGameplayLoopSpec(node);
      const sim = new GameplayLoopSimulator(spec, {
        seed,
        enabledModuleIds: opts.enabledModuleIds,
      });
      const trace = sim.runPolicySimulation({ steps });
      this.emitPatchOnly({
        loopTraces: { ...this.snapshot.loopTraces, [nodeId]: trace },
      });
      return trace;
    }

    const trace = await this.daemon.simulateGameplayLoop({
      nodeId,
      steps,
      seed,
      enabledModuleIds: opts.enabledModuleIds,
    });
    this.emitPatchOnly({
      loopTraces: { ...this.snapshot.loopTraces, [nodeId]: trace },
    });
    return trace;
  }

  async toggleCanvasGameplayModule(nodeId: string, moduleId: string, enabled: boolean): Promise<void> {
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const spec = this.getNodeGameplayLoopSpec(node);
    const nextSpec: GameplayLoopSpec = {
      ...spec,
      modules: spec.modules.map((m) => (m.id === moduleId ? { ...m, enabledInSim: enabled } : m)),
    };
    await this.updateCanvasNode(nodeId, {
      payload: { ...node.payload, loopSpec: nextSpec },
    });
    const enabledModuleIds = nextSpec.modules.filter((m) => m.enabledInSim).map((m) => m.id);
    await this.stepCanvasGameplayLoop(nodeId, { reset: true, enabledModuleIds });
    await this.simulateCanvasGameplayLoop(nodeId, { steps: 150, seed: 42, enabledModuleIds });
  }

  async handoffCanvasGameplayLoop(nodeId: string, userNote?: string): Promise<void> {
    const node = this.snapshot.canvasSnapshot.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    if (!this.daemon) {
      const trace = await this.simulateCanvasGameplayLoop(nodeId, { steps: 120, seed: 42 });
      await this.submitMention({
        sourceDomain: 'canvas_node',
        label: node.title,
        userNote: userNote ?? '请按此玩法循环规格与黄金测试轨迹实现 ECS Domain 与 Vitest 单测',
        snapshotData: { loopSpec: this.getNodeGameplayLoopSpec(node), goldenTrace: trace },
      });
      return;
    }

    const daemon = this.daemon;
    await this.trackOp(`loop.handoff:${nodeId}`, '生成黄金轨迹并移交外置 Agent…', async () => {
      const targetDomainName =
        typeof node.payload?.targetDomainName === 'string' ? node.payload.targetDomainName : undefined;
      const res = await daemon.handoffGameplayLoop({
        nodeId,
        steps: 120,
        seed: 42,
        userNote,
        targetDomainName,
      });
      void navigator.clipboard?.writeText(res.clipboardToken).catch(() => {});
      this.emitPatchOnly({
        loopTraces: { ...this.snapshot.loopTraces, [nodeId]: res.trace },
      });
      await this.refreshMentions();
      toast.success(
        `已导出黄金轨迹并复制 ${res.clipboardToken}`,
        `可直接粘贴给 Coding Agent 实现 ${targetDomainName ?? 'gameplay'} 模块与确定性单测`,
      );
    });
  }

  // ── Creative OS `.creative/` Filesystem Kernel Actions ─────────────────────

  async refreshCreativeWorkspace(): Promise<void> {
    if (!this.daemon) return;
    try {
      const res = await this.daemon.getCreativeWorkspace();
      this.emitPatchOnly({
        creativeWorkspace: res,
        creativeAgentsMarkdown: res.agentsMarkdown,
        ...(res.workshops.length > 0 ? { workshops: res.workshops } : {}),
      });
    } catch {
      // keep previous snapshot on transient reload
    }
  }

  selectCreativeItem(id: string | null): void {
    this.emitPatchOnly({ selectedCreativeId: id });
  }

  copyCodeWorkspacePath(): void {
    const p = this.snapshot.creativeWorkspace?.codeWorkspacePath;
    if (!p) return;
    void navigator.clipboard?.writeText(p).catch(() => {});
    toast.success('已复制双根工作区路径 (.code-workspace)', `在 Cursor / Claude Code / VS Code 打开即可同时看见 .creative/ 与代码仓：${p}`);
  }

  async updateCreativeCharter(patch: UpdateCharterRequest): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('creative.charter', '正在保存北极星总纲…', async () => {
      await daemon.updateCreativeCharter(patch);
      await this.refreshCreativeWorkspace();
      toast.success('已保存项目总纲 (CHARTER.md)', 'AGENTS.md 全局上下文已同步更新');
    });
  }

  async createCreativeMilestone(input: CreateMilestoneRequest): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('creative.milestone', '正在创建里程碑…', async () => {
      await daemon.createCreativeMilestone(input);
      await this.refreshCreativeWorkspace();
      toast.success(`已创建里程碑「${input.title}」`);
    });
  }

  async createCreativeScratch(input: CreateScratchRequest): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('creative.scratch', '正在保存灵感便签…', async () => {
      const res = await daemon.createCreativeScratch(input);
      await this.refreshCreativeWorkspace();
      this.emitPatchOnly({ selectedCreativeId: `scratch:${res.item.id}` });
      toast.success(`已保存至灵感与参考「${res.item.title}」`);
    });
  }

  async deleteCreativeScratch(scratchId: string): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.deleteCreativeScratch(scratchId);
    if (this.snapshot.selectedCreativeId === `scratch:${scratchId}`) {
      this.emitPatchOnly({ selectedCreativeId: null });
    }
    await this.refreshCreativeWorkspace();
  }

  async promoteCreativeScratch(
    scratchId: string,
    input: Omit<PromoteScratchRequest, 'scratchId'>,
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`creative.promote:${scratchId}`, '正在转为正式交付项…', async () => {
      const res = await daemon.promoteCreativeScratch(scratchId, input);
      await this.refreshCreativeWorkspace();
      this.emitPatchOnly({ selectedCreativeId: `deliverable:${res.deliverable.id}` });
      toast.success(`已转为交付项「${res.deliverable.title}」`, `归属里程碑 ${res.deliverable.milestone}`);
    });
  }

  async createCreativeDeliverable(input: CreateDeliverableRequest): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp('creative.deliverable.create', '正在创建交付项…', async () => {
      const res = await daemon.createCreativeDeliverable(input);
      await this.refreshCreativeWorkspace();
      this.emitPatchOnly({ selectedCreativeId: `deliverable:${res.deliverable.id}` });
      toast.success(`已创建交付项「${res.deliverable.title}」`);
    });
  }

  async updateCreativeDeliverable(
    deliverableId: string,
    patch: UpdateDeliverableRequest,
  ): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.updateCreativeDeliverable(deliverableId, patch);
    await this.refreshCreativeWorkspace();
  }

  async toggleCreativeDod(deliverableId: string, index: number, done: boolean): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.toggleCreativeDod(deliverableId, index, done);
    await this.refreshCreativeWorkspace();
  }

  async copyDeliverableWorkOrder(deliverableId: string): Promise<void> {
    if (!this.daemon) return;
    try {
      const order = await this.daemon.buildCreativeWorkOrder(deliverableId, true);
      void navigator.clipboard?.writeText(order.promptMarkdown).catch(() => {});
      await this.refreshCreativeWorkspace();
      toast.success(
        `已复制「${order.title}」任务指令`,
        '已包含设计约束、验收标准与历史修订记录，可直接发送至 Coding Agent',
      );
    } catch (err: unknown) {
      toast.warning('暂时无法生成任务指令', err instanceof Error ? err.message : String(err));
    }
  }

  async runDeliverableWorkshop(
    deliverableId: string,
    opts?: { workshopId?: string; inputs?: Record<string, unknown> },
  ): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`creative.ws:${deliverableId}`, '正在运行工坊生成候选版本…', async () => {
      const res = await daemon.runCreativeDeliverableWorkshop(deliverableId, opts);
      await this.refreshCreativeWorkspace();
      if (res.summary.qaReceipt.passed) {
        toast.success('工坊生成并校验通过', res.summary.qaReceipt.summary ?? '已生成候选版本并更新为待验收');
      } else {
        toast.warning('工坊校验未通过', res.summary.qaReceipt.summary ?? '请根据校验结果调整参数后重试');
      }
      if (this.snapshot.activeStageDeliverableId === deliverableId) {
        const fresh = this.snapshot.creativeWorkspace?.snapshot.deliverables.find((d) => d.id === deliverableId);
        if (fresh) {
          this.loadDeliverableOnto3DStage(fresh, this.snapshot.stageLook, this.snapshot.stageShowHumanScale);
        }
      }
    });
  }

  async pushDeliverableSessionOverlay(deliverableId: string, targetKey?: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`creative.overlay:${deliverableId}`, '正在同步至实机预览…', async () => {
      const res = await daemon.pushCreativeDeliverableOverlay(deliverableId, {
        action: 'apply',
        targetKey,
      });
      if (res.ok) {
        toast.success('已同步至运行中实机预览', `目标挂点：${res.targetKey ?? deliverableId}（不影响代码库文件）`);
      } else {
        toast.info(
          '候选版本已就绪（当前未检测到连接中的实机窗口）',
          '启动实机运行后点击「实机预览」，即可在游戏内热替换查看效果',
        );
      }
    });
  }

  async rejectDeliverableWithNote(deliverableId: string, reason: string): Promise<void> {
    if (!this.daemon || !reason.trim()) return;
    const daemon = this.daemon;
    const screenshotDataUrl = this.snapshot.activeStageDeliverableId
      ? (this.kernel?.captureSnapshot()?.dataUrl ?? undefined)
      : undefined;
    await this.trackOp(`creative.reject:${deliverableId}`, '正在记录修改意见并生成批注…', async () => {
      const res = await daemon.rejectCreativeDeliverable(deliverableId, {
        reason: reason.trim(),
        createInboxTicket: true,
        screenshotDataUrl,
      });
      await this.refreshCreativeWorkspace();
      await this.refreshMentions();
      if (res.ticket) {
        const token = `@${res.ticket.id} [${res.deliverable.title}] ${reason.trim()}`;
        void navigator.clipboard?.writeText(token).catch(() => {});
        toast.success(`已退回修改并写入修订记录 (${token})`, '后续处理该交付项时将自动引用此条约束');
      }
    });
  }

  async signOffDeliverable(deliverableId: string): Promise<void> {
    if (!this.daemon) return;
    const daemon = this.daemon;
    await this.trackOp(`creative.signoff:${deliverableId}`, '正在确认定稿并归档入库…', async () => {
      const res = await daemon.signOffCreativeDeliverable(deliverableId);
      await this.refreshCreativeWorkspace();
      await this.refreshRepoLens();
      const targetDesc = res.result.publishedRepoPath
        ? `已同步定稿资产至 ${res.result.publishedRepoPath}`
        : '已在 AGENTS.md 标记为定稿基线';
      toast.success(`已确认定稿「${res.deliverable.title}」`, targetDesc);
    });
  }

  async resolveCreativeTicket(ticketId: string, summary: string): Promise<void> {
    if (!this.daemon) return;
    await this.daemon.resolveCreativeInboxTicket(ticketId, summary || '已确认解决', true);
    await this.refreshCreativeWorkspace();
  }

  async updateCreativeCardPosition(cardKey: string, rect: CreativeBoardCardLayout): Promise<void> {
    if (!this.daemon) return;
    const prev = this.snapshot.creativeWorkspace;
    if (prev) {
      this.emitPatchOnly({
        creativeWorkspace: {
          ...prev,
          snapshot: {
            ...prev.snapshot,
            layout: {
              ...prev.snapshot.layout,
              cards: {
                ...prev.snapshot.layout.cards,
                [cardKey]: rect,
              },
            },
          },
        },
      });
    }
    await this.daemon.updateCreativeLayout({ cards: { [cardKey]: rect } }).catch(() => {});
  }

  openDeliverable3DStage(deliverableId: string): void {
    const deliv = this.snapshot.creativeWorkspace?.snapshot.deliverables.find((d) => d.id === deliverableId);
    if (!deliv) return;
    const defaultLook: StageLookPreset =
      this.snapshot.creativeWorkspace?.snapshot.charter.craftLocks.look === 'ink' ? 'ink' : 'clay';
    this.loadDeliverableOnto3DStage(deliv, defaultLook, this.snapshot.stageShowHumanScale);
    this.emitPatchOnly({
      activeStageDeliverableId: deliverableId,
      activeStageNodeId: null,
      activeLoopSandboxNodeId: null,
      stageLook: defaultLook,
      selectedCreativeId: `deliverable:${deliverableId}`,
    });
  }

  private loadDeliverableOnto3DStage(
    deliv: DeliverableDoc,
    look: StageLookPreset,
    showHumanScale: boolean,
  ): void {
    if (!this.kernel) return;
    const lookPresets: Record<
      StageLookPreset,
      {
        style: StudioSurfaceStyle;
        sky: string;
        ambient: string;
        pedestal: string;
        sun: number;
        roughness: number;
        heroTint: string;
      }
    > = {
      clay: {
        style: 'celestial-ink',
        sky: '#e8dfd1',
        ambient: '#9c8c78',
        pedestal: '#cbbba4',
        sun: 2.35,
        roughness: 0.88,
        heroTint: '#fffaf2',
      },
      ink: {
        style: 'celestial-ink',
        sky: '#15263d',
        ambient: '#5c7a99',
        pedestal: '#1d324d',
        sun: 2.2,
        roughness: 0.62,
        heroTint: '#ffffff',
      },
      whitebox: {
        style: 'greybox',
        sky: '#1e293b',
        ambient: '#94a3b8',
        pedestal: '#334155',
        sun: 1.9,
        roughness: 0.95,
        heroTint: '#e2e8f0',
      },
      value3: {
        style: 'greybox',
        sky: '#111827',
        ambient: '#6b7280',
        pedestal: '#1f2937',
        sun: 2.6,
        roughness: 0.75,
        heroTint: '#d1d5db',
      },
    };
    const preset = lookPresets[look];

    const entities: SceneEntityDef[] = [
      {
        id: 'stage_pedestal',
        name: '3D 检视转盘',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [0, -0.1, 0],
        rotation: [0, 0, 0],
        scale: [8.5, 0.2, 8.5],
        color: preset.pedestal,
        metalness: 0.08,
        roughness: 0.9,
        locked: true,
        visible: true,
      },
      {
        id: 'scale_ref_human',
        name: '1.60m 角色比例尺',
        kind: 'primitive',
        primitive: 'cylinder',
        position: [-2.4, 0.8, 0],
        rotation: [0, 0, 0],
        scale: [0.46, 1.6, 0.46],
        color: '#38bdf8',
        metalness: 0.08,
        roughness: 0.55,
        locked: true,
        visible: showHumanScale,
      },
    ];

    if (deliv.adoptedArtifact && deliv.adoptedArtifact.endsWith('.glb')) {
      const cleanRel = deliv.adoptedArtifact.replace(/^artifacts\//, '');
      entities.push({
        id: 'stage_hero_asset',
        name: `${deliv.title} (${deliv.adoptedCandidateId ?? '最新候选'})`,
        kind: 'glb',
        modelBlobRef: `creative:artifact:${cleanRel}` as BlobRef,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: preset.heroTint,
        metalness: 0.08,
        roughness: preset.roughness,
        visible: true,
      });
    } else {
      entities.push({
        id: 'stage_hero_asset',
        name: `${deliv.title} (白盒体积预览 — 点击“生成候选”编译精模)`,
        kind: 'primitive',
        primitive: 'box',
        position: [0, 1.2, 0],
        rotation: [0, 0.3, 0],
        scale: [2.2, 2.4, 2.2],
        color: preset.heroTint,
        metalness: 0.08,
        roughness: preset.roughness,
        visible: true,
      });
    }

    const stageScene: SceneDoc = {
      version: 1,
      name: `${deliv.title} · 3D 展台`,
      style: preset.style,
      ambientColor: preset.ambient,
      fogColor: preset.sky,
      camera: {
        position: [6.4, 4.4, 7.6],
        target: [0, 1.4, 0],
        fov: 42,
      },
      environment: {
        skyColor: preset.sky,
        fogEnabled: false,
        fogDensity: 0.003,
        sunIntensity: preset.sun,
        sunAngle: 44,
      },
      entities,
    };

    this.syncingFromUnifiedViewport = true;
    try {
      this.kernel.loadScene(stageScene, ['entities.stage_pedestal', 'entities.scale_ref_human']);
      this.kernel.selectEntity('stage_hero_asset');
      this.kernel.resize();
    } finally {
      this.syncingFromUnifiedViewport = false;
    }
  }
}

function summarizeManualUiDelta(op: string, args: Record<string, unknown>): string | null {
  switch (op) {
    case 'world.updateEntity':
      return `Updated entity "${String(args.name ?? args.id ?? '')}"`;
    case 'world.spawnEntity':
      return `Spawned ${String(args.primitive ?? 'entity')} "${String(args.name ?? '')}"`;
    case 'world.deleteEntity':
      return `Deleted entity "${String(args.id ?? '')}"`;
    case 'world.setLocked':
      return `${args.locked ? 'Locked' : 'Unlocked'} entity "${String(args.id ?? '')}"`;
    case 'world.applyTexture':
      return `Applied texture ${String(args.blobRef ?? '')} to "${String(args.id ?? '')}"`;
    case 'world.setStyle':
      return `Switched surface style to "${String(args.style ?? '')}"`;
    default:
      return null;
  }
}

export const studioController = new StudioController();

export function useStudioSnapshot(): StudioSnapshot {
  return useSyncExternalStore(studioController.subscribe, studioController.getSnapshot);
}
