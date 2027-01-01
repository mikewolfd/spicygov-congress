/** How the site knows what it shows, what it lacks, and what the official words mean. */
import { ordinal, wasHeld, yearsOf } from '../facts.ts';
import { html, type Html } from '../html.ts';
import type { View } from '../view.ts';
import { WORDS } from '../words.ts';
import { isHearing, onFile } from './hearing.ts';
import { out, page, sortedReleases, type Site } from './layout.ts';

/** How much of one Congress has each part on record, for the table of gaps. */
export interface Coverage {
  congress: number;
  bills: number; summaries: number;
  hearings: number; witnesses: number;
  meetings: number; documents: number; recordings: number; transcripts: number;
}
export function coverageOf({ records }: View): Coverage {
  const meetings = records.hearings.filter((h) => wasHeld(h) && h.date <= records.asOf);
  const hearings = meetings.filter(isHearing);
  return {
    congress: records.congress,
    bills: records.bills.length, summaries: records.bills.filter((b) => b.summary).length,
    hearings: hearings.length, witnesses: hearings.filter((h) => h.witnesses.length).length,
    meetings: meetings.length, documents: meetings.filter((h) => h.documents.length).length,
    recordings: meetings.filter((h) => h.recordings.length).length, transcripts: hearings.filter((h) => onFile(h, 'transcript')).length,
  };
}

/** Rounded down, so that "100%" always means every one. */
export function share(part: number, whole: number): string {
  if (!whole) return 'None yet';
  const percent = Math.floor((part / whole) * 100);
  return part && !percent ? 'Under 1%' : `${percent}%`;
}

const SOURCES: [part: string, from: string, by: string, url: string][] = [
  ['Bills, sponsors and official steps', 'Congress.gov, run by the Library of Congress. The offices of the House and Senate supply the records.', 'Congress.gov', 'https://www.congress.gov/'],
  ['Summaries of bills', 'The Congressional Research Service, which works for Congress and takes no side. We show the start of its summary and don’t rewrite it.', 'About its summaries', 'https://www.congress.gov/help/bill-summaries'],
  ['Recorded votes', 'The House Clerk’s and the Senate’s own vote records.', 'House votes', 'https://clerk.house.gov/Votes'],
  ['Hearings, witnesses and documents', 'The committees’ own notices and files, mostly through the House’s document library, Congress.gov and GovInfo. Some come from Senate committees’ own sites.', 'House committee documents', 'https://docs.house.gov/'],
  ['Recordings', 'YouTube and the Senate’s website.', '', ''],
  ['ZIP codes and districts', 'Lists from the Census Bureau and the housing department, joined by Data and Democracy, a sister site.', 'How it joins them', 'https://github.com/civictechdc/dad_data/blob/main/site/scripts/match_districts.py'],
  ['Lobbying', 'The reports lobbyists must file with Congress every three months.', 'Lobbying filings', 'https://lda.senate.gov/'],
  ['Cost estimates', 'The Congressional Budget Office, which works for Congress and takes no side.', 'CBO', 'https://www.cbo.gov/cost-estimates'],
  ['Research reports', 'The Congressional Research Service. A bill’s page lists a report only when the report’s title names the bill, or its text names it at least four times, because most reports mention many bills in passing.', 'All its reports', 'https://www.congress.gov/crs-products'],
];

const RULES: [what: string, how: string, wrong: string][] = [
  ['Where a bill stands', 'Rules in our code read the wording of each official step, along with the recorded votes. “Placed on the Union Calendar”, for example, becomes “Waiting for a House vote”.', 'Congress sometimes words a step in a way the rules don’t know. Every bill page lists the official steps, so you can check.'],
  ['What a vote was about', 'We put common questions in plain words. “On Motion to Suspend the Rules and Pass” becomes “Pass it under a faster rule that needs two-thirds”.', 'The bill’s page also shows the official wording. If the two seem to differ, trust the official one.'],
  ['What a bill was called when it was voted on', 'A chamber can put new text and a new name under a bill’s number. Congress.gov keeps the title printed on each version, so a vote gets the name of the version it was on.', 'The number stays the same, so lobbying filings, meetings and the topic can belong to the earlier text. When the old and new names are on record, the bill’s page shows both.'],
  ['How many votes were needed', 'The Senate’s records state the rule for each vote. The House Clerk labels votes that need two-thirds or three-fifths, and when it leaves that blank we work it out from the question and description.', 'We show no number when neither the Clerk’s label nor the question settles it.'],
  ['What kind of meeting it was', 'We use the kind that the House or Senate states. Until April 2026 the Senate stated none, so for older meetings we read the title.', 'When neither says, we call it only a meeting.'],
  ['Which hearings go with a bill', 'We link the two only when the meeting’s record lists the bill.', 'A listed bill may never have come up, and a few were introduced only after the meeting. A hearing on the same subject that doesn’t list the bill isn’t linked.'],
  ['Which recording goes with a meeting', 'Most links come from the meeting’s own record. The archive makes the other matches, about one in four of the YouTube links.', 'A video could be matched to the wrong meeting. Check its title and date.'],
  ['Who lobbied on a bill', 'Filings describe bills in free text, so we look for bill numbers in it. We try to leave out a number when the words around it point to another bill or an earlier Congress.', 'This is our least certain match. On December 25 and 27, 2026, we read 300 of the matches, picked at random, and 4 were wrong. In all 4, the filing gave the wrong number for the bill it meant. We have removed about 650 matches with that kind of mistake or an old bill number, but some remain. We also miss some, such as a filing that uses a nickname. Open the filing before you cite it.'],
  ['Which votes stood out', 'Fixed rules look only at the count and the kind of vote: overridden vetoes, rejected nominees, and votes on passage that were very close or failed with a majority in favor. Senate votes to end debate aren’t counted.', 'A vote can matter a great deal and fit none of the rules, so don’t read the list as the most important votes.'],
  ['A matching bill', 'Congress’s research service lists bills with identical text, and bills whose text went into a law. A bill’s page says when one of those passed a chamber or became law. When none did, it names a related bill with exactly the same title that got further.', 'A bill can be emptied and filled with something else after it was listed, and resolutions are often listed for another year or event. We show those only as related. Two bills with the same title can also hold different text.'],
  ['A bill’s topic', 'Congress’s research service gives each bill one main topic. A topic page finds meetings, votes and lobbying through its bills.', 'A bill about two things has only one topic, and a hearing that lists no bill has none.'],
  ['Which lawmakers go with a ZIP code', 'We use the district lines that today’s representatives were elected on. The percentages count the homes in each part of the ZIP code in 2020, or its land where it had no homes.', 'A ZIP code is a mail route, so it can cross district lines, and one with only post office boxes may have no district we can name. Your street address settles it.'],
  ['When a lawmaker went against the party', 'We compare each vote with how most of the lawmaker’s party voted in that chamber.', 'It doesn’t say why, and a party can be evenly split. Those votes aren’t counted as against.'],
  ['What you meant to search for', 'When few or no records have a word, we try the closest common one and tell you. We also know some short names, such as AOC and NDAA.', 'The guess can be wrong. A bill number is the surest search.'],
];

const LIMITS: [title: string, text: string][] = [
  ['A missing record doesn’t mean it never happened', '“No record of” and “Not in our records” mean that we don’t have it. It may exist elsewhere, or come out later. Hearing transcripts often take months.'],
  ['A witness list isn’t proof of who spoke', 'It shows who the committee expected. People drop out, and others are added on the day.'],
  ['Many decisions leave no list of names', 'Bills often pass by voice vote or because nobody objects. For votes in committee, we show the total when we have one, and link the committee’s vote sheet when there is one.'],
  ['A lobbying filing doesn’t show a side, or a price', 'It says a group lobbied on a bill, rarely whether it was for or against. The money it reports covers everything in the filing, so we don’t put an amount on any one bill.'],
  ['Records show what happened, not why', 'A hearing before a vote, or a filing before a change, doesn’t mean that one caused the other.'],
  ['We don’t know when a bill will get a vote', 'We have no schedule of floor votes.'],
];

const REPO = 'https://github.com/mikewolfd/spicygov-congress';

export function howPage(site: Site, coverage: readonly Coverage[]): string {
  const first = site.congresses.at(-1)!;
  const releases = sortedReleases(site.releases);
  const words = [...WORDS].sort((a, b) => a.word.localeCompare(b.word));
  const contents: [string, string][] = [['sources', 'Where records come from'], ['rules', 'What we work out'], ['gaps', 'What’s missing'], ['limits', 'What the records can’t tell you'], ['cite', 'Citing a page'], ['words', 'Words Congress uses']];
  const cell = (label: string, part: number, whole: number): Html => html`<td><span class="only">${label}: </span>${share(part, whole)}</td>`;
  const body = html`<div class="no-words"><div class="k band"><h1>How do we know?</h1>
<p class="lead">Everything here starts from a public record of Congress. We join those records together, and put some of them in plain words. This page says how, and where that can go wrong.</p>
<nav class="acts" aria-label="On this page">${contents.map(([id, name]) => html`<a class="lk" href="#${id}">${name}</a>`)}</nav></div>
<section class="sunk" id="sources"><div class="k band"><h2>Where the records come from</h2><p class="lead">The site is set to rebuild from these records once a day. The date at the bottom of a page is that of the newest bill step or vote we have.</p>
<dl class="rows wide">${SOURCES.map(([part, from, by, url]) => html`<div><dt>${part}</dt><dd>${from} ${out(url, by, '')}</dd></div>`)}</dl>
<p class="s after">The records reach us through two public collections: GovData Atlas’s tables for bills, votes and lobbying, and the <a href="https://github.com/civictechdc/congressional-tech">Congressional Tech archive</a> for hearings. If an update is missing a large share of the bills, summaries, votes, House members, meetings, witnesses, documents, recordings or lobbying, the last good version of the site stays up. That check doesn’t cover cost estimates, research reports or transcripts.</p>${releases.length > 0 && html`<p class="s after">${releases.map((r, i) => html`${i ? ' · ' : ''}${r.catalog} release <span class="num">${r.id.slice(0, 12)}</span>`)}</p>`}</div></section>
<section class="k band" id="rules"><h2>What we work out ourselves</h2><p class="lead">These parts aren’t in the official record in the form you see here. Fixed rules produce them, the same way for every record.</p>
<table class="stk"><thead><tr><th>What you see</th><th>How we get it</th><th>How it can be wrong</th></tr></thead><tbody>${RULES.map(([what, how, wrong]) => html`<tr><td><span class="t">${what}</span></td><td>${how}</td><td>${wrong}</td></tr>`)}</tbody></table></section>
<section class="sunk" id="gaps"><div class="k band"><h2>What’s missing</h2><p class="lead">The site starts in ${yearsOf(first).slice(0, 4)}.${first === 116 ? ' Senate meetings start in June 2019.' : ''} This table counts how much we have for each Congress, as of the last update.</p>
<table class="stk"><thead><tr><th>Congress</th><th>Bills with an official summary</th><th>Hearings with a witness list</th><th>Hearings with a transcript</th><th>Meetings with documents</th><th>Meetings with a recording</th></tr></thead><tbody>${coverage.map((c) => html`<tr><td><span class="t">${ordinal(c.congress)}</span> <span class="s">${yearsOf(c.congress)}</span></td>${cell('Bills with an official summary', c.summaries, c.bills)}${cell('Hearings with a witness list', c.witnesses, c.hearings)}${cell('Hearings with a transcript', c.transcripts, c.hearings)}${cell('Meetings with documents', c.documents, c.meetings)}${cell('Meetings with a recording', c.recordings, c.meetings)}</tr>`)}</tbody></table>
<p class="s after">Meetings include hearings, markups, briefings and business meetings. Meetings that were called off aren’t counted.</p></div></section>
<section class="k band" id="limits"><h2>What the records can’t tell you</h2><div class="two after">${LIMITS.map(([title, text]) => html`<div><h3>${title}</h3><p class="soft">${text}</p></div>`)}</div></section>
<section class="sunk" id="cite"><div class="k band"><h2>Citing a page, and reporting a mistake</h2>
<p class="lead">“Copy citation” gives you the page’s title, its address, the date of the records and today’s date. On a bill or a hearing, it adds the link to the official record when we have one. If you’re publishing something, open that record and cite it too.</p>
<p class="lead">If something here looks wrong, ${out(`${REPO}/issues/new`, 'tell us on GitHub', '')} and include the page’s address. You need a free GitHub account, and reports are public. If the official record is wrong, only the office that published it can fix it.</p>
<p class="acts">${out(REPO, 'See the code behind this site')}</p></div></section>
<section class="k band" id="words"><h2>Words Congress uses</h2><p class="lead">The official record keeps its own wording. On other pages, press a word with a dotted line under it to see what it means.</p>
<dl class="rows wide">${words.map((w) => html`<div id="word-${w.id}"><dt>${w.word}</dt><dd>${w.means}</dd></div>`)}</dl></section></div>`;
  return page(site, { title: 'How do we know? | GovData Atlas Congress', description: 'Where this site’s records of Congress come from, what we work out ourselves, what’s missing, and what the official words mean.', path: 'how-we-know/', body });
}
