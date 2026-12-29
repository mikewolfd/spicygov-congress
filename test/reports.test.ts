import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billPage } from '../src/pages/bill.ts';
import type { Site } from '../src/pages/layout.ts';
import { committeeReports, findReports } from '../src/reports.ts';
import { viewOf } from '../src/view.ts';
import { files, lending, records } from './records.ts';

const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;

test('committee reports keep each part distinct and deduplicate unnumbered and Part I', () => {
  const step = (date: string, text: string): { date: string; text: string } => ({ date, text });
  assert.deepEqual(committeeReports({ congress: 119, actions: [
    step('2026-07-20', 'Reported (Amended) by the Committee on Ways and Means. H. Rept. 119-753, Part II.'),
    step('2026-07-18', 'Reported (Amended) by the Committee on Energy and Commerce. H. Rept. 119-753, Part I.'),
    step('2026-04-09', 'Reported (Amended) by the Committee on Transportation and Infrastructure. H. Rept. 119-608, Part II.'),
    step('2026-04-09', 'Reported (Amended) by the Committee on Armed Services. H. Rept. 119-608, Part I.'),
    step('2026-02-11', 'Reported (Amended) by the Committee on Education and Workforce. H. Rept. 119-494.'),
    step('2026-02-12', 'Corrected copy filed. H. Rept. 119-494, Part I.'),
    step('2026-09-08', 'Supplemental report filed by the Committee on Education and Workforce, H. Rept. 119-494, Part II.'),
    step('2025-11-25', 'Supplemental report filed by the Committee on Energy and Commerce, H. Rept. 119-270, Part III.'),
    step('2025-11-25', 'Supplemental report filed by the Committee on Education and Workforce, H. Rept. 119-270, Part 4.'),
    step('2026-08-01', 'Committee on Indian Affairs. Reported by Senator Murkowski without amendment. With written report No. 119-62.'),
    step('2026-08-02', 'By Senator Murkowski from Committee on Indian Affairs filed written report. Report No. 119-62.'),
    step('2026-08-03', 'Reported by Senator Moran without written report.'),
    step('2026-08-04', 'See also H. Rept. 118-1.'),
  ] }).map((r) => [r.name, r.date, r.url]), [
    ['House Report 119-270, Part 3', '2025-11-25', 'https://www.congress.gov/119/crpt/hrpt270/CRPT-119hrpt270-pt3.pdf'],
    ['House Report 119-270, Part 4', '2025-11-25', 'https://www.congress.gov/119/crpt/hrpt270/CRPT-119hrpt270-pt4.pdf'],
    ['House Report 119-494, Part 1', '2026-02-11', 'https://www.congress.gov/119/crpt/hrpt494/CRPT-119hrpt494.pdf'],
    ['House Report 119-608, Part 1', '2026-04-09', 'https://www.congress.gov/119/crpt/hrpt608/CRPT-119hrpt608.pdf'],
    ['House Report 119-608, Part 2', '2026-04-09', 'https://www.congress.gov/119/crpt/hrpt608/CRPT-119hrpt608-pt2.pdf'],
    ['House Report 119-753, Part 1', '2026-07-18', 'https://www.congress.gov/119/crpt/hrpt753/CRPT-119hrpt753.pdf'],
    ['House Report 119-753, Part 2', '2026-07-20', 'https://www.congress.gov/119/crpt/hrpt753/CRPT-119hrpt753-pt2.pdf'],
    ['Senate Report 119-62', '2026-08-01', 'https://www.congress.gov/119/crpt/srpt62/CRPT-119srpt62.pdf'],
    ['House Report 119-494, Part 2', '2026-09-08', 'https://www.congress.gov/119/crpt/hrpt494/CRPT-119hrpt494-pt2.pdf'],
  ]);
});

test('the report on a final version is told apart from a committee’s', async () => {
  const bill = { ...files, actions: [...files.actions, { date: '2026-12-10', text: 'Conference report H. Rept. 119-990 filed.' }] };
  await findReports([bill], '2026-12-23', async () => true);
  const page = billPage(site, viewOf(records), bill);
  assert.match(page, /Members from both chambers explain the version they agreed on: <a [^>]*>House Report 119-990<\/a>/);
  assert.doesNotMatch(page, /written report/);
});

test('findReports checks only recent PDFs, caches shared URLs, and omits unpublished links', async () => {
  const recentMissing = { ...lending, id: '119-hr-2385', number: 2385, actions: [{ date: '2026-12-14', text: 'Reported by the Committee. H. Rept. 119-930.' }] };
  const recentPublished = { ...lending, id: '119-hr-7866', number: 7866, actions: [{ date: '2026-11-24', text: 'Reported by the Committee. H. Rept. 119-893.' }] };
  const duplicatePublished = { ...lending, id: '119-hr-7867', number: 7867, actions: [{ date: '2026-11-24', text: 'Reported by the Committee. H. Rept. 119-893.' }] };
  const oldSettled = { ...lending, id: '119-hr-100', number: 100, actions: [{ date: '2026-09-01', text: 'Reported by the Committee. H. Rept. 119-500.' }] };
  const splitParts = {
    ...lending, id: '119-hr-608', number: 608,
    actions: [
      { date: '2026-12-01', text: 'Reported. H. Rept. 119-608, Part I.' },
      { date: '2026-12-15', text: 'Reported. H. Rept. 119-608, Part II.' },
    ],
  };
  const asked: string[] = [];
  const result = await findReports(
    [recentMissing, recentPublished, duplicatePublished, oldSettled, splitParts],
    '2026-12-23',
    async (url) => {
      asked.push(url);
      return url.includes('hrpt893') || url.includes('hrpt608-pt2');
    },
  );
  assert.equal(result.reports, 6);
  assert.equal(result.asked, 4);
  assert.deepEqual(result.waiting.sort(), ['House Report 119-608, Part 1', 'House Report 119-930']);
  assert.ok(!asked.some((u) => u.includes('hrpt500')));
  assert.equal(asked.filter((u) => u.includes('hrpt893')).length, 1);

  const view = viewOf({ ...records, bills: [recentMissing, recentPublished, duplicatePublished, oldSettled, splitParts, files] });
  const missingPage = billPage(site, view, recentMissing);
  assert.doesNotMatch(missingPage, /committee’s explanation|CRPT-119hrpt930/);
  assert.match(missingPage, /A committee explains the bill in its written report: House Report 119-930 \(Dec 14, 2026, not published yet\)\./);

  const publishedPage = billPage(site, view, recentPublished);
  assert.match(publishedPage, /Read the text<\/a>, or <a [^>]*CRPT-119hrpt893\.pdf">the committee’s explanation<\/a>[^]*A committee explains the bill in its written report: <a class="" href="https:\/\/www\.congress\.gov\/119\/crpt\/hrpt893\/CRPT-119hrpt893\.pdf">House Report 119-893<\/a> \(Nov 24, 2026\)\./);

  const oldPage = billPage(site, view, oldSettled);
  assert.match(oldPage, /CRPT-119hrpt500\.pdf">House Report 119-500<\/a> \(Sep 1, 2026\)\./);

  const splitPage = billPage(site, view, splitParts);
  assert.match(splitPage, /CRPT-119hrpt608-pt2\.pdf">the committee’s explanation<\/a>/);
  assert.doesNotMatch(splitPage, /href="[^"]*CRPT-119hrpt608\.pdf"/);
  assert.match(splitPage, /House Report 119-608, Part 1 \(Dec 1, 2026, not published yet\), <a class="" href="https:\/\/www\.congress\.gov\/119\/crpt\/hrpt608\/CRPT-119hrpt608-pt2\.pdf">House Report 119-608, Part 2<\/a> \(Dec 15, 2026\)\./);

  assert.doesNotMatch(billPage(site, view, files), /written report/);
});
