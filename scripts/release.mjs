#!/usr/bin/env node
/**
 * One-command release helper for OrbisLoom Studio (`https://github.com/OrbisLoom/studio`).
 *
 * Strictly enforces repository versioning discipline (`AGENTS.md`):
 *   - Default bump is `patch` ONLY (`0.1.0 -> 0.1.1`).
 *   - `minor` or `major` bumps are refused unless explicitly confirmed with `--confirm-minor` / `--confirm-major`.
 *
 * Workflow:
 *   1. Verifies clean Git working tree (unless `--dry-run` or `--allow-dirty`)
 *   2. Runs full quality gates: `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pack:payload` smoke check
 *   3. Syncs `version` across root `package.json` and all `packages/<pkg>/package.json`
 *   4. Commits `chore(release): v<ver>` and tags `v<ver>`
 *   5. Pushes `origin main --follow-tags` -> triggers `.github/workflows/release.yml`
 *      (Windows NSIS `.exe` + macOS `.dmg`/`.zip` + `.blockmap` + Layer-2 `studio-payload-<ver>.tar.gz` -> GitHub Releases)
 *
 * Usage:
 *   pnpm release                    # bump patch (0.1.0 -> 0.1.1), commit, tag & push
 *   pnpm release:dry                # run all gates + payload pack check without changing version or pushing
 *   node scripts/release.mjs 0.1.2  # explicit patch version
 *   node scripts/release.mjs --no-push
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_PKG_PATH = path.join(ROOT, 'package.json');

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const dryRun = flags.has('--dry-run');
const noPush = flags.has('--no-push');
const noTag = flags.has('--no-tag');
const allowDirty = flags.has('--allow-dirty');
const confirmMinor = flags.has('--confirm-minor');
const confirmMajor = flags.has('--confirm-major');

const bumpArg = args.find((a) => !a.startsWith('--')) || 'patch';
const semverRe = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function run(cmd, cwd = ROOT) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

function capture(cmd, cwd = ROOT) {
  return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function computeNextVersion(current, spec) {
  const curMatch = semverRe.exec(current);
  if (!curMatch) throw new Error(`Invalid current version in package.json: "${current}"`);
  const maj = Number(curMatch[1]);
  const min = Number(curMatch[2]);
  const pat = Number(curMatch[3]);

  if (spec === 'patch') {
    return `${maj}.${min}.${pat + 1}`;
  }
  if (spec === 'minor') {
    if (!confirmMinor) {
      throw new Error(
        '仓库版本纪律：日常发版默认只递增 patch (0.x.y)。如已与用户确认升级 minor，请显式传入 --confirm-minor。',
      );
    }
    return `${maj}.${min + 1}.0`;
  }
  if (spec === 'major') {
    if (!confirmMajor) {
      throw new Error(
        '仓库版本纪律：严禁擅自跳 major。如已与用户确认升级 major，请显式传入 --confirm-major。',
      );
    }
    return `${maj + 1}.0.0`;
  }

  const expMatch = semverRe.exec(spec);
  if (!expMatch) {
    throw new Error(`无效版本参数 "${spec}"。支持: patch (默认) | 具体版本号 (如 0.1.1)`);
  }
  const nextMaj = Number(expMatch[1]);
  const nextMin = Number(expMatch[2]);
  if (nextMaj > maj && !confirmMajor) {
    throw new Error(`目标版本 ${spec} 跨越了 major (${current} -> ${spec})，请确认后传入 --confirm-major。`);
  }
  if (nextMaj === maj && nextMin > min && !confirmMinor) {
    throw new Error(`目标版本 ${spec} 跨越了 minor (${current} -> ${spec})，请确认后传入 --confirm-minor。`);
  }
  return spec;
}

function collectWorkspacePackageJsons() {
  const pkgsDir = path.join(ROOT, 'packages');
  const files = [ROOT_PKG_PATH];
  for (const ent of fs.readdirSync(pkgsDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const p = path.join(pkgsDir, ent.name, 'package.json');
    if (fs.existsSync(p)) files.push(p);
  }
  return files;
}

function updateVersionAcrossMonorepo(nextVersion) {
  const pkgFiles = collectWorkspacePackageJsons();
  for (const file of pkgFiles) {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.version = nextVersion;
    fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`, 'utf8');
  }
  return pkgFiles.map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
}

function main() {
  const rootPkg = JSON.parse(fs.readFileSync(ROOT_PKG_PATH, 'utf8'));
  const currentVersion = rootPkg.version;
  const nextVersion = computeNextVersion(currentVersion, bumpArg);

  console.log(`\n=== OrbisLoom Studio Release Pipeline ===`);
  console.log(`  Current version : v${currentVersion}`);
  console.log(`  Target version  : v${nextVersion}${dryRun ? ' (DRY RUN)' : ''}`);

  if (!dryRun && !allowDirty) {
    const dirty = capture('git status --porcelain');
    if (dirty) {
      console.error('\n[release] Git 工作区有未提交改动，请先提交或暂存后再执行 pnpm release（或使用 pnpm release:dry 演练）：');
      console.error(dirty);
      process.exit(1);
    }
  }

  // 1. Quality gates (build first so workspace .d.ts declarations exist on clean checkouts)
  run('pnpm build');
  run('pnpm typecheck');
  run('pnpm test');
  run('pnpm --filter @orbisloom/studio-desktop pack:payload');

  if (dryRun) {
    console.log(`\n[release:dry] 全部门禁、构建与双层热更 Payload 打包验证通过！(v${currentVersion} -> 预演 v${nextVersion})`);
    return;
  }

  // 2. Sync version across monorepo packages
  const updatedFiles = updateVersionAcrossMonorepo(nextVersion);
  console.log(`[release] Synced v${nextVersion} across ${updatedFiles.length} package.json files`);

  // 3. Commit & tag
  run(`git add ${updatedFiles.map((f) => `"${f}"`).join(' ')}`);
  run(`git commit -m "chore(release): v${nextVersion}"`);
  if (!noTag) {
    run(`git tag -a v${nextVersion} -m "OrbisLoom Studio v${nextVersion}"`);
  }

  if (noPush) {
    console.log(`\n[release] 已在本地创建提交与标签 v${nextVersion} (--no-push)。`);
    return;
  }

  const branch = capture('git rev-parse --abbrev-ref HEAD') || 'main';
  run(`git push origin ${branch} --follow-tags`);
  console.log(`\n[release] v${nextVersion} 已推送至 origin/${branch}！GitHub Actions 正在自动构建 Windows / macOS 安装包与双层 OTA 热更源。`);
}

main();
