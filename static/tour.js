// 介面導覽 (the first-run tour, 2026-12-17). The first time Lumen's own screen shows (a folder is open, the start screen and
// the 連接 AI dialog are gone), a frame goes from one control to the next, with one sentence beside it and 下一步 at the card's
// bottom right. 跳過 or Esc ends it; ended or finished, it does not start by itself again (localStorage "lumen.tour").
// 設定 › 介面導覽 plays it again. A step whose control is not on screen is left out. The frame is the light of the guide's
// 指給你看 (guide.css .gd-ring): the theme's own colour as a line, so every theme and mode has its own.
// Every step also has one or two example questions about the control it frames (the user, 2026-12-18: the tour should show
// that the search box answers how to use Lumen). Pressing one types it into the real search box, as the person's own typing
// would: the guide's passages come up in the box's list and as the map's card (guide.js), no AI, no waiting. The frame then
// takes only the results (the map's card, else the box's list; the box stays dim but can be pressed and typed in), and the card stands clear of them. 下一步 goes on from the
// step as usual, and clears what the tour typed; ← goes back to the step's own frame. Pressing a result opens it as any search
// does, and ends the tour like 跳過 (the words stay then, as they do after any search).
// Motion: the frame and the card glide to the next control (240ms, --ease-in-out); they come in as a menu does (150ms,
// opacity and scale .97) and go out in 100ms; the keys (Enter, →, ←, Esc) move as the buttons do.
(() => {
  const $ = s => document.querySelector(s), SEEN = "lumen.tour", PAD = 6, GAP = 14, OUT = 100;
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const core = () => [...document.querySelectorAll(".km .km-core")].find(vis);
  // ex: the example questions of the step, each about what the step frames (none of them is another step's); every one finds
  // the guide's passages in every language (checked with /api/guide/find?gate=1, 2026-12-18)
  const TRY = "試試看：", ASK = "在搜尋框問：";
  // the passage that answers each example: [page id, section heading, words in the paragraph], in the Traditional Chinese manual
  // (static/guide/manual.json), found again each time (the manual is rebuilt from the spec pages, so no position is kept here);
  // the other languages' manuals have the same shape, and nav_tour.mjs checks all four. Not found: the box searches as usual.
  const ANCHOR = {
    "怎麼用搜尋框找筆記？": ["top", "最上面那一列", "膠囊變窄時縮成"], "怎麼問 AI？": ["ask", "問 AI", "輸入的字。只按 Enter 不會問"],
    "地圖上的頁面怎麼看？": ["home", "畫面：首頁地圖", "首頁不放清單，放你常看的頁面"], "筆記怎麼變成地圖上的頁面？": ["job", "整理進知識庫、檢查知識庫、儲存進知識庫", "筆記上方那一行的"],
    "怎麼切換資料夾？": ["top", "最上面那一列", "滑過去寫「正在使用：」"], "怎麼回上一頁？": ["top", "最上面那一列", "上一頁、下一頁，接在"],
    "怎麼分割畫面？": ["tabs", "分割畫面", "主頁面（地圖）一邊，目前的分頁一邊"], "怎麼加入網頁？": ["folders", "資料夾面板", "貼上網址按 Enter，Lumen 讀取那個網頁"],
    "怎麼加入檔案？": ["folders", "資料夾面板", "右上的按鈕跟著所在的地方變"], "怎麼連接 AI？": ["prefs", "連接 AI…", "要使用 AI 功能，需要連接 Claude Code 或 ChatGPT"],
    "怎麼換主題顏色？": ["prefs", "一般", "主題：一行顯示目前的配色"], "怎麼再打開一篇筆記？": ["top", "最上面那一列", "最近打開過、現在沒開著的筆記"],
    "怎麼和 AI 對話？": ["top", "最上面那一列", "打開對話分頁，游標直接放進輸入框"],
  };
  const locate = (man, a) => { const pg = man && man.pages.find(p => p.id === a[0]); if (!pg) return null;
    for (let si = 0; si < pg.secs.length; si++) if (pg.secs[si].h === a[1]) { const xi = pg.secs[si].x.findIndex(x => x.includes(a[2])); if (xi >= 0) return a[0] + ":" + si + ":" + xi; }
    return null; };
  let ZH = null;
  const zhManual = () => ZH || (ZH = fetch("/guide/manual.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null));
  async function pin(zh, typed) {     // the passage goes in as the answer to the words about to be typed (guide.js pin)
    try { const a = ANCHOR[zh], g = window.NX && NX.guide && NX.guide.pin; if (!a || !g) return; const id = locate(await zhManual(), a); if (id) await g(typed, id); } catch (e) {}
  }
  const STEPS = [
    { el: () => [$("#search-form")], say: () => T("在搜尋框輸入名稱或問題來搜尋，也能查 Lumen 的使用說明。"), lead: TRY, ex: ["怎麼用搜尋框找筆記？", "怎麼問 AI？"] },
    // (a new folder has no pages yet: the map shows 從哪裡開始？ alone, so the sentence says where the pages come from)
    { el: () => [core()], say: () => core()?.closest(".km-empty") ? T("用 AI 整理筆記之後，知識庫的頁面會顯示在地圖上。") : T("知識庫的頁面會顯示在地圖上，點擊名稱就能從那個頁面看起。"), lead: ASK, ex: ["地圖上的頁面怎麼看？", "筆記怎麼變成地圖上的頁面？"] },
    { el: () => [$("#nx-logo")], say: () => T("點擊「Lumen」可以切換資料夾。"), lead: ASK, ex: ["怎麼切換資料夾？"] },
    { el: () => [$("#nx-home"), $("#nx-back"), $("#nx-fwd")], say: () => T("這三個按鈕是回首頁、上一頁和下一頁。"), lead: ASK, ex: ["怎麼回上一頁？"] },
    { el: () => [$("#nx-split")], say: () => T("分割畫面讓分頁和地圖同時顯示。"), lead: ASK, ex: ["怎麼分割畫面？"] },
    { el: () => [$("#nx-folders")], say: () => T("筆記、日記、附件和知識庫都在「資料夾」，網頁和檔案也從這裡加入。"), lead: ASK, ex: ["怎麼加入網頁？", "怎麼加入檔案？"] },
    { el: () => [$("#nx-set")], say: () => T("主題顏色、語言和連接 AI 都在「設定」，介面導覽也能從這裡再看一次。"), lead: ASK, ex: ["怎麼連接 AI？", "怎麼換主題顏色？"] },
    { el: () => [document.querySelector("#nx-row .nx-add:not(.nx-chat)")], say: () => T("點擊「+」可以從最近開過的筆記再打開一篇，或搜尋別的筆記。"), lead: ASK, ex: ["怎麼再打開一篇筆記？"] },
    { el: () => [document.querySelector("#nx-row .nx-chat")], say: () => T("點擊這個按鈕和 AI 對話。"), lead: ASK, ex: ["怎麼和 AI 對話？"] },
  ];
  const P = { on: false, steps: [], i: 0, raf: 0, back: null, key: "", res: false, typed: "" };   // res: an example's results show; typed: the words the tour put in the box
  const back = document.createElement("div"), ring = document.createElement("div"), card = document.createElement("div");
  back.className = "tr-back"; ring.className = "tr-ring"; card.className = "tr-card";
  ring.setAttribute("aria-hidden", "true"); ring.innerHTML = "<i></i>";
  card.setAttribute("role", "dialog"); card.setAttribute("aria-label", T("介面導覽"));
  card.innerHTML = '<div class="tr-in"><p class="tr-say" aria-live="polite"></p><div class="tr-try" hidden><p class="tr-lead"></p><div class="tr-ex"></div></div>' +
    '<div class="tr-acts"><button type="button" class="ghost" data-tr="skip">' + esc(T("跳過")) +
    '</button><span class="tr-n"></span><button type="button" class="primary" data-tr="next"></button></div></div>';
  back.hidden = ring.hidden = card.hidden = true;
  document.body.append(back, ring, card);
  const say = card.querySelector(".tr-say"), count = card.querySelector(".tr-n"), next = card.querySelector("[data-tr=next]"), skip = card.querySelector("[data-tr=skip]"),
    tryBox = card.querySelector(".tr-try"), lead = card.querySelector(".tr-lead"), exs = card.querySelector(".tr-ex"), search = $("#search");

  // what the frame goes around: the step's controls; while an example's results show, only the results (the map's card, else the box's list)
  const els = st => P.res ? [core(), $("#quick")].filter(vis).slice(0, 1) : st.el().filter(vis);
  // the frame around every control of the step (one box around the three of 回首頁, 上一頁, 下一頁)
  function box(st) {
    const rs = els(st).map(e => e.getBoundingClientRect()); if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
    return { left: l - PAD, top: t - PAD, width: r - l + PAD * 2, height: b - t + PAD * 2 };
  }
  function place() {
    const st = P.steps[P.i], b = st && box(st);
    if (!b) return false;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const k = [b.left, b.top, b.width, b.height, innerWidth, innerHeight, P.i, ch, P.res ? 1 : 0].map(Math.round).join(",");
    if (k === P.key) return true;
    P.key = k;
    const one = els(st), cr = P.res ? 16 : one.length === 1 ? parseFloat(getComputedStyle(one[0]).borderTopLeftRadius) || 0 : 999;
    ring.style.transform = "translate(" + b.left + "px," + b.top + "px)"; ring.style.width = b.width + "px"; ring.style.height = b.height + "px";
    ring.style.borderRadius = Math.min(cr + PAD, b.height / 2) + "px";
    // the card: under the control, or over it when the window ends first, or beside it; never past the window's edges. Where none
    // of them leaves the control clear (a big frame in a small window) the one that covers least is taken
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), cx = cl(b.left + b.width / 2 - cw / 2, 12, innerWidth - cw - 12), cy = cl(b.top + b.height / 2 - ch / 2, 12, innerHeight - ch - 12);
    const cand = [[cx, b.top + b.height + GAP], [cx, b.top - GAP - ch], [b.left + b.width + GAP, cy], [b.left - GAP - cw, cy]].map(([x, y]) => [cl(x, 12, innerWidth - cw - 12), cl(y, 12, innerHeight - ch - 12)]);
    const cover = ([x, y]) => Math.max(0, Math.min(x + cw, b.left + b.width) - Math.max(x, b.left)) * Math.max(0, Math.min(y + ch, b.top + b.height) - Math.max(y, b.top));
    let best = cand[0]; for (const c of cand) if (cover(c) < cover(best) - 1) best = c;
    const [x, y] = best, side = best === cand[2] || best === cand[3], under = best === cand[0];
    card.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
    card.querySelector(".tr-in").style.transformOrigin = Math.round(Math.max(0, Math.min(cw, b.left + b.width / 2 - x))) + "px " + (side ? "50%" : under ? "0" : "100%");
    return true;
  }
  function draw() {
    const st = P.steps[P.i], last = P.i === P.steps.length - 1;
    say.textContent = st.say(); count.textContent = (P.i + 1) + " / " + P.steps.length; next.textContent = last ? T("完成") : T("下一步");
    tryBox.hidden = !st.ex || !st.ex.length;
    if (!tryBox.hidden) { lead.textContent = T(st.lead); exs.innerHTML = st.ex.map(x => '<button type="button" data-zh="' + esc(x) + '" data-tx="' + esc(T(x)) + '">' + esc(T(x)) + "</button>").join(""); }
    P.key = ""; place();
  }
  function follow() {              // the window is resized, the map settles, the list comes in: the frame stays on its control
    cancelAnimationFrame(P.raf);
    const go = () => { if (!P.on) return; if (!place()) { move(1, true); return; } P.raf = requestAnimationFrame(go); };
    P.raf = requestAnimationFrame(go);
  }
  // an example's question in the real box, as typing it would put it there: the list and the map's card come up as they always do
  async function tryEx(q, zh) {
    if (!search || !P.on) return;
    await pin(zh, q); if (!P.on) return;
    P.typed = search.value = q; P.res = true; back.style.pointerEvents = "none"; P.key = "";   // the list is the page's: it takes the presses (gate below)
    search.focus({ preventScroll: true }); search.dispatchEvent(new Event("input", { bubbles: true }));
  }
  // the words the tour put there go, and the list with them, if they are still the tour's
  function leaveRes(clear) {
    if (!P.res) return;
    P.res = false; back.style.pointerEvents = ""; P.key = "";
    if (clear && search.value === P.typed) { search.value = ""; search.dispatchEvent(new Event("input", { bubbles: true })); }
    if (clear) { const q = $("#quick"); if (q) q.hidden = true; search.blur(); }
    P.typed = "";
  }
  // to the next step whose control is on screen (d: 1 or -1); past the last one the tour is done
  function move(d, lost) {
    leaveRes(true);
    let i = P.i + d;
    while (i >= 0 && i < P.steps.length && !box(P.steps[i])) i += d;
    if (i < 0) { if (lost) stop(); return; }
    if (i >= P.steps.length) return stop();
    P.i = i; draw(); if (lost) follow();
  }
  function start() {
    if (P.on) return false;
    const steps = STEPS.filter(box);
    if (!steps.length) return false;
    const m = $("#menu"); if (m) m.hidden = true;
    P.on = true; P.steps = steps; P.i = 0; P.back = document.activeElement; P.res = false; P.typed = "";
    for (const x of [back, ring, card]) { x.hidden = false; x.classList.remove("in"); x.classList.add("now"); }   // .now: placed at once, no glide from the last time
    draw(); void card.offsetWidth;
    for (const x of [back, ring, card]) { x.classList.remove("now"); x.classList.add("in"); }
    next.focus({ preventScroll: true }); follow();
    return true;
  }
  function stop(keep) {            // keep: a result was pressed, the box is the person's now
    if (!P.on) return;
    leaveRes(!keep); P.res = false; back.style.pointerEvents = ""; P.typed = "";
    P.on = false; cancelAnimationFrame(P.raf);
    try { localStorage.setItem(SEEN, "1"); } catch (e) {}
    for (const x of [back, ring, card]) x.classList.remove("in");
    back.hidden = true;            // the page takes clicks at once; the frame and the card fade out over it
    setTimeout(() => { if (!P.on) ring.hidden = card.hidden = true; }, OUT + 20);
    if (!keep && P.back && P.back.isConnected && P.back.focus && P.back !== search) P.back.focus({ preventScroll: true });
  }
  card.addEventListener("mousedown", e => { if (P.res) e.preventDefault(); });      // the box keeps its focus, so its list stays
  card.addEventListener("click", e => {
    if (!P.on) return;   /* (not on the card fading out) */
    const b = e.target.closest("[data-tr]"), x = e.target.closest("[data-tx]");
    if (x) return tryEx(x.dataset.tx, x.dataset.zh);
    if (!b) return;
    if (b.dataset.tr === "skip") stop(); else move(1);
  });
  // while a list shows the page is still not pressed, except the box, its list and the map's card; a result pressed ends the tour
  const inside = t => !!t && t.nodeType === 1 && (card.contains(t) || !!t.closest("#search-form, #quick, .km .km-core"));
  for (const n of ["pointerdown", "mousedown", "mouseup", "click", "dblclick", "contextmenu"]) document.addEventListener(n, e => {
    if (!P.on || !P.res || inside(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener("mousedown", e => {
    if (P.on && P.res && e.target.closest && e.target.closest("#quick .qi, .km .km-core") && !card.contains(e.target)) setTimeout(() => stop(true), 0);
  }, true);
  document.addEventListener("keydown", e => {
    if (!P.on || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
    const a = document.activeElement, eat = () => { e.preventDefault(); e.stopImmediatePropagation(); }, hit = b => { eat(); if (!e.repeat) { pressKey(b); b.click(); } };
    if (a === search) {            // the person's own box: once they have typed in it, arrows, typing and Enter are its own (Enter opens what is lit, and ends the tour); Esc and Tab are the tour's
      if (e.key === "Escape") hit(skip);
      else if (e.key === "Tab") tab(e, eat);
      else if (P.res && search.value === P.typed && e.key === "ArrowLeft") { eat(); leaveRes(true); next.focus({ preventScroll: true }); }   // the words are still the tour's: its keys
      else if (P.res && search.value === P.typed && e.key === "ArrowRight") { eat(); move(1); }
      else if (e.key === "Enter") setTimeout(() => stop(true), 0);
      return;
    }
    if (e.key === "Escape") hit(skip);
    else if (e.key === "Tab") tab(e, eat);
    else if ((e.key === "Enter" || e.key === " ") && card.contains(a) && a.tagName === "BUTTON" && a !== next) { e.stopImmediatePropagation(); if (!e.repeat) pressKey(a); }   // the button's own press (an example, 跳過)
    else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") hit(next);
    else if (e.key === "ArrowLeft") { eat(); if (P.res) { leaveRes(true); next.focus({ preventScroll: true }); } else move(-1); }   // from an example's results: back to the step's own frame
  }, true);
  function tab(e, eat) {             // the keyboard stays in the card
    eat();
    const k = [...card.querySelectorAll("button")].filter(vis), i = k.indexOf(document.activeElement);
    k[i < 0 ? (e.shiftKey ? k.length - 1 : 0) : (i + (e.shiftKey ? k.length - 1 : 1)) % k.length].focus({ preventScroll: true });
  }

  // ---------- the first time: once Lumen's own screen is there and nothing stands over it
  const seen = () => { try { return localStorage.getItem(SEEN) === "1"; } catch (e) { return true; } };
  const clear = () => typeof S !== "undefined" && S.tree && $("#start").hidden && $("#modal").hidden && !vis($("#connect")) && !document.hidden;
  if (!seen() && !navigator.webdriver) {     // (a browser driven by a test is no first visit)
    let calm = 0;
    const t = setInterval(() => {
      if (seen() || P.on) return clearInterval(t);
      calm = clear() ? calm + 1 : 0;
      if (calm >= 3 && start()) clearInterval(t);     // the screen has stood for a moment: the map has drawn
    }, 400);
  }
  window.NX = window.NX || {};
  NX.tour = { start, stop, on: () => P.on, anchors: ANCHOR, locate };
})();
