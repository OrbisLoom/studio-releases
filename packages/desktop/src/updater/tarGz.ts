/**
 * Deterministic, zero-dependency POSIX USTAR `.tar.gz` packer & safe unpacker.
 * Used for Layer-2 Studio UI + Daemon OTA hot-upgrade payloads (~1.5 MB).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const str = Math.max(0, Math.floor(value)).toString(8).padStart(length - 1, '0');
  buf.write(str.slice(-(length - 1)), offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function createTarHeader(relPosixPath: string, size: number, mtimeSec: number, mode = 0o644): Buffer {
  const header = Buffer.alloc(512, 0);
  let name = relPosixPath;
  let prefix = '';

  if (Buffer.byteLength(name, 'utf8') > 100) {
    const idx = name.lastIndexOf('/');
    if (idx <= 0) {
      throw new Error(`TAR entry filename exceeds 100 bytes: ${relPosixPath}`);
    }
    prefix = name.slice(0, idx);
    name = name.slice(idx + 1);
    if (Buffer.byteLength(prefix, 'utf8') > 155 || Buffer.byteLength(name, 'utf8') > 100) {
      throw new Error(`TAR entry path exceeds USTAR limit: ${relPosixPath}`);
    }
  }

  header.write(name, 0, Math.min(100, Buffer.byteLength(name)), 'utf8');
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 0); // uid
  writeOctal(header, 116, 8, 0); // gid
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtimeSec);

  // Checksum field filled with spaces while computing sum
  header.fill(0x20, 148, 156);
  header[156] = '0'.charCodeAt(0); // regular file
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) {
    header.write(prefix, 345, Math.min(155, Buffer.byteLength(prefix)), 'utf8');
  }

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i]!;
  const chk = sum.toString(8).padStart(6, '0');
  header.write(chk, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function collectFilesSorted(rootDir: string, currentRel = '', out: string[] = []): string[] {
  const absDir = currentRel ? path.join(rootDir, currentRel) : rootDir;
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const rel = currentRel ? `${currentRel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      collectFilesSorted(rootDir, rel, out);
    } else if (ent.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

export function packDirectoryToTarGz(rootDir: string): Buffer {
  const relFiles = collectFilesSorted(rootDir);
  const blocks: Buffer[] = [];
  // Deterministic mtime so identical builds yield identical SHA-256
  const fixedMtime = 1735689600;

  for (const relPosix of relFiles) {
    const absPath = path.join(rootDir, ...relPosix.split('/'));
    const content = fs.readFileSync(absPath);
    const mode = relPosix.endsWith('.mjs') || relPosix.endsWith('.sh') ? 0o755 : 0o644;
    blocks.push(createTarHeader(relPosix, content.length, fixedMtime, mode));
    blocks.push(content);
    const rem = content.length % 512;
    if (rem > 0) {
      blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }

  // Two zeroed 512-byte EOF blocks
  blocks.push(Buffer.alloc(1024, 0));
  const tarBuf = Buffer.concat(blocks);
  return zlib.gzipSync(tarBuf, { level: 9 });
}

function readNullTerminatedString(buf: Buffer, offset: number, maxLen: number): string {
  let end = offset;
  const limit = offset + maxLen;
  while (end < limit && buf[end] !== 0) end++;
  return buf.subarray(offset, end).toString('utf8');
}

export function extractTarGzToDirectory(gzBuffer: Buffer, destDir: string): string[] {
  const tar = zlib.gunzipSync(gzBuffer);
  const absDest = path.resolve(destDir);
  fs.mkdirSync(absDest, { recursive: true });

  const extracted: string[] = [];
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;

    // Check for zeroed EOF block
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const name = readNullTerminatedString(header, 0, 100);
    const prefix = readNullTerminatedString(header, 345, 155);
    const rawRel = prefix ? `${prefix}/${name}` : name;
    const normalizedRel = rawRel.replace(/\\/g, '/').replace(/^\/+/, '');

    if (!normalizedRel || normalizedRel.split('/').some((seg) => seg === '..' || seg === '.')) {
      throw new Error(`Unsafe TAR entry path rejected: "${rawRel}"`);
    }

    const sizeOctal = readNullTerminatedString(header, 124, 12).trim();
    const size = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
    if (!Number.isFinite(size) || size < 0 || offset + size > tar.length) {
      throw new Error(`Corrupt TAR entry size for "${normalizedRel}": ${sizeOctal}`);
    }

    const typeFlag = header[156];
    const isDir = typeFlag === '5'.charCodeAt(0) || normalizedRel.endsWith('/');
    const targetAbs = path.resolve(absDest, ...normalizedRel.split('/'));
    if (!targetAbs.startsWith(`${absDest}${path.sep}`) && targetAbs !== absDest) {
      throw new Error(`TAR path traversal blocked: "${rawRel}"`);
    }

    if (isDir) {
      fs.mkdirSync(targetAbs, { recursive: true });
    } else if (typeFlag === 0 || typeFlag === '0'.charCodeAt(0)) {
      fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
      fs.writeFileSync(targetAbs, tar.subarray(offset, offset + size));
      extracted.push(normalizedRel);
    }

    const padded = Math.ceil(size / 512) * 512;
    offset += padded;
  }

  return extracted;
}
