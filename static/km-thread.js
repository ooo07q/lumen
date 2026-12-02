// Third round, from 思路: one straight time line, from where you began down to the page you are after, that also leads you on.
(() => {
  const H = window.KM_H, TT = window.T, L = window.KL, { col, edges, page, top, trail, chainOf, clear } = H, DEMO = !!window.__demo; let older = 0, lastAt = null;
  const N = (k, p) => k.by.get(p).n.filter(x => k.by.has(x)), short = (s, n) => { s = (s || "").split(/[;；:：]|。|\. | — /)[0]; return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const say = (id, label, p) => ({ id, label, cls: "say", path: p, o: 1 });
  // the line itself: the pages you came through, the real pages in between (dashed), the card at its end
  function spine(k, below, pad = 26) {
    trail(k); const T = H.T(), rc = k.real || k.cur, h = k.typing && !k.reading() && top(k), c = h ? h.node : k.cur, ghost = c.path !== rc.path, known = c.path in T.up, [a, b] = edges(k);
    if (lastAt !== c.path) { lastAt = c.path; older = 0; }
    const way = chainOf(known ? c.path : rc.path).filter(p => p !== c.path), from = way[way.length - 1], road = from ? k.way(from, c.path) : null, mid = road ? road.slice(1, -1).filter(p => !way.includes(p)) : [];
    const seen = new Set(way.concat(c.path)), items = way.map(p => page(k, p, "step" + (p === rc.path && ghost ? " now" : ""), p === rc.path && ghost ? TT("你在這裡") : p === way[0] ? TT("起點") : ""));
    mid.slice(0, 4).forEach(p => items.push(page(k, p, "via", TT("經過"))));
    const bh = k.box.h / 2, cy = items.length ? Math.max(a + bh + 60, b - below - bh) : Math.min(0, b - below - bh), tp = cy - bh, lines = [], pills = [], shown = [];
    let y = tp - pad, list = older ? items.slice(0, items.length - older) : items, i = list.length - 1;
    for (; i >= 0; i--) { const q = list[i], m = k.measure(q)[1]; if (y - m < a + (i ? 40 : 0)) break; q.x = 0; q.y = y - m / 2; q.o = 1; y -= m + pad; shown.unshift(q); }
    if (i >= 0 && shown.length) pills.push({ id: "t-old", label: L("前面還有 {0} 頁", i + 1), cls: "ai", x: 0, y: Math.max(a + 15, y - 15), o: 1, fn: () => { older += Math.max(1, shown.length - 1); } });
    else if (older) pills.push({ id: "t-new", label: TT("回到最近"), cls: "ai", x: k.W > 700 ? -230 : 0, y: a + 15, o: k.W > 700 ? 1 : 0, fn: () => { older = 0; } });
    shown.forEach((q, j) => { const n = shown[j + 1]; lines.push([q.id, n ? n.id : "core", (n || q).cls.startsWith("via") || (ghost && !n) ? "via" : "way"]); }); pills.push(...shown);
    // where you once turned another way
    if (k.W >= 820) { let yy = a; shown.filter(q => !q.cls.startsWith("via")).forEach(q => { const o = Object.keys(T.up).filter(x => T.up[x] === q.path && !seen.has(x)); if (!o.length) return; const t = page(k, o[0], "", o.length > 1 ? L("岔路 {0}", o.length) : TT("岔路")), m = k.measure(t)[1]; t.x = DEMO ? -320 : -240; t.y = Math.max(yy + m / 2, q.y); if (t.y + m / 2 > tp - 80 && t.y > q.y) return; t.o = .7; yy = t.y + m / 2 + 8; pills.push(t); lines.push([q.id, t.id]); }); }
    if (Object.keys(T.up).length > 1 && k.W >= 820) pills.push({ id: "t-clear", label: TT("重新開始"), cls: "ai", fn: () => { older = 0; clear(k); }, x: -k.W / 2 + (DEMO ? 90 : 70), y: b - (DEMO ? -20 : 4), o: 1 });
    k.path = way.length ? way.concat(c.path).map(p => k.by.get(p).title) : null;
    const note = k.typing && !h ? "" : ghost ? (known ? TT("你剛才想過這頁，按 Enter 回去。") : !road ? TT("還沒有路連到這頁，按 Enter 直接過去。") : mid.length ? L("從「{0}」經過 {1} 頁到這裡，按 Enter 走過去。", rc.title, mid.length) : L("和「{0}」直接相連，按 Enter 走過去。", rc.title)) : way.length ? L("這條思路走了 {0} 頁。", way.length + 1) : TT("打一個名稱，或點下面的頁，時間線從這裡開始。");
    return { c, way, seen, shown, pills, lines, cy, tp, bt: cy + bh, a, b, note, mid, L() { return { core: c, cx: 0, cy, pills, lines, note }; } };
  }
  // what could come next, and why: from the links alone, or what Jev found while you type
  function ideas(k, s0) {
    const s = { ...s0, seen: new Set([...s0.seen, ...s0.mid]) };   // what is on the line already is not offered again
    const joint = p => s.way.filter(w => k.by.get(w).n.includes(p)).length, ground = new Set(s.way.concat(s.c.path).flatMap(p => N(k, p)));
    const nb = N(k, s.c.path).filter(p => !s.seen.has(p)), typed = k.typing ? k.hits.filter(h => h.path !== s.c.path && !s.seen.has(h.path)) : [], have = new Set(typed.map(h => h.path));
    const on = nb.filter(p => !have.has(p)).sort((p, q) => joint(q) - joint(p) || k.by.get(q).links - k.by.get(p).links), fresh = p => N(k, p).filter(x => !ground.has(x)).length;
    const off = nb.filter(p => !have.has(p) && joint(p) === 0).sort((p, q) => fresh(q) - fresh(p)), left = s.way.slice(0, -1).concat(s.way.slice(-1)).reverse().flatMap(w => N(k, w)).filter((p, i, A) => A.indexOf(p) === i && !s.seen.has(p) && !nb.includes(p) && !have.has(p));
    return { joint, typed, on, off, left, why: p => joint(p) ? L("也連著你走過的 {0} 頁", joint(p)) : TT("和這頁相連") };
  }
  const hit = (k, h, lab, cls) => { const p = k.pill(h, cls); if (lab) p.k = h.unsure && lab !== TT("Jev 不確定") ? lab + " · " + TT("Jev 不確定") : lab; return p; };

  window.KM_T = { spine, ideas, hit, say, short };
})();
