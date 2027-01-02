/* richtext.js — bold, italics and lists in notes.
 *
 * A note is kept everywhere as plain text, so searching, merging and other programs all work with it. What is bold and so on is
 * saved beside it, as GEDCOM 7 provides for: the note's text, with a translation of it to HTML (see Tree.noteLines in model.js).
 * Here a note is a list of lines, { list, runs }: list is 'ul' or 'ol' for an item of a bulleted or numbered list, otherwise '';
 * runs are { t, b, i, u, s, sup, sub }: text that is bold, italic, underlined, struck through, or above or below the line.
 * HTML can come from anyone's file or be pasted, so it is only ever read here, never shown as it is.
 */
(function (root) {
  'use strict';

  const FORMAT = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', ins: 'u', s: 's', strike: 's', del: 's', sup: 'sup', sub: 'sub' };
  const FORMATS = ['b', 'i', 'u', 's', 'sup', 'sub'];
  const PARAGRAPH = new Set(['p', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']); // a blank line between them
  const BLOCK = new Set([...PARAGRAPH, 'div', 'li', 'ul', 'ol', 'tr', 'table', 'pre', 'section', 'article', 'header', 'footer', 'dl', 'dt', 'dd', 'body', 'html', 'hr', 'address', 'figure']);
  const EMPTY = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'col', 'source', 'embed', 'base']);
  const UNSEEN = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'iframe', 'object', 'svg']);
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„', hellip: '…', bull: '•', euro: '€', trade: '™', dagger: '†', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š' };
  ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest '
    + 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
    + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml')
    .split(' ').forEach((name, i) => { NAMED[name] = String.fromCharCode(160 + i); });
  const HARD = '\u00A0'; // a space that HTML doesn't leave out

  // Numbers 128 to 159 mean the curly quotes, dashes and so on of Windows, as in every browser. (A space here: there is none.)
  const WINDOWS = '€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ', windows = (n) => WINDOWS[n - 128].trim();

  function unescape(s) {
    return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,30}));/gi, (all, dec, hex, name) => {
      if (name) return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : all;
      const n = dec ? +dec : parseInt(hex, 16);
      if (n >= 128 && n < 160) return windows(n);
      return n >= 32 && n <= 0x10FFFF && !(n >= 0xD800 && n < 0xE000) ? String.fromCodePoint(n) : n === 9 || n === 10 ? ' ' : '';
    });
  }
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const textOf = (line) => line.runs.map(r => r.t).join('');
  const sameLook = (a, b) => FORMATS.every(k => !a[k] === !b[k]);
  /** Lines in their one proper form: runs that look the same together, no empty ones, and no empty lines at either end */
  function tidy(lines) {
    let out = lines.map(({ list, runs }) => {
      const joined = [];
      for (const r of runs) {
        const t = r.t.replace(/\u00A0/g, ' ').replace(/\t/g, '    ').replace(/[\r\n\x0B\x0C\x85\u2028\u2029]+/g, ' '), last = joined[joined.length - 1];
        if (!t) continue;
        if (last && sameLook(last, r)) last.t += t;
        else joined.push(Object.assign({ t }, ...FORMATS.filter(k => r[k]).map(k => ({ [k]: true }))));
      }
      return { list: list || '', runs: joined.some(r => r.t.trim()) ? joined : [] };
    }).filter(l => l.runs.length || !l.list);
    while (out.length && !out[0].runs.length) out = out.slice(1);
    while (out.length && !out[out.length - 1].runs.length) out.pop();
    if (out.length) {
      const trim = (line, at, fn) => { const r = line.runs; while (r.length && !fn(r[at()].t)) r.splice(at(), 1); r[at()].t = fn(r[at()].t); };
      const first = out[0], last = out[out.length - 1];
      trim(first, () => 0, (s) => s.trimStart());
      trim(last, () => last.runs.length - 1, (s) => s.trimEnd());
    }
    return out;
  }

  /** Lines from HTML. exact: spaces and line breaks in the text count as they are, as in the box a note is typed in. */
  function fromHtml(html, exact, links) {
    const out = [], open = []; // open: the tags we are inside, [{ tag, look }]
    let cur = null, last = '', unseen = '';
    const inside = (test) => open.some(x => test(x.tag));
    const listNow = () => { for (let i = open.length - 1, li = false; i >= 0; i--) { if (open[i].tag === 'li') li = true; else if (/^[uo]l$/.test(open[i].tag)) return li ? open[i].tag : ''; else if (!i) return li ? 'ul' : ''; } return ''; };
    const look = () => Object.assign({}, ...open.map(x => x.look));
    const start = () => cur || (cur = { list: listNow(), kind: inside(t => PARAGRAPH.has(t)) ? 'p' : 'div', parts: [[]] });
    /** The end of a paragraph, item and so on */
    const flush = () => {
      if (!cur) return;
      const { list, kind, parts } = cur, breaks = parts.length > 1;
      cur = null;
      for (const runs of parts) { // spaces in a row count as one, and those at the ends don't count
        let before = ' ';
        for (const r of runs) { if (before === ' ') r.t = r.t.replace(/^ +/, ''); if (r.t) before = r.t.slice(-1); }
        for (let i = runs.length - 1; i >= 0; i--) { runs[i].t = runs[i].t.replace(/ +$/, ''); if (runs[i].t) break; }
      }
      const blank = (runs) => runs.every(r => !r.t.trim());
      if (breaks && blank(parts[parts.length - 1])) parts.pop(); // a line break at the very end shows nothing
      if (!breaks && blank(parts[0])) return;
      const now = list ? 'list' : kind;
      if (out.length && now !== 'list' && last !== 'list' && (now === 'p' || last === 'p')) out.push({ list: '', runs: [] });
      if (list) out.push({ list, runs: parts.flatMap((runs, i) => (i ? [{ t: ' ' }] : []).concat(runs)) });
      else for (const runs of parts) out.push({ list: '', runs });
      last = now;
    };
    const say = (text, keep) => {
      const l = look();
      if (!keep) { const t = unescape(text.replace(/[ \t\r\n\f]+/g, ' ')); if (cur || /[^ ]/.test(t)) start().parts[start().parts.length - 1].push(Object.assign({ t }, l)); return; }
      unescape(text).replace(/\t/g, '    ').replace(/ /g, HARD).split(/\r\n|\r|\n/).forEach((t, i) => {
        if (i) start().parts.push([]);
        if (t) start().parts[start().parts.length - 1].push(Object.assign({ t }, l));
      });
    };
    /** The address of a link goes after its words, unless those are the address */
    const address = (a) => {
      const words = cur ? cur.parts.flat().slice(a.at).map(r => r.t).join('') : '', bare = (s) => s.toLowerCase().replace(/^(https?:\/\/|mailto:)/, '').replace(/\/$/, '');
      if (!bare(words).includes(bare(a.href))) say((/\S/.test(words) ? ' (' : '(') + a.href.replace(/&/g, '&amp;').replace(/</g, '&lt;') + ')');
    };
    const close = (tag) => { const i = open.map(x => x.tag).lastIndexOf(tag); if (i >= 0) open.length = i; };

    for (const m of String(html || '').matchAll(/<!--[^]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi)) {
      const [all, end, name, attrs] = m, tag = (name || '').toLowerCase();
      if (unseen) { if (end && tag === unseen) unseen = ''; continue; }
      if (!name) { if (!/^<[!?]/.test(all)) say(all, exact || inside(t => t === 'pre')); continue; }
      if (tag === 'br') { if (!end) start().parts.push([]); continue; }
      if (BLOCK.has(tag)) flush();
      if (end) { const a = tag === 'a' && links && open[open.length - 1]; if (a && a.href) address(a); close(tag); continue; }
      if (UNSEEN.has(tag)) { if (!/\/\s*$/.test(attrs)) unseen = tag; continue; }
      if ((tag === 'td' || tag === 'th') && cur) say(' ');
      if (EMPTY.has(tag)) continue;
      if (tag === 'p' && inside(t => t === 'p')) close('p'); // these two needn't be closed
      if (tag === 'li') { const li = open.map(x => x.tag).lastIndexOf('li'); if (li >= 0 && !open.slice(li).some(x => /^[uo]l$/.test(x.tag))) open.length = li; }
      const style = (/\bstyle\s*=\s*("[^"]*"|'[^']*')/i.exec(attrs) || ['', ''])[1].toLowerCase(), css = (key) => (new RegExp('(?:^|[;"\'\\s])' + key + '\\s*:\\s*([a-z0-9]+)').exec(style) || [])[1];
      const lk = FORMAT[tag] ? { [FORMAT[tag]]: true } : /^h[1-6]$/.test(tag) ? { b: true } : {}, weight = css('font-weight'), slant = css('font-style');
      if (weight) lk.b = weight === 'bold' || weight === 'bolder' || +weight >= 600;
      if (slant) lk.i = slant === 'italic' || slant === 'oblique';
      const to = tag === 'a' && links && /(?:^|\s)href\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/i.exec(attrs), href = to ? unescape(to[1].replace(/^["']|["']$/g, '')).trim() : '';
      open.push(/^(https?:|mailto:|ftp:)/i.test(href) ? { tag, look: lk, href, at: cur ? cur.parts.flat().length : 0 } : { tag, look: lk });
    }
    flush();
    return tidy(out);
  }
  /** Lines from plain text */
  const fromText = (text) => tidy(String(text || '').split(/\r\n|\r|\n/).map(t => ({ list: '', runs: [{ t }] })));

  /** What is before each line: "• ", "1. " or '' */
  function marks(lines) {
    let n = 0;
    return lines.map(l => { n = l.list === 'ol' ? n + 1 : 0; return l.list === 'ol' ? n + '. ' : l.list ? '• ' : ''; });
  }
  /** Plain text from lines: what other programs see */
  function toText(lines) { const m = marks(lines); return lines.map((l, i) => m[i] + textOf(l)).join('\n'); }

  function runsHtml(runs, hard) {
    const all = runs.map(r => r.t).join('');
    let at = 0;
    return runs.map(r => {
      let t = '';
      // A space at the start or end, or after another one, would be left out by whoever shows it
      for (const c of r.t) { t += hard && c === ' ' && (at === 0 || at === all.length - 1 || all[at - 1] === ' ') ? HARD : c; at += c.length; }
      return FORMATS.reduceRight((s, k) => (r[k] ? `<${k}>${s}</${k}>` : s), escape(t));
    }).join('');
  }
  /** HTML from lines, to save. (An item ends with a line break, for programs that don't know lists: they show one item on each line.) */
  function toHtml(lines) {
    let out = '';
    for (let i = 0; i < lines.length;) {
      const list = lines[i].list, from = i;
      while (i < lines.length && lines[i].list === list) i++;
      const group = lines.slice(from, i);
      if (list) { out += `<${list}>${group.map(l => `<li>${runsHtml(l.runs, true)}<br></li>`).join('')}</${list}>`; continue; }
      let para = [];
      const end = () => { if (para.length) out += '<p>' + para.map(l => runsHtml(l.runs, true)).join('<br>') + (para[para.length - 1].runs.length ? '' : '<br>') + '</p>'; para = []; };
      group.forEach((l, n) => {
        // One empty line between two others is what there is between paragraphs
        if (!l.runs.length && para.some(x => x.runs.length) && group.slice(n).some(x => x.runs.length)) end(); else para.push(l);
      });
      end();
    }
    return out;
  }
  /** HTML for the box a note is typed in: each line on its own */
  function toEditor(lines) {
    let out = '';
    lines.forEach((l, i) => {
      if (l.list && (!i || lines[i - 1].list !== l.list)) out += `<${l.list}>`;
      out += l.list ? `<li>${runsHtml(l.runs)}</li>` : `<div>${runsHtml(l.runs) || '<br>'}</div>`;
      if (l.list && (i === lines.length - 1 || lines[i + 1].list !== l.list)) out += `</${l.list}>`;
    });
    return out;
  }

  /** Is there nothing more to these than their text? */
  const isPlain = (lines) => lines.every(l => !l.list && l.runs.every(r => FORMATS.every(k => !r[k])));
  /** Do two plain texts say the same, whatever marks their lists have and however they are spaced? */
  function sameWords(a, b) {
    const words = (s) => s.replace(/[\x80-\x9F]/g, (c) => windows(c.charCodeAt(0))).split(/\r\n|\r|\n/).map(l => l.replace(/^\s*(?:[•*\-–]|\d+[.)])\s+/, '')).join(' ').replace(/[\s\u00A0]+/g, ' ').trim();
    return words(a) === words(b);
  }
  /** All the lines as one, for the middle of a sentence. between: what goes where a line ended */
  function inline(lines, between) { const m = marks(lines); return lines.flatMap((l, i) => [...(i ? [{ t: between }] : []), ...(m[i] ? [{ t: m[i] }] : []), ...l.runs]); }

  const api = { FORMATS, tidy, fromHtml, fromText, toText, toHtml, toEditor, marks, isPlain, sameWords, inline };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.RichText = api; }
})(typeof window !== 'undefined' ? window : globalThis);
