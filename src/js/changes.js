/* changes.js — what is different between two versions of a tree, in words: the one in the file and the one on screen.
 *
 * list(before, after) gives one entry for each record that differs:
 *   { how: 'deleted' | 'changed' | 'added', kind: 'person' | 'family' | 'source' | 'repository' | 'media' | 'tree', id, name, lines: [{ label, was, now }] }
 * A line has '' for whichever side says nothing. Anything there are no words for is still listed, as "Other details", so no change goes unseen. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const Position = isNode ? require('./position.js') : root.FT.Position;
  const { Tree, MediaFiles, eventLabel, formatName, sameContent, clean, pediLabel, idNum, NAME_TYPES } = M;

  const SEX = { M: 'Male', F: 'Female', X: 'Intersex / other', U: 'Unknown' };
  const HOW = ['deleted', 'changed', 'added'], KIND = ['person', 'family', 'source', 'repository', 'media', 'tree'];
  const yes = (v) => (v ? 'Yes' : '');
  const joined = (list) => (list || []).join(', ');

  /** The items of two lists that differ, as pairs: [x, y], with undefined for one that has no counterpart. alike(x, y): how well two match, 0 if not at all */
  function pairs(xs, ys, alike) {
    const left = [], right = [...(ys || [])], out = [];
    for (const x of xs || []) { const i = right.findIndex(y => sameContent({ x }, { x: y })); if (i < 0) left.push(x); else right.splice(i, 1); }
    const found = left.flatMap((x, i) => right.map((y, j) => ({ i, j, n: alike(x, y) }))).filter(f => f.n > 0).sort((a, b) => b.n - a.n || a.i - b.i || a.j - b.j);
    const to = new Map(), used = new Set();
    for (const { i, j } of found) if (!to.has(i) && !used.has(j)) { to.set(i, j); used.add(j); }
    left.forEach((x, i) => out.push([x, right[to.get(i)]]));
    right.forEach((y, j) => { if (!used.has(j)) out.push([undefined, y]); });
    return out;
  }
  /** Do two things say the same, leaving out these fields? */
  const sameBut = (x, y, keys) => { const rest = (o) => { const c = { ...o }; for (const k of keys) delete c[k]; return clean(c); }; return sameContent(rest(x || {}), rest(y || {})); };

  /** before, after: trees. say(tree, person): how to write a name, if not as displayName does */
  function list(before, after, say) {
    const name = (t, id) => (t.person(id) ? (say ? say(t, t.person(id)) : t.displayName(id)) : '');
    const couple = (t, f) => [f.husband, f.wife].filter(Boolean).map(id => name(t, id)).join(' & ') || 'Unknown parents';

    // Notes whose words are the same, but not their formatting, language or sources
    const details = (t) => new Map((t.meta.noteDetails || []).map(n => [(n.of || '') + '\n' + n.text, n.extra.join('\n')]));
    const da = details(before), db = details(after), changed = new Set([...da.keys(), ...db.keys()].filter(x => da.get(x) !== db.get(x)));

    /** Collects the lines for one record */
    function collector(of) {
      const lines = [], restyled = { has: (text) => changed.has((of || '') + '\n' + text) || changed.has('\n' + text) };
      const add = (label, was, now) => { was = was || ''; now = now || ''; if (was !== now) lines.push({ label, was, now }); };
      const other = (label) => lines.push({ label, was: '', now: 'Changed' });
      const note = (label, x, y) => { add(label, x, y); if (x && x === y && restyled.has(x)) lines.push({ label: label + ' formatting', was: '', now: 'Changed: ' + x }); };
      const notes = (label, xs, ys) => {
        for (const [x, y] of pairs(xs, ys, () => 1)) note(label, x, y);
        for (const x of xs || []) if (restyled.has(x) && (ys || []).includes(x)) note(label, x, x);
      };
      const media = (label, xs, ys) => {
        const ids = (l) => (l || []).map(x => x.id), a = ids(xs), b = ids(ys);
        for (const id of a) if (!b.includes(id)) add(label + fileWord(before, id), fileName(before, id), '');
        for (const id of b) if (!a.includes(id)) add(label + fileWord(after, id), '', fileName(after, id));
        const both = a.filter(id => b.includes(id));
        if (both.join() !== b.filter(id => a.includes(id)).join()) add(label + 'Order of photos and files', both.map(id => fileName(before, id)).join('\n'), b.filter(id => a.includes(id)).map(id => fileName(after, id)).join('\n'));
        else if (both.some(id => !sameContent(xs.find(x => x.id === id), ys.find(x => x.id === id)))) other(label + 'Photo details');
      };
      const citations = (label, xs, ys) => {
        for (const [x, y] of pairs(xs, ys, (p, q) => (p.source === q.source ? 2 : 0) + (p.page && p.page === q.page ? 1 : 0))) {
          const a = x ? citationText(before, x) : '', b = y ? citationText(after, y) : '', n = lines.length;
          add(label, a, b);
          if (x && y) media(label + ' – ', x.media, y.media);
          if (x && y && lines.length === n) other(label);
        }
        for (const x of xs || []) if (restyled.has(x.note) && (ys || []).some(y => sameContent(x, y))) note(label + ' note', x.note, x.note);
      };
      const events = (xs, ys) => {
        const same = ['date', 'place', 'value', 'cause', 'note'];
        for (const [x, y] of pairs(xs, ys, (p, q) => (p.type === q.type && (p.kind || '') === (q.kind || '') ? 1 + same.filter(k => p[k] && p[k] === q[k]).length : 0))) {
          const label = eventLabel(x || y), a = x || {}, b = y || {}, n = lines.length;
          add(label, x && (eventText(x) || 'No details'), y && (eventText(y) || 'No details'));
          note(label + ' note', a.note, b.note);
          const at = (e) => { const p = Position.read(e.placeExtra); return p ? Position.text(p) : ''; };
          add(label + ' map position', at(a), at(b));
          add(label + ' sort date', a.sortDate && Dates.display(a.sortDate), b.sortDate && Dates.display(b.sortDate));
          add(label + ' private', yes(a.private), yes(b.private));
          citations(label + ' source', a.citations, b.citations);
          if (x && y && (lines.length === n || !sameBut({ ...x, placeExtra: Position.write(x.placeExtra, null) }, { ...y, placeExtra: Position.write(y.placeExtra, null) },
            ['type', 'kind', 'date', 'datePhrase', 'place', 'value', 'cause', 'note', 'sortDate', 'private', 'citations']))) other(label + ' details');
        }
        for (const x of xs || []) if (restyled.has(x.note) && (ys || []).some(y => sameContent(x, y))) note(eventLabel(x) + ' note', x.note, x.note);
        const kept = (l, o) => (l || []).filter(x => (o || []).some(y => sameContent(x, y))).map(x => JSON.stringify(clean(x)));
        if (sameContent(kept(xs, ys).sort(), kept(ys, xs).sort()) && kept(xs, ys).join() !== kept(ys, xs).join()) other('Order of events');
      };
      return { lines, add, other, note, notes, media, citations, events };
    }

    function person(a, b) {
      const c = collector((a || b).id), x = a || {}, y = b || {};
      for (const [p, q] of pairs(x.names, y.names, (m, n) => (m.type === n.type ? 1 : 0))) {
        const label = NAME_TYPES[(p || q).type] || 'Name', n = c.lines.length;
        c.add(label, p && formatName(p), q && formatName(q));
        c.citations(label + ' source', p && p.citations, q && q.citations);
        if (p && q && (c.lines.length === n || !sameBut(p, q, ['type', 'given', 'surname', 'prefix', 'suffix', 'surnameFirst', 'pieces', 'citations']))) c.other(label + ' details');
      }
      c.add('Sex', a && SEX[x.sex || 'U'], b && SEX[y.sex || 'U']);
      c.add('Nicknames', joined(x.nicks), joined(y.nicks));
      c.add('Title', x.title, y.title);
      c.events(x.events, y.events);
      c.add('Physical description', x.description, y.description);
      c.add('Never married', yes(x.neverMarried), yes(y.neverMarried));
      c.add('Living', yes(x.living), yes(y.living));
      c.add('ID #', x.refn, y.refn);
      c.add('FamilySearch ID', x.fsid, y.fsid);
      c.add('Tags', joined(x.tags), joined(y.tags));
      c.add('Private', yes(x.private), yes(y.private));
      c.notes('Note', x.notes, y.notes);
      c.media('', x.media, y.media);
      c.citations('Source', x.citations, y.citations);
      if (a && b) {
        // Who the parents are is listed with the family. Which ones are the main parents is only here
        const main = (t) => { const pf = t.primaryParents(a.id); return pf ? [pf.fam, couple(t, pf.family)] : ['', '']; }, [fa, was] = main(before), [fb, now] = main(after);
        if (fa !== fb && fa && fb && y.famc.some(l => l.fam === fa) && x.famc.some(l => l.fam === fb)) c.add('Main parents', was, now);
        const links = (p) => p.famc.map(l => ({ fam: l.fam, extra: l.extra || [], pediExtra: l.pediExtra || [] })), shared = (p, q) => links(p).filter(l => q.famc.some(m => m.fam === l.fam)).sort((m, n) => idNum(m.fam) - idNum(n.fam));
        if (!sameContent(shared(x, y), shared(y, x)) || !sameBut(x, y, ['id', 'changed', 'names', 'sex', 'nicks', 'title', 'events', 'description', 'neverMarried', 'living', 'refn', 'fsid', 'tags', 'private', 'notes', 'media', 'citations', 'famc', 'fams'])) c.other('Other details');
      }
      return c.lines;
    }

    function family(a, b) {
      const c = collector((a || b).id), x = a || {}, y = b || {};
      const adults = (f) => [f.husband, f.wife].filter(Boolean), kid = (t, f, id) => { const p = pediLabel(t.childPedi(id, f.id)); return name(t, id) + (p ? ' (' + p + ')' : ''); };
      const gone = adults(x).filter(id => !adults(y).includes(id)), come = adults(y).filter(id => !adults(x).includes(id));
      for (let i = 0; i < Math.max(gone.length, come.length); i++) c.add('Spouse', name(before, gone[i]), name(after, come[i]));
      const ka = x.children || [], kb = y.children || [];
      for (const id of ka) c.add('Child', kid(before, x, id), kb.includes(id) ? kid(after, y, id).replace(name(after, id), name(before, id)) : '');
      for (const id of kb) if (!ka.includes(id)) c.add('Child', '', kid(after, y, id));
      const both = ka.filter(id => kb.includes(id)), now = kb.filter(id => ka.includes(id));
      if (both.join() !== now.join()) c.add('Order of children', both.map(id => name(before, id)).join('\n'), now.map(id => name(after, id)).join('\n'));
      c.add('Never married', yes(x.notMarried), yes(y.notMarried));
      c.events(x.events, y.events);
      c.add('Private', yes(x.private), yes(y.private));
      c.notes('Note', x.notes, y.notes);
      c.media('', x.media, y.media);
      c.citations('Source', x.citations, y.citations);
      const swapped = !gone.length && !come.length && adults(x).join() !== adults(y).join();
      if (swapped) c.add('Order of spouses', adults(x).map(id => name(before, id)).join('\n'), adults(y).map(id => name(after, id)).join('\n'));
      if (a && b && !sameBut(x, y, ['id', 'changed', 'husband', 'wife', 'children', 'notMarried', 'events', 'private', 'notes', 'media', 'citations'])) c.other('Other details');
      return c.lines;
    }

    function source(a, b) {
      const c = collector((a || b).id), x = a || {}, y = b || {}, repo = (t, s) => (t.repository(s.repo) || {}).name;
      const words = [['type', 'Type'], ['quality', 'Quality'], ['title', 'Title'], ['author', 'Author'], ['other', 'Additional info'], ['publ', 'Publisher / facts'], ['callno', 'Call number'], ['text', 'Actual text']];
      const short = (s) => (s.abbr !== s.title ? s.abbr : '');
      for (const [k, label] of words) c.add(label, x[k], y[k]);
      c.add('Short title', short(x), short(y));
      c.add('Repository', repo(before, x), repo(after, y));
      c.notes('Comments', x.notes, y.notes);
      c.media('', x.media, y.media);
      if (a && b && !sameBut(x, y, ['id', 'changed', 'abbr', 'repo', 'notes', 'media', ...words.map(w => w[0])])) c.other('Other details');
      return c.lines;
    }

    function repository(a, b) {
      const c = collector(), x = a || {}, y = b || {};
      c.add('Name', x.name, y.name);
      c.add('Address', x.address, y.address);
      if (a && b && !sameBut(x, y, ['id', 'changed', 'name', 'address'])) c.other('Other details');
      return c.lines;
    }

    function media(a, b) {
      if (!a || !b) return []; // listed with whoever has it
      const c = collector();
      c.add('Caption', a.title, b.title);
      if (a.file !== b.file) c.add('File', MediaFiles.name(a.file), MediaFiles.name(b.file));
      if (!sameBut(a, b, ['id', 'changed', 'title']) && (a.file === b.file || MediaFiles.name(a.file) === MediaFiles.name(b.file))) c.other('Other details');
      return c.lines;
    }

    const out = [];
    const records = (kind, coll, lines, title) => {
      const xs = before.data[coll] || {}, ys = after.data[coll] || {};
      for (const id of [...new Set([...Object.keys(xs), ...Object.keys(ys)])].sort((a, b) => idNum(a) - idNum(b))) {
        const a = xs[id], b = ys[id];
        if (a && b && !changed.size && JSON.stringify(a) === JSON.stringify(b)) continue;
        const found = lines(a, b);
        if (!found.length && (kind === 'media' || (a && b))) continue;
        out.push({ how: !b ? 'deleted' : !a ? 'added' : 'changed', kind, id, name: b ? title(after, b) : title(before, a), lines: found });
      }
    };
    records('person', 'people', person, (t, p) => name(t, p.id));
    records('family', 'families', family, couple);
    records('source', 'sources', source, (t, s) => t.sourceTitle(s));
    records('repository', 'repositories', repository, (t, r) => r.name || '(no name)');
    records('media', 'media', media, (t, m) => fileName(t, m.id));

    const c = collector(), ma = before.meta, mb = after.meta, marked = (t, o) => (t.data.bookmarks || []).filter(id => !(o.data.bookmarks || []).includes(id));
    c.add('Tree title', ma.title, mb.title);
    if (ma.homePerson !== mb.homePerson) c.add('Primary individual', name(before, ma.homePerson), name(after, mb.homePerson)
      + (ma.homePerson && mb.homePerson && name(before, ma.homePerson) === name(after, mb.homePerson) ? ` (${mb.homePerson})` : ''));
    for (const id of marked(before, after)) c.add('Bookmark', name(before, id), '');
    for (const id of marked(after, before)) c.add('Bookmark', '', name(after, id));
    if (!sameBut(ma, mb, ['title', 'homePerson', 'created', 'modified', 'noteDetails'])) c.other('Other details');
    if (c.lines.length) out.push({ how: 'changed', kind: 'tree', id: null, name: 'Tree', lines: c.lines });

    return out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => HOW.indexOf(a.how) - HOW.indexOf(b.how) || KIND.indexOf(a.kind) - KIND.indexOf(b.kind) || i - j).map(([x]) => x);
  }

  function eventText(e) {
    return [Dates.display(e.date), e.datePhrase && '“' + e.datePhrase + '”', e.value && e.value !== 'Y' ? e.value : '', e.place, e.cause && 'Cause: ' + e.cause].filter(Boolean).join(' · ');
  }
  function citationText(t, c) {
    return [t.sourceTitle(c.source), c.page, c.refn, Dates.display(c.date), c.datePhrase && '“' + c.datePhrase + '”', c.text && '“' + c.text + '”', c.quality && 'Quality: ' + c.quality, c.note].filter(Boolean).join(' · ');
  }
  function fileName(t, id) { const m = t.data.media[id]; return m ? m.title || MediaFiles.name(m.file) || 'Photo' : 'Photo'; }
  function fileWord(t, id) { const m = t.data.media[id]; return m && MediaFiles.kind(m) !== 'photo' ? 'File' : 'Photo'; }

  /** Everything changed since the tree was last saved (or opened) */
  function unsaved(tree, say) {
    const was = new Tree(Tree.emptyData());
    was.data = tree.savedData();
    return list(was, tree, say);
  }

  const api = { list, unsaved };
  if (isNode) module.exports = api;
  else root.FT.Changes = api;
})(typeof window !== 'undefined' ? window : globalThis);
