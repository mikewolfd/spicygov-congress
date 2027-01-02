/** Navigable Congressional committee directory (/committees/) and detail pages (/committees/<slug>/). */
import type { CommitteeEntry, CommitteeMember } from '../committees.ts';
import { committeePath, hearingPath, ordinal, shortDate, wasHeld } from '../facts.ts';
import { html, type Html } from '../html.ts';
import { lawmakerPath } from '../lawmakers.ts';
import type { CommitteeChamber, Lawmaker } from '../model.ts';
import { crumb, folded, nowrapBills, out, page, plural, rows, type Site } from './layout.ts';
import type { IndexRow } from './lists.ts';

const count = (n: number): string => n.toLocaleString('en-US');
const CHAMBERS: readonly CommitteeChamber[] = ['Senate', 'House', 'Joint'];
const MAX_HEARINGS = 60;
const MAX_BILLS = 60;
const MAX_REFERRED = 30;

const memberLink = (site: Site, lawmakers: ReadonlyMap<string, Lawmaker>, m: CommitteeMember): Html => {
  const name = lawmakers.has(m.id) ? html`<a href="${site.base}${lawmakerPath(m.id)}">${m.name}</a>` : html`${m.name}`;
  const place = [m.party, m.state].filter(Boolean).join('-');
  return html`${name}${place && `, ${place}`}${m.position && html` <span class="s">(${m.position})</span>`}`;
};

function committeeStats(c: CommitteeEntry): string {
  const held = c.hearings.filter(wasHeld).length;
  const parts = [
    c.subcommittees.length && plural(c.subcommittees.length, 'subcommittee'),
    c.members.length && plural(c.members.length, 'member'),
    held && plural(held, 'hearing'),
    c.reportedBills.length && plural(c.reportedBills.length, 'reported bill'),
  ].filter(Boolean);
  return parts.length ? `${parts.join(' · ')}.` : 'No recent hearings or reports on record.';
}

/** Search index rows for global search (`data/committees.json`). */
export function committeeIndex(committees: readonly CommitteeEntry[]): IndexRow[] {
  return committees.map((c): IndexRow => [
    committeePath(c.slug),
    c.fullName,
    `${c.chamber} committee. ${committeeStats(c)}`,
    c.hearings[0]?.date ?? c.reportedBills[0]?.since ?? '',
    c.chamber,
    [c.name, c.systemCode, c.chamber, ...c.subcommittees.map((s) => s.name)].filter(Boolean).join(' '),
  ]);
}

/** Directory page listing every active Senate, House, and Joint committee. */
export function committeesPage(site: Site, committees: readonly CommitteeEntry[]): string {
  const byChamber = CHAMBERS.map((chamber) => ({
    chamber,
    items: committees.filter((c) => c.chamber === chamber),
  })).filter((g) => g.items.length > 0);

  const body = html`<div class="k band"><h1>Congressional committees</h1>
<p class="lead">Committees hold hearings, review bills, and write committee reports before legislation reaches the floor. Browse by chamber to see subcommittees, members, recent hearings, and reported bills.</p>
${byChamber.length > 1 && html`<nav class="acts" aria-label="Chambers">${byChamber.map((g) => html`<a class="lk" href="#${g.chamber.toLowerCase()}">${g.chamber} (${count(g.items.length)})</a>`)}</nav>`}
${byChamber.length > 0
    ? byChamber.map((g) => html`<section id="${g.chamber.toLowerCase()}" class="cong"><h2>${g.chamber} committees</h2><ul class="cards">${g.items.map((c) => html`<li><h3><a href="${site.base}${committeePath(c.slug)}">${c.fullName}</a></h3><p class="s">${committeeStats(c)}</p></li>`)}</ul></section>`)
    : html`<p class="lead after">No committee records are on file yet.</p>`}</div>`;

  return page(site, {
    title: 'Committees | GovData Atlas Congress',
    description: 'Browse U.S. Senate, House, and Joint committees: subcommittees, members, recent hearings, and bills with committee reports.',
    path: 'committees/',
    nav: 'Committees',
    body,
  });
}

/** Detail page for one full committee (`/committees/<slug>/`). */
export function committeePage(site: Site, c: CommitteeEntry, lawmakers: ReadonlyMap<string, Lawmaker>): string {
  const held = c.hearings.filter(wasHeld);
  const shownHearings = held.slice(0, MAX_HEARINGS);
  const shownReported = c.reportedBills.slice(0, MAX_BILLS);
  const shownReferred = c.referredBills.slice(0, MAX_REFERRED);
  const leaders = c.members.filter((m) => m.position && /\b(?:chair|ranking)\b/i.test(m.position)).slice(0, 4);

  const body = html`<div class="k ph w">${crumb(site, 'Committees', 'committees/', c.fullName)}
<p class="num">${c.chamber} committee${c.type ? ` · ${c.type}` : ''}</p><h1>${c.fullName}</h1>
${rows(
    ['Chamber', c.chamber],
    leaders.length > 0 && ['Leadership', html`${leaders.map((m, i) => html`${i > 0 && ' · '}${memberLink(site, lawmakers, m)}`)}`],
    c.subcommittees.length > 0 && ['Subcommittees', plural(c.subcommittees.length, 'subcommittee')],
    c.members.length > 0 && ['Members on record', plural(c.members.length, 'member')],
    ['Hearings & meetings', held.length ? plural(held.length, 'hearing or meeting', 'hearings and meetings') : 'None on record'],
    ['Reported bills', c.reportedBills.length ? plural(c.reportedBills.length, 'bill') : 'None on record'],
  )}
${c.website && html`<p class="acts">${out(c.website, 'Official committee website', 'lk official')}</p>`}</div>
<div class="rule"><div class="k pg"><div>
${c.members.length > 0 && html`<section id="members"><h2>Members</h2><p class="lead">${plural(c.members.length, 'member')} assigned in the ${ordinal(c.congresses[0] ?? site.current)} Congress.</p>${folded(c.members, 24, `Show all ${count(c.members.length)} members`, (items) => html`<ul class="names after">${items.map((m) => html`<li>${memberLink(site, lawmakers, m)}</li>`)}</ul>`)}</section>`}
<section id="hearings"><h2>Recent hearings and meetings</h2>${shownHearings.length > 0
    ? html`<p class="lead">Newest first.${held.length > MAX_HEARINGS ? ` Showing the latest ${MAX_HEARINGS} of ${count(held.length)}.` : ''}</p>${folded(shownHearings, 10, `Show all ${count(shownHearings.length)} hearings`, (items) => html`<ul class="hr">${items.map((h) => html`<li><span class="s">${shortDate(h.date)}</span><div><b><a href="${site.base}${hearingPath(h)}">${h.title}</a></b><span class="s">${[h.subcommittee, h.witnessCount ? plural(h.witnessCount, 'witness', 'witnesses') : ''].filter(Boolean).join('. ')}</span></div></li>`)}</ul>`)}`
    : html`<p class="lead">No hearings or meetings for this committee are on record.</p>`}</section>
<section id="bills"><h2>Bills with committee reports</h2>${shownReported.length > 0
    ? html`<p class="lead">Bills reported by this committee, newest step first.${c.reportedBills.length > MAX_BILLS ? ` Showing ${MAX_BILLS} of ${count(c.reportedBills.length)}.` : ''}</p>${folded(shownReported, 10, `Show all ${count(shownReported.length)} bills`, (items) => html`<ul class="reclist">${items.map((b) => html`<li><span class="s">${b.since && shortDate(b.since)}</span><a href="${site.base}${b.path}">${b.title}</a><span class="s">${b.reports.length ? `${b.reports.map((r) => r.name).join(', ')}. ` : ''}${b.standing}. <span class="nw">${b.label}</span></span></li>`)}</ul>`)}`
    : html`<p class="lead">No bills with committee reports from this committee are on record.</p>`}</section>
${shownReferred.length > 0 && html`<section id="referred"><h2>Other bills referred here</h2><p class="lead">${c.referredBills.length > MAX_REFERRED ? `Showing the ${MAX_REFERRED} most recently updated of ${count(c.referredBills.length)} referred bills.` : `${plural(c.referredBills.length, 'referred bill')} on record.`}</p>${folded(shownReferred, 8, `Show all ${count(shownReferred.length)}`, (items) => html`<ul class="reclist">${items.map((b) => html`<li><span class="s">${b.since && shortDate(b.since)}</span><a href="${site.base}${b.path}">${b.title}</a><span class="s">${b.standing}. <span class="nw">${b.label}</span></span></li>`)}</ul>`)}</section>`}
${c.subcommittees.length > 0 && html`<section id="subcommittees"><h2>Subcommittees</h2><ul class="plain after">${c.subcommittees.map((s) => {
    const bits = [s.memberCount && plural(s.memberCount, 'member'), s.hearingCount && plural(s.hearingCount, 'hearing')].filter(Boolean).join(', ');
    return html`<li><b>${nowrapBills(s.name)}</b>${bits && html` <span class="s">(${bits})</span>`}</li>`;
  })}</ul></section>`}
</div><aside class="side">
${!c.members.length && html`<div class="box d"><h2>Not in our records</h2><p>Committee membership rosters aren’t on record for this committee here.</p></div>`}
<div class="box"><h2>Where to go next</h2><ul><li><a href="${site.base}committees/">All committees</a></li><li><a href="${site.base}hearings/">All hearings and meetings</a></li><li><a href="${site.base}bills/">All bills</a></li></ul></div>
${c.website && html`<div class="box"><h2>Go to the source</h2><p>${out(c.website, 'Official committee website', 'lk official')}</p></div>`}
</aside></div></div>`;

  const description = `${c.fullName} (${c.chamber}): ${committeeStats(c)}`;
  return page(site, {
    title: `${c.fullName} | GovData Atlas Congress`,
    description,
    path: committeePath(c.slug),
    nav: 'Committees',
    body,
  });
}

/** Homepage directory card for Committees. */
export function committeeDoor(site: Site, committees: readonly CommitteeEntry[]): Html {
  const senate = committees.filter((c) => c.chamber === 'Senate').length;
  const house = committees.filter((c) => c.chamber === 'House').length;
  const joint = committees.filter((c) => c.chamber === 'Joint').length;
  return html`<div><h3>Committees</h3><p class="soft">Browse Senate, House, and Joint committees, their subcommittees, hearings, and reported bills.</p><dl><div><dt>in the Senate</dt><dd>${count(senate)}</dd></div><div><dt>in the House</dt><dd>${count(house)}</dd></div><div><dt>joint</dt><dd>${count(joint)}</dd></div></dl><a class="lk" href="${site.base}committees/">All ${plural(committees.length, 'committee')}</a></div>`;
}
