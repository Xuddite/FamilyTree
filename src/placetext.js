/* placetext.js — places as they are written in a tree: suggestions while typing one, and the county check. For placeworker.js.
 * What it writes is always something `find` in places.js finds again. British places get the county they were in before 1974,
 * as records do, and the rest get what the place list has. */
'use strict';
const { fold, bare, km, KIND } = require('./places.js');
const Old = require('./oldplaces.js');
const { distance } = require('./js/match.js');

const TOWN = 'sxh';
const title = (s) => s.replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(And|Of|The|On|Upon)\b/g, w => w.toLowerCase()).replace(/ Shire$/, '-shire');
const split = (text) => String(text || '').split(',').map(s => s.trim()).filter(s => fold(s));

// ---------- how this tree writes places ----------
/** places: [[place, how often it is used]]. Returns { ends: { CA: 'Canada', GB: '' }, order: ['CA', 'GB'], parts: ['ontario', …], county }:
 * ends: how each country is written, '' if it is left out ("Ripon, Yorkshire, England"); order: the countries, the most used first;
 * parts: the counties and provinces used; county: is the word County written after them? */
function style(P, places) {
  const ends = {}, uses = {}, parts = new Map();
  let withWord = 0, without = 0;
  for (const [place, n] of places) {
    const all = split(place), last = all[all.length - 1], codes = last && P.wide.get(fold(last));
    if (!codes) continue;
    const cc = codes[0].slice(0, 2);
    if (codes.some(c => c.slice(0, 2) !== cc)) continue;
    uses[cc] = (uses[cc] || 0) + n;
    const end = codes[0].length > 2 ? '' : last;
    (ends[cc] = ends[cc] || {})[end] = (ends[cc][end] || 0) + n;
    for (const p of all.slice(1)) parts.set(fold(p), (parts.get(fold(p)) || 0) + n);
    if (['US', 'CA'].includes(cc) && all.length > 3) { if (all.some(p => / county$/i.test(p))) withWord += n; else without += n; }
  }
  return { ends: Object.fromEntries(Object.entries(ends).map(([cc, o]) => [cc, Object.entries(o).sort((a, b) => b[1] - a[1])[0][0]])),
    order: Object.keys(uses).sort((a, b) => uses[b] - uses[a]), parts: [...parts].sort((a, b) => b[1] - a[1]).slice(0, 300).map(x => x[0]), county: withWord >= without };
}

// ---------- writing a place ----------
const NOT_USUAL = new Set([...Object.keys(Old.CREATED), ...Object.keys(Old.SHORT), 'west riding of yorkshire', 'east riding of yorkshire', 'north riding of yorkshire', 'devonshire', 'salop', 'forfarshire', 'argyllshire', 'buteshire', 'edinburghshire', 'haddingtonshire', 'linlithgowshire', 'invernessshire',
  'elginshire', 'morayshire', 'zetland', 'ross shire', 'cromarty', 'breconshire', 'caernarvonshire', 'carnarvonshire', 'glamorganshire', 'derry', 'east sussex', 'kinrossshire', 'leix', 'london', 'kings', 'queens']);
// Districts of today with land from a county that isn't in the list there: Oxfordshire has some of Berkshire, but is mostly itself
const MIXED = ['oxfordshire', 'stockport', 'moray', 'clackmannanshire', 'perth and kinross', 'isle of wight', 'sandwell', 'sheffield'];
// Districts of today that are old counties too, or near enough to be written as one, and large cities, for their suburbs. The rest were made in 1965 or later.
const REAL = new Set([...Object.keys(Old.COUNTIES.GB).filter(c => !Old.CREATED[c]), 'cornwall', 'oxfordshire', 'norfolk', 'suffolk', 'isle of wight', 'isles of scilly', 'anglesey', 'carmarthenshire', 'pembrokeshire', 'fife', 'moray', 'clackmannanshire',
  'birmingham', 'manchester', 'bristol', 'sheffield', 'cardiff', 'glasgow', 'edinburgh', 'aberdeen', 'belfast']);
/** The one old county a place in Britain or Ireland was in, or '' if that isn't certain. rest: what was typed after its name, which may say which. */
function oldCounty(p, rest = []) {
  const all = Old.COUNTIES[p.country];
  if (!all) return '';
  const main = (Old.MAIN[fold(p.name)] || []).find(c => all[c] && all[c].some(n => p.known.has(n)));
  if (main) return title(main); // Wigan itself, but not everywhere in its borough
  const could = Object.keys(all).filter(c => !NOT_USUAL.has(c) && all[c].some(n => p.known.has(n)));
  const said = could.filter(c => rest.some(w => w.length > 2 && c.startsWith(w)));
  if (said.length === 1) return title(said[0]);
  return could.length === 1 && !MIXED.some(n => p.known.has(n)) ? title(could[0]) : '';
}
const plainRegion = (s) => s.replace(/^(?:(?:Royal|Metropolitan|City|London|County|and) )*(?:Borough|City|County) of (?=\p{Lu})/u, '');
const MODERN = /\b(?:Regional|Municipal|Planning|Division|Census|No\.)/; // districts that people don't write
/** A British district made in 1965 or later, to write as a county: only if the tree or what is typed has it. Otherwise ''. */
const newer = (district, st, rest) => { const d = bare(fold(district)); return REAL.has(d) || REAL.has(fold(district)) || [d, fold(district)].some(x => st.parts.includes(x) || rest.some(w => w && x.startsWith(w))) ? district : ''; };
/** What comes after the name: ["Yorkshire", "England"]. name: as it is written; rest: what was typed after it */
function after(P, p, st, name, rest = []) {
  const [cc, a1, a2] = p.region.split('.'), state = P.states.get(cc + '.' + a1), far = state ? state.name : p.areas[p.areas.length - 1], near = a2 && fold(p.areas[0] || '') !== fold(far || '') ? p.areas[0] : '', country = (P.countries.get(p.country) || {}).name;
  let areas;
  if (p.country === 'GB') {
    const london = p.known.has('greater london'), county = p.name === 'London' ? '' : london ? 'London' : oldCounty(p, rest) || (near && !near.includes(',') ? newer(plainRegion(near), st, rest) : '');
    areas = [county, far];
  } else if (p.country === 'IE') areas = [near || far];
  else if (p.country === 'US' || p.country === 'CA') areas = [!near || MODERN.test(near) ? '' : st.county ? near : near.replace(/ County$/, ''), far];
  else areas = [far];
  const end = Object.hasOwn(st.ends, p.country) ? st.ends[p.country] : p.country === 'GB' ? '' : country;
  return [...areas, end].filter((x, i, a) => x && fold(x) !== fold(name || p.name) && fold(x) !== fold(a[i - 1] || ''));
}
const EMPTY = { ends: {}, order: [], parts: [], county: true };
const write = (P, p, st, name, rest) => [name || p.name, ...after(P, p, st || EMPTY, name, rest)].join(', ');

// ---------- suggestions ----------
/** Up to `most` places for what is typed so far: [{ text, note }]. st: from style. note: what the place is called today, or what it is, if that helps. */
function suggest(P, typed, st, most) {
  st = st || EMPTY;
  const raw = String(typed || '').split(','), words = raw.map(fold);
  for (let from = 0; from < raw.length && from < 3; from++) { // "St Mary's, Ripo": a church the list doesn't have, in a town it does
    if (raw.slice(0, from).some(s => !s.trim())) return [];
    const open = from === raw.length - 1, first = words[from], rest = words.slice(from + 1).filter(Boolean);
    if (from && (P.wide.has(first) || Object.values(Old.COUNTIES).some(o => o[first]))) return []; // a county, not a town
    if (first.length < (open ? 3 : 2)) return [];
    const got = matches(P, raw[from].trim(), first, open, rest, st).slice(0, most);
    if (got.length || open) return got.map(x => ({ text: [...raw.slice(0, from).map(s => s.trim()), x.text].join(', '), note: x.note }));
  }
  return [];
}
/** Another name of a place, spelt as it was typed: the list has "Munchen" and "G'oteborg", so accents are right as typed. Capitals are as in the list. */
function asTyped(typed, listed) {
  typed = typed.replace(/\s+/g, ' ');
  if (!typed.includes("'")) listed = listed.replace(/(?<=\p{L})'(?=\p{Ll})/gu, ''); // it stands for an accent
  const plain = typed.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!/\p{Lu}/u.test(listed)) return typed.replace(/^\p{Ll}/u, c => c.toUpperCase()); // "nyc"
  if (plain.length === typed.length && plain.toLowerCase() === listed.toLowerCase()) typed = [...typed].map((c, i) => (listed[i] === listed[i].toUpperCase() ? c.toUpperCase() : c.toLowerCase())).join('');
  else if (!/[^\x00-\x7f]/.test(typed)) typed = listed; // no accents were typed, only other punctuation: "st etienne"
  return typed.replace(/^\p{Ll}/u, c => c.toUpperCase());
}
function matches(P, typed, first, open, rest, st) {
  const used = new Set(st.parts), boost = new Map(st.order.map((cc, i) => [cc, Math.max(30, 60 - i * 10)]));
  // Look in the countries of this tree, in any that is written, and among the larger towns of the world
  const said = rest.flatMap(r => P.wide.get(r) || []).map(c => c.slice(0, 2)), codes = [...new Set([...said.slice(0, 4), ...st.order.slice(0, 4)])];
  const names = (cc) => [fold((P.countries.get(cc) || {}).name || ''), fold(st.ends[cc] || '')];
  const found = [];
  for (const code of [...codes, 'towns']) {
    const list = P.list(code);
    if (!list) continue;
    const fits = new Map(); // does a region agree with what is written after the name?
    const agrees = (i) => {
      const n = list.region[i];
      if (!fits.has(n)) {
        const r = list.regions[n], [cc, a1] = r.code.split('.');
        fits.set(n, rest.every((w, j) => r.known.has(w) || (w.length > 1 && (P.wide.get(w) || []).some(c => c === cc || c === cc + '.' + a1))
          || (j === rest.length - 1 && [...r.known, ...names(cc), ...(P.states.has(cc + '.' + a1) ? [fold(P.states.get(cc + '.' + a1).name)] : [])].some(k => k.startsWith(w)))));
      }
      return fits.get(n);
    };
    const best = [];
    for (const [i, whole, main] of list.starting(first, open)) {
      const kind = list.kinds[i];
      if (!(TOWN + 'i1').includes(kind) || (!main && !whole) || !agrees(i)) continue; // its other names only when they are complete
      const cc = code === 'towns' ? list.regions[list.region[i]].code.slice(0, 2) : code;
      if (code === 'towns' && codes.includes(cc)) continue; // had it already
      best.push([list.size[i] + (whole ? 40 : 0) + (main ? 0 : -45) + (kind === 'x' ? -25 : kind === 'h' ? -20 : 0) + (boost.get(cc) || 0) + ([...list.regions[list.region[i]].known].some(k => used.has(k)) ? 25 : 0), i, main]);
    }
    best.sort((a, b) => b[0] - a[0]);
    for (const [score, i, main] of best.slice(0, 40)) found.push([score, list.place(i), main ? '' : asTyped(typed.normalize('NFC'), list.namesOf(i).find(n => fold(n) === first) || typed)]);
  }
  found.sort((a, b) => b[0] - a[0]);
  const out = [];
  for (const [, p, other] of found) {
    if (/\(historical\)/.test(p.name)) continue;
    const text = write(P, p, st, other, rest), notes = [], now = p.areas.length > 1 ? plainRegion(p.areas[0]) : '';
    if (out.some(o => o.text === text || (km(o.p, p) < 4 && fold(o.p.name) === fold(p.name)))) continue;
    if (other) notes.push('also ' + p.name);
    if (['GB', 'IE'].includes(p.country) && now && !fold(text).includes(fold(now)) && fold(now) !== 'greater london') notes.push('now in ' + now);
    if (p.kind !== 's') notes.push(p.kind === '1' ? 'province or state' : KIND[p.kind]);
    out.push({ text, note: notes.join(', '), p });
  }
  return out;
}

// ---------- the county check ----------
const STEADY = ['GB', 'IE', 'US', 'CA', 'AU', 'NZ']; // where provinces have hardly changed
/** What is a word that place p isn't in? 'slip': a misspelling of where it is; 'county': a county, province or country that it was never in;
 * 'maybe': one it may have been in once; '': not known */
function whatIs(P, word, p) {
  if (word.length > 4 && [...p.known].some(k => distance(k, word) <= (word.length > 7 ? 2 : 1))) return 'slip';
  const codes = P.wide.get(word) || [], list = P.list(p.country), old = Old.COUNTIES[p.country];
  if (codes.some(c => c.length === 2) || Old.COUNTRIES[word]) return 'county';
  if (codes.length) return STEADY.includes(p.country) ? 'county' : 'maybe';
  if (old) return old[word] || list.regions.some(r => r.known.has(word)) ? 'county' : '';
  if (!['US', 'CA'].includes(p.country)) return '';
  const state = p.region.split('.').slice(0, 2).join('.') + '.'; // their counties were often divided
  return list.regions.some(r => r.code.startsWith(state) && (fold(r.name) === word || bare(fold(r.name)) === bare(word))) ? 'maybe' : '';
}
/** Is a place in the county, province or country written after it? year: of the event, if known. Returns null if so, or if that can't be said;
 * otherwise { why, name, part, use, now, year }. why: 'far' (there is no such place there), 'moved' (it is close, so the border may have changed),
 * 'unknown' (what is written is a misspelling of the county) or 'new' (the county is from a later `year`). part: what is written. now: where it is. use: the place written another way, up to 3. */
function check(P, text, year, st) {
  const raw = split(text), r = P.find(raw.join(','));
  if (raw.length < 2) return null;
  const whole = (p) => p && P.full(p);
  if (year && r.at && r.at.country === 'GB' && ['exact', 'choose', 'check', 'in', 'area'].includes(r.sure)) {
    const i = raw.findIndex((s, n) => (n || r.sure === 'area') && Old.CREATED[fold(s)] > year);
    if (i >= 0) {
      const was = r.sure !== 'area' && !r.others.length && oldCounty(whole(r.at) || r.at);
      return { why: 'new', name: raw[Math.max(0, r.part)], part: raw[i], year: Old.CREATED[fold(raw[i])], now: '', use: was ? [raw.map((s, n) => (n === i ? was : s)).join(', ')] : [] };
    }
  }
  if (!['near', 'check'].includes(r.sure)) return null;
  // Is the second part the town, as in "St Mary, Ripon, Lancashire"? Not if the first is one there: "Hamilton, Wentworth, Ontario"
  const church = raw.length > 2 && !raw.slice(2).some(s => ['exact', 'choose'].includes(P.find(raw[0] + ',' + s).sure));
  for (let from = 0; from < (church ? 2 : 1); from++) for (let i = from + 1; i < raw.length; i++) {
    const less = raw.slice(from).filter((s, n) => n + from !== i), got = P.find(less.join(',')), full = from ? P.find(raw.slice(from).join(',')) : r;
    if (!['near', 'check'].includes(full.sure)) break;
    if (!['exact', 'choose'].includes(got.sure) || got.others.length > 2) continue;
    const all = [got.at, ...got.others].map(whole), word = fold(raw[i]);
    const has = (p) => p.known.has(word) || p.known.has(bare(word)) || (P.wide.get(word) || []).some(c => c === p.country || p.region === c || p.region.startsWith(c + '.') || (Old.LARGER[c] || []).some(x => x === p.country || x === p.region.split('.').slice(0, 2).join('.')));
    if (all.some(p => !p || !'sx'.includes(p.kind) || has(p) || (!p.size && fold(raw[from]).startsWith('saint ')))) continue; // (parishes everywhere have the same saints)
    const close = full.sure === 'check' ? all.filter(p => km(p, full.at) < 5) : [], use = close.length ? close : all, kind = whatIs(P, word, use[0]);
    if (!kind) continue; // perhaps an old county that the list doesn't have
    // A town that is in the country written isn't in another one because of a county there: "Reading, Berks, England". A province is different: "Paris, Ontario, USA".
    if (full.sure === 'check' && i === raw.length - 1 && full.part === 0 && 'sx'.includes(full.at.kind) && !raw.slice(from + 1, i).some(s => P.wide.has(fold(s)))) continue;
    const why = kind === 'slip' ? 'unknown' : kind === 'maybe' || (kind === 'county' && close.length) ? 'moved' : 'far';
    const areas = after(P, use[0], st || EMPTY, raw[from]);
    let now = (kind === 'slip' && areas.find(a => distance(fold(a), word) <= 2)) || areas[0] || '';
    if (why === 'moved' && raw.some((s, n) => n !== i && fold(s) === fold(now))) now = use[0].areas.length > 1 ? plainRegion(use[0].areas[0]) : '';
    if (why === 'moved' && (!now || fold(now).includes(fold(raw[from])))) continue; // nothing better to say
    return { why, name: raw[from], part: raw[i], year: 0, now, use: why === 'moved' && !oldCounty(use[0]) ? []
      : [...new Set(use.map(p => [...raw.slice(0, from), write(P, p, st, raw[from])].join(', ')))].filter(x => fold(x) !== fold(raw.join(', '))) };
  }
  return null;
}

module.exports = { style, suggest, check, write };
