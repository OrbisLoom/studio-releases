import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeAssetEntry,
  type AssetEntry,
  type BlobRef,
  type DerivedContextDiagnostic,
  type DerivedContextEdge,
  type DerivedContextNode,
  type DerivedWorldContext,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import { parseProcessMarkdown } from '../process/processService.js';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';
import { AssetService } from '../assets/assetService.js';

interface ScannedScript {
  filePath: string;
  pluginIds: string[];
  systems: Array<{ name: string; phase: string }>;
  components: string[];
  commands: string[];
  tagsRead: string[];
}

function scanScriptSource(filePath: string, src: string): ScannedScript {
  const pluginIds = Array.from(src.matchAll(/definePlugin\(\s*\{[\s\S]*?id\s*:\s*['"`]([^'"`]+)['"`]/g)).map(
    (m) => m[1],
  );

  const systems: Array<{ name: string; phase: string }> = [];
  for (const m of src.matchAll(
    /defineSystem\(\s*\{[\s\S]*?name\s*:\s*['"`]([^'"`]+)['"`][\s\S]*?phase\s*:\s*['"`]([^'"`]+)['"`]/g,
  )) {
    systems.push({ name: m[1], phase: m[2] });
  }
  // Fallback when phase appears before name
  if (systems.length === 0) {
    for (const m of src.matchAll(
      /defineSystem\(\s*\{[\s\S]*?phase\s*:\s*['"`]([^'"`]+)['"`][\s\S]*?name\s*:\s*['"`]([^'"`]+)['"`]/g,
    )) {
      systems.push({ name: m[2], phase: m[1] });
    }
  }

  const components = Array.from(src.matchAll(/defineComponent\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]);
  const commands = Array.from(src.matchAll(/\.define\(\s*\{[\s\S]*?op\s*:\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]);
  const tagsRead = Array.from(
    new Set(Array.from(src.matchAll(/getEntitiesByTag\(\s*['"`]([^'"`]+)['"`]\s*\)/g)).map((m) => m[1])),
  );

  return { filePath, pluginIds, systems, components, commands, tagsRead };
}

function fmtVec(v: [number, number, number]): string {
  return `(${v.map((n) => Math.round(n * 10) / 10).join(',')})`;
}

/**
 * Zero-maintenance project context indexer.
 * Derives the full Asset <-> Entity <-> Logic relationship graph directly from real files
 * in <5ms and renders an AI-first single-glance `.orbis/WORLD_CONTEXT.md`.
 */
export class ContextIndexer {
  private readonly storage: NodeFsStorage;
  private latest: DerivedWorldContext | null = null;

  constructor(storage: NodeFsStorage) {
    this.storage = storage;
  }

  getCached(): DerivedWorldContext | null {
    return this.latest;
  }

  async rebuild(writeMarkdownToDisk = true): Promise<DerivedWorldContext> {
    const active = await this.storage.getActiveProject();
    if (!active) {
      throw new Error('No active project open');
    }

    const { summary, doc } = active;
    const snapshotRoot = summary.rootPath;
    const nodes: DerivedContextNode[] = [];
    const edges: DerivedContextEdge[] = [];
    const diagnostics: DerivedContextDiagnostic[] = [];

    const sceneRaw = await this.storage.readText(doc.entryScene || 'world/scene.json');
    const scene: SceneDoc | null = sceneRaw ? (JSON.parse(sceneRaw) as SceneDoc) : null;
    const rawManifest = await this.storage.readAssetManifest();
    const manifest = {
      ...rawManifest,
      assets: (rawManifest.assets ?? []).map((a) =>
        normalizeAssetEntry(a as unknown as Partial<AssetEntry> & Record<string, unknown>),
      ),
    };
    const externalAssetSvc = new AssetService(this.storage);
    const externalAssets = await externalAssetSvc.scanExternalAssets(450).catch(() => []);
    const externalByBlobRef = new Map<string, AssetEntry>(externalAssets.map((a) => [a.blobRef, a]));

    const isCompanion = doc.workspaceMode === 'companion-repo' || summary.workspaceMode === 'companion-repo';
    const processDir = this.storage.getProcessDir();
    const processPrefix = `${processDir}/`;

    // Directory-pruned scans keep large multi-thousand-file Vite projects (<10ms).
    // In `companion-repo` mode, `scripts/` holds CLI/build utilities rather than Studio ECS slot plugins,
    // so skip scanning `scripts/` as fake `Plugin anonymous` entries.
    const [forgeFiles, castFiles, scriptFiles, processFiles, editorFiles] = await Promise.all([
      this.storage.listFiles('forge/').then((list) => list.filter((f) => f.path.endsWith('.json'))),
      this.storage.listFiles('cast/').then((list) => list.filter((f) => f.path.endsWith('.json'))),
      isCompanion
        ? Promise.resolve([])
        : this.storage.listFiles('scripts/').then((list) => list.filter((f) => /\.(ts|tsx|js)$/.test(f.path))),
      this.storage.listFiles(processPrefix).then((list) => list.filter((f) => f.path.endsWith('.md'))),
      this.storage.listFiles('editors/').then((list) => list.filter((f) => f.path.endsWith('.editor.json'))),
    ]);

    // 1. Index CAS Assets (Lovart / Imported / Generated)
    const assetByBlobRef = new Map<string, AssetEntry>();
    const usedAssetNodeIds = new Set<string>();
    for (const asset of manifest.assets) {
      const nodeId = `asset:${asset.id}`;
      assetByBlobRef.set(asset.blobRef, asset);
      nodes.push({
        id: nodeId,
        label: asset.name,
        kind: 'asset',
        filePath: 'assets/manifest.json',
        locked: asset.locked,
        meta: {
          assetKind: asset.kind,
          source: asset.source,
          model: asset.model,
          prompt: asset.prompt,
          blobRef: asset.blobRef,
          groupId: asset.groupId,
          version: asset.version,
          isActiveVersion: asset.isActiveVersion,
        },
      });
    }

    // Asset -> Asset lineage (DERIVED_FROM via refBlobRefs / derivedFrom)
    for (const asset of manifest.assets) {
      const lineageRefs = new Set<string>(asset.refBlobRefs ?? []);
      if (asset.derivedFrom) lineageRefs.add(asset.derivedFrom);
      for (const ref of lineageRefs) {
        const parent = assetByBlobRef.get(ref);
        if (parent && parent.id !== asset.id) {
          edges.push({
            from: `asset:${asset.id}`,
            to: `asset:${parent.id}`,
            relation: 'DERIVED_FROM',
            label: 'ref',
          });
        }
      }
    }

    // 2. Index Forge Blueprints & Cast Actors
    const forgeNodes: Array<{ id: string; name: string; filePath: string; sockets: string[] }> = [];
    for (const f of forgeFiles) {
      try {
        const raw = await this.storage.readText(f.path);
        if (!raw) continue;
        const bp = JSON.parse(raw) as { id?: string; name?: string; sockets?: Record<string, unknown>; parts?: unknown[] };
        const id = bp.id || path.basename(f.path, '.json');
        const sockets = bp.sockets ? Object.keys(bp.sockets) : [];
        forgeNodes.push({ id, name: bp.name || id, filePath: f.path, sockets });
        nodes.push({
          id: `forge:${id}`,
          label: bp.name || id,
          kind: 'forge',
          filePath: f.path,
          meta: { sockets, partCount: bp.parts?.length ?? 0 },
        });
      } catch {
        // ignore malformed json
      }
    }

    const castNodes: Array<{ id: string; name: string; filePath: string; voice?: unknown }> = [];
    for (const f of castFiles) {
      try {
        const raw = await this.storage.readText(f.path);
        if (!raw) continue;
        const actor = JSON.parse(raw) as { id?: string; name?: string; sections?: Record<string, unknown> };
        const id = actor.id || path.basename(f.path, '.json');
        castNodes.push({ id, name: actor.name || id, filePath: f.path, voice: actor.sections?.voice });
        nodes.push({
          id: `cast:${id}`,
          label: actor.name || id,
          kind: 'cast',
          filePath: f.path,
          meta: { sections: Object.keys(actor.sections ?? {}), voice: actor.sections?.voice },
        });
      } catch {
        // ignore
      }
    }

    // 3. Scan Scripts (zero-maintenance logic extraction)
    const scannedScripts: ScannedScript[] = [];
    const tagToSystems = new Map<string, string[]>();

    for (const sf of scriptFiles) {
      const src = (await this.storage.readText(sf.path)) ?? '';
      const scanned = scanScriptSource(sf.path, src);
      scannedScripts.push(scanned);

      const pluginId = scanned.pluginIds[0] || path.basename(sf.path);
      const pluginNodeId = `plugin:${pluginId}`;
      nodes.push({
        id: pluginNodeId,
        label: pluginId,
        kind: 'plugin',
        filePath: sf.path,
        meta: { tagsRead: scanned.tagsRead },
      });

      for (const sys of scanned.systems) {
        const sysNodeId = `system:${sys.name}`;
        nodes.push({
          id: sysNodeId,
          label: sys.name,
          kind: 'system',
          filePath: sf.path,
          meta: { phase: sys.phase, tagsRead: scanned.tagsRead },
        });
        edges.push({ from: pluginNodeId, to: sysNodeId, relation: 'DEFINES' });

        for (const tag of scanned.tagsRead) {
          const list = tagToSystems.get(tag) ?? [];
          list.push(sys.name);
          tagToSystems.set(tag, list);
        }
      }

      for (const comp of scanned.components) {
        const compNodeId = `component:${comp}`;
        nodes.push({ id: compNodeId, label: comp, kind: 'component', filePath: sf.path });
        edges.push({ from: pluginNodeId, to: compNodeId, relation: 'DEFINES' });
      }

      for (const op of scanned.commands) {
        const cmdNodeId = `command:${op}`;
        nodes.push({ id: cmdNodeId, label: op, kind: 'command', filePath: sf.path });
        edges.push({ from: pluginNodeId, to: cmdNodeId, relation: 'DEFINES' });
      }
    }

    // 4. Index World Scene Entities & Connect to Assets + Systems
    const entities = scene?.entities ?? [];
    for (const ent of entities) {
      const entNodeId = `entity:${ent.id}`;
      const isLocked = Boolean(ent.locked) || doc.lockedPaths.includes(`entities.${ent.id}`);
      nodes.push({
        id: entNodeId,
        label: ent.name,
        kind: 'entity',
        filePath: doc.entryScene || 'world/scene.json',
        locked: isLocked,
        meta: {
          primitive: ent.primitive ?? ent.kind,
          position: ent.position,
          scale: ent.scale,
          color: ent.color,
          scriptTag: ent.scriptTag,
          textureBlob: ent.textureBlob,
        },
      });

      if (ent.textureBlob) {
        const matchedAsset = assetByBlobRef.get(ent.textureBlob);
        const matchedExt = externalByBlobRef.get(ent.textureBlob);
        const blobExists = Boolean(matchedExt) || (await this.storage.hasBlob(ent.textureBlob as BlobRef));
        if (!blobExists) {
          diagnostics.push({
            severity: 'error',
            code: 'missing_blob',
            nodeId: entNodeId,
            message: `Entity "${ent.id}" references missing blob ${ent.textureBlob}`,
          });
        }
        if (matchedAsset) {
          const assetNodeId = `asset:${matchedAsset.id}`;
          usedAssetNodeIds.add(assetNodeId);
          edges.push({
            from: entNodeId,
            to: assetNodeId,
            relation: 'USES_TEXTURE',
            label: 'tex',
          });
        }
      }

      if (ent.normalBlob) {
        const matchedNormal = assetByBlobRef.get(ent.normalBlob);
        if (matchedNormal) {
          const assetNodeId = `asset:${matchedNormal.id}`;
          usedAssetNodeIds.add(assetNodeId);
          edges.push({
            from: entNodeId,
            to: assetNodeId,
            relation: 'USES_TEXTURE',
            label: 'normal',
          });
        }
      }

      if (ent.components && typeof ent.components === 'object') {
        for (const compVal of Object.values(ent.components)) {
          const ref = compVal && typeof compVal === 'object' ? (compVal as { blobRef?: unknown }).blobRef : undefined;
          if (typeof ref === 'string' && ref.startsWith('blob:sha256:')) {
            const matchedCompAsset = assetByBlobRef.get(ref);
            if (matchedCompAsset) {
              const assetNodeId = `asset:${matchedCompAsset.id}`;
              usedAssetNodeIds.add(assetNodeId);
              edges.push({ from: entNodeId, to: assetNodeId, relation: 'USES_ASSET', label: 'comp' });
            }
          }
        }
      }

      if (ent.modelBlobRef) {
        const matchedModel = assetByBlobRef.get(ent.modelBlobRef);
        const matchedExtModel = externalByBlobRef.get(ent.modelBlobRef);
        const blobExists = Boolean(matchedExtModel) || (await this.storage.hasBlob(ent.modelBlobRef as BlobRef));
        if (!blobExists) {
          diagnostics.push({
            severity: 'error',
            code: 'missing_blob',
            nodeId: entNodeId,
            message: `Entity "${ent.id}" references missing model blob ${ent.modelBlobRef}`,
          });
        }
        if (matchedModel) {
          const assetNodeId = `asset:${matchedModel.id}`;
          usedAssetNodeIds.add(assetNodeId);
          edges.push({
            from: entNodeId,
            to: assetNodeId,
            relation: 'USES_ASSET',
            label: 'glb',
          });
        }
      }

      if (ent.assetId) {
        const forgeMatch = forgeNodes.find((f) => f.id === ent.assetId);
        const castMatch = castNodes.find((c) => c.id === ent.assetId);
        const manifestMatch = manifest.assets.find((a) => a.id === ent.assetId);
        if (forgeMatch) {
          usedAssetNodeIds.add(`forge:${forgeMatch.id}`);
          edges.push({ from: entNodeId, to: `forge:${forgeMatch.id}`, relation: 'USES_ASSET', label: 'forge' });
        } else if (castMatch) {
          usedAssetNodeIds.add(`cast:${castMatch.id}`);
          edges.push({ from: entNodeId, to: `cast:${castMatch.id}`, relation: 'USES_ASSET', label: 'cast' });
        } else if (manifestMatch) {
          const assetNodeId = `asset:${manifestMatch.id}`;
          if (!usedAssetNodeIds.has(assetNodeId)) {
            usedAssetNodeIds.add(assetNodeId);
            edges.push({ from: entNodeId, to: assetNodeId, relation: 'USES_ASSET', label: manifestMatch.kind });
          }
        }
      }

      if (ent.scriptTag) {
        const drivers = tagToSystems.get(ent.scriptTag) ?? [];
        if (drivers.length === 0) {
          diagnostics.push({
            severity: 'warn',
            code: 'orphan_tag',
            nodeId: entNodeId,
            message: `Entity "${ent.id}" has scriptTag "#${ent.scriptTag}" but no System reads it`,
          });
        } else {
          for (const sysName of drivers) {
            edges.push({
              from: entNodeId,
              to: `system:${sysName}`,
              relation: 'DRIVEN_BY',
              label: `#${ent.scriptTag}`,
            });
          }
        }
      }
    }

    // 5. Auto-detect unused assets & report lockedPaths
    for (const asset of manifest.assets) {
      const nodeId = `asset:${asset.id}`;
      if (!usedAssetNodeIds.has(nodeId)) {
        diagnostics.push({
          severity: 'warn',
          code: 'unused_asset',
          nodeId,
          message: `Asset "${asset.name}" (${asset.id}) is stored locally but not bound to any scene entity`,
        });
      }
    }

    for (const lp of doc.lockedPaths) {
      diagnostics.push({
        severity: 'info',
        code: 'locked_path',
        message: `Locked path (DO NOT MODIFY): ${lp}`,
      });
    }

    // 6. Render Ultra-Compact AI-First One-Glance Markdown
    const visualEntities = entities.filter((e) => e.kind !== 'data');
    const dataEntities = entities.filter((e) => e.kind === 'data');

    const lines: string[] = [];
    lines.push(`# ORBIS WORLD CONTEXT · ${doc.name} (rev ${doc.rev} · style: ${scene?.style ?? 'obsidian'})`);
    lines.push(`> Auto-derived from project files. Zero manual maintenance — never hand-edit.`);
    lines.push('');

    if (doc.runtime?.kind === 'vite-app') {
      const rootPath = snapshotRoot;
      const domainSummaries: string[] = [];
      if (rootPath) {
        try {
          const domainsDir = path.join(rootPath, 'src', 'domains');
          const entries = await fsp.readdir(domainsDir, { withFileTypes: true });
          for (const d of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
            const sub = await fsp.readdir(path.join(domainsDir, d.name)).catch(() => []);
            domainSummaries.push(`${d.name}(${sub.length})`);
          }
        } catch {
          // optional src/domains
        }
      }
      lines.push(`## 0. Project Runtime (vite-app)`);
      lines.push(
        `- Entry: \`${doc.runtime.entryPath ?? '/'}\` · Port: \`${doc.runtime.port ?? 'auto'}\` · AssetRoots: \`${(doc.runtime.assetRoots ?? []).join(', ') || '(none)'}\` (${externalAssets.length} zero-copy indexed)`,
      );
      if (domainSummaries.length > 0) {
        lines.push(`- Domains (\`src/domains/\`, ${domainSummaries.length}): ${domainSummaries.join(', ')}`);
      }
      lines.push(`- Live Play Bridge: during Play Mode, \`studio_inspect\`, \`studio_exec\`, and \`studio_snapshot\` route directly to the embedded runtime via StudioRuntimeBridge.`);
      lines.push('');
    }

    if (scene?.worldGen?.enabled) {
      lines.push(`## 0. Phase 0 · World Generation`);
      lines.push(
        `- Seed: \`${scene.worldGen.seed}\`${scene.worldGen.scriptPath ? ` · script: \`${scene.worldGen.scriptPath}\`` : ''} · params: \`${JSON.stringify(scene.worldGen.params)}\``,
      );
      lines.push('');
    }

    lines.push(`## 1. Scene Entities (${visualEntities.length} visual, ${dataEntities.length} data) [${doc.entryScene}]`);
    // Fold repeated prototypeId instances (>3) to prevent context explosion
    const protoBuckets = new Map<string, typeof visualEntities>();
    const ungroupedVisual: typeof visualEntities = [];
    for (const ent of visualEntities) {
      if (ent.prototypeId) {
        const list = protoBuckets.get(ent.prototypeId) ?? [];
        list.push(ent);
        protoBuckets.set(ent.prototypeId, list);
      } else {
        ungroupedVisual.push(ent);
      }
    }
    const renderEntityLine = (ent: (typeof entities)[number]) => {
      const locked = Boolean(ent.locked) || doc.lockedPaths.includes(`entities.${ent.id}`) ? ' 🔒LOCKED' : '';
      const texAsset = ent.textureBlob ? assetByBlobRef.get(ent.textureBlob) : null;
      const texPart = texAsset ? ` tex=${texAsset.id}` : ent.textureBlob ? ` tex=MISSING` : '';
      const drivers = ent.scriptTag ? tagToSystems.get(ent.scriptTag) ?? [] : [];
      const tagPart = ent.scriptTag
        ? ` tag=#${ent.scriptTag}${drivers.length ? ` -> driven by ${drivers.join(', ')}` : ' (NO DRIVER ⚠️)'}`
        : '';
      const compKeys = ent.components ? Object.keys(ent.components) : [];
      const compPart = compKeys.length ? ` comps:[${compKeys.join(', ')}]` : '';
      if (ent.kind === 'data') {
        return `- \`${ent.id}\` "${ent.name}" [DATA]${compPart}${tagPart}${locked}`;
      }
      return `- \`${ent.id}\` "${ent.name}" [${ent.primitive ?? ent.kind}] pos${fmtVec(ent.position)} scale${fmtVec(ent.scale)} ${ent.color}${texPart}${compPart}${tagPart}${locked}`;
    };

    for (const ent of ungroupedVisual) {
      lines.push(renderEntityLine(ent));
    }
    for (const [protoId, list] of protoBuckets) {
      if (list.length <= 3) {
        for (const ent of list) lines.push(renderEntityLine(ent));
      } else {
        const sampleIds = list.slice(0, 2).map((e) => e.id).join(', ');
        lines.push(`- Prototype \`${protoId}\` ×${list.length} instances (e.g. ${sampleIds}, …)`);
      }
    }
    if (dataEntities.length > 0) {
      lines.push(`### World Data & Systems (${dataEntities.length})`);
      for (const ent of dataEntities) lines.push(renderEntityLine(ent));
    }
    lines.push('');

    lines.push(`## 2. Logic & Systems (${scannedScripts.length} script(s), ${processFiles.length} process card(s), ${editorFiles.length} custom editor(s))`);
    for (const pf of processFiles) {
      const raw = await this.storage.readText(pf.path);
      if (!raw) continue;
      const fallbackId = pf.path.slice(processPrefix.length).replace(/\.md$/, '');
      const card = parseProcessMarkdown(fallbackId, raw);
      const badge =
        card.status === 'realized'
          ? '✓'
          : card.status === 'ready'
            ? '📝'
            : card.status === 'clarifying'
              ? '💬'
              : '💡';
      const stateTag = card.enabled ? '' : ' [DISABLED]';
      const flowPart = [
        card.triggers.length ? `on:[${card.triggers.join(',')}]` : '',
        card.emits.length ? `emits:[${card.emits.join(',')}]` : '',
        card.reads.length ? `reads:[${card.reads.join(',')}]` : '',
        card.writes.length ? `writes:[${card.writes.join(',')}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
      lines.push(
        `- Process ${badge} \`${card.id}\` "${card.title}" [${card.status}]${stateTag}${flowPart ? ` ${flowPart}` : ''}`,
      );
    }
    for (const sc of scannedScripts) {
      const plug = sc.pluginIds[0] || 'anonymous';
      lines.push(`- Plugin \`${plug}\` (\`${sc.filePath}\`)`);
      for (const sys of sc.systems) {
        const tagNote = sc.tagsRead.length ? ` reads ${sc.tagsRead.map((t) => `#${t}`).join(', ')}` : '';
        lines.push(`  - System \`${sys.name}\` [${sys.phase}]${tagNote}`);
      }
      if (sc.components.length) lines.push(`  - Components: ${sc.components.join(', ')}`);
      if (sc.commands.length) lines.push(`  - Commands: ${sc.commands.join(', ')}`);
    }
    lines.push('');

    lines.push(`## 3. Assets & Studio Modules (CAS=${manifest.assets.length}, External=${externalAssets.length}, Forge=${forgeNodes.length}, Cast=${castNodes.length})`);
    if (manifest.assets.length === 0 && externalAssets.length === 0 && forgeNodes.length === 0 && castNodes.length === 0) {
      lines.push(`- (none yet — generate with Lovart MCP, Forge, or Cast)`);
    } else {
      for (const asset of manifest.assets) {
        const consumers = edges
          .filter((e) => e.to === `asset:${asset.id}`)
          .map((e) => e.from.replace(/^entity:/, ''));
        const usage = consumers.length ? `used by: ${consumers.join(', ')}` : 'UNUSED ⚠️';
        const promptHint = asset.prompt ? ` "${asset.prompt.slice(0, 48)}"` : '';
        lines.push(`- \`${asset.id}\` [${asset.kind} · ${asset.source ?? 'local'}]${promptHint} -> ${usage}`);
      }
      if (externalAssets.length > 0) {
        const byKind = new Map<string, number>();
        for (const ext of externalAssets) byKind.set(ext.kind, (byKind.get(ext.kind) ?? 0) + 1);
        const kindSummary = Array.from(byKind.entries()).map(([k, n]) => `${k}=${n}`).join(', ');
        lines.push(`- Zero-copy external assets (${externalAssets.length}: ${kindSummary}) under \`${(doc.runtime?.assetRoots ?? []).join(', ')}\` — stream via \`/project-assets/<externalPath>\``);
      }
      for (const fg of forgeNodes) {
        lines.push(
          `- \`forge:${fg.id}\` "${fg.name}" (\`${fg.filePath}\`) sockets:[${fg.sockets.join(', ')}]`,
        );
      }
      for (const cs of castNodes) {
        lines.push(`- \`cast:${cs.id}\` "${cs.name}" (\`${cs.filePath}\`)`);
      }
    }
    lines.push('');

    lines.push(`## 4. Auto-Diagnostics & Guards`);
    if (diagnostics.length === 0) {
      lines.push(`- ✅ All entity references, tags, and local assets are clean.`);
    } else {
      for (const d of diagnostics) {
        const icon = d.severity === 'error' ? '❌' : d.severity === 'warn' ? '⚠️' : '🔒';
        lines.push(`- ${icon} [${d.code}] ${d.message}`);
      }
    }

    const aiBriefMarkdown = lines.join('\n') + '\n';
    const ctx: DerivedWorldContext = {
      projectId: summary.id,
      projectName: doc.name,
      rev: doc.rev,
      generatedAt: new Date().toISOString(),
      style: scene?.style ?? 'obsidian',
      nodes,
      edges,
      diagnostics,
      aiBriefMarkdown,
    };

    const stillActive = this.storage.getActiveRootPath() === snapshotRoot;
    if (stillActive || !this.latest) {
      this.latest = ctx;
    }

    if (writeMarkdownToDisk && !isCompanion && stillActive && snapshotRoot) {
      const isStudioProject = await fsp
        .stat(path.join(snapshotRoot, 'orbis.project.json'))
        .then(() => true)
        .catch(() => false);
      if (isStudioProject) {
        const outDir = path.join(snapshotRoot, '.orbis');
        await fsp.mkdir(outDir, { recursive: true });
        await fsp.writeFile(path.join(outDir, 'WORLD_CONTEXT.md'), aiBriefMarkdown, 'utf8');
      }
    }

    return ctx;
  }
}
