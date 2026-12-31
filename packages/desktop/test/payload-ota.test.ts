import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PayloadOtaStore,
  type RemoteOtaManifest,
  type RuntimePayloadManifest,
  sha256Buffer,
  signOtaPayload,
} from '../src/updater/payloadOta.js';
import { compareSemver } from '../src/updater/semver.js';
import { extractTarGzToDirectory, packDirectoryToTarGz } from '../src/updater/tarGz.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `orbis-ota-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

function createFakeRuntimeDir(rootDir: string, version: string, minShellVersion = '0.1.0'): string {
  fs.mkdirSync(path.join(rootDir, 'renderer', 'assets'), { recursive: true });
  const daemonBuf = Buffer.from(`export async function startLocalDaemon() { return { version: "${version}" }; }\n`);
  const mcpBuf = Buffer.from(`#!/usr/bin/env node\nconsole.log("mcp-${version}");\n`);
  const htmlBuf = Buffer.from(`<!doctype html><html><body>Studio v${version}</body></html>\n`);
  const cssBuf = Buffer.from(`body { background: #0b0c10; }\n`);

  fs.writeFileSync(path.join(rootDir, 'daemon.mjs'), daemonBuf);
  fs.writeFileSync(path.join(rootDir, 'orbisloom-mcp.mjs'), mcpBuf);
  fs.writeFileSync(path.join(rootDir, 'renderer', 'index.html'), htmlBuf);
  fs.writeFileSync(path.join(rootDir, 'renderer', 'assets', 'app.css'), cssBuf);

  const manifest: RuntimePayloadManifest = {
    schema: 'orbisloom.runtime-payload/v1',
    version,
    minShellVersion,
    builtAt: '2026-12-20T00:00:00.000Z',
    files: {
      'daemon.mjs': sha256Buffer(daemonBuf),
      'orbisloom-mcp.mjs': sha256Buffer(mcpBuf),
      'renderer/index.html': sha256Buffer(htmlBuf),
      'renderer/assets/app.css': sha256Buffer(cssBuf),
    },
  };
  fs.writeFileSync(path.join(rootDir, 'runtime-manifest.json'), JSON.stringify(manifest, null, 2));
  return rootDir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SemVer & TAR.GZ Primitives', () => {
  it('compares release and prerelease versions accurately', () => {
    expect(compareSemver('0.1.1', '0.1.0')).toBe(1);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('0.1.1', '0.1.1-beta.1')).toBe(1);
  });

  it('packs and extracts multi-directory runtime bundles deterministically', () => {
    const src = createFakeRuntimeDir(makeTempDir('src'), '0.1.1');
    const gzA = packDirectoryToTarGz(src);
    const gzB = packDirectoryToTarGz(src);
    expect(sha256Buffer(gzA)).toBe(sha256Buffer(gzB));

    const dst = makeTempDir('dst');
    const files = extractTarGzToDirectory(gzA, dst);
    expect(files).toContain('daemon.mjs');
    expect(files).toContain('renderer/index.html');
    expect(fs.readFileSync(path.join(dst, 'renderer', 'index.html'), 'utf8')).toContain('Studio v0.1.1');
  });
});

describe('Dual-Layer Payload OTA Store (Ed25519 + Integrity + Automatic Rollback)', () => {
  it('verifies Ed25519 signature, activates OTA v0.1.1, and rolls back automatically on boot failure', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const orbisHome = makeTempDir('home');
    const builtinDir = createFakeRuntimeDir(makeTempDir('builtin'), '0.1.0', '0.1.0');
    const remoteSrcDir = createFakeRuntimeDir(makeTempDir('remote-011'), '0.1.1', '0.1.0');
    const gzBuffer = packDirectoryToTarGz(remoteSrcDir);
    const sha256 = sha256Buffer(gzBuffer);

    const signature = signOtaPayload(
      { version: '0.1.1', minShellVersion: '0.1.0', sha256 },
      privateKey,
    );

    const remoteManifest: RemoteOtaManifest = {
      schema: 'orbisloom.ota-manifest/v1',
      version: '0.1.1',
      minShellVersion: '0.1.0',
      publishedAt: '2026-12-20T00:00:00.000Z',
      assetName: 'studio-payload-0.1.1.tar.gz',
      downloadUrl: 'https://github.com/OrbisLoom/studio/releases/download/v0.1.1/studio-payload-0.1.1.tar.gz',
      sizeBytes: gzBuffer.length,
      sha256,
      signature,
    };

    const store = new PayloadOtaStore({
      orbisHomeDir: orbisHome,
      publicKeyPem: publicKey,
      requireSignature: true,
    });

    // 1. Before OTA, resolves builtin v0.1.0
    const initialBoot = store.resolveBootRuntime({ shellVersion: '0.1.0', builtinRuntimeDir: builtinDir });
    expect(initialBoot.source).toBe('builtin');
    expect(initialBoot.version).toBe('0.1.0');

    // 2. Tampered signature or buffer is strictly rejected
    expect(() =>
      store.stageAndActivatePayload({
        shellVersion: '0.1.0',
        manifest: { ...remoteManifest, signature: 'ed25519:AAAA' },
        gzBuffer,
      }),
    ).toThrow(/signature/i);

    // 3. Valid signed payload stages & activates cleanly
    const eligible = store.canApplyViaPayloadOta({
      shellVersion: '0.1.0',
      currentEffectiveVersion: '0.1.0',
      remoteManifest,
    });
    expect(eligible.eligible).toBe(true);

    store.stageAndActivatePayload({
      shellVersion: '0.1.0',
      manifest: remoteManifest,
      gzBuffer,
    });

    const otaBoot = store.resolveBootRuntime({ shellVersion: '0.1.0', builtinRuntimeDir: builtinDir });
    expect(otaBoot.source).toBe('ota');
    expect(otaBoot.version).toBe('0.1.1');
    expect(fs.readFileSync(otaBoot.rendererIndexHtml, 'utf8')).toContain('Studio v0.1.1');

    // 4. If a newer release requires Electron shell >= 0.2.0, Layer-2 defers to Layer-1 electron-updater
    const shellUpgradeCheck = store.canApplyViaPayloadOta({
      shellVersion: '0.1.0',
      currentEffectiveVersion: '0.1.1',
      remoteManifest: { ...remoteManifest, version: '0.2.0', minShellVersion: '0.2.0' },
    });
    expect(shellUpgradeCheck).toEqual({ eligible: false, reason: 'requires-newer-shell' });

    // 5. Simulated watchdog healthcheck failure triggers instant rollback to builtin v0.1.0
    store.markVersionFailed('0.1.1');
    const rolledBack = store.resolveBootRuntime({ shellVersion: '0.1.0', builtinRuntimeDir: builtinDir });
    expect(rolledBack.source).toBe('builtin');
    expect(rolledBack.version).toBe('0.1.0');
  });
});
