import assert from 'node:assert/strict';
import { test } from 'node:test';
import { committeeTally, congressOn, dayWithin, decode, didPass, isPassage, opening, ordinal, standingOf, tieBroken, voteQuestion, votesNeeded, yearsOf } from '../src/facts.ts';
import { defense, files, lending, nasa, votes } from './records.ts';

const of = (b: typeof lending) => standingOf(b, votes.filter((v) => v.billId === b.id));
const states = (b: typeof lending) => of(b).steps.map((s) => s.state);

test('a bill on the calendar is waiting for its own chamber', () => {
  assert.equal(of(lending).group, 'floor');
  assert.deepEqual(states(lending), ['done', 'waiting', 'ahead', 'ahead']);
  assert.deepEqual(committeeTally(lending.actions), { yes: 31, no: 18, date: '2026-09-16' });
});
test('a vetoed bill that became law is a law, not a stopped bill', () => {
  assert.equal(of(files).label, 'Law, over a veto');
  assert.equal(of(files).law, 'Public Law 119-164');
  assert.equal(of(files).steps[1]!.text, 'Overrode the veto, 415 to 5');
});
test('passing the Senate without a recorded vote still counts', () => {
  assert.equal(of(nasa).group, 'president');
  assert.equal(of(nasa).steps[2]!.text, 'Passed without a recorded vote');
});
test('a failed vote stops a bill even when no action says so', () => {
  assert.equal(of(defense).label, 'Failed in the House');
  assert.deepEqual(states(defense), ['done', 'stopped', 'ahead', 'ahead']);
});
test('a bill nobody has acted on is in committee, and a simple resolution has no second chamber', () => {
  assert.equal(standingOf({ ...lending, actions: [] }).group, 'committee');
  const resolution = { ...lending, type: 'hres', actions: [{ date: '2025-02-01', text: 'Passed/agreed to in House: On agreeing to the resolution Agreed to by voice vote.' }] };
  assert.equal(standingOf(resolution).label, 'Agreed to in the House');
  assert.equal(standingOf(resolution).steps.length, 2);
});
test('dates outside this Congress, or in the future, are dropped', () => {
  assert.equal(dayWithin('2066-01-01', 119, '2026-12-25'), undefined);
  assert.equal(dayWithin('2024-12-31', 119, '2026-12-25'), undefined);
  assert.equal(dayWithin(new Date('2026-12-17T00:00:00Z'), 119, '2026-12-25'), '2026-12-17');
});
test('the votes needed follow the rule the record states', () => {
  assert.equal(votesNeeded({ chamber: 'House', required: '2/3', yes: 250, no: 173 }), 282);
  assert.equal(votesNeeded({ chamber: 'House', required: '3/5', yes: 250, no: 165 }), 249);
  assert.equal(votesNeeded({ chamber: 'House', required: '3/5', yes: 250, no: 166 }), 250);
  assert.equal(votesNeeded({ chamber: 'Senate', required: '3/5', yes: 56, no: 42 }), 60);
  assert.equal(votesNeeded({ chamber: 'House', required: 'YEA-AND-NAY', yes: 218, no: 205 }), 212);
  assert.equal(votesNeeded({ chamber: 'House', required: '', yes: 218, no: 205 }), undefined);
});
test('debate and nominee votes are not votes on passing a bill', () => {
  assert.ok(isPassage({ question: 'On Motion to Suspend the Rules and Pass, as Amended' }));
  for (const question of ['On the Cloture Motion', 'On Motion to Recommit', 'On Ordering the Previous Question', 'On the Nomination', 'On the Amendment']) assert.ok(!isPassage({ question }), question);
  assert.ok(!didPass({ result: 'Nomination Rejected' }));
  assert.ok(didPass({ result: 'Veto Overridden' }));
  assert.equal(voteQuestion({ question: 'On Passage' }), 'Pass it');
});
test('text helpers', () => {
  assert.equal(ordinal(119), '119th');
  assert.equal(opening('<p>One &amp; two.</p>'), 'One & two.');
  assert.ok(opening('word '.repeat(200)).length < 325);
});
test('opening skips abbreviations mid-sentence while keeping real sentence ends', () => {
  // U.S. mid-sentence must not truncate backward or in forward look-ahead.
  assert.equal(
    opening('This bill sets new standards. It directs the U.S. Department of Energy to review grid reliability every year.', 58),
    'This bill sets new standards.',
  );
  assert.equal(
    opening('This bill directs the U.S. Department of Energy to review grid reliability. It expires in 2030.', 50),
    'This bill directs the U.S. Department of Energy to review grid reliability.',
  );
  // U.S. followed by non-sentence capitalized acronym ("IT") stays mid-sentence.
  assert.equal(
    opening('This bill secures the U.S. IT sector against attacks. It requires annual reports.', 40),
    'This bill secures the U.S. IT sector against attacks.',
  );
  // Non-U.S. hyphenated prefix stays mid-sentence even before a capitalized word.
  assert.equal(
    opening('This bill applies to non-U.S. Entities operating abroad. It starts in 2027.', 40),
    'This bill applies to non-U.S. Entities operating abroad.',
  );
  // U.S. at the real end of a sentence is recognized as a break.
  assert.equal(
    opening('This bill protects factories operating in the U.S. It also expands energy credits for small towns across the country.', 65),
    'This bill protects factories operating in the U.S.',
  );
  assert.equal(
    opening('This bill covers goods manufactured in the U.S. The bill also creates a grant program for domestic suppliers.', 60),
    'This bill covers goods manufactured in the U.S.',
  );
  // Dot landing exactly at limit - 1 keeps the sentence end cleanly.
  const exact = 'This bill protects factories in the U.S. The bill also funds roads.';
  assert.equal(opening(exact, exact.indexOf('U.S.') + 4), 'This bill protects factories in the U.S.');
  // U.S.C., D.C., Sec., Secs., No. mid-sentence vs real sentence ends.
  assert.equal(
    opening('This is the first sentence. This bill amends 42 U.S.C. 1395 to adjust Medicare hospital payment rates nationwide.', 58),
    'This is the first sentence.',
  );
  assert.equal(
    opening('This bill amends 42 U.S.C. 1395. It takes effect in 2027.', 25),
    'This bill amends 42 U.S.C. 1395.',
  );
  assert.equal(
    opening('This bill amends title 5, U.S.C. This bill also raises pay for rural postal workers across several states.', 45),
    'This bill amends title 5, U.S.C.',
  );
  assert.equal(
    opening('This bill funds Washington, D.C. Public Schools to modernize classrooms. It applies through 2030.', 45),
    'This bill funds Washington, D.C. Public Schools to modernize classrooms.',
  );
  assert.equal(
    opening('This bill authorizes funds in Washington, D.C. The bill requires an audit every two years.', 55),
    'This bill authorizes funds in Washington, D.C.',
  );
  assert.equal(
    opening('This bill updates Sec. 101 and Secs. 201 and 202 of Public Law No. 117-169 to clarify eligibility. It starts soon.', 75),
    'This bill updates Sec. 101 and Secs. 201 and 202 of Public Law No. 117-169 to clarify eligibility.',
  );
  // Every abbreviation branch is exercised with a capitalized/digit follower and dot strictly in (limit * 0.4, limit).
  const midSentenceCases: [abbrev: string, sample: string][] = [
    ['H.Res.', 'This measure expresses support under H.Res. 123 for clean water. It ends soon.'],
    ['S.Res.', 'This measure expresses support under S.Res. 5 for rural transit. It ends soon.'],
    ['H.J.Res.', 'This measure disapproves a rule under H.J.Res. 10 from the agency. It ends soon.'],
    ['S.J.Res.', 'This measure disapproves a rule under S.J.Res. 12 from the agency. It ends soon.'],
    ['H.Con.Res.', 'This measure adopts the budget in H.Con.Res. 14 for next year. It ends soon.'],
    ['H. Con. Res.', 'This measure adopts the budget in H. Con. Res. 14 for next year. It ends soon.'],
    ['S.Con.Res.', 'This measure adopts the budget in S.Con.Res. 7 for next year. It ends soon.'],
    ['Pub. L.', 'This measure amends provisions of Pub. L. 118-50 on veterans care. It ends soon.'],
    ['Sept.', 'This program remains authorized until Sept. 30, 2026 under current law. It ends soon.'],
    ['Sep.', 'This program remains authorized until Sep. 30, 2026 under current law. It ends soon.'],
    ['Jan.', 'This program remains authorized until Jan. 3, 2027 under current law. It ends soon.'],
    ['Feb.', 'This program remains authorized until Feb. 14, 2027 under current law. It ends soon.'],
    ['Aug.', 'This program remains authorized until Aug. 1, 2027 under current law. It ends soon.'],
    ['Oct.', 'This program remains authorized until Oct. 1, 2027 under current law. It ends soon.'],
    ['Nov.', 'This program remains authorized until Nov. 5, 2027 under current law. It ends soon.'],
    ['Dec.', 'This program remains authorized until Dec. 31, 2027 under current law. It ends soon.'],
    ['Sec.', 'This bill modifies provisions under Sec. 101 of the current statute. It ends soon.'],
    ['Secs.', 'This bill modifies provisions under Secs. 201 and 202 of current law. It ends soon.'],
    ['No.', 'This bill revises terms in Public Law No. 117-169 on tax reporting. It ends soon.'],
    ['Dr.', 'This bill honors medical pioneer Dr. Jane Doe for public service. It ends soon.'],
    ['Mr.', 'This bill names a post office for Mr. John Smith in Ohio towns. It ends soon.'],
    ['Mrs.', 'This bill names a post office for Mrs. Jane Lee in Maine towns. It ends soon.'],
    ['Ms.', 'This bill names a post office for Ms. Carla Kim in Texas towns. It ends soon.'],
    ['Rep.', 'This bill cites the proposal from Rep. Chip Roy on federal debt. It ends soon.'],
    ['Sen.', 'This bill cites the proposal from Sen. Ted Cruz on space flight. It ends soon.'],
    ['St.', 'This bill funds flood protection in St. Louis along the river. It ends soon.'],
    ['v.', 'This bill responds to the ruling Roe v. Wade from earlier years. It ends soon.'],
    ['F.', 'This bill honors former President John F. Kennedy at the center. It ends soon.'],
    ['e.g.', 'This bill funds local support, e.g. Grants for rural clinics. It ends soon.'],
    ['i.e.', 'This bill funds direct relief, i.e. Loans for small farms. It ends soon.'],
    ['H.R.', 'This bill incorporates language from H.R. 1234 on water systems. It ends soon.'],
    ['P.L.', 'This bill extends authorization from P.L. 117-169 for two years. It ends soon.'],
    ['Inc.', 'This bill awards a contract to Acme Inc. Board for grid repairs. It ends soon.'],
    ['Ltd.', 'This bill awards a contract to Foo Ltd. Partners for rail work. It ends soon.'],
    ['Corp.', 'This bill awards a contract to Bar Corp. Holdings for dam work. It ends soon.'],
    ['Jr.', 'This bill funds programs at King Jr. Center for civic studies. It ends soon.'],
    ['Sr.', 'This bill funds programs at John Sr. Center for civic studies. It ends soon.'],
    ['et al.', 'This bill cites studies by Smith et al. Report on water quality. It ends soon.'],
    ['...', 'This bill reviews several key topics... Additional rules follow. It ends soon.'],
    ['Ave.', 'This bill restores transit along Oak Ave. with new bike lanes. It ends soon.'],
  ];
  for (const [abbrev, sample] of midSentenceCases) {
    const dot = sample.indexOf(abbrev) + abbrev.length - 1;
    const limit = dot + 10;
    assert.ok(dot > limit * 0.4 && dot < limit, `${abbrev}: dot=${dot} limit=${limit}`);
    assert.equal(opening(sample, limit), sample.slice(0, sample.indexOf(' It ends soon.')), abbrev);
  }
  // Lowercase "no." and uppercase single-letter endings still allow a real sentence break before a sentence starter.
  assert.equal(
    opening('The committee voted no. It rejected the amendment after lengthy floor debate.', 30),
    'The committee voted no.',
  );
  assert.equal(
    opening('This bill updates Medicare Part B. The bill also lowers out-of-pocket drug costs.', 40),
    'This bill updates Medicare Part B.',
  );
  // Normal multi-sentence summary cuts cleanly at the last sentence before limit.
  assert.equal(
    opening('First sentence is short. Second sentence adds detail. Third sentence continues for a very long time beyond the limit.', 60),
    'First sentence is short. Second sentence adds detail.',
  );
  // Semicolon break still converts to a period when past 40% of limit.
  assert.equal(
    opening('This bill funds grants for rural clinics; it also expands telehealth coverage across underserved states.', 50),
    'This bill funds grants for rural clinics.',
  );
  // No safe sentence break within 1.6x limit falls back to a word boundary with an ellipsis.
  const noBreak = 'This bill directs the U.S. Department of Energy under Sec. 101 and Public Law No. 117-169 to review U.S. grid standards';
  const truncated = opening(noBreak, 50);
  assert.match(truncated, /…$/);
  assert.ok(!truncated.endsWith('U.S.'));
  assert.ok(!truncated.endsWith('Sec.'));
});

const withActions = (type: string, ...actions: [string, string][]) => standingOf({ ...lending, type, actions: actions.map(([date, text]) => ({ date, text })) });
test('official wording seen in the live tables is read the right way', () => {
  assert.equal(withActions('s', ['2026-06-11', 'Read the second time. Placed on Senate Legislative Calendar under General Orders. Calendar No. 433.']).label, 'Waiting for a Senate vote');
  assert.equal(withActions('hr', ['2026-06-03', 'Rule H. Res. 1333 passed House.']).label, 'In committee');
  assert.equal(withActions('hr', ['2026-05-20', 'Rule H. Res. 1300 passed House.'], ['2026-05-21', 'Failed of passage/not agreed to in House On passage Failed by the Yeas and Nays: 204 - 216 (Roll no. 188).']).label, 'Failed in the House');
  assert.equal(withActions('sres', ['2026-12-20', 'Agreed to in Senate: Submitted in the Senate, considered, and agreed to without amendment by Unanimous Consent.']).label, 'Agreed to in the Senate');
  assert.equal(withActions('hres', ['2025-06-10', 'Pursuant to the provisions of H. Res. 499, H. Res. 492 is considered passed House.']).label, 'Agreed to in the House');
  assert.equal(withActions('s', ['2026-03-11', 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 350.'], ['2026-03-20', 'Referred sequentially to the Committee on Commerce, Science, and Transportation.']).group, 'committee');
  assert.match(withActions('hr', ['2026-09-16', 'Motion to Report Measure Defeated by the Yeas and Nays: 21 - 28.']).sentence, /voted not to send it .* 21 to 28/);
  assert.equal(withActions('hres', ['2026-12-09', 'On motion to table Agreed to by the Yeas and Nays: 232 - 149, 44 Present (Roll no. 344).']).group, 'stopped');
});
test('a measure its chamber set aside is not waiting or in committee', () => {
  const calendar: [string, string] = ['2025-02-26', 'Placed on Senate Legislative Calendar under General Orders. Calendar No. 18.'];
  const tabled = withActions('hres', ['2025-09-17', 'On motion to table the measure Agreed to by the Yeas and Nays: 214 - 213 (Roll no. 270).']);
  assert.deepEqual([tabled.label, tabled.sentence, tabled.steps[1]!.text], ['Set aside in the House', 'The House voted to set it aside on September 17, 2025.', 'Voted to set it aside']);
  const { number } = lending;
  for (const text of ['Laid on the table.', `Pursuant to the provisions of H. Res. 5, H. Res. ${number} is laid on the table.`,
    `UNANIMOUS CONSENT REQUEST - Mr. Roy asked unanimous consent that H. Res. ${number} be laid on the table. Agreed to without objection.`]) {
    assert.equal(withActions('hres', ['2025-09-17', text]).sentence, 'The House set it aside on September 17, 2025 without voting on it.', text);
  }
  assert.equal(withActions('sjres', calendar, ['2025-02-27', 'Indefinitely postponed by Senate by Unanimous Consent.']).label, 'Set aside in the Senate');
  // Other things are tabled too, and other resolutions.
  for (const text of ['On motion to table the measure Failed by the Yeas and Nays: 201 - 214 (Roll no. 5).', 'On motion to table the motion to refer Agreed to by voice vote.',
    'Pursuant to the provisions of H. Res. 5, H. Res. 6 is laid on the table.', `H. Res. ${number} motion to reconsider is laid on the table Agreed to without objection.`]) {
    assert.equal(withActions('hres', ['2025-09-17', text]).label, 'In committee', text);
  }
  assert.equal(withActions('hr', ['2025-09-17', 'Table Motion to Discharge Agreed to by the Yeas and Nays: 217 - 210 (Roll no. 9).']).label, 'In committee');
});
test('a passage the chamber undid does not count, and one after it does', () => {
  const passed = 'Passed/agreed to in Senate: Passed Senate without amendment by Voice Vote.';
  const undone = 'Senate vitiated previous passage. (CR S2502)';
  // As filed: the newest first, also within a day.
  assert.equal(withActions('s', ['2019-04-30', 'Indefinitely postponed by Senate by Unanimous Consent.'], ['2019-04-30', undone], ['2019-04-10', passed]).label, 'Set aside in the Senate');
  assert.equal(withActions('sjres', ['2020-05-21', undone], ['2020-05-20', passed]).label, 'In committee');
  assert.equal(withActions('s', ['2022-08-03', passed], ['2022-08-03', undone], ['2022-08-02', passed]).sentence, 'It passed the Senate on August 3, 2022. It still needs the House.');
  // Folded into another bill after it passed.
  assert.equal(withActions('s', ['2023-07-27', 'Indefinitely postponed by Senate by Unanimous Consent.'], ['2023-07-27', passed]).label, 'Passed the Senate');
});
test('a refused change does not hide the vote that passed the bill', () => {
  const bill = { ...lending, id: '119-hr-6504', number: 6504, actions: [{ date: '2026-01-12', text: 'Passed/agreed to in House: On passage Passed by recorded vote: 345 - 45 (Roll no. 15).' }, { date: '2026-12-10', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.' }] };
  const vote = { ...votes[0]!, billId: bill.id };
  const standing = standingOf(bill, [
    { ...vote, id: 'a', number: 15, date: '2026-01-12', question: 'On Passage', yes: 345, no: 45 },
    { ...vote, id: 'b', number: 383, date: '2026-12-21', question: 'On Motion to Suspend the Rules and Concur in the Senate Amendment', result: 'Failed', yes: 182, no: 150 },
  ]);
  assert.equal(standing.label, 'The chambers disagree');
  assert.equal(standing.steps[1]!.text, 'Passed 345 to 45');
});
test('a level Senate vote that passed was settled by the vice president', () => {
  assert.ok(tieBroken({ chamber: 'Senate', result: 'Bill Passed', yes: 50, no: 50 }));
  assert.ok(!tieBroken({ chamber: 'House', result: 'Failed', yes: 210, no: 210 }));
});
test('text escaped twice is read once', () => assert.equal(decode('CBO&amp;#039;s'), 'CBO\'s'));
test('the steps agree with the sentence when a chamber sets a measure aside or falls short', () => {
  const held = withActions('s', ['2026-07-14', 'Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 52 - 46.'], ['2026-12-20', 'Upon reconsideration, cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 56 - 42.']);
  assert.match(held.sentence, /December 20, 2026/);
  assert.equal(held.steps[1]!.text, 'Held up');
  const aside = withActions('hres', ['2026-12-09', 'On motion to table Agreed to by the Yeas and Nays: 232 - 149, 44 Present (Roll no. 344).']);
  assert.equal(aside.steps[1]!.state, 'stopped');
});
test('a new Congress takes over a week after it starts', () => {
  assert.deepEqual(['2026-12-25', '2027-01-03', '2027-01-10', '2028-12-31', '2029-01-10'].map(congressOn), [119, 119, 120, 120, 121]);
  assert.equal(yearsOf(118), '2023 to 2024');
});
test('a bill signed days after its Congress ended is still a law', () => {
  assert.equal(dayWithin('2025-01-05', 118, '2026-12-25'), undefined);
  assert.equal(dayWithin('2025-01-05', 118, '2026-12-25', 45), '2025-01-05');
  assert.equal(dayWithin('2025-03-05', 118, '2026-12-25', 45), undefined);
});
test('nothing in a Congress that ended is still waiting', () => {
  for (const b of [lending, nasa, defense, { ...lending, actions: [] }]) {
    const s = standingOf(b, votes.filter((v) => v.billId === b.id), true);
    assert.doesNotMatch(`${s.label} ${s.sentence}`, /waiting|still needs|is still|yet/i);
  }
  // With no steps on record, nobody can say where it was.
  assert.equal(standingOf({ ...lending, actions: [] }, [], true).label, 'No later step on record');
});
test('a bill the second chamber changed counts as passed by both from the day the first one accepted that', () => {
  const steps = (...more: [string, string][]) => standingOf({ ...lending, type: 's', actions: [
    ...more, ['2026-12-15', 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 300 - 120 (Roll no. 1).'], ['2026-06-01', 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.'],
  ].map(([date, text]) => ({ date: date!, text: text! })) });
  const agreed = steps(['2026-12-20', 'Resolving differences -- Senate actions: Senate agreed to the House amendment to S. 1 by Yea-Nay Vote. 71 - 27.']);
  assert.deepEqual([agreed.label, agreed.since], ['Agreed to by both chambers', '2026-12-20']);
  assert.equal(steps().since, '2026-12-15');
  // More changes, or a call for a conference, settle nothing. The page still dates them.
  const back = steps(['2026-12-20', 'Resolving differences -- Senate actions: Senate concurred in the House amendment with an amendment by Voice Vote.']);
  assert.deepEqual([back.group, back.label], ['both', 'Back to the House']);
  assert.equal(steps(['2026-12-20', 'Resolving differences -- Senate actions: Senate concurred in the House amendment with an amendment by Voice Vote.']).since, '2026-12-20');
  assert.equal(steps(['2026-12-20', 'Resolving differences -- House actions: On motion that the House insist upon its amendment, and request a conference Agreed to without objection.']).since, '2026-12-20');
});
const steps = (type: string, ...lines: [string, string][]) => ({ ...lending, type, actions: lines.map(([date, text]) => ({ date, text })) });
test('a message between the chambers is not agreement on the text', () => {
  const passed: [string, string][] = [['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']];
  const message: [string, string] = ['2026-03-03', 'Message on Senate action sent to the House.'];
  const amended = standingOf(steps('hr', message, ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.'], ...passed));
  assert.equal(amended.sentence, 'Both chambers passed it, but the Senate changed the text. The House must agree before it goes to the president.');
  const same = standingOf(steps('hr', message, ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.'], ...passed));
  assert.equal(same.sentence, 'Both chambers agreed on the text. It isn’t on record as sent to the president yet.');
  assert.match(standingOf(steps('hr', message, ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate by Voice Vote.'], ...passed)).sentence, /If the second one changed the text/);
});
test('what a chamber answers after both have passed a bill decides who must act next', () => {
  const apart: [string, string][] = [['2026-03-02', 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']];
  const said = (type: string, ended: boolean, ...more: [string, string][]) => standingOf(steps(type, ...more, ...apart), [], ended).sentence;
  const house: [string, string] = ['2026-04-01', 'Conference report agreed to in House: On agreeing to the conference report Agreed to by the Yeas and Nays: 230 - 200 (Roll no. 9).'];
  const senate: [string, string] = ['2026-04-03', 'Conference report agreed to in Senate: Senate agreed to conference report by Yea-Nay Vote. 60 - 38.'];
  assert.equal(said('hr', false, house), 'Both chambers passed it, in different versions. The House has agreed to a final one, and the Senate must too.');
  assert.equal(said('hr', true, house), 'Both chambers passed it, in different versions. Only the House agreed to the final one before this Congress ended.');
  assert.match(said('hr', false, senate, house), /^Both chambers agreed on the text\./);
  const rejected = { id: 'senate-2-9', chamber: 'Senate' as const, number: 9, date: '2026-04-04', question: 'On the Conference Report', required: '1/2', subject: '', yes: 45, no: 52, result: 'Conference Report Rejected' };
  assert.equal(standingOf(steps('hr', house, ...apart), [rejected]).sentence, 'Both chambers passed it, in different versions. The Senate voted down the final version, 45 to 52, on April 4, 2026.');
  const counter: [string, string] = ['2026-04-01', 'Resolving differences -- House actions: On motion that the House agree with an amendment to the Senate amendment Agreed to by voice vote.'];
  assert.equal(said('hr', false, counter), 'Both chambers passed it, but the House then made more changes. The Senate must agree before it goes to the president.');
  assert.equal(said('hr', true, counter), 'Both chambers passed it, but the House then made more changes. This Congress ended before the Senate agreed to them.');
  for (const line of ['Resolving differences -- House actions: On motion that the House agree to Senate amendments numbered 1 and 2, and disagree to Senate amendment numbered 3 Agreed to by voice vote.', 'Resolving differences -- House actions: On motion that the House insist upon its amendment, and request a conference Agreed to without objection.']) {
    assert.equal(said('hr', false, ['2026-04-01', line]), 'Both chambers passed it, in different versions. They haven’t agreed on one yet.');
  }
  // A resolution of both chambers never reaches the president, but it still needs one text.
  assert.equal(said('hconres', false), 'Both chambers passed it, but the Senate changed the text. The House must agree.');
  assert.equal(said('hconres', false, ['2026-04-01', 'Resolving differences -- House actions: On motion that the House agree to the Senate amendment Agreed to by the Yeas and Nays: 216 - 214 (Roll no. 100).']), 'Both chambers agreed to it.');
  // A no doesn't outlive a later yes.
  const no = { id: 'house-2-7', chamber: 'House' as const, number: 7, date: '2026-04-01', question: 'On Motion to Concur in the Senate Amendment', required: '1/2', subject: '', yes: 200, no: 220, result: 'Failed' };
  assert.equal(standingOf(steps('hr', ...apart), [no]).label, 'The chambers disagree');
  assert.match(standingOf(steps('hr', ['2026-04-05', 'Resolving differences -- House actions: On motion that the House agree to the Senate amendment Agreed to without objection.'], ...apart), [no]).sentence, /^Both chambers agreed on the text\./);
});
test('a count for sending a bill on without support is not an approval', () => assert.equal(committeeTally([{ date: '2026-02-01', text: 'Ordered to be Reported Unfavorably by the Yeas and Nays: 24 - 18.' }]), undefined));
test('a report can be the only line that says a committee advised against a bill', () => assert.equal(committeeTally([{ date: '2026-03-01', text: 'Reported (Adverse) by the Committee on the Judiciary. H. Rept. 119-701.' }, { date: '2026-02-01', text: 'Ordered to be Reported by the Yeas and Nays: 25 - 19.' }]), undefined));
test('ending debate on the other chamber’s changes is not accepting them', () => assert.ok(!isPassage({ question: 'On the Cloture Motion (Motion to Invoke Cloture: Motion to Concur in the House Amendment to S. 1)' })));
test('a routine line about reconsidering a vote does not undo it', () => {
  const said = standingOf(steps('hr', ['2026-05-01', 'Resolving differences -- House actions: On motion that the House agree to the Senate amendment Agreed to by recorded vote: 218 - 214 (Roll no. 190). Motion to reconsider laid on the table Agreed to without objection.'], ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 51 - 50.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by recorded vote: 215 - 214 (Roll no. 145).']));
  assert.match(said.sentence, /^Both chambers agreed on the text\./);
  assert.equal(said.steps[1]!.text, 'Accepted the Senate’s changes, 218 to 214');
});
test('a no, a motion or a request is not agreement on the text', () => {
  const apart: [string, string][] = [['2026-03-02', 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']];
  const after = (more: [string, string][], recorded: Parameters<typeof standingOf>[1] = []) => standingOf(steps('hr', ...more, ...apart), recorded);
  const vote = (chamber: 'House' | 'Senate', date: string, question: string, yes: number, no: number, result: string) => ({ id: `${chamber}-${date}`, chamber, number: 5, date, question, required: '1/2', subject: '', yes, no, result });
  const house: [string, string] = ['2026-05-01', 'Conference report agreed to in House: On agreeing to the conference report Agreed to by the Yeas and Nays: 230 - 200 (Roll no. 9).'];
  // The Senate can say no, then yes, to the same version. The House's yes still stands.
  const twice = after([['2026-05-02', 'Conference report agreed to in Senate: Senate agreed to conference report by Yea-Nay Vote. 52 - 45.'], house], [vote('Senate', '2026-05-02', 'On the Conference Report', 45, 50, 'Conference Report Rejected')]);
  assert.match(twice.sentence, /^Both chambers agreed on the text\./);
  const kept = after([house], [vote('House', '2026-05-01', 'On Motion to Recommit the Conference Report', 200, 220, 'Failed')]);
  assert.match(kept.sentence, /The House has agreed to a final one, and the Senate must too\./);
  assert.match(after([['2026-05-03', 'Conference report recommitted.'], house]).sentence, /They haven’t agreed on one yet\./);
  for (const line of ['Resolving differences -- Senate actions: Motion to concur in the House amendment to the Senate amendment not agreed to in Senate by Yea-Nay Vote. 45 - 52.', 'Resolving differences -- Senate actions: Motion to table the motion to concur in the House amendment agreed to in Senate by Voice Vote.', 'Resolving differences -- Senate actions: Senate agreed to request for conference by Unanimous Consent.', 'Resolving differences -- House actions: On motion that the House insist upon its amendment, and request a conference Agreed to without objection.']) {
    const standing = after([['2026-05-01', line]]);
    assert.doesNotMatch(standing.sentence, /agreed on the text/, line);
    assert.doesNotMatch(standing.steps.map((s) => s.text).join(), /Accepted/, line);
  }
});
test('a measure is not sent somewhere it never goes', () => {
  const passed: [string, string] = ['2026-02-01', 'Passed/agreed to in House: On agreeing to the resolution Agreed to by the Yeas and Nays: 232 - 197 (Roll no. 17).'];
  const impeachment = standingOf({ ...steps('hres', passed), title: 'Impeaching Jane Doe, Secretary of Something, for high crimes and misdemeanors' });
  assert.equal(impeachment.sentence, 'The House agreed to it on February 1, 2026. An impeachment then goes to the Senate.');
  const title = 'Proposing a balanced budget amendment to the Constitution of the United States.';
  const proposed = standingOf({ ...steps('hjres', ['2026-03-01', 'Passed/agreed to in Senate: Passed Senate without amendment by Yea-Nay Vote. 70 - 28.'], passed), title });
  assert.equal(proposed.sentence, 'Both chambers agreed to propose it. It takes effect only if three-fourths of the states approve it.');
  assert.deepEqual(proposed.steps.at(-1), { name: 'States', state: 'waiting', text: 'Sent to the states', detail: 'March 1, 2026' });
  assert.deepEqual(standingOf({ ...steps('hjres', passed), title }).steps.at(-1), { name: 'States', state: 'ahead', text: 'Not reached' });
  assert.deepEqual(standingOf({ ...steps('hjres', ['2026-03-01', 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 70 - 28.'], passed), title }).steps.at(-1), { name: 'States', state: 'ahead', text: 'Not reached' });
  assert.equal(standingOf(steps('hjres', passed)).steps.at(-1)!.name, 'President');
});
test('a House bill the Senate held up says so first', () => {
  const held = standingOf(steps('hr', ['2026-09-10', 'Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 52 - 45. Record Vote Number: 500.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']));
  assert.deepEqual([held.group, held.label, held.sentence], ['one', 'Held up in the Senate', 'It passed the House on February 1, 2026. A Senate vote to move ahead fell short, 52 to 45, on September 10, 2026.']);
  // The Senate can reverse itself the same day.
  const reversed = standingOf(steps('hr', ['2026-09-10', 'Upon reconsideration, cloture on the motion to proceed to the measure invoked in Senate by Yea-Nay Vote. 66 - 32.'], ['2026-09-10', 'Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 48 - 49.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']));
  assert.equal(reversed.label, 'Passed the House');
  // Reconsideration combined with an ordinal cloture count ("the fifth", "the second").
  const fifthInvoked = standingOf(steps('hr', ['2026-11-10', 'Upon reconsideration, the fifth cloture motion on the motion to proceed to the measure invoked in Senate by Yea-Nay Vote. 60 - 40.'], ['2026-11-09', 'Upon reconsideration, the second cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 55 - 44.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']));
  assert.equal(fifthInvoked.label, 'Passed the House');
  const secondFailed = standingOf(steps('hr', ['2026-11-09', 'Upon reconsideration, the second cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 55 - 44.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']));
  assert.deepEqual([secondFailed.label, secondFailed.steps[2]!.text], ['Held up in the Senate', 'Held up']);
  assert.match(secondFailed.sentence, /55 to 44, on November 9, 2026/);
});
test('agreeing to a Senate amendment with a portion of an amendment leaves the Senate to answer', () => {
  const standing = standingOf(steps('hr',
    ['2020-12-21', 'Resolving differences -- House actions: On motion to agree in Senate amendment with portion of amendment comprising divisions B, C, E and F Agreed to by the Yeas and Nays: 359 - 53 (Roll no. 251).'],
    ['2020-12-19', 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.'],
    ['2020-07-29', 'Passed/agreed to in House: On passage Passed by voice vote.'],
  ));
  assert.equal(standing.sentence, 'Both chambers passed it, but the House then made more changes. The Senate must agree before it goes to the president.');
  assert.equal(standing.steps[1]!.text, 'Accepted the Senate’s changes, with more changes, 359 to 53');
});
test('a bill left unsigned while Congress was away was vetoed', () => {
  const pocket = standingOf(steps('hr', ['2026-05-06', 'Pocket Vetoed by President.'], ['2026-04-25', 'Presented to President.'], ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']));
  assert.deepEqual([pocket.label, pocket.sentence], ['Vetoed', 'The president pocket vetoed it on May 6, 2026, leaving it unsigned while Congress was away.']);
});
test('one chamber alone does not override a veto', () => {
  const lines: [string, string][] = [['2026-05-01', 'Vetoed by President.'], ['2026-04-01', 'Presented to President.'], ['2026-03-02', 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.'], ['2026-02-01', 'Passed/agreed to in House: On passage Passed by voice vote.']];
  const yes = { id: 'house-2-8', chamber: 'House' as const, number: 8, date: '2026-05-10', question: 'Passage, Objections of the President To The Contrary Notwithstanding', required: '2/3', subject: '', yes: 300, no: 120, result: 'Passed' };
  const half = standingOf(steps('hr', ...lines), [yes]);
  assert.equal(half.sentence, 'The president vetoed it on May 1, 2026. The House then voted 300 to 120 to override. No Senate vote to override is on record.');
  assert.equal(half.steps[1]!.text, 'Voted to override the veto, 300 to 120');
  assert.equal(standingOf(steps('hr', ...lines)).sentence, 'The president vetoed it on May 1, 2026. No vote to override it is on record.');
  const failed: [string, string] = ['2026-05-12', 'Failed of passage in Senate over veto by Yea-Nay Vote. 53 - 45.'];
  assert.doesNotMatch(standingOf(steps('hr', failed, ...lines), [yes]).sentence, /No Senate vote/);
  const both = standingOf(steps('hr', ['2026-05-12', 'Passed Senate over veto by Yea-Nay Vote. 77 - 20.'], ...lines), [yes]);
  assert.deepEqual([both.label, both.sentence], ['Veto overridden', 'The president vetoed it on May 1, 2026. Both chambers then voted to override. No law number is on record yet.']);
  assert.equal(standingOf(steps('hr', failed, ...lines)).sentence, 'The president vetoed it on May 1, 2026.');
});
test('a committee’s approval has the day it voted, and one it advised against is not called approved', () => {
  const late = standingOf(steps('hr', ['2026-11-24', 'Reported by the Committee on Ways and Means. H. Rept. 119-700.'], ['2026-09-16', 'Ordered to be Reported by Voice Vote.']));
  assert.match(late.sentence, /approved it on September 16, 2026/);
  assert.equal(late.steps[0]!.detail, 'September 16, 2026');
  const report = standingOf(steps('hr', ['2026-11-24', 'Reported by the Committee on Ways and Means. H. Rept. 119-700.']));
  assert.match(report.sentence, /reported it to the full chamber on November 24, 2026/);
  for (const text of ['Reported (Adverse) by the Committee on the Judiciary. H. Rept. 119-701.', 'Ordered to be Reported Without Recommendation by Voice Vote.']) {
    const against = standingOf(steps('hr', ['2026-09-16', text]));
    assert.equal(against.steps[0]!.text, 'Sent on without its support', text);
    assert.doesNotMatch(against.label + against.sentence, /approved/i, text);
  }
});
test('a bill that fell short says by how much, until a later vote to end debate succeeds', () => {
  const short: [string, string] = ['2026-09-10', 'Cloture on the motion to proceed to the measure not invoked in Senate by Yea-Nay Vote. 52 - 45. Record Vote Number: 500.'];
  const vote = { id: 'senate-2-500', chamber: 'Senate' as const, number: 500, date: '2026-09-10', question: 'On Cloture on the Motion to Proceed', required: '3/5', subject: '', yes: 52, no: 45, result: 'Cloture Motion Rejected' };
  assert.equal(standingOf(steps('s', short), [vote]).sentence, 'A Senate vote to move ahead fell short, 52 to 45, on September 10, 2026. It needed 60.');
  assert.equal(standingOf(steps('s', short)).sentence, 'A Senate vote to move ahead fell short, 52 to 45, on September 10, 2026.');
  assert.notEqual(standingOf(steps('s', ['2026-09-17', 'Cloture on the motion to proceed to the measure invoked in Senate by Yea-Nay Vote. 62 - 35.'], short)).label, 'Held up in the Senate');
  assert.match(of(defense).sentence, /^It failed in the House, 205 to 216, on /);
});
test('a House vote that most supported fell short, and the bill can come back', () => {
  const lost = { date: '2026-12-02', text: 'Failed of passage/not agreed to in House On motion to suspend the rules and pass the bill Failed by the Yeas and Nays: (2/3 required): 217 - 206 (Roll no. 300).' };
  const vote = { ...votes[0]!, id: 'x', billId: lending.id, chamber: 'House' as const, number: 300, date: lost.date, question: 'On Motion to Suspend the Rules and Pass', result: 'Failed', yes: 217, no: 206 };
  const bill = { ...lending, actions: [lost] };
  const short = standingOf(bill, [vote]);
  assert.equal(short.label, 'Fell short in the House');
  assert.equal(short.sentence, 'It fell short in the House, 217 to 206, on December 2, 2026. That vote was under a faster rule that needs two-thirds, which was 282 votes. The House can vote on it again, but it expires when this Congress ends on January 3, 2027.');
  // Nobody can vote again once the Congress is over.
  assert.doesNotMatch(standingOf(bill, [vote], true).sentence, /again/);
  // Most voted no: it failed, whatever the rule.
  assert.match(standingOf(bill, [{ ...vote, yes: 180, no: 240 }]).sentence, /^It failed in the House, 180 to 240, on December 2, 2026\. That vote was under a faster rule that needs two-thirds\. The House can/);
  // Put back on the calendar: it is waiting again, and the lost vote stays in the sentence.
  const again = standingOf({ ...bill, actions: [{ date: '2026-12-10', text: 'Placed on the Union Calendar, Calendar No. 900.' }, lost] }, [vote]);
  assert.deepEqual([again.group, again.label], ['floor', 'Waiting for a House vote']);
  assert.equal(again.sentence, 'It fell short in the House, 217 to 206, on December 2, 2026. It has been back on the House’s calendar since December 10, 2026.');
  // A bill from the Senate can fall short in the House the same way.
  const second = standingOf({ ...bill, type: 's', actions: [lost, { date: '2026-06-01', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }] }, [vote]);
  assert.match(second.sentence, /^It passed the Senate, then fell short in the House, 217 to 206, on December 2, 2026\. That vote was under a faster rule/);
});
test('a message between the chambers shows that the text changed', () => {
  const passed = [{ date: '2026-02-11', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 65).' }, { date: '2025-12-11', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }];
  const senate = { ...lending, type: 's' };
  const back = standingOf({ ...senate, actions: [{ date: '2026-02-12', text: 'Message on House action received in Senate and at desk: House amendment to Senate bill.' }, ...passed] });
  assert.deepEqual([back.group, back.label], ['both', 'Back to the Senate']);
  assert.match(back.sentence, /^Both chambers passed it, but the House changed the text\. The Senate must agree/);
  // With no word of a change, the page doesn't claim one.
  assert.doesNotMatch(standingOf({ ...senate, actions: [{ date: '2026-02-12', text: 'Message on House action received in Senate and at desk: House requests a return of the papers.' }, ...passed] }).sentence, /changed the text\. The/);
});
test('a bill a committee wrote itself was still reported by it', () => {
  const standing = standingOf({ ...lending, actions: [{ date: '2025-05-20', text: 'The House Committee on The Budget reported an original measure, H. Rept. 119-106, by Mr. Arrington.' }] });
  assert.notEqual(standing.group, 'committee');
});
test('a Senate bill that fell short in the House waits again once it is back on the House’s calendar', () => {
  const actions = [{ date: '2026-05-01', text: 'Placed on the Union Calendar, Calendar No. 55.' }, { date: '2026-03-01', text: 'On motion to suspend the rules and pass the bill Failed by the Yeas and Nays: (2/3 required): 240 - 180 (Roll no. 1).' }, { date: '2026-01-10', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }];
  const s = standingOf({ ...lending, type: 's', actions });
  assert.deepEqual([s.group, s.label, s.since], ['one', 'Waiting for a House vote', '2026-05-01']);
  assert.match(s.sentence, /^It passed the Senate, then failed in the House on March 1, 2026\. It has been back on the House’s calendar since May 1, 2026\.$/);
});
test('a rule that carries the House’s answer sends the bill back to the Senate', () => {
  const s = standingOf({ ...lending, actions: [{ date: '2026-03-05', text: 'Pursuant to the provisions of H. Res. 55, the House agreed to the Senate amendment with an amendment.' }, { date: '2026-03-01', text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Voice Vote.' }, { date: '2026-01-10', text: 'Passed/agreed to in House: On passage Passed by voice vote.' }] });
  assert.equal(s.label, 'Back to the Senate');
  assert.match(s.sentence, /the House then made more changes\. The Senate must/);
});
test('a bill filled with something else says so, and says which vote was on the earlier text', () => {
  const actions = [{ date: '2026-02-12', text: 'Message on House action received in Senate and at desk: House amendment to Senate bill.' }, { date: '2026-02-11', text: 'Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 69).' }, { date: '2025-12-11', text: 'Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.' }];
  const s = standingOf({ ...lending, type: 's', replaced: true, nameIn: { House: 'SAVE America Act' }, actions });
  assert.match(s.sentence, /^Both chambers passed it, but the House put in different text, the “SAVE America Act”\. The Senate must agree/);
  assert.deepEqual(s.steps.slice(1, 3).map((x) => x.detail), ['December 11, 2025, on earlier text', 'February 11, 2026']);
});
