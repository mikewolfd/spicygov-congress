import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { html, safeUrl } from '../src/html.ts';
import { gaps } from '../src/pages/hearing.ts';
import { withLaw } from '../src/pages/layout.ts';
import { SiteWriter } from '../src/write.ts';
import { earlier, hearing, records } from './records.ts';

const out = mkdtempSync(join(tmpdir(), 'congress-'));
const writer = new SiteWriter({ out, base: '/x/', congresses: [118, 119] });
writer.add(earlier);
writer.add(records);
const read = (path: string): string => readFileSync(join(out, path), 'utf8');
const pages = readdirSync(out, { recursive: true }).map(String).filter((p) => p.endsWith('.html'));

test('record text can never become markup, and only web addresses become links', () => {
  assert.equal(html`<b>${'<script>'}</b>`.text, '<b>&lt;script&gt;</b>');
  assert.match(read('bills/119/hr7866/index.html'), /Example &amp; Sons &lt;Bankers&gt;/);
  assert.equal(safeUrl('javascript:alert(1)'), undefined);
});
test('every link inside the site opens a page or file that exists', () => {
  for (const path of pages) {
    for (const [, href] of read(path).matchAll(/(?:href|src)="\/x\/([^"#?]*)/g)) {
      const target = join(out, href!);
      assert.ok(existsSync(href === '' || href!.endsWith('/') ? join(target, 'index.html') : target), `${path} links to ${href}`);
    }
  }
});
test('every page has one main heading, a title and a description', () => {
  for (const path of pages) {
    const text = read(path);
    assert.equal(text.match(/<h1/g)?.length, 1, path);
    assert.match(text, /<title>[^<]+<\/title>/);
    assert.match(text, /<meta name="description" content="[^"]+">/);
    assert.doesNotMatch(text, /undefined|\[object|NaN/, path);
  }
});
test('a hearing says what is missing and never that a listed witness did not speak', () => {
  const text = read('hearings/119522/index.html');
  assert.match(text, /A transcript\./);
  assert.doesNotMatch(text, /did not (?:speak|testify)/i);
});
test('a hearing never lists something as missing that its page links to', () => {
  const coverage = { recording: 'unknown', documents: 'unknown' };
  assert.deepEqual(gaps({ ...hearing, coverage }), ['A transcript. They often come out months later.']);
  assert.ok(gaps({ ...hearing, coverage, recordings: [] }).includes('A recording.'));
  assert.ok(gaps({ ...hearing, recordings: [] }).includes('A link to the recording. One exists.'));
});
test('an earlier Congress has its own lists, and its unfinished bills are over', () => {
  const page = read('bills/118/hr7866/index.html');
  assert.match(page, /No vote on it is on record before this Congress ended/);
  assert.match(page, /href="\/x\/bills\/118\/"/);
  assert.doesNotMatch(page, /waiting for a vote|still needs|A date for a vote/i);
  assert.match(read('bills/118/index.html'), /Every bill in the 118th Congress/);
  assert.match(read('index.html'), /Earlier Congresses[\s\S]*href="\/x\/bills\/118\/"/);
  assert.equal(read('bills/119/index.html'), read('bills/index.html'));
  assert.match(read('robots.txt'), /sitemap-118\.txt/);
});
test('a lawmaker’s page covers every Congress they served in, and names link to it', () => {
  const page = read('lawmakers/D000626/index.html');
  assert.match(page, /Representative for Ohio’s 8th District, Republican/);
  assert.match(page, /First took office on June 9, 2016\./);
  assert.match(page, /Missed 1 of 3 recorded votes\. Voted against most Republicans once\./);
  assert.match(page, /href="\/x\/bills\/119\/hr7866\/"[\s\S]*href="\/x\/bills\/118\/hr7866\/"/);
  for (const bill of ['119/hr7866', '118/hr7866']) assert.match(read(`bills/${bill}/index.html`), /href="\/x\/lawmakers\/D000626\/">Warren Davidson<\/a>/);
});
test('a member of Congress on a witness list links to their page', () => assert.match(read('hearings/119522/index.html'), /href="\/x\/lawmakers\/B001282\/">Andy Barr<\/a>/));
test('someone who left is never shown as in office, and a delegate’s empty record is explained', () => {
  assert.match(read('lawmakers/L000564/index.html'), /Former representative for California’s 1st District[\s\S]*and left on January 6, 2026/);
  assert.match(read('lawmakers/N000147/index.html'), /Delegate for the District of Columbia[\s\S]*can’t vote on passing bills/);
  assert.match(read('lawmakers/index.html'), /7 lawmakers in office/);
});
test('a finding has a lasting page that shows its evidence, its gaps and the bill', () => {
  const veto = read('findings/119/veto-hr185/index.html');
  assert.match(veto, /<h1>Congress made the Epstein Files Transparency Act II law over the president’s veto<\/h1>/);
  assert.match(veto, /href="\/x\/bills\/119\/hr185\/"/);
  assert.match(veto, /How sure are we\?[\s\S]*What we don’t know/);
  assert.match(veto, /Public Law 119-164/);
  const rejected = read('findings/119/senate-2-334/index.html');
  assert.match(rejected, /Republicans<\/span><\/td><td>47/);
  assert.match(rejected, /One member<?.* voted against most of their own party/);
  assert.match(read('bills/119/hr185/index.html'), /href="\/x\/findings\/119\/veto-hr185\/"/);
});
test('every public law number opens the law', () => {
  const link = '<a class="" href="https://www.congress.gov/119/plaws/publ164/PLAW-119publ164.pdf">';
  const bill = read('bills/119/hr185/index.html');
  assert.ok(bill.includes(`It became ${link}Public Law 119-164</a> on December 17, 2026`));
  assert.ok(bill.includes(`Became Public Law No: ${link}119-164</a>.`));
  assert.ok(read('findings/119/veto-hr185/index.html').includes(`It is on record as ${link}Public Law 119-164</a>.`));
  for (const path of pages) {
    const text = read(path).replace(/<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>|<a [^>]*>[\s\S]*?<\/a>/g, '');
    assert.doesNotMatch(text, /Public Law (?:No: ?)?\d/, path);
  }
  assert.equal(withLaw('Became Private Law No: 118-1. <b>', {}).text, 'Became Private Law No: 118-1. &lt;b&gt;');
});
test('the home page shows findings straight after search', () => {
  const home = read('index.html');
  const at = ['data-search', 'id="findings"', 'id="start"', 'id="bills"'].map((s) => home.indexOf(s));
  assert.ok(at.every((n, i) => n > (at[i - 1] ?? 0)), at.join());
});
test('two records cannot take one address', () => assert.throws(() => writer.add(earlier), /Two pages/));
