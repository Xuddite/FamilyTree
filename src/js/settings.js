/* settings.js — every setting that can be chosen in File > Settings, with its standard value and the values allowed.
 * Used by the window and by main.js, which keeps them in settings.json. A saved value that isn't allowed is ignored.
 * The standard settings are how the program behaved before there were settings, so updating changes nothing.
 * The names used here are saved on people's computers, so keep them.
 */
(function (root) {
  'use strict';

  const YES_NO = [true, false];
  const LIST = {
    // Program
    openLast: { std: true, values: YES_NO },
    keepBackups: { std: 100, values: [10, 25, 50, 100, 250, 500] }, // for each tree file
    namesAtStart: { std: 'last', values: ['last', 'open', 'closed'] },
    typedDates: { std: 'ask', values: ['ask', 'dmy', 'mdy', 'windows'] }, // how to read 5/10/1959 when it is typed
    // General
    startWith: { std: 'home', values: ['home', 'last'] },
    startView: { std: 'last', values: ['last', 'pedigree', 'family', 'namelist', 'descendants', 'individual', 'timeline', 'relationship', 'sources'] },
    sideStart: { std: 'last', values: ['last', 'all', 'recent', 'bookmarks'] },
    capitals: { std: false, values: YES_NO },
    nicknames: { std: 'none', values: ['none', 'brackets', 'quotes'] },
    number: { std: 'none', values: ['none', 'id', 'refn', 'fsid'] },
    dateFormat: { std: 'dmy', values: ['dmy', 'mdy', 'dmy-long', 'mdy-long', 'dmy-caps', 'mdy-caps', 'dmy-long-caps', 'mdy-long-caps'] }, // see Dates.display
    // Display
    sideList: { std: 'right', values: ['right', 'left'] },
    textSize: { std: 100, values: [80, 90, 100, 110, 125, 150, 175, 200], min: 50, max: 300 }, // per cent; anything between is kept, such as a zoom from before there were settings
  };

  const FOLDERS = ['trees', 'backup', 'pictures', 'exports', 'reports'];

  const known = (key) => Object.prototype.hasOwnProperty.call(LIST, key);
  /** Is this a value the setting can have? */
  function valid(key, value) {
    if (!known(key)) return false;
    const s = LIST[key];
    return s.values.includes(value) || (s.min !== undefined && Number.isInteger(value) && value >= s.min && value <= s.max);
  }
  /** Every setting, from what was saved: the standard value for any that is missing or not allowed */
  function tidy(saved) {
    const from = saved && typeof saved === 'object' ? saved : {};
    return Object.fromEntries(Object.keys(LIST).map(k => [k, Object.prototype.hasOwnProperty.call(from, k) && valid(k, from[k]) ? from[k] : LIST[k].std]));
  }

  const api = { LIST, FOLDERS, valid, tidy };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Settings = api; }
})(typeof window !== 'undefined' ? window : globalThis);
