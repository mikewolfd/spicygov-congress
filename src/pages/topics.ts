/** A page for each topic: what moved, which meetings list it, how members voted and who lobbied. */
import { billLabel, billPath, hearingPath, ordinal, shortDate, yearsOf } from '../facts.ts';
import { html, raw, type Html } from '../html.ts';
import type { Bill } from '../model.ts';
import { slugOf, TOPICS, type TopicFacts, type TopicMeeting } from '../topics.ts';
import type { View } from '../view.ts';
import { VOTE_HEAD, voteRows } from './home.ts';
import { crumb, folded, listPath, nowrapBills, page, plural, topicPath, withLaw, type Site } from './layout.ts';
import { billGroups, named, type IndexRow } from './lists.ts';

const count = (n: number): string => n.toLocaleString('en-US');
/** The most of any one list a page holds. The search below it reaches every bill. */
const MOST = 40;
const FIRST = 20;

/** The rows of the bill index that belong to one topic, still newest first. */
export function indexOfTopic(facts: TopicFacts, bills: readonly IndexRow[]): IndexRow[] {
  const own = new Set(facts.bills.map(billPath));
  return bills.filter((row) => own.has(row[0]));
}

const billLink = (site: Site, b: Bill): Html => html`<a href="${site.base}${billPath(b)}">${b.title}</a>`;

function movedList(site: Site, view: View, facts: TopicFacts): Html {
  const shown = facts.moved.slice(0, MOST);
  return html`<section><h2>What moved</h2>${shown.length
    ? html`<p class="lead">Bills and joint resolutions that passed, failed or were set aside in a full chamber, or reached the president, newest first.${facts.moved.length > MOST ? ` The latest ${MOST} of ${count(facts.moved.length)} are here.` : ''}</p>
${folded(shown, 8, `Show ${shown.length - 8} more`, (items) => html`<ol class="tl">${items.map((b) => {
      const s = view.standings.get(b.id)!;
      return html`<li><span class="s">${shortDate(s.since)}</span><div><h3>${billLink(site, b)}</h3><p class="soft">${withLaw(s.sentence, b)}</p></div><span class="num">${billLabel(b)}</span></li>`;
    })}</ol>`)}`
    : html`<p class="lead">No bill on this topic is on record as passing or failing in the full House or Senate${!site.ended && ' yet'}.</p>`}</section>`;
}

const meetingRows = (site: Site, items: readonly TopicMeeting[]): Html => html`<ul class="hr">${items.map(({ hearing: h, own, all }) =>
  html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b><span class="s">${[
    h.committees.join(' and '), plural(h.witnesses.length, 'witness', 'witnesses'),
    all > own ? `${count(own)} of the ${count(all)} bills it lists ${own === 1 ? 'is' : 'are'} on this topic` : `Lists ${plural(own, 'bill')}`,
  ].filter(Boolean).join('. ')}.</span></div></li>`)}</ul>`;

function heard(site: Site, { meetings }: TopicFacts): Html {
  const spoke = meetings.filter((m) => m.hearing.witnesses.length > 0);
  const shown = spoke.slice(0, MOST);
  return html`<section><h2>Committee meetings that list these bills</h2>${meetings.length
    ? html`<p class="lead">${plural(meetings.length, 'committee meeting')} ${meetings.length === 1 ? 'lists' : 'list'} a bill on this topic. ${!spoke.length ? 'None has witnesses on record.' : spoke.length > MOST ? `The latest ${MOST} of the ${count(spoke.length)} with witnesses on record are here.` : spoke.length === meetings.length ? '' : `Here ${spoke.length === 1 ? 'is the one' : `are the ${count(spoke.length)}`} with witnesses on record.`}</p>
${shown.length > 0 && folded(shown, 6, `Show ${shown.length - 6} more`, (items) => meetingRows(site, items))}`
    : html`<p class="lead">No committee meeting in ${named(site)} lists a bill on this topic.</p>`}
<p class="s after">Only meetings that list a bill can be counted here, and many hearings list none. <a href="${site.base}${listPath(site, 'hearings')}">Search hearings by title</a>.</p></section>`;
}

function votesList(site: Site, view: View, { votes }: TopicFacts): Html | false {
  const shown = votes.slice(0, MOST);
  return votes.length > 0 && html`<section><h2>Recorded votes</h2><p class="lead">${plural(votes.length, 'vote')} on these bills, amendments and debate rules included.${votes.length > MOST ? ` The latest ${MOST} are here.` : ''} Some bills pass without a recorded vote.</p>
${folded(shown, 6, `Show ${shown.length - 6} more`, (items) => html`<table class="stk votes">${VOTE_HEAD}<tbody>${voteRows(site, view, items)}</tbody></table>`)}</section>`;
}

function lobbied(site: Site, { lobbied: bills }: TopicFacts): Html {
  return html`<section><h2>What was lobbied on most</h2>${bills.length
    ? html`<p class="lead">Lobbying filings name ${plural(bills.length, 'bill')} on this topic. These drew the most groups. A filing shows that a group lobbied, and rarely says which side it took.</p>
<table class="stk"><thead><tr><th>Bill</th><th>Groups</th><th>The most filings came from</th></tr></thead><tbody>${bills.slice(0, 8).map((b) => html`<tr><td><a class="t" href="${site.base}${billPath(b)}">${b.title}</a> <span class="num">${billLabel(b)}</span>${b.earlierName && html`<span class="s ask">Earlier name: ${b.earlierName.name}</span>`}</td><td class="nw">${plural(b.lobbying.groups, 'group')}</td><td>${b.lobbying.list.slice(0, 3).map((l) => l.client).join('; ')}</td></tr>`)}</tbody></table>
<p class="s after">Bill numbers are read from each filing’s own words, and a few are matched wrongly. A bill’s page links to its filings.</p>`
    : html`<p class="lead">We matched no lobbying filing to a bill on this topic.</p>`}</section>`;
}

const figures = (...pairs: [string, number][]): Html => html`<dl class="figs">${pairs.map(([label, n]) => html`<div><dt>${label}</dt><dd>${count(n)}</dd></div>`)}</dl>`;

export function topicPage(site: Site, view: View, facts: TopicFacts, index: readonly IndexRow[]): string {
  const { topic } = facts;
  const bills = facts.bills.length;
  const body = html`<div class="k ph">${crumb(site, 'Topics', 'topics/', topic.name)}
<p class="num">Topic, ${ordinal(site.congress)} Congress</p><h1>${topic.name}</h1><p class="lead">${topic.covers}</p>
${site.congresses.length > 1 && html`<nav class="pills congs" aria-label="Congress">${site.congresses.map((c) => html`<a href="${site.base}${topicPath(site, topic.slug, c)}"${c === site.congress ? raw(' aria-current="page"') : ''}>${ordinal(c)}, ${yearsOf(c)}</a>`)}</nav>`}
${figures(['bills and resolutions', bills], ['passed the House', facts.passedHouse], ['passed the Senate', facts.passedSenate], ['became law', facts.laws])}
<p class="s">Passage counts are bills and joint resolutions.</p></div>
<div class="rule"><div class="k pg"><div>
${bills > 0 && html`${movedList(site, view, facts)}
${heard(site, facts)}
${votesList(site, view, facts)}
${lobbied(site, facts)}`}
<section id="bills"><h2>Every bill on this topic</h2>${bills
    ? html`<form class="filters" data-list="topics/${topic.slug}" data-congress="${site.congress}"><div><label for="find">Title, number or sponsor</label><input id="find" type="search" autocomplete="off"></div><div><label for="group">${site.ended ? 'How far it got' : 'Where it stands'}</label><select id="group"><option value="">All</option>${billGroups(site.ended).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></div></form>
<p class="s" data-count aria-live="polite">${count(bills)} on record. The newest ${Math.min(FIRST, bills)} are shown.</p>
<ul class="reclist" data-rows>${index.slice(0, FIRST).map(([path, title, detail, date]) => html`<li><span class="s">${date && shortDate(date)}</span><a href="${site.base}${path}">${title}</a><span class="s">${nowrapBills(detail)}</span></li>`)}</ul><button type="button" class="btn o after" data-next hidden>Show more</button>`
    : html`<p class="lead">No bill in ${named(site)} has this topic${!site.ended && ' yet'}. A hearing can still be about it. <a href="${site.base}${listPath(site, 'hearings')}">Search hearings by title</a>.</p>`}</section>
</div><aside class="side">
${topic.elsewhere.length > 0 && html`<div class="box"><h2>Filed under another topic</h2><ul>${topic.elsewhere.map(([subject, name]) => html`<li>${subject}: <a href="${site.base}${topicPath(site, slugOf(name))}">${name}</a></li>`)}</ul></div>`}
<div class="box d"><h2>How a bill gets its topic</h2><p>Congress’s research service gives each bill one main topic from a list of ${TOPICS.length}. A bill that touches several still has only one.</p><p><a class="lk" href="${site.base}topics/">All ${TOPICS.length} topics</a></p></div>
</aside></div></div>`;
  const when = `${ordinal(site.congress)} Congress`;
  return page(site, {
    title: `${topic.name} in the ${when}`, path: topicPath(site, topic.slug), nav: 'Topics', body,
    description: !bills ? `${topic.covers} No bill in the ${when} has this topic${site.ended ? '' : ' yet'}.` : `${topic.covers} ${plural(bills, 'bill or resolution', 'bills and resolutions')} in the ${when}, and ${plural(facts.laws, 'law')}: which bills moved, which hearings list them, how members voted and who lobbied.`,
  });
}

const leader = (topics: readonly TopicFacts[], n: (t: TopicFacts) => number): TopicFacts | undefined => {
  const [first, second] = [...topics].sort((a, b) => n(b) - n(a));
  return first && n(first) > (second ? n(second) : 0) ? first : undefined;
};

export function topicsPage(site: Site, view: View, topics: readonly TopicFacts[]): string {
  const [most, laws] = [leader(topics, (t) => t.bills.length), leader(topics, (t) => t.laws)];
  const without = view.records.bills.length - topics.reduce((n, t) => n + t.bills.length, 0);
  const link = (slug: string, name: string): Html => html`<a href="${site.base}${topicPath(site, slug)}">${name}</a>`;
  // "Taxes: Taxation" would tell nobody anything.
  const subjects = TOPICS.flatMap((t) => t.elsewhere).filter(([subject, name]) => subject.slice(0, 3) !== name.slice(0, 3)).sort((a, b) => a[0].localeCompare(b[0]));
  const body = html`<div class="k band"><h1>What do you want to follow?</h1><p class="lead">Pick a topic to see which bills moved, which hearings list them, how members voted and what was lobbied on.</p>
${most && html`<p class="lead">${link(most.topic.slug, most.topic.name)} has the most bills in ${named(site)}, ${count(most.bills.length)}.${laws && html` ${laws === most ? 'It also' : link(laws.topic.slug, laws.topic.name)} has the most that became law, ${count(laws.laws)}.`}</p>`}
<ul class="cards">${topics.map((t) => html`<li><h2>${link(t.topic.slug, t.topic.name)}</h2><p class="soft">${t.topic.covers}</p><p class="s">${t.bills.length ? `${plural(t.bills.length, 'bill')}. ${t.laws ? count(t.laws) : 'None'} became law` : 'No bills'}.</p></li>`)}</ul>
<p class="s after">Congress’s research service gives each bill one main topic from this list. ${without > 0 ? `${plural(without, 'bill')} in ${named(site)} ${without === 1 ? 'has' : 'have'} none on record. ` : ''}Counts include resolutions. Of those, only joint ones can become law.</p></div>
<section class="sunk"><div class="k band"><h2>Not where you expected?</h2><p class="lead">Congress files some subjects in places that can surprise you.</p><ul class="names after">${subjects.map(([subject, name]) => html`<li>${subject}: ${link(slugOf(name), name)}</li>`)}</ul></div></section>`;
  return page(site, { title: 'Topics | GovData Atlas Congress', description: 'Follow housing, health, taxes and 29 other topics through Congress: which bills moved, which hearings list them, how members voted and who lobbied.', path: 'topics/', nav: 'Topics', body });
}

/** Everyday names for topics many people come for. */
const PICKS: [label: string, name: string][] = [
  ['Health', 'Health'], ['Housing', 'Housing and Community Development'], ['Immigration', 'Immigration'], ['Taxes', 'Taxation'], ['Education', 'Education'], ['Energy', 'Energy'], ['Jobs', 'Labor and Employment'],
];
export const topicPicks = (site: Site): Html => html`<nav class="pills picks" aria-label="Topics"><span class="s">Or pick a topic</span>${PICKS.map(([label, name]) => html`<a href="${site.base}${topicPath(site, slugOf(name))}">${label}</a>`)}<a href="${site.base}topics/">All ${TOPICS.length}</a></nav>`;
