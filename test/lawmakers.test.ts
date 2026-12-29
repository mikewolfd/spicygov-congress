import assert from 'node:assert/strict';
import type { Standing } from '../src/facts.ts';
import { test } from 'node:test';
import { chaptersOf, ownParty, reach, seatOf, service, tenure, votesIn } from '../src/lawmakers.ts';
import { BallotBox, careersFrom, namesIn, servingIn } from '../src/load.ts';
import { voting as votingText } from '../src/pages/lawmaker.ts';
import { viewOf } from '../src/view.ts';
import { records, votes } from './records.ts';

const TERM = { bioguide_id: 'H001082', term_type: 'rep', term_start: '2025-01-03', term_end: '2027-01-03', term_state: 'OK', term_district: '1', term_party: 'Republican' };
const lawmakersFrom = (members: object[], terms: object[], congress: number) => servingIn(careersFrom(members as never, terms as never), congress);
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
test('someone the member list lacks gets a page, with their earlier terms or whatever name there is', () => {
  const careers = careersFrom([{ bioguide_id: 'B000944', name_official_full: 'Sherrod Brown', name_last: 'Brown' }], [{ ...TERM, bioguide_id: 'B000944', term_type: 'sen', term_state: 'OH', term_start: '2019-01-03', term_end: '2025-01-03', term_district: null }]);
  const box = new BallotBox(votes);
  box.add([cast('senate-2-334', 'B000944', 'D', 'nay', { state: 'OH' }), cast('house-2-379', 'T000493', 'R', 'yea', { state: 'OK', member_name: 'Tedford' })]);
  const [brown, tedford] = box.missing([], careers, () => '', 119);
  assert.deepEqual(brown!.terms.map((t) => t.start), ['2026-12-20', '2019-01-03']);
  assert.match(tenure(brown!, '2026-12-24'), /^First took office on January 3, 2019\. First recorded vote as senator on December 20, 2026, after time away\.$/);
  assert.equal(seatOf(tedford!.terms[0]!), 'Representative for Oklahoma');
  assert.match(tenure(tedford!, '2026-12-24'), /full name and district are missing here/);
  assert.deepEqual(namesIn('Rep. Barr, Andy [R-KY-6]'), { name: 'Andy Barr', lastName: 'Barr', district: 6 });
});
test('the Senate roll says who left and who stayed when the member list is behind', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ ...votes[1]!, id: `senate-9-${i}`, number: i, date: `2026-12-${10 + i}` }));
  const box = new BallotBox(many);
  const senator = (id: string, end: string) => ({ id, name: id, lastName: id, terms: [{ chamber: 'Senate' as const, state: 'FL', party: 'Republican', start: '2025-01-21', end }] });
  for (const v of many) box.add([cast(v.id, 'stayed', 'R', 'yea'), ...(v.number ? [] : [cast(v.id, 'left', 'R', 'yea'), cast(v.id, 'later', 'R', 'yea')])]);
  box.add(many.slice(3, 4).map((v) => cast(v.id, 'absent', 'R', 'not_voting')));
  const ends = box.refresh([senator('absent', '2026-12-05'), senator('stayed', '2026-11-03'), senator('left', '2027-01-03'), senator('later', '2026-11-03')], 119).map((m) => service(m, '2026-12-24').until);
  assert.deepEqual(ends, ['2026-12-05', undefined, '2026-12-10', '2026-12-10']);
});
test('a lawmaker’s part in a Congress counts missed votes, votes against the party and bills', () => {
  const chapter = chaptersOf(viewOf(records), { House: votesIn(records.votes, 'House'), Senate: votesIn(records.votes, 'Senate') }).get('D000626')!;
  assert.deepEqual([chapter.could, chapter.missed, chapter.split, chapter.bills.length], [3, 1, 1, 1]);
});
test('only a Speaker’s page says the roll leaves them out', () => {
  const lists = { House: votesIn(records.votes, 'House'), Senate: votesIn(records.votes, 'Senate') };
  const [speaker, senator, late] = ['B001282', 'S001217', 'M001184'];
  const voting = new Map([...records.voting, [speaker, { ballots: { House: 'Y Y' }, parties: ['Republican'] }], [late, { ballots: { House: 'Y  ' }, parties: ['Republican'] }]] as const);
  const chapters = chaptersOf(viewOf({ ...records, voting }), lists);
  assert.match(votingText(chapters.get(speaker!)!), /^On the roll for 2 of the House’s 3 recorded votes/);
  assert.match(votingText(chapters.get(late!)!), /^Took part in the one recorded vote\./);
  assert.match(votingText(chapters.get(senator!)!), /^Took part in all 2 recorded votes/);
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
test('a vetoed bill got further than one waiting for a vote, and one voted down in its own chamber got further than either in committee', () => {
  const step = (name: string, state: string) => ({ name, state, text: '' }) as Standing['steps'][number];
  const vetoed = reach({ group: 'stopped', steps: [step('House committee', 'done'), step('House', 'done'), step('Senate', 'done'), step('President', 'stopped')] });
  const failedSecond = reach({ group: 'stopped', steps: [step('House committee', 'done'), step('House', 'done'), step('Senate', 'stopped'), step('President', 'ahead')] });
  const failedFirst = reach({ group: 'stopped', steps: [step('House committee', 'done'), step('House', 'stopped'), step('Senate', 'ahead'), step('President', 'ahead')] });
  const downInCommittee = reach({ group: 'stopped', steps: [step('House committee', 'stopped'), step('House', 'ahead')] });
  const [law, both, one, floor, committee] = (['law', 'both', 'one', 'floor', 'committee'] as const).map((group) => reach({ group, steps: [] }));
  assert.ok(law! > vetoed && vetoed > both! && both! > one! && failedSecond === one && one! > failedFirst && failedFirst > floor! && floor! > committee! && downInCommittee === committee);
});
test('a delegate’s page says what they can’t vote on, and leaves out how to read votes it doesn’t have', () => {
  const chapter = { term: { state: 'DC', chamber: 'House', start: '', end: '', party: 'Democrat' }, could: 0, parties: ['Democrat'] };
  assert.equal(votingText(chapter as never), 'No recorded votes. Delegates can’t vote on passing bills.');
  assert.equal(votingText({ ...chapter, term: { ...chapter.term, state: 'PR' } } as never), 'No recorded votes. The resident commissioner can’t vote on passing bills.');
});
test('party totals are given only when the names add up to the official count', () => {
  const v = { ...votes.find((x) => x.id === 'house-2-366')!, yes: 2, no: 1 };
  const box = new BallotBox([v]);
  box.add([cast(v.id, 'R1', 'R', 'nay'), cast(v.id, 'D1', 'D', 'yea'), cast(v.id, 'D2', 'D', 'yea'), cast(v.id, 'D3', 'D', 'not_voting')]);
  assert.deepEqual(box.splits([v]).get(v.id), [{ party: 'Democrat', yes: 2, no: 0 }, { party: 'Republican', yes: 0, no: 1 }]);
  assert.equal(box.splits([{ ...v, yes: 3 }]).size, 0);
});
