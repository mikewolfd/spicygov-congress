import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chaptersOf, partySides, seatOf, termOn, votesIn } from '../src/lawmakers.ts';
import { BallotBox, lawmakersFrom } from '../src/load.ts';
import { viewOf } from '../src/view.ts';
import { records, votes } from './records.ts';

const MEMBERS = [{ bioguide_id: 'V000133', name_official_full: 'Jefferson Van Drew', name_last: 'Van Drew' }, { bioguide_id: 'O000001', name_first: 'Old', name_last: 'Member' }];
const TERMS = [
  { bioguide_id: 'V000133', term_type: 'rep', term_start: '2019-01-03', term_end: '2020-01-07', term_state: 'NJ', term_district: 2, term_party: 'Democrat' },
  { bioguide_id: 'V000133', term_type: 'rep', term_start: '2020-01-07', term_end: '2021-01-03', term_state: 'NJ', term_district: 2, term_party: 'Republican' },
  { bioguide_id: 'O000001', term_type: 'sen', term_start: '2013-01-03', term_end: '2019-01-03', term_state: 'NJ', term_district: null, term_party: 'Democrat' },
];

test('someone whose term ended as a Congress began was not in it, and a party counts from the day it changed', () => {
  const [person, ...rest] = lawmakersFrom(MEMBERS, TERMS, 116);
  assert.equal(rest.length, 0);
  assert.equal(termOn(person!, '2019-06-01')?.party, 'Democrat');
  assert.equal(termOn(person!, '2020-01-07')?.party, 'Republican');
  assert.deepEqual(lawmakersFrom(MEMBERS, TERMS, 115).map((m) => m.name), ['Old Member']);
});
test('votes become letters in the order of the chamber’s votes, and other votes are left out', () => {
  const box = new BallotBox(votes);
  box.add([
    { vote_id: 'house-2-366', bioguide_id: 'A', position_normalized: 'nay' }, { vote_id: 'house-2-379', bioguide_id: 'A', position_normalized: 'not_voting' },
    { vote_id: 'senate-2-334', bioguide_id: 'B', position_normalized: 'yea' }, { vote_id: 'unknown', bioguide_id: 'A', position_normalized: 'yea' },
  ]);
  assert.deepEqual([...box.ballots()], [['A', { House: 'M N' }], ['B', { Senate: 'Y ' }]]);
});
test('going against most of a party is counted from that party’s own yes and no votes', () => {
  const lists = { House: votesIn(records.votes, 'House'), Senate: votesIn(records.votes, 'Senate') };
  const sides = { House: partySides(records, lists.House, 'House'), Senate: partySides(records, lists.Senate, 'Senate') };
  assert.deepEqual(sides.House, [{ Republican: 'Y', Democrat: 'Y' }, { Republican: 'Y', Democrat: 'Y' }, { Republican: 'N', Democrat: 'Y' }]);
  const chapters = chaptersOf(viewOf(records), sides, lists);
  assert.deepEqual([chapters.get('B001282')!.split, chapters.get('D000626')!.missed, chapters.get('D000626')!.split, chapters.get('D000626')!.ballots.House], [0, 1, 1, 'nYM']);
});
test('seats read as people say them', () => {
  assert.equal(seatOf({ chamber: 'House', state: 'AK', district: 0, party: 'Republican', start: '', end: '' }), 'Representative for Alaska');
  assert.equal(seatOf({ chamber: 'House', state: 'PR', district: 0, party: 'Democrat', start: '', end: '' }), 'Resident commissioner for Puerto Rico');
  assert.equal(seatOf({ chamber: 'Senate', state: 'FL', party: 'Republican', start: '', end: '' }), 'Senator for Florida');
});
