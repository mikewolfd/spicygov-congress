import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Records } from '../src/model.ts';
import { allTopics, slugOf, TOPICS, topicNamed } from '../src/topics.ts';
import { viewOf } from '../src/view.ts';
import { SiteWriter } from '../src/write.ts';
import { defense, earlier, files, hearing, lending, nasa, records, votes } from './records.ts';

const MONEY = 'Finance and Financial Sector';
/** The veto override joins the lending bill's topic, a bill was voted down in committee, and one has no topic. */
const down = { ...lending, id: '119-hr-9', number: 9, actions: [{ date: '2026-05-01', text: 'Motion to report measure defeated by the Yeas and Nays: 10 - 20.' }], lobbying: { groups: 0, list: [] } };
const current: Records = { ...records, bills: [lending, down, { ...files, policyArea: MONEY }, nasa, { ...defense, policyArea: 'A label Congress dropped' }], hearings: [hearing, { ...hearing, id: '1', status: 'Postponed' }, { ...hearing, id: '2', billIds: [lending.id, nasa.id], witnesses: [] }] };
const money = allTopics(viewOf(current)).find((t) => t.topic.name === MONEY)!;

const out = mkdtempSync(join(tmpdir(), 'topics-'));
const writer = new SiteWriter({ out, base: '/x/', congresses: [118, 119] });
writer.add(earlier);
writer.add(current);
const read = (path: string): string => readFileSync(join(out, path), 'utf8');

test('there are 32 topics, each with its own address, and every pointer names one of them', () => {
  assert.equal(TOPICS.length, 32);
  assert.equal(new Set(TOPICS.map((t) => t.slug)).size, 32);
  for (const t of TOPICS) for (const [, name] of t.elsewhere) assert.ok(topicNamed(name) && name !== t.name, name);
  assert.equal(slugOf('Arts, Culture, Religion'), 'arts-culture-religion');
});
test('a topic counts only its own bills, meetings that were held, and votes', () => {
  assert.equal(money.bills.length, 3);
  assert.deepEqual([money.passedHouse, money.passedSenate, money.laws], [1, 1, 1]);
  // Out of committee, or voted down there, is not a step in a full chamber.
  assert.deepEqual(money.moved.map((b) => b.id), [files.id]);
  assert.deepEqual(money.meetings.map((m) => [m.hearing.id, m.own, m.all]), [[hearing.id, 1, 1], ['2', 1, 2]]);
  assert.deepEqual(money.votes.map((v) => v.number), votes.filter((v) => v.billId === files.id).map((v) => v.number));
  assert.deepEqual(money.lobbied.map((b) => b.id), [lending.id]);
});
test('a bill links to its topic in its own Congress, and a label outside the list stays plain', () => {
  assert.match(read('bills/119/hr7866/index.html'), /href="\/x\/topics\/finance-and-financial-sector\/"/);
  assert.match(read('bills/118/hr7866/index.html'), /href="\/x\/topics\/finance-and-financial-sector\/118\/"/);
  assert.match(read('bills/119/hr11244/index.html'), /<dd>A label Congress dropped<\/dd>/);
});
test('the topic list holds that topic’s bills, and an empty topic says so', () => {
  const rows = JSON.parse(read('data/119/topics/finance-and-financial-sector.json')) as string[][];
  assert.deepEqual(rows.map((r) => r[0]).sort(), ['bills/119/hr185/', 'bills/119/hr7866/', 'bills/119/hr9/']);
  assert.match(read('topics/animals/index.html'), /No bill in this Congress has this topic yet/);
  assert.match(read('topics/animals/118/index.html'), /No bill in the 118th Congress has this topic\./);
  assert.match(read('topics/index.html'), /2 bills in this Congress have none on record/);
  assert.match(read('sitemap-118.txt'), /topics\/animals\/118\//);
});
test('topic pages and lists promise only what the records hold', () => {
  for (const path of ['topics/index.html', 'topics/animals/index.html', 'topics/finance-and-financial-sector/index.html', 'hearings/index.html']) assert.doesNotMatch(read(path), /who spoke|they spoke for/, path);
  // With no bills, one line says it, and four empty sections don't repeat it.
  assert.doesNotMatch(read('topics/animals/index.html'), /What moved<|What was lobbied on most/);
  assert.match(read('topics/finance-and-financial-sector/index.html'), /What moved<[\s\S]*What was lobbied on most/);
  assert.match(read('bills/index.html'), /<title>Every bill in the 119th Congress \|/);
  assert.match(read('bills/index.html'), /See where each one stands[\s\S]*Newest step first/);
  assert.match(read('votes/118/index.html'), /We have no recorded votes from this Congress\./);
});
