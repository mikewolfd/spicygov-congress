/**
 * Cloudflare Worker serving SpicyGov Congress from content-addressed R2 storage.
 *
 * Layout (atomic pointer swap, unlimited files, zero egress):
 *   current.json                -> active release pointer (cached briefly, default 60s)
 *   manifests/<releaseId>.json  -> 256 immutable shard hashes (~18 KB)
 *   shards/<sha256>.json        -> path -> [blobSha256, bytes] (~35 KB avg at 90k files)
 *   blobs/<sha256>              -> immutable raw file bytes
 */
import {
  SECURITY_HEADERS,
  blobKey,
  cacheControlFor,
  contentTypeFor,
  etagMatches,
  formatEtag,
  normalizePrefix,
  normalizeRequestPath,
  parseManifest,
  parsePointer,
  parseShard,
  pointerKey,
  shardIndex,
  shardKey,
  type ReleaseManifest,
  type ReleasePointer,
  type ShardEntry,
  type ShardMap,
} from './shared.ts';

export interface R2ObjectBodyLike {
  readonly body: ReadableStream<Uint8Array>;
  readonly size: number;
  json<T = unknown>(): Promise<T>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

/** Generated with `wrangler types` when deploying; kept structural here so root typecheck needs no Workers SDK install. */
export interface Env {
  SITE_BUCKET: R2BucketLike;
  R2_PREFIX?: string;
  POINTER_TTL_MS?: string;
}

export interface ReleaseMetadataCache {
  activeRelease: ActiveRelease | null;
  manifests: Map<string, ReleaseManifest>;
}

export function createMetadataCache(): ReleaseMetadataCache {
  return { activeRelease: null, manifests: new Map<string, ReleaseManifest>() };
}

export interface SiteHandlerOptions {
  prefix?: string;
  pointerTtlMs?: number;
  now?: () => number;
  cache?: CacheLike | null;
  metadataCache?: ReleaseMetadataCache;
  logError?: (entry: Record<string, unknown>) => void;
}

const MAX_CACHED_MANIFESTS = 4;
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const INTERNAL_CACHE_ORIGIN = 'https://r2-internal.spicygov.invalid/';

function withSecurityHeaders(init: Record<string, string> = {}): Headers {
  const headers = new Headers(SECURITY_HEADERS);
  for (const [key, value] of Object.entries(init)) headers.set(key, value);
  return headers;
}

function defaultCache(): CacheLike | null {
  const storage = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return storage?.default ?? null;
}

function jsonError(method: string, status: number, message: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(method === 'HEAD' ? null : `${message}\n`, {
    status,
    headers: withSecurityHeaders({
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    }),
  });
}

function parsePositiveMs(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function lookupShardEntry(shard: ShardMap | null, key: string): ShardEntry | undefined {
  return shard && Object.hasOwn(shard, key) ? shard[key] : undefined;
}

function cacheRequest(key: string): Request {
  return new Request(`${INTERNAL_CACHE_ORIGIN}${encodeURIComponent(key)}`, { method: 'GET' });
}

interface ActiveRelease {
  pointer: ReleasePointer;
  manifest: ReleaseManifest;
  expiresAt: number;
}

export function createSiteHandler(bucket: R2BucketLike, options: SiteHandlerOptions = {}) {
  const prefix = normalizePrefix(options.prefix);
  const pointerTtlMs = options.pointerTtlMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  const logError = options.logError ?? ((entry) => console.error(JSON.stringify(entry)));
  // Only public, non-user-specific release metadata is cached across requests.
  const metadata = options.metadataCache ?? createMetadataCache();

  function getEdgeCache(): CacheLike | null {
    return options.cache === undefined ? defaultCache() : options.cache;
  }

  async function loadRelease(): Promise<ActiveRelease | null> {
    const t = now();
    if (metadata.activeRelease && t < metadata.activeRelease.expiresAt) return metadata.activeRelease;
    const pointerObj = await bucket.get(pointerKey(prefix));
    if (!pointerObj) return null;
    const pointer = parsePointer(await pointerObj.json());
    let manifest = metadata.manifests.get(pointer.releaseId);
    if (!manifest) {
      const manifestObj = await bucket.get(pointer.manifestKey);
      if (!manifestObj) throw new Error(`Active manifest missing from R2: ${pointer.manifestKey}`);
      manifest = parseManifest(await manifestObj.json());
      if (manifest.releaseId !== pointer.releaseId) {
        throw new Error(`Manifest releaseId mismatch: expected ${pointer.releaseId}, got ${manifest.releaseId}`);
      }
      if (metadata.manifests.size >= MAX_CACHED_MANIFESTS) {
        const oldest = metadata.manifests.keys().next().value;
        if (oldest !== undefined) metadata.manifests.delete(oldest);
      }
      metadata.manifests.set(pointer.releaseId, manifest);
    }
    metadata.activeRelease = { pointer, manifest, expiresAt: t + pointerTtlMs };
    return metadata.activeRelease;
  }

  async function loadShard(manifest: ReleaseManifest, index: number, ctx: ExecutionContextLike | undefined): Promise<ShardMap | null> {
    const hash = manifest.shards[index];
    if (!hash) return null;
    const key = shardKey(hash, prefix);
    const cache = getEdgeCache();
    const req = cacheRequest(key);
    if (cache) {
      const hit = await cache.match(req);
      if (hit) return parseShard(await hit.json());
    }
    const obj = await bucket.get(key);
    if (!obj) throw new Error(`Referenced shard missing from R2: ${key}`);
    const text = new TextDecoder().decode(await obj.arrayBuffer());
    const parsed = parseShard(JSON.parse(text));
    if (cache && ctx) {
      ctx.waitUntil(
        cache.put(req, new Response(text, {
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': IMMUTABLE_CACHE_CONTROL },
        })).catch((error: unknown) => {
          logError({ message: 'edge cache put failed', key, error: error instanceof Error ? error.message : String(error) });
        }),
      );
    }
    return parsed;
  }

  async function serveEntry(
    request: Request,
    sitePath: string,
    entry: ShardEntry,
    status: number,
    ctx: ExecutionContextLike | undefined,
  ): Promise<Response> {
    const [sha256, size] = entry;
    const etag = formatEtag(sha256);
    const headers = withSecurityHeaders({
      'content-type': contentTypeFor(sitePath),
      'cache-control': cacheControlFor(sitePath),
      etag,
    });
    if (status === 200 && etagMatches(request.headers.get('if-none-match'), etag)) {
      return new Response(null, { status: 304, headers });
    }
    const key = blobKey(sha256, prefix);
    const cache = getEdgeCache();
    const req = cacheRequest(key);
    if (request.method === 'HEAD') {
      headers.set('content-length', String(size));
      return new Response(null, { status, headers });
    }
    if (cache) {
      const hit = await cache.match(req);
      if (hit && hit.body) {
        headers.set('content-length', String(size));
        return new Response(hit.body, { status, headers });
      }
    }
    const obj = await bucket.get(key);
    if (!obj) throw new Error(`Referenced blob missing from R2: ${key}`);
    headers.set('content-length', String(obj.size));
    if (cache && ctx) {
      const [clientBody, cacheBody] = obj.body.tee();
      ctx.waitUntil(
        cache.put(req, new Response(cacheBody, {
          headers: {
            'content-type': 'application/octet-stream',
            'cache-control': IMMUTABLE_CACHE_CONTROL,
            'content-length': String(obj.size),
          },
        })).catch((error: unknown) => {
          logError({ message: 'edge cache put failed', key, error: error instanceof Error ? error.message : String(error) });
        }),
      );
      return new Response(clientBody, { status, headers });
    }
    return new Response(obj.body, { status, headers });
  }

  async function serveNotFound(request: Request, manifest: ReleaseManifest, ctx: ExecutionContextLike | undefined): Promise<Response> {
    const shard = await loadShard(manifest, shardIndex('404.html'), ctx);
    const entry = lookupShardEntry(shard, '404.html');
    if (entry) return serveEntry(request, '404.html', entry, 404, ctx);
    return jsonError(request.method, 404, 'Page not found');
  }

  return async function handle(request: Request, ctx?: ExecutionContextLike): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonError(request.method, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    }
    const normalized = normalizeRequestPath(url.pathname);
    if (!normalized) return jsonError(request.method, 400, 'Bad request');

    try {
      const release = await loadRelease();
      if (!release) {
        logError({ message: 'site release pointer missing', key: pointerKey(prefix), path: url.pathname });
        return jsonError(request.method, 503, 'Site not published yet');
      }
      const { manifest } = release;
      const { path, trailingSlash } = normalized;

      if (trailingSlash) {
        const target = path ? `${path}/index.html` : 'index.html';
        const shard = await loadShard(manifest, shardIndex(target), ctx);
        const entry = lookupShardEntry(shard, target);
        if (entry) return await serveEntry(request, target, entry, 200, ctx);
        return await serveNotFound(request, manifest, ctx);
      }

      const exactShard = await loadShard(manifest, shardIndex(path), ctx);
      const exactEntry = lookupShardEntry(exactShard, path);
      if (exactEntry) return await serveEntry(request, path, exactEntry, 200, ctx);

      const indexPath = `${path}/index.html`;
      const indexShard = shardIndex(indexPath) === shardIndex(path) ? exactShard : await loadShard(manifest, shardIndex(indexPath), ctx);
      if (lookupShardEntry(indexShard, indexPath)) {
        const encodedPath = path.split('/').map(encodeURIComponent).join('/');
        const location = `/${encodedPath}/${url.search}`;
        return new Response(null, {
          status: 301,
          headers: withSecurityHeaders({
            location,
            'cache-control': 'public, max-age=300',
          }),
        });
      }

      return await serveNotFound(request, manifest, ctx);
    } catch (error) {
      logError({
        message: 'worker request failed',
        error: error instanceof Error ? error.message : String(error),
        method: request.method,
        path: url.pathname,
      });
      return jsonError(request.method, 500, 'Internal server error');
    }
  };
}

const MAX_CACHED_PREFIXES = 4;
const metadataByPrefix = new Map<string, ReleaseMetadataCache>();

function metadataForPrefix(prefix: string): ReleaseMetadataCache {
  const key = normalizePrefix(prefix);
  let cache = metadataByPrefix.get(key);
  if (!cache) {
    if (metadataByPrefix.size >= MAX_CACHED_PREFIXES) {
      const oldest = metadataByPrefix.keys().next().value;
      if (oldest !== undefined) metadataByPrefix.delete(oldest);
    }
    cache = createMetadataCache();
    metadataByPrefix.set(key, cache);
  }
  return cache;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContextLike): Promise<Response> {
    const prefix = env.R2_PREFIX ?? '';
    const pointerTtlMs = parsePositiveMs(env.POINTER_TTL_MS, 60_000);
    const response = await createSiteHandler(env.SITE_BUCKET, {
      prefix,
      pointerTtlMs,
      metadataCache: metadataForPrefix(prefix),
    })(request, ctx);
    // The workers.dev address is the test copy. Search engines should list the real address only.
    if (new URL(request.url).hostname.endsWith('.workers.dev')) response.headers.set('x-robots-tag', 'noindex');
    return response;
  },
};
