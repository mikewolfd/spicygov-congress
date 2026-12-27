import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLaws } from '../src/laws.ts';
import { washingtonDay } from '../src/load.ts';
import type { Bill } from '../src/model.ts';
import { lending } from './records.ts';

const became = (number: number, date: string): Bill => ({
  ...lending, actions: [{ date, text: `Became Public Law No: 119-${number}.` }],
  versions: [{ code: 'public-law', name: 'Public Law', date }, { code: 'enr', name: 'Enrolled Bill', date, url: `https://www.congress.gov/enr${number}.pdf` }],
});

test('a law number opens the law once its text is out, and the final bill until then', async () => {
  const [out, waiting, old, never] = [became(162, '2026-12-10'), became(155, '2026-12-03'), became(1, '2025-01-29'), { ...lending }];
  const asked: string[] = [];
  const result = await findLaws([out, waiting, old, never], '2026-12-27', async (url) => { asked.push(url); return url.includes('publ162'); });
  assert.deepEqual(result, { laws: 3, asked: 2, waiting: ['119-155'] });
  assert.deepEqual(out.law, { number: '119-162', published: true, url: 'https://www.congress.gov/119/plaws/publ162/PLAW-119publ162.pdf' });
  assert.equal(out.versions[0]!.url, out.law!.url);
  assert.deepEqual(waiting.law, { number: '119-155', published: false, url: 'https://www.congress.gov/enr155.pdf' });
  assert.equal(waiting.versions[0]!.url, undefined);
  assert.equal(old.law!.published, true);
  assert.equal(asked.length, 2);
  assert.equal(never.law, undefined);
});
test('a law text stamped at the end of a Washington day keeps that day', () => {
  assert.equal(washingtonDay('2026-12-18T04:59:59Z'), '2026-12-17');
  assert.equal(washingtonDay(new Date('2026-07-05T03:59:59Z')), '2026-07-04');
  assert.equal(washingtonDay('2026-11-24'), '2026-11-24');
  assert.equal(washingtonDay(new Date('2026-11-24T00:00:00Z')), '2026-11-24');
});
