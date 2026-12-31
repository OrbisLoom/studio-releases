import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { CollabServerFrame } from '@orbisloom/studio-protocol';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';

const handles: LocalDaemonHandle[] = [];
const tmpDirs: string[] = [];

afterEach(async () => {
  while (handles.length > 0) {
    const h = handles.pop()!;
    await h.close();
  }
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

async function createTestDaemon() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orbis-collab-e2e-'));
  tmpDirs.push(dir);
  const daemon = await startLocalDaemon({
    port: 0,
    homeDir: path.join(dir, 'home'),
    projectsRoot: path.join(dir, 'projects'),
    sessionToken: 'collab-test-token',
  });
  handles.push(daemon);
  return daemon;
}

async function apiJson(daemon: LocalDaemonHandle, urlPath: string, init: RequestInit = {}) {
  const res = await fetch(`${daemon.baseUrl}${urlPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${daemon.sessionToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const data = await res.json();
  return { status: res.status, data };
}

function connectWs(baseUrl: string, token: string, clientId: string, name: string) {
  const wsUrl = `${baseUrl.replace(/^http/, 'ws')}/ws/collab?token=${encodeURIComponent(token)}&clientId=${encodeURIComponent(clientId)}&name=${encodeURIComponent(name)}`;
  const ws = new WebSocket(wsUrl);
  const inbox: CollabServerFrame[] = [];
  const waiters: Array<(frame: CollabServerFrame) => void> = [];

  ws.on('message', (raw) => {
    const frame = JSON.parse(String(raw)) as CollabServerFrame;
    inbox.push(frame);
    const snapshot = waiters.splice(0, waiters.length);
    for (const fn of snapshot) {
      fn(frame);
    }
  });

  const waitFor = (pred: (f: CollabServerFrame) => boolean, timeoutMs = 4000) =>
    new Promise<CollabServerFrame>((resolve, reject) => {
      const existing = inbox.find(pred);
      if (existing) {
        resolve(existing);
        return;
      }
      const timer = setTimeout(() => reject(new Error(`WS frame timeout (${clientId})`)), timeoutMs);
      const onMsg = (f: CollabServerFrame) => {
        if (pred(f)) {
          clearTimeout(timer);
          resolve(f);
        } else {
          waiters.push(onMsg);
        }
      };
      waiters.push(onMsg);
    });

  return { ws, inbox, waitFor };
}

describe('Phase C2 + C3 E2E: Multi-Slot Hot-Swap, Concurrent Leases, Parallel Lanes & Multi-Window WS Sync', () => {
  it('validates multi-slot plugins with cross-bundle shared components & blocks write-write/command conflicts', async () => {
    const daemon = await createTestDaemon();

    // Shared component contract
    await apiJson(daemon, '/api/file', {
      method: 'PUT',
      body: JSON.stringify({
        path: 'scripts/shared/economy.ts',
        content: `import { defineSharedComponent } from '@orbisloom/vertecs';
export const HarborWarehouse = defineSharedComponent('harbor.Warehouse', { fish: 0 });
`,
      }),
    });

    // Slot 1: Fishing
    const fishSrc = `import { definePlugin, defineSystem, S } from '@orbisloom/vertecs';
import { HarborWarehouse } from '../shared/economy';
export default definePlugin({
  id: 'gameplay.fishing',
  slot: 'gameplay.fishing',
  setup(ctx) {
    ctx.command({ op: 'harbor.fish', summary: 'Fish', args: S.obj({}), handler: () => ({ ok: true }) });
    ctx.system(defineSystem({
      name: 'FishingSystem',
      phase: 'update',
      access: { write: [HarborWarehouse] },
      run() {},
    }));
  },
});`;
    const r1 = await apiJson(daemon, '/api/scripts/compile-slot', {
      method: 'POST',
      body: JSON.stringify({ path: 'scripts/plugins/gameplay.fishing.ts', source: fishSrc, strict: true }),
    });
    expect(r1.status).toBe(200);
    expect(r1.data.validation.ok).toBe(true);

    // Slot 2: Intentionally colliding command op + unordered write-write race on HarborWarehouse
    const badRaidSrc = `import { definePlugin, defineSystem, S } from '@orbisloom/vertecs';
import { HarborWarehouse } from '../shared/economy';
export default definePlugin({
  id: 'gameplay.raid',
  slot: 'gameplay.raid',
  setup(ctx) {
    ctx.command({ op: 'harbor.fish', summary: 'Clash', args: S.obj({}), handler: () => ({ ok: true }) });
    ctx.system(defineSystem({
      name: 'PirateRaidSystem',
      phase: 'update',
      access: { write: [HarborWarehouse] },
      run() {},
    }));
  },
});`;
    const rBad = await apiJson(daemon, '/api/scripts/compile-slot', {
      method: 'POST',
      body: JSON.stringify({ path: 'scripts/plugins/gameplay.raid.ts', source: badRaidSrc, strict: true }),
    });
    expect(rBad.status).toBe(400);
    expect(rBad.data.validation.ok).toBe(false);
    expect(rBad.data.validation.commandConflicts).toHaveLength(1);
    expect(rBad.data.validation.writeWriteRaces).toHaveLength(1);

    // Fixed Slot 2: distinct op + `after: 'FishingSystem'` passes strict validateSwap!
    const goodRaidSrc = `import { definePlugin, defineSystem, S } from '@orbisloom/vertecs';
import { HarborWarehouse } from '../shared/economy';
export default definePlugin({
  id: 'gameplay.raid',
  slot: 'gameplay.raid',
  setup(ctx) {
    ctx.command({ op: 'harbor.raid', summary: 'Raid', args: S.obj({}), handler: () => ({ ok: true }) });
    ctx.system(defineSystem({
      name: 'PirateRaidSystem',
      phase: 'update',
      after: 'FishingSystem',
      access: { write: [HarborWarehouse] },
      run() {},
    }));
  },
});`;
    const rGood = await apiJson(daemon, '/api/scripts/compile-slot', {
      method: 'POST',
      body: JSON.stringify({ path: 'scripts/plugins/gameplay.raid.ts', source: goodRaidSrc, strict: true }),
    });
    expect(rGood.status).toBe(200);
    expect(rGood.data.validation.ok).toBe(true);

    const slotsRes = await apiJson(daemon, '/api/scripts/slots');
    expect(slotsRes.status).toBe(200);
    const slotNames = slotsRes.data.slots.map((s: { slot: string }) => s.slot);
    expect(slotNames).toContain('gameplay.fishing');
    expect(slotNames).toContain('gameplay.raid');
  });

  it('enforces soft TTL leases and expectedRev 409 conflict guard on file writes, plus 0ms A/B slot audition & adopt', async () => {
    const daemon = await createTestDaemon();

    // Agent A claims fishing slot file
    const claim = await apiJson(daemon, '/api/collab/claim', {
      method: 'POST',
      body: JSON.stringify({
        targetPath: 'file:scripts/plugins/gameplay.fishing.ts',
        actorId: 'agent:agy-gameplay',
        displayName: 'AGY Gameplay',
      }),
    });
    expect(claim.status).toBe(200);

    // Agent B writing the leased file gets 409 Conflict!
    const blocked = await apiJson(daemon, '/api/file', {
      method: 'PUT',
      body: JSON.stringify({
        path: 'scripts/plugins/gameplay.fishing.ts',
        content: '// hijacked',
        actorId: 'agent:claude-art',
      }),
    });
    expect(blocked.status).toBe(409);
    expect(blocked.data.holderId).toBe('agent:agy-gameplay');

    // Agent B writing a DIFFERENT slot file succeeds concurrently!
    const allowed = await apiJson(daemon, '/api/file', {
      method: 'PUT',
      body: JSON.stringify({
        path: 'scripts/plugins/presentation.style.ts',
        content: `import { definePlugin } from '@orbisloom/vertecs'; export default definePlugin({ id: 'style', slot: 'presentation.style', setup() {} });`,
        actorId: 'agent:claude-art',
      }),
    });
    expect(allowed.status).toBe(200);

    // Release lease & verify expectedRev mismatch triggers 409
    await apiJson(daemon, '/api/collab/release', {
      method: 'POST',
      body: JSON.stringify({ targetPath: 'file:scripts/plugins/gameplay.fishing.ts', actorId: 'agent:agy-gameplay' }),
    });
    const firstWrite = await apiJson(daemon, '/api/file', {
      method: 'PUT',
      body: JSON.stringify({
        path: 'scripts/plugins/gameplay.fishing.ts',
        content: `import { definePlugin } from '@orbisloom/vertecs'; export default definePlugin({ id: 'fish.v1', slot: 'gameplay.fishing', setup() {} });`,
        actorId: 'agent:agy-gameplay',
      }),
    });
    expect(firstWrite.status).toBe(200);
    const staleWrite = await apiJson(daemon, '/api/file', {
      method: 'PUT',
      body: JSON.stringify({
        path: 'scripts/plugins/gameplay.fishing.ts',
        content: '// stale',
        actorId: 'agent:claude-art',
        expectedRev: firstWrite.data.rev - 1,
      }),
    });
    expect(staleWrite.status).toBe(409);

    // Register A/B proposals & audition + adopt
    const propA = await apiJson(daemon, '/api/scripts/proposals', {
      method: 'POST',
      body: JSON.stringify({
        slot: 'gameplay.fishing',
        label: 'Casual Auto-Reel',
        source: `import { definePlugin } from '@orbisloom/vertecs'; export default definePlugin({ id: 'fish.casual', slot: 'gameplay.fishing', setup() {} });`,
        actorId: 'agent:agy',
        authorName: 'AGY',
      }),
    });
    const propB = await apiJson(daemon, '/api/scripts/proposals', {
      method: 'POST',
      body: JSON.stringify({
        slot: 'gameplay.fishing',
        label: 'Hardcore Tension',
        source: `import { definePlugin } from '@orbisloom/vertecs'; export default definePlugin({ id: 'fish.hardcore', slot: 'gameplay.fishing', setup() {} });`,
        actorId: 'agent:claude',
        authorName: 'Claude',
      }),
    });
    expect(propA.status).toBe(201);
    expect(propB.status).toBe(201);

    const aud = await apiJson(daemon, '/api/scripts/proposals/audition', {
      method: 'POST',
      body: JSON.stringify({ slot: 'gameplay.fishing', proposalId: propB.data.proposalId }),
    });
    expect(aud.status).toBe(200);
    expect(aud.data.bundle.proposalLabel).toBe('Hardcore Tension');

    const adopt = await apiJson(daemon, '/api/scripts/proposals/adopt', {
      method: 'POST',
      body: JSON.stringify({ slot: 'gameplay.fishing', proposalId: propB.data.proposalId }),
    });
    expect(adopt.status).toBe(200);
    const saved = await daemon.storage.readText('scripts/plugins/gameplay.fishing.ts');
    expect(saved).toContain('fish.hardcore');
  });

  it('enforces Origin: null 403 security block, external @Mention await/resolve loop, isolated Process Canvas, Gameplay Loop GoldenTrace, and L3/L4 Dual-Route Publish', async () => {
    const daemon = await createTestDaemon();

    // 1. W1 Security Gate: `Origin: null` MUST be rejected with 403
    const nullRes = await fetch(`${daemon.baseUrl}/health`, {
      headers: { Origin: 'null' },
    });
    expect(nullRes.status).toBe(403);

    // 2. W2 External Agent `@Mention` long-poll wakeup & workspace WORLD_CONTEXT.md isolation
    const awaitPromise = daemon.mentions.awaitMention(10);
    const createdMention = await apiJson(daemon, '/api/mentions', {
      method: 'POST',
      body: JSON.stringify({
        sourceDomain: 'stage_3d',
        label: 'cottage_2f · roof',
        userNote: '挑檐加宽 12cm',
      }),
    });
    expect(createdMention.status).toBe(201);
    expect(createdMention.data.clipboardToken).toBe('@M1 [cottage_2f · roof] 挑檐加宽 12cm');
    const woken = await awaitPromise;
    expect(woken?.mentionId).toBe('M1');

    // 3. W3 + W5 Process-vs-Result Isolation & Four-Layer Dual-Route Publish (`shared_vault` L3 vs `game_local` L4)
    const fakeUniverse = await fs.mkdtemp(path.join(os.tmpdir(), 'orbis-universe-'));
    tmpDirs.push(fakeUniverse);
    const sharedDir = path.join(fakeUniverse, 'game-assets', 'shared');
    const gameRepo = path.join(fakeUniverse, 'game-universe', 'pelican-test');
    await fs.mkdir(sharedDir, { recursive: true });
    await fs.mkdir(path.join(gameRepo, 'src', 'domains', 'fishing'), { recursive: true });
    await fs.writeFile(path.join(gameRepo, 'assets.manifest.json'), JSON.stringify({ assets: {} }, null, 2), 'utf8');

    const bound = await apiJson(daemon, '/api/canvas/bind-repo', {
      method: 'POST',
      body: JSON.stringify({ localRootPath: gameRepo }),
    });
    expect(bound.status).toBe(200);
    // Binding MUST NOT create `.orbis` inside the game repo!
    await expect(fs.access(path.join(gameRepo, '.orbis'))).rejects.toThrow();

    // Run `orbis.clay-diorama` workshop -> spawns candidate asset card on canvas while keeping gameRepo untouched!
    const runRes = await apiJson(daemon, '/v1/workshops/orbis.clay-diorama/runs', {
      method: 'POST',
      body: JSON.stringify({
        inputs: { archetype: 'cottage_mediterranean_2f', seed: 42 },
        sourceCanvasNodeId: 'ws_diorama_1',
      }),
    });
    expect(runRes.status).toBe(200);
    const spawnedId = runRes.data.spawnedCanvasNodeId as string;
    expect(spawnedId).toBeTruthy();

    // Publish via L3 `shared_vault` route -> writes to `game-assets/shared/...`, updates `catalog.json` & `assets.manifest.json`!
    const pubRes = await apiJson(daemon, '/api/canvas/publish', {
      method: 'POST',
      body: JSON.stringify({ nodeIds: [spawnedId], deliveryRoute: 'shared_vault' }),
    });
    expect(pubRes.status).toBe(200);
    expect(pubRes.data.receipts[0].deliveryRoute).toBe('shared_vault');
    expect(pubRes.data.receipts[0].catalogUpdated).toBe(true);
    expect(pubRes.data.receipts[0].manifestUpdated).toBe(true);

    // 4. W4 Deterministic Gameplay Loop Simulation & GoldenTrace Handoff to `@Mention`
    const handoff = await apiJson(daemon, '/api/gameplay-loop/handoff', {
      method: 'POST',
      body: JSON.stringify({ nodeId: 'loop_core_1', steps: 40, seed: 77 }),
    });
    expect(handoff.status).toBe(201);
    expect(handoff.data.trace.diagnostics.deadlockFree).toBe(true);
    expect(handoff.data.mentionId).toBe('M2');
  });

  it('supports MCP Workshop authoring (editor_save_capability / editor_save_pipeline) and external relative GLB texture resolution via /blobs/<filename>', async () => {
    const daemon = await createTestDaemon();

    // 1. Register a custom CLI capability + pipeline via MCP JSON-RPC
    const callMcp = async (name: string, args: Record<string, unknown>) => {
      const res = await fetch(`${daemon.baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Math.floor(Math.random() * 10000),
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      return res.json();
    };

    const capRes = await callMcp('editor_save_capability', {
      id: 'blender_char_sculpt',
      name: 'Blender Character Sculpt',
      executor: 'cli',
      command: 'blender',
      args: ['--background', '--python', 'forge/sculpt.py'],
      trusted: true,
    });
    expect(capRes.result.isError).toBeFalsy();
    expect(capRes.result.structuredContent.id).toBe('blender_char_sculpt');

    const pipeRes = await callMcp('editor_save_pipeline', {
      id: 'blender_char_sculpt_rig',
      name: 'Blender 骨骼角色雕刻管线',
      targetKind: 'entity',
      nodes: [{ id: 'sculpt', label: 'Sculpt & Rig', capabilityId: 'blender_char_sculpt', inputs: {} }],
      outputBindings: { glb: '$sculpt.glb' },
    });
    expect(pipeRes.result.isError).toBeFalsy();
    expect(pipeRes.result.structuredContent.id).toBe('blender_char_sculpt_rig');

    const listRes = await callMcp('editor_list', {});
    const editors = listRes.result.structuredContent.editors as Array<{ id: string }>;
    expect(editors.some((e) => e.id === 'blender_char_sculpt_rig')).toBe(true);

    // 2. Import an external texture asset named `v7_atlas` and verify GET /blobs/v7_atlas.png resolves with 200 (zero 404s!)
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const imported = await daemon.assets.importAsset({
      name: 'v7_atlas',
      kind: 'image',
      mimeType: 'image/png',
      dataBase64: pngBytes.toString('base64'),
    });
    expect(imported.blobRef).toMatch(/^blob:sha256:/);

    const texResp = await fetch(`${daemon.baseUrl}/blobs/v7_atlas.png`);
    expect(texResp.status).toBe(200);
    expect(texResp.headers.get('content-type')).toBe('image/png');
    const fetchedBuf = Buffer.from(await texResp.arrayBuffer());
    expect(fetchedBuf.equals(pngBytes)).toBe(true);
  });

  it('elects a single Primary Viewport for WS bridge.rpc, merges different-component edits with 0 conflict, fails over cleanly, and authorizes LAN invite tokens', async () => {
    const daemon = await createTestDaemon();

    // Enable LAN invite token
    const lan = await apiJson(daemon, '/api/collab/lan-invite', { method: 'POST', body: '{}' });
    expect(lan.status).toBe(200);
    const inviteToken = lan.data.room.inviteToken as string;
    expect(inviteToken).toBeTruthy();

    // Connect Window 1 (host token) and Window 2 (LAN invite token!)
    const c1 = connectWs(daemon.baseUrl, daemon.sessionToken, 'win-1', 'Alice');
    const w1 = await c1.waitFor((f) => f.type === 'welcome');
    expect(w1.type === 'welcome' && w1.isPrimaryViewport).toBe(true);

    const c2 = connectWs(daemon.baseUrl, inviteToken, 'win-2', 'Bob');
    const w2 = await c2.waitFor((f) => f.type === 'welcome');
    expect(w2.type === 'welcome' && w2.isPrimaryViewport).toBe(false);

    // Count bridge.rpc invocations on both windows — ONLY Primary (win-1) may execute it!
    let rpc1 = 0;
    let rpc2 = 0;
    c1.ws.on('message', (raw) => {
      const f = JSON.parse(String(raw)) as CollabServerFrame;
      if (f.type === 'bridge.rpc') {
        rpc1 += 1;
        c1.ws.send(JSON.stringify({ type: 'bridge.rpc.result', requestId: f.requestId, ok: true, data: { from: 'win-1' } }));
      }
    });
    c2.ws.on('message', (raw) => {
      const f = JSON.parse(String(raw)) as CollabServerFrame;
      if (f.type === 'bridge.rpc') {
        rpc2 += 1;
      }
    });

    const inspectRes = await fetch(`${daemon.baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'studio_inspect', arguments: {} },
      }),
    });
    const inspectJson = await inspectRes.json();
    expect(inspectJson.result.structuredContent.from).toBe('win-1');
    expect(rpc1).toBe(1);
    expect(rpc2).toBe(0);

    // Concurrent component edits from baseSeq=0: Transform vs Material on SAME entity -> 0 false conflict!
    c1.ws.send(
      JSON.stringify({
        type: 'command.submit',
        txId: 'tx-move',
        baseSeq: 0,
        commands: [{ op: 'world.move', args: { id: 'hut', position: [3, 0, 1] } }],
      }),
    );
    const appliedMove = await c2.waitFor((f) => f.type === 'command.applied' && f.txId === 'tx-move');
    expect(appliedMove.type === 'command.applied' && appliedMove.seq).toBe(1);

    // Bob submits Material change with SAME stale baseSeq=0 -> succeeds cleanly!
    c2.ws.send(
      JSON.stringify({
        type: 'command.submit',
        txId: 'tx-mat',
        baseSeq: 0,
        commands: [{ op: 'world.setMaterial', args: { id: 'hut', color: '#ff9900' } }],
      }),
    );
    const appliedMat = await c1.waitFor((f) => f.type === 'command.applied' && f.txId === 'tx-mat');
    expect(appliedMat.type === 'command.applied' && appliedMat.seq).toBe(2);

    // Bob submits Transform change on SAME hut.Transform with stale baseSeq=0 -> concurrent_conflict!
    c2.ws.send(
      JSON.stringify({
        type: 'command.submit',
        txId: 'tx-conflict',
        baseSeq: 0,
        commands: [{ op: 'world.move', args: { id: 'hut', position: [9, 0, 9] } }],
      }),
    );
    const rejected = await c2.waitFor((f) => f.type === 'command.rejected' && f.txId === 'tx-conflict');
    expect(rejected.type === 'command.rejected' && rejected.code).toBe('concurrent_conflict');

    // Primary Viewport failover: closing win-1 promotes win-2 immediately!
    c1.ws.close();
    const promoted = await c2.waitFor(
      (f) => f.type === 'presence.snapshot' && f.status.room.primaryClientId === 'win-2',
    );
    expect(promoted.type).toBe('presence.snapshot');

    c2.ws.close();
  });
});
