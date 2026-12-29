import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billPage } from '../src/pages/bill.ts';
import type { Site } from '../src/pages/layout.ts';
import { researchByBill } from '../src/research.ts';
import { viewOf } from '../src/view.ts';
import { lending, records } from './records.ts';

const listed = (...ids: string[]): object[] => ids.map((id) => {
  const [congress, type, number] = id.split('-');
  return { congress: BigInt(congress!), type: type!.toUpperCase(), number, title: null, url: '' };
});
const report = (report_id: string, title: string, summary: string, ids: string[], published = '2026-03-01', update = published): Record<string, unknown> => ({
  report_id, title, summary, related_materials: listed(...ids), published_date: new Date(`${published}T05:00:00Z`), update_date: new Date(`${update}T05:00:00Z`),
});
const found = (rows: Record<string, unknown>[], congress = 119): Record<string, string[]> =>
  Object.fromEntries([...researchByBill(rows, congress)].map(([id, list]) => [id, list.map((r) => r.url.split('/').at(-1)!)]));
const four = (name: string): string => `<p>${name} does this.</p><p>${name}, ${name} and ${name}.</p>`;

test('a report counts when its title names the bill, or its text does four times', () => {
  assert.deepEqual(found([
    report('R1', 'The Lending Act (H.R. 7866)', '', ['119-hr-7866']),
    report('R2', 'Lending', four('H.R.&nbsp;7866'), ['119-hr-7866', '119-hr-7866'], '2026-04-01'),
    report('R3', 'Lending', '<p>H.R. 7866, H.R. 7866 and H.R. 7866.</p>', ['119-hr-7866']),
    report('R4', 'Not listed', four('H.R. 7866'), []),
  ]), { '119-hr-7866': ['R2', 'R1'] });
});
test('longer numbers, other kinds of bill and source notes are not mentions', () => {
  assert.deepEqual(found([
    report('R1', 'Figures', `${four('H.R. 78661')}${four('S. 7866')}${four('H.R. 7,866')}`, ['119-hr-7866']),
    report('R2', 'Charts', `<p>Source: ${four('H.R. 7866').replace(/<\/?p>/g, '')}</p>`, ['119-hr-7866']),
    report('R3', 'Courts', four('410 U.S. 12'), ['119-s-12']),
  ]), {});
});
test('a number is read as a bill of the Congress the report was written in', () => {
  const both = report('R1', 'H.R. 1 explained', '', ['117-hr-1', '119-hr-1'], '2025-08-01');
  assert.deepEqual(found([both]), { '119-hr-1': ['R1'] });
  assert.deepEqual(found([both], 117), {});
  assert.deepEqual(found([report('R2', 'H.R. 1', '', ['118-hr-1'], '2025-06-30')], 118), { '118-hr-1': ['R2'] });
  assert.deepEqual(found([report('R2', 'H.R. 1', '', ['118-hr-1'], '2025-07-01')], 118), {});
});
test('only the newest version of a report is read', () => {
  assert.deepEqual(found([report('R1', 'H.R. 5', '', ['119-hr-5'], '2026-01-01'), report('R1', 'Something else', '', ['119-hr-5'], '2026-02-01')]), {});
});
test('a bill page lists its research reports', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const page = billPage(site, viewOf(records), { ...lending, research: [{ title: 'Lending & Banks', date: '2026-04-01', url: 'https://www.congress.gov/crs-product/R2' }] });
  assert.match(page, /Research reports that discuss it<\/h2><ul><li><a [^>]*href="https:\/\/www\.congress\.gov\/crs-product\/R2">Lending &amp; Banks<\/a>, Apr 1, 2026/);
  assert.doesNotMatch(billPage(site, viewOf(records), lending), /Research reports/);
});
