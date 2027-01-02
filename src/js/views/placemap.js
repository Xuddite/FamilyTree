/* views/placemap.js — the map, and the part of Tools > Places that says where a place is: the position saved in the tree,
 * what the place list has for it, and setting it by hand. Everything comes with the program, so nothing is looked up online. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear } = FT.UI;
  const { Position, Storage } = FT;
  /** The first part of a place, which is what to call it on the map */
  const short = (place) => place.split(',').map(x => x.trim()).find(Boolean) || place;
  const CREDIT = '© OpenStreetMap contributors';
  const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');

  const RAD = Math.PI / 180, AROUND = 40075; // km around the world
  const km = (a, b) => {
    const x = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(x)));
  };

  // ---------- the map ----------
  // The world is a square, from 0 to 1 both ways (Mercator's projection)
  const px = (lon) => lon / 360 + 0.5;
  const py = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2)) / (2 * Math.PI);
  const lonAt = (x) => (x - 0.5) * 360;
  const latAt = (y) => (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / RAD;

  let loading = null;
  /** The map, with every line as places in that square and the part of it that it covers. null if there is none (outside the Windows program). */
  function load() {
    return loading = loading || Storage.mapData().then((bytes) => {
      if (!bytes) return null;
      const map = FT.MapFile.read(bytes);
      for (const layer of Object.values(map)) {
        layer.lines = layer.lines.map(l => {
          const at = new Float64Array(l.length), box = [1, 1, 0, 0];
          for (let i = 0; i < l.length; i += 2) {
            const x = at[i] = px(l[i]), y = at[i + 1] = py(l[i + 1]);
            if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x > box[2]) box[2] = x; if (y > box[3]) box[3] = y;
          }
          return { at, box };
        });
        for (const s of layer.shapes) s.boxes = s.rings.map(ring => ring.map(n => layer.lines[n < 0 ? ~n : n].box)
          .reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [1, 1, 0, 0]));
        // The largest first, so that small ones don't take the room for their names
        const size = (s) => Math.max(0, ...s.boxes.map(b => (b[2] - b[0]) * (b[3] - b[1])));
        layer.shapes = layer.shapes.map(s => [size(s), s]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
      }
      return map;
    }).catch((e) => { loading = null; throw e; });
  }

  // From close by, the map is drawn from blocks with an accurate coast, lakes, borders and main roads, read as they come into view
  const CLOSE = 12, MOST = 150; // degrees of longitude in view; blocks to remember
  const blocks = new Map(), awaited = new Map(); // number: the block, null if it is only sea, or false if it can't be read; and who is waiting for it
  /** The blocks for a part of the world: [{ x, y, b }], with b undefined until it has been read. then() is called when more of them are. */
  function inView([x0, y0, x1, y1], then) {
    const n = FT.MapFile.BLOCKS, at = (v) => Math.max(0, Math.min(n - 1, Math.floor(v * n))), out = [], ask = [];
    for (let y = at(y0); y <= at(y1); y++) for (let x = at(x0); x <= at(x1); x++) {
      const id = y * n + x, b = blocks.get(id);
      out.push({ x, y, b });
      if (b !== undefined) { blocks.delete(id); blocks.set(id, b); } // used last, so forgotten last
      else if (awaited.has(id)) awaited.get(id).add(then);
      else { awaited.set(id, new Set([then])); ask.push(id); }
    }
    if (ask.length) {
      const done = (read) => {
        const tell = new Set();
        ask.forEach((id, i) => { blocks.set(id, read(i)); awaited.get(id).forEach(f => tell.add(f)); awaited.delete(id); });
        for (const id of blocks.keys()) { if (blocks.size <= MOST) break; blocks.delete(id); }
        tell.forEach(f => f());
      };
      Storage.mapBlocks(ask).then(got => { const read = got.map((b, i) => b && FT.MapFile.block(b, ask[i])); done(i => read[i]); }).catch(e => { console.error(e); done(() => false); });
    }
    return out;
  }

  /** A map to look at and click on. One of two kinds:
   * - to set a position: onPick(position, id) is a click, or Enter for the middle; id if it was on a pin. pins(list) are { id, lat, lon, name, kind: 'on' (chosen) | 'saved' | 'other' | 'town' (an ordinary place, not a pin) }.
   * - to show things: over(pen, colours) draws them on top, with at(point) for where they are. onClick(x, y), onHover(x, y) (null when the mouse leaves) and onFit()
   *   are up to the caller. boxes() gives the parts of the canvas it uses, to keep names away from them. label says what it is, for a screen reader. */
  function create({ onPick, label, over, onClick, onHover, onFit, boxes }) {
    const canvas = h('canvas', { tabindex: '0', role: 'application', 'aria-label': label || 'Map. Use the arrow keys to move, plus and minus to zoom, and Enter to set the position to the middle of the map.' });
    const pen = canvas.getContext('2d'), M = { map: null, w: 0, h: 0, x: 0.5, y: 0.4, k: 0, pins: [], towns: [], want: null, colors: null, touched: false, last: null };
    const button = (text, title, fn) => h('button.btn', { type: 'button', title, 'aria-label': title, onclick: fn }, text);
    const el = h('div.place-map', canvas, h('div.tree-zoom', button('+', 'Zoom in (+)', () => zoom(1.6)), button('−', 'Zoom out (−)', () => zoom(1 / 1.6)), onFit ? button('⛶', 'Show everything (0)', onFit) : null));
    let waiting = 0, asking = 0, asked = 0;

    const sx = (x) => (x - M.x) * M.k + M.w / 2, sy = (y) => (y - M.y) * M.k + M.h / 2;
    const draw = () => { if (!waiting) waiting = requestAnimationFrame(() => { waiting = 0; paint(); }); };
    const EDGE = 24; // pixels to see past the date line, so that a circle or pin there is seen in full
    const smallest = () => Math.max(M.w - 2 * EDGE, M.h);
    const moved = () => {
      if (!M.w) return;
      const least = smallest();
      M.k = Math.max(least, Math.min(8e6, M.k || least));
      const halfW = M.w / 2 / M.k, halfH = M.h / 2 / M.k;
      const past = EDGE / M.k;
      M.x = Math.max(halfW - past, Math.min(1 - halfW + past, M.x)); M.y = Math.max(halfH, Math.min(1 - halfH, M.y));
      draw();
      clearTimeout(asking);
      asking = setTimeout(askTowns, 150);
    };
    const zoom = (by, x = M.w / 2, y = M.h / 2) => {
      M.touched = true;
      const wx = M.x + (x - M.w / 2) / M.k, wy = M.y + (y - M.h / 2) / M.k;
      M.k = Math.max(smallest(), Math.min(8e6, M.k * by));
      M.x = wx - (x - M.w / 2) / M.k; M.y = wy - (y - M.h / 2) / M.k;
      moved();
    };
    const view = () => { const a = M.w / 2 / M.k, b = M.h / 2 / M.k; return [M.x - a, M.y - b, M.x + a, M.y + b]; };
    const meets = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
    /** How many degrees of longitude are shown */
    const span = () => M.w / M.k * 360;

    /** Names of towns for what is shown now: from the list of each country in view when close, or only the larger towns of the world */
    const askTowns = async () => {
      if (!M.map || !M.w || !el.isConnected) return;
      const v = view(), n = ++asked, box = [lonAt(v[0]), latAt(v[3]), lonAt(v[2]), latAt(v[1])];
      const codes = span() > 4 ? [] : M.map.countries.shapes.filter(s => s.code && s.boxes.some(b => meets(b, v))).map(s => s.code);
      try {
        const got = await Storage.placesInside(box, codes, 60);
        if (n === asked) { M.towns = got; draw(); }
      } catch (e) { console.error(e); }
    };

    const colors = () => {
      const page = document.documentElement, key = page.dataset.theme + '|' + page.dataset.contrast;
      if (M.colors && M.colors.key === key) return M.colors;
      const x = h('i'), c = { key, water: '#d3e2ea', edge: '#7d9aa8', roads: ['#dcb9a2', '#e6d0b0', '#ebe0cb'] }; // (roads are pale: they help to find the way, but most events are older than they are)
      document.body.append(x);
      for (const n of ['panel', 'ink', 'muted', 'line', 'link-line', 'accent', 'warn', 'gold']) { x.style.color = 'var(--' + n + ')'; c[n] = getComputedStyle(x).color; }
      x.remove();
      return M.colors = c;
    };
    /** Add a line to what is being drawn, leaving out points too close to see */
    const trace = (at, back, on) => {
      const n = at.length;
      let lx = Infinity, ly = Infinity;
      for (let i = 0; i < n; i += 2) {
        const j = back ? n - 2 - i : i, x = sx(at[j]), y = sy(at[j + 1]);
        if (i && i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < 1.2) continue;
        if (on || i) pen.lineTo(x, y); else pen.moveTo(x, y);
        lx = x; ly = y;
      }
    };
    const paint = () => {
      if (!M.w) return;
      const c = colors(), dpr = root.devicePixelRatio || 1, W = Math.round(M.w * dpr), H = Math.round(M.h * dpr), v = view(), wide = span();
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.fillStyle = c.water;
      pen.fillRect(0, 0, M.w, M.h);
      const near = M.map && wide < CLOSE ? inView(v, draw) : [];
      if (M.map) {
        const { countries, provinces, lakes, rivers } = M.map;
        const fill = (layer, color) => {
          pen.beginPath();
          for (const s of layer.shapes) s.rings.forEach((ring, i) => {
            const b = s.boxes[i];
            if (!meets(b, v) || (b[2] - b[0] + b[3] - b[1]) * M.k < 1.5) return;
            ring.forEach((n, j) => trace(layer.lines[n < 0 ? ~n : n].at, n < 0, j > 0));
            pen.closePath();
          });
          pen.fillStyle = color;
          pen.fill('evenodd');
        };
        const stroke = (layer, color, width) => {
          pen.beginPath();
          for (const l of layer.lines) if (meets(l.box, v)) trace(l.at, false, false);
          pen.strokeStyle = color; pen.lineWidth = width; pen.lineJoin = 'round';
          pen.stroke();
        };
        if (!near.length || near.some(n => !n.b && n.b !== null)) { // in outline, until all of it has been read
          fill(countries, c.panel);
          if (wide < 40) stroke(provinces, c.line, 1);
          if (wide < 30) stroke(rivers, c.edge, 0.7);
          if (wide < 90) fill(lakes, c.water);
          stroke(countries, c['link-line'], 1.2);
        }
        for (const n of near) if (n.b || n.b === null) paintBlock(n, c, v, wide);
        names(c, v, wide, near);
      }
      if (over) over(pen, c); else pins(c);
      scale(c);
      if (onPick && canvas.matches(':focus-visible')) { // where Enter puts the pin
        pen.strokeStyle = c.ink; pen.lineWidth = 1;
        pen.beginPath(); pen.moveTo(M.w / 2 - 8, M.h / 2); pen.lineTo(M.w / 2 + 8, M.h / 2); pen.moveTo(M.w / 2, M.h / 2 - 8); pen.lineTo(M.w / 2, M.h / 2 + 8); pen.stroke();
      }
    };
    /** One block of the detailed map, over the outline map */
    const paintBlock = ({ x, y, b }, c, v, wide) => {
      const n = FT.MapFile.BLOCKS, left = Math.round(sx(x / n)), top = Math.round(sy(y / n)), w = Math.round(sx((x + 1) / n)) - left, high = Math.round(sy((y + 1) / n)) - top;
      pen.save();
      pen.beginPath(); pen.rect(left, top, w, high); pen.clip();
      pen.fillStyle = c.water; pen.fillRect(left, top, w, high);
      const path = (list, closed) => { pen.beginPath(); for (const l of list) if (meets(l.box, v)) { trace(l.at, false, false); if (closed) pen.closePath(); } };
      const line = (list, color, width, dash) => { path(list); pen.strokeStyle = color; pen.lineWidth = width; pen.setLineDash(dash || []); pen.stroke(); };
      if (b) {
        const thick = wide < 0.6 ? 1.8 : wide < 2 ? 1.3 : 1;
        pen.lineJoin = 'round';
        path(b.land, true); pen.fillStyle = c.panel; pen.fill();
        pen.strokeStyle = c.edge; pen.lineWidth = 1; pen.stroke();
        path(b.water, true); pen.fillStyle = c.water; pen.fill();
        if (wide < 2) line(b.roads[2], c.roads[2], thick);
        if (wide < 5) line(b.roads[1], c.roads[1], 1.1 * thick);
        if (wide < 8) line(b.roads[0], c.roads[0], 1.4 * thick);
        if (wide < 5) line(b.borders[2], c['link-line'], 1.1, [2, 3]);
        line(b.borders[1], c['link-line'], 1.3, [6, 3]);
        line(b.borders[0], c.muted, 1.6, [8, 3, 2, 3]);
      }
      pen.restore();
    };
    /** Where else a name this wide fits inside a country, on the part of it in view: [[x, y]], the nearest to (x0, y0) first */
    const elsewhere = (s, v, w, x0, y0) => {
      const STEP = 22, ROOM = 5, first = Math.ceil((9 - y0) / STEP), count = Math.floor((M.h - 9 - y0) / STEP) - first + 1, top = y0 + first * STEP, out = [];
      const shown = s.boxes.map((b, i) => { const wide = (Math.min(b[2], v[2]) - Math.max(b[0], v[0])) * M.k, high = (Math.min(b[3], v[3]) - Math.max(b[1], v[1])) * M.k; return { i, wide, high }; })
        .filter(b => b.wide > w + 2 * ROOM && b.high > 16).sort((a, b) => b.wide * b.high - a.wide * a.high).slice(0, 2);
      for (const { i } of shown) {
        const rows = Array.from({ length: Math.max(0, count) }, () => []); // where the outline crosses each row
        for (const n of s.rings[i]) {
          const { at, box } = M.map.countries.lines[n < 0 ? ~n : n];
          if (box[3] < v[1] || box[1] > v[3]) continue;
          let row = Math.ceil((sy(at[1]) - top) / STEP);
          for (let j = 2; j < at.length; j += 2) {
            const next = Math.ceil((sy(at[j + 1]) - top) / STEP);
            for (let r = Math.max(0, Math.min(row, next)); r < Math.min(count, Math.max(row, next)); r++) {
              const part = ((top + r * STEP) / M.k + v[1] - at[j - 1]) / (at[j + 1] - at[j - 1]);
              rows[r].push(sx(at[j - 2] + part * (at[j] - at[j - 2])));
            }
            row = next;
          }
        }
        rows.forEach((xs, r) => {
          xs.sort((a, b) => a - b);
          for (let j = 0; j + 1 < xs.length; j += 2) {
            const a = Math.max(3, xs[j]) + ROOM + w / 2, b = Math.min(M.w - 3, xs[j + 1]) - ROOM - w / 2;
            if (a <= b) for (const x of new Set([Math.min(b, Math.max(a, x0)), (a + b) / 2, a, b])) out.push([x, top + r * STEP]);
          }
        });
      }
      const far = ([x, y]) => Math.abs(x - x0) + 2 * Math.abs(y - y0);
      return out.sort((a, b) => far(a) - far(b));
    };
    /** The name of the chosen pin, in bold beside it. It is always there if the pin is in view, also where it covers something else. */
    const nameChosen = (c, taken) => {
      const p = M.pins.find(p => p.kind === 'on' && p.name), px0 = p && sx(px(p.lon)), py0 = p && sy(py(p.lat)) - 10;
      if (!p || px0 < 0 || px0 > M.w || py0 < 0 || py0 > M.h) return;
      pen.font = '700 13.5px "Segoe UI", sans-serif';
      let text = p.name;
      while (text.length > 4 && pen.measureText(text).width > Math.min(240, M.w - 20)) text = text.replace(/.…?$/, '…');
      const w = pen.measureText(text).width, ways = [[px0 + 12, py0], [px0 - 12 - w, py0], [px0 - w / 2, py0 - 19], [px0 - w / 2, py0 + 19]].map(([x, y]) => ({ x, y, box: [x - 2, y - 9, x + w + 2, y + 9] }));
      const inside = ways.filter(({ box: b }) => b[0] >= 2 && b[2] <= M.w - 2 && b[1] >= 2 && b[3] <= M.h - 2), way = inside.find(({ box }) => !taken.some(o => meets(o, box))) || inside[0] || ways[0];
      taken.push(way.box);
      pen.strokeStyle = c.panel; pen.lineWidth = 4; pen.lineJoin = 'round'; pen.strokeText(text, way.x, way.y);
      pen.fillStyle = c.ink; pen.fillText(text, way.x, way.y);
    };
    const names = (c, v, wide, near) => {
      const taken = boxes ? boxes() : M.pins.filter(p => p.kind !== 'town').map(p => [sx(px(p.lon)) - 8, sy(py(p.lat)) - 22, sx(px(p.lon)) + 8, sy(py(p.lat)) + 4]);
      const marks = taken.length;
      taken.push([0, M.h - 26, 110, M.h]); // the scale
      if (near.length) taken.push([M.w - 160, M.h - 16, M.w, M.h]); // who made the detailed map
      /** true if there was room for it */
      const put = (text, x, y, font, color, dot) => {
        pen.font = font;
        const w = pen.measureText(text).width, left = dot ? x + 5 : x - w / 2, b = [dot ? x - 3 : left, y - 7, left + w, y + 7];
        if (b[0] < 2 || b[2] > M.w - 2 || b[1] < 2 || b[3] > M.h - 2 || taken.some(o => meets(o, b))) return false;
        taken.push(b);
        if (dot) { pen.fillStyle = c.muted; pen.beginPath(); pen.arc(x, y, 2, 0, 7); pen.fill(); }
        pen.strokeStyle = c.panel; pen.lineWidth = 3; pen.lineJoin = 'round'; pen.strokeText(text, left, y);
        pen.fillStyle = color; pen.fillText(text, left, y);
        return true;
      };
      pen.textBaseline = 'middle'; pen.textAlign = 'left';
      if (!over) nameChosen(c, taken);
      // The town that was found, when the chosen pin is somewhere else: always there, with its name on a side that is free
      const found = M.pins.filter(p => p.kind === 'town');
      for (const p of found) {
        const x = sx(px(p.lon)), y = sy(py(p.lat)), font = '600 12px "Segoe UI", sans-serif';
        pen.font = font;
        const w = pen.measureText(p.name).width;
        pen.beginPath(); pen.arc(x, y, 3, 0, 7); pen.fillStyle = c.ink; pen.fill(); pen.strokeStyle = c.panel; pen.lineWidth = 1.5; pen.stroke();
        taken.push([x - 4, y - 4, x + 4, y + 4]); // no other name over it
        [[x + 6 + w / 2, y], [x - 6 - w / 2, y], [x, y + 13], [x, y - 13]].some(([x, y]) => put(p.name, x, y, font, c.ink));
      }
      const shapes = (layer, font, color) => { for (const s of layer.shapes) if (s.name && s.boxes.some(b => meets(b, v))) put(s.name, sx(px(s.at[0])), sy(py(s.at[1])), font, color); };
      if (wide > 5) for (const s of M.map.countries.shapes) {
        if (!s.name || !s.boxes.some(b => meets(b, v))) continue;
        const font = '600 12px "Segoe UI", sans-serif', x = sx(px(s.at[0])), y = sy(py(s.at[1])), to = (x, y) => put(s.name, x, y, font, c.ink);
        if (to(x, y)) continue;
        // Its usual place is out of view or taken: somewhere else in the country, or next to a circle that is in the way
        pen.font = font;
        const w = pen.measureText(s.name).width;
        if (elsewhere(s, v, w, x, y).some(([x, y]) => to(x, y))) continue;
        if (taken.slice(0, marks).some(o => meets(o, [x - w / 2, y - 7, x + w / 2, y + 7]))) [-18, 18, -34, 34, -50, 50].some(by => s.boxes.some(b => sy(b[1]) < y + by && sy(b[3]) > y + by && sx(b[0]) < x && sx(b[2]) > x) && to(Math.max(w / 2 + 3, Math.min(M.w - w / 2 - 3, x)), y + by));
      }
      if (wide < 14) shapes(M.map.provinces, 'italic 12px "Segoe UI", sans-serif', c.muted);
      const towns = (list) => { for (const [name, lat, lon] of list) if (!found.some(p => p.name === name && km(p, { lat, lon }) < 3)) put(name, sx(px(lon)), sy(py(lat)), '11.5px "Segoe UI", sans-serif', c.ink, true); };
      if (wide < 60) towns(M.towns.slice(0, wide > 20 ? 15 : 60));
      if (!near.length) return;
      roadNumbers(c, v, wide, near, taken); // where the names of places leave room
      pen.font = '10.5px "Segoe UI", sans-serif'; pen.textAlign = 'right';
      pen.strokeStyle = c.panel; pen.lineWidth = 3; pen.strokeText(CREDIT, M.w - 5, M.h - 8);
      pen.fillStyle = c.muted; pen.fillText(CREDIT, M.w - 5, M.h - 8);
    };
    /** The numbers of the main roads, each once in a while along the road */
    const roadNumbers = (c, v, wide, near, taken) => {
      const placed = new Map();
      pen.font = '9.5px "Segoe UI", sans-serif'; pen.textAlign = 'center';
      for (const kind of wide < 1.3 ? [0, 1, 2] : wide < 4 ? [0] : []) for (const { b } of near) for (const l of b ? b.roads[kind] : []) {
        const text = l.ref.split(';')[0].trim();
        if (!text || text.length > 8 || !meets(l.box, v) || Math.max(l.box[2] - l.box[0], l.box[3] - l.box[1]) * M.k < 40) continue;
        const w = pen.measureText(text).width / 2 + 4, others = placed.get(text) || [], n = l.at.length / 2;
        for (const part of [0.5, 0.25, 0.75]) {
          const i = Math.floor(n * part) * 2, x = sx(l.at[i]), y = sy(l.at[i + 1]), box = [x - w, y - 7, x + w, y + 7];
          if (box[0] < 2 || box[2] > M.w - 2 || box[1] < 2 || box[3] > M.h - 2 || others.some(o => Math.hypot(o[0] - x, o[1] - y) < 170) || taken.some(o => meets(o, box))) continue;
          taken.push(box); placed.set(text, others.concat([[x, y]]));
          pen.beginPath(); pen.roundRect(x - w, y - 6.5, 2 * w, 13, 3);
          pen.fillStyle = c.panel; pen.fill(); pen.strokeStyle = c.roads[kind]; pen.lineWidth = 1; pen.stroke();
          pen.fillStyle = c.muted; pen.fillText(text, x, y + 0.5);
          break;
        }
      }
      pen.textAlign = 'left';
    };
    const pins = (c) => {
      const order = { other: 0, saved: 1, on: 2 };
      for (const p of M.pins.filter(p => p.kind !== 'town').sort((a, b) => order[a.kind] - order[b.kind])) {
        const x = sx(px(p.lon)), y = sy(py(p.lat)), r = p.kind === 'on' ? 7 : 5.5;
        pen.beginPath();
        pen.arc(x, y - r * 2, r, Math.PI * 0.85, Math.PI * 0.15);
        pen.lineTo(x, y);
        pen.closePath();
        pen.fillStyle = p.kind === 'on' ? c.warn : p.kind === 'saved' ? c.accent : c.gold;
        pen.strokeStyle = p.kind === 'other' ? c.ink : c.panel; pen.lineWidth = p.kind === 'other' ? 1 : 1.5;
        pen.fill(); pen.stroke();
      }
    };
    const scale = (c) => {
      const each = AROUND * Math.cos(latAt(M.y) * RAD) / M.k; // km in a pixel
      const most = each * 90, ten = 10 ** Math.floor(Math.log10(most)), size = [5, 2, 1].map(n => n * ten).find(n => n <= most), w = size / each;
      const text = size < 1 ? Math.round(size * 1000) + ' m' : size + ' km', y = M.h - 8;
      pen.font = '11px "Segoe UI", sans-serif'; pen.textAlign = 'left'; pen.textBaseline = 'alphabetic';
      for (const [color, width] of [[c.panel, 4], [c.ink, 1.3]]) {
        pen.strokeStyle = color; pen.lineWidth = width;
        pen.beginPath(); pen.moveTo(8, y - 5); pen.lineTo(8, y); pen.lineTo(8 + w, y); pen.lineTo(8 + w, y - 5); pen.stroke();
        if (color === c.panel) pen.strokeText(text, 12, y - 5);
      }
      pen.fillStyle = c.ink; pen.fillText(text, 12, y - 5);
    };

    // With the mouse, by touch, and with the keyboard
    const down = new Map();
    let far = 0, pinch = 0;
    canvas.addEventListener('pointerdown', (e) => { if (e.button) return; canvas.setPointerCapture(e.pointerId); if (!down.size) far = 0; down.set(e.pointerId, [e.offsetX, e.offsetY]); pinch = 0; });
    canvas.addEventListener('pointermove', (e) => {
      const was = down.get(e.pointerId), x = e.offsetX, y = e.offsetY;
      if (!was) { if (onHover) onHover(x, y); return; }
      if (down.size === 1) {
        far += Math.hypot(x - was[0], y - was[1]);
        if (far > 4) { if (onHover) onHover(null); M.touched = true; M.x -= (x - was[0]) / M.k; M.y -= (y - was[1]) / M.k; canvas.classList.add('drag'); moved(); }
        down.set(e.pointerId, [x, y]);
        return;
      }
      down.set(e.pointerId, [x, y]);
      far = 99;
      const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d;
    });
    const up = (e) => { canvas.classList.remove('drag'); pinch = 0; return down.delete(e.pointerId); };
    const pick = (x, y) => {
      // To the accuracy of a pixel on the screen, and no more
      const digits = Math.max(1, Math.min(5, Math.ceil(Math.log10(M.k / 360)))), round = (n) => +n.toFixed(digits);
      onPick({ lat: round(latAt(M.y + (y - M.h / 2) / M.k)), lon: Math.max(-180, Math.min(180, round(lonAt(M.x + (x - M.w / 2) / M.k)))) });
    };
    canvas.addEventListener('pointerup', (e) => {
      if (!up(e) || far > 4) return;
      if (onClick) { onClick(e.offsetX, e.offsetY); return; }
      const x = e.offsetX, y = e.offsetY, pin = M.pins.find(p => !['on', 'town'].includes(p.kind) && Math.hypot(sx(px(p.lon)) - x, sy(py(p.lat)) - 9 - y) < 11);
      if (pin) onPick({ lat: pin.lat, lon: pin.lon }, pin.id); else pick(x, y);
    });
    canvas.addEventListener('pointercancel', up);
    if (onHover) canvas.addEventListener('pointerleave', () => onHover(null));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016) * (e.deltaMode ? 16 : 1)), e.offsetX, e.offsetY); }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], by = (e.shiftKey ? 2 : 30) / M.k;
      if (step) { M.touched = true; M.x += step[0] * by; M.y += step[1] * by; moved(); }
      else if (e.key === '+' || e.key === '=') zoom(1.6);
      else if (e.key === '-') zoom(1 / 1.6);
      else if (e.key === 'Enter' && onPick) pick(M.w / 2, M.h / 2);
      else if (e.key === '0' && onFit) onFit();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    canvas.addEventListener('focus', draw);
    canvas.addEventListener('blur', draw);

    /** Show all of these points, and at least so many km across */
    const look = (points, wide) => {
      M.want = null; M.touched = false; M.last = [points, wide];
      if (!M.w) { M.want = [points, wide]; return; } // as soon as it has a size
      if (!points.length) { M.x = 0.5; M.y = 0.4; M.k = 0; moved(); return; }
      const xs = points.map(p => px(p.lon)), ys = points.map(p => py(p.lat)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      M.x = (x0 + x1) / 2; M.y = (y0 + y1) / 2;
      M.k = Math.min(AROUND * Math.cos(latAt(M.y) * RAD) / wide * M.w, (M.w - 60) / Math.max(1e-9, x1 - x0), (M.h - 60) / Math.max(1e-9, y1 - y0));
      moved();
    };
    new ResizeObserver(() => {
      const w = canvas.clientWidth, ht = canvas.clientHeight;
      if (!w || !ht || (w === M.w && ht === M.h)) return;
      M.w = w; M.h = ht;
      if (M.want) look(...M.want); else if (M.last && !M.touched) look(...M.last); else moved();
    }).observe(el);
    const ready = load().then((map) => { M.map = map; el.hidden = !map; moved(); return map; });
    return {
      el, look, ready, draw,
      /** Has it been moved since look? */
      touched: () => M.touched,
      pins(list) { M.pins = list; draw(); },
      /** Go to these points: so many km across, or as it is if they are in view and it is closer already */
      reveal(points, wide) {
        if (!M.w) return;
        const seen = points.every(p => { const x = sx(px(p.lon)), y = sy(py(p.lat)); return x > 15 && y > 25 && x < M.w - 15 && y < M.h - 10; }), was = M.k;
        const close = AROUND * Math.cos(latAt(M.y) * RAD) / M.k * M.w <= wide;
        if (!seen || !close) { look(points, wide); if (close && points.length === 1) { M.k = Math.max(M.k, was); moved(); } }
        M.touched = true;
      },
      /** What it shows now, for go */
      view: () => ({ x: M.x, y: M.y, k: M.k, touched: M.touched, last: M.last }),
      go(view) { Object.assign(M, view); moved(); },
      /** Where a position is on the canvas now */
      at(p) { return [sx(px(p.lon)), sy(py(p.lat))]; },
    };
  }

  // ---------- what the place list has ----------
  const found = new Map(); // place: what the finder said (see find in places.js), or null if it can't be asked
  const asking = new Map(); // place: the question it is in now, so that it isn't asked twice
  /** Look up places that weren't yet, a few at a time. got() is called after each few, and stops it by returning false. */
  async function lookUp(places, got) {
    for (let some; (some = places.filter(p => !found.has(p)).slice(0, 10)).length;) {
      const asked = some.find(p => asking.has(p));
      if (asked !== undefined) await asking.get(asked);
      else {
        const job = Storage.findPlaces(some).then(answers => some.forEach((p, j) => found.set(p, answers[j]))).finally(() => some.forEach(p => asking.delete(p)));
        for (const p of some) asking.set(p, job);
        await job;
      }
      if (got() === false) return;
    }
  }

  let preparing = false;
  /** Read the map and look up the places of the open trees when the window has nothing else to do, so that the Map view doesn't have to wait
   * for them: opening the lists of large countries takes seconds. If it fails, the Map view tries again, and says so. */
  function prepare() {
    if (preparing || !Storage.isNative) return;
    preparing = true;
    const { Trees } = FT;
    const todo = () => [...new Set([Trees.active, ...Trees.list].filter(Boolean).flatMap(d => { const t = Trees.of(d).tree; return t ? [...t.placePositions()].filter(([p, x]) => !x.at.length && !found.has(p)).map(x => x[0]) : []; }))];
    requestIdleCallback(async () => {
      try {
        await load();
        for (let places; (places = todo()).length;) await lookUp(places, () => true); // again, if another tree was opened meanwhile
      } catch (e) { console.error('Could not prepare the map:', e); } finally { preparing = false; }
    }, { timeout: 2000 });
  }

  const KINDS = { s: 'city, town or village', x: 'part of a town', h: 'former settlement', n: 'country', 1: 'province or state', 2: 'county', d: 'district', o: 'former district', i: 'island', r: 'region', l: 'locality', f: 'farm', m: 'mine', c: 'church or cemetery' };
  const WIDE = { n: 2500, 1: 900, 2: 200, r: 300, o: 200, i: 200 }; // km to show around it, 50 for the rest
  const SHORT = { exact: 'Exact match', choose: 'Choose', check: 'Check', in: 'Town only', near: 'Area only', area: 'Area', none: 'Not found' };
  const SAYS = {
    exact: 'Found in the place list, but not saved yet. If this is the right place, save it.',
    choose: 'Several places have this name. Choose the right one.',
    check: 'This may be the right place. Check it before saving.',
    in: 'Only the town was found, not the exact place. Click the map to set the position more exactly.', // (with its name, see says)
    near: 'Only the area was found, not the place itself. Click the map to set the position.',
    area: 'This is an area, so the position is its centre.',
    none: 'Not found in the place list. Click the map or enter coordinates.',
  };
  /** How a place is doing, for the list: { text, done, key }. saved: from placePositions; key: saved, partly, differs, or how sure the finder is */
  function status(place, saved) {
    if (saved && saved.at.length) return saved.at.length > 1 ? { text: 'Differs', key: 'differs' } : saved.without ? { text: 'Partly saved', key: 'partly' } : { text: 'Saved', done: true, key: 'saved' };
    const f = found.get(place);
    return { text: f ? SHORT[f.sure] : '', key: f ? f.sure : '' };
  }

  /** Where a place is, to see and change. save(place, position or null) puts it in the tree, and saveNext(place, position) also goes on to
   * the next place. Returns { el, show(place, saved), update(), focus(), map }. */
  function panel({ save, saveNext }) {
    let place = null, saved = null, options = [], on = null, touched = false;
    const says = h('div.muted.place-says', { 'aria-live': 'polite' }), list = h('div.place-options', { role: 'radiogroup', 'aria-label': 'Position' });
    const hand = h('input.f', { type: 'text', placeholder: 'Latitude, longitude', 'aria-label': 'Coordinates', title: 'For example: 53.83, -1.95 or 53°49′48″N 1°57′0″W' }), wrong = h('div.place-wrong');
    const nextButton = h('button.btn.primary', { type: 'button', title: 'Save this position and go to the next place that isn\'t saved', onclick: () => { const p = chosen(); if (p) saveNext(place, p); } }, 'Save and next');
    nextButton.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); }); // holding Enter down doesn't save places that nobody has seen
    const saveButton = h('button.btn', { type: 'button', onclick: () => { const p = chosen(); if (p) save(place, p); } }, 'Save position');
    const removeButton = h('button.btn', { type: 'button', onclick: () => save(place, null) }, 'Remove position');
    const map = create({ onPick: (p, id) => { if (id) choose(id); else { hand.value = Position.text(p); choose('hand'); } } });
    map.ready.catch(e => { console.error(e); says.textContent = 'The map could not be opened.'; });
    const handBox = h('input', { type: 'radio', name: 'place-position', 'aria-label': 'Set by hand', onchange: () => choose('hand') });
    const handRow = h('div.place-hand', h('label', handBox, ' Set by hand'), hand);
    const el = h('div.place-panel', h('h4.tidy-head', 'Position'), says, map.el, list, handRow, wrong, h('div.place-do', nextButton, saveButton, removeButton));
    let wanted = false; // the keyboard should be at the button that saves it, once there is something to save

    const chosen = () => (on === 'hand' ? Position.parse(hand.value) : (options.find(o => o.id === on) || {}).p) || null;
    const choose = (id) => { on = id; touched = true; mark(); const p = chosen(); if (p) map.reveal([p], 50); };
    hand.addEventListener('input', () => { on = 'hand'; touched = true; mark(); const p = chosen(); if (p) map.reveal([p], 50); });
    hand.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); if (!saveButton.disabled) saveButton.click(); } });

    /** Show which one is chosen */
    const mark = () => {
      const p = chosen();
      for (const r of list.querySelectorAll('input')) r.checked = r.value === on;
      handBox.checked = on === 'hand';
      wrong.textContent = on === 'hand' && hand.value.trim() && !p ? 'Enter coordinates as latitude, longitude. For example: 53.83, -1.95' : '';
      saveButton.disabled = !p || (saved.at.length === 1 && !saved.without && Position.same(p, saved.at[0]));
      nextButton.disabled = saveButton.disabled;
      removeButton.hidden = !saved.at.length;
      if (wanted && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)) && el.isConnected) {
        const to = !nextButton.disabled ? nextButton : list.querySelector('input') || (found.has(place) ? hand : null);
        if (to) { wanted = false; to.focus({ preventScroll: true }); }
      }
      const lone = options.filter(o => !o.saved).length === 1 && p; // one town was found, and something else is chosen: it isn't something to choose from
      map.pins([...options.map(o => ({ id: o.id, ...o.p, name: o.name, kind: o.id === on ? 'on' : o.saved ? 'saved' : lone && 'sxh'.includes(o.kind) ? 'town' : 'other' })), ...(on === 'hand' && p ? [{ id: 'hand', ...p, name: short(place), kind: 'on' }] : [])]);
    };
    /** Everything there is to choose from */
    const update = (fresh) => {
      if (!place) return;
      const f = found.get(place), all = f && f.at ? [f.at, ...f.others] : [], many = saved.at.length > 1 || saved.without > 0;
      const about = (x) => [x.name, ...(x.areas || []), x.countryName].filter(Boolean).join(', ');
      options = saved.at.map((p, i) => {
        const x = all.find(y => Position.same(y, p));
        return { id: 's' + i, p: { lat: p.lat, lon: p.lon }, saved: true, name: short(place), text: many ? 'Saved for ' + plural(p.uses, 'event') : 'Saved position', sub: x ? about(x) : Position.text(p) };
      });
      all.forEach((x, i) => { if (!saved.at.some(p => Position.same(p, x))) options.push({ id: 'f' + i, p: { lat: x.lat, lon: x.lon }, kind: x.kind, name: [x.name, all.length > 1 && (x.areas || [])[0]].filter(Boolean).join(', '), text: about(x), sub: KINDS[x.kind] }); });
      if (fresh || !touched) on = saved.at.length === 1 ? 's0' : !saved.at.length && f && ['exact', 'check', 'in', 'area'].includes(f.sure) ? 'f0' : null;
      const away = saved.at.length === 1 && f && f.sure === 'exact' ? km(saved.at[0], f.at) : 0;
      says.textContent = saved.at.length > 1 ? 'Events at this place have different positions. Choose one to use for all of them.'
        : saved.without && saved.at.length ? `Not saved for ${plural(saved.without, 'event')} at this place yet.`
          : away > 25 ? `The place list has this place ${Math.round(away).toLocaleString()} km from the saved position.`
            : saved.at.length ? 'Saved in your tree.' : f ? (f.sure === 'in' ? SAYS.in.replace('the town', () => f.at.name) : SAYS[f.sure]) : f === null ? 'Enter coordinates to set the position.' : 'Looking up…';
      clear(list).append(...options.map(o => h('label', h('input', { type: 'radio', name: 'place-position', value: o.id, onchange: () => choose(o.id) }), h('span', o.text, h('span.muted', ' · ' + o.sub)))));
      mark();
      if (fresh || !touched) {
        const now = options.find(o => o.id === on), close = options.filter(o => o.saved || !f || f.sure !== 'near' || o.id === 'f0');
        if (now) map.look([now.p], WIDE[now.kind] || 50); else map.look(close.slice(0, 8).map(o => o.p), close.length ? WIDE[close[0].kind] || 50 : 0);
      }
    };
    return {
      el, map, update,
      /** Put the keyboard where this place can be saved, as soon as that is known */
      focus() { wanted = true; mark(); },
      show(p, s) {
        wanted = false; place = p; saved = s || { at: [], without: 0 }; touched = false; hand.value = '';
        update(true);
        if (!found.has(p)) lookUp([p], () => { if (place === p) update(); }).catch(e => { console.error(e); if (place === p) says.textContent = 'The place list could not be opened.'; });
      },
    };
  }

  FT.PlaceMap = { create, panel, lookUp, prepare, status, found: (place) => found.get(place) };
})(window);
