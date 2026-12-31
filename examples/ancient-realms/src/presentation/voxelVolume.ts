import * as T from 'three';
import type { CivId } from '../domain';

export function shiftHexBrightness(hex: number, mul: number): number {
    const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * mul)));
    const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * mul)));
    const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * mul)));
    return (r << 16) | (g << 8) | b;
}

export function hash3(x: number, y: number, z: number): number {
    let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
    h = ((h ^ (h >> 13)) * 1274126177) | 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

export class VoxelVolume {
    readonly nx: number;
    readonly ny: number;
    readonly nz: number;
    readonly data: Uint32Array;

    constructor(nx: number, ny: number, nz: number) {
        this.nx = nx;
        this.ny = ny;
        this.nz = nz;
        this.data = new Uint32Array(nx * ny * nz);
    }

    private idx(x: number, y: number, z: number): number {
        return (y * this.nz + z) * this.nx + x;
    }

    inBounds(x: number, y: number, z: number): boolean {
        return x >= 0 && x < this.nx && y >= 0 && y < this.ny && z >= 0 && z < this.nz;
    }

    get(x: number, y: number, z: number): number {
        if (!this.inBounds(x, y, z)) return 0;
        return this.data[this.idx(x, y, z)];
    }

    isSolid(x: number, y: number, z: number): number {
        return this.get(x, y, z) !== 0 ? 1 : 0;
    }

    set(x: number, y: number, z: number, hex: number, jitter = 0): void {
        if (!this.inBounds(x, y, z)) return;
        if (hex === 0) {
            this.data[this.idx(x, y, z)] = 0;
            return;
        }
        const col = jitter > 0 ? shiftHexBrightness(hex, 1 + (hash3(x, y, z) - 0.5) * 2 * jitter) : hex;
        this.data[this.idx(x, y, z)] = col || 0x010101;
    }

    box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: number, jitter = 0.045): void {
        const xa = Math.max(0, Math.min(x0, x1));
        const xb = Math.min(this.nx - 1, Math.max(x0, x1));
        const ya = Math.max(0, Math.min(y0, y1));
        const yb = Math.min(this.ny - 1, Math.max(y0, y1));
        const za = Math.max(0, Math.min(z0, z1));
        const zb = Math.min(this.nz - 1, Math.max(z0, z1));
        for (let y = ya; y <= yb; y++) {
            for (let z = za; z <= zb; z++) {
                for (let x = xa; x <= xb; x++) {
                    this.set(x, y, z, hex, jitter);
                }
            }
        }
    }

    clearBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
        this.box(x0, y0, z0, x1, y1, z1, 0, 0);
    }

    ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, hexA: number, hexB = hexA, jitter = 0.05): void {
        const x0 = Math.floor(cx - rx);
        const x1 = Math.ceil(cx + rx);
        const y0 = Math.floor(cy - ry);
        const y1 = Math.ceil(cy + ry);
        const z0 = Math.floor(cz - rz);
        const z1 = Math.ceil(cz + rz);
        for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
                for (let x = x0; x <= x1; x++) {
                    const dx = (x - cx) / rx;
                    const dy = (y - cy) / ry;
                    const dz = (z - cz) / rz;
                    if (dx * dx + dy * dy + dz * dz <= 1.02) {
                        const pickB = y > cy || ((x + y + z) & 1) === 0;
                        this.set(x, y, z, pickB ? hexB : hexA, jitter);
                    }
                }
            }
        }
    }
}

interface FaceSpec {
    readonly dir: readonly [number, number, number];
    readonly shade: number;
    readonly corners: ReadonlyArray<readonly [number, number, number]>;
    readonly uAxis: readonly [number, number, number];
    readonly vAxis: readonly [number, number, number];
    readonly uvSigns: ReadonlyArray<readonly [number, number]>;
}

const VOXEL_FACES: readonly FaceSpec[] = [
    { dir: [0, 1, 0], shade: 1.05, corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], uAxis: [1, 0, 0], vAxis: [0, 0, 1], uvSigns: [[-1, 1], [1, 1], [1, -1], [-1, -1]] },
    { dir: [0, -1, 0], shade: 0.56, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], uAxis: [1, 0, 0], vAxis: [0, 0, 1], uvSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]] },
    { dir: [0, 0, 1], shade: 0.94, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], uAxis: [1, 0, 0], vAxis: [0, 1, 0], uvSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]] },
    { dir: [0, 0, -1], shade: 0.75, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], uAxis: [1, 0, 0], vAxis: [0, 1, 0], uvSigns: [[1, -1], [-1, -1], [-1, 1], [1, 1]] },
    { dir: [-1, 0, 0], shade: 0.87, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], uAxis: [0, 0, 1], vAxis: [0, 1, 0], uvSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]] },
    { dir: [1, 0, 0], shade: 0.71, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], uAxis: [0, 0, 1], vAxis: [0, 1, 0], uvSigns: [[1, -1], [-1, -1], [-1, 1], [1, 1]] },
];

const AO_TABLE = [0.50, 0.69, 0.85, 1.0] as const;

export interface CompileVoxelOptions {
    readonly voxelSize: number;
    readonly pivotX?: number;
    readonly pivotY?: number;
    readonly pivotZ?: number;
    readonly maxY?: number;
}

export function compileVoxelGeometry(vol: VoxelVolume, opts: CompileVoxelOptions): T.BufferGeometry {
    const vs = opts.voxelSize;
    const offX = -(opts.pivotX ?? 0.5) * vol.nx * vs;
    const offY = -(opts.pivotY ?? 0.0) * vol.ny * vs;
    const offZ = -(opts.pivotZ ?? 0.5) * vol.nz * vs;
    const yLimit = Math.min(vol.ny, opts.maxY ?? vol.ny);

    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    let vertCount = 0;

    const isBlocked = (x: number, y: number, z: number): number => (y >= yLimit ? 0 : vol.isSolid(x, y, z));
    const cTmp = new T.Color();

    for (let y = 0; y < yLimit; y++) {
        for (let z = 0; z < vol.nz; z++) {
            for (let x = 0; x < vol.nx; x++) {
                const hex = vol.get(x, y, z);
                if (hex === 0) continue;
                cTmp.setHex(hex);
                const baseR = cTmp.r;
                const baseG = cTmp.g;
                const baseB = cTmp.b;

                for (let f = 0; f < 6; f++) {
                    const face = VOXEL_FACES[f];
                    const nx = x + face.dir[0];
                    const ny = y + face.dir[1];
                    const nz = z + face.dir[2];
                    if (isBlocked(nx, ny, nz)) continue;

                    const aoVals: [number, number, number, number] = [3, 3, 3, 3];
                    for (let k = 0; k < 4; k++) {
                        const c = face.corners[k];
                        positions.push(offX + (x + c[0]) * vs, offY + (y + c[1]) * vs, offZ + (z + c[2]) * vs);
                        normals.push(face.dir[0], face.dir[1], face.dir[2]);

                        const [su, sv] = face.uvSigns[k];
                        const s1 = isBlocked(nx + face.uAxis[0] * su, ny + face.uAxis[1] * su, nz + face.uAxis[2] * su);
                        const s2 = isBlocked(nx + face.vAxis[0] * sv, ny + face.vAxis[1] * sv, nz + face.vAxis[2] * sv);
                        const cn = s1 && s2 ? 1 : isBlocked(nx + face.uAxis[0] * su + face.vAxis[0] * sv, ny + face.uAxis[1] * su + face.vAxis[1] * sv, nz + face.uAxis[2] * su + face.vAxis[2] * sv);
                        const aoIdx = s1 && s2 ? 0 : 3 - (s1 + s2 + cn);
                        aoVals[k] = aoIdx;

                        const mul = face.shade * AO_TABLE[aoIdx];
                        const shadowCool = 1 - AO_TABLE[aoIdx];
                        colors.push(
                            Math.min(1, baseR * mul * (1 - shadowCool * 0.12)),
                            Math.min(1, baseG * mul * (1 - shadowCool * 0.04)),
                            Math.min(1, baseB * mul * (1 + shadowCool * 0.10)),
                        );
                    }

                    if (aoVals[0] + aoVals[2] < aoVals[1] + aoVals[3]) {
                        indices.push(vertCount + 1, vertCount + 2, vertCount + 3, vertCount + 1, vertCount + 3, vertCount + 0);
                    } else {
                        indices.push(vertCount + 0, vertCount + 1, vertCount + 2, vertCount + 0, vertCount + 2, vertCount + 3);
                    }
                    vertCount += 4;
                }
            }
        }
    }

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
}

export interface CivVoxelPalette {
    readonly grassTopA: number;
    readonly grassTopB: number;
    readonly dryTopA: number;
    readonly dryTopB: number;
    readonly cliffStrataA: number;
    readonly cliffStrataB: number;
    readonly bedrock: number;
    readonly waterShallow: number;
    readonly waterDeep: number;
    readonly tunicA: number;
    readonly tunicB: number;
    readonly hatMain: number;
    readonly hatAccent: number;
    readonly wallMain: number;
    readonly wallTrim: number;
    readonly roofMain: number;
    readonly roofRidge: number;
    readonly gold: number;
    readonly leafDark: number;
    readonly leafBright: number;
    readonly crop: number;
    readonly sail: number;
    readonly roadA: number;
    readonly roadB: number;
}

export const CIV_VOXEL_PALETTES: Record<CivId, CivVoxelPalette> = {
    huaxia: {
        grassTopA: 0x62a865, grassTopB: 0x569a5c, dryTopA: 0xc8ad78, dryTopB: 0xbca06c,
        cliffStrataA: 0x857c6a, cliffStrataB: 0x6d6556, bedrock: 0x45413a,
        waterShallow: 0x47c9bd, waterDeep: 0x1c6b8a, tunicA: 0x2f8575, tunicB: 0xc84332,
        hatMain: 0xdfc082, hatAccent: 0x273140, wallMain: 0xf2ede2, wallTrim: 0xb83728,
        roofMain: 0x2f3a4a, roofRidge: 0xe6aa3a, gold: 0xf5b83d,
        leafDark: 0x377549, leafBright: 0x599e60, crop: 0x76c864, sail: 0xe6c183,
        roadA: 0x93999e, roadB: 0x7f868d,
    },
    egypt: {
        grassTopA: 0x68ab58, grassTopB: 0x599b4c, dryTopA: 0xe5be7c, dryTopB: 0xd9b06e,
        cliffStrataA: 0xbf9157, cliffStrataB: 0xa17642, bedrock: 0x614628,
        waterShallow: 0x3fc7be, waterDeep: 0x145a86, tunicA: 0xf6f1e3, tunicB: 0x1e96a8,
        hatMain: 0x1b5691, hatAccent: 0xf5b938, wallMain: 0xebd09e, wallTrim: 0xc4904f,
        roofMain: 0xd6a15c, roofRidge: 0x1e96a8, gold: 0xfbbf24,
        leafDark: 0x458b3f, leafBright: 0x6bb353, crop: 0xedb83e, sail: 0xfcf6e8,
        roadA: 0xd9b57d, roadB: 0xc59f67,
    },
    greece: {
        grassTopA: 0x6da165, grassTopB: 0x5f9259, dryTopA: 0xdad2bf, dryTopB: 0xcbc2ae,
        cliffStrataA: 0xa19b8e, cliffStrataB: 0x857f73, bedrock: 0x524f49,
        waterShallow: 0x38bdf8, waterDeep: 0x164e8c, tunicA: 0xf8fafc, tunicB: 0x2563eb,
        hatMain: 0xd99b38, hatAccent: 0xdc2626, wallMain: 0xf7f5ef, wallTrim: 0xd6cfc0,
        roofMain: 0xd6683c, roofRidge: 0xf5efe4, gold: 0xf59e0b,
        leafDark: 0x3c6946, leafBright: 0x638e5f, crop: 0xa6c25a, sail: 0xf8fafc,
        roadA: 0xe7e3d8, roadB: 0xd3cdc0,
    },
    babylon: {
        grassTopA: 0x529e5e, grassTopB: 0x458e52, dryTopA: 0xd8a36f, dryTopB: 0xca9460,
        cliffStrataA: 0x9e6f4c, cliffStrataB: 0x80573a, bedrock: 0x4d3423,
        waterShallow: 0x38bab3, waterDeep: 0x16537a, tunicA: 0x1e5ca6, tunicB: 0xd97824,
        hatMain: 0xca8b3b, hatAccent: 0x1d4ed8, wallMain: 0xe2ae79, wallTrim: 0x1d5ca3,
        roofMain: 0x1d5ca3, roofRidge: 0xf5b83d, gold: 0xf59e0b,
        leafDark: 0x2f7c46, leafBright: 0x50a863, crop: 0x65ba5a, sail: 0xf6dca9,
        roadA: 0xc58d5e, roadB: 0x2b62a6,
    },
};
