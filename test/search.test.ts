import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billNumber, distance, normalize, record, search } from '../src/search.js';

const bills = [
  record('American Lending Fairness Act of 2026', 'In committee. H.R. 7866 hr7866 Warren Davidson Finance', { id: 'lending', number: 'hr7866', congress: '119' }),
  record('National Defense Authorization Act for Fiscal Year 2027', 'H.R. 11244 hr11244 Mike Rogers', { id: 'defense', number: 'hr11244', congress: '119' }),
  record('Green New Deal for Public Housing Act', 'H.R. 5385 hr5385 Alexandria Ocasio-Cortez Housing', { id: 'housing', number: 'hr5385', congress: '119' }),
  record('Rural Lending Act', 'S. 12 s12 Bernard Sanders', { id: 'rural', number: 's12', congress: '119' }),
  record('Smart Lending Act', 'H.R. 78 hr78 Robert Menendez', { id: 'older', number: 'hr78', congress: '118' }),
];
const votes = [record('Pass it: American Lending Fairness Act of 2026 (H.R. 7866)', 'House vote, 205 to 216. Failed', { id: 'vote' })];
const ids = (text: string) => search([bills], text).found[0]!.map((r) => r.id);

test('a bill number finds that bill however it is typed, and the votes on it', () => {
  for (const text of ['H.R. 7866', 'hr7866', 'HR 7866', 'h r 7866']) assert.deepEqual(ids(text), ['lending'], text);
  assert.deepEqual(search([bills, votes], 'H.R. 7866').found[1]!.map((r) => r.id), ['vote']);
  assert.deepEqual(ids('s. 12'), ['rural']);
  assert.equal(billNumber('H.Con.Res. 14')?.id, 'hconres14');
  assert.equal(billNumber('housing'), undefined);
});
test('a misspelled word finds the closest one, and says so', () => {
  assert.deepEqual(search([bills], 'lendng').changed, [['lendng', 'lending']]);
  assert.deepEqual(ids('athorization'), ['defense']);
  assert.deepEqual(search([bills], 'lending').changed, []);
  assert.deepEqual(ids('zzzzzz'), []);
  assert.equal(distance('lendnig', 'lending', 2), 1);
});
test('nicknames, short names and initials find the official words', () => {
  assert.deepEqual(ids('AOC'), ['housing']);
  assert.deepEqual(ids('NDAA'), ['defense']);
  assert.deepEqual(ids('GNDP'), ['housing']);
  assert.deepEqual(ids('bernie sanders'), ['rural']);
});
test('a search matches the start of a word, not the middle', () => {
  assert.deepEqual(ids('art'), []);
  assert.deepEqual(ids('auth'), ['defense']);
  assert.deepEqual(ids('the lending bill').length, 3);
});
test('years take turns, and titles come before other matches', () => {
  assert.deepEqual(ids('lending'), ['lending', 'older', 'rural']);
  assert.deepEqual(ids('rural lending'), ['rural']);
});
test('accents and marks do not matter', () => assert.equal(normalize('Velázquez’s U.S. H.J.Res. 5'), 'velazquezs us hjres 5'));
