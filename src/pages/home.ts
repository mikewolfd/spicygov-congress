import type { CommitteeEntry } from '../committees.ts';
import { billLabel, billPath, congressGovUrl, congressYears, didPass, hearingPath, longDate, ordinal, outcome, shortDate, tieBroken, voteActionLabel, votePath, voteQuestion, votesNeeded, wasHeld, yearsOf } from '../facts.ts';
import { newest } from '../findings.ts';
import { html, raw, type Html } from '../html.ts';
import type { Bill, Hearing, Vote } from '../model.ts';
import { committeeDoor } from './committee.ts';
import { lawmakerDoor, zipForm } from './lawmaker.ts';
import { fromCongress, guestsFirst, nameOf, roleOf, type View } from '../view.ts';
import { topicPicks } from './topics.ts';
import { findingRows } from './finding.ts';
import { BAR_KEY, listPath, nowrapBills, out, page, plural, rows, steps, summaryLabel, summaryOf, withLaw, type Site } from './layout.ts';

const daysBefore = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** The seven days up to the last recorded vote, none of them before `first`. The home page takes its newest votes and findings from these. */
export function latestWeek(votes: readonly Vote[], first = ''): { from: string; votes: Vote[] } | undefined {
  const to = votes.reduce((max, v) => (v.date > max ? v.date : max), '');
  if (!to) return undefined;
  const from = [daysBefore(to, 6), first].sort()[1]!;
  return { from, votes: votes.filter((v) => v.date >= from && v.date <= to).sort((a, b) => b.date.localeCompare(a.date) || a.chamber.localeCompare(b.chamber) || b.number - a.number) };
}

/** Bills that took a step past committee in the last three weeks, the most lobbied and most voted on first. */
export function movingBills(view: View, count = 7): Bill[] {
  const since = daysBefore(view.records.asOf, 21);
  const weight = (b: Bill): number =>
    b.lobbying.list.reduce((n, l) => n + l.filings, 0) + 10 * (view.votesOf.get(b.id)?.length ?? 0) + 5 * (view.hearingsOf.get(b.id)?.length ?? 0);
  return view.records.bills
    .filter((b) => ['hr', 's', 'hjres', 'sjres'].includes(b.type))
    .filter((b) => {
      const s = view.standings.get(b.id)!;
      return s.since >= since && !['committee', 'floor'].includes(s.group);
    })
    .sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))
    .slice(0, count);
}

/** The newest hearing with outside witnesses, something they handed in and a recording. Most hearings are on a subject, so it needs no bill. */
export function featuredHearing(view: View): Hearing | undefined {
  const complete = view.records.hearings.filter((h) => wasHeld(h) && h.date <= view.records.asOf && h.witnesses.filter((w) => !fromCongress(w)).length > 1
    && h.witnesses.some((w) => w.documents.length) && h.recordings.length);
  return complete.sort((a, b) => b.date.localeCompare(a.date) || b.witnesses.length - a.witnesses.length)[0];
}

const top = (title: string, lead?: string, right?: Html): Html =>
  html`<div class="top"><div><h2>${title}</h2>${lead && html`<p class="lead">${lead}</p>`}</div>${right}</div>`;

export const voteTitle = (view: View, v: Vote): string => {
  const bill = v.billId ? view.bills.get(v.billId) : undefined;
  const asked = voteActionLabel(v, bill);
  return bill ? `${asked}: ${nameOf(view, v)}` : v.subject && v.subject !== v.question ? `${voteQuestion(v)}: ${v.subject}` : asked;
};

/** Without this, a vote with more yes than no that failed looks like a mistake. */
const short = (v: Vote): string => {
  const need = didPass(v) || v.yes <= v.no ? undefined : votesNeeded(v);
  return need && need > v.yes ? `, needed ${need}` : '';
};

export function voteRows(site: Site, view: View, votes: readonly Vote[], linked = false): Html {
  return html`${votes.map((v) => {
    const bill = v.billId ? view.bills.get(v.billId) : undefined;
    const passed = didPass(v);
    const detailHref = `${site.base}${votePath(site.congress, v)}`;
    const asked = voteActionLabel(v, bill);
    return html`<tr${linked ? html` id="vote-${v.id}"` : ''} data-kind="${v.chamber}${passed ? '' : ' Failed'}"><td class="nw">${shortDate(v.date)}</td><td>${v.chamber}</td><td>${bill ? html`<a class="t" href="${site.base}${billPath(bill)}">${nowrapBills(nameOf(view, v)!)}</a>` : html`<a class="t" href="${detailHref}">${nowrapBills(v.subject && v.subject !== v.question ? v.subject : voteQuestion(v))}</a>`}${(bill || (v.subject && v.subject !== v.question)) && html`<span class="s ask">${nowrapBills(bill ? asked : voteQuestion(v))}</span>`}</td><td class="nw">${v.yes} to ${v.no}</td><td><span class="nw"><i class="sq${passed ? ' y' : ''}"></i>${outcome(v)}${short(v)}</span>${tieBroken(v) && ', on a tie the vice president broke'} <a class="s" href="${detailHref}">Vote details</a></td></tr>`;
  })}`;
}

export const VOTE_HEAD = html`<thead><tr><th>Date</th><th>Chamber</th><th>What they voted on</th><th>Yes to no</th><th>Result</th></tr></thead>`;

/** The hearings and lobbying joined to a bill, in a line. */
const interest = (view: View, b: Bill): string => {
  const heard = view.hearingsOf.get(b.id)?.length ?? 0;
  return [heard && `${plural(heard, 'committee meeting')} ${heard === 1 ? 'lists' : 'list'} it.`, b.lobbying.groups && `${plural(b.lobbying.groups, 'group')} reported lobbying on it${b.earlierName ? `, perhaps under its earlier name, “${b.earlierName.name}”` : ''}.`].filter(Boolean).join(' ');
};

function picker(site: Site, view: View, bills: readonly Bill[]): Html {
  return html`<div class="pick" data-picker><div class="pl" role="group" aria-label="Bills">${bills.map((b, i) => html`<button type="button" aria-pressed="${i === 0 ? 'true' : 'false'}" data-pick="${b.id}"><b>${b.title}</b><span>${view.standings.get(b.id)!.label}</span></button>`)}</div><div class="pb" aria-live="polite">${bills.map((b, i) => {
    const s = view.standings.get(b.id)!;
    const row = steps({ ...s, steps: s.steps.slice(1) }, view.votes);
    return html`<div data-panel="${b.id}"${i ? raw(' hidden') : ''}><div class="pbh"><h3>${b.title}</h3><span class="num">${billLabel(b)}</span></div>${rows(b.summary ? [summaryLabel(b), summaryOf(b, 300)] : false, ['Where it stands', withLaw(s.sentence, b)], interest(view, b) ? ['Who took an interest', interest(view, b)] : false)}${row}${row.text.includes('<u ') && BAR_KEY}<p class="acts"><a class="btn" href="${site.base}${billPath(b)}">Open the full bill page</a>${out(congressGovUrl(b), 'Official bill record')}</p></div>`;
  })}</div></div>`;
}

/** What each Congress left on record, for the table of earlier ones. */
export interface Totals { congress: number; bills: number; laws: number; meetings: number; votes: number; }
export const totalsOf = ({ records, standings }: View): Totals => ({
  congress: records.congress, bills: records.bills.length, votes: records.votes.length,
  laws: records.bills.filter((b) => standings.get(b.id)!.group === 'law').length,
  meetings: records.hearings.filter((h) => wasHeld(h) && h.date <= records.asOf).length,
});

export function homePage(site: Site, view: View, earlier: readonly Totals[] = [], committees: readonly CommitteeEntry[] = view.committees.list): string {
  const { records } = view;
  const groups = [...view.standings];
  const lawful = groups.filter(([id]) => ['hr', 's', 'hjres', 'sjres'].includes(view.bills.get(id)!.type)).map(([, s]) => s);
  const passed = (c: string): number => lawful.filter((s) => s.steps.some((x) => x.name === c && x.state === 'done')).length;
  const laws = lawful.filter((s) => s.group === 'law').length;
  const held = records.hearings.filter((h) => wasHeld(h) && h.date <= records.asOf);
  const week = latestWeek(records.votes, congressYears(records.congress).start);
  const latest = week?.votes.slice(0, 5) ?? [];
  const bills = movingBills(view);
  const featured = featuredHearing(view);
  const recent = held.filter((h) => h.witnesses.length > 0 && h !== featured).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)).slice(0, 6);
  const stood = newest(view.findings, week?.from ?? '');
  const count = (n: number): string => n.toLocaleString('en-US');
  const figure = (label: string, n: number): Html => html`<div><dt>${label}</dt><dd>${count(n)}</dd></div>`;

  // One thing to do, then what it gets you. The numbers come from the records, so they never go stale.
  const all = earlier.reduce((n, t) => n + t.bills, records.bills.length);
  const opening = `Look up any bill in Congress since ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}`;
  const lead = `See how far it got, with the votes, hearings and lobbying on record for it. ${all < 2000 ? plural(all, 'bill or resolution', 'bills and resolutions') : `More than ${count(Math.floor((all - 1) / 1000) * 1000)} bills and resolutions`}, linked to the official records.`;
  const allVotes = html`<a class="lk" href="${site.base}votes/">${records.votes.length === 1 ? 'The one recorded vote' : `All ${count(records.votes.length)} recorded votes`} this Congress</a>`;

  const { end } = congressYears(records.congress);
  // In a Congress's last months, whether a bill can still finish is the first thing to know about it.
  const ending = !records.ended && daysBefore(end, 120) <= records.asOf ? ` Bills that haven’t passed both chambers in the same form by ${longDate(end)} expire.` : '';

  const body = html`<section class="k hero"><h1>${opening}</h1><p class="lead">${lead}</p>
<form role="search" class="srch" action="${site.base}search/" data-search data-congress="${site.current}"${earlier.length ? raw(' data-earlier') : ''}><label class="hide" for="q">Search lawmakers, bills, hearings, witnesses and votes</label><input id="q" name="q" type="search" autocomplete="off" placeholder="Bill, person, committee or topic"><button type="submit" class="btn">Search</button></form>
<div data-hits></div>
${zipForm(site)}
${topicPicks(site)}</section>
${bills.length > 0 && html`<section class="sunk" id="bills"><div class="k band">${top('Bills that moved in the last three weeks', `Pick one to see how far it got and who took an interest. The most lobbied and most voted on come first.${ending}`, html`<span class="s">As of ${longDate(records.asOf)}</span>`)}${picker(site, view, bills)}</div></section>`}
<section class="k band" id="hearings">${top('Who Congress heard from', `At a hearing, a committee questions people, usually in public.${featured || recent.length ? ' See the witness list, and any papers or recording.' : ''}`)}
${featured && html`<h3 class="sub">The latest with witness papers and a recording</h3><div class="feat"><div><p class="s">${featured.committees[0]}, ${longDate(featured.date)}</p><h3>${featured.title}</h3>${featured.witnesses.length > 6 && html`<p class="soft">${plural(featured.witnesses.length, 'witness', 'witnesses')} on the committee’s list. Six are here.</p>`}<a class="btn" href="${site.base}${hearingPath(featured)}">Open this hearing</a></div><div><ul>${guestsFirst(featured.witnesses).slice(0, 6).map((w) => html`<li><b>${w.name}</b><span>${roleOf(w)}</span></li>`)}</ul></div></div>`}
${recent.length ? html`<h3 class="sub">${featured ? 'Other recent hearings' : 'Latest hearings'}</h3><ul class="hr">${recent.map((h) => html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b><span class="s">${h.committees.join(' and ')}. ${plural(h.witnesses.length, 'witness', 'witnesses')}.</span></div><div class="nw">${out(h.recordings[0]?.url, 'Watch')}</div></li>`)}</ul>` : html`<p class="s sub">No hearing with witnesses is on record in this Congress yet.</p>`}</section>
${stood.length > 0 && html`<section class="sunk" id="findings"><div class="k band">${top('What stood out in recent votes', 'Fixed rules pick these, whichever party they help: overridden vetoes, rejected nominees, and votes on passage that were very close or failed with a majority in favor. They’re unusual, not always important.', html`<a class="lk" href="${site.base}findings/">${view.findings.length === 1 ? 'The one vote' : `All ${count(view.findings.length)} votes`} that stood out</a>`)}${findingRows(site, view, stood)}<p class="acts">${allVotes}</p></div></section>`}
${bills[0] && html`<section class="k band" id="ask"><div class="two-one"><div><h2>Give your AI app the record to work from</h2><p class="lead">A button on bill and hearing pages writes the message for you: your question, that page’s facts and links, and a request not to guess.</p></div><p class="acts"><a class="btn o" href="${site.base}${billPath(bills[0])}">Open a bill to try it</a><a class="lk" href="${site.base}llms.txt">How AI tools can read this whole site</a></p></div></section>`}
${!stood.length && latest.length > 0 && html`<section class="sunk" id="votes"><div class="k band">${top('The latest recorded votes', 'The newest first. Some bills pass without a recorded vote.', allVotes)}
<table class="stk votes">${VOTE_HEAD}<tbody>${voteRows(site, view, latest)}</tbody></table></div></section>`}
<section class="sunk" id="start"><div class="k band"><h2>Look through everything here</h2><div class="doors after"><div><h3>Bills</h3><p class="soft">See where each one stands, how it was voted on and who lobbied on it.</p><dl>${figure('passed the House', passed('House'))}${figure('passed the Senate', passed('Senate'))}${figure('became law', laws)}</dl><a class="lk" href="${site.base}bills/">All ${count(records.bills.length)} bills</a></div>
<div><h3>Hearings</h3><p class="soft">See who was listed as a witness, for whom, and what they handed in.</p><dl>${figure('committee meetings', held.length)}${figure('with a witness list', held.filter((h) => h.witnesses.length).length)}${figure('names on witness lists', held.reduce((n, h) => n + h.witnesses.length, 0))}</dl><a class="lk" href="${site.base}hearings/">All hearings and meetings</a></div>
<div><h3>Votes</h3><p class="soft">House and Senate roll-call votes, with party breakdowns, member lists, and official records.</p><dl>${figure('recorded votes', records.votes.length)}${figure('in the House', records.votes.filter((v) => v.chamber === 'House').length)}${figure('in the Senate', records.votes.filter((v) => v.chamber === 'Senate').length)}</dl><a class="lk" href="${site.base}votes/">${records.votes.length === 1 ? 'The one recorded vote' : `All ${count(records.votes.length)} recorded votes`}</a></div>
${committeeDoor(site, committees)}
${lawmakerDoor(site, records.lawmakers)}</div>
<p class="s after">Totals for the ${ordinal(records.congress)} Congress, from ${longDate(congressYears(records.congress).start)} to ${longDate(records.asOf)}. Passage counts are bills and joint resolutions.${earlier.length > 0 && html` <a href="#earlier">Earlier Congresses</a> are here too, back to ${yearsOf(earlier.at(-1)!.congress).slice(0, 4)}.`}</p></div></section>
${earlier.length > 0 && html`<section class="k band" id="earlier"><h2>Earlier Congresses</h2><p class="lead">A Congress lasts two years. Bills that aren’t finished end with it, and bill numbers start again.</p>
<table class="stk"><thead><tr><th>Congress</th><th>Bills</th><th>Became law</th><th>Committee meetings</th><th>Recorded votes</th></tr></thead><tbody>${earlier.map((t) => html`<tr><td><span class="t">${ordinal(t.congress)}</span> <span class="s">${yearsOf(t.congress)}</span></td><td><a class="lk" href="${site.base}${listPath(site, 'bills', t.congress)}">${plural(t.bills, 'bill')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'bills', t.congress)}?group=law">${plural(t.laws, 'law')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'hearings', t.congress)}">${plural(t.meetings, 'meeting')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'votes', t.congress)}">${plural(t.votes, 'vote')}</a></td></tr>`)}</tbody></table></section>`}`;

  return page(site, { title: `${opening} | GovData Atlas Congress`, description: `${opening}. ${lead}`, path: '', nav: 'Home', body });
}
