/** One page for each finding, and the list of them. */
import { billLabel, billPath, congressGovUrl, didPass, hearingPath, longDate, nameThen, ordinal, outcome, shortDate, tieBroken, voteQuestion } from '../facts.ts';
import { brokeAway, checksOf, CLOSE, KINDS, nomineeOf, partySplit, switchesToFlip, type Check, type Finding, type FindingKind } from '../findings.ts';
import { html, type Html } from '../html.ts';
import type { Ballot, Bill, Vote } from '../model.ts';
import type { View } from '../view.ts';
import { memberText, PARTY_PLURAL, timeline } from './bill.ts';
import { bar, congressLinks, crumb, folded, listPath, out, page, plural, rows, summaryLabel, summaryOf, withLaw, type Site } from './layout.ts';

const VERDICT: Record<Check['verdict'], string> = { agrees: 'Agrees', differs: 'Differs', none: 'No data' };
const partyName = (party: string): string => PARTY_PLURAL[party] ?? 'No party on record';
const voteName = (v: Vote): string => `${v.chamber} vote ${v.number}`;

function voteSection(site: Site, view: View, v: Vote, ballots: readonly Ballot[], several: boolean): Html {
  const away = brokeAway(ballots);
  return html`<section><h2>${several ? `How the ${v.chamber} voted` : 'How they voted'}</h2><p class="lead">${longDate(v.date)}. The question: ${voteQuestion(v).toLowerCase().replace('senate', 'Senate').replace('house', 'House')}. ${outcome(v)}, ${v.yes} to ${v.no}.</p>
${bar(v)}${!tieBroken(v) && html`<p class="s">Green is yes, gray is no, and the gold line marks the votes needed.</p>`}${ballots.length > 0 && html`<table class="stk"><thead><tr><th>Party</th><th>Yes</th><th>No</th><th>Did not vote yes or no</th></tr></thead><tbody>${partySplit(ballots).map((p) => html`<tr><td><span class="t">${partyName(p.party)}</span></td><td>${p.yes}<span class="only"> yes</span></td><td>${p.no}<span class="only"> no</span></td><td>${p.absent}<span class="only"> did not vote yes or no</span></td></tr>`)}</tbody></table>
${away.length > 0 && html`<h3 class="after">${away.length === 1 ? 'One member' : `${away.length} members`} voted against most of their own party</h3>${folded(away, 12, `Show all ${away.length}`, (items) => html`<ul class="names after">${items.map((b) => html`<li>${memberText(site, view, b.member)}: ${b.cast}</li>`)}</ul>`)}`}`}
${!ballots.length && html`<p class="s after">Our tables don’t list how each member voted.${v.url && ' The official record does.'}</p>`}<p class="acts">${out(v.url, `Official record, ${voteName(v)}`)}</p></section>`;
}

function certainty(view: View, f: Finding, bill?: Bill): Html {
  const checks = f.votes.flatMap((v) => checksOf(v, view.records.ballots.get(v.id) ?? [], bill).map((c) => ({ ...c, source: f.votes.length > 1 ? `${v.chamber}. ${c.source}` : c.source })));
  const standing = bill && view.standings.get(bill.id);
  if (f.kind === 'veto' && standing) checks.push(standing.law
    ? { source: 'The law itself', verdict: 'agrees', text: `It is on record as ${standing.law}.` }
    : { source: 'The law itself', verdict: 'none', text: 'No law number is on record yet.' });
  const n = (verdict: Check['verdict']): number => checks.filter((c) => c.verdict === verdict).length;
  const [agree, differ, none] = [n('agrees'), n('differs'), n('none')];
  // A row of gaps would read as doubt about a result that the official record states.
  if (!agree && !differ) return html`<section><h2>How sure are we?</h2><p class="lead">The ${f.votes.at(-1)!.chamber}’s own vote record gives this result. We have no second record of the count.</p></section>`;
  const list = html`<ul class="checks">${checks.map((c) => html`<li><b class="v ${c.verdict}">${VERDICT[c.verdict]}</b><div><h3>${c.source}</h3><p class="soft">${bill ? withLaw(c.text, bill) : c.text}</p></div></li>`)}</ul>`;
  // When nothing disagrees, one line says what was compared, and the list is there for whoever wants it.
  if (!differ) {
    const all = (source: string): boolean => checks.filter((c) => c.source.endsWith(source)).length === f.votes.length && checks.every((c) => !c.source.endsWith(source) || c.verdict === 'agrees');
    const [names, history, rule] = [all('Each member’s own vote'), all('The bill’s history on Congress.gov'), all('The rule for passing')];
    const line = names ? `The members’ names add up to the official count${history ? ', and Congress.gov agrees' : ''}.` : history ? `Congress.gov ${f.votes.some(tieBroken) ? 'agrees, with the vice president’s vote added' : 'gives the same count'}.` : rule ? 'The result fits the count and the rule for passing.' : agree === 1 ? 'The one check we could run agrees.' : `All ${agree} checks we could run agree.`;
    return html`<section><h2>How sure are we?</h2><p class="lead">${line}</p><details class="more"><summary>See each check</summary>${list}</details></section>`;
  }
  return html`<section><h2>How sure are we?</h2><p class="lead">One record can hold a mistake, so we check it where we can. ${agree > 0 && `${plural(agree, 'check')} ${agree === 1 ? 'agrees' : 'agree'}. `}${agree ? differ : plural(differ, 'check')} ${differ === 1 ? 'differs' : 'differ'}, so open the official record before you cite this.${none ? ` ${['', 'One', 'Two', 'Three', 'Four'][none] ?? none} had nothing to compare.` : ''}</p>
${list}</section>`;
}

/** What the records can't settle. Each line names a real gap for this finding. */
function unknowns(view: View, f: Finding, bill?: Bill): string[] {
  const last = f.votes.at(-1)!;
  const ballots = view.records.ballots.get(last.id) ?? [];
  const absent = ballots.filter((b) => b.cast === 'absent').length;
  const flip = switchesToFlip(last);
  return [
    'Why anyone voted the way they did. A vote shows what a member did, not the reason.',
    f.kind === 'short' && 'Whether it would pass under a rule that needs only a majority. Members can vote differently when the rule changes.',
    !bill && `Whether a second record gives the same count. These checks use only the ${last.chamber}’s own.`,
    f.kind === 'close' && flip !== undefined && absent >= flip && `Whether the ${plural(absent, 'member')} who didn’t vote yes or no would have changed the result.`,
    bill && (!bill.summary || (nameThen(bill, last) !== bill.title && bill.summary.date > last.date)) && `What the bill ${bill.summary ? 'said at the time' : 'does'}. We have no official summary of ${bill.summary ? 'that text' : 'it'}.`,
  ].filter((t) => typeof t === 'string');
}

/** Later votes on the same nominee. The Senate can vote again. */
const laterVotes = (view: View, f: Finding): Vote[] => {
  const name = nomineeOf(f.votes[0]!);
  return f.kind === 'rejected' && name ? view.records.votes.filter((v) => /nomination/i.test(v.question) && nomineeOf(v) === name && v.id !== f.votes[0]!.id && (v.date > f.date || (v.date === f.date && v.number > f.votes[0]!.number)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number) : [];
};

function since(view: View, f: Finding, bill?: Bill): Html {
  if (!bill) {
    const later = laterVotes(view, f);
    return html`<section><h2>What happened next</h2>${later.length
      ? html`<ol class="tl">${later.map((v) => html`<li><span class="s">${shortDate(v.date)}</span><div><h3>${voteQuestion(v)}</h3><p class="soft">${outcome(v)}. ${out(v.url, 'Vote record', 's')}</p></div><span class="v">${v.yes} to ${v.no}</span></li>`)}</ol>`
      : html`<p class="lead">No later vote ${f.kind === 'rejected' ? 'on this nominee ' : ''}is on record. ${f.kind === 'rejected' && 'The Senate can vote again, and the president can name someone else.'}</p>`}</section>`;
  }
  const actions = timeline(bill.actions).filter((a) => a.date > f.date).reverse();
  const standing = view.standings.get(bill.id)!;
  // After a vote that failed, and until something else happens, where the bill stands is only this vote again.
  const news = actions.length > 0 || standing.since > f.date || didPass(f.votes.at(-1)!);
  return html`<section><h2>What happened next</h2>${news && html`<p class="lead">${withLaw(standing.sentence, bill)}</p>`}${actions.length
    ? folded(actions, 6, `Show all ${actions.length} later steps`, (items) => html`<ol class="tl">${items.map((a) => html`<li><span class="s">${shortDate(a.date)}</span><p class="soft">${withLaw(a.text, bill)}</p></li>`)}</ol>`)
    : standing.group !== 'law' && html`<p class="s after">No later step is on record.</p>`}</section>`;
}

function rarity(view: View, f: Finding): string {
  const all = view.findings.filter((x) => x.kind === f.kind).length;
  const span = view.records.ended ? `In the ${ordinal(view.records.congress)} Congress` : 'So far in this Congress';
  if (f.kind === 'veto') return `${span}, ${all === 1 ? 'one veto was' : `${all} vetoes were`} overridden.`;
  if (f.kind === 'rejected') return `${span}, the Senate voted down ${all === 1 ? 'one nominee' : `${all} nominees`}.`;
  if (f.kind === 'short') return `${span}, ${all === 1 ? 'one vote' : `${all} votes`} on passing a measure failed with a majority in favor.`;
  return `${span}, ${all === 1 ? 'one vote' : `${all} votes`} on passing a bill came within ${CLOSE} members of going the other way.`;
}

export function findingPage(site: Site, view: View, f: Finding): string {
  const bill = f.billId ? view.bills.get(f.billId) : undefined;
  const last = f.votes.at(-1)!;
  const hearings = [...(bill ? view.hearingsOf.get(bill.id) ?? [] : [])].filter((h) => h.date < f.votes[0]!.date).sort((a, b) => b.date.localeCompare(a.date));
  const sameBill = view.findings.filter((x) => x !== f && bill && x.billId === bill.id);
  const others = [...sameBill, ...view.findings.filter((x) => x !== f && x.kind === f.kind && !sameBill.includes(x))].slice(0, 4);
  const then = bill && nameThen(bill, last);
  const renamed = then !== bill?.title && then;
  const lead = html`<span class="nw">${f.figure}</span> ${f.text}`;

  const body = html`<div class="k ph w">${crumb(site, 'Votes that stood out', listPath(site, 'findings'), shortDate(f.date))}
<p class="num">${KINDS[f.kind].name}, ${longDate(f.date)}</p><h1>${f.title}</h1>
${rows(
    ['What happened', f.kind === 'rejected' ? `Rejected, ${f.figure}` : lead],
    f.kind === 'rejected' && ['The nominee', f.text],
    bill && ['The bill', html`<a href="${site.base}${billPath(bill)}">${bill.title}, ${billLabel(bill)}</a>${renamed && html`. At this vote it was called “${renamed}”. <span class="s">One number can hold very different text over time.</span>`}`],
    // The summary on record is of the newest text, which these members may never have seen.
    bill?.summary && !(renamed && bill.summary.date > last.date) && [summaryLabel(bill), summaryOf(bill, 300)],
    ['How unusual it is', rarity(view, f)],
  )}
<p class="acts">${bill && html`<a class="btn" href="${site.base}${billPath(bill)}">Open the full bill page</a>`}${out(last.url, 'Official vote record')}</p></div>
<div class="rule"><div class="k pg"><div>
${f.votes.map((v) => voteSection(site, view, v, view.records.ballots.get(v.id) ?? [], f.votes.length > 1))}
${since(view, f, bill)}
${certainty(view, f, bill)}
${hearings.length > 0 && html`<section><h2>Committee meetings before the vote</h2><p class="lead">${plural(hearings.length, 'earlier committee meeting')} ${hearings.length === 1 ? 'lists' : 'list'} this bill.</p><ul class="hr">${hearings.slice(0, 3).map((h) => html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b><span class="s">${h.committees.join(' and ')}</span></div></li>`)}</ul></section>`}
</div><aside class="side">
<div class="box d"><h2>What we don’t know</h2><ul>${unknowns(view, f, bill).map((t) => html`<li>${t}</li>`)}</ul></div>
<div class="box"><h2>Why this has a page</h2><p>${KINDS[f.kind].rule} Every vote that fits gets a page, whichever party it helps.</p></div>
<div class="box"><h2>Where to go next</h2><ul>${bill && html`<li><a href="${site.base}${billPath(bill)}">Everything on ${billLabel(bill)}</a></li>`}${others.map((x) => html`<li><a href="${site.base}${x.path}">${x.title}</a>, ${shortDate(x.date)}</li>`)}<li><a href="${site.base}${listPath(site, 'findings')}">All votes that stood out</a></li></ul></div>
${(bill || f.votes.some((v) => v.url)) && html`<div class="box"><h2>Go to the source</h2><p>${f.votes.map((v) => out(v.url, voteName(v)))}${bill && out(congressGovUrl(bill), 'Bill record, Congress.gov')}</p></div>`}
</aside></div></div>`;
  return page(site, { title: `${f.title} (${longDate(f.date)})`, description: `${longDate(f.date)}. ${f.text} ${f.figure}`, path: f.path, body });
}

/** Findings as a list, each with a link to its page and its bill. */
export const findingRows = (site: Site, view: View, items: readonly Finding[], heading: 'h2' | 'h3' = 'h3'): Html => html`<ol class="fl">${items.map((f) => {
  const bill = f.billId ? view.bills.get(f.billId) : undefined;
  const link = html`<a href="${site.base}${f.path}">${f.title}</a>`;
  return html`<li><div><p class="s">${KINDS[f.kind].name}, ${shortDate(f.date)}</p>${heading === 'h2' ? html`<h2>${link}</h2>` : html`<h3>${link}</h3>`}</div><div><p class="soft">${f.text}</p>${bill && f.title.includes(billLabel(bill)) && html`<p class="s">Its title: “${bill.title}”</p>`}${bill && html`<a class="lk" href="${site.base}${billPath(bill)}">Open <span class="nw">${billLabel(bill)}</span></a>`}</div><p class="fn">${f.figure}</p></li>`;
})}</ol>`;

export function findingsPage(site: Site, view: View): string {
  const where = site.congress === site.current ? 'this Congress' : `the ${ordinal(site.congress)} Congress`;
  const found = view.findings;
  const lead = 'Fixed rules pick these, whichever party they help. They’re unusual, not always important.';
  const body = html`<div class="k band"><h1>Votes that stood out in ${where}</h1><p class="lead">${lead}</p>${congressLinks(site, 'findings')}
${rows(...(Object.keys(KINDS) as FindingKind[]).map((k): [string, string] => [KINDS[k].name, `${KINDS[k].rule} ${found.filter((f) => f.kind === k).length.toLocaleString('en-US')} on record.`]))}
${found.length ? folded(found, 30, `Show all ${found.length}`, (items) => findingRows(site, view, items, 'h2')) : html`<p class="lead">${view.records.ended ? 'No vote on record fits the rules.' : 'No vote has fit the rules yet.'}</p>`}</div>`;
  return page(site, { title: `Votes that stood out in the ${ordinal(site.congress)} Congress | GovData Atlas Congress`, description: lead, path: listPath(site, 'findings'), body });
}
