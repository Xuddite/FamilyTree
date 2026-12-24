/* treelayout.js — where everyone goes in the Tree view. It only works out places: views/tree.js draws them.
 *
 * One person (the root) is in the middle. Their father's family is on the left and their mother's on the right, each reading
 * outwards, a column for every generation. Brothers, sisters, spouses and descendants are in the middle, reading from left to
 * right. The line between the parents runs along the top of the middle, at y = 0.
 *
 * 1. Everyone is claimed once, by the person and family that lead to them from the root: blood relatives first, so that relatives
 *    who married each other both stay with their own parents. A link to someone claimed elsewhere is "loose", and drawn as a curve.
 * 2. Families are packed as blocks, which know the highest and lowest row they use in each generation, so no two people overlap.
 * 3. The upright line of each family gets a lane of its own between the two columns.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const { Tree } = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;

  const TEXT = 172;                                // room for a name, beside its dot
  const LANE = 8, BEFORE = 12, AFTER = 18, ROW = 28; // between family lines; before the first; after the last; between people
  const MIDDLE = 'middle', LEFT = 'left', RIGHT = 'right';

  // ---------- who leads to whom ----------
  /** show: 'all', 'relatives' (blood relatives and spouses) or 'direct' (ancestors, descendants and spouses) */
  function claims(t, rootId, show) {
    const from = new Map([[rootId, { gen: 0, prev: null }]]); // person -> { gen, prev, fam, kind: 'parent', 'sibling', 'spouse' or 'child' }
    const opener = new Map();                                 // family -> the person it was reached from
    const groups = new Map();                                 // person -> family -> { parent: [], sibling: [], spouse: [], child: [] }
    const order = [rootId];
    const claim = (id, p, fam, kind) => {
      if (!id || from.has(id) || !t.person(id)) return false;
      from.set(id, { gen: from.get(p).gen + (kind === 'parent' ? 1 : kind === 'child' ? -1 : 0), prev: p, fam, kind });
      if (!groups.has(p)) groups.set(p, new Map());
      const g = groups.get(p);
      if (!g.has(fam)) g.set(fam, { parent: [], sibling: [], spouse: [], child: [] });
      g.get(fam)[kind].push(id);
      order.push(id);
      return true;
    };
    const couple = (f) => [f.husband, f.wife].filter(Boolean);
    const isReal = (child, fid) => Tree.isParentPedi(t.childPedi(child, fid));
    const open = (fid, p) => { if (!opener.has(fid)) opener.set(fid, p); return opener.get(fid); };

    // Blood relatives: up from the root, and down from everyone met on the way
    const climbing = new Set([rootId]);
    for (let i = 0; i < order.length; i++) {
      const p = order[i];
      if (climbing.has(p)) for (const pf of t.parentFamilies(p)) {
        if (!Tree.isParentPedi(pf.pedi)) continue;
        const by = open(pf.fam, p);
        // The family may have been reached from one of the couple already, when two lines come together at different depths
        for (const x of couple(pf.family)) { claim(x, by, pf.fam, kindSeen(by, pf.family, 'spouse')); climbing.add(x); }
        if (show !== 'direct') for (const c of pf.family.children) if (isReal(c, pf.fam)) claim(c, by, pf.fam, kindSeen(by, pf.family, 'child'));
      }
      if (show === 'direct' && from.get(p).gen > 0) continue;
      for (const { fam, family } of t.spouseFamilies(p)) {
        const kids = family.children.filter(c => !from.has(c) && isReal(c, fam));
        if (kids.length) { const by = open(fam, p); for (const c of kids) claim(c, by, fam, kindSeen(by, family, 'child')); }
      }
    }
    // The rest: spouses, and then anyone at all who is linked to someone already here
    const blood = new Set(order), most = show === 'all' ? Infinity : order.length;
    for (let i = 0; i < order.length && i < most; i++) {
      const p = order[i];
      for (const { fam, family } of t.spouseFamilies(p)) {
        if (show === 'direct' && from.get(p).gen > 0) break; // both parents of an ancestor are ancestors
        const by = open(fam, p);
        for (const x of couple(family)) claim(x, by, fam, kindSeen(by, family, 'spouse'));
        if (show === 'all') for (const c of family.children) claim(c, by, fam, kindSeen(by, family, 'child'));
      }
      if (show === 'all') for (const pf of t.parentFamilies(p)) {
        const by = open(pf.fam, p);
        for (const x of couple(pf.family)) claim(x, by, pf.fam, kindSeen(by, pf.family, 'spouse'));
        for (const c of pf.family.children) claim(c, by, pf.fam, kindSeen(by, pf.family, 'child'));
      }
    }
    return { from, opener, groups, order, blood, direct: climbing };
  }
  /** What a spouse or child of a family is to the person it was reached from */
  function kindSeen(by, family, what) {
    const isParent = family.husband === by || family.wife === by;
    return isParent ? what : what === 'spouse' ? 'parent' : 'sibling';
  }

  /** Everyone linked to this person in any way */
  function connected(t, id) {
    const seen = new Set([id]), list = [id];
    for (const p of list) {
      const x = t.person(p);
      if (!x) continue;
      for (const fid of [...x.famc.map(fc => fc.fam), ...x.fams]) {
        const f = t.family(fid);
        if (f) for (const y of [f.husband, f.wife, ...f.children]) if (y && !seen.has(y) && t.person(y)) { seen.add(y); list.push(y); }
      }
    }
    return seen;
  }

  // ---------- packing ----------
  class Block {
    constructor(person, gens) {
      this.pos = new Map();  // person -> row
      this.edge = new Map(); // generation -> [highest, lowest] row used
      if (person) { this.pos.set(person, 0); for (const g of gens) this.edge.set(g, [-0.5, 0.5]); }
    }
    /** How far down `other` has to go to be under this, or null if they have no generation in common */
    under(other, gap) {
      let d = null;
      for (const [g, [top]] of other.edge) { const mine = this.edge.get(g); if (mine) d = Math.max(d === null ? -Infinity : d, mine[1] - top); }
      return d === null ? null : d + gap;
    }
    add(other, d) {
      for (const [p, y] of other.pos) this.pos.set(p, y + d);
      for (const [g, [a, b]] of other.edge) {
        const mine = this.edge.get(g);
        if (mine) { mine[0] = Math.min(mine[0], a + d); mine[1] = Math.max(mine[1], b + d); } else this.edge.set(g, [a + d, b + d]);
      }
      return this;
    }
    /** Put `other` under this one, or lower, at `want` */
    below(other, gap, want) {
      if (!other.pos.size) return this;
      const d = this.under(other, gap || 0);
      return this.add(other, d === null ? want || 0 : want === undefined ? d : Math.max(d, want));
    }
    middle(people) {
      let lo = Infinity, hi = -Infinity;
      for (const p of people) if (this.pos.has(p)) { const y = this.pos.get(p); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      return lo === Infinity ? 0 : (lo + hi) / 2;
    }
  }

  function pack(t, c) {
    const gen = (p) => c.from.get(p).gen;
    const NONE = { parent: [], sibling: [], spouse: [], child: [] };
    const group = (p, f) => (c.groups.get(p) && c.groups.get(p).get(f)) || NONE;
    const year = (id) => { const b = t.birth(t.person(id)); return b ? Dates.year(b.date) : null; };
    /** The order they are in the family, or by birth year where every one has it */
    const byAge = (ids, fid) => {
      const place = new Map(((t.family(fid) || {}).children || []).map((x, i) => [x, i])), ys = new Map(ids.map(x => [x, year(x)]));
      const dated = ids.every(x => ys.get(x));
      return ids.slice().sort((a, b) => (dated ? ys.get(a) - ys.get(b) : 0) || place.get(a) - place.get(b));
    };
    const married = (f) => { const m = t.event(f, 'MARR'); return (m && Dates.year(m.date)) || 0; };

    /** Someone, then each spouse with the children beside them. gens: more generations to keep clear in this row */
    function household(p, gens) {
      const block = new Block(p, [gen(p), ...(gens || [])]);
      const fams = t.spouseFamilies(p).filter((x, i, all) => all.findIndex(y => y.fam === x.fam) === i).sort((a, b) => married(a.family) - married(b.family));
      for (const { fam } of fams) {
        const g = group(p, fam), kids = new Block();
        if (!g.spouse.length && !g.child.length) continue;
        for (const s of g.spouse) block.below(household(s));
        for (const k of byAge(g.child, fam)) kids.below(withOrigin(k));
        const beside = fams.length === 1 && !gens ? [p, ...g.spouse] : g.spouse.length ? g.spouse : [p];
        block.below(kids, 0.3, block.middle(beside) - kids.middle(g.child));
        for (const s of g.spouse) origin(block, s);
      }
      return block;
    }
    /** Add the parents, brothers and sisters of someone reached another way. not: a family that is dealt with elsewhere */
    function origin(block, p, not) {
      for (const { fam } of t.parentFamilies(p)) {
        const g = group(p, fam);
        if (fam === not || (!g.sibling.length && !g.parent.length)) continue;
        for (const s of byAge(g.sibling, fam)) block.below(withOrigin(s), 0.3);
        const pair = new Block();
        for (const x of g.parent) { const one = household(x); origin(one, x); pair.below(one); }
        block.below(pair, 0.3, block.middle([p, ...g.sibling]) - pair.middle(g.parent));
      }
      return block;
    }
    const withOrigin = (p) => origin(household(p), p);

    /** A direct ancestor among their brothers and sisters, with their father's family above and their mother's below */
    function region(p, gens) {
      const pf = t.parentFamilies(p).find(x => Tree.isParentPedi(x.pedi)), fam = pf && pf.fam, g = group(p, fam);
      const kids = new Block();
      for (const x of pf ? byAge([p, ...g.sibling], fam) : [p]) kids.below(x === p ? origin(household(p, gens), p, fam) : withOrigin(x));
      const sides = g.parent.map(x => region(x)), them = [p, ...g.sibling];
      if (!sides.length) return kids;
      if (sides.length === 1) return sides[0].below(kids, 0.5, sides[0].middle(g.parent) - kids.middle(them));
      const [top, bottom] = sides, dad = top.pos.get(g.parent[0]), mum = bottom.pos.get(g.parent[1]);
      const least = top.under(kids, 0.5), apart = Math.max(top.under(bottom, 0.8), 0);
      const clear = kids.under(bottom, 0.5), at = least === null ? (dad + mum + apart) / 2 - kids.middle(them) : least;
      const low = clear === null ? apart : Math.max(apart, at + clear);
      // The children go towards the middle of their parents, if there is room
      const middle = (dad + mum + low) / 2 - kids.middle(them), most = clear === null ? middle : low - clear;
      const y = Math.min(Math.max(middle, least === null ? middle : least), Math.max(most, at));
      return top.add(kids, y).add(bottom, low);
    }

    const rootId = c.order[0], main = t.parentFamilies(rootId).find(x => Tree.isParentPedi(x.pedi)), fam = main && main.fam, g = group(rootId, fam);
    const zones = {};
    const youngest = Math.min(...[...c.from.values()].map(x => x.gen)), under = []; // the line to the root passes these generations
    for (let n = youngest; n <= 0; n++) under.push(n);
    g.parent.forEach((x, i) => {
      const side = g.parent.length > 1 ? (i ? RIGHT : LEFT) : x === main.family.wife && t.person(x).sex !== 'M' ? RIGHT : LEFT;
      const b = region(x, under), y0 = b.pos.get(x);
      zones[side] = { pos: new Map([...b.pos].map(([p, y]) => [p, y - y0])), parent: x };
    });
    const mid = new Block();
    for (const x of byAge([rootId, ...g.sibling], fam)) mid.below(x === rootId ? origin(household(x), x, fam) : withOrigin(x), 0.3);
    // Under the line between the parents, or around the root if there are none
    const top = g.parent.length ? Math.min(...[...mid.edge.values()].map(e => e[0])) - 0.6 : mid.pos.get(rootId);
    zones[MIDDLE] = { pos: new Map([...mid.pos].map(([p, y]) => [p, y - top])) };
    return { zones, home: g.parent.length ? fam : null };
  }

  // ---------- the whole layout ----------
  /**
   * { nodes: Map id -> { id, x, y, dir, gen, zone, tier: 'root', 'direct', 'blood' or 'other', side }, families, columns, box, step(id) }
   *  dir: 1 where a name is to the right of its dot, -1 to the left
   *  side: LEFT or RIGHT for the father's or mother's relatives, MIDDLE for the rest
   *  families: [{ id, parents, children, x, lo, hi, hub, home, tier, side, loose: Set, notBirth: Set }]
   *  columns: [{ zone, gen, x, dir, width }]
   */
  function layout(t, rootId, show) {
    const c = claims(t, rootId, show || 'all'), { zones, home } = pack(t, c);
    const nodes = new Map();
    for (const zone of [LEFT, MIDDLE, RIGHT]) if (zones[zone]) for (const [id, y] of zones[zone].pos) {
      const tier = id === rootId ? 'root' : c.direct.has(id) ? 'direct' : c.blood.has(id) ? 'blood' : 'other';
      nodes.set(id, { id, y: y * ROW, dir: zone === RIGHT ? -1 : 1, gen: c.from.get(id).gen, zone, side: zone, tier });
    }

    const families = [];
    for (const [fid, by] of c.opener) {
      const f = t.family(fid), parents = [f.husband, f.wife].filter((x, i, all) => nodes.has(x) && all.indexOf(x) === i), children = f.children.filter(x => nodes.has(x));
      if (parents.length + children.length < 2) continue;
      const near = (x) => x === by || c.from.get(x).fam === fid;
      const all = [...parents, ...children], loose = new Set(all.filter(x => !near(x)));
      const ys = all.filter(near).map(x => nodes.get(x).y), pys = parents.filter(near).map(x => nodes.get(x).y), at = pys.length ? pys : ys;
      const blood = all.every(x => c.blood.has(x)) || children.some(x => c.blood.has(x)) || (!children.length && parents.some(x => c.blood.has(x)));
      families.push({ id: fid, parents, children, loose, home: fid === home, lo: Math.min(...ys), hi: Math.max(...ys),
        hub: fid === home ? 0 : (Math.min(...at) + Math.max(...at)) / 2, zone: fid === home ? MIDDLE : nodes.get(by).zone, side: nodes.get(by).side,
        gen: nodes.get(by).gen - (parents.includes(by) ? 1 : 0), // the children's generation: the lines are just before it
        tier: children.some(x => c.direct.has(x) && !loose.has(x)) ? 'direct' : blood ? 'blood' : 'other',
        notBirth: new Set(children.filter(x => t.childPedi(x, fid) !== 'birth')) });
    }

    // A lane for each family's upright line
    const lanes = new Map();
    const lanesOf = (zone, gen) => { const k = zone + gen; if (!lanes.has(k)) lanes.set(k, []); return lanes.get(k); };
    const RANK = { direct: 1, blood: 0, other: 0 };
    for (const f of families.slice().sort((a, b) => RANK[a.tier] - RANK[b.tier] || (a.hi - a.lo) - (b.hi - b.lo))) {
      const all = lanesOf(f.zone, f.gen);
      f.lane = all.findIndex(taken => taken.every(([a, b]) => f.hi + 6 < a || f.lo - 6 > b));
      if (f.lane < 0) { f.lane = all.length; all.push([]); }
      all[f.lane].push([f.lo, f.hi]);
    }

    // The columns, from the oldest generation to the youngest in each part
    const columns = [], channel = (zone, gen) => { const n = lanesOf(zone, gen).length; return n ? BEFORE + (n - 1) * LANE + AFTER : BEFORE; };
    const spread = (zone) => {
      const people = [...nodes.values()].filter(n => n.zone === zone), xs = new Map(), starts = new Map();
      if (!people.length) return null;
      const gens = people.map(n => n.gen), oldest = gens.reduce((a, b) => Math.max(a, b)), last = gens.reduce((a, b) => Math.min(a, b));
      let x = 0;
      for (let g = oldest; g >= last - 1; g--) { starts.set(g, x); x += channel(zone, g); if (g >= last) { xs.set(g, x); x += TEXT; } }
      return { people, xs, starts, width: x };
    };
    const parts = { [LEFT]: spread(LEFT), [MIDDLE]: spread(MIDDLE), [RIGHT]: spread(RIGHT) }, w = parts[MIDDLE].width;
    const place = { [LEFT]: (x) => x - parts[LEFT].width - 20, [MIDDLE]: (x) => x, [RIGHT]: (x) => w + 20 + parts[RIGHT].width - x };
    for (const zone of [LEFT, MIDDLE, RIGHT]) if (parts[zone]) {
      for (const n of parts[zone].people) n.x = place[zone](parts[zone].xs.get(n.gen));
      for (const [gen, x] of parts[zone].xs) columns.push({ zone, gen, x: place[zone](x), dir: zone === RIGHT ? -1 : 1, width: TEXT });
    }
    for (const f of families) f.x = place[f.zone](parts[f.zone].starts.get(f.gen) + BEFORE + f.lane * LANE);

    const box = { x1: Infinity, x2: -Infinity, y1: Infinity, y2: -Infinity };
    for (const n of nodes.values()) {
      box.x1 = Math.min(box.x1, n.x, n.x + n.dir * TEXT); box.x2 = Math.max(box.x2, n.x, n.x + n.dir * TEXT);
      box.y1 = Math.min(box.y1, n.y - ROW / 2); box.y2 = Math.max(box.y2, n.y + ROW / 2);
    }
    return { root: rootId, show: show || 'all', nodes, families, columns, box,
      /** How someone was reached: { prev, fam, kind }, or null for the root */
      step: (id) => { const s = c.from.get(id); return s && s.prev ? s : null; } };
  }

  /** The way from someone to the root: Map family -> Set of the people whose lines to light up */
  function path(t, lay, id) {
    const out = new Map();
    for (let p = id, s = lay.step(p); s; p = s.prev, s = lay.step(p)) {
      if (!out.has(s.fam)) out.set(s.fam, new Set());
      const set = out.get(s.fam).add(p).add(s.prev), f = t.family(s.fam);
      if (s.kind === 'sibling') for (const x of [f.husband, f.wife]) if (lay.nodes.has(x)) set.add(x); // what joins them is their parents
    }
    return out;
  }

  const api = { layout, connected, path, TEXT, ROW, LEFT, RIGHT, MIDDLE };
  if (isNode) module.exports = api; else root.FT.TreeLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
