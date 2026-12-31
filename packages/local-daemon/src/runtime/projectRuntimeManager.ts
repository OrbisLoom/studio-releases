import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { ProjectRuntimeConfig, RuntimeBuildResult, RuntimeServerStatus } from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '127.0.0.1');
  });
}

/**
 * Computes a deterministic dedicated localhost port (5400..5899) per project path.
 * Why: Browser `window.localStorage` (game saves!) is strictly partitioned by `(protocol, host, port)`.
 * Avoiding common manual CLI ports (`5173..5175`, `5195`) and pinning a stable per-project port ensures
 * game saves inside Studio are NEVER lost across Studio restarts or concurrent terminal dev servers!
 */
function computeDedicatedStudioPort(rootPath: string): number {
  const digest = crypto.createHash('sha1').update(path.resolve(rootPath).toLowerCase()).digest();
  const bucket = digest.readUInt16BE(0) % 500;
  return 5400 + bucket;
}
async function pickFreePort(preferred = 5215): Promise<number> {
  for (let p = preferred; p < preferred + 30; p++) {
    if (await isPortFree(p)) return p;
  }
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : preferred;
      srv.close(() => resolve(port));
    });
  });
}

function normalizeEntryPath(raw?: string): string {
  const s = (raw ?? '/').trim();
  if (!s) return '/';
  return s.startsWith('/') ? s : `/${s}`;
}

/**
 * Manages an external `vite-app` project runtime dev server (100% game-agnostic).
 * Lets full multi-hundred-file Vertecs/Vite games run natively inside OrbisLoom Studio Play Mode.
 */
export class ProjectRuntimeManager {
  private child: ChildProcess | null = null;
  private reusedPort = false;
  private activeProjectId: string | null = null;
  private activePort: number | null = null;
  private activeEntryPath = '/';
  private startingPromise: Promise<RuntimeServerStatus> | null = null;
  private logs: string[] = [];
  private lastError: string | undefined;
  private buildingPromise: Promise<RuntimeBuildResult> | null = null;
  private lastBuild: RuntimeBuildResult | null = null;

  constructor(private readonly storage: NodeFsStorage) {}

  private pushLog(line: string): void {
    const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim();
    if (!clean) return;
    this.logs.push(clean);
    if (this.logs.length > 80) this.logs.splice(0, this.logs.length - 80);
  }

  private async resolveActiveRuntime(): Promise<{
    projectId: string;
    rootPath: string;
    config: ProjectRuntimeConfig;
  } | null> {
    const active = await this.storage.getActiveProject();
    if (!active) return null;
    const rawRuntime =
      active.doc.runtime ??
      (active.doc.sections?.runtime as ProjectRuntimeConfig | undefined);
    const config: ProjectRuntimeConfig =
      rawRuntime && rawRuntime.kind === 'vite-app'
        ? rawRuntime
        : { kind: 'studio-slots' };
    return {
      projectId: active.summary.id,
      rootPath: active.summary.rootPath,
      config,
    };
  }

  async getStatus(): Promise<RuntimeServerStatus> {
    const active = await this.storage.getActiveProject();
    const info = await this.resolveActiveRuntime();
    if (!info || info.config.kind !== 'vite-app') {
      const isCompanion = active?.doc.workspaceMode === 'companion-repo';
      const suggestedRepos =
        isCompanion && info?.rootPath ? this.storage.discoverNearbyPlayableRepos(info.rootPath) : undefined;
      return {
        kind: 'studio-slots',
        running: false,
        starting: false,
        url: null,
        entryUrl: null,
        port: null,
        projectId: info?.projectId ?? null,
        logs: [],
        ...(isCompanion
          ? {
              error:
                '当前关联目录是基础代码库（未检测到可运行的 index.html 游戏入口），请切换至具体游戏工程目录。',
            }
          : {}),
        ...(suggestedRepos && suggestedRepos.length > 0 ? { suggestedRepos } : {}),
      };
    }

    const childAlive = Boolean(this.child && !this.child.killed && this.child.exitCode === null);
    const running = Boolean(
      (childAlive || this.reusedPort) &&
        this.activeProjectId === info.projectId &&
        this.activePort !== null &&
        !this.lastError,
    );
    const url = running && this.activePort ? `http://127.0.0.1:${this.activePort}` : null;
    const entryUrl = url ? `${url}${this.activeEntryPath}` : null;
    const suggestedRepos = this.lastError ? this.storage.discoverNearbyPlayableRepos(info.rootPath) : undefined;
    return {
      kind: 'vite-app',
      running,
      starting: Boolean(this.startingPromise),
      url,
      entryUrl,
      port: running ? this.activePort : null,
      projectId: info.projectId,
      logs: [...this.logs],
      ...(this.lastError ? { error: this.lastError } : {}),
      ...(suggestedRepos && suggestedRepos.length > 0 ? { suggestedRepos } : {}),
    };
  }

  async start(): Promise<RuntimeServerStatus> {
    const info = await this.resolveActiveRuntime();
    if (!info || info.config.kind !== 'vite-app') {
      return this.getStatus();
    }

    // Already running for the active project
    const childAlive = Boolean(this.child && !this.child.killed && this.child.exitCode === null);
    if (
      (childAlive || this.reusedPort) &&
      this.activeProjectId === info.projectId &&
      this.activePort !== null
    ) {
      if (this.reusedPort) {
        const stillUp = await fetch(`http://127.0.0.1:${this.activePort}${this.activeEntryPath}`, {
          signal: AbortSignal.timeout(1200),
        })
          .then((r) => r.ok)
          .catch(() => false);
        if (stillUp) return this.getStatus();
        this.reusedPort = false;
      } else {
        return this.getStatus();
      }
    }

    if (this.startingPromise) {
      return this.startingPromise;
    }

    this.startingPromise = (async () => {
      await this.stop();
      this.logs = [];
      this.lastError = undefined;

      const entryPath = normalizeEntryPath(info.config.entryPath ?? '/');
      const dedicatedPort = computeDedicatedStudioPort(info.rootPath);

      // Preserve the exact same `http://127.0.0.1:<dedicatedPort>` Origin so `localStorage` saves NEVER drift!
      // If a previous Studio Vite instance is still serving this exact port (e.g. across a daemon hot-reload), reuse it in 0ms.
      if (!(await isPortFree(dedicatedPort))) {
        const probeUrl = `http://127.0.0.1:${dedicatedPort}${entryPath}`;
        const reusable = await fetch(probeUrl, { signal: AbortSignal.timeout(1200) })
          .then((r) => r.ok)
          .catch(() => false);
        if (reusable) {
          this.reusedPort = true;
          this.activeProjectId = info.projectId;
          this.activePort = dedicatedPort;
          this.activeEntryPath = entryPath;
          this.pushLog(`[runtime] Reusing stable dedicated origin http://127.0.0.1:${dedicatedPort} (preserves localStorage saves)`);
          return this.getStatus();
        }
      }

      const port = (await isPortFree(dedicatedPort))
        ? dedicatedPort
        : await pickFreePort(dedicatedPort + 1);
      const cmdTemplate =
        info.config.devCommand?.trim() ||
        'npx vite --host 127.0.0.1 --port {port} --strictPort';
      const cmdLine = cmdTemplate.replace(/\{port\}/g, String(port));

      this.pushLog(`[runtime] Starting in ${info.rootPath}: ${cmdLine}`);
      const child = spawn(cmdLine, {
        cwd: info.rootPath,
        shell: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          FORCE_COLOR: '0',
          NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=8192',
        },
      });

      this.child = child;
      this.activeProjectId = info.projectId;
      this.activePort = port;
      this.activeEntryPath = entryPath;

      child.stdout?.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split(/\r?\n/)) {
          this.pushLog(line);
        }
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split(/\r?\n/)) {
          this.pushLog(line);
        }
      });
      child.on('exit', (code) => {
        this.pushLog(`[runtime] Exited with code ${code ?? 'null'}`);
        if (this.child === child) {
          this.child = null;
          this.activePort = null;
        }
      });

      const targetUrl = `http://127.0.0.1:${port}${entryPath}`;
      const deadline = Date.now() + 30_000;
      let ready = false;
      let consecutive404 = 0;
      while (Date.now() < deadline) {
        if (!this.child || this.child.exitCode !== null) {
          this.lastError = `开发服务器提前退出 (code ${child.exitCode ?? 'unknown'}): ${this.logs.slice(-4).join(' | ')}`;
          break;
        }
        try {
          const res = await fetch(targetUrl, { signal: AbortSignal.timeout(1500) });
          if (res.ok) {
            ready = true;
            break;
          }
          if (res.status === 404) {
            consecutive404 += 1;
            if (consecutive404 >= 4) {
              this.lastError = `入口地址 ${targetUrl} 返回 HTTP 404，当前目录未找到可运行的游戏入口页面 (index.html)。`;
              await this.stop();
              break;
            }
          }
        } catch {
          // still booting
        }
        await new Promise((r) => setTimeout(r, 350));
      }

      if (!ready && !this.lastError) {
        this.lastError = `等待游戏运行环境响应超时 (${targetUrl})`;
      }
      return this.getStatus();
    })().finally(() => {
      this.startingPromise = null;
    });

    return this.startingPromise;
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.reusedPort = false;
    this.activePort = null;
    this.activeProjectId = null;
    if (!child || !child.pid) return;

    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
        killer.on('close', () => resolve());
        killer.on('error', () => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        });
      });
    } else {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  }

  async resolveBuiltOutDir(): Promise<{ absOutDir: string; entryPath: string } | null> {
    const info = await this.resolveActiveRuntime();
    if (!info || info.config.kind !== 'vite-app') return null;
    const relOut = (info.config.buildOutDir || 'dist').replace(/\\/g, '/').replace(/^\/+/, '');
    const absRoot = path.resolve(info.rootPath);
    const absOutDir = path.resolve(absRoot, relOut);
    if (absOutDir !== absRoot && !absOutDir.startsWith(absRoot + path.sep)) return null;
    return { absOutDir, entryPath: normalizeEntryPath(info.config.entryPath ?? '/') };
  }

  async getBuildStatus(baseUrl: string): Promise<RuntimeBuildResult> {
    const info = await this.resolveActiveRuntime();
    if (!info || info.config.kind !== 'vite-app') {
      return {
        ok: false,
        building: false,
        projectId: info?.projectId ?? null,
        outDir: null,
        durationMs: 0,
        fileCount: 0,
        totalBytes: 0,
        previewUrl: null,
        builtAt: null,
        logs: [],
      };
    }
    if (this.lastBuild && this.lastBuild.projectId === info.projectId) {
      return { ...this.lastBuild, building: Boolean(this.buildingPromise) };
    }
    // Check if an existing built output already lives on disk
    const resolved = await this.resolveBuiltOutDir();
    if (resolved) {
      const stats = await this.measureOutputDir(resolved.absOutDir).catch(() => null);
      if (stats && stats.fileCount > 0) {
        return {
          ok: true,
          building: Boolean(this.buildingPromise),
          projectId: info.projectId,
          outDir: info.config.buildOutDir || 'dist',
          durationMs: 0,
          fileCount: stats.fileCount,
          totalBytes: stats.totalBytes,
          previewUrl: `${baseUrl}/built-game${resolved.entryPath}`,
          builtAt: stats.latestMtimeIso,
          logs: [],
        };
      }
    }
    return {
      ok: false,
      building: Boolean(this.buildingPromise),
      projectId: info.projectId,
      outDir: info.config.buildOutDir || 'dist',
      durationMs: 0,
      fileCount: 0,
      totalBytes: 0,
      previewUrl: null,
      builtAt: null,
      logs: [],
    };
  }

  private async measureOutputDir(absDir: string): Promise<{ fileCount: number; totalBytes: number; latestMtimeIso: string | null }> {
    let fileCount = 0;
    let totalBytes = 0;
    let latestMs = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 8) return;
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          await walk(full, depth + 1);
        } else if (e.isFile()) {
          try {
            const st = await fsp.stat(full);
            fileCount++;
            totalBytes += st.size;
            if (st.mtimeMs > latestMs) latestMs = st.mtimeMs;
          } catch {
            // ignore
          }
        }
      }
    };
    await walk(absDir, 0);
    return {
      fileCount,
      totalBytes,
      latestMtimeIso: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    };
  }

  async build(baseUrl: string): Promise<RuntimeBuildResult> {
    const info = await this.resolveActiveRuntime();
    if (!info || info.config.kind !== 'vite-app') {
      return {
        ok: false,
        building: false,
        projectId: info?.projectId ?? null,
        outDir: null,
        durationMs: 0,
        fileCount: 0,
        totalBytes: 0,
        previewUrl: null,
        builtAt: null,
        logs: [],
        error: 'Active project does not configure a vite-app runtime build.',
      };
    }

    if (this.buildingPromise) {
      return this.buildingPromise;
    }

    const startedAt = Date.now();
    const relOut = info.config.buildOutDir || 'dist';
    const entryPath = normalizeEntryPath(info.config.entryPath ?? '/');
    const buildCmd =
      info.config.buildCommand?.trim() ||
      'npx vite build';

    this.buildingPromise = (async () => {
      const buildLogs: string[] = [];
      const pushBuildLog = (chunk: Buffer) => {
        for (const raw of chunk.toString('utf8').split(/\r?\n/)) {
          const clean = raw.replace(/\x1b\[[0-9;]*m/g, '').trim();
          if (clean) {
            buildLogs.push(clean);
            if (buildLogs.length > 100) buildLogs.splice(0, buildLogs.length - 100);
          }
        }
      };

      buildLogs.push(`[build] Running in ${info.rootPath}: ${buildCmd}`);
      const exitCode = await new Promise<number>((resolve) => {
        const proc = spawn(buildCmd, {
          cwd: info.rootPath,
          shell: true,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            FORCE_COLOR: '0',
            SANDBOX_BASE: '/built-game/',
            PLAY_ONLY_BUILD: '1',
          },
        });
        proc.stdout?.on('data', pushBuildLog);
        proc.stderr?.on('data', pushBuildLog);
        proc.on('close', (code) => resolve(code ?? 1));
        proc.on('error', (err) => {
          buildLogs.push(`[build] Spawn error: ${err.message}`);
          resolve(1);
        });
      });

      const absOutDir = path.resolve(info.rootPath, relOut);
      // Copy latest Studio-authored world JSON manifests directly into the standalone production bundle!
      if (exitCode === 0) {
        const targetWorldDir = path.join(absOutDir, 'world');
        await fsp.mkdir(targetWorldDir, { recursive: true }).catch(() => {});
        for (const fname of ['gameplay-config.json', 'showcase-overrides.json', 'menu-camp.manifest.json']) {
          const srcFile = path.join(info.rootPath, 'world', fname);
          try {
            await fsp.copyFile(srcFile, path.join(targetWorldDir, fname));
          } catch {
            // optional file
          }
        }
      }

      const stats = exitCode === 0
        ? await this.measureOutputDir(absOutDir).catch(() => ({ fileCount: 0, totalBytes: 0, latestMtimeIso: null }))
        : { fileCount: 0, totalBytes: 0, latestMtimeIso: null };

      const result: RuntimeBuildResult = {
        ok: exitCode === 0 && stats.fileCount > 0,
        building: false,
        projectId: info.projectId,
        outDir: relOut,
        durationMs: Date.now() - startedAt,
        fileCount: stats.fileCount,
        totalBytes: stats.totalBytes,
        previewUrl: exitCode === 0 ? `${baseUrl}/built-game${entryPath}` : null,
        builtAt: new Date().toISOString(),
        logs: buildLogs,
        ...(exitCode !== 0 ? { error: buildLogs.slice(-5).join(' | ') || `Build failed (exit ${exitCode})` } : {}),
      };
      this.lastBuild = result;
      return result;
    })().finally(() => {
      this.buildingPromise = null;
    });

    return this.buildingPromise;
  }
}
