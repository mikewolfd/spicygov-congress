/**
 * What stood out in the recorded votes, by fixed rules.
 *
 * A finding rests only on its own votes, never on the week it is shown in or on other findings.
 * So each build finds it again, under the same address, for as long as the votes are on record.
 */
import { billLabel, canBeLaw, didPass, isConcurrence, isFinalText, isOverride, isPassage, tieBroken, votesNeeded, neededText, voteQuestion } from './facts.ts';
import type { Action, Ballot, Bill, Vote } from './model.ts';

export type FindingKind = 'veto' | 'rejected' | 'short' | 'close';
export interface Finding {
  kind: FindingKind;
  path: string;
  /** The day of the vote that completed it. */
  date: string;
  title: string;
  text: string;
  /** The count, in a few words. */
  figure: string;
  /** The deciding vote is the last one. */
  votes: Vote[];
  billId?: string;
}

/** A vote is close when this many members changing sides would have turned it around. */
export const CLOSE = 3;

/** In the order the home page shows them. */
export const KINDS: Record<FindingKind, { name: string; rule: string }> = {
  veto: { name: 'Veto overridden', rule: 'Both chambers voted by two-thirds to make a bill law over the president’s veto.' },
  rejected: { name: 'Nominee rejected', rule: 'The Senate voted down someone the president had nominated.' },
  short: { name: 'Majority not enough', rule: 'A measure failed although more members voted yes than no.' },
  close: { name: 'Close vote', rule: `A vote on passing a bill would have gone the other way if ${CLOSE} or fewer members had switched sides.` },
};
const ORDER = Object.keys(KINDS) as FindingKind[];

/** How many members changing sides would have turned the vote around, or nothing when the rule isn't on record. */
export function switchesToFlip(v: Vote): number | undefined {
  const need = votesNeeded(v);
  if (need === undefined) return undefined;
  if (tieBroken(v)) return 1;
  return didPass(v) ? v.yes - need + 1 : Math.max(need - v.yes, 1);
}

const isRejection = (v: Vote): boolean => /nomination/i.test(v.question) && !/cloture|recommit|table|proceed/i.test(v.question) && !didPass(v) && v.yes + v.no > 0;
const isShort = (v: Vote): boolean => isPassage(v) && !didPass(v) && v.yes > v.no;
/** Turning down one more round of changes doesn't turn down the bill. */
const isCounterOffer = (v: Vote): boolean => /with more changes$/.test(voteQuestion(v)) || /\bconcur\b.*\bwith\b.*\bamendment/i.test(v.question);
const isClose = (v: Vote): boolean => isPassage(v) && (didPass(v) || !isCounterOffer(v)) && canBeLaw(v.billId) && v.yes + v.no > 0 && (switchesToFlip(v) ?? Infinity) <= CLOSE;
const isWonOverride = (v: Vote): boolean => Boolean(v.billId) && isOverride(v) && didPass(v);
/** The votes a finding could rest on, so that only their members' votes are read. */
export const standsOut = (v: Vote): boolean => isWonOverride(v) || isRejection(v) || isShort(v) || isClose(v);

/** "Jane Doe" from "Jane Doe, of Virginia, to be a Federal Trade Commissioner". */
export const nomineeOf = (v: Vote): string => v.subject.split(/,\s+(?:of|to be)\s/)[0]!.replace(/^(?:confirmation(?: of)?:?|nomination of)\s+/i, '').trim();

const cut = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit).replace(/[\s,;:]+\S*$/, '')}…`);

/** A name short enough for a headline. Many resolutions have only a long legal title. */
export function plainName(title: string): string {
  const t = title.replace(/,? and for other purposes$/i, '').trim();
  const rule = /disapprov(?:al|ing)\b.*?\brule (?:submitted|issued) by (?:the )?(.+?),? relating to (?:the )?(.+)$/i.exec(t);
  if (rule) return `a resolution canceling a rule from the ${rule[1]!.replace(/\bUnited States /g, '')} on “${cut(rule[2]!.replace(/["“”]/g, '').replace(/; Notice of Decision$/i, ''), 95)}”`;
  const local = /disapproving the action of the District of Columbia Council in approving (?:the )?(.+)$/i.exec(t);
  if (local) return `a resolution blocking the ${/^D\.C\./.test(local[1]!) ? '' : 'District of Columbia’s '}${cut(local[1]!, 120)}`;
  const emergency = /terminating the national emergency (.+)$/i.exec(t);
  if (emergency) return `a resolution ending the national emergency ${cut(emergency[1]!, 120)}`;
  const amendment = /^(?:a joint resolution )?proposing an amendment to the constitution of the united states (.+)$/i.exec(t);
  if (amendment) return `a constitutional amendment ${cut(amendment[1]!, 140)}`;
  const untitled = /^an? (?:act|bill|joint resolution)(?: joint resolution)? (.+)$/i.exec(t);
  if (untitled) return `a ${/^a joint/i.test(t) ? 'resolution' : 'bill'} ${cut(untitled[1]!, 90)}`;
  const legal = /^(?:(to)|(?:amending|relating|providing|expressing|directing|condemning|removing|disapproving|declaring)) /i.exec(t);
  if (legal) return `a ${legal[1] ? 'bill' : 'resolution'} ${cut(t[0]!.toLowerCase() + t.slice(1), 90)}`;
  return /\bAct\b(?:,? (?:of |for Fiscal Year )?\d{4}| [IVX]+)?$/.test(t) && !/^the /i.test(t) ? `the ${cut(t, 150)}` : cut(t, 150);
}
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const what = (v: Vote, name: string): string =>
  isOverride(v) ? `Overriding the veto of ${name}`
  : isConcurrence(v) ? `Accepting the ${v.chamber === 'House' ? 'Senate' : 'House'}’s changes to ${name}${isCounterOffer(v) ? ', with more changes,' : ''}`
  : isFinalText(v) ? `The final version of ${name}` : capital(name);

export function findingsIn(congress: number, votes: readonly Vote[], bills: ReadonlyMap<string, Bill>): Finding[] {
  const found: Finding[] = [];
  const nameOf = (v: Vote): string => {
    const bill = v.billId ? bills.get(v.billId) : undefined;
    const name = plainName(bill?.title ?? (v.subject || 'a measure'));
    // A legal title cut off partway says less than the bill's number.
    return bill && /^a bill .*…$/.test(name) ? billLabel(bill) : name;
  };
  const own = (id: string): string => `findings/${congress}/${id.replace(`${congress}-`, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}/`;

  const overrides = new Map<string, Vote[]>();
  for (const v of votes) if (isWonOverride(v)) overrides.set(v.billId!, [...(overrides.get(v.billId!) ?? []), v]);
  for (const [billId, group] of overrides) {
    if (new Set(group.map((v) => v.chamber)).size < 2) continue;
    group.sort((a, b) => a.date.localeCompare(b.date) || a.chamber.localeCompare(b.chamber));
    found.push({
      kind: 'veto', path: own(`veto-${billId.replace(`${congress}-`, '').replace('-', '')}`), date: group.at(-1)!.date, billId, votes: group,
      title: `Congress made ${nameOf(group[0]!)} law over the president’s veto`,
      text: 'Both chambers reached the two-thirds it takes to override a veto.',
      figure: `${group.map((v) => `${v.chamber} ${v.yes} to ${v.no}`).join('. ')}.`,
    });
  }

  for (const v of votes) {
    const base = { path: own(v.id), date: v.date, votes: [v], ...(v.billId ? { billId: v.billId } : {}) };
    const need = votesNeeded(v);
    const name = nameOf(v);
    // The name is then the other chamber's, and the bill's summary can be about something else.
    const bill = v.billId ? bills.get(v.billId) : undefined;
    const [first, second] = bill?.type.startsWith('h') ? ['House', 'Senate'] : ['Senate', 'House'];
    const swapped = bill?.replaced && isConcurrence(v) && v.chamber === first ? ` The ${second} had replaced the bill’s text.` : '';
    if (isRejection(v)) {
      found.push({
        ...base, kind: 'rejected', title: `The Senate rejected the nomination of ${nomineeOf(v) || 'a nominee'}`,
        text: v.subject ? `${v.subject.replace(/\.$/, '')}.` : 'The record doesn’t name the nominee.', figure: `${v.yes} to ${v.no}.`,
      });
    } else if (isShort(v)) {
      found.push({
        ...base, kind: 'short', title: `More ${v.chamber === 'House' ? 'House members' : 'senators'} voted yes than no on ${isOverride(v) ? 'overriding the veto of ' : isCounterOffer(v) ? 'more changes to ' : isConcurrence(v) ? `the ${v.chamber === 'House' ? 'Senate' : 'House'}’s changes to ` : isFinalText(v) ? 'the final version of ' : ''}${name}, and it still failed`,
        text: `${neededText(v)}${swapped}`,
        figure: `${v.yes} to ${v.no}.`,
      });
    } else if (isClose(v)) {
      const flip = switchesToFlip(v)!;
      found.push({
        ...base, kind: 'close',
        title: tieBroken(v) ? `The vice president broke a Senate tie on ${name}` : `${what(v, name)} ${didPass(v) ? `passed the ${v.chamber}` : `failed in the ${v.chamber}`}, ${v.yes} to ${v.no}`,
        text: tieBroken(v) ? 'The senators split evenly, and the vice president’s vote passed it.' : `It would have gone the other way if ${flip === 1 ? 'one member' : `${flip === 2 ? 'two' : 'three'} members`} had switched sides.${swapped}`,
        figure: `${v.yes} to ${v.no}.${need && need !== Math.floor((v.yes + v.no) / 2) + 1 ? ` It needed ${need}.` : ''}`,
      });
    }
  }
  return found.sort((a, b) => b.date.localeCompare(a.date) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.path.localeCompare(b.path));
}

/** For the home page: everything from the week up to `to` in order of kind, then the newest before it. */
export function newest(found: readonly Finding[], from: string, count = 4): Finding[] {
  const week = found.filter((f) => f.date >= from).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // One of each kind first, so four failed measures don't push out a rejected nominee.
  const first = week.filter((f, i) => week.findIndex((x) => x.kind === f.kind) === i);
  return [...first, ...week.filter((f) => !first.includes(f)), ...found.filter((f) => f.date < from)].slice(0, count);
}

export interface Check { source: string; verdict: 'agrees' | 'differs' | 'none'; text: string; }

const COUNTED = /(\d+)\s*[-–]\s*(\d+)(?!.*\d+\s*[-–]\s*\d+.*(?:roll no|record vote))[^\d]*(?:roll no\.?|record vote(?: number)?:?)\s*(\d+)/i;
/** What the bill's own history says about a vote, matched by the vote's number and day. */
export function historyCount(actions: readonly Action[], v: Vote): { yes: number; no: number } | undefined {
  for (const a of actions) {
    const m = a.date === v.date ? COUNTED.exec(a.text) : null;
    if (m && Number(m[3]) === v.number) return { yes: Number(m[1]), no: Number(m[2]) };
  }
  return undefined;
}

const count = (ballots: readonly Ballot[], cast: Ballot['cast']): number => ballots.filter((b) => b.cast === cast).length;

/** Comparisons that can come out either way. Background never counts as a check. */
export function checksOf(v: Vote, ballots: readonly Ballot[], bill?: Bill): Check[] {
  const checks: Check[] = [];
  const same = (yes: number, no: number): Check['verdict'] => (yes === v.yes && no === v.no ? 'agrees' : 'differs');
  const [yes, no] = [count(ballots, 'yes'), count(ballots, 'no')];
  checks.push(ballots.length
    ? { source: 'Each member’s own vote', verdict: same(yes, no), text: `Counting them one by one gives ${yes} to ${no}. The official total is ${v.yes} to ${v.no}.` }
    : { source: 'Each member’s own vote', verdict: 'none', text: 'Our tables don’t list how each member voted.' });

  const need = votesNeeded(v);
  checks.push(need === undefined
    ? { source: 'The rule for passing', verdict: 'none', text: 'The record doesn’t say what share of the votes was needed.' }
    : tieBroken(v) ? { source: 'The rule for passing', verdict: 'agrees', text: 'A tie fails in the Senate unless the vice president votes yes. The record says it passed.' }
    : { source: 'The rule for passing', verdict: v.yes >= need === didPass(v) ? 'agrees' : 'differs', text: `With ${v.yes + v.no} voting yes or no, it needed ${need} yes votes and got ${v.yes}. The official result is “${v.result}”.` });

  if (bill) {
    const history = historyCount(bill.actions, v);
    // Congress.gov adds the vice president's vote to a tie, and the Senate lists it apart.
    checks.push(history && tieBroken(v) && history.yes === v.yes + 1 && history.no === v.no
      ? { source: 'The bill’s history on Congress.gov', verdict: 'agrees', text: `It gives the count as ${history.yes} to ${history.no}, with the vice president’s vote added.` }
      : history
      ? { source: 'The bill’s history on Congress.gov', verdict: same(history.yes, history.no), text: `It gives the count as ${history.yes} to ${history.no}.` }
      : { source: 'The bill’s history on Congress.gov', verdict: 'none', text: 'We found no count for this vote there.' });
  }
  return checks;
}

export interface PartyCount { party: string; yes: number; no: number; absent: number; }
export function partySplit(ballots: readonly Ballot[]): PartyCount[] {
  const parties = new Map<string, PartyCount>();
  for (const { member, cast } of ballots) {
    const row = parties.get(member.party) ?? { party: member.party, yes: 0, no: 0, absent: 0 };
    row[cast === 'yes' || cast === 'no' ? cast : 'absent'] += 1;
    parties.set(member.party, row);
  }
  return [...parties.values()].sort((a, b) => b.yes + b.no + b.absent - (a.yes + a.no + a.absent));
}

/** Members who voted against most of their own party. Independents have no party to break with. */
export function brokeAway(ballots: readonly Ballot[]): Ballot[] {
  const side = new Map(partySplit(ballots).filter((p) => ['R', 'D'].includes(p.party) && p.yes !== p.no).map((p) => [p.party, p.yes > p.no ? 'no' : 'yes']));
  return ballots.filter((b) => side.get(b.member.party) === b.cast).sort((a, b) => a.member.party.localeCompare(b.member.party) || a.member.name.localeCompare(b.member.name));
}
