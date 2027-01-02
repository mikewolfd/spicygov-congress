/** Reads the live tables into the one shape the pages use. */
import { Catalog, type Row } from './ddk.ts';
import { parseChamber } from './committees.ts';
import { congressYears, dayWithin, decode, isPassage, SIGNING_DAYS } from './facts.ts';
import { standsOut } from './findings.ts';
import { findLaws } from './laws.ts';
import { findReports } from './reports.ts';
import { lobbyingByBill, plainTitle } from './lobbying.ts';
import { researchByBill } from './research.ts';
import { ballotOf, hasSides, onBill, PARTY_NAME, seatIn, votesIn } from './lawmakers.ts';
import { sameSubject, sameTitle } from './view.ts';
import type { Action, Ballot, Ballots, Bill, Chamber, Committee, CommitteeAssignment, Hearing, HearingDocument, Lawmaker, Member, PartyVotes, Records, Term, TextVersion, Tie, Vote, VotingRecord, Witness } from './model.ts';

type Struct = Record<string, unknown>;
const text = (v: unknown): string => decode(String(v ?? '')).replace(/\s+/g, ' ').replace(/,(?:\s*,)+/g, ',').trim();
const some = (v: unknown): string | undefined => text(v) || undefined;
const list = (v: unknown): Struct[] => (Array.isArray(v) ? v as Struct[] : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const dayOf = (v: unknown): string | undefined => /^\d{4}-\d{2}-\d{2}/.exec(v instanceof Date ? v.toISOString() : text(v))?.[0];
const EASTERN = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
/** Law texts are stamped with the last second of a day in Washington, which is the next day in the table's own clock. */
export const washingtonDay = (v: unknown): string | undefined => {
  const stamp = v instanceof Date ? v.toISOString() : text(v);
  return /T0[34]:59:59/.test(stamp) ? EASTERN.format(new Date(stamp)) : dayOf(stamp);
};
const titleCase = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1);

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const known = map.get(key);
  if (known) known.push(value); else map.set(key, [value]);
}

/** "Rep. Davidson, Warren [R-OH-8]" holds a name, a party and a state. */
export function memberFrom(id: string, fullName: string, official: ReadonlyMap<string, string>, party = '', state = ''): Member {
  const m = /^(?:(?:Rep|Sen|Del|Resident Commissioner|Res\. ?Comm)\.?\s+)?([^,[]+)(?:,\s*([^[]+?))?\s*(?:\[([A-Z]+)-([A-Z]{2})[^\]]*\])?$/.exec(fullName);
  return { id, name: official.get(id) ?? (m ? [m[2], m[1]].filter(Boolean).join(' ').trim() : fullName), party: party || m?.[3] || '', state: state || m?.[4] || '' };
}

export interface Tables {
  members: Row[]; bills: Row[]; actions: Row[]; cosponsors: Row[]; versions: Row[]; summaries: Row[]; estimates: Row[];
}

/** The name people know. After amendments, the official title can lose it, as with H.R. 1. */
export function titlesOf(row: Row): { title: string; officialTitle?: string; replaced?: boolean } {
  const title = text(row.title).replace(/\.$/, '') || 'Untitled bill';
  if (!/^(?:an act|a bill|a joint resolution|to) /i.test(title)) return { title };
  const short = list(row.title_history)
    .filter((t) => /short title/i.test(text(t.title_type)) && !/portion/i.test(text(t.title_type)))
    .sort((a, b) => text(b.update_date).localeCompare(text(a.update_date)))[0];
  // The other chamber can put a different bill under the same number. The old short name is then wrong.
  const second = text(row.bill_type).toLowerCase().startsWith('h') ? 'Senate' : 'House';
  if (list(row.title_history).some((t) => text(t.title_type) === `Official Titles as Amended by ${second}` && text(t.update_date) > text(short?.update_date))) return { title, replaced: true };
  return text(short?.title) ? { title: text(short!.title), officialTitle: title } : { title };
}

const BRANDED = (title: string): string => title.replace(/,? of (?:19|20)\d\d$/i, '');
/** A chamber's first version of a bill. Changes to the other one's bill can be on record only as an engrossed amendment. */
const PASSED_TEXT: Record<Chamber, RegExp> = { House: /passed house/i, Senate: /passed senate/i };
const AMENDED_TEXT: Record<Chamber, RegExp> = { House: /engrossed amendment house/i, Senate: /engrossed amendment senate/i };
/**
 * The other names a bill has gone by. The record keeps a title for each printing, and one printing can hold a long and a short
 * form of the same name, so a name counts as different only when no printing has it beside today's title.
 */
export function namesOf(row: Row, title: string, replaced = false): Pick<Bill, 'nameIn' | 'earlierName' | 'replaced'> {
  const printings = new Map<string, string[]>();
  for (const t of list(row.title_history)) {
    const kind = text(t.title_type);
    if (/short title/i.test(kind) && !/portion/i.test(kind) && text(t.title)) push(printings, kind, text(t.title));
  }
  const alike = (a: string, b: string): boolean => sameTitle(BRANDED(a), BRANDED(b));
  const current = [title];
  // A long form in one printing can stand beside a short form that another one holds alone.
  for (let known = 0; known !== current.length;) {
    known = current.length;
    for (const names of printings.values()) if (names.some((n) => current.some((c) => alike(n, c)))) current.push(...names.filter((n) => !current.includes(n)));
  }
  // With no short name of today's to go by, the record can't say that an old one was dropped.
  if (current.length === 1 && !replaced && ![...printings.values()].flat().includes(title)) return {};
  const other = (pattern: RegExp): string | undefined => {
    const held = [...printings].filter(([kind]) => pattern.test(kind)).map(([, names]) => names);
    if (!held.length || held.some((names) => names.some((n) => current.includes(n)))) return undefined;
    return [...held[0]!].sort((a, b) => a.length - b.length)[0];
  };
  const [first, second]: Chamber[] = text(row.bill_type).toLowerCase().startsWith('h') ? ['House', 'Senate'] : ['Senate', 'House'];
  // The first chamber's own amendment comes later, as an answer to the second's, so it never names the first text.
  const has = (pattern: RegExp): boolean => [...printings.keys()].some((kind) => pattern.test(kind));
  const own = other(PASSED_TEXT[first!]);
  const theirs = other(has(PASSED_TEXT[second!]) ? PASSED_TEXT[second!] : AMENDED_TEXT[second!]);
  const start = other(/as introduced/i);
  const passedByBoth = has(PASSED_TEXT[second!]) || has(AMENDED_TEXT[second!]);
  const earlierName = own ? { name: own, when: `when the ${first} passed it` } : start && !sameSubject(start, title) ? { name: start, when: 'when it was introduced' } : undefined;
  return {
    ...(own || theirs ? { nameIn: { ...(own ? { [first!]: own } : {}), ...(theirs ? { [second!]: theirs } : {}) } } : {}),
    ...(earlierName ? { earlierName } : {}),
    // A new name alone can be only that. One about something else came with new text.
    ...((own && passedByBoth && !sameSubject(own, title)) || (theirs && !sameSubject(theirs, title)) ? { replaced: true } : {}),
  };
}

const TIES: readonly [RegExp, Tie][] = [[/^identical bill$/i, 'same'], [/^contained in public law$/i, 'within'], [/^public law contains the text$/i, 'holds']];

/** The bills Congress.gov ties to this one, each once. Some records list the bill itself. */
function relatedFrom(entries: Struct[], self: string): { id: string; tie: Tie }[] {
  return entries.flatMap((e) => {
    const id = `${text(e.congress)}-${text(e.bill_type).toLowerCase()}-${text(e.number)}`;
    if (id === self || !/^\d+-[a-z]+-\d+$/.test(id)) return [];
    const kinds = list(e.relationship_details).map((d) => text(d.type));
    return [{ id, tie: TIES.find(([pattern]) => kinds.some((k) => pattern.test(k)))?.[1] ?? 'other' }];
  });
}

export function billsFrom(t: Tables, congress: number, today: string): Bill[] {
  const day = (v: unknown): string | undefined => dayWithin(v, congress, today, SIGNING_DAYS);
  const official = new Map(t.members.map((m) => [text(m.bioguide_id), officialName(m)] as const).filter(([, name]) => name));
  const bills = new Map<string, Bill>();
  for (const row of t.bills) {
    const introduced = day(row.introduced_date);
    // Only a build for an earlier day meets one of these.
    if ((dayOf(row.introduced_date) ?? '') > today) continue;
    // Numbers held for the Speaker and the minority leader are not bills yet.
    if (/^reserved for the /i.test(text(row.title)) || (!introduced && !text(row.latest_action_text))) continue;
    const id = text(row.bill_id);
    const titles = titlesOf(row);
    bills.set(id, {
      id, congress, type: text(row.bill_type).toLowerCase(), number: Number(row.bill_number), ...titles, ...namesOf(row, titles.title, titles.replaced), introduced: introduced ?? '',
      ...(row.sponsor_bioguide_id ? { sponsor: memberFrom(text(row.sponsor_bioguide_id), text(row.sponsor_full_name), official) } : {}),
      ...(some(row.policy_area) ? { policyArea: text(row.policy_area) } : {}),
      otherTitles: list(row.title_history).map((t) => text(t.title)).filter(Boolean),
      shortTitles: [...new Set(list(row.title_history).filter((t) => /short title/i.test(text(t.title_type)) && !/portion/i.test(text(t.title_type))).map((t) => text(t.title)).filter(Boolean))],
      actions: [], cosponsors: [], versions: [], lobbying: { groups: 0, list: [] }, costEstimates: [], related: relatedFrom(list(row.related_bills), id),
    });
  }
  const order = new Map<Action, number>();
  for (const row of t.actions) {
    const bill = bills.get(text(row.bill_id));
    const date = day(row.action_date);
    if (!bill || !date || !text(row.action_text)) continue;
    const action = { date, text: text(row.action_text) };
    order.set(action, Number(row.action_index));
    bill.actions.push(action);
  }
  for (const row of t.cosponsors) {
    if (row.sponsorship_withdrawn_date) continue;
    bills.get(text(row.bill_id))?.cosponsors.push(memberFrom(text(row.bioguide_id), text(row.full_name), official, text(row.party), text(row.state)));
  }
  for (const row of t.versions) {
    const bill = bills.get(text(row.bill_id));
    if (!bill) continue;
    const pack = text(row.package_id);
    const date = day(washingtonDay(row.version_date)) ?? '';
    const version: TextVersion = { code: text(row.version_code), name: text(row.label), date, ...(pack ? { url: `https://www.congress.gov/${congress}/bills/${bill.type}${bill.number}/${pack}.pdf` } : {}) };
    if (!bill.versions.some((v) => v.name === version.name && v.date === version.date)) bill.versions.push(version);
  }
  for (const row of t.summaries) {
    const bill = bills.get(text(row.bill_id));
    const date = day(row.action_date) ?? '';
    if (!bill || !text(row.summary_html) || (bill.summary && bill.summary.date >= date)) continue;
    bill.summary = { text: withoutTitle(String(row.summary_html)), date, version: text(row.action_desc) };
  }
  for (const row of t.estimates) {
    bills.get(text(row.bill_id))?.costEstimates.push({ title: text(row.title), date: day(row.pub_date) ?? '', url: `https://www.cbo.gov/publication/${text(row.publication_id)}` });
  }
  for (const bill of bills.values()) {
    bill.actions.sort((a, b) => b.date.localeCompare(a.date) || order.get(a)! - order.get(b)!);
    bill.versions.sort((a, b) => b.date.localeCompare(a.date));
    bill.costEstimates.sort((a, b) => b.date.localeCompare(a.date));
  }
  return [...bills.values()];
}

/** Summaries open with the bill's title in bold, which the page already shows. */
export const withoutTitle = (summary: string): string =>
  (summary.replace(/^\s*<p>(?:\s|&nbsp;|<(strong|b|em)>[^<]*<\/\1>)+<\/p>\s*/i, '').replace(/^\s*(?:<p>)?(?:\s|<em>|<\/em>)*<(strong|b)>.*?<\/\1>(?:\s|<\/p>|<br\s*\/?>)*/is, '') || summary)
    // A title can be split in two, which leaves "of 2025" behind.
    .replace(/^(?:\s|<[^>]+>)*(?:of )?(?:19|20)\d\d\b(?=\s*(?:<|This|The|A))(?:\s|<[^>]+>)*/, '');

/** The share of votes a House question needs. Uses the Clerk's vote-type when it states 2/3, 3/5 or quorum; otherwise falls back to the question and description. */
export function houseNeeds(question: string, description: string, voteType = ''): '2/3' | '3/5' | '1/2' | '' {
  const kind = voteType.trim();
  if (/^quorum$/i.test(kind)) return '';
  if (/^2\/3\b/.test(kind)) return '2/3';
  if (/^3\/5\b/.test(kind)) return '3/5';
  if (/suspend the rules|objections of the president/i.test(question)) return '2/3';
  if (!isPassage({ question })) return '';
  return /^proposing an amendment to the constitution\b|\b(?:expulsion of|expelling) (?:representative|delegate|resident commissioner|the honorable)\b/i.test(description) ? '2/3' : '1/2';
}

export function votesFrom(rows: Row[], congress: number, today: string): Vote[] {
  return rows.flatMap((row): Vote[] => {
    const date = dayWithin(row.vote_day, congress, today);
    if (!date || row.yea === null || row.yea === undefined || row.nay === null || row.nay === undefined) return [];
    const chamber: Chamber = text(row.chamber).toLowerCase() === 'senate' ? 'Senate' : 'House';
    const [asked, about] = [text(row.question), text(row.vote_title)];
    const voteType = text(row.vote_type);
    if ((chamber === 'House' && /^quorum$/i.test(voteType)) || /^call (?:of|by)\b/i.test(asked)) return [];
    // The Senate files "accept the House's changes" as a plain motion, and names it in the title.
    const question = chamber === 'Senate' && /^on the motion$/i.test(asked) && /^motion to concur\b/i.test(about) ? about : asked;
    const document = list(row.documents)[0];
    const amendment = list(row.amendments).find((a) => some(a.number) || (some(a.purpose) && !/^no statement of purpose/i.test(text(a.purpose))));
    const amdtNumber = amendment ? text(amendment.number) : '';
    const amdtPurpose = amendment && some(amendment.purpose) && !/^no statement of purpose/i.test(text(amendment.purpose)) ? text(amendment.purpose) : '';
    const isSpecificTitle = (t: string): boolean => Boolean(t) && !/^(?:H\.?R\.?|S\.?|[HS]\.?(?:J\.?|Con\.?)?Res\.?)\s*\d+(?:\s+as amended)?$/i.test(t);
    const baseSubject = text(row.vote_desc) || (isSpecificTitle(about) ? about : '') || text(document?.title) || about || amdtNumber;
    const subject = amdtPurpose && !baseSubject.toLowerCase().includes(amdtPurpose.toLowerCase().slice(0, 40))
      ? (baseSubject ? `${baseSubject} — ${amdtPurpose}` : amdtPurpose)
      : baseSubject;
    const required = text(row.majority_requirement) || (chamber === 'House' ? houseNeeds(question, text(row.vote_desc), voteType) : '');
    return [{
      id: text(row.vote_id), chamber, number: Number(row.roll_number), date, question, required,
      subject, result: text(row.result), yes: Number(row.yea), no: Number(row.nay),
      ...(some(row.bill_id) ? { billId: text(row.bill_id) } : {}),
      ...(some(row.source_url) ? { url: text(row.source_url).replace(/(senate\.gov\/.*)\.xml$/, '$1.htm') } : {}),
    }];
  });
}

const MEETING_TYPE: Record<string, string> = { HHRG: 'Hearing', HMKP: 'Markup', HMTG: 'Meeting' };
/** Until April 2026 the Senate's schedule gave no type, so Congress.gov calls all its hearings a "Meeting". Only the title says what they were. */
const TITLED: [RegExp, string][] = [
  [/^(?:(?:an?|to|open|closed|joint|oversight|legislative|field|and) )*hearings?\b/i, 'Hearing'],
  [/^to receive an? (?:\w+ )?briefing\b/i, 'Briefing'],
  [/^(?:\w+ ){0,3}business meeting\b/i, 'Business meeting'],
  [/^mark-?ups? (?:of|on)\b/i, 'Markup'],
];
export const meetingType = (kind: string, title: string): string => {
  const known = MEETING_TYPE[kind] ?? kind;
  if (known === 'Meeting') return TITLED.find(([says]) => says.test(title))?.[1] ?? 'Meeting';
  // "Open Hearing" and "Closed Markup Session" are the same kinds under longer names. Only "closed" tells the reader more.
  return known === kind ? titleCase(kind.toLowerCase().replace(/\bopen /, '').replace(/ session$/, '')) || 'Meeting' : known;
};
const DOCUMENT_KIND: Record<string, string> = {
  'witness-statement': 'Written statement', testimony: 'Written statement', 'witness-biography': 'Biography', 'testimony-disclosure': 'Disclosure form',
};
const OTHER_KIND: Record<string, string> = {
  'meeting-support': 'Committee paper', 'witness-support': 'Attached by a witness', 'member-roster': 'Member list', 'published-hearing': 'Printed hearing record',
  'questions-for-record': 'Follow-up questions', 'questions-for-record-response': 'Follow-up answers', 'bill-comparison': 'Bill comparison', 'appropriation-routed': 'Spending bill',
  'crs-report': 'Research service report', 'meeting-notice': 'Notice',
};
const plainKind = (kinds: string[]): string => {
  const first = kinds[0] ?? 'document';
  return kinds.map((k) => DOCUMENT_KIND[k]).find(Boolean) ?? OTHER_KIND[first] ?? (first.startsWith('bill-') ? 'Bill text' : titleCase(first.replace(/-/g, ' ')));
};
const isFileName = (title: string): boolean => /^(?:https?:\/\/\S+|.+\.(?:pdf|docx?|xml|html?))$/i.test(title);
/** A few archive rows hold the text of a memo where a name should be. */
const isName = (name: string): boolean => name !== '' && name.length <= 60 && !/^(?:to|subject|from):|@/i.test(name);

const HOSTS = ['docs.house.gov', 'www.congress.gov', 'www.govinfo.gov'];
/** The publisher's own address for a file, the committee's before the library's. */
export function bestSource(sources: readonly { url: string; saved: boolean }[]): string | undefined {
  const rank = (s: { url: string; saved: boolean }): number => {
    const host = HOSTS.findIndex((h) => s.url.startsWith(`https://${h}/`));
    return host >= 0 ? host : s.saved ? HOSTS.length : HOSTS.length + 1;
  };
  return [...sources].sort((a, b) => rank(a) - rank(b))[0]?.url;
}

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
/** Midnight in a schedule means that no time was given. */
const MIDNIGHT = new Date('2026-01-01T05:00:00Z');
const timeOf = (v: unknown): string | undefined => (v instanceof Date && clock.format(v) !== clock.format(MIDNIGHT) ? clock.format(v).replace(/\s/g, ' ').replace('AM', 'a.m.').replace('PM', 'p.m.') : undefined);

/** A long title ends at a whole word. Ending at a period would stop inside "H.R." or an initial. */
const cut = (title: string, limit: number): string => (title.length <= limit ? title : `${title.slice(0, limit).replace(/[\s,;:]+\S*$/, '')}…`);

/** Some titles hold a whole agenda, and "Various Measures" says nothing. */
const meetingTitle = (title: string, bills: number): string =>
  /^various measures\.?$/i.test(title) && bills ? `Committee session on ${bills} ${bills === 1 ? 'bill' : 'bills'}` : cut(title.replace(/\.$/, ''), 240) || 'Untitled meeting';

export interface HearingTables {
  meetings: Row[]; coverage: Row[]; witnesses: Row[]; committees: Row[]; recordings: Row[];
  /** Every row of the document list, in file order: the other tables point to it by position. */
  documents: Row[];
  sources: Row[];
}

export const withoutMarks = (name: string): string => name.replace(/^[\s:•!\u200B-\u200F\uFEFF]+/, '');

/** Normalizes raw committee table rows into canonical Committee records. */
export function committeesFrom(rows: readonly Row[]): Committee[] {
  const out: Committee[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const systemCode = text(row.system_code).toLowerCase();
    const name = text(row.name);
    if (!systemCode || !name || seen.has(systemCode)) continue;
    seen.add(systemCode);
    const parentSystemCode = some(row.parent_system_code)?.toLowerCase();
    const type = some(row.committee_type);
    const website = some(row.website) ?? some(row.website_url);
    out.push({
      systemCode,
      name,
      chamber: parseChamber(text(row.chamber)),
      ...(parentSystemCode ? { parentSystemCode } : {}),
      ...(type ? { type: titleCase(type.toLowerCase()) } : {}),
      ...(website ? { website } : {}),
      ...(typeof row.is_current === 'boolean' ? { isCurrent: row.is_current } : {}),
    });
  }
  return out;
}

/** Normalizes optional committee_assignments rows for one Congress. */
export function committeeAssignmentsFrom(rows: readonly Row[]): CommitteeAssignment[] {
  const out: CommitteeAssignment[] = [];
  for (const row of rows) {
    const systemCode = text(row.system_code).toLowerCase();
    const bioguideId = text(row.bioguide_id);
    if (!systemCode || !bioguideId) continue;
    const parentSystemCode = some(row.parent_system_code)?.toLowerCase();
    const position = some(row.position);
    const rankNum = row.rank !== null && row.rank !== undefined && text(row.rank) !== '' ? Number(row.rank) : undefined;
    out.push({
      systemCode,
      ...(parentSystemCode ? { parentSystemCode } : {}),
      committeeName: text(row.committee_name),
      chamber: parseChamber(text(row.chamber)),
      bioguideId,
      ...(some(row.party) ? { party: text(row.party) } : {}),
      ...(some(row.state) ? { state: text(row.state) } : {}),
      ...(position ? { position } : {}),
      ...(rankNum !== undefined && Number.isFinite(rankNum) ? { rank: rankNum } : {}),
      ...(typeof row.is_subcommittee === 'boolean' ? { isSubcommittee: row.is_subcommittee } : {}),
    });
  }
  return out;
}

export function hearingsFrom(t: HearingTables, congress: number, today: string): Hearing[] {
  const committees = new Map(t.committees.map((c) => [text(c.system_code), c]));
  const committeeName = (code: string): string | undefined => {
    const c = committees.get(code);
    if (!c) return undefined;
    const chamber = titleCase(text(c.chamber));
    const parent = c.parent_system_code ? committees.get(text(c.parent_system_code)) : undefined;
    return parent ? `${chamber} ${text(parent.name)}, ${text(c.name)}` : `${chamber === 'Joint' ? '' : `${chamber} `}${text(c.name)}`;
  };
  const sources = new Map<number, { url: string; saved: boolean; label: string }[]>();
  for (const row of t.sources) if (!row.member_path) push(sources, Number(row.list_row), { url: text(row.url), saved: row.is_saved === true, label: text(row.link_text) });

  const names = new Map<string, string>();
  const witnesses = new Map<string, Row[]>();
  for (const row of t.witnesses) {
    if (row.superseded_by || row.event_id === null || text(row.witness_type) === 'record_material' || !isName(text(row.display_name || row.name))) continue;
    names.set(text(row.witness_key), text(row.display_name || row.name));
    push(witnesses, text(row.event_id), row);
  }
  const listed = new Map<string, string>();
  // The House Rules Committee sets some names apart with "::" or a bullet.
  for (const m of t.meetings) for (const d of list(m.document_references)) if (d.url) listed.set(text(d.url), withoutMarks(text(d.description) || text(d.name)));

  const byMeeting = new Map<string, HearingDocument[]>();
  const byWitness = new Map<string, { kind: string; url: string }[]>();
  t.documents.forEach((row, position) => {
    if (row.hidden || Number(row.congress) !== congress) return;
    const known = sources.get(position) ?? [];
    const url = bestSource(known);
    if (!url) return;
    const kind = plainKind(strings(row.document_kind));
    const people = strings(row.witness_keys);
    const own = Object.values(DOCUMENT_KIND).includes(kind);
    // One page about the whole hearing is not something each witness handed in.
    if (own || people.length === 1) for (const key of people) push(byWitness, key, { kind, url });
    const person = people.map((k) => names.get(k)).find(Boolean);
    const stated = [text(row.title), ...known.map((s) => listed.get(s.url)), ...known.map((s) => s.label)].find((t) => t && !isFileName(t));
    // The list shows the kind beside each title, so the name alone is enough.
    const title = person && own ? person : stated ?? `${kind}${person ? `, ${person}` : ` (${text(row.filename)})`}`;
    for (const event of new Set(strings(row.meeting_keys))) {
      const docs = byMeeting.get(event);
      if (!docs?.some((d) => d.url === url)) push(byMeeting, event, { title, kind, url });
    }
  });
  const coverage = new Map<string, Record<string, string>>();
  for (const row of t.coverage) {
    const id = text(row.event_id);
    coverage.set(id, { ...coverage.get(id), [text(row.aspect)]: text(row.state) });
  }
  const videos = new Map<string, string[]>();
  for (const row of t.recordings) for (const id of strings(row.event_ids)) push(videos, id, text(row.video_key));

  return t.meetings.flatMap((m): Hearing[] => {
    const id = text(m.event_id);
    const date = dayWithin(m.meeting_date, congress, `${congressYears(congress).end}`);
    if (!date) return [];
    const billIds = strings(m.subject_keys).filter((k) => /^\d+-(?:hr|s|[hs](?:j|con)?res)-\d+$/.test(k));
    const sitting = list(m.sittings)[0];
    const stated = list(m.videos).map((v) => ({ url: text(v.url), key: text(v.video_key), name: text(v.name) }));
    const recordings = new Map<string, { url: string; name: string }>();
    for (const key of videos.get(id) ?? []) {
      const url = key.startsWith('youtube:') ? `https://www.youtube.com/watch?v=${key.slice(8)}` : stated.find((v) => v.key === key)?.url;
      if (url) recordings.set(url, { url, name: key.startsWith('youtube:') ? 'Recording, YouTube' : /\bsenate\.gov\//.test(url) ? 'Recording, Senate website' : 'Recording' });
    }
    for (const v of stated) if (v.url && v.key && !recordings.has(v.url)) recordings.set(v.url, { url: v.url, name: 'Recording' });
    const kind = text(m.congress_gov_meeting_type) || text(m.meeting_type);
    const called = text(m.publisher_status || m.status);
    const people = (witnesses.get(id) ?? []).sort((a, b) => Number(a.panel_order ?? 99) - Number(b.panel_order ?? 99) || Number(a.display_order ?? 99) - Number(b.display_order ?? 99));
    return [{
      id, title: meetingTitle(withoutMarks(text(m.title)), billIds.length), date, type: meetingType(kind, text(m.title)),
      status: m.not_held === true && !/cancel|postpone/i.test(called) ? 'Not held' : called,
      ...(some(m.chamber) ? { chamber: titleCase(text(m.chamber)) } : {}),
      ...(timeOf(sitting?.start) ? { start: timeOf(sitting?.start)! } : {}), ...(some(sitting?.place) ? { place: text(sitting?.place).replace(/^(?=\d)/, 'Room ') } : {}),
      committees: [...new Set(list(m.committees).map((c) => committeeName(text(c.system_code))).filter((c) => c !== undefined))],
      billIds,
      witnesses: people.map((w): Witness => ({
        key: text(w.witness_key), name: text(w.display_name || w.name),
        ...(text(w.witness_type) === 'member_appearance' && some(w.matched_bioguide_id) ? { lawmaker: text(w.matched_bioguide_id) } : {}),
        ...(some(w.position) ? { position: text(w.position) } : {}),
        ...(some(w.organization) ? { organization: text(w.organization) } : text(w.witness_type) === 'member_appearance' ? { organization: 'Member of Congress' } : {}),
        documents: (byWitness.get(text(w.witness_key)) ?? []).filter((d, i, all) => all.findIndex((x) => x.kind === d.kind) === i),
      })),
      documents: byMeeting.get(id) ?? [], recordings: [...recordings.values()], coverage: coverage.get(id) ?? {},
    }];
  });
}

/** The name as the member list gives it, without the comma in "Joe Manchin, III". */
const officialName = (row: Row): string => text(row.name_official_full).replace(/,(?= [IV]+$)/, '');

/** Every member's career, for those who were ever on the list. Terms that start on `before` or later are left out. */
export function careersFrom(members: Row[], terms: Row[], before = '9999'): Map<string, Lawmaker> {
  const served = new Map<string, Term[]>();
  for (const row of terms) {
    const [type, start, end] = [text(row.term_type), dayOf(row.term_start), dayOf(row.term_end)];
    if (!start || !end || start >= before || (type !== 'rep' && type !== 'sen')) continue;
    push(served, text(row.bioguide_id), {
      chamber: type === 'sen' ? 'Senate' : 'House', state: text(row.term_state), party: text(row.term_party), start, end,
      ...(type === 'rep' && row.term_district !== null && row.term_district !== undefined ? { district: Number(row.term_district) } : {}),
    });
  }
  return new Map(members.flatMap((row): [string, Lawmaker][] => {
    const id = text(row.bioguide_id);
    const held = (served.get(id) ?? []).sort((a, b) => b.start.localeCompare(a.start));
    if (!held.length) return [];
    return [[id, { id, name: officialName(row) || `${text(row.name_first)} ${text(row.name_last)}`.trim(), lastName: text(row.name_last), ...(some(row.name_nickname) ? { nickname: text(row.name_nickname) } : {}), terms: held }]];
  }));
}
/** Everyone with a seat for any part of this Congress. */
export const servingIn = (careers: ReadonlyMap<string, Lawmaker>, congress: number): Lawmaker[] => [...careers.values()].filter((m) => seatIn(m, congress));

interface Seen { cast: Partial<Record<Chamber, string[]>>; party: Partial<Record<Chamber, string[]>>; days: Map<string, string>; name: string; state: string; }
/** A senator the tables could not match to a person. */
interface Unmatched { lastName: string; state: string; party: string; first: string; }

/** Turns one row per person and vote into one line of letters per person. */
export class BallotBox {
  readonly #votes: Record<Chamber, Vote[]>;
  readonly #place = new Map<string, number>();
  readonly #seen = new Map<string, Seen>();
  /** Rows without a person's id, under the chamber's own key. */
  readonly #unmatched = new Map<string, Unmatched>();
  readonly #matched = new Map<string, string>();

  constructor(votes: readonly Vote[]) {
    this.#votes = { House: votesIn(votes, 'House'), Senate: votesIn(votes, 'Senate') };
    for (const list of Object.values(this.#votes)) list.forEach((v, i) => this.#place.set(v.id, i));
  }

  add(rows: Iterable<Row>): void {
    for (const row of rows) {
      const id = text(row.bioguide_id) || text(row.member_key);
      const at = this.#place.get(text(row.vote_id));
      if (at === undefined || !id) continue;
      const chamber: Chamber = text(row.chamber).toLowerCase() === 'senate' ? 'Senate' : 'House';
      const day = this.#votes[chamber][at]!.date;
      const party = PARTY_NAME[text(row.party)] ?? text(row.party);
      let seen = this.#seen.get(id);
      if (!seen) this.#seen.set(id, seen = { cast: {}, party: {}, days: new Map(), name: text(row.member_name).replace(/\s*\(.*$/, ''), state: text(row.state) });
      const size = this.#votes[chamber].length;
      (seen.cast[chamber] ??= new Array<string>(size).fill(' '))[at] = ballotOf(text(row.position_normalized), text(row.position));
      (seen.party[chamber] ??= new Array<string>(size).fill(''))[at] = party;
      if (party && day < (seen.days.get(party) ?? '9999')) seen.days.set(party, day);
      if (!text(row.bioguide_id)) {
        const known = this.#unmatched.get(id);
        if (!known || day < known.first) this.#unmatched.set(id, { lastName: seen.name, state: seen.state, party, first: day });
      }
    }
  }

  /**
   * The member list can lag behind someone who moves from the House to the Senate. When only one member of that
   * state has the name, the votes are theirs, and their House term ends with the first one in the Senate.
   */
  settle(lawmakers: readonly Lawmaker[], congress: number): Lawmaker[] {
    const moved = new Map<string, Unmatched>();
    for (const [key, who] of this.#unmatched) {
      const same = lawmakers.filter((m) => m.lastName === who.lastName && m.terms[0]!.state === who.state && m.terms[0]!.chamber === 'House');
      if (same.length !== 1) continue;
      const [from, to] = [this.#seen.get(key)!, this.#seen.get(same[0]!.id)];
      this.#seen.delete(key);
      this.#seen.set(same[0]!.id, { cast: { ...from.cast, ...to?.cast }, party: { ...from.party, ...to?.party }, days: new Map([...from.days, ...(to?.days ?? [])]), name: from.name, state: from.state });
      moved.set(same[0]!.id, who);
      this.#matched.set(key, same[0]!.id);
    }
    return lawmakers.map((m) => {
      const who = moved.get(m.id);
      if (!who) return m;
      const [last, ...older] = m.terms;
      return { ...m, terms: [{ chamber: 'Senate', state: who.state, party: who.party, start: who.first, end: congressYears(congress).end, fromVotes: 'start' }, { ...last!, end: who.first }, ...older] };
    });
  }

  /** Whose vote a row holds, once `settle` has run. */
  idOf(row: Row): string { return text(row.bioguide_id) || (this.#matched.get(text(row.member_key)) ?? ''); }

  /** The newest and oldest day someone is on the roll of a chamber, even if they missed the vote. */
  #span(id: string, chamber: Chamber): { first: string; last: string; lastCast: string; since: number } | undefined {
    const letters = this.#seen.get(id)?.cast[chamber];
    const at = letters?.findIndex((l) => l !== ' ') ?? -1;
    if (at < 0) return undefined;
    return { last: this.#votes[chamber][at]!.date, lastCast: this.#votes[chamber][letters!.findIndex((l) => !' M'.includes(l))]?.date ?? '', first: this.#votes[chamber][letters!.findLastIndex((l) => l !== ' ')]!.date, since: at };
  }

  /**
   * Corrects the newest terms of the Congress the site opens on, where the member list is behind. Every senator is on the roll
   * of every Senate vote, so one who is missing from the latest ones has left. The House roll leaves out the Speaker
   * and delegates, so there only a vote after the term's end says anything.
   */
  refresh(lawmakers: readonly Lawmaker[], congress: number): Lawmaker[] {
    const { end } = congressYears(congress);
    return lawmakers.map((m) => {
      const [term, ...older] = m.terms;
      const seen = this.#span(m.id, term!.chamber);
      if (!seen) return m;
      // The roll can list someone as missing a vote just after they left.
      if (seen.lastCast > term!.end) return { ...m, terms: [seen.since > 0 ? { ...term!, end: seen.last, fromVotes: 'end' } : { ...term!, end }, ...older] };
      if (seen.since >= LEFT_AFTER && term!.chamber === 'Senate' && term!.end >= end) return { ...m, terms: [{ ...term!, end: seen.last, fromVotes: 'end' }, ...older] };
      return m;
    });
  }

  /** People on the roll whom the member list doesn't have in this Congress. An old member's earlier terms are kept. */
  missing(lawmakers: readonly Lawmaker[], careers: ReadonlyMap<string, Lawmaker>, fullName: (id: string) => string, congress: number): Lawmaker[] {
    const known = new Set(lawmakers.map((m) => m.id));
    return [...this.#seen].flatMap(([id, seen]): Lawmaker[] => {
      if (!/^[A-Z]\d{6}$/.test(id) || known.has(id)) return [];
      const chamber: Chamber = seen.cast.Senate ? 'Senate' : 'House';
      const party = [...seen.days].sort((a, b) => b[1].localeCompare(a[1]))[0]?.[0] ?? '';
      const term: Term = { chamber, state: seen.state, party, start: this.#span(id, chamber)!.first, end: congressYears(congress).end, fromVotes: 'start' };
      const career = careers.get(id);
      if (career) return [{ ...career, terms: [term, ...career.terms.filter((t) => t.start < term.start)] }];
      const { name, lastName, district } = namesIn(fullName(id)) ?? { name: seen.name, lastName: seen.name };
      return [{ id, name, lastName, terms: [chamber === 'House' && district !== undefined ? { ...term, district } : term] }];
    });
  }

  /** Party totals for these votes, left out where the names on record don't add up to the official count. */
  splits(votes: readonly Vote[]): Map<string, PartyVotes> {
    const out = new Map<string, PartyVotes>();
    for (const v of votes) {
      const at = this.#place.get(v.id)!;
      const totals = new Map<string, { yes: number; no: number }>();
      for (const { cast, party } of this.#seen.values()) {
        const side = yesOrNo(cast[v.chamber]?.[at] ?? ' ');
        if (!side) continue;
        const own = party[v.chamber]![at]! || 'Not on record';
        const total = totals.get(own) ?? { yes: 0, no: 0 };
        total[side > 0 ? 'yes' : 'no'] += 1;
        totals.set(own, total);
      }
      const split = [...totals].map(([party, t]) => ({ party, ...t })).sort((a, b) => b.yes + b.no - a.yes - a.no || a.party.localeCompare(b.party));
      const sum = (k: 'yes' | 'no'): number => split.reduce((n, p) => n + p[k], 0);
      if (split.length && sum('yes') === v.yes && sum('no') === v.no) out.set(v.id, split);
    }
    return out;
  }

  records(): Map<string, VotingRecord> {
    const out = new Map([...this.#seen].map(([id, s]): [string, VotingRecord] => [id, { ballots: {}, parties: [...s.days].sort((a, b) => a[1].localeCompare(b[1])).map(([party]) => party) }]));
    for (const chamber of ['House', 'Senate'] as const) {
      const sides = this.#votes[chamber].map((): Record<string, number> => ({}));
      for (const { cast, party } of this.#seen.values()) cast[chamber]?.forEach((letter, i) => {
        const own = party[chamber]![i]!;
        if (hasSides(own)) sides[i]![own] = (sides[i]![own] ?? 0) + yesOrNo(letter);
      });
      for (const [id, { cast, party }] of this.#seen) {
        // An evenly split party has no side to go against.
        const letters = cast[chamber]?.map((letter, i) => (yesOrNo(letter) * (sides[i]![party[chamber]![i]!] ?? 0) < 0 ? letter.toLowerCase() : letter));
        if (letters) out.get(id)!.ballots[chamber] = letters.join('');
      }
    }
    return out;
  }
}
const yesOrNo = (letter: string): number => ('YG'.includes(letter) ? 1 : 'NQ'.includes(letter) ? -1 : 0);

/** More of a chamber's votes than this without someone on the roll, and they no longer hold the seat. */
const LEFT_AFTER = 10;

/** "Rep. Barr, Andy [R-KY-6]", as bills give it. */
export function namesIn(fullName: string): { name: string; lastName: string; district?: number } | undefined {
  const m = /^(?:Rep|Sen)\. ([^,[]+), ([^[]+?) \[[A-Z]+-[A-Z]{2}(?:-(\d+|At Large))?\]$/.exec(fullName);
  return m ? { name: `${m[2]} ${m[1]}`, lastName: m[1]!, ...(m[3] ? { district: Number(m[3]) || 0 } : {}) } : undefined;
}

/** How each member voted, by vote. */
export function ballotsFrom(rows: Row[], members: Row[]): Map<string, Ballot[]> {
  const official = new Map(members.map((m) => [text(m.bioguide_id), officialName(m)] as const).filter(([, name]) => name));
  const ballots = new Map<string, Ballot[]>();
  for (const row of rows) {
    const position = text(row.position_normalized).toLowerCase();
    // "Moore (NC)" and "Grassley (R-IA)" have other columns for what stands in brackets.
    const name = text(row.member_name).replace(/\s*\([A-Z-]{2,6}\)$/, '');
    push(ballots, text(row.vote_id), { member: memberFrom(text(row.bioguide_id), name, official, text(row.party), text(row.state)), cast: position === 'yea' ? 'yes' : position === 'nay' ? 'no' : 'absent' });
  }
  return ballots;
}

/** "119-hr-1" and "118-hr-1" share the part that filings cite. */
const withoutCongress = (id: string): string => id.slice(id.indexOf('-') + 1);

export interface Catalogs { gov: Catalog; archive: Catalog; }
/** Opened once per build, so every Congress is read from the same releases. */
export async function openCatalogs(cache: string): Promise<Catalogs> {
  const [gov, archive] = await Promise.all([Catalog.open('GovData Atlas', cache), Catalog.open('Congressional Tech', cache)]);
  return { gov, archive };
}

/** `newest` is the Congress the site opens on. */
export interface LoadOptions extends Catalogs { congress: number; newest: number; today: string; cache: string; log?: (line: string) => void; }

export async function loadRecords({ gov, archive, congress, newest, today, cache, log = () => {} }: LoadOptions): Promise<Records> {
  const ofCongress = { congress: { $eq: String(congress) } };
  // "." is the character after "-", so this keeps every id that starts with "119-".
  const byBill = { bill_id: { $gte: `${congress}-`, $lt: `${congress}.` } };

  const members = await gov.rows('members', ['bioguide_id', 'name_official_full', 'name_first', 'name_last', 'name_nickname']);
  // The next Congress's members can be on the list before the site opens on it.
  const careers = careersFrom(members, await gov.rows('member_terms', ['bioguide_id', 'term_type', 'term_start', 'term_end', 'term_state', 'term_district', 'term_party']), congressYears(newest).end);
  const tables: Tables = {
    members,
    bills: await gov.rows('congress_bills', ['bill_id', 'congress', 'bill_type', 'bill_number', 'title', 'introduced_date', 'title_history', 'latest_action_text', 'policy_area', 'sponsor_bioguide_id', 'sponsor_full_name', 'related_bills'], ofCongress),
    actions: await gov.rows('bill_actions', ['bill_id', 'action_index', 'action_date', 'action_text'], byBill),
    cosponsors: await gov.rows('bill_cosponsors', ['bill_id', 'bioguide_id', 'full_name', 'party', 'state', 'sponsorship_withdrawn_date'], byBill),
    versions: await gov.rows('bill_versions', ['bill_id', 'version_code', 'label', 'version_date', 'package_id'], byBill),
    summaries: await gov.rows('bill_publisher_summaries', ['bill_id', 'action_date', 'action_desc', 'summary_html'], byBill),
    estimates: await gov.rows('cbo_cost_estimates', ['bill_id', 'publication_id', 'pub_date', 'title'], byBill),
  };
  const bills = billsFrom(tables, congress, today);
  const { laws, asked, waiting } = await findLaws(bills, today);
  const renamed = bills.filter((b) => b.nameIn);
  log(`${renamed.length} bills passed a chamber under another name than today's: ${renamed.map((b) => b.id).join(', ')}`);
  log(`${bills.length} bills, ${laws} public laws. Asked for the text of ${asked}${waiting.length ? `, and not out yet: ${waiting.join(', ')}` : ''}`);
  const committee = await findReports(bills, today);
  log(`${committee.reports} committee reports. Asked for the PDF of ${committee.asked}${committee.waiting.length ? `, and ${committee.waiting.length} not out yet` : ''}`);

  const research = researchByBill(await gov.rows('crs_reports', ['report_id', 'title', 'published_date', 'update_date', 'summary', 'related_materials']), congress);
  for (const bill of bills) {
    const reports = research.get(bill.id);
    if (reports) bill.research = reports;
  }
  log(`${[...research.values()].flat().length} research reports on ${research.size} bills`);

  const votes = votesFrom(await gov.rows('roll_call_votes', ['vote_id', 'congress', 'chamber', 'roll_number', 'vote_day', 'question', 'result', 'yea', 'nay', 'bill_id', 'vote_desc', 'vote_title', 'majority_requirement', 'documents', 'source_url'], ofCongress, ['vote_type', 'amendments']), congress, today);
  const notable = new Set(votes.filter(standsOut).map((v) => v.id));
  const [box, notableRows]: [BallotBox, Row[]] = [new BallotBox(votes), []];
  for await (const batch of gov.batches('member_votes', ['vote_id', 'chamber', 'member_key', 'bioguide_id', 'member_name', 'party', 'state', 'position', 'position_normalized'], { vote_id: { $gte: `${congress}-`, $lt: `${congress}.` } })) {
    box.add(batch);
    for (const row of batch) {
      if (notable.has(text(row.vote_id))) notableRows.push(row);
    }
  }
  const ended = today >= congressYears(congress).end;
  const settled = box.settle(servingIn(careers, congress), congress);
  const fullName = (id: string): string => text(tables.cosponsors.find((r) => r.bioguide_id === id)?.full_name ?? tables.bills.find((r) => r.sponsor_bioguide_id === id)?.sponsor_full_name);
  const unlisted = box.missing(settled, careers, fullName, congress);
  const lawmakers = [...(congress === newest ? box.refresh(settled, congress) : settled), ...unlisted];
  if (unlisted.length) log(`On the roll but not on the member list: ${unlisted.map((m) => `${m.name} (${m.id})`).join(', ')}`);
  const voting = box.records();
  const passing = votes.filter(onBill);
  const splits = box.splits(passing);
  log(`Party totals on ${splits.size} of ${passing.length} votes on passing a bill`);
  const named = (rows: Row[]): Row[] => rows.map((row) => ({ ...row, bioguide_id: box.idOf(row) }));
  const ballots = ballotsFrom(named(notableRows), members);
  log(`${votes.length} votes by ${voting.size} people, ${lawmakers.length} lawmakers`);

  const meetings = await archive.rows('meetings', ['event_id', 'chamber', 'title', 'meeting_date', 'meeting_type', 'status', 'publisher_status', 'sittings', 'committees', 'subject_keys', 'videos', 'congress', 'congress_gov_meeting_type', 'not_held', 'document_references'], { congress: { $eq: congress } });
  const ids = new Set(meetings.map((m) => text(m.event_id)));
  const documents = await archive.rows('list', ['filename', 'title', 'document_kind', 'congress', 'hidden', 'meeting_keys', 'witness_keys']);
  const wanted = new Set(documents.flatMap((d, i) => (Number(d.congress) === congress ? [i] : [])));
  const committeeRows = await archive.rows('committees', ['system_code', 'name', 'chamber', 'parent_system_code'], undefined, ['committee_type', 'website', 'is_current']);
  const committees = committeesFrom(committeeRows);
  let committeeAssignments: CommitteeAssignment[] = [];
  if (gov.has('committee_assignments')) {
    try {
      const assignmentRows = await gov.rows(
        'committee_assignments',
        ['system_code', 'committee_name', 'chamber', 'bioguide_id'],
        ofCongress,
        ['parent_system_code', 'party', 'state', 'position', 'rank', 'is_subcommittee'],
      );
      committeeAssignments = committeeAssignmentsFrom(assignmentRows);
      log(`${committeeAssignments.length} committee assignments`);
    } catch (error) {
      log(`Skipped optional committee_assignments: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (gov.has('bill_committees')) {
    try {
      const billCommitteeRows = await gov.rows('bill_committees', ['bill_id', 'system_code'], byBill);
      const byBillId = new Map<string, Set<string>>();
      for (const row of billCommitteeRows) {
        const bid = text(row.bill_id);
        const code = text(row.system_code).toLowerCase();
        if (!bid || !code) continue;
        const set = byBillId.get(bid) ?? new Set<string>();
        set.add(code);
        byBillId.set(bid, set);
      }
      for (const bill of bills) {
        const codes = byBillId.get(bill.id);
        if (codes?.size) bill.committees = [...codes];
      }
      log(`${byBillId.size} bills with committee referrals`);
    } catch (error) {
      log(`Skipped optional bill_committees: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const hearings = hearingsFrom({
    meetings, documents,
    coverage: (await archive.rows('meeting_coverage', ['event_id', 'aspect', 'state'])).filter((r) => ids.has(text(r.event_id))),
    witnesses: (await archive.rows('witnesses', ['witness_key', 'event_id', 'name', 'display_name', 'position', 'organization', 'panel_order', 'display_order', 'witness_type', 'superseded_by', 'matched_bioguide_id'])).filter((r) => ids.has(text(r.event_id))),
    committees: committeeRows,
    recordings: await archive.rows('recordings', ['video_key', 'event_ids']),
    sources: (await archive.rows('sources', ['list_row', 'url', 'member_path', 'is_saved', 'link_text'])).filter((r) => wanted.has(Number(r.list_row))),
  }, congress, today);
  log(`${hearings.length} meetings, ${hearings.reduce((n, h) => n + h.witnesses.length, 0)} witnesses, ${hearings.reduce((n, h) => n + h.documents.length, 0)} documents`);

  const year = Number(congressYears(congress).start.slice(0, 4));
  const older = new Map<string, string[]>();
  const owners = new Map<string, string[]>();
  for (const row of await gov.rows('congress_bills', ['bill_id', 'congress', 'title', 'title_history'], { congress: { $in: [1, 0, -1, -2, -3].map((n) => String(congress + n)) } })) {
    const id = text(row.bill_id);
    for (const title of [text(row.title), ...list(row.title_history).map((t) => text(t.title))]) {
      if (!title) continue;
      push(owners, plainTitle(title), id);
      if ([congress - 1, congress - 2].includes(Number(row.congress))) push(older, withoutCongress(id), title);
    }
  }
  const lobbying = await lobbyingByBill(gov, congress, [year, year + 1], new Map(bills.map((b) => [b.id, { introduced: b.introduced, titles: [b.title, b.officialTitle, ...b.otherTitles].filter((t) => t !== undefined), earlier: older.get(withoutCongress(b.id)) ?? [] }])), owners, cache);
  for (const bill of bills) bill.lobbying = lobbying[bill.id] ?? bill.lobbying;
  log(`${Object.keys(lobbying).length} bills with lobbying`);

  const asOf = [...votes.map((v) => v.date), ...bills.flatMap((b) => (b.actions[0] ? [b.actions[0].date] : []))].reduce((max, d) => (d > max ? d : max), '');
  return {
    congress, ended, asOf, releases: [gov, archive].map((c) => ({ catalog: c.name, id: c.releaseId })),
    bills, votes, hearings, lawmakers, voting, ballots, splits,
    ...(committees.length ? { committees } : {}),
    ...(committeeAssignments.length ? { committeeAssignments } : {}),
  };
}
