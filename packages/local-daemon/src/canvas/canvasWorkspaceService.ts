import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { formatCanonicalRef } from '@orbisloom/open-game-protocol/refs';
import { buildSampleGlbFixture } from '@orbisloom/open-game-protocol/conformance';
import {
  createStarterGameplayLoopSpec,
  GameplayLoopSimulator,
  normalizeCanvasNode,
  normalizeCanvasSnapshot,
  normalizeGameplayLoopSpec,
  type CanvasMutationEnvelope,
  type CanvasWorkspaceSummary,
  type GameplayGoldenTrace,
  type GameplayGoldenTraceStep,
  type GameplayLoopSpec,
  type OrbisCanvasEdge,
  type OrbisCanvasNode,
  type OrbisCanvasSnapshot,
  type PublishDeliveryReceipt,
  type RepoBindingRecord,
  type RepoLensHealth,
  type RepoLensItem,
  type RepoLensReport,
} from '@orbisloom/studio-protocol';
import type { MentionInboxService } from '../inspect/mentionInboxService.js';

interface WorkspaceMetaFile {
  slug: string;
  title: string;
  updatedAt: string;
  repoBindings: RepoBindingRecord[];
}

interface CanvasUndoEntry {
  operationId: string;
  actorId: string;
  timestamp: string;
  prevNodes: OrbisCanvasNode[];
  prevEdges: OrbisCanvasEdge[];
  touchedNodeIds: string[];
  touchedEdgeIds: string[];
}

/**
 * Independent Process Canvas Workspace & Four-Layer Result Publisher (`W3 + W4 + W5`).
 *
 * Strictly enforces: **"代码是结果，画布是过程"**
 * - All canvas files (`main.ogp-canvas.json`, `workspace.meta.json`, intermediate candidate blobs)
 *   live exclusively under `<workspacesDir>/<slug>/` — ZERO files written to bound game repos during authoring.
 * - `auditRepoLens()` inspects bound game code repos read-only (`healthy_active`, `outdated_in_repo`, `orphan_in_repo`, `broken_link`).
 * - `publishToRepo()` crystallizes adopted artifacts via dual-route L3 (`shared_vault` -> `game-assets/shared/` + `catalog.json`)
 *   or L4 (`game_local` -> `public/assets/`) while updating `assets.manifest.json`.
 */
export class CanvasWorkspaceService {
  private readonly workspacesRoot: string;
  private activeSlug = 'default';
  private loadedSlug: string | null = null;
  private loadPromise: Promise<void> | null = null;
  private meta!: WorkspaceMetaFile;
  private snapshot!: OrbisCanvasSnapshot;
  private readonly appliedOpIds = new Set<string>();
  private readonly undoStack: CanvasUndoEntry[] = [];
  private readonly liveSimulators = new Map<string, GameplayLoopSimulator>();
  private readonly mentions: MentionInboxService;
  private readonly onChanged?: (snapshot: OrbisCanvasSnapshot) => void;

  constructor(opts: {
    mentions: MentionInboxService;
    workspacesDir?: string;
    initialSlug?: string;
    onChanged?: (snapshot: OrbisCanvasSnapshot) => void;
  }) {
    this.mentions = opts.mentions;
    this.workspacesRoot = opts.workspacesDir ?? path.join(os.homedir(), '.orbisloom', 'workspaces');
    if (opts.initialSlug) this.activeSlug = this.sanitizeSlug(opts.initialSlug);
    this.onChanged = opts.onChanged;
  }

  private sanitizeSlug(raw: string): string {
    const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned || 'default';
  }

  getWorkspaceDir(slug = this.activeSlug): string {
    return path.join(this.workspacesRoot, this.sanitizeSlug(slug));
  }

  getActiveSlug(): string {
    return this.activeSlug;
  }

  async openWorkspace(slug: string, title?: string): Promise<OrbisCanvasSnapshot> {
    const next = this.sanitizeSlug(slug);
    this.activeSlug = next;
    this.loadedSlug = null;
    this.loadPromise = null;
    this.undoStack.length = 0;
    this.appliedOpIds.clear();
    this.liveSimulators.clear();
    await this.mentions.setActiveWorkspace(next);
    await this.ensureLoaded(title);
    return this.getSnapshot();
  }

  private createDefaultSnapshot(slug: string): OrbisCanvasSnapshot {
    const wsUri = formatCanonicalRef({
      scheme: 'ogp',
      authority: 'local',
      workspaceId: slug,
      kind: 'object',
      id: 'main-canvas',
    });
    const loopSpec = createStarterGameplayLoopSpec('harbor_core_loop', '核心采集与交易循环');
    return normalizeCanvasSnapshot({
      workspaceRef: { uri: wsUri },
      revision: 1,
      nodes: [
        {
          id: 'frame_craft',
          kind: 'frame',
          x: 40,
          y: 40,
          width: 780,
          height: 360,
          title: '🛠️ 资产打磨与工坊产线',
          status: 'draft',
          payload: { description: '搓素材全留画布空间，定稿再结晶发布入代码仓' },
          extensions: {},
        },
        {
          id: 'note_vision',
          kind: 'note',
          parentFrameId: 'frame_craft',
          x: 68,
          y: 96,
          width: 280,
          height: 190,
          title: '💡 视觉母题与灵感草记',
          status: 'draft',
          payload: {
            markdown: '晨光微缩手捏粘土 + 浮木黄铜铆钉九宫格 UI。\n- 建筑正门 +Z，带点分 socket.dressing.*\n- 零办公字体，按钮物理下沉 3px',
            palette: ['#E8A85A', '#2B6E8E', '#F4EFE6', '#3A2618'],
          },
          extensions: {},
        },
        {
          id: 'ws_diorama_1',
          kind: 'workshop',
          parentFrameId: 'frame_craft',
          x: 400,
          y: 96,
          width: 360,
          height: 220,
          title: '🏠 微缩粘土箱庭工坊',
          status: 'draft',
          payload: {
            workshopId: 'orbis.clay-diorama',
            inputs: {
              archetype: 'cottage_mediterranean_2f',
              seed: 42,
              roofTint: '#C9643B',
            },
          },
          extensions: {},
        },
        {
          id: 'loop_core_1',
          kind: 'gameplay',
          x: 860,
          y: 40,
          width: 420,
          height: 360,
          title: '🎮 核心玩法循环沙盘',
          status: 'draft',
          payload: {
            loopSpec,
          },
          extensions: {},
        },
      ],
      edges: [
        {
          id: 'edge_ref_1',
          kind: 'inspiration_ref',
          fromNode: 'note_vision',
          toNode: 'ws_diorama_1',
          label: '母题锁风',
          extensions: {},
        },
      ],
      extensions: {},
    }) as OrbisCanvasSnapshot;
  }

  private async ensureLoaded(titleOverride?: string): Promise<void> {
    if (this.loadedSlug === this.activeSlug) return;
    if (this.loadPromise) {
      await this.loadPromise;
      return;
    }
    const targetSlug = this.activeSlug;
    this.loadPromise = (async () => {
      const dir = this.getWorkspaceDir(targetSlug);
      await fsp.mkdir(path.join(dir, 'blobs', 'sha256'), { recursive: true });

      const metaPath = path.join(dir, 'workspace.meta.json');
      const canvasPath = path.join(dir, 'main.ogp-canvas.json');

      try {
        this.meta = JSON.parse(await fsp.readFile(metaPath, 'utf8')) as WorkspaceMetaFile;
        if (titleOverride) this.meta.title = titleOverride;
      } catch {
        this.meta = {
          slug: targetSlug,
          title: titleOverride ?? targetSlug,
          updatedAt: new Date().toISOString(),
          repoBindings: [],
        };
      }

      try {
        const rawSnap = JSON.parse(await fsp.readFile(canvasPath, 'utf8'));
        this.snapshot = normalizeCanvasSnapshot(rawSnap) as OrbisCanvasSnapshot;
      } catch {
        this.snapshot = this.createDefaultSnapshot(targetSlug);
        this.loadedSlug = targetSlug;
        await this.persist();
        return;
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
    this.meta.updatedAt = new Date().toISOString();
    await fsp.writeFile(path.join(dir, 'workspace.meta.json'), JSON.stringify(this.meta, null, 2) + '\n', 'utf8');
    await fsp.writeFile(
      path.join(dir, 'main.ogp-canvas.json'),
      JSON.stringify(this.snapshot, null, 2) + '\n',
      'utf8',
    );
    this.onChanged?.(this.snapshot);
  }

  async writeWorkspaceBlob(bytes: Uint8Array): Promise<{ sha256: string; blobRef: `blob:sha256:${string}` }> {
    await this.ensureLoaded();
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const p = path.join(this.getWorkspaceDir(), 'blobs', 'sha256', sha256);
    await fsp.writeFile(p, bytes);
    return { sha256, blobRef: `blob:sha256:${sha256}` };
  }

  async readWorkspaceBlob(sha256: string): Promise<Buffer | null> {
    await this.ensureLoaded();
    if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
    try {
      return await fsp.readFile(path.join(this.getWorkspaceDir(), 'blobs', 'sha256', sha256));
    } catch {
      return null;
    }
  }

  async hasWorkspaceBlob(sha256: string): Promise<boolean> {
    await this.ensureLoaded();
    if (!/^[0-9a-f]{64}$/.test(sha256)) return false;
    try {
      await fsp.access(path.join(this.getWorkspaceDir(), 'blobs', 'sha256', sha256));
      return true;
    } catch {
      return false;
    }
  }

  async listWorkspaces(): Promise<CanvasWorkspaceSummary[]> {
    await this.ensureLoaded();
    await fsp.mkdir(this.workspacesRoot, { recursive: true });
    const entries = await fsp.readdir(this.workspacesRoot, { withFileTypes: true });
    const summaries: CanvasWorkspaceSummary[] = [];

    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const slug = ent.name;
      const dir = path.join(this.workspacesRoot, slug);
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(dir, 'workspace.meta.json'), 'utf8')) as WorkspaceMetaFile;
        const snap = JSON.parse(await fsp.readFile(path.join(dir, 'main.ogp-canvas.json'), 'utf8')) as OrbisCanvasSnapshot;
        const openMentions =
          slug === this.activeSlug ? (await this.mentions.listMentions('open')).length : 0;
        summaries.push({
          slug,
          title: meta.title || slug,
          updatedAt: meta.updatedAt,
          nodeCount: Array.isArray(snap.nodes) ? snap.nodes.length : 0,
          edgeCount: Array.isArray(snap.edges) ? snap.edges.length : 0,
          openMentionCount: openMentions,
          repoBindings: (meta.repoBindings ?? []).map((b) => ({
            repoId: b.repoId,
            name: b.name,
            engineKind: b.engineKind,
            hasBoundPath: Boolean(b.localRootPath),
          })),
        });
      } catch {
        // skip incomplete folders
      }
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getSnapshot(): Promise<OrbisCanvasSnapshot> {
    await this.ensureLoaded();
    return JSON.parse(JSON.stringify(this.snapshot)) as OrbisCanvasSnapshot;
  }

  async readFiltered(filter?: {
    frameId?: string;
    kinds?: string[];
    rect?: [number, number, number, number];
  }): Promise<OrbisCanvasSnapshot> {
    const snap = await this.getSnapshot();
    if (!filter) return snap;
    let nodes = snap.nodes;
    if (filter.frameId) {
      nodes = nodes.filter((n) => n.id === filter.frameId || n.parentFrameId === filter.frameId);
    }
    if (filter.kinds && filter.kinds.length > 0) {
      const kSet = new Set(filter.kinds);
      nodes = nodes.filter((n) => kSet.has(n.kind));
    }
    if (filter.rect && filter.rect.length === 4) {
      const [rx, ry, rw, rh] = filter.rect;
      nodes = nodes.filter((n) => n.x + n.width >= rx && n.x <= rx + rw && n.y + n.height >= ry && n.y <= ry + rh);
    }
    const idSet = new Set(nodes.map((n) => n.id));
    const edges = snap.edges.filter((e) => idSet.has(e.fromNode) && idSet.has(e.toNode));
    return { ...snap, nodes, edges };
  }

  // ── Zero-Pollution External Game Repository Binding ──

  private async detectSharedVaultRoot(repoRoot: string): Promise<string | undefined> {
    let cur = path.resolve(repoRoot);
    for (let depth = 0; depth < 4; depth++) {
      const candidate = path.join(cur, 'game-assets', 'shared');
      try {
        const st = await fsp.stat(candidate);
        if (st.isDirectory()) return path.join(cur, 'game-assets');
      } catch {
        // climb up
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    return undefined;
  }

  async bindRepository(input: {
    repoId?: string;
    name?: string;
    localRootPath: string;
    sharedVaultPath?: string;
    engineKind?: 'vertecs' | 'godot' | 'custom';
  }): Promise<CanvasWorkspaceSummary> {
    await this.ensureLoaded();
    const absRoot = path.resolve(input.localRootPath);
    const stat = await fsp.stat(absRoot);
    if (!stat.isDirectory()) {
      throw new Error(`Target repository path is not a directory: "${absRoot}"`);
    }

    const folderName = path.basename(absRoot);
    const repoId = (input.repoId ?? folderName).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    let engineKind = input.engineKind;
    if (!engineKind) {
      try {
        await fsp.access(path.join(absRoot, 'project.godot'));
        engineKind = 'godot';
      } catch {
        engineKind = 'vertecs';
      }
    }

    const sharedVaultPath = input.sharedVaultPath
      ? path.resolve(input.sharedVaultPath)
      : await this.detectSharedVaultRoot(absRoot);

    const record: RepoBindingRecord = {
      repoId,
      name: input.name?.trim() || folderName,
      engineKind,
      localRootPath: absRoot,
      ...(sharedVaultPath ? { sharedVaultPath } : {}),
    };

    const existingIdx = this.meta.repoBindings.findIndex((b) => b.repoId === repoId);
    if (existingIdx >= 0) {
      this.meta.repoBindings[existingIdx] = record;
    } else {
      this.meta.repoBindings.push(record);
    }
    // IMPORTANT: ZERO files written inside `absRoot`!
    await this.persist();
    const list = await this.listWorkspaces();
    return list.find((w) => w.slug === this.activeSlug)!;
  }

  getRepoBindings(): RepoBindingRecord[] {
    return this.meta?.repoBindings ?? [];
  }

  // ── Idempotent Canvas Mutations & Per-Actor Undo ──

  async applyMutations(envelope: CanvasMutationEnvelope): Promise<{
    ok: boolean;
    idempotentReplay: boolean;
    revision: number;
    snapshot: OrbisCanvasSnapshot;
  }> {
    await this.ensureLoaded();
    if (this.appliedOpIds.has(envelope.operationId)) {
      return {
        ok: true,
        idempotentReplay: true,
        revision: this.snapshot.revision,
        snapshot: await this.getSnapshot(),
      };
    }

    if (
      envelope.expectedRevision !== undefined &&
      envelope.expectedRevision !== this.snapshot.revision
    ) {
      throw Object.assign(
        new Error(`409 revision_conflict: expected ${envelope.expectedRevision}, actual ${this.snapshot.revision}`),
        { statusCode: 409 },
      );
    }

    const prevNodes = JSON.parse(JSON.stringify(this.snapshot.nodes)) as OrbisCanvasNode[];
    const prevEdges = JSON.parse(JSON.stringify(this.snapshot.edges)) as OrbisCanvasEdge[];
    let nodes = [...prevNodes];
    let edges = [...prevEdges];
    const touchedNodes = new Set<string>();
    const touchedEdges = new Set<string>();

    for (const op of envelope.ops) {
      switch (op.op) {
        case 'canvas.nodes.create': {
          const created = normalizeCanvasNode(op.node) as OrbisCanvasNode;
          nodes = nodes.filter((n) => n.id !== created.id);
          nodes.push(created);
          touchedNodes.add(created.id);
          break;
        }
        case 'canvas.nodes.update': {
          const idx = nodes.findIndex((n) => n.id === op.id);
          if (idx >= 0) {
            const merged = normalizeCanvasNode({
              ...nodes[idx],
              ...op.patch,
              id: nodes[idx].id,
              payload: op.patch.payload ? { ...nodes[idx].payload, ...op.patch.payload } : nodes[idx].payload,
              extensions: op.patch.extensions
                ? { ...nodes[idx].extensions, ...op.patch.extensions }
                : nodes[idx].extensions,
            }) as OrbisCanvasNode;
            nodes[idx] = merged;
            touchedNodes.add(op.id);
          }
          break;
        }
        case 'canvas.nodes.remove': {
          nodes = nodes.filter((n) => n.id !== op.id);
          edges = edges.filter((e) => {
            const drop = e.fromNode === op.id || e.toNode === op.id;
            if (drop) touchedEdges.add(e.id);
            return !drop;
          });
          touchedNodes.add(op.id);
          break;
        }
        case 'canvas.edges.connect': {
          edges = edges.filter((e) => e.id !== op.edge.id);
          edges.push(op.edge as OrbisCanvasEdge);
          touchedEdges.add(op.edge.id);
          break;
        }
        case 'canvas.edges.disconnect': {
          edges = edges.filter((e) => e.id !== op.id);
          touchedEdges.add(op.id);
          break;
        }
        case 'canvas.candidates.adopt': {
          const idx = nodes.findIndex((n) => n.id === op.nodeId);
          if (idx >= 0) {
            const cand = nodes[idx].candidates?.find((c) => c.candidateId === op.candidateId);
            if (cand) {
              nodes[idx] = {
                ...nodes[idx],
                status: 'adopted',
                contentRef: cand.artifactRef,
              };
              touchedNodes.add(op.nodeId);
            }
          }
          break;
        }
        case 'canvas.candidates.reject': {
          const idx = nodes.findIndex((n) => n.id === op.nodeId);
          if (idx >= 0 && nodes[idx].candidates) {
            nodes[idx] = {
              ...nodes[idx],
              candidates: nodes[idx].candidates!.filter((c) => c.candidateId !== op.candidateId),
            };
            touchedNodes.add(op.nodeId);
          }
          break;
        }
        case 'canvas.delivery.publish_to_repo': {
          if (!envelope.dryRunPreview) {
            await this.publishToRepo({
              nodeIds: op.nodeIds,
              targetRepoId: op.targetRepoId,
              deliveryRoute: op.deliveryRoute,
            });
            nodes = [...this.snapshot.nodes];
          }
          break;
        }
      }
    }

    const validated = normalizeCanvasSnapshot({
      ...this.snapshot,
      revision: this.snapshot.revision + 1,
      nodes,
      edges,
    }) as OrbisCanvasSnapshot;

    if (envelope.dryRunPreview) {
      return {
        ok: true,
        idempotentReplay: false,
        revision: this.snapshot.revision,
        snapshot: validated,
      };
    }

    this.undoStack.push({
      operationId: envelope.operationId,
      actorId: envelope.actorId || 'user:creator',
      timestamp: new Date().toISOString(),
      prevNodes,
      prevEdges,
      touchedNodeIds: [...touchedNodes],
      touchedEdgeIds: [...touchedEdges],
    });
    if (this.undoStack.length > 100) this.undoStack.shift();

    this.snapshot = validated;
    this.appliedOpIds.add(envelope.operationId);
    await this.persist();

    return {
      ok: true,
      idempotentReplay: false,
      revision: this.snapshot.revision,
      snapshot: await this.getSnapshot(),
    };
  }

  /**
   * Scoped Per-Actor Undo: when `actorId` is specified (e.g. `"agent:agy"`), reverts only the
   * nodes/edges touched by that actor's latest operation while preserving untouched human edits!
   */
  async undo(opts?: { actorId?: string; targetOperationId?: string }): Promise<{
    undoneOperationId: string | null;
    revision: number;
    snapshot: OrbisCanvasSnapshot;
  }> {
    await this.ensureLoaded();
    let idx = -1;
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      const entry = this.undoStack[i];
      if (opts?.targetOperationId && entry.operationId !== opts.targetOperationId) continue;
      if (opts?.actorId && entry.actorId !== opts.actorId) continue;
      idx = i;
      break;
    }
    if (idx < 0) {
      return { undoneOperationId: null, revision: this.snapshot.revision, snapshot: await this.getSnapshot() };
    }

    const [entry] = this.undoStack.splice(idx, 1);
    let nextNodes: OrbisCanvasNode[];
    let nextEdges: OrbisCanvasEdge[];

    if (!opts?.actorId && !opts?.targetOperationId) {
      nextNodes = entry.prevNodes;
      nextEdges = entry.prevEdges;
    } else {
      // Partial surgical rollback for touched IDs only
      const prevNodeMap = new Map(entry.prevNodes.map((n) => [n.id, n]));
      const touchedN = new Set(entry.touchedNodeIds);
      nextNodes = this.snapshot.nodes.filter((n) => !touchedN.has(n.id));
      for (const id of touchedN) {
        const old = prevNodeMap.get(id);
        if (old) nextNodes.push(old);
      }
      const nextNodeIdSet = new Set(nextNodes.map((n) => n.id));
      const prevEdgeMap = new Map(entry.prevEdges.map((e) => [e.id, e]));
      const touchedE = new Set(entry.touchedEdgeIds);
      nextEdges = this.snapshot.edges.filter(
        (e) => !touchedE.has(e.id) && nextNodeIdSet.has(e.fromNode) && nextNodeIdSet.has(e.toNode),
      );
      for (const id of touchedE) {
        const oldE = prevEdgeMap.get(id);
        if (oldE && nextNodeIdSet.has(oldE.fromNode) && nextNodeIdSet.has(oldE.toNode)) {
          nextEdges.push(oldE);
        }
      }
    }

    this.snapshot = normalizeCanvasSnapshot({
      ...this.snapshot,
      revision: this.snapshot.revision + 1,
      nodes: nextNodes,
      edges: nextEdges,
    }) as OrbisCanvasSnapshot;
    this.appliedOpIds.delete(entry.operationId);
    await this.persist();

    return {
      undoneOperationId: entry.operationId,
      revision: this.snapshot.revision,
      snapshot: await this.getSnapshot(),
    };
  }

  // ── Read-Only Repo Lens (`结果仓透视镜`) ──

  private async walkFilesRel(dir: string, baseDir = dir, maxFiles = 400): Promise<string[]> {
    const out: string[] = [];
    try {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (out.length >= maxFiles) break;
        if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name.startsWith('.')) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          out.push(...(await this.walkFilesRel(full, baseDir, maxFiles - out.length)));
        } else {
          out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
        }
      }
    } catch {
      // directory may not exist
    }
    return out;
  }

  async auditRepoLens(
    targetRepoId?: string,
    filter?: 'all' | RepoLensHealth,
  ): Promise<RepoLensReport> {
    await this.ensureLoaded();
    const binding = targetRepoId
      ? this.meta.repoBindings.find((b) => b.repoId === targetRepoId)
      : this.meta.repoBindings[0];

    if (!binding || !binding.localRootPath) {
      return {
        repoId: targetRepoId ?? 'unbound',
        repoName: '未绑定游戏代码仓',
        scannedAt: new Date().toISOString(),
        counts: { healthy_active: 0, outdated_in_repo: 0, orphan_in_repo: 0, broken_link: 0 },
        items: [],
      };
    }

    const root = binding.localRootPath;
    const items: RepoLensItem[] = [];
    const referencedRelPaths = new Set<string>();

    // 1. Inspect `assets.manifest.json` if present
    const manifestPath = path.join(root, 'assets.manifest.json');
    try {
      const manifestRaw = JSON.parse(await fsp.readFile(manifestPath, 'utf8')) as Record<string, unknown>;
      const assetsObj =
        manifestRaw.assets && typeof manifestRaw.assets === 'object'
          ? (manifestRaw.assets as Record<string, unknown>)
          : manifestRaw;
      for (const [assetKey, entry] of Object.entries(assetsObj)) {
        if (assetKey.startsWith('$') || assetKey === 'version' || assetKey === 'game') continue;
        const rel =
          typeof entry === 'string'
            ? entry
            : entry && typeof entry === 'object' && typeof (entry as { path?: string; src?: string }).path === 'string'
              ? (entry as { path: string }).path
              : entry && typeof entry === 'object' && typeof (entry as { src?: string }).src === 'string'
                ? (entry as { src: string }).src
                : '';
        if (!rel) continue;
        const cleanRel = rel.replace(/^\/+/, '');
        referencedRelPaths.add(cleanRel);

        const localCandidates = [
          path.join(root, cleanRel),
          path.join(root, 'public', cleanRel),
          ...(binding.sharedVaultPath ? [path.join(binding.sharedVaultPath, 'shared', cleanRel)] : []),
        ];
        let foundPath: string | null = null;
        for (const c of localCandidates) {
          try {
            await fsp.access(c);
            foundPath = c;
            break;
          } catch {
            // next
          }
        }

        const linkedNode = this.snapshot.nodes.find(
          (n) =>
            n.extensions['orbisloom.delivery']?.targetRepoId === binding.repoId &&
            (n.extensions['orbisloom.delivery']?.manifestAssetId === assetKey ||
              n.extensions['orbisloom.delivery']?.repoRelPath === cleanRel),
        );

        if (!foundPath) {
          items.push({
            id: `asset:${assetKey}`,
            repoId: binding.repoId,
            kind: 'asset',
            label: assetKey,
            relativePath: cleanRel,
            status: 'broken_link',
            linkedCanvasNodeId: linkedNode?.id,
            detail: 'assets.manifest.json 引用了缺失文件',
          });
        } else {
          const fileSha = crypto
            .createHash('sha256')
            .update(await fsp.readFile(foundPath))
            .digest('hex');
          const canvasHeadSha = linkedNode?.contentRef?.sha256;
          const isOutdated = Boolean(canvasHeadSha && canvasHeadSha !== fileSha);
          items.push({
            id: `asset:${assetKey}`,
            repoId: binding.repoId,
            kind: 'asset',
            label: assetKey,
            relativePath: cleanRel,
            status: isOutdated ? 'outdated_in_repo' : 'healthy_active',
            sha256: fileSha,
            linkedCanvasNodeId: linkedNode?.id,
            detail: isOutdated ? '画布已有新定稿版本待同步入仓' : '健康在用',
          });
        }
      }
    } catch {
      // repo may not use assets.manifest.json yet
    }

    // 2. Scan local asset folders for orphan assets
    for (const assetSub of ['public/assets', 'assets']) {
      const absSub = path.join(root, assetSub);
      const files = await this.walkFilesRel(absSub, root, 200);
      for (const rel of files) {
        const stripped = rel.replace(/^public\//, '');
        if (referencedRelPaths.has(rel) || referencedRelPaths.has(stripped)) continue;
        // If there was no manifest at all, mark active; otherwise orphan
        const hasManifestRefs = referencedRelPaths.size > 0;
        items.push({
          id: `file:${rel}`,
          repoId: binding.repoId,
          kind: 'asset',
          label: path.basename(rel),
          relativePath: rel,
          status: hasManifestRefs ? 'orphan_in_repo' : 'healthy_active',
          detail: hasManifestRefs ? '躺在代码仓内但未被 manifest 引用（孤儿资产）' : '本地仓库资产',
        });
      }
    }

    // 3. Scan `src/domains/*` or `src/domain/*`
    for (const domRoot of ['src/domains', 'src/domain']) {
      try {
        const entries = await fsp.readdir(path.join(root, domRoot), { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const rel = `${domRoot}/${ent.name}`;
          items.push({
            id: `domain:${ent.name}`,
            repoId: binding.repoId,
            kind: 'domain',
            label: ent.name,
            relativePath: rel,
            status: 'healthy_active',
            detail: '无头玩法领域模块',
          });
        }
      } catch {
        // ignore
      }
    }

    const counts: Record<RepoLensHealth, number> = {
      healthy_active: 0,
      outdated_in_repo: 0,
      orphan_in_repo: 0,
      broken_link: 0,
    };
    for (const it of items) counts[it.status] += 1;

    const filtered = filter && filter !== 'all' ? items.filter((i) => i.status === filter) : items;
    return {
      repoId: binding.repoId,
      repoName: binding.name,
      scannedAt: new Date().toISOString(),
      counts,
      items: filtered,
    };
  }

  async pullRepoItemToCanvas(repoId: string, item: Pick<RepoLensItem, 'id' | 'kind' | 'label' | 'relativePath'>): Promise<OrbisCanvasNode> {
    await this.ensureLoaded();
    const nodeId = `pulled_${item.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const existing = this.snapshot.nodes.find((n) => n.id === nodeId);
    if (existing) return existing;

    const newNode = normalizeCanvasNode({
      id: nodeId,
      kind: item.kind === 'domain' ? 'gameplay' : 'asset',
      x: 120 + (this.snapshot.nodes.length % 5) * 60,
      y: 440 + Math.floor(this.snapshot.nodes.length / 5) * 50,
      width: item.kind === 'domain' ? 380 : 280,
      height: item.kind === 'domain' ? 260 : 200,
      title: `${item.kind === 'domain' ? '🎮' : '📦'} ${item.label}`,
      status: 'published',
      payload:
        item.kind === 'domain'
          ? { domainPath: item.relativePath, loopSpec: createStarterGameplayLoopSpec(item.label, item.label) }
          : { relativePath: item.relativePath },
      extensions: {
        'orbisloom.delivery': {
          targetRepoId: repoId,
          deliveryRoute: 'game_local',
          repoRelPath: item.relativePath,
          publishedVersion: 'v1',
          publishedSha256: '',
          publishedAt: new Date().toISOString(),
        },
      },
    }) as OrbisCanvasNode;

    await this.applyMutations({
      operationId: `pull_${crypto.randomUUID()}`,
      canvasId: 'main',
      actorId: 'user:creator',
      ops: [{ op: 'canvas.nodes.create', node: newNode }],
    });
    return newNode;
  }

  // ── Four-Layer Universe Dual-Route Crystallize & Publish Gate (`W5`) ──

  async publishToRepo(params: {
    nodeIds: string[];
    targetRepoId?: string;
    deliveryRoute?: 'shared_vault' | 'game_local';
  }): Promise<PublishDeliveryReceipt[]> {
    await this.ensureLoaded();
    const binding = params.targetRepoId
      ? this.meta.repoBindings.find((b) => b.repoId === params.targetRepoId)
      : this.meta.repoBindings[0];
    if (!binding || !binding.localRootPath) {
      throw new Error('No bound target game code repository found; call bindRepository first');
    }

    const receipts: PublishDeliveryReceipt[] = [];
    const nowIso = new Date().toISOString();

    for (const nodeId of params.nodeIds) {
      const idx = this.snapshot.nodes.findIndex((n) => n.id === nodeId);
      if (idx < 0) continue;
      const node = this.snapshot.nodes[idx];

      const prevDelivery = node.extensions['orbisloom.delivery'];
      const requestedRoute = params.deliveryRoute ?? prevDelivery?.deliveryRoute ?? 'shared_vault';
      const effectiveRoute: 'shared_vault' | 'game_local' =
        requestedRoute === 'shared_vault' && binding.sharedVaultPath ? 'shared_vault' : 'game_local';

      // Resolve clean payload bytes (from workspace CAS blob or deterministic GLB/JSON crystallization)
      let bytes: Buffer;
      let defaultExt = '.json';
      if (node.contentRef?.sha256) {
        const cached = await this.readWorkspaceBlob(node.contentRef.sha256);
        bytes = cached ?? Buffer.from(buildSampleGlbFixture());
        defaultExt = node.contentRef.mediaType === 'model/gltf-binary' ? '.glb' : '.json';
      } else if (node.kind === 'asset') {
        bytes = Buffer.from(buildSampleGlbFixture());
        defaultExt = '.glb';
      } else {
        bytes = Buffer.from(JSON.stringify(node.payload, null, 2) + '\n', 'utf8');
        defaultExt = '.json';
      }

      const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
      const safeSlug = node.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const manifestAssetId = prevDelivery?.manifestAssetId ?? safeSlug;
      const cleanSubPath = (
        prevDelivery?.repoRelPath ??
        (defaultExt === '.glb' ? `models3d/workbench/${safeSlug}.glb` : `data/workbench/${safeSlug}${defaultExt}`)
      ).replace(/^\/+/, '');

      let catalogUpdated = false;
      let manifestUpdated = false;
      let writtenRelPath = cleanSubPath;

      if (effectiveRoute === 'shared_vault' && binding.sharedVaultPath) {
        // L3 Shared Asset Vault route (`game-assets/shared/<cleanSubPath>` + `catalog.json` + L4 `assets.manifest.json`)
        const destAbs = path.join(binding.sharedVaultPath, 'shared', cleanSubPath);
        await fsp.mkdir(path.dirname(destAbs), { recursive: true });
        await fsp.writeFile(destAbs, bytes);

        const catalogPath = path.join(binding.sharedVaultPath, 'catalog.json');
        let catalogDoc: Record<string, unknown> = { version: 1, assets: {} };
        try {
          catalogDoc = JSON.parse(await fsp.readFile(catalogPath, 'utf8')) as Record<string, unknown>;
        } catch {
          // create fresh catalog in isolated workspace/test
        }
        const catAssets =
          catalogDoc.assets && typeof catalogDoc.assets === 'object'
            ? (catalogDoc.assets as Record<string, unknown>)
            : ((catalogDoc.assets = {}), catalogDoc.assets as Record<string, unknown>);
        catAssets[cleanSubPath] = {
          path: cleanSubPath,
          sha256,
          bytes: bytes.byteLength,
          updatedAt: nowIso,
        };
        await fsp.writeFile(catalogPath, JSON.stringify(catalogDoc, null, 2) + '\n', 'utf8');
        catalogUpdated = true;
      } else {
        // L4 Game-Local route (`<repo>/public/assets/<cleanSubPath>` for Vertecs or `<repo>/assets/<cleanSubPath>` for Godot)
        const prefix = binding.engineKind === 'godot' ? 'assets' : 'public/assets';
        writtenRelPath = cleanSubPath.startsWith('public/') || cleanSubPath.startsWith('assets/')
          ? cleanSubPath
          : `${prefix}/${cleanSubPath}`;
        const destAbs = path.join(binding.localRootPath, writtenRelPath);
        await fsp.mkdir(path.dirname(destAbs), { recursive: true });
        await fsp.writeFile(destAbs, bytes);
      }

      // Register in L4 game `assets.manifest.json` if present (or for Vertecs repos)
      const manifestPath = path.join(binding.localRootPath, 'assets.manifest.json');
      try {
        const rawManifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8')) as Record<string, unknown>;
        const targetBag =
          rawManifest.assets && typeof rawManifest.assets === 'object'
            ? (rawManifest.assets as Record<string, unknown>)
            : rawManifest;
        targetBag[manifestAssetId] =
          effectiveRoute === 'shared_vault'
            ? { source: 'shared', path: cleanSubPath, sha256 }
            : { source: 'local', path: writtenRelPath, sha256 };
        await fsp.writeFile(manifestPath, JSON.stringify(rawManifest, null, 2) + '\n', 'utf8');
        manifestUpdated = true;
      } catch {
        // leave non-manifest repos untouched
      }

      const versionLabel = node.contentRef?.pinnedVersion ?? `r${this.snapshot.revision}`;
      this.snapshot.nodes[idx] = {
        ...node,
        status: 'published',
        extensions: {
          ...node.extensions,
          'orbisloom.delivery': {
            targetRepoId: binding.repoId,
            deliveryRoute: effectiveRoute,
            repoRelPath: writtenRelPath,
            manifestAssetId,
            publishedVersion: versionLabel,
            publishedSha256: sha256,
            publishedAt: nowIso,
          },
        },
      };

      receipts.push({
        nodeId,
        targetRepoId: binding.repoId,
        deliveryRoute: effectiveRoute,
        writtenRelPath,
        manifestUpdated,
        catalogUpdated,
        sha256,
        publishedAt: nowIso,
      });
    }

    if (receipts.length > 0) {
      this.snapshot.revision += 1;
      await this.persist();
    }
    return receipts;
  }

  // ── Gameplay Loop Sandbox Simulation & Golden Trace Handoff (`W4`) ──

  private extractNodeLoopSpec(nodeId: string): { node: OrbisCanvasNode; spec: GameplayLoopSpec } {
    const node = this.snapshot.nodes.find((n) => n.id === nodeId);
    if (!node) throw new Error(`Gameplay node "${nodeId}" not found on canvas`);
    const rawSpec = node.payload.loopSpec ?? createStarterGameplayLoopSpec(node.id, node.title);
    return { node, spec: normalizeGameplayLoopSpec(rawSpec) };
  }

  async stepGameplayLoop(params: {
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
    await this.ensureLoaded();
    const { spec } = this.extractNodeLoopSpec(params.nodeId);
    let sim = this.liveSimulators.get(params.nodeId);
    if (!sim || params.reset) {
      sim = new GameplayLoopSimulator(spec, {
        seed: params.seed ?? 42,
        enabledModuleIds: params.enabledModuleIds,
      });
      this.liveSimulators.set(params.nodeId, sim);
      if (params.reset && !params.invokedActionId) {
        return {
          tick: sim.getTick(),
          pools: sim.getPoolsSnapshot(),
          availableActionIds: sim.getAvailableManualActions().map((a) => a.id),
          lastStep: null,
        };
      }
    }
    const lastStep = sim.step(params.invokedActionId);
    return {
      tick: sim.getTick(),
      pools: sim.getPoolsSnapshot(),
      availableActionIds: sim.getAvailableManualActions().map((a) => a.id),
      lastStep,
    };
  }

  async batchSimulateGameplayLoop(params: {
    nodeId: string;
    steps?: number;
    seed?: number;
    enabledModuleIds?: string[];
  }): Promise<GameplayGoldenTrace> {
    await this.ensureLoaded();
    const { spec } = this.extractNodeLoopSpec(params.nodeId);
    const sim = new GameplayLoopSimulator(spec, {
      seed: params.seed ?? 42,
      enabledModuleIds: params.enabledModuleIds,
    });
    return sim.runPolicySimulation({ steps: Math.max(1, Math.min(2000, params.steps ?? 200)) });
  }

  async handoffGameplayLoopToAgent(params: {
    nodeId: string;
    steps?: number;
    seed?: number;
    userNote?: string;
    targetDomainName?: string;
  }): Promise<{ mentionId: string; clipboardToken: string; trace: GameplayGoldenTrace }> {
    await this.ensureLoaded();
    const { node, spec } = this.extractNodeLoopSpec(params.nodeId);
    const trace = await this.batchSimulateGameplayLoop({
      nodeId: params.nodeId,
      steps: params.steps ?? 120,
      seed: params.seed ?? 42,
    });
    const binding = this.meta.repoBindings[0];
    const domainSlug = (params.targetDomainName ?? spec.loopId).replace(/[^a-z0-9_-]/gi, '-').toLowerCase();

    const created = await this.mentions.createMention(
      {
        sourceDomain: 'canvas_node',
        label: `玩法循环结晶 · ${node.title} (${spec.loopId})`,
        targetUri: formatCanonicalRef({
          scheme: 'ogp',
          authority: 'local',
          workspaceId: this.activeSlug,
          kind: 'loop',
          id: spec.loopId,
        }),
        relatedRepoTargets: binding
          ? [
              { repositoryId: binding.repoId, relativePath: `src/domains/${domainSlug}/index.ts` },
              { repositoryId: binding.repoId, relativePath: `test/${domainSlug}.golden.test.ts` },
            ]
          : [],
        snapshotData: {
          loopSpec: spec,
          goldenTrace: trace,
        },
        userNote:
          params.userNote ||
          `按此画布验证无死锁的玩法循环契约与 GoldenTrace (${trace.steps.length} ticks, seed=${trace.seed}) 实现无头领域代码与回归单测`,
      },
      {
        'orbisloom.context': {
          workspaceSlug: this.activeSlug,
          goldenTraceLoopId: spec.loopId,
        },
      },
    );

    return {
      mentionId: created.mention.mentionId,
      clipboardToken: created.clipboardToken,
      trace,
    };
  }
}
