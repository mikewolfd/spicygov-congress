/** Minimal, zero-dependency Cloudflare R2 S3-compatible client signed with AWS Signature V4. */
import { createHash, createHmac } from 'node:crypto';

export interface StoredObject {
  body: Uint8Array;
  etag?: string;
}

export interface PutObjectOptions {
  contentType?: string;
  cacheControl?: string;
  /** Pass `"*"` or a strong ETag (quotes optional). Sends `If-Match` atomically. */
  ifMatch?: string;
  /** Pass `"*"` or a strong ETag (quotes optional). Sends `If-None-Match` atomically. */
  ifNoneMatch?: string;
  /** Precomputed lowercase hex SHA-256 of body to skip re-hashing large uploads. */
  sha256?: string;
}

export interface ListedObject {
  key: string;
  lastModified?: string;
}

export interface ObjectStore {
  get(key: string): Promise<StoredObject | null>;
  put(key: string, body: Uint8Array, options?: PutObjectOptions): Promise<{ etag?: string }>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<ListedObject[]>;
}

export class PreconditionError extends Error {
  constructor(key: string, cause?: unknown) {
    super(`Precondition failed writing ${key}`, cause === undefined ? undefined : { cause });
    this.name = 'PreconditionError';
  }
}

export interface S3StoreConfig {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Override base endpoint for tests or regional endpoints. Defaults to Cloudflare R2. */
  endpoint?: string;
  region?: string;
  retries?: number;
  fetchImpl?: typeof fetch;
}

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const sha256Hex = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');
const hmac = (key: Uint8Array | string, data: string): Uint8Array => createHmac('sha256', key).update(data).digest();

/** RFC 3986 encoding required by AWS Signature V4 (also escapes `! ' ( ) *`). */
export function s3Encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function s3EncodePath(path: string): string {
  return path.split('/').map(s3Encode).join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function formatEtagHeader(value: string): string {
  if (value === '*') return '*';
  const bare = value.replace(/^W\//, '').replace(/^"|"$/g, '');
  return `"${bare}"`;
}

export function stripEtag(etag: string | null): string | undefined {
  if (!etag) return undefined;
  return etag.replace(/^W\//, '').replace(/^"|"$/g, '') || undefined;
}

export interface SignedRequest {
  url: string;
  headers: Record<string, string>;
  canonicalRequest: string;
}

export function signS3Request(input: {
  method: 'GET' | 'PUT' | 'DELETE';
  url: URL;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  service?: string;
  date?: Date;
  payloadHash?: string;
  extraHeaders?: Record<string, string>;
}): SignedRequest {
  const region = input.region ?? 'auto';
  const service = input.service ?? 's3';
  const { amzDate, dateStamp } = formatAmzDate(input.date ?? new Date());
  const payloadHash = input.payloadHash ?? EMPTY_SHA256;

  const headerMap = new Map<string, string>();
  headerMap.set('host', input.url.host);
  headerMap.set('x-amz-content-sha256', payloadHash);
  headerMap.set('x-amz-date', amzDate);
  for (const [k, v] of Object.entries(input.extraHeaders ?? {})) {
    headerMap.set(k.toLowerCase(), v.trim().replace(/\s+/g, ' '));
  }

  const sortedHeaderNames = [...headerMap.keys()].sort();
  const canonicalHeaders = sortedHeaderNames.map((k) => `${k}:${headerMap.get(k)!}\n`).join('');
  const signedHeaders = sortedHeaderNames.join(';');

  const params = [...input.url.searchParams.entries()]
    .map(([k, v]): [string, string] => [s3Encode(k), s3Encode(v)])
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const canonicalQuery = params.map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalUri = s3EncodePath(decodeURIComponent(input.url.pathname));
  const canonicalRequest = [input.method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmac(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const outHeaders: Record<string, string> = {};
  for (const [k, v] of headerMap) {
    if (k !== 'host') outHeaders[k] = v;
  }
  outHeaders.authorization = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const wireUrl = `${input.url.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return { url: wireUrl, headers: outHeaders, canonicalRequest };
}

function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    return String.fromCodePoint(parseInt(entity.slice(1), 10));
  });
}

export function parseListXml(xml: string): { objects: ListedObject[]; nextToken?: string } {
  const objects: ListedObject[] = [];
  for (const blockMatch of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const block = blockMatch[1]!;
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block);
    if (!keyMatch) continue;
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block);
    const key = unescapeXml(keyMatch[1]!);
    const lastModified = modMatch ? unescapeXml(modMatch[1]!).trim() : undefined;
    objects.push(lastModified ? { key, lastModified } : { key });
  }
  const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml);
  const tokenMatch = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml);
  const nextToken = tokenMatch ? unescapeXml(tokenMatch[1]!).trim() : undefined;
  if (truncated && !nextToken) {
    throw new Error('R2 LIST response was truncated without a NextContinuationToken');
  }
  return { objects, ...(truncated && nextToken ? { nextToken } : {}) };
}

export function createS3Store(config: S3StoreConfig): ObjectStore {
  const baseEndpoint = (config.endpoint ?? `https://${config.accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '');
  const region = config.region ?? 'auto';
  const retries = config.retries ?? 4;
  const fetchImpl = config.fetchImpl ?? fetch;

  function objectUrl(key: string): URL {
    return new URL(`${baseEndpoint}/${s3Encode(config.bucket)}/${s3EncodePath(key)}`);
  }

  function listUrl(prefix: string, token?: string): URL {
    const url = new URL(`${baseEndpoint}/${s3Encode(config.bucket)}`);
    url.searchParams.set('list-type', '2');
    if (prefix) url.searchParams.set('prefix', prefix);
    if (token) url.searchParams.set('continuation-token', token);
    return url;
  }

  async function send(method: 'GET' | 'PUT' | 'DELETE', url: URL, body?: Uint8Array, extraHeaders?: Record<string, string>, payloadHash?: string): Promise<Response> {
    const hash = body ? (payloadHash ?? sha256Hex(body)) : EMPTY_SHA256;
    for (let attempt = 1; ; attempt += 1) {
      const signed = signS3Request({
        method,
        url,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        region,
        payloadHash: hash,
        ...(extraHeaders ? { extraHeaders } : {}),
      });
      try {
        const response = await fetchImpl(signed.url, {
          method,
          headers: signed.headers,
          ...(body ? { body } : {}),
          signal: AbortSignal.timeout(60_000),
        });
        if (response.status === 429 || response.status >= 500) {
          if (attempt < retries) {
            await response.body?.cancel();
            await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** (attempt - 1)));
            continue;
          }
        }
        return response;
      } catch (error) {
        if (attempt >= retries) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** (attempt - 1)));
      }
    }
  }

  return {
    async get(key) {
      const response = await send('GET', objectUrl(key));
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`R2 GET ${key} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
      }
      const etag = stripEtag(response.headers.get('etag'));
      return {
        body: new Uint8Array(await response.arrayBuffer()),
        ...(etag ? { etag } : {}),
      };
    },

    async put(key, body, options = {}) {
      const extraHeaders: Record<string, string> = {
        'content-length': String(body.byteLength),
      };
      if (options.contentType) extraHeaders['content-type'] = options.contentType;
      if (options.cacheControl) extraHeaders['cache-control'] = options.cacheControl;
      if (options.ifMatch) extraHeaders['if-match'] = formatEtagHeader(options.ifMatch);
      if (options.ifNoneMatch) extraHeaders['if-none-match'] = formatEtagHeader(options.ifNoneMatch);
      const response = await send('PUT', objectUrl(key), body, extraHeaders, options.sha256);
      if (response.status === 412) {
        await response.body?.cancel();
        throw new PreconditionError(key);
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`R2 PUT ${key} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
      }
      const etag = stripEtag(response.headers.get('etag'));
      await response.body?.cancel();
      return etag ? { etag } : {};
    },

    async delete(key) {
      const response = await send('DELETE', objectUrl(key));
      if (response.status === 404) {
        await response.body?.cancel();
        return;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`R2 DELETE ${key} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
      }
      await response.body?.cancel();
    },

    async list(prefix) {
      const all: ListedObject[] = [];
      let token: string | undefined;
      for (;;) {
        const response = await send('GET', listUrl(prefix, token));
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          throw new Error(`R2 LIST ${prefix} failed with HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
        }
        const parsed = parseListXml(await response.text());
        for (const obj of parsed.objects) all.push(obj);
        if (!parsed.nextToken) return all;
        token = parsed.nextToken;
      }
    },
  };
}
