// Every page works as plain HTML. This adds search, filters, and the bill and state pickers.
const base = document.querySelector('.logo').getAttribute('href');
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
};
const count = (n) => n.toLocaleString('en-US');
const isWebUrl = (u) => typeof u === 'string' && /^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(u);

/** Bills that got further come first. A resolution one chamber agrees to is often a tribute, and naming a post office is not what most searches want, so neither counts. */
const FURTHEST = ['law', 'president', 'both', 'one', 'floor', 'stopped', 'committee'];
const rankOf = (row) => (/^Agreed to in the /.test(row[2]) || /^(A bill )?to (designate|name|rename) /i.test(row[1]) ? 5 : FURTHEST.indexOf(/^Vetoed/.test(row[2]) ? 'president' : row[4]));

/** Wait for a pause in typing: looking up the spelling of a half-typed word is slow on a phone. */
const soon = (run) => {
  let timer;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 200); };
  schedule.cancel = () => { clearTimeout(timer); };
  return schedule;
};

const track = typeof __civicTrack !== 'undefined' ? __civicTrack : null;
const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
const canonicalLink = typeof document !== 'undefined' ? document.querySelector('link[rel=canonical]') : null;
const isNotFoundPage = Boolean((canonicalLink?.href ?? canonicalLink?.getAttribute?.('href') ?? '').endsWith('/404.html'));
const pageRoute = isNotFoundPage
  ? { route_template: '/404', surface: 'not_found', item_id: '' }
  : track ? track.classifyRoute(location.pathname, base) : { route_template: '/', surface: 'other', item_id: '' };
const httpError = (msg, status) => Object.assign(new Error(msg), { httpStatus: status });
const trackError = (surface, action_name, engine_path, error, t0, item_id = '') => track?.send({
  event: 'client_error', surface, route_template: pageRoute.route_template, action_name, engine_path,
  ...(item_id ? { item_id } : {}), status: 'fetch_error', http_status: error?.httpStatus ?? 0, latency_ms: Math.max(0, Math.round(nowMs() - t0)),
});

track?.send({
  event: 'view_open', surface: pageRoute.surface, route_template: pageRoute.route_template,
  ...(pageRoute.item_id ? { item_id: pageRoute.item_id } : {}),
  referrer_kind: track.classifyReferrer(typeof document !== 'undefined' ? document.referrer : '', location.hostname), status: 'ok',
});

if (track && typeof document.addEventListener === 'function') {
  document.addEventListener('click', (event) => {
    const a = event.target?.closest?.('a[href]');
    const rawHref = a?.getAttribute('href');
    if (!rawHref || rawHref.startsWith('#')) return;
    let url;
    try { url = new URL(rawHref, location.href); } catch { return; }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === location.origin) return;
    track.send({ event: 'action', surface: pageRoute.surface, route_template: pageRoute.route_template, action_name: track.classifyOutbound(url, a.textContent ?? ''), item_id: url.hostname.toLowerCase(), status: 'ok' });
  });
}

function bindResultClicks(container, surface, session) {
  if (!track || !container || typeof container.addEventListener !== 'function') return;
  container.addEventListener('click', (event) => {
    const a = event.target?.closest?.('a[href]');
    const li = a?.closest('li');
    const ul = li?.parentElement;
    if (!li || !ul || (ul !== container && !container.contains?.(ul))) return;
    const rank = Array.from(ul.children).indexOf(li) + 1;
    if (rank < 1) return;
    const active = session ? session.flush() : null;
    const { result_kind, item_id } = track.classifyResultLink(a.getAttribute('href'), base);
    track.send({
      event: 'result_click', surface, route_template: pageRoute.route_template,
      ...(active?.search_id ? { search_id: active.search_id } : {}), rank, result_kind, item_id,
      latency_ms: active ? Math.max(0, Math.round(nowMs() - active.settledAt)) : 0, status: 'ok',
    });
  });
}

const loaded = {};
const loadStats = {};
const reportedPerf = new Set();
let firstSearchPerfSent = false;
function load(kind, congress) {
  const key = kind === 'lawmakers' ? kind : `${congress}/${kind}`;
  if (!loaded[key]) {
    const stat = { startedAt: nowMs(), doneAt: 0, bytes: 0 };
    loadStats[key] = stat;
    loaded[key] = fetch(`${base}data/${key}.json`).then((r) => {
      if (!r.ok) throw httpError(`${key} index: ${r.status}`, r.status);
      const len = Number(r.headers?.get?.('content-length') ?? 0);
      if (Number.isFinite(len) && len > 0) stat.bytes = len;
      return r.json();
    }).then((rows) => {
      stat.doneAt = nowMs();
      return rows.map((row) => record(row[1], `${row[2]} ${row[5]}`, { row, congress, kind, ...(kind === 'bills' || kind.startsWith('topics/') ? { number: row[5].split(' ')[0], rank: rankOf(row) } : {}) }));
    }).catch((error) => { delete loaded[key]; delete loadStats[key]; throw error; });
  }
  return loaded[key];
}
function reportColdPerf(keys, surface, itemId, alwaysIfFirstSearch = false) {
  if (!track) return;
  const fresh = keys.filter((k) => loadStats[k]?.doneAt && !reportedPerf.has(k));
  if (!fresh.length) return;
  let [maxDur, totalBytes] = [0, 0];
  for (const k of fresh) {
    reportedPerf.add(k);
    const s = loadStats[k];
    const dur = s.doneAt - s.startedAt;
    if (dur > maxDur) maxDur = dur;
    totalBytes += s.bytes;
  }
  const latencyMs = Math.max(0, Math.round(maxDur));
  const isFirst = alwaysIfFirstSearch && !firstSearchPerfSent;
  if (!isFirst && latencyMs < 100) return;
  if (alwaysIfFirstSearch) firstSearchPerfSent = true;
  track.send({ event: 'data_perf', surface, route_template: pageRoute.route_template, engine_path: 'static-index', item_id: itemId, latency_ms: latencyMs, bytes: totalBytes, status: 'ok' });
}
const joined = {};
/** The same list each time, so what the search works out about it is kept. */
const loadAll = (kind, congresses) => {
  if (kind === 'lawmakers') return load(kind);
  const key = `${kind} ${congresses}`;
  joined[key] ??= Promise.all(congresses.map((c) => load(kind, c))).then((lists) => lists.flat()).catch((error) => { delete joined[key]; throw error; });
  return joined[key];
};
const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** The witness that made a hearing match, so the reader sees why it is listed. */
function because({ row, kind }, words) {
  if (kind !== 'hearings' || !words.length || mentions(`${row[1]} ${row[2]}`, words, true)) return '';
  const names = row[5].split(' | ');
  return names.find((name) => mentions(name, words, true)) ?? names.find((name) => mentions(name, words)) ?? '';
}
/** The five digits when the text is a ZIP code, with or without the four extra digits. */
const zipIn = (text) => /^\s*(\d{5})(?:[-\s]?\d{4})?\s*$/.exec(text)?.[1];
const zipGroups = {};
/** The districts that a ZIP code reaches, or nothing for one we don't know. */
const lookUp = (zip) => {
  const prefix = zip.slice(0, 3);
  zipGroups[prefix] ??= fetch(`${base}data/zips/${prefix}.json`).then((r) => {
    if (!r.ok && r.status !== 404) throw httpError(`ZIP codes: ${r.status}`, r.status);
    return r.ok ? r.json() : {};
  }).catch((error) => { delete zipGroups[prefix]; throw error; });
  return zipGroups[prefix].then((group) => group[zip]);
};
const correction = (changed) => (changed.length ? `Showing results for ${changed.map(([typed, used]) => `“${used}” instead of “${typed}”`).join(' and ')}. ` : '');
/** Offers the likelier spelling of a rare word. The search itself keeps the word as typed. */
const offer = (maybe, address) => (maybe ? ['Did you mean ', el('a', { href: address }, `“${maybe}”`), '? '] : []);
const KINDS = [['lawmakers', 'lawmaker', 'Lawmakers'], ['bills', 'bill', 'Bills'], ['hearings', 'hearing', 'Hearings and meetings'], ['votes', 'vote', 'Recorded votes']];

for (const form of document.querySelectorAll('[data-search]')) {
  const input = form.querySelector('input');
  const hits = form.parentElement.querySelector('[data-hits]');
  const scope = form.querySelector('select');
  const surface = form.dataset.search === 'all' ? 'search' : 'home_search';
  const searchSession = track ? track.createSearchSession() : null;
  bindResultClicks(hits, surface, searchSession);
  const chosen = () => scope?.value ?? form.dataset.congress;
  const congresses = () => {
    const named = billNumber(input.value)?.congress;
    if (named && scope && [...scope.options].some((o) => o.value === named)) return [named];
    return chosen() === 'all' ? [...scope.options].map((o) => o.value).filter((v) => v !== 'all') : [chosen()];
  };
  let turn = 0;
  const run = async (immediate = false) => {
    const text = input.value.trim();
    const mine = ++turn;
    if (text.length < 2) { searchSession?.clear(); hits.replaceChildren(); return; }
    const t0 = nowMs();
    const activeCongresses = congresses();
    try {
      const groups = await Promise.all(KINDS.map(([kind]) => loadAll(kind, activeCongresses)));
      if (mine !== turn) return;
      const perfKeys = ['lawmakers', ...activeCongresses.flatMap((c) => ['bills', 'hearings', 'votes'].map((k) => `${c}/${k}`))];
      const scopeLabel = activeCongresses.length > 1 ? 'all' : String(activeCongresses[0] ?? chosen() ?? '');
      reportColdPerf(perfKeys, surface, scopeLabel, true);
      const { found, changed, maybe, words } = search(groups, text);
      const total = found.reduce((n, rows) => n + rows.length, 0);
      searchSession?.record({
        surface,
        route_template: pageRoute.route_template,
        query: text,
        result_count: total,
        latency_ms: nowMs() - t0,
        engine_path: 'static-index',
        filters: scopeLabel ? `congress=${scopeLabel}` : '',
        immediate,
      });
      const item = (r) => {
        const what = r.kind === 'hearings' ? r.row[4] : '';
        return el('li', {}, el('a', { href: base + r.row[0] }, r.row[1], el('span', {}, [what, day(r.row[3]), because(r, words) || r.row[2]].filter(Boolean).join('. '))));
      };
      const query = encodeURIComponent(text);
      const counted = (rows, i) => `${count(rows.length)} ${rows.length === 1 ? KINDS[i][1] : KINDS[i][0]}`;
      const all = (rows, i) => {
        const [kind] = KINDS[i];
        if (kind === 'lawmakers') return [' ', el('a', { href: `${base}lawmakers/?q=${query}` }, `All ${count(rows.length)} matching lawmakers`)];
        return activeCongresses.flatMap((c) => {
          const n = rows.filter((r) => r.congress === c).length;
          return n ? [' ', el('a', { href: `${base}${kind}/${c}/?q=${query}` }, activeCongresses.length > 1 ? `${ordinal(Number(c))} Congress, ${count(n)}` : `All ${count(n)} matching ${kind}`)] : [];
        });
      };
      const note = el('p', { className: 's after' }, correction(changed), ...offer(maybe, `${base}search/?${new URLSearchParams({ q: maybe, ...(scope ? { in: scope.value } : {}) })}`), total ? `Found ${found.map(counted).filter((_, i) => found[i].length).join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : zipIn(text) ? '' : 'Nothing matches. Try fewer words, or a bill number such as H.R. 1.');
      if (zipIn(text)) note.append(' ', el('a', { href: `${base}lawmakers/?q=${zipIn(text)}` }, `See who represents ZIP code ${zipIn(text)}`));
      if (!scope && form.dataset.earlier !== undefined) note.append(' ', el('a', { href: `${base}search/?q=${query}&in=all` }, 'Search earlier Congresses too'));
      if (scope && !total && !zipIn(text) && scope.value !== 'all') note.append(' ', el('a', { href: `?q=${query}&in=all` }, 'Search every Congress'));
      if (form.dataset.search === 'all') {
        hits.replaceChildren(note, ...found.flatMap((rows, i) => (rows.length ? [el('section', {}, el('h2', {}, KINDS[i][2]), el('ul', { className: 'hits' }, ...rows.slice(0, 12).map(item)), ...(rows.length > 12 ? [el('p', { className: 's after' }, 'See the rest:', ...all(rows, i))] : []))] : [])));
      } else {
        // A few of each kind, then whatever fills the list.
        const first = found.flatMap((rows, i) => rows.slice(0, [1, 2, 2, 1][i]));
        const shown = new Set(first);
        for (const r of found.flat()) if (shown.size < 6) shown.add(r);
        const rest = total > shown.size ? [' ', el('a', { href: `${base}search/?q=${query}` }, 'See all results')] : [];
        note.append(...rest);
        hits.replaceChildren(...(total ? [el('ul', { className: 'hits', ariaLabel: 'Results' }, ...found.flat().filter((r) => shown.has(r)).map(item)), note] : [note]));
      }
      hits.setAttribute('role', 'status');
    } catch (error) {
      if (mine === turn) {
        hits.replaceChildren(el('p', { className: 's after' }, 'Search could not load. Check your connection and try again.'));
        trackError(surface, 'search_index_load', 'static-index', error, t0);
      }
    }
  };
  const debounced = soon(() => run(false));
  input.addEventListener('focus', () => { for (const [kind] of KINDS) loadAll(kind, congresses()).catch(() => {}); }, { once: true });
  input.addEventListener('input', debounced);
  if (form.dataset.search === 'all') {
    const params = new URLSearchParams(location.search);
    input.value = params.get('q') ?? '';
    if (scope && [...scope.options].some((o) => o.value === params.get('in'))) scope.value = params.get('in');
    const keep = () => {
      debounced.cancel();
      history.replaceState(null, '', `?${new URLSearchParams({ q: input.value.trim(), ...(scope ? { in: scope.value } : {}) })}`);
      run(true);
    };
    form.addEventListener('submit', (event) => { event.preventDefault(); keep(); });
    scope?.addEventListener('change', keep);
    run(input.value.trim().length >= 2);
  } else {
    form.addEventListener('submit', () => { debounced.cancel(); searchSession?.flush(); });
  }
}

for (const form of document.querySelectorAll('[data-list]')) {
  const [input, select] = [form.querySelector('input'), form.querySelector('select')];
  const [note, list, next] = ['[data-count]', '[data-rows]', '[data-next]'].map((s) => document.querySelector(s));
  const listKind = form.dataset.list;
  const surface = listKind.startsWith('topics/') ? 'topic_list' : `${listKind}_list`;
  const searchSession = track ? track.createSearchSession() : null;
  bindResultClicks(list, surface, searchSession);
  const params = new URLSearchParams(location.search);
  input.value = params.get('q') ?? '';
  if ([...select.options].some((o) => o.value === params.get('group'))) select.value = params.get('group');
  let [found, shown, words, fixed, maybe, none] = [[], 0, [], '', '', false];
  const more = () => {
    list.append(...found.slice(shown, shown + 50).map((r) => el('li', {}, el('span', { className: 's' }, day(r.row[3])), el('a', { href: base + r.row[0] }, r.row[1]), el('span', { className: 's' }, because(r, words) || r.row[2]))));
    shown = Math.min(shown + 50, found.length);
    next.hidden = shown >= found.length;
    note.replaceChildren(fixed, ...offer(maybe, `?${new URLSearchParams({ q: maybe, group: select.value })}`), found.length ? `${count(found.length)} found.${shown < found.length ? ` ${count(shown)} shown.` : ''}` : none ? 'Nothing is on record yet.' : 'Nothing matches. Try fewer words or another choice.');
  };
  let turn = 0;
  const run = async (immediate = false) => {
    const mine = ++turn;
    const text = input.value.trim();
    const t0 = nowMs();
    try {
      const rows = await load(listKind, form.dataset.congress);
      if (mine !== turn) return;
      const key = `${form.dataset.congress}/${listKind}`;
      reportColdPerf([key], surface, key, false);
      none = !rows.length;
      const result = search([rows], text);
      found = result.found[0].filter((r) => !select.value || r.row[4] === select.value);
      [words, fixed, maybe] = [result.words, correction(result.changed), result.maybe];
      shown = 0;
      list.replaceChildren();
      more();
      if (text.length >= 2) {
        const filters = select.value ? `congress=${form.dataset.congress}&group=${select.value}` : `congress=${form.dataset.congress}`;
        searchSession?.record({
          surface,
          route_template: pageRoute.route_template,
          query: text,
          result_count: found.length,
          latency_ms: nowMs() - t0,
          engine_path: 'static-index',
          filters,
          immediate,
        });
      } else {
        searchSession?.clear();
      }
      const now = new URLSearchParams([['q', text], ['group', select.value]].filter(([, v]) => v));
      history.replaceState(null, '', now.size ? `?${now}` : location.pathname);
    } catch (error) {
      if (mine === turn) {
        note.textContent = 'The full list could not load. The newest records are shown.';
        trackError(surface, 'list_index_load', 'static-index', error, t0, `${form.dataset.congress}/${listKind}`);
      }
    }
  };
  const debounced = soon(() => run(false));
  form.addEventListener('submit', (event) => { event.preventDefault(); debounced.cancel(); run(true); });
  input.addEventListener('input', debounced);
  select.addEventListener('change', () => { debounced.cancel(); run(true); });
  next.addEventListener('click', more);
  run(input.value.trim().length >= 2);
}

// Changing Congress keeps what the reader was looking for.
for (const link of document.querySelectorAll('.congs a')) link.addEventListener('click', () => { link.search = location.search; });

for (const picker of document.querySelectorAll('[data-picker]')) {
  const buttons = [...picker.querySelectorAll('[data-pick]')];
  picker.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pick]');
    if (!button) return;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
    for (const panel of picker.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== button.dataset.pick;
    // On a phone the panel sits below the list, out of sight.
    if (matchMedia('(max-width: 820px)').matches) picker.querySelector('.pb').scrollIntoView({ block: 'start' });
  });
}

for (const group of document.querySelectorAll('[data-filter]')) {
  const table = document.getElementById(group.dataset.filter);
  const more = document.querySelector(`[data-more="${table.id}"]`);
  const rows = [...table.tBodies[0].rows];
  const buttons = [...group.querySelectorAll('button')];
  const size = Number(table.dataset.page);
  const find = document.querySelector(`[data-find="${table.id}"]`);
  const texts = find && rows.map((row) => record(row.cells[2].textContent, row.textContent, { row }));
  let wanted = rows;
  const matching = (kind) => wanted.filter((r) => kind === 'All' || r.dataset.kind.split(' ').includes(kind));
  let [kind, limit] = ['All', size];
  const draw = () => {
    const found = matching(kind);
    const visible = new Set(found.slice(0, limit));
    for (const row of rows) row.hidden = !visible.has(row);
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.show === kind));
    more.hidden = found.length <= limit;
  };
  const counts = buttons.map((b) => b.appendChild(document.createTextNode('')));
  const tally = () => buttons.forEach((b, i) => { counts[i].data = ` ${count(matching(b.dataset.show).length)}`; });
  tally();
  group.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) { kind = button.dataset.show; limit = size; draw(); }
  });
  if (find) {
    const note = document.querySelector('[data-found]');
    const seek = () => {
      const text = find.value.trim();
      const { found: [hits], changed } = search([texts], text);
      wanted = hits.map((r) => r.row);
      limit = size;
      note.textContent = text ? `${correction(changed)}${hits.length ? `${count(hits.length)} found.` : 'Nothing matches. Try fewer words.'}` : '';
      history.replaceState(null, '', text ? `?q=${encodeURIComponent(text)}` : location.pathname + location.hash);
      tally();
      draw();
    };
    find.form.addEventListener('submit', (event) => event.preventDefault());
    find.addEventListener('input', soon(seek));
    find.value = new URLSearchParams(location.search).get('q') ?? '';
    if (find.value) seek();
    // A link to one vote opens it, even when it is far down the list.
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target && rows.includes(target)) limit = Math.max(limit, rows.indexOf(target) + 1);
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
  }
  more.addEventListener('click', () => { limit += size; draw(); });
  draw();
}

// Finds a lawmaker by ZIP code, name, place or chamber. A link from the home page can bring the ZIP code.
const finder = document.querySelector('[data-lawmakers]');
if (finder) {
  const [input, state, chamber] = ['find', 'state', 'chamber'].map((id) => document.getElementById(id));
  const note = document.querySelector('[data-count]');
  const people = [...document.querySelectorAll('[data-people] li')];
  const gone = document.querySelector('.gone');
  const names = people.map((li) => record(li.querySelector('a').textContent, `${li.textContent} ${li.dataset.also ?? ''}`, { li }));
  const all = note.textContent;
  const everyone = document.querySelector('[data-everyone]');
  // The answer to a ZIP code says whether it is split.
  const maybeSplit = document.querySelector('[data-split]');
  const placeNames = Object.fromEntries([...state.options].map((o) => [o.value, o.textContent.replace(/^(?=District|Northern|U\.S\.)/, 'the ')]));
  let open = false;
  let turn = 0;
  const params = new URLSearchParams(location.search);
  if ([...state.options].some((o) => o.value === params.get('state'))) state.value = params.get('state');
  input.value = params.get('q') ?? '';
  const show = (wanted) => {
    for (const li of people) li.hidden = !(wanted(li) && (!state.value || li.dataset.place === state.value) && (!chamber.value || li.dataset.chamber === chamber.value));
    return people.filter((li) => !li.hidden);
  };
  const serving = people.filter((li) => !gone?.contains(li));
  let moved = false;

  const seat = ([place, district]) => (district ? `${placeNames[place]}’s ${ordinal(district)} District` : placeNames[place]);
  const holds = (li, [place, district]) => li.dataset.chamber === 'House' && li.dataset.place === place && (district === 0 || li.dataset.district === String(district));
  const list = (items) => items.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const house = (text) => el('a', { href: finder.dataset.house }, text);
  let lastLookupKey = '';
  const emitLookup = (itemId, enginePath, resultCount, latencyMs, status = 'ok') => {
    if (!track || !itemId) return;
    const filters = chamber.value ? `chamber=${chamber.value.toLowerCase()}` : '';
    const key = `${enginePath}\0${itemId}\0${filters}`;
    if (key === lastLookupKey) return;
    lastLookupKey = key;
    track.send({
      event: 'action',
      surface: 'lawmakers',
      route_template: pageRoute.route_template,
      action_name: 'lawmaker_lookup',
      engine_path: enginePath,
      item_id: itemId,
      result_count: resultCount,
      status,
      latency_ms: Math.max(0, Math.round(latencyMs)),
      ...(filters ? { filters } : {}),
    });
  };
  const drawZip = async (zip) => {
    const mine = ++turn;
    const t0 = nowMs();
    let found;
    try { found = await lookUp(zip); } catch (error) {
      if (mine === turn) {
        show(() => false);
        note.textContent = 'The ZIP code list could not load. Check your connection and try again, or choose your state.';
        trackError('lawmakers', 'zip_load', 'zip-lookup', error, t0, `zip:${zip.slice(0, 3)}xx`);
      }
      return;
    }
    if (mine !== turn) return;
    maybeSplit.hidden = Boolean(found);
    everyone.hidden = true;
    if (gone) gone.hidden = true;
    const parts = (found?.now ?? []).filter(([place]) => placeNames[place]);
    const speaksFor = (li) => serving.includes(li) && parts.some((part) => (li.dataset.chamber === 'Senate' ? li.dataset.place === part[0] : holds(li, part)));
    const matched = show(speaksFor);
    emitLookup(`zip:${zip.slice(0, 3)}xx`, 'zip-lookup', matched.length, nowMs() - t0, matched.length ? 'ok' : 'zero');
    // The representative of the largest part comes first, after the senators.
    serving[0]?.parentElement.prepend(...serving.filter((li) => speaksFor(li) && li.dataset.chamber === 'Senate'), ...parts.flatMap((part) => serving.filter((li) => holds(li, part))));
    moved = true;
    if (!parts.length) {
      note.replaceChildren(found ? `ZIP code ${zip} is outside the places that send someone to Congress.` : `We don’t have ZIP code ${zip}. Check the number, or choose your state.`);
      return;
    }
    const [[place, district]] = parts;
    const say = [`ZIP code ${zip} `];
    if (district === null) say.push(`is in ${placeNames[place]}, but we can’t tell which district it’s in. That’s common when it has only post office boxes. To find your representative, `, house('look up your street address'), '.');
    else if (parts.length === 1) say.push(district ? `is in ${seat(parts[0])}.` : `is in ${placeNames[place]}, which has one seat in the House.`);
    else if (parts.slice(1).every((part) => part[2] < 1)) say.push(`is almost all in ${seat(parts[0])}. Less than 1% is in ${list(parts.slice(1).map(seat))}. If you’re near the edge, `, house('look up your street address'), '.');
    else say.push(`is split. ${list(parts.map((part) => `${part[2] < 1 ? 'less than 1%' : `about ${Math.min(part[2], 99)}%`} is in ${seat(part)}`)).replace(/^./, (c) => c.toUpperCase())}. To see which is yours, `, house('look up your street address'), '.');
    const empty = parts.filter((part) => part[1] !== null && !serving.some((li) => holds(li, part)));
    if (empty.length) say.push(` We have nobody listed for ${list(empty.map(seat))}. The seat is empty, or its new holder isn’t in our records yet.`);
    if (found.next) say.push(` New district lines take effect in January ${finder.dataset.next}, when ${found.next.length > 1 ? 'the largest part of this ZIP code' : 'this ZIP code'} will be in ${seat(found.next[0])}.`);
    note.replaceChildren(...say);
  };

  const draw = () => {
    const text = input.value.trim();
    if (zipIn(text)) { state.value = ''; drawZip(zipIn(text)); return 0; }
    turn += 1;
    maybeSplit.hidden = false;
    if (moved) serving[0].parentElement.append(...serving);
    moved = false;
    const half = /^\d{1,4}$/.test(text);
    const { found: [named], changed, words } = search([names], half ? '' : text);
    const wanted = new Set(named.map((r) => r.li));
    const left = show((li) => wanted.has(li));
    const former = left.filter((li) => gone?.contains(li)).length;
    const filtered = words.length || state.value || chamber.value;
    // Hundreds of names are a long way to scroll, so the full list opens on request.
    everyone.hidden = Boolean(filtered) || open;
    if (!everyone.hidden) for (const li of left.slice(50)) li.hidden = true;
    if (gone) gone.hidden = !former || !everyone.hidden;
    if (!state.value) lastLookupKey = '';
    note.textContent = half ? 'Type all five digits of the ZIP code.' : correction(changed) + (!filtered ? all : left.length ? `${count(left.length - former)} in office${former ? `, and ${count(former)} no longer in Congress` : ''}.` : 'Nobody matches. Try a last name alone, or another place.');
    return left.length;
  };
  const change = (event) => {
    // Choosing a state replaces the ZIP code.
    if (event.target === state && zipIn(input.value)) input.value = '';
    const leftCount = draw();
    if ((event.target === state || event.target === chamber) && state.value && !zipIn(input.value.trim())) {
      emitLookup(state.value, 'static-index', leftCount, 0, leftCount ? 'ok' : 'zero');
    }
    const now = new URLSearchParams([['q', input.value.trim()], ['state', state.value]].filter(([, v]) => v));
    history.replaceState(null, '', now.size ? `?${now}` : location.pathname);
  };
  everyone.addEventListener('click', () => { open = true; draw(); });
  finder.hidden = false;
  finder.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    const zip = zipIn(text);
    if (zip) {
      const filters = chamber.value ? `chamber=${chamber.value.toLowerCase()}` : '';
      if (lastLookupKey !== `zip-lookup\0zip:${zip.slice(0, 3)}xx\0${filters}`) draw();
      return;
    }
    if (state.value) {
      const leftCount = people.filter((li) => !li.hidden).length;
      emitLookup(state.value, 'static-index', leftCount, 0, leftCount ? 'ok' : 'zero');
    }
  });
  finder.addEventListener('input', change);
  const initialCount = draw();
  if (state.value && !zipIn(input.value.trim())) {
    emitLookup(state.value, 'static-index', initialCount, 0, initialCount ? 'ok' : 'zero');
  }
}

// A lawmaker's full voting record. The page holds one letter per vote, and the votes themselves load once asked for.
const ballots = document.querySelector('[data-ballots]');
if (ballots) {
  const cast = JSON.parse(document.getElementById('ballots').textContent);
  const [body, older, found] = ['[data-cast]', '[data-older]', '[data-found]'].map((s) => document.querySelector(s));
  const congress = ballots.querySelector('select');
  const what = ballots.querySelector('input');
  const buttons = [...ballots.querySelectorAll('[data-show]')];
  const WORD = { Y: ['sq y', 'Yes'], N: ['sq', 'No'], G: ['sq y', 'Guilty'], Q: ['sq', 'Not guilty'], P: ['sq a', 'Present'], M: ['sq a', 'Did not vote'], O: ['sq a', 'Other'] };
  const files = {};
  const votesOf = (c) => files[c] ??= Promise.all(Object.entries(cast[c]).map(async ([chamber, letters]) => {
    const response = await fetch(`${base}data/${c}/${chamber.toLowerCase()}-votes.json`);
    if (!response.ok) throw httpError(`votes: ${response.status}`, response.status);
    return (await response.json()).flatMap((vote, i) => ((letters[i] ?? ' ') === ' ' ? [] : [record(vote[1], `${vote[3]} ${vote[9] ?? ''}`, { vote, letter: letters[i], congress: String(c), number: vote[2].split('/')[2] })]));
  })).then((parts) => parts.flat().sort((a, b) => b.vote[0].localeCompare(a.vote[0]))).catch((error) => { delete files[c]; throw error; });
  const SHOW = {
    bills: ({ vote }) => vote[8] === 1, all: () => true, missed: ({ letter }) => letter === 'M',
    split: ({ letter }) => letter !== letter.toUpperCase(),
  };
  const line = ({ vote: [date, title, path, question, result, yes, no, url], letter }) => {
    const [className, word] = WORD[letter.toUpperCase()];
    return el('tr', {},
      el('td', { className: 'nw' }, day(date)),
      el('td', {}, path ? el('a', { className: 't', href: base + path }, title) : el('span', { className: 't' }, title), ...(question ? [el('span', { className: 's ask' }, question)] : [])),
      el('td', {}, el('span', { className: 'nw' }, el('i', { className }), word), ...(SHOW.split({ letter }) ? [el('span', { className: 's ask' }, 'Against most of the party')] : [])),
      el('td', {}, el('span', { className: 'nw' }, `${result}, ${count(yes)} to ${count(no)}`), ' ', ...(isWebUrl(url) ? [el('a', { className: 's', href: url }, 'Vote record')] : [])));
  };
  let [kind, rows, shown, turn] = [ballots.dataset.ballots, [], 0, 0];
  let note = '';
  const more = () => {
    body.append(...rows.slice(shown, shown + 25).map(line));
    shown = Math.min(shown + 25, rows.length);
    older.hidden = shown >= rows.length;
    found.textContent = `${note}${rows.length ? `${count(rows.length)} ${rows.length === 1 ? 'vote' : 'votes'}.${shown < rows.length ? ` ${count(shown)} shown.` : ''}`
      : what.value.trim() ? `${kind === 'all' ? `No recorded vote matches that. Many bills pass without one. Try a bill’s name or number${congress ? ', or another Congress' : ''}.` : 'Nothing under this filter matches. Try “Every vote”.'}` : 'No votes like that on record.'}`;
  };
  const draw = async () => {
    const mine = ++turn;
    const t0 = nowMs();
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.show === kind));
    found.textContent = 'Loading the votes.';
    try {
      const votes = await votesOf(congress?.value ?? Object.keys(cast)[0]);
      if (mine !== turn) return;
      const text = what.value.trim();
      const result = text ? search([votes], text) : { found: [votes], changed: [] };
      note = result.changed.map(([typed, used]) => `Showing “${used}” for “${typed}”. `).join('');
      // The newest first, like the rest of the record.
      [rows, shown] = [result.found[0].filter(SHOW[kind]).sort((a, b) => b.vote[0].localeCompare(a.vote[0])), 0];
      body.replaceChildren();
      more();
    } catch (error) {
      if (mine === turn) {
        found.textContent = 'The full record could not load. Check your connection and choose again.';
        trackError('lawmaker', 'ballots_load', 'static-index', error, t0, pageRoute.item_id);
      }
    }
  };
  const later = soon(draw);
  ballots.hidden = false;
  ballots.addEventListener('click', (event) => { const b = event.target.closest('[data-show]'); if (b) { later.cancel(); kind = b.dataset.show; draw(); } });
  congress?.addEventListener('change', () => { later.cancel(); draw(); });
  // Someone looking for a bill wants any vote on it, not only the one that passed it.
  what.addEventListener('input', () => { if (what.value.trim() && kind === 'bills') kind = 'all'; later(); });
  // The page opens on the newest few, before anything has loaded.
  older.hidden = false;
  older.addEventListener('click', () => (turn ? more() : draw()));
}
