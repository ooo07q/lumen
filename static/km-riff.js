// Second round, from 聚焦 and 路徑: three ways for the map to follow a train of thought. Everything here is local.
window.KM_V = [];
(() => {
  const put = (a, x) => a.map(p => Object.assign(p, { x, o: 1 }));
  // a column of names between two heights, centred; what does not fit is left out. more: then the last line says how many are left out
  // ("還有 N 頁"), so nothing goes missing without a word; the window grows or shrinks, the map is drawn again and the count follows (km.js)
  // a column beside the card is as wide as the room on its side lets it be (2026-12-03 「淺色的字也要自適應視窗大小」): the names keep to one line when there is room
  const sideX = k => { const side = k.W / 2 - k.box.w / 2, w = Math.max(150, Math.min(320, side - 40)); return k.box.w / 2 + Math.min(side / 2, Math.max(150, w / 2 + 20)); };
  const roomAt = (k, x) => { const ax = Math.abs(x), r = 2 * Math.min(ax - k.box.w / 2 - 16, k.W / 2 - ax - 16); return r >= 80 ? Math.round(Math.min(340, r)) : 0; };   // under 140px too (2026-12-09): a narrower name wraps instead of running past the edge
  function col(k, list, x, y0, y1, gap = 12, top = false, more = false) {   // top: the list starts at y0 instead of standing in the middle
    // beside the card with little room (a 600px window, a short strip): a name may take the whole room between the card and the map's edge,
    // and stands inside it (2026-12-09: names started 8–40px past the left edge; 「你在這／裡」 broke in a column 118px wide with 130px there)
    const by = Math.abs(x) > k.box.w / 2, room = Math.floor(k.W / 2 - 8 - k.box.w / 2 - 12), mw0 = roomAt(k, x), mw = by && room >= 60 && (!mw0 || mw0 < 140) ? Math.max(mw0, Math.min(140, room)) : mw0;
    if (mw) list.forEach(p => { if (!p.mw && !/^say/.test(p.cls || "")) p.mw = mw; });
    let hs = list.map(p => k.measure(p)[1]), n = list.length; const sum = n => hs.slice(0, n).reduce((a, b) => a + b + gap, -gap);
    while (n && sum(n) > y1 - y0) n--;
    let tail = null; if (more && n < list.length && list.length) { tail = { id: "more:" + list[0].id, cls: "say", o: 1 }; const mh = () => (tail.label = list.length - n === 1 ? KL("還有 1 個頁面") : KL("還有 {0} 個頁面", list.length - n), k.measure(tail)[1]); while (n && sum(n) + gap + mh() > y1 - y0) n--; if (!n && mh() > y1 - y0) tail = null; else mh(); }
    const items = list.slice(0, n).concat(tail ? [tail] : []), H = hs.slice(0, n).concat(tail ? [k.measure(tail)[1]] : []), tot = H.reduce((a, b) => a + b + gap, -gap);
    let y = top ? y0 : (y0 + y1) / 2 - tot / 2; const out = put(items, x); out.forEach((p, i) => { p.y = y + H[i] / 2; y += H[i] + gap; });
    if (by && room >= 60) out.forEach(p => { const w = k.measure(p)[0] / 2, lo = x < 0 ? -k.W / 2 + 8 + w : k.box.w / 2 + 12 + w, hi = x < 0 ? -k.box.w / 2 - 12 - w : k.W / 2 - 8 - w; p.x = lo <= hi ? Math.max(lo, Math.min(hi, p.x)) : (lo + hi) / 2; });   // floor, and no room to spare: half way (2026-12-10: a name the room's width, rounded up by half a pixel, was left 18px past the left edge)
    return out;
  }
  // a short strip (a top/bottom split, the map about 180px high): the card and its notes run left to right; km.css shrinks the card at the same size (2026-12-08)
  const strip = k => k.H <= 300 && k.W >= 640;
  const edges = k => strip(k) ? [-k.H / 2 + 10, k.H / 2 - 10] : [-k.H / 2 + 12, k.H / 2 - (k.narrow ? 100 : 76)], page = (k, p, cls, lab) => Object.assign(k.pill({ path: p, title: k.by.get(p).title, node: k.by.get(p) }, cls), lab ? { k: lab } : {});
  const DEMO = !!window.__demo, top = k => k.hits.find(h => h.node), side = k => k.W >= 820;
  const sx = (k, n = 0) => k.box.w / 2 + Math.min(150, (k.W / 2 - k.box.w / 2) / 2) + n * 220;
  function dist(k, a) { const d = new Map([[a, 0]]), from = new Map(), Q = [a]; for (let i = 0; i < Q.length; i++) for (const y of (k.by.get(Q[i]) || { n: [] }).n) if (!d.has(y) && k.by.has(y)) { d.set(y, d.get(Q[i]) + 1); from.set(y, Q[i]); Q.push(y); } return { d, from }; }
  const back = (f, a, b) => { const o = [b]; while (b !== a && f.has(b)) o.unshift(b = f.get(b)); return o; };
  // above and below the card, for a narrow pane
  function stack(k, up, down) { const [a, b] = edges(k), h = k.box.h / 2, cy = Math.min(0, b - h - 130); const U = col(k, up, 0, a, cy - h - 82, 8), w = Math.min(105, k.W / 4); return { cy, U, D: down.length ? col(k, down.filter((_, i) => !(i % 2)), -w, cy + h + 10, b, 8).concat(col(k, down.filter((_, i) => i % 2), w, cy + h + 10, b, 8)) : [] }; }

  // ---- 思路: the way you came, kept as a thread (on this computer, until you press the home button: 2026-12-04, it replaced 重新開始); going back and turning off makes a branch
  let T = null; const save = () => { try { localStorage.setItem("km.trail", JSON.stringify(T)); } catch (e) {} };
  function trail(k) {
    if (!T) { try { T = JSON.parse(localStorage.getItem("km.trail")); } catch (e) {} if (!T || !T.up) T = { up: {}, at: null }; for (const p of Object.keys(T.up)) if (!k.by.has(p)) T = { up: {}, at: null }; }
    const c = (k.real || k.cur).path; if (T.skip && !T.at && c === T.skip) return T; if (!T.at && T.last && c in T.last.up) T = { up: T.last.up, at: T.last.at, tip: T.last.at }; if (T.skip && c !== T.skip) delete T.skip;
    // tip: the far end of the walk. Going back along it keeps it, so home still shows the whole walk; another page starts the new end (2026-12-09)
    if (T.at !== c) { if (!(c in T.up)) T.up[c] = T.at; T.at = c; if (!T.tip || !chainOf(T.tip).includes(c)) T.tip = c; save(); }
    return T;
  }
  if (window.__demo) window.__demo.resetTrail = () => { T = null; try { localStorage.removeItem("km.trail"); } catch (e) {} };   // comparison demo only
  const clear = k => { T = { up: {}, at: null }; trail(k); save(); };
  // the home button: the next page starts a new thread; the card you left (skip) is not its first page. The old walk is kept
  // as last: home still shows it as 接著上次, and picking a page on it takes that walk up again (2026-12-04, the user's choice)
  const reset = p => { if (!T) peek0(); const last = T && T.at ? { up: T.up, at: T.tip && T.tip in T.up ? T.tip : T.at } : T && T.last; T = { up: {}, at: null, skip: p || null, last: last || null }; save(); };
  const chainOf = p => { const o = []; for (let x = p, i = 0; x && i < 60; x = T.up[x], i++) o.unshift(x); return o; };
  const peek0 = () => { try { T = JSON.parse(localStorage.getItem("km.trail")); } catch (e) {} };
  const chainIn = (up, p) => { const o = []; for (let x = p, i = 0; x && i < 60; x = up[x], i++) o.unshift(x); return o; };
  const peek = k => { if (!T) { peek0(); if (!T || !T.up || Object.keys(T.up).some(p => !k.by.has(p))) T = null; }
    if (T && T.at) return chainOf(T.at);
    const L = T && T.last; return L && L.at && Object.keys(L.up).every(p => k.by.has(p)) ? chainIn(L.up, L.at) : []; };   // the last walk, without adding to it   // the last walk, without adding to it
  // the pages changed under the walk (km.js): a page renamed or moved is followed (to: old path → new), and a walk through a page
  // no longer there starts again, as it does when the map opens (2026-12-12; before, drawing it failed and the map stood still)
  const moved = (k, to) => { if (!T) peek0(); if (!T || !T.up) return; const f = p => p && !k.by.has(p) && k.by.has(to(p)) ? to(p) : p, re = up => { const o = {}; for (const [a, b] of Object.entries(up)) o[f(a)] = f(b); return o; };
    T.up = re(T.up); T.at = f(T.at); T.tip = f(T.tip); T.skip = f(T.skip); if (T.last && T.last.up) T.last = { up: re(T.last.up), at: f(T.last.at) };
    if (Object.keys(T.up).some(p => !k.by.has(p))) T = { up: {}, at: null, last: T.last }; save(); };
  window.KM_H = { col, edges, page, top, trail, chainOf, clear, reset, peek, sideX, roomAt, strip, moved, T: () => T };
})();
