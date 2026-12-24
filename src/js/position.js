/* position.js — where a place is on the map: reading typed coordinates, and GEDCOM's own way of writing them.
 * GEDCOM keeps a position under the place of an event: MAP, with LATI ("N53.83") and LONG ("W1.95"). The tree has those lines
 * in the event's placeExtra, as ['0 MAP', '1 LATI N53.83', '1 LONG W1.95']. */
(function (root) {
  'use strict';

  const ok = (lat, lon) => (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null);
  const N = '([-+]?\\d+(?:\\.\\d+)?)\\s*°?', GAP = '(?:\\s*[,;]\\s*|\\s+)';
  // Two plain numbers, with the letters before them, or with the letters after them
  const PLAIN = new RegExp('^' + N + GAP + N + '$'), BEFORE = new RegExp('^([NSEW])\\s*' + N + '\\s*[,;]?\\s*([NSEW])\\s*' + N + '$'), AFTER = new RegExp('^' + N + '\\s*([NSEW])\\s*[,;]?\\s*' + N + '\\s*([NSEW])$');

  /** Coordinates as people write or copy them: "53.83, -1.95", "N53.83 W1.95" or 53°49'44"N 1°57'4"W. Returns { lat, lon }, or null if it isn't that. */
  function parse(text) {
    const s = String(text || '').trim().toUpperCase().replace(/−/g, '-');
    let m;
    if ((m = PLAIN.exec(s))) return ok(+m[1], +m[2]);
    if ((m = BEFORE.exec(s))) return pair([m[1], +m[2]], [m[3], +m[4]]);
    if ((m = AFTER.exec(s))) return pair([m[2], +m[1]], [m[4], +m[3]]);
    // Degrees, minutes and seconds, each half with its letter
    if (!/^[\d\s.,;:°º'’′"”″NSEW]+$/.test(s) || (s.match(/[NSEW]/g) || []).length !== 2) return null;
    const halves = (/^[NSEW]/.test(s) ? s.split(/(?=[NSEW])/) : s.split(/(?<=[NSEW])/)).map(x => x.replace(/^[\s,;]+|[\s,;]+$/g, ''));
    if (halves.length !== 2) return null;
    const parts = halves.map(x => {
      if (!x.includes('.') && (x.match(/\d,(?=\d)/g) || []).length === 1) x = x.replace(/(\d),(?=\d)/, '$1.'); // "53,45 N", with a decimal comma. "53,49.5N", as photos have it, is degrees and minutes
      const n = (x.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      return n.length && n.length < 4 && n.slice(1).every(v => v < 60) ? [x.match(/[NSEW]/)[0], n[0] + (n[1] || 0) / 60 + (n[2] || 0) / 3600] : null;
    });
    return parts[0] && parts[1] ? pair(...parts) : null;
  }
  /** Two halves, [letter, number], in either order */
  function pair(a, b) {
    if (a[1] < 0 || b[1] < 0) return null;
    if ('EW'.includes(a[0])) [a, b] = [b, a];
    if (!'NS'.includes(a[0]) || !'EW'.includes(b[0])) return null;
    return ok(a[0] === 'S' ? -a[1] : a[1], b[0] === 'W' ? -b[1] : b[1]);
  }

  const short = (n) => String(+Math.abs(n).toFixed(5));
  /** "53.83, -1.95" */
  const text = (p) => [p.lat, p.lon].map(n => String(+n.toFixed(5) || 0)).join(', ');
  const same = (a, b) => !!a && !!b && text(a) === text(b);

  /** The lines of one MAP, and the rest */
  function split(extra) {
    const map = [], rest = [];
    let on = false;
    for (const l of extra || []) { if (/^0 /.test(l)) on = !map.length && /^0 MAP\b/.test(l); (on ? map : rest).push(l); }
    return { map, rest };
  }
  /** The position in an event's placeExtra, or null if there is none that can be read */
  function read(extra) {
    const { map } = split(extra), get = (tag, plus, minus) => {
      const l = map.find(x => x.startsWith('1 ' + tag + ' ')), m = l && /^([A-Z])?\s*([-+]?\d+(?:\.\d+)?)$/i.exec(l.slice(tag.length + 3).trim());
      if (!m) return null;
      const letter = (m[1] || plus).toUpperCase();
      return letter === plus ? +m[2] : letter === minus ? -Math.abs(m[2]) : null; // "S-33.8" is south too
    };
    const lat = get('LATI', 'N', 'S'), lon = get('LONG', 'E', 'W');
    if (lat !== null && lon !== null) return ok(lat, lon);
    const raw = ['1 LATI ', '1 LONG '].map(t => (map.find(x => x.startsWith(t)) || '').slice(t.length));
    return raw[0] && raw[1] ? parse(raw.join(' ')) : null; // some programs write degrees, minutes and seconds
  }
  /** placeExtra with this position instead of the one it has (null: with none). Whatever else is there is kept. Undefined if nothing is left. */
  function write(extra, p) {
    const out = split(extra).rest;
    if (p) out.push('0 MAP', '1 LATI ' + (p.lat < 0 ? 'S' : 'N') + short(p.lat), '1 LONG ' + (p.lon < 0 ? 'W' : 'E') + short(p.lon));
    return out.length ? out : undefined;
  }

  /** Are there lines for a position, even if they can't be read? */
  const has = (extra) => (extra || []).some(l => /^0 MAP\b/.test(l));

  const api = { parse, text, same, read, write, has };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Position = api; }
})(typeof window !== 'undefined' ? window : globalThis);
