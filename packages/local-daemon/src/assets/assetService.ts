import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeAssetEntry,
  type AssetAuditSummary,
  type AssetEntry,
  type AssetEntryWithUsage,
  type AssetHealthStatus,
  type AssetKind,
  type AssetManifest,
  type AssetSource,
  type AssetTrashRecord,
  type BlobRef,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

export interface ImportAssetInput {
  name: string;
  kind?: AssetKind;
  mimeType?: string;
  ext?: string;
  dataBase64?: string;
  dataBytes?: Uint8Array;
  filePath?: string;
  source?: AssetSource;
  provider?: string;
  model?: string;
  prompt?: string;
  tags?: string[];
  groupId?: string;
  variantKey?: string;
  width?: number;
  height?: number;
  derivedFrom?: BlobRef;
  refBlobRefs?: BlobRef[];
}

export interface UpdateAssetPatch {
  name?: string;
  tags?: string[];
  locked?: boolean;
  variantKey?: string;
}

export interface AssetGcResult {
  dryRun: boolean;
  scannedBlobs: number;
  protectedBlobs: number;
  orphanBlobs: string[];
  freedBytes: number;
}

function guessKindFromMime(mimeType: string, ext: string): AssetKind {
  const m = mimeType.toLowerCase();
  const e = ext.toLowerCase();
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(e)) return 'image';
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(e)) return 'video';
  if (m.startsWith('audio/') || ['wav', 'mp3', 'ogg', 'flac'].includes(e)) return 'audio';
  if (m === 'model/gltf-binary' || e === 'glb' || e === 'gltf') return 'glb';
  if (['ts', 'tsx', 'js', 'mjs'].includes(e)) return 'script';
  return 'image';
}

function guessMimeFromExt(ext: string): string {
  switch (ext.toLowerCase().replace(/^\./, '')) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'wav':
      return 'audio/wav';
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
      return 'audio/ogg';
    case 'glb':
      return 'model/gltf-binary';
    case 'gltf':
      return 'model/gltf+json';
    case 'svg':
      return 'image/svg+xml';
    case 'json':
      return 'application/json';
    default:
      return 'application/octet-stream';
  }
}

const EXTERNAL_ASSET_EXTS = new Set([
  'glb',
  'gltf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'wav',
  'ogg',
  'mp3',
  'mp4',
  'webm',
]);

const EXTERNAL_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'blobs',
  'dist',
  '.vite',
  'bake',
  'tmp',
  '_tmp',
  '_qa',
  'qa',
  'renders',
  'shots',
  'debug',
  'review-r1',
  'review-r2',
  '__pycache__',
]);

export function computeExternalBlobRef(relPath: string): BlobRef {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const hash = crypto.createHash('sha256').update(`ext:${norm}`).digest('hex');
  return `blob:sha256:${hash}`;
}

function collectBlobRefsFromUnknown(val: unknown, out: Set<string>): void {
  if (typeof val === 'string') {
    if (/^blob:sha256:[a-f0-9]{64}$/i.test(val)) out.add(val);
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectBlobRefsFromUnknown(item, out);
    return;
  }
  if (val && typeof val === 'object') {
    for (const v of Object.values(val as Record<string, unknown>)) {
      collectBlobRefsFromUnknown(v, out);
    }
  }
}

/**
 * Canonical Asset Lifecycle Service:
 * - Enforces single defaults-table normalization (`normalizeAssetEntry`) on every read/write.
 * - Tracks live `usedBy` references across scene, forge, and cast files.
 * - Supports Version Stacks (`groupId` + `variantKey`), independent Fork, reference-guarded Delete, and Git-safe CAS GC.
 */
export class AssetService {
  private readonly storage: NodeFsStorage;
  private externalCache: {
    key: string;
    at: number;
    entries: AssetEntry[];
    byBlobRef: Map<string, { absPath: string; relPath: string; mimeType: string }>;
  } | null = null;
  private codeUsageCache: {
    root: string;
    at: number;
    byRelPath: Map<string, Set<string>>;
    byBasename: Map<string, Set<string>>;
    manifestByBasename: Map<string, Set<string>>;
    manifestDeclaredFiles: Array<{ relPath: string; manifestRel: string }>;
  } | null = null;

  constructor(storage: NodeFsStorage) {
    this.storage = storage;
  }

  invalidateExternalCache(): void {
    this.externalCache = null;
    this.codeUsageCache = null;
  }

  /**
   * Zero-copy discovery of real project assets under `runtime.assetRoots`
   * (e.g. `assets/models3d/env-v2`, `assets/characters3d`, `assets/ui`).
   * Never copies files into CAS `assets/blobs/`; assigns deterministic `blobRef` + `externalPath`.
   */
  async scanExternalAssets(maxAssets = 450): Promise<AssetEntry[]> {
    const active = await this.storage.getActiveProject();
    const root = this.storage.getActiveRootPath();
    if (!active || !root) return [];

    const roots = active.doc.runtime?.assetRoots ?? [];
    if (!Array.isArray(roots) || roots.length === 0) return [];
    const excludePatterns = (active.doc.runtime?.assetExcludePatterns ?? [])
      .map((p) => String(p).toLowerCase().trim())
      .filter(Boolean);

    const cacheKey = `${root}|${roots.join(',')}|${excludePatterns.join(',')}|${maxAssets}`;
    if (this.externalCache && this.externalCache.key === cacheKey && Date.now() - this.externalCache.at < 45_000) {
      return this.externalCache.entries;
    }

    const absRoot = path.resolve(root);
    const entries: AssetEntry[] = [];
    const byBlobRef = new Map<string, { absPath: string; relPath: string; mimeType: string }>();
    const seenRel = new Set<string>();

    const walk = async (absDir: string, rootLabel: string, depth: number): Promise<void> => {
      if (entries.length >= maxAssets || depth > 5) return;
      let dirents;
      try {
        dirents = await fsp.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      dirents.sort((a, b) => a.name.localeCompare(b.name));

      for (const d of dirents) {
        if (entries.length >= maxAssets) break;
        if (d.name.startsWith('.') || EXTERNAL_SKIP_DIRS.has(d.name)) continue;
        const absChild = path.join(absDir, d.name);
        if (d.isDirectory()) {
          await walk(absChild, rootLabel, depth + 1);
          continue;
        }
        if (!d.isFile()) continue;
        const ext = path.extname(d.name).slice(1).toLowerCase();
        if (!EXTERNAL_ASSET_EXTS.has(ext)) continue;

        const relPath = path.relative(absRoot, absChild).replace(/\\/g, '/');
        if (!relPath || relPath.startsWith('..') || seenRel.has(relPath)) continue;
        const lowerRel = relPath.toLowerCase();
        if (excludePatterns.some((pat) => lowerRel.includes(pat))) continue;
        seenRel.add(relPath);

        let stat;
        try {
          stat = await fsp.stat(absChild);
        } catch {
          continue;
        }

        const mimeType = guessMimeFromExt(ext);
        const kind = guessKindFromMime(mimeType, ext);
        const blobRef = computeExternalBlobRef(relPath);
        const stem = path.basename(d.name, `.${ext}`);
        const parentName = path.basename(path.dirname(absChild));
        const displayName = parentName && parentName !== 'assets' ? `${parentName}/${stem}` : stem;
        const pathParts = relPath.split('/').slice(0, -1).filter((p) => p && p !== 'assets');
        const tags = Array.from(new Set(['external', ...pathParts.slice(0, 3), ext]));
        const mtimeIso = stat.mtime.toISOString();

        const entry = normalizeAssetEntry({
          id: `ext:${relPath}`,
          name: displayName,
          kind,
          mimeType,
          blobRef,
          sizeBytes: stat.size,
          source: 'import',
          tags,
          groupId: `ext:${relPath}`,
          variantKey: 'default',
          version: 1,
          isActiveVersion: true,
          externalPath: relPath,
          locked: false,
          createdAt: mtimeIso,
          updatedAt: mtimeIso,
        });

        entries.push(entry);
        byBlobRef.set(blobRef, { absPath: absChild, relPath, mimeType });
      }
    };

    for (const rawRel of roots) {
      if (entries.length >= maxAssets) break;
      const cleanRel = String(rawRel ?? '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
      if (!cleanRel || cleanRel.includes('..')) continue;
      const absTarget = path.resolve(absRoot, cleanRel);
      if (absTarget !== absRoot && !absTarget.startsWith(absRoot + path.sep)) continue;
      await walk(absTarget, cleanRel, 0);
    }

    this.externalCache = {
      key: cacheKey,
      at: Date.now(),
      entries,
      byBlobRef,
    };
    return entries;
  }

  async resolveExternalByBlobRef(
    ref: BlobRef,
  ): Promise<{ absPath: string; relPath: string; mimeType: string } | null> {
    await this.scanExternalAssets();
    return this.externalCache?.byBlobRef.get(ref) ?? null;
  }

  async readNormalizedManifest(): Promise<AssetManifest> {
    const raw = await this.storage.readAssetManifest();
    const assets = (Array.isArray(raw.assets) ? raw.assets : []).map((a) =>
      normalizeAssetEntry(a as unknown as Partial<AssetEntry> & Record<string, unknown>),
    );
    return {
      version: 1,
      updatedAt: raw.updatedAt || new Date().toISOString(),
      assets,
    };
  }

  private async writeManifest(assets: AssetEntry[]): Promise<AssetManifest> {
    const normalized = assets.map((a) =>
      normalizeAssetEntry(a as unknown as Partial<AssetEntry> & Record<string, unknown>),
    );
    const manifest: AssetManifest = {
      version: 1,
      updatedAt: new Date().toISOString(),
      assets: normalized,
    };
    await this.storage.writeText('assets/manifest.json', JSON.stringify(manifest, null, 2));
    return manifest;
  }

  /**
   * Computes exact `usedBy` consumers for every asset id / blobRef in the active project.
   */
  async computeUsageMap(): Promise<{ byAssetId: Map<string, Set<string>>; byBlobRef: Map<string, Set<string>> }> {
    const byAssetId = new Map<string, Set<string>>();
    const byBlobRef = new Map<string, Set<string>>();

    const addId = (id: string, consumer: string) => {
      const set = byAssetId.get(id) ?? new Set<string>();
      set.add(consumer);
      byAssetId.set(id, set);
    };
    const addBlob = (ref: string, consumer: string) => {
      const set = byBlobRef.get(ref) ?? new Set<string>();
      set.add(consumer);
      byBlobRef.set(ref, set);
    };

    const active = await this.storage.getActiveProject();
    const scenePath = active?.doc.entryScene || 'world/scene.json';
    const sceneRaw = await this.storage.readText(scenePath);
    if (sceneRaw) {
      try {
        const scene = JSON.parse(sceneRaw) as SceneDoc;
        for (const ent of scene.entities ?? []) {
          const consumer = `entity:${ent.id}`;
          if (ent.textureBlob) addBlob(ent.textureBlob, consumer);
          if (ent.modelBlobRef) addBlob(ent.modelBlobRef, consumer);
          if (ent.assetId) addId(ent.assetId, consumer);
          if (ent.components) {
            const nested = new Set<string>();
            collectBlobRefsFromUnknown(ent.components, nested);
            for (const ref of nested) addBlob(ref, consumer);
          }
        }
      } catch {
        // ignore malformed scene json
      }
    }

    const [forgeFiles, castFiles] = await Promise.all([
      this.storage.listFiles('forge/'),
      this.storage.listFiles('cast/'),
    ]);
    for (const f of [...forgeFiles, ...castFiles]) {
      if (f.path.endsWith('.json')) {
        const raw = await this.storage.readText(f.path);
        if (!raw) continue;
        const matches = raw.match(/blob:sha256:[a-f0-9]{64}/gi) ?? [];
        for (const ref of matches) addBlob(ref, f.path);
      }
    }

    return { byAssetId, byBlobRef };
  }

  private async scanCodeAndManifestRefs(): Promise<{
    byRelPath: Map<string, Set<string>>;
    byBasename: Map<string, Set<string>>;
    manifestByBasename: Map<string, Set<string>>;
    manifestDeclaredFiles: Array<{ relPath: string; manifestRel: string }>;
  }> {
    const root = this.storage.getActiveRootPath();
    if (!root) {
      return { byRelPath: new Map(), byBasename: new Map(), manifestByBasename: new Map(), manifestDeclaredFiles: [] };
    }
    if (this.codeUsageCache && this.codeUsageCache.root === root && Date.now() - this.codeUsageCache.at < 60_000) {
      return {
        byRelPath: this.codeUsageCache.byRelPath,
        byBasename: this.codeUsageCache.byBasename,
        manifestByBasename: this.codeUsageCache.manifestByBasename,
        manifestDeclaredFiles: this.codeUsageCache.manifestDeclaredFiles,
      };
    }

    const byRelPath = new Map<string, Set<string>>();
    const byBasename = new Map<string, Set<string>>();
    const manifestByBasename = new Map<string, Set<string>>();
    const manifestDeclaredFiles: Array<{ relPath: string; manifestRel: string }> = [];
    const seenDeclared = new Set<string>();
    const add = (map: Map<string, Set<string>>, key: string, consumer: string) => {
      const k = key.toLowerCase();
      const set = map.get(k) ?? new Set<string>();
      set.add(consumer);
      map.set(k, set);
    };

    const absRoot = path.resolve(root);
    // 1. Scan src/ for asset filenames/stems/paths (e.g. `campfire_v2`, `b_tent.png`, `char_cat_captain`)
    const srcDir = path.join(absRoot, 'src');
    const walkSrc = async (dir: string, depth: number): Promise<void> => {
      if (depth > 6) return;
      let dirents;
      try {
        dirents = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of dirents) {
        if (d.name.startsWith('.') || d.name === 'node_modules') continue;
        const full = path.join(dir, d.name);
        if (d.isDirectory()) {
          await walkSrc(full, depth + 1);
        } else if (/\.(ts|tsx|js|mjs|json)$/.test(d.name)) {
          let txt = '';
          try {
            txt = await fsp.readFile(full, 'utf8');
          } catch {
            continue;
          }
          const consumer = path.relative(absRoot, full).replace(/\\/g, '/');
          for (const m of txt.matchAll(/[a-zA-Z0-9_.\-\/]+\.(?:glb|gltf|png|jpg|jpeg|webp|wav|ogg|mp3)/gi)) {
            const raw = m[0].replace(/^\/+/, '');
            add(byRelPath, raw, consumer);
            add(byBasename, path.basename(raw), consumer);
          }
          for (const m of txt.matchAll(/['"`]([a-zA-Z0-9][a-zA-Z0-9_-]{2,48})['"`]/g)) {
            add(byBasename, `${m[1]}.glb`, consumer);
            add(byBasename, `char_${m[1]}.glb`, consumer);
            add(byBasename, `${m[1]}.png`, consumer);
          }
        }
      }
    };
    await walkSrc(srcDir, 0);

    // 2. Scan active manifest.json / v8_manifest.json / index.json inside assetRoots (Tier 1 authoritative whitelist)
    // Parse JSON structurally so external provenance keys like `src: "D:/ai/..."` are NEVER misreported as missing files!
    const collectManifestAssetPaths = (val: unknown, out: string[]): void => {
      if (!val || typeof val !== 'object') return;
      if (Array.isArray(val)) {
        for (const item of val) collectManifestAssetPaths(item, out);
        return;
      }
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (k === 'src' || k === 'source' || k === 'sourceFiles' || k === 'srcPath') continue;
        if (typeof v === 'string') {
          const s = v.trim();
          if (
            !s.includes(':') &&
            !s.startsWith('..') &&
            /\.(?:glb|gltf|png|jpg|jpeg|webp|wav|ogg|mp3)$/i.test(s)
          ) {
            out.push(s.replace(/^\/+/, ''));
          }
        } else if (v && typeof v === 'object') {
          collectManifestAssetPaths(v, out);
        }
      }
    };

    const active = await this.storage.getActiveProject();
    const roots = active?.doc.runtime?.assetRoots ?? [];
    for (const relRoot of roots) {
      const cleanRoot = String(relRoot).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const absDir = path.resolve(absRoot, cleanRoot);
      for (const mf of ['manifest.json', 'v8_manifest.json', 'index.json']) {
        const p = path.join(absDir, mf);
        try {
          const parsed = JSON.parse(await fsp.readFile(p, 'utf8')) as unknown;
          const consumer = path.relative(absRoot, p).replace(/\\/g, '/');
          const declared: string[] = [];
          collectManifestAssetPaths(parsed, declared);
          for (const matched of declared) {
            add(manifestByBasename, path.basename(matched), consumer);
            const candidateRel = matched.startsWith('assets/') ? matched : `${cleanRoot}/${matched}`;
            if (!seenDeclared.has(candidateRel.toLowerCase())) {
              seenDeclared.add(candidateRel.toLowerCase());
              manifestDeclaredFiles.push({ relPath: candidateRel, manifestRel: consumer });
            }
          }
        } catch {
          // optional or non-json manifest
        }
      }
    }

    this.codeUsageCache = { root, at: Date.now(), byRelPath, byBasename, manifestByBasename, manifestDeclaredFiles };
    return { byRelPath, byBasename, manifestByBasename, manifestDeclaredFiles };
  }

  async listAssets(filter?: {
    kind?: AssetKind;
    tag?: string;
    groupId?: string;
    activeOnly?: boolean;
    health?: AssetHealthStatus;
  }): Promise<AssetEntryWithUsage[]> {
    const [manifest, externalAssets, usage, codeRefs] = await Promise.all([
      this.readNormalizedManifest(),
      this.scanExternalAssets(),
      this.computeUsageMap(),
      this.scanCodeAndManifestRefs(),
    ]);
    const seenBlobRefs = new Set(manifest.assets.map((a) => a.blobRef));
    const existingRelPaths = new Set<string>();
    const combined: AssetEntry[] = [...manifest.assets];
    for (const ext of externalAssets) {
      if (ext.externalPath) existingRelPaths.add(ext.externalPath.toLowerCase());
      if (!seenBlobRefs.has(ext.blobRef)) {
        seenBlobRefs.add(ext.blobRef);
        combined.push(ext);
      }
    }

    let items: AssetEntryWithUsage[] = combined.map((asset) => {
      const codeConsumers = new Set<string>();
      const manifestConsumers = new Set<string>();
      for (const c of usage.byAssetId.get(asset.id) ?? []) codeConsumers.add(c);
      for (const c of usage.byBlobRef.get(asset.blobRef) ?? []) codeConsumers.add(c);
      if (asset.externalPath) {
        const lowerRel = asset.externalPath.toLowerCase();
        const base = path.basename(lowerRel);
        for (const c of codeRefs.byRelPath.get(lowerRel) ?? []) codeConsumers.add(c);
        for (const c of codeRefs.byRelPath.get(lowerRel.replace(/^assets\//, '')) ?? []) codeConsumers.add(c);
        for (const c of codeRefs.byBasename.get(base) ?? []) codeConsumers.add(c);
        for (const c of codeRefs.manifestByBasename.get(base) ?? []) manifestConsumers.add(c);
      }

      const allConsumers = new Set<string>([...codeConsumers, ...manifestConsumers]);
      let healthStatus: AssetHealthStatus = 'orphan';
      if (codeConsumers.size > 0) {
        healthStatus = 'active';
      } else if (manifestConsumers.size > 0 || !asset.externalPath) {
        healthStatus = manifestConsumers.size > 0 ? 'staged' : 'orphan';
      }

      return {
        ...asset,
        usedBy: Array.from(allConsumers).sort(),
        healthStatus,
        manifestSource: manifestConsumers.size > 0 ? Array.from(manifestConsumers)[0] : undefined,
      };
    });

    // Detect `missing` entries declared in active manifests but absent on disk
    const root = this.storage.getActiveRootPath();
    if (root) {
      const absRoot = path.resolve(root);
      for (const decl of codeRefs.manifestDeclaredFiles) {
        if (existingRelPaths.has(decl.relPath.toLowerCase())) continue;
        const absFile = path.resolve(absRoot, decl.relPath);
        if (absFile.startsWith(absRoot + path.sep)) {
          const exists = await fsp.stat(absFile).then((s) => s.isFile()).catch(() => false);
          if (!exists) {
            const ext = path.extname(decl.relPath).slice(1).toLowerCase();
            const mimeType = guessMimeFromExt(ext);
            items.push({
              ...normalizeAssetEntry({
                id: `missing:${decl.relPath}`,
                name: path.basename(decl.relPath),
                kind: guessKindFromMime(mimeType, ext),
                mimeType,
                blobRef: computeExternalBlobRef(decl.relPath),
                externalPath: decl.relPath,
                source: 'import',
                tags: ['missing'],
              }),
              usedBy: [decl.manifestRel],
              healthStatus: 'missing',
              manifestSource: decl.manifestRel,
            });
          }
        }
      }
    }

    if (filter?.kind) items = items.filter((a) => a.kind === filter.kind);
    if (filter?.tag) items = items.filter((a) => a.tags.includes(filter.tag!));
    if (filter?.groupId) items = items.filter((a) => a.groupId === filter.groupId);
    if (filter?.activeOnly) items = items.filter((a) => a.isActiveVersion);
    if (filter?.health) items = items.filter((a) => a.healthStatus === filter.health);

    return items;
  }

  /**
   * Produces a high-level audit summary of the attached repository's assets (4-state counts,
   * unindexed historical/archive folders like `assets/models3d/px_*`, and reversible trash count).
   */
  async auditProjectAssets(): Promise<AssetAuditSummary> {
    const items = await this.listAssets();
    let active = 0;
    let staged = 0;
    let orphan = 0;
    let missing = 0;
    for (const a of items) {
      if (a.healthStatus === 'active') active++;
      else if (a.healthStatus === 'staged') staged++;
      else if (a.healthStatus === 'missing') missing++;
      else orphan++;
    }

    const unindexedFolders: AssetAuditSummary['unindexedFolders'] = [];
    const root = this.storage.getActiveRootPath();
    const activeProj = await this.storage.getActiveProject();
    const configuredRoots = new Set(
      (activeProj?.doc.runtime?.assetRoots ?? []).map((r) => r.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()),
    );
    if (root) {
      const m3dDir = path.join(root, 'assets', 'models3d');
      try {
        const subdirs = await fsp.readdir(m3dDir, { withFileTypes: true });
        let unindexedDirCount = 0;
        for (const d of subdirs) {
          if (!d.isDirectory()) continue;
          const rel = `assets/models3d/${d.name}`.toLowerCase();
          if (!configuredRoots.has(rel)) unindexedDirCount++;
        }
        if (unindexedDirCount > 0) {
          unindexedFolders.push({
            relPath: 'assets/models3d/*',
            fileCount: unindexedDirCount,
            totalBytes: 0,
            reason: `发现 ${unindexedDirCount} 个未纳入正式清单的历史烘焙/生成子目录（已自动隔离，不污染工作台与正式包）`,
          });
        }
      } catch {
        // optional models3d
      }
    }

    const trash = await this.listTrash();
    return {
      total: items.length,
      active,
      staged,
      orphan,
      missing,
      unindexedFolders,
      trashCount: trash.length,
    };
  }

  /**
   * Moves orphan external asset file(s) safely into `<root>/.orbis/trash/` (100% reversible, never `rm -rf`).
   */
  async trashExternalAssets(relPaths: string[]): Promise<{ trashed: AssetTrashRecord[]; skipped: string[] }> {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active project open');
    const absRoot = path.resolve(root);
    const trashRoot = path.join(absRoot, '.orbis', 'trash');
    const indexPath = path.join(trashRoot, 'index.json');
    await fsp.mkdir(trashRoot, { recursive: true });

    const existingIndex = await this.listTrash();
    const trashed: AssetTrashRecord[] = [];
    const skipped: string[] = [];
    const stamp = Date.now().toString(36);

    for (const raw of relPaths) {
      const rel = String(raw).replace(/\\/g, '/').replace(/^\/+/, '');
      if (!rel || rel.includes('..') || !rel.startsWith('assets/')) {
        skipped.push(raw);
        continue;
      }
      const absSrc = path.resolve(absRoot, rel);
      if (!absSrc.startsWith(absRoot + path.sep)) {
        skipped.push(raw);
        continue;
      }
      try {
        const st = await fsp.stat(absSrc);
        if (!st.isFile()) {
          skipped.push(raw);
          continue;
        }
        const id = `tr_${stamp}_${crypto.randomBytes(2).toString('hex')}`;
        const trashedRelPath = `.orbis/trash/${id}/${rel}`;
        const absDst = path.resolve(absRoot, trashedRelPath);
        await fsp.mkdir(path.dirname(absDst), { recursive: true });
        await fsp.rename(absSrc, absDst);
        const rec: AssetTrashRecord = {
          id,
          originalRelPath: rel,
          trashedRelPath,
          sizeBytes: st.size,
          trashedAt: new Date().toISOString(),
        };
        trashed.push(rec);
        existingIndex.unshift(rec);
      } catch {
        skipped.push(raw);
      }
    }

    await fsp.writeFile(indexPath, JSON.stringify(existingIndex, null, 2), 'utf8');
    this.invalidateExternalCache();
    return { trashed, skipped };
  }

  async listTrash(): Promise<AssetTrashRecord[]> {
    const root = this.storage.getActiveRootPath();
    if (!root) return [];
    const indexPath = path.join(path.resolve(root), '.orbis', 'trash', 'index.json');
    try {
      const parsed = JSON.parse(await fsp.readFile(indexPath, 'utf8')) as AssetTrashRecord[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async restoreTrashedAsset(id: string): Promise<{ restored: AssetTrashRecord }> {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active project open');
    const absRoot = path.resolve(root);
    const list = await this.listTrash();
    const rec = list.find((r) => r.id === id);
    if (!rec) throw new Error(`Trash entry not found: ${id}`);

    const absTrashed = path.resolve(absRoot, rec.trashedRelPath);
    const absTarget = path.resolve(absRoot, rec.originalRelPath);
    if (!absTarget.startsWith(absRoot + path.sep)) throw new Error('Invalid restore target path');
    await fsp.mkdir(path.dirname(absTarget), { recursive: true });
    await fsp.rename(absTrashed, absTarget);

    const remaining = list.filter((r) => r.id !== id);
    await fsp.writeFile(path.join(absRoot, '.orbis', 'trash', 'index.json'), JSON.stringify(remaining, null, 2), 'utf8');
    this.invalidateExternalCache();
    return { restored: rec };
  }

  async getAsset(id: string): Promise<AssetEntryWithUsage | null> {
    const all = await this.listAssets();
    return all.find((a) => a.id === id) ?? null;
  }

  async listAssetVersions(
    id: string,
  ): Promise<{ groupId: string; variantKey: string; versions: AssetEntryWithUsage[] }> {
    const all = await this.listAssets();
    const target = all.find((a) => a.id === id);
    if (!target) throw new Error(`Asset not found: ${id}`);
    const versions = all
      .filter((a) => a.groupId === target.groupId && a.variantKey === target.variantKey)
      .sort((a, b) => b.version - a.version);
    return {
      groupId: target.groupId,
      variantKey: target.variantKey,
      versions,
    };
  }

  async importAsset(input: ImportAssetInput): Promise<AssetEntryWithUsage> {
    let bytes: Uint8Array;
    let ext = input.ext;
    let mimeType = input.mimeType;

    if (input.dataBytes) {
      bytes = input.dataBytes;
    } else if (input.dataBase64) {
      bytes = new Uint8Array(Buffer.from(input.dataBase64, 'base64'));
    } else if (input.filePath) {
      const buf = await fsp.readFile(input.filePath);
      bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      if (!ext) ext = path.extname(input.filePath).slice(1);
      if (!mimeType && ext) mimeType = guessMimeFromExt(ext);
    } else {
      throw new Error('Either dataBase64, dataBytes, or filePath is required');
    }

    const resolvedMime = mimeType || guessMimeFromExt(ext || 'bin');
    const blob = await this.storage.putBlob(bytes, resolvedMime, ext);
    const kind = input.kind ?? guessKindFromMime(blob.mimeType, blob.ext);

    const manifest = await this.readNormalizedManifest();
    const variantKey = input.variantKey?.trim() || 'default';
    const baseName = input.name.trim() || `asset_${blob.sha256.slice(0, 8)}`;
    const groupId = input.groupId?.trim() || `grp_${crypto.randomBytes(4).toString('hex')}`;

    const siblings = manifest.assets.filter((a) => a.groupId === groupId && a.variantKey === variantKey);
    const nextVersion = siblings.reduce((max, a) => Math.max(max, a.version), 0) + 1;
    const now = new Date().toISOString();
    const id = `asset_${blob.sha256.slice(0, 10)}_v${nextVersion}_${crypto.randomBytes(2).toString('hex')}`;

    const entry = normalizeAssetEntry({
      id,
      name: baseName,
      kind,
      mimeType: blob.mimeType,
      blobRef: blob.ref,
      sizeBytes: blob.sizeBytes,
      width: input.width ?? 0,
      height: input.height ?? 0,
      source: input.source ?? 'import',
      provider: input.provider ?? '',
      model: input.model ?? '',
      prompt: input.prompt ?? '',
      tags: input.tags ?? [],
      groupId,
      variantKey,
      version: nextVersion,
      isActiveVersion: true,
      derivedFrom: input.derivedFrom ?? '',
      refBlobRefs: input.refBlobRefs ?? [],
      locked: false,
      createdAt: now,
      updatedAt: now,
    });

    const updatedAssets = manifest.assets.map((a) =>
      a.groupId === groupId && a.variantKey === variantKey
        ? { ...a, isActiveVersion: false, updatedAt: now }
        : a,
    );
    updatedAssets.unshift(entry);
    await this.writeManifest(updatedAssets);

    return (await this.getAsset(entry.id)) ?? { ...entry, usedBy: [] };
  }

  async updateAsset(id: string, patch: UpdateAssetPatch): Promise<AssetEntryWithUsage> {
    const manifest = await this.readNormalizedManifest();
    const idx = manifest.assets.findIndex((a) => a.id === id);
    if (idx < 0) throw new Error(`Asset not found: ${id}`);

    const current = manifest.assets[idx];
    const now = new Date().toISOString();
    const next = normalizeAssetEntry({
      ...current,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.variantKey !== undefined ? { variantKey: patch.variantKey } : {}),
      updatedAt: now,
    });
    manifest.assets[idx] = next;
    await this.writeManifest(manifest.assets);
    return (await this.getAsset(id)) ?? { ...next, usedBy: [] };
  }

  /**
   * Switches active version inside a `groupId + variantKey` stack and updates any unlocked
   * scene entity referencing the previous active blobRef so shared consumers switch cleanly.
   */
  async activateVersion(id: string): Promise<{ asset: AssetEntryWithUsage; updatedEntityIds: string[] }> {
    const manifest = await this.readNormalizedManifest();
    const target = manifest.assets.find((a) => a.id === id);
    if (!target) throw new Error(`Asset not found: ${id}`);

    const prevActive = manifest.assets.find(
      (a) => a.groupId === target.groupId && a.variantKey === target.variantKey && a.isActiveVersion && a.id !== id,
    );
    const now = new Date().toISOString();
    const nextAssets = manifest.assets.map((a) => {
      if (a.groupId === target.groupId && a.variantKey === target.variantKey) {
        return { ...a, isActiveVersion: a.id === id, updatedAt: now };
      }
      return a;
    });
    await this.writeManifest(nextAssets);

    const updatedEntityIds: string[] = [];
    if (prevActive && prevActive.blobRef !== target.blobRef) {
      const active = await this.storage.getActiveProject();
      const scenePath = active?.doc.entryScene || 'world/scene.json';
      const sceneRaw = await this.storage.readText(scenePath);
      if (sceneRaw) {
        const scene = JSON.parse(sceneRaw) as SceneDoc;
        let changed = false;
        for (const ent of scene.entities ?? []) {
          if (ent.textureBlob === prevActive.blobRef && !ent.locked) {
            ent.textureBlob = target.blobRef;
            updatedEntityIds.push(ent.id);
            changed = true;
          }
        }
        if (changed) {
          await this.storage.writeText(scenePath, JSON.stringify(scene, null, 2));
        }
      }
    }

    const updated = (await this.getAsset(id)) ?? { ...target, isActiveVersion: true, usedBy: [] };
    return { asset: updated, updatedEntityIds };
  }

  /**
   * Forks an existing asset into an independent `groupId` (`version: 1`, `derivedFrom: original.blobRef`)
   * so edits or regenerations never affect other entities sharing the original asset.
   */
  async forkAsset(id: string, opts: { newName?: string } = {}): Promise<AssetEntryWithUsage> {
    const manifest = await this.readNormalizedManifest();
    const src = manifest.assets.find((a) => a.id === id);
    if (!src) throw new Error(`Asset not found: ${id}`);

    const now = new Date().toISOString();
    const newGroupId = `grp_${crypto.randomBytes(4).toString('hex')}`;
    const newId = `asset_${src.blobRef.slice('blob:sha256:'.length, 'blob:sha256:'.length + 10)}_fork_${crypto.randomBytes(2).toString('hex')}`;
    const forked = normalizeAssetEntry({
      ...src,
      id: newId,
      name: opts.newName?.trim() || `${src.name} (Copy)`,
      groupId: newGroupId,
      variantKey: 'default',
      version: 1,
      isActiveVersion: true,
      derivedFrom: src.blobRef,
      locked: false,
      createdAt: now,
      updatedAt: now,
    });

    await this.writeManifest([forked, ...manifest.assets]);
    return (await this.getAsset(forked.id)) ?? { ...forked, usedBy: [] };
  }

  /**
   * Reference-guarded asset deletion: refuses deletion if locked or still referenced by any entity/file.
   */
  async deleteAsset(id: string, opts: { force?: boolean } = {}): Promise<{ deletedId: string }> {
    const target = await this.getAsset(id);
    if (!target) throw new Error(`Asset not found: ${id}`);
    if (target.locked) {
      throw new Error(`Asset "${target.name}" (${id}) is locked. Unlock it before deleting.`);
    }
    if (!opts.force && target.usedBy.length > 0) {
      throw new Error(
        `Cannot delete asset "${target.name}" (${id}): still referenced by ${target.usedBy.join(', ')}. Detach or fork first.`,
      );
    }

    const manifest = await this.readNormalizedManifest();
    const remaining = manifest.assets.filter((a) => a.id !== id);
    // If deleted item was the active version in its stack, promote latest remaining sibling
    if (target.isActiveVersion) {
      const sibling = remaining
        .filter((a) => a.groupId === target.groupId && a.variantKey === target.variantKey)
        .sort((a, b) => b.version - a.version)[0];
      if (sibling) sibling.isActiveVersion = true;
    }

    await this.writeManifest(remaining);
    return { deletedId: id };
  }

  /**
   * Scans the project's drop-in folder (default `imports/`) and idempotently ingests
   * any new or updated files directly into CAS + `assets/manifest.json` — zero browser
   * upload dialog required! Files sharing a stem (`foo_v1.png`, `foo_v2.png`) automatically
   * stack under the same `groupId` version stack.
   */
  async syncDropInFolder(folderRel = 'imports'): Promise<{
    folder: string;
    scanned: number;
    imported: AssetEntryWithUsage[];
    skipped: number;
  }> {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active project open');

    const safeRel = folderRel.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || 'imports';
    const absDir = path.resolve(root, safeRel);
    await fsp.mkdir(absDir, { recursive: true });

    const SUPPORTED_EXTS = new Set([
      'glb', 'gltf', 'png', 'jpg', 'jpeg', 'webp', 'wav', 'mp3', 'ogg', 'mp4', 'json',
    ]);

    const discovered: Array<{ abs: string; rel: string; ext: string }> = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const abs = path.join(dir, ent.name);
        const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
        if (ent.isDirectory()) {
          await walk(abs, rel);
        } else if (ent.isFile()) {
          const ext = path.extname(ent.name).slice(1).toLowerCase();
          if (SUPPORTED_EXTS.has(ext)) {
            discovered.push({ abs, rel, ext });
          }
        }
      }
    };
    await walk(absDir, '');
    discovered.sort((a, b) => a.rel.localeCompare(b.rel));

    const manifest = await this.readNormalizedManifest();
    const existingKeys = new Set(manifest.assets.map((a) => `${a.groupId}::${a.blobRef}`));

    const imported: AssetEntryWithUsage[] = [];
    let skipped = 0;

    for (const item of discovered) {
      const buf = await fsp.readFile(item.abs);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      const blobRef = `blob:sha256:${sha}`;

      // Derive stable groupId from relative path (strip `_v2` / `-v3` version suffix so versions stack!)
      const noExt = item.rel.replace(/\.[^.]+$/, '');
      const baseStem = noExt.replace(/([_-]v\d+)$/i, '');
      const rawBaseName = path.basename(baseStem) || path.basename(noExt);
      const parentDir = path.dirname(baseStem);
      const GENERIC_STEMS = new Set(['model', 'body', 'mesh', 'scene', 'index']);
      const effectiveStem =
        GENERIC_STEMS.has(rawBaseName.toLowerCase()) && parentDir && parentDir !== '.'
          ? parentDir
          : baseStem;
      const groupId = `drop_${effectiveStem.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || sha.slice(0, 8)}`;

      if (existingKeys.has(`${groupId}::${blobRef}`)) {
        skipped += 1;
        continue;
      }

      const displayName = path.basename(effectiveStem) || rawBaseName;
      const created = await this.importAsset({
        name: displayName,
        ext: item.ext,
        mimeType: guessMimeFromExt(item.ext),
        dataBytes: bytes,
        groupId,
        source: 'import',
        tags: ['drop-in'],
      });
      existingKeys.add(`${groupId}::${blobRef}`);
      imported.push(created);
    }

    return {
      folder: safeRel,
      scanned: discovered.length,
      imported,
      skipped,
    };
  }

  /**
   * Garbage-collects unreferenced CAS blobs under `assets/blobs/`.
   * Always protects blobs referenced by active manifest, current scene/forge/cast files,
   * AND any `extraReachableRefs` (such as Git commit history refs from VersionService).
   */
  async gcOrphanBlobs(opts: {
    dryRun?: boolean;
    extraReachableRefs?: Iterable<string>;
  } = {}): Promise<AssetGcResult> {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active project open');

    const dryRun = opts.dryRun ?? true;
    const protectedShas = new Set<string>();
    const addRef = (ref: string) => {
      const m = /^blob:sha256:([a-f0-9]{64})$/i.exec(ref);
      if (m) protectedShas.add(m[1].toLowerCase());
    };

    const [manifest, usage] = await Promise.all([this.readNormalizedManifest(), this.computeUsageMap()]);
    for (const a of manifest.assets) {
      addRef(a.blobRef);
      if (a.derivedFrom) addRef(a.derivedFrom);
      for (const r of a.refBlobRefs) addRef(r);
    }
    for (const ref of usage.byBlobRef.keys()) addRef(ref);
    if (opts.extraReachableRefs) {
      for (const ref of opts.extraReachableRefs) addRef(ref);
    }

    const blobsDir = path.join(root, 'assets', 'blobs');
    let entries: string[] = [];
    try {
      entries = await fsp.readdir(blobsDir);
    } catch {
      return { dryRun, scannedBlobs: 0, protectedBlobs: protectedShas.size, orphanBlobs: [], freedBytes: 0 };
    }

    const orphanBlobs: string[] = [];
    let freedBytes = 0;

    for (const fileName of entries) {
      const sha = fileName.split('.')[0]?.toLowerCase() ?? '';
      if (!/^[a-f0-9]{64}$/.test(sha)) continue;
      if (protectedShas.has(sha)) continue;

      const abs = path.join(blobsDir, fileName);
      try {
        const st = await fsp.stat(abs);
        orphanBlobs.push(`blob:sha256:${sha}`);
        freedBytes += st.size;
        if (!dryRun) {
          await fsp.unlink(abs);
        }
      } catch {
        // skip
      }
    }

    return {
      dryRun,
      scannedBlobs: entries.length,
      protectedBlobs: protectedShas.size,
      orphanBlobs,
      freedBytes,
    };
  }
}
