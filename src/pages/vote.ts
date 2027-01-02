/** Static roll-call vote detail page: party breakdown, defectors, and full member roll call. */
import {
  billLabel, billPath, didPass, longDate, nameThen, neededText, ordinal, outcome,
  tieBroken, voteActionLabel, voteContext, votePath, voteQuestion, votesNeeded, yearsOf,
} from '../facts.ts';
import { brokeAway } from '../findings.ts';
import { html, type Html } from '../html.ts';
import { BALLOT, isSplit, seatIn } from '../lawmakers.ts';
import type { Ballot, Chamber, Member, Vote } from '../model.ts';
import { findingOf, nameOf, type View } from '../view.ts';
import { memberText, PARTY_PLURAL } from './bill.ts';
import { BAR_KEY, bar, crumb, folded, listPath, nowrapBills, out, page, plural, rows, type Site } from './layout.ts';

export interface DetailedBallot {
  member: Member;
  cast: 'yes' | 'no' | 'present' | 'missed' | 'other';
  label: string;
  split: boolean;
}

export interface PartySummary {
  party: string;
  label: string;
  yes: number;
  no: number;
  absent: number;
}

const SHORT_PARTY: Record<string, string> = {
  Republican: 'R', R: 'R',
  Democrat: 'D', D: 'D',
  Independent: 'I', I: 'I', ID: 'I',
  Libertarian: 'L', L: 'L',
};

const shortParty = (raw: string): string => SHORT_PARTY[raw] ?? raw;
const partyPlural = (code: string): string => PARTY_PLURAL[code] ?? (code ? `${code}s` : 'Party not on record');

export type RollRow = [id: string, name: string, party: string, state: string, ballots: string];

/** Compact per-chamber roll-call table written once per Congress (`data/<congress>/<chamber>-roll.json`). */
export function rollCallIndex(view: View, chamber: Chamber): RollRow[] {
  const rows: RollRow[] = [];
  for (const lm of view.records.lawmakers) {
    const rec = view.records.voting.get(lm.id);
    const letters = rec?.ballots[chamber]?.trimEnd();
    if (!letters) continue;
    const term = seatIn(lm, view.records.congress) ?? lm.terms[0];
    const partyRaw = term?.party || rec?.parties.at(-1) || '';
    rows.push([lm.id, lm.name, shortParty(partyRaw), term?.state ?? '', letters]);
  }
  return rows.sort((a, b) => a[1].localeCompare(b[1]) || a[3].localeCompare(b[3]));
}

function voteBallotsDetailed(view: View, vote: Vote): { ballots: DetailedBallot[]; fromVoting: number } {
  const result: DetailedBallot[] = [];
  const seen = new Set<string>();
  const idx = view.voteIndexById.get(vote.id);
  let fromVoting = 0;

  if (idx !== undefined) {
    for (const lm of view.records.lawmakers) {
      const rec = view.records.voting.get(lm.id);
      const letter = rec?.ballots[vote.chamber]?.[idx];
      if (!letter || letter === ' ') continue;
      const upper = letter.toUpperCase();
      const term = seatIn(lm, view.records.congress) ?? lm.terms[0];
      const partyRaw = term?.party || rec?.parties.at(-1) || '';
      const cast: DetailedBallot['cast'] = 'YG'.includes(upper)
        ? 'yes'
        : 'NQ'.includes(upper)
          ? 'no'
          : upper === 'P'
            ? 'present'
            : upper === 'M'
              ? 'missed'
              : 'other';
      seen.add(lm.id);
      fromVoting += 1;
      result.push({
        member: { id: lm.id, name: lm.name, party: shortParty(partyRaw), state: term?.state ?? '' },
        cast,
        label: BALLOT[upper] ?? 'Other',
        split: isSplit(letter),
      });
    }
  }

  const raw = view.records.ballots.get(vote.id);
  if (raw?.length) {
    const defectors = new Set(brokeAway(raw).map((b: Ballot) => `${b.member.id}|${b.member.name}`));
    for (const b of raw) {
      if (b.member.id && seen.has(b.member.id)) continue;
      if (b.member.id) seen.add(b.member.id);
      const cast: DetailedBallot['cast'] = b.cast === 'yes' ? 'yes' : b.cast === 'no' ? 'no' : 'missed';
      result.push({
        member: { ...b.member, party: shortParty(b.member.party) },
        cast,
        label: b.cast === 'yes' ? 'Yes' : b.cast === 'no' ? 'No' : 'Did not vote',
        split: defectors.has(`${b.member.id}|${b.member.name}`),
      });
    }
  }

  result.sort((a, b) => a.member.name.localeCompare(b.member.name) || a.member.state.localeCompare(b.member.state));
  return { ballots: result, fromVoting };
}

/** Reconstructs every member's individual vote for a roll call from `records.voting` and `records.ballots`. */
export function voteBallots(view: View, vote: Vote): DetailedBallot[] {
  return voteBallotsDetailed(view, vote).ballots;
}

/** Summarizes Yes / No / Absent counts by party, largest caucus first. */
export function partyBreakdown(ballots: readonly DetailedBallot[], fallback?: { party: string; yes: number; no: number }[]): PartySummary[] {
  if (ballots.length) {
    const map = new Map<string, PartySummary>();
    for (const b of ballots) {
      const code = shortParty(b.member.party);
      const entry = map.get(code) ?? { party: code, label: partyPlural(code), yes: 0, no: 0, absent: 0 };
      if (b.cast === 'yes') entry.yes += 1;
      else if (b.cast === 'no') entry.no += 1;
      else entry.absent += 1;
      map.set(code, entry);
    }
    return [...map.values()].sort((a, b) => (b.yes + b.no + b.absent) - (a.yes + a.no + a.absent) || a.label.localeCompare(b.label));
  }
  if (fallback?.length) {
    return fallback.map((p) => {
      const code = shortParty(p.party);
      return { party: code, label: p.party === 'Not on record' ? 'Party not on record' : partyPlural(code), yes: p.yes, no: p.no, absent: 0 };
    });
  }
  return [];
}

function partySummaryLine(parties: readonly PartySummary[]): string {
  return parties
    .map((p) => `${p.label}: ${p.yes} Yes / ${p.no} No${p.absent ? ` / ${p.absent} Absent` : ''}`)
    .join(' · ');
}

function voteHeading(view: View, v: Vote): string {
  const bill = v.billId ? view.bills.get(v.billId) : undefined;
  if (bill) {
    const action = voteActionLabel(v, bill);
    return `${action}: ${nameOf(view, v)}`;
  }
  const detail = voteContext(v);
  return detail ? `${voteQuestion(v)}: ${detail}` : voteQuestion(v);
}

function memberList(site: Site, view: View, items: readonly DetailedBallot[], showCast = false): Html {
  return html`<ul class="names">${items.map((b) => html`<li>${memberText(site, view, b.member)}${showCast ? html`: <b>${b.label}</b>` : b.split ? html` <span class="s">(against party)</span>` : ''}</li>`)}</ul>`;
}

export function votePage(site: Site, view: View, vote: Vote): string {
  const bill = vote.billId ? view.bills.get(vote.billId) : undefined;
  const finding = findingOf(view, vote);
  const { ballots, fromVoting } = voteBallotsDetailed(view, vote);
  const idx = view.voteIndexById.get(vote.id);
  const useRollJson = idx !== undefined && fromVoting > 0 && fromVoting === ballots.length;
  const parties = partyBreakdown(ballots, view.records.splits?.get(vote.id));
  const defectors = ballots.filter((b) => b.split).sort((a, b) => a.member.party.localeCompare(b.member.party) || a.member.name.localeCompare(b.member.name));
  const passed = didPass(vote);
  const need = votesNeeded(vote);
  const detail = voteContext(vote, bill);
  const plainQuestion = voteQuestion(vote);
  const heading = voteHeading(view, vote);
  const path = votePath(site.congress, vote);
  const shortNote = !passed && vote.yes > vote.no ? ` ${neededText(vote)}` : '';
  const tieNote = tieBroken(vote) ? ' The vice president broke the tie.' : '';
  const renamed = bill && nameThen(bill, vote) !== bill.title ? nameThen(bill, vote) : undefined;

  const fallbackGroups = (): [string, DetailedBallot[]][] => {
    const yesGroup = ballots.filter((b) => b.cast === 'yes');
    const noGroup = ballots.filter((b) => b.cast === 'no');
    const presentGroup = ballots.filter((b) => b.cast === 'present');
    const missedGroup = ballots.filter((b) => b.cast === 'missed');
    const otherGroup = ballots.filter((b) => b.cast === 'other');
    const yesLabel = yesGroup.some((b) => b.label === 'Guilty') ? 'Guilty' : 'Yes';
    const noLabel = noGroup.some((b) => b.label === 'Not guilty') ? 'Not guilty' : 'No';
    return ([
      [yesLabel, yesGroup],
      [noLabel, noGroup],
      ['Present', presentGroup],
      ['Did not vote', missedGroup],
      ['Other', otherGroup],
    ] as [string, DetailedBallot[]][]).filter(([, items]) => items.length > 0);
  };

  const voteBar = bar(vote);
  const rollCallSection = ballots.length > 0
    ? useRollJson
      ? html`<details class="more" id="full-roll-call" data-roll="${site.congress}/${vote.chamber.toLowerCase()}/${idx}"><summary>Full roll call (${plural(ballots.length, 'member')})</summary><div data-roll-body><p class="s">Open to load every member’s vote${vote.url ? html`, or see the ${out(vote.url, 'official roll call record', '')}` : ''}.</p></div></details>`
      : html`<details class="more" id="full-roll-call"><summary>Full roll call (${plural(ballots.length, 'member')})</summary>${fallbackGroups().map(([label, items]) => html`<h3 class="cong">${label} (${items.length.toLocaleString('en-US')})</h3>${memberList(site, view, items)}`)}</details>`
    : html`<p class="lead">Individual member votes aren’t on record in our tables for this roll call.${vote.url && ' Check the official roll call record to see how each member voted.'}</p>`;

  const body = html`<div class="k ph w">${crumb(site, 'Votes', listPath(site, 'votes'), `${vote.chamber} vote ${vote.number}`)}<p class="num">${vote.chamber} Roll Call Vote ${vote.number}, ${ordinal(site.congress)} Congress</p><h1>${nowrapBills(heading)}</h1>${rows(
    ['Date', `${longDate(vote.date)} (${ordinal(site.congress)} Congress, ${yearsOf(site.congress)})`],
    ['Question', plainQuestion !== vote.question ? html`${plainQuestion}. <span class="s">Official wording: “${vote.question}”</span>` : vote.question],
    detail ? ['Subject', nowrapBills(detail)] : false,
    ['Result', html`<span class="nw"><i class="sq${passed ? ' y' : ''}"></i><b>${outcome(vote)}</b>, ${vote.yes} to ${vote.no}</span>.${tieNote}${shortNote}${vote.result && vote.result.toLowerCase() !== outcome(vote).toLowerCase() ? html` <span class="s">Official result: “${vote.result}”</span>` : ''}`],
    bill && ['Bill', html`<a href="${site.base}${billPath(bill)}">${bill.title} (<span class="nw">${billLabel(bill)}</span>)</a>${renamed && html` <span class="s">At this vote it was called “${renamed}”.</span>`}`],
    parties.length > 0 && ['Party breakdown', partySummaryLine(parties)],
  )}${voteBar}${voteBar.text.includes('<u ') && BAR_KEY}<p class="acts">${bill && html`<a class="btn" href="${site.base}${billPath(bill)}">Open ${billLabel(bill)}</a>`}${finding && html`<a class="lk" href="${site.base}${finding.path}">Why this vote stood out</a>`}${out(vote.url, 'Official roll call record')}</p></div><div class="rule"><div class="k pg"><div>${parties.length > 0 && html`<section id="party-breakdown"><h2>Party breakdown</h2><table class="stk"><thead><tr><th>Party</th><th>Yes</th><th>No</th><th>Absent / Present</th></tr></thead><tbody>${parties.map((p) => html`<tr><td><span class="t">${p.label}</span></td><td>${p.yes}<span class="only"> yes</span></td><td>${p.no}<span class="only"> no</span></td><td>${p.absent}<span class="only"> absent or present</span></td></tr>`)}</tbody></table></section>`}${defectors.length > 0 && html`<section id="defectors"><div class="box defectors"><h2>Voted against their party</h2><p class="s">${plural(defectors.length, 'member')} voted against the majority of their own party on this roll call.</p><div class="after">${folded(defectors, 24, `Show all ${defectors.length} members`, (items) => memberList(site, view, items, true))}</div></div></section>`}<section id="roll-call"><h2>Full roll call</h2>${rollCallSection}</section></div><aside class="side"><div class="box"><h2>About this vote</h2><p>${vote.chamber} roll call #${vote.number} on ${longDate(vote.date)}.${need ? ` Under the chamber’s rule (${vote.required}), it needed ${need} yes votes to pass.` : ''}</p><p class="after"><a class="lk" href="${site.base}${listPath(site, 'votes')}">All ${ordinal(site.congress)} Congress votes</a></p></div><div class="box"><h2>Go to the source</h2><p>${out(vote.url, 'Official roll call record', 'lk official')}${bill && html`<br><a class="lk" href="${site.base}${billPath(bill)}">Bill page for ${billLabel(bill)}</a>`}</p></div></aside></div></div>`;

  const description = `${vote.chamber} roll call vote ${vote.number} on ${longDate(vote.date)} (${ordinal(site.congress)} Congress): ${heading}. ${outcome(vote)}, ${vote.yes} to ${vote.no}.`;
  return page(site, {
    title: `${vote.chamber} Vote ${vote.number}: ${heading} | GovData Atlas Congress`,
    description,
    path,
    nav: 'Votes',
    body,
  });
}
