import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type * as EsbuildTypes from 'esbuild';
import {
  derivePluginSlotFromPath,
  type CompiledScriptResult,
} from '@orbisloom/studio-protocol';

let cachedEsbuild: typeof EsbuildTypes | null | undefined;
async function loadEsbuild(): Promise<typeof EsbuildTypes | null> {
  if (cachedEsbuild !== undefined) return cachedEsbuild;
  try {
    cachedEsbuild = await import('esbuild');
  } catch {
    cachedEsbuild = null;
  }
  return cachedEsbuild;
}

export interface CompileScriptOptions {
  /** Active project root directory — enables multi-file relative TS/TSX bundling (`./*`, `../domains/*`) */
  projectRoot?: string;
}

/**
 * Compiles single-file OR multi-file TS/TSX game scripts/plugins in <30ms using native esbuild.
 * - Resolves relative imports (`./*`, `../*`) inside `projectRoot` into one self-contained ESM bundle.
 * - Rewrites `@orbisloom/vertecs` / `vertecs` and `three` imports to `globalThis.__ORBIS_RUNTIME__`
 *   so the running Studio viewport can hot-swap plugins via `game.swap()` with zero reload.
 */
export async function compileStudioScript(
  relPath: string,
  source: string,
  opts: CompileScriptOptions = {},
): Promise<CompiledScriptResult> {
  const start = performance.now();
  try {
    const esbuild = await loadEsbuild();
    if (!esbuild) {
      return {
        ok: false,
        path: relPath,
        durationMs: Math.round((performance.now() - start) * 10) / 10,
        error:
          'TypeScript slot compilation requires optional dependency "esbuild". Use the Desktop installer or install esbuild to enable live TS compilation.',
      };
    }
    const runtimeShimPlugin: EsbuildTypes.Plugin = {
      name: 'orbis-runtime-shim',
      setup(build) {
        build.onResolve({ filter: /^(@orbisloom\/)?vertecs(\/.*)?$/ }, (args) => ({
          path: args.path,
          namespace: 'orbis-runtime',
        }));
        build.onResolve({ filter: /^three(\/.*)?$/ }, (args) => ({
          path: args.path,
          namespace: 'orbis-runtime',
        }));
        build.onLoad({ filter: /.*/, namespace: 'orbis-runtime' }, (args) => {
          if (args.path === 'three' || args.path.startsWith('three/')) {
            return {
              contents: `const T = globalThis.__ORBIS_RUNTIME__?.THREE;
export default T;
export const Vector3 = T?.Vector3;
export const Vector2 = T?.Vector2;
export const Quaternion = T?.Quaternion;
export const Euler = T?.Euler;
export const Color = T?.Color;
export const Group = T?.Group;
export const Mesh = T?.Mesh;
export const BoxGeometry = T?.BoxGeometry;
export const SphereGeometry = T?.SphereGeometry;
export const CylinderGeometry = T?.CylinderGeometry;
export const PlaneGeometry = T?.PlaneGeometry;
export const RingGeometry = T?.RingGeometry;
export const ConeGeometry = T?.ConeGeometry;
export const CircleGeometry = T?.CircleGeometry;
export const DodecahedronGeometry = T?.DodecahedronGeometry;
export const IcosahedronGeometry = T?.IcosahedronGeometry;
export const BufferGeometry = T?.BufferGeometry;
export const EdgesGeometry = T?.EdgesGeometry;
export const MeshStandardMaterial = T?.MeshStandardMaterial;
export const MeshToonMaterial = T?.MeshToonMaterial;
export const MeshLambertMaterial = T?.MeshLambertMaterial;
export const MeshBasicMaterial = T?.MeshBasicMaterial;
export const LineBasicMaterial = T?.LineBasicMaterial;
export const ShaderMaterial = T?.ShaderMaterial;
export const InstancedMesh = T?.InstancedMesh;
export const Line = T?.Line;
export const LineSegments = T?.LineSegments;
export const Object3D = T?.Object3D;
export const Raycaster = T?.Raycaster;
export const Box3 = T?.Box3;
export const MathUtils = T?.MathUtils;
export const HemisphereLight = T?.HemisphereLight;
export const DirectionalLight = T?.DirectionalLight;
export const AmbientLight = T?.AmbientLight;
export const PointLight = T?.PointLight;
export const SpotLight = T?.SpotLight;
export const BackSide = T?.BackSide;
export const FrontSide = T?.FrontSide;
export const DoubleSide = T?.DoubleSide;
export const Fog = T?.Fog;
export const FogExp2 = T?.FogExp2;
export const TextureLoader = T?.TextureLoader;
export const CanvasTexture = T?.CanvasTexture;
export const DataTexture = T?.DataTexture;
export const SRGBColorSpace = T?.SRGBColorSpace;
export const NoColorSpace = T?.NoColorSpace;
export const RepeatWrapping = T?.RepeatWrapping;
export const ClampToEdgeWrapping = T?.ClampToEdgeWrapping;
export const BufferAttribute = T?.BufferAttribute;
export const Float32BufferAttribute = T?.Float32BufferAttribute;
export const Matrix4 = T?.Matrix4;`,
              loader: 'js',
            };
          }
          return {
            contents: `const V = globalThis.__ORBIS_RUNTIME__?.vertecs;
export default V;
export const createGame = V?.createGame;
export const createWorld = V?.createWorld;
export const World = V?.World;
export const Game = V?.Game;
export const Phase = V?.Phase ?? V?.SystemPhase;
export const SystemPhase = V?.SystemPhase ?? V?.Phase;
export const definePlugin = V?.definePlugin;
export const defineComponent = V?.defineComponent;
export const defineSharedComponent = V?.defineSharedComponent ?? V?.defineComponent;
export const defineSystem = V?.defineSystem;
export const defineEffect = V?.defineEffect;
export const defineResource = V?.defineResource ?? V?.createResourceKey;
export const createResourceKey = V?.createResourceKey;
export const createSharedResourceKey = V?.createSharedResourceKey ?? V?.createResourceKey;
export const LeaseRegistry = V?.LeaseRegistry;
export const SaveRegistry = V?.SaveRegistry;
export const SAVE = V?.SAVE;
export const localStore = V?.localStore;
export const ensureSmoothOutlineNormals = V?.ensureSmoothOutlineNormals;
export const S = V?.S;
export const COMMAND_BUS = V?.COMMAND_BUS;
export const createEvents = V?.createEvents;
export const event = V?.event;
export const Vec3 = V?.Vec3;
export const Vec2 = V?.Vec2;`,
            loader: 'js',
          };
        });
      },
    };

    const loader: EsbuildTypes.Loader = relPath.endsWith('.tsx')
      ? 'tsx'
      : relPath.endsWith('.jsx')
        ? 'jsx'
        : relPath.endsWith('.js')
          ? 'js'
          : 'ts';

    const resolveDir = opts.projectRoot
      ? path.dirname(path.resolve(opts.projectRoot, relPath))
      : process.cwd();

    const result = await esbuild.build({
      stdin: {
        contents: source,
        resolveDir,
        sourcefile: path.basename(relPath),
        loader,
      },
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      write: false,
      sourcemap: 'inline',
      plugins: [runtimeShimPlugin],
    });

    const code = result.outputFiles?.[0]?.text ?? '';
    const hash = crypto.createHash('sha256').update(code).digest('hex').slice(0, 16);
    return {
      ok: true,
      path: relPath,
      code,
      hash,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      path: relPath,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface DiscoveredSlotScript {
  slot: string;
  relPath: string;
}

/**
 * Discover all independent hot-swappable plugin slot entrypoints under `scripts/plugins/*.ts`
 * (and legacy `scripts/worldPlugin.ts` if present).
 */
export async function discoverSlotScriptPaths(projectRoot: string): Promise<DiscoveredSlotScript[]> {
  const out: DiscoveredSlotScript[] = [];
  const seenSlots = new Set<string>();

  const pluginsDir = path.join(projectRoot, 'scripts', 'plugins');
  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(full);
      } else if (ent.isFile() && /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i.test(ent.name)) {
        const rel = path.relative(projectRoot, full).replace(/\\/g, '/');
        const slot = derivePluginSlotFromPath(rel);
        if (slot && !seenSlots.has(slot)) {
          seenSlots.add(slot);
          out.push({ slot, relPath: rel });
        }
      }
    }
  }
  await walk(pluginsDir);

  // Include legacy single-file entry if present
  const legacyPath = path.join(projectRoot, 'scripts', 'worldPlugin.ts');
  try {
    await fsp.access(legacyPath);
    if (!seenSlots.has('studio.userScript')) {
      seenSlots.add('studio.userScript');
      out.push({ slot: 'studio.userScript', relPath: 'scripts/worldPlugin.ts' });
    }
  } catch {
    // not present
  }

  return out.sort((a, b) => a.slot.localeCompare(b.slot));
}
