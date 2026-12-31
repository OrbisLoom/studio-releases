import crypto from 'node:crypto';
import {
  normalizeProcessCard,
  type GameplayProcessCard,
  type GameplayProcessStatus,
  type ProcessQuestion,
  type ProcessTunableParam,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

export interface CreateProcessInput {
  id?: string;
  title?: string;
  rawIdea: string;
  summary?: string;
  triggers?: string[];
  emits?: string[];
  reads?: string[];
  writes?: string[];
}

export interface UpdateProcessPatch {
  title?: string;
  status?: GameplayProcessStatus;
  enabled?: boolean;
  rawIdea?: string;
  summary?: string;
  questions?: ProcessQuestion[];
  triggers?: string[];
  emits?: string[];
  reads?: string[];
  writes?: string[];
  params?: ProcessTunableParam[];
  scripts?: string[];
  pluginIds?: string[];
  systemNames?: string[];
}

function slugifyId(text: string): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  if (ascii.length >= 2) return ascii;
  return `proc_${crypto.createHash('sha1').update(text).digest('hex').slice(0, 8)}`;
}

interface ExtractedScriptSignals {
  hash: string;
  pluginIds: string[];
  systemNames: string[];
  emits: string[];
  triggers: string[];
  reads: string[];
  writes: string[];
}

/**
 * Extracts real runtime signals directly from linked TypeScript gameplay scripts
 * so `realized` Story Board cards derive true causal edges & data couplings
 * instead of relying on stale hand-maintained Markdown frontmatter.
 */
function extractSignalsFromSource(src: string): Omit<ExtractedScriptSignals, 'hash'> {
  const pluginIds = [
    ...Array.from(src.matchAll(/definePlugin\(\s*\{[\s\S]*?id\s*:\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/Plugin\s*=\s*\{[\s\S]*?id\s*:\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
  ];
  const systemNames = [
    ...Array.from(src.matchAll(/defineSystem\(\s*\{[\s\S]*?name\s*:\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/addSystem\(\s*\{[\s\S]*?name\s*:\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
  ];
  const emits = [
    ...Array.from(src.matchAll(/emitEvent\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/\.emit\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
  ];
  const triggers = [
    ...Array.from(src.matchAll(/onEvent\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/ctx\.effect\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/\.on\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
  ];
  const reads = [
    ...Array.from(src.matchAll(/getEntitiesByTag\(\s*['"`]([^'"`]+)['"`]\s*\)/g)).map((m) => `#${m[1]}`),
    ...Array.from(src.matchAll(/readData\(\s*['"`]([^'"`]+)['"`]\s*\)/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/reads\s*:\s*\[([^\]]+)\]/g)).flatMap((m) =>
      Array.from(m[1].matchAll(/['"`]([^'"`]+)['"`]/g)).map((x) => x[1]),
    ),
  ];
  const writes = [
    ...Array.from(src.matchAll(/writeData\(\s*['"`]([^'"`]+)['"`]/g)).map((m) => m[1]),
    ...Array.from(src.matchAll(/writes\s*:\s*\[([^\]]+)\]/g)).flatMap((m) =>
      Array.from(m[1].matchAll(/['"`]([^'"`]+)['"`]/g)).map((x) => x[1]),
    ),
  ];
  return {
    pluginIds: Array.from(new Set(pluginIds)),
    systemNames: Array.from(new Set(systemNames)),
    emits: Array.from(new Set(emits)),
    triggers: Array.from(new Set(triggers)),
    reads: Array.from(new Set(reads)),
    writes: Array.from(new Set(writes)),
  };
}

/**
 * Serializes a GameplayProcessCard into a clean, human-readable & Git-diffable Markdown file
 * (`logic/processes/<id>.md`) with a single structured JSON metadata block + readable prose.
 */
export function serializeProcessMarkdown(card: GameplayProcessCard): string {
  const meta = {
    id: card.id,
    title: card.title,
    status: card.status,
    enabled: card.enabled,
    triggers: card.triggers,
    emits: card.emits,
    reads: card.reads,
    writes: card.writes,
    params: card.params,
    scripts: card.scripts,
    scriptHash: card.scriptHash,
    pluginIds: card.pluginIds,
    systemNames: card.systemNames,
    questions: card.questions,
    updatedAt: card.updatedAt,
  };

  const lines: string[] = [];
  lines.push('---');
  lines.push(`orbis-process: ${JSON.stringify(meta)}`);
  lines.push('---');
  lines.push('');
  lines.push(`# ${card.title}`);
  lines.push('');
  if (card.summary.trim()) {
    lines.push('## 玩法说明');
    lines.push(card.summary.trim());
    lines.push('');
  }
  if (card.rawIdea.trim()) {
    lines.push('## 原始想法');
    lines.push(card.rawIdea.trim());
    lines.push('');
  }
  return lines.join('\n');
}

export function parseProcessMarkdown(fallbackId: string, rawText: string): GameplayProcessCard {
  let metaObj: Record<string, unknown> = { id: fallbackId };
  let body = rawText;

  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(rawText);
  if (fmMatch) {
    const fmContent = fmMatch[1];
    body = fmMatch[2];
    const jsonLine = /^orbis-process:\s*(.+)$/m.exec(fmContent);
    if (jsonLine) {
      try {
        metaObj = JSON.parse(jsonLine[1]) as Record<string, unknown>;
      } catch {
        // fallback to simple parsing
      }
    }
  }

  let summary = typeof metaObj.summary === 'string' ? metaObj.summary : '';
  let rawIdea = typeof metaObj.rawIdea === 'string' ? metaObj.rawIdea : '';

  const summaryMatch = /##\s*玩法说明\r?\n([\s\S]*?)(?=\r?\n##\s|$)/.exec(body);
  if (summaryMatch) summary = summaryMatch[1].trim();
  const ideaMatch = /##\s*原始想法\r?\n([\s\S]*?)(?=\r?\n##\s|$)/.exec(body);
  if (ideaMatch) rawIdea = ideaMatch[1].trim();

  if (!summary && !rawIdea && body.trim()) {
    const stripped = body.replace(/^#\s+.*$/m, '').trim();
    rawIdea = stripped;
  }

  return normalizeProcessCard({
    ...metaObj,
    id: typeof metaObj.id === 'string' && metaObj.id ? metaObj.id : fallbackId,
    summary,
    rawIdea,
  });
}

/**
 * Manages Natural-Language Gameplay Process Cards stored under `logic/processes/*.md`.
 * - Enforces defaults-table normalization (`normalizeProcessCard`).
 * - Automatically reconciles `realized` cards against actual TypeScript script files on disk
 *   (computing `scriptHash` drift + auto-extracting real `emits / triggers / reads / writes / systems`).
 */
export interface ProcessServiceOptions {
  /**
   * In `companion-repo` mode, forwards tunable process card params (e.g. `settlement / SETTLE / secPerHour`)
   * directly to R3 DomainAtlas balance overrides + R4 live `/ws/devtools` 0ms table patching.
   */
  onBalanceParamChange?: (patch: {
    domainId: string;
    table: string;
    key: string;
    value: number;
  }) => Promise<void> | void;
}

export class ProcessService {
  private readonly storage: NodeFsStorage;
  private readonly onBalanceParamChange?: ProcessServiceOptions['onBalanceParamChange'];

  constructor(storage: NodeFsStorage, opts: ProcessServiceOptions = {}) {
    this.storage = storage;
    this.onBalanceParamChange = opts.onBalanceParamChange;
  }

  private processDir(): string {
    return this.storage.getProcessDir();
  }

  private async inspectLinkedScripts(scripts: string[]): Promise<ExtractedScriptSignals> {
    const hash = crypto.createHash('sha256');
    const pluginIds = new Set<string>();
    const systemNames = new Set<string>();
    const emits = new Set<string>();
    const triggers = new Set<string>();
    const reads = new Set<string>();
    const writes = new Set<string>();

    for (const relPath of scripts) {
      const content = (await this.storage.readText(relPath)) ?? '';
      hash.update(`${relPath}:${content}\n`);
      const sig = extractSignalsFromSource(content);
      sig.pluginIds.forEach((x) => pluginIds.add(x));
      sig.systemNames.forEach((x) => systemNames.add(x));
      sig.emits.forEach((x) => emits.add(x));
      sig.triggers.forEach((x) => triggers.add(x));
      sig.reads.forEach((x) => reads.add(x));
      sig.writes.forEach((x) => writes.add(x));
    }

    return {
      hash: scripts.length > 0 ? hash.digest('hex').slice(0, 16) : '',
      pluginIds: Array.from(pluginIds),
      systemNames: Array.from(systemNames),
      emits: Array.from(emits),
      triggers: Array.from(triggers),
      reads: Array.from(reads),
      writes: Array.from(writes),
    };
  }

  private async reconcileCard(card: GameplayProcessCard): Promise<GameplayProcessCard> {
    if (card.scripts.length === 0) return { ...card, drifted: false };
    const sig = await this.inspectLinkedScripts(card.scripts);
    const drifted = Boolean(card.scriptHash && sig.hash && card.scriptHash !== sig.hash);
    if (card.status === 'realized') {
      return normalizeProcessCard({
        ...card,
        drifted,
        pluginIds: sig.pluginIds.length > 0 ? sig.pluginIds : card.pluginIds,
        systemNames: sig.systemNames.length > 0 ? sig.systemNames : card.systemNames,
        emits: sig.emits.length > 0 ? sig.emits : card.emits,
        triggers: sig.triggers.length > 0 ? sig.triggers : card.triggers,
        reads: sig.reads.length > 0 ? sig.reads : card.reads,
        writes: sig.writes.length > 0 ? sig.writes : card.writes,
      });
    }
    return { ...card, drifted };
  }

  async listProcesses(): Promise<GameplayProcessCard[]> {
    const dir = this.processDir();
    const prefix = `${dir}/`;
    const files = await this.storage.listFiles(prefix);
    const cards: GameplayProcessCard[] = [];
    for (const f of files) {
      if (!f.path.endsWith('.md')) continue;
      const raw = await this.storage.readText(f.path);
      if (!raw) continue;
      const fallbackId = f.path.slice(prefix.length).replace(/\.md$/, '');
      const parsed = parseProcessMarkdown(fallbackId, raw);
      cards.push(await this.reconcileCard(parsed));
    }
    return cards.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  }

  async getProcess(id: string): Promise<GameplayProcessCard | null> {
    const cleanId = id.trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const raw = await this.storage.readText(`${this.processDir()}/${cleanId}.md`);
    if (!raw) return null;
    return this.reconcileCard(parseProcessMarkdown(cleanId, raw));
  }

  async createProcess(input: CreateProcessInput): Promise<GameplayProcessCard> {
    const rawIdea = input.rawIdea.trim();
    if (!rawIdea && !input.title?.trim()) {
      throw new Error('rawIdea or title is required');
    }
    const title =
      input.title?.trim() ||
      rawIdea.slice(0, 22).replace(/[。！？.!?，,\n].*$/, '') ||
      'New Gameplay';
    const baseId = input.id?.trim() ? slugifyId(input.id) : slugifyId(title);
    const existing = await this.getProcess(baseId);
    const id = existing ? `${baseId}_${crypto.randomBytes(2).toString('hex')}` : baseId;
    const now = new Date().toISOString();

    const card = normalizeProcessCard({
      id,
      title,
      status: 'draft',
      enabled: true,
      rawIdea,
      summary: input.summary?.trim() || rawIdea,
      triggers: input.triggers ?? [],
      emits: input.emits ?? [],
      reads: input.reads ?? [],
      writes: input.writes ?? [],
      updatedAt: now,
    });

    await this.storage.writeText(`${this.processDir()}/${card.id}.md`, serializeProcessMarkdown(card));
    await this.writeGameplayConfig().catch(() => {});
    return card;
  }

  async updateProcess(id: string, patch: UpdateProcessPatch): Promise<GameplayProcessCard> {
    const current = await this.getProcess(id);
    if (!current) throw new Error(`Gameplay process not found: ${id}`);

    const mergedScripts = patch.scripts !== undefined ? patch.scripts : current.scripts;
    const nextStatus = patch.status ?? current.status;
    let scriptHash = current.scriptHash;
    let sig: ExtractedScriptSignals | null = null;

    if (mergedScripts.length > 0 && (nextStatus === 'realized' || patch.scripts !== undefined || patch.summary !== undefined)) {
      sig = await this.inspectLinkedScripts(mergedScripts);
      scriptHash = sig.hash;
    }

    const cleanPatch = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    ) as UpdateProcessPatch;

    const updated = normalizeProcessCard({
      ...current,
      ...cleanPatch,
      id: current.id,
      scripts: mergedScripts,
      scriptHash,
      drifted: false,
      ...(sig && nextStatus === 'realized'
        ? {
            pluginIds: sig.pluginIds.length > 0 ? sig.pluginIds : (cleanPatch.pluginIds ?? current.pluginIds),
            systemNames: sig.systemNames.length > 0 ? sig.systemNames : (cleanPatch.systemNames ?? current.systemNames),
            emits: sig.emits.length > 0 ? sig.emits : (cleanPatch.emits ?? current.emits),
            triggers: sig.triggers.length > 0 ? sig.triggers : (cleanPatch.triggers ?? current.triggers),
            reads: sig.reads.length > 0 ? sig.reads : (cleanPatch.reads ?? current.reads),
            writes: sig.writes.length > 0 ? sig.writes : (cleanPatch.writes ?? current.writes),
          }
        : {}),
      updatedAt: new Date().toISOString(),
    });

    await this.storage.writeText(`${this.processDir()}/${updated.id}.md`, serializeProcessMarkdown(updated));

    // Sync any bound tunable params:
    // - `companion-repo` -> bridge straight to R3 DomainAtlas `.orbis/balance-overrides.json` & R4 live `/ws/devtools`!
    // - `studio-project` -> sync to Data Entities in `world/scene.json`.
    if (patch.params && patch.params.length > 0) {
      const active = await this.storage.getActiveProject();
      if (active?.doc.workspaceMode === 'companion-repo' && this.onBalanceParamChange) {
        for (const p of patch.params) {
          if (p.targetEntityId && p.targetComponent && Number.isFinite(p.value)) {
            await this.onBalanceParamChange({
              domainId: p.targetEntityId,
              table: p.targetComponent,
              key: p.key,
              value: p.value,
            });
          }
        }
      } else {
        await this.syncParamsToScene(patch.params);
      }
    }
    // Always compile canonical world/gameplay-config.json so live runtimes & production builds consume real params/toggles
    await this.writeGameplayConfig().catch(() => {});

    return updated;
  }

  async answerQuestions(
    id: string,
    opts: { answers?: Record<string, string>; acceptRecommended?: boolean },
  ): Promise<GameplayProcessCard> {
    const current = await this.getProcess(id);
    if (!current) throw new Error(`Gameplay process not found: ${id}`);

    const nextQuestions = current.questions.map((q) => {
      if (opts.answers && typeof opts.answers[q.id] === 'string') {
        return { ...q, answer: opts.answers[q.id].trim() };
      }
      if (opts.acceptRecommended && !q.answer && q.recommended) {
        return { ...q, answer: q.recommended };
      }
      return q;
    });

    const allAnswered = nextQuestions.length > 0 && nextQuestions.every((q) => Boolean(q.answer));
    const answeredLines = nextQuestions.filter((q) => q.answer).map((q) => `${q.question} → ${q.answer}`);
    const nextSummary =
      allAnswered && answeredLines.length > 0
        ? `${current.rawIdea || current.summary}\n${answeredLines.join('；')}`
        : current.summary;

    return this.updateProcess(id, {
      questions: nextQuestions,
      status: allAnswered ? 'ready' : current.status,
      summary: nextSummary,
    });
  }

  async toggleProcess(id: string, enabled: boolean): Promise<GameplayProcessCard> {
    return this.updateProcess(id, { enabled });
  }

  async deleteProcess(id: string): Promise<{ deletedId: string }> {
    const cleanId = id.trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const ok = await this.storage.deleteFile(`${this.processDir()}/${cleanId}.md`);
    if (!ok) throw new Error(`Gameplay process not found: ${id}`);
    await this.writeGameplayConfig().catch(() => {});
    return { deletedId: cleanId };
  }

  /**
   * Compiles all `logic/processes/*.md` cards into a clean, runtime-consumable JSON artifact
   * (`world/gameplay-config.json`) so embedded Vite runtimes AND compiled production builds
   * read the creator's exact gameplay toggles and tunable slider values directly.
   */
  async writeGameplayConfig(): Promise<{
    schema: 'orbis-gameplay-config/v1';
    updatedAt: string;
    processes: Record<string, { enabled: boolean; status: string; params: Record<string, number> }>;
    params: Record<string, number>;
  }> {
    const cards = await this.listProcesses();
    const processesMap: Record<string, { enabled: boolean; status: string; params: Record<string, number> }> = {};
    const flatParams: Record<string, number> = {};
    for (const card of cards) {
      const pMap: Record<string, number> = {};
      for (const p of card.params) {
        pMap[p.key] = p.value;
        flatParams[p.key] = p.value;
      }
      processesMap[card.id] = {
        enabled: card.enabled,
        status: card.status,
        params: pMap,
      };
    }
    const payload = {
      schema: 'orbis-gameplay-config/v1' as const,
      updatedAt: new Date().toISOString(),
      processes: processesMap,
      params: flatParams,
    };
    const active = await this.storage.getActiveProject();
    const outPath = active?.doc.workspaceMode === 'companion-repo'
      ? '.orbis/gameplay-config.json'
      : 'world/gameplay-config.json';
    await this.storage.writeText(outPath, JSON.stringify(payload, null, 2));
    return payload;
  }

  private async syncParamsToScene(params: ProcessTunableParam[]): Promise<void> {
    const bound = params.filter((p) => p.targetEntityId && p.targetComponent);
    if (bound.length === 0) return;
    const active = await this.storage.getActiveProject();
    const scenePath = active?.doc.entryScene || 'world/scene.json';
    const raw = await this.storage.readText(scenePath);
    if (!raw) return;
    try {
      const scene = JSON.parse(raw) as SceneDoc;
      let changed = false;
      for (const p of bound) {
        const ent = scene.entities.find((e) => e.id === p.targetEntityId);
        if (!ent || ent.locked) continue;
        if (!ent.components) ent.components = {};
        if (!ent.components[p.targetComponent]) ent.components[p.targetComponent] = {};
        if (ent.components[p.targetComponent][p.key] !== p.value) {
          ent.components[p.targetComponent][p.key] = p.value;
          changed = true;
        }
      }
      if (changed) {
        await this.storage.writeText(scenePath, JSON.stringify(scene, null, 2));
      }
    } catch {
      // ignore malformed scene
    }
  }
}
