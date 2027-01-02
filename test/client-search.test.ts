import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { IndexRow } from '../src/pages/lists.ts';
import { dc } from './dc-fixtures.ts';

// SiteWriter concatenates these scripts. Use a classic function like the preview
// so a later block-scoped function in ask.js cannot silently break the loader.
const client = new URL('../src/client.js', import.meta.url);
const code = [new URL('../src/search.js', import.meta.url), client, new URL('../src/ask.js', import.meta.url)]
  .map(file => readFileSync(file, 'utf8').replace(/^export /gm, '')).join('\n');
const congresses = ['119', '118', '117', '116'];
type Result = { found: { row: IndexRow }[][]; extra?: number };
type Api = {
  load: (kind: string, scope: string[], keys: string[]) => Promise<unknown>;
  lookup: (groups: unknown[], text: string) => Result;
};

const bill = (id: string, title: string, rest = '', congress = '119'): IndexRow =>
  ['bills/' + congress + '/' + id + '/', title, 'In committee', '', 'committee', id + ' ' + rest];

function browser(data: Record<string, IndexRow[]>, query = '') {
  const requests: string[] = [];
  const links: string[] = [];
  const scope = { value: '119', options: [...congresses, 'all'].map(value => ({ value })), addEventListener() {} };
  const input = { value: '', addEventListener() {} };
  class Element {
    children: (Element | string)[] = [];
    append(...nodes: (Element | string)[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: (Element | string)[]) { this.children = nodes; }
    setAttribute() {}
    get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
    set textContent(t: string) { this.children = [t]; }
    set href(path: string) { links.push(path); }
  }
  const box = new Element();
  const form = {
    dataset: { search: 'all', congress: '119' },
    parentElement: { querySelector: () => box },
    querySelector: (s: string) => s === 'input' ? input : scope,
    addEventListener() {},
  };
  const api: Api = runInNewContext('(function(){\n' + code + '\nreturn {load,lookup}\n})()', {
    URLSearchParams, location: { search: query },
    document: {
      querySelector: (s: string) => s === '.logo' ? { getAttribute: () => '/' } : null,
      querySelectorAll: (s: string) => query && s === '[data-search]' ? [form] : [],
      createElement: () => new Element(),
    },
    fetch: async (path: string) => {
      requests.push(path);
      return { ok: true, json: () => data[path.slice('/data/'.length, -5)] ?? [] };
    },
  });
  return { api, requests, links, box, scope };
}

async function searcher(bills: IndexRow[], hearings: IndexRow[] = [], votes: IndexRow[] = []) {
  const data: Record<string, IndexRow[]> = { '119/hearings': hearings, '119/votes': votes };
  for (const row of bills) (data[row[0].split('/')[1] + '/bills'] ??= []).push(row);
  const { api } = browser(data);
  const groups = await Promise.all(['bills', 'hearings', 'votes'].map(kind => api.load(kind, congresses, [])));
  return (q: string) => {
    const { found, extra } = api.lookup(groups, q);
    return { paths: Array.from(found, group => Array.from(group, r => r.row[0])), partial: extra ?? 0 };
  };
}

test('all eight bill and resolution types work in prose, without number-prefix or word-substring hits', async () => {
  const types = ['H.R.', 'S.', 'H.J.Res.', 'S.J.Res.', 'H.Con.Res.', 'S.Con.Res.', 'H.Res.', 'S.Res.'];
  const ids = types.map(type => type.replaceAll('.', '').toLowerCase() + '8070');
  const rows = ids.map(id => bill(id, 'Budget authorization'));
  const vote: IndexRow = ['bills/119/hr8070/#vote-23', 'Pass it (H.R. 8070)', 'House vote', '', 'House', ''];
  const find = await searcher([...rows, bill('hr80701', 'Budget'), bill('hr9', 'NDAA Title IV')], [], [vote]);
  for (const [i, type] of types.entries()) {
    const q = 'debate (' + type + ' 8070) amendments';
    assert.deepEqual(find(q).paths[0], [rows[i]![0]], q);
  }
  const result = find('H.R. 8070 NDAA Title IV');
  assert.deepEqual(result.paths[0], [rows[0]![0], 'bills/119/hr9/']);
  assert.deepEqual(result.paths[2], [vote[0]]);
  assert.deepEqual(find('H.Res. 8070 / S.J.Res. 8070').paths[0]?.sort(), [rows[6]![0], rows[3]![0]]);
  assert.deepEqual(find('xHR8070y').paths[0], []);
  assert.deepEqual(find('context HR8070 118th Congress').paths[0], []);
});

test('when Congresses reuse a number, prefer the bill matching the context and respect explicit scope', async () => {
  const rows = [
    bill('hr8070', 'Child Suicide Prevention Act'),
    bill('hr8070', 'Servicemember Quality of Life Improvement and National Defense Authorization Act for Fiscal Year 2025', '', '118'),
    bill('hr8070', 'Transparent Leadership Act of 2022', '', '117'),
  ];
  const find = await searcher(rows);
  assert.equal(find('H.R. 8070 NDAA Title IV').paths[0]![0], rows[1]![0]);
  assert.deepEqual(find('NDAA (H.R. 8070, 117th Congress) Title IV').paths[0], [rows[2]![0]]);
});

test('full title beats metadata, partial matches follow, and IDF changes with document frequency', async () => {
  const rows = [bill('hr1', 'Housing rent'), bill('hr2', 'Housing voucher'),
    bill('hr3', 'Housing', 'rent voucher'), bill('hr4', 'Housing Rent Vouchers')];
  for (const common of ['rent', 'voucher']) {
    const find = await searcher([...rows, bill('s1', common + ' ' + common)]);
    const { paths, partial } = find('What are the housing, rent — vouchers?');
    assert.deepEqual(paths[0], [rows[3]![0], rows[2]![0], ...rows.slice(0, 2)
      .sort((a, b) => Number(a[1].includes(common)) - Number(b[1].includes(common))).map(r => r[0])]);
    assert.equal(partial, 2);
  }
});

test('ten full matches across kinds disable fallback, nine allow it', async () => {
  const rows = Array.from({ length: 9 }, (_, i) => bill('s' + (i + 1), 'Public transit funding'));
  const partial = bill('hr2', 'Public transit');
  const q = 'public transit funding';
  assert.equal((await searcher([...rows, partial]))(q).partial, 1);
  const find = await searcher([...rows, partial], [['hearings/1/', q, '', '', '', '']]);
  assert.equal(find(q).partial, 0);
  assert.equal(find(q).paths[0]!.length, 9);
});

test('only distinct content words count, with a two-word minimum and 35% floor', async () => {
  const find = await searcher([bill('hr1', 'Tax credits'), bill('hr2', 'Tax relief credits'), bill('hr3', 'Tax tax tax')]);
  assert.deepEqual(find('tax tax credits funding policy change').paths[0], ['bills/119/hr1/', 'bills/119/hr2/']);
  assert.deepEqual(find('tax credits relief funding policy change').paths[0], ['bills/119/hr2/']);
  assert.deepEqual(find('tax tax programs').paths[0], []);
  assert.deepEqual(find('tax programs').paths[0], []);
});

test('Unicode word boundaries, accents, stop words and plurals work together', async () => {
  const find = await searcher([bill('hr1', 'Café — 東京 / trade policy')]);
  assert.deepEqual(find('what are the 東京・CAFE trade policies?').paths[0], ['bills/119/hr1/']);
  assert.equal(find('what are the 東京・CAFE trade policies?').partial, 0);
  assert.deepEqual(find('trade policies').paths[0], ['bills/119/hr1/']);
  assert.deepEqual(find('what is the trade policy').paths[0], ['bills/119/hr1/']);
});

test('30 DC policy searches rank the intended record first at least 22 times, gibberish finds nothing', async t => {
  const bills: IndexRow[] = [], hearings: IndexRow[] = [];
  for (const [, path, title] of dc) {
    if (path.startsWith('bills/')) bills.push(bill(path.split('/')[2]!, title, '', path.split('/')[1]));
    else hearings.push([path, title, '', '', 'Hearing', '']);
  }
  const find = await searcher(bills, hearings);
  const misses = dc.filter(([q, path]) => find(q).paths[path.startsWith('bills/') ? 0 : 1]![0] !== path);
  assert.equal(dc.length, 30);
  t.diagnostic((dc.length - misses.length) + '/30 first in the expected section');
  assert.ok(dc.length - misses.length >= 22, JSON.stringify(misses));
  for (const q of ['zzqxfy rhexglit qrmvxp', 'xqzfqz', 'zzxq wwpq']) assert.deepEqual(find(q).paths.flat(), []);
});

test('congress=all and in=all select the same five indexes and show the same partial-match notice', async () => {
  const data = Object.fromEntries(congresses.map(c => [c + '/bills', [bill('hr51', 'Washington, D.C. Admission Act', '', c)]]));
  async function visit(params: string, q = 'DC admission statehood') {
    const { requests, box, links, scope } = browser(data, '?q=' + encodeURIComponent(q) + '&' + params);
    await new Promise(resolve => setImmediate(resolve));
    return { requests, links, text: box.textContent, selected: scope.value };
  }
  const canonical = await visit('in=all');
  assert.deepEqual(await visit('congress=all'), canonical);
  assert.equal(canonical.selected, 'all');
  assert.equal(new Set(canonical.requests).size, 14);
  assert.deepEqual(canonical.links, congresses.map(c => '/bills/' + c + '/hr51/'));
  assert.match(canonical.text, /partial matches.*2 of 3/i);
  assert.deepEqual((await visit('in=117&congress=all')).links, ['/bills/117/hr51/']);
  assert.deepEqual((await visit('congress=bogus')).links, ['/bills/119/hr51/']);
  assert.doesNotMatch((await visit('congress=all', 'Washington DC admission')).text, /partial/i);
  const empty = await visit('congress=all', 'zzqxfy rhexglit qrmvxp');
  assert.match(empty.text, /Nothing matches/);
  assert.doesNotMatch(empty.text, /partial/i);
});

test('the uncompressed client stays below 22 KB', () => {
  assert.ok(statSync(client).size < 22_000);
});

test('short searches keep literal -ies words even when a similar singular title exists', async () => {
  const queries = ['families', 'American families', 'endangered species', 'world series', 'securities',
    'housing subsidies', 'federal agencies', 'rural counties', 'energy utilities', 'ties', 'lies'];
  const rows = queries.map((title, i) => bill('hr' + (i + 1), title));
  const find = await searcher([bill('s1', 'Homeland Security'), bill('s2', 'American Family'), ...rows]);
  for (const [i, query] of queries.entries()) {
    const hits = find(query).paths[0]!;
    assert.equal(hits[0], rows[i]![0], query);
    assert.ok(!hits.some(path => path.startsWith('bills/119/s')), query);
  }
});

test('a name or acronym remains searchable when every word would otherwise be dropped', async () => {
  const { api } = browser({
    lawmakers: [['lawmakers/C001075/', 'Bill Cassidy', 'Senator', '', '', '']],
    '119/bills': [bill('hr1', 'WHO Funding Act'), bill('hr2', 'IT Modernization Act')],
  });
  const groups = await Promise.all(['lawmakers', 'bills'].map(k => api.load(k, ['119'], [])));
  for (const [q, expected] of [['Bill', 'Bill Cassidy'], ['WHO', 'WHO Funding Act'], ['IT', 'IT Modernization Act']] as const) {
    const { found } = api.lookup(groups, q);
    assert.ok(found.flat().some(r => r.row[1] === expected), q);
  }
});

test('search renders an immediate loading state while fetching JSON and wraps bill numbers in .nw spans', async () => {
  const pending: (() => void)[] = [];
  const scope = { value: '119', options: [...congresses, 'all'].map(value => ({ value })), addEventListener() {} };
  const input = { value: '', addEventListener() {} };
  class Node {
    tag: string;
    className = '';
    attrs: Record<string, string> = {};
    children: (Node | string)[] = [];
    constructor(tag: string) { this.tag = tag; }
    append(...nodes: (Node | string)[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: (Node | string)[]) { this.children = nodes; }
    setAttribute(k: string, v: string) { this.attrs[k] = v; }
    get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
    set textContent(t: string) { this.children = [t]; }
  }
  const box = new Node('div');
  const form = {
    dataset: { search: 'all', congress: '119' },
    parentElement: { querySelector: () => box },
    querySelector: (s: string) => s === 'input' ? input : scope,
    addEventListener() {},
  };
  const craRow: IndexRow = ['bills/119/sjres197/', 'Providing for congressional disapproval under chapter 8 of title 5', 'In committee. S.J.Res. 197', '2026-03-12', 'committee', 'sjres197'];
  const data: Record<string, IndexRow[]> = { '119/bills': [craRow], '119/hearings': [], '119/votes': [], lawmakers: [] };
  runInNewContext('(function(){\n' + code + '\n})()', {
    URLSearchParams, location: { search: '?q=disapproval&in=119' },
    document: {
      querySelector: (s: string) => s === '.logo' ? { getAttribute: () => '/' } : null,
      querySelectorAll: (s: string) => s === '[data-search]' ? [form] : [],
      createElement: (tag: string) => new Node(tag),
    },
    fetch: (path: string) => new Promise(resolve => {
      pending.push(() => resolve({ ok: true, json: async () => data[path.slice('/data/'.length, -5)] ?? [] }));
    }),
  });
  // Before any fetch resolves, users immediately see the loading message instead of a blank screen.
  assert.match(box.textContent, /Searching bills, hearings, and votes…/);
  assert.equal(box.attrs['aria-busy'], 'true');
  for (const done of pending) done();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(box.attrs['aria-busy'], 'false');
  assert.doesNotMatch(box.textContent, /Searching bills, hearings, and votes…/);
  const collectNw = (node: Node | string): string[] => {
    if (typeof node === 'string') return [];
    const own = node.className === 'nw' ? [node.textContent] : [];
    return [...own, ...node.children.flatMap(collectNw)];
  };
  assert.deepEqual(collectNw(box), ['S.J.Res. 197']);
});

test('search includes committees and links directly to committee detail pages', async () => {
  const data: Record<string, IndexRow[]> = {
    committees: [['committees/house-financial-services/', 'House Financial Services Committee', 'House committee. 2 hearings.', '2026-09-02', 'House', 'Financial Services Committee hsba00 House']],
    '119/bills': [], '119/hearings': [], '119/votes': [], lawmakers: [],
  };
  const { links, box } = browser(data, '?q=financial+services&in=119');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(links.includes('/committees/house-financial-services/'), JSON.stringify(links));
  assert.match(box.textContent, /Committees/);
  assert.match(box.textContent, /House Financial Services Committee/);
});
