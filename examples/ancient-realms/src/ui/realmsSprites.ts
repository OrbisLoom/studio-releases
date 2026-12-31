import * as THREE from 'three';
import { Texture2D } from '@orbisloom/vertecs';
import type { AssetLoader } from '@orbisloom/vertecs/renderer/AssetLoader';

interface AtlasEntry {
    key: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

function chamferRect(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    ch: number,
): void {
    const k = Math.min(ch, w * 0.35, h * 0.35);
    c.beginPath();
    c.moveTo(x + k, y);
    c.lineTo(x + w - k, y);
    c.lineTo(x + w, y + k);
    c.lineTo(x + w, y + h - k);
    c.lineTo(x + w - k, y + h);
    c.lineTo(x + k, y + h);
    c.lineTo(x, y + h - k);
    c.lineTo(x, y + k);
    c.closePath();
}

/**
 * Single 512×512 procedural Canvas texture atlas for《四朝神迹 · 体素古文明沙盒》.
 * Grounded in Carved Obsidian-Basalt Steles, Gilded Bronze Rivets, and Illuminated Parchment Scrolls:
 * - Zero blurry Gaussian drop shadows (crisp 2px solid bronze/stone hard shadow bases matching voxel lighting)
 * - Cohesive multi-tone 28×28 emblem icons for all 4 Dynasties, 7 Divine Powers, 4 Hero Lineages, and 6 Landmarks.
 */
export function registerAncientRealmsSprites(assets: AssetLoader): void {
    const ATLAS_SIZE = 512;
    const GUTTER = 4;
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    const ctx = canvas.getContext('2d')!;

    const entries: AtlasEntry[] = [];
    let curX = GUTTER;
    let curY = GUTTER;
    let rowH = 0;

    const add = (key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
        if (curX + w + GUTTER > ATLAS_SIZE) {
            curX = GUTTER;
            curY += rowH + GUTTER;
            rowH = 0;
        }
        const x = curX;
        const y = curY;
        ctx.save();
        ctx.translate(x, y);
        draw(ctx);
        ctx.restore();
        entries.push({ key, x, y, w, h });
        curX += w + GUTTER;
        if (h > rowH) rowH = h;
    };

    const drawStele9Slice = (
        key: string,
        topFill: string,
        botFill: string,
        borderHex: string,
        baseShadow: string,
        rivets = true,
        ch = 6,
    ) => {
        add(key, 48, 48, (c) => {
            // Crisp 2px hard base (no blurry SaaS shadow)
            chamferRect(c, 1, 3, 46, 44, ch);
            c.fillStyle = baseShadow;
            c.fill();

            const g = c.createLinearGradient(0, 1, 0, 45);
            g.addColorStop(0, topFill);
            g.addColorStop(1, botFill);
            chamferRect(c, 1, 1, 46, 44, ch);
            c.fillStyle = g;
            c.fill();

            // Subtle carved inner grain line
            c.strokeStyle = 'rgba(255,244,214,0.07)';
            c.lineWidth = 1;
            chamferRect(c, 4, 4, 40, 38, Math.max(2, ch - 2));
            c.stroke();

            // Gilded bronze outer trim
            c.strokeStyle = borderHex;
            c.lineWidth = 1.6;
            chamferRect(c, 1.5, 1.5, 45, 43, ch);
            c.stroke();

            if (rivets) {
                c.fillStyle = borderHex;
                const pts = [
                    [6, 6],
                    [40, 6],
                    [6, 38],
                    [40, 38],
                ];
                for (const [rx, ry] of pts) {
                    c.fillRect(rx, ry, 2, 2);
                }
            }
        });
    };

    // Obsidian-Limestone Steles & Buttons
    drawStele9Slice('ar:stone_plaque', 'rgba(20, 27, 41, 0.94)', 'rgba(12, 17, 27, 0.96)', '#b88f44', '#05080f', true, 7);
    drawStele9Slice('ar:stone_btn', 'rgba(26, 35, 52, 0.94)', 'rgba(16, 22, 35, 0.96)', '#8f7239', '#060912', false, 5);
    drawStele9Slice('ar:stone_btn_h', 'rgba(38, 51, 74, 0.96)', 'rgba(24, 33, 50, 0.98)', '#deb35c', '#060912', false, 5);
    drawStele9Slice('ar:stone_btn_p', 'rgba(14, 19, 30, 0.98)', 'rgba(10, 14, 22, 0.98)', '#f0c76e', '#04060c', false, 5);
    drawStele9Slice('ar:modal_stele', 'rgba(19, 25, 38, 0.98)', 'rgba(11, 15, 24, 0.99)', '#d9ae59', '#04060b', true, 8);

    // Warm Illuminated Parchment Scrolls & Active Cards
    drawStele9Slice('ar:parchment', '#f9efd9', '#ebd7b0', '#b38339', '#573b15', true, 6);
    drawStele9Slice('ar:parchment_h', '#fff7e5', '#f3e2be', '#cc9843', '#573b15', true, 6);
    drawStele9Slice('ar:parchment_p', '#e8d4ac', '#dac296', '#9e702b', '#472f0f', false, 6);
    drawStele9Slice('ar:speech_scroll', '#fbf2de', '#eedbb7', '#a87a35', '#4a3212', false, 6);
    drawStele9Slice('ar:seal_card', 'rgba(23, 30, 45, 0.96)', 'rgba(14, 19, 31, 0.98)', '#e2b55a', '#05080f', true, 7);

    // Burnished Imperial Gold CTA Tablets
    drawStele9Slice('ar:gold_btn', '#f0c35b', '#cc952d', '#fff0b8', '#6b470f', false, 6);
    drawStele9Slice('ar:gold_btn_h', '#ffd36e', '#dda438', '#fff8d6', '#6b470f', false, 6);
    drawStele9Slice('ar:gold_btn_p', '#cf9c34', '#b38020', '#ffe49c', '#54370a', false, 6);

    // Bronze Keycap & Recessed Gauge Track
    add('ar:keycap', 28, 26, (c) => {
        chamferRect(c, 1, 3, 26, 22, 4);
        c.fillStyle = '#5c4119';
        c.fill();
        chamferRect(c, 1, 1, 26, 21, 4);
        c.fillStyle = '#f2deb6';
        c.fill();
        c.strokeStyle = '#b3863c';
        c.lineWidth = 1.2;
        c.stroke();
    });

    add('ar:gauge_track', 36, 20, (c) => {
        chamferRect(c, 1, 1, 34, 18, 4);
        c.fillStyle = '#090d16';
        c.fill();
        c.strokeStyle = '#755b2c';
        c.lineWidth = 1.2;
        c.stroke();
    });

    // 4 Dynasty Crests (28×28)
    add('ar:civ_huaxia', 28, 28, (c) => {
        c.fillStyle = '#991b1b';
        c.fillRect(3, 19, 22, 5);
        c.fillStyle = '#dc2626';
        c.fillRect(6, 13, 16, 6);
        c.fillStyle = '#f59e0b';
        c.beginPath();
        c.moveTo(2, 13); c.lineTo(14, 6); c.lineTo(26, 13); c.closePath();
        c.fill();
        c.fillStyle = '#fde047';
        c.fillRect(12, 3, 4, 4);
        c.fillStyle = '#fef3c7';
        c.fillRect(12, 15, 4, 7);
    });

    add('ar:civ_egypt', 28, 28, (c) => {
        c.fillStyle = '#b45309';
        c.beginPath();
        c.moveTo(3, 23); c.lineTo(14, 5); c.lineTo(25, 23); c.closePath();
        c.fill();
        c.fillStyle = '#f59e0b';
        c.beginPath();
        c.moveTo(3, 23); c.lineTo(14, 5); c.lineTo(14, 23); c.closePath();
        c.fill();
        c.fillStyle = '#fde047';
        c.beginPath();
        c.moveTo(10, 11); c.lineTo(14, 5); c.lineTo(18, 11); c.closePath();
        c.fill();
        c.fillStyle = '#38bdf8';
        c.fillRect(12, 18, 4, 5);
    });

    add('ar:civ_greece', 28, 28, (c) => {
        c.fillStyle = '#38bdf8';
        c.beginPath();
        c.moveTo(3, 10); c.lineTo(14, 4); c.lineTo(25, 10); c.closePath();
        c.fill();
        c.fillStyle = '#f8fafc';
        c.fillRect(4, 10, 20, 3);
        c.fillRect(6, 13, 3, 9);
        c.fillRect(12.5, 13, 3, 9);
        c.fillRect(19, 13, 3, 9);
        c.fillStyle = '#cbd5e1';
        c.fillRect(3, 22, 22, 3);
    });

    add('ar:civ_babylon', 28, 28, (c) => {
        c.fillStyle = '#1d4ed8';
        c.fillRect(3, 18, 22, 6);
        c.fillStyle = '#2563eb';
        c.fillRect(6, 12, 16, 6);
        c.fillStyle = '#3b82f6';
        c.fillRect(9, 7, 10, 5);
        c.fillStyle = '#22c55e';
        c.fillRect(5, 16, 4, 2);
        c.fillRect(19, 16, 4, 2);
        c.fillRect(11, 5, 6, 2);
        c.fillStyle = '#fbbf24';
        c.fillRect(12, 19, 4, 5);
    });

    // 7 Divine Power Icons (28×28)
    add('ar:sk_rain', 28, 28, (c) => {
        c.fillStyle = '#bae6fd';
        c.fillRect(6, 6, 16, 6);
        c.fillRect(4, 9, 20, 5);
        c.fillStyle = '#38bdf8';
        c.fillRect(7, 16, 3, 7);
        c.fillRect(13, 18, 3, 7);
        c.fillRect(19, 16, 3, 7);
    });

    add('ar:sk_raise', 28, 28, (c) => {
        c.fillStyle = '#92400e';
        c.fillRect(3, 19, 22, 5);
        c.fillStyle = '#d97706';
        c.fillRect(6, 14, 16, 5);
        c.fillStyle = '#65a30d';
        c.fillRect(9, 10, 10, 4);
        c.fillStyle = '#fde047';
        c.beginPath();
        c.moveTo(14, 3); c.lineTo(19, 8); c.lineTo(9, 8); c.closePath();
        c.fill();
    });

    add('ar:sk_carve', 28, 28, (c) => {
        c.fillStyle = '#78350f';
        c.fillRect(3, 8, 7, 15);
        c.fillRect(18, 8, 7, 15);
        c.fillStyle = '#0284c7';
        c.fillRect(10, 13, 8, 10);
        c.fillStyle = '#7dd3fc';
        c.fillRect(11, 15, 6, 3);
    });

    add('ar:sk_bolt', 28, 28, (c) => {
        c.fillStyle = '#f97316';
        c.beginPath();
        c.moveTo(16, 3); c.lineTo(7, 15); c.lineTo(13, 15); c.lineTo(10, 25); c.lineTo(21, 12); c.lineTo(15, 12);
        c.closePath();
        c.fill();
        c.fillStyle = '#fef08a';
        c.fillRect(12, 10, 4, 5);
    });

    add('ar:sk_wind', 28, 28, (c) => {
        c.strokeStyle = '#7dd3fc';
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(4, 10); c.lineTo(19, 10); c.arc(19, 7.5, 2.5, Math.PI * 0.5, -Math.PI * 0.6, true);
        c.stroke();
        c.strokeStyle = '#e0f2fe';
        c.beginPath();
        c.moveTo(3, 16); c.lineTo(22, 16); c.arc(22, 19, 3, -Math.PI * 0.5, Math.PI * 0.6, false);
        c.stroke();
        c.strokeStyle = '#38bdf8';
        c.beginPath();
        c.moveTo(7, 22); c.lineTo(16, 22);
        c.stroke();
    });

    add('ar:sk_bloom', 28, 28, (c) => {
        c.fillStyle = '#854d0e';
        c.fillRect(12, 16, 4, 8);
        c.fillStyle = '#22c55e';
        c.fillRect(7, 8, 14, 9);
        c.fillStyle = '#86efac';
        c.fillRect(10, 5, 8, 5);
        c.fillStyle = '#fde047';
        c.fillRect(5, 6, 3, 3);
        c.fillRect(20, 7, 3, 3);
    });

    add('ar:sk_spawn', 28, 28, (c) => {
        c.fillStyle = '#fde047';
        c.fillRect(9, 3, 10, 2);
        c.fillStyle = '#f4c7a1';
        c.fillRect(10, 6, 8, 7);
        c.fillStyle = '#f59e0b';
        c.fillRect(7, 14, 14, 10);
        c.fillStyle = '#fffbeb';
        c.fillRect(12, 16, 4, 6);
    });

    // 4 Hero Lineage Icons (28×28)
    add('ar:lin_artisan', 28, 28, (c) => {
        c.fillStyle = '#b45309';
        c.fillRect(12, 11, 4, 13);
        c.fillStyle = '#cbd5e1';
        c.fillRect(6, 6, 16, 6);
        c.fillStyle = '#fbbf24';
        c.fillRect(11, 6, 6, 6);
    });
    add('ar:lin_agrarian', 28, 28, (c) => {
        c.fillStyle = '#16a34a';
        c.fillRect(13, 8, 2, 16);
        c.fillStyle = '#fde047';
        c.fillRect(8, 7, 4, 4); c.fillRect(16, 7, 4, 4);
        c.fillRect(8, 13, 4, 4); c.fillRect(16, 13, 4, 4);
        c.fillRect(11, 4, 6, 3);
    });
    add('ar:lin_guardian', 28, 28, (c) => {
        c.fillStyle = '#0284c7';
        c.beginPath();
        c.moveTo(6, 5); c.lineTo(22, 5); c.lineTo(20, 17); c.lineTo(14, 24); c.lineTo(8, 17); c.closePath();
        c.fill();
        c.fillStyle = '#bae6fd';
        c.fillRect(12, 8, 4, 10);
    });
    add('ar:lin_sage', 28, 28, (c) => {
        c.fillStyle = '#7c2d12';
        c.fillRect(7, 17, 14, 6);
        c.fillStyle = '#f97316';
        c.beginPath();
        c.moveTo(14, 4); c.lineTo(20, 16); c.lineTo(8, 16); c.closePath();
        c.fill();
        c.fillStyle = '#fef08a';
        c.fillRect(12, 10, 4, 6);
    });

    // 6 Landmark Icons (28×28)
    add('ar:lm_wonder', 28, 28, (c) => {
        c.fillStyle = '#d97706'; c.fillRect(4, 18, 20, 6);
        c.fillStyle = '#f59e0b'; c.fillRect(7, 12, 14, 6);
        c.fillStyle = '#fde047'; c.fillRect(10, 6, 8, 6);
    });
    add('ar:lm_bridge', 28, 28, (c) => {
        c.fillStyle = '#38bdf8'; c.fillRect(3, 19, 22, 5);
        c.fillStyle = '#cbd5e1'; c.fillRect(3, 11, 22, 5);
        c.fillStyle = '#0f172a'; c.beginPath(); c.arc(14, 19, 5, Math.PI, 0); c.fill();
    });
    add('ar:lm_mill', 28, 28, (c) => {
        c.strokeStyle = '#d97706'; c.lineWidth = 3;
        c.beginPath(); c.arc(14, 14, 8, 0, Math.PI * 2); c.stroke();
        c.fillStyle = '#fde047'; c.fillRect(13, 4, 2, 20); c.fillRect(4, 13, 20, 2);
    });
    add('ar:lm_altar', 28, 28, (c) => {
        c.fillStyle = '#94a3b8'; c.fillRect(6, 17, 16, 6);
        c.fillStyle = '#fb923c'; c.fillRect(10, 8, 8, 9);
        c.fillStyle = '#fef08a'; c.fillRect(12, 5, 4, 7);
    });
    add('ar:lm_tower', 28, 28, (c) => {
        c.fillStyle = '#94a3b8'; c.fillRect(9, 10, 10, 14);
        c.fillStyle = '#dc2626'; c.fillRect(7, 6, 14, 4);
        c.fillStyle = '#fde047'; c.fillRect(12, 3, 4, 3);
    });
    add('ar:lm_house', 28, 28, (c) => {
        c.fillStyle = '#e2e8f0'; c.fillRect(6, 13, 16, 10);
        c.fillStyle = '#b45309';
        c.beginPath(); c.moveTo(4, 13); c.lineTo(14, 5); c.lineTo(24, 13); c.closePath(); c.fill();
        c.fillStyle = '#fbbf24'; c.fillRect(12, 16, 4, 7);
    });

    // 3 Time-of-Day Icons + Sound Icons (24×24)
    add('ar:tod_day', 24, 24, (c) => {
        c.fillStyle = '#fde047';
        c.beginPath(); c.arc(12, 12, 6, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#f59e0b';
        c.fillRect(11, 2, 2, 3); c.fillRect(11, 19, 2, 3);
        c.fillRect(2, 11, 3, 2); c.fillRect(19, 11, 3, 2);
    });
    add('ar:tod_dusk', 24, 24, (c) => {
        c.fillStyle = '#fb923c';
        c.beginPath(); c.arc(12, 15, 6, Math.PI, 0); c.fill();
        c.fillStyle = '#f43f5e';
        c.fillRect(3, 15, 18, 3);
    });
    add('ar:tod_night', 24, 24, (c) => {
        c.fillStyle = '#fde047';
        c.beginPath(); c.arc(13, 12, 7, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#141b29';
        c.beginPath(); c.arc(16, 10, 6, 0, Math.PI * 2); c.fill();
    });

    const drawSnd = (key: string, muted: boolean) => {
        add(key, 24, 24, (c) => {
            c.fillStyle = muted ? '#94a3b8' : '#f3e3c3';
            c.beginPath();
            c.moveTo(4, 9); c.lineTo(9, 9); c.lineTo(14, 5); c.lineTo(14, 19); c.lineTo(9, 15); c.lineTo(4, 15);
            c.closePath(); c.fill();
            c.strokeStyle = muted ? '#ef4444' : '#f0c35b';
            c.lineWidth = 2;
            if (muted) {
                c.beginPath(); c.moveTo(16, 9); c.lineTo(21, 15); c.moveTo(21, 9); c.lineTo(16, 15); c.stroke();
            } else {
                c.beginPath(); c.arc(15, 12, 4, -0.7, 0.7); c.stroke();
                c.beginPath(); c.arc(15, 12, 7, -0.7, 0.7); c.stroke();
            }
        });
    };
    drawSnd('ar:snd_on', false);
    drawSnd('ar:snd_off', true);

    add('ar:vignette', 16, 128, (c) => {
        const g = c.createLinearGradient(0, 0, 0, 128);
        g.addColorStop(0, 'rgba(6, 9, 16, 0.34)');
        g.addColorStop(0.18, 'rgba(6, 9, 16, 0)');
        g.addColorStop(0.82, 'rgba(6, 9, 16, 0)');
        g.addColorStop(1, 'rgba(6, 9, 16, 0.38)');
        c.fillStyle = g;
        c.fillRect(0, 0, 16, 128);
    });

    const threeTex = new THREE.CanvasTexture(canvas);
    threeTex.colorSpace = THREE.SRGBColorSpace;
    const atlas = new Texture2D(threeTex, canvas.width, canvas.height);
    atlas.setNearest(false);
    assets.registerTexture('ar:atlas', atlas);
    for (const e of entries) {
        assets.registerTexture(e.key, atlas.subTexture({ x: e.x, y: e.y, width: e.w, height: e.h }));
    }
}
