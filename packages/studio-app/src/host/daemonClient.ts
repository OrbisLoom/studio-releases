import type {
  AgentSetupSnippet,
  AssetAuditSummary,
  AssetEntryWithUsage,
  AssetKind,
  AssetTrashRecord,
  BiomeCraftRule,
  BiomeRulesDoc,
  BlobRef,
  BranchInfo,
  CanvasMutationEnvelope,
  CanvasWorkspaceSummary,
  CollabActor,
  CollabClientFrame,
  CollabCommandEntry,
  CollabDraggingTransform,
  CollabRoomInfo,
  CollabServerFrame,
  CollabSlotStateSummary,
  CollabStatusSnapshot,
  CompiledScriptResult,
  CreateDeliverableRequest,
  CreateMentionRequest,
  CreateMilestoneRequest,
  CreateScratchRequest,
  CreativeWorkspaceInfo,
  CustomEditorPipeline,
  DaemonInfo,
  DeliverableDoc,
  DerivedWorldContext,
  DevtoolsGameStatus,
  DomainAtlasEntry,
  DomainTestRunResult,
  EditorCapability,
  FileEntryInfo,
  GameplayGoldenTrace,
  GameplayGoldenTraceStep,
  GameplayProcessCard,
  HubItem,
  HubItemKind,
  InboxTicketDoc,
  LevelLayoutDoc,
  LevelPlacementItem,
  MediaJobRecord,
  MediaKind,
  MediaModelInfo,
  MediaModelSchema,
  MediaProviderStatus,
  OrbisCanvasNode,
  OrbisCanvasSnapshot,
  OrbisImageRequest,
  OrbisMentionEnvelope,
  OrbisProjectDoc,
  OrbisVideoRequest,
  PipelineRunRecord,
  ProcessQuestion,
  ProcessTunableParam,
  ProjectSummary,
  PromoteScratchRequest,
  PublishDeliveryReceipt,
  RejectDeliverableRequest,
  RepoLensHealth,
  RepoLensReport,
  RuntimeBuildResult,
  RuntimeServerStatus,
  ScopedWorkOrder,
  ScratchItemDoc,
  SemanticWorldDiff,
  SignOffDeliverableResult,
  SlotAuditionProposalSummary,
  SlotPluginBundle,
  StudioBridgeRpcRequest,
  StudioBridgeRpcResponse,
  UpdateCharterRequest,
  UpdateCreativeBoardLayoutRequest,
  UpdateDeliverableRequest,
  VersionHistoryResponse,
  VersionSnapshot,
  WorkshopManifest,
} from '@orbisloom/studio-protocol';

export interface WorkshopRunReceipt {
  runId: string;
  workshopId: string;
  status: 'completed' | 'waiting_gate' | 'failed';
  cached: boolean;
  inputHash: string;
  outputSha256: string;
  spawnedCanvasNodeId?: string;
  qaReceipt: {
    passed: boolean;
    checks: Record<string, { ok: boolean; detail: string }>;
  };
  createdAt: string;
}

export interface DesktopWindowState {
  platform: 'darwin' | 'win32' | 'linux';
  frameMode: 'custom' | 'native';
  maximized: boolean;
  fullScreen: boolean;
  focused: boolean;
}

export interface DesktopUpdateState {
  phase: 'idle' | 'checking' | 'downloading' | 'ready' | 'applying' | 'up-to-date' | 'error';
  layer: 'none' | 'payload-ota' | 'shell-installer';
  shellVersion: string;
  currentVersion: string;
  runtimeSource: 'builtin' | 'ota' | 'dev';
  availableVersion: string | null;
  downloadPercent: number | null;
  releaseNotes: string | null;
  lastCheckedAt: string | null;
  error: string | null;
}

export interface DesktopBridgeGlobal {
  platform?: 'darwin' | 'win32' | 'linux';
  getDaemonConfig: () => Promise<{ baseUrl: string; sessionToken: string }>;
  pickFolder: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  installAgentConfig: (tool: 'claude-code' | 'codex' | 'antigravity') => Promise<{ ok: boolean; path?: string; message: string }>;
  getWindowState?: () => Promise<DesktopWindowState>;
  minimizeWindow?: () => Promise<void>;
  toggleMaximizeWindow?: () => Promise<void>;
  closeWindow?: () => Promise<void>;
  setTheme?: (theme: 'dark' | 'light' | 'system') => Promise<void>;
  onWindowStateChange?: (listener: (state: DesktopWindowState) => void) => () => void;
  getUpdateState?: () => Promise<DesktopUpdateState | null>;
  checkForUpdates?: () => Promise<DesktopUpdateState | null>;
  applyUpdate?: () => Promise<{ ok: boolean; error?: string }>;
  onUpdateStateChange?: (listener: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    orbisDesktop?: DesktopBridgeGlobal;
  }
}

export interface StudioEventHandlers {
  onBridgeRpc: (req: StudioBridgeRpcRequest) => Promise<StudioBridgeRpcResponse>;
  onFsChange: (ev: { path: string; kind: string }) => void;
  onMediaJob: (job: MediaJobRecord) => void;
  onMediaAuth: (status: MediaProviderStatus) => void;
  onAgentActivity: (ev: { tool: string; summary: string; ok: boolean; timestamp: string }) => void;
  onContextUpdated: (ctx: DerivedWorldContext) => void;
  onVersionChanged?: () => void;
  onAssetsChanged?: () => void;
  onProcessesChanged?: () => void;
  onDomainsChanged?: () => void;
  onDevtoolsStatus?: (status: DevtoolsGameStatus) => void;
  onLevelChanged?: () => void;
  onEditorsChanged?: () => void;
  onProjectChanged?: (ev: { projectId: string; name?: string }) => void;
  onCollabWelcome?: (ev: {
    clientId: string;
    actor: CollabActor;
    isPrimaryViewport: boolean;
    status: CollabStatusSnapshot;
  }) => void;
  onCollabPresence?: (status: CollabStatusSnapshot) => void;
  onCollabEphemeral?: (ev: {
    actorId: string;
    displayName: string;
    color: string;
    draggingEntity?: CollabDraggingTransform | null;
  }) => void;
  onCollabCommandApplied?: (ev: {
    seq: number;
    txId: string;
    actorId: string;
    originClientId?: string;
    commands: CollabCommandEntry[];
  }) => void;
  onCollabCommandRejected?: (ev: {
    txId: string;
    code: string;
    message: string;
    currentSeq: number;
    conflictHolder?: string;
    conflictPath?: string;
  }) => void;
  onSlotSwapped?: (bundle: SlotPluginBundle) => void;
  onSlotProposals?: (ev: {
    slot: string;
    activeProposalId?: string;
    proposals: SlotAuditionProposalSummary[];
  }) => void;
  onConnectionChange: (connected: boolean) => void;
  onMentionsChanged?: () => void;
  onCanvasChanged?: () => void;
  onCreativeChanged?: () => void;
}

export class DaemonClient {
  readonly baseUrl: string;
  readonly token: string;
  readonly clientId: string;
  private sse: EventSource | null = null;
  private ws: WebSocket | null = null;
  private wsReconnectTimer: number | null = null;
  private wsClosing = false;

  constructor(baseUrl: string, token: string, clientId?: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token;
    this.clientId =
      clientId ||
      `cli_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.token}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data as T;
  }

  blobUrl(ref: BlobRef): string {
    const sha = ref.replace(/^blob:sha256:/, '');
    return `${this.baseUrl}/blobs/${sha}`;
  }

  projectAssetUrl(relPath: string): string {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const encoded = clean.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    return `${this.baseUrl}/project-assets/${encoded}`;
  }

  hubBlobUrl(ref: BlobRef): string {
    const sha = ref.replace(/^blob:sha256:/, '');
    return `${this.baseUrl}/hub-blobs/${sha}`;
  }

  connectEvents(handlers: StudioEventHandlers): void {
    this.disconnectEvents();
    this.wsClosing = false;
    const url = `${this.baseUrl}/api/events?token=${encodeURIComponent(this.token)}`;
    const es = new EventSource(url);
    this.sse = es;

    es.addEventListener('connected', () => handlers.onConnectionChange(true));
    es.onerror = () => handlers.onConnectionChange(false);

    es.addEventListener('slot.swapped', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { bundle?: SlotPluginBundle };
        if (parsed.bundle) handlers.onSlotSwapped?.(parsed.bundle);
      } catch {
        // ignore
      }
    });

    es.addEventListener('project.changed', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { projectId?: string; name?: string };
        if (parsed.projectId) handlers.onProjectChanged?.({ projectId: parsed.projectId, name: parsed.name });
      } catch {
        // ignore
      }
    });

    this.connectCollabSocket(handlers);

    es.addEventListener('fs.change', (e) => {
      try {
        handlers.onFsChange(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('media.job', (e) => {
      try {
        handlers.onMediaJob(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('media.auth', (e) => {
      try {
        handlers.onMediaAuth(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('agent.activity', (e) => {
      try {
        handlers.onAgentActivity(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('context.updated', (e) => {
      try {
        handlers.onContextUpdated(JSON.parse((e as MessageEvent).data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('version.changed', () => {
      handlers.onVersionChanged?.();
    });

    es.addEventListener('assets.changed', () => {
      handlers.onAssetsChanged?.();
    });

    es.addEventListener('processes.changed', () => {
      handlers.onProcessesChanged?.();
    });

    es.addEventListener('domains.changed', () => {
      handlers.onDomainsChanged?.();
    });

    es.addEventListener('devtools.status', (e) => {
      try {
        handlers.onDevtoolsStatus?.(JSON.parse((e as MessageEvent).data) as DevtoolsGameStatus);
      } catch {
        // ignore
      }
    });

    es.addEventListener('level.changed', () => {
      handlers.onLevelChanged?.();
    });

    es.addEventListener('editors.changed', () => {
      handlers.onEditorsChanged?.();
    });

    es.addEventListener('mentions.changed', () => {
      handlers.onMentionsChanged?.();
    });

    es.addEventListener('canvas.changed', () => {
      handlers.onCanvasChanged?.();
    });

    es.addEventListener('creative.changed', () => {
      handlers.onCreativeChanged?.();
    });

    es.addEventListener('bridge.rpc', async (e) => {
      try {
        const req = JSON.parse((e as MessageEvent).data) as StudioBridgeRpcRequest;
        const reply = await handlers.onBridgeRpc(req);
        await this.request('/api/bridge/reply', {
          method: 'POST',
          body: JSON.stringify(reply),
        });
      } catch {
        // ignore
      }
    });
  }

  private connectCollabSocket(handlers: StudioEventHandlers): void {
    if (typeof WebSocket === 'undefined') return;
    const wsBase = this.baseUrl.replace(/^http/i, 'ws');
    const q = new URLSearchParams({
      token: this.token,
      clientId: this.clientId,
    });
    const urlName =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('name') : null;
    if (urlName) q.set('name', urlName);

    try {
      const ws = new WebSocket(`${wsBase}/ws/collab?${q.toString()}`);
      this.ws = ws;
      ws.onmessage = (ev) => {
        try {
          const frame = JSON.parse(String(ev.data)) as CollabServerFrame;
          switch (frame.type) {
            case 'welcome':
              handlers.onCollabWelcome?.({
                clientId: frame.clientId,
                actor: frame.actor,
                isPrimaryViewport: frame.isPrimaryViewport,
                status: frame.status,
              });
              break;
            case 'presence.snapshot':
              handlers.onCollabPresence?.(frame.status);
              break;
            case 'presence.ephemeral':
              handlers.onCollabEphemeral?.({
                actorId: frame.actorId,
                displayName: frame.displayName,
                color: frame.color,
                draggingEntity: frame.draggingEntity,
              });
              break;
            case 'command.applied':
              handlers.onCollabCommandApplied?.({
                seq: frame.seq,
                txId: frame.txId,
                actorId: frame.actorId,
                originClientId: frame.originClientId,
                commands: frame.commands,
              });
              break;
            case 'command.rejected':
              handlers.onCollabCommandRejected?.({
                txId: frame.txId,
                code: frame.code,
                message: frame.message,
                currentSeq: frame.currentSeq,
                conflictHolder: frame.conflictHolder,
                conflictPath: frame.conflictPath,
              });
              break;
            case 'slot.swapped':
              handlers.onSlotSwapped?.(frame.bundle);
              break;
            case 'slot.proposals':
              handlers.onSlotProposals?.({
                slot: frame.slot,
                activeProposalId: frame.activeProposalId,
                proposals: frame.proposals,
              });
              break;
            case 'bridge.rpc':
              void handlers
                .onBridgeRpc({
                  rpcId: frame.requestId,
                  method: frame.method as StudioBridgeRpcRequest['method'],
                  params: (frame.params as Record<string, unknown>) ?? {},
                })
                .then((rpcRes) => {
                  this.sendCollabFrame({
                    type: 'bridge.rpc.result',
                    requestId: frame.requestId,
                    ok: rpcRes.ok,
                    data: rpcRes.result,
                    error: rpcRes.error,
                  });
                })
                .catch((err: unknown) => {
                  this.sendCollabFrame({
                    type: 'bridge.rpc.result',
                    requestId: frame.requestId,
                    ok: false,
                    error: err instanceof Error ? err.message : String(err),
                  });
                });
              break;
          }
        } catch {
          // ignore malformed ws frame
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        if (!this.wsClosing && typeof window !== 'undefined') {
          this.wsReconnectTimer = window.setTimeout(() => {
            if (!this.wsClosing) this.connectCollabSocket(handlers);
          }, 1800);
        }
      };
    } catch {
      // ignore ws init failure (tests/offline)
    }
  }

  sendCollabFrame(frame: CollabClientFrame): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  disconnectEvents(): void {
    this.wsClosing = true;
    if (this.wsReconnectTimer !== null) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
  }

  getInfo(): Promise<DaemonInfo> {
    return this.request<DaemonInfo>('/api/info');
  }

  getContext(): Promise<DerivedWorldContext> {
    return this.request<DerivedWorldContext>('/api/context');
  }

  listProjects(): Promise<{ projects: ProjectSummary[]; active: { summary: ProjectSummary; doc: OrbisProjectDoc } | null }> {
    return this.request('/api/projects');
  }

  createProject(name: string, directory?: string): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    return this.request('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, directory }),
    });
  }

  openProject(projectIdOrPath: string): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    return this.request('/api/projects/open', {
      method: 'POST',
      body: JSON.stringify({ projectIdOrPath }),
    });
  }

  attachRepository(pathStr: string, name?: string): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    return this.request('/api/projects/attach', {
      method: 'POST',
      body: JSON.stringify({ path: pathStr, ...(name ? { name } : {}) }),
    });
  }

  listFiles(prefix = ''): Promise<{ files: FileEntryInfo[] }> {
    return this.request(`/api/files?prefix=${encodeURIComponent(prefix)}`);
  }

  readFile(path: string): Promise<{ path: string; content: string }> {
    return this.request(`/api/file?path=${encodeURIComponent(path)}`);
  }

  writeFile(path: string, content: string): Promise<{ ok: boolean; path: string; rev: number }> {
    return this.request('/api/file', {
      method: 'PUT',
      body: JSON.stringify({ path, content }),
    });
  }

  putBlobBase64(dataBase64: string, mimeType: string, ext?: string): Promise<{ ref: BlobRef; sha256: string; url: string }> {
    return this.request('/api/blobs', {
      method: 'POST',
      body: JSON.stringify({ dataBase64, mimeType, ext }),
    });
  }

  getAssets(): Promise<{ version: 1; updatedAt: string; assets: AssetEntryWithUsage[] }> {
    return this.request('/api/assets');
  }

  getAssetAudit(): Promise<AssetAuditSummary> {
    return this.request('/api/assets/audit');
  }

  listAssetTrash(): Promise<{ items: AssetTrashRecord[] }> {
    return this.request('/api/assets/trash');
  }

  trashExternalAssets(paths: string[]): Promise<{ trashed: AssetTrashRecord[]; skipped: string[] }> {
    return this.request('/api/assets/trash', {
      method: 'POST',
      body: JSON.stringify({ paths }),
    });
  }

  restoreTrashedAsset(id: string): Promise<{ restored: AssetTrashRecord }> {
    return this.request('/api/assets/trash/restore', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
  }

  getAssetVersions(id: string): Promise<{
    groupId: string;
    variantKey: string;
    versions: AssetEntryWithUsage[];
  }> {
    return this.request(`/api/assets/${encodeURIComponent(id)}/versions`);
  }

  importAsset(input: {
    name: string;
    kind?: AssetKind;
    mimeType?: string;
    ext?: string;
    dataBase64?: string;
    filePath?: string;
    groupId?: string;
    variantKey?: string;
    tags?: string[];
  }): Promise<AssetEntryWithUsage> {
    return this.request('/api/assets/import', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateAsset(
    id: string,
    patch: { name?: string; tags?: string[]; locked?: boolean; variantKey?: string },
  ): Promise<AssetEntryWithUsage> {
    return this.request(`/api/assets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  activateAssetVersion(id: string): Promise<{ asset: AssetEntryWithUsage; updatedEntityIds: string[] }> {
    return this.request(`/api/assets/${encodeURIComponent(id)}/activate`, { method: 'POST' });
  }

  forkAsset(id: string, newName?: string): Promise<AssetEntryWithUsage> {
    return this.request(`/api/assets/${encodeURIComponent(id)}/fork`, {
      method: 'POST',
      body: JSON.stringify({ newName }),
    });
  }

  deleteAsset(id: string, force = false): Promise<{ deletedId: string }> {
    return this.request(`/api/assets/${encodeURIComponent(id)}${force ? '?force=1' : ''}`, {
      method: 'DELETE',
    });
  }

  gcAssets(dryRun = true): Promise<{
    dryRun: boolean;
    scannedBlobs: number;
    protectedBlobs: number;
    orphanBlobs: string[];
    freedBytes: number;
  }> {
    return this.request('/api/assets/gc', {
      method: 'POST',
      body: JSON.stringify({ dryRun }),
    });
  }

  scanImportFolder(folder = 'imports'): Promise<{
    folder: string;
    scanned: number;
    imported: AssetEntryWithUsage[];
    skipped: number;
  }> {
    return this.request('/api/assets/scan', {
      method: 'POST',
      body: JSON.stringify({ folder }),
    });
  }

  // ── Real .git x CAS Version Control ────────────────────────────────────────
  getVersionHistory(limit = 30): Promise<VersionHistoryResponse> {
    return this.request(`/api/version/history?limit=${limit}`);
  }

  createVersionSnapshot(message: string): Promise<{ created: boolean; snapshot: VersionSnapshot }> {
    return this.request('/api/version/snapshot', {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  }

  restoreVersion(ref: string): Promise<{ snapshot: VersionSnapshot; restoredFrom: string }> {
    return this.request('/api/version/restore', {
      method: 'POST',
      body: JSON.stringify({ ref }),
    });
  }

  createVersionBranch(name: string): Promise<{ branches: BranchInfo[] }> {
    return this.request('/api/version/branches', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  switchVersionBranch(name: string): Promise<VersionHistoryResponse> {
    return this.request('/api/version/switch', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  getVersionDiff(from = 'HEAD~1', to = 'HEAD'): Promise<SemanticWorldDiff> {
    return this.request(`/api/version/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  }

  // ── Personal Asset & Workflow Hub ──────────────────────────────────────────
  searchHub(opts: { query?: string; kind?: HubItemKind; tag?: string } = {}): Promise<{ items: HubItem[] }> {
    const q = new URLSearchParams();
    if (opts.query) q.set('q', opts.query);
    if (opts.kind) q.set('kind', opts.kind);
    if (opts.tag) q.set('tag', opts.tag);
    const qs = q.toString();
    return this.request(`/api/hub${qs ? `?${qs}` : ''}`);
  }

  saveToHub(input: {
    kind: HubItemKind;
    sourceIdOrPath: string;
    name?: string;
    description?: string;
    tags?: string[];
  }): Promise<HubItem> {
    return this.request('/api/hub/save', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  installFromHub(id: string, targetName?: string): Promise<{ installedKind: HubItemKind; installedIdOrPath: string; item: HubItem }> {
    return this.request(`/api/hub/${encodeURIComponent(id)}/install`, {
      method: 'POST',
      body: JSON.stringify({ targetName }),
    });
  }

  deleteHubItem(id: string): Promise<{ deletedId: string }> {
    return this.request(`/api/hub/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── Extensible Custom Editor Pipelines ─────────────────────────────────────
  listEditors(): Promise<{
    editors: CustomEditorPipeline[];
    capabilities: EditorCapability[];
    runs: PipelineRunRecord[];
  }> {
    return this.request('/api/editors');
  }

  saveEditor(pipeline: CustomEditorPipeline): Promise<CustomEditorPipeline> {
    return this.request('/api/editors', {
      method: 'POST',
      body: JSON.stringify(pipeline),
    });
  }

  deleteEditor(editorId: string): Promise<{ deletedId: string }> {
    return this.request(`/api/editors/${encodeURIComponent(editorId)}`, { method: 'DELETE' });
  }

  saveCapability(capability: EditorCapability): Promise<EditorCapability> {
    return this.request('/api/editors/capabilities', {
      method: 'POST',
      body: JSON.stringify(capability),
    });
  }

  runEditor(
    editorId: string,
    inputs: Record<string, unknown>,
    opts: { skipCache?: boolean; targetEntityId?: string } | boolean = false,
  ): Promise<PipelineRunRecord> {
    const payload =
      typeof opts === 'boolean'
        ? { inputs, skipCache: opts }
        : { inputs, skipCache: Boolean(opts.skipCache), targetEntityId: opts.targetEntityId };
    return this.request(`/api/editors/${encodeURIComponent(editorId)}/run`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  resumeEditorRun(
    runId: string,
    decision: {
      approved: boolean;
      reason?: string;
      selectedCandidateIndex?: number;
      overrideOutputs?: Record<string, unknown>;
    },
  ): Promise<PipelineRunRecord> {
    return this.request(`/api/editors/runs/${encodeURIComponent(runId)}/resume`, {
      method: 'POST',
      body: JSON.stringify(decision),
    });
  }

  setEditorToolTrusted(capabilityId: string, trusted: boolean): Promise<{ trusted: string[] }> {
    return this.request('/api/editors/trust', {
      method: 'POST',
      body: JSON.stringify({ capabilityId, trusted }),
    });
  }

  // ── Natural-Language Gameplay Processes (`logic/processes/*.md`) ───────────
  listProcesses(): Promise<{ processes: GameplayProcessCard[] }> {
    return this.request('/api/processes');
  }

  createProcess(input: {
    id?: string;
    title?: string;
    rawIdea: string;
    summary?: string;
    triggers?: string[];
    emits?: string[];
    reads?: string[];
    writes?: string[];
  }): Promise<GameplayProcessCard> {
    return this.request('/api/processes', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateProcess(
    id: string,
    patch: Partial<{
      title: string;
      status: GameplayProcessCard['status'];
      enabled: boolean;
      summary: string;
      questions: ProcessQuestion[];
      triggers: string[];
      emits: string[];
      reads: string[];
      writes: string[];
      params: ProcessTunableParam[];
      scripts: string[];
    }>,
  ): Promise<GameplayProcessCard> {
    return this.request(`/api/processes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  answerProcessQuestions(
    id: string,
    opts: { answers?: Record<string, string>; acceptRecommended?: boolean },
  ): Promise<GameplayProcessCard> {
    return this.request(`/api/processes/${encodeURIComponent(id)}/answer`, {
      method: 'POST',
      body: JSON.stringify(opts),
    });
  }

  toggleProcess(id: string, enabled: boolean): Promise<GameplayProcessCard> {
    return this.request(`/api/processes/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  }

  deleteProcess(id: string): Promise<{ deletedId: string }> {
    return this.request(`/api/processes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  compileScript(path: string, source?: string): Promise<CompiledScriptResult> {
    return this.request('/api/compile', {
      method: 'POST',
      body: JSON.stringify({ path, source }),
    });
  }

  getAgentConfigs(): Promise<{ mcpHttpUrl: string; mcpStdioBin: string; snippets: AgentSetupSnippet[] }> {
    return this.request('/api/agent/configs');
  }

  listMediaProviders(credits = true): Promise<{ providers: MediaProviderStatus[] }> {
    return this.request(`/api/media/providers?credits=${credits ? '1' : '0'}`);
  }

  startProviderOAuth(providerId: string): Promise<{ authorizeUrl: string; state: string }> {
    return this.request(`/api/media/providers/${encodeURIComponent(providerId)}/oauth/start`, {
      method: 'POST',
    });
  }

  setProviderCredentials(
    providerId: string,
    credentials: Record<string, unknown>,
  ): Promise<MediaProviderStatus> {
    return this.request(`/api/media/providers/${encodeURIComponent(providerId)}/credentials`, {
      method: 'PUT',
      body: JSON.stringify(credentials),
    });
  }

  disconnectProvider(providerId: string): Promise<MediaProviderStatus> {
    return this.request(`/api/media/providers/${encodeURIComponent(providerId)}/credentials`, {
      method: 'DELETE',
    });
  }

  listMediaModels(opts: { provider?: string; kind?: MediaKind } = {}): Promise<{ models: MediaModelInfo[] }> {
    const q = new URLSearchParams();
    if (opts.provider) q.set('provider', opts.provider);
    if (opts.kind) q.set('kind', opts.kind);
    const qs = q.toString();
    return this.request(`/api/media/models${qs ? `?${qs}` : ''}`);
  }

  describeMediaModel(model: string, provider?: string): Promise<MediaModelSchema> {
    const q = new URLSearchParams({ model });
    if (provider) q.set('provider', provider);
    return this.request(`/api/media/schema?${q.toString()}`);
  }

  listMediaJobs(): Promise<{ jobs: MediaJobRecord[] }> {
    return this.request('/api/media/jobs');
  }

  generateMediaImage(req: OrbisImageRequest): Promise<MediaJobRecord> {
    return this.request('/api/media/generate/image', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  generateMediaVideo(req: OrbisVideoRequest): Promise<MediaJobRecord> {
    return this.request('/api/media/generate/video', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  // ── W2: Five-Domain Runtime Inspect & @Mention Inbox (`/api/mentions/*`) ────
  listMentions(status: 'open' | 'all' = 'open'): Promise<{ mentions: OrbisMentionEnvelope[] }> {
    return this.request(`/api/mentions?status=${encodeURIComponent(status)}`);
  }

  createMention(req: CreateMentionRequest): Promise<{ mention: OrbisMentionEnvelope; clipboardToken: string }> {
    return this.request('/api/mentions', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  resolveMention(id: string, summary = 'Resolved'): Promise<OrbisMentionEnvelope> {
    return this.request(`/api/mentions/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ summary }),
    });
  }

  dismissMention(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/mentions/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
      body: '{}',
    });
  }

  armRuntimeInspect(enabled = true): Promise<{ ok: boolean }> {
    return this.request('/api/devtools/arm', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  }

  // ── W3–W5: Independent Process Canvas, Repo Lens, Workshops & Gameplay Loop ─
  listCanvasWorkspaces(): Promise<{ activeSlug: string; workspaces: CanvasWorkspaceSummary[] }> {
    return this.request('/api/canvas/workspaces');
  }

  openCanvasWorkspace(
    slug: string,
    title?: string,
  ): Promise<{ activeSlug: string; snapshot: OrbisCanvasSnapshot }> {
    return this.request('/api/canvas/workspaces', {
      method: 'POST',
      body: JSON.stringify({ slug, ...(title ? { title } : {}) }),
    });
  }

  getCanvasSnapshot(): Promise<{
    activeSlug: string;
    snapshot: OrbisCanvasSnapshot;
    workshops: WorkshopManifest[];
  }> {
    return this.request('/api/canvas/snapshot');
  }

  applyCanvasMutations(envelope: CanvasMutationEnvelope): Promise<{
    ok: boolean;
    deduplicated?: boolean;
    revision: number;
    snapshot: OrbisCanvasSnapshot;
  }> {
    return this.request('/api/canvas/apply', {
      method: 'POST',
      body: JSON.stringify(envelope),
    });
  }

  undoCanvas(opts: { actorId?: string; targetOperationId?: string } = {}): Promise<{
    ok: boolean;
    undoneOperationId?: string;
    snapshot: OrbisCanvasSnapshot;
  }> {
    return this.request('/api/canvas/undo', {
      method: 'POST',
      body: JSON.stringify(opts),
    });
  }

  bindCanvasRepository(input: {
    repoId?: string;
    name?: string;
    localRootPath: string;
    sharedVaultPath?: string;
    engineKind?: 'vertecs' | 'godot' | 'custom';
  }): Promise<CanvasWorkspaceSummary> {
    return this.request('/api/canvas/bind-repo', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getRepoLens(repoId?: string, filter: 'all' | RepoLensHealth = 'all'): Promise<RepoLensReport> {
    const q = new URLSearchParams({ filter });
    if (repoId) q.set('repoId', repoId);
    return this.request(`/api/canvas/repo-lens?${q.toString()}`);
  }

  pullRepoItemToCanvas(input: {
    repoId: string;
    id: string;
    kind: 'asset' | 'domain';
    label: string;
    relativePath: string;
  }): Promise<{ node: OrbisCanvasNode }> {
    return this.request('/api/canvas/pull-repo-item', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  publishCanvasToRepo(input: {
    nodeIds: string[];
    targetRepoId?: string;
    deliveryRoute?: 'shared_vault' | 'game_local';
  }): Promise<{ receipts: PublishDeliveryReceipt[] }> {
    return this.request('/api/canvas/publish', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  canvasBlobUrl(sha256: string, ext = 'glb'): string {
    const clean = sha256.replace(/^(?:blob:)?sha256:/, '');
    return `${this.baseUrl}/api/canvas/blobs/${clean}.${ext}?token=${encodeURIComponent(this.token)}`;
  }

  listWorkshops(): Promise<{ workshops: WorkshopManifest[] }> {
    return this.request('/v1/workshops');
  }

  runWorkshop(
    workshopId: string,
    inputs: Record<string, unknown>,
    opts: { inputDigests?: Record<string, string>; sourceCanvasNodeId?: string } = {},
  ): Promise<WorkshopRunReceipt> {
    return this.request(`/v1/workshops/${encodeURIComponent(workshopId)}/runs`, {
      method: 'POST',
      body: JSON.stringify({
        inputs,
        ...(opts.inputDigests ? { inputDigests: opts.inputDigests } : {}),
        ...(opts.sourceCanvasNodeId ? { sourceCanvasNodeId: opts.sourceCanvasNodeId } : {}),
      }),
    });
  }

  stepGameplayLoop(input: {
    nodeId: string;
    invokedActionId?: string;
    reset?: boolean;
    seed?: number;
    enabledModuleIds?: string[];
  }): Promise<{
    tick: number;
    pools: Record<string, number | string>;
    availableActionIds: string[];
    lastStep: GameplayGoldenTraceStep | null;
  }> {
    return this.request('/api/gameplay-loop/step', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  simulateGameplayLoop(input: {
    nodeId: string;
    steps?: number;
    seed?: number;
    enabledModuleIds?: string[];
  }): Promise<GameplayGoldenTrace> {
    return this.request('/api/gameplay-loop/simulate', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  handoffGameplayLoop(input: {
    nodeId: string;
    steps?: number;
    seed?: number;
    userNote?: string;
    targetDomainName?: string;
  }): Promise<{
    mentionId: string;
    clipboardToken: string;
    trace: GameplayGoldenTrace;
  }> {
    return this.request('/api/gameplay-loop/handoff', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  // ── Multi-Agent / Multi-User Collaboration & Multi-Slot Hot-Swap ───────────
  getCollabStatus(): Promise<CollabStatusSnapshot> {
    return this.request('/api/collab/status');
  }

  enableLanInvite(token?: string): Promise<{ ok: boolean; room: CollabRoomInfo }> {
    return this.request('/api/collab/lan-invite', {
      method: 'POST',
      body: JSON.stringify(token ? { token } : {}),
    });
  }

  listSlotBundles(): Promise<{ slots: SlotPluginBundle[]; status: CollabSlotStateSummary[] }> {
    return this.request('/api/scripts/slots');
  }

  compileSlot(
    relPath: string,
    source?: string,
    opts?: { actorId?: string; strict?: boolean },
  ): Promise<CompiledScriptResult & { slot: string; bundle?: SlotPluginBundle }> {
    return this.request('/api/scripts/compile-slot', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, source, ...opts }),
    });
  }

  auditionSlotProposal(slot: string, proposalId: string): Promise<{ ok: boolean; bundle: SlotPluginBundle }> {
    return this.request('/api/scripts/proposals/audition', {
      method: 'POST',
      body: JSON.stringify({ slot, proposalId }),
    });
  }

  adoptSlotProposal(slot: string, proposalId: string): Promise<{ ok: boolean; slot: string; relPath: string }> {
    return this.request('/api/scripts/proposals/adopt', {
      method: 'POST',
      body: JSON.stringify({ slot, proposalId }),
    });
  }

  getRuntimeStatus(): Promise<RuntimeServerStatus> {
    return this.request('/api/runtime/status');
  }

  startRuntime(): Promise<RuntimeServerStatus> {
    return this.request('/api/runtime/start', { method: 'POST', body: '{}' });
  }

  stopRuntime(): Promise<RuntimeServerStatus> {
    return this.request('/api/runtime/stop', { method: 'POST', body: '{}' });
  }

  getBuildStatus(): Promise<RuntimeBuildResult> {
    return this.request('/api/runtime/build-status');
  }

  buildRuntime(): Promise<RuntimeBuildResult> {
    return this.request('/api/runtime/build', { method: 'POST', body: '{}' });
  }

  getDomains(): Promise<{ domains: DomainAtlasEntry[]; overrides: Record<string, Record<string, Record<string, number>>> }> {
    return this.request('/api/domains');
  }

  updateDomainBalance(
    domainId: string,
    table: string,
    key: string,
    value: number | null,
  ): Promise<{ ok: boolean; overrides: Record<string, Record<string, Record<string, number>>>; pushedLive: boolean }> {
    return this.request(`/api/domains/${encodeURIComponent(domainId)}/balance`, {
      method: 'PATCH',
      body: JSON.stringify({ table, key, value }),
    });
  }

  resetDomainBalance(domainId: string): Promise<{ ok: boolean }> {
    return this.request(`/api/domains/${encodeURIComponent(domainId)}/balance/reset`, {
      method: 'POST',
      body: '{}',
    });
  }

  runDomainTests(domainId: string): Promise<DomainTestRunResult> {
    return this.request(`/api/domains/${encodeURIComponent(domainId)}/test`, {
      method: 'POST',
      body: '{}',
    });
  }

  getDevtoolsStatus(): Promise<DevtoolsGameStatus> {
    return this.request('/api/devtools/status');
  }

  execDevtoolsCommand(
    op: string,
    args: Record<string, unknown> = {},
  ): Promise<{ ok: boolean; data?: unknown; msg?: string; error?: string; code?: string }> {
    return this.request('/api/devtools/exec', {
      method: 'POST',
      body: JSON.stringify({ op, args }),
    });
  }

  getLevelLayout(): Promise<{
    layout: LevelLayoutDoc | null;
    palette: Array<{ id: string; name: string; category: string; file: string; externalPath: string }>;
  }> {
    return this.request('/api/level/layout');
  }

  saveLevelLayout(layout: LevelLayoutDoc): Promise<{ ok: boolean; layout: LevelLayoutDoc }> {
    return this.request('/api/level/layout', {
      method: 'PUT',
      body: JSON.stringify(layout),
    });
  }

  scatterLevelBiome(input: {
    preset: 'coastal_palms' | 'lush_forest' | 'meadow_shrubs' | 'camp_clutter';
    count?: number;
    seed?: number;
    radius?: number;
    save?: boolean;
  }): Promise<{ ok: boolean; added: LevelPlacementItem[]; layout: LevelLayoutDoc }> {
    return this.request('/api/level/scatter', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  clearLevelScatter(zonePrefix = 'scatter-'): Promise<{ ok: boolean; layout: LevelLayoutDoc }> {
    return this.request('/api/level/scatter/clear', {
      method: 'POST',
      body: JSON.stringify({ zonePrefix }),
    });
  }

  getBiomeRules(): Promise<BiomeRulesDoc> {
    return this.request('/api/level/biomes');
  }

  updateBiomeRule(
    biome: string,
    patch: Partial<Omit<BiomeCraftRule, 'biome'>>,
  ): Promise<{ ok: boolean; doc: BiomeRulesDoc; rule: BiomeCraftRule }> {
    return this.request(`/api/level/biomes/${encodeURIComponent(biome)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  // ── Creative OS `.creative/` Filesystem Context Kernel APIs ──

  creativeArtifactUrl(relPath: string): string {
    const clean = relPath.replace(/^\/+/, '').replace(/^artifacts\//, '');
    return `${this.baseUrl}/creative-artifacts/${clean}`;
  }

  getCreativeWorkspace(): Promise<
    CreativeWorkspaceInfo & { agentsMarkdown: string; workshops: WorkshopManifest[] }
  > {
    return this.request('/api/creative/workspace');
  }

  updateCreativeCharter(patch: UpdateCharterRequest): Promise<CreativeWorkspaceInfo> {
    return this.request('/api/creative/charter', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  createCreativeMilestone(input: CreateMilestoneRequest): Promise<CreativeWorkspaceInfo> {
    return this.request('/api/creative/milestones', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  createCreativeScratch(
    input: CreateScratchRequest,
  ): Promise<{ item: ScratchItemDoc; info: CreativeWorkspaceInfo }> {
    return this.request('/api/creative/scratch', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  deleteCreativeScratch(scratchId: string): Promise<CreativeWorkspaceInfo> {
    return this.request(`/api/creative/scratch/${encodeURIComponent(scratchId)}`, {
      method: 'DELETE',
    });
  }

  promoteCreativeScratch(
    scratchId: string,
    input: Omit<PromoteScratchRequest, 'scratchId'>,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/scratch/${encodeURIComponent(scratchId)}/promote`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  createCreativeDeliverable(
    input: CreateDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    return this.request('/api/creative/deliverables', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateCreativeDeliverable(
    deliverableId: string,
    patch: UpdateDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  toggleCreativeDod(
    deliverableId: string,
    index: number,
    done: boolean,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/dod`, {
      method: 'POST',
      body: JSON.stringify({ index, done }),
    });
  }

  buildCreativeWorkOrder(deliverableId: string, markInProgress = true): Promise<ScopedWorkOrder> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/work-order`, {
      method: 'POST',
      body: JSON.stringify({ markInProgress }),
    });
  }

  runCreativeDeliverableWorkshop(
    deliverableId: string,
    opts?: { workshopId?: string; inputs?: Record<string, unknown> },
  ): Promise<{ summary: WorkshopRunReceipt & { qaReceipt: { summary?: string }; byteLength?: number }; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/run-workshop`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
  }

  pushCreativeDeliverableOverlay(
    deliverableId: string,
    opts?: { action?: 'apply' | 'clear'; targetKey?: string },
  ): Promise<{ ok: boolean; artifactUrl?: string; targetKey?: string; error?: string }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/overlay`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
  }

  rejectCreativeDeliverable(
    deliverableId: string,
    input: RejectDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; ticket?: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/reject`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  signOffCreativeDeliverable(
    deliverableId: string,
  ): Promise<{ result: SignOffDeliverableResult; deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/deliverables/${encodeURIComponent(deliverableId)}/sign-off`, {
      method: 'POST',
      body: '{}',
    });
  }

  createCreativeInboxTicket(input: {
    sourceDomain?: InboxTicketDoc['sourceDomain'];
    deliverableId?: string;
    targetLabel: string;
    repoTargets?: string[];
    userNote: string;
    screenshotDataUrl?: string;
  }): Promise<{ ticket: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    return this.request('/api/creative/inbox', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  resolveCreativeInboxTicket(
    ticketId: string,
    summary: string,
    markDeliverableInReview = true,
  ): Promise<{ ticket: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    return this.request(`/api/creative/inbox/${encodeURIComponent(ticketId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ summary, markDeliverableInReview }),
    });
  }

  updateCreativeLayout(patch: UpdateCreativeBoardLayoutRequest): Promise<CreativeWorkspaceInfo> {
    return this.request('/api/creative/layout', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
}

export async function resolveDaemonClient(): Promise<DaemonClient | null> {
  // 1. Electron Desktop shell (preferred, zero config)
  if (window.orbisDesktop) {
    const cfg = await window.orbisDesktop.getDaemonConfig();
    return new DaemonClient(cfg.baseUrl, cfg.sessionToken);
  }
  // 2. Query string override (?token=... same-origin, or ?daemon=http://127.0.0.1:18420&token=...)
  const params = new URLSearchParams(window.location.search);
  const qDaemon = params.get('daemon')?.trim() || '';
  const qToken = params.get('token')?.trim() || '';
  if (qToken) {
    const resolvedBase = qDaemon || window.location.origin;
    try {
      window.sessionStorage.setItem(
        'orbis.browserSession',
        JSON.stringify({ baseUrl: resolvedBase, token: qToken }),
      );
      params.delete('token');
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', cleanUrl);
    } catch {
      // ignore storage/history errors in restricted contexts
    }
    return new DaemonClient(resolvedBase, qToken);
  }
  // 2b. Cached browser session (persists across page reloads in Browser / Headless-Web mode)
  try {
    const savedRaw = window.sessionStorage.getItem('orbis.browserSession');
    if (savedRaw) {
      const saved = JSON.parse(savedRaw) as { baseUrl?: string; token?: string };
      if (saved.baseUrl && saved.token) {
        const probe = await fetch(`${saved.baseUrl.replace(/\/+$/, '')}/api/info`, {
          headers: { Authorization: `Bearer ${saved.token}` },
        });
        if (probe.ok) {
          return new DaemonClient(saved.baseUrl, saved.token);
        }
      }
    }
  } catch {
    // ignore stale session
  }
  // 3. Dev localhost default check (verify dev token auth against 18420 primary, 18421 fallback)
  for (const devPort of [18420, 18421]) {
    try {
      const probe = await fetch(`http://127.0.0.1:${devPort}/api/info`, {
        headers: { Authorization: 'Bearer orbis-dev-local-token' },
      });
      if (probe.ok) {
        return new DaemonClient(`http://127.0.0.1:${devPort}`, 'orbis-dev-local-token');
      }
    } catch {
      // try next port
    }
  }
  return null;
}
