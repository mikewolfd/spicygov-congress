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
test('the bill itself comes before bills that only mention it, and laws before the rest', () => {
  const row = (id: string, title: string, rank: number, by = 'mike rogers') => record(title, `hr9 ${by}`, { id, rank, number: 'hr9' });
  const found = (rows: ReturnType<typeof row>[], text: string) => search([rows], text).found[0]!.map((r) => r.id);
  assert.deepEqual(found([row('amends', 'To amend the SAVE Act', 1), row('other', 'Screen to Save Act', 0), row('bill', 'SAVE Act of 2026', 6), row('law', 'SAVE Act', 0)], 'save act'), ['law', 'bill', 'other', 'amends']);
  assert.deepEqual(found([row('about', 'Condemning Ted Cruz', 0), row('sponsored', 'Tuna Act', 6, 'ted cruz')], 'ted cruz'), ['sponsored', 'about']);
  assert.deepEqual(found([row('seeds', 'Native American Seeds Act', 0), row('nasa', 'NASA Authorization Act', 6)], 'nasa'), ['nasa']);
});
test('a bill number can name its Congress', () => {
  assert.deepEqual(ids('HR 78 118th'), ['older']);
  assert.deepEqual(ids('HR 78 119th'), []);
  assert.deepEqual(ids('house bill 78'), ['older']);
});
test('a word in the records is never swapped, and a likelier spelling is offered instead', () => {
  const many = (title: string) => Array.from({ length: 120 }, (_, i) => record(title, '', { id: String(i) }));
  const typo = search([[...many('Government Act'), record('Goverment Act', '')]], 'goverment');
  assert.deepEqual([typo.found[0]!.length, typo.changed, typo.maybe], [1, [], 'government']);
  for (const [word, common, offered] of [['robbery', 'robert', ''], ['reshoring', 'restoring', 'restoring']] as const) {
    const { found, maybe } = search([[...many(`${common} Act`), record(`${word} Act`, '')]], word);
    assert.deepEqual([found[0]!.map((r) => r.title), maybe], [[` ${word} act `], offered]);
  }
  assert.deepEqual(search([[record('Archie Cavanaugh Act', '')]], 'kavanaugh').changed, []);
});
test('a lawmaker with a rare name is found, and no other name is offered', () => {
  const bills = Array.from({ length: 120 }, () => record('Carter Act', 'Thomas R. Carter', { kind: 'bills' }));
  const { found, changed, maybe } = search([[record('Thomas R. Carper', 'C000174 DE', { kind: 'lawmakers' })], bills], 'Thomas R. Carper');
  assert.deepEqual([found.map((f) => f.length), changed, maybe], [[1, 0], [], '']);
  // A longer last name than the one shown sits in the rest of the record.
  const norton = Array.from({ length: 120 }, () => record('Norden Act', '', { kind: 'bills' }));
  assert.equal(search([[record('Darline Graham', 'G000001 SC Graham Nordon', { kind: 'lawmakers' })], norton], 'Graham Nordon').maybe, '');
});
test('words that no record holds together are offered a fix, not given one', () => {
  const rows = [record('Rural Lending Act', ''), record('Landing Fees Act', '')];
  const { found, changed, maybe } = search([rows], 'rural landing');
  assert.deepEqual([found[0]!.length, changed, maybe], [0, [], 'rural lending']);
});
test('a common word is not read as the start of a lawmaker’s name', () => {
  const people = [record('Maxine Waters', 'W000187 CA', { kind: 'lawmakers' }), record('Tim Kaine', 'K000384 VA', { kind: 'lawmakers' })];
  const bills = Array.from({ length: 5 }, (_, i) => record(`Clean Water Act ${i}`, 'Department of Veterans Affairs', { kind: 'bills' }));
  const count = (text: string) => search([people, bills], text).found.map((f) => f.length);
  assert.deepEqual(count('water'), [0, 5]);
  assert.deepEqual(count('waters')[0], 1);
  assert.deepEqual(count('va'), [0, 5]);
  assert.deepEqual(count('kain')[0], 1);
});
