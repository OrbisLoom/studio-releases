import type {
  MediaJobRecord,
  MediaKind,
  MediaModelInfo,
  MediaModelSchema,
  MediaProviderStatus,
  OrbisImageRequest,
  OrbisVideoRequest,
} from '@orbisloom/studio-protocol';

/**
 * Pluggable media generation provider port.
 * Lovart is the first built-in provider; OpenAI, Fal, ComfyUI, Vertex, or OC Gateway
 * can register under this exact same contract without changing Studio UI or MCP tools.
 */
export interface MediaProvider {
  readonly id: string;
  readonly displayName: string;

  getStatus(includeCredits?: boolean): Promise<MediaProviderStatus>;
  listModels(): Promise<MediaModelInfo[]>;
  describeModel(model: string): Promise<MediaModelSchema>;
  generateImage(req: OrbisImageRequest): Promise<MediaJobRecord>;
  generateVideo(req: OrbisVideoRequest): Promise<MediaJobRecord>;
  listJobs(): MediaJobRecord[];
  getJob(jobId: string): MediaJobRecord | undefined;
  cancelJob(jobId: string): Promise<MediaJobRecord | null>;

  // Optional provider-specific auth hooks
  startOAuth?(redirectUri: string): { authorizeUrl: string; state: string };
  exchangeOAuthCode?(state: string, code: string): Promise<MediaProviderStatus>;
  setCredentials?(config: Record<string, unknown>): Promise<MediaProviderStatus>;
  disconnect?(): Promise<MediaProviderStatus>;
}

/**
 * Unified OrbisLoom Media Gateway.
 * Routes platform-agnostic image/video requests to the active or requested MediaProvider.
 */
export class MediaGatewayService {
  private readonly providers = new Map<string, MediaProvider>();
  private defaultProviderId: string | null = null;

  register(provider: MediaProvider, setDefault = false): void {
    this.providers.set(provider.id, provider);
    if (!this.defaultProviderId || setDefault) {
      this.defaultProviderId = provider.id;
    }
  }

  getProvider(providerId?: string): MediaProvider {
    const id = providerId || this.defaultProviderId;
    if (!id) throw new Error('No media providers registered');
    const p = this.providers.get(id);
    if (!p) throw new Error(`Unknown media provider: "${id}"`);
    return p;
  }

  setDefaultProvider(providerId: string): void {
    if (!this.providers.has(providerId)) {
      throw new Error(`Unknown media provider: "${providerId}"`);
    }
    this.defaultProviderId = providerId;
  }

  async listProviders(includeCredits = true): Promise<MediaProviderStatus[]> {
    const out: MediaProviderStatus[] = [];
    for (const p of this.providers.values()) {
      const st = await p.getStatus(includeCredits);
      out.push({ ...st, isDefault: p.id === this.defaultProviderId });
    }
    return out;
  }

  async listModels(opts: { provider?: string; kind?: MediaKind } = {}): Promise<MediaModelInfo[]> {
    const targetProviders = opts.provider
      ? [this.getProvider(opts.provider)]
      : Array.from(this.providers.values());
    const all: MediaModelInfo[] = [];
    for (const p of targetProviders) {
      const models = await p.listModels();
      all.push(...models);
    }
    if (!opts.kind) return all;
    return all.filter((m) => m.kind === opts.kind);
  }

  describeModel(model: string, provider?: string): Promise<MediaModelSchema> {
    return this.getProvider(provider).describeModel(model);
  }

  generateImage(req: OrbisImageRequest): Promise<MediaJobRecord> {
    return this.getProvider(req.provider).generateImage(req);
  }

  generateVideo(req: OrbisVideoRequest): Promise<MediaJobRecord> {
    return this.getProvider(req.provider).generateVideo(req);
  }

  listJobs(): MediaJobRecord[] {
    const all: MediaJobRecord[] = [];
    for (const p of this.providers.values()) {
      all.push(...p.listJobs());
    }
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getJob(jobId: string): MediaJobRecord | undefined {
    for (const p of this.providers.values()) {
      const found = p.getJob(jobId);
      if (found) return found;
    }
    return undefined;
  }

  async cancelJob(jobId: string): Promise<MediaJobRecord | null> {
    for (const p of this.providers.values()) {
      if (p.getJob(jobId)) {
        return p.cancelJob(jobId);
      }
    }
    return null;
  }
}
