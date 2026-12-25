import assert from 'node:assert/strict';
import { test } from 'node:test';
import { didPass, standingOf } from '../src/facts.ts';
import { billsNamed, whichCongress } from '../src/lobbying.ts';
import type { Vote } from '../src/model.ts';
import { lending } from './records.ts';

const withActions = (...actions: [string, string][]) => ({ ...lending, actions: actions.map(([date, text]) => ({ date, text })) });

test('a veto that is sustained was not overridden', () => {
  assert.equal(didPass({ result: 'Veto Sustained' }), false);
  assert.equal(didPass({ result: 'Veto Overridden' }), true);
  assert.equal(didPass({ result: 'Decision of Chair Sustained' }), true);
  const vote: Vote = { id: 'v', chamber: 'Senate', number: 1, date: '2024-02-01', question: 'On Overriding the Veto', subject: '', result: 'Veto Sustained', yes: 50, no: 50, required: '2/3' };
  assert.match(standingOf(withActions(['2024-01-20', 'Vetoed by President.']), [vote], true).sentence, /50 to 50 to override, short of two-thirds/);
});
test('a step shows the final agreement, not an earlier passage', () => {
  const cares = withActions(
    ['2019-07-17', 'Passed/agreed to in House: On motion to suspend the rules and pass the bill Agreed to by the Yeas and Nays: (2/3 required): 419 - 6 (Roll no. 493).'],
    ['2020-03-25', 'Passed/agreed to in Senate: Passed Senate with an amendment by Yea-Nay Vote. 96 - 0.'],
    ['2020-03-27', 'Resolving differences -- House actions: On motion that the House agree to the Senate amendment Agreed to by voice vote.'],
  );
  const { steps } = standingOf(cares, [], true);
  assert.equal(steps[1]!.text, 'Accepted the Senate’s changes without a recorded vote');
  assert.equal(steps[2]!.text, 'Passed 96 to 0');
});
test('the second chamber’s committee does not stand in for the first one', () => {
  const { steps } = standingOf(withActions(['2024-01-31', 'Passed/agreed to in House: On passage Passed by voice vote.'], ['2024-08-01', 'Committee on Energy. Reported by Senator Manchin without amendment.']), [], true);
  assert.equal(steps[0]!.text, 'No committee vote on record');
});
test('a filing about an older bill is not about the new one with its number', () => {
  const own = ['Share the Savings with Seniors Act'];
  const older = ['Inflation Reduction Act of 2022', 'Build Back Better Act'];
  const which = (text: string) => whichCongress(text, '118-hr-5376', own, older);
  assert.equal(which('Implementation of the Inflation Reduction Act (H.R. 5376)'), 'earlier');
  assert.equal(which('H.R. 5376, Public Law 117-169'), 'earlier');
  assert.equal(which('H.R. 5376, Share the Savings with Seniors Act'), 'this');
  assert.equal(which('H.R. 5376/S. 2700 - Share the Savings with Seniors Act'), 'this');
  assert.equal(which('Inflation Reduction Act (S. 2700/H.R. 5376)'), 'earlier');
  assert.equal(which('H.R. 5375, H.R. 5376'), 'unsaid');
  assert.deepEqual(billsNamed('H.R. 1 of 2017 - The Tax Cuts and Jobs Act', 118), []);
});
