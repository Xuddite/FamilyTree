/* For test/living.test.js and steps.js: a small family, made here, with one living person about whom everything the GEDCOM 7 standard allows is
 * filled in. Every text, name, number and date of theirs has a word or a year of its own, so it can be searched for in whatever is shared.
 * Nobody in it is real. */
'use strict';
const zlib = require('zlib');

/* The parts of a record, as the standard lists them (see "Substructures" in it). After each tag, what it holds:
 * * words, # a whole number, D a date, P a period, X an exact date, T a time, @REC a link to a record of its own, or the text itself.
 * {NAME} is one of the other lists. Tags that are in the standard more than once differ by what they are in. */
const PARTS = {
  ADDRESS: ['0 ADDR *', '1 ADR1 *', '1 ADR2 *', '1 ADR3 *', '1 CITY *', '1 STAE *', '1 POST *', '1 CTRY *'],
  CONTACT: ['0 PHON *', '0 EMAIL *@example.com', '0 FAX *', '0 WWW https://example.com/*'],
  ASSO: ['0 ASSO @VOID@', '1 PHRASE *', '1 ROLE OTHER', '2 PHRASE *', '1 {NOTE}', '1 {SOUR}', '0 ASSO @I2@', '1 ROLE WITN', '1 {NOTE}'],
  CHANGE: ['0 CHAN', '1 DATE X', '2 TIME T', '1 {NOTE}', '0 CREA', '1 DATE X', '2 TIME T'],
  DATE: ['0 DATE D', '1 TIME T', '1 PHRASE *'],
  DETAIL: ['0 {DATE}', '0 {PLACE}', '0 {ADDRESS}', '0 {CONTACT}', '0 AGNC *', '0 RELI *', '0 CAUS *', '0 SDATE D', '1 TIME T', '1 PHRASE *', '0 {ASSO}', '0 {NOTE}', '0 SNOTE @SNOTE', '0 {SOUR}', '0 {OBJE}', '0 UID *', '0 _OTHER *', '1 _MORE *'],
  PERSONAL: ['0 TYPE *', '0 {DETAIL}', '0 AGE 31y', '1 PHRASE *'],
  COUPLE: ['0 TYPE *', '0 HUSB', '1 AGE 31y', '2 PHRASE *', '0 WIFE', '1 AGE 31y', '2 PHRASE *', '0 {DETAIL}'],
  IDS: ['0 REFN *', '1 TYPE *', '0 UID *', '0 EXID *', '1 TYPE https://example.com/*'],
  ORDINANCE: ['0 {DATE}', '0 TEMP *', '0 {PLACE}', '0 STAT COMPLETED', '1 DATE X', '2 TIME T', '0 {NOTE}', '0 {SOUR}'],
  OBJE: ['0 OBJE @OBJE', '1 CROP', '2 TOP #', '2 LEFT #', '2 HEIGHT #', '2 WIDTH #', '1 TITL *'],
  NOTE: ['0 NOTE *', '1 CONT *', '1 LANG en', '1 TRAN *', '2 LANG cy', '1 {SOUR}'],
  PIECES: ['0 NPFX *', '0 GIVN *', '0 NICK *', '0 SPFX *', '0 SURN *', '0 NSFX *'],
  PLACE: ['0 PLAC *, *', '1 FORM Town, County', '1 LANG en', '1 TRAN *, *', '2 LANG cy', '1 MAP', '2 LATI N51.#', '2 LONG W3.#', '1 EXID *', '2 TYPE https://example.com/*', '1 {NOTE}'],
  SOUR: ['0 SOUR @SOUR', '1 PAGE *', '1 DATA', '2 {DATE}', '2 TEXT *', '3 LANG en', '1 EVEN BIRT', '2 PHRASE *', '2 ROLE OTHER', '3 PHRASE *', '1 QUAY 2', '1 {OBJE}', '1 {NOTE}'],
};
const EVENTS = ['ADOP', 'BAPM', 'BARM', 'BASM', 'BIRT', 'BLES', 'CENS', 'CHR', 'CHRA', 'CONF', 'EMIG', 'FCOM', 'GRAD', 'IMMI', 'NATU', 'ORDN', 'RETI', 'WILL']; // (all but those that mean someone has died)
const FACTS = ['CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL', 'FACT', 'EVEN', '_MILT'], COUNTS = ['NCHI', 'NMR'], ORDINANCES = ['BAPL', 'CONL', 'ENDL', 'INIL', 'SLGC'];
const COUPLES = ['ANUL', 'CENS', 'DIV', 'DIVF', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS'];
const RECORDS = {
  OBJE: ['0 FILE file:///C:/Users/*/*.jpg', '1 FORM image/jpeg', '2 MEDI OTHER', '3 PHRASE *', '1 TITL *', '1 TRAN media/*.png', '2 FORM image/png', '0 {IDS}', '0 {NOTE}', '0 {SOUR}', '0 {CHANGE}'],
  REPO: ['0 NAME *', '0 {ADDRESS}', '0 {CONTACT}', '0 {NOTE}', '0 {IDS}', '0 {CHANGE}'],
  SNOTE: ['0 LANG en', '0 TRAN *', '1 LANG cy', '0 {SOUR}'], // (its identifiers and dates aren't kept, and the program says so when it opens a file)
  SOUR: ['0 DATA', '1 EVEN BIRT', '2 DATE P', '3 PHRASE *', '2 {PLACE}', '1 AGNC *', '1 {NOTE}', '0 AUTH *', '0 TITL *', '0 ABBR *', '0 PUBL *', '0 TEXT *', '1 LANG en', '0 REPO @REPO', '1 {NOTE}', '1 CALN *', '2 MEDI OTHER', '3 PHRASE *', '0 {IDS}', '0 {NOTE}', '0 {OBJE}', '0 {CHANGE}'],
  SUBM: ['0 NAME *', '0 {ADDRESS}', '0 {CONTACT}', '0 {OBJE}', '0 LANG en', '0 {IDS}', '0 {NOTE}', '0 {CHANGE}'],
  _THING: ['0 _ABOUT *', '1 NOTE *'],
};
const INDI = ['0 NAME Zqgiven /Example/ Zqsuffix', '1 TYPE BIRTH', '1 NPFX Zqprefix', '1 GIVN Zqgiven', '1 NICK *', '1 SPFX *', '1 SURN Example', '1 NSFX Zqsuffix', '1 TRAN * /*/', '2 LANG cy', '2 {PIECES}', '1 {NOTE}', '1 {SOUR}', '0 NAME * /*/ *', '1 TYPE OTHER', '2 PHRASE *', '1 {PIECES}', '1 {NOTE}', '1 {SOUR}', '0 SEX F',
  ...EVENTS.flatMap(x => [`0 ${x} Y`, '1 {PERSONAL}', ...(x === 'ADOP' ? ['1 FAMC @F2@', '2 ADOP HUSB', '3 PHRASE *'] : [])]), ...FACTS.flatMap(x => [`0 ${x} *`, '1 {PERSONAL}']), ...COUNTS.flatMap(x => [`0 ${x} #`, '1 {PERSONAL}']),
  ...ORDINANCES.flatMap(x => [`0 ${x}`, '1 {ORDINANCE}', ...(x === 'SLGC' ? ['1 FAMC @F2@'] : [])]), '0 TITL *', '0 DSCR *', '0 RESI *', '0 OCCU *', '0 NO MARR', '0 NO NATU', '1 DATE P', '2 PHRASE *', '1 {NOTE}', '1 {SOUR}',
  '0 FAMC @F2@', '1 PEDI OTHER', '2 PHRASE *', '1 STAT CHALLENGED', '2 PHRASE *', '1 {NOTE}', '0 FAMS @F1@', '1 {NOTE}', '0 SUBM @SUBM', '0 {ASSO}', '0 ALIA @I2@', '1 PHRASE *', '0 ANCI @SUBM', '0 DESI @SUBM',
  '0 UID 11111111-2222-4333-8444-555555555555', '0 REFN *', '0 {IDS}', '0 {NOTE}', '0 NOTE *', '0 SNOTE @SNOTE', '0 {SOUR}', '0 SOUR @SOUR', '1 DATA', '2 DATE D', '2 TEXT *', '0 {OBJE}', '0 OBJE @M1@', '0 _OTHER *', '1 _MORE *', '0 _LINK @_THING', '0 {CHANGE}'];
const FAM = ['0 HUSB @I2@', '1 PHRASE *', '0 WIFE @I1@', '1 PHRASE *', '0 CHIL @I3@', '1 PHRASE *', '0 CHIL @VOID@', '1 PHRASE *', ...COUPLES.flatMap(x => [`0 ${x} Y`, '1 {COUPLE}']), ...['RESI', 'FACT', 'EVEN'].flatMap(x => [`0 ${x} *`, '1 {COUPLE}']), '0 NCHI #', '1 {COUPLE}',
  '0 NO DIV', '1 DATE P', '2 PHRASE *', '1 {NOTE}', '1 {SOUR}', '0 {ASSO}', '0 SUBM @SUBM', '0 SLGS', '1 {ORDINANCE}', '0 UID 11111111-2222-4333-8444-666666666666', '0 {IDS}', '0 {NOTE}', '0 SNOTE @SNOTE', '0 {SOUR}', '0 {OBJE}', '0 _OTHER *', '0 {CHANGE}'];

/** The whole file as text, and what each marked word is: { text, words: Map of word -> "INDI OCCU NOTE" } */
function marked() {
  const words = new Map(), records = [], counts = {};
  let n = 0;
  const mark = (path) => { const w = `Zq${++n}w`; words.set(w, path); return w; };
  const pad = (x) => String(x).padStart(2, '0'), DAY = () => `${++n % 28 + 1} ${['JAN', 'MAR', 'JUN', 'OCT'][n % 4]} ${1991 + n % 9}`;
  // Every date about the living person is from 1991 to 1999, and no other date is
  const value = (v, path, deep) => v.replace(/@(OBJE|REPO|SNOTE|SOUR|SUBM|_THING)$/, (_, type) => record(type, deep)).replace(/\*/g, () => mark(path)).replace(/#/g, () => 700000 + ++n).replace(/^[DX]$/, DAY).replace(/^P$/, () => `FROM 1991 TO ${DAY()}`).replace(/^T$/, () => `11:${pad(++n % 60)}:07`);
  /** deep: how many records and lists this one is in. Notes have sources and sources have notes: after a few, those are left out */
  function write(list, level, path, deep) {
    const out = [], at = [];
    for (const line of list) {
      const [, l, rest] = /^(\d) (.*)$/.exec(line), sub = /^\{(\w+)\}$/.exec(rest), here = level + +l;
      if (sub) { if (deep < 5 || !/^(NOTE|SOUR|OBJE|ASSO|CHANGE)$/.test(sub[1])) out.push(...write(PARTS[sub[1]], here, [path, ...at.slice(0, +l)].join(' '), deep + 1)); continue; }
      const [tag, ...v] = rest.split(' ');
      at[+l] = tag;
      if (deep >= 5 && /@(OBJE|REPO|SNOTE|SOUR|SUBM)$/.test(rest)) { at[+l] = ''; continue; }
      out.push(`${here} ${tag}${v.length ? ' ' + value(v.join(' '), [path, ...at.slice(0, +l + 1)].join(' '), deep + 1) : ''}`);
    }
    return out;
  }
  function record(type, deep) {
    counts[type] = (counts[type] || 0) + 1;
    const id = `@${type[0] === '_' ? 'X' : type}${counts[type]}@`, at = records.length;
    records.push([]);
    records[at] = [`0 ${id} ${type}${type === 'SNOTE' ? ' ' + mark('SNOTE') : ''}`, ...write(RECORDS[type], 1, type, deep)];
    return id;
  }
  const dead = (id, name, sex, from, to, ...more) => [`0 @${id}@ INDI`, `1 NAME ${name}`, `1 SEX ${sex}`, '1 BIRT', `2 DATE ${from}`, '1 DEAT', `2 DATE ${to}`, '2 CAUS Keptcause', ...more];
  // (someone who is only named, with no dates, counts as living)
  const about = (list, path) => write(list, 1, path, 2); // what someone else's record says about the living person
  const living = ['0 @I1@ INDI', ...write(INDI, 1, 'INDI', 0)], family = ['0 @F1@ FAM', ...write(FAM, 1, 'FAM', 0)];
  const others = [
    ...dead('I2', 'Ben /Example/', 'M', 1950, 1985, ...about(['0 FAMS @F1@', '1 {NOTE}', '1 SNOTE @SNOTE', '0 ASSO @I1@', '1 PHRASE *', '1 ROLE OTHER', '2 PHRASE *', '1 {NOTE}', '1 {SOUR}', '0 ALIA @I1@', '1 PHRASE *', '0 OCCU Keptjob', '1 ASSO @I1@', '2 PHRASE *', '2 ROLE FRIEND', '2 {NOTE}', '1 ASSO @VOID@', '2 PHRASE *', '2 ROLE WITN', '0 ASSO @VOID@', '1 PHRASE *', '1 ROLE FRIEND', '0 SUBM @SUBM'], 'dead partner:'),
      '1 OBJE @M1@', '1 SOUR @S1@', '2 PAGE Keptpage', '2 OBJE @M1@', '1 NOTE Keptnote'),
    ...dead('I3', 'Cat /Example/', 'F', 1975, 1980, ...about(['0 FAMC @F1@', '1 PEDI OTHER', '2 PHRASE *', '1 STAT CHALLENGED', '2 PHRASE *', '1 {NOTE}', '0 ADOP Y', '1 FAMC @F1@', '2 ADOP WIFE', '3 PHRASE *'], 'dead child:')),
    ...dead('I4', 'Dan /Example/', 'M', 1920, 1970, '1 FAMS @F2@'), ...dead('I5', 'Eve /Sample/', 'F', 1922, 1971, '1 FAMS @F2@'),
    ...dead('I6', 'Fay /Example/', 'F', 1948, 1979, '1 FAMC @F2@', ...about(['0 ASSO @I1@', '1 PHRASE *', '1 ROLE OTHER', '2 PHRASE *', '1 {SOUR}'], 'dead sister:')),
    '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I1@', ...write(['0 PHRASE *'], 2, 'parents: CHIL', 2), '1 CHIL @I6@', '1 CHIL @VOID@', ...write(['0 PHRASE *'], 2, 'parents: only named', 2), '1 MARR', '2 DATE 1945', ...write(['0 ASSO @I1@', '1 PHRASE *', '1 ROLE OTHER', '2 PHRASE *'], 2, 'parents: MARR', 2), ...about(['0 ASSO @I1@', '1 PHRASE *', '1 ROLE OTHER', '2 PHRASE *'], 'parents:'), '1 NOTE Keptwedding',
    // A photo of the living person and the dead partner, which a source of the partner's has too
    '0 @M1@ OBJE', ...write(RECORDS.OBJE, 1, 'shared photo:', 2), '0 @S1@ SOUR', '1 TITL Keptsource', '1 OBJE @M1@'];
  const head = ['0 HEAD', '1 GEDC', '2 VERS 7.0', ...write(['0 SOUR *', '1 VERS *', '1 NAME *', '1 CORP *', '2 {ADDRESS}', '2 {CONTACT}', '1 DATA *', '2 DATE X', '2 COPR *', '0 DEST *', '0 DATE 1 FEB 2020', '0 SUBM @SUBM', '0 COPR *', '0 LANG en', '0 PLAC', '1 FORM Town, County', '0 {NOTE}'], 1, 'HEAD', 0)];
  return { text: [...head, ...living, ...family, ...others, ...records.flat(), '0 TRLR', ''].join('\n'), words };
}

/** What of theirs is in this text: the marked words (but those in `allowed`), the dates and the numbers */
function found(text, words, allowed) {
  const out = new Set();
  for (const [w] of text.matchAll(/Zq\w+/g)) if (!(allowed || []).includes(w)) out.add(words.get(w) || w);
  for (const [w] of text.matchAll(/(?<![\w#.-])199[1-9](?![\w.-])|(?<![a-f\d-])70\d{4}(?![a-f\d-])/g)) out.add(w);
  return [...out];
}

/** The text in each of a zip's files, from the list at its end */
function unzip(bytes) {
  const b = Buffer.from(bytes), end = b.lastIndexOf(Buffer.from([0x50, 0x4B, 5, 6])), out = [];
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const packed = b.readUInt32LE(at + 20), name = b.readUInt16LE(at + 28), from = b.readUInt32LE(at + 42), start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28), data = b.subarray(start, start + packed);
    out.push(b.toString('utf8', at + 46, at + 46 + name), (b.readUInt16LE(at + 10) ? zlib.inflateRawSync(data) : data).toString('utf8'));
    at += 46 + name + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out.join('\n');
}
/** The words of a page or document, and what is only in its tags (a link, a description of a picture). Sizes and positions aren't about anyone */
const wordsIn = (x) => x.replace(/<style>[^]*?<\/style>/g, '').replace(/ (?:alt|title|aria-label|href|content|name|descr)="([^"]*)"/g, '> $1 <').replace(/<[^>]*>/g, ' ');

module.exports = { marked, found, unzip, wordsIn, NAME: ['Zqgiven', 'Zqsuffix', 'Zqprefix'] };
