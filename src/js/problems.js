/* problems.js — dates that can't be right, unlikely ages, and missing details (Tools > Find problems).
 * It only reports: nothing here changes the tree.
 * A date that isn't exact counts as a problem only if no day it could be fits: "about 1850" may be 5 years out either way,
 * and "1850" is any day of that year. What only fits a birth isn't asked of step, adoptive and foster parents.
 *
 * A problem is { check, id, key, text, about, fam }: check: which one; id: the person; key: what "Ignore" remembers it by;
 * about: the others it concerns, as [{ label, id }]; fam: the family with the marriage in question, if there is one. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;

  /** Every check, in the order they are listed. key: its setting; limits: words and the settings between them. */
  const age = (who) => ['under', who + 'AgeMin', 'or over', who + 'AgeMax'];
  const CHECKS = [
    { key: 'checkOrder', label: 'Events in an impossible order' },
    { key: 'checkBeforeParent', label: 'Born before a parent' },
    { key: 'checkAfterMother', label: 'Born after mother\'s death' },
    { key: 'checkAfterFather', label: 'Born after father\'s death', limits: ['more than', 'afterFatherMonths', 'months'] },
    { key: 'checkBeforeMarriage', label: 'Born before parents\' marriage' },
    { key: 'checkMotherAge', label: 'Mother\'s age at birth', limits: age('mother') },
    { key: 'checkFatherAge', label: 'Father\'s age at birth', limits: age('father') },
    { key: 'checkMarriageAge', label: 'Age at marriage', limits: age('marriage') },
    { key: 'checkDeathAge', label: 'Age at death', limits: ['deathAge', 'or over'] },
    { key: 'checkBurial', label: 'Buried too long after death', limits: ['more than', 'burialDays', 'days'] },
    { key: 'checkShortYear', label: 'Year with one or two digits' },
    { key: 'checkFuture', label: 'Date in the future' },
    { key: 'checkSex', label: 'No sex entered' },
    { key: 'checkGiven', label: 'Missing given name' },
    { key: 'checkSurname', label: 'Missing surname' },
    { key: 'checkOtherGiven', label: 'Missing given name in other names' },
    { key: 'checkOtherSurname', label: 'Missing surname in other names' },
  ];

  // Things only a living person does. Others may be dated later: a will when it was proved, a title given afterwards.
  const IN_LIFE = new Set(['CHR', 'BAPM', 'BARM', 'BASM', 'BLES', 'CHRA', 'FCOM', 'CONF', 'ORDN', 'CENS', 'RESI', 'OCCU', 'EDUC', 'GRAD', 'EMIG', 'IMMI', 'NATU', 'MILI', 'RETI',
    'MARR', 'ENGA', 'MARB', 'MARL', 'MARC', 'MARS', 'DIV', 'DIVF', 'ANUL', 'SEP']);
  const OF_A_COUPLE = new Set(['RESI', 'CENS']); // on a family, these may go on after one of them has died
  const BEFORE_WEDDING = ['ENGA', 'MARB', 'MARL'], AFTER_WEDDING = ['DIV', 'DIVF', 'ANUL', 'SEP'];
  const blank = (name) => !/[\p{L}\p{N}]/u.test(name || ''); // "?" and "-" aren't names

  /** Ages from one [first, last] day to another: [least, most] */
  const ages = (from, to) => [Dates.wholeYears(from[1], to[0]), Dates.wholeYears(from[0], to[1])];
  function ageText([least, most]) {
    const low = Math.max(0, least);
    return low === most ? String(low) : !isFinite(most) ? 'at least ' + low : !isFinite(least) || low === 0 ? 'at most ' + most : low + ' to ' + most;
  }
  const say = (e, days) => `${M.eventLabel(e)} (${Dates.display(e.date)})${days || ''}`;
  const lower = (e) => { const s = say(e); return s[0].toLowerCase() + s.slice(1); };

  /** Looks for problems in a tree, as it is now. options: the settings, by the names in settings.js. */
  function finder(t, options) {
    const lives = new Map(), today = Dates.possible(Dates.today())[1];
    const dated = (events) => events.filter(M.happened).map(e => ({ e, days: Dates.possible(e.date) })).filter(x => x.days);
    /** When someone was born and died, as { e, days }, or null if there is nothing to go by */
    function life(p) {
      if (lives.has(p.id)) return lives.get(p.id);
      const events = dated(p.events), first = (...types) => events.find(x => types.includes(x.e.type)) || null;
      let birth = first('BIRT'), death = first('DEAT');
      if (!birth) { const c = first('CHR', 'BAPM'); if (c) birth = { e: c.e, days: [-Infinity, c.days[1]] }; } // born at any time before it
      if (!death) { const b = first('BURI', 'CREM'); if (b) death = { e: b.e, days: [b.days[0] - 366, b.days[1]] }; } // and buried within a year
      const r = { events, birth, death };
      lives.set(p.id, r);
      return r;
    }

    function person(id) {
      const p = t.person(id), out = new Map();
      if (!p) return [];
      const { events, birth, death } = life(p);
      const add = (check, what, text, about, fam) => {
        const key = [check, p.uid || p.id, what].filter(Boolean).join('|');
        if (options[check] && !out.has(key)) out.set(key, { check, id, key, text, about: about || [], fam: fam || null });
      };
      const families = t.spouseFamilies(id).map(sf => ({ sf, events: dated(sf.family.events) }));
      const spouse = (sf) => (sf.spouse ? [{ label: t.spouseLabel(sf.spouse), id: sf.spouse.id }] : []);

      // ---- the order of events
      const wrong = (x, word, other, about, fam) => add('checkOrder', [x.e.type, x.e.date, word, other.e.type, fam && fam.uid].filter(Boolean).join(' '), `${say(x.e)} is ${word} ${lower(other.e)}`, about, fam && fam.id);
      const inOrder = (x, about, fam) => {
        if (birth && x.e.type !== 'BIRT' && x.days[1] < birth.days[0]) wrong(x, 'before', birth, about, fam);
        if (death && x.e !== death.e && x.days[0] > death.days[1] && IN_LIFE.has(x.e.type) && !(fam && OF_A_COUPLE.has(x.e.type))) wrong(x, 'after', death, about, fam);
      };
      for (const x of events) {
        inOrder(x);
        if (['BURI', 'CREM'].includes(x.e.type) && death && death.e.type === 'DEAT') {
          if (x.days[1] < death.days[0]) wrong(x, 'before', death);
          const wait = x.days[0] - death.days[1];
          if (wait > options.burialDays) add('checkBurial', x.e.type, `${say(x.e)} is ${isFinite(x.days[1]) && x.days[0] === x.days[1] && death.days[0] === death.days[1] ? '' : 'at least '}${wait} days after ${lower(death.e)}`);
        }
      }
      for (const { sf, events: evs } of families) {
        for (const x of evs) inOrder(x, spouse(sf), sf.family);
        const weddings = evs.filter(x => x.e.type === 'MARR'), f = sf.family;
        if (weddings.length && id === (t.person(f.husband) ? f.husband : f.wife)) { // about the couple, so said once
          const first = weddings.reduce((a, b) => (b.days[0] < a.days[0] ? b : a)), last = weddings.reduce((a, b) => (b.days[1] > a.days[1] ? b : a));
          for (const x of evs) {
            if (AFTER_WEDDING.includes(x.e.type) && x.days[1] < first.days[0]) wrong(x, 'before', first, spouse(sf), f);
            if (BEFORE_WEDDING.includes(x.e.type) && x.days[0] > last.days[1]) wrong(x, 'after', last, spouse(sf), f);
          }
        }
        // ---- age at marriage
        if (birth && !f.notMarried) for (const x of weddings) {
          const a = ages(birth.days, x.days);
          if (a[1] >= 0 && (a[1] < options.marriageAgeMin || a[0] > options.marriageAgeMax)) add('checkMarriageAge', f.uid + ' ' + x.e.date, `Age at marriage (${Dates.display(x.e.date)}) is ${ageText(a)}`, spouse(sf), f.id);
        }
      }
      if (birth && death) {
        const a = ages(birth.days, death.days);
        if (a[0] >= options.deathAge) add('checkDeathAge', '', `Age at death is ${ageText(a)}`);
      }

      // ---- later than today, whatever day it is
      const later = (evs, whose, about, fam) => { for (const x of evs) if (x.days[0] > today) add('checkFuture', whose + x.e.type + ' ' + x.e.date, `${say(x.e)} is in the future`, about, fam); };
      later(events, '');

      // ---- a year like 85, typed in a version that didn't ask which was meant
      for (const e of p.events) if (Dates.shortYear(e.date)) add('checkShortYear', e.type + ' ' + e.date, `${say(e)} is in the first century. Is the year missing its first two digits?`);
      for (const { sf, events: evs } of families) if (id === (t.person(sf.family.husband) ? sf.family.husband : sf.family.wife)) { // about the couple, so said once
        later(evs, sf.family.uid + ' ', spouse(sf), sf.fam);
        for (const e of sf.family.events) if (Dates.shortYear(e.date)) add('checkShortYear', sf.family.uid + ' ' + e.type + ' ' + e.date, `${say(e)} is in the first century. Is the year missing its first two digits?`, spouse(sf), sf.fam);
      }

      // ---- beside the parents, if they are the birth parents
      if (birth) for (const pf of t.parentFamilies(id)) {
        if (pf.pedi !== 'birth') continue;
        const weddings = dated(pf.family.events).filter(x => x.e.type === 'MARR');
        if (weddings.length && !pf.family.notMarried) {
          const first = weddings.reduce((a, b) => (b.days[0] < a.days[0] ? b : a));
          if (birth.days[1] < first.days[0]) add('checkBeforeMarriage', pf.family.uid, `${say(birth.e)} is before the parents' ${lower(first.e)}`, [pf.father, pf.mother].filter(Boolean).map(x => ({ label: t.parentLabel(x), id: x.id })), pf.fam);
        }
        for (const parent of [pf.father, pf.mother]) {
          if (!parent) continue;
          const label = t.parentLabel(parent), theirs = life(parent), about = [{ label, id: parent.id }], uid = parent.uid || parent.id, word = label.toLowerCase();
          const mother = parent.sex === 'F'; // a parent of unknown sex gets the wider limits, a father's
          if (theirs.birth) {
            const a = ages(theirs.birth.days, birth.days), [least, most] = mother ? [options.motherAgeMin, options.motherAgeMax] : [options.fatherAgeMin, options.fatherAgeMax];
            if (birth.days[1] < theirs.birth.days[0]) add('checkBeforeParent', uid, `${say(birth.e)} is before the ${word}'s ${lower(theirs.birth.e)}`, about);
            else if (a[1] >= 0 && (a[1] < least || a[0] > most)) add(mother ? 'checkMotherAge' : 'checkFatherAge', uid, `${label}'s age at ${lower(birth.e)} is ${ageText(a)}`, about);
          }
          if (theirs.death) {
            const late = birth.days[0] - theirs.death.days[1];
            if (mother ? late > 0 : late > options.afterFatherMonths * 31) add(mother ? 'checkAfterMother' : 'checkAfterFather', uid, `${say(birth.e)} is after the ${word}'s ${lower(theirs.death.e)}`, about);
          }
        }
      }

      // ---- what is missing
      if (!['M', 'F', 'X'].includes(p.sex)) add('checkSex', '', 'No sex entered');
      const main = t.primaryName(p), others = p.names.filter(n => n !== main && (n.given || n.surname));
      if (blank(main.given)) add('checkGiven', '', 'Given name is missing');
      if (blank(main.surname)) add('checkSurname', '', 'Surname is missing');
      const other = (part) => others.filter(n => blank(n[part])).map(n => `${M.NAME_TYPES[n.type] || n.type}: ${M.formatName(n)}`).join('; ');
      if (other('given')) add('checkOtherGiven', '', 'Given name is missing in ' + other('given'));
      if (other('surname')) add('checkOtherSurname', '', 'Surname is missing in ' + other('surname'));
      return [...out.values()];
    }

    /** Everything found, by kind and then by person */
    function all() {
      const found = t.personIds().flatMap(person), order = new Map(CHECKS.map((c, i) => [c.key, i]));
      return found.map((x, i) => [x, i]).sort((a, b) => order.get(a[0].check) - order.get(b[0].check) || a[1] - b[1]).map(([x]) => x);
    }
    return { person, all };
  }

  const api = { CHECKS, finder };
  if (isNode) module.exports = api;
  else root.FT.Problems = api;
})(typeof window !== 'undefined' ? window : globalThis);
