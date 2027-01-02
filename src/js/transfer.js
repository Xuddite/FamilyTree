/* transfer.js — copies people from one open tree to another, with their families, sources and photos.
 * Someone who is in both trees (the same unique ID) isn't copied again: new relatives are linked to the person already there,
 * whose own details stay as they are. The tree copied from is never changed.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Sharing = isNode ? require('./sharing.js') : root.FT.Sharing;

  // Who can be copied. All but the last are about the chosen person
  const WHO = [
    { key: 'person', label: 'Only this person' },
    { key: 'family', label: 'Parents, spouses and children' },
    ...Sharing.PEOPLE.filter(x => x.about),
    Sharing.PEOPLE.find(x => x.key === 'all'),
  ];
  const PARTS = Sharing.PARTS.filter(x => ['notes', 'sources', 'media'].includes(x.key));

  function peopleFor(tree, key, pid) {
    if (key !== 'person' && key !== 'family') return Sharing.peopleFor(tree, key, pid);
    const out = new Set(tree.person(pid) ? [pid] : []);
    if (key === 'family') {
      for (const { father, mother } of tree.parentFamilies(pid)) for (const p of [father, mother]) if (p) out.add(p.id);
      for (const { spouse } of tree.spouseFamilies(pid)) if (spouse) out.add(spouse.id);
      for (const c of tree.allChildren(pid)) out.add(c.id);
    }
    return out;
  }

  /** A record's unique IDs: its own, and those of others that were merged into it */
  const uids = (r) => [r.uid, ...(r.extra || []).map(l => (/^0 UID (.+)$/.exec(l) || [])[1])].filter(Boolean).map(x => x.trim().toLowerCase());
  /** Finds the record of this kind that is the same as one from another tree, by those */
  function finder(records) {
    const known = new Map();
    for (const r of Object.values(records)) for (const u of uids(r)) if (!known.has(u)) known.set(u, r.id);
    return (r) => { const u = uids(r).find(x => known.has(x)); return u ? known.get(u) : null; };
  }
  /** Which of these people are in the other tree already: Map of their ID here to their ID there */
  function alreadyThere(from, to, ids) {
    const find = finder(to.data.people), out = new Map();
    for (const id of ids) { const there = from.person(id) && find(from.person(id)); if (there) out.set(id, there); }
    return out;
  }

  /**
   * Copy people into another tree, as one step that can be undone there.
   * opts: { parts: { notes, sources, media }: false to leave that out; files: Map of a file's address in the first tree to its address in the other;
   *   same: Map of someone's ID here to the ID there of the person they were said to be, though their unique IDs are different }
   * Returns { added: [ID there], existing: how many were there already, files: [addresses of the files that go with them, in the first tree] }
   */
  function copyPeople(from, to, ids, opts = {}) {
    if (from === to) throw new Error('Choose a different tree.');
    const parts = opts.parts || {}, files = opts.files || new Map();
    // A copy with only these people. The submitter is about the file they come from, so never goes along
    const src = Sharing.withoutParts(Sharing.onlyPeople(from, ids), { notes: parts.notes, sources: parts.sources, media: parts.media, submitter: false });
    const there = alreadyThere(src, to, src.personIds()), said = [...(opts.same || [])].filter(([id, x]) => src.person(id) && !there.has(id) && to.person(x));
    for (const [id, x] of said) there.set(id, x);
    const fresh = src.personIds().filter(id => !there.has(id)), used = new Set();
    const label = fresh.length === 1 ? 'Copy ' + src.displayName(fresh[0]) : `Copy ${fresh.length} people`;
    const added = !fresh.length ? [] : to.change(label, () => {
      const now = to.data, people = new Map(there), families = new Map(), links = new Map();
      const other = { sources: new Map(), repositories: new Map(), media: new Map() }, same = { sources: finder(now.sources), repositories: () => null, media: () => null };
      const plain = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !['id', 'uid', 'changed', 'changeExtra', 'repo'].includes(k)));

      /** The ID there of a source, repository or photo, brought along the first time it is needed */
      function bring(kind, prefix, id) {
        const done = other[kind], was = src.data[kind][id];
        if (done.has(id)) return done.get(id);
        if (!was) return null;
        const r = JSON.parse(JSON.stringify(was));
        if (kind === 'media') {
          used.add(r.file);
          const known = files.get(r.file), there = (file) => Object.values(now.media).find(m => m.file === file);
          if (known || /^[a-z][a-z0-9+.-]*:/i.test(r.file || '')) {
            r.file = known || r.file;
            const found = there(r.file);
            if (found) { done.set(id, found.id); return found.id; }
          } else if (r.file) {
            // Nobody could say which file it is there, and one of the same name can be a photo of someone else
            const [, stem, ext] = /^(.*?)(\.[^./\\]*)?$/.exec(r.file);
            for (let n = 2; there(r.file); n++) r.file = `${stem}-${n}${ext || ''}`;
          }
        } else {
          const found = same[kind](was) || (Object.values(now[kind]).find(x => !uids(x).length && !uids(was).length && M.sameContent(plain(x), plain(was))) || {}).id;
          if (found) { done.set(id, found); return found; }
        }
        r.id = to.nextId(prefix);
        done.set(id, r.id); // before its own links, which could come back to it
        now[kind][r.id] = relink(r);
        return r.id;
      }
      const RECORDS = [['people', (id) => people.get(id)], ['families', (id) => families.get(id)], ['sources', (id) => bring('sources', 'S', id)], ['repositories', (id) => bring('repositories', 'R', id)], ['media', (id) => bring('media', 'M', id)]];
      /** Lines kept from other programs: pointed at the same records there. A link to anything that isn't there is left out, or it would mean someone else */
      function relinkLines(lines) {
        const to = new Map();
        const left = M.dropRaw(lines, (l) => {
          const m = /^(\d+ (?:@[^@ ]+@ )?\S+ )@([^@ ]+)@$/.exec(l);
          if (!m || m[2] === 'VOID') return false;
          const kind = RECORDS.find(([k]) => Object.prototype.hasOwnProperty.call(src.data[k], m[2])), id = kind && kind[1](m[2]);
          if (id) to.set(l, m[1] + '@' + id + '@');
          return !id;
        });
        return left.map(l => to.get(l) || l);
      }
      /** Point everything in this copy of a record at the records there */
      function relink(x) {
        if (!x || typeof x !== 'object') return x;
        for (const [k, v] of Object.entries(x)) {
          if (Array.isArray(v) && /extra$/i.test(k)) x[k] = relinkLines(v);
          else if (k === 'citations') { x[k] = v.filter(c => (c.source = bring('sources', 'S', c.source))); relink(x[k]); }
          else if (k === 'media' && Array.isArray(v)) { x[k] = v.filter(l => (l.id = bring('media', 'M', l.id))); relink(x[k]); }
          else if (k === 'repo') x[k] = v ? bring('repositories', 'R', v) : v;
          else relink(v);
        }
        return x;
      }

      // Known by both unique IDs from now on, as after a merge
      for (const [id, x] of said) { const p = to.person(x), u = src.person(id).uid; if (u && !uids(p).includes(u.toLowerCase())) { p.extra = [...(p.extra || []), '0 UID ' + u]; to.touch(p); } }

      // Everyone and every family gets an ID first, since they point at each other
      const isNew = new Set(fresh.map(id => { const n = to.nextId('I'); people.set(id, n); return n; }));
      for (const id of fresh) now.people[people.get(id)] = M.blankPerson(people.get(id)); // filled in below
      const inUse = finder(now.families), taken = new Map(), joined = [];
      /** The family already there that this one is, if there is one */
      const match = (f) => {
        // (two people here can be one person there, if they were merged)
        const from = [f.husband, f.wife].filter(Boolean), couple = [...new Set(from.map(id => people.get(id)))], old = couple.filter(id => !isNew.has(id));
        const has = (g) => [g.husband, g.wife].filter(Boolean);
        // Whoever is new has to find an empty place in it
        const fits = (id) => { const g = to.family(id); return !!g && (!taken.has(id) || (couple.length === old.length && from.some(x => !taken.get(id).includes(x)))) && old.every(x => has(g).includes(x)) && has(g).length + couple.length - old.length <= 2; };
        const known = inUse(f);
        if (known && fits(known)) return known;
        if (old.length === 2) return to.person(old[0]).fams.find(id => fits(id)) || null;
        const kids = f.children.map(id => people.get(id)).filter(id => !isNew.has(id));
        for (const kid of kids) { const fc = to.person(kid).famc.find(x => fits(x.fam)); if (fc) return fc.fam; }
        return null;
      };
      for (const id of src.familyIds()) {
        const f = src.family(id), all = [f.husband, f.wife, ...f.children].filter(Boolean).map(x => people.get(x));
        if (!all.some(x => isNew.has(x))) continue; // only people who are there already: how they are related stays as it is
        const g = match(f);
        if (g) { families.set(id, g); taken.set(g, [...(taken.get(g) || []), f.husband, f.wife]); joined.push(g); } else { const n = to.nextId('F'); families.set(id, n); now.families[n] = M.blankFamily(n); }
      }

      for (const id of fresh) {
        const n = people.get(id), p = relink(Object.assign(JSON.parse(JSON.stringify(src.person(id))), { id: n, famc: [], fams: [] }));
        if (p.famLinks) { p.famLinks = p.famLinks.filter(x => (x.fam = families.get(x.fam))); if (!p.famLinks.length) delete p.famLinks; }
        if (!p.uid) p.uid = M.newUid();
        links.set(n, src.person(id).famc);
        now.people[n] = p;
      }
      for (const [id, n] of families) {
        const f = src.family(id), g = now.families[n], old = joined.includes(n);
        // What is known about the couple goes along with a new family, or with one that had nothing about them yet
        if (!old || !['events', 'notes', 'media', 'citations', 'extra'].some(k => (g[k] || []).length)) {
          const more = relink(Object.assign(JSON.parse(JSON.stringify(f)), { id: n, husband: null, wife: null, children: [] }));
          if (more.members) more.members = more.members.filter(x => (x.id = people.get(x.id)));
          if (old) { for (const k of ['events', 'notes', 'media', 'citations', 'extra']) g[k] = more[k]; if (more.notMarried) g.notMarried = true; if (more.private) g.private = true; }
          else { Object.assign(g, more); if (!g.uid || inUse(f)) g.uid = M.newUid(); }
        }
        const kids = f.children.map(c => ({ id: people.get(c), link: src.person(c).famc.find(x => x.fam === id) || {} }))
          // Someone already there who has parents keeps the ones they have
          .filter((c, i, all) => !g.children.includes(c.id) && all.findIndex(x => x.id === c.id) === i && (isNew.has(c.id) || !to.person(c.id).famc.length));
        const couple = [['husband', f.husband], ['wife', f.wife]].filter(x => x[1]).map(([role, x]) => [role, people.get(x)]).filter(([, x], i, all) => g.husband !== x && g.wife !== x && all.findIndex(y => y[1] === x) === i);
        if (old || [...couple.map(x => x[1]), ...kids.map(c => c.id)].some(x => !isNew.has(x))) {
          to._checkFamily(n, [g.husband, g.wife, ...couple.map(x => x[1])].filter(Boolean), [...to._kids(g), ...kids.map(c => ({ id: c.id, pedi: c.link.pedi }))]);
        }
        for (const [role, x] of couple) to._linkSpouse(n, g[role] ? (role === 'husband' ? 'wife' : 'husband') : role, x);
        for (const { id: c, link } of kids) {
          const { fam, ...more } = JSON.parse(JSON.stringify(link)); // eslint-disable-line no-unused-vars
          if (old) to._addChild(n, c, link.pedi); // in order of birth
          else { g.children.push(c); to.person(c).famc.push({ fam: n }); }
          Object.assign(to.person(c).famc.find(x => x.fam === n), relink(more));
          if (!isNew.has(c)) to.touch(to.person(c));
        }
      }
      // In the order they had: the main parents first, and marriages one after the other
      for (const [id, n] of people) {
        if (!isNew.has(n)) continue;
        const p = to.person(n), order = (list) => new Map(list.map((x, i) => [families.get(x), i])), c = order(links.get(n).map(x => x.fam)), s = order(src.person(id).fams);
        p.famc.sort((a, b) => c.get(a.fam) - c.get(b.fam));
        p.fams.sort((a, b) => s.get(a) - s.get(b));
        M.orderParents(p);
        p.changed = src.person(id).changed;
      }

      // The formatting, language and sources of the notes that came along
      const kept = now.meta.noteDetails || [], more = [];
      for (const x of src.data.meta.noteDetails || []) {
        // (bringing one can bring its sources, which have notes of their own: looked up as they are needed)
        const coll = ['people', 'families', 'sources'].find(k => src.data[k][x.of]), of = coll && { people, families, sources: other.sources }[coll].get(x.of), there = of && now[coll][of];
        if (there && (coll !== 'people' || isNew.has(of)) && M.textsOn(there).has(x.text) && ![...kept, ...more].some(y => y.of === of && y.text === x.text)) more.push(Object.assign(relink(JSON.parse(JSON.stringify(x))), { of }));
      }
      if (more.length) now.meta.noteDetails = [...kept, ...more].sort((a, b) => (a.text < b.text ? -1 : 1));
      if (!now.meta.homePerson) now.meta.homePerson = [...isNew][0];
      return [...isNew];
    });
    return { added, existing: there.size, files: [...used].filter(Boolean) };
  }

  /** The files that would go along, without copying anyone */
  function filesFor(from, to, ids, parts, same) {
    return copyPeople(from, new M.Tree(JSON.parse(JSON.stringify(to.data))), ids, { parts, same }).files;
  }

  const api = { WHO, PARTS, peopleFor, alreadyThere, copyPeople, filesFor };
  if (isNode) module.exports = api;
  else root.FT.Transfer = api;
})(typeof window !== 'undefined' ? window : globalThis);
