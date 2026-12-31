import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  CustomEditorPipeline,
  EditorCapability,
  PipelineRunRecord,
  SceneDoc,
} from '@orbisloom/studio-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbisloom-e2e-phase4-'));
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

describe('OrbisLoom Studio Phase 4 — Multi-Candidate Manual Gate, publishOutputs Auto-Rebind & CLI Capability Registration E2E', () => {
  it('Chain P4-A: runs multi-candidate manual-gate pipeline, picks candidate #2, auto-rebinds output to target entity component & asset version, and supports CLI capability save/trust/delete', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p4-tok' });
    handles.push(daemon);

    // 1. Register a custom CLI capability via POST /api/editors/capabilities -> starts untrusted
    const cliCap: EditorCapability = {
      id: 'cli.d_ai_blender_demo',
      name: 'D:\\ai Blender Demo',
      description: 'Test CLI tool registration',
      executor: 'cli',
      command: process.execPath,
      args: ['-e', 'console.log(JSON.stringify({ stdout: "ok" }))'],
      inputs: [{ name: 'input', type: 'string', required: false }],
      outputs: [{ name: 'stdout', type: 'string' }],
      trusted: true, // server must force false for CLI until explicitly trusted!
    };
    const savedCap = await apiJson<EditorCapability>(daemon, 'POST', '/api/editors/capabilities', cliCap);
    expect(savedCap.status).toBe(201);
    expect(savedCap.data.trusted).toBe(false);

    // Approve Trust Gate
    const trustRes = await apiJson<{ trusted: string[] }>(daemon, 'POST', '/api/editors/trust', {
      capabilityId: 'cli.d_ai_blender_demo',
      trusted: true,
    });
    expect(trustRes.status).toBe(200);
    expect(trustRes.data.trusted).toContain('cli.d_ai_blender_demo');

    // 2. Save a multi-candidate manual-gate pipeline with publishOutputs auto-rebind rules
    const pipeline: CustomEditorPipeline = {
      id: 'style_picker_workshop',
      name: 'Style Picker Workshop',
      description: 'Proposes 3 variants, pauses for selection, and auto-rebinds to target entity + asset version',
      targetKind: 'entity',
      exposedInputs: [
        { key: 'subject', label: 'Subject', type: 'string', required: true, defaultValue: 'Harbor Cottage' },
      ],
      nodes: [
        {
          id: 'propose',
          label: 'Propose 3 Styles',
          capabilityId: 'builtin.candidate_variants',
          inputs: {
            baseText: '$input.subject',
            variantA: 'Toy-Clay',
            variantB: 'Deep-Ink',
            variantC: 'Sunlit',
          },
          mode: 'manual-gate',
        },
        {
          id: 'compose',
          label: 'Compose Spec',
          capabilityId: 'builtin.json_compose',
          inputs: {
            title: '$input.subject',
            prompt: '$propose.selected',
          },
          mode: 'auto',
        },
      ],
      outputBindings: {
        spec: '$compose.json',
        chosen: '$propose.selected',
      },
      publishOutputs: [
        { outputKey: 'spec', target: 'entity.component', componentKey: 'WorkshopStyle' },
        { outputKey: 'spec', target: 'asset.newVersion', assetGroupId: 'style_specs', assetName: 'Cottage Style Spec' },
      ],
      updatedAt: new Date().toISOString(),
    };

    const savedPipe = await apiJson<CustomEditorPipeline>(daemon, 'POST', '/api/editors', pipeline);
    expect(savedPipe.status).toBe(201);

    // 3. Run pipeline targeting entity `loom_core` -> pauses at `propose` manual-gate with 3 candidates
    const run1 = await apiJson<PipelineRunRecord>(daemon, 'POST', '/api/editors/style_picker_workshop/run', {
      inputs: { subject: 'Harbor Cottage' },
      targetEntityId: 'loom_core',
    });
    expect(run1.status).toBe(200);
    expect(run1.data.status).toBe('waiting_review');
    expect(run1.data.pausedNodeId).toBe('propose');
    const pausedNode = run1.data.nodes.find((n) => n.nodeId === 'propose')!;
    expect(Array.isArray(pausedNode.outputs?.candidates)).toBe(true);
    expect((pausedNode.outputs?.candidates as unknown[]).length).toBe(3);

    // 4. Reviewer picks candidate index 1 ("Deep-Ink") & approves -> pipeline finishes & auto-rebinds!
    const resumed = await apiJson<PipelineRunRecord>(
      daemon,
      'POST',
      `/api/editors/runs/${encodeURIComponent(run1.data.runId)}/resume`,
      {
        approved: true,
        selectedCandidateIndex: 1,
      },
    );
    expect(resumed.status).toBe(200);
    expect(resumed.data.status).toBe('completed');
    expect(resumed.data.finalOutputs.chosen).toBe('Harbor Cottage — Deep-Ink');
    expect(resumed.data.publishedActions).toHaveLength(2);

    // Verify `world/scene.json` entity `loom_core` automatically received `components.WorkshopStyle`!
    const scene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    const core = scene.entities.find((e) => e.id === 'loom_core')!;
    expect((core.components?.WorkshopStyle as Record<string, unknown>)?.prompt).toBe('Harbor Cottage — Deep-Ink');

    // Verify asset version was created in manifest
    const assetsRes = await apiJson<{ assets: Array<{ groupId: string; name: string }> }>(daemon, 'GET', '/api/assets');
    expect(assetsRes.data.assets.some((a) => a.groupId === 'style_specs')).toBe(true);

    // 5. Delete pipeline cleanly via DELETE /api/editors/:id
    const delRes = await apiJson<{ deletedId: string }>(daemon, 'DELETE', '/api/editors/style_picker_workshop');
    expect(delRes.status).toBe(200);
    expect(delRes.data.deletedId).toBe('style_picker_workshop');
  });

  it('Chain P4-B: zero-confirmation imports/ drop-in folder sync stacks versioned files idempotently and GLB modelBlobRef clears unused_asset warning', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p4-drop-tok' });
    handles.push(daemon);

    const root = daemon.storage.getActiveRootPath()!;
    const importsDir = path.join(root, 'imports');
    await fsp.mkdir(importsDir, { recursive: true });
    await fsp.writeFile(path.join(importsDir, 'harbor_tex_v1.png'), Buffer.from([137, 80, 78, 71, 1, 1]));
    await fsp.writeFile(path.join(importsDir, 'harbor_tex_v2.png'), Buffer.from([137, 80, 78, 71, 2, 2]));
    await fsp.mkdir(path.join(importsDir, 'bl_camp_hut'), { recursive: true });
    await fsp.writeFile(path.join(importsDir, 'bl_camp_hut', 'model.glb'), Buffer.from('glTF\x02\x00\x00\x00hut', 'utf8'));

    // First scan imports all 3 files: harbor_tex stacks v1 -> v2, AND bl_camp_hut/model.glb derives name "bl_camp_hut"!
    const scan1 = await apiJson<{ scanned: number; imported: Array<{ id: string; name: string; kind: string; version: number; groupId: string; blobRef: string }>; skipped: number }>(
      daemon,
      'POST',
      '/api/assets/scan',
      { folder: 'imports' },
    );
    expect(scan1.status).toBe(200);
    expect(scan1.data.scanned).toBe(3);
    expect(scan1.data.imported).toHaveLength(3);
    const texItems = scan1.data.imported.filter((a) => a.name === 'harbor_tex');
    expect(texItems).toHaveLength(2);
    expect(texItems[0].groupId).toBe(texItems[1].groupId);
    expect(texItems.map((x) => x.version).sort()).toEqual([1, 2]);
    expect(scan1.data.imported.find((a) => a.kind === 'glb')?.name).toBe('bl_camp_hut');

    // Second scan is 100% idempotent (0 new imports, 3 skipped)
    const scan2 = await apiJson<{ scanned: number; imported: unknown[]; skipped: number }>(
      daemon,
      'POST',
      '/api/assets/scan',
      { folder: 'imports' },
    );
    expect(scan2.data.imported).toHaveLength(0);
    expect(scan2.data.skipped).toBe(3);

    // Bind coastal_hut.glb via modelBlobRef & assetId -> ContextIndexer MUST NOT emit false unused_asset warning
    const hut = scan1.data.imported.find((a) => a.kind === 'glb')!;
    const scene = JSON.parse((await daemon.storage.readText('world/scene.json'))!) as SceneDoc;
    scene.entities.push({
      id: 'hut_01',
      name: 'Coastal Hut',
      kind: 'glb',
      modelBlobRef: hut.blobRef as `blob:sha256:${string}`,
      assetId: hut.id,
      position: [2, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: '#ffffff',
    });
    await daemon.storage.writeText('world/scene.json', JSON.stringify(scene, null, 2));

    const ctxRes = await apiJson<{ diagnostics: Array<{ code: string; nodeId?: string }> }>(daemon, 'GET', '/api/context');
    const falseUnused = ctxRes.data.diagnostics.find(
      (d) => d.code === 'unused_asset' && d.nodeId === `asset:${hut.id}`,
    );
    expect(falseUnused).toBeUndefined();
  });
});
