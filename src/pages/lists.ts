/** The pages that list every bill, meeting and vote. The first rows are in the page, and the script loads the rest. */
import { billLabel, billPath, hearingPath, ordinal, outcome, shortDate, wasHeld, yearsOf, type Standing } from '../facts.ts';
import { html, type Html } from '../html.ts';
import type { View } from '../view.ts';
import { congressLinks, listPath, nowrapBills, page, plural, type Site } from './layout.ts';
import { VOTE_HEAD, voteRows, voteTitle } from './home.ts';

/** One line of the search index: path, title, detail, date, group, extra words to match. */
export type IndexRow = [path: string, title: string, detail: string, date: string, group: string, words: string];

export const billGroups = (ended: boolean): [Standing['group'], string][] => [
  ['law', 'Law'], ['president', ended ? 'Sent to the president' : 'With the president'], ['both', 'Passed both chambers'], ['one', 'Passed one chamber'],
  ['floor', 'Out of committee'], ['stopped', 'Failed or vetoed'], ['committee', ended ? 'Never left committee' : 'In committee'],
];

export function billIndex(view: View): IndexRow[] {
  return view.records.bills
    .map((b): IndexRow => {
      const s = view.standings.get(b.id)!;
      return [billPath(b), b.title, `${s.label}. ${billLabel(b)}`, s.since, s.group, [`${b.type}${b.number}`, b.sponsor?.name, b.policyArea, ...(b.shortTitles ?? []).filter((t) => t !== b.title)].filter(Boolean).join(' ')];
    })
    .sort((a, b) => b[3].localeCompare(a[3]) || a[0].localeCompare(b[0]));
}

export function hearingIndex(view: View): IndexRow[] {
  return view.records.hearings
    .map((h): IndexRow => [hearingPath(h), h.title, [wasHeld(h) ? '' : h.status, h.committees.join(' and '), h.witnesses.length ? plural(h.witnesses.length, 'witness', 'witnesses') : ''].filter(Boolean).join('. '), h.date, h.type, h.witnesses.map((w) => [w.name, w.organization].filter(Boolean).join(', ')).join(' | ')])
    .sort((a, b) => b[3].localeCompare(a[3]) || a[0].localeCompare(b[0]));
}

/** A vote on a bill opens the bill's page. Any other vote opens its row in the list. */
export function voteIndex(site: Site, view: View): IndexRow[] {
  return [...view.records.votes]
    .sort((a, b) => b.date.localeCompare(a.date) || a.chamber.localeCompare(b.chamber) || b.number - a.number)
    .map((v): IndexRow => {
      const bill = v.billId ? view.bills.get(v.billId) : undefined;
      return [`${bill ? billPath(bill) : listPath(site, 'votes')}#vote-${v.id}`, voteTitle(view, v), `${v.chamber} vote, ${v.yes} to ${v.no}. ${outcome(v)}`, v.date, v.chamber, `${v.question} ${v.chamber} vote ${v.number}`];
    });
}

const FIRST = 50;
export const named = (site: Site): string => (site.congress === site.current ? 'this Congress' : `the ${ordinal(site.congress)} Congress`);
const recordRows = (site: Site, index: readonly IndexRow[]): Html =>
  html`${index.slice(0, FIRST).map(([path, title, detail, date]) => html`<li><span class="s">${date && shortDate(date)}</span><a href="${site.base}${path}">${title}</a><span class="s">${nowrapBills(detail)}</span></li>`)}`;

function listPage(site: Site, info: { kind: 'bills' | 'hearings'; nav: 'Bills' | 'Hearings'; title: string; lead: string; note?: string; label: string; groupLabel: string; groups: [string, string][]; index: IndexRow[] }): string {
  const body = html`<div class="k band"><h1>${info.title}</h1><p class="lead">${info.lead}</p>${congressLinks(site, info.kind)}
<form class="filters" data-list="${info.kind}" data-congress="${site.congress}"><div><label for="find">${info.label}</label><input id="find" type="search" autocomplete="off"></div><div><label for="group">${info.groupLabel}</label><select id="group"><option value="">All</option>${info.groups.map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></div></form>
<p class="s" data-count aria-live="polite">${info.index.length ? `${info.index.length.toLocaleString('en-US')} on record. The newest ${Math.min(FIRST, info.index.length)} are shown.` : 'Nothing is on record yet.'}</p>${info.note && html`<p class="s">${info.note}</p>`}
<ul class="reclist" data-rows>${recordRows(site, info.index)}</ul><button type="button" class="btn o after" data-next hidden>Show more</button></div>`;
  // A search result shows neither the year nor the row of Congresses.
  return page(site, { title: `${info.title.replace(/this Congress$/, `the ${ordinal(site.congress)} Congress`)} | GovData Atlas Congress`, description: info.lead, path: listPath(site, info.kind), nav: info.nav, body });
}

export const billsPage = (site: Site, index: IndexRow[]): string => listPage(site, {
  kind: 'bills', nav: 'Bills', title: `Every bill in ${named(site)}`,
  lead: `See ${site.ended ? 'how far each one got' : 'where each one stands'}, how it was voted on and who lobbied on it.`,
  note: `Newest step first. The date is when the bill reached ${site.ended ? 'its furthest point' : 'where it stands now'}.`,
  label: 'Title, number, sponsor or topic', groupLabel: site.ended ? 'How far it got' : 'Where it stands', groups: billGroups(site.ended), index,
});

export function hearingsPage(site: Site, index: IndexRow[]): string {
  const types = [...new Set(index.map((r) => r[4]).filter(Boolean))].sort();
  return listPage(site, {
    kind: 'hearings', nav: 'Hearings', title: `Every committee meeting in ${named(site)}`, lead: `Search by title, committee, witness or the witness’s group. Meetings that were postponed or called off are included and marked.${site.congress === 116 ? ' Senate meetings are on record from June 2019.' : ''}`,
    label: 'Title, committee, witness or group', groupLabel: 'Kind of meeting', groups: types.map((t) => [t, t]), index,
  });
}

export function votesPage(site: Site, view: View): string {
  const votes = [...view.records.votes].sort((a, b) => b.date.localeCompare(a.date) || a.chamber.localeCompare(b.chamber) || b.number - a.number);
  const body = html`<div class="k band"><div class="top"><div><h1>Every recorded vote in ${named(site)}</h1><p class="lead">House and Senate votes, newest first, with links to the official records. Some bills pass without a recorded vote, so they aren’t in this list. Attendance calls and the election of the Speaker aren’t either.</p>${congressLinks(site, 'votes')}
<form class="filters"><div><label for="find">Bill, nominee or question</label><input id="find" type="search" autocomplete="off" placeholder="H.R. 1, nominee or veto" data-find="allvotes"></div></form><p class="s" data-found aria-live="polite"></p></div><div class="pills" role="group" aria-label="Show" data-filter="allvotes">${['All', 'House', 'Senate', 'Failed'].map((k, i) => html`<button type="button" aria-pressed="${i ? 'false' : 'true'}" data-show="${k}">${k}</button>`)}</div></div>
<table class="stk votes" id="allvotes" data-page="50">${VOTE_HEAD}<tbody>${voteRows(site, view, votes, true)}</tbody></table>${!votes.length && html`<p class="lead">We have no recorded votes from this Congress${!site.ended && ' yet'}.</p>`}<button type="button" class="btn o after" data-more="allvotes" hidden>Show more votes</button></div>`;
  return page(site, { title: `Every recorded vote in the ${ordinal(site.congress)} Congress | GovData Atlas Congress`, description: `House and Senate votes in the ${ordinal(site.congress)} Congress, with the count and links to the official records.`, path: listPath(site, 'votes'), nav: 'Votes', body });
}

/** The client also accepts ?congress=. Form submissions keep the original ?in= links. */
export function searchPage(site: Site): string {
  const body = html`<div class="k band"><h1>Search</h1><form role="search" class="srch" action="${site.base}search/" data-search="all" data-congress="${site.current}"><label class="hide" for="q">Search lawmakers, bills, hearings, witnesses and votes</label><input id="q" name="q" type="search" autocomplete="off" placeholder="Bill, person, committee or topic"><button type="submit" class="btn">Search</button>${site.congresses.length > 1 && html`<p class="scope"><label for="in">Look in</label> <select id="in" name="in">${site.congresses.map((c) => html`<option value="${c}">${ordinal(c)} Congress, ${yearsOf(c)}</option>`)}<option value="all">All Congresses since ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}</option></select></p>`}</form><div data-hits role="status"></div><noscript><p class="lead">Search needs JavaScript. The bill, hearing and vote lists work without it.</p></noscript></div>`;
  return page(site, { title: 'Search | GovData Atlas Congress', description: 'Search lawmakers, bills, hearings, witnesses and votes.', path: 'search/', body });
}

export function notFoundPage(site: Site): string {
  const body = html`<div class="k band"><h1>That page isn’t here</h1><p class="lead">The address may be mistyped, or the record may be from before ${yearsOf(site.congresses.at(-1)!).slice(0, 4)}, where this site starts.</p><p class="acts"><a class="btn" href="${site.base}search/">Search</a><a class="lk" href="${site.base}">Go to the home page</a></p></div>`;
  return page(site, { title: 'Page not found | GovData Atlas Congress', description: 'Page not found.', path: '404.html', body });
}
