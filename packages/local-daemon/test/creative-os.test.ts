import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AGENTS_AUTO_HEADER, validateGlbContract } from '@orbisloom/open-game-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbis-creative-os-'));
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

afterEach(async () => {
  while (handles.length > 0) {
    await handles.pop()!.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Creative OS Kernel — .creative/ Filesystem, Real Craft Workshops, Live Overlay & Security', () => {
  it('blocks cross-origin browser /mcp requests and withholds wildcard localhost CORS credentials', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'sec-tok' });
    handles.push(daemon);

    // Untrusted random localhost port MUST NOT receive Access-Control-Allow-Origin or invoke /mcp
    const untrustedMcp = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:44444',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(untrustedMcp.status).toBe(403);
    expect(untrustedMcp.headers.get('access-control-allow-origin')).toBeNull();

    // CLI / Stdio-style HTTP MCP client (no Origin header) continues to work cleanly
    const cliMcp = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(cliMcp.status).toBe(200);
    const toolsJson = (await cliMcp.json()) as { result: { tools: Array<{ name: string }> } };
    const toolNames = toolsJson.result.tools.map((t) => t.name);
    expect(toolNames).toContain('creative_await_mention');
    expect(toolNames).toContain('creative_resolve_mention');
    expect(toolNames).toContain('creative_run_workshop');
    expect(toolNames).toContain('creative_inspect_runtime');
  });

  it('runs the full Creative OS handcrafted lifecycle: Scratch -> Deliverable -> Real Flora/UI/Sim Workshops -> Live Overlay -> Rejection Decision Log -> Sign-off Publish', async () => {
    const homeDir = await makeTempDir();
    const fakeUniverse = await makeTempDir();
    const sharedVaultDir = path.join(fakeUniverse, 'game-assets', 'shared');
    const gameRepoDir = path.join(fakeUniverse, 'game-universe', 'pelican-harbor');
    await fsp.mkdir(sharedVaultDir, { recursive: true });
    await fsp.mkdir(path.join(gameRepoDir, 'src', 'domain'), { recursive: true });
    await fsp.writeFile(
      path.join(gameRepoDir, 'package.json'),
      JSON.stringify({ name: '@orbisloom/pelican-harbor' }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(gameRepoDir, 'assets.manifest.json'),
      JSON.stringify({ shared: [] }, null, 2),
      'utf8',
    );

    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'creative-tok' });
    handles.push(daemon);

    // 1. Attach external game repo -> ZERO .creative or WORLD_CONTEXT.md written inside gameRepoDir!
    const att = await apiJson(daemon, 'POST', '/api/projects/attach', { path: gameRepoDir });
    expect(att.status).toBe(201);
    const hasWorldCtxInRepo = await fsp
      .stat(path.join(gameRepoDir, '.orbis', 'WORLD_CONTEXT.md'))
      .then(() => true)
      .catch(() => false);
    const hasCreativeInRepo = await fsp
      .stat(path.join(gameRepoDir, '.creative'))
      .then(() => true)
      .catch(() => false);
    expect(hasWorldCtxInRepo).toBe(false);
    expect(hasCreativeInRepo).toBe(false);

    // 2. Inspect external `.creative/` directory, `AGENTS.md`, and dual-root `.code-workspace`
    const wsRes = await apiJson<{
      workspaceDir: string;
      codeWorkspacePath: string;
      agentsMarkdown: string;
      snapshot: { deliverables: Array<{ id: string; status: string }> };
    }>(daemon, 'GET', '/api/creative/workspace');
    expect(wsRes.status).toBe(200);
    expect(wsRes.data.agentsMarkdown.startsWith(AGENTS_AUTO_HEADER)).toBe(true);
    const codeWsRaw = JSON.parse(await fsp.readFile(wsRes.data.codeWorkspacePath, 'utf8')) as {
      folders: Array<{ name: string; path: string }>;
    };
    expect(codeWsRaw.folders).toHaveLength(2);

    // 3. Freeform Scratch -> Promote to Deliverable (`draft`) -> Guard blocks premature Work Order!
    const scratchRes = await apiJson<{ item: { id: string } }>(daemon, 'POST', '/api/creative/scratch', {
      title: '灵感：码头灯塔风向标',
      scratchKind: 'idea',
      bodyMarkdown: '随海风方向摆动的铜铸鹈鹕风向标。\n\n| 参数 | 建议 |\n|---|---|\n| 高度 | 1.2m |',
    });
    expect(scratchRes.status).toBe(201);

    const promoRes = await apiJson<{ deliverable: { id: string; status: string; relFilePath: string } }>(
      daemon,
      'POST',
      `/api/creative/scratch/${scratchRes.data.item.id}/promote`,
      {
        milestone: 'M1-pier-slice',
        deliverableId: 'lighthouse_vane',
        kind: 'asset-3d',
        workshopId: 'orbis.stylized-flora',
      },
    );
    expect(promoRes.status).toBe(201);
    expect(promoRes.data.deliverable.status).toBe('draft');

    const blockedOrder = await apiJson<{ error: string }>(
      daemon,
      'POST',
      '/api/creative/deliverables/lighthouse_vane/work-order',
      {},
    );
    expect(blockedOrder.status).toBe(400);
    expect(blockedOrder.data.error).toMatch(/draft/);

    // 4. Verify byte-for-byte Markdown body preservation when AI writes custom Markdown body on disk
    //    and Studio UI mutates status to `ready`
    const delivDiskPath = path.join(wsRes.data.workspaceDir, promoRes.data.deliverable.relFilePath);
    const beforePatchText = await fsp.readFile(delivDiskPath, 'utf8');
    const customAiAppendix = '\n### Agent Architecture Table\n| Component | Tick |\n|---|---|\n| WindVane | Fixed |\n';
    await fsp.writeFile(delivDiskPath, beforePatchText + customAiAppendix, 'utf8');
    await new Promise((r) => setTimeout(r, 150)); // let debounced watcher pick up external AI edit

    await apiJson(daemon, 'PATCH', '/api/creative/deliverables/lighthouse_vane', { status: 'ready' });
    const afterUiPatchText = await fsp.readFile(delivDiskPath, 'utf8');
    expect(afterUiPatchText).toContain(customAiAppendix);

    // 5. Real Production Workshops:
    //    a) `orbis.game-ui-motif` MUST reject generic office font `Arial`!
    const badUiRun = await apiJson<{ qaReceipt: { passed: boolean; summary: string } }>(
      daemon,
      'POST',
      '/v1/workshops/orbis.game-ui-motif/runs',
      {
        inputs: { fontFamilyName: 'Arial', pressedOffsetY: 0 },
      },
    );
    expect(badUiRun.status).toBe(200);
    expect(badUiRun.data.qaReceipt.passed).toBe(false);

    //    b) `coastal_olive_tree` runs REAL `flora-kit` + `vertecs-forge` (>10KB multi-hundred-triangle binary GLB!)
    const floraRun = await apiJson<{
      summary: { byteLength: number; qaReceipt: { passed: boolean }; artifactRelPath: string };
    }>(daemon, 'POST', '/api/creative/deliverables/coastal_olive_tree/run-workshop', {});
    expect(floraRun.status).toBe(200);
    expect(floraRun.data.summary.qaReceipt.passed).toBe(true);
    expect(floraRun.data.summary.byteLength).toBeGreaterThan(10_000);

    const streamedGlbRes = await fetch(
      `${daemon.baseUrl}/creative-artifacts/${floraRun.data.summary.artifactRelPath.replace(/^artifacts\//, '')}`,
    );
    expect(streamedGlbRes.status).toBe(200);
    const glbBytes = new Uint8Array(await streamedGlbRes.arrayBuffer());
    expect(validateGlbContract(glbBytes).ok).toBe(true);

    // 6. Live Game `/ws/devtools` Session Overlay (`devtools.overlay.apply`) — zero repo pollution!
    const wsFrames: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws/devtools`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as Record<string, unknown>;
      wsFrames.push(msg);
      if (msg.type === 'devtools.overlay.apply' && typeof msg.requestId === 'string') {
        ws.send(
          JSON.stringify({
            type: 'devtools.exec.reply',
            requestId: msg.requestId,
            ok: true,
            data: { swappedSlot: msg.targetKey },
          }),
        );
      }
    });
    ws.send(JSON.stringify({ type: 'devtools.hello', appName: 'pelican-harbor', entityCount: 18 }));
    await new Promise((r) => setTimeout(r, 40));

    const overlayRes = await apiJson<{ ok: boolean; artifactUrl: string }>(
      daemon,
      'POST',
      '/api/creative/deliverables/coastal_olive_tree/overlay',
      { targetKey: 'pier_entrance_tree' },
    );
    expect(overlayRes.status).toBe(200);
    expect(overlayRes.data.ok).toBe(true);
    expect(wsFrames.some((f) => f.type === 'devtools.overlay.apply' && f.targetKey === 'pier_entrance_tree')).toBe(
      true,
    );
    ws.close();

    // 7. Reject once -> appends immutable `Decision Log` + creates `inbox/AT-001.md` + updates `AGENTS.md`!
    const rejRes = await apiJson<{
      deliverable: { status: string; decisionLog: string[] };
      ticket: { id: string };
    }>(daemon, 'POST', '/api/creative/deliverables/coastal_olive_tree/reject', {
      reason: '树冠下缘提高 25cm，避免遮挡码头指路牌',
    });
    expect(rejRes.status).toBe(200);
    expect(rejRes.data.deliverable.status).toBe('in_progress');
    expect(rejRes.data.deliverable.decisionLog.some((l) => l.includes('树冠下缘提高 25cm'))).toBe(true);
    expect(rejRes.data.ticket.id).toBe('AT-001');

    // 8. Sign-off & Publish -> crystallizes `.glb` to `game-assets/shared/creative-craft/...` + updates `assets.manifest.json`!
    const signRes = await apiJson<{
      result: { status: string; routeUsed: string; publishedRepoPath: string };
    }>(daemon, 'POST', '/api/creative/deliverables/coastal_olive_tree/sign-off', {});
    expect(signRes.status).toBe(200);
    expect(signRes.data.result.status).toBe('accepted');
    expect(signRes.data.result.routeUsed).toBe('shared_vault');
    const manifestAfter = JSON.parse(
      await fsp.readFile(path.join(gameRepoDir, 'assets.manifest.json'), 'utf8'),
    ) as { shared: string[] };
    expect(manifestAfter.shared).toContain('creative-craft/pelican-harbor/coastal_olive_tree.glb');

    const finalAgentsMd = await fsp.readFile(path.join(wsRes.data.workspaceDir, 'AGENTS.md'), 'utf8');
    expect(finalAgentsMd).toContain('[LOCKED — DO NOT REGRESS]');
    expect(finalAgentsMd).toContain('coastal_olive_tree');
  });

  it('prevents white-screen 404 runtime on pure engine libraries (no index.html) and suggests nearby playable game repos', async () => {
    const homeDir = await makeTempDir();
    const fakeUniverse = await makeTempDir();
    const engineLibDir = path.join(fakeUniverse, 'game-engine');
    const gameRepoDir = path.join(fakeUniverse, 'game-universe', 'pelican-harbor');
    await fsp.mkdir(path.join(engineLibDir, 'src'), { recursive: true });
    await fsp.mkdir(path.join(gameRepoDir, 'src'), { recursive: true });
    await fsp.writeFile(
      path.join(engineLibDir, 'package.json'),
      JSON.stringify({ name: '@orbisloom/game-engine', devDependencies: { vite: '^5.0.0' } }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(gameRepoDir, 'package.json'),
      JSON.stringify({ name: '@orbisloom/pelican-harbor' }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(gameRepoDir, 'index.html'),
      '<!doctype html><html><body><div id="stage-host"></div></body></html>',
      'utf8',
    );

    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'lib-guard-tok' });
    handles.push(daemon);

    const att = await apiJson<{ doc: { runtime?: { kind: string } } }>(daemon, 'POST', '/api/projects/attach', {
      path: engineLibDir,
    });
    expect(att.status).toBe(201);
    expect(att.data.doc.runtime?.kind).toBe('studio-slots');

    const rt = await apiJson<{
      kind: string;
      running: boolean;
      error?: string;
      suggestedRepos?: Array<{ name: string; path: string }>;
    }>(daemon, 'GET', '/api/runtime/status');
    expect(rt.status).toBe(200);
    expect(rt.data.kind).toBe('studio-slots');
    expect(rt.data.running).toBe(false);
    expect(rt.data.error).toBeTruthy();
    expect(rt.data.suggestedRepos?.some((r) => r.name === '@orbisloom/pelican-harbor')).toBe(true);
  });
});
