/**
 * Deterministic 32-bit Mulberry32 PRNG for G5 bit-identical headless replay.
 */
export interface SeededRng {
    readonly state: number;
    next(): number;
    range(min: number, max: number): number;
    int(minInclusive: number, maxExclusive: number): number;
}

export function createSeededRng(initialSeed = 0x20261231): SeededRng {
    let s = (initialSeed >>> 0) || 1;
    const next = (): number => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
        get state() {
            return s;
        },
        next,
        range(min, max) {
            return min + (max - min) * next();
        },
        int(minInclusive, maxExclusive) {
            if (maxExclusive <= minInclusive) return minInclusive;
            return minInclusive + Math.floor(next() * (maxExclusive - minInclusive));
        },
    };
}
