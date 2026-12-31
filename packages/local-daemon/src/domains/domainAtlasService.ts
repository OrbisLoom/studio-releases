import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  DomainAtlasEntry,
  DomainBalanceParam,
  DomainTestRunResult,
} from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

interface BalanceOverridesFile {
  version: 1;
  updatedAt: string;
  overrides: Record<string, Record<string, Record<string, number>>>; // domainId -> table -> key -> value
}

function titleCase(id: string): string {
  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

function extractHeaderSummary(src: string): { title?: string; summary?: string } {
  const block = /^\/\*\*([\s\S]*?)\*\//.exec(src.trim());
  if (!block) return {};
  const lines = block[1]
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l.length > 0 && !l.startsWith('@'));
  if (lines.length === 0) return {};
  const first = lines[0];
  const sep = /[：:（(—–-]/.exec(first);
  const title = sep && sep.index >= 2 && sep.index <= 26 ? first.slice(0, sep.index).trim() : first.slice(0, 26);
  const summary = lines.slice(0, 2).join(' ').slice(0, 180);
  return { title, summary };
}

/**
 * Extracts exported numeric tuning constants from a domain's `defs.ts` (e.g. `export const SETTLE = { walk: 1.5, ... }`)
 * using balanced brace scanning (so single-line string maps never swallow subsequent tables, and inline multi-prop lines
 * like `base: 2, perDays: 7` are all extracted accurately).
 */
function extractNumericTablesFromTs(
  sourceFile: string,
  src: string,
  domainOverrides: Record<string, Record<string, number>>,
): DomainBalanceParam[] {
  const out: DomainBalanceParam[] = [];
  const declRegex = /export\s+const\s+([A-Z][A-Z0-9_]{1,28})\s*(?::[^=]+)?=\s*\{/g;

  for (const m of src.matchAll(declRegex)) {
    const table = m[1];
    const openIdx = (m.index ?? 0) + m[0].length - 1;
    // Walk forward with balanced brace tracking (ignoring quotes & comments)
    let depth = 0;
    let closeIdx = -1;
    let inStr: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    for (let i = openIdx; i < src.length; i++) {
      const ch = src[i];
      const next = src[i + 1];
      if (inLineComment) {
        if (ch === '\n') inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx <= openIdx) continue;

    const body = src.slice(openIdx + 1, closeIdx);
    const lines = body.split(/\r?\n/);
    let lastComment = '';
    let nestedDepth = 0;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      // Track nested objects/arrays inside the table (only extract top-level numeric props)
      if (nestedDepth > 0) {
        for (const ch of line) {
          if (ch === '{') nestedDepth++;
          else if (ch === '}') nestedDepth = Math.max(0, nestedDepth - 1);
        }
        lastComment = '';
        continue;
      }

      const docMatch = /^\/\*\*?\s*(.+?)\s*\*\/$/.exec(line) || /^\/\/\s*(.+)$/.exec(line);
      if (docMatch) {
        lastComment = docMatch[1].replace(/[（(].*?[）)]/g, '').trim().slice(0, 36);
        continue;
      }

      // Skip lines that open nested object literals (e.g. `wolf: { id: 'wolf', ... }`)
      if (/[a-zA-Z0-9_]+\s*:\s*\{/.test(line)) {
        let delta = 0;
        for (const ch of line) {
          if (ch === '{') delta++;
          else if (ch === '}') delta--;
        }
        nestedDepth = Math.max(0, delta);
        lastComment = '';
        continue;
      }

      // Match one or multiple top-level `key: 123` numeric entries on the line (supporting `_` separators like `40_000`)
      const propMatches = [...line.matchAll(/(?:^|,\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(-?\d[\d_]*(?:\.\d+)?)(?=\s*(?:,|$|\/))/g)];
      if (propMatches.length > 0) {
        for (let idx = 0; idx < propMatches.length; idx++) {
          const key = propMatches[idx][1];
          const defaultValue = Number(propMatches[idx][2].replace(/_/g, ''));
          if (!Number.isFinite(defaultValue)) continue;
          const overrideVal = domainOverrides[table]?.[key];
          const overridden = typeof overrideVal === 'number' && Number.isFinite(overrideVal);
          out.push({
            key,
            table,
            label: propMatches.length === 1 && lastComment ? lastComment : key,
            value: overridden ? overrideVal : defaultValue,
            defaultValue,
            sourceFile,
            overridden,
          });
        }
        lastComment = '';
      } else if (!line.startsWith('*')) {
        lastComment = '';
      }
    }
  }
  return out.slice(0, 80);
}

/**
 * R3 Code-First Domain Atlas Service:
 * Automatically derives all gameplay domains from `src/domains/*`, matching Vitest suites,
 * design docs, numeric balance tables (`defs.ts` + `.orbis/balance-overrides.json`),
 * and CommandBus operations directly from the attached repository.
 */
export class DomainAtlasService {
  constructor(private readonly storage: NodeFsStorage) {}

  private overridesPath(): string | null {
    const root = this.storage.getActiveRootPath();
    if (!root) return null;
    return path.join(path.resolve(root), '.orbis', 'balance-overrides.json');
  }

  async readOverrides(): Promise<BalanceOverridesFile> {
    const p = this.overridesPath();
    if (!p) return { version: 1, updatedAt: new Date().toISOString(), overrides: {} };
    try {
      const parsed = JSON.parse(await fsp.readFile(p, 'utf8')) as BalanceOverridesFile;
      if (parsed && parsed.overrides && typeof parsed.overrides === 'object') return parsed;
    } catch {
      // none yet
    }
    return { version: 1, updatedAt: new Date().toISOString(), overrides: {} };
  }

  async writeOverrides(file: BalanceOverridesFile): Promise<BalanceOverridesFile> {
    const p = this.overridesPath();
    if (!p) throw new Error('No active repository');
    await fsp.mkdir(path.dirname(p), { recursive: true });
    const next: BalanceOverridesFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      overrides: file.overrides,
    };
    await fsp.writeFile(p, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  async updateBalanceOverride(
    domainId: string,
    table: string,
    key: string,
    value: number | null,
  ): Promise<BalanceOverridesFile> {
    const data = await this.readOverrides();
    if (value === null) {
      if (data.overrides[domainId]?.[table]) {
        delete data.overrides[domainId][table][key];
        if (Object.keys(data.overrides[domainId][table]).length === 0) delete data.overrides[domainId][table];
        if (Object.keys(data.overrides[domainId]).length === 0) delete data.overrides[domainId];
      }
    } else {
      data.overrides[domainId] ??= {};
      data.overrides[domainId][table] ??= {};
      data.overrides[domainId][table][key] = value;
    }
    return this.writeOverrides(data);
  }

  async resetDomainOverrides(domainId: string): Promise<BalanceOverridesFile> {
    const data = await this.readOverrides();
    delete data.overrides[domainId];
    return this.writeOverrides(data);
  }

  async scanDomains(): Promise<{ domains: DomainAtlasEntry[]; overrides: BalanceOverridesFile['overrides'] }> {
    const root = this.storage.getActiveRootPath();
    if (!root) return { domains: [], overrides: {} };
    const absRoot = path.resolve(root);
    const domainsRoot = path.join(absRoot, 'src', 'domains');
    if (!fs.existsSync(domainsRoot)) {
      return { domains: [], overrides: {} };
    }

    const overridesFile = await this.readOverrides();
    const designDocsDir = path.join(absRoot, 'docs', 'game-design');
    const allDesignDocs: Array<{ relPath: string; docNum: string | null; lowerPath: string; headLower: string }> = [];
    try {
      const entries = await fsp.readdir(designDocsDir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isFile() && e.name.endsWith('.md')) {
          const relPath = `docs/game-design/${e.name}`;
          const numMatch = /^(\d{2,3})[-_]/.exec(e.name);
          allDesignDocs.push({ relPath, docNum: numMatch?.[1] ?? null, lowerPath: relPath.toLowerCase(), headLower: '' });
        } else if (e.isDirectory() && e.name !== 'processes' && e.name !== 'gameplay-board') {
          const subDir = path.join(designDocsDir, e.name);
          const subEntries = await fsp.readdir(subDir, { withFileTypes: true }).catch(() => []);
          const numMatch = /^(\d{2,3})[-_]/.exec(e.name);
          for (const se of subEntries) {
            if (se.isFile() && se.name.endsWith('.md')) {
              const relPath = `docs/game-design/${e.name}/${se.name}`;
              const rawHead = await fsp.readFile(path.join(subDir, se.name), 'utf8').then((s) => s.slice(0, 1800).toLowerCase()).catch(() => '');
              allDesignDocs.push({
                relPath,
                docNum: numMatch?.[1] ?? null,
                lowerPath: relPath.toLowerCase(),
                headLower: rawHead,
              });
            }
          }
        }
      }
    } catch {
      // optional docs/game-design
    }

    const dirents = await fsp.readdir(domainsRoot, { withFileTypes: true });
    const domainDirs = dirents.filter((d) => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
    const domains: DomainAtlasEntry[] = [];

    for (const d of domainDirs) {
      const id = d.name;
      const absDir = path.join(domainsRoot, id);
      const fileEntries = await fsp.readdir(absDir, { withFileTypes: true });
      const files = fileEntries
        .filter((f) => f.isFile() && /\.(ts|tsx|json)$/.test(f.name))
        .map((f) => `src/domains/${id}/${f.name}`)
        .sort();

      let title = titleCase(id);
      let summary = '';
      const systems = new Set<string>();
      const commands = new Set<string>();
      const assetRefs = new Set<string>();
      const citedDocNums = new Set<string>();
      const balanceTables: DomainBalanceParam[] = [];
      const domainOverrides = overridesFile.overrides[id] ?? {};

      // Inspect files in preferred order so index.ts / plugin.ts / defs.ts give best titles
      const prioritized = [...files].sort((a, b) => {
        const rank = (p: string) =>
          p.endsWith('/index.ts') ? 0 : p.endsWith('/plugin.ts') ? 1 : p.endsWith('/defs.ts') ? 2 : 3;
        return rank(a) - rank(b) || a.localeCompare(b);
      });

      for (const rel of prioritized) {
        let src = '';
        try {
          src = await fsp.readFile(path.join(absRoot, rel), 'utf8');
        } catch {
          continue;
        }
        if (!summary) {
          const hdr = extractHeaderSummary(src);
          if (hdr.title) title = hdr.title;
          if (hdr.summary) summary = hdr.summary;
        }
        for (const m of src.matchAll(/(?:defineSystem|addSystem)\(\s*\{[\s\S]*?name\s*:\s*['"`]([^'"`]+)['"`]/g)) {
          systems.add(m[1]);
        }
        for (const m of src.matchAll(/(?:bus|COMMAND_BUS|commands)\.define\(\s*\{[\s\S]*?op\s*:\s*['"`]([^'"`]+)['"`]/g)) {
          commands.add(m[1]);
        }
        for (const m of src.matchAll(/op\s*:\s*['"`]([a-z][a-z0-9_]*\.[a-zA-Z0-9_.-]+)['"`]/g)) {
          commands.add(m[1]);
        }
        for (const m of src.matchAll(/[a-zA-Z0-9_.\-\/]+\.(?:glb|png|jpg|webp|wav|ogg)/gi)) {
          if (!m[0].includes('://')) assetRefs.add(m[0]);
        }
        for (const m of src.matchAll(/\bdoc\s+(\d{2,3})\b/gi)) {
          citedDocNums.add(m[1]);
        }
        if (rel.endsWith('/defs.ts') || rel.endsWith('Defs.ts')) {
          balanceTables.push(...extractNumericTablesFromTs(rel, src, domainOverrides));
        }
      }

      // Discover matching Vitest files under test/<id>/
      const testDir = path.join(absRoot, 'test', id);
      const testFiles: string[] = [];
      try {
        const tEntries = await fsp.readdir(testDir, { withFileTypes: true });
        for (const te of tEntries) {
          if (te.isFile() && /\.test\.tsx?$/.test(te.name)) {
            testFiles.push(`test/${id}/${te.name}`);
          }
        }
      } catch {
        // no dedicated test dir
      }

      const idLower = id.toLowerCase();
      const designDocs = allDesignDocs
        .filter(
          (doc) =>
            doc.lowerPath.includes(idLower) ||
            (doc.docNum !== null && citedDocNums.has(doc.docNum)) ||
            doc.headLower.includes(`src/domains/${idLower}`) ||
            doc.headLower.includes(`domains/${idLower}`),
        )
        .map((doc) => doc.relPath)
        .sort()
        .slice(0, 12);

      domains.push({
        id,
        name: title,
        summary: summary || `游戏逻辑域 src/domains/${id}（${files.length} 个源码文件）`,
        dirPath: `src/domains/${id}`,
        files,
        systems: Array.from(systems).sort(),
        commands: Array.from(commands).sort(),
        balanceTables,
        testFiles: testFiles.sort(),
        designDocs,
        assetRefs: Array.from(assetRefs).slice(0, 24),
      });
    }

    return { domains, overrides: overridesFile.overrides };
  }

  async runDomainTests(domainId: string): Promise<DomainTestRunResult> {
    const root = this.storage.getActiveRootPath();
    if (!root) throw new Error('No active repository');
    const { domains } = await this.scanDomains();
    const target = domains.find((d) => d.id === domainId);
    if (!target) throw new Error(`Domain not found: ${domainId}`);
    if (target.testFiles.length === 0) {
      return {
        domainId,
        ok: true,
        durationMs: 0,
        passed: 0,
        failed: 0,
        output: `No Vitest files found under test/${domainId}/`,
        ranAt: new Date().toISOString(),
      };
    }

    const startedAt = Date.now();
    // Canonicalize native filesystem casing on Windows (e.g. `d:\...` -> `D:\...`) so Vitest module IDs match 100%!
    const canonicalRoot = fs.realpathSync.native(root);
    const vitestBin = path.join(canonicalRoot, 'node_modules', 'vitest', 'vitest.mjs');
    const cmd = fs.existsSync(vitestBin)
      ? ['node', [vitestBin, 'run', ...target.testFiles]]
      : ['npx', ['vitest', 'run', ...target.testFiles]];

    const chunks: string[] = [];
    const exitCode = await new Promise<number>((resolve) => {
      const proc = spawn(cmd[0] as string, cmd[1] as string[], {
        cwd: canonicalRoot,
        shell: process.platform === 'win32' && cmd[0] === 'npx',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      });
      proc.stdout?.on('data', (b: Buffer) => chunks.push(b.toString('utf8')));
      proc.stderr?.on('data', (b: Buffer) => chunks.push(b.toString('utf8')));
      proc.on('close', (code) => resolve(code ?? 1));
      proc.on('error', (err) => {
        chunks.push(err.message);
        resolve(1);
      });
    });

    const rawOut = chunks.join('').replace(/\x1b\[[0-9;]*m/g, '');
    const passMatch = /(\d+)\s+passed/.exec(rawOut.split('Tests').slice(-1)[0] ?? rawOut);
    const failMatch = /(\d+)\s+failed/.exec(rawOut.split('Tests').slice(-1)[0] ?? rawOut);

    return {
      domainId,
      ok: exitCode === 0,
      durationMs: Date.now() - startedAt,
      passed: passMatch ? Number(passMatch[1]) : 0,
      failed: failMatch ? Number(failMatch[1]) : exitCode === 0 ? 0 : 1,
      output: rawOut.slice(-4000),
      ranAt: new Date().toISOString(),
    };
  }
}
