/* dates.js — genealogy dates stored as GEDCOM-style text.
 * Parses, normalises, formats and compares dates such as
 *   "17 SEP 1947", "ABT 1850", "BEF MAR 1900", "BET 1850 AND 1860",
 *   "11 FEB 1680/81" (Old Style / New Style dual year), "14 MAY" (no year),
 *   and free text like "NOT MARRIED" (kept as-is, never sorted as a date).
 * Works in the browser (window.FT.Dates) and in Node (require).
 */
(function (root) {
  'use strict';

  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  // Words people type, mapped to GEDCOM month codes
  const MONTH_WORDS = {};
  MONTHS.forEach((m, i) => {
    MONTH_WORDS[m] = i + 1;
    MONTH_WORDS[MONTH_NAMES[i].toUpperCase()] = i + 1;
  });
  MONTH_WORDS.SEPT = 9;

  const QUAL_WORDS = {
    ABT: 'ABT', ABOUT: 'ABT', C: 'ABT', CA: 'ABT', CIRCA: 'ABT', APPROX: 'ABT', '~': 'ABT',
    EST: 'EST', ESTIMATED: 'EST',
    CAL: 'CAL', CALCULATED: 'CAL',
    BEF: 'BEF', BEFORE: 'BEF',
    AFT: 'AFT', AFTER: 'AFT',
  };
  const QUAL_DISPLAY = { ABT: 'abt', EST: 'est', CAL: 'cal', BEF: 'bef', AFT: 'aft' };

  /** Days since a fixed point, for sorting (Gregorian, proleptic). */
  function dayNumber(y, m, d) {
    // Algorithm from Fliegel & Van Flandern
    const a = Math.floor((14 - m) / 12);
    const yy = y + 4800 - a;
    const mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
      - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  }

  /** The other way round: a day number -> [year, month, day] */
  function fromDayNumber(n) {
    const a = n + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(146097 * b / 4);
    const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
    return [100 * b + d - 4800 + Math.floor(m / 10), m + 3 - 12 * Math.floor(m / 10), e - Math.floor((153 * m + 2) / 5) + 1];
  }
  /** Birthdays passed from one day number to another; Infinity or -Infinity if either has no limit */
  function wholeYears(from, to) {
    if (!isFinite(from) || !isFinite(to)) return to - from;
    const a = fromDayNumber(from), b = fromDayNumber(to);
    return b[0] - a[0] - (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]) ? 1 : 0);
  }

  /** The second year of a pair as written: "1680/81" -> 1681, "1699/00" -> 1700 */
  function secondYear(first, second) {
    const year = parseInt(first, 10), size = Math.pow(10, second.length);
    let y2 = parseInt(second, 10);
    if (second.length < first.length) {
      y2 += Math.floor(year / size) * size;
      if (y2 < year) y2 += size;
    }
    return y2;
  }

  /** Parse one simple date "[day] [month] year[/yy]" (already upper-cased tokens). */
  function parseSimple(tokens) {
    let day = null, month = null, year = null, dual = null;
    const t = tokens.slice();
    if (!t.length) return null;
    // year (possibly dual "1680/81" or "1680/1681")
    const last = t[t.length - 1];
    let m = /^(\d{1,4})(?:\/(\d{1,4}))?$/.exec(last);
    if (m) {
      // A trailing number is the year ("14 MAY" has no year: its last token is a month)
      year = parseInt(m[1], 10);
      if (m[2]) {
        dual = secondYear(m[1], m[2]);
        // Old Style and New Style are never more than a year apart: "5/1990", "1850/05" and "1914/18" are something else
        if (m[1].length < 3 || (dual !== year + 1 && dual !== year)) return null;
      }
      t.pop();
    }
    if (t.length && MONTH_WORDS[t[t.length - 1]] !== undefined) {
      month = MONTH_WORDS[t.pop()];
    }
    if (t.length && /^\d{1,2}$/.test(t[t.length - 1])) {
      day = parseInt(t.pop(), 10);
      // Some programs write "21/21 MAR" handled before tokenising
    }
    if (t.length) return null;
    if (year === null && month === null) return null;
    if (day !== null && (day < 1 || day > 31)) return null;
    if (year === null && day === null) return null; // a lone month is too vague
    if (day !== null && month === null) return null; // "12 1950": can't tell what the 12 is
    return { day, month, year, dual };
  }

  /** Dates the Gregorian forms above don't cover but GEDCOM allows: before the common era ("44 BCE", "ABT 44 BC")
   * and the Julian calendar ("JULIAN 5 MAR 1700", shown as "5 Mar 1700 (Julian)"). null if it isn't one. */
  function parseOther(raw) {
    let s = raw.toUpperCase().replace(/\s+/g, ' ').replace(/ ?\bB\. ?C\.?( ?E\.?)?$| ?\bBCE?$/, ' BCE');
    const jul = /^(.*) \(JULIAN\)$/.exec(s);
    if (jul) s = jul[1].replace(/^((?:ABT|EST|CAL|BEF|AFT) )?/, '$1JULIAN ');
    const m = /^(?:(ABT|EST|CAL|BEF|AFT) )?(JULIAN )?(?:(?:(\d{1,2}) )?([A-Z]+) )?(\d{1,4})( BCE)?$/.exec(s);
    if (!m || (!m[2] && !m[6])) return null;
    const month = m[4] ? MONTHS.indexOf(m[4]) + 1 : null, day = m[3] ? +m[3] : null, y = +m[5];
    if (month === 0 || !y || (day !== null && (day < 1 || day > 31))) return null;
    const qual = m[1] || '', end = qual === 'AFT';
    const astro = m[6] ? 1 - y : y; // there is no year 0: 1 BCE is followed by 1 CE
    const behind = m[2] ? Math.floor(astro / 100) - Math.floor(astro / 400) - 2 : 0; // the Julian calendar runs behind
    let key = dayNumber(astro, month || (end ? 12 : 1), day || (end ? 28 : 1)) + behind;
    const days = openEnded(qual, [dayNumber(astro, month || 1, day || 1) + behind, dayNumber(astro, month || 12, day || daysIn(month || 12, astro)) + behind]);
    if (end) key += 0.5; else if (qual === 'BEF') key -= 0.5;
    const shown = (how) => [qual ? QUAL_DISPLAY[qual] : '', simpleToDisplay({ day, month, year: y }, how) + (m[6] ? ' BCE' : ''), m[2] ? '(Julian)' : ''].filter(Boolean).join(' ');
    return { text: s, shown, qual, year: m[6] ? -y : y, sortKey: key, days };
  }

  /** A year as people write it: 1850, or "44 BCE" for -44. */
  function yearText(y) { return y < 0 ? -y + ' BCE' : String(y); }

  const SAME_DAY = new RegExp('\\b0?(\\d{1,2})\\/0?\\1(?= +(?:' + MONTHS.join('|') + '))', 'g');
  function tokenize(s) {
    return s.toUpperCase()
      .replace(/(\d)(ST|ND|RD|TH)\b/g, '$1')
      .replace(/[.,]/g, ' ')
      .replace(SAME_DAY, '$1') // some programs write "11/11 FEB 1680/1681" or "7/07 MAR 1737/1738" (but "5/5/1959" and "5/5" are something else)
      .trim().split(/\s+/).filter(Boolean);
  }

  /** Both ends of a range or period; null if either isn't a date. In "5 AND 10 MAY 1850" the 5 is a day, not the year 5. */
  function parseEnds(first, second) {
    const a = parseSimple(first), b = parseSimple(second);
    if (!a || !b) return null;
    if (first.length === 1 && /^\d{1,2}$/.test(first[0]) && b.day && a.year >= 1 && a.year <= 31) {
      return a.year <= b.day ? [Object.assign({}, b, { day: a.year }), b] : null; // "30 AND 2 MAY": which month the 30 is in isn't said
    }
    return [a, b];
  }

  /**
   * Parse a stored or typed date.
   * Returns { raw, kind, qual, d1, d2, sortKey, year, valid }
   *   kind: 'empty' | 'simple' | 'range' | 'period' | 'text' | 'other' (BCE and Julian dates: see parseOther)
   *   qual: '' | ABT | EST | CAL | BEF | AFT
   */
  function parse(input) {
    const raw = (input == null ? '' : String(input)).trim();
    const out = { raw, kind: 'empty', qual: '', d1: null, d2: null, sortKey: null, year: null, valid: true };
    if (!raw) return out;

    const other = parseOther(raw);
    if (other) return Object.assign(out, { kind: 'other', qual: other.qual, year: other.year, sortKey: other.sortKey, days: other.days, text: other.text, shown: other.shown });

    // ISO yyyy-mm-dd
    let iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
    if (iso && +iso[2] >= 1 && +iso[2] <= 12 && +iso[3] >= 1 && +iso[3] <= 31) { // otherwise it's kept as typed
      out.kind = 'simple';
      out.d1 = { year: +iso[1], month: +iso[2], day: +iso[3], dual: null };
      finish(out);
      return out;
    }

    // Interpreted / phrase dates in brackets are free text
    let toks = tokenize(raw);
    // "Sep 17 1947" -> "17 SEP 1947"
    if (toks.length === 3 && MONTH_WORDS[toks[0]] !== undefined && /^\d{1,2}$/.test(toks[1]) && /^\d{3,4}/.test(toks[2])) {
      toks = [toks[1], toks[0], toks[2]];
    }

    // Range: BET x AND y / BETWEEN x AND y / x-y (years)
    if (toks[0] === 'BET' || toks[0] === 'BETWEEN') {
      const i = toks.indexOf('AND');
      if (i > 1) {
        const ends = parseEnds(toks.slice(1, i), toks.slice(i + 1));
        if (ends) { out.kind = 'range'; [out.d1, out.d2] = ends; finish(out); return out; }
      }
    }
    if (toks[0] === 'FROM') {
      const i = toks.indexOf('TO');
      const ends = i > 0 ? parseEnds(toks.slice(1, i), toks.slice(i + 1)) : [parseSimple(toks.slice(1)), null];
      if (ends && ends[0]) { out.kind = 'period'; [out.d1, out.d2] = ends; finish(out); return out; }
    }
    if (toks[0] === 'TO' && toks.length > 1) {
      const b = parseSimple(toks.slice(1));
      if (b) { out.kind = 'period'; out.d1 = null; out.d2 = b; out.qual = 'BEF'; finish(out); return out; }
    }

    // Qualifier
    let qual = '';
    if (QUAL_WORDS[toks[0]]) { qual = QUAL_WORDS[toks.shift()]; }
    else if (/^C\d{3,4}$/.test(toks[0])) { qual = 'ABT'; toks[0] = toks[0].slice(1); }

    // "1904/1920": two full years that aren't consecutive = a range (but "before 1850-1860" says more than the range does: text)
    if (toks.length === 1 && qual !== 'BEF' && qual !== 'AFT') {
      const m = /^(\d{3,4})\/(\d{3,4})$/.exec(toks[0]);
      if (m && Math.abs(+m[2] - +m[1]) > 1) {
        out.kind = 'range'; out.qual = qual;
        out.d1 = { day: null, month: null, year: +m[1], dual: null };
        out.d2 = { day: null, month: null, year: +m[2], dual: null };
        finish(out); return out;
      }
      const r = /^(\d{3,4})-(\d{3,4})$/.exec(toks[0]);
      if (r) {
        out.kind = 'range'; out.qual = qual;
        out.d1 = { day: null, month: null, year: +r[1], dual: null };
        out.d2 = { day: null, month: null, year: +r[2], dual: null };
        finish(out); return out;
      }
    }

    const s = parseSimple(toks);
    if (s) {
      out.kind = 'simple'; out.qual = qual; out.d1 = s;
      finish(out);
      return out;
    }
    out.kind = 'text';
    out.valid = false;
    return out;
  }

  function effectiveYear(d) { return d ? (d.dual || d.year) : null; }

  function keyOf(d, end) {
    if (!d || d.year == null) return null;
    const y = effectiveYear(d);
    const m = d.month || (end ? 12 : 1);
    const day = d.day || (end ? 28 : 1);
    // Partial dates sort just before full dates in the same year/month
    const partial = (d.month ? 0 : 0.2) + (d.day ? 0 : 0.1);
    return dayNumber(y, m, day) - (end ? -partial : partial);
  }

  /** Days in a month. Before 1753 a year like 1700 may be a leap year (Julian calendar, as used in Britain until then). */
  function daysIn(month, year) {
    if (month === 2) return year == null || (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0 || year < 1753)) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }

  /** The days a qualifier leaves possible: before the first of them, or after the last */
  function openEnded(qual, [first, last]) { return qual === 'BEF' ? [-Infinity, first - 1] : qual === 'AFT' ? [last + 1, Infinity] : [first, last]; }

  /**
   * The days a date could be, as [first, last] day numbers, for searching: all of 1850 for "1850", and everything up to the
   * end of 1849 for "BEF 1850". "ABT 1850" counts as 1850 itself. null if it isn't a date, or has no year.
   */
  function span(input) {
    const p = parse(input);
    if (p.kind === 'other') return p.days;
    const all = (d) => { const y = effectiveYear(d); return [dayNumber(y, d.month || 1, d.day || 1), dayNumber(y, d.month || 12, d.day || daysIn(d.month || 12, y))]; };
    if ((!p.d1 && !p.d2) || [p.d1, p.d2].some(d => d && d.year == null)) return null;
    if (p.kind === 'simple') return openEnded(p.qual, all(p.d1));
    const a = p.d1 ? all(p.d1) : [-Infinity], b = p.d2 ? all(p.d2) : [Infinity, Infinity];
    return p.d1 && p.d2 ? [Math.min(a[0], b[0]), Math.max(a[1], b[1])] : [a[0], b[1]];
  }

  /** The day of the year of an exact date, as { month, day, year }; null for any other date. year: null if it has none */
  function monthDay(input) {
    const p = parse(input);
    return p.kind === 'simple' && !p.qual && p.valid && p.d1.day && p.d1.month ? { month: p.d1.month, day: p.d1.day, year: effectiveYear(p.d1) } : null;
  }

  const ABOUT = 5 * 365; // days
  /** Every day a date might be: as span(), but an "about", estimated or calculated date may be 5 years out either way */
  function possible(input) {
    const d = span(input), slack = d && /^(ABT|EST|CAL)$/.test(parse(input).qual) ? ABOUT : 0;
    return d && [d[0] - slack, d[1] + slack];
  }

  function finish(out) {
    const a = keyOf(out.d1, false);
    const b = keyOf(out.d2, true);
    let k = a != null ? a : b;
    if (out.kind === 'range' && a != null && b != null) k = (a + b) / 2;
    if (k != null) {
      if (out.qual === 'BEF') k -= 0.5;
      if (out.qual === 'AFT') k = keyOf(out.d1, true) + 0.5; // after the whole year/month

      if (out.qual === 'ABT' || out.qual === 'EST' || out.qual === 'CAL') k += 0.01;
    }
    out.sortKey = k;
    out.year = out.d1 && out.d1.year != null ? effectiveYear(out.d1) : (out.d2 ? effectiveYear(out.d2) : null);
    if (out.kind === 'range' && out.d1 && out.d2 && out.d1.year != null && out.d2.year != null) {
      out.year = Math.round((effectiveYear(out.d1) + effectiveYear(out.d2)) / 2);
    }
    for (const d of [out.d1, out.d2]) {
      if (d && d.month && d.day && d.day > daysIn(d.month, d.year == null ? null : effectiveYear(d))) out.valid = false;
    }
  }

  function simpleToGed(d) {
    if (!d) return '';
    const parts = [];
    if (d.day) parts.push(String(d.day));
    if (d.month) parts.push(MONTHS[d.month - 1]);
    if (d.year != null) {
      let y = String(d.year);
      if (d.dual) {
        const ds = String(d.dual);
        // "1680/81" style: last two digits of the New Style year
        y += '/' + ds.slice(-2);
      }
      parts.push(y);
    }
    return parts.join(' ');
  }

  // How dates are shown and typed: chosen in File > Settings (see prefs.js). Neither changes how they are stored.
  let format = 'dmy', typed = 'ask';
  /** 'dmy' (10 Jan 1959) or 'mdy' (Jan 10, 1959), with '-long' for January and '-caps' for JAN */
  function setFormat(f) { format = f; }
  /** How to read 5/10/1959: 'dmy', 'mdy', or 'ask' */
  function setTyped(order) { typed = order; }

  function simpleToDisplay(d, how) {
    if (!d) return '';
    let month = '', year = '';
    if (d.month) month = how.includes('long') ? MONTH_NAMES[d.month - 1] : MONTH_NAMES[d.month - 1].slice(0, 3);
    if (how.includes('caps')) month = month.toUpperCase();
    if (d.year != null) year = String(d.year) + (d.dual ? '/' + String(d.dual).slice(-2) : '');
    if (how.startsWith('mdy') && d.day && month) return month + ' ' + d.day + (year ? ', ' + year : '');
    return [d.day, month, year].filter(Boolean).join(' ');
  }

  // ---------- reading what someone typed ----------
  const MONTH_WORD = '(' + MONTH_NAMES.concat('Sept', MONTHS).join('|') + ')';
  const MONTH_FIRST = new RegExp('(?<!\\d,? )\\b' + MONTH_WORD + '\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:, ?(?=\\d)| (?=\\d{3,4}\\b)|(?= (?:and|to)\\b|$))', 'gi');
  const YEAR_FIRST = /(?<![\d/.-])(\d{4})([/.-])(\d{1,2})\2(\d{1,2})(?![\d/.-])/g;
  const NUMBERS = /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{3,4})(?![\d/.-])/g;
  // "5/1990", at the start or after a word like "about" or "to" (not in "October 5/1990", nor "5 and 7/1990")
  const MONTH_YEAR = new RegExp('(?<=^|\\b(?:' + Object.keys(QUAL_WORDS).filter(w => w !== '~').join('|') + '|BET|BETWEEN|AND|FROM|TO)\\b\\.? *|~ *)(?<!\\b\\d{1,2} +(?:AND|TO) +)(\\d{1,2})\\/(\\d{4})(?![\\d/.-])', 'gi');
  /**
   * A date as someone typed it -> { date, ask }. date: as it is stored. Reads everything display() can show, and dates in
   * numbers. ask: for one like 5/10/1959, the two dates it could be, when the settings say to ask (date is then as typed).
   * A year with one or two digits ("12 Jun 85") is asked about as well, whatever the settings: 1985 or 1885? Then `short` is true.
   * Only for typing: dates already in a tree go through parse(), which leaves numbers alone, since nobody can say what was meant.
   */
  function read(input, order) {
    const raw = (input == null ? '' : String(input)).trim(), how = order || typed;
    let unclear = false;
    const as = (dayFirst) => {
      const s = raw.replace(YEAR_FIRST, (all, y, sep, m, d) => (+m >= 1 && +m <= 12 ? d + ' ' + MONTHS[m - 1] + ' ' + y : all))
        .replace(NUMBERS, (all, a, sep, b, y) => {
          if (+a <= 12 && +b <= 12 && +a !== +b) unclear = true;
          const [d, m] = +b > 12 || (!dayFirst && +a <= 12) ? [+b, +a] : [+a, +b];
          return m >= 1 && m <= 12 ? d + ' ' + MONTHS[m - 1] + ' ' + y : all;
        })
        .replace(MONTH_YEAR, (all, m, y) => (+m >= 1 && +m <= 12 ? MONTHS[m - 1] + ' ' + y : all))
        .replace(MONTH_FIRST, (all, m, d) => (+d >= 1 && +d <= 31 ? d + ' ' + m + ' ' : all))
        .replace(new RegExp('\\b' + MONTH_WORD + '\\b\\.?', 'gi'), (all, m) => m.slice(0, 3).toUpperCase()).replace(/ +/g, ' ');
      return parse(s).kind === 'text' ? normalize(raw) : normalize(s); // not a date: exactly as it was typed
    };
    const day = as(true), month = as(false);
    if (unclear && how === 'ask' && day !== month) return { date: raw, ask: [day, month] };
    const date = how === 'mdy' ? month : day, full = /\b0\d{2,3}\b/.test(raw) ? [] : fullYears(date); // (0085 says it on purpose)
    return full.length ? { date: raw, ask: full, short: true } : { date, ask: null };
  }
  const isShort = (d) => !!d && d.year != null && d.year > 0 && d.year < 100;
  /** Has a stored date a year of one or two digits, such as the year 85? */
  function shortYear(input) { const p = parse(input); return isShort(p.d1) || isShort(p.d2); }
  /** For a date with a year of one or two digits, the dates it could be with the year in full, the latest first */
  function fullYears(date) {
    const p = parse(date), now = new Date().getFullYear();
    if (!isShort(p.d1) && !isShort(p.d2)) return [];
    const write = (a, b) => normalize((p.kind === 'range' ? 'BET ' : p.kind === 'period' ? (a ? 'FROM ' : '') : p.qual ? p.qual + ' ' : '') + simpleToGed(a) + (b ? (p.kind === 'range' ? ' AND ' : a ? ' TO ' : 'TO ') + simpleToGed(b) : ''));
    const inYear = (d, year) => Object.assign({}, d, { year });
    const from = (d, least) => inYear(d, least - least % 100 + d.year + (d.year < least % 100 ? 100 : 0)); // the first year with these digits that isn't before `least`
    if (p.d1 && !isShort(p.d1)) return [write(p.d1, from(p.d2, p.d1.year))]; // "from 1950 to 62"
    if (p.d2 && !isShort(p.d2)) { const y = p.d2.year - p.d2.year % 100 + (p.d1 ? p.d1.year : 0); return [write(p.d1 && inYear(p.d1, y > p.d2.year ? y - 100 : y), p.d2)]; }
    const first = p.d1 || p.d2, latest = Math.floor(now / 100) * 100;
    return [0, 100, 200].map(back => latest - back + first.year).filter(y => y <= now && y >= 1800)
      .map(y => { const a = inYear(first, y); return p.d1 ? write(a, p.d2 && from(p.d2, y)) : write(null, a); });
  }

  /** Normalise any typed or imported date to tidy GEDCOM text. Free text is returned unchanged. */
  function normalize(input) {
    const p = parse(input);
    if (p.kind === 'empty') return '';
    if (p.kind === 'text') return p.raw;
    if (p.kind === 'other') return p.text;
    if (p.kind === 'range') return 'BET ' + simpleToGed(p.d1) + ' AND ' + simpleToGed(p.d2);
    if (p.kind === 'period') {
      if (p.d1 && p.d2) return 'FROM ' + simpleToGed(p.d1) + ' TO ' + simpleToGed(p.d2);
      if (p.d1) return 'FROM ' + simpleToGed(p.d1);
      return 'TO ' + simpleToGed(p.d2);
    }
    return (p.qual ? p.qual + ' ' : '') + simpleToGed(p.d1);
  }

  /** Human-friendly display: "17 Sep 1947", "abt 1850", "bet 1850 and 1860". how: a format (see setFormat), if not the chosen one. */
  function display(input, how) {
    const p = parse(input), one = (d) => simpleToDisplay(d, how || format);
    if (p.kind === 'empty') return '';
    if (p.kind === 'text') return p.raw;
    if (p.kind === 'other') return p.shown(how || format);
    if (p.kind === 'range') return 'bet ' + one(p.d1) + ' and ' + one(p.d2);
    if (p.kind === 'period') {
      if (p.d1 && p.d2) return 'from ' + one(p.d1) + ' to ' + one(p.d2);
      if (p.d1) return 'from ' + one(p.d1);
      return 'to ' + one(p.d2);
    }
    return (p.qual ? QUAL_DISPLAY[p.qual] + ' ' : '') + one(p.d1);
  }

  /** Compare two date strings for sorting. Blank and free-text dates go last. */
  function compare(a, b) {
    const ka = parse(a).sortKey, kb = parse(b).sortKey;
    if (ka == null && kb == null) return 0;
    if (ka == null) return 1;
    if (kb == null) return -1;
    return ka - kb;
  }

  // Small cache: the Name List sorts hundreds of dates repeatedly
  const cache = new Map();
  function sortKey(s) {
    if (s == null || s === '') return null;
    let v = cache.get(s);
    if (v === undefined) {
      v = parse(s).sortKey;
      if (cache.size > 20000) cache.clear();
      cache.set(s, v);
    }
    return v;
  }

  function year(s) { return parse(s).year; }

  /** Whole years between two dates (approximate if either is partial). null if unknown. */
  function ageBetween(from, to) {
    const a = parse(from), b = parse(to);
    if (a.sortKey == null || b.sortKey == null || !a.d1 || !b.d1) return null;
    const A = a.d1, B = b.d1;
    if (A.year == null || B.year == null) return null;
    let age = effectiveYear(B) - effectiveYear(A);
    if (A.month && B.month) {
      if (B.month < A.month || (B.month === A.month && A.day && B.day && B.day < A.day)) age--;
    }
    const approx = !(A.day && A.month && B.day && B.month) || !!a.qual || !!b.qual || a.kind !== 'simple' || b.kind !== 'simple';
    return { years: age, approx };
  }

  /** Days between two full dates, or null. */
  function daysBetween(from, to) {
    const a = parse(from), b = parse(to);
    if (!a.d1 || !b.d1 || !a.d1.day || !a.d1.month || !b.d1.day || !b.d1.month) return null;
    return dayNumber(effectiveYear(b.d1), b.d1.month, b.d1.day) - dayNumber(effectiveYear(a.d1), a.d1.month, a.d1.day);
  }

  /** A time as it is kept, as on this computer's clock and with no "Z": "2026-07-11T04:15:00Z" -> "2026-07-10T21:15:00".
   * One with no "Z" (its file didn't say which time zone) is already the time on somebody's clock, and stays as it is. */
  function localTime(time) {
    const s = String(time || ''), d = new Date(s), pad = (n) => String(n).padStart(2, '0');
    if (!/Z$/.test(s) || /T00:00:00Z$/.test(s) || isNaN(d)) return s.replace(/Z$/, '');
    return localDay(s) + 'T' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
  }

  /** The day of a time as it is kept ("2026-07-11T04:15:00Z"), where the computer is: "2026-07-10". '' if there is none. */
  function localDay(time) {
    const s = String(time || ''), d = new Date(s), pad = (n) => String(n).padStart(2, '0');
    if (/T00:00:00Z?$/.test(s) || isNaN(d)) return s.slice(0, 10); // a date in a file that gave no time is that day everywhere
    return String(d.getFullYear()).padStart(4, '0') + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function today() {
    const n = new Date();
    return n.getDate() + ' ' + MONTHS[n.getMonth()] + ' ' + n.getFullYear();
  }

  // ---------- GEDCOM 7 ----------
  // GEDCOM 7 dates must have a year, have no "1680/81" dual years and no free text. Anything else
  // is written as a DATE the standard accepts (possibly empty) plus a PHRASE holding the original.
  const CALENDARS = ['GREGORIAN', 'JULIAN', 'FRENCH_R', 'HEBREW'];
  const G7_ONE = '(?:(?:GREGORIAN|JULIAN|FRENCH_R|HEBREW|_[A-Z0-9_]+) )?(?:(?:\\d+ )?[A-Z0-9_]+ )?\\d+(?: BCE| _[A-Z0-9_]+)?';
  const G7_DATE = new RegExp('^(?:' + G7_ONE + '|FROM ' + G7_ONE + '(?: TO ' + G7_ONE + ')?|TO ' + G7_ONE +
    '|BET ' + G7_ONE + ' AND ' + G7_ONE + '|(?:AFT|BEF|ABT|CAL|EST) ' + G7_ONE + ')$');

  /** Is s a valid GEDCOM 7 DateValue? (Gregorian months are checked; other calendars are trusted.) */
  function isGed7Date(s) {
    if (!G7_DATE.test(s)) return false;
    // In the Gregorian calendar (no calendar word) a month must be one of JAN..DEC
    const parts = s.split(/ (?:TO|AND) /).map(x => x.replace(/^(FROM|TO|BET|AFT|BEF|ABT|CAL|EST) /, ''));
    return parts.every(x => {
      const t = x.split(' ');
      if (CALENDARS.includes(t[0]) && t[0] !== 'GREGORIAN' || t[0][0] === '_') return true;
      if (t[0] === 'GREGORIAN') t.shift();
      if (t[t.length - 1] === 'BCE') t.pop();
      if (t.length === 1) return true;
      if (!MONTHS.includes(t[t.length - 2])) return false;
      return t.length === 2 || (t.length === 3 && +t[0] >= 1 && +t[0] <= 31);
    });
  }

  /** Our stored date -> { date, phrase } for a GEDCOM 7 file (phrase only when needed). */
  function toGed7(input) {
    const p = parse(input);
    if (p.kind === 'empty') return null;
    const norm = normalize(input);
    const ds = [p.d1, p.d2].filter(Boolean);
    if (p.kind !== 'text' && p.valid && ds.length && ds.every(d => d.year != null)) {
      if (ds.some(d => d.dual)) {
        // "11 FEB 1680/81" -> DATE 11 FEB 1681 (the New Style year), PHRASE keeps how it was written
        const ns = (d) => simpleToGed(Object.assign({}, d, { year: d.dual || d.year, dual: null })); // (one end of a range may have only one year)
        let date;
        if (p.kind === 'range') date = 'BET ' + ns(p.d1) + ' AND ' + ns(p.d2);
        else if (p.kind === 'period') date = p.d1 && p.d2 ? 'FROM ' + ns(p.d1) + ' TO ' + ns(p.d2) : p.d1 ? 'FROM ' + ns(p.d1) : 'TO ' + ns(p.d2);
        else date = (p.qual ? p.qual + ' ' : '') + ns(p.d1);
        return { date, phrase: norm };
      }
      if (isGed7Date(norm)) return { date: norm, phrase: '' };
    }
    const up = norm.toUpperCase();
    const unclear = /^(BET|FROM) \d{1,2} (AND|TO) \d{1,2} [A-Z]{3} \d/.test(up); // "BET 30 AND 2 MAY 1850" would be from the year 30 (see parseEnds)
    if ((p.kind === 'text' || p.kind === 'other') && !unclear && isGed7Date(up)) return { date: up, phrase: '' }; // e.g. "JULIAN 1700"
    return { date: '', phrase: norm };
  }

  /** Is this the DATE that versions up to 1.2.1 wrote for a phrase with a slash in it, and got wrong? They took any two numbers for
   * an Old Style pair ("7/91" -> 91, "1850/05" -> 1905), and left the year out of an end without one ("BET 1701 AND "). */
  function misreadBefore(date, phrase) {
    if (!/\d\/\d/.test(phrase) || /\/\d{3}/.test(phrase)) return false; // (they wrote two numbers at most: 1991 with "7/1991" is someone else's, and right)
    const wrote = (second) => phrase.replace(/\b(\d+)(?:\/(\d+))?(?= (?:AND|TO) |$)/g, (all, a, b) => (b ? second(a, b) : '')).replace(/\s+/g, ' ').trim();
    return [wrote(secondYear), wrote((a, b) => +b)].includes(date.replace(/\s+/g, ' '));
  }

  /** A date and its original wording as we store them. One that can only be written in words has just that one place in a
   * GEDCOM 7 file, so the two go together: "1914/18 (the war)". Otherwise the date would be gone after saving. */
  function withPhrase(date, phrase) {
    return date && phrase && !toGed7(date).date ? { date: date + ' (' + phrase + ')', phrase: '' } : { date, phrase };
  }

  /** A GEDCOM 7 DATE (and optional PHRASE) -> { date, phrase } as we store it. The phrase is kept
   * separately only if it says more than the date (otherwise it becomes the date itself). */
  function fromGed7(date, phrase) {
    date = (date || '').trim(); phrase = (phrase || '').trim();
    if (isGed7Date(date)) date = date.replace(/\bGREGORIAN /g, ''); // the usual calendar needn't be named (but words in an invalid date stay)
    if (!phrase) return { date: normalize(date), phrase: '' };
    const back = toGed7(phrase);
    if (!date || (back && back.date === date && back.phrase) || misreadBefore(date, phrase)) return { date: normalize(phrase), phrase: '' };
    return withPhrase(normalize(date), phrase);
  }

  // ---------- GEDCOM 5.5.1 ----------
  // It writes calendars as "@#DJULIAN@ 5 MAR 1700", BCE as "44 B.C.", and a date with its original wording
  // as "INT 24 JUN 1852 (midsummer)".
  const CAL_551 = { 'JULIAN': 'JULIAN', 'HEBREW': 'HEBREW', 'FRENCH R': 'FRENCH_R', 'GREGORIAN': '' };
  /** A GEDCOM 5.5.1 date -> { date, phrase } as we store it. */
  function from551(s) {
    s = (s || '').trim();
    let phrase = '';
    const int = /^INT (.+?) ?\((.*)\)$/i.exec(s);
    if (int) { s = int[1]; phrase = int[2].trim(); }
    s = s.replace(/@#D([A-Z ]+)@ ?/gi, (all, c) => (c.toUpperCase() in CAL_551 ? (CAL_551[c.toUpperCase()] + ' ').trimStart() : all));
    return withPhrase(normalize(s), phrase);
  }
  /** Our stored date as GEDCOM 5.5.1 text. */
  function to551(date, phrase) {
    let s = normalize(date);
    if (parse(s).kind === 'other' || isGed7Date(s)) {
      s = s.replace(/\b(JULIAN|HEBREW|FRENCH_R) /g, (all, c) => '@#D' + c.replace('_', ' ') + '@ ').replace(/ BCE\b/g, ' B.C.');
    }
    return phrase && s ? 'INT ' + s + ' (' + phrase + ')' : s;
  }

  const api = { shortYear, yearOf: (n) => fromDayNumber(n)[0], yearText, from551, to551, MONTHS, MONTH_NAMES, parse, read, setFormat, setTyped, normalize, display, compare, sortKey, span, monthDay, possible, wholeYears, year, ageBetween, daysBetween, today, localDay, localTime, dayNumber, toGed7, fromGed7, isGed7Date };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Dates = api; }
})(typeof window !== 'undefined' ? window : globalThis);
