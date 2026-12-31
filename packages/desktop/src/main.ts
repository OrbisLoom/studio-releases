import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  shell,
} from 'electron';
import type { LocalDaemonHandle, LocalDaemonOptions } from '@orbisloom/studio-daemon';
import { PayloadOtaStore, type ResolvedBootRuntime } from './updater/payloadOta.js';
import { StudioUpdateManager, type DesktopUpdateState } from './updater/updateManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type DesktopPlatform = 'darwin' | 'win32' | 'linux';
type ThemeMode = 'dark' | 'light' | 'system';

interface PersistedWindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
  theme?: ThemeMode;
}

interface DesktopWindowStateSnapshot {
  platform: DesktopPlatform;
  frameMode: 'custom' | 'native';
  maximized: boolean;
  fullScreen: boolean;
  focused: boolean;
}

const PLATFORM: DesktopPlatform =
  process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux'
    ? process.platform
    : 'linux';

if (PLATFORM === 'win32') {
  app.setAppUserModelId('com.orbisloom.studio');
}

// Cap Chromium GPU shader/disk cache & spare renderer bloat while keeping full WebGL2/WebGPU hot residency
app.commandLine.appendSwitch('disk-cache-size', String(32 * 1024 * 1024));
app.commandLine.appendSwitch('gpu-program-cache-size-kb', '16384');
app.commandLine.appendSwitch('renderer-process-limit', '4');

const ORBIS_HOME = path.join(os.homedir(), '.orbisloom');
const PERMANENT_MCP_BIN = path.join(ORBIS_HOME, 'bin', 'orbisloom-mcp.mjs');
const NATIVE_FRAME = process.env.ORBIS_NATIVE_FRAME === '1';
const FRAME_MODE: 'custom' | 'native' = NATIVE_FRAME ? 'native' : 'custom';
const STATE_PATH = path.join(ORBIS_HOME, 'window-state.json');

// Optional embedded Ed25519 public key (injected at release build time via ORBIS_OTA_PUBLIC_KEY)
const EMBEDDED_OTA_PUBLIC_KEY = process.env.ORBIS_OTA_PUBLIC_KEY?.trim() || null;

const BG_DARK = '#0b0c10';
const BG_LIGHT = '#e9ebef';

let daemon: LocalDaemonHandle | null = null;
let activeRuntime: ResolvedBootRuntime | null = null;
let updateManager: StudioUpdateManager | null = null;
const externalDaemonUrl = process.env.ORBIS_EXTERNAL_DAEMON_URL?.trim() || null;
const externalDaemonToken = process.env.ORBIS_STUDIO_TOKEN?.trim() || null;
let mainWindow: BrowserWindow | null = null;
let ipcRegistered = false;
let persistedState: PersistedWindowState = { width: 1460, height: 920, maximized: false, theme: 'dark' };
let saveTimer: NodeJS.Timeout | null = null;

const otaStore = new PayloadOtaStore({
  orbisHomeDir: ORBIS_HOME,
  publicKeyPem: EMBEDDED_OTA_PUBLIC_KEY,
  requireSignature: Boolean(EMBEDDED_OTA_PUBLIC_KEY),
});

function resolveThemeBg(theme: ThemeMode | undefined): string {
  if (theme === 'light') return BG_LIGHT;
  if (theme === 'dark') return BG_DARK;
  return nativeTheme.shouldUseDarkColors ? BG_DARK : BG_LIGHT;
}

function loadWindowState(): PersistedWindowState {
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedWindowState>;
    const width = typeof parsed.width === 'number' && parsed.width >= 1080 ? Math.round(parsed.width) : 1460;
    const height = typeof parsed.height === 'number' && parsed.height >= 680 ? Math.round(parsed.height) : 920;
    const state: PersistedWindowState = {
      width,
      height,
      maximized: Boolean(parsed.maximized),
      theme: parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system' ? parsed.theme : 'dark',
    };

    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const visibleOnAnyDisplay = screen.getAllDisplays().some((d) => {
        const wa = d.workArea;
        return (
          parsed.x! + width > wa.x + 80 &&
          parsed.x! < wa.x + wa.width - 80 &&
          parsed.y! + 60 > wa.y &&
          parsed.y! < wa.y + wa.height - 60
        );
      });
      if (visibleOnAnyDisplay) {
        state.x = Math.round(parsed.x);
        state.y = Math.round(parsed.y);
      }
    }
    return state;
  } catch {
    return { width: 1460, height: 920, maximized: false, theme: 'dark' };
  }
}

function scheduleSaveWindowState(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void (async () => {
      try {
        await fsp.mkdir(path.dirname(STATE_PATH), { recursive: true });
        await fsp.writeFile(STATE_PATH, JSON.stringify(persistedState, null, 2), 'utf8');
      } catch {
        // non-fatal
      }
    })();
  }, 240);
}

function getWindowStateSnapshot(win: BrowserWindow | null): DesktopWindowStateSnapshot {
  return {
    platform: PLATFORM,
    frameMode: FRAME_MODE,
    maximized: win ? win.isMaximized() : false,
    fullScreen: win ? win.isFullScreen() : false,
    focused: win ? win.isFocused() : true,
  };
}

function broadcastWindowState(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('orbis:windowStateChanged', getWindowStateSnapshot(win));
}

function broadcastUpdateState(state: DesktopUpdateState): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('orbis:updateStateChanged', state);
}

function configureApplicationMenu(): void {
  if (PLATFORM === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: app.name || 'OrbisLoom Studio',
        submenu: [
          { role: 'about' },
          {
            label: '检查更新…',
            click: () => {
              void updateManager?.checkForUpdates({ silent: false });
            },
          },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

function resolveBuiltinRuntimeDir(): string | null {
  const candidates = [
    path.resolve(__dirname, 'runtime'),
    path.resolve(__dirname, '../dist-runtime'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'daemon.mjs')) && fs.existsSync(path.join(dir, 'renderer', 'index.html'))) {
      return dir;
    }
  }
  return null;
}

/**
 * Copies the zero-dependency MCP stdio proxy to a permanent, version-independent path
 * (`~/.orbisloom/bin/orbisloom-mcp.mjs`) so external AI Agents (Antigravity, Claude Code, Codex)
 * never lose connection when OrbisLoom Studio updates or moves install directories.
 */
function syncPermanentMcpBridge(preferredSource?: string): string {
  const candidates = [
    ...(preferredSource ? [preferredSource] : []),
    ...(app.isPackaged ? [path.join(process.resourcesPath, 'mcp', 'stdioBin.mjs')] : []),
    path.resolve(__dirname, 'runtime', 'orbisloom-mcp.mjs'),
    path.resolve(__dirname, '../dist-runtime/orbisloom-mcp.mjs'),
    path.resolve(__dirname, '../../local-daemon/dist/mcp/stdioBin.js'),
  ];
  const src = candidates.find((p) => fs.existsSync(p));
  if (!src) {
    return process.env.ORBIS_MCP_STDIO_BIN?.trim() || candidates[candidates.length - 1]!;
  }

  try {
    const binDir = path.dirname(PERMANENT_MCP_BIN);
    fs.mkdirSync(binDir, { recursive: true });
    const tmp = `${PERMANENT_MCP_BIN}.tmp-${process.pid}`;
    fs.copyFileSync(src, tmp);
    if (PLATFORM !== 'win32') {
      fs.chmodSync(tmp, 0o755);
    }
    fs.renameSync(tmp, PERMANENT_MCP_BIN);
    return PERMANENT_MCP_BIN;
  } catch {
    return src;
  }
}

function resolveMcpStdioBin(): string {
  if (process.env.ORBIS_MCP_STDIO_BIN?.trim()) {
    return process.env.ORBIS_MCP_STDIO_BIN.trim();
  }
  return syncPermanentMcpBridge(activeRuntime?.mcpStdioEntry);
}

async function verifyDaemonHealth(handle: LocalDaemonHandle, timeoutMs = 5000): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${handle.baseUrl}/api/info`, {
      headers: { Authorization: `Bearer ${handle.sessionToken}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`/api/info returned HTTP ${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function loadStartLocalDaemonFn(
  runtime: ResolvedBootRuntime | null,
): Promise<(opts?: LocalDaemonOptions) => Promise<LocalDaemonHandle>> {
  if (runtime && fs.existsSync(runtime.daemonEntry)) {
    const mod = (await import(pathToFileURL(runtime.daemonEntry).href)) as {
      startLocalDaemon: (opts?: LocalDaemonOptions) => Promise<LocalDaemonHandle>;
    };
    return mod.startLocalDaemon;
  }
  const mod = await import('@orbisloom/studio-daemon');
  return mod.startLocalDaemon;
}

async function bootEmbeddedDaemonWithWatchdog(): Promise<void> {
  const shellVersion = app.getVersion();
  const builtinDir = resolveBuiltinRuntimeDir();
  const desiredPort = Number(process.env.ORBIS_STUDIO_PORT ?? 18420);

  if (builtinDir) {
    const resolved = otaStore.resolveBootRuntime({
      shellVersion,
      builtinRuntimeDir: builtinDir,
    });

    process.env.ORBIS_MCP_STDIO_BIN = syncPermanentMcpBridge(resolved.mcpStdioEntry);

    try {
      const startFn = await loadStartLocalDaemonFn(resolved);
      const started = await startFn({
        port: desiredPort,
        ...(externalDaemonToken ? { sessionToken: externalDaemonToken } : {}),
      });
      await verifyDaemonHealth(started);
      daemon = started;
      activeRuntime = resolved;
      return;
    } catch (err) {
      if (resolved.source === 'ota') {
        console.error(
          `[ota] Boot watchdog failed for OTA v${resolved.version}; rolling back immediately to builtin v${shellVersion}:`,
          err,
        );
        otaStore.markVersionFailed(resolved.version);
        if (daemon) {
          await daemon.close().catch(() => {});
          daemon = null;
        }
        const fallback = otaStore.resolveBootRuntime({
          shellVersion,
          builtinRuntimeDir: builtinDir,
        });
        process.env.ORBIS_MCP_STDIO_BIN = syncPermanentMcpBridge(fallback.mcpStdioEntry);
        const fallbackStart = await loadStartLocalDaemonFn(fallback);
        const startedFallback = await fallbackStart({
          port: desiredPort,
          ...(externalDaemonToken ? { sessionToken: externalDaemonToken } : {}),
        });
        await verifyDaemonHealth(startedFallback);
        daemon = startedFallback;
        activeRuntime = fallback;
        return;
      }
      throw err;
    }
  }

  // Unbundled workspace development / `pnpm prod` fallback
  process.env.ORBIS_MCP_STDIO_BIN = syncPermanentMcpBridge();
  const startFn = await loadStartLocalDaemonFn(null);
  daemon = await startFn({
    port: desiredPort,
    ...(externalDaemonToken ? { sessionToken: externalDaemonToken } : {}),
  });
}

async function applyPayloadHotSwap(nextRuntime: ResolvedBootRuntime): Promise<void> {
  const prevRuntime = activeRuntime;
  const prevDaemon = daemon;
  const port = prevDaemon?.port ?? Number(process.env.ORBIS_STUDIO_PORT ?? 18420);
  const token = externalDaemonToken ?? prevDaemon?.sessionToken;

  if (prevDaemon) {
    daemon = null;
    await prevDaemon.close();
  }

  try {
    process.env.ORBIS_MCP_STDIO_BIN = syncPermanentMcpBridge(nextRuntime.mcpStdioEntry);
    const startFn = await loadStartLocalDaemonFn(nextRuntime);
    const nextDaemon = await startFn({
      port,
      ...(token ? { sessionToken: token } : {}),
    });
    await verifyDaemonHealth(nextDaemon);
    daemon = nextDaemon;
    activeRuntime = nextRuntime;

    if (mainWindow && !mainWindow.isDestroyed() && !process.env.ORBIS_APP_URL) {
      await mainWindow.loadFile(nextRuntime.rendererIndexHtml);
    }
  } catch (err) {
    console.error(`[ota] Hot-swap to v${nextRuntime.version} failed; restoring previous runtime:`, err);
    otaStore.markVersionFailed(nextRuntime.version);
    if (daemon) {
      await daemon.close().catch(() => {});
      daemon = null;
    }
    const restoreFn = await loadStartLocalDaemonFn(prevRuntime);
    daemon = await restoreFn({
      port,
      ...(token ? { sessionToken: token } : {}),
    });
    activeRuntime = prevRuntime;
    throw err;
  }
}

function resolveProdIndexPath(): string {
  if (activeRuntime && fs.existsSync(activeRuntime.rendererIndexHtml)) {
    return activeRuntime.rendererIndexHtml;
  }
  const bundledRuntime = path.resolve(__dirname, 'runtime', 'renderer', 'index.html');
  if (fs.existsSync(bundledRuntime)) return bundledRuntime;
  const bundledLegacy = path.resolve(__dirname, 'renderer', 'index.html');
  if (fs.existsSync(bundledLegacy)) return bundledLegacy;
  return path.resolve(__dirname, '../../studio-app/dist/index.html');
}

async function installAgentMcpConfig(
  tool: 'claude-code' | 'codex' | 'antigravity',
  mcpHttpUrl: string,
): Promise<{ ok: boolean; path?: string; message: string }> {
  const home = os.homedir();
  const stdioBin = resolveMcpStdioBin();

  try {
    if (tool === 'antigravity') {
      const target = path.join(home, '.gemini', 'antigravity', 'mcp_config.json');
      await fsp.mkdir(path.dirname(target), { recursive: true });
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(await fsp.readFile(target, 'utf8')) as Record<string, unknown>;
      } catch {
        // new file
      }
      const servers = (json.mcpServers as Record<string, unknown>) ?? {};
      servers['orbisloom-studio'] = { command: 'node', args: [stdioBin] };
      json.mcpServers = servers;
      await fsp.writeFile(target, JSON.stringify(json, null, 2), 'utf8');
      return { ok: true, path: target, message: `Installed orbisloom-studio MCP into ${target}` };
    }

    if (tool === 'claude-code') {
      const target = path.join(home, '.claude.json');
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(await fsp.readFile(target, 'utf8')) as Record<string, unknown>;
      } catch {
        // new file
      }
      const servers = (json.mcpServers as Record<string, unknown>) ?? {};
      servers['orbisloom-studio'] = { type: 'http', url: mcpHttpUrl };
      json.mcpServers = servers;
      await fsp.writeFile(target, JSON.stringify(json, null, 2), 'utf8');
      return { ok: true, path: target, message: `Installed orbisloom-studio MCP into ${target}` };
    }

    // codex CLI (~/.codex/config.toml)
    const target = path.join(home, '.codex', 'config.toml');
    await fsp.mkdir(path.dirname(target), { recursive: true });
    let toml = '';
    try {
      toml = await fsp.readFile(target, 'utf8');
    } catch {
      // new file
    }
    const block = `[mcp_servers.orbisloom-studio]\nurl = "${mcpHttpUrl}"\n`;
    if (toml.includes('[mcp_servers.orbisloom-studio]')) {
      toml = toml.replace(/\[mcp_servers\.orbisloom-studio\][\s\S]*?(?=\n\[|$)/, block.trim());
    } else {
      toml = `${toml.trimEnd()}\n\n${block}`;
    }
    await fsp.writeFile(target, toml, 'utf8');
    return { ok: true, path: target, message: `Installed orbisloom-studio MCP into ${target}` };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

function registerIpcHandlers(): void {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.handle('orbis:getDaemonConfig', () => ({
    baseUrl: externalDaemonUrl ?? daemon!.baseUrl,
    sessionToken: externalDaemonToken ?? daemon!.sessionToken,
  }));

  ipcMain.handle('orbis:pickFolder', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select OrbisLoom Project Folder',
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  ipcMain.handle('orbis:openExternal', async (_ev, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://127.0.0.1'))) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('orbis:installAgentConfig', (_ev, tool: 'claude-code' | 'codex' | 'antigravity') => {
    const mcpHttpUrl = externalDaemonUrl ? `${externalDaemonUrl.replace(/\/$/, '')}/mcp` : daemon!.mcpHttpUrl;
    return installAgentMcpConfig(tool, mcpHttpUrl);
  });

  ipcMain.handle('orbis:getWindowState', () => getWindowStateSnapshot(mainWindow));

  ipcMain.handle('orbis:windowMinimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('orbis:windowToggleMaximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    } else if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.handle('orbis:windowClose', () => {
    mainWindow?.close();
  });

  ipcMain.handle('orbis:setTheme', (_ev, theme: ThemeMode) => {
    if (theme !== 'dark' && theme !== 'light' && theme !== 'system') return;
    persistedState.theme = theme;
    nativeTheme.themeSource = theme;
    mainWindow?.setBackgroundColor(resolveThemeBg(theme));
    scheduleSaveWindowState();
  });

  // Dual-layer non-interruptive updater IPC
  ipcMain.handle('orbis:getUpdateState', () => updateManager?.getState() ?? null);
  ipcMain.handle('orbis:checkForUpdates', () => updateManager?.checkForUpdates({ silent: false }) ?? null);
  ipcMain.handle('orbis:applyUpdate', () => updateManager?.applyReadyUpdate() ?? { ok: false, error: 'Updater inactive' });
}

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.resolve(__dirname, PLATFORM === 'win32' ? 'icon.ico' : 'icon.png'),
    path.resolve(__dirname, '../build', PLATFORM === 'win32' ? 'icon.ico' : 'icon.png'),
    path.resolve(__dirname, '../build/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function buildWindowOptions(state: PersistedWindowState): BrowserWindowConstructorOptions {
  const windowIcon = resolveWindowIconPath();
  const base: BrowserWindowConstructorOptions = {
    width: state.width,
    height: state.height,
    ...(typeof state.x === 'number' && typeof state.y === 'number' ? { x: state.x, y: state.y } : {}),
    minWidth: 1080,
    minHeight: 680,
    title: 'OrbisLoom Studio',
    ...(windowIcon ? { icon: windowIcon } : {}),
    show: false,
    backgroundColor: resolveThemeBg(state.theme),
    autoHideMenuBar: PLATFORM !== 'darwin',
    webPreferences: {
      preload: path.resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };

  if (NATIVE_FRAME) {
    return base;
  }

  if (PLATFORM === 'darwin') {
    return {
      ...base,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 24 },
    };
  }

  if (PLATFORM === 'win32') {
    return {
      ...base,
      titleBarStyle: 'hidden',
    };
  }

  return {
    ...base,
    frame: false,
  };
}

async function createWindow(): Promise<void> {
  if (!externalDaemonUrl && !daemon) {
    await bootEmbeddedDaemonWithWatchdog();
  }

  const shellVersion = app.getVersion();
  if (!updateManager) {
    updateManager = new StudioUpdateManager({
      shellVersion,
      currentVersion: activeRuntime?.version ?? shellVersion,
      runtimeSource: process.env.ORBIS_APP_URL ? 'dev' : (activeRuntime?.source ?? 'builtin'),
      isPackaged: app.isPackaged,
      otaStore,
      onStateChanged: broadcastUpdateState,
      onApplyPayloadHotSwap: applyPayloadHotSwap,
    });
    updateManager.startBackgroundSchedule();
  }

  if (PLATFORM === 'darwin' && !app.isPackaged) {
    const pngIcon = path.resolve(__dirname, '../build/icon.png');
    if (fs.existsSync(pngIcon)) {
      app.dock?.setIcon(pngIcon);
    }
  }

  persistedState = loadWindowState();
  nativeTheme.themeSource = persistedState.theme ?? 'dark';
  configureApplicationMenu();
  registerIpcHandlers();

  mainWindow = new BrowserWindow(buildWindowOptions(persistedState));

  const reveal = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    if (persistedState.maximized) {
      mainWindow.maximize();
    }
    mainWindow.show();
    broadcastWindowState(mainWindow);
    if (updateManager) {
      broadcastUpdateState(updateManager.getState());
    }
  };

  const revealFallback = setTimeout(reveal, 1500);
  mainWindow.once('ready-to-show', () => {
    clearTimeout(revealFallback);
    reveal();
  });

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMax = mainWindow.isMaximized();
    persistedState.maximized = isMax;
    if (!isMax && !mainWindow.isFullScreen()) {
      const b = mainWindow.getBounds();
      persistedState.x = b.x;
      persistedState.y = b.y;
      persistedState.width = b.width;
      persistedState.height = b.height;
    }
    scheduleSaveWindowState();
  };

  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);
  mainWindow.on('maximize', () => {
    persistBounds();
    broadcastWindowState(mainWindow);
  });
  mainWindow.on('unmaximize', () => {
    persistBounds();
    broadcastWindowState(mainWindow);
  });
  mainWindow.on('enter-full-screen', () => broadcastWindowState(mainWindow));
  mainWindow.on('leave-full-screen', () => broadcastWindowState(mainWindow));
  mainWindow.on('focus', () => broadcastWindowState(mainWindow));
  mainWindow.on('blur', () => broadcastWindowState(mainWindow));

  mainWindow.webContents.on('console-message', (ev) => {
    if (ev.level === 'error') {
      console.error(`[renderer:error] ${ev.message} (${ev.sourceId}:${ev.lineNumber})`);
    }
  });
  mainWindow.webContents.on('did-fail-load', (_ev, code, desc, url) => {
    console.error(`[renderer:fail] ${code} ${desc} url=${url}`);
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !mainWindow || mainWindow.isDestroyed()) return;
    const ctrlOrCmd = input.control || input.meta;
    const key = input.key.toLowerCase();
    if (input.key === 'F5' || (ctrlOrCmd && !input.shift && key === 'r')) {
      event.preventDefault();
      mainWindow.webContents.reload();
      return;
    }
    if (ctrlOrCmd && input.shift && key === 'r') {
      event.preventDefault();
      mainWindow.webContents.reloadIgnoringCache();
      return;
    }
    if (input.key === 'F12' || (ctrlOrCmd && input.shift && key === 'i')) {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    }
  });

  const devUrl = process.env.ORBIS_APP_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    const prodIndex = resolveProdIndexPath();
    await mainWindow.loadFile(prodIndex);
  }

  mainWindow.on('closed', () => {
    clearTimeout(revealFallback);
    mainWindow = null;
  });
}

const singleInstanceLock = externalDaemonUrl ? true : app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  updateManager?.stop();
  if (daemon) {
    const d = daemon;
    daemon = null;
    await d.close();
  } else if (externalDaemonUrl) {
    // In dev mode, ensure any spawned external game Vite server is stopped cleanly before dev.mjs tears down daemon
    await fetch(`${externalDaemonUrl.replace(/\/$/, '')}/api/runtime/stop`, {
      method: 'POST',
      headers: externalDaemonToken ? { Authorization: `Bearer ${externalDaemonToken}` } : {},
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  }
});
