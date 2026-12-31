import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeHubItem,
  type BlobRef,
  type HubItem,
  type HubItemKind,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import type { AssetService } from '../assets/assetService.js';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

interface HubRegistryDoc {
  version: 1;
  updatedAt: string;
  items: HubItem[];
}

export interface SaveToHubInput {
  kind: HubItemKind;
  /** Asset ID (for 'asset'), entity ID (for 'entity-template'), or relative file path (for 'editor-pipeline' | 'script' | 'process') */
  sourceIdOrPath: string;
  name?: string;
  description?: string;
  tags?: string[];
}

/**
 * Local-First Personal Asset & Workflow Hub (`~/.orbisloom/library/`).
 * Enables creators & AI Agents to save, search, inspect, and install reusable assets,
 * entity templates, scripts, gameplay processes, and custom editor pipelines across projects.
 */
export class PersonalHubService {
  private readonly storage: NodeFsStorage;
  private readonly assets: AssetService;
  readonly libraryRoot: string;
  private readonly registryPath: string;
  private readonly blobsDir: string;

  constructor(storage: NodeFsStorage, assets: AssetService) {
    this.storage = storage;
    this.assets = assets;
    this.libraryRoot = path.join(storage.homeDir, 'library');
    this.registryPath = path.join(this.libraryRoot, 'registry.json');
    this.blobsDir = path.join(this.libraryRoot, 'blobs');
  }

  private async ensureDirs(): Promise<void> {
    await fsp.mkdir(this.blobsDir, { recursive: true });
  }

  private async readRegistry(): Promise<HubRegistryDoc> {
    await this.ensureDirs();
    try {
      const raw = await fsp.readFile(this.registryPath, 'utf8');
      const parsed = JSON.parse(raw) as { items?: unknown[]; updatedAt?: string };
      const items = (Array.isArray(parsed.items) ? parsed.items : []).map((it) =>
        normalizeHubItem(it as Partial<HubItem> & Record<string, unknown>),
      );
      return {
        version: 1,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        items,
      };
    } catch {
      return { version: 1, updatedAt: new Date().toISOString(), items: [] };
    }
  }

  private async writeRegistry(items: HubItem[]): Promise<void> {
    await this.ensureDirs();
    const doc: HubRegistryDoc = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: items.map((it) => normalizeHubItem(it as Partial<HubItem> & Record<string, unknown>)),
    };
    const tmp = `${this.registryPath}.tmp-${process.pid}-${Date.now()}`;
    await fsp.writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
    await fsp.rename(tmp, this.registryPath);
  }

  private async putHubBlob(data: Uint8Array, ext = 'bin'): Promise<{ ref: BlobRef; sha256: string; sizeBytes: number }> {
    await this.ensureDirs();
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'bin';
    const abs = path.join(this.blobsDir, `${sha256}.${cleanExt}`);
    if (!fs.existsSync(abs)) {
      await fsp.writeFile(abs, data);
    }
    return { ref: `blob:sha256:${sha256}`, sha256, sizeBytes: data.byteLength };
  }

  async getHubBlob(ref: BlobRef): Promise<{ data: Uint8Array; ext: string } | null> {
    await this.ensureDirs();
    const sha = ref.replace(/^blob:sha256:/, '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha)) return null;
    try {
      const files = await fsp.readdir(this.blobsDir);
      const match = files.find((f) => f.toLowerCase().startsWith(`${sha}.`));
      if (!match) return null;
      const buf = await fsp.readFile(path.join(this.blobsDir, match));
      return {
        data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
        ext: path.extname(match).slice(1),
      };
    } catch {
      return null;
    }
  }

  async search(opts: { query?: string; kind?: HubItemKind; tag?: string } = {}): Promise<HubItem[]> {
    const reg = await this.readRegistry();
    let items = reg.items;
    if (opts.kind) items = items.filter((it) => it.kind === opts.kind);
    if (opts.tag) items = items.filter((it) => it.tags.includes(opts.tag!));
    if (opts.query?.trim()) {
      const q = opts.query.trim().toLowerCase();
      items = items.filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q) ||
          it.tags.some((t) => t.toLowerCase().includes(q)) ||
          it.kind.toLowerCase().includes(q),
      );
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async inspect(id: string): Promise<HubItem | null> {
    const reg = await this.readRegistry();
    return reg.items.find((it) => it.id === id) ?? null;
  }

  async saveFromProject(input: SaveToHubInput): Promise<HubItem> {
    const active = await this.storage.getActiveProject();
    if (!active) throw new Error('No active project open');

    const now = new Date().toISOString();
    const id = `hub_${input.kind.replace(/[^a-z]/g, '')}_${crypto.randomBytes(4).toString('hex')}`;
    let item: HubItem;

    if (input.kind === 'asset') {
      const asset = await this.assets.getAsset(input.sourceIdOrPath);
      if (!asset) throw new Error(`Project asset not found: ${input.sourceIdOrPath}`);
      const blob = await this.storage.getBlob(asset.blobRef);
      if (!blob) throw new Error(`Local CAS blob missing for asset: ${asset.id}`);
      const ext = asset.mimeType.split('/')[1]?.split('+')[0] || 'bin';
      const hubBlob = await this.putHubBlob(blob.data, ext);
      item = normalizeHubItem({
        id,
        name: input.name?.trim() || asset.name,
        description: input.description ?? asset.prompt,
        kind: 'asset',
        assetKind: asset.kind,
        tags: input.tags ?? asset.tags,
        sourceProjectId: active.summary.id,
        sourceProjectName: active.summary.name,
        blobRef: hubBlob.ref,
        mimeType: asset.mimeType,
        sizeBytes: hubBlob.sizeBytes,
        payloadText: JSON.stringify({
          width: asset.width,
          height: asset.height,
          model: asset.model,
          provider: asset.provider,
          prompt: asset.prompt,
        }),
        targetRelPath: '',
        createdAt: now,
        updatedAt: now,
      });
    } else if (input.kind === 'entity-template') {
      const sceneRaw = await this.storage.readText(active.doc.entryScene || 'world/scene.json');
      if (!sceneRaw) throw new Error('Scene document not found');
      const scene = JSON.parse(sceneRaw) as SceneDoc;
      const ent = scene.entities.find((e) => e.id === input.sourceIdOrPath);
      if (!ent) throw new Error(`Entity not found in scene: ${input.sourceIdOrPath}`);

      let hubBlobRef: BlobRef | '' = '';
      let mimeType = 'application/json';
      let sizeBytes = 0;
      if (ent.textureBlob) {
        const blob = await this.storage.getBlob(ent.textureBlob);
        if (blob) {
          const saved = await this.putHubBlob(blob.data, blob.mimeType.split('/')[1] || 'png');
          hubBlobRef = saved.ref;
          mimeType = blob.mimeType;
          sizeBytes = saved.sizeBytes;
        }
      }
      const payloadText = JSON.stringify(ent, null, 2);
      item = normalizeHubItem({
        id,
        name: input.name?.trim() || ent.name,
        description: input.description ?? `Reusable entity template (${ent.primitive ?? ent.kind})`,
        kind: 'entity-template',
        tags: input.tags ?? (ent.scriptTag ? [ent.scriptTag] : []),
        sourceProjectId: active.summary.id,
        sourceProjectName: active.summary.name,
        blobRef: hubBlobRef,
        mimeType,
        sizeBytes: sizeBytes || Buffer.byteLength(payloadText, 'utf8'),
        payloadText,
        targetRelPath: '',
        createdAt: now,
        updatedAt: now,
      });
    } else {
      // editor-pipeline | script | process
      const text = await this.storage.readText(input.sourceIdOrPath);
      if (text === null) throw new Error(`Project file not found: ${input.sourceIdOrPath}`);
      item = normalizeHubItem({
        id,
        name: input.name?.trim() || path.basename(input.sourceIdOrPath),
        description: input.description ?? `Saved from ${input.sourceIdOrPath}`,
        kind: input.kind,
        tags: input.tags ?? [],
        sourceProjectId: active.summary.id,
        sourceProjectName: active.summary.name,
        blobRef: '',
        mimeType: input.sourceIdOrPath.endsWith('.json') ? 'application/json' : 'text/plain',
        sizeBytes: Buffer.byteLength(text, 'utf8'),
        payloadText: text,
        targetRelPath: input.sourceIdOrPath,
        createdAt: now,
        updatedAt: now,
      });
    }

    const reg = await this.readRegistry();
    await this.writeRegistry([item, ...reg.items.filter((x) => x.id !== item.id)]);
    return item;
  }

  async installToProject(
    itemId: string,
    opts: { targetName?: string } = {},
  ): Promise<{ installedKind: HubItemKind; installedIdOrPath: string; item: HubItem }> {
    const item = await this.inspect(itemId);
    if (!item) throw new Error(`Hub item not found: ${itemId}`);

    if (item.kind === 'asset') {
      if (!item.blobRef) throw new Error(`Hub asset "${item.id}" has no binary blob`);
      const blob = await this.getHubBlob(item.blobRef);
      if (!blob) throw new Error(`Hub blob missing: ${item.blobRef}`);
      let extraMeta: { width?: number; height?: number; prompt?: string; model?: string; provider?: string } = {};
      try {
        extraMeta = item.payloadText ? JSON.parse(item.payloadText) : {};
      } catch {
        // ignore
      }
      const created = await this.assets.importAsset({
        name: opts.targetName?.trim() || item.name,
        kind: item.assetKind ?? 'image',
        mimeType: item.mimeType,
        ext: blob.ext,
        dataBytes: blob.data,
        source: 'hub',
        provider: extraMeta.provider,
        model: extraMeta.model,
        prompt: extraMeta.prompt ?? item.description,
        width: extraMeta.width,
        height: extraMeta.height,
        tags: item.tags,
      });
      return { installedKind: 'asset', installedIdOrPath: created.id, item };
    }

    if (item.kind === 'entity-template') {
      const active = await this.storage.getActiveProject();
      if (!active) throw new Error('No active project open');
      const scenePath = active.doc.entryScene || 'world/scene.json';
      const raw = await this.storage.readText(scenePath);
      if (!raw) throw new Error('Scene document not found');
      const scene = JSON.parse(raw) as SceneDoc;
      const tpl = JSON.parse(item.payloadText) as SceneDoc['entities'][number];

      if (item.blobRef) {
        const blob = await this.getHubBlob(item.blobRef);
        if (blob) {
          const put = await this.storage.putBlob(blob.data, item.mimeType, blob.ext);
          tpl.textureBlob = put.ref;
        }
      }

      const newEntityId = `${tpl.id.replace(/_[a-z0-9]{4}$/, '')}_${crypto.randomBytes(2).toString('hex')}`;
      const spawned = {
        ...tpl,
        id: newEntityId,
        name: opts.targetName?.trim() || tpl.name,
        prototypeId: tpl.prototypeId || item.id,
        locked: false,
      };
      scene.entities.push(spawned);
      await this.storage.writeText(scenePath, JSON.stringify(scene, null, 2));
      return { installedKind: 'entity-template', installedIdOrPath: newEntityId, item };
    }

    // editor-pipeline | script | process
    const fallbackDir =
      item.kind === 'editor-pipeline'
        ? 'editors'
        : item.kind === 'process'
          ? 'logic/processes'
          : 'scripts';
    const relPath =
      item.targetRelPath ||
      `${fallbackDir}/${(opts.targetName || item.name).replace(/[^a-zA-Z0-9._-]+/g, '_')}`;
    await this.storage.writeText(relPath, item.payloadText);
    return { installedKind: item.kind, installedIdOrPath: relPath, item };
  }

  async deleteItem(itemId: string): Promise<{ deletedId: string }> {
    const reg = await this.readRegistry();
    const exists = reg.items.some((x) => x.id === itemId);
    if (!exists) throw new Error(`Hub item not found: ${itemId}`);
    await this.writeRegistry(reg.items.filter((x) => x.id !== itemId));
    return { deletedId: itemId };
  }
}
