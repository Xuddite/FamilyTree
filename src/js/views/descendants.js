/* views/descendants.js — everyone descended from the current person, as a collapsible outline. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, personLink } = FT.UI;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const st = app.viewState.descendants || (app.viewState.descendants = { gens: 4 });
    const collapsed = app._descCollapsed || (app._descCollapsed = new Set());
    let count = 0;
    const seen = new Set();

    const tools = h('div.tools', h('span.muted', 'Generations'),
      [2, 3, 4, 6, 10, 99].map(n => h('button.btn.small' + (n === st.gens ? '.primary' : ''), { onclick: () => { st.gens = n; collapsed.clear(); app.saveViewState(); app.render(); } }, n === 99 ? 'All' : String(n))),
      h('button.btn.small', { onclick: () => { collapsed.clear(); app.render(); } }, 'Expand all'));
    el.appendChild(h('div.view-head', h('h1', 'Descendants of ', t.displayName(pid)), tools));

    function node(p, gen, via, pedi) {
      const loop = seen.has(p.id);
      if (!loop) count++;
      seen.add(p.id);
      const fams = t.spouseFamilies(p.id);
      const hasKids = fams.some(sf => sf.family.children.length);
      const key = (via || '') + '>' + p.id;
      const isCollapsed = collapsed.has(key);
      const canGo = gen < st.gens && hasKids && !loop;
      const li = h('li');
      li.appendChild(h('div.row',
        canGo ? h('button.tog', { title: isCollapsed ? 'Show children' : 'Hide children', onclick: () => { isCollapsed ? collapsed.delete(key) : collapsed.add(key); app.render(); } }, isCollapsed ? '▶' : '▼') : h('span.tog', ''),
        h('span.gen', String(gen)),
        personLink(app, p),
        pedi ? h('span.tagpill', pedi) : null,
        loop ? h('span.tagpill.warn', 'appears more than once') : null,
        !canGo && hasKids && !loop ? h('span.muted', ' … more') : null));
      for (const sf of fams) {
        li.appendChild(h('div.sp', !t.event(sf.family, 'MARR') && (sf.family.notMarried || !sf.spouse) ? 'with ' : 'm. ', personLink(app, sf.spouse, { blank: 'unknown spouse' }), marriageYear(t, sf.family)));
        if (canGo && !isCollapsed && sf.family.children.length) {
          const ul = h('ul');
          for (const c of t.children(sf.fam)) ul.appendChild(node(c, gen + 1, key, FT.V.pediLabel(t.childPedi(c.id, sf.fam))));
          li.appendChild(ul);
        }
      }
      return li;
    }

    const tree = h('div.desc.panel', h('ul', node(t.person(pid), 1, '')));
    el.appendChild(tree);
    el.querySelector('.view-head h1').appendChild(h('span.muted', { style: { fontSize: '.7em', marginLeft: '10px' } }, count + ' people shown'));
  }

  function marriageYear(t, f) {
    const m = t.event(f, 'MARR');
    const y = m ? FT.Dates.year(m.date) : null;
    const div = t.event(f, 'DIV');
    const notMarried = f.notMarried && !m;
    return h('span.years', (y ? ' (' + y + ')' : '') + (notMarried ? ' — not married' : '') + (div ? ' — divorced' : ''));
  }

  FT.Views.descendants = { label: 'Descendants', icon: '⤵', render };
})(window);
