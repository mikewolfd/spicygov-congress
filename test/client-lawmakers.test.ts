import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { record, search } from '../src/search.js';
import { readZips, zipGroups } from '../src/zips.ts';

const script = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
class Element {
  children: (Element | string)[] = [];
  className = '';
  href = '';
  hidden = false;
  value = '';
  dataset: Record<string, string> = {};
  listeners = new Map<string, () => void>();
  append(...items: (Element | string)[]) { this.children.push(...items); }
  replaceChildren(...items: (Element | string)[]) { this.children = items; }
  get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  set textContent(text: string) { this.children = [text]; }
  addEventListener(event: string, fn: () => void) { this.listeners.set(event, fn); }
  querySelector() { return new Element(); }
  querySelectorAll() { return []; }
}

function run(nodes: Record<string, unknown>, json: unknown, query = '', people: Element[] = []) {
  runInNewContext(script, {
    document: {
      querySelector: (s: string) => s === '.logo' ? { getAttribute: () => '/' } : nodes[s] ?? null,
      getElementById: (s: string) => nodes['#' + s],
      querySelectorAll: (s: string) => s === '[data-people] li' ? people : [],
      createElement: () => new Element(),
    },
    fetch: async () => ({ ok: true, json: async () => json }),
    location: { search: query }, URLSearchParams, record, search,
  });
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('loaded ballots keep yes, no and neutral vote icons paired with the correct labels', async () => {
  const cast = new Element(), older = new Element();
  const letters = 'YNGQPMO';
  run({
    '[data-ballots]': Object.assign(new Element(), { dataset: { ballots: 'all' } }),
    '#ballots': { textContent: JSON.stringify({ 119: { House: letters } }) },
    '[data-cast]': cast, '[data-older]': older, '[data-found]': new Element(),
  }, [...letters].map((l, i) => ['2026-12-' + (20 - i), l, '', '', 'Passed', 1, 0, '', 1]));
  older.listeners.get('click')!();
  await flush();
  function icons(node: Element | string): string[][] {
    if (typeof node === 'string') return [];
    const first = node.children[0];
    if (first instanceof Element && first.className.startsWith('sq')) return [[node.textContent, first.className]];
    return node.children.flatMap(icons);
  }
  assert.deepEqual(icons(cast), [
    ['Yes', 'sq y'], ['No', 'sq'], ['Guilty', 'sq y'], ['Not guilty', 'sq'],
    ['Present', 'sq a'], ['Did not vote', 'sq a'], ['Other', 'sq a'],
  ]);
});

const zips = zipGroups(readZips(), 119);
async function lookup(zip: string) {
  const note = new Element();
  const options = [{ value: 'DC', textContent: 'District of Columbia' }, { value: 'OH', textContent: 'Ohio' }];
  const delegate = Object.assign(new Element(), {
    dataset: { place: 'DC', chamber: 'House', district: '' }, parentElement: { prepend() {} },
  });
  run({
    '[data-lawmakers]': Object.assign(new Element(), { dataset: { house: 'https://www.house.gov/', next: '2027' } }),
    '#find': new Element(), '#state': Object.assign(new Element(), { options }), '#chamber': new Element(),
    '[data-count]': note, '[data-split]': new Element(), '[data-everyone]': new Element(),
  }, zips.get(zip.slice(0, 3)) ?? {}, '?q=' + zip, [delegate]);
  await flush();
  return { text: note.textContent, delegate, link: note.children.find(n => n instanceof Element && n.href) };
}

test('a single-seat delegate can have an empty district attribute', async () => {
  const { text, delegate } = await lookup('20001');
  assert.equal(delegate.hidden, false);
  assert.match(text, /the District of Columbia/);
  assert.doesNotMatch(text, /no one|nobody/i);
});

test('a known ZIP outside Congress differs from an unknown ZIP', async () => {
  assert.match((await lookup('96940')).text, /outside the places that send someone to Congress/);
  for (const zip of ['99999', '09001']) assert.match((await lookup(zip)).text, /check the number/i);
});

test('split ZIPs show rounded shares, including parts under 1% and an address lookup', async () => {
  const split = await lookup('45211');
  assert.match(split.text, /61%.*1st District.*39%.*8th District/);
  assert.ok(split.link);
  assert.match((await lookup('43014')).text, /almost all.*12th District.*less than 1%.*4th District/i);
  assert.match((await lookup('43110')).text, /82%.*18%.*less than 1%.*2nd District/i);
});

test('ZIP lookup explains missing district data and identifies the next district when lines change', async () => {
  const boxes = await lookup('43069');
  assert.match(boxes.text, /post office boxes/i);
  assert.ok(boxes.link);
  assert.match((await lookup('43010')).text, /January 2027.*4th District/);
  assert.match((await lookup('43035')).text, /January 2027.*largest part.*12th District/);
});
