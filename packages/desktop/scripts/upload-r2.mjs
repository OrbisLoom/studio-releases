#!/usr/bin/env node
/**
 * Zero-dependency Cloudflare R2 (S3-compatible AWS SigV4) release uploader for OrbisLoom Studio.
 *
 * Uploads immutable versioned release binaries FIRST (`max-age=31536000, immutable`),
 * then updates mutable pointer manifests LAST (`max-age=60, must-revalidate`) so
 * live clients never observe a manifest pointing to a not-yet-uploaded artifact.
 *
 * Environment variables (or loaded from local `.secrets.env`):
 *   R2_ACCOUNT_ID          Cloudflare Account ID (used to form https://<id>.r2.cloudflarestorage.com)
 *   R2_ENDPOINT            Optional explicit S3 endpoint URL (overrides R2_ACCOUNT_ID)
 *   R2_BUCKET              Target R2 bucket name (e.g. "orbisloom-dl")
 *   R2_ACCESS_KEY_ID       R2 S3 API Access Key ID
 *   R2_SECRET_ACCESS_KEY   R2 S3 API Secret Access Key
 *   R2_PREFIX              Object key prefix (default: "studio")
 *   R2_PUBLIC_BASE_URL     Public download domain (default: "https://dl.orbisloom.com")
 *
 * Usage:
 *   node packages/desktop/scripts/upload-r2.mjs [--dir=./release] [--prefix=studio] [--dry-run]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../..');

const rawArgs = process.argv.slice(2);
const dryRun = rawArgs.includes('--dry-run');
const pruneOld = rawArgs.includes('--prune-old');
const dirFlag = rawArgs.find((a) => a.startsWith('--dir='));
const prefixFlag = rawArgs.find((a) => a.startsWith('--prefix='));
const sourceDir = path.resolve(rootDir, dirFlag ? dirFlag.slice('--dir='.length) : 'release');

function loadSecretsEnvIfPresent() {
  const candidates = [
    path.join(rootDir, '.secrets.env'),
    path.resolve(rootDir, '..', '.secrets.env'),
    path.resolve(rootDir, '../..', '.secrets.env'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

const MUTABLE_MANIFESTS = new Set([
  'latest.yml',
  'latest-mac.yml',
  'latest-linux.yml',
  'studio-payload-latest.json',
  'SHA256SUMS.txt',
]);

function isDistributableFile(name) {
  if (MUTABLE_MANIFESTS.has(name)) return true;
  return (
    name.endsWith('.exe') ||
    name.endsWith('.dmg') ||
    name.endsWith('.zip') ||
    name.endsWith('.AppImage') ||
    name.endsWith('.blockmap') ||
    name.endsWith('.tar.gz')
  );
}

function guessContentType(name) {
  if (name.endsWith('.json')) return 'application/json; charset=utf-8';
  if (name.endsWith('.yml') || name.endsWith('.yaml')) return 'text/yaml; charset=utf-8';
  if (name.endsWith('.txt')) return 'text/plain; charset=utf-8';
  if (name.endsWith('.zip')) return 'application/zip';
  if (name.endsWith('.tar.gz')) return 'application/gzip';
  if (name.endsWith('.exe')) return 'application/vnd.microsoft.portable-executable';
  if (name.endsWith('.dmg')) return 'application/x-apple-diskimage';
  return 'application/octet-stream';
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
}

function encodeS3Key(key) {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function putObjectSigV4(opts) {
  const { endpointUrl, bucket, objectKey, body, contentType, cacheControl, accessKeyId, secretAccessKey } = opts;
  const endpoint = new URL(endpointUrl);
  const host = endpoint.host;
  const region = 'auto';
  const service = 's3';

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);

  const canonicalUri = `/${encodeURIComponent(bucket)}/${encodeS3Key(objectKey)}`;
  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'cache-control;content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const targetUrl = `${endpoint.origin}${canonicalUri}`;
  const res = await fetch(targetUrl, {
    method: 'PUT',
    headers: {
      'Cache-Control': cacheControl,
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`R2 PUT ${objectKey} failed: HTTP ${res.status} ${res.statusText} ${errText.slice(0, 300)}`);
  }
}

async function signedS3Request(opts) {
  const { method, endpointUrl, bucket, objectKey = '', query = '', accessKeyId, secretAccessKey } = opts;
  const endpoint = new URL(endpointUrl);
  const host = endpoint.host;
  const region = 'auto';
  const service = 's3';

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex('');

  const canonicalUri = objectKey
    ? `/${encodeURIComponent(bucket)}/${encodeS3Key(objectKey)}`
    : `/${encodeURIComponent(bucket)}`;
  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [method, canonicalUri, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const targetUrl = `${endpoint.origin}${canonicalUri}${query ? `?${query}` : ''}`;
  return fetch(targetUrl, {
    method,
    headers: {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
  });
}

async function pruneOldObjects({ endpointUrl, bucket, prefix, keepKeys, accessKeyId, secretAccessKey }) {
  const prefixParam = prefix ? `${prefix}/` : '';
  const query = `list-type=2&prefix=${encodeURIComponent(prefixParam)}`;
  const listRes = await signedS3Request({
    method: 'GET',
    endpointUrl,
    bucket,
    query,
    accessKeyId,
    secretAccessKey,
  });
  if (!listRes.ok) {
    console.warn(`  [prune] ListObjects failed: HTTP ${listRes.status}`);
    return;
  }
  const xml = await listRes.text();
  const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
  const toDelete = keys.filter((k) => {
    if (keepKeys.has(k)) return false;
    const baseName = k.slice(prefixParam.length);
    if (!baseName || baseName.includes('/')) return false;
    return isDistributableFile(baseName) && !MUTABLE_MANIFESTS.has(baseName);
  });
  if (toDelete.length === 0) {
    console.log('  [prune] No superseded versioned objects to remove.');
    return;
  }
  for (const key of toDelete) {
    process.stdout.write(`  [prune] DELETE ${key}... `);
    const delRes = await signedS3Request({
      method: 'DELETE',
      endpointUrl,
      bucket,
      objectKey: key,
      accessKeyId,
      secretAccessKey,
    });
    console.log(delRes.ok || delRes.status === 204 ? 'OK' : `HTTP ${delRes.status}`);
  }
}

async function main() {
  loadSecretsEnvIfPresent();

  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Release artifact directory does not exist: ${sourceDir}`);
  }

  const prefix = (prefixFlag ? prefixFlag.slice('--prefix='.length) : process.env.R2_PREFIX || 'studio').replace(
    /^\/+|\/+$/g,
    '',
  );
  const publicBaseUrl = (
    process.env.R2_PUBLIC_BASE_URL || 'https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev'
  ).replace(/\/+$/, '');

  const allFiles = fs
    .readdirSync(sourceDir, { withFileTypes: true })
    .filter((d) => d.isFile() && isDistributableFile(d.name))
    .map((d) => d.name)
    .sort();

  if (allFiles.length === 0) {
    throw new Error(`No distributable release files found in ${sourceDir}`);
  }

  // Immutable binaries FIRST, mutable manifests LAST
  const ordered = [
    ...allFiles.filter((f) => !MUTABLE_MANIFESTS.has(f)),
    ...allFiles.filter((f) => MUTABLE_MANIFESTS.has(f)),
  ];

  const bucket = process.env.R2_BUCKET?.trim() || '';
  const accountId = process.env.R2_ACCOUNT_ID?.trim() || '';
  const endpointUrl =
    process.env.R2_ENDPOINT?.trim() || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';

  console.log(`\n=== OrbisLoom Studio Cloudflare R2 Uploader${dryRun ? ' (DRY RUN)' : ''} ===`);
  console.log(`  Source dir : ${sourceDir}`);
  console.log(`  Key prefix : ${prefix}/`);
  console.log(`  Public URL : ${publicBaseUrl}/${prefix}/`);
  console.log(`  File count : ${ordered.length}`);

  if (!dryRun && (!bucket || !endpointUrl || !accessKeyId || !secretAccessKey)) {
    throw new Error(
      'Missing R2 credentials. Set R2_BUCKET, R2_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.',
    );
  }

  for (const name of ordered) {
    const fullPath = path.join(sourceDir, name);
    const body = fs.readFileSync(fullPath);
    const sizeMb = (body.byteLength / (1024 * 1024)).toFixed(2);
    const isManifest = MUTABLE_MANIFESTS.has(name);
    const cacheControl = isManifest
      ? 'public, max-age=60, must-revalidate'
      : 'public, max-age=31536000, immutable';
    const contentType = guessContentType(name);
    const objectKey = prefix ? `${prefix}/${name}` : name;

    if (dryRun) {
      console.log(`  [dry-run] PUT ${objectKey} (${sizeMb} MB, ${cacheControl})`);
      continue;
    }

    const t0 = Date.now();
    process.stdout.write(`  Uploading ${objectKey} (${sizeMb} MB)... `);
    await putObjectSigV4({
      endpointUrl,
      bucket,
      objectKey,
      body,
      contentType,
      cacheControl,
      accessKeyId,
      secretAccessKey,
    });
    console.log(`OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }

  if (!dryRun && pruneOld) {
    const keepKeys = new Set(ordered.map((name) => (prefix ? `${prefix}/${name}` : name)));
    await pruneOldObjects({
      endpointUrl,
      bucket,
      prefix,
      keepKeys,
      accessKeyId,
      secretAccessKey,
    });
  }

  if (!dryRun && ordered.includes('studio-payload-latest.json')) {
    const probeUrl = `${publicBaseUrl}/${prefix}/studio-payload-latest.json`;
    try {
      const res = await fetch(probeUrl, { method: 'HEAD' });
      console.log(`\n  Public CDN probe ${probeUrl} -> HTTP ${res.status}`);
    } catch (err) {
      console.warn(`\n  [warn] Public CDN probe skipped/failed (${err?.message || err})`);
    }
  }

  console.log('\n✅ Cloudflare R2 upload complete.\n');
}

main().catch((err) => {
  console.error('\n[upload-r2] Failed:', err?.message || err);
  process.exit(1);
});
