import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeAssetEntry,
  type CustomEditorPipeline,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbisloom-e2e-v1-'));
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

describe('OrbisLoom Studio V1 — Full End-to-End Chains', () => {
  it('Chain A: Asset defaults pruning, import, version stack activation, fork, usedBy delete guard, and Git-safe CAS GC', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    // 1. Canonical defaults-table normalization strictly strips unknown keys
    const norm = normalizeAssetEntry({
      id: 'a1',
      name: 'Brick Albedo',
      blobRef: `blob:sha256:${'a'.repeat(64)}`,
      legacyGarbageField: 'must-be-dropped',
      schemaVersion: 99,
    });
    expect((norm as unknown as Record<string, unknown>).legacyGarbageField).toBeUndefined();
    expect((norm as unknown as Record<string, unknown>).schemaVersion).toBeUndefined();
    expect(norm.version).toBe(1);
    expect(norm.isActiveVersion).toBe(true);
    expect(norm.variantKey).toBe('default');

    // 2. Import v1 PNG via HTTP -> verify CAS streaming
    const pngV1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const imp1 = await apiJson<{ id: string; blobRef: string; groupId: string; version: number }>(
      daemon,
      'POST',
      '/api/assets/import',
      {
        name: 'Harbor Stone',
        mimeType: 'image/png',
        ext: 'png',
        dataBase64: pngV1.toString('base64'),
        groupId: 'harbor_stone',
        tags: ['terrain'],
      },
    );
    expect(imp1.status).toBe(201);
    expect(imp1.data.version).toBe(1);

    const sha1 = imp1.data.blobRef.replace('blob:sha256:', '');
    const blobRes = await fetch(`${daemon.baseUrl}/blobs/${sha1}.png`);
    expect(blobRes.status).toBe(200);
    expect(Buffer.from(await blobRes.arrayBuffer()).equals(pngV1)).toBe(true);

    // 3. Import v2 in same groupId -> v2 active, v1 inactive
    const pngV2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 8, 7, 6]);
    const imp2 = await apiJson<{ id: string; blobRef: string; groupId: string; version: number }>(
      daemon,
      'POST',
      '/api/assets/import',
      {
        name: 'Harbor Stone',
        mimeType: 'image/png',
        ext: 'png',
        dataBase64: pngV2.toString('base64'),
        groupId: 'harbor_stone',
      },
    );
    expect(imp2.status).toBe(201);
    expect(imp2.data.version).toBe(2);

    // 4. Bind v2 blobRef to unlocked entity `loom_core` in world/scene.json
    const sceneRaw = await daemon.storage.readText('world/scene.json');
    const scene = JSON.parse(sceneRaw!) as SceneDoc;
    const core = scene.entities.find((e) => e.id === 'loom_core')!;
    core.textureBlob = imp2.data.blobRef as `blob:sha256:${string}`;
    await daemon.storage.writeText('world/scene.json', JSON.stringify(scene, null, 2));

    const list1 = await apiJson<{ assets: Array<{ id: string; isActiveVersion: boolean; usedBy: string[] }> }>(
      daemon,
      'GET',
      '/api/assets',
    );
    const v2Item = list1.data.assets.find((a) => a.id === imp2.data.id)!;
    const v1Item = list1.data.assets.find((a) => a.id === imp1.data.id)!;
    expect(v2Item.isActiveVersion).toBe(true);
    expect(v2Item.usedBy).toContain('entity:loom_core');
    expect(v1Item.isActiveVersion).toBe(false);

    // 5. Activate v1 -> updates unlocked consumer `loom_core` automatically
    const act = await apiJson<{ updatedEntityIds: string[] }>(
      daemon,
      'POST',
      `/api/assets/${encodeURIComponent(imp1.data.id)}/activate`,
    );
    expect(act.status).toBe(200);
    expect(act.data.updatedEntityIds).toContain('loom_core');
    const updatedScene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    expect(updatedScene.entities.find((e) => e.id === 'loom_core')!.textureBlob).toBe(imp1.data.blobRef);

    // 6. Fork v1 via MCP -> independent groupId & derivedFrom lineage
    const forkRes = await mcpCall<{ id: string; groupId: string; version: number; derivedFrom: string }>(
      daemon,
      'asset_fork',
      { id: imp1.data.id, newName: 'Harbor Stone Mossy' },
    );
    expect(forkRes.isError).toBe(false);
    expect(forkRes.output.groupId).not.toBe('harbor_stone');
    expect(forkRes.output.version).toBe(1);
    expect(forkRes.output.derivedFrom).toBe(imp1.data.blobRef);

    // 7. Delete guard: deleting in-use v1 must be rejected with 409 + consumer name
    const delBlocked = await apiJson<{ error: string }>(
      daemon,
      'DELETE',
      `/api/assets/${encodeURIComponent(imp1.data.id)}`,
    );
    expect(delBlocked.status).toBe(409);
    expect(delBlocked.data.error).toContain('entity:loom_core');

    // 8. Git-safe CAS GC: snapshot referencing v2, then delete v2 from manifest + write an orphan blob
    await apiJson(daemon, 'POST', '/api/version/snapshot', { message: 'With Harbor Stone v1 & v2' });
    const delV2 = await apiJson<{ deletedId: string }>(
      daemon,
      'DELETE',
      `/api/assets/${encodeURIComponent(imp2.data.id)}`,
    );
    expect(delV2.status).toBe(200);

    // Plant a genuine unreferenced orphan blob directly in CAS
    const orphanPut = await daemon.storage.putBlob(new Uint8Array([42, 42, 42, 42]), 'image/png', 'png');
    const gcRes = await apiJson<{ orphanBlobs: string[]; protectedBlobs: number }>(
      daemon,
      'POST',
      '/api/assets/gc',
      { dryRun: false },
    );
    expect(gcRes.status).toBe(200);
    // True orphan is removed
    expect(gcRes.data.orphanBlobs).toContain(orphanPut.ref);
    expect(await daemon.storage.hasBlob(orphanPut.ref)).toBe(false);
    // Historical Git-referenced v2 blob is PROTECTED so time-travel restore never breaks!
    expect(await daemon.storage.hasBlob(imp2.data.blobRef as `blob:sha256:${string}`)).toBe(true);
  });

  it('Chain B: Real .git x CAS snapshots, parallel variants (branches), semantic diff, and non-destructive restore', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    const hist0 = await apiJson<{ initialized: boolean; currentBranch: string; snapshots: Array<{ hash: string }> }>(
      daemon,
      'GET',
      '/api/version/history',
    );
    expect(hist0.status).toBe(200);
    expect(hist0.data.initialized).toBe(true);
    expect(hist0.data.snapshots.length).toBeGreaterThanOrEqual(1);
    const initialHash = hist0.data.snapshots[0].hash;

    // Create parallel variant branch "sunset-variant"
    const brRes = await apiJson<{ branches: Array<{ name: string; current: boolean }> }>(
      daemon,
      'POST',
      '/api/version/branches',
      { name: 'sunset-variant' },
    );
    expect(brRes.status).toBe(201);
    expect(brRes.data.branches.some((b) => b.name === 'sunset-variant' && b.current)).toBe(true);

    // Mutate scene: add entity "lighthouse"
    const scene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    scene.entities.push({
      id: 'lighthouse',
      name: 'Sunset Lighthouse',
      kind: 'primitive',
      primitive: 'cylinder',
      position: [4, 2, -2],
      rotation: [0, 0, 0],
      scale: [1, 4, 1],
      color: '#fb923c',
      visible: true,
    });
    await daemon.storage.writeText('world/scene.json', JSON.stringify(scene, null, 2));
    const snap1 = await apiJson<{ created: boolean; snapshot: { hash: string; message: string } }>(
      daemon,
      'POST',
      '/api/version/snapshot',
      { message: 'Added Sunset Lighthouse' },
    );
    expect(snap1.status).toBe(201);
    expect(snap1.data.created).toBe(true);

    // Semantic diff via MCP
    const diff = await mcpCall<{
      entities: Array<{ id: string; kind: string }>;
      summary: string;
    }>(daemon, 'studio_context_diff', { fromRef: initialHash, toRef: snap1.data.snapshot.hash });
    expect(diff.isError).toBe(false);
    expect(diff.output.entities.some((e) => e.id === 'lighthouse' && e.kind === 'added')).toBe(true);

    // Non-destructive restore back to initialHash
    const restoreRes = await apiJson<{ snapshot: { message: string } }>(
      daemon,
      'POST',
      '/api/version/restore',
      { ref: initialHash },
    );
    expect(restoreRes.status).toBe(200);
    const restoredScene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    expect(restoredScene.entities.some((e) => e.id === 'lighthouse')).toBe(false);
    const worldContextMd = await daemon.storage.readText('.orbis/WORLD_CONTEXT.md');
    expect(worldContextMd).not.toContain('lighthouse');
  });

  it('Chain C: Cross-project Personal Hub save, search, and install with intact CAS blobs', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    // Import an asset in Project A
    const texBytes = Buffer.from([1, 3, 5, 7, 9, 11, 13, 15]);
    const imp = await apiJson<{ id: string; blobRef: string }>(daemon, 'POST', '/api/assets/import', {
      name: 'Ocean Foam Tile',
      mimeType: 'image/png',
      ext: 'png',
      dataBase64: texBytes.toString('base64'),
      tags: ['water', 'tile'],
    });
    expect(imp.status).toBe(201);

    // Save both asset and entity template to Personal Hub via MCP
    const savedAsset = await mcpCall<{ id: string; kind: string }>(daemon, 'hub_save_from_project', {
      kind: 'asset',
      sourceIdOrPath: imp.data.id,
      tags: ['water', 'reusable'],
    });
    expect(savedAsset.isError).toBe(false);

    const savedEntity = await mcpCall<{ id: string; kind: string }>(daemon, 'hub_save_from_project', {
      kind: 'entity-template',
      sourceIdOrPath: 'loom_core',
      name: 'Reusable Loom Spire',
    });
    expect(savedEntity.isError).toBe(false);

    // Create & switch to a brand-new Project B
    const projB = await apiJson<{ summary: { id: string } }>(daemon, 'POST', '/api/projects', {
      name: 'Second Island Game',
    });
    expect(projB.status).toBe(201);

    // Search Hub from Project B via MCP
    const searchRes = await mcpCall<{ count: number; items: Array<{ id: string; name: string }> }>(
      daemon,
      'hub_search',
      { query: 'Ocean Foam' },
    );
    expect(searchRes.isError).toBe(false);
    expect(searchRes.output.count).toBe(1);

    // Install asset + entity template into Project B via MCP
    const instAsset = await mcpCall<{ installedKind: string; installedIdOrPath: string }>(
      daemon,
      'hub_install',
      { id: savedAsset.output.id },
    );
    expect(instAsset.isError).toBe(false);
    expect(instAsset.output.installedKind).toBe('asset');

    const instEntity = await mcpCall<{ installedKind: string; installedIdOrPath: string }>(
      daemon,
      'hub_install',
      { id: savedEntity.output.id, targetName: 'Installed Spire' },
    );
    expect(instEntity.isError).toBe(false);

    // Verify Project B now has the asset & entity with intact CAS blob
    const bAssets = await apiJson<{ assets: Array<{ name: string; blobRef: string }> }>(daemon, 'GET', '/api/assets');
    const foundAsset = bAssets.data.assets.find((a) => a.name === 'Ocean Foam Tile');
    expect(foundAsset).toBeDefined();
    expect(await daemon.storage.hasBlob(foundAsset!.blobRef as `blob:sha256:${string}`)).toBe(true);

    const bScene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    expect(bScene.entities.some((e) => e.name === 'Installed Spire')).toBe(true);
  });

  it('Chain D: Custom Editor Pipeline DAG validation, port types, manual-gate pause/resume, SHA-256 cache, and CLI Trust Gate', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    // 1. Cycle rejection
    const cyclicEditor: CustomEditorPipeline = {
      id: 'bad_cycle',
      name: 'Cyclic',
      description: 'invalid',
      targetKind: 'asset',
      exposedInputs: [],
      nodes: [
        { id: 'a', label: 'A', capabilityId: 'builtin.text_format', inputs: { template: '$b.text' } },
        { id: 'b', label: 'B', capabilityId: 'builtin.text_format', inputs: { template: '$a.text' } },
      ],
      outputBindings: {},
      updatedAt: new Date().toISOString(),
    };
    const badCycleRes = await apiJson<{ error: string }>(daemon, 'POST', '/api/editors', cyclicEditor);
    expect(badCycleRes.status).toBe(500);
    expect(badCycleRes.data.error).toMatch(/cycle/i);

    // 2. Port type mismatch rejection (number -> string/image incompatible)
    const badTypeEditor: CustomEditorPipeline = {
      id: 'bad_type',
      name: 'Bad Type',
      description: 'invalid',
      targetKind: 'asset',
      exposedInputs: [{ key: 'count', label: 'Count', type: 'number', defaultValue: 5 }],
      nodes: [
        { id: 'n1', label: 'Format', capabilityId: 'builtin.text_format', inputs: { template: '$input.count' } },
      ],
      outputBindings: {},
      updatedAt: new Date().toISOString(),
    };
    const badTypeRes = await apiJson<{ error: string }>(daemon, 'POST', '/api/editors', badTypeEditor);
    expect(badTypeRes.status).toBe(500);
    expect(badTypeRes.data.error).toMatch(/type mismatch/i);

    // 3. Valid 3-node Custom Editor with manual-gate
    const workshop: CustomEditorPipeline = {
      id: 'prop_workshop',
      name: 'Prop Workshop',
      description: 'Formats prompt -> pauses for human review -> composes & saves Forge blueprint',
      targetKind: 'asset',
      exposedInputs: [
        { key: 'title', label: 'Title', type: 'string', required: true, defaultValue: 'Lantern' },
        { key: 'style', label: 'Style', type: 'string', defaultValue: 'flotsam ink' },
      ],
      nodes: [
        {
          id: 'craft',
          label: 'Craft Prompt',
          capabilityId: 'builtin.text_format',
          inputs: {
            template: 'Game prop {{subject}} in {{style}} style',
            subject: '$input.title',
            style: '$input.style',
          },
          mode: 'manual-gate',
        },
        {
          id: 'compose',
          label: 'Compose JSON',
          capabilityId: 'builtin.json_compose',
          inputs: { title: '$input.title', prompt: '$craft.text' },
        },
        {
          id: 'save',
          label: 'Save Blueprint',
          capabilityId: 'builtin.save_blueprint',
          inputs: { path: 'forge/lantern_workshop.blueprint.json', data: '$compose.json' },
        },
      ],
      outputBindings: {
        prompt: '$craft.text',
        filePath: '$save.filePath',
      },
      updatedAt: new Date().toISOString(),
    };

    const saveEd = await apiJson<CustomEditorPipeline>(daemon, 'POST', '/api/editors', workshop);
    expect(saveEd.status).toBe(201);

    // Run -> pauses at manual-gate node `craft`
    const run1 = await apiJson<{
      runId: string;
      status: string;
      pausedNodeId?: string;
      nodes: Array<{ nodeId: string; status: string; outputs?: Record<string, unknown> }>;
    }>(daemon, 'POST', '/api/editors/prop_workshop/run', {
      inputs: { title: 'Harbor Lantern', style: 'celestial ink' },
    });
    expect(run1.status).toBe(200);
    expect(run1.data.status).toBe('waiting_review');
    expect(run1.data.pausedNodeId).toBe('craft');
    expect(run1.data.nodes[0].outputs?.text).toBe('Game prop Harbor Lantern in celestial ink style');

    // Resume with approval via MCP -> completes downstream nodes & writes file + registers asset
    const resumed = await mcpCall<{ status: string; finalOutputs: Record<string, unknown> }>(
      daemon,
      'editor_resume',
      { runId: run1.data.runId, approved: true },
    );
    expect(resumed.isError).toBe(false);
    expect(resumed.output.status).toBe('completed');
    expect(resumed.output.finalOutputs.filePath).toBe('forge/lantern_workshop.blueprint.json');
    expect(await daemon.storage.readText('forge/lantern_workshop.blueprint.json')).toContain('Harbor Lantern');

    // Second run with identical inputs hits SHA-256 node cache on `compose` after approving `craft`
    const run2 = await apiJson<{ runId: string; status: string }>(
      daemon,
      'POST',
      '/api/editors/prop_workshop/run',
      { inputs: { title: 'Harbor Lantern', style: 'celestial ink' } },
    );
    const resumed2 = await apiJson<{
      status: string;
      nodes: Array<{ nodeId: string; status: string }>;
    }>(daemon, 'POST', `/api/editors/runs/${run2.data.runId}/resume`, { approved: true });
    expect(resumed2.data.status).toBe('completed');
    expect(resumed2.data.nodes.find((n) => n.nodeId === 'compose')?.status).toBe('cached');

    // 4. Regression: CAS blob literals (blob:sha256:...) must be accepted by `glb` & `audio` ports (never hardcoded as image)
    await daemon.storage.writeText(
      'tools/glb_qa.capability.json',
      JSON.stringify({
        id: 'cli.glb_qa',
        name: 'GLB QA Check',
        description: 'Accepts a GLB CAS blob and an audio CAS blob',
        executor: 'cli',
        command: process.execPath,
        args: ['-e', 'console.log(JSON.stringify({ passed: true }))'],
        inputs: [
          { name: 'model', type: 'glb', required: true },
          { name: 'sfx', type: 'audio', required: false },
        ],
        outputs: [{ name: 'passed', type: 'boolean' }],
        trusted: false,
      }),
    );
    const glbPipe: CustomEditorPipeline = {
      id: 'glb_qa_pipe',
      name: 'GLB QA Pipe',
      description: 'Verifies blob:sha256 literals flow cleanly into glb/audio ports',
      targetKind: 'asset',
      exposedInputs: [],
      nodes: [
        {
          id: 'check_glb',
          label: 'Check GLB',
          capabilityId: 'cli.glb_qa',
          inputs: {
            model: `blob:sha256:${'b'.repeat(64)}`,
            sfx: `blob:sha256:${'c'.repeat(64)}`,
          },
        },
      ],
      outputBindings: { passed: '$check_glb.passed' },
      updatedAt: new Date().toISOString(),
    };
    const saveGlbPipe = await apiJson<CustomEditorPipeline>(daemon, 'POST', '/api/editors', glbPipe);
    expect(saveGlbPipe.status).toBe(201);

    // 5. Trust Gate blocks untrusted external CLI capability
    await daemon.storage.writeText(
      'tools/untrusted_cli.capability.json',
      JSON.stringify({
        id: 'cli.untrusted_demo',
        name: 'Untrusted CLI',
        description: 'Requires trust',
        executor: 'cli',
        command: process.execPath,
        args: ['-e', 'console.log(JSON.stringify({ ok: true }))'],
        inputs: [],
        outputs: [{ name: 'ok', type: 'boolean' }],
        trusted: false,
      }),
    );
    const cliEd: CustomEditorPipeline = {
      id: 'cli_test',
      name: 'CLI Test',
      description: 'Tests Trust Gate',
      targetKind: 'world',
      exposedInputs: [],
      nodes: [{ id: 'run_cli', label: 'Run CLI', capabilityId: 'cli.untrusted_demo', inputs: {} }],
      outputBindings: {},
      updatedAt: new Date().toISOString(),
    };
    await apiJson(daemon, 'POST', '/api/editors', cliEd);
    const blockedRun = await apiJson<{ status: string; error?: string }>(
      daemon,
      'POST',
      '/api/editors/cli_test/run',
      { inputs: {} },
    );
    expect(blockedRun.data.status).toBe('failed');
    expect(blockedRun.data.error).toMatch(/Trust Gate/i);
  });

  it('Chain E: Live Viewport single-write guard, prototype folding, non-rendering Data Entities & Phase 0 WorldGen in Context', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    // Populate scene with Phase 0 WorldGen, a Data Entity, and 5 prototype instances
    const scene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    scene.worldGen = {
      enabled: true,
      seed: 99123,
      scriptPath: 'scripts/planetGen.ts',
      params: { planetRadius: 120, seaLevel: 0.42 },
    };
    scene.entities.push({
      id: 'economy_state',
      name: 'World Economy',
      kind: 'data',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: '#8b5cf6',
      visible: false,
      components: { Treasury: { gold: 500, taxRate: 0.05 } },
    });
    for (let i = 0; i < 5; i++) {
      scene.entities.push({
        id: `pine_${i}`,
        name: `Pine Tree ${i}`,
        kind: 'primitive',
        primitive: 'cone',
        prototypeId: 'pine_tree_v1',
        position: [i * 2, 1, -3],
        rotation: [0, 0, 0],
        scale: [1, 2, 1],
        color: '#22c55e',
        visible: true,
      });
    }
    await daemon.storage.writeText('world/scene.json', JSON.stringify(scene, null, 2));

    // Verify studio_context surfaces Phase 0, Data Entity, and folds 5 pine trees cleanly
    const ctx = await mcpCall<{ aiBriefMarkdown: string }>(daemon, 'studio_context');
    expect(ctx.isError).toBe(false);
    expect(ctx.output.aiBriefMarkdown).toContain('Phase 0 · World Generation');
    expect(ctx.output.aiBriefMarkdown).toContain('99123');
    expect(ctx.output.aiBriefMarkdown).toContain('World Data & Systems');
    expect(ctx.output.aiBriefMarkdown).toContain('`economy_state`');
    expect(ctx.output.aiBriefMarkdown).toContain('Prototype `pine_tree_v1` ×5 instances');

    // Open a real SSE stream to simulate an active live viewport
    const sseReq = await new Promise<http.ClientRequest>((resolve, reject) => {
      const req = http.get(
        `${daemon.baseUrl}/api/events?token=${daemon.sessionToken}`,
        (res) => {
          res.once('data', () => resolve(req));
        },
      );
      req.on('error', reject);
    });

    try {
      // While viewport is connected, raw whole-file overwrite of world/scene.json MUST be refused
      const blockedWrite = await mcpCall<{ error: string }>(daemon, 'studio_write_file', {
        path: 'world/scene.json',
        content: '{}',
      });
      expect(blockedWrite.isError).toBe(true);
      expect(blockedWrite.output.error).toMatch(/studio_exec/i);
    } finally {
      sseReq.destroy();
    }
  });

  it('Chain F: Zero-copy runtime.assetRoots discovery, /project-assets/* streaming & path-jail, and vite-app WORLD_CONTEXT enrichment', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    const activeRoot = daemon.storage.getActiveRootPath()!;
    // Create real project-relative assets & src/domains layout inside project root
    await fsp.mkdir(path.join(activeRoot, 'assets', 'env-v2'), { recursive: true });
    await fsp.mkdir(path.join(activeRoot, 'src', 'domains', 'colony'), { recursive: true });
    await fsp.mkdir(path.join(activeRoot, 'src', 'domains', 'ships'), { recursive: true });
    const fakeGlbBytes = Buffer.from('glTF\x02\x00\x00\x00fake-glb-content');
    const fakePngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    await fsp.writeFile(path.join(activeRoot, 'assets', 'env-v2', 'hut_v2.glb'), fakeGlbBytes);
    await fsp.writeFile(path.join(activeRoot, 'assets', 'env-v2', 'env_atlas_v2.png'), fakePngBytes);
    await fsp.writeFile(path.join(activeRoot, 'src', 'domains', 'colony', 'settlement.ts'), 'export const ok = 1;\n');
    await fsp.writeFile(path.join(activeRoot, 'src', 'domains', 'ships', 'fleet.ts'), 'export const ok = 2;\n');

    // Configure vite-app runtime + assetRoots on orbis.project.json
    const doc = JSON.parse((await daemon.storage.readText('orbis.project.json'))!) as Record<string, unknown>;
    doc.runtime = {
      kind: 'vite-app',
      entryPath: '/play/',
      port: 5299,
      assetRoots: ['assets/env-v2'],
    };
    await daemon.storage.writeText('orbis.project.json', JSON.stringify(doc, null, 2));

    // 1. GET /api/assets discovers zero-copy external GLB & PNG with externalPath
    const assetsRes = await apiJson<{
      assets: Array<{ id: string; name: string; kind: string; blobRef: string; externalPath: string }>;
    }>(daemon, 'GET', '/api/assets');
    expect(assetsRes.status).toBe(200);
    const extGlb = assetsRes.data.assets.find((a) => a.externalPath === 'assets/env-v2/hut_v2.glb');
    const extPng = assetsRes.data.assets.find((a) => a.externalPath === 'assets/env-v2/env_atlas_v2.png');
    expect(extGlb).toBeDefined();
    expect(extGlb?.kind).toBe('glb');
    expect(extPng).toBeDefined();
    expect(extPng?.kind).toBe('image');

    // 2. GET /project-assets/* streams exact bytes with proper Content-Type
    const glbFetch = await fetch(`${daemon.baseUrl}/project-assets/assets/env-v2/hut_v2.glb`);
    expect(glbFetch.status).toBe(200);
    expect(glbFetch.headers.get('content-type')).toBe('model/gltf-binary');
    expect(Buffer.from(await glbFetch.arrayBuffer()).equals(fakeGlbBytes)).toBe(true);

    // 3. GET /blobs/<externalSha> also falls back seamlessly to the external file
    const extSha = extPng!.blobRef.replace(/^blob:sha256:/, '');
    const blobFetch = await fetch(`${daemon.baseUrl}/blobs/${extSha}`);
    expect(blobFetch.status).toBe(200);
    expect(blobFetch.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await blobFetch.arrayBuffer()).equals(fakePngBytes)).toBe(true);

    // 4. Path-traversal jail blocks `..` escapes with 403
    const escapeFetch = await fetch(`${daemon.baseUrl}/project-assets/..%2F..%2Forbis.project.json`);
    expect(escapeFetch.status).toBe(403);

    // 5. WORLD_CONTEXT.md includes vite-app runtime, domains summary, and zero-copy external asset count
    const ctx = await mcpCall<{ aiBriefMarkdown: string }>(daemon, 'studio_context');
    expect(ctx.isError).toBe(false);
    expect(ctx.output.aiBriefMarkdown).toContain('Project Runtime (vite-app)');
    expect(ctx.output.aiBriefMarkdown).toContain('colony(1)');
    expect(ctx.output.aiBriefMarkdown).toContain('ships(1)');
    expect(ctx.output.aiBriefMarkdown).toContain('External=2');
  });

  it('Chain G: R1 In-Place Companion Repo Attach (zero repo pollution) + R2 4-State Asset Auditor & Reversible .orbis/trash/', async () => {
    const homeDir = await makeTempDir();
    const repoDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'e2e-tok' });
    handles.push(daemon);

    // Prepare a realistic external game repo with package.json, .git/, src/, and 4 asset health states
    await fsp.mkdir(path.join(repoDir, '.git', 'info'), { recursive: true });
    await fsp.mkdir(path.join(repoDir, 'src', 'domains', 'colony'), { recursive: true });
    await fsp.mkdir(path.join(repoDir, 'assets', 'models3d', 'env-v2'), { recursive: true });
    await fsp.writeFile(path.join(repoDir, 'package.json'), JSON.stringify({ name: '@test/companion-game' }), 'utf8');
    await fsp.writeFile(
      path.join(repoDir, 'src', 'domains', 'colony', 'camp.ts'),
      `export const ACTIVE_MODEL = 'hut_v2.glb';\n`,
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'assets', 'models3d', 'env-v2', 'manifest.json'),
      JSON.stringify({ assets: { hut_v2: { file: 'hut_v2.glb' }, dock_v2: { file: 'dock_v2.glb' }, missing_mill: { file: 'missing_mill.glb' } } }),
      'utf8',
    );
    await fsp.writeFile(path.join(repoDir, 'assets', 'models3d', 'env-v2', 'hut_v2.glb'), Buffer.from('glTF-active'));
    await fsp.writeFile(path.join(repoDir, 'assets', 'models3d', 'env-v2', 'dock_v2.glb'), Buffer.from('glTF-staged'));
    await fsp.writeFile(path.join(repoDir, 'assets', 'models3d', 'env-v2', 'junk_draft.glb'), Buffer.from('glTF-orphan'));

    // 1. Attach repository in-place via POST /api/projects/attach
    const att = await apiJson<{ summary: { workspaceMode: string; name: string } }>(
      daemon,
      'POST',
      '/api/projects/attach',
      { path: repoDir },
    );
    expect(att.status).toBe(201);
    expect(att.data.summary.workspaceMode).toBe('companion-repo');
    expect(att.data.summary.name).toBe('@test/companion-game');

    // Verify ZERO root pollution: no orbis.project.json, only .orbis/workspace.json, and .git/info/exclude ignores .orbis/
    const hasOrbisProjectJson = await fsp.stat(path.join(repoDir, 'orbis.project.json')).then(() => true).catch(() => false);
    const hasWorkspaceJson = await fsp.stat(path.join(repoDir, '.orbis', 'workspace.json')).then(() => true).catch(() => false);
    const gitExclude = await fsp.readFile(path.join(repoDir, '.git', 'info', 'exclude'), 'utf8');
    expect(hasOrbisProjectJson).toBe(false);
    expect(hasWorkspaceJson).toBe(true);
    expect(gitExclude).toContain('.orbis/');

    // 2. Verify R2 4-State Asset Code Reference Auditor
    const assetsRes = await apiJson<{
      assets: Array<{ externalPath: string; healthStatus: string }>;
    }>(daemon, 'GET', '/api/assets');
    expect(assetsRes.status).toBe(200);
    const byPath = new Map(assetsRes.data.assets.map((a) => [a.externalPath, a.healthStatus]));
    expect(byPath.get('assets/models3d/env-v2/hut_v2.glb')).toBe('active');
    expect(byPath.get('assets/models3d/env-v2/dock_v2.glb')).toBe('staged');
    expect(byPath.get('assets/models3d/env-v2/junk_draft.glb')).toBe('orphan');
    expect(byPath.get('assets/models3d/env-v2/missing_mill.glb')).toBe('missing');

    const audit = await apiJson<{ active: number; staged: number; orphan: number; missing: number }>(
      daemon,
      'GET',
      '/api/assets/audit',
    );
    expect(audit.status).toBe(200);
    expect(audit.data.active).toBe(1);
    expect(audit.data.staged).toBe(1);
    expect(audit.data.orphan).toBe(1);
    expect(audit.data.missing).toBe(1);

    // 3. Safe reversible .orbis/trash/ move + 1-click restore
    const trashRes = await apiJson<{ trashed: Array<{ id: string; originalRelPath: string }> }>(
      daemon,
      'POST',
      '/api/assets/trash',
      { paths: ['assets/models3d/env-v2/junk_draft.glb'] },
    );
    expect(trashRes.status).toBe(200);
    expect(trashRes.data.trashed).toHaveLength(1);
    const existsAfterTrash = await fsp.stat(path.join(repoDir, 'assets', 'models3d', 'env-v2', 'junk_draft.glb')).then(() => true).catch(() => false);
    expect(existsAfterTrash).toBe(false);

    const restoreRes = await apiJson<{ restored: { originalRelPath: string } }>(
      daemon,
      'POST',
      '/api/assets/trash/restore',
      { id: trashRes.data.trashed[0].id },
    );
    expect(restoreRes.status).toBe(200);
    const restoredBytes = await fsp.readFile(path.join(repoDir, 'assets', 'models3d', 'env-v2', 'junk_draft.glb'), 'utf8');
    expect(restoredBytes).toBe('glTF-orphan');
  });

  it('Chain H: R3 Domain Atlas + Balance Overrides + R4 Live /ws/devtools CommandBus & Table Patching', async () => {
    const homeDir = await makeTempDir();
    const repoDir = await makeTempDir();
    const daemon = await startLocalDaemon({
      port: 0,
      homeDir,
      projectsRoot: path.join(homeDir, 'projects'),
      sessionToken: 'chain-h-token',
    });
    handles.push(daemon);

    // Seed a real multi-domain companion repository
    await fsp.mkdir(path.join(repoDir, 'src', 'domains', 'settlement'), { recursive: true });
    await fsp.mkdir(path.join(repoDir, 'test', 'settlement'), { recursive: true });
    await fsp.mkdir(path.join(repoDir, 'docs', 'game-design', '78-planet-loop'), { recursive: true });
    await fsp.writeFile(path.join(repoDir, 'package.json'), JSON.stringify({ name: '@test/domain-game' }), 'utf8');
    await fsp.writeFile(
      path.join(repoDir, 'docs', 'game-design', '78-planet-loop', 'design.md'),
      `# 78 · Planet Loop\nTouches src/domains/settlement/defs.ts\n`,
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'src', 'domains', 'settlement', 'index.ts'),
      `/** 聚落核心域（doc 78）：负责居民移动、建造与燃料消耗 */\nexport function register(bus: any) {\n  bus.define({ op: 'settlement.place', summary: '放置建筑' });\n}\n`,
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'src', 'domains', 'settlement', 'defs.ts'),
      `export const SETTLE = {\n  // 居民移速\n  walk: 1.5,\n  // 每日燃料消耗\n  fuelPerDay: 2.0,\n};\n`,
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'test', 'settlement', 'settlement.test.ts'),
      `import { describe, it, expect } from 'vitest';\ndescribe('settlement', () => { it('ok', () => expect(1).toBe(1)); });\n`,
      'utf8',
    );

    // 1. Attach repo in-place & ensure directory readText returns 404 (not 500 EISDIR)
    const att = await apiJson<{ summary: { workspaceMode: string } }>(daemon, 'POST', '/api/projects/attach', {
      path: repoDir,
    });
    expect(att.status).toBe(201);
    const dirFileRes = await apiJson<{ error: string }>(daemon, 'GET', '/api/file?path=src/domains');
    expect(dirFileRes.status).toBe(404);

    // 2. Verify R3 GET /api/domains extracts domain summary, defs.ts tables, commands, and test files
    const domRes = await apiJson<{
      domains: Array<{
        id: string;
        name: string;
        commands: string[];
        testFiles: string[];
        designDocs: string[];
        balanceTables: Array<{ table: string; key: string; value: number; overridden: boolean }>;
      }>;
    }>(daemon, 'GET', '/api/domains');
    expect(domRes.status).toBe(200);
    expect(domRes.data.domains).toHaveLength(1);
    const settle = domRes.data.domains[0];
    expect(settle.id).toBe('settlement');
    expect(settle.name).toBe('聚落核心域');
    expect(settle.commands).toContain('settlement.place');
    expect(settle.testFiles).toContain('test/settlement/settlement.test.ts');
    expect(settle.designDocs).toContain('docs/game-design/78-planet-loop/design.md');
    expect(settle.balanceTables.find((b) => b.table === 'SETTLE' && b.key === 'fuelPerDay')?.value).toBe(2.0);

    // 3. Connect a live game probe to R4 /ws/devtools
    const receivedFrames: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws/devtools`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as Record<string, unknown>;
      receivedFrames.push(msg);
      if (msg.type === 'devtools.exec' && typeof msg.requestId === 'string') {
        ws.send(
          JSON.stringify({
            type: 'devtools.exec.reply',
            requestId: msg.requestId,
            ok: true,
            data: { placed: true, op: msg.op, args: msg.args },
          }),
        );
      }
    });
    ws.send(
      JSON.stringify({
        type: 'devtools.hello',
        appName: '@test/live-game',
        entityCount: 42,
        systems: [{ name: 'SettlementSystem', phase: 'update', enabled: true }],
        commands: [{ op: 'settlement.place', summary: '放置建筑' }],
        tables: { SETTLE: { walk: 1.5, fuelPerDay: 2.0 } },
      }),
    );
    await new Promise((r) => setTimeout(r, 60));

    const dtStatus = await apiJson<{ connected: boolean; appName: string; entityCount: number }>(
      daemon,
      'GET',
      '/api/devtools/status',
    );
    expect(dtStatus.status).toBe(200);
    expect(dtStatus.data.connected).toBe(true);
    expect(dtStatus.data.appName).toBe('@test/live-game');
    expect(dtStatus.data.entityCount).toBe(42);

    // 4. PATCH /api/domains/settlement/balance persists .orbis/balance-overrides.json AND pushes live 0ms WS patch!
    const patchRes = await apiJson<{ ok: boolean; pushedLive: boolean }>(
      daemon,
      'PATCH',
      '/api/domains/settlement/balance',
      { table: 'SETTLE', key: 'fuelPerDay', value: 3.5 },
    );
    expect(patchRes.status).toBe(200);
    expect(patchRes.data.ok).toBe(true);
    expect(patchRes.data.pushedLive).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(
      receivedFrames.some(
        (f) => f.type === 'devtools.table.patch' && f.table === 'SETTLE' && f.key === 'fuelPerDay' && f.value === 3.5,
      ),
    ).toBe(true);

    // Verify override is reflected on next GET /api/domains
    const domRes2 = await apiJson<{
      domains: Array<{ balanceTables: Array<{ key: string; value: number; overridden: boolean }> }>;
    }>(daemon, 'GET', '/api/domains');
    const updatedFuel = domRes2.data.domains[0].balanceTables.find((b) => b.key === 'fuelPerDay');
    expect(updatedFuel?.value).toBe(3.5);
    expect(updatedFuel?.overridden).toBe(true);

    // 5. Process cards in companion-repo live cleanly under docs/game-design/processes/ AND bridge params to R3/R4!
    const procCreate = await apiJson<{ id: string }>(daemon, 'POST', '/api/processes', {
      id: 'rhythm_test',
      title: '紧凑节奏',
      rawIdea: '调整每日燃料消耗',
    });
    expect(procCreate.status).toBe(201);
    const procFileExists = await fsp
      .stat(path.join(repoDir, 'docs', 'game-design', 'processes', 'rhythm_test.md'))
      .then(() => true)
      .catch(() => false);
    const legacyLogicExists = await fsp
      .stat(path.join(repoDir, 'logic'))
      .then(() => true)
      .catch(() => false);
    expect(procFileExists).toBe(true);
    expect(legacyLogicExists).toBe(false);

    const procUpdate = await apiJson<{ id: string }>(daemon, 'PATCH', '/api/processes/rhythm_test', {
      params: [{ key: 'walk', label: '移速', value: 2.2, min: 0.5, max: 5, step: 0.1, targetEntityId: 'settlement', targetComponent: 'SETTLE' }],
    });
    expect(procUpdate.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(
      receivedFrames.some(
        (f) => f.type === 'devtools.table.patch' && f.table === 'SETTLE' && f.key === 'walk' && f.value === 2.2,
      ),
    ).toBe(true);

    // 6. Remote CommandBus dispatch via POST /api/devtools/exec
    const execRes = await apiJson<{ ok: boolean; data: { placed: boolean; op: string } }>(
      daemon,
      'POST',
      '/api/devtools/exec',
      { op: 'settlement.place', args: { kind: 'hut', x: 10, z: 4 } },
    );
    expect(execRes.status).toBe(200);
    expect(execRes.data.ok).toBe(true);
    expect(execRes.data.data.placed).toBe(true);
    expect(execRes.data.data.op).toBe('settlement.place');

    ws.close();
  });

  it('Chain I: R5 Two-Way Level-Craft Workbench (layout load/save, terrain-aware Poisson scatter & biome rules -> game repo)', async () => {
    const homeDir = await makeTempDir();
    const repoDir = await makeTempDir();
    const daemon = await startLocalDaemon({
      port: 0,
      homeDir,
      projectsRoot: path.join(homeDir, 'projects'),
      sessionToken: 'chain-i-token',
    });
    handles.push(daemon);

    await fsp.mkdir(path.join(repoDir, 'assets', 'level-craft'), { recursive: true });
    await fsp.mkdir(path.join(repoDir, 'assets', 'models3d', 'env-v2'), { recursive: true });
    await fsp.writeFile(path.join(repoDir, 'package.json'), JSON.stringify({ name: '@test/level-game' }), 'utf8');
    await fsp.writeFile(
      path.join(repoDir, 'assets', 'models3d', 'env-v2', 'manifest.json'),
      JSON.stringify({
        assets: {
          island_cove_base: { id: 'island_cove_base', name: '海湾岛屿', category: 'rock', file: 'island_cove_base.glb' },
          abs_arch_palm: { id: 'abs_arch_palm', name: '拱形椰树', category: 'tree', file: 'abs_arch_palm.glb' },
          abs_cloud_shrub: { id: 'abs_cloud_shrub', name: '云团灌木', category: 'tree', file: 'abs_cloud_shrub.glb' },
          campfire_v2: { id: 'campfire_v2', name: '营火', category: 'building', file: 'campfire_v2.glb' },
        },
      }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'assets', 'level-craft', 'island-layout.json'),
      JSON.stringify({
        schema: 'orbis-level-layout/v1',
        id: 'coastal-island-showcase',
        name: '测试海岛',
        updatedAt: new Date().toISOString(),
        assetManifest: 'assets/models3d/env-v2/manifest.json',
        mood: 'morning',
        placements: [
          { uid: 'plc_001', id: 'island_cove_base', x: 0, z: 0, fixedY: 0, rotY: 0, locked: true },
          { uid: 'plc_002', id: 'campfire_v2', x: 0, z: 4.4, yOff: -0.03, rotY: 0.2 },
        ],
      }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(repoDir, 'assets', 'level-craft', 'biome-rules.json'),
      JSON.stringify({
        schema: 'orbis-biome-rules/v1',
        updatedAt: new Date().toISOString(),
        biomes: {
          coast: { biome: 'coast', label: '海岸海湾', grassMul: 1, flowerMul: 1, treeDensityMul: 1, rockDensityMul: 1, reliefMul: 1, roadWearMul: 1, doodadMul: 1 },
        },
      }),
      'utf8',
    );

    const att = await apiJson<{ summary: { workspaceMode: string } }>(daemon, 'POST', '/api/projects/attach', {
      path: repoDir,
    });
    expect(att.status).toBe(201);

    // 1. Read layout & palette
    const getRes = await apiJson<{ layout: { placements: unknown[] }; palette: Array<{ id: string }> }>(
      daemon,
      'GET',
      '/api/level/layout',
    );
    expect(getRes.status).toBe(200);
    expect(getRes.data.layout.placements).toHaveLength(2);
    expect(getRes.data.palette.some((p) => p.id === 'abs_arch_palm')).toBe(true);

    // 2. Run terrain-aware Poisson-disk scatter
    const sct = await apiJson<{ ok: boolean; added: Array<{ id: string; zone: string }>; layout: { placements: unknown[] } }>(
      daemon,
      'POST',
      '/api/level/scatter',
      { preset: 'coastal_palms', count: 6, seed: 42 },
    );
    expect(sct.status).toBe(200);
    expect(sct.data.ok).toBe(true);
    expect(sct.data.added.length).toBeGreaterThan(0);
    expect(sct.data.layout.placements.length).toBe(2 + sct.data.added.length);

    // 3. Clear scattered items cleanly back to 2
    const clr = await apiJson<{ ok: boolean; layout: { placements: unknown[] } }>(
      daemon,
      'POST',
      '/api/level/scatter/clear',
      {},
    );
    expect(clr.status).toBe(200);
    expect(clr.data.layout.placements).toHaveLength(2);

    // 4. Update biome rule -> writes directly to game repo biome-rules.json
    const bioRes = await apiJson<{ ok: boolean; rule: { grassMul: number; flowerMul: number } }>(
      daemon,
      'PATCH',
      '/api/level/biomes/coast',
      { grassMul: 1.45, flowerMul: 1.8 },
    );
    expect(bioRes.status).toBe(200);
    expect(bioRes.data.rule.grassMul).toBe(1.45);
    expect(bioRes.data.rule.flowerMul).toBe(1.8);
    const savedBiomeFile = JSON.parse(
      await fsp.readFile(path.join(repoDir, 'assets', 'level-craft', 'biome-rules.json'), 'utf8'),
    ) as { biomes: { coast: { grassMul: number } } };
    expect(savedBiomeFile.biomes.coast.grassMul).toBe(1.45);
  });
});
