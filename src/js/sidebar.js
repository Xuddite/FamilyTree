/* sidebar.js — the list of people beside every view: everyone, those looked at recently, or bookmarks.
 * Drag its edge to make it wider or narrower; the "Names" button hides it. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, act, clear, SEX_MARK } = FT.UI;
  const Dates = FT.Dates;

  const MIN_W = 190, START_W = 290, KEY = 'ft.sidebar';
  const LISTS = [['all', 'Everyone'], ['recent', 'Recent'], ['bookmarks', 'Bookmarks']];
  const EMPTY = { all: 'Nobody matches.', recent: 'People you look at are listed here.', bookmarks: 'Right-click a name and choose Bookmark.' };

  const sb = {
    st: { w: START_W, hidden: false, list: 'all' },
    drawn: null, // what the list was last drawn from

    build(app) {
      this.app = app;
      try { Object.assign(this.st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* start with the standard ones */ }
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
      const grip = h('div.sb-grip', { role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Width of the list of names',
        title: 'Drag to change the width · double-click for the standard width',
        onmousedown: (e) => this.drag(e), ondblclick: () => this.setWidth(START_W, true),
        onkeydown: (e) => { const by = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (by) { e.preventDefault(); this.setWidth(this.width() + by, true); } } });
      this.el.append(grip, h('div.sb-lists', this.tabs), this.search, h('div.sb-head', h('span', 'Name'), h('span', 'Born'), h('span', 'Died')), this.list);
      this.setWidth(this.st.w);
    },

    save() { localStorage.setItem(KEY, JSON.stringify(this.st)); },
    /** The width used: what was chosen, as far as the window has room for it. */
    width() { return Math.max(MIN_W, Math.min(this.st.w, Math.round(root.innerWidth * 0.45))); },
    setWidth(w, done) {
      this.st.w = Math.max(MIN_W, Math.round(w));
      this.fit();
      if (done) { this.st.w = this.width(); this.save(); this.app.relayout(); }
    },
    fit() { document.body.style.setProperty('--side-w', this.width() + 'px'); },
    drag(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      const x0 = e.clientX, w0 = this.width();
      document.body.classList.add('col-resizing');
      const move = (ev) => this.setWidth(w0 + x0 - ev.clientX);
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('col-resizing');
        this.setWidth(this.width(), true);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    },

    toggle() { this.st.hidden = !this.st.hidden; this.save(); this.app.render(); },
    /** The Name List already shows everyone, and needs the width. */
    shown() { return !this.st.hidden && !!this.app.tree && this.app.view !== 'namelist'; },

    render() {
      document.body.classList.toggle('no-side', !this.shown());
      this.fit();
      if (this.shown()) this.draw();
    },

    draw() {
      const app = this.app, t = app.tree, mode = this.st.list, q = this.search.value.trim();
      for (const b of this.tabs) b.setAttribute('aria-pressed', String(b.dataset.list === mode));
      const ids = mode === 'all' ? null : (mode === 'recent' ? app.recentPeople || [] : t.data.bookmarks).filter(id => t.person(id));
      const key = [t.edits, mode, q, ids].join('|');
      const same = this.drawn && this.drawn.tree === t && this.drawn.key === key;
      if (!same) {
        const people = q ? FT.UI.findPeople(t, q) : mode === 'all' ? FT.UI.byName(t, t.people()) : ids.map(id => t.person(id));
        const list = q && ids ? people.filter(p => ids.includes(p.id)) : people;
        const top = this.drawn && this.drawn.tree === t && this.drawn.mode === mode && this.drawn.q === q ? this.list.scrollTop : 0;
        clear(this.list).append(...list.map(p => this.row(p)));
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

    row(p) {
      const app = this.app, t = app.tree, n = t.sortName(p);
      const year = (e) => { const y = e && Dates.year(e.date); return y ? Dates.yearText(y) : ''; };
      const name = [n.surname, n.given].filter(Boolean).join(', ') || '(no name)';
      return h('div.sb-row', { ...act(() => app.jumpTo(p.id)), role: 'option', tabindex: '-1', 'data-pid': p.id, title: [t.displayName(p), t.lifespan(p), p.id].filter(Boolean).join(' · '),
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, p.id, e.clientX, e.clientY); } },
      h('span.nm', h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || ' '), name, t.meta.homePerson === p.id ? h('span.home-star', ' ★') : null),
      h('span', year(t.birth(p))), h('span', year(t.death(p))));
    },
  };

  FT.Sidebar = sb;
})(window);
