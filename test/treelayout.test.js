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
