import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billPage } from '../src/pages/bill.ts';
import type { Site } from '../src/pages/layout.ts';
import { committeeReports } from '../src/reports.ts';
import { viewOf } from '../src/view.ts';
import { files, lending, records } from './records.ts';

test('committee reports are read from the official steps, each once', () => {
  const step = (date: string, text: string): { date: string; text: string } => ({ date, text });
  assert.deepEqual(committeeReports({ congress: 119, actions: [
    step('2026-07-20', 'Reported (Amended) by the Committee on Ways and Means. H. Rept. 119-753, Part II.'),
    step('2026-07-18', 'Reported (Amended) by the Committee on Energy and Commerce. H. Rept. 119-753, Part I.'),
    step('2026-08-01', 'Committee on Indian Affairs. Reported by Senator Murkowski without amendment. With written report No. 119-62.'),
    step('2026-08-02', 'By Senator Murkowski from Committee on Indian Affairs filed written report. Report No. 119-62.'),
    step('2026-08-03', 'Reported by Senator Moran without written report.'), step('2026-08-04', 'See also H. Rept. 118-1.'),
  ] }).map((r) => [r.name, r.date, r.url]), [
    ['House Report 119-753', '2026-07-18', 'https://www.congress.gov/119/crpt/hrpt753/CRPT-119hrpt753.pdf'],
    ['Senate Report 119-62', '2026-08-01', 'https://www.congress.gov/119/crpt/srpt62/CRPT-119srpt62.pdf'],
  ]);
});
test('the report on a final version is told apart from a committee’s', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const bill = { ...files, actions: [...files.actions, { date: '2026-12-10', text: 'Conference report H. Rept. 119-990 filed.' }] };
  const page = billPage(site, viewOf(records), bill);
  assert.match(page, /Members from both chambers explain the version they agreed on: <a [^>]*>House Report 119-990<\/a>/);
  assert.doesNotMatch(page, /written report/);
});
test('a bill links the report its committee wrote', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  assert.match(billPage(site, viewOf(records), lending), /Read the text<\/a>, or <a [^>]*CRPT-119hrpt893\.pdf">the committee’s explanation<\/a>[^]*A committee explains the bill in its written report: <a class="" href="https:\/\/www\.congress\.gov\/119\/crpt\/hrpt893\/CRPT-119hrpt893\.pdf">House Report 119-893<\/a> \(Nov 24, 2026\)\./);
  assert.doesNotMatch(billPage(site, viewOf(records), files), /written report/);
});
