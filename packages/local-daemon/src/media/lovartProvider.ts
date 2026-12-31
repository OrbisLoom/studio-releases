import crypto from 'node:crypto';
import {
  normalizeAssetEntry,
  type AssetEntry,
  type BlobRef,
  type MediaArtifactDTO,
  type MediaJobRecord,
  type MediaJobStatus,
  type MediaModelInfo,
  type MediaModelSchema,
  type MediaProviderStatus,
  type MediaReferenceInput,
  type OrbisImageRequest,
  type OrbisVideoRequest,
} from '@orbisloom/studio-protocol';
import { DEFAULT_LOVART_MCP_URL, LovartAuthManager } from '../lovart/oauth.js';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';
import type { MediaProvider } from './mediaProvider.js';
import {
  mapImageCanonicalToNative,
  mapVideoCanonicalToNative,
  parseProviderSchema,
} from './paramMapper.js';

const SCHEMA_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_INLINE_UPLOAD_BYTES = 8 * 1024 * 1024;

interface RawLovartGenOutput {
  status?: string;
  model?: string;
  task_ids?: string[];
  artifacts?: Array<{
    type?: string;
    url?: string;
    id?: string;
    width?: number;
    height?: number;
    cover_url?: string;
    format?: string;
    duration_seconds?: number;
  }>;
  project_id?: string;
  error?: { code?: string; message?: string };
}

class UnauthorizedMcpError extends Error {}

/**
 * Lovart MCP implementation of OrbisLoom's platform-agnostic MediaProvider.
 * Maps canonical OrbisImageRequest / OrbisVideoRequest onto Lovart's live describe_model schema,
 * uploads local CAS blobs automatically, and persists completed artifacts back into local CAS.
 */
export class LovartMediaProvider implements MediaProvider {
  readonly id = 'lovart';
  readonly displayName = 'Lovart MCP';

  readonly auth: LovartAuthManager;
  private readonly storage: NodeFsStorage;
  private readonly endpoint: string;
  private readonly onJobUpdate?: (job: MediaJobRecord) => void;

  private reqCounter = 1;
  private readonly schemaCache = new Map<string, { parsed: MediaModelSchema; expiresAt: number }>();
  private readonly uploadCache = new Map<string, string>();
  private readonly jobs = new Map<string, MediaJobRecord>();
  private defaultImageModel = 'openai/gpt-image-2';
  private defaultVideoModel = 'seedance/seedance-2-0';

  constructor(opts: {
    auth: LovartAuthManager;
    storage: NodeFsStorage;
    endpoint?: string;
    onJobUpdate?: (job: MediaJobRecord) => void;
  }) {
    this.auth = opts.auth;
    this.storage = opts.storage;
    this.endpoint = opts.endpoint ?? DEFAULT_LOVART_MCP_URL;
    this.onJobUpdate = opts.onJobUpdate;
  }

  startOAuth(redirectUri: string): { authorizeUrl: string; state: string } {
    return this.auth.startOAuth(redirectUri);
  }

  async exchangeOAuthCode(state: string, code: string): Promise<MediaProviderStatus> {
    await this.auth.exchangeCode(state, code);
    return this.getStatus(true);
  }

  async setCredentials(config: Record<string, unknown>): Promise<MediaProviderStatus> {
    await this.auth.setAkSk(
      String(config.accessKey ?? ''),
      String(config.secretKey ?? ''),
      typeof config.projectId === 'string' ? config.projectId : undefined,
    );
    return this.getStatus(true);
  }

  async disconnect(): Promise<MediaProviderStatus> {
    await this.auth.disconnect();
    return this.getStatus(false);
  }

  async getStatus(includeCredits = true): Promise<MediaProviderStatus> {
    const creds = await this.auth.load();
    const envAk = process.env.LOVART_ACCESS_KEY || process.env.GEN2_ACCESS_KEY;
    const envSk = process.env.LOVART_SECRET_KEY || process.env.GEN2_SECRET_KEY;
    const connected =
      (creds.authMode === 'oauth' && Boolean(creds.accessToken)) ||
      (creds.authMode === 'aksk' && Boolean(creds.accessKey && creds.secretKey)) ||
      Boolean(envAk && envSk);

    const status: MediaProviderStatus = {
      id: this.id,
      displayName: this.displayName,
      connected,
      authMode: connected ? (creds.authMode !== 'none' ? creds.authMode : 'aksk') : 'none',
      isDefault: true,
      projectId: creds.projectId,
      capabilities: {
        image: true,
        video: true,
        audio: true,
        oauth: true,
        aksk: true,
      },
    };

    if (!connected || !includeCredits) return status;

    try {
      const raw = (await this.callToolWithRetry('get_credits', {})) as {
        credits?: number;
        member?: boolean;
        concurrency_limit?: number;
      };
      status.credits = {
        credits: Number(raw.credits ?? 0),
        member: Boolean(raw.member),
        concurrencyLimit: raw.concurrency_limit,
      };
    } catch (err: unknown) {
      status.error = err instanceof Error ? err.message : String(err);
    }
    return status;
  }

  async listModels(): Promise<MediaModelInfo[]> {
    try {
      const raw = (await this.callToolWithRetry('list_models', {})) as {
        default_image_model?: string;
        default_video_model?: string;
        models?: Array<{
          id?: string;
          model?: string;
          name?: string;
          display_name?: string;
          kind?: string;
          type?: string;
          description?: string;
          members_only?: boolean;
        }>;
      };
      if (raw.default_image_model) this.defaultImageModel = raw.default_image_model;
      if (raw.default_video_model) this.defaultVideoModel = raw.default_video_model;

      if (Array.isArray(raw.models) && raw.models.length > 0) {
        const parsed: MediaModelInfo[] = raw.models
          .map((m) => {
            const id = m.name || m.model || m.id || '';
            const kind = m.kind || m.type || 'image';
            return {
              id,
              provider: this.id,
              name: m.display_name || m.name || m.model || m.id || 'Unknown',
              kind,
              description: m.description,
              membersOnly: Boolean(m.members_only),
              isDefault: Boolean(id && (id === this.defaultImageModel || id === this.defaultVideoModel)),
            };
          })
          .filter((m) => Boolean(m.id));
        if (parsed.length > 0) {
          return parsed.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
        }
      }
    } catch {
      // Fallback when offline/unauthenticated
    }
    return [
      { id: 'openai/gpt-image-2', provider: this.id, name: 'GPT Image 2', kind: 'image', isDefault: true, description: 'High-fidelity textures, transparent sprites & 4-views' },
      { id: 'vertex/nano-banana-3', provider: this.id, name: 'Nano Banana 3', kind: 'image', description: 'Image generation, editing, transparent backgrounds & SVG' },
      { id: 'seedream/seedream-5-5', provider: this.id, name: 'Seedream 5.5', kind: 'image', description: 'Text-to-image and multi-reference image editing' },
      { id: 'seedance/seedance-2-0', provider: this.id, name: 'Seedance 2.0', kind: 'video', isDefault: true, description: 'Keyframe-guided motion & cutscene clips' },
    ];
  }

  async describeModel(model: string): Promise<MediaModelSchema> {
    const now = Date.now();
    const cached = this.schemaCache.get(model);
    if (cached && now < cached.expiresAt) return cached.parsed;

    const raw = (await this.callToolWithRetry('describe_model', { model })) as {
      model?: string;
      schema?: Record<string, unknown>;
    };
    const parsed = parseProviderSchema(this.id, raw.model || model, raw.schema ?? {});
    this.schemaCache.set(model, { parsed, expiresAt: now + SCHEMA_CACHE_TTL_MS });
    return parsed;
  }

  listJobs(): MediaJobRecord[] {
    return Array.from(this.jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getJob(jobId: string): MediaJobRecord | undefined {
    return this.jobs.get(jobId);
  }

  async generateImage(req: OrbisImageRequest): Promise<MediaJobRecord> {
    if (!req.prompt?.trim()) throw new Error('prompt is required');

    const model = req.model || this.defaultImageModel;
    const { projectId } = await this.auth.getBearerToken();

    let rawProps: Record<string, unknown> = {};
    try {
      const schema = await this.describeModel(model);
      rawProps = schema.rawProperties;
    } catch {
      // proceed without schema pruning if describe_model temporarily fails
    }

    const mapped = mapImageCanonicalToNative(req, rawProps);

    // Resolve references & optional inpainting mask
    const refUrls: string[] = [];
    for (const ref of req.references ?? []) {
      refUrls.push(await this.resolveReferenceUrl(ref, 'reference.png'));
    }
    if (req.mask) {
      const maskUrl = await this.resolveReferenceUrl(req.mask, 'mask.png');
      if (!Object.keys(rawProps).length || 'mask' in rawProps) {
        mapped.params.mask = maskUrl;
        mapped.appliedParams.mask = maskUrl;
      }
    }

    const args: Record<string, unknown> = {
      prompt: req.prompt.trim(),
      model,
      ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
      ...(req.count && req.count > 0 ? { n: req.count } : {}),
      ...(refUrls.length > 0 ? { ref_images: refUrls } : {}),
      ...(projectId ? { project_id: projectId } : {}),
      ...(Object.keys(mapped.params).length > 0 ? { params: mapped.params } : {}),
    };

    const out = (await this.callToolWithRetry('generate_image', args)) as RawLovartGenOutput;
    return this.registerAndTrackJob('image', req.prompt.trim(), model, out, {
      saveName: req.saveName,
      appliedParams: mapped.appliedParams,
      ignoredParams: mapped.ignoredParams,
      refBlobRefs: (req.references ?? []).filter((r): r is BlobRef => r.startsWith('blob:sha256:')),
    });
  }

  async generateVideo(req: OrbisVideoRequest): Promise<MediaJobRecord> {
    const model = req.model || this.defaultVideoModel;
    const { projectId } = await this.auth.getBearerToken();

    let rawProps: Record<string, unknown> = {};
    try {
      const schema = await this.describeModel(model);
      rawProps = schema.rawProperties;
    } catch {
      // proceed
    }

    const mapped = mapVideoCanonicalToNative(req, rawProps);
    const firstFrame = req.firstFrame ? await this.resolveReferenceUrl(req.firstFrame, 'first-frame.png') : undefined;
    const lastFrame = req.lastFrame ? await this.resolveReferenceUrl(req.lastFrame, 'last-frame.png') : undefined;
    const refVideo = req.refVideo ? await this.resolveReferenceUrl(req.refVideo, 'ref-video.mp4') : undefined;
    const refImages: string[] = [];
    for (const ref of req.references ?? []) {
      refImages.push(await this.resolveReferenceUrl(ref, 'ref.png'));
    }

    const args: Record<string, unknown> = {
      ...(req.prompt?.trim() ? { prompt: req.prompt.trim() } : {}),
      model,
      ...(firstFrame ? { first_frame: firstFrame } : {}),
      ...(lastFrame ? { last_frame: lastFrame } : {}),
      ...(refImages.length > 0 ? { ref_images: refImages } : {}),
      ...(refVideo ? { ref_video: refVideo } : {}),
      ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
      ...(req.durationSec ? { duration: req.durationSec } : {}),
      ...(projectId ? { project_id: projectId } : {}),
      ...(Object.keys(mapped.params).length > 0 ? { params: mapped.params } : {}),
    };

    const out = (await this.callToolWithRetry('generate_video', args)) as RawLovartGenOutput;
    return this.registerAndTrackJob('video', req.prompt?.trim() ?? 'Video generation', model, out, {
      saveName: req.saveName,
      appliedParams: mapped.appliedParams,
      ignoredParams: mapped.ignoredParams,
      refBlobRefs: req.firstFrame?.startsWith('blob:sha256:') ? [req.firstFrame as BlobRef] : [],
    });
  }

  async cancelJob(jobId: string): Promise<MediaJobRecord | null> {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    for (const taskId of job.taskIds) {
      try {
        await this.callToolWithRetry('cancel_task', { task_id: taskId });
      } catch {
        // best-effort
      }
    }
    job.status = 'canceled';
    job.updatedAt = new Date().toISOString();
    this.onJobUpdate?.(job);
    return job;
  }

  private async resolveReferenceUrl(ref: MediaReferenceInput, filename: string): Promise<string> {
    if (!ref.startsWith('blob:sha256:')) {
      if (isLovartUrl(ref)) return ref;
      const cached = this.uploadCache.get(ref);
      if (cached) return cached;
      const { projectId } = await this.auth.getBearerToken();
      const res = (await this.callToolWithRetry('upload_asset', {
        url: ref,
        filename,
        ...(projectId ? { project_id: projectId } : {}),
      })) as { url?: string; project_id?: string };
      if (!res.url) throw new Error('Lovart upload_asset returned no URL');
      if (res.project_id) await this.auth.setProjectId(res.project_id);
      this.uploadCache.set(ref, res.url);
      return res.url;
    }

    const cached = this.uploadCache.get(ref);
    if (cached) return cached;

    const blob = await this.storage.getBlob(ref as BlobRef);
    if (!blob) throw new Error(`Local CAS blob not found: ${ref}`);
    if (blob.data.byteLength > MAX_INLINE_UPLOAD_BYTES) {
      throw new Error('Local reference exceeds 8MB inline upload limit');
    }

    const { projectId } = await this.auth.getBearerToken();
    const res = (await this.callToolWithRetry('upload_asset', {
      data_base64: Buffer.from(blob.data).toString('base64'),
      filename,
      ...(projectId ? { project_id: projectId } : {}),
    })) as { url?: string; project_id?: string };
    if (!res.url) throw new Error('Lovart upload_asset returned no URL');
    if (res.project_id) await this.auth.setProjectId(res.project_id);
    this.uploadCache.set(ref, res.url);
    return res.url;
  }

  private async registerAndTrackJob(
    kind: 'image' | 'video',
    prompt: string,
    model: string,
    out: RawLovartGenOutput,
    meta: {
      saveName?: string;
      appliedParams: Record<string, unknown>;
      ignoredParams: string[];
      refBlobRefs: BlobRef[];
    },
  ): Promise<MediaJobRecord> {
    if (out.project_id) await this.auth.setProjectId(out.project_id);

    const now = new Date().toISOString();
    const job: MediaJobRecord = {
      jobId: `med_${crypto.randomBytes(6).toString('hex')}`,
      provider: this.id,
      kind,
      prompt,
      model: out.model || model,
      taskIds: out.task_ids ?? [],
      status: normalizeStatus(out.status),
      error: out.error ? `${out.error.code ?? 'ERROR'}: ${out.error.message ?? 'Generation failed'}` : undefined,
      appliedParams: meta.appliedParams,
      ignoredParams: meta.ignoredParams.length > 0 ? meta.ignoredParams : undefined,
      artifacts: mapArtifacts(out.artifacts),
      savedAssets: [],
      createdAt: now,
      updatedAt: now,
    };

    this.jobs.set(job.jobId, job);

    if (job.status === 'completed' && job.artifacts.length > 0) {
      await this.persistArtifactsLocally(job, meta.saveName, meta.refBlobRefs);
    } else if ((job.status === 'pending' || job.status === 'running') && job.taskIds.length > 0) {
      void this.pollJobLoop(job, out.project_id, meta.saveName, meta.refBlobRefs);
    }

    this.onJobUpdate?.(job);
    return job;
  }

  private async pollJobLoop(
    job: MediaJobRecord,
    projectId: string | undefined,
    saveName: string | undefined,
    refBlobRefs: BlobRef[],
  ): Promise<void> {
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      if (job.status === 'canceled') return;
      try {
        const pollArgs: Record<string, unknown> =
          job.taskIds.length === 1 ? { task_id: job.taskIds[0] } : { task_ids: job.taskIds };
        if (projectId) pollArgs.project_id = projectId;
        const res = (await this.callToolWithRetry('get_task_status', pollArgs)) as RawLovartGenOutput;

        const nextStatus = normalizeStatus(res.status);
        job.status = nextStatus;
        job.updatedAt = new Date().toISOString();
        if (res.error) {
          job.error = `${res.error.code ?? 'ERROR'}: ${res.error.message ?? 'Generation failed'}`;
        }
        if (res.artifacts?.length) {
          job.artifacts = mapArtifacts(res.artifacts);
        }

        if (nextStatus === 'completed') {
          await this.persistArtifactsLocally(job, saveName, refBlobRefs);
          this.onJobUpdate?.(job);
          return;
        }
        if (nextStatus === 'failed' || nextStatus === 'moderated' || nextStatus === 'canceled') {
          this.onJobUpdate?.(job);
          return;
        }
        this.onJobUpdate?.(job);
      } catch (err: unknown) {
        job.error = err instanceof Error ? err.message : String(err);
        job.updatedAt = new Date().toISOString();
        this.onJobUpdate?.(job);
      }
    }
    job.status = 'failed';
    job.error = 'Polling timed out after 5 minutes';
    job.updatedAt = new Date().toISOString();
    this.onJobUpdate?.(job);
  }

  private async persistArtifactsLocally(
    job: MediaJobRecord,
    saveName: string | undefined,
    refBlobRefs: BlobRef[],
  ): Promise<void> {
    const active = await this.storage.getActiveProject();
    if (!active) return;

    const saved: AssetEntry[] = [];
    for (let idx = 0; idx < job.artifacts.length; idx++) {
      const art = job.artifacts[idx];
      if (!art.url) continue;
      try {
        const res = await fetch(art.url);
        if (!res.ok) continue;
        const mimeType =
          res.headers.get('content-type')?.split(';')[0] ||
          (job.kind === 'video' ? 'video/mp4' : 'image/png');
        const buf = new Uint8Array(await res.arrayBuffer());
        const blob = await this.storage.putBlob(buf, mimeType, art.format);
        const baseName =
          saveName?.trim() ||
          job.prompt.slice(0, 32).replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_') ||
          'media_asset';
        const now = new Date().toISOString();
        const entry: AssetEntry = normalizeAssetEntry({
          id: `asset_${blob.sha256.slice(0, 12)}`,
          name: job.artifacts.length > 1 ? `${baseName}_${idx + 1}` : baseName,
          kind: job.kind === 'video' ? 'video' : 'image',
          mimeType: blob.mimeType,
          blobRef: blob.ref,
          sizeBytes: blob.sizeBytes,
          width: art.width ?? 0,
          height: art.height ?? 0,
          source: 'lovart',
          provider: this.id,
          prompt: job.prompt,
          model: job.model,
          tags: [job.kind, this.id],
          groupId: baseName.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || `grp_${blob.sha256.slice(0, 8)}`,
          variantKey: 'default',
          version: 1,
          isActiveVersion: true,
          derivedFrom: refBlobRefs[0] ?? '',
          refBlobRefs,
          locked: false,
          createdAt: now,
          updatedAt: now,
        });
        await this.storage.registerAsset(entry);
        saved.push(entry);
      } catch {
        // keep artifact URL visible
      }
    }
    job.savedAssets = saved;
  }

  private async callToolWithRetry(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      const { bearer } = await this.auth.getBearerToken(false);
      return await this.callToolRaw(bearer, toolName, args);
    } catch (err: unknown) {
      if (err instanceof UnauthorizedMcpError) {
        const { bearer } = await this.auth.getBearerToken(true);
        return await this.callToolRaw(bearer, toolName, args);
      }
      throw err;
    }
  }

  private async callToolRaw(
    bearer: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const id = this.reqCounter++;
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    });
    if (res.status === 401) throw new UnauthorizedMcpError('Lovart MCP 401 Unauthorized');

    const bodyText = await res.text();
    if (!res.ok) throw new Error(`Lovart MCP HTTP ${res.status}: ${bodyText.slice(0, 260)}`);

    const rpc = JSON.parse(bodyText) as {
      result?: {
        structuredContent?: unknown;
        content?: Array<{ type?: string; text?: string }>;
        isError?: boolean;
      };
      error?: { code?: number; message?: string };
    };
    if (rpc.error) throw new Error(`Lovart MCP error (${rpc.error.code}): ${rpc.error.message}`);

    const callRes = rpc.result;
    if (!callRes) return {};
    if (callRes.structuredContent !== undefined) return callRes.structuredContent;
    const textBlock = callRes.content?.find((c) => c.type === 'text' && c.text)?.text;
    if (callRes.isError) throw new Error(textBlock || `Lovart tool ${toolName} failed`);
    if (textBlock) {
      try {
        return JSON.parse(textBlock);
      } catch {
        return { text: textBlock };
      }
    }
    return {};
  }
}

function isLovartUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return h === 'lovart.ai' || h.endsWith('.lovart.ai');
  } catch {
    return false;
  }
}

function normalizeStatus(raw?: string): MediaJobStatus {
  switch (raw) {
    case 'completed':
      return 'completed';
    case 'failed':
    case 'not_found':
      return 'failed';
    case 'moderated':
      return 'moderated';
    case 'cancelled':
    case 'canceled':
      return 'canceled';
    case 'submitted':
    case 'running':
      return 'running';
    default:
      return 'pending';
  }
}

function mapArtifacts(raw?: RawLovartGenOutput['artifacts']): MediaArtifactDTO[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => Boolean(a?.url))
    .map((a) => ({
      type: a.type ?? 'image',
      url: a.url!,
      id: a.id,
      width: a.width,
      height: a.height,
      coverUrl: a.cover_url,
      format: a.format,
      durationSeconds: a.duration_seconds,
    }));
}
