/* look.js — puts the chosen colours on the page: theme, contrast, chart background and the open tree's own colour.
 * The themes themselves are at the top of app.css. This is loaded first, and main.js puts the theme in the page's address,
 * so the window has the right colours from the start. */
(function (root) {
  'use strict';

  /** How light a colour ("#1f4e79") is, 0 to 1, as contrast is worked out for reading (WCAG) */
  function lightness(color) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  /** Black or white, whichever is easier to read on this colour */
  function inkOn(color) { const l = lightness(color); return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#000000' : '#ffffff'; }

  const page = () => root.document.documentElement;
  /** The defaults have no mark on the page: they are app.css as it is */
  function mark(name, value, std) { if (value && value !== std) page().dataset[name] = value; else delete page().dataset[name]; }

  const Look = {
    lightness, inkOn,
    theme(theme, contrast) { mark('theme', theme, 'burgundy'); mark('contrast', contrast, 'standard'); },
    /** The background of Pedigree, Family and Tree: '#rrggbb', or '' for the theme's own (app.render says when it is used) */
    chart(color) {
      for (const [k, v] of [['--chart', color], ['--chart-ink', color && inkOn(color)]]) { if (color) page().style.setProperty(k, v); else page().style.removeProperty(k); }
    },
    /** A strip along the top of the window, to tell trees apart: '#rrggbb', or '' for none */
    tree(color) {
      root.document.body.classList.toggle('tree-color', !!color);
      if (color) page().style.setProperty('--tree-color', color); else page().style.removeProperty('--tree-color');
    },
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = Look; return; }
  root.FT = root.FT || {};
  root.FT.Look = Look;
  const start = new URLSearchParams(root.location.search);
  Look.theme(start.get('theme'), start.get('contrast'));
})(typeof window !== 'undefined' ? window : globalThis);
