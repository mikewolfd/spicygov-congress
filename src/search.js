// Matching for the site's search boxes. It is put in front of client.js, and has no page or network code, so tests can run it.

/** What people type, and the words the records use. A space at the end means the whole word only. */
const NICKNAMES = {
  aoc: ['ocasio cortez', 'alexandria ocasio cortez'], schumer: ['chuck schumer'], pelosi: ['nancy pelosi'], mcconnell: ['mitch mcconnell'], thune: ['john thune'], mtg: ['marjorie taylor greene'], rfk: ['robert f kennedy'],
  obamacare: ['affordable care'], aca: ['affordable care'], ndaa: ['national defense authorization'], obbba: ['one big beautiful bill'],
  'infrastructure bill': ['infrastructure investment and jobs'], tiktok: ['foreign adversary controlled applications'],
  'food stamps': ['supplemental nutrition', 'snap '], snap: ['supplemental nutrition'], ira: ['inflation reduction'], vawa: ['violence against women'],
  nih: ['national institutes of health'], epa: ['environmental protection agency'], faa: ['federal aviation'], fema: ['federal emergency management'],
  irs: ['internal revenue'], va: ['veterans affairs'], dhs: ['homeland security'], doj: ['department of justice'], fda: ['food and drug administration'],
  ai: ['artificial intelligence'], crypto: ['digital asset', 'stablecoin'], fisa: ['foreign intelligence surveillance'], cr: ['continuing appropriations'],
  daca: ['deferred action for childhood arrivals', 'dreamers', 'dream and promise'], dreamers: ['deferred action for childhood arrivals', 'dream and promise'],
  ice: ['immigration and customs enforcement'], cbp: ['customs and border protection'], tsa: ['transportation security administration'], cfpb: ['consumer financial protection'],
  nasa: ['national aeronautics and space'], hud: ['housing and urban development'], hhs: ['health and human services'], usda: ['department of agriculture'], dod: ['department of defense'],
  cdc: ['centers for disease control'], fbi: ['federal bureau of investigation'], fcc: ['federal communications commission'], ftc: ['federal trade commission'], scotus: ['supreme court'],
  aumf: ['use of military force'], wrda: ['water resources development act'], era: ['equal rights amendment'], arpa: ['american rescue plan'], 'jan 6': ['january 6'], covid: ['coronavirus'],
  'farm bill': ['farm food and national security', 'agriculture improvement act'], 'tiktok ban': ['tiktok', 'foreign adversary controlled applications'],
  'gun control': ['gun violence', 'gun safety', 'firearm', 'assault weapon', 'background check'], 'minimum wage': ['raise the wage', 'fair labor standards'],
  'debt ceiling': ['debt limit'], 'debt limit': ['debt ceiling'], 'student debt': ['student loan'], 'trans athletes': ['women and girls in sports', 'girls sports', 'womens sports'],
  weed: ['marijuana', 'cannabis'], marijuana: ['cannabis'], cannabis: ['marijuana'], ufo: ['unidentified anomalous phenomena', 'uap '], uap: ['unidentified anomalous phenomena'],
  pbm: ['pharmacy benefit manager'], ivf: ['in vitro fertilization', 'fertility'], ev: ['electric vehicle'], evs: ['electric vehicle'], dei: ['diversity equity and inclusion'],
  // Medicare is one letter closer to these than Medicaid is.
  medicade: ['medicaid'], medicaide: ['medicaid'],
};
const SAME_NAME = [['bernie', 'bernard'], ['chuck', 'charles'], ['mike', 'michael'], ['jim', 'james'], ['bob', 'robert'], ['tom', 'thomas'], ['joe', 'joseph'], ['dan', 'daniel'], ['liz', 'elizabeth'], ['chris', 'christopher'], ['ed', 'edward'], ['dick', 'rick', 'richard'], ['ben', 'benjamin'], ['nick', 'nicholas'], ['steve', 'steven', 'stephen'], ['pete', 'peter'], ['tim', 'timothy'], ['matt', 'matthew'], ['andy', 'andrew'], ['greg', 'gregory'], ['don', 'donald'], ['ron', 'ronald'], ['dave', 'david'], ['pam', 'pamela'], ['tony', 'anthony'], ['josh', 'joshua'], ['jeff', 'jeffrey'], ['sam', 'samuel'], ['ken', 'kenneth'], ['kash', 'kashyap']];
/** Words that say what kind of record is wanted, or nothing at all. */
const FILLER = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'to', 'in', 'on', 'by', 'about', 'bill', 'bills', 'law', 'hearing', 'hearings', 'vote', 'votes', 'senator', 'sen', 'representative', 'rep', 'congressman', 'congresswoman']);
/** Names that only look like the plural of another word. */
const NOT_PLURAL = new Set(['cares', 'chips']);
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'to', 'in', 'on', 'by', 'with']);

/** Lower case, no accents or marks. "H.R. 7866" and "HR 7866" come out the same. */
export const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(?:[a-z]\.){2,}/g, (letters) => letters.replaceAll('.', '')).replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const YEAR = /(?: of| for fiscal year)? \d{4}$/;
/** "SAVE Act", "SAVE Act of 2026" and "save" are the same name. */
const shortName = (clean) => clean.replace(YEAR, '').replace(/ act$/, '');

/** One record as the search sees it. `extra` holds whatever the caller wants back. */
export function record(title, rest, extra = {}) {
  const clean = normalize(title);
  return {
    ...extra, title: ` ${clean} `, name: shortName(clean), all: ` ${clean} ${normalize(rest)} `,
    initials: clean.replace(YEAR, '').split(' ').filter((w) => !SMALL.has(w)).map((w) => w[0]).join(''),
  };
}

const TYPES = { hr: 'hr', h: 'hr', s: 's', hjres: 'hjres', sjres: 'sjres', hconres: 'h con res', sconres: 's con res', hres: 'h res', sres: 's res' };
/** "H.R. 7866", "hr7866" and "HR 7866" all mean the same bill. */
export function billNumber(text) {
  const plain = normalize(text).replace(/^house bill\b/, 'hr').replace(/^senate bill\b/, 's').replace(/^house resolution\b/, 'hres').replace(/^senate resolution\b/, 'sres');
  // "HR 82 118th" names the Congress too.
  const m = /^((?:h|s)(?: ?r| ?j ?res| ?con ?res| ?res)?) ?(\d{1,5})(?: (1[12]\d)(?:th|st|nd|rd)?(?: congress)?)?$/.exec(plain);
  const type = m?.[1].replaceAll(' ', '');
  return type && TYPES[type] ? { id: `${type === 'h' ? 'hr' : type}${Number(m[2])}`, words: ` ${TYPES[type]} ${Number(m[2])} `, congress: m[3] } : undefined;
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
    const one = w.length > 4 && /[^sui]s$/.test(w) && !NOT_PLURAL.has(w) ? [`${w.slice(0, -1)} `] : [];
    words.push({ typed: w, any: [/^\d+$/.test(w) ? `${w} ` : w, ...one, ...names] });
  }
  return words;
}

const inText = (text, word) => word.any.some((w) => text.includes(` ${w}`));
const has = (r, word) => inText(r.all, word) || (word.typed.length > 3 && !NICKNAMES[word.typed] && r.initials.startsWith(word.typed));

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
/** The words in the records that start with one letter. Reading them all at once freezes a phone. */
function vocabulary(records, letter) {
  if (!vocabularies.has(records)) vocabularies.set(records, {});
  const letters = vocabularies.get(records);
  if (!letters[letter]) {
    const words = letters[letter] = new Map();
    const starting = new RegExp(` ${letter}[a-z]{3,}(?= )`, 'g');
    for (const r of records) for (const w of r.all.match(starting) ?? []) words.set(w, (words.get(w) ?? 0) + 1);
  }
  return letters[letter];
}
/** The closest common word in the records with the same first letter: people get that right, and names that differ there are different people. */
function closest(typed, groups, least = 1, changes = typed.length > 6 ? 2 : 1) {
  if (typed.length < 5 || !/^[a-z]+$/.test(typed)) return undefined;
  let best;
  for (const words of groups.map((records) => vocabulary(records, typed[0]))) {
    for (const [spaced, count] of words) {
      const word = spaced.slice(1);
      if (word === typed || count < least) continue;
      const most = best?.far ?? changes;
      const far = distance(typed, word, most);
      if (far > most) continue;
      if (!best || far < best.far || count > best.count) best = { word, far, count };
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

/**
 * Searches each group of records. A word found in no record is read as the closest one: `changed` lists those, as [typed, used].
 * A word found in even one record stays, because a rare name looks just like a misspelling. `maybe` is the search the reader may have meant instead.
 */
export function search(groups, text) {
  const number = billNumber(text);
  if (number) {
    const found = groups.map((group) => mixed(group.filter((r) => (!number.congress || !r.congress || r.congress === number.congress) && (r.number ? r.number === number.id : r.all.includes(number.words)))));
    if (found.some((f) => f.length)) return { found, changed: [], maybe: '', words: [{ typed: text, any: [number.words.trim()] }] };
  }
  const [changed, near] = [[], []];
  let words = wordsOf(text).map((word) => {
    let [matches, person] = [0, false];
    for (const group of groups) for (const r of group) {
      if (matches > 3) return word;
      if (!has(r, word)) continue;
      matches += 1;
      person ||= r.kind === 'lawmakers' && r.all.includes(` ${word.typed} `);
    }
    // The official record has misspellings too, so a word in only a few records may still be one letter off a very common word.
    const other = person ? undefined : matches ? closest(word.typed, groups, 100, 1) : closest(word.typed, groups);
    if (!other) return word;
    (matches ? near : changed).push([word.typed, other]);
    return matches ? word : { typed: other, any: [other] };
  });
  if (!words.length) return { found: groups, changed, maybe: '', words };
  const anyHas = (all) => groups.some((group) => group.some((r) => all.every((w) => has(r, w))));
  // Each word is in some record but no record has them all: one may be the misspelling of another.
  if (words.length > 1 && !changed.length && !anyHas(words)) {
    near.length = 0;
    for (const [i, word] of words.entries()) {
      const other = closest(word.typed, groups);
      if (!other || !anyHas(words.with(i, { typed: other, any: [other] }))) continue;
      near.push([word.typed, other]);
      break;
    }
  }
  const swap = (pairs) => pairs.reduce((t, [from, to]) => t.replace(from, to), normalize(text));
  const maybe = near.length ? swap([...changed, ...near]) : '';
  const typed = swap(changed);
  // The corrected words may be a nickname.
  if (changed.length) words = wordsOf(typed);
  const phrases = [typed, ...(NICKNAMES[typed] ?? [])].map((p) => p.trim());
  const names = phrases.map(shortName);
  // A full name is most often a search for what that person sponsored, not for resolutions about them.
  const people = phrases.filter((p) => p.includes(' ')).map((p) => p.split(' ').map((w) => SAME_NAME.find((same) => same.includes(w)) ?? [w]));
  const by = (r) => {
    if (!r.number || !people.length) return false;
    // A bill's sponsor comes right after its number.
    const [first, ...rest] = r.all.slice(r.all.lastIndexOf(` ${r.number} `) + r.number.length + 2).split(' ', 4);
    return people.some((name) => name[0].includes(first) && name.slice(1).every((same) => same.some((n) => rest.includes(n))));
  };
  const place = (r) => {
    if (names.includes(r.name) || (r.initials === typed && !NICKNAMES[typed]) || by(r)) return 0;
    if (phrases.some((p) => r.title.includes(` ${p} `))) return 1;
    if (words.every((w) => inText(r.title, w))) return 2;
    return r.all.includes(` ${typed} `) ? 3 : 4;
  };
  // "Water" is not a search for Maxine Waters, nor "VA" for everyone from Virginia.
  const common = new Map();
  const isCommon = (w) => {
    if (!common.has(w)) {
      let n = 0;
      common.set(w, groups.some((group) => group.some((r) => r.kind !== 'lawmakers' && r.title.includes(` ${w.typed} `) && (n += 1) > 3)));
    }
    return common.get(w);
  };
  const fits = (r) => {
    if (r.kind !== 'lawmakers') return true;
    if (NICKNAMES[typed]) return words.every((w) => inText(r.title, w));
    // The start of a name counts only when the word isn't one that titles use by itself.
    return words.every((w) => !inText(r.title, w) || [`${w.typed} `, ...w.any.slice(1)].some((n) => r.all.includes(` ${n}`)) || !isCommon(w));
  };
  const found = groups.map((group) => {
    // The whole title, the words side by side in a title, anywhere in a title, side by side in the record, then anywhere.
    const parts = [[], [], [], [], []];
    for (const r of group) if (words.every((w) => has(r, w)) && fits(r)) parts[place(r)].push(r);
    // Then the bills that got furthest.
    return parts.flatMap((part) => mixed(part.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))));
  });
  return { found, changed, maybe, words };
}

/** True when a piece of text holds any of the searched words. */
export const mentions = (text, words, every = false) => {
  const clean = ` ${normalize(text)} `;
  return every ? words.every((w) => inText(clean, w)) : words.some((w) => inText(clean, w));
};
