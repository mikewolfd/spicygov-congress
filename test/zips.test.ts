import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZips, zipGroups, type ZipRow } from '../src/zips.ts';

const row = (zip5: string, state: string, now: string, next = now): ZipRow => ({ zip5, state, districts_119: now, districts_120: next });

test('a ZIP code reaches the districts of this Congress, and says when the largest part moves', () => {
  const groups = zipGroups([row('78701', 'TX', '4837:0.6 4810:0.4', '4810:0.84 4837:0.16'), row('78702', 'TX', '4835:1', '4835:0.9 4837:0.1'), row('48104', 'MI', '2606:1')], 119);
  assert.deepEqual(groups.get('787'), {
    78701: { now: [['TX', 37, 60], ['TX', 10, 40]], next: [['TX', 10, 84], ['TX', 37, 16]] },
    78702: { now: [['TX', 35, 100]] },
  });
  assert.deepEqual(zipGroups([row('78701', 'TX', '4837:1', '4810:1')], 120).get('787'), { 78701: { now: [['TX', 10, 100]] } });
});
test('a place with one seat needs no district, and an unknown district is never guessed', () => {
  const groups = zipGroups([row('99501', 'AK', '0200:1'), row('20001', 'DC', '1198:1'), row('00901', 'PR', ''), row('00501', 'NY', '')], 119);
  assert.deepEqual([groups.get('995'), groups.get('200'), groups.get('009'), groups.get('005')], [
    { 99501: { now: [['AK', 0, 100]] } }, { 20001: { now: [['DC', 0, 100]] } }, { '00901': { now: [['PR', 0, 100]] } }, { '00501': { now: [['NY', null, 100]] } },
  ]);
});
test('the table covers this Congress and the next, and lacks a later one rather than guessing', () => {
  const rows = readZips();
  assert.ok(rows.length > 39_000);
  for (const congress of [119, 120]) assert.ok(zipGroups(rows, congress).size > 850, String(congress));
  assert.equal(zipGroups(rows, 121).size, 0);
});
