/* sharing.js — what goes in an export: which people, and which kinds of detail.
 * Each function gives back a copy with things left out. The open tree is never changed.
 * (Living and private people are in model.js: privatizedCopy and withoutPrivateParts.)
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const TreeLayout = isNode ? require('./treelayout.js') : root.FT.TreeLayout;

  // Who can be chosen. about: it needs a person. The keys are used by the Export window
  const PEOPLE = [
    { key: 'all', label: 'Everyone' },
    { key: 'ancestors', label: 'Ancestors', about: true },
    { key: 'descendants', label: 'Descendants and spouses', about: true },
    { key: 'direct', label: 'Ancestors, descendants and spouses', about: true },
    { key: 'relatives', label: 'Blood relatives and spouses', about: true },
    { key: 'namelist', label: 'People shown in the Name List' },
    { key: 'bookmarks', label: 'Bookmarked people' },
  ];
  // The kinds of detail that can be left out
  const PARTS = [
    { key: 'notes', label: 'Notes' },
    { key: 'sources', label: 'Sources' },
    { key: 'media', label: 'Photos and files' },
    { key: 'contact', label: 'Contact details' },
    { key: 'submitter', label: 'Submitter' },
  ];

  /** The ids of the people chosen, as a Set. pid: who it is about; listed: those shown in the Name List */
  function peopleFor(tree, key, pid, listed) {
    if (key === 'all') return new Set(tree.personIds());
    if (key === 'namelist') return new Set((listed || []).filter(id => tree.person(id)));
    if (key === 'bookmarks') return new Set((tree.data.bookmarks || []).filter(id => tree.person(id)));
    if (!tree.person(pid)) return new Set();
    if (key === 'ancestors') return new Set(tree._ancestry(pid, false).keys());
    if (key === 'direct' || key === 'relatives') return new Set(TreeLayout.claims(tree, pid, key).order);
    const line = [pid], out = new Set(line);
    for (const id of line) {
      for (const { fam, family } of tree.spouseFamilies(id)) {
        for (const c of family.children) if (!out.has(c) && tree.person(c) && M.Tree.isParentPedi(tree.childPedi(c, fam))) { out.add(c); line.push(c); }
      }
    }
    for (const id of line) for (const { spouse } of tree.spouseFamilies(id)) if (spouse) out.add(spouse.id);
    return out;
  }

  /** The tree with only these people. A couple's marriage goes if either of them does, and so do sources only used for those left out. */
  function onlyPeople(tree, keep) {
    const skip = new Set(tree.personIds().filter(id => !keep.has(id)));
    if (!skip.size) return tree;
    const data = JSON.parse(JSON.stringify(tree.data)), gone = new Set(skip);
    for (const id of skip) delete data.people[id];
    for (const id of Object.keys(data.families)) {
      const all = [data.families[id].husband, data.families[id].wife, ...data.families[id].children].filter(Boolean);
      if (!all.some(x => skip.has(x))) continue;
      const f = data.families[id] = Object.assign({}, M.sharedFamily(data.families[id], skip));
      for (const slot of ['husband', 'wife']) if (skip.has(f[slot])) f[slot] = null;
      f.children = f.children.filter(x => !skip.has(x));
      if (f.members) f.members = f.members.filter(x => !skip.has(x.id));
      // One person alone is only a family if something is known about it
      if (all.filter(x => !skip.has(x)).length < 2 && !['events', 'notes', 'media', 'citations', 'extra'].some(k => (f[k] || []).length)) { delete data.families[id]; gone.add(id); }
    }
    for (const p of Object.values(data.people)) {
      p.fams = p.fams.filter(id => data.families[id]);
      p.famc = p.famc.filter(fc => data.families[fc.fam]);
      if (p.famLinks) p.famLinks = p.famLinks.filter(x => { const f = tree.family(x.fam); return data.families[x.fam] && !skip.has(f.husband) && !skip.has(f.wife); });
      M.orderParents(p);
    }
    M.unlinkRaw(data, (l) => M.linksTo(l, gone));
    M.dropSources(data, M.sourcesOnlyFor(tree.data, [...Object.values(data.people), ...Object.values(data.families)]));
    data.bookmarks = (data.bookmarks || []).filter(id => data.people[id]);
    if (!data.people[data.meta.homePerson]) data.meta.homePerson = null;
    return pruned(data);
  }

  /** The tree without some kinds of detail. parts: { notes: false, ... }: those that are false are left out */
  function withoutParts(tree, parts) {
    if (!PARTS.some(x => parts[x.key] === false)) return tree;
    const data = JSON.parse(JSON.stringify(tree.data)), { people, families, sources } = data;
    const owners = [...Object.values(people), ...Object.values(families)], events = owners.flatMap(o => o.events || []);
    const tagged = (tags) => { const is = new RegExp(`^\\d+ (?:@[^@ ]+@ )?(?:${tags})(?: |$)`); return (l) => is.test(l); }; // in lines kept from other programs
    const cited = [...owners, ...events, ...Object.values(people).flatMap(p => p.names)];
    if (parts.notes === false) {
      for (const o of [...owners, ...Object.values(sources)]) o.notes = [];
      for (const x of [...events, ...cited.flatMap(y => y.citations || [])]) delete x.note;
      delete data.meta.noteDetails;
      M.unlinkRaw(data, tagged('NOTE|SNOTE'));
    }
    if (parts.sources === false) {
      for (const x of cited) if (x.citations) x.citations = [];
      data.sources = {};
      data.repositories = {};
      M.unlinkRaw(data, tagged('SOUR|REPO'));
    }
    if (parts.media === false) {
      for (const o of [...owners, ...Object.values(sources), ...cited.flatMap(y => y.citations || [])]) if (o.media) o.media = [];
      data.media = {};
      M.unlinkRaw(data, tagged('OBJE'));
    }
    if (parts.contact === false) {
      // An archive's address says where a source is, so it stays
      M.unlinkRaw(owners, tagged('ADDR|PHON|EMAIL|_EMAIL|FAX|WWW|_URL'));
      for (const o of owners) for (const e of o.events) if (e.type === 'RESI') delete e.value; // the form calls it Address; where and when they lived stays
      for (const o of owners) o.events = o.events.filter(e => e.type !== 'RESI' || !M.isBlankAttribute(e));
    }
    if (parts.submitter === false) M.dropSubmitter(data);
    return pruned(data);
  }

  /** The tree with only the names of files that are elsewhere on this computer: "C:\Users\Pat\Photos\ann.jpg" says who made the file */
  function shortPaths(tree) {
    const own = /^(file:|[a-z]:[\\/]|\\\\)/i, short = (file) => (own.test(file) ? M.MediaFiles.fromPath(M.MediaFiles.name(file)) : file);
    const data = JSON.parse(JSON.stringify(tree.data)), walk = (x) => {
      if (Array.isArray(x)) x.forEach((y, i) => { if (typeof y === 'string') x[i] = y.replace(/^(\d+ FILE )(.+)$/, (all, tag, file) => tag + short(file)); else walk(y); });
      else if (x && typeof x === 'object') Object.values(x).forEach(walk);
    };
    for (const m of Object.values(data.media)) m.file = short(m.file);
    walk(data);
    return new M.Tree(data);
  }

  function pruned(data) {
    const copy = new M.Tree(data);
    copy._pruneMedia(true);
    return copy;
  }

  const api = { PEOPLE, PARTS, peopleFor, onlyPeople, withoutParts, shortPaths };
  if (isNode) module.exports = api;
  else root.FT.Sharing = api;
})(typeof window !== 'undefined' ? window : globalThis);
