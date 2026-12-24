/* places.js — finds where a place is, from a name such as "Ripon, Yorkshire, England". It works offline: the places are in src/data/places,
 * made by tools/make-map-data.js from GeoNames (geonames.org, CC BY 4.0). It never guesses quietly: every answer says how sure it is.
 *
 * There is one file for each country, read when a place there is first looked for; world.bin has the countries and their provinces or
 * states, and towns.bin the larger towns of every country, for places written without one. In a file, packed with Brotli: a line of
 * JSON ({ count, regions: [[code, name]], sizes }), then one part for each kind of detail: names, latitude, longitude, region, kind, size.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Old = require('./oldplaces.js');

/* What a place is, one letter each: a settlement, a part of one, one that has gone; a country, province, county or smaller
 * district, and a district that has gone; an island, region, locality, farm or estate, mine, church or cemetery */
const KIND = { s: 'settlement', x: 'part of a town', h: 'former settlement', n: 'country', 1: 'province', 2: 'county', d: 'district', o: 'former district', i: 'island', r: 'region', l: 'locality', f: 'farm', m: 'mine', c: 'church or cemetery' };
const TOWN = 'sxh', SPOT = 'ilfmc', LOOSE = 'fmc'; // LOOSE: names many places share, so never taken as certain

const PLAIN = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', '’': '', '‘': '', "'": '', '.': '' };
/** A name as it is compared: small letters, no accents or punctuation. "St. Mary’s" and "Saint Marys" are the same. */
function fold(s) {
  s = s.toLowerCase();
  if (/^[a-z]+(?: [a-z]+)*$/.test(s)) return s.includes('st') ? s.replace(/\bst\b/g, 'saint') : s; // nearly all of them
  if (/[^\x00-\x7f]/.test(s)) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[ßøæœłđðþı’‘'.]/g, c => PLAIN[c]).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\bst\b/g, 'saint');
}
const BEFORE = /^(?:(?:royal|metropolitan|regional|county|city|borough|municipality|district|province|state|colony|kingdom|republic|dominion|presidency|and) )+of (?:the )?|^(?:county|co|sir|the) /;
const AFTER = / (?:city and county council|county borough|regional municipality|united counties|regional district|census division|registration district|county|district|region|division|borough|council|municipality|township|parish|province|presidency|city)$/;
/** A district's name without the word for what it is: "Elgin County" and "County of Elgin" are "elgin" */
const bare = (folded) => folded.replace(BEFORE, '').replace(AFTER, '') || folded;

/** How far apart two places are, in kilometres (near enough for places close together) */
function km(a, b) {
  const wide = Math.abs(a.lon - b.lon);
  return Math.hypot(a.lat - b.lat, Math.min(wide, 360 - wide) * Math.cos((a.lat + b.lat) * Math.PI / 360)) * 111.2;
}

// ---------- the files ----------
/** Whole numbers as bytes, small ones in one byte. Each is the difference from the one before. */
function packNumbers(list) {
  const out = [];
  let was = 0;
  for (const n of list) {
    let v = n - was;
    was = n;
    v = v < 0 ? -2 * v - 1 : 2 * v;
    for (; v > 127; v = Math.floor(v / 128)) out.push(v % 128 + 128);
    out.push(v);
  }
  return Buffer.from(out);
}
function unpackNumbers(buf, count) {
  const out = new Int32Array(count);
  for (let i = 0, at = 0, was = 0; i < count; i++) {
    let v = 0, unit = 1, b;
    do { b = buf[at++]; v += (b & 127) * unit; unit *= 128; } while (b > 127);
    was += v & 1 ? -(v + 1) / 2 : v / 2;
    out[i] = was;
  }
  return out;
}
/** places: [{ names: [first, others…], lat, lon, region: "CA.08.3534", kind, size }]; regionName(code): its name, or ''. Not packed yet. */
function toBytes(places, regionName) {
  const codes = [...new Set(places.map(p => p.region))].sort(), at = new Map(codes.map((c, i) => [c, i]));
  const sorted = places.slice().sort((a, b) => at.get(a.region) - at.get(b.region) || (a.names[0] < b.names[0] ? -1 : a.names[0] > b.names[0] ? 1 : a.lat - b.lat));
  const parts = [Buffer.from(sorted.map(p => p.names.join('|')).join('\n')), packNumbers(sorted.map(p => Math.round(p.lat * 1000))), packNumbers(sorted.map(p => Math.round(p.lon * 1000))),
    packNumbers(sorted.map(p => at.get(p.region))), Buffer.from(sorted.map(p => p.kind).join('')), Buffer.from(sorted.map(p => p.size))];
  return Buffer.concat([Buffer.from(JSON.stringify({ count: sorted.length, regions: codes.map(c => [c, regionName(c)]), sizes: parts.map(p => p.length) }) + '\n'), ...parts]);
}

/** The places in one file, ready to be searched */
class PlaceList {
  constructor(bytes) {
    const end = bytes.indexOf(10), about = JSON.parse(bytes.toString('utf8', 0, end));
    let at = end + 1;
    const [names, lat, lon, region, kind, size] = about.sizes.map(n => bytes.subarray(at, at += n));
    this.count = about.count;
    this.names = names.toString('utf8') + '\n';
    this.lines = new Uint32Array(this.count + 1); // where each place's names begin
    this.lat = unpackNumbers(lat, this.count);
    this.lon = unpackNumbers(lon, this.count);
    this.region = unpackNumbers(region, this.count);
    this.kinds = kind.toString('latin1');
    this.size = size;
    this.regions = about.regions.map(([code, name]) => ({ code, name: Old.ENGLISH[name] || name }));
    this.byCode = new Map(this.regions.map(r => [r.code, r]));
    // All the names in one long text, "|ripon|" for each, so that looking through it is quick. starts: where each place begins.
    this.starts = new Uint32Array(this.count + 1);
    const text = [];
    let long = 0;
    const other = TOWN + SPOT;
    for (let i = 0, from = 0; i < this.count; i++) {
      const to = this.names.indexOf('\n', from), own = this.names.slice(from, to), district = !other.includes(this.kinds[i]);
      this.lines[i + 1] = from = to + 1;
      let line;
      if (!district && !own.includes('|')) line = '|' + fold(own) + '|';
      else {
        const all = own.split('|').map(fold);
        line = '|' + all.join('|') + '|';
        if (district) for (const n of all) { const b = bare(n); if (!line.includes('|' + b + '|')) line += b + '|'; }
      }
      this.starts[i] = long;
      text.push(line);
      long += line.length;
    }
    this.starts[this.count] = long;
    this.text = text.join('');
    this.found = new Map();
    // What each region is called: its own name, and the names of the province or county in the list
    const own = new Map();
    for (let i = 0; i < this.count; i++) {
      const k = this.kinds[i];
      if (k !== '1' && k !== '2') continue;
      const code = this.regions[this.region[i]].code.split('.').slice(0, k === '1' ? 2 : 3).join('.');
      own.set(code, (own.get(code) || []).concat(this.text.slice(this.starts[i] + 1, this.starts[i + 1] - 1).split('|')));
    }
    for (const r of this.regions) {
      const [cc, a1, a2] = r.code.split('.'), upper = this.byCode.get(cc + '.' + a1);
      const names = [r.name, upper && upper.name].filter(Boolean).map(fold).concat(own.get(cc + '.' + a1) || [], a2 ? own.get(r.code) || [] : []);
      r.known = new Set(names.concat(names.map(bare)));
      for (const [county, now] of Object.entries({ ...Old.COUNTIES[cc], ...Old.REGIONS[cc] })) if (now.some(n => r.known.has(n))) r.known.add(county);
    }
  }

  namesOf(i) { return this.names.slice(this.lines[i], this.lines[i + 1] - 1).split('|'); }
  /** Places with exactly this name (already folded), by number: { all, first }, where first are those with it as their first name */
  named(name) { return this.search('|' + name + '|'); }
  /** Places with a longer name that begins or ends with this one: "Newton on the Moor" for "newton" */
  longer(name) { return [...new Set([...this.search('|' + name + ' ').all, ...this.search(' ' + name + '|').all])]; }
  search(want) {
    if (this.found.has(want)) return this.found.get(want);
    const out = [], first = [];
    for (let at = this.text.indexOf(want); at >= 0; at = this.text.indexOf(want, at + 1)) {
      let lo = 0, hi = this.count;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.starts[mid] <= at) lo = mid; else hi = mid; }
      if (at + 1 >= this.starts[lo + 1]) continue; // the end of one place and the beginning of the next
      if (out[out.length - 1] !== lo) out.push(lo);
      if (at === this.starts[lo] && first[first.length - 1] !== lo) first.push(lo);
    }
    const r = { all: out, first };
    this.found.set(want, r);
    return r;
  }
  /** Places with a name that begins with this, or is this (open: false): [number, is it the whole name, is it the first name]. */
  *starting(name, open) {
    const want = '|' + name + (open ? '' : '|');
    let i = 0, last = -1;
    for (let at = this.text.indexOf(want); at >= 0; at = this.text.indexOf(want, at + 1)) {
      if (this.starts[i + 1] <= at) { let lo = i, hi = this.count; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.starts[mid] <= at) lo = mid; else hi = mid; } i = lo; }
      if (i === last || at + 1 >= this.starts[i + 1]) continue; // another of its names; or the end of one place and the beginning of the next
      last = i;
      yield [i, this.text[at + name.length + 1] === '|', at === this.starts[i]];
    }
  }
  /** The largest settlements in a part of the map: [name, lat, lon, size]. box: [west, south, east, north], in degrees. */
  inside(box, most) {
    const [w, s, e, n] = box.map(x => x * 1000), out = [];
    for (let i = 0; i < this.count; i++) if (this.lat[i] >= s && this.lat[i] <= n && this.lon[i] >= w && this.lon[i] <= e && (this.kinds[i] === 's' || this.kinds[i] === 'x')) out.push(i);
    return out.sort((a, b) => this.size[b] - this.size[a]).slice(0, most).map(i => [this.namesOf(i)[0], this.lat[i] / 1000, this.lon[i] / 1000, this.size[i]]);
  }
  /** One place, to give to the rest of the program */
  place(i) {
    const r = this.regions[this.region[i]], [cc, a1] = r.code.split('.'), upper = this.byCode.get(cc + '.' + a1), name = this.namesOf(i)[0];
    return { name, kind: this.kinds[i], lat: this.lat[i] / 1000, lon: this.lon[i] / 1000, country: cc, areas: [...new Set([r.name, upper && upper.name])].filter(x => x && x !== name), size: this.size[i], known: r.known, region: r.code };
  }
}

// ---------- looking ----------
const NEAR = 40;   // km: a place is taken to be in a town, parish or district written after it if one of that name is this close
const CLOSE = 4;   // km: two entries this close, with one name, are the same place
const KEEP = 1500000; // places kept in memory, so that looking all over the world doesn't fill it
const LARGE = 106;  // the size (see make-map-data.js) of a town of 10,000 people
const MUCH = 24;    // the difference in size between two towns if one has 8 times the people of the other

class Places {
  /** dir: the folder with the files */
  constructor(dir) {
    this.dir = dir;
    this.lists = new Map();
    const world = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir, 'world.bin'))));
    this.countries = new Map(world.countries.map(([cc, name, lat, lon]) => [cc, { name, lat, lon }]));
    this.states = new Map(world.states.map(([code, name, lat, lon]) => [code, { name, lat, lon }]));
    this.wide = new Map(); // a country's or state's name: where to look, as codes ("CA", "CA.08")
    const add = (name, code) => { for (const n of new Set([name, bare(name)])) if (n) this.wide.set(n, [...new Set([...(this.wide.get(n) || []), code])]); };
    for (const [cc, name, , , others] of world.countries) for (const n of [name, ...others]) add(fold(n), cc);
    for (const [code, name, , , others] of world.states) for (const n of [name, ...others]) if (!this.countries.has((this.wide.get(fold(n)) || [])[0]) || fold(n) === fold(name)) add(fold(n), code);
    for (const [name, codes] of [...Object.entries(Old.COUNTRIES), ...Object.entries(Old.ALSO)]) this.wide.set(name, codes);
  }
  /** A country's places ("GB"), or the larger towns of the world ("towns"). null if there is no such file. */
  list(name) {
    let list = this.lists.get(name);
    if (list === undefined) {
      const file = path.join(this.dir, name + '.bin');
      list = /^([A-Z]{2}|towns)$/.test(name) && fs.existsSync(file) ? new PlaceList(zlib.brotliDecompressSync(fs.readFileSync(file))) : null;
    }
    this.lists.delete(name); // the last one used goes last
    this.lists.set(name, list);
    let total = 0;
    for (const [n, l] of [...this.lists].reverse()) { total += l ? l.count : 0; if (total > KEEP && l !== list) this.lists.delete(n); }
    return list;
  }

  /** Where a place is. Returns { sure, at, others, part }.
   * sure: 'exact'  one place has this name, and everything written after it agrees
   *       'choose' several do: `at` is the largest, `others` the rest
   *       'check'  one that may be it, but something written after it doesn't quite agree, or can't be checked
   *       'in'     not found itself (a church or street, say), but the town it is in was: that is `at`
   *       'near'   only the district, county or country it is in was found. `others`: places with its name elsewhere, if any
   *       'area'   what was written is itself a county, province or country
   *       'none'   nothing found, so `at` is null
   * at, others: { name, kind (see KIND), lat, lon, country, areas }. part: which part of what was written `at` is, from 0. */
  find(text) {
    const parts = String(text || '').split(',').map(fold).filter(Boolean), last = parts.length - 1, answers = [];
    if (!parts.length) return this.answer('none', null, [], -1);
    const named = this.wide.get(parts[last]) || this.wide.get(bare(parts[last])), county = Object.keys(Old.COUNTIES).find(cc => Old.COUNTIES[cc][parts[last]]);
    const inside = last > 0 && (this.wide.get(parts[last - 1]) || []).find(c => named && named.length === 1 && (Old.TERRITORIES[named[0]] || []).includes(c));
    if (named && parts[last - 1] === 'ireland' && named.includes('GB')) answers.push(this.look(parts.slice(0, -2), ['IE', 'GB.NIR'], 'IE'));
    else if (parts[last] === 'ireland' && last > 0) answers.push(this.look(parts.slice(0, -1), ['IE', 'GB.NIR'], 'IE')); // all of the island, as it was until 1922
    else if (inside) answers.push(this.look(parts.slice(0, -2), [inside])); // "San Juan, Puerto Rico, USA"
    else if (named) answers.push(this.once(parts.slice(0, -1), named, this.look(parts.slice(0, -1), named)));
    else if (county && last > 0 && !['berks', 'bucks'].includes(parts[last])) answers.push(this.look(parts, [county])); // "Ripon, Yorkshire" can only be in one country, but Berks and Bucks are also in Pennsylvania
    if (!answers.length || last === 0) answers.push(this.look(parts, null)); // it may also be a town with the name of a country
    if (last === 0 && answers[0].sure === 'area') return answers[0];
    const order = ['exact', 'choose', 'check', 'in', 'area', 'near', 'none'];
    return answers.sort((a, b) => order.indexOf(a.sure) - order.indexOf(b.sure))[0];
  }

  /** "Kiev, Russia" isn't the hamlet called that in today's Russia. If only something small was found in a country that was once larger, or
   * nothing, look for a large town in the rest of what it had. r: what `look` found; the answer is that, or one that is never certain. */
  once(parts, codes, r) {
    const cc = codes.length === 1 && Old.EMPIRES.includes(codes[0]) && codes[0], at = cc && r.at && (r.at.kind === 'n' ? r.at : this.full(r.at));
    if (!at || at.size >= LARGE || (at.kind === 'n' ? !parts.length : !(TOWN + SPOT).includes(at.kind))) return r;
    if (parts.slice(r.part + 1).some(a => a !== parts[r.part] && at.known && (at.known.has(a) || at.known.has(bare(a))))) return r; // its province or district is right
    const towns = this.list('towns');
    for (let i = 0; i <= Math.min(r.part, parts.length - 1); i++) {
      const got = towns.named(parts[i]).all.map(n => towns.place(n)).filter(p => p.size >= LARGE && p.country !== 'US' && Old.LARGER[cc].includes(p.country)).sort((a, b) => b.size - a.size);
      if (got.length) return this.answer(i ? 'in' : ['exact', 'choose'].includes(r.sure) ? 'choose' : 'check', got[0], [...got.slice(1), ...(at.kind === 'n' ? [] : [at]), ...r.others].slice(0, 49), i);
    }
    return r;
  }

  /** All that is known about a place `find` gave, as from `place` in its list. null if it isn't in one (a country, say). */
  full(p) {
    const l = this.list(p.country);
    return (l && l.named(fold(p.name)).all.map(i => l.place(i)).find(x => x.lat === p.lat && x.lon === p.lon && x.kind === p.kind)) || null;
  }
  /** A country or province as a place, by its code */
  area(code) {
    const a = this.states.get(code) || this.countries.get(code);
    return a ? { name: a.name, kind: code.length > 2 ? '1' : 'n', lat: a.lat, lon: a.lon, country: code.slice(0, 2), areas: [] } : null;
  }
  /** Look in some countries or provinces (codes), or in the larger towns of the world (null). all: the code for all of them together. */
  look(parts, codes, all = codes && codes.length === 1 ? codes[0] : null) {
    const whole = all && this.area(all);
    if (!parts.length) return whole ? this.answer('area', whole, [], 0) : this.answer('none', null, [], -1);
    const lists = (codes ? [...new Set(codes.map(c => c.slice(0, 2)))] : ['towns']).map(n => this.list(n)).filter(Boolean);
    const inside = (p) => !codes || codes.some(c => c === p.country || p.region === c || p.region.startsWith(c + '.'));
    const cache = new Map();
    /** Places with this name. every: also where it is only another name, though it is the first name of others. */
    const named = (name, every) => {
      if (!every && cache.has(name)) return cache.get(name);
      let out = [];
      for (const n of new Set([name, bare(name)])) {
        const got = lists.flatMap(l => { const r = l.named(n), first = new Set(r.first); return r.all.map(i => [l.place(i), first.has(i)]); }).filter(([p]) => inside(p));
        if (!got.length) continue;
        // Of towns, those with this as their first name, if there are any; the same for the rest. (New York City has "New York" as another name.)
        const group = ([p]) => (TOWN.includes(p.kind) ? 0 : SPOT.includes(p.kind) ? 1 : 2), main = new Set(got.filter(x => x[1]).map(group));
        // A much larger town keeps its other names: Munich is "München" too, though a hamlet has that as its first name. `likely` decides.
        out = got.filter(x => every || x[1] || !main.has(group(x)) || (x[0].kind === 's' && x[0].size >= LARGE)).map(([p, own]) => Object.assign(p, { also: !own && main.has(group([p])) }));
        break;
      }
      if (!every) cache.set(name, out);
      return out;
    };
    const small = (q) => TOWN.includes(q.kind) || q.kind === 'd';
    /** How well a place agrees with what is written after it: 3 it is in all of them, 2 in or close to them, 1 close to the middle of a county, 0 no */
    const agrees = (p, after) => Math.min(3, ...after.map(a => {
      if (p.known.has(a) || p.known.has(bare(a))) return 3;
      const close = named(a).filter(q => !SPOT.includes(q.kind) && km(p, q) < (LOOSE.includes(p.kind) ? 10 : NEAR));
      return close.some(small) ? 2 : close.length ? 1 : 0;
    }));
    /** Without towns that only have the name as another one, unless all that have it as their first are small, and much smaller */
    const likely = (list) => { const most = Math.max(-MUCH, ...list.filter(p => !p.also && TOWN.includes(p.kind)).map(p => p.size)); return list.filter(p => !p.also || (most < LARGE && p.size >= most + MUCH)); };
    /** Without those that are the same place twice, the largest first */
    const distinct = (list) => {
      const out = [];
      for (const p of list.slice().sort((a, b) => b.size - a.size)) if (!out.some(q => km(p, q) < (q.size >= LARGE && p.size < q.size - 16 && (p.also || !q.also) ? 20 : CLOSE))) out.push(p); // a city has parts further off
      return out;
    };
    const kinds = (list) => [TOWN, SPOT].map(k => list.filter(p => k.includes(p.kind))).find(g => g.length) || list;

    // "California, United States" is the state, not a village called that. "New York, United States" may be the state or the city.
    const statesOf = (name) => (codes ? (this.wide.get(name) || []).filter(c => c.length > 2 && codes.includes(c.slice(0, 2))) : []), states = statesOf(parts[0]);
    if (parts.length === 1 && states.length) {
      const city = distinct(named(parts[0], true).filter(p => p.kind === 's' && p.size >= LARGE && p.known.has(parts[0])));
      const state = this.area(states[0]), others = city.length && km(city[0], state) > 20 ? [state, ...city.slice(1)] : city.slice(1); // Beijing the city and the province are one place
      return city.length ? this.answer(others.length ? 'choose' : 'exact', city[0], others, 0) : this.answer('area', state, [], 0);
    }

    // The place itself
    const after = parts.slice(1), now = [...(codes || []), ...(this.wide.get(parts[parts.length - 1]) || [])].map(c => (Old.RENAMED[c] || {})[parts[0]]).find(Boolean);
    const first = named(now || parts[0]), best = Math.max(0, ...first.map(p => agrees(p, after)));
    if (best) {
      const found = distinct(kinds(likely(first.filter(p => agrees(p, after) === best)))), at = found[0], others = found.slice(1, 50);
      if (!(TOWN + SPOT).includes(at.kind)) return this.answer('area', at, others, 0);
      return this.answer(now || best === 1 || (!codes && !after.length) || LOOSE.includes(at.kind) ? 'check' : others.length ? 'choose' : 'exact', at, others, 0);
    }
    // A longer name, but only right where it was written to be: "Wells next the Sea" for "Wells"
    if (after.length && parts[0].length > 3) {
      const found = distinct(kinds(lists.flatMap(l => l.longer(parts[0]).map(i => l.place(i))).filter(p => inside(p) && after.every(a => p.known.has(a) || p.known.has(bare(a))))));
      if (found.length && found.length < 10 && (TOWN + SPOT).includes(found[0].kind)) return this.answer('check', found[0], found.slice(1), 0);
    }
    // The first of the larger places after it that is there
    const elsewhere = distinct(kinds(likely(first)));
    for (let i = 1; i < parts.length; i++) {
      const rest = parts.slice(i + 1), good = likely(named(parts[i]).filter(p => agrees(p, rest) > 1));
      if (!good.length) continue;
      const state = statesOf(parts[i])[0], county = codes && codes.some(c => (Old.COUNTIES[c.slice(0, 2)] || {})[parts[i]]);
      const towns = good.filter(p => (TOWN + 'il').includes(p.kind) && (!(state || county || Old.COUNTRIES[parts[i]]) || (p.kind === 's' && p.size >= LARGE))), wide = good.filter(p => !(TOWN + SPOT).includes(p.kind));
      if (towns.length) {
        const t = distinct(kinds(towns)), city = elsewhere[0];
        // "Heidelberg, Baden, Germany" is the city, not something in a village called Baden
        if (city && city.kind === 's' && city.size >= LARGE && t[0].size < LARGE) return this.answer('check', city, elsewhere.slice(1, 50), 0);
        return this.answer('in', t[0], t.slice(1, 50), i);
      }
      // Borders move: a place with this name just outside may be it. Regions and former provinces were often much larger than what is left.
      const close = elsewhere.filter(p => good.some(q => km(p, q) < (!county && 'ro'.includes(q.kind) ? 350 : 60)));
      if (close.length) return this.answer('check', close[0], close.slice(1, 50), 0);
      return this.answer('near', state ? this.area(state) : distinct(wide.length ? wide : good)[0], elsewhere.slice(0, 10), i);
    }
    // Nothing written after it is known, so there is nothing to check it against
    if (elsewhere.length && codes) return this.answer('check', elsewhere[0], elsewhere.slice(1, 50), 0);
    return whole ? this.answer('near', whole, elsewhere.slice(0, 10), parts.length) : this.answer('none', null, [], -1);
  }
  answer(sure, at, others, part) {
    const plain = ({ name, kind, lat, lon, country, areas }) => { name = Old.ENGLISH[name] || name; return { name, kind, lat, lon, country, areas: areas.filter(a => a !== name) }; };
    return { sure, at: at && plain(at), others: others.map(plain), part };
  }
}

module.exports = { Places, PlaceList, KIND, fold, bare, km, toBytes, packNumbers, unpackNumbers };
