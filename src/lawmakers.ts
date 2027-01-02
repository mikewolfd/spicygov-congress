/** Who held a seat, how they voted and what they introduced, worked out from the records alone. */
import { billLabel, billPath, canBeLaw, isPassage, longDate, ordinal, STATES, type Standing } from './facts.ts';
import type { Ballots, Chamber, Lawmaker, Records, Term, Vote } from './model.ts';
import type { View } from './view.ts';

export const lawmakerPath = (id: string): string => `lawmakers/${id}/`;

/** Places that send someone to the House who can't vote on passing a bill. */
const TERRITORIES: Record<string, string> = { AS: 'American Samoa', DC: 'the District of Columbia', GU: 'Guam', MP: 'the Northern Mariana Islands', PR: 'Puerto Rico', VI: 'the U.S. Virgin Islands' };
export const PLACES: Record<string, string> = { ...STATES, ...Object.fromEntries(Object.entries(TERRITORIES).map(([k, v]) => [k, v.replace(/^the /, '')])) };
export const isDelegate = (t: Pick<Term, 'state' | 'chamber'>): boolean => t.chamber === 'House' && t.state in TERRITORIES;

/** The votes give a party's letter, and the member list its name. */
export const PARTY_NAME: Record<string, string> = { R: 'Republican', D: 'Democrat', I: 'Independent', L: 'Libertarian', ID: 'Independent' };
const PARTY_PLURAL: Record<string, string> = { Republican: 'Republicans', Democrat: 'Democrats' };
export const hasSides = (party: string): boolean => party in PARTY_PLURAL;
/** Who a vote "against most of the party" went against, or nothing for someone outside the two parties. */
export function ownParty(parties: readonly string[]): string | undefined {
  const known = parties.filter(hasSides);
  return known.length > 1 || (known.length && parties.length > 1) ? 'of their party at the time' : PARTY_PLURAL[known[0] ?? ''];
}

export const roleName = (t: Term): string => (t.chamber === 'Senate' ? 'Senator' : t.state === 'PR' ? 'Resident commissioner' : isDelegate(t) ? 'Delegate' : 'Representative');
/** "Representative for Ohio’s 8th District" */
export function seatOf(t: Term): string {
  const place = TERRITORIES[t.state] ?? STATES[t.state] ?? t.state;
  return t.chamber === 'House' && !isDelegate(t) && t.district ? `${roleName(t)} for ${place}’s ${ordinal(t.district)} District` : `${roleName(t)} for ${place}`;
}

/** The letter for a position as the tables state it. They file "Guilty" in an impeachment trial as a yes. */
export const ballotOf = (normalized: string, position = ''): string =>
  (/^guilty$/i.test(position) ? 'G' : /^not guilty$/i.test(position) ? 'Q' : ({ yea: 'Y', nay: 'N', present: 'P', not_voting: 'M' } as Record<string, string>)[normalized] ?? 'O');
export const BALLOT: Record<string, string> = { Y: 'Yes', N: 'No', G: 'Guilty', Q: 'Not guilty', P: 'Present', M: 'Did not vote', O: 'Other' };

/** One chamber's votes in the order that `Ballots` follows, the newest first. */
export const votesIn = (votes: readonly Vote[], chamber: Chamber): Vote[] =>
  votes.filter((v) => v.chamber === chamber).sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);

/** A vote on passing something that can become law. */
export const onBill = (v: Vote): boolean => canBeLaw(v.billId) && isPassage(v);

export interface Cast { vote: Vote; ballot: string; }
/** Whether a yes or no went against most of the party. */
export const isSplit = (ballot: string): boolean => /[a-z]/.test(ballot);
export interface SponsoredBill { path: string; title: string; label: string; standing: string; since: string; group: Standing['group']; passed: Chamber[]; /** The furthest step it reached. */ reach: number; }
export interface LawmakerCommittee { slug: string; name: string; role?: string; source: 'assignment' | 'hearing'; subcommittees: string[]; }
export const MAX_COSPONSORED = 15;
export const MAX_COSPONSORED_PRIOR = 6;
/** What one Congress holds about one lawmaker. */
export interface Chapter {
  congress: number;
  ended: boolean;
  /** The last seat they held in it. */
  term: Term;
  /** More than one when they changed party, the earliest first. */
  parties: string[];
  bills: SponsoredBill[];
  /** Furthest-along bills they cosponsored in this Congress, capped at MAX_COSPONSORED. */
  cosponsored: SponsoredBill[];
  signedOn: number;
  /** Committees they served on (from committee_assignments) or appeared before in hearings. */
  committees: LawmakerCommittee[];
  ballots: Ballots;
  /** Votes they could take part in, those they missed, and those where they went against most of their party. */
  could: number; missed: number; split: number;
  /** Votes the House held while they had a seat in it. Set only for a Speaker, whom the roll leaves out of most of them. */
  held?: number;
  /** The newest few on passing bills, or of any kind for someone who can't vote on those. */
  latest: Cast[];
}

/** How far a bill got. One that was stopped keeps the steps it took first: a vetoed bill had reached the president. */
export function reach({ group, steps }: Pick<Standing, 'group' | 'steps'>): number {
  if (group !== 'stopped') return { law: 6, president: 5, both: 4, one: 3, floor: 1, committee: 0 }[group];
  if (steps.some((s) => s.name === 'President' && s.state === 'stopped')) return 5;
  const chambers = steps.filter((s) => s.name === 'House' || s.name === 'Senate');
  const passed = chambers.filter((s) => s.state === 'done').length;
  return passed ? passed + 2 : chambers.some((s) => s.state === 'stopped') ? 2 : 0;
}
export const LATEST = 10;

/** Missing from over a tenth of the roll between their first vote and their last. Someone sworn in late is not: their gap comes before. */
const leftOut = (letters = ''): boolean => {
  const own = letters.trim();
  return own.replaceAll(' ', '').length < own.length * 0.9;
};

/** Every lawmaker's part in one Congress. */
export function chaptersOf(view: View, votes: Record<Chamber, Vote[]>, maxCosponsored = MAX_COSPONSORED): Map<string, Chapter> {
  const { records } = view;
  const chapters = new Map<string, Chapter>();
  for (const m of records.lawmakers) {
    const { ballots = {}, parties = [] } = records.voting.get(m.id) ?? {};
    const term = seatIn(m, records.congress)!;
    const cast = (['House', 'Senate'] as const).flatMap((chamber) => votes[chamber].map((vote, i): Cast => ({ vote, ballot: ballots[chamber]?.[i] ?? ' ' }))).filter((c) => c.ballot !== ' ');
    chapters.set(m.id, {
      congress: records.congress, ended: records.ended, term, parties: parties.length ? parties : [term.party], bills: [], cosponsored: [], signedOn: 0, committees: [], ballots,
      could: cast.length, missed: cast.filter((c) => c.ballot === 'M').length, split: cast.filter((c) => isSplit(c.ballot)).length,
      ...(leftOut(ballots.House) ? { held: votes.House.filter((v) => m.terms.some((t) => t.chamber === 'House' && t.start <= v.date && v.date <= t.end)).length } : {}),
      latest: (cast.some((c) => onBill(c.vote)) ? cast.filter((c) => onBill(c.vote)) : cast).sort((a, b) => b.vote.date.localeCompare(a.vote.date)).slice(0, LATEST),
    });
  }
  const billSort = (a: SponsoredBill, b: SponsoredBill): number => b.reach - a.reach || b.since.localeCompare(a.since) || a.path.localeCompare(b.path);
  for (const bill of records.bills) {
    const standing = view.standings.get(bill.id)!;
    const item: SponsoredBill = {
      path: billPath(bill), title: bill.title, label: billLabel(bill), standing: standing.label, since: standing.since, group: standing.group, reach: reach(standing),
      passed: standing.steps.flatMap((s) => (s.state === 'done' && (s.name === 'House' || s.name === 'Senate') ? [s.name] : [])),
    };
    chapters.get(bill.sponsor?.id ?? '')?.bills.push(item);
    for (const c of bill.cosponsors) {
      const chapter = chapters.get(c.id);
      if (!chapter) continue;
      chapter.signedOn += 1;
      chapter.cosponsored.push(item);
    }
  }
  for (const chapter of chapters.values()) {
    chapter.bills.sort(billSort);
    chapter.cosponsored.sort(billSort);
    if (chapter.cosponsored.length > maxCosponsored) chapter.cosponsored.length = maxCosponsored;
  }

  // Attach formal committee assignments when loaded, grouping subcommittees under their parent committee.
  const assignedByMember = new Map<string, Map<string, LawmakerCommittee>>();
  const subParentCode = new Map((records.committees ?? []).filter((c) => c.parentSystemCode).map((c) => [c.systemCode.toLowerCase(), c.parentSystemCode!.toLowerCase()]));
  for (const a of records.committeeAssignments ?? []) {
    if (!chapters.has(a.bioguideId)) continue;
    const code = a.systemCode.toLowerCase();
    const parentCode = a.parentSystemCode?.toLowerCase() ?? subParentCode.get(code);
    const parent = (parentCode ? view.committees.byCode.get(parentCode) : view.committees.byCode.get(code)) ?? view.committees.byName.get(a.committeeName);
    if (!parent) continue;
    const own = assignedByMember.get(a.bioguideId) ?? new Map<string, LawmakerCommittee>();
    const existing = own.get(parent.slug) ?? { slug: parent.slug, name: parent.fullName, source: 'assignment' as const, subcommittees: [] };
    if (a.isSubcommittee || parentCode) {
      if (a.committeeName && !existing.subcommittees.includes(a.committeeName)) existing.subcommittees.push(a.committeeName);
    } else if (a.position && !existing.role) {
      existing.role = a.position;
    }
    own.set(parent.slug, existing);
    assignedByMember.set(a.bioguideId, own);
  }
  for (const [id, own] of assignedByMember) {
    const list = [...own.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const c of list) c.subcommittees.sort((a, b) => a.localeCompare(b));
    chapters.get(id)!.committees = list;
  }

  // Fallback for members without formal assignment rows: committees of hearings where they appeared.
  for (const h of records.hearings) {
    const resolved = h.committees.map((name) => view.committees.byName.get(name)).filter((c): c is NonNullable<typeof c> => Boolean(c));
    if (!resolved.length) continue;
    for (const w of h.witnesses) {
      if (!w.lawmaker || assignedByMember.has(w.lawmaker)) continue;
      const chapter = chapters.get(w.lawmaker);
      if (!chapter) continue;
      for (const c of resolved) {
        if (!chapter.committees.some((x) => x.slug === c.slug)) {
          chapter.committees.push({ slug: c.slug, name: c.fullName, source: 'hearing', subcommittees: [] });
        }
      }
    }
  }
  for (const chapter of chapters.values()) chapter.committees.sort((a, b) => a.name.localeCompare(b.name));
  return chapters;
}

/** The days a Congress covers, without the last one, which belongs to the next. */
const spans = (t: Term, congress: number): boolean => {
  const year = 1789 + (congress - 1) * 2;
  return t.start < `${year + 2}-01-03` && t.end > `${year}-01-03`;
};
/** The last seat someone held in a Congress, or nothing if they were not in it. */
export const seatIn = (m: Pick<Lawmaker, 'terms'>, congress: number): Term | undefined => m.terms.find((t) => spans(t, congress));

/** The latest term, and when they came and went. */
export function service(m: Lawmaker, asOf: string): { term: Term; serving: boolean; since: string; until?: string } {
  const term = m.terms[0]!;
  const serving = term.end > asOf;
  return { term, serving, since: m.terms.at(-1)!.start, ...(serving ? {} : { until: term.end }) };
}
export const tenure = (m: Lawmaker, asOf: string): string => {
  const { term, serving, since, until } = service(m, asOf);
  if (m.terms.length === 1 && term.fromVotes === 'start') return `First recorded vote on ${longDate(since)}. Our list of members doesn’t include them yet${term.chamber === 'House' && term.district === undefined ? ', so their full name and district are missing here' : ''}.`;
  const began = `First took office on ${longDate(since)}`;
  if (!serving) return term.fromVotes === 'end' ? `${began}. Last on the roll for a vote on ${longDate(until!)}.` : `${began} and served until ${longDate(until!)}.`;
  return term.fromVotes === 'start' ? `${began}. First recorded vote as ${roleName(term).toLowerCase()} on ${longDate(term.start)}${m.terms[1]!.end < term.start ? ', after time away' : ''}.` : `${began}.`;
};
