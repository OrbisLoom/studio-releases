import { Theme } from '@orbisloom/vertecs';
import type { AssetLoader } from '@orbisloom/vertecs/renderer/AssetLoader';
import { registerAncientRealmsSprites } from './realmsSprites';

/**
 * Five-Dimension Visual Motif for《四朝神迹 · 体素古文明沙盒》(`ancient-realms`):
 * 1. Diegetic Materiality: Carved Obsidian-Basalt Steles (`stonePlaque`) with gilded bronze corner rivets
 *    + Warm Illuminated Parchment Scrolls (`parchment`, `speechScroll`) + Burnished Imperial Gold Tablets (`goldBtn`).
 * 2. 2D↔3D Lighting Cohesion: Crisp chamfered stone edges + 2px solid bronze/basalt hard drop base (ZERO blurry grey Gaussian shadow).
 * 3. Typography Personality: Explicit `FusionPixelZh` (`fusion-pixel-12px-proportional-zh_hans.woff2`) + Song serif fallback (`crispText: true`).
 * 4. Anti-SaaS Grouping: Left Dynasty Stele + Right Sanctuary Stele + Bottom 7-Skill Altar Deck (75%+ central viewport open).
 * 5. Tactile Weight: Physical `pressedOffsetY: 2` button depression into carved stone sockets.
 */
export const REALMS_FONT_FAMILY = '"FusionPixelZh", "Songti SC", "STSong", "Noto Serif SC", serif';

export function createAncientRealmsTheme(assets: AssetLoader): Theme {
    registerAncientRealmsSprites(assets);

    const ns12 = { top: 12, right: 12, bottom: 12, left: 12 };
    const ns6 = { top: 6, right: 6, bottom: 6, left: 6 };
    const ns0 = { top: 0, right: 0, bottom: 0, left: 0 };

    const theme = new Theme({
        colors: {
            white: 0xffffff,
            ivory: 0xf7eed8,
            gold: 0xf3c664,
            amber: 0xffb347,
            mutedStone: 0xb4bfd4,
            inkBrown: 0x3b260c,
            inkSubtle: 0x6e4f23,
            jade: 0x4ade80,
            sky: 0x7dd3fc,
            gaugeGold: 0xf0be52,
            gaugeTrack: 0x263248,
            dimMask: 0x050811,
        },
        fonts: {
            kbd: { fontId: 'pixel12', size: 11, family: REALMS_FONT_FAMILY, weight: 800, lineHeightRatio: 1.1 },
            tiny: { fontId: 'pixel12', size: 12, family: REALMS_FONT_FAMILY, weight: 600, lineHeightRatio: 1.25 },
            body: { fontId: 'pixel12', size: 13, family: REALMS_FONT_FAMILY, weight: 700, lineHeightRatio: 1.28 },
            btn: { fontId: 'pixel12', size: 14, family: REALMS_FONT_FAMILY, weight: 700, lineHeightRatio: 1.2 },
            sub: { fontId: 'pixel12', size: 15, family: REALMS_FONT_FAMILY, weight: 800, lineHeightRatio: 1.25 },
            title: { fontId: 'pixel12', size: 20, family: REALMS_FONT_FAMILY, weight: 900, lineHeightRatio: 1.2 },
        },
        spacing: {
            none: 0,
            xs: 4,
            sm: 8,
            md: 12,
            lg: 16,
        },
        styleBoxes: {
            vignette: { textureKey: 'ar:vignette', nineSlice: ns0, repeat: 'stretch', tint: 'white' },
            stonePlaque: { textureKey: 'ar:stone_plaque', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            stoneBtn: { textureKey: 'ar:stone_btn', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            stoneBtnH: { textureKey: 'ar:stone_btn_h', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            stoneBtnP: { textureKey: 'ar:stone_btn_p', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            modalStele: { textureKey: 'ar:modal_stele', nineSlice: ns12, repeat: 'stretch', tint: 'white' },

            parchment: { textureKey: 'ar:parchment', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            parchmentH: { textureKey: 'ar:parchment_h', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            parchmentP: { textureKey: 'ar:parchment_p', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            speechScroll: { textureKey: 'ar:speech_scroll', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            sealCard: { textureKey: 'ar:seal_card', nineSlice: ns12, repeat: 'stretch', tint: 'white' },

            goldBtn: { textureKey: 'ar:gold_btn', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            goldBtnH: { textureKey: 'ar:gold_btn_h', nineSlice: ns12, repeat: 'stretch', tint: 'white' },
            goldBtnP: { textureKey: 'ar:gold_btn_p', nineSlice: ns12, repeat: 'stretch', tint: 'white' },

            keycap: { textureKey: 'ar:keycap', nineSlice: ns6, repeat: 'stretch', tint: 'white' },
            gaugeTrack: { textureKey: 'ar:gauge_track', nineSlice: ns6, repeat: 'stretch', tint: 'white' },
            gaugeSegOn: { textureKey: 'ui:white', nineSlice: ns0, repeat: 'none', tint: 'gaugeGold' },
            gaugeSegOff: { textureKey: 'ui:white', nineSlice: ns0, repeat: 'none', tint: 'gaugeTrack' },
            solidMask: { textureKey: 'ui:white', nineSlice: ns0, repeat: 'none', tint: 'dimMask' },
        },
    });

    // Panels
    theme.registerTheme('panel', 'default', { background: '', padding: 'none' });
    theme.registerTheme('panel', 'clear', { background: '', padding: 'none' });
    theme.registerTheme('panel', 'vignette', { background: 'vignette', padding: 'none' });
    theme.registerTheme('panel', 'stele', { background: 'stonePlaque', padding: 'none' });
    theme.registerTheme('panel', 'cardStone', { background: 'stoneBtn', padding: 'none' });
    theme.registerTheme('panel', 'parchment', { background: 'parchment', padding: 'none' });
    theme.registerTheme('panel', 'speech', { background: 'speechScroll', padding: 'none' });
    theme.registerTheme('panel', 'seal', { background: 'sealCard', padding: 'none' });
    theme.registerTheme('panel', 'modal', { background: 'modalStele', padding: 'lg' });
    theme.registerTheme('panel', 'keycap', { background: 'keycap', padding: 'none' });
    theme.registerTheme('panel', 'gaugeTrack', { background: 'gaugeTrack', padding: 'none' });
    theme.registerTheme('panel', 'segOn', { background: 'gaugeSegOn', padding: 'none' });
    theme.registerTheme('panel', 'segOff', { background: 'gaugeSegOff', padding: 'none' });
    theme.registerTheme('panel', 'mask', { background: 'solidMask', padding: 'none' });

    // Texts
    theme.registerTheme('text', 'default', { font: 'body', color: 'ivory' });
    theme.registerTheme('text', 'title', { font: 'title', color: 'gold' });
    theme.registerTheme('text', 'subGold', { font: 'sub', color: 'gold' });
    theme.registerTheme('text', 'subIvory', { font: 'sub', color: 'ivory' });
    theme.registerTheme('text', 'bodyIvory', { font: 'body', color: 'ivory' });
    theme.registerTheme('text', 'muted', { font: 'tiny', color: 'mutedStone' });
    theme.registerTheme('text', 'jade', { font: 'tiny', color: 'jade' });
    theme.registerTheme('text', 'sky', { font: 'tiny', color: 'sky' });
    theme.registerTheme('text', 'inkBold', { font: 'btn', color: 'inkBrown' });
    theme.registerTheme('text', 'inkBody', { font: 'body', color: 'inkBrown' });
    theme.registerTheme('text', 'inkTiny', { font: 'tiny', color: 'inkSubtle' });
    theme.registerTheme('text', 'kbd', { font: 'kbd', color: 'inkBrown' });

    // Buttons (all with tactile pressedOffsetY: 2)
    theme.registerTheme('button', 'default', {
        background: { normal: 'stoneBtn', hover: 'stoneBtnH', pressed: 'stoneBtnP', disabled: 'stoneBtn' },
        text: 'bodyIvory',
        padding: 'none',
        pressedOffsetY: 2,
    });
    theme.registerTheme('button', 'stone', {
        background: { normal: 'stoneBtn', hover: 'stoneBtnH', pressed: 'stoneBtnP', disabled: 'stoneBtn' },
        text: 'bodyIvory',
        padding: 'none',
        pressedOffsetY: 2,
    });
    theme.registerTheme('button', 'parchmentOn', {
        background: { normal: 'parchment', hover: 'parchmentH', pressed: 'parchmentP', disabled: 'parchment' },
        text: 'inkBold',
        padding: 'none',
        pressedOffsetY: 2,
    });
    theme.registerTheme('button', 'gold', {
        background: { normal: 'goldBtn', hover: 'goldBtnH', pressed: 'goldBtnP', disabled: 'goldBtn' },
        text: 'inkBold',
        padding: 'none',
        pressedOffsetY: 2,
    });

    return theme;
}
