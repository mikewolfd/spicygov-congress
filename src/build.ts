/** Reads the live tables and writes the whole site to dist/. */
import { join } from 'node:path';
import { budgetForHost, checkBudget } from './budget.ts';
import { congressOn } from './facts.ts';
import { loadRecords, openCatalogs } from './load.ts';
import type { Records } from './model.ts';
import { isNew, shortfall } from './opening.ts';
import { SiteWriter } from './write.ts';

const root = join(import.meta.dirname, '..');
/** The first Congress with committee meetings on record for both chambers. */
const FIRST = 116;
const started = Date.now();
const log = (line: string): void => console.log(`${((Date.now() - started) / 1000).toFixed(0)}s ${line}`);

const today = process.env.TODAY ?? new Date().toISOString().slice(0, 10);
const cache = process.env.DDK_CACHE ?? join(root, '.cache');
const catalogs = await openCatalogs(cache);
log(Object.values(catalogs).map((c) => `${c.name} ${c.releaseId.slice(0, 12)}`).join(', '));

const load = (congress: number, newest: number): Promise<Records> => {
  log(`${congress}th Congress`);
  return loadRecords({ ...catalogs, congress, newest, today, cache, log });
};
let newest = congressOn(today);
/** A new Congress is small, so it is read first. Until it has enough on record, the site stays on the one before. */
let opening: Records | undefined;
if (isNew(newest, today)) {
  opening = await load(newest, newest);
  const short = shortfall(opening, today);
  if (short) {
    log(`Staying on the ${newest - 1}th Congress. ${short}`);
    [opening, newest] = [undefined, newest - 1];
  }
}
const congresses = Array.from({ length: newest - FIRST + 1 }, (_, i) => FIRST + i);
const writer = new SiteWriter({ out: join(root, 'dist'), congresses, base: process.env.SITE_BASE ?? '/', ...(process.env.SITE_ORIGIN ? { origin: process.env.SITE_ORIGIN } : {}) });
for (const congress of congresses) {
  const records = opening?.congress === congress ? opening : await load(congress, newest);
  const short = shortfall(records, today);
  if (short) throw new Error(short);
  writer.add(records);
}
const budgetOptions = budgetForHost(process.env.SITE_HOST, { warn: process.env.WARN_BYTES, most: process.env.MOST_BYTES });
const budget = checkBudget(writer.bytes, writer.breakdown(), budgetOptions);
log(`${writer.pages} pages, ${(writer.bytes / 1e6).toFixed(0)} MB (${budgetOptions.label})\n${budget.breakdown}`);
if (budget.level === 'over') throw new Error(budget.message);
if (budget.level === 'warn') console.warn(budget.message);
