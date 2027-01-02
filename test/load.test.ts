import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, billsNamed, isRegistration, misnumbered, namesAnother, plainTitle, replaces, slip } from '../src/lobbying.ts';
import { houseNeeds, bestSource, billsFrom, hearingsFrom, memberFrom, namesOf, titlesOf, votesFrom, withoutTitle, meetingType, withoutMarks } from '../src/load.ts';

import { listedByFirstName, nameThen, nameThenAndNow } from '../src/facts.ts';

const TODAY = '2026-12-25';
const NONE = { members: [], actions: [], cosponsors: [], versions: [], summaries: [], estimates: [] };
const BILL = { bill_id: '119-hr-7866', bill_type: 'hr', bill_number: '7866', title: 'American Lending Fairness Act of 2026', introduced_date: '2026-03-09', latest_action_text: 'Introduced', sponsor_bioguide_id: 'D000626', sponsor_full_name: 'Rep. Davidson, Warren [R-OH-8]' };

test('a name in the catalog’s form becomes a plain name, party and state', () => {
  assert.deepEqual(memberFrom('D000626', 'Rep. Davidson, Warren [R-OH-8]', new Map()), { id: 'D000626', name: 'Warren Davidson', party: 'R', state: 'OH' });
  assert.equal(memberFrom('X', 'Sen. Grassley, Chuck [R-IA]', new Map([['X', 'Chuck Grassley']])).name, 'Chuck Grassley');
});
test('numbers held for the Speaker are left out, and so are withdrawn names and impossible dates', () => {
  const [bill, ...rest] = billsFrom({
    ...NONE,
    bills: [BILL, { bill_id: '119-hr-6', bill_type: 'hr', bill_number: '6', title: 'Reserved for the Speaker.' }],
    cosponsors: [{ bill_id: BILL.bill_id, bioguide_id: 'A', full_name: 'Rep. Barr, Andy [R-KY-6]', party: 'R', state: 'KY' }, { bill_id: BILL.bill_id, bioguide_id: 'B', full_name: 'Rep. Gone, Al [D-NY-1]', sponsorship_withdrawn_date: '2026-05-01' }],
    actions: [{ bill_id: BILL.bill_id, action_index: 1, action_date: '2066-01-01', action_text: 'Impossible' }, { bill_id: BILL.bill_id, action_index: 0, action_date: '2026-03-09', action_text: 'Introduced in House' }],
  }, 119, TODAY);
  assert.equal(rest.length, 0);
  assert.deepEqual(bill!.cosponsors.map((c) => c.name), ['Andy Barr']);
  assert.deepEqual(bill!.actions.map((a) => a.text), ['Introduced in House']);
});
test('a summary loses only its opening title', () => {
  assert.equal(withoutTitle('<p><strong>Some Act</strong></p><p>This bill <strong>bans</strong> it.</p>').replace(/<\/?p>/g, ''), 'This bill <strong>bans</strong> it.');
  assert.equal(withoutTitle('<p>This bill bans it.</p>'), '<p>This bill bans it.</p>');
});
test('the House rule is worked out from the question, and the Speaker election is not a yes or no vote', () => {
  const row = { vote_id: '119-house-2-366', chamber: 'house', roll_number: '366', vote_day: '2026-12-16', question: 'On Motion to Suspend the Rules and Pass, as Amended', result: 'Failed', yea: 205, nay: 216, bill_id: '119-hr-11244' };
  const votes = votesFrom([row, { ...row, vote_id: '119-house-1-2', question: 'Election of the Speaker', yea: null, nay: null }], 119, TODAY);
  assert.equal(votes.length, 1);
  assert.equal(votes[0]!.required, '2/3');
  assert.equal(votesFrom([{ ...row, chamber: 'senate', source_url: 'https://www.senate.gov/a/vote_1.xml' }], 119, TODAY)[0]!.url, 'https://www.senate.gov/a/vote_1.htm');
});
test('documents join by position, replaced witness rows are dropped, and times are Eastern', () => {
  const [hearing] = hearingsFrom({
    meetings: [{ event_id: 119522n, title: 'Economy', chamber: 'house', meeting_date: new Date('2026-09-02'), congress_gov_meeting_type: 'Hearing', status: 'Scheduled', committees: [{ system_code: 'hsba00' }], subject_keys: ['119-hr-7866', '119-pn-12'], sittings: [{ start: new Date('2026-09-02T14:00:00Z'), place: '2128 Rayburn' }] }],
    coverage: [{ event_id: 119522n, aspect: 'transcript', state: 'not_stated' }],
    witnesses: [
      { witness_key: 'w1', event_id: 119522n, name: 'Darrick Hamilton', organization: 'The New School', superseded_by: null, panel_order: 1, display_order: 2 },
      { witness_key: 'w0', event_id: 119522n, name: 'Heath Tarbert', superseded_by: null, panel_order: 1, display_order: 1 },
      { witness_key: 'old', event_id: 119522n, name: 'Heath Talbert', superseded_by: 'w0' },
    ],
    committees: [{ system_code: 'hsba00', name: 'Financial Services Committee', chamber: 'house' }], recordings: [{ video_key: 'youtube:kX', event_ids: [119522n] }],
    documents: [
      { filename: 'other.pdf', congress: 118 },
      { filename: 'x.pdf', title: 'Professor Darrick Hamilton', congress: 119, document_kind: ['witness-statement'], meeting_keys: ['119522', '119522'], witness_keys: ['w1'] },
      { filename: 'x-dup.pdf', title: 'Professor Darrick Hamilton', congress: 119, document_kind: ['witness-statement'], meeting_keys: ['119522'], witness_keys: ['w1'] },
    ],
    sources: [
      { list_row: 1, url: 'https://www.congress.gov/x.pdf', is_saved: true },
      { list_row: 1, url: 'https://docs.house.gov/x.pdf', is_saved: false },
      { list_row: 2, url: 'https://docs.house.gov/x.pdf', is_saved: true },
    ],
  }, 119, TODAY);
  assert.deepEqual(hearing!.witnesses.map((w) => w.name), ['Heath Tarbert', 'Darrick Hamilton']);
  assert.deepEqual(hearing!.witnesses[1]!.documents, [{ kind: 'Written statement', url: 'https://docs.house.gov/x.pdf' }]);
  assert.equal(hearing!.documents.length, 1);
  assert.equal(hearing!.documents[0]!.title, 'Darrick Hamilton');
  assert.deepEqual([hearing!.start, hearing!.committees, hearing!.billIds], ['10:00 a.m.', ['House Financial Services Committee'], ['119-hr-7866']]);
  assert.equal(bestSource([]), undefined);
});
test('the House needs two-thirds to expel a member or change the Constitution', () => {
  const agree = 'On Agreeing to the Resolution';
  assert.equal(houseNeeds(agree, 'Providing for the expulsion of Representative George Santos from the United States House of Representatives'), '2/3');
  assert.equal(houseNeeds('On Passage', 'Proposing an amendment to the Constitution of the United States'), '2/3');
  assert.equal(houseNeeds('On Motion to Suspend the Rules and Pass', 'Any Act'), '2/3');
  assert.equal(houseNeeds(agree, 'whether sufficient grounds exist to exercise its Constitutional power to impeach'), '1/2');
  assert.equal(houseNeeds('On Ordering the Previous Question', 'Providing for the expulsion of Representative George Santos'), '');
});
test('House Clerk vote_type sets 2/3, 3/5 and quorum directly and falls back otherwise', () => {
  assert.equal(houseNeeds('On Agreeing to the Resolution', 'Same-day consideration', '2/3 YEA-AND-NAY'), '2/3');
  assert.equal(houseNeeds('On Passage', 'Overriding the veto', '2/3 RECORDED VOTE'), '2/3');
  assert.equal(houseNeeds('On Passage', 'Tax rate increase', '3/5 YEA-AND-NAY'), '3/5');
  assert.equal(houseNeeds('On Passage', 'Tax rate increase', '3/5 RECORDED VOTE'), '3/5');
  assert.equal(houseNeeds('On Passage', 'Any Act', 'QUORUM'), '');
  assert.equal(houseNeeds('On Passage', 'Any Act', 'quorum'), '');
  assert.equal(houseNeeds('On Ordering the Previous Question', 'Procedural motion', 'YEA-AND-NAY'), '');
  assert.equal(houseNeeds('On Motion to Recommit', 'Procedural motion', 'RECORDED VOTE'), '');
  assert.equal(houseNeeds('On Passage', 'Regular bill', 'YEA-AND-NAY'), '1/2');
  assert.equal(houseNeeds('On Motion to Suspend the Rules and Pass', 'Clerk omitted label', 'YEA-AND-NAY'), '2/3');
  assert.equal(houseNeeds('On Motion to Suspend the Rules and Pass', 'Older snapshot', ''), '2/3');
  assert.equal(houseNeeds('On Passage', 'Proposing an amendment to the Constitution of the United States', ''), '2/3');

  const base = { vote_id: '119-house-2-10', chamber: 'house', roll_number: '10', vote_day: '2026-06-10', question: 'On Passage', result: 'Passed', yea: 250, nay: 166 };
  const parsed = votesFrom([
    { ...base, vote_id: '119-house-2-10', vote_type: '2/3 YEA-AND-NAY', question: 'On Agreeing to the Resolution', vote_desc: 'Same-day rule' },
    { ...base, vote_id: '119-house-2-11', vote_type: '2/3 RECORDED VOTE', question: 'On Passage', vote_desc: 'Expulsion' },
    { ...base, vote_id: '119-house-2-12', vote_type: '3/5 YEA-AND-NAY', vote_desc: 'Tax rate increase' },
    { ...base, vote_id: '119-house-2-13', vote_type: '3/5 RECORDED VOTE', vote_desc: 'Tax rate increase' },
    { ...base, vote_id: '119-house-2-14', vote_type: 'QUORUM', question: 'On Quorum Call' },
    { ...base, vote_id: '119-house-2-15', vote_type: 'quorum', question: 'On Passage' },
    { ...base, vote_id: '119-house-2-16', vote_type: 'YEA-AND-NAY', question: 'On Ordering the Previous Question' },
    { ...base, vote_id: '119-house-2-17', vote_type: 'YEA-AND-NAY', question: 'On Motion to Suspend the Rules and Pass' },
    { ...base, vote_id: '119-house-2-18', vote_type: null, question: 'On Motion to Suspend the Rules and Pass' },
    { ...base, vote_id: '119-house-2-19', question: 'On Passage' },
  ], 119, TODAY);
  assert.deepEqual(
    parsed.map((v) => [v.id, v.required]),
    [
      ['119-house-2-10', '2/3'],
      ['119-house-2-11', '2/3'],
      ['119-house-2-12', '3/5'],
      ['119-house-2-13', '3/5'],
      ['119-house-2-16', ''],
      ['119-house-2-17', '2/3'],
      ['119-house-2-18', '2/3'],
      ['119-house-2-19', '1/2'],
    ],
  );
  // Senate rows are not filtered by House Clerk quorum labels.
  const senate = votesFrom([{ ...base, chamber: 'senate', vote_id: '119-senate-2-1', vote_type: 'QUORUM', majority_requirement: '1/2' }], 119, TODAY);
  assert.equal(senate.length, 1);
  assert.equal(senate[0]!.required, '1/2');
});
test('votesFrom preserves specific motion titles and amendment purposes on procedural votes', () => {
  const rows = [
    {
      vote_id: '119-senate-2-249', chamber: 'senate', roll_number: '249', vote_day: '2026-09-10',
      question: 'On the Amendment', result: 'Amendment Rejected', yea: 45, nay: 53, majority_requirement: '1/2',
      bill_id: '119-s-4668', vote_desc: null, vote_title: 'Booker Amdt. No. 6835',
      documents: [{ title: null }],
      amendments: [{ number: 'S.Amdt. 6835', purpose: 'To establish certain standards with respect to coaches of varsity sports teams.' }],
    },
    {
      vote_id: '119-senate-1-510', chamber: 'senate', roll_number: '510', vote_day: '2025-09-09',
      question: 'On the Motion to Table', result: 'Motion to Table Agreed to', yea: 52, nay: 46, majority_requirement: '1/2',
      bill_id: '119-sres-377', vote_desc: null, vote_title: 'Motion to Table Schumer Point of Order Re: S. Res. 377',
      documents: [{ title: 'An executive resolution authorizing en bloc consideration.' }],
      amendments: [{ number: null, purpose: 'No Statement of Purpose on File.' }],
    },
  ];
  const parsed = votesFrom(rows, 119, TODAY);
  assert.equal(parsed[0]!.subject, 'Booker Amdt. No. 6835 — To establish certain standards with respect to coaches of varsity sports teams.');
  assert.equal(parsed[1]!.subject, 'Motion to Table Schumer Point of Order Re: S. Res. 377');
});
test('a filing names a bill only when its words say so', () => {
  assert.deepEqual(billsNamed('Consumer finance; H.R. 7866 - the American Lending Fairness Act. S.3889 and S. J. Res. 12', 119), ['119-hr-7866', '119-s-3889', '119-sjres-12']);
  assert.deepEqual(billsNamed('U.S. 2026 budget; H.R. 1234 (118th Congress); FY2027; $5 million for S. 5 million', 119), []);
  assert.deepEqual(billsNamed('H.R. 1, One Big Bill (119th Congress)', 119), ['119-hr-1']);
  // From filings: the s of a possessive is not the Senate's.
  assert.deepEqual(billsNamed('the City’s 2026 priorities; the City\'s 2026 agenda; U. S. 2026 plans', 119), []);
  assert.deepEqual(billsNamed('(EPA)\'s 2012 standards; like 401(k)s. 27; USTR\'s s. 301 investigation of China; s. 232 tariffs', 119), []);
  assert.deepEqual(billsNamed('File No. S7-10-21; File Number S7-08-22; (the Bureau)s 2017 payday rule; S. 7.22', 119), []);
  assert.deepEqual(billsNamed('H.R. 2559 AACOM 125th Anniversary Resolution', 119), ['119-hr-2559']);
  assert.deepEqual(billsNamed('HR 2773\'S 2372; ([s.175]) (h.r. 641); S.232 - Preventing Algorithmic Collusion Act', 119), ['119-hr-2773', '119-s-2372', '119-s-175', '119-hr-641', '119-s-232']);
  assert.deepEqual(billsNamed('FY27 appropriations, S. 2026, and \'S. 5\'', 119), ['119-s-2026', '119-s-5']);
  assert.deepEqual([billsNamed('H.R. 1 (120th Congress)', 119), billsNamed('H.R. 1 (120th Congress)', 120)], [[], ['120-hr-1']]);
  assert.match(around(`${'word '.repeat(100)}H.R. 7866 lending ${'word '.repeat(100)}`, '119-hr-7866'), /^….*H\.R\. 7866 lending/);
});

test('a registration filed later in the quarter does not replace the report', () => {
  const [report, amended, registration] = [{ posted: '2026-04-10', registration: isRegistration('Q1') }, { posted: '2026-04-20', registration: isRegistration('1A') }, { posted: '2026-05-01', registration: isRegistration('RR') }];
  assert.ok(!replaces(registration, report));
  assert.ok(replaces(report, registration));
  assert.ok(replaces(amended, report) && !replaces(report, amended));
  assert.ok(replaces(registration));
});
test('a filing that gives the number another title is about another bill', () => {
  const titles = ['To codify Executive Order 14319 relating to preventing woke AI'];
  assert.ok(namesAnother('H. R. 4873 Food Supply Chain Capacity and Resiliency Act', '119-hr-4873', titles));
  assert.ok(!namesAnother('H.R. 7866 - American Lending Fairness Act of 2026', '119-hr-7866', ['American Lending Fairness Act of 2026']));
  assert.ok(!namesAnother('H.R. 4873, H.R. 12', '119-hr-4873', titles));
});
test('a bill known by a short name keeps it when its official title is a description', () => {
  assert.deepEqual(titlesOf({ title: 'An act to provide for reconciliation pursuant to title II of H. Con. Res. 14.', title_history: [{ title: 'One Big Beautiful Bill Act', title_type: 'Short Title(s) as Passed House', update_date: '2025-05-22' }, { title: 'Part of it Act', title_type: 'Short Title(s) as Passed House for portions of this bill', update_date: '2025-06-01' }] }),
    { title: 'One Big Beautiful Bill Act', officialTitle: 'An act to provide for reconciliation pursuant to title II of H. Con. Res. 14' });
});
test('a stray year left from a split title is dropped', () => {
  assert.equal(withoutTitle('<p><strong>Some Act of </strong><strong>2025</strong></p><p>This bill bans it.</p>').replace(/<[^>]+>/g, ''), 'This bill bans it.');
});
test('a Senate hearing filed only as a meeting is still a hearing', () => {
  assert.equal(meetingType('Meeting', 'Hearings to examine the state of community banks.'), 'Hearing');
  assert.equal(meetingType('Meeting', 'Business meeting to consider pending nominations.'), 'Business meeting');
  assert.equal(meetingType('Meeting', 'An oversight hearing to examine the Federal Communications Commission.'), 'Hearing');
  assert.equal(meetingType('Meeting', 'To receive a closed briefing on Iran.'), 'Briefing');
  assert.equal(meetingType('Meeting', 'Markup of S. 1 and other matters'), 'Markup');
  // Nothing says what these were, so the page must not either.
  assert.equal(meetingType('HMTG', 'Organizational meeting'), 'Meeting');
  assert.equal(meetingType('Meeting', 'The future of rural hearing care'), 'Meeting');
  assert.equal(meetingType('HMKP', 'Hearing room markup'), 'Markup');
  assert.equal(meetingType('Open Hearing', 'Nominations'), 'Hearing');
  assert.equal(meetingType('Closed Markup Session', 'Intelligence Authorization Act'), 'Closed markup');
});
test('a filing that gives another bill’s exact title is not matched by its wrong number', () => {
  const owners = new Map(([
    ['Marine Energy Research and Development Act of 2019', '116-hr-3203'], ['Protecting Access to Rural Therapy Services Act', '114-s-257'],
    ['Lower Costs, More Cures Act of 2021', '117-hr-19'], ['Public Land Search and Rescue Act', '118-hr-439'],
  ] as const).map(([title, id]) => [plainTitle(title), [id]]));
  const says = (text: string, bill: string, title: string) => misnumbered(text, bill, [title], owners);
  assert.equal(says('(H.R. 3023 and S. 1821 - Marine Energy Research and Development Act)', '116-hr-3023', 'Secure Our Schools Today Act of 2019'), 'slip');
  assert.equal(says('S. 257 / H.R. 1611: Protecting Access to Rural Therapy Services Act', '117-s-257', 'BOLIVAR Act'), 'other');
  // A number that is far off, no title, or the bill's own title nearby is not enough to drop it.
  assert.equal(says('H.R. 22/S. 2164, the Lower Costs, More Cures Act', '117-hr-22', 'Congressional Budget Justification Transparency Act of 2021'), undefined);
  assert.equal(says('H.R. 3023, H.R. 3203', '116-hr-3023', 'Secure Our Schools Today Act of 2019'), undefined);
  assert.equal(says('FY 2024 Appropriations HR 4394, HR 4394, Public Land Search and Rescue Act', '118-hr-4394', 'Energy and Water Development and Related Agencies Appropriations Act, 2024'), undefined);
  // A bill known only by its long title may have this name too.
  assert.equal(says('H.R. 3023, Marine Energy Research and Development Act', '116-hr-3023', 'To amend the Energy Policy Act to support research.'), undefined);
  assert.deepEqual([['1-hr-3023', '1-hr-3203'], ['1-hr-656', '1-hr-6566'], ['1-hr-466', '1-s-466'], ['1-s-3375', '1-s-3325'], ['1-hr-22', '1-hr-19'], ['1-hr-12', '1-s-13']].map(([a, b]) => slip(a!, b!)), [true, true, true, true, false, false]);
});
test('a document name loses the marks before it, and nothing else', () => {
  assert.equal(withoutMarks(':: H. Rept. 118-886'), 'H. Rept. 118-886');
  assert.equal(withoutMarks('• Rules Committee Print 118-12'), 'Rules Committee Print 118-12');
  assert.equal(withoutMarks('[Discussion Draft] H.R. 1'), '[Discussion Draft] H.R. 1');
});
test('the bills tied to a bill are read once each, with how they are tied', () => {
  const tie = (number: string, ...types: string[]): object => ({ bill_type: 'S', congress: '119', number, relationship_details: types.map((type) => ({ type, identifiedBy: 'CRS' })) });
  const [bill] = billsFrom({ ...NONE, bills: [{ ...BILL, related_bills: [tie('12', 'Related bill', 'Identical bill'), tie('9', 'Procedurally-related'), tie('7', 'Contained in public law', 'Identical bill'), tie('8', 'Related bill', 'Contained in public law'), { bill_type: 'HR', congress: '119', number: '7866' }, { number: '' }] }] }, 119, TODAY);
  assert.deepEqual(bill!.related, [{ id: '119-s-12', tie: 'same' }, { id: '119-s-9', tie: 'other' }, { id: '119-s-7', tie: 'same' }, { id: '119-s-8', tie: 'within' }]);
});

const PRINTED: Record<string, string> = { IH: 'Short Title(s) as Introduced', EH: 'Short Title(s) as Passed House', RFS: 'Short Titles from RFS (Referred to Senate) bill text', EAS: 'Short Title(s) from Engrossed Amendment Senate bill text', EAH: 'Short Title(s) from Engrossed Amendment House bill text', ES: 'Short Title(s) as Passed Senate', RS: 'Short Title(s) as Reported to Senate', ENR: 'Short Titles from ENR (Enrolled) bill text' };
const renamed = (type: string, title: string, ...printed: [string, ...string[]][]) =>
  ({ type: type.toLowerCase(), title, ...namesOf({ bill_type: type, title_history: printed.flatMap(([code, ...names]) => names.map((n) => ({ title: n, title_type: PRINTED[code] }))) }, title) });
test('a vote keeps the name of the text it was on when the other chamber puts a different bill under the number', () => {
  const health = 'Lower Health Care Premiums for All Americans Act';
  const parks = { ...renamed('HR', 'America the Beautiful Act', ['ENR', 'America the Beautiful Act'], ['EAS', 'America the Beautiful Act'], ['EH', health], ['IH', health]), actions: [{ date: '2026-12-15', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.' }] };
  assert.deepEqual(parks.earlierName, { name: health, when: 'when the House passed it' });
  assert.equal(parks.replaced, true);
  const on = (date: string, chamber: 'House' | 'Senate', question: string) => ({ date, chamber, question });
  assert.equal(nameThen(parks, on('2025-12-17', 'House', 'On Passage')), health);
  assert.equal(nameThenAndNow(parks, on('2025-12-17', 'House', 'On Motion to Recommit')), `${health} (now America the Beautiful Act)`);
  for (const later of [on('2026-12-15', 'Senate', 'On Passage of the Bill'), on('2026-12-15', 'House', 'On Motion to Concur in the Senate Amendment'), on('2026-12-21', 'House', 'On Passage')]) assert.equal(nameThenAndNow(parks, later), 'America the Beautiful Act');
  // A hearing has no question, only a day.
  assert.equal(nameThen(parks, { date: '2025-12-16' }), health);
});
test('a bill still listed by its first name shows the other chamber’s name on that chamber’s votes', () => {
  const access = 'Veterans Accessibility Advisory Committee Act of 2025';
  const save = { ...renamed('S', access, ['EAH', 'Safeguard American Voter Eligibility Act', 'SAVE America Act'], ['ES', access], ['IH', access]), actions: [{ date: '2026-02-11', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 69).' }] };
  assert.equal(save.earlierName, undefined);
  assert.equal(save.nameIn?.House, 'SAVE America Act');
  assert.equal(nameThenAndNow(save, { date: '2026-02-11', chamber: 'House', question: 'On Passage' }), `SAVE America Act (listed as ${access})`);
  assert.equal(nameThen(save, { date: '2026-03-26', chamber: 'Senate', question: 'On the Cloture Motion' }), 'SAVE America Act');
  assert.equal(nameThen(save, { date: '2025-12-01', chamber: 'Senate', question: 'On Passage of the Bill' }), access);
});
test('a year, a long form or a longer name of the same bill is not another name', () => {
  assert.deepEqual(renamed('HR', 'NORRA of 2025', ['EH', 'No Rogue Rulings Act of 2025', 'NORRA of 2025'], ['IH', 'No Rogue Rulings Act']), { type: 'hr', title: 'NORRA of 2025' });
  assert.deepEqual(renamed('HR', 'Pit River Land Transfer Act of 2026', ['EAS', 'Pit River Land Transfer Act of 2026'], ['EH', 'Pit River Land Transfer Act of 2025']), { type: 'hr', title: 'Pit River Land Transfer Act of 2026' });
  // Renamed before any chamber voted: the old name helps people find it, and no vote carries it.
  const boxed = renamed('HR', 'Federal Working Animal Protection Act', ['EH', 'Federal Working Animal Protection Act'], ['IH', 'BOWOW Act']);
  assert.deepEqual([boxed.nameIn, boxed.earlierName, boxed.replaced], [undefined, { name: 'BOWOW Act', when: 'when it was introduced' }, undefined]);
  // Only a long official title is on record as today's, so nothing shows that a name was dropped.
  assert.deepEqual(renamed('HR', 'Making appropriations for national security', ['EH', 'National Security Appropriations Act, 2027']), { type: 'hr', title: 'Making appropriations for national security' });
});
test('a bill reused for a bigger one keeps its first name until the chambers swap the text', () => {
  const [haiti, budget] = ['Haiti Development, Accountability, and Institutional Transparency Initiative Act', 'Consolidated Appropriations Act, 2022'];
  const bill = { ...renamed('HR', budget, ['ENR', budget], ['EAH', budget], ['EAS', haiti], ['EH', haiti], ['IH', haiti]), actions: [
    { date: '2022-03-10', text: 'Resolving differences -- Senate actions: Senate agreed to the House amendment to the Senate amendment to H.R. 2471 by Yea-Nay Vote. 68 - 31.' },
    { date: '2022-03-09', text: 'Resolving differences -- House actions: On motion that the House agree with an amendment to the Senate amendment Agreed to by the Yeas and Nays: 260 - 171 (Roll no. 66).' },
    { date: '2022-01-13', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.' },
    { date: '2021-06-29', text: 'Passed/agreed to in House: On motion to suspend the rules and pass the bill, as amended Agreed to by the Yeas and Nays: (2/3 required): 319 - 105 (Roll no. 188).' },
  ] };
  const on = (date: string, chamber: 'House' | 'Senate', question: string) => nameThenAndNow(bill, { date, chamber, question });
  assert.equal(on('2021-06-29', 'House', 'On Motion to Suspend the Rules and Pass, as Amended'), `${haiti} (now ${budget})`);
  assert.equal(on('2022-03-09', 'House', 'On Motion to Concur in the Senate Amendment with an Amendment'), budget);
  assert.equal(on('2022-03-10', 'Senate', 'On the Motion to Concur in the House Amendment to the Senate Amendment to H.R. 2471'), budget);
  assert.equal(listedByFirstName(bill), false);
});
test('the second chamber votes on the first one’s bill until it passes its own version', () => {
  const [short, long] = ['Continuing Appropriations and Extensions Act, 2026', 'Continuing Appropriations, Agriculture, Legislative Branch, Military Construction and Veterans Affairs, and Extensions Act, 2026'];
  const bill = { ...renamed('HR', long, ['ENR', long], ['EAS', long], ['EH', short], ['IH', short]), actions: [{ date: '2025-11-10', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 60 - 40.' }] };
  const on = (date: string, question: string) => nameThen(bill, { date, chamber: 'Senate', question });
  assert.deepEqual([on('2025-09-19', 'On Passage of the Bill'), on('2025-09-30', 'On the Cloture Motion'), on('2025-11-10', 'On Passage of the Bill')], [short, short, long]);
});
test('an answer from the other chamber the same day settles the name, and a motion only offered does not', () => {
  const [trade, budget] = ['United States-Mexico Economic Partnership Act', 'Consolidated Appropriations Act, 2021'];
  const bill = { ...renamed('HR', budget, ['ENR', budget], ['EAH', budget], ['EAS', trade], ['EH', trade], ['IH', trade]), actions: [
    { date: '2020-12-21', text: 'Resolving differences -- House actions: On motion that the House agree with an amendment to the Senate amendment Agreed to by the Yeas and Nays: 327 - 85 (Roll no. 250).' },
    { date: '2020-01-15', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.' },
  ] };
  const senate = { date: '2020-12-21', chamber: 'Senate' as const };
  assert.equal(nameThen(bill, { ...senate, question: 'On the Cloture Motion' }), budget);
  const [access, save] = ['Veterans Accessibility Advisory Committee Act of 2025', 'SAVE America Act'];
  const offered = { ...renamed('S', access, ['EAH', save], ['ES', access], ['IH', access]), actions: [
    { date: '2026-03-20', text: 'Motion by Senator Thune to concur in the House amendment to S. 1383 with an amendment (SA 4400) made in Senate.' },
    { date: '2026-02-11', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 69).' },
  ] };
  assert.equal(nameThen(offered, { date: '2026-03-26', chamber: 'Senate', question: 'On the Cloture Motion' }), save);
  assert.equal(nameThen(offered, { date: '2026-03-26', chamber: 'Senate', question: 'On the Motion to Concur in the House Amendment to S. 1383 with an Amendment' }), save);
});
test('a version answered with changes on the day it passed keeps its own name', () => {
  const bill = { ...renamed('HR', 'Third Act', ['ENR', 'Third Act'], ['EAH', 'Third Act'], ['EAS', 'Second Act'], ['EH', 'First Act'], ['IH', 'First Act']), actions: [
    { date: '2026-12-21', text: 'Resolving differences -- House actions: On motion that the House agree with an amendment to the Senate amendment Agreed to by the Yeas and Nays: 300 - 100 (Roll no. 9).' },
    { date: '2026-12-21', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 60 - 39.' },
  ] };
  const on = (question: string) => nameThen(bill, { date: '2026-12-21', chamber: 'Senate', question });
  assert.deepEqual([on('On Passage of the Bill'), on('On the Motion to Concur in the House Amendment')], ['Second Act', 'Third Act']);
});
test('a rejected or recommitted conference report does not switch the bill name', () => {
  const base = { ...renamed('HR', 'Third Act', ['ENR', 'Third Act'], ['EAH', 'Third Act'], ['EAS', 'Second Act'], ['EH', 'First Act'], ['IH', 'First Act']) };
  const passed = { date: '2026-12-01', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 60 - 39.' };
  for (const action of [
    'Conference report not agreed to in House by Yea-Nay Vote: 180 - 240 (Roll no. 12).',
    'Motion to recommit the conference report agreed to in House.',
  ]) {
    const bill = { ...base, actions: [{ date: '2026-12-10', text: action }, passed] };
    assert.equal(nameThen(bill, { date: '2026-12-12', chamber: 'Senate', question: 'On the Cloture Motion' }), 'Second Act', action);
  }
});
