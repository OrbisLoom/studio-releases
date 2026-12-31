import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  derivePluginSlotFromPath,
  isSharedScriptPath,
  type AssetKind,
  type BlobRef,
  type CanvasMutationEnvelope,
  type CollabClientFrame,
  type CreateDeliverableRequest,
  type CreateMentionRequest,
  type CreateMilestoneRequest,
  type CreateScratchRequest,
  type CustomEditorPipeline,
  type DaemonInfo,
  type EditorCapability,
  type HubItemKind,
  type MediaKind,
  type OrbisImageRequest,
  type OrbisVideoRequest,
  type PromoteScratchRequest,
  type RejectDeliverableRequest,
  type RepoLensHealth,
  type SlotAuditionProposal,
  type SlotPluginBundle,
  type StudioBridgeRpcRequest,
  type StudioBridgeRpcResponse,
  type UpdateCharterRequest,
  type UpdateCreativeBoardLayoutRequest,
  type UpdateDeliverableRequest,
} from '@orbisloom/studio-protocol';
import { encodeWorkshopSseFrame } from '@orbisloom/open-game-protocol/workshop';
import { AssetService } from './assets/assetService.js';
import { CanvasWorkspaceService } from './canvas/canvasWorkspaceService.js';
import { CollabService } from './collab/collabService.js';
import { compileStudioScript, discoverSlotScriptPaths } from './compiler/scriptCompiler.js';
import { HeadlessSlotValidator } from './compiler/slotPluginValidator.js';
import { ContextIndexer } from './context/contextIndexer.js';
import {
  CreativeFilesystemService,
  resolveDefaultCreativeRootDir,
} from './creative/creativeFilesystemService.js';
import { DevtoolsBridge } from './devtools/devtoolsBridge.js';
import { DomainAtlasService } from './domains/domainAtlasService.js';
import { PersonalHubService } from './hub/hubService.js';
import { MentionInboxService } from './inspect/mentionInboxService.js';
import { LevelCraftService, type LevelScatterPresetId } from './level/levelCraftService.js';
import { LovartAuthManager } from './lovart/oauth.js';
import { buildAgentSetupSnippets } from './mcp/agentConfigs.js';
import { StudioMcpHandler, type JsonRpcRequest } from './mcp/studioMcpServer.js';
import { LovartMediaProvider } from './media/lovartProvider.js';
import { MediaGatewayService } from './media/mediaProvider.js';
import { ProcessService } from './process/processService.js';
import { ProjectRuntimeManager } from './runtime/projectRuntimeManager.js';
import { NodeFsStorage } from './storage/nodeFsStorage.js';
import { VersionService } from './version/versionService.js';
import { PipelineRunner } from './workflow/pipelineRunner.js';
import { WorkshopHubService } from './workshops/workshopHubService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface LocalDaemonOptions {
  port?: number;
  /** Bind interface (`127.0.0.1` default, or `0.0.0.0` for LAN / Tailscale multi-user rooms). */
  bindHost?: string;
  homeDir?: string;
  projectsRoot?: string;
  /** Independent Process Canvas workspace root (defaults to `<homeDir>/workspaces`). */
  workspacesDir?: string;
  /** Independent `.creative/` Creative OS root (defaults to `~/.orbisloom/creative-workspaces`). */
  creativeRootDir?: string;
  sessionToken?: string;
  staticDir?: string;
}

export interface LocalDaemonHandle {
  port: number;
  baseUrl: string;
  mcpHttpUrl: string;
  sessionToken: string;
  storage: NodeFsStorage;
  media: MediaGatewayService;
  assets: AssetService;
  version: VersionService;
  hub: PersonalHubService;
  pipelines: PipelineRunner;
  processes: ProcessService;
  domainAtlas: DomainAtlasService;
  devtools: DevtoolsBridge;
  levelCraft: LevelCraftService;
  collab: CollabService;
  mentions: MentionInboxService;
  canvasWorkspaces: CanvasWorkspaceService;
  creativeWorkspaces: CreativeFilesystemService;
  workshopHub: WorkshopHubService;
  close: () => Promise<void>;
}

interface PendingRpc {
  resolve: (res: StudioBridgeRpcResponse) => void;
  timer: NodeJS.Timeout;
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 16 * 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) throw new Error('Request payload too large');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

async function readRawBytes(req: http.IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) throw new Error('Request binary payload too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function isAllowedOrigin(
  origin: string,
  lanEnabled: boolean,
  trustedLocalOrigins: ReadonlySet<string>,
): boolean {
  // Security Gate: NEVER allow `Origin: 'null'` (blocks sandboxed `<iframe sandbox>` blind loopback attacks!)
  if (origin === 'null') {
    return false;
  }
  if (
    trustedLocalOrigins.has(origin) ||
    origin === 'https://studio.orbisloom.com' ||
    origin === 'https://orbisloom.com'
  ) {
    return true;
  }
  if (lanEnabled) {
    return /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
      origin,
    );
  }
  return false;
}

function setCorsHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  trustedLocalOrigins: ReadonlySet<string>,
  lanEnabled = false,
): void {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin, lanEnabled, trustedLocalOrigins)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, X-Orbis-Actor');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

export async function startLocalDaemon(opts: LocalDaemonOptions = {}): Promise<LocalDaemonHandle> {
  const storage = new NodeFsStorage({
    homeDir: opts.homeDir,
    projectsRoot: opts.projectsRoot,
  });
  await storage.ensureInitialized();

  const sessionToken = opts.sessionToken ?? crypto.randomBytes(24).toString('hex');
  const bindHost = opts.bindHost ?? (process.env.ORBIS_STUDIO_HOST || '127.0.0.1');
  const sseClients = new Set<http.ServerResponse>();
  const pendingRpcs = new Map<string, PendingRpc>();
  const collab = new CollabService();
  const runtimeManager = new ProjectRuntimeManager(storage);
  const slotValidator = new HeadlessSlotValidator();
  let cachedLockedPaths: readonly string[] = [];

  const refreshLockedPaths = async () => {
    const active = await storage.getActiveProject().catch(() => null);
    cachedLockedPaths = active?.doc.lockedPaths ?? [];
  };

  const broadcastSse = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
    if (event !== 'bridge.rpc') {
      collab.broadcastFrame({ type: 'event', event, data });
    }
  };

  const auth = new LovartAuthManager({
    credFile: path.join(storage.homeDir, 'lovart-credentials.json'),
  });
  const indexer = new ContextIndexer(storage);
  const media = new MediaGatewayService();
  const assets = new AssetService(storage);
  const version = new VersionService(storage);
  const hub = new PersonalHubService(storage, assets);
  const pipelines = new PipelineRunner(storage, media, assets);
  const domainAtlas = new DomainAtlasService(storage);
  const levelCraft = new LevelCraftService(storage);
  const workspacesDir = opts.workspacesDir ?? path.join(storage.homeDir, 'workspaces');
  const mentions = new MentionInboxService({
    workspacesDir,
    onChanged: (items) => {
      broadcastSse('mentions.changed', { openCount: items.filter((m) => m.status === 'open').length, items });
    },
  });
  const canvasWorkspaces = new CanvasWorkspaceService({
    mentions,
    workspacesDir,
    onChanged: (snap) => {
      broadcastSse('canvas.changed', { revision: snap.revision, nodeCount: snap.nodes.length });
    },
  });
  const creativeWorkspaces = new CreativeFilesystemService({
    creativeRootDir: opts.creativeRootDir ?? resolveDefaultCreativeRootDir(storage.homeDir),
    onChanged: (info) => {
      broadcastSse('creative.changed', {
        slug: info.slug,
        deliverableCount: info.snapshot.deliverables.length,
        openTickets: info.snapshot.inboxTickets.filter((t) => t.status === 'open').length,
      });
    },
  });
  const workshopHub = new WorkshopHubService({
    canvasService: canvasWorkspaces,
    creativeService: creativeWorkspaces,
  });

  const devtools = new DevtoolsBridge({
    onStatusChange: (status) => {
      broadcastSse('devtools.status', status);
    },
    onRuntimeMention: (req) => {
      void (async () => {
        let creativeShotPath: string | undefined;
        let creativeTicketId: string | undefined;
        try {
          const { ticket } = await creativeWorkspaces.createInboxTicket({
            sourceDomain: req.sourceDomain,
            deliverableId: req.deliverableId,
            targetLabel: req.label ?? '实机目标',
            repoTargets: req.relatedRepoPath ? [req.relatedRepoPath] : [],
            pickedPayload: (req.pickedUi ?? req.picked3d ?? req.snapshotData) as Record<string, unknown> | undefined,
            userNote: req.userNote ?? '实机拾取目标',
            screenshotDataUrl: req.screenshotDataUrl,
          });
          creativeTicketId = ticket.id;
          if (ticket.screenshotRelPath) {
            creativeShotPath = path
              .join(creativeWorkspaces.getWorkspaceDir(), ticket.screenshotRelPath)
              .replace(/\\/g, '/');
          }
        } catch {
          // fallback to standalone mention inbox
        }
        await mentions
          .createMention(req, {
            'orbisloom.context': {
              workspaceSlug: canvasWorkspaces.getActiveSlug(),
              ...(creativeTicketId ? { creativeTicketId } : {}),
              ...(creativeShotPath ? { screenshotPath: creativeShotPath } : {}),
            },
          })
          .catch(() => {});
      })();
    },
  });
  const processes = new ProcessService(storage, {
    onBalanceParamChange: async (p) => {
      await domainAtlas.updateBalanceOverride(p.domainId, p.table, p.key, p.value);
      const pushedLive = devtools.patchGameTable(p);
      broadcastSse('domains.changed', { ...p, pushedLive });
    },
  });

  const lovartProvider = new LovartMediaProvider({
    auth,
    storage,
    onJobUpdate: (job) => {
      broadcastSse('media.job', job);
      if (job.status === 'completed') {
        void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
      }
    },
  });
  media.register(lovartProvider, true);

  const callViewportRpc = (
    method: StudioBridgeRpcRequest['method'],
    params?: Record<string, unknown>,
  ): Promise<StudioBridgeRpcResponse> => {
    const hasWs = collab.hasConnectedViewports();
    if (!hasWs && sseClients.size === 0) {
      return Promise.resolve({
        rpcId: '',
        ok: false,
        error: 'No Studio viewport connected',
      });
    }
    const rpcId = `rpc_${crypto.randomBytes(6).toString('hex')}`;
    return new Promise<StudioBridgeRpcResponse>((resolve) => {
      const timer = setTimeout(() => {
        pendingRpcs.delete(rpcId);
        resolve({ rpcId, ok: false, error: `Viewport RPC timed out (${method})` });
      }, 12000);
      pendingRpcs.set(rpcId, { resolve, timer });
      // Prefer single elected Primary Viewport over WebSocket (prevents duplicate RPC execution across multi-tabs!)
      if (hasWs) {
        const sent = collab.sendRpcToPrimary({
          type: 'bridge.rpc',
          requestId: rpcId,
          method,
          params,
          actorId: typeof params?.source === 'string' ? params.source : undefined,
        });
        if (sent) return;
      }
      const msg: StudioBridgeRpcRequest = { rpcId, method, params };
      broadcastSse('bridge.rpc', msg);
    });
  };

  const compileAndValidateSlot = async (
    relPath: string,
    explicitSource?: string,
    slotOpts: { authorId?: string; commit?: boolean; strict?: boolean } = {},
  ): Promise<Record<string, unknown>> => {
    const active = await storage.getActiveProject();
    const projectRoot = storage.getActiveRootPath() ?? undefined;
    const projectId = active?.summary.id ?? 'default';
    const source = explicitSource ?? (await storage.readText(relPath)) ?? '';
    const compiled = await compileStudioScript(relPath, source, { projectRoot });
    if (!compiled.ok || !compiled.code) {
      return { ...compiled, slot: derivePluginSlotFromPath(relPath) ?? 'studio.userScript' };
    }
    const slot = derivePluginSlotFromPath(relPath) ?? 'studio.userScript';
    const { pluginId, summary } = await slotValidator.validateAndCommitSlot(
      projectId,
      slot,
      compiled.code,
      { commit: slotOpts.commit ?? true, strict: slotOpts.strict },
    );
    const bundle: SlotPluginBundle = {
      slot,
      relPath,
      pluginId,
      hash: compiled.hash ?? '',
      code: compiled.code,
      durationMs: compiled.durationMs,
      updatedAt: new Date().toISOString(),
      authorId: slotOpts.authorId,
      validation: summary,
    };
    if (summary.ok && slotOpts.commit !== false) {
      collab.setActiveSlotBundle(bundle);
      broadcastSse('slot.swapped', { bundle });
    }
    return { ...compiled, slot, pluginId, validation: summary, bundle };
  };

  const compileAllProjectSlots = async (): Promise<SlotPluginBundle[]> => {
    const projectRoot = storage.getActiveRootPath();
    if (!projectRoot) return [];
    const discovered = await discoverSlotScriptPaths(projectRoot);
    const out: SlotPluginBundle[] = [];
    for (const item of discovered) {
      const res = await compileAndValidateSlot(item.relPath, undefined, { commit: true });
      if (res.bundle && (res.validation as { ok?: boolean } | undefined)?.ok !== false) {
        out.push(res.bundle as SlotPluginBundle);
      }
    }
    return out;
  };

  const registerSlotProposal = async (input: {
    slot: string;
    label: string;
    source: string;
    actorId: string;
    authorName: string;
  }): Promise<Record<string, unknown>> => {
    const active = await storage.getActiveProject();
    const projectRoot = storage.getActiveRootPath() ?? undefined;
    const projectId = active?.summary.id ?? 'default';
    const relPath = `scripts/plugins/${input.slot}.ts`;
    const compiled = await compileStudioScript(relPath, input.source, { projectRoot });
    if (!compiled.ok || !compiled.code) {
      return { ok: false, error: compiled.error ?? 'Compilation failed', compiled };
    }
    const { summary } = await slotValidator.validateAndCommitSlot(projectId, input.slot, compiled.code, {
      commit: false,
    });
    const proposal: SlotAuditionProposal = {
      id: `prop_${crypto.randomBytes(4).toString('hex')}`,
      slot: input.slot,
      label: input.label,
      authorId: input.actorId,
      authorName: input.authorName,
      relPath,
      hash: compiled.hash ?? '',
      code: compiled.code,
      source: input.source,
      durationMs: compiled.durationMs,
      validation: summary,
      createdAt: new Date().toISOString(),
    };
    const proposals = collab.registerSlotProposal(proposal);
    return {
      ok: summary.ok,
      proposalId: proposal.id,
      slot: input.slot,
      label: input.label,
      validation: summary,
      proposals,
    };
  };

  let boundPort = opts.port ?? 18420;
  let baseUrl = `http://127.0.0.1:${boundPort}`;
  let mcpHttpUrl = `${baseUrl}/mcp`;
  const mcpStdioBin = process.env.ORBIS_MCP_STDIO_BIN?.trim() || path.resolve(__dirname, 'mcp', 'stdioBin.js');

  const mcpHandler = new StudioMcpHandler({
    storage,
    indexer,
    media,
    assets,
    version,
    hub,
    pipelines,
    processes,
    collab,
    domainAtlas,
    devtools,
    levelCraft,
    mentions,
    canvasWorkspaces,
    creativeWorkspaces,
    workshopHub,
    compileAndValidateSlot,
    registerSlotProposal,
    getDaemonMeta: () => ({
      port: boundPort,
      mcpHttpUrl,
      viewportConnected: collab.hasConnectedViewports() || sseClients.size > 0,
    }),
    callViewportRpc,
    notifyActivity: (entry) => {
      broadcastSse('agent.activity', {
        tool: entry.tool,
        summary: entry.summary,
        ok: entry.ok,
        timestamp: new Date().toISOString(),
      });
    },
    onVersionChanged: () => {
      broadcastSse('version.changed', { timestamp: new Date().toISOString() });
    },
    onProcessesChanged: (id) => {
      broadcastSse('processes.changed', { id, timestamp: new Date().toISOString() });
    },
    onAssetsChanged: (id) => {
      broadcastSse('assets.changed', { id, timestamp: new Date().toISOString() });
    },
    onEditorsChanged: (id) => {
      broadcastSse('editors.changed', { id, timestamp: new Date().toISOString() });
    },
  });

  storage.onChange((ev) => {
    broadcastSse('fs.change', ev);
    if (ev.path === 'orbis.project.json') {
      void refreshLockedPaths();
    }
    const procPrefix = `${storage.getProcessDir()}/`;
    if (ev.path.startsWith('logic/processes/') || ev.path.startsWith(procPrefix)) {
      broadcastSse('processes.changed', { path: ev.path, timestamp: new Date().toISOString() });
    }
    if (ev.path.startsWith('editors/')) {
      broadcastSse('editors.changed', { path: ev.path, timestamp: new Date().toISOString() });
    }
    if (isSharedScriptPath(ev.path)) {
      void compileAllProjectSlots().catch(() => {});
    } else if (derivePluginSlotFromPath(ev.path)) {
      void compileAndValidateSlot(ev.path, undefined, { commit: true }).catch(() => {});
    }
    void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
  });

  const checkApiAuth = (req: http.IncomingMessage, urlObj: URL): boolean => {
    const authHeader = req.headers.authorization;
    if (authHeader === `Bearer ${sessionToken}`) return true;
    const queryToken = urlObj.searchParams.get('token') ?? undefined;
    if (queryToken === sessionToken) return true;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    if (collab.verifyInviteToken(bearer) || collab.verifyInviteToken(queryToken)) return true;
    return false;
  };

  const getTrustedLocalOrigins = (): Set<string> => {
    const set = new Set<string>([
      baseUrl,
      `http://localhost:${boundPort}`,
      'http://127.0.0.1:5195',
      'http://localhost:5195',
      'http://127.0.0.1:5175',
      'http://localhost:5175',
    ]);
    for (const o of workshopHub.getActiveLeaseOrigins()) {
      set.add(o);
    }
    return set;
  };

  const server = http.createServer(async (req, res) => {
    // Hard-block sandboxed `<iframe sandbox>` (`Origin: "null"`) across all daemon endpoints!
    if (req.headers.origin?.trim() === 'null') {
      sendJson(res, 403, { error: 'origin_null_forbidden' });
      return;
    }
    const lanEnabled = bindHost === '0.0.0.0' || collab.getRoomInfo().hostMode === 'lan';
    const trustedOrigins = getTrustedLocalOrigins();
    setCorsHeaders(req, res, trustedOrigins, lanEnabled);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlObj = new URL(req.url ?? '/', baseUrl);
    const pathname = urlObj.pathname;

    try {
      // 0. Layer-3 Cross-Workbench Workshop API (`/v1/workshops/*`) with Pairing Lease & Blob Sync
      if (pathname.startsWith('/v1/workshops')) {
        if (req.method === 'POST' && pathname === '/v1/workshops/pair/request') {
          if (!checkApiAuth(req, urlObj)) {
            sendJson(res, 401, { error: 'Pairing approval requires local session token' });
            return;
          }
          const body = await readJsonBody(req);
          const lease = workshopHub.issuePairingLease({
            clientName: typeof body.clientName === 'string' ? body.clientName : 'External Workbench',
            allowedOrigin: typeof body.allowedOrigin === 'string' ? body.allowedOrigin : undefined,
            ttlMs: typeof body.ttlMs === 'number' ? body.ttlMs : undefined,
          });
          sendJson(res, 200, lease);
          return;
        }

        const requiredScope =
          pathname.includes('/blobs/') ? 'blobs:write' : req.method === 'GET' ? 'workshops:read' : 'workshops:run';
        const access = workshopHub.verifyHttpAccess({
          originHeader: req.headers.origin,
          authorizationHeader: req.headers.authorization,
          sameHostTrustedOrigins: [baseUrl, 'http://127.0.0.1:5195', 'http://localhost:5195'],
          daemonSessionToken: sessionToken,
          requiredScope,
        });
        if (!access.allowed) {
          sendJson(res, access.status, { error: access.code ?? 'forbidden' });
          return;
        }

        if (req.method === 'GET' && pathname === '/v1/workshops') {
          sendJson(res, 200, { workshops: workshopHub.listWorkshops() });
          return;
        }

        if (req.method === 'POST' && pathname === '/v1/workshops/blobs/missing') {
          const body = await readJsonBody(req);
          const list = Array.isArray(body.sha256List) ? body.sha256List.map((x) => String(x)) : [];
          const missing = await workshopHub.checkMissingBlobs(list);
          sendJson(res, 200, { missing });
          return;
        }

        if (req.method === 'PUT' && pathname.startsWith('/v1/workshops/blobs/sha256/')) {
          const expectedHex = pathname.slice('/v1/workshops/blobs/sha256/'.length).trim().toLowerCase();
          if (!/^[0-9a-f]{64}$/.test(expectedHex)) {
            sendJson(res, 400, { error: 'Invalid SHA-256 hex digest' });
            return;
          }
          const rawBuf = await readRawBytes(req);
          const actualHex = crypto.createHash('sha256').update(rawBuf).digest('hex');
          if (actualHex !== expectedHex) {
            sendJson(res, 422, { error: `SHA-256 mismatch: expected ${expectedHex}, got ${actualHex}` });
            return;
          }
          await canvasWorkspaces.writeWorkspaceBlob(rawBuf);
          sendJson(res, 201, { ok: true, sha256: actualHex, bytes: rawBuf.byteLength });
          return;
        }

        if (req.method === 'POST' && /^\/v1\/workshops\/[^/]+\/runs$/.test(pathname)) {
          const workshopId = decodeURIComponent(pathname.slice('/v1/workshops/'.length, -'/runs'.length));
          const body = await readJsonBody(req);
          const summary = await workshopHub.runWorkshop({
            workshopId,
            inputs: body.inputs && typeof body.inputs === 'object' ? (body.inputs as Record<string, unknown>) : {},
            inputDigests:
              body.inputDigests && typeof body.inputDigests === 'object'
                ? (body.inputDigests as Record<string, string>)
                : undefined,
            sourceCanvasNodeId: typeof body.sourceCanvasNodeId === 'string' ? body.sourceCanvasNodeId : undefined,
            deliverableId: typeof body.deliverableId === 'string' ? body.deliverableId : undefined,
          });
          sendJson(res, 200, summary);
          return;
        }

        if (req.method === 'GET' && /^\/v1\/workshops\/runs\/[^/]+\/events$/.test(pathname)) {
          const runId = decodeURIComponent(pathname.slice('/v1/workshops/runs/'.length, -'/events'.length));
          const lastId = req.headers['last-event-id'] ? String(req.headers['last-event-id']) : urlObj.searchParams.get('lastEventId');
          const events = workshopHub.getRunEvents(runId, lastId);
          if (!events) {
            sendJson(res, 404, { error: 'Run not found' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          for (const ev of events) {
            res.write(encodeWorkshopSseFrame(ev));
          }
          res.end();
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/v1/workshops/runs/')) {
          const runId = decodeURIComponent(pathname.slice('/v1/workshops/runs/'.length));
          const summary = workshopHub.getRunSummary(runId);
          sendJson(res, summary ? 200 : 404, summary ?? { error: 'Run not found' });
          return;
        }
      }
      // 1. Public health check (minimal, no secrets)
      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, { ok: true, service: 'orbisloom-studio-daemon', port: boundPort });
        return;
      }

      // 2. Unified OrbisLoom Studio MCP endpoint (Streamable HTTP, localhost CLI / trusted Studio origin only)
      if (req.method === 'POST' && pathname === '/mcp') {
        const mcpOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
        if (mcpOrigin && !isAllowedOrigin(mcpOrigin, lanEnabled, trustedOrigins)) {
          sendJson(res, 403, { error: 'cross_origin_mcp_forbidden' });
          return;
        }
        const body = (await readJsonBody(req)) as unknown as JsonRpcRequest;
        const reply = await mcpHandler.handleJsonRpc(body);
        if (!reply) {
          res.writeHead(204);
          res.end();
          return;
        }
        sendJson(res, 200, reply);
        return;
      }

      // 2b. Path-jailed `.creative/artifacts/*` streaming for Studio 3D Stage & Live Game Session Overlays
      if (req.method === 'GET' && pathname.startsWith('/creative-artifacts/')) {
        const rel = decodeURIComponent(pathname.slice('/creative-artifacts/'.length));
        const abs = creativeWorkspaces.resolveSafeArtifactPath(rel);
        if (!abs) {
          res.writeHead(404);
          res.end('Creative artifact not found');
          return;
        }
        const ext = path.extname(abs).toLowerCase();
        const mimeByExt: Record<string, string> = {
          '.glb': 'model/gltf-binary',
          '.json': 'application/json; charset=utf-8',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
        };
        const data = await fsp.readFile(abs);
        res.writeHead(200, {
          'Content-Type': mimeByExt[ext] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(data);
        return;
      }

      // 3. Lovart OAuth 2.1 Callback (public browser redirect from api.lovart.ai)
      if (req.method === 'GET' && pathname === '/oauth/lovart/callback') {
        const code = urlObj.searchParams.get('code') ?? '';
        const state = urlObj.searchParams.get('state') ?? '';
        const oauthErr = urlObj.searchParams.get('error') ?? '';
        if (oauthErr) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderOAuthHtml(false, `Lovart authorization denied: ${oauthErr}`));
          return;
        }
        try {
          const status = await lovartProvider.exchangeOAuthCode(state, code);
          broadcastSse('media.auth', status);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderOAuthHtml(true, 'Lovart provider connected! You can close this tab and return to OrbisLoom Studio.'));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderOAuthHtml(false, msg));
        }
        return;
      }

      // 4. Local CAS Blob streaming (for Three.js textures / previews without CORS taint)
      // Also resolves external relative GLB texture URIs (e.g. `/blobs/v7_atlas.png`) against active manifest assets!
      if (req.method === 'GET' && pathname.startsWith('/blobs/')) {
        const rawSeg = decodeURIComponent(pathname.slice('/blobs/'.length));
        const sha = rawSeg.split('.')[0] ?? '';
        let blob = /^[a-f0-9]{64}$/i.test(sha)
          ? await storage.getBlob(`blob:sha256:${sha}` as BlobRef)
          : null;
        if (!blob && /^[a-f0-9]{64}$/i.test(sha)) {
          const extMatch = await assets.resolveExternalByBlobRef(`blob:sha256:${sha}` as BlobRef).catch(() => null);
          if (extMatch) {
            try {
              const data = await fsp.readFile(extMatch.absPath);
              res.writeHead(200, {
                'Content-Type': extMatch.mimeType,
                'Cache-Control': 'public, max-age=300',
                'Access-Control-Allow-Origin': '*',
              });
              res.end(data);
              return;
            } catch {
              // fall through
            }
          }
        }
        if (!blob && rawSeg) {
          const baseName = path.basename(rawSeg).toLowerCase();
          const stem = baseName.replace(/\.[^.]+$/, '');
          const manifestAssets = await assets.listAssets({ activeOnly: false }).catch(() => []);
          const matched =
            manifestAssets.find(
              (a) =>
                a.isActiveVersion &&
                (a.name.toLowerCase() === baseName ||
                  a.name.toLowerCase() === stem ||
                  a.id.toLowerCase() === stem),
            ) ??
            manifestAssets.find(
              (a) =>
                a.name.toLowerCase() === baseName ||
                a.name.toLowerCase() === stem ||
                a.id.toLowerCase() === stem,
            );
          if (matched?.blobRef) {
            blob = await storage.getBlob(matched.blobRef);
          }
        }
        if (!blob) {
          res.writeHead(404);
          res.end('Blob not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': blob.mimeType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(Buffer.from(blob.data));
        return;
      }

      // 4b. Zero-copy project-relative asset streaming (jailed strictly inside active project root)
      // Lets GLB models loaded via `/project-assets/assets/models3d/env-v2/hut.glb` resolve sibling textures natively!
      if (req.method === 'GET' && pathname.startsWith('/project-assets/')) {
        const activeRoot = storage.getActiveRootPath();
        if (!activeRoot) {
          res.writeHead(404);
          res.end('No active project');
          return;
        }
        const rawRel = decodeURIComponent(pathname.slice('/project-assets/'.length)).replace(/\\/g, '/').replace(/^\/+/, '');
        if (!rawRel || rawRel.includes('..') || rawRel.includes('\0')) {
          res.writeHead(403);
          res.end('Forbidden path');
          return;
        }
        const absRoot = path.resolve(activeRoot);
        const absTarget = path.resolve(absRoot, rawRel);
        if (absTarget !== absRoot && !absTarget.startsWith(absRoot + path.sep)) {
          res.writeHead(403);
          res.end('Path traversal blocked');
          return;
        }
        try {
          const stat = await fsp.stat(absTarget);
          if (!stat.isFile()) {
            res.writeHead(404);
            res.end('Not a file');
            return;
          }
          const ext = path.extname(absTarget).slice(1).toLowerCase();
          const mimeMap: Record<string, string> = {
            glb: 'model/gltf-binary',
            gltf: 'model/gltf+json',
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            webp: 'image/webp',
            svg: 'image/svg+xml',
            wav: 'audio/wav',
            mp3: 'audio/mpeg',
            ogg: 'audio/ogg',
            mp4: 'video/mp4',
            webm: 'video/webm',
            json: 'application/json',
          };
          const data = await fsp.readFile(absTarget);
          res.writeHead(200, {
            'Content-Type': mimeMap[ext] ?? 'application/octet-stream',
            'Cache-Control': 'public, max-age=300',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(data);
        } catch {
          res.writeHead(404);
          res.end('Project asset not found');
        }
        return;
      }

      // 4b-static. Serve Studio Web UI static assets when running in Browser / Headless-Web mode (`opts.staticDir`)
      // Checked BEFORE `/built-game` `/assets/` fallback so Studio's own Vite `/assets/index-*.js` never collides.
      const resolvedStaticDir = opts.staticDir ? path.resolve(opts.staticDir) : null;
      const staticMimeMap: Record<string, string> = {
        html: 'text/html; charset=utf-8',
        js: 'application/javascript; charset=utf-8',
        mjs: 'application/javascript; charset=utf-8',
        css: 'text/css; charset=utf-8',
        json: 'application/json; charset=utf-8',
        svg: 'image/svg+xml',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        ico: 'image/x-icon',
        woff2: 'font/woff2',
        woff: 'font/woff',
        wasm: 'application/wasm',
      };
      const isDaemonReservedPath =
        pathname.startsWith('/api/') ||
        pathname === '/api' ||
        pathname === '/mcp' ||
        pathname.startsWith('/mcp/') ||
        pathname.startsWith('/ws/') ||
        pathname.startsWith('/project-assets/') ||
        pathname === '/built-game' ||
        pathname.startsWith('/built-game/');
      if (resolvedStaticDir && (req.method === 'GET' || req.method === 'HEAD') && !isDaemonReservedPath) {
        let relStatic = decodeURIComponent(pathname).replace(/\\/g, '/').replace(/^\/+/, '');
        if (!relStatic) relStatic = 'index.html';
        if (!relStatic.includes('..') && !relStatic.includes('\0')) {
          const candidate = path.resolve(resolvedStaticDir, relStatic);
          if (candidate.startsWith(resolvedStaticDir + path.sep)) {
            const st = await fsp.stat(candidate).catch(() => null);
            if (st?.isFile()) {
              const ext = path.extname(candidate).slice(1).toLowerCase();
              const cacheControl =
                relStatic.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
              res.writeHead(200, {
                'Content-Type': staticMimeMap[ext] ?? 'application/octet-stream',
                'Cache-Control': cacheControl,
              });
              if (req.method === 'HEAD') {
                res.end();
              } else {
                res.end(await fsp.readFile(candidate));
              }
              return;
            }
          }
        }
      }

      // 4c. Standalone compiled production bundle static server (`/built-game/*` + root-base `/assets/*` fallback)
      // Serves BOTH `/built-game/`-based bundles (from Studio's Build button) AND pre-existing `/`-based `vite build`
      // bundles (e.g. `npm run sandbox:build`), plus safe path-jailed fallback to `<repoRoot>/assets/*` for large uncopied dirs!
      const isBuiltGameRoute =
        req.method === 'GET' &&
        (pathname === '/built-game' || pathname.startsWith('/built-game/') || pathname.startsWith('/assets/'));
      if (isBuiltGameRoute) {
        const built = await runtimeManager.resolveBuiltOutDir();
        if (!built) {
          if (pathname.startsWith('/assets/')) {
            // Fall through if no built game configured
          } else {
            res.writeHead(404);
            res.end('No built game output configured');
            return;
          }
        } else {
          const isRootAssetsFallback = pathname.startsWith('/assets/');
          let rawRel = decodeURIComponent(
            isRootAssetsFallback ? pathname.slice(1) : pathname.slice('/built-game'.length),
          )
            .replace(/\\/g, '/')
            .replace(/^\/+/, '');
          if (!rawRel || rawRel.endsWith('/')) {
            rawRel = `${rawRel}index.html`;
          }
          if (rawRel.includes('..') || rawRel.includes('\0')) {
            res.writeHead(403);
            res.end('Forbidden path');
            return;
          }
          const absOut = path.resolve(built.absOutDir);
          let absTarget = path.resolve(absOut, rawRel);
          if (absTarget !== absOut && !absTarget.startsWith(absOut + path.sep)) {
            res.writeHead(403);
            res.end('Path traversal blocked');
            return;
          }
          try {
            let st = await fsp.stat(absTarget).catch(() => null);
            if (st?.isDirectory()) {
              absTarget = path.join(absTarget, 'index.html');
              st = await fsp.stat(absTarget).catch(() => null);
            }
            // Fallback to `<activeRepoRoot>/assets/...` when build intentionally skipped large asset dirs (e.g. `assets/models3d/`)
            if ((!st || !st.isFile()) && rawRel.startsWith('assets/')) {
              const activeRoot = storage.getActiveRootPath();
              if (activeRoot) {
                const absAssetsRoot = path.resolve(activeRoot, 'assets');
                const repoFallback = path.resolve(activeRoot, rawRel);
                if (repoFallback.startsWith(absAssetsRoot + path.sep)) {
                  const fbStat = await fsp.stat(repoFallback).catch(() => null);
                  if (fbStat?.isFile()) {
                    absTarget = repoFallback;
                    st = fbStat;
                  }
                }
              }
            }
            if (!st || !st.isFile()) {
              if (!isRootAssetsFallback) {
                res.writeHead(404);
                res.end('Built game file not found');
                return;
              }
              // Otherwise fall through to any downstream routes
            } else {
              const ext = path.extname(absTarget).slice(1).toLowerCase();
              const mimeMap: Record<string, string> = {
                html: 'text/html; charset=utf-8',
                js: 'application/javascript; charset=utf-8',
                mjs: 'application/javascript; charset=utf-8',
                css: 'text/css; charset=utf-8',
                json: 'application/json; charset=utf-8',
                glb: 'model/gltf-binary',
                gltf: 'model/gltf+json',
                png: 'image/png',
                jpg: 'image/jpeg',
                jpeg: 'image/jpeg',
                webp: 'image/webp',
                svg: 'image/svg+xml',
                woff2: 'font/woff2',
                woff: 'font/woff',
                ttf: 'font/ttf',
                otf: 'font/otf',
                wav: 'audio/wav',
                mp3: 'audio/mpeg',
                ogg: 'audio/ogg',
                wasm: 'application/wasm',
                bin: 'application/octet-stream',
                fnt: 'text/plain; charset=utf-8',
              };
              const data = await fsp.readFile(absTarget);
              res.writeHead(200, {
                'Content-Type': mimeMap[ext] ?? 'application/octet-stream',
                'Cache-Control': ext === 'html' || ext === 'json' ? 'no-cache' : 'public, max-age=3600',
                'Access-Control-Allow-Origin': '*',
              });
              res.end(data);
              return;
            }
          } catch {
            if (!isRootAssetsFallback) {
              res.writeHead(404);
              res.end('Built game file not found');
              return;
            }
          }
        }
      }

      if (req.method === 'GET' && pathname.startsWith('/hub-blobs/')) {
        const sha = pathname.slice('/hub-blobs/'.length).split('.')[0] ?? '';
        const blob = await hub.getHubBlob(`blob:sha256:${sha}` as BlobRef);
        if (!blob) {
          res.writeHead(404);
          res.end('Hub blob not found');
          return;
        }
        const mime =
          blob.ext === 'png'
            ? 'image/png'
            : blob.ext === 'jpg' || blob.ext === 'jpeg'
              ? 'image/jpeg'
              : blob.ext === 'webp'
                ? 'image/webp'
                : 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(Buffer.from(blob.data));
        return;
      }

      // 5. All /api/* routes require session token
      if (pathname.startsWith('/api/')) {
        if (!checkApiAuth(req, urlObj)) {
          sendJson(res, 401, { error: 'Unauthorized daemon session token' });
          return;
        }

        // SSE live channel (hot reload, lovart job progress, MCP -> viewport RPC)
        if (req.method === 'GET' && pathname === '/api/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, port: boundPort })}\n\n`);
          sseClients.add(res);
          req.on('close', () => {
            sseClients.delete(res);
          });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/bridge/reply') {
          const body = (await readJsonBody(req)) as unknown as StudioBridgeRpcResponse;
          const pending = pendingRpcs.get(body.rpcId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingRpcs.delete(body.rpcId);
            pending.resolve(body);
          }
          sendJson(res, 200, { ok: true });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/health') {
          sendJson(res, 200, { ok: true, port: boundPort });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/info') {
          const active = await storage.getActiveProject();
          const info: DaemonInfo = {
            version: '0.1.0',
            port: boundPort,
            baseUrl,
            mcpHttpUrl,
            mcpStdioBin,
            storageKind: 'node-fs',
            viewportConnected: collab.hasConnectedViewports() || sseClients.size > 0,
            activeProjectId: active?.summary.id ?? null,
            activeProjectName: active?.summary.name ?? null,
            activeProjectPath: active?.summary.rootPath ?? null,
          };
          sendJson(res, 200, info);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/context') {
          const ctx = await indexer.rebuild(true);
          sendJson(res, 200, ctx);
          return;
        }

        // Managed external project runtime (`vite-app` dev server & production build for full-scale games)
        if (req.method === 'GET' && pathname === '/api/runtime/status') {
          sendJson(res, 200, await runtimeManager.getStatus());
          return;
        }
        if (req.method === 'POST' && pathname === '/api/runtime/start') {
          await processes.writeGameplayConfig().catch(() => {});
          sendJson(res, 200, await runtimeManager.start());
          return;
        }
        if (req.method === 'POST' && pathname === '/api/runtime/stop') {
          await runtimeManager.stop();
          sendJson(res, 200, await runtimeManager.getStatus());
          return;
        }
        if (req.method === 'GET' && pathname === '/api/runtime/build-status') {
          sendJson(res, 200, await runtimeManager.getBuildStatus(baseUrl));
          return;
        }
        if (req.method === 'POST' && pathname === '/api/runtime/build') {
          await processes.writeGameplayConfig().catch(() => {});
          const built = await runtimeManager.build(baseUrl);
          broadcastSse('runtime.built', built);
          sendJson(res, built.ok ? 200 : 500, built);
          return;
        }

        // R3 Code-First Domain Atlas & Balance Overrides (/api/domains*)
        if (req.method === 'GET' && pathname === '/api/domains') {
          sendJson(res, 200, await domainAtlas.scanDomains());
          return;
        }
        if (req.method === 'PATCH' && pathname.startsWith('/api/domains/') && pathname.endsWith('/balance')) {
          const domainId = decodeURIComponent(pathname.slice('/api/domains/'.length, -'/balance'.length));
          const body = await readJsonBody(req);
          const table = String(body.table ?? '').trim();
          const key = String(body.key ?? '').trim();
          const rawVal = body.value;
          const value = rawVal === null ? null : Number(rawVal);
          if (!table || !key || (value !== null && !Number.isFinite(value))) {
            sendJson(res, 400, { error: 'Valid table, key, and numeric value (or null) are required' });
            return;
          }
          const updated = await domainAtlas.updateBalanceOverride(domainId, table, key, value);
          let pushedLive = false;
          if (value !== null) {
            pushedLive = devtools.patchGameTable({ domainId, table, key, value });
          }
          broadcastSse('domains.changed', { domainId, table, key, value, pushedLive });
          sendJson(res, 200, { ok: true, overrides: updated.overrides, pushedLive });
          return;
        }
        if (req.method === 'POST' && pathname.startsWith('/api/domains/') && pathname.endsWith('/balance/reset')) {
          const domainId = decodeURIComponent(pathname.slice('/api/domains/'.length, -'/balance/reset'.length));
          const updated = await domainAtlas.resetDomainOverrides(domainId);
          broadcastSse('domains.changed', { domainId, reset: true });
          sendJson(res, 200, { ok: true, overrides: updated.overrides });
          return;
        }
        if (req.method === 'POST' && pathname.startsWith('/api/domains/') && pathname.endsWith('/test')) {
          const domainId = decodeURIComponent(pathname.slice('/api/domains/'.length, -'/test'.length));
          const result = await domainAtlas.runDomainTests(domainId);
          broadcastSse('domains.test', result);
          sendJson(res, 200, result);
          return;
        }

        // R4 Live Vertecs DevTools Bridge (/api/devtools/*)
        if (req.method === 'GET' && pathname === '/api/devtools/status') {
          sendJson(res, 200, devtools.getStatus());
          return;
        }
        if (req.method === 'POST' && pathname === '/api/devtools/exec') {
          const body = await readJsonBody(req);
          const op = String(body.op ?? '').trim();
          if (!op) {
            sendJson(res, 400, { error: 'op is required' });
            return;
          }
          const args = body.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : {};
          const result = await devtools.execGameCommand(op, args);
          sendJson(res, 200, result);
          return;
        }
        if (req.method === 'POST' && pathname === '/api/devtools/patch-table') {
          const body = await readJsonBody(req);
          const table = String(body.table ?? '').trim();
          const key = String(body.key ?? '').trim();
          if (!table || !key || body.value === undefined) {
            sendJson(res, 400, { error: 'table, key, and value are required' });
            return;
          }
          const pushed = devtools.patchGameTable({
            domainId: typeof body.domainId === 'string' ? body.domainId : undefined,
            table,
            key,
            value: body.value as number | string | boolean,
          });
          sendJson(res, 200, { ok: pushed });
          return;
        }

        // R5 Two-Way Level-Craft Workbench APIs (/api/level/*)
        if (req.method === 'GET' && pathname === '/api/level/layout') {
          sendJson(res, 200, await levelCraft.getLayout());
          return;
        }
        if (req.method === 'PUT' && pathname === '/api/level/layout') {
          const body = await readJsonBody(req);
          const saved = await levelCraft.saveLayout(body as never);
          broadcastSse('level.changed', { kind: 'layout', count: saved.placements.length });
          sendJson(res, 200, { ok: true, layout: saved });
          return;
        }
        if (req.method === 'POST' && pathname === '/api/level/scatter') {
          const body = await readJsonBody(req);
          const resScatter = await levelCraft.scatterBiome({
            preset: String(body.preset ?? 'coastal_palms') as LevelScatterPresetId,
            count: typeof body.count === 'number' ? body.count : undefined,
            seed: typeof body.seed === 'number' ? body.seed : undefined,
            centerX: typeof body.centerX === 'number' ? body.centerX : undefined,
            centerZ: typeof body.centerZ === 'number' ? body.centerZ : undefined,
            radius: typeof body.radius === 'number' ? body.radius : undefined,
            minSpacing: typeof body.minSpacing === 'number' ? body.minSpacing : undefined,
            save: body.save !== false,
          });
          broadcastSse('level.changed', { kind: 'scatter', added: resScatter.added.length });
          sendJson(res, 200, { ok: true, ...resScatter });
          return;
        }
        if (req.method === 'POST' && pathname === '/api/level/scatter/clear') {
          const body = await readJsonBody(req);
          const prefix = typeof body.zonePrefix === 'string' ? body.zonePrefix : 'scatter-';
          const saved = await levelCraft.clearScattered(prefix);
          broadcastSse('level.changed', { kind: 'clear', count: saved.placements.length });
          sendJson(res, 200, { ok: true, layout: saved });
          return;
        }
        if (req.method === 'GET' && pathname === '/api/level/biomes') {
          sendJson(res, 200, await levelCraft.getBiomeRules());
          return;
        }
        if (req.method === 'PATCH' && pathname.startsWith('/api/level/biomes/')) {
          const biome = decodeURIComponent(pathname.slice('/api/level/biomes/'.length));
          const body = await readJsonBody(req);
          const { doc: rulesDoc, rule } = await levelCraft.updateBiomeRule(biome, body as never);
          // Push every modified numeric multiplier to live connected game via R4 DevTools!
          for (const field of ['grassMul', 'flowerMul', 'treeDensityMul', 'rockDensityMul', 'reliefMul', 'roadWearMul', 'doodadMul'] as const) {
            if (typeof body[field] === 'number') {
              devtools.patchGameTable({ table: 'LEVEL_CRAFT', key: `${biome}.${field}`, value: rule[field] });
            }
          }
          broadcastSse('level.changed', { kind: 'biome', biome });
          sendJson(res, 200, { ok: true, doc: rulesDoc, rule });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/agent/configs') {
          sendJson(res, 200, {
            mcpHttpUrl,
            mcpStdioBin,
            snippets: buildAgentSetupSnippets({ mcpHttpUrl, mcpStdioBin }),
          });
          return;
        }

        // Projects
        if (req.method === 'GET' && pathname === '/api/projects') {
          const [projects, active] = await Promise.all([
            storage.listProjects(),
            storage.getActiveProject(),
          ]);
          sendJson(res, 200, { projects, active });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/projects') {
          const body = await readJsonBody(req);
          await runtimeManager.stop().catch(() => {});
          const created = await storage.createProject({
            name: String(body.name ?? 'Untitled World'),
            directory: typeof body.directory === 'string' ? body.directory : undefined,
          });
          collab.resetProjectState();
          slotValidator.resetProject(created.summary.id);
          await refreshLockedPaths();
          await processes.writeGameplayConfig().catch(() => {});
          await version.ensureInitialized().catch(() => {});
          await indexer.rebuild(true);
          await compileAllProjectSlots().catch(() => {});
          await creativeWorkspaces.bindProject({
            slug: created.summary.name,
            title: created.summary.name,
            attachedRepoPath: null,
          });
          broadcastSse('project.changed', { projectId: created.summary.id, name: created.summary.name });
          sendJson(res, 201, created);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/projects/open') {
          const body = await readJsonBody(req);
          await runtimeManager.stop().catch(() => {});
          const opened = await storage.openProject(String(body.projectIdOrPath ?? ''));
          assets.invalidateExternalCache();
          collab.resetProjectState();
          slotValidator.resetProject(opened.summary.id);
          await refreshLockedPaths();
          if (opened.doc.workspaceMode !== 'companion-repo') {
            await processes.writeGameplayConfig().catch(() => {});
            await version.ensureInitialized().catch(() => {});
            await compileAllProjectSlots().catch(() => {});
          }
          await indexer.rebuild(true);
          await creativeWorkspaces.bindProject({
            slug: opened.summary.name,
            title: opened.summary.name,
            attachedRepoPath: opened.doc.workspaceMode === 'companion-repo' ? opened.summary.rootPath : null,
          });
          broadcastSse('project.changed', { projectId: opened.summary.id, name: opened.summary.name });
          sendJson(res, 200, opened);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/projects/attach') {
          const body = await readJsonBody(req);
          const repoPath = String(body.path ?? body.repoPath ?? '').trim();
          if (!repoPath) {
            sendJson(res, 400, { error: 'path is required' });
            return;
          }
          await runtimeManager.stop().catch(() => {});
          const attached = await storage.attachRepository(repoPath, {
            name: typeof body.name === 'string' ? body.name : undefined,
          });
          assets.invalidateExternalCache();
          collab.resetProjectState();
          slotValidator.resetProject(attached.summary.id);
          await refreshLockedPaths();
          await indexer.rebuild(true);
          await creativeWorkspaces.bindProject({
            slug: path.basename(attached.summary.rootPath) || attached.summary.name,
            title: attached.summary.name,
            attachedRepoPath: attached.summary.rootPath,
          });
          broadcastSse('project.changed', { projectId: attached.summary.id, name: attached.summary.name });
          sendJson(res, 201, attached);
          return;
        }

        // Project files
        if (req.method === 'GET' && pathname === '/api/files') {
          const prefix = urlObj.searchParams.get('prefix') ?? '';
          sendJson(res, 200, { files: await storage.listFiles(prefix) });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/file') {
          const relPath = urlObj.searchParams.get('path') ?? '';
          const content = await storage.readText(relPath);
          if (content === null) {
            sendJson(res, 404, { error: 'File not found' });
            return;
          }
          sendJson(res, 200, { path: relPath, content, rev: collab.getFileRev(relPath) });
          return;
        }

        if (req.method === 'PUT' && pathname === '/api/file') {
          const body = await readJsonBody(req);
          const relPath = String(body.path ?? '');
          const content = String(body.content ?? '');
          const actorId =
            (typeof body.actorId === 'string' && body.actorId.trim()) ||
            (typeof req.headers['x-orbis-actor'] === 'string' && req.headers['x-orbis-actor'].trim()) ||
            'user:local';
          const expectedRev = typeof body.expectedRev === 'number' ? body.expectedRev : undefined;
          const guard = collab.guardFileWrite(relPath, { actorId, expectedRev });
          if (!guard.ok) {
            sendJson(res, guard.statusCode ?? 409, {
              ok: false,
              error: guard.message,
              currentRev: guard.currentRev,
              holderId: guard.holderId,
              holderName: guard.holderName,
              expiresAt: guard.expiresAt,
            });
            return;
          }
          const resWrite = await storage.writeText(relPath, content);
          const fileRev = collab.bumpFileRev(relPath);
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          sendJson(res, 200, { ok: true, path: relPath, rev: fileRev, projectRev: resWrite.rev });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/blobs') {
          const body = await readJsonBody(req);
          const dataBase64 = String(body.dataBase64 ?? '');
          const mimeType = String(body.mimeType ?? 'application/octet-stream');
          const ext = typeof body.ext === 'string' ? body.ext : undefined;
          const bytes = new Uint8Array(Buffer.from(dataBase64, 'base64'));
          const record = await storage.putBlob(bytes, mimeType, ext);
          sendJson(res, 201, {
            ...record,
            url: `${baseUrl}/blobs/${record.sha256}.${record.ext}`,
          });
          return;
        }

        // ── Asset Full Lifecycle Routes (/api/assets/*) ─────────────────────
        if (req.method === 'GET' && pathname === '/api/assets/audit') {
          const summary = await assets.auditProjectAssets();
          sendJson(res, 200, summary);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/assets/trash') {
          sendJson(res, 200, { items: await assets.listTrash() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/assets/trash') {
          const body = await readJsonBody(req);
          const paths = Array.isArray(body.paths) ? (body.paths as string[]) : [];
          const result = await assets.trashExternalAssets(paths);
          broadcastSse('assets.changed', { trashed: result.trashed.length });
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/assets/trash/restore') {
          const body = await readJsonBody(req);
          const id = String(body.id ?? '').trim();
          const result = await assets.restoreTrashedAsset(id);
          broadcastSse('assets.changed', { restored: id });
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/assets') {
          const kind = (urlObj.searchParams.get('kind') as AssetKind | null) ?? undefined;
          const tag = urlObj.searchParams.get('tag') ?? undefined;
          const groupId = urlObj.searchParams.get('groupId') ?? undefined;
          const activeOnly = urlObj.searchParams.get('activeOnly') === '1';
          const list = await assets.listAssets({ kind, tag, groupId, activeOnly });
          sendJson(res, 200, { version: 1, updatedAt: new Date().toISOString(), assets: list });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/assets/import') {
          const body = await readJsonBody(req);
          const created = await assets.importAsset({
            name: String(body.name ?? 'Imported Asset'),
            kind: typeof body.kind === 'string' ? (body.kind as AssetKind) : undefined,
            mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
            ext: typeof body.ext === 'string' ? body.ext : undefined,
            dataBase64: typeof body.dataBase64 === 'string' ? body.dataBase64 : undefined,
            filePath: typeof body.filePath === 'string' ? body.filePath : undefined,
            groupId: typeof body.groupId === 'string' ? body.groupId : undefined,
            variantKey: typeof body.variantKey === 'string' ? body.variantKey : undefined,
            tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
            width: typeof body.width === 'number' ? body.width : undefined,
            height: typeof body.height === 'number' ? body.height : undefined,
          });
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('assets.changed', { id: created.id });
          sendJson(res, 201, created);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/assets/scan') {
          const body = await readJsonBody(req);
          const folder = typeof body.folder === 'string' && body.folder.trim() ? body.folder.trim() : 'imports';
          const result = await assets.syncDropInFolder(folder);
          if (result.imported.length > 0) {
            void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
            broadcastSse('assets.changed', { scanned: result.scanned, imported: result.imported.length });
          }
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/assets/gc') {
          const body = await readJsonBody(req);
          const gitRefs = await version.listReachableBlobRefs().catch(() => new Set<string>());
          const gc = await assets.gcOrphanBlobs({
            dryRun: body.dryRun !== false,
            extraReachableRefs: gitRefs,
          });
          sendJson(res, 200, gc);
          return;
        }

        if (req.method === 'PATCH' && pathname.startsWith('/api/assets/')) {
          const id = decodeURIComponent(pathname.slice('/api/assets/'.length));
          const body = await readJsonBody(req);
          const updated = await assets.updateAsset(id, {
            name: typeof body.name === 'string' ? body.name : undefined,
            tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
            locked: typeof body.locked === 'boolean' ? body.locked : undefined,
            variantKey: typeof body.variantKey === 'string' ? body.variantKey : undefined,
          });
          broadcastSse('assets.changed', { id });
          sendJson(res, 200, updated);
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/api/assets/') && pathname.endsWith('/versions')) {
          const id = decodeURIComponent(pathname.slice('/api/assets/'.length, -'/versions'.length));
          try {
            const stack = await assets.listAssetVersions(id);
            sendJson(res, 200, stack);
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 404, { error: msg });
          }
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/assets/') && pathname.endsWith('/activate')) {
          const id = decodeURIComponent(pathname.slice('/api/assets/'.length, -'/activate'.length));
          const result = await assets.activateVersion(id);
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('assets.changed', { id });
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/assets/') && pathname.endsWith('/fork')) {
          const id = decodeURIComponent(pathname.slice('/api/assets/'.length, -'/fork'.length));
          const body = await readJsonBody(req);
          const forked = await assets.forkAsset(id, {
            newName: typeof body.newName === 'string' ? body.newName : undefined,
          });
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('assets.changed', { id: forked.id });
          sendJson(res, 201, forked);
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/assets/')) {
          const id = decodeURIComponent(pathname.slice('/api/assets/'.length));
          const force = urlObj.searchParams.get('force') === '1';
          try {
            const deleted = await assets.deleteAsset(id, { force });
            void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
            broadcastSse('assets.changed', { id });
            sendJson(res, 200, deleted);
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 409, { error: msg });
          }
          return;
        }

        // ── Real .git x CAS Version Control Routes (/api/version/*) ─────────
        if (req.method === 'GET' && pathname === '/api/version/history') {
          const limit = Number(urlObj.searchParams.get('limit') ?? 30);
          sendJson(res, 200, await version.getHistory(Number.isFinite(limit) ? limit : 30));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/version/snapshot') {
          const body = await readJsonBody(req);
          const saved = await version.snapshot(String(body.message ?? 'Studio Snapshot'));
          broadcastSse('version.changed', saved);
          sendJson(res, 201, saved);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/version/restore') {
          const body = await readJsonBody(req);
          const restored = await version.restore(String(body.ref ?? ''));
          const ctx = await indexer.rebuild(true);
          broadcastSse('context.updated', ctx);
          broadcastSse('version.changed', restored);
          sendJson(res, 200, restored);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/version/branches') {
          sendJson(res, 200, { branches: await version.listBranches() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/version/branches') {
          const body = await readJsonBody(req);
          const branches = await version.createBranch(String(body.name ?? ''));
          broadcastSse('version.changed', { branches });
          sendJson(res, 201, { branches });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/version/switch') {
          const body = await readJsonBody(req);
          const history = await version.switchBranch(String(body.name ?? ''));
          const ctx = await indexer.rebuild(true);
          broadcastSse('context.updated', ctx);
          broadcastSse('version.changed', history);
          sendJson(res, 200, history);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/version/diff') {
          const fromRef = urlObj.searchParams.get('from') ?? 'HEAD~1';
          const toRef = urlObj.searchParams.get('to') ?? 'HEAD';
          sendJson(res, 200, await version.semanticDiff(fromRef, toRef));
          return;
        }

        // ── Personal Asset & Workflow Hub Routes (/api/hub/*) ───────────────
        if (req.method === 'GET' && pathname === '/api/hub') {
          const query = urlObj.searchParams.get('q') ?? undefined;
          const kind = (urlObj.searchParams.get('kind') as HubItemKind | null) ?? undefined;
          const tag = urlObj.searchParams.get('tag') ?? undefined;
          sendJson(res, 200, { items: await hub.search({ query, kind, tag }) });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/hub/save') {
          const body = await readJsonBody(req);
          const saved = await hub.saveFromProject({
            kind: String(body.kind ?? 'asset') as HubItemKind,
            sourceIdOrPath: String(body.sourceIdOrPath ?? ''),
            name: typeof body.name === 'string' ? body.name : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
          });
          sendJson(res, 201, saved);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/hub/') && pathname.endsWith('/install')) {
          const id = decodeURIComponent(pathname.slice('/api/hub/'.length, -'/install'.length));
          const body = await readJsonBody(req);
          const installed = await hub.installToProject(id, {
            targetName: typeof body.targetName === 'string' ? body.targetName : undefined,
          });
          const ctx = await indexer.rebuild(true);
          broadcastSse('context.updated', ctx);
          broadcastSse('assets.changed', { installed });
          sendJson(res, 200, installed);
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/api/hub/')) {
          const id = decodeURIComponent(pathname.slice('/api/hub/'.length));
          const item = await hub.inspect(id);
          if (!item) {
            sendJson(res, 404, { error: `Hub item not found: ${id}` });
            return;
          }
          sendJson(res, 200, item);
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/hub/')) {
          const id = decodeURIComponent(pathname.slice('/api/hub/'.length));
          sendJson(res, 200, await hub.deleteItem(id));
          return;
        }

        // ── Custom Editor Pipeline Engine Routes (/api/editors/*) ───────────
        if (req.method === 'GET' && pathname === '/api/editors/capabilities') {
          sendJson(res, 200, { capabilities: await pipelines.listCapabilities() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/editors/capabilities') {
          const body = (await readJsonBody(req)) as unknown as EditorCapability;
          const saved = await pipelines.saveCapability(body);
          broadcastSse('editors.changed', { id: saved.id });
          sendJson(res, 201, saved);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/editors/trust') {
          const body = await readJsonBody(req);
          const trusted = await pipelines.setToolTrusted(String(body.capabilityId ?? ''), Boolean(body.trusted));
          sendJson(res, 200, { trusted });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/editors/runs') {
          sendJson(res, 200, { runs: pipelines.listRuns() });
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/api/editors/runs/')) {
          const runId = decodeURIComponent(pathname.slice('/api/editors/runs/'.length));
          const run = pipelines.getRun(runId);
          if (!run) {
            sendJson(res, 404, { error: `Run not found: ${runId}` });
            return;
          }
          sendJson(res, 200, run);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/editors/runs/') && pathname.endsWith('/resume')) {
          const runId = decodeURIComponent(pathname.slice('/api/editors/runs/'.length, -'/resume'.length));
          const body = await readJsonBody(req);
          const resumed = await pipelines.resumeRun(runId, {
            approved: Boolean(body.approved),
            reason: typeof body.reason === 'string' ? body.reason : undefined,
            selectedCandidateIndex:
              typeof body.selectedCandidateIndex === 'number' ? body.selectedCandidateIndex : undefined,
            overrideOutputs:
              body.overrideOutputs && typeof body.overrideOutputs === 'object'
                ? (body.overrideOutputs as Record<string, unknown>)
                : undefined,
          });
          if (resumed.status === 'completed' && (resumed.publishedActions?.length ?? 0) > 0) {
            void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
            broadcastSse('assets.changed', { runId });
          }
          sendJson(res, 200, resumed);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/editors') {
          const [editors, capabilities, runs] = await Promise.all([
            pipelines.listEditors(),
            pipelines.listCapabilities(),
            Promise.resolve(pipelines.listRuns()),
          ]);
          sendJson(res, 200, { editors, capabilities, runs });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/editors') {
          const body = (await readJsonBody(req)) as unknown as CustomEditorPipeline;
          const saved = await pipelines.saveEditor(body);
          broadcastSse('editors.changed', { id: saved.id });
          sendJson(res, 201, saved);
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/editors/')) {
          const editorId = decodeURIComponent(pathname.slice('/api/editors/'.length));
          const removed = await pipelines.deleteEditor(editorId);
          broadcastSse('editors.changed', { id: editorId });
          sendJson(res, 200, removed);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/editors/') && pathname.endsWith('/run')) {
          const editorId = decodeURIComponent(pathname.slice('/api/editors/'.length, -'/run'.length));
          const body = await readJsonBody(req);
          const run = await pipelines.runEditor(
            editorId,
            (body.inputs as Record<string, unknown>) ?? {},
            {
              skipCache: Boolean(body.skipCache),
              targetEntityId: typeof body.targetEntityId === 'string' ? body.targetEntityId : undefined,
            },
          );
          if (run.status === 'completed' && (run.publishedActions?.length ?? 0) > 0) {
            void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
            broadcastSse('assets.changed', { runId: run.runId });
          }
          sendJson(res, 200, run);
          return;
        }

        // Native esbuild TS/TSX multi-file hot-reload compiler + Multi-Slot Validation
        if (req.method === 'POST' && pathname === '/api/compile') {
          const body = await readJsonBody(req);
          const relPath = String(body.path ?? 'scripts/plugins/gameplay.starter.ts');
          const source =
            typeof body.source === 'string'
              ? body.source
              : ((await storage.readText(relPath)) ?? '');
          const compiled = await compileStudioScript(relPath, source, {
            projectRoot: storage.getActiveRootPath() ?? undefined,
          });
          sendJson(res, compiled.ok ? 200 : 400, compiled);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/scripts/slots') {
          const existing = collab.getActiveSlotBundles();
          const bundles = existing.length > 0 ? existing : await compileAllProjectSlots();
          sendJson(res, 200, { slots: bundles, status: collab.getStatusSnapshot().slots });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/scripts/compile-slot') {
          const body = await readJsonBody(req);
          const relPath = String(body.path ?? 'scripts/plugins/gameplay.starter.ts');
          const source = typeof body.source === 'string' ? body.source : undefined;
          const strict = Boolean(body.strict);
          const result = await compileAndValidateSlot(relPath, source, {
            authorId: typeof body.actorId === 'string' ? body.actorId : 'user:local',
            commit: body.commit !== false,
            strict,
          });
          const ok = Boolean(result.ok) && (result.validation as { ok?: boolean } | undefined)?.ok !== false;
          sendJson(res, ok ? 200 : 400, result);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/scripts/proposals') {
          const body = await readJsonBody(req);
          const slot = String(body.slot ?? '').trim();
          const label = String(body.label ?? '').trim();
          const source = String(body.source ?? '');
          if (!slot || !label || !source.trim()) {
            sendJson(res, 400, { error: 'slot, label, and source are required' });
            return;
          }
          const result = await registerSlotProposal({
            slot,
            label,
            source,
            actorId: typeof body.actorId === 'string' ? body.actorId : 'agent:local',
            authorName: typeof body.authorName === 'string' ? body.authorName : 'AI Agent',
          });
          sendJson(res, result.ok ? 201 : 400, result);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/scripts/proposals/audition') {
          const body = await readJsonBody(req);
          const slot = String(body.slot ?? '').trim();
          const proposalId = String(body.proposalId ?? '').trim();
          const bundle = collab.auditionSlotProposal(slot, proposalId);
          if (!bundle) {
            sendJson(res, 404, { error: `Proposal "${proposalId}" not found in slot "${slot}"` });
            return;
          }
          broadcastSse('slot.swapped', { bundle });
          sendJson(res, 200, { ok: true, bundle });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/scripts/proposals/adopt') {
          const body = await readJsonBody(req);
          const slot = String(body.slot ?? '').trim();
          const proposalId = String(body.proposalId ?? '').trim();
          const proposal = collab.getSlotProposal(slot, proposalId);
          if (!proposal) {
            sendJson(res, 404, { error: `Proposal "${proposalId}" not found in slot "${slot}"` });
            return;
          }
          await storage.writeText(proposal.relPath, proposal.source);
          collab.bumpFileRev(proposal.relPath);
          const compiled = await compileAndValidateSlot(proposal.relPath, proposal.source, {
            authorId: proposal.authorId,
            commit: true,
          });
          collab.clearSlotProposals(slot);
          sendJson(res, 200, { ok: true, slot, relPath: proposal.relPath, compiled });
          return;
        }

        // ── Multi-Agent / Multi-User Collaboration Routes (/api/collab/*) ───
        if (req.method === 'GET' && pathname === '/api/collab/status') {
          sendJson(res, 200, collab.getStatusSnapshot());
          return;
        }

        if (req.method === 'POST' && pathname === '/api/collab/claim') {
          const body = await readJsonBody(req);
          const targetPath = String(body.targetPath ?? '').trim();
          const actorId = String(body.actorId ?? 'user:local').trim();
          const ttlMs = typeof body.ttlMs === 'number' ? body.ttlMs : 90_000;
          if (!targetPath) {
            sendJson(res, 400, { error: 'targetPath is required' });
            return;
          }
          if (actorId.startsWith('agent:')) {
            collab.upsertAgentActor({
              actorId,
              displayName: typeof body.displayName === 'string' ? body.displayName : actorId,
            });
          }
          const resLease = collab.acquireLease(targetPath, actorId, ttlMs);
          sendJson(res, resLease.ok ? 200 : 409, resLease);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/collab/release') {
          const body = await readJsonBody(req);
          const targetPath = typeof body.targetPath === 'string' ? body.targetPath.trim() : undefined;
          const actorId = String(body.actorId ?? 'user:local').trim();
          const released = collab.releaseLease(targetPath, actorId);
          sendJson(res, 200, { ok: true, released });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/collab/lan-invite') {
          const body = await readJsonBody(req);
          const room = collab.enableLanInvite(typeof body.token === 'string' ? body.token : undefined);
          sendJson(res, 200, { ok: true, room });
          return;
        }

        // ── Natural-Language Gameplay Process Routes (/api/processes/*) ─────
        if (req.method === 'GET' && pathname === '/api/processes') {
          sendJson(res, 200, { processes: await processes.listProcesses() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/processes') {
          const body = await readJsonBody(req);
          const created = await processes.createProcess({
            id: typeof body.id === 'string' ? body.id : undefined,
            title: typeof body.title === 'string' ? body.title : undefined,
            rawIdea: String(body.rawIdea ?? ''),
            summary: typeof body.summary === 'string' ? body.summary : undefined,
            triggers: Array.isArray(body.triggers) ? (body.triggers as string[]) : undefined,
            emits: Array.isArray(body.emits) ? (body.emits as string[]) : undefined,
            reads: Array.isArray(body.reads) ? (body.reads as string[]) : undefined,
            writes: Array.isArray(body.writes) ? (body.writes as string[]) : undefined,
          });
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('processes.changed', { id: created.id });
          sendJson(res, 201, created);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/processes/') && pathname.endsWith('/answer')) {
          const id = decodeURIComponent(pathname.slice('/api/processes/'.length, -'/answer'.length));
          const body = await readJsonBody(req);
          const updated = await processes.answerQuestions(id, {
            answers:
              body.answers && typeof body.answers === 'object'
                ? (body.answers as Record<string, string>)
                : undefined,
            acceptRecommended: Boolean(body.acceptRecommended),
          });
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('processes.changed', { id });
          sendJson(res, 200, updated);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/processes/') && pathname.endsWith('/toggle')) {
          const id = decodeURIComponent(pathname.slice('/api/processes/'.length, -'/toggle'.length));
          const body = await readJsonBody(req);
          const updated = await processes.toggleProcess(id, Boolean(body.enabled));
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('processes.changed', { id, enabled: updated.enabled });
          sendJson(res, 200, updated);
          return;
        }

        if (req.method === 'PATCH' && pathname.startsWith('/api/processes/')) {
          const id = decodeURIComponent(pathname.slice('/api/processes/'.length));
          const body = await readJsonBody(req);
          const updated = await processes.updateProcess(id, body as never);
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('processes.changed', { id });
          sendJson(res, 200, updated);
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/processes/')) {
          const id = decodeURIComponent(pathname.slice('/api/processes/'.length));
          const resDel = await processes.deleteProcess(id);
          void indexer.rebuild(true).then((ctx) => broadcastSse('context.updated', ctx)).catch(() => {});
          broadcastSse('processes.changed', { id });
          sendJson(res, 200, resDel);
          return;
        }

        // ── W2: Five-Domain Runtime Inspect & @Mention Inbox Routes (`/api/mentions/*`) ──
        if (req.method === 'GET' && pathname === '/api/mentions') {
          const status = urlObj.searchParams.get('status') === 'all' ? 'all' : 'open';
          sendJson(res, 200, { mentions: await mentions.listMentions(status) });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/mentions') {
          const body = (await readJsonBody(req)) as unknown as CreateMentionRequest;
          const created = await mentions.createMention(body);
          sendJson(res, 201, created);
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/api/mentions/') && pathname.endsWith('/screenshot.png')) {
          const id = decodeURIComponent(pathname.slice('/api/mentions/'.length, -'/screenshot.png'.length));
          const inspected = await mentions.inspectMention(id);
          if (!inspected?.localScreenshotPath) {
            sendJson(res, 404, { error: 'Screenshot not found' });
            return;
          }
          const bytes = await fsp.readFile(inspected.localScreenshotPath).catch(() => null);
          if (!bytes) {
            sendJson(res, 404, { error: 'Screenshot file missing' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': String(bytes.byteLength),
            'Cache-Control': 'no-cache',
          });
          res.end(bytes);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/mentions/') && pathname.endsWith('/resolve')) {
          const id = decodeURIComponent(pathname.slice('/api/mentions/'.length, -'/resolve'.length));
          const body = await readJsonBody(req);
          const resolved = await mentions.resolveMention(id, String(body.summary ?? 'Resolved'), 'user:creator');
          sendJson(res, resolved ? 200 : 404, resolved ?? { error: 'Mention not found' });
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/mentions/') && pathname.endsWith('/dismiss')) {
          const id = decodeURIComponent(pathname.slice('/api/mentions/'.length, -'/dismiss'.length));
          const ok = await mentions.dismissMention(id);
          sendJson(res, ok ? 200 : 404, { ok });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/devtools/arm') {
          const body = await readJsonBody(req);
          const armed = devtools.armRuntimeInspect(body.enabled !== false);
          sendJson(res, 200, { ok: armed });
          return;
        }

        // ── W3 + W4 + W5: Independent Process Canvas, Repo Lens, Dual-Route Publish & Gameplay Loop ──
        if (req.method === 'GET' && pathname === '/api/canvas/workspaces') {
          sendJson(res, 200, {
            activeSlug: canvasWorkspaces.getActiveSlug(),
            workspaces: await canvasWorkspaces.listWorkspaces(),
          });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/workspaces') {
          const body = await readJsonBody(req);
          const slug = String(body.slug ?? 'default');
          const title = typeof body.title === 'string' ? body.title : undefined;
          const snapshot = await canvasWorkspaces.openWorkspace(slug, title);
          sendJson(res, 200, { activeSlug: canvasWorkspaces.getActiveSlug(), snapshot });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/canvas/snapshot') {
          sendJson(res, 200, {
            activeSlug: canvasWorkspaces.getActiveSlug(),
            snapshot: await canvasWorkspaces.getSnapshot(),
            workshops: workshopHub.listWorkshops(),
          });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/apply') {
          const body = (await readJsonBody(req)) as unknown as CanvasMutationEnvelope;
          const applied = await canvasWorkspaces.applyMutations(body);
          sendJson(res, 200, applied);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/undo') {
          const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
          const undone = await canvasWorkspaces.undo({
            actorId: typeof body.actorId === 'string' ? body.actorId : undefined,
            targetOperationId: typeof body.targetOperationId === 'string' ? body.targetOperationId : undefined,
          });
          sendJson(res, 200, undone);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/bind-repo') {
          const body = await readJsonBody(req);
          const summary = await canvasWorkspaces.bindRepository({
            repoId: typeof body.repoId === 'string' ? body.repoId : undefined,
            name: typeof body.name === 'string' ? body.name : undefined,
            localRootPath: String(body.localRootPath ?? ''),
            sharedVaultPath: typeof body.sharedVaultPath === 'string' ? body.sharedVaultPath : undefined,
            engineKind:
              body.engineKind === 'vertecs' || body.engineKind === 'godot' || body.engineKind === 'custom'
                ? body.engineKind
                : undefined,
          });
          sendJson(res, 200, summary);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/canvas/repo-lens') {
          const repoId = urlObj.searchParams.get('repoId') ?? undefined;
          const filter = (urlObj.searchParams.get('filter') ?? 'all') as 'all' | RepoLensHealth;
          sendJson(res, 200, await canvasWorkspaces.auditRepoLens(repoId, filter));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/pull-repo-item') {
          const body = await readJsonBody(req);
          const node = await canvasWorkspaces.pullRepoItemToCanvas(String(body.repoId ?? ''), {
            id: String(body.id ?? ''),
            kind: body.kind === 'domain' ? 'domain' : 'asset',
            label: String(body.label ?? ''),
            relativePath: String(body.relativePath ?? ''),
          });
          sendJson(res, 200, { node });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/canvas/publish') {
          const body = await readJsonBody(req);
          const receipts = await canvasWorkspaces.publishToRepo({
            nodeIds: Array.isArray(body.nodeIds) ? body.nodeIds.map((x) => String(x)) : [],
            targetRepoId: typeof body.targetRepoId === 'string' ? body.targetRepoId : undefined,
            deliveryRoute:
              body.deliveryRoute === 'shared_vault' || body.deliveryRoute === 'game_local'
                ? body.deliveryRoute
                : undefined,
          });
          sendJson(res, 200, { receipts });
          return;
        }

        if (req.method === 'GET' && pathname.startsWith('/api/canvas/blobs/')) {
          const sha = pathname.slice('/api/canvas/blobs/'.length).split('.')[0] ?? '';
          const buf = await canvasWorkspaces.readWorkspaceBlob(sha);
          if (!buf) {
            sendJson(res, 404, { error: 'Workspace blob not found' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': pathname.endsWith('.glb') ? 'model/gltf-binary' : 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
          });
          res.end(buf);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/gameplay-loop/step') {
          const body = await readJsonBody(req);
          const result = await canvasWorkspaces.stepGameplayLoop({
            nodeId: String(body.nodeId ?? ''),
            invokedActionId: typeof body.invokedActionId === 'string' ? body.invokedActionId : undefined,
            reset: Boolean(body.reset),
            seed: typeof body.seed === 'number' ? body.seed : undefined,
            enabledModuleIds: Array.isArray(body.enabledModuleIds)
              ? body.enabledModuleIds.map((x) => String(x))
              : undefined,
          });
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/gameplay-loop/simulate') {
          const body = await readJsonBody(req);
          const trace = await canvasWorkspaces.batchSimulateGameplayLoop({
            nodeId: String(body.nodeId ?? ''),
            steps: typeof body.steps === 'number' ? body.steps : 150,
            seed: typeof body.seed === 'number' ? body.seed : 42,
            enabledModuleIds: Array.isArray(body.enabledModuleIds)
              ? body.enabledModuleIds.map((x) => String(x))
              : undefined,
          });
          sendJson(res, 200, trace);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/gameplay-loop/handoff') {
          const body = await readJsonBody(req);
          const handoff = await canvasWorkspaces.handoffGameplayLoopToAgent({
            nodeId: String(body.nodeId ?? ''),
            steps: typeof body.steps === 'number' ? body.steps : 120,
            seed: typeof body.seed === 'number' ? body.seed : 42,
            userNote: typeof body.userNote === 'string' ? body.userNote : undefined,
            targetDomainName: typeof body.targetDomainName === 'string' ? body.targetDomainName : undefined,
          });
          sendJson(res, 201, handoff);
          return;
        }

        // Unified Platform-Agnostic Media Gateway routes (/api/media/*)
        if (req.method === 'GET' && pathname === '/api/media/providers') {
          const includeCredits = urlObj.searchParams.get('credits') !== '0';
          sendJson(res, 200, { providers: await media.listProviders(includeCredits) });
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/media/providers/') && pathname.endsWith('/oauth/start')) {
          const id = pathname.slice('/api/media/providers/'.length, -'/oauth/start'.length);
          const provider = media.getProvider(id);
          if (!provider.startOAuth) {
            sendJson(res, 400, { error: `Provider "${id}" does not support OAuth` });
            return;
          }
          const redirectUri = `${baseUrl}/oauth/${id}/callback`;
          sendJson(res, 200, provider.startOAuth(redirectUri));
          return;
        }

        if (req.method === 'PUT' && pathname.startsWith('/api/media/providers/') && pathname.endsWith('/credentials')) {
          const id = pathname.slice('/api/media/providers/'.length, -'/credentials'.length);
          const provider = media.getProvider(id);
          if (!provider.setCredentials) {
            sendJson(res, 400, { error: `Provider "${id}" does not accept credentials` });
            return;
          }
          const body = await readJsonBody(req);
          const status = await provider.setCredentials(body);
          broadcastSse('media.auth', status);
          sendJson(res, 200, status);
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/media/providers/') && pathname.endsWith('/credentials')) {
          const id = pathname.slice('/api/media/providers/'.length, -'/credentials'.length);
          const provider = media.getProvider(id);
          if (!provider.disconnect) {
            sendJson(res, 400, { error: `Provider "${id}" cannot disconnect` });
            return;
          }
          const status = await provider.disconnect();
          broadcastSse('media.auth', status);
          sendJson(res, 200, status);
          return;
        }

        if (req.method === 'GET' && pathname === '/api/media/models') {
          const provider = urlObj.searchParams.get('provider') ?? undefined;
          const kind = (urlObj.searchParams.get('kind') as MediaKind | null) ?? undefined;
          sendJson(res, 200, { models: await media.listModels({ provider, kind }) });
          return;
        }

        if (req.method === 'GET' && pathname === '/api/media/schema') {
          const model = urlObj.searchParams.get('model') ?? '';
          const provider = urlObj.searchParams.get('provider') ?? undefined;
          if (!model) {
            sendJson(res, 400, { error: 'model query param is required' });
            return;
          }
          sendJson(res, 200, await media.describeModel(model, provider));
          return;
        }

        if (req.method === 'GET' && pathname === '/api/media/jobs') {
          sendJson(res, 200, { jobs: media.listJobs() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/media/generate/image') {
          const body = (await readJsonBody(req)) as unknown as OrbisImageRequest;
          const job = await media.generateImage(body);
          sendJson(res, 202, job);
          return;
        }

        if (req.method === 'POST' && pathname === '/api/media/generate/video') {
          const body = (await readJsonBody(req)) as unknown as OrbisVideoRequest;
          const job = await media.generateVideo(body);
          sendJson(res, 202, job);
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/media/jobs/') && pathname.endsWith('/cancel')) {
          const jobId = pathname.slice('/api/media/jobs/'.length, -'/cancel'.length);
          const job = await media.cancelJob(jobId);
          sendJson(res, job ? 200 : 404, job ?? { error: 'Job not found' });
          return;
        }

        // ── Creative OS `.creative/` Filesystem Context Kernel Routes (`/api/creative/*`) ──
        if (req.method === 'GET' && pathname === '/api/creative/workspace') {
          const info = await creativeWorkspaces.getWorkspaceInfo();
          const agentsMarkdown = await fsp.readFile(info.agentsMdPath, 'utf8').catch(() => '');
          sendJson(res, 200, { ...info, agentsMarkdown, workshops: workshopHub.listWorkshops() });
          return;
        }

        if (req.method === 'POST' && pathname === '/api/creative/bind') {
          const body = await readJsonBody(req);
          const info = await creativeWorkspaces.bindProject({
            slug: String(body.slug ?? 'my-first-world'),
            title: typeof body.title === 'string' ? body.title : undefined,
            attachedRepoPath: typeof body.attachedRepoPath === 'string' ? body.attachedRepoPath : null,
          });
          sendJson(res, 200, info);
          return;
        }

        if (req.method === 'PATCH' && pathname === '/api/creative/charter') {
          const body = (await readJsonBody(req)) as unknown as UpdateCharterRequest;
          sendJson(res, 200, await creativeWorkspaces.updateCharter(body));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/creative/milestones') {
          const body = (await readJsonBody(req)) as unknown as CreateMilestoneRequest;
          sendJson(res, 201, await creativeWorkspaces.createMilestone(body));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/creative/scratch') {
          const body = (await readJsonBody(req)) as unknown as CreateScratchRequest;
          sendJson(res, 201, await creativeWorkspaces.createScratchItem(body));
          return;
        }

        if (req.method === 'DELETE' && pathname.startsWith('/api/creative/scratch/')) {
          const id = decodeURIComponent(pathname.slice('/api/creative/scratch/'.length));
          sendJson(res, 200, await creativeWorkspaces.deleteScratchItem(id));
          return;
        }

        if (req.method === 'POST' && pathname.startsWith('/api/creative/scratch/') && pathname.endsWith('/promote')) {
          const scratchId = decodeURIComponent(pathname.slice('/api/creative/scratch/'.length, -'/promote'.length));
          const body = (await readJsonBody(req)) as unknown as Omit<PromoteScratchRequest, 'scratchId'>;
          sendJson(res, 201, await creativeWorkspaces.promoteScratchToDeliverable({ ...body, scratchId }));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/creative/deliverables') {
          const body = (await readJsonBody(req)) as unknown as CreateDeliverableRequest;
          sendJson(res, 201, await creativeWorkspaces.createDeliverable(body));
          return;
        }

        if (req.method === 'PATCH' && /^\/api\/creative\/deliverables\/[^/]+$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length));
          const body = (await readJsonBody(req)) as unknown as UpdateDeliverableRequest;
          sendJson(res, 200, await creativeWorkspaces.updateDeliverable(id, body));
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/dod$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/dod'.length));
          const body = await readJsonBody(req);
          sendJson(
            res,
            200,
            await creativeWorkspaces.toggleDeliverableDod(id, Number(body.index ?? 0), Boolean(body.done)),
          );
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/work-order$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/work-order'.length));
          const body = await readJsonBody(req);
          try {
            const order = await creativeWorkspaces.buildWorkOrder(id, Boolean(body.markInProgress));
            sendJson(res, 200, order);
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { error: msg });
          }
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/run-workshop$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/run-workshop'.length));
          const body = await readJsonBody(req);
          const snap = await creativeWorkspaces.getSnapshot();
          const deliv = snap.deliverables.find((d) => d.id === id);
          if (!deliv) {
            sendJson(res, 404, { error: `Deliverable "${id}" not found` });
            return;
          }
          const workshopId = String(body.workshopId ?? deliv.workshopId ?? 'orbis.clay-diorama');
          const inputs =
            body.inputs && typeof body.inputs === 'object'
              ? (body.inputs as Record<string, unknown>)
              : (deliv.workshopInputs ?? {});
          const summary = await workshopHub.runWorkshop({
            workshopId,
            inputs,
            deliverableId: id,
            actorId: 'user:studio',
          });
          const info = await creativeWorkspaces.getWorkspaceInfo();
          sendJson(res, 200, { summary, info });
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/overlay$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/overlay'.length));
          const body = await readJsonBody(req);
          if (body.action === 'clear') {
            const cleared = await devtools.clearSessionOverlay(
              typeof body.targetKey === 'string' ? body.targetKey : undefined,
            );
            sendJson(res, 200, cleared);
            return;
          }
          const snap = await creativeWorkspaces.getSnapshot();
          const deliv = snap.deliverables.find((d) => d.id === id);
          if (!deliv || !deliv.adoptedArtifact) {
            sendJson(res, 400, { error: 'Deliverable has no adopted candidate artifact yet' });
            return;
          }
          const relNoPrefix = deliv.adoptedArtifact.replace(/^artifacts\//, '');
          const artifactUrl = `${baseUrl}/creative-artifacts/${relNoPrefix}`;
          const targetKey =
            typeof body.targetKey === 'string' && body.targetKey.trim()
              ? body.targetKey.trim()
              : deliv.id;
          const applied = await devtools.applySessionOverlay({
            kind: deliv.kind === 'ui-theme' ? 'ui-theme' : deliv.kind === 'gameplay' ? 'table' : 'glb',
            targetKey,
            artifactUrl,
            deliverableId: deliv.id,
            candidateId: deliv.adoptedCandidateId,
          });
          sendJson(res, 200, { ...applied, artifactUrl, targetKey });
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/reject$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/reject'.length));
          const body = (await readJsonBody(req)) as unknown as RejectDeliverableRequest;
          sendJson(res, 200, await creativeWorkspaces.rejectDeliverable(id, body));
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/deliverables\/[^/]+\/sign-off$/.test(pathname)) {
          const id = decodeURIComponent(pathname.slice('/api/creative/deliverables/'.length, -'/sign-off'.length));
          sendJson(res, 200, await creativeWorkspaces.signOffAndPublishDeliverable(id));
          return;
        }

        if (req.method === 'POST' && pathname === '/api/creative/inbox') {
          const body = await readJsonBody(req);
          sendJson(
            res,
            201,
            await creativeWorkspaces.createInboxTicket({
              sourceDomain:
                body.sourceDomain === 'stage_3d' ||
                body.sourceDomain === 'stage_ui' ||
                body.sourceDomain === 'runtime_3d' ||
                body.sourceDomain === 'runtime_ui'
                  ? body.sourceDomain
                  : 'canvas_node',
              deliverableId: typeof body.deliverableId === 'string' ? body.deliverableId : undefined,
              targetLabel: String(body.targetLabel ?? '画布元素'),
              repoTargets: Array.isArray(body.repoTargets) ? body.repoTargets.map(String) : [],
              userNote: String(body.userNote ?? ''),
              screenshotDataUrl: typeof body.screenshotDataUrl === 'string' ? body.screenshotDataUrl : undefined,
            }),
          );
          return;
        }

        if (req.method === 'POST' && /^\/api\/creative\/inbox\/[^/]+\/resolve$/.test(pathname)) {
          const ticketId = decodeURIComponent(pathname.slice('/api/creative/inbox/'.length, -'/resolve'.length));
          const body = await readJsonBody(req);
          sendJson(
            res,
            200,
            await creativeWorkspaces.resolveInboxTicket({
              ticketId,
              summary: String(body.summary ?? '已完成修改'),
              markDeliverableInReview: Boolean(body.markDeliverableInReview),
            }),
          );
          return;
        }

        if (req.method === 'PATCH' && pathname === '/api/creative/layout') {
          const body = (await readJsonBody(req)) as unknown as UpdateCreativeBoardLayoutRequest;
          sendJson(res, 200, await creativeWorkspaces.updateBoardLayout(body));
          return;
        }
      }

      // SPA fallback to `<staticDir>/index.html` in Browser / Headless-Web mode
      if (resolvedStaticDir && (req.method === 'GET' || req.method === 'HEAD') && !isDaemonReservedPath) {
        const indexFile = path.join(resolvedStaticDir, 'index.html');
        const st = await fsp.stat(indexFile).catch(() => null);
        if (st?.isFile()) {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          });
          if (req.method === 'HEAD') {
            res.end();
          } else {
            res.end(await fsp.readFile(indexFile));
          }
          return;
        }
      }

      sendJson(res, 404, { error: `Not found: ${pathname}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: msg });
    }
  });

  // ── WebSocket Channels (`/ws/collab` & R4 `/ws/devtools`) ──
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    try {
      const urlObj = new URL(req.url ?? '/', baseUrl);
      if (urlObj.pathname === '/ws/devtools') {
        // Local DEV-only probe from any Vertecs game running on localhost
        const remote = req.socket.remoteAddress ?? '';
        const isLocal =
          remote === '127.0.0.1' ||
          remote === '::1' ||
          remote === '::ffff:127.0.0.1' ||
          checkApiAuth(req, urlObj);
        if (!isLocal) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
          devtools.attachSocket(ws);
        });
        return;
      }
      if (urlObj.pathname !== '/ws/collab') {
        socket.destroy();
        return;
      }
      if (!checkApiAuth(req, urlObj)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        let clientId = urlObj.searchParams.get('clientId')?.trim() || `cli_${crypto.randomBytes(5).toString('hex')}`;
        const sendFrame = (frame: unknown) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(frame));
          }
        };

        let registered = collab.registerClient(clientId, sendFrame, {
          displayName: urlObj.searchParams.get('name') ?? undefined,
        });
        sendFrame({
          type: 'welcome',
          clientId,
          actor: registered.actor,
          isPrimaryViewport: registered.isPrimaryViewport,
          status: collab.getStatusSnapshot(),
        });

        ws.on('message', (raw) => {
          try {
            const frame = JSON.parse(String(raw)) as CollabClientFrame;
            if (!frame || typeof frame !== 'object') return;
            switch (frame.type) {
              case 'hello': {
                if (frame.clientId && frame.clientId !== clientId) {
                  collab.unregisterClient(clientId);
                  clientId = frame.clientId;
                } else {
                  collab.unregisterClient(clientId);
                }
                registered = collab.registerClient(clientId, sendFrame, frame.actor);
                sendFrame({
                  type: 'welcome',
                  clientId,
                  actor: registered.actor,
                  isPrimaryViewport: registered.isPrimaryViewport,
                  status: collab.getStatusSnapshot(),
                });
                break;
              }
              case 'presence.update': {
                collab.updateHumanPresence(clientId, {
                  focusPath: frame.focusPath,
                  selectedEntityId: frame.selectedEntityId,
                  cameraPose: frame.cameraPose,
                  draggingEntity: frame.draggingEntity,
                });
                break;
              }
              case 'lease.acquire': {
                collab.acquireLease(frame.targetPath, registered.actor.actorId, frame.ttlMs ?? 60_000);
                break;
              }
              case 'lease.release': {
                collab.releaseLease(frame.targetPath, registered.actor.actorId);
                break;
              }
              case 'command.submit': {
                const res = collab.submitCommands({
                  txId: frame.txId,
                  actorId: registered.actor.actorId,
                  originClientId: clientId,
                  baseSeq: frame.baseSeq,
                  commands: frame.commands,
                });
                if (!res.ok) {
                  sendFrame({
                    type: 'command.rejected',
                    txId: frame.txId,
                    code: res.code ?? 'error',
                    message: res.message ?? 'Command rejected',
                    currentSeq: res.seq,
                    conflictHolder: res.conflictHolder,
                    conflictPath: res.conflictPath,
                  });
                }
                break;
              }
              case 'bridge.rpc.result': {
                const pending = pendingRpcs.get(frame.requestId);
                if (pending) {
                  clearTimeout(pending.timer);
                  pendingRpcs.delete(frame.requestId);
                  pending.resolve({
                    rpcId: frame.requestId,
                    ok: frame.ok,
                    result: frame.data,
                    error: frame.error,
                  });
                }
                break;
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        ws.on('close', () => {
          collab.unregisterClient(clientId);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  // Bind to bindHost (127.0.0.1 by default, or 0.0.0.0 in LAN mode) with ephemeral port fallback
  // Guard against WHATWG Fetch restricted ports (e.g. 10080, 6665-6669, 6566, 6000) when OS assigns ephemeral port 0
  const FETCH_RESTRICTED_PORTS = new Set([6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
  const listenOnce = (portToTry: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && portToTry !== 0) {
          server.off('error', onError);
          boundPort = 0;
          server.listen(0, bindHost, () => resolve());
          return;
        }
        reject(err);
      };
      server.once('error', onError);
      server.listen(portToTry, bindHost, () => {
        server.off('error', onError);
        resolve();
      });
    });

  await listenOnce(boundPort);
  let addr = server.address();
  while (
    opts.port === 0 &&
    addr &&
    typeof addr === 'object' &&
    FETCH_RESTRICTED_PORTS.has(addr.port)
  ) {
    await new Promise<void>((r) => server.close(() => r()));
    await listenOnce(0);
    addr = server.address();
  }
  if (addr && typeof addr === 'object') {
    boundPort = addr.port;
    baseUrl = `http://127.0.0.1:${boundPort}`;
    mcpHttpUrl = `${baseUrl}/mcp`;
    storage.setMcpUrlHint(mcpHttpUrl);
  }

  collab.configure({
    port: boundPort,
    hostMode: bindHost === '0.0.0.0' ? 'lan' : 'local',
    getLockedPaths: () => cachedLockedPaths,
  });

  const initialProject = await storage.openOrCreateDefault();
  await refreshLockedPaths();
  if (initialProject.doc.workspaceMode !== 'companion-repo') {
    await version.ensureInitialized().catch(() => {});
    await compileAllProjectSlots().catch(() => {});
  }
  await indexer.rebuild(true);
  await creativeWorkspaces.bindProject({
    slug:
      initialProject.doc.workspaceMode === 'companion-repo'
        ? path.basename(initialProject.summary.rootPath) || initialProject.summary.name
        : initialProject.summary.name,
    title: initialProject.summary.name,
    attachedRepoPath:
      initialProject.doc.workspaceMode === 'companion-repo' ? initialProject.summary.rootPath : null,
  });

  const daemonFile = path.join(storage.homeDir, 'daemon.json');
  await fsp.writeFile(
    daemonFile,
    JSON.stringify({ pid: process.pid, port: boundPort, baseUrl, mcpHttpUrl, startedAt: new Date().toISOString() }, null, 2),
    'utf8',
  );

  return {
    port: boundPort,
    baseUrl,
    mcpHttpUrl,
    sessionToken,
    storage,
    media,
    assets,
    version,
    hub,
    pipelines,
    processes,
    domainAtlas,
    devtools,
    levelCraft,
    collab,
    mentions,
    canvasWorkspaces,
    creativeWorkspaces,
    workshopHub,
    close: async () => {
      await runtimeManager.stop().catch(() => {});
      creativeWorkspaces.close();
      mentions.dispose();
      storage.close();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      for (const client of sseClients) client.end();
      sseClients.clear();
      for (const p of pendingRpcs.values()) clearTimeout(p.timer);
      pendingRpcs.clear();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fsp.rm(daemonFile, { force: true }).catch(() => {});
    },
  };
}

function renderOAuthHtml(ok: boolean, message: string): string {
  const accent = ok ? '#2dd4bf' : '#f87171';
  const title = ok ? 'Lovart MCP Connected' : 'Lovart OAuth Error';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title} — OrbisLoom Studio</title>
  <style>
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#070b14; color:#e2e8f0; font-family:system-ui,sans-serif; }
    .card { max-width:460px; padding:28px 32px; border-radius:14px; background:#0f172a; border:1px solid #1e293b; box-shadow:0 24px 60px rgba(0,0,0,.5); }
    h1 { margin:0 0 12px; font-size:20px; color:${accent}; }
    p { margin:0; line-height:1.6; color:#94a3b8; font-size:14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
  </div>
  ${ok ? '<script>setTimeout(() => window.close(), 1400);</script>' : ''}
</body>
</html>`;
}
