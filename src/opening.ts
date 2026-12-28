/** Whether a Congress has enough on record to publish. */
import { congressYears } from './facts.ts';
import { seatIn } from './lawmakers.ts';
import type { Records } from './model.ts';

/** How long the site may stay on the last Congress while the new one's records arrive. After that, something is broken. */
const WAIT_DAYS = 60;
/** Committees start late: the first meeting on record was on January 24 in 2023, and on January 14 in 2025. */
const QUIET_DAYS = 45;
/** Quarterly lobbying reports (LD-2) are due April 20 for Q1 (~day 107); leave a posting buffer before enforcing floors. */
const LOBBYING_QUIET_DAYS = 120;
/** The House has 435 members and 6 who can't vote on passing bills. A few seats are always empty. */
const HOUSE_MEMBERS = 400;

/*
 * Full-Congress floors calibrated at ~55-65% of the minimum observed across Congresses 116-119
 * (from the 2026-12-25 cached DDK parquet releases: SpicyGov + Congressional Tech):
 * - bills:             16,601 (116) .. 21,035 (119) -> floor 12,000
 * - votes:              1,670 (116) ..  1,944 (117) -> floor    900
 * - meetings:           2,909 (119) ..  3,585 (117) -> floor  1,500
 * - lobbying groups:   67,021 (119) .. 82,598 (116) -> floor 40,000 (rules v7; v13 trims ~650 false matches)
 * - witnesses:          7,701 (119) .. 10,813 (117) -> floor  4,500
 * - meeting documents: 33,811 (119) .. 37,748 (117) -> floor 20,000
 * - recordings:         1,441 (117) ..  3,060 (119) -> floor    900 (117 lacks Senate video URLs in meetings.videos)
 * - bill summaries:     6,707 (119) .. 17,809 (117) -> floor  4,000 (119 CRS summaries lag by update_date: 1 at d9, 270 at d45)
 */

const daysIn = (congress: number, today: string): number => (Date.parse(today) - Date.parse(congressYears(congress).start)) / 86_400_000;
export const isNew = (congress: number, today: string): boolean => daysIn(congress, today) <= WAIT_DAYS;

/** What is missing, or nothing. A half-empty release must never replace a good site. What to expect grows through the two years. */
export function shortfall({ congress, bills, votes, hearings, lawmakers }: Pick<Records, 'congress' | 'bills' | 'votes' | 'hearings' | 'lawmakers'>, today: string): string | undefined {
  const days = daysIn(congress, today);
  const share = Math.max(0, Math.min(1, days / 730)) ** 2;
  // Someone known only from the votes may have no district, so a ZIP code could not find them.
  const listed = lawmakers.filter((m) => {
    const seat = seatIn(m, congress);
    return seat?.chamber === 'House' && seat.fromVotes !== 'start';
  }).length;
  const lobbyingGroups = bills.reduce((sum, b) => sum + b.lobbying.groups, 0);
  const summaries = bills.filter((b) => b.summary).length;
  const witnesses = hearings.reduce((sum, h) => sum + h.witnesses.length, 0);
  const documents = hearings.reduce((sum, h) => sum + h.documents.length, 0);
  const recordings = hearings.reduce((sum, h) => sum + h.recordings.length, 0);
  const least: [string, number, number][] = [
    ['bills', bills.length, 12_000 * share],
    ['votes', votes.length, 900 * share],
    ['meetings', hearings.length, days < QUIET_DAYS ? 0 : 1_500 * share],
    ['House members', listed, HOUSE_MEMBERS],
    ['lobbying groups', lobbyingGroups, days < LOBBYING_QUIET_DAYS ? 0 : 40_000 * share],
    ['witnesses', witnesses, days < QUIET_DAYS ? 0 : 4_500 * share],
    ['meeting documents', documents, days < QUIET_DAYS ? 0 : 20_000 * share],
    // Congress 117 lacks Senate video URLs in meetings.videos (1,441 recordings vs 2,762–3,060 in 116/118/119).
    ['recordings', recordings, days < QUIET_DAYS ? 0 : (congress === 117 ? 900 : 1_600) * share],
    ['bill summaries', summaries, days < QUIET_DAYS ? 0 : 4_000 * share],
  ];
  const short = least.find(([, found, needed]) => found < needed);
  return short && `Only ${short[1]} ${short[0]} for Congress ${congress}. Expected at least ${Math.ceil(short[2])}.`;
}
