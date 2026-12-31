import { createResourceKey } from '@orbisloom/vertecs';

export type CivId = 'huaxia' | 'egypt' | 'greece' | 'babylon';
export type FullGodBrushId = 'rain' | 'raise' | 'carve' | 'bolt' | 'wind' | 'bloom' | 'spawn';
export type TimeOfDay = 'day' | 'dusk' | 'night';
export type HeroLineageId = 'artisan' | 'agrarian' | 'guardian' | 'sage';

export interface AncientRealmsHandoffPayload {
    readonly v: 1;
    readonly c: CivId;
    readonly t: TimeOfDay;
    readonly wp: number;
    readonly pr: number;
    readonly hb: number;
    readonly pop: number;
    readonly ed?: ReadonlyArray<readonly [number, number, number, number]>;
}

export interface CivMetaSpec {
    readonly id: CivId;
    readonly nameZh: string;
    readonly regionZh: string;
    readonly wonderNameZh: string;
    readonly citizenNamesZh: readonly string[];
}

export const CIV_META: Record<CivId, CivMetaSpec> = {
    huaxia: {
        id: 'huaxia',
        nameZh: '华夏',
        regionZh: '河洛',
        wonderNameZh: '重檐高台宫阙',
        citizenNamesZh: ['公输', '阿禾', '青竹', '子墨', '阿陶', '大禹徒', '春生', '云匠', '鲁小班', '洛笙'],
    },
    egypt: {
        id: 'egypt',
        nameZh: '古埃及',
        regionZh: '尼罗',
        wonderNameZh: '吉萨金顶金字塔',
        citizenNamesZh: ['阿蒙', '伊姆', '奈菲', '卡夫', '荷鲁', '塞提', '拉美', '巴斯', '图特', '安卡'],
    },
    greece: {
        id: 'greece',
        nameZh: '古希腊',
        regionZh: '爱琴',
        wonderNameZh: '雅典卫城帕特农',
        citizenNamesZh: ['菲迪亚', '赫卡', '阿波罗尼', '提修', '伊卡', '克里奥', '达芙', '帕罗', '索伦', '米隆'],
    },
    babylon: {
        id: 'babylon',
        nameZh: '古巴比伦',
        regionZh: '两河',
        wonderNameZh: '空中花园阶梯塔庙',
        citizenNamesZh: ['纳布', '伊什塔', '吉尔', '恩奇', '乌鲁', '阿舒', '萨尔', '宁胡', '汉谟', '苏美'],
    },
};

export interface HeroLineageSpec {
    readonly id: HeroLineageId;
    readonly titleZh: string;
    readonly auraZh: string;
    readonly defaultNamesZh: readonly string[];
}

export const HERO_LINEAGES: Record<HeroLineageId, HeroLineageSpec> = {
    artisan: {
        id: 'artisan',
        titleZh: '鲁班巧匠脉 · 营造宗师',
        auraZh: '营造奇观与桥梁效率翻倍，带领邻近工匠加速砌筑',
        defaultNamesZh: ['小石头', '墨矩', '云鲁', '阿锤'],
    },
    agrarian: {
        id: 'agrarian',
        titleZh: '神农百草脉 · 沃野司农',
        auraZh: '所经之处土壤肥力提升，加速良田丰收与绿洲萌芽',
        defaultNamesZh: ['阿禾', '春穗', '青苗', '谷雨'],
    },
    guardian: {
        id: 'guardian',
        titleZh: '烈火守土脉 · 治水急先锋',
        auraZh: '奔行迅捷，山火爆发时率领众人双倍范围泼水灭火',
        defaultNamesZh: ['禹川', '破浪', '阿澜', '定风'],
    },
    sage: {
        id: 'sage',
        titleZh: '礼乐贤哲脉 · 祭司天官',
        auraZh: '定期在圣火坛朝拜聚拢神恩，鼓舞全城繁荣度提升',
        defaultNamesZh: ['子游', '星衍', '知礼', '明烛'],
    },
};

export const GW = 68;
export const GH = 44;
export const GN = GW * GH;
export const CELL = 0.38;
export const STEP_Y = 0.19;
export const BASE_TIER = -7;
export const WORLD_W = GW * CELL;
export const WORLD_D = GH * CELL;
export const WONDER_MAX_VOXEL_Y = 26;

export function riverCenterXAtZ(z: number): number {
    return 4.3 + Math.sin(z * 0.34 + 0.35) * 1.75 - z * 0.11;
}

export const WONDER_POS = { x: -2.2, z: -1.1 };
export const ALTAR_POS = { x: -2.2, z: 1.7 };
export const GRANARY_POS = { x: -6.0, z: 0.4 };
export const QUARRY_POS = { x: -9.1, z: -3.2 };
export const WATCHTOWER_POS = { x: -9.2, z: -6.0 };
export const BRIDGE_Z = -0.7;
export const BRIDGE_X = riverCenterXAtZ(BRIDGE_Z);
export const BRIDGE_HALF_SPAN = 2.58;
export const WATERMILL_POS = { x: riverCenterXAtZ(2.5) - 2.45, z: 2.5 };

export const HOUSE_SLOTS: ReadonlyArray<{ readonly x: number; readonly z: number; readonly yaw: number; readonly eastBank?: boolean }> = [
    { x: -6.0, z: -2.9, yaw: 0.0 },
    { x: 1.1, z: -3.3, yaw: 0.0 },
    { x: -6.2, z: 3.5, yaw: 0.0 },
    { x: -4.2, z: -0.2, yaw: 0.0 },
    { x: 8.6, z: -2.4, yaw: 0.0, eastBank: true },
    { x: 8.9, z: 2.1, yaw: 0.0, eastBank: true },
];

export const FARM_SLOTS: ReadonlyArray<{ readonly x: number; readonly z: number; readonly eastBank?: boolean }> = [
    { x: 0.7, z: 1.2 },
    { x: -0.3, z: 4.3 },
    { x: -3.8, z: 4.6 },
    { x: 9.2, z: -0.1, eastBank: true },
];

export const LANTERN_COORDS: ReadonlyArray<readonly [number, number]> = [
    [-3.8, 0.8], [-0.6, 0.8], [-2.2, 3.0], [1.5, -0.7],
    [7.0, -0.7], [-5.0, -1.5], [0.5, 2.7], [8.0, 0.8],
];

export interface CitizenEntity {
    uid: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    role: number; // 0: mason, 1: farmer, 2: woodcutter, 3: waterCarrier
    taskState: number; // 0: moveToSrc, 1: harvest, 2: moveToDeliver, 3: construct, 4: pray, 5: fetchWater, 6: douseFire
    carryKind: number; // 0: none, 1: wood, 2: stone, 3: crop, 4: water
    targetX: number;
    targetZ: number;
    fireCellIdx: number;
    targetBuildingUid: number;
    crossedBridge: boolean;
    timer: number;
    stepPhase: number;
    workSwing: number;
    speed: number;
    customName: string;
    nameSeed: number;
    skinToneIdx: number;
    isChosenHero: boolean;
    heroLineage: HeroLineageId | null;
    bubbleTimer: number;
    bubbleText: string;
    chronicle: string[];
}

export interface BuildingEntity {
    uid: number;
    kind: number; // 0: wonder, 1: house, 2: farm, 3: granary, 4: quarry, 5: bridge, 6: watermill, 7: altar, 8: watchtower
    slot: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    progress: number;
    stage: number;
    popBounce: number;
}

export interface FloraEntity {
    uid: number;
    variant: number; // 0..1: tree, 2: sapling, 3: reed
    x: number;
    y: number;
    z: number;
    yaw: number;
    scale: number;
    growth: number;
    chopShake: number;
}

export interface BoatEntity {
    uid: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    riverT: number;
    dir: number;
    bobPhase: number;
}

export interface FishEntity {
    uid: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    riverT: number;
    dir: number;
    laneOffset: number;
    variant: number;
    swimPhase: number;
}

export interface CityChronicleEntry {
    readonly day: number;
    readonly text: string;
}

export interface AncientRealmsState {
    seed: number;
    tick: number;
    simClock: number;
    dayNumber: number;
    activeCiv: CivId;
    swapGeneration: number;
    activeBrush: FullGodBrushId;
    timeOfDay: TimeOfDay;
    muted: boolean;

    faithPower: number;
    faithTier: number;
    prosperity: number;
    activeFireCount: number;
    windX: number;
    windZ: number;
    windTimer: number;

    selectedCitizenUid: number | null;
    followCitizenUid: number | null;
    heroModalOpen: boolean;
    chronicleModalOpen: boolean;
    draftHeroLineage: HeroLineageId;
    draftHeroNameIdx: number;
    bannerText: string;
    bannerTimer: number;
    handoffImported: boolean;

    H: Float32Array;
    baseTierGrid: Int16Array;
    tierGrid: Int16Array;
    W: Float32Array;
    fL: Float32Array;
    fR: Float32Array;
    fU: Float32Array;
    fD: Float32Array;
    M: Float32Array;
    Fire: Float32Array;
    roadGrid: Uint8Array;
    terrainDirty: boolean;
    waterDirty: boolean;

    nextEntityUid: number;
    citizens: CitizenEntity[];
    buildings: BuildingEntity[];
    flora: FloraEntity[];
    boats: BoatEntity[];
    fish: FishEntity[];
    cityChronicle: CityChronicleEntry[];
}

export const ANCIENT_REALMS_STATE = createResourceKey<AncientRealmsState>('ancient-realms.State');
