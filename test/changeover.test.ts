/** The weeks around January 3 of an odd year, when one Congress ends and the next begins. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { congressOn, seatedOn } from '../src/facts.ts';
import { careersFrom, servingIn } from '../src/load.ts';
import type { Records } from '../src/model.ts';
import { isNew, shortfall } from '../src/opening.ts';
import { SiteWriter } from '../src/write.ts';
import { records } from './records.ts';

const TERM = { term_type: 'rep', term_start: '2025-01-03', term_end: '2027-01-03', term_state: 'OH', term_district: '8', term_party: 'Republican' };
const NEXT = { ...TERM, term_start: '2027-01-03', term_end: '2029-01-03' };
/** One stays and changes district, one leaves, and one is new. */
const MEMBERS = [['A000001', 'Ann Stays'], ['B000002', 'Bo Leaves'], ['C000003', 'Cy Arrives']].map(([bioguide_id, name_official_full]) => ({ bioguide_id, name_official_full, name_last: name_official_full!.split(' ')[1] }));
const TERMS = [{ ...TERM, bioguide_id: 'A000001' }, { ...NEXT, bioguide_id: 'A000001', term_district: '9' }, { ...TERM, bioguide_id: 'B000002', term_district: '9' }, { ...NEXT, bioguide_id: 'C000003' }];

function site(...all: Records[]): (path: string) => string {
  const out = mkdtempSync(join(tmpdir(), 'congress-'));
  const writer = new SiteWriter({ out, congresses: all.map((r) => r.congress) });
  for (const r of all) writer.add(r);
  return (path) => readFileSync(join(out, path), 'utf8');
}
/** The 119th as it reads after it ended, with an action from the days after. */
const over: Records = { ...records, ended: true, asOf: '2027-01-06', lawmakers: servingIn(careersFrom(MEMBERS as never, TERMS as never, '2027-01-03'), 119), voting: new Map() };
/** The 120th in its first week: one bill, one vote, no meetings. */
const fresh: Records = {
  ...records, congress: 120, ended: false, asOf: '2027-01-08', hearings: [], ballots: new Map(), voting: new Map(), senators: { voteIds: [], states: {} },
  lawmakers: servingIn(careersFrom(MEMBERS as never, TERMS as never, '2029-01-03'), 120),
  bills: [{ ...records.bills[3]!, id: '120-hr-1', congress: 120, number: 1, introduced: '2027-01-03', actions: [{ date: '2027-01-03', text: 'Introduced in House' }] }],
  votes: [{ ...records.votes[0]!, id: 'house-1-2', number: 2, date: '2027-01-03', question: 'Election of the Speaker', result: 'Johnson', yes: 0, no: 0, billId: undefined }],
};

test('until the site moves on, it lists the lawmakers of the Congress it shows, with that Congress’s districts', () => {
  assert.equal(seatedOn(119, '2026-12-23'), '2026-12-23');
  assert.equal(seatedOn(119, '2027-01-06'), '2027-01-02');
  const read = site(over);
  const page = read('lawmakers/index.html');
  assert.match(page, /2 lawmakers in office as of January 2, 2027\./);
  assert.match(page, /The 120th Congress began on January 3, 2027\. Its new members and district lines aren’t here yet\./);
  assert.match(page, /data-district="8"[^>]*>.*?Ann Stays/s);
  assert.doesNotMatch(page, /Cy Arrives|No longer in Congress/);
  assert.equal(JSON.parse(read('data/lawmakers.json')).filter((row: string[]) => row[4] === 'former').length, 0);
  assert.match(read('lawmakers/A000001/index.html'), /<p class="num">Representative for Ohio’s 8th District/);
  // 45011 is in Ohio’s 8th District now, whatever the next lines are.
  assert.deepEqual(JSON.parse(read('data/zips/450.json'))['45011'].now[0].slice(0, 2), ['OH', 8]);
});
test('a Congress in its first week has every page, with no meetings and hardly any votes', () => {
  const read = site(over, fresh);
  const page = read('lawmakers/index.html');
  assert.match(page, /2 lawmakers in office as of January 8, 2027\./);
  assert.match(page, /data-district="9"[^>]*>.*?Ann Stays/s);
  assert.match(page, /No longer in Congress.*Bo Leaves/s);
  assert.doesNotMatch(page, /aren’t here yet/);
  assert.match(read('index.html'), /Records as of <span id="as-of">January 8, 2027/);
  assert.match(read('bills/119/hr7866/index.html'), /The 119th Congress ended on January 3, 2027\./);
  assert.match(read('index.html'), /No hearing with witnesses is on record in this Congress yet\./);
  assert.match(read('hearings/index.html'), /Nothing is on record yet\./);
  assert.match(read('index.html'), /January 3, 2027 to January 3, 2027\. Some bills pass/);
  for (const path of ['hearings/index.html', 'votes/index.html', 'topics/index.html', 'findings/index.html', 'how-we-know/index.html', 'search/index.html']) assert.doesNotMatch(read(path), /undefined|NaN/, path);
});
test('the site moves on in the second week, once the new Congress has bills, votes and House members on record', () => {
  assert.deepEqual(['2027-01-09', '2027-01-10', '2027-01-11'].map(congressOn), [119, 120, 120]);
  assert.deepEqual([isNew(120, '2027-01-10'), isNew(120, '2027-03-20'), isNew(119, '2027-01-04')], [true, false, false]);
  const house = Array.from({ length: 435 }, (_, i) => ({ ...fresh.lawmakers[0]!, id: `H${i}` }));
  const some = { ...fresh, bills: [...fresh.bills, ...fresh.bills], lawmakers: house };
  assert.equal(shortfall(some, '2027-01-10'), undefined);
  assert.match(shortfall({ ...some, votes: [] }, '2027-01-10')!, /^Only 0 votes for Congress 120/);
  assert.match(shortfall({ ...some, lawmakers: house.slice(0, 30) }, '2027-01-10')!, /^Only 30 House members/);
  assert.match(shortfall(some, '2027-06-01')!, /bills/);
});
test('meetings are not expected in the first weeks, and are after that', () => {
  const house = Array.from({ length: 435 }, () => fresh.lawmakers[0]!);
  const busy = { ...fresh, lawmakers: house, bills: Array(9_000).fill(fresh.bills[0]), votes: Array(500).fill(fresh.votes[0]) } as Records;
  assert.equal(shortfall(busy, '2027-02-10'), undefined);
  assert.match(shortfall(busy, '2027-03-01')!, /^Only 0 meetings/);
});

function healthyCongress(congress: number, {
  bills = 17_000, votes = 1_700, meetings = 3_000,
  lobbyingGroups = 67_000, witnesses = 7_700, documents = 33_800, recordings = congress === 117 ? 1_441 : 2_762, summaries = 6_700,
} = {}): Records {
  const startYear = 1787 + congress * 2;
  const house = Array.from({ length: 435 }, (_, i) => ({
    ...fresh.lawmakers[0]!,
    id: `H${i}`,
    terms: [{ chamber: 'House' as const, state: 'OH', district: (i % 15) + 1, party: 'Republican', start: `${startYear}-01-03`, end: `${startYear + 2}-01-03` }],
  }));
  const billList = Array.from({ length: bills }, (_, i) => ({
    ...fresh.bills[0]!,
    id: `${congress}-hr-${i + 1}`,
    congress,
    number: i + 1,
    ...(i < summaries ? { summary: { text: 'Summary', date: '2025-02-01', version: 'Introduced' } } : { summary: undefined }),
    lobbying: { groups: i === 0 ? lobbyingGroups : 0, list: [] },
  }));
  const hearingList = Array.from({ length: meetings }, (_, i) => ({
    ...records.hearings[0]!,
    id: `${congress}${i}`,
    witnesses: i === 0 ? Array.from({ length: witnesses }, (__, j) => ({ key: `w${j}`, name: 'Witness', documents: [] })) : [],
    documents: i === 0 ? Array.from({ length: documents }, (__, j) => ({ title: `Doc ${j}`, kind: 'Notice', url: 'https://docs.house.gov/x.pdf' })) : [],
    recordings: i === 0 ? Array.from({ length: recordings }, (__, j) => ({ url: `https://www.youtube.com/watch?v=v${j}`, name: 'Recording' })) : [],
  }));
  return {
    ...fresh, congress, lawmakers: house, bills: billList,
    votes: Array.from({ length: votes }, (_, i) => ({ ...fresh.votes[0]!, id: `house-1-${i + 1}` })),
    hearings: hearingList,
  };
}

test('early January rehearsal dates pass without lobbying, witnesses, documents, recordings or summaries', () => {
  const opening120 = healthyCongress(120, { bills: 500, votes: 5, meetings: 0, lobbyingGroups: 0, witnesses: 0, documents: 0, recordings: 0, summaries: 0 });
  const settled119 = healthyCongress(119);
  for (const day of ['2027-01-02', '2027-01-06', '2027-01-10', '2027-01-12']) {
    // Congress 119 is already settled on every January rehearsal date, so all 9 checks must pass.
    assert.equal(shortfall(settled119, day), undefined, `119 on ${day}`);
    // Congress 120 starts nearly empty in early January and must not falsely fail quiet-period checks.
    assert.equal(shortfall(opening120, day), undefined, `120 on ${day}`);
  }
});

test('lobbying stays in quiet period through day 119 and is enforced starting day 120', () => {
  const congress120 = healthyCongress(120, { lobbyingGroups: 0 });
  assert.equal(shortfall(congress120, '2027-05-02'), undefined); // day 119
  assert.match(shortfall(congress120, '2027-05-03')!, /^Only 0 lobbying groups for Congress 120/); // day 120
});

test('witnesses, documents, recordings and summaries stay quiet through day 44 and enforce starting day 45', () => {
  for (const [overrides, pattern] of [
    [{ witnesses: 0 }, /^Only 0 witnesses for Congress 120/],
    [{ documents: 0 }, /^Only 0 meeting documents for Congress 120/],
    [{ recordings: 0 }, /^Only 0 recordings for Congress 120/],
    [{ summaries: 0 }, /^Only 0 bill summaries for Congress 120/],
  ] as [Partial<Parameters<typeof healthyCongress>[1]>, RegExp][]) {
    const congress120 = healthyCongress(120, overrides);
    assert.equal(shortfall(congress120, '2027-02-16'), undefined); // day 44
    assert.match(shortfall(congress120, '2027-02-17')!, pattern); // day 45
  }
});

test('settled and mid-Congress checks catch empty or halved lobbying, witnesses, documents, recordings and summaries', () => {
  const settled = healthyCongress(119);
  assert.equal(shortfall(settled, '2027-01-12'), undefined);
  assert.equal(shortfall(settled, '2026-06-15'), undefined);
  assert.equal(shortfall(healthyCongress(117, { recordings: 1_441 }), '2027-01-12'), undefined);
  assert.match(shortfall(healthyCongress(117, { recordings: 720 }), '2027-01-12')!, /^Only 720 recordings for Congress 117/);
  const cases: [string, Partial<Parameters<typeof healthyCongress>[1]>, RegExp][] = [
    ['empty lobbying', { lobbyingGroups: 0 }, /^Only 0 lobbying groups for Congress 119/],
    ['halved lobbying', { lobbyingGroups: 33_510 }, /^Only 33510 lobbying groups for Congress 119/],
    ['empty witnesses', { witnesses: 0 }, /^Only 0 witnesses for Congress 119/],
    ['halved witnesses', { witnesses: 3_850 }, /^Only 3850 witnesses for Congress 119/],
    ['empty documents', { documents: 0 }, /^Only 0 meeting documents for Congress 119/],
    ['halved documents', { documents: 16_905 }, /^Only 16905 meeting documents for Congress 119/],
    ['empty recordings', { recordings: 0 }, /^Only 0 recordings for Congress 119/],
    ['halved recordings', { recordings: 1_530 }, /^Only 1530 recordings for Congress 119/],
    ['empty summaries', { summaries: 0 }, /^Only 0 bill summaries for Congress 119/],
    ['halved summaries', { summaries: 3_353 }, /^Only 3353 bill summaries for Congress 119/],
  ];
  for (const [label, overrides, pattern] of cases) {
    assert.match(shortfall(healthyCongress(119, overrides), '2027-01-12')!, pattern, `settled ${label}`);
    if (label.startsWith('empty')) {
      assert.match(shortfall(healthyCongress(119, overrides), '2026-06-15')!, pattern, `mid-Congress ${label}`);
    }
  }
  // At mid-Congress (2026-06-15, day 528 of 119th), realistic halved baselines still fail where threshold > half.
  const mid119 = healthyCongress(119, { bills: 17_150, votes: 1_500, meetings: 2_492, lobbyingGroups: 40_000, witnesses: 6_857, documents: 30_785, recordings: 1_239, summaries: 4_977 });
  assert.equal(shortfall(mid119, '2026-06-15'), undefined);
  assert.match(shortfall({ ...mid119, bills: mid119.bills.map((b, i) => (i === 0 ? { ...b, lobbying: { groups: 20_000, list: [] } } : b)) }, '2026-06-15')!, /^Only 20000 lobbying groups for Congress 119/);
  // Mid-Congress year 1 (2027-06-15, day 163 of 120th) passes with healthy Q1-era data and catches empty tables.
  const mid120 = healthyCongress(120, { bills: 6_000, votes: 400, meetings: 900, lobbyingGroups: 6_000, witnesses: 2_500, documents: 11_000, recordings: 500, summaries: 1_900 });
  assert.equal(shortfall(mid120, '2027-06-15'), undefined);
  for (const [, overrides, pattern] of cases.filter(([label]) => label.startsWith('empty'))) {
    const for120 = new RegExp(pattern.source.replace('119', '120'));
    assert.match(shortfall(healthyCongress(120, { bills: 6_000, votes: 400, meetings: 900, lobbyingGroups: 6_000, witnesses: 2_500, documents: 11_000, recordings: 500, summaries: 1_900, ...overrides }), '2027-06-15')!, for120);
  }
});
