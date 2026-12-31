#!/usr/bin/env node
/**
 * OrbisLoom Studio — Zero-Electron Headless & Bring-Your-Own-Browser Launcher.
 *
 * Downloads and SHA-256 verifies the compact (~1.1 MB) self-contained Studio runtime
 * (`daemon.mjs` + `renderer/` SPA + `orbisloom-mcp.mjs`) from Cloudflare R2,
 * boots the local HTTP + WebSocket + MCP daemon, and opens Studio in your own browser
 * (or runs pure headless with `--headless`).
 *
 * Usage:
 *   npx github:OrbisLoom/studio-releases [options]
 *   orbis-studio [--headless] [--no-open] [--port 18420] [--lan] [--token <secret>] [--update]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PKG_ROOT = path.resolve(__dirname, '..');

const DEFAULT_MANIFEST_URL =
  process.env.ORBIS_OTA_MANIFEST_URL?.trim() ||
  'https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/studio-payload-latest.json';
const ORBIS_HOME = process.env.ORBIS_HOME?.trim()
  ? path.resolve(process.env.ORBIS_HOME.trim())
  : path.join(os.homedir(), '.orbisloom');
const RUNTIME_CACHE_DIR = path.join(ORBIS_HOME, 'cli-runtime');
const ACTIVE_PTR_FILE = path.join(RUNTIME_CACHE_DIR, 'active.json');

function parseArgs(argv) {
  const opts = {
    headless: false,
    noOpen: false,
    port: 18420,
    bindHost: '127.0.0.1',
    token: process.env.ORBIS_STUDIO_TOKEN?.trim() || '',
    forceUpdate: false,
    offline: false,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--headless') {
      opts.headless = true;
      opts.noOpen = true;
    } else if (a === '--no-open') {
      opts.noOpen = true;
    } else if (a === '--lan') {
      opts.bindHost = '0.0.0.0';
    } else if (a === '--update' || a === '--force-update') {
      opts.forceUpdate = true;
    } else if (a === '--offline') {
      opts.offline = true;
    } else if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '-v' || a === '--version') {
      opts.version = true;
    } else if (a === '--port' && argv[i + 1]) {
      opts.port = Number(argv[++i]) || 18420;
    } else if (a.startsWith('--port=')) {
      opts.port = Number(a.slice('--port='.length)) || 18420;
    } else if (a === '--host' && argv[i + 1]) {
      opts.bindHost = argv[++i];
    } else if (a.startsWith('--host=')) {
      opts.bindHost = a.slice('--host='.length);
    } else if (a === '--token' && argv[i + 1]) {
      opts.token = argv[++i];
    } else if (a.startsWith('--token=')) {
      opts.token = a.slice('--token='.length);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
OrbisLoom Studio — Headless & Browser-Mode Launcher

Usage:
  npx github:OrbisLoom/studio-releases [options]
  orbis-studio [options]

Options:
  --headless          Run daemon + MCP server only (do not open a browser)
  --no-open           Serve the Web UI but do not auto-open a browser tab
  --port <port>       HTTP / WebSocket / MCP port (default: 18420)
  --host <ip>         Bind host interface (default: 127.0.0.1)
  --lan               Bind 0.0.0.0 for LAN / Tailscale multi-user access
  --token <secret>    Explicit session token (default: random per run)
  --update            Force check & refresh runtime from Cloudflare R2
  --offline           Use cached runtime without checking for updates
  -v, --version       Print installed runtime version
  -h, --help          Show this help
`);
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractTarGzToDir(tarGzBuf, destDir) {
  const tarBuf = zlib.gunzipSync(tarGzBuf);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  const absDest = path.resolve(destDir);

  let offset = 0;
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    offset += 512;
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const relPath = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;
    const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8);
    const typeFlag = String.fromCharCode(header[156] || 48);

    const fileData = tarBuf.subarray(offset, offset + size);
    const padded = Math.ceil(size / 512) * 512;
    offset += padded;

    if (!relPath || relPath.includes('..') || path.isAbsolute(relPath)) continue;
    const targetPath = path.resolve(absDest, ...relPath.split('/'));
    if (!targetPath.startsWith(absDest + path.sep)) continue;

    if (typeFlag === '5') {
      fs.mkdirSync(targetPath, { recursive: true });
    } else if (typeFlag === '0' || typeFlag === '\0') {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, fileData);
    }
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function readCachedRuntime() {
  try {
    const ptr = JSON.parse(fs.readFileSync(ACTIVE_PTR_FILE, 'utf8'));
    if (ptr?.version && ptr?.dir && fs.existsSync(path.join(ptr.dir, 'daemon.mjs'))) {
      return ptr;
    }
  } catch {
    // no cache yet
  }
  return null;
}

async function ensureRuntime({ forceUpdate, offline }) {
  const cached = readCachedRuntime();
  if (offline && cached) {
    return cached;
  }

  let manifest = null;
  try {
    manifest = await fetchJsonWithTimeout(DEFAULT_MANIFEST_URL, cached ? 4000 : 12000);
  } catch (err) {
    if (cached) {
      console.warn(`[orbis-studio] Update check skipped (${err?.message || err}); using cached v${cached.version}`);
      return cached;
    }
    throw new Error(`Unable to fetch Studio runtime manifest from ${DEFAULT_MANIFEST_URL}: ${err?.message || err}`);
  }

  const version = String(manifest.version || '').trim();
  const downloadUrl = String(manifest.downloadUrl || '').trim();
  const expectedSha = String(manifest.sha256 || '').trim().toLowerCase();
  if (!version || !downloadUrl || !expectedSha) {
    throw new Error('Invalid Studio runtime manifest received.');
  }

  if (!forceUpdate && cached && cached.version === version && cached.sha256 === expectedSha) {
    return cached;
  }

  console.log(`[orbis-studio] Downloading OrbisLoom Studio v${version} runtime (~1.1 MB)...`);
  const res = await fetch(downloadUrl);
  if (!res.ok) {
    throw new Error(`Failed to download ${downloadUrl}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const actualSha = sha256Hex(buf);
  if (actualSha !== expectedSha) {
    throw new Error(`SHA-256 mismatch for v${version}: expected ${expectedSha}, got ${actualSha}`);
  }

  const versionDir = path.join(RUNTIME_CACHE_DIR, `v${version}`);
  const stagingDir = `${versionDir}.staging-${process.pid}`;
  extractTarGzToDir(buf, stagingDir);

  // Verify inner runtime-manifest.json per-file hashes
  const innerManifestPath = path.join(stagingDir, 'runtime-manifest.json');
  if (fs.existsSync(innerManifestPath)) {
    const inner = JSON.parse(fs.readFileSync(innerManifestPath, 'utf8'));
    for (const [rel, hex] of Object.entries(inner.files || {})) {
      const fPath = path.join(stagingDir, ...rel.split('/'));
      if (!fs.existsSync(fPath) || sha256Hex(fs.readFileSync(fPath)) !== String(hex).toLowerCase()) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        throw new Error(`Integrity check failed for extracted file: ${rel}`);
      }
    }
  }

  fs.rmSync(versionDir, { recursive: true, force: true });
  fs.renameSync(stagingDir, versionDir);

  // Sync permanent MCP stdio proxy to ~/.orbisloom/bin/orbisloom-mcp.mjs
  const mcpSrc = path.join(versionDir, 'orbisloom-mcp.mjs');
  if (fs.existsSync(mcpSrc)) {
    const binDir = path.join(ORBIS_HOME, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(mcpSrc, path.join(binDir, 'orbisloom-mcp.mjs'));
  }

  const ptr = {
    version,
    sha256: actualSha,
    dir: versionDir,
    updatedAt: new Date().toISOString(),
  };
  await fsp.mkdir(RUNTIME_CACHE_DIR, { recursive: true });
  await fsp.writeFile(ACTIVE_PTR_FILE, `${JSON.stringify(ptr, null, 2)}\n`, 'utf8');
  console.log(`[orbis-studio] Verified & installed v${version} (${(buf.length / 1048576).toFixed(2)} MB)`);
  return ptr;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // non-fatal
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (opts.version) {
    const cached = readCachedRuntime();
    console.log(cached ? `OrbisLoom Studio CLI (runtime v${cached.version})` : 'OrbisLoom Studio CLI (runtime not yet downloaded)');
    process.exit(0);
  }

  const runtime = await ensureRuntime({ forceUpdate: opts.forceUpdate, offline: opts.offline });

  // Link CLI package node_modules (e.g. optional esbuild) into cached runtime so ESM `import('esbuild')` resolves cleanly
  const cliNodeModules = path.join(CLI_PKG_ROOT, 'node_modules');
  const runtimeNodeModules = path.join(runtime.dir, 'node_modules');
  if (fs.existsSync(cliNodeModules) && !fs.existsSync(runtimeNodeModules)) {
    try {
      fs.symlinkSync(cliNodeModules, runtimeNodeModules, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      // non-fatal: daemon degrades cleanly if esbuild is unavailable
    }
  }

  const daemonModule = await import(pathToFileURL(path.join(runtime.dir, 'daemon.mjs')).href);
  if (typeof daemonModule.startLocalDaemon !== 'function') {
    throw new Error('Runtime daemon.mjs does not export startLocalDaemon()');
  }

  const sessionToken = opts.token || crypto.randomBytes(24).toString('hex');
  const staticDir = opts.headless ? undefined : path.join(runtime.dir, 'renderer');

  const handle = await daemonModule.startLocalDaemon({
    port: opts.port,
    bindHost: opts.bindHost,
    homeDir: ORBIS_HOME,
    sessionToken,
    ...(staticDir && fs.existsSync(staticDir) ? { staticDir } : {}),
  });

  const browserUrl = `${handle.baseUrl}/?token=${encodeURIComponent(handle.sessionToken)}`;
  console.log('');
  console.log(`  OrbisLoom Studio v${runtime.version} (${opts.headless ? 'Headless MCP Daemon' : 'Browser Mode'})`);
  console.log('  ──────────────────────────────────────────────────────────');
  if (!opts.headless) {
    console.log(`  Web UI  : ${browserUrl}`);
  }
  console.log(`  MCP     : ${handle.mcpHttpUrl}`);
  console.log(`  Connect : claude mcp add --transport http orbisloom-studio ${handle.mcpHttpUrl}`);
  console.log('  Press Ctrl+C to stop.');
  console.log('');

  if (!opts.noOpen && !opts.headless) {
    openBrowser(browserUrl);
  }

  const shutdown = async () => {
    console.log('\n[orbis-studio] Shutting down...');
    await handle.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('\n[orbis-studio] Fatal:', err?.message || err);
  process.exit(1);
});
