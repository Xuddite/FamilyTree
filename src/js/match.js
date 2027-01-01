/* match.js — people who may be in the tree twice, and places that may be the same one spelled two ways.
 * It only suggests: nothing here changes the tree. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const Merge = isNode ? require('./merge.js') : root.FT.Merge;
  const { fold, soundex } = M;

  // ---------- words ----------
  /** How many letters have to change to get from one word to the other; more than `max` is just max + 1. */
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let least = i;
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (next[j] < least) least = next[j];
      }
      if (least > max) return max + 1;
      row = next;
    }
    return row[b.length];
  }
  const slip = (a, b) => { const n = Math.min(a.length, b.length), max = n < 4 ? 0 : n < 8 ? 1 : 2; return max > 0 && distance(a, b, max) <= max; };
  const words = (s) => fold(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean);

  // Everyday short forms, by the name they stand for
  const SHORT = {};
  for (const line of ['abigail abby', 'albert bert', 'alexander alex sandy', 'alfred alf fred', 'andrew andy', 'ann anne anna annie nan nancy', 'anthony tony', 'barbara babs',
    'benjamin ben', 'catherine katherine kathryn kate katie kathy cathy kitty', 'charles charlie chuck', 'charlotte lottie', 'christopher chris', 'daniel dan danny', 'david dave', 'dorothy dorothea dora dot dolly',
    'edward ed ted ned', 'eleanor ellen nell nellie nelly', 'elizabeth eliza elisabeth beth bess bessie betty betsy lizzie liz libby', 'emily em emmie', 'florence flo flora', 'frances fanny fran', 'francis frank',
    'frederick frederic fred', 'george georgie', 'gerald gerry', 'harriet hattie', 'henry harry hal hank', 'isabella isabel isobel bella', 'jacob jake', 'james jim jimmy jamie', 'jane janet jenny jennie', 'john jack johnny',
    'joseph joe', 'joshua josh', 'lawrence laurence larry', 'leonard len', 'margaret maggie meg peggy madge margery daisy', 'martha mattie patty', 'mary molly polly mamie', 'matthew matt', 'michael mike mick', 'nathaniel nathan nat',
    'nicholas nick', 'patrick pat paddy', 'peter pete', 'philip phillip phil', 'rebecca becky', 'richard dick rick', 'robert bob bobby rob bert', 'ronald ron', 'samuel sam', 'sarah sally sadie', 'stephen steven steve',
    'susan susanna susannah sue', 'theodore ted theo', 'theresa teresa tess', 'thomas tom tommy', 'timothy tim', 'victoria vicky', 'walter wally walt', 'william will bill billy willie']) {
    const [full, ...rest] = line.split(' ');
    for (const w of [full, ...rest]) (SHORT[w] = SHORT[w] || []).push(full);
  }
  const formal = (w) => (Object.prototype.hasOwnProperty.call(SHORT, w) ? SHORT[w] : [w]);

  /** How alike two people's given names are, 0 to 1. A missing name fits anything, but says little. */
  function givenLike(a, b) {
    if (!a.given.length || !b.given.length) return 0.3;
    if (a.given.join(' ') === b.given.join(' ')) return 1;
    const [x, y] = [a.given[0], b.given[0]];
    if (x === y) return a.given.length > 1 && b.given.length > 1 && !a.given.slice(1).some(w => b.given.slice(1).some(v => v[0] === w[0])) ? 0.4 : 0.85;
    if (formal(x).some(w => formal(y).includes(w)) || slip(x, y)) return 0.75;
    if (a.nicks.includes(y) || b.nicks.includes(x)) return 0.75;
    if ((x.length === 1 || y.length === 1) && x[0] === y[0]) return 0.6;
    if (a.given.includes(y) || b.given.includes(x)) return 0.6; // known by the middle name
    return 0;
  }
  function surnameLike(a, b) {
    if (!a.surnames.length || !b.surnames.length) return 0.4;
    if (a.surnames[0] === b.surnames[0]) return 1;
    if (a.surnames.some(x => b.surnames.includes(x))) return 0.9;
    if (a.surnames.some(x => b.surnames.some(y => slip(x, y) || (soundex(x) && soundex(x) === soundex(y) && Math.abs(x.length - y.length) < 3)))) return 0.7;
    // Entered under a married name in one place and a maiden name in the other
    return [...a.surnames, ...a.taken].some(x => b.surnames.includes(x) || b.taken.includes(x)) && (a.taken.some(x => b.surnames.includes(x)) || b.taken.some(x => a.surnames.includes(x))) ? 0.6 : 0;
  }
  const nameLike = (a, b) => { const g = givenLike(a, b), s = surnameLike(a, b); return g && s ? (g + s) / 2 : 0; };

  // ---------- people ----------
  /** What there is to compare about each person, worked out once. */
  function describe(t, p) {
    const n = t.primaryName(p), birth = t.birth(p), death = t.death(p);
    return { id: p.id, uid: p.uid, sex: p.sex, birth, death, given: words(n.given), nicks: (p.nicks || []).flatMap(words),
      surnames: [...new Set([n, ...p.names].map(x => words(x.surname).join(' ')).filter(Boolean))],
      taken: t.spouseFamilies(p.id).map(sf => sf.spouse && words(t.primaryName(sf.spouse).surname).join(' ')).filter(Boolean),
      born: birth && Dates.year(birth.date), died: death && Dates.year(death.date), about: t.estimatedBirthYear(p) };
  }

  /** How well two dates of the same thing go together: null if they can't, else { points (0 to 1), say } */
  function datesLike(x, y) {
    const a = Dates.parse(x && x.date), b = Dates.parse(y && y.date);
    if (a.year == null || b.year == null) return { points: 0 };
    const full = (d) => d.kind === 'simple' && !d.qual && d.d1.day && d.d1.month, vague = (d) => d.kind !== 'simple' || !!d.qual;
    if (full(a) && full(b) && a.sortKey === b.sortKey) return { points: 1, say: 'on the same day' };
    const apart = Math.abs(a.year - b.year), [early, late] = a.year < b.year ? [a, b] : [b, a];
    if (/^(BEF|AFT)$/.test(a.qual + b.qual) || a.kind === 'period' || b.kind === 'period') return apart > 40 ? null : { points: 0 };
    // Two dates that are both uncertain can be further apart if one is only "before" or "after" (but not before one year and after a later one)
    if (apart > (vague(a) || vague(b) ? 10 : 2)) return apart <= 40 && [a.qual, b.qual].some(q => q === 'BEF' || q === 'AFT') && !(early.qual === 'BEF' && late.qual === 'AFT') ? { points: 0 } : null;
    if (apart === 0) return full(a) && full(b) && x.type === y.type ? { points: 0.2, say: 'in the same year' } : { points: 0.6, say: 'in the same year' };
    return { points: vague(a) || vague(b) ? 0.3 : 0.1, say: 'at about the same time' };
  }

  const LEVELS = [[75, 'Very likely'], [55, 'Likely'], [40, 'Possible']];
  /** How likely it is that a and b (from describe) are the same person: { score, reasons }, or null if they can't be.
   * other: { tree, info, same(p, q) } if b is in another tree */
  function likeness(t, a, b, info, other) {
    const { tree: u, info: infoB, same } = other || { tree: t, info, same: (p, q) => p.id === q.id }; // the tree b is in, if it is another one
    if (a.sex !== b.sex && a.sex !== 'U' && b.sex !== 'U') return null;
    const given = givenLike(a, b), surname = surnameLike(a, b), reasons = [];
    if (!given || !surname || (!a.given.length && !b.given.length)) return null;
    const born = datesLike(a.birth, b.birth), died = datesLike(a.death, b.death);
    if (!born || !died) return null;
    if ((a.born && b.died && a.born > b.died) || (b.born && a.died && b.born > a.died)) return null;
    if (!(a.born && b.born) && a.about != null && b.about != null && Math.abs(a.about - b.about) > 25) return null;
    let score = 20 * given + 20 * surname;
    reasons.push(given === 1 && surname === 1 ? 'same name' : 'similar name');
    score += 30 * born.points + 25 * died.points;
    if (born.say) reasons.push('born ' + born.say);
    if (died.say) reasons.push('died ' + died.say);
    const pa = a.birth && a.birth.place, pb = b.birth && b.birth.place;
    if (pa && pb && (fold(pa) === fold(pb) || Merge.finerPlace(pa, pb) || Merge.finerPlace(pb, pa))) { score += 5; reasons.push('born in the same place'); }

    // Family: the same people, or others with the same names (who may be in the tree twice as well)
    const parents = (id, t, info) => t.parentFamilies(id).filter(pf => M.Tree.isParentPedi(pf.pedi)).flatMap(pf => [pf.father, pf.mother]).filter(Boolean).map(p => info(p.id));
    const spouses = (id, t, info) => t.spouseFamilies(id).map(sf => sf.spouse).filter(Boolean).map(p => info(p.id));
    const kids = (id, t, info) => t.allChildren(id).map(p => info(p.id));
    const shared = (x, y) => x.filter(p => y.some(q => same(p, q))).length;
    const named = (x, y) => x.filter(p => y.some(q => !same(p, q) && (p.sex === q.sex || p.sex === 'U' || q.sex === 'U') && nameLike(p, q) >= 0.8)).length;
    const [ap, bp, as, bs, ak, bk] = [parents, spouses, kids].flatMap(f => [f(a.id, t, info), f(b.id, u, infoB)]);
    const sameParents = shared(ap, bp), likeParents = named(ap, bp);
    if (sameParents || likeParents) { score += Math.min(24, 8 * sameParents + 12 * likeParents); reasons.push(sameParents ? 'same parents' : 'parents with the same names'); }
    else if (ap.length > 1 && bp.length > 1) score -= 25;
    if (shared(as, bs)) { score += 20; reasons.push('same spouse'); } else if (named(as, bs)) { score += 20; reasons.push('spouse with the same name'); }
    if (shared(ak, bk)) { score += 20; reasons.push('same child'); } else if (named(ak, bk)) { score += Math.min(18, 6 * named(ak, bk)); reasons.push('children with the same names'); }
    return { score: Math.round(score), reasons };
  }
  const level = (score) => (LEVELS.find(([n]) => score >= n) || [0, ''])[1];
  /** What "these are two different people" is remembered by: the unique IDs of the two */
  const pairKey = (p, q) => [p.uid, q.uid].sort().join('|');

  function describer(t) { const known = new Map(); return (id) => { if (!known.has(id)) known.set(id, describe(t, t.person(id))); return known.get(id); }; }

  /** Pairs who may be the same person, most likely first: [{ a, b, score, level, reasons, key }] */
  function duplicates(t) {
    const info = describer(t), groups = new Map(), seen = new Set(), out = [];
    const put = (key, id) => { if (!groups.has(key)) groups.set(key, []); if (!groups.get(key).includes(id)) groups.get(key).push(id); };
    for (const id of t.personIds()) {
      const p = info(id), firsts = new Set([...p.given, ...p.nicks].flatMap(formal).map(w => w[0]));
      for (const s of [...p.surnames, ...p.taken]) for (const c of firsts) put((soundex(s) || s) + '|' + c, id);
      if (!p.surnames.length && p.given.length) put('given|' + p.given[0], id);
      else if (p.given.length && p.born) put('given|' + p.given[0] + '|' + p.born, id);
      // Two wives of one man, or two fathers of one child, may be the same one
      for (const sf of t.spouseFamilies(id)) if (sf.spouse) put('married|' + sf.spouse.id, id);
      for (const c of t.allChildren(id)) put('parent|' + c.id, id);
    }
    for (const [key, ids] of groups) if (/^given\|[^|]*$/.test(key)) for (const [k, more] of groups) if (k.startsWith(key + '|')) for (const id of more) if (!ids.includes(id)) ids.push(id);
    for (const ids of groups.values()) {
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const [x, y] = M.idNum(ids[i]) <= M.idNum(ids[j]) ? [ids[i], ids[j]] : [ids[j], ids[i]], pair = x + '|' + y;
        if (seen.has(pair)) continue;
        seen.add(pair);
        const r = likeness(t, info(x), info(y), info);
        if (r && level(r.score) && !Merge.problem(t, x, y)) out.push({ a: x, b: y, score: r.score, level: level(r.score), reasons: r.reasons, key: pairKey(info(x), info(y)) });
      }
    }
    return out.sort((p, q) => q.score - p.score || M.idNum(p.a) - M.idNum(q.a) || M.idNum(p.b) - M.idNum(q.b));
  }

  /** Everyone who could be the same person as this one, the most alike first: [{ id, score, level, reasons }] */
  function matchesFor(t, pid) {
    const info = describer(t), me = info(pid);
    return t.personIds().filter(id => id !== pid).map(id => { const r = likeness(t, me, info(id), info); return r && { id, score: r.score, level: level(r.score), reasons: r.reasons }; })
      .filter(r => r && r.score >= 30 && !Merge.problem(t, pid, r.id)).sort((x, y) => y.score - x.score);
  }

  /** People already in the tree who may be the one about to be added, the most alike first: [{ id, score, level, reasons }]
   * fields: as for Tree.addPerson. family: the IDs of those they will be linked to, { parents, spouses, children }. Changes nothing. */
  function matchesForNew(t, fields, family) {
    const { parents = [], spouses = [], children = [] } = family || {}, NEW = 'new';
    // The tree as it would be with them in it: only the records that would be different are copies
    const u = Object.create(t), people = Object.assign({}, t.data.people), families = Object.assign({}, t.data.families);
    u.data = Object.assign({}, t.data, { people, families });
    const me = people[NEW] = Object.assign(M.blankPerson(NEW), fields, { id: NEW, famc: [], fams: [] });
    const join = (husband, wife, kids) => {
      const fam = 'new family ' + (me.fams.length + me.famc.length);
      families[fam] = Object.assign(M.blankFamily(fam), { husband, wife, children: kids });
      return fam;
    };
    if (parents.length) me.famc.push({ fam: join(parents[0], parents[1] || null, [NEW]) });
    // Their children are the children of the first couple, if there is one
    for (const s of spouses.length || !children.length ? spouses : [null]) {
      const kids = me.fams.length ? [] : children, fam = join(NEW, s, kids);
      me.fams.push(fam);
      for (const c of kids) people[c] = Object.assign({}, people[c], { famc: people[c].famc.concat({ fam }) });
    }
    const info = describer(t), a = describe(u, me), other = { tree: t, info, same: (p, q) => p.id === q.id };
    return t.personIds().map(id => { const r = likeness(u, a, info(id), (x) => (x === NEW ? a : info(x)), other); return r && { id, score: r.score, level: level(r.score), reasons: r.reasons }; })
      .filter(r => r && r.level && !Merge.problem(u, NEW, r.id)).sort((x, y) => y.score - x.score || M.idNum(x.id) - M.idNum(y.id));
  }

  /** For people who are to be copied from one tree to another: gives a function that finds those who may be there already with another
   * unique ID, the most alike first: [{ id, there, score, level, reasons, key }]. Each person is in only one of the pairs.
   * known: Map of those who are certainly there (their ID here to their ID there), who are left out. */
  function between(from, to) {
    const info = describer(from), infoB = describer(to), groups = new Map();
    const keys = (p) => { const firsts = new Set([...p.given, ...p.nicks].flatMap(formal).map(w => w[0])); return new Set([...p.surnames, ...p.taken].flatMap(s => [...firsts].map(c => (soundex(s) || s) + '|' + c))); };
    for (const id of to.personIds()) for (const k of keys(infoB(id))) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(id); }
    return (ids, known, least = 55) => {
      const other = { tree: to, info: infoB, same: (p, q) => known.get(p.id) === q.id }, there = new Set(known.values()), found = [], out = [], done = new Set();
      for (const id of ids) {
        if (known.has(id)) continue;
        const a = info(id);
        for (const x of new Set([...keys(a)].flatMap(k => groups.get(k) || []))) {
          if (there.has(x)) continue;
          const r = likeness(from, a, infoB(x), info, other);
          if (r && r.score >= least) found.push({ id, there: x, score: r.score, level: level(r.score), reasons: r.reasons, key: pairKey(a, infoB(x)) });
        }
      }
      for (const r of found.sort((p, q) => q.score - p.score || M.idNum(p.id) - M.idNum(q.id) || M.idNum(p.there) - M.idNum(q.there))) {
        if (done.has(r.id) || done.has('there ' + r.there)) continue;
        done.add(r.id).add('there ' + r.there);
        out.push(r);
      }
      return out;
    };
  }

  // ---------- places ----------
  /** Places that look like another one: Map place -> [others]. Spelled nearly the same, or one has more to it
   * ("Elmsworth" and "Elmsworth, Northshire"). Numbers have to be the same: "Ward 1" isn't "Ward 2". */
  function alikePlaces(places) {
    const out = new Map(), list = places.map(place => {
      const parts = fold(place).split(',').map(x => x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
      return { place, text: parts.filter(Boolean).join(','), bare: parts.join('').replace(/ /g, ''), numbers: (place.match(/\d+/g) || []).join() };
    });
    const add = (x, y) => { if (!out.has(x)) out.set(x, []); out.get(x).push(y); };
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const x = list[i], y = list[j];
      if (x.numbers !== y.numbers) continue;
      const n = Math.min(x.bare.length, y.bare.length), max = n < 5 ? 0 : n < 10 ? 1 : 2;
      if ((x.bare && x.bare === y.bare) || (x.text && y.text.startsWith(x.text + ',')) || (y.text && x.text.startsWith(y.text + ',')) || (max && distance(x.bare, y.bare, max) <= max)) { add(x.place, y.place); add(y.place, x.place); }
    }
    return out;
  }

  const api = { duplicates, matchesFor, matchesForNew, between, alikePlaces, pairKey, distance };
  if (isNode) module.exports = api;
  else root.FT.Match = api;
})(typeof window !== 'undefined' ? window : globalThis);
