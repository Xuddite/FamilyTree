/* settings.js — every setting that can be chosen in File > Settings, with its standard value and the values allowed.
 * Used by the window and by main.js, which keeps them in settings.json. A saved value that isn't allowed is ignored.
 * The standard settings are how the program behaved before there were settings, so updating changes nothing.
 * The names used here are saved on people's computers, so keep them.
 */
(function (root) {
  'use strict';

  const YES_NO = [true, false];
  const COLOR = /^#[0-9a-f]{6}$/i;
  const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
  const LIST = {
    // (the order here is not that of the window)
    openLast: { std: true, values: YES_NO },
    keepBackups: { std: 100, values: [10, 25, 50, 100, 250, 500] }, // for each tree file
    namesAtStart: { std: 'last', values: ['last', 'open', 'closed'] },
    typedDates: { std: 'ask', values: ['ask', 'dmy', 'mdy', 'windows'] }, // how to read 5/10/1959 when it is typed
    spellCheck: { std: 'windows', values: ['windows', 'off'], language: true }, // 'windows' (its languages), 'off', or a language such as 'en-GB'
    countyCheck: { std: false, values: YES_NO }, // when a place is typed, and in Tools > Places (see placebox.js)
    checkDuplicates: { std: true, values: YES_NO }, // when a person is added (see newPersonDialog in tidy.js)
    units: { std: 'cm', values: ['cm', 'in'] }, // for the size of printed charts
    startWith: { std: 'home', values: ['home', 'last'] },
    startView: { std: 'last', values: ['last', 'pedigree', 'family', 'tree', 'namelist', 'descendants', 'individual', 'timeline', 'relationship', 'sources', 'map'] },
    sideStart: { std: 'last', values: ['last', 'all', 'recent', 'bookmarks'] },
    capitals: { std: false, values: YES_NO },
    nicknames: { std: 'none', values: ['none', 'brackets', 'quotes'] },
    number: { std: 'none', values: ['none', 'id', 'refn', 'fsid'] },
    dateFormat: { std: 'dmy', values: ['dmy', 'mdy', 'dmy-long', 'mdy-long', 'dmy-caps', 'mdy-caps', 'dmy-long-caps', 'mdy-long-caps'] }, // see Dates.display
    problemAlerts: { std: false, values: YES_NO },
    // Problem options: which checks are made (see problems.js), and their limits
    checkOrder: { std: true, values: YES_NO },
    checkBeforeParent: { std: true, values: YES_NO },
    checkAfterMother: { std: true, values: YES_NO },
    checkAfterFather: { std: true, values: YES_NO },
    afterFatherMonths: { std: 9, values: [], min: 0, max: 24 },
    checkBeforeMarriage: { std: true, values: YES_NO },
    checkMotherAge: { std: true, values: YES_NO },
    motherAgeMin: { std: 14, values: [], min: 0, max: 120 },
    motherAgeMax: { std: 50, values: [], min: 0, max: 120 },
    checkFatherAge: { std: true, values: YES_NO },
    fatherAgeMin: { std: 14, values: [], min: 0, max: 120 },
    fatherAgeMax: { std: 70, values: [], min: 0, max: 120 },
    checkMarriageAge: { std: true, values: YES_NO },
    marriageAgeMin: { std: 14, values: [], min: 0, max: 120 },
    marriageAgeMax: { std: 70, values: [], min: 0, max: 120 },
    checkDeathAge: { std: true, values: YES_NO },
    deathAge: { std: 100, values: [], min: 1, max: 150 },
    checkShortYear: { std: true, values: YES_NO },
    checkFuture: { std: true, values: YES_NO },
    checkBurial: { std: true, values: YES_NO },
    burialDays: { std: 30, values: [], min: 0, max: 3650 },
    checkSex: { std: true, values: YES_NO },
    checkGiven: { std: true, values: YES_NO },
    checkSurname: { std: true, values: YES_NO },
    checkOtherGiven: { std: false, values: YES_NO },
    checkOtherSurname: { std: false, values: YES_NO },
    theme: { std: 'burgundy', values: ['burgundy', 'blue', 'green', 'red', 'purple', 'silver', 'olive', 'indigo', 'slate'] }, // see app.css
    contrast: { std: 'standard', values: ['standard', 'high', 'maximum'] },
    chartColor: { std: '', values: [''], color: true }, // '#rrggbb', or '' for the theme's own
    sideList: { std: 'right', values: ['right', 'left'] },
    photosPedigree: { std: false, values: YES_NO }, // in boxes of two lines or more
    photosFamily: { std: true, values: YES_NO }, // in the details at the top
    textSize: { std: 100, values: [80, 90, 100, 110, 125, 150, 175, 200], min: 50, max: 300 }, // per cent; anything between is kept, such as a zoom from before there were settings
  };

  const FOLDERS = ['trees', 'backup', 'pictures', 'exports', 'reports'];

  const isColor = (value) => typeof value === 'string' && COLOR.test(value);
  const known = (key) => Object.prototype.hasOwnProperty.call(LIST, key);
  /** Is this a value the setting can have? */
  function valid(key, value) {
    if (!known(key)) return false;
    const s = LIST[key];
    return s.values.includes(value) || (!!s.color && isColor(value)) || (!!s.language && typeof value === 'string' && LANGUAGE.test(value)) || (s.min !== undefined && Number.isInteger(value) && value >= s.min && value <= s.max);
  }
  /** Every setting, from what was saved: the standard value for any that is missing or not allowed */
  function tidy(saved) {
    const from = saved && typeof saved === 'object' ? saved : {};
    return Object.fromEntries(Object.keys(LIST).map(k => [k, Object.prototype.hasOwnProperty.call(from, k) && valid(k, from[k]) ? from[k] : LIST[k].std]));
  }

  const api = { LIST, FOLDERS, isColor, valid, tidy };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Settings = api; }
})(typeof window !== 'undefined' ? window : globalThis);
