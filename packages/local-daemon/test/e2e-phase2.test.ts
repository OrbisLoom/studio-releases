import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { GameplayProcessCard, SceneDoc } from '@orbisloom/studio-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbisloom-e2e-phase2-'));
  tempDirs.push(dir);
  return dir;
}

async function apiJson<T>(
  daemon: LocalDaemonHandle,
  method: string,
  urlPath: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${daemon.baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${daemon.sessionToken}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : {}) as T };
}

async function mcpCall<T>(
  daemon: LocalDaemonHandle,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ isError: boolean; output: T }> {
  const res = await fetch(daemon.mcpHttpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Math.floor(Math.random() * 100000),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const json = (await res.json()) as {
    result: { isError?: boolean; structuredContent?: T; content?: Array<{ text?: string }> };
  };
  const output =
    json.result.structuredContent ??
    (json.result.content?.[0]?.text ? (JSON.parse(json.result.content[0].text) as T) : ({} as T));
  return { isError: Boolean(json.result.isError), output };
}

afterEach(async () => {
  while (handles.length > 0) {
    await handles.pop()!.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('OrbisLoom Studio Phase 2 — Multi-File esbuild & Natural-Language Process Loop E2E', () => {
  it('Chain P2-A: bundles multi-file TypeScript modules via relative imports + @orbisloom/vertecs runtime shim', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p2-tok' });
    handles.push(daemon);

    // Write a helper module under scripts/domains/
    await daemon.storage.writeText(
      'scripts/domains/fishingMath.ts',
      [
        'export interface CatchBonus { multiplier: number; label: string }',
        'export function computeRainCatchBonus(isRaining: boolean, baseChance: number): CatchBonus {',
        '  const multiplier = isRaining ? baseChance * 2.5 : baseChance;',
        '  return { multiplier, label: isRaining ? "rain_surge" : "calm" };',
        '}',
      ].join('\n'),
    );

    // Entry script imports relative TS helper AND @orbisloom/vertecs
    const entrySrc = [
      'import { Phase } from "@orbisloom/vertecs";',
      'import { computeRainCatchBonus } from "./domains/fishingMath";',
      '',
      'export function createFishingPlugin() {',
      '  const bonus = computeRainCatchBonus(true, 0.2);',
      '  return {',
      '    id: "fishing_plugin",',
      '    install(world: any) {',
      '      world.addSystem({',
      '        name: "FishingCatchSystem",',
      '        phase: Phase.Update,',
      '        run() {',
      '          return bonus.label;',
      '        },',
      '      });',
      '    },',
      '  };',
      '}',
    ].join('\n');
    await daemon.storage.writeText('scripts/worldPlugin.ts', entrySrc);

    const compiled = await apiJson<{ ok: boolean; code?: string; error?: string; durationMs: number }>(
      daemon,
      'POST',
      '/api/compile',
      { path: 'scripts/worldPlugin.ts' },
    );

    expect(compiled.status).toBe(200);
    expect(compiled.data.ok).toBe(true);
    expect(compiled.data.code).toContain('rain_surge');
    expect(compiled.data.code).toContain('FishingCatchSystem');
    expect(compiled.data.code).toContain('__ORBIS_RUNTIME__');
  });

  it('Chain P2-B: Natural-Language Process lifecycle (Draft -> Clarifying -> Ready -> Realized auto-derivation -> Drift detection -> Toggle -> Data Entity param sync -> WORLD_CONTEXT.md)', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p2-tok' });
    handles.push(daemon);

    // Prepare a Data Entity in world/scene.json for tunable slider binding
    const sceneRaw = (await daemon.storage.readText('world/scene.json'))!;
    const scene = JSON.parse(sceneRaw) as SceneDoc;
    scene.entities.push({
      id: 'fishing_config',
      name: 'Fishing Config',
      kind: 'data',
      primitive: 'box',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: '#ffffff',
      components: {
        Rates: {
          rainBonus: 1.5,
        },
      },
    });
    await daemon.storage.writeText('world/scene.json', JSON.stringify(scene, null, 2));

    // 1. Creator drops a fuzzy raw idea -> creates Draft process card in logic/processes/<id>.md
    const created = await apiJson<GameplayProcessCard>(daemon, 'POST', '/api/processes', {
      id: 'rainy_fishing',
      title: '雨天钓鱼系统',
      rawIdea: '下雨天在湖边钓鱼更容易钓到稀有鱼',
    });
    expect(created.status).toBe(201);
    expect(created.data.status).toBe('draft');

    // Verify canonical Markdown file on disk
    const mdRaw = await daemon.storage.readText('logic/processes/rainy_fishing.md');
    expect(mdRaw).toContain('雨天钓鱼系统');
    expect(mdRaw).toContain('下雨天在湖边钓鱼更容易钓到稀有鱼');

    // 2. AI Agent via MCP asks 2 clarifying questions -> card moves to 'clarifying'
    const asked = await mcpCall<GameplayProcessCard>(daemon, 'process_update', {
      id: 'rainy_fishing',
      status: 'clarifying',
      questions: [
        {
          id: 'q_rate',
          question: '稀有鱼在雨天的掉落倍率是多少？',
          options: ['1.5x', '2.5x', '4x'],
          recommended: '2.5x',
        },
        {
          id: 'q_bait',
          question: '需要特殊鱼饵吗？',
          options: ['不需要', '需要高级鱼饵'],
          recommended: '不需要',
        },
      ],
    });
    expect(asked.isError).toBe(false);
    expect(asked.output.title).toBe('雨天钓鱼系统');
    expect(asked.output.status).toBe('clarifying');
    expect(asked.output.questions).toHaveLength(2);

    // 3. Creator clicks "Accept all recommended" via REST -> card moves to 'ready'
    const answered = await apiJson<GameplayProcessCard>(
      daemon,
      'POST',
      '/api/processes/rainy_fishing/answer',
      { acceptRecommended: true },
    );
    expect(answered.status).toBe(200);
    expect(answered.data.status).toBe('ready');
    expect(answered.data.questions.every((q) => q.answer === q.recommended)).toBe(true);

    // 4. Write real gameplay script & mark card as 'realized'
    const fishingScript = [
      'export const fishingPlugin = {',
      '  id: "rain_fishing_plugin",',
      '  install(world: any) {',
      '    world.addSystem({',
      '      name: "RainFishingSystem",',
      '      run(ctx: any) {',
      '        const ponds = ctx.getEntitiesByTag("fishing_spot");',
      '        ctx.emitEvent("caught_rare_fish", { count: ponds.length });',
      '      },',
      '    });',
      '  },',
      '};',
    ].join('\n');
    await daemon.storage.writeText('scripts/rainFishing.ts', fishingScript);

    const realized = await mcpCall<GameplayProcessCard>(daemon, 'process_update', {
      id: 'rainy_fishing',
      status: 'realized',
      scripts: ['scripts/rainFishing.ts'],
      triggers: ['weather_rain_started'],
      params: [
        {
          key: 'rainBonus',
          label: '雨天加成',
          value: 2.5,
          min: 1,
          max: 5,
          step: 0.5,
          targetEntityId: 'fishing_config',
          targetComponent: 'Rates',
        },
      ],
    });
    expect(realized.isError).toBe(false);
    // Auto-derived metadata from real script!
    expect(realized.output.pluginIds).toContain('rain_fishing_plugin');
    expect(realized.output.systemNames).toContain('RainFishingSystem');
    expect(realized.output.emits).toContain('caught_rare_fish');
    expect(realized.output.reads).toContain('#fishing_spot');
    expect(realized.output.drifted).toBe(false);

    // Tunable param synced automatically to Data Entity `fishing_config.components.Rates.rainBonus`!
    const syncedScene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    const cfg = syncedScene.entities.find((e) => e.id === 'fishing_config')!;
    expect((cfg.components?.Rates as Record<string, unknown>)?.rainBonus).toBe(2.5);

    // 5. Mutate linked script on disk externally -> GET /api/processes automatically detects `drifted: true`!
    await daemon.storage.writeText(
      'scripts/rainFishing.ts',
      `${fishingScript}\n// manual tweak outside card update\n`,
    );
    const listAfterMutate = await apiJson<{ processes: GameplayProcessCard[] }>(daemon, 'GET', '/api/processes');
    const driftedCard = listAfterMutate.data.processes.find((p) => p.id === 'rainy_fishing')!;
    expect(driftedCard.drifted).toBe(true);

    // 6. Toggle process OFF -> verify WORLD_CONTEXT.md & studio_context MCP expose it with [DISABLED]
    const toggled = await apiJson<GameplayProcessCard>(
      daemon,
      'POST',
      '/api/processes/rainy_fishing/toggle',
      { enabled: false },
    );
    expect(toggled.status).toBe(200);
    expect(toggled.data.enabled).toBe(false);

    const ctxRes = await mcpCall<{ aiBriefMarkdown: string }>(daemon, 'studio_context', {});
    expect(ctxRes.isError).toBe(false);
    expect(ctxRes.output.aiBriefMarkdown).toContain('rainy_fishing');
    expect(ctxRes.output.aiBriefMarkdown).toContain('DISABLED');
    expect(ctxRes.output.aiBriefMarkdown).toContain('caught_rare_fish');

    const worldCtxFile = await daemon.storage.readText('.orbis/WORLD_CONTEXT.md');
    expect(worldCtxFile).toContain('rainy_fishing');
    expect(worldCtxFile).toContain('DISABLED');
  });
});
