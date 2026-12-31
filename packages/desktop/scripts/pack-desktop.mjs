#!/usr/bin/env node
/**
 * Unified Cross-Platform Desktop & Dual-Layer OTA Release Packager for OrbisLoom Studio.
 *
 * Produces into `orbisloom-studio/release/`:
 *   1. Layer-1 Native Installers & Differential Update Metadata (`electron-updater`):
 *      - Windows: `OrbisLoom-Studio-Setup-<ver>-win-x64.exe` + `.blockmap` + `latest.yml` + Portable `.zip`
 *      - macOS:   `OrbisLoom-Studio-<ver>-mac-<arch>.dmg` + `.zip` + `.blockmap` + `latest-mac.yml`
 *      - Linux:   `OrbisLoom-Studio-<ver>-linux-x64.AppImage` + `latest-linux.yml`
 *   2. Layer-2 Instant Payload OTA Bundle (~1.5 MB UI + Daemon hot-upgrade):
 *      - `studio-payload-<ver>.tar.gz`
 *      - `studio-payload-latest.json` (SHA-256 + optional Ed25519 signature)
 *   3. `SHA256SUMS.txt`
 *
 * Flags:
 *   --win / --mac / --linux   Target OS (defaults to current host OS)
 *   --dir                     Build unpacked app directory only (fast smoke verification)
 *   --payload-only            Build `dist-runtime/` + Layer-2 `studio-payload-*.tar.gz` only
 *   --skip-build              Skip running `pnpm build` first
 *   --min-shell=<ver>         Minimum Electron shell version required for Layer-2 OTA (default: 0.1.0)
 *   --keygen                  Generate a fresh Ed25519 keypair for ORBIS_OTA_PUBLIC_KEY / ORBIS_OTA_PRIVATE_KEY
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');
const studioAppDist = path.join(rootDir, 'packages/studio-app/dist');
const daemonDir = path.join(rootDir, 'packages/local-daemon');
const buildResDir = path.join(desktopDir, 'build');
const distRuntimeDir = path.join(desktopDir, 'dist-runtime');
const stageDir = path.join(desktopDir, '.stage-pack');
const releaseDir = path.join(rootDir, 'release');

const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs.filter((a) => !a.includes('=')));
const skipBuild = flags.has('--skip-build');
const keepStage = flags.has('--keep-stage');
const dirOnly = flags.has('--dir');
const payloadOnly = flags.has('--payload-only');

if (flags.has('--keygen')) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  console.log('=== OrbisLoom Studio Layer-2 OTA Ed25519 Keypair ===\n');
  console.log('# 1. Public Key (set as GitHub Actions Variable / Secret ORBIS_OTA_PUBLIC_KEY):');
  console.log(publicKey.trim());
  console.log('\n# 2. Private Key (keep SECRET in GitHub Actions Secret ORBIS_OTA_PRIVATE_KEY):');
  console.log(privateKey.trim());
  process.exit(0);
}

const targetPlatform = flags.has('--mac')
  ? 'darwin'
  : flags.has('--linux')
    ? 'linux'
    : flags.has('--win')
      ? 'win32'
      : process.platform;

const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = rootPkg.version || '0.1.0';
const minShellFlag = rawArgs.find((a) => a.startsWith('--min-shell='));
const minShellVersion = minShellFlag ? minShellFlag.slice('--min-shell='.length).trim() : '0.1.0';

function run(cmd, cwd = rootDir) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

function copyDereferenced(src, dest) {
  fs.cpSync(src, dest, { recursive: true, dereference: true, force: true });
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function collectFilesSorted(baseDir, relPrefix = '', out = []) {
  const abs = relPrefix ? path.join(baseDir, ...relPrefix.split('/')) : baseDir;
  const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) collectFilesSorted(baseDir, rel, out);
    else if (ent.isFile()) out.push(rel);
  }
  return out;
}

function writeOctal(buf, offset, length, value) {
  const str = Math.max(0, Math.floor(value)).toString(8).padStart(length - 1, '0');
  buf.write(str.slice(-(length - 1)), offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function packDirectoryToTarGz(dir) {
  const relFiles = collectFilesSorted(dir);
  const blocks = [];
  const fixedMtime = 1735689600;

  for (const relPosix of relFiles) {
    const absPath = path.join(dir, ...relPosix.split('/'));
    const content = fs.readFileSync(absPath);
    const mode = relPosix.endsWith('.mjs') ? 0o755 : 0o644;

    const header = Buffer.alloc(512, 0);
    let name = relPosix;
    let prefix = '';
    if (Buffer.byteLength(name, 'utf8') > 100) {
      const idx = name.lastIndexOf('/');
      prefix = name.slice(0, idx);
      name = name.slice(idx + 1);
    }
    header.write(name, 0, Math.min(100, Buffer.byteLength(name)), 'utf8');
    writeOctal(header, 100, 8, mode);
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    writeOctal(header, 124, 12, content.length);
    writeOctal(header, 136, 12, fixedMtime);
    header.fill(0x20, 148, 156);
    header[156] = '0'.charCodeAt(0);
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    if (prefix) header.write(prefix, 345, Math.min(155, Buffer.byteLength(prefix)), 'utf8');

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    header.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
    header[154] = 0;
    header[155] = 0x20;

    blocks.push(header, content);
    const rem = content.length % 512;
    if (rem > 0) blocks.push(Buffer.alloc(512 - rem, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks), { level: 9 });
}

async function buildSelfContainedRuntime() {
  console.log(`[pack] Building self-contained runtime payload (v${version}, minShell=${minShellVersion})...`);
  fs.rmSync(distRuntimeDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(distRuntimeDir, 'renderer'), { recursive: true });

  // 1. Bundle studio-daemon + studio-protocol + open-game-protocol + vertecs + ws -> daemon.mjs
  await esbuild.build({
    entryPoints: [path.join(daemonDir, 'src/index.ts')],
    outfile: path.join(distRuntimeDir, 'daemon.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: false,
    minify: false,
    external: ['esbuild'],
    banner: {
      js: [
        "import { createRequire as __orbisDaemonRequire } from 'node:module';",
        'const require = __orbisDaemonRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  // 2. Bundle zero-dependency MCP stdio proxy -> orbisloom-mcp.mjs
  await esbuild.build({
    entryPoints: [path.join(daemonDir, 'src/mcp/stdioBin.ts')],
    outfile: path.join(distRuntimeDir, 'orbisloom-mcp.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    sourcemap: false,
    minify: false,
  });

  // 3. Copy built studio-app SPA
  copyDereferenced(studioAppDist, path.join(distRuntimeDir, 'renderer'));

  // 4. Compute per-file SHA-256 integrity map & write runtime-manifest.json
  const files = {};
  for (const rel of collectFilesSorted(distRuntimeDir)) {
    if (rel === 'runtime-manifest.json') continue;
    files[rel] = sha256File(path.join(distRuntimeDir, ...rel.split('/')));
  }
  const runtimeManifest = {
    schema: 'orbisloom.runtime-payload/v1',
    version,
    minShellVersion,
    builtAt: new Date().toISOString(),
    files,
  };
  fs.writeFileSync(
    path.join(distRuntimeDir, 'runtime-manifest.json'),
    `${JSON.stringify(runtimeManifest, null, 2)}\n`,
    'utf8',
  );
  console.log(`[pack] Built dist-runtime (${Object.keys(files).length} verified files)`);
}

function packAndSignOtaPayload() {
  fs.mkdirSync(releaseDir, { recursive: true });
  const assetName = `studio-payload-${version}.tar.gz`;
  const tarGzBuf = packDirectoryToTarGz(distRuntimeDir);
  const outTarPath = path.join(releaseDir, assetName);
  fs.writeFileSync(outTarPath, tarGzBuf);

  const sha256 = sha256Buffer(tarGzBuf);
  const releaseBaseUrl = (
    process.env.ORBIS_RELEASE_BASE_URL?.trim() || 'https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio'
  ).replace(/\/+$/, '');
  const downloadUrl = `${releaseBaseUrl}/${assetName}`;

  let signature;
  const privKey = process.env.ORBIS_OTA_PRIVATE_KEY?.trim();
  if (privKey) {
    const msg = Buffer.from(`orbisloom-ota-v1:${version}:${minShellVersion}:${sha256.toLowerCase()}`, 'utf8');
    const sig = crypto.sign(null, msg, privKey);
    signature = `ed25519:${sig.toString('base64')}`;
    console.log('[pack] Signed Layer-2 OTA payload with Ed25519 private key');
  }

  const otaManifest = {
    schema: 'orbisloom.ota-manifest/v1',
    version,
    minShellVersion,
    publishedAt: new Date().toISOString(),
    assetName,
    downloadUrl,
    sizeBytes: tarGzBuf.length,
    sha256,
    ...(signature ? { signature } : {}),
  };

  fs.writeFileSync(
    path.join(releaseDir, 'studio-payload-latest.json'),
    `${JSON.stringify(otaManifest, null, 2)}\n`,
    'utf8',
  );
  console.log(
    `[pack] Packed Layer-2 OTA bundle: ${assetName} (${(tarGzBuf.length / (1024 * 1024)).toFixed(2)} MB, sha256=${sha256.slice(0, 12)}…)`,
  );
}

function resolveNativeEsbuildSubpackages(esbuildPkgPath, targetOs) {
  const esbuildRequire = createRequire(esbuildPkgPath);
  const candidatesByOs = {
    win32: ['@esbuild/win32-x64', '@esbuild/win32-arm64'],
    darwin: ['@esbuild/darwin-arm64', '@esbuild/darwin-x64'],
    linux: ['@esbuild/linux-x64', '@esbuild/linux-arm64'],
  };
  const found = [];
  for (const pkgName of candidatesByOs[targetOs] || []) {
    try {
      const resolved = esbuildRequire.resolve(`${pkgName}/package.json`);
      found.push({ pkgName, dir: path.dirname(resolved) });
    } catch {
      // architecture not installed on current host
    }
  }
  if (found.length === 0) {
    throw new Error(`No native @esbuild/* binary found for target platform "${targetOs}"`);
  }
  return found;
}

async function main() {
  console.log(`\n=== OrbisLoom Studio Release Packager (v${version}, target=${targetPlatform}) ===`);

  if (!skipBuild) {
    run('pnpm build', rootDir);
  }

  if (!fs.existsSync(path.join(studioAppDist, 'index.html'))) {
    throw new Error(`Missing built studio-app at ${studioAppDist}. Run pnpm build first.`);
  }

  // Ensure icons exist
  if (!fs.existsSync(path.join(buildResDir, 'icon.ico')) || !fs.existsSync(path.join(buildResDir, 'icon.icns'))) {
    run('node scripts/build-icons.mjs', desktopDir);
  }

  // Build self-contained runtime + Layer-2 OTA payload
  await buildSelfContainedRuntime();
  packAndSignOtaPayload();

  if (payloadOnly) {
    return;
  }

  // Detect Electron & esbuild versions
  const desktopRequire = createRequire(path.join(desktopDir, 'package.json'));
  const electronPkg = JSON.parse(fs.readFileSync(desktopRequire.resolve('electron/package.json'), 'utf8'));
  const electronVersion = electronPkg.version;

  const daemonRequire = createRequire(path.join(daemonDir, 'package.json'));
  const esbuildPkgPath = daemonRequire.resolve('esbuild/package.json');
  const esbuildDir = path.dirname(esbuildPkgPath);
  const esbuildPkg = JSON.parse(fs.readFileSync(esbuildPkgPath, 'utf8'));
  const nativeEsbuilds = resolveNativeEsbuildSubpackages(esbuildPkgPath, targetPlatform);

  // Stage clean zero-symlink directory for electron-builder
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(stageDir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'extra-resources/mcp'), { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'node_modules/@esbuild'), { recursive: true });

  const otaPubKey = process.env.ORBIS_OTA_PUBLIC_KEY?.trim() || '';
  console.log(`[pack] Bundling Electron shell main process (Electron v${electronVersion})...`);
  await esbuild.build({
    entryPoints: [path.join(desktopDir, 'src/main.ts')],
    outfile: path.join(stageDir, 'dist/main.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: false,
    minify: false,
    // Bundle electron-updater into main.mjs; keep electron, esbuild & dev fallback external
    external: ['electron', 'esbuild', '@orbisloom/studio-daemon'],
    define: {
      ...(otaPubKey ? { 'process.env.ORBIS_OTA_PUBLIC_KEY': JSON.stringify(otaPubKey) } : {}),
    },
    banner: {
      js: [
        "import { createRequire as __orbisShellRequire } from 'node:module';",
        'const require = __orbisShellRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  // Copy preload, icons, self-contained runtime payload, and extraResources MCP proxy
  fs.copyFileSync(path.join(desktopDir, 'src/preload.cjs'), path.join(stageDir, 'dist/preload.cjs'));
  fs.copyFileSync(path.join(buildResDir, 'icon.ico'), path.join(stageDir, 'dist/icon.ico'));
  fs.copyFileSync(path.join(buildResDir, 'icon.png'), path.join(stageDir, 'dist/icon.png'));
  fs.copyFileSync(path.join(buildResDir, 'icon.icns'), path.join(stageDir, 'dist/icon.icns'));
  copyDereferenced(distRuntimeDir, path.join(stageDir, 'dist/runtime'));
  fs.copyFileSync(
    path.join(distRuntimeDir, 'orbisloom-mcp.mjs'),
    path.join(stageDir, 'extra-resources/mcp/stdioBin.mjs'),
  );
  const releaseBaseUrl = (
    process.env.ORBIS_RELEASE_BASE_URL?.trim() || 'https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio'
  ).replace(/\/+$/, '');
  fs.writeFileSync(
    path.join(stageDir, 'extra-resources/app-update.yml'),
    [
      'provider: generic',
      `url: ${releaseBaseUrl}`,
      'updaterCacheDirName: orbisloom-studio-updater',
      '',
    ].join('\n'),
    'utf8',
  );

  // Copy runtime esbuild + native @esbuild/* binaries
  copyDereferenced(esbuildDir, path.join(stageDir, 'node_modules/esbuild'));
  for (const sub of nativeEsbuilds) {
    const shortName = sub.pkgName.split('/')[1];
    copyDereferenced(sub.dir, path.join(stageDir, 'node_modules/@esbuild', shortName));
  }

  const stagedPkg = {
    name: 'orbisloom-studio',
    version,
    description: rootPkg.description,
    author: 'OrbisLoom',
    homepage: 'https://github.com/OrbisLoom/studio',
    type: 'module',
    main: './dist/main.mjs',
    dependencies: {
      esbuild: esbuildPkg.version,
    },
  };
  fs.writeFileSync(path.join(stageDir, 'package.json'), `${JSON.stringify(stagedPkg, null, 2)}\n`, 'utf8');

  const hasWindowsCodeSignCert = Boolean(process.env.CSC_LINK);
  const builderConfig = {
    appId: 'com.orbisloom.studio',
    productName: 'OrbisLoom Studio',
    electronVersion,
    npmRebuild: false,
    asar: true,
    asarUnpack: ['node_modules/esbuild/**', 'node_modules/@esbuild/**'],
    files: ['dist/**', 'node_modules/esbuild/**', 'node_modules/@esbuild/**', 'package.json'],
    extraResources: [
      { from: 'extra-resources/mcp', to: 'mcp' },
      { from: 'extra-resources/app-update.yml', to: 'app-update.yml' },
    ],
    directories: { output: releaseDir },
    publish: [
      {
        provider: 'generic',
        url: releaseBaseUrl,
      },
    ],
    win: {
      target: [
        { target: 'nsis', arch: ['x64'] },
        { target: 'zip', arch: ['x64'] },
      ],
      icon: path.join(stageDir, 'dist/icon.ico'),
      // When no Authenticode cert is configured, skip winCodeSign download (which requires Windows admin symlink privilege)
      // while NSIS installer & BrowserWindow still display our custom icon.ico cleanly
      ...(hasWindowsCodeSignCert ? {} : { signAndEditExecutable: false }),
      artifactName: 'OrbisLoom-Studio-${version}-win-${arch}.${ext}',
    },
    nsis: {
      oneClick: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      installerIcon: path.join(stageDir, 'dist/icon.ico'),
      uninstallerIcon: path.join(stageDir, 'dist/icon.ico'),
      shortcutName: 'OrbisLoom Studio',
      differentialPackage: true,
      artifactName: 'OrbisLoom-Studio-Setup-${version}-win-${arch}.${ext}',
    },
    mac: {
      category: 'public.app-category.developer-tools',
      icon: path.join(stageDir, 'dist/icon.icns'),
      target: ['dmg', 'zip'],
      artifactName: 'OrbisLoom-Studio-${version}-mac-${arch}.${ext}',
    },
    linux: {
      category: 'Development',
      icon: path.join(stageDir, 'dist/icon.png'),
      target: ['AppImage'],
      artifactName: 'OrbisLoom-Studio-${version}-linux-${arch}.${ext}',
    },
  };
  const builderConfigPath = path.join(stageDir, 'electron-builder.json');
  fs.writeFileSync(builderConfigPath, `${JSON.stringify(builderConfig, null, 2)}\n`, 'utf8');

  const builderBin = path.join(
    desktopDir,
    'node_modules/.bin',
    process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder',
  );
  const platformFlag =
    targetPlatform === 'darwin' ? '--mac' : targetPlatform === 'linux' ? '--linux' : '--win';
  const builderArgs = [
    platformFlag,
    ...(dirOnly ? ['--dir'] : ['--publish', 'never']),
    '--projectDir',
    stageDir,
    '--config',
    builderConfigPath,
  ];

  console.log(`[pack] Running electron-builder (${builderArgs.join(' ')})...`);
  const res = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : builderBin,
    process.platform === 'win32' ? ['/d', '/s', '/c', builderBin, ...builderArgs] : builderArgs,
    {
      cwd: desktopDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        CSC_IDENTITY_AUTO_DISCOVERY: hasWindowsCodeSignCert ? 'true' : 'false',
      },
    },
  );
  if (res.status !== 0) {
    throw new Error(`electron-builder exited with code ${res.status}`);
  }

  // Generate SHA256SUMS.txt
  const checksumTargets = fs
    .readdirSync(releaseDir)
    .filter(
      (f) =>
        f.endsWith('.exe') ||
        f.endsWith('.dmg') ||
        f.endsWith('.zip') ||
        f.endsWith('.AppImage') ||
        f.endsWith('.tar.gz') ||
        f.endsWith('.blockmap'),
    )
    .sort();

  if (checksumTargets.length > 0) {
    const lines = checksumTargets.map((name) => {
      const full = path.join(releaseDir, name);
      const sizeMb = (fs.statSync(full).size / (1024 * 1024)).toFixed(2);
      console.log(`[pack] Release artifact: ${name} (${sizeMb} MB)`);
      return `${sha256File(full)}  ${name}`;
    });
    fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf8');
  }

  if (!keepStage) {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n[pack] Release packaging failed:', err);
  process.exit(1);
});
