import * as T from 'three';
import { WONDER_MAX_VOXEL_Y, type CivId } from '../domain';
import { CIV_VOXEL_PALETTES, compileVoxelGeometry, shiftHexBrightness, VoxelVolume } from './voxelVolume';

const geoCache = new Map<string, T.BufferGeometry>();

function cachedVoxel(key: string, build: () => T.BufferGeometry): T.BufferGeometry {
    const hit = geoCache.get(key);
    if (hit) return hit;
    const g = build();
    geoCache.set(key, g);
    return g;
}

export interface CitizenVoxelGeometries {
    readonly head: T.BufferGeometry;
    readonly torso: T.BufferGeometry;
    readonly limb: T.BufferGeometry;
    readonly toolArm: T.BufferGeometry;
    readonly heroHalo: T.BufferGeometry;
}

export function getCitizenVoxelGeometries(civ: CivId, role: number, skinHex: number): CitizenVoxelGeometries {
    const pal = CIV_VOXEL_PALETTES[civ];
    const vs = 0.058;

    const head = cachedVoxel(`cit_head_${civ}_${role}_${skinHex}`, () => {
        const v = new VoxelVolume(9, 10, 9);
        v.box(2, 0, 2, 6, 4, 6, skinHex, 0.025);
        v.set(3, 2, 6, 0x18181b, 0);
        v.set(5, 2, 6, 0x18181b, 0);
        v.set(1, 2, 4, shiftHexBrightness(skinHex, 0.92), 0);
        v.set(7, 2, 4, shiftHexBrightness(skinHex, 0.92), 0);

        if (civ === 'huaxia') {
            if (role === 1 || role === 3) {
                v.box(0, 5, 0, 8, 5, 8, pal.hatMain, 0.05);
                v.box(2, 6, 2, 6, 6, 6, pal.hatMain, 0.05);
                v.box(3, 7, 3, 5, 7, 5, shiftHexBrightness(pal.hatMain, 1.08), 0.03);
            } else {
                v.box(2, 4, 2, 6, 5, 5, 0x1f242d, 0.03);
                v.box(2, 4, 2, 2, 4, 6, 0x1f242d, 0);
                v.box(6, 4, 2, 6, 4, 6, 0x1f242d, 0);
                v.box(3, 6, 3, 5, 7, 5, pal.hatAccent, 0.03);
                v.box(2, 7, 4, 6, 7, 4, pal.gold, 0);
            }
        } else if (civ === 'egypt') {
            for (let y = 1; y <= 6; y++) {
                const col = y % 2 === 0 ? pal.hatMain : pal.hatAccent;
                if (y >= 5) v.box(1, y, 1, 7, y, 6, col, 0.02);
                else {
                    v.box(1, y, 2, 1, y, 5, col, 0.02);
                    v.box(7, y, 2, 7, y, 5, col, 0.02);
                    v.box(2, y, 1, 6, y, 1, col, 0.02);
                }
            }
            v.set(4, 5, 7, pal.gold, 0);
            v.set(4, 6, 7, pal.gold, 0);
        } else if (civ === 'greece') {
            if (role === 0 || role === 2) {
                v.box(2, 4, 1, 6, 6, 6, pal.hatMain, 0.03);
                v.box(1, 2, 2, 1, 5, 5, pal.hatMain, 0.03);
                v.box(7, 2, 2, 7, 5, 5, pal.hatMain, 0.03);
                v.box(4, 7, 1, 4, 8, 6, pal.hatAccent, 0.04);
                v.box(4, 5, 0, 4, 7, 1, pal.hatAccent, 0.04);
            } else {
                v.box(2, 4, 1, 6, 5, 5, 0x5c3a21, 0.04);
                v.box(1, 5, 1, 7, 5, 7, pal.gold, 0.03);
                v.clearBox(2, 5, 2, 6, 5, 6);
                v.box(2, 5, 2, 6, 5, 5, 0x5c3a21, 0.04);
            }
        } else {
            v.box(2, 4, 1, 6, 4, 5, 0x1c1917, 0.03);
            v.box(2, 0, 5, 2, 1, 6, 0x1c1917, 0.03);
            v.box(6, 0, 5, 6, 1, 6, 0x1c1917, 0.03);
            v.box(2, 5, 2, 6, 5, 6, pal.hatAccent, 0.02);
            v.box(2, 6, 2, 6, 7, 6, pal.hatMain, 0.03);
            v.box(3, 8, 3, 5, 8, 5, pal.gold, 0.02);
        }
        return compileVoxelGeometry(v, { voxelSize: vs });
    });

    const torso = cachedVoxel(`cit_torso_${civ}_${role}`, () => {
        const v = new VoxelVolume(7, 6, 5);
        const main = role % 2 === 0 ? pal.tunicA : pal.tunicB;
        const sub = role % 2 === 0 ? pal.tunicB : pal.tunicA;
        v.box(1, 0, 1, 5, 5, 3, main, 0.03);
        v.box(1, 1, 1, 5, 1, 3, shiftHexBrightness(sub, 0.9), 0.02);
        v.set(3, 1, 4, pal.gold, 0);
        v.box(2, 5, 1, 4, 5, 4, pal.gold, 0.02);
        return compileVoxelGeometry(v, { voxelSize: vs });
    });

    const limb = cachedVoxel(`cit_limb_${skinHex}`, () => {
        const v = new VoxelVolume(2, 4, 2);
        v.box(0, 1, 0, 1, 3, 1, skinHex, 0.02);
        v.box(0, 0, 0, 1, 0, 1, 0x5c3d24, 0.02);
        return compileVoxelGeometry(v, { voxelSize: vs, pivotY: 0.85 });
    });

    const toolArm = cachedVoxel(`cit_toolarm_${skinHex}`, () => {
        const v = new VoxelVolume(3, 5, 6);
        v.box(1, 1, 1, 2, 4, 2, skinHex, 0.02);
        v.box(1, 1, 2, 1, 1, 5, 0x7c4e2d, 0.03);
        v.box(0, 0, 5, 2, 2, 5, 0xd4a853, 0.03);
        return compileVoxelGeometry(v, { voxelSize: vs, pivotY: 0.85, pivotZ: 0.3 });
    });

    // Gleaming Voxel Star-Halo floating above Chosen Hero (`天命之子`)!
    const heroHalo = cachedVoxel('cit_hero_halo', () => {
        const v = new VoxelVolume(7, 2, 7);
        for (let i = 1; i <= 5; i++) {
            v.set(i, 0, 1, 0xfde047, 0);
            v.set(i, 0, 5, 0xfde047, 0);
            v.set(1, 0, i, 0xfde047, 0);
            v.set(5, 0, i, 0xfde047, 0);
        }
        v.set(3, 1, 1, 0xfef08a, 0);
        v.set(3, 1, 5, 0xfef08a, 0);
        v.set(1, 1, 3, 0xfef08a, 0);
        v.set(5, 1, 3, 0xfef08a, 0);
        return compileVoxelGeometry(v, { voxelSize: 0.052 });
    });

    return { head, torso, limb, toolArm, heroHalo };
}

export function getCargoVoxelGeometry(kind: 'wood' | 'stone' | 'crop' | 'water'): T.BufferGeometry {
    return cachedVoxel(`cargo_${kind}`, () => {
        const vs = 0.055;
        if (kind === 'wood') {
            const v = new VoxelVolume(6, 3, 3);
            v.box(0, 0, 0, 5, 1, 1, 0x78492a, 0.05);
            v.box(0, 1, 1, 5, 2, 2, 0x8f5934, 0.05);
            v.set(0, 0, 0, 0xd6b384, 0);
            v.set(5, 0, 0, 0xd6b384, 0);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        if (kind === 'stone') {
            const v = new VoxelVolume(4, 3, 4);
            v.box(0, 0, 0, 3, 2, 3, 0xd8d2c5, 0.05);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        if (kind === 'crop') {
            const v = new VoxelVolume(5, 3, 4);
            v.box(0, 0, 0, 4, 2, 3, 0xeab308, 0.06);
            v.box(2, 0, 0, 2, 2, 3, 0xb45309, 0);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        const v = new VoxelVolume(4, 4, 4);
        v.box(0, 0, 0, 3, 3, 3, 0x855836, 0.04);
        v.box(1, 2, 1, 2, 3, 2, 0x38bdf8, 0.02);
        return compileVoxelGeometry(v, { voxelSize: vs });
    });
}

export function getTreeVoxelGeometry(civ: CivId, variant: number): T.BufferGeometry {
    return cachedVoxel(`tree_${civ}_${variant}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const vs = 0.095;
        if (civ === 'egypt') {
            const v = new VoxelVolume(15, 17, 15);
            for (let y = 0; y < 12; y++) {
                const lean = y > 4 ? 1 : 0;
                v.box(7 + lean, y, 7, 8 + lean, y, 8, y % 2 === 0 ? 0x8c5e3b : 0x734b2e, 0.03);
            }
            const cx = 8; const cz = 7;
            v.set(cx - 1, 11, cz, pal.gold, 0);
            v.set(cx + 2, 11, cz + 1, pal.gold, 0);
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
                for (let s = 0; s <= 5; s++) {
                    const drop = s >= 4 ? 2 : s >= 2 ? 1 : 0;
                    v.box(cx + dx * s, 13 - drop, cz + dz * s, cx + dx * s + (dx === 0 ? 1 : 0), 13 - drop, cz + dz * s + (dz === 0 ? 1 : 0), s <= 2 ? pal.leafBright : pal.leafDark, 0.04);
                }
            }
            v.box(cx - 1, 14, cz - 1, cx + 1, 14, cz + 1, pal.leafBright, 0.04);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        if (civ === 'greece' && variant === 1) {
            const v = new VoxelVolume(9, 19, 9);
            v.box(4, 0, 4, 4, 3, 4, 0x6b472e, 0.03);
            v.ellipsoid(4, 8, 4, 2.7, 5.2, 2.7, pal.leafDark, pal.leafBright);
            v.ellipsoid(4, 14, 4, 1.7, 3.6, 1.7, pal.leafDark, pal.leafBright);
            v.set(4, 18, 4, pal.leafBright, 0);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        if (civ === 'huaxia' && variant === 0) {
            const v = new VoxelVolume(15, 16, 15);
            v.box(6, 0, 6, 8, 4, 8, 0x62412b, 0.04);
            v.box(7, 4, 6, 9, 8, 8, 0x62412b, 0.04);
            v.box(5, 7, 6, 7, 11, 7, 0x62412b, 0.04);
            v.ellipsoid(10, 8, 7, 3.6, 1.6, 3.4, pal.leafDark, pal.leafBright);
            v.ellipsoid(4, 10, 7, 3.4, 1.6, 3.2, pal.leafDark, pal.leafBright);
            v.ellipsoid(7, 13, 7, 4.0, 1.8, 3.8, pal.leafDark, pal.leafBright);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        const v = new VoxelVolume(13, 15, 13);
        v.box(5, 0, 5, 7, 5, 7, 0x6b4831, 0.04);
        v.ellipsoid(6, 9, 6, 4.4, 3.4, 4.4, pal.leafDark, pal.leafBright);
        v.ellipsoid(4, 8, 8, 2.8, 2.4, 2.8, pal.leafDark, pal.leafBright);
        v.ellipsoid(8, 10, 5, 2.8, 2.5, 2.8, pal.leafDark, pal.leafBright);
        if (civ === 'babylon') {
            v.set(4, 8, 10, 0xe11d48, 0);
            v.set(8, 9, 9, 0xe11d48, 0);
            v.set(9, 8, 6, 0xe11d48, 0);
        }
        return compileVoxelGeometry(v, { voxelSize: vs });
    });
}

export function getHouseVoxelGeometry(civ: CivId, stage: number): T.BufferGeometry {
    return cachedVoxel(`house_${civ}_${stage}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const vs = 0.092;
        const v = new VoxelVolume(16, 15, 14);
        v.box(1, 0, 1, 14, 1, 12, pal.cliffStrataA, 0.05);
        if (stage === 0) {
            v.box(2, 2, 2, 13, 3, 11, pal.wallMain, 0.04);
            v.clearBox(3, 2, 3, 12, 3, 10);
            for (const [px, pz] of [[2, 2], [13, 2], [2, 11], [13, 11]]) v.box(px, 2, pz, px, 8, pz, 0x855634, 0.04);
            return compileVoxelGeometry(v, { voxelSize: vs });
        }
        v.box(2, 2, 2, 13, 7, 11, pal.wallMain, 0.035);
        v.clearBox(6, 2, 10, 9, 5, 11);
        v.box(7, 2, 10, 8, 5, 10, 0x3b2618, 0);
        v.box(3, 4, 11, 4, 5, 11, 0xfbbf24, 0);
        v.box(11, 4, 11, 12, 5, 11, 0xfbbf24, 0);
        v.box(2, 4, 6, 2, 5, 7, 0xfbbf24, 0);

        if (civ === 'huaxia') {
            for (const [px, pz] of [[2, 2], [13, 2], [2, 11], [13, 11]]) v.box(px, 2, pz, px, 7, pz, pal.wallTrim, 0.02);
            for (let s = 0; s < 5; s++) v.box(s, 8 + s, 1 + s, 15 - s, 8 + s, 12 - s, pal.roofMain, 0.04);
            v.set(0, 9, 1, pal.roofMain, 0); v.set(15, 9, 1, pal.roofMain, 0);
            v.set(0, 9, 12, pal.roofMain, 0); v.set(15, 9, 12, pal.roofMain, 0);
            v.box(3, 12, 6, 12, 12, 7, pal.roofRidge, 0.02);
        } else if (civ === 'egypt') {
            v.box(1, 8, 1, 14, 8, 12, pal.roofMain, 0.04);
            v.box(2, 7, 2, 13, 7, 11, pal.roofRidge, 0.03);
            v.box(4, 6, 12, 11, 6, 13, 0x2299aa, 0.03);
            v.box(4, 2, 13, 4, 5, 13, 0x7c4e2d, 0);
            v.box(11, 2, 13, 11, 5, 13, 0x7c4e2d, 0);
            v.box(3, 9, 4, 4, 10, 5, 0xb86f3c, 0.04);
        } else if (civ === 'greece') {
            v.box(5, 2, 12, 5, 7, 12, pal.wallMain, 0.02);
            v.box(10, 2, 12, 10, 7, 12, pal.wallMain, 0.02);
            for (let s = 0; s < 4; s++) v.box(1, 8 + s, 1 + s, 14, 8 + s, 12 - s, pal.roofMain, 0.045);
            v.box(1, 11, 6, 14, 11, 7, pal.roofRidge, 0.02);
        } else {
            v.box(2, 8, 2, 13, 8, 11, pal.roofMain, 0.03);
            for (let x = 2; x <= 13; x += 2) { v.set(x, 9, 2, pal.roofMain, 0); v.set(x, 9, 11, pal.roofMain, 0); }
            v.set(5, 9, 11, pal.gold, 0); v.set(10, 9, 11, pal.gold, 0);
            v.ellipsoid(9, 10, 6, 2.4, 1.8, 2.2, pal.leafDark, pal.leafBright);
        }
        return compileVoxelGeometry(v, { voxelSize: vs });
    });
}

export function getFarmVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`farm_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(16, 5, 14);
        v.box(0, 0, 0, 15, 0, 13, pal.cliffStrataB, 0.04);
        const furrowWater = civ === 'huaxia' ? 0x38bdf8 : 0x5c4028;
        for (let z = 1; z <= 12; z++) {
            const isCh = z % 3 === 0;
            v.box(1, 0, z, 14, 0, z, isCh ? furrowWater : 0x6b4b32, 0.04);
            if (!isCh) {
                for (let x = 2; x <= 13; x += 2) v.box(x, 1, z, x, 2 + ((x + z) & 1), z, pal.crop, 0.06);
            }
        }
        return compileVoxelGeometry(v, { voxelSize: 0.095 });
    });
}

export function getGranaryVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`granary_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(15, 15, 15);
        v.box(1, 0, 1, 13, 1, 13, pal.cliffStrataA, 0.04);
        v.ellipsoid(7, 5, 7, 5.2, 4.2, 5.2, pal.wallMain, pal.wallMain, 0.035);
        v.ellipsoid(7, 10, 7, 5.6, 2.8, 5.6, pal.roofMain, shiftHexBrightness(pal.roofMain, 1.08), 0.04);
        v.box(6, 2, 11, 8, 5, 12, 0x452c1b, 0);
        v.box(6, 13, 6, 8, 13, 8, pal.gold, 0.02);
        return compileVoxelGeometry(v, { voxelSize: 0.092 });
    });
}

export function getQuarryVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`quarry_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(16, 11, 14);
        v.box(1, 0, 1, 11, 4, 11, pal.cliffStrataB, 0.05);
        v.box(2, 5, 2, 8, 8, 8, pal.cliffStrataA, 0.05);
        v.box(3, 9, 3, 6, 10, 6, pal.wallMain, 0.04);
        v.clearBox(7, 3, 7, 11, 8, 11);
        v.box(11, 0, 8, 14, 2, 11, pal.wallMain, 0.03);
        v.box(12, 3, 9, 14, 4, 11, pal.gold, 0.03);
        return compileVoxelGeometry(v, { voxelSize: 0.105 });
    });
}

export function getBoatVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`boat_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(9, 15, 17);
        v.box(2, 0, 3, 6, 1, 13, 0x6b4226, 0.04);
        v.box(1, 1, 2, 7, 2, 14, 0x825232, 0.04);
        v.clearBox(2, 2, 4, 6, 2, 12);
        v.box(3, 2, 0, 5, 4, 2, 0x825232, 0.03);
        v.box(3, 2, 14, 5, 4, 16, pal.gold, 0.03);
        v.box(4, 1, 8, 4, 13, 8, 0x4a2e1b, 0.02);
        v.box(1, 5, 9, 7, 11, 9, pal.sail, 0.03);
        v.box(1, 7, 10, 7, 9, 10, pal.sail, 0.03);
        v.clearBox(1, 7, 9, 7, 9, 9);
        v.box(2, 9, 10, 6, 9, 10, pal.tunicB, 0.02);
        v.box(4, 13, 5, 4, 14, 8, pal.tunicB, 0.02);
        return compileVoxelGeometry(v, { voxelSize: 0.074 });
    });
}

function buildRawWonderVolume(civ: CivId): VoxelVolume {
    const pal = CIV_VOXEL_PALETTES[civ];
    const v = new VoxelVolume(32, WONDER_MAX_VOXEL_Y, 28);
    v.box(1, 0, 1, 30, 2, 26, pal.cliffStrataA, 0.045);

    if (civ === 'huaxia') {
        v.box(3, 3, 3, 28, 7, 23, pal.wallMain, 0.03);
        for (let x = 3; x <= 28; x += 3) { v.set(x, 8, 3, pal.wallMain, 0); v.set(x, 8, 23, pal.wallMain, 0); }
        for (let s = 0; s < 4; s++) {
            v.box(12, 3 + s, 26 - s, 19, 3 + s, 26 - s, pal.wallMain, 0.02);
            v.box(14, 3 + s, 26 - s, 17, 3 + s, 26 - s, pal.gold, 0.02);
        }
        v.box(6, 8, 6, 25, 14, 20, 0xb83324, 0.03);
        v.box(13, 8, 20, 18, 12, 20, pal.gold, 0.03);
        for (const px of [6, 10, 14, 17, 21, 25]) v.box(px, 8, 21, px, 13, 21, 0xd64131, 0.02);
        for (let s = 0; s < 3; s++) v.box(3 + s * 2, 15 + s, 4 + s * 2, 28 - s * 2, 15 + s, 22 - s * 2, pal.roofMain, 0.04);
        v.set(3, 16, 4, pal.gold, 0); v.set(28, 16, 4, pal.gold, 0);
        v.set(3, 16, 22, pal.gold, 0); v.set(28, 16, 22, pal.gold, 0);
        v.box(9, 18, 8, 22, 20, 18, 0xc83b2b, 0.03);
        v.box(14, 18, 18, 17, 20, 18, pal.gold, 0.02);
        for (let s = 0; s < 4; s++) v.box(6 + s * 2, 21 + s, 6 + s * 2, 25 - s * 2, 21 + s, 20 - s * 2, pal.roofMain, 0.04);
        v.set(6, 22, 6, pal.gold, 0); v.set(25, 22, 6, pal.gold, 0);
        v.set(6, 22, 20, pal.gold, 0); v.set(25, 22, 20, pal.gold, 0);
        v.box(11, 24, 12, 20, 25, 14, pal.gold, 0.02);
        return v;
    }

    if (civ === 'egypt') {
        for (let step = 0; step < 12; step++) {
            const half = 12 - step;
            const y0 = 3 + step * 2;
            const isGold = step >= 9;
            v.box(16 - half, y0, 13 - half, 15 + half, Math.min(25, y0 + 1), 12 + half, isGold ? pal.gold : pal.wallMain, isGold ? 0.02 : 0.045);
        }
        v.box(12, 3, 21, 19, 8, 24, pal.wallTrim, 0.04);
        v.box(12, 8, 21, 19, 8, 24, pal.roofRidge, 0.02);
        v.clearBox(14, 3, 22, 17, 6, 24);
        v.box(15, 3, 22, 16, 5, 22, pal.gold, 0);
        for (const ox of [6, 25]) {
            v.box(ox - 1, 3, 22, ox + 1, 5, 24, pal.wallTrim, 0.03);
            v.box(ox, 6, 23, ox, 14, 23, pal.wallMain, 0.03);
            v.box(ox, 15, 23, ox, 16, 23, pal.gold, 0);
        }
        return v;
    }

    if (civ === 'greece') {
        v.box(2, 3, 3, 29, 3, 24, pal.wallTrim, 0.02);
        v.box(3, 4, 4, 28, 5, 23, pal.wallMain, 0.025);
        v.box(8, 6, 8, 23, 15, 19, 0xe5dfd3, 0.03);
        v.clearBox(14, 6, 18, 17, 12, 19);
        v.box(15, 7, 16, 16, 12, 16, pal.gold, 0.02);
        for (const cx of [4, 9, 13, 18, 22, 27]) {
            for (const cz of [5, 21]) {
                v.box(cx, 6, cz, cx + 1, 15, cz + 1, pal.wallMain, 0.02);
                v.box(cx, 15, cz, cx + 1, 15, cz + 1, pal.wallTrim, 0);
            }
        }
        for (const cz of [9, 13, 17]) {
            for (const cx of [4, 27]) v.box(cx, 6, cz, cx + 1, 15, cz + 1, pal.wallMain, 0.02);
        }
        v.box(3, 16, 4, 28, 17, 23, pal.wallMain, 0.02);
        for (let x = 5; x <= 26; x += 3) { v.set(x, 17, 23, 0x2563eb, 0); v.set(x + 1, 17, 23, pal.gold, 0); }
        for (let s = 0; s < 6; s++) {
            const x0 = 3 + s * 2; const x1 = 28 - s * 2;
            v.box(x0, 18 + s, 4, x1, 18 + s, 23, pal.roofMain, 0.045);
            v.box(x0 + 1, 18 + s, 23, x1 - 1, 18 + s, 23, pal.wallMain, 0.02);
            v.box(x0 + 1, 18 + s, 4, x1 - 1, 18 + s, 4, pal.wallMain, 0.02);
        }
        v.box(15, 24, 23, 16, 25, 23, pal.gold, 0);
        v.box(15, 24, 4, 16, 24, 23, pal.roofRidge, 0.02);
        return v;
    }

    const tiers: ReadonlyArray<readonly [number, number, number, number, number]> = [
        [3, 28, 3, 8, pal.wallMain],
        [6, 25, 9, 14, 0xd49b62],
        [9, 22, 15, 19, 0xc4884d],
        [12, 19, 20, 24, pal.roofMain],
    ];
    for (let t = 0; t < tiers.length; t++) {
        const [x0, x1, y0, y1, col] = tiers[t];
        const z0 = x0; const z1 = 27 - x0;
        v.box(x0, y0, z0, x1, y1, z1, col, 0.04);
        if (t < 3) {
            for (let x = x0; x <= x1; x += 2) { v.set(x, y1 + 1, z1, pal.roofMain, 0); v.set(x, y1 + 1, z0, pal.roofMain, 0); }
            v.ellipsoid(x0 + 2, y1 + 2, z1 - 1, 2.4, 1.9, 2.2, pal.leafDark, pal.leafBright);
            v.ellipsoid(x1 - 2, y1 + 2, z1 - 1, 2.4, 1.9, 2.2, pal.leafDark, pal.leafBright);
            v.ellipsoid(x0 + 2, y1 + 2, z0 + 2, 2.2, 1.8, 2.0, pal.leafDark, pal.leafBright);
            v.ellipsoid(x1 - 2, y1 + 2, z0 + 2, 2.2, 1.8, 2.0, pal.leafDark, pal.leafBright);
        }
    }
    for (let s = 0; s < 17; s++) {
        const z = Math.min(26, 26 - Math.floor(s * 0.65));
        v.box(14, 3 + s, z, 17, 3 + s, z + 1, pal.gold, 0.025);
    }
    v.box(9, 3, 21, 10, 15, 22, 0x38bdf8, 0.03);
    v.box(9, 3, 23, 10, 9, 24, 0x7dd3fc, 0.03);
    v.box(14, 24, 12, 17, 25, 15, pal.gold, 0.02);
    return v;
}

const rawWonderVolumes = new Map<CivId, VoxelVolume>();

export function getWonderVoxelGeometry(civ: CivId, progressPct: number): T.BufferGeometry {
    const clampedPct = Math.max(12, Math.min(100, Math.round(progressPct)));
    const maxY = clampedPct >= 100 ? WONDER_MAX_VOXEL_Y : Math.max(4, Math.round((clampedPct / 100) * WONDER_MAX_VOXEL_Y));
    return cachedVoxel(`wonder_${civ}_y${maxY}`, () => {
        let baseVol = rawWonderVolumes.get(civ);
        if (!baseVol) {
            baseVol = buildRawWonderVolume(civ);
            rawWonderVolumes.set(civ, baseVol);
        }
        if (maxY < WONDER_MAX_VOXEL_Y) {
            const work = new VoxelVolume(baseVol.nx, maxY + 2, baseVol.nz);
            for (let y = 0; y < maxY; y++) {
                for (let z = 0; z < baseVol.nz; z++) {
                    for (let x = 0; x < baseVol.nx; x++) {
                        const col = baseVol.get(x, y, z);
                        if (col !== 0) work.set(x, y, z, col, 0);
                    }
                }
            }
            const scafH = Math.min(work.ny - 1, maxY + 1);
            for (const [sx, sz] of [[3, 24], [28, 24], [3, 3], [28, 3]]) work.box(sx, 3, sz, sx, scafH, sz, 0x855532, 0.03);
            work.box(3, maxY - 1, 24, 28, maxY - 1, 24, 0x9c663d, 0.03);
            return compileVoxelGeometry(work, { voxelSize: 0.105 });
        }
        return compileVoxelGeometry(baseVol, { voxelSize: 0.105 });
    });
}

export function getBridgeVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`bridge_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(46, 15, 11);
        for (let x = 0; x < 46; x++) {
            const u = Math.abs(x - 22.5) / 22.5;
            const deckY = Math.round(5 - u * u * 3.2);
            v.box(x, Math.max(1, deckY - 1), 1, x, deckY, 9, pal.wallMain, 0.035);
            v.box(x, deckY, 2, x, deckY, 8, (x & 1) === 0 ? pal.roadA : pal.roadB, 0.03);
            if (u > 0.72 || (u > 0.34 && u < 0.44)) v.box(x, 0, 1, x, deckY - 1, 9, pal.cliffStrataA, 0.045);
            const postCol = civ === 'babylon' ? pal.roofMain : civ === 'huaxia' ? pal.wallTrim : pal.wallMain;
            v.set(x, deckY + 1, 1, pal.wallMain, 0.02);
            v.set(x, deckY + 1, 9, pal.wallMain, 0.02);
            if (x % 4 === 0) {
                v.set(x, deckY + 2, 1, postCol, 0.02);
                v.set(x, deckY + 2, 9, postCol, 0.02);
                if (x === 12 || x === 32) {
                    v.set(x, deckY + 3, 1, 0xfbbf24, 0);
                    v.set(x, deckY + 3, 9, 0xfbbf24, 0);
                }
            }
        }
        if (civ === 'huaxia') {
            for (const px of [18, 27]) for (const pz of [1, 9]) v.box(px, 6, pz, px, 10, pz, pal.wallTrim, 0.02);
            for (let s = 0; s < 3; s++) v.box(16 + s, 11 + s, s, 29 - s, 11 + s, 10 - s, pal.roofMain, 0.04);
            v.box(19, 13, 5, 26, 14, 5, pal.gold, 0.02);
        } else if (civ === 'egypt') {
            for (const px of [6, 39]) {
                v.box(px - 1, 3, 0, px + 1, 8, 1, pal.wallTrim, 0.03);
                v.box(px - 1, 3, 9, px + 1, 8, 10, pal.wallTrim, 0.03);
                v.set(px, 9, 0, pal.gold, 0); v.set(px, 9, 10, pal.gold, 0);
            }
        } else if (civ === 'greece') {
            for (const px of [20, 25]) { v.box(px, 6, 1, px, 10, 1, pal.wallMain, 0.02); v.box(px, 6, 9, px, 10, 9, pal.wallMain, 0.02); }
            v.box(19, 11, 1, 26, 11, 1, pal.roofMain, 0.03);
            v.box(19, 11, 9, 26, 11, 9, pal.roofMain, 0.03);
        } else {
            for (const pz of [1, 9]) {
                v.box(19, 6, pz, 26, 8, pz, pal.roofMain, 0.03);
                v.set(20, 9, pz, pal.gold, 0); v.set(25, 9, pz, pal.gold, 0);
            }
        }
        return compileVoxelGeometry(v, { voxelSize: 0.114 });
    });
}

export function getWaterwheelVoxelGeometries(civ: CivId): { readonly mill: T.BufferGeometry; readonly wheel: T.BufferGeometry } {
    const pal = CIV_VOXEL_PALETTES[civ];
    const mill = cachedVoxel(`mill_${civ}`, () => {
        const v = new VoxelVolume(15, 14, 13);
        v.box(1, 0, 1, 11, 2, 11, pal.cliffStrataA, 0.045);
        v.box(2, 3, 2, 10, 8, 10, pal.wallMain, 0.035);
        v.box(5, 5, 10, 6, 6, 10, 0xfbbf24, 0);
        v.box(10, 5, 6, 13, 5, 6, 0x5c3a21, 0.02);
        if (civ === 'huaxia' || civ === 'greece') {
            for (let s = 0; s < 4; s++) v.box(1 + s, 9 + s, 1 + s, 11 - s, 9 + s, 11 - s, pal.roofMain, 0.04);
        } else {
            v.box(1, 9, 1, 11, 9, 11, pal.roofMain, 0.03);
            v.box(3, 10, 4, 4, 11, 5, pal.gold, 0.03);
        }
        return compileVoxelGeometry(v, { voxelSize: 0.092 });
    });
    const wheel = cachedVoxel(`wheel_${civ}`, () => {
        const v = new VoxelVolume(3, 13, 13);
        const cx = 6; const cy = 6;
        v.box(0, cy - 1, cx - 1, 2, cy + 1, cx + 1, pal.gold, 0.02);
        for (let i = -5; i <= 5; i++) { v.set(1, cy, cx + i, 0x7c4e2d, 0.03); v.set(1, cy + i, cx, 0x7c4e2d, 0.03); }
        for (let dy = -5; dy <= 5; dy++) {
            for (let dz = -5; dz <= 5; dz++) {
                const r = Math.hypot(dy, dz);
                if (r >= 4.2 && r <= 5.4) {
                    v.set(1, cy + dy, cx + dz, 0x8f5b34, 0.04);
                    if (((dy + dz) & 1) === 0) v.box(0, cy + dy, cx + dz, 2, cy + dy, cx + dz, 0x6e4325, 0.03);
                }
            }
        }
        return compileVoxelGeometry(v, { voxelSize: 0.088, pivotX: 0.5, pivotY: 0.5, pivotZ: 0.5 });
    });
    return { mill, wheel };
}

export function getAltarVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`altar_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(14, 13, 14);
        v.box(1, 0, 1, 12, 0, 12, pal.cliffStrataA, 0.04);
        v.box(2, 1, 2, 11, 2, 11, pal.wallMain, 0.03);
        for (const [px, pz] of [[2, 2], [11, 2], [2, 11], [11, 11]]) {
            v.box(px, 3, pz, px, 6, pz, civ === 'huaxia' ? pal.wallTrim : pal.wallMain, 0.03);
            v.set(px, 7, pz, pal.gold, 0);
        }
        const bowlCol = civ === 'huaxia' ? 0x3b6e5c : civ === 'babylon' ? pal.roofMain : pal.gold;
        v.box(5, 3, 5, 8, 5, 8, bowlCol, 0.03);
        v.box(6, 6, 6, 7, 8, 7, 0xf97316, 0.02);
        v.box(6, 8, 6, 7, 10, 7, 0xfef08a, 0);
        return compileVoxelGeometry(v, { voxelSize: 0.086 });
    });
}

export function getWatchtowerVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`tower_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(12, 20, 12);
        v.box(1, 0, 1, 10, 2, 10, pal.cliffStrataA, 0.045);
        if (civ === 'egypt') {
            v.box(3, 3, 3, 8, 8, 8, pal.wallMain, 0.04);
            v.box(4, 9, 4, 7, 15, 7, pal.wallMain, 0.035);
            v.box(4, 16, 4, 7, 17, 7, pal.gold, 0.02);
            v.box(5, 18, 5, 6, 19, 6, 0xfef08a, 0);
        } else {
            v.box(2, 3, 2, 9, 12, 9, pal.wallMain, 0.035);
            v.box(5, 8, 9, 6, 10, 9, 0xfbbf24, 0);
            v.box(9, 8, 5, 9, 10, 6, 0xfbbf24, 0);
            v.box(1, 13, 1, 10, 14, 10, civ === 'babylon' ? pal.roofMain : pal.wallTrim, 0.03);
            v.box(3, 15, 3, 8, 17, 8, pal.roofMain, 0.04);
            v.box(5, 18, 5, 6, 19, 6, 0xf97316, 0);
        }
        return compileVoxelGeometry(v, { voxelSize: 0.092 });
    });
}

export function getLanternVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`lantern_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(5, 9, 5);
        v.box(1, 0, 1, 3, 0, 3, pal.cliffStrataA, 0.03);
        v.box(2, 1, 2, 2, 5, 2, civ === 'huaxia' ? pal.wallTrim : pal.wallMain, 0.03);
        v.box(1, 6, 1, 3, 7, 3, 0xfbbf24, 0.02);
        v.box(1, 8, 1, 3, 8, 3, pal.roofMain, 0.03);
        return compileVoxelGeometry(v, { voxelSize: 0.066 });
    });
}

export function getReedVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`reed_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(6, 9, 6);
        for (const [rx, rz, h] of [[1, 2, 6], [3, 1, 8], [4, 3, 7], [2, 4, 5]]) {
            v.box(rx, 0, rz, rx, h - 1, rz, pal.leafBright, 0.05);
            v.set(rx, h, rz, civ === 'egypt' ? pal.gold : 0x7c4e2d, 0);
        }
        return compileVoxelGeometry(v, { voxelSize: 0.064 });
    });
}

export function getSaplingVoxelGeometry(civ: CivId): T.BufferGeometry {
    return cachedVoxel(`sapling_${civ}`, () => {
        const pal = CIV_VOXEL_PALETTES[civ];
        const v = new VoxelVolume(7, 9, 7);
        v.box(3, 0, 3, 3, 3, 3, 0x6e472b, 0.03);
        v.ellipsoid(3, 5.5, 3, 2.3, 2.2, 2.3, pal.leafDark, pal.leafBright);
        return compileVoxelGeometry(v, { voxelSize: 0.078 });
    });
}

export function getFishVoxelGeometry(variant: number): T.BufferGeometry {
    return cachedVoxel(`fish_${variant}`, () => {
        const v = new VoxelVolume(3, 2, 6);
        v.box(1, 0, 2, 1, 1, 4, variant % 2 === 0 ? 0xf97316 : 0xfacc15, 0.03);
        v.set(1, 1, 5, 0xfef08a, 0);
        v.set(0, 0, 0, 0xfb923c, 0);
        v.set(2, 0, 0, 0xfb923c, 0);
        return compileVoxelGeometry(v, { voxelSize: 0.054 });
    });
}

export function getFlameVoxelGeometry(frame: number): T.BufferGeometry {
    const f = ((frame % 3) + 3) % 3;
    return cachedVoxel(`flame_${f}`, () => {
        const v = new VoxelVolume(7, 10, 7);
        v.box(2, 0, 2, 4, 3, 4, 0xea580c, 0.04);
        v.box(2, 2, 2, 4, 5 + (f === 1 ? 1 : 0), 4, 0xf97316, 0.04);
        v.box(3, 4, 3, 3, 7 + f, 3, 0xfef08a, 0);
        v.set(1 + (f & 1), 3 + f, 3, 0xfbbf24, 0);
        v.set(5 - (f & 1), 4, 2 + f, 0xfbbf24, 0);
        return compileVoxelGeometry(v, { voxelSize: 0.088 });
    });
}

export function getVoxelParticleGeometry(): T.BufferGeometry {
    return cachedVoxel('particle_cube', () => {
        const v = new VoxelVolume(1, 1, 1);
        v.set(0, 0, 0, 0xffffff, 0);
        return compileVoxelGeometry(v, { voxelSize: 0.11, pivotY: 0.5 });
    });
}

export function buildVoxelReticleGeometry(gridN: number, voxelSize: number): T.BufferGeometry {
    return cachedVoxel(`reticle_${gridN}_${voxelSize}`, () => {
        const v = new VoxelVolume(gridN, 1, gridN);
        const last = gridN - 1;
        for (let i = 1; i < last; i++) {
            if (i <= 3 || i >= last - 3 || i % 2 === 0) {
                v.set(i, 0, 0, 0xffffff, 0);
                v.set(i, 0, last, 0xffffff, 0);
                v.set(0, 0, i, 0xffffff, 0);
                v.set(last, 0, i, 0xffffff, 0);
            }
        }
        v.set(1, 0, 1, 0xffffff, 0);
        v.set(last - 1, 0, 1, 0xffffff, 0);
        v.set(1, 0, last - 1, 0xffffff, 0);
        v.set(last - 1, 0, last - 1, 0xffffff, 0);
        return compileVoxelGeometry(v, { voxelSize, pivotY: 0 });
    });
}
