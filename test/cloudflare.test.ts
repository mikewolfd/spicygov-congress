import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  SHARD_COUNT,
  cacheControlFor,
  contentTypeFor,
  etagMatches,
  isValidSitePath,
  normalizeRequestPath,
  parseShard,
  shardId,
  shardIndex,
} from '../cloudflare/shared.ts';
import worker, {
  createSiteHandler,
  type CacheLike,
  type ExecutionContextLike,
  type R2BucketLike,
  type R2ObjectBodyLike,
} from '../cloudflare/worker.ts';
import { DEFAULT_GC_MIN_AGE_MS, gcR2, parseArgs, publishR2, rollbackR2 } from '../src/publish-r2.ts';
import {
  PreconditionError,
  createS3Store,
  parseListXml,
  s3Encode,
  signS3Request,
  type ListedObject,
  type ObjectStore,
  type PutObjectOptions,
} from '../src/r2-s3.ts';
import { SiteWriter } from '../src/write.ts';
import { earlier, records } from './records.ts';

class MemoryR2Store implements ObjectStore, R2BucketLike {
  readonly objects = new Map<string, { body: Uint8Array; etag: string; lastModified?: string }>();
  readonly getCalls: string[] = [];
  readonly putCalls: string[] = [];
  readonly deleteCalls: string[] = [];
  onBeforePut?: (key: string) => void;
  onBeforeDelete?: (key: string) => void;
  now?: () => Date;
  #seq = 0;

  async get(key: string): Promise<(R2ObjectBodyLike & { body: Uint8Array & ReadableStream<Uint8Array>; etag: string }) | null>;
  async get(key: string): Promise<any> {
    this.getCalls.push(key);
    const hit = this.objects.get(key);
    if (!hit) return null;
    const copy = new Uint8Array(hit.body);
    return {
      body: copy,
      etag: hit.etag,
      size: copy.byteLength,
      json: async () => JSON.parse(new TextDecoder().decode(copy)),
      arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
    };
  }

  asBucket(): R2BucketLike {
    return {
      get: async (key: string) => {
        this.getCalls.push(key);
        const hit = this.objects.get(key);
        if (!hit) return null;
        const copy = new Uint8Array(hit.body);
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(copy);
            controller.close();
          },
        });
        return {
          body: stream,
          size: copy.byteLength,
          json: async () => JSON.parse(new TextDecoder().decode(copy)),
          arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
        };
      },
    };
  }

  async put(key: string, body: Uint8Array, options: PutObjectOptions = {}): Promise<{ etag?: string }> {
    this.onBeforePut?.(key);
    const existing = this.objects.get(key);
    if (options.ifNoneMatch === '*' && existing) throw new PreconditionError(key);
    if (options.ifMatch) {
      const want = options.ifMatch.replace(/^W\//, '').replace(/^"|"$/g, '');
      if (!existing || (want !== '*' && existing.etag !== want)) throw new PreconditionError(key);
    }
    this.#seq += 1;
    const etag = createHash('md5').update(body).update(`:${this.#seq}`).digest('hex');
    const lastModified = (this.now ?? (() => new Date()))().toISOString();
    this.objects.set(key, { body: new Uint8Array(body), etag, lastModified });
    this.putCalls.push(key);
    return { etag };
  }

  async delete(key: string): Promise<void> {
    this.onBeforeDelete?.(key);
    this.objects.delete(key);
    this.deleteCalls.push(key);
  }

  async list(prefix: string): Promise<ListedObject[]> {
    return [...this.objects.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, meta]) => (meta.lastModified ? { key, lastModified: meta.lastModified } : { key }));
  }
}

function makeCache(): { cache: CacheLike; entries: Map<string, Response>; ctx: ExecutionContextLike; flush(): Promise<void> } {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  return {
    entries,
    cache: {
      async match(request) {
        const hit = entries.get(request.url);
        return hit ? hit.clone() : undefined;
      },
      async put(request, response) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        entries.set(request.url, new Response(bytes, { status: response.status, headers: response.headers }));
      },
    },
    ctx: {
      waitUntil(promise) {
        pending.push(promise);
      },
    },
    async flush() {
      await Promise.all(pending.splice(0));
    },
  };
}

function makeTempSite(files: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), 'sgc-r2-test-'));
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

test('shared path normalization rejects traversal, encoding tricks, and control characters', () => {
  assert.deepEqual(normalizeRequestPath('/'), { path: '', trailingSlash: true });
  assert.deepEqual(normalizeRequestPath('/bills/119/hr1/'), { path: 'bills/119/hr1', trailingSlash: true });
  assert.deepEqual(normalizeRequestPath('/bills/119/hr1'), { path: 'bills/119/hr1', trailingSlash: false });
  assert.deepEqual(normalizeRequestPath('/assets/site-0123456789.css'), { path: 'assets/site-0123456789.css', trailingSlash: false });

  for (const bad of [
    '//evil.com/',
    '/../secret',
    '/bills/../../etc/passwd',
    '/%2e%2e/secret',
    '/bills/%2E%2E/hr1',
    '/bills/./hr1',
    '/a%2fb',
    '/a%5cb',
    '/a\\b',
    '/a//b',
    '/foo%00bar',
    '/foo\nbar',
    '/%E0%A4%A',
    'relative/path',
  ]) {
    assert.equal(normalizeRequestPath(bad), null, `expected rejection for ${bad}`);
  }
  assert.equal(isValidSitePath('bills/119/hr1/index.html'), true);
  assert.equal(isValidSitePath('../escape'), false);
  assert.equal(isValidSitePath('/leading'), false);
  assert.equal(isValidSitePath('trailing/'), false);
  assert.equal(isValidSitePath('a\\b'), false);
});

test('shared sharding, content-types, cache-control, and ETag matching behave deterministically', () => {
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i += 1) {
    const idx = shardIndex(`bills/119/hr${i}/index.html`);
    assert.ok(idx >= 0 && idx < SHARD_COUNT);
    seen.add(idx);
  }
  assert.ok(seen.size > 240, `expected uniform shard spread, got ${seen.size}`);
  assert.equal(shardId('index.html').length, 2);
  assert.equal(shardIndex('index.html'), shardIndex('index.html'));

  assert.equal(contentTypeFor('index.html'), 'text/html; charset=utf-8');
  assert.equal(contentTypeFor('assets/site-0123456789.css'), 'text/css; charset=utf-8');
  assert.equal(contentTypeFor('assets/client-0123456789.js'), 'text/javascript; charset=utf-8');
  assert.equal(contentTypeFor('data/119/bills.json'), 'application/json; charset=utf-8');
  assert.equal(contentTypeFor('assets/fonts/inter.woff2'), 'font/woff2');
  assert.equal(contentTypeFor('icon.svg'), 'image/svg+xml');
  assert.equal(contentTypeFor('robots.txt'), 'text/plain; charset=utf-8');
  assert.equal(contentTypeFor('unknown'), 'application/octet-stream');

  assert.equal(cacheControlFor('assets/site-0123456789.css'), 'public, max-age=31536000, immutable');
  assert.equal(cacheControlFor('assets/fonts/inter-latin.woff2'), 'public, max-age=31536000, immutable');
  assert.equal(cacheControlFor('404.html'), 'public, max-age=60');
  assert.equal(cacheControlFor('bills/119/hr1/index.html'), 'public, max-age=300, stale-while-revalidate=3600');

  assert.equal(etagMatches('"abc"', '"abc"'), true);
  assert.equal(etagMatches('W/"abc"', '"abc"'), true);
  assert.equal(etagMatches('"other", "abc"', '"abc"'), true);
  assert.equal(etagMatches('*', '"abc"'), true);
  assert.equal(etagMatches('"xyz"', '"abc"'), false);
  assert.equal(etagMatches(null, '"abc"'), false);
});

test('SigV4 signer matches wire query to canonical query and rejects truncated LIST without token', () => {
  assert.equal(s3Encode("a b!'()*~-._"), 'a%20b%21%27%28%29%2A~-._');
  const signed = signS3Request({
    method: 'GET',
    url: new URL("https://acct.r2.cloudflarestorage.com/my-bucket?prefix=a~b*c%20d!'()&list-type=2&continuation-token=tok~1*2"),
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETEXAMPLE',
    date: new Date('2026-12-28T12:00:00Z'),
  });
  assert.match(signed.headers.authorization!, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261228\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
  const canonicalQuery = signed.canonicalRequest.split('\n')[2]!;
  const wireQuery = signed.url.slice(signed.url.indexOf('?') + 1);
  assert.equal(wireQuery, canonicalQuery);
  assert.equal(
    wireQuery,
    'continuation-token=tok~1%2A2&list-type=2&prefix=a~b%2Ac%20d%21%27%28%29',
  );

  const page1 = parseListXml(
    `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok&amp;1</NextContinuationToken>` +
      `<Contents><Key>blobs/a&amp;b</Key><LastModified>2026-12-27T00:00:00.000Z</LastModified></Contents>` +
      `<Contents><Key>blobs/c</Key></Contents></ListBucketResult>`,
  );
  assert.deepEqual(page1, {
    objects: [
      { key: 'blobs/a&b', lastModified: '2026-12-27T00:00:00.000Z' },
      { key: 'blobs/c' },
    ],
    nextToken: 'tok&1',
  });
  const page2 = parseListXml(`<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>blobs/d</Key></Contents></ListBucketResult>`);
  assert.deepEqual(page2, { objects: [{ key: 'blobs/d' }] });
  assert.throws(
    () => parseListXml(`<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>blobs/x</Key></Contents></ListBucketResult>`),
    /truncated without a NextContinuationToken/,
  );
  assert.throws(
    () => parseListXml(`<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>   </NextContinuationToken></ListBucketResult>`),
    /truncated without a NextContinuationToken/,
  );
});

test('parseShard uses null prototype and CLI parseArgs rejects missing values and conflicting modes', () => {
  const hash = 'a'.repeat(64);
  const shard = parseShard(JSON.parse(`{"__proto__":["${hash}",1],"toString":["${hash}",2]}`));
  assert.equal(Object.getPrototypeOf(shard), null);
  assert.deepEqual(shard['__proto__'], [hash, 1]);
  assert.deepEqual(shard.toString, [hash, 2]);

  assert.throws(() => parseArgs(['--rollback']), /requires a value/);
  assert.throws(() => parseArgs(['--expect-prior', '--gc']), /requires a value/);
  assert.throws(() => parseArgs(['--dir']), /requires a value/);
  assert.throws(() => parseArgs(['--keep', '1']), /--keep must be an integer >= 2/);
  assert.throws(() => parseArgs(['--rollback', 'rel-1', '--gc']), /mutually exclusive/);
  assert.deepEqual(parseArgs(['--gc', '--keep', '3', '--apply']).keep, 3);
});

test('createS3Store handles 412 preconditions, retries transient 503s, and never retries 403', async () => {
  const calls: string[] = [];
  const store = createS3Store({
    accountId: 'acct',
    bucket: 'bkt',
    accessKeyId: 'ak',
    secretAccessKey: 'sk',
    endpoint: 'https://r2.test',
    retries: 3,
    fetchImpl: async (url, init) => {
      const key = `${init?.method} ${url}`;
      calls.push(key);
      if (key.includes('flaky') && calls.filter((c) => c.includes('flaky')).length === 1) {
        return new Response('temporary', { status: 503 });
      }
      if (key.includes('conflict')) return new Response('precondition', { status: 412 });
      if (key.includes('denied')) return new Response('forbidden', { status: 403 });
      if (key.includes('missing')) return new Response('nope', { status: 404 });
      return new Response('ok', { status: 200, headers: { etag: '"etag-1"' } });
    },
  });

  const got = await store.get('flaky');
  assert.equal(new TextDecoder().decode(got?.body), 'ok');
  assert.equal(got?.etag, 'etag-1');
  assert.equal(calls.filter((c) => c.includes('flaky')).length, 2);

  assert.equal(await store.get('missing'), null);
  await assert.rejects(() => store.put('conflict', new Uint8Array([1]), { ifNoneMatch: '*' }), PreconditionError);
  await assert.rejects(() => store.put('denied', new Uint8Array([1])), /HTTP 403/);
  assert.equal(calls.filter((c) => c.includes('denied')).length, 1);
});

test('end-to-end: SiteWriter -> publishR2 -> Worker routing, caching, incremental updates, rollback, and GC', async () => {
  const siteDir = mkdtempSync(join(tmpdir(), 'sgc-e2e-site-'));
  try {
    const writer = new SiteWriter({ out: siteDir, congresses: [118, 119] });
    writer.add(earlier);
    writer.add(records);

    const store = new MemoryR2Store();
    const edge = makeCache();
    let clock = Date.parse('2026-12-28T17:00:00Z');
    store.now = () => new Date(clock);
    const handler = createSiteHandler(store.asBucket(), {
      pointerTtlMs: 60_000,
      now: () => clock,
      cache: edge.cache,
      logError: () => {},
    });

    // Missing pointer fails closed with 503 rather than fake 404.
    const beforePublish = await handler(new Request('https://congress.spicygov.ai/'), edge.ctx);
    assert.equal(beforePublish.status, 503);

    // Dry run writes nothing.
    const dry = await publishR2({ dir: siteDir, dryRun: true, now: () => new Date(clock), log: () => {} }, store);
    assert.equal(dry.dryRun, true);
    assert.equal(store.objects.size, 0);

    // Initial publish deduplicates identical files (e.g. bills/index.html == bills/119/index.html).
    const pub1 = await publishR2({ dir: siteDir, now: () => new Date(clock), log: () => {} }, store);
    assert.ok(pub1.uniqueBlobs < pub1.files, `expected deduplication (${pub1.uniqueBlobs} < ${pub1.files})`);
    assert.equal(pub1.uploadedBlobs, pub1.uniqueBlobs);
    assert.equal(pub1.reusedBlobs, 0);

    // Root serves index.html with security headers and Cache-Control.
    const home = await handler(new Request('https://congress.spicygov.ai/'), edge.ctx);
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(home.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=3600');
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal(home.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const homeBody = await home.text();
    assert.match(homeBody, /GovData Atlas Congress/);
    await edge.flush();
    assert.ok(edge.entries.size >= 2, 'shard and blob should populate edge cache');

    // If-None-Match returns 304 without fetching blob from R2.
    const etag = home.headers.get('etag')!;
    const getsBefore304 = store.getCalls.length;
    const notMod = await handler(new Request('https://congress.spicygov.ai/', { headers: { 'if-none-match': etag } }), edge.ctx);
    assert.equal(notMod.status, 304);
    assert.equal(await notMod.text(), '');
    assert.equal(store.getCalls.length, getsBefore304);

    // Directory path without trailing slash 301-redirects preserving query string.
    const redir = await handler(new Request('https://congress.spicygov.ai/bills/119?group=law'), edge.ctx);
    assert.equal(redir.status, 301);
    assert.equal(redir.headers.get('location'), '/bills/119/?group=law');

    // Hashed CSS/JS assets serve immutable Cache-Control.
    const cssMatch = /href="\/(assets\/site-[0-9a-f]{10}\.css)"/.exec(homeBody);
    assert.ok(cssMatch, 'expected hashed CSS link in home page');
    const css = await handler(new Request(`https://congress.spicygov.ai/${cssMatch[1]}`), edge.ctx);
    assert.equal(css.status, 200);
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(css.headers.get('cache-control'), 'public, max-age=31536000, immutable');

    // HEAD returns matching headers and empty body; POST returns 405; traversal returns 400.
    const head = await handler(new Request('https://congress.spicygov.ai/bills/', { method: 'HEAD' }), edge.ctx);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.ok(Number(head.headers.get('content-length')) > 0);
    assert.equal((await handler(new Request('https://congress.spicygov.ai/', { method: 'POST' }))).status, 405);
    assert.equal((await handler(new Request('https://congress.spicygov.ai/a%2fb'))).status, 400);
    assert.equal((await handler(new Request('https://congress.spicygov.ai/a%5cb'))).status, 400);
    assert.equal((await handler(new Request('https://congress.spicygov.ai/foo%00bar'))).status, 400);
    const dotDot = await handler(new Request('https://congress.spicygov.ai/%2e%2e/secret'));
    assert.ok(dotDot.status === 400 || dotDot.status === 404);

    // Unknown route serves custom 404.html with 404 status; Object.prototype names return 404 (never 500).
    const missing = await handler(new Request('https://congress.spicygov.ai/bills/107/hr1/'), edge.ctx);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(await missing.text(), /That page isn’t here/);
    for (const protoPath of ['/toString', '/constructor', '/valueOf', '/hasOwnProperty', '/__proto__']) {
      const protoRes = await handler(new Request(`https://congress.spicygov.ai${protoPath}`), edge.ctx);
      assert.equal(protoRes.status, 404, `expected 404 for ${protoPath}`);
    }

    // Worker default.fetch handles whitespace POINTER_TTL_MS as default 60s and does not retain stale buckets across requests.
    const envStoreA = store.asBucket();
    const callsBeforeEnv = store.getCalls.length;
    await worker.fetch(new Request('https://congress.spicygov.ai/'), { SITE_BUCKET: envStoreA, POINTER_TTL_MS: '   ', R2_PREFIX: 'env-test' }, edge.ctx);
    const unseededEnv = await worker.fetch(new Request('https://congress.spicygov.ai/'), { SITE_BUCKET: envStoreA, POINTER_TTL_MS: '   ' }, edge.ctx);
    assert.equal(unseededEnv.status, 200);
    const afterFirstEnv = store.getCalls.filter((k) => k === 'current.json').length;
    await worker.fetch(new Request('https://congress.spicygov.ai/'), { SITE_BUCKET: envStoreA, POINTER_TTL_MS: '   ' }, edge.ctx);
    assert.equal(store.getCalls.filter((k) => k === 'current.json').length, afterFirstEnv, 'whitespace POINTER_TTL_MS should cache pointer instead of using 0ms');
    assert.ok(store.getCalls.length >= callsBeforeEnv);

    // The test copy's address stays out of search engines, and the real address stays in.
    const env = { SITE_BUCKET: envStoreA };
    for (const [path, status] of [['/', 200], ['/bills', 301], ['/nothing-here/', 404]] as const) {
      const copy = await worker.fetch(new Request(`https://spicygov-congress.example.workers.dev${path}`), env, edge.ctx);
      assert.equal(copy.status, status);
      assert.equal(copy.headers.get('x-robots-tag'), 'noindex');
      const real = await worker.fetch(new Request(`https://congress.spicygov.ai${path}`), env, edge.ctx);
      assert.equal(real.headers.get('x-robots-tag'), null);
    }

    // Edge cache put failure is logged and never causes an unhandled rejection or fails the response.
    const cacheErrors: Record<string, unknown>[] = [];
    const failingCacheHandler = createSiteHandler(store.asBucket(), {
      cache: {
        match: async () => undefined,
        put: async () => { throw new Error('cache full'); },
      },
      logError: (entry) => cacheErrors.push(entry),
    });
    const failCacheEdge = makeCache();
    const okRes = await failingCacheHandler(new Request('https://congress.spicygov.ai/'), failCacheEdge.ctx);
    assert.equal(okRes.status, 200);
    assert.match(await okRes.text(), /GovData Atlas Congress/);
    await failCacheEdge.flush();
    assert.ok(cacheErrors.some((e) => e.message === 'edge cache put failed'));

    // Second publish with zero changes uploads 0 blobs and 0 shards.
    clock += 61_000;
    const pub2 = await publishR2({ dir: siteDir, expectPrior: pub1.releaseId, now: () => new Date(clock), log: () => {} }, store);
    assert.equal(pub2.uploadedBlobs, 0);
    assert.equal(pub2.uploadedShards, 0);
    assert.equal(pub2.reusedBlobs, pub1.uniqueBlobs);

    // Wrong expectPrior fails closed without touching R2.
    const putsBeforeFail = store.putCalls.length;
    await assert.rejects(() => publishR2({ dir: siteDir, expectPrior: 'stale-release', log: () => {} }, store), /Expected live release/);
    assert.equal(store.putCalls.length, putsBeforeFail);

    // Modifying a single file uploads ONLY 1 blob and 1 shard.
    const originalRobots = readFileSync(join(siteDir, 'robots.txt'), 'utf8');
    writeFileSync(join(siteDir, 'robots.txt'), `${originalRobots}# updated\n`);
    clock += 61_000;
    const pub3 = await publishR2({ dir: siteDir, now: () => new Date(clock), log: () => {} }, store);
    assert.equal(pub3.uploadedBlobs, 1);
    assert.equal(pub3.uploadedShards, 1);

    // Pointer TTL expires and Worker serves updated robots.txt.
    clock += 61_000;
    const robots3 = await handler(new Request('https://congress.spicygov.ai/robots.txt'), edge.ctx);
    assert.match(await robots3.text(), /# updated/);

    // Concurrent pointer swap triggers PreconditionError rather than clobbering.
    writeFileSync(join(siteDir, 'robots.txt'), `${originalRobots}# racer\n`);
    let raced = false;
    store.onBeforePut = (key) => {
      if (key === 'current.json' && !raced) {
        raced = true;
        store.objects.set('current.json', { body: store.objects.get('current.json')!.body, etag: 'other-writer-etag' });
      }
    };
    await assert.rejects(() => publishR2({ dir: siteDir, now: () => new Date(clock + 1000), log: () => {} }, store), PreconditionError);
    store.onBeforePut = undefined;

    // Instant rollback to pub1 restores original robots.txt with zero blob uploads.
    const putsBeforeRollback = store.putCalls.length;
    await rollbackR2({ releaseId: pub1.releaseId, log: () => {} }, store);
    assert.equal(store.putCalls.length - putsBeforeRollback, 1);
    clock += 61_000;
    const robotsRolledBack = await handler(new Request('https://congress.spicygov.ai/robots.txt'), edge.ctx);
    assert.doesNotMatch(await robotsRolledBack.text(), /# updated/);

    // GC dry-run deletes nothing; GC apply with keep=2 protects live rollback target + newest 2 releases.
    const gcDry = await gcR2({ keep: 2, apply: false, now: () => new Date(clock), log: () => {} }, store);
    assert.equal(store.deleteCalls.length, 0);
    assert.ok(gcDry.protectedReleases.includes(pub1.releaseId));
    assert.ok(gcDry.protectedReleases.includes(pub3.releaseId));

    // Add one more release so pub2 (between pub1 and pub4) becomes eligible for pruning.
    writeFileSync(join(siteDir, 'robots.txt'), `${originalRobots}# fourth\n`);
    clock += 61_000;
    const pub4 = await publishR2({ dir: siteDir, now: () => new Date(clock), log: () => {} }, store);
    // Roll back to pub1 again so newest 2 are [pub4, pub3] AND live is pub1 -> pub2 is stale!
    await rollbackR2({ releaseId: pub1.releaseId, log: () => {} }, store);

    // Recent unreferenced orphan blob from an in-flight publish is spared by the default 24h grace window.
    const orphanHash = 'f'.repeat(64);
    await store.put(`blobs/${orphanHash}`, new Uint8Array([42]));
    const gcFresh = await gcR2({ keep: 2, apply: true, now: () => new Date(clock), log: () => {} }, store);
    assert.equal(gcFresh.deletedBlobs, 0);
    assert.ok(gcFresh.skippedRecent >= 1);
    assert.ok(store.objects.has(`blobs/${orphanHash}`), 'fresh in-flight blob must be spared by grace window');

    // Undated objects are spared by the grace window even while aged stale manifests & aged orphans are pruned.
    const undatedHash = 'e'.repeat(64);
    store.objects.set(`blobs/${undatedHash}`, { body: new Uint8Array([7]), etag: 'undated-etag' });
    const gcApplied = await gcR2({ keep: 2, apply: true, now: () => new Date(clock + DEFAULT_GC_MIN_AGE_MS + 1000), log: () => {} }, store);
    assert.ok(store.objects.has(`blobs/${undatedHash}`), 'undated blob must be spared by grace window');
    assert.ok(gcApplied.protectedReleases.includes(pub1.releaseId));
    assert.ok(gcApplied.protectedReleases.includes(pub4.releaseId));
    assert.ok(gcApplied.deletedManifests >= 1);
    assert.ok(!store.objects.has(`blobs/${orphanHash}`));
    store.objects.delete(`blobs/${undatedHash}`);

    // Rollback refuses a target release with a missing shard BEFORE changing current.json.
    const pub4Manifest = JSON.parse(new TextDecoder().decode(store.objects.get(`manifests/${pub4.releaseId}.json`)!.body)) as { shards: (string | null)[] };
    const victimShard = pub4Manifest.shards.find((s): s is string => s !== null)!;
    const savedShard = store.objects.get(`shards/${victimShard}.json`)!;
    store.objects.delete(`shards/${victimShard}.json`);
    const ptrBeforeBadRollback = new TextDecoder().decode(store.objects.get('current.json')!.body);
    await assert.rejects(() => rollbackR2({ releaseId: pub4.releaseId, log: () => {} }, store), /shard missing/);
    assert.equal(new TextDecoder().decode(store.objects.get('current.json')!.body), ptrBeforeBadRollback);
    store.objects.set(`shards/${victimShard}.json`, savedShard);

    // GC fails closed if the live release manifest is missing.
    const savedLiveManifest = store.objects.get(`manifests/${pub1.releaseId}.json`)!;
    store.objects.delete(`manifests/${pub1.releaseId}.json`);
    await assert.rejects(() => gcR2({ keep: 2, apply: true, minAgeMs: 0, log: () => {} }, store), /Live release manifest missing/);
    store.objects.set(`manifests/${pub1.releaseId}.json`, savedLiveManifest);

    // GC aborts before deleting anything if current.json changes between planning and apply.
    const orphan2 = 'd'.repeat(64);
    await store.put(`blobs/${orphan2}`, new Uint8Array([9]));
    let deletedBeforeAbort = store.deleteCalls.length;
    const savedPtr = store.objects.get('current.json')!;
    const origGet = store.get.bind(store);
    let ptrReads = 0;
    store.get = async (key: string) => {
      if (key === 'current.json') {
        ptrReads += 1;
        if (ptrReads === 2) {
          store.objects.set('current.json', { ...savedPtr, etag: 'concurrent-change-etag' });
        }
      }
      return origGet(key);
    };
    await assert.rejects(() => gcR2({ keep: 2, apply: true, minAgeMs: 0, log: () => {} }, store), /changed during GC/);
    store.get = origGet;
    store.objects.set('current.json', savedPtr);
    assert.equal(store.deleteCalls.length, deletedBeforeAbort);
    assert.ok(store.objects.has(`blobs/${orphan2}`));

    // 301 Location percent-encodes non-ASCII / space path segments.
    const encodedDir = makeTempSite({ 'index.html': '<h1>home</h1>', '404.html': '<h1>404</h1>' });
    const spaceDir = join(encodedDir, 'my dir');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(spaceDir);
    writeFileSync(join(spaceDir, 'index.html'), '<h1>space</h1>');
    try {
      const spaceStore = new MemoryR2Store();
      await publishR2({ dir: encodedDir, now: () => new Date(clock), log: () => {} }, spaceStore);
      const spaceHandler = createSiteHandler(spaceStore.asBucket(), { cache: null, logError: () => {} });
      const spaceRedir = await spaceHandler(new Request('https://congress.spicygov.ai/my%20dir?x=1'));
      assert.equal(spaceRedir.status, 301);
      assert.equal(spaceRedir.headers.get('location'), '/my%20dir/?x=1');
    } finally {
      rmSync(encodedDir, { recursive: true, force: true });
    }
    // HEAD on missing page returns 404 with empty body.
    const headMissing = await handler(new Request('https://congress.spicygov.ai/does-not-exist/', { method: 'HEAD' }), edge.ctx);
    assert.equal(headMissing.status, 404);
    assert.equal(await headMissing.text(), '');

    // Corrupt release (missing referenced blob) returns 500, never a fake 404.
    const corruptStore = new MemoryR2Store();
    await publishR2({ dir: siteDir, now: () => new Date(clock), log: () => {} }, corruptStore);
    const firstBlob = [...corruptStore.objects.keys()].find((k) => k.startsWith('blobs/'))!;
    corruptStore.objects.delete(firstBlob);
    const corruptHandler = createSiteHandler(corruptStore.asBucket(), { cache: null, logError: () => {} });
    let hit500 = false;
    for (const candidate of ['/', '/bills/', '/robots.txt', '/llms.txt', '/404.html', '/search/']) {
      const r = await corruptHandler(new Request(`https://congress.spicygov.ai${candidate}`));
      if (r.status === 500) hit500 = true;
    }
    // Explicitly delete home blob to guarantee deterministic 500 check.
    const ptr = JSON.parse(new TextDecoder().decode(corruptStore.objects.get('current.json')!.body)) as { manifestKey: string };
    const man = JSON.parse(new TextDecoder().decode(corruptStore.objects.get(ptr.manifestKey)!.body)) as { shards: (string | null)[] };
    const homeShardHash = man.shards[shardIndex('index.html')]!;
    const homeShard = JSON.parse(new TextDecoder().decode(corruptStore.objects.get(`shards/${homeShardHash}.json`)!.body)) as Record<string, [string, number]>;
    corruptStore.objects.delete(`blobs/${homeShard['index.html']![0]}`);
    const brokenHome = await corruptHandler(new Request('https://congress.spicygov.ai/'));
    assert.equal(brokenHome.status, 500, `expected 500 on missing blob (prior hit500=${hit500})`);

    // Active pub1 still serves cleanly after GC.
    clock += 61_000;
    assert.equal((await handler(new Request('https://congress.spicygov.ai/'), edge.ctx)).status, 200);
    await assert.rejects(() => gcR2({ keep: 1, apply: true, log: () => {} }, store), /keep >= 2/);
  } finally {
    rmSync(siteDir, { recursive: true, force: true });
  }
});

test('publishR2 fails closed on missing required files or symlinks', async () => {
  const dir = makeTempSite({ 'index.html': '<h1>hi</h1>' });
  const store = new MemoryR2Store();
  try {
    await assert.rejects(() => publishR2({ dir, log: () => {} }, store), /missing required file: 404\.html/);
    writeFileSync(join(dir, '404.html'), '<h1>nope</h1>');
    symlinkSync(join(dir, 'index.html'), join(dir, 'link.html'));
    await assert.rejects(() => publishR2({ dir, log: () => {} }, store), /Refusing symlink/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('publishR2 reuses every unchanged page blob when only catalog release IDs change', async () => {
  const dirA = mkdtempSync(join(tmpdir(), 'sgc-rel-a-'));
  const dirB = mkdtempSync(join(tmpdir(), 'sgc-rel-b-'));
  try {
    const releasesA = [
      { catalog: 'GovData Atlas', id: 'aaaa111111110000' },
      { catalog: 'Congressional Tech', id: 'bbbb222222220000' },
    ];
    const releasesB = [
      { catalog: 'GovData Atlas', id: 'cccc333333330000' },
      { catalog: 'Congressional Tech', id: 'dddd444444440000' },
    ];
    const writerA = new SiteWriter({ out: dirA, congresses: [118, 119] });
    writerA.add({ ...earlier, releases: releasesA });
    writerA.add({ ...records, releases: releasesA });
    const writerB = new SiteWriter({ out: dirB, congresses: [118, 119] });
    writerB.add({ ...earlier, releases: releasesB });
    writerB.add({ ...records, releases: releasesB });

    const store = new MemoryR2Store();
    const pubA = await publishR2({ dir: dirA, log: () => {} }, store);
    const pubB = await publishR2({ dir: dirB, expectPrior: pubA.releaseId, log: () => {} }, store);

    assert.equal(pubB.uploadedBlobs, 2);
    assert.equal(pubB.reusedBlobs, pubA.uniqueBlobs - 2);
    assert.ok(pubB.uploadedShards <= 2);

    const handler = createSiteHandler(store.asBucket(), { cache: null, logError: () => {} });
    const meta = await (await handler(new Request('https://congress.spicygov.ai/data/meta.json'))).json() as { releases: { catalog: string; id: string }[] };
    assert.deepEqual(meta.releases, [
      { catalog: 'Congressional Tech', id: 'dddd444444440000' },
      { catalog: 'GovData Atlas', id: 'cccc333333330000' },
    ]);
    const how = await (await handler(new Request('https://congress.spicygov.ai/how-we-know/'))).text();
    assert.match(how, /Congressional Tech release <span class="num">dddd44444444<\/span> · GovData Atlas release <span class="num">cccc33333333<\/span>/);
  } finally {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});
