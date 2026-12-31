import {
    createUIHost,
    definePlugin,
    defineSystem,
    findUI,
    mountUI,
    UI_HOST,
    type MountedUI,
    type Plugin,
    type UIHost,
    UITextComponent,
} from '@orbisloom/vertecs';
import { UIImageComponent } from '@orbisloom/vertecs/components/UIImage';
import { UIStyleComponent } from '@orbisloom/vertecs/components/UIStyle';
import { setNodeVisible } from '@orbisloom/vertecs/ui/mutate';
import { AssetLoader } from '@orbisloom/vertecs/renderer/AssetLoader';
import { FontManager } from '@orbisloom/vertecs/text/FontManager';
import {
    ANCIENT_REALMS_STATE,
    CIV_META,
    HERO_LINEAGES,
    type CivId,
    type FullGodBrushId,
    type HeroLineageId,
} from '../domain';
import { ANCIENT_REALMS_SCENE } from '../presentation/scenePlugin';
import { createAncientRealmsTheme } from './realmsTheme';

const CIV_ORDER: readonly CivId[] = ['huaxia', 'egypt', 'greece', 'babylon'];

const SKILL_DECK: ReadonlyArray<{
    readonly id: FullGodBrushId;
    readonly key: string;
    readonly nameZh: string;
    readonly icon: string;
    readonly hintZh: string;
}> = [
    { id: 'rain', key: '1', nameZh: '天降甘霖', icon: 'ar:sk_rain', hintZh: '按住左键降雨注满河谷、浇熄山火、滋润沃土' },
    { id: 'raise', key: '2', nameZh: '抬地筑堤', icon: 'ar:sk_raise', hintZh: '按住左键堆筑体素土石高堤，蓄水成湖' },
    { id: 'carve', key: '3', nameZh: '开凿河道', icon: 'ar:sk_carve', hintZh: '按住左键开渠引水入漠，孕育两岸新绿' },
    { id: 'bolt', key: '4', nameZh: '天雷引火', icon: 'ar:sk_bolt', hintZh: '劈林引发山火与挑水救火；劈土坝决堤泄洪灭火' },
    { id: 'wind', key: '5', nameZh: '呼风助势', icon: 'ar:sk_wind', hintZh: '按住左键划向吹拂神风，助推风车舟楫与火势蔓延' },
    { id: 'bloom', key: '6', nameZh: '万物催生', icon: 'ar:sk_bloom', hintZh: '点击荒漠点化绿洲乔木，加速四方农田成熟' },
    { id: 'spawn', key: '7', nameZh: '天命降世', icon: 'ar:sk_spawn', hintZh: '开启天命捏人工坊，赐名册封带金色星环的天命之子' },
];

const LINEAGE_ORDER: ReadonlyArray<{ readonly id: HeroLineageId; readonly icon: string }> = [
    { id: 'artisan', icon: 'ar:lin_artisan' },
    { id: 'agrarian', icon: 'ar:lin_agrarian' },
    { id: 'guardian', icon: 'ar:lin_guardian' },
    { id: 'sage', icon: 'ar:lin_sage' },
];

const LANDMARK_ITEMS: ReadonlyArray<{
    readonly kind: number;
    readonly icon: string;
    readonly titleZh: string;
}> = [
    { kind: 0, icon: 'ar:lm_wonder', titleZh: '王朝大奇观（26层）' },
    { kind: 5, icon: 'ar:lm_bridge', titleZh: '跨河体素石拱桥' },
    { kind: 6, icon: 'ar:lm_mill', titleZh: '河畔水车磨坊' },
    { kind: 7, icon: 'ar:lm_altar', titleZh: '圣火祈福祭坛' },
    { kind: 8, icon: 'ar:lm_tower', titleZh: '西北瞭望烽火台' },
    { kind: 1, icon: 'ar:lm_house', titleZh: '东西两岸民居群' },
];

const ROLE_LABELS = ['营造石匠', '河谷农夫', '林间樵夫', '治水挑夫'] as const;
const TIER_NAMES = ['一阶', '二阶', '三阶', '四阶', '五阶'] as const;

function describeTaskZh(taskState: number, carryKind: number): string {
    if (taskState === 5) return '奔赴河岸取水救火';
    if (taskState === 6) return '提桶泼水扑灭山火';
    if (taskState === 4) return '圣火祭坛虔诚祈福';
    if (taskState === 1) return '挥锤采掘营造资材';
    if (taskState === 3) return '登台砌筑王朝奇观';
    if (carryKind === 1) return '肩扛原木运往工地';
    if (carryKind === 2) return '搬运条石过桥筑城';
    if (carryKind === 3) return '挑运新粮入仓丰储';
    return '巡行街巷寻访劳作';
}

/**
 * Single-World Pass-2 UI Plugin for《四朝神迹 · 体素古文明沙盒》:
 * - Zero second `new World()`, zero manual `.project(camera)`, zero per-frame `mountUI` churn.
 * - Uses native `worldAnchor` on `layer="world-ui"` for Villager Speech Scrolls & Citizen Life Seal.
 */
export function createAncientRealmsUiPlugin(): Plugin {
    return definePlugin({
        id: 'ancient-realms.ui',
        requires: ['ancient-realms.domain', 'ancient-realms.scene3d'],
        setup(ctx) {
            const state = ctx.require(ANCIENT_REALMS_STATE);
            const scene = ctx.require(ANCIENT_REALMS_SCENE);

            const assets = new AssetLoader();
            const fonts = new FontManager();
            const theme = createAncientRealmsTheme(assets);

            const uiHost: UIHost = createUIHost(ctx.world, scene.container, {
                sceneHost: scene.stage.host,
                renderViaSceneHost: true,
                designWidth: 1280,
                designHeight: 720,
                scaleMode: 'continuous',
                minScale: 0.72,
                maxScale: 2.0,
                theme,
                assets,
                fonts,
                crispText: true,
                domBridge: import.meta.env.DEV ? true : undefined,
            });
            uiHost.setWorldCamera(scene.stage.camera);
            ctx.provide(UI_HOST, uiHost);

            const dispatch = (op: string, args: Record<string, unknown> = {}) => {
                ctx.commands.dispatch({ source: 'ui', op, args });
            };

            const hudMount: MountedUI = mountUI(
                uiHost.ui,
                <panel id="ar.root" layer="hud" theme="clear" width="100%" height="100%" anchor="TOP_LEFT" interactive={false}>
                    <panel theme="vignette" width="100%" height="100%" anchor="TOP_LEFT" interactive={false} />

                    {/* Top-Left Dynasty Stele (4 Civilizations 0ms Hot-Swap) */}
                    <panel
                        id="ar.top.left"
                        theme="stele"
                        anchor="TOP_LEFT"
                        offsetX={18}
                        offsetY={16}
                        padding={[8, 10, 10, 10]}
                        interactive={false}
                    >
                        <vbox gap={6} align="start" interactive={false}>
                            <hbox gap={8} align="center" interactive={false}>
                                <text id="ar.civ.header" theme="subGold" text="四朝神迹 · 华夏河洛" />
                                <text id="ar.day.badge" theme="muted" text="第 1 日" />
                            </hbox>
                            <hbox gap={6} align="center" interactive={false}>
                                {CIV_ORDER.map((cid) => (
                                    <button
                                        key={cid}
                                        id={`ar.civ.${cid}`}
                                        theme={cid === 'huaxia' ? 'gold' : 'stone'}
                                        width={92}
                                        height={34}
                                        onClick={() => dispatch('realms.switchCiv', { civ: cid })}
                                    >
                                        <hbox width="100%" height="100%" gap={5} align="center" justify="center" interactive={false}>
                                            <image textureKey={`ar:civ_${cid}`} width={18} height={18} interactive={false} />
                                            <text id={`ar.civ.txt.${cid}`} theme={cid === 'huaxia' ? 'inkBold' : 'bodyIvory'} text={CIV_META[cid].nameZh} />
                                        </hbox>
                                    </button>
                                ))}
                            </hbox>
                        </vbox>
                    </panel>

                    {/* Top-Center Toast Banner (below top steles so long titles never touch side plaques) */}
                    <panel
                        id="ar.banner"
                        theme="parchment"
                        anchor="TOP_CENTER"
                        offsetY={102}
                        padding={[7, 18, 9, 18]}
                        visible={false}
                        interactive={false}
                    >
                        <text id="ar.banner.txt" theme="inkBold" text="" />
                    </panel>

                    {/* Top-Right Sanctuary Stele (Faith, Pop, Segmented Wonder Gauge, Mood, Hero & Chronicle) */}
                    <panel
                        id="ar.top.right"
                        theme="stele"
                        anchor="TOP_RIGHT"
                        offsetX={-18}
                        offsetY={16}
                        padding={[8, 12, 10, 12]}
                        interactive={false}
                    >
                        <vbox gap={6} align="end" interactive={false}>
                            <hbox gap={12} align="center" interactive={false}>
                                <text id="ar.stat.faith" theme="subGold" text="神恩 二阶 · 85" />
                                <text id="ar.stat.pop" theme="bodyIvory" text="子民 20" />
                                <text id="ar.stat.prosp" theme="jade" text="繁荣 34%" />
                                <panel theme="gaugeTrack" width={118} height={14} padding={[3, 3, 3, 3]} interactive={false}>
                                    <hbox gap={2} width="100%" height="100%" align="center" interactive={false}>
                                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((seg) => (
                                            <panel
                                                key={`wseg-${seg}`}
                                                id={`ar.wseg.${seg}`}
                                                theme={seg < 4 ? 'segOn' : 'segOff'}
                                                width={9}
                                                height={8}
                                                interactive={false}
                                            />
                                        ))}
                                    </hbox>
                                </panel>
                                <text id="ar.stat.wonder" theme="subGold" text="奇观 38%" />
                            </hbox>

                            <hbox gap={6} align="center" interactive={false}>
                                <button
                                    id="ar.btn.tod"
                                    theme="stone"
                                    width={84}
                                    height={32}
                                    onClick={() => dispatch('realms.cycleTime')}
                                >
                                    <hbox width="100%" height="100%" gap={5} align="center" justify="center" interactive={false}>
                                        <image id="ar.tod.icon" textureKey="ar:tod_day" width={16} height={16} interactive={false} />
                                        <text id="ar.tod.txt" theme="bodyIvory" text="晴昼" />
                                    </hbox>
                                </button>

                                <button
                                    id="ar.btn.hero"
                                    theme="gold"
                                    width={98}
                                    height={32}
                                    onClick={() => dispatch('realms.toggleHeroModal', { open: true })}
                                >
                                    <hbox width="100%" height="100%" gap={5} align="center" justify="center" interactive={false}>
                                        <image textureKey="ar:sk_spawn" width={16} height={16} interactive={false} />
                                        <text theme="inkBold" text="天命捏人" />
                                    </hbox>
                                </button>

                                <button
                                    id="ar.btn.chronicle"
                                    theme="stone"
                                    width={88}
                                    height={32}
                                    onClick={() => dispatch('realms.toggleChronicle', { open: true })}
                                >
                                    <hbox width="100%" height="100%" gap={5} align="center" justify="center" interactive={false}>
                                        <image textureKey="ar:lm_wonder" width={16} height={16} interactive={false} />
                                        <text theme="bodyIvory" text="编年史" />
                                    </hbox>
                                </button>

                                <button
                                    id="ar.btn.mute"
                                    theme="stone"
                                    width={36}
                                    height={32}
                                    onClick={() => dispatch('realms.toggleMute')}
                                >
                                    <hbox width="100%" height="100%" align="center" justify="center" interactive={false}>
                                        <image id="ar.mute.icon" textureKey="ar:snd_on" width={16} height={16} interactive={false} />
                                    </hbox>
                                </button>

                                <button
                                    id="ar.btn.reset"
                                    theme="stone"
                                    width={56}
                                    height={32}
                                    label="重开"
                                    onClick={() => dispatch('realms.reset')}
                                />
                            </hbox>
                        </vbox>
                    </panel>

                    {/* Native Pass-2 worldAnchor Villager Speech Scrolls (`layer="world-ui"`) */}
                    <panel
                        id="ar.bubble.a"
                        layer="world-ui"
                        theme="speech"
                        worldAnchor={{
                            target: scene.bubbleAnchorA,
                            pivot: [0.5, 1.0],
                            clamp: { top: 96, right: 44, bottom: 132, left: 44 },
                        }}
                        padding={[5, 11, 7, 11]}
                        visible={false}
                        interactive={false}
                    >
                        <text id="ar.bubble.a.txt" theme="inkBody" text="" />
                    </panel>

                    <panel
                        id="ar.bubble.b"
                        layer="world-ui"
                        theme="speech"
                        worldAnchor={{
                            target: scene.bubbleAnchorB,
                            pivot: [0.5, 1.0],
                            clamp: { top: 96, right: 44, bottom: 132, left: 44 },
                        }}
                        padding={[5, 11, 7, 11]}
                        visible={false}
                        interactive={false}
                    >
                        <text id="ar.bubble.b.txt" theme="inkBody" text="" />
                    </panel>

                    {/* Native Pass-2 worldAnchor Citizen Life Seal Card (`layer="world-ui"`) */}
                    <panel
                        id="ar.seal"
                        layer="world-ui"
                        theme="seal"
                        worldAnchor={{
                            target: scene.inspectAnchor,
                            pivot: [0.5, 1.05],
                            clamp: { top: 104, right: 32, bottom: 148, left: 32 },
                        }}
                        width={324}
                        padding={[9, 12, 11, 12]}
                        visible={false}
                        interactive={true}
                        blocksInput={true}
                    >
                        <vbox gap={5} width="100%" align="start" interactive={false}>
                            <hbox width="100%" justify="space-between" align="center" interactive={false}>
                                <hbox gap={6} align="center" interactive={false}>
                                    <image id="ar.seal.icon" textureKey="ar:sk_spawn" width={18} height={18} interactive={false} />
                                    <text id="ar.seal.name" theme="subGold" text="" />
                                </hbox>
                                <hbox gap={4} align="center" interactive={false}>
                                    <button
                                        id="ar.seal.follow"
                                        theme="stone"
                                        width={66}
                                        height={24}
                                        label="追踪视角"
                                        onClick={() => dispatch('realms.toggleFollow')}
                                    />
                                    <button
                                        id="ar.seal.close"
                                        theme="stone"
                                        width={24}
                                        height={24}
                                        label="×"
                                        onClick={() => dispatch('realms.selectCitizen', { uid: 0 })}
                                    />
                                </hbox>
                            </hbox>
                            <text id="ar.seal.task" theme="sky" text="" maxWidth={296} />
                            <text id="ar.seal.log0" theme="muted" text="" maxWidth={296} />
                            <text id="ar.seal.log1" theme="muted" text="" maxWidth={296} />
                            <text id="ar.seal.log2" theme="muted" text="" maxWidth={296} />
                        </vbox>
                    </panel>

                    {/* Active Skill Hint Scroll */}
                    <panel
                        id="ar.hint"
                        theme="stele"
                        anchor="BOTTOM_CENTER"
                        offsetY={-94}
                        padding={[5, 16, 7, 16]}
                        interactive={false}
                    >
                        <text id="ar.hint.txt" theme="bodyIvory" text="按住左键降雨注满河谷 · 右键拖拽旋转 · 滚轮缩放 · 点击小人查生平" />
                    </panel>

                    {/* Bottom 7-Skill Carved Altar Deck */}
                    <panel
                        id="ar.deck"
                        theme="stele"
                        anchor="BOTTOM_CENTER"
                        offsetY={-14}
                        padding={[7, 10, 9, 10]}
                        interactive={false}
                    >
                        <hbox gap={7} align="center" justify="center" interactive={false}>
                            {SKILL_DECK.map((sk) => (
                                <button
                                    key={sk.id}
                                    id={`ar.sk.${sk.id}`}
                                    theme={sk.id === 'rain' ? 'parchmentOn' : 'stone'}
                                    width={88}
                                    height={60}
                                    onClick={() => dispatch('realms.selectBrush', { brush: sk.id })}
                                >
                                    <vbox width="100%" height="100%" gap={3} align="center" justify="center" interactive={false}>
                                        <hbox gap={5} align="center" justify="center" interactive={false}>
                                            <panel theme="keycap" padding={[1, 5, 2, 5]} interactive={false}>
                                                <text theme="kbd" text={sk.key} />
                                            </panel>
                                            <image textureKey={sk.icon} width={22} height={22} interactive={false} />
                                        </hbox>
                                        <text
                                            id={`ar.sk.txt.${sk.id}`}
                                            theme={sk.id === 'rain' ? 'inkBold' : 'bodyIvory'}
                                            text={sk.nameZh}
                                        />
                                    </vbox>
                                </button>
                            ))}
                        </hbox>
                    </panel>

                    {/* Bottom-Right Camera Zoom & Reset Dock */}
                    <hbox anchor="BOTTOM_RIGHT" offsetX={-18} offsetY={-18} gap={6} align="center" interactive={false}>
                        <button
                            id="ar.cam.in"
                            theme="stone"
                            width={36}
                            height={36}
                            label="＋"
                            onClick={() => scene.zoomCamera(1)}
                        />
                        <button
                            id="ar.cam.out"
                            theme="stone"
                            width={36}
                            height={36}
                            label="－"
                            onClick={() => scene.zoomCamera(-1)}
                        />
                        <button
                            id="ar.cam.rst"
                            theme="stone"
                            width={44}
                            height={36}
                            label="复位"
                            onClick={() => scene.resetCamera()}
                        />
                    </hbox>

                    {/* Shared Modal Backdrop Mask (sibling so modal stays 100% opaque!) */}
                    <panel
                        id="ar.modal.mask"
                        theme="mask"
                        width="100%"
                        height="100%"
                        anchor="TOP_LEFT"
                        alpha={0.58}
                        visible={false}
                        interactive={true}
                        blocksInput={true}
                    />

                    {/* Modal 1: 天命捏人工坊 (Chosen Hero Creator) */}
                    <panel
                        id="ar.hero.modal"
                        theme="modal"
                        anchor="CENTER"
                        width={560}
                        height={410}
                        visible={false}
                        interactive={true}
                        blocksInput={true}
                    >
                        <vbox gap={12} width="100%" height="100%" align="center" justify="space-between" interactive={false}>
                            <hbox width="100%" justify="space-between" align="center" interactive={false}>
                                <hbox gap={8} align="center" interactive={false}>
                                    <image textureKey="ar:sk_spawn" width={24} height={24} interactive={false} />
                                    <text theme="title" text="天命捏人工坊 · 册封天命之子" />
                                </hbox>
                                <button
                                    theme="stone"
                                    width={34}
                                    height={30}
                                    label="×"
                                    onClick={() => dispatch('realms.toggleHeroModal', { open: false })}
                                />
                            </hbox>

                            {/* 2×2 Illustrated Lineage Cards */}
                            <vbox gap={8} width="100%" interactive={false}>
                                {[0, 2].map((rowStart) => (
                                    <hbox key={`lrow-${rowStart}`} gap={10} width="100%" justify="center" interactive={false}>
                                        {LINEAGE_ORDER.slice(rowStart, rowStart + 2).map((item) => {
                                            const spec = HERO_LINEAGES[item.id];
                                            return (
                                                <button
                                                    key={item.id}
                                                    id={`ar.lin.${item.id}`}
                                                    theme={item.id === 'artisan' ? 'parchmentOn' : 'stone'}
                                                    width={254}
                                                    height={92}
                                                    onClick={() => dispatch('realms.configHeroDraft', { lineage: item.id })}
                                                >
                                                    <vbox
                                                        width="100%"
                                                        height="100%"
                                                        gap={4}
                                                        padding={[8, 10, 8, 10]}
                                                        align="start"
                                                        justify="center"
                                                        interactive={false}
                                                    >
                                                        <hbox gap={7} align="center" interactive={false}>
                                                            <image textureKey={item.icon} width={22} height={22} interactive={false} />
                                                            <text
                                                                id={`ar.lin.t.${item.id}`}
                                                                theme={item.id === 'artisan' ? 'inkBold' : 'subGold'}
                                                                text={spec.titleZh}
                                                            />
                                                        </hbox>
                                                        <text
                                                            id={`ar.lin.d.${item.id}`}
                                                            theme={item.id === 'artisan' ? 'inkTiny' : 'muted'}
                                                            text={spec.auraZh}
                                                            maxWidth={230}
                                                        />
                                                    </vbox>
                                                </button>
                                            );
                                        })}
                                    </hbox>
                                ))}
                            </vbox>

                            {/* Hero Name Selector */}
                            <panel theme="cardStone" width="100%" padding={[8, 14, 10, 14]} interactive={false}>
                                <hbox width="100%" justify="space-between" align="center" interactive={false}>
                                    <vbox gap={2} align="start" interactive={false}>
                                        <text id="ar.hero.name" theme="subGold" text="赐名：小石头（佩金色天命星环）" />
                                        <text id="ar.hero.aura" theme="muted" text="" />
                                    </vbox>
                                    <button
                                        theme="stone"
                                        width={86}
                                        height={32}
                                        label="换个名字"
                                        onClick={() => dispatch('realms.configHeroDraft', { nextName: true })}
                                    />
                                </hbox>
                            </panel>

                            <hbox gap={14} align="center" justify="center" interactive={false}>
                                <button
                                    id="ar.hero.summon"
                                    theme="gold"
                                    width={196}
                                    height={42}
                                    label="✦ 降世入城（神恩 -15）"
                                    onClick={() => dispatch('realms.summonHero')}
                                />
                                <button
                                    theme="stone"
                                    width={108}
                                    height={42}
                                    label="暂缓册封"
                                    onClick={() => dispatch('realms.toggleHeroModal', { open: false })}
                                />
                            </hbox>
                        </vbox>
                    </panel>

                    {/* Modal 2: 四朝编年史与城邦总览 (City Chronicle & Landmarks) */}
                    <panel
                        id="ar.chron.modal"
                        theme="modal"
                        anchor="CENTER"
                        width={614}
                        height={440}
                        visible={false}
                        interactive={true}
                        blocksInput={true}
                    >
                        <vbox gap={10} width="100%" height="100%" align="center" justify="space-between" interactive={false}>
                            <hbox width="100%" justify="space-between" align="center" interactive={false}>
                                <hbox gap={8} align="center" interactive={false}>
                                    <image textureKey="ar:lm_wonder" width={24} height={24} interactive={false} />
                                    <text id="ar.chron.title" theme="title" text="四朝编年史与城邦营造总览" />
                                </hbox>
                                <button
                                    theme="stone"
                                    width={34}
                                    height={30}
                                    label="×"
                                    onClick={() => dispatch('realms.toggleChronicle', { open: false })}
                                />
                            </hbox>

                            {/* 3×2 Illustrated Landmark Status Grid (Zero Excel pure-text table!) */}
                            <vbox gap={6} width="100%" interactive={false}>
                                {[0, 3].map((rStart) => (
                                    <hbox key={`lmrow-${rStart}`} gap={8} width="100%" justify="center" interactive={false}>
                                        {LANDMARK_ITEMS.slice(rStart, rStart + 3).map((lm, idx) => {
                                            const slotIdx = rStart + idx;
                                            return (
                                                <panel
                                                    key={`lm-${slotIdx}`}
                                                    theme="cardStone"
                                                    width={188}
                                                    height={54}
                                                    padding={[6, 10, 6, 10]}
                                                    interactive={false}
                                                >
                                                    <hbox gap={8} width="100%" height="100%" align="center" interactive={false}>
                                                        <image textureKey={lm.icon} width={24} height={24} interactive={false} />
                                                        <vbox gap={2} align="start" interactive={false}>
                                                            <text theme="bodyIvory" text={lm.titleZh} />
                                                            <text id={`ar.lm.st.${slotIdx}`} theme="jade" text="已落成" />
                                                        </vbox>
                                                    </hbox>
                                                </panel>
                                            );
                                        })}
                                    </hbox>
                                ))}
                            </vbox>

                            {/* Live Parchment Chronicle Scroll */}
                            <panel theme="parchment" width="100%" height={206} padding={[10, 16, 10, 16]} interactive={false}>
                                <vbox gap={6} width="100%" align="start" interactive={false}>
                                    <text theme="inkBold" text="◆ 河谷神迹编年史" />
                                    {[0, 1, 2, 3, 4, 5].map((li) => (
                                        <text key={`cl-${li}`} id={`ar.chron.line.${li}`} theme="inkBody" text="" maxWidth={520} />
                                    ))}
                                </vbox>
                            </panel>

                            <button
                                theme="gold"
                                width={148}
                                height={38}
                                label="合卷返回沙盘"
                                onClick={() => dispatch('realms.toggleChronicle', { open: false })}
                            />
                        </vbox>
                    </panel>
                </panel>,
            );

            // Cache entity references ONCE for zero-allocation in-place updates
            const w = ctx.world;
            const root = hudMount.root;
            const q = (id: string) => findUI(w, root, id);
            const setText = (ent: ReturnType<typeof q>, val: string) => {
                const c = ent?.getComponent(UITextComponent);
                if (c && c.text !== val) c.setText(val);
            };
            const setTheme = (ent: ReturnType<typeof q>, name: string) => {
                const s = ent?.getComponent(UIStyleComponent);
                if (s && s.theme !== name) s.setTheme(name);
            };
            const setTex = (ent: ReturnType<typeof q>, key: string) => {
                const im = ent?.getComponent(UIImageComponent);
                if (im) im.setTexture(key);
            };
            const setVis = (ent: ReturnType<typeof q>, vis: boolean) => {
                if (ent) setNodeVisible(w, ent, vis);
            };

            const eCivHeader = q('ar.civ.header');
            const eDayBadge = q('ar.day.badge');
            const eCivBtns = CIV_ORDER.map((c) => q(`ar.civ.${c}`));
            const eCivTxts = CIV_ORDER.map((c) => q(`ar.civ.txt.${c}`));
            const eBanner = q('ar.banner');
            const eBannerTxt = q('ar.banner.txt');
            const eFaith = q('ar.stat.faith');
            const ePop = q('ar.stat.pop');
            const eProsp = q('ar.stat.prosp');
            const eWonder = q('ar.stat.wonder');
            const eWSegs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => q(`ar.wseg.${i}`));
            const eTodIcon = q('ar.tod.icon');
            const eTodTxt = q('ar.tod.txt');
            const eMuteIcon = q('ar.mute.icon');
            const eBubA = q('ar.bubble.a');
            const eBubATxt = q('ar.bubble.a.txt');
            const eBubB = q('ar.bubble.b');
            const eBubBTxt = q('ar.bubble.b.txt');
            const eSeal = q('ar.seal');
            const eSealIcon = q('ar.seal.icon');
            const eSealName = q('ar.seal.name');
            const eSealFollow = q('ar.seal.follow');
            const eSealTask = q('ar.seal.task');
            const eSealLogs = [0, 1, 2].map((i) => q(`ar.seal.log${i}`));
            const eHintTxt = q('ar.hint.txt');
            const eSkBtns = SKILL_DECK.map((s) => q(`ar.sk.${s.id}`));
            const eSkTxts = SKILL_DECK.map((s) => q(`ar.sk.txt.${s.id}`));
            const eModalMask = q('ar.modal.mask');
            const eHeroModal = q('ar.hero.modal');
            const eLinBtns = LINEAGE_ORDER.map((l) => q(`ar.lin.${l.id}`));
            const eLinTs = LINEAGE_ORDER.map((l) => q(`ar.lin.t.${l.id}`));
            const eLinDs = LINEAGE_ORDER.map((l) => q(`ar.lin.d.${l.id}`));
            const eHeroName = q('ar.hero.name');
            const eHeroAura = q('ar.hero.aura');
            const eChronModal = q('ar.chron.modal');
            const eChronTitle = q('ar.chron.title');
            const eLmSts = [0, 1, 2, 3, 4, 5].map((i) => q(`ar.lm.st.${i}`));
            const eChronLines = [0, 1, 2, 3, 4, 5].map((i) => q(`ar.chron.line.${i}`));

            const syncUi = () => {
                const meta = CIV_META[state.activeCiv];
                setText(eCivHeader, `四朝神迹 · ${meta.nameZh}${meta.regionZh}`);
                setText(eDayBadge, `第 ${state.dayNumber} 日`);

                for (let i = 0; i < CIV_ORDER.length; i++) {
                    const on = CIV_ORDER[i] === state.activeCiv;
                    setTheme(eCivBtns[i], on ? 'gold' : 'stone');
                    setTheme(eCivTxts[i], on ? 'inkBold' : 'bodyIvory');
                }

                const showBanner = state.bannerTimer > 0 && state.bannerText.length > 0;
                setVis(eBanner, showBanner);
                if (showBanner) setText(eBannerTxt, state.bannerText);

                const tierName = TIER_NAMES[Math.max(0, Math.min(4, state.faithTier - 1))];
                setText(eFaith, `神恩 ${tierName} · ${Math.round(state.faithPower)}`);
                setText(ePop, `子民 ${state.citizens.length}`);
                setText(eProsp, `繁荣 ${Math.round(state.prosperity)}%`);

                const wonderBld = state.buildings.find((b) => b.kind === 0);
                const wPct = Math.round(wonderBld?.progress ?? 38);
                setText(eWonder, wPct >= 100 ? `${meta.wonderNameZh} · 竣工` : `奇观 ${wPct}%`);
                const filledSegs = Math.round((wPct / 100) * 10);
                for (let i = 0; i < 10; i++) {
                    setTheme(eWSegs[i], i < filledSegs ? 'segOn' : 'segOff');
                }

                setTex(eTodIcon, state.timeOfDay === 'day' ? 'ar:tod_day' : state.timeOfDay === 'dusk' ? 'ar:tod_dusk' : 'ar:tod_night');
                setText(eTodTxt, state.timeOfDay === 'day' ? '晴昼' : state.timeOfDay === 'dusk' ? '暮色' : '灯宵');
                setTex(eMuteIcon, state.muted ? 'ar:snd_off' : 'ar:snd_on');

                const modalOpen = state.heroModalOpen || state.chronicleModalOpen;

                // World-anchored Villager Speech Scrolls
                const showBubA = !modalOpen && scene.worldHud.bubbleA.length > 0;
                setVis(eBubA, showBubA);
                if (showBubA) setText(eBubATxt, scene.worldHud.bubbleA);

                const showBubB = !modalOpen && scene.worldHud.bubbleB.length > 0;
                setVis(eBubB, showBubB);
                if (showBubB) setText(eBubBTxt, scene.worldHud.bubbleB);

                // World-anchored Citizen Life Seal
                const selCit =
                    !modalOpen && state.selectedCitizenUid !== null
                        ? state.citizens.find((c) => c.uid === state.selectedCitizenUid) ?? null
                        : null;
                setVis(eSeal, Boolean(selCit && scene.worldHud.selFound));
                if (selCit) {
                    const displayName =
                        selCit.customName ||
                        meta.citizenNamesZh[selCit.nameSeed % meta.citizenNamesZh.length] ||
                        `子民#${selCit.uid}`;
                    const roleZh = selCit.isChosenHero && selCit.heroLineage
                        ? HERO_LINEAGES[selCit.heroLineage].titleZh.split(' · ')[0]
                        : ROLE_LABELS[selCit.role % ROLE_LABELS.length];
                    setTex(eSealIcon, selCit.isChosenHero && selCit.heroLineage ? `ar:lin_${selCit.heroLineage}` : `ar:civ_${state.activeCiv}`);
                    setText(eSealName, `${selCit.isChosenHero ? '★ ' : ''}${displayName} · ${roleZh}`);
                    setTheme(eSealFollow, state.followCitizenUid === selCit.uid ? 'gold' : 'stone');
                    setText(eSealTask, `当前：${describeTaskZh(selCit.taskState, selCit.carryKind)}`);
                    const logs = selCit.chronicle.slice(-3);
                    for (let i = 0; i < 3; i++) {
                        setText(eSealLogs[i], logs[i] ? `· ${logs[i]}` : '');
                    }
                }

                // Bottom 7-Skill Deck & Hint
                for (let i = 0; i < SKILL_DECK.length; i++) {
                    const sk = SKILL_DECK[i];
                    const on = sk.id === state.activeBrush;
                    setTheme(eSkBtns[i], on ? 'parchmentOn' : 'stone');
                    setTheme(eSkTxts[i], on ? 'inkBold' : 'bodyIvory');
                    if (on) {
                        const fireSuffix = state.activeFireCount > 0 ? `  |  🔥 城内火情 ${state.activeFireCount} 处（子民挑水扑救中）` : '';
                        setText(eHintTxt, `【${sk.nameZh}】${sk.hintZh}${fireSuffix}`);
                    }
                }

                // Modals
                setVis(eModalMask, modalOpen);
                setVis(eHeroModal, state.heroModalOpen);
                if (state.heroModalOpen) {
                    for (let i = 0; i < LINEAGE_ORDER.length; i++) {
                        const on = LINEAGE_ORDER[i].id === state.draftHeroLineage;
                        setTheme(eLinBtns[i], on ? 'parchmentOn' : 'stone');
                        setTheme(eLinTs[i], on ? 'inkBold' : 'subGold');
                        setTheme(eLinDs[i], on ? 'inkTiny' : 'muted');
                    }
                    const dSpec = HERO_LINEAGES[state.draftHeroLineage];
                    const dName = dSpec.defaultNamesZh[state.draftHeroNameIdx % dSpec.defaultNamesZh.length];
                    setText(eHeroName, `当前赐名：「${dName}」 · ${dSpec.titleZh}`);
                    setText(eHeroAura, `天命光环：${dSpec.auraZh}`);
                }

                setVis(eChronModal, state.chronicleModalOpen);
                if (state.chronicleModalOpen) {
                    setText(eChronTitle, `${meta.nameZh}${meta.regionZh} · 编年史与营造总览（繁荣 ${Math.round(state.prosperity)}%）`);
                    const housesBuilt = state.buildings.filter((b) => b.kind === 1 && b.stage >= 1).length;
                    const eastHouses = state.buildings.filter((b) => b.kind === 1 && b.slot >= 4 && b.stage >= 1).length;
                    setText(eLmSts[0], wPct >= 100 ? '✦ 已竣工落成' : `营造中 ${wPct}%`);
                    setText(eLmSts[1], '已贯通（东岸可通行）');
                    setText(eLmSts[2], state.windTimer > 0 ? '神风加速运转中' : '河水驱动运转中');
                    setText(eLmSts[3], `圣火长明 · 神恩${tierName}`);
                    setText(eLmSts[4], state.activeFireCount > 0 ? '⚠ 烽烟示警中' : '戌守西北河谷');
                    setText(eLmSts[5], `已筑 ${housesBuilt}/6 栋（东岸 ${eastHouses} 栋）`);

                    const entries = state.cityChronicle.slice(-6).reverse();
                    for (let i = 0; i < 6; i++) {
                        const item = entries[i];
                        setText(eChronLines[i], item ? `【第 ${item.day} 日】${item.text}` : i === 0 ? '尚无新史册记载' : '');
                    }
                }
            };

            ctx.system(
                defineSystem({
                    name: 'ancient-realms.UiSyncSystem',
                    phase: 'preRender',
                    priority: -120,
                    run() {
                        syncUi();
                    },
                }),
            );

            syncUi();

            ctx.onDispose(() => {
                hudMount.destroy();
                uiHost.dispose();
            });
        },
    });
}
