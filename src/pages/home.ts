import { billLabel, billPath, congressGovUrl, congressYears, didPass, hearingPath, isPassage, longDate, ordinal, outcome, shortDate, STATES, tieBroken, voteQuestion, wasHeld, yearsOf } from '../facts.ts';
import { newest } from '../findings.ts';
import { html, jsonScript, raw, safeUrl, type Html } from '../html.ts';
import type { Bill, Hearing, Vote, Witness } from '../model.ts';
import { lawmakerDoor, zipForm } from './lawmaker.ts';
import { nameOf, roleOf, type View } from '../view.ts';
import { topicPicks } from './topics.ts';
import { findingRows } from './finding.ts';
import { BAR_KEY, listPath, out, page, plural, rows, steps, summaryOf, withLaw, type Site } from './layout.ts';

const daysBefore = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** The week of votes the home page shows: the seven days up to the last recorded vote, none of them before `first`. */
export function latestWeek(votes: readonly Vote[], first = ''): { from: string; to: string; votes: Vote[] } | undefined {
  const to = votes.reduce((max, v) => (v.date > max ? v.date : max), '');
  if (!to) return undefined;
  const from = [daysBefore(to, 6), first].sort()[1]!;
  return { from, to, votes: votes.filter((v) => v.date >= from && v.date <= to).sort((a, b) => b.date.localeCompare(a.date) || a.chamber.localeCompare(b.chamber) || b.number - a.number) };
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

const fromCongress = (w: Witness): boolean => Boolean(w.lawmaker) || [w.position, w.organization].includes('Member of Congress');
/** The people Congress heard from come before its own members. */
export const guestsFirst = (witnesses: readonly Witness[]): Witness[] => [...witnesses.filter((w) => !fromCongress(w)), ...witnesses.filter(fromCongress)];

/** The newest hearing with outside witnesses, something they handed in and a recording. Most hearings are on a subject, so it needs no bill. */
export function featuredHearing(view: View): Hearing | undefined {
  const complete = view.records.hearings.filter((h) => wasHeld(h) && h.date <= view.records.asOf && h.witnesses.filter((w) => !fromCongress(w)).length > 1
    && h.witnesses.some((w) => w.documents.length) && h.recordings.length);
  return complete.sort((a, b) => b.date.localeCompare(a.date) || b.witnesses.length - a.witnesses.length)[0];
}

const top = (title: string, lead?: string, right?: Html): Html =>
  html`<div class="top"><div><h2>${title}</h2>${lead && html`<p class="lead">${lead}</p>`}</div>${right}</div>`;

export const voteTitle = (view: View, v: Vote): string => {
  const bill = nameOf(view, v.billId);
  const asked = voteQuestion(v);
  return bill ? `${asked}: ${bill}` : v.subject && v.subject !== v.question ? `${asked}: ${v.subject}` : asked;
};

export function voteRows(site: Site, view: View, votes: readonly Vote[], linked = false): Html {
  return html`${votes.map((v) => {
    const bill = v.billId ? view.bills.get(v.billId) : undefined;
    const passed = didPass(v);
    return html`<tr${linked ? html` id="vote-${v.id}"` : ''} data-kind="${v.chamber}${passed ? '' : ' Failed'}"><td class="nw">${shortDate(v.date)}</td><td>${v.chamber}</td><td>${bill ? html`<a class="t" href="${site.base}${billPath(bill)}">${nameOf(view, v.billId)}</a>` : html`<span class="t">${v.subject && v.subject !== v.question ? v.subject : voteQuestion(v)}</span>`}${(bill || (v.subject && v.subject !== v.question)) && html`<span class="s ask">${voteQuestion(v)}</span>`}</td><td class="nw">${v.yes} to ${v.no}</td><td><span class="nw"><i class="sq${passed ? ' y' : ''}"></i>${outcome(v)}</span>${tieBroken(v) && ', on a tie the vice president broke'} ${out(v.url, 'Vote record', 's')}</td></tr>`;
  })}`;
}

export const VOTE_HEAD = html`<thead><tr><th>Date</th><th>Chamber</th><th>What they voted on</th><th>Yes to no</th><th>Result</th></tr></thead>`;

function picker(site: Site, view: View, bills: readonly Bill[]): Html {
  return html`<div class="pick" data-picker><div class="pl" role="group" aria-label="Bills">${bills.map((b, i) => html`<button type="button" aria-pressed="${i === 0 ? 'true' : 'false'}" data-pick="${b.id}"><b>${b.title}</b><span>${view.standings.get(b.id)!.label}</span></button>`)}</div><div class="pb" aria-live="polite">${bills.map((b, i) => {
    const s = view.standings.get(b.id)!;
    const row = steps({ ...s, steps: s.steps.slice(1) }, view.votes);
    return html`<div data-panel="${b.id}"${i ? raw(' hidden') : ''}><div class="pbh"><h3>${b.title}</h3><span class="num">${billLabel(b)}</span></div>${rows(b.summary ? ['What it does', summaryOf(b, 300)] : false, ['Where it stands', withLaw(s.sentence, b)])}${row}${row.text.includes('class="bar"') && BAR_KEY}<p class="acts"><a class="btn" href="${site.base}${billPath(b)}">Open the full bill page</a>${out(congressGovUrl(b), 'Official bill record')}</p></div>`;
  })}</div></div>`;
}

/** What each Congress left on record, for the table of earlier ones. */
export interface Totals { congress: number; bills: number; laws: number; meetings: number; votes: number; }
export const totalsOf = ({ records, standings }: View): Totals => ({
  congress: records.congress, bills: records.bills.length, votes: records.votes.length,
  laws: records.bills.filter((b) => standings.get(b.id)!.group === 'law').length,
  meetings: records.hearings.filter((h) => wasHeld(h) && h.date <= records.asOf).length,
});

export function homePage(site: Site, view: View, earlier: readonly Totals[] = []): string {
  const { records } = view;
  const groups = [...view.standings];
  const lawful = groups.filter(([id]) => ['hr', 's', 'hjres', 'sjres'].includes(view.bills.get(id)!.type)).map(([, s]) => s);
  const passed = (c: string): number => lawful.filter((s) => s.steps.some((x) => x.name === c && x.state === 'done')).length;
  const laws = lawful.filter((s) => s.group === 'law').length;
  const held = records.hearings.filter((h) => wasHeld(h) && h.date <= records.asOf);
  const week = latestWeek(records.votes, congressYears(records.congress).start);
  const bills = movingBills(view);
  const featured = featuredHearing(view);
  const recent = held.filter((h) => h.witnesses.length > 0 && h !== featured).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)).slice(0, 6);
  const stood = newest(view.findings, week?.from ?? '');
  const count = (n: number): string => n.toLocaleString('en-US');
  const figure = (label: string, n: number): Html => html`<div><dt>${label}</dt><dd>${count(n)}</dd></div>`;
  const senatorVotes = records.senators.voteIds.map((id) => view.votes.get(id)).filter((v) => v !== undefined);

  const lead = `The public record since ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}, joined together. Follow a bill to its hearings, its votes and the groups that lobbied on it. Every record links to its source.`;

  const body = html`<section class="k hero"><h1>What Congress did, and who it heard from</h1><p class="lead">${lead}</p>
<form role="search" class="srch" action="${site.base}search/" data-search data-congress="${site.current}"${earlier.length ? raw(' data-earlier') : ''}><label class="hide" for="q">Search lawmakers, bills, hearings, witnesses and votes</label><input id="q" name="q" type="search" autocomplete="off" placeholder="Bill, person, committee or topic"><button type="submit" class="btn">Search</button></form>
<div data-hits></div>
${zipForm(site)}
${topicPicks(site)}</section>
<section class="sunk" id="hearings"><div class="k band">${top('Who Congress heard from', 'A hearing is where a committee questions people in public.')}
${featured && html`<p class="s sub">The latest one with papers from its witnesses and a recording:</p><div class="feat"><div><p class="s">${featured.committees[0]}, ${longDate(featured.date)}</p><h3>${featured.title}</h3><p class="soft">${plural(featured.witnesses.length, 'witness', 'witnesses')} on the committee’s list.${featured.billIds.length > 0 && ` The hearing’s record lists ${plural(featured.billIds.length, 'bill')}.`}</p><a class="btn" href="${site.base}${hearingPath(featured)}">Open this hearing</a></div><div><ul>${guestsFirst(featured.witnesses).slice(0, 6).map((w) => html`<li><b>${w.name}</b><span>${roleOf(w)}</span></li>`)}</ul></div></div>`}
${recent.length ? html`<h3 class="sub">${featured ? 'More recent hearings' : 'Latest hearings'}</h3><ul class="hr">${recent.map((h) => html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b><span class="s">${h.committees.join(' and ')}. ${plural(h.witnesses.length, 'witness', 'witnesses')}.</span></div><div class="nw">${out(h.recordings[0]?.url, 'Watch')}</div></li>`)}</ul>` : html`<p class="s sub">No hearing with witnesses is on record in this Congress yet.</p>`}</div></section>
${stood.length > 0 && html`<section class="k band" id="findings">${top('What stood out in recent votes', 'Picked by fixed rules that look only at the count. Each has a page with the evidence and what we don’t know.', html`<a class="lk" href="${site.base}findings/">All ${count(view.findings.length)} findings this Congress</a>`)}${findingRows(site, view, stood)}</section>`}
${bills.length > 0 && html`<section class="sunk" id="bills"><div class="k band">${top('Bills that moved in the last three weeks', 'Pick one to see how far it got. The most lobbied and most voted on come first.', html`<span class="s">As of ${longDate(records.asOf)}</span>`)}${picker(site, view, bills)}</div></section>`}
${bills[0] && html`<section class="k band" id="ask"><div class="two-one"><div><h2>Ask AI about a bill or a hearing</h2><p class="lead">Each one’s page has a button that writes a message for the AI app you use. The message holds your question, the facts and links on that page, and a request not to guess.</p></div><p class="acts"><a class="btn o" href="${site.base}${billPath(bills[0])}">Open a bill to try it</a><a class="lk" href="${site.base}llms.txt">How AI tools can read this whole site</a></p></div></section>`}
${week && html`<section class="sunk" id="votes"><div class="k band">${top('Every recorded vote in the latest week', `${longDate(week.from)} to ${longDate(week.to)}. Some bills pass without a recorded vote, so they aren’t in this list.`, html`<div class="pills" role="group" aria-label="Show" data-filter="week">${['All', 'House', 'Senate', 'Failed'].map((k, i) => html`<button type="button" aria-pressed="${i ? 'false' : 'true'}" data-show="${k}">${k}</button>`)}</div>`)}
<table class="stk votes" id="week">${VOTE_HEAD}<tbody>${voteRows(site, view, week.votes)}</tbody></table><p class="acts"><button type="button" class="btn o" data-more="week" hidden>Show all votes</button><a class="lk" href="${site.base}votes/">All ${count(records.votes.length)} votes this Congress</a></p></div></section>`}
${senatorVotes.length > 0 && html`<section class="k band"><div class="sen"><div><h2>How your senators voted</h2><p class="lead">The latest Senate votes on passing a bill.</p><label for="st">Your state</label><select id="st" data-state>${Object.entries(STATES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select><p class="s">A vote shows what a senator did, not why.</p></div><div data-senators><p class="s">Choose a state to see its two senators.</p></div></div></section>`}
<section class="sunk" id="start"><div class="k band"><h2>Look through the whole record</h2><div class="doors after"><div><h3>Bills</h3><p class="soft">See what each one does, where it stands and who lobbied on it.</p><dl>${figure('passed the House', passed('House'))}${figure('passed the Senate', passed('Senate'))}${figure('became law', laws)}</dl><a class="lk" href="${site.base}bills/">All ${count(records.bills.length)} bills</a></div>
<div><h3>Hearings</h3><p class="soft">See who the witnesses were, who they spoke for and what they handed in.</p><dl>${figure('committee meetings', held.length)}${figure('had witnesses', held.filter((h) => h.witnesses.length).length)}${figure('witness appearances', held.reduce((n, h) => n + h.witnesses.length, 0))}</dl><a class="lk" href="${site.base}hearings/">All hearings and meetings</a></div>
${lawmakerDoor(site, records.lawmakers)}</div>
<p class="s after">Totals for the ${ordinal(records.congress)} Congress, from ${longDate(congressYears(records.congress).start)} to ${longDate(records.asOf)}. Passage counts are bills and joint resolutions.${earlier.length > 0 && html` <a href="#earlier">Earlier Congresses</a> are here too, back to ${yearsOf(earlier.at(-1)!.congress).slice(0, 4)}.`}</p></div></section>
${earlier.length > 0 && html`<section class="k band" id="earlier"><h2>Earlier Congresses</h2><p class="lead">A Congress lasts two years. Bills that aren’t finished end with it, and bill numbers start again.</p>
<table class="stk"><thead><tr><th>Congress</th><th>Bills</th><th>Became law</th><th>Committee meetings</th><th>Recorded votes</th></tr></thead><tbody>${earlier.map((t) => html`<tr><td><span class="t">${ordinal(t.congress)}</span> <span class="s">${yearsOf(t.congress)}</span></td><td><a class="lk" href="${site.base}${listPath(site, 'bills', t.congress)}">${plural(t.bills, 'bill')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'bills', t.congress)}?group=law">${plural(t.laws, 'law')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'hearings', t.congress)}">${plural(t.meetings, 'meeting')}</a></td><td><a class="lk" href="${site.base}${listPath(site, 'votes', t.congress)}">${plural(t.votes, 'vote')}</a></td></tr>`)}</tbody></table></section>`}`;

  const scripts = html`${jsonScript('senators', { votes: senatorVotes.map((v) => ({ title: voteTitle(view, v), url: safeUrl(v.url) })), states: records.senators.states })}`;
  return page(site, { title: 'What Congress did, and who it heard from | SpicyGov Congress', description: lead, path: '', nav: 'Home', body, scripts });
}
