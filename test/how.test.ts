import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageOf, howPage, share } from '../src/pages/how.ts';
import type { Site } from '../src/pages/layout.ts';
import { viewOf } from '../src/view.ts';
import { WORDS, wordsIn } from '../src/words.ts';
import { earlier, hearing, records } from './records.ts';

test('official steps are matched to the right words', () => {
  const cases: [string, string[]][] = [
    ['Placed on the Union Calendar, Calendar No. 762.', ['union-calendar']],
    ['Placed on Senate Legislative Calendar under General Orders. Calendar No. 12.', ['senate-calendar']],
    ['Ordered to be Reported (Amended) by the Yeas and Nays: 31 - 18.', ['ordered-reported', 'yeas-and-nays']],
    ['Reported (Amended) by the Committee on Financial Services. H. Rept. 119-893.', ['reported', 'report-number']],
    ['Motion to reconsider laid on the table Agreed to without objection.', ['reconsider', 'unanimous-consent']],
    ['On motion to table Agreed to by voice vote.', ['table', 'voice-vote']],
    ['Read twice and referred to the Committee on Finance.', ['read-twice', 'referred']],
    ['Cloture on the motion to proceed to the measure not invoked in Senate.', ['cloture', 'motion-to-proceed']],
    ['Message on Senate action sent to the House.', ['message']],
    ['Senate Committee on Finance discharged by Unanimous Consent.', ['discharged', 'unanimous-consent']],
    // These look like the terms above, and mean something else.
    ['Subcommittee on National Parks, Forests, and Public Lands Discharged.', []],
    ['Subcommittee for Indigenous Peoples of the United States Discharged.', []],
    ['Failed to report favorably.', []],
    ['Rules Committee Resolution H. Res. 992 Reported to House.', ['rule']],
    ['Mr. Steil asked unanimous consent to discharge from committee and consider.', []],
    ['Motion to reconsider laid upon the table. Objection heard.', []],
    ['Veto message received in Senate. Ordered held at the desk.', []],
    ['Ordered to be Reported in the Nature of a Substitute by Voice Vote.', ['ordered-reported', 'substitute', 'voice-vote']],
    ['On motion to suspend the rules and pass the bill Agreed to by the Yeas and Nays: (2/3 required): 413 - 10 (Roll no. 377). (text: CR H1201-1203)', ['suspend-the-rules', 'yeas-and-nays', 'two-thirds', 'roll-number', 'congressional-record']],
  ];
  for (const [step, words] of cases) assert.deepEqual(wordsIn(step), words, step);
});
test('ordinary sentences are not mistaken for official words', () => {
  assert.deepEqual(wordsIn('12 groups reported lobbying on this bill. H. Con. Res. 5 is a concurrent matter, reported in May.'), []);
});
test('every word has its own address, and no pattern shifts the ones after it', () => {
  assert.equal(new Set(WORDS.map((w) => w.id)).size, WORDS.length);
  for (const w of WORDS) assert.equal(new RegExp(`${w.find}|`).exec('')!.length, 1, w.id);
});
test('the table of gaps counts only meetings that were held', () => {
  const off = { ...hearing, id: '1', status: 'Postponed', witnesses: [], documents: [], recordings: [] };
  const found = coverageOf(viewOf({ ...records, hearings: [hearing, off] }));
  assert.deepEqual([found.hearings, found.witnesses, found.transcripts], [1, 1, 0]);
  assert.deepEqual([share(999, 1000), share(1, 1000), share(0, 5), share(0, 0), share(5, 5)], ['99%', 'Under 1%', '0%', 'None yet', '100%']);
});
test('the page explains every word', () => {
  const site: Site = { congress: 119, ended: false, current: 119, congresses: [119, 118], base: '/', origin: 'https://x', asOf: '2026-12-23', releases: [], assets: { css: '', js: '' } };
  const page = howPage(site, [records, earlier].map((r) => coverageOf(viewOf(r))));
  for (const w of WORDS) assert.ok(page.includes(`id="word-${w.id}"`), w.id);
  assert.doesNotMatch(page, /release <span class="num">/);

  const withReleases = howPage({
    ...site,
    releases: [
      { catalog: 'GovData Atlas', id: 'abcdef0123456789' },
      { catalog: 'Congressional Tech', id: '9876543210fedcba' },
    ],
  }, [records, earlier].map((r) => coverageOf(viewOf(r))));
  const sources = /<section[^>]*id="sources"[\s\S]*?<\/section>/.exec(withReleases)?.[0] ?? '';
  const footer = /<footer[\s\S]*?<\/footer>/.exec(withReleases)?.[0] ?? '';
  assert.match(sources, /Congressional Tech release <span class="num">9876543210fe<\/span> · GovData Atlas release <span class="num">abcdef012345<\/span>/);
  assert.doesNotMatch(footer, /release <span class="num">/);
});
