/** The records with the lookups and standings that more than one page needs. */
import { buildCommitteeDirectory, type CommitteeDirectory } from './committees.ts';
import { billLabel, canBeLaw, nameThenAndNow, standingOf, wasHeld, type Standing } from './facts.ts';
import { findingsIn, type Finding } from './findings.ts';
import { votesIn } from './lawmakers.ts';
import type { Bill, Chamber, Hearing, Lawmaker, Records, Tie, Vote, Witness } from './model.ts';

export interface Related { bill: Bill; tie: Tie; }

export interface View {
  records: Records;
  bills: ReadonlyMap<string, Bill>;
  hearings: ReadonlyMap<string, Hearing>;
  votes: ReadonlyMap<string, Vote>;
  /** Everyone with a page of their own. */
  lawmakers: ReadonlyMap<string, Lawmaker>;
  votesOf: ReadonlyMap<string, Vote[]>;
  hearingsOf: ReadonlyMap<string, Hearing[]>;
  /** Meetings that listed a bill and were then called off. */
  calledOffOf: ReadonlyMap<string, Hearing[]>;
  standings: ReadonlyMap<string, Standing>;
  /** The bills tied to each bill that have a page here, identical ones first, then the ones that got furthest. */
  relatedOf: ReadonlyMap<string, readonly Related[]>;
  /** The newest first. */
  findings: readonly Finding[];
  /** Committee directory, lookup maps, and bill-to-committee links for this Congress. */
  committees: CommitteeDirectory;
  /** Each chamber's votes in the exact index order used by `records.voting`. */
  chamberVotes: Record<Chamber, Vote[]>;
  /** Index of each vote within its chamber's `chamberVotes` list. */
  voteIndexById: ReadonlyMap<string, number>;
}

function groupBy<T>(items: readonly T[], keys: (item: T) => readonly string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const key of new Set(keys(item))) {
      const group = groups.get(key);
      if (group) group.push(item); else groups.set(key, [item]);
    }
  }
  return groups;
}

const FAR = { committee: 0, floor: 1, one: 2, both: 3, president: 4, law: 5 } as const;
/** How far a bill got. One that was stopped counts for the chambers that had passed it by then. */
function far({ group, steps, label }: Standing): number {
  if (label === 'Vetoed') return FAR.president;
  if (group !== 'stopped') return FAR[group];
  const passed = steps.filter((s) => /^(?:House|Senate)$/.test(s.name) && s.state === 'done').length;
  return passed ? passed + 1 : Number(steps[0]?.state === 'done');
}

const COMMON = new Set(['the', 'and', 'for', 'act', 'bill', 'resolution', 'joint', 'other', 'purposes']);
const SMALL = new Set(['of', 'to', 'in', 'on', 'by', 'or', 'an', 'as', 'at']);
const significant = (title: string): Set<string> => new Set(title.toLowerCase().replace(/[’']/g, '').match(/[a-z]{3,}/g)?.filter((w) => !COMMON.has(w)));
const titleTokens = (title: string): Set<string> => new Set(title.toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]{2,}/g)?.filter((w) => !COMMON.has(w) && !SMALL.has(w)));
/** A bill listed as identical can later be emptied and filled with something else, which its title then shows. */
export function sameSubject(a: string, b: string): boolean {
  const [x, y] = [significant(a), significant(b)];
  const least = Math.min(x.size, y.size);
  // One word in two is not enough: "College Affordability" is not "Community College Student Success".
  return a === b || (least > 0 && [...x].filter((w) => y.has(w)).length >= (least <= 2 ? least : least / 2));
}
/** Two titles with the same non-trivial words, acronyms and numbers. */
export function sameTitle(a: string, b: string): boolean {
  const [x, y] = [titleTokens(a), titleTokens(b)];
  return x.size > 0 && x.size === y.size && [...x].every((w) => y.has(w));
}

/**
 * What a listed tie can be trusted to say. Resolutions listed as identical are often for another year, person or event, and most
 * end with one chamber.
 */
function settled(tie: Tie, from: Bill, to: Bill): Tie {
  if (tie === 'other' || !canBeLaw(from.id) || !canBeLaw(to.id)) return 'other';
  return tie === 'same' && !sameSubject(from.title, to.title) ? 'other' : tie;
}

const FIRST: Record<Tie, number> = { same: 0, within: 1, holds: 2, other: 3 };
const BACK: Record<Tie, Tie> = { same: 'same', within: 'holds', holds: 'within', other: 'other' };

/** The record often states a tie on one of the two bills only, so each is read in both directions. */
function relatedIn(bills: ReadonlyMap<string, Bill>, standings: ReadonlyMap<string, Standing>): Map<string, Related[]> {
  const ties = new Map<string, Map<string, Tie>>();
  const add = (from: string, to: string, tie: Tie): void => {
    const own = ties.get(from) ?? new Map<string, Tie>();
    const had = own.get(to);
    if (!had || FIRST[tie] < FIRST[had]) ties.set(from, own.set(to, tie));
  };
  for (const bill of bills.values()) {
    for (const { id, tie } of bill.related ?? []) {
      const to = bills.get(id);
      if (!to) continue;
      const kept = settled(tie, bill, to);
      add(bill.id, id, kept);
      add(id, bill.id, BACK[kept]);
    }
  }
  const reach = (r: Related): number => far(standings.get(r.bill.id)!);
  return new Map([...ties].map(([id, own]) => [id, [...own].map(([to, tie]) => ({ bill: bills.get(to)!, tie }))
    .sort((a, b) => FIRST[a.tie] - FIRST[b.tie] || reach(b) - reach(a) || a.bill.type.localeCompare(b.bill.type) || a.bill.number - b.bill.number)]));
}

/**
 * The bill that carried this one's text further than this one got, through at least one chamber. A law comes before anything else.
 * With none on record, a bill that Congress lists as related counts when it has exactly the same title and moved later: otherwise
 * a page says a bill is waiting when its namesake has gone to the president.
 */
export function carriedBy(view: View, bill: Bill): Related | undefined {
  const own = far(view.standings.get(bill.id)!);
  const reach = (r: Related): number => far(view.standings.get(r.bill.id)!);
  const related = view.relatedOf.get(bill.id) ?? [];
  const since = view.standings.get(bill.id)!.since;
  const namesake = (r: Related): boolean => {
    const theirs = view.standings.get(r.bill.id)!;
    return r.tie === 'other' && canBeLaw(bill.id) && canBeLaw(r.bill.id) && sameTitle(r.bill.title, bill.title) && theirs.group !== 'stopped'
      && reach(r) > Math.max(own, FAR.floor) && (reach(r) >= FAR.president || theirs.since > since);
  };
  return related
    .filter((r) => (r.tie === 'same' && reach(r) > Math.max(own, FAR.floor)) || (r.tie === 'within' && own < FAR.law && reach(r) === FAR.law))
    .sort((a, b) => reach(b) - reach(a))[0] ?? related.filter(namesake).sort((a, b) => reach(b) - reach(a))[0];
}

export function viewOf(records: Records): View {
  const votesOf = groupBy(records.votes, (v) => (v.billId ? [v.billId] : []));
  const bills = new Map(records.bills.map((b) => [b.id, b]));
  const lawmakers = new Map(records.lawmakers.map((m) => [m.id, m]));
  const standings = new Map(records.bills.map((b) => [b.id, standingOf(b, votesOf.get(b.id), records.ended)]));
  const chamberVotes: Record<Chamber, Vote[]> = {
    House: votesIn(records.votes, 'House'),
    Senate: votesIn(records.votes, 'Senate'),
  };
  const voteIndexById = new Map<string, number>();
  for (const list of Object.values(chamberVotes)) list.forEach((v, i) => voteIndexById.set(v.id, i));
  return {
    records,
    bills,
    hearings: new Map(records.hearings.map((h) => [h.id, h])),
    votes: new Map(records.votes.map((v) => [v.id, v])),
    lawmakers,
    votesOf,
    hearingsOf: groupBy(records.hearings.filter(wasHeld), (h) => h.billIds),
    calledOffOf: groupBy(records.hearings.filter((h) => !wasHeld(h)), (h) => h.billIds),
    standings,
    relatedOf: relatedIn(bills, standings),
    findings: findingsIn(records.congress, records.votes, bills),
    committees: buildCommitteeDirectory(records, standings, lawmakers),
    chamberVotes,
    voteIndexById,
  };
}

export const findingOf = (view: View, v: Vote): Finding | undefined => view.findings.find((f) => f.votes.some((x) => x.id === v.id));

/** A person's title and group, once when the record gives the same words for both. */
export const roleOf = (w: Witness): string => [...new Set([w.position, w.organization].filter(Boolean))].join(', ');

export const fromCongress = (w: Witness): boolean => Boolean(w.lawmaker) || [w.position, w.organization].includes('Member of Congress');
/** The people Congress heard from come before its own members. */
export const guestsFirst = (witnesses: readonly Witness[]): Witness[] => [...witnesses.filter((w) => !fromCongress(w)), ...witnesses.filter(fromCongress)];

/** What a vote was on: the bill's name at the time, its number, and today's title when that has changed. */
export const nameOf = (view: View, v: Vote): string | undefined => {
  const bill = v.billId ? view.bills.get(v.billId) : undefined;
  const name = bill && nameThenAndNow(bill, v, billLabel(bill));
  return name === bill?.title ? bill && `${name} (${billLabel(bill)})` : name;
};
