import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { longDate } from '../src/facts.ts';
import { html, safeUrl } from '../src/html.ts';
import { billPage } from '../src/pages/bill.ts';
import { findingPage } from '../src/pages/finding.ts';
import { gaps } from '../src/pages/hearing.ts';
import { featuredHearing, homePage } from '../src/pages/home.ts';
import { ballotIndex } from '../src/pages/lawmaker.ts';
import { withLaw, type Site } from '../src/pages/layout.ts';
import { guestsFirst, viewOf } from '../src/view.ts';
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
  assert.deepEqual(gaps({ ...hearing, coverage }), ['A transcript. They often come out months later.']);
  assert.ok(gaps({ ...hearing, coverage, recordings: [] }).includes('A recording.'));
  assert.ok(gaps({ ...hearing, recordings: [] }).includes('A link to the recording. One exists.'));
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
  assert.match(read('lawmakers/L000564/index.html'), /Former representative for California’s 1st District[\s\S]*and left on January 6, 2026/);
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
test('the home page goes from what Congress did to who it heard from, with totals near the end', () => {
  const home = read('index.html');
  const at = ['data-search', 'id="yours"', 'id="bills"', 'id="findings"', 'id="hearings"', 'id="ask"', 'id="start"', 'id="earlier"'].map((s) => home.indexOf(s));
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
  const ballotBox = makeNode('div', { dataset: { ballots: 'all' }, querySelector: () => null, querySelectorAll: () => [] });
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
    { catalog: 'SpicyGov', id: '111111111111aaaa' },
    { catalog: 'Congressional Tech', id: '222222222222bbbb' },
  ];
  const releasesB = [
    { catalog: 'Congressional Tech', id: '444444444444dddd' },
    { catalog: 'SpicyGov', id: '333333333333cccc' },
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
      { catalog: 'SpicyGov', id: '111111111111aaaa' },
    ],
  });
  assert.deepEqual(JSON.parse(readFileSync(join(dirB, 'data/meta.json'), 'utf8')), {
    asOf: records.asOf,
    current: 119,
    congresses: [119, 118],
    releases: [
      { catalog: 'Congressional Tech', id: '444444444444dddd' },
      { catalog: 'SpicyGov', id: '333333333333cccc' },
    ],
  });
  assert.match(readFileSync(join(dirA, 'how-we-know/index.html'), 'utf8'), /Congressional Tech release <span class="num">222222222222<\/span> · SpicyGov release <span class="num">111111111111<\/span>/);
  assert.match(readFileSync(join(dirB, 'how-we-know/index.html'), 'utf8'), /Congressional Tech release <span class="num">444444444444<\/span> · SpicyGov release <span class="num">333333333333<\/span>/);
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
  const note = 'The Senate has since replaced the text, and we have no summary of the new version.';
  for (const text of pagesOf({ ...nasa, replaced: true, summary })) {
    assert.ok(text.includes('What an earlier version did') && text.includes(note) && text.indexOf(note) < text.indexOf(summary.text));
  }
  for (const b of [{ ...nasa, summary }, { ...nasa, replaced: true, summary: { ...summary, version: 'Passed Senate' } }]) {
    for (const text of pagesOf(b)) assert.ok(text.includes(summary.text) && !text.includes(note));
  }
});
