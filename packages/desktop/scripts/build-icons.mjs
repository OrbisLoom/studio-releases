#!/usr/bin/env node
/**
 * Deterministic multi-platform desktop icon builder for OrbisLoom Studio.
 *
 * Supports two visual masters:
 *   --variant=vector  (default) Layered geometric SVG master (icon-vector.svg + icon-vector-small.svg)
 *   --variant=clay    3D tactile clay & brushed brass master (icon-clay3d.png)
 *
 * Outputs into packages/desktop/build/:
 *   - icon.png      (512x512 transparent PNG for BrowserWindow & Linux)
 *   - icon@2x.png   (1024x1024 transparent PNG)
 *   - icon.ico      (Multi-resolution Windows 11 ICO: 16, 24, 32, 48, 64, 128, 256)
 *   - icon.icns     (Multi-resolution macOS Retina ICNS: 16..1024)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(DESKTOP_ROOT, 'assets');
const BUILD_DIR = path.join(DESKTOP_ROOT, 'build');

const args = process.argv.slice(2);
const variantFlag = args.find((a) => a.startsWith('--variant='));
const variant = variantFlag ? variantFlag.slice('--variant='.length).trim() : 'vector';
const genClayOc = args.includes('--gen-clay');
const importClayFlag = args.find((a) => a.startsWith('--import-clay='));
const previewOutFlag = args.find((a) => a.startsWith('--preview-dir='));

if (variant !== 'vector' && variant !== 'clay') {
  console.error(`[build-icons] Invalid --variant="${variant}". Expected "vector" or "clay".`);
  process.exit(1);
}

/**
 * Encodes an array of { size, png } buffers into a standard Windows Vista/11 PNG-in-ICO file.
 */
function encodeIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(count, 4);

  const dirTable = Buffer.alloc(count * 16);
  let dataOffset = 6 + count * 16;

  entries.forEach((entry, idx) => {
    const pos = idx * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    dirTable.writeUInt8(dim, pos + 0); // width
    dirTable.writeUInt8(dim, pos + 1); // height
    dirTable.writeUInt8(0, pos + 2); // palette count
    dirTable.writeUInt8(0, pos + 3); // reserved
    dirTable.writeUInt16LE(1, pos + 4); // color planes
    dirTable.writeUInt16LE(32, pos + 6); // bits per pixel
    dirTable.writeUInt32LE(entry.png.length, pos + 8); // byte size
    dirTable.writeUInt32LE(dataOffset, pos + 12); // byte offset
    dataOffset += entry.png.length;
  });

  return Buffer.concat([header, dirTable, ...entries.map((e) => e.png)]);
}

/**
 * Encodes PNG buffers into an Apple macOS .icns container.
 */
function encodeIcns(sizeToPng) {
  const osTypes = [
    { type: 'icp4', size: 16 },
    { type: 'icp5', size: 32 },
    { type: 'icp6', size: 64 },
    { type: 'ic07', size: 128 },
    { type: 'ic08', size: 256 },
    { type: 'ic09', size: 512 },
    { type: 'ic10', size: 1024 },
  ];

  const chunks = [];
  let totalBytes = 8;

  for (const spec of osTypes) {
    const png = sizeToPng.get(spec.size);
    if (!png) continue;
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(spec.type, 0, 4, 'ascii');
    chunkHeader.writeUInt32BE(8 + png.length, 4);
    chunks.push(chunkHeader, png);
    totalBytes += 8 + png.length;
  }

  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(totalBytes, 4);
  return Buffer.concat([fileHeader, ...chunks]);
}

/**
 * Imports a full-bleed studio render of Variant B, detects/crops the centered squircle tile,
 * applies a clean transparent squircle alpha mask + drop shadow matching macOS/Win11 icon metrics.
 */
async function importClayRawToTransparentMaster(rawPath, outMasterPath) {
  const img = sharp(rawPath);
  const meta = await img.metadata();
  const w = meta.width ?? 1024;
  const h = meta.height ?? 1024;

  // Scan center horizontal & vertical lines to find exact tile bounds above dark studio backdrop (#101216)
  const { data } = await img.raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const pxLum = (x, y) => {
    const i = (y * w + x) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  const bgLum = (pxLum(8, 8) + pxLum(w - 8, 8) + pxLum(8, h - 8) + pxLum(w - 8, h - 8)) / 4;
  const threshold = bgLum + 10;

  let left = Math.round(w * 0.13);
  let right = Math.round(w * 0.87);
  let top = Math.round(h * 0.13);
  let bottom = Math.round(h * 0.87);

  const midY = Math.floor(h / 2);
  const midX = Math.floor(w / 2);
  for (let x = 4; x < midX; x++) {
    if (pxLum(x, midY) > threshold) {
      left = x;
      break;
    }
  }
  for (let x = w - 5; x > midX; x--) {
    if (pxLum(x, midY) > threshold) {
      right = x;
      break;
    }
  }
  for (let y = 4; y < midY; y++) {
    if (pxLum(midX, y) > threshold) {
      top = y;
      break;
    }
  }
  for (let y = h - 5; y > midY; y--) {
    if (pxLum(midX, y) > threshold) {
      bottom = y;
      break;
    }
  }

  // Inset by 2px to avoid any dark studio backdrop anti-aliased fringe
  const inset = 2;
  const cropLeft = Math.max(0, left + inset);
  const cropTop = Math.max(0, top + inset);
  const cropW = Math.min(w - cropLeft, right - left - inset * 2);
  const cropH = Math.min(h - cropTop, bottom - top - inset * 2);

  const tileSize = 856;
  const croppedTile = await sharp(rawPath)
    .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
    .resize(tileSize, tileSize, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();

  // Apply crisp squircle alpha mask (rx=192) onto tileSize x tileSize
  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tileSize}" height="${tileSize}">
      <rect x="0" y="0" width="${tileSize}" height="${tileSize}" rx="192" ry="192" fill="#fff"/>
    </svg>`,
  );
  const maskedTile = await sharp(croppedTile)
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png()
    .toBuffer();

  // Compose onto 1024x1024 transparent canvas with subtle elevation shadow
  const shadowSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
      <defs>
        <filter id="s" x="-10%" y="-10%" width="120%" height="125%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
      </defs>
      <rect x="88" y="102" width="848" height="848" rx="192" ry="192" fill="#000" fill-opacity="0.44" filter="url(#s)"/>
    </svg>`,
  );

  await sharp(shadowSvg)
    .composite([{ input: maskedTile, left: 84, top: 84 }])
    .png()
    .toFile(outMasterPath);

  console.log(
    `[build-icons] Imported 3D clay master (${cropW}x${cropH} @ [${cropLeft},${cropTop}]) -> ${path.relative(DESKTOP_ROOT, outMasterPath)}`,
  );
}

async function renderVariantAtSize(targetVariant, size) {
  if (targetVariant === 'vector') {
    const isSmall = size <= 32;
    const svgFile = isSmall
      ? path.join(ASSETS_DIR, 'icon-vector-small.svg')
      : path.join(ASSETS_DIR, 'icon-vector.svg');
    const density = isSmall ? 144 : size > 512 ? 144 : 72;
    return sharp(svgFile, { density })
      .resize(size, size, { kernel: sharp.kernel.lanczos3 })
      .png()
      .toBuffer();
  }

  const clayPath = path.join(ASSETS_DIR, 'icon-clay3d.png');
  return sharp(clayPath)
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();
}

async function generateClayViaOcGateway() {
  const ocScript = path.resolve(DESKTOP_ROOT, '../../../scripts/oc-gen.mjs');
  if (!fs.existsSync(ocScript)) {
    throw new Error(`OC Gateway CLI not found at ${ocScript}`);
  }
  const { pathToFileURL } = await import('node:url');
  const { generateViaOcGateway } = await import(pathToFileURL(ocScript).href);
  const rawTempPath = path.join(BUILD_DIR, '.oc-clay3d-raw.png');
  const prompt =
    'macOS Sonoma / Windows 11 desktop application icon tile centered on a dark studio background (#0E1016), ' +
    'no text, no letters, no watermark. ' +
    'A clean rounded-square squircle dark obsidian-indigo matte ceramic tile (#111827 to #182235) with a warm subtle top bevel. ' +
    'In the center sits a tactile matte indigo miniature planet sphere ("Orbis"), wrapped at a -24 degree tilt by a sculpted braided dual-strand orbital ring ("Loom") — ' +
    'one strand in warm burnished brass gold (#F2B155) interwoven with a second strand in luminous celadon cyan-teal ceramic (#4FD1C5) with clear 3D front-and-back occlusion, ' +
    'and a small glowing warm-ivory creative spark core node at the heart of the sphere. Handcrafted miniature diorama & Apple Design Award 3D app icon quality.';
  await generateViaOcGateway({
    prompt,
    outPath: rawTempPath,
    size: '1024*1024',
    quality: 'high',
  });
  await importClayRawToTransparentMaster(rawTempPath, path.join(ASSETS_DIR, 'icon-clay3d.png'));
  fs.rmSync(rawTempPath, { force: true });
}

async function generateComparisonBoard(previewDir) {
  fs.mkdirSync(previewDir, { recursive: true });
  const clayExists = fs.existsSync(path.join(ASSETS_DIR, 'icon-clay3d.png'));

  const vec1024 = await renderVariantAtSize('vector', 1024);
  fs.writeFileSync(path.join(previewDir, 'icon_variant_a_vector.png'), vec1024);
  if (!clayExists) {
    console.log(`[build-icons] Wrote Variant A preview to ${previewDir} (Variant B awaits OC Gateway generation via --gen-clay)`);
    return;
  }
  const clay1024 = await renderVariantAtSize('clay', 1024);
  fs.writeFileSync(path.join(previewDir, 'icon_variant_b_clay3d.png'), clay1024);

  const vec340 = await renderVariantAtSize('vector', 340);
  const clay340 = await renderVariantAtSize('clay', 340);
  const vec64 = await renderVariantAtSize('vector', 64);
  const clay64 = await renderVariantAtSize('clay', 64);
  const vec32 = await renderVariantAtSize('vector', 32);
  const clay32 = await renderVariantAtSize('clay', 32);
  const vec20 = await renderVariantAtSize('vector', 20);
  const clay20 = await renderVariantAtSize('clay', 20);

  const boardW = 1120;
  const boardH = 720;
  const backdropSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${boardW}" height="${boardH}">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0B0E15"/>
          <stop offset="100%" stop-color="#121723"/>
        </linearGradient>
      </defs>
      <rect width="${boardW}" height="${boardH}" fill="url(#bg)"/>

      <!-- Card A -->
      <rect x="44" y="40" width="496" height="640" rx="24" fill="#151B28" stroke="#263147" stroke-width="2"/>
      <text x="292" y="88" fill="#F8FAFC" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="700" text-anchor="middle">Variant A — Layered Geometric Vector</text>
      <text x="292" y="116" fill="#94A3B8" font-family="Segoe UI, system-ui, sans-serif" font-size="14" text-anchor="middle">Pure SVG Master · Razor-sharp 16px taskbar override</text>

      <!-- Card A Dark & Light Taskbar Strips -->
      <rect x="84" y="510" width="200" height="76" rx="14" fill="#0A0D14" stroke="#1E293B" stroke-width="1.5"/>
      <text x="184" y="610" fill="#64748B" font-family="Segoe UI, system-ui, sans-serif" font-size="12" text-anchor="middle">Dark Taskbar (64 / 32 / 20px)</text>
      <rect x="300" y="510" width="200" height="76" rx="14" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="400" y="610" fill="#64748B" font-family="Segoe UI, system-ui, sans-serif" font-size="12" text-anchor="middle">Light Taskbar (64 / 32 / 20px)</text>

      <!-- Card B -->
      <rect x="580" y="40" width="496" height="640" rx="24" fill="#151B28" stroke="#263147" stroke-width="2"/>
      <text x="828" y="88" fill="#F8FAFC" font-family="Segoe UI, system-ui, sans-serif" font-size="22" font-weight="700" text-anchor="middle">Variant B — 3D Tactile Clay &amp; Brass</text>
      <text x="828" y="116" fill="#94A3B8" font-family="Segoe UI, system-ui, sans-serif" font-size="14" text-anchor="middle">Handcrafted Matte Ceramic + Braided Brass &amp; Celadon</text>

      <!-- Card B Dark & Light Taskbar Strips -->
      <rect x="620" y="510" width="200" height="76" rx="14" fill="#0A0D14" stroke="#1E293B" stroke-width="1.5"/>
      <text x="720" y="610" fill="#64748B" font-family="Segoe UI, system-ui, sans-serif" font-size="12" text-anchor="middle">Dark Taskbar (64 / 32 / 20px)</text>
      <rect x="836" y="510" width="200" height="76" rx="14" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="936" y="610" fill="#64748B" font-family="Segoe UI, system-ui, sans-serif" font-size="12" text-anchor="middle">Light Taskbar (64 / 32 / 20px)</text>
    </svg>`,
  );

  await sharp(backdropSvg)
    .composite([
      // Variant A Hero + Taskbar sizes
      { input: vec340, left: 122, top: 142 },
      { input: vec64, left: 102, top: 516 },
      { input: vec32, left: 184, top: 532 },
      { input: vec20, left: 236, top: 538 },
      { input: vec64, left: 318, top: 516 },
      { input: vec32, left: 400, top: 532 },
      { input: vec20, left: 452, top: 538 },

      // Variant B Hero + Taskbar sizes
      { input: clay340, left: 658, top: 142 },
      { input: clay64, left: 638, top: 516 },
      { input: clay32, left: 720, top: 532 },
      { input: clay20, left: 772, top: 538 },
      { input: clay64, left: 854, top: 516 },
      { input: clay32, left: 936, top: 532 },
      { input: clay20, left: 988, top: 538 },
    ])
    .png()
    .toFile(path.join(previewDir, 'icon_variants_comparison.png'));

  console.log(`[build-icons] Generated side-by-side comparison sheet in ${previewDir}`);
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  if (genClayOc) {
    await generateClayViaOcGateway();
  } else if (importClayFlag) {
    const rawPath = importClayFlag.slice('--import-clay='.length).trim();
    await importClayRawToTransparentMaster(rawPath, path.join(ASSETS_DIR, 'icon-clay3d.png'));
  }

  const allSizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
  const sizeMap = new Map();
  for (const sz of allSizes) {
    sizeMap.set(sz, await renderVariantAtSize(variant, sz));
  }

  fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), sizeMap.get(512));
  fs.writeFileSync(path.join(BUILD_DIR, 'icon@2x.png'), sizeMap.get(1024));

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoBuf = encodeIco(icoSizes.map((sz) => ({ size: sz, png: sizeMap.get(sz) })));
  fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), icoBuf);

  const icnsBuf = encodeIcns(sizeMap);
  fs.writeFileSync(path.join(BUILD_DIR, 'icon.icns'), icnsBuf);

  console.log(
    `[build-icons] Built icon.png (512px), icon@2x.png (1024px), icon.ico (${(icoBuf.length / 1024).toFixed(1)} KB), icon.icns (${(icnsBuf.length / 1024).toFixed(1)} KB) [variant=${variant}]`,
  );

  if (previewOutFlag) {
    const previewDir = previewOutFlag.slice('--preview-dir='.length).trim();
    await generateComparisonBoard(previewDir);
  }
}

main().catch((err) => {
  console.error('[build-icons] Failed:', err);
  process.exit(1);
});
