/* Finding places without the internet (src/places.js): how a name is read, with made-up places, and then the list that comes with the program. */
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Places, PlaceList, KIND, fold, bare, km, toBytes, packNumbers, unpackNumbers } = require('../src/places.js');
const Old = require('../src/oldplaces.js');

test('names are compared without capitals, accents and punctuation', () => {
  assert.deepStrictEqual(['St. Mary’s-le-Bow', "SAINT MARY'S LE BOW", 'Łódź', 'Ærøskøbing', 'Hove & Sons', '  '].map(fold), ['saint marys le bow', 'saint marys le bow', 'lodz', 'aeroskobing', 'hove and sons', '']);
  assert.deepStrictEqual(['Northshire County', 'County of Northshire', 'Co. Northshire', 'City and Borough of Northshire', 'Northshire', 'County'].map(x => bare(fold(x))), [...Array(5).fill('northshire'), 'county']);
  assert.ok(Math.abs(km({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 }) - 111.2) < 0.1); // either side of the date line
});

test('numbers are the same after packing', () => {
  const list = [0, 5, -5, 90000, -90000, 180000, -180000, -180000, 63, 64, -64, -65];
  assert.deepStrictEqual([...unpackNumbers(packNumbers(list), list.length)], list);
});

// ---------- a made-up world ----------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-places-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const p = (names, lat, lon, region, kind = 's', size = 0) => ({ names: [].concat(names), lat, lon, region, kind, size });
const fictland = [
  p('Fictland', 50, 0, 'FC', 'n'), p(['Northshire', 'Nordland'], 52, 0, 'FC.N', '1'), p('Westmark', 48, -4, 'FC.W', '1'), p('Tansy County', 52.1, 0.1, 'FC.N.1', '2'),
  p(['Elmsworth', 'Elmswerth'], 52.1, 0.1, 'FC.N.1', 's', 90), p('Port Sable', 48.2, -4.2, 'FC.W', 's', 120), p('Saltmere', 52.5, 0.5, 'FC.N', 's', 40), p('Saltmere', 47.5, -4.5, 'FC.W', 's', 70),
  p('Port Sable', 48.3, -4.2, 'FC.W', 'x', 0), p('Newton', 52.0, 0.3, 'FC.N', 's', 10), p('Newton', 52.4, 0.8, 'FC.N', 's', 30), p('Newton', 52.401, 0.801, 'FC.N', 'd', 30), p('Old Tansy', 52.2, 0.2, 'FC.N', 'h'),
  p('Saint Agnes', 52.11, 0.11, 'FC.N', 'c'), p('Saint Agnes', 48.2, -4.2, 'FC.W', 'c'), p('Lower Dripping', 52.12, 0.12, 'FC.N', 'd'),
];
const names = { FC: '', 'FC.N': 'Northshire', 'FC.W': 'Westmark', 'FC.N.1': 'Tansy County' }, put = (name, buf) => fs.writeFileSync(path.join(dir, name + '.bin'), zlib.brotliCompressSync(buf));
put('FC', toBytes(fictland, c => names[c]));
put('towns', toBytes(fictland.filter(x => x.size > 50), c => names[c]));
put('world', Buffer.from(JSON.stringify({ countries: [['FC', 'Fictland', 50, 0, ['Fictlandia']]], states: [['FC.N', 'Northshire', 52, 0, ['Nordland']], ['FC.W', 'Westmark', 48, -4, []]] })));
const made = new Places(dir);
/** What was found, in short: "exact Elmsworth 52.1" */
const short = (places, text) => { const r = places.find(text); return r.sure + (r.at ? ' ' + r.at.name + ' ' + r.at.lat : '') + (r.others.length ? ' +' + r.others.length : ''); };

test('a list has the same places after packing', () => {
  const list = new PlaceList(toBytes(fictland, c => names[c]));
  assert.strictEqual(list.count, fictland.length);
  const all = Array.from({ length: list.count }, (_, i) => list.place(i));
  for (const x of fictland) assert.ok(all.some(y => y.name === x.names[0] && y.lat === x.lat && y.lon === x.lon && y.kind === x.kind && y.region === x.region && y.size === x.size), x.names[0]);
  assert.deepStrictEqual(all.find(x => x.name === 'Elmsworth').areas, ['Tansy County', 'Northshire']);
});

test('a place is found, and the answer says how sure it is', () => {
  for (const [text, want] of [
    ['Elmsworth, Northshire, Fictland', 'exact Elmsworth 52.1'],
    ['  elmsworth ,Tansy,, NORTHSHIRE, Fictlandia', 'exact Elmsworth 52.1'],
    ['Elmswerth, Fictland', 'exact Elmsworth 52.1'], // another name for it
    ['Elmsworth, Nordland', 'exact Elmsworth 52.1'], // no country, but the province says which
    ['Elmsworth', 'check Elmsworth 52.1'], // nothing says which country
    ['Old Tansy, Northshire, Fictland', 'exact Old Tansy 52.2'],
    ['Saltmere, Westmark, Fictland', 'exact Saltmere 47.5'],
    ['Saltmere, Fictland', 'choose Saltmere 47.5 +1'], // the larger one first
    ['Port Sable, Fictland', 'exact Port Sable 48.2'], // a large town, and a part of it with the same name 11 km away
    ['Newton, Northshire, Fictland', 'choose Newton 52.4 +1'], // a district with the same name is not a third
    ['Port Sable, Northshire, Fictland', 'near Northshire 52 +1'], // the only one is far away, in another province: offered, but not taken
    ['The Old Mill, Elmsworth, Northshire, Fictland', 'in Elmsworth 52.1'],
    ['Newton, Lower Dripping, Northshire, Fictland', 'exact Newton 52'], // only one is near the parish written after it
    ['St. Agnes, Elmsworth, Northshire, Fictland', 'check Saint Agnes 52.11'], // many churches share a name, so never certain
    ['Nowhere, Tansy County, Northshire, Fictland', 'near Tansy County 52.1'],
    ['Nowhere, Fictland', 'near Fictland 50'],
    ['Tansy, Northshire, Fictland', 'area Tansy County 52.1'],
    ['Northshire, Fictland', 'area Northshire 52'],
    ['Fictland', 'area Fictland 50'],
    ['Nowhere, Neverland', 'none'], ['', 'none'], [' , ', 'none'], ['|', 'none'],
  ]) assert.strictEqual(short(made, text), want, text);
  assert.deepStrictEqual(made.find('Elmsworth, Fictland').at, { name: 'Elmsworth', kind: 's', lat: 52.1, lon: 0.1, country: 'FC', areas: ['Tansy County', 'Northshire'] });
  assert.strictEqual(made.find('The Old Mill, Elmsworth, Fictland').part, 1);
  assert.strictEqual(made.list('../FC'), null); // never a file outside the folder
});

// ---------- the list that comes with the program ----------
const REAL = path.join(__dirname, '../src/data/places'), world = new Places(REAL);

test('places all over the world are found where they are', () => {
  for (const [text, lat, lon, sure = 'exact'] of [
    ['Haworth, Yorkshire, England', 53.83, -1.95], ['Portmeirion, Merionethshire, Wales', 52.91, -4.1], ['Tobermory, Argyll, Scotland, United Kingdom', 56.62, -6.07],
    ['Kitchener, Waterloo, Ontario, Canada', 43.45, -80.49], ['Peggys Cove, Nova Scotia', 44.49, -63.92], ['Deadwood, Lawrence County, South Dakota, USA', 44.38, -103.73],
    ['Coober Pedy, South Australia', -29.01, 134.75], ['Hallstatt, Austria', 47.56, 13.65], ['Giethoorn, Overijssel, Netherlands', 52.74, 6.08], ['Reykjavík, Iceland', 64.14, -21.9],
    ['Tasmania, Australia', -42, 147, 'area'], ['California, United States', 37.3, -119.8, 'area'], ['St Patrick\'s Cathedral, New York, USA', 40.71, -74.01, 'check'], ['Nowhere at all, Tasmania, Australia', -42, 147, 'near'],
    ['Wells, Norfolk, England', 52.95, 0.85, 'check'], ['New York, USA', 40.71, -74.01, 'choose'], ['Atlanta, Georgia', 33.75, -84.39], ['Tbilisi, Georgia', 41.69, 44.83], ['Ripon, Yorkshire', 54.14, -1.52], ['Ushuaia, Argentina', -54.8, -68.3], ['Timbuktu, Mali', 16.77, -3.01, 'choose'], ['Tristan da Cunha', -37.1, -12.28, null], ['Bombay, Maharashtra, India', 19.07, 72.88, null], ['Skibbereen, County Cork, Ireland', 51.55, -9.27],
  ]) {
    const r = world.find(text);
    assert.ok(r.at && km(r.at, { lat, lon }) < (r.sure === 'area' || r.sure === 'near' ? 150 : 15), text + ': ' + JSON.stringify(r.at));
    if (sure) assert.strictEqual(r.sure, sure, text);
  }
});

test('old counties, countries and names lead to where they were', () => {
  for (const [text, country, area] of [
    ['Wigan, Lancashire, England', 'GB', 'Borough of Wigan'], ['Clonmel, County Tipperary, Ireland, United Kingdom', 'IE'], ['Birr, King\'s County, Ireland', 'IE'], ['Karachi, British India', 'PK'], ['Lviv, Galicia, Austria-Hungary', 'UA'],
    ['Fort William, Ontario, Canada', 'CA', 'Ontario'], ['Berlin, Ontario, Canada', 'CA', 'Ontario'], ['Kingston, Upper Canada', 'CA', 'Ontario'], ['Berlin, Prussia', 'DE'],
  ]) {
    const r = world.find(text);
    assert.ok(['exact', 'choose', 'check'].includes(r.sure) && r.at.country === country && (!area || r.at.areas.includes(area)), text + ': ' + JSON.stringify([r.sure, r.at]));
  }
});

test('a hamlet with the name of a city is not taken for it', () => {
  for (const [text, lat, lon, sure] of [
    ['München, Bayern, Deutschland', 48.14, 11.58, 'choose'], ['Milano, Italy', 45.46, 9.19, 'choose'], ['Frankfurt, Germany', 50.12, 8.68, 'choose'], ['Roma, Italy', 41.89, 12.51, 'choose'], ['Newcastle, England', 54.97, -1.61, 'choose'],
    ['New York, New York, USA', 40.71, -74.01, 'exact'], ['New York, New York County, New York, USA', 40.71, -74.01, 'exact'], ['Manhattan, New York, USA', 40.78, -73.97, 'exact'], ['San Juan, Puerto Rico, USA', 18.47, -66.11, 'exact'],
    ['Cuques, France', 43.35, 5.46, 'choose'], // a small place close to a larger one that is also called this: both are offered
    ['Heidelberg, Baden, Germany', 49.41, 8.69, 'choose'], ['Karlsruhe, Baden, Germany', 49.01, 8.4, 'exact'], ['Stettin, Pommern, Germany', 53.43, 14.55, 'check'], ['Franklin, Ohio, USA', 39.56, -84.3, 'choose'], ['Baden, Austria', 48.01, 16.23, 'exact'], ['Baden, Switzerland', 47.47, 8.31, 'exact'],
  ]) {
    const r = world.find(text);
    assert.ok(r.at && km(r.at, { lat, lon }) < 15, text + ': ' + JSON.stringify(r.at));
    assert.strictEqual(r.sure, sure, text);
  }
});

test('Ireland is all of the island, and countries that were larger are looked through too', () => {
  for (const [text, lat, lon, sure] of [
    ['Belfast, Antrim, Ireland', 54.6, -5.93, 'exact'], ['Bangor, County Down, Ireland', 54.65, -5.67, 'exact'], ['Strabane, Tyrone, Ireland', 54.83, -7.46, 'exact'], ['Omagh, Ulster, Ireland', 54.6, -7.3, 'exact'], ['Newry, Ireland', 54.18, -6.34, 'choose'], ['Cork, Ireland', 51.9, -8.47, 'exact'],
    ['Kiev, Russia', 50.45, 30.52, 'choose'], ['Minsk, Minsk, Russia', 53.9, 27.57, 'choose'], ['Vilna, Russia', 54.69, 25.28, 'check'], ['Odessa, Kherson, Russia', 46.48, 30.73, 'check'], ['Danzig, Germany', 54.35, 18.65, 'check'], ['St Mary, Kiev, Russia', 50.45, 30.52, 'in'],
    ['Perm, Russia', 58.01, 56.25, 'choose'], ['Dresden, Germany', 51.05, 13.74, 'exact'], ['Nowhere at all, Russia', 60, 100, 'near'],
  ]) {
    const r = world.find(text);
    assert.ok(r.at && km(r.at, { lat, lon }) < (r.sure === 'near' ? 400 : 15), text + ': ' + JSON.stringify(r.at));
    assert.strictEqual(r.sure, sure, text);
  }
  assert.strictEqual(world.find('Ireland').sure, 'area');
});

test('everything the old names point to is in the list', () => {
  for (const codes of [...Object.keys(Old.LARGER), ...Object.values(Old.LARGER).flat(), ...Object.values(Old.TERRITORIES).flat()]) assert.ok(world.countries.has(codes) || world.states.has(codes), codes);
  for (const [cc, all] of Object.entries(Old.REGIONS)) for (const n of Object.values(all).flat()) assert.ok(world.list(cc).regions.some(r => r.known.has(n)), n);
  for (const [town, counties] of Object.entries(Old.MAIN)) for (const c of counties) { const r = world.find(town + ', ' + c + ', United Kingdom'); assert.ok(Old.COUNTIES.GB[c] && r.at && ['exact', 'choose'].includes(r.sure), town + ', ' + c + ': ' + r.sure); }
  for (const codes of [...Object.values(Old.COUNTRIES), ...Object.values(Old.ALSO)].flat()) assert.ok(world.countries.has(codes) || world.states.has(codes), codes);
  for (const [cc, counties] of Object.entries(Old.COUNTIES)) {
    const known = new Set(world.list(cc).regions.flatMap(r => [...r.known]));
    for (const [county, now] of Object.entries(counties)) for (const n of now) assert.ok(known.has(n), county + ': ' + n);
  }
  for (const [code, towns] of Object.entries(Old.RENAMED)) for (const now of Object.values(towns)) assert.ok(world.list(code.slice(0, 2)).named(now).first.length, now);
});

test('the files with the places are whole', () => {
  const files = fs.readdirSync(REAL);
  assert.ok(files.length > 240);
  for (const name of ['CA', 'GB', 'IE', 'towns']) {
    const list = world.list(name);
    assert.ok(list.count > 10000, name);
    for (let i = 0; i < list.count; i += 97) { const x = list.place(i); assert.ok(x.name && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180 && KIND[x.kind], name + ' ' + i); }
  }
});

test('a place written out in full is found again, wherever it is', () => {
  let checked = 0;
  for (const cc of ['CA', 'IE', 'FR', 'NO', 'PL', 'GR', 'JM', 'KE', 'NZ', 'PE', 'JP']) {
    const list = world.list(cc);
    for (let i = 50; i < list.count; i += Math.ceil(list.count / 40)) {
      const x = list.place(i);
      if (!'sx'.includes(x.kind)) continue;
      const text = [x.name, ...x.areas, world.countries.get(cc).name].join(', '), r = world.find(text);
      assert.ok(['exact', 'choose', 'check'].includes(r.sure) && [r.at, ...r.others].some(y => km(x, y) < 5), text + ': ' + JSON.stringify([r.sure, r.at]));
      checked++;
    }
  }
  assert.ok(checked > 150, String(checked));
});
