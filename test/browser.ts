/** Opens the built site at a computer and a phone size, and fails on errors, sideways scrolling or a dead control. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { isNew } from '../src/opening.ts';
import { serve } from '../src/preview.ts';

const [root, shots] = [join(import.meta.dirname, '../dist'), process.env.SCREENSHOTS];
if (shots) mkdirSync(shots, { recursive: true });

const server = await serve(root, 0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const problems: string[] = [];
/** The Congress the site opens on, and its bills, the newest step first. */
const current = Number(/data-congress="(\d+)"/.exec(readFileSync(join(root, 'index.html'), 'utf8'))![1]);
const bills = JSON.parse(readFileSync(join(root, `data/${current}/bills.json`), 'utf8')) as string[][];
const young = isNew(current, process.env.TODAY ?? new Date().toISOString().slice(0, 10));
const PAGES = ['', 'bills/', 'bills/119/hr7866/', 'bills/119/hr185/', 'bills/119/hr1/', 'hearings/', 'hearings/119522/', 'committees/', 'votes/', 'search/?q=kraninger', 'how-we-know/', 'bills/118/', 'bills/118/hr1/', 'hearings/118/', 'votes/118/', 'topics/', 'topics/housing-and-community-development/', 'topics/health/', 'topics/health/118/', 'topics/social-sciences-and-history/', 'lawmakers/', 'lawmakers/D000626/', 'lawmakers/S000033/', 'lawmakers/N000147/', 'findings/', 'findings/119/veto-hr185/', 'findings/118/'];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    page.on('pageerror', (e: Error) => problems.push(`${width} ${page.url()} ${e.message}`));
    page.on('console', (m: { type(): string; text(): string }) => { if (m.type() === 'error') problems.push(`${width} ${page.url()} ${m.text()}`); });
    for (const path of PAGES) {
      await page.goto(base + path, { waitUntil: 'networkidle' });
      const extra = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
      if (extra > 0) problems.push(`${width} /${path} scrolls sideways by ${extra}px`);
      if (shots) await page.screenshot({ path: join(shots, `${width}-${path.replace(/[^a-z0-9]+/g, '-') || 'home'}.png`), fullPage: true });
    }
    // The home page searches the Congress the site opens on, so what to look for comes from its own list.
    await page.goto(base);
    const [first = ''] = bills[0]!;
    await page.fill('#q', first.split('/')[2]!);
    await page.waitForSelector(`.hits a[href$="${first}"]`);
    // In its first weeks, a Congress can have no bill on the move.
    const picks = page.locator('[data-pick]');
    if (await picks.count() > 1) {
      await picks.nth(1).click();
      assert.equal(await page.locator('[data-panel]:visible').count(), 1);
      assert.equal(await picks.nth(1).getAttribute('aria-pressed'), 'true');
    } else assert.ok(young, 'the home page has bills to pick from');
    await page.goto(`${base}votes/`);
    await page.click('[data-filter] [data-show="Senate"]');
    assert.equal(await page.locator('#allvotes tbody tr:visible:not([data-kind^="Senate"])').count(), 0);
    await page.goto(`${base}search/?q=H.R.+7866&in=119`);
    await page.waitForSelector('.hits a[href$="bills/119/hr7866/"]');
    await page.goto(`${base}search/?q=kraninger&in=119`);
    await page.waitForSelector('.hits a[href*="hearings/"]');
    // A term opens its meaning, and Escape closes it. The citation names the Congress and the official record.
    await page.goto(`${base}bills/119/hr7866/`);
    // A page about a Congress that is over says so in place of the date of its records.
    const over = await page.locator('.foot', { hasText: 'The 119th Congress ended on January 3, 2027.' }).count() > 0;
    await page.locator('.term', { hasText: 'Union Calendar' }).first().click();
    assert.match(await page.locator('.def:popover-open').innerText(), /waiting list/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.def:popover-open').count(), 0);
    await page.click('.cite');
    await page.locator('.cited', { hasText: 'Copied' }).waitFor();
    const cited = await page.evaluate<string>('navigator.clipboard.readText()');
    assert.match(cited, /\(H\.R\. 7866, 119th Congress\)\.” GovData Atlas Congress.*\/bills\/119\/hr7866\/ \(viewed .*Official record: https:\/\/www\.congress\.gov\//);
    assert.equal(/, records as of \w+ \d+, \d{4}\. /.test(cited), !over, cited);
    await page.goto(`${base}bills/119/`);
    await page.selectOption('#group', 'law');
    await page.waitForFunction('/^\\d+ found/.test(document.querySelector("[data-count]").textContent)');
    // Changing Congress keeps the filter, and a search can reach every Congress.
    await page.click('.congs a[href$="bills/118/"]');
    await page.waitForURL(/bills\/118\/\?group=law$/);
    // From the home page to a ZIP code's lawmakers, then to one lawmaker's full record.
    await page.goto(base);
    await page.fill('#yours', '99501');
    await page.click('.yours button');
    await page.waitForURL(/lawmakers\/\?q=99501$/);
    await page.waitForFunction('/99501 is in Alaska/.test(document.querySelector("[data-count]").textContent)');
    assert.equal(await page.locator('[data-people] li:visible').count(), 3);
    // A split ZIP code shows each of its districts, and choosing a state replaces it.
    await page.fill('#find', '02138-1234');
    await page.waitForFunction('/02138 is split/.test(document.querySelector("[data-count]").textContent)');
    assert.ok(await page.locator('[data-people] li[data-chamber="House"]:visible').count() > 1);
    await page.selectOption('#state', 'OH');
    assert.equal(await page.inputValue('#find'), '');
    assert.equal(await page.locator('[data-people] li:visible:not([data-place="OH"])').count(), 0);
    await page.fill('#find', 'davidson');
    await page.click('[data-people] li:visible a');
    await page.waitForURL(/lawmakers\/D000626\/$/);
    await page.selectOption('#in', '119');
    for (const [kind, sign] of [['all', 'Yes'], ['missed', 'Did not vote'], ['split', 'Against most of the party']]) {
      await page.click(`[data-show="${kind}"]`);
      await page.waitForFunction('/^[\\d,]+ votes?\\./.test(document.querySelector("[data-found]").textContent)');
      assert.ok(await page.locator('[data-cast] tr', { hasText: sign! }).count() > 0, kind);
    }
    // A bill on the record can be found by its name, and the list says so when there is none.
    await page.click('[data-show="all"]');
    await page.waitForFunction('/^[\\d,]+ votes?\\./.test(document.querySelector("[data-found]").textContent)');
    const firstTitle = (await page.locator('[data-cast] tr a.t').first().textContent())!;
    await page.fill('#what', firstTitle);
    await page.waitForFunction('/^\\d{1,3} votes?\\./.test(document.querySelector("[data-found]").textContent)');
    assert.equal(await page.locator('[data-cast] tr a.t').first().textContent(), firstTitle);
    await page.fill('#what', 'H.R. 99999');
    await page.waitForFunction('/No recorded vote matches/.test(document.querySelector("[data-found]").textContent)');
    await page.fill('#what', '');
    await page.waitForFunction('/^[\\d,]+ votes?\\./.test(document.querySelector("[data-found]").textContent)');
    await page.selectOption('#in', '118');
    await page.waitForFunction('/202[34]$/.test(document.querySelector("[data-cast] td").textContent)');
    await page.goto(`${base}search/?q=H.R.+1&in=all`);
    await page.waitForSelector('.hits a[href$="bills/116/hr1/"]');
    // A misspelled word, a nickname and a nominee all find something.
    await page.goto(`${base}search/?q=lendng&in=119`);
    await page.waitForSelector('[data-hits] .hits a');
    assert.match(await page.locator('[data-hits] p').first().innerText(), /Showing results for “lending” instead of “lendng”/);
    await page.goto(`${base}search/?q=AOC&in=119`);
    await page.waitForSelector('.hits a[href*="bills/119/"]');
    await page.locator('.hits a[href*="lawmakers/"]', { hasText: 'Ocasio-Cortez' }).first().waitFor();
    // The lawmaker list forgives a misspelled name too.
    await page.goto(`${base}lawmakers/?q=davidsn`);
    await page.locator('[data-people] a:visible', { hasText: 'Davidson' }).first().waitFor();
    await page.goto(`${base}search/?q=mufarrige&in=119`);
    await page.locator('.hits a[href*="votes/119/"]').first().click();
    await page.waitForURL(/votes\/119\/(?:house|senate)\//);
    assert.equal(await page.locator('#roll-call').count(), 1);
    if (await page.locator('#full-roll-call').count() > 0) {
      await page.click('#full-roll-call summary');
      await page.waitForSelector('#full-roll-call ul.names a[href*="lawmakers/"]');
    }
    const began = Date.now();
    await page.goto(`${base}search/?q=lending&in=all`);
    await page.waitForSelector('.hits a[href*="bills/116/"]');
    console.log(`${width}: a search of every Congress took ${Date.now() - began} ms`);
    // The message for an AI app holds the page's facts, gaps and links, and stays short enough to paste.
    for (const [path, about, fact] of [
      ['bills/119/hr7866/', 'H.R. 7866', 'Placed on the Union Calendar, Calendar No. '], ['bills/119/hr1/', 'H.R. 1', '## Who lobbied on it'],
      ['hearings/119522/', 'Financial Services', '## Witnesses'], ['bills/118/hr1/', 'H.R. 1', 'How it ended: '],
    ] as const) {
      await page.goto(base + path);
      await page.click('[data-ask]');
      await page.fill('#ask-question', 'Who gains from this?');
      const text = await page.inputValue('#ask-text');
      const has = (part: string) => { if (!text.includes(part)) problems.push(`${width} /${path} message lacks “${part}”`); };
      for (const part of [about, fact, `https://congress.govdataatlas.com/${path}`, 'https://www.congress.gov/', '/llms.txt', 'Don’t guess']) has(part);
      // A page with no gaps has no such part.
      if (await page.locator('main h2', { hasText: 'Not in our records' }).count()) has('## Not in our records');
      if (!text.endsWith('My question: Who gains from this?')) problems.push(`${width} /${path} message does not end with the question`);
      if (/undefined|127\.0\.0\.1|Ask AI/.test(text)) problems.push(`${width} /${path} message holds page parts it should not`);
      if (text.length > 25_000) problems.push(`${width} /${path} message is ${text.length} characters`);
      if (shots) await page.screenshot({ path: join(shots, `${width}-ask-${path.replace(/[^a-z0-9]+/g, '-')}.png`) });
      if (await page.evaluate<number>('document.querySelector("dialog").scrollWidth - document.querySelector("dialog").clientWidth') > 0) problems.push(`${width} /${path} message window scrolls sideways`);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('dialog:visible').count(), 0);
    }
    // From a bill to its topic, then through that topic's own bills.
    await page.goto(`${base}bills/119/hr7866/`);
    await page.click('.rows a[href*="topics/finance-and-financial-sector/"]');
    await page.selectOption('#group', 'law');
    await page.waitForFunction('/^\\d+ found/.test(document.querySelector("[data-count]").textContent)');
    await page.click('.congs a[href$="/118/"]');
    await page.waitForURL(/finance-and-financial-sector\/118\/\?group=law$/);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
assert.deepEqual(problems, []);
console.log(`${PAGES.length} pages passed at both sizes`);
