// Third round, from 思路: one straight time line, from where you began down to the page you are after, that also leads you on.
(() => {
  const H = window.KM_H, TT = window.T, L = window.KL, { col, edges, page, top, trail, chainOf, clear } = H, DEMO = !!window.__demo; let older = 0, lastAt = null;
  const N = (k, p) => k.by.get(p).n.filter(x => k.by.has(x)), short = (s, n) => { s = (s || "").split(/[;；：]|:(?!\/\/)|。|\. | — /)[0]; return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const say = (id, label, p) => ({ id, label, cls: "say", path: p, o: 1 });
  // a note beside a page takes the room there is up to the window's edge (2026-12-03 「補充文字隨著視窗大小自適應」): 160–440px wide, two lines of text
  // the text grows and shrinks with the window as well (km.css, .km-n.say: 11–13px), so the two-line budget follows its size
  const sayPx = () => Math.max(11, Math.min(13, innerWidth * .0055 + 5));
  const fitW = (k, x0) => Math.round(Math.max(120, Math.min(440, k.W / 2 - 24 - x0))), budget = w => Math.round(w / (sayPx() * .55) * 2);
  const clip = (s, u) => { s = s || ""; let w = 0, i = 0; for (; i < s.length; i++) { w += /[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(s[i]) ? 2 : 1; if (w > u) break; } return i < s.length ? s.slice(0, Math.max(1, i - 1)).trimEnd() + "…" : s; };   // a wide (CJK) letter counts as two
  // the line itself: the pages you came through, the real pages in between (dashed), the card at its end
  // how (2026-12-08, the user: the helper text shows however small the map is): how.notes(q, next) gives a page its note, set under it,
  // the line running through the note to the next page (a narrow map); how.row: the line runs left of the card instead of above it (a short strip)
  function spine(k, below, pad = 26, how) {
    // typed on the home screen: you stand on no page, so there is no 你在這裡 and nothing is added to the thread (the home button ended it)
    const fromHome = k.home && k.typing; if (!fromHome) trail(k);
    const T = H.T() || { up: {} }, rc = k.real || k.cur, rd = k.typing && k.reading() && k.shown && k.by.has(k.shown.path), h = k.typing && !rd && top(k), c = h ? h.node : rd ? k.by.get(k.shown.path) : k.cur,   /* reading keeps a real page only: the card that said 沒有找到 gives way to the results (2026-12-13: zebra showed the page from before typing) */   // while the pointer reads the card, the card stays the one shown, not the page you stood on before typing (2026-12-12, the user: 康德 then 搜尋全部 turned into Open-Source AI Models)
     ghost = !fromHome && c.path !== rc.path, known = c.path in T.up, [a, b] = edges(k);
    if (lastAt !== c.path) { lastAt = c.path; older = 0; }
    const way = fromHome ? [] : chainOf(known ? c.path : rc.path).filter(p => p !== c.path), from = way[way.length - 1], road = from ? k.way(from, c.path) : null, mid = road ? road.slice(1, -1).filter(p => !way.includes(p)) : [];
    const seen = new Set(way.concat(c.path)), items = way.map(p => page(k, p, p === rc.path && ghost ? "step now" : "quiet been", p === rc.path && ghost ? TT("你在這裡") : ""));   // 圈點 (2026-12-11): a page you went to is grey with a filled circle (km.css .been); lifted is for the page suggested next
    mid.slice(0, 4).forEach(p => items.push(page(k, p, "via", TT("經過"))));
    // below: the room the next step needs from the card's bottom edge to the map's (km-relate.js measures it). The card stands exactly at the map's middle
    // whenever that room is there, in every layout (2026-12-12, the user: 「中間的字卡再置中一點」, then 「窄視窗和上下並排也要正好置中」); else it rises, never past the top.
    // The walked path takes what is left above and folds into 「前面還有 N 頁」; it no longer pushes the card down onto the next step (the card shrinks instead: km.js fit)
    const row = !!(how && how.row), bh = k.box.h / 2, cy = row ? Math.max(a + bh, Math.min(b - bh, (a + b) / 2)) : Math.max(a + bh, Math.min(0, k.H / 2 - below - bh)), tp = cy - bh, lines = [], pills = [], shown = [], notes = new Map();
    // its rows a little closer than the pad (gap .7 of pad, 2026-12-12)
    const gap = Math.round(pad * .7);
    let y = tp - pad, x = -k.box.w / 2 - pad, list = older ? items.slice(0, items.length - older) : items, i = list.length - 1;
    const nx = j => list[j + 1] ? list[j + 1].path : c.path, noteOf = (q, j) => how && how.notes ? how.notes(q, nx(j)) : null;
    if (row) for (; i >= 0; i--) { const q = list[i], [w, m] = k.measure(q); let n = noteOf(q, i), nw = 0, nh = 0; if (n) { [nw, nh] = k.measure(n); if (cy + m / 2 + 6 + nh > b + 4) n = null; }
      const ww = Math.max(w, n ? nw : 0); if (x - ww < -k.W / 2 + 12 + (i && shown.length ? 110 : 0)) break; q.x = x - ww / 2; q.y = cy; q.o = 1; if (n) { n.x = q.x; n.y = cy + m / 2 + 6 + nh / 2; notes.set(q.id, n); } x -= ww + pad; shown.unshift(q); }
    else for (; i >= 0; i--) { const q = list[i], m = k.measure(q)[1], lim = a + (i ? 40 : 0); let n = noteOf(q, i), nh = n ? k.measure(n)[1] + 8 : 0; if (n && y - m - nh < lim) { n = null; nh = 0; } if (y - m < lim) break;
      if (n) { n.x = 0; n.y = y - (nh - 8) / 2; notes.set(q.id, n); } q.x = 0; q.y = y - nh - m / 2; q.o = 1; y -= m + nh + gap; shown.unshift(q); }
    const end = p => { if (row) { const w = k.measure(p)[0]; if (x - w < -k.W / 2 + 8) return; p.x = x - w / 2; p.y = cy; p.o = 1; } pills.push(p); };   // in a strip the older pages wait at the left end of the line, while there is room
    if (i >= 0 && shown.length) end(({ id: "t-old", label: (i ? L("前面還有 {0} 個頁面", i + 1) : TT("前面還有 1 個頁面")), cls: "ai", x: 0, y: Math.max(a + 15, y - 15), o: 1, fn: () => { older += Math.max(1, shown.length - 1); } }));
    else if (older) end(({ id: "t-new", label: TT("回到最近"), cls: "ai", x: k.W > 700 ? -230 : 0, y: a + 15, o: k.W > 700 ? 1 : 0, fn: () => { older = 0; } }));
    shown.forEach((q, j) => { const n = shown[j + 1], kind = (n || q).cls.startsWith("via") || (ghost && !n) ? "via" : "way", t = !row && notes.get(q.id); if (t) lines.push([q.id, t.id, kind], [t.id, n ? n.id : "core", kind]); else lines.push([q.id, n ? n.id : "core", kind]); }); pills.push(...shown, ...notes.values());
    // where you once turned another way
    // a branch has its own id (2026-12-04): with the page's path as id, the same page in another list took its place and the line crossed the map
    if (k.W >= 820 && !row) { let yy = a; shown.filter(q => !q.cls.startsWith("via")).forEach(q => { const o = Object.keys(T.up).filter(x => T.up[x] === q.path && !seen.has(x)); if (!o.length) return; const t = Object.assign(page(k, o[0], "", o.length > 1 ? L("另外 {0} 個頁面", o.length) : TT("另一個頁面")), { id: "br:" + o[0] }), m = k.measure(t)[1]; t.x = DEMO ? -320 : -240; t.y = Math.max(yy + m / 2, q.y); if (t.y + m / 2 > tp - 80 && t.y > q.y) return; t.o = .7; yy = t.y + m / 2 + 8; pills.push(t); lines.push([q.id, t.id]); }); }
    // 重新開始 was removed 2026-12-04 (the user's choice): the home button ends the thread now (KM_H.reset)
    k.path = way.length ? way.concat(c.path).map(p => k.by.get(p).title) : null;
    const note = k.typing && !h ? "" : ghost ? (known ? TT("你剛才看過這個頁面。") : !road ? TT("還沒有連結連到這個頁面。") : mid.length ? (mid.length === 1 ? L("從「{0}」經過 1 個頁面到這裡。", rc.title) : L("從「{0}」經過 {1} 個頁面到這裡。", rc.title, mid.length)) : L("和「{0}」有直接的連結。", rc.title)) : way.length ? L("你看過了 {0} 個頁面。", way.length + 1) : TT("輸入一個名稱，或點擊下面的頁面，時間線從這裡開始。");
    return { c, way, seen, shown, pills, lines, cy, tp, bt: cy + bh, a, b, note, mid, L() { return { core: c, cx: 0, cy, pills, lines, note, mid: !DEMO }; } };   // mid: this layout means the card to stand at the middle (km.js fit)
  }
  // what could come next, and why: from the links alone, or what Jev found while you type
  function ideas(k, s0) {
    const s = { ...s0, seen: new Set([...s0.seen, ...s0.mid]) };   // what is on the line already is not offered again
    const joint = p => s.way.filter(w => k.by.get(w).n.includes(p)).length, ground = new Set(s.way.concat(s.c.path).flatMap(p => N(k, p)));
    const nb = N(k, s.c.path).filter(p => !s.seen.has(p)), typed = k.typing ? k.hits.filter(h => h.path !== s.c.path && !s.seen.has(h.path)) : [], have = new Set(typed.map(h => h.path));
    const on = nb.filter(p => !have.has(p)).sort((p, q) => joint(q) - joint(p) || k.by.get(q).links - k.by.get(p).links), fresh = p => N(k, p).filter(x => !ground.has(x)).length;
    const off = nb.filter(p => !have.has(p) && joint(p) === 0).sort((p, q) => fresh(q) - fresh(p)), left = s.way.slice(0, -1).concat(s.way.slice(-1)).reverse().flatMap(w => N(k, w)).filter((p, i, A) => A.indexOf(p) === i && !s.seen.has(p) && !nb.includes(p) && !have.has(p));
    return { joint, typed, on, off, left, why: p => joint(p) ? (joint(p) === 1 ? TT("也和你看過的 1 個頁面有連結") : L("也和你看過的 {0} 個頁面有連結", joint(p))) : TT("和這個頁面有連結") };
  }
  const hit = (k, h, lab, cls) => { const p = k.pill(h, cls); if (lab) p.k = lab; return p; };

  window.KM_T = { spine, ideas, hit, say, short, fitW, budget, clip };
})();
