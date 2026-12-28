import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkBudget, formatBreakdown, MOST_BYTES, WARN_BYTES } from '../src/budget.ts';
import { SiteWriter } from '../src/write.ts';
import { earlier, records } from './records.ts';

const sample = {
  byType: { 'hearings/': 128_000_000, 'bills/': 708_000_000, 'lawmakers/': 26_000_000, 'assets/': 300_000 },
  byCongress: { '118': 200_000_000, '119': 250_000_000, shared: 412_300_000 },
};

test('budget defaults match the GitHub Pages 1 GB limit and 85% early warning', () => {
  assert.equal(MOST_BYTES, 1_000_000_000);
  assert.equal(WARN_BYTES, 850_000_000);
});

test('below WARN_BYTES returns ok with headroom and sorted breakdown', () => {
  const result = checkBudget(850_000_000, sample);
  assert.equal(result.level, 'ok');
  assert.equal(result.headroom, 150_000_000);
  assert.equal(result.message, undefined);
  assert.match(result.breakdown, /^by type: bills\/ 708\.0 MB \(83\.3%\), hearings\/ 128\.0 MB/);
  assert.match(result.breakdown, /\nby Congress: shared 412\.3 MB \(48\.5%\), 119 250\.0 MB \(29\.4%\), 118 200\.0 MB \(23\.5%\)$/);
});

test('between WARN_BYTES and MOST_BYTES returns non-fatal warn with headroom and largest bucket', () => {
  const result = checkBudget(907_000_000, sample);
  assert.equal(result.level, 'warn');
  assert.equal(result.headroom, 93_000_000);
  assert.match(result.message!, /^Warning: site is 907\.0 MB \(90\.7% of 1000\.0 MB limit; 93\.0 MB headroom remaining\)\. Largest: bills\/ 708\.0 MB \(78\.1%\)\./);
  assert.match(result.message!, /by type: bills\/ 708\.0 MB/);
  assert.match(result.message!, /by Congress: shared 412\.3 MB/);
});

test('at MOST_BYTES warns rather than failing, and above MOST_BYTES fails naming largest bucket', () => {
  assert.equal(checkBudget(MOST_BYTES, sample).level, 'warn');
  const over = checkBudget(1_020_000_000, sample);
  assert.equal(over.level, 'over');
  assert.equal(over.headroom, -20_000_000);
  assert.match(over.message!, /^The site is larger than GitHub Pages allows: 1020\.0 MB exceeds 1000\.0 MB limit by 20\.0 MB\. Largest: bills\/ 708\.0 MB \(69\.4%\)\./);
  assert.match(over.message!, /by type: bills\/ 708\.0 MB/);
  assert.match(over.message!, /by Congress: shared 412\.3 MB/);
});

test('custom thresholds work and empty breakdown formats cleanly', () => {
  assert.equal(checkBudget(90, { byType: { 'bills/': 90 }, byCongress: { '120': 90 } }, { warnBytes: 80, mostBytes: 100 }).level, 'warn');
  assert.equal(checkBudget(101, { byType: { 'bills/': 101 }, byCongress: { '120': 101 } }, { warnBytes: 80, mostBytes: 100 }).level, 'over');
  assert.equal(formatBreakdown(0, { byType: {}, byCongress: {} }), 'by type: none\nby Congress: none');
});

test('SiteWriter byte breakdown sums exactly to total bytes across page types and Congresses', () => {
  const out = mkdtempSync(join(tmpdir(), 'congress-budget-'));
  const writer = new SiteWriter({ out, congresses: [118, 119] });
  writer.add(earlier);
  writer.add(records);
  const { byType, byCongress } = writer.breakdown();
  const sum = (counts: Readonly<Record<string, number>>): number => Object.values(counts).reduce((a, b) => a + b, 0);
  assert.equal(sum(byType), writer.bytes);
  assert.equal(sum(byCongress), writer.bytes);
  for (const key of ['bills/', 'hearings/', 'lawmakers/', 'topics/', 'votes/', 'findings/', 'data/', 'assets/', 'sitemaps', 'other']) {
    assert.ok((byType[key] ?? 0) > 0, `expected bytes in bucket ${key}`);
  }
  for (const key of ['118', '119', 'shared']) {
    assert.ok((byCongress[key] ?? 0) > 0, `expected bytes in Congress bucket ${key}`);
  }
});
