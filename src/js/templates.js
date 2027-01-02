/* templates.js — templates for describing a source: what to fill in for each kind (a census, a certificate, a headstone...), and
 * how those answers become the boxes every source has. A template is only a way to fill in the form: nothing about it is saved,
 * and the boxes can be edited afterwards like any others.
 *
 * TEMPLATES: { key, group, name, use: when to choose it, words: other words to find it by, type: one of the types in views/sources.js,
 *   fields: [[key, label, example, must]], make: { title, author, publ, other, repoName, callno }: patterns }
 * In a pattern, {place} is what was typed for that field, and a part in [brackets] is left out if a field in it is empty.
 * The wording here is our own: don't copy it from published guides to citing sources.
 *
 * PARTS: what to note down about one entry in each type of source. They are written in the way GEDCOM recommends for PAGE:
 * "Film: 1234567, Frame: 344, Line: 28".
 */
(function (root) {
  'use strict';

  const HELD = [['repo', 'Repository', 'Northshire Record Office'], ['ref', 'Call number', 'PR/12/3']];
  const HELD_AS = { repoName: '{repo}', callno: '{ref}' };
  const certificate = (what, type, who, example) => ({ key: what.toLowerCase() + 'Certificate', group: 'Birth, marriage and death', name: what + ' certificate', type,
    use: `An official certificate of ${what === 'Marriage' ? 'a marriage' : 'a ' + what.toLowerCase()}, either the original or a certified copy.`, words: 'civil registration vital record register office',
    fields: [['who', who, example, true], ['date', `Date of ${what.toLowerCase()}`, '10 Dec 1892'], ['place', 'Place', 'Elmsworth, Northshire'], ['office', 'Issued by', 'Elmsworth Register Office'], ['number', 'Certificate number', 'AB 123456'], ['issued', 'Date issued', '3 May 1950'], ['repo', 'Held by', 'Ann Example']],
    make: { title: `{who}, ${what.toLowerCase()} certificate[, {date}][, {place}]`, author: '{office}', publ: '[issued {issued}]', repoName: '{repo}', callno: '{number}' } });

  const TEMPLATES = [
    certificate('Birth', 'Birth Certificate', 'Name of the child', 'Ann Example'),
    certificate('Marriage', 'Marriage Certificate', 'Names of the spouses', 'Tom Hartley and Ann Example'),
    certificate('Death', 'Death Certificate', 'Name of the person who died', 'Ann Hartley'),
    { key: 'civilIndex', group: 'Birth, marriage and death', name: 'Index of births, marriages or deaths', type: 'Vital Record', words: 'civil registration quarter',
      use: 'An official index of names with references to the full records. For a full record, use the template for that record.',
      fields: [['place', 'Country or area', 'Fictland', true], ['events', 'Event type', 'births', true], ['years', 'Years', '1880–1895'], ['site', 'Website or archive', 'Fictland Records Online'], ['seen', 'Date accessed', '2 Feb 2026']],
      make: { title: '{place}, index of {events}[, {years}]', publ: '[accessed {seen}]', repoName: '{site}' } },

    { key: 'parish', group: 'Church and burial', name: 'Parish register', type: 'Church Record', words: 'baptism christening marriage burial banns church',
      use: 'A church register of baptisms, marriages or burials. Add each register once and use it for everyone listed in it.',
      fields: [['church', 'Church', 'St Example', true], ['place', 'Place', 'Elmsworth, Northshire'], ['kind', 'Event type', 'baptisms'], ['years', 'Years', '1840–1862'], ['form', 'Format', 'original book, microfilm or scans online'], ...HELD],
      make: { title: '{church}[, {place}], parish register[ of {kind}][, {years}]', publ: '{form}', ...HELD_AS } },
    { key: 'headstone', group: 'Church and burial', name: 'Headstone or memorial', type: 'Cemetery Marker', words: 'grave gravestone tombstone cemetery monument inscription',
      use: 'The inscription on a grave, plaque or war memorial.',
      fields: [['who', 'Name on the headstone', 'Ann Hartley', true], ['cemetery', 'Cemetery or churchyard', 'Elmsworth Cemetery', true], ['place', 'Place', 'Northshire'], ['plot', 'Plot or row', 'Row C, plot 14'], ['reader', 'Recorded by', 'Tom Example'], ['date', 'Date', '4 Jun 2019']],
      make: { title: '{who}, headstone, {cemetery}[, {place}]', publ: '[recorded by {reader}][, {date}]', other: '{plot}' } },
    { key: 'burial', group: 'Church and burial', name: 'Burial or cremation register', type: 'Burial Record', words: 'cemetery sexton grave plot',
      use: 'The records of a cemetery, crematorium or burial society.',
      fields: [['cemetery', 'Cemetery or crematorium', 'Elmsworth Cemetery', true], ['place', 'Place', 'Northshire'], ['years', 'Years', '1901–1920'], ['form', 'Format', 'original book, copy or website'], ...HELD],
      make: { title: '{cemetery}[, {place}], burial register[, {years}]', publ: '{form}', ...HELD_AS } },
    { key: 'bible', group: 'Church and burial', name: 'Family Bible', type: 'Bible Record', words: 'births marriages deaths written in',
      use: 'Names and dates written in a family Bible or prayer book.',
      fields: [['family', 'Family', 'Hartley', true], ['years', 'Years covered', '1820–1901'], ['book', 'Description', 'printed in 1819'], ['repo', 'Held by', 'Ann Example'], ['address', 'Address', 'Elmsworth']],
      make: { title: '{family} family Bible[, entries {years}]', publ: '{book}', repoName: '{repo}', repoAddress: '{address}' } },

    { key: 'census', group: 'Lists of people', name: 'Census', type: 'Census', words: 'household enumeration population',
      use: 'An official count of a population. Add each census and place once, and enter the page and household each time it is used.',
      fields: [['year', 'Year', '1881', true], ['country', 'Country or state', 'Fictland', true], ['place', 'Town or district', 'Elmsworth, Northshire'], ['form', 'Format', 'scans online, microfilm or a printed copy'], ['repo', 'Website or archive', 'Fictland Records Online'], ['ref', 'Call number', 'C 11/204']],
      make: { title: '{year} census of {country}[, {place}]', publ: '{form}', ...HELD_AS } },
    { key: 'directory', group: 'Lists of people', name: 'Town directory or telephone book', type: 'Directory (City/County)', words: 'city county trade address',
      use: 'A printed list of the people or businesses in a town.',
      fields: [['title', 'Title', 'Directory of Elmsworth', true], ['author', 'Author or compiler', 'J. Example'], ['town', 'Place of publication', 'Elmsworth'], ['publisher', 'Publisher', 'Example Press'], ['year', 'Year', '1898'], ...HELD],
      make: { title: '{title}', author: '{author}', publ: '[{town}: ][{publisher}, ]{year}', ...HELD_AS } },
    { key: 'voters', group: 'Lists of people', name: 'Voters\' list or tax list', type: 'Voter Roll', words: 'electoral roll register taxes rates',
      use: 'A list of voters or taxpayers. For a tax list, change the source type to Tax Roll.',
      fields: [['place', 'Place', 'Elmsworth, Northshire', true], ['kind', 'List type', 'voters\' list', true], ['year', 'Year', '1910'], ['form', 'Format', 'original, microfilm or website'], ...HELD],
      make: { title: '{place}, {kind}[, {year}]', publ: '{form}', ...HELD_AS } },
    { key: 'school', group: 'Lists of people', name: 'School or college record', type: 'School Record', words: 'education admission university yearbook',
      use: 'An admission register, school report, yearbook or list of graduates.',
      fields: [['school', 'School', 'Elmsworth Grammar School', true], ['place', 'Place', 'Northshire'], ['kind', 'Record type', 'admission register', true], ['years', 'Years', '1905–1911'], ...HELD],
      make: { title: '{school}[, {place}], {kind}[, {years}]', ...HELD_AS } },

    { key: 'military', group: 'Military, travel and court', name: 'Military record', type: 'Military Record', words: 'army navy air force service soldier war pension medal enlistment',
      use: 'Service papers, a medal card, a pension file or a regimental roll.',
      fields: [['who', 'Name', 'Tom Hartley'], ['kind', 'Record type', 'service record', true], ['unit', 'Regiment, ship or unit', '2nd Northshire Regiment'], ['number', 'Service number', '12345'], ['years', 'Years', '1914–1918'], ...HELD],
      make: { title: '[{who}, ]{kind}[, {unit}][, {years}]', other: '[service number {number}]', ...HELD_AS } },
    { key: 'passengers', group: 'Military, travel and court', name: 'Passenger list', type: 'Immigration Record', words: 'ship emigration immigration arrival port border voyage',
      use: 'A list of passengers on a ship or aircraft, or of people crossing a border.',
      fields: [['ship', 'Ship or flight', 'SS Example', true], ['from', 'From', 'Elmsworth'], ['to', 'To', 'Port Sample'], ['date', 'Date of arrival or departure', '3 May 1907'], ['form', 'Format', 'scans online'], ...HELD],
      make: { title: '{ship}, passenger list[, {from}][ to {to}][, {date}]', publ: '{form}', ...HELD_AS } },
    { key: 'naturalisation', group: 'Military, travel and court', name: 'Citizenship record', type: 'Naturalization Record', words: 'naturalisation naturalization oath alien',
      use: 'An application, oath or certificate of citizenship.',
      fields: [['who', 'Name', 'Tom Hartley', true], ['kind', 'Record type', 'naturalisation certificate', true], ['court', 'Court or office', 'Northshire County Court'], ['date', 'Date', '9 Mar 1912'], ...HELD],
      make: { title: '{who}, {kind}[, {date}]', author: '{court}', ...HELD_AS } },
    { key: 'will', group: 'Military, travel and court', name: 'Will or probate file', type: 'Will', words: 'estate inheritance testament administration probate',
      use: 'A will, or the probate records of an estate.',
      fields: [['who', 'Name of the deceased', 'Ann Hartley', true], ['kind', 'Record type', 'will', true], ['written', 'Date written', '1 Feb 1899'], ['proved', 'Date proved', '20 Jun 1901'], ['court', 'Court or office', 'Northshire Probate Court'], ...HELD],
      make: { title: '{who}, {kind}[, {written}]', author: '{court}', publ: '[proved {proved}]', ...HELD_AS } },
    { key: 'deed', group: 'Military, travel and court', name: 'Deed or land record', type: 'Deed', words: 'property sale mortgage lease grant',
      use: 'A sale, lease, mortgage or grant of land or a house.',
      fields: [['from', 'From (seller or owner)', 'Tom Hartley', true], ['to', 'To (buyer or tenant)', 'Ann Example'], ['kind', 'Record type', 'deed of sale', true], ['date', 'Date', '7 Aug 1866'], ['place', 'Location of the property', 'Elmsworth, Northshire'], ...HELD],
      make: { title: '{from}[ to {to}], {kind}[, {date}][, {place}]', ...HELD_AS } },
    { key: 'court', group: 'Military, travel and court', name: 'Court case', type: 'Court Record', words: 'trial divorce lawsuit criminal legal',
      use: 'The records of a court case, such as a trial or divorce.',
      fields: [['parties', 'Case name', 'Example v. Hartley', true], ['court', 'Court', 'Northshire Assizes'], ['date', 'Date', 'Mar 1874'], ['kind', 'Record type', 'minutes'], ...HELD],
      make: { title: '{parties}[, {kind}][, {date}]', author: '{court}', ...HELD_AS } },

    { key: 'book', group: 'Published', name: 'Book', type: 'Book', words: 'history genealogy published printed',
      use: 'Any printed or electronic book, including a published family history.',
      fields: [['author', 'Author', 'Ann Example', true], ['title', 'Title', 'A History of Elmsworth', true], ['edition', 'Edition or volume', '2nd ed.'], ['town', 'Place of publication', 'Elmsworth'], ['publisher', 'Publisher', 'Example Press'], ['year', 'Year', '1962'], ['repo', 'Library or website', 'Elmsworth Library'], ['ref', 'Shelf mark', '942.1 EXA']],
      make: { title: '{title}', author: '{author}', publ: '[{edition}, ][{town}: ][{publisher}, ]{year}', ...HELD_AS } },
    { key: 'article', group: 'Published', name: 'Magazine or journal article', type: 'Article', words: 'periodical newsletter society',
      use: 'One article in a magazine, journal or society newsletter.',
      fields: [['author', 'Author', 'Ann Example'], ['title', 'Title of the article', 'The Hartleys of Elmsworth', true], ['journal', 'Magazine or journal', 'Northshire Family History', true], ['issue', 'Volume and number', 'vol. 12, no. 3'], ['date', 'Date', 'Mar 1984'], ['repo', 'Library or website', 'Elmsworth Library']],
      make: { title: '{title}', author: '{author}', publ: '{journal}[, {issue}][, {date}]', repoName: '{repo}' } },
    { key: 'newspaper', group: 'Published', name: 'Newspaper', type: 'Newspaper Clipping (Identified)', words: 'obituary notice announcement clipping cutting death birth wedding',
      use: 'An article, obituary or family notice in a newspaper. Leave the newspaper blank if unknown.',
      fields: [['title', 'Headline or subject', 'Obituary of Ann Hartley', true], ['paper', 'Newspaper', 'Elmsworth Gazette'], ['town', 'Place of publication', 'Elmsworth'], ['date', 'Date', '12 May 1901'], ['author', 'Author', 'J. Example'], ['repo', 'Archive or website', 'Fictland Newspapers Online']],
      make: { title: '{title}', author: '{author}', publ: '[{paper}][, {town}][, {date}]', repoName: '{repo}' } },
    { key: 'website', group: 'Published', name: 'Website or online database', type: 'Internet', words: 'internet web page online tree database',
      use: 'Online-only content, such as an index, article or family tree. For scans of a register or census, use the template for that record.',
      fields: [['title', 'Page or database name', 'Elmsworth marriages', true], ['author', 'Author or owner', 'Northshire History Group'], ['site', 'Website name', 'Northshire Records'], ['address', 'Web address', 'https://example.com/marriages'], ['seen', 'Date accessed', '2 Feb 2026', true]],
      make: { title: '{title}', author: '{author}', publ: '[{address}][, accessed {seen}]', repoName: '{site}' } }, // (the address is of the page: the repository is the whole website)

    { key: 'letter', group: 'Family and personal', name: 'Letter or email', type: 'Letter', words: 'correspondence message card postcard',
      use: 'A letter, email or other personal message. For an email, change the source type to Email.',
      fields: [['from', 'From', 'Ann Example', true], ['to', 'To', 'her sister Clara', true], ['date', 'Date', '3 May 1921'], ['about', 'Description', 'handwritten, 4 pages'], ['repo', 'Held by', 'Tom Example']],
      make: { title: 'Letter to {to}[, {date}]', author: '{from}', publ: '{about}', repoName: '{repo}' } },
    { key: 'interview', group: 'Family and personal', name: 'Interview or conversation', type: 'Interview', words: 'memories told oral history recording phone',
      use: 'Information given in person, by phone or in a recording.',
      fields: [['who', 'Person interviewed', 'Clara Example', true], ['by', 'Interviewer', 'Tom Example'], ['date', 'Date', '14 Jul 1998', true], ['place', 'Place', 'Elmsworth'], ['about', 'Format', 'recording, 40 minutes'], ['repo', 'Held by', 'Tom Example']],
      make: { title: 'Interview[ by {by}][, {date}][, {place}]', author: '{who}', publ: '{about}', repoName: '{repo}' } },
    { key: 'photo', group: 'Family and personal', name: 'Photo', type: 'Photo', words: 'picture portrait album photograph',
      use: 'A photo used as evidence, including anything written on it.',
      fields: [['what', 'Subject', 'Wedding of Tom Hartley and Ann Example', true], ['date', 'Date', '22 Dec 1916'], ['author', 'Photographer', 'Example Studio'], ['about', 'Inscription', 'names on the back'], ['repo', 'Held by', 'Ann Example']],
      make: { title: '{what}, photo[, {date}]', author: '{author}', publ: '{about}', repoName: '{repo}' } },
    { key: 'diary', group: 'Family and personal', name: 'Diary or family papers', type: 'Diary/Journal (Manu.)', words: 'journal notebook manuscript unpublished',
      use: 'A diary, notebook or other unpublished papers.',
      fields: [['author', 'Written by', 'Ann Example', true], ['what', 'Document type', 'Diary', true], ['years', 'Years', '1914–1919'], ['about', 'Description', 'three notebooks'], ...HELD],
      make: { title: '{what}[, {years}]', author: '{author}', publ: '{about}', ...HELD_AS } },
    { key: 'knowledge', group: 'Family and personal', name: 'Personal knowledge', type: 'Personal Knowledge', words: 'memory own myself remember witness',
      use: 'First-hand knowledge of an event or person.',
      fields: [['who', 'Informant', 'Tom Example', true], ['how', 'Relationship or basis', 'grandson of Ann Hartley'], ['date', 'Date recorded', '1 Jan 2026']],
      make: { title: 'Personal knowledge of {who}', publ: '[{how}][, {date}]' } },
  ];

  const BOXES = ['title', 'author', 'publ', 'other', 'repoName', 'repoAddress', 'callno'];

  /** What a pattern says with these values */
  function fill(pattern, values) {
    const v = (key) => (values[key] || '').trim();
    const put = (s) => s.replace(/\{(\w+)\}/g, (_, key) => v(key));
    return put(pattern.replace(/\[([^\]]*)\]/g, (_, part) => ([...part.matchAll(/\{(\w+)\}/g)].every(m => v(m[1])) ? part : '')))
      .replace(/\s+/g, ' ').replace(/^[\s,:]+|[\s,:]+$/g, '');
  }
  /** The boxes of a source, filled in: { type, title, author, publ, other, repoName, repoAddress, callno } */
  function apply(tpl, values) {
    return Object.assign({ type: tpl.type }, Object.fromEntries(BOXES.map(k => [k, tpl.make[k] ? fill(tpl.make[k], values) : ''])));
  }
  /** The label of the first field that is needed and still empty, or '' */
  const missing = (tpl, values) => (tpl.fields.find(([key, , , must]) => must && !(values[key] || '').trim()) || ['', ''])[1];
  // What a source of a kind is about, for known()
  const ABOUT = { birthCertificate: ['BIRT'], marriageCertificate: ['MARR'], deathCertificate: ['DEAT'], parish: ['BAPM', 'CHR', 'MARR', 'MARB', 'BURI'], burial: ['BURI', 'CREM'], census: ['CENS'], passengers: ['EMIG', 'IMMI'],
    naturalisation: ['NATU'], will: ['WILL', 'PROB'] };
  /** What the tree knows already for the fields of a template. about: { name, couple: both names, event: what the source is for, own(type): their event of that type },
   * an event being { type, date: as it is shown, year, place } */
  function known(tpl, about) {
    const out = {}, types = ABOUT[tpl.key] || [], has = (key) => tpl.fields.some(x => x[0] === key), put = (key, text) => { if (text && has(key)) out[key] = text; };
    if (!about) return out;
    if (!['interview', 'knowledge'].includes(tpl.key)) put('who', tpl.key === 'marriageCertificate' ? about.couple : about.name);
    const e = about.event ? (types.includes(about.event.type) ? about.event : null) : /Certificate$/.test(tpl.key) ? about.own(types[0]) : null;
    if (!e) return out;
    const places = (e.place || '').split(/,\s*/);
    put('year', e.year);
    put(e.type === 'WILL' ? 'written' : e.type === 'PROB' ? 'proved' : 'date', e.date);
    if (has('country') && places.length > 1) put('country', places.pop());
    put('place', places.join(', '));
    return out;
  }
  /** Is anything typed in the fields of this template? What was typed for another one doesn't count. */
  const started = (tpl, values) => tpl.fields.some(([key]) => (values[key] || '').trim());
  /** Templates with every word typed, in their name, use or other words. fold: see model.js */
  function search(query, fold) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return TEMPLATES.filter(x => { const text = fold([x.name, x.group, x.type, x.words, x.use].join(' ')); return words.every(w => text.includes(w)); });
  }

  // ---------- one entry in a source ----------
  const LISTS = {
    register: ['Volume', 'Page', 'Entry'], certificate: ['Volume', 'Page', 'Entry', 'Certificate'], census: ['District', 'Folio', 'Page', 'Household', 'Line'],
    film: ['Film', 'Frame', 'Page', 'Line'], grave: ['Section', 'Row', 'Plot'], book: ['Volume', 'Page'], news: ['Date', 'Page', 'Column'], court: ['Book', 'Page', 'Case'], list: ['Page', 'Line'], web: ['Database', 'Record'], tape: ['Time'],
  };
  const PARTS = {};
  for (const [list, types] of Object.entries({
    register: ['Baptismal Record', 'Birth Record', 'Birth Registration', 'Burial Record', 'Cemetery Record', 'Church Record', 'Church Minute', 'Death Record', 'Death Registration', 'Marriage Record', 'Marriage Registration', 'Mortuary Record', 'Town Record', 'Vital Record', 'School Record'],
    certificate: ['Birth Certificate', 'Marriage Certificate', 'Death Certificate'], census: ['Census', 'Census Index'], film: ['Archive', 'IGI', 'Immigration Record', 'Emigration Record', 'Military Record', 'Pension File', 'National Archives'],
    grave: ['Cemetery Marker', 'Monument'], book: ['Book', 'Compiled Genealogy', 'Article', 'Manuscript', 'Manuscript (Publ.)', 'Dissertation/Thesis', 'Diary/Journal (Manu.)', 'Diary/Journal (Publ.)', 'Electronically Publ. Book', 'Vital Record (Publ.)', 'Cemetery Marker (Publ.)', 'Periodical/Syllabus', 'Gazetteer'],
    news: ['Newspaper Clipping (Identified)', 'Obituary', 'Death Notice'], court: ['Court Record', 'Deed', 'Land Record', 'Will', 'Probate File', 'Legal Case', 'Naturalization Record', 'Guardianship Record', 'Adoption Record'],
    list: ['Tax Roll', 'Voter Roll', 'Directory (City/County)', 'Draft Registration'], web: ['Internet', 'Electronic Databases'], tape: ['Interview', 'Video/Audio (Home)', 'Video/Audio (Publ.)'],
  })) for (const type of types) PARTS[type] = LISTS[list];
  const partsFor = (type) => PARTS[type] || [];

  /** "Film: 1234567, Frame: 344" -> { rest: '', pairs: [['Film', '1234567'], ['Frame', '344']] }. rest: words before the first label */
  function readEntry(text) {
    const pairs = [], rest = [];
    for (const piece of String(text || '').split(/,\s+|,$/)) { // ("1,234,567" is one number)
      const m = /^(\p{L}[\p{L}\d .\/-]{0,30}):\s+(\S.*)$/u.exec(piece.trim());
      if (m) pairs.push([m[1], m[2]]);
      else if (pairs.length) pairs[pairs.length - 1][1] += ', ' + piece.trim();
      else if (piece.trim()) rest.push(piece.trim());
    }
    return { rest: rest.join(', '), pairs };
  }
  /** Can all of this entry be shown in boxes for these parts? */
  const onlyParts = (text, labels) => { const e = readEntry(text); return !e.rest && e.pairs.every(([k]) => labels.some(x => x.toLowerCase() === k.toLowerCase())); };
  const writeEntry = ({ rest, pairs }) => [rest, ...pairs.filter(([, v]) => v.trim()).map(([k, v]) => k + ': ' + v.trim())].filter(Boolean).join(', ');
  const partOf = (text, label) => (readEntry(text).pairs.find(([k]) => k.toLowerCase() === label.toLowerCase()) || ['', ''])[1];
  /** The same entry with one of its parts changed. labels: the order they go in */
  function setPart(text, label, value, labels) {
    const entry = readEntry(text), at = entry.pairs.findIndex(([k]) => k.toLowerCase() === label.toLowerCase()), order = (k) => { return labels.indexOf(k); };
    if (at >= 0) entry.pairs[at][1] = value;
    else { const next = entry.pairs.findIndex(([k]) => order(k) > order(label)); entry.pairs.splice(next < 0 ? entry.pairs.length : next, 0, [label, value]); }
    return writeEntry(entry);
  }

  const api = { TEMPLATES, fill, apply, known, missing, started, search, PARTS, partsFor, partOf, onlyParts, setPart };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Templates = api; }
})(typeof window !== 'undefined' ? window : globalThis);
