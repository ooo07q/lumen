// The top line (2026-12-03, 「對齊分屏」 of three): the capsule (name, home, back and forward, search, tools) and the note tabs with a + after them, on one line.
// Split left/right: the capsule stands over Lumen AI and the tabs over the note, whichever side the note is on.
// Split top/bottom with the note below: the tabs sit at the top of the note. Otherwise one centred line.
// Tabs keep their own width while all fit; else they share the room (short ones stay short), never under MINT; past that the row scrolls. Width and place ride 200ms --ease-out.
// Loaded before tabs.js: the widths are set inside renderTabbar, so the tabs' slide (tabs.js) measures where they really end up.
(() => {
  const $ = s => document.querySelector(s), cap = $("header.top"), bar = $("#tabbar"), cols = $("#cols"), M = 16, GAP = 8, MINT = 96, TG = 4, ADD = 36 + 4 + 36;   // + and the conversation button
  // ---- home, in the capsule: one press, wherever you are; in split too the Lumen side goes back to the map (2026-12-09: it stayed on 日記)
  $(".nx-l").insertAdjacentHTML("beforeend", '<button type="button" class="nx-ic" id="nx-home" title="' + T("回首頁") + '" aria-label="' + T("回首頁") + '"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M3.5 9.2 10 3.8l6.5 5.4V16a.6.6 0 0 1-.6.6h-3.6v-4.4H7.7v4.4H4.1a.6.6 0 0 1-.6-.6z"/></svg></button>');
  $("#nx-home").addEventListener("click", () => { if (!NX.atMap()) NX.showPlace("wiki"); setTimeout(() => NX.kmHome && NX.kmHome(), 60); place(); });
  // ---- 上一頁 下一頁 beside it (the user, 2026-12-03 and 12-09): a press is ⌘[ ⌘] (app.js NAV.go), slide and all; in split view only the half
  // last used moves, so each button dims when that half has nowhere to go (NAV.target, as the keys decide). They stay at every width (2026-12-10): the search box's hint gets shorter instead
  const nb = (id, d, tip, name) => '<button type="button" class="nx-ic" id="' + id + '" title="' + T(tip) + '" aria-label="' + T(name) + '" aria-keyshortcuts="Meta+' + (d < 0 ? "[" : "]") + '" aria-disabled="true" disabled><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="' + (d < 0 ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5") + '"/></svg></button>';
  $("#nx-home").insertAdjacentHTML("afterend", nb("nx-back", -1, "上一頁 ⌘[", "上一頁") + nb("nx-fwd", 1, "下一頁 ⌘]", "下一頁"));
  const nav = [[$("#nx-back"), -1], [$("#nx-fwd"), 1]];
  nav.forEach(([b, d]) => b.addEventListener("click", () => NAV.go(d)));
  let navT = 0;
  function navSync() {
    navT = 0; if (typeof NAV === "undefined" || !NAV.target || typeof S === "undefined" || !S.tabs) return;
    const f = document.activeElement; let lost = null;
    for (const [b, d] of nav) { if (b.classList.contains("pressed")) { navLater(PRESS_MS); continue; }   // the press shows its whole 120ms first (:disabled hides it)
      const off = !NAV.target(d); if (b.disabled !== off) { b.disabled = off; b.setAttribute("aria-disabled", off ? "true" : "false"); if (off && f === b) lost = b; } }
    if (lost) { const o = nav.find(([b]) => b !== lost)[0]; if (!o.disabled) o.focus(); }   // pressed from the keyboard to the end: the focus stays in the pair
  }
  const navLater = (ms = 0) => { clearTimeout(navT); navT = setTimeout(navSync, ms); };
  for (const f of ["pushState", "replaceState"]) { const o = history[f]; history[f] = function () { const r = o.apply(this, arguments); navLater(); return r; }; }
  addEventListener("popstate", () => navLater());
  document.addEventListener("pointerdown", () => navLater(), true);   // a press in the other half makes that half the one that moves (split.js NX.lastPane)
  addEventListener("blur", () => navLater(50));                       // a click into a PDF beside it does too (split.js)
  // ⌘[ ⌘] press the button they stand for, as a click would show it
  document.addEventListener("keydown", e => { if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== "[" && e.key !== "]") || modalTop()) return;
    const [b, d] = nav[e.key === "[" ? 0 : 1]; if (!b.disabled && NAV.target(d)) pressKey(b); }, true);
  // ---- the row: the tabs, then +
  document.body.insertAdjacentHTML("beforeend", '<div id="nx-row"><button type="button" class="nx-add" title="' + T("再打開一篇筆記") + '" aria-label="' + T("再打開一篇筆記") + '" aria-haspopup="menu">+</button><button type="button" class="nx-add nx-chat" data-t="chat" title="' + T("和 AI 對話") + '" aria-label="' + T("和 AI 對話") + '"></button></div>');
  const row = $("#nx-row"), add = row.querySelector(".nx-add"); row.prepend(bar);
  // the line under a note's bar is as wide as the toolbar's own buttons, centred, and follows them live (note.css .nt-bar::after; the user, 2026-12-12)
  let barSeen = null; const barRO = new ResizeObserver(() => lineSoon());
  const lineSync = () => { const b = document.querySelector("#view > .nt-bar"); if (!b) return;
    if (b !== barSeen) { barRO.disconnect(); barSeen = b; barRO.observe(b); for (const x of b.children) barRO.observe(x); }
    const k = [...b.querySelectorAll(":scope > *, :scope > .wys-bar > *")].filter(x => !x.classList.contains("wys-bar") && x.offsetParent !== null && getComputedStyle(x).position !== "absolute").map(x => x.getBoundingClientRect()).filter(r => r.width);
    if (!k.length) { b.style.removeProperty("--nt-w"); return; }
    const o = b.getBoundingClientRect(), l = Math.min(...k.map(r => r.left)), r = Math.max(...k.map(r => r.right)), w = 2 * Math.max(o.left + o.width / 2 - l, r - o.left - o.width / 2);
    b.style.setProperty("--nt-w", Math.round(w) + "px"); };
  const lineSoon = () => requestAnimationFrame(lineSync);
  addEventListener("resize", lineSoon);
  { const v = document.getElementById("view"); if (v) new MutationObserver(lineSoon).observe(v, { childList: true }); }
  // the conversation, one press away: the same speech bubble as a conversation's tab (2026-12-07)
  row.querySelector(".nx-chat").addEventListener("click", () => { NX.chat(); setTimeout(() => { const i = $("#ai-input"); if (i) i.focus(); }, 60); });
  const recent = () => { let a = []; try { a = JSON.parse(localStorage.getItem("nx.recent") || "[]"); } catch (e) {} const has = new Set(S.tabs.map(t => t.path)); return a.filter(p => !has.has(p) && (S.tree.raw.some(f => f.path === p) || S.tree.pages.some(f => f.path === p))).slice(0, 8); };
  add.addEventListener("click", async () => {
    if (!S.tree) { if (add._wait) return; add._wait = true; for (let i = 0; !S.tree && i < 50; i++) await new Promise(r => setTimeout(r, 60)); add._wait = false; }   // pressed while Lumen still loads: it opens once the notes are known (2026-12-10 QA: it threw)
    const r = add.getBoundingClientRect(), ps = S.tree ? recent() : [];   // showMenu closes it when the same button is pressed again
    showMenu(null, r.bottom + 6, ps.map(p => ({ label: baseName(p), fn: () => openNote(p, { newTab: true }) })).concat(ps.length ? [null] : [], [{ label: T("搜尋其他筆記…"), fn: () => $("#search").focus() }]), [r.left + r.width / 2, r.bottom], false, add); });
  // ---- widths
  const nat = new Map(), tabs = () => [...bar.querySelectorAll(":scope > .tab")];
  // natural width: measured at max-content, so the room around the tab cannot squeeze the measure
  function natural(t) { const k = t.textContent + "|" + t.classList.contains("on") + "|" + (t.dataset.t || ""); if (nat.has(k)) return nat.get(k); const m = t.cloneNode(true); m.removeAttribute("data-i"); m.style.cssText = "position:absolute;visibility:hidden;width:max-content;animation:none;transition:none"; bar.append(m); const w = Math.ceil(m.getBoundingClientRect().width) + 1; m.remove(); if (nat.size > 300) nat.clear(); nat.set(k, w); return w; }
  // names that start alike (「7 GitHub Repos…」 twice) would cut to the same words: those drop the start they share and show where they differ, 「…Repos That…」 (2026-12-09)
  const tm = document.createElement("canvas").getContext("2d");
  function whole(ts) { for (const t of ts) { const s = t.querySelector(".tab-title"); if (s && s.dataset.full != null) { s.textContent = s.dataset.full; delete s.dataset.full; } } }
  function twins(ts, w, out) {
    const ss = ts.map(t => t.querySelector(".tab-title")), names = ss.map(s => s ? s.textContent : "");
    ss.forEach((s, i) => { if (!s || out[i] >= w[i]) return; tm.font = getComputedStyle(s).font;
      const t = ts[i], cs = getComputedStyle(t), gap = parseFloat(cs.columnGap) || 0, kids = [...t.children].filter(k => k !== s),
        chrome = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + kids.reduce((a, k) => a + k.getBoundingClientRect().width + gap, 0),
        full = names[i], tw = tm.measureText(full).width, room = out[i] - chrome - 2; if (room <= 0 || tw <= room) return;
      let k = 0; while (k < full.length && tm.measureText(full.slice(0, k + 1) + "…").width <= room) k++;
      let L = 0; names.forEach((m, j) => { if (j === i || m === full) return; let q = 0; while (q < m.length && q < full.length && m[q] === full[q]) q++; L = Math.max(L, q); });
      if (L < k || L > full.length - 4) return;   // the visible start already tells them apart; or this name is (nearly) the start of another: its own start reads best
      let st = L; while (st > 0 && /[\p{L}\p{N}]/u.test(full[st - 1]) && L - st < 3) st--;   // keep a little of the shared word so the cut reads
      s.dataset.full = full; s.textContent = "…" + full.slice(st); });
  }
  function fit(room, snap) {   // returns the row's width: tabs, gaps and the +
    const ts = tabs(), n = ts.length; room = Math.max(ADD, room); whole(ts); row.style.maxWidth = room + "px"; if (!n || bar.hidden) return ADD;
    let free = room - ADD - 4 - TG * (n - 1), left = n; const w = ts.map(natural), out = [];
    for (const i of w.map((x, i) => i).sort((a, b) => w[a] - w[b])) { out[i] = Math.floor(Math.max(MINT, Math.min(w[i], free / left))); free -= out[i]; left--; }   // the narrow ones first, the rest share what is left
    if (snap) bar.classList.add("tb-snap"); ts.forEach((t, i) => { t.style.width = out[i] + "px"; }); twins(ts, w, out); if (snap) { bar.getBoundingClientRect(); bar.classList.remove("tb-snap"); }
    return Math.min(room, out.reduce((a, b) => a + b, 0) + TG * (n - 1) + 4 + ADD);
  }
  // ---- where everything stands
  let low = false;
  function place(snap) {
    if (typeof S === "undefined" || !S.tabs || !NX.split) return; const W = innerWidth, n = bar.hidden ? 0 : S.tabs.length, split = NX.split();
    const C = cols.getBoundingClientRect(), h = $("#home-pane").getBoundingClientRect(), side = split && n && h.height > C.height * .7 && h.width < C.width - 4, below = split && n && !side && h.top < C.top + C.height * .3 && h.bottom < C.bottom - 4,
      under = split && !side && !below && h.top > C.top + C.height * .1 && h.width > C.width * .7;   // Lumen in the lower half: the capsule stands at its top, centred (2026-12-09)
    let cl, cw, rl, rt = 10, ct = 10, two = false;
    if (side) { const noteLeft = h.left > C.left + 4, nl = noteLeft ? C.left : h.right + 1, nw = noteLeft ? h.left - 1 - C.left : C.right - h.right - 1; fit(nw - 2 * M, snap); cl = h.left + M; cw = h.width - 2 * M; rl = nl + M; }
    else if (below) { const r = fit(Math.min(W - 2 * M, 1100), snap); cw = Math.min(820, W - 2 * M); cl = (W - cw) / 2; rl = (W - r) / 2; rt = h.bottom + 8; }
    else if (under) { const r = fit(Math.min(W - 2 * M, 1100), snap); cw = Math.min(820, h.width - 2 * M); cl = h.left + (h.width - cw) / 2; rl = (W - r) / 2; ct = h.top + 10; }
    else if (n && W - 2 * M - GAP - 380 < MINT + ADD + 4) { two = true; cw = Math.min(820, W - 2 * M); cl = (W - cw) / 2; const r = fit(cw, snap); rl = (W - r) / 2; rt = ct + cap.offsetHeight + 4; }   // no room for one tab beside the capsule: the tabs take a line of their own under it (2026-12-09 QA: at 420px the row was 4px wide)
    else { const r = n ? fit(Math.min(W * .5, W - 2 * M - GAP - 380), snap) : fit(ADD); cw = Math.min(820, W - 2 * M - r - GAP); cl = (W - (cw + GAP + r)) / 2; rl = cl + cw + GAP; }
    document.body.classList.toggle("nx-cap-low", !!under); document.body.classList.toggle("nx-row-two", two);
    if (low !== below) { low = below; document.body.classList.toggle("nx-row-low", below); }
    document.body.classList.toggle("nx-row-tabs", n > 0);
    document.body.classList.toggle("nx-tight", cw < 420);
    // ‹ › stay at every width (2026-12-10, the user): a narrow capsule shortens the search box's hint instead (hint(), down to the magnifier alone)
    cap.style.top = ct === 10 ? "" : Math.round(ct) + "px"; cap.style.left = Math.round(cl) + "px"; cap.style.width = Math.round(cw) + "px"; row.style.left = Math.round(rl) + "px"; row.style.top = Math.round(rt) + "px";
  }
  NX.placeTop = place;
  // ---- the box's hint: the whole sentence when it fits, a short one when the capsule is narrow (2026-12-08, break-ui); a place's own hint (資料夾) is left alone; with no room even for 搜尋, only the magnifier. Its room is the box's width less its sides (an input's clientWidth had them taken off already, 2026-12-10: the words went too soon)
  const sb = $("#search"), PH = [T("搜尋頁面、筆記，或按 ⌘ + Enter 問 AI"), T("搜尋頁面或問 AI"), T("搜尋")], ctx = document.createElement("canvas").getContext("2d");
  const hint = () => { if (sb.placeholder && !PH.includes(sb.placeholder)) return; const st = getComputedStyle(sb); ctx.font = st.font; const room = sb.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - parseFloat(st.borderLeftWidth) - parseFloat(st.borderRightWidth) - 4, p = PH.find(x => ctx.measureText(x).width <= room) || ""; if (sb.placeholder !== p) sb.placeholder = p; };
  new ResizeObserver(hint).observe(sb);
  let seen = null;
  const rt0 = window.renderTabbar; window.renderTabbar = function () { rt0.apply(this, arguments);
    if (seen) tabs().forEach((el, i) => { if (!seen.has(S.tabs[i])) el.classList.add("nx-new"); }); seen = new Set(S.tabs);   // only a tab that was not there before arrives
    place(true); show(); navLater(); };   // new tab elements get their width before anyone measures them; a closed tab can leave a step with nothing to open
  // ---- more tabs than room (2026-12-08, break-ui): the open one is brought into view; the faded edges follow the scroll; a mouse wheel scrolls sideways
  function edges() { const m = bar.scrollWidth - bar.clientWidth; bar.classList.toggle("tb-l", m > 1 && bar.scrollLeft > 1); bar.classList.toggle("tb-r", m > 1 && bar.scrollLeft < m - 1); }
  function show() { const on = bar.querySelector(":scope > .tab.on"); if (on && bar.scrollWidth > bar.clientWidth + 1) { const b = bar.getBoundingClientRect(), r = on.getBoundingClientRect(), pad = Math.max(0, Math.min(24, (b.width - r.width) / 2));   // a tab nearly as wide as the row: centred, its × never under the fade
    if (r.left < b.left + pad) bar.scrollLeft -= b.left + pad - r.left; else if (r.right > b.right - pad) bar.scrollLeft += r.right - (b.right - pad); } edges(); }
  bar.addEventListener("scroll", edges, { passive: true });
  bar.addEventListener("wheel", e => { if (bar.scrollWidth <= bar.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); bar.scrollLeft += e.deltaY; }, { passive: false });
  addEventListener("resize", () => { place(); show(); }); new MutationObserver(() => { place(); navLater(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });   // split on or off changes which steps count
  new MutationObserver(() => place()).observe(cols, { attributes: true, attributeFilter: ["style"] });
  new MutationObserver(() => place()).observe(bar, { subtree: true, attributes: true, attributeFilter: ["data-t"] });   // the kind icon arrives after the tab is drawn: measure again with it
  // ---- one screen: it starts on Lumen AI; the tabs stay as the way back to the notes. A reload keeps what was on screen (home.js NX.restored); a fresh start opens the 預設頁面 setting's page.
  const start = () => { if (NX.showPlace && NX.atMap && typeof S !== "undefined" && S.tree && NX.split && NX.booted) { if (!NX.restored && !NX.atMap() && !NX.split() && NX.lsGet("start", 3) === 3) NX.showPlace("wiki"); place(true); navSync(); requestAnimationFrame(() => document.body.classList.add("nx-top-ready")); } else setTimeout(start, 200); }; start();
})();
