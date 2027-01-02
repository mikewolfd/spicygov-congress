/** What the pages say about a record, worked out from the record alone. */
import type { Action, Bill, Chamber, Hearing, Vote } from './model.ts';

const TYPE_LABEL: Record<string, string> = {
  hr: 'H.R.', s: 'S.', hjres: 'H.J.Res.', sjres: 'S.J.Res.',
  hconres: 'H.Con.Res.', sconres: 'S.Con.Res.', hres: 'H.Res.', sres: 'S.Res.',
};
const TYPE_PATH: Record<string, string> = {
  hr: 'house-bill', s: 'senate-bill', hjres: 'house-joint-resolution', sjres: 'senate-joint-resolution',
  hconres: 'house-concurrent-resolution', sconres: 'senate-concurrent-resolution',
  hres: 'house-resolution', sres: 'senate-resolution',
};
/** Only these can become law. The rest state a chamber's view or set its rules. */
const CAN_BE_LAW = new Set(['hr', 's', 'hjres', 'sjres']);

export const canBeLaw = (billId?: string): boolean => CAN_BE_LAW.has(billId?.split('-')[1] ?? '');

export const billLabel = (b: { type: string; number: number }): string => `${TYPE_LABEL[b.type] ?? b.type.toUpperCase()} ${b.number}`;
export const billPath = (b: { congress: number; type: string; number: number }): string => `bills/${b.congress}/${b.type}${b.number}/`;
export const hearingPath = (h: { id: string }): string => `hearings/${h.id}/`;
export const committeePath = (slug: string): string => `committees/${slug}/`;

/** Stable roll slug within a Congress and chamber, keeping Session 1 and Session 2 distinct. */
export function voteSlug(v: Pick<Vote, 'id' | 'number'>): string {
  const match = /^(?:\d+-)?(?:house|senate)-(.+)$/i.exec(v.id.trim());
  const raw = match ? match[1]! : v.id.trim() || String(v.number);
  return raw.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || String(v.number);
}
export const votePath = (congress: number, v: Pick<Vote, 'id' | 'chamber' | 'number'>): string =>
  `votes/${congress}/${v.chamber.toLowerCase()}/${voteSlug(v)}/`;

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens > 10 && tens < 14 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}
export const congressGovUrl = (b: { congress: number; type: string; number: number }): string =>
  `https://www.congress.gov/bill/${ordinal(b.congress)}-congress/${TYPE_PATH[b.type]}/${b.number}`;

/** The first day of a Congress is January 3 of an odd year. */
export const congressYears = (congress: number): { start: string; end: string } => {
  const year = 1789 + (congress - 1) * 2;
  return { start: `${year}-01-03`, end: `${year + 2}-01-03` };
};
const daysAfter = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The Congress the site opens on. It changes a week in, when the new one has records to show. */
export const congressOn = (today: string): number => Math.floor((Number(daysAfter(today, -9).slice(0, 4)) - 1789) / 2) + 1;
/** The day the lawmaker pages describe: the date of the records, or the last full day of the Congress when that has passed. */
export const seatedOn = (congress: number, asOf: string): string => {
  const last = daysAfter(congressYears(congress).end, -1);
  return asOf < last ? asOf : last;
};
/** "2023 to 2024", the two years a Congress works in. */
export const yearsOf = (congress: number): string => `${1787 + congress * 2} to ${1788 + congress * 2}`;
/** The president can sign a bill, and offices can add to its record, for some weeks after a Congress ends. */
export const SIGNING_DAYS = 45;

export const STATES: Record<string, string> = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };

const DAY = /^\d{4}-\d{2}-\d{2}/;
/** A day inside this Congress, or up to `extra` days later, and not after `today`. Some records state years like 2066. */
export function dayWithin(value: unknown, congress: number, today: string, extra = 0): string | undefined {
  const text = value instanceof Date ? value.toISOString() : String(value ?? '');
  const day = DAY.exec(text)?.[0];
  const { start, end } = congressYears(congress);
  return day && day >= start && day <= (extra ? daysAfter(end, extra) : end) && day <= today ? day : undefined;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function longDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${d}, ${y}`;
}
export function shortDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${MONTHS[m! - 1]!.slice(0, 3)} ${d}, ${y}`;
}

export type StepState = 'done' | 'waiting' | 'stopped' | 'ahead';
export interface Step { name: string; state: StepState; text: string; detail?: string; voteId?: string; }

export interface Standing {
  /** One short phrase for lists. */
  label: string;
  /** One sentence for the bill's page. */
  sentence: string;
  /** Which list filter the bill belongs to. */
  group: 'law' | 'president' | 'both' | 'one' | 'floor' | 'committee' | 'stopped';
  since: string;
  law?: string;
  steps: Step[];
}

type Find = { date: string; text: string } | undefined;

function newestFirst(actions: readonly Action[]): Action[] {
  return [...actions].sort((a, b) => b.date.localeCompare(a.date));
}

const PASSED: Record<Chamber, RegExp> = {
  House: /^passed\/agreed to in house\b|^passed house\b(?! over veto)|^agreed to in house\b|\bis considered passed house\b|^(?:on (?:passage|agreeing to the resolution)|on motion to suspend the rules and (?:pass|agree)).*\b(?:passed|agreed to)\b/i,
  Senate: /^passed\/agreed to in senate\b|^passed senate\b(?! over veto)|^agreed to in senate\b|^(?:resolution agreed to in|passed) senate\b/i,
};
const FAILED: Record<Chamber, RegExp> = {
  House: /^failed of passage\/not agreed to in house\b|^on (?:passage|motion to suspend the rules and (?:pass|agree)).*\bfailed\b/i,
  Senate: /^failed of passage\/not agreed to in senate\b/i,
};
const REPORTED = /^(?:reported\b|(?:select |special )committee on .*\. original measure reported\b|committee on .*\breported by\b|the (?:house |senate )?committee on .* reported|committee on .*\. (?:original measure )?reported\b)/i;
const ORDERED = /^(?:ordered to be reported|committee on .*\bordered to be reported)\b/i;
const CALENDAR = /\bplaced on (?:the )?(?:union|house|senate legislative) calendar(?! under read the first time)/i;
const SENT_BACK = /^(?:referred sequentially|re-?referred|recommitted)\b/i;
const VOTED_DOWN = /^motion to report measure defeated\b(?:.*?(\d+)\s*[-–]\s*(\d+))?/i;
const TABLED = /^on motion to table (?:the (?:measure|resolution) )?agreed to\b/i;
/** A House resolution set aside without a vote of its own: by the terms of another one, or because nobody objected. */
const laidAside = (bill: Bill, text: string): boolean => bill.type === 'hres' && (/^laid on the table\.?$/i.test(text)
  || (/^pursuant to|\bwithout objection\b/i.test(text) && new RegExp(`\\bH\\. ?Res\\. ?${bill.number} (?:is|be) laid on the table\\b`, 'i').test(text)));
/** How the Senate ends its work on a measure without a vote on it. */
const POSTPONED = /^indefinitely postponed by senate\b/i;
/** A chamber can undo its own passage, and sometimes passes the measure again the same day. */
const UNDONE: Record<Chamber, RegExp> = {
  House: /^vitiation of earlier proceedings\b.*\bwas passed\b/i,
  Senate: /^senate vitiated previous passage\b/i,
};
/** A committee can send a bill on while advising against it, or without advice. */
const UNBACKED = /\badverse|\bunfavorabl|\bwithout recommendation\b/i;
const CLOTURE = '(?:upon reconsideration, )?(?:(?:the )?(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) )?cloture\\b';
const INVOKED = new RegExp(`^${CLOTURE}(?!.*\\bnot invoked\\b).*\\binvoked\\b`, 'i');
const NOT_INVOKED = new RegExp(`^${CLOTURE}.*\\bnot invoked\\b`, 'i');
const HELD_AT_DESK = /^(?:held at the desk|received in the (?:house|senate))/i;
const PRESENTED = /^presented to president\b/i;
const SIGNED = /^signed by president\b/i;
const VETOED = /^(?:pocket )?vetoed by president\b/i;
const LAW = /^became (public|private) law no:?\s*([\d-]+)/i;
const CLEARED = /^cleared for white house/i;
/** Whether the second chamber passed the first one's text. A message between them says only that one of them acted. */
const UNCHANGED = /\bwithout amendment\b/i;
const CHANGED = /\bwith (?:an? )?amendments?\b|\bas amended\b/i;
const AGREED_AMENDMENT = /\b(house|senate) (?:agreed to|concurred in) (?:the )?(?:senate|house) amendments?\b|on motion (?:to|that the) (?:concur|house (?:suspend the rules and )?(?:agree|concur)).*\bagreed to\b/i;

/** A chamber's last agreement with the other one, after both had passed the bill. */
const SETTLED: Record<Chamber, RegExp> = {
  House: /^(?:resolving differences -- house actions:(?!.*\b(?:disagree|failed|instruct|close portions)\b).*\bagreed\b|conference report agreed to in house\b)/i,
  Senate: /^(?:resolving differences -- senate actions:(?!.*\b(?:disagree|failed|to the title by)\b).*\b(?:agreed|concurred)\b|conference report agreed to in senate\b)/i,
};
/** More changes, or a call for a conference, leave the other chamber something to answer. */
const WITH_CHANGES = /\bwith (?:an? |further |portions? of (?:an? )?)?amendments?\b/i;
const STILL_OPEN = new RegExp(`\\bdisagree|${WITH_CHANGES.source}|\\binsist|\\b(?:request|ask)\\w* (?:for )?a conference\\b`, 'i');
/** Holding to its own version, or asking to work one out together. */
const APART = /\bdisagree|\binsist|\b(?:request|ask)\w* (?:for )?(?:a )?conference\b/i;
const REPORT_AGREED = /^conference report agreed to in (house|senate)\b/i;
/** The agreed version was turned down, or went back to the people who wrote it. */
const REPORT_LOST = /^conference report (?:not agreed to|rejected)\b/i;
const REPORT_RETURNED = /^conference report recommitted\b|\brecommit(?:ted)? the conference report\b(?!.*\bnot agreed to\b).*\bagreed to\b/i;
/** Lines that hold "agreed" without accepting the other chamber's text. */
const NO_DEAL = /\bnot agreed\b|\brejected\b|\bfailed\b|\bmotion to (?:table|proceed)\b|\btabled\b|\brecommit|\binstruct|\bcloture\b/i;
const deals = (text: string, pattern: RegExp): boolean => pattern.test(text) && !NO_DEAL.test(text) && !APART.test(text);
/** One chamber takes the other's changes and adds its own. */
const ANSWERED = /\b(?:concur|agree)\w*\b.*\bamendments?\b.*\bwith (?:an? |further )?amendments?\b|\b(?:concur|agree)\w* with (?:an? |further )?amendments?\b/i;
/** The count in an official line, such as "by the Yeas and Nays: 219 - 210". */
const TALLY = /(?:yeas and nays|yea-nay vote|recorded vote)\b(?:[:. ]|\([^)]*\))*(\d+)\s*[-–]\s*(\d+)/i;
const counted = (line: string): string => {
  const m = TALLY.exec(line);
  return m ? `, ${m[1]} to ${m[2]}` : ' without a recorded vote';
};

/** A committee's own tally in favor, such as "by the Yeas and Nays: 31 - 18". */
export function committeeTally(actions: readonly Action[]): { yes: number; no: number; date: string } | undefined {
  const lines = newestFirst(actions);
  for (const [i, a] of lines.entries()) {
    const m = ORDERED.test(a.text) ? /yeas and nays:\s*(\d+)\s*[-–]\s*(\d+)/i.exec(a.text) : null;
    if (!m) continue;
    // Sometimes only the report that followed says that the committee advised against it.
    const report = lines.slice(0, i).findLast((line) => REPORTED.test(line.text));
    return [a, report].some((line) => line && UNBACKED.test(line.text)) ? undefined : { yes: Number(m[1]), no: Number(m[2]), date: a.date };
  }
  return undefined;
}

/**
 * The name of the text a vote was on. A chamber can put different text, and a new name, under a number that members voted on before.
 * The first chamber's name holds until the second one passes its own version, on its votes too. That version's name holds until the
 * two agree on another one: a conference report, or an answer with more changes, carries the name the bill has today.
 */
export function nameThen(bill: Pick<Bill, 'type' | 'title' | 'nameIn' | 'actions'>, on: Pick<Vote, 'date'> & Partial<Pick<Vote, 'chamber' | 'question'>>): string {
  if (!bill.nameIn) return bill.title;
  const origin = originOf(bill.type);
  const second = other(origin);
  const question = { question: on.question ?? '' };
  const passed = bill.actions.filter((a) => PASSED[second].test(a.text)).map((a) => a.date).sort()[0];
  // An answer from the other chamber on the same day came first: this chamber was voting on what it sent over.
  // Not on the day this chamber passed its own version, though. Then its passage came first, and the answer after it.
  const before = (a: Action): boolean => a.date < on.date || (a.date === on.date && (on.date !== passed || isConcurrence(question)) && on.chamber !== undefined && (/\bsenate actions\b|\bin senate\b|\bsenate (?:agreed|concurred)\b/i.test(a.text) ? 'Senate' : 'House') !== on.chamber);
  const answers = passed !== undefined && on.date >= passed && bill.actions.some((a) => a.date >= passed && before(a) && !NO_DEAL.test(a.text) && (/\bconference report\b.*\bagreed to\b/i.test(a.text) || (ANSWERED.test(a.text) && /\b(?:agreed|concurred)\b/i.test(a.text))));
  if (answers || isFinalText(question) || (!listedByFirstName(bill) && isConcurrence(question) && isCounterOffer(question))) return bill.title;
  const theirs = isConcurrence(question) || (passed !== undefined && (on.chamber === second ? on.date >= passed : on.date > passed));
  return bill.nameIn[theirs ? second : origin] ?? bill.title;
}
/** True when the list still shows the first chamber's name, and only the second one's version has another. */
export const listedByFirstName = (bill: Pick<Bill, 'type' | 'nameIn'>): boolean => Boolean(bill.nameIn && !bill.nameIn[originOf(bill.type)]);
/** The same, with today's title after it when the two differ, and the bill's number if given. */
export function nameThenAndNow(bill: Parameters<typeof nameThen>[0], on: Parameters<typeof nameThen>[1], label = ''): string {
  const name = nameThen(bill, on);
  return name === bill.title ? name : `${name} (${label ? `${label}, ` : ''}${listedByFirstName(bill) ? 'listed as' : 'now'} ${bill.title})`;
}

const originOf = (type: string): Chamber => (type.startsWith('h') ? 'House' : 'Senate');
const other = (c: Chamber): Chamber => (c === 'House' ? 'Senate' : 'House');

/** How far a bill got, read from its official actions and its recorded votes. A bill left unfinished ends with its Congress. */
export function standingOf(bill: Bill, votes: readonly Vote[] = [], ended = false): Standing {
  const actions = newestFirst(bill.actions);
  const first = (pattern: RegExp): Find => actions.find((a) => pattern.test(a.text));
  const origin = originOf(bill.type);
  const second = other(origin);
  const single = bill.type === 'hres' || bill.type === 'sres';
  const lawful = CAN_BE_LAW.has(bill.type);
  // The president has no part in changing the Constitution. Congress proposes and the states decide.
  const amends = /jres$/.test(bill.type) && [bill.title, bill.officialTitle].some((t) => t && /\bproposing (?:an? )?(?:[\w-]+ ){0,4}amendments? to the constitution\b/i.test(t));

  const passageVote = (c: Chamber): Vote | undefined => votes
    .filter((v) => v.chamber === c && isPassage(v))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number)[0];
  const passed = (c: Chamber): Find => {
    // Within a day the record is in order, so the last undoing counts and only what comes after it stands.
    const undone = actions.findIndex((a) => UNDONE[c].test(a.text));
    const action = actions.slice(0, undone < 0 ? undefined : undone).findLast((a) => PASSED[c].test(a.text));
    if (action || undone >= 0) return action;
    const vote = votes.find((v) => v.chamber === c && isPassage(v) && didPass(v));
    return vote && { date: vote.date, text: vote.question };
  };
  const failed = (c: Chamber): Find => {
    const action = first(FAILED[c]);
    if (action) return action;
    const vote = passageVote(c);
    return vote && !didPass(vote) ? { date: vote.date, text: vote.question } : undefined;
  };

  const lawAction = first(LAW);
  const lawMatch = lawAction && LAW.exec(lawAction.text);
  const law = lawMatch ? `${lawMatch[1]![0]!.toUpperCase()}${lawMatch[1]!.slice(1).toLowerCase()} Law ${lawMatch[2]}` : undefined;
  const vetoed = first(VETOED);
  const signed = first(SIGNED);
  const presented = first(PRESENTED);
  const reported = first(REPORTED);
  const onCalendar = first(CALENDAR);
  const sentBack = first(SENT_BACK);
  const calendar = onCalendar && sentBack && sentBack.date > onCalendar.date ? undefined : onCalendar;
  const ordered = first(ORDERED);
  const introduced = bill.introduced || actions.at(-1)?.date || '';
  const latest = actions[0]?.date ?? introduced;

  const [inOrigin, inSecond] = [passed(origin), passed(second)];
  const overrode = (c: Chamber): boolean => votes.some((v) => v.chamber === c && isOverride(v) && didPass(v)) || actions.some((a) => new RegExp(`^passed ${c} over veto\\b`, 'i').test(a.text));
  const steps: Step[] = [];
  // The second chamber's committee reports the bill too, after the first one has passed it.
  const before = inOrigin ? actions.filter((a) => a.date <= inOrigin.date) : actions;
  const tally = committeeTally(before);
  const sentOn = before.find((a) => REPORTED.test(a.text));
  // The committee votes when it orders the report. The report itself can follow months later.
  const committeeDone = before.find((a) => ORDERED.test(a.text)) ?? sentOn;
  const unbacked = [committeeDone, sentOn].some((a) => a && UNBACKED.test(a.text));
  const down = committeeDone ? undefined : first(VOTED_DOWN);
  const downTally = down && VOTED_DOWN.exec(down.text);
  const downText = downTally?.[1] ? `Voted down ${downTally[1]} to ${downTally[2]}` : 'Voted down';
  steps.push(
    committeeDone || inOrigin || calendar || failed(origin)
      ? {
          name: `${origin} committee`, state: 'done',
          text: unbacked ? 'Sent on without its support' : tally ? `Approved ${tally.yes} to ${tally.no}` : committeeDone ? 'Approved' : 'No committee vote on record',
          detail: tally ? longDate(tally.date) : committeeDone ? `${ORDERED.test(committeeDone.text) ? '' : 'Reported '}${longDate(committeeDone.date)}` : 'It went to the full chamber',
        }
      : down ? { name: `${origin} committee`, state: 'stopped', text: downText, detail: longDate(down.date) }
            : !actions.length ? { name: `${origin} committee`, state: 'waiting', text: 'No step on record', detail: introduced ? `Introduced ${longDate(introduced)}` : undefined }
      : { name: `${origin} committee`, state: 'waiting', text: 'In committee', detail: introduced ? `Since ${longDate(introduced)}` : undefined },
  );
  const chamberStep = (c: Chamber, got: Find, reached: boolean): Step => {
    const vote = passageVote(c);
    if (got) {
      const own = votes.filter((v) => v.chamber === c && isPassage(v) && didPass(v))
        .sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number)[0];
      const settled = actions.find((a) => deals(a.text, SETTLED[c]));
      if (settled && settled.date > (own?.date ?? got.date)) {
        return { name: c, state: 'done', text: `${/^conference/i.test(settled.text) ? 'Agreed to the final version' : `Accepted the ${other(c)}’s changes${WITH_CHANGES.test(settled.text) ? ', with more changes' : ''}`}${counted(settled.text)}`, detail: longDate(settled.date) };
      }
      return {
        name: c, state: 'done',
        text: own ? `${isOverride(own) ? `${law ? 'Overrode' : 'Voted to override'} the veto,` : isConcurrence(own) ? `Accepted the ${other(c)}’s changes,${isCounterOffer(own) ? ' with more changes,' : ''}` : isFinalText(own) ? 'Agreed to the final version,' : 'Passed'} ${own.yes} to ${own.no}` : `Passed${counted(got.text)}`.replace(',', ''),
        // Without this, the bar says that members passed whatever the bill holds today.
        detail: `${longDate(own?.date ?? got.date)}${bill.replaced && c === origin && passed(second) && !(own && (isConcurrence(own) || isFinalText(own) || isOverride(own))) ? ', on earlier text' : ''}`, voteId: own?.id,
      };
    }
    const lost = failed(c);
    if (lost) return { name: c, state: 'stopped', text: vote && !didPass(vote) ? `${vote.yes > vote.no ? 'Fell short,' : 'Failed'} ${vote.yes} to ${vote.no}` : 'Failed', detail: longDate(lost.date), voteId: vote?.id };
    return { name: c, state: reached ? 'waiting' : 'ahead', text: reached ? 'Waiting for a vote' : 'Not reached' };
  };
  // A second committee can take a bill the first one approved.
  const elsewhere = sentBack && reported && sentBack.date > reported.date;
  const onFloor = Boolean(calendar || (reported && !elsewhere));
  const originStep = chamberStep(origin, inOrigin, onFloor);
  if (originStep.state === 'waiting' && calendar) originStep.detail = `${ended ? 'Put on the calendar' : 'On the calendar since'} ${longDate(calendar.date)}`;
  // A vote to end debate that fails can be followed by one that succeeds, sometimes the same day.
  const missed = first(NOT_INVOKED);
  const through = first(INVOKED);
  const stalled = missed && through && actions.indexOf(through) < actions.indexOf(missed) ? undefined : missed;
  const fellShort = stalled && TALLY.exec(stalled.text);
  const shortOn = stalled && `${fellShort ? `${fellShort[1]} to ${fellShort[2]}` : 'Not enough votes'} on ${longDate(stalled.date)}`;
  const blocked = origin === 'Senate' && !inOrigin ? stalled : undefined;
  const tabled = inOrigin ? undefined : (single ? first(TABLED) : undefined) ?? actions.find((a) => laidAside(bill, a.text)) ?? (origin === 'Senate' ? first(POSTPONED) : undefined);
  const votedAside = tabled && TABLED.test(tabled.text);
  if (originStep.state !== 'stopped') {
    if (tabled) Object.assign(originStep, { state: 'stopped', text: votedAside ? 'Voted to set it aside' : 'Set aside', detail: longDate(tabled.date) });
    else if (blocked) Object.assign(originStep, { state: 'waiting', text: 'Held up', detail: shortOn });
  }
  if ((tabled || blocked) && steps[0]!.state === 'waiting') Object.assign(steps[0]!, { state: 'done', text: 'No committee vote on record', detail: 'It went to the full chamber' });
  steps.push(originStep);
  if (!single) {
    const next = chamberStep(second, inSecond, Boolean(inOrigin));
    const stuck = second === 'Senate' && next.state === 'waiting' ? stalled : undefined;
    steps.push(stuck ? { ...next, text: 'Held up', detail: shortOn } : next);
  }
  if (amends) steps.push({ name: 'States', state: 'ahead', text: 'Not reached' });
  else if (lawful) {
    steps.push(
      vetoed && !law && overrode('House') && overrode('Senate') ? { name: 'President', state: 'done', text: 'Vetoed it', detail: `${longDate(vetoed.date)}. Both chambers then voted to override` }
      : law && vetoed ? { name: 'President', state: 'done', text: 'Vetoed it', detail: `${longDate(vetoed.date)}. Both chambers then voted to make it law` }
      : signed ? { name: 'President', state: 'done', text: 'Signed', detail: longDate(signed.date) }
      : law ? { name: 'President', state: 'done', text: 'Became law', detail: longDate(lawAction!.date) }
      : vetoed ? { name: 'President', state: 'stopped', text: 'Vetoed it', detail: longDate(vetoed.date) }
      : presented ? { name: 'President', state: 'waiting', text: 'No signature on record', detail: `Sent ${longDate(presented.date)}` }
      : { name: 'President', state: 'ahead', text: 'Not reached' },
    );
  }

  if (ended) for (const step of steps) {
    if (step.state !== 'waiting') continue;
    if (step.text === 'In committee') Object.assign(step, { state: 'stopped', text: 'Never left committee', detail: step.detail?.replace(/^Since/, 'Introduced') });
    if (step.text === 'Held up' || step.text === 'No step on record') step.state = 'stopped';
    if (step.text === 'Waiting for a vote') Object.assign(step, { state: 'stopped', text: 'No vote on record' });
  }

  const say = (group: Standing['group'], label: string, sentence: string, since: string): Standing => ({ group, label, sentence, since, law, steps });
  if (law) return say('law', vetoed ? 'Law, over a veto' : 'Law', `It became ${law} on ${longDate(lawAction!.date)}${vetoed ? ', after both chambers overrode a veto' : ''}.`, lawAction!.date);
  if (signed) return say('law', 'Signed', `The president signed it on ${longDate(signed.date)}. No law number is on record yet.`, signed.date);
  if (vetoed && /^pocket/i.test(vetoed.text)) return say('stopped', 'Vetoed', `The president pocket vetoed it on ${longDate(vetoed.date)}, leaving it unsigned while Congress was away.`, vetoed.date);
  if (vetoed) {
    const tried = votes.filter(isOverride).sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);
    const kept = tried.find((v) => !didPass(v));
    const won = tried.find(didPass);
    const stepsSay = (c: Chamber): boolean => actions.some((a) => new RegExp(`\\b${c}\\b.*\\bover veto\\b`, 'i').test(a.text));
    if (overrode('House') && overrode('Senate')) return say('president', 'Veto overridden', `The president vetoed it on ${longDate(vetoed.date)}. Both chambers then voted to override. No law number is on record yet.`, vetoed.date);
    const half = won && !tried.some((v) => v.chamber !== won.chamber) && !stepsSay(other(won.chamber)) ? ` The ${won.chamber} then voted ${won.yes} to ${won.no} to override. No ${other(won.chamber)} vote to override is on record.` : '';
    // The bill's own steps can hold an override vote that isn't among the recorded ones.
    const untried = !tried.length && !actions.some((a) => /\bover veto\b|\boverrid|objections of the president/i.test(a.text));
    return say('stopped', 'Vetoed', `The president vetoed it on ${longDate(vetoed.date)}.${kept ? ` The ${kept.chamber} then voted ${kept.yes} to ${kept.no} to override, short of two-thirds.` : half || (untried ? ' No vote to override it is on record.' : '')}`, vetoed.date);
  }
  if (presented) return say('president', 'Sent to the president', `It went to the president on ${longDate(presented.date)}. No signature or veto is on record.`, presented.date);
  if (inOrigin && inSecond) {
    const when = inOrigin.date > inSecond.date ? inOrigin.date : inSecond.date;
    // Passing twice is not the same as agreeing: the second chamber may have changed the text.
    const later = inOrigin.date > inSecond.date ? inOrigin : inSecond;
    const changer = later === inSecond ? second : origin;
    type Answer = { date: string; by: Chamber; kind: 'agreed' | 'countered' | 'apart' | 'final' | 'lost' | 'returned'; vote?: Vote };
    const chamberOf = (text: string): Chamber => (/\bthe house (?:agreed|concurred|receded)\b/i.test(text) ? 'House' : /\bthe senate (?:agreed|concurred|receded)\b/i.test(text) ? 'Senate' : /\bin house\b|house actions|that the house|^on motion/i.test(text) ? 'House' : /\bin senate\b|senate actions/i.test(text) ? 'Senate' : /^(?:the )?house\b/i.test(text) ? 'House' : 'Senate');
    const answers: Answer[] = [
      ...votes.filter((v) => v.date >= when && (isConcurrence(v) || isFinalText(v))).sort((a, b) => a.number - b.number)
        .map((v): Answer => ({ date: v.date, by: v.chamber, vote: v, kind: !didPass(v) ? 'lost' : isFinalText(v) ? 'final' : isCounterOffer(v) ? 'countered' : 'agreed' })),
      // Within a day the steps are in order and say what the votes led to, so they follow the votes.
      ...actions.filter((a) => a.date >= when).reverse().flatMap((a): Answer[] => {
        const by = chamberOf(a.text);
        if (REPORT_LOST.test(a.text)) return [{ date: a.date, by, kind: 'lost' }];
        if (REPORT_AGREED.test(a.text)) return [{ date: a.date, by, kind: 'final' }];
        if (REPORT_RETURNED.test(a.text)) return [{ date: a.date, by, kind: 'returned' }];
        if (/^resolving differences\b/i.test(a.text) && APART.test(a.text) && !NO_DEAL.test(a.text)) return [{ date: a.date, by, kind: 'apart' }];
        if (![SETTLED.House, SETTLED.Senate, AGREED_AMENDMENT].some((pattern) => deals(a.text, pattern))) return [];
        return [{ date: a.date, by, kind: STILL_OPEN.test(a.text) ? 'countered' : 'agreed' }];
      }),
    ].sort((a, b) => a.date.localeCompare(b.date));
    // Accepting the other chamber's changes settles it at once. A version written together needs both to say yes.
    const finals = new Set<Chamber>();
    let last: Answer | undefined;
    let settled: string | undefined;
    for (const answer of answers) {
      if (answer.kind === 'lost' || answer.kind === 'returned') {
        // One chamber's no takes back only its own yes. Sending the version back undoes both.
        if (settled) continue;
        if (answer.kind === 'lost') finals.delete(answer.by); else finals.clear();
        last = answer;
        continue;
      }
      if (answer.kind === 'final') finals.add(answer.by); else finals.clear();
      settled = answer.kind === 'agreed' || finals.size === 2 ? answer.date : undefined;
      last = answer;
    }
    const agreed = settled !== undefined || first(CLEARED) !== undefined || (!last && UNCHANGED.test(later.text));
    const reached = settled ?? when;
    const goes = amends ? 'the states' : lawful ? 'the president' : '';
    const backTo = (c: Chamber): string => (ended ? 'Passed both chambers' : `Back to the ${c}`);
    const mustAnswer = (c: Chamber): string => ended ? `This Congress ended before the ${c} agreed to ${last ? 'them' : 'the changes'}.` : `The ${c} must agree${goes && ` before it goes to ${goes}`}.`;
    if (!agreed && last?.kind === 'lost') {
      const v = last.vote ?? answers.findLast((a) => a.kind === 'lost' && a.vote && a.date === last!.date)?.vote;
      const what = v && isFinalText(v) ? 'the final version' : `the ${other(last.by)}’s changes`;
      return say('both', 'The chambers disagree', `Both chambers passed it, in different versions. ${!v ? 'They haven’t agreed on a final one.' : v.yes > v.no
        ? `A ${v.chamber} vote to accept ${what} fell short, ${v.yes} to ${v.no}, on ${longDate(v.date)}. ${neededText(v)}`
        : `The ${v.chamber} voted down ${what}, ${v.yes} to ${v.no}, on ${longDate(v.date)}.`}`, last.date);
    }
    if (!agreed && last?.kind === 'final') return say('both', 'Passed both chambers', `Both chambers passed it, in different versions. ${ended ? `Only the ${last.by} agreed to the final one before this Congress ended.` : `The ${last.by} has agreed to a final one, and the ${other(last.by)} must too.`}`, last.date);
    if (!agreed && last?.kind === 'countered') return say('both', backTo(other(last.by)), `Both chambers passed it, but the ${last.by} then made more changes. ${mustAnswer(other(last.by))}`, last.date);
    if (!agreed && (last?.kind === 'apart' || last?.kind === 'returned')) return say('both', 'Passed both chambers', `Both chambers passed it, in different versions. ${ended ? 'This Congress ended before they agreed on one.' : 'They haven’t agreed on one yet.'}`, last.date);
    // The House's line can say only that the bill passed. The message that follows, or a note on where to read the new text, says that it changed.
    const changed = CHANGED.test(later.text) || actions.some((a) => a.date >= later.date && (new RegExp(`^message on ${changer} action\\b.*\\b${changer} amendments? to\\b`, 'i').test(a.text) || (PASSED[changer].test(a.text) && /\(text of (?:the )?amendment/i.test(a.text))));
    // "Changed the text" sounds like edits, so a different bill under the same number gets plainer words.
    const swapped = !bill.replaced ? 'changed the text' : `put in different text${changer === second && listedByFirstName(bill) ? `, the “${bill.nameIn![second]}”` : ''}`;
    const open = changed ? `Both chambers passed it, but the ${changer} ${swapped}. ${mustAnswer(other(changer))}` : undefined;
    if (amends && agreed) Object.assign(steps.at(-1)!, { state: 'waiting', text: 'Sent to the states', detail: longDate(reached) });
    const label = agreed ? 'Agreed to by both chambers' : open ? backTo(other(changer)) : 'Passed both chambers';
    if (!lawful) return say('both', !agreed && open ? label : 'Agreed to by both chambers', !agreed && open ? open : 'Both chambers agreed to it.', reached);
    return say('both', label, agreed
      ? amends ? 'Both chambers agreed to propose it. It takes effect only if three-fourths of the states approve it.'
        : `Both chambers agreed on the text. It isn’t on record as sent to the president ${ended ? 'before this Congress ended' : 'yet'}.`
      : open ?? (ended ? `Both chambers passed it. It isn’t on record as sent to ${goes} before this Congress ended.` : `Both chambers passed it. If the second one changed the text, the first must agree before it goes to ${goes}.`), reached);
  }
  /**
   * With the count, and why more yes than no wasn't enough. The House often tries a bill first under a rule that needs two-thirds.
   * Losing there leaves the bill alive, so the page says that it can come back.
   */
  const lostBy = (c: Chamber, { date }: NonNullable<Find>): { label: string; how: string } => {
    const known = passageVote(c);
    const vote = known && !didPass(known) && known.date === date ? known : undefined;
    const short = Boolean(vote && vote.yes > vote.no);
    const fast = c === 'House' && (vote ? /suspend the rules/i.test(vote.question) : actions.some((a) => a.date === date && FAILED[c].test(a.text) && /suspend the rules/i.test(a.text)));
    const need = vote && votesNeeded(vote);
    const why = fast ? ` That vote was under a faster rule that needs two-thirds${short && need ? `, which was ${need} votes` : ''}.${ended ? '' : ` The House can vote on it again, but it expires when this Congress ends on ${longDate(congressYears(bill.congress).end)}.`}`
      : short ? ` ${neededText(vote!)}` : '';
    return { label: `${short ? 'Fell short' : 'Failed'} in the ${c}`, how: `${short ? 'fell short' : 'failed'} in the ${c}${vote ? `, ${vote.yes} to ${vote.no},` : ''} on ${longDate(date)}.${why}` };
  };
  /** Only when the vote itself is on record, because its rule isn't in the bill's steps. */
  const neededThen = (step: NonNullable<Find>): string => {
    const vote = votes.find((v) => v.chamber === 'Senate' && /cloture/i.test(v.question) && v.date === step.date && !didPass(v) && (!fellShort || v.yes === Number(fellShort[1])));
    const need = vote && votesNeeded(vote);
    return need && need > vote.yes ? ` It needed ${need}.` : '';
  };
  const heldUp = (step: NonNullable<Find>): string => `A Senate vote to move ahead fell short${fellShort ? `, ${fellShort[1]} to ${fellShort[2]},` : ''} on ${longDate(step.date)}.${neededThen(step)}`;
  if (inOrigin) {
    if (single) return say('one', `Agreed to in the ${origin}`, `The ${origin} agreed to it on ${longDate(inOrigin.date)}. ${/^impeaching\b/i.test(bill.title) ? 'An impeachment then goes to the Senate.' : `It needed only the ${origin}, so that was its last step.`}`, inOrigin.date);
    const lost = failed(second);
    const back = actions.find((a) => CALENDAR.test(a.text) && /\bsenate legislative\b/i.test(a.text) === (second === 'Senate'));
    if (lost && back && back.date > lost.date && !ended) return say('one', `Waiting for a ${second} vote`, `It passed the ${origin}, then ${lostBy(second, lost).how.replace(/\. .*$/, '.')} It has been back on the ${second}’s calendar since ${longDate(back.date)}.`, back.date);
    if (lost) return say('stopped', lostBy(second, lost).label, `It passed the ${origin}, then ${lostBy(second, lost).how}`, lost.date);
    if (second === 'Senate' && stalled && stalled.date >= inOrigin.date) return say('one', 'Held up in the Senate', `It passed the House on ${longDate(inOrigin.date)}. ${heldUp(stalled)}`, stalled.date);
    return say('one', `Passed the ${origin}`, `It passed the ${origin} on ${longDate(inOrigin.date)}. ${ended ? `This Congress ended before the ${second} passed it.` : `It still needs the ${second}.`}`, inOrigin.date);
  }
  const lost = failed(origin);
  if (lost && calendar && calendar.date > lost.date && !ended) return say('floor', `Waiting for a ${origin} vote`, `${`It ${lostBy(origin, lost).how}`.replace(/\. .*$/, '.')} It has been back on the ${origin}’s calendar since ${longDate(calendar.date)}.`, calendar.date);
  if (lost) return say('stopped', lostBy(origin, lost).label, `It ${lostBy(origin, lost).how}`, lost.date);
  if (tabled) return say('stopped', `Set aside in the ${origin}`, votedAside ? `The ${origin} voted to set it aside on ${longDate(tabled.date)}.` : `The ${origin} set it aside on ${longDate(tabled.date)} without voting on it.`, tabled.date);
  if (blocked) return say('floor', 'Held up in the Senate', heldUp(blocked), blocked.date);
  if (calendar && ended) return say('floor', `Never got a ${origin} vote`, `It went on the full ${origin}’s calendar on ${longDate(calendar.date)}. No vote on it is on record before this Congress ended.`, calendar.date);
  if (calendar) return say('floor', `Waiting for a ${origin} vote`, `It is waiting for a vote in the full ${origin}, on the calendar since ${longDate(calendar.date)}.`, calendar.date);
  if (committeeDone) return say('floor', unbacked ? 'Out of committee' : 'Approved in committee', `A ${origin} committee ${unbacked ? 'sent it on without its support' : ORDERED.test(committeeDone.text) ? 'approved it' : 'reported it to the full chamber'} on ${longDate(committeeDone.date)}.${ended ? ' It went no further before this Congress ended.' : ''}`, committeeDone.date);
  if (down) return say('stopped', 'Voted down in committee', `A ${origin} committee voted not to send it to the full ${origin} on ${longDate(down.date)}${downTally?.[1] ? `, ${downTally[1]} to ${downTally[2]}` : ''}.`, down.date);
  if (first(HELD_AT_DESK) && !bill.introduced) return say('one', 'Received', 'It was received by the other chamber.', latest);
  if (!actions.length && introduced) return say('committee', 'No later step on record', `It was introduced on ${longDate(introduced)}. No later step is on record.`, introduced);
  if (ended) return say('committee', 'Never left committee', introduced ? `It was introduced on ${longDate(introduced)} and was still in committee when this Congress ended.` : 'It was still in committee when this Congress ended.', introduced || latest);
  return say('committee', 'In committee', introduced ? `It was introduced on ${longDate(introduced)} and is still in committee.` : 'It is in committee.', introduced || latest);
}

/** A vote on the bill itself, not on debate rules, amendments or sending it back. */
export function isPassage(v: Pick<Vote, 'question'>): boolean {
  const q = v.question;
  if (/\bcloture\b|\bmotion to (?:table|proceed|recommit)\b/i.test(q)) return false;
  if (/recommit|amendment(?!s? to the constitution)|previous question|table|cloture|proceed|rule\b/i.test(q) && !/concur|agree to (?:the )?(?:house|senate) amendment/i.test(q)) return false;
  return /\bpassage\b|suspend the rules and (?:pass|agree)|on the (?:joint |concurrent )?resolution|agreeing to the (?:joint |concurrent )?resolution|agreeing to article [ivx]+ of the resolution|on (?:agreeing to )?the conference report|concur|objections of the president|veto/i.test(q);
}
export const isOverride = (v: Pick<Vote, 'question'>): boolean => /veto|objections of the president/i.test(v.question);
/** Agreeing to the other chamber’s changes. */
export const isConcurrence = (v: Pick<Vote, 'question'>): boolean => /\bconcur\b/i.test(v.question) && !/\bcloture\b|\btable\b|\bproceed\b/i.test(v.question);
/** Agreeing to them with changes of its own, which the other chamber must answer. */
export const isCounterOffer = (v: Pick<Vote, 'question'>): boolean => /with more changes$/.test(voteQuestion(v)) || /\bconcur\b.*\bwith\b.*\bamendment/i.test(v.question);
/** Agreeing to the one text both chambers worked out. */
export const isFinalText = (v: Pick<Vote, 'question'>): boolean => /conference report/i.test(v.question) && !/\bcloture\b|\btable\b|\bproceed\b|\brecommit\b|\binstruct\b/i.test(v.question);
export const didPass = (v: Pick<Vote, 'result'>): boolean =>
  !/\b(?:failed|rejected|not agreed|not sustained|veto sustained|defeated)\b/i.test(v.result) && /\b(?:passed|agreed|confirmed|adopted|sustained|overridden|well taken)\b/i.test(v.result);

/** The Senate passes nothing on a level vote unless the vice president votes yes. */
export const tieBroken = (v: Pick<Vote, 'chamber' | 'result' | 'yes' | 'no'>): boolean => v.chamber === 'Senate' && v.yes > 0 && v.yes === v.no && didPass(v);

/** Yes votes needed among those cast, or nothing when the record does not state the rule. */
export function votesNeeded(v: Pick<Vote, 'chamber' | 'required' | 'yes' | 'no'>): number | undefined {
  const cast = v.yes + v.no;
  if (!cast) return undefined;
  if (/2\s*\/\s*3|two.?thirds/i.test(v.required)) return Math.ceil((cast * 2) / 3);
  // Three-fifths in the Senate counts all 100 seats, not only those voting.
  if (/3\s*\/\s*5|three.?fifths/i.test(v.required)) return v.chamber === 'Senate' ? 60 : Math.ceil((cast * 3) / 5);
  if (/1\s*\/\s*2|majority|recorded vote|yea.?and.?nay/i.test(v.required)) return Math.floor(cast / 2) + 1;
  return undefined;
}

/** Why more yes than no was not enough, in words. */
export function neededText(v: Pick<Vote, 'chamber' | 'required' | 'yes' | 'no'>): string {
  const need = votesNeeded(v);
  // A recorded rule the vote met can't be the reason it failed.
  if (!need || need <= v.yes) return 'The record doesn’t show why that wasn’t enough.';
  const share = /2\s*\/\s*3|two.?thirds/i.test(v.required) ? 'two-thirds' : /3\s*\/\s*5|three.?fifths/i.test(v.required) ? 'three-fifths' : undefined;
  return `It needed ${share ? `${share}, which was ` : ''}${need} votes.`;
}

/** Meetings that took place or are on record, without those called off. */
export const wasHeld = (h: Pick<Hearing, 'status'>): boolean => !/cancel|postpone|not held/i.test(h.status);

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Some records were escaped twice, so "&amp;#039;" must become an apostrophe. */
export function decode(text: string): string {
  const once = (t: string): string => t.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (whole, dec, hex, name) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : NAMED[name.toLowerCase()] ?? whole);
  return text.includes('&') ? once(once(text)) : text;
}

// Abbreviations that can legitimately end a sentence when followed by a sentence starter.
const TERMINAL_ABBREV = /(?:^|[\s("“‘'\[\-/–—])(?:U\.S\.C|U\.S|D\.C|Inc|Ltd|Corp|Jr|Sr|et al)\.$/i;
const CASE_TERMINAL = /(?:^|[\s("“‘'\[\-/–—])(?:[A-Z]|no)\.$/;
// Abbreviations that continue into the next word or number.
const NON_TERMINAL_ABBREV = /(?:^|[\s("“‘'\[\-/–—])(?:Secs?|Dr|Mr|Mrs|Ms|Rep|Sen|St|v|e\.g|i\.e|H\.R|P\.L|(?:[HS]\.(?:J\.|Con\.)?)?Res|Con|Pub|Jan|Feb|Aug|Sept?|Oct|Nov|Dec)\.$/i;
// Case-sensitive continuations so lowercase "no." can still end a sentence.
const CASE_NON_TERMINAL = /(?:^|[\s("“‘'\[\-/–—])(?:No|[a-z])\.$/;
const SENTENCE_START = /^(?:The|This|It|These|Those|Additionally|Specifically|Furthermore|However|Moreover|Also|Finally|Similarly|Otherwise|Instead|Generally|Notably|Consequently|Accordingly|Therefore|Meanwhile)(?=[\s,])/;

function isSentenceEnd(text: string, dot: number): boolean {
  const after = text.slice(dot + 2, dot + 24);
  if (/^[a-z]/.test(after)) return false;
  const before = text.slice(Math.max(0, dot - 16), dot + 1);
  if (before.endsWith('..') || NON_TERMINAL_ABBREV.test(before) || CASE_NON_TERMINAL.test(before)) return false;
  if (TERMINAL_ABBREV.test(before) || CASE_TERMINAL.test(before)) return SENTENCE_START.test(after);
  return true;
}
function lastSentenceEnd(text: string, limit: number): number {
  for (let at = text.lastIndexOf('. ', limit - 1); at >= 0; at = at >= 1 ? text.lastIndexOf('. ', at - 1) : -1) {
    if (isSentenceEnd(text, at)) return at;
  }
  return -1;
}
function firstSentenceEnd(text: string, from: number, to: number): number {
  for (let at = text.indexOf('. ', from); at >= 0 && at < to; at = text.indexOf('. ', at + 2)) {
    if (isSentenceEnd(text, at)) return at;
  }
  return -1;
}

/** The start of a longer text, cut at the end of a sentence. */
export function opening(text: string, limit = 320): string {
  const clean = decode(text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([.,;:)])/g, '$1').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const end = Math.max(lastSentenceEnd(clean, limit), cut.lastIndexOf('; '));
  const later = firstSentenceEnd(clean, limit, Math.floor(limit * 1.6));
  if (end <= limit * 0.4 && later > 0) return clean.slice(0, later + 1);
  return end > limit * 0.4 ? cut.slice(0, end + 1).replace(/;$/, '.') : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** A vote's question in plain words. Anything not listed keeps the chamber's own wording. */
const PLAIN: [RegExp, string][] = [
  [/objections of the president|overriding the veto|veto/i, 'Override the veto'],
  [/^on (?:agreeing to )?the conference report|agree to the conference report/i, 'Agree to the final version'],
  [/suspend the rules and concur/i, 'Accept the Senate’s changes, under a faster rule that needs two-thirds'],
  [/concur in the house\b.*\bwith\b/i, 'Accept the House’s changes, with more changes'],
  [/concur in the senate\b.*\bwith\b/i, 'Accept the Senate’s changes, with more changes'],
  [/concur in the house\b/i, 'Accept the House’s changes'],
  [/concur in the senate\b/i, 'Accept the Senate’s changes'],
  [/suspend the rules and (?:pass|agree)/i, 'Pass it under a faster rule that needs two-thirds'],
  [/recommit/i, 'Send it back to committee'],
  [/previous question/i, 'End debate on the rules for a bill'],
  [/cloture on the motion to proceed/i, 'End debate on starting the bill'],
  [/cloture/i, 'End debate'],
  [/motion to proceed/i, 'Start debate'],
  [/motion to (?:lay on the )?table/i, 'Set it aside'],
  [/^on (?:agreeing to )?the amendment/i, 'Change the bill'],
  [/^on agreeing to the (?:joint |concurrent )?resolution|^on the (?:joint |concurrent )?resolution/i, 'Agree to it'],
  [/^(?:on )?(?:the )?nomination/i, 'Confirm a nominee'],
  [/^(?:on )?(?:the )?passage(?: of the (?:bill|joint resolution))?(?:,? as amended)?$/i, 'Pass it'],
];
/** How a vote ended, in one word that fits what was asked. */
export const outcome = (v: Pick<Vote, 'question' | 'result'>): string =>
  /nomination/i.test(v.question) && !/cloture/i.test(v.question) ? (didPass(v) ? 'Confirmed' : 'Rejected') : didPass(v) ? 'Passed' : 'Failed';
export const voteQuestion = (v: Pick<Vote, 'question'>): string => PLAIN.find(([pattern]) => pattern.test(v.question))?.[1] ?? v.question;

const normVoteText = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Distinguishing subject/amendment detail for a vote when it adds more than the bill title or bare question. */
export function voteContext(
  v: Pick<Vote, 'question' | 'subject'>,
  bill?: Pick<Bill, 'title' | 'officialTitle' | 'otherTitles'>,
): string | undefined {
  const subject = v.subject.trim();
  if (!subject) return undefined;
  const ns = normVoteText(subject);
  if (!ns || ns === normVoteText(v.question) || ns === normVoteText(voteQuestion(v))) return undefined;
  if (bill) {
    const billTitles = [bill.title, bill.officialTitle, ...bill.otherTitles].filter((t): t is string => Boolean(t));
    if (billTitles.some((t) => normVoteText(t) === ns)) return undefined;
  }
  return subject;
}

/** Plain-English vote question enriched with amendment or motion detail so procedural rows stay distinct. */
export function voteActionLabel(
  v: Pick<Vote, 'question' | 'subject'>,
  bill?: Pick<Bill, 'title' | 'officialTitle' | 'otherTitles'>,
): string {
  const asked = voteQuestion(v);
  const detail = voteContext(v, bill);
  if (!detail || isPassage(v)) return asked;
  if (/^on the motion$/i.test(asked) && /^motion\b/i.test(detail)) return detail;
  if (normVoteText(detail).startsWith(normVoteText(asked))) return detail;
  return `${asked}: ${detail}`;
}
