/** Who held a seat, how they voted and what they introduced, worked out from the records alone. */
import { billLabel, billPath, canBeLaw, isPassage, longDate, ordinal, STATES, type Standing } from './facts.ts';
import type { Ballots, Chamber, Lawmaker, Records, Term, Vote } from './model.ts';
import type { View } from './view.ts';

export const lawmakerPath = (id: string): string => `lawmakers/${id}/`;

/** Places that send someone to the House who can't vote on passing a bill. */
const TERRITORIES: Record<string, string> = { AS: 'American Samoa', DC: 'the District of Columbia', GU: 'Guam', MP: 'the Northern Mariana Islands', PR: 'Puerto Rico', VI: 'the U.S. Virgin Islands' };
export const PLACES: Record<string, string> = { ...STATES, ...Object.fromEntries(Object.entries(TERRITORIES).map(([k, v]) => [k, v.replace(/^the /, '')])) };
export const isDelegate = (t: Pick<Term, 'state' | 'chamber'>): boolean => t.chamber === 'House' && t.state in TERRITORIES;

const PARTY_PLURAL: Record<string, string> = { Republican: 'Republicans', Democrat: 'Democrats' };
export const partyMembers = (party: string): string => PARTY_PLURAL[party] ?? `${party} members`;

export const roleName = (t: Term): string => (t.chamber === 'Senate' ? 'Senator' : t.state === 'PR' ? 'Resident commissioner' : isDelegate(t) ? 'Delegate' : 'Representative');
/** "Representative for Ohio’s 8th District" */
export function seatOf(t: Term): string {
  const place = TERRITORIES[t.state] ?? STATES[t.state] ?? t.state;
  return t.chamber === 'House' && !isDelegate(t) && t.district ? `${roleName(t)} for ${place}’s ${ordinal(t.district)} District` : `${roleName(t)} for ${place}`;
}

/** The letter for a position as the tables state it. A vote for a named person is neither yes nor no. */
export const ballotOf = (position: string): string => ({ yea: 'Y', nay: 'N', present: 'P', not_voting: 'M' } as Record<string, string>)[position] ?? 'O';
export const BALLOT: Record<string, string> = { Y: 'Yes', N: 'No', P: 'Present', M: 'Did not vote', O: 'Other' };

/** One chamber's votes in the order that `Ballots` follows, the newest first. */
export const votesIn = (votes: readonly Vote[], chamber: Chamber): Vote[] =>
  votes.filter((v) => v.chamber === chamber).sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);

/** The term someone was serving on a day. On the day a term changes hands, the newer one counts. */
export const termOn = (m: Lawmaker, day: string, chamber?: Chamber): Term | undefined =>
  m.terms.find((t) => t.start <= day && day <= t.end && (!chamber || t.chamber === chamber));

export type Sides = Record<string, 'Y' | 'N'>;
/** How most of each party voted, for each vote of a chamber. A party split evenly has no side. */
export function partySides(records: Pick<Records, 'lawmakers' | 'ballots'>, votes: readonly Vote[], chamber: Chamber): Sides[] {
  const counts = votes.map((): Record<string, number> => ({}));
  for (const m of records.lawmakers) {
    const cast = records.ballots.get(m.id)?.[chamber];
    if (!cast) continue;
    votes.forEach((v, i) => {
      if (cast[i] !== 'Y' && cast[i] !== 'N') return;
      const party = termOn(m, v.date, chamber)?.party;
      if (party && party in PARTY_PLURAL) counts[i]![party] = (counts[i]![party] ?? 0) + (cast[i] === 'Y' ? 1 : -1);
    });
  }
  return counts.map((c) => Object.fromEntries(Object.entries(c).filter(([, n]) => n).map(([party, n]) => [party, n > 0 ? 'Y' : 'N'])));
}

/** A vote on passing something that can become law. */
export const onBill = (v: Vote): boolean => canBeLaw(v.billId) && isPassage(v);

export interface Cast { vote: Vote; ballot: string; split: boolean; }
export interface SponsoredBill { path: string; title: string; label: string; standing: string; since: string; group: Standing['group']; passed: Chamber[]; }
/** What one Congress holds about one lawmaker. */
export interface Chapter {
  congress: number;
  ended: boolean;
  /** The last seat they held in it. */
  term: Term;
  bills: SponsoredBill[];
  signedOn: number;
  /** As in the records, with a small letter for a yes or no that went against most of their party. */
  ballots: Ballots;
  /** Votes they could take part in, those they missed, and those where they went against most of their party. */
  could: number; missed: number; split: number;
  /** The newest few on passing bills, for the page as it is first shown. */
  latest: Cast[];
}

const FURTHEST: Standing['group'][] = ['law', 'president', 'both', 'one', 'floor', 'stopped', 'committee'];
export const LATEST = 10;

/** Every lawmaker's part in one Congress. */
export function chaptersOf(view: View, sides: Record<Chamber, Sides[]>, votes: Record<Chamber, Vote[]>): Map<string, Chapter> {
  const { records } = view;
  const chapters = new Map<string, Chapter>();
  for (const m of records.lawmakers) {
    const ballots = records.ballots.get(m.id) ?? {};
    const marked: Ballots = {};
    const cast = (['House', 'Senate'] as const).flatMap((chamber) => {
      const own = votes[chamber].map((vote, i): Cast => {
        const ballot = ballots[chamber]?.[i] ?? ' ';
        const side = sides[chamber][i]![termOn(m, vote.date, chamber)?.party ?? ''];
        return { vote, ballot, split: Boolean(side) && (ballot === 'Y' || ballot === 'N') && ballot !== side };
      });
      if (ballots[chamber]) marked[chamber] = own.map((c) => (c.split ? c.ballot.toLowerCase() : c.ballot)).join('');
      return own.filter((c) => c.ballot !== ' ');
    });
    chapters.set(m.id, {
      congress: records.congress, ended: records.ended, term: seatIn(m, records.congress)!, bills: [], signedOn: 0, ballots: marked,
      could: cast.length, missed: cast.filter((c) => c.ballot === 'M').length, split: cast.filter((c) => c.split).length,
      latest: cast.filter((c) => onBill(c.vote)).sort((a, b) => b.vote.date.localeCompare(a.vote.date)).slice(0, LATEST),
    });
  }
  for (const bill of records.bills) {
    const standing = view.standings.get(bill.id)!;
    chapters.get(bill.sponsor?.id ?? '')?.bills.push({
      path: billPath(bill), title: bill.title, label: billLabel(bill), standing: standing.label, since: standing.since, group: standing.group,
      passed: standing.steps.flatMap((s) => (s.state === 'done' && (s.name === 'House' || s.name === 'Senate') ? [s.name] : [])),
    });
    for (const c of bill.cosponsors) {
      const chapter = chapters.get(c.id);
      if (chapter) chapter.signedOn += 1;
    }
  }
  for (const { bills } of chapters.values()) bills.sort((a, b) => FURTHEST.indexOf(a.group) - FURTHEST.indexOf(b.group) || b.since.localeCompare(a.since) || a.path.localeCompare(b.path));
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
  const { serving, since, until } = service(m, asOf);
  return serving ? `First took office on ${longDate(since)}.` : `First took office on ${longDate(since)} and left on ${longDate(until!)}.`;
};
