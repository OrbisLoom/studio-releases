import type { World } from '@orbisloom/vertecs';
import { GOD_POWERS, REALM_BALANCE } from '../domains/realms/defs';
import { ancientRealmsEvents } from './events';
import type { SeededRng } from './rng';
import {
    ALTAR_POS,
    BRIDGE_HALF_SPAN,
    BRIDGE_X,
    BRIDGE_Z,
    CELL,
    CIV_META,
    FARM_SLOTS,
    GH,
    GN,
    GRANARY_POS,
    GW,
    HERO_LINEAGES,
    HOUSE_SLOTS,
    QUARRY_POS,
    riverCenterXAtZ,
    STEP_Y,
    WATCHTOWER_POS,
    WATERMILL_POS,
    WONDER_MAX_VOXEL_Y,
    WONDER_POS,
    WORLD_D,
    WORLD_W,
    type AncientRealmsHandoffPayload,
    type AncientRealmsState,
    type CitizenEntity,
    type FullGodBrushId,
    type HeroLineageId,
} from './state';

export function clamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export function lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * clamp(t, 0, 1);
}

export function worldToCell(wx: number, wz: number): { gx: number; gy: number } {
    return {
        gx: clamp(Math.floor((wx + WORLD_W * 0.5) / CELL), 0, GW - 1),
        gy: clamp(Math.floor((wz + WORLD_D * 0.5) / CELL), 0, GH - 1),
    };
}

export function cellCenterToWorld(gx: number, gy: number): { wx: number; wz: number } {
    return {
        wx: -WORLD_W * 0.5 + (gx + 0.5) * CELL,
        wz: -WORLD_D * 0.5 + (gy + 0.5) * CELL,
    };
}

export function syncTierGrid(st: AncientRealmsState): void {
    for (let i = 0; i < GN; i++) {
        st.tierGrid[i] = Math.round(st.H[i] / STEP_Y);
    }
}

export function sampleSteppedGroundY(st: AncientRealmsState, wx: number, wz: number): number {
    const { gx, gy } = worldToCell(wx, wz);
    return st.tierGrid[gy * GW + gx] * STEP_Y;
}

export function sampleWaterDepth(st: AncientRealmsState, wx: number, wz: number): number {
    const { gx, gy } = worldToCell(wx, wz);
    return st.W[gy * GW + gx];
}

export function isOnBridgeSpan(wx: number, wz: number): boolean {
    return Math.abs(wz - BRIDGE_Z) < 0.72 && Math.abs(wx - BRIDGE_X) <= BRIDGE_HALF_SPAN + 0.15;
}

export function sampleBridgeDeckY(wx: number): number {
    const u = clamp(Math.abs(wx - BRIDGE_X) / BRIDGE_HALF_SPAN, 0, 1);
    return STEP_Y + (0.58 - u * u * 0.36);
}

export function appendCityChronicle(st: AncientRealmsState, text: string): void {
    if (st.cityChronicle.length > 0 && st.cityChronicle[0].text === text) return;
    st.cityChronicle.unshift({ day: st.dayNumber, text });
    if (st.cityChronicle.length > 24) st.cityChronicle.length = 24;
}

export function appendCitizenLog(c: CitizenEntity, entry: string): void {
    if (c.chronicle[0] === entry) return;
    c.chronicle.unshift(entry);
    if (c.chronicle.length > 6) c.chronicle.length = 6;
}

function stampRoadSegment(st: AncientRealmsState, ax: number, az: number, bx: number, bz: number): void {
    const steps = Math.max(4, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.55)));
    for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const wx = lerp(ax, bx, t);
        const wz = lerp(az, bz, t);
        if (Math.abs(wx - riverCenterXAtZ(wz)) < 2.25) continue;
        const { gx, gy } = worldToCell(wx, wz);
        st.roadGrid[gy * GW + gx] = 1;
        if (gx + 1 < GW && s % 2 === 0) st.roadGrid[gy * GW + gx + 1] = 1;
    }
}

export function populateFreshValley(st: AncientRealmsState, rng: SeededRng): void {
    st.fL.fill(0);
    st.fR.fill(0);
    st.fU.fill(0);
    st.fD.fill(0);
    st.Fire.fill(0);
    st.roadGrid.fill(0);
    st.activeFireCount = 0;
    st.windX = 0.45;
    st.windZ = -0.15;
    st.windTimer = 0;
    st.dayNumber = 1;
    st.faithPower = REALM_BALANCE.initialFaithPower;
    st.faithTier = 2;
    st.prosperity = REALM_BALANCE.initialProsperity;
    st.citizens = [];
    st.buildings = [];
    st.flora = [];
    st.boats = [];
    st.fish = [];
    st.cityChronicle = [];
    st.nextEntityUid = 1;

    for (let gy = 0; gy < GH; gy++) {
        for (let gx = 0; gx < GW; gx++) {
            const i = gy * GW + gx;
            const { wx, wz } = cellCenterToWorld(gx, gy);

            const nwPeak = Math.exp(-(((wx + 9.4) ** 2) / 18.0 + ((wz + 5.0) ** 2) / 14.0)) * 1.38;
            const northKnoll = Math.exp(-(((wx + 1.4) ** 2) / 26.0 + ((wz + 6.5) ** 2) / 9.5)) * 1.12;
            const westBluff = Math.exp(-(((wx + 11.2) ** 2) / 10.5 + ((wz - 1.8) ** 2) / 18.0)) * 0.88;
            const eastRidge = Math.exp(-(((wx - 10.8) ** 2) / 9.5 + ((wz + 4.4) ** 2) / 16.0)) * 1.16;
            const softWave = Math.sin(wx * 0.36 + wz * 0.28) * 0.08 + Math.cos(wx * 0.24 - wz * 0.38) * 0.06;

            let h = 0.24 + nwPeak + northKnoll + westBluff + eastRidge + softWave;
            const rx = riverCenterXAtZ(wz);
            const distRiver = Math.abs(wx - rx);
            if (distRiver < 2.55) {
                const t = Math.cos((distRiver / 2.55) * Math.PI * 0.5);
                h = lerp(h, -3 * STEP_Y, t * t * 0.97);
            }

            const flattenPad = (px: number, pz: number, radX: number, radZ: number, tierTarget: number) => {
                const d = Math.max(Math.abs(wx - px) / radX, Math.abs(wz - pz) / radZ);
                if (d < 1.0) h = tierTarget * STEP_Y;
                else if (d < 1.35) {
                    const k = 1 - (d - 1.0) / 0.35;
                    h = lerp(h, tierTarget * STEP_Y, k * k);
                }
            };

            flattenPad(WONDER_POS.x, WONDER_POS.z, 2.15, 1.95, 2);
            flattenPad(ALTAR_POS.x, ALTAR_POS.z, 1.1, 1.0, 2);
            flattenPad(GRANARY_POS.x, GRANARY_POS.z, 1.1, 1.1, 2);
            flattenPad(QUARRY_POS.x, QUARRY_POS.z, 1.25, 1.15, 3);
            flattenPad(WATCHTOWER_POS.x, WATCHTOWER_POS.z, 1.05, 1.05, 4);
            flattenPad(WATERMILL_POS.x, WATERMILL_POS.z, 1.0, 0.95, 1);
            flattenPad(BRIDGE_X - BRIDGE_HALF_SPAN - 0.3, BRIDGE_Z, 0.85, 0.9, 1);
            flattenPad(BRIDGE_X + BRIDGE_HALF_SPAN + 0.3, BRIDGE_Z, 0.85, 0.9, 1);
            for (const hs of HOUSE_SLOTS) flattenPad(hs.x, hs.z, 1.08, 1.02, 2);
            for (const fm of FARM_SLOTS) flattenPad(fm.x, fm.z, 1.12, 1.02, 1);

            st.H[i] = clamp(h, -4 * STEP_Y, 9 * STEP_Y);
            st.W[i] = st.H[i] < 0.04 ? 0.04 - st.H[i] : 0;
            const groveM = (nwPeak + northKnoll + eastRidge) * 0.22;
            st.M[i] = clamp((distRiver < 5.2 ? 0.92 - distRiver * 0.11 : 0.32) + groveM, 0.26, 0.95);
        }
    }

    stampRoadSegment(st, WONDER_POS.x, WONDER_POS.z + 1.4, ALTAR_POS.x, ALTAR_POS.z);
    stampRoadSegment(st, ALTAR_POS.x, ALTAR_POS.z, BRIDGE_X - 2.6, BRIDGE_Z);
    stampRoadSegment(st, WONDER_POS.x - 1.5, WONDER_POS.z, GRANARY_POS.x, GRANARY_POS.z);
    stampRoadSegment(st, GRANARY_POS.x, GRANARY_POS.z, QUARRY_POS.x + 0.6, QUARRY_POS.z + 0.6);
    stampRoadSegment(st, QUARRY_POS.x, QUARRY_POS.z, WATCHTOWER_POS.x, WATCHTOWER_POS.z + 0.8);
    stampRoadSegment(st, ALTAR_POS.x, ALTAR_POS.z + 0.8, WATERMILL_POS.x - 0.5, WATERMILL_POS.z);
    for (const hs of HOUSE_SLOTS) {
        if (hs.eastBank) stampRoadSegment(st, BRIDGE_X + 2.6, BRIDGE_Z, hs.x, hs.z);
        else stampRoadSegment(st, ALTAR_POS.x, ALTAR_POS.z, hs.x, hs.z + 0.6);
    }
    stampRoadSegment(st, BRIDGE_X + 2.6, BRIDGE_Z, FARM_SLOTS[3].x, FARM_SLOTS[3].z);

    syncTierGrid(st);
    st.baseTierGrid.set(st.tierGrid);

    const addBuilding = (kind: number, slot: number, x: number, z: number, progress: number, stage: number) => {
        st.buildings.push({
            uid: st.nextEntityUid++,
            kind,
            slot,
            x,
            y: sampleSteppedGroundY(st, x, z),
            z,
            yaw: 0,
            progress,
            stage,
            popBounce: 1,
        });
    };

    addBuilding(0, 0, WONDER_POS.x, WONDER_POS.z, 38, 2);
    addBuilding(7, 0, ALTAR_POS.x, ALTAR_POS.z, 100, 1);
    addBuilding(5, 0, BRIDGE_X, BRIDGE_Z, 100, 1);
    addBuilding(6, 0, WATERMILL_POS.x, WATERMILL_POS.z, 100, 1);
    addBuilding(8, 0, WATCHTOWER_POS.x, WATCHTOWER_POS.z, 100, 1);

    HOUSE_SLOTS.forEach((hs, idx) => {
        const built = idx < 3 || idx === 4;
        addBuilding(1, idx, hs.x, hs.z, built ? 100 : 30, built ? 1 : 0);
    });
    FARM_SLOTS.forEach((fm, idx) => addBuilding(2, idx, fm.x, fm.z, 100, 1));
    addBuilding(3, 0, GRANARY_POS.x, GRANARY_POS.z, 100, 1);
    addBuilding(4, 0, QUARRY_POS.x, QUARRY_POS.z, 100, 1);

    const treeCoords: ReadonlyArray<readonly [number, number]> = [
        [-10.6, -4.4], [-9.6, -1.2], [-10.7, 1.5], [-9.4, 4.3], [-7.7, 5.5],
        [-7.2, -5.5], [-3.8, -5.5], [-0.4, -5.5], [2.2, -5.7],
        [7.8, -5.2], [10.4, -3.6], [11.0, -0.8], [10.8, 1.9], [7.6, 4.2], [10.2, 5.4],
    ];
    treeCoords.forEach(([tx, tz], idx) => {
        if (sampleWaterDepth(st, tx, tz) > 0.05) return;
        st.flora.push({
            uid: st.nextEntityUid++,
            variant: idx % 2,
            x: tx,
            y: sampleSteppedGroundY(st, tx, tz),
            z: tz,
            yaw: ((idx % 4) * Math.PI) * 0.5,
            scale: 0.92 + (idx % 3) * 0.08,
            growth: 1,
            chopShake: 0,
        });
    });

    const reedCoords: ReadonlyArray<readonly [number, number]> = [
        [riverCenterXAtZ(-5.2) - 2.1, -5.2],
        [riverCenterXAtZ(-3.2) + 2.1, -3.2],
        [riverCenterXAtZ(1.0) + 2.1, 1.0],
        [riverCenterXAtZ(3.8) - 2.15, 3.8],
        [riverCenterXAtZ(4.8) + 2.05, 4.8],
        [riverCenterXAtZ(-6.0) + 2.0, -6.0],
    ];
    reedCoords.forEach(([rx, rz], idx) => {
        st.flora.push({
            uid: st.nextEntityUid++,
            variant: 3,
            x: rx,
            y: sampleSteppedGroundY(st, rx, rz),
            z: rz,
            yaw: (idx % 4) * 1.57,
            scale: 1,
            growth: 1,
            chopShake: 0,
        });
    });

    for (const [bt, dir] of [[0.24, 1], [0.78, -1]] as const) {
        const bz = lerp(-6.6, 6.6, bt);
        st.boats.push({
            uid: st.nextEntityUid++,
            x: riverCenterXAtZ(bz),
            y: 0.04,
            z: bz,
            yaw: dir > 0 ? 0 : Math.PI,
            riverT: bt,
            dir,
            bobPhase: bt * 5,
        });
    }

    for (let f = 0; f < 6; f++) {
        const ft = 0.14 + f * 0.14;
        const fz = lerp(-6.8, 6.8, ft);
        const lane = ((f % 3) - 1) * 0.65;
        st.fish.push({
            uid: st.nextEntityUid++,
            x: riverCenterXAtZ(fz) + lane,
            y: -0.05,
            z: fz,
            yaw: 0,
            riverT: ft,
            dir: f % 2 === 0 ? 1 : -1,
            laneOffset: lane,
            variant: f % 2,
            swimPhase: f * 1.3,
        });
    }

    for (let k = 0; k < 20; k++) {
        const onEast = k >= 16;
        const ang = (k / 16) * Math.PI * 2;
        const rad = 2.2 + (k % 3) * 1.4;
        const vx = onEast ? 8.0 + (k % 2) * 1.1 : clamp(WONDER_POS.x + Math.cos(ang) * rad, -9.2, 1.5);
        const vz = onEast ? -1.5 + (k - 16) * 1.2 : clamp(WONDER_POS.z + Math.sin(ang) * rad, -5.0, 5.0);
        spawnCitizen(st, rng, vx, vz, false, null, '');
    }

    const meta = CIV_META[st.activeCiv];
    appendCityChronicle(st, `${meta.regionZh}水谷初辟，圣火祭坛点燃，二十子民跨桥兴邦。`);
    st.terrainDirty = true;
    st.waterDirty = true;
}

export function spawnCitizen(
    st: AncientRealmsState,
    rng: SeededRng,
    wx: number,
    wz: number,
    fromGodHand: boolean,
    heroLineage: HeroLineageId | null,
    customName: string,
): CitizenEntity {
    let sx = clamp(wx, -11.0, 11.0);
    const sz = clamp(wz, -6.6, 6.6);
    if (sampleWaterDepth(st, sx, sz) > 0.14) sx = riverCenterXAtZ(sz) - 2.65;
    const uid = st.nextEntityUid++;
    const role = heroLineage === 'artisan' ? 0 : heroLineage === 'agrarian' ? 1 : heroLineage === 'guardian' ? 3 : uid % 4;
    const gy = sampleSteppedGroundY(st, sx, sz);
    const meta = CIV_META[st.activeCiv];

    const c: CitizenEntity = {
        uid,
        x: sx,
        y: gy,
        z: sz,
        yaw: rng.range(0, 6.28),
        role,
        taskState: 0,
        carryKind: 0,
        targetX: WONDER_POS.x,
        targetZ: WONDER_POS.z + 1.6,
        fireCellIdx: -1,
        targetBuildingUid: -1,
        crossedBridge: false,
        timer: 0.4,
        stepPhase: rng.range(0, 6.28),
        workSwing: 0,
        speed: (heroLineage ? 2.65 : 2.08) + (uid % 3) * 0.16,
        customName,
        nameSeed: uid - 1,
        skinToneIdx: uid % 3,
        isChosenHero: Boolean(heroLineage),
        heroLineage,
        bubbleTimer: fromGodHand ? 3.4 : uid <= 2 ? 3.2 : 0,
        bubbleText: heroLineage
            ? `天命在身！随我共建${meta.wonderNameZh}！`
            : fromGodHand
              ? '蒙神明赐生！一块儿过桥筑城去！'
              : uid === 1
                ? '再砌一层好石砖，奇观又高一阶！'
                : '',
        chronicle: heroLineage
            ? [`第 ${st.dayNumber} 日：携「${HERO_LINEAGES[heroLineage].titleZh}」天命降世${meta.regionZh}`]
            : [`第 ${st.dayNumber} 日：生于${meta.regionZh}河谷，随匠师学艺`],
    };

    assignNextSourceTarget(st, rng, c);
    st.citizens.push(c);
    if (fromGodHand) {
        st.selectedCitizenUid = uid;
        if (heroLineage) st.followCitizenUid = uid;
    }
    return c;
}

export function assignNextSourceTarget(st: AncientRealmsState, rng: SeededRng, cit: CitizenEntity): void {
    if (cit.role === 0) {
        cit.targetX = QUARRY_POS.x + rng.range(-0.55, 0.55);
        cit.targetZ = QUARRY_POS.z + 0.7 + rng.range(0, 0.5);
    } else if (cit.role === 1) {
        const fm = FARM_SLOTS[cit.uid % FARM_SLOTS.length];
        cit.targetX = fm.x + rng.range(-0.42, 0.42);
        cit.targetZ = fm.z + rng.range(-0.4, 0.4);
    } else if (cit.role === 2 && st.flora.length > 0) {
        const trees = st.flora.filter((t) => t.variant <= 1);
        const list = trees.length > 0 ? trees : st.flora;
        const tr = list[(cit.uid + rng.int(0, 4)) % list.length];
        cit.targetX = tr.x + rng.range(-0.3, 0.3);
        cit.targetZ = tr.z + 0.55;
    } else {
        const rz = rng.range(-5.2, 5.2);
        cit.targetX = riverCenterXAtZ(rz) - 2.3;
        cit.targetZ = rz;
    }
}

/** Hydrate seamless cross-origin progress handoff from OrbisLoom Studio Homepage (`?handoff=...`)! */
export function applyHandoffPayload(st: AncientRealmsState, rng: SeededRng, payload: AncientRealmsHandoffPayload): void {
    if (payload.c && CIV_META[payload.c]) {
        st.activeCiv = payload.c;
        st.swapGeneration += 1;
    }
    if (payload.t === 'day' || payload.t === 'dusk' || payload.t === 'night') {
        st.timeOfDay = payload.t;
    }
    const wonder = st.buildings.find((b) => b.kind === 0);
    if (wonder && typeof payload.wp === 'number') {
        wonder.progress = clamp(payload.wp, 10, 100);
        wonder.stage = wonder.progress >= 100 ? 4 : Math.min(3, 1 + Math.floor(wonder.progress / 30));
    }
    if (typeof payload.pr === 'number') {
        st.prosperity = clamp(payload.pr, 25, 100);
    }
    if (typeof payload.hb === 'number') {
        for (const b of st.buildings) {
            if (b.kind === 1) {
                const built = (payload.hb & (1 << b.slot)) !== 0;
                b.stage = built ? 1 : 0;
                b.progress = built ? 100 : 35;
            }
        }
    }
    if (Array.isArray(payload.ed)) {
        for (const tup of payload.ed) {
            if (!Array.isArray(tup) || tup.length < 4) continue;
            const [gx, gy, dTier, w100] = tup;
            if (gx >= 1 && gx < GW - 1 && gy >= 1 && gy < GH - 1) {
                const idx = gy * GW + gx;
                st.H[idx] = clamp((st.baseTierGrid[idx] + dTier) * STEP_Y, -4 * STEP_Y, 9 * STEP_Y);
                if (w100 > 0) st.W[idx] = Math.max(st.W[idx], clamp(w100 / 100, 0, 1.4));
            }
        }
        syncTierGrid(st);
    }
    const extraPop = clamp((payload.pop ?? 20) - st.citizens.length, 0, 16);
    for (let i = 0; i < extraPop; i++) {
        spawnCitizen(st, rng, WONDER_POS.x + rng.range(-3.2, 3.2), WONDER_POS.z + rng.range(-2.6, 2.6), false, null, '');
    }

    st.handoffImported = true;
    st.bannerText = `✦ 已继承首页「${CIV_META[st.activeCiv].nameZh} · ${CIV_META[st.activeCiv].wonderNameZh} (${Math.round(wonder?.progress ?? 38)}%)」沙盘进度！`;
    st.bannerTimer = 6.5;
    appendCityChronicle(st, `承接首页沙盘天地格局，开启${CIV_META[st.activeCiv].nameZh}完整版七大神权与编年史。`);
    st.terrainDirty = true;
    st.waterDirty = true;
}

export function applyFullGodBrush(
    st: AncientRealmsState,
    world: World,
    rng: SeededRng,
    brush: FullGodBrushId,
    x: number,
    z: number,
    dt: number,
    dxWind = 1,
    dzWind = 0,
): void {
    if (brush === 'spawn') {
        st.heroModalOpen = true;
        return;
    }

    if (brush === 'bolt') {
        const hitY = sampleSteppedGroundY(st, x, z);
        let breachedDam = false;
        let ignited = 0;
        const rad = GOD_POWERS.boltRadius;

        for (let gy = 1; gy < GH - 1; gy++) {
            for (let gx = 1; gx < GW - 1; gx++) {
                const { wx, wz } = cellCenterToWorld(gx, gy);
                const d = Math.hypot(wx - x, wz - z);
                if (d > rad) continue;
                const i = gy * GW + gx;
                const wgt = Math.cos((d / rad) * Math.PI * 0.5);
                const nearWater =
                    st.W[i - 1] > 0.08 || st.W[i + 1] > 0.08 || st.W[i - GW] > 0.08 || st.W[i + GW] > 0.08 ||
                    (gx > 2 && st.W[i - 2] > 0.12) || (gx < GW - 3 && st.W[i + 2] > 0.12);

                if (Math.hypot(wx - WONDER_POS.x, wz - WONDER_POS.z) > 2.4 && st.H[i] > 0.12 && nearWater) {
                    st.H[i] = clamp(st.H[i] - 0.78 * wgt, -3 * STEP_Y, 9 * STEP_Y);
                    breachedDam = true;
                } else if (st.W[i] < 0.03 && st.H[i] > 0.05 && d < 1.55) {
                    st.Fire[i] = Math.min(1.0, Math.max(st.Fire[i], 0.8 + rng.next() * 0.2));
                    st.M[i] = Math.max(0.18, st.M[i] - 0.25);
                    ignited++;
                }
            }
        }

        ancientRealmsEvents.lightningStrike.emit(world, { x, y: hitY, z, breachedDam });
        ancientRealmsEvents.sfx.emit(world, { kind: 'bolt', x, z });

        if (breachedDam) {
            appendCityChronicle(st, '天雷轰开蓄水土坝，滚滚洪峰顺坡倾泻而下！');
        } else if (ignited > 0) {
            appendCityChronicle(st, '落雷引燃山林野火，子民惊呼奔赴河畔提水救火！');
            for (let k = 0; k < Math.min(2, st.citizens.length); k++) {
                st.citizens[k].bubbleText = '着火啦！快去河边提水救火！';
                st.citizens[k].bubbleTimer = 3.0;
            }
        }
        st.terrainDirty = true;
        st.waterDirty = true;
        return;
    }

    if (brush === 'wind') {
        const mag = Math.hypot(dxWind, dzWind) || 1;
        st.windX = (dxWind / mag) * GOD_POWERS.windForce;
        st.windZ = (dzWind / mag) * GOD_POWERS.windForce;
        st.windTimer = GOD_POWERS.windDurationSec;
        ancientRealmsEvents.sfx.emit(world, { kind: 'wind', x, z });
        return;
    }

    if (brush === 'bloom') {
        const rad = GOD_POWERS.bloomRadius;
        for (let gy = 1; gy < GH - 1; gy++) {
            for (let gx = 1; gx < GW - 1; gx++) {
                const { wx, wz } = cellCenterToWorld(gx, gy);
                if (Math.hypot(wx - x, wz - z) <= rad) {
                    const i = gy * GW + gx;
                    if (st.Fire[i] <= 0) st.M[i] = Math.min(1, st.M[i] + 0.45);
                }
            }
        }
        for (const fl of st.flora) {
            if (fl.variant === 2 && Math.hypot(fl.x - x, fl.z - z) <= rad) {
                fl.variant = fl.uid % 2;
                fl.growth = 1;
                fl.scale = 1.0;
            }
        }
        if (st.flora.length < 38 && sampleWaterDepth(st, x, z) < 0.03 && Math.hypot(x - WONDER_POS.x, z - WONDER_POS.z) > 3.0) {
            st.flora.push({
                uid: st.nextEntityUid++,
                variant: st.nextEntityUid % 2,
                x,
                y: sampleSteppedGroundY(st, x, z),
                z,
                yaw: rng.int(0, 4) * 1.57,
                scale: 0.95,
                growth: 1,
                chopShake: 0,
            });
        }
        st.prosperity = Math.min(100, st.prosperity + GOD_POWERS.bloomProsperityGain);
        st.terrainDirty = true;
        ancientRealmsEvents.sfx.emit(world, { kind: 'bloom', x, z });
        return;
    }

    const radius = brush === 'rain' ? GOD_POWERS.rainRadius : GOD_POWERS.terrainBrushRadius;
    let tierChanged = false;
    for (let gy = 1; gy < GH - 1; gy++) {
        for (let gx = 1; gx < GW - 1; gx++) {
            const { wx, wz } = cellCenterToWorld(gx, gy);
            const d = Math.hypot(wx - x, wz - z);
            if (d > radius) continue;
            const wgt = Math.cos((d / radius) * Math.PI * 0.5) ** 1.45;
            const i = gy * GW + gx;

            if (brush === 'rain') {
                const prevM = st.M[i];
                st.W[i] = Math.min(1.25, st.W[i] + dt * 0.95 * wgt);
                st.M[i] = Math.min(1, st.M[i] + dt * 1.6 * wgt);
                if (st.Fire[i] > 0) {
                    st.Fire[i] = Math.max(0, st.Fire[i] - dt * 3.8 * wgt);
                    if (st.Fire[i] === 0) tierChanged = true;
                }
                if (Math.floor(prevM * 10) !== Math.floor(st.M[i] * 10)) tierChanged = true;
            } else if (brush === 'raise') {
                if (Math.hypot(wx - WONDER_POS.x, wz - WONDER_POS.z) < 2.35 || isOnBridgeSpan(wx, wz)) continue;
                const prevT = Math.round(st.H[i] / STEP_Y);
                st.H[i] = clamp(st.H[i] + dt * 1.55 * wgt, -4 * STEP_Y, 9 * STEP_Y);
                if (Math.round(st.H[i] / STEP_Y) !== prevT) tierChanged = true;
            } else if (brush === 'carve') {
                if (Math.hypot(wx - WONDER_POS.x, wz - WONDER_POS.z) < 2.35 || isOnBridgeSpan(wx, wz)) continue;
                const prevT = Math.round(st.H[i] / STEP_Y);
                st.H[i] = clamp(st.H[i] - dt * 1.65 * wgt, -4 * STEP_Y, 9 * STEP_Y);
                if (st.H[i] < 0.04) st.W[i] = Math.max(st.W[i], (0.04 - st.H[i]) * 0.72);
                if (Math.round(st.H[i] / STEP_Y) !== prevT) tierChanged = true;
            }
        }
    }
    if (tierChanged) {
        st.terrainDirty = true;
        if (brush !== 'rain') ancientRealmsEvents.sfx.emit(world, { kind: 'sculpt', x, z });
    }
    if (brush === 'rain' && (st.tick % 9) === 0) {
        ancientRealmsEvents.sfx.emit(world, { kind: 'rain', x, z });
    }
    st.waterDirty = true;
}

export function stepAncientRealmsSimulation(st: AncientRealmsState, world: World, rng: SeededRng, dt: number): void {
    st.tick += 1;
    st.simClock += dt;
    st.dayNumber = 1 + Math.floor(st.simClock / 28);
    if (st.bannerTimer > 0) st.bannerTimer = Math.max(0, st.bannerTimer - dt);
    if (st.windTimer > 0) {
        st.windTimer = Math.max(0, st.windTimer - dt);
        if (st.windTimer === 0) {
            st.windX = 0.45;
            st.windZ = -0.15;
        }
    }

    // 1. Shallow-Water Hydrology + Wind-Driven Wildfire + Oasis Sapling Sprouting
    const headCell = worldToCell(riverCenterXAtZ(-7.9), -7.9);
    st.W[headCell.gy * GW + headCell.gx] = Math.min(0.88, st.W[headCell.gy * GW + headCell.gx] + dt * 0.68);

    const grav = 9.4;
    const damp = 0.96;
    for (let gy = 1; gy < GH - 1; gy++) {
        const row = gy * GW;
        for (let gx = 1; gx < GW - 1; gx++) {
            const i = row + gx;
            const wi = st.W[i];
            if (wi <= 0.001) {
                st.fL[i] = st.fR[i] = st.fU[i] = st.fD[i] = 0;
                continue;
            }
            const si = st.H[i] + wi;
            let fl = Math.max(0, st.fL[i] * damp + dt * grav * (si - (st.H[i - 1] + st.W[i - 1])));
            let fr = Math.max(0, st.fR[i] * damp + dt * grav * (si - (st.H[i + 1] + st.W[i + 1])));
            let fu = Math.max(0, st.fU[i] * damp + dt * grav * (si - (st.H[i - GW] + st.W[i - GW])));
            let fd = Math.max(0, st.fD[i] * damp + dt * grav * (si - (st.H[i + GW] + st.W[i + GW])));
            const sum = (fl + fr + fu + fd) * dt;
            if (sum > wi && sum > 1e-6) {
                const k = wi / sum;
                fl *= k; fr *= k; fu *= k; fd *= k;
            }
            st.fL[i] = fl; st.fR[i] = fr; st.fU[i] = fu; st.fD[i] = fd;
        }
    }

    let surfaceChanged = false;
    let fireCount = 0;
    const windSpreadRate = st.windTimer > 0 ? 18 : 42;

    for (let gy = 1; gy < GH - 1; gy++) {
        const row = gy * GW;
        for (let gx = 1; gx < GW - 1; gx++) {
            const i = row + gx;
            if (gy >= GH - 2 && st.H[i] < 0.0) {
                st.W[i] = Math.max(0, 0.04 - st.H[i]);
            } else {
                const inflow = st.fR[i - 1] + st.fL[i + 1] + st.fD[i - GW] + st.fU[i + GW];
                const outflow = st.fL[i] + st.fR[i] + st.fU[i] + st.fD[i];
                st.W[i] = Math.max(0, st.W[i] + dt * (inflow - outflow) - (st.H[i] > 0.08 ? dt * 0.003 : 0));
            }

            if (st.Fire[i] > 0) {
                if (st.W[i] > 0.035) {
                    st.Fire[i] = 0;
                    surfaceChanged = true;
                } else {
                    fireCount++;
                    st.Fire[i] = Math.max(0, st.Fire[i] - dt * 0.025);
                    if (st.Fire[i] === 0) surfaceChanged = true;
                    if (st.Fire[i] > 0.5 && (st.tick % windSpreadRate) === 0 && rng.next() < (st.windTimer > 0 ? 0.34 : 0.14)) {
                        const stepX = st.windX >= 0 ? 1 : -1;
                        const stepZ = st.windZ >= 0 ? GW : -GW;
                        const nIdx = i + (Math.abs(st.windX) >= Math.abs(st.windZ) ? stepX : stepZ);
                        if (nIdx > GW && nIdx < GN - GW && st.W[nIdx] < 0.02 && st.H[nIdx] > 0.06 && st.Fire[nIdx] <= 0) {
                            st.Fire[nIdx] = 0.78;
                            surfaceChanged = true;
                        }
                    }
                }
            }

            const prevBand = Math.floor(st.M[i] * 8);
            if (st.W[i] > 0.035) {
                st.M[i] = Math.min(1, st.M[i] + dt * 0.78);
            } else if (((gx + gy) & 3) === (st.tick & 3)) {
                const avg = (st.M[i - 1] + st.M[i + 1] + st.M[i - GW] + st.M[i + GW]) * 0.25;
                st.M[i] = clamp(st.M[i] + (avg - st.M[i]) * dt * 2.0, 0.16, 1);
            }
            if (Math.floor(st.M[i] * 8) !== prevBand) surfaceChanged = true;
        }
    }

    if (st.activeFireCount > 0 && fireCount === 0) {
        appendCityChronicle(st, '山火已被彻底扑灭，河谷重归安宁。');
    }
    st.activeFireCount = fireCount;

    for (let gx = 1; gx < GW - 1; gx++) {
        st.W[(GH - 1) * GW + gx] = st.W[(GH - 2) * GW + gx];
        st.W[gx] = st.W[GW + gx];
    }
    if (surfaceChanged) st.terrainDirty = true;
    if ((st.tick & 2) === 0) st.waterDirty = true;

    // 2. Citizens, Chosen Hero Aura, Bridge Crossing & Firefighting
    const wonder = st.buildings.find((b) => b.kind === 0);
    const unfinishedHouses = st.buildings.filter((b) => b.kind === 1 && b.stage === 0);
    let nearestFireIdx = -1;
    if (fireCount > 0) {
        for (let i = 0; i < GN; i++) {
            if (st.Fire[i] > 0.1) {
                nearestFireIdx = i;
                break;
            }
        }
    }

    for (const fl of st.flora) {
        if (fl.chopShake > 0) fl.chopShake = Math.max(0, fl.chopShake - dt * 4);
        if (fl.variant === 2 && fl.growth < 1) {
            fl.growth = Math.min(1, fl.growth + dt * 0.08);
            fl.scale = 0.45 + fl.growth * 0.55;
            if (fl.growth >= 1) fl.variant = fl.uid % 2;
        }
    }

    for (const cit of st.citizens) {
        if (cit.bubbleTimer > 0) {
            cit.bubbleTimer = Math.max(0, cit.bubbleTimer - dt);
            if (cit.bubbleTimer === 0) cit.bubbleText = '';
        }

        if (nearestFireIdx >= 0 && cit.taskState !== 5 && cit.taskState !== 6 && (cit.isChosenHero || cit.uid % 2 === 0)) {
            cit.fireCellIdx = nearestFireIdx;
            const rz = clamp(cit.z, -5.5, 5.5);
            const onEast = cit.x > riverCenterXAtZ(cit.z);
            cit.targetX = riverCenterXAtZ(rz) + (onEast ? 2.25 : -2.25);
            cit.targetZ = rz;
            cit.taskState = 5;
        }

        if (cit.taskState === 1 || cit.taskState === 3 || cit.taskState === 4) {
            cit.timer -= dt;
            cit.workSwing += dt * REALM_BALANCE.workSwingSpeed;
            if (cit.timer <= 0) {
                if (cit.taskState === 1) {
                    cit.carryKind = cit.role === 0 ? 2 : cit.role === 1 ? 3 : cit.role === 2 ? 1 : 4;
                    if (cit.role === 1 || cit.role === 3) {
                        const dest = cit.role === 3 ? FARM_SLOTS[cit.uid % FARM_SLOTS.length] : GRANARY_POS;
                        cit.targetX = dest.x + rng.range(-0.35, 0.35);
                        cit.targetZ = dest.z + rng.range(-0.35, 0.35);
                    } else if (unfinishedHouses.length > 0 && ((cit.uid >> 1) & 1) === 1) {
                        const site = unfinishedHouses[cit.uid % unfinishedHouses.length];
                        cit.targetX = site.x + rng.range(-0.4, 0.4);
                        cit.targetZ = site.z + 0.7;
                        cit.targetBuildingUid = site.uid;
                    } else {
                        const ang = (cit.uid * 1.37) % (Math.PI * 2);
                        cit.targetX = WONDER_POS.x + Math.cos(ang) * 1.95;
                        cit.targetZ = WONDER_POS.z + Math.sin(ang) * 1.75;
                        cit.targetBuildingUid = -1;
                    }
                    cit.taskState = 2;
                } else {
                    cit.carryKind = 0;
                    const buildBoost = cit.heroLineage === 'artisan' ? REALM_BALANCE.artisanBuildBoost : 1.0;
                    st.prosperity = Math.min(100, st.prosperity + REALM_BALANCE.prosperityPerTrip * buildBoost);

                    if (cit.taskState === 4) {
                        const faithGain =
                            cit.heroLineage === 'sage' ? REALM_BALANCE.sageFaithGain : REALM_BALANCE.citizenFaithGain;
                        st.faithPower = Math.min(999, st.faithPower + faithGain);
                        st.faithTier = clamp(1 + Math.floor(st.prosperity / 22), 1, 5);
                        appendCitizenLog(cit, `第 ${st.dayNumber} 日：于圣火坛虔诚祈福，聚拢 +${faithGain} 神恩`);
                    } else if (cit.role === 0 || cit.role === 2) {
                        if (cit.targetBuildingUid >= 0) {
                            const h = st.buildings.find((b) => b.uid === cit.targetBuildingUid);
                            if (h && h.stage === 0) {
                                h.progress = Math.min(100, h.progress + REALM_BALANCE.houseProgressPerTrip * buildBoost);
                                if (h.progress >= 100) {
                                    h.stage = 1;
                                    h.popBounce = 0.25;
                                    appendCityChronicle(st, `新民居落成，两河两岸烟火愈发兴旺！`);
                                }
                            }
                        } else if (wonder && wonder.progress < 100) {
                            const prevStage = wonder.stage;
                            wonder.progress = Math.min(100, wonder.progress + REALM_BALANCE.wonderProgressPerTrip * buildBoost);
                            wonder.stage = wonder.progress >= 100 ? 4 : Math.min(3, 1 + Math.floor(wonder.progress / 30));
                            wonder.popBounce = 0.72;
                            if (wonder.stage !== prevStage) {
                                wonder.popBounce = 0.32;
                                appendCitizenLog(cit, `第 ${st.dayNumber} 日：参与砌筑${CIV_META[st.activeCiv].wonderNameZh}第 ${wonder.stage} 阶`);
                                if (wonder.stage === 4) {
                                    const score = Math.round(st.prosperity * 10 + st.citizens.length * 25 + st.faithPower);
                                    appendCityChronicle(st, `${CIV_META[st.activeCiv].wonderNameZh}二十六层封顶落成，万邦来朝！`);
                                    ancientRealmsEvents.wonderCompleted.emit(world, { civ: st.activeCiv, prosperityScore: score });
                                    ancientRealmsEvents.sfx.emit(world, { kind: 'chime' });
                                }
                            }
                        } else if (rng.next() < 0.32) {
                            cit.targetX = ALTAR_POS.x + rng.range(-0.5, 0.5);
                            cit.targetZ = ALTAR_POS.z + 0.75;
                            cit.taskState = 0;
                            continue;
                        }
                    } else if (cit.role === 1) {
                        st.faithPower = Math.min(999, st.faithPower + REALM_BALANCE.farmerFaithGain);
                    }
                    assignNextSourceTarget(st, rng, cit);
                    cit.taskState = 0;
                }
            }
            cit.y = isOnBridgeSpan(cit.x, cit.z) ? sampleBridgeDeckY(cit.x) : sampleSteppedGroundY(st, cit.x, cit.z);
            continue;
        }

        const curEast = cit.x > riverCenterXAtZ(cit.z);
        const destEast = cit.targetX > riverCenterXAtZ(cit.targetZ);
        let navX = cit.targetX;
        let navZ = cit.targetZ;
        if (curEast !== destEast) {
            if (Math.abs(cit.z - BRIDGE_Z) > 0.52) {
                navX = BRIDGE_X + (curEast ? BRIDGE_HALF_SPAN + 0.25 : -BRIDGE_HALF_SPAN - 0.25);
                navZ = BRIDGE_Z;
            } else {
                navX = BRIDGE_X + (destEast ? BRIDGE_HALF_SPAN + 0.35 : -BRIDGE_HALF_SPAN - 0.35);
                navZ = BRIDGE_Z;
            }
        }

        if (Math.hypot(cit.targetX - cit.x, cit.targetZ - cit.z) < 0.52) {
            if (cit.taskState === 5) {
                cit.carryKind = 4;
                if (cit.fireCellIdx >= 0 && st.Fire[cit.fireCellIdx] > 0) {
                    const fw = cellCenterToWorld(cit.fireCellIdx % GW, Math.floor(cit.fireCellIdx / GW));
                    cit.targetX = fw.wx;
                    cit.targetZ = fw.wz;
                    cit.taskState = 6;
                } else {
                    cit.carryKind = 0;
                    assignNextSourceTarget(st, rng, cit);
                    cit.taskState = 0;
                }
                continue;
            }
            if (cit.taskState === 6) {
                cit.carryKind = 0;
                const { gx, gy } = worldToCell(cit.x, cit.z);
                const quenchRad = cit.heroLineage === 'guardian' ? 4 : 2;
                for (let oy = -quenchRad; oy <= quenchRad; oy++) {
                    for (let ox = -quenchRad; ox <= quenchRad; ox++) {
                        st.Fire[clamp(gy + oy, 0, GH - 1) * GW + clamp(gx + ox, 0, GW - 1)] = 0;
                    }
                }
                st.terrainDirty = true;
                cit.bubbleText = '往火头上泼！保住聚落啦！';
                cit.bubbleTimer = 2.8;
                appendCitizenLog(cit, `第 ${st.dayNumber} 日：勇提河水冲入火场，扑灭山火护住乡邻`);
                ancientRealmsEvents.sfx.emit(world, { kind: 'splash', x: cit.x, z: cit.z });
                assignNextSourceTarget(st, rng, cit);
                cit.taskState = 0;
                continue;
            }
            if (cit.taskState === 0) {
                if (Math.hypot(cit.x - ALTAR_POS.x, cit.z - ALTAR_POS.z) < 1.2) {
                    cit.taskState = 4;
                    cit.timer = 1.1;
                    cit.bubbleText = '圣火长明，祈求风调雨顺！';
                    cit.bubbleTimer = 2.5;
                } else {
                    cit.taskState = 1;
                    cit.timer = 0.95 + rng.next() * 0.55;
                }
            } else {
                cit.taskState = 3;
                cit.timer = 0.9 + rng.next() * 0.5;
            }
            continue;
        }

        const dx = navX - cit.x;
        const dz = navZ - cit.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.05) continue;
        const ux = dx / dist;
        const uz = dz / dist;
        const spd = (cit.taskState >= 5 ? 1.38 : 1.0) * cit.speed;
        const step = Math.min(dist, spd * dt);
        const nextX = clamp(cit.x + ux * step, -WORLD_W * 0.45, WORLD_W * 0.45);
        const nextZ = clamp(cit.z + uz * step, -WORLD_D * 0.44, WORLD_D * 0.44);
        const onBridge = isOnBridgeSpan(nextX, nextZ);

        if (!onBridge && sampleWaterDepth(st, nextX, nextZ) > 0.16) {
            if (cit.taskState === 5) {
                cit.carryKind = 4;
                const fw = cellCenterToWorld(Math.max(0, cit.fireCellIdx) % GW, Math.floor(Math.max(0, cit.fireCellIdx) / GW));
                cit.targetX = fw.wx;
                cit.targetZ = fw.wz;
                cit.taskState = 6;
            } else {
                cit.taskState = cit.taskState === 0 ? 1 : 3;
                cit.timer = 0.85;
            }
        } else {
            cit.x = nextX;
            cit.z = nextZ;
            cit.y = onBridge ? sampleBridgeDeckY(cit.x) : sampleSteppedGroundY(st, cit.x, cit.z);
            if (onBridge && !cit.crossedBridge) {
                cit.crossedBridge = true;
                appendCitizenLog(cit, `第 ${st.dayNumber} 日：跨过石拱桥赴河东沃野拓荒`);
            }
            cit.yaw = lerpAngle(cit.yaw, Math.atan2(ux, uz), Math.min(1, dt * 13));
            cit.stepPhase += dt * (cit.taskState >= 5 ? 15.5 : 11.5);
        }
    }

    for (const b of st.buildings) {
        if (b.popBounce < 1) b.popBounce = Math.min(1, b.popBounce + dt * 3.4);
    }

    // 3. Boats & Fish
    const windBoatBoost = st.windTimer > 0 ? 1.55 : 1.0;
    for (const boat of st.boats) {
        boat.bobPhase += dt * 2.5;
        const nextT = boat.riverT + boat.dir * dt * 0.052 * windBoatBoost;
        const candZ = lerp(-6.6, 6.6, clamp(nextT, 0.06, 0.94));
        const candX = riverCenterXAtZ(candZ);
        if (nextT >= 0.93 || nextT <= 0.07 || sampleWaterDepth(st, candX, candZ) < 0.14) {
            boat.dir = -boat.dir;
        } else {
            boat.riverT = nextT;
            const aheadZ = candZ + boat.dir * 0.5;
            const aheadX = riverCenterXAtZ(aheadZ);
            boat.x = candX;
            boat.z = candZ;
            boat.y = sampleSteppedGroundY(st, candX, candZ) + Math.max(0.16, sampleWaterDepth(st, candX, candZ)) - 0.03 + Math.sin(boat.bobPhase) * 0.02;
            boat.yaw = lerpAngle(boat.yaw, Math.atan2(aheadX - candX, aheadZ - candZ), Math.min(1, dt * 6));
        }
    }

    for (const fish of st.fish) {
        fish.swimPhase += dt * 6.5;
        let nextT = fish.riverT + fish.dir * dt * 0.075;
        if (nextT > 0.92 || nextT < 0.08) {
            fish.dir = -fish.dir;
            nextT = clamp(nextT, 0.08, 0.92);
        }
        fish.riverT = nextT;
        const fz = lerp(-6.8, 6.8, nextT);
        const fx = riverCenterXAtZ(fz) + fish.laneOffset + Math.sin(fish.swimPhase) * 0.14;
        fish.x = fx;
        fish.z = fz;
        fish.y = sampleSteppedGroundY(st, fx, fz) + Math.max(0.1, sampleWaterDepth(st, fx, fz) - 0.08);
        fish.yaw = Math.atan2(riverCenterXAtZ(fz + fish.dir * 0.4) + fish.laneOffset - fx, fish.dir * 0.4);
    }
}
