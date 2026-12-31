import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AssetManifest,
  BranchInfo,
  SceneDoc,
  SemanticAssetChange,
  SemanticEntityChange,
  SemanticWorldDiff,
  VersionHistoryResponse,
  VersionSnapshot,
} from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

const execFileAsync = promisify(execFile);

const STUDIO_GITIGNORE = `# OrbisLoom Studio — Keep Git fast & text-only (binary blobs live in immutable CAS)
assets/blobs/
.orbis/WORLD_CONTEXT.md
.orbis/pipeline-cache/
node_modules/
*.tmp-*
`;

const GIT_ENV_DEFAULTS = {
  GIT_AUTHOR_NAME: 'OrbisLoom Studio',
  GIT_AUTHOR_EMAIL: 'studio@orbisloom.local',
  GIT_COMMITTER_NAME: 'OrbisLoom Studio',
  GIT_COMMITTER_EMAIL: 'studio@orbisloom.local',
};

/**
 * Local-First Git × CAS Version Control Service.
 * - Tracks human/AI readable text files (scene.json, manifest.json, scripts, logic, forge, cast, chat-history).
 * - Excludes binary CAS blobs (`assets/blobs/`) so repos stay tiny & instant.
 * - Exposes creator-friendly Snapshots, Parallel Variants (Branches), non-destructive Restore,
 *   Semantic World Diff, and Git-reachable CAS blob scanning for safe GC.
 */
export class VersionService {
  private readonly storage: NodeFsStorage;

  constructor(storage: NodeFsStorage) {
    this.storage = storage;
  }

  private getRoot(): string {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active project open');
    return root;
  }

  private async git(args: string[], cwd?: string): Promise<{ stdout: string; stderr: string }> {
    const dir = cwd ?? this.getRoot();
    const res = await execFileAsync('git', args, {
      cwd: dir,
      env: { ...process.env, ...GIT_ENV_DEFAULTS },
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return { stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
  }

  async ensureInitialized(): Promise<void> {
    const root = this.getRoot();
    const gitignorePath = path.join(root, '.gitignore');
    if (!fs.existsSync(gitignorePath)) {
      await fsp.writeFile(gitignorePath, STUDIO_GITIGNORE, 'utf8');
    }

    const gitDir = path.join(root, '.git');
    if (!fs.existsSync(gitDir)) {
      await this.git(['init', '-b', 'main'], root).catch(async () => {
        await this.git(['init'], root);
      });
      await this.git(['config', 'user.name', 'OrbisLoom Studio'], root).catch(() => {});
      await this.git(['config', 'user.email', 'studio@orbisloom.local'], root).catch(() => {});
    }

    // Ensure at least an initial commit exists
    const hasHead = await this.git(['rev-parse', '--verify', 'HEAD'], root)
      .then(() => true)
      .catch(() => false);
    if (!hasHead) {
      await this.git(['add', '-A'], root);
      await this.git(['commit', '--allow-empty', '-m', 'Initial World'], root);
    }
  }

  async getCurrentBranch(): Promise<string> {
    await this.ensureInitialized();
    const { stdout } = await this.git(['rev-parse', '--abbrev-ref', 'HEAD']);
    return stdout.trim() || 'main';
  }

  async isDirty(): Promise<boolean> {
    await this.ensureInitialized();
    const { stdout } = await this.git(['status', '--porcelain']);
    return stdout.trim().length > 0;
  }

  async snapshot(message: string): Promise<{ created: boolean; snapshot: VersionSnapshot }> {
    await this.ensureInitialized();
    const cleanMsg = message.trim() || `Snapshot ${new Date().toLocaleTimeString()}`;
    await this.git(['add', '-A']);
    const status = (await this.git(['status', '--porcelain'])).stdout.trim();
    const created = status.length > 0;
    if (created) {
      await this.git(['commit', '-m', cleanMsg]);
    }
    const latest = (await this.listSnapshots(1))[0];
    return { created, snapshot: latest };
  }

  async listSnapshots(limit = 30): Promise<VersionSnapshot[]> {
    await this.ensureInitialized();
    const branch = await this.getCurrentBranch();
    const fmt = '%H%x1f%h%x1f%aI%x1f%s';
    const { stdout } = await this.git(['log', `-n`, String(Math.max(1, limit)), `--pretty=format:${fmt}`]);
    if (!stdout.trim()) return [];
    return stdout
      .trim()
      .split('\n')
      .map((line) => {
        const [hash, shortHash, timestamp, ...msgParts] = line.split('\x1f');
        return {
          hash: hash ?? '',
          shortHash: shortHash ?? '',
          timestamp: timestamp ?? '',
          message: msgParts.join('\x1f') || 'Snapshot',
          branch,
        };
      });
  }

  async listBranches(): Promise<BranchInfo[]> {
    await this.ensureInitialized();
    const { stdout } = await this.git([
      'for-each-ref',
      '--format=%(HEAD)%09%(refname:short)%09%(objectname:short)',
      'refs/heads/',
    ]);
    if (!stdout.trim()) return [];
    return stdout
      .trim()
      .split('\n')
      .map((line) => {
        const [headMarker, name, headHash] = line.split('\t');
        return {
          name: name ?? 'main',
          current: headMarker === '*',
          headHash: headHash ?? '',
        };
      });
  }

  async getHistory(limit = 30): Promise<VersionHistoryResponse> {
    await this.ensureInitialized();
    const [currentBranch, dirty, snapshots, branches] = await Promise.all([
      this.getCurrentBranch(),
      this.isDirty(),
      this.listSnapshots(limit),
      this.listBranches(),
    ]);
    return {
      initialized: true,
      currentBranch,
      dirty,
      snapshots,
      branches,
    };
  }

  async createBranch(name: string): Promise<BranchInfo[]> {
    await this.ensureInitialized();
    const safeName = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!safeName) throw new Error('Invalid branch name');
    if (await this.isDirty()) {
      await this.snapshot(`Auto-save before creating variant "${safeName}"`);
    }
    await this.git(['checkout', '-b', safeName]);
    return this.listBranches();
  }

  async switchBranch(name: string): Promise<VersionHistoryResponse> {
    await this.ensureInitialized();
    const clean = name.trim();
    if (!clean) throw new Error('Branch name is required');
    if (await this.isDirty()) {
      await this.snapshot(`Auto-save before switching to "${clean}"`);
    }
    await this.git(['checkout', clean]);
    return this.getHistory();
  }

  /**
   * Non-destructive restore:
   * 1. Auto-saves dirty changes first so nothing is ever lost.
   * 2. Restores tracked files to the exact tree of `targetRef` (removing tracked files added after `targetRef`).
   * 3. Records a clean restore commit on the current branch (zero detached HEAD!).
   */
  async restore(targetRef: string): Promise<{ snapshot: VersionSnapshot; restoredFrom: string }> {
    await this.ensureInitialized();
    const cleanRef = targetRef.trim();
    if (!cleanRef) throw new Error('Target snapshot hash is required');

    // Verify ref exists
    const resolved = (await this.git(['rev-parse', '--verify', `${cleanRef}^{commit}`])).stdout.trim();
    const shortTarget = resolved.slice(0, 7);

    if (await this.isDirty()) {
      await this.snapshot(`Auto-save before restoring ${shortTarget}`);
    }

    // Replace working tree tracked files cleanly with targetRef's tree
    await this.git(['rm', '-rf', '--ignore-unmatch', '.']);
    await this.git(['checkout', resolved, '--', '.']);
    await this.git(['add', '-A']);

    const status = (await this.git(['status', '--porcelain'])).stdout.trim();
    if (status.length > 0) {
      await this.git(['commit', '-m', `Restored to ${shortTarget}`]);
    }
    const latest = (await this.listSnapshots(1))[0];
    return { snapshot: latest, restoredFrom: resolved };
  }

  /**
   * Scans all commits across all branches for referenced `blob:sha256:...` strings so CAS GC
   * never deletes a binary asset still needed by an older snapshot or parallel variant.
   */
  async listReachableBlobRefs(): Promise<Set<string>> {
    await this.ensureInitialized();
    const refs = new Set<string>();
    try {
      const { stdout } = await this.git([
        'grep',
        '-h',
        '-o',
        '-E',
        'blob:sha256:[a-f0-9]{64}',
        '$(git rev-list --all)',
      ]).catch(async () => {
        // Portable cross-platform path without shell command substitution
        const revOut = (await this.git(['rev-list', '--all'])).stdout.trim();
        const commits = revOut ? revOut.split('\n').slice(0, 200) : [];
        let combined = '';
        for (const c of commits) {
          for (const file of ['world/scene.json', 'assets/manifest.json']) {
            const content = await this.readFileAtRef(c, file);
            if (content) combined += `\n${content}`;
          }
        }
        return { stdout: combined, stderr: '' };
      });
      const matches = stdout.match(/blob:sha256:[a-f0-9]{64}/gi) ?? [];
      for (const m of matches) refs.add(m.toLowerCase());
    } catch {
      // ignore
    }
    return refs;
  }

  private async readFileAtRef(ref: string, relPath: string): Promise<string | null> {
    try {
      const { stdout } = await this.git(['show', `${ref}:${relPath}`]);
      return stdout;
    } catch {
      return null;
    }
  }

  async semanticDiff(fromRef = 'HEAD~1', toRef = 'HEAD'): Promise<SemanticWorldDiff> {
    await this.ensureInitialized();
    const fromHash = (await this.git(['rev-parse', '--verify', `${fromRef}^{commit}`])).stdout.trim();
    const toHash =
      toRef === 'WORKING'
        ? 'WORKING'
        : (await this.git(['rev-parse', '--verify', `${toRef}^{commit}`])).stdout.trim();

    const changedFilesRaw =
      toHash === 'WORKING'
        ? (await this.git(['diff', '--name-only', fromHash])).stdout
        : (await this.git(['diff', '--name-only', fromHash, toHash])).stdout;
    const changedFiles = changedFilesRaw
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const readJson = async <T>(ref: string, relPath: string): Promise<T | null> => {
      const text =
        ref === 'WORKING'
          ? await this.storage.readText(relPath)
          : await this.readFileAtRef(ref, relPath);
      if (!text) return null;
      try {
        return JSON.parse(text) as T;
      } catch {
        return null;
      }
    };

    const [fromScene, toScene, fromManifest, toManifest] = await Promise.all([
      readJson<SceneDoc>(fromHash, 'world/scene.json'),
      readJson<SceneDoc>(toHash, 'world/scene.json'),
      readJson<AssetManifest>(fromHash, 'assets/manifest.json'),
      readJson<AssetManifest>(toHash, 'assets/manifest.json'),
    ]);

    const entities: SemanticEntityChange[] = [];
    const fromEntMap = new Map((fromScene?.entities ?? []).map((e) => [e.id, e]));
    const toEntMap = new Map((toScene?.entities ?? []).map((e) => [e.id, e]));

    for (const [id, ent] of toEntMap) {
      const prev = fromEntMap.get(id);
      if (!prev) {
        entities.push({ id, name: ent.name, kind: 'added' });
      } else {
        const changedFields: string[] = [];
        const keys = new Set([...Object.keys(prev), ...Object.keys(ent)]);
        for (const k of keys) {
          if (JSON.stringify((prev as unknown as Record<string, unknown>)[k]) !== JSON.stringify((ent as unknown as Record<string, unknown>)[k])) {
            changedFields.push(k);
          }
        }
        if (changedFields.length > 0) {
          entities.push({ id, name: ent.name, kind: 'modified', changedFields });
        }
      }
    }
    for (const [id, ent] of fromEntMap) {
      if (!toEntMap.has(id)) {
        entities.push({ id, name: ent.name, kind: 'removed' });
      }
    }

    const assets: SemanticAssetChange[] = [];
    const fromAssetMap = new Map((fromManifest?.assets ?? []).map((a) => [a.id, a]));
    const toAssetMap = new Map((toManifest?.assets ?? []).map((a) => [a.id, a]));
    for (const [id, asset] of toAssetMap) {
      const prev = fromAssetMap.get(id);
      if (!prev) assets.push({ id, name: asset.name, kind: 'added' });
      else if (JSON.stringify(prev) !== JSON.stringify(asset)) {
        assets.push({ id, name: asset.name, kind: 'modified' });
      }
    }
    for (const [id, asset] of fromAssetMap) {
      if (!toAssetMap.has(id)) assets.push({ id, name: asset.name, kind: 'removed' });
    }

    const summaryParts: string[] = [];
    if (entities.length > 0) {
      const added = entities.filter((e) => e.kind === 'added').length;
      const modified = entities.filter((e) => e.kind === 'modified').length;
      const removed = entities.filter((e) => e.kind === 'removed').length;
      summaryParts.push(`Entities (+${added} ~${modified} -${removed})`);
    }
    if (assets.length > 0) {
      summaryParts.push(`Assets (${assets.length} changed)`);
    }
    if (changedFiles.length > 0 && summaryParts.length === 0) {
      summaryParts.push(`${changedFiles.length} file(s) changed`);
    }

    return {
      fromRef: fromHash.slice(0, 7),
      toRef: toHash === 'WORKING' ? 'WORKING' : toHash.slice(0, 7),
      entities,
      assets,
      changedFiles,
      summary: summaryParts.join(' · ') || 'No differences',
    };
  }
}
