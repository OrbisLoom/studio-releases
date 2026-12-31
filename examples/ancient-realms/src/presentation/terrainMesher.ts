import * as T from 'three';
import {
    ALTAR_POS,
    BASE_TIER,
    BRIDGE_X,
    BRIDGE_Z,
    CELL,
    clamp,
    GH,
    GW,
    LANTERN_COORDS,
    lerp,
    STEP_Y,
    WONDER_POS,
    WORLD_D,
    WORLD_W,
    type AncientRealmsState,
} from '../domain';
import { hash3, shiftHexBrightness, type CivVoxelPalette } from './voxelVolume';

const TERRAIN_AO_TABLE = [0.56, 0.73, 0.87, 1.0] as const;

interface LampSource {
    readonly x: number;
    readonly z: number;
    readonly invRad: number;
    readonly strength: number;
}

export interface VoxelTerrainAndWaterMesher {
    readonly terrainMesh: T.Mesh;
    readonly waterMesh: T.Mesh;
    rebuildTerrain(st: AncientRealmsState, pal: CivVoxelPalette): void;
    rebuildWater(st: AncientRealmsState, pal: CivVoxelPalette): void;
    dispose(): void;
}

export function createVoxelTerrainAndWaterMesher(sharedMat: T.Material): VoxelTerrainAndWaterMesher {
    const MAX_T_QUADS = 18500;
    const tPosArr = new Float32Array(MAX_T_QUADS * 4 * 3);
    const tNormArr = new Float32Array(MAX_T_QUADS * 4 * 3);
    const tColArr = new Float32Array(MAX_T_QUADS * 4 * 3);
    const tIdxArr = new Uint32Array(MAX_T_QUADS * 6);

    const terrainGeo = new T.BufferGeometry();
    const tPosAttr = new T.BufferAttribute(tPosArr, 3);
    const tNormAttr = new T.BufferAttribute(tNormArr, 3);
    const tColAttr = new T.BufferAttribute(tColArr, 3);
    const tIdxAttr = new T.BufferAttribute(tIdxArr, 1);
    tPosAttr.setUsage(T.DynamicDrawUsage);
    tNormAttr.setUsage(T.DynamicDrawUsage);
    tColAttr.setUsage(T.DynamicDrawUsage);
    tIdxAttr.setUsage(T.DynamicDrawUsage);
    terrainGeo.setAttribute('position', tPosAttr);
    terrainGeo.setAttribute('normal', tNormAttr);
    terrainGeo.setAttribute('color', tColAttr);
    terrainGeo.setIndex(tIdxAttr);

    const terrainMesh = new T.Mesh(terrainGeo, sharedMat);
    terrainMesh.name = 'VoxelValleyTerrain';
    terrainMesh.castShadow = true;
    terrainMesh.receiveShadow = true;

    const MAX_W_QUADS = 5800;
    const wPosArr = new Float32Array(MAX_W_QUADS * 4 * 3);
    const wNormArr = new Float32Array(MAX_W_QUADS * 4 * 3);
    const wColArr = new Float32Array(MAX_W_QUADS * 4 * 3);
    const wIdxArr = new Uint32Array(MAX_W_QUADS * 6);

    const waterGeo = new T.BufferGeometry();
    const wPosAttr = new T.BufferAttribute(wPosArr, 3);
    const wNormAttr = new T.BufferAttribute(wNormArr, 3);
    const wColAttr = new T.BufferAttribute(wColArr, 3);
    const wIdxAttr = new T.BufferAttribute(wIdxArr, 1);
    wPosAttr.setUsage(T.DynamicDrawUsage);
    wNormAttr.setUsage(T.DynamicDrawUsage);
    wColAttr.setUsage(T.DynamicDrawUsage);
    wIdxAttr.setUsage(T.DynamicDrawUsage);
    waterGeo.setAttribute('position', wPosAttr);
    waterGeo.setAttribute('normal', wNormAttr);
    waterGeo.setAttribute('color', wColAttr);
    waterGeo.setIndex(wIdxAttr);

    const waterMat = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.81 });
    const waterMesh = new T.Mesh(waterGeo, waterMat);
    waterMesh.name = 'VoxelRiverWater';
    waterMesh.receiveShadow = true;

    const cTmp = new T.Color();
    const cShallow = new T.Color();
    const cDeep = new T.Color();
    const cFoam = new T.Color(0xe6fffb);

    const collectLamps = (st: AncientRealmsState): LampSource[] => {
        const lamps: LampSource[] = [];
        const nightMul = st.timeOfDay === 'night' ? 1.0 : st.timeOfDay === 'dusk' ? 0.52 : 0.0;
        if (nightMul > 0) {
            lamps.push({ x: ALTAR_POS.x, z: ALTAR_POS.z, invRad: 1 / 3.8, strength: 0.95 * nightMul });
            lamps.push({ x: WONDER_POS.x, z: WONDER_POS.z + 1.2, invRad: 1 / 4.4, strength: 0.9 * nightMul });
            for (const [lx, lz] of LANTERN_COORDS) {
                lamps.push({ x: lx, z: lz, invRad: 1 / 2.25, strength: 0.72 * nightMul });
            }
            for (const b of st.buildings) {
                if (b.stage <= 0) continue;
                if (b.kind === 1) lamps.push({ x: b.x, z: b.z + 0.45, invRad: 1 / 2.6, strength: 0.78 * nightMul });
                else if (b.kind === 5) {
                    lamps.push({ x: BRIDGE_X - 1.2, z: BRIDGE_Z, invRad: 1 / 2.8, strength: 0.75 * nightMul });
                    lamps.push({ x: BRIDGE_X + 1.2, z: BRIDGE_Z, invRad: 1 / 2.8, strength: 0.75 * nightMul });
                } else if (b.kind === 6 || b.kind === 8) {
                    lamps.push({ x: b.x, z: b.z, invRad: 1 / 2.8, strength: 0.75 * nightMul });
                }
            }
        }
        if (st.activeFireCount > 0) {
            for (let gy = 0; gy < GH; gy += 2) {
                for (let gx = 0; gx < GW; gx += 2) {
                    const f = st.Fire[gy * GW + gx];
                    if (f > 0.12) {
                        lamps.push({
                            x: -WORLD_W * 0.5 + (gx + 0.5) * CELL,
                            z: -WORLD_D * 0.5 + (gy + 0.5) * CELL,
                            invRad: 1 / 3.1,
                            strength: Math.min(1.15, 0.55 + f * 0.65),
                        });
                    }
                }
            }
        }
        return lamps;
    };

    return {
        terrainMesh,
        waterMesh,
        rebuildTerrain(st, pal) {
            for (let i = 0; i < st.H.length; i++) st.tierGrid[i] = Math.round(st.H[i] / STEP_Y);
            const lamps = collectLamps(st);
            const hasLamps = lamps.length > 0;
            let qCount = 0;

            const tierAt = (gx: number, gy: number): number => {
                const cx = gx < 0 ? 0 : gx >= GW ? GW - 1 : gx;
                const cy = gy < 0 ? 0 : gy >= GH ? GH - 1 : gy;
                return st.tierGrid[cy * GW + cx];
            };

            const evalGlow = (px: number, pz: number, dBit: number): number => {
                if (!hasLamps) return 0;
                let total = 0;
                for (let i = 0; i < lamps.length; i++) {
                    const l = lamps[i];
                    const dx = (px - l.x) * l.invRad;
                    if (dx > 1 || dx < -1) continue;
                    const dz = (pz - l.z) * l.invRad;
                    const d2 = dx * dx + dz * dz;
                    if (d2 < 1) {
                        const fall = 1 - Math.sqrt(d2);
                        total += fall * fall * l.strength;
                    }
                }
                return total <= 0.02 ? 0 : Math.floor(Math.min(1.35, total) * 4.0 + (dBit ? 0.65 : 0.2)) * 0.25;
            };

            const pushVert = (
                vIdx: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number,
                baseR: number, baseG: number, baseB: number, faceShade: number, aoIdx: number, dBit: number,
            ) => {
                const o = vIdx * 3;
                tPosArr[o] = px; tPosArr[o + 1] = py; tPosArr[o + 2] = pz;
                tNormArr[o] = nx; tNormArr[o + 1] = ny; tNormArr[o + 2] = nz;
                const ao = TERRAIN_AO_TABLE[aoIdx];
                const mul = faceShade * ao;
                const cool = 1 - ao;
                let r = baseR * mul * (1 - cool * 0.11);
                let g = baseG * mul * (1 - cool * 0.03);
                let b = baseB * mul * (1 + cool * 0.09);
                if (hasLamps && py >= -0.25) {
                    const glow = evalGlow(px, pz, dBit);
                    if (glow > 0) {
                        const lum = r * 0.33 + g * 0.5 + b * 0.17;
                        const mix = Math.min(0.65, glow * 0.48);
                        r = lerp(r, lum, mix) + glow * 0.52;
                        g = lerp(g, lum, mix) + glow * 0.32;
                        b = lerp(b, lum, mix) + glow * 0.10;
                    }
                }
                tColArr[o] = Math.min(1, r);
                tColArr[o + 1] = Math.min(1, g);
                tColArr[o + 2] = Math.min(1, b);
            };

            const pushQuadIndices = (qIdx: number, flip: boolean) => {
                const v0 = qIdx * 4;
                const io = qIdx * 6;
                if (flip) {
                    tIdxArr[io] = v0 + 1; tIdxArr[io + 1] = v0 + 2; tIdxArr[io + 2] = v0 + 3;
                    tIdxArr[io + 3] = v0 + 1; tIdxArr[io + 4] = v0 + 3; tIdxArr[io + 5] = v0;
                } else {
                    tIdxArr[io] = v0; tIdxArr[io + 1] = v0 + 1; tIdxArr[io + 2] = v0 + 2;
                    tIdxArr[io + 3] = v0; tIdxArr[io + 4] = v0 + 2; tIdxArr[io + 5] = v0 + 3;
                }
            };

            const cornerAO = (gx: number, gy: number, myT: number, dx: number, dz: number): number => {
                const s1 = tierAt(gx + dx, gy) > myT ? 1 : 0;
                const s2 = tierAt(gx, gy + dz) > myT ? 1 : 0;
                if (s1 && s2) return 0;
                const cn = tierAt(gx + dx, gy + dz) > myT ? 1 : 0;
                return 3 - (s1 + s2 + cn);
            };

            const emitSideCourses = (
                gx: number, gy: number, highT: number, lowT: number, moist: number, isRim: boolean,
                nx: number, nz: number, ax: number, az: number, bx: number, bz: number, shade: number,
            ) => {
                const dBit = (gx + gy) & 1;
                for (let ct = lowT; ct < highT; ct++) {
                    if (qCount >= MAX_T_QUADS) return;
                    const h = hash3(gx + 19, ct, gy + 37);
                    let hex: number;
                    if (ct === highT - 1 && highT >= 0) {
                        hex = moist >= 0.42 ? shiftHexBrightness(pal.grassTopB, 0.90) : shiftHexBrightness(pal.dryTopB, 0.92);
                    } else if (ct >= -2) {
                        hex = (ct + dBit) % 2 === 0 ? pal.cliffStrataA : pal.cliffStrataB;
                    } else if (ct >= -5) {
                        hex = shiftHexBrightness(pal.cliffStrataB, 0.76);
                    } else {
                        hex = pal.bedrock;
                    }
                    cTmp.setHex(shiftHexBrightness(hex, 1 + (h - 0.5) * 0.07));
                    const botAO = !isRim && ct === lowT ? 1 : 3;
                    const y0 = ct * STEP_Y;
                    const y1 = (ct + 1) * STEP_Y;
                    const vBase = qCount * 4;
                    pushVert(vBase + 0, ax, y0, az, nx, 0, nz, cTmp.r, cTmp.g, cTmp.b, shade, botAO, dBit);
                    pushVert(vBase + 1, bx, y0, bz, nx, 0, nz, cTmp.r, cTmp.g, cTmp.b, shade, botAO, dBit);
                    pushVert(vBase + 2, bx, y1, bz, nx, 0, nz, cTmp.r, cTmp.g, cTmp.b, shade, 3, dBit);
                    pushVert(vBase + 3, ax, y1, az, nx, 0, nz, cTmp.r, cTmp.g, cTmp.b, shade, 3, dBit);
                    pushQuadIndices(qCount, false);
                    qCount++;
                }
            };

            for (let gy = 0; gy < GH; gy++) {
                const z0 = -WORLD_D * 0.5 + gy * CELL;
                const z1 = z0 + CELL;
                for (let gx = 0; gx < GW; gx++) {
                    if (qCount >= MAX_T_QUADS - 16) break;
                    const x0 = -WORLD_W * 0.5 + gx * CELL;
                    const x1 = x0 + CELL;
                    const i = gy * GW + gx;
                    const myT = st.tierGrid[i];
                    const moist = st.M[i];
                    const yTop = myT * STEP_Y;
                    const checker = (gx + gy) & 1;
                    const h = hash3(gx, myT, gy);

                    let topHex: number;
                    if (st.Fire[i] > 0.08) topHex = checker ? 0x451a03 : 0x7c2d12;
                    else if (st.roadGrid[i] === 1 && myT >= 1 && st.W[i] < 0.03) topHex = shiftHexBrightness(checker ? pal.roadA : pal.roadB, 1 + (h - 0.5) * 0.05);
                    else if (myT <= -1) topHex = shiftHexBrightness(checker ? pal.dryTopB : pal.cliffStrataB, 0.74);
                    else if (myT >= 6) topHex = checker ? pal.cliffStrataA : pal.cliffStrataB;
                    else {
                        const isLush = moist >= 0.36 + (checker ? 0.08 : 0) + (h - 0.5) * 0.08;
                        topHex = isLush ? (checker ? pal.grassTopA : pal.grassTopB) : checker ? pal.dryTopA : pal.dryTopB;
                        if (isLush && myT >= 1 && myT <= 3 && h > 0.958) topHex = h > 0.982 ? 0xfacc15 : shiftHexBrightness(pal.grassTopA, 1.18);
                        topHex = shiftHexBrightness(topHex, 1 + (h - 0.5) * 0.06);
                    }
                    cTmp.setHex(topHex);

                    const ao0 = cornerAO(gx, gy, myT, -1, 1);
                    const ao1 = cornerAO(gx, gy, myT, 1, 1);
                    const ao2 = cornerAO(gx, gy, myT, 1, -1);
                    const ao3 = cornerAO(gx, gy, myT, -1, -1);
                    const vBase = qCount * 4;
                    pushVert(vBase + 0, x0, yTop, z1, 0, 1, 0, cTmp.r, cTmp.g, cTmp.b, 1.03, ao0, checker);
                    pushVert(vBase + 1, x1, yTop, z1, 0, 1, 0, cTmp.r, cTmp.g, cTmp.b, 1.03, ao1, checker);
                    pushVert(vBase + 2, x1, yTop, z0, 0, 1, 0, cTmp.r, cTmp.g, cTmp.b, 1.03, ao2, checker);
                    pushVert(vBase + 3, x0, yTop, z0, 0, 1, 0, cTmp.r, cTmp.g, cTmp.b, 1.03, ao3, checker);
                    pushQuadIndices(qCount, ao0 + ao2 < ao1 + ao3);
                    qCount++;

                    const nbS = gy === GH - 1 ? BASE_TIER : st.tierGrid[(gy + 1) * GW + gx];
                    if (myT > nbS) emitSideCourses(gx, gy, myT, nbS, moist, gy === GH - 1, 0, 1, x0, z1, x1, z1, 0.94);
                    const nbN = gy === 0 ? BASE_TIER : st.tierGrid[(gy - 1) * GW + gx];
                    if (myT > nbN) emitSideCourses(gx, gy, myT, nbN, moist, gy === 0, 0, -1, x1, z0, x0, z0, 0.76);
                    const nbW = gx === 0 ? BASE_TIER : st.tierGrid[gy * GW + (gx - 1)];
                    if (myT > nbW) emitSideCourses(gx, gy, myT, nbW, moist, gx === 0, -1, 0, x0, z0, x0, z1, 0.88);
                    const nbE = gx === GW - 1 ? BASE_TIER : st.tierGrid[gy * GW + (gx + 1)];
                    if (myT > nbE) emitSideCourses(gx, gy, myT, nbE, moist, gx === GW - 1, 1, 0, x1, z1, x1, z0, 0.72);
                }
            }

            terrainGeo.setDrawRange(0, qCount * 6);
            tPosAttr.needsUpdate = true;
            tNormAttr.needsUpdate = true;
            tColAttr.needsUpdate = true;
            tIdxAttr.needsUpdate = true;
            terrainGeo.computeBoundingSphere();
            st.terrainDirty = false;
            st.waterDirty = true;
        },

        rebuildWater(st, pal) {
            let qCount = 0;
            cShallow.setHex(pal.waterShallow);
            cDeep.setHex(pal.waterDeep);
            const animTick = Math.floor(st.simClock * 3.5);

            const surfAt = (gx: number, gy: number) => {
                if (gx < 0 || gx >= GW || gy < 0 || gy >= GH) return { wet: false, ySurf: BASE_TIER * STEP_Y, yBed: BASE_TIER * STEP_Y };
                const i = gy * GW + gx;
                const w = st.W[i];
                const yBed = st.tierGrid[i] * STEP_Y;
                if (w <= 0.032) return { wet: false, ySurf: yBed, yBed };
                const ripple = Math.sin(st.simClock * 2.8 + gx * 0.65 + gy * 0.45) * 0.014;
                const quant = Math.round((st.H[i] + w) / 0.065) * 0.065 + ripple;
                return { wet: true, ySurf: Math.max(yBed + 0.075, quant), yBed };
            };

            const emitW = (
                ax: number, ay: number, az: number, bx: number, by: number, bz: number,
                cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
                nx: number, ny: number, nz: number, r: number, g: number, b: number,
            ) => {
                if (qCount >= MAX_W_QUADS) return;
                const v0 = qCount * 4;
                const pts = [[ax, ay, az], [bx, by, bz], [cx, cy, cz], [dx, dy, dz]];
                for (let k = 0; k < 4; k++) {
                    const o = (v0 + k) * 3;
                    wPosArr[o] = pts[k][0]; wPosArr[o + 1] = pts[k][1]; wPosArr[o + 2] = pts[k][2];
                    wNormArr[o] = nx; wNormArr[o + 1] = ny; wNormArr[o + 2] = nz;
                    wColArr[o] = r; wColArr[o + 1] = g; wColArr[o + 2] = b;
                }
                const io = qCount * 6;
                wIdxArr[io] = v0; wIdxArr[io + 1] = v0 + 1; wIdxArr[io + 2] = v0 + 2;
                wIdxArr[io + 3] = v0; wIdxArr[io + 4] = v0 + 2; wIdxArr[io + 5] = v0 + 3;
                qCount++;
            };

            for (let gy = 0; gy < GH; gy++) {
                const z0 = -WORLD_D * 0.5 + gy * CELL;
                const z1 = z0 + CELL;
                for (let gx = 0; gx < GW; gx++) {
                    const cur = surfAt(gx, gy);
                    if (!cur.wet) continue;
                    const x0 = -WORLD_W * 0.5 + gx * CELL;
                    const x1 = x0 + CELL;
                    const nbS = surfAt(gx, gy + 1);
                    const nbN = surfAt(gx, gy - 1);
                    const nbW = surfAt(gx - 1, gy);
                    const nbE = surfAt(gx + 1, gy);
                    const touchesShore = (gy < GH - 1 && !nbS.wet) || (gy > 0 && !nbN.wet) || (gx > 0 && !nbW.wet) || (gx < GW - 1 && !nbE.wet);
                    const isRim = gy === GH - 1 || gy === 0 || gx === 0 || gx === GW - 1;
                    const checker = (gx + gy) & 1;
                    const depthT = clamp((cur.ySurf - cur.yBed - 0.08) / 0.52 + (checker ? 0.06 : -0.04), 0, 1);
                    cTmp.copy(cShallow).lerp(cDeep, depthT);

                    if (st.timeOfDay !== 'day' && Math.abs((z0 + z1) * 0.5 - BRIDGE_Z) < 2.2) {
                        cTmp.lerp(new T.Color(0xfbbf24), checker ? 0.22 : 0.10);
                    }
                    if (isRim) cTmp.lerp(cFoam, 0.52);
                    else if (touchesShore) cTmp.lerp(cFoam, checker ? 0.42 : 0.24);
                    else if (((gy - animTick) & 7) === 0 && ((gx + gy) & 3) === 0) cTmp.lerp(cFoam, 0.30);

                    emitW(x0, cur.ySurf, z1, x1, cur.ySurf, z1, x1, cur.ySurf, z0, x0, cur.ySurf, z0, 0, 1, 0, cTmp.r, cTmp.g, cTmp.b);

                    const sr = cTmp.r * 0.86; const sg = cTmp.g * 0.92; const sb = Math.min(1, cTmp.b * 0.98);
                    if (gy === GH - 1) emitW(x0, cur.yBed, z1, x1, cur.yBed, z1, x1, cur.ySurf, z1, x0, cur.ySurf, z1, 0, 0, 1, sr, sg, sb);
                    else if (nbS.wet && cur.ySurf > nbS.ySurf + 0.025) emitW(x0, nbS.ySurf, z1, x1, nbS.ySurf, z1, x1, cur.ySurf, z1, x0, cur.ySurf, z1, 0, 0, 1, 0.88, 0.98, 1.0);
                    if (gy === 0) emitW(x1, cur.yBed, z0, x0, cur.yBed, z0, x0, cur.ySurf, z0, x1, cur.ySurf, z0, 0, 0, -1, sr * 0.9, sg * 0.9, sb);
                    if (gx === 0) emitW(x0, cur.yBed, z0, x0, cur.yBed, z1, x0, cur.ySurf, z1, x0, cur.ySurf, z0, -1, 0, 0, sr, sg, sb);
                    if (gx === GW - 1) emitW(x1, cur.yBed, z1, x1, cur.yBed, z0, x1, cur.ySurf, z0, x1, cur.ySurf, z1, 1, 0, 0, sr * 0.85, sg * 0.88, sb);
                }
            }

            waterGeo.setDrawRange(0, qCount * 6);
            wPosAttr.needsUpdate = true;
            wNormAttr.needsUpdate = true;
            wColAttr.needsUpdate = true;
            wIdxAttr.needsUpdate = true;
            waterGeo.computeBoundingSphere();
            st.waterDirty = false;
        },

        dispose() {
            terrainGeo.dispose();
            waterGeo.dispose();
            waterMat.dispose();
        },
    };
}
