/**
 * Publishes a built static site folder (`dist/`) to Cloudflare R2 using content-addressed blobs,
 * a 256-shard path index, and an ETag-guarded atomic pointer swap on `current.json`.
 */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  RELEASE_ID,
  SCHEMA_VERSION,
  SHARD_COUNT,
  blobKey,
  isValidSitePath,
  manifestKey,
  normalizePrefix,
  parseManifest,
  parsePointer,
  parseShard,
  pointerKey,
  shardIndex,
  shardKey,
  type ReleaseManifest,
  type ReleasePointer,
  type ShardMap,
} from '../cloudflare/shared.ts';
import { createS3Store, type ObjectStore } from './r2-s3.ts';

const IMMUTABLE_CC = 'public, max-age=31536000, immutable';
const POINTER_CC = 'no-store';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface LocalFile {
  path: string;
  fullPath: string;
  size: number;
  sha256: string;
}

export interface PublishOptions {
  dir: string;
  prefix?: string;
  concurrency?: number;
  dryRun?: boolean;
  expectPrior?: string;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface PublishResult {
  releaseId: string;
  previousReleaseId?: string;
  files: number;
  bytes: number;
  uniqueBlobs: number;
  uploadedBlobs: number;
  uploadedBytes: number;
  uploadedShards: number;
  reusedBlobs: number;
  reusedShards: number;
  dryRun: boolean;
}

export interface RollbackOptions {
  releaseId: string;
  prefix?: string;
  expectPrior?: string;
  log?: (line: string) => void;
}

export interface GcOptions {
  keep: number;
  prefix?: string;
  apply?: boolean;
  concurrency?: number;
  log?: (line: string) => void;
}

export interface GcResult {
  protectedReleases: string[];
  deletedManifests: number;
  deletedShards: number;
  deletedBlobs: number;
  apply: boolean;
}

const sha256Hex = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

async function mapLimit<T>(items: readonly T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  const concurrency = Math.max(1, Math.min(128, Math.trunc(limit)));
  let next = 0;
  let failed: unknown;
  let hasError = false;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      if (hasError) return;
      const index = next;
      next += 1;
      if (index >= items.length) return;
      try {
        await worker(items[index]!);
      } catch (error) {
        if (!hasError) {
          hasError = true;
          failed = error;
        }
        return;
      }
    }
  });
  await Promise.all(runners);
  if (hasError) throw failed;
}

function walkSite(root: string): LocalFile[] {
  const files: LocalFile[] = [];
  const visit = (dir: string, relBase: string): void => {
    const entries = readdirSync(dir).sort();
    for (const name of entries) {
      const fullPath = join(dir, name);
      const rel = relBase ? `${relBase}/${name}` : name;
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) throw new Error(`Refusing symlink in site output: ${rel}`);
      if (stat.isDirectory()) {
        visit(fullPath, rel);
      } else if (stat.isFile()) {
        if (!isValidSitePath(rel)) throw new Error(`Invalid relative path in site output: ${rel}`);
        const bytes = readFileSync(fullPath);
        files.push({ path: rel, fullPath, size: bytes.byteLength, sha256: sha256Hex(bytes) });
      }
    }
  };
  visit(root, '');
  if (!files.length) throw new Error(`Site output directory is empty: ${root}`);
  const paths = new Set(files.map((f) => f.path));
  for (const required of ['index.html', '404.html']) {
    if (!paths.has(required)) throw new Error(`Site output is missing required file: ${required}`);
  }
  return files;
}

function buildShards(files: readonly LocalFile[]): { slots: (string | null)[]; shards: Map<string, string> } {
  const buckets: ShardMap[] = Array.from({ length: SHARD_COUNT }, () => ({}));
  for (const file of files) buckets[shardIndex(file.path)]![file.path] = [file.sha256, file.size];

  const slots: (string | null)[] = [];
  const shards = new Map<string, string>();
  for (let i = 0; i < SHARD_COUNT; i += 1) {
    const keys = Object.keys(buckets[i]!).sort();
    if (!keys.length) {
      slots.push(null);
      continue;
    }
    const ordered: ShardMap = {};
    for (const k of keys) ordered[k] = buckets[i]![k]!;
    const json = JSON.stringify(ordered);
    const hash = sha256Hex(json);
    slots.push(hash);
    shards.set(hash, json);
  }
  return { slots, shards };
}

function makeReleaseId(date: Date, slots: readonly (string | null)[]): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const digest = sha256Hex(slots.map((s) => s ?? '-').join(',')).slice(0, 10);
  return `${stamp}-${digest}`;
}

async function readJson(store: ObjectStore, key: string): Promise<{ value: unknown; etag?: string } | null> {
  const obj = await store.get(key);
  if (!obj) return null;
  return { value: JSON.parse(decoder.decode(obj.body)) as unknown, ...(obj.etag ? { etag: obj.etag } : {}) };
}

async function collectReferencedFromManifest(
  store: ObjectStore,
  manifest: ReleaseManifest,
  prefix: string,
  concurrency: number,
): Promise<{ shards: Set<string>; blobs: Set<string> }> {
  const shards = new Set<string>();
  const blobs = new Set<string>();
  const shardHashes = [...new Set(manifest.shards.filter((s): s is string => s !== null))];
  await mapLimit(shardHashes, concurrency, async (hash) => {
    shards.add(hash);
    const raw = await readJson(store, shardKey(hash, prefix));
    if (!raw) throw new Error(`Prior shard missing from R2: ${shardKey(hash, prefix)}`);
    const parsed = parseShard(raw.value);
    for (const [blobHash] of Object.values(parsed)) blobs.add(blobHash);
  });
  return { shards, blobs };
}

/** Publishes `options.dir` incrementally and swaps `current.json` atomically. */
export async function publishR2(options: PublishOptions, store: ObjectStore): Promise<PublishResult> {
  const prefix = normalizePrefix(options.prefix);
  const concurrency = options.concurrency ?? 32;
  const dryRun = options.dryRun ?? false;
  const now = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => console.log(line));

  const files = walkSite(options.dir);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const uniqueBlobMap = new Map<string, LocalFile>();
  for (const file of files) {
    if (!uniqueBlobMap.has(file.sha256)) uniqueBlobMap.set(file.sha256, file);
  }
  const { slots, shards } = buildShards(files);

  const pKey = pointerKey(prefix);
  const priorRaw = await readJson(store, pKey);
  let priorPointer: ReleasePointer | undefined;
  let priorEtag: string | undefined;
  let knownBlobs = new Set<string>();
  let knownShards = new Set<string>();

  if (priorRaw) {
    priorPointer = parsePointer(priorRaw.value);
    priorEtag = priorRaw.etag;
    if (!priorEtag) throw new Error(`Live ${pKey} returned no ETag; refusing unguarded overwrite`);
    if (options.expectPrior && priorPointer.releaseId !== options.expectPrior) {
      throw new Error(`Expected live release ${options.expectPrior}, but found ${priorPointer.releaseId}`);
    }
    const priorManifestRaw = await readJson(store, priorPointer.manifestKey);
    if (!priorManifestRaw) throw new Error(`Prior manifest missing from R2: ${priorPointer.manifestKey}`);
    const priorManifest = parseManifest(priorManifestRaw.value);
    const known = await collectReferencedFromManifest(store, priorManifest, prefix, concurrency);
    knownBlobs = known.blobs;
    knownShards = known.shards;
  } else if (options.expectPrior) {
    throw new Error(`Expected live release ${options.expectPrior}, but ${pKey} does not exist yet`);
  }

  const blobsToUpload = [...uniqueBlobMap.values()].filter((f) => !knownBlobs.has(f.sha256));
  const shardsToUpload = [...shards.entries()].filter(([hash]) => !knownShards.has(hash));
  const uploadedBytes = blobsToUpload.reduce((sum, f) => sum + f.size, 0);

  const publishedAt = now().toISOString();
  const releaseId = makeReleaseId(new Date(publishedAt), slots);
  const result: PublishResult = {
    releaseId,
    ...(priorPointer ? { previousReleaseId: priorPointer.releaseId } : {}),
    files: files.length,
    bytes: totalBytes,
    uniqueBlobs: uniqueBlobMap.size,
    uploadedBlobs: blobsToUpload.length,
    uploadedBytes,
    uploadedShards: shardsToUpload.length,
    reusedBlobs: uniqueBlobMap.size - blobsToUpload.length,
    reusedShards: shards.size - shardsToUpload.length,
    dryRun,
  };

  log(
    `[r2] ${dryRun ? 'dry-run ' : ''}${releaseId}: ${result.files} files (${(result.bytes / 1e6).toFixed(1)} MB), ` +
      `${result.uniqueBlobs} unique blobs (${result.uploadedBlobs} upload, ${result.reusedBlobs} reused), ` +
      `${shards.size} shards (${result.uploadedShards} upload, ${result.reusedShards} reused)`,
  );

  if (dryRun) return result;

  await mapLimit(blobsToUpload, concurrency, async (file) => {
    const bytes = readFileSync(file.fullPath);
    await store.put(blobKey(file.sha256, prefix), bytes, {
      contentType: 'application/octet-stream',
      cacheControl: IMMUTABLE_CC,
      sha256: file.sha256,
    });
  });

  await mapLimit(shardsToUpload, concurrency, async ([hash, json]) => {
    await store.put(shardKey(hash, prefix), encoder.encode(json), {
      contentType: 'application/json; charset=utf-8',
      cacheControl: IMMUTABLE_CC,
    });
  });

  const mKey = manifestKey(releaseId, prefix);
  const manifest: ReleaseManifest = {
    v: SCHEMA_VERSION,
    releaseId,
    publishedAt,
    files: files.length,
    bytes: totalBytes,
    uniqueBlobs: uniqueBlobMap.size,
    ...(priorPointer ? { previousReleaseId: priorPointer.releaseId } : {}),
    shards: slots,
  };
  await store.put(mKey, encoder.encode(JSON.stringify(manifest)), {
    contentType: 'application/json; charset=utf-8',
    cacheControl: IMMUTABLE_CC,
    ifNoneMatch: '*',
  });

  const pointer: ReleasePointer = {
    v: SCHEMA_VERSION,
    releaseId,
    manifestKey: mKey,
    publishedAt,
    files: files.length,
    bytes: totalBytes,
    uniqueBlobs: uniqueBlobMap.size,
    ...(priorPointer ? { previousReleaseId: priorPointer.releaseId } : {}),
  };
  await store.put(pKey, encoder.encode(JSON.stringify(pointer, null, 2) + '\n'), {
    contentType: 'application/json; charset=utf-8',
    cacheControl: POINTER_CC,
    ...(priorEtag ? { ifMatch: priorEtag } : { ifNoneMatch: '*' }),
  });

  const verifyRaw = await readJson(store, pKey);
  if (!verifyRaw) throw new Error(`Readback failed: ${pKey} missing after swap`);
  const verified = parsePointer(verifyRaw.value);
  if (verified.releaseId !== releaseId) {
    throw new Error(`Readback mismatch: expected ${releaseId}, got ${verified.releaseId}`);
  }
  log(`[r2] switched ${pKey} -> ${releaseId}`);
  return result;
}

/** Switches `current.json` atomically to an existing retained manifest without re-uploading blobs. */
export async function rollbackR2(options: RollbackOptions, store: ObjectStore): Promise<ReleasePointer> {
  if (!RELEASE_ID.test(options.releaseId)) throw new Error(`Invalid releaseId: ${options.releaseId}`);
  const prefix = normalizePrefix(options.prefix);
  const log = options.log ?? ((line: string) => console.log(line));
  const pKey = pointerKey(prefix);

  const liveRaw = await readJson(store, pKey);
  if (!liveRaw) throw new Error(`Cannot roll back: ${pKey} does not exist`);
  const live = parsePointer(liveRaw.value);
  if (!liveRaw.etag) throw new Error(`Live ${pKey} returned no ETag; refusing unguarded rollback`);
  if (options.expectPrior && live.releaseId !== options.expectPrior) {
    throw new Error(`Expected live release ${options.expectPrior}, but found ${live.releaseId}`);
  }

  const targetKey = manifestKey(options.releaseId, prefix);
  const targetRaw = await readJson(store, targetKey);
  if (!targetRaw) throw new Error(`Rollback target manifest not found: ${targetKey}`);
  const target = parseManifest(targetRaw.value);

  const pointer: ReleasePointer = {
    v: SCHEMA_VERSION,
    releaseId: target.releaseId,
    manifestKey: targetKey,
    publishedAt: target.publishedAt,
    files: target.files,
    bytes: target.bytes,
    uniqueBlobs: target.uniqueBlobs,
    previousReleaseId: live.releaseId,
  };
  await store.put(pKey, encoder.encode(JSON.stringify(pointer, null, 2) + '\n'), {
    contentType: 'application/json; charset=utf-8',
    cacheControl: POINTER_CC,
    ifMatch: liveRaw.etag,
  });

  const verifyRaw = await readJson(store, pKey);
  if (!verifyRaw) throw new Error(`Readback failed: ${pKey} missing after rollback`);
  const verified = parsePointer(verifyRaw.value);
  if (verified.releaseId !== target.releaseId) {
    throw new Error(`Rollback readback mismatch: expected ${target.releaseId}, got ${verified.releaseId}`);
  }
  log(`[r2] rolled back ${pKey}: ${live.releaseId} -> ${verified.releaseId}`);
  return verified;
}

/** Deletes manifests, shards, and blobs unreferenced by `current.json` and the newest `keep` releases. Dry-run by default. */
export async function gcR2(options: GcOptions, store: ObjectStore): Promise<GcResult> {
  if (!Number.isInteger(options.keep) || options.keep < 2) {
    throw new Error('GC requires keep >= 2 so rollback targets stay intact');
  }
  const prefix = normalizePrefix(options.prefix);
  const apply = options.apply ?? false;
  const concurrency = options.concurrency ?? 32;
  const log = options.log ?? ((line: string) => console.log(line));

  const liveRaw = await readJson(store, pointerKey(prefix));
  if (!liveRaw) throw new Error(`Cannot GC: ${pointerKey(prefix)} does not exist`);
  const live = parsePointer(liveRaw.value);

  const manifestKeys = (await store.list(`${prefix}manifests/`)).filter((k) => k.endsWith('.json'));
  const loaded: { key: string; manifest: ReleaseManifest }[] = [];
  await mapLimit(manifestKeys, concurrency, async (key) => {
    const raw = await readJson(store, key);
    if (!raw) return;
    loaded.push({ key, manifest: parseManifest(raw.value) });
  });
  loaded.sort((a, b) => b.manifest.publishedAt.localeCompare(a.manifest.publishedAt) || b.manifest.releaseId.localeCompare(a.manifest.releaseId));

  const protectedIds = new Set<string>([live.releaseId]);
  for (const item of loaded.slice(0, options.keep)) protectedIds.add(item.manifest.releaseId);

  const protectedShards = new Set<string>();
  const protectedBlobs = new Set<string>();
  const staleManifests: string[] = [];
  for (const item of loaded) {
    if (!protectedIds.has(item.manifest.releaseId)) {
      staleManifests.push(item.key);
      continue;
    }
    const refs = await collectReferencedFromManifest(store, item.manifest, prefix, concurrency);
    for (const s of refs.shards) protectedShards.add(s);
    for (const b of refs.blobs) protectedBlobs.add(b);
  }

  const allShards = await store.list(`${prefix}shards/`);
  const staleShards = allShards.filter((key) => {
    const file = key.slice(`${prefix}shards/`.length);
    return file.endsWith('.json') && !protectedShards.has(file.slice(0, -'.json'.length));
  });

  const allBlobs = await store.list(`${prefix}blobs/`);
  const staleBlobs = allBlobs.filter((key) => !protectedBlobs.has(key.slice(`${prefix}blobs/`.length)));

  log(
    `[r2] gc ${apply ? 'apply' : 'dry-run'}: protecting ${protectedIds.size} releases; ` +
      `stale: ${staleManifests.length} manifests, ${staleShards.length} shards, ${staleBlobs.length} blobs`,
  );

  if (apply) {
    await mapLimit(staleManifests, concurrency, (key) => store.delete(key));
    await mapLimit(staleShards, concurrency, (key) => store.delete(key));
    await mapLimit(staleBlobs, concurrency, (key) => store.delete(key));
  }

  return {
    protectedReleases: [...protectedIds].sort(),
    deletedManifests: staleManifests.length,
    deletedShards: staleShards.length,
    deletedBlobs: staleBlobs.length,
    apply,
  };
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function parseArgs(argv: readonly string[]): {
  dir: string;
  dryRun: boolean;
  expectPrior?: string;
  rollback?: string;
  gc: boolean;
  keep: number;
  apply: boolean;
} {
  let dir = join(import.meta.dirname, '../dist');
  let dryRun = false;
  let expectPrior: string | undefined;
  let rollback: string | undefined;
  let gc = false;
  let keep = 5;
  let apply = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dir') dir = argv[++i] ?? '';
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--expect-prior') expectPrior = argv[++i] ?? '';
    else if (arg === '--rollback') rollback = argv[++i] ?? '';
    else if (arg === '--gc') gc = true;
    else if (arg === '--keep') keep = Number(argv[++i]);
    else if (arg === '--apply') apply = true;
    else throw new Error(`Unknown flag: ${arg}`);
  }
  return { dir, dryRun, ...(expectPrior ? { expectPrior } : {}), ...(rollback ? { rollback } : {}), gc, keep, apply };
}

if (process.argv[1] === import.meta.filename) {
  const args = parseArgs(process.argv.slice(2));
  const prefix = process.env.R2_PREFIX ?? '';
  const rawConcurrency = process.env.R2_CONCURRENCY ? Number(process.env.R2_CONCURRENCY) : 32;
  if (!Number.isInteger(rawConcurrency) || rawConcurrency < 1 || rawConcurrency > 128) {
    throw new Error('R2_CONCURRENCY must be an integer between 1 and 128');
  }
  const store = createS3Store({
    accountId: requiredEnv('R2_ACCOUNT_ID'),
    bucket: requiredEnv('R2_BUCKET'),
    accessKeyId: requiredEnv('R2_ACCESS_KEY_ID'),
    secretAccessKey: requiredEnv('R2_SECRET_ACCESS_KEY'),
    ...(process.env.R2_ENDPOINT ? { endpoint: process.env.R2_ENDPOINT } : {}),
  });

  if (args.rollback) {
    await rollbackR2({ releaseId: args.rollback, prefix, ...(args.expectPrior ? { expectPrior: args.expectPrior } : {}) }, store);
  } else if (args.gc) {
    await gcR2({ keep: args.keep, prefix, apply: args.apply, concurrency: rawConcurrency }, store);
  } else {
    await publishR2({ dir: args.dir, prefix, concurrency: rawConcurrency, dryRun: args.dryRun, ...(args.expectPrior ? { expectPrior: args.expectPrior } : {}) }, store);
  }
}
