/* prefs.js — the chosen settings, as the window uses them (what there is to choose is in settings.js).
 * They only decide how things are shown and read: nothing here changes the tree. */
(function (root) {
  'use strict';
  const FT = root.FT;

  const Prefs = {
    values: FT.Settings.tidy({}),
    folders: {}, // { trees: { path, found }, ... }: only those that are chosen
    windowsDates: 'dmy', // the order Windows writes dates in
    spellLanguages: [], // the languages Windows may be able to check spelling in
    edits: 0, // goes up with every change, for lists that are only drawn again when something is different

    /** At start-up. Returns something to tell the person, if their settings couldn't be read. */
    async load() {
      const r = await FT.Storage.settings();
      this.values = FT.Settings.tidy(r.values);
      this.folders = r.folders || {};
      if (r.windowsDates) this.windowsDates = r.windowsDates;
      this.spellLanguages = r.spellLanguages || [];
      this.apply();
      return r.problem || '';
    },

    /** Change a setting. Returns what went wrong, or ''. (If it couldn't be saved, it still counts until the program closes.) */
    async set(key, value) {
      if (!FT.Settings.valid(key, value)) return 'Invalid value for this setting.';
      this.values[key] = value;
      this.apply();
      return (await FT.Storage.setSetting(key, value)) || '';
    },

    apply() {
      const v = this.values;
      this.edits++;
      FT.Dates.setFormat(v.dateFormat);
      FT.Dates.setTyped(v.typedDates === 'windows' ? this.windowsDates : v.typedDates);
      FT.Look.theme(v.theme, v.contrast);
      FT.Look.chart(v.chartColor);
      document.body.classList.toggle('side-left', v.sideList === 'left');
    },
  };

  FT.Prefs = Prefs;
})(window);
