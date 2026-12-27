/** Whether a Congress has enough on record to publish. */
import { congressYears } from './facts.ts';
import { seatIn } from './lawmakers.ts';
import type { Records } from './model.ts';

/** How long the site may stay on the last Congress while the new one's records arrive. After that, something is broken. */
const WAIT_DAYS = 60;
/** Committees start late: the first meeting on record was on January 24 in 2023, and on January 14 in 2025. */
const QUIET_DAYS = 45;
/** The House has 435 members and 6 who can't vote on passing bills. A few seats are always empty. */
const HOUSE_MEMBERS = 400;

const daysIn = (congress: number, today: string): number => (Date.parse(today) - Date.parse(congressYears(congress).start)) / 86_400_000;
export const isNew = (congress: number, today: string): boolean => daysIn(congress, today) <= WAIT_DAYS;

/** What is missing, or nothing. A half-empty release must never replace a good site. What to expect grows through the two years. */
export function shortfall({ congress, bills, votes, hearings, lawmakers }: Pick<Records, 'congress' | 'bills' | 'votes' | 'hearings' | 'lawmakers'>, today: string): string | undefined {
  const days = daysIn(congress, today);
  const share = Math.min(1, days / 730) ** 2;
  // Someone known only from the votes may have no district, so a ZIP code could not find them.
  const listed = lawmakers.filter((m) => {
    const seat = seatIn(m, congress);
    return seat?.chamber === 'House' && seat.fromVotes !== 'start';
  }).length;
  const least: [string, number, number][] = [
    ['bills', bills.length, 12_000 * share], ['votes', votes.length, 900 * share],
    ['meetings', hearings.length, days < QUIET_DAYS ? 0 : 1_500 * share], ['House members', listed, HOUSE_MEMBERS],
  ];
  const short = least.find(([, found, needed]) => found < needed);
  return short && `Only ${short[1]} ${short[0]} for Congress ${congress}. Expected at least ${Math.ceil(short[2])}.`;
}
