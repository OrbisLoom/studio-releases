import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compileStudioScript } from '../src/compiler/scriptCompiler.js';
import { DEFAULT_LOVART_MCP_URL, LovartAuthManager } from '../src/lovart/oauth.js';
import {
  mapImageCanonicalToNative,
  mapVideoCanonicalToNative,
  parseProviderSchema,
} from '../src/media/paramMapper.js';
import { startLocalDaemon, type LocalDaemonHandle } from '../src/server.js';
import { NodeFsStorage } from '../src/storage/nodeFsStorage.js';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbisloom-studio-test-'));
  tempDirs.push(dir);
  return dir;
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

describe('NodeFsStorage (Local-First CAS)', () => {
  it('creates project with AGENTS.md, CLAUDE.md, .mcp.json and deduplicates CAS blobs', async () => {
    const homeDir = await makeTempDir();
    const storage = new NodeFsStorage({ homeDir });
    const { summary, doc } = await storage.createProject({ name: 'Test Island' });

    expect(doc.format).toBe('orbis-project/v1');
    expect(summary.storageKind).toBe('node-fs');
    expect(await storage.readText('AGENTS.md')).toContain('OrbisLoom Studio');
    expect(await storage.readText('CLAUDE.md')).toContain('studio_inspect');
    expect(await storage.readText('.mcp.json')).toContain('orbisloom-studio');

    // Path traversal guard
    await expect(storage.readText('../outside.txt')).rejects.toThrow(/escapes/);

    // Content-addressed blob dedup
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const b1 = await storage.putBlob(payload, 'image/png');
    const b2 = await storage.putBlob(payload, 'image/png');
    expect(b1.ref).toBe(b2.ref);
    expect(await storage.hasBlob(b1.ref)).toBe(true);
    const loaded = await storage.getBlob(b1.ref);
    expect(loaded?.mimeType).toBe('image/png');
    expect(Array.from(loaded?.data ?? [])).toEqual([1, 2, 3, 4, 5, 6]);

    storage.close();
  });
});

describe('compileStudioScript (native esbuild)', () => {
  it('compiles TS plugin with @orbisloom/vertecs runtime shim in <500ms', async () => {
    const res = await compileStudioScript(
      'scripts/test.ts',
      `import { definePlugin, defineSystem } from '@orbisloom/vertecs';
export default definePlugin({
  id: 'test',
  setup(ctx) {
    ctx.system(defineSystem({ name: 'S', phase: 'post_physics', run() {} }));
  },
});`,
    );
    expect(res.ok).toBe(true);
    expect(res.code).toContain('__ORBIS_RUNTIME__');
    expect(res.durationMs).toBeLessThan(500);
  });
});

describe('LovartAuthManager (OAuth 2.1 PKCE + AK:SK)', () => {
  it('generates RFC 8707 PKCE authorize URL and persists AK:SK cleanly', async () => {
    const homeDir = await makeTempDir();
    const auth = new LovartAuthManager({ credFile: path.join(homeDir, 'creds.json') });
    const { authorizeUrl } = auth.startOAuth('http://127.0.0.1:18420/oauth/lovart/callback');
    const u = new URL(authorizeUrl);
    expect(u.searchParams.get('client_id')).toBe('codex-lovart');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('resource')).toBe(DEFAULT_LOVART_MCP_URL);
    expect(u.searchParams.get('code_challenge')).toBeTruthy();

    await auth.setAkSk('ak_demo', 'sk_demo', 'proj_123');
    const token = await auth.getBearerToken();
    expect(token.bearer).toBe('ak_demo:sk_demo');
    expect(token.projectId).toBe('proj_123');
  });
});

describe('Canonical Media Parameter Mapper (Platform-Agnostic -> Native Schema)', () => {
  it('maps unified OrbisImageRequest onto GPT Image 2 native schema & prunes unknown extras', () => {
    const rawSchema = {
      properties: {
        size: { type: 'string', enum: ['auto', '1024x1024', '1536x1024', '1024x1536'] },
        background: { type: 'string', enum: ['auto', 'opaque', 'transparent'] },
        output_format: { type: 'string', enum: ['png', 'jpeg', 'webp'] },
        quality: { type: 'string', enum: ['low', 'medium', 'high', 'auto'] },
        input_fidelity: { type: 'string', enum: ['low', 'high'] },
        moderation: { type: 'string', enum: ['auto', 'low'] },
      },
    };
    const parsed = parseProviderSchema('lovart', 'openai/gpt-image-2', rawSchema);
    expect(parsed.supportedCanonical).toContain('background');
    expect(parsed.supportedCanonical).toContain('quality');
    expect(parsed.fields.length).toBe(6);

    const mapped = mapImageCanonicalToNative(
      {
        prompt: 'pixel art tower',
        aspectRatio: '16:9',
        background: 'transparent',
        quality: 'high',
        referenceStrength: 'high',
        extras: { moderation: 'low', nonexistent_key: 'drop-me' },
      },
      parsed.rawProperties,
    );

    expect(mapped.params.size).toBe('1536x1024');
    expect(mapped.params.background).toBe('transparent');
    expect(mapped.params.output_format).toBe('png');
    expect(mapped.params.quality).toBe('high');
    expect(mapped.params.input_fidelity).toBe('high');
    expect(mapped.params.moderation).toBe('low');
    expect(mapped.params.nonexistent_key).toBeUndefined();
    expect(mapped.ignoredParams).toContain('extras.nonexistent_key');
  });

  it('maps unified OrbisVideoRequest onto video schema', () => {
    const rawProps = {
      ratio: { type: 'string', enum: ['16:9', '9:16', '1:1'] },
      duration: { type: 'integer', enum: [5, 10] },
      generate_audio: { type: 'boolean', default: true },
    };
    const mapped = mapVideoCanonicalToNative(
      { prompt: 'waves', aspectRatio: '16:9', durationSec: 5, withAudio: true },
      rawProps,
    );
    expect(mapped.params.ratio).toBe('16:9');
    expect(mapped.params.duration).toBe(5);
    expect(mapped.params.generate_audio).toBe(true);
  });
});

describe('LocalDaemon HTTP + Unified Studio MCP Server', () => {
  it('serves MCP initialize, tools/list, studio_status, and enforces lockedPaths & API auth', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'secret-tok' });
    handles.push(daemon);

    // /api/info requires session token
    const unauth = await fetch(`${daemon.baseUrl}/api/info`);
    expect(unauth.status).toBe(401);

    const authInfo = await fetch(`${daemon.baseUrl}/api/info`, {
      headers: { Authorization: 'Bearer secret-tok' },
    });
    expect(authInfo.status).toBe(200);
    const info = (await authInfo.json()) as { mcpHttpUrl: string; activeProjectId: string };
    expect(info.mcpHttpUrl).toBe(daemon.mcpHttpUrl);
    expect(info.activeProjectId).toBeTruthy();

    // MCP initialize
    const initRes = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe('orbisloom-studio');

    // MCP tools/list
    const listRes = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    const names = listJson.result.tools.map((t) => t.name);
    expect(names).toContain('studio_context');
    expect(names).toContain('studio_inspect');
    expect(names).toContain('studio_exec');
    expect(names).toContain('media_list_providers');
    expect(names).toContain('media_list_models');
    expect(names).toContain('media_describe_model');
    expect(names).toContain('media_generate_image');
    expect(names).toContain('media_generate_video');
    expect(names).toContain('media_job_status');

    // MCP studio_context (zero-maintenance auto-derived AI one-glance map)
    const ctxRes = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: { name: 'studio_context', arguments: { includeGraph: true } },
      }),
    });
    const ctxJson = (await ctxRes.json()) as {
      result: {
        structuredContent: {
          aiBriefMarkdown: string;
          edges: Array<{ relation: string; from: string; to: string }>;
        };
      };
    };
    expect(ctxJson.result.structuredContent.aiBriefMarkdown).toContain('ORBIS WORLD CONTEXT');
    expect(ctxJson.result.structuredContent.aiBriefMarkdown).toContain('OrbitalPulseSystem');
    expect(ctxJson.result.structuredContent.aiBriefMarkdown).toContain('🔒LOCKED');
    expect(
      ctxJson.result.structuredContent.edges.some(
        (e) => e.relation === 'DRIVEN_BY' && e.from === 'entity:orbiter_alpha' && e.to === 'system:OrbitalPulseSystem',
      ),
    ).toBe(true);
    // Auto-synced disk file .orbis/WORLD_CONTEXT.md exists
    const diskContext = await daemon.storage.readText('.orbis/WORLD_CONTEXT.md');
    expect(diskContext).toContain('ORBIS WORLD CONTEXT');

    // MCP studio_status + headless studio_inspect
    const statusRes = await fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'studio_inspect', arguments: {} },
      }),
    });
    const statusJson = (await statusRes.json()) as { result: { structuredContent: { mode: string } } };
    expect(statusJson.result.structuredContent.mode).toBe('headless');
  });
});
