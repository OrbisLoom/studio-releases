import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../..');
const desktopDir = path.resolve(__dirname, '..');
const daemonDir = path.resolve(rootDir, 'packages/local-daemon');
const studioAppDir = path.resolve(rootDir, 'packages/studio-app');

const rootRequire = createRequire(path.join(rootDir, 'package.json'));
const studioAppRequire = createRequire(path.join(studioAppDir, 'package.json'));

function probeLocalHttp(host, port, reqPath = '/') {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: reqPath, timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function isTcpPortFree(host, port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

async function waitForLocalPort(host, port, timeoutMs = 25000, reqPath = '/') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await probeLocalHttp(host, port, reqPath)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for http://${host}:${port}${reqPath}`);
}

const isWin = process.platform === 'win32';
function runCmd(cmd, args, opts = {}) {
  if (isWin) {
    return spawn('cmd.exe', ['/d', '/s', '/c', cmd, ...args], {
      stdio: 'inherit',
      ...opts,
    });
  }
  return spawn(cmd, args, { stdio: 'inherit', ...opts });
}

function killTree(proc) {
  if (!proc?.pid) return;
  try {
    if (isWin) {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

console.log('[desktop-dev] Building protocol & desktop shell...');
await new Promise((resolve, reject) => {
  const p = runCmd(
    'pnpm',
    ['--filter', '@orbisloom/studio-protocol', '--filter', '@orbisloom/studio-desktop', 'build'],
    { cwd: rootDir },
  );
  p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Build failed: ${code}`))));
});

// 1. Start Studio Daemon directly via `node --import tsx` (no intermediate cmd.exe / tsx supervisor wrapper!)
const daemonPort = Number(process.env.ORBIS_STUDIO_PORT ?? 18420);
const devToken = process.env.ORBIS_STUDIO_TOKEN || crypto.randomBytes(24).toString('hex');
let daemonProc = null;
let externalDaemonUrl = null;

if (await isTcpPortFree('127.0.0.1', daemonPort)) {
  console.log(`[desktop-dev] Starting Studio Daemon on http://127.0.0.1:${daemonPort} ...`);
  const tsxEntryUrl = new URL(`file:///${rootRequire.resolve('tsx').replace(/\\/g, '/')}`).href;
  daemonProc = spawn(process.execPath, ['--import', tsxEntryUrl, 'src/cli.ts'], {
    cwd: daemonDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ORBIS_STUDIO_PORT: String(daemonPort),
      ORBIS_STUDIO_TOKEN: devToken,
    },
  });
  await waitForLocalPort('127.0.0.1', daemonPort, 25000, '/api/info');
  externalDaemonUrl = `http://127.0.0.1:${daemonPort}`;
} else {
  console.log(`[desktop-dev] Port ${daemonPort} already in use; falling back to embedded daemon.`);
}

// 2. Start or reuse Vite HMR server directly via `node vite.js` (no extra cmd.exe / pnpm wrapper!)
let viteProc = null;
const alreadyRunning = await probeLocalHttp('127.0.0.1', 5195);
if (alreadyRunning) {
  console.log('[desktop-dev] Reusing running Vite HMR server at http://127.0.0.1:5195');
} else {
  console.log('[desktop-dev] Starting Studio App Vite HMR server on http://127.0.0.1:5195 ...');
  const viteCli = path.join(path.dirname(studioAppRequire.resolve('vite/package.json')), 'bin/vite.js');
  viteProc = spawn(process.execPath, [viteCli, '--host', '127.0.0.1', '--port', '5195', '--strictPort'], {
    cwd: studioAppDir,
    stdio: 'inherit',
  });
  await waitForLocalPort('127.0.0.1', 5195);
}

// 3. Launch Electron window directly
console.log('[desktop-dev] Launching OrbisLoom Studio Electron window...');
const directExe = path.resolve(desktopDir, 'node_modules/electron/dist/electron.exe');
const elecEnv = {
  ...process.env,
  ORBIS_APP_URL: 'http://127.0.0.1:5195',
  ...(externalDaemonUrl
    ? {
        ORBIS_EXTERNAL_DAEMON_URL: externalDaemonUrl,
        ORBIS_STUDIO_TOKEN: devToken,
      }
    : {}),
};

const elecProc =
  isWin && fs.existsSync(directExe)
    ? spawn(directExe, ['.'], { cwd: desktopDir, stdio: 'inherit', env: elecEnv })
    : runCmd(path.resolve(desktopDir, 'node_modules/.bin', isWin ? 'electron.cmd' : 'electron'), ['.'], {
        cwd: desktopDir,
        env: elecEnv,
      });

let cleaned = false;
const cleanup = async () => {
  if (cleaned) return;
  cleaned = true;
  if (externalDaemonUrl) {
    await fetch(`${externalDaemonUrl}/api/runtime/stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devToken}` },
      signal: AbortSignal.timeout(1200),
    }).catch(() => {});
  }
  if (daemonProc) killTree(daemonProc);
  if (viteProc) killTree(viteProc);
  killTree(elecProc);
};

elecProc.on('exit', () => {
  void cleanup().finally(() => process.exit(0));
});
process.on('SIGINT', () => {
  void cleanup().finally(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void cleanup().finally(() => process.exit(0));
});
process.on('SIGHUP', () => {
  void cleanup().finally(() => process.exit(0));
});
