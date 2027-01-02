/* model.js — the family tree in memory, with every change undoable.
 *
 * Data shape (the tree as it is held in memory; files are saved as GEDCOM 7 by gedcom7.js):
 *   people[id]   = { id, uid, sex, names:[{type,given,surname,prefix,suffix,surnameFirst}], nicks:[text], title,
 *                    events:[{type,date,place,value,cause,note, datePhrase,dateExtra,placeExtra}], notes:[text],
 *                    description, neverMarried, living, refn, fsid, tags:[text],
 *                    famc:[{fam,pedi,primary}], fams:[famId], private, extra:[gedcom lines], changed }
 *   name types: birth (the main name), aka, married, phonetic, romanized
 *   living: true if someone said they are still alive; see livingStatus(). (That they have died is a DEAT event, even with nothing in it.)
 *   refn = the "ID #" (GEDCOM REFN), fsid = FamilySearch ID (_FSFTID), description = physical description (DSCR)
 *   families[id] = { id, uid, husband, wife, children:[personId], events:[...], notes:[...], media:[...], extra, changed }
 *   media[id]    = { id, file, form, title, medi, extra, changed }   a photo (or other file)
 *     file: where it is, as a GEDCOM 7 file path: "media/lily.jpg" (beside the tree file) or "file:///C:/..."
 *     form: its media type ("image/jpeg"); medi: what it shows (PHOTO, DOCUMENT...) if known
 *   people[id].media / families[id].media = [{ id, extra }]: links to media records; a person's first is their main photo
 *   sources[id]  = { id, uid, type, title, author, publ, abbr, text, notes:[text], repo, callno, other, quality, media:[{ id }], extra, changed }
 *     type, other (its "Additional Info") and quality ('0' to '3', like a citation's) go back and forth with other programs; authorExtra: a short form of the author
 *     repo: the repository (archive, library, person...) that has it; callno: its reference number there
 *     repoExtra, callExtra: lines from other programs that belong with those two
 *   repositories[id] = { id, name, address, extra, changed }
 *   citations:[{ source, page, refn, date, datePhrase, text, quality, note, media:[{ id }], extra }] on a person, a family, a name or an event:
 *     the evidence for it. quality is GEDCOM's 0 (unreliable) to 3 (primary evidence), or missing if not judged; media: pictures of that one entry
 *   private: true on a person, a family or an event: left out of an export without private people
 *   an event's sortDate: where it goes in the order, when its date doesn't say (sortExtra: what else was with it)
 *   Kept from other programs' GEDCOM 7 files, not shown, and written back:
 *     changeExtra (on any record): notes about its last change; an event's `unsure`: it may not have happened;
 *     resn: ['LOCKED'...] on a person, family or event; famLinks: [{ fam, extra }] notes on being a spouse there; on a famc entry, extra and pediExtra;
 *     a name's pieces: [{ of: 'given' or 'surname', text, extra }], its parts, good while that part of the name is still `text`;
 *     a family's members: [{ id, extra }] wording about someone in it; media's fileExtra and mediExtra;
 *     meta.noteDetails: [{ of, text, extra }], notes with a language, translation or source of their own, or with bold, italics or lists
 *       (a translation to HTML), as their lines. of: the ID of the record they are on. A note is always plain text everywhere else; see noteLines().
 * Child-to-parent relationship type (birth/adopted/...) lives on the child's famc entry.
 */
(function (root) {
  'use strict';
  const Dates = (typeof module !== 'undefined' && module.exports) ? require('./dates.js') : root.FT.Dates;
  const RichText = (typeof module !== 'undefined' && module.exports) ? require('./richtext.js') : root.FT.RichText;
  const Position = (typeof module !== 'undefined' && module.exports) ? require('./position.js') : root.FT.Position;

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

  /** Someone older than this with no death recorded is taken to have died */
  const MAX_AGE = 125;

  // Facts about someone rather than things that happened: with nothing filled in, they say nothing
  const ATTRIBUTES = new Set(['RESI', 'OCCU', 'EDUC', 'RELI', 'TITL', 'CAST', 'IDNO', 'NATI', 'NCHI', 'NMR', 'PROP', 'SSN', 'DSCR']);
  function isBlankAttribute(e) {
    return ATTRIBUTES.has(e.type) && !['value', 'kind', 'date', 'datePhrase', 'place', 'cause', 'note'].some(k => (e[k] || '').trim())
      && !['citations', 'extra', 'dateExtra', 'placeExtra'].some(k => e[k] && e[k].length);
  }
  // What may be dated before or after someone's life: an heirloom from 1875, say
  const GENERAL_FACTS = new Set(['EVEN', 'FACT', 'PROP', 'TITL']);
  /** The date that says where an event goes in the order */
  function sortDate(e) { return e ? (e.sortDate && Dates.sortKey(e.sortDate) != null ? e.sortDate : e.date || '') : ''; }
  /** Text without the control characters and broken symbols that no GEDCOM file may hold */
  function allowedText(s) {
    return s.replace(/[\x0B\x0C\x85]/g, ' ').replace(/[\x00-\x08\x0E-\x1F\x7F-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  }
  /** Do two texts say the same in a box of one line, where a line break shows as a space (or, in older versions, as nothing)? */
  function sameLine(a, b) {
    const flat = (x, gap) => (x || '').replace(/\s*[\r\n]+\s*/g, gap).trim();
    return flat(a, ' ') === flat(b, ' ') || flat(a, '') === flat(b, '');
  }
  /** version: the program's, for the header of the files it writes (set when it starts) */
  const program = { version: '' };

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
      nicks: [], title: '', events: [], notes: [], famc: [], fams: [], media: [], citations: [], private: false, extra: [], changed: nowStamp() };
  }
  function blankFamily(id) {
    return { id, uid: '', husband: null, wife: null, children: [], events: [], notes: [], media: [], citations: [], extra: [], changed: nowStamp() };
  }
  function blankSource(id) {
    return { id, uid: '', type: '', title: '', author: '', publ: '', abbr: '', text: '', notes: [], repo: null, callno: '', other: '', quality: '', media: [], extra: [], changed: nowStamp() };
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
      this._savedJson = '';  // the tree as it was then, once it is different (see savedData)
      this._base = 0;        // id of the last undo step that was dropped to save memory: where undoing everything ends
      this._forceDirty = false;
      this._depth = 0;
      this._lastId = {}; // the highest number each kind of record has had: see nextId
      for (const prefix of 'IFMSR') this._lastId[prefix] = this._highestId(prefix);
      // Nor may a new record get the number of one that is only kept as it was ("0 @S1@ SUBM"), or that lines from the file point at though it isn't there
      const kept = (o) => {
        for (const [k, v] of Object.entries(o)) {
          if (!v || typeof v !== 'object') continue;
          if (!Array.isArray(v) || !/extra$/i.test(k)) { kept(v); continue; }
          for (const l of v) { const m = /^\d+ (?:\S+ )?@([IFMSR])(\d{1,9})@(?: |$)/.exec(l); if (m) this._lastId[m[1]] = Math.max(this._lastId[m[1]], +m[2]); }
        }
      };
      kept(this.data);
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
      out.sources = out.sources || {};
      for (const id of Object.keys(out.sources)) out.sources[id] = Object.assign(blankSource(id), out.sources[id], { id });
      out.repositories = out.repositories || {};
      return out;
    }

    // ---------- reading ----------
    get meta() { return this.data.meta; }
    person(id) { return id ? this.data.people[id] || null : null; }
    family(id) { return id ? this.data.families[id] || null : null; }
    source(id) { return id ? this.data.sources[id] || null : null; }
    repository(id) { return id ? this.data.repositories[id] || null : null; }
    /** Whatever has this ID and can have photos: a person, a family or a source; or one use of a source, given as { ref, index }. */
    owner(id) {
      if (id && id.ref) return ((this.citedPart(id.ref) || {}).citations || [])[id.index] || null;
      return this.person(id) || this.family(id) || this.source(id);
    }
    /** say: how to write a person's name, if not as displayName does */
    ownerName(id, say) {
      if (id && id.ref) return 'this entry';
      const f = this.family(id), name = say || ((x) => this.displayName(x));
      if (f) return [f.husband, f.wife].filter(Boolean).map(name).join(' & ') || 'this family';
      return this.person(id) ? name(id) : this.source(id) ? this.sourceTitle(id) : '';
    }
    personIds() { return Object.keys(this.data.people).sort(byIdNum); }
    familyIds() { return Object.keys(this.data.families).sort(byIdNum); }
    people() { return this.personIds().map(id => this.data.people[id]); }
    get count() { return Object.keys(this.data.people).length; }

    primaryName(p) { return (p && p.names && p.names.find(n => n.type === 'birth')) || (p && p.names && p.names[0]) || { given: '', surname: '' }; }

    /** "Thomas Edward Hartley III" (or "Lam Mei-ling" for a surname-first name). As it is in the tree, for undo labels,
     * searching and exports: the screens use nameText in ui.js, which follows the settings. */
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
      if (d && happened(d)) return 'deceased';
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
      let best = null; // the closest of them: the one with the fewest steps
      const found = (x) => { const steps = x.base.gA + x.base.gB; if (!best || steps < best.steps) best = { steps, x }; };
      const mate = (p) => p.sex === 'M' ? 'husband' : p.sex === 'F' ? 'wife' : 'spouse';
      for (const sf of this.spouseFamilies(a)) {
        if (!sf.spouse) continue;
        const k = near(sf.spouse.id, b);
        if (!k) continue;
        let term;
        if (!k.prefix && k.gA === 1 && k.gB === 0) term = relationshipTerm(1, 0, pb.sex) + '-in-law';
        else if (!k.prefix && k.gA === 1 && k.gB === 1) term = relationshipTerm(1, 1, pb.sex) + '-in-law';
        else term = mate(sf.spouse) + "'s " + k.term;
        found({ kind: 'in-law', blood: false, term, spouse: sf.spouse, side: 'a', base: k });
      }
      for (const sf of this.spouseFamilies(b)) {
        if (!sf.spouse) continue;
        const k = near(a, sf.spouse.id);
        if (!k) continue;
        let term;
        if (!k.prefix && k.gA === 1 && k.gB === 1) term = relationshipTerm(1, 1, pb.sex) + '-in-law';
        else if (!k.prefix && k.gA === 0) term = relationshipTerm(0, k.gB, pb.sex) + '-in-law';
        else term = k.term + "'s " + mate(pb);
        found({ kind: 'in-law', blood: false, term, spouse: sf.spouse, side: 'b', base: k });
      }
      return best ? best.x : { kind: 'none', term: null, blood: false };
    }

    /** Someone's children in one of their families, without those who are their own by another family already and are only a step-child here */
    ownChildren(pid, fid) { return this.children(fid).filter(c => !this.addedParents(c.id, pid).some(a => a.fam === fid)); }

    /** Where each descendant is listed, for a list that goes down a number of generations: where they are nearest to the first person.
     * Relatives of different generations may have married, so someone can be reached by several lines.
     * Returns a Map of ID to { gen, number: '1.2.1', from: 'parent|family' }. */
    descendantPlaces(pid, gens) {
      const places = new Map([[pid, { gen: 1, number: '1', from: '' }]]);
      for (const [id, at] of places) { // (goes on through those added meanwhile)
        if (at.gen >= gens) continue;
        let n = 0;
        for (const sf of this.spouseFamilies(id)) for (const c of this.ownChildren(id, sf.fam)) {
          n++;
          if (!places.has(c.id)) places.set(c.id, { gen: at.gen + 1, number: at.number + '.' + n, from: id + '|' + sf.fam });
        }
      }
      return places;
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
    /** Every event at a place: [{ owner, event }] */
    placeEvents(place) {
      return [...this.personIds(), ...this.familyIds()].flatMap(id => this.owner(id).events.filter(e => e.place === place).map(event => ({ owner: id, event })));
    }
    /** The positions saved for each place: place => { at: [{ lat, lon, uses }], the most used first; without: how many events there have none } */
    placePositions() {
      const out = new Map();
      for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) for (const e of o.events) {
        if (!e.place) continue;
        if (!out.has(e.place)) out.set(e.place, { at: [], without: 0 });
        const x = out.get(e.place), p = Position.read(e.placeExtra), was = p && x.at.find(y => Position.same(y, p));
        if (!p) x.without++; else if (was) was.uses++; else x.at.push({ ...p, uses: 1 });
      }
      for (const x of out.values()) x.at.sort((a, b) => b.uses - a.uses);
      return out;
    }
    /** The one position saved for a place. null if there is none, or several that differ. */
    placePosition(place) {
      const x = this.placePositions().get(place);
      return x && x.at.length === 1 ? { lat: x.at[0].lat, lon: x.at[0].lon } : null;
    }
    /** Save where places are, on every event there. list: [[place, { lat, lon }]], with null to remove a position. missing: only for events that have none.
     * Returns how many events that changed. */
    setPlacePositions(list, missing) {
      const to = new Map(list);
      return this.change(list.length > 1 ? 'Save place positions' : list.length && !list[0][1] ? 'Remove place position' : 'Save place position', () => {
        let n = 0;
        for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) {
          let any = false;
          for (const e of o.events) {
            if (!to.has(e.place)) continue;
            if (missing && Position.has(e.placeExtra)) continue;
            if (Position.same(Position.read(e.placeExtra), to.get(e.place))) continue; // there already, however it is written
            const now = Position.write(e.placeExtra, to.get(e.place)), was = e.placeExtra && e.placeExtra.length ? e.placeExtra : undefined;
            if (JSON.stringify(now) === JSON.stringify(was)) continue;
            if (now) e.placeExtra = now; else delete e.placeExtra;
            any = true; n++;
          }
          if (any) this.touch(o);
        }
        return n;
      });
    }
    /** Write one or more places another way, everywhere they are used. Returns how many events that changed.
     * What else is known about a place there (its position on the map, say) is kept. If only one position is known, the events without one get it. */
    renamePlaces(from, to) {
      to = (to || '').trim();
      const old = new Set([].concat(from).filter(x => x && x !== to));
      if (!to || !old.size) return 0;
      return this.change(old.size > 1 ? 'Rename places' : 'Rename place', () => {
        let n = 0;
        for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) {
          const at = o.events.filter(e => old.has(e.place));
          for (const e of at) e.place = to;
          if (at.length) { n += at.length; this.touch(o); }
        }
        const known = this.placePosition(to);
        if (known) this.setPlacePositions([[to, known]], true);
        return n;
      });
    }

    // ---------- changes & undo ----------
    /** True when the tree differs from the last save (undoing back to the saved state clears it). */
    get dirty() {
      return this._forceDirty || this._topStep() !== this._savedMark;
    }
    set dirty(v) { this._forceDirty = !!v; if (!v) this._savedMark = this._topStep(); }
    /** The tree as it is in the file (or as it was opened, if it has no file yet), for listing the unsaved changes */
    savedData() { return this._topStep() === this._savedMark ? this.data : JSON.parse(this._savedJson); }
    /** The file has this data, whatever is in the tree now. step: the undo step it goes with, if there is one */
    setSaved(json, step) { this._savedMark = step === undefined ? null : step; this._savedJson = json; }
    /** Called with the tree as it is, before going to another step */
    _leaving(json) { if (this._topStep() === this._savedMark) this._savedJson = json; }
    _topStep() { return this.undoStack.length ? this.undoStack[this.undoStack.length - 1].id : this._base; }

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
      this._leaving(before);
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
      const drop = () => { const s = this.undoStack.shift(); this._base = s.id; return s.snap.length; };
      while (this.undoStack.length > Tree.UNDO_STEPS) drop();
      let total = this.undoStack.reduce((n, s) => n + s.snap.length, 0);
      while (this.undoStack.length > 1 && total > Tree.UNDO_MAX_CHARS) total -= drop();
    }
    canUndo() { return this.undoStack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }
    undoLabel() { return this.canUndo() ? this.undoStack[this.undoStack.length - 1].label : ''; }
    redoLabel() { return this.canRedo() ? this.redoStack[this.redoStack.length - 1].label : ''; }
    undo() {
      if (!this.undoStack.length) return false;
      const now = JSON.stringify(this.data);
      this._leaving(now);
      const s = this.undoStack.pop();
      this.redoStack.push({ label: s.label, snap: now, id: s.id });
      this.data = JSON.parse(s.snap);
      this._emit('undo');
      return true;
    }
    redo() {
      const s = this.redoStack.pop();
      if (!s) return false;
      const now = JSON.stringify(this.data);
      this._leaving(now);
      this.undoStack.push({ label: s.label, snap: now, id: s.id });
      this._trimUndo();
      this.data = JSON.parse(s.snap);
      this._emit('redo');
      return true;
    }
    markSaved() { this._forceDirty = false; this.dirty = false; this._emit('saved'); }

    touch(obj) { if (obj) obj.changed = nowStamp(); }
    /** The same for whatever owner(id) gives. A use of a source has no date of its own: the person or family it is on does. */
    _touchOwner(id) { this.touch(this.owner(id && id.ref ? id.ref.owner : id)); }

    /** An ID that no record has had since the tree was opened, even one that is deleted: lines kept from other programs
     * may still point at that one ("ASSO @I3@", its godparent), and must not come to mean someone new. */
    nextId(prefix) {
      const n = Math.max(this._lastId[prefix] || 0, this._highestId(prefix)) + 1;
      this._lastId[prefix] = n;
      return prefix + n;
    }
    _highestId(prefix) {
      const coll = this.data[{ F: 'families', M: 'media', S: 'sources', R: 'repositories' }[prefix] || 'people'];
      let max = 0;
      for (const id of Object.keys(coll)) max = Math.max(max, idNum(id));
      return max;
    }

    // ---------- photos ----------
    /** A person's (or family's) photos, main one first: [{ id, rec, link }] */
    /** The photos, documents, sound and video of a person, family, source or citation: [{ id, link, rec }]. See MediaFiles.kind. */
    photos(owner) {
      if (typeof owner === 'string' || (owner && owner.ref)) owner = this.owner(owner);
      return ((owner && owner.media) || []).map(link => ({ id: link.id, link, rec: this.data.media[link.id] })).filter(x => x.rec);
    }
    /** The first that is a photo */
    mainPhoto(owner) { return this.photos(owner).find(x => MediaFiles.kind(x.rec) === 'photo') || null; }

    /** Link photos or other files to a person (or a family or source). files: [{ file, form, title }]. A file already in the tree is reused. */
    addPhotos(pid, files) {
      const ids = [];
      this.change((files.every(f => MediaFiles.kind(f) === 'photo') ? 'Add photo to ' : 'Add file to ') + this.ownerName(pid), () => {
        const p = this.owner(pid);
        if (!p) return;
        p.media = p.media || [];
        for (const f of files) {
          const id = this._mediaFor(f);
          if (!p.media.some(l => l.id === id)) p.media.push({ id });
          ids.push(id);
        }
        this._touchOwner(pid);
      });
      return ids;
    }
    /** The ID of the photo record for a file, made if there isn't one yet. */
    _mediaFor(f) {
      const was = Object.values(this.data.media).find(m => m.file === f.file);
      if (was) return was.id;
      const id = this.nextId('M');
      this.data.media[id] = { id, file: f.file, form: f.form || '', title: f.title || '', changed: nowStamp() };
      return id;
    }

    /** Take a photo off a person. The photo itself is forgotten once nobody uses it (the file stays on disk). */
    removePhoto(pid, mid) {
      return this.change('Remove ' + this._photoWord(mid), () => {
        const p = this.owner(pid);
        if (!p) return;
        p.media = (p.media || []).filter(l => l.id !== mid);
        if (pid.ref && !p.media.length) delete p.media;
        this._touchOwner(pid);
        this._pruneMedia();
      });
    }

    /** Make a photo the person's main photo (it moves to the front). */
    setMainPhoto(pid, mid) {
      return this.change('Set main photo', () => {
        const p = this.owner(pid);
        const i = p ? p.media.findIndex(l => l.id === mid) : -1;
        if (i < 0) return;
        p.media.unshift(p.media.splice(i, 1)[0]);
        // Other programs' "primary photo" marks would now disagree: the order says it
        for (const l of p.media) if (l.extra) { l.extra = l.extra.filter(x => !/^0 _PRIM\b/.test(x)); if (!l.extra.length) delete l.extra; }
        this.touch(p);
      });
    }

    /** Change a photo's caption or file. */
    updatePhoto(mid, fields) {
      return this.change('Edit ' + this._photoWord(mid), () => {
        const m = this.data.media[mid];
        if (!m) return;
        if ('file' in fields && fields.file !== m.file) delete m.fileExtra; // that was about the old file
        const kind = MediaFiles.kind(m);
        for (const k of ['title', 'file', 'form']) if (k in fields) m[k] = fields[k];
        if (MediaFiles.kind(m) !== kind) { delete m.medi; delete m.mediExtra; }
        this.touch(m);
      });
    }

    _photoWord(mid) { const m = this.data.media[mid]; return m && MediaFiles.kind(m) !== 'photo' ? 'file' : 'photo'; }

    /** What is kept about a record's notes goes when it does, and along when it becomes part of another. */
    _moveNoteDetails(from, to) {
      const meta = this.data.meta, list = meta.noteDetails;
      if (!list || !list.some(x => x.of === from)) return;
      for (const x of list.filter(y => y.of === from)) {
        const same = to && list.find(y => y.of === to && y.text === x.text);
        if (same) same.extra = same.extra.concat(...noteBlocks(x).flatMap(b => b.others).filter(b => !noteBlocks(same).some(y => y.others.some(z => z.join('\n') === b.join('\n')))));
        else if (to) { x.of = to; continue; }
        list.splice(list.indexOf(x), 1);
      }
      if (!list.length) delete meta.noteDetails;
    }
    /** Forget photos nothing uses any more. One that nothing used when its file was opened is kept (see keepUnused), until it has been
     * used and isn't any more. all: a copy for sharing, where those go too. */
    _pruneMedia(all) {
      const details = this.data.meta.noteDetails;
      if (details) {
        const record = (id) => this.data.people[id] || this.data.families[id] || this.data.sources[id], left = details.filter(x => !x.of || (record(x.of) && (!all || textsOn(record(x.of)).has(x.text))));
        if (left.length < details.length) { if (left.length) this.data.meta.noteDetails = left; else delete this.data.meta.noteDetails; }
      }
      const owners = [...Object.values(this.data.people), ...Object.values(this.data.families), ...Object.values(this.data.sources)];
      const used = linkedFrom([this.data.meta.noteDetails], 'OBJE');
      for (const o of owners) for (const id of mediaOn(o)) used.add(id);
      for (const [id, m] of Object.entries(this.data.media)) {
        if (used.has(id)) { if (m.keep) delete m.keep; } else if (all || !m.keep) delete this.data.media[id];
      }
    }

    // ---------- sources ----------
    /* What a citation is attached to is written as a ref: { owner: 'I1' or 'F1', part: 'record' | 'name' | 'event', index }. */

    sourceTitle(s) {
      if (typeof s === 'string') s = this.source(s);
      return (s && (s.title || s.abbr || s.author || (s.text || '').split('\n')[0].slice(0, 80))) || '(source with no title)';
    }
    sources() { return Object.values(this.data.sources).sort((a, b) => this.sourceTitle(a).localeCompare(this.sourceTitle(b)) || byIdNum(a.id, b.id)); }

    /** The person, family, name or event a ref stands for. */
    citedPart(ref) {
      const o = this.person(ref.owner) || this.family(ref.owner);
      if (!o) return null;
      return ref.part === 'event' ? o.events[ref.index] || null : ref.part === 'name' ? (o.names || [])[ref.index] || null : o;
    }
    /** Everything on a person or family that evidence can be given for: [{ ref, label, part }] */
    citableParts(id) {
      const p = this.person(id), f = this.family(id), o = p || f;
      if (!o) return [];
      const out = [{ ref: { owner: id, part: 'record', index: 0 }, label: p ? 'Person (general)' : 'Family (general)', part: o }];
      (o.names || []).forEach((n, i) => out.push({ ref: { owner: id, part: 'name', index: i }, label: i === 0 ? 'Name' : NAME_TYPES[n.type] + ': ' + formatName(n), part: n }));
      o.events.forEach((e, i) => {
        const y = Dates.year(e.date), twin = o.events.filter(x => eventLabel(x) === eventLabel(e)).length > 1;
        out.push({ ref: { owner: id, part: 'event', index: i }, label: eventLabel(e) + (twin && (y || e.value || e.place) ? ' (' + (y ? Dates.yearText(y) : e.value || e.place) + ')' : ''), part: e });
      });
      return out;
    }
    /** Every citation on a person or family: [{ ref, label, index, citation }], where index is its place in that part's list. */
    citations(id) {
      return this.citableParts(id).flatMap(x => (x.part.citations || []).map((citation, index) => ({ ref: x.ref, label: x.label, index, citation })));
    }
    /** Who and what each source is used for: Map source id -> [{ owner, ref, label, index, citation }] */
    sourceUses() {
      const m = new Map();
      for (const id of [...this.personIds(), ...this.familyIds()]) {
        for (const c of this.citations(id)) {
          if (!m.has(c.citation.source)) m.set(c.citation.source, []);
          m.get(c.citation.source).push(Object.assign({ owner: id }, c));
        }
      }
      return m;
    }

    /** pictures (here and in updateCitation): the photos of this one entry, in order, if they are to change: [{ id, extra }] for one
     * already in the tree, or [{ file, form, title }]. */
    addCitation(ref, citation, pictures) {
      return this.change('Add source', () => {
        const part = this.citedPart(ref);
        if (!part || !this.source(citation.source)) return;
        part.citations = (part.citations || []).concat(clean(this._withPictures(citation, pictures)));
        this.touch(this.person(ref.owner) || this.family(ref.owner));
      });
    }
    _withPictures(citation, pictures) {
      if (!pictures) return citation;
      const media = [];
      for (const x of pictures) {
        const link = x.id ? clean({ id: x.id, extra: x.extra }) : { id: this._mediaFor(x) };
        if (this.data.media[link.id] && !media.some(l => l.id === link.id)) media.push(link);
      }
      return Object.assign({}, citation, { media });
    }
    /** Change a citation, and move it if it is now evidence for something else (toRef). */
    updateCitation(ref, index, citation, toRef, pictures) {
      return this.change('Edit source details', () => {
        const from = this.citedPart(ref), to = toRef ? this.citedPart(toRef) : from;
        if (!from || !to || !(from.citations || [])[index]) return;
        citation = this._withPictures(citation, pictures);
        if (from === to) from.citations[index] = clean(citation);
        else { from.citations.splice(index, 1); to.citations = (to.citations || []).concat(clean(citation)); }
        // What else is known about its note goes along
        const list = this.data.meta.noteDetails || [], of = (toRef || ref).owner, more = of !== ref.owner && list.find(x => x.of === ref.owner && x.text === citation.note);
        if (more && !list.some(x => x.of === of && x.text === citation.note)) list.push(Object.assign(JSON.parse(JSON.stringify(more)), { of }));
        for (const r of [ref, toRef || ref]) this.touch(this.person(r.owner) || this.family(r.owner));
        this._pruneMedia();
      });
    }
    /** Use a source for more things, with the same details and pictures. Each copy can then be changed by itself.
     * Returns how many were added: one that is already there, exactly the same, isn't added again. */
    copyCitation(ref, index, refs) {
      return this.change('Copy source', () => {
        const c = ((this.citedPart(ref) || {}).citations || [])[index];
        let n = 0;
        for (const to of c ? refs : []) {
          const part = this.citedPart(to);
          if (!part || this.hasCitation(to, c)) continue;
          part.citations = (part.citations || []).concat(JSON.parse(JSON.stringify(c)));
          this.touch(this.person(to.owner) || this.family(to.owner));
          n++;
        }
        return n;
      });
    }
    /** Is exactly this citation already there? */
    hasCitation(ref, citation) { return ((this.citedPart(ref) || {}).citations || []).some(x => sameContent(x, citation)); }
    removeCitation(ref, index) {
      return this.change('Remove source', () => {
        const part = this.citedPart(ref);
        if (!part || !part.citations) return;
        part.citations.splice(index, 1);
        this.touch(this.person(ref.owner) || this.family(ref.owner));
        this._pruneMedia();
      });
    }

    /** fields: type (what kind of source, e.g. Census), title, author, publ, abbr, text, notes, callno, other, quality, and repoName and repoAddress for where it is kept. */
    addSource(fields) {
      return this.change('Add source', () => {
        const id = this.nextId('S');
        this.data.sources[id] = Object.assign(blankSource(id), { uid: newUid() });
        this._setSource(this.data.sources[id], fields || {});
        return id;
      });
    }
    updateSource(id, fields) {
      return this.change('Edit source', () => { const s = this.source(id); if (s) this._setSource(s, fields); });
    }
    _setSource(s, fields) {
      this.setNoteFormats(fields.noteFormats, s.id);
      if ('author' in fields && fields.author !== s.author) delete s.authorExtra; // it was short for the old one
      if ('title' in fields && s.abbr && s.abbr === s.title) s.abbr = fields.title; // some programs fill in the short title with the title
      for (const k of ['type', 'title', 'author', 'publ', 'abbr', 'text', 'notes', 'callno', 'other', 'quality']) if (k in fields) s[k] = JSON.parse(JSON.stringify(fields[k]));
      if ('repoName' in fields) {
        const name = (fields.repoName || '').trim(), repos = this.data.repositories, was = s.repo;
        let r = null;
        if (name) {
          // (two may have the same name: then it stays with the one it has)
          const called = (x) => !!x && sameLine(x.name, name), had = repos[was], address = fields.repoAddress || '';
          if (fields.repoRename && had) { had.name = name; this.touch(had); }
          r = called(had) ? had : Object.values(repos).find(called);
          // Going to one that is already there, an address that is empty or still the last one's doesn't say what this one's is
          const other = r && r !== had;
          if (!r) { const id = this.nextId('R'); r = repos[id] = { id, name, address: '', extra: [], changed: nowStamp() }; }
          const unsaid = other && (!address.trim() || (had && sameLine(address, had.address)));
          if ('repoAddress' in fields && !unsaid && !sameLine(r.address, address)) { r.address = address; this.touch(r); }
        }
        s.repo = r ? r.id : null;
        if (was !== s.repo) {
          delete s.repoExtra;
          delete s.callExtra;
          this._dropRepository(was);
        }
      }
      this.touch(s);
    }
    /** Forget a repository that no source uses any more, unless it has details from another program that the forms don't show */
    _dropRepository(id) {
      const r = this.repository(id);
      if (r && !(r.extra || []).length && !(r.changeExtra || []).length && !Object.values(this.data.sources).some(s => s.repo === id)) delete this.data.repositories[id];
    }
    /**
     * What two sources say differently, so someone can choose before merging them: [{ key, label, a, b, both }].
     * a, b: what each says, as text; both: the two can be kept together. What only one of them says isn't listed: it is always kept.
     */
    sourceDifferences(idA, idB) {
      const a = this.source(idA), b = this.source(idB), out = [];
      if (!a || !b) return out;
      const add = (key, label, x, y, both) => { if (x && y && x.trim() !== y.trim()) out.push(clean({ key, label, a: x, b: y, both })); };
      const kept = (s) => { const r = this.repository(s.repo); return r ? [r.name, r.address, s.callno && 'Call number: ' + s.callno].filter(Boolean).join('\n') : ''; };
      const short = (s) => (s.abbr !== s.title ? s.abbr : ''); // some programs fill it in with the title
      add('type', 'Type', a.type, b.type);
      add('quality', 'Quality', a.quality, b.quality);
      add('title', 'Title', a.title, b.title);
      add('abbr', 'Short title', short(a), short(b));
      add('author', 'Author', a.author, b.author);
      add('other', 'Other details', a.other, b.other, true);
      add('publ', 'Publisher', a.publ, b.publ);
      if (a.repo && b.repo && !this._sameRepository(a.repo, b.repo)) add('repo', 'Repository', kept(a), kept(b));
      else add('callno', 'Call number', a.callno, b.callno, true);
      add('text', 'Text from the source', a.text, b.text, true);
      return out;
    }
    _sameRepository(idA, idB) {
      const a = this.repository(idA), b = this.repository(idB), same = (x, y) => (x || '').trim() === (y || '').trim();
      return idA === idB || !!a && !!b && same(a.name, b.name) && (same(a.address, b.address) || !a.address || !b.address);
    }
    /**
     * Two sources that are the same become one: everything `drop` was evidence for uses `keep` instead, and `drop` goes.
     * choices: for the keys from sourceDifferences, 'b' to take what `drop` says or 'both'; otherwise `keep` has its way.
     * What only one of them says, and all notes and pictures, are kept.
     */
    mergeSources(keep, drop, choices) {
      return this.change('Merge sources', () => {
        const a = this.source(keep), b = this.source(drop);
        if (!a || !b || a === b) return;
        choices = choices || {};
        this._moveNoteDetails(drop, keep);
        const had = { abbrIsTitle: [a, b].some(s => s.abbr && s.abbr === s.title), abbr: [a, b].map(s => (s.abbr !== s.title ? s.abbr : '')) };
        const pick = (key, x, y) => (!x || !y || x.trim() === y.trim() ? x || y : choices[key] === 'b' ? y : choices[key] === 'both' ? x + (key === 'text' ? '\n\n' : '; ') + y : x);

        // Where it is kept: the call number and anything else about that go with the repository
        const repos = [a.repo, b.repo];
        if (a.repo && b.repo && !this._sameRepository(a.repo, b.repo)) {
          if (choices.repo === 'b') for (const k of ['repo', 'callno', 'repoExtra', 'callExtra']) { if (b[k]) a[k] = b[k]; else delete a[k]; }
          a.callno = a.callno || '';
        } else {
          const callB = !a.callno || choices.callno === 'b';
          if (callB && b.callExtra) a.callExtra = b.callExtra; else if (callB && a.callno && b.callno && a.callno !== b.callno) delete a.callExtra;
          a.callno = pick('callno', a.callno, b.callno);
          if (b.repo && (!a.repo || (!this.repository(a.repo).address && this.repository(b.repo).address))) a.repo = b.repo;
          const more = joinRaw(a.repoExtra, b.repoExtra);
          if (more.length) a.repoExtra = more;
        }

        const authorB = b.author && (!a.author || (a.author.trim() !== b.author.trim() && choices.author === 'b'));
        if (authorB) { if (b.authorExtra) a.authorExtra = b.authorExtra; else delete a.authorExtra; }
        else if (!a.authorExtra && b.authorExtra && b.author.trim() === a.author.trim()) a.authorExtra = b.authorExtra;
        for (const k of ['type', 'quality', 'title', 'author', 'other', 'publ', 'text']) a[k] = pick(k, a[k], b[k]) || '';
        a.abbr = pick('abbr', ...had.abbr) || (had.abbrIsTitle ? a.title : '');
        for (const n of b.notes) if (!a.notes.includes(n)) a.notes.push(n);
        for (const l of b.media || []) if (!(a.media || []).some(x => x.id === l.id)) a.media = (a.media || []).concat(l);
        a.extra = joinRaw(a.extra, b.extra);
        const about = joinRaw(a.changeExtra, b.changeExtra);
        if (about.length) a.changeExtra = about;

        // Everything that used the other one. Two uses that are now exactly the same become one
        for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) {
          for (const x of [o, ...(o.names || []), ...o.events]) {
            if (!(x.citations || []).some(c => c.source === drop)) continue;
            const own = x.citations.filter(c => c.source === keep), list = [];
            for (const c of x.citations) {
              if (c.source === drop) {
                c.source = keep;
                if (own.some(y => sameContent(y, c))) continue;
                own.push(c);
              }
              list.push(c);
            }
            x.citations = list;
            this.touch(o);
          }
        }
        delete this.data.sources[drop];
        relinkRaw(this.data, '@' + drop + '@', '@' + keep + '@');
        for (const r of repos) this._dropRepository(r);
        this._pruneMedia();
        this.touch(a);
      });
    }
    /** Forget a source, and take it off everything it was evidence for. */
    deleteSource(id) {
      return this.change('Delete source', () => {
        if (!this.source(id)) return;
        for (const o of [...Object.values(this.data.people), ...Object.values(this.data.families)]) {
          for (const x of [o, ...(o.names || []), ...o.events]) {
            if (!(x.citations || []).some(c => c.source === id)) continue;
            x.citations = x.citations.filter(c => c.source !== id);
            this.touch(o);
          }
        }
        const { repo } = this.source(id);
        delete this.data.sources[id];
        this._dropRepository(repo);
        unlinkRaw([this.data.people, this.data.families, this.data.media, this.data.meta.noteDetails], (l) => new RegExp('^\\d+ SOUR @' + id + '@').test(l));
        this._pruneMedia();
      });
    }

    // ---------- notes with bold, italics and lists (see richtext.js) ----------
    /** A note as lines with their formatting, or null if it is only text. of: the ID of the person, family or source it is on */
    noteLines(text, of) {
      const found = text ? (this.data.meta.noteDetails || []).filter(x => x.text === text && (!of || !x.of || x.of === of)) : [];
      return found.reduce((lines, kept) => lines || this._noteLines(kept), null);
    }
    _noteLines(kept) {
      const lines = noteBlocks(kept).flatMap(({ value, html }) => {
        const formatted = html && RichText.fromHtml(html, false, true);
        // (another program may have changed the note and left the HTML as it was: then the note is right)
        const same = (lines) => RichText.sameWords(RichText.toText(lines), value); // (the plain words needn't have the addresses of its links)
        return formatted && (same(formatted) || same(RichText.fromHtml(html))) ? formatted : RichText.fromText(value);
      });
      return RichText.isPlain(lines) ? null : lines;
    }
    /** Remember how notes that were just typed look. formats: { text: HTML, or '' for one that is only text }.
     * Instead of the HTML it can be { html, was }, where `was` is the text the note had before (or a list, if it was several notes):
     * then its language and sources go on with the new text. of: the ID of the person, family or source they are on:
     * somebody else's note with the same words is another note. */
    setNoteFormats(formats, of) {
      return this.change('Edit note', () => {
        for (const [text, x] of Object.entries(formats || {})) {
          const { html, was } = x && typeof x === 'object' ? { html: x.html || '', was: [].concat(x.was || []) } : { html: x, was: [text] };
          const list = this.data.meta.noteDetails || [], own = (x) => !of || !x.of || x.of === of, at = list.findIndex(x => x.text === text && own(x)), blocks = at < 0 ? [] : noteBlocks(list[at]);
          const others = [], add = (more) => { for (const x of more) if (!others.some(y => y.join('\n') === x.join('\n') || (x[0].startsWith('1 LANG ') && y[0].startsWith('1 LANG ')))) others.push(x); };
          add(blocks.flatMap(b => b.others));
          // (copied, not moved: another note may still have the old text. A translation of the old text is out of date)
          const before = others.length;
          add(was.filter(w => w !== text).flatMap(w => list.filter(x => x.text === w && own(x))).flatMap(noteBlocks).flatMap(b => b.others).filter(x => !/^1 (TRAN|MIME)\b/.test(x[0])));
          if (at >= 0 && !html && !was.includes(text)) {
            // Another note that says the same is there already: typing this one without formatting doesn't change how that looks
            if (others.length > before) list[at].extra = list[at].extra.concat(...others.slice(before));
            continue;
          }
          if (!html && others.length === before && !blocks.some(b => b.html)) continue;
          const extra = [...text.split('\n').map((l, i) => (i ? '1 CONT ' : '0 NOTE ') + (l.startsWith('@') ? '@' + l : l)), ...others.flat(), ...(html ? ['1 TRAN ' + html, '2 MIME text/html'] : [])];
          const whose = of || (at >= 0 && list[at].of);
          if (at >= 0) list.splice(at, 1);
          if (html || others.length) list.push(clean({ of: whose, text, extra }));
          list.sort((a, b) => (a.text < b.text ? -1 : 1));
          if (list.length) this.data.meta.noteDetails = list; else delete this.data.meta.noteDetails;
        }
      });
    }

    // ---------- people ----------
    /** (noteFormats, here and wherever else fields are given: see setNoteFormats) */
    addPerson({ noteFormats, ...fields } = {}) {
      return this.change('Add person', () => {
        const id = this.nextId('I');
        this.setNoteFormats(noteFormats, id);
        const p = Object.assign(blankPerson(id), fields, { id, famc: [], fams: [] });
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
        for (const k of ['names', 'sex', 'nicks', 'title', 'events', 'notes', 'private', 'description', 'neverMarried', 'living', 'refn', 'fsid', 'tags']) {
          if (k in fields) p[k] = JSON.parse(JSON.stringify(fields[k]));
        }
        this.setNoteFormats(fields.noteFormats, pid);
        this.touch(p);
        this._pruneMedia(); // an event may have gone, with the pictures of its sources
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
    /** Is `top` this person, or an ancestor of theirs? With fid, looks up without going through that family (whose own links are being decided). */
    isAbove(top, pid, fid) {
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
    }
    /** Why these people can't be a family, or '' if they can: nobody may end up as their own ancestor.
     * children: [{ id, pedi }]. Step and foster links don't make a parent, so they are always allowed, and a family
     * that already has this problem (from another program's file) can still be edited. */
    familyProblem(fid, parents, children) {
      const loop = (ps, cs) => {
        for (const c of cs) if (Tree.isParentPedi(c.pedi)) for (const p of ps) if (p && this.isAbove(c.id, p, fid)) return [c.id, p];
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
        this.setNoteFormats(fields.noteFormats, fid);
        if ('private' in fields) { if (fields.private) f.private = true; else delete f.private; }
        if ('notMarried' in fields) { if (fields.notMarried) f.notMarried = true; else delete f.notMarried; }
        this.touch(f);
        this._pruneMedia();
      });
    }

    /** Put a person in a family as husband or wife (replacing whoever was there). */
    setSpouse(fid, role, pid) {
      return this.change('Set spouse', () => {
        const f = this.family(fid);
        if (!f) throw new Error('No such family');
        if (pid && f[role === 'husband' ? 'wife' : 'husband'] === pid) throw Object.assign(new Error(`${this.displayName(pid)} is already in this family.`), { forUser: true });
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

    /** Everything from the family editor: { events, notes, notMarried, private, husband, wife, children: [{ id, pedi }] } */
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
      if ((pedi || 'birth') !== (fc.pedi || 'birth')) delete fc.pediExtra;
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
        this._pruneMedia();
      });
    }

    _bdate(pid) { return sortDate(this.birth(this.person(pid))); }

    // Insert a newly added child in birth order if the family was already in birth order
    _sortChildren(f) {
      const ids = f.children.slice(0, -1);
      const inOrder = ids.every((id, i) => i === 0 || Dates.compare(this._bdate(ids[i - 1]), this._bdate(id)) <= 0);
      const last = f.children[f.children.length - 1];
      if (inOrder && this._bdate(last) && Dates.sortKey(this._bdate(last)) != null) {
        f.children.sort((a, b) => Dates.compare(this._bdate(a), this._bdate(b))); // with the same date (twins), the new one stays last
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

    // A family with nobody in it (or one parent and no children, events, notes, photos or sources) is removed
    _dropIfEmpty(fid) {
      const f = this.family(fid);
      if (!f) return;
      if (f.extra.length) return; // it still says who else was in it, or has details from another program
      const members = (f.husband ? 1 : 0) + (f.wife ? 1 : 0) + f.children.length;
      if (members === 0 || (members === 1 && !f.children.length && ![f.events, f.notes, f.media, f.citations].some(x => x && x.length))) {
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
        sources: Object.fromEntries(Object.keys(d.sources).sort(byIdNum).map(id => [id, clean(d.sources[id])])),
        repositories: Object.fromEntries(Object.keys(d.repositories).sort(byIdNum).map(id => [id, clean(d.repositories[id])])),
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

    /** The latest year someone can have been born, for deciding whether they may be alive: by their own birth date, or else by what
     * they did and who their birth relatives are. null if nothing says; Infinity if they were born "after" a date and nothing says more.
     * (A year under 100 is no birth year: it was typed with two digits.) */
    latestBirthYear(p) {
      const last = (e) => { // the last year a date can be in
        const d = e && e.date ? Dates.parse(e.date) : null, year = d && d.year;
        if (year == null || (year > 0 && year < 100)) return null;
        if (d.qual === 'AFT' || (d.kind === 'period' && !d.d2)) return Infinity;
        const s = Dates.span(e.date);
        return s && isFinite(s[1]) ? Dates.yearOf(s[1]) : year;
      };
      const own = last(this.birth(p));
      if (own != null && own < Infinity) return own;
      const limits = [], add = (year, years) => { if (year != null) limits.push(year + years); };
      for (const e of p.events) if (!GENERAL_FACTS.has(e.type) && !['BIRT', 'CHR', 'BAPM'].includes(e.type)) add(last(e), 0);
      for (const sf of this.spouseFamilies(p.id)) {
        for (const e of sf.family.events) if (!GENERAL_FACTS.has(e.type)) add(last(e), -14);
        for (const c of this.children(sf.fam)) if (this.childPedi(c.id, sf.fam) === 'birth') add(last(this.birth(c)), -13);
        if (sf.spouse) add(last(this.birth(sf.spouse)), 40);
      }
      for (const pf of this.parentFamilies(p.id)) if (pf.pedi === 'birth') for (const x of [pf.father, pf.mother]) if (x) add(last(this.birth(x)), x.sex === 'F' ? 50 : 70);
      const known = Math.min(...limits);
      return known < Infinity ? known : own != null || limits.length ? Infinity : null;
    }

    /** Is a death, burial or cremation recorded? */
    hasDied(p) { return p.events.some(e => ['DEAT', 'BURI', 'CREM'].includes(e.type) && happened(e)); }
    /** The one rule for who is alive: 'dead' with a death, burial or cremation recorded, or born more than MAX_AGE years ago;
     * then 'living' if someone said so; then by the latest they can have been born; 'unknown' with no dates to go by, on them or
     * their close family. */
    livingStatus(p, nowYear) {
      if (typeof p === 'string') p = this.person(p);
      if (!p || this.hasDied(p)) return 'dead';
      const oldest = (nowYear || new Date().getFullYear()) - MAX_AGE, b = this.latestBirthYear(p), birth = this.birth(p);
      if (p.living && !(b < oldest && birth && this.latestBirthYear({ id: '', events: [birth] }) < oldest)) return 'living'; // (that counts for more than a guess, but not than their own birth date)
      return b == null ? 'unknown' : b < oldest ? 'dead' : 'living';
    }

    /** Births, marriages and deaths on this day (a Date) in any year, oldest first: [{ type, year, people }].
     * Those on 29 February are included on the 28th if there is no 29th this year. */
    onThisDay(now) {
      const year = now.getFullYear(), month = now.getMonth() + 1, day = now.getDate(), leap = new Date(year, 1, 29).getMonth() === 1, out = [];
      const add = (owner, type, people) => {
        const e = this.event(owner, type), d = e && Dates.monthDay(e.date);
        if (!d || d.month !== month || (d.day !== day && !(month === 2 && day === 28 && d.day === 29 && !leap)) || d.year > year) return;
        out.push({ type, year: d.year, people });
      };
      for (const p of this.people()) { add(p, 'BIRT', [p]); add(p, 'DEAT', [p]); }
      for (const id of this.familyIds()) {
        const f = this.family(id), people = [f.husband, f.wife].map(x => this.person(x)).filter(Boolean);
        if (people.length) add(f, 'MARR', people);
      }
      return out.sort((a, b) => (a.year === null) - (b.year === null) || a.year - b.year);
    }

    /** Might this person still be alive? Someone with no dates to go by counts as living, to be safe. */
    isLiving(p, nowYear) { return this.livingStatus(p, nowYear) !== 'dead'; }

    /** A copy of the tree for sharing: living people keep only "Living" + surname, sex and family links;
     * marriages involving them lose their dates, places, notes and photos. Photos they are in are left out, whoever else is in them,
     * and so are the submitter (whoever made the file) and what the file's header says about it.
     * keepNames: they keep their main name too. The original tree is not changed. */
    privatizedCopy(nowYear, keepNames) {
      const data = JSON.parse(JSON.stringify(this.data));
      const living = new Set(this.personIds().filter(id => this.isLiving(id, nowYear))), theirs = (f) => !!f && (living.has(f.husband) || living.has(f.wife));
      for (const id of living) {
        const p = data.people[id], { given, surname, prefix, suffix, surnameFirst } = this.primaryName(p);
        data.people[id] = Object.assign(blankPerson(id), { uid: p.uid, sex: p.sex, famc: p.famc.map(fc => clean({ fam: fc.fam, pedi: fc.pedi === 'step' ? 'step' : '', primary: fc.primary })), fams: p.fams,
          private: p.private, // so "leave out private people" still finds them
          names: [keepNames ? clean({ type: 'birth', given: given || '', surname: surname || '', prefix, suffix, surnameFirst }) : { type: 'birth', given: 'Living', surname: surname || '', prefix: '', suffix: '' }], changed: '' });
      }
      for (const f of Object.values(data.families)) {
        if (theirs(f)) Object.assign(f, { events: [], notes: [], media: [], citations: [], extra: [], members: [], changeExtra: [], notMarried: false, changed: '' });
        if (f.members) f.members = f.members.filter(x => !living.has(x.id));
      }
      // What was kept about someone who has died can be about the living too: an association with them, a note on a marriage to them,
      // or how they came to be their child
      // (someone who is only named, with no dates, counts as living too)
      unlinkRaw([data.people, data.families, data.media, data.meta], (l) => linksTo(l, living) || ONLY_NAMED.test(l));
      const couples = new Set(Object.values(data.families).filter(theirs).map(f => f.id));
      for (const p of Object.values(data.people)) {
        if (p.famLinks) p.famLinks = p.famLinks.filter(x => data.families[x.fam] && !theirs(data.families[x.fam]));
        plainChild(p, couples);
      }
      // A photo of someone living goes, even if somebody who has died is in it, or a source has it too: its caption may name them both
      const photos = new Set([...[...living].map(id => this.person(id)), ...Object.values(this.data.families).filter(theirs)].flatMap(mediaOn));
      if (photos.size) {
        for (const o of [...Object.values(data.people), ...Object.values(data.families), ...Object.values(data.sources)]) for (const x of [o, ...citationsOn(o)]) if (x.media) x.media = x.media.filter(l => !photos.has(l.id));
        unlinkRaw([data.people, data.families, data.sources], (l) => /^\d+ OBJE /.test(l) && linksTo(l, photos));
      }
      const dropUnused = () => dropSources(data, sourcesOnlyFor(this.data, [...Object.values(data.people), ...Object.values(data.families)], data));
      dropUnused(); // (first, as other programs' records that a source points at stay with it)
      dropSubmitter(data);
      dropHeader(data);
      dropUnused(); // those that only the submitter or the header used
      data.bookmarks = (data.bookmarks || []).filter(id => !living.has(id));
      if (living.has(data.meta.homePerson)) data.meta.homePerson = null;
      const copy = new Tree(data);
      copy._pruneMedia(true);
      return copy;
    }

    /** The tree without the families, events and photos marked private (people marked private are left out by the exports
     * themselves). Sources that were only about those go too. The original tree is not changed. */
    withoutPrivateParts() {
      const hidden = (m) => (m.extra || []).some(l => /^0 RESN .*(CONFIDENTIAL|PRIVACY)/i.test(l));
      const hiddenLine = (l) => /^1 RESN .*(CONFIDENTIAL|PRIVACY)/i.test(l); // on something kept from another program, like a description
      const owners = [...Object.values(this.data.people), ...Object.values(this.data.families)];
      if (!Object.values(this.data.families).some(f => f.private) && !Object.values(this.data.media).some(hidden) && !owners.some(o => o.events.some(e => e.private) || (o.extra || []).some(hiddenLine))) return this;
      const data = JSON.parse(JSON.stringify(this.data));
      for (const f of Object.values(data.families)) if (f.private) delete data.families[f.id];
      for (const p of Object.values(data.people)) {
        p.fams = p.fams.filter(id => data.families[id]);
        p.famc = p.famc.filter(fc => data.families[fc.fam]);
        orderParents(p);
      }
      for (const m of Object.values(data.media)) if (hidden(m)) delete data.media[m.id];
      const left = [...Object.values(data.people), ...Object.values(data.families)];
      for (const o of left) {
        o.events = o.events.filter(e => !e.private);
        if ((o.extra || []).some(hiddenLine)) o.extra = rawBlocks(o.extra, 0).filter(b => !b.some(hiddenLine)).flat();
        if (o.famLinks) o.famLinks = o.famLinks.filter(x => data.families[x.fam]);
      }
      const gone = new Set([...Object.keys(this.data.families).filter(id => !data.families[id]), ...Object.keys(this.data.media).filter(id => !data.media[id])]);
      if (gone.size) unlinkRaw([data.people, data.families, data.sources], (l) => linksTo(l, gone));
      for (const o of [...left, ...Object.values(data.sources)]) o.media = (o.media || []).filter(l => data.media[l.id]);
      dropSources(data, sourcesOnlyFor(this.data, left, data));
      const copy = new Tree(data);
      copy._pruneMedia(true);
      return copy;
    }
  }
  Tree.UNDO_STEPS = 200;
  Tree.UNDO_MAX_CHARS = 100e6; // roughly 100–200 MB of memory

  // A partner or child known only by name, with no record of their own ("0 WIFE @VOID@" and "1 PHRASE Jane" in a family's extra)
  const NAMED_ONLY = /^0 (HUSB|WIFE|CHIL) @VOID@$/;
  // The same, and anyone else who is only named: a witness or a friend ("2 ASSO @VOID@" on an event)
  const ONLY_NAMED = /^(0 (HUSB|WIFE|CHIL)|\d+ ASSO) @VOID@$/;
  /** A family's extra lines, with those of its members known only by name for whom asNote(tag) is true taken out and
   * put in words instead. Returns { extra, notes }. */
  function namedOnly(f, asNote) {
    const extra = [], notes = [];
    let out = false;
    for (const l of f.extra || []) {
      if (/^0 /.test(l)) { const m = NAMED_ONLY.exec(l); out = !!m && asNote(m[1]); if (out) notes.push({ HUSB: 'Husband', WIFE: 'Wife', CHIL: 'Child' }[m[1]] + ': '); }
      if (!out) { extra.push(l); continue; }
      const m = /^(1 PHRASE|2 CONT)(?: (.*))?$/s.exec(l);
      if (m) notes[notes.length - 1] += (m[1] === '2 CONT' ? '\n' : '') + (m[2] || '');
    }
    return { extra, notes };
  }
  // Ways of writing how a name sounds, or of writing it in Latin letters, as programs name them in their files
  const SOUNDS = Object.assign(Object.create(null), { hiragana: 'phonetic', katakana: 'phonetic', kana: 'phonetic', furigana: 'phonetic', hangul: 'phonetic', bopomofo: 'phonetic', zhuyin: 'phonetic',
    pinyin: 'romanized', romaji: 'romanized', wadegiles: 'romanized', 'wade-giles': 'romanized', jyutping: 'romanized' });
  const soundOf = (word) => SOUNDS[(word || '').trim().toLowerCase()] || null;
  /** What another program's file called a name ("maiden"), for as long as it still agrees with the type chosen here.
   * Returns { type: those lines, or null; rest: what else is kept about the name } */
  function keptNameType(n) {
    const isType = (l) => /^0 TYPE\b/.test(l), rest = dropRaw(n.extra, isType), block = rawBlocks(n.extra, 0).find(b => isType(b[0]));
    if (!block) return { type: null, rest };
    const word = block[0].slice(7).trim(), means = ({ AKA: 'aka', MARRIED: 'married' })[word.toUpperCase()] || soundOf(word) || 'aka', sound = n.type === 'phonetic' || n.type === 'romanized';
    return { type: sound ? (/^(AKA|MARRIED|BIRTH|MAIDEN|IMMIGRANT|PROFESSIONAL|OTHER)$/i.test(word) ? null : block) : means === n.type || n.type === 'birth' ? block : null, rest };
  }
  /** Did an event happen? One marked unsure (see gedcom7.js) did once it has a date or place. */
  function happened(e) { return !e.unsure || !!(e.date || e.datePhrase || e.place); }

  /** A family as it may be shared when the people in `skip` are left out: a couple's marriage details and
   * notes are about both of them, so they go if either one does. */
  function sharedFamily(f, skip) {
    return skip.has(f.husband) || skip.has(f.wife) ? Object.assign({}, f, { events: [], notes: [], media: [], citations: [], extra: [], members: [], changeExtra: [], notMarried: false }) : f;
  }

  /** Leave only the plain link of a person to these families they are a child in (fams: a Set of IDs). Any words on how they came to be one,
   * also with an adoption, can be about the parents. */
  function plainChild(p, fams) {
    for (const e of p.events) if (e.extra) e.extra = withoutUnder(e.extra, (l) => /^\d+ FAMC /.test(l) && linksTo(l, fams));
    p.famc = p.famc.map(fc => (fams.has(fc.fam) ? clean({ fam: fc.fam, pedi: ['adopted', 'foster', 'step', 'sealing'].includes(fc.pedi) ? fc.pedi : '', primary: fc.primary }) : fc));
  }

  /** IDs that lines kept from other programs point at, e.g. every "SOUR @S1@" anywhere in these records. */
  function linkedFrom(records, tag) {
    return new Set([...JSON.stringify(records).matchAll(new RegExp('\\b' + tag + ' @([^@ ]+)@', 'g'))].map(m => m[1]));
  }
  /** Sources used as evidence for these people and families, for the notes on them (details: meta.noteDetails) or for their photos (media: the tree's). */
  function citedSources(owners, details, media) {
    const ids = linkedFrom(owners, 'SOUR');
    if (details && details.length) {
      const texts = new Map(owners.map(o => [o.id, textsOn(o)])), any = [...texts.values()];
      for (const id of linkedFrom(details.filter(n => (n.of ? texts.has(n.of) && texts.get(n.of).has(n.text) : any.some(x => x.has(n.text)))), 'SOUR')) ids.add(id);
    }
    for (const o of owners) for (const c of citationsOn(o)) ids.add(c.source);
    for (const id of linkedFrom(owners.flatMap(mediaOn).map(id => media[id]).filter(Boolean), 'SOUR')) ids.add(id);
    return ids;
  }
  /** Every text on a record, its events and its citations, among them its notes */
  function textsOn(o) {
    const texts = new Set(), walk = (x) => { if (typeof x === 'string') texts.add(x); else if (x && typeof x === 'object') Object.values(x).forEach(walk); };
    walk(o);
    return texts;
  }
  /** Mark the photos in a file just opened that nothing in it uses, so that they stay (see _pruneMedia) */
  function keepUnused(data) {
    const used = new Set([...Object.values(data.people), ...Object.values(data.families), ...Object.values(data.sources)].flatMap(mediaOn).concat([...linkedFrom([data.meta.noteDetails], 'OBJE')]));
    for (const m of Object.values(data.media)) if (!used.has(m.id)) m.keep = true;
  }
  /** Every photo a person, family or source uses, itself or in a citation: their ids */
  function mediaOn(o) { return [...linkedFrom(o, 'OBJE'), ...[o, ...citationsOn(o)].flatMap(x => (x.media || []).map(l => l.id))]; }
  /** Every citation on a person or family, their names and their events. */
  function citationsOn(o) { return [o, ...(o.names || []), ...(o.events || [])].flatMap(x => x.citations || []); }
  /** Do two citations (or anything else that is plain data) say the same, whatever order it is in? */
  function sameContent(a, b) {
    const tidy = (x) => (Array.isArray(x) ? x.map(tidy) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(clean(x)).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, tidy(v)])) : x);
    return JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));
  }
  /** Sources that are only evidence for people or families left out of `kept`: they would give those people away
   * (a birth certificate's title, say). left: the tree they are in, if something has been taken out of more than them. A source nobody uses isn't one of them. */
  function sourcesOnlyFor(data, kept, left) {
    const details = data.meta && data.meta.noteDetails, still = reached(kept, left || data);
    const all = reached([...Object.values(data.people), ...Object.values(data.families)], data);
    /** The sources these records use, those that the notes on such a source (or on where it is) use, and so on. tree: where those are */
    function reached(owners, tree) {
      const found = new Set(), next = (records, more) => {
        const ids = [...citedSources(records, details, tree.media), ...linkedFrom(more, 'SOUR')].filter(id => tree.sources[id] && !found.has(id));
        for (const id of ids) found.add(id);
        const sources = [...new Set(ids)].map(id => tree.sources[id]);
        if (sources.length) next(sources, [...linkedFrom(sources, 'REPO'), ...sources.map(s => s.repo)].map(id => tree.repositories[id]).filter(Boolean));
      };
      next(owners, [tree.meta.headExtra || [], tree.meta.gedcomExtra || []]);
      return found;
    }
    return new Set([...all, ...linkedFrom(Object.values(data.media), 'SOUR')].filter(id => !still.has(id)));
  }
  /** Take sources out of tree data, with any repository that only they were in. */
  function dropSources(data, ids) {
    const kept = (sources) => new Set([...sources.map(s => s.repo).filter(Boolean), ...linkedFrom(sources, 'REPO')]); // (a second one is in what was kept from another program)
    const repos = kept([...ids].map(id => data.sources[id]).filter(Boolean));
    for (const id of ids) delete data.sources[id];
    const still = kept(Object.values(data.sources));
    for (const r of repos) if (!still.has(r)) delete data.repositories[r];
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

  /** Kept raw lines without what is under those that match. */
  function withoutUnder(lines, match) {
    let over = Infinity;
    return lines.filter(l => {
      const level = parseInt(l, 10);
      if (level > over) return false;
      over = match(l) ? level : Infinity;
      return true;
    });
  }

  /** Is this line a link to one of these records? ids: a Set of 'I2', 'F1'... */
  function linksTo(line, ids) { const m = /^\d+ [^@\s]+ @([^@ ]+)@$/.exec(line); return !!m && ids.has(m[1]); }
  /** Lines without the links (an association, say) to records that were left out, or anything under them. */
  function dropLinksTo(lines, ids) { return dropRaw(lines, (l) => linksTo(l, ids)); }

  /** Kept raw lines as blocks: each line at this level with everything under it. */
  function rawBlocks(lines, level) {
    const out = [];
    for (const l of lines || []) { if (parseInt(l, 10) <= level || !out.length) out.push([]); out[out.length - 1].push(l); }
    return out;
  }
  /** What is kept about a note (see meta.noteDetails): [{ value, html, others }] for each of the notes it was made from.
   * html: its translation to HTML, or ''; others: the rest that is under it, as blocks of lines */
  function noteBlocks(kept) {
    const value = (block, level) => {
      const own = [];
      for (const l of block) { const m = /^(\d+) (\S+)(?: (.*))?$/s.exec(l); if (own.length && (+m[1] !== level + 1 || m[2] !== 'CONT')) break; own.push((m[3] || '').replace(/^@@/, '@')); }
      return { text: own.join('\n'), rest: block.slice(own.length) };
    };
    return rawBlocks(kept.extra, 0).map(block => {
      const { text, rest } = value(block, 0), under = rawBlocks(rest, 1);
      const isHtml = (x) => /^1 TRAN\b/.test(x[0]) && x.some(l => /^2 MIME text\/html\s*$/i.test(l)) && !x.some(l => /^2 LANG\b/.test(l)), found = under.find(isHtml);
      return { value: text, html: found ? value(found, 1).text : '', others: under.filter(x => x !== found) };
    });
  }
  /** The kept lines of two sources together, without what both have. */
  function joinRaw(a, b) {
    const add = (list, more, level) => {
      for (const x of more) {
        if (list.some(y => y.join('\n') === x.join('\n'))) continue;
        // A source has only one DATA, and that has only one agency (AGNC): a second agency becomes a note there
        const one = level === 0 && x[0] === '0 DATA' && list.find(y => y[0] === '0 DATA');
        if (one) one.splice(1, Infinity, ...add(rawBlocks(one.slice(1), 1), rawBlocks(x.slice(1), 1), 1).flat());
        else if (level === 1 && /^1 AGNC /.test(x[0]) && list.some(y => /^1 AGNC /.test(y[0]))) list.push(['1 NOTE Agency: ' + x[0].slice(7), ...x.slice(1)]);
        else list.push(x);
      }
      return list;
    };
    return add(rawBlocks(a, 0), rawBlocks(b, 0), 0).flat();
  }
  /** Point kept raw lines, wherever they are in these records, at another record. from, to: "@S2@" */
  function relinkRaw(x, from, to) {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (Array.isArray(v) && /extra$/i.test(k)) { if (v.some(l => l.endsWith(' ' + from))) x[k] = v.map(l => (/^\d+ (?:@[^@ ]+@ )?\S+ @[^@ ]+@$/.test(l) && l.endsWith(' ' + from) ? l.slice(0, -from.length) + to : l)); } else relinkRaw(v, from, to);
    }
  }

  /** Take matching lines out of everything kept from other programs, wherever it is in these records. */
  function unlinkRaw(x, match) {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (Array.isArray(v) && /extra$/i.test(k)) { if (v.some(match)) x[k] = dropRaw(v, match); } else unlinkRaw(v, match);
    }
  }

  /** Take the submitter's name and address, and every link to them, out of tree data. */
  function dropSubmitter(data) {
    const isSubm = (l) => /^\d+ (@[^@ ]+@ )?SUBM\b/.test(l);
    const ids = new Set((data.meta.gedcomExtra || []).map(l => /^0 (@[^@ ]+@) SUBM\b/.exec(l)).filter(Boolean).map(m => m[1]));
    const match = (l) => { const m = /^\d+ \S+ (@[^@ ]+@)$/.exec(l); return isSubm(l) || !!(m && ids.has(m[1])); };
    const meta = data.meta;
    for (const k of ['headExtra', 'gedcomExtra']) if (meta[k]) { meta[k] = dropRaw(meta[k], match); if (!meta[k].length) delete meta[k]; }
    for (const o of [...Object.values(data.people), ...Object.values(data.families), ...Object.values(data.sources)]) if (o.extra) o.extra = dropRaw(o.extra, match);
  }

  /** What the header says about the file (a copyright line, a note), and records of another program's that nothing left points at, can
   * name living people: take them out of tree data. Its language and the order its places are written in stay. */
  function dropHeader(data) {
    const { meta } = data, id = (block) => (/^0 @([^@ ]+)@ /.exec(block[0]) || [])[1];
    const head = rawBlocks(meta.headExtra, 0).filter(b => /^0 (LANG|PLAC)\b/.test(b[0])).flat();
    if (head.length) meta.headExtra = head; else delete meta.headExtra;
    const records = rawBlocks(meta.gedcomExtra, 0), pointed = (from) => [...JSON.stringify(from).matchAll(/"\d+ [^@\s"]+ @([^@ "]+)@"/g)].map(m => m[1]);
    const keep = new Set(), todo = pointed([data.people, data.families, data.sources, data.repositories, data.media]);
    for (const x of todo) { const b = !keep.has(x) && records.find(r => id(r) === x); if (b) { keep.add(x); todo.push(...pointed(b)); } }
    const left = records.filter(b => keep.has(id(b))).flat();
    if (left.length) meta.gedcomExtra = left; else delete meta.gedcomExtra;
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
  function orderEvent(e) { return clean({ type: e.type, kind: e.kind, date: e.date, datePhrase: e.datePhrase, dateExtra: e.dateExtra, sortDate: e.sortDate, sortExtra: e.sortExtra, private: e.private, resn: e.resn, place: e.place, placeExtra: e.placeExtra, value: e.value, cause: e.cause, note: e.note, unsure: e.unsure, citations: e.citations, extra: e.extra }); }
  function orderPerson(p) {
    return clean({
      id: p.id, uid: p.uid, sex: p.sex,
      names: p.names.map(n => clean({ type: n.type, prefix: n.prefix, given: n.given, surname: n.surname, suffix: n.suffix, surnameFirst: n.surnameFirst, pieces: n.pieces, citations: n.citations, extra: n.extra })),
      nicks: p.nicks, title: p.title,
      events: p.events.map(orderEvent), notes: p.notes, media: (p.media || []).map(orderLink), citations: p.citations,
      description: p.description, neverMarried: p.neverMarried, living: p.living, refn: p.refn, fsid: p.fsid,
      famc: p.famc.map(fc => clean({ fam: fc.fam, pedi: fc.pedi, pediExtra: fc.pediExtra, primary: fc.primary, extra: fc.extra })),
      fams: p.fams, famLinks: p.famLinks, private: p.private, resn: p.resn, changeExtra: p.changeExtra, tags: p.tags, extra: p.extra, changed: p.changed,
    });
  }
  function orderFamily(f) {
    return clean({
      id: f.id, uid: f.uid, husband: f.husband, wife: f.wife, children: f.children, members: f.members, changeExtra: f.changeExtra,
      private: f.private, resn: f.resn, notMarried: f.notMarried, events: f.events.map(orderEvent), notes: f.notes, media: (f.media || []).map(orderLink), citations: f.citations, extra: f.extra, changed: f.changed,
    });
  }
  function orderLink(l) { return clean({ id: l.id, extra: l.extra }); }
  function orderMedia(m) { return clean({ id: m.id, file: m.file, form: m.form, title: m.title, medi: m.medi, mediExtra: m.mediExtra, fileExtra: m.fileExtra, changeExtra: m.changeExtra, uid: m.uid, extra: m.extra, changed: m.changed, keep: m.keep }); }

  // Chinese, Japanese and Korean scripts: names written in them have no space between surname and given name
  const CJK = /[\u1100-\u11FF\u2E80-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\u{20000}-\u{3FFFF}]/u;
  /**
   * One name as text. Western order "Thomas Edward Hartley III"; with surnameFirst "Lam Mei-ling",
   * and "林美玲" (no space) when both parts are written in CJK characters.
   * how: only for showing it on screen (see nameText in ui.js): { capitals: surname in capitals, nick: goes after the given names }
   */
  function formatName(n, how) {
    if (!n) return '';
    const given = [n.given, how && how.nick].map(x => (x || '').trim()).filter(Boolean).join(' ');
    const surname = how && how.capitals ? capitals((n.surname || '').trim()) : (n.surname || '').trim();
    let core;
    if (n.surnameFirst) {
      const tight = given && surname && CJK.test(surname.slice(-2)) && CJK.test(given.slice(0, 2));
      core = [surname, given].filter(Boolean).join(tight ? '' : ' ');
    } else core = [given, surname].filter(Boolean).join(' ');
    return [n.prefix, core, n.suffix].map(x => (x || '').trim()).filter(Boolean).join(' ');
  }

  /** A surname in capitals, as family historians write them: "HARTLEY", "McDONALD", "van der BERG", "O'BRIEN". */
  function capitals(surname) {
    const mixed = /\p{Lu}/u.test(surname); // "van der Berg", but not "smith", where the small letters mean nothing
    return surname.replace(/[\p{L}\p{M}]+/gu, (word, at) => {
      const start = /^(Mc|Mac|Fitz)(?=\p{Lu})/u.exec(word);
      if (start) return start[1] + word.slice(start[1].length).toUpperCase();
      const small = mixed && (at === 0 || /\s/.test(surname[at - 1])) ? /^\p{Ll}+/u.exec(word) : null; // van, der; the h of "hUiginn"
      return small ? small[0] + word.slice(small[0].length).toUpperCase() : word.toUpperCase();
    });
  }

  const isCjk = (s) => CJK.test(s || '');

  // ---------- comparing words ----------
  function soundex(s) {
    s = fold(s).toUpperCase().replace(/[^A-Z]/g, '');
    if (!s) return '';
    const codes = { B: 1, F: 1, P: 1, V: 1, C: 2, G: 2, J: 2, K: 2, Q: 2, S: 2, X: 2, Z: 2, D: 3, T: 3, L: 4, M: 5, N: 5, R: 6 };
    let out = s[0], last = codes[s[0]] || 0;
    for (let i = 1; i < s.length && out.length < 4; i++) {
      const ch = s[i], c = codes[ch] || 0;
      if (c && c !== last) out += c;
      if (ch !== 'H' && ch !== 'W') last = c;
    }
    return (out + '000').slice(0, 4);
  }

  // Letters that don't break down into a plain letter plus an accent
  const PLAIN = { 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ı': 'i', '’': "'", '‘': "'" };
  /** Text for searching and sorting: lower case, no accents, plain apostrophes. */
  function fold(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[łøđðþßæœı’‘]/g, c => PLAIN[c]); }

  // ---------- photos and other files ----------
  // The kinds of file that can be added to a tree. (Also what main.js will open: never add a kind that can run, such as a program or a web page.)
  const OFFICE = 'application/vnd.openxmlformats-officedocument.', OPEN = 'application/vnd.oasis.opendocument.';
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', avif: 'image/avif',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', rtf: 'application/rtf', epub: 'application/epub+zip',
    doc: 'application/msword', docx: OFFICE + 'wordprocessingml.document', odt: OPEN + 'text',
    xls: 'application/vnd.ms-excel', xlsx: OFFICE + 'spreadsheetml.sheet', ods: OPEN + 'spreadsheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: OFFICE + 'presentationml.presentation', odp: OPEN + 'presentation',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', wma: 'audio/x-ms-wma',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', mkv: 'video/x-matroska', wmv: 'video/x-ms-wmv',
    mpg: 'video/mpeg', mpeg: 'video/mpeg', ogv: 'video/ogg', '3gp': 'video/3gpp' };
  /** Undo %20 and so on; a name that isn't properly encoded ("50% off.jpg") is used as it is. */
  const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const MediaFiles = {
    /** "image/jpeg" for "x.JPG" ('' if unknown) */
    formFor(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return (m && MIME[m[1].toLowerCase()]) || ''; },
    MIME,
    /** 'photo', 'sound', 'video' or 'document', for a media record ({ file, form }) or something like one */
    kind(rec) {
      const form = (rec.form || '').toLowerCase(), type = form && form !== 'application/octet-stream' ? form : MediaFiles.formFor(rec.file);
      return !type || type.startsWith('image/') ? 'photo' : type.startsWith('audio/') ? 'sound' : type.startsWith('video/') ? 'video' : 'document';
    },
    /** "2 photos, 1 file": how many of each a list from tree.photos() has, or '' */
    count(list) {
      const photos = list.filter(x => MediaFiles.kind(x.rec) === 'photo').length, files = list.length - photos;
      return [photos && photos + (photos === 1 ? ' photo' : ' photos'), files && files + (files === 1 ? ' file' : ' files')].filter(Boolean).join(', ');
    },
    /** Can the program show it as a picture? */
    viewable(form) { return /^image\/(jpeg|png|gif|webp|bmp|avif)$/.test(form || ''); },
    /** GEDCOM 5.5.1 FORM ("jpg") for a media type */
    ext551(form, file) {
      const fromFile = /\.([a-z0-9]+)$/i.exec(file || '');
      return fromFile ? fromFile[1].toLowerCase() : Object.keys(MIME).find(ext => MIME[ext] === form) || '';
    },
    /** A Windows or relative path (as in older files) -> GEDCOM 7 file path (a URL string). */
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
    name(fp) { return /^data:/i.test(fp || '') ? (/^data:(image|$)/i.test(fp) ? 'Picture' : 'File') : decode((fp || '').split(/[\\/]/).pop() || ''); },
  };

  // A couple who had children together but never married is marked notMarried on their family
  // (GEDCOM 7: "1 NO MARR" on the FAM). Older files faked this with a marriage whose only detail is
  // the words "not married" (as its date, date phrase or type): liftNotMarried turns those into the flag.
  const NOT_MARRIED_TEXT = /^\s*(not|never|un)[\s-]*married\.?\s*$/i;
  function isNotMarriedMarker(e) {
    if (!e || e.type !== 'MARR') return false;
    const texts = [e.value, e.date, e.datePhrase].filter(Boolean);
    if (!texts.length || !texts.every(x => NOT_MARRIED_TEXT.test(x))) return false;
    return !e.place && !e.note && !e.cause && !e.kind && !e.private && !e.resn && !e.sortDate && ![e.extra, e.citations, e.dateExtra, e.placeExtra].some(x => x && x.length);
  }
  function liftNotMarried(f) {
    const keep = f.events.filter(e => !isNotMarriedMarker(e));
    if (keep.length === f.events.length) return false;
    f.events = keep; f.notMarried = true;
    return true;
  }

  // ---------- for the screens and the reports ----------
  /** Everything that happened to someone, with their marriages and divorces, in order: [{ e, i, own, fam, ref }].
   * fam: for a family's event, that spouseFamilies entry. An event with no date goes by what it is. */
  function lifeEvents(t, pid) {
    const p = t.person(pid), b = t.birth(p), dEv = t.event(p, 'DEAT');
    const evs = p.events.map((e, i) => ({ e, i, own: true, ref: { owner: pid, part: 'event', index: i } }));
    for (const sf of t.spouseFamilies(pid)) {
      sf.family.events.forEach((e, i) => evs.push({ e, fam: sf, own: false, ref: { owner: sf.fam, part: 'event', index: i } }));
    }
    const bKey = b ? Dates.sortKey(sortDate(b)) : null, dKey = dEv ? Dates.sortKey(sortDate(dEv)) : null;
    // "Buried 1954" with a death on 18 Sep 1954: the less exact date fits after it, though it sorts to the start of the year
    const fitsAfter = (e, main) => {
      const x = Dates.parse(sortDate(e)), y = Dates.parse(sortDate(main)), a = x.kind === 'simple' && /^(ABT)?$/.test(x.qual) && x.d1, b2 = y.kind === 'simple' && y.d1;
      return !!a && !!b2 && !a.day && a.year === b2.year && (!a.month || a.month === b2.month);
    };
    const keyOf = (e) => {
      const k = Dates.sortKey(sortDate(e));
      if (['CHR', 'BAPM'].includes(e.type) && bKey != null && (k == null || (k < bKey && fitsAfter(e, b)))) return bKey + 0.001;
      if (['BURI', 'CREM'].includes(e.type) && dKey != null && (k == null || (k < dKey && fitsAfter(e, dEv)))) return dKey + 0.001;
      if (k != null) return k;
      if (e.type === 'BIRT' && bKey != null) return bKey + 0.001;
      if (e.type === 'DEAT' && dKey != null) return dKey + 0.001;
      if (e.type === 'BIRT') return -Infinity;
      return Infinity;
    };
    evs.forEach(x => { x.k = keyOf(x.e); });
    return evs.sort((a, b2) => (a.k === b2.k ? 0 : a.k < b2.k ? -1 : 1) || (a.own === b2.own ? (a.i || 0) - (b2.i || 0) : a.own ? -1 : 1));
  }

  function pediLabel(pedi) {
    if (!pedi || pedi === 'birth') return '';
    return { adopted: 'adopted', foster: 'foster', sealing: 'sealed', step: 'step' }[pedi] || pedi;
  }

  /** Age text like "aged 72" or "aged abt 72" */
  function ageText(from, to) {
    const a = Dates.ageBetween(from, to);
    if (!a || a.years < 0) return '';
    return 'aged ' + (a.approx ? 'abt ' : '') + a.years;
  }

  const api = { lifeEvents, pediLabel, ageText, program, MAX_AGE, allowedText, sameLine, soundOf, keptNameType, keepUnused, textsOn, isBlankAttribute, sortDate, namedOnly, happened, sharedFamily, plainChild, relationshipTerm, NOT_MARRIED_TEXT, isNotMarriedMarker, liftNotMarried, Tree, orderParents, MediaFiles, formatName, capitals, isCjk, NAME_TYPES, EVENT_LABELS, PERSON_EVENT_TYPES, FAMILY_EVENT_TYPES, eventLabel, idNum, nowStamp, newUid, blankPerson, blankFamily, blankSource, dropSources, sourcesOnlyFor, linkedFrom, dropSubmitter, clean, fold, soundex, rawBlocks, joinRaw, dropRaw, dropLinksTo, linksTo, relinkRaw, unlinkRaw, sameContent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; Object.assign(root.FT, api); }
})(typeof window !== 'undefined' ? window : globalThis);
