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

const loaded = {};
function load(kind, congress) {
  const key = `${congress}/${kind}`;
  loaded[key] ??= fetch(`${base}data/${key}.json`).then((r) => {
    if (!r.ok) throw new Error(`${key} index: ${r.status}`);
    return r.json();
  }).then((rows) => rows.map((row) => ({ row, congress, title: row[1].toLowerCase(), all: `${row[1]} ${row[2]} ${row[5]}`.toLowerCase() })))
    .catch((error) => { delete loaded[key]; throw error; });
  return loaded[key];
}
const loadAll = async (kind, congresses) => (await Promise.all(congresses.map((c) => load(kind, c)))).flat();
const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** "H.R. 7866", "hr7866" and "HR 7866" all mean the same bill. */
const billNumber = (text) => /^\s*(h|s)\W*(r|j\W*res|con\W*res|res)?\W*(\d+)\s*$/i.exec(text)?.slice(1).filter(Boolean).join('').replace(/\W/g, '').toLowerCase();

function match(rows, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  const number = billNumber(text);
  if (number) {
    const exact = rows.filter((r) => r.row[5].split(' ')[0] === number);
    if (exact.length) return exact;
  }
  const found = rows.filter((r) => words.every((w) => r.all.includes(w)));
  // Titles first. The rows are already in date order within each part.
  return [...found.filter((r) => words.every((w) => r.title.includes(w))), ...found.filter((r) => !words.every((w) => r.title.includes(w)))];
}

/** The witness that made a hearing match, so the reader sees why it is listed. */
function because(row, text) {
  if (!row[0].startsWith('hearings/')) return '';
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.every((w) => `${row[1]} ${row[2]}`.toLowerCase().includes(w))) return '';
  return row[5].split(' | ').find((name) => words.some((w) => name.toLowerCase().includes(w))) ?? '';
}

for (const form of document.querySelectorAll('[data-search]')) {
  const input = form.querySelector('input');
  const hits = form.parentElement.querySelector('[data-hits]');
  const limit = form.dataset.search === 'all' ? 40 : 6;
  const scope = form.querySelector('select');
  const chosen = () => scope?.value ?? form.dataset.congress;
  const congresses = () => (chosen() === 'all' ? [...scope.options].map((o) => o.value).filter((v) => v !== 'all') : [chosen()]);
  let turn = 0;
  const run = async () => {
    const text = input.value.trim();
    const mine = ++turn;
    if (text.length < 2) { hits.replaceChildren(); return; }
    try {
      const [bills, hearings] = await Promise.all([loadAll('bills', congresses()), loadAll('hearings', congresses())]);
      if (mine !== turn) return;
      const [b, h] = [match(bills, text), match(hearings, text)];
      const half = Math.ceil(limit / 2);
      const shownB = b.slice(0, Math.max(half, limit - h.length));
      const shown = [...shownB, ...h.slice(0, limit - shownB.length)];
      const list = el('ul', { className: 'hits', ariaLabel: 'Results' }, ...shown.map(({ row }) => {
        const who = because(row, text);
        return el('li', {}, el('a', { href: base + row[0] }, row[1], el('span', {}, [day(row[3]), who || row[2]].filter(Boolean).join('. '))));
      }));
      const total = b.length + h.length;
      const note = el('p', { className: 's after' }, total ? `Found ${count(b.length)} ${b.length === 1 ? 'bill' : 'bills'} and ${count(h.length)} ${h.length === 1 ? 'hearing' : 'hearings'}.` : 'Nothing matches. Try fewer words, or a bill number such as H.R. 1.');
      const query = encodeURIComponent(text);
      if (total > shown.length) {
        const many = congresses().length > 1;
        for (const [kind, rows] of [['bills', b], ['hearings', h]]) {
          for (const c of congresses()) {
            const n = rows.filter((r) => r.congress === c).length;
            if (n) note.append(' ', el('a', { href: `${base}${kind}/${c}/?q=${query}` }, many ? `${ordinal(Number(c))} Congress, ${count(n)} ${kind}` : `All matching ${kind}`));
          }
        }
      }
      if (!scope && form.dataset.earlier !== undefined) note.append(' ', el('a', { href: `${base}search/?q=${query}&in=all` }, 'Search earlier Congresses too'));
      hits.replaceChildren(...(total ? [list, note] : [note]));
      hits.setAttribute('role', 'status');
    } catch {
      if (mine === turn) hits.replaceChildren(el('p', { className: 's after' }, 'Search could not load. Check your connection and try again.'));
    }
  };
  input.addEventListener('focus', () => { for (const kind of ['bills', 'hearings']) loadAll(kind, congresses()).catch(() => {}); }, { once: true });
  input.addEventListener('input', run);
  if (form.dataset.search === 'all') {
    const params = new URLSearchParams(location.search);
    input.value = params.get('q') ?? '';
    if (scope && [...scope.options].some((o) => o.value === params.get('in'))) scope.value = params.get('in');
    const keep = () => {
      history.replaceState(null, '', `?${new URLSearchParams({ q: input.value.trim(), ...(scope ? { in: scope.value } : {}) })}`);
      run();
    };
    form.addEventListener('submit', (event) => { event.preventDefault(); keep(); });
    scope?.addEventListener('change', keep);
    run();
  }
}

for (const form of document.querySelectorAll('[data-list]')) {
  const [input, select] = [form.querySelector('input'), form.querySelector('select')];
  const [note, list, next] = ['[data-count]', '[data-rows]', '[data-next]'].map((s) => document.querySelector(s));
  const params = new URLSearchParams(location.search);
  input.value = params.get('q') ?? '';
  if ([...select.options].some((o) => o.value === params.get('group'))) select.value = params.get('group');
  let [found, shown] = [[], 0];
  const more = () => {
    list.append(...found.slice(shown, shown + 50).map(({ row }) => el('li', {}, el('span', { className: 's' }, day(row[3])), el('a', { href: base + row[0] }, row[1]), el('span', { className: 's' }, because(row, input.value) || row[2]))));
    shown = Math.min(shown + 50, found.length);
    next.hidden = shown >= found.length;
    note.textContent = found.length ? `${count(found.length)} found. ${count(shown)} shown.` : 'Nothing matches. Try fewer words or another choice.';
  };
  let turn = 0;
  const run = async () => {
    const mine = ++turn;
    try {
      const rows = await load(form.dataset.list, form.dataset.congress);
      if (mine !== turn) return;
      found = match(select.value ? rows.filter((r) => r.row[4] === select.value) : rows, input.value.trim());
      shown = 0;
      list.replaceChildren();
      more();
      const now = new URLSearchParams([['q', input.value.trim()], ['group', select.value]].filter(([, v]) => v));
      history.replaceState(null, '', now.size ? `?${now}` : location.pathname);
    } catch {
      if (mine === turn) note.textContent = 'The full list could not load. The newest records are shown.';
    }
  };
  form.addEventListener('submit', (event) => event.preventDefault());
  input.addEventListener('input', run);
  select.addEventListener('change', run);
  next.addEventListener('click', more);
  run();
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
  const size = Number(table.dataset.page ?? 8);
  const matching = (kind) => rows.filter((r) => kind === 'All' || r.dataset.kind.split(' ').includes(kind));
  let [kind, limit] = ['All', size];
  const draw = () => {
    const found = matching(kind);
    const visible = new Set(found.slice(0, limit));
    for (const row of rows) row.hidden = !visible.has(row);
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.show === kind));
    more.hidden = found.length <= limit;
    if (!table.dataset.page) more.textContent = `Show all ${count(found.length)} votes`;
  };
  for (const b of buttons) b.append(` ${count(matching(b.dataset.show).length)}`);
  group.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) { kind = button.dataset.show; limit = size; draw(); }
  });
  more.addEventListener('click', () => { limit = table.dataset.page ? limit + size : Infinity; draw(); });
  draw();
}

const select = document.querySelector('[data-state]');
if (select) {
  const { votes, states } = JSON.parse(document.getElementById('senators').textContent);
  const box = document.querySelector('[data-senators]');
  const mark = { Yea: ['sq y', 'Yes'], Nay: ['sq', 'No'] };
  const draw = () => {
    const pair = states[select.value] ?? [];
    if (!pair.length) { box.replaceChildren(el('p', { className: 's' }, 'No votes are on record for this state’s senators.')); return; }
    box.replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}, 'Vote'), ...pair.map((p) => el('th', {}, p.id ? el('a', { href: `${base}lawmakers/${p.id}/` }, p.name) : p.name)))),
      el('tbody', {}, ...votes.map((v, i) => el('tr', {}, el('td', {}, v.url ? el('a', { className: 't', href: v.url }, v.title) : v.title), ...pair.map((p) => {
        const [className, text] = mark[p.votes[i]] ?? ['sq a', p.votes[i] ? 'Did not vote' : 'Not in office'];
        return el('td', {}, el('span', { className: 'nw' }, el('i', { className }), text));
      }))))));
  };
  select.addEventListener('change', draw);
  draw();
}

// Finds a lawmaker by name, place or chamber. A link from the home page can choose the place.
const finder = document.querySelector('[data-lawmakers]');
if (finder) {
  const [input, state, chamber] = ['find', 'state', 'chamber'].map((id) => document.getElementById(id));
  const note = document.querySelector('[data-count]');
  const people = [...document.querySelectorAll('[data-people] li')];
  const gone = document.querySelector('.gone');
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const names = people.map((li) => plain(`${li.querySelector('a').textContent} ${li.dataset.also ?? ''}`));
  const all = note.textContent;
  const everyone = document.querySelector('[data-everyone]');
  let open = false;
  const params = new URLSearchParams(location.search);
  if ([...state.options].some((o) => o.value === params.get('state'))) state.value = params.get('state');
  input.value = params.get('q') ?? '';
  const draw = () => {
    const words = plain(input.value).split(/\s+/).filter(Boolean);
    people.forEach((li, i) => { li.hidden = !((!state.value || li.dataset.place === state.value) && (!chamber.value || li.dataset.chamber === chamber.value) && words.every((w) => names[i].includes(w))); });
    const left = people.filter((li) => !li.hidden);
    const former = left.filter((li) => gone?.contains(li)).length;
    const filtered = words.length || state.value || chamber.value;
    // Hundreds of names are a long way to scroll, so the full list opens on request.
    everyone.hidden = Boolean(filtered) || open;
    if (!everyone.hidden) for (const li of left.slice(50)) li.hidden = true;
    if (gone) gone.hidden = !former || !everyone.hidden;
    note.textContent = !filtered ? all : left.length ? `${count(left.length - former)} in office${former ? `, and ${count(former)} no longer in Congress` : ''}.` : 'Nobody matches. Try a last name alone, or another place.';
  };
  const change = () => {
    const now = new URLSearchParams([['q', input.value.trim()], ['state', state.value]].filter(([, v]) => v));
    history.replaceState(null, '', now.size ? `?${now}` : location.pathname);
    draw();
  };
  everyone.addEventListener('click', () => { open = true; draw(); });
  finder.hidden = false;
  finder.addEventListener('submit', (event) => event.preventDefault());
  finder.addEventListener('input', change);
  draw();
}

// A lawmaker's full voting record. The page holds one letter per vote, and the votes themselves load once asked for.
const record = document.querySelector('[data-ballots]');
if (record) {
  const cast = JSON.parse(document.getElementById('ballots').textContent);
  const [body, older, found] = ['[data-cast]', '[data-older]', '[data-found]'].map((s) => document.querySelector(s));
  const congress = record.querySelector('select');
  const buttons = [...record.querySelectorAll('[data-show]')];
  const WORD = { Y: ['sq y', 'Yes'], N: ['sq', 'No'], G: ['sq y', 'Guilty'], Q: ['sq', 'Not guilty'], P: ['sq a', 'Present'], M: ['sq a', 'Did not vote'], O: ['sq a', 'Other'] };
  const files = {};
  const votesOf = (c) => files[c] ??= Promise.all(Object.entries(cast[c]).map(async ([chamber, letters]) => {
    const response = await fetch(`${base}data/${c}/${chamber.toLowerCase()}-votes.json`);
    if (!response.ok) throw new Error(`votes: ${response.status}`);
    return (await response.json()).flatMap((vote, i) => ((letters[i] ?? ' ') === ' ' ? [] : [{ vote, letter: letters[i] }]));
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
      el('td', {}, el('span', { className: 'nw' }, `${result}, ${count(yes)} to ${count(no)}`), ' ', ...(/^https?:/.test(url) ? [el('a', { className: 's', href: url }, 'Vote record')] : [])));
  };
  let [kind, rows, shown, turn] = [record.dataset.ballots, [], 0, 0];
  const more = () => {
    body.append(...rows.slice(shown, shown + 25).map(line));
    shown = Math.min(shown + 25, rows.length);
    older.hidden = shown >= rows.length;
    found.textContent = rows.length ? `${count(rows.length)} ${rows.length === 1 ? 'vote' : 'votes'}. ${count(shown)} shown.` : 'No votes like that on record.';
  };
  const draw = async () => {
    const mine = ++turn;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.show === kind));
    found.textContent = 'Loading the votes.';
    try {
      const votes = await votesOf(congress?.value ?? Object.keys(cast)[0]);
      if (mine !== turn) return;
      [rows, shown] = [votes.filter(SHOW[kind]), 0];
      body.replaceChildren();
      more();
    } catch {
      if (mine === turn) found.textContent = 'The full record could not load. Check your connection and choose again.';
    }
  };
  record.hidden = false;
  record.addEventListener('click', (event) => { const b = event.target.closest('[data-show]'); if (b) { kind = b.dataset.show; draw(); } });
  congress?.addEventListener('change', draw);
  // The page opens on the newest few, before anything has loaded.
  older.hidden = false;
  older.addEventListener('click', () => (turn ? more() : draw()));
}
