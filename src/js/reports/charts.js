/* reports/charts.js — drawn charts: the pedigree chart for paper, box charts (ancestors, descendants, hourglass, bow-tie) and
 * fan charts, on one page, over several sheets to join, or on one large page.
 *
 * Everything is in millimetres. A drawing is a list of shapes:
 *   { k: 'rect', x, y, w, h, r, fill, stroke, sw, dash }      { k: 'line', x1, y1, x2, y2, stroke, sw }
 *   { k: 'path', d, fill, stroke, sw, box: [x1, y1, x2, y2] }  box: the room it takes up
 *   { k: 'text', x, y, size, text, bold, italic, fill, anchor, turn, max }  y: the foot of the letters; turn: degrees; max: shortened to fit
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../model.js') : root.FT;
  const Dates = isNode ? require('../dates.js') : root.FT.Dates;
  const D = isNode ? require('./doc.js') : root.FT.Doc;
  const { plural } = isNode ? require('./reports.js') : root.FT.Reports;
  const { bold, pageSize } = D;

  const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const LINE = '#6b6b6b', INK = '#1c1c1c', SOFT = '#4a4a4a';

  // ---------- how wide words are ----------
  let pen = null;
  function guess(text, size, heavy) { let w = 0; for (const c of text) w += /[ilj.,;:'’|!()[\]]/.test(c) ? 0.29 : /[mwMW@]/.test(c) ? 0.88 : /[A-Z0-9]/.test(c) ? 0.61 : c.codePointAt(0) > 0x2E7F ? 1 : 0.53; return w * size * (heavy ? 1.07 : 1); }
  function widthOf(text, size, heavy) {
    if (isNode) return guess(text, size, heavy);
    pen = pen || document.createElement('canvas').getContext('2d');
    pen.font = (heavy ? '600 ' : '') + '100px ' + FONT;
    return pen.measureText(text).width * size / 100;
  }
  function shorten(text, max, size, heavy) {
    if (widthOf(text, size, heavy) <= max) return text;
    const letters = Array.from(text);
    let lo = 0, hi = letters.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (widthOf(letters.slice(0, mid).join('').trimEnd() + '…', size, heavy) <= max) lo = mid; else hi = mid - 1; }
    return lo ? letters.slice(0, lo).join('').trimEnd() + '…' : '';
  }
  /** Text on at most `lines` lines, the last one shortened if it has to be */
  function wrap(text, max, size, heavy, lines) {
    const out = [];
    let words = text.split(' ');
    while (words.length && out.length < lines - 1) {
      let n = 1;
      while (n < words.length && widthOf(words.slice(0, n + 1).join(' '), size, heavy) <= max) n++;
      out.push(shorten(words.slice(0, n).join(' '), max, size, heavy));
      words = words.slice(n);
    }
    if (words.length) out.push(shorten(words.join(' '), max, size, heavy));
    return out;
  }

  // ---------- drawing ----------
  const esc = (s) => M.allowedText(String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (n) => String(Math.round(n * 100) / 100);
  function drawn(s) {
    const line = `${s.stroke && s.stroke !== 'none' ? ` stroke="${s.stroke}" stroke-width="${num(s.sw || 0.25)}"` : ''}${s.dash ? ' stroke-dasharray="1 0.8"' : ''}`;
    if (s.k === 'rect') return `<rect x="${num(s.x)}" y="${num(s.y)}" width="${num(s.w)}" height="${num(s.h)}"${s.r ? ` rx="${s.r}"` : ''} fill="${s.fill || 'none'}"${line}/>`;
    if (s.k === 'line') return `<line x1="${num(s.x1)}" y1="${num(s.y1)}" x2="${num(s.x2)}" y2="${num(s.y2)}"${line}/>`;
    if (s.k === 'path') return `<path d="${s.d}" fill="${s.fill || 'none'}"${line}/>`;
    const text = s.max ? shorten(s.text, s.max, s.size, s.bold) : s.text;
    return `<text x="${num(s.x)}" y="${num(s.y)}" font-size="${num(s.size)}" fill="${s.fill || INK}"${s.bold ? ' font-weight="600"' : ''}${s.italic ? ' font-style="italic"' : ''}${s.anchor ? ` text-anchor="${s.anchor}"` : ''}${s.turn ? ` transform="rotate(${num(s.turn)} ${num(s.x)} ${num(s.y)})"` : ''}>${esc(text)}</text>`;
  }
  /** The room a shape takes up: [x1, y1, x2, y2] */
  function boxOf(s) {
    if (s.box) return s.box;
    if (s.k === 'rect') return [s.x, s.y, s.x + s.w, s.y + s.h];
    if (s.k === 'line') return [Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2)];
    const w = Math.min(widthOf(s.text, s.size, s.bold), s.max || Infinity), from = s.anchor === 'middle' ? s.x - w / 2 : s.anchor === 'end' ? s.x - w : s.x;
    const box = [from, s.y - s.size, from + w, s.y + s.size * 0.3];
    if (!s.turn) return box;
    const c = Math.cos(s.turn * Math.PI / 180), n = Math.sin(s.turn * Math.PI / 180);
    const at = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => [s.x + (box[i] - s.x) * c - (box[j] - s.y) * n, s.y + (box[i] - s.x) * n + (box[j] - s.y) * c]);
    return around(at);
  }
  const around = (points) => [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
  function boundsOf(shapes) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of shapes) { const x = boxOf(s); b[0] = Math.min(b[0], x[0]); b[1] = Math.min(b[1], x[1]); b[2] = Math.max(b[2], x[2]); b[3] = Math.max(b[3], x[3]); }
    return b;
  }
  /** A chart block as SVG. part: only this much of it, [x, y, w, h] in its own millimetres; scale: how large to draw it */
  function toSvg(chart, extra) {
    const [x, y, w, h] = chart.part || [0, 0, chart.w, chart.h], scale = chart.scale || 1;
    const shapes = chart.part ? chart.shapes.filter(s => { const b = boxOf(s); return b[2] >= x && b[0] <= x + w && b[3] >= y && b[1] <= y + h; }) : chart.shapes;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, h].map(num).join(' ')}" width="${num(w * scale)}mm" height="${num(h * scale)}mm" font-family="${esc(FONT)}" role="img" aria-label="${esc(chart.label || 'Chart')}"${extra || ''}>${shapes.map(drawn).join('')}</svg>`;
  }

  // ---------- the people in a chart ----------
  const BRANCH = ['#dbe8f5', '#dcedd9', '#fbe9c9', '#f3dbe3', '#e4def3', '#d3ecea', '#f6decd', '#e8ead0'], PLAIN = '#ffffff';
  function fillFor(p, colors, branch) {
    if (colors === 'sex') return p.sex === 'M' ? '#dfeaf6' : p.sex === 'F' ? '#f8e3eb' : '#ececec';
    return colors === 'branch' && branch >= 0 ? BRANCH[branch % BRANCH.length] : PLAIN;
  }
  /** Someone's ancestors: { p, kids: [father's, mother's], branch, side }. A person above themselves (a mistake in the tree) is left out.
   * info.up: where to keep whose ancestors are drawn already, to show them once. Without it (a fan) they are repeated. */
  function ancestorTree(t, pid, gens, info, branch, path) {
    const p = t.person(pid), node = { p, branch: branch === undefined ? -1 : branch, kids: [] }, line = (path || []).concat(pid);
    info.people.add(pid); info.depth = Math.max(info.depth, line.length);
    // Drawn before, and as far up as there is room for here
    if (info.up && info.up.get(pid) >= gens) { node.again = true; node.cut = info.up.get(pid) < Infinity; return node; }
    const known = t.primaryParents(pid), pf = gens > 1 ? known : null;
    node.cut = !pf && !!known && !!(known.father || known.mother); // there are more generations than asked for
    for (const [i, x] of pf ? [pf.father, pf.mother].entries() : []) {
      if (!x || line.includes(x.id)) continue;
      // Coloured by grandparent: the parents have a colour each too, that of their own father
      const kid = ancestorTree(t, x.id, gens - 1, info, line.length === 1 ? i * 2 : line.length === 2 ? branch + i : branch, line);
      kid.side = i;
      node.cut = node.cut || kid.cut;
      node.kids.push(kid);
    }
    if (info.up) info.up.set(pid, node.cut ? gens : Infinity);
    return node;
  }
  /** Someone's descendants: { p, spouses: [family], kids, branch }. Someone who is there twice has their children shown once. */
  function descendantTree(rep, pid, gens, info, spouses, branch, from) {
    const t = rep.t, p = t.person(pid), node = { p, branch: branch === undefined ? -1 : branch, spouses: [], kids: [] }, depth = info.at;
    info.people.add(pid); info.depth = Math.max(info.depth, depth);
    if (!from) info.places = t.descendantPlaces(pid, gens);
    if (info.places.get(pid).from !== (from || '')) { node.again = true; return node; }
    const fams = t.spouseFamilies(pid);
    if (spouses) node.spouses = fams.map(sf => ({ sf, p: sf.spouse }));
    if (depth >= gens) return node;
    info.at = depth + 1;
    const kids = fams.flatMap((sf, i) => rep.kids(pid, sf.fam).map(c => [c, i, pid + '|' + sf.fam]));
    // The colours start with the first children there are several of
    kids.forEach(([c, i, at], n) => { const kid = descendantTree(rep, c.id, gens, info, spouses, branch === undefined && kids.length > 1 ? n : branch, at); kid.family = i; node.kids.push(kid); });
    info.at = depth;
    return node;
  }

  // ---------- box charts ----------
  const NAME = 3.2, SMALL = 2.6, PAD = 1.6;
  /** The lines in someone's box: [{ text, size, bold }]. mark: what goes above a partner's name */
  function boxLines(rep, p, detail, width, mark, again) {
    const inner = width - 2 * PAD, lines = [], small = (text, most) => { for (const x of wrap(text, inner, SMALL, false, most)) lines.push({ text: x, size: SMALL, fill: SOFT }); };
    if (mark) small(mark, 1);
    for (const x of wrap(p ? rep.name(p) : 'Unknown', inner, NAME, true, 2)) lines.push({ text: x, size: NAME, bold: true });
    if (p && detail === 'years') { const y = rep.t.lifespan(p); if (y) small(y, 1); }
    if (p && detail === 'full') for (const part of rep.vitals(p).split('; ').filter(Boolean)) small(part, 2);
    if (again) small('Shown more than once', 1);
    return lines;
  }
  const heightOf = (lines) => 2 * PAD + lines.reduce((h, l) => h + l.size * 1.24, 0) - 0.5;

  /** Work out where every box goes along its row, with no more room than needed. Each node gets `at`: its place from its parent's.
   * size: the room of a box along the row. Returns the outline: [[from, to], ...], one for each row. */
  function settle(node, size, gap) {
    const more = (node.spouses || []).length, own = [-size / 2, size / 2 + more * (size + 1.6)];
    if (!node.kids.length) return [own];
    let outline = [];
    const places = [];
    for (const kid of node.kids) {
      const its = settle(kid, size, gap);
      let shift = 0;
      if (outline.length) { shift = -Infinity; for (let i = 0; i < Math.min(its.length, outline.length); i++) shift = Math.max(shift, outline[i][1] + gap - its[i][0]); }
      places.push(shift);
      outline = Array.from({ length: Math.max(outline.length, its.length) }, (_, i) => [outline[i] ? outline[i][0] : its[i][0] + shift, its[i] ? its[i][1] + shift : outline[i][1]]);
    }
    const middle = (places[0] + places[places.length - 1]) / 2, over = more * (size + 1.6) / 2; // under the middle of the couple
    node.kids.forEach((kid, i) => { kid.at = places[i] - middle + over; });
    return [own, ...outline.map(([a, b]) => [a - middle + over, b - middle + over])];
  }
  const everyone = (node, fn) => { fn(node); node.kids.forEach(k => everyone(k, fn)); };

  /** Draws box charts. o: { type, gens, up, across, detail, colors, spouses } */
  function boxChart(rep, pid, o) {
    const W = { names: 44, years: 44, full: 56 }[o.detail], shapes = [], info = { people: new Set(), depth: 0, at: 1, up: new Map() };
    const up = o.type === 'descendants' ? null : ancestorTree(rep.t, pid, o.up, info);
    const down = o.type === 'descendants' || o.type === 'hourglass' ? descendantTree(rep, pid, o.gens, info, o.spouses) : null;
    const marks = (s) => rep.marriageMark(s.sf, true);
    let H = 0;
    const measure = (n) => {
      n.lines = boxLines(rep, n.p, o.detail, W, '', n.again); H = Math.max(H, heightOf(n.lines));
      for (const s of n.spouses || []) { s.lines = boxLines(rep, s.p, o.detail, W, marks(s)); H = Math.max(H, heightOf(s.lines)); }
    };
    for (const tree of [up, down]) if (tree) everyone(tree, measure);

    const across = o.type === 'bowtie' || o.across, size = across ? H : W, deep = across ? W : H, room = across ? 9 : 11, step = deep + room, gap = across ? 2.6 : 5;
    // a: along the row, d: away from the first person. sign: which way that is on the paper
    const point = (a, d, sign) => (across ? [d * sign, a] : [a, d * sign]);
    const box = (lines, a, d, sign, fill, partner) => {
      const [cx, cy] = point(a, d, sign), h = heightOf(lines);
      shapes.push({ k: 'rect', x: cx - W / 2, y: cy - H / 2, w: W, h: H, r: 1.2, fill, stroke: partner ? '#9a9a9a' : LINE, sw: partner ? 0.2 : 0.35 });
      let y = cy - h / 2 + PAD - 0.4;
      for (const l of lines) { y += l.size * 1.24; shapes.push({ k: 'text', x: cx, y: y - l.size * 0.24, size: l.size, text: l.text, bold: l.bold, fill: l.fill, anchor: 'middle' }); }
    };
    const path = (points, sign) => { const xy = points.map(([a, d]) => point(a, d, sign)); shapes.push({ k: 'path', d: 'M' + xy.map(p => p.map(num).join(' ')).join('L'), stroke: LINE, sw: 0.35, box: around(xy) }); };
    const draw = (node, a, level, sign, noBox) => {
      const d = level * step, partners = node.spouses || [];
      if (!noBox) box(node.lines, a, d, sign, fillFor(node.p, o.colors, node.branch));
      partners.forEach((s, i) => box(s.lines, a + (i + 1) * (size + 1.6), d, sign, s.p ? fillFor(s.p, o.colors, node.branch) : PLAIN, true));
      // One set of lines for each family: from between a couple, or from under the partner if there are several
      const groups = partners.length ? partners.map((_, i) => node.kids.filter(k => k.family === i)) : [node.kids];
      groups.forEach((kids, i) => {
        if (!kids.length) return;
        const from = a + (partners.length > 1 ? (i + 1) * (size + 1.6) : partners.length ? (size + 1.6) / 2 : 0), start = d + deep / 2, bar = start + room * (partners.length > 1 ? (i + 1) / (groups.length + 1) : 0.5);
        for (const kid of kids) path([[from, start], [from, bar], [a + kid.at, bar], [a + kid.at, d + step - deep / 2]], sign);
      });
      for (const kid of node.kids) draw(kid, a + kid.at, level + 1, sign);
    };
    if (o.type === 'bowtie') {
      const sides = [0, 1].map(i => up.kids.find(k => k.side === i));
      box(up.lines, 0, 0, 1, fillFor(up.p, o.colors, -1));
      sides.forEach((kid, i) => { if (!kid) return; settle(kid, size, gap); const sign = i ? 1 : -1; path([[0, deep / 2], [0, step - deep / 2]], sign); draw(kid, 0, 1, sign); });
    } else {
      if (down) { settle(down, size, gap); draw(down, 0, 0, 1); }
      // Ancestors go up the page, or to the right; in an hourglass across the page they go to the left
      if (up) { settle(up, size, gap); draw(up, 0, 0, across && !down ? 1 : -1, !!down); }
    }
    return { shapes, info, count: info.people.size, depth: info.depth };
  }

  // ---------- fan charts ----------
  const FAN = 10; // each ring has twice as many pieces as the last, so after a few more a fan would be metres across
  function fanChart(rep, pid, o) {
    const t = rep.t, info = { people: new Set(), depth: 0 }, tree = ancestorTree(t, pid, Math.min(o.up, FAN), info), shapes = [], total = o.angle, start = -90 - total / 2;
    const rad = (deg) => deg * Math.PI / 180, at = (r, deg) => [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))];
    // The rings nearest the middle are far enough out for a piece of the next one to hold a name
    const least = (g) => 15 / Math.sin(rad(total / 2 ** g / 2)), R0 = Math.max(17, least(1)), RING = o.detail === 'full' ? 27 : 21, radii = [R0];
    for (let g = 1; g < info.depth; g++) {
      // A ring far out is wide enough for a line of text on every piece of it
      const turned = g >= 4, need = { names: 4.2, years: 7.4, full: 11 }[o.detail] * (2 ** g) / rad(total);
      radii.push(Math.max(radii[g - 1] + (turned ? 44 : RING), turned ? need + 44 : g < 3 ? least(g + 1) : 0));
    }
    const ring = (r1, r2, a, b) => {
      const [x1, y1] = at(r2, a), [x2, y2] = at(r2, b), [x3, y3] = at(r1, b), [x4, y4] = at(r1, a), big = b - a > 180 ? 1 : 0;
      return `M${num(x1)} ${num(y1)}A${num(r2)} ${num(r2)} 0 ${big} 1 ${num(x2)} ${num(y2)}L${num(x3)} ${num(y3)}A${num(r1)} ${num(r1)} 0 ${big} 0 ${num(x4)} ${num(y4)}Z`;
    };
    const words = (p, width, most) => {
      const lines = wrap(rep.name(p), width, NAME, true, most).map(text => ({ text, size: NAME, bold: true }));
      const more = o.detail === 'names' ? [] : o.detail === 'years' ? [t.lifespan(p)] : [['b.', t.birth(p)], ['d.', t.death(p)]].map(([m, e]) => (e && e.date ? m + ' ' + Dates.display(e.date) : ''));
      return lines.concat(more.filter(Boolean).map(text => ({ text: shorten(text, width, SMALL), size: SMALL, fill: SOFT })));
    };
    /** Lines of text around a point, turned as one */
    const put = (lines, x, y, turn) => {
      const h = lines.reduce((s, l) => s + l.size * 1.2, 0), c = Math.cos(rad(turn)), s = Math.sin(rad(turn));
      let v = -h / 2;
      for (const l of lines) { v += l.size * 1.2; const off = v - l.size * 0.3; shapes.push({ k: 'text', x: x - s * off, y: y + c * off, size: l.size, text: l.text, bold: l.bold, fill: l.fill, anchor: 'middle', turn }); }
    };
    const room = (r1, r2, a, b) => around([a, b, -180, -90, 0, 90].filter(d => d >= a && d <= b).flatMap(d => [at(r1, d), at(r2, d)]));
    const visit = (node, g, a, b) => {
      if (g) {
        const r1 = radii[g - 1], r2 = radii[g], mid = (a + b) / 2, r = (r1 + r2) / 2, [x, y] = at(r, mid), chord = 2 * r1 * Math.sin(rad(Math.min(b - a, 170)) / 2);
        shapes.push({ k: 'path', d: ring(r1, r2, a, b), fill: fillFor(node.p, o.colors, node.branch), stroke: LINE, sw: 0.25, box: room(r1, r2, a, b) });
        if (g < 4) { const turn = (mid + 90 + 720) % 360, flip = turn > 90 && turn < 270; put(words(node.p, chord - 3, 3), x, y, flip ? turn + 180 : turn); }
        else { const turn = (mid + 720) % 360, flip = turn > 90 && turn < 270, tall = rad(b - a) * r1; put(words(node.p, r2 - r1 - 3, tall > (o.detail === 'full' ? 14.5 : 11) ? 2 : 1), x, y, flip ? turn - 180 : turn); }
      }
      const half = (a + b) / 2;
      for (const kid of node.kids) if (kid.side === 0) visit(kid, g + 1, a, half); else visit(kid, g + 1, half, b);
    };
    visit(tree, 0, start, start + total);
    shapes.push({ k: 'path', d: `M${-R0} 0A${R0} ${R0} 0 1 1 ${R0} 0A${R0} ${R0} 0 1 1 ${-R0} 0Z`, fill: fillFor(tree.p, o.colors, -1), stroke: LINE, sw: 0.35, box: [-R0, -R0, R0, R0] });
    put(words(tree.p, R0 * 1.55, 3), 0, 0, 0);
    const [x1, y1, x2, y2] = boundsOf(shapes), wide = Math.max(-x1, x2); // the first person in the middle, under the title
    return { shapes, count: info.people.size, depth: info.depth, bounds: [-wide, y1, wide, y2], say: info.depth === FAN && o.up > FAN ? `A fan shows up to ${FAN} generations` : '' };
  }

  // ---------- fitting a drawing on paper ----------
  const LAP = 10; // how much of the chart the next sheet repeats
  const LONGEST = 5000; // a PDF page can't be longer
  /** Pages for a drawing. o: { fit: 'page' | 'sheets' | 'single', scale: per cent, turn: 'auto' | 'portrait' | 'landscape', units } */
  function onPaper(chart, paper, o) {
    const size = (landscape) => pageSize({ paper, landscape }), inch = o.units === 'in';
    const say = (mm) => (inch ? (mm / 25.4).toFixed(1) : (mm / 10).toFixed(mm < 1000 ? 1 : 0)), both = (w, h) => `${say(w)} × ${say(h)} ${inch ? 'in' : 'cm'}`;
    const fits = (land) => { const p = size(land); return Math.min(p.pw / chart.w, p.ph / chart.h); };
    if (o.fit === 'page') {
      const landscape = o.turn === 'auto' ? fits(true) > fits(false) : o.turn === 'landscape', scale = Math.min(1.5, fits(landscape)), small = scale * SMALL / 25.4 * 72;
      const p = size(landscape), w = p.pw / scale, h = (p.ph - 0.5) / scale; // in the middle of the page
      return { page: { paper, landscape }, blocks: [Object.assign({}, chart, { part: [(chart.w - w) / 2, (chart.h - h) / 2, w, h], scale, exact: true })], pages: 1, info: Math.round(scale * 100) + '% scale' + (small < 4.5 ? '. Text may be too small to read' : ''), small: small < 4.5 };
    }
    let scale = o.scale / 100;
    if (o.fit === 'single') {
      const most = Math.min(LONGEST / (chart.w + 28), LONGEST / (chart.h + 28)), cut = scale > most;
      if (cut) scale = most;
      const w = Math.max(100, Math.ceil(chart.w * scale + 2 * D.MARGIN)), h = Math.max(100, Math.ceil(chart.h * scale + 2 * D.MARGIN));
      return { page: { paper: [w, h], landscape: false }, blocks: [Object.assign({}, chart, { scale, exact: true })], pages: 1, info: `One page, ${both(w, h)}${cut ? ' (the largest a PDF can be)' : ''}` };
    }
    // Over several sheets: each repeats a strip of the one before, to be glued over it
    const count = (land) => { const p = size(land), across = (len, room) => Math.max(1, Math.ceil((len - LAP) / (room - LAP))); return [across(chart.w * scale, p.pw), across(chart.h * scale, p.ph - 6)]; };
    const total = (land) => count(land)[0] * count(land)[1], landscape = o.turn === 'auto' ? total(true) < total(false) : o.turn === 'landscape';
    const p = size(landscape), [cols, rows] = count(landscape), blocks = [], sheetW = p.pw / scale, sheetH = (p.ph - 6) / scale, lap = LAP / scale;
    let used = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const part = [c * (sheetW - lap), r * (sheetH - lap), sheetW, sheetH];
      if (!chart.shapes.some(s => { const b = boxOf(s); return b[2] >= part[0] && b[0] <= part[0] + sheetW && b[3] >= part[1] && b[1] <= part[1] + sheetH; })) continue; // nothing on it
      if (used++) blocks.push({ k: 'break' });
      blocks.push(Object.assign({}, chart, { part, scale, exact: true, frame: true, caption: cols * rows > 1 ? `Row ${r + 1} of ${rows}, column ${c + 1} of ${cols}` : '' }));
    }
    return { page: { paper, landscape }, blocks, pages: used, info: `${plural(used, 'sheet')} (${rows} × ${cols}), ${both(chart.w * scale, chart.h * scale)} in all` };
  }

  /** o: { type: 'ancestors' | 'descendants' | 'hourglass' | 'bowtie' | 'fan', up, gens, across, detail, colors, spouses, angle, fit, scale, turn, units } */
  function wallChart(rep, pid, o, page) {
    const name = rep.name(rep.t.person(pid)), made = o.type === 'fan' ? fanChart(rep, pid, o) : boxChart(rep, pid, o);
    const title = { ancestors: 'Ancestors of ', bowtie: 'Ancestors of ', fan: 'Ancestors of ', descendants: 'Descendants of ', hourglass: 'Ancestors and descendants of ' }[o.type] + name;
    const [x1, y1, x2, y2] = made.bounds || boundsOf(made.shapes), size = Math.min(9, Math.max(4, (x2 - x1) / 40)), wide = Math.max(x2 - x1, widthOf(title, size, true));
    const dx = (wide - (x2 - x1)) / 2 - x1 + 1, dy = size * 1.9 - y1 + 1;
    const chart = { k: 'chart', w: wide + 2, h: y2 - y1 + size * 1.9 + 2, label: title, shapes: [{ k: 'text', x: wide / 2 + 1, y: size, size, text: title, bold: true, anchor: 'middle' }, ...made.shapes.map(s => moved(s, dx, dy))] };
    const { page: paper, blocks, info, small, pages } = onPaper(chart, page.paper, o);
    return { title, noTitle: true, drawing: true, page: paper, blocks, pages, warn: small, info: [plural(made.count, 'person', 'people'), info, made.say].filter(Boolean).join('. ') };
  }
  function moved(s, dx, dy) {
    const out = Object.assign({}, s);
    if (s.box) out.box = [s.box[0] + dx, s.box[1] + dy, s.box[2] + dx, s.box[3] + dy];
    if (s.k === 'line') { out.x1 += dx; out.x2 += dx; out.y1 += dy; out.y2 += dy; }
    else if (s.k !== 'path') { out.x += dx; out.y += dy; }
    else out.d = s.d.replace(/([ML])(-?[\d.]+) (-?[\d.]+)|A([\d.]+) ([\d.]+) 0 (\d) (\d) (-?[\d.]+) (-?[\d.]+)/g, (_, c, x, y, r1, r2, big, way, ax, ay) => (c ? `${c}${num(+x + dx)} ${num(+y + dy)}` : `A${r1} ${r2} 0 ${big} ${way} ${num(+ax + dx)} ${num(+ay + dy)}`));
    return out;
  }

  // ---------- the pedigree chart for paper ----------
  /** The classic form: a few generations to a page, with room to write in what is missing, and further pages for the rest.
   * o: { gens: in all, perPage: 4 or 5 } */
  function pedigreeChart(rep, pid, o, page) {
    const t = rep.t, { pw, ph } = pageSize(page), per = o.perPage, last = 2 ** (per - 1), charts = [{ pid, gen: 1, from: null, person: 1 }], blocks = [], people = new Map(), rows = [], shownAt = new Map([[pid, 1]]);
    for (let c = 0; c < charts.length; c++) {
      const chart = charts[c], ids = [null, chart.pid]; // by number on this chart: a father is twice his child's, a mother one more
      const nos = [0, chart.person];
      for (let n = 1; n < last; n++) {
        const pf = ids[n] && chart.gen + Math.floor(Math.log2(n)) < o.gens ? t.primaryParents(ids[n]) : null;
        [pf && pf.father, pf && pf.mother].forEach((x, i) => { ids[n * 2 + i] = x ? x.id : null; nos[n * 2 + i] = nos[n] * 2 + i; });
      }
      const head = 13, colW = pw / per, slot = (ph - head) / last, shapes = [], sizes = slot > 15 ? [3.5, 2.8] : slot > 9.5 ? [3, 2.3] : [2.6, 2];
      // The last name has only half a slot below it, so the chart ends a little higher if the lines under a name need more
      const high = sizes[1] * 1.25, most = slot > 15 ? Math.floor((slot - sizes[0] * 1.5) / high) : 1, foot = Math.max(0, Math.min(most, 6) * high + sizes[1] * 0.3 + 1 - slot / 2) * 2 * last / (2 * last - 1);
      shapes.push({ k: 'text', x: 0, y: 5.5, size: 5, text: 'Pedigree Chart of ' + rep.name(t.person(pid)), bold: true, max: pw - 40 }, { k: 'text', x: pw, y: 5.5, size: 3.4, text: 'Chart ' + (c + 1), anchor: 'end', bold: true });
      if (chart.from) shapes.push({ k: 'text', x: 0, y: 10, size: 2.8, text: `No. 1 on this chart is no. ${chart.from.no} on chart ${chart.from.chart}`, fill: SOFT });
      const yOf = (n) => { const g = Math.floor(Math.log2(n)), rowsHere = 2 ** g; return head + (n - rowsHere + 0.5) * (ph - head - foot) / rowsHere; };
      // Someone at the edge whose parents are known goes on with a chart of their own, and has its number above their name
      const goesOn = (n) => { const pf = n >= last && ids[n] && chart.gen + per - 1 < o.gens && t.primaryParents(ids[n]); return !!pf && !!(pf.father || pf.mother); };
      for (let n = 1; n < last * 2; n++) {
        const g = Math.floor(Math.log2(n)), x = g * colW, y = yOf(n), p = t.person(ids[n]), w = colW - 5, more = g === per - 1 ? 0 : 1;
        shapes.push({ k: 'line', x1: x, y1: y, x2: x + w, y2: y, stroke: LINE, sw: 0.3 });
        if (n > 1) { const px = x - 5, py = yOf(n >> 1); shapes.push({ k: 'path', d: `M${num(px)} ${num(py)}L${num(px + 2.5)} ${num(py)}L${num(px + 2.5)} ${num(y)}L${num(x)} ${num(y)}`, stroke: LINE, sw: 0.3, box: [px, Math.min(y, py), x, Math.max(y, py)] }); }
        shapes.push({ k: 'text', x, y: y - 1, size: sizes[1], text: String(n), fill: SOFT });
        const inset = widthOf('00', sizes[1]) + 1, small = (i) => y + high * (i + 1);
        if (p) shapes.push({ k: 'text', x: x + inset, y: y - 1, size: sizes[0], text: rep.name(p), bold: true, max: w - inset });
        const place = slot > 15 || more, b = p && t.birth(p), d = p && t.death(p), facts = [], add = (mark, e) => { if (!e && p) return; facts.push({ is: mark, text: mark + ' ' + (e ? rep.date(e) : '') }); if (e && e.place) facts.push({ is: mark + 'place', text: '   ' + e.place }); };
        const spouse = p && n % 2 === 0 && ids[n + 1], sf = spouse && t.spouseFamilies(p.id).find(z => z.spouse && z.spouse.id === spouse), wed = sf && rep.marriage(sf.family);
        const dates = place ? null : [b && 'b. ' + rep.date(b), d && 'd. ' + rep.date(d)].filter(Boolean).join('  ');
        if (p && dates) facts.push({ text: dates });
        if (place) { add('b.', b); if (wed) add('m.', wed); if (!p || !t.isLiving(p, +rep.opts.today.split(' ').pop()) || d) add('d.', d); }
        // As many lines as there is room for between this one and the next name: places go first, then the marriage
        const roomFor = Math.max(1, more ? Math.floor((ph - head) / 2 ** (g + 1) * 0.9 / high) : most);
        for (const is of ['m.place', 'd.place', 'b.place', 'm.']) if (facts.length > roomFor && facts.some(f => f.is === is)) facts.splice(facts.findIndex(f => f.is === is), 1);
        const beside = (i) => !more && goesOn(n + 1) && small(i) > yOf(n + 1) - 1 - sizes[0] * 1.05 - sizes[1]; // on a level with the number of the next one's chart
        facts.slice(0, roomFor).forEach(({ is, text }, i) => shapes.push({ k: 'text', x, y: small(i), size: sizes[1], text, fill: SOFT, max: /place/.test(is) && beside(i) ? w - widthOf('Chart 000', sizes[1]) : w }));
        if (!p) continue;
        if (!people.has(p.id)) {
          people.set(p.id, nos[n]);
          rows.push([nos[n], rep.name(p), p.sex, rep.date(b), (b && b.place) || '', rep.date(d), (d && d.place) || '']);
        }
        if (goesOn(n)) {
          if (!shownAt.has(p.id) && charts.length < 500) { charts.push({ pid: p.id, gen: chart.gen + g, from: { chart: c + 1, no: n }, person: nos[n] }); shownAt.set(p.id, charts.length); }
          shapes.push({ k: 'text', x: x + w, y: y - 1 - sizes[0] * 1.05, size: sizes[1], text: 'Chart ' + shownAt.get(p.id), anchor: 'end', italic: true, fill: SOFT });
        }
      }
      if (c) blocks.push({ k: 'break' });
      blocks.push({ k: 'chart', w: pw, h: ph - 1, shapes, exact: true, label: `Pedigree chart ${c + 1}` });
    }
    rows.sort((a, b) => a[0] - b[0]);
    const th = (text) => ({ runs: [text], th: true }), name = rep.name(t.person(pid));
    blocks[0].alt = [{ k: 'p', cls: 'muted', runs: ['A father’s number is twice his child’s, and a mother’s is one more than that.'] },
      { k: 'table', cls: 'grid', cols: [1.2, 6, 7, 7], head: ['No.', 'Name', 'Birth', 'Death'].map(th), rows: rows.map(r => [[String(r[0])], [bold(r[1])], [[r[3], r[4]].filter(Boolean).join(', ')], [[r[5], r[6]].filter(Boolean).join(', ')]]) }];
    return { title: 'Pedigree Chart of ' + name, noTitle: true, blocks, info: `${plural(people.size, 'person', 'people')}, ${plural(charts.length, 'page')}`,
      sheets: [{ name: 'Pedigree', cols: [['No.', 8], ['Name', 34], ['Sex', 6], ['Born', 18], ['Birthplace', 34], ['Died', 18], ['Place of death', 34]].map(([title, width]) => ({ title, width })), rows }] };
  }

  const api = { FONT, toSvg, boxOf, settle, wallChart, pedigreeChart, widthOf, wrap, shorten, esc };
  if (isNode) module.exports = api;
  else root.FT.Charts = api;
})(typeof window !== 'undefined' ? window : globalThis);
