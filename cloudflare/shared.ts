/** Shared path rules, content-addressed R2 key layout, and manifest types used by the Worker and publisher. */

export const SHARD_COUNT = 256;
export const SCHEMA_VERSION = 1;
export const SHA256_HEX = /^[0-9a-f]{64}$/;
export const RELEASE_ID = /^[A-Za-z0-9._-]{1,128}$/;

export interface ReleasePointer {
  v: 1;
  releaseId: string;
  manifestKey: string;
  publishedAt: string;
  files: number;
  bytes: number;
  uniqueBlobs: number;
  previousReleaseId?: string;
}

export interface ReleaseManifest {
  v: 1;
  releaseId: string;
  publishedAt: string;
  files: number;
  bytes: number;
  uniqueBlobs: number;
  previousReleaseId?: string;
  /** Exactly 256 slots indexed by shardOf(sitePath); null means that shard has no files. */
  shards: (string | null)[];
}

/** Compact tuple stored per canonical site path in a shard: [blobSha256, byteSize]. */
export type ShardEntry = [sha256: string, size: number];
export type ShardMap = Record<string, ShardEntry>;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const HASHED_ASSET = /^assets\/(?:fonts\/.+\.woff2|.+-([0-9a-f]{10})\.(?:css|js))$/;

export function normalizePrefix(prefix = ''): string {
  const trimmed = prefix.replace(/^\/+|\/+$/g, '');
  return trimmed ? `${trimmed}/` : '';
}

export const pointerKey = (prefix = ''): string => `${normalizePrefix(prefix)}current.json`;
export const manifestKey = (releaseId: string, prefix = ''): string => `${normalizePrefix(prefix)}manifests/${releaseId}.json`;
export const shardKey = (sha256: string, prefix = ''): string => `${normalizePrefix(prefix)}shards/${sha256}.json`;
export const blobKey = (sha256: string, prefix = ''): string => `${normalizePrefix(prefix)}blobs/${sha256}`;

/** Deterministic 32-bit FNV-1a hash mapped to a two-hex shard id (`00`..`ff`). */
export function shardIndex(sitePath: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < sitePath.length; i += 1) {
    hash ^= sitePath.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) & 0xff;
}

export const shardId = (sitePath: string): string => shardIndex(sitePath).toString(16).padStart(2, '0');

export function contentTypeFor(sitePath: string): string {
  const dot = sitePath.lastIndexOf('.');
  if (dot < 0 || dot < sitePath.lastIndexOf('/')) return 'application/octet-stream';
  return CONTENT_TYPES[sitePath.slice(dot).toLowerCase()] ?? 'application/octet-stream';
}

export function cacheControlFor(sitePath: string): string {
  if (HASHED_ASSET.test(sitePath)) return 'public, max-age=31536000, immutable';
  if (sitePath === '404.html') return 'public, max-age=60';
  return 'public, max-age=300, stale-while-revalidate=3600';
}

export const formatEtag = (sha256: string): string => `"${sha256}"`;

/** RFC 9110 weak comparison for `If-None-Match` against a strong entity tag. */
export function etagMatches(header: string | null, strongEtag: string): boolean {
  if (!header) return false;
  const target = strongEtag.replace(/^W\//, '');
  for (const part of header.split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    if (candidate === '*') return true;
    if (candidate.replace(/^W\//, '') === target) return true;
  }
  return false;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validates and normalizes an incoming HTTP pathname to a relative site path.
 * Returns `null` for malformed percent-encoding, control chars, backslashes, double slashes, or `.` / `..` segments.
 * Preserves whether the request had a trailing slash so directory redirects remain exact.
 */
export function normalizeRequestPath(rawPathname: string): { path: string; trailingSlash: boolean } | null {
  if (!rawPathname.startsWith('/') || rawPathname.startsWith('//')) return null;
  if (rawPathname.includes('\\') || hasControlChar(rawPathname)) return null;
  if (/%(?:2f|5c)/i.test(rawPathname)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (decoded.includes('\\') || hasControlChar(decoded) || decoded.includes('//')) return null;
  if (decoded === '/') return { path: '', trailingSlash: true };
  const trailingSlash = decoded.endsWith('/');
  const trimmed = decoded.slice(1, trailingSlash ? -1 : undefined);
  if (!trimmed) return null;
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return null;
  }
  return { path: trimmed, trailingSlash };
}

/** Validates a filesystem-derived relative site path before writing it into a shard. */
export function isValidSitePath(sitePath: string): boolean {
  if (!sitePath || sitePath.startsWith('/') || sitePath.endsWith('/')) return false;
  if (sitePath.includes('\\') || sitePath.includes('//') || hasControlChar(sitePath)) return false;
  const segments = sitePath.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function parsePointer(value: unknown): ReleasePointer {
  if (!isObject(value)) throw new Error('Release pointer must be an object');
  if (value.v !== SCHEMA_VERSION) throw new Error(`Unsupported release pointer version: ${String(value.v)}`);
  if (typeof value.releaseId !== 'string' || !RELEASE_ID.test(value.releaseId)) throw new Error('Invalid pointer releaseId');
  if (typeof value.manifestKey !== 'string' || !value.manifestKey || !isValidSitePath(value.manifestKey)) throw new Error('Invalid pointer manifestKey');
  if (typeof value.publishedAt !== 'string' || !value.publishedAt) throw new Error('Invalid pointer publishedAt');
  if (!isNonNegativeInt(value.files) || !isNonNegativeInt(value.bytes) || !isNonNegativeInt(value.uniqueBlobs)) {
    throw new Error('Invalid pointer counts');
  }
  if (value.previousReleaseId !== undefined && (typeof value.previousReleaseId !== 'string' || !RELEASE_ID.test(value.previousReleaseId))) {
    throw new Error('Invalid pointer previousReleaseId');
  }
  return {
    v: SCHEMA_VERSION,
    releaseId: value.releaseId,
    manifestKey: value.manifestKey,
    publishedAt: value.publishedAt,
    files: value.files,
    bytes: value.bytes,
    uniqueBlobs: value.uniqueBlobs,
    ...(value.previousReleaseId !== undefined ? { previousReleaseId: value.previousReleaseId } : {}),
  };
}

export function parseManifest(value: unknown): ReleaseManifest {
  if (!isObject(value)) throw new Error('Release manifest must be an object');
  if (value.v !== SCHEMA_VERSION) throw new Error(`Unsupported release manifest version: ${String(value.v)}`);
  if (typeof value.releaseId !== 'string' || !RELEASE_ID.test(value.releaseId)) throw new Error('Invalid manifest releaseId');
  if (typeof value.publishedAt !== 'string' || !value.publishedAt) throw new Error('Invalid manifest publishedAt');
  if (!isNonNegativeInt(value.files) || !isNonNegativeInt(value.bytes) || !isNonNegativeInt(value.uniqueBlobs)) {
    throw new Error('Invalid manifest counts');
  }
  if (value.previousReleaseId !== undefined && (typeof value.previousReleaseId !== 'string' || !RELEASE_ID.test(value.previousReleaseId))) {
    throw new Error('Invalid manifest previousReleaseId');
  }
  if (!Array.isArray(value.shards) || value.shards.length !== SHARD_COUNT) {
    throw new Error(`Release manifest must contain exactly ${SHARD_COUNT} shard slots`);
  }
  const shards = value.shards.map((slot, index) => {
    if (slot === null) return null;
    if (typeof slot !== 'string' || !SHA256_HEX.test(slot)) {
      throw new Error(`Invalid shard hash at index ${index}`);
    }
    return slot;
  });
  return {
    v: SCHEMA_VERSION,
    releaseId: value.releaseId,
    publishedAt: value.publishedAt,
    files: value.files,
    bytes: value.bytes,
    uniqueBlobs: value.uniqueBlobs,
    ...(value.previousReleaseId !== undefined ? { previousReleaseId: value.previousReleaseId } : {}),
    shards,
  };
}

export function parseShard(value: unknown): ShardMap {
  if (!isObject(value)) throw new Error('Shard must be an object');
  const out = Object.create(null) as ShardMap;
  for (const [sitePath, entry] of Object.entries(value)) {
    if (!isValidSitePath(sitePath)) throw new Error(`Invalid site path in shard: ${sitePath}`);
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || !SHA256_HEX.test(entry[0]) || !isNonNegativeInt(entry[1])) {
      throw new Error(`Invalid shard entry for ${sitePath}`);
    }
    out[sitePath] = [entry[0], entry[1]];
  }
  return out;
}
