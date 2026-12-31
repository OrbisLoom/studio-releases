import * as T from 'three';
import {
    createResourceKey,
    createSceneHost,
    definePlugin,
    defineSystem,
    SystemPhase,
    type Plugin,
    type SceneHost,
} from '@orbisloom/vertecs';
import {
    ALTAR_POS,
    ANCIENT_REALMS_STATE,
    ancientRealmsEvents,
    BASE_TIER,
    BRIDGE_X,
    BRIDGE_Z,
    CELL,
    cellCenterToWorld,
    clamp,
    GH,
    GW,
    LANTERN_COORDS,
    lerp,
    sampleSteppedGroundY,
    STEP_Y,
    WONDER_MAX_VOXEL_Y,
    WONDER_POS,
    WORLD_D,
    WORLD_W,
    type CivId,
} from '../domain';
import { createVoxelTerrainAndWaterMesher } from './terrainMesher';
import {
    buildVoxelReticleGeometry,
    getAltarVoxelGeometry,
    getBoatVoxelGeometry,
    getBridgeVoxelGeometry,
    getCargoVoxelGeometry,
    getCitizenVoxelGeometries,
    getFarmVoxelGeometry,
    getFishVoxelGeometry,
    getFlameVoxelGeometry,
    getGranaryVoxelGeometry,
    getHouseVoxelGeometry,
    getLanternVoxelGeometry,
    getQuarryVoxelGeometry,
    getReedVoxelGeometry,
    getSaplingVoxelGeometry,
    getTreeVoxelGeometry,
    getVoxelParticleGeometry,
    getWatchtowerVoxelGeometry,
    getWaterwheelVoxelGeometries,
    getWonderVoxelGeometry,
} from './voxelModels';
import { CIV_VOXEL_PALETTES } from './voxelVolume';

const SKIN_HEX = [0xf4c7a1, 0xe3b183, 0xc99263] as const;

export interface WorldAnchorPoint {
    x: number;
    y: number;
    z: number;
}

export interface AncientRealmsSceneHandle {
    readonly container: HTMLElement;
    readonly stage: {
        readonly host: SceneHost;
        readonly scene: T.Scene;
        readonly camera: T.OrthographicCamera;
        readonly renderer: T.WebGLRenderer;
    };
    readonly inspectAnchor: WorldAnchorPoint;
    readonly bubbleAnchorA: WorldAnchorPoint;
    readonly bubbleAnchorB: WorldAnchorPoint;
    readonly worldHud: {
        selFound: boolean;
        bubbleA: string;
        bubbleB: string;
    };
    zoomCamera(deltaStep: number): void;
    resetCamera(): void;
}

export const ANCIENT_REALMS_SCENE = createResourceKey<AncientRealmsSceneHandle>('ancient-realms.Scene');

export function createAncientRealmsScenePlugin(opts: { readonly container: HTMLElement }): Plugin {
    return definePlugin({
        id: 'ancient-realms.scene3d',
        requires: ['ancient-realms.domain'],
        setup(ctx) {
            const state = ctx.require(ANCIENT_REALMS_STATE);
            const { container } = opts;

            const canvas = document.createElement('canvas');
            canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;';
            container.appendChild(canvas);

            const scene = new T.Scene();
            const camera = new T.OrthographicCamera(-16, 16, 10, -10, -45, 130);
            const camTarget = new T.Vector3(-0.15, -0.45, 0.65);
            const defaultTarget = new T.Vector3(-0.15, -0.45, 0.65);
            const camRadius = 25.6;

            let camZoom = 1.0;
            let targetZoom = 1.0;
            let camYaw = 0.43;
            let targetYaw = 0.43;
            let camPitch = 0.65;
            let targetPitch = 0.65;
            let viewW = Math.max(320, container.clientWidth || window.innerWidth);
            let viewH = Math.max(240, container.clientHeight || window.innerHeight);

            const updateCameraPose = () => {
                const aspect = viewW / viewH;
                const baseHalfH = Math.max(9.8, 15.1 / aspect);
                const halfH = baseHalfH / camZoom;
                const halfW = halfH * aspect;
                camera.left = -halfW;
                camera.right = halfW;
                camera.top = halfH;
                camera.bottom = -halfH;
                const horiz = Math.cos(camPitch) * camRadius;
                camera.position.set(
                    camTarget.x + Math.sin(camYaw) * horiz,
                    camTarget.y + Math.sin(camPitch) * camRadius,
                    camTarget.z + Math.cos(camYaw) * horiz,
                );
                camera.lookAt(camTarget);
                camera.updateProjectionMatrix();
            };
            updateCameraPose();

            const host = createSceneHost({
                canvas,
                scene,
                camera,
                rendererParams: { antialias: true, powerPreference: 'high-performance', alpha: false },
                graphics: { shadows: true, shadowQuality: 'med' },
            });
            host.renderer.shadowMap.enabled = true;
            host.renderer.shadowMap.type = T.PCFShadowMap;
            host.renderer.toneMapping = T.ACESFilmicToneMapping;

            host.use({
                name: 'ancient-realms.opaque',
                slot: 'renderer.surface',
                mount(sctx) {
                    sctx.pipeline.addPass(
                        'opaque',
                        {
                            id: 'ancient-realms.main',
                            render: () => {
                                sctx.renderer.render(sctx.scene, sctx.camera);
                            },
                        },
                        { owner: 'ancient-realms.opaque' },
                    );
                },
            });

            const hemiLight = new T.HemisphereLight(0xfff8ec, 0x3a4f66, 0.92);
            scene.add(hemiLight);

            const sunLight = new T.DirectionalLight(0xfff0d4, 1.42);
            sunLight.position.set(-13.5, 20.0, 11.5);
            sunLight.castShadow = true;
            sunLight.shadow.mapSize.set(2048, 2048);
            sunLight.shadow.camera.left = -16.8;
            sunLight.shadow.camera.right = 16.8;
            sunLight.shadow.camera.top = 13.8;
            sunLight.shadow.camera.bottom = -13.8;
            sunLight.shadow.camera.near = 2;
            sunLight.shadow.camera.far = 52;
            sunLight.shadow.bias = -0.0005;
            scene.add(sunLight);

            const rimLight = new T.DirectionalLight(0x93c5fd, 0.36);
            rimLight.position.set(12, 9, -12);
            scene.add(rimLight);

            const plazaLamp = new T.PointLight(0xffa94d, 0, 13, 1.6);
            plazaLamp.position.set(ALTAR_POS.x, 1.8, ALTAR_POS.z - 0.8);
            scene.add(plazaLamp);

            const bridgeLamp = new T.PointLight(0xffb35c, 0, 12, 1.6);
            bridgeLamp.position.set(BRIDGE_X, 1.6, BRIDGE_Z);
            scene.add(bridgeLamp);

            let lastLitTod = '';
            const syncMoodLighting = () => {
                if (lastLitTod === state.timeOfDay) return;
                lastLitTod = state.timeOfDay;
                if (state.timeOfDay === 'day') {
                    host.renderer.setClearColor(0x131b29, 1);
                    host.renderer.toneMappingExposure = 0.98;
                    hemiLight.color.setHex(0xfff8ec);
                    hemiLight.groundColor.setHex(0x3a4f66);
                    hemiLight.intensity = 0.92;
                    sunLight.color.setHex(0xfff0d4);
                    sunLight.intensity = 1.42;
                    sunLight.position.set(-13.5, 20.0, 11.5);
                    plazaLamp.intensity = 0;
                    bridgeLamp.intensity = 0;
                } else if (state.timeOfDay === 'dusk') {
                    host.renderer.setClearColor(0x1b1428, 1);
                    host.renderer.toneMappingExposure = 1.0;
                    hemiLight.color.setHex(0xffb88c);
                    hemiLight.groundColor.setHex(0x2e2644);
                    hemiLight.intensity = 0.78;
                    sunLight.color.setHex(0xff9248);
                    sunLight.intensity = 1.32;
                    sunLight.position.set(-17.5, 11.5, 12.5);
                    plazaLamp.intensity = 1.6;
                    bridgeLamp.intensity = 1.2;
                } else {
                    host.renderer.setClearColor(0x070d1a, 1);
                    host.renderer.toneMappingExposure = 1.04;
                    hemiLight.color.setHex(0x4c6b9e);
                    hemiLight.groundColor.setHex(0x131d2e);
                    hemiLight.intensity = 0.54;
                    sunLight.color.setHex(0x7aa2e3);
                    sunLight.intensity = 0.58;
                    sunLight.position.set(12.0, 18.0, -10.5);
                    plazaLamp.intensity = 3.2;
                    bridgeLamp.intensity = 2.6;
                }
            };
            syncMoodLighting();

            const sharedMat = new T.MeshLambertMaterial({ vertexColors: true });
            const mesher = createVoxelTerrainAndWaterMesher(sharedMat);
            scene.add(mesher.terrainMesh, mesher.waterMesh);

            const shadowBaseGeo = new T.PlaneGeometry(WORLD_W - 0.35, WORLD_D - 0.35);
            shadowBaseGeo.rotateX(-Math.PI * 0.5);
            const shadowBaseMat = new T.MeshBasicMaterial({ color: 0x05070c, transparent: true, opacity: 0.32, depthWrite: false });
            const shadowBaseMesh = new T.Mesh(shadowBaseGeo, shadowBaseMat);
            shadowBaseMesh.position.set(0.25, BASE_TIER * STEP_Y - 0.04, 0.25);
            scene.add(shadowBaseMesh);

            const worldRoot = new T.Group();
            const lanternGroup = new T.Group();
            const fireGroup = new T.Group();
            scene.add(worldRoot, lanternGroup, fireGroup);

            const brushReticleGeo = buildVoxelReticleGeometry(15, 0.17);
            const brushReticleMat = new T.MeshBasicMaterial({ color: 0x38bdf8, vertexColors: true, transparent: true, opacity: 0.88 });
            const brushReticleMesh = new T.Mesh(brushReticleGeo, brushReticleMat);
            brushReticleMesh.visible = false;
            scene.add(brushReticleMesh);

            const selectReticleGeo = buildVoxelReticleGeometry(9, 0.095);
            const selectReticleMat = new T.MeshBasicMaterial({ color: 0xfbbf24, vertexColors: true, transparent: true, opacity: 0.95 });
            const selectReticleMesh = new T.Mesh(selectReticleGeo, selectReticleMat);
            selectReticleMesh.visible = false;
            scene.add(selectReticleMesh);

            const particleGeo = getVoxelParticleGeometry();
            const fxList: Array<{ mesh: T.Mesh; mat: T.MeshBasicMaterial; vx: number; vy: number; vz: number; grav: number; life: number; maxLife: number }> = [];

            const spawnParticle = (x: number, y: number, z: number, vx: number, vy: number, vz: number, hex: number, scale = 1, life = 0.5, grav = 13) => {
                if (fxList.length >= 140) return;
                const mat = new T.MeshBasicMaterial({ color: hex, vertexColors: true, transparent: true, opacity: 0.94 });
                const mesh = new T.Mesh(particleGeo, mat);
                mesh.position.set(x, y, z);
                mesh.scale.setScalar(scale);
                scene.add(mesh);
                fxList.push({ mesh, mat, vx, vy, vz, grav, life, maxLife: life });
            };

            ctx.effect(ancientRealmsEvents.lightningStrike, ({ x, y, z }) => {
                let cx = x;
                let cz = z;
                for (let s = 0; s < 11; s++) {
                    cx = lerp(cx, x, 0.25) + ((s & 1) === 0 ? 0.22 : -0.22);
                    cz = lerp(cz, z, 0.25) + ((s & 2) === 0 ? 0.18 : -0.18);
                    spawnParticle(cx, y + 0.25 + s * 0.52, cz, 0, 0, 0, s % 2 === 0 ? 0xfef08a : 0x7dd3fc, 2.0 - s * 0.08, 0.22, 0);
                }
                for (let k = 0; k < 14; k++) {
                    const ang = (k / 14) * Math.PI * 2;
                    spawnParticle(x, y + 0.3, z, Math.cos(ang) * 2.8, 3.4, Math.sin(ang) * 2.8, k % 2 === 0 ? 0xfde047 : 0xf97316, 1.1, 0.52, 13.5);
                }
            });

            ctx.effect(ancientRealmsEvents.cultureSwapped, ({ civ }) => {
                const pal = CIV_VOXEL_PALETTES[civ];
                for (let k = 0; k < 18; k++) {
                    const ang = (k / 18) * Math.PI * 2;
                    spawnParticle(WONDER_POS.x + Math.cos(ang) * 1.8, 0.8, WONDER_POS.z + Math.sin(ang) * 1.6, Math.cos(ang) * 2.4, 3.5, Math.sin(ang) * 2.2, k % 2 === 0 ? pal.gold : pal.tunicB, 1.05, 0.68, 11);
                }
            });

            ctx.effect(ancientRealmsEvents.heroBorn, ({ x, z }) => {
                const y = sampleSteppedGroundY(state, x, z);
                for (let k = 0; k < 16; k++) {
                    const ang = (k / 16) * Math.PI * 2;
                    spawnParticle(x, y + 0.4, z, Math.cos(ang) * 1.8, 3.6 + (k % 2), Math.sin(ang) * 1.8, 0xfde047, 1.0, 0.65, 11);
                }
            });

            interface CitizenRig {
                root: T.Group;
                head: T.Mesh;
                torso: T.Mesh;
                lLeg: T.Mesh;
                rLeg: T.Mesh;
                lArm: T.Mesh;
                rArmTool: T.Mesh;
                rArmPlain: T.Mesh;
                halo: T.Mesh;
                cWood: T.Mesh;
                cStone: T.Mesh;
                cCrop: T.Mesh;
                cWater: T.Mesh;
                smoothY: number;
                gen: number;
            }

            const citizenRigs = new Map<number, CitizenRig>();
            const buildingMap = new Map<number, { group: T.Group; main: T.Mesh; wheel?: T.Mesh; key: string }>();
            const floraMap = new Map<number, { mesh: T.Mesh; key: string }>();
            const boatMap = new Map<number, { mesh: T.Mesh; gen: number }>();
            const fishMap = new Map<number, T.Mesh>();
            const firePool: T.Mesh[] = [];
            let lanternGen = -1;

            const resolveBldGeo = (civ: CivId, kind: number, stage: number, progress: number) => {
                if (kind === 1) return getHouseVoxelGeometry(civ, stage);
                if (kind === 2) return getFarmVoxelGeometry(civ);
                if (kind === 3) return getGranaryVoxelGeometry(civ);
                if (kind === 4) return getQuarryVoxelGeometry(civ);
                if (kind === 5) return getBridgeVoxelGeometry(civ);
                if (kind === 6) return getWaterwheelVoxelGeometries(civ).mill;
                if (kind === 7) return getAltarVoxelGeometry(civ);
                if (kind === 8) return getWatchtowerVoxelGeometry(civ);
                return getWonderVoxelGeometry(civ, progress);
            };

            const inspectAnchor: WorldAnchorPoint = { x: 0, y: 1.5, z: 0 };
            const bubbleAnchorA: WorldAnchorPoint = { x: 0, y: 1.5, z: 0 };
            const bubbleAnchorB: WorldAnchorPoint = { x: 0, y: 1.5, z: 0 };
            const worldHud = { selFound: false, bubbleA: '', bubbleB: '' };

            // Pointer Raycasting & Orbit / Brush Input
            const raycaster = new T.Raycaster();
            const ndc = new T.Vector2();
            const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), -0.25);
            const hitVec = new T.Vector3();
            let pointerDown = false;
            let orbitDragging = false;
            let lastPtrX = 0;
            let lastPtrY = 0;
            let hoverWorld = { x: 0, z: 0, ok: false };

            const raycast = (cx: number, cy: number) => {
                const rect = canvas.getBoundingClientRect();
                if (rect.width < 4 || rect.height < 4) return { x: 0, z: 0, ok: false };
                ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
                ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
                raycaster.setFromCamera(ndc, camera);
                const hits = raycaster.intersectObject(mesher.terrainMesh, false);
                if (hits.length > 0) return { x: hits[0].point.x, z: hits[0].point.z, ok: true };
                if (raycaster.ray.intersectPlane(groundPlane, hitVec)) {
                    if (Math.abs(hitVec.x) <= WORLD_W * 0.5 && Math.abs(hitVec.z) <= WORLD_D * 0.5) {
                        return { x: hitVec.x, z: hitVec.z, ok: true };
                    }
                }
                return { x: 0, z: 0, ok: false };
            };

            canvas.addEventListener('contextmenu', (e) => e.preventDefault());

            canvas.addEventListener('pointerdown', (e) => {
                if (state.heroModalOpen || state.chronicleModalOpen) return;
                if (e.button === 2 || e.button === 1 || (e.button === 0 && e.altKey)) {
                    orbitDragging = true;
                    lastPtrX = e.clientX;
                    lastPtrY = e.clientY;
                    try { canvas.setPointerCapture?.(e.pointerId); } catch {}
                    return;
                }
                if (e.button !== 0) return;
                const hit = raycast(e.clientX, e.clientY);
                if (!hit.ok) return;

                // Click citizen to inspect when not firing bolt or summoning
                if (state.activeBrush !== 'bolt' && state.activeBrush !== 'spawn') {
                    let bestUid = 0;
                    let bestD = 0.92;
                    for (const c of state.citizens) {
                        const d = Math.hypot(c.x - hit.x, c.z - hit.z);
                        if (d < bestD) { bestD = d; bestUid = c.uid; }
                    }
                    if (bestUid > 0) {
                        ctx.commands.dispatch({ source: 'canvas', op: 'realms.selectCitizen', args: { uid: bestUid } });
                        return;
                    }
                }

                pointerDown = true;
                lastPtrX = e.clientX;
                lastPtrY = e.clientY;
                hoverWorld = hit;
                try { canvas.setPointerCapture?.(e.pointerId); } catch {}

                ctx.commands.dispatch({
                    source: 'canvas',
                    op: 'realms.applyBrush',
                    args: { brush: state.activeBrush, x: hit.x, z: hit.z, dt: 0.14 },
                });
                if (state.activeBrush === 'bolt' || state.activeBrush === 'bloom' || state.activeBrush === 'spawn') {
                    pointerDown = false;
                }
            });

            canvas.addEventListener('pointermove', (e) => {
                if (orbitDragging) {
                    const dx = e.clientX - lastPtrX;
                    const dy = e.clientY - lastPtrY;
                    lastPtrX = e.clientX;
                    lastPtrY = e.clientY;
                    targetYaw = clamp(targetYaw - dx * 0.0075, -1.2, 1.45);
                    targetPitch = clamp(targetPitch + dy * 0.0055, 0.42, 0.98);
                    return;
                }
                const hit = raycast(e.clientX, e.clientY);
                if (pointerDown && hit.ok && state.activeBrush === 'wind') {
                    ctx.commands.dispatch({
                        source: 'canvas',
                        op: 'realms.applyBrush',
                        args: { brush: 'wind', x: hit.x, z: hit.z, dt: 0.05, dx: hit.x - hoverWorld.x, dz: hit.z - hoverWorld.z },
                    });
                }
                hoverWorld = hit;
                brushReticleMesh.visible = hit.ok && !state.heroModalOpen && !state.chronicleModalOpen;
                if (hit.ok) {
                    const sx = Math.round(hit.x / (CELL * 0.5)) * (CELL * 0.5);
                    const sz = Math.round(hit.z / (CELL * 0.5)) * (CELL * 0.5);
                    brushReticleMesh.position.set(sx, sampleSteppedGroundY(state, sx, sz) + 0.03, sz);
                    const rad = state.activeBrush === 'rain' || state.activeBrush === 'bloom' ? 1.85 : 1.22;
                    brushReticleMesh.scale.set(rad, 1, rad);
                }
            });

            window.addEventListener('pointerup', () => { pointerDown = false; orbitDragging = false; }, { passive: true });
            canvas.addEventListener('wheel', (e) => {
                e.preventDefault();
                targetZoom = clamp(targetZoom * (e.deltaY < 0 ? 1.12 : 0.9), 0.70, 1.95);
            }, { passive: false });

            const onResize = () => {
                viewW = Math.max(320, container.clientWidth || window.innerWidth);
                viewH = Math.max(240, container.clientHeight || window.innerHeight);
                host.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                host.renderer.setSize(viewW, viewH, false);
                updateCameraPose();
                host.resize(viewW, viewH);
            };
            onResize();
            const ro = new ResizeObserver(onResize);
            ro.observe(container);

            window.addEventListener('keydown', (e) => {
                const map: Record<string, string> = { '1': 'rain', '2': 'raise', '3': 'carve', '4': 'bolt', '5': 'wind', '6': 'bloom', '7': 'spawn' };
                if (map[e.key]) {
                    ctx.commands.dispatch({ source: 'kbd', op: 'realms.selectBrush', args: { brush: map[e.key] } });
                }
            });

            ctx.system(
                defineSystem({
                    name: 'ancient-realms.ScenePreRenderSystem',
                    phase: SystemPhase.PRE_RENDER,
                    priority: -125,
                    run({ dt }) {
                        if (pointerDown && hoverWorld.ok && (state.activeBrush === 'rain' || state.activeBrush === 'raise' || state.activeBrush === 'carve')) {
                            ctx.commands.dispatch({
                                source: 'canvas-hold',
                                op: 'realms.applyBrush',
                                args: { brush: state.activeBrush, x: hoverWorld.x, z: hoverWorld.z, dt },
                            });
                            if (state.activeBrush === 'rain') {
                                spawnParticle(hoverWorld.x + (state.tick % 3 - 1) * 0.8, 4.2, hoverWorld.z, 0, -9, 0, 0x38bdf8, 0.75, 0.45, 4);
                            }
                        }

                        syncMoodLighting();
                        const civ = state.activeCiv;
                        const pal = CIV_VOXEL_PALETTES[civ];
                        const gen = state.swapGeneration;

                        if (lanternGen !== gen) {
                            lanternGen = gen;
                            while (lanternGroup.children.length > 0) lanternGroup.remove(lanternGroup.children[0]);
                            const lGeo = getLanternVoxelGeometry(civ);
                            for (const [lx, lz] of LANTERN_COORDS) {
                                const m = new T.Mesh(lGeo, sharedMat);
                                m.position.set(lx, sampleSteppedGroundY(state, lx, lz), lz);
                                m.castShadow = true;
                                lanternGroup.add(m);
                            }
                        }

                        if (state.terrainDirty) mesher.rebuildTerrain(state, pal);
                        if (state.waterDirty) mesher.rebuildWater(state, pal);

                        // Follow Citizen or Smooth Orbit Damping
                        const followed = state.followCitizenUid ? state.citizens.find((c) => c.uid === state.followCitizenUid) : null;
                        const desiredX = followed ? followed.x : defaultTarget.x;
                        const desiredZ = followed ? followed.z : defaultTarget.z;
                        camTarget.x = lerp(camTarget.x, desiredX, Math.min(1, dt * 6));
                        camTarget.z = lerp(camTarget.z, desiredZ, Math.min(1, dt * 6));
                        camZoom = lerp(camZoom, targetZoom, Math.min(1, dt * 11));
                        camYaw = lerp(camYaw, targetYaw, Math.min(1, dt * 11));
                        camPitch = lerp(camPitch, targetPitch, Math.min(1, dt * 11));
                        updateCameraPose();

                        // Sync Citizens & WorldAnchors
                        const activeUidSet = new Set<number>();
                        let selFound = false;
                        const selRef =
                            state.selectedCitizenUid !== null
                                ? state.citizens.find((item) => item.uid === state.selectedCitizenUid) ?? null
                                : null;
                        const bubbleCandidates: Array<{ x: number; y: number; z: number; text: string }> = [];

                        for (const c of state.citizens) {
                            activeUidSet.add(c.uid);
                            const skinHex = SKIN_HEX[c.skinToneIdx % SKIN_HEX.length];
                            const geos = getCitizenVoxelGeometries(civ, c.role, skinHex);
                            let rig = citizenRigs.get(c.uid);
                            if (!rig) {
                                const root = new T.Group();
                                root.name = `Citizen_${c.uid}`;
                                const lLeg = new T.Mesh(geos.limb, sharedMat); lLeg.position.set(-0.074, 0.20, 0); lLeg.castShadow = true;
                                const rLeg = new T.Mesh(geos.limb, sharedMat); rLeg.position.set(0.074, 0.20, 0); rLeg.castShadow = true;
                                const torso = new T.Mesh(geos.torso, sharedMat); torso.position.set(0, 0.205, 0); torso.castShadow = true;
                                const head = new T.Mesh(geos.head, sharedMat); head.position.set(0, 0.545, 0); head.castShadow = true;
                                const lArm = new T.Mesh(geos.limb, sharedMat); lArm.position.set(-0.195, 0.49, 0); lArm.castShadow = true;
                                const rArmTool = new T.Mesh(geos.toolArm, sharedMat); rArmTool.position.set(0.18, 0.49, 0); rArmTool.castShadow = true;
                                const rArmPlain = new T.Mesh(geos.limb, sharedMat); rArmPlain.position.set(0.195, 0.49, 0); rArmPlain.visible = false;
                                const halo = new T.Mesh(geos.heroHalo, sharedMat); halo.position.set(0, 1.06, 0); halo.visible = c.isChosenHero;
                                const cWood = new T.Mesh(getCargoVoxelGeometry('wood'), sharedMat); cWood.position.set(0, 0.44, 0.20); cWood.visible = false;
                                const cStone = new T.Mesh(getCargoVoxelGeometry('stone'), sharedMat); cStone.position.set(0, 0.44, 0.20); cStone.visible = false;
                                const cCrop = new T.Mesh(getCargoVoxelGeometry('crop'), sharedMat); cCrop.position.set(0, 0.44, 0.20); cCrop.visible = false;
                                const cWater = new T.Mesh(getCargoVoxelGeometry('water'), sharedMat); cWater.position.set(0, 0.42, 0.21); cWater.visible = false;
                                root.add(lLeg, rLeg, torso, head, lArm, rArmTool, rArmPlain, halo, cWood, cStone, cCrop, cWater);
                                worldRoot.add(root);
                                rig = { root, head, torso, lLeg, rLeg, lArm, rArmTool, rArmPlain, halo, cWood, cStone, cCrop, cWater, smoothY: c.y, gen };
                                citizenRigs.set(c.uid, rig);
                            } else if (rig.gen !== gen) {
                                rig.gen = gen;
                                rig.head.geometry = geos.head;
                                rig.torso.geometry = geos.torso;
                            }

                            rig.halo.visible = c.isChosenHero;
                            if (c.isChosenHero) rig.halo.rotation.y = state.simClock * 2.2;

                            rig.smoothY = lerp(rig.smoothY, c.y, Math.min(1, dt * 18));
                            const moving = c.taskState === 0 || c.taskState === 2 || c.taskState >= 5;
                            const hop = moving ? Math.abs(Math.sin(c.stepPhase)) * 0.062 : 0;
                            rig.root.position.set(c.x, rig.smoothY + hop, c.z);
                            rig.root.rotation.y = c.yaw;

                            const swing = moving ? Math.sin(c.stepPhase) * 0.58 : 0;
                            rig.lLeg.rotation.x = swing;
                            rig.rLeg.rotation.x = -swing;
                            const carrying = c.carryKind !== 0;
                            rig.rArmTool.visible = !carrying;
                            rig.rArmPlain.visible = carrying;
                            if (carrying) {
                                rig.lArm.rotation.x = -0.92;
                                rig.rArmPlain.rotation.x = -0.92;
                            } else if (c.taskState === 1 || c.taskState === 3 || c.taskState === 4) {
                                rig.lArm.rotation.x = -0.32;
                                rig.rArmTool.rotation.x = -0.58 + Math.sin(c.workSwing) * 0.82;
                            } else {
                                rig.lArm.rotation.x = -swing * 0.72;
                                rig.rArmTool.rotation.x = swing * 0.72;
                            }
                            rig.cWood.visible = c.carryKind === 1;
                            rig.cStone.visible = c.carryKind === 2;
                            rig.cCrop.visible = c.carryKind === 3;
                            rig.cWater.visible = c.carryKind === 4;

                            if (state.selectedCitizenUid === c.uid) {
                                selFound = true;
                                selectReticleMesh.visible = true;
                                selectReticleMesh.position.set(c.x, rig.smoothY + 0.02, c.z);
                                inspectAnchor.x = c.x;
                                inspectAnchor.y = rig.smoothY + 1.32;
                                inspectAnchor.z = c.z;
                            } else if (c.bubbleTimer > 0 && c.bubbleText && bubbleCandidates.length < 2) {
                                const tooCloseToSel =
                                    selRef !== null && Math.hypot(c.x - selRef.x, c.z - selRef.z) < 2.6;
                                const tooCloseToA =
                                    bubbleCandidates.length === 1 &&
                                    Math.hypot(c.x - bubbleCandidates[0].x, c.z - bubbleCandidates[0].z) < 2.4;
                                if (!tooCloseToSel && !tooCloseToA) {
                                    bubbleCandidates.push({
                                        x: c.x,
                                        y: rig.smoothY + 1.25,
                                        z: c.z,
                                        text: c.bubbleText,
                                    });
                                }
                            }
                        }
                        for (const [uid, rig] of citizenRigs) {
                            if (!activeUidSet.has(uid)) {
                                worldRoot.remove(rig.root);
                                citizenRigs.delete(uid);
                            }
                        }
                        if (!selFound) selectReticleMesh.visible = false;
                        worldHud.selFound = selFound;
                        worldHud.bubbleA = bubbleCandidates[0]?.text ?? '';
                        worldHud.bubbleB = bubbleCandidates[1]?.text ?? '';
                        if (bubbleCandidates[0]) {
                            bubbleAnchorA.x = bubbleCandidates[0].x;
                            bubbleAnchorA.y = bubbleCandidates[0].y;
                            bubbleAnchorA.z = bubbleCandidates[0].z;
                        }
                        if (bubbleCandidates[1]) {
                            bubbleAnchorB.x = bubbleCandidates[1].x;
                            bubbleAnchorB.y = bubbleCandidates[1].y;
                            bubbleAnchorB.z = bubbleCandidates[1].z;
                        }

                        // Buildings
                        const bldUids = new Set<number>();
                        for (const b of state.buildings) {
                            bldUids.add(b.uid);
                            const course = b.kind === 0 ? (b.progress >= 100 ? WONDER_MAX_VOXEL_Y : Math.max(4, Math.round((b.progress / 100) * WONDER_MAX_VOXEL_Y))) : b.stage;
                            const key = `${gen}_${b.kind}_${course}`;
                            let entry = buildingMap.get(b.uid);
                            if (!entry) {
                                const group = new T.Group();
                                group.name = `Building_${b.kind}_${b.slot}`;
                                const main = new T.Mesh(resolveBldGeo(civ, b.kind, Math.max(b.kind >= 5 ? 1 : 0, b.stage), b.progress), sharedMat);
                                main.castShadow = true; main.receiveShadow = true;
                                group.add(main);
                                let wheel: T.Mesh | undefined;
                                if (b.kind === 6) {
                                    wheel = new T.Mesh(getWaterwheelVoxelGeometries(civ).wheel, sharedMat);
                                    wheel.position.set(0.68, 0.36, 0);
                                    wheel.castShadow = true;
                                    group.add(wheel);
                                }
                                worldRoot.add(group);
                                entry = { group, main, wheel, key };
                                buildingMap.set(b.uid, entry);
                            } else if (entry.key !== key) {
                                entry.key = key;
                                entry.main.geometry = resolveBldGeo(civ, b.kind, Math.max(b.kind >= 5 ? 1 : 0, b.stage), b.progress);
                                if (b.kind === 6 && entry.wheel) entry.wheel.geometry = getWaterwheelVoxelGeometries(civ).wheel;
                            }
                            const baseY = b.kind === 5 ? STEP_Y * 0.65 : sampleSteppedGroundY(state, b.x, b.z);
                            entry.group.position.set(b.x, baseY, b.z);
                            const pop = b.popBounce < 1 ? 1 + Math.sin(b.popBounce * Math.PI) * 0.1 : 1;
                            entry.group.scale.set(1, pop, 1);
                            if (entry.wheel) {
                                entry.wheel.rotation.x = -state.simClock * (state.windTimer > 0 ? 3.2 : 1.9);
                            }
                        }
                        for (const [uid, ent] of buildingMap) {
                            if (!bldUids.has(uid)) { worldRoot.remove(ent.group); buildingMap.delete(uid); }
                        }

                        // Flora, Boats, Fish & Flames
                        const flUids = new Set<number>();
                        for (const fl of state.flora) {
                            flUids.add(fl.uid);
                            const key = `${gen}_${fl.variant}`;
                            const getFGeo = () => (fl.variant === 3 ? getReedVoxelGeometry(civ) : fl.variant === 2 ? getSaplingVoxelGeometry(civ) : getTreeVoxelGeometry(civ, fl.variant));
                            let entry = floraMap.get(fl.uid);
                            if (!entry) {
                                const mesh = new T.Mesh(getFGeo(), sharedMat);
                                mesh.castShadow = fl.variant !== 3; mesh.receiveShadow = true;
                                worldRoot.add(mesh);
                                entry = { mesh, key };
                                floraMap.set(fl.uid, entry);
                            } else if (entry.key !== key) {
                                entry.key = key;
                                entry.mesh.geometry = getFGeo();
                            }
                            entry.mesh.position.set(fl.x, sampleSteppedGroundY(state, fl.x, fl.z), fl.z);
                            entry.mesh.rotation.y = fl.yaw;
                            const windTilt = (state.windTimer > 0 ? 0.14 : 0.04) * Math.sin(state.simClock * 3.2 + fl.z);
                            entry.mesh.rotation.z = fl.chopShake > 0 ? Math.sin(state.simClock * 38) * 0.14 * fl.chopShake : windTilt;
                            entry.mesh.scale.setScalar(fl.scale);
                        }
                        for (const [uid, ent] of floraMap) {
                            if (!flUids.has(uid)) { worldRoot.remove(ent.mesh); floraMap.delete(uid); }
                        }

                        for (const bt of state.boats) {
                            let ent = boatMap.get(bt.uid);
                            if (!ent) {
                                const mesh = new T.Mesh(getBoatVoxelGeometry(civ), sharedMat);
                                mesh.castShadow = true;
                                worldRoot.add(mesh);
                                ent = { mesh, gen };
                                boatMap.set(bt.uid, ent);
                            } else if (ent.gen !== gen) {
                                ent.gen = gen;
                                ent.mesh.geometry = getBoatVoxelGeometry(civ);
                            }
                            ent.mesh.position.set(bt.x, bt.y, bt.z);
                            ent.mesh.rotation.y = bt.yaw;
                        }

                        for (const fs of state.fish) {
                            let mesh = fishMap.get(fs.uid);
                            if (!mesh) {
                                mesh = new T.Mesh(getFishVoxelGeometry(fs.variant), sharedMat);
                                worldRoot.add(mesh);
                                fishMap.set(fs.uid, mesh);
                            }
                            mesh.position.set(fs.x, fs.y, fs.z);
                            mesh.rotation.y = fs.yaw;
                        }

                        let usedFlames = 0;
                        if (state.activeFireCount > 0) {
                            const ff = Math.floor(state.simClock * 10) % 3;
                            for (let gy = 1; gy < GH - 1 && usedFlames < 28; gy++) {
                                for (let gx = 1; gx < GW - 1 && usedFlames < 28; gx++) {
                                    const fi = state.Fire[gy * GW + gx];
                                    if (fi <= 0.1) continue;
                                    let fm = firePool[usedFlames];
                                    if (!fm) {
                                        fm = new T.Mesh(getFlameVoxelGeometry(0), sharedMat);
                                        fireGroup.add(fm);
                                        firePool.push(fm);
                                    }
                                    fm.visible = true;
                                    fm.geometry = getFlameVoxelGeometry((ff + gx + gy) % 3);
                                    const w = cellCenterToWorld(gx, gy);
                                    fm.position.set(w.wx, state.tierGrid[gy * GW + gx] * STEP_Y, w.wz);
                                    fm.scale.setScalar(0.75 + fi * 0.45);
                                    usedFlames++;
                                }
                            }
                        }
                        for (let i = usedFlames; i < firePool.length; i++) firePool[i].visible = false;

                        for (let i = fxList.length - 1; i >= 0; i--) {
                            const fx = fxList[i];
                            fx.vy -= fx.grav * dt;
                            fx.mesh.position.x += fx.vx * dt;
                            fx.mesh.position.y += fx.vy * dt;
                            fx.mesh.position.z += fx.vz * dt;
                            fx.life -= dt;
                            fx.mat.opacity = clamp(fx.life / fx.maxLife, 0, 1) * 0.94;
                            if (fx.life <= 0) {
                                scene.remove(fx.mesh);
                                fx.mat.dispose();
                                fxList.splice(i, 1);
                            }
                        }
                    },
                }),
            );

            ctx.system(
                defineSystem({
                    name: 'ancient-realms.SceneRenderSystem',
                    phase: SystemPhase.RENDER,
                    run({ dt }) {
                        host.renderFrame(state.simClock, dt);
                    },
                }),
            );

            ctx.provide(ANCIENT_REALMS_SCENE, {
                container,
                stage: { host, scene, camera, renderer: host.renderer },
                inspectAnchor,
                bubbleAnchorA,
                bubbleAnchorB,
                worldHud,
                zoomCamera(deltaStep) {
                    targetZoom = clamp(targetZoom * (deltaStep > 0 ? 1.22 : 0.82), 0.70, 1.95);
                },
                resetCamera() {
                    targetZoom = 1.0;
                    targetYaw = 0.43;
                    targetPitch = 0.65;
                    state.followCitizenUid = null;
                },
            });
        },
    });
}
