import { billLabel, billPath, committeePath, hearingPath, longDate, nameThen, ordinal, shortDate, wasHeld } from '../facts.ts';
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
    ['transcript', 'A transcript. Many come out months later.'],
    ['documents', 'Documents from the committee.'],
    ...(isHearing(h) ? [['witnesses', 'A list of witnesses.'] as [string, string]] : []),
    ['recording', onFile(h, 'recording') ? 'The recording. One exists, but we have no link to it.' : 'A recording.'],
  ];
  // A link on the page counts, whatever the archive's state says.
  const linked: Record<string, number> = { documents: h.documents.length, witnesses: h.witnesses.length, recording: h.recordings.length };
  return say.filter(([part]) => !linked[part] && (part === 'recording' || !onFile(h, part))).map(([, text]) => text);
}

const MAX_HEARING_BILLS = 20;
const MAX_HEARING_DOCS = 24;

function billRow(site: Site, view: View, h: Hearing): Html {
  const linked = h.billIds.map((id) => view.bills.get(id)).filter((b) => b !== undefined);
  const shown = linked.slice(0, MAX_HEARING_BILLS);
  const carried = (b: Bill): Html | false => {
    const by = carriedBy(view, b);
    // When it moved after the meeting, the section below tells the story.
    return by !== undefined && (view.standings.get(by.bill.id)!.since > h.date ? html` <a href="${site.base}${billPath(by.bill)}">${billLabel(by.bill)}</a>, ${by.tie === 'same' ? 'listed as identical' : by.tie === 'other' ? 'with the same title' : 'listed as holding its text'}, got further.` : html` ${carriedText(site, view, b, by)}`);
  };
  const then = (b: Bill): string => {
    const name = nameThen(b, { date: h.date });
    return name === b.title ? '' : `Then called “${name}”. `;
  };
  return html`${folded(shown, 6, linked.length > shown.length ? `Show ${shown.length - 6} more bills` : `Show all ${linked.length} bills`, (items) => html`<ul class="plain">${items.map((b) => html`<li><a href="${site.base}${billPath(b)}">${b.title}, <span class="nw">${billLabel(b)}</span></a>. ${then(b)}${view.standings.get(b.id)!.label}.${carried(b)}</li>`)}</ul>`)}${linked.length > shown.length && html`<p class="s">Showing ${shown.length} of ${linked.length.toLocaleString('en-US')} bills listed.</p>`}`;
}

export function hearingPage(site: Site, view: View, h: Hearing): string {
  const official = h.chamber ? `https://www.congress.gov/event/${ordinal(view.records.congress)}-congress/${h.chamber.toLowerCase()}-event/${h.id}` : undefined;
  const committee = h.committees.join(' and ') || 'Committee not on record';
  const committeeLinks = h.committees.length
    ? html`${h.committees.map((name, i) => {
        const entry = view.committees.byName.get(name);
        return html`${i > 0 && ' and '}${entry ? html`<a href="${site.base}${committeePath(entry.slug)}">${name}</a>` : name}`;
      })}`
    : html`Committee not on record`;
  const known = h.billIds.filter((id) => view.bills.has(id));
  const watch = h.recordings.map((r) => ({ ...r, url: safeUrl(r.url) })).filter((r) => r.url);
  const bare = h.witnesses.every((w) => !roleOf(w) && !w.documents.length);
  const uniqueDocs = h.documents.filter((d, i, all) => all.findIndex((x) => x.url === d.url) === i);
  const tallies = uniqueDocs.filter((d) => d.kind === 'Committee vote');
  const shownDocUrls = new Set<string>([...tallies.map((d) => d.url), ...h.witnesses.flatMap((w) => w.documents.map((d) => d.url))]);
  const otherDocs = uniqueDocs.filter((d) => !shownDocUrls.has(d.url));
  const hasShownDocs = shownDocUrls.size > 0;
  // Nothing can be missing from a meeting that was called off, or that is still ahead of our newest records.
  const calledOff = !wasHeld(h);
  const ahead = !calledOff && h.date > view.records.asOf;
  const absent = calledOff || ahead ? [] : gaps(h);
  const named = (w: Witness): Html => (w.lawmaker ? lawmakerName(site, view, { id: w.lawmaker, name: w.name }) : html`${w.name}`);
  const place = [h.start && `${h.start} Eastern`, h.place].filter(Boolean).join(', ');
  const next = known.flatMap((id) => {
    const bill = view.bills.get(id)!;
    const standing = view.standings.get(id)!;
    // The bill itself can sit still while another one carries its text into law, and that is the news.
    const by = carriedBy(view, bill);
    const theirs = by && view.standings.get(by.bill.id)!;
    if (by && theirs && theirs.since > h.date) return [{ bill, since: theirs.since, text: carriedText(site, view, bill, by) }];
    return standing.since > h.date ? [{ bill, since: standing.since, text: withLaw(standing.sentence, bill) }] : [];
  }).sort((a, b) => a.since.localeCompare(b.since));
  // Who was there is what most people come for, so the first row names them.
  const guests = guestsFirst(h.witnesses);
  const shown = guests.slice(0, guests.length > 5 ? 4 : 5);
  const listed = (): Html => {
    const parts = [...shown.map(named), ...(guests.length > shown.length ? [html`${guests.length - shown.length} more`] : [])];
    return html`${parts.map((p, i) => html`${i > 0 && (i === parts.length - 1 ? ' and ' : ', ')}${p}`)} ${guests.length === 1 ? 'is' : 'are'} on the committee’s list.`;
  };

  const shownDocs = otherDocs.slice(0, MAX_HEARING_DOCS);
  const body = html`<div class="k ph w">${crumb(site, 'Hearings', listPath(site, 'hearings'), shortDate(h.date))}<p class="num">${committeeLinks}</p><h1>${h.title}</h1>${rows(
    calledOff && ['Status', `Listed as ${h.status.toLowerCase()}.`],
    ahead && ['Status', `Set for a day after our newest records, which are from ${longDate(view.records.asOf)}.`],
    !isHearing(h) && /markup|briefing|business/i.test(h.type) && [calledOff || ahead ? 'Kind of meeting' : 'What it was', /markup/i.test(h.type) ? 'A markup, where a committee debates, changes and votes on bills.' : /briefing/i.test(h.type) ? 'A briefing, where a committee is told about a subject.'
      : 'A business meeting, where a committee votes and handles its own work.'],
    (h.witnesses.length > 0 || (isHearing(h) && !calledOff && !ahead)) && ['Witnesses', h.witnesses.length ? listed() : 'No witnesses are on record.'],
    known.length > 0 && [known.length === 1 ? 'Bill listed' : 'Bills listed', billRow(site, view, h)],
    [calledOff ? 'Was set for' : 'When and where', `${longDate(h.date)}${place ? `, ${place}` : ''}`],
  )}<p class="acts">${watch[0] ? out(watch[0].url, 'Watch the recording', 'btn') : ''}${(!calledOff || known.length > 0 || h.witnesses.length > 0) && askButton(site, isHearing(h) ? 'hearing' : 'meeting')}${out(official, 'Official record')}</p></div><div class="rule"><div class="k pg"><div>${tallies.length > 0 && html`<section><h2>How the committee voted</h2><p class="lead">In the committee’s own words. Each links to the official vote sheet.</p>${folded(tallies, 6, `Show all ${tallies.length} votes`, (items) => html`<ul class="reclist two-col">${items.map((d) => html`<li>${out(d.url, d.title, 't')}</li>`)}</ul>`)}</section>`}${h.witnesses.length > 0 && html`<section><h2>Witnesses</h2>${!bare && html`<p class="lead">Links open what each person handed in to the committee.</p>`}${bare ? html`<p class="s">We have no titles or documents for these people.</p><ul class="names after">${h.witnesses.map((w) => html`<li><b>${named(w)}</b></li>`)}</ul>` : html`<ol class="wit">${guestsFirst(h.witnesses).map((w) => html`<li><div><h3>${named(w)}</h3><p class="soft">${roleOf(w) || 'No title on record'}</p></div><div>${w.documents.length ? w.documents.map((d) => out(d.url, d.kind)) : html`<p class="s">No documents from this person are saved.</p>`}</div></li>`)}</ol>`}</section>`}${next.length > 0 && html`<section><h2>What happened to the bills since</h2><ol class="tl">${next.slice(0, 12).map(({ bill, since, text }) => html`<li><span class="s">${shortDate(since)}</span><div><h3><a href="${site.base}${billPath(bill)}">${bill.title}</a></h3><p class="soft">${text}</p></div><span class="v">${billLabel(bill)}</span></li>`)}</ol></section>`}${(otherDocs.length > 0 || !(calledOff || ahead)) && html`<section><h2>${otherDocs.length ? (hasShownDocs ? (otherDocs.length === 1 ? 'One other document' : `${otherDocs.length} other documents`) : (otherDocs.length === 1 ? 'One document' : `All ${otherDocs.length} documents`)) : (hasShownDocs ? 'Other documents' : 'Documents')}</h2>${otherDocs.length
    ? html`<p class="lead">Links go to the originals.</p>${folded(shownDocs, 8, otherDocs.length > shownDocs.length ? `Show ${shownDocs.length - 8} more documents` : `Show all ${otherDocs.length} documents`, (items) => html`<table class="stk"><thead><tr><th>Document</th><th>Kind</th></tr></thead><tbody>${items.map((d) => html`<tr><td>${out(d.url, d.title, 't')}</td><td>${d.kind}</td></tr>`)}</tbody></table>`)}${otherDocs.length > shownDocs.length && html`<p class="s after">Showing ${shownDocs.length} of ${otherDocs.length.toLocaleString('en-US')} documents.${official && html` ${out(official, 'See the official meeting page', '')}.`}</p>`}`
    : html`<p class="lead">${hasShownDocs ? 'We have no other documents from this meeting.' : 'No documents are saved for this meeting.'} ${official && html`${out(official, 'The official page may list some', '')}.`}</p>`}</section>`}</div><aside class="side">${absent.length > 0 && html`<div class="box d"><h2>Not in our records</h2><ul>${absent.map((t) => html`<li>${t}</li>`)}</ul><p class="s">Check the official record for ${absent.length === 1 ? 'it' : 'these'}.</p></div>`}<div class="box"><h2>Go to the source</h2><p>${out(official, 'Meeting record, Congress.gov', 'lk official')}${watch.slice(0, 4).map((r, i) => html`<br>${out(r.url, `${r.name || 'Recording'}${watch.length > 1 ? ` ${i + 1}` : ''}`)}`)}</p></div></aside></div></div>`;

  // A zero here would read as "none", when it only means that we have none.
  const holds = [h.witnesses.length && plural(h.witnesses.length, 'witness', 'witnesses'), uniqueDocs.length && plural(uniqueDocs.length, 'document')].filter(Boolean).join(', ');
  const told = [calledOff && `Listed as ${h.status.toLowerCase()}.`, `${committee}, ${longDate(h.date)}.`, holds && `${holds}.`].filter(Boolean).join(' ');
  return page(site, { title: `${calledOff ? `${h.status}: ` : ''}${h.title}, ${longDate(h.date)}`, description: told, path: hearingPath(h), nav: 'Hearings', body });
}
