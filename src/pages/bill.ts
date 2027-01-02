import { billLabel, billPath, canBeLaw, committeePath, committeeTally, congressGovUrl, congressYears, decode, hearingPath, listedByFirstName, longDate, nameThen, opening, ordinal, shortDate, outcome, STATES, voteActionLabel, votePath, type Standing } from '../facts.ts';
import { html, safeUrl, type Html } from '../html.ts';
import type { Action, Bill, CommitteeReport, Member, Tie, Vote } from '../model.ts';
import { topicNamed } from '../topics.ts';
import { findingOf, carriedBy, sameTitle, type Related, type View } from '../view.ts';
import { askButton, BAR_KEY, bar, crumb, folded, lawmakerName, listPath, nowrapBills, out, page, plural, rows, staleSummary, steps, summaryLabel, summaryText, topicPath, withLaw, type Site } from './layout.ts';

const PARTY: Record<string, string> = { R: 'Republican', D: 'Democrat', I: 'Independent', L: 'Libertarian', ID: 'Independent' };
export const PARTY_PLURAL: Record<string, string> = { R: 'Republicans', D: 'Democrats', I: 'Independents', L: 'Libertarians', ID: 'Independents' };

export const memberText = (site: Site, view: View, m: Member): Html => {
  const place = [m.party, m.state].filter(Boolean).join('-');
  return html`${lawmakerName(site, view, m)}${place && `, ${place}`}`;
};

function partyCount(members: readonly Member[]): string {
  const counts = new Map<string, number>();
  for (const m of members) counts.set(m.party, (counts.get(m.party) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])
    .map(([party, n]) => `${n} ${(n === 1 ? PARTY : PARTY_PLURAL)[party] ?? 'with no party on record'}`).join(', ');
}

/** Congress.gov lists some steps twice, once from each chamber's own record. */
export function timeline(actions: readonly Action[]): Action[] {
  const plain = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const seen = new Set<string>();
  return [...actions]
    .map((a) => ({ ...a, text: a.text.replace(/^(.{8,80}?): (?=\1)/, '') }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((a) => {
      const key = `${a.date}|${plain(a.text)}`;
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .filter((a, _i, all) => !all.some((b) => b !== a && b.date === a.date && plain(b.text).length > plain(a.text).length && plain(b.text).includes(plain(a.text))));
}

function introducedText(site: Site, view: View, bill: Bill): Html {
  const who = bill.sponsor
    ? html`${lawmakerName(site, view, bill.sponsor)}${PARTY[bill.sponsor.party] && `, ${PARTY[bill.sponsor.party]}`}${bill.sponsor.state && ` of ${STATES[bill.sponsor.state] ?? bill.sponsor.state}`}`
    : html`The sponsor isn’t on record`;
  const n = bill.cosponsors.length;
  return html`${who}${bill.introduced && `, on ${longDate(bill.introduced)}`}. ${n ? `${plural(n, 'other member has', 'other members have')} signed on: ${partyCount(bill.cosponsors)}.` : 'No other member has signed on.'}`;
}

const reportLinks = (reports: readonly CommitteeReport[]): Html => html`${reports.map((r, i) => html`${i > 0 && ', '}${r.url ? out(r.url, r.name, '') : r.name} (${shortDate(r.date)}${!r.url && ', not published yet'})`)}`;

/** What the tables don't hold for this bill, apart from a summary, meetings, lobbying and votes, which the page itself names. "Not on record" never means it doesn't exist. */
export function missing(bill: Bill, standing: Standing): string[] {
  return canBeLaw(bill.id) && !bill.costEstimates.length && !['committee', 'stopped'].includes(standing.group) ? ['A cost estimate from the budget office.'] : [];
}

/** Printings that repeat a text already agreed to. */
const SAME_TEXT = /enrolled|public law|private law|received|referred|calendar/i;

const TIE: Record<Tie, string> = { same: 'Listed as identical. ', within: 'Listed as holding this bill’s text. ', holds: 'Listed as part of this law. On its own: ', other: '' };

const billLink = (site: Site, b: Bill, words = billLabel(b)): Html => html`<a href="${site.base}${billPath(b)}">${words}</a>`;
/** Some bills have no short name, only a long description that starts with "To" or "Providing". */
const named = (site: Site, b: Bill): Html => (/^(?:to|providing|making|a (?:bill|joint resolution)|an act)\b/i.test(b.title)
  ? billLink(site, b)
  : html`${/\bact\b/i.test(b.title) && !/^the /i.test(b.title) && 'the '}${billLink(site, b, `${b.title} (${billLabel(b)})`)}`);
/** What became of this bill's text in another one, without the closing words about what that bill still needs. */
export function carriedText(site: Site, view: View, bill: Bill, by: Related): Html {
  const full = view.standings.get(by.bill.id)!.sentence;
  const then = `${full[0]!.toLowerCase()}${full.slice(1).replace(/(?<![A-Z])\. [A-Z].*$/, '.')}`;
  if (by.tie === 'same') return html`${billLink(site, by.bill)}, listed as identical to this one, got further: ${withLaw(then, by.bill)}`;
  if (by.tie === 'other') return html`${billLink(site, by.bill)} has the same title and got further: ${withLaw(then, by.bill)} The texts may differ.`;
  const alike = sameTitle(by.bill.title, bill.title);
  const law = then.startsWith('it ') ? `${alike ? ' and' : ', which'} ${then.slice(3)}` : `. ${full}`;
  return html`Congress’s research service lists this bill’s text as part of ${alike ? html`${billLink(site, by.bill)}, which has the same title` : named(site, by.bill)}${withLaw(law, by.bill)}`;
}
const plainText = (h: Html): string => decode(h.text.replace(/<[^>]+>/g, ''));

/** "Republicans: 210 yes, 3 no. Democrats: 6 yes, 208 no." */
const partyLine = (view: View, v: Vote): Html | false => {
  const split = view.records.splits?.get(v.id);
  return split !== undefined && html`<p class="s">${split.map((p) => `${p.party === 'Not on record' ? 'Party not on record' : `${p.party}s`}: ${p.yes} yes, ${p.no} no.`).join(' ')}</p>`;
};

/** Link to look up the target federal rule on GovData Atlas Rules for CRA disapproval resolutions. */
export function craRulesUrl(bill: Pick<Bill, 'type' | 'number' | 'title' | 'officialTitle'>): string | undefined {
  if (bill.type !== 'sjres' && bill.type !== 'hjres') return undefined;
  const text = [bill.title, bill.officialTitle].find((t) => t && /congressional disapproval under chapter 8 of title 5/i.test(t));
  if (!text) return undefined;
  const quoted = /[“"]([^“”"]{4,200})[”"]/.exec(text)?.[1];
  const relating = !quoted ? /\brelating to (?:the )?(.+?)\.?\s*$/i.exec(text)?.[1] : undefined;
  const agency = !quoted && !relating ? /\brule submitted by (?:the )?(.+?)(?:\s+(?:on|regarding|concerning)\b|\.?$)/i.exec(text)?.[1] : undefined;
  const query = (quoted ?? relating ?? agency ?? billLabel(bill)).replace(/^[“"\s]+|[”".\s]+$/g, '').slice(0, 160).trim() || billLabel(bill);
  return `https://rules.govdataatlas.com/?q=${encodeURIComponent(query)}`;
}

export const MAX_BILL_COSPONSORS = 18;
export const MAX_RELATED_BILLS = 15;
export const MAX_BILL_ACTIONS = 24;

export function billPage(site: Site, view: View, bill: Bill): string {
  const label = billLabel(bill);
  const standing = view.standings.get(bill.id)!;
  const votes = [...(view.votesOf.get(bill.id) ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);
  const hearings = [...(view.hearingsOf.get(bill.id) ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const calledOff = view.calledOffOf.get(bill.id) ?? [];
  const actions = timeline(bill.actions);
  const tally = committeeTally(bill.actions);
  const reports = bill.reports ?? [];
  const [explained, final] = [false, true].map((last) => reports.filter((r) => r.final === last)) as [CommitteeReport[], CommitteeReport[]];
  const firstExplained = explained.find((r) => r.url);
  const source = congressGovUrl(bill);
  const craUrl = craRulesUrl(bill);
  const stepRow = steps(standing, view.votes);
  const topic = topicNamed(bill.policyArea);
  const billCommittees = view.committees.billCommittees.get(bill.id) ?? [];
  const related = view.relatedOf.get(bill.id) ?? [];
  const carrier = carriedBy(view, bill);
  const second = bill.type.startsWith('h') ? 'Senate' : 'House';
  // The name of a law is its final one, whatever the second chamber called its version.
  const newer = listedByFirstName(bill) && standing.group !== 'law' ? bill.nameIn![second] : undefined;

  // What we have comes first, always in the same order. What we don't have takes one line each, at the end.
  const renamed = bill.earlierName ?? newer;
  const none = [
    !hearings.length && !calledOff.length && ['Committee meetings that list this bill.', 'A committee may still have discussed it under another title.'],
    !bill.lobbying.groups && ['Lobbying filings that name it by number.', ''],
    !votes.length && ['Recorded votes.', bill.actions.some((a) => /\(roll no\.|record vote number/i.test(a.text)) ? 'A step above gives a count, but we don’t have the vote itself.' : standing.group === 'committee' ? '' : 'Congress settles many bills without one.'],
    ...missing(bill, standing).map((what): [string, string] => [what, '']),
  ].filter((x) => x !== false);

  // Near the end of a Congress, a bill that isn't finished has days left, and nothing else on its page says so.
  // One that both chambers agreed to, or may have, can still be signed after that, and the states can take years over an amendment.
  const { end } = congressYears(bill.congress);
  const expires = canBeLaw(bill.id) && ['committee', 'floor', 'one', 'both'].includes(standing.group) && !(standing.label === 'Agreed to by both chambers' || / If the second one changed/.test(standing.sentence)) && Date.parse(end) - Date.parse(view.records.asOf) < 120 * 86_400_000 && `It expires if it isn’t finished by ${longDate(end)}.`;

  const does = bill.summary
    ? html`${summaryText(bill, 700)} <span class="s">From Congress’s research service, for the version “${bill.summary.version || 'on record'}”${bill.summary.date && ` of ${longDate(bill.summary.date)}`}.${!staleSummary(bill) && bill.versions.some((v) => bill.summary!.date && v.date > bill.summary!.date && !SAME_TEXT.test(v.name)) ? ' A later version of the text exists.' : ''}</span>`
    : html`No official summary is on record${!view.records.ended && ' yet'}. ${out(`${source}/text`, 'Read the text', '')}${firstExplained && html`, or ${out(firstExplained.url, 'the committee’s explanation', '')}`}`;

  const shownActions = actions.slice(0, MAX_BILL_ACTIONS);
  const shownCosponsors = bill.cosponsors.slice(0, MAX_BILL_COSPONSORS);
  const shownRelated = related.slice(0, MAX_RELATED_BILLS);
  const body = html`<div class="k ph">${crumb(site, 'Bills', listPath(site, 'bills'), label)}<p class="num">${label}, ${ordinal(bill.congress)} Congress</p><h1>${bill.title}</h1>${rows(bill.earlierName && ['Earlier name', `“${bill.earlierName.name}”, ${bill.earlierName.when}.${bill.replaced ? ' The text has changed since, and may be about something else.' : ''}`],
    newer !== undefined && [`Name in the ${second}’s version`, `“${newer}”. The ${second} passed different text under this number, and Congress.gov still lists the bill by its first name.`], [summaryLabel(bill), does], carrier && [carrier.tie === 'other' ? 'Same title, further along' : carrier.tie === 'same' || sameTitle(carrier.bill.title, bill.title) ? 'Matching bill' : 'Inside another law', html`${carriedText(site, view, bill, carrier)}${carrier.tie !== 'other' && html` <span class="s">The final wording can be quite different.</span>`}`], view.records.ended
    ? ['How it ended', html`${withLaw(standing.sentence, bill)}${canBeLaw(bill.id) && standing.group !== 'law' && html` <span class="s">A bill that isn’t finished ends with its Congress.${!carrier && ' Parts of it can still have passed inside another bill.'}</span>`}`]
    : ['Where it stands', html`${withLaw(standing.sentence, bill)}${expires && html` <span class="s">${expires}</span>`}`], craUrl ? ['Federal rule', html`This resolution challenges a federal agency rule. ${out(craUrl, 'Look up the rule on GovData Atlas Rules', '')}.`] : false, bill.officialTitle ? ['Official title', bill.officialTitle] : false, ['Who introduced it', introducedText(site, view, bill)], bill.policyArea ? ['Topic', topic ? html`<a href="${site.base}${topicPath(site, topic.slug)}">${topic.name}</a>` : bill.policyArea] : false, billCommittees.length > 0 ? [billCommittees.length === 1 ? 'Committee' : 'Committees', html`${billCommittees.map((c, i) => html`${i > 0 && ', '}<a href="${site.base}${committeePath(c.slug)}">${c.fullName}</a>`)}`] : false)}${stepRow}${stepRow.text.includes('<u ') && BAR_KEY}<p class="acts">${askButton(site, 'bill')}</p></div><div class="rule"><div class="k pg bill-pg"><div>${(hearings.length > 0 || calledOff.length > 0) && html`<section><h2>Committee meetings that list it</h2>${hearings.length > 0 && html`<p class="lead">${plural(hearings.length, 'committee meeting lists', 'committee meetings list')} this bill. A meeting can list a bill that nobody spoke about.</p>${folded(hearings, 5, `Show all ${hearings.length} meetings`, (items) => html`<ul class="hr">${items.map((h) => {
  const detail = [h.committees.join(' and '), h.witnesses.length ? plural(h.witnesses.length, 'witness', 'witnesses') : /hearing/i.test(h.type) && 'No witnesses on record'].filter(Boolean).join('. ');
  return html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b>${detail && html`<span class="s">${detail}.</span>`}</div></li>`;
})}</ul>`)}`}${calledOff.length > 0 && html`<p class="s after">${calledOff.length === 1 ? 'A meeting that listed it was' : 'Meetings that listed it were'} called off: ${calledOff.slice(0, 5).map((h, i) => html`${i > 0 && '; '}<a href="${site.base}${hearingPath(h)}">${h.title}</a>, ${shortDate(h.date)}`)}.</p>`}</section>`}${bill.lobbying.groups > 0 && html`<section><h2>Who lobbied on it</h2><p class="lead">${plural(bill.lobbying.groups, 'group')} reported lobbying on this bill.${bill.lobbying.groups > bill.lobbying.list.length ? ` Here are the ${bill.lobbying.list.length} with the most filings.` : ''}${renamed && ` We match filings by the bill’s number, which has covered both “${newer ?? bill.earlierName!.name}” and “${bill.title}”.`}</p>${folded(bill.lobbying.list, 6, `Show ${bill.lobbying.list.length - 6} more groups`, (items) => html`<table class="stk"><thead><tr><th>Group</th><th>Filings</th><th>What its latest filing says</th></tr></thead><tbody>${items.map((l) => {
  const filing = out(l.url, 'Read the filing', 's');
  const profile = l.client ? out(`https://govdataatlas.com/#/search?q=${encodeURIComponent(l.client)}`, 'Profile on Atlas', 's') : undefined;
  return html`<tr><td><span class="t">${l.client}</span></td><td class="nw">${plural(l.filings, 'filing')}</td><td>“<span class="no-words">${opening(l.text, 260)}</span>” ${filing}${profile && html`${filing ? ' · ' : ''}${profile}`}</td></tr>`;
})}</tbody></table>`)}<p class="s after">A filing shows that a group lobbied, and rarely says which side it took.${bill.lobbying.groups > 1 ? ' A group that files under two names counts twice.' : ''} ${renamed ? 'Check a filing’s own words before you cite it.' : 'We match filings by the bill numbers in them. Of 300 we checked, 4 had the wrong number, so open a filing before you cite it.'}</p></section>`}${votes.length > 0 && html`<section><h2>Recorded votes</h2><p class="lead">Some steps pass without a recorded vote, so they aren’t in this list. <a href="${site.base}lawmakers/">Find your own lawmakers</a> to see how they voted.</p><ol class="tl">${votes.map((v) => {
  const detailHref = `${site.base}${votePath(bill.congress, v)}`;
  return html`<li id="vote-${v.id}"><span class="s">${shortDate(v.date)}</span><div><h3><a href="${detailHref}">${nowrapBills(voteActionLabel(v, bill))}</a></h3>${nameThen(bill, v) !== bill.title && html`<p class="s">Then called “${nameThen(bill, v)}”.</p>`}${bar(v)}${partyLine(view, v)}<p class="soft">${v.chamber}. ${outcome(v)}. <span class="s">Official wording: “${v.question}. ${v.result}”</span></p><a class="lk" href="${detailHref}">Full roll call</a>${findingOf(view, v) && html`<a class="lk" href="${site.base}${findingOf(view, v)!.path}">Why this vote stood out</a>`}${out(v.url, 'Official roll call record')}</div><span class="v">${v.yes} to ${v.no}</span></li>`;
})}</ol></section>`}<section><h2>How it got here</h2>${tally && html`<p class="lead">The committee approved it ${tally.yes} to ${tally.no} on ${longDate(tally.date)}.</p>`}${explained.length > 0 && html`<p class="lead">${explained.length > 1 ? 'Committees explain the bill in their written reports' : 'A committee explains the bill in its written report'}: ${reportLinks(explained)}.</p>`}${final.length > 0 && html`<p class="lead">Members from both chambers explain the version they agreed on: ${reportLinks(final)}.</p>`}${shownActions.length ? html`${folded(shownActions, 6, actions.length > shownActions.length ? `Show ${shownActions.length - 6} more steps` : `Show all ${actions.length} steps`, (items) => html`<ol class="tl">${items.map((a) => html`<li><span class="s">${shortDate(a.date)}</span><p class="soft">${withLaw(a.text, bill)}</p></li>`)}</ol>`)}${actions.length > shownActions.length && html`<p class="s after">Showing the newest ${shownActions.length} of ${actions.length.toLocaleString('en-US')} steps. ${out(`${source}/all-actions`, 'See every step on Congress.gov', '')}.</p>`}` : html`<p class="lead">No official steps are on record.</p>`}</section>${none.length > 0 && html`<section><h2>No record of</h2><ul class="plain">${none.map(([what, note]) => html`<li>${what}${note && html` <span class="s">${note}</span>`}</li>`)}</ul></section>`}</div><aside class="side">${shownCosponsors.length > 0 && html`<div class="box"><h2>Who signed on</h2>${folded(shownCosponsors, 12, bill.cosponsors.length > shownCosponsors.length ? `Show ${shownCosponsors.length - 12} more` : `Show all ${bill.cosponsors.length}`, (items) => html`<ul class="names">${items.map((m) => html`<li>${memberText(site, view, m)}</li>`)}</ul>`)}${bill.cosponsors.length > shownCosponsors.length && html`<p class="s">Showing ${shownCosponsors.length} of ${bill.cosponsors.length.toLocaleString('en-US')}. ${out(`${source}/cosponsors`, 'See all on Congress.gov', '')}.</p>`}</div>`}${shownRelated.length > 0 && html`<div class="box"><h2>Related bills</h2>${folded(shownRelated, 5, related.length > shownRelated.length ? `Show ${shownRelated.length - 5} more` : `Show all ${related.length}`, (items) => html`<ul>${items.map((r) => html`<li><span class="nw">${billLink(site, r.bill)}</span> ${r.bill.title}<br><span class="s">${TIE[r.tie]}${view.standings.get(r.bill.id)!.label}.</span></li>`)}</ul>`)}${related.length > shownRelated.length && html`<p class="s">Showing ${shownRelated.length} of ${related.length.toLocaleString('en-US')}. ${out(`${source}/related-bills`, 'See all on Congress.gov', '')}.</p>`}<p class="s">From Congress’s own record.${related.some((r) => r.tie === 'same') && ' Bills listed as identical can change later.'}</p></div>`}${bill.costEstimates.length > 0 && html`<div class="box"><h2>Cost estimates</h2>${folded(bill.costEstimates, 4, `Show all ${bill.costEstimates.length}`, (items) => html`<ul>${items.map((c) => html`<li>${safeUrl(c.url) ? out(c.url, c.title, '') : c.title}${c.date && `, ${shortDate(c.date)}`}</li>`)}</ul>`)}</div>`}${bill.research && html`<div class="box"><h2>Research reports that discuss it</h2>${folded(bill.research, 4, `Show all ${bill.research.length}`, (items) => html`<ul>${items.map((r) => html`<li>${out(r.url, r.title, '')}, ${shortDate(r.date)}</li>`)}</ul>`)}<p class="s">By Congress’s research service, which takes no side. A report can have been updated since the date shown.</p></div>`}<div class="box"><h2>Go to the source</h2><p>${bill.law?.url && html`${out(bill.law.url, bill.law.published ? `Text of Public Law ${bill.law.number}` : 'Final text, as sent to the president')}<br>${!bill.law.published && html`<span class="s">Public Law ${bill.law.number} isn’t published yet.</span><br>`}`}${out(source, 'Bill record, Congress.gov', 'lk official')}<br>${out(`${source}/text`, 'Every version of the text')}</p>${bill.versions.length > 0 && html`<ul>${bill.versions.map((v) => html`<li>${safeUrl(v.url) ? out(v.url, v.name, '') : v.name}${v.date && `, ${shortDate(v.date)}`}</li>`)}</ul>`}</div></aside></div></div>`;

  return page(site, { title: `${bill.title} (${label}, ${ordinal(bill.congress)} Congress)`, description: `${label}, ${ordinal(bill.congress)} Congress: ${carrier ? `${plainText(carriedText(site, view, bill, carrier))} ` : ''}${standing.sentence}`, path: `bills/${bill.congress}/${bill.type}${bill.number}/`, nav: 'Bills', body });
}
