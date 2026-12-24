/* Suggestions while typing a place, and the county check, on the real place list that comes with the program. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Places, km } = require('../src/places.js');
const Text = require('../src/placetext.js');

const P = new Places(path.join(__dirname, '..', 'src', 'data', 'places'));
const none = Text.style(P, []), british = Text.style(P, [['Leeds, Yorkshire, England', 5], ['Whitby, Yorkshire, England', 2]]);
const texts = (typed, st, most) => Text.suggest(P, typed, st || none, most || 8).map(x => x.text);

test('how a tree writes places is recognised', () => {
  const st = Text.style(P, [['Ripon, Yorkshire, England', 3], ['Whitby, Yorkshire, England, UK', 1], ['Deadwood, Lawrence County, South Dakota, USA', 2], ['Atlantis', 9]]);
  assert.deepStrictEqual([st.ends, st.order, st.county, st.parts.includes('yorkshire')], [{ GB: '', US: 'USA' }, ['GB', 'US'], true, true]);
  assert.strictEqual(Text.style(P, [['Deadwood, Lawrence, South Dakota, USA', 1]]).county, false);
});

test('places are suggested the way the tree writes them', () => {
  assert.strictEqual(texts('ripo', british)[0], 'Ripon, Yorkshire, England');
  assert.strictEqual(texts('ripo', Text.style(P, [['Leeds, Yorkshire, England, UK', 1]]))[0], 'Ripon, Yorkshire, England, UK');
  assert.strictEqual(texts('deadw', Text.style(P, [['Boston, Suffolk, Massachusetts, USA', 1]]))[0], 'Deadwood, Lawrence, South Dakota, USA');
  assert.ok(texts('reykj').some(x => /^Reykjavík, .*Iceland$/.test(x)), 'without accents');
  assert.strictEqual(Text.suggest(P, 'hawor', british, 1)[0].note, 'now in Bradford');
});

test('an old county is only given to a place that was in it', () => {
  const st = Text.style(P, [['Leeds, Yorkshire, England', 1]]);
  for (const [typed, want] of [['Kingston Bloun', 'Kingston Blount, Oxfordshire, England'], ['Elgin, Scot', 'Elgin, Moray, Scotland'], ['Alloa, Sc', 'Alloa, Clackmannanshire, Scotland'], ['Perth, Scot', 'Perth, Perthshire, Scotland'], ['Sheffield, Eng', 'Sheffield, Yorkshire, England'],
    ['Cowes, Eng', 'Cowes, Isle of Wight, England'], ['Wigan', 'Wigan, Lancashire, England'], ['Penzance', 'Penzance, Cornwall, England']]) assert.strictEqual(texts(typed, st)[0], want);
});

test('a district made in 1974 or later is not written as if it were the old county', () => {
  for (const [typed, want, note] of [['Kendal', 'Kendal, Westmorland, England', 'now in Cumbria'], ['Carlisle', 'Carlisle, Cumberland, England', 'now in Cumbria'], ['Barrow-in', 'Barrow in Furness, Lancashire, England', 'now in Cumbria'], ['Inverness', 'Inverness, Inverness-shire, Scotland', 'now in Highland'],
    ['Omagh', 'Omagh, Tyrone, Northern Ireland', 'now in Fermanagh and Omagh'], ['Halesowen', 'Halesowen, Worcestershire, England', 'now in Dudley'], ['Brecon', 'Brecon, Brecknockshire, Wales', 'now in Powys'], ['Dromore, Tyr', 'Dromore, Tyrone, Northern Ireland', 'now in Fermanagh and Omagh'],
    ['Bowscar', 'Bowscar, England', 'now in Cumbria'], ['Bowscar, Cumberl', 'Bowscar, Cumberland, England', 'now in Cumbria'], ['Bowscar, Cumbr', 'Bowscar, Cumbria, England', '']]) { // not certain, unless what is typed says which
    assert.deepStrictEqual(Text.suggest(P, typed, british, 1)[0], { ...Text.suggest(P, typed, british, 1)[0], text: want, note }, typed);
    assert.strictEqual(Text.check(P, want, want.includes('Cumbria') ? 0 : 1850, british), null, want);
  }
  assert.strictEqual(texts('Bowscar', Text.style(P, [['Kendal, Cumbria, England', 1]]))[0], 'Bowscar, Cumbria, England'); // a tree that writes the new ones
  assert.strictEqual(texts('Hull', british)[0], 'Hull, Yorkshire, England');
});

test('counties are written in English', () => {
  const at = P.find('Offaly, Ireland').at;
  assert.deepStrictEqual([at.name, at.areas], ['Offaly', ['Leinster']]);
  const irish = Text.style(P, [['Cork, Ireland', 1]]);
  assert.deepStrictEqual(['Birr', 'Tullamore'].map(x => texts(x, irish)[0]), ['Birr, Offaly, Ireland', 'Tullamore, Offaly, Ireland']);
  assert.ok(Text.suggest(P, 'Newtown, Wal', british, 8).every(x => !/\bSir\b/.test(x.text + x.note)));
});

test('another name of a place is written as it was typed', () => {
  for (const [typed, want] of [['München', 'München, Bavaria, Germany'], ['münchen', 'München, Bavaria, Germany'], ['munchen', 'Munchen, Bavaria, Germany'], ['Göteborg', 'Göteborg, Västra Götaland, Sweden'], ['København', 'København, Capital Region, Denmark'], ['GÖTEBORG', 'Göteborg, Västra Götaland, Sweden'], ['den  haag', 'Den Haag, South Holland, The Netherlands'], ['Köln', 'Köln, North Rhine-Westphalia, Germany'], ['den haag', 'Den Haag, South Holland, The Netherlands']]) assert.strictEqual(texts(typed)[0], want);
  assert.ok(texts('manhattan').every(x => /^M/.test(x)));
});

test('what is typed after a comma narrows it down', () => {
  assert.deepStrictEqual(texts('Ripon, York', british), ['Ripon, Yorkshire, England']);
  assert.ok(texts('Kingston, Ont').every(x => x.includes('Ontario')) && texts('Kingston, Ont').length);
  assert.deepStrictEqual(texts('Ripon, Lancashire', british), []);
  assert.strictEqual(texts('St Mary, Ripo', british)[0], 'St Mary, Ripon, Yorkshire, England'); // a church that isn't in the list
});

test('nothing is suggested for too little, and never too many', () => {
  for (const typed of ['', ' ', 'ri', ',', ', Yorkshire', '((', null]) assert.deepStrictEqual(texts(typed, british), [], String(typed));
  assert.strictEqual(texts('new', british, 5).length, 5);
});

test('a suggestion is found again in the same place, and passes the county check', () => {
  let n = 0;
  for (const cc of ['GB', 'CA', 'IE', 'NZ']) {
    const list = P.list(cc), step = Math.floor(list.count / 60);
    for (let i = 7; i < list.count; i += step) {
      const p = list.place(i);
      if (!'sx'.includes(p.kind) || p.name.includes(',') || /historical/.test(p.name)) continue;
      const text = Text.write(P, p, none), r = P.find(text);
      assert.ok([r.at, ...r.others].some(q => q && km(q, p) < 5), text);
      assert.strictEqual(Text.check(P, text, 0, none), null, text);
      n++;
    }
  }
  assert.ok(n > 100, String(n));
});

test('the county check says what is wrong', () => {
  const check = (text, year) => { const x = Text.check(P, text, year || 0, british); return x && [x.why, x.name, x.part, x.now || x.year, x.use[0]]; };
  assert.deepStrictEqual(check('Ripon, Lancashire, England'), ['far', 'Ripon', 'Lancashire', 'Yorkshire', 'Ripon, Yorkshire, England']);
  assert.deepStrictEqual(check('St Mary, Ripon, Lancashire, England'), ['far', 'Ripon', 'Lancashire', 'Yorkshire', 'St Mary, Ripon, Yorkshire, England']);
  assert.deepStrictEqual(check('Ripon, Yorkshire, Scotland'), ['far', 'Ripon', 'Scotland', 'Yorkshire', 'Ripon, Yorkshire, England']);
  assert.deepStrictEqual(check('Todmorden, Lancashire, England').slice(0, 4), ['moved', 'Todmorden', 'Lancashire', 'Yorkshire']); // near the border
  assert.deepStrictEqual(check('Haworth, Yorkshyre, England'), ['unknown', 'Haworth', 'Yorkshyre', 'Yorkshire', 'Haworth, Yorkshire, England']);
  assert.deepStrictEqual(check('Boston, Suffolk, Massachussetts, USA').slice(0, 4), ['unknown', 'Boston', 'Massachussetts', 'Massachusetts']);
  assert.deepStrictEqual(check('Wigan, Greater Manchester, England', 1850), ['new', 'Wigan', 'Greater Manchester', 1974, 'Wigan, Lancashire, England']);
});

test('the county check says nothing when it cannot be sure', () => {
  for (const [text, year] of [['Ripon, Yorkshire, England'], ['Ripon, North Yorkshire, England', 1990], ['Wigan, Lancashire, England', 1990], ['Wigan, Greater Manchester, England', 1980], ['Wigan, Greater Manchester, England'],
    ['Ripon'], ['Elmsworth, Northshire, Fictland'], ['Atlantis, Yorkshire, England'], ['Leeds, UK'], ['Berlin, Prussia'], ['Lviv, Galicia, Austria'], ['York, Upper Canada'], ['Hull, East Riding of Yorkshire, England', 1850], ['Filey, East Riding of Yorkshire, England', 1850], ['Reading, Berks, England'], ['York, Yorks, England'], ['Belfast, Ulster, Ireland', 1850], ['Omagh, Tyrone, Ireland', 1850],
    ['Wheeling, Ohio, Virginia, USA', 1850], ['Portland, Cumberland, Massachusetts, USA', 1800], ['Lexington, Fayette, Virginia, USA', 1785], ['Melbourne, New South Wales, Australia', 1845], ['Brisbane, New South Wales, Australia', 1850], ['Hamilton, Wentworth, Ontario, Canada'], ['Bergen, Hordaland, Norway'], ['Ripon, West Riding of Yorkshire, England', 1850], [''], [',,']]) {
    assert.strictEqual(Text.check(P, text, year || 0, none), null, text);
  }
});
