import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { committeeSlug, normalizeCommitteeKey } from '../src/committees.ts';
import { voteActionLabel, votePath } from '../src/facts.ts';
import { committeeAssignmentsFrom, committeesFrom } from '../src/load.ts';
import { MAX_COSPONSORED } from '../src/lawmakers.ts';
import type { Bill, Committee, CommitteeAssignment, Records, Vote } from '../src/model.ts';
import { billPage } from '../src/pages/bill.ts';
import { committeePage, committeesPage } from '../src/pages/committee.ts';
import { hearingPage } from '../src/pages/hearing.ts';
import { voteRows } from '../src/pages/home.ts';
import { ballotIndex, lawmakerPage } from '../src/pages/lawmaker.ts';
import type { Site } from '../src/pages/layout.ts';
import { voteIndex } from '../src/pages/lists.ts';
import { votePage } from '../src/pages/vote.ts';
import { record, search } from '../src/search.js';
import { viewOf } from '../src/view.ts';
import { SiteWriter } from '../src/write.ts';
import { defense, earlier, files, hearing, lending, nasa, records, votes } from './records.ts';

const site: Site = {
  base: '/',
  origin: 'https://congress.govdataatlas.com',
  current: 119,
  congress: 119,
  congresses: [119, 118],
  ended: false,
  asOf: records.asOf,
  releases: records.releases,
  assets: { css: 'assets/site.css', js: 'assets/client.js' },
};

test('votePath keeps Session 1 and Session 2 roll numbers distinct', () => {
  const s1: Vote = { ...votes[0]!, id: '119-house-1-42', chamber: 'House', number: 42 };
  const s2: Vote = { ...votes[0]!, id: '119-house-2-42', chamber: 'House', number: 42 };
  assert.equal(votePath(119, s1), 'votes/119/house/1-42/');
  assert.equal(votePath(119, s2), 'votes/119/house/2-42/');
  assert.notEqual(votePath(119, s1), votePath(119, s2));
});

test('roll call vote detail pages render party breakdown, party-line defectors, full roll call, bill link, and official record', () => {
  const out = mkdtempSync(join(tmpdir(), 'congress-vote-pages-'));
  const writer = new SiteWriter({ out, congresses: [118, 119] });
  writer.add(earlier);
  writer.add(records);

  const read = (p: string): string => readFileSync(join(out, p), 'utf8');

  // House veto override vote (house-2-379): Davidson voted 'n' (against party majority), Barr 'Y', Horsford 'Y'.
  const housePath = 'votes/119/house/2-379/index.html';
  assert.ok(existsSync(join(out, housePath)));
  const houseHtml = read(housePath);
  assert.match(houseHtml, /House Roll Call Vote 379, 119th Congress/);
  assert.match(houseHtml, /href="\/bills\/119\/hr185\/"/);
  assert.match(houseHtml, /href="https:\/\/clerk\.house\.gov\/evs\/2026\/roll379\.xml">Official roll call record<\/a>/);
  assert.match(houseHtml, /<h2>Party breakdown<\/h2>/);
  assert.match(houseHtml, /Republicans<\/span><\/td><td>1<span class="only"> yes<\/span><\/td><td>1<span class="only"> no/);
  assert.match(houseHtml, /Democrats<\/span><\/td><td>1<span class="only"> yes<\/span><\/td><td>0<span class="only"> no/);
  assert.match(houseHtml, /<h2>Voted against their party<\/h2>/);
  assert.match(houseHtml, /href="\/lawmakers\/D000626\/">Warren Davidson<\/a>, R-OH: <b>No<\/b>/);
  assert.match(houseHtml, /<h2>Full roll call<\/h2>/);
  assert.match(houseHtml, /<h3 class="cong">Yes \(2\)<\/h3>/);
  assert.match(houseHtml, /<h3 class="cong">No \(1\)<\/h3>/);
  assert.match(houseHtml, /href="\/lawmakers\/B001282\/">Andy Barr<\/a>, R-KY/);
  assert.match(houseHtml, /href="\/lawmakers\/H001066\/">Steven Horsford<\/a>, D-NV/);
  assert.match(houseHtml, /<div class="bar"/);

  // Senate rejected nomination (senate-2-334): 98 senators from ballots + Rick Scott from voting.
  const senateHtml = read('votes/119/senate/2-334/index.html');
  assert.match(senateHtml, /Senate Roll Call Vote 334, 119th Congress/);
  assert.match(senateHtml, /Christopher Mufarrige, of Virginia, to be a Federal Trade Commissioner/);
  assert.match(senateHtml, /<h2>Voted against their party<\/h2>/);
  assert.match(senateHtml, /Senator 47, R-OH: <b>No<\/b>/);

  // Votes list, bill page, lawmaker page, and search index all link to on-site vote detail pages (not raw Clerk XML directly).
  const votesListHtml = read('votes/index.html');
  assert.match(votesListHtml, /href="\/votes\/119\/house\/2-379\/">Vote details<\/a>/);
  assert.doesNotMatch(votesListHtml, /clerk\.house\.gov\/evs\/2026\/roll379\.xml/);

  const billHtml = read('bills/119/hr185/index.html');
  assert.match(billHtml, /href="\/votes\/119\/house\/2-379\/">Full roll call<\/a>/);
  assert.match(billHtml, /href="https:\/\/clerk\.house\.gov\/evs\/2026\/roll379\.xml">Official roll call record<\/a>/);

  const lawmakerHtml = read('lawmakers/D000626/index.html');
  assert.match(lawmakerHtml, /href="\/votes\/119\/house\/2-379\/">Vote details<\/a>/);
  assert.doesNotMatch(lawmakerHtml, /clerk\.house\.gov\/evs\/2026\/roll379\.xml/);

  const sitemap = read('sitemap-119.txt');
  assert.match(sitemap, /\/votes\/119\/house\/2-379\//);
  assert.match(sitemap, /\/committees\//);
  assert.match(sitemap, /\/committees\/house-financial-services\//);
});

test('procedural and amendment votes show distinguishing subject detail instead of collapsing into identical rows', () => {
  const amdt1: Vote = {
    id: '119-senate-2-248', chamber: 'Senate', number: 248, date: '2026-09-10',
    question: 'On the Amendment', subject: 'Booker Amdt. No. 6805 — To increase funding for student athlete insurance.',
    result: 'Amendment Rejected', yes: 45, no: 53, required: '1/2', billId: defense.id,
  };
  const amdt2: Vote = {
    id: '119-senate-2-247', chamber: 'Senate', number: 247, date: '2026-09-10',
    question: 'On the Amendment', subject: 'Kennedy Amdt. No. 6760 — To limit price increases for college athletics tickets.',
    result: 'Amendment Agreed to', yes: 58, no: 40, required: '1/2', billId: defense.id,
  };
  const motion1: Vote = {
    id: '119-senate-2-171', chamber: 'Senate', number: 171, date: '2026-09-09',
    question: 'On the Motion', subject: 'Motion to Waive CBA Re: Murray Amdt. No. 3596',
    result: 'Motion Rejected', yes: 49, no: 50, required: '3/5', billId: defense.id,
  };
  assert.equal(voteActionLabel(amdt1, defense), 'Change the bill: Booker Amdt. No. 6805 — To increase funding for student athlete insurance.');
  assert.equal(voteActionLabel(amdt2, defense), 'Change the bill: Kennedy Amdt. No. 6760 — To limit price increases for college athletics tickets.');
  assert.equal(voteActionLabel(motion1, defense), 'Motion to Waive CBA Re: Murray Amdt. No. 3596');

  const view = viewOf({ ...records, votes: [amdt1, amdt2, motion1] });
  const billHtml = billPage(site, view, defense);
  assert.match(billHtml, /Change the bill: Booker Amdt\. No\. 6805/);
  assert.match(billHtml, /Change the bill: Kennedy Amdt\. No\. 6760/);
  assert.match(billHtml, /Motion to Waive CBA Re: Murray Amdt\. No\. 3596/);

  const rowsHtml = voteRows(site, view, [amdt1, amdt2, motion1]).text;
  assert.match(rowsHtml, /Change the bill: Booker Amdt\. No\. 6805/);
  assert.match(rowsHtml, /Change the bill: Kennedy Amdt\. No\. 6760/);
  assert.match(rowsHtml, /Motion to Waive CBA Re: Murray Amdt\. No\. 3596/);

  const idx = voteIndex(site, view);
  assert.equal(idx[0]![0], 'votes/119/senate/2-248/');
  assert.match(idx[0]![1], /Booker Amdt\. No\. 6805/);

  const ballots = ballotIndex(view, [amdt1, amdt2, motion1]);
  assert.equal(ballots[0]![3], 'Change the bill: Booker Amdt. No. 6805 — To increase funding for student athlete insurance.');
  assert.equal(ballots[0]![10], 'votes/119/senate/2-248/');

  const detailHtml = votePage(site, view, amdt1);
  assert.match(detailHtml, /Booker Amdt\. No\. 6805/);
});

test('client.js links lawmaker ballot rows to on-site vote detail pages when votePath is present', async () => {
  interface FakeNode {
    tag: string;
    href?: string;
    children: (FakeNode | string)[];
    append: (...items: (FakeNode | string)[]) => void;
    replaceChildren: (...items: (FakeNode | string)[]) => void;
    addEventListener: (_type: string, _fn: () => void) => void;
    setAttribute: () => void;
  }
  const makeNode = (tag: string, props: Record<string, unknown> = {}): FakeNode => Object.assign({
    tag, children: [] as (FakeNode | string)[],
    append(...items: (FakeNode | string)[]) { this.children.push(...items); },
    replaceChildren(...items: (FakeNode | string)[]) { this.children = [...items]; },
    addEventListener() {},
    setAttribute() {},
  }, props);
  const findLinks = (node: FakeNode | string): string[] => {
    if (typeof node === 'string') return [];
    const own = node.tag === 'a' && typeof node.href === 'string' ? [node.href] : [];
    return [...own, ...node.children.flatMap(findLinks)];
  };
  const castBody = makeNode('tbody');
  const olderBtn = makeNode('button');
  let onClick: (() => void) | undefined;
  olderBtn.addEventListener = (_t, fn) => { onClick = fn; };
  const elements: Record<string, unknown> = {
    '.logo': { getAttribute: () => '/' },
    '[data-ballots]': makeNode('div', { dataset: { ballots: 'all' }, querySelector: () => makeNode('input', { value: '' }), querySelectorAll: () => [] }),
    '#ballots': { textContent: JSON.stringify({ 119: { House: 'Y' } }) },
    '[data-cast]': castBody,
    '[data-older]': olderBtn,
    '[data-found]': makeNode('p'),
  };
  const ballotRows = [['2026-12-17', 'Epstein Files Transparency Act II', 'bills/119/hr185/', 'Override the veto', 'Passed', 415, 5, 'https://clerk.house.gov/evs/2026/roll379.xml', 1, '', 'votes/119/house/2-379/']];
  const clientCode = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  runInNewContext(clientCode, {
    document: {
      querySelector: (s: string) => elements[s] ?? null,
      querySelectorAll: () => [],
      getElementById: (id: string) => elements[`#${id}`] ?? null,
      createElement: (tag: string) => makeNode(tag),
    },
    record, search,
    fetch: async () => ({ ok: true, json: async () => ballotRows }),
    URLSearchParams,
    location: { search: '', pathname: '/lawmakers/D000626/', hash: '' },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => {},
    setTimeout, clearTimeout,
  });
  onClick!();
  await new Promise((resolve) => setImmediate(resolve));
  const links = findLinks(castBody);
  assert.ok(links.includes('/votes/119/house/2-379/'), JSON.stringify(links));
  assert.ok(!links.some((l) => l.includes('clerk.house.gov')), JSON.stringify(links));
});

test('committee directory and detail pages group by chamber, render subcommittees/members/hearings/reports, and link from bills & hearings', () => {
  assert.equal(committeeSlug('House', 'Financial Services Committee'), 'house-financial-services');
  assert.equal(committeeSlug('Senate', 'Judiciary Committee'), 'senate-judiciary');
  assert.equal(normalizeCommitteeKey('House', 'Committee on Financial Services'), normalizeCommitteeKey('House', 'House Financial Services Committee'));

  const committees: Committee[] = committeesFrom([
    { system_code: 'hsba00', name: 'Financial Services Committee', chamber: 'house', committee_type: 'standing', website: 'https://financialservices.house.gov/', is_current: true },
    { system_code: 'hsba16', name: 'Subcommittee on Capital Markets', chamber: 'house', parent_system_code: 'hsba00', is_current: true },
    { system_code: 'ssju00', name: 'Judiciary Committee', chamber: 'senate', committee_type: 'standing', is_current: true },
    { system_code: 'jstx00', name: 'Joint Committee on Taxation', chamber: 'joint', committee_type: 'joint', is_current: true },
    { system_code: 'old000', name: 'Bicentenary Committee', chamber: 'house', is_current: false },
  ]);
  const committeeAssignments: CommitteeAssignment[] = committeeAssignmentsFrom([
    { system_code: 'hsba00', committee_name: 'Financial Services Committee', chamber: 'house', bioguide_id: 'B001282', party: 'R', state: 'KY', position: 'Chair', rank: 1, is_subcommittee: false },
    { system_code: 'hsba00', committee_name: 'Financial Services Committee', chamber: 'house', bioguide_id: 'H001066', party: 'D', state: 'NV', position: 'Ranking', rank: 1, is_subcommittee: false },
    { system_code: 'hsba00', committee_name: 'Financial Services Committee', chamber: 'house', bioguide_id: 'D000626', party: 'R', state: 'OH', rank: 2, is_subcommittee: false },
    { system_code: 'hsba16', parent_system_code: 'hsba00', committee_name: 'Subcommittee on Capital Markets', chamber: 'house', bioguide_id: 'D000626', party: 'R', state: 'OH', is_subcommittee: true },
  ]);

  const lendingWithReport: Bill = {
    ...lending,
    committees: ['hsba00'],
    reports: [{ name: 'House Report 119-893', date: '2026-11-24', url: 'https://www.congress.gov/119/crpt/hrpt893/CRPT-119hrpt893.pdf', final: false }],
  };
  const enriched: Records = {
    ...records,
    bills: [lendingWithReport, files, nasa, defense],
    committees,
    committeeAssignments,
  };

  const out = mkdtempSync(join(tmpdir(), 'congress-committees-'));
  const writer = new SiteWriter({ out, congresses: [118, 119] });
  writer.add(earlier);
  writer.add(enriched);
  const read = (p: string): string => readFileSync(join(out, p), 'utf8');

  // Inactive historical committee with zero activity is excluded.
  assert.ok(!existsSync(join(out, 'committees/house-bicentenary/index.html')));

  // Directory grouped cleanly by Senate, House, Joint.
  const dirHtml = read('committees/index.html');
  assert.match(dirHtml, /<section id="senate"/);
  assert.match(dirHtml, /<section id="house"/);
  assert.match(dirHtml, /<section id="joint"/);
  assert.match(dirHtml, /href="\/committees\/house-financial-services\/">House Financial Services Committee<\/a>/);
  assert.match(dirHtml, /href="\/committees\/senate-judiciary\/">Senate Judiciary Committee<\/a>/);
  assert.match(dirHtml, /href="\/committees\/joint-taxation\/">Joint Committee on Taxation<\/a>/);

  // Detail page shows leadership, members, subcommittees, hearings, and reported bills.
  const finHtml = read('committees/house-financial-services/index.html');
  assert.match(finHtml, /<h1>House Financial Services Committee<\/h1>/);
  assert.match(finHtml, /href="https:\/\/financialservices\.house\.gov\/">Official committee website<\/a>/);
  assert.match(finHtml, /href="\/lawmakers\/B001282\/">Andy Barr<\/a>, R-KY <span class="s">\(Chair\)<\/span>/);
  assert.match(finHtml, /href="\/lawmakers\/H001066\/">Steven Horsford<\/a>, D-NV <span class="s">\(Ranking\)<\/span>/);
  assert.match(finHtml, /Subcommittee on Capital Markets/);
  assert.match(finHtml, /href="\/hearings\/119522\/">Strengthening the American Economy/);
  assert.match(finHtml, /href="\/bills\/119\/hr7866\/">American Lending Fairness Act of 2026<\/a>/);
  assert.match(finHtml, /House Report 119-893/);

  // Hearing page and bill page link directly to committee detail page.
  assert.match(read('hearings/119522/index.html'), /href="\/committees\/house-financial-services\/">House Financial Services Committee<\/a>/);
  assert.match(read('bills/119/hr7866/index.html'), /<dt>Committee<\/dt><dd><a href="\/committees\/house-financial-services\/">House Financial Services Committee<\/a><\/dd>/);

  // Homepage includes Committees door and nav includes Committees.
  const homeHtml = read('index.html');
  assert.match(homeHtml, /<nav aria-label="Main">[\s\S]*href="\/committees\/">Committees<\/a>/);
  assert.match(homeHtml, /<h3>Committees<\/h3>[\s\S]*href="\/committees\/"/);

  // Lawmaker page shows formal committees + subcommittees + navigable cosponsored bills.
  const barrHtml = read('lawmakers/B001282/index.html');
  assert.match(barrHtml, /<dt>Signed on to<\/dt><dd><a href="#cosponsored">1 bill or resolution<\/a> introduced by others\.<\/dd>/);
  assert.match(barrHtml, /<section id="cosponsored"><h2>Bills they signed on to<\/h2>[\s\S]*href="\/bills\/119\/hr7866\/">American Lending Fairness Act of 2026<\/a>/);
  assert.match(barrHtml, /<dt>Committees<\/dt><dd><a href="\/committees\/house-financial-services\/">House Financial Services Committee<\/a> <span class="s">\(Chair\)<\/span><\/dd>/);

  const davidsonHtml = read('lawmakers/D000626/index.html');
  assert.match(davidsonHtml, /Subcommittees: Subcommittee on Capital Markets/);

  // Direct render check for empty committees directory.
  assert.match(committeesPage(site, []), /No committee records are on file yet/);
  const view = viewOf(enriched);
  assert.match(committeePage(site, view.committees.bySlug.get('senate-judiciary')!, view.lawmakers), /Committee membership rosters aren’t on record/);
  assert.match(hearingPage(site, view, hearing), /href="\/committees\/house-financial-services\/"/);
});

test('lawmaker page caps large cosponsored lists cleanly and falls back honestly to hearing appearances when assignments are missing', () => {
  const manyBills: Bill[] = Array.from({ length: MAX_COSPONSORED + 15 }, (_, i) => ({
    ...defense,
    id: `119-hr-${2000 + i}`,
    number: 2000 + i,
    title: `Cosponsored Sample Act ${i + 1}`,
    cosponsors: [{ id: 'B001282', name: 'Andy Barr', party: 'R', state: 'KY' }],
  }));
  const noAssignments: Records = { ...records, bills: [lending, ...manyBills] };
  const out = mkdtempSync(join(tmpdir(), 'congress-cosponsor-cap-'));
  const writer = new SiteWriter({ out, congresses: [119] });
  writer.add(noAssignments);
  const barrHtml = readFileSync(join(out, 'lawmakers/B001282/index.html'), 'utf8');
  assert.match(barrHtml, new RegExp(`Showing the ${MAX_COSPONSORED} that got furthest out of ${MAX_COSPONSORED + 16} bills signed on to`));
  assert.match(barrHtml, /<dt>Committee hearings<\/dt><dd>Appeared before <a href="\/committees\/house-financial-services\/">House Financial Services Committee<\/a>\.<\/dd>/);
  assert.doesNotMatch(barrHtml, /<section id="committees">/);
  // Sanity check lawmakerPage export directly.
  assert.equal(typeof lawmakerPage, 'function');
});
