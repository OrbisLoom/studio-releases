/**
 * Dual-Layer Non-Interruptive Update Coordinator for OrbisLoom Studio Desktop.
 *
 * Layer 2 (Fast Lane — Payload OTA):
 *   - Checks `studio-payload-latest.json` on GitHub Releases (`OrbisLoom/studio`).
 *   - When `minShellVersion <= shellVersion`, downloads & verifies ~1.5 MB `.tar.gz` silently.
 *   - Clicking "新版本已就绪 · 点击更新" hot-swaps Daemon + Renderer in <1s without OS installer!
 *
 * Layer 1 (Shell Lane — `electron-updater`):
 *   - Activated when Electron shell / native dependencies require an upgrade (`minShellVersion > shellVersion`)
 *     or when no Layer-2 payload manifest is published on the release.
 *   - Downloads NSIS / macOS blockmap delta silently in background (`autoInstallOnAppQuit = true`).
 *
 * Zero-Interruption Rule:
 *   - NEVER pops modal OS alerts, NEVER steals focus, and NEVER auto-restarts while Studio is open.
 */
import electronUpdater, { type AppUpdater, type UpdateInfo } from 'electron-updater';
import {
  PayloadOtaStore,
  type RemoteOtaManifest,
  type ResolvedBootRuntime,
} from './payloadOta.js';
import { compareSemver } from './semver.js';

export type DesktopUpdateLayer = 'none' | 'payload-ota' | 'shell-installer';

export type DesktopUpdatePhase =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'ready'
  | 'applying'
  | 'up-to-date'
  | 'error';

export interface DesktopUpdateState {
  phase: DesktopUpdatePhase;
  layer: DesktopUpdateLayer;
  shellVersion: string;
  currentVersion: string;
  runtimeSource: 'builtin' | 'ota' | 'dev';
  availableVersion: string | null;
  downloadPercent: number | null;
  releaseNotes: string | null;
  lastCheckedAt: string | null;
  error: string | null;
}

const DEFAULT_OTA_MANIFEST_URL =
  'https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/studio-payload-latest.json';

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // Every 4 hours

export class StudioUpdateManager {
  private readonly shellVersion: string;
  private readonly isPackaged: boolean;
  private readonly otaStore: PayloadOtaStore;
  private readonly otaManifestUrl: string;
  private readonly onStateChanged: (state: DesktopUpdateState) => void;
  private readonly onApplyPayloadHotSwap: (nextRuntime: ResolvedBootRuntime) => Promise<void>;

  private stagedOtaRuntime: ResolvedBootRuntime | null = null;
  private checkTimer: NodeJS.Timeout | null = null;
  private checkInFlight: Promise<DesktopUpdateState> | null = null;
  private state: DesktopUpdateState;
  private updaterConfigured = false;

  constructor(opts: {
    shellVersion: string;
    currentVersion: string;
    runtimeSource: 'builtin' | 'ota' | 'dev';
    isPackaged: boolean;
    otaStore: PayloadOtaStore;
    otaManifestUrl?: string;
    onStateChanged: (state: DesktopUpdateState) => void;
    onApplyPayloadHotSwap: (nextRuntime: ResolvedBootRuntime) => Promise<void>;
  }) {
    this.shellVersion = opts.shellVersion;
    this.isPackaged = opts.isPackaged;
    this.otaStore = opts.otaStore;
    this.otaManifestUrl =
      opts.otaManifestUrl ||
      process.env.ORBIS_OTA_MANIFEST_URL?.trim() ||
      DEFAULT_OTA_MANIFEST_URL;
    this.onStateChanged = opts.onStateChanged;
    this.onApplyPayloadHotSwap = opts.onApplyPayloadHotSwap;

    this.state = {
      phase: 'idle',
      layer: 'none',
      shellVersion: opts.shellVersion,
      currentVersion: opts.currentVersion,
      runtimeSource: opts.runtimeSource,
      availableVersion: null,
      downloadPercent: null,
      releaseNotes: null,
      lastCheckedAt: null,
      error: null,
    };
  }

  getState(): DesktopUpdateState {
    return { ...this.state };
  }

  markCurrentRuntime(version: string, source: 'builtin' | 'ota' | 'dev'): void {
    this.patchState({
      currentVersion: version,
      runtimeSource: source,
      phase: 'idle',
      layer: 'none',
      availableVersion: null,
      downloadPercent: null,
      error: null,
    });
  }

  startBackgroundSchedule(): void {
    if (!this.isPackaged && process.env.ORBIS_ENABLE_DEV_UPDATER !== '1') {
      return;
    }
    this.configureShellUpdater();

    // Quiet initial check 12s after startup so launch & game boot stay 100% uncontended
    const bootDelay = setTimeout(() => {
      void this.checkForUpdates({ silent: true });
    }, 12_000);
    bootDelay.unref?.();

    this.checkTimer = setInterval(() => {
      void this.checkForUpdates({ silent: true });
    }, CHECK_INTERVAL_MS);
    this.checkTimer.unref?.();
  }

  stop(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = null;
    }
  }

  private get autoUpdater(): AppUpdater {
    return electronUpdater.autoUpdater;
  }

  private configureShellUpdater(): void {
    if (this.updaterConfigured) return;
    this.updaterConfigured = true;

    const updater = this.autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowDowngrade = false;
    updater.logger = {
      info: (m: unknown) => console.log('[updater]', m),
      warn: (m: unknown) => console.warn('[updater]', m),
      error: (m: unknown) => console.error('[updater]', m),
      debug: () => {},
    };

    updater.on('update-available', (info: UpdateInfo) => {
      if (compareSemver(info.version, this.state.currentVersion) <= 0) return;
      this.patchState({
        phase: 'downloading',
        layer: 'shell-installer',
        availableVersion: info.version,
        downloadPercent: 0,
        releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : null,
        error: null,
      });
    });

    updater.on('download-progress', (prog) => {
      if (this.state.layer !== 'shell-installer') return;
      this.patchState({
        phase: 'downloading',
        downloadPercent: Math.round(prog.percent),
      });
    });

    updater.on('update-downloaded', (info: UpdateInfo) => {
      if (compareSemver(info.version, this.state.currentVersion) <= 0) return;
      this.patchState({
        phase: 'ready',
        layer: 'shell-installer',
        availableVersion: info.version,
        downloadPercent: 100,
        releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : this.state.releaseNotes,
        error: null,
      });
    });

    updater.on('error', (err: Error) => {
      // Never disturb active work on transient network/offline checks
      console.warn('[updater:shell] Background check warning:', err.message);
    });
  }

  async checkForUpdates(opts: { silent?: boolean } = {}): Promise<DesktopUpdateState> {
    if (this.checkInFlight) return this.checkInFlight;
    if (this.state.phase === 'ready' || this.state.phase === 'applying') {
      return this.getState();
    }

    this.checkInFlight = this.runCheckFlow(Boolean(opts.silent)).finally(() => {
      this.checkInFlight = null;
    });
    return this.checkInFlight;
  }

  private async runCheckFlow(silent: boolean): Promise<DesktopUpdateState> {
    if (!this.isPackaged && process.env.ORBIS_ENABLE_DEV_UPDATER !== '1') {
      this.patchState({
        phase: 'up-to-date',
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
      return this.getState();
    }

    this.configureShellUpdater();
    if (!silent) {
      this.patchState({ phase: 'checking', error: null });
    }

    const checkedAt = new Date().toISOString();

    // Step 1: Probe Layer-2 Fast Payload OTA manifest first (~1 KB JSON)
    try {
      const res = await fetch(this.otaManifestUrl, {
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      });
      if (res.ok) {
        const remote = (await res.json()) as RemoteOtaManifest;
        if (remote?.schema === 'orbisloom.ota-manifest/v1') {
          if (compareSemver(remote.version, this.state.currentVersion) <= 0) {
            this.patchState({
              phase: 'up-to-date',
              layer: 'none',
              lastCheckedAt: checkedAt,
              error: null,
            });
            return this.getState();
          }

          const decision = this.otaStore.canApplyViaPayloadOta({
            shellVersion: this.shellVersion,
            currentEffectiveVersion: this.state.currentVersion,
            remoteManifest: remote,
          });

          if (decision.eligible) {
            await this.downloadAndStagePayloadOta(remote, checkedAt);
            return this.getState();
          }
          // If `requires-newer-shell`, fall through to Layer 1 `electron-updater`!
        }
      }
    } catch (err) {
      console.warn('[updater:ota] Manifest probe skipped:', err instanceof Error ? err.message : String(err));
    }

    // Step 2: Layer-1 `electron-updater` (GitHub Releases latest.yml / blockmap delta)
    try {
      const res = await this.autoUpdater.checkForUpdates();
      const remoteVer = res?.updateInfo?.version;
      if (!remoteVer || compareSemver(remoteVer, this.state.currentVersion) <= 0) {
        this.patchState({
          phase: 'up-to-date',
          layer: 'none',
          lastCheckedAt: checkedAt,
          error: null,
        });
      } else {
        this.patchState({ lastCheckedAt: checkedAt });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!silent) {
        this.patchState({
          phase: 'error',
          lastCheckedAt: checkedAt,
          error: msg,
        });
      } else {
        this.patchState({ phase: 'idle', lastCheckedAt: checkedAt });
      }
    }

    return this.getState();
  }

  private async downloadAndStagePayloadOta(remote: RemoteOtaManifest, checkedAt: string): Promise<void> {
    this.patchState({
      phase: 'downloading',
      layer: 'payload-ota',
      availableVersion: remote.version,
      downloadPercent: 10,
      releaseNotes: remote.releaseNotes ?? null,
      lastCheckedAt: checkedAt,
      error: null,
    });

    const dl = await fetch(remote.downloadUrl);
    if (!dl.ok) {
      throw new Error(`Payload download HTTP ${dl.status}`);
    }
    const gzBuffer = Buffer.from(await dl.arrayBuffer());
    this.patchState({ downloadPercent: 80 });

    const staged = this.otaStore.stageAndActivatePayload({
      shellVersion: this.shellVersion,
      manifest: remote,
      gzBuffer,
    });
    this.stagedOtaRuntime = staged;

    this.patchState({
      phase: 'ready',
      layer: 'payload-ota',
      availableVersion: remote.version,
      downloadPercent: 100,
      lastCheckedAt: checkedAt,
      error: null,
    });
  }

  /**
   * Triggered ONLY by explicit user click on the top-bar update pill.
   * - Layer 2 (`payload-ota`): hot-swaps Daemon + Renderer in <1s without restarting Electron!
   * - Layer 1 (`shell-installer`): cleanly quits & runs silent NSIS/macOS delta installer + relaunches.
   */
  async applyReadyUpdate(): Promise<{ ok: boolean; error?: string }> {
    if (this.state.phase !== 'ready') {
      return { ok: false, error: 'No ready update to apply' };
    }

    if (this.state.layer === 'payload-ota' && this.stagedOtaRuntime) {
      const target = this.stagedOtaRuntime;
      this.patchState({ phase: 'applying', error: null });
      try {
        await this.onApplyPayloadHotSwap(target);
        this.stagedOtaRuntime = null;
        this.markCurrentRuntime(target.version, 'ota');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.patchState({ phase: 'error', error: msg });
        return { ok: false, error: msg };
      }
    }

    if (this.state.layer === 'shell-installer') {
      this.patchState({ phase: 'applying', error: null });
      setImmediate(() => {
        this.autoUpdater.quitAndInstall(false, true);
      });
      return { ok: true };
    }

    return { ok: false, error: 'Unsupported update layer' };
  }

  private patchState(patch: Partial<DesktopUpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.onStateChanged(this.getState());
  }
}
