import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billsNamed } from '../src/lobbying.ts';

test('an anniversary ordinal crossing the 60-character boundary is not read as another Congress', () => {
  // Place "125th" before offset 60 and "Anniversary" starting past offset 60.
  for (const padLen of [53, 54, 55, 58]) {
    const filing = `H.R. 2559 ${'a'.repeat(padLen - 2)} 125th Anniversary Resolution`;
    const offset = filing.indexOf('125th') - 'H.R. 2559'.length;
    assert.ok(offset < 60 && offset + '125th Anniversary'.length > 60, `offset=${offset}`);
    assert.deepEqual(billsNamed(filing, 118), ['118-hr-2559'], `offset=${offset}`);
  }
  // A word split directly across offset 60 (e.g. "Ann" | "iversary") is still recognized as Anniversary.
  const splitWord = `H.R. 2559 ${'a'.repeat(49)} 125th Anniversary Resolution`;
  assert.equal(splitWord.indexOf('Anniversary') - 'H.R. 2559'.length, 57);
  assert.deepEqual(billsNamed(splitWord, 118), ['118-hr-2559']);
  // Real Congress ordinals inside 60 characters still filter out other Congresses and match their own.
  assert.deepEqual(billsNamed(`H.R. 2559 ${'a'.repeat(53)} 125th Congress`, 118), []);
  assert.deepEqual(billsNamed('H.R. 2559 (119th Congress)', 118), []);
  assert.deepEqual(billsNamed('H.R. 2559 (119th Congress)', 119), ['119-hr-2559']);
  // An anniversary followed by a real different Congress within 60 characters is still skipped.
  assert.deepEqual(billsNamed('H.R. 2559 125th Anniversary bill (119th Congress)', 118), []);
  // A different Congress past offset 60 or after a semicolon does not exclude the bill.
  assert.deepEqual(billsNamed(`H.R. 2559 ${'a'.repeat(59)} (119th Congress)`, 118), ['118-hr-2559']);
  assert.deepEqual(billsNamed('H.R. 2559; 119th Congress priorities', 118), ['118-hr-2559']);
});
