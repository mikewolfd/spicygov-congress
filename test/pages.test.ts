import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { html, safeUrl } from '../src/html.ts';
import { SiteWriter } from '../src/write.ts';
import { earlier, records } from './records.ts';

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
test('the home page shows findings straight after search', () => {
  const home = read('index.html');
  const at = ['data-search', 'id="findings"', 'id="start"', 'id="bills"'].map((s) => home.indexOf(s));
  assert.ok(at.every((n, i) => n > (at[i - 1] ?? 0)), at.join());
});
test('two records cannot take one address', () => assert.throws(() => writer.add(earlier), /Two pages/));
