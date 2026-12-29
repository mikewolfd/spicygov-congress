/** TEMPORARY: counts what the review's proposals would touch, on the live tables. Writes no site. */
import { join } from 'node:path';
import { canBeLaw, isPassage, isConcurrence, isFinalText, isOverride, didPass, standingOf } from './facts.ts';
import { loadRecords, openCatalogs } from './load.ts';
import { viewOf, sameTitle, sameSubject, carriedBy } from './view.ts';
const cache = process.env.DDK_CACHE ?? join(import.meta.dirname, '..', '.cache');
const today = new Date().toISOString().slice(0, 10);
const catalogs = await openCatalogs(cache);
const T = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
const p = (...a: unknown[]): void => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
for (const congress of [119, 118, 117, 116]) {
  const records = await loadRecords({ ...catalogs, congress, newest: 119, today, cache, log: () => {} });
  const view = viewOf(records);
  const rows = await catalogs.gov.rows('congress_bills', ['bill_id', 'title', 'title_history'], { congress: { $eq: String(congress) } });
  if (congress === 119) p('SHAPE', rows.find((r) => r.bill_id === '119-hr-6703')!.title_history as object);
  const types = new Map<string, number>();
  let n = 0, voted = 0;
  for (const row of rows) {
    const bill = view.bills.get(T(row.bill_id));
    if (!bill) continue;
    const hist = (Array.isArray(row.title_history) ? row.title_history : []) as Record<string, unknown>[];
    for (const t of hist) types.set(T(t.title_type), (types.get(T(t.title_type)) ?? 0) + 1);
    const short = hist.filter((t) => /short title/i.test(T(t.title_type)) && !/portion/i.test(T(t.title_type)));
    const stages = new Map<string, string[]>();
    for (const t of short) stages.set(T(t.title_type), [...(stages.get(T(t.title_type)) ?? []), T(t.title)]);
    const odd = [...stages].filter(([, names]) => !names.some((x) => sameTitle(x, bill.title)));
    const rel = [...stages.values()].flat().some((x) => !sameTitle(x, bill.title));
    const votes = view.votesOf.get(bill.id) ?? [];
    if (!rel || !odd.length || ['committee', 'floor'].includes(view.standings.get(bill.id)!.group)) continue;
    n += 1;
    if (votes.length) voted += 1;
    p('NAMES', bill.id, bill.title.slice(0, 90), Object.fromEntries([...stages].map(([k, v]) => [k.replace(/Short Title\(?s?\)? as /i, ''), v.map((x) => x.slice(0, 70)).slice(0, 4)])), `lob ${bill.lobbying.groups}`, `sum ${bill.summary?.version ?? '-'} ${bill.summary?.date ?? ''}`, votes.filter((v) => isPassage(v) || isConcurrence(v)).slice(0, 5).map((v) => `${v.chamber[0]}${v.date} ${v.question.slice(0, 40)}: ${v.subject.slice(0, 60)}`));
  }
  p('NAMESCOUNT', congress, n, voted, [...types]);
  // Committee steps that the pattern misses.
  const near = new Map<string, [number, string]>();
  for (const b of records.bills) {
    const s = view.standings.get(b.id)!;
    if (s.steps[0]!.text !== 'No committee vote on record') continue;
    for (const a of b.actions) if (/\breported\b/i.test(a.text)) { const k = a.text.replace(/committee on [A-Z][\w, ]*?(?= reported|\.|$)/i, 'committee on X').replace(/\d+/g, '#').slice(0, 110); const had = near.get(k); near.set(k, [(had?.[0] ?? 0) + 1, had?.[1] ?? b.id]); }
  }
  p('REPORTED', congress, [...near].sort((a, b) => b[1][0] - a[1][0]).slice(0, 25));
  const say = records.bills.map((b) => ({ b, s: view.standings.get(b.id)! }));
  const ifs = say.filter(({ s }) => s.sentence.includes('If the second one'));
  p('IF', congress, ifs.length);
  for (const { b } of ifs.slice(0, 40)) p('IFBILL', b.id, b.actions.filter((a) => /passed|amend|message|concur|agreed|cloture/i.test(a.text)).slice(0, 12).map((a) => `${a.date} ${a.text.slice(0, 170)}`));
  const failed = say.filter(({ s }) => /^Failed in/.test(s.label));
  p('FAILED', congress, failed.length, failed.map(({ b, s }) => `${b.id} ${s.sentence.slice(0, 150)} | newest ${b.actions[0]?.date} ${b.actions[0]?.text.slice(0, 60)}`).slice(0, 60));
  // Same title among related bills.
  const base = (t: string): string => t.replace(/,? of (?:19|20)\d\d$/i, '');
  const far: Record<string, number> = { committee: 0, floor: 1, one: 2, stopped: 2, both: 3, president: 4, law: 5 };
  const twins = say.filter(({ b, s }) => canBeLaw(b.id) && !carriedBy(view, b)).flatMap(({ b, s }) => (view.relatedOf.get(b.id) ?? []).filter((r) => canBeLaw(r.bill.id) && (sameTitle(r.bill.title, b.title) || sameTitle(base(r.bill.title), base(b.title)))).map((r) => ({ b, s, r, t: view.standings.get(r.bill.id)! })).filter(({ t }) => far[t.group]! > Math.max(far[s.group]!, 1) && t.since > s.since));
  p('TWINS', congress, new Set(twins.map(({ b }) => b.id)).size, twins.filter(({ s }) => !['committee'].includes(s.group)).slice(0, 60).map(({ b, s, r, t }) => `${b.id} (${s.label}) -> ${r.bill.id} (${t.label}) ${b.title.slice(0, 60)}${sameTitle(b.title, r.bill.title) ? '' : ` ~ ${r.bill.title.slice(0, 60)}`}`), 'committee', twins.filter(({ s }) => s.group === 'committee').length);
  const both = new Map<string, number>();
  for (const { s } of say) if (s.group === 'both') { const k = s.sentence.replace(/\d[\d,]*/g, '#').slice(0, 130); both.set(k, (both.get(k) ?? 0) + 1); }
  p('BOTH', congress, [...both]);
  const q = new Map<string, number>();
  for (const v of records.votes) q.set(`${isPassage(v) || isConcurrence(v) || isFinalText(v) || isOverride(v) ? '*' : ' '}${v.chamber[0]} ${v.question.replace(/\d+/g, '#').slice(0, 70)}${didPass(v) ? '' : ''}`, (q.get(`${isPassage(v) || isConcurrence(v) || isFinalText(v) || isOverride(v) ? '*' : ' '}${v.chamber[0]} ${v.question.replace(/\d+/g, '#').slice(0, 70)}`) ?? 0) + 1);
  p('QUESTIONS', congress, [...q].sort((a, b) => b[1] - a[1]).slice(0, 45));
  p('NOSUMMARY', congress, records.bills.filter((b) => !b.summary).length, records.bills.length);
}
void standingOf; void sameSubject;
throw new Error('Counted. This branch never writes a site.');
