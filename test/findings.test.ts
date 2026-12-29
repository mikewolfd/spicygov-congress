import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokeAway, checksOf, findingsIn, historyCount, newest, partySplit, plainName, switchesToFlip } from '../src/findings.ts';
import type { Vote } from '../src/model.ts';
import { ballots, defense, files, nasa, votes } from './records.ts';

const bills = new Map([files, nasa, defense].map((b) => [b.id, b]));
const found = findingsIn(119, votes, bills);
const like = (v: Partial<Vote>): Vote => ({ ...votes[2]!, id: '119-house-2-9', required: '1/2', question: 'On Passage', ...v });

test('findings name the override and the rejected nominee', () => {
  assert.deepEqual(found.map((f) => [f.kind, f.path]), [['rejected', 'findings/119/senate-2-334/'], ['veto', 'findings/119/veto-hr185/']]);
  assert.equal(found[0]!.title, 'The Senate rejected the nomination of Christopher Mufarrige');
});
test('a finding keeps its address and words whatever other votes are on record', () => {
  const later = Array.from({ length: 40 }, (_, i) => like({ id: `119-house-2-${500 + i}`, number: 500 + i, date: '2026-12-22', yes: 214, no: 213 }));
  const again = findingsIn(119, [...later, ...votes].reverse(), bills);
  for (const f of found) assert.deepEqual(again.find((x) => x.path === f.path), f);
});
test('a vote is close by how many would have to switch, under its own rule', () => {
  assert.equal(switchesToFlip(like({ yes: 218, no: 214 })), 2);
  assert.equal(switchesToFlip(like({ yes: 208, no: 209, result: 'Failed' })), 1);
  assert.equal(switchesToFlip(like({ required: '2/3', yes: 284, no: 142 })), 1);
  assert.equal(switchesToFlip(like({ required: '', yes: 218, no: 214 })), undefined);
  assert.equal(findingsIn(119, [like({ yes: 218, no: 214 })], bills)[0]!.kind, 'close');
  assert.equal(findingsIn(119, [like({ yes: 230, no: 200 })], bills).length, 0);
});
test('a majority that falls short of two-thirds says what it needed', () => {
  const [f] = findingsIn(119, [like({ required: '2/3', result: 'Failed', question: 'On Motion to Suspend the Rules and Pass', yes: 250, no: 173 })], bills);
  assert.equal(f!.kind, 'short');
  assert.match(f!.title, /^More House members voted yes than no on .+, and it still failed$/);
  assert.equal(f!.figure, '250 to 173.');
  assert.equal(f!.text, 'It needed two-thirds, which was 282 votes.');
});
test('a vote on the Senate’s changes says when they changed what the bill is', () => {
  const v = like({ required: '2/3', result: 'Failed', question: 'On Motion to Suspend the Rules and Concur in the Senate Amendment', yes: 182, no: 150, billId: nasa.id });
  const textWith = (replaced: boolean): string => findingsIn(119, [v], new Map([[nasa.id, { ...nasa, replaced }]]))[0]!.text;
  assert.match(textWith(true), /^It needed two-thirds, which was 222 votes\. The Senate had changed the bill’s text\.$/);
  assert.doesNotMatch(textWith(false), /replaced/);
});
test('a failed override says it was one, and a rule the vote met is never given as the reason', () => {
  const one = (over: Partial<Vote>) => findingsIn(119, [like({ result: 'Failed', yes: 248, no: 177, ...over })], bills)[0]!;
  const veto = one({ required: '2/3', question: 'Passage, Objections of the President To The Contrary Notwithstanding' });
  assert.match(veto.title, /voted yes than no on overriding the veto of .+, and it still failed$/);
  assert.equal(veto.text, 'It needed two-thirds, which was 284 votes.');
  assert.match(one({ required: '2/3', question: 'On Motion to Suspend the Rules and Concur in the Senate Amendment with an Amendment' }).title, /than no on more changes to /);
  assert.equal(one({ required: '1/2' }).text, 'The record doesn’t show why that wasn’t enough.');
});
test('the home page shows one of each kind before a second of any', () => {
  const day = '2026-12-20';
  const short = [1, 2, 3, 4, 5].map((n) => ({ ...found[0]!, kind: 'short' as const, date: day, path: `${n}` }));
  assert.deepEqual(newest([...short, ...found], '2026-12-16').map((f) => f.kind), ['veto', 'rejected', 'short', 'short']);
});
test('checks compare a count with other records, and can disagree', () => {
  const veto = votes[0]!;
  assert.deepEqual(historyCount(files.actions, veto), { yes: 415, no: 5 });
  assert.deepEqual(historyCount(files.actions, votes[1]!), { yes: 98, no: 1 });
  assert.deepEqual(historyCount(nasa.actions, votes[2]!), { yes: 413, no: 10 });
  assert.deepEqual(checksOf(veto, [], files).map((c) => c.verdict), ['none', 'agrees', 'agrees']);
  assert.equal(checksOf({ ...veto, yes: 414 }, [], files)[2]!.verdict, 'differs');
});
test('party counts and members who broke away come from each member’s vote', () => {
  const senate = ballots.get('senate-2-334')!;
  assert.deepEqual(partySplit(senate), [{ party: 'D', yes: 0, no: 50, absent: 0 }, { party: 'R', yes: 47, no: 1, absent: 0 }]);
  assert.deepEqual(brokeAway(senate).map((b) => b.member.name), ['Senator 47']);
});
test('a long legal title becomes a name that fits a headline', () => {
  assert.equal(plainName('Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Department of Energy relating to "Energy Conservation Standards for Consumer Furnaces"'), 'a resolution canceling a rule from the Department of Energy on “Energy Conservation Standards for Consumer Furnaces”');
  assert.equal(plainName('A joint resolution terminating the national emergency declared to impose global tariffs'), 'a resolution ending the national emergency declared to impose global tariffs');
  assert.equal(plainName('Proposing an amendment to the Constitution of the United States requiring a balanced budget for the Federal Government'), 'a constitutional amendment requiring a balanced budget for the Federal Government');
  assert.equal(plainName('Consolidated Appropriations Act, 2026'), 'the Consolidated Appropriations Act, 2026');
});
test('turning down more changes is not a close vote on the bill', () => {
  const v = like({ chamber: 'Senate', question: 'On Motion to Concur in the House Amendment to the Senate Amendment with a Further Amendment', result: 'Rejected', yes: 47, no: 51 });
  assert.equal(findingsIn(119, [v], bills).length, 0);
});
test('a tie the vice president broke agrees with a history that counts that vote', () => {
  const v = like({ chamber: 'Senate', number: 372, date: '2026-07-01', result: 'Passed', yes: 50, no: 50 });
  const bill = { ...nasa, actions: [{ date: v.date, text: 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 51 - 50. Record Vote Number: 372.' }] };
  assert.equal(checksOf(v, [], bill)[1]!.verdict, 'agrees');
});
test('a tie the vice president broke isn’t listed as a check of itself', () => {
  const tie = { ...votes[0]!, chamber: 'Senate' as const, question: 'On Passage of the Bill', required: '1/2', yes: 50, no: 50, result: 'Bill Passed' };
  assert.deepEqual(checksOf(tie, []).map((c) => c.verdict), ['none']);
});
