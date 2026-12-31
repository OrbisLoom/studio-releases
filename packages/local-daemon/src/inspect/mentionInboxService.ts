import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  formatMentionClipboardToken,
  normalizeAgentMentionEnvelope,
  type CreateMentionRequest,
  type MentionStatus,
  type OrbisMentionEnvelope,
} from '@orbisloom/studio-protocol';
import { formatCanonicalRef } from '@orbisloom/open-game-protocol/refs';

interface MentionWaiter {
  resolve: (item: OrbisMentionEnvelope | null) => void;
  timer: NodeJS.Timeout;
}

/**
 * Independent Process-Workspace `@Mention` Inbox (`W2`).
 * - Stored under `<workspacesDir>/<slug>/mentions.json` & `<workspacesDir>/<slug>/blobs/sha256/`
 *   (ZERO `.orbis/` files written inside target game code repositories).
 * - Simultaneously serves 3 channels:
 *   1. Short clipboard token (`@M1 [target] note`)
 *   2. Workspace `WORLD_CONTEXT.md` top section + dynamic MCP context header
 *   3. Instant wakeup (`<5ms`) for external Agents parked on `workbench_await_mention`
 */
export class MentionInboxService {
  private readonly workspacesRoot: string;
  private activeSlug = 'default';
  private loadedSlug: string | null = null;
  private loadPromise: Promise<void> | null = null;
  private items: OrbisMentionEnvelope[] = [];
  private seq = 0;
  private readonly waiters = new Set<MentionWaiter>();
  private readonly onChanged?: (items: OrbisMentionEnvelope[]) => void;

  constructor(opts?: {
    workspacesDir?: string;
    initialSlug?: string;
    onChanged?: (items: OrbisMentionEnvelope[]) => void;
  }) {
    this.workspacesRoot = opts?.workspacesDir ?? path.join(os.homedir(), '.orbisloom', 'workspaces');
    if (opts?.initialSlug) this.activeSlug = this.sanitizeSlug(opts.initialSlug);
    this.onChanged = opts?.onChanged;
  }

  private sanitizeSlug(raw: string): string {
    const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned || 'default';
  }

  getWorkspaceDir(slug = this.activeSlug): string {
    return path.join(this.workspacesRoot, this.sanitizeSlug(slug));
  }

  async setActiveWorkspace(slug: string): Promise<void> {
    const next = this.sanitizeSlug(slug);
    if (this.activeSlug === next && this.loadedSlug === next) return;
    this.activeSlug = next;
    this.loadedSlug = null;
    this.loadPromise = null;
    await this.ensureLoaded();
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loadedSlug === this.activeSlug) return;
    if (this.loadPromise) {
      await this.loadPromise;
      return;
    }
    const targetSlug = this.activeSlug;
    this.loadPromise = (async () => {
      const dir = this.getWorkspaceDir(targetSlug);
      await fsp.mkdir(path.join(dir, 'blobs', 'sha256'), { recursive: true });
      const file = path.join(dir, 'mentions.json');
      try {
        const raw = JSON.parse(await fsp.readFile(file, 'utf8')) as {
          seq?: number;
          items?: unknown[];
        };
        this.items = (Array.isArray(raw.items) ? raw.items : []).map((x) => normalizeAgentMentionEnvelope(x));
        this.seq = typeof raw.seq === 'number' && raw.seq >= this.items.length ? raw.seq : this.items.length;
      } catch {
        this.items = [];
        this.seq = 0;
      }
      this.loadedSlug = targetSlug;
    })();
    try {
      await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  private async persist(): Promise<void> {
    const dir = this.getWorkspaceDir();
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, 'mentions.json'),
      JSON.stringify({ seq: this.seq, items: this.items }, null, 2) + '\n',
      'utf8',
    );
    await this.writeWorkspaceContextMarkdown();
    this.onChanged?.([...this.items]);
  }

  private async writeWorkspaceContextMarkdown(): Promise<void> {
    const dir = this.getWorkspaceDir();
    const openItems = this.items.filter((m) => m.status === 'open' || m.status === 'claimed');
    const lines: string[] = [
      `# OrbisLoom Process Workspace Brief (${this.activeSlug})`,
      '',
      `> Auto-generated inside isolated workspace storage. Zero files written to target game code repo.`,
      '',
      `## Open @Mentions (${openItems.length})`,
      '',
    ];
    if (openItems.length === 0) {
      lines.push('_No open @Mentions._');
    } else {
      for (const m of openItems) {
        const repoHints = m.target.relatedRepoTargets.map((r) => `${r.repositoryId}:${r.relativePath}`).join(', ');
        lines.push(
          `- **@${m.mentionId}** [${m.sourceDomain}] **${m.target.label}** — ${m.userNote || '(no note)'}${
            repoHints ? ` _(targets: ${repoHints})_` : ''
          }`,
        );
      }
    }
    await fsp.writeFile(path.join(dir, 'WORLD_CONTEXT.md'), lines.join('\n') + '\n', 'utf8');
  }

  async renderContextHeaderMarkdown(): Promise<string> {
    await this.ensureLoaded();
    const openItems = this.items.filter((m) => m.status === 'open' || m.status === 'claimed');
    if (openItems.length === 0) return '';
    const lines = [`## 📌 Open Workbench @Mentions (${openItems.length})`, ''];
    for (const m of openItems) {
      const repoHints = m.target.relatedRepoTargets.map((r) => `${r.repositoryId}:${r.relativePath}`).join(', ');
      lines.push(
        `- **@${m.mentionId}** \`[${m.sourceDomain}]\` **${m.target.label}**: ${m.userNote || '(inspect target)'}${
          repoHints ? ` → \`${repoHints}\`` : ''
        }`,
      );
    }
    lines.push('');
    return lines.join('\n');
  }

  private async saveScreenshotDataUrl(
    dataUrl?: string,
    mentionId?: string,
  ): Promise<{ sha256: string; blobRef: `blob:sha256:${string}`; pngPath: string } | null> {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const buf = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
    if (buf.byteLength === 0) return null;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const wsDir = this.getWorkspaceDir();
    const blobPath = path.join(wsDir, 'blobs', 'sha256', sha256);
    await fsp.mkdir(path.dirname(blobPath), { recursive: true });
    await fsp.writeFile(blobPath, buf);
    const shotsDir = path.join(wsDir, 'screenshots');
    await fsp.mkdir(shotsDir, { recursive: true });
    const fileBase = mentionId ? mentionId.toUpperCase() : sha256.slice(0, 12);
    const pngPath = path.join(shotsDir, `${fileBase}.png`);
    await fsp.writeFile(pngPath, buf);
    return { sha256, blobRef: `blob:sha256:${sha256}`, pngPath: pngPath.replace(/\\/g, '/') };
  }

  async createMention(
    input: CreateMentionRequest,
    extraExtensions?: OrbisMentionEnvelope['extensions'],
  ): Promise<{ mention: OrbisMentionEnvelope; clipboardToken: string }> {
    await this.ensureLoaded();
    this.seq += 1;
    const mentionId = `M${this.seq}`;
    const savedShot = await this.saveScreenshotDataUrl(input.screenshotDataUrl, mentionId);

    const projectUri = formatCanonicalRef({
      scheme: 'ogp',
      authority: 'local',
      workspaceId: this.activeSlug,
      kind: 'object',
      id: 'workspace',
    });

    const fallbackTargetUri = formatCanonicalRef({
      scheme: 'ogp',
      authority: 'local',
      workspaceId: this.activeSlug,
      kind: input.sourceDomain === 'canvas_node' ? 'node' : 'object',
      id: mentionId.toLowerCase(),
    });

    const envelope = normalizeAgentMentionEnvelope<OrbisMentionEnvelope['extensions']>({
      mentionId,
      status: 'open',
      sourceDomain: input.sourceDomain,
      projectRef: { uri: projectUri },
      target: {
        ref: {
          uri: input.targetUri || fallbackTargetUri,
          ...(input.subKey ? { subKey: input.subKey } : {}),
        },
        label: input.label || mentionId,
        relatedRepoTargets: input.relatedRepoTargets ?? [],
        ...(input.picked3d ? { picked3d: input.picked3d } : {}),
        ...(input.pickedUi ? { pickedUi: input.pickedUi } : {}),
        ...(input.snapshotData ? { snapshotData: input.snapshotData } : {}),
      },
      ...(savedShot ? { evidenceImage: { sha256: savedShot.sha256, mediaType: 'image/png' } } : {}),
      userNote: input.userNote ?? '',
      createdAt: new Date().toISOString(),
      extensions: {
        ...extraExtensions,
        'orbisloom.context': {
          workspaceSlug: this.activeSlug,
          ...(input.stageLook ? { stageLook: input.stageLook } : {}),
          ...(savedShot
            ? {
                screenshotBlobRef: savedShot.blobRef,
                screenshotPath: savedShot.pngPath,
              }
            : {}),
          ...(extraExtensions?.['orbisloom.context'] ?? {}),
        },
      },
    });

    this.items.unshift(envelope);
    await this.persist();

    // Wake all parked `workbench_await_mention` external Agent waiters immediately
    for (const waiter of [...this.waiters]) {
      clearTimeout(waiter.timer);
      this.waiters.delete(waiter);
      waiter.resolve(envelope);
    }

    const finalShotPath =
      (envelope.extensions?.['orbisloom.context'] as { screenshotPath?: string } | undefined)?.screenshotPath ??
      savedShot?.pngPath;
    const baseToken = formatMentionClipboardToken(envelope);
    const clipboardToken = finalShotPath ? `${baseToken} (截图: ${finalShotPath})` : baseToken;

    return {
      mention: envelope,
      clipboardToken,
    };
  }

  async listMentions(status: 'open' | 'all' = 'open'): Promise<OrbisMentionEnvelope[]> {
    await this.ensureLoaded();
    if (status === 'all') return [...this.items];
    return this.items.filter((m) => m.status === 'open' || m.status === 'claimed');
  }

  async inspectMention(mentionId: string): Promise<{
    mention: OrbisMentionEnvelope;
    localScreenshotPath: string | null;
  } | null> {
    await this.ensureLoaded();
    const cleanId = mentionId.trim().replace(/^@/, '').toUpperCase();
    const found = this.items.find((m) => m.mentionId.toUpperCase() === cleanId);
    if (!found) return null;

    let localScreenshotPath: string | null = null;
    const ctxExt = (found.extensions?.['orbisloom.context'] ?? {}) as { screenshotPath?: string };
    if (typeof ctxExt.screenshotPath === 'string' && ctxExt.screenshotPath) {
      try {
        await fsp.access(ctxExt.screenshotPath);
        localScreenshotPath = ctxExt.screenshotPath;
      } catch {
        localScreenshotPath = null;
      }
    }
    if (!localScreenshotPath && found.evidenceImage?.sha256) {
      const pngCandidate = path.join(this.getWorkspaceDir(), 'screenshots', `${found.mentionId.toUpperCase()}.png`);
      const blobCandidate = path.join(this.getWorkspaceDir(), 'blobs', 'sha256', found.evidenceImage.sha256);
      for (const candidate of [pngCandidate, blobCandidate]) {
        try {
          await fsp.access(candidate);
          localScreenshotPath = candidate.replace(/\\/g, '/');
          break;
        } catch {
          // try next
        }
      }
    }
    return { mention: found, localScreenshotPath };
  }

  async awaitMention(timeoutSec = 120): Promise<OrbisMentionEnvelope | null> {
    await this.ensureLoaded();
    // If there is already an unclaimed `open` mention, return the newest one or wait if caller wants fresh?
    // Returning existing open unclaimed mention immediately ensures zero missed items if user clicked `@` 1s earlier!
    const existingOpen = this.items.find((m) => m.status === 'open');
    if (existingOpen) {
      existingOpen.status = 'claimed';
      existingOpen.claimedByActor = 'agent:mcp';
      await this.persist();
      return existingOpen;
    }

    const clampedMs = Math.max(100, Math.min(300_000, timeoutSec * 1000));
    return new Promise<OrbisMentionEnvelope | null>((resolve) => {
      const waiter: MentionWaiter = {
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve(null);
        }, clampedMs),
      };
      this.waiters.add(waiter);
    });
  }

  async resolveMention(
    mentionId: string,
    summary: string,
    actorId = 'agent:external',
  ): Promise<OrbisMentionEnvelope | null> {
    await this.ensureLoaded();
    const cleanId = mentionId.trim().replace(/^@/, '').toUpperCase();
    const idx = this.items.findIndex((m) => m.mentionId.toUpperCase() === cleanId);
    if (idx < 0) return null;

    const updated: OrbisMentionEnvelope = {
      ...this.items[idx],
      status: 'resolved',
      resolution: {
        actorId,
        summary: summary.trim(),
        resolvedAt: new Date().toISOString(),
      },
    };
    this.items[idx] = updated;
    await this.persist();
    return updated;
  }

  async dismissMention(mentionId: string): Promise<boolean> {
    await this.ensureLoaded();
    const cleanId = mentionId.trim().replace(/^@/, '').toUpperCase();
    const idx = this.items.findIndex((m) => m.mentionId.toUpperCase() === cleanId);
    if (idx < 0) return false;
    this.items[idx] = { ...this.items[idx], status: 'dismissed' };
    await this.persist();
    return true;
  }

  dispose(): void {
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(null);
    }
    this.waiters.clear();
  }
}
