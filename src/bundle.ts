/** Puts part of the built site in one HTML file, so a reviewer can open it without a server. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Room for the most linked pages, within the 16 MB a shared page may have. */
const LIMIT = 9_000_000;
/** The one topic page in the preview. */
const TOPIC = 'housing-and-community-development';
const ALWAYS = ['', 'bills/', 'hearings/', 'votes/', 'findings/', 'search/', 'topics/', `topics/${TOPIC}/`, 'bills/119/hr7866/', 'bills/119/hr185/', 'bills/119/hr1/', 'hearings/119522/', 'hearings/119565/', 'hearings/338963/', 'lawmakers/', 'lawmakers/D000626/', 'lawmakers/S000033/'];

/** Runs in the page: shows one saved page at a time, and stands in for the server. */
const RUNTIME = `
const PAGES = JSON.parse(document.getElementById('pages').textContent);
const DATA = JSON.parse(document.getElementById('records').textContent);
const PREVIEW = { search: '', note() {}, fetch: async (url) => ({ ok: true, json: async () => DATA[url.split('/data/')[1]] ?? [] }) };
function show(href) {
  const url = new URL(href, 'http://preview/');
  const saved = PAGES[url.pathname.slice(1)];
  PREVIEW.search = url.search;
  document.getElementById('app').innerHTML = saved ?? PAGES['404.html'].replace(/<p class="lead">.*?<\\/p>/, '<p class="lead">This preview holds part of the site. The full site has a page for this record.</p>');
  scrollTo(0, 0);
  start();
  if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView();
}
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  const href = link?.getAttribute('href');
  if (!href) return;
  if (href.startsWith('/')) { event.preventDefault(); show(href); }
  else if (href.startsWith('#')) { event.preventDefault(); document.getElementById(href.slice(1))?.scrollIntoView(); }
  else { link.target = '_blank'; link.rel = 'noopener'; }
});
document.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.dataset.search !== undefined && event.target.dataset.search !== 'all') show('/search/?q=' + encodeURIComponent(event.target.querySelector('input').value));
});
`;

export function bundle(root: string): string {
  const read = (path: string): string => readFileSync(join(root, path), 'utf8');
  const bodyOf = (path: string): string => /<body>([\s\S]*?)<script type="module"/.exec(read(path))?.[1]?.trim() ?? '';
  const pages: Record<string, string> = { '404.html': bodyOf('404.html') };
  let size = 0;
  const queue = [...ALWAYS];
  for (let i = 0; i < queue.length && size < LIMIT; i += 1) {
    const path = queue[i]!;
    if (path in pages || !existsSync(join(root, path, 'index.html'))) continue;
    const body = pages[path] = bodyOf(`${path}index.html`);
    size += body.length;
    for (const [, next] of body.matchAll(/href="\/((?:findings|bills|hearings)\/[^"#?]+\/)/g)) queue.push(next!);
  }
  const [css, js] = ['css', 'js'].map((ext) => readdirSync(join(root, 'assets')).find((f) => f.endsWith(`.${ext}`))!);
  const styles = read(`assets/${css}`).replace(/url\(fonts\/([^)]+)\)/g, (_, name) => `url(data:font/woff2;base64,${readFileSync(join(root, 'assets/fonts', name)).toString('base64')})`);
  const client = read(`assets/${js}`).replaceAll('fetch(', 'PREVIEW.fetch(').replaceAll('location.search', 'PREVIEW.search').replaceAll('history.replaceState(', 'PREVIEW.note(');
  const json = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');
  // Only the newest Congress fits.
  const newest = Math.max(...readdirSync(join(root, 'data')).filter((f) => /^\d+$/.test(f)).map(Number));
  const records = Object.fromEntries(['bills.json', 'hearings.json', 'votes.json', `topics/${TOPIC}.json`, 'house-votes.json', 'senate-votes.json'].map((f) => [`${newest}/${f}`, JSON.parse(read(`data/${newest}/${f}`)) as unknown]));
  records['lawmakers.json'] = JSON.parse(read('data/lawmakers.json')) as unknown;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GovData Atlas Congress preview</title>
<meta name="claude:search" content="A preview of a site about the U.S. Congress: bills, votes, hearings and lobbying. Holds the home page, search, lists and a few hundred records.">
<style>${styles}</style></head><body><div id="app"></div>
<script type="application/json" id="pages">${json(pages)}</script>
<script type="application/json" id="records">${json(records)}</script>
<script>${RUNTIME}function start() {\n${client}\n}\nshow('/');</script></body></html>\n`;
}

if (process.argv[1] === import.meta.filename) {
  const out = process.argv[2] ?? join(import.meta.dirname, '../dist-preview.html');
  const page = bundle(join(import.meta.dirname, '../dist'));
  writeFileSync(out, page);
  console.log(`${out}, ${(page.length / 1e6).toFixed(1)} MB`);
}
