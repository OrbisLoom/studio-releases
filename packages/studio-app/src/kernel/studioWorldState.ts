import { S, createGame, type Game } from '@orbisloom/vertecs';
import {
  normalizeSceneEnvironment,
  normalizeWorldGenConfig,
  type BlobRef,
  type LivePulseEvent,
  type PrimitiveKind,
  type RuntimeIntrospectionReport,
  type SceneDoc,
  type SceneEntityDef,
  type SceneEnvironmentDef,
  type StudioSurfaceStyle,
  type WorldGenConfig,
} from '@orbisloom/studio-protocol';

interface UndoSnapshot {
  scene: SceneDoc;
}

export interface StudioWorldStateCallbacks {
  onSceneChanged: (opts: { persist: boolean; styleChanged?: boolean }) => void;
  onSelectionChanged?: (entityId: string | null) => void;
  onFocusEntity?: (entityId: string) => void;
  onLockedPathsChanged?: (lockedPaths: string[]) => void;
  onLivePulse?: (ev: LivePulseEvent) => void;
}

export function cloneSceneDoc(scene: SceneDoc): SceneDoc {
  return JSON.parse(JSON.stringify(scene)) as SceneDoc;
}

/**
 * Pure, headless `@orbisloom/vertecs` World State & CommandBus engine.
 * Decoupled from WebGL/Three.js so all manual authoring primitives, AI MCP commands,
 * Edit↔Play sandbox isolation, component-level `lockedPaths`, parent-child hierarchy,
 * GLB spawning, material/environment editing, and Undo/Redo can be E2E tested headlessly.
 */
export class StudioWorldState {
  readonly game: Game;

  private sceneDoc: SceneDoc;
  private editSceneSnapshot: SceneDoc | null = null;
  private inPlayMode = false;
  private playing = false;
  private playSessionId = 0;
  private simTime = 0;

  private lockedPaths = new Set<string>();
  private selectedEntityId: string | null = null;
  private undoStack: UndoSnapshot[] = [];
  private redoStack: UndoSnapshot[] = [];
  private readonly eventCounts = new Map<string, number>();
  private readonly callbacks: StudioWorldStateCallbacks;

  constructor(callbacks: StudioWorldStateCallbacks) {
    this.callbacks = callbacks;
    this.game = createGame({ fixedDt: 1 / 60 });
    this.sceneDoc = {
      version: 1,
      name: 'OrbisLoom Starter',
      style: 'obsidian',
      ambientColor: '#1e293b',
      fogColor: '#070b14',
      camera: { position: [6.4, 4.6, 7.2], target: [0, 1.0, 0], fov: 46 },
      entities: [],
    };
    this.registerCommands();
  }

  loadScene(scene: SceneDoc, lockedPaths: string[] = []): void {
    this.inPlayMode = false;
    this.playing = false;
    this.editSceneSnapshot = null;
    this.simTime = 0;
    this.sceneDoc = cloneSceneDoc(scene);
    this.lockedPaths = new Set(lockedPaths);
    this.undoStack = [];
    this.redoStack = [];

    if (this.selectedEntityId && !this.sceneDoc.entities.some((e) => e.id === this.selectedEntityId)) {
      this.selectedEntityId = this.sceneDoc.entities[0]?.id ?? null;
    } else if (!this.selectedEntityId) {
      this.selectedEntityId = this.sceneDoc.entities[1]?.id ?? this.sceneDoc.entities[0]?.id ?? null;
    }
    this.callbacks.onSceneChanged({ persist: false, styleChanged: true });
    this.callbacks.onSelectionChanged?.(this.selectedEntityId);
  }

  getScene(): SceneDoc {
    return this.sceneDoc;
  }

  getLockedPaths(): string[] {
    return Array.from(this.lockedPaths);
  }

  getSelectedEntity(): SceneEntityDef | null {
    return this.sceneDoc.entities.find((e) => e.id === this.selectedEntityId) ?? null;
  }

  getSelectedEntityId(): string | null {
    return this.selectedEntityId;
  }

  selectEntity(id: string | null): void {
    this.selectedEntityId = id;
    this.callbacks.onSelectionChanged?.(id);
  }

  isInPlayMode(): boolean {
    return this.inPlayMode;
  }

  getPlaySessionId(): number {
    return this.playSessionId;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getSimTime(): number {
    return this.simTime;
  }

  stepSimulation(dtSec: number): void {
    this.game.step(dtSec);
    this.simTime += dtSec;
  }

  emitGameplayEvent(channel: string, payload?: unknown): LivePulseEvent {
    const clean = channel.trim();
    const ev: LivePulseEvent = {
      channel: clean,
      payload,
      timestamp: Date.now(),
    };
    if (clean) {
      this.eventCounts.set(clean, (this.eventCounts.get(clean) ?? 0) + 1);
      this.callbacks.onLivePulse?.(ev);
    }
    return ev;
  }

  setSystemEnabled(nameOrOwner: string, enabled: boolean, isOwner = false): boolean {
    if (isOwner) {
      return this.game.world.setSystemsEnabledByOwner(nameOrOwner, enabled) > 0;
    }
    const direct = this.game.world.setSystemEnabled(nameOrOwner, enabled);
    if (direct) return true;
    return this.game.world.setSystemsEnabledByOwner(nameOrOwner, enabled) > 0;
  }

  /**
   * Real-time `@orbisloom/vertecs` World introspection (plugins, scheduled systems, commands, live event pulses).
   */
  introspectRuntime(): RuntimeIntrospectionReport {
    const rawSystems = this.game.world.inspectSystems();
    const systems = rawSystems.map((s) => ({
      name: s.name ?? 'anonymous',
      phase: String(s.phase ?? 'update'),
      enabled: s.enabled !== false && (s.name ? this.game.world.isSystemEnabled(s.name) : true),
    }));
    const pluginMap = new Map<string, { id: string; enabled: boolean }>();
    for (const s of rawSystems) {
      if (s.owner) {
        const prev = pluginMap.get(s.owner);
        const en = s.name ? this.game.world.isSystemEnabled(s.name) : true;
        pluginMap.set(s.owner, { id: s.owner, enabled: prev ? prev.enabled || en : en });
      }
    }
    const eventCounts: Record<string, number> = {};
    this.eventCounts.forEach((count, ch) => {
      eventCounts[ch] = count;
    });
    return {
      plugins: Array.from(pluginMap.values()),
      systems,
      commands: this.game.commands.describe().map((c) => c.op),
      eventCounts,
    };
  }

  /**
   * Checks entity-level AND component-level lock paths (`entities.<id>` or `entities.<id>.<component>`).
   */
  isPathLocked(entity: SceneEntityDef, componentKey?: string): boolean {
    if (Boolean(entity.locked) || this.lockedPaths.has(`entities.${entity.id}`)) return true;
    if (componentKey && this.lockedPaths.has(`entities.${entity.id}.${componentKey}`)) return true;
    return false;
  }

  private computeHeadlessWorldPosition(entityId: string): [number, number, number] {
    const byId = new Map(this.sceneDoc.entities.map((e) => [e.id, e]));
    let x = 0;
    let y = 0;
    let z = 0;
    const seen = new Set<string>();
    let cur: string | undefined = entityId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const ent = byId.get(cur);
      if (!ent) break;
      x += ent.position[0];
      y += ent.position[1];
      z += ent.position[2];
      cur = ent.parentId;
    }
    return [x, y, z];
  }

  private wouldCreateParentCycle(entityId: string, candidateParentId: string): boolean {
    if (entityId === candidateParentId) return true;
    const byId = new Map(this.sceneDoc.entities.map((e) => [e.id, e]));
    let cur: string | undefined = candidateParentId;
    const visited = new Set<string>([entityId]);
    while (cur) {
      if (visited.has(cur)) return true;
      visited.add(cur);
      cur = byId.get(cur)?.parentId;
    }
    return false;
  }

  listCommandSchemas(): Array<{ op: string; summary?: string; argsSchema?: unknown }> {
    return this.game.commands.describe().map((info) => ({
      op: info.op,
      summary: info.summary,
      argsSchema: info.args,
    }));
  }

  execCommand(op: string, args: Record<string, unknown> = {}, source = 'studio:ui', txId?: string) {
    return this.game.commands.dispatch({ source, op, args, ...(txId ? { txId } : {}) });
  }

  undoForActor(source: string): { ok: boolean; count: number } {
    if (this.inPlayMode) return { ok: false, count: 0 };
    if (this.game.commands.canUndoBySource(source)) {
      const results = this.game.commands.undoLastBySource(source);
      return { ok: results.some((r) => r.ok), count: results.length };
    }
    return { ok: false, count: 0 };
  }

  undoTransaction(txId: string): { ok: boolean; count: number } {
    if (this.inPlayMode) return { ok: false, count: 0 };
    const results = this.game.commands.undoTransaction(txId);
    return { ok: results.some((r) => r.ok), count: results.length };
  }

  enterPlayMode(): { ok: boolean; alreadyPlaying?: boolean } {
    if (this.inPlayMode) {
      this.playing = true;
      this.callbacks.onSceneChanged({ persist: false });
      return { ok: true, alreadyPlaying: true };
    }
    this.editSceneSnapshot = cloneSceneDoc(this.sceneDoc);
    this.inPlayMode = true;
    this.playing = true;
    this.playSessionId += 1;
    this.simTime = 0;
    this.game.world.events.emit('studio:play_entered', { sessionId: this.playSessionId });
    this.callbacks.onSceneChanged({ persist: false });
    return { ok: true };
  }

  exitPlayMode(opts: { keepParams?: boolean } = {}): { ok: boolean; restored: boolean } {
    if (!this.inPlayMode) {
      this.playing = false;
      this.callbacks.onSceneChanged({ persist: false });
      return { ok: true, restored: false };
    }
    const liveCopy = this.sceneDoc;
    const prevStyle = this.sceneDoc.style;
    if (this.editSceneSnapshot) {
      const restored = cloneSceneDoc(this.editSceneSnapshot);
      if (opts.keepParams) {
        const liveById = new Map(liveCopy.entities.map((e) => [e.id, e]));
        for (const ent of restored.entities) {
          const liveEnt = liveById.get(ent.id);
          if (liveEnt?.components) {
            ent.components = JSON.parse(JSON.stringify(liveEnt.components));
          }
        }
      }
      this.sceneDoc = restored;
    }
    this.editSceneSnapshot = null;
    this.inPlayMode = false;
    this.playing = false;
    this.simTime = 0;
    this.game.world.events.emit('studio:play_exited', { sessionId: this.playSessionId });
    this.callbacks.onSceneChanged({
      persist: Boolean(opts.keepParams),
      styleChanged: prevStyle !== this.sceneDoc.style,
    });
    return { ok: true, restored: true };
  }

  private pushUndo(): void {
    if (this.inPlayMode) return;
    this.undoStack.push({ scene: cloneSceneDoc(this.sceneDoc) });
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  private notifyMutation(styleChanged = false): void {
    this.callbacks.onSceneChanged({ persist: !this.inPlayMode, styleChanged });
  }

  private registerCommands(): void {
    const bus = this.game.commands;

    bus.define({
      op: 'world.spawnEntity',
      summary: 'Spawn a new 3D primitive entity in the active scene (supports parentId & prototypeId)',
      args: S.obj({
        id: S.opt(S.str()),
        name: S.str(),
        primitive: S.opt(S.enum(['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane'] as const)),
        parentId: S.opt(S.str()),
        prototypeId: S.opt(S.str()),
        position: S.opt(S.arr(S.num())),
        rotation: S.opt(S.arr(S.num())),
        scale: S.opt(S.arr(S.num())),
        color: S.opt(S.str()),
        scriptTag: S.opt(S.str()),
      }),
      handler: (raw, ctx) => {
        const args = raw as {
          id?: string;
          name: string;
          primitive?: PrimitiveKind;
          parentId?: string;
          prototypeId?: string;
          position?: number[];
          rotation?: number[];
          scale?: number[];
          color?: string;
          scriptTag?: string;
        };
        if (args.parentId && !this.sceneDoc.entities.some((e) => e.id === args.parentId)) {
          return { ok: false, code: 'not_found', msg: `Parent entity not found: ${args.parentId}` };
        }
        this.pushUndo();
        const id = args.id?.trim() || `ent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const existingIdx = this.sceneDoc.entities.findIndex((e) => e.id === id);
        const entity: SceneEntityDef = {
          id,
          name: args.name || 'Entity',
          kind: 'primitive',
          primitive: args.primitive ?? 'box',
          ...(args.parentId ? { parentId: args.parentId } : {}),
          ...(args.prototypeId ? { prototypeId: args.prototypeId } : {}),
          position: [args.position?.[0] ?? 0, args.position?.[1] ?? 1.0, args.position?.[2] ?? 0],
          rotation: [args.rotation?.[0] ?? 0, args.rotation?.[1] ?? 0, args.rotation?.[2] ?? 0],
          scale: [args.scale?.[0] ?? 1, args.scale?.[1] ?? 1, args.scale?.[2] ?? 1],
          color: args.color || '#38bdf8',
          metalness: 0.2,
          roughness: 0.45,
          scriptTag: args.scriptTag,
          visible: true,
        };
        if (existingIdx >= 0) {
          this.sceneDoc.entities[existingIdx] = { ...this.sceneDoc.entities[existingIdx], ...entity };
        } else {
          this.sceneDoc.entities.push(entity);
        }
        this.selectedEntityId = entity.id;
        this.notifyMutation();
        this.callbacks.onSelectionChanged?.(entity.id);
        return {
          ok: true,
          data: { entity },
          inverse: { source: ctx.cmd.source, op: 'world.deleteEntity', args: { id: entity.id } },
        };
      },
    });

    bus.define({
      op: 'world.spawnGlb',
      summary: 'Spawn a real 3D .glb model entity from a local CAS blobRef/assetId',
      args: S.obj({
        id: S.opt(S.str()),
        name: S.str(),
        blobRef: S.str(),
        assetId: S.opt(S.str()),
        parentId: S.opt(S.str()),
        prototypeId: S.opt(S.str()),
        position: S.opt(S.arr(S.num())),
        rotation: S.opt(S.arr(S.num())),
        scale: S.opt(S.arr(S.num())),
      }),
      handler: (raw, ctx) => {
        const args = raw as {
          id?: string;
          name: string;
          blobRef: BlobRef;
          assetId?: string;
          parentId?: string;
          prototypeId?: string;
          position?: number[];
          rotation?: number[];
          scale?: number[];
        };
        if (!/^blob:sha256:[a-f0-9]{64}$/i.test(args.blobRef)) {
          return { ok: false, code: 'bad_args', msg: `Invalid CAS blobRef: ${args.blobRef}` };
        }
        if (args.parentId && !this.sceneDoc.entities.some((e) => e.id === args.parentId)) {
          return { ok: false, code: 'not_found', msg: `Parent entity not found: ${args.parentId}` };
        }
        this.pushUndo();
        const id = args.id?.trim() || `glb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const existingIdx = this.sceneDoc.entities.findIndex((e) => e.id === id);
        const entity: SceneEntityDef = {
          id,
          name: args.name || '3D Model',
          kind: 'glb',
          modelBlobRef: args.blobRef,
          ...(args.assetId ? { assetId: args.assetId } : {}),
          ...(args.parentId ? { parentId: args.parentId } : {}),
          ...(args.prototypeId ? { prototypeId: args.prototypeId } : {}),
          position: [args.position?.[0] ?? 0, args.position?.[1] ?? 0, args.position?.[2] ?? 0],
          rotation: [args.rotation?.[0] ?? 0, args.rotation?.[1] ?? 0, args.rotation?.[2] ?? 0],
          scale: [args.scale?.[0] ?? 1, args.scale?.[1] ?? 1, args.scale?.[2] ?? 1],
          color: '#ffffff',
          metalness: 0.1,
          roughness: 0.6,
          visible: true,
        };
        if (existingIdx >= 0) {
          this.sceneDoc.entities[existingIdx] = { ...this.sceneDoc.entities[existingIdx], ...entity };
        } else {
          this.sceneDoc.entities.push(entity);
        }
        this.selectedEntityId = entity.id;
        this.notifyMutation();
        this.callbacks.onSelectionChanged?.(entity.id);
        return {
          ok: true,
          data: { entity },
          inverse: { source: ctx.cmd.source, op: 'world.deleteEntity', args: { id: entity.id } },
        };
      },
    });

    bus.define({
      op: 'world.spawnDataEntity',
      summary: 'Spawn a non-rendering ECS Data Entity (zero 3D mesh; holds pure gameplay/world state components)',
      args: S.obj({
        id: S.opt(S.str()),
        name: S.str(),
        scriptTag: S.opt(S.str()),
        components: S.opt(S.any()),
      }),
      handler: (raw, ctx) => {
        const args = raw as {
          id?: string;
          name: string;
          scriptTag?: string;
          components?: Record<string, Record<string, unknown>>;
        };
        this.pushUndo();
        const id = args.id?.trim() || `data_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const existingIdx = this.sceneDoc.entities.findIndex((e) => e.id === id);
        const entity: SceneEntityDef = {
          id,
          name: args.name || 'World Data',
          kind: 'data',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: '#8b5cf6',
          scriptTag: args.scriptTag,
          visible: false,
          components: args.components && typeof args.components === 'object' ? args.components : { State: {} },
        };
        if (existingIdx >= 0) {
          this.sceneDoc.entities[existingIdx] = { ...this.sceneDoc.entities[existingIdx], ...entity };
        } else {
          this.sceneDoc.entities.push(entity);
        }
        this.selectedEntityId = entity.id;
        this.notifyMutation();
        this.callbacks.onSelectionChanged?.(entity.id);
        return {
          ok: true,
          data: { entity },
          inverse: { source: ctx.cmd.source, op: 'world.deleteEntity', args: { id: entity.id } },
        };
      },
    });

    bus.define({
      op: 'world.setParent',
      summary: 'Reparent an entity under another entity or back to world root (rejects cycles, preserves world transform by default)',
      args: S.obj({
        id: S.str(),
        parentId: S.opt(S.str()),
        keepWorldTransform: S.opt(S.bool()),
        localPosition: S.opt(S.arr(S.num())),
        localRotation: S.opt(S.arr(S.num())),
        localScale: S.opt(S.arr(S.num())),
      }),
      handler: (raw) => {
        const {
          id,
          parentId,
          keepWorldTransform = true,
          localPosition,
          localRotation,
          localScale,
        } = raw as {
          id: string;
          parentId?: string;
          keepWorldTransform?: boolean;
          localPosition?: number[];
          localRotation?: number[];
          localScale?: number[];
        };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent)) {
          return { ok: false, code: 'forbidden', msg: `Entity "${id}" is locked.` };
        }
        const cleanParent = parentId?.trim() || undefined;
        if (cleanParent) {
          if (!this.sceneDoc.entities.some((e) => e.id === cleanParent)) {
            return { ok: false, code: 'not_found', msg: `Parent entity not found: ${cleanParent}` };
          }
          if (this.wouldCreateParentCycle(id, cleanParent)) {
            return { ok: false, code: 'invalid_state', msg: `Cannot parent "${id}" under "${cleanParent}": cycle detected.` };
          }
        }
        const prevWorldPos = keepWorldTransform ? this.computeHeadlessWorldPosition(id) : null;
        this.pushUndo();
        if (cleanParent) ent.parentId = cleanParent;
        else delete ent.parentId;

        if (keepWorldTransform) {
          if (localPosition && localPosition.length === 3) {
            ent.position = [localPosition[0], localPosition[1], localPosition[2]];
          } else if (prevWorldPos) {
            const newParentWorld = cleanParent ? this.computeHeadlessWorldPosition(cleanParent) : [0, 0, 0];
            ent.position = [
              Math.round((prevWorldPos[0] - newParentWorld[0]) * 1000) / 1000,
              Math.round((prevWorldPos[1] - newParentWorld[1]) * 1000) / 1000,
              Math.round((prevWorldPos[2] - newParentWorld[2]) * 1000) / 1000,
            ];
          }
          if (localRotation && localRotation.length === 3) {
            ent.rotation = [localRotation[0], localRotation[1], localRotation[2]];
          }
          if (localScale && localScale.length === 3) {
            ent.scale = [localScale[0], localScale[1], localScale[2]];
          }
        }

        this.notifyMutation();
        return { ok: true, data: { id, parentId: cleanParent ?? null, position: ent.position } };
      },
    });

    bus.define({
      op: 'world.updateEntity',
      summary: 'Update transform, color, visibility, model, or texture of an entity (respects entity & component locks)',
      args: S.obj({
        id: S.str(),
        name: S.opt(S.str()),
        position: S.opt(S.arr(S.num())),
        rotation: S.opt(S.arr(S.num())),
        scale: S.opt(S.arr(S.num())),
        color: S.opt(S.str()),
        emissive: S.opt(S.str()),
        metalness: S.opt(S.num()),
        roughness: S.opt(S.num()),
        textureBlob: S.opt(S.str()),
        normalBlob: S.opt(S.str()),
        normalScale: S.opt(S.num()),
        modelBlobRef: S.opt(S.str()),
        activeClip: S.opt(S.str()),
        assetId: S.opt(S.str()),
        scriptTag: S.opt(S.str()),
        visible: S.opt(S.bool()),
      }),
      handler: (raw, ctx) => {
        const args = raw as Partial<SceneEntityDef> & { id: string };
        const ent = this.sceneDoc.entities.find((e) => e.id === args.id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${args.id}` };
        if (this.isPathLocked(ent)) {
          return { ok: false, code: 'forbidden', msg: `Entity "${ent.id}" is locked and cannot be modified.` };
        }
        if ((args.position || args.rotation || args.scale) && this.isPathLocked(ent, 'Transform')) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${ent.id}.Transform" is locked.` };
        }
        if (
          (args.color !== undefined ||
            args.emissive !== undefined ||
            args.metalness !== undefined ||
            args.roughness !== undefined ||
            args.textureBlob !== undefined) &&
          this.isPathLocked(ent, 'Appearance')
        ) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${ent.id}.Appearance" is locked.` };
        }
        if (args.modelBlobRef !== undefined && this.isPathLocked(ent, 'Model')) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${ent.id}.Model" is locked.` };
        }
        const prevArgs: Record<string, unknown> = { id: ent.id };
        if (args.name !== undefined) prevArgs.name = ent.name;
        if (args.position && args.position.length === 3) prevArgs.position = [...ent.position];
        if (args.rotation && args.rotation.length === 3) prevArgs.rotation = [...ent.rotation];
        if (args.scale && args.scale.length === 3) prevArgs.scale = [...ent.scale];
        if (args.color !== undefined) prevArgs.color = ent.color;
        if (args.emissive !== undefined) prevArgs.emissive = ent.emissive ?? '';
        if (args.metalness !== undefined) prevArgs.metalness = ent.metalness ?? 0.2;
        if (args.roughness !== undefined) prevArgs.roughness = ent.roughness ?? 0.45;
        if (args.textureBlob !== undefined) prevArgs.textureBlob = ent.textureBlob ?? '';
        if (args.normalBlob !== undefined) prevArgs.normalBlob = ent.normalBlob ?? '';
        if (args.normalScale !== undefined) prevArgs.normalScale = ent.normalScale ?? 1;
        if (args.modelBlobRef !== undefined && ent.modelBlobRef) prevArgs.modelBlobRef = ent.modelBlobRef;
        if (args.activeClip !== undefined) prevArgs.activeClip = ent.activeClip ?? '';
        if (args.assetId !== undefined) prevArgs.assetId = ent.assetId ?? '';
        if (args.scriptTag !== undefined) prevArgs.scriptTag = ent.scriptTag ?? '';
        if (args.visible !== undefined) prevArgs.visible = ent.visible !== false;

        this.pushUndo();
        if (args.name !== undefined) ent.name = args.name;
        if (args.position && args.position.length === 3) ent.position = [args.position[0], args.position[1], args.position[2]];
        if (args.rotation && args.rotation.length === 3) ent.rotation = [args.rotation[0], args.rotation[1], args.rotation[2]];
        if (args.scale && args.scale.length === 3) ent.scale = [args.scale[0], args.scale[1], args.scale[2]];
        if (args.color !== undefined) ent.color = args.color;
        if (args.emissive !== undefined) ent.emissive = args.emissive;
        if (args.metalness !== undefined) ent.metalness = Math.max(0, Math.min(1, args.metalness));
        if (args.roughness !== undefined) ent.roughness = Math.max(0, Math.min(1, args.roughness));
        if (args.textureBlob !== undefined) ent.textureBlob = (args.textureBlob || undefined) as BlobRef | undefined;
        if (args.normalBlob !== undefined) ent.normalBlob = (args.normalBlob || undefined) as BlobRef | undefined;
        if (args.normalScale !== undefined) ent.normalScale = Math.max(0, Math.min(4, args.normalScale));
        if (args.modelBlobRef !== undefined) {
          ent.modelBlobRef = args.modelBlobRef as BlobRef;
          ent.kind = 'glb';
        }
        if (args.activeClip !== undefined) {
          ent.activeClip = args.activeClip || undefined;
        }
        if (args.assetId !== undefined) ent.assetId = args.assetId;
        if (args.scriptTag !== undefined) ent.scriptTag = args.scriptTag;
        if (args.visible !== undefined) ent.visible = args.visible;
        this.notifyMutation();
        return {
          ok: true,
          data: { entity: ent },
          inverse: { source: ctx.cmd.source, op: 'world.updateEntity', args: prevArgs },
        };
      },
    });

    bus.define({
      op: 'world.setMaterial',
      summary: 'Update material channels (color, emissive, metalness, roughness, textureBlob, normalBlob, normalScale) respecting Appearance lock',
      args: S.obj({
        id: S.str(),
        color: S.opt(S.str()),
        emissive: S.opt(S.str()),
        metalness: S.opt(S.num()),
        roughness: S.opt(S.num()),
        textureBlob: S.opt(S.str()),
        normalBlob: S.opt(S.str()),
        normalScale: S.opt(S.num()),
      }),
      handler: (raw, ctx) => {
        const args = raw as {
          id: string;
          color?: string;
          emissive?: string;
          metalness?: number;
          roughness?: number;
          textureBlob?: string;
          normalBlob?: string;
          normalScale?: number;
        };
        const ent = this.sceneDoc.entities.find((e) => e.id === args.id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${args.id}` };
        if (this.isPathLocked(ent, 'Appearance')) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${ent.id}.Appearance" is locked.` };
        }
        const prevArgs: Record<string, unknown> = { id: ent.id };
        if (args.color !== undefined) prevArgs.color = ent.color;
        if (args.emissive !== undefined) prevArgs.emissive = ent.emissive ?? '';
        if (args.metalness !== undefined) prevArgs.metalness = ent.metalness ?? 0.2;
        if (args.roughness !== undefined) prevArgs.roughness = ent.roughness ?? 0.45;
        if (args.textureBlob !== undefined) prevArgs.textureBlob = ent.textureBlob ?? '';
        if (args.normalBlob !== undefined) prevArgs.normalBlob = ent.normalBlob ?? '';
        if (args.normalScale !== undefined) prevArgs.normalScale = ent.normalScale ?? 1;
        this.pushUndo();
        if (args.color !== undefined) ent.color = args.color;
        if (args.emissive !== undefined) ent.emissive = args.emissive;
        if (args.metalness !== undefined) ent.metalness = Math.max(0, Math.min(1, args.metalness));
        if (args.roughness !== undefined) ent.roughness = Math.max(0, Math.min(1, args.roughness));
        if (args.textureBlob !== undefined) ent.textureBlob = (args.textureBlob || undefined) as BlobRef | undefined;
        if (args.normalBlob !== undefined) ent.normalBlob = (args.normalBlob || undefined) as BlobRef | undefined;
        if (args.normalScale !== undefined) ent.normalScale = Math.max(0, Math.min(4, args.normalScale));
        this.notifyMutation();
        return {
          ok: true,
          data: { entity: ent },
          inverse: { source: ctx.cmd.source, op: 'world.setMaterial', args: prevArgs },
        };
      },
    });

    bus.define({
      op: 'world.snapToGround',
      summary: 'Snap an unlocked 3D entity flush onto the ground (uses exact bbox targetY when provided by viewport)',
      args: S.obj({
        id: S.str(),
        targetY: S.opt(S.num()),
      }),
      handler: (raw, ctx) => {
        const { id, targetY } = raw as { id: string; targetY?: number };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent, 'Transform')) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${id}.Transform" is locked.` };
        }
        const prevPos = [...ent.position];
        this.pushUndo();
        const resolvedY =
          typeof targetY === 'number' && Number.isFinite(targetY)
            ? targetY
            : ent.kind === 'glb'
              ? 0
              : Math.max(0, (ent.scale[1] ?? 1) * 0.5);
        ent.position = [ent.position[0], Math.round(resolvedY * 1000) / 1000, ent.position[2]];
        this.notifyMutation();
        return {
          ok: true,
          data: { id, position: ent.position },
          inverse: { source: ctx.cmd.source, op: 'world.updateEntity', args: { id, position: prevPos } },
        };
      },
    });

    bus.define({
      op: 'world.duplicateEntity',
      summary: 'Deep-clone an entity (including components and optional direct/nested children)',
      args: S.obj({
        id: S.str(),
        includeChildren: S.opt(S.bool()),
      }),
      handler: (raw) => {
        const { id, includeChildren = true } = raw as { id: string; includeChildren?: boolean };
        const src = this.sceneDoc.entities.find((e) => e.id === id);
        if (!src) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        this.pushUndo();

        const idMap = new Map<string, string>();
        const cloneOne = (ent: SceneEntityDef, isRoot: boolean): SceneEntityDef => {
          const newId = `${ent.id}_copy_${Math.random().toString(36).slice(2, 6)}`;
          idMap.set(ent.id, newId);
          const copy = JSON.parse(JSON.stringify(ent)) as SceneEntityDef;
          copy.id = newId;
          copy.locked = false;
          if (isRoot) {
            copy.name = `${ent.name} Copy`;
            if (copy.kind !== 'data') {
              copy.position = [
                Math.round((copy.position[0] + 0.8) * 100) / 100,
                copy.position[1],
                Math.round((copy.position[2] + 0.8) * 100) / 100,
              ];
            }
          } else if (copy.parentId && idMap.has(copy.parentId)) {
            copy.parentId = idMap.get(copy.parentId);
          }
          return copy;
        };

        const toClone: SceneEntityDef[] = [src];
        if (includeChildren) {
          const queue = [src.id];
          while (queue.length > 0) {
            const pid = queue.shift()!;
            for (const child of this.sceneDoc.entities) {
              if (child.parentId === pid) {
                toClone.push(child);
                queue.push(child.id);
              }
            }
          }
        }

        const cloned = toClone.map((e, i) => cloneOne(e, i === 0));
        this.sceneDoc.entities.push(...cloned);
        this.selectedEntityId = cloned[0].id;
        this.notifyMutation();
        this.callbacks.onSelectionChanged?.(cloned[0].id);
        return { ok: true, data: { entity: cloned[0], clonedCount: cloned.length } };
      },
    });

    bus.define({
      op: 'world.setEnvironment',
      summary: 'Configure scene sky color, sun light intensity/angle, and atmospheric fog',
      args: S.obj({
        skyColor: S.opt(S.str()),
        fogEnabled: S.opt(S.bool()),
        fogDensity: S.opt(S.num()),
        sunIntensity: S.opt(S.num()),
        sunAngle: S.opt(S.num()),
      }),
      handler: (raw) => {
        const patch = raw as Partial<SceneEnvironmentDef>;
        this.pushUndo();
        const prev = normalizeSceneEnvironment(this.sceneDoc.environment);
        const next = normalizeSceneEnvironment({ ...prev, ...patch });
        this.sceneDoc.environment = next;
        this.sceneDoc.fogColor = next.skyColor;
        this.notifyMutation(true);
        return { ok: true, data: { environment: next } };
      },
    });

    bus.define({
      op: 'world.updateComponent',
      summary: 'Create or update an open ECS component on any visual or data entity (respects component-level lockedPaths)',
      args: S.obj({
        id: S.str(),
        component: S.str(),
        data: S.any(),
      }),
      handler: (raw) => {
        const { id, component, data } = raw as {
          id: string;
          component: string;
          data: Record<string, unknown>;
        };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent, component)) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${id}.${component}" is locked.` };
        }
        this.pushUndo();
        if (!ent.components) ent.components = {};
        ent.components[component] = { ...(ent.components[component] ?? {}), ...data };
        this.notifyMutation();
        return { ok: true, data: { id, component, value: ent.components[component] } };
      },
    });

    bus.define({
      op: 'world.removeComponent',
      summary: 'Remove an open ECS component from an unlocked entity',
      args: S.obj({
        id: S.str(),
        component: S.str(),
      }),
      handler: (raw) => {
        const { id, component } = raw as { id: string; component: string };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent, component)) {
          return { ok: false, code: 'forbidden', msg: `Component "entities.${id}.${component}" is locked.` };
        }
        if (!ent.components || !(component in ent.components)) {
          return { ok: false, code: 'not_found', msg: `Component "${component}" not found on "${id}"` };
        }
        this.pushUndo();
        delete ent.components[component];
        this.notifyMutation();
        return { ok: true, data: { id, removed: component } };
      },
    });

    bus.define({
      op: 'world.setComponentLocked',
      summary: 'Lock or unlock a specific component path (`entities.<id>.<component>`) against AI/UI mutation',
      args: S.obj({
        id: S.str(),
        component: S.str(),
        locked: S.bool(),
      }),
      handler: (raw) => {
        const { id, component, locked } = raw as { id: string; component: string; locked: boolean };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        const key = `entities.${id}.${component}`;
        if (locked) this.lockedPaths.add(key);
        else this.lockedPaths.delete(key);
        this.callbacks.onLockedPathsChanged?.(Array.from(this.lockedPaths));
        this.notifyMutation();
        return { ok: true, data: { path: key, locked } };
      },
    });

    bus.define({
      op: 'world.deleteEntity',
      summary: 'Delete an unlocked entity from the scene (reparents children cleanly)',
      args: S.obj({ id: S.str() }),
      handler: (raw, ctx) => {
        const { id } = raw as { id: string };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent)) {
          return { ok: false, code: 'forbidden', msg: `Entity "${id}" is locked.` };
        }
        const deletedSnapshot = JSON.parse(JSON.stringify(ent)) as SceneEntityDef;
        this.pushUndo();
        for (const child of this.sceneDoc.entities) {
          if (child.parentId === id) {
            if (ent.parentId) child.parentId = ent.parentId;
            else delete child.parentId;
          }
        }
        this.sceneDoc.entities = this.sceneDoc.entities.filter((e) => e.id !== id);
        if (this.selectedEntityId === id) {
          this.selectedEntityId = this.sceneDoc.entities[0]?.id ?? null;
          this.callbacks.onSelectionChanged?.(this.selectedEntityId);
        }
        this.notifyMutation();
        return {
          ok: true,
          data: { deletedId: id },
          inverse: { source: ctx.cmd.source, op: 'world.restoreEntity', args: { entity: deletedSnapshot } },
        };
      },
    });

    bus.define({
      op: 'world.setLocked',
      summary: 'Lock or unlock an entity against AI/editor mutations',
      args: S.obj({ id: S.str(), locked: S.bool() }),
      handler: (raw) => {
        const { id, locked } = raw as { id: string; locked: boolean };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        ent.locked = locked;
        if (locked) this.lockedPaths.add(`entities.${id}`);
        else this.lockedPaths.delete(`entities.${id}`);
        this.callbacks.onLockedPathsChanged?.(Array.from(this.lockedPaths));
        this.notifyMutation();
        return { ok: true, data: { id, locked } };
      },
    });

    bus.define({
      op: 'world.setStyle',
      summary: 'Hot-swap 3D surface rendering style (obsidian | celestial-ink | greybox)',
      args: S.obj({ style: S.enum(['obsidian', 'celestial-ink', 'greybox'] as const) }),
      handler: (raw, ctx) => {
        const { style } = raw as { style: StudioSurfaceStyle };
        const prevStyle = this.sceneDoc.style;
        this.pushUndo();
        this.sceneDoc.style = style;
        this.notifyMutation(true);
        return {
          ok: true,
          data: { style },
          inverse: { source: ctx.cmd.source, op: 'world.setStyle', args: { style: prevStyle } },
        };
      },
    });

    bus.define({
      op: 'world.applyTexture',
      summary: 'Apply a local CAS blob texture onto an entity (respects Appearance/Model locks)',
      args: S.obj({ id: S.str(), blobRef: S.str() }),
      handler: (raw) => {
        const { id, blobRef } = raw as { id: string; blobRef: BlobRef };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        if (this.isPathLocked(ent, 'Appearance') || this.isPathLocked(ent, 'Model')) {
          return { ok: false, code: 'forbidden', msg: `Entity "${id}" appearance/model is locked.` };
        }
        this.pushUndo();
        ent.textureBlob = blobRef;
        this.notifyMutation();
        return { ok: true, data: { id, blobRef } };
      },
    });

    bus.define({
      op: 'world.setWorldGen',
      summary: 'Configure Phase 0 procedural World Generation (seed, enabled, scriptPath, params)',
      args: S.obj({
        enabled: S.opt(S.bool()),
        seed: S.opt(S.int()),
        scriptPath: S.opt(S.str()),
        params: S.opt(S.any()),
      }),
      handler: (raw) => {
        const patch = raw as Partial<WorldGenConfig>;
        this.pushUndo();
        const prev = normalizeWorldGenConfig(this.sceneDoc.worldGen);
        const merged = normalizeWorldGenConfig({
          ...prev,
          ...patch,
          params: patch.params ? { ...prev.params, ...patch.params } : prev.params,
        });
        this.sceneDoc.worldGen = merged;
        this.game.world.events.emit('studio:worldgen_changed', merged);
        this.notifyMutation();
        return { ok: true, data: { worldGen: merged } };
      },
    });

    bus.define({
      op: 'world.focusEntity',
      summary: 'Frame the 3D viewport camera onto a specific entity',
      args: S.obj({ id: S.str() }),
      handler: (raw) => {
        const { id } = raw as { id: string };
        const ent = this.sceneDoc.entities.find((e) => e.id === id);
        if (!ent) return { ok: false, code: 'not_found', msg: `Entity not found: ${id}` };
        this.selectedEntityId = id;
        this.callbacks.onSelectionChanged?.(id);
        this.callbacks.onFocusEntity?.(id);
        return { ok: true, data: { id } };
      },
    });

    bus.define({
      op: 'world.setSystemEnabled',
      summary: 'Enable or disable a live @orbisloom/vertecs System or Plugin owner at runtime',
      args: S.obj({
        name: S.str(),
        enabled: S.bool(),
        isOwner: S.opt(S.bool()),
      }),
      handler: (raw) => {
        const { name, enabled, isOwner } = raw as { name: string; enabled: boolean; isOwner?: boolean };
        const changed = this.setSystemEnabled(name, enabled, Boolean(isOwner));
        return { ok: true, data: { name, enabled, changed } };
      },
    });

    bus.define({
      op: 'world.emitEvent',
      summary: 'Emit a gameplay event pulse (lights up Story Board Live Pulse during Play)',
      args: S.obj({
        channel: S.str(),
        payload: S.opt(S.any()),
      }),
      handler: (raw) => {
        const { channel, payload } = raw as { channel: string; payload?: unknown };
        const ev = this.emitGameplayEvent(channel, payload);
        return { ok: true, data: ev };
      },
    });

    bus.define({
      op: 'world.enterPlayMode',
      summary: 'Enter isolated Play Sandbox (clones Edit Scene snapshot so runtime mutations never dirty disk)',
      args: S.obj({}),
      handler: () => ({ ok: true, data: this.enterPlayMode() }),
    });

    bus.define({
      op: 'world.exitPlayMode',
      summary: 'Exit Play Sandbox and losslessly restore the Edit Scene snapshot',
      args: S.obj({ keepParams: S.opt(S.bool()) }),
      handler: (raw) => ({ ok: true, data: this.exitPlayMode({ keepParams: (raw as { keepParams?: boolean }).keepParams }) }),
    });

    bus.define({
      op: 'world.setPlaying',
      summary: 'Play or pause simulation ticks (entering Play Sandbox automatically when starting)',
      args: S.obj({ playing: S.bool() }),
      handler: (raw) => {
        const { playing } = raw as { playing: boolean };
        if (playing && !this.inPlayMode) {
          this.enterPlayMode();
        } else {
          this.playing = playing;
          this.callbacks.onSceneChanged({ persist: false });
        }
        return { ok: true, data: { playing: this.playing, inPlayMode: this.inPlayMode } };
      },
    });

    bus.define({
      op: 'world.stepFrame',
      summary: 'Advance simulation by N fixed 60Hz steps while paused',
      args: S.obj({ steps: S.opt(S.int({ min: 1, max: 600 })) }),
      handler: (raw) => {
        const steps = (raw as { steps?: number }).steps ?? 1;
        for (let i = 0; i < steps; i++) this.stepSimulation(1 / 60);
        this.callbacks.onSceneChanged({ persist: false });
        return { ok: true, data: { steps, simTime: this.simTime } };
      },
    });

    bus.define({
      op: 'world.restoreEntity',
      summary: 'Restore a previously deleted entity (used by per-actor reversible Undo)',
      args: S.obj({ entity: S.any() }),
      handler: (raw) => {
        const { entity } = raw as { entity: SceneEntityDef };
        if (!entity || !entity.id) return { ok: false, code: 'bad_args', msg: 'Invalid entity payload' };
        if (!this.sceneDoc.entities.some((e) => e.id === entity.id)) {
          this.sceneDoc.entities.push(JSON.parse(JSON.stringify(entity)) as SceneEntityDef);
        }
        this.selectedEntityId = entity.id;
        this.notifyMutation();
        this.callbacks.onSelectionChanged?.(entity.id);
        return { ok: true, data: { entity } };
      },
    });

    bus.define({
      op: 'world.undo',
      summary: 'Undo the last Edit Mode scene mutation (per-actor isolated when source or txId is available)',
      args: S.obj({
        source: S.opt(S.str()),
        txId: S.opt(S.str()),
      }),
      handler: (raw, ctx) => {
        if (this.inPlayMode) {
          return { ok: false, code: 'invalid_state', msg: 'Exit Play Mode before undoing Edit Scene changes.' };
        }
        const { source, txId } = (raw ?? {}) as { source?: string; txId?: string };
        const collectUndoneCommands = (beforeLen: number) =>
          this.game.commands.history
            .slice(beforeLen)
            .filter((ev) => ev.cmd.isUndo && ev.result.ok)
            .map((ev) => ({
              op: ev.cmd.op,
              args: (ev.cmd.args as Record<string, unknown>) ?? {},
            }));
        if (txId) {
          const beforeLen = this.game.commands.history.length;
          const results = this.game.commands.undoTransaction(txId);
          const undoneCommands = collectUndoneCommands(beforeLen);
          return results.length > 0
            ? { ok: true, data: { undoneCount: results.length, undoneCommands, mode: 'transaction' } }
            : { ok: false, code: 'invalid_state', msg: `No reversible commands found for transaction "${txId}".` };
        }
        const targetSource = source || ctx.cmd.source;
        if (targetSource && this.game.commands.canUndoBySource(targetSource)) {
          const beforeLen = this.game.commands.history.length;
          const results = this.game.commands.undoLastBySource(targetSource);
          const undoneCommands = collectUndoneCommands(beforeLen);
          return {
            ok: results.some((r) => r.ok),
            data: { undoneCount: results.length, undoneCommands, mode: 'per_actor', source: targetSource },
          };
        }
        const prev = this.undoStack.pop();
        if (!prev) return { ok: false, code: 'invalid_state', msg: 'Nothing to undo' };
        this.redoStack.push({ scene: cloneSceneDoc(this.sceneDoc) });
        const prevStyle = this.sceneDoc.style;
        this.sceneDoc = prev.scene;
        this.notifyMutation(prevStyle !== this.sceneDoc.style);
        return { ok: true, data: { mode: 'snapshot' } };
      },
    });

    bus.define({
      op: 'world.redo',
      summary: 'Redo the previously undone Edit Mode scene mutation',
      args: S.obj({}),
      handler: () => {
        if (this.inPlayMode) {
          return { ok: false, code: 'invalid_state', msg: 'Exit Play Mode before redoing Edit Scene changes.' };
        }
        const next = this.redoStack.pop();
        if (!next) return { ok: false, code: 'invalid_state', msg: 'Nothing to redo' };
        this.undoStack.push({ scene: cloneSceneDoc(this.sceneDoc) });
        const prevStyle = this.sceneDoc.style;
        this.sceneDoc = next.scene;
        this.notifyMutation(prevStyle !== this.sceneDoc.style);
        return { ok: true };
      },
    });
  }
}
