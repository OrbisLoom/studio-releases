import * as vertecs from '@orbisloom/vertecs';
import {
  createSceneHost,
  ensureSmoothOutlineNormals,
  type Game,
  type SceneHost,
  type ScenePlugin,
} from '@orbisloom/vertecs';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  normalizeSceneEnvironment,
  type BlobRef,
  type LivePulseEvent,
  type PrimitiveKind,
  type RuntimeIntrospectionReport,
  type SceneDoc,
  type SceneEntityDef,
  type StudioSurfaceStyle,
  type TransformGizmoMode,
  type Vec3Array,
} from '@orbisloom/studio-protocol';
import { StudioWorldState } from './studioWorldState';

export interface PlayHudStat {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'ai';
}

export interface PlayHudAction {
  id: string;
  label: string;
  tone?: 'default' | 'highlight' | 'danger';
  onClick: () => void;
}

export interface PlayHudState {
  title?: string;
  subtitle?: string;
  stats?: PlayHudStat[];
  actions?: PlayHudAction[];
  notice?: string;
}

export interface StudioPlayRaycastHit {
  point: Vec3Array;
  normal: Vec3Array | null;
  entityId: string | null;
  objectName: string | null;
  userData: Record<string, unknown>;
  distance: number;
}

export interface StudioSaveStore {
  read: (key: string) => string | null;
  write: (key: string, value: string) => void;
  remove: (key: string) => void;
  list: (prefix?: string) => string[];
}

export interface StudioAssetSummary {
  id: string;
  name: string;
  kind: string;
  blobRef: BlobRef;
  url: string | null;
}

export interface StudioRuntimeAPI {
  getEntitiesByTag: (tag: string) => SceneEntityDef[];
  getEntityObject: (id: string) => THREE.Object3D | null;
  getPluginRenderGroup: () => THREE.Group;
  getThreeScene: () => THREE.Scene;
  getCanvas: () => HTMLCanvasElement;
  getCamera: () => THREE.PerspectiveCamera;
  getCameraTarget: () => Vec3Array;
  setCameraPose: (position: Vec3Array, target: Vec3Array) => void;
  raycastScene: (
    clientX: number,
    clientY: number,
    opts?: { includePluginGroup?: boolean; onlyPluginGroup?: boolean },
  ) => StudioPlayRaycastHit | null;
  getPlayOverlayRoot: () => HTMLElement | null;
  setEditSceneVisible: (visible: boolean) => void;
  exitPlayMode: () => void;
  getWorldGen: () => { enabled: boolean; seed: number; scriptPath: string; params: Record<string, unknown> };
  listAssets: () => StudioAssetSummary[];
  cloneAssetGlb: (nameOrIdOrBlobRef: string) => Promise<THREE.Group | null>;
  storage: StudioSaveStore;
  setEntityPose: (id: string, position: Vec3Array, rotation?: Vec3Array) => void;
  setEntityClip: (id: string, clipName: string) => boolean;
  getDataComponent: (entityId: string, componentKey: string) => Record<string, unknown> | null;
  setDataComponent: (entityId: string, componentKey: string, patch: Record<string, unknown>) => void;
  getScene: () => SceneDoc;
  isInPlayMode: () => boolean;
  getPlaySessionId: () => number;
  emitEvent: (channel: string, payload?: unknown) => void;
  setPlayHud: (hud: PlayHudState | null) => void;
  resolveBlobUrl: (ref: BlobRef) => string | null;
}

export interface StudioKernelOptions {
  canvas: HTMLCanvasElement;
  resolveBlobUrl: (ref: BlobRef) => string | null;
  getAssets?: () => Array<{ id: string; name: string; kind: string; blobRef: BlobRef; isActiveVersion?: boolean }>;
  getProjectId?: () => string;
  onChange: () => void;
  onScenePersist?: (scene: SceneDoc) => void;
  onLockedPathsPersist?: (lockedPaths: string[]) => void;
  onEntityDoubleClick?: (entityId: string) => void;
  onLivePulse?: (ev: LivePulseEvent) => void;
  onPlayHudChange?: (hud: PlayHudState | null) => void;
}

function createGeometry(kind: PrimitiveKind = 'box'): THREE.BufferGeometry {
  switch (kind) {
    case 'sphere':
      return new THREE.SphereGeometry(0.6, 28, 20);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
    case 'cone':
      return new THREE.ConeGeometry(0.55, 1.1, 24);
    case 'torus':
      return new THREE.TorusGeometry(0.7, 0.22, 18, 40);
    case 'plane':
      return new THREE.PlaneGeometry(2, 2);
    case 'box':
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Core OrbisLoom Studio 3D + ECS Kernel.
 * - Composes headless `StudioWorldState` (`@orbisloom/vertecs` Game + CommandBus + Edit↔Play Sandbox)
 * - Real 3D `TransformControls` Gizmo (W/E/R + snap + undo commit on release)
 * - Real `GLTFLoader` with cached local CAS `.glb` streaming
 * - True parent-child 3D hierarchy (`parentId`)
 * - Double-click isolation drill-down with smooth camera framing
 */
export class StudioKernel {
  readonly state: StudioWorldState;
  readonly game: Game;
  readonly host: SceneHost;
  readonly camera: THREE.PerspectiveCamera;

  private readonly canvas: HTMLCanvasElement;
  private readonly resolveBlobUrl: (ref: BlobRef) => string | null;
  private readonly onChange: () => void;
  private readonly onScenePersist?: (scene: SceneDoc) => void;
  private readonly onEntityDoubleClick?: (entityId: string) => void;

  private timeScale = 1;
  private fps = 60;
  private frameCounter = 0;
  private fpsStamp = performance.now();
  private rafId = 0;
  private lastRaf = performance.now();

  private readonly meshGroup = new THREE.Group();
  private readonly pluginRenderGroup = new THREE.Group();
  private readonly slotRenderGroups = new Map<string, THREE.Group>();
  private readonly peerHighlightsGroup = new THREE.Group();
  private readonly entityObjects = new Map<string, THREE.Group>();
  private readonly entityMixers = new Map<string, THREE.AnimationMixer>();
  private readonly entityClips = new Map<string, THREE.AnimationClip[]>();
  private readonly entityClipNames = new Map<string, string[]>();
  private readonly onPlayHudChange?: (hud: PlayHudState | null) => void;
  private readonly getAssets?: StudioKernelOptions['getAssets'];
  private readonly getProjectId?: StudioKernelOptions['getProjectId'];
  private playOverlayRoot: HTMLElement | null = null;
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly glbCache = new Map<string, { scene: THREE.Group; animations: THREE.AnimationClip[] }>();
  private readonly glbPending = new Set<string>();
  private sharedAnimBlobRefs: BlobRef[] = [];
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly gltfLoader = new GLTFLoader();
  private gridHelper: THREE.GridHelper | null = null;
  private selectionBox: THREE.BoxHelper | null = null;

  // 3D TransformControls Gizmo
  private transformControls: TransformControls;
  private gizmoHelper: THREE.Object3D;
  private gizmoMode: TransformGizmoMode = 'translate';
  private gizmoSnap = false;
  private gizmoDragging = false;
  private altHeld = false;
  private drillScopeEntityId: string | null = null;

  // Orbit camera state
  private orbitTarget = new THREE.Vector3(0, 1.0, 0);
  private orbitSpherical = new THREE.Spherical(9.5, 1.1, 0.72);
  private dragMode: 'none' | 'orbit' | 'pan' = 'none';
  private pointerDownPos = { x: 0, y: 0 };
  private lastPointer = { x: 0, y: 0 };
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private activeScriptHash = '';
  private readonly activeSlotHashes = new Map<string, string>();
  private lastVisualSignature = '';
  private lastEnvSignature = '';
  private wasInPlayMode = false;
  private surfaceMounted = false;
  private disposed = false;
  private suspended = false;
  private pendingMeshRebuildTimer: number | null = null;
  private lastViewportWidth = 0;
  private lastViewportHeight = 0;
  private readonly viewportEvents = new AbortController();

  constructor(opts: StudioKernelOptions) {
    this.canvas = opts.canvas;
    this.resolveBlobUrl = opts.resolveBlobUrl;
    this.onChange = opts.onChange;
    this.onScenePersist = opts.onScenePersist;
    this.onEntityDoubleClick = opts.onEntityDoubleClick;
    this.onPlayHudChange = opts.onPlayHudChange;
    this.getAssets = opts.getAssets;
    this.getProjectId = opts.getProjectId;
    this.pluginRenderGroup.name = '__orbis_user_plugin_render__';

    this.state = new StudioWorldState({
      onSceneChanged: ({ persist, styleChanged }) => {
        const nowInPlay = this.state.isInPlayMode();
        const exitedPlay = this.wasInPlayMode && !nowInPlay;
        this.wasInPlayMode = nowInPlay;

        if (!nowInPlay) {
          this.onPlayHudChange?.(null);
          this.meshGroup.visible = true;
          if (this.playOverlayRoot) {
            this.playOverlayRoot.innerHTML = '';
          }
        }
        if (exitedPlay) {
          // Lossless Play -> Edit restore: wipe Play-spawned user plugin meshes AND restore Object3D transforms
          this.clearPluginRenderGroup();
        }
        const nextVisualSig = this.computeVisualSignature();
        const nextEnvSig = JSON.stringify(this.state.getScene().environment ?? null);
        if (styleChanged || nextEnvSig !== this.lastEnvSignature) {
          this.lastVisualSignature = nextVisualSig;
          this.lastEnvSignature = nextEnvSig;
          this.applySurfaceStyle(this.state.getScene().style || 'obsidian');
        } else if (exitedPlay || nextVisualSig !== this.lastVisualSignature) {
          this.lastVisualSignature = nextVisualSig;
          this.rebuildSceneMeshes();
        }
        this.syncGizmoAndSelection();
        if (persist) {
          this.onScenePersist?.(this.state.getScene());
        }
        this.onChange();
      },
      onSelectionChanged: () => {
        this.syncGizmoAndSelection();
        this.onChange();
      },
      onFocusEntity: (id) => {
        this.focusEntity(id);
      },
      onLockedPathsChanged: (lockedPaths) => {
        opts.onLockedPathsPersist?.(lockedPaths);
      },
      onLivePulse: (ev) => {
        opts.onLivePulse?.(ev);
      },
    });
    this.game = this.state.game;

    const width = Math.max(opts.canvas.clientWidth || 800, 1);
    const height = Math.max(opts.canvas.clientHeight || 500, 1);
    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 1500);
    this.camera.position.set(6.4, 4.6, 7.2);
    this.camera.lookAt(this.orbitTarget);

    this.host = createSceneHost({
      canvas: opts.canvas,
      camera: this.camera,
      rendererParams: {
        antialias: true,
        alpha: false,
        // Keep false for zero-copy DXGI flip & ~50-65MB lower GPU commit; captureSnapshot() renders synchronously before toDataURL()
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      },
    });
    this.host.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.host.renderer.setSize(width, height, false);
    this.host.renderer.shadowMap.enabled = true;
    this.host.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.host.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.host.renderer.toneMappingExposure = 1.1;

    this.textureLoader.setCrossOrigin('anonymous');
    this.gltfLoader.setCrossOrigin('anonymous');
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    // Mount 3D TransformControls Gizmo
    this.transformControls = new TransformControls(this.camera, this.canvas);
    this.transformControls.setMode(this.gizmoMode);
    this.transformControls.setSize(0.85);
    this.gizmoHelper = this.transformControls.getHelper();
    this.host.scene.add(this.gizmoHelper);
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      const dragging = Boolean((ev as { value?: unknown }).value);
      this.gizmoDragging = dragging;
      if (dragging) {
        this.dragMode = 'none';
        // Alt + Drag on Gizmo duplicates the selected entity in-place so dragging pulls out a clone
        if (this.altHeld && this.gizmoMode === 'translate') {
          const sel = this.state.getSelectedEntity();
          if (sel && !this.state.isPathLocked(sel, 'Transform')) {
            const dup = this.state.execCommand('world.duplicateEntity', { id: sel.id, includeChildren: true });
            if (dup.ok) {
              const created = (dup.data as { entity?: SceneEntityDef })?.entity;
              if (created) {
                // Keep clone at original coordinates so the active drag pulls it smoothly from origin
                this.state.execCommand('world.updateEntity', { id: created.id, position: [...sel.position] });
                const cloneObj = this.entityObjects.get(created.id);
                if (cloneObj) this.transformControls.attach(cloneObj);
              }
            }
          }
        }
      } else {
        this.commitGizmoTransform();
      }
    });

    (globalThis as Record<string, unknown>).__ORBIS_RUNTIME__ = {
      vertecs,
      THREE,
    };
    const storagePrefix = () => `orbis:save:${this.getProjectId?.() || 'default'}:`;
    const storageApi: StudioSaveStore = {
      read: (key: string) => {
        try {
          return window.localStorage.getItem(storagePrefix() + key);
        } catch {
          return null;
        }
      },
      write: (key: string, value: string) => {
        try {
          window.localStorage.setItem(storagePrefix() + key, value);
        } catch {
          // ignore quota/private mode errors
        }
      },
      remove: (key: string) => {
        try {
          window.localStorage.removeItem(storagePrefix() + key);
        } catch {
          // ignore
        }
      },
      list: (prefix = '') => {
        const out: string[] = [];
        try {
          const fullPrefix = storagePrefix() + prefix;
          const basePrefix = storagePrefix();
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k && k.startsWith(fullPrefix)) {
              out.push(k.slice(basePrefix.length));
            }
          }
        } catch {
          // ignore
        }
        return out;
      },
    };

    const studioApi: StudioRuntimeAPI = {
      getEntitiesByTag: (tag: string) =>
        this.state.getScene().entities.filter((e) => e.scriptTag === tag && e.visible !== false),
      getEntityObject: (id: string) => this.entityObjects.get(id) ?? null,
      getPluginRenderGroup: () => this.pluginRenderGroup,
      getThreeScene: () => this.host.scene,
      getCanvas: () => this.canvas,
      getCamera: () => this.camera,
      getCameraTarget: () => [
        round3(this.orbitTarget.x),
        round3(this.orbitTarget.y),
        round3(this.orbitTarget.z),
      ],
      setCameraPose: (pos: Vec3Array, target: Vec3Array) => {
        this.orbitTarget.set(target[0], target[1], target[2]);
        const offset = new THREE.Vector3(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
        if (offset.lengthSq() < 0.01) offset.set(0, 8, 12);
        this.orbitSpherical.setFromVector3(offset);
        this.updateCameraFromOrbit();
      },
      raycastScene: (clientX: number, clientY: number, opts?: { includePluginGroup?: boolean; onlyPluginGroup?: boolean }) =>
        this.raycastViewport(clientX, clientY, opts),
      getPlayOverlayRoot: () => (this.state.isInPlayMode() ? this.playOverlayRoot : null),
      setEditSceneVisible: (visible: boolean) => {
        if (!this.state.isInPlayMode()) {
          this.meshGroup.visible = true;
          return;
        }
        this.meshGroup.visible = visible;
      },
      exitPlayMode: () => {
        this.exitPlayMode();
      },
      getWorldGen: () => {
        const wg = this.state.getScene().worldGen;
        return {
          enabled: Boolean(wg?.enabled),
          seed: typeof wg?.seed === 'number' ? wg.seed : 42081,
          scriptPath: wg?.scriptPath ?? '',
          params: wg?.params ? { ...wg.params } : {},
        };
      },
      listAssets: () =>
        (this.getAssets?.() ?? [])
          .filter((a) => a.isActiveVersion !== false)
          .map((a) => ({
            id: a.id,
            name: a.name,
            kind: a.kind,
            blobRef: a.blobRef,
            url: this.resolveBlobUrl(a.blobRef),
          })),
      cloneAssetGlb: (nameOrIdOrBlobRef: string) => this.cloneAssetGlbAsync(nameOrIdOrBlobRef),
      storage: storageApi,
      setEntityPose: (id: string, position: Vec3Array, rotation?: Vec3Array) => {
        const obj = this.entityObjects.get(id);
        if (!obj) return;
        obj.position.set(position[0], position[1], position[2]);
        if (rotation) {
          obj.rotation.set(rotation[0], rotation[1], rotation[2]);
        }
      },
      setEntityClip: (id: string, clipName: string) => this.switchEntityAnimationClip(id, clipName),
      getDataComponent: (entityId: string, componentKey: string) => {
        const ent = this.state.getScene().entities.find((e) => e.id === entityId);
        const comp = ent?.components?.[componentKey];
        return comp && typeof comp === 'object' ? { ...comp } : null;
      },
      setDataComponent: (entityId: string, componentKey: string, patch: Record<string, unknown>) => {
        // Strict Edit-Mode purity: runtime plugin scripts only mutate data components inside Play Sandbox
        // so hydrating or hot-swapping scripts in Edit Mode never dirties world/scene.json on disk.
        if (!this.state.isInPlayMode()) return;
        this.state.execCommand('world.updateComponent', {
          id: entityId,
          component: componentKey,
          data: patch,
        }, 'script:plugin');
      },
      getScene: () => this.state.getScene(),
      isInPlayMode: () => this.state.isInPlayMode(),
      getPlaySessionId: () => this.state.getPlaySessionId(),
      emitEvent: (channel: string, payload?: unknown) => {
        this.state.emitGameplayEvent(channel, payload);
      },
      setPlayHud: (hud: PlayHudState | null) => {
        this.onPlayHudChange?.(this.state.isInPlayMode() ? hud : null);
      },
      resolveBlobUrl: (ref: BlobRef) => this.resolveBlobUrl(ref),
    };
    (globalThis as Record<string, unknown>).__ORBIS_STUDIO__ = studioApi;

    this.host.scene.add(this.meshGroup);
    this.host.scene.add(this.pluginRenderGroup);
    this.setupGrid();
    this.applySurfaceStyle('obsidian');
    this.bindViewportInteractions();
    requestAnimationFrame(() => this.resize());
    this.startLoop();
  }

  private commitGizmoTransform(): void {
    const sel = this.state.getSelectedEntity();
    if (!sel) return;
    const obj = this.entityObjects.get(sel.id);
    if (!obj) return;
    const pos: Vec3Array = [round3(obj.position.x), round3(obj.position.y), round3(obj.position.z)];
    const rot: Vec3Array = [round3(obj.rotation.x), round3(obj.rotation.y), round3(obj.rotation.z)];
    const scl: Vec3Array = [
      Math.max(0.05, round3(obj.scale.x)),
      Math.max(0.05, round3(obj.scale.y)),
      Math.max(0.05, round3(obj.scale.z)),
    ];
    this.state.execCommand('world.updateEntity', {
      id: sel.id,
      position: pos,
      rotation: rot,
      scale: scl,
    });
  }

  setGizmoMode(mode: TransformGizmoMode): void {
    this.gizmoMode = mode;
    this.transformControls.setMode(mode);
    this.onChange();
  }

  getGizmoMode(): TransformGizmoMode {
    return this.gizmoMode;
  }

  setGizmoSnap(enabled: boolean): void {
    this.gizmoSnap = enabled;
    this.transformControls.setTranslationSnap(enabled ? 0.25 : null);
    this.transformControls.setRotationSnap(enabled ? Math.PI / 12 : null);
    this.transformControls.setScaleSnap(enabled ? 0.1 : null);
    this.onChange();
  }

  isGizmoSnapEnabled(): boolean {
    return this.gizmoSnap;
  }

  getEntityAnimationClips(entityId: string): string[] {
    return this.entityClipNames.get(entityId) ?? [];
  }

  /**
   * Registers shared skeletal animation pack GLBs (e.g. `coastal-v1/human_anims_v2.glb`)
   * so decoupled rigged character meshes automatically bind all shared animation clips.
   */
  setSharedAnimBlobRefs(refs: BlobRef[]): void {
    const keyBefore = this.sharedAnimBlobRefs.join(',');
    const keyAfter = refs.join(',');
    if (keyBefore === keyAfter) return;
    this.sharedAnimBlobRefs = [...refs];
    for (const ref of refs) {
      this.requestGlbLoad(ref);
    }
    this.rebuildSceneMeshes();
    this.syncGizmoAndSelection();
  }

  private getSharedAnimationClips(): THREE.AnimationClip[] {
    const clips: THREE.AnimationClip[] = [];
    for (const ref of this.sharedAnimBlobRefs) {
      const url = this.resolveBlobUrl(ref);
      const cached = url ? this.glbCache.get(url) : null;
      if (cached && cached.animations.length > 0) {
        clips.push(...cached.animations);
      }
    }
    return clips;
  }

  /**
   * Computes exact world bounding box (`bbox.min.y`) + downward raycast to ground (`y=0` or supporting mesh)
   * so both centered primitives and pivot-at-feet `.glb` buildings/characters snap flush with zero floating.
   */
  snapEntityToGround(entityId: string): void {
    const obj = this.entityObjects.get(entityId);
    const ent = this.state.getScene().entities.find((e) => e.id === entityId);
    if (!obj || !ent) {
      this.state.execCommand('world.snapToGround', { id: entityId });
      return;
    }
    this.host.scene.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(obj);
    if (bbox.isEmpty()) {
      this.state.execCommand('world.snapToGround', { id: entityId });
      return;
    }
    const center = new THREE.Vector3();
    bbox.getCenter(center);

    // Raycast downward from above entity center, ignoring self & descendants
    const ignored = this.collectSubtreeIds(entityId);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(center.x, bbox.max.y + 0.5, center.z),
      new THREE.Vector3(0, -1, 0),
    );
    const hits = ray.intersectObjects(this.meshGroup.children, true);
    let groundY = 0;
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object;
      let hitId: string | null = null;
      while (cur) {
        if (typeof cur.userData?.entityId === 'string') {
          hitId = cur.userData.entityId;
          break;
        }
        cur = cur.parent;
      }
      if (hitId && !ignored.has(hitId)) {
        groundY = h.point.y;
        break;
      }
    }

    const deltaY = groundY - bbox.min.y;
    const nextLocalY = round3(ent.position[1] + deltaY);
    this.state.execCommand('world.snapToGround', { id: entityId, targetY: nextLocalY });
  }

  /**
   * Reparents an entity while preserving its exact world transform via inverse parent matrix math.
   */
  reparentEntityKeepWorld(entityId: string, newParentId?: string): void {
    const obj = this.entityObjects.get(entityId);
    if (!obj) {
      this.state.execCommand('world.setParent', { id: entityId, parentId: newParentId, keepWorldTransform: true });
      return;
    }
    this.host.scene.updateMatrixWorld(true);
    const worldMatrix = obj.matrixWorld.clone();
    const targetParent = newParentId ? this.entityObjects.get(newParentId) : this.meshGroup;
    const localMatrix = worldMatrix.clone();
    if (targetParent) {
      const invParent = targetParent.matrixWorld.clone().invert();
      localMatrix.premultiply(invParent);
    }
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    localMatrix.decompose(pos, quat, scl);
    const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ');

    this.state.execCommand('world.setParent', {
      id: entityId,
      parentId: newParentId,
      keepWorldTransform: true,
      localPosition: [round3(pos.x), round3(pos.y), round3(pos.z)],
      localRotation: [round3(euler.x), round3(euler.y), round3(euler.z)],
      localScale: [Math.max(0.05, round3(scl.x)), Math.max(0.05, round3(scl.y)), Math.max(0.05, round3(scl.z))],
    });
  }

  /**
   * Sets active Drill-Down scope entity: smoothly frames camera and softly dims unrelated 3D objects.
   */
  setDrillScopeEntity(entityId: string | null): void {
    if (this.drillScopeEntityId === entityId) return;
    this.drillScopeEntityId = entityId;
    if (entityId) {
      this.focusEntity(entityId, 5.2);
    }
    this.rebuildSceneMeshes();
    this.syncGizmoAndSelection();
    this.onChange();
  }

  screenToGroundPoint(clientX: number, clientY: number): Vec3Array {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
      -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return [round3(hit.x), 0, round3(hit.z)];
    }
    return [0, 0, 0];
  }

  setPlayOverlayRoot(el: HTMLElement | null): void {
    this.playOverlayRoot = el;
  }

  private raycastViewport(
    clientX: number,
    clientY: number,
    opts: { includePluginGroup?: boolean; onlyPluginGroup?: boolean } = {},
  ): StudioPlayRaycastHit | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    if (!opts.onlyPluginGroup && this.meshGroup.visible) {
      targets.push(...this.meshGroup.children);
    }
    if (opts.includePluginGroup !== false || opts.onlyPluginGroup) {
      targets.push(...this.pluginRenderGroup.children);
    }
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const h of hits) {
      if (!h.object.visible) continue;
      let cur: THREE.Object3D | null = h.object;
      let entityId: string | null = null;
      let mergedUserData: Record<string, unknown> = {};
      while (cur) {
        if (!entityId && typeof cur.userData?.entityId === 'string') {
          entityId = cur.userData.entityId;
        }
        if (cur.userData && Object.keys(cur.userData).length > 0) {
          mergedUserData = { ...cur.userData, ...mergedUserData };
        }
        cur = cur.parent;
      }
      const n = h.face?.normal ? h.face.normal.clone() : null;
      return {
        point: [round3(h.point.x), round3(h.point.y), round3(h.point.z)],
        normal: n ? [round3(n.x), round3(n.y), round3(n.z)] : null,
        entityId,
        objectName: h.object.name || null,
        userData: mergedUserData,
        distance: round3(h.distance),
      };
    }
    return null;
  }

  private async cloneAssetGlbAsync(nameOrIdOrBlobRef: string): Promise<THREE.Group | null> {
    const query = (nameOrIdOrBlobRef || '').trim();
    if (!query) return null;
    let blobRef: BlobRef | null = null;
    if (query.startsWith('blob:sha256:')) {
      blobRef = query as BlobRef;
    } else {
      const lower = query.toLowerCase();
      const assets = this.getAssets?.() ?? [];
      const match =
        assets.find(
          (a) =>
            a.kind === 'glb' &&
            a.isActiveVersion !== false &&
            (a.id.toLowerCase() === lower || a.name.toLowerCase() === lower),
        ) ??
        assets.find(
          (a) =>
            a.kind === 'glb' &&
            (a.id.toLowerCase() === lower || a.name.toLowerCase() === lower || a.name.toLowerCase().includes(lower)),
        );
      if (match) blobRef = match.blobRef;
    }
    if (!blobRef) return null;
    const url = this.resolveBlobUrl(blobRef);
    if (!url) return null;
    let cached = this.glbCache.get(url);
    if (!cached) {
      try {
        const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
          this.gltfLoader.load(
            url,
            (res) => resolve({ scene: res.scene, animations: res.animations ?? [] }),
            undefined,
            (err) => reject(err),
          );
        });
        this.glbCache.set(url, gltf);
        cached = gltf;
      } catch {
        return null;
      }
    }
    const clone = SkeletonUtils.clone(cached.scene) as THREE.Group;
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return clone;
  }

  pickEntityAtClient(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
      -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshGroup.children, true);
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object;
      while (cur) {
        if (typeof cur.userData?.entityId === 'string') return cur.userData.entityId;
        cur = cur.parent;
      }
    }
    return null;
  }

  private setupGrid(): void {
    this.gridHelper = new THREE.GridHelper(24, 24, 0x38bdf8, 0x1e293b);
    const mat = this.gridHelper.material as THREE.Material;
    mat.transparent = true;
    mat.opacity = 0.25;
    this.gridHelper.position.y = -0.3;
    this.host.scene.add(this.gridHelper);
  }

  private createSurfacePlugin(style: StudioSurfaceStyle): ScenePlugin {
    const lights: THREE.Object3D[] = [];
    const pluginName = `studio.surface.${style}`;
    const passId = `studio.pass.${style}`;
    const env = this.state.getScene().environment
      ? normalizeSceneEnvironment(this.state.getScene().environment)
      : null;

    return {
      name: pluginName,
      slot: 'renderer.surface',
      mount: (ctx) => {
        const sunRad = ((env?.sunAngle ?? 42) * Math.PI) / 180;
        const sunX = Math.cos(sunRad) * 11;
        const sunZ = Math.sin(sunRad) * 11;

        if (style === 'obsidian') {
          const bgHex = env?.skyColor ?? '#070b14';
          ctx.scene.background = new THREE.Color(bgHex);
          ctx.scene.fog = env && !env.fogEnabled ? null : new THREE.FogExp2(bgHex, env?.fogDensity ?? 0.024);
          const hemi = new THREE.HemisphereLight('#93c5fd', '#0f172a', 0.9);
          const key = new THREE.DirectionalLight('#f8fafc', env?.sunIntensity ?? 1.75);
          key.position.set(sunX, 13, sunZ);
          key.castShadow = true;
          key.shadow.mapSize.set(1024, 1024);
          const rim = new THREE.DirectionalLight('#38bdf8', 0.85);
          rim.position.set(-7, 5, -8);
          lights.push(hemi, key, rim);
        } else if (style === 'celestial-ink') {
          const bgHex = env?.skyColor && env.skyColor !== '#070b14' ? env.skyColor : '#dff2ff';
          ctx.scene.background = new THREE.Color(bgHex);
          ctx.scene.fog = env && !env.fogEnabled ? null : new THREE.FogExp2(bgHex, env?.fogDensity ?? 0.016);
          const sunPower = env?.sunIntensity ?? 2.35;
          const dayScale = Math.min(1.4, Math.max(0.35, sunPower / 2.2));
          const hemi = new THREE.HemisphereLight('#f5fbff', '#8fb3c9', 1.55 * dayScale);
          const sun = new THREE.DirectionalLight('#fff6df', sunPower * 1.18);
          sun.position.set(sunX * 3.5, 42, sunZ * 3.5);
          sun.castShadow = true;
          sun.shadow.mapSize.set(2048, 2048);
          sun.shadow.camera.left = -46;
          sun.shadow.camera.right = 46;
          sun.shadow.camera.top = 46;
          sun.shadow.camera.bottom = -46;
          sun.shadow.camera.near = 2;
          sun.shadow.camera.far = 140;
          sun.shadow.bias = -0.0004;
          sun.shadow.normalBias = 0.05;
          const fill = new THREE.DirectionalLight('#cde8ff', 0.48 * dayScale);
          fill.position.set(-sunX * 2.5, 22, -sunZ * 2.5);
          lights.push(hemi, sun, fill);
        } else {
          ctx.scene.background = new THREE.Color('#181c24');
          ctx.scene.fog = null;
          const hemi = new THREE.HemisphereLight('#ffffff', '#334155', 1.25);
          const key = new THREE.DirectionalLight('#ffffff', env?.sunIntensity ?? 1.15);
          key.position.set(sunX, 12, sunZ);
          lights.push(hemi, key);
        }
        for (const l of lights) ctx.scene.add(l);
        ctx.pipeline.addPass(
          'opaque',
          {
            id: passId,
            render: () => {
              ctx.renderer.render(ctx.scene, ctx.camera);
            },
          },
          { owner: pluginName },
        );
      },
      dispose: (ctx) => {
        for (const l of lights) ctx.scene.remove(l);
        ctx.pipeline.removePass(passId);
      },
    };
  }

  applySurfaceStyle(style: StudioSurfaceStyle): void {
    this.state.getScene().style = style;
    const plugin = this.createSurfacePlugin(style);
    if (this.surfaceMounted) {
      this.host.swap('renderer.surface', plugin);
    } else {
      this.host.use(plugin);
      this.surfaceMounted = true;
    }
    this.rebuildSceneMeshes();
  }

  loadScene(scene: SceneDoc, lockedPaths: string[] = []): void {
    this.drillScopeEntityId = null;
    if (scene.camera?.target) {
      this.orbitTarget.set(scene.camera.target[0], scene.camera.target[1], scene.camera.target[2]);
    }
    if (scene.camera?.position) {
      const offset = new THREE.Vector3(
        scene.camera.position[0] - this.orbitTarget.x,
        scene.camera.position[1] - this.orbitTarget.y,
        scene.camera.position[2] - this.orbitTarget.z,
      );
      this.orbitSpherical.setFromVector3(offset);
    }
    this.updateCameraFromOrbit();
    this.state.loadScene(scene, lockedPaths);
  }

  getScene(): SceneDoc {
    return this.state.getScene();
  }

  getLockedPaths(): string[] {
    return this.state.getLockedPaths();
  }

  getSelectedEntity(): SceneEntityDef | null {
    return this.state.getSelectedEntity();
  }

  selectEntity(id: string | null): void {
    this.state.selectEntity(id);
  }

  focusEntity(id: string, preferredRadius?: number): void {
    const obj = this.entityObjects.get(id);
    if (!obj) return;
    const worldPos = new THREE.Vector3();
    obj.getWorldPosition(worldPos);
    this.orbitTarget.copy(worldPos);
    if (preferredRadius) {
      this.orbitSpherical.radius = preferredRadius;
    } else {
      this.orbitSpherical.radius = Math.min(Math.max(this.orbitSpherical.radius, 3.2), 10.5);
    }
    this.updateCameraFromOrbit();
  }

  isPlaying(): boolean {
    return this.state.isPlaying();
  }

  isInPlayMode(): boolean {
    return this.state.isInPlayMode();
  }

  enterPlayMode(): void {
    this.state.enterPlayMode();
  }

  exitPlayMode(opts?: { keepParams?: boolean }): void {
    this.onPlayHudChange?.(null);
    this.state.exitPlayMode(opts);
  }

  private clearPluginRenderGroup(): void {
    while (this.pluginRenderGroup.children.length > 0) {
      const child = this.pluginRenderGroup.children[0];
      this.pluginRenderGroup.remove(child);
    }
  }

  private switchEntityAnimationClip(entityId: string, clipName: string): boolean {
    const obj = this.entityObjects.get(entityId);
    const clips = this.entityClips.get(entityId);
    if (!obj || !clips || clips.length === 0) return false;
    const found = clips.find((c) => c.name === clipName);
    if (!found) return false;
    const prevMixer = this.entityMixers.get(entityId);
    if (prevMixer) prevMixer.stopAllAction();
    const targetRoot = obj.children[0] ?? obj;
    const mixer = prevMixer ?? new THREE.AnimationMixer(targetRoot);
    mixer.clipAction(found).reset().fadeIn(0.12).play();
    this.entityMixers.set(entityId, mixer);
    return true;
  }

  getTelemetry(): {
    fps: number;
    simTime: number;
    playing: boolean;
    inPlayMode: boolean;
    entityCount: number;
    style: StudioSurfaceStyle;
    scriptHash: string;
  } {
    const scene = this.state.getScene();
    return {
      fps: this.fps,
      simTime: Math.round(this.state.getSimTime() * 100) / 100,
      playing: this.state.isPlaying(),
      inPlayMode: this.state.isInPlayMode(),
      entityCount: scene.entities.length,
      style: scene.style,
      scriptHash: this.activeScriptHash,
    };
  }

  async hotSwapCompiledScript(
    code: string,
    hash: string,
    slot = 'studio.userScript',
  ): Promise<{ ok: boolean; slot: string; error?: string }> {
    const blob = new Blob([code], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    try {
      // Clear ONLY this slot's dedicated render group so parallel slots never wipe each other's 3D meshes!
      if (slot === 'studio.userScript') {
        this.clearPluginRenderGroup();
      } else {
        const slotGroup = this.slotRenderGroups.get(slot);
        if (slotGroup) {
          while (slotGroup.children.length > 0) slotGroup.remove(slotGroup.children[0]);
        }
      }
      const mod = (await import(/* @vite-ignore */ url)) as { default?: vertecs.Plugin };
      const plugin = mod.default;
      if (!plugin || typeof plugin.setup !== 'function') {
        return { ok: false, slot, error: 'Script must default-export a definePlugin(...) object.' };
      }
      const wrapped: vertecs.Plugin = {
        ...plugin,
        id: plugin.id || `slot:${slot}`,
        slot: plugin.slot || slot,
      };
      const targetSlot = wrapped.slot!;
      if (this.game.getPluginBySlot(targetSlot)) {
        this.game.swap(targetSlot, wrapped, { transferEntities: true, transferState: true });
      } else {
        this.game.use(wrapped);
      }
      this.activeSlotHashes.set(targetSlot, hash);
      this.activeScriptHash = hash;
      this.onChange();
      return { ok: true, slot: targetSlot };
    } catch (err: unknown) {
      return { ok: false, slot, error: err instanceof Error ? err.message : String(err) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  getSlotRenderGroup(slot: string): THREE.Group {
    let g = this.slotRenderGroups.get(slot);
    if (!g) {
      g = new THREE.Group();
      g.name = `slot:${slot}`;
      this.pluginRenderGroup.add(g);
      this.slotRenderGroups.set(slot, g);
    }
    return g;
  }

  /** Render colored spatial occupancy boxes around entities currently selected or leased by peer collaborators/agents. */
  setPeerEntityHighlights(highlights: Array<{ entityId: string; color: string }>): void {
    while (this.peerHighlightsGroup.children.length > 0) {
      const child = this.peerHighlightsGroup.children[0];
      this.peerHighlightsGroup.remove(child);
      if ('dispose' in child && typeof (child as THREE.BoxHelper).dispose === 'function') {
        (child as THREE.BoxHelper).dispose();
      }
    }
    if (!this.peerHighlightsGroup.parent) {
      this.host.scene.add(this.peerHighlightsGroup);
    }
    for (const h of highlights) {
      const obj = this.entityObjects.get(h.entityId);
      if (!obj) continue;
      const box = new THREE.BoxHelper(obj, new THREE.Color(h.color));
      this.peerHighlightsGroup.add(box);
    }
  }

  /** Apply a peer's 20Hz ephemeral dragging transform smoothly without dirtying local undo/disk. */
  applyEphemeralTransform(entityId: string, position: Vec3Array, rotation?: Vec3Array, scale?: Vec3Array): void {
    const obj = this.entityObjects.get(entityId);
    if (!obj) return;
    obj.position.set(position[0], position[1], position[2]);
    if (rotation) obj.rotation.set(rotation[0], rotation[1], rotation[2]);
    if (scale) obj.scale.set(scale[0], scale[1], scale[2]);
  }

  listCommandSchemas(): Array<{ op: string; summary?: string; argsSchema?: unknown }> {
    return this.state.listCommandSchemas();
  }

  execCommand(op: string, args: Record<string, unknown> = {}, source = 'studio:ui', txId?: string) {
    return this.state.execCommand(op, args, source, txId);
  }

  undoForActor(source: string) {
    return this.state.undoForActor(source);
  }

  undoTransaction(txId: string) {
    return this.state.undoTransaction(txId);
  }

  inspect(): Record<string, unknown> {
    const scene = this.state.getScene();
    return {
      sceneName: scene.name,
      style: scene.style,
      inPlayMode: this.state.isInPlayMode(),
      gizmoMode: this.gizmoMode,
      selectedEntityId: this.state.getSelectedEntityId(),
      lockedPaths: this.state.getLockedPaths(),
      environment: scene.environment ?? null,
      worldGen: scene.worldGen ?? null,
      runtime: this.state.introspectRuntime(),
      telemetry: this.getTelemetry(),
      entities: scene.entities.map((e) => ({
        id: e.id,
        name: e.name,
        kind: e.kind,
        parentId: e.parentId,
        primitive: e.primitive,
        modelBlobRef: e.modelBlobRef,
        position: e.position,
        rotation: e.rotation,
        scale: e.scale,
        color: e.color,
        textureBlob: e.textureBlob,
        scriptTag: e.scriptTag,
        components: e.components,
        locked: Boolean(e.locked),
        visible: e.visible !== false,
      })),
    };
  }

  introspectRuntime(): RuntimeIntrospectionReport {
    return this.state.introspectRuntime();
  }

  captureSnapshot(): { dataUrl: string; width: number; height: number } {
    this.host.renderFrame(this.state.getSimTime(), 0);
    return {
      dataUrl: this.canvas.toDataURL('image/png'),
      width: this.canvas.width,
      height: this.canvas.height,
    };
  }

  resize(): void {
    const w = Math.max(this.canvas.clientWidth || 1, 1);
    const h = Math.max(this.canvas.clientHeight || 1, 1);
    if (w === this.lastViewportWidth && h === this.lastViewportHeight) return;
    this.lastViewportWidth = w;
    this.lastViewportHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.host.renderer.setSize(w, h, false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.pendingMeshRebuildTimer !== null) {
      window.clearTimeout(this.pendingMeshRebuildTimer);
      this.pendingMeshRebuildTimer = null;
    }
    cancelAnimationFrame(this.rafId);
    this.viewportEvents.abort();
    this.transformControls.detach();
    this.transformControls.dispose();
    if (this.selectionBox) {
      this.selectionBox.dispose();
      this.selectionBox = null;
    }
    this.textureCache.forEach((tex) => tex.dispose());
    this.textureCache.clear();
    this.glbCache.clear();
    this.host.dispose();
  }

  private getOrLoadTexture(
    ref: BlobRef,
    opts: { flipY?: boolean; isNormalMap?: boolean } = {},
  ): THREE.Texture | null {
    const url = this.resolveBlobUrl(ref);
    if (!url) return null;
    const flipY = opts.flipY !== false;
    const isNormalMap = Boolean(opts.isNormalMap);
    const cacheKey = `${url}|flip=${flipY ? 1 : 0}|norm=${isNormalMap ? 1 : 0}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;
    const tex = this.textureLoader.load(url, () => {
      tex.needsUpdate = true;
    });
    // glTF 2.0 (.glb) UV origin is top-left (`flipY = false`, ClampToEdge to prevent atlas bleed),
    // while Three.js primitives default to `flipY = true` with RepeatWrapping.
    tex.flipY = flipY;
    tex.colorSpace = isNormalMap ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    const wrap = flipY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapS = wrap;
    tex.wrapT = wrap;
    this.textureCache.set(cacheKey, tex);
    return tex;
  }

  private scheduleMeshRebuild(): void {
    if (this.disposed) return;
    if (this.pendingMeshRebuildTimer !== null) {
      window.clearTimeout(this.pendingMeshRebuildTimer);
    }
    this.pendingMeshRebuildTimer = window.setTimeout(() => {
      this.pendingMeshRebuildTimer = null;
      if (this.disposed) return;
      this.rebuildSceneMeshes();
      this.syncGizmoAndSelection();
      this.onChange();
    }, 45);
  }

  /**
   * Detects & repairs meshes whose triangle winding is inverted relative to their stored vertex normals
   * (e.g. CW terrain heightfields with +Y vertex normals). Without this, Three.js DoubleSide flips
   * `normal *= gl_FrontFacing ? 1 : -1`, pointing every top-surface normal straight down (-Y) into shadow.
   */
  private repairInvertedWinding(root: THREE.Object3D): void {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const fn = new THREE.Vector3();
    const vn = new THREE.Vector3();

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const geo = (obj as THREE.Mesh).geometry;
      if (!geo) return;
      const pos = geo.attributes?.position;
      const nor = geo.attributes?.normal;
      if (!pos || !nor) return;

      const idx = geo.index;
      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      if (triCount <= 0) return;

      const step = Math.max(1, Math.floor(triCount / 512));
      let agree = 0;
      let disagree = 0;
      for (let t = 0; t < triCount; t += step) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1);
        c.fromBufferAttribute(pos, i2);
        e1.subVectors(b, a);
        e2.subVectors(c, a);
        fn.crossVectors(e1, e2);
        if (fn.lengthSq() < 1e-12) continue;
        vn.fromBufferAttribute(nor, i0);
        if (fn.dot(vn) >= 0) agree++;
        else disagree++;
      }

      if (disagree > agree * 2) {
        if (idx) {
          const arr = idx.array as Uint16Array | Uint32Array;
          for (let t = 0; t < triCount; t++) {
            const p = t * 3;
            const tmp = arr[p + 1];
            arr[p + 1] = arr[p + 2];
            arr[p + 2] = tmp;
          }
          idx.needsUpdate = true;
        } else {
          for (const attr of Object.values(geo.attributes)) {
            const itemSize = attr.itemSize;
            const arr = attr.array as Float32Array | Uint16Array | Uint8Array;
            for (let t = 0; t < triCount; t++) {
              const o1 = (t * 3 + 1) * itemSize;
              const o2 = (t * 3 + 2) * itemSize;
              for (let k = 0; k < itemSize; k++) {
                const tmp = arr[o1 + k];
                arr[o1 + k] = arr[o2 + k];
                arr[o2 + k] = tmp;
              }
            }
            attr.needsUpdate = true;
          }
        }
      }
    });
  }

  private requestGlbLoad(ref: BlobRef): void {
    const url = this.resolveBlobUrl(ref);
    if (!url || this.glbCache.has(url) || this.glbPending.has(url)) return;
    this.glbPending.add(url);
    this.gltfLoader.load(
      url,
      (gltf) => {
        this.glbPending.delete(url);
        this.repairInvertedWinding(gltf.scene);
        this.glbCache.set(url, { scene: gltf.scene, animations: gltf.animations ?? [] });
        this.scheduleMeshRebuild();
      },
      undefined,
      () => {
        this.glbPending.delete(url);
      },
    );
  }

  private collectSubtreeIds(rootId: string): Set<string> {
    const ids = new Set<string>([rootId]);
    const entities = this.state.getScene().entities;
    let added = true;
    while (added) {
      added = false;
      for (const e of entities) {
        if (e.parentId && ids.has(e.parentId) && !ids.has(e.id)) {
          ids.add(e.id);
          added = true;
        }
      }
    }
    return ids;
  }

  private computeVisualSignature(): string {
    const scene = this.state.getScene();
    const visuals = scene.entities
      .filter((e) => e.kind !== 'data')
      .map((e) => [
        e.id,
        e.kind,
        e.parentId ?? '',
        e.primitive ?? '',
        e.modelBlobRef ?? '',
        e.textureBlob ?? '',
        e.normalBlob ?? '',
        e.normalScale ?? 1,
        e.position,
        e.rotation,
        e.scale,
        e.color,
        e.emissive ?? '',
        e.metalness ?? '',
        e.roughness ?? '',
        e.visible !== false,
        e.activeClip ?? '',
      ]);
    return JSON.stringify([scene.style, this.drillScopeEntityId ?? '', visuals]);
  }

  private rebuildSceneMeshes(): void {
    this.transformControls.detach();
    while (this.meshGroup.children.length > 0) {
      this.meshGroup.remove(this.meshGroup.children[0]);
    }
    this.entityObjects.clear();
    this.entityMixers.forEach((m) => m.stopAllAction());
    this.entityMixers.clear();
    this.entityClips.clear();
    this.entityClipNames.clear();

    const scene = this.state.getScene();
    const style = scene.style;
    const focusedSubtree = this.drillScopeEntityId ? this.collectSubtreeIds(this.drillScopeEntityId) : null;

    // Pass 1: Build all visual entity groups
    for (const ent of scene.entities) {
      if (ent.kind === 'data') continue;

      const holder = new THREE.Group();
      holder.name = ent.id;
      holder.userData.entityId = ent.id;
      holder.position.set(ent.position[0], ent.position[1], ent.position[2]);
      holder.rotation.set(ent.rotation[0], ent.rotation[1], ent.rotation[2]);
      holder.scale.set(ent.scale[0], ent.scale[1], ent.scale[2]);
      holder.visible = ent.visible !== false;

      const isDimmed = Boolean(focusedSubtree && !focusedSubtree.has(ent.id));
      const isGlb = ent.kind === 'glb';
      const tex = ent.textureBlob ? this.getOrLoadTexture(ent.textureBlob, { flipY: !isGlb }) : null;
      const normalTex = ent.normalBlob
        ? this.getOrLoadTexture(ent.normalBlob, { flipY: !isGlb, isNormalMap: true })
        : null;
      const normalScale = ent.normalScale ?? 1;

      if (ent.kind === 'glb' && ent.modelBlobRef) {
        const url = this.resolveBlobUrl(ent.modelBlobRef);
        const cached = url ? this.glbCache.get(url) : null;
        if (cached) {
          // Use SkeletonUtils.clone so rigged SkinnedMesh characters (e.g. farmer.glb) keep intact skinning!
          const clone = SkeletonUtils.clone(cached.scene) as THREE.Group;
          clone.traverse((child) => {
            child.userData.entityId = ent.id;
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              const nm = (mesh.name || '').toLowerCase();
              const isTerrain = nm === 'terrain' || nm.includes('terrain');
              const hasColorAttr = Boolean(mesh.geometry?.attributes?.color);
              mesh.castShadow = !isTerrain;
              mesh.receiveShadow = true;
              const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const hasDefaultHighMetal = origMats.some((om) => {
                const sm = om as THREE.MeshStandardMaterial;
                return typeof sm.metalness === 'number' && !sm.metalnessMap && sm.metalness >= 0.9;
              });
              if (tex || normalTex || isDimmed || isTerrain || hasColorAttr || hasDefaultHighMetal) {
                const clonedMat = Array.isArray(mesh.material)
                  ? mesh.material.map((m) => m.clone())
                  : mesh.material.clone();
                const mats = Array.isArray(clonedMat) ? clonedMat : [clonedMat];
                for (const m of mats) {
                  if (isTerrain || ent.meta?.doubleSide === true) {
                    m.side = THREE.DoubleSide;
                  }
                  if (hasColorAttr && 'vertexColors' in m) {
                    (m as THREE.MeshStandardMaterial).vertexColors = true;
                  }
                  if ('metalness' in m) {
                    const sm = m as THREE.MeshStandardMaterial;
                    // glTF 2.0 default material (when `material` is omitted) sets metalness=1.0,
                    // which renders pitch-black without an IBL environment map.
                    if (!sm.metalnessMap && sm.metalness >= 0.9) {
                      sm.metalness = 0.04;
                      sm.roughness = 0.84;
                    }
                  }
                  if (tex && 'map' in m) {
                    const sm = m as THREE.MeshStandardMaterial;
                    sm.map = tex;
                    m.needsUpdate = true;
                  }
                  if (normalTex && 'normalMap' in m) {
                    const sm = m as THREE.MeshStandardMaterial;
                    sm.normalMap = normalTex;
                    sm.normalScale = new THREE.Vector2(normalScale, normalScale);
                    m.needsUpdate = true;
                  }
                  if (isDimmed) {
                    m.transparent = true;
                    m.opacity = 0.22;
                    m.needsUpdate = true;
                  }
                  m.needsUpdate = true;
                }
                mesh.material = clonedMat;
              }
            }
          });
          holder.add(clone);

          // Extract & play skeletal animations when present
          let hasSkinnedMesh = false;
          clone.traverse((child) => {
            if ((child as THREE.SkinnedMesh).isSkinnedMesh) hasSkinnedMesh = true;
          });
          const sharedClips = hasSkinnedMesh ? this.getSharedAnimationClips() : [];
          const mergedClipsMap = new Map<string, THREE.AnimationClip>();
          for (const c of sharedClips) mergedClipsMap.set(c.name, c);
          for (const c of cached.animations) mergedClipsMap.set(c.name, c);
          const allClips = Array.from(mergedClipsMap.values());

          if (allClips.length > 0) {
            const clipNames = allClips.map((c, idx) => c.name || `Clip ${idx + 1}`);
            this.entityClips.set(ent.id, allClips);
            this.entityClipNames.set(ent.id, clipNames);
            const chosenClip =
              (ent.activeClip
                ? allClips.find((c) => c.name === ent.activeClip)
                : allClips.find((c) => /^idle$/i.test(c.name)) ??
                  allClips.find((c) => /idle/i.test(c.name)) ??
                  allClips[0]) ?? null;
            if (chosenClip && ent.activeClip !== '__none__') {
              const mixer = new THREE.AnimationMixer(clone);
              mixer.clipAction(chosenClip).play();
              this.entityMixers.set(ent.id, mixer);
            }
          }
        } else {
          // Lightweight wireframe placeholder while GLB loads from local CAS
          this.requestGlbLoad(ent.modelBlobRef);
          const ph = new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true, transparent: true, opacity: 0.6 }),
          );
          ph.userData.entityId = ent.id;
          holder.add(ph);
        }
      } else {
        const geo = createGeometry(ent.primitive ?? 'box');
        let mat: THREE.Material;
        if (style === 'greybox') {
          mat = new THREE.MeshStandardMaterial({
            color: '#cbd5e1',
            roughness: 0.9,
            metalness: 0.05,
            transparent: isDimmed,
            opacity: isDimmed ? 0.22 : 1,
          });
        } else if (style === 'celestial-ink') {
          mat = new THREE.MeshToonMaterial({
            color: tex ? '#ffffff' : ent.color,
            ...(tex ? { map: tex } : {}),
            ...(normalTex ? { normalMap: normalTex, normalScale: new THREE.Vector2(normalScale, normalScale) } : {}),
            transparent: isDimmed,
            opacity: isDimmed ? 0.22 : 1,
          });
        } else {
          mat = new THREE.MeshStandardMaterial({
            color: tex ? '#ffffff' : ent.color,
            ...(tex ? { map: tex } : {}),
            ...(normalTex ? { normalMap: normalTex, normalScale: new THREE.Vector2(normalScale, normalScale) } : {}),
            ...(ent.emissive ? { emissive: new THREE.Color(ent.emissive), emissiveIntensity: 0.65 } : {}),
            metalness: ent.metalness ?? 0.2,
            roughness: ent.roughness ?? 0.45,
            transparent: isDimmed,
            opacity: isDimmed ? 0.22 : 1,
          });
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.entityId = ent.id;
        holder.add(mesh);

        if (style === 'celestial-ink' && !isDimmed) {
          const outlineGeo = geo.clone();
          ensureSmoothOutlineNormals(outlineGeo);
          const outlineMat = new THREE.MeshBasicMaterial({
            color: '#172554',
            side: THREE.BackSide,
          });
          const hull = new THREE.Mesh(outlineGeo, outlineMat);
          hull.scale.setScalar(1.045);
          holder.add(hull);
        }
      }

      this.entityObjects.set(ent.id, holder);
    }

    // Pass 2: Assemble true parent-child 3D hierarchy
    for (const ent of scene.entities) {
      if (ent.kind === 'data') continue;
      const holder = this.entityObjects.get(ent.id);
      if (!holder) continue;
      const parentHolder = ent.parentId ? this.entityObjects.get(ent.parentId) : undefined;
      if (parentHolder && parentHolder !== holder) {
        parentHolder.add(holder);
      } else {
        this.meshGroup.add(holder);
      }
    }
  }

  private syncGizmoAndSelection(): void {
    if (this.gridHelper) {
      this.gridHelper.visible = !this.state.isInPlayMode();
    }
    if (this.selectionBox) {
      this.host.scene.remove(this.selectionBox);
      this.selectionBox.dispose();
      this.selectionBox = null;
    }
    this.transformControls.detach();

    const sel = this.state.getSelectedEntity();
    if (!sel || sel.kind === 'data' || this.state.isInPlayMode()) return;
    const obj = this.entityObjects.get(sel.id);
    if (!obj) return;

    this.selectionBox = new THREE.BoxHelper(obj, 0x38bdf8);
    this.host.scene.add(this.selectionBox);

    if (!this.state.isPathLocked(sel, 'Transform')) {
      this.transformControls.attach(obj);
    }
  }

  private updateCameraFromOrbit(): void {
    const offset = new THREE.Vector3().setFromSpherical(this.orbitSpherical);
    this.camera.position.copy(this.orbitTarget).add(offset);
    this.camera.lookAt(this.orbitTarget);
  }

  private bindViewportInteractions(): void {
    const { signal } = this.viewportEvents;
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Alt') this.altHeld = true;
    }, { signal });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') this.altHeld = false;
    }, { signal });

    this.canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (this.gizmoDragging) return;
        this.altHeld = e.altKey;
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
        this.canvas.setPointerCapture(e.pointerId);
      },
      { signal },
    );

    this.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (this.gizmoDragging || this.dragMode === 'none') return;
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.lastPointer = { x: e.clientX, y: e.clientY };

        if (this.dragMode === 'orbit') {
          this.orbitSpherical.theta -= dx * 0.007;
          this.orbitSpherical.phi = Math.max(0.15, Math.min(Math.PI - 0.15, this.orbitSpherical.phi - dy * 0.007));
        } else {
          const panSpeed = this.orbitSpherical.radius * 0.0015;
          const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
          this.orbitTarget.addScaledVector(right, -dx * panSpeed);
          this.orbitTarget.addScaledVector(up, dy * panSpeed);
        }
        this.updateCameraFromOrbit();
      },
      { signal },
    );

    this.canvas.addEventListener(
      'pointerup',
      (e) => {
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        const wasDraggingGizmo = this.gizmoDragging;
        this.dragMode = 'none';
        // Strict Play-Mode isolation: never hijack clicks for editor picking during Play!
        if (this.state.isInPlayMode()) return;
        if (!wasDraggingGizmo && dist < 4 && e.button === 0) {
          const hitEntityId = this.pickEntityAtClient(e.clientX, e.clientY);
          if (hitEntityId) {
            this.selectEntity(hitEntityId);
          }
        }
      },
      { signal },
    );

    this.canvas.addEventListener(
      'dblclick',
      (e) => {
        if (this.gizmoDragging || this.state.isInPlayMode()) return;
        const hitEntityId = this.pickEntityAtClient(e.clientX, e.clientY);
        if (hitEntityId) {
          this.onEntityDoubleClick?.(hitEntityId);
        }
      },
      { signal },
    );

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.orbitSpherical.radius = Math.max(2, Math.min(220, this.orbitSpherical.radius * (1 + e.deltaY * 0.001)));
        this.updateCameraFromOrbit();
      },
      { passive: false, signal },
    );
  }

  setCameraPose(pos: Vec3Array, target: Vec3Array): void {
    this.orbitTarget.set(target[0], target[1], target[2]);
    const offset = new THREE.Vector3(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
    if (offset.lengthSq() < 0.01) offset.set(0, 8, 12);
    this.orbitSpherical.setFromVector3(offset);
    this.updateCameraFromOrbit();
  }

  getCameraTarget(): Vec3Array {
    return [
      round3(this.orbitTarget.x),
      round3(this.orbitTarget.y),
      round3(this.orbitTarget.z),
    ];
  }

  setSuspended(suspended: boolean): void {
    if (this.disposed) return;
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (suspended) {
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else {
      this.lastRaf = performance.now();
      // Draw frame 1 immediately from warm-resident GPU buffers for 0ms visual switch
      this.host.renderFrame(this.state.getSimTime(), 0);
      if (this.rafId === 0) {
        this.startLoop();
      }
    }
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed || this.suspended) {
        this.rafId = 0;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastRaf) / 1000, 0.1);
      this.lastRaf = now;

      if (this.state.isPlaying()) {
        this.state.stepSimulation(dt * this.timeScale);
      }

      if (this.entityMixers.size > 0) {
        const animDt = dt * this.timeScale;
        this.entityMixers.forEach((mixer) => mixer.update(animDt));
      }

      if (this.selectionBox) {
        this.selectionBox.update();
      }
      this.host.renderFrame(this.state.getSimTime(), dt);

      this.frameCounter++;
      if (now - this.fpsStamp >= 500) {
        this.fps = Math.round((this.frameCounter * 1000) / (now - this.fpsStamp));
        this.frameCounter = 0;
        this.fpsStamp = now;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
