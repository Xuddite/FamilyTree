/* Where everyone goes in the Tree view (src/js/treelayout.js) */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');
const { layout, connected, path: way, ROW, TEXT, LEFT, MIDDLE, RIGHT } = require('../src/js/treelayout.js');

const big = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
const tagged = (tag) => big.people().find(p => (p.tags || []).includes('Test: ' + tag)).id;

/** A small tree, from [father, mother, [children]]. Names with a capital are men. */
function small(families) {
  const t = new Tree(), ids = {};
  const who = (name) => (name ? ids[name] || (ids[name] = t.addPerson({ sex: /^[A-Z]/.test(name) ? 'M' : 'F', names: [{ type: 'birth', given: name, surname: 'Example' }] })) : null);
  for (const [a, b, kids] of families) { const f = t.addFamily(who(a), who(b)); for (const k of kids) t.addChild(f, who(k)); }
  return { t, ids };
}
/** Nobody on top of anyone else, and every column one generation */
function check(l, what) {
  const cols = new Map();
  for (const n of l.nodes.values()) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), what);
    if (!cols.has(n.x)) cols.set(n.x, []);
    cols.get(n.x).push(n);
  }
  for (const list of cols.values()) {
    list.sort((a, b) => a.y - b.y);
    assert.strictEqual(new Set(list.map(n => n.gen)).size, 1, what);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].y - list[i - 1].y > ROW * 0.99, `${what}: ${list[i - 1].id} and ${list[i].id}`);
  }
  // No family line runs through the names of a column
  for (const f of l.families) for (const c of l.columns) assert.ok(!((f.x - c.x) * c.dir > 0 && (f.x - c.x) * c.dir < TEXT), `${what}: line of ${f.id}`);
}

test('whoever the tree is about, everyone linked to them is there once and nobody overlaps', () => {
  for (const id of big.personIds()) {
    const all = layout(big, id, 'all'), relatives = layout(big, id, 'relatives'), direct = layout(big, id, 'direct');
    assert.deepStrictEqual([...all.nodes.keys()].sort(), [...connected(big, id)].sort(), id);
    for (const l of [all, relatives, direct]) { check(l, id + ' ' + l.show); assert.strictEqual(l.nodes.get(id).tier, 'root'); }
    for (const x of direct.nodes.keys()) assert.ok(relatives.nodes.has(x), `${x} for ${id}`);
    for (const x of relatives.nodes.keys()) assert.ok(all.nodes.has(x), `${x} for ${id}`);
  }
});

test('the father\'s family is on the left, the mother\'s on the right, and the rest in the middle', () => {
  const { t, ids } = small([['Dad', 'mum', ['Me', 'sis']], ['Grandpa', 'granny', ['Dad', 'aunt']], ['Opa', 'oma', ['mum', 'Uncle']], ['Uncle', 'wife', ['cousin']],
    ['Me', 'love', ['son', 'Girl']], ['Lovedad', 'lovemum', ['love', 'Lovebro']]]);
  const l = layout(t, ids.Me, 'all'), at = (x) => l.nodes.get(ids[x]);
  check(l, 'small');
  for (const x of ['Dad', 'Grandpa', 'granny', 'aunt']) assert.strictEqual(at(x).zone, LEFT, x);
  for (const x of ['mum', 'Opa', 'oma', 'Uncle', 'wife', 'cousin']) assert.strictEqual(at(x).zone, RIGHT, x);
  for (const x of ['Me', 'sis', 'love', 'son', 'Girl', 'Lovedad', 'Lovebro']) assert.strictEqual(at(x).zone, MIDDLE, x);
  // From left to right: grandparents, father, me, my children, mother, her parents. The parents are level, and the line between them is clear
  const xs = ['Grandpa', 'Dad', 'Me', 'son', 'mum', 'Opa'].map(x => at(x).x);
  assert.deepStrictEqual(xs, xs.slice().sort((a, b) => a - b));
  assert.deepStrictEqual([at('Dad').y, at('mum').y], [0, 0]);
  for (const n of l.nodes.values()) if (n.zone === MIDDLE) assert.ok(n.y >= ROW / 2, n.id);
  assert.deepStrictEqual(['Me', 'Grandpa', 'son', 'aunt', 'wife', 'love', 'Lovedad'].map(x => at(x).tier), ['root', 'direct', 'direct', 'blood', 'other', 'other', 'other'].map((v, i) => (i === 2 ? 'blood' : v)));

  // Fewer people
  const names = (show) => [...layout(t, ids.Me, show).nodes.keys()].map(id => Object.keys(ids).find(k => ids[k] === id)).sort().join(' ');
  assert.strictEqual(names('relatives'), 'Dad Girl Grandpa Me Opa Uncle aunt cousin granny love mum oma sis son wife');
  assert.strictEqual(names('direct'), 'Dad Girl Grandpa Me Opa granny love mum oma son');
  // The way from a cousin goes through the uncle and the grandparents
  assert.deepStrictEqual([...new Set([...way(t, l, ids.cousin).values()].flatMap(s => [...s]))].sort(), ['cousin', 'Uncle', 'Opa', 'oma', 'mum', 'Me'].map(x => ids[x]).sort());
  assert.strictEqual(way(t, l, ids.Me).size, 0);
});

test('relatives who married each other stay with their own parents, with a loose link', () => {
  const id = tagged('first cousins who married'), l = layout(big, id, 'all'), spouse = big.spouseFamilies(id)[0];
  const f = l.families.find(x => x.id === spouse.fam);
  assert.deepStrictEqual([...f.loose], [spouse.spouse.id]);
  assert.strictEqual(l.nodes.get(spouse.spouse.id).tier, 'blood');
  // An uncle and niece: two generations at once
  const { t, ids } = small([['Old', 'olda', ['Uncle', 'Bro']], ['Bro', 'x', ['niece']], ['Uncle', 'niece', ['Kid']]]);
  for (const who of Object.keys(ids)) { const m = layout(t, ids[who], 'all'); check(m, who); assert.strictEqual(m.nodes.size, 7); }
});

test('someone married twice whose two lines meet again some generations apart is there with both partners', () => {
  // Kid's father is Ann's grandson by her first husband, and Kid's mother her great-great-granddaughter by the second
  const { t, ids } = small([['First', 'ann', ['Al']], ['Second', 'ann', ['bea']], ['Al', null, ['Carl']], [null, 'bea', ['dora']], [null, 'dora', ['eve']], [null, 'eve', ['fay']], ['Carl', 'fay', ['Kid']]]);
  for (const who of Object.keys(ids)) for (const show of ['all', 'relatives', 'direct']) check(layout(t, ids[who], show), who + ' ' + show);
  for (const show of ['all', 'relatives', 'direct']) assert.strictEqual(layout(t, ids.Kid, show).nodes.size, t.count, show);
  for (const who of Object.keys(ids)) assert.strictEqual(layout(t, ids[who], 'all').nodes.size, t.count, who);
});

test('one parent, no parents, brothers and sisters without parents, and nobody at all', () => {
  const one = small([[null, 'mum', ['Me']]]), l = layout(one.t, one.ids.Me, 'all');
  assert.strictEqual(l.nodes.get(one.ids.mum).zone, RIGHT);
  const none = small([[null, null, ['A', 'B']]]);
  check(layout(none.t, none.ids.A, 'all'), 'no parents');
  assert.strictEqual(layout(none.t, none.ids.A, 'all').families.length, 1);
  const t = new Tree(), id = t.addPerson({});
  assert.deepStrictEqual([layout(t, id, 'all').nodes.size, layout(t, id, 'all').families.length], [1, 0]);
});

test('adopted, foster and step children are marked, and only birth and adoptive parents count as relatives', () => {
  const child = tagged('foster child'), fam = big.parentFamilies(child)[0].fam;
  const l = layout(big, child, 'all');
  assert.ok(l.families.find(f => f.id === fam).notBirth.has(child));
  assert.ok([...l.nodes.values()].every(n => n.tier !== 'direct'));
  const adopted = tagged('adopted, with birth parents too'), a = layout(big, adopted, 'direct');
  assert.strictEqual(a.nodes.size, 1 + big.parentFamilies(adopted).flatMap(pf => [pf.father, pf.mother]).filter(Boolean).length);
});

test('someone with birth and adoptive parents who share a mother: she is between both partners, with no loose links', () => {
  const root = tagged('a parent with two sets of parents who share a mother'), l = layout(big, root, 'all');
  const child = big.primaryParents(root).father.id, sets = big.parentFamilies(child), mum = sets[0].mother.id;
  assert.deepStrictEqual([sets.length, sets[1].mother.id], [2, mum]);
  check(l, 'two sets of parents');
  const fams = sets.map(s => l.families.find(f => f.id === s.fam)), y = (id) => l.nodes.get(id).y, [one, two] = sets.map(s => y(s.father.id));
  for (const f of fams) assert.deepStrictEqual([...f.loose], []);
  assert.ok((one - y(mum)) * (two - y(mum)) < 0, 'on both sides of her');
  // Two lines from the child, and two from the mother, that don't hide each other
  for (const id of [child, mum]) assert.ok(Math.abs(fams[0].ports.get(id) - fams[1].ports.get(id)) >= 4, id);
  // The way to each father is through his own family
  for (const s of sets) assert.ok(way(big, l, s.father.id).has(s.fam) && !way(big, l, s.father.id).has(sets.find(x => x !== s).fam));
});

test('centred on someone with birth and adoptive parents who share one: a level line to them, and no loose links', () => {
  const kid = big.primaryParents(tagged('a parent with two sets of parents who share a mother')).father.id, l = layout(big, kid, 'all');
  check(l, 'two sets of parents');
  assert.deepStrictEqual(l.families.flatMap(f => [...f.loose]), []);
  const f = l.families.find(x => x.join), mum = l.nodes.get(f.shared), other = l.nodes.get(f.parents.find(x => x !== f.shared));
  assert.deepStrictEqual([mum.zone, other.zone, other.x], [RIGHT, RIGHT, mum.x]);
  // The level line is clear of the names, and its upright line on that side is in front of the names there
  for (const n of l.nodes.values()) if (n.zone === MIDDLE || n.gen < 1) assert.ok(Math.abs(n.y - f.hub) >= ROW / 2, n.id);
  for (const c of l.columns) assert.ok(!((f.join.x - c.x) * c.dir > 0 && (f.join.x - c.x) * c.dir < TEXT));
  // The same for a step-parent, on either side
  for (const who of ['mum', 'Dad']) {
    const { t, ids } = small([['Dad', 'mum', ['Me', 'sis']], who === 'mum' ? ['Step', 'mum', ['half']] : ['Dad', 'step', ['half']], ['Me', 'love', ['son']]]);
    t.addChild(t.spouseFamilies(ids[who]).find(x => x.family.children.includes(ids.half)).fam, ids.Me, 'step');
    const m = layout(t, ids.Me, 'all'), g = m.families.find(x => x.join);
    check(m, 'step ' + who);
    assert.deepStrictEqual([g.shared, m.families.flatMap(x => [...x.loose]).length, g.tier], [ids[who], 0, 'blood']);
  }
});

test('links to another part of the tree go between the names, and no two upright lines are on top of each other', () => {
  // Three lines of descent from two couples, who keep marrying each other
  const { t, ids } = small([['A', 'b', ['C', 'd', 'E', 'f']], ['G', 'h', ['I', 'j', 'K', 'l']], ['C', 'j', ['M', 'n']], ['I', 'd', ['O', 'p']], ['E', 'l', ['Q', 'r']], ['K', 'f', ['S', 'u']],
    ['M', 'p', ['V', 'w']], ['O', 'n', ['X', 'y']], ['Q', 'u', ['Z']], ['S', 'w', ['Kid']], ['V', 'y', ['Last']]]);
  let found = 0;
  for (const who of Object.keys(ids)) {
    const l = layout(t, ids[who], 'all'), uprights = l.families.flatMap(f => [f, ...(f.join ? [f.join] : []), ...f.links.values()]);
    check(l, who);
    for (const f of l.families) {
      assert.deepStrictEqual([...f.links.keys()], [...f.loose], who);
      for (const { x, to, level } of f.links.values()) {
        found++;
        for (const n of l.nodes.values()) { const middle = n.x + n.dir * TEXT / 2; if ((middle - x) * (middle - to.x) < 0) assert.ok(Math.abs(n.y - level) > 10.9, who + ' ' + n.id); }
      }
    }
    uprights.forEach((f, i) => { for (const g of uprights.slice(0, i)) assert.ok(f.x !== g.x || f.hi <= g.lo || g.hi <= f.lo, who); });
  }
  assert.ok(found > 20, String(found));
});

test('lines that cross another family have a gap there', () => {
  let crossed = 0;
  for (const id of big.personIds().slice(0, 40)) {
    const l = layout(big, id, 'all');
    for (const f of l.families) for (const [who, xs] of f.gaps) for (const x of xs) {
      const n = l.nodes.get(who), y = n.y + (f.ports.get(who) || 0);
      assert.ok(l.families.some(g => g !== f && g.x === x && y > g.lo && y < g.hi) && (x - n.x) * (x - f.x) < 0, who);
      crossed++;
    }
  }
  assert.ok(crossed > 0);
});

test('thousands of people are quick, and a very long line of descent is no problem', () => {
  const t = new Tree(), list = [t.addPerson({ sex: 'M' })];
  t.change('many', () => {
    for (let i = 0; list.length < 3000; i++) {
      const wife = t.addPerson({ sex: 'F' }), f = t.addFamily(list[i], wife);
      for (let k = 0; k < 3; k++) { const c = t.addPerson({ sex: 'M' }); t.addChild(f, c); list.push(c); }
    }
    let last = list[0];
    for (let i = 0; i < 400; i++) { const up = t.addPerson({ sex: 'M' }), f = t.addFamily(up, null); t.addChild(f, last); last = up; }
  });
  const start = performance.now(), l = layout(t, list[0], 'all');
  assert.strictEqual(l.nodes.size, t.count);
  assert.ok(performance.now() - start < 3000, 'took ' + (performance.now() - start) + ' ms');
});
