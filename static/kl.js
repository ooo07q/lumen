// A sentence with {0} {1} holes in the chosen language (what goes in the holes is never translated).
window.KL = (s, ...a) => T(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
// Which of Jev's answers are shown (best first; k is the name of its 0–1 score). From 0.8 it is sure. Fewer than 3 of those:
// filled up to 3 with the next from 0.7, then from 0.6, marked "Jev 不確定". None at all (and no name matched): the nearest one, marked too. 0.2 or less is a no, never shown.
window.jevPick = (list, k, named) => { const l = [...list].sort((a, b) => b[k] - a[k]), sure = l.filter(x => x[k] >= .8), may = l.filter(x => x[k] < .8 && x[k] >= .6).slice(0, Math.max(0, 3 - sure.length)), out = sure.concat(named || may.length || sure.length ? may : l.filter(x => x[k] > .2).slice(0, 1)); return out.map(x => x[k] >= .8 ? x : Object.assign({}, x, { unsure: true })); };
