import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { longDate } from '../src/facts.ts';
import { html, safeUrl } from '../src/html.ts';
import { billPage, craRulesUrl } from '../src/pages/bill.ts';
import { findingPage } from '../src/pages/finding.ts';
import { gaps, hearingPage } from '../src/pages/hearing.ts';
import { featuredHearing, homePage, voteRows } from '../src/pages/home.ts';
import { ballotIndex } from '../src/pages/lawmaker.ts';
import { nowrapBills, withLaw, type Site } from '../src/pages/layout.ts';
import { carriedBy, guestsFirst, sameSubject, sameTitle, viewOf } from '../src/view.ts';
import { record, search } from '../src/search.js';
import { SiteWriter } from '../src/write.ts';
import { defense, earlier, files, hearing, lending, nasa, records, votes } from './records.ts';

const out = mkdtempSync(join(tmpdir(), 'congress-'));
const writer = new SiteWriter({ out, base: '/x/', congresses: [118, 119] });
writer.add(earlier);
writer.add(records);
const read = (path: string): string => readFileSync(join(out, path), 'utf8');
const pages = readdirSync(out, { recursive: true }).map(String).filter((p) => p.endsWith('.html'));

test('record text can never become markup, and only web addresses become links', () => {
  assert.equal(html`<b>${'<script>'}</b>`.text, '<b>&lt;script&gt;</b>');
  assert.match(read('bills/119/hr7866/index.html'), /Example &amp; Sons &lt;Bankers&gt;/);
  assert.equal(safeUrl('javascript:alert(1)'), undefined);
});
test('every link inside the site opens a page or file that exists', () => {
  for (const path of pages) {
    for (const [, href] of read(path).matchAll(/(?:href|src)="\/x\/([^"#?]*)/g)) {
      const target = join(out, href!);
      assert.ok(existsSync(href === '' || href!.endsWith('/') ? join(target, 'index.html') : target), `${path} links to ${href}`);
    }
  }
});
test('every page has one main heading, a title and a description', () => {
  for (const path of pages) {
    const text = read(path);
    assert.equal(text.match(/<h1/g)?.length, 1, path);
    assert.match(text, /<title>[^<]+<\/title>/);
    assert.match(text, /<meta name="description" content="[^"]+">/);
    assert.doesNotMatch(text, /undefined|\[object|NaN/, path);
  }
});
test('a hearing says what is missing and never that a listed witness did not speak', () => {
  const text = read('hearings/119522/index.html');
  assert.match(text, /A transcript\./);
  assert.doesNotMatch(text, /did not (?:speak|testify)/i);
});
test('a hearing never lists something as missing that its page links to', () => {
  const coverage = { recording: 'unknown', documents: 'unknown' };
  assert.deepEqual(gaps({ ...hearing, coverage }), ['A transcript. Many come out months later.']);
  assert.ok(gaps({ ...hearing, coverage, recordings: [] }).includes('A recording.'));
  assert.ok(gaps({ ...hearing, recordings: [] }).includes('The recording. One exists, but we have no link to it.'));
});
test('a meeting that was called off, or is still ahead, says so first and lists nothing as missing', () => {
  const bare = { ...hearing, date: '2026-12-10', witnesses: [], documents: [], recordings: [], coverage: {} };
  const off = hearingPage(site, viewOf(records), { ...bare, status: 'Postponed' });
  assert.ok(off.indexOf('Listed as postponed.') < off.indexOf('Was set for'));
  assert.match(off, /<title>Postponed: /);
  assert.match(off, /<meta name="description" content="Listed as postponed\. /);
  assert.doesNotMatch(off, /Not in our records|transcript|0 witnesses|0 documents|No witnesses/);
  assert.match(hearingPage(site, viewOf(records), { ...bare, date: '2026-12-30' }), /Set for a day after our newest records, which are from December 23, 2026\./);
  const held = hearingPage(site, viewOf(records), bare);
  assert.match(held, /No witnesses are on record\.[\s\S]*Not in our records/);
  assert.doesNotMatch(held, /0 witnesses|0 documents/);
});
test('a vote that failed with more yes than no says how many it needed, and the list of votes that stood out says what it leaves out', () => {
  const debate = { ...votes[0]!, id: 'senate-2-9', chamber: 'Senate' as const, number: 9, question: 'On the Cloture Motion', required: '3/5', yes: 52, no: 45, result: 'Cloture Motion Rejected' };
  const text = homePage(site, viewOf({ ...records, votes: [debate] }));
  assert.match(text, /Failed, needed 60</);
  const list = read('findings/index.html');
  assert.match(list, /Votes that stood out in this Congress/);
  assert.match(list, /unusual, not always important/);
  assert.match(list, /end debate aren’t counted/);
  const nominee = read('findings/119/senate-2-334/index.html');
  assert.match(nominee, /What happened<\/dt><dd>Rejected, 47 to 51\./);
  assert.ok(nominee.indexOf('What happened next') < nominee.indexOf('How sure are we?'));
});
test('a bill page names its Congress for searchers, and lists as missing only what could be there', () => {
  assert.match(read('bills/118/hr7866/index.html'), /<title>An Earlier Lending Act \(H\.R\. 7866, 118th Congress\)[\s\S]*content="H\.R\. 7866, 118th Congress: /);
  const page = read('bills/119/hr7866/index.html');
  assert.doesNotMatch(page, /A date for a vote|It may exist elsewhere|A few file/);
  const resolution = { ...nasa, id: '119-hres-900', type: 'hres', number: 900, actions: [{ date: '2026-05-06', text: 'Passed/agreed to in House: On agreeing to the resolution Agreed to without objection.' }] };
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  assert.doesNotMatch(billPage(site, viewOf({ ...records, bills: [resolution] }), resolution), /cost estimate/i);
});
test('a veto finding says what became of the bill the same day', () => {
  const next = (path: string): string => read(path).split('What happened next</h2>')[1]!.split('</section>')[0]!;
  assert.match(next('findings/119/veto-hr185/index.html'), /law/i);
});
test('an earlier Congress has its own lists, and its unfinished bills are over', () => {
  const page = read('bills/118/hr7866/index.html');
  assert.match(page, /No vote on it is on record before this Congress ended/);
  assert.match(page, /href="\/x\/bills\/118\/"/);
  assert.doesNotMatch(page, /waiting for a vote|still needs|A date for a vote/i);
  assert.match(read('bills/118/index.html'), /Every bill in the 118th Congress/);
  assert.match(read('index.html'), /Earlier Congresses[\s\S]*href="\/x\/bills\/118\/"/);
  assert.equal(read('bills/119/index.html'), read('bills/index.html'));
  assert.match(read('robots.txt'), /sitemap-118\.txt/);
});
test('a lawmaker’s page covers every Congress they served in, and names link to it', () => {
  const page = read('lawmakers/D000626/index.html');
  assert.match(page, /Representative for Ohio’s 8th District, Republican/);
  assert.match(page, /First took office on June 9, 2016\./);
  assert.match(page, /Missed 1 of 3 recorded votes\. Voted against most Republicans once\./);
  assert.match(page, /href="\/x\/bills\/119\/hr7866\/"[\s\S]*href="\/x\/bills\/118\/hr7866\/"/);
  for (const bill of ['119/hr7866', '118/hr7866']) assert.match(read(`bills/${bill}/index.html`), /href="\/x\/lawmakers\/D000626\/">Warren Davidson<\/a>/);
});
test('a member of Congress on a witness list links to their page', () => assert.match(read('hearings/119522/index.html'), /href="\/x\/lawmakers\/B001282\/">Andy Barr<\/a>/));
test('someone who left is never shown as in office, and a delegate’s empty record is explained', () => {
  assert.match(read('lawmakers/L000564/index.html'), /Former representative for California’s 1st District[\s\S]*and served until January 6, 2026/);
  assert.match(read('lawmakers/N000147/index.html'), /Delegate for the District of Columbia[\s\S]*can’t vote on passing bills/);
  assert.match(read('lawmakers/index.html'), /7 lawmakers in office/);
});
test('a finding has a lasting page that shows its evidence, its gaps and the bill', () => {
  const veto = read('findings/119/veto-hr185/index.html');
  assert.match(veto, /<h1>Congress made the Epstein Files Transparency Act II law over the president’s veto<\/h1>/);
  assert.match(veto, /href="\/x\/bills\/119\/hr185\/"/);
  assert.match(veto, /How sure are we\?[\s\S]*What we don’t know/);
  assert.match(veto, /Public Law 119-164/);
  const rejected = read('findings/119/senate-2-334/index.html');
  assert.match(rejected, /Republicans<\/span><\/td><td>47/);
  assert.match(rejected, /One member<?.* voted against most of their own party/);
  assert.match(read('bills/119/hr185/index.html'), /href="\/x\/findings\/119\/veto-hr185\/"/);
});
test('every public law number opens the law', () => {
  const link = '<a class="" href="https://www.congress.gov/119/plaws/publ164/PLAW-119publ164.pdf">';
  const bill = read('bills/119/hr185/index.html');
  assert.ok(bill.includes(`It became ${link}Public Law 119-164</a> on December 17, 2026`));
  assert.ok(bill.includes(`Became Public Law No: ${link}119-164</a>.`));
  assert.ok(read('findings/119/veto-hr185/index.html').includes(`It is on record as ${link}Public Law 119-164</a>.`));
  for (const path of pages) {
    const text = read(path).replace(/<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>|<a [^>]*>[\s\S]*?<\/a>/g, '');
    assert.doesNotMatch(text, /Public Law (?:No: ?)?\d/, path);
  }
  assert.equal(withLaw('Became Private Law No: 118-1. <b>', {}).text, 'Became Private Law No: 118-1. &lt;b&gt;');
});
test('the home page opens on looking up a bill, then what moved, who was heard and which votes stood out, with totals near the end', () => {
  const home = read('index.html');
  const at = ['data-search', 'id="yours"', 'id="bills"', 'id="hearings"', 'id="findings"', 'id="ask"', 'id="start"', 'id="earlier"'].map((s) => home.indexOf(s));
  assert.ok(at.every((n, i) => n > (at[i - 1] ?? 0)), at.join());
});
test('two records cannot take one address', () => assert.throws(() => writer.add(earlier), /Two pages/));

const site: Site = { base: '/x/', origin: 'https://example.test', current: 119, congress: 119, congresses: [119, 118], ended: false, asOf: records.asOf, releases: records.releases, assets: { css: 'site.css', js: 'site.js' } };

test('unsafe vote URLs are stripped from serialized JSON and never turned into links', async () => {
  const validUrl = 'https://clerk.house.gov/evs/2026/roll379.xml';
  const badUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https:alert(1)',
    'https://',
    'https://example.com/a b',
    'https://example.com/\x00',
    'https://example.com/\x1f',
    'https://example.com/\x7f',
    'https://example.com/\nfoo',
  ];
  for (const url of badUrls) assert.equal(safeUrl(url), undefined, JSON.stringify(url));
  assert.equal(safeUrl(validUrl), validUrl);

  const badVotes = [
    ...badUrls.map((url, i) => ({ ...votes[1]!, id: `senate-2-${901 + i}`, url })),
    { ...votes[1]!, id: 'senate-2-999', url: validUrl },
  ];
  const badRecords = {
    ...records,
    votes: badVotes,
  };
  const badView = viewOf(badRecords);

  const home = homePage(site, badView);
  assert.doesNotMatch(home, /javascript:|data:text\/html/i);

  const index = ballotIndex(badView, badVotes);
  for (let i = 0; i < badUrls.length; i += 1) assert.equal(index[i]![7], '');
  assert.equal(index.at(-1)![7], validUrl);

  // Exercise the real client rendering paths with hostile URLs injected directly into JSON.
  interface FakeNode {
    tag: string;
    href?: string;
    dataset?: Record<string, string>;
    children: (FakeNode | string)[];
    append: (...items: (FakeNode | string)[]) => void;
    replaceChildren: (...items: (FakeNode | string)[]) => void;
    addEventListener: (_type: string, _fn: () => void) => void;
    setAttribute: () => void;
  }
  const makeNode = (tag: string, props: Record<string, unknown> = {}): FakeNode => {
    const node: FakeNode = {
      tag, children: [],
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = [...items]; },
      addEventListener() {},
      setAttribute() {},
    };
    return Object.assign(node, props);
  };
  const findLinks = (node: FakeNode | string): string[] => {
    if (typeof node === 'string') return [];
    const own = node.tag === 'a' && typeof node.href === 'string' ? [node.href] : [];
    return [...own, ...node.children.flatMap(findLinks)];
  };
  const castBody = makeNode('tbody');
  const olderBtn = makeNode('button');
  const foundNote = makeNode('p');
  const ballotBox = makeNode('div', { dataset: { ballots: 'all' }, querySelector: (s: string) => (s === 'input' ? Object.assign(makeNode('input'), { value: '' }) : null), querySelectorAll: () => [] });
  const listeners = new Map<string, () => void>();
  olderBtn.addEventListener = (_type, fn) => { listeners.set('older', fn); };
  const clientUrls = [...badUrls, validUrl];
  const elements: Record<string, unknown> = {
    '.logo': { getAttribute: () => '/x/' },
    '[data-ballots]': ballotBox,
    '#ballots': { textContent: JSON.stringify({ 119: { House: 'Y'.repeat(clientUrls.length) } }) },
    '[data-cast]': castBody,
    '[data-older]': olderBtn,
    '[data-found]': foundNote,
  };
  const ballotRows = clientUrls.map((url, i) => [`2026-12-${String(20 - i).padStart(2, '0')}`, `Vote ${i}`, '', '', 'Passed', 1, 0, url, 1]);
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
    location: { search: '', pathname: '/', hash: '' },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
  });
  listeners.get('older')!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(findLinks(castBody), [validUrl]);
});

test('free-prose bill summaries and lobbying excerpts are wrapped in .no-words while official labels stay outside', () => {
  const summaryText = 'Requires a report on cloture and unanimous consent rules.';
  const lobbyText = 'H.R. 7866, lobbying on cloture and unanimous consent.';
  const billWithSummary = {
    ...lending,
    summary: { text: summaryText, version: 'Reported in House', date: '2026-11-24' },
    lobbying: { groups: 1, list: [{ ...lending.lobbying.list[0]!, text: lobbyText }] },
  };
  const movingWithSummary = {
    ...files,
    summary: { text: 'Directs release of records under unanimous consent.', version: 'Enrolled Bill', date: '2026-12-08' },
  };
  const view = viewOf({ ...records, bills: [billWithSummary, movingWithSummary, records.bills[2]!, records.bills[3]!] });

  const bill = billPage(site, view, billWithSummary);
  assert.ok(bill.includes(`<span class="no-words">${summaryText}</span> <span class="s">From Congress’s research service, for the version “Reported in House” of November 24, 2026.</span>`));
  assert.ok(bill.includes(`“<span class="no-words">${lobbyText}</span>” <a class="s" href="https://lda.senate.gov/filings/public/filing/x/print/">Read the filing</a>`));
  const wrapped = [...bill.matchAll(/<span class="no-words">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(wrapped, [summaryText, lobbyText]);
  assert.match(bill, /<dt>Where it stands<\/dt>/);
  assert.match(bill, /<h2>How it got here<\/h2>/);
  assert.match(bill, /<li>Reported in House, Nov 24, 2026<\/li>/);

  const home = homePage(site, view);
  assert.ok(home.includes(`<span class="no-words">${movingWithSummary.summary.text}</span> <span class="s">Official summary of the ${longDate(movingWithSummary.summary.date)} version.</span>`));
  const homeWrapped = [...home.matchAll(/<span class="no-words">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(homeWrapped, [movingWithSummary.summary.text]);

  const veto = view.findings.find((f) => f.kind === 'veto');
  assert.ok(veto);
  const finding = findingPage(site, view, veto);
  assert.ok(finding.includes(`<span class="no-words">${movingWithSummary.summary.text}</span> <span class="s">Official summary of the ${longDate(movingWithSummary.summary.date)} version.</span>`));
  const findingWrapped = [...finding.matchAll(/<span class="no-words">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(findingWrapped, [movingWithSummary.summary.text]);

  const wordsClient = readFileSync(new URL('../src/words-client.js', import.meta.url), 'utf8');
  const skip = /const SKIP = '([^']+)'/.exec(wordsClient)?.[1] ?? '';
  assert.ok(skip.split(',').includes('.no-words'), `words-client SKIP missing .no-words: ${skip}`);
});

test('changing only catalog releases leaves ended-Congress HTML byte-identical and updates only how-we-know and meta.json', () => {
  const releasesA = [
    { catalog: 'GovData Atlas', id: '111111111111aaaa' },
    { catalog: 'Congressional Tech', id: '222222222222bbbb' },
  ];
  const releasesB = [
    { catalog: 'Congressional Tech', id: '444444444444dddd' },
    { catalog: 'GovData Atlas', id: '333333333333cccc' },
  ];
  const dirA = mkdtempSync(join(tmpdir(), 'congress-rel-a-'));
  const dirB = mkdtempSync(join(tmpdir(), 'congress-rel-b-'));
  const writerA = new SiteWriter({ out: dirA, base: '/x/', congresses: [118, 119] });
  writerA.add({ ...earlier, releases: releasesA });
  writerA.add({ ...records, releases: releasesA });
  const writerB = new SiteWriter({ out: dirB, base: '/x/', congresses: [118, 119] });
  writerB.add({ ...earlier, releases: releasesB });
  writerB.add({ ...records, releases: releasesB });

  const allFiles = readdirSync(dirA, { recursive: true }).map(String).filter((p) => p.endsWith('.html') || p.endsWith('.json'));
  const changed = allFiles.filter((p) => !readFileSync(join(dirA, p)).equals(readFileSync(join(dirB, p))));
  assert.deepEqual(changed.sort(), ['data/meta.json', 'how-we-know/index.html']);

  for (const endedPage of ['bills/118/index.html', 'bills/118/hr7866/index.html', 'hearings/118/index.html', 'hearings/115522/index.html', 'votes/118/index.html', 'findings/118/index.html']) {
    assert.ok(readFileSync(join(dirA, endedPage)).equals(readFileSync(join(dirB, endedPage))), endedPage);
  }
  for (const htmlFile of allFiles.filter((p) => p.endsWith('.html'))) {
    const footer = /<footer[\s\S]*?<\/footer>/.exec(readFileSync(join(dirA, htmlFile), 'utf8'))?.[0] ?? '';
    assert.doesNotMatch(footer, /release <span class="num">/, htmlFile);
  }

  assert.deepEqual(JSON.parse(readFileSync(join(dirA, 'data/meta.json'), 'utf8')), {
    asOf: records.asOf,
    current: 119,
    congresses: [119, 118],
    releases: [
      { catalog: 'Congressional Tech', id: '222222222222bbbb' },
      { catalog: 'GovData Atlas', id: '111111111111aaaa' },
    ],
  });
  assert.deepEqual(JSON.parse(readFileSync(join(dirB, 'data/meta.json'), 'utf8')), {
    asOf: records.asOf,
    current: 119,
    congresses: [119, 118],
    releases: [
      { catalog: 'Congressional Tech', id: '444444444444dddd' },
      { catalog: 'GovData Atlas', id: '333333333333cccc' },
    ],
  });
  assert.match(readFileSync(join(dirA, 'how-we-know/index.html'), 'utf8'), /Congressional Tech release <span class="num">222222222222<\/span> · GovData Atlas release <span class="num">111111111111<\/span>/);
  assert.match(readFileSync(join(dirB, 'how-we-know/index.html'), 'utf8'), /Congressional Tech release <span class="num">444444444444<\/span> · GovData Atlas release <span class="num">333333333333<\/span>/);
});

test('the featured hearing needs no bill, and names guests before members of Congress', () => {
  const [member, guest] = [hearing.witnesses.at(-1)!, hearing.witnesses[0]!];
  assert.deepEqual(guestsFirst([member, guest]).map((w) => w.name), [guest.name, member.name]);
  const newer = { ...hearing, id: 'newer', date: '2026-12-01', billIds: [] };
  assert.equal(featuredHearing(viewOf({ ...records, hearings: [hearing, newer] }))?.id, 'newer');
  const onlyMembers = { ...newer, id: 'members', date: '2026-12-02', witnesses: [member, { ...member, key: 'd' }] };
  assert.equal(featuredHearing(viewOf({ ...records, hearings: [onlyMembers, hearing] }))?.id, hearing.id);
});

test('a summary of replaced text says so first, and a newer summary doesn’t', () => {
  const summary = { text: 'It is about something else.', date: '2026-03-10', version: 'Reported to House' };
  const pagesOf = (b: typeof nasa): string[] => {
    const v = viewOf({ ...records, bills: [lending, files, b, defense] });
    return [billPage(site, v, v.bills.get(b.id)!), homePage(site, v)];
  };
  const note = 'The Senate has since changed the text, and we have no summary of the new version.';
  for (const text of pagesOf({ ...nasa, replaced: true, summary })) {
    assert.ok(text.includes('What an earlier version did') && text.includes(note) && text.indexOf(note) < text.indexOf(summary.text));
  }
  for (const b of [{ ...nasa, summary }, { ...nasa, replaced: true, summary: { ...summary, version: 'Passed Senate' } }]) {
    for (const text of pagesOf(b)) assert.ok(text.includes(summary.text) && !text.includes(note));
  }
});
test('a bill says when an identical bill, or a law that holds its text, got further', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const twin = { ...defense, id: '119-s-185', type: 's', number: 185, title: 'Epstein Files Transparency Act', related: [{ id: files.id, tie: 'same' as const }, { id: nasa.id, tie: 'other' as const }, { id: '119-s-99999', tie: 'same' as const }] };
  const inside = { ...defense, related: [{ id: files.id, tie: 'within' as const }] };
  // Listed as identical once, before the other bill was filled with something else.
  const emptied = { ...lending, related: [{ id: files.id, tie: 'same' as const }] };
  const view = viewOf({ ...records, bills: [emptied, files, nasa, twin, inside] });
  const page = billPage(site, view, twin);
  assert.match(page, /Matching bill<\/dt><dd><a href="\/bills\/119\/hr185\/">H\.R\. 185<\/a>, listed as identical to this one, got further: it became <a [^>]*>Public Law 119-164/);
  assert.match(page, /<h2>Related bills<\/h2>[^]*H\.R\. 185[^]*Listed as identical\. Law, over a veto\.[^]*H\.R\. 7273/);
  assert.doesNotMatch(page, /99999/);
  assert.ok(page.indexOf('Matching bill') < page.indexOf('Where it stands'));
  assert.match(page, /<meta name="description" content="S\. 185, 119th Congress: H\.R\. 185, listed as identical to this one, got further: it became Public Law 119-164[^"<]*"/);
  assert.match(hearingPage(site, view, { ...hearing, billIds: [twin.id] }), /H\.R\. 185<\/a>, listed as identical to this one, got further/);
  assert.match(billPage(site, view, inside), /Inside another law<\/dt><dd>[^]*part of the <a [^>]*>Epstein Files Transparency Act II \(H\.R\. 185\)<\/a>, which became <a/);
  const law = billPage(site, view, files);
  assert.doesNotMatch(law, /Matching bill|Inside another law/);
  assert.match(law, /H\.R\. 11244[^]*<br><span class=\"s\">Listed as part of this law\. On its own: /);
  const changed = billPage(site, view, emptied);
  assert.doesNotMatch(changed, /Matching bill|Listed as identical\. /);
  assert.match(changed, /<h2>Related bills/);
});
test('titles tell a renamed bill from one that was emptied and refilled', () => {
  assert.ok(sameSubject('GLRI Act of 2025', 'GLRI Act of 2026'));
  assert.ok(!sameSubject('Taxpayer First Act', 'Great American Outdoors Act'));
  assert.ok(!sameSubject('Community College Student Success Act', 'College Affordability Act'));
  assert.ok(!sameSubject('RELIEVE Act', 'Making emergency supplemental appropriations for the fiscal year ending September 30, 2024, and for other purposes.'));
  assert.ok(!sameSubject('Homeless Veterans Coronavirus Response Act of 2020', 'Johnny Isakson and David P. Roe, M.D. Veterans Health Care and Benefits Improvement Act of 2020'));
});
test('a bill stopped in the second chamber is ahead of one still waiting in the first', () => {
  const failed = { ...defense, id: '119-hr-1', number: 1, title: 'Lending', related: [{ id: lending.id, tie: 'same' as const }], actions: [{ date: '2026-02-01', text: 'Passed/agreed to in House: On passage Passed by voice vote.' }, { date: '2026-03-01', text: 'Failed of passage/not agreed to in Senate: Failed.' }] };
  const view = viewOf({ ...records, votes: [], bills: [lending, failed] });
  assert.equal(carriedBy(view, failed), undefined);
  assert.equal(carriedBy(view, lending)?.bill.id, failed.id);
});
test('a listed match needs a bill that passed a chamber, and never comes from a resolution', () => {
  const passed = [{ date: '2025-03-06', text: 'Passed/agreed to in House: On agreeing to the resolution Agreed to.' }];
  const ties = (id: string) => [{ id, tie: 'same' as const }];
  const censure = { ...defense, id: '119-hres-1085', type: 'hres', number: 1085, title: 'Censuring Representative Example', related: ties('119-hres-189') };
  const other = { ...censure, id: '119-hres-189', number: 189, actions: passed, related: [] };
  const waiting = { ...defense, id: '119-s-7', type: 's', number: 7, title: lending.title, related: ties(lending.id) };
  const named = { ...defense, id: '119-s-8', type: 's', number: 8, title: files.title, related: [{ id: files.id, tie: 'within' as const }] };
  const view = viewOf({ ...records, bills: [censure, other, waiting, named, lending, files] });
  for (const b of [censure, waiting]) assert.equal(carriedBy(view, b), undefined);
  assert.deepEqual(view.relatedOf.get(censure.id)?.map((r) => r.tie), ['other']);
  // The record says only that the text is in the law, so the page must not call the two identical.
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  assert.match(billPage(site, view, named), /Matching bill<\/dt><dd>Congress’s research service lists this bill’s text as part of <a [^>]*>H\.R\. 185<\/a>, which has the same title and became/);
  assert.doesNotMatch(billPage(site, view, named), /Listed as identical|, listed as identical/);
});
test('a vetoed bill is not behind a twin that only reached the president', () => {
  const vetoed = { ...defense, id: '119-s-9', type: 's', number: 9, title: nasa.title, related: [{ id: nasa.id, tie: 'same' as const }], actions: [{ date: '2026-02-01', text: 'Passed/agreed to in Senate: Passed Senate.' }, { date: '2026-02-02', text: 'Passed/agreed to in House: On passage Passed.' }, { date: '2026-03-01', text: 'Vetoed by President.' }] };
  assert.equal(carriedBy(viewOf({ ...records, bills: [vetoed, nasa] }), vetoed), undefined);
});
test('an identical law beats another law with only a contained-in-law tie, even when hr sorts before s', () => {
  const law2025 = {
    ...files, id: '119-s-2392', type: 's', number: 2392, title: 'Veterans’ Compensation Cost-of-Living Adjustment Act of 2025',
    law: { number: '119-42', published: true, url: 'https://www.congress.gov/119/plaws/publ42/PLAW-119publ42.pdf' },
    actions: [{ date: '2025-11-25', text: 'Became Public Law No: 119-42.' }],
  };
  const law2026 = {
    ...files, id: '119-hr-8552', type: 'hr', number: 8552, title: 'Veterans’ Compensation Cost-of-Living Adjustment Act of 2026',
    law: { number: '119-149', published: true, url: 'https://www.congress.gov/119/plaws/publ149/PLAW-119publ149.pdf' },
    actions: [{ date: '2026-11-23', text: 'Became Public Law No: 119-149.' }],
  };
  const bill2025 = {
    ...defense, id: '119-hr-2138', type: 'hr', number: 2138, title: 'Veterans’ Compensation Cost-of-Living Adjustment Act of 2025',
    related: [{ id: law2026.id, tie: 'within' as const }, { id: law2025.id, tie: 'same' as const }],
  };
  const view = viewOf({ ...records, votes: [], bills: [bill2025, law2026, law2025] });
  assert.equal(carriedBy(view, bill2025)?.bill.id, law2025.id);
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  assert.match(billPage(site, view, bill2025), /S\. 2392<\/a>, listed as identical to this one, got further: it became <a [^>]*>Public Law 119-42/);

  const onlyWithin = { ...bill2025, related: [{ id: law2026.id, tie: 'within' as const }] };
  const withinView = viewOf({ ...records, votes: [], bills: [onlyWithin, law2026] });
  assert.doesNotMatch(billPage(site, withinView, onlyWithin), /which has the same title/);
  assert.match(billPage(site, withinView, onlyWithin), /Veterans’ Compensation Cost-of-Living Adjustment Act of 2026 \(H\.R\. 8552\)/);
});
test('sameTitle preserves years and short acronyms and rejects empty token sets', () => {
  assert.equal(sameTitle('Veterans’ Compensation Cost-of-Living Adjustment Act of 2025', 'Veterans’ Compensation Cost-of-Living Adjustment Act of 2026'), false);
  assert.equal(sameTitle('FY2025 Defense Act', 'FY2026 Defense Act'), false);
  assert.equal(sameTitle('P4 Act', 'TM Act of 2020'), false);
  assert.equal(sameTitle('AI Safety Act of 2025', 'VA Safety Act of 2025'), false);
  assert.equal(sameTitle('The Act', 'An Act'), false);
  assert.equal(sameTitle('', ''), false);
  assert.equal(sameTitle('AI Safety Act of 2025', 'The AI Safety Act, 2025'), true);
});
test('a held conferee meeting with no committee or witnesses omits an empty detail span', () => {
  const conferee = { ...hearing, id: '335180', type: 'Meeting', status: 'Held', title: 'Conferees meeting', committees: [], witnesses: [], billIds: [lending.id] };
  const view = viewOf({ ...records, hearings: [conferee] });
  const page = billPage(site, view, lending);
  assert.match(page, /Conferees meeting<\/a><\/b><\/div><\/li>/);
  assert.doesNotMatch(page, /<span class="s">\.<\/span>/);
});
test('a related bill with exactly the same title counts when it got further, later', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const passed = { ...defense, id: '119-s-5600', type: 's', number: 5600, title: nasa.title, related: [{ id: nasa.id, tie: 'other' as const }], actions: [{ date: '2025-06-01', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }] };
  const view = viewOf({ ...records, votes: [], bills: [passed, nasa] });
  assert.equal(carriedBy(view, passed)?.bill.id, nasa.id);
  const page = billPage(site, view, passed);
  assert.match(page, /Same title, further along<\/dt><dd><a [^>]*>H\.R\. 7273<\/a> has the same title and got further: it went to the president[^<]*\. The texts may differ\./);
  assert.ok(page.indexOf('Same title, further along') < page.indexOf('Where it stands'));
  // Another title, or a bill the chambers left behind, is only related.
  for (const b of [{ ...passed, title: 'Another Act' }, { ...passed, related: [] }]) {
    assert.equal(carriedBy(viewOf({ ...records, votes: [], bills: [b, nasa] }), b), undefined);
  }
});
test('a bill page says that no meeting is on record, and names one that was called off', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const none = billPage(site, viewOf({ ...records, hearings: [] }), lending);
  assert.match(none, /<h2>No record of<\/h2><ul class="plain"><li>Committee meetings that list this bill\./);
  assert.doesNotMatch(none, /<h2>Committee meetings that list it/);
  assert.ok(none.indexOf('<h2>How it got here') < none.indexOf('<h2>No record of<'));
  assert.doesNotMatch(none, /called off/);
  const off = { ...hearing, billIds: [lending.id], status: 'Canceled' };
  const canceled = billPage(site, viewOf({ ...records, hearings: [off] }), lending);
  assert.match(canceled, /<h2>Committee meetings that list it<\/h2><p class="s after">A meeting that listed it was called off: <a /);
  assert.doesNotMatch(canceled, /Committee meetings that list this bill/);
});
test('a renamed bill says so first, and its old votes, meetings and lobbying don’t borrow the new name', () => {
  const old = 'Lower Health Care Premiums for All Americans Act';
  const passed = { ...votes[0]!, id: 'house-1-349', number: 349, date: '2025-12-17', question: 'On Passage', result: 'Passed', yes: 216, no: 211, required: '1/2', billId: '119-hr-6703' };
  const parks = { ...lending, id: '119-hr-6703', number: 6703, title: 'America the Beautiful Act', replaced: true, nameIn: { House: old }, earlierName: { name: old, when: 'when the House passed it' }, summary: { text: 'It funds national parks.', date: '2026-12-15', version: 'Passed Senate' },
    actions: [{ date: '2025-12-17', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 216 - 211 (Roll no. 349).' }, { date: '2026-12-15', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.' }] };
  const view = viewOf({ ...records, bills: [parks], votes: [passed], hearings: [{ ...hearing, date: '2025-12-16', billIds: [parks.id] }] });
  const page = billPage(site, view, parks);
  assert.ok(page.indexOf('Earlier name</dt>') > 0 && page.indexOf('Earlier name</dt>') < page.indexOf('What it does</dt>'));
  assert.match(page, new RegExp(`Then called “${old}”`));
  assert.match(page, new RegExp(`which has covered both “${old}” and “America the Beautiful Act”`));
  const finding = findingPage(site, view, view.findings[0]!);
  assert.match(finding, new RegExp(`<h1>The ${old} passed the House, 216 to 211</h1>`));
  assert.match(finding, /America the Beautiful Act, H\.R\. 6703<\/a>\. At this vote it was called/);
  assert.doesNotMatch(finding, /national parks/);
  assert.match(finding, /What the bill said at the time\./);
  assert.match(voteRows(site, view, [passed]).text, new RegExp(`${old} \\(<span class="nw">H\\.R\\. 6703</span>, now America the Beautiful Act\\)`));
  assert.equal(ballotIndex(view, [passed])[0]![1], `${old} (now America the Beautiful Act)`);
  assert.match(hearingPage(site, view, view.records.hearings[0]!), new RegExp(`Then called “${old}”`));
});
test('a hearing page follows a bill into the matching bill that moved, and names the witnesses at the top', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const twin = { ...defense, id: '119-s-185', type: 's', number: 185, title: files.title, related: [{ id: files.id, tie: 'same' as const }], actions: [{ date: '2025-01-15', text: 'Read twice and referred to the Committee on the Judiciary.' }] };
  const view = viewOf({ ...records, votes: [], bills: [twin, files] });
  const page = hearingPage(site, view, { ...hearing, date: '2025-02-01', billIds: [twin.id] });
  assert.match(page, /<h2>What happened to the bills since<\/h2>[^]*H\.R\. 185<\/a>, listed as identical to this one, got further: it became/);
  // Nothing has moved since a later meeting.
  assert.doesNotMatch(hearingPage(site, view, { ...hearing, date: '2026-12-23', billIds: [twin.id] }), /What happened to the bills since/);
  const row = (n: number): string => /<dt>Witnesses<\/dt><dd>(.*?)<\/dd>/.exec(hearingPage(site, view, { ...hearing, billIds: [], witnesses: Array.from({ length: n }, (_, i) => ({ ...hearing.witnesses[0]!, name: `Person ${i + 1}` })) }))![1]!;
  assert.equal(row(1), 'Person 1 is on the committee’s list.');
  assert.equal(row(3), 'Person 1, Person 2 and Person 3 are on the committee’s list.');
  assert.equal(row(9), 'Person 1, Person 2, Person 3, Person 4 and 5 more are on the committee’s list.');
});
test('the lobbying section gives the groups first, and the error rate only where it was measured', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const lobbied = { ...lending, lobbying: { groups: 1, list: [{ client: 'Example Bankers', filings: 2, text: 'H.R. 7866', url: 'https://lda.senate.gov/x' }] } } as unknown as typeof lending;
  const page = billPage(site, viewOf({ ...records, bills: [lobbied] }), lobbied);
  assert.ok(page.indexOf('Example Bankers') < page.indexOf('A filing shows that a group lobbied'));
  assert.match(page, /Of 300 we checked, 4 had the wrong number, so open a filing before you cite it\./);
  const renamed = { ...lobbied, earlierName: { name: 'Old Act', when: 'when it was introduced' } };
  const other = billPage(site, viewOf({ ...records, bills: [renamed] }), renamed);
  assert.doesNotMatch(other, /Of 300/);
  assert.match(other, /which has covered both “Old Act” and/);
});
test('a bill page gives the party totals of a vote on passing it', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const v = records.votes.find((x) => x.billId === defense.id)!;
  const splits = new Map([[v.id, [{ party: 'Republican', yes: 200, no: 4 }, { party: 'Democrat', yes: 5, no: 212 }]]]);
  assert.match(billPage(site, viewOf({ ...records, splits }), defense), /Republicans: 200 yes, 4 no\. Democrats: 5 yes, 212 no\./);
  assert.doesNotMatch(billPage(site, viewOf(records), defense), /Republicans:/);
});
test('an unfinished bill says when it expires, and one that both chambers agreed to does not', () => {
  const site = { base: '/', congress: 119, current: 119, congresses: [119], asOf: '2026-12-23', assets: {} } as unknown as Site;
  const page = (actions: { date: string; text: string }[]) => { const bill = { ...lending, actions }; return billPage(site, viewOf({ ...records, bills: [bill], votes: [] }), bill); };
  const house = { date: '2026-12-01', text: 'Passed/agreed to in House: On passage Passed by voice vote.' };
  assert.match(page([house]), /It expires if it isn’t finished by January 3, 2027\./);
  assert.doesNotMatch(page([{ date: '2026-12-20', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }, house]), /It expires if/);
});
test('a bill still listed by its first name names the other chamber’s version in its lobbying note', () => {
  const access = 'Veterans Accessibility Advisory Committee Act of 2025';
  const save = 'SAVE America Act';
  const bill = {
    ...lending, id: '119-s-1383', type: 's', number: 1383, title: access, replaced: true, nameIn: { House: save },
    lobbying: { groups: 1, list: [{ client: 'Example Group', filings: 1, latest: '2026-03-01', text: 'S. 1383', url: 'https://lda.senate.gov/x' }] },
    actions: [{ date: '2026-02-11', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 69).' }],
  };
  const page = billPage(site, viewOf({ ...records, bills: [bill], votes: [] }), bill);
  assert.match(page, new RegExp(`Name in the House’s version</dt><dd>“${save}”`));
  assert.match(page, new RegExp(`which has covered both “${save}” and “${access}”`));
  assert.doesNotMatch(page, /Of 300/);
  const signed = { ...bill, actions: [{ date: '2026-04-01', text: 'Signed by President.' }, ...bill.actions] };
  assert.doesNotMatch(billPage(site, viewOf({ ...records, bills: [signed], votes: [] }), signed), /Name in the House’s version/);
});
test('certainty does not credit the rule check when the rule for passing had no data', () => {
  const noHistoryFiles = { ...files, actions: files.actions.filter((a) => !/over veto/i.test(a.text)) };
  const houseOverride = { ...votes[0]!, required: '' };
  const senateOverride = { ...votes[1]!, required: '' };
  const view = viewOf({ ...records, bills: [noHistoryFiles], votes: [houseOverride, senateOverride], ballots: new Map() });
  const veto = view.findings.find((f) => f.kind === 'veto')!;
  const htmlText = findingPage(site, view, veto);
  assert.match(htmlText, /<h2>How sure are we\?<\/h2><p class="lead">The one check we could run agrees\.<\/p>/);
  assert.doesNotMatch(htmlText, /fits the count and the rule for passing/);
  const withRule = viewOf({ ...records, bills: [noHistoryFiles], votes: [votes[0]!, votes[1]!], ballots: new Map() });
  assert.match(findingPage(site, withRule, withRule.findings.find((f) => f.kind === 'veto')!), /The result fits the count and the rule for passing\./);
});
test('lawmaker vote search scopes bill numbers by Congress and cancels pending filter switches on click', async () => {
  interface FakeNode {
    tag: string;
    value: string;
    textContent: string;
    hidden: boolean;
    dataset: Record<string, string>;
    attrs: Record<string, string>;
    children: (FakeNode | string)[];
    append: (...items: (FakeNode | string)[]) => void;
    replaceChildren: (...items: (FakeNode | string)[]) => void;
    addEventListener: (type: string, fn: (event?: unknown) => void) => void;
    setAttribute: (k: string, v: string) => void;
    closest: (sel: string) => FakeNode | null;
    querySelector?: (sel: string) => FakeNode | null;
    querySelectorAll?: (sel: string) => FakeNode[];
  }
  const makeNode = (tag: string, props: Partial<FakeNode> = {}): FakeNode => {
    const node: FakeNode = {
      tag, value: '', textContent: '', hidden: false, dataset: {}, attrs: {}, children: [],
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = [...items]; },
      addEventListener() {},
      setAttribute(k, v) { this.attrs[k] = v; },
      closest() { return null; },
      ...props,
    };
    return node;
  };
  const listeners = new Map<string, ((event?: unknown) => void)[]>();
  const listen = (node: FakeNode, key: string) => {
    node.addEventListener = (type, fn) => {
      const id = `${key}:${type}`;
      listeners.set(id, [...(listeners.get(id) ?? []), fn]);
    };
  };
  const castBody = makeNode('tbody');
  const olderBtn = makeNode('button');
  const foundNote = makeNode('p');
  const input = makeNode('input');
  const billsBtn = makeNode('button', { dataset: { show: 'bills' } });
  const allBtn = makeNode('button', { dataset: { show: 'all' } });
  const ballotBox = makeNode('div', {
    dataset: { ballots: 'bills' },
    querySelector: (s: string) => (s === 'input' ? input : null),
    querySelectorAll: (s: string) => (s === '[data-show]' ? [billsBtn, allBtn] : []),
  });
  listen(olderBtn, 'older');
  listen(input, 'input');
  listen(ballotBox, 'ballots');

  const elements: Record<string, unknown> = {
    '.logo': { getAttribute: () => '/x/' },
    '[data-ballots]': ballotBox,
    '#ballots': { textContent: JSON.stringify({ 119: { House: 'YY' } }) },
    '[data-cast]': castBody,
    '[data-older]': olderBtn,
    '[data-found]': foundNote,
  };
  const ballotRows = [
    ['2026-12-20', 'American Lending Fairness Act', 'bills/119/hr7866/', 'On Passage', 'Passed', 220, 200, 'https://clerk.house.gov/1', 1],
    ['2026-12-19', 'American Lending Fairness Act', 'bills/119/hr7866/', 'On Motion to Recommit', 'Failed', 200, 220, 'https://clerk.house.gov/2', 0],
  ];
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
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
    location: { search: '', pathname: '/', hash: '' },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => {},
    setTimeout: (fn: () => void) => { const id = nextTimer++; timers.set(id, fn); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
  });
  const flush = async () => { await new Promise((resolve) => setImmediate(resolve)); };

  // Searching an earlier Congress's bill number while viewing the 119th must not match 119th votes.
  input.value = 'H.R. 7866 118';
  for (const fn of listeners.get('input:input') ?? []) fn();
  for (const fn of [...timers.values()]) { timers.clear(); fn(); }
  await flush();
  assert.equal(castBody.children.length, 0);
  assert.match(foundNote.textContent, /No recorded vote matches that/);

  input.value = 'H.R. 7866 119';
  for (const fn of listeners.get('input:input') ?? []) fn();
  for (const fn of [...timers.values()]) { timers.clear(); fn(); }
  await flush();
  assert.equal(castBody.children.length, 2);

  // Clicking "On passing bills" within the debounce window must cancel the pending input timer and stay on bills.
  input.value = '';
  for (const fn of listeners.get('ballots:click') ?? []) fn({ target: { closest: () => billsBtn } });
  await flush();
  assert.equal(billsBtn.attrs['aria-pressed'], 'true');
  input.value = 'lending';
  for (const fn of listeners.get('input:input') ?? []) fn();
  assert.equal(timers.size, 1);
  for (const fn of listeners.get('ballots:click') ?? []) fn({ target: { closest: () => billsBtn } });
  assert.equal(timers.size, 0);
  await flush();
  assert.equal(billsBtn.attrs['aria-pressed'], 'true');
  assert.equal(allBtn.attrs['aria-pressed'], 'false');
  assert.equal(castBody.children.length, 1);
});
test('rankOf keeps agreed-to-by-both-chambers bills at rank 2 and single-chamber tributes at rank 5', () => {
  const clientCode = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  const rankOf = runInNewContext(`${clientCode.slice(0, clientCode.indexOf('/** Wait for a pause'))}\nrankOf;`, {
    document: { querySelector: () => ({ getAttribute: () => '/' }), createElement: () => ({ append() {} }) },
  }) as (row: string[]) => number;
  assert.equal(rankOf(['bills/119/hconres1/', 'Budget Resolution', 'Agreed to by both chambers', '2026-12-01', 'both', 'H.Con.Res. 1']), 2);
  assert.equal(rankOf(['bills/119/hres1/', 'Honoring Someone', 'Agreed to in the House', '2026-12-01', 'one', 'H.Res. 1']), 5);
  assert.equal(rankOf(['bills/119/sres1/', 'Honoring Someone', 'Agreed to in the Senate', '2026-12-01', 'one', 'S.Res. 1']), 5);
});
test('logo visible text matches its aria-label and the votes search input has a placeholder', () => {
  const home = read('index.html');
  const logo = /<a class="logo"[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(home);
  assert.ok(logo, 'missing .logo link');
  const visible = logo[2]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(visible, 'GovData Atlas Congress');
  assert.ok(logo[1]!.toLowerCase().includes(visible.toLowerCase()), `${logo[1]} does not contain ${visible}`);
  const votesHtml = read('votes/index.html');
  const placeholder = /<input[^>]*data-find="allvotes"[^>]*>/.exec(votesHtml)?.[0].match(/placeholder="([^"]+)"/)?.[1];
  assert.ok(placeholder && placeholder.trim().length > 0, 'missing /votes/ search placeholder');
});

test('header and footer include Rules, Data Catalog, COI & Privacy, and Report a mistake', () => {
  const home = read('index.html');
  const header = /<header[\s\S]*?<\/header>/.exec(home)?.[0] ?? '';
  const footer = /<footer[\s\S]*?<\/footer>/.exec(home)?.[0] ?? '';
  assert.match(header, /<nav class="sites"[^>]*>[\s\S]*href="https:\/\/govdataatlas\.com\/">Atlas<\/a>[\s\S]*href="https:\/\/rules\.govdataatlas\.com\/">Rules<\/a>[\s\S]*href="https:\/\/catalog\.govdataatlas\.com\/">Data Catalog<\/a>/);
  assert.doesNotMatch(header, />Open Data</);
  assert.match(footer, /href="https:\/\/rules\.govdataatlas\.com\/">Rules<\/a>/);
  assert.match(footer, /href="https:\/\/catalog\.govdataatlas\.com\/">Data Catalog<\/a>/);
  assert.match(footer, /href="https:\/\/govdataatlas\.com\/#\/about">COI &amp; Privacy<\/a>/);
  assert.match(footer, /href="https:\/\/govdataatlas\.com\/#\/report">Report a mistake<\/a>/);
  assert.match(footer, /href="\/x\/how-we-know\/">How we know<\/a>/);
});

test('CRA disapproval resolutions link to GovData Atlas Rules while ordinary bills do not', () => {
  const quotedCra = {
    ...defense, id: '119-sjres-197', type: 'sjres', number: 197,
    title: 'A joint resolution providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to "Multi-Pollutant Emissions Standards for Light-Duty Vehicles".',
  };
  const unquotedCra = {
    ...defense, id: '119-hjres-42', type: 'hjres', number: 42,
    title: 'Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Department of Energy relating to Energy Conservation Standards for Water Heaters.',
  };
  const agencyCra = {
    ...defense, id: '119-sjres-55', type: 'sjres', number: 55,
    title: 'Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Bureau of Consumer Financial Protection.',
  };
  const nonCraSjres = {
    ...defense, id: '119-sjres-1', type: 'sjres', number: 1,
    title: 'Proposing an amendment to the Constitution of the United States relating to term limits.',
  };
  assert.equal(craRulesUrl(quotedCra), 'https://rules.govdataatlas.com/?q=Multi-Pollutant%20Emissions%20Standards%20for%20Light-Duty%20Vehicles');
  assert.equal(craRulesUrl(unquotedCra), 'https://rules.govdataatlas.com/?q=Energy%20Conservation%20Standards%20for%20Water%20Heaters');
  assert.equal(craRulesUrl(agencyCra), 'https://rules.govdataatlas.com/?q=Bureau%20of%20Consumer%20Financial%20Protection');
  assert.equal(craRulesUrl(nonCraSjres), undefined);
  assert.equal(craRulesUrl(lending), undefined);

  const view = viewOf({ ...records, bills: [quotedCra, nonCraSjres, lending] });
  const craHtml = billPage(site, view, quotedCra);
  assert.match(craHtml, /<dt>Federal rule<\/dt><dd>This resolution challenges a federal agency rule\. <a class="" href="https:\/\/rules\.govdataatlas\.com\/\?q=Multi-Pollutant%20Emissions%20Standards%20for%20Light-Duty%20Vehicles">Look up the rule on GovData Atlas Rules<\/a>\.<\/dd>/);
  assert.doesNotMatch(billPage(site, view, nonCraSjres), /<dt>Federal rule<\/dt>/);
  assert.doesNotMatch(billPage(site, view, lending), /<dt>Federal rule<\/dt>/);
});

test('bill lobbying tables include Profile on Atlas links alongside official LDA filing links', () => {
  const billHtml = read('bills/119/hr7866/index.html');
  assert.match(billHtml, /<a class="s" href="https:\/\/lda\.senate\.gov\/filings\/public\/filing\/x\/print\/">Read the filing<\/a> · <a class="s" href="https:\/\/govdataatlas\.com\/#\/search\?q=Example%20%26%20Sons%20%3CBankers%3E">Profile on Atlas<\/a>/);
  const noUrlBill = { ...lending, lobbying: { groups: 1, list: [{ client: 'Acme Corp', filings: 1, latest: '2026-10-01', text: 'H.R. 7866' }] } };
  const noUrlHtml = billPage(site, viewOf({ ...records, bills: [noUrlBill] }), noUrlBill);
  assert.match(noUrlHtml, /” <a class="s" href="https:\/\/govdataatlas\.com\/#\/search\?q=Acme%20Corp">Profile on Atlas<\/a>/);
  assert.doesNotMatch(noUrlHtml, /· <a[^>]*>Profile on Atlas/);
});

test('bill identifiers wrap in .nw across tables and lists without breaking non-bill text', () => {
  assert.equal(nowrapBills('In committee. H.R. 8800').text, 'In committee. <span class="nw">H.R. 8800</span>');
  assert.equal(nowrapBills('Passed Senate. S.J.Res. 197 and S. 4668').text, 'Passed Senate. <span class="nw">S.J.Res. 197</span> and <span class="nw">S. 4668</span>');
  assert.equal(nowrapBills('U.S. 2026 budget').text, 'U.S. 2026 budget');
  assert.match(read('bills/index.html'), /<span class="nw">H\.R\. 7866<\/span>/);
  assert.match(read('lawmakers/D000626/index.html'), /<span class="nw">H\.R\. 7866<\/span>/);
  assert.match(read('bills/119/hr7866/index.html'), /<div class="k pg bill-pg">/);
});

test('hearing pages deduplicate documents already linked under Witnesses or How the committee voted', () => {
  const witnessDoc = { title: 'Kathleen Kraninger', kind: 'Written statement', url: 'https://docs.house.gov/x.pdf' };
  const voteDoc = { title: 'Committee Vote 1', kind: 'Committee vote', url: 'https://docs.house.gov/v.pdf' };
  const memoDoc = { title: 'Committee memo', kind: 'Support document', url: 'https://docs.house.gov/m.pdf' };
  const withDupes = {
    ...hearing,
    documents: [witnessDoc, witnessDoc, voteDoc, memoDoc, memoDoc],
  };
  const htmlWithOther = hearingPage(site, viewOf(records), withDupes);
  assert.match(htmlWithOther, /<h2>One other document<\/h2>/);
  assert.equal((htmlWithOther.match(/https:\/\/docs\.house\.gov\/m\.pdf/g) ?? []).length, 1);
  assert.equal((htmlWithOther.match(/https:\/\/docs\.house\.gov\/x\.pdf/g) ?? []).length, 1);
  assert.equal((htmlWithOther.match(/https:\/\/docs\.house\.gov\/v\.pdf/g) ?? []).length, 1);

  const witnessOnly = { ...hearing, documents: [witnessDoc] };
  const htmlWitnessOnly = hearingPage(site, viewOf(records), witnessOnly);
  assert.match(htmlWitnessOnly, /<h2>Other documents<\/h2><p class="lead">We have no other documents from this meeting\./);
  assert.equal((htmlWitnessOnly.match(/https:\/\/docs\.house\.gov\/x\.pdf/g) ?? []).length, 1);
});

test('homepage directory includes a Votes door alongside Bills, Hearings, and Lawmakers', () => {
  const home = read('index.html');
  const start = /<section class="sunk" id="start">[\s\S]*?<\/section>/.exec(home)?.[0] ?? '';
  assert.match(start, /<h3>Bills<\/h3>[\s\S]*href="\/x\/bills\/"/);
  assert.match(start, /<h3>Hearings<\/h3>[\s\S]*href="\/x\/hearings\/"/);
  assert.match(start, /<h3>Votes<\/h3>[\s\S]*href="\/x\/votes\/"/);
  assert.match(start, /<h3>Lawmakers<\/h3>[\s\S]*href="\/x\/lawmakers\/"/);
});
