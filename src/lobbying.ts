/** Which groups reported lobbying on which bill, read from the words of their filings. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Catalog, Row } from './ddk.ts';
import type { Lobbying } from './model.ts';

const BILL = /(?<![A-Za-z0-9.]|\bU\. )(H\.?\s?R\.?|S\.?|H\.?\s?J\.?\s?Res\.?|S\.?\s?J\.?\s?Res\.?|H\.?\s?Con\.?\s?Res\.?|S\.?\s?Con\.?\s?Res\.?|H\.?\s?Res\.?|S\.?\s?Res\.?)\s*(?:No\.?\s*)?(\d{1,5})\b(?!\s*(?:million|billion|%))/gi;
/** Where a text writes a bill's number. A small "s" is often something else: "the City's 2026 priorities", "401(k)s. 27", "s. 301 tariffs". */
function* billsIn(text: string): Generator<RegExpExecArray> {
  for (const m of text.matchAll(BILL)) {
    const end = m.index + m[0].length;
    // "File No. S7-10-21" is the SEC's, and "S. 7.22" is a slip for some other number.
    if (/^s/i.test(m[1]!) && /^(?:-\d+-|\.)\d/.test(text.slice(end))) continue;
    if (m[1]!.startsWith('s') && (/[’'‘`´)]$/.test(text.slice(0, m.index))
      || (/^(?:201|232|301|337)$/.test(m[2]!) && /\b(?:tariffs?|trade|section|investigations?)\b/i.test(text.slice(Math.max(0, m.index - 60), end + 60))))) continue;
    yield m;
  }
}
/** Bill numbers start again with every Congress, and filings often name the one they mean. */
const CONGRESS = /\b(1[0-2]\d)(?:th|st|nd|rd)\b(?!\s+anniversary)/i;

/** The bills a filing's text names, leaving out any it places in another Congress. */
export function billsNamed(text: string, congress: number): string[] {
  const found = new Set<string>();
  for (const m of billsIn(text)) {
    const end = m.index + m[0].length;
    const rest = text.slice(end, end + 96).split(/[;\n]/)[0]!;
    const stated = CONGRESS.exec(rest);
    if (stated && stated.index < 60 && Number(stated[1]) !== congress) continue;
    // "H.R. 1 of 2017" is another Congress's H.R. 1.
    const year = /^\s*(?:of\s+|\()(20\d\d)\b/.exec(rest)?.[1];
    if (year && Math.floor((Number(year) - 1789) / 2) + 1 !== congress) continue;
    found.add(`${congress}-${m[1]!.toLowerCase().replace(/[^a-z]/g, '')}-${Number(m[2])}`);
  }
  return [...found];
}

const PLAIN_WORDS = new Set(['act', 'the', 'of', 'and', 'for', 'to', 'in', 'a', 'an', 'on', 'by', 'with', 'our', 'america', 'american', 'national', 'federal']);
const wordsOf = (title: string): string[] => title.toLowerCase().match(/[a-z]{2,}/g)?.filter((w) => !PLAIN_WORDS.has(w)) ?? [];
/** Words too common in titles and filings to tell two bills apart. */
const COMMON = new Set(['bill', 'united', 'states', 'other', 'purposes', 'amend', 'title', 'code', 'provide', 'public', 'law', 'fiscal', 'year', 'appropriations', 'authorization', 'resolution', 'provisions', 'related', 'all', 'support', 'issues']);

/** True when the filing gives this number a title that shares no word with any the bill has had. */
export function namesAnother(description: string, bill: string, titles: readonly string[]): boolean {
  const flat = description.replace(/\s+/g, ' ');
  const [, type, number] = bill.split('-');
  const known = new Set(titles.flatMap(wordsOf));
  let other = false;
  for (const m of billsIn(flat)) {
    if (m[1]!.toLowerCase().replace(/[^a-z]/g, '') !== type || String(Number(m[2])) !== number) continue;
    const title = /^[\s,:\-–—("“]*((?:the )?[A-Z][A-Za-z'’&,\- ]{3,100}? Act)\b/.exec(flat.slice(m.index + m[0].length))?.[1];
    // Some filings put the name first: "CIRCUIT Act HR 4128".
    const before = / Act[\s,(–—-]*$/.test(flat.slice(0, m.index)) ? wordsOf(flat.slice(Math.max(0, m.index - 80), m.index).split(/[;.]/).at(-1)!) : [];
    if (before.some((w) => known.has(w))) return false;
    const words = title ? wordsOf(title) : [];
    if (!words.length || words.some((w) => known.has(w))) return false;
    other = true;
  }
  return other;
}

const NUMBER = String.raw`(?:H\.?\s?R\.?|S\.?)\s*\d{1,5}\b`;
const NAME = String.raw`[A-Z0-9][\w'’.&\-]*(?:[ ,]+(?:[A-Z0-9][\w'’.&\-]*|of|the|and|for|to|in|an?|on|our|with|by|from|or|at)){0,14}? Act\b`;
/** "S. 257 / H.R. 1611: Rural Therapy Act" and "Rural Therapy Act (S. 257/H.R. 1611)". */
const NAME_AFTER = new RegExp(`^(?:\\s*(?:/|&|and\\b|,)\\s*${NUMBER})*[\\s,:\\-–—("“'.]*(?:the )?(${NAME})`);
const NAME_BEFORE = new RegExp(`(${NAME})(?: of 20\\d\\d)?\\s*\\((?:${NUMBER}\\s*(?:/|&|and|,)\\s*)*$`);
/** A title as filings and Congress both write it, without its year or punctuation. */
export const plainTitle = (title: string): string => title.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '').replace(/(?: of)? 20\d\d$/, '');
/** True for the slips people make in copying a number: one digit wrong, missing or added, two swapped, or the other chamber's letters. */
export function slip(a: string, b: string): boolean {
  const [, type, m] = a.split('-') as [string, string, string];
  const [, other, n] = b.split('-') as [string, string, string];
  if (type !== other || m === n) return type !== other && m === n;
  if ([...m].sort().join('') === [...n].sort().join('')) return true;
  const [long, short] = m.length >= n.length ? [m, n] : [n, m];
  let at = 0;
  while (at < short.length && long[at] === short[at]) at++;
  return long.length - short.length < 2 && long.slice(at + 1) === short.slice(long.length === short.length ? at + 1 : at);
}
/** When the filing gives this number another bill's exact title: a "slip" in the number, or the same number from an "other" Congress. */
export function misnumbered(description: string, bill: string, titles: readonly string[], owners: ReadonlyMap<string, readonly string[]>): 'slip' | 'other' | undefined {
  const flat = description.replace(/\s+/g, ' ');
  const [congress, type, number] = bill.split('-');
  // A bill with only a long official title may go by a name we don't have.
  if (titles.every((t) => /^(?:to|an? (?:bill|act)) /i.test(t))) return undefined;
  const known = new Set(titles.flatMap(wordsOf).filter((w) => w === 'appropriations' || !COMMON.has(w)));
  let found: 'slip' | 'other' | undefined;
  for (const m of billsIn(flat)) {
    if (m[1]!.toLowerCase().replace(/[^a-z]/g, '') !== type || String(Number(m[2])) !== number) continue;
    const end = m.index + m[0].length;
    const before = flat.slice(Math.max(0, m.index - 160), m.index).split(';').at(-1)!;
    // Its own title on either side settles it. "FY 2024 Appropriations HR 4394" is how filings name a spending bill.
    if (wordsOf(`${before.slice(-110)} ${flat.slice(end, end + 160).split(';')[0]!}`).some((w) => known.has(w))) return undefined;
    const name = NAME_BEFORE.exec(before)?.[1] ?? NAME_AFTER.exec(flat.slice(end, end + 220))?.[1];
    if (!name) continue;
    const ids = owners.get(plainTitle(name)) ?? [];
    if (ids.some((id) => id !== bill && id.endsWith(`-${type}-${number}`))) found = 'other';
    else if (ids.some((id) => id.startsWith(`${congress}-`) && slip(bill, id))) found ??= 'slip';
  }
  return found;
}

/** The same bill’s number in the other chamber, as in "H.R. 7428/S. 3806 - SECURES Act" or "SECURES Act (S. 3806/H.R. 7428)". */
const TWIN_AFTER = /^\s*(?:\/|&|and\b)\s*(?:H\.?\s?R\.?|S\.?)\s*\d{1,5}\b(?!\s*\))/i;
const TWIN_BEFORE = /\(\s*(?:H\.?\s?R\.?|S\.?)\s*\d{1,5}\s*(?:\/|&|and)\s*$/i;
const NEXT_BILL = /[;\n]|\b(?:H\.?\s?R\.?|S\.)\s*\d/i;
/** Filings go on citing a famous bill for years, by a number the next Congress has given to another one. */
export function whichCongress(description: string, bill: string, titles: readonly string[], earlier: readonly string[]): 'this' | 'earlier' | 'unsaid' {
  const [congress, type, number] = bill.split('-');
  const near = new Set<string>();
  let enacted = false;
  for (const m of billsIn(description)) {
    if (m[1]!.toLowerCase().replace(/[^a-z]/g, '') !== type || String(Number(m[2])) !== number) continue;
    const end = m.index + m[0].length;
    const after = description.slice(end, end + 130).replace(TWIN_AFTER, '').slice(0, 110).split(NEXT_BILL)[0]!;
    const before = description.slice(Math.max(0, m.index - 100), m.index).replace(TWIN_BEFORE, '').slice(-80).split(/[;\n]|\d{3,5}/).at(-1)!;
    const law = /\b(?:P\.?\s?L\.?|public law)\s*(?:no\.?\s*)?(1[0-2]\d)-\d/i.exec(after);
    if (law && law[1] !== congress) enacted = true;
    for (const w of wordsOf(`${before} ${after}`)) near.add(w);
  }
  const telling = (title: string): string[] => [...new Set(wordsOf(title))].filter((w) => w.length > 2 && !COMMON.has(w));
  if (titles.flatMap(telling).some((w) => near.has(w))) return 'this';
  if (enacted) return 'earlier';
  return earlier.some((title) => {
    const words = telling(title);
    return words.length > 0 && words.filter((w) => near.has(w)).length >= Math.min(2, words.length);
  }) ? 'earlier' : 'unsaid';
}

interface Filing { client: string; posted: string; url: string; registration: boolean; }
/** RR registers a client and RA amends that. Every other type reports a quarter's work. */
export const isRegistration = (type: string): boolean => /^R/i.test(type);
/** An amended report repeats the one it replaces, so the newest counts. A registration never replaces a report, even when it is filed later. */
export const replaces = (filing: Pick<Filing, 'posted' | 'registration'>, known?: Pick<Filing, 'posted' | 'registration'>): boolean =>
  !known || (filing.registration === known.registration ? filing.posted > known.posted : known.registration);
export type LobbyingByBill = Record<string, { groups: number; list: Lobbying[] }>;

/** The most filings first. A page lists this many groups and states the total. */
export const GROUPS_LISTED = 60;
/** Raise this when the rules above change, so saved results are worked out again. */
const RULES = 13;

const text = (v: unknown): string => String(v ?? '').trim();
/** Filings give most client names in capitals. They are shown as filed. */
const clientKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:the|inc|llc|corp|corporation|ltd|co|company)\b/g, '').replace(/\s+/g, ' ').trim();

export async function lobbyingByBill(gov: Catalog, congress: number, years: number[], bills: ReadonlyMap<string, { introduced: string; titles: string[]; earlier: string[] }>, owners: ReadonlyMap<string, readonly string[]>, cache: string): Promise<LobbyingByBill> {
  const key = [RULES, congress, gov.version('lobbying_filings').slice(0, 16), gov.version('lobbying_activities').slice(0, 16), gov.version('congress_bills').slice(0, 16)].join('-');
  const saved = join(cache, `lobbying-${key}.json`);
  if (existsSync(saved)) return JSON.parse(readFileSync(saved, 'utf8')) as LobbyingByBill;

  const newest = new Map<string, { id: string; filing: Filing }>();
  const columns = ['filing_uuid', 'filing_year', 'filing_period', 'filing_type', 'dt_posted', 'registrant_id', 'client_id', 'client_name', 'url'];
  for await (const batch of gov.batches('lobbying_filings', columns)) {
    for (const row of batch) {
      if (!years.includes(Number(row.filing_year))) continue;
      const posted = row.dt_posted instanceof Date ? row.dt_posted.toISOString() : text(row.dt_posted);
      const quarter = [row.registrant_id, row.client_id, row.filing_year, row.filing_period].map(text).join('|');
      const filing: Filing = { client: text(row.client_name), posted, url: text(row.url), registration: isRegistration(text(row.filing_type)) };
      if (replaces(filing, newest.get(quarter)?.filing)) newest.set(quarter, { id: text(row.filing_uuid), filing });
    }
  }
  const filings = new Map([...newest.values()].map(({ id, filing }) => [id, filing]));

  const told = new Map<string, { this: number; earlier: number; unsaid: number; named: Set<string> }>();
  const groups = new Map<string, Map<string, { client: string; ids: Set<string>; latest: string; text: string; url: string }>>();
  for await (const batch of gov.batches('lobbying_activities', ['filing_uuid', 'description'])) {
    for (const row of batch as Row[]) {
      const id = text(row.filing_uuid);
      const filing = filings.get(id);
      if (!filing) continue;
      const description = text(row.description);
      for (const bill of billsNamed(description, congress)) {
        const known = bills.get(bill);
        // A filing cannot be about a bill that did not exist yet.
        if (!known || filing.posted.slice(0, 10) < known.introduced || namesAnother(description, bill, known.titles)) continue;
        const wrong = misnumbered(description, bill, known.titles, owners);
        if (wrong === 'slip') continue;
        const which = wrong ? 'earlier' : whichCongress(description, bill, known.titles, known.earlier);
        let tally = told.get(bill);
        if (!tally) told.set(bill, tally = { this: 0, earlier: 0, unsaid: 0, named: new Set() });
        tally[which] += 1;
        if (which === 'earlier') continue;
        if (which === 'this') tally.named.add(clientKey(filing.client));
        let clients = groups.get(bill);
        if (!clients) groups.set(bill, clients = new Map());
        const clientId = clientKey(filing.client);
        const seen = clients.get(clientId);
        if (!seen) clients.set(clientId, { client: filing.client, ids: new Set([id]), latest: filing.posted, text: description, url: filing.url });
        else {
          seen.ids.add(id);
          if (filing.posted > seen.latest) Object.assign(seen, { client: filing.client, latest: filing.posted, text: description, url: filing.url });
        }
      }
    }
  }
  const result: LobbyingByBill = {};
  for (const [bill, clients] of groups) {
    // When most filings mean the older bill, a bare number is no sign that a group meant this one.
    const tally = told.get(bill)!;
    if (tally.earlier > tally.this) for (const id of clients.keys()) if (!tally.named.has(id)) clients.delete(id);
    if (!clients.size) continue;
    const list = [...clients.values()]
      .map((c): Lobbying => ({ client: c.client, filings: c.ids.size, latest: c.latest.slice(0, 10), text: around(c.text, bill), url: c.url }))
      .sort((a, b) => b.filings - a.filings || b.latest.localeCompare(a.latest) || a.client.localeCompare(b.client));
    result[bill] = { groups: list.length, list: list.slice(0, GROUPS_LISTED) };
  }
  mkdirSync(cache, { recursive: true });
  writeFileSync(saved, JSON.stringify(result));
  return result;
}

/** The part of a long filing that names the bill. */
export function around(description: string, bill: string, size = 240): string {
  const flat = description.replace(/\s+/g, ' ');
  if (flat.length <= size) return flat;
  const [, type, number] = bill.split('-');
  const at = [...billsIn(flat)].find((m) => m[1]!.toLowerCase().replace(/[^a-z]/g, '') === type && m[2] === number)?.index ?? 0;
  const from = Math.max(0, Math.min(at - 80, flat.length - size));
  return `${from ? '…' : ''}${flat.slice(from, from + size).replace(from ? /^\S*\s/ : /^/, '')}${from + size < flat.length ? '…' : ''}`;
}
