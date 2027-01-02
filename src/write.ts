/** Writes the whole site to a folder. Reads nothing from the network. */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeCommittees, type CommitteeEntry } from './committees.ts';
import { billPath, committeePath, hearingPath, seatedOn, votePath } from './facts.ts';
import type { ByteBreakdown } from './budget.ts';
import { chaptersOf, lawmakerPath, MAX_COSPONSORED, MAX_COSPONSORED_PRIOR, votesIn } from './lawmakers.ts';
import type { Lawmaker, Records } from './model.ts';
import { llmsText, tables } from './pages/ai.ts';
import { billPage } from './pages/bill.ts';
import { committeeIndex, committeePage, committeesPage } from './pages/committee.ts';
import { findingPage, findingsPage } from './pages/finding.ts';
import { hearingPage } from './pages/hearing.ts';
import { coverageOf, howPage, type Coverage } from './pages/how.ts';
import { homePage, totalsOf, type Totals } from './pages/home.ts';
import { ballotIndex, castRows, lawmakerIndex, lawmakerPage, lawmakersPage, type Written } from './pages/lawmaker.ts';
import { listPath, sortedReleases, topicPath, type Site } from './pages/layout.ts';
import { billIndex, billsPage, hearingIndex, hearingsPage, notFoundPage, searchPage, voteIndex, votesPage } from './pages/lists.ts';
import { indexOfTopic, topicPage, topicsPage } from './pages/topics.ts';
import { rollCallIndex, votePage } from './pages/vote.ts';
import { allTopics } from './topics.ts';
import { viewOf, type View } from './view.ts';
import { PATTERN, WORDS } from './words.ts';
import { readZips, zipGroups } from './zips.ts';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
/** Latin and Latin Extended cover every name in the records. */
const FONTS: [pkg: string, css: string][] = [
  ['@fontsource-variable/source-serif-4', 'index.css'], ['@fontsource-variable/inter', 'index.css'], ['@fontsource/ibm-plex-mono', '500.css'],
];

function fontCss(out: string): string {
  mkdirSync(join(out, 'assets/fonts'), { recursive: true });
  return FONTS.map(([pkg, file]) => {
    const root = dirname(require.resolve(`${pkg}/package.json`));
    const faces = readFileSync(join(root, file), 'utf8').match(/@font-face\s*{[^}]+}/g) ?? [];
    return faces.filter((face) => /latin(?:-ext)?-/.test(face)).map((face) => {
      const name = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(face)?.[1];
      if (!name) throw new Error(`No woff2 file in ${pkg}`);
      cpSync(join(root, 'files', name), join(out, 'assets/fonts', name));
      return face.replace(/src:[^;]+;/, `src:url(fonts/${name}) format('woff2');`);
    }).join('\n');
  }).join('\n');
}

/** In a block of its own, so its names can't clash with the rest of the page's script. */
const wordsScript = (): string =>
  `{\nconst WORDS = ${JSON.stringify(WORDS.map(({ id, word, means }) => ({ id, word, means })))};\nconst PATTERN = ${JSON.stringify(PATTERN)};\n${readFileSync(join(here, 'words-client.js'), 'utf8')}}\n`;

export interface WriteOptions {
  out: string;
  base?: string;
  origin?: string;
  /** Every Congress that will be added, in any order. The site opens on the newest. */
  congresses: readonly number[];
}

const NAMED_BUCKETS = new Set(['bills/', 'hearings/', 'committees/', 'lawmakers/', 'topics/', 'votes/', 'findings/', 'data/', 'assets/']);
function bucketOf(path: string): string {
  const slash = path.indexOf('/');
  if (slash > 0) {
    const first = path.slice(0, slash + 1);
    if (NAMED_BUCKETS.has(first)) return first;
  }
  return path.startsWith('sitemap-') ? 'sitemaps' : 'other';
}

/** Takes one Congress at a time, so only one has to sit in memory. */
export class SiteWriter {
  pages = 0;
  bytes = 0;
  readonly #out: string;
  readonly #shared: Pick<Site, 'base' | 'origin' | 'current' | 'congresses' | 'assets'>;
  readonly #totals: Totals[] = [];
  readonly #coverage: Coverage[] = [];
  readonly #added = new Set<string>();
  readonly #byType = new Map<string, number>();
  readonly #byCongress = new Map<string, number>();
  /** A lawmaker's page covers every Congress, so it is written with the last one. */
  readonly #lawmakers = new Map<string, { person: Lawmaker; chapters: Written[] }>();
  /** Committees span Congresses, so their pages are written with the newest Congress. */
  readonly #committees = new Map<string, CommitteeEntry>();

  constructor({ out, base = '/', origin = 'https://congress.govdataatlas.com', congresses }: WriteOptions) {
    this.#out = out;
    rmSync(out, { recursive: true, force: true });
    mkdirSync(join(out, 'assets'), { recursive: true });
    cpSync(join(here, '../public'), out, { recursive: true });
    const newestFirst = [...congresses].sort((a, b) => b - a);
    this.#shared = {
      base, origin, current: newestFirst[0]!, congresses: newestFirst,
      assets: {
        css: this.#asset('site', 'css', `${fontCss(out)}\n${readFileSync(join(here, 'site.css'), 'utf8')}`),
        js: this.#asset('client', 'js', `${['telemetry.js', 'search.js', 'client.js', 'ask.js'].map((file) => readFileSync(join(here, file), 'utf8').replace(/^export /gm, '')).join('\n')}\n${wordsScript()}`),
      },
    };
    this.#put('robots.txt', `User-agent: *\nAllow: /\n${newestFirst.map((c) => `Sitemap: ${origin}${base}sitemap-${c}.txt\n`).join('')}`);
  }

  /** Returns byte totals grouped by page type and by Congress (with unattributed sitewide files under `shared`). */
  breakdown(): ByteBreakdown {
    return { byType: Object.fromEntries(this.#byType), byCongress: Object.fromEntries(this.#byCongress) };
  }

  #put(path: string, text: string, congress?: number): void {
    // Two records with one address would silently replace each other.
    if (this.#added.has(path)) throw new Error(`Two pages have the address ${path}`);
    this.#added.add(path);
    const file = join(this.#out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    // As GitHub Pages receives it: a tar file gives each file and folder a header and fills up its last block.
    const size = 512 + Math.ceil(Buffer.byteLength(text) / 512) * 512 + (path.endsWith('/index.html') ? 512 : 0);
    this.bytes += size;
    const type = bucketOf(path);
    this.#byType.set(type, (this.#byType.get(type) ?? 0) + size);
    const group = congress === undefined ? 'shared' : String(congress);
    this.#byCongress.set(group, (this.#byCongress.get(group) ?? 0) + size);
    if (path.endsWith('.html')) this.pages += 1;
  }

  #asset(name: string, ext: string, text: string): string {
    const path = `assets/${name}-${createHash('sha256').update(text).digest('hex').slice(0, 10)}.${ext}`;
    this.#put(path, text);
    return path;
  }

  #keepLawmakers(site: Site, view: View): void {
    const { records } = view;
    const votes = { House: votesIn(records.votes, 'House'), Senate: votesIn(records.votes, 'Senate') };
    const maxCosponsored = records.congress === site.current ? MAX_COSPONSORED : MAX_COSPONSORED_PRIOR;
    for (const [id, chapter] of chaptersOf(view, votes, maxCosponsored)) {
      const chapters = this.#lawmakers.get(id)?.chapters ?? [];
      chapters.push({ ...chapter, castRows: castRows(site, view, chapter.latest) });
      this.#lawmakers.set(id, { person: view.lawmakers.get(id)!, chapters });
    }
    for (const chamber of ['House', 'Senate'] as const) {
      this.#put(`data/${records.congress}/${chamber.toLowerCase()}-votes.json`, JSON.stringify(ballotIndex(view, votes[chamber])), records.congress);
      this.#put(`data/${records.congress}/${chamber.toLowerCase()}-roll.json`, JSON.stringify(rollCallIndex(view, chamber)), records.congress);
    }
  }

  /** Add the newest Congress last: the home page counts the ones before it. */
  add(records: Records): void {
    const { congress, ended, asOf, releases } = records;
    const site: Site = { ...this.#shared, congress, ended, asOf, releases };
    const { base, origin, current } = site;
    const view = viewOf(records);
    const [bills, hearings] = [billIndex(view), hearingIndex(view)];
    const lists = { bills: billsPage(site, bills), hearings: hearingsPage(site, hearings), votes: votesPage(site, view), findings: findingsPage(site, view) };
    for (const [kind, text] of Object.entries(lists)) {
      // The numbered address also works for the newest Congress, so links to it last.
      this.#put(`${kind}/${congress}/index.html`, text, congress);
      if (congress === current) this.#put(`${kind}/index.html`, text);
    }
    this.#put(`data/${congress}/bills.json`, JSON.stringify(bills), congress);
    this.#put(`data/${congress}/hearings.json`, JSON.stringify(hearings), congress);
    this.#put(`data/${congress}/votes.json`, JSON.stringify(voteIndex(site, view)), congress);
    for (const [name, text] of Object.entries(tables(site, view))) this.#put(`data/${congress}/${name}`, text, congress);
    for (const bill of records.bills) this.#put(`${billPath(bill)}index.html`, billPage(site, view, bill), congress);
    for (const hearing of records.hearings) this.#put(`${hearingPath(hearing)}index.html`, hearingPage(site, view, hearing), congress);
    for (const vote of records.votes) this.#put(`${votePath(congress, vote)}index.html`, votePage(site, view, vote), congress);
    mergeCommittees(this.#committees, view.committees);
    this.#keepLawmakers(site, view);
    const people = congress === current ? [...this.#lawmakers.values()] : [];
    const committees = congress === current
      ? [...this.#committees.values()].sort((a, b) => (a.chamber === b.chamber ? a.fullName.localeCompare(b.fullName) : ({ Senate: 0, House: 1, Joint: 2 }[a.chamber] - { Senate: 0, House: 1, Joint: 2 }[b.chamber])))
      : [];
    const topics = allTopics(view);
    for (const facts of topics) {
      const { slug } = facts.topic;
      const index = indexOfTopic(facts, bills);
      const text = topicPage(site, view, facts, index);
      this.#put(`topics/${slug}/${congress}/index.html`, text, congress);
      if (congress === current) this.#put(`topics/${slug}/index.html`, text);
      this.#put(`data/${congress}/topics/${slug}.json`, JSON.stringify(index), congress);
    }
    if (congress === current) this.#put('topics/index.html', topicsPage(site, view, topics));
    for (const finding of view.findings) this.#put(`${finding.path}index.html`, findingPage(site, view, finding), congress);
    const paths = [
      ...(congress === current ? ['', 'how-we-know/', 'committees/', ...committees.map((c) => committeePath(c.slug)), 'lawmakers/', ...people.map(({ person }) => lawmakerPath(person.id))] : []),
      ...(['bills', 'hearings', 'votes', 'findings'] as const).map((kind) => listPath(site, kind)),
      ...(congress === current ? ['topics/'] : []),
      ...topics.map((t) => topicPath(site, t.topic.slug)),
      ...bills.map((b) => b[0]),
      ...hearings.map((h) => h[0]),
      ...records.votes.map((v) => votePath(congress, v)),
      ...view.findings.map((f) => f.path),
    ];
    this.#put(`sitemap-${congress}.txt`, paths.map((p) => `${origin}${base}${p}`).join('\n') + '\n', congress);
    this.#coverage.push(coverageOf(view));
    if (congress === current) {
      this.#put('how-we-know/index.html', howPage(site, [...this.#coverage].sort((a, b) => b.congress - a.congress)));
      const everyone = people.map(({ person }) => person);
      const everyoneMap = new Map(everyone.map((p) => [p.id, p]));
      const zips = zipGroups(readZips(), current);
      for (const [prefix, group] of zips) this.#put(`data/zips/${prefix}.json`, JSON.stringify(group));
      this.#put('committees/index.html', committeesPage(site, committees));
      this.#put('data/committees.json', JSON.stringify(committeeIndex(committees)));
      for (const committee of committees) this.#put(`${committeePath(committee.slug)}index.html`, committeePage(site, committee, everyoneMap));
      this.#put('lawmakers/index.html', lawmakersPage(site, everyone));
      this.#put('data/lawmakers.json', JSON.stringify(lawmakerIndex(everyone, seatedOn(current, asOf))));
      this.#put('data/meta.json', JSON.stringify({ asOf, current, congresses: [...site.congresses], releases: sortedReleases(releases) }));
      for (const { person, chapters } of people) this.#put(`${lawmakerPath(person.id)}index.html`, lawmakerPage(site, person, chapters.sort((a, b) => b.congress - a.congress)));
      this.#put('index.html', homePage(site, view, [...this.#totals].sort((a, b) => b.congress - a.congress), committees));
      this.#put('search/index.html', searchPage(site));
      this.#put('llms.txt', llmsText(site));
      this.#put('404.html', notFoundPage(site));
    }
    this.#totals.push(totalsOf(view));
  }
}
