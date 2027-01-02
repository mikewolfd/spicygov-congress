/** The page for one lawmaker, and the list of all of them. */
import { billPath, committeePath, congressYears, longDate, nameThenAndNow, ordinal, outcome, seatedOn, shortDate, voteActionLabel, votePath, voteQuestion, yearsOf } from '../facts.ts';
import { html, jsonScript, safeUrl, type Html } from '../html.ts';
import { BALLOT, isDelegate, isSplit, lawmakerPath, MAX_COSPONSORED, MAX_COSPONSORED_PRIOR, onBill, ownParty, PLACES, seatOf, service, tenure, type Cast, type Chapter, type LawmakerCommittee, type SponsoredBill } from '../lawmakers.ts';
import type { Lawmaker, Term, Vote } from '../model.ts';
import type { View } from '../view.ts';
import { crumb, folded, listPath, nowrapBills, out, page, plural, rows, type Site } from './layout.ts';
import type { IndexRow } from './lists.ts';

const thisOr = (site: Site, congress: number): string => (congress === site.current ? 'this Congress' : `the ${ordinal(congress)} Congress`);
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n.toLocaleString('en-US')} times`);
const count = (n: number): string => n.toLocaleString('en-US');

/** "2 became law and 5 more passed the House." */
export function progress(bills: readonly SponsoredBill[]): string {
  const laws = bills.filter((b) => b.group === 'law').length;
  const vetoed = bills.filter((b) => b.group === 'stopped' && b.reach === 5);
  const rest = bills.filter((b) => b.group !== 'law' && b.passed.length && !vetoed.includes(b));
  const only = (chamber: string): number => rest.filter((b) => b.passed.length === 1 && b.passed[0] === chamber).length;
  const parts = ([[laws, 'became law'], [vetoed.length, vetoed.length === 1 ? 'was vetoed' : 'were vetoed'], [rest.filter((b) => b.passed.length > 1).length, 'passed both chambers'], [only('House'), 'passed the House'], [only('Senate'), 'passed the Senate']] as [number, string][])
    .filter(([n]) => n).map(([n, what], i) => `${count(n)}${i && !what.includes('vetoed') ? ' more' : ''} ${what}`);
  if (!parts.length) return bills.length === 1 ? 'It hasn’t passed a chamber.' : 'None has passed a chamber.';
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
}

const introduced = (c: Chapter): string => (c.bills.length ? `${plural(c.bills.length, 'bill or resolution', 'bills and resolutions')}. ${progress(c.bills)}` : 'No bills or resolutions on record.');

/** The House's own names for the six people who sit there without a vote on passing bills. */
const nonvoting = (t: Term): string => (t.state === 'PR' ? 'The resident commissioner' : 'Delegates');
const cannotPass = (t: Term): string => `${nonvoting(t)} can’t vote on passing bills.`;

export function voting(c: Chapter): string {
  if (!c.could) return `No recorded votes.${isDelegate(c.term) ? ` ${cannotPass(c.term)}` : ''}`;
  const missed = c.missed ? `Missed ${count(c.missed)} of ${plural(c.could, 'recorded vote')}.` : `Took part in ${c.could === 1 ? 'the one recorded vote' : `all ${count(c.could)} recorded votes`}.`;
  const party = ownParty(c.parties);
  if (isDelegate(c.term)) return `${missed.replace(/\.$/, '')} that were open to them. ${cannotPass(c.term)}`;
  const often = c.held ? `On the roll for ${count(c.could)} of the House’s ${count(c.held)} recorded votes${c.missed ? `, and missed ${count(c.missed)} of those` : ''}. The roll leaves out a Speaker of the House who sits a vote out.` : missed;
  return `${often}${!party || c.missed === c.could ? '' : c.split ? ` Voted against most ${party} ${times(c.split)}.` : ` Never voted against most ${party}.`}`;
}

/** What the script needs to show any vote: the same for everyone who voted. */
export type VoteRow = [date: string, title: string, path: string, question: string, outcome: string, yes: number, no: number, url: string, onBill: 0 | 1, topic: string, votePath: string];
const titleOf = (view: View, v: Vote): { title: string; path: string; question: string } => {
  const bill = v.billId ? view.bills.get(v.billId) : undefined;
  const question = voteActionLabel(v, bill);
  const title = bill ? nameThenAndNow(bill, v) : v.subject && v.subject !== v.question ? v.subject : voteQuestion(v);
  return { title, path: bill ? billPath(bill) : votePath(view.records.congress, v), question: title === question ? '' : bill ? question : voteQuestion(v) };
};
export const ballotIndex = (view: View, votes: readonly Vote[]): VoteRow[] => votes.map((v) => {
  const { title, path, question } = titleOf(view, v);
  return [v.date, title, path, question, outcome(v), v.yes, v.no, safeUrl(v.url) ?? '', onBill(v) ? 1 : 0, (v.billId && view.bills.get(v.billId)?.policyArea) || '', votePath(view.records.congress, v)];
});

/** Rows of a chapter's table, written while the bills are at hand. */
export const castRows = (site: Pick<Site, 'base'>, view: View, casts: readonly Cast[]): Html => html`${casts.map(({ vote, ballot }) => {
  const said = ballot.toUpperCase();
  const { title, path, question } = titleOf(view, vote);
  const detailHref = `${site.base}${votePath(view.records.congress, vote)}`;
  return html`<tr><td class="nw">${shortDate(vote.date)}</td><td>${path ? html`<a class="t" href="${site.base}${path}">${nowrapBills(title)}</a>` : html`<span class="t">${nowrapBills(title)}</span>`}${question && html`<span class="s ask">${nowrapBills(question)}</span>`}</td><td><span class="nw"><i class="sq${'YG'.includes(said) ? ' y' : 'NQ'.includes(said) ? '' : ' a'}"></i>${BALLOT[said]}</span>${isSplit(ballot) && html`<span class="s ask">Against most of the party</span>`}</td><td><span class="nw">${outcome(vote)}, ${vote.yes} to ${vote.no}</span> <a class="s" href="${detailHref}">Vote details</a></td></tr>`;
})}`;

const billRows = (site: Site, bills: readonly SponsoredBill[]): Html => folded(bills, 8, `Show all ${count(bills.length)}`, (items) =>
  html`<ul class="reclist">${items.map((b) => html`<li><span class="s">${shortDate(b.since)}</span><a href="${site.base}${b.path}">${b.title}</a><span class="s">${b.standing}. <span class="nw">${b.label}</span></span></li>`)}</ul>`);

const committeeLinksRow = (site: Site, items: readonly LawmakerCommittee[]): Html =>
  html`${items.map((c, i) => html`${i > 0 && ', '}<a href="${site.base}${committeePath(c.slug)}">${c.name}</a>${c.role && html` <span class="s">(${c.role})</span>`}`)}`;

export interface Written extends Chapter { castRows: Html; }

/** `chapters` holds each Congress they served in, the newest first. */
export function lawmakerPage(site: Site, m: Lawmaker, chapters: readonly Written[]): string {
  const { term, serving, until } = service(m, seatedOn(site.current, site.asOf));
  const [now, ...before] = chapters;
  const when = `in ${thisOr(site, now!.congress)}`;
  const voted = chapters.filter((c) => c.could);
  const shown = voted[0];
  const bills = shown?.latest.some((c) => onBill(c.vote)) ?? false;
  const started = m.terms.at(-1)!.start;
  const first = site.congresses.at(-1)!;
  const seat = seatOf(term);

  const assigned = now!.committees.filter((c) => c.source === 'assignment');
  const heardBefore = now!.committees.filter((c) => c.source === 'hearing');
  const hasCosponsored = chapters.some((c) => c.signedOn > 0);

  const body = html`<div class="k ph">${crumb(site, 'Lawmakers', 'lawmakers/', m.name)}
<p class="num">${serving ? '' : 'Former '}${serving ? seat : seat[0]!.toLowerCase() + seat.slice(1)}, ${term.party}</p><h1>${m.name}</h1>
${rows(['Time in office', tenure(m, seatedOn(site.current, site.asOf))], [`Introduced ${when}`, introduced(now!)], [`Votes ${when}`, voting(now!)],
    now!.signedOn > 0 && ['Signed on to', html`<a href="#cosponsored">${plural(now!.signedOn, 'bill or resolution', 'bills and resolutions')}</a> introduced by others.`],
    assigned.length > 0 && ['Committees', committeeLinksRow(site, assigned)],
    !assigned.length && heardBefore.length > 0 && ['Committee hearings', html`Appeared before ${committeeLinksRow(site, heardBefore)}.`])}</div>
<div class="rule"><div class="k pg"><div>
<section id="votes"><h2>How they voted</h2>${shown
    ? html`<p class="lead">The newest come first${voted.length > 1 || (shown === now && !shown.ended) ? '' : `, from the ${ordinal(shown.congress)} Congress`}. A vote shows what a lawmaker did, not why.</p>
<div data-ballots="${bills ? 'bills' : 'all'}" hidden><div class="ballots"><div class="grow"><label for="what">Find a bill or subject</label><input id="what" type="search" autocomplete="off"></div>${voted.length > 1 ? html`<div><label for="in">Congress</label><select id="in">${voted.map((c) => html`<option value="${c.congress}">${ordinal(c.congress)}, ${yearsOf(c.congress)}</option>`)}</select></div>` : ''}<div class="pills" role="group" aria-label="Show">${[...(bills ? [['bills', 'On passing bills']] : []), ['all', 'Every vote'], ...(voted.some((c) => ownParty(c.parties) && !isDelegate(c.term)) ? [['split', 'Against most of the party']] : []), ['missed', 'Missed']].map(([k, t], i) => html`<button type="button" aria-pressed="${i ? 'false' : 'true'}" data-show="${k}">${t}</button>`)}</div></div><p class="s" data-found aria-live="polite"></p></div>
<table class="stk"><thead><tr><th>Date</th><th>What they voted on</th><th>Their vote</th><th>Result</th></tr></thead><tbody data-cast>${shown.castRows}</tbody></table><button type="button" class="btn o after" data-older hidden>Show more votes</button><noscript><p class="s after">${bills && 'These are the latest votes on passing bills. '}The full record needs JavaScript. <a href="${site.base}${listPath(site, 'votes', shown.congress)}">Every recorded vote</a> links to its full roll call page.</p></noscript>`
    : html`<p class="lead">${isDelegate(term) ? `${nonvoting(term)} can vote in committee, but our records don’t say how each member voted there.` : 'We have no recorded votes.'}</p>`}</section>
<section id="bills"><h2>What they introduced</h2>${chapters.some((c) => c.bills.length) && html`<p class="lead">${chapters.some((c) => c.bills.length > 1) && 'The ones that got furthest come first. '}A bill can also become law as part of another bill, which this list doesn’t show.</p>`}
${chapters.map((c) => html`${chapters.length > 1 && html`<h3 class="cong">${ordinal(c.congress)} Congress, ${yearsOf(c.congress)}</h3>`}${c.bills.length ? billRows(site, c.bills) : html`<p class="s after">None on record.</p>`}`)}</section>
${hasCosponsored && html`<section id="cosponsored"><h2>Bills they signed on to</h2><p class="lead">Bills introduced by other lawmakers that ${m.name} cosponsored, furthest along first.</p>
${chapters.filter((c) => c.signedOn > 0).map((c) => {
  const shownCosponsored = c.cosponsored.slice(0, c.congress === site.current ? MAX_COSPONSORED : MAX_COSPONSORED_PRIOR);
  return html`${chapters.length > 1 && html`<h3 class="cong">${ordinal(c.congress)} Congress, ${yearsOf(c.congress)}</h3>`}${shownCosponsored.length ? html`${c.signedOn > shownCosponsored.length && html`<p class="s after">Showing the ${count(shownCosponsored.length)} that got furthest out of ${plural(c.signedOn, 'bill')} signed on to. <a href="${site.base}${listPath(site, 'bills', c.congress)}">Browse all ${ordinal(c.congress)} Congress bills</a>.</p>`}${billRows(site, shownCosponsored)}` : html`<p class="s after">${plural(c.signedOn, 'bill')} on record.</p>`}`;
})}</section>`}
${assigned.length > 0 && html`<section id="committees"><h2>Committees</h2><p class="lead">Committee assignments in ${thisOr(site, now!.congress)}.</p><ul class="plain after">${assigned.map((c) => html`<li><b><a href="${site.base}${committeePath(c.slug)}">${c.name}</a></b>${c.role && html` <span class="s">(${c.role})</span>`}${c.subcommittees.length > 0 && html`<br><span class="s">Subcommittees: ${c.subcommittees.join('; ')}</span>`}</li>`)}</ul></section>`}
${before.length > 0 && html`<section><h2>One Congress at a time</h2><table class="stk"><thead><tr><th>Congress</th><th>Seat</th><th>Introduced</th><th>Votes</th></tr></thead><tbody>${chapters.map((c) => html`<tr><td class="nw"><span class="t">${ordinal(c.congress)}</span> <span class="s">${yearsOf(c.congress)}</span></td><td>${seatOf(c.term)}, ${c.parties.join(', then ')}</td><td>${introduced(c)}</td><td>${voting(c)}</td></tr>`)}</tbody></table></section>`}
</div><aside class="side">
${shown && html`<div class="box"><h2>Reading a voting record</h2><p>A yes isn’t always a yes to the bill. On a motion to set a bill aside, yes means stop it.</p><p class="after">The record doesn’t say why a vote was missed.${chapters.some((c) => c.held) && ' The Speaker of the House by custom votes only now and then.'}</p><p class="after">“Against most of the party” counts votes where most of their party who voted yes or no went the other way.</p></div>`}
${started < `${1789 + (first - 1) * 2}-01-03` && html`<div class="box d"><h2>Not in our records</h2><p>Votes and bills from before ${yearsOf(first).slice(0, 4)}, where this site starts. ${out(`https://www.congress.gov/member/${m.id}`, 'Congress.gov has them', '')}.</p></div>`}
<div class="box"><h2>Go to the source</h2><p>${out(`https://www.congress.gov/member/${m.id}`, 'Member record, Congress.gov')}<br>${out(`https://bioguide.congress.gov/search/bio/${m.id}`, 'Biography, U.S. Congress')}</p></div>
</aside></div></div>`;

  return page(site, {
    title: `${m.name}, ${serving ? seat : `former ${seat[0]!.toLowerCase()}${seat.slice(1)}`} | GovData Atlas Congress`,
    description: `${m.name}, ${term.party}, ${until ? `served as ${seat[0]!.toLowerCase()}${seat.slice(1)} until ${longDate(until)}` : seat}. Votes, and the bills they introduced.`,
    path: lawmakerPath(m.id), nav: 'Lawmakers', body,
    ...(shown ? { scripts: jsonScript('ballots', Object.fromEntries(voted.map((c) => [c.congress, c.ballots]))) } : {}),
  });
}

const place = (state: string): string => PLACES[state] ?? state;
const FIND_YOURS = 'https://www.house.gov/representatives/find-your-representative';
/** Those serving now, then the rest, each by place, chamber and district. */
export function inOrder(all: readonly Lawmaker[], asOf: string): { serving: Lawmaker[]; former: Lawmaker[] } {
  const key = ({ terms: [t], lastName }: Lawmaker): string => `${place(t!.state)}|${t!.chamber === 'Senate' ? 0 : 1}|${String(t!.district ?? 0).padStart(2, '0')}|${lastName}`;
  const sorted = [...all].sort((a, b) => key(a).localeCompare(key(b)));
  return { serving: sorted.filter((m) => service(m, asOf).serving), former: sorted.filter((m) => !service(m, asOf).serving) };
}

/** In the form of the other search indexes. */
export const lawmakerIndex = (all: readonly Lawmaker[], asOf: string): IndexRow[] => {
  const { serving, former } = inOrder(all, asOf);
  const row = (m: Lawmaker, group: string): IndexRow => [lawmakerPath(m.id), m.name, `${group === 'former' ? 'Former ' : ''}${group === 'former' ? seatOf(m.terms[0]!).replace(/^./, (c) => c.toLowerCase()) : seatOf(m.terms[0]!)}, ${m.terms[0]!.party}`, '', group, [m.id, m.terms[0]!.state, m.nickname, m.name.includes(m.lastName) ? undefined : m.lastName].filter(Boolean).join(' ')];
  return [...serving.map((m) => row(m, 'serving')), ...former.map((m) => row(m, 'former'))];
};

export function lawmakersPage(site: Site, all: readonly Lawmaker[]): string {
  const { serving, former } = inOrder(all, seatedOn(site.current, site.asOf));
  const states = [...new Set(all.map((m) => m.terms[0]!.state))].sort((a, b) => place(a).localeCompare(place(b)));
  const list = (items: readonly Lawmaker[]): Html => html`<ul class="reclist people" data-people>${items.map((m) => {
    const { term, until } = service(m, seatedOn(site.current, site.asOf));
    return html`<li data-place="${term.state}" data-chamber="${term.chamber}"${term.chamber === 'House' && html` data-district="${String(term.district ?? '')}"`}${m.nickname && html` data-also="${m.nickname}"`}><span class="s">${place(term.state)}</span><a href="${site.base}${lawmakerPath(m.id)}">${m.name}</a><span class="s">${seatOf(term).replace(/ for (?:.*’s (.*)|.*)$/, (_, d?: string) => (d ? `, ${d}` : ''))}. ${term.party}${until && `. Until ${shortDate(until)}`}</span></li>`;
  })}</ul>`;
  const body = html`<div class="k band"><h1>Find your lawmakers</h1><p class="lead">See how they voted and what they introduced. Each state has two senators, and each district has one representative. Your ZIP code usually tells you which one is yours.</p>
<form class="filters" data-lawmakers data-next="${String(congressYears(site.congress).end.slice(0, 4))}" data-house="${FIND_YOURS}" hidden><div><label for="find">ZIP code or name</label><input id="find" type="search" autocomplete="off"></div><div><label for="state">State or territory</label><select id="state"><option value="">All</option>${states.map((s) => html`<option value="${s}">${place(s)}</option>`)}</select></div><div><label for="chamber">Chamber</label><select id="chamber"><option value="">Both</option><option>House</option><option>Senate</option></select></div></form>
<p class="s after" data-count aria-live="polite">${plural(serving.length, 'lawmaker')} in office as of ${longDate(seatedOn(site.current, site.asOf))}.</p>${site.ended && html`<p class="s">The ${ordinal(site.congress + 1)} Congress began on ${longDate(congressYears(site.congress).end)}. Its new members and district lines aren’t here yet.</p>`}
${list(serving)}
${former.length > 0 && html`<section class="gone"><h2>No longer in Congress</h2><p class="lead">They held a seat at some point since ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}.</p>${list(former)}</section>`}<button type="button" class="btn o after" data-everyone hidden>Show everyone since ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}</button>
<p class="s after"><span data-split>If your ZIP code is split between districts, ${out(FIND_YOURS, 'look up your street address', '')} on the House’s site. </span>A seat with nobody listed was empty, or its new holder isn’t in our records yet.</p></div>`;
  return page(site, { title: 'Find your lawmakers | GovData Atlas Congress', description: 'Every senator and representative since 2019, with how they voted and what they introduced.', path: 'lawmakers/', nav: 'Lawmakers', body });
}

/** The way in from the home page. */
export const zipForm = (site: Site): Html =>
  html`<form class="yours" action="${site.base}lawmakers/"><label for="yours">Or see how your own lawmakers voted</label><input id="yours" name="q" inputmode="numeric" autocomplete="postal-code" maxlength="10" placeholder="Your ZIP code" required><button type="submit" class="btn o">Find them</button></form>`;
export const lawmakerDoor = (site: Site, all: readonly Lawmaker[]): Html => {
  const { serving } = inOrder(all, seatedOn(site.current, site.asOf));
  return html`<div><h3>Lawmakers</h3><p class="soft">See how each one voted and what they introduced.</p><dl>${(["House", "Senate"] as const).map((c) => html`<div><dt>in the ${c}</dt><dd>${count(serving.filter((m) => service(m, seatedOn(site.current, site.asOf)).term.chamber === c).length)}</dd></div>`)}</dl><a class="lk" href="${site.base}lawmakers/">All ${plural(serving.length, 'lawmaker')}</a></div>`;
};
