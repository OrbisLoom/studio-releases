/**
 * Layer-2 Instant Payload OTA Manager (`~/.orbisloom/ota/`).
 *
 * Allows OrbisLoom Studio to hot-upgrade `studio-app` (UI) + `studio-daemon` (backend)
 * in <1s from a signed ~1.5 MB GitHub Release payload without re-running an OS installer,
 * while guaranteeing automatic <200ms rollback to the built-in ASAR baseline if boot or
 * `/api/health` fails.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { compareSemver, isValidSemver } from './semver.js';
import { extractTarGzToDirectory } from './tarGz.js';

export interface RuntimePayloadManifest {
  schema: 'orbisloom.runtime-payload/v1';
  version: string;
  minShellVersion: string;
  builtAt: string;
  files: Record<string, string>; // relPosixPath -> sha256 hex
}

export interface RemoteOtaManifest {
  schema: 'orbisloom.ota-manifest/v1';
  version: string;
  minShellVersion: string;
  publishedAt: string;
  assetName: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256: string;
  signature?: string; // "ed25519:<base64>"
  releaseNotes?: string;
}

export interface OtaPointerState {
  activeVersion: string | null;
  failedVersions: string[];
  updatedAt: string;
}

export interface ResolvedBootRuntime {
  source: 'builtin' | 'ota';
  version: string;
  runtimeDir: string;
  daemonEntry: string;
  mcpStdioEntry: string;
  rendererIndexHtml: string;
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function buildOtaCanonicalSigningMessage(info: {
  version: string;
  minShellVersion: string;
  sha256: string;
}): Buffer {
  return Buffer.from(`orbisloom-ota-v1:${info.version}:${info.minShellVersion}:${info.sha256.toLowerCase()}`, 'utf8');
}

export function signOtaPayload(
  info: { version: string; minShellVersion: string; sha256: string },
  privateKeyPem: string,
): string {
  const msg = buildOtaCanonicalSigningMessage(info);
  const sig = crypto.sign(null, msg, privateKeyPem);
  return `ed25519:${sig.toString('base64')}`;
}

export function verifyOtaPayloadBuffer(opts: {
  gzBuffer: Buffer;
  manifest: RemoteOtaManifest;
  publicKeyPem?: string | null;
  requireSignature?: boolean;
}): void {
  const { gzBuffer, manifest, publicKeyPem, requireSignature = false } = opts;
  if (!isValidSemver(manifest.version) || !isValidSemver(manifest.minShellVersion)) {
    throw new Error(`Invalid SemVer in OTA manifest: version=${manifest.version}, minShell=${manifest.minShellVersion}`);
  }

  const actualHash = sha256Buffer(gzBuffer);
  if (actualHash.toLowerCase() !== String(manifest.sha256 || '').toLowerCase()) {
    throw new Error(`OTA payload SHA-256 mismatch (expected ${manifest.sha256}, got ${actualHash})`);
  }

  if (publicKeyPem?.trim()) {
    const rawSig = String(manifest.signature || '');
    if (!rawSig.startsWith('ed25519:')) {
      throw new Error('Missing Ed25519 signature on OTA payload manifest');
    }
    const sigBuf = Buffer.from(rawSig.slice('ed25519:'.length), 'base64');
    const msg = buildOtaCanonicalSigningMessage(manifest);
    const ok = crypto.verify(null, msg, publicKeyPem, sigBuf);
    if (!ok) {
      throw new Error('OTA payload Ed25519 signature verification failed');
    }
  } else if (requireSignature) {
    throw new Error('OTA signature verification required, but no public key configured');
  }
}

export function verifyRuntimeDirIntegrity(runtimeDir: string): RuntimePayloadManifest {
  const manifestPath = path.join(runtimeDir, 'runtime-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing runtime-manifest.json in ${runtimeDir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RuntimePayloadManifest;
  if (manifest.schema !== 'orbisloom.runtime-payload/v1') {
    throw new Error(`Unsupported runtime manifest schema: ${String(manifest.schema)}`);
  }

  const requiredFiles = ['daemon.mjs', 'orbisloom-mcp.mjs', 'renderer/index.html'];
  for (const reqRel of requiredFiles) {
    if (!manifest.files[reqRel]) {
      throw new Error(`Runtime manifest missing mandatory entry "${reqRel}"`);
    }
  }

  for (const [relPosix, expectedSha] of Object.entries(manifest.files)) {
    const absFile = path.join(runtimeDir, ...relPosix.split('/'));
    if (!fs.existsSync(absFile)) {
      throw new Error(`Missing runtime file "${relPosix}"`);
    }
    const actualSha = sha256Buffer(fs.readFileSync(absFile));
    if (actualSha.toLowerCase() !== expectedSha.toLowerCase()) {
      throw new Error(`Integrity mismatch for "${relPosix}" (expected ${expectedSha}, got ${actualSha})`);
    }
  }
  return manifest;
}

export class PayloadOtaStore {
  readonly otaRootDir: string;
  readonly versionsDir: string;
  readonly pointerPath: string;
  private readonly publicKeyPem: string | null;
  private readonly requireSignature: boolean;

  constructor(opts: {
    orbisHomeDir: string;
    publicKeyPem?: string | null;
    requireSignature?: boolean;
  }) {
    this.otaRootDir = path.join(opts.orbisHomeDir, 'ota');
    this.versionsDir = path.join(this.otaRootDir, 'versions');
    this.pointerPath = path.join(this.otaRootDir, 'current.json');
    this.publicKeyPem = opts.publicKeyPem ?? null;
    this.requireSignature = Boolean(opts.requireSignature);
  }

  readPointer(): OtaPointerState {
    try {
      const raw = JSON.parse(fs.readFileSync(this.pointerPath, 'utf8')) as Partial<OtaPointerState>;
      return {
        activeVersion: typeof raw.activeVersion === 'string' ? raw.activeVersion : null,
        failedVersions: Array.isArray(raw.failedVersions)
          ? raw.failedVersions.filter((v): v is string => typeof v === 'string')
          : [],
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString(),
      };
    } catch {
      return {
        activeVersion: null,
        failedVersions: [],
        updatedAt: new Date(0).toISOString(),
      };
    }
  }

  private writePointer(state: OtaPointerState): void {
    fs.mkdirSync(this.otaRootDir, { recursive: true });
    const tmp = `${this.pointerPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, this.pointerPath);
  }

  /**
   * Determines whether a remote OTA release is compatible with the running Electron shell
   * (Layer 2 fast lane) or requires a full Layer 1 `electron-updater` shell upgrade.
   */
  canApplyViaPayloadOta(opts: {
    shellVersion: string;
    currentEffectiveVersion: string;
    remoteManifest: RemoteOtaManifest;
  }): { eligible: boolean; reason: string } {
    const { shellVersion, currentEffectiveVersion, remoteManifest } = opts;
    if (compareSemver(remoteManifest.version, currentEffectiveVersion) <= 0) {
      return { eligible: false, reason: 'already-up-to-date' };
    }
    const pointer = this.readPointer();
    if (pointer.failedVersions.includes(remoteManifest.version)) {
      return { eligible: false, reason: 'previously-failed-rollback' };
    }
    if (compareSemver(shellVersion, remoteManifest.minShellVersion) < 0) {
      return { eligible: false, reason: 'requires-newer-shell' };
    }
    return { eligible: true, reason: 'compatible' };
  }

  /**
   * Verifies, extracts, integrity-checks, and activates an OTA runtime bundle.
   * Safe to call while the previous version is running in memory; active process keeps running
   * until the user clicks "点击更新" or quits Studio.
   */
  stageAndActivatePayload(opts: {
    shellVersion: string;
    manifest: RemoteOtaManifest;
    gzBuffer: Buffer;
  }): ResolvedBootRuntime {
    const { shellVersion, manifest, gzBuffer } = opts;
    if (compareSemver(shellVersion, manifest.minShellVersion) < 0) {
      throw new Error(
        `Payload v${manifest.version} requires shell >= v${manifest.minShellVersion} (current v${shellVersion})`,
      );
    }

    verifyOtaPayloadBuffer({
      gzBuffer,
      manifest,
      publicKeyPem: this.publicKeyPem,
      requireSignature: this.requireSignature,
    });

    fs.mkdirSync(this.versionsDir, { recursive: true });
    const stagingDir = path.join(this.versionsDir, `.staging-${manifest.version}-${process.pid}-${Date.now()}`);
    const finalDir = path.join(this.versionsDir, manifest.version);

    try {
      extractTarGzToDirectory(gzBuffer, stagingDir);
      const innerManifest = verifyRuntimeDirIntegrity(stagingDir);
      if (innerManifest.version !== manifest.version) {
        throw new Error(
          `Inner runtime-manifest version (${innerManifest.version}) != outer manifest (${manifest.version})`,
        );
      }
      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.renameSync(stagingDir, finalDir);
    } catch (err) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      throw err;
    }

    const prev = this.readPointer();
    this.writePointer({
      activeVersion: manifest.version,
      failedVersions: prev.failedVersions.filter((v) => v !== manifest.version),
      updatedAt: new Date().toISOString(),
    });
    this.pruneOldVersions(manifest.version);

    return {
      source: 'ota',
      version: manifest.version,
      runtimeDir: finalDir,
      daemonEntry: path.join(finalDir, 'daemon.mjs'),
      mcpStdioEntry: path.join(finalDir, 'orbisloom-mcp.mjs'),
      rendererIndexHtml: path.join(finalDir, 'renderer', 'index.html'),
    };
  }

  /**
   * Resolves which runtime bundle (`builtin` inside app.asar vs `ota` in `~/.orbisloom/ota`)
   * should boot for this Electron launch.
   */
  resolveBootRuntime(opts: {
    shellVersion: string;
    builtinRuntimeDir: string;
  }): ResolvedBootRuntime {
    const { shellVersion, builtinRuntimeDir } = opts;
    const builtin: ResolvedBootRuntime = {
      source: 'builtin',
      version: shellVersion,
      runtimeDir: builtinRuntimeDir,
      daemonEntry: path.join(builtinRuntimeDir, 'daemon.mjs'),
      mcpStdioEntry: path.join(builtinRuntimeDir, 'orbisloom-mcp.mjs'),
      rendererIndexHtml: path.join(builtinRuntimeDir, 'renderer', 'index.html'),
    };

    const pointer = this.readPointer();
    const candidateVer = pointer.activeVersion;
    if (!candidateVer) return builtin;

    // If user upgraded the full Electron installer to >= candidateVer, retire the older OTA override
    if (compareSemver(candidateVer, shellVersion) <= 0) {
      return builtin;
    }
    if (pointer.failedVersions.includes(candidateVer)) {
      return builtin;
    }

    const candidateDir = path.join(this.versionsDir, candidateVer);
    try {
      const inner = verifyRuntimeDirIntegrity(candidateDir);
      if (compareSemver(shellVersion, inner.minShellVersion) < 0) {
        return builtin;
      }
      return {
        source: 'ota',
        version: inner.version,
        runtimeDir: candidateDir,
        daemonEntry: path.join(candidateDir, 'daemon.mjs'),
        mcpStdioEntry: path.join(candidateDir, 'orbisloom-mcp.mjs'),
        rendererIndexHtml: path.join(candidateDir, 'renderer', 'index.html'),
      };
    } catch (err) {
      console.warn(`[ota] Integrity check failed for v${candidateVer}; falling back to builtin v${shellVersion}:`, err);
      this.markVersionFailed(candidateVer);
      return builtin;
    }
  }

  markVersionFailed(failedVersion: string): void {
    const prev = this.readPointer();
    const failed = Array.from(new Set([...prev.failedVersions, failedVersion]));
    this.writePointer({
      activeVersion: prev.activeVersion === failedVersion ? null : prev.activeVersion,
      failedVersions: failed,
      updatedAt: new Date().toISOString(),
    });
  }

  private pruneOldVersions(keepActiveVersion: string): void {
    try {
      const entries = fs
        .readdirSync(this.versionsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .filter((v) => v !== keepActiveVersion)
        .sort((a, b) => compareSemver(b, a));

      // Keep at most 1 previous fallback OTA version besides the active one
      for (const oldVer of entries.slice(1)) {
        fs.rmSync(path.join(this.versionsDir, oldVer), { recursive: true, force: true });
      }
    } catch {
      // non-fatal cleanup
    }
  }
}
