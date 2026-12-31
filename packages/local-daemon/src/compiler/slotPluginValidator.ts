import * as vertecsCore from '@orbisloom/vertecs/core';
import type { Plugin, SwapValidationReport } from '@orbisloom/vertecs/core';
import type { SlotSwapValidationSummary } from '@orbisloom/studio-protocol';

/**
 * Minimal headless Three.js stub so visual/presentation plugins importing `three`
 * can still execute `setup()` during Node preflight `game.validateSwap()` without throwing.
 */
function createHeadlessThreeStub(): Record<string, unknown> {
  const NoopCtor = class {
    position = { x: 0, y: 0, z: 0, set() { return this; }, copy() { return this; } };
    rotation = { x: 0, y: 0, z: 0, set() { return this; } };
    scale = { x: 1, y: 1, z: 1, set() { return this; }, setScalar() { return this; } };
    children: unknown[] = [];
    userData: Record<string, unknown> = {};
    add(...items: unknown[]) { this.children.push(...items); return this; }
    remove() { return this; }
    traverse() {}
    dispose() {}
    set() { return this; }
    copy() { return this; }
    clone() { return new NoopCtor(); }
  };
  return new Proxy(
    {
      FrontSide: 0,
      BackSide: 1,
      DoubleSide: 2,
    },
    {
      get(target, prop) {
        if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
        return NoopCtor;
      },
    },
  );
}

function summarizeReport(report: SwapValidationReport): SlotSwapValidationSummary {
  return {
    ok: report.ok,
    errors: [...report.errors],
    commandConflicts: report.commandConflicts.map((c) => ({ ...c })),
    resourceConflicts: report.resourceConflicts.map((r) => ({ ...r })),
    writeWriteRaces: report.writeWriteRaces.map((w) => ({
      phaseName: w.phaseName,
      component: w.component,
      systemA: w.systemA,
      ownerA: w.ownerA,
      systemB: w.systemB,
      ownerB: w.ownerB,
      message: w.message,
    })),
    eventFlowIssues: report.eventFlowIssues.map((e) => ({
      kind: e.kind,
      system: e.system,
      relatedSystem: e.relatedSystem,
      eventPath: e.eventPath,
      message: e.message,
    })),
  };
}

function ensureHeadlessRuntime(): void {
  const g = globalThis as Record<string, unknown>;
  if (!g.__ORBIS_RUNTIME__) {
    g.__ORBIS_RUNTIME__ = {
      vertecs: {
        ...vertecsCore,
        Phase: vertecsCore.SystemPhase,
        defineResource: vertecsCore.createResourceKey,
        ensureSmoothOutlineNormals: () => {},
      },
      THREE: createHeadlessThreeStub(),
    };
  }
  if (!g.__ORBIS_STUDIO__) {
    g.__ORBIS_STUDIO__ = {
      isInPlayMode: () => false,
      getEntityObject: () => null,
      getPluginRenderGroup: () => createHeadlessThreeStub().Group,
      getThreeScene: () => createHeadlessThreeStub().Group,
      setEntityPose: () => false,
      setEntityClip: () => false,
      setPlayHud: () => {},
      getDataComponent: () => undefined,
      setDataComponent: () => false,
      resolveBlobUrl: () => null,
    };
  }
}

function normalizePluginExport(mod: Record<string, unknown>, slot: string): Plugin | null {
  const candidate = (mod.default ?? mod.plugin ?? mod.createPlugin) as unknown;
  if (!candidate) return null;
  const resolved = typeof candidate === 'function' ? (candidate as () => unknown)() : candidate;
  if (!resolved || typeof resolved !== 'object') return null;
  const rec = resolved as Partial<Plugin>;
  if (typeof rec.setup !== 'function') return null;
  return {
    id: rec.id || `slot:${slot}`,
    slot: rec.slot || slot,
    requires: rec.requires,
    setup: rec.setup,
    ...(rec.dehydrate ? { dehydrate: rec.dehydrate } : {}),
    ...(rec.hydrate ? { hydrate: rec.hydrate } : {}),
  };
}

/**
 * Headless `@orbisloom/vertecs/core` preflight validator per project.
 * Validates each compiled slot plugin via `game.validateSwap(slot, plugin)` before
 * live viewport hot-swapping, catching CommandBus op collisions, singleton Resource
 * conflicts, cross-bundle same-phase write-write races, and EventFlow inversions.
 */
export class HeadlessSlotValidator {
  private readonly games = new Map<string, vertecsCore.Game>();

  private getOrCreateGame(projectId: string): vertecsCore.Game {
    let g = this.games.get(projectId);
    if (!g) {
      g = vertecsCore.createGame();
      this.games.set(projectId, g);
    }
    return g;
  }

  resetProject(projectId: string): void {
    const prev = this.games.get(projectId);
    if (prev) {
      prev.destroy();
      this.games.delete(projectId);
    }
  }

  async validateAndCommitSlot(
    projectId: string,
    slot: string,
    esmCode: string,
    opts: { commit?: boolean; strict?: boolean } = {},
  ): Promise<{ pluginId?: string; summary: SlotSwapValidationSummary }> {
    ensureHeadlessRuntime();
    const game = this.getOrCreateGame(projectId);

    let plugin: Plugin | null = null;
    try {
      const b64 = Buffer.from(esmCode, 'utf8').toString('base64');
      const dataUrl = `data:text/javascript;base64,${b64}`;
      const mod = (await import(dataUrl)) as Record<string, unknown>;
      plugin = normalizePluginExport(mod, slot);
    } catch (err) {
      return {
        summary: {
          ok: false,
          errors: [`Preflight module evaluation failed: ${err instanceof Error ? err.message : String(err)}`],
          commandConflicts: [],
          resourceConflicts: [],
          writeWriteRaces: [],
          eventFlowIssues: [],
        },
      };
    }

    if (!plugin) {
      return {
        summary: {
          ok: false,
          errors: [`Slot script for "${slot}" did not export a valid Vertecs Plugin (expected default export with setup(ctx)).`],
          commandConflicts: [],
          resourceConflicts: [],
          writeWriteRaces: [],
          eventFlowIssues: [],
        },
      };
    }

    const report = game.validateSwap(slot, plugin, { strict: opts.strict });
    const summary = summarizeReport(report);
    if (summary.ok && opts.commit !== false) {
      try {
        game.swap(slot, plugin, { transferEntities: true, transferState: true });
      } catch (err) {
        return {
          pluginId: plugin.id,
          summary: {
            ...summary,
            ok: false,
            errors: [
              ...summary.errors,
              `Headless swap failed: ${err instanceof Error ? err.message : String(err)}`,
            ],
          },
        };
      }
    }
    return { pluginId: plugin.id, summary };
  }
}
