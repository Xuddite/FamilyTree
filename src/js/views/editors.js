/* views/editors.js — the forms for editing a person and a family. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, nameText, oneLine, given, lineBox, typed, labelled, svg } = FT.UI;
  const Dates = FT.Dates;

  /** A date box that tidies what you type and shows how it was understood. value: the date as it is stored.
   * One like 5/10/1959, or 12 Jun 85, could be two dates: it asks which (see typedDates in settings.js), and the form can't be saved until that
   * is answered. asking: value is one of those, typed before the box was drawn again. */
  function dateInput(value, asking, placeholder) {
    // Text whose meaning is known: what was in the box to start with, so a date nobody touches never changes, and what was chosen since
    const known = new Map();
    let old = null, was; // the text the box started with, if that isn't a date: typed again from nothing, it is read like any other
    const start = (v) => { const text = Dates.display(v || ''); if (!asking) { known.set(text.trim(), v || ''); old = Dates.parse(v || '').kind === 'text' ? text.trim() : null; was = v; } return text; };
    const inp = h('input.f', { type: 'text', value: start(value), placeholder: placeholder || 'e.g. ' + Dates.display('17 SEP 1947') + ', abt 1850' });
    const hint = h('div.hint');
    const read = () => { const v = inp.value.trim(); return known.has(v) ? { date: known.get(v), ask: null } : Dates.read(v); };
    const put = (text, date) => {
      known.set(text.trim(), date);
      inp.value = text;
      for (const ev of ['input', 'change']) inp.dispatchEvent(new Event(ev, { bubbles: true }));
      inp.focus();
    };
    const say = (...what) => { clear(hint).append(...what); };
    let last = null; // drawn for this text: the buttons must stay put while they are being clicked
    const update = () => {
      const v = inp.value.trim(), r = read(), p = Dates.parse(r.date), state = v + '|' + r.date + '|' + !!r.ask;
      if (state === last) return;
      last = state;
      const bad = !!r.ask || p.kind === 'text' || !p.valid;
      inp.classList.toggle('bad', bad);
      hint.classList.toggle('bad', bad);
      hint.classList.toggle('ask', !!r.ask);
      const shown = Dates.display(r.date);
      if (r.ask) {
        say('Did you mean:', h('div', r.ask.map(d => h('button.btn.small', { type: 'button', onclick: () => put(Dates.display(d), d) }, Dates.display(d))),
          r.short ? h('button.btn.small', { type: 'button', title: 'Save the year exactly as typed', onclick: () => put(v, v) }, 'Keep as typed')
            : h('button.btn.small', { type: 'button', title: 'Keep as plain text instead of a date', onclick: () => put(v, v) }, 'Keep as text')));
      } else if (!v) say('');
      else if (p.kind === 'text') say('Not a recognised date. It will be saved as text.');
      else if (!p.valid) say('This date doesn\'t exist');
      else say(shown === v ? '' : '= ' + shown);
    };
    inp.addEventListener('input', (e) => {
      // One character left is someone typing over all of it. Any other change could be a slip that is put right again
      const v = inp.value.trim();
      if (v === old && e.inputType === 'historyUndo') known.set(old, was); // Ctrl+Z brings back what was there, not a date
      else if (old !== null && v !== old && v.length < 2) known.delete(old);
      update();
    });
    inp.addEventListener('blur', () => {
      const r = read(), p = Dates.parse(r.date), text = Dates.display(r.date);
      if (!r.ask && p.kind !== 'text' && p.kind !== 'empty') { known.set(text.trim(), r.date); inp.value = text; }
      update();
    });
    update();
    return { inp, hint, el: h('div', inp, hint), get: () => Dates.normalize(read().date), asks: () => !!read().ask,
      set: (v) => { inp.value = start(v); update(); } };
  }

  /** Before a form is saved: is there a date in it that could be two dates, still to be answered? Then say so and go to it. */
  function unansweredDate(el) {
    const at = [...el.querySelectorAll('.hint.ask')].find(x => x.offsetParent);
    if (!at) return false;
    FT.UI.toast('Choose the correct date before saving', true);
    at.querySelector('button').focus();
    return true;
  }

  /** The items typed in a comma-separated box. Items that were there before and have a comma of their own
   * ("Smith, John's side") are recognised and kept whole. */
  function splitList(text, before) {
    const out = [];
    const whole = (before || []).filter(x => x.includes(',')).sort((a, b) => b.length - a.length);
    let rest = text;
    while (rest.trim()) {
      rest = rest.replace(/^[\s,]+/, '');
      const w = whole.find(x => rest.startsWith(x) && /^\s*(,|$)/.test(rest.slice(x.length)));
      const item = w || rest.split(',')[0];
      out.push(item.trim());
      rest = rest.slice(item.length);
    }
    return [...new Set(out.filter(Boolean))];
  }

  const bin = (title, onclick) => h('button.iconbtn.bin.del', { type: 'button', title, onclick }, // (an ✕ is for emptying a box)
    svg('svg', { width: 15, height: 16, viewBox: '0 0 15 16', 'aria-hidden': 'true' }, svg('path', { d: 'M1.5 3.5h12M5 3.5V1.5h5v2M3 3.5l.7 11h7.6l.7-11M6 6.5v5M9 6.5v5' })));

  /** Editable list of events. types: list of GEDCOM tags offered. offered: those that start with an empty row, which doesn't count until something is typed in it. */
  function eventTable(app, events, types, owner, offered) {
    const same = (a, b) => Dates.normalize(a || '') === Dates.normalize(b || '');
    let rows = events.map(e => Object.assign({ was: e }, e)).concat((offered || []).map(type => ({ type, offered: true })));
    const unused = (r) => !!r.offered && !r.confirmed && !r.private && ![r.date, r.place, r.value, r.cause, r.sortDate, r.noteNow].some(x => (x || '').trim());
    const wrap = h('div');
    let changed = () => {};
    const draw = () => {
      // keep what's typed before redrawing
      clear(wrap);
      const table = h('table.edit', h('thead', h('tr', h('th', { style: { width: '16%' } }, 'Event'), h('th', { style: { width: '19%' } }, 'Date'),
        h('th', { style: { width: '32%' } }, 'Place'), h('th', 'Details'), h('th', { style: { width: '154px' } }, ''))));
      const tb = h('tbody');
      rows.forEach((r, i) => {
        const sel = h('select.f', { 'aria-label': 'Event' }, types.concat(types.includes(r.type) ? [] : [r.type]).map(tp => h('option', { value: tp, selected: tp === r.type }, FT.EVENT_LABELS[tp] || tp)));
        const kind = h('input.f', { type: 'text', value: oneLine(r.kind), placeholder: 'Event type', 'aria-label': 'Event type', style: { marginTop: '3px', display: r.type === 'EVEN' || r.type === 'FACT' ? '' : 'none' } });
        sel.addEventListener('change', () => { r.type = sel.value; r.offered = false; kind.style.display = r.type === 'EVEN' || r.type === 'FACT' ? '' : 'none'; });
        kind.addEventListener('input', () => { r.kind = kind.value; });
        const d = dateInput(r.date, r.dateAsks);
        d.inp.setAttribute('aria-label', 'Date');
        for (const ev of ['input', 'change', 'blur']) d.inp.addEventListener(ev, () => { r.date = d.get(); r.dateAsks = d.asks(); });
        const place = h('input.f', { type: 'text', value: oneLine(r.place), placeholder: 'Town, County, Country', 'aria-label': 'Place' });
        place.addEventListener('input', () => { r.place = place.value; });
        FT.PlaceBox.suggest(place, app);
        const county = FT.PlaceBox.checker(place, app, () => r.date);
        d.inp.addEventListener('change', county.update);
        place.addEventListener('change', () => { r.placeTyped = true; });
        if (r.placeTyped) county.update(); // the rows were drawn again
        const value = h('input.f', { type: 'text', value: oneLine(r.value), placeholder: { OCCU: 'Occupation', RESI: 'Address', EDUC: 'School', RELI: 'Religion', TITL: 'Title' }[r.type] || 'Details', 'aria-label': 'Details' });
        value.addEventListener('input', () => { r.value = value.value; });
        // Death: the details box is for the cause of death (the rarely used event value stays if it has one)
        const cause = h('input.f', { type: 'text', value: oneLine(r.cause), placeholder: 'Cause of death', 'aria-label': 'Cause of death' });
        cause.addEventListener('input', () => { r.cause = cause.value; });
        const showCause = () => { const d = r.type === 'DEAT' || !!(r.cause || '').trim(); cause.style.display = d ? '' : 'none'; value.style.display = d && !(r.value || '').trim() ? 'none' : ''; if (d && value.style.display === '') cause.style.marginTop = '3px'; };
        sel.addEventListener('change', showCause);
        showCause();
        const note = FT.V.noteBox(app.tree, r.note, { of: owner, placeholder: 'Note about this event', rows: 2, typed: r.noteTyped, oninput: () => { r.noteTyped = note.typed(); r.noteNow = note.text(); r.noteFormats = note.formats(); } });
        const noteRow = h('tr.note-row', { style: { display: r.note || r.noteNow ? '' : 'none' } }, h('td', { colspan: '5' }, note.el));
        // Rarely needed: where it goes in the order, and whether it is private
        const sort = dateInput(r.sortDate, r.sortAsks), sortLabel = h('label.lab', { title: 'Only used to sort events. It isn\'t shown as the event\'s date.' }, 'Sort as');
        labelled(sortLabel, sort.inp);
        for (const ev of ['input', 'change', 'blur']) sort.inp.addEventListener(ev, () => { r.sortDate = sort.get(); r.sortAsks = sort.asks(); });
        sort.el.style.width = '200px';
        const priv = h('input', { type: 'checkbox', checked: !!r.private, onchange: () => { r.private = priv.checked; } });
        const moreRow = h('tr.note-row.more-row', { style: { display: r.sortDate || r.private ? '' : 'none' } }, h('td', { colspan: '5' },
          h('div', { style: { display: 'flex', gap: '8px', alignItems: 'baseline', flexWrap: 'wrap' } },
            sortLabel, sort.el,
            h('label', { style: { marginLeft: '12px' }, title: 'Can be excluded when you export' }, priv, ' Private'))));
        tb.append(h('tr.ev-row',
          h('td', sel, kind),
          h('td', d.el, r.datePhrase ? h('div.hint', { title: 'Original date text. It is kept unless you change the date.' }, '“' + r.datePhrase + '”') : null),
          h('td', place, county.el),
          h('td', cause, value),
          h('td', { style: { whiteSpace: 'nowrap' } },
            h('button.iconbtn', { type: 'button', title: 'Add a note', onclick: () => { noteRow.style.display = ''; note.focus(); } }, '📝'),
            h('button.iconbtn', { type: 'button', title: 'More options', onclick: () => { moreRow.style.display = ''; sort.inp.focus(); } }, '⋯'),
            h('button.iconbtn', { type: 'button', title: 'Move up', disabled: i === 0, onclick: () => { rows.splice(i - 1, 0, rows.splice(i, 1)[0]); draw(); } }, '▲'),
            h('button.iconbtn', { type: 'button', title: 'Move down', disabled: i === rows.length - 1, onclick: () => { rows.splice(i + 1, 0, rows.splice(i, 1)[0]); draw(); } }, '▼'),
            bin('Remove this event', () => { rows.splice(i, 1); draw(); }))), noteRow, moreRow);
      });
      table.appendChild(tb);
      if (rows.length) wrap.appendChild(table);
      const quick = types.slice(0, types === FT.FAMILY_EVENT_TYPES ? 2 : 5);
      wrap.appendChild(h('div', { style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h('span.muted', 'Add:'),
        quick.map(tp => h('button.btn.small', { type: 'button', onclick: () => {
          const at = rows.findIndex(r => r.type === tp && unused(r)); // there is an empty one already
          if (at < 0) { rows.push({ type: tp }); draw(); }
          focusDate(wrap, at < 0 ? rows.length - 1 : at);
        } }, FT.EVENT_LABELS[tp])),
        h('button.btn.small', { type: 'button', onclick: () => { rows.push({ type: types[quick.length] || 'EVEN' }); draw(); } }, 'Other…')));
      changed();
    };
    draw();
    const toEvents = (list) => list.filter(r => !unused(r)).map(r => {
      const e = { type: r.type };
      const date = Dates.normalize(r.date || '');
      if (date) e.date = date;
      // What goes with the date (original wording, time) or place (map position) stays while that date or place does
      if (r.was && same(r.was.date, r.date)) for (const k of ['datePhrase', 'dateExtra']) if (r.was[k]) e[k] = r.was[k];
      const sortDate = Dates.normalize(r.sortDate || '');
      if (sortDate) e.sortDate = sortDate;
      if (sortDate && r.was && r.was.sortExtra && same(r.was.sortDate, r.sortDate)) e.sortExtra = r.was.sortExtra;
      if (r.private) e.private = true;
      if (r.resn) e.resn = r.resn;
      if ((r.place || '').trim()) e.place = r.place.trim();
      if (r.was && (r.was.place || '') === (e.place || '')) { if (r.was.placeExtra) e.placeExtra = r.was.placeExtra; }
      else if (e.place) { // another place: it has the position saved for it elsewhere in the tree, if any
        const known = app.tree.placePosition(e.place);
        if (known) e.placeExtra = FT.Position.write(null, known);
      }
      if ((r.value || '').trim()) e.value = r.value.trim();
      if ((r.cause || '').trim()) e.cause = r.cause.trim();
      const said = r.noteNow === undefined ? r.note : r.noteNow;
      if ((said || '').trim()) e.note = said === r.note ? said : said.trim();
      if ((r.type === 'EVEN' || r.type === 'FACT') && (r.kind || '').trim()) e.kind = r.kind.trim();
      if (r.citations) e.citations = r.citations;
      if (r.was && r.was.unsure && r.was.type === e.type && !r.confirmed) e.unsure = true;
      if (r.extra) e.extra = r.extra;
      return e;
    }).filter(e => !FT.isBlankAttribute(e));
    // A death that only says that they died
    const bareDeath = (r) => r.type === 'DEAT' && !r.offered && Object.entries(toEvents([r])[0]).every(([k, v]) => k === 'type' || (Array.isArray(v) && !v.length));
    const withDeath = () => {
      const i = rows.findIndex(r => r.type === 'DEAT'); // one there already is only "not confirmed"
      return i < 0 ? rows.concat({ type: 'DEAT' }) : rows.map((r, j) => j === i ? Object.assign({}, r, { confirmed: true }) : r);
    };
    const withoutDeath = () => rows.map(r => r.confirmed ? Object.assign({}, r, { confirmed: false }) : r).filter(r => !bareDeath(r));
    return {
      el: wrap,
      get: () => toEvents(rows),
      /** What was typed in the notes (see Tree.setNoteFormats) */
      formats: () => Object.assign({}, ...rows.map(r => r.noteFormats)),
      /** Call fn whenever an event is added, removed or changed */
      watch: (fn) => { changed = fn; wrap.addEventListener('change', fn); },
      /** For "Living: No" and "Yes": say that they died, or take that back. A death with details is never removed. */
      setDied: (yes) => { rows = yes ? withDeath() : withoutDeath(); draw(); },
      /** What the events would be after setDied(false) */
      ifNotDied: () => toEvents(withoutDeath()),
    };
  }
  function focusDate(wrap, at) { wrap.querySelectorAll('tr.ev-row')[at].querySelector('[aria-label=Date]').focus(); }

  function notesEditor(app, notes, of) {
    let list = notes.map(text => FT.V.noteBox(app.tree, text, { of, label: 'Note' }));
    const wrap = h('div');
    const draw = () => {
      clear(wrap);
      list.forEach((box, i) => {
        wrap.appendChild(h('div', { style: { display: 'flex', gap: '6px', marginBottom: '6px' } }, box.el,
          bin('Remove this note', () => { list.splice(i, 1); draw(); })));
      });
      wrap.appendChild(h('button.btn.small', { type: 'button', onclick: () => { const box = FT.V.noteBox(app.tree, '', { label: 'Note' }); list.push(box); draw(); box.focus(); } }, '+ Add note'));
    };
    draw();
    return { el: wrap, get: () => list.map(x => x.text()).filter(x => x.trim()), formats: () => Object.assign({}, ...list.map(x => x.formats())) };
  }

  let livingSwitches = 0;
  /** Living: Yes or No. Until someone chooses, it shows what the dates say. "No" is kept as a death with nothing filled in,
   * so it is always in step with the events. */
  function livingSwitch(app, person, evs) {
    const t = app.tree, name = 'living' + (++livingSwitches);
    let said = !!person.living; // chosen by hand
    const as = (living, events) => Object.assign({}, person, { living, events: events || evs.get() });
    const yes = h('input', { type: 'radio', name }), no = h('input', { type: 'radio', name });
    const why = h('span.muted.living-why');
    const show = () => {
      const p = as(said), status = t.livingStatus(p), birth = t.birth(p);
      yes.checked = status === 'living';
      no.checked = status === 'dead';
      why.textContent = t.hasDied(p) ? (t.death(p).date ? '' : 'Add the date or place of death under Events, if known')
        : status === 'unknown' ? 'Unknown: no dates recorded'
        : status === 'living' && said ? ''
        : (status === 'dead' ? `Assumed: born more than ${FT.MAX_AGE} years ago` : `Assumed: no death recorded, and born in the last ${FT.MAX_AGE} years`)
          + (birth && Dates.year(birth.date) ? '' : ', based on other dates');
    };
    no.addEventListener('change', () => { said = false; evs.setDied(true); show(); });
    yes.addEventListener('change', () => {
      const p = as(true, evs.ifNotDied());
      if (t.livingStatus(p) === 'dead') {
        FT.UI.toast(t.hasDied(p) ? 'A death or burial is recorded. Remove it under Events first.' : `Born more than ${FT.MAX_AGE} years ago. Check the birth date under Events first.`, true);
      } else {
        said = t.livingStatus(as(false, p.events)) !== 'living'; // nothing to keep if the dates say so anyway
        evs.setDied(false);
      }
      show();
    });
    evs.watch(show);
    show();
    return { el: h('div.form-row.living', { role: 'radiogroup', 'aria-label': 'Living' }, h('span.lab', 'Living'), h('label', yes, ' Yes'), h('label', no, ' No'), why),
      get: () => said && !t.hasDied(as(said)) };
  }

  /** Before Cancel, Escape or × closes a form: ask, if anything was changed. */
  async function okToDiscard(form) {
    return !form.changed() || FT.UI.confirm('Discard changes?', 'Your changes to ' + form.what + ' will be lost.', 'Discard', true);
  }

  // ---------------- person ----------------
  function buildForm(app, person, defaults) {
    const src = person ? JSON.parse(JSON.stringify(person)) : Object.assign(FT.blankPerson(''), JSON.parse(JSON.stringify(defaults || {})));
    if (!src.names || !src.names.length) src.names = [{ type: 'birth', given: '', surname: '', prefix: '', suffix: '' }];
    // Other names that came with only a prefix, a source and so on. The form can't show all of that, so they stay until their ✕ is pressed
    let names = src.names.map(n => Object.assign({ type: 'birth', given: '', surname: '', prefix: '', suffix: '' }, n));
    const bare = new Set(names.filter(n => !n.given && !n.surname && (n.prefix || [n.citations, n.pieces, n.extra].some(x => x && x.length))));

    const namesWrap = h('div');
    const drawNames = () => {
      clear(namesWrap);
      const tb = h('tbody');
      names.forEach((n, i) => {
        const type = h('select.f', { 'aria-label': 'Type of name' }, Object.entries(FT.NAME_TYPES).map(([v, l]) => h('option', { value: v, selected: n.type === v, disabled: i === 0 ? v !== 'birth' : v === 'birth' && n.type !== 'birth' }, l))); // (only the first is the main name)
        type.disabled = i === 0;
        type.addEventListener('change', () => { n.type = type.value; });
        const field = (k, ph) => {
          const x = h('input.f', { type: 'text', value: oneLine(n[k]), placeholder: ph });
          x.addEventListener('input', () => { n[k] = x.value; });
          return x;
        };
        const cell = (k, label) => h('td', { style: { width: '25%' } }, labelled(h('label.cap', label), field(k, label)));
        const given = cell('given', 'Given names'), surname = cell('surname', 'Surname');
        // The ⇄ button swaps the order the name is written in, e.g. "Mei-ling Lam" <-> "Lam Mei-ling"
        const flip = h('td', { style: { width: '1%', verticalAlign: 'bottom' } }, h('button.iconbtn.flip', { type: 'button',
          title: n.surnameFirst ? 'Shown surname first. Click to show given names first.' : 'Click to show the surname first (e.g. Chinese, Japanese, Korean, Hungarian names)',
          onclick: () => { n.surnameFirst = !n.surnameFirst; drawNames(); } }, '⇄'));
        tb.appendChild(h('tr',
          h('td', { style: { width: '19%', verticalAlign: 'bottom' } }, type),
          h('td', { style: { width: '9%' } }, i === 0 ? labelled(h('label.cap', 'Prefix'), field('prefix', 'Dr, Rev…')) : null),
          ...(n.surnameFirst ? [surname, flip, given] : [given, flip, surname]),
          h('td', { style: { width: '10%' } }, labelled(h('label.cap', 'Suffix'), field('suffix', 'Jr, III…'))),
          h('td', { style: { width: '1%', whiteSpace: 'nowrap', verticalAlign: 'bottom' } }, i === 0 ? null : [
            h('button.iconbtn', { type: 'button', title: 'Move this name up', disabled: i <= 1, onclick: () => { names.splice(i - 1, 0, names.splice(i, 1)[0]); drawNames(); } }, '▲'),
            h('button.iconbtn', { type: 'button', title: 'Move this name down', disabled: i >= names.length - 1, onclick: () => { names.splice(i + 1, 0, names.splice(i, 1)[0]); drawNames(); } }, '▼'),
            bin('Remove this name', () => { names.splice(i, 1); drawNames(); })])));
      });
      namesWrap.append(h('table.edit.names', tb),
        h('button.btn.small', { type: 'button', style: { marginTop: '4px' }, onclick: () => { names.push({ type: 'aka', given: '', surname: '' }); drawNames(); } }, '+ Other name (married, also known as, phonetic, romanized…)'));
    };
    drawNames();

    const nick = h('input.f', { type: 'text', value: (src.nicks || []).join(', '), placeholder: 'e.g. Tom, Tommy' });
    const title = lineBox(src.title, { placeholder: 'e.g. Duke of York' });
    const refn = h('input.f', { type: 'text', value: src.refn || '', style: { width: '9em' } });
    const fsid = h('input.f', { type: 'text', value: src.fsid || '', placeholder: 'e.g. LRPW-WQQ', style: { width: '10.5em' } });
    const tags = h('input.f', { type: 'text', value: (src.tags || []).join(', '), placeholder: 'e.g. Emigrants, To research', style: { flex: '1', minWidth: '12em' } });
    const descr = given(h('textarea.f', { spellcheck: 'true', rows: 2, placeholder: 'Height, hair and eye colour, distinguishing marks…' }, src.description || ''), src.description);
    const never = h('input', { type: 'checkbox', checked: !!src.neverMarried });
    const sexSel = h('select.f', {}, [['M', 'Male'], ['F', 'Female'], ['X', 'Intersex / other'], ['U', 'Unknown']].map(([v, l]) => h('option', { value: v, selected: (src.sex || 'U') === v }, l)));
    const priv = h('input', { type: 'checkbox', checked: !!src.private });
    const evs = eventTable(app, src.events || [], FT.PERSON_EVENT_TYPES, src.id, person ? [] : ['BIRT', 'DEAT']);
    const living = livingSwitch(app, src, evs);
    const notes = notesEditor(app, src.notes || [], src.id);

    const el = h('div',
      h('div.form-sec', { 'data-sec': 'names' }, h('h4', 'Names'), namesWrap,
        h('div.form-row', { style: { marginTop: '8px' } },
          labelled(h('label.lab', 'Sex'), sexSel),
          labelled(h('label.lab', { style: { marginLeft: '12px' }, title: 'Separate nicknames with commas' }, 'Nicknames'), nick),
          h('label', { style: { marginLeft: '12px' }, title: 'Private people can be excluded when you export' }, priv, ' Private')),
        living.el),
      h('div.form-sec', { 'data-sec': 'events' }, h('h4', 'Events'), evs.el),
      h('div.form-sec', { 'data-sec': 'notes' }, h('h4', 'Notes'), notes.el),
      h('div.form-sec.minor', { 'data-sec': 'more' }, h('h4', 'More details'),
        h('div.form-row',
          labelled(h('label.lab', { title: 'Your own reference number for this person (GEDCOM REFN)' }, 'ID #'), refn),
          labelled(h('label.lab', { style: { marginLeft: '12px', minWidth: 0 } }, 'FamilySearch ID'), fsid),
          labelled(h('label.lab', { style: { marginLeft: '12px', minWidth: 0 }, title: 'Separate tags with commas' }, 'Tags'), tags)),
        h('div.form-row', labelled(h('label.lab', 'Physical description'), descr)),
        h('div.form-row',
          labelled(h('label.lab', { title: 'A title of nobility or office (GEDCOM TITL). Put Dr, Rev and so on in the name prefix.' }, 'Title'), title),
          h('label', { style: { marginLeft: '12px' } }, never, ' Never married'))));

    return {
      el,
      focus: () => { const i = el.querySelector('input[placeholder="Given names"]'); if (i) i.focus(); },
      getFields: () => ({
        names: names.map(n => ({ type: n.type, given: (n.given || '').trim(), surname: (n.surname || '').trim(), prefix: (n.prefix || '').trim(), suffix: (n.suffix || '').trim(), surnameFirst: !!n.surnameFirst, pieces: n.pieces, citations: n.citations, extra: n.extra }))
          .filter((n, i) => i === 0 || n.given || n.surname || n.suffix || bare.has(names[i])),
        sex: sexSel.value, nicks: splitList(nick.value, src.nicks), title: typed(title), private: priv.checked,
        refn: refn.value.trim(), fsid: fsid.value.trim(), description: typed(descr), neverMarried: never.checked, living: living.get(),
        tags: splitList(tags.value, src.tags),
        events: evs.get(), notes: notes.get(), noteFormats: Object.assign(evs.formats(), notes.formats()),
      }),
    };
  }

  const PersonEditor = {
    buildForm, okToDiscard,
    /** Edit (pid) or create (pid=null). Resolves the new field values, or null if cancelled.
     * A new person who looks like someone in the tree is asked about first: resolves { existing: id } if that one is chosen.
     * opts.family: who the new person will be linked to (see Match.matchesForNew). opts.linked: see newPersonDialog in tidy.js.
     * opts.button: what the main button says for a new person. opts.skipLabel: another button, which resolves { skip: true }. */
    open(app, pid, opts) {
      opts = opts || {};
      const t = app.tree;
      const person = pid ? t.person(pid) : null;
      const form = buildForm(app, person, opts.defaults);
      const original = JSON.stringify(form.getFields());
      return new Promise((resolve) => {
        let asking = null; // the window about possible duplicates, while it is open
        const finish = (close) => {
          if (asking || FT.unansweredDate(form.el)) return;
          const fields = !person || entry.changed() ? form.getFields() : null;
          const matches = !person && FT.Prefs.values.checkDuplicates ? FT.Match.matchesForNew(t, fields, opts.family) : [];
          if (!matches.length) { close(fields); return; }
          asking = FT.Tidy.newPersonDialog(app, matches, { linked: opts.linked || [], relative: !!opts.family, answer: (r) => {
            asking = null;
            if (r) close(r.add ? fields : { existing: r.id });
          } });
        };
        const entry = app.addForm({ what: person ? nameText(t, person) : 'the new person', changed: () => JSON.stringify(form.getFields()) !== original,
          save: () => finish(d.close), discard: () => d.close(null) });
        const cancel = async (close) => { if (await okToDiscard(entry)) close(null); };
        const d = dialog({
          title: opts.title || (person ? 'Edit ' + nameText(t, person) : 'New person'),
          onClose: (r) => { if (asking) asking.close(); app.removeForm(entry); resolve(r || null); },
          onEnter: finish,
          cancel,
          buttons: [
            opts.skipLabel ? { label: opts.skipLabel, action: async (close) => { if (await okToDiscard(entry)) close({ skip: true }); } } : null,
            { label: 'Cancel', action: cancel },
            { label: person ? 'Save' : opts.button || 'Add person', primary: true, action: finish },
          ].filter(Boolean),
        });
        d.el.classList.add('edit-dialog');
        d.body.appendChild(form.el);
        d.footer.prepend(h('span.muted.left', { style: { fontSize: '.85em' } }, 'Ctrl+Enter to save'));
        setTimeout(() => form.focus(), 0);
      });
    },
  };

  // ---------------- family ----------------
  const PEDI = [['birth', 'Birth'], ['adopted', 'Adopted'], ['foster', 'Foster'], ['step', 'Step'], ['sealing', 'Sealing']];

  const FamilyEditor = {
    open(app, fid) {
      const t = app.tree;
      const f = t.family(fid);
      let husband = f.husband, wife = f.wife;
      let kids = f.children.map(id => ({ id, pedi: t.childPedi(id, fid) }));
      const evs = eventTable(app, f.events, FT.FAMILY_EVENT_TYPES, fid);
      const notes = notesEditor(app, f.notes, fid);
      const notMarried = h('input', { type: 'checkbox', checked: !!f.notMarried });
      const priv = h('input', { type: 'checkbox', checked: !!f.private });
      const spouseWrap = h('div'), kidsWrap = h('div');

      const drawSpouses = () => {
        clear(spouseWrap);
        // Two partner slots; either may hold a person of any sex, so label by the person
        for (const role of ['husband', 'wife']) {
          const id = role === 'husband' ? husband : wife;
          const label = id ? t.spouseLabel(t.person(id)) : 'Spouse';
          spouseWrap.appendChild(h('div.form-row',
            h('span.lab', label), id ? h('span', { style: { minWidth: '260px' } }, nameText(t, id), ' ', h('span.years', t.lifespan(id))) : h('span.muted', { style: { minWidth: '260px' } }, 'none'),
            h('button.btn.small', { type: 'button', onclick: async () => {
              const r = await FT.UI.pickPerson(app, { title: 'Choose the ' + label.toLowerCase(), allowNew: false, exclude: [husband, wife, ...kids.map(k => k.id)].filter(Boolean) });
              if (r && r.id) { if (role === 'husband') husband = r.id; else wife = r.id; drawSpouses(); }
            } }, id ? 'Change…' : 'Choose…'),
            id ? h('button.btn.small', { type: 'button', onclick: () => { if (role === 'husband') husband = null; else wife = null; drawSpouses(); } }, 'Remove from family') : null));
        }
      };
      const drawKids = () => {
        clear(kidsWrap);
        if (!kids.length) kidsWrap.appendChild(h('div.muted', 'No children.'));
        kids.forEach((k, i) => {
          const sel = h('select.f', { 'aria-label': 'Relationship of ' + nameText(t, k.id) + ' to the parents' }, PEDI.concat(PEDI.some(([v]) => v === k.pedi) ? [] : [[k.pedi, k.pedi.charAt(0).toUpperCase() + k.pedi.slice(1)]]).map(([v, l]) => h('option', { value: v, selected: k.pedi === v }, l)));
          sel.addEventListener('change', () => { k.pedi = sel.value; });
          kidsWrap.appendChild(h('div.form-row',
            h('span', { style: { width: '2em' }, class: 'muted' }, (i + 1) + '.'),
            h('span', { style: { minWidth: '280px' } }, nameText(t, k.id), ' ', h('span.years', t.lifespan(k.id))),
            sel,
            h('button.iconbtn', { type: 'button', title: 'Move up', disabled: i === 0, onclick: () => { kids.splice(i - 1, 0, kids.splice(i, 1)[0]); drawKids(); } }, '▲'),
            h('button.iconbtn', { type: 'button', title: 'Move down', disabled: i === kids.length - 1, onclick: () => { kids.splice(i + 1, 0, kids.splice(i, 1)[0]); drawKids(); } }, '▼'),
            bin('Remove from this family (the person is not deleted)', () => { kids.splice(i, 1); drawKids(); })));
        });
        if (kids.length > 1) kidsWrap.appendChild(h('button.btn.small', { type: 'button', onclick: () => {
          kids.sort((a, b) => Dates.compare(FT.sortDate(t.birth(t.person(a.id))), FT.sortDate(t.birth(t.person(b.id))))); drawKids();
        } }, 'Sort by birth date'));
      };
      drawSpouses(); drawKids();

      const fields = () => ({ events: evs.get(), notes: notes.get(), noteFormats: Object.assign(evs.formats(), notes.formats()), notMarried: notMarried.checked, private: priv.checked, husband, wife, children: kids });
      return new Promise((resolve) => {
        const finish = (close) => {
          if (FT.unansweredDate(evs.el)) return;
          if (!husband && !wife && !kids.length) {
            FT.UI.toast('A family needs at least one person. Use "Delete family" instead.', true);
            return;
          }
          const problem = t.familyProblem(fid, [husband, wife], kids);
          if (problem) { FT.UI.toast(problem, true); return; }
          close(entry.changed() ? fields() : null);
        };
        const original = JSON.stringify(fields());
        const entry = app.addForm({ what: 'this family', changed: () => JSON.stringify(fields()) !== original, save: () => finish(d.close), discard: () => d.close(null) });
        const cancel = async (close) => { if (await okToDiscard(entry)) close(null); };
        const d = dialog({
          title: 'Edit family: ' + [husband, wife].filter(Boolean).map(id => nameText(t, id)).join(' & '),
          onClose: (r) => { app.removeForm(entry); resolve(r || null); }, onEnter: finish, cancel,
          buttons: [
            { label: 'Delete family…', danger: true, left: true, action: async (close) => {
              if (await FT.UI.confirm('Delete family', 'Delete this family? The people will stay in the tree. Only the marriage and the links between parents and children will be removed.\n\nYou can undo this with Ctrl+Z.', 'Delete family', true)) {
                close(null); t.deleteFamily(fid);
              }
            } },
            { label: 'Cancel', action: cancel },
            { label: 'Save', primary: true, action: finish },
          ],
        });
        d.el.classList.add('edit-dialog');
        d.body.append(
          h('div.form-sec', h('h4', 'Couple'), spouseWrap,
            h('label', { title: 'They had children together but did not marry' }, notMarried, ' Not married (they had children together but did not marry)'),
            h('div', h('label', { title: 'The people are still exported, but not their family links' }, priv, ' Private (can be excluded from exports)'))),
          h('div.form-sec', h('h4', 'Marriage and other events'), evs.el),
          h('div.form-sec', h('h4', 'Children'), kidsWrap),
          h('div.form-sec', h('h4', 'Notes'), notes.el));
      });
    },
  };

  FT.dateInput = dateInput;
  FT.unansweredDate = unansweredDate;
  FT.PersonEditor = PersonEditor;
  FT.FamilyEditor = FamilyEditor;
})(window);
