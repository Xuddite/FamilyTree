/* views/editors.js — the forms for editing a person and a family. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, personLink } = FT.UI;
  const Dates = FT.Dates;

  function placesList(app) {
    let dl = document.getElementById('ft-places');
    if (!dl) { dl = h('datalist#ft-places'); document.body.appendChild(dl); }
    clear(dl);
    const places = [...app.tree.placeUsage().keys()].sort((a, b) => a.localeCompare(b));
    for (const p of places) dl.appendChild(h('option', { value: p }));
    return dl;
  }

  /** A date box that tidies what you type and shows how it was understood. */
  function dateInput(value) {
    const inp = h('input.f', { type: 'text', value: Dates.display(value || ''), placeholder: 'e.g. 2 Jan 1956, abt 1850' });
    const hint = h('div.hint');
    const update = () => {
      const v = inp.value.trim();
      const p = Dates.parse(v);
      inp.classList.toggle('bad', p.kind === 'text' || !p.valid);
      hint.classList.toggle('bad', p.kind === 'text' || !p.valid);
      if (!v) hint.textContent = '';
      else if (p.kind === 'text') hint.textContent = 'Not a recognised date — will be kept as text';
      else if (!p.valid) hint.textContent = 'That day does not exist in that month';
      else hint.textContent = Dates.display(v) === v ? '' : '= ' + Dates.display(v);
    };
    inp.addEventListener('input', update);
    inp.addEventListener('blur', () => { const p = Dates.parse(inp.value); if (p.kind !== 'text' && p.kind !== 'empty') inp.value = Dates.display(inp.value); update(); });
    update();
    return { inp, hint, el: h('div', inp, hint), get: () => Dates.normalize(inp.value) };
  }

  /** Editable list of events. types: list of GEDCOM tags offered. */
  function eventTable(app, events, types) {
    placesList(app);
    let rows = events.map(e => Object.assign({}, e));
    const wrap = h('div');
    const draw = () => {
      // keep what's typed before redrawing
      clear(wrap);
      const table = h('table.edit', h('thead', h('tr', h('th', { style: { width: '17%' } }, 'Event'), h('th', { style: { width: '20%' } }, 'Date'),
        h('th', { style: { width: '36%' } }, 'Place'), h('th', 'Details / note'), h('th', { style: { width: '78px' } }, ''))));
      const tb = h('tbody');
      rows.forEach((r, i) => {
        const sel = h('select.f', {}, types.concat(types.includes(r.type) ? [] : [r.type]).map(tp => h('option', { value: tp, selected: tp === r.type }, FT.EVENT_LABELS[tp] || tp)));
        const kind = h('input.f', { type: 'text', value: r.kind || '', placeholder: 'What kind of event?', style: { marginTop: '3px', display: r.type === 'EVEN' || r.type === 'FACT' ? '' : 'none' } });
        sel.addEventListener('change', () => { r.type = sel.value; kind.style.display = r.type === 'EVEN' || r.type === 'FACT' ? '' : 'none'; });
        kind.addEventListener('input', () => { r.kind = kind.value; });
        const d = dateInput(r.date);
        d.inp.addEventListener('input', () => { r.date = d.inp.value; });
        d.inp.addEventListener('change', () => { r.date = d.inp.value; });
        d.inp.addEventListener('blur', () => { r.date = d.inp.value; });
        const place = h('input.f', { type: 'text', value: r.place || '', list: 'ft-places', placeholder: 'Town, County, Country' });
        place.addEventListener('input', () => { r.place = place.value; });
        const value = h('input.f', { type: 'text', value: r.value || '', placeholder: { OCCU: 'Occupation', RESI: 'Address', EDUC: 'School', RELI: 'Religion', TITL: 'Title' }[r.type] || 'Details' });
        value.addEventListener('input', () => { r.value = value.value; });
        const note = h('textarea.f', { placeholder: 'Note about this event', style: { minHeight: '34px', marginTop: '3px', display: r.note ? '' : 'none' } }, r.note || '');
        note.addEventListener('input', () => { r.note = note.value; });
        tb.appendChild(h('tr',
          h('td', sel, kind),
          h('td', d.el),
          h('td', place),
          h('td', value, note),
          h('td', { style: { whiteSpace: 'nowrap' } },
            h('button.iconbtn', { type: 'button', title: 'Add a note', onclick: () => { note.style.display = ''; note.focus(); } }, '📝'),
            h('button.iconbtn', { type: 'button', title: 'Move up', disabled: i === 0, onclick: () => { rows.splice(i - 1, 0, rows.splice(i, 1)[0]); draw(); } }, '▲'),
            h('button.iconbtn.del', { type: 'button', title: 'Remove this event', onclick: () => { rows.splice(i, 1); draw(); } }, '✕'))));
      });
      table.appendChild(tb);
      if (rows.length) wrap.appendChild(table);
      const quick = types.slice(0, types === FT.FAMILY_EVENT_TYPES ? 2 : 5);
      wrap.appendChild(h('div', { style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h('span.muted', 'Add:'),
        quick.map(tp => h('button.btn.small', { type: 'button', onclick: () => { rows.push({ type: tp }); draw(); focusLastDate(wrap); } }, FT.EVENT_LABELS[tp])),
        h('button.btn.small', { type: 'button', onclick: () => { rows.push({ type: types[quick.length] || 'EVEN' }); draw(); } }, 'Other…')));
    };
    draw();
    return {
      el: wrap,
      get: () => rows.map(r => {
        const e = { type: r.type };
        const date = Dates.normalize(r.date || '');
        if (date) e.date = date;
        if ((r.place || '').trim()) e.place = r.place.trim();
        if ((r.value || '').trim()) e.value = r.value.trim();
        if ((r.note || '').trim()) e.note = r.note.trim();
        if ((r.type === 'EVEN' || r.type === 'FACT') && (r.kind || '').trim()) e.kind = r.kind.trim();
        if (r.citations) e.citations = r.citations;
        if (r.extra) e.extra = r.extra;
        return e;
      }),
    };
  }
  function focusLastDate(wrap) {
    const rows = wrap.querySelectorAll('tbody tr');
    const last = rows[rows.length - 1];
    if (last) { const i = last.querySelectorAll('input')[1]; if (i) i.focus(); }
  }

  function notesEditor(notes) {
    let list = notes.slice();
    const wrap = h('div');
    const draw = () => {
      clear(wrap);
      list.forEach((n, i) => {
        const ta = h('textarea.f', { rows: Math.min(10, Math.max(3, n.split('\n').length + 1)) }, n);
        ta.addEventListener('input', () => { list[i] = ta.value; });
        wrap.appendChild(h('div', { style: { display: 'flex', gap: '6px', marginBottom: '6px' } }, ta,
          h('button.iconbtn.del', { type: 'button', title: 'Remove this note', onclick: () => { list.splice(i, 1); draw(); } }, '✕')));
      });
      wrap.appendChild(h('button.btn.small', { type: 'button', onclick: () => { list.push(''); draw(); const t = wrap.querySelectorAll('textarea'); t[t.length - 1].focus(); } }, '+ Add note'));
    };
    draw();
    return { el: wrap, get: () => list.map(x => x.trim()).filter(Boolean) };
  }

  // ---------------- person ----------------
  function buildForm(app, person, defaults) {
    const src = person ? JSON.parse(JSON.stringify(person)) : Object.assign(FT.blankPerson(''), JSON.parse(JSON.stringify(defaults || {})));
    if (!src.names || !src.names.length) src.names = [{ type: 'birth', given: '', surname: '', prefix: '', suffix: '' }];
    let names = src.names.map(n => Object.assign({ type: 'birth', given: '', surname: '', prefix: '', suffix: '' }, n));

    const namesWrap = h('div');
    const drawNames = () => {
      clear(namesWrap);
      const tb = h('tbody');
      names.forEach((n, i) => {
        const type = h('select.f', {}, [['birth', 'Name'], ['aka', 'Also known as'], ['married', 'Married name']].map(([v, l]) => h('option', { value: v, selected: n.type === v, disabled: i === 0 && v !== 'birth' }, l)));
        type.disabled = i === 0;
        type.addEventListener('change', () => { n.type = type.value; });
        const field = (k, ph, w) => { const x = h('input.f', { type: 'text', value: n[k] || '', placeholder: ph, style: w ? { width: w } : null }); x.addEventListener('input', () => { n[k] = x.value; }); return x; };
        tb.appendChild(h('tr',
          h('td', { style: { width: '17%' } }, type),
          h('td', { style: { width: '36%' } }, field('given', 'Given names')),
          h('td', { style: { width: '27%' } }, field('surname', 'Surname')),
          h('td', field('suffix', 'Jr, III…')),
          h('td', { style: { width: '40px' } }, i === 0 ? null : h('button.iconbtn.del', { type: 'button', title: 'Remove this name', onclick: () => { names.splice(i, 1); drawNames(); } }, '✕'))));
      });
      namesWrap.append(h('table.edit', h('thead', h('tr', h('th', ''), h('th', 'Given names'), h('th', 'Surname'), h('th', 'Suffix'), h('th', ''))), tb),
        h('button.btn.small', { type: 'button', style: { marginTop: '4px' }, onclick: () => { names.push({ type: 'aka', given: '', surname: '' }); drawNames(); } }, '+ Other name (married name, also known as…)'));
    };
    drawNames();

    const nick = h('input.f', { type: 'text', value: src.nick || '', placeholder: 'e.g. Tom' });
    const title = h('input.f', { type: 'text', value: src.title || '', placeholder: 'e.g. Dr, Rev, Sir' });
    const sexSel = h('select.f', {}, [['M', 'Male'], ['F', 'Female'], ['U', 'Unknown']].map(([v, l]) => h('option', { value: v, selected: (src.sex || 'U') === v }, l)));
    const priv = h('input', { type: 'checkbox', checked: !!src.private });
    const evs = eventTable(app, src.events || [], FT.PERSON_EVENT_TYPES);
    const notes = notesEditor(src.notes || []);

    const el = h('div',
      h('div.form-sec', h('h4', 'Names'), namesWrap,
        h('div.form-row', { style: { marginTop: '8px' } },
          h('label.lab', 'Sex'), sexSel,
          h('label.lab', { style: { marginLeft: '12px' } }, 'Nickname'), nick,
          h('label.lab', { style: { marginLeft: '12px', minWidth: 0 } }, 'Title'), title,
          h('label', { style: { marginLeft: '12px' }, title: 'Private people can be left out when exporting' }, priv, ' Private'))),
      h('div.form-sec', h('h4', 'Events'), evs.el),
      h('div.form-sec', h('h4', 'Notes'), notes.el));

    return {
      el,
      focus: () => { const i = el.querySelector('input[placeholder="Given names"]'); if (i) i.focus(); },
      getFields: () => ({
        names: names.map(n => ({ type: n.type, given: (n.given || '').trim(), surname: (n.surname || '').trim(), prefix: (n.prefix || '').trim(), suffix: (n.suffix || '').trim(), extra: n.extra }))
          .filter((n, i) => i === 0 || n.given || n.surname),
        sex: sexSel.value, nick: nick.value.trim(), title: title.value.trim(), private: priv.checked,
        events: evs.get(), notes: notes.get(),
      }),
    };
  }

  const PersonEditor = {
    buildForm,
    /** Edit (pid) or create (pid=null). Resolves the new field values, or null if cancelled. */
    open(app, pid, opts) {
      opts = opts || {};
      const t = app.tree;
      const person = pid ? t.person(pid) : null;
      const form = buildForm(app, person, opts.defaults);
      const original = JSON.stringify(form.getFields());
      return new Promise((resolve) => {
        const finish = (close) => close(form.getFields());
        const d = dialog({
          title: opts.title || (person ? 'Edit ' + t.displayName(person) : 'New person'),
          onClose: (r) => resolve(r || null),
          onEnter: finish,
          cancel: async (close) => {
            if (JSON.stringify(form.getFields()) !== original && !(await FT.UI.confirm('Discard changes?', 'You have changed this person. Close without keeping the changes?', 'Discard', true))) return;
            close(null);
          },
          buttons: [
            { label: 'Cancel', action: (close) => d && d.cancelBtn(close) },
            { label: person ? 'Save' : 'Add person', primary: true, action: finish },
          ],
        });
        d.cancelBtn = async (close) => {
          if (JSON.stringify(form.getFields()) !== original && !(await FT.UI.confirm('Discard changes?', 'You have changed this person. Close without keeping the changes?', 'Discard', true))) return;
          close(null);
        };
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
      const evs = eventTable(app, f.events, FT.FAMILY_EVENT_TYPES);
      const notes = notesEditor(f.notes);
      const spouseWrap = h('div'), kidsWrap = h('div');

      const drawSpouses = () => {
        clear(spouseWrap);
        // Two partner slots; either may hold a person of any sex, so label by the person
        for (const role of ['husband', 'wife']) {
          const id = role === 'husband' ? husband : wife;
          const label = id ? t.spouseLabel(t.person(id)) : 'Spouse';
          spouseWrap.appendChild(h('div.form-row',
            h('label.lab', label), id ? h('span', { style: { minWidth: '260px' } }, t.displayName(id), ' ', h('span.years', t.lifespan(id))) : h('span.muted', { style: { minWidth: '260px' } }, 'none'),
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
          const sel = h('select.f', {}, PEDI.map(([v, l]) => h('option', { value: v, selected: k.pedi === v }, l)));
          sel.addEventListener('change', () => { k.pedi = sel.value; });
          kidsWrap.appendChild(h('div.form-row',
            h('span', { style: { width: '2em' }, class: 'muted' }, (i + 1) + '.'),
            h('span', { style: { minWidth: '280px' } }, t.displayName(k.id), ' ', h('span.years', t.lifespan(k.id))),
            sel,
            h('button.iconbtn', { type: 'button', title: 'Move up', disabled: i === 0, onclick: () => { kids.splice(i - 1, 0, kids.splice(i, 1)[0]); drawKids(); } }, '▲'),
            h('button.iconbtn', { type: 'button', title: 'Move down', disabled: i === kids.length - 1, onclick: () => { kids.splice(i + 1, 0, kids.splice(i, 1)[0]); drawKids(); } }, '▼'),
            h('button.iconbtn.del', { type: 'button', title: 'Remove from this family (the person is not deleted)', onclick: () => { kids.splice(i, 1); drawKids(); } }, '✕')));
        });
        if (kids.length > 1) kidsWrap.appendChild(h('button.btn.small', { type: 'button', onclick: () => {
          kids.sort((a, b) => Dates.compare((t.birth(t.person(a.id)) || {}).date, (t.birth(t.person(b.id)) || {}).date)); drawKids();
        } }, 'Sort by birth date'));
      };
      drawSpouses(); drawKids();

      return new Promise((resolve) => {
        const finish = (close) => {
          if (!husband && !wife && !kids.length) {
            FT.UI.toast('A family needs at least one person. Use "Delete family" instead.', true);
            return;
          }
          close({ events: evs.get(), notes: notes.get(), husband, wife, children: kids });
        };
        const d = dialog({
          title: 'Edit family: ' + [husband, wife].filter(Boolean).map(id => t.displayName(id)).join(' & '),
          onClose: (r) => resolve(r || null), onEnter: finish,
          buttons: [
            { label: 'Delete family…', danger: true, left: true, action: async (close) => {
              if (await FT.UI.confirm('Delete family', 'Delete this family group? The people stay in the tree; only the links between them (marriage and children) are removed.\n\nYou can undo this with Ctrl+Z.', 'Delete family', true)) {
                close(null); t.deleteFamily(fid);
              }
            } },
            { label: 'Cancel', action: (close) => close(null) },
            { label: 'Save', primary: true, action: finish },
          ],
        });
        d.body.append(
          h('div.form-sec', h('h4', 'Couple'), spouseWrap),
          h('div.form-sec', h('h4', 'Marriage and other events'), evs.el),
          h('div.form-sec', h('h4', 'Children'), kidsWrap),
          h('div.form-sec', h('h4', 'Notes'), notes.el));
      });
    },
  };

  FT.PersonEditor = PersonEditor;
  FT.FamilyEditor = FamilyEditor;
})(window);
