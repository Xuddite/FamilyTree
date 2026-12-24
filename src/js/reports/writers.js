/* reports/writers.js — turns a report (see doc.js) into a file: a web page, which is also what is previewed, printed and made into
 * a PDF; Markdown; Word (.docx); Excel (.xlsx); and EPUB. Word, Excel and EPUB files are zip files of XML, written here directly. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../model.js') : root.FT;
  const D = isNode ? require('./doc.js') : root.FT.Doc;
  const Charts = isNode ? require('./charts.js') : root.FT.Charts;
  const { pageSize, plain } = D;

  const esc = Charts.esc;
  const cellOf = (c) => (typeof c === 'string' ? { runs: [c] } : Array.isArray(c) ? { runs: c } : c);
  const linesOf = (c) => { const x = cellOf(c); return x.paras || [x.runs || []]; };
  const isLink = (r) => typeof r === 'object' && !!r.to;

  // ---------------- a web page ----------------
  /** ids: how to link to a block, if not on this same page */
  function inline(runs, ids) {
    const href = (id) => esc(ids ? ids(id) : '#' + id);
    return [].concat(runs || []).map((r, i, all) => {
      if (typeof r === 'string') return esc(r);
      if (r.note) return `<sup>${i && all[i - 1].note ? ', ' : ''}<a href="${href('note-' + r.note)}">${r.note}</a></sup>`;
      let s = esc(r.t);
      if (r.b) s = `<b>${s}</b>`;
      if (r.i) s = `<i>${s}</i>`;
      return isLink(r) ? `<a href="${href(r.to)}">${s}</a>` : s;
    }).join('');
  }
  function tableHtml(b, ids) {
    const total = b.cols.reduce((a, c) => a + c, 0);
    const cell = (c) => {
      const x = cellOf(c), tag = x.th ? 'th' : 'td', body = linesOf(c).map(runs => inline(runs, ids));
      return `<${tag}${x.span ? ` colspan="${x.span}"` : ''}${x.cls ? ` class="${x.cls}"` : ''}>${body.length > 1 ? body.map(s => `<div>${s}</div>`).join('') : body[0] || ''}</${tag}>`;
    };
    // The rows of a month share the height of the table, so that a busy week takes its room from the others
    const row = (cells) => `<tr${b.rowHeight ? ` style="height:${(100 / b.rows.length).toFixed(2)}%"` : ''}>${cells.map(cell).join('')}</tr>`;
    return `<table class="${b.cls}"${b.rowHeight ? ` style="height:${(b.rowHeight * b.rows.length + 5).toFixed(1)}mm"` : ''}><colgroup>${b.cols.map(c => `<col style="width:${(c / total * 100).toFixed(2)}%"/>`).join('')}</colgroup>${b.head ? `<thead><tr>${b.head.map(cell).join('')}</tr></thead>` : ''}<tbody>${b.rows.map(row).join('')}</tbody></table>`;
  }
  function blockHtml(b, ids) {
    const id = b.id ? ` id="${b.id}"` : '';
    if (b.k === 'h') return `<h${b.level}${id}${b.cls ? ` class="${b.cls}"` : ''}>${inline(b.runs, ids)}</h${b.level}>`;
    if (b.k === 'p') return `<p${id}${b.cls || b.keep ? ` class="${b.cls || 'keep'}"` : ''}>${inline(b.runs, ids)}</p>`;
    if (b.k === 'item') return `<p${id} class="item${b.spouse ? ' spouse' : ''}${b.muted ? ' muted' : ''}" style="margin-left:${Math.min(b.level, 14) * 5}mm">${inline(b.runs, ids)}</p>`;
    if (b.k === 'table') return tableHtml(b, ids);
    if (b.k === 'chart') return `<div class="chart">${Charts.toSvg(b, b.frame ? ' class="sheet"' : '')}${b.caption ? `<div class="caption">${esc(b.caption)}</div>` : ''}</div>`;
    if (b.k === 'notes') return `<ol class="notes">${b.items.map(x => `<li id="note-${x.n}">${inline(x.runs, ids)}</li>`).join('')}</ol>`;
    return b.k === 'break' ? '<div class="break"></div>' : '';
  }

  const LOOK = `body { font: 10pt/1.42 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #1c1c1c; margin: 0; }
h1 { font-size: 18pt; line-height: 1.2; margin: 0 0 1mm; } h2 { font-size: 13pt; margin: 6mm 0 2mm; } h3 { font-size: 11pt; margin: 4mm 0 1mm; }
h1, h2, h3, .keep { break-after: avoid; } h2.month { font-size: 17pt; margin: 0 0 2mm; text-align: center; }
.subtitle { color: #555; margin: 0 0 4mm; font-size: 11pt; } p { margin: 0 0 2mm; orphans: 2; widows: 2; } .muted { color: #555; } p.notes { white-space: pre-wrap; margin-left: 4mm; }
p.item { margin: 0 0 1mm; padding-left: 5mm; text-indent: -5mm; } p.spouse { padding-left: 10mm; }
a { color: inherit; text-decoration: none; } sup { font-size: 7pt; line-height: 0; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 4mm; font-size: 9pt; line-height: 1.3; } thead { display: table-header-group; } tr { break-inside: avoid; }
th, td { border: 0.2mm solid #a9a9a9; padding: 0.8mm 1.6mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; } th { background: #f1efeb; font-weight: 600; }
table.facts th { font-weight: 400; } table.facts th.who { font-size: 10.5pt; background: #e4dfd6; } table.facts { break-inside: avoid; }
table.calendar { margin: 0; font-size: 7.5pt; line-height: 1.22; } table.calendar th { text-align: center; } table.calendar td b { font-size: 10pt; } table.calendar td.off { background: #f5f5f5; }
ol.notes { padding-left: 7mm; font-size: 9pt; } ol.notes li { margin: 0 0 1mm; }
.chart { text-align: center; } .chart svg { display: block; margin: 0 auto 4mm; max-width: 100%; height: auto; } .break { break-after: page; height: 0; }`;

  /** The whole report as a page that needs nothing else, and prints on the right size of paper.
   * footer: what goes at the foot of each printed page beside its number */
  function toHtml(doc, footer) {
    const { w, h, margin } = pageSize(doc.page), text = (s) => '"' + M.allowedText(s).replace(/["\\]/g, '\\$&').replace(/[<\n\r]/g, ' ') + '"', exact = doc.blocks.some(b => b.exact);
    const page = `@page { size: ${w}mm ${h}mm; margin: ${margin}mm; ${doc.drawing ? '' : `@bottom-left { content: ${text(footer || '')}; font: 7.5pt "Segoe UI", Arial, sans-serif; color: #555; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt "Segoe UI", Arial, sans-serif; color: #555; }`} }`;
    // On the screen each report is a sheet of paper; what fits a page exactly is shown as one page after another
    const screen = `@media screen { html { background: #d9d9d9; } body { padding: 6mm; } main { background: #fff; width: ${w}mm; min-height: ${h}mm; margin: 0 auto; padding: ${margin}mm; box-sizing: border-box; box-shadow: 0 1px 5px rgba(0,0,0,.35); } a:hover { text-decoration: underline; } .break { height: 6mm; margin: ${margin}mm -${margin}mm; background: #d9d9d9; } }`;
    const drawing = exact ? '.chart svg { margin: 0 auto; max-width: none; height: none; } .chart svg.sheet { outline: 0.15mm dashed #999; } .caption { font-size: 7.5pt; color: #555; text-align: right; line-height: 5mm; height: 5mm; }' : '';
    return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8"/>\n<meta name="viewport" content="width=device-width"/>\n<title>${esc(doc.title)}</title>\n<style>\n${LOOK}\n${drawing}\n${page}\n${screen}\n</style>\n</head>\n<body>\n<main>\n${heading(doc)}${doc.blocks.map(b => blockHtml(b)).join('\n')}\n</main>\n</body>\n</html>\n`;
  }
  const heading = (doc) => (doc.noTitle ? '' : `<h1>${esc(doc.title)}</h1>\n${doc.subtitle ? `<p class="subtitle">${esc(doc.subtitle)}</p>\n` : ''}`);

  // ---------------- for files that can't hold a drawing ----------------
  /** The blocks with each drawing replaced by what stands in for it */
  function undrawn(doc) { return doc.blocks.flatMap(b => (b.k === 'chart' ? b.alt || [] : b.k === 'break' && doc.blocks.some(x => x.k === 'chart') ? [] : [b])); }

  // ---------------- Markdown ----------------
  function toMarkdown(doc) {
    const safe = (s) => M.allowedText(s).replace(/([\\`*_[\]<>|#~])/g, '\\$1').replace(/&(?=#?\w+;)/g, '\\&');
    const text = (runs) => [].concat(runs || []).map((r) => {
      if (typeof r === 'string') return safe(r);
      if (r.note) return `[^${r.note}]`;
      const [, before, core, after] = /^(\s*)([^]*?)(\s*)$/.exec(r.t), mark = (r.b ? '**' : '') + (r.i ? '*' : ''); // no spaces inside the marks
      return before + (core ? mark + safe(core) + [...mark].reverse().join('') : '') + after;
    }).join('');
    const line = (runs) => text(runs).replace(/\s*\n\s*/g, ' ').trim(), start = (s) => s.replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2').replace(/^([-+])(?=\s|$)/, '\\$1');
    const out = doc.noTitle ? [`# ${safe(doc.title)}`] : [`# ${safe(doc.title)}`, ...(doc.subtitle ? [safe(doc.subtitle)] : [])];
    let list = false;
    const add = (s, item) => { if (item && list) out[out.length - 1] += '\n' + s; else out.push(s); list = !!item; };
    for (const b of undrawn(doc)) {
      if (b.k === 'h') add('#'.repeat(b.level) + ' ' + line(b.runs));
      else if (b.k === 'p' && b.cls === 'notes') add(text(b.runs).trim().split(/\n\s*\n/).map(p => p.split('\n').map(x => start(x.trim())).join('  \n')).join('\n\n'));
      else if (b.k === 'p') add(start(line(b.runs)));
      else if (b.k === 'item' && b.list) add('  ' + (b.list === 'ol' ? b.runs[0] : '- ') + start(line(b.runs.slice(1))), true);
      else if (b.k === 'item') add('  '.repeat(b.level) + (b.spouse ? '  ' : '') + '- ' + start(line(b.runs)), true);
      else if (b.k === 'notes') add(b.items.map(x => `[^${x.n}]: ${line(x.runs)}`).join('\n'));
      else if (b.k === 'table') {
        const n = b.cols.length, cells = (r) => { const all = r.flatMap(c => [linesOf(c).map(line).filter(Boolean).join('<br>'), ...Array((cellOf(c).span || 1) - 1).fill('')]); return '| ' + all.concat(Array(Math.max(0, n - all.length)).fill('')).join(' | ') + ' |'; };
        const [head, ...rows] = b.head ? [b.head, ...b.rows] : b.rows; // a table must start with a heading
        add([cells(head), '|' + ' --- |'.repeat(n), ...rows.map(cells)].join('\n'));
      }
    }
    return out.join('\n\n') + '\n';
  }

  // ---------------- zip files ----------------
  let table = null;
  function crc32(bytes) {
    if (!table) table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  async function squeeze(bytes) {
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  /** files: [[name, text, asItIs]]. asItIs: not compressed, which EPUB wants for its first file */
  async function zip(files) {
    const parts = [], index = [], utf8 = new TextEncoder();
    let at = 0;
    for (const [name, text, asItIs] of files) {
      const title = utf8.encode(name), data = utf8.encode(text), body = asItIs ? data : await squeeze(data), head = new DataView(new ArrayBuffer(26));
      // version needed 2.0, names in UTF-8, method, 1 January 1980, checksum and sizes
      [20, 0x0800, asItIs ? 0 : 8, 0, 0x0021].forEach((v, i) => head.setUint16(i * 2, v, true));
      [crc32(data), body.length, data.length].forEach((v, i) => head.setUint32(10 + i * 4, v, true));
      head.setUint16(22, title.length, true);
      const common = new Uint8Array(head.buffer), tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, at, true);
      index.push(Uint8Array.of(0x50, 0x4B, 1, 2, 20, 0), common, new Uint8Array(tail.buffer), title);
      parts.push(Uint8Array.of(0x50, 0x4B, 3, 4), common, title, body);
      at += 30 + title.length + body.length;
    }
    const size = index.reduce((n, x) => n + x.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
    return new Uint8Array(await new Blob([...parts, ...index, new Uint8Array(end.buffer)]).arrayBuffer());
  }

  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relations = (list) => `${XML}<Relationships xmlns="${RELS}">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${type}" Target="${to}"/>`).join('')}</Relationships>`;
  const contentTypes = (list) => `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-${type}+xml"/>`).join('')}</Types>`;
  const about = (doc, now) => `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
  const stampNow = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  // ---------------- Word ----------------
  async function toDocx(doc, footer) {
    // Word has no pages longer than 22 inches
    const paper = pageSize(doc.page), small = Math.min(1, 558.8 / Math.max(paper.w, paper.h)), { w, h, margin, pw, ph } = pageSize({ paper: [paper.w * small, paper.h * small], margin: paper.margin }), twips = (mm) => Math.round(mm / 25.4 * 1440), ids = new Map();
    const mark = (id) => { if (!ids.has(id)) ids.set(id, ids.size + 1); return ids.get(id); };
    const run = (text, props) => text.split('\n').map((s, i) => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(s)}</w:t></w:r>`).join('');
    const runs = (list) => [].concat(list || []).map((r, i, all) => {
      if (typeof r === 'string') return run(r);
      if (r.note) return (i && all[i - 1].note ? run(', ', '<w:vertAlign w:val="superscript"/>') : '') + `<w:hyperlink w:anchor="note_${r.note}">${run(String(r.note), '<w:vertAlign w:val="superscript"/>')}</w:hyperlink>`;
      const s = run(r.t, (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : ''));
      return isLink(r) ? `<w:hyperlink w:anchor="${anchor(r.to)}">${s}</w:hyperlink>` : s;
    }).join('');
    const anchor = (id) => 'a_' + mark('to ' + id); // a name can't be long, and two must not be the same
    const named = (name, s) => `<w:bookmarkStart w:id="${mark(name)}" w:name="${name}"/>${s}<w:bookmarkEnd w:id="${mark(name)}"/>`;
    const para = (list, style, more, id) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${more || ''}</w:pPr>${id ? named(id, runs(list)) : runs(list)}</w:p>`;
    /** How high the weeks of a month are at least: all the same, unless one needs more. The others give it theirs, to stay on the page. */
    const weekHeights = (b) => {
      const one = b.rowHeight * (ph - 24) / (paper.ph - 24) * 0.94, col = pw / 7 - 3.4, need = b.rows.map(r => Math.max(...r.map(c => linesOf(c).reduce((n, l) => n + Charts.wrap(plain(l), col, 2.65, false, 99).length, 0))) * 3.6);
      const full = new Set();
      let share = one;
      for (let i = 0; i < need.length && need.some((n, k) => n > share && !full.has(k)); i++) {
        need.forEach((n, k) => { if (n > share) full.add(k); });
        share = full.size < need.length ? Math.max(0, (one * need.length - need.reduce((sum, n, k) => sum + (full.has(k) ? n : 0), 0)) / (need.length - full.size)) : 0;
      }
      return need.map((n, k) => (full.has(k) ? n : share));
    };
    const tableXml = (b) => {
      const total = b.cols.reduce((a, c) => a + c, 0), widths = b.cols.map(c => Math.round(twips(pw) * c / total)), heights = b.rowHeight ? weekHeights(b) : [];
      const row = (cells, head, i) => {
        let at = 0;
        return `<w:tr><w:trPr><w:cantSplit/>${b.rowHeight && !head ? `<w:trHeight w:val="${twips(heights[i])}"/>` : ''}${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map(c => {
          const x = cellOf(c), span = x.span || 1, width = widths.slice(at, at + span).reduce((a, v) => a + v, 0);
          at += span;
          const fill = x.cls === 'who' ? 'E4DFD6' : x.th ? 'F1EFEB' : x.cls === 'off' ? 'F5F5F5' : '', lines = linesOf(c);
          return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${(lines.length ? lines : [[]]).map(l => para(l, b.cls === 'calendar' ? 'CalendarText' : 'TableText')).join('')}</w:tc>`;
        }).join('')}</w:tr>`;
      };
      const line = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="A9A9A9"/>`).join('');
      return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, v) => a + v, 0)}" w:type="dxa"/><w:tblBorders>${line}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(v => `<w:gridCol w:w="${v}"/>`).join('')}</w:tblGrid>${b.head ? row(b.head, true) : ''}${b.rows.map((r, i) => row(r, false, i)).join('')}</w:tbl>`;
    };
    const blocks = undrawn(doc), body = [];
    if (!doc.noTitle || doc.blocks.some(b => b.k === 'chart')) { // a chart has its title in the drawing
      body.push(para([doc.title], 'Title')); if (doc.subtitle) body.push(para([doc.subtitle], 'Subtitle')); }
    let fresh = false; // the next block starts a page
    blocks.forEach((b, i) => {
      const brk = fresh ? '<w:pageBreakBefore/>' : '', id = b.id && anchor(b.id);
      if (b.k === 'break') { fresh = true; return; }
      fresh = false;
      if (b.k === 'h') body.push(para(b.runs, 'Heading' + b.level, brk + (b.cls === 'month' ? '<w:jc w:val="center"/>' : ''), id));
      else if (b.k === 'p') body.push(para(b.runs, b.cls === 'muted' ? 'Muted' : b.cls === 'notes' ? 'Notes' : '', (b.keep ? '<w:keepNext/>' : '') + brk, id));
      else if (b.k === 'item') { const left = twips(Math.min(b.level, 14) * 5 + (b.spouse ? 10 : 5)); body.push(para(b.runs, b.muted ? 'Muted' : '', `<w:spacing w:after="50"/><w:ind w:left="${left}" w:hanging="${twips(5)}"/>`, id)); }
      else if (b.k === 'table') { body.push(tableXml(b)); if (!(blocks[i + 1] && blocks[i + 1].k === 'break')) body.push(para([], 'TableText')); }
      else if (b.k === 'notes') for (const x of b.items) body.push(para([x.n + '.\u2002', ...x.runs], 'SourceNote', '', 'note_' + x.n));
    });
    if (/<\/w:tbl>$/.test(body[body.length - 1] || '')) body.push(para([], 'TableText')); // Word wants a paragraph last
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + OFFICE + '"';
    const field = (f) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${f} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const size = (n) => `<w:sz w:val="${n * 2}"/><w:szCs w:val="${n * 2}"/>`;
    const style = (id, name, ppr, rpr, extra) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${extra || ''}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
    const next = '<w:next w:val="Normal"/>';
    const styles = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI" w:eastAsia="Segoe UI"/>${size(10)}<w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="110" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Title', 'Title', '<w:spacing w:after="60"/>', '<w:b/>' + size(18), next)}${style('Subtitle', 'Subtitle', '<w:spacing w:after="220"/>', '<w:color w:val="555555"/>' + size(11), next)}${[[1, 16], [2, 13], [3, 11]].map(([n, s]) => style('Heading' + n, 'heading ' + n, `<w:keepNext/><w:spacing w:before="${n === 3 ? 220 : 320}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, '<w:b/>' + size(s), next)).join('')}${style('Muted', 'Muted', '', '<w:color w:val="555555"/>')}${style('Notes', 'Notes', `<w:ind w:left="${twips(4)}"/>`, '')}${style('SourceNote', 'Source Note', `<w:spacing w:after="50"/><w:ind w:left="${twips(7)}" w:hanging="${twips(7)}"/>`, size(9))}${style('TableText', 'Table Text', '<w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/>', size(9))}${style('CalendarText', 'Calendar Text', '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', size(7.5))}</w:styles>`;
    return zip([
      ['[Content_Types].xml', contentTypes([['/word/document.xml', 'officedocument.wordprocessingml.document.main'], ['/word/styles.xml', 'officedocument.wordprocessingml.styles'], ['/word/footer1.xml', 'officedocument.wordprocessingml.footer'], ['/docProps/core.xml', 'package.core-properties']])],
      ['_rels/.rels', relations([['rId1', OFFICE + '/officeDocument', 'word/document.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']])],
      ['docProps/core.xml', about(doc, stampNow())],
      ['word/_rels/document.xml.rels', relations([['rId1', OFFICE + '/styles', 'styles.xml'], ['rId2', OFFICE + '/footer', 'footer1.xml']])],
      ['word/styles.xml', styles],
      ['word/footer1.xml', `${XML}<w:ftr ${W}><w:p><w:pPr><w:pStyle w:val="TableText"/><w:tabs><w:tab w:val="right" w:pos="${twips(pw)}"/></w:tabs></w:pPr>${run(footer || '')}<w:r><w:tab/></w:r>${run('Page ')}${field('PAGE')}${run(' of ')}${field('NUMPAGES')}</w:p></w:ftr>`],
      ['word/document.xml', `${XML}<w:document ${W}><w:body>${body.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="${twips(w)}" w:h="${twips(h)}"${w > h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twips(margin)}" w:right="${twips(margin)}" w:bottom="${twips(margin)}" w:left="${twips(margin)}" w:header="${twips(6)}" w:footer="${twips(6)}" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ]);
  }

  // ---------------- Excel ----------------
  const COLUMN = (n) => (n >= 26 ? COLUMN(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
  /** The blocks as rows, for a report with no better table: [{ cells: [text], style, spans: [[from, to]] }], and how wide the columns are */
  function asRows(doc) {
    const blocks = undrawn(doc), most = Math.max(1, ...blocks.filter(b => b.k === 'table').map(b => b.cols.length)), widths = Array(most).fill(most === 1 ? 110 : Math.max(14, Math.round(110 / most))), rows = [];
    const text = (runs) => [].concat(runs || []).map(r => (r.note ? ` [${r.note}]` : typeof r === 'string' ? r : r.t)).join('').trim();
    const wide = (s, style) => rows.push({ cells: [s], style, spans: most > 1 ? [[0, most - 1]] : [], long: s });
    if (!doc.noTitle) { wide(doc.title, 'title'); if (doc.subtitle) wide(doc.subtitle, 'text'); }
    for (const b of blocks) {
      if (b.k === 'h') wide(text(b.runs), 'head');
      else if (b.k === 'p') wide(text(b.runs), 'text');
      else if (b.k === 'item') wide('    '.repeat(b.level) + text(b.runs), 'text');
      else if (b.k === 'notes') for (const x of b.items) wide(`${x.n}. ${text(x.runs)}`, 'text');
      else if (b.k === 'table') {
        for (const r of [...(b.head ? [b.head] : []), ...b.rows]) {
          const cells = [], spans = [];
          for (const c of r) { const n = cellOf(c).span || 1; if (n > 1) spans.push([cells.length, cells.length + n - 1]); cells.push(linesOf(c).map(text).filter(Boolean).join('\n'), ...Array(n - 1).fill('')); }
          rows.push({ cells, spans, style: r === b.head || cellOf(r[0]).cls === 'who' ? 'column' : 'text' });
        }
        rows.push({ cells: [], spans: [], style: 'text' });
      }
    }
    return { rows, widths };
  }
  async function toXlsx(doc) {
    const STYLE = { text: 1, head: 2, column: 3, title: 4 }, X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const cell = (v, col, row, style) => {
      const at = `r="${COLUMN(col)}${row}" s="${STYLE[style]}"`;
      if (typeof v === 'number') return `<c ${at}><v>${v}</v></c>`;
      return v ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v.slice(0, 32000))}</t></is></c>` : `<c ${at}/>`; // a cell holds 32,767 characters
    };
    const sheets = doc.sheets ? doc.sheets.map(s => ({ name: s.name, widths: s.cols.map(c => c.width), top: true, rows: [{ cells: s.cols.map(c => c.title), style: 'column', spans: [] }, ...s.rows.map(cells => ({ cells, style: 'text', spans: [] }))] }))
      : [Object.assign({ name: doc.title }, asRows(doc))];
    const xml = sheets.map(({ rows, widths, top }) => {
      const merged = [], total = widths.reduce((a, b) => a + b, 0);
      const data = rows.map((r, i) => {
        for (const [a, b] of r.spans) merged.push(`${COLUMN(a)}${i + 1}:${COLUMN(b)}${i + 1}`);
        const lines = r.long ? r.long.split('\n').reduce((n, s) => n + Math.max(1, Math.ceil(s.length / (total * 1.05))), 0) : 0; // Excel doesn't work out the height of joined cells
        return `<row r="${i + 1}"${lines > 1 && r.style === 'text' ? ` ht="${Math.min(409, lines * 15)}" customHeight="1"` : ''}>${r.cells.map((v, c) => cell(v, c, i + 1, r.style)).join('')}</row>`;
      }).join('');
      const last = `${COLUMN(widths.length - 1)}${rows.length}`;
      return `${XML}<worksheet ${X}><sheetViews><sheetView workbookViewId="0">${top ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((v, i) => `<col min="${i + 1}" max="${i + 1}" width="${v}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData>${top && rows.length > 1 ? `<autoFilter ref="A1:${last}"/>` : ''}${merged.length ? `<mergeCells count="${merged.length}">${merged.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
    });
    const nameOf = (s) => esc(s.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31).replace(/^['\s]+|['\s]+$/g, '') || 'Report');
    const wrapped = '<alignment vertical="top" wrapText="1"/>';
    return zip([
      ['[Content_Types].xml', contentTypes([['/xl/workbook.xml', 'officedocument.spreadsheetml.sheet.main'], ['/xl/styles.xml', 'officedocument.spreadsheetml.styles'], ...xml.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, 'officedocument.spreadsheetml.worksheet']), ['/docProps/core.xml', 'package.core-properties']])],
      ['_rels/.rels', relations([['rId1', OFFICE + '/officeDocument', 'xl/workbook.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']])],
      ['docProps/core.xml', about(doc, stampNow())],
      ['xl/_rels/workbook.xml.rels', relations([...xml.map((_, i) => ['rId' + (i + 1), OFFICE + '/worksheet', `worksheets/sheet${i + 1}.xml`]), ['rId' + (xml.length + 1), OFFICE + '/styles', 'styles.xml']])],
      ['xl/workbook.xml', `${XML}<workbook ${X} xmlns:r="${OFFICE}"><sheets>${sheets.map((s, i) => `<sheet name="${nameOf(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/styles.xml', `${XML}<styleSheet ${X}><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE4DFD6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">${wrapped}</xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">${wrapped}</xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
      ...xml.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
    ]);
  }

  // ---------------- EPUB ----------------
  async function toEpub(doc) {
    const parts = [], where = new Map(); // a chapter for each main heading; which one each link leads to
    for (const b of doc.blocks) {
      if (b.k === 'break') continue;
      if (!parts.length || (b.k === 'h' && b.level === 2)) parts.push({ title: b.k === 'h' ? plain(b.runs) : doc.title, blocks: [] });
      parts[parts.length - 1].blocks.push(b);
      for (const id of [b.id, ...(b.k === 'notes' ? b.items.map(x => 'note-' + x.n) : [])]) if (id) where.set(id, parts.length);
    }
    if (!parts.length) parts.push({ title: doc.title, blocks: [] });
    const file = (n) => `part${n}.xhtml`, link = (id) => (where.has(id) ? file(where.get(id)) : '') + '#' + id;
    const page = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${body}</body></html>`;
    const pages = parts.map((x, i) => page(x.title, (i ? '' : `<h1>${esc(doc.title)}</h1>${doc.subtitle ? `<p class="subtitle">${esc(doc.subtitle)}</p>` : ''}`) + x.blocks.map(b => blockHtml(b, link)).join('\n')));
    // Readers choose the size of the letters, so nothing is given in points
    const css = LOOK.replace(/font: 10pt\/1\.42[^;]*;/, 'font-family: sans-serif;').replace(/([\d.]+)pt/g, (_, n) => (n / 10).toFixed(2) + 'em');
    const id = 'urn:uuid:' + M.newUid(), now = stampNow();
    return zip([
      ['mimetype', 'application/epub+zip', true],
      ['META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
      ['book/package.opf', `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${esc(doc.title)}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">${now}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${parts.map((x, i) => `<item id="p${i + 1}" href="${file(i + 1)}" media-type="application/xhtml+xml"${x.blocks.some(b => b.k === 'chart') ? ' properties="svg"' : ''}/>`).join('')}</manifest><spine>${parts.map((_, i) => `<itemref idref="p${i + 1}"/>`).join('')}</spine></package>`],
      ['book/nav.xhtml', page('Contents', `<nav epub:type="toc"><h1>Contents</h1><ol>${parts.map((x, i) => `<li><a href="${file(i + 1)}">${esc(x.title)}</a></li>`).join('')}</ol></nav>`)],
      ['book/style.css', css],
      ...pages.map((x, i) => ['book/' + file(i + 1), x]),
    ]);
  }

  /** What a report can be saved as: { key, label, ext, charts: can it hold a drawing?, drawings: and a large one?, write(doc, footer) } */
  const FORMATS = [
    { key: 'pdf', label: 'PDF', ext: 'pdf', charts: true, drawings: true, write: toHtml }, // the program prints the page to a PDF
    { key: 'docx', label: 'Word', ext: 'docx', write: toDocx },
    { key: 'xlsx', label: 'Excel', ext: 'xlsx', write: toXlsx },
    { key: 'html', label: 'Web page (HTML)', ext: 'html', charts: true, drawings: true, write: toHtml },
    { key: 'epub', label: 'E-book (EPUB)', ext: 'epub', charts: true, write: toEpub },
    { key: 'md', label: 'Markdown', ext: 'md', write: toMarkdown },
  ];

  const api = { FORMATS, toHtml, toMarkdown, toDocx, toXlsx, toEpub, zip, crc32 };
  if (isNode) module.exports = api;
  else root.FT.Writers = api;
})(typeof window !== 'undefined' ? window : globalThis);
