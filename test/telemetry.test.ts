import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { __civicTrack } from '../src/telemetry.js';
import { SiteWriter } from '../src/write.ts';
import { earlier, records } from './records.ts';

interface CapturedBeacon {
  url: string;
  raw: unknown;
  payload: Record<string, unknown>;
}

function makeFakeTracker(hostname: string, initialNow = 1000) {
  const sent: CapturedBeacon[] = [];
  const timers = new Map<number, { fn: () => void; at: number }>();
  let nextId = 1;
  let clock = initialNow;
  const tracker = __civicTrack.createTracker({
    getLocation: () => ({ hostname }),
    getNavigator: () => ({
      sendBeacon(url: string, data: string) {
        sent.push({ url, raw: data, payload: JSON.parse(data) as Record<string, unknown> });
        return true;
      },
    }),
    now: () => clock,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, at: clock + ms });
      return id;
    },
    clearTimer: (id: unknown) => {
      timers.delete(id as number);
    },
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const [id, entry] of [...timers.entries()]) {
      if (entry.at <= clock) {
        timers.delete(id);
        entry.fn();
      }
    }
  };
  return { tracker, sent, timers, advance, setClock: (v: number) => { clock = v; } };
}

test('prod-host gating sends 0 beacons on localhost/127.0.0.1/workers.dev and 1 plain-string beacon on congress.govdataatlas.com', () => {
  for (const host of ['127.0.0.1', 'localhost', 'spicygov-congress.workers.dev', 'preview.congress.govdataatlas.com', '']) {
    const { tracker, sent } = makeFakeTracker(host);
    assert.equal(tracker.isEnabled(), false, host);
    assert.equal(tracker.send({ event: 'view_open', route_template: '/', surface: 'home' }), false, host);
    assert.equal(sent.length, 0, host);
  }

  const { tracker, sent } = makeFakeTracker('congress.govdataatlas.com');
  assert.equal(tracker.isEnabled(), true);
  assert.equal(
    tracker.send({
      event: 'view_open',
      route_template: '/bills/:congress/:id',
      surface: 'bill',
      item_id: '119/hr7866',
      referrer_kind: 'direct',
    }),
    true,
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, 'https://govdataatlas.com/api/e');
  assert.equal(typeof sent[0]!.raw, 'string');
  assert.deepEqual(sent[0]!.payload, {
    event: 'view_open',
    surface: 'bill',
    route_template: '/bills/:congress/:id',
    item_id: '119/hr7866',
    referrer_kind: 'direct',
  });

  // Disallowed events are dropped and failing sendBeacon never throws.
  assert.equal(tracker.send({ event: 'api_call' }), false);
  assert.equal(sent.length, 1);
  const throwing = __civicTrack.createTracker({
    getLocation: () => ({ hostname: 'congress.govdataatlas.com' }),
    getNavigator: () => ({ sendBeacon() { throw new Error('blocked'); } }),
  });
  assert.equal(throwing.send({ event: 'view_open', route_template: '/' }), false);
});

test('scrubQuery scrubs ZIPs, URLs, emails, SSNs, phones, and street addresses while preserving civic terms', () => {
  const { scrubQuery } = __civicTrack;
  assert.equal(scrubQuery('20001'), 'zip:200xx');
  assert.equal(scrubQuery('02138-1234'), 'zip:021xx');
  assert.equal(scrubQuery('02138 1234'), 'zip:021xx');
  assert.equal(scrubQuery('zip=20001'), 'zip=200xx');
  assert.equal(scrubQuery('123456789'), '[redacted]');
  assert.equal(scrubQuery('123-45-6789'), '[redacted]');
  assert.equal(scrubQuery('alice@example.com'), '[redacted]');
  assert.equal(scrubQuery('(202) 555-0199'), '[redacted]');
  assert.equal(scrubQuery('1600 Pennsylvania Ave'), '[redacted]');
  assert.equal(scrubQuery('https://user:pass@www.congress.gov/bill/119th?token=secret'), 'url:www.congress.gov');
  assert.equal(scrubQuery('http://10.0.0.1/internal'), '[redacted]');

  assert.equal(scrubQuery('hr 7866'), 'hr 7866');
  assert.equal(scrubQuery('H.R. 11244'), 'h.r. 11244');
  assert.equal(scrubQuery('s 123'), 's 123');
  assert.equal(scrubQuery('2024 supreme court'), '2024 supreme court');
  assert.equal(scrubQuery('2024 polling place'), '2024 polling place');
  assert.equal(scrubQuery('2024 voter registration drive'), '2024 voter registration drive');
  assert.equal(scrubQuery('a'.repeat(200)).length, 120);

  // Defense-in-depth inside send(): raw ZIP in query_norm is scrubbed and query_norm is stripped on non-search events.
  const { tracker, sent } = makeFakeTracker('congress.govdataatlas.com');
  tracker.send({ event: 'search', surface: 'search', query_norm: '20001', result_count: 0 });
  tracker.send({ event: 'action', surface: 'bill', action_name: 'copy_citation', query_norm: 'should drop' });
  assert.equal(sent[0]!.payload.query_norm, 'zip:200xx');
  assert.equal(sent[1]!.payload.query_norm, undefined);
});

test('classifyRoute, classifyReferrer, classifyOutbound, and classifyResultLink normalize every site route and link', () => {
  const { classifyRoute, classifyReferrer, classifyOutbound, classifyResultLink } = __civicTrack;
  assert.deepEqual(classifyRoute('/'), { route_template: '/', surface: 'home', item_id: '' });
  assert.deepEqual(classifyRoute('/bills/'), { route_template: '/bills/', surface: 'bills', item_id: '' });
  assert.deepEqual(classifyRoute('/bills/118/'), { route_template: '/bills/:congress', surface: 'bills', item_id: '118' });
  assert.deepEqual(classifyRoute('/bills/119/hr7866/'), { route_template: '/bills/:congress/:id', surface: 'bill', item_id: '119/hr7866' });
  assert.deepEqual(classifyRoute('/x/bills/119/hr7866/', '/x/'), { route_template: '/bills/:congress/:id', surface: 'bill', item_id: '119/hr7866' });
  assert.deepEqual(classifyRoute('/hearings/119522/'), { route_template: '/hearings/:id', surface: 'hearing', item_id: '119522' });
  assert.deepEqual(classifyRoute('/hearings/118/'), { route_template: '/hearings/:congress', surface: 'hearings', item_id: '118' });
  assert.deepEqual(classifyRoute('/lawmakers/D000626/'), { route_template: '/lawmakers/:id', surface: 'lawmaker', item_id: 'D000626' });
  assert.deepEqual(classifyRoute('/topics/health/'), { route_template: '/topics/:slug', surface: 'topic', item_id: 'health' });
  assert.deepEqual(classifyRoute('/topics/health/118/'), { route_template: '/topics/:slug/:congress', surface: 'topic', item_id: 'health/118' });
  assert.deepEqual(classifyRoute('/findings/119/veto-hr185/'), { route_template: '/findings/:congress/:slug', surface: 'finding', item_id: '119/veto-hr185' });
  assert.deepEqual(classifyRoute('/votes/'), { route_template: '/votes/', surface: 'votes', item_id: '' });
  assert.deepEqual(classifyRoute('/votes/119/house/2-379/'), { route_template: '/votes/:congress/:chamber/:roll', surface: 'vote', item_id: '119/house/2-379' });
  assert.deepEqual(classifyRoute('/committees/'), { route_template: '/committees/', surface: 'committees', item_id: '' });
  assert.deepEqual(classifyRoute('/committees/house-financial-services/'), { route_template: '/committees/:slug', surface: 'committee', item_id: 'house-financial-services' });
  assert.deepEqual(classifyRoute('/search/'), { route_template: '/search/', surface: 'search', item_id: '' });
  assert.deepEqual(classifyRoute('/how-we-know/'), { route_template: '/how-we-know/', surface: 'how', item_id: '' });
  assert.deepEqual(classifyRoute('/unknown/private/slug'), { route_template: '/other', surface: 'other', item_id: '' });

  // Invalid or PII-bearing path segments on parameterized routes never leak into item_id.
  assert.deepEqual(classifyRoute('/lawmakers/alice@example.com/'), { route_template: '/lawmakers/:id', surface: 'lawmaker', item_id: '' });
  assert.deepEqual(classifyRoute('/bills/119/123-45-6789/'), { route_template: '/bills/:congress/:id', surface: 'bill', item_id: '' });
  assert.deepEqual(classifyRoute('/bills/alice@example.com/'), { route_template: '/bills/:congress', surface: 'bills', item_id: '' });
  assert.deepEqual(classifyRoute('/hearings/alice@example.com/'), { route_template: '/hearings/:id', surface: 'hearing', item_id: '' });
  assert.deepEqual(classifyRoute('/hearings/123-45-6789/'), { route_template: '/hearings/:id', surface: 'hearing', item_id: '' });
  assert.deepEqual(classifyRoute('/topics/123-45-6789/'), { route_template: '/topics/:slug', surface: 'topic', item_id: '' });
  assert.deepEqual(classifyRoute('/findings/119/123-45-6789/'), { route_template: '/findings/:congress/:slug', surface: 'finding', item_id: '' });
  assert.deepEqual(classifyRoute('/votes/alice@example.com/'), { route_template: '/votes/:congress', surface: 'votes', item_id: '' });
  assert.deepEqual(classifyRoute('/votes/119/house/alice@example.com/'), { route_template: '/votes/:congress/:chamber/:roll', surface: 'vote', item_id: '' });
  assert.deepEqual(classifyRoute('/committees/alice@example.com/'), { route_template: '/committees/:slug', surface: 'committee', item_id: '' });

  assert.equal(classifyReferrer(''), 'direct');
  assert.equal(classifyReferrer('https://congress.govdataatlas.com/bills/'), 'internal');
  assert.equal(classifyReferrer('https://govdataatlas.com/'), 'cross_site');
  assert.equal(classifyReferrer('https://spicygov.ai/'), 'cross_site');
  assert.equal(classifyReferrer('https://vote.civictechdc.org/'), 'cross_site');
  assert.equal(classifyReferrer('https://ref.formspec.org/'), 'cross_site');
  assert.equal(classifyReferrer('https://www.google.com/search?q=hr+7866'), 'search');
  assert.equal(classifyReferrer('https://chatgpt.com/'), 'ai');
  assert.equal(classifyReferrer('https://news.ycombinator.com/item?id=1'), 'social');
  assert.equal(classifyReferrer('https://www.congress.gov/bill/119th'), 'gov');
  assert.equal(classifyReferrer('https://example.org/post'), 'external');

  assert.equal(classifyOutbound('https://www.youtube.com/watch?v=abc', 'Watch the recording'), 'play_video');
  assert.equal(classifyOutbound('https://www.senate.gov/isvp/?comm=banking', 'Watch'), 'play_video');
  assert.equal(classifyOutbound('https://vote.civictechdc.org/', 'Data and Democracy'), 'cross_site');
  assert.equal(classifyOutbound('https://catalog.govdataatlas.com/', 'Catalog'), 'cross_site');
  assert.equal(classifyOutbound('https://ddk.spicygov.ai/', 'DDK'), 'cross_site');
  assert.equal(classifyOutbound('https://ref.formspec.org/', 'RefSpec'), 'cross_site');
  assert.equal(classifyOutbound('https://www.congress.gov/bill/119th-congress/house-bill/7866', 'Official record'), 'outbound_source');

  assert.deepEqual(classifyResultLink('/bills/119/hr7866/'), { result_kind: 'bill', item_id: '/bills/119/hr7866/' });
  assert.deepEqual(classifyResultLink('/bills/119/hr7866/#vote-house-2-366'), { result_kind: 'vote', item_id: '/bills/119/hr7866/#vote-house-2-366' });
  assert.deepEqual(classifyResultLink('/votes/#vote-senate-2-334'), { result_kind: 'vote', item_id: '/votes/#vote-senate-2-334' });
  assert.deepEqual(classifyResultLink('/votes/119/senate/2-334/'), { result_kind: 'vote', item_id: '/votes/119/senate/2-334/' });
  assert.deepEqual(classifyResultLink('/committees/house-financial-services/'), { result_kind: 'committee', item_id: '/committees/house-financial-services/' });
  assert.deepEqual(classifyResultLink('/hearings/119522/'), { result_kind: 'hearing', item_id: '/hearings/119522/' });
  assert.deepEqual(classifyResultLink('/lawmakers/D000626/'), { result_kind: 'lawmaker', item_id: '/lawmakers/D000626/' });
});

test('anti-storm search session suppresses empty queries and intermediate keystrokes, settles at 1500ms, and flushes on click with shared search_id', () => {
  const { tracker, sent, timers, advance } = makeFakeTracker('congress.govdataatlas.com', 1000);
  const session = tracker.createSearchSession();

  // Empty and 1-char queries never emit.
  assert.equal(session.record({ surface: 'bills_list', route_template: '/bills/', query: '', result_count: 50 }), null);
  assert.equal(session.record({ surface: 'bills_list', route_template: '/bills/', query: 'a', result_count: 10 }), null);
  advance(5000);
  assert.equal(sent.length, 0);

  // Typing burst before 1500ms resets the idle timer and emits only the final settled query.
  session.record({ surface: 'search', route_template: '/search/', query: 'le', result_count: 30, latency_ms: 12, filters: 'congress=119' });
  advance(400);
  session.record({ surface: 'search', route_template: '/search/', query: 'lend', result_count: 8, latency_ms: 5, filters: 'congress=119' });
  advance(400);
  session.record({ surface: 'search', route_template: '/search/', query: 'lending', result_count: 3, latency_ms: 4, filters: 'congress=119' });
  assert.equal(sent.length, 0);
  advance(1499);
  assert.equal(sent.length, 0);
  advance(1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.payload.event, 'search');
  assert.equal(sent[0]!.payload.query_norm, 'lending');
  assert.equal(sent[0]!.payload.result_count, 3);
  assert.equal(sent[0]!.payload.status, 'ok');
  assert.equal(sent[0]!.payload.filters, 'congress=119');
  assert.match(String(sent[0]!.payload.search_id), /^[0-9a-f]{16}$/);

  // Re-recording the exact same settled (surface, query_norm, filters) is deduped.
  session.record({ surface: 'search', route_template: '/search/', query: 'lending', result_count: 3, latency_ms: 4, filters: 'congress=119', immediate: true });
  assert.equal(sent.length, 1);

  // Settled "lending" (S1) -> edit to "lendingx" -> backspace back to "lending" -> click/flush preserves S1!
  const settledId = String(sent[0]!.payload.search_id);
  session.record({ surface: 'search', route_template: '/search/', query: 'lendingx', result_count: 0, latency_ms: 3, filters: 'congress=119' });
  advance(300);
  const reverted = session.record({ surface: 'search', route_template: '/search/', query: 'lending', result_count: 3, latency_ms: 4, filters: 'congress=119' });
  assert.equal(reverted?.search_id, settledId);
  assert.equal(timers.size, 0);
  const flushedAfterRevert = session.flush();
  assert.equal(flushedAfterRevert?.search_id, settledId);
  advance(2000);
  assert.equal(sent.length, 1);

  // Flush-on-click before 1500ms immediately emits search and returns the same search_id for result_click.
  session.record({ surface: 'search', route_template: '/search/', query: 'housing', result_count: 2, latency_ms: 6, filters: 'congress=119' });
  assert.equal(sent.length, 1);
  advance(350);
  const flushed = session.flush();
  assert.ok(flushed);
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.payload.query_norm, 'housing');
  assert.equal(sent[1]!.payload.search_id, flushed.search_id);
  assert.equal(timers.size, 0);
  // Advancing past 1500ms emits no duplicate search.
  advance(2000);
  assert.equal(sent.length, 2);

  // Zero-result immediate search (e.g., initial URL ?q= or explicit submit) emits immediately with status 'zero'.
  const immediate = session.record({
    surface: 'search',
    route_template: '/search/',
    query: 'zzzzzz',
    result_count: 0,
    latency_ms: 9,
    filters: 'congress=119',
    immediate: true,
  });
  assert.ok(immediate);
  assert.equal(sent.length, 3);
  assert.equal(sent[2]!.payload.status, 'zero');
  assert.equal(sent[2]!.payload.result_count, 0);
});

test('concatenated client bundle parses cleanly as ESM with zero identifier collisions and emits expected beacons in prod mode', async () => {
  const out = mkdtempSync(join(tmpdir(), 'congress-telemetry-'));
  try {
    const writer = new SiteWriter({ out, congresses: [118, 119] });
    writer.add(earlier);
    writer.add(records);

    const jsName = readdirSync(join(out, 'assets')).find((f) => /^client-[0-9a-f]{10}\.js$/.test(f));
    assert.ok(jsName, 'missing hashed client JS asset');
    const bundle = readFileSync(join(out, 'assets', jsName), 'utf8');
    assert.match(bundle, /^\/\/ Cookie-free product/);
    assert.doesNotMatch(bundle, /^export /m);

    // Parse check as a true ES module via Node's parser (catches duplicate const/function declarations).
    const mjsPath = join(out, 'check-bundle.mjs');
    writeFileSync(mjsPath, bundle);
    execFileSync(process.execPath, ['--check', mjsPath], { stdio: 'pipe' });

    // End-to-end VM smoke test of the real concatenated bundle on prod host vs 127.0.0.1.
    interface MockNode {
      tag: string;
      href?: string;
      value: string;
      textContent: string;
      hidden: boolean;
      className: string;
      dataset: Record<string, string>;
      options: { value: string; textContent: string }[];
      children: MockNode[];
      parentElement: MockNode | null;
      attrs: Record<string, string>;
      listeners: Map<string, ((event?: unknown) => void)[]>;
      append: (...items: (MockNode | string)[]) => void;
      replaceChildren: (...items: (MockNode | string)[]) => void;
      prepend: (...items: MockNode[]) => void;
      addEventListener: (type: string, fn: (event?: unknown) => void) => void;
      dispatch: (type: string, event?: Record<string, unknown>) => void;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      querySelector: (sel: string) => MockNode | null;
      querySelectorAll: (sel: string) => MockNode[];
      closest: (sel: string) => MockNode | null;
      contains: (node: MockNode | null) => boolean;
      showModal: () => void;
      close: () => void;
      focus: () => void;
      select: () => void;
      matches: (sel: string) => boolean;
      after: () => void;
    }

    const makeNode = (tag: string, props: Partial<MockNode> = {}): MockNode => {
      const node: MockNode = {
        tag,
        value: '',
        textContent: '',
        hidden: false,
        className: '',
        dataset: {},
        options: [],
        children: [],
        parentElement: null,
        attrs: {},
        listeners: new Map(),
        append(...items) {
          for (const item of items) {
            if (typeof item === 'string') {
              this.textContent += item;
            } else if (item) {
              item.parentElement = this;
              this.children.push(item);
            }
          }
        },
        replaceChildren(...items) {
          this.children = [];
          this.textContent = '';
          this.append(...items);
        },
        prepend(...items) {
          for (const item of items) item.parentElement = this;
          this.children.unshift(...items);
        },
        addEventListener(type, fn) {
          this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
        },
        dispatch(type, event = {}) {
          for (const fn of this.listeners.get(type) ?? []) fn({ target: this, preventDefault() {}, ...event });
        },
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) {
          if (k === 'href') return this.href ?? this.attrs.href ?? null;
          return this.attrs[k] ?? null;
        },
        querySelector(sel: string) {
          if (sel === 'a') return this.children.find((c) => c.tag === 'a') ?? null;
          return null;
        },
        querySelectorAll() { return []; },
        closest(sel: string) {
          let cur: MockNode | null = this;
          while (cur) {
            if (sel === 'a[href]' && cur.tag === 'a' && cur.getAttribute('href')) return cur;
            if (sel === 'li' && cur.tag === 'li') return cur;
            if (sel === 'main' && cur.tag === 'main') return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        contains(target: MockNode | null) {
          let cur = target;
          while (cur) {
            if (cur === this) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        showModal() {},
        close() {},
        focus() {},
        select() {},
        matches() { return false; },
        after() {},
        ...props,
      };
      return node;
    };

    const runBundle = async (hostname: string, pathname: string, searchQuery = '') => {
      const sent: { url: string; raw: string; payload: Record<string, unknown> }[] = [];
      const docListeners = new Map<string, ((event?: unknown) => void)[]>();
      const searchInput = makeNode('input');
      const scopeSelect = makeNode('select', { value: '119', options: [{ value: '119', textContent: '119th' }, { value: 'all', textContent: 'All' }] });
      const hitsDiv = makeNode('div');
      const searchWrap = makeNode('div');
      const searchForm = makeNode('form', {
        dataset: { search: 'all', congress: '119' },
        parentElement: searchWrap,
        querySelector: (s: string) => (s === 'input' ? searchInput : s === 'select' ? scopeSelect : null),
      });
      searchWrap.querySelector = (s: string) => (s === '[data-hits]' ? hitsDiv : null);

      const askMain = makeNode('main', {
        querySelector: (s: string) => (s === 'h1' ? makeNode('h1', { textContent: 'Lending Act' }) : s === '.num' ? makeNode('p', { textContent: 'H.R. 7866' }) : null),
      });
      const askBtn = makeNode('button', { dataset: { ask: 'bill', upTo: 'December 23, 2026' }, textContent: 'Ask AI about this bill', parentElement: askMain });
      const crumbNav = makeNode('nav');
      const logo = makeNode('a', { href: '/' });
      const canonical = makeNode('link', { href: `https://congress.govdataatlas.com${pathname}` });

      const billsJson = JSON.parse(readFileSync(join(out, 'data/119/bills.json'), 'utf8')) as unknown[];
      const hearingsJson = JSON.parse(readFileSync(join(out, 'data/119/hearings.json'), 'utf8')) as unknown[];
      const votesJson = JSON.parse(readFileSync(join(out, 'data/119/votes.json'), 'utf8')) as unknown[];
      const lawmakersJson = JSON.parse(readFileSync(join(out, 'data/lawmakers.json'), 'utf8')) as unknown[];
      const committeesJson = JSON.parse(readFileSync(join(out, 'data/committees.json'), 'utf8')) as unknown[];

      let nowClock = 500;
      const timers = new Map<number, () => void>();
      let nextTimerId = 1;

      runInNewContext(`'use strict';\n${bundle}`, {
        document: {
          title: 'Test | GovData Atlas Congress',
          referrer: 'https://govdataatlas.com/',
          documentElement: { clientWidth: 1440 },
          querySelector: (s: string) => {
            if (s === '.logo') return logo;
            if (s === 'link[rel=canonical]') return canonical;
            if (s === '.crumb') return crumbNav;
            return null;
          },
          querySelectorAll: (s: string) => {
            if (s === '[data-search]') return [searchForm];
            if (s === '[data-ask]') return [askBtn];
            return [];
          },
          getElementById: () => null,
          createElement: (tag: string) => makeNode(tag),
          addEventListener: (type: string, fn: (event?: unknown) => void) => {
            docListeners.set(type, [...(docListeners.get(type) ?? []), fn]);
          },
        },
        HTMLElement: { prototype: {} },
        Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
        NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
        URL,
        URLSearchParams,
        crypto,
        performance: { now: () => nowClock },
        location: { hostname, origin: `https://${hostname}`, href: `https://${hostname}${pathname}${searchQuery}`, pathname, search: searchQuery, hash: '' },
        navigator: {
          clipboard: { writeText: async () => {} },
          sendBeacon: (url: string, data: string) => {
            sent.push({ url, raw: data, payload: JSON.parse(data) as Record<string, unknown> });
            return true;
          },
        },
        history: { replaceState() {} },
        matchMedia: () => ({ matches: false }),
        requestAnimationFrame: () => {},
        fetch: async (url: string) => {
          nowClock += 40;
          const payload = url.endsWith('lawmakers.json') ? lawmakersJson
            : url.endsWith('committees.json') ? committeesJson
            : url.endsWith('bills.json') ? billsJson
            : url.endsWith('hearings.json') ? hearingsJson
            : votesJson;
          const body = JSON.stringify(payload);
          return { ok: true, status: 200, headers: { get: (h: string) => (h === 'content-length' ? String(body.length) : null) }, json: async () => payload };
        },
        setTimeout: (fn: () => void) => { const id = nextTimerId++; timers.set(id, fn); return id; },
        clearTimeout: (id: number) => { timers.delete(id); },
      });

      const tick = async () => { await new Promise((resolve) => setImmediate(resolve)); };
      await tick();

      // Type a query, fire the 200ms debounce, then click the 1st result BEFORE 1500ms settle.
      searchInput.value = 'lending';
      searchInput.dispatch('input');
      for (const fn of [...timers.values()]) { timers.clear(); fn(); }
      await tick();
      nowClock += 250;
      const ul = hitsDiv.children.find((n) => n.tag === 'section')?.children.find((n) => n.tag === 'ul');
      assert.ok(ul && ul.children.length > 0, 'expected search hit list');
      const firstLink = ul.children[0]!.children.find((n) => n.tag === 'a')!;
      hitsDiv.dispatch('click', { target: firstLink });

      // Click Ask AI, copy prompt, click .cite, and click an outbound Congress.gov + YouTube link.
      askBtn.dispatch('click');
      const dialog = askMain.children.find((n) => n.tag === 'dialog')!;
      const copyBtn = dialog.children.flatMap((n) => n.children).find((n) => n.textContent === 'Copy the message')!;
      copyBtn.dispatch('click');
      await tick();

      const citeBtn = crumbNav.children.find((n) => n.className === 'cite');
      if (citeBtn) { citeBtn.dispatch('click'); await tick(); }

      const outOfficial = makeNode('a', { href: 'https://www.congress.gov/bill/119th-congress/house-bill/7866', textContent: 'Official record' });
      const outVideo = makeNode('a', { href: 'https://www.youtube.com/watch?v=123', textContent: 'Watch the recording' });
      const outCross = makeNode('a', { href: 'https://vote.civictechdc.org/', textContent: 'Data and Democracy' });
      for (const el of [outOfficial, outVideo, outCross]) {
        for (const fn of docListeners.get('click') ?? []) fn({ target: el });
      }
      return sent;
    };

    // Localhost / 127.0.0.1 emits ZERO beacons across the entire interaction flow.
    const localBeacons = await runBundle('127.0.0.1', '/search/');
    assert.equal(localBeacons.length, 0);

    // Production host emits view_open, cold data_perf, flushed search + correlated result_click, ask_ai_open, copy_citation, and outbound actions.
    const prodBeacons = await runBundle('congress.govdataatlas.com', '/bills/119/hr7866/');
    const events = prodBeacons.map((b) => b.payload);
    assert.ok(events.every((e) => typeof e.event === 'string'));
    assert.ok(prodBeacons.every((b) => b.url === 'https://govdataatlas.com/api/e' && typeof b.raw === 'string' && Buffer.byteLength(b.raw) <= 4096));

    const viewOpen = events.find((e) => e.event === 'view_open');
    assert.deepEqual(viewOpen, {
      event: 'view_open',
      surface: 'bill',
      route_template: '/bills/:congress/:id',
      item_id: '119/hr7866',
      referrer_kind: 'cross_site',
      status: 'ok',
    });

    const dataPerf = events.find((e) => e.event === 'data_perf');
    assert.ok(dataPerf, 'expected cold search data_perf');
    assert.equal(dataPerf.engine_path, 'static-index');
    assert.ok((dataPerf.bytes as number) > 0);

    const searchEv = events.find((e) => e.event === 'search');
    const clickEv = events.find((e) => e.event === 'result_click');
    assert.ok(searchEv && clickEv, 'expected flushed search and result_click');
    assert.equal(searchEv.query_norm, 'lending');
    assert.equal(searchEv.filters, 'congress=119');
    assert.equal(clickEv.search_id, searchEv.search_id);
    assert.equal(clickEv.rank, 1);
    assert.equal(clickEv.latency_ms, 250);

    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'ask_ai_open' && e.item_id === 'bill'));
    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'copy_citation' && e.surface === 'ask_ai'));
    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'copy_citation' && e.surface === 'bill'));
    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'outbound_source' && e.item_id === 'www.congress.gov'));
    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'play_video' && e.item_id === 'www.youtube.com'));
    assert.ok(events.some((e) => e.event === 'action' && e.action_name === 'cross_site' && e.item_id === 'vote.civictechdc.org'));

    // Test [data-list] anti-storm (empty initial load -> 0 search beacons) + [data-rows] rank click + fetch error -> client_error.
    const listSent: Record<string, unknown>[] = [];
    const listInput = makeNode('input');
    const listSelect = makeNode('select', { value: '', options: [{ value: '', textContent: 'All' }, { value: 'law', textContent: 'Law' }] });
    const listForm = makeNode('form', {
      dataset: { list: 'bills', congress: '119' },
      querySelector: (s: string) => (s === 'input' ? listInput : s === 'select' ? listSelect : null),
    });
    const listCount = makeNode('p');
    const listRows = makeNode('ul');
    const listNext = makeNode('button');
    const billsJson = JSON.parse(readFileSync(join(out, 'data/119/bills.json'), 'utf8')) as unknown[];
    let listClock = 1000;
    const listTimers = new Map<number, () => void>();
    let listTimerId = 1;
    let failNextFetch = false;

    runInNewContext(`'use strict';\n${bundle}`, {
      document: {
        title: 'Bills | GovData Atlas Congress',
        referrer: '',
        documentElement: { clientWidth: 1440 },
        querySelector: (s: string) => {
          if (s === '.logo') return makeNode('a', { href: '/' });
          if (s === '[data-count]') return listCount;
          if (s === '[data-rows]') return listRows;
          if (s === '[data-next]') return listNext;
          return null;
        },
        querySelectorAll: (s: string) => (s === '[data-list]' ? [listForm] : []),
        getElementById: () => null,
        createElement: (tag: string) => makeNode(tag),
        addEventListener() {},
      },
      HTMLElement: { prototype: {} },
      Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
      NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
      URL,
      URLSearchParams,
      crypto,
      performance: { now: () => listClock },
      location: { hostname: 'congress.govdataatlas.com', origin: 'https://congress.govdataatlas.com', href: 'https://congress.govdataatlas.com/bills/', pathname: '/bills/', search: '', hash: '' },
      navigator: { sendBeacon: (_u: string, d: string) => { listSent.push(JSON.parse(d) as Record<string, unknown>); return true; } },
      history: { replaceState() {} },
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: () => {},
      fetch: async () => {
        listClock += 150;
        if (failNextFetch) return { ok: false, status: 503, headers: { get: () => null }, json: async () => [] };
        return { ok: true, status: 200, headers: { get: () => '2048' }, json: async () => billsJson };
      },
      setTimeout: (fn: () => void) => { const id = listTimerId++; listTimers.set(id, fn); return id; },
      clearTimeout: (id: number) => { listTimers.delete(id); },
    });

    await new Promise((r) => setImmediate(r));
    // Initial empty "" load must emit view_open + slow cold data_perf (>=100ms), and ZERO search events!
    assert.equal(listSent.filter((e) => e.event === 'search').length, 0);
    assert.equal(listSent.filter((e) => e.event === 'data_perf').length, 1);

    // Type a query on [data-list], fire debounce, then click row #1 before 1500ms settle.
    listInput.value = 'lending';
    listInput.dispatch('input');
    for (const fn of [...listTimers.values()]) { listTimers.clear(); fn(); }
    await new Promise((r) => setImmediate(r));
    assert.equal(listSent.filter((e) => e.event === 'search').length, 0);
    listClock += 120;
    const rowLink = listRows.children[0]!.children.find((n) => n.tag === 'a')!;
    listRows.dispatch('click', { target: rowLink });
    const listSearch = listSent.find((e) => e.event === 'search');
    const listClick = listSent.find((e) => e.event === 'result_click');
    assert.ok(listSearch && listClick);
    assert.equal(listSearch.surface, 'bills_list');
    assert.equal(listSearch.query_norm, 'lending');
    assert.equal(listClick.search_id, listSearch.search_id);
    assert.equal(listClick.rank, 1);
    assert.equal(listClick.result_kind, 'bill');

    // Test [data-lawmakers] ZIP/state lookup scrubs 5-digit ZIP to zip:<3>xx and reports fetch failure via client_error.
    const lmSent: Record<string, unknown>[] = [];
    const lmInput = makeNode('input');
    const lmState = makeNode('select', { value: '', options: [{ value: '', textContent: 'All' }, { value: 'AK', textContent: 'Alaska' }, { value: 'OH', textContent: 'Ohio' }] });
    const lmChamber = makeNode('select', { value: '', options: [{ value: '', textContent: 'Both' }, { value: 'House', textContent: 'House' }] });
    const lmFinder = makeNode('form', { dataset: { next: '2027', house: 'https://www.house.gov/' } });
    const lmCount = makeNode('p', { textContent: '2 lawmakers in office.' });
    const lmEveryone = makeNode('button');
    const lmSplit = makeNode('span');
    const lmList = makeNode('ul');
    const liAk = makeNode('li', { dataset: { place: 'AK', chamber: 'Senate' } });
    liAk.append(makeNode('a', { href: '/lawmakers/S000033/', textContent: 'Lisa Murkowski' }));
    const liOh = makeNode('li', { dataset: { place: 'OH', chamber: 'House', district: '8' } });
    liOh.append(makeNode('a', { href: '/lawmakers/D000626/', textContent: 'Warren Davidson' }));
    lmList.append(liAk, liOh);

    failNextFetch = false;
    runInNewContext(`'use strict';\n${bundle}`, {
      document: {
        title: 'Find your lawmakers | GovData Atlas Congress',
        referrer: '',
        documentElement: { clientWidth: 1440 },
        querySelector: (s: string) => {
          if (s === '.logo') return makeNode('a', { href: '/' });
          if (s === '[data-lawmakers]') return lmFinder;
          if (s === '[data-count]') return lmCount;
          if (s === '[data-everyone]') return lmEveryone;
          if (s === '[data-split]') return lmSplit;
          return null;
        },
        querySelectorAll: (s: string) => (s === '[data-people] li' ? [liAk, liOh] : []),
        getElementById: (id: string) => (id === 'find' ? lmInput : id === 'state' ? lmState : id === 'chamber' ? lmChamber : null),
        createElement: (tag: string) => makeNode(tag),
        addEventListener() {},
      },
      HTMLElement: { prototype: {} },
      Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
      NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
      URL,
      URLSearchParams,
      crypto,
      performance: { now: () => 2000 },
      location: { hostname: 'congress.govdataatlas.com', origin: 'https://congress.govdataatlas.com', href: 'https://congress.govdataatlas.com/lawmakers/?q=99501', pathname: '/lawmakers/', search: '?q=99501', hash: '' },
      navigator: { sendBeacon: (_u: string, d: string) => { lmSent.push(JSON.parse(d) as Record<string, unknown>); return true; } },
      history: { replaceState() {} },
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: () => {},
      fetch: async () => {
        if (failNextFetch) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
        return { ok: true, status: 200, headers: { get: () => '128' }, json: async () => ({ '99501': { now: [['AK', 0, 100]] }, '99502': { now: [['AK', 0, 100]] } }) };
      },
      setTimeout,
      clearTimeout,
    });

    await new Promise((r) => setImmediate(r));
    const zipAction = lmSent.find((e) => e.event === 'action' && e.action_name === 'lawmaker_lookup');
    assert.ok(zipAction, 'expected zip lawmaker_lookup action');
    assert.equal(zipAction.engine_path, 'zip-lookup');
    assert.equal(zipAction.item_id, 'zip:995xx');
    assert.equal(zipAction.result_count, 1);
    assert.equal(zipAction.status, 'ok');
    assert.doesNotMatch(JSON.stringify(lmSent), /99501/);

    // ZIP whose parts exist in JSON but match 0 serving lawmakers (e.g., vacant/filtered seat) reports status 'zero' matching result_count 0.
    lmChamber.value = 'House';
    lmInput.value = '99502';
    lmFinder.dispatch('input', { target: lmInput });
    await new Promise((r) => setImmediate(r));
    const zeroZipAction = lmSent.find((e) => e.event === 'action' && e.action_name === 'lawmaker_lookup' && e.result_count === 0);
    assert.ok(zeroZipAction, 'expected zero-result zip lawmaker_lookup action');
    assert.equal(zeroZipAction.engine_path, 'zip-lookup');
    assert.equal(zeroZipAction.status, 'zero');
    lmChamber.value = '';

    // State change emits state code as item_id with engine_path 'static-index'.
    lmState.value = 'OH';
    lmFinder.dispatch('input', { target: lmState });
    const stateAction = lmSent.find((e) => e.event === 'action' && e.action_name === 'lawmaker_lookup' && e.item_id === 'OH');
    assert.ok(stateAction, 'expected state lawmaker_lookup action');
    assert.equal(stateAction.engine_path, 'static-index');
    assert.equal(stateAction.status, 'ok');

    // Fetch error emits client_error with HTTP 503.
    failNextFetch = true;
    lmInput.value = '20001';
    lmFinder.dispatch('input', { target: lmInput });
    await new Promise((r) => setImmediate(r));
    const zipErr = lmSent.find((e) => e.event === 'client_error');
    assert.ok(zipErr, 'expected client_error on ZIP fetch failure');
    assert.equal(zipErr.http_status, 503);
    assert.equal(zipErr.item_id, 'zip:200xx');
    assert.doesNotMatch(JSON.stringify(lmSent), /20001/);

    // 404 page served at a PII-bearing URL detects canonical /404.html and emits /404 with empty item_id.
    const notFoundSent: Record<string, unknown>[] = [];
    runInNewContext(`'use strict';\n${bundle}`, {
      document: {
        title: 'Page not found | GovData Atlas Congress',
        referrer: '',
        documentElement: { clientWidth: 1440 },
        querySelector: (s: string) => {
          if (s === '.logo') return makeNode('a', { href: '/' });
          if (s === 'link[rel=canonical]') return makeNode('link', { href: 'https://congress.govdataatlas.com/404.html' });
          return null;
        },
        querySelectorAll: () => [],
        getElementById: () => null,
        createElement: (tag: string) => makeNode(tag),
        addEventListener() {},
      },
      HTMLElement: { prototype: {} },
      Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
      NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
      URL,
      URLSearchParams,
      crypto,
      performance: { now: () => 3000 },
      location: { hostname: 'congress.govdataatlas.com', origin: 'https://congress.govdataatlas.com', href: 'https://congress.govdataatlas.com/lawmakers/alice@example.com/', pathname: '/lawmakers/alice@example.com/', search: '', hash: '' },
      navigator: { sendBeacon: (_u: string, d: string) => { notFoundSent.push(JSON.parse(d) as Record<string, unknown>); return true; } },
      history: { replaceState() {} },
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: () => {},
      fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => [] }),
      setTimeout,
      clearTimeout,
    });
    assert.deepEqual(notFoundSent, [{
      event: 'view_open',
      surface: 'not_found',
      route_template: '/404',
      referrer_kind: 'direct',
      status: 'ok',
    }]);
    assert.doesNotMatch(JSON.stringify(notFoundSent), /alice@example\.com/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
