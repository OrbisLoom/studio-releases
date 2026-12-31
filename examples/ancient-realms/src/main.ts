import {
  createAudioPlugin,
  createGame,
  createProceduralRigActorPlugin,
  definePlugin,
  localStore,
  SAVE,
  SaveRegistry,
  type Game,
} from '@orbisloom/vertecs';
import { createActorRuntimePlugin } from '@orbisloom/vertecs/actor';
import { createStylizedVoicePlugin } from '@orbisloom/vertecs/audio/stylized';
import { createAncientRealmsAudioPlugin } from './audio/audioBridge';
import {
  ANCIENT_REALMS_STATE,
  CIV_META,
  createAncientRealmsDomainPlugin,
  type AncientRealmsHandoffPayload,
} from './domain';
import { GOD_POWERS, REALM_BALANCE } from './domains/realms/defs';
import { ANCIENT_REALMS_SCENE, createAncientRealmsScenePlugin } from './presentation/scenePlugin';
import { createAncientRealmsUiPlugin } from './ui/hudPlugin';

const STORAGE_KEY = 'ancient-realms.save.v1';

function decodeHandoffParam(raw: string | null): AncientRealmsHandoffPayload | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as AncientRealmsHandoffPayload;
    if (!parsed || parsed.v !== 1 || typeof parsed.c !== 'string' || !CIV_META[parsed.c]) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function bootstrapAncientRealms(): Promise<Game> {
  const container = document.getElementById('app') ?? document.body;

  const q = new URLSearchParams(window.location.search);
  const autostart = q.get('autostart') === '1' || q.get('play') === '1';
  const seedParam = Number(q.get('seed'));
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : 0x20261231;
  const initialHandoff = decodeHandoffParam(q.get('handoff'));

  if (initialHandoff && window.history?.replaceState) {
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('handoff');
      window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch {
      // ignore inside restricted iframe origins
    }
  }

  const savePlugin = definePlugin('ancient-realms.save', (ctx) => {
    ctx.provide(SAVE, new SaveRegistry(STORAGE_KEY, localStore, 10));
  });

  const game = createGame({
    timestep: 'fixed',
    fixedDt: 1 / 60,
    plugins: [
      savePlugin,
      createAudioPlugin(),
      createActorRuntimePlugin(),
      createStylizedVoicePlugin(),
      createProceduralRigActorPlugin(),
      createAncientRealmsDomainPlugin({
        seed,
        autostart,
        initialHandoff,
      }),
      createAncientRealmsAudioPlugin(),
      createAncientRealmsScenePlugin({ container }),
      createAncientRealmsUiPlugin(),
    ],
  });

  // OrbisLoom Studio Live DevTools Probe (0 bytes in production builds):
  // Connects over /ws/devtools for Domain Atlas live sliders, CommandBus dispatch,
  // 3D Stage viewport capture, and spatial @AI raycast picking.
  if (import.meta.env.DEV) {
    void Promise.all([import('@orbisloom/vertecs/devtools'), import('three')]).then(
      ([{ connectOrbisStudio }, THREE_MOD]) => {
        const sceneHandle = game.require(ANCIENT_REALMS_SCENE);
        const raycaster = new THREE_MOD.Raycaster();
        const ndc = new THREE_MOD.Vector2();
        const dir = new THREE_MOD.Vector3();
        game.use(
          connectOrbisStudio({
            appName: '@orbisloom/example-ancient-realms',
            tables: {
              REALM_BALANCE,
              GOD_POWERS,
            },
            captureFrameDataUrl: () => {
              try {
                return sceneHandle.stage.renderer.domElement.toDataURL('image/png');
              } catch {
                return null;
              }
            },
            pick3DAtPoint: (normX, normY) => {
              ndc.set(normX * 2 - 1, -(normY * 2 - 1));
              const cam = sceneHandle.stage.camera;
              raycaster.setFromCamera(ndc, cam);
              const hit = raycaster
                .intersectObjects(sceneHandle.stage.scene.children, true)
                .find((h) => h.object.visible);
              if (!hit) return null;
              cam.getWorldDirection(dir);
              return {
                meshName: hit.object.name || undefined,
                label: hit.object.name || 'Voxel Settlement Entity',
                hitWorld: [
                  Number(hit.point.x.toFixed(2)),
                  Number(hit.point.y.toFixed(2)),
                  Number(hit.point.z.toFixed(2)),
                ],
                cameraPose: {
                  position: [
                    Number(cam.position.x.toFixed(2)),
                    Number(cam.position.y.toFixed(2)),
                    Number(cam.position.z.toFixed(2)),
                  ],
                  target: [
                    Number((cam.position.x + dir.x * 8).toFixed(2)),
                    Number((cam.position.y + dir.y * 8).toFixed(2)),
                    Number((cam.position.z + dir.z * 8).toFixed(2)),
                  ],
                  fov: 45,
                },
              };
            },
          }),
        );
      },
    );
  }

  let lastTs = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
    lastTs = now;
    game.step(dt);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  (window as unknown as Record<string, unknown>).__ANCIENT_REALMS__ = {
    game,
    state: () => game.require(ANCIENT_REALMS_STATE),
    scene: () => game.require(ANCIENT_REALMS_SCENE),
    tables: { REALM_BALANCE, GOD_POWERS },
    dispatch: (op: string, args: Record<string, unknown> = {}, source = 'debug') =>
      game.commands.dispatch({ source, op, args }),
  };

  return game;
}

void bootstrapAncientRealms();
