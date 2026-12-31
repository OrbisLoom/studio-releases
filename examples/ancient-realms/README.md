# Ancient Realms (`examples/ancient-realms`)

> **Official Flagship Example — Strict `@orbisloom/vertecs@0.3.2` + OrbisLoom Studio Companion Project**
>
> A self-contained, zero-external-asset 3D voxel civilization sandbox (Huaxia / Egypt / Greece / Babylon) with deterministic fixed-timestep ECS hydrology & citizen AI, procedural 3D voxel rendering, Quasi-DOM JSX HUD, and full OrbisLoom Studio live DevTools integration.

## 1. Run Standalone

```bash
cd examples/ancient-realms
npm install
npm run dev
# Open http://127.0.0.1:5178/?autostart=1
```

Run headless determinism & domain tests (zero browser / zero Three.js required):

```bash
npm test
npm run build
```

## 2. Open & Live-Tune in OrbisLoom Studio

1. Start OrbisLoom Studio (Desktop installer or `npx github:OrbisLoom/studio-releases`).
2. Attach this `examples/ancient-realms` folder as a Companion Project.
3. Start the game dev server (`npm run dev`, port `5178`):
   - **Domain Atlas**: Auto-discovers `REALM_BALANCE` and `GOD_POWERS` from `src/domains/realms/defs.ts` — drag any slider to live-patch the running 3D world over `/ws/devtools` in 0ms.
   - **CommandBus**: Dispatch deterministic commands (`realms.switchCiv`, `realms.applyBrush`, `realms.summonHero`, `realms.setTimeOfDay`) directly from Studio or MCP (`Claude Code` / `Codex`).
   - **Live 3D Stage & `@AI` Spatial Pins**: Click any voxel building or citizen in Studio to raycast world coordinates and drop a spatial annotation for your AI assistant.

## Architecture (Zero Private Dependencies)

- `src/domains/realms/defs.ts` — Live numeric balance tables (`REALM_BALANCE`, `GOD_POWERS`)
- `src/domain/` — 100% headless deterministic Vertecs ECS simulation (hydrology, fire, citizens, wonders, SaveRegistry)
- `src/presentation/` — Procedural Three.js voxel mesher & lighting bound strictly via Vertecs plugins
- `src/ui/` — Vertecs JSX Quasi-DOM HUD (`@orbisloom/vertecs/jsx-runtime`)
- `src/audio/` — Procedural Web Audio sound effects via Vertecs audio plugin
- `test/` — Bit-identical dual-world determinism test (`G5`) + headless domain test
