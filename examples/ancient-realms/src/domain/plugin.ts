import { definePlugin, defineSystem, S, SAVE, SystemPhase, type Plugin } from '@orbisloom/vertecs';
import { ancientRealmsEvents } from './events';
import { createSeededRng } from './rng';
import {
    appendCitizenLog,
    appendCityChronicle,
    applyFullGodBrush,
    applyHandoffPayload,
    clamp,
    populateFreshValley,
    spawnCitizen,
    stepAncientRealmsSimulation,
    syncTierGrid,
} from './simCore';
import {
    ANCIENT_REALMS_STATE,
    CIV_META,
    GH,
    GN,
    GW,
    HERO_LINEAGES,
    STEP_Y,
    WONDER_POS,
    type AncientRealmsHandoffPayload,
    type AncientRealmsState,
    type CivId,
    type FullGodBrushId,
    type HeroLineageId,
    type TimeOfDay,
} from './state';

export interface CreateAncientRealmsDomainOptions {
    readonly seed?: number;
    readonly autostart?: boolean;
    readonly initialHandoff?: AncientRealmsHandoffPayload | null;
}

interface PersistedRealmsSaveV1 {
    readonly activeCiv: CivId;
    readonly timeOfDay: TimeOfDay;
    readonly wonderProgress: number;
    readonly prosperity: number;
    readonly faithPower: number;
    readonly faithTier: number;
    readonly housesMask: number;
    readonly population: number;
    readonly deltas: Array<[number, number, number, number]>;
}

export function createAncientRealmsDomainPlugin(opts: CreateAncientRealmsDomainOptions = {}): Plugin {
    return definePlugin('ancient-realms.domain', (ctx) => {
        const seed = opts.seed ?? 0x20261231;
        const rng = createSeededRng(seed);

        const state: AncientRealmsState = {
            seed,
            tick: 0,
            simClock: 0,
            dayNumber: 1,
            activeCiv: 'huaxia',
            swapGeneration: 1,
            activeBrush: 'rain',
            timeOfDay: 'day',
            muted: false,

            faithPower: 85,
            faithTier: 2,
            prosperity: 34,
            activeFireCount: 0,
            windX: 0.45,
            windZ: -0.15,
            windTimer: 0,

            selectedCitizenUid: null,
            followCitizenUid: null,
            heroModalOpen: false,
            chronicleModalOpen: false,
            draftHeroLineage: 'artisan',
            draftHeroNameIdx: 0,
            bannerText: '',
            bannerTimer: 0,
            handoffImported: false,

            H: new Float32Array(GN),
            baseTierGrid: new Int16Array(GN),
            tierGrid: new Int16Array(GN),
            W: new Float32Array(GN),
            fL: new Float32Array(GN),
            fR: new Float32Array(GN),
            fU: new Float32Array(GN),
            fD: new Float32Array(GN),
            M: new Float32Array(GN),
            Fire: new Float32Array(GN),
            roadGrid: new Uint8Array(GN),
            terrainDirty: true,
            waterDirty: true,

            nextEntityUid: 1,
            citizens: [],
            buildings: [],
            flora: [],
            boats: [],
            fish: [],
            cityChronicle: [],
        };

        populateFreshValley(state, rng);
        ctx.provide(ANCIENT_REALMS_STATE, state);

        // G4 SaveRegistry Registration (Zero raw localStorage!)
        const saveReg = ctx.get(SAVE);
        if (saveReg) {
            saveReg.add(
                'world',
                {
                    version: 1,
                    migrate: (raw) => raw as PersistedRealmsSaveV1,
                    save: () => {
                        let housesMask = 0;
                        let wonderProgress = 38;
                        for (const b of state.buildings) {
                            if (b.kind === 1 && b.stage >= 1) housesMask |= 1 << b.slot;
                            else if (b.kind === 0) wonderProgress = Math.round(b.progress);
                        }
                        const deltas: Array<[number, number, number, number]> = [];
                        for (let gy = 1; gy < GH - 1 && deltas.length < 64; gy++) {
                            for (let gx = 1; gx < GW - 1 && deltas.length < 64; gx++) {
                                const i = gy * GW + gx;
                                const dTier = state.tierGrid[i] - state.baseTierGrid[i];
                                if (dTier !== 0) {
                                    deltas.push([gx, gy, dTier, Math.min(150, Math.round(state.W[i] * 100))]);
                                }
                            }
                        }
                        return {
                            activeCiv: state.activeCiv,
                            timeOfDay: state.timeOfDay,
                            wonderProgress,
                            prosperity: Math.round(state.prosperity),
                            faithPower: Math.round(state.faithPower),
                            faithTier: state.faithTier,
                            housesMask,
                            population: state.citizens.length,
                            deltas,
                        };
                    },
                    load: (raw) => {
                        const saved = raw as Partial<PersistedRealmsSaveV1> | null;
                        if (!saved || opts.initialHandoff) return;
                        applyHandoffPayload(state, rng, {
                            v: 1,
                            c: saved.activeCiv ?? 'huaxia',
                            t: saved.timeOfDay ?? 'day',
                            wp: saved.wonderProgress ?? 38,
                            pr: saved.prosperity ?? 34,
                            hb: saved.housesMask ?? 7,
                            pop: saved.population ?? 20,
                            ed: saved.deltas,
                        });
                        state.faithPower = clamp(saved.faithPower ?? 85, 0, 999);
                        state.faithTier = clamp(saved.faithTier ?? 2, 1, 5);
                        state.handoffImported = false;
                        state.bannerText = '';
                        state.bannerTimer = 0;
                    },
                },
                ctx.pluginId,
            );
            saveReg.load();
        }

        // Seamless Homepage -> Play Handoff Override (`?handoff=...` takes priority over older save & flushes to cloud!)
        if (opts.initialHandoff) {
            applyHandoffPayload(state, rng, opts.initialHandoff);
            saveReg?.save();
        }

        let autoSaveTimer = 0;

        // G3 Schema-Validated CommandBus Handlers
        ctx.command({
            op: 'realms.switchCiv',
            summary: 'Hot-swap active ancient civilization culture at 0ms',
            args: S.obj({ civ: S.str() }),
            handler(raw) {
                const nextCiv = (raw as { civ: CivId }).civ;
                if (!CIV_META[nextCiv] || nextCiv === state.activeCiv) return;
                state.activeCiv = nextCiv;
                state.swapGeneration += 1;
                state.terrainDirty = true;
                state.waterDirty = true;
                const meta = CIV_META[nextCiv];
                appendCityChronicle(state, `朝代零停机更替为「${meta.nameZh} · ${meta.regionZh}」，全城衣冠与奇观同步焕新！`);
                for (let i = 0; i < state.citizens.length; i++) {
                    const c = state.citizens[i];
                    appendCitizenLog(c, `第 ${state.dayNumber} 日：换上${meta.nameZh}新衣冠继续营造`);
                    if (i < 2) {
                        c.bubbleText = `换上${meta.nameZh}衣冠，接着砌${meta.wonderNameZh}！`;
                        c.bubbleTimer = 3.0;
                    }
                }
                ancientRealmsEvents.cultureSwapped.emit(ctx.world, { civ: nextCiv });
                ancientRealmsEvents.sfx.emit(ctx.world, { kind: 'chime' });
                saveReg?.save();
            },
        });

        ctx.command({
            op: 'realms.selectBrush',
            summary: 'Select active divine power brush',
            args: S.obj({ brush: S.str() }),
            handler(raw) {
                const b = (raw as { brush: FullGodBrushId }).brush;
                state.activeBrush = b;
                if (b === 'spawn') {
                    state.heroModalOpen = true;
                    state.chronicleModalOpen = false;
                }
            },
        });

        ctx.command({
            op: 'realms.applyBrush',
            summary: 'Apply active divine brush at world coordinates',
            args: S.obj({
                brush: S.str(),
                x: S.num(),
                z: S.num(),
                dt: S.num(),
                dx: S.num({ optional: true }),
                dz: S.num({ optional: true }),
            }),
            handler(raw) {
                const a = raw as { brush: FullGodBrushId; x: number; z: number; dt: number; dx?: number; dz?: number };
                applyFullGodBrush(state, ctx.world, rng, a.brush, a.x, a.z, a.dt, a.dx ?? 1, a.dz ?? 0);
            },
        });

        ctx.command({
            op: 'realms.cycleTime',
            summary: 'Cycle Day / Dusk / Lantern Night lighting mood',
            args: S.none(),
            handler() {
                state.timeOfDay = state.timeOfDay === 'day' ? 'dusk' : state.timeOfDay === 'dusk' ? 'night' : 'day';
                state.terrainDirty = true;
                state.waterDirty = true;
                saveReg?.save();
            },
        });

        ctx.command({
            op: 'realms.selectCitizen',
            summary: 'Select or clear inspected citizen',
            args: S.obj({ uid: S.num() }),
            handler(raw) {
                const uid = (raw as { uid: number }).uid;
                state.selectedCitizenUid = uid <= 0 ? null : uid;
                if (uid <= 0) state.followCitizenUid = null;
            },
        });

        ctx.command({
            op: 'realms.toggleFollow',
            summary: 'Toggle camera tracking on selected citizen',
            args: S.none(),
            handler() {
                if (state.selectedCitizenUid === null) return;
                state.followCitizenUid =
                    state.followCitizenUid === state.selectedCitizenUid ? null : state.selectedCitizenUid;
            },
        });

        ctx.command({
            op: 'realms.toggleHeroModal',
            summary: 'Open or close Chosen Hero Creation modal',
            args: S.obj({ open: S.bool() }),
            handler(raw) {
                state.heroModalOpen = (raw as { open: boolean }).open;
                if (state.heroModalOpen) state.chronicleModalOpen = false;
            },
        });

        ctx.command({
            op: 'realms.configHeroDraft',
            summary: 'Configure Chosen Hero lineage or cycle preset name',
            args: S.obj({ lineage: S.str({ optional: true }), nextName: S.bool({ optional: true }) }),
            handler(raw) {
                const a = raw as { lineage?: HeroLineageId; nextName?: boolean };
                if (a.lineage && HERO_LINEAGES[a.lineage]) {
                    state.draftHeroLineage = a.lineage;
                    state.draftHeroNameIdx = 0;
                }
                if (a.nextName) {
                    state.draftHeroNameIdx = (state.draftHeroNameIdx + 1) % 4;
                }
            },
        });

        ctx.command({
            op: 'realms.summonHero',
            summary: 'Summon Chosen Hero citizen into the valley',
            args: S.none(),
            handler() {
                const spec = HERO_LINEAGES[state.draftHeroLineage];
                const name = spec.defaultNamesZh[state.draftHeroNameIdx % spec.defaultNamesZh.length];
                state.faithPower = Math.max(0, state.faithPower - 15);
                const sx = WONDER_POS.x + rng.range(-1.2, 1.2);
                const sz = WONDER_POS.z + 2.2;
                const hero = spawnCitizen(state, rng, sx, sz, true, state.draftHeroLineage, name);
                state.heroModalOpen = false;
                state.activeBrush = 'rain';
                state.bannerText = `✦ 天命之子「${name} · ${spec.titleZh}」降临${CIV_META[state.activeCiv].regionZh}！`;
                state.bannerTimer = 5.0;
                appendCityChronicle(state, `天命之子「${name}」（${spec.titleZh}）降世领衔兴邦！`);
                ancientRealmsEvents.heroBorn.emit(ctx.world, {
                    uid: hero.uid,
                    name,
                    lineage: state.draftHeroLineage,
                    x: hero.x,
                    z: hero.z,
                });
                ancientRealmsEvents.sfx.emit(ctx.world, { kind: 'chime' });
                saveReg?.save();
            },
        });

        ctx.command({
            op: 'realms.toggleChronicle',
            summary: 'Open or close City Chronicle & Biography modal',
            args: S.obj({ open: S.bool() }),
            handler(raw) {
                state.chronicleModalOpen = (raw as { open: boolean }).open;
                if (state.chronicleModalOpen) state.heroModalOpen = false;
            },
        });

        ctx.command({
            op: 'realms.toggleMute',
            summary: 'Toggle audio mute',
            args: S.none(),
            handler() {
                state.muted = !state.muted;
                ancientRealmsEvents.muteChanged.emit(ctx.world, { muted: state.muted });
            },
        });

        ctx.command({
            op: 'realms.reset',
            summary: 'Reset valley to fresh state',
            args: S.none(),
            handler() {
                populateFreshValley(state, rng);
                syncTierGrid(state);
                state.selectedCitizenUid = null;
                state.followCitizenUid = null;
                saveReg?.save();
            },
        });

        ctx.system(
            defineSystem({
                name: 'ancient-realms.DomainSimSystem',
                phase: SystemPhase.PHYSICS,
                run({ world, dt }) {
                    stepAncientRealmsSimulation(state, world, rng, dt);
                    autoSaveTimer += dt;
                    if (autoSaveTimer >= 6.0) {
                        autoSaveTimer = 0;
                        saveReg?.save();
                    }
                },
            }),
        );
    });
}
