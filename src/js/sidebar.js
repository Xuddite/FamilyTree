/* sidebar.js — the list of people beside every view: everyone, those looked at recently, or bookmarks,
 * with a short summary of the highlighted person's life under it, and the births, marriages and deaths on today's date.
 * Drag its edge to make it wider or narrower; the "Names" button hides it. In a small window it gives up room by itself: first
 * "On this day" and the life summary are closed, and if the view beside it would be too narrow, the whole list is. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, act, clear, nameText, SEX_MARK } = FT.UI;
  const Dates = FT.Dates;

  const MIN_W = 190, START_W = 290, KEY = 'ft.sidebar';
  const VIEW_W = 560; // the least a view needs beside it
  const ROWS = 17, SUMMARY = 8.5, DAY = 5; // the least height of the list (10 people) and of what is under it, as times the size of the text
  const LISTS = [['all', 'Everyone'], ['recent', 'Recent'], ['bookmarks', 'Bookmarks']];
  const EMPTY = { all: 'No matches.', recent: 'Recently viewed people appear here.', bookmarks: 'No bookmarks yet. Right-click a name to add one.' };

  const sb = {
    st: { w: START_W, hidden: false, list: 'all', summary: true, day: true },
    drawn: null, // what the list was last drawn from
    anyway: false, // opened with the button in a window that is too narrow for it
    kept: { summary: false, day: false }, // opened by hand where there is no room for them
    up: { summary: true, day: true }, // open now

    build(app) {
      this.app = app;
      try { Object.assign(this.st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* start with the standard ones */ }
      const { namesAtStart, sideStart } = FT.Prefs.values;
      if (namesAtStart !== 'last') this.st.hidden = namesAtStart === 'closed';
      if (sideStart !== 'last') this.st.list = sideStart;
      this.el = document.getElementById('side');
      this.search = h('input#sb-search', { type: 'search', placeholder: 'Find a person…  (Ctrl+F)', autocomplete: 'off' });
      this.search.addEventListener('input', () => this.draw());
      this.search.addEventListener('keydown', (e) => {
        const first = this.list.querySelector('.sb-row');
        if (e.key === 'Escape') { this.search.value = ''; this.draw(); }
        else if (e.key === 'Enter' && first) app.jumpTo(first.dataset.pid);
        else if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
      });
      this.tabs = LISTS.map(([k, label]) => h('button', { onclick: () => { this.st.list = k; this.save(); this.draw(); }, 'data-list': k }, label));
      this.list = h('div.sb-list', { role: 'listbox', 'aria-label': 'People' });
      this.list.addEventListener('keydown', (e) => {
        const row = e.target.closest('.sb-row');
        const to = row && { ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling || this.search, Home: this.list.firstElementChild, End: this.list.lastElementChild }[e.key];
        if (to) { e.preventDefault(); to.focus(); }
      });
      const grip = h('div.sb-grip', { role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Names sidebar width',
        title: 'Drag to resize · double-click to reset',
        onmousedown: (e) => this.drag(e), ondblclick: () => this.setWidth(START_W, true),
        onkeydown: (e) => { const by = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (by) { e.preventDefault(); this.setWidth(this.width() + by * this.side(), true); } } });
      this.el.append(grip, h('div.sb-lists', this.tabs), this.search, h('div.sb-head', h('span', 'Name'), h('span', 'Born'), h('span', 'Died')), this.list, this.buildSummary(), this.buildDay());
      this.setWidth(this.st.w);
    },

    /** 1 if the list is on the right, -1 on the left: which way its edge moves to make it wider */
    side() { return FT.Prefs.values.sideList === 'left' ? -1 : 1; },
    save() { localStorage.setItem(KEY, JSON.stringify(this.st)); },
    /** The width used: what was chosen, as far as the window has room for it. */
    width() { return Math.max(MIN_W, Math.min(this.st.w, Math.round(root.innerWidth * 0.45), this.anyway ? Infinity : root.innerWidth - VIEW_W)); },
    /** Is the window so narrow that the view would have no room beside the list? */
    cramped() { return root.innerWidth - MIN_W < VIEW_W; },
    setWidth(w, done) {
      this.st.w = Math.max(MIN_W, Math.round(w));
      this.fit();
      if (done) { this.st.w = this.width(); this.save(); this.app.relayout(); }
    },
    fit() { document.body.style.setProperty('--side-w', this.width() + 'px'); },
    /** The window has another size */
    resized() {
      if (!this.cramped()) this.anyway = false;
      const high = root.innerHeight;
      if (high !== this.high) { this.high = high; this.kept = { summary: false, day: false }; }
      this.fit();
      if (this.shown() === document.body.classList.contains('no-side')) this.app.render(); // it closes or comes back
      else if (this.shown()) { this.fitParts(); this.drawSummary(); this.drawDay(); }
    },
    drag(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      const x0 = e.clientX, w0 = this.width();
      document.body.classList.add('col-resizing');
      const move = (ev) => this.setWidth(w0 + (x0 - ev.clientX) * this.side());
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('col-resizing');
        this.setWidth(this.width(), true);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    },

    toggle() {
      if (this.shown()) { if (this.anyway) this.anyway = false; else this.st.hidden = true; }
      else { this.st.hidden = false; this.anyway = this.cramped(); }
      this.save();
      this.app.render();
    },
    /** The Name List already shows everyone, and needs the width. */
    shown() { return !this.st.hidden && !!this.app.tree && this.app.view !== 'namelist' && (this.anyway || !this.cramped()); },

    render() {
      document.body.classList.toggle('no-side', !this.shown());
      this.fit();
      if (this.shown()) { this.fitParts(); this.drawSummary(); this.drawDay(); this.draw(); } // the list last: it scrolls to the current person in the room that is left
    },

    /** Which of the two parts under the list are open: both, unless the list would then show fewer than 10 people */
    fitParts() {
      const em = parseFloat(getComputedStyle(this.list).fontSize), { st, kept } = this;
      const room = (this.el.clientHeight - this.list.offsetTop - this.sumHead.offsetHeight - this.dayHead.offsetHeight - 2) / em - ROWS;
      const summary = st.summary && (kept.summary || room >= SUMMARY), left = room - (summary ? SUMMARY : 0);
      this.up = { summary, day: st.day && (kept.day || left >= DAY) };
      this.el.classList.toggle('crowded', (summary && room < SUMMARY) || (this.up.day && left < DAY));
    },
    /** Open or close one of them by hand */
    flip(part) {
      this.st[part] = this.kept[part] = !this.up[part];
      this.save();
      this.fitParts();
      this.drawSummary();
      this.drawDay();
    },

    // ---------- life summary ----------
    buildSummary() {
      this.sumBody = h('div.sb-sum-body', { id: 'sb-sum' });
      this.sumMark = h('span', { 'aria-hidden': 'true' });
      this.sumHead = h('button.sb-sum-head', { 'aria-controls': 'sb-sum', title: 'Show or hide the life summary',
        onclick: () => this.flip('summary') }, 'Life summary', this.sumMark);
      return this.sum = h('div.sb-sum', this.sumHead, this.sumBody);
    },

    /** About whoever is highlighted. It always has the same height, so the list above doesn't move. */
    drawSummary() {
      if (!this.shown()) return;
      const app = this.app, p = app.tree.person(app.selected), open = this.up.summary;
      this.sum.classList.toggle('open', open);
      this.sumHead.setAttribute('aria-expanded', String(open));
      this.sumMark.textContent = open ? '▾' : '▴';
      if (!open || !p) { clear(this.sumBody); this.sumFor = null; return; }
      const top = this.sumFor === p.id ? this.sumBody.scrollTop : 0;
      clear(this.sumBody).append(...this.summary(p));
      this.sumBody.scrollTop = top;
      this.sumFor = p.id;
    },

    summary(p) {
      const app = this.app, t = app.tree;
      const view = app.view === 'sources' ? 'individual' : undefined; // the list of sources isn't about a person
      const link = (x, opts) => FT.UI.personLink(app, x, Object.assign({ view, sex: false, star: false, years: false }, opts));
      const row = (label, ...what) => h('tr', h('th', label), h('td', what));
      const count = (n, one, many) => (n ? n + ' ' + (n === 1 ? one : many || one + 's') : '');
      const events = FT.V.lifeEvents(t, p.id).map(({ e, fam }) => row(FT.eventLabel(e),
        FT.happened(e) ? FT.V.eventText(e) : h('span.muted', 'not confirmed'), fam && fam.spouse ? h('span.muted', ' · with ' + nameText(t, fam.spouse)) : null));
      const pf = t.parentSets(p.id)[0], sibs = t.siblingList(p.id).length;
      const family = [
        ...(pf ? [pf.father, pf.mother] : []).filter(Boolean).map(x => row(t.parentLabel(x), link(x))),
        ...t.spouseFamilies(p.id).map(sf => {
          const kids = t.children(sf.fam).filter(c => !t.addedParents(c.id, p.id).some(a => a.fam === sf.fam)).length; // (not again under a step-parent)
          return row(sf.family.notMarried ? 'Partner' : t.spouseLabel(sf.spouse), link(sf.spouse, { blank: 'unknown' }), kids ? h('span.muted', ' · ' + count(kids, 'child', 'children')) : null);
        }),
        sibs ? row('Siblings', String(sibs)) : null,
      ].filter(Boolean);
      const more = [count(p.notes.length, 'note'), count(FT.Sources.count(t, p.id), 'source'), FT.MediaFiles.count(t.photos(p)).replace(', ', ' · ')].filter(Boolean).join(' · ');
      return [h('div.sb-sum-name', link(p, { view: 'individual', years: true })),
        h('div.muted', more || 'No notes or sources.'),
        events.length ? h('table.facts', events) : h('div.muted', 'No events recorded.'),
        family.length ? h('table.facts', family) : h('div.muted', 'No family recorded.')];
    },

    // ---------- on this day ----------
    now: () => new Date(),
    buildDay() {
      this.dayBody = h('div.sb-sum-body', { id: 'sb-day' });
      this.dayTitle = h('span');
      this.dayMark = h('span', { 'aria-hidden': 'true' });
      this.dayHead = h('button.sb-sum-head', { 'aria-controls': 'sb-day', title: 'Show or hide births, marriages and deaths on this day',
        onclick: () => this.flip('day') }, this.dayTitle, this.dayMark);
      return this.day = h('div.sb-sum.sb-day', this.dayHead, this.dayBody);
    },

    drawDay() {
      if (!this.shown()) return;
      const app = this.app, t = app.tree, open = this.up.day, now = this.now(), view = app.view === 'sources' ? 'individual' : undefined;
      this.day.classList.toggle('open', open);
      this.dayHead.setAttribute('aria-expanded', String(open));
      this.dayMark.textContent = open ? '▾' : '▴';
      const key = [t.edits, FT.Prefs.edits, now.toDateString(), view].join('|');
      if (this.dayFor && this.dayFor.tree === t && this.dayFor.key === key) return;
      this.dayFor = { tree: t, key };
      const list = t.onThisDay(now), DID = { BIRT: 'born', MARR: 'married', DEAT: 'died' };
      const ago = (y) => { const n = now.getFullYear() - y; return n === 0 ? ' this year' : ` ${n} ${n === 1 ? 'year' : 'years'} ago`; };
      this.dayTitle.textContent = `On this day, ${Dates.display(now.getDate() + ' ' + Dates.MONTHS[now.getMonth()])} (${list.length})`;
      clear(this.dayBody).append(list.length ? h('table.facts', list.map(x => h('tr', h('th', x.year === null ? '' : Dates.yearText(x.year)),
        h('td', x.people.map((p, i) => [i ? ' & ' : '', FT.UI.personLink(app, p, { view, sex: false, star: false, years: false })]),
          h('span.muted', ' · ' + DID[x.type] + (x.year === null ? '' : ago(x.year)))))))
        : h('div.muted', 'No births, marriages or deaths on this day.'));
      this.dayBody.scrollTop = 0;
    },

    draw() {
      const app = this.app, t = app.tree, mode = this.st.list, q = this.search.value.trim();
      for (const b of this.tabs) b.setAttribute('aria-pressed', String(b.dataset.list === mode));
      const ids = mode === 'all' ? null : (mode === 'recent' ? app.recentPeople || [] : t.data.bookmarks).filter(id => t.person(id));
      const key = [t.edits, FT.Prefs.edits, mode, q, ids].join('|');
      const same = this.drawn && this.drawn.tree === t && this.drawn.key === key;
      if (!same) {
        const people = q ? FT.UI.findPeople(t, q) : mode === 'all' ? FT.UI.byName(t, t.people()) : ids.map(id => t.person(id));
        const list = q && ids ? people.filter(p => ids.includes(p.id)) : people;
        const top = this.drawn && this.drawn.tree === t && this.drawn.mode === mode && this.drawn.q === q ? this.list.scrollTop : 0;
        clear(this.list).append(...list.map(p => this.row(p, q)));
        if (!list.length) this.list.appendChild(h('div.sb-empty', q ? EMPTY.all : EMPTY[mode]));
        this.list.scrollTop = top;
        this.drawn = { tree: t, key, mode, q };
      }
      const old = this.list.querySelector('.sb-row.sel'), now = app.current && this.list.querySelector('[data-pid="' + app.current + '"]');
      if (old && old !== now) { old.classList.remove('sel'); old.removeAttribute('aria-selected'); old.tabIndex = -1; }
      const start = now || this.list.querySelector('.sb-row');
      if (start) start.tabIndex = 0; // Tab goes to the current person; the arrow keys go on from there
      if (now && (old !== now || !same)) {
        now.classList.add('sel');
        now.setAttribute('aria-selected', 'true');
        const l = this.list, y = now.offsetTop - l.offsetTop;
        if (y < l.scrollTop || y + now.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = y - l.clientHeight / 2;
      }
    },

    /** q: what was typed, if they were searched for */
    row(p, q) {
      const app = this.app, t = app.tree;
      const year = (e) => { const y = e && Dates.year(e.date); return y ? Dates.yearText(y) : ''; };
      return h('div.sb-row', { ...act(() => app.jumpTo(p.id)), role: 'option', tabindex: '-1', 'data-pid': p.id, title: [nameText(t, p), t.lifespan(p), p.id].filter(Boolean).join(' · '),
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, p.id, e.clientX, e.clientY); } },
      h('span.nm', h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || ' '), FT.Alerts.mark(t, p), FT.UI.listName(t, p), q ? FT.UI.foundBy(t, p, q) : null, FT.UI.numberMark(p), t.meta.homePerson === p.id ? h('span.home-star', ' ★') : null),
      h('span', year(t.birth(p))), h('span', year(t.death(p))));
    },
  };

  FT.Sidebar = sb;
})(window);
