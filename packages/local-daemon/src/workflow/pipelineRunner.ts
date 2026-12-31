import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CustomEditorPipeline,
  EditorCapability,
  PipelineNodeDef,
  PipelineNodeRunState,
  PipelinePublishedAction,
  PipelineRunRecord,
  PortValueType,
  SceneDoc,
} from '@orbisloom/studio-protocol';
import type { AssetService } from '../assets/assetService.js';
import type { MediaGatewayService } from '../media/mediaProvider.js';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';

const execFileAsync = promisify(execFile);

const BUILTIN_CAPABILITIES: EditorCapability[] = [
  {
    id: 'builtin.text_format',
    name: 'Format Text / Prompt',
    description: 'Interpolates {{key}} placeholders using input values to craft structured prompts or copy.',
    executor: 'builtin',
    trusted: true,
    inputs: [
      { name: 'template', type: 'string', required: true },
      { name: 'subject', type: 'string', required: false, defaultValue: '' },
      { name: 'style', type: 'string', required: false, defaultValue: '' },
    ],
    outputs: [{ name: 'text', type: 'string' }],
  },
  {
    id: 'builtin.json_compose',
    name: 'Compose JSON Blueprint',
    description: 'Builds a structured JSON object (blueprint, actor config, or gameplay spec) from typed inputs.',
    executor: 'builtin',
    trusted: true,
    inputs: [
      { name: 'title', type: 'string', required: true },
      { name: 'prompt', type: 'string', required: false, defaultValue: '' },
      { name: 'extra', type: 'json', required: false, defaultValue: {} },
    ],
    outputs: [{ name: 'json', type: 'json' }],
  },
  {
    id: 'builtin.save_blueprint',
    name: 'Save Project Blueprint File',
    description: 'Writes a JSON payload into the active project (e.g. forge/*.json or cast/*.json).',
    executor: 'builtin',
    trusted: true,
    inputs: [
      { name: 'path', type: 'string', required: true },
      { name: 'data', type: 'json', required: true },
    ],
    outputs: [{ name: 'filePath', type: 'string' }],
  },
  {
    id: 'media.generate_image',
    name: 'AI Generate Image (MediaGateway)',
    description: 'Generates an image through OrbisLoom MediaGateway and stores it in local CAS.',
    executor: 'media',
    trusted: true,
    inputs: [
      { name: 'prompt', type: 'string', required: true },
      { name: 'aspectRatio', type: 'string', required: false, defaultValue: '1:1' },
      { name: 'model', type: 'string', required: false },
    ],
    outputs: [
      { name: 'image', type: 'image' },
      { name: 'jobId', type: 'string' },
    ],
  },
  {
    id: 'builtin.candidate_variants',
    name: 'Propose Multi-Candidate Variants',
    description:
      'Produces 3 labeled variant candidates (ideal before a manual-gate review node where the creator picks one winner).',
    executor: 'builtin',
    trusted: true,
    inputs: [
      { name: 'baseText', type: 'string', required: true },
      { name: 'variantA', type: 'string', required: false, defaultValue: 'Warm Toy-Clay' },
      { name: 'variantB', type: 'string', required: false, defaultValue: 'Flotsam Deep-Ink' },
      { name: 'variantC', type: 'string', required: false, defaultValue: 'Sunlit Harbor' },
    ],
    outputs: [
      { name: 'selected', type: 'string' },
      { name: 'candidates', type: 'json' },
    ],
  },
];

interface ActiveRunContext {
  pipeline: CustomEditorPipeline;
  orderedNodes: PipelineNodeDef[];
  record: PipelineRunRecord;
  nodeOutputs: Map<string, Record<string, unknown>>;
  nextIndex: number;
}

function inferType(val: unknown): PortValueType | 'blob-any' {
  if (typeof val === 'string') {
    if (/^blob:sha256:[a-f0-9]{64}$/i.test(val)) return 'blob-any';
    return 'string';
  }
  if (typeof val === 'number') return 'number';
  if (typeof val === 'boolean') return 'boolean';
  return 'json';
}

function arePortTypesCompatible(sourceType: PortValueType | 'blob-any', targetType: PortValueType): boolean {
  if (sourceType === 'blob-any') {
    return (
      targetType === 'image' ||
      targetType === 'video' ||
      targetType === 'audio' ||
      targetType === 'glb' ||
      targetType === 'string' ||
      targetType === 'json'
    );
  }
  if (sourceType === targetType) return true;
  if (targetType === 'json') return true;
  if (targetType === 'string' && (sourceType === 'image' || sourceType === 'video' || sourceType === 'audio' || sourceType === 'glb')) {
    return true;
  }
  return false;
}

/**
 * Typed IO Custom Editor Pipeline Engine:
 * - Registry of built-in capabilities + project `tools/*.capability.json` (with explicit local Trust Gate for CLI tools).
 * - Loads/saves custom editors from `editors/*.editor.json`.
 * - Enforces DAG topological ordering, cycle detection, and PortValueType validation.
 * - SHA-256 node-level cache in `.orbis/pipeline-cache/` for instant re-runs.
 * - Supports `mode: 'manual-gate'` human review pause & resume.
 */
export class PipelineRunner {
  private readonly storage: NodeFsStorage;
  private readonly media: MediaGatewayService;
  private readonly assets: AssetService;
  private readonly runs = new Map<string, ActiveRunContext>();

  constructor(storage: NodeFsStorage, media: MediaGatewayService, assets: AssetService) {
    this.storage = storage;
    this.media = media;
    this.assets = assets;
  }

  private async readTrustedToolIds(): Promise<Set<string>> {
    const raw = await this.storage.readText('.orbis/trusted-tools.json');
    if (!raw) return new Set();
    try {
      const arr = JSON.parse(raw) as unknown;
      return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  async setToolTrusted(capabilityId: string, trusted: boolean): Promise<string[]> {
    const set = await this.readTrustedToolIds();
    if (trusted) set.add(capabilityId);
    else set.delete(capabilityId);
    const list = Array.from(set).sort();
    await this.storage.writeText('.orbis/trusted-tools.json', JSON.stringify(list, null, 2));
    return list;
  }

  async listCapabilities(): Promise<EditorCapability[]> {
    const trustedIds = await this.readTrustedToolIds();
    const out: EditorCapability[] = [...BUILTIN_CAPABILITIES];
    const files = await this.storage.listFiles('tools/');
    for (const f of files) {
      if (!f.path.endsWith('.capability.json')) continue;
      const raw = await this.storage.readText(f.path);
      if (!raw) continue;
      try {
        const cap = JSON.parse(raw) as EditorCapability;
        if (!cap.id || !cap.executor) continue;
        out.push({
          ...cap,
          trusted: cap.executor === 'cli' ? trustedIds.has(cap.id) : true,
        });
      } catch {
        // skip malformed capability file
      }
    }
    return out;
  }

  async listEditors(): Promise<CustomEditorPipeline[]> {
    const files = await this.storage.listFiles('editors/');
    const out: CustomEditorPipeline[] = [];
    for (const f of files) {
      if (!f.path.endsWith('.editor.json')) continue;
      const raw = await this.storage.readText(f.path);
      if (!raw) continue;
      try {
        const ed = JSON.parse(raw) as CustomEditorPipeline;
        if (ed.id && Array.isArray(ed.nodes)) out.push(ed);
      } catch {
        // ignore malformed editor json
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveCapability(capability: EditorCapability): Promise<EditorCapability> {
    const cleanId = capability.id.trim().replace(/[^a-zA-Z0-9._-]+/g, '_');
    if (!cleanId) throw new Error('Capability id is required');
    const saved: EditorCapability = {
      ...capability,
      id: cleanId,
      trusted: capability.executor === 'cli' ? false : true,
    };
    await this.storage.writeText(`tools/${cleanId}.capability.json`, JSON.stringify(saved, null, 2));
    return saved;
  }

  async deleteEditor(editorId: string): Promise<{ deletedId: string }> {
    const safeId = editorId.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const ok = await this.storage.deleteFile(`editors/${safeId}.editor.json`);
    if (!ok) throw new Error(`Custom editor not found: ${editorId}`);
    return { deletedId: editorId };
  }

  async saveEditor(pipeline: CustomEditorPipeline): Promise<CustomEditorPipeline> {
    const caps = await this.listCapabilities();
    this.validateAndSortPipeline(pipeline, new Map(caps.map((c) => [c.id, c])));
    const saved: CustomEditorPipeline = {
      ...pipeline,
      updatedAt: new Date().toISOString(),
    };
    const safeId = saved.id.replace(/[^a-zA-Z0-9_-]+/g, '_');
    await this.storage.writeText(`editors/${safeId}.editor.json`, JSON.stringify(saved, null, 2));
    return saved;
  }

  listRuns(): PipelineRunRecord[] {
    return Array.from(this.runs.values())
      .map((r) => r.record)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  getRun(runId: string): PipelineRunRecord | null {
    return this.runs.get(runId)?.record ?? null;
  }

  /**
   * Validates DAG acyclicity, capability existence, and typed port compatibility,
   * then returns topologically ordered nodes.
   */
  validateAndSortPipeline(
    pipeline: CustomEditorPipeline,
    capMap: Map<string, EditorCapability>,
  ): PipelineNodeDef[] {
    const nodeMap = new Map<string, PipelineNodeDef>();
    for (const node of pipeline.nodes) {
      if (nodeMap.has(node.id)) throw new Error(`Duplicate pipeline node id: ${node.id}`);
      if (!capMap.has(node.capabilityId)) {
        throw new Error(`Node "${node.id}" references unknown capability "${node.capabilityId}"`);
      }
      nodeMap.set(node.id, node);
    }

    const exposedMap = new Map(pipeline.exposedInputs.map((i) => [i.key, i]));
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const node of pipeline.nodes) {
      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }

    for (const node of pipeline.nodes) {
      const cap = capMap.get(node.capabilityId)!;
      const inputPortMap = new Map(cap.inputs.map((p) => [p.name, p]));

      for (const [portName, binding] of Object.entries(node.inputs ?? {})) {
        const targetPort = inputPortMap.get(portName);
        if (typeof binding === 'string' && binding.startsWith('$')) {
          const parts = binding.slice(1).split('.');
          if (parts.length !== 2) {
            throw new Error(`Invalid binding "${binding}" on node "${node.id}.${portName}"`);
          }
          const [refSource, refPort] = parts;
          if (refSource === 'input') {
            const exp = exposedMap.get(refPort);
            if (!exp) {
              throw new Error(`Node "${node.id}" binds unknown exposed input "$input.${refPort}"`);
            }
            if (targetPort && !arePortTypesCompatible(exp.type, targetPort.type)) {
              throw new Error(
                `Port type mismatch on "${node.id}.${portName}": exposed input "${refPort}" is ${exp.type}, expected ${targetPort.type}`,
              );
            }
          } else {
            const upstream = nodeMap.get(refSource);
            if (!upstream) {
              throw new Error(`Node "${node.id}" references missing upstream node "${refSource}"`);
            }
            const upCap = capMap.get(upstream.capabilityId)!;
            const upPort = upCap.outputs.find((o) => o.name === refPort);
            if (!upPort) {
              throw new Error(`Upstream node "${refSource}" has no output port "${refPort}"`);
            }
            if (targetPort && !arePortTypesCompatible(upPort.type, targetPort.type)) {
              throw new Error(
                `Port type mismatch: "${refSource}.${refPort}" (${upPort.type}) -> "${node.id}.${portName}" (${targetPort.type})`,
              );
            }
            adj.get(refSource)!.push(node.id);
            inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1);
          }
        } else if (targetPort && binding !== undefined) {
          const litType = inferType(binding);
          if (!arePortTypesCompatible(litType, targetPort.type)) {
            throw new Error(
              `Literal type mismatch on "${node.id}.${portName}": got ${litType}, expected ${targetPort.type}`,
            );
          }
        }
      }
    }

    // Kahn's topological sort
    const queue: string[] = [];
    for (const [id, deg] of inDegree) {
      if (deg === 0) queue.push(id);
    }
    const ordered: PipelineNodeDef[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      ordered.push(nodeMap.get(cur)!);
      for (const next of adj.get(cur) ?? []) {
        const nextDeg = (inDegree.get(next) ?? 1) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg === 0) queue.push(next);
      }
    }

    if (ordered.length !== pipeline.nodes.length) {
      throw new Error(`Pipeline "${pipeline.id}" contains a dependency cycle`);
    }
    return ordered;
  }

  async runEditor(
    editorId: string,
    rawInputs: Record<string, unknown> = {},
    opts: { skipCache?: boolean; targetEntityId?: string } = {},
  ): Promise<PipelineRunRecord> {
    const [editors, caps] = await Promise.all([this.listEditors(), this.listCapabilities()]);
    const pipeline = editors.find((e) => e.id === editorId);
    if (!pipeline) throw new Error(`Custom editor not found: ${editorId}`);

    const capMap = new Map(caps.map((c) => [c.id, c]));
    const orderedNodes = this.validateAndSortPipeline(pipeline, capMap);

    // Fill defaults for exposedInputs
    const resolvedInputs: Record<string, unknown> = {};
    for (const inp of pipeline.exposedInputs) {
      if (rawInputs[inp.key] !== undefined) {
        resolvedInputs[inp.key] = rawInputs[inp.key];
      } else if (inp.defaultValue !== undefined) {
        resolvedInputs[inp.key] = inp.defaultValue;
      } else if (inp.required) {
        throw new Error(`Missing required input "${inp.key}" for editor "${pipeline.name}"`);
      }
    }

    const now = new Date().toISOString();
    const runId = `run_${crypto.randomBytes(5).toString('hex')}`;
    const record: PipelineRunRecord = {
      runId,
      editorId: pipeline.id,
      editorName: pipeline.name,
      status: 'running',
      inputs: resolvedInputs,
      targetEntityId: opts.targetEntityId,
      nodes: orderedNodes.map((n) => ({
        nodeId: n.id,
        label: n.label,
        capabilityId: n.capabilityId,
        status: 'pending',
      })),
      finalOutputs: {},
      startedAt: now,
      updatedAt: now,
    };

    const ctx: ActiveRunContext = {
      pipeline,
      orderedNodes,
      record,
      nodeOutputs: new Map(),
      nextIndex: 0,
    };
    this.runs.set(runId, ctx);

    await this.continueRun(ctx, capMap, Boolean(opts.skipCache));
    return ctx.record;
  }

  async resumeRun(
    runId: string,
    decision: {
      approved: boolean;
      selectedCandidateIndex?: number;
      overrideOutputs?: Record<string, unknown>;
      reason?: string;
    },
  ): Promise<PipelineRunRecord> {
    const ctx = this.runs.get(runId);
    if (!ctx) throw new Error(`Pipeline run not found: ${runId}`);
    if (ctx.record.status !== 'waiting_review') {
      throw new Error(`Pipeline run "${runId}" is not waiting for review (status: ${ctx.record.status})`);
    }

    const pausedId = ctx.record.pausedNodeId;
    const pausedState = ctx.record.nodes.find((n) => n.nodeId === pausedId);
    if (!decision.approved) {
      if (pausedState) {
        pausedState.status = 'failed';
        pausedState.error = decision.reason || 'Rejected by reviewer';
      }
      ctx.record.status = 'rejected';
      ctx.record.error = decision.reason || 'Rejected at manual gate';
      ctx.record.pausedNodeId = undefined;
      ctx.record.updatedAt = new Date().toISOString();
      return ctx.record;
    }

    if (pausedId) {
      const currentOut = { ...(ctx.nodeOutputs.get(pausedId) ?? {}) };
      if (
        typeof decision.selectedCandidateIndex === 'number' &&
        Array.isArray(currentOut.candidates) &&
        decision.selectedCandidateIndex >= 0 &&
        decision.selectedCandidateIndex < currentOut.candidates.length
      ) {
        const picked = currentOut.candidates[decision.selectedCandidateIndex] as
          | { value?: unknown }
          | unknown;
        const pickedVal =
          picked && typeof picked === 'object' && 'value' in (picked as Record<string, unknown>)
            ? (picked as { value: unknown }).value
            : picked;
        currentOut.selected = pickedVal;
        currentOut.selectedIndex = decision.selectedCandidateIndex;
        if (typeof pickedVal === 'string' && /^blob:sha256:/i.test(pickedVal)) {
          currentOut.image = pickedVal;
        }
      }
      const merged = decision.overrideOutputs
        ? { ...currentOut, ...decision.overrideOutputs }
        : currentOut;
      ctx.nodeOutputs.set(pausedId, merged);
      if (pausedState) pausedState.outputs = merged;
    }
    if (pausedState) pausedState.status = 'completed';
    ctx.record.pausedNodeId = undefined;
    ctx.record.status = 'running';
    ctx.record.updatedAt = new Date().toISOString();

    const caps = await this.listCapabilities();
    await this.continueRun(ctx, new Map(caps.map((c) => [c.id, c])), false);
    return ctx.record;
  }

  private async continueRun(
    ctx: ActiveRunContext,
    capMap: Map<string, EditorCapability>,
    skipCache: boolean,
  ): Promise<void> {
    while (ctx.nextIndex < ctx.orderedNodes.length) {
      const node = ctx.orderedNodes[ctx.nextIndex];
      const state = ctx.record.nodes[ctx.nextIndex];
      const cap = capMap.get(node.capabilityId);
      if (!cap) {
        state.status = 'failed';
        state.error = `Capability not found: ${node.capabilityId}`;
        ctx.record.status = 'failed';
        ctx.record.error = state.error;
        ctx.record.updatedAt = new Date().toISOString();
        return;
      }

      // Local Trust Gate for external CLI capabilities
      if (cap.executor === 'cli' && !cap.trusted) {
        state.status = 'failed';
        state.error = `Trust Gate blocked untrusted CLI tool "${cap.id}". Approve it in Studio settings first.`;
        ctx.record.status = 'failed';
        ctx.record.error = state.error;
        ctx.record.updatedAt = new Date().toISOString();
        return;
      }

      const resolvedNodeInputs: Record<string, unknown> = {};
      for (const port of cap.inputs) {
        if (port.defaultValue !== undefined) resolvedNodeInputs[port.name] = port.defaultValue;
      }
      for (const [portName, binding] of Object.entries(node.inputs ?? {})) {
        if (typeof binding === 'string' && binding.startsWith('$')) {
          const [refSource, refPort] = binding.slice(1).split('.');
          if (refSource === 'input') {
            resolvedNodeInputs[portName] = ctx.record.inputs[refPort];
          } else {
            resolvedNodeInputs[portName] = ctx.nodeOutputs.get(refSource)?.[refPort];
          }
        } else {
          resolvedNodeInputs[portName] = binding;
        }
      }

      const cacheKey = crypto
        .createHash('sha256')
        .update(JSON.stringify({ capabilityId: cap.id, inputs: resolvedNodeInputs }))
        .digest('hex')
        .slice(0, 24);
      state.cacheKey = cacheKey;
      state.status = 'running';

      const started = Date.now();
      try {
        let outputs: Record<string, unknown> | null = null;
        let fromCache = false;
        const canCache = !skipCache && cap.id !== 'builtin.save_blueprint';
        if (canCache) {
          outputs = await this.readNodeCache(cacheKey);
          if (outputs) fromCache = true;
        }
        if (!outputs) {
          outputs = await this.executeCapability(cap, resolvedNodeInputs);
          if (canCache) {
            await this.writeNodeCache(cacheKey, outputs);
          }
        }

        ctx.nodeOutputs.set(node.id, outputs);
        state.outputs = outputs;
        state.durationMs = Date.now() - started;
        ctx.nextIndex += 1;

        if (node.mode === 'manual-gate') {
          state.status = 'waiting_review';
          ctx.record.status = 'waiting_review';
          ctx.record.pausedNodeId = node.id;
          ctx.record.updatedAt = new Date().toISOString();
          return;
        }

        state.status = fromCache ? 'cached' : 'completed';
      } catch (err: unknown) {
        state.durationMs = Date.now() - started;
        state.status = 'failed';
        state.error = err instanceof Error ? err.message : String(err);
        ctx.record.status = 'failed';
        ctx.record.error = state.error;
        ctx.record.updatedAt = new Date().toISOString();
        return;
      }
    }

    // Bind finalOutputs
    const finalOutputs: Record<string, unknown> = {};
    for (const [outKey, binding] of Object.entries(ctx.pipeline.outputBindings ?? {})) {
      if (binding.startsWith('$')) {
        const [refSource, refPort] = binding.slice(1).split('.');
        finalOutputs[outKey] =
          refSource === 'input'
            ? ctx.record.inputs[refPort]
            : ctx.nodeOutputs.get(refSource)?.[refPort];
      } else {
        finalOutputs[outKey] = binding;
      }
    }
    ctx.record.finalOutputs = finalOutputs;
    ctx.record.publishedActions = await this.applyPublishOutputs(ctx, finalOutputs);
    ctx.record.status = 'completed';
    ctx.record.updatedAt = new Date().toISOString();
  }

  private async applyPublishOutputs(
    ctx: ActiveRunContext,
    finalOutputs: Record<string, unknown>,
  ): Promise<PipelinePublishedAction[]> {
    const rules = ctx.pipeline.publishOutputs ?? [];
    if (rules.length === 0) return [];

    const actions: PipelinePublishedAction[] = [];
    const targetEntityId = ctx.record.targetEntityId;
    const active = await this.storage.getActiveProject();
    const scenePath = active?.doc.entryScene || 'world/scene.json';
    let scene: SceneDoc | null = null;
    let sceneDirty = false;

    const loadScene = async (): Promise<SceneDoc | null> => {
      if (scene) return scene;
      const raw = await this.storage.readText(scenePath);
      if (!raw) return null;
      try {
        scene = JSON.parse(raw) as SceneDoc;
        return scene;
      } catch {
        return null;
      }
    };

    for (const rule of rules) {
      const val = finalOutputs[rule.outputKey];
      if (val === undefined || val === null || val === '') continue;

      if (
        (rule.target === 'entity.textureBlob' ||
          rule.target === 'entity.modelBlobRef' ||
          rule.target === 'entity.component') &&
        targetEntityId
      ) {
        const doc = await loadScene();
        const ent = doc?.entities.find((e) => e.id === targetEntityId);
        if (!ent || ent.locked) continue;

        if (rule.target === 'entity.textureBlob' && typeof val === 'string') {
          ent.textureBlob = val as `blob:sha256:${string}`;
          sceneDirty = true;
          actions.push({
            target: rule.target,
            outputKey: rule.outputKey,
            entityId: ent.id,
            value: val,
          });
        } else if (rule.target === 'entity.modelBlobRef' && typeof val === 'string') {
          ent.kind = 'glb';
          ent.modelBlobRef = val as `blob:sha256:${string}`;
          sceneDirty = true;
          actions.push({
            target: rule.target,
            outputKey: rule.outputKey,
            entityId: ent.id,
            value: val,
          });
        } else if (rule.target === 'entity.component' && rule.componentKey) {
          if (!ent.components) ent.components = {};
          const payload =
            typeof val === 'object' && !Array.isArray(val)
              ? (val as Record<string, unknown>)
              : { value: val };
          ent.components[rule.componentKey] = {
            ...(ent.components[rule.componentKey] ?? {}),
            ...payload,
          };
          sceneDirty = true;
          actions.push({
            target: rule.target,
            outputKey: rule.outputKey,
            entityId: ent.id,
            componentKey: rule.componentKey,
            value: ent.components[rule.componentKey],
          });
        }
      } else if (rule.target === 'asset.newVersion') {
        const serialized = typeof val === 'string' ? val : JSON.stringify(val, null, 2);
        const created = await this.assets.importAsset({
          name: rule.assetName || `${ctx.pipeline.name} Output`,
          kind: 'forge-blueprint',
          mimeType: 'application/json',
          ext: 'json',
          groupId: rule.assetGroupId || `workshop_${ctx.pipeline.id}`,
          dataBytes: new Uint8Array(Buffer.from(serialized, 'utf8')),
          source: 'workflow',
          tags: ['workshop', ctx.pipeline.id],
        });
        actions.push({
          target: rule.target,
          outputKey: rule.outputKey,
          assetId: created.id,
          value: created.blobRef,
        });
      }
    }

    if (sceneDirty && scene) {
      await this.storage.writeText(scenePath, JSON.stringify(scene, null, 2));
    }
    return actions;
  }

  private async executeCapability(
    cap: EditorCapability,
    inputs: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (cap.id === 'builtin.text_format') {
      const tpl = String(inputs.template ?? '');
      const text = tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) =>
        inputs[k] !== undefined && inputs[k] !== null ? String(inputs[k]) : '',
      );
      return { text };
    }

    if (cap.id === 'builtin.json_compose') {
      const extra =
        inputs.extra && typeof inputs.extra === 'object' && !Array.isArray(inputs.extra)
          ? (inputs.extra as Record<string, unknown>)
          : {};
      return {
        json: {
          title: String(inputs.title ?? 'Untitled'),
          prompt: String(inputs.prompt ?? ''),
          ...extra,
        },
      };
    }

    if (cap.id === 'builtin.save_blueprint') {
      const relPath = String(inputs.path ?? 'forge/generated.blueprint.json');
      const data = inputs.data ?? {};
      const content = JSON.stringify(data, null, 2);
      await this.storage.writeText(relPath, content);
      await this.assets.importAsset({
        name: path.basename(relPath),
        kind: relPath.startsWith('cast/') ? 'cast-actor' : 'forge-blueprint',
        mimeType: 'application/json',
        ext: 'json',
        dataBytes: new Uint8Array(Buffer.from(content, 'utf8')),
        source: 'workflow',
        tags: ['pipeline'],
      });
      return { filePath: relPath };
    }

    if (cap.id === 'builtin.candidate_variants') {
      const base = String(inputs.baseText ?? '');
      const variants = [
        { label: String(inputs.variantA ?? 'Variant A'), value: `${base} — ${String(inputs.variantA ?? 'Variant A')}` },
        { label: String(inputs.variantB ?? 'Variant B'), value: `${base} — ${String(inputs.variantB ?? 'Variant B')}` },
        { label: String(inputs.variantC ?? 'Variant C'), value: `${base} — ${String(inputs.variantC ?? 'Variant C')}` },
      ];
      return {
        selected: variants[0].value,
        candidates: variants,
      };
    }

    if (cap.id === 'media.generate_image') {
      const job = await this.media.generateImage({
        prompt: String(inputs.prompt ?? ''),
        aspectRatio: typeof inputs.aspectRatio === 'string' ? inputs.aspectRatio : '1:1',
        model: typeof inputs.model === 'string' && inputs.model ? inputs.model : undefined,
      });
      const blobRef = job.savedAssets[0]?.blobRef ?? '';
      return { image: blobRef, jobId: job.jobId };
    }

    if (cap.executor === 'cli' && cap.command) {
      const root = this.storage.getActiveRootPath() ?? process.cwd();
      const args = (cap.args ?? []).map((arg) =>
        arg.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) =>
          inputs[k] !== undefined ? String(inputs[k]) : '',
        ),
      );
      const { stdout } = await execFileAsync(cap.command, args, {
        cwd: root,
        timeout: 60_000,
        windowsHide: true,
      });
      const trimmed = stdout.trim();
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        return parsed;
      } catch {
        return { stdout: trimmed };
      }
    }

    throw new Error(`Unsupported capability executor: ${cap.id}`);
  }

  private async readNodeCache(cacheKey: string): Promise<Record<string, unknown> | null> {
    const root = this.storage.getActiveRootPath();
    if (!root) return null;
    try {
      const raw = await fsp.readFile(path.join(root, '.orbis', 'pipeline-cache', `${cacheKey}.json`), 'utf8');
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  private async writeNodeCache(cacheKey: string, outputs: Record<string, unknown>): Promise<void> {
    const root = this.storage.getActiveRootPath();
    if (!root) return;
    const dir = path.join(root, '.orbis', 'pipeline-cache');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, `${cacheKey}.json`), JSON.stringify(outputs, null, 2), 'utf8');
  }
}
