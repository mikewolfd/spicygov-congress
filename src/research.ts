/** Picks the reports by Congress's research service that really discuss a bill, out of all that mention one. */
import type { Row } from './ddk.ts';
import { decode } from './facts.ts';
import type { Report } from './model.ts';

/** How the reports write each kind of bill, before its number. */
const WRITTEN: Record<string, string> = {
  hr: 'H\\. ?R\\.', s: 'S\\.', hjres: 'H\\. ?J\\. ?Res\\.', sjres: 'S\\. ?J\\. ?Res\\.',
  hconres: 'H\\. ?Con\\. ?Res\\.', sconres: 'S\\. ?Con\\. ?Res\\.', hres: 'H\\. ?Res\\.', sres: 'S\\. ?Res\\.',
};
/** Most of the 20,000 listed pairs are one passing mention. In a sample of 15 that named the bill this often, all dealt with it. */
const ENOUGH = 4;

const clean = (v: unknown): string => decode(String(v ?? '').replace(/<\/(?:p|li|td|tr|h\d|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
/** The text without the source notes under its charts, which name bills that the report says nothing about. */
const body = (summary: unknown): string => clean(summary).split('\n').filter((line) => !/^\s*(?:sources?|notes?)\b/i.test(line)).join('\n').replace(/[^\S\n]+/g, ' ');
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);

/** The day after which a report is about a later Congress's bill of the same number, or only looks back. */
const lastDay = (congress: number): string => `${1789 + congress * 2}-06-30`;
const firstDay = (congress: number): string => `${1787 + congress * 2}-01-03`;

/** By bill id, the newest report first. */
export function researchByBill(rows: readonly Row[], congress: number): Map<string, Report[]> {
  const newest = new Map<string, Row>();
  for (const row of rows) {
    const id = String(row.report_id);
    const had = newest.get(id);
    if (!had || dayAndTime(row.update_date) > dayAndTime(had.update_date)) newest.set(id, row);
  }
  const found = new Map<string, Report[]>();
  for (const [id, row] of newest) {
    const date = dayOf(row.published_date);
    if (!date || date > lastDay(congress) || !Array.isArray(row.related_materials)) continue;
    const listed = (row.related_materials as Row[]).map((m) => ({ congress: Number(m.congress), type: String(m.type).toLowerCase(), number: String(m.number) }));
    const title = clean(row.title).replace(/\s+/g, ' ').trim();
    let text: string | undefined;
    const done = new Set<string>();
    for (const { type, number, ...m } of listed) {
      const written = WRITTEN[type];
      const billId = `${congress}-${type}-${number}`;
      if (m.congress !== congress || !written || !/^\d+$/.test(number) || done.has(billId)) continue;
      done.add(billId);
      // Numbers start again with each Congress. When a report lists two bills with this one, it means the later.
      if (listed.some((o) => o.type === type && o.number === number && o.congress > congress && firstDay(o.congress) <= date)) continue;
      const name = new RegExp(`(?<![\\w.])(?<!\\bU\\. ?)${written} ?${number}(?![\\d]|,\\d)`, 'g');
      if (!name.test(title) && ((text ??= body(row.summary)).match(name)?.length ?? 0) < ENOUGH) continue;
      const list = found.get(billId) ?? [];
      list.push({ title, date, url: `https://www.congress.gov/crs-product/${id}` });
      found.set(billId, list);
    }
  }
  for (const list of found.values()) list.sort((a, b) => b.date.localeCompare(a.date));
  return found;
}
const dayAndTime = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ''));
