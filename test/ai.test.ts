import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SiteWriter } from '../src/write.ts';
import { earlier, records } from './records.ts';

const out = mkdtempSync(join(tmpdir(), 'congress-ai-'));
const writer = new SiteWriter({ out, congresses: [118, 119] });
writer.add(earlier);
writer.add({ ...records, bills: [...records.bills, { ...records.bills[0]!, id: '119-s-9', type: 's', number: 9, title: 'A bill to name "one, two"' }] });
const read = (path: string): string => readFileSync(join(out, path), 'utf8');

test('the guide for AI tools links only to files that exist', () => {
  const guide = read('llms.txt');
  const links = [...guide.matchAll(/\(https:\/\/congress\.govdataatlas\.com\/([^)]*)\)/g)].map((m) => m[1]!);
  assert.equal(links.length, 6);
  for (const path of links) assert.ok(existsSync(join(out, path)), path);
  assert.match(guide, /December 23, 2026/);
});
test('the tables quote text with commas and leave unknown values blank', () => {
  const [header, ...rows] = read('data/119/bills.csv').trimEnd().split('\n');
  assert.equal(rows.length, 5);
  assert.match(header!, /^bill,title,status,/);
  assert.match(read('data/119/bills.csv'), /^S\. 9,"A bill to name ""one, two""",/m);
  assert.match(rows[0]!, /^H\.R\. 7866,.*,Warren Davidson,R,OH,2,Finance and Financial Sector,,0,1,1,https:\/\/congress\.govdataatlas\.com\/bills\/119\/hr7866\/,$/);
  assert.match(read('data/119/hearings.csv'), /"Kathleen Kraninger, President and CEO, Florida Bankers Association; Heath Tarbert; Andy Barr, Member of Congress",H\.R\. 7866,1,1,/);
  assert.match(read('data/119/votes.csv'), /^2026-12-16,House,366,H\.R\. 11244,.*,Failed,Failed,205,216,281,,National Defense Authorization Act for Fiscal Year 2027$/m);
});
test('each record offers a message for an AI app, hidden until the script can make it', () => {
  assert.match(read('bills/119/hr7866/index.html'), /<button [^>]*data-ask="bill" data-up-to="December 23, 2026" hidden>/);
  assert.match(read('hearings/119522/index.html'), /data-ask="hearing"/);
});
