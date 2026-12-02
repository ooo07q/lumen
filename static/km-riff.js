// Second round, from 聚焦 and 路徑: three ways for the map to follow a train of thought. Everything here is local.
window.KM_V = [];
(() => {
  const put = (a, x) => a.map(p => Object.assign(p, { x, o: 1 }));
  // a column of names between two heights, centred; what does not fit is left out
  function col(k, list, x, y0, y1, gap = 12) {
    let hs = list.map(p => k.measure(p)[1]), n = list.length; const tot = () => hs.slice(0, n).reduce((a, b) => a + b + gap, -gap);
    while (n && tot() > y1 - y0) n--;
    let y = (y0 + y1) / 2 - tot() / 2; const out = put(list.slice(0, n), x); out.forEach((p, i) => { p.y = y + hs[i] / 2; y += hs[i] + gap; }); return out;
  }
  const edges = k => [-k.H / 2 + 12, k.H / 2 - (k.narrow ? 100 : 76)], page = (k, p, cls, lab) => Object.assign(k.pill({ path: p, title: k.by.get(p).title, node: k.by.get(p) }, cls), lab ? { k: lab } : {});
  const DEMO = !!window.__demo, top = k => k.hits.find(h => h.node), side = k => k.W >= 820;
  const sx = (k, n = 0) => k.box.w / 2 + Math.min(150, (k.W / 2 - k.box.w / 2) / 2) + n * 220;
  function dist(k, a) { const d = new Map([[a, 0]]), from = new Map(), Q = [a]; for (let i = 0; i < Q.length; i++) for (const y of (k.by.get(Q[i]) || { n: [] }).n) if (!d.has(y) && k.by.has(y)) { d.set(y, d.get(Q[i]) + 1); from.set(y, Q[i]); Q.push(y); } return { d, from }; }
  const back = (f, a, b) => { const o = [b]; while (b !== a && f.has(b)) o.unshift(b = f.get(b)); return o; };
  // above and below the card, for a narrow pane
  function stack(k, up, down) { const [a, b] = edges(k), h = k.box.h / 2, cy = Math.min(0, b - h - 130); const U = col(k, up, 0, a, cy - h - 82, 8), w = Math.min(105, k.W / 4); return { cy, U, D: down.length ? col(k, down.filter((_, i) => !(i % 2)), -w, cy + h + 10, b, 8).concat(col(k, down.filter((_, i) => i % 2), w, cy + h + 10, b, 8)) : [] }; }

  // ---- 思路: the way you came, kept as a thread; going back and turning off makes a branch
  let T = null; const save = () => { try { sessionStorage.setItem("km.trail", JSON.stringify(T)); } catch (e) {} };
  function trail(k) {
    if (!T) { try { T = JSON.parse(sessionStorage.getItem("km.trail")); } catch (e) {} if (!T || !T.up) T = { up: {}, at: null }; for (const p of Object.keys(T.up)) if (!k.by.has(p)) T = { up: {}, at: null }; }
    const c = (k.real || k.cur).path; if (T.at !== c) { if (!(c in T.up)) T.up[c] = T.at; T.at = c; save(); }
    return T;
  }
  if (window.__demo) window.__demo.resetTrail = () => { T = null; try { sessionStorage.removeItem("km.trail"); } catch (e) {} };   // comparison demo only
  const clear = k => { T = { up: {}, at: null }; trail(k); save(); };
  const chainOf = p => { const o = []; for (let x = p, i = 0; x && i < 60; x = T.up[x], i++) o.unshift(x); return o; };
  window.KM_H = { col, edges, page, top, trail, chainOf, clear, T: () => T };
})();
