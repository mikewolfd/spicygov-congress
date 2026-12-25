// Matching for the site's search boxes. It is put in front of client.js, and has no page or network code, so tests can run it.

/** What people type, and the words the records use. A space at the end means the whole word only. */
const NICKNAMES = {
  aoc: ['ocasio cortez'], mtg: ['marjorie taylor greene'], rfk: ['robert f kennedy'],
  obamacare: ['affordable care'], aca: ['affordable care'], ndaa: ['national defense authorization'], obbba: ['one big beautiful bill'],
  'infrastructure bill': ['infrastructure investment and jobs'], tiktok: ['foreign adversary controlled applications'],
  'food stamps': ['supplemental nutrition', 'snap '], snap: ['supplemental nutrition'], ira: ['inflation reduction'], vawa: ['violence against women'],
  nih: ['national institutes of health'], epa: ['environmental protection agency'], faa: ['federal aviation'], fema: ['federal emergency management'],
  irs: ['internal revenue'], va: ['veterans affairs'], dhs: ['homeland security'], doj: ['department of justice'], fda: ['food and drug administration'],
  ai: ['artificial intelligence'], crypto: ['digital asset', 'stablecoin'], daca: ['dream act'], fisa: ['foreign intelligence surveillance'], cr: ['continuing appropriations'],
};
const SAME_NAME = [['bernie', 'bernard'], ['chuck', 'charles'], ['mike', 'michael'], ['jim', 'james'], ['bob', 'robert'], ['tom', 'thomas'], ['joe', 'joseph'], ['dan', 'daniel'], ['liz', 'elizabeth'], ['chris', 'christopher'], ['ed', 'edward'], ['dick', 'richard'], ['ben', 'benjamin'], ['nick', 'nicholas'], ['steve', 'steven', 'stephen']];
/** Words that say what kind of record is wanted, or nothing at all. */
const FILLER = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'to', 'in', 'on', 'by', 'about', 'bill', 'bills', 'law', 'hearing', 'hearings', 'vote', 'votes']);
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'to', 'in', 'on', 'by', 'with']);

/** Lower case, no accents or marks. "H.R. 7866" and "HR 7866" come out the same. */
export const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(?:[a-z]\.){2,}/g, (letters) => letters.replaceAll('.', '')).replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** One record as the search sees it. `extra` holds whatever the caller wants back. */
export function record(title, rest, extra = {}) {
  const clean = normalize(title);
  return { ...extra, title: ` ${clean} `, all: ` ${clean} ${normalize(rest)} `, initials: clean.split(' ').filter((w) => !SMALL.has(w)).map((w) => w[0]).join('') };
}

const TYPES = { hr: 'hr', h: 'hr', s: 's', hjres: 'hjres', sjres: 'sjres', hconres: 'h con res', sconres: 's con res', hres: 'h res', sres: 's res' };
/** "H.R. 7866", "hr7866" and "HR 7866" all mean the same bill. */
export function billNumber(text) {
  const m = /^((?:h|s)(?: ?r| ?j ?res| ?con ?res| ?res)?) ?(\d{1,5})$/.exec(normalize(text));
  const type = m?.[1].replaceAll(' ', '');
  return type && TYPES[type] ? { id: `${type === 'h' ? 'hr' : type}${Number(m[2])}`, words: ` ${TYPES[type]} ${Number(m[2])} ` } : undefined;
}

/** Each word of a search, with the other words that mean the same. */
function wordsOf(text) {
  let rest = ` ${normalize(text)} `;
  const words = [];
  for (const name of Object.keys(NICKNAMES).sort((a, b) => b.length - a.length)) {
    if (!rest.includes(` ${name} `)) continue;
    // A short nickname such as "va" is also how longer words start.
    words.push({ typed: name, any: [`${name} `, ...NICKNAMES[name]] });
    rest = rest.replace(` ${name} `, ' ');
  }
  const plain = rest.trim().split(' ').filter(Boolean);
  const telling = plain.filter((w) => !FILLER.has(w));
  for (const w of telling.length || words.length ? telling : plain) {
    const names = SAME_NAME.find((group) => group.includes(w))?.filter((n) => n !== w).map((n) => `${n} `) ?? [];
    words.push({ typed: w, any: [/^\d+$/.test(w) ? `${w} ` : w, ...names] });
  }
  return words;
}

const inText = (text, word) => word.any.some((w) => text.includes(` ${w}`));
const has = (r, word) => inText(r.all, word) || (word.typed.length > 3 && r.initials.startsWith(word.typed));

/** Changes needed to turn one word into the other, where swapping two letters is one change. Stops counting past `most`. */
export function distance(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let [older, last] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    if (Math.min(...row) > most) return most + 1;
    [older, last] = [last, row];
  }
  return last[b.length];
}

const vocabularies = new WeakMap();
function vocabulary(records) {
  let words = vocabularies.get(records);
  if (!words) {
    vocabularies.set(records, words = new Map());
    for (const r of records) for (const w of r.all.split(' ')) if (w.length > 3 && !/\d/.test(w)) words.set(w, (words.get(w) ?? 0) + 1);
  }
  return words;
}
/** The closest word in the records to one that none of them has. */
function closest(typed, groups) {
  if (typed.length < 4 || /\d/.test(typed)) return undefined;
  let best;
  for (const words of groups.map(vocabulary)) {
    for (const [word, count] of words) {
      const most = best?.far ?? (typed.length > 7 ? 2 : 1);
      const far = distance(typed, word, most);
      if (far > most) continue;
      const score = count * (word[0] === typed[0] ? 1000 : 1);
      if (!best || far < best.far || score > best.score) best = { word, far, score };
    }
  }
  return best?.word;
}

/** Takes one record from each Congress in turn, so the newest doesn't fill the page. */
function mixed(records) {
  const byCongress = new Map();
  for (const r of records) {
    const known = byCongress.get(r.congress);
    if (known) known.push(r); else byCongress.set(r.congress, [r]);
  }
  if (byCongress.size < 2) return records;
  const lists = [...byCongress.values()];
  return Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
}

/** Searches each group of records. `changed` lists the words that were read as another, as [typed, used]. */
export function search(groups, text) {
  const number = billNumber(text);
  if (number) {
    const found = groups.map((group) => mixed(group.filter((r) => (r.number ? r.number === number.id : r.all.includes(number.words)))));
    if (found.some((f) => f.length)) return { found, changed: [], words: [{ typed: text, any: [number.words.trim()] }] };
  }
  const changed = [];
  const words = wordsOf(text).map((word) => {
    if (groups.some((group) => group.some((r) => has(r, word)))) return word;
    const other = closest(word.typed, groups);
    if (!other) return word;
    changed.push([word.typed, other]);
    return { typed: other, any: [other] };
  });
  if (!words.length) return { found: groups, changed, words };
  const phrase = ` ${normalize(text)}`;
  const found = groups.map((group) => {
    // The words side by side in a title, then anywhere in a title, then anywhere in the record.
    const parts = [[], [], []];
    for (const r of group) if (words.every((w) => has(r, w))) parts[r.title.includes(phrase) ? 0 : words.every((w) => inText(r.title, w) || r.initials.startsWith(w.typed)) ? 1 : 2].push(r);
    return parts.flatMap(mixed);
  });
  return { found, changed, words };
}

/** True when a piece of text holds any of the searched words. */
export const mentions = (text, words, every = false) => {
  const clean = ` ${normalize(text)} `;
  return every ? words.every((w) => inText(clean, w)) : words.some((w) => inText(clean, w));
};
