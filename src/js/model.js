/* model.js — the family tree in memory, with every change undoable.
 *
 * Data shape (the tree as it is held in memory; files are saved as GEDCOM 7 by gedcom7.js):
 *   people[id]   = { id, uid, sex, names:[{type,given,surname,prefix,suffix,surnameFirst}], nicks:[text], title,
 *                    events:[{type,date,place,value,cause,note, datePhrase,dateExtra,placeExtra}], notes:[text],
 *                    description, neverMarried, refn, fsid, tags:[text],
 *                    famc:[{fam,pedi,primary}], fams:[famId], private, extra:[gedcom lines], changed }
 *   name types: birth (the main name), aka, married, phonetic, romanized
 *   refn = the "ID #" (GEDCOM REFN), fsid = FamilySearch ID (_FSFTID), description = physical description (DSCR)
 *   families[id] = { id, uid, husband, wife, children:[personId], events:[...], notes:[...], media:[...], extra, changed }
 *   media[id]    = { id, file, form, title, medi, extra, changed }   a photo (or other file)
 *     file: where it is, as a GEDCOM 7 file path: "media/lily.jpg" (beside the tree file) or "file:///C:/..."
 *     form: its media type ("image/jpeg"); medi: what it shows (PHOTO, DOCUMENT...) if known
 *   people[id].media / families[id].media = [{ id, extra }]: links to media records; a person's first is their main photo
 * Child-to-parent relationship type (birth/adopted/...) lives on the child's famc entry.
 */
(function (root) {
  'use strict';
  const Dates = (typeof module !== 'undefined' && module.exports) ? require('./dates.js') : root.FT.Dates;

  const EVENT_LABELS = {
    BIRT: 'Birth', CHR: 'Christening', BAPM: 'Baptism', DEAT: 'Death', BURI: 'Burial', CREM: 'Cremation',
    MARR: 'Marriage', DIV: 'Divorce', ENGA: 'Engagement', MARB: 'Marriage banns', MARL: 'Marriage licence',
    ANUL: 'Annulment', SEP: 'Separation', CENS: 'Census', RESI: 'Residence', OCCU: 'Occupation',
    EDUC: 'Education', GRAD: 'Graduation', RELI: 'Religion', EMIG: 'Emigration', IMMI: 'Immigration',
    NATU: 'Naturalisation', MILI: 'Military service', PROB: 'Probate', WILL: 'Will', RETI: 'Retirement',
    CONF: 'Confirmation', ADOP: 'Adoption', TITL: 'Title', EVEN: 'Event', FACT: 'Fact',
    // Not offered when adding an event, but files from other programs have them
    BARM: 'Bar mitzvah', BASM: 'Bas mitzvah', BLES: 'Blessing', CHRA: 'Adult christening', FCOM: 'First communion', ORDN: 'Ordination',
    CAST: 'Caste', IDNO: 'ID number', NATI: 'Nationality', NCHI: 'Number of children', NMR: 'Number of marriages', PROP: 'Property',
    SSN: 'Social security number', DSCR: 'Description', MARC: 'Marriage contract', MARS: 'Marriage settlement', DIVF: 'Divorce filed',
  };
  const PERSON_EVENT_TYPES = ['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'RESI', 'OCCU', 'CENS', 'EDUC',
    'GRAD', 'RELI', 'CONF', 'EMIG', 'IMMI', 'NATU', 'MILI', 'RETI', 'WILL', 'PROB', 'ADOP', 'EVEN', 'FACT'];
  const FAMILY_EVENT_TYPES = ['MARR', 'ENGA', 'MARB', 'MARL', 'DIV', 'SEP', 'ANUL', 'RESI', 'CENS', 'EVEN'];

  const NAME_TYPES = { birth: 'Name', aka: 'Also known as', married: 'Married name', phonetic: 'Phonetic name', romanized: 'Romanized name' };

  function eventLabel(ev) {
    if (!ev) return '';
    if ((ev.type === 'EVEN' || ev.type === 'FACT') && ev.kind) return ev.kind;
    return EVENT_LABELS[ev.type] || ev.type;
  }

  function nowStamp() { return new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }

  function idNum(id) { const m = /(\d+)$/.exec(id || ''); return m ? parseInt(m[1], 10) : 0; }
  function byIdNum(a, b) { return idNum(a) - idNum(b); }

  function blankPerson(id) {
    return { id, uid: '', sex: 'U', names: [{ type: 'birth', given: '', surname: '', prefix: '', suffix: '' }],
      nicks: [], title: '', events: [], notes: [], famc: [], fams: [], media: [], private: false, extra: [], changed: nowStamp() };
  }
  function blankFamily(id) {
    return { id, uid: '', husband: null, wife: null, children: [], events: [], notes: [], media: [], extra: [], changed: nowStamp() };
  }

  /** A new record's unique ID: a random UUID, as GEDCOM 7 recommends. (Imported IDs are kept as they are.) */
  function newUid() {
    const c = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    const hex = (n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
    return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
  }

  /** With several sets of parents, put the main ones first and mark them, using the same rule the
   * screens use (marked main parents, then birth parents, then the order they were added). GEDCOM 7
   * records the main parents simply by listing them first. */
  function orderParents(p) {
    if (!p.famc || p.famc.length < 2) return;
    const rank = (fc) => (fc.primary ? 0 : 2) + ((fc.pedi || 'birth') === 'birth' ? 0 : 1);
    p.famc = p.famc.map((fc, i) => ({ fc, i })).sort((a, b) => rank(a.fc) - rank(b.fc) || a.i - b.i).map(x => x.fc);
    p.famc.forEach((fc, i) => { if (i === 0) fc.primary = true; else delete fc.primary; });
  }

  // ---------- relationship names ----------
  const ORDINAL_WORDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  /** '', 'great-', 'great-great-', '3rd great-', ... */
  function greats(n) { return n <= 0 ? '' : n === 1 ? 'great-' : n === 2 ? 'great-great-' : ordinal(n) + ' great-'; }
  /**
   * What B is to A, when B is gB generations below a common ancestor and A is gA generations below it.
   * sex is B's. opts: {half, prefix: 'step'|'foster'}. "first cousin once removed", "great-uncle", "3rd great-grandmother"...
   */
  function relationshipTerm(gA, gB, sex, opts) {
    opts = opts || {};
    const sx = (m, f, u) => sex === 'M' ? m : sex === 'F' ? f : u;
    let base, cousin = false;
    if (gA === 0 && gB === 0) return 'same person';
    if (gA === 0) base = gB === 1 ? sx('son', 'daughter', 'child') : greats(gB - 2) + 'grand' + sx('son', 'daughter', 'child');
    else if (gB === 0) base = gA === 1 ? sx('father', 'mother', 'parent') : greats(gA - 2) + 'grand' + sx('father', 'mother', 'parent');
    else if (gA === 1 && gB === 1) base = sx('brother', 'sister', 'sibling');
    else if (gA === 1) base = greats(gB - 2) + sx('nephew', 'niece', 'nephew or niece');
    else if (gB === 1) base = greats(gA - 2) + sx('uncle', 'aunt', 'uncle or aunt');
    else {
      const deg = Math.min(gA, gB) - 1, rem = Math.abs(gA - gB);
      base = (ORDINAL_WORDS[deg] || ordinal(deg)) + ' cousin' +
        (rem ? ' ' + (rem === 1 ? 'once' : rem === 2 ? 'twice' : rem + ' times') + ' removed' : '');
      cousin = true;
    }
    if (opts.prefix === 'foster') return 'foster ' + base;
    if (opts.prefix === 'step') return 'step' + (cousin ? ' ' : '-') + base;
    if (opts.half && gA > 0 && gB > 0) return 'half' + (cousin ? ' ' : '-') + base;
    return base;
  }

  class Tree {
    constructor(data) {
      this.data = Tree.normalizeData(data || Tree.emptyData());
      this.undoStack = [];
      this.redoStack = [];
      this.listeners = [];
      this.edits = 0; // goes up with every change, undo and redo
      this._seq = 0;
      this._savedMark = 0;   // id of the undo step that matches the saved file
      this._forceDirty = false;
      this._depth = 0;
    }

    static emptyData(title) {
      return { meta: { title: title || 'Family Tree', homePerson: null, created: nowStamp(), modified: nowStamp() },
        people: {}, families: {}, sources: {}, repositories: {}, media: {}, places: {}, todos: [], bookmarks: [] };
    }

    /** Fill in any missing fields so every person and family has the full set. */
    static normalizeData(d) {
      if (!d || typeof d !== 'object') throw new Error('Not a family tree file');
      const out = Object.assign(Tree.emptyData(), d);
      out.meta = Object.assign(Tree.emptyData().meta, d.meta || {});
      for (const id of Object.keys(out.people)) {
        out.people[id] = Object.assign(blankPerson(id), out.people[id], { id });
        if (!out.people[id].names.length) out.people[id].names = blankPerson(id).names;
        // Older data held one nickname as "nick"; it is now a list
        if ('nick' in out.people[id]) {
          const old = out.people[id].nick;
          if (old && !out.people[id].nicks.includes(old)) out.people[id].nicks.unshift(old);
          delete out.people[id].nick;
        }
        orderParents(out.people[id]);
      }
      for (const id of Object.keys(out.families)) {
        out.families[id] = Object.assign(blankFamily(id), out.families[id], { id });
        liftNotMarried(out.families[id]);
      }
      out.media = out.media || {};
      for (const id of Object.keys(out.media)) out.media[id] = Object.assign({ id, file: '', form: '', title: '' }, out.media[id], { id });
      return out;
    }

    // ---------- reading ----------
    get meta() { return this.data.meta; }
    person(id) { return id ? this.data.people[id] || null : null; }
    family(id) { return id ? this.data.families[id] || null : null; }
    personIds() { return Object.keys(this.data.people).sort(byIdNum); }
    familyIds() { return Object.keys(this.data.families).sort(byIdNum); }
    people() { return this.personIds().map(id => this.data.people[id]); }
    get count() { return Object.keys(this.data.people).length; }

    primaryName(p) { return (p && p.names && p.names.find(n => n.type === 'birth')) || (p && p.names && p.names[0]) || { given: '', surname: '' }; }

    /** "Thomas Edward Hartley III" (or "Lam Mei-ling" for a surname-first name) */
    displayName(p) {
      if (typeof p === 'string') p = this.person(p);
      if (!p) return '';
      const n = this.primaryName(p);
      return formatName(n) || '(no name)';
    }
    /** "HARTLEY, Thomas Edward" style for lists; returns {surname, given} */
    sortName(p) {
      const n = this.primaryName(p);
      return { surname: n.surname || '', given: [n.given, n.suffix].filter(Boolean).join(' ') };
    }

    event(owner, type) { return owner && owner.events ? owner.events.find(e => e.type === type) || null : null; }
    events(owner, type) { return owner && owner.events ? owner.events.filter(e => e.type === type) : []; }
    /** The first of these kinds of event that has a date; failing that a place; failing that, the first there is. */
    firstEvent(owner, types) {
      const found = types.map(type => this.event(owner, type)).filter(Boolean);
      return found.find(e => e.date) || found.find(e => e.place) || found[0] || null;
    }
    birth(p) { return this.firstEvent(p, ['BIRT', 'CHR', 'BAPM']); }
    death(p) { return this.firstEvent(p, ['DEAT', 'BURI', 'CREM']); }

    /** "1856–1920", "b. 1947", "" */
    lifespan(p) {
      if (typeof p === 'string') p = this.person(p);
      const b = this.birth(p), d = this.death(p);
      const by = b ? Dates.year(b.date) : null, dy = d ? Dates.year(d.date) : null;
      if (by && dy) return Dates.yearText(by) + '–' + Dates.yearText(dy);
      if (by) return 'b. ' + Dates.yearText(by);
      if (dy) return 'd. ' + Dates.yearText(dy);
      if (d) return 'deceased';
      return '';
    }

    /** Parent families of a person, primary first. Each: {fam, family, pedi, father, mother} */
    parentFamilies(pid) {
      const p = this.person(pid);
      if (!p) return [];
      const list = p.famc.map(fc => {
        const f = this.family(fc.fam);
        return f ? { fam: fc.fam, family: f, pedi: fc.pedi || 'birth', primary: !!fc.primary,
          father: this.person(f.husband), mother: this.person(f.wife) } : null;
      }).filter(Boolean);
      list.sort((a, b) => (b.primary - a.primary) || ((a.pedi === 'birth' ? 0 : 1) - (b.pedi === 'birth' ? 0 : 1)));
      return list;
    }
    primaryParents(pid) { return this.parentFamilies(pid)[0] || null; }

    // A family's two partner slots are stored as 'husband' and 'wife' (as in GEDCOM's HUSB/WIFE),
    // but either slot can hold anyone: two men, two women, or people of unknown sex.
    // Labels therefore come from the person's own sex, not from the slot they are in.
    spouseLabel(p) { return p && p.sex === 'M' ? 'Husband' : p && p.sex === 'F' ? 'Wife' : 'Spouse'; }
    parentLabel(p) { return p && p.sex === 'M' ? 'Father' : p && p.sex === 'F' ? 'Mother' : 'Parent'; }
    /** Label for an empty slot, guessed from whoever is in the other slot. */
    emptySlotSex(f, role) {
      const other = f ? this.person(f[role === 'husband' ? 'wife' : 'husband']) : null;
      if (other) return other.sex === 'M' ? 'F' : other.sex === 'F' ? 'M' : 'U';
      return role === 'husband' ? 'M' : 'F';
    }
    /** Which slot a person would naturally go into, given which are free. */
    slotFor(f, p) {
      const pref = p && p.sex === 'F' ? 'wife' : 'husband';
      const other = pref === 'husband' ? 'wife' : 'husband';
      if (!f || !f[pref]) return pref;
      return f[other] ? pref : other;
    }

    /** Families where the person is a spouse. Each: {fam, family, spouse} */
    spouseFamilies(pid) {
      const p = this.person(pid);
      if (!p) return [];
      return p.fams.map(fid => {
        const f = this.family(fid);
        if (!f) return null;
        const sid = f.husband === pid ? f.wife : f.husband;
        return { fam: fid, family: f, spouse: this.person(sid) };
      }).filter(Boolean);
    }

    children(fid) {
      const f = this.family(fid);
      return f ? f.children.map(id => this.person(id)).filter(Boolean) : [];
    }

    allChildren(pid) {
      const out = [];
      for (const sf of this.spouseFamilies(pid)) for (const c of this.children(sf.fam)) if (!out.includes(c)) out.push(c);
      return out;
    }

    /** Child-to-parent links that make a blood (or legal) parent: birth, adoption, sealing.
     * Step and foster links bring someone into a household without making them a parent. */
    static isParentPedi(pedi) { return !pedi || pedi === 'birth' || pedi === 'adopted' || pedi === 'sealing'; }

    /**
     * Every brother and sister of a person, sorted by birth: [{ person, kind, via }].
     *  kind 'full'   - same parents (or both children of the same couple's family record)
     *       'half'   - one parent in common; via = that parent
     *       'step'   - no parent in common, related through a parent's marriage; via = the step-parent or parent who links them
     *       'foster' - as step, but brought in by a foster link
     * Step and foster links (PEDI) don't count as a shared parent, so a child added to a stepfamily
     * is a half-sibling of that couple's own children and a step-sibling of the step-parent's other children.
     */
    siblingList(pid) {
      const me = this.person(pid);
      if (!me) return [];
      const links = (p) => {
        const real = new Set(), other = new Map(), parents = new Set();
        for (const fc of p.famc) {
          const f = this.family(fc.fam);
          if (!f) continue;
          if (Tree.isParentPedi(fc.pedi)) { real.add(fc.fam); for (const x of [f.husband, f.wife]) if (x) parents.add(x); }
          else other.set(fc.fam, fc.pedi);
        }
        return { real, other, parents };
      };
      const mine = links(me);
      // Everyone in my household, or the household of anyone who married one of my parents or step-parents
      const cands = new Map();   // person id -> { fid: the family they were found in, by: the adult whose marriage led there }
      const note = (fid, by) => { const f = this.family(fid); if (f) for (const c of f.children) if (c !== pid && !cands.has(c)) cands.set(c, { fid, by }); };
      const adults = new Set();
      for (const fid of [...mine.real, ...mine.other.keys()]) { const f = this.family(fid); if (f) for (const x of [f.husband, f.wife]) if (x) adults.add(x); }
      for (const fid of [...mine.real, ...mine.other.keys()]) note(fid, null);
      for (const a of adults) {
        for (const sf of this.spouseFamilies(a)) {
          note(sf.fam, a);
          // a step-parent's children from their other marriages
          if (sf.spouse) for (const sf2 of this.spouseFamilies(sf.spouse.id)) note(sf2.fam, sf.spouse.id);
        }
      }
      const out = [];
      for (const [cid, found] of cands) {
        const c = this.person(cid);
        if (!c) continue;
        const theirs = links(c);
        let kind, via = null;
        const shared = [...mine.parents].filter(x => theirs.parents.has(x));
        if ([...mine.real].some(f => theirs.real.has(f)) || shared.length >= 2) kind = 'full';
        else if (shared.length === 1) { kind = 'half'; via = this.person(shared[0]); }
        else {
          // Brought in by a foster link on either side (and never a step one)?
          const pedis = [...mine.other.values(), ...theirs.other.values()];
          kind = pedis.length && !pedis.includes('step') ? 'foster' : 'step';
          // Name the step-parent: the adult in that household who isn't my parent
          const fam = this.family(found.fid);
          const adult = found.by && !mine.parents.has(found.by) ? found.by
            : fam && ([fam.husband, fam.wife].find(x => x && !mine.parents.has(x)) || fam.husband || fam.wife);
          via = adult ? this.person(adult) : null;
        }
        out.push({ person: c, kind, via });
      }
      out.sort((a, b) => Dates.compare(this._bdate(a.person.id), this._bdate(b.person.id)));
      return out;
    }

    // ---------- how two people are related ----------

    /** A person's parents, for working out relationships. With extended, step and foster parents and
     * the other spouses of a parent count too. Each: {id, link: 'blood'|'step'|'foster'|'marriage', through}. */
    _parentLinks(id, extended) {
      const p = this.person(id);
      if (!p) return [];
      const blood = [], other = [];
      for (const fc of p.famc) {
        const f = this.family(fc.fam);
        if (!f) continue;
        const real = Tree.isParentPedi(fc.pedi);
        if (!real && !extended) continue;
        for (const x of [f.husband, f.wife]) if (x) (real ? blood : other).push({ id: x, link: real ? 'blood' : fc.pedi === 'step' ? 'step' : 'foster' }); // a guardian is like a foster parent
      }
      if (extended) for (const b of blood) for (const sf of this.spouseFamilies(b.id)) if (sf.spouse) other.push({ id: sf.spouse.id, link: 'marriage', through: b.id });
      return blood.concat(other);
    }

    /** Every ancestor of a person: Map id -> {gen, prev (the child below), link, through}. Closest first; blood links win ties. */
    _ancestry(pid, extended) {
      const out = new Map([[pid, { gen: 0, prev: null, link: null }]]);
      let frontier = [pid];
      for (let gen = 1; frontier.length; gen++) {
        const found = [];
        for (const id of frontier) for (const e of this._parentLinks(id, extended)) found.push(Object.assign({ prev: id }, e));
        found.sort((a, b) => (a.link !== 'blood') - (b.link !== 'blood'));
        const next = [];
        for (const e of found) {
          if (out.has(e.id)) continue;
          out.set(e.id, { gen, prev: e.prev, link: e.link, through: e.through });
          next.push(e.id);
        }
        frontier = next;
      }
      return out;
    }

    /** The route from a person up to one of their ancestors: [{person, link, through}], person first. */
    _routeUp(anc, top) {
      const ids = [];
      for (let x = top; x != null; x = anc.get(x).prev) ids.unshift(x);
      return ids.map(id => { const a = anc.get(id); return { person: this.person(id), link: a.link, through: a.through ? this.person(a.through) : null }; });
    }

    /** Closest blood (or, with extended, step) relationship between a and b, or null. */
    _kinship(a, b, extended) {
      const ancA = this._ancestry(a, extended), ancB = this._ancestry(b, extended);
      let best = null;
      for (const [id, x] of ancA) {
        const y = ancB.get(id);
        if (!y) continue;
        const score = [x.gen + y.gen, Math.max(x.gen, y.gen)];
        if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { score, gA: x.gen, gB: y.gen, ids: [id] };
        else if (score[0] === best.score[0] && x.gen === best.gA && y.gen === best.gB) best.ids.push(id);
      }
      if (!best) return null;
      const up = this._routeUp(ancA, best.ids[0]);       // a ... ancestor
      const down = this._routeUp(ancB, best.ids[0]).reverse();   // ancestor ... b
      const links = up.slice(1).concat(down.slice(0, -1)).map(x => x.link);
      // up[i+1] is the parent of up[i]; down[i] is the parent of down[i+1]. Each entry's link is how it is a parent of the one below.
      const r = { gA: best.gA, gB: best.gB, ancestors: best.ids.map(id => this.person(id)), up, down };
      if (links.some(l => l === 'step' || l === 'marriage')) r.prefix = 'step';
      else if (links.includes('foster')) r.prefix = 'foster';
      if (!r.prefix && best.gA > 0 && best.gB > 0) {
        // Full if the two children of the common ancestor(s) are in the same family record, or they share a couple
        const ca = up[up.length - 2].person, cb = down[1].person;
        const real = (p) => p.famc.filter(fc => Tree.isParentPedi(fc.pedi)).map(fc => fc.fam);
        const sameFam = real(ca).some(f => real(cb).includes(f));
        const couple = r.ancestors.some(x => r.ancestors.some(y => x !== y && this.spouseFamilies(x.id).some(sf => sf.spouse === y)));
        r.half = !sameFam && !couple;
      }
      // Where the step link is: "Frank Moore is the step-father of Linda Hall"
      if (r.prefix) {
        const steps = [];
        for (let i = 1; i < up.length; i++) if (up[i].link !== 'blood') steps.push({ parent: up[i].person, child: up[i - 1].person, link: up[i].link, through: up[i].through });
        for (let i = 0; i < down.length - 1; i++) if (down[i].link !== 'blood') steps.push({ parent: down[i].person, child: down[i + 1].person, link: down[i].link, through: down[i].through });
        r.steps = steps;
      }
      return r;
    }

    /**
     * How person b is related to person a ("b is a's ___").
     * Returns {kind, term, blood, ...}:
     *  kind 'self' | 'blood' | 'spouse' | 'step' | 'foster' | 'in-law' | 'none'
     *  blood: true only for a real blood (or adoptive) relationship; step, foster and in-law ones are false
     *  term: "step second cousin", "half-brother", "wife's first cousin"...; null when not related
     *  For blood/step/foster: gA, gB, ancestors (the closest common ones), up (a to the ancestor), down
     *  (ancestor to b), half, steps [{parent, child, link, through}]. For in-law: spouse, side ('a' or 'b'), base (the relationship it builds on).
     */
    relationship(a, b) {
      const pa = this.person(a), pb = this.person(b);
      if (!pa || !pb) return { kind: 'none', term: null, blood: false };
      if (a === b) return { kind: 'self', term: 'same person', blood: true };
      const blood = this._kinship(a, b, false);
      if (blood) return Object.assign(blood, { kind: 'blood', blood: true, term: relationshipTerm(blood.gA, blood.gB, pb.sex, blood) });
      const sp = this.spouseFamilies(a).find(sf => sf.spouse && sf.spouse.id === b);
      if (sp) {
        const term = sp.family.notMarried ? 'partner' : pb.sex === 'M' ? 'husband' : pb.sex === 'F' ? 'wife' : 'spouse';
        return { kind: 'spouse', term, blood: false, family: sp.family };
      }
      const step = this._kinship(a, b, true);
      if (step) return Object.assign(step, { kind: step.prefix || 'step', blood: false, term: relationshipTerm(step.gA, step.gB, pb.sex, step) });
      // In-laws: a blood or step relative of a's spouse, or the spouse of a's blood or step relative
      const near = (x, y) => {
        const k = this._kinship(x, y, false) || this._kinship(x, y, true);
        if (k) k.term = relationshipTerm(k.gA, k.gB, this.person(y).sex, k);
        return k;
      };
      const mate = (p) => p.sex === 'M' ? 'husband' : p.sex === 'F' ? 'wife' : 'spouse';
      for (const sf of this.spouseFamilies(a)) {
        if (!sf.spouse) continue;
        const k = near(sf.spouse.id, b);
        if (!k) continue;
        let term;
        if (!k.prefix && k.gA === 1 && k.gB === 0) term = relationshipTerm(1, 0, pb.sex) + '-in-law';
        else if (!k.prefix && k.gA === 1 && k.gB === 1) term = relationshipTerm(1, 1, pb.sex) + '-in-law';
        else term = mate(sf.spouse) + "'s " + k.term;
        return { kind: 'in-law', blood: false, term, spouse: sf.spouse, side: 'a', base: k };
      }
      for (const sf of this.spouseFamilies(b)) {
        if (!sf.spouse) continue;
        const k = near(a, sf.spouse.id);
        if (!k) continue;
        let term;
        if (!k.prefix && k.gA === 1 && k.gB === 1) term = relationshipTerm(1, 1, pb.sex) + '-in-law';
        else if (!k.prefix && k.gA === 0) term = relationshipTerm(0, k.gB, pb.sex) + '-in-law';
        else term = k.term + "'s " + mate(pb);
        return { kind: 'in-law', blood: false, term, spouse: sf.spouse, side: 'b', base: k };
      }
      return { kind: 'none', term: null, blood: false };
    }

    childPedi(childId, fid) {
      const p = this.person(childId);
      const fc = p && p.famc.find(x => x.fam === fid);
      return fc ? (fc.pedi || 'birth') : 'birth';
    }

    /** A child's step/foster links to families where parentId is already the child's birth or adoptive parent,
     * so only the other adult there is new: e.g. the step-father a mother married. Each: {fam, pedi, parent}, parent = that other adult. */
    addedParents(childId, parentId) {
      const pfs = this.parentFamilies(childId);
      const has = (pf) => pf.family.husband === parentId || pf.family.wife === parentId;
      if (!pfs.some(pf => Tree.isParentPedi(pf.pedi) && has(pf))) return [];
      return pfs.filter(pf => !Tree.isParentPedi(pf.pedi) && has(pf)).map(pf => ({ fam: pf.fam, pedi: pf.pedi,
        parent: pf.family.husband === parentId ? pf.mother : pf.father })).filter(x => x.parent);
    }

    /** Sets of parents to list, main set first, without repeating anyone: a step/foster family that shares a parent
     * with a birth or adoptive one is folded into it. As parentFamilies, plus added:[{fam, pedi, parent}]. */
    parentSets(pid) {
      const pfs = this.parentFamilies(pid);
      const folded = new Set();
      // If the main set is itself a step/foster one, it stays a set of its own
      const keep = pfs[0] && pfs[0].fam;
      const sets = pfs.map(pf => {
        const added = [];
        if (Tree.isParentPedi(pf.pedi)) for (const x of [pf.father, pf.mother]) if (x) {
          for (const a of this.addedParents(pid, x.id)) if (a.fam !== keep && !folded.has(a.fam)) { folded.add(a.fam); added.push(a); }
        }
        return Object.assign({}, pf, { added });
      });
      return sets.filter(s => !folded.has(s.fam));
    }

    /** All places used anywhere, with how often. */
    placeUsage() {
      const m = new Map();
      const add = (pl) => { if (pl) m.set(pl, (m.get(pl) || 0) + 1); };
      for (const p of Object.values(this.data.people)) p.events.forEach(e => add(e.place));
      for (const f of Object.values(this.data.families)) f.events.forEach(e => add(e.place));
      return m;
    }

    // ---------- changes & undo ----------
    /** True when the tree differs from the last save (undoing back to the saved state clears it). */
    get dirty() {
      const top = this.undoStack.length ? this.undoStack[this.undoStack.length - 1].id : 0;
      return this._forceDirty || top !== this._savedMark;
    }
    set dirty(v) { this._forceDirty = !!v; if (!v) this._savedMark = this.undoStack.length ? this.undoStack[this.undoStack.length - 1].id : 0; }

    onChange(cb) { this.listeners.push(cb); return () => { this.listeners = this.listeners.filter(x => x !== cb); }; }
    _emit(kind) { this.edits++; for (const cb of this.listeners) { try { cb(kind); } catch (e) { console.error(e); } } }

    /** Run fn as one undoable step. Nested calls join the outer step. */
    change(label, fn) {
      if (this._depth > 0) return fn();
      const before = JSON.stringify(this.data);
      this._depth++;
      let result;
      try {
        result = fn();
      } catch (e) {
        this.data = JSON.parse(before);
        throw e;
      } finally {
        this._depth--;
      }
      if (JSON.stringify(this.data) === before) return result; // nothing changed
      this.undoStack.push({ label, snap: before, id: ++this._seq });
      this._trimUndo();
      this.redoStack = [];
      this.data.meta.modified = nowStamp();
      this._emit('change');
      return result;
    }
    /** Keep at most UNDO_STEPS steps, and drop the oldest once they take more than UNDO_MAX_CHARS of memory
     * (each step is a full copy of the tree, so a very large tree keeps fewer steps). The newest step is always kept. */
    _trimUndo() {
      while (this.undoStack.length > Tree.UNDO_STEPS) this.undoStack.shift();
      let total = this.undoStack.reduce((n, s) => n + s.snap.length, 0);
      while (this.undoStack.length > 1 && total > Tree.UNDO_MAX_CHARS) total -= this.undoStack.shift().snap.length;
    }
    canUndo() { return this.undoStack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }
    undoLabel() { return this.canUndo() ? this.undoStack[this.undoStack.length - 1].label : ''; }
    redoLabel() { return this.canRedo() ? this.redoStack[this.redoStack.length - 1].label : ''; }
    undo() {
      const s = this.undoStack.pop();
      if (!s) return false;
      this.redoStack.push({ label: s.label, snap: JSON.stringify(this.data), id: s.id });
      this.data = JSON.parse(s.snap);
      this._emit('undo');
      return true;
    }
    redo() {
      const s = this.redoStack.pop();
      if (!s) return false;
      this.undoStack.push({ label: s.label, snap: JSON.stringify(this.data), id: s.id });
      this._trimUndo();
      this.data = JSON.parse(s.snap);
      this._emit('redo');
      return true;
    }
    markSaved() { this._forceDirty = false; this.dirty = false; this._emit('saved'); }

    touch(obj) { if (obj) obj.changed = nowStamp(); }

    nextId(prefix) {
      const coll = prefix === 'F' ? this.data.families : prefix === 'M' ? this.data.media : this.data.people;
      let max = 0;
      for (const id of Object.keys(coll)) max = Math.max(max, idNum(id));
      return prefix + (max + 1);
    }

    // ---------- photos ----------
    /** A person's (or family's) photos, main one first: [{ id, rec, link }] */
    photos(owner) {
      if (typeof owner === 'string') owner = this.person(owner) || this.family(owner);
      return ((owner && owner.media) || []).map(link => ({ id: link.id, link, rec: this.data.media[link.id] })).filter(x => x.rec);
    }
    mainPhoto(owner) { return this.photos(owner)[0] || null; }

    /** Link photos to a person. files: [{ file, form, title }]. A file already in the tree is reused. */
    addPhotos(pid, files) {
      const ids = [];
      this.change('Add photo to ' + this.displayName(pid), () => {
        const p = this.person(pid);
        if (!p) return;
        p.media = p.media || [];
        for (const f of files) {
          let rec = Object.values(this.data.media).find(m => m.file === f.file);
          if (!rec) {
            const id = this.nextId('M');
            rec = this.data.media[id] = { id, file: f.file, form: f.form || '', title: f.title || '', changed: nowStamp() };
          }
          if (!p.media.some(l => l.id === rec.id)) p.media.push({ id: rec.id });
          ids.push(rec.id);
        }
        this.touch(p);
      });
      return ids;
    }

    /** Take a photo off a person. The photo itself is forgotten once nobody uses it (the file stays on disk). */
    removePhoto(pid, mid) {
      return this.change('Remove photo', () => {
        const p = this.person(pid);
        if (!p) return;
        p.media = (p.media || []).filter(l => l.id !== mid);
        this.touch(p);
        this._pruneMedia();
      });
    }

    /** Make a photo the person's main photo (it moves to the front). */
    setMainPhoto(pid, mid) {
      return this.change('Set main photo', () => {
        const p = this.person(pid);
        const i = p ? p.media.findIndex(l => l.id === mid) : -1;
        if (i < 0) return;
        p.media.unshift(p.media.splice(i, 1)[0]);
        // Ancestral Quest's own "primary photo" marks would now disagree: the order says it
        for (const l of p.media) if (l.extra) { l.extra = l.extra.filter(x => !/^0 _PRIM\b/.test(x)); if (!l.extra.length) delete l.extra; }
        this.touch(p);
      });
    }

    /** Change a photo's caption or file. */
    updatePhoto(mid, fields) {
      return this.change('Edit photo', () => {
        const m = this.data.media[mid];
        if (!m) return;
        for (const k of ['title', 'file', 'form']) if (k in fields) m[k] = fields[k];
        this.touch(m);
      });
    }

    _pruneMedia() {
      const used = new Set();
      for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) for (const l of o.media || []) used.add(l.id);
      for (const id of Object.keys(this.data.media)) if (!used.has(id)) delete this.data.media[id];
    }

    // ---------- people ----------
    addPerson(fields) {
      return this.change('Add person', () => {
        const id = this.nextId('I');
        const p = Object.assign(blankPerson(id), fields || {}, { id, famc: [], fams: [] });
        if (!p.uid) p.uid = newUid();
        this.data.people[id] = p;
        if (!this.data.meta.homePerson) this.data.meta.homePerson = id;
        return id;
      });
    }

    /** Replace a person's editable fields (names, sex, events, notes...). Links are not touched here. */
    updatePerson(pid, fields) {
      return this.change('Edit ' + this.displayName(pid), () => {
        const p = this.person(pid);
        if (!p) throw new Error('No such person');
        for (const k of ['names', 'sex', 'nicks', 'title', 'events', 'notes', 'private', 'description', 'neverMarried', 'refn', 'fsid', 'tags']) {
          if (k in fields) p[k] = JSON.parse(JSON.stringify(fields[k]));
        }
        this.touch(p);
      });
    }

    deletePerson(pid) {
      return this.change('Delete ' + this.displayName(pid), () => {
        const p = this.person(pid);
        if (!p) return;
        for (const fid of p.fams.slice()) this._unlinkSpouse(fid, pid);
        for (const fc of p.famc.slice()) this._unlinkChild(fc.fam, pid);
        delete this.data.people[pid];
        this._pruneMedia();
        this.data.bookmarks = this.data.bookmarks.filter(b => b !== pid);
        if (this.data.meta.homePerson === pid) this.data.meta.homePerson = this.personIds()[0] || null;
      });
    }

    setHome(pid) {
      return this.change('Set primary individual', () => { if (this.person(pid)) this.data.meta.homePerson = pid; });
    }

    toggleBookmark(pid) {
      return this.change('Bookmark', () => {
        const b = this.data.bookmarks;
        const i = b.indexOf(pid);
        if (i >= 0) b.splice(i, 1); else b.push(pid);
      });
    }

    // ---------- families ----------
    /** Why these people can't be a family, or '' if they can: nobody may end up as their own ancestor.
     * children: [{ id, pedi }]. Step and foster links don't make a parent, so they are always allowed, and a family
     * that already has this problem (from another program's file) can still be edited. */
    familyProblem(fid, parents, children) {
      // Looks up from a person without going through this family, whose own links are the ones being decided
      const isAbove = (top, pid) => {
        const seen = new Set(), todo = [pid];
        while (todo.length) {
          const id = todo.pop();
          if (id === top) return true;
          const p = !seen.has(id) && this.person(id);
          seen.add(id);
          for (const fc of (p && p.famc) || []) {
            const f = fc.fam !== fid && Tree.isParentPedi(fc.pedi) && this.family(fc.fam);
            if (f) todo.push(...[f.husband, f.wife].filter(Boolean));
          }
        }
        return false;
      };
      const loop = (ps, cs) => {
        for (const c of cs) if (Tree.isParentPedi(c.pedi)) for (const p of ps) if (p && isAbove(c.id, p)) return [c.id, p];
        return null;
      };
      const bad = loop(parents, children);
      if (!bad) return '';
      const f = this.family(fid);
      if (f && loop([f.husband, f.wife], f.children.map(id => ({ id, pedi: this.childPedi(id, fid) })))) return '';
      const [child, parent] = bad.map(id => this.displayName(id));
      return bad[0] === bad[1] ? `${child} can't be their own parent.` : `${child} is an ancestor of ${parent}, so they can't also be their child.`;
    }
    _checkFamily(fid, parents, children) {
      const problem = this.familyProblem(fid, parents, children);
      if (problem) throw Object.assign(new Error(problem), { forUser: true });
    }
    _kids(f) { return f.children.map(id => ({ id, pedi: this.childPedi(id, f.id) })); }

    addFamily(husbandId, wifeId) {
      return this.change('Add family', () => {
        const id = this.nextId('F');
        const f = blankFamily(id);
        f.uid = newUid();
        this.data.families[id] = f;
        if (husbandId) this._linkSpouse(id, 'husband', husbandId);
        if (wifeId) this._linkSpouse(id, 'wife', wifeId);
        return id;
      });
    }

    updateFamily(fid, fields) {
      return this.change('Edit family', () => {
        const f = this.family(fid);
        if (!f) throw new Error('No such family');
        for (const k of ['events', 'notes']) if (k in fields) f[k] = JSON.parse(JSON.stringify(fields[k]));
        if ('notMarried' in fields) { if (fields.notMarried) f.notMarried = true; else delete f.notMarried; }
        this.touch(f);
      });
    }

    /** Put a person in a family as husband or wife (replacing whoever was there). */
    setSpouse(fid, role, pid) {
      return this.change('Set spouse', () => {
        const f = this.family(fid);
        if (!f) throw new Error('No such family');
        if (pid) this._checkFamily(fid, [pid], this._kids(f));
        if (f[role]) this._unlinkSpouse(fid, f[role], true);
        if (pid) this._linkSpouse(fid, role, pid);
      });
    }

    /** Set both of a couple at once (either may be null), so the two can also change places. */
    setCouple(fid, husbandId, wifeId) {
      return this.change('Set couple', () => {
        const f = this.family(fid);
        if (!f) throw new Error('No such family');
        if (husbandId && husbandId === wifeId) throw new Error('The two spouses must be different people');
        this._checkFamily(fid, [husbandId, wifeId], this._kids(f));
        this._setCouple(fid, husbandId, wifeId);
      });
    }
    _setCouple(fid, husbandId, wifeId) {
      const f = this.family(fid);
      for (const old of [f.husband, f.wife]) if (old && old !== husbandId && old !== wifeId) this._unlinkSpouse(fid, old, true);
      f.husband = f.wife = null;
      if (husbandId) this._linkSpouse(fid, 'husband', husbandId);
      if (wifeId) this._linkSpouse(fid, 'wife', wifeId);
    }

    /** Everything from the family editor: { events, notes, notMarried, husband, wife, children: [{ id, pedi }] } */
    saveFamily(fid, fields) {
      return this.change('Edit family', () => {
        if (fields.husband && fields.husband === fields.wife) throw new Error('The two spouses must be different people');
        this._checkFamily(fid, [fields.husband, fields.wife], fields.children);
        this.updateFamily(fid, fields);
        const f = this.family(fid);
        const keep = new Set(fields.children.map(k => k.id));
        for (const c of f.children.slice()) if (!keep.has(c)) this._unlinkChild(fid, c, true);
        if (f.husband !== fields.husband || f.wife !== fields.wife) this._setCouple(fid, fields.husband, fields.wife);
        for (const k of fields.children) if (!f.children.includes(k.id) || this.childPedi(k.id, fid) !== k.pedi) this._addChild(fid, k.id, k.pedi);
        f.children = fields.children.map(k => k.id);
      });
    }

    addChild(fid, pid, pedi) {
      return this.change('Add child', () => {
        const f = this.family(fid), c = this.person(pid);
        if (!f || !c) throw new Error('No such family or person');
        this._checkFamily(fid, [f.husband, f.wife], [{ id: pid, pedi }]);
        this._addChild(fid, pid, pedi);
      });
    }
    _addChild(fid, pid, pedi) {
      const f = this.family(fid), c = this.person(pid);
      if (pid === f.husband || pid === f.wife) throw new Error('A person cannot be their own child');
      if (!f.children.includes(pid)) f.children.push(pid);
      let fc = c.famc.find(x => x.fam === fid);
      if (!fc) { fc = { fam: fid }; c.famc.push(fc); }
      if (pedi && pedi !== 'birth') fc.pedi = pedi; else delete fc.pedi;
      this._sortChildren(f);
      this.touch(f); this.touch(c);
    }

    removeChild(fid, pid) {
      return this.change('Remove child from family', () => { this._unlinkChild(fid, pid); });
    }

    moveChild(fid, pid, delta) {
      return this.change('Reorder children', () => {
        const f = this.family(fid);
        const i = f.children.indexOf(pid), j = i + delta;
        if (i < 0 || j < 0 || j >= f.children.length) return;
        f.children.splice(i, 1);
        f.children.splice(j, 0, pid);
        this.touch(f);
      });
    }

    sortChildrenByBirth(fid) {
      return this.change('Sort children by birth', () => {
        const f = this.family(fid);
        f.children.sort((a, b) => Dates.compare(this._bdate(a), this._bdate(b)));
        this.touch(f);
      });
    }

    deleteFamily(fid) {
      return this.change('Delete family', () => {
        const f = this.family(fid);
        if (!f) return;
        for (const c of f.children.slice()) this._unlinkChild(fid, c, true);
        for (const role of ['husband', 'wife']) if (f[role]) this._unlinkSpouse(fid, f[role], true);
        delete this.data.families[fid];
      });
    }

    _bdate(pid) { const b = this.birth(this.person(pid)); return b ? b.date : ''; }

    // Insert a newly added child in birth order if the family was already in birth order
    _sortChildren(f) {
      const ids = f.children.slice(0, -1);
      const inOrder = ids.every((id, i) => i === 0 || Dates.compare(this._bdate(ids[i - 1]), this._bdate(id)) <= 0);
      const last = f.children[f.children.length - 1];
      if (inOrder && this._bdate(last) && Dates.sortKey(this._bdate(last)) != null) {
        f.children.sort((a, b) => {
          const c = Dates.compare(this._bdate(a), this._bdate(b));
          return c !== 0 ? c : ids.indexOf(a) - ids.indexOf(b);
        });
      }
    }

    _linkSpouse(fid, role, pid) {
      const f = this.family(fid), p = this.person(pid);
      if (!f || !p) throw new Error('No such family or person');
      f[role] = pid;
      if (!p.fams.includes(fid)) p.fams.push(fid);
      this.touch(f); this.touch(p);
    }

    _unlinkSpouse(fid, pid, keepEmpty) {
      const f = this.family(fid), p = this.person(pid);
      if (f) {
        if (f.husband === pid) f.husband = null;
        if (f.wife === pid) f.wife = null;
        this.touch(f);
      }
      if (p) { p.fams = p.fams.filter(x => x !== fid); this.touch(p); }
      if (!keepEmpty) this._dropIfEmpty(fid);
    }

    _unlinkChild(fid, pid, keepEmpty) {
      const f = this.family(fid), p = this.person(pid);
      if (f) { f.children = f.children.filter(x => x !== pid); this.touch(f); }
      if (p) { p.famc = p.famc.filter(x => x.fam !== fid); this.touch(p); }
      if (!keepEmpty) this._dropIfEmpty(fid);
    }

    // A family with nobody in it (or one parent and no children and no events) is removed
    _dropIfEmpty(fid) {
      const f = this.family(fid);
      if (!f) return;
      const members = (f.husband ? 1 : 0) + (f.wife ? 1 : 0) + f.children.length;
      if (members === 0 || (members === 1 && !f.children.length && !f.events.length && !f.notes.length)) {
        for (const role of ['husband', 'wife']) {
          const p = this.person(f[role]);
          if (p) p.fams = p.fams.filter(x => x !== fid);
        }
        delete this.data.families[fid];
      }
    }

    // ---------- saving ----------
    /** Consistency check: returns a list of problems with links (empty = all good). */
    checkLinks() {
      const errs = [];
      for (const p of Object.values(this.data.people)) {
        for (const fid of p.fams) {
          const f = this.family(fid);
          if (!f) errs.push(`${p.id} is spouse in missing family ${fid}`);
          else if (f.husband !== p.id && f.wife !== p.id) errs.push(`${p.id} lists ${fid} but is not one of its couple`);
        }
        for (const fc of p.famc) {
          const f = this.family(fc.fam);
          if (!f) errs.push(`${p.id} is child of missing family ${fc.fam}`);
          else if (!f.children.includes(p.id)) errs.push(`${p.id} lists ${fc.fam} as parents but is not one of its children`);
        }
      }
      for (const f of Object.values(this.data.families)) {
        for (const role of ['husband', 'wife']) {
          if (f[role]) {
            const p = this.person(f[role]);
            if (!p) errs.push(`${f.id} ${role} ${f[role]} missing`);
            else if (!p.fams.includes(f.id)) errs.push(`${f.id} ${role} ${p.id} does not list the family`);
          }
        }
        for (const c of f.children) {
          const p = this.person(c);
          if (!p) errs.push(`${f.id} child ${c} missing`);
          else if (!p.famc.some(x => x.fam === f.id)) errs.push(`${f.id} child ${c} does not list the family`);
        }
      }
      return errs;
    }

    /** A tidy copy of the whole tree (fixed key order, empty fields left out), for comparing two trees. */
    snapshot() {
      const d = this.data;
      const people = {};
      for (const id of this.personIds()) people[id] = orderPerson(d.people[id]);
      const families = {};
      for (const id of this.familyIds()) families[id] = orderFamily(d.families[id]);
      return {
        meta: d.meta,
        people, families,
        sources: d.sources, repositories: d.repositories,
        media: Object.fromEntries(Object.keys(d.media).sort(byIdNum).map(id => [id, orderMedia(d.media[id])])),
        places: d.places, todos: d.todos, bookmarks: d.bookmarks,
      };
    }

    // ---------- sharing ----------
    /** A best guess at someone's birth year: their own birth, or worked out from their events or relatives. null if no clue. */
    estimatedBirthYear(p) {
      if (typeof p === 'string') p = this.person(p);
      if (!p) return null;
      const y = (e) => (e && e.date ? Dates.year(e.date) : null) || null;
      const own = y(this.birth(p));
      if (own) return own;
      const guesses = [];
      for (const e of p.events) { const v = y(e); if (v) guesses.push(v - 15); }           // anything they did, at 15 or older
      for (const sf of this.spouseFamilies(p.id)) {
        for (const e of sf.family.events) { const v = y(e); if (v) guesses.push(v - 20); } // married at 20 or older
        for (const c of this.children(sf.fam)) { const v = y(this.birth(c)); if (v) guesses.push(v - 20); }
        const sb = sf.spouse && y(this.birth(sf.spouse)); if (sb) guesses.push(sb);
      }
      if (guesses.length) return Math.min(...guesses);
      for (const pf of this.parentFamilies(p.id)) for (const par of [pf.father, pf.mother]) {
        const v = par && y(this.birth(par)); if (v) guesses.push(v + 20);
      }
      return guesses.length ? Math.max(...guesses) : null;
    }

    /** The one rule for who is alive: 'dead' with a death, burial or cremation recorded, or born (or probably born) 100 or
     * more years ago; 'living' if born since; 'unknown' with no dates to go by, on them or their close family. */
    livingStatus(p, nowYear) {
      if (typeof p === 'string') p = this.person(p);
      if (!p || this.death(p)) return 'dead';
      const b = this.estimatedBirthYear(p);
      return b == null ? 'unknown' : b > (nowYear || new Date().getFullYear()) - 100 ? 'living' : 'dead';
    }
    /** Might this person still be alive? Someone with no dates to go by counts as living, to be safe. */
    isLiving(p, nowYear) { return this.livingStatus(p, nowYear) !== 'dead'; }

    /** A copy of the tree for sharing: living people keep only "Living" + surname, sex and family links;
     * marriages involving them lose their dates, places, notes and photos, and the submitter (whoever made the file) is left out.
     * The original tree is not changed. */
    privatizedCopy(nowYear) {
      const data = JSON.parse(JSON.stringify(this.data));
      const living = new Set(this.personIds().filter(id => this.isLiving(id, nowYear)));
      for (const id of living) {
        const p = data.people[id];
        data.people[id] = Object.assign(blankPerson(id), { uid: p.uid, sex: p.sex, famc: p.famc, fams: p.fams,
          private: p.private, // so "leave out private people" still finds them
          names: [{ type: 'birth', given: 'Living', surname: this.primaryName(p).surname || '', prefix: '', suffix: '' }], changed: '' });
      }
      for (const f of Object.values(data.families)) {
        if (living.has(f.husband) || living.has(f.wife)) Object.assign(f, { events: [], notes: [], media: [], extra: [] });
      }
      dropSubmitter(data);
      data.bookmarks = (data.bookmarks || []).filter(id => !living.has(id));
      const copy = new Tree(data);
      copy._pruneMedia();
      return copy;
    }
  }
  Tree.UNDO_STEPS = 200;
  Tree.UNDO_MAX_CHARS = 100e6; // roughly 100–200 MB of memory

  /** A family as it may be shared when the people in `skip` are left out: a couple's marriage details and
   * notes are about both of them, so they go if either one does. */
  function sharedFamily(f, skip) {
    return skip.has(f.husband) || skip.has(f.wife) ? Object.assign({}, f, { events: [], notes: [], media: [], extra: [], notMarried: false }) : f;
  }

  /** Kept raw lines without those that match, or anything under them. */
  function dropRaw(lines, match) {
    let under = Infinity;
    return (lines || []).filter(l => {
      const level = parseInt(l, 10);
      if (level > under) return false;
      under = match(l) ? level : Infinity;
      return under === Infinity;
    });
  }

  /** Take the submitter's name and address, and every link to them, out of tree data. */
  function dropSubmitter(data) {
    const isSubm = (l) => /^\d+ (@[^@ ]+@ )?SUBM\b/.test(l);
    const ids = new Set((data.meta.gedcomExtra || []).map(l => /^0 (@[^@ ]+@) SUBM\b/.exec(l)).filter(Boolean).map(m => m[1]));
    const match = (l) => { const m = /^\d+ \S+ (@[^@ ]+@)$/.exec(l); return isSubm(l) || !!(m && ids.has(m[1])); };
    const meta = data.meta;
    for (const k of ['headExtra', 'gedcomExtra']) if (meta[k]) { meta[k] = dropRaw(meta[k], match); if (!meta[k].length) delete meta[k]; }
    for (const o of [...Object.values(data.people), ...Object.values(data.families)]) if (o.extra) o.extra = dropRaw(o.extra, match);
  }

  function clean(obj) {
    // Drop empty optional values so snapshots stay tidy
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || v === null || v === '' || v === false) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      out[k] = v;
    }
    return out;
  }
  function orderEvent(e) { return clean({ type: e.type, kind: e.kind, date: e.date, datePhrase: e.datePhrase, dateExtra: e.dateExtra, place: e.place, placeExtra: e.placeExtra, value: e.value, cause: e.cause, note: e.note, citations: e.citations, extra: e.extra }); }
  function orderPerson(p) {
    return clean({
      id: p.id, uid: p.uid, sex: p.sex,
      names: p.names.map(n => clean({ type: n.type, prefix: n.prefix, given: n.given, surname: n.surname, suffix: n.suffix, surnameFirst: n.surnameFirst, extra: n.extra })),
      nicks: p.nicks, title: p.title,
      events: p.events.map(orderEvent), notes: p.notes, media: (p.media || []).map(orderLink),
      description: p.description, neverMarried: p.neverMarried, refn: p.refn, fsid: p.fsid,
      famc: p.famc.map(fc => clean({ fam: fc.fam, pedi: fc.pedi, primary: fc.primary })),
      fams: p.fams, private: p.private, tags: p.tags, extra: p.extra, changed: p.changed,
    });
  }
  function orderFamily(f) {
    return clean({
      id: f.id, uid: f.uid, husband: f.husband, wife: f.wife, children: f.children,
      notMarried: f.notMarried, events: f.events.map(orderEvent), notes: f.notes, media: (f.media || []).map(orderLink), extra: f.extra, changed: f.changed,
    });
  }
  function orderLink(l) { return clean({ id: l.id, extra: l.extra }); }
  function orderMedia(m) { return clean({ id: m.id, file: m.file, form: m.form, title: m.title, medi: m.medi, uid: m.uid, extra: m.extra, changed: m.changed }); }

  // Chinese, Japanese and Korean scripts: names written in them have no space between surname and given name
  const CJK = /[\u1100-\u11FF\u2E80-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\u{20000}-\u{3FFFF}]/u;
  /**
   * One name as text. Western order "Thomas Edward Hartley III"; with surnameFirst "Lam Mei-ling",
   * and "林美玲" (no space) when both parts are written in CJK characters.
   */
  function formatName(n) {
    if (!n) return '';
    const given = (n.given || '').trim(), surname = (n.surname || '').trim();
    let core;
    if (n.surnameFirst) {
      const tight = given && surname && CJK.test(surname.slice(-2)) && CJK.test(given.slice(0, 2));
      core = [surname, given].filter(Boolean).join(tight ? '' : ' ');
    } else core = [given, surname].filter(Boolean).join(' ');
    return [n.prefix, core, n.suffix].map(x => (x || '').trim()).filter(Boolean).join(' ');
  }

  const isCjk = (s) => CJK.test(s || '');

  // ---------- photo files ----------
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', avif: 'image/avif', pdf: 'application/pdf' };
  /** Undo %20 and so on; a name that isn't properly encoded ("50% off.jpg") is used as it is. */
  const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const MediaFiles = {
    /** "image/jpeg" for "x.JPG" ('' if unknown) */
    formFor(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return (m && MIME[m[1].toLowerCase()]) || ''; },
    /** Can the program show it as a picture? */
    viewable(form) { return /^image\/(jpeg|png|gif|webp|bmp|avif)$/.test(form || ''); },
    /** GEDCOM 5.5.1 FORM ("jpg") for a media type */
    ext551(form, file) {
      const fromFile = /\.([a-z0-9]+)$/i.exec(file || '');
      return fromFile ? fromFile[1].toLowerCase() : ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/tiff': 'tif' }[form] || '');
    },
    /** A Windows or relative path (as Ancestral Quest writes it) -> GEDCOM 7 file path (a URL string). */
    fromPath(p) {
      p = (p || '').trim();
      if (!p) return '';
      if (/^([a-z][a-z0-9+.-]+:\/\/|data:)/i.test(p)) return p; // already a URL
      const enc = (s) => s.split('/').map(seg => encodeURIComponent(seg).replace(/%3A/g, ':')).join('/');
      if (/^[a-z]:[\\/]/i.test(p)) return 'file:///' + enc(p.replace(/\\/g, '/'));
      if (/^\\\\/.test(p)) return 'file:' + enc(p.replace(/\\/g, '/'));
      return enc(p.replace(/\\/g, '/'));
    },
    /** GEDCOM 7 file path -> a Windows path; relative ones are joined to baseDir if given. */
    toPath(fp, baseDir) {
      fp = fp || '';
      if (/^file:/i.test(fp)) {
        let s = decode(fp.replace(/^file:/i, ''));
        if (/^\/\/\/[a-z]:/i.test(s)) s = s.slice(3); else if (/^\/[a-z]:/i.test(s)) s = s.slice(1);
        return s.replace(/\//g, '\\');
      }
      if (/^[a-z][a-z0-9+.-]+:/i.test(fp)) return fp;
      const rel = decode(fp).replace(/\//g, '\\');
      return baseDir ? baseDir.replace(/[\\/]+$/, '') + '\\' + rel : rel;
    },
    /** File name part, for showing */
    name(fp) { return /^data:/i.test(fp || '') ? 'Picture' : decode((fp || '').split(/[\\/]/).pop() || ''); },
  };

  // A couple who had children together but never married is marked notMarried on their family
  // (GEDCOM 7: "1 NO MARR" on the FAM). Older files faked this with a marriage whose only detail is
  // the words "not married" (as its date, date phrase or type): liftNotMarried turns those into the flag.
  const NOT_MARRIED_TEXT = /^\s*(not|never|un)[\s-]*married\.?\s*$/i;
  function isNotMarriedMarker(e) {
    if (!e || e.type !== 'MARR') return false;
    const texts = [e.value, e.date, e.datePhrase].filter(Boolean);
    if (!texts.length || !texts.every(x => NOT_MARRIED_TEXT.test(x))) return false;
    return !e.place && !e.note && !e.cause && !e.kind && ![e.extra, e.citations, e.dateExtra, e.placeExtra].some(x => x && x.length);
  }
  function liftNotMarried(f) {
    const keep = f.events.filter(e => !isNotMarriedMarker(e));
    if (keep.length === f.events.length) return false;
    f.events = keep; f.notMarried = true;
    return true;
  }

  const api = { sharedFamily, relationshipTerm, NOT_MARRIED_TEXT, isNotMarriedMarker, liftNotMarried, Tree, orderParents, MediaFiles, formatName, isCjk, NAME_TYPES, EVENT_LABELS, PERSON_EVENT_TYPES, FAMILY_EVENT_TYPES, eventLabel, idNum, nowStamp, newUid, blankPerson, blankFamily };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; Object.assign(root.FT, api); }
})(typeof window !== 'undefined' ? window : globalThis);
