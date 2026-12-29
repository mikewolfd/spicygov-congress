import { billLabel, billPath, hearingPath, longDate, ordinal, shortDate, wasHeld } from '../facts.ts';
import { html, safeUrl, type Html } from '../html.ts';
import type { Bill, Hearing, Witness } from '../model.ts';
import { carriedBy, guestsFirst, roleOf, type View } from '../view.ts';
import { carriedText } from './bill.ts';
import { askButton, crumb, folded, lawmakerName, listPath, out, page, plural, rows, withLaw, type Site } from './layout.ts';

export const isHearing = (h: Hearing): boolean => /hearing/i.test(h.type);

/** True when the archive says it has at least some of this part. */
export const onFile = (h: Hearing, part: string): boolean => ['present', 'partial'].includes(h.coverage[part] ?? 'unknown');

/** Where the hearing's record stands today, in the archive's own states. */
export function gaps(h: Hearing): string[] {
  const say: [string, string][] = [
    ['transcript', 'A transcript. They often come out months later.'],
    ['documents', 'Documents from the committee.'],
    ...(isHearing(h) ? [['witnesses', 'A list of witnesses.'] as [string, string]] : []),
    ['recording', onFile(h, 'recording') ? 'A link to the recording. One exists.' : 'A recording.'],
  ];
  // A link on the page counts, whatever the archive's state says.
  const linked: Record<string, number> = { documents: h.documents.length, witnesses: h.witnesses.length, recording: h.recordings.length };
  return say.filter(([part]) => !linked[part] && (part === 'recording' || !onFile(h, part))).map(([, text]) => text);
}

function billRow(site: Site, view: View, h: Hearing): Html {
  const linked = h.billIds.map((id) => view.bills.get(id)).filter((b) => b !== undefined);
  const carried = (b: Bill): Html | false => {
    const by = carriedBy(view, b);
    return by !== undefined && html` ${carriedText(site, view, b, by)}`;
  };
  return folded(linked, 6, `Show all ${linked.length} bills`, (items) => html`<ul class="plain">${items.map((b) => html`<li><a href="${site.base}${billPath(b)}">${b.title}, ${billLabel(b)}</a>. ${withLaw(view.standings.get(b.id)!.sentence, b)}${carried(b)}</li>`)}</ul>`);
}

export function hearingPage(site: Site, view: View, h: Hearing): string {
  const official = h.chamber ? `https://www.congress.gov/event/${ordinal(view.records.congress)}-congress/${h.chamber.toLowerCase()}-event/${h.id}` : undefined;
  const committee = h.committees.join(' and ') || 'Committee not on record';
  const known = h.billIds.filter((id) => view.bills.has(id));
  const watch = h.recordings.map((r) => ({ ...r, url: safeUrl(r.url) })).filter((r) => r.url);
  const bare = h.witnesses.every((w) => !roleOf(w) && !w.documents.length);
  const tallies = h.documents.filter((d) => d.kind === 'Committee vote');
  const absent = gaps(h);
  const named = (w: Witness): Html => (w.lawmaker ? lawmakerName(site, view, { id: w.lawmaker, name: w.name }) : html`${w.name}`);
  const place = [h.start && `${h.start} Eastern`, h.place].filter(Boolean).join(', ');
  const next = known.flatMap((id) => {
    const bill = view.bills.get(id)!;
    const standing = view.standings.get(id)!;
    return standing.since > h.date ? [{ bill, standing }] : [];
  }).sort((a, b) => a.standing.since.localeCompare(b.standing.since));

  const body = html`<div class="k ph w">${crumb(site, 'Hearings', listPath(site, 'hearings'), shortDate(h.date))}
<p class="num">${committee}</p><h1>${h.title}</h1>
${rows(
    !isHearing(h) && ['What it was', /markup/i.test(h.type) ? 'A markup, where a committee debates, changes and votes on bills.' : /briefing/i.test(h.type) ? 'A briefing, where a committee is told about a subject.'
      : /business/i.test(h.type) ? 'A business meeting, where a committee votes and handles its own work.' : 'A committee meeting. The record doesn’t say what kind.'],
    (isHearing(h) || h.witnesses.length > 0) && ['Witnesses', h.witnesses.length ? `${plural(h.witnesses.length, 'person', 'people')} on the committee’s list.` : 'No witnesses are on record.'],
    known.length > 0 && [known.length === 1 ? 'Bill listed' : 'Bills listed', billRow(site, view, h)],
    ['When and where', `${longDate(h.date)}${place ? `, ${place}` : ''}`],
    !wasHeld(h) && ['Status', `Listed as ${h.status.toLowerCase()}.`],
  )}
<p class="acts">${watch[0] ? out(watch[0].url, 'Watch the recording', 'btn') : ''}${askButton(site, isHearing(h) ? 'hearing' : 'meeting')}${out(official, 'Official record')}</p></div>
<div class="rule"><div class="k pg"><div>
${tallies.length > 0 && html`<section><h2>How the committee voted</h2><p class="lead">In the committee’s own words. Each links to the official vote sheet.</p>${folded(tallies, 6, `Show all ${tallies.length} votes`, (items) => html`<ul class="reclist two-col">${items.map((d) => html`<li>${out(d.url, d.title, 't')}</li>`)}</ul>`)}</section>`}
${(isHearing(h) || h.witnesses.length > 0) && html`<section><h2>Witnesses</h2>${h.witnesses.length
    ? html`${!bare && html`<p class="lead">Links open what each person handed in to the committee.</p>`}${bare ? html`<p class="s">The committee’s list gives no titles, and no documents from these people are saved.</p><ul class="names after">${h.witnesses.map((w) => html`<li><b>${named(w)}</b></li>`)}</ul>` : html`<ol class="wit">${guestsFirst(h.witnesses).map((w) => html`<li><div><h3>${named(w)}</h3><p class="soft">${roleOf(w) || 'No title on record'}</p></div><div>${w.documents.length ? w.documents.map((d) => out(d.url, d.kind)) : html`<p class="s">No documents from this person are saved.</p>`}</div></li>`)}</ol>`}`
    : html`<p class="lead">The archive has no witness list for this hearing.</p>`}</section>`}
${next.length > 0 && html`<section><h2>What happened to the bills since</h2><ol class="tl">${next.slice(0, 12).map(({ bill, standing }) => html`<li><span class="s">${shortDate(standing.since)}</span><div><h3><a href="${site.base}${billPath(bill)}">${bill.title}</a></h3><p class="soft">${withLaw(standing.sentence, bill)}</p></div><span class="v">${billLabel(bill)}</span></li>`)}</ol></section>`}
<section><h2>${h.documents.length ? (h.documents.length === 1 ? 'One document' : `All ${h.documents.length} documents`) : 'Documents'}</h2>${h.documents.length
    ? html`<p class="lead">${h.witnesses.some((w) => w.documents.length) && 'What the witnesses handed in is here too. '}Links go to the originals.</p>${folded(h.documents, 8, `Show all ${h.documents.length} documents`, (items) => html`<table class="stk"><thead><tr><th>Document</th><th>Kind</th></tr></thead><tbody>${items.map((d) => html`<tr><td>${out(d.url, d.title, 't')}</td><td>${d.kind}</td></tr>`)}</tbody></table>`)}`
    : html`<p class="lead">No documents are saved for this meeting. ${official && html`${out(official, 'The official page may list some', '')}.`}</p>`}</section>
</div><aside class="side">
${absent.length > 0 && html`<div class="box d"><h2>Not in our records</h2><ul>${absent.map((t) => html`<li>${t}</li>`)}</ul><p class="s">It may exist elsewhere. Check the official record.</p></div>`}
<div class="box"><h2>Go to the source</h2><p>${out(official, 'Meeting record, Congress.gov', 'lk official')}${watch.slice(0, 4).map((r, i) => html`<br>${out(r.url, `${r.name || 'Recording'}${watch.length > 1 ? ` ${i + 1}` : ''}`)}`)}</p></div>
</aside></div></div>`;

  return page(site, { title: `${h.title}, ${longDate(h.date)}`, description: `${committee}, ${longDate(h.date)}. ${plural(h.witnesses.length, 'witness', 'witnesses')}, ${plural(h.documents.length, 'document')}.`, path: hearingPath(h), nav: 'Hearings', body });
}
