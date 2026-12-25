import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chaptersOf, ownParty, seatOf, service, votesIn } from '../src/lawmakers.ts';
import { BallotBox, lawmakersFrom, newcomer } from '../src/load.ts';
import { viewOf } from '../src/view.ts';
import { records, votes } from './records.ts';

const TERM = { bioguide_id: 'H001082', term_type: 'rep', term_start: '2025-01-03', term_end: '2027-01-03', term_state: 'OK', term_district: '1', term_party: 'Republican' };
const cast = (vote_id: string, id: string, party: string, position: string, more = {}) =>
  ({ vote_id, chamber: vote_id.split('-')[0], member_key: id, bioguide_id: id, party, position_normalized: position, ...more });

test('someone whose term ended as a Congress began was not in it, and a missing full name is put together', () => {
  const members = [{ bioguide_id: 'H001082', name_first: 'Kevin', name_last: 'Hern' }, { bioguide_id: 'O', name_official_full: 'Old Member' }];
  const terms = [TERM, { ...TERM, bioguide_id: 'O', term_start: '2023-01-03', term_end: '2025-01-03' }];
  assert.deepEqual(lawmakersFrom(members, terms, 119).map((m) => m.name), ['Kevin Hern']);
  assert.deepEqual(lawmakersFrom(members, terms, 118).map((m) => m.name), ['Old Member']);
});
test('votes become letters in the order of the chamber’s votes, small when they went against most of the party that day', () => {
  const box = new BallotBox(votes);
  // The same person was a Democrat on the first vote and a Republican on the later ones.
  for (const [id, party] of [['R1', 'R'], ['R2', 'R'], ['D1', 'D'], ['D2', 'D']] as const) {
    box.add([cast('house-2-366', id, party, party === 'R' ? 'nay' : 'yea'), cast('house-2-379', id, party, party === 'R' ? 'yea' : 'nay')]);
  }
  box.add([cast('house-2-366', 'S', 'D', 'nay'), cast('house-2-377', 'S', 'R', 'not_voting'), cast('house-2-379', 'S', 'R', 'yea'), cast('unknown', 'S', 'R', 'yea')]);
  box.add([cast('senate-2-334', 'I', 'I', 'yea', { position: 'Guilty' })]);
  const out = box.records();
  assert.deepEqual(out.get('S'), { ballots: { House: 'YMn' }, parties: ['Democrat', 'Republican'] });
  assert.deepEqual(out.get('R1')!.ballots, { House: 'Y N' });
  assert.deepEqual(out.get('I')!.ballots, { Senate: 'G ' });
});
test('a House member who moved to the Senate before the member list did is one person', () => {
  const box = new BallotBox(votes);
  box.add([cast('house-2-366', 'H001082', 'R', 'nay'), { ...cast('senate-2-334', '', 'R', 'yea'), member_key: 'lis:S442', member_name: 'Hern (R-OK)', state: 'OK' }]);
  const [hern] = box.settle(lawmakersFrom([{ bioguide_id: 'H001082', name_official_full: 'Kevin Hern', name_last: 'Hern' }], [TERM], 119), 119);
  assert.equal(seatOf(service(hern!, '2026-12-24').term), 'Senator for Oklahoma');
  assert.equal(service(hern!, '2026-12-24').since, '2025-01-03');
  assert.deepEqual(box.records().get('H001082')!.ballots, { House: '  N', Senate: 'Y ' });
  assert.equal(box.idOf({ member_key: 'lis:S442' }), 'H001082');
});
test('someone who voted but is on no member list gets a page only when a bill gives their full name', () => {
  const person = newcomer('T000493', 'Rep. Tedford, Al [R-OK-1]', '2026-09-01', 119);
  assert.equal(seatOf(person!.terms[0]!), 'Representative for Oklahoma’s 1st District');
  assert.equal(person!.name, 'Al Tedford');
  assert.equal(newcomer('T000493', '', '2026-09-01', 119), undefined);
});
test('a lawmaker’s part in a Congress counts missed votes, votes against the party and bills', () => {
  const chapter = chaptersOf(viewOf(records), { House: votesIn(records.votes, 'House'), Senate: votesIn(records.votes, 'Senate') }).get('D000626')!;
  assert.deepEqual([chapter.could, chapter.missed, chapter.split, chapter.bills.length], [3, 1, 1, 1]);
});
test('seats and parties read as people say them', () => {
  const seat = { chamber: 'House', state: 'AK', district: 0, party: 'Republican', start: '', end: '' } as const;
  assert.equal(seatOf(seat), 'Representative for Alaska');
  assert.equal(seatOf({ ...seat, state: 'PR' }), 'Resident commissioner for Puerto Rico');
  assert.equal(seatOf({ ...seat, chamber: 'Senate', state: 'FL' }), 'Senator for Florida');
  assert.equal(ownParty(['Republican']), 'Republicans');
  assert.equal(ownParty(['Democrat', 'Republican']), 'of their party at the time');
  assert.equal(ownParty(['Independent']), undefined);
});
