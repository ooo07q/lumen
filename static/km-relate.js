// Fourth round, from 引路 with the notes of 旁註: what one sentence about several things looks like. The quotes are the pages' own words.
(() => {
  const SIDE = 104, TT = window.T, L = window.KL, YES = window.KM_YES || .8, NO = .2;   // the same lines as everywhere in Lumen (tools/jev.py); in between, only a fainter line (no words)
  const { col, edges, page, trail, chainOf } = window.KM_H, { spine, ideas, hit, say, short, fitW, budget, clip } = window.KM_T, DEMO = !!window.__demo, G = DEMO ? 18 : 12, cap = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
  const big = DEMO ? 120 : 130, left = k => -window.KM_H.sideX(k), sideOf = k => k.W / 2 - k.box.w / 2, wideOf = k => sideOf(k) >= SIDE, tight = k => sideOf(k) < 150;   // the side notes and the column beside the card stay while there is room beside the card, not above a fixed width (2026-12-04)
  // several things (匯流): while the split's divider is dragged the map does not switch its look at one width: the 11px column, the column itself and the quotes
  // over the card each change 30px later on the way back than on the way there (2026-12-13, the user: the pills switched all at once around 860, 810, 590px)
  const hold = (k, key, on, off) => { const h = k.hold || (k.hold = {}); h[key] = h[key] == null ? on : h[key] ? !off : on; return h[key]; },
    wideH = k => hold(k, "wide", sideOf(k) >= SIDE, sideOf(k) < SIDE - 12), tightH = k => hold(k, "tight", sideOf(k) < 150, sideOf(k) >= 165);
  // down to SIDE px beside the card (2026-12-10, the user: 「地圖左右縮到這種程度，旁邊小字都要自適應調整大小保留」): a map under 600px gives the card less width (km.css),
  // and while the room beside it is under 150px (tight) the names and notes there are 11px, notes may take three lines, and the next page is no wider than the card.
  // The split's divider stops before the map is narrower than that (split.js MAPW)
  // ---- one thing: the line, its notes, one lit next step
  function one(k) {
    // a map with no room beside the card (2026-12-08, the user: the helper text shows at any size): a narrow one puts each page's note under it,
    // a short strip runs the line left of the card and the next page right of it, its note under it
    const row = window.KM_H.strip(k), wide = !row && wideOf(k), tt = wide && tight(k), f11 = tt ? " fs11" : "", NW = row ? 200 : Math.min(300, k.W - 48), why = (q, nx) => { const r = k.way(q.path, nx); return q.cls.startsWith("via") || !r || r.length < 3 ? "" : (r.length === 3 ? TT("。到下一個頁面經過 1 個頁面") : L("。到下一個頁面經過 {0} 個頁面", r.length - 2)); },
      under = (id, t, p, w) => t ? Object.assign(say("n:" + id, t, p), { cls: "say under", mw: w, open: !k.by.has(p) }) : null,
      note = (q, nx) => { const g = why(q, nx); return under(q.id, clip(short(k.by.get(q.path).summary, 1e4), budget(NW) / (row ? 1 : 2) - 2 * g.length) + g, q.path, NW); };   // on a narrow map one line each, so the line keeps its pages
    const wj = !k.typing && k.wj ? k.wj() : null, jev = k.typing ? k.jev : wj, A = [], R = DEMO ? 240 : 160, GAP = 26, EDGE = 14, how = wide ? undefined : { row, notes: note }, pick = s => { const I = jevOn(k, ideas(k, s), k.typing ? (k.wj && NX.JEV() ? k.wj(s.c) || { wait: true } : null) : wj, s), t = jev ? jevTop(k, s.c.path, new Set([...s.seen, ...s.mid, ...s.shown.map(q => q.path)]), null, jev) : null;
      // typed: Jev's one most helpful page (jevTop), or nothing until Jev answers; walking the map without typing: the next linked page, as before
      // walking with Jev connected: Jev's most helpful linked page, nothing until it answers; without Jev: 下一步 by the links (2026-12-13, the user: 有開 Jev 用 Jev，沒有的話用 Lumen)
      const lead = t ? hit(k, t, JEV1(), "lead next1") : !k.typing && !(k.wjOn && k.wjOn()) && I.on[0] ? page(k, I.on[0], "lead next1", TT("下一步")) : null;
      if (lead && wide) lead.mw = Math.min(340, Math.round(k.box.w));   // the next page is no wider than the card above it, so it stays clear of the list beside the card (2026-12-12: a long name ran into it) and, on a tight map, its note keeps the room right of it
      if (lead && row) lead.mw = Math.max(80, Math.min(340, Math.round(k.W / 2 - k.box.w / 2 - 56)));   // a short strip: the next page wraps in the room right of the card, never past the edge
      return { I, t, lead }; };
    // the next step stands under the card and never over it (2026-12-12, the user: a short map pane slid 下一步 up behind the card); the room it needs is measured,
    // a name on two lines lays the line out again. Its note and the lists under it take what room is left
    // a narrow map (no column beside the card): the card stands higher by the room two rows of the list and 「還有 N 個頁面」 need under the next page (2026-12-13)
    const xb = !row && !wide && !DEMO ? 112 + Math.max(0, k.H / 2 - 40 - edges(k)[1]) : 0;
    let s = spine(k, DEMO ? 180 : GAP + 36 + EDGE + xb, row ? 36 : 30, how), { I, t, lead } = pick(s);
    if (lead && !row && !DEMO && k.measure(lead)[1] > 36) ({ I, t, lead } = pick(s = spine(k, GAP + k.measure(lead)[1] + EDGE + xb, 30, how)));
    let low = s.bt, rx = k.box.w / 2;   // the lowest point used under the card (narrow), the rightmost right of it (strip)
    if (lead) { const [lw, m] = k.measure(lead); lead.x = 0; lead.y = s.bt + GAP + m / 2; lead.o = 1; s.pills.push(lead); s.lines.push(["core", lead.id, "way"]); const n = k.by.get(lead.path); const stop = TT("。"), pre = t ? "" : I.why(lead.path) + stop + (/[.!?]$/.test(stop) ? " " : "");   /* en, ko: a space after the full stop */ A.push([lead, n ? b => DEMO ? pre + short(n.summary, 26) : clip(pre + short(n.summary, 1e4), b) : ""]);
      if (!wide) { const w = row ? Math.min(300, k.W / 2 - k.box.w / 2 - 56) : NW, ln = n && w >= 120 ? under(lead.id, clip(pre + short(n.summary, 1e4), budget(w)), lead.path, w) : null, [nw, nh] = ln ? k.measure(ln) : [0, 0];
        if (row) { const ww = Math.max(lw, nw); lead.x = k.box.w / 2 + 44 + ww / 2; lead.y = s.cy; rx = lead.x + ww / 2; if (ln && s.cy + m / 2 + 6 + nh <= s.b + 4) { ln.x = lead.x; ln.y = s.cy + m / 2 + 6 + nh / 2; s.pills.push(ln); } }
        else { low = lead.y + m / 2; if (ln && low + 8 + nh <= k.H / 2 - 8) { ln.x = 0; ln.y = low + 8 + nh / 2; low += 8 + nh; s.pills.push(ln); } } } }
    if (wide) { s.shown.forEach((q, i) => { const nx = s.shown[i + 1] ? s.shown[i + 1].path : s.c.path, r = k.way(q.path, nx), gap = q.cls.startsWith("via") || !r || r.length < 3 ? "" : (r.length === 3 ? TT("。到下一個頁面經過 1 個頁面") : L("。到下一個頁面經過 {0} 個頁面", r.length - 2)); A.push([q, b => (DEMO ? short(k.by.get(q.path).summary, 30) : clip(short(k.by.get(q.path).summary, 1e4), b - 2 * gap.length)) + gap]); });
      let last = -1e9; A.sort((p, q) => p[0].y - q[0].y).forEach(([q, t]) => { if (!t) return;
        // tight: the note starts right after its page and takes the room to the edge, in up to three 11px lines
        const x0 = tt ? Math.round(k.measure(q)[0] / 2 + 14) : Math.max(R - 40, k.measure(q)[0] / 2 + 20), mw = DEMO ? 0 : tt ? Math.min(440, Math.round(k.W / 2 - 10 - x0)) : fitW(k, x0), p = Object.assign(say("n:" + q.id, t(budget(mw) * (tt ? 1.5 : 1)), q.path), mw ? { mw } : {}, tt ? { cls: "say" + f11 } : {}), [w, m] = mw >= (tt ? 72 : 0) ? k.measure(p) : [1e9, 0];
        if (q === lead && tt && x0 + w > k.W / 2 - 8) { const u = under(q.id, t(budget(NW) * 1.5), q.path, Math.min(NW, k.box.w)), uh = k.measure(Object.assign(u, { cls: "say under" + f11 }))[1], y = q.y + k.measure(q)[1] / 2 + 6; if (y + uh <= k.H / 2 - 8) { u.x = 0; u.y = y + uh / 2; last = y + uh; s.pills.push(u); } return; }   // no room beside the next page: its note goes under it
        if (q.y - m / 2 < last + 4 || q.y - m / 2 < s.a || (q.y + m / 2 > s.tp - 4 && q.y - m / 2 < s.bt + 4) || x0 + w > k.W / 2 - 8) return; p.x = x0 + w / 2; p.y = Math.min(q.y, k.H / 2 - 6 - m / 2); if (p.y - m / 2 < s.bt + 4 && x0 < k.box.w / 2 + 12) return; p.open = !k.by.has(q.path); last = q.y + m / 2; s.pills.push(p); });
      // the left list has two kinds, each under a small heading (2026-12-04, the user's choice): names that match what you typed, then pages linked to this one
      const ty = I.typed.filter(h => !lead || h.path !== lead.path).slice(0, 4).map(h => hit(k, h, "", "quiet" + f11)), on = I.on.filter(p => !lead || p !== lead.path).slice(0, Math.max(0, 5 - ty.length)).map(p => faint(I, p, page(k, p, "quiet" + f11))),
        cap = (id, t) => Object.assign({ id: "cap:" + id, label: t, cls: "say cap", o: 1 }, tt ? { mw: Math.max(60, Math.round(sideOf(k) - 20)) } : {}),   // tight: a long heading wraps (English) instead of reaching the edge
        rest = (ty.length ? [cap("typed", k.more || k.jm ? TT("其他相關的頁面") : TT("名稱也符合"))].concat(ty) : []).concat(on.length ? [cap("on", TT("和這個頁面有連結"))].concat(on) : []),   // after 搜尋全部 they are Jev's results, not names (2026-12-12)
        put = col(k, rest, left(k), Math.max(s.a, s.tp - 20), s.b - (DEMO ? 0 : 40), 8, false, tt);   // tight: what does not fit says 「還有 N 頁」
      while (put.length && /^cap:/.test(put[put.length - 1].id)) put.pop();   // a heading with nothing under it goes too
      { const j = put.findIndex((q, i) => /^cap:/.test(q.id) && put[i + 1] && /^more:/.test(put[i + 1].id)); if (j > 0) { const t = put[j + 1], h = k.measure(put[j])[1], th = k.measure(t)[1]; t.y = put[j].y - h / 2 + th / 2; put.splice(j, 1); } }   // a heading with only 「還有 N 頁」 under it goes; the count stays (as on the home map)
      s.pills.push(...(put.some(q => q.path) ? put : [])); }
    else {   // the names that match and the pages linked: under the next page on a narrow map; in a strip, on the free side of the card
      const q11 = row ? "quiet" : "quiet fs11", ty = I.typed.filter(h => !lead || h.path !== lead.path).slice(0, 4).map(h => hit(k, h, "", q11)), on = I.on.filter(p => !lead || p !== lead.path).slice(0, Math.max(0, 5 - ty.length)).map(p => faint(I, p, page(k, p, q11))), cap = (id, t) => ({ id: "cap:" + id, label: t, cls: "say cap", o: 1 }),   /* under the card on a narrow map: 11px, as beside a tight card */
        rest = (ty.length ? [cap("typed", k.jm ? TT("其他相關的頁面") : TT("名稱也符合"))].concat(ty) : []).concat(on.length ? [cap("on", TT("和這個頁面有連結"))].concat(on) : []), free = s.pills.every(p => !(p.x < -k.box.w / 2)), fx = (rx + 40 + k.W / 2 - 12) / 2;
      if (!row) rest.forEach(p => { if (!p.mw) p.mw = Math.min(340, Math.round(k.W - 48)); });   // under the card a name may take the map's width, one line where it fits
      let put = row ? free ? col(k, rest, left(k), s.a, s.b, 6, false, true) : k.W / 2 - 12 - (rx + 40) >= 140 ? col(k, rest, fx, s.a, s.b, 6, false, true) : [] : col(k, rest, 0, low + 18, s.b + 40, 6, true, true);
      while (put.length && /^cap:/.test(put[put.length - 1].id)) put.pop(); if (!row) k.short = Math.max(0, Math.min(2, rest.filter(q => q.path).length) - put.filter(q => q.path).length); if (!put.some(q => q.path)) put = []; s.pills.push(...put); }
    const out = s.L(); if (!wide && !row && k.short) out.want = k.short; k.short = 0; return out;
  }
  // ---- several things
  // a thing as you typed it; a word that is part of its page's name takes the name's capitals (kant → Kant). The line under the card names these words,
  // not 「這 3 件事」 (2026-12-12, the user: 「沒有一個頁面同時提到 Kant、Hume、robot。」)
  const typed = t => { const w = String(t.word || t.title).trim(), m = new RegExp("(?:^|[^\\p{L}\\p{N}])(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?=$|[^\\p{L}\\p{N}])", "iu").exec(t.title || ""); return m ? m[1] : w; };
  const words = T => T.map(typed).join(TT("、"));
  const node = (k, p) => k.by.get(p.path) || { path: p.path, title: p.title, type: p.type, summary: p.summary || "", n: [], links: 0 };
  const pg = (k, p, cls, lab) => { const q = k.pill({ path: p.path, title: p.title, type: p.type, node: k.by.get(p.path), unsure: !!p.j && !p.own && !p.has.some(Boolean) ? jevTier(Math.max(...p.j.each, p.j.rel || 0)) || 1 : 0 }, cls); if (lab != null) q.k = lab; return q; };
  function many(k) {
    if (!(k.home && k.typing)) trail(k); const T = k.rel.things, ids = T.map(t => t.path), got = k.jev && k.jev.meet && k.jev.meet.names.join("|") === ids.join("|") ? new Map(k.jev.meet.of.map(x => [x.path, x])) : null;
    const had = new Set(k.rel.pages.map(p => p.path)), P = k.rel.pages.concat(got ? [...got.values()].filter(x => x.title && !had.has(x.path)).map(x => ({ path: x.path, title: x.title, type: x.type, summary: x.summary, n: 0, same: 0, own: ids.includes(x.path), each: ids.map(() => null), both: {}, far: true })) : []).map(p => { const j = got && got.get(p.path); return Object.assign({}, p, { j, has: p.each.map((q, i) => j ? j.each[i] >= YES : !!q || p.path === ids[i]), may: p.each.map((q, i) => !!j && j.each[i] > NO && j.each[i] < YES) }); });
    const cnt = p => p.has.filter(Boolean).length, may = p => p.may.filter(Boolean).length, rel = p => p.j && p.j.rel > NO ? p.j.rel : 0, sum = p => p.j ? p.j.each.reduce((x, y) => x + y, 0) : 0, sorted = A => A.sort((a, b) => (got ? !!b.j - !!a.j : 0) || cnt(b) + may(b) / 2 - cnt(a) - may(a) / 2 || a.own - b.own || rel(b) - rel(a) || sum(b) - sum(a) || b.same - a.same), F = sorted(P.filter(p => !p.own && (!got || !p.far || cnt(p) + may(p)))), own = sorted(P.filter(p => p.own)), sure = F.filter(p => p.j && cnt(p)), full = own.filter(p => p.j && cnt(p) === T.length), both = own.filter(p => p.j && cnt(p) > 1), near = sorted(F.concat(own.filter(p => p.j && cnt(p) < 2)).filter(p => p.j && may(p))), top = p => Math.max(...p.j.each), only = got && !sure.length && !both.length,
      // Jev has read them: the pages it is sure about; fewer than 3, the next ones from 0.6, marked. None: only the nearest one, and it says so. A page it said no to is never shown.
      list = !got ? (F.length ? F : own) : sure.length ? ((full.length && cnt(sure[0]) < T.length ? [full[0]].concat(sure) : sure).concat(F.filter(p => p.j && !cnt(p) && top(p) >= .6).sort((a, b) => top(b) - top(a)).slice(0, Math.max(0, 3 - sure.length)))) : both.length ? both : near.slice(0, 1), names = p => T.filter((t, i) => p.has[i]).map(typed), maybe = p => T.filter((t, i) => p.may[i]).map(typed);
    k.meet = { names: ids, words: T.map(t => t.word), cand: k.rel.pages.slice().sort((a, b) => a.own - b.own || b.each.filter((x, i) => x || b.path === ids[i]).length - a.each.filter((x, i) => x || a.path === ids[i]).length || b.same - a.same).slice(0, 8).map(p => p.path), seen: !!got }; k.path = T.map(t => t.title);
    // the pages another reading of a word would mean
    const alts = T.flatMap(t => t.alts.slice(0, 2).map(a => ({ id: "alt:" + a.path, label: L("「{0}」換成 {1}", t.word, a.title), cls: "quiet", path: a.path, fn: () => k.pick(a.path), o: 1 }))).slice(0, 3);
    const line = (p, i) => !p ? false : p.j ? p.has[i] ? "meet" : p.may[i] ? "meet maybe" + (jevTier(p.j.each[i]) === 2 ? " maybe2" : "") : false : p.each[i] ? "meet" : false;
    const word = (t, i, cls) => { const q = page(k, t.path, cls || "step"); q.k = t.word.toLowerCase() === t.title.toLowerCase() ? "" : t.word; if (t.unsure) q.unsure = t.unsure; return q; };
    return { T, P, F, list, best: list[0], cnt, may, names, maybe, full: P.some(p => cnt(p) === T.length), got, only, alts, line, word };
  }
  const allN = (t, M) => L("「{0}」提到 {1}。", t, words(M.T));   // names what was typed, not 「這 N 件事」 (the user, 2026-12-12)
  const about = (M, p) => { const t = p.title, n = M.cnt(p), N = M.T.length, w = M.names(p).join(TT("、")); return !M.got ? (n === N ? allN(t, M) : L("「{0}」提到其中 {1} 件：{2}。", t, n, w)) + (NX.JEV() ? TT("Jev 還沒看內容。") : "")   /* Jev not connected: only what Lumen did, no word of Jev */ : n === N ? p.j && p.j.rel >= YES ? L("「{0}」討論到 {1} 的關係。", t, words(M.T)) : p.j && p.j.rel > NO ? L("「{0}」討論到 {1}。", t, words(M.T)) : L("「{0}」分別討論到 {1}，閱讀到的段落沒討論它們的關係。", t, words(M.T)) : n + M.may(p) === N ? n ? L("「{0}」討論到{1}。", t, w, M.maybe(p).join(TT("、"))) : allN(t, M) : n ? M.full ? L("「{0}」討論到{1}。", t, w) : L("閱讀到的頁面裡，沒有一個頁面同時討論到 {0}；「{1}」討論到 {2}。", words(M.T), t, w) : M.may(p) ? L("「{0}」提到{1}。", t, M.maybe(p).join(TT("、"))) : L("閱讀到的段落都沒有討論到 {0}。", words(M.T)); };
  // no page speaks of two of them: the line then shows only how the links run
  function none(k, M) { const T = M.T, st = [], bh = k.box.h / 2, [a, b] = edges(k), used = new Set(); T.forEach((t, i) => { const r = i ? k.way(T[i - 1].path, t.path) : null; (r ? r.slice(1, -1) : []).filter(p => !used.has(p) && !T.some(x => x.path === p)).slice(0, 3).forEach(p => { used.add(p); st.push(page(k, p, "via", TT("只有連結"))); }); if (i && !r) st.push(Object.assign(say("gap" + i, TT("還沒有連結")), { cls: "say head" })); st.push(M.word(t, i)); });
    const core = k.by.get(st.pop().path), pad = k.H < 560 ? 8 : DEMO ? 46 : 24, cy = Math.min(b - 40 - bh, DEMO ? 170 : 130), pills = [], lines = [], shown = []; let y = cy - bh - pad; for (let i = st.length - 1; i >= 0; i--) { const m = k.measure(st[i])[1]; if (y - m < a) break; Object.assign(st[i], { x: 0, y: y - m / 2, o: 1 }); y -= m + pad; shown.unshift(st[i]); } shown.forEach((q, i) => { pills.push(q); lines.push([q.id, shown[i + 1] ? shown[i + 1].id : "core", "via"]); });
    if (wideOf(k)) for (const q of shown) { const n = k.by.get(q.path); if (!n) continue; const x0 = Math.max(DEMO ? 150 : 170, k.measure(q)[0] / 2 + 18), mw = DEMO ? 0 : fitW(k, x0), p = Object.assign(say("n:" + q.id, DEMO ? cap(n.summary || "", 70) : clip(n.summary, budget(mw)), q.path), mw ? { mw } : {}), [w] = k.measure(p); p.x = x0 + w / 2; p.y = q.y; if (p.x + w / 2 < k.W / 2 - 8 && k.measure(p)[1] < k.measure(q)[1] + pad) pills.push(p); }
    aside(k, M, pills, used, cy - bh, b - 40, false, cy + bh + 18); k.go = page(k, core.path); return { core, cx: 0, cy, pills, lines, want: k.short, note: M.got ? L("閱讀到的段落都沒有討論到 {0}。", words(T)) + TT("這裡只有連結。") : L("沒有一個頁面同時提到 {0}，這裡只有連結。", words(T)) }; }
  // the quiet rest, left of the card: other readings first, then pages that also say something
  // too little room beside the card (a narrow map; 2026-12-13, the user: 「上下兩邊的時候，左邊的字不能完全消失」): the list is not dropped, it stands
  // under the card and the slot (low: where that room starts), at 11px, from the top down, with 「還有 N 個頁面」 for the rest. Returns the lowest point used
  function aside(k, M, out, skip, y0, y1, st, low) { const by = wideH(k); k.short = 0; if (!by && low == null) return; const f11 = !by || tightH(k) ? " fs11" : "", rest = M.list.filter(p => !skip.has(p.path)).slice(0, M.got ? undefined : 3).map(p => pg(k, p, "quiet" + f11))   /* Jev has read them: every page it is sure about (as many as fit), else 3 */, miss = ((k.rel && k.rel.missing) || []).slice(0, 2).map((w, i) => ({ id: "miss" + i, label: L("「{0}」沒有對應的頁面", w), cls: "say" + f11, o: 1 })), all = miss.concat(M.alts, M.more || [], rest);
    if (by) { out.push(...col(k, all, left(k) - (DEMO || st ? 0 : 20), y0, y1, 8, false, true)); return; }
    const mw = Math.min(340, Math.round(k.W - 48)); all.forEach(p => { if (!p.mw) p.mw = mw; if (/^quiet/.test(p.cls || "") && !/fs11/.test(p.cls)) p.cls += " fs11"; }); const got = col(k, all, 0, low, y1, 6, true, true), rows = got.filter(q => q.path || /^miss/.test(q.id)).length; k.short = Math.max(0, Math.min(2, all.filter(q => q.path || /^miss/.test(q.id)).length) - rows);   /* fewer than two rows: km.js makes the card smaller (L.want) */
    if (!rows) return low; out.push(...got); return Math.max(low, ...got.map(q => q.y + k.measure(q)[1] / 2)); }
  // the way you walked, kept while you ask about several things: right of the card, where you are last
  // wx: the column's x (right of the card by default); top: the column starts at y0 (under the list, on a narrow map) instead of standing in the middle
  function way(k, out, lines, y0, y1, wx, top) { if ((!wideH(k) && wx == null) || k.home && k.typing) return;   /* typed on the home screen: you stand on no page, so no 你在這裡 */ const ch = chainOf((k.real || k.cur).path); for (let n = Math.min(6, ch.length); n > 0; n--) { const ps = ch.slice(-n), list = ps.map((p, i) => Object.assign(page(k, p, "quiet trail" + (i === ps.length - 1 ? " now" : " been") + (tightH(k) ? " fs11" : "")), { id: "tr:" + p, k: i === ps.length - 1 ? TT("你在這裡") : i ? "" : ch.length > n ? (ch.length - n === 1 ? TT("前面還有 1 個頁面") : L("前面還有 {0} 個頁面", ch.length - n)) : TT("起點") })), got = col(k, list, wx == null ? -left(k) : wx, y0, y1, 8, top); if (got.length < n) continue; out.push(...got); got.forEach((q, i) => { if (got[i + 1]) lines.push([q.id, got[i + 1].id, "way"]); }); return got; } }
  // the slot under the card (2026-12-13, the user: 「…這個位置的內容都改成：Jev 覺得最有幫助的頁面…哪怕關聯度只有 0.3，就是找到最高的一個，其他情況也比照辦理」):
  // the one page Jev scores highest for what was typed, all of it at once: its score for the whole question (api_home_km hits.p, "would this page help answer");
  // a page Jev read only for the meeting of several things (meet.of, no hits.p) counts with the mean of its scores for each thing, so a page that covers all of them
  // ranks over one that covers one well. Always the single top page, also under 0.5 (not jevPick), never at 0.2 or less; under 0.8 it is faint. Never the card; a page already on the map only
  // when there is no other. Jev has not answered (or is not connected): the slot stays empty, so it never names something Jev did not choose
  function jevTop(k, card, shown, extra, j0) { const j = j0 || k.jev; if (!j) return null; const all = new Map();
    (j.hits || []).forEach(x => all.set(x.path, { path: x.path, title: x.title, type: x.type, p: +x.p || 0 }));
    (extra || []).forEach(x => { if (!all.has(x.path) && x.each && x.each.length) all.set(x.path, { path: x.path, title: x.title, type: x.type, p: x.each.reduce((a, b) => a + b, 0) / x.each.length }); });
    const A = [...all.values()].filter(x => x.p > NO && x.path !== card && (x.title || k.by.has(x.path))).sort((a, b) => b.p - a.p)   /* 0.2 or less: never, the slot stays empty (the user, 2026-12-13) */, t = A.find(x => !shown.has(x.path)) || A[0]; if (!t) return null;
    const n = k.by.get(t.path); return { path: t.path, title: n ? n.title : t.title, type: n ? n.type : t.type, node: n, unsure: t.p < YES ? jevTier(t.p) : 0, p: t.p }; }
  const JEV1 = () => TT("Jev 覺得最有幫助的頁面");
  // walking the map with Jev connected (2026-12-13, the user: 一開始直接點擊地圖上的建議，也一樣全程使用 Jev): the pages linked to the card are
  // Jev's, best first; above 0.2 only, faint below 0.8 (AGENTS.md). Until Jev answers, none (the slot under the card waits the same way)
  const faint = (I, p, q) => { if (I.faint && I.faint.has(p)) q.unsure = I.faint.get(p); return q; };
  function jevOn(k, I, wj, s) {
    if (k.typing ? !wj || wj.fail : !(k.wjOn && k.wjOn()) || (wj && wj.fail)) return I;   // typing: Jev's order for the card's page too; no answer from Jev: the links, as without Jev
    const gone = new Set([...s.seen, ...s.mid, s.c.path, ...I.typed.map(h => h.path)]), hs = wj && !wj.wait ? (wj.hits || []).filter(h => h.p > NO && k.by.has(h.path) && !gone.has(h.path)) : [];
    hs.sort((a, b) => b.p - a.p); I.on = hs.map(h => h.path); I.faint = new Map(hs.filter(h => h.p < YES).map(h => [h.path, jevTier(h.p)])); return I; }
  function next(k, M, c, skip, lines, pills, bt, b, cy, st) { k.slot = null;
    const J = M.got || (k.jev && k.jev.hits) ? jevTop(k, c.path, new Set([...M.T.map(t => t.path), ...M.alts.map(a => a.path), ...skip]), M.got ? [...M.got.values()] : []) : null; if (!J) return;
    const q = k.slot = hit(k, J, JEV1(), "lead chain next1");
    // it is never left out (2026-12-13, the user: 「下面的補上那塊左右分頁不管多小都不能消失」). Under the card it takes the map's foot too when it must, then comes nearer
    // the card; still no room: it stands where it would, and the card gives up a little until it fits (km.js fit counts it).
    // A short strip (上下): it stands right of the card instead, wrapped to the room there (the user: 「右邊補上原本在下面的補上那塊」)
    const m0 = k.measure(q)[1], room = k.W / 2 - k.box.w / 2 - 56; if (!st && bt + 4 + m0 > Math.max(b, k.H / 2 - 8) && room >= 140) st = true;   // no room under the card on a wide, short map: right of it as in a strip
    // little room there (a narrower strip): it comes nearer the card and is 11px, as the list on the other side, so it does not take the strip's whole height
    const nb = st && room < 160, gx = nb ? 24 : 44; if (nb) q.cls += " fs11";
    if (st) { q.mw = Math.max(80, Math.min(340, Math.round(room + 44 - gx))); const [qw] = k.measure(q); q.x = k.box.w / 2 + gx + qw / 2; q.y = cy; q.o = 1; pills.push(q); lines.push(["core", q.id, "way"]); skip.add(J.path); return q.x + qw / 2; }
    const m = k.measure(q)[1], foot = Math.max(b, k.H / 2 - 8); let y = bt + 26 + m / 2; if (y + m / 2 > foot) y = Math.max(bt + 4 + m / 2, foot - m / 2); q.x = 0; q.y = y; q.o = 1; pills.push(q); lines.push(["core", q.id, "way"]); skip.add(J.path);
    // beside it, what it says: its words about one of the things when Lumen found them, else its summary
    if (wideH(k)) { const pp = M.P.find(p => p.path === J.path), t = pp && pp.each.find(x => typeof x === "string" && x) || (J.node && J.node.summary) || ""; if (t) { const x0 = k.measure(q)[0] / 2 + 18, mw = DEMO ? 0 : fitW(k, x0), n = Object.assign(say("n:" + q.id, DEMO ? cap(t, 44) : clip(t, budget(mw)), J.path), mw ? { mw } : {}), [w, h] = k.measure(n); n.open = !k.by.has(J.path); n.x = x0 + w / 2; n.y = Math.min(q.y, Math.max(b + 10, k.H / 2 - 8) - h / 2); if (n.x + w / 2 < k.W / 2 - 8 && n.y - h / 2 > bt + 4) pills.push(n); } } }
  const V = (name, f) => KM_V.push({ name, turns: true, says: true, thread: true, guide: true, rel: true, lay: k => { if (!k.typing || !k.rel || k.rel.things.length < 2) return one(k); const M = many(k); return M.best ? f(k, M) : none(k, M); } });

  // 匯流: every thing has its own line; they come together in the page that says most about them
  V("匯流", (k, M) => {
    // the room kept at the map's foot grows from 76 to 100px a pixel at a time between a map 760 and 660 wide, as the card shrinks there (km.css --kn), so nothing jumps at 760
    const c = M.best, n = M.T.length, [a, b0] = edges(k), bh = k.box.h / 2, st = window.KM_H.strip(k), b = st ? b0 : k.H / 2 - 76 - 24 * Math.max(0, Math.min(1, (760 - k.W) / 100)); let cy = Math.max(a + bh + (k.H < 560 ? 60 : 130), Math.min(b - (DEMO ? 178 : 104) - bh, DEMO ? 140 : 110)), tp = cy - bh; const w = Math.min(DEMO ? 316 : 400, (k.W - 24) / n), qw = DEMO ? 0 : Math.round(Math.min(380, w - 24)), pills = [], lines = [], notes = !st && (DEMO || hold(k, "notes", w >= 150, w < 136)), skip = new Set([c.path]);
    // what the line under the card says, the picture shows (2026-12-12, the user): a thing the card discusses is joined to it in the theme's colour
    // (km.css .met, line.meet), one it may discuss the same, faint; one it does not discuss stands faint (.off), with no line
    k.go = pg(k, c); const H = M.T.map((t, i) => { const q = M.word(t, i, "step " + (M.line(c, i) ? "met" : "off")); const x = (i - (n - 1) / 2) * w, text = c.path === t.path ? "" : c.has[i] || c.may[i] ? c.each[i] ? L("「{0}」", DEMO ? cap(c.each[i], big) : clip(c.each[i], Math.max(big, Math.round(qw / 6.6 * 2)))) : c.may[i] ? TT("") : TT("Jev 閱讀到這個頁面有討論") : M.got ? TT("閱讀到的段落沒討論到") : TT("這個頁面沒有它的名稱"); return { t, q, x, i, m: k.measure(q)[1], s: text ? Object.assign(say("q" + i, text, c.path), { cls: "say over", open: !k.by.has(c.path) }, qw ? { mw: qw } : {}) : null }; }), sh = Math.max(0, ...H.map(h => h.s ? k.measure(h.s)[1] : 0)), th = Math.max(...H.map(h => h.m));
    // every name you typed is shown, one row, each in its own even share of the width, in the order typed: a name wider than its share wraps inside it,
    // so a narrower map never moves one (2026-12-13, the user: 「上面的 robot Robot Foundation Models 的相對位置左右分頁不管多小都不能改變」)
    const gap = 16; H.forEach(h => { if (!DEMO && k.measure(h.q)[0] + gap > w) h.q.mw = Math.max(40, Math.floor(w - gap)); h.m = k.measure(h.q)[1]; });
    const tall = Math.max(...H.map(h => h.m)), sh2 = Math.max(0, ...H.map(h => h.s ? k.measure(h.s)[1] : 0)); if (!notes) H.forEach(h => { h.s = null; });   // the row keeps the room of its quotes when they go (a narrower map), so it does not drop onto the card
    // a short strip (上下): the row stands over the card while both fit, the two together in the middle; else the card alone, and none of the row (never some of it)
    if (!st && !wideH(k)) cy = Math.min(cy, b - 104 - bh - 84 - (k.home && k.typing ? 0 : 44));   // no column beside the card: the card stands higher, so two rows of the list and 「還有 N 個頁面」 fit under the slot (km.js fit makes it smaller until they do)
    const up = !st || tall + 14 + 2 * bh <= b - a; if (st) cy = up ? a + (b - a - tall - 14 - 2 * bh) / 2 + tall + 14 + bh : (a + b) / 2; else cy = Math.max(cy, a + tall + 24 + bh); tp = cy - bh;
    const y0 = st ? cy - bh - 14 - tall : Math.max(a, tp - 40 - sh2 - (sh2 ? 24 : 10) - tall); H.forEach(h => { h.y = y0 + tall / 2; });
    if (up) for (const h of H) { h.q.x = h.x; h.q.y = h.y; h.q.o = 1; pills.push(h.q); const up = [h.q.id, "core", M.line(c, h.i)]; if (h.s && y0 + tall + 12 + sh2 < tp - 6) { h.s.x = h.x; h.s.y = y0 + tall + 14 + k.measure(h.s)[1] / 2; pills.push(h.s); if (up[2]) lines.push([h.q.id, h.s.id, up[2]], [h.s.id, "core", up[2]]); } else if (up[2]) lines.push(up); }
    // a short strip: 補上 right of the card, the left column from under the row to the map's foot (some of it and 「還有 N 個頁面」 always stay, the user:
    // 「上下兩邊的時候，左邊的字不能完全消失」), the way you walked right of 補上 while there is room
    // a map too narrow for a column beside the card: the list, then the way you walked, under the card and the slot (aside, way: top)
    // a short strip with no room right of 補上 for the way you walked (2026-12-13, the user: 「你在這裡」 was squeezed out): 補上 goes up to the strip's
    // top and the way stands under it in the same column, 你在這裡 last; no room even for 你在這裡 alone: 補上 goes back to the middle
    { const top = st ? up ? y0 + tall + 8 : a : tp, rx = next(k, M, c, skip, lines, pills, cy + bh, b, cy, st), q = k.slot, qb = q ? q.y + k.measure(q)[1] / 2 : cy + bh;
      if (!st && !wideH(k)) { const low = aside(k, M, pills, skip, 0, b + 40 - (k.home && k.typing ? 0 : 44), st, qb + 18);   /* the list leaves room for 你在這裡 under it */ if (!way(k, pills, lines, low + (low > qb + 18 ? 16 : 0), b + 40, 0, true) && !(k.home && k.typing)) k.short++; }
      else { aside(k, M, pills, skip, top, st ? b : b - 40, st);
        if (rx == null) way(k, pills, lines, tp, cy + bh); else if (k.W / 2 - 8 - rx - 24 >= 120) way(k, pills, lines, top, st ? b : cy + bh, rx + 24 + Math.min(160, (k.W / 2 - 8 - rx - 24) / 2));
        else if (q && !(k.home && k.typing)) { const y = q.y, h = k.measure(q)[1], t0 = up ? y0 + tall + 8 : a; q.y = t0 + h / 2; if (!way(k, pills, lines, t0 + h + 12, st ? b : cy + bh, q.x)) q.y = y; } } }
    return { core: node(k, c), cx: 0, cy, pills, lines, note: about(M, c), want: k.short };
  });

})();
