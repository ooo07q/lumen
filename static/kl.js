// A sentence with {0} {1} holes in the chosen language (what goes in the holes is never translated).
// {0:page|pages} is a word that follows the number: the first for 1, the second otherwise (English: 1 page, 2 pages).
window.KL = (s, ...a) => T(s).replace(/\{(\d)(?::([^|{}]*)\|([^{}]*))?\}/g, (_, i, one, many) => one === undefined ? a[i] : +a[i] === 1 ? one : many);
// Which of Jev's answers are shown (best first; k is the name of its 0–1 score). From 0.8 it is sure. Fewer than 3 of those:
// filled up to 3 with the next from 0.7, then 0.6, then 0.5. None at all (and no name matched): the nearest one. 0.2 or less is a no, never shown.
// fill ({ n, floor }) asks for a longer list: every sure one, then the next down to floor until there are n (the @ list
// with nothing typed: 8, down to 0.5; 2026-12-09, the user's choice). Fewer than n above floor: only those, never one below it.
// The ones below 0.8 carry unsure: 1 (from 0.6) or 2 (below 0.6), see jevTier; no words say so (2026-12-05, the user's choice), only fainter.
window.jevPick = (list, k, named, fill) => { const l = [...list].sort((a, b) => b[k] - a[k]), sure = l.filter(x => x[k] >= .8), n = fill ? fill.n : 3, floor = fill ? fill.floor : .5,
  may = l.filter(x => x[k] < .8 && x[k] >= floor).slice(0, Math.max(0, n - sure.length)), out = sure.concat(fill || named || may.length || sure.length ? may : l.filter(x => x[k] > .2).slice(0, 1));
  return out.map(x => x[k] >= .8 ? x : Object.assign({}, x, { unsure: jevTier(x[k]) })); };
// how faint a Jev answer shows (2026-12-13, the user chose three steps): 0 at 0.8 or more (as it is), 1 from 0.6 (faint), 2 below 0.6 (fainter);
// at 0.2 or below it is not shown at all. unsure holds this number wherever a page carries it; no words say so
window.jevTier = p => p >= .8 ? 0 : p >= .6 ? 1 : 2;
