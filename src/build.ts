/** Reads the live tables and writes the whole site to dist/. */
import { join } from 'node:path';
import { congressOn, congressYears } from './facts.ts';
import { loadRecords, openCatalogs } from './load.ts';
import { SiteWriter } from './write.ts';

const root = join(import.meta.dirname, '..');
/** The first Congress with committee meetings on record for both chambers. */
const FIRST = 116;
/** GitHub Pages refuses a larger site. Past this, start from a later Congress or make the pages smaller. */
const MOST_BYTES = 1_000_000_000;
const started = Date.now();
const log = (line: string): void => console.log(`${((Date.now() - started) / 1000).toFixed(0)}s ${line}`);

const today = process.env.TODAY ?? new Date().toISOString().slice(0, 10);
const cache = process.env.DDK_CACHE ?? join(root, '.cache');
const current = congressOn(today);
const congresses = Array.from({ length: current - FIRST + 1 }, (_, i) => FIRST + i);

const catalogs = await openCatalogs(cache);
log(Object.values(catalogs).map((c) => `${c.name} ${c.releaseId.slice(0, 12)}`).join(', '));
const writer = new SiteWriter({ out: join(root, 'dist'), congresses, base: process.env.SITE_BASE ?? '/', ...(process.env.SITE_ORIGIN ? { origin: process.env.SITE_ORIGIN } : {}) });
for (const congress of congresses) {
  log(`${congress}th Congress`);
  const records = await loadRecords({ ...catalogs, congress, today, cache, log });
  /** A half-empty release must never replace a good site. What to expect grows through the two years. */
  const share = Math.min(1, (Date.parse(today) - Date.parse(congressYears(congress).start)) / (730 * 86_400_000));
  const least: [string, number, number][] = [['bills', records.bills.length, 12_000], ['votes', records.votes.length, 900], ['meetings', records.hearings.length, 1_500]];
  for (const [name, found, full] of least) if (found < full * share ** 2) throw new Error(`Only ${found} ${name} for Congress ${congress}. Expected at least ${Math.ceil(full * share ** 2)}.`);
  writer.add(records);
}
log(`${writer.pages} pages, ${(writer.bytes / 1e6).toFixed(0)} MB`);
if (writer.bytes > MOST_BYTES) throw new Error('The site is larger than GitHub Pages allows.');
