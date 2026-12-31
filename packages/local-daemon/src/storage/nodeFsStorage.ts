import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  AssetEntry,
  AssetManifest,
  BlobRecord,
  BlobRef,
  CompanionWorkspaceConfig,
  FileEntryInfo,
  OrbisProjectDoc,
  ProjectRuntimeConfig,
  ProjectSummary,
  SceneDoc,
  WorkspaceChangeEvent,
  WorkspaceChangeListener,
  WorkspaceStoragePort,
} from '@orbisloom/studio-protocol';

interface ProjectRegistryFile {
  version: 1;
  lastActiveProjectId?: string;
  projects: Array<{
    id: string;
    name: string;
    rootPath: string;
    updatedAt: string;
  }>;
}

const DEFAULT_SHARED_CONTRACTS = `import { createEvents, defineSharedComponent, event } from '@orbisloom/vertecs';

/**
 * Shared ECS components & event contracts across independently hot-swappable
 * slot plugins under \`scripts/plugins/<slot>.ts\`.
 */
export const WorldStats = defineSharedComponent('shared.WorldStats', {
  elapsedSec: 0,
  pulseCount: 0,
});

export const WorldEvents = createEvents({
  pulse: event<{ at: number }>(),
});
`;

const DEFAULT_SLOT_SCRIPT = `// OrbisLoom Studio — Live Hot-Swappable Vertecs Slot Plugin
// Each gameplay process card maps 1:1 to a slot file under scripts/plugins/<slot>.ts.
// Save (Ctrl+S) or edit with parallel AI Agents to validateSwap() & hot-swap without resetting the world!
import { definePlugin, defineSystem } from '@orbisloom/vertecs';
import { WorldStats } from '../shared/contracts';

export default definePlugin({
  id: 'gameplay.starter',
  slot: 'gameplay.starter',
  setup(ctx) {
    let elapsed = 0;
    const state = { getElapsed: () => elapsed, setElapsed: (v: number) => { elapsed = v; } };
    (ctx as any).__starterState = state;

    ctx.system(
      defineSystem({
        name: 'OrbitalPulseSystem',
        phase: 'update',
        access: { write: [WorldStats] },
        run({ world, dt }) {
          elapsed += dt;
          for (const stats of world.query(WorldStats)) {
            stats.elapsedSec = elapsed;
          }
          const studio = (globalThis as any).__ORBIS_STUDIO__;
          if (!studio || typeof studio.getEntitiesByTag !== 'function') return;
          // Gently orbit any entity tagged "orbit"
          for (const ent of studio.getEntitiesByTag('orbit')) {
            const radius = Number(ent.meta?.orbitRadius ?? 2.6);
            const speed = Number(ent.meta?.orbitSpeed ?? 0.65);
            const phase = Number(ent.meta?.orbitPhase ?? 0);
            const baseY = Number(ent.meta?.baseY ?? 1.25);
            const angle = elapsed * speed + phase;
            studio.setEntityPose(ent.id, [
              Math.cos(angle) * radius,
              baseY + Math.sin(elapsed * 1.4 + phase) * 0.22,
              Math.sin(angle) * radius,
            ], [0, -angle, 0]);
          }
        },
      }),
    );
  },
  dehydrate(ctx) {
    return { elapsed: (ctx as any).__starterState?.getElapsed?.() ?? 0 };
  },
  hydrate(snapshot, ctx) {
    const s = snapshot as { elapsed?: number } | undefined;
    if (typeof s?.elapsed === 'number') {
      (ctx as any).__starterState?.setElapsed?.(s.elapsed);
    }
  },
});
`;

function createDefaultScene(name: string): SceneDoc {
  return {
    version: 1,
    name,
    style: 'obsidian',
    ambientColor: '#1e293b',
    fogColor: '#070b14',
    camera: {
      position: [6.4, 4.6, 7.2],
      target: [0, 1.0, 0],
      fov: 46,
    },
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
        metalness: 0.2,
        roughness: 0.85,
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
        metalness: 0.35,
        roughness: 0.25,
        visible: true,
      },
      {
        id: 'sentinel_pillar',
        name: 'Anchor Beacon',
        kind: 'primitive',
        primitive: 'box',
        position: [0, 0.65, 0],
        rotation: [0, 0.4, 0],
        scale: [0.75, 1.3, 0.75],
        color: '#f59e0b',
        metalness: 0.15,
        roughness: 0.55,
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
        metalness: 0.2,
        roughness: 0.35,
        scriptTag: 'orbit',
        visible: true,
        meta: { orbitRadius: 2.6, orbitSpeed: 0.7, orbitPhase: 0, baseY: 1.3 },
      },
      {
        id: 'orbiter_beta',
        name: 'Orbiter Beta',
        kind: 'primitive',
        primitive: 'cone',
        position: [-2.6, 1.5, 0],
        rotation: [0, 0, 0],
        scale: [0.46, 0.72, 0.46],
        color: '#f472b6',
        metalness: 0.15,
        roughness: 0.4,
        scriptTag: 'orbit',
        visible: true,
        meta: { orbitRadius: 2.8, orbitSpeed: 0.52, orbitPhase: 3.14, baseY: 1.6 },
      },
    ],
  };
}

function createAgentsGuide(projectName: string, mcpUrl: string): string {
  return `# ${projectName} — OrbisLoom Studio Project Guide

This project is authored in **OrbisLoom Studio** on top of \`@orbisloom/vertecs\`.

## Quick Context (Zero-Maintenance)
- Read \`.orbis/WORLD_CONTEXT.md\` (auto-updated on every save) or call MCP \`studio_context\` to see the entire scene, assets, logic dataflow, gaps, and locked paths in one glance.

## Project Layout
- \`orbis.project.json\` — Open Sectioned Project Document (respect \`lockedPaths\`!)
- \`world/scene.json\` — Declarative 3D scene entities, style, and camera
- \`scripts/shared/*\` — Cross-slot shared ECS components (\`defineSharedComponent\`), resources (\`createSharedResourceKey\`), and events (\`createEvents\`)
- \`scripts/plugins/<slot>.ts\` — Independent hot-swappable \`@orbisloom/vertecs\` slot plugins (1 gameplay process card = 1 slot file, validated via \`validateSwap()\` & swapped live on save)
- \`assets/manifest.json\` — Runtime asset manifest referencing immutable CAS blobs in \`assets/blobs/<sha256>.*\`

## Live MCP Integration (Claude Code / Codex / Antigravity)
- Local Studio MCP HTTP endpoint: \`${mcpUrl}\`
- Always call \`studio_inspect\`, \`collab_status\`, and \`studio_list_commands\` before mutating the scene.
- Prefer \`studio_exec\` for live undoable edits and \`studio_snapshot\` for visual verification.
- Claim resources with \`collab_claim\` when collaborating with other agents/users, and release via \`collab_release\` when done.
- Never overwrite entities or paths listed in \`lockedPaths\`.
`;
}

function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'orbis-project';
}

function extFromMime(mimeType: string, preferredExt?: string): string {
  if (preferredExt) {
    const clean = preferredExt.replace(/^\./, '').toLowerCase();
    if (/^[a-z0-9]{1,8}$/.test(clean)) return clean;
  }
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'model/gltf-binary': 'glb',
    'application/json': 'json',
    'audio/wav': 'wav',
    'audio/mpeg': 'mp3',
  };
  return map[mimeType.toLowerCase()] ?? 'bin';
}

function mimeFromExt(ext: string): string {
  const clean = ext.replace(/^\./, '').toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    glb: 'model/gltf-binary',
    json: 'application/json',
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
  };
  return map[clean] ?? 'application/octet-stream';
}

export interface NodeFsStorageOptions {
  homeDir?: string;
  projectsRoot?: string;
  mcpUrlHint?: string;
}

export class NodeFsStorage implements WorkspaceStoragePort {
  readonly kind = 'node-fs' as const;

  readonly homeDir: string;
  readonly projectsRoot: string;
  private readonly registryPath: string;
  private mcpUrlHint: string;

  private activeRoot: string | null = null;
  private activeDoc: OrbisProjectDoc | null = null;
  private watcher: fs.FSWatcher | null = null;
  private readonly listeners = new Set<WorkspaceChangeListener>();
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();

  constructor(opts: NodeFsStorageOptions = {}) {
    this.homeDir = opts.homeDir ?? path.join(os.homedir(), '.orbisloom');
    this.projectsRoot = opts.projectsRoot ?? path.join(this.homeDir, 'projects');
    this.registryPath = path.join(this.homeDir, 'projects-registry.json');
    this.mcpUrlHint = opts.mcpUrlHint ?? 'http://127.0.0.1:18420/mcp';
  }

  setMcpUrlHint(url: string): void {
    this.mcpUrlHint = url;
  }

  async ensureInitialized(): Promise<void> {
    await fsp.mkdir(this.homeDir, { recursive: true });
    await fsp.mkdir(this.projectsRoot, { recursive: true });
  }

  private async readRegistry(): Promise<ProjectRegistryFile> {
    await this.ensureInitialized();
    try {
      const raw = await fsp.readFile(this.registryPath, 'utf8');
      const parsed = JSON.parse(raw) as ProjectRegistryFile;
      if (parsed && Array.isArray(parsed.projects)) return parsed;
    } catch {
      // first run
    }
    return { version: 1, projects: [] };
  }

  private async writeRegistry(reg: ProjectRegistryFile): Promise<void> {
    await this.ensureInitialized();
    const tmp = `${this.registryPath}.tmp-${process.pid}-${Date.now()}`;
    await fsp.writeFile(tmp, JSON.stringify(reg, null, 2), 'utf8');
    await fsp.rename(tmp, this.registryPath);
  }

  private async ensureGitInfoExcludeOrbis(rootPath: string): Promise<void> {
    // Keep attached repo's tracked .gitignore 100% untouched; walk up to find .git (standalone, monorepo, or submodule)
    // and append `.orbis/` only to local `<gitDir>/info/exclude`!
    let cur = path.resolve(rootPath);
    let resolvedGitDir: string | null = null;
    for (let depth = 0; depth < 8; depth++) {
      const candidate = path.join(cur, '.git');
      try {
        const st = await fsp.stat(candidate);
        if (st.isDirectory()) {
          resolvedGitDir = candidate;
          break;
        }
        if (st.isFile()) {
          const txt = await fsp.readFile(candidate, 'utf8');
          const m = /^gitdir:\s*(.+)$/m.exec(txt);
          if (m?.[1]) {
            resolvedGitDir = path.resolve(cur, m[1].trim());
            break;
          }
        }
      } catch {
        // continue walking up
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    if (!resolvedGitDir) return;
    try {
      const excludePath = path.join(resolvedGitDir, 'info', 'exclude');
      await fsp.mkdir(path.dirname(excludePath), { recursive: true });
      const prev = await fsp.readFile(excludePath, 'utf8').catch(() => '');
      if (!/^\.orbis\/?$/m.test(prev)) {
        const prefix = prev.endsWith('\n') || prev.length === 0 ? prev : `${prev}\n`;
        await fsp.writeFile(excludePath, `${prefix}.orbis/\n`, 'utf8');
      }
    } catch {
      // ignore read-only .git
    }
  }

  hasPlayableHtmlEntry(rootPath: string): boolean {
    return (
      fs.existsSync(path.join(rootPath, 'index.html')) ||
      fs.existsSync(path.join(rootPath, 'sandbox', 'play', 'index.html')) ||
      fs.existsSync(path.join(rootPath, 'sandbox', 'index.html'))
    );
  }

  discoverNearbyPlayableRepos(rootPath: string): Array<{ name: string; path: string }> {
    const abs = path.resolve(rootPath);
    const parent = path.dirname(abs);
    const grandParent = path.dirname(parent);
    const searchBases = [
      path.join(abs, 'game-universe'),
      path.join(parent, 'game-universe'),
      path.join(grandParent, 'game-universe'),
      parent,
    ];
    const seen = new Set<string>([abs.toLowerCase()]);
    const results: Array<{ name: string; path: string }> = [];

    for (const base of searchBases) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(base, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const candidate = path.resolve(base, entry.name);
        const key = candidate.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (!this.hasPlayableHtmlEntry(candidate)) continue;
        let pkgLabel = entry.name;
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(candidate, 'package.json'), 'utf8')) as { name?: string };
          if (typeof pkg.name === 'string' && pkg.name.trim()) pkgLabel = pkg.name.trim();
        } catch {
          // keep folder name
        }
        results.push({ name: pkgLabel, path: candidate });
        if (results.length >= 6) return results;
      }
    }
    return results;
  }

  private readConfiguredVitePort(rootPath: string, fallbackPort: number): number {
    for (const rel of ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'sandbox/vite.config.ts']) {
      try {
        const raw = fs.readFileSync(path.join(rootPath, rel), 'utf8');
        const m = /\bport\s*:\s*(\d{4,5})\b/.exec(raw);
        if (m?.[1]) {
          const parsed = Number(m[1]);
          if (parsed >= 1024 && parsed <= 65535) return parsed;
        }
      } catch {
        // try next
      }
    }
    return fallbackPort;
  }

  private companionWorkspaceToDoc(ws: CompanionWorkspaceConfig, rootPath?: string): OrbisProjectDoc {
    let entryScript = 'package.json';
    if (rootPath) {
      for (const candidate of ['src/app/shell.ts', 'src/world/compose.ts', 'src/index.ts', 'src/main.ts', 'package.json']) {
        if (fs.existsSync(path.join(rootPath, candidate))) {
          entryScript = candidate;
          break;
        }
      }
    }
    const playable = rootPath ? this.hasPlayableHtmlEntry(rootPath) : Boolean(ws.runtime);
    const runtime: ProjectRuntimeConfig =
      playable && ws.runtime?.kind === 'vite-app'
        ? ws.runtime
        : {
            kind: 'studio-slots',
            assetRoots: ws.assetRoots,
            assetExcludePatterns: ws.assetExcludePatterns,
          };
    return {
      format: 'orbis-project/v1',
      id: ws.id,
      name: ws.name,
      workspaceMode: 'companion-repo',
      rev: ws.rev,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
      entryScript,
      entryScene: '.orbis/stage-scene.json',
      lockedPaths: ['entities.stage_pedestal'],
      runtime,
      sections: {
        workspace: ws,
        studio: { version: '0.2.0', mode: 'companion-repo' },
      },
      sectionVersions: { studio: 1 },
    };
  }

  private async detectCompanionWorkspace(rootPath: string, customName?: string): Promise<CompanionWorkspaceConfig> {
    const now = new Date().toISOString();
    let pkgName = customName?.trim() || path.basename(rootPath);
    const hasSandboxPlay = fs.existsSync(path.join(rootPath, 'sandbox', 'play', 'index.html'));
    const hasSandboxIndex = fs.existsSync(path.join(rootPath, 'sandbox', 'index.html'));
    const hasRootIndex = fs.existsSync(path.join(rootPath, 'index.html'));
    const hasViteConfig =
      fs.existsSync(path.join(rootPath, 'vite.config.ts')) ||
      fs.existsSync(path.join(rootPath, 'vite.config.mts')) ||
      fs.existsSync(path.join(rootPath, 'vite.config.js')) ||
      fs.existsSync(path.join(rootPath, 'sandbox', 'vite.config.ts'));
    try {
      const pkg = JSON.parse(await fsp.readFile(path.join(rootPath, 'package.json'), 'utf8')) as { name?: string };
      if (!customName?.trim() && typeof pkg.name === 'string' && pkg.name.trim()) {
        pkgName = pkg.name.trim();
      }
    } catch {
      // optional package.json
    }

    // Discover active asset roots without blindly ingesting multi-GB unindexed historical archives
    const assetRoots: string[] = [];
    const candidateRoots = [
      'assets/models3d/env-v2',
      'assets/models3d/coastal-v1',
      'assets/characters3d/v8-cast',
      'assets/characters3d/coastal-v1',
      'assets/characters3d/coastal-ink',
      'assets/models',
      'assets/trees',
      'assets/ui/themes/steampunk-logbook/icons',
      'assets/ui',
    ];
    for (const rel of candidateRoots) {
      if (fs.existsSync(path.join(rootPath, rel))) {
        assetRoots.push(rel);
      }
    }
    if (assetRoots.length === 0 && fs.existsSync(path.join(rootPath, 'assets'))) {
      assetRoots.push('assets');
    }

    const preferredPort = this.readConfiguredVitePort(rootPath, 5173);
    const runtime: ProjectRuntimeConfig | undefined = hasSandboxPlay
      ? {
          kind: 'vite-app',
          devCommand: 'npx vite sandbox --host 127.0.0.1 --port {port} --strictPort',
          buildCommand: 'npx vite build sandbox',
          buildOutDir: 'sandbox/dist',
          entryPath: '/play/',
          unifiedViewport: false,
          port: preferredPort,
          assetRoots,
          assetExcludePatterns: ['_qa/', 'review-', 'modular/'],
        }
      : hasSandboxIndex
        ? {
            kind: 'vite-app',
            devCommand: 'npx vite sandbox --host 127.0.0.1 --port {port} --strictPort',
            buildCommand: 'npx vite build sandbox',
            buildOutDir: 'sandbox/dist',
            entryPath: '/',
            unifiedViewport: false,
            port: preferredPort,
            assetRoots,
            assetExcludePatterns: ['_qa/', 'review-', 'modular/'],
          }
        : hasRootIndex && (hasViteConfig || fs.existsSync(path.join(rootPath, 'package.json')))
          ? {
              kind: 'vite-app',
              devCommand: 'npx vite --host 127.0.0.1 --port {port} --strictPort',
              buildCommand: 'npx vite build',
              buildOutDir: 'dist',
              entryPath: '/',
              unifiedViewport: false,
              port: preferredPort,
              assetRoots,
              assetExcludePatterns: ['_qa/', 'review-'],
            }
          : undefined;

    return {
      format: 'orbis-workspace/v1',
      id: `repo-${slugify(pkgName)}-${crypto.createHash('sha1').update(path.resolve(rootPath).toLowerCase()).digest('hex').slice(0, 6)}`,
      name: pkgName,
      mode: 'companion-repo',
      rev: 1,
      createdAt: now,
      updatedAt: now,
      assetRoots,
      assetExcludePatterns: ['_qa/', 'review-', 'modular/'],
      assetManifestGlobs: ['assets/**/manifest.json', 'assets/**/v8_manifest.json', 'assets/**/index.json', 'assets/**/sources.json'],
      codeScanRoots: fs.existsSync(path.join(rootPath, 'src')) ? ['src'] : ['.'],
      domainRoot: fs.existsSync(path.join(rootPath, 'src', 'domains')) ? 'src/domains' : undefined,
      dataTablesGlobs: ['src/**/data/*.json', 'assets/**/balance*.json'],
      designDocsRoot: fs.existsSync(path.join(rootPath, 'docs', 'game-design')) ? 'docs/game-design' : undefined,
      processRoot: fs.existsSync(path.join(rootPath, 'docs', 'game-design'))
        ? 'docs/game-design/processes'
        : '.orbis/processes',
      runtime,
    };
  }

  /**
   * Attaches an existing local game code repository IN-PLACE (zero file copy, zero repo pollution).
   * Writes ONLY `.orbis/workspace.json` and excludes `.orbis/` via `.git/info/exclude`.
   */
  async attachRepository(repoPath: string, opts?: { name?: string }): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    await this.ensureInitialized();
    const absRoot = path.resolve(repoPath);
    if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
      throw new Error(`Repository directory does not exist: ${absRoot}`);
    }

    const wsPath = path.join(absRoot, '.orbis', 'workspace.json');
    let ws: CompanionWorkspaceConfig;
    if (fs.existsSync(wsPath)) {
      ws = JSON.parse(await fsp.readFile(wsPath, 'utf8')) as CompanionWorkspaceConfig;
      if (opts?.name?.trim()) ws.name = opts.name.trim();
      if (!ws.runtime && this.hasPlayableHtmlEntry(absRoot)) {
        const detected = await this.detectCompanionWorkspace(absRoot, ws.name);
        ws.runtime = detected.runtime;
      } else if (ws.runtime && !this.hasPlayableHtmlEntry(absRoot)) {
        delete ws.runtime;
      }
      ws.updatedAt = new Date().toISOString();
    } else {
      ws = await this.detectCompanionWorkspace(absRoot, opts?.name);
    }

    await fsp.mkdir(path.join(absRoot, '.orbis'), { recursive: true });
    await fsp.writeFile(wsPath, JSON.stringify(ws, null, 2), 'utf8');
    await this.ensureGitInfoExcludeOrbis(absRoot);

    const doc = this.companionWorkspaceToDoc(ws, absRoot);
    const reg = await this.readRegistry();
    reg.projects = [
      { id: doc.id, name: doc.name, rootPath: absRoot, updatedAt: doc.updatedAt },
      ...reg.projects.filter((p) => p.id !== doc.id && path.resolve(p.rootPath).toLowerCase() !== absRoot.toLowerCase()),
    ];
    reg.lastActiveProjectId = doc.id;
    await this.writeRegistry(reg);

    this.activateProject(absRoot, doc);
    return {
      summary: {
        id: doc.id,
        name: doc.name,
        rootPath: absRoot,
        workspaceMode: 'companion-repo',
        rev: doc.rev,
        updatedAt: doc.updatedAt,
        storageKind: 'node-fs',
      },
      doc,
    };
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const reg = await this.readRegistry();
    const out: ProjectSummary[] = [];
    for (const item of reg.projects) {
      const docPath = path.join(item.rootPath, 'orbis.project.json');
      const wsPath = path.join(item.rootPath, '.orbis', 'workspace.json');
      try {
        if (fs.existsSync(docPath)) {
          const raw = await fsp.readFile(docPath, 'utf8');
          const doc = JSON.parse(raw) as OrbisProjectDoc;
          out.push({
            id: doc.id,
            name: doc.name,
            rootPath: item.rootPath,
            workspaceMode: doc.workspaceMode ?? 'studio-project',
            rev: doc.rev,
            updatedAt: doc.updatedAt,
            storageKind: 'node-fs',
          });
        } else if (fs.existsSync(wsPath)) {
          const raw = await fsp.readFile(wsPath, 'utf8');
          const ws = JSON.parse(raw) as CompanionWorkspaceConfig;
          out.push({
            id: ws.id,
            name: ws.name,
            rootPath: item.rootPath,
            workspaceMode: 'companion-repo',
            rev: ws.rev,
            updatedAt: ws.updatedAt,
            storageKind: 'node-fs',
          });
        }
      } catch {
        // skip deleted directories
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createProject(input: {
    name: string;
    directory?: string;
    template?: 'orbital-sandbox' | 'island-starter';
  }): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    await this.ensureInitialized();
    const now = new Date().toISOString();
    const id = `${slugify(input.name)}-${crypto.randomBytes(3).toString('hex')}`;
    const rootPath = input.directory
      ? path.resolve(input.directory)
      : path.join(this.projectsRoot, id);

    await fsp.mkdir(rootPath, { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'world'), { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'scripts', 'shared'), { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'scripts', 'plugins'), { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'forge'), { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'cast'), { recursive: true });
    await fsp.mkdir(path.join(rootPath, 'assets', 'blobs'), { recursive: true });

    const doc: OrbisProjectDoc = {
      format: 'orbis-project/v1',
      id,
      name: input.name.trim() || 'Untitled World',
      rev: 1,
      createdAt: now,
      updatedAt: now,
      entryScript: 'scripts/plugins/gameplay.starter.ts',
      entryScene: 'world/scene.json',
      lockedPaths: ['entities.ground_disc'],
      sections: {
        template: input.template ?? 'orbital-sandbox',
        studio: { version: '0.1.0' },
      },
      sectionVersions: {
        studio: 1,
      },
    };

    const scene = createDefaultScene(doc.name);
    const manifest: AssetManifest = {
      version: 1,
      updatedAt: now,
      assets: [],
    };
    const guide = createAgentsGuide(doc.name, this.mcpUrlHint);
    const mcpJson = {
      mcpServers: {
        'orbisloom-studio': {
          url: this.mcpUrlHint,
        },
      },
    };

    await fsp.writeFile(path.join(rootPath, 'orbis.project.json'), JSON.stringify(doc, null, 2), 'utf8');
    await fsp.writeFile(path.join(rootPath, 'world', 'scene.json'), JSON.stringify(scene, null, 2), 'utf8');
    await fsp.writeFile(path.join(rootPath, 'scripts', 'shared', 'contracts.ts'), DEFAULT_SHARED_CONTRACTS, 'utf8');
    await fsp.writeFile(path.join(rootPath, 'scripts', 'plugins', 'gameplay.starter.ts'), DEFAULT_SLOT_SCRIPT, 'utf8');
    await fsp.writeFile(path.join(rootPath, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    await fsp.writeFile(path.join(rootPath, 'AGENTS.md'), guide, 'utf8');
    await fsp.writeFile(path.join(rootPath, 'CLAUDE.md'), guide, 'utf8');
    await fsp.writeFile(path.join(rootPath, '.mcp.json'), JSON.stringify(mcpJson, null, 2), 'utf8');

    const reg = await this.readRegistry();
    reg.projects = [
      { id: doc.id, name: doc.name, rootPath, updatedAt: now },
      ...reg.projects.filter((p) => p.id !== doc.id && p.rootPath !== rootPath),
    ];
    reg.lastActiveProjectId = doc.id;
    await this.writeRegistry(reg);

    this.activateProject(rootPath, doc);
    return {
      summary: {
        id: doc.id,
        name: doc.name,
        rootPath,
        rev: doc.rev,
        updatedAt: doc.updatedAt,
        storageKind: 'node-fs',
      },
      doc,
    };
  }

  async openProject(projectIdOrPath: string): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    const reg = await this.readRegistry();
    let rootPath: string | null = null;
    const byId = reg.projects.find((p) => p.id === projectIdOrPath);
    if (byId) {
      rootPath = byId.rootPath;
    } else {
      const candidate = path.resolve(projectIdOrPath);
      if (fs.existsSync(candidate)) {
        rootPath = candidate;
      }
    }
    if (!rootPath) {
      throw new Error(`Project not found: ${projectIdOrPath}`);
    }

    const docPath = path.join(rootPath, 'orbis.project.json');
    const wsPath = path.join(rootPath, '.orbis', 'workspace.json');
    let doc: OrbisProjectDoc;
    if (fs.existsSync(docPath)) {
      doc = JSON.parse(await fsp.readFile(docPath, 'utf8')) as OrbisProjectDoc;
    } else if (fs.existsSync(wsPath) || fs.existsSync(path.join(rootPath, 'package.json'))) {
      // Existing code repo -> attach in-place with ZERO repo pollution!
      return this.attachRepository(rootPath);
    } else {
      // Adopt an empty folder as a new OrbisLoom project
      return this.createProject({ name: path.basename(rootPath), directory: rootPath });
    }

    reg.projects = [
      { id: doc.id, name: doc.name, rootPath, updatedAt: doc.updatedAt },
      ...reg.projects.filter((p) => p.id !== doc.id && p.rootPath !== rootPath),
    ];
    reg.lastActiveProjectId = doc.id;
    await this.writeRegistry(reg);

    this.activateProject(rootPath, doc);
    return {
      summary: {
        id: doc.id,
        name: doc.name,
        rootPath,
        workspaceMode: doc.workspaceMode ?? 'studio-project',
        rev: doc.rev,
        updatedAt: doc.updatedAt,
        storageKind: 'node-fs',
      },
      doc,
    };
  }

  async openOrCreateDefault(): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc }> {
    const reg = await this.readRegistry();
    if (reg.lastActiveProjectId) {
      try {
        return await this.openProject(reg.lastActiveProjectId);
      } catch {
        // fallback below
      }
    }
    const existing = await this.listProjects();
    if (existing.length > 0) {
      return this.openProject(existing[0].id);
    }
    return this.createProject({ name: 'OrbisLoom Starter', template: 'orbital-sandbox' });
  }

  async getActiveProject(): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc } | null> {
    if (!this.activeRoot || !this.activeDoc) return null;
    try {
      const raw = await fsp.readFile(path.join(this.activeRoot, 'orbis.project.json'), 'utf8');
      this.activeDoc = JSON.parse(raw) as OrbisProjectDoc;
    } catch {
      // keep cached
    }
    return {
      summary: {
        id: this.activeDoc.id,
        name: this.activeDoc.name,
        rootPath: this.activeRoot,
        workspaceMode: this.activeDoc.workspaceMode ?? 'studio-project',
        rev: this.activeDoc.rev,
        updatedAt: this.activeDoc.updatedAt,
        storageKind: 'node-fs',
      },
      doc: this.activeDoc,
    };
  }

  getActiveRootPath(): string | null {
    return this.activeRoot;
  }

  /**
   * Canonical relative directory for Gameplay Process Cards (`*.md`):
   * - `studio-project`: `logic/processes`
   * - `companion-repo`: configured `processRoot` (defaults to `<designDocsRoot>/processes`, e.g. `docs/game-design/processes`, or `.orbis/processes`) so the game repo root stays 100% clean.
   */
  getProcessDir(): string {
    if (this.activeDoc?.workspaceMode === 'companion-repo') {
      const ws = this.activeDoc.sections?.workspace as CompanionWorkspaceConfig | undefined;
      if (typeof ws?.processRoot === 'string' && ws.processRoot.trim()) {
        return ws.processRoot.trim().replace(/\\/g, '/').replace(/\/+$/, '');
      }
      if (typeof ws?.designDocsRoot === 'string' && ws.designDocsRoot.trim()) {
        return `${ws.designDocsRoot.trim().replace(/\\/g, '/').replace(/\/+$/, '')}/processes`;
      }
      return '.orbis/processes';
    }
    return 'logic/processes';
  }

  resolveSafePath(relPath: string): string {
    if (!this.activeRoot) {
      throw new Error('No active project open');
    }
    const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('\0')) {
      throw new Error(`Invalid relative path: ${relPath}`);
    }
    const resolved = path.resolve(this.activeRoot, normalized);
    const rootWithSep = this.activeRoot.endsWith(path.sep)
      ? this.activeRoot
      : `${this.activeRoot}${path.sep}`;
    if (resolved !== this.activeRoot && !resolved.startsWith(rootWithSep)) {
      throw new Error(`Path escapes active project root: ${relPath}`);
    }
    return resolved;
  }

  async readText(relPath: string): Promise<string | null> {
    const abs = this.resolveSafePath(relPath);
    try {
      const st = await fsp.stat(abs);
      if (!st.isFile()) return null;
      return await fsp.readFile(abs, 'utf8');
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT' || code === 'EISDIR') return null;
      throw err;
    }
  }

  async writeText(relPath: string, content: string): Promise<{ rev: number }> {
    const abs = this.resolveSafePath(relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf8');
    const rev = await this.bumpProjectRev();
    return { rev };
  }

  async deleteFile(relPath: string): Promise<boolean> {
    const abs = this.resolveSafePath(relPath);
    try {
      await fsp.unlink(abs);
      await this.bumpProjectRev();
      return true;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
      throw err;
    }
  }

  async listFiles(prefix = ''): Promise<FileEntryInfo[]> {
    if (!this.activeRoot) return [];
    const results: FileEntryInfo[] = [];
    const cleanPrefix = prefix.replace(/\\/g, '/').replace(/^\/+/, '');

    const walk = async (dir: string, relBase: string) => {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.name === '.git' ||
          entry.name === 'node_modules' ||
          entry.name === 'dist' ||
          entry.name === '.vite'
        ) {
          continue;
        }
        const abs = path.join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (cleanPrefix && !rel.startsWith(cleanPrefix) && !cleanPrefix.startsWith(`${rel}/`)) {
            continue;
          }
          await walk(abs, rel);
        } else if (entry.isFile()) {
          if (!cleanPrefix || rel.startsWith(cleanPrefix)) {
            const st = await fsp.stat(abs);
            results.push({
              path: rel,
              sizeBytes: st.size,
              updatedAt: st.mtime.toISOString(),
            });
          }
        }
      }
    };

    await walk(this.activeRoot, '');
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }

  private getBlobsDir(): string {
    if (!this.activeRoot) throw new Error('No active project open');
    return this.activeDoc?.workspaceMode === 'companion-repo'
      ? path.join(this.activeRoot, '.orbis', 'cas', 'blobs')
      : path.join(this.activeRoot, 'assets', 'blobs');
  }

  private getAssetManifestRelPath(): string {
    return this.activeDoc?.workspaceMode === 'companion-repo'
      ? '.orbis/cas-manifest.json'
      : 'assets/manifest.json';
  }

  async putBlob(data: Uint8Array, mimeType: string, preferredExt?: string): Promise<BlobRecord> {
    if (!this.activeRoot) throw new Error('No active project open');
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const ext = extFromMime(mimeType, preferredExt);
    const blobsDir = this.getBlobsDir();
    await fsp.mkdir(blobsDir, { recursive: true });
    const filePath = path.join(blobsDir, `${sha256}.${ext}`);
    if (!fs.existsSync(filePath)) {
      await fsp.writeFile(filePath, data);
    }
    return {
      ref: `blob:sha256:${sha256}`,
      sha256,
      mimeType,
      ext,
      sizeBytes: data.byteLength,
    };
  }

  private async findBlobFile(sha256: string): Promise<{ absPath: string; ext: string } | null> {
    if (!this.activeRoot || !/^[a-f0-9]{64}$/i.test(sha256)) return null;
    const blobsDir = this.getBlobsDir();
    try {
      const entries = await fsp.readdir(blobsDir);
      const match = entries.find((e) => e.toLowerCase().startsWith(`${sha256.toLowerCase()}.`));
      if (!match) return null;
      const ext = path.extname(match).slice(1);
      return { absPath: path.join(blobsDir, match), ext };
    } catch {
      return null;
    }
  }

  async getBlob(ref: BlobRef): Promise<{ data: Uint8Array; mimeType: string } | null> {
    const sha256 = ref.replace(/^blob:sha256:/, '');
    const found = await this.findBlobFile(sha256);
    if (!found) return null;
    const buf = await fsp.readFile(found.absPath);
    return {
      data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      mimeType: mimeFromExt(found.ext),
    };
  }

  async hasBlob(ref: BlobRef): Promise<boolean> {
    const sha256 = ref.replace(/^blob:sha256:/, '');
    return (await this.findBlobFile(sha256)) !== null;
  }

  async registerAsset(entry: AssetEntry): Promise<AssetManifest> {
    const manifestRel = this.getAssetManifestRelPath();
    const raw = await this.readText(manifestRel);
    const manifest: AssetManifest = raw
      ? (JSON.parse(raw) as AssetManifest)
      : { version: 1, updatedAt: new Date().toISOString(), assets: [] };
    manifest.assets = [entry, ...manifest.assets.filter((a) => a.id !== entry.id)];
    manifest.updatedAt = new Date().toISOString();
    await this.writeText(manifestRel, JSON.stringify(manifest, null, 2));
    return manifest;
  }

  async readAssetManifest(): Promise<AssetManifest> {
    const raw = await this.readText(this.getAssetManifestRelPath());
    if (!raw) {
      return { version: 1, updatedAt: new Date().toISOString(), assets: [] };
    }
    return JSON.parse(raw) as AssetManifest;
  }

  onChange(listener: WorkspaceChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
  }

  private async bumpProjectRev(): Promise<number> {
    if (!this.activeRoot || !this.activeDoc) return 0;
    if (this.activeDoc.workspaceMode === 'companion-repo') {
      const wsPath = path.join(this.activeRoot, '.orbis', 'workspace.json');
      try {
        const ws = JSON.parse(await fsp.readFile(wsPath, 'utf8')) as CompanionWorkspaceConfig;
        ws.rev = (ws.rev ?? 0) + 1;
        ws.updatedAt = new Date().toISOString();
        await fsp.writeFile(wsPath, JSON.stringify(ws, null, 2), 'utf8');
        this.activeDoc = this.companionWorkspaceToDoc(ws, this.activeRoot);
        return ws.rev;
      } catch {
        this.activeDoc.rev += 1;
        return this.activeDoc.rev;
      }
    }
    const docPath = path.join(this.activeRoot, 'orbis.project.json');
    try {
      const latest = JSON.parse(await fsp.readFile(docPath, 'utf8')) as OrbisProjectDoc;
      this.activeDoc = latest;
    } catch {
      // keep current
    }
    this.activeDoc.rev += 1;
    this.activeDoc.updatedAt = new Date().toISOString();
    await fsp.writeFile(docPath, JSON.stringify(this.activeDoc, null, 2), 'utf8');
    return this.activeDoc.rev;
  }

  private activateProject(rootPath: string, doc: OrbisProjectDoc): void {
    this.close();
    this.activeRoot = rootPath;
    this.activeDoc = doc;

    try {
      this.watcher = fs.watch(rootPath, { recursive: true }, (_eventType, filename) => {
        if (!filename) return;
        const rel = String(filename).replace(/\\/g, '/');
        if (
          rel === '.git' ||
          rel.startsWith('.git/') ||
          rel === 'node_modules' ||
          rel.startsWith('node_modules/') ||
          rel === '.orbis' ||
          rel.startsWith('.orbis/') ||
          rel === 'orbis.project.json'
        ) {
          return;
        }
        const prev = this.debounceTimers.get(rel);
        if (prev) clearTimeout(prev);
        this.debounceTimers.set(
          rel,
          setTimeout(() => {
            this.debounceTimers.delete(rel);
            if (this.activeRoot !== rootPath) return;
            const abs = path.join(rootPath, rel);
            const exists = fs.existsSync(abs);
            const ev: WorkspaceChangeEvent = {
              projectId: doc.id,
              path: rel,
              kind: exists ? 'modified' : 'deleted',
              timestamp: Date.now(),
            };
            for (const fn of this.listeners) fn(ev);
          }, 80),
        );
      });
    } catch {
      // Recursive fs.watch may be unsupported on some platforms; explicit writes still work.
    }
  }
}
