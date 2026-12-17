// 介面導覽 (the first-run tour, 2026-12-17). The first time Lumen's own screen shows (a folder is open, the start screen and
// the 連接 AI dialog are gone), a frame goes from one control to the next, with one sentence beside it and 下一步 at the card's
// bottom right. 跳過 or Esc ends it; ended or finished, it does not start by itself again (localStorage "lumen.tour").
// 設定 › 介面導覽 plays it again. A step whose control is not on screen is left out. The frame is the light of the guide's
// 指給你看 (guide.css .gd-ring): the theme's own colour as a line, so every theme and mode has its own.
// Motion: the frame and the card glide to the next control (240ms, --ease-in-out); they come and go as a menu does (150ms,
// opacity and scale .97); the keys (Enter, →, ←, Esc) move as the buttons do.
(() => {
  const $ = s => document.querySelector(s), SEEN = "lumen.tour", PAD = 6, GAP = 14;
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const STEPS = [
    // (a new folder has no pages yet: the map shows 從哪裡開始？ alone, so the sentence says where the pages come from)
    { el: () => [[...document.querySelectorAll(".km .km-core")].find(vis)], say: () => [...document.querySelectorAll(".km .km-core")].find(vis)?.closest(".km-empty") ? T("用 AI 整理筆記之後，知識庫的頁面會顯示在地圖上。") : T("知識庫的頁面會顯示在地圖上，點擊名稱就能從那個頁面看起。") },
    { el: () => [$("#nx-logo")], say: () => T("點擊「Lumen」可以切換資料夾。") },
    { el: () => [$("#nx-home"), $("#nx-back"), $("#nx-fwd")], say: () => T("這三個按鈕是回首頁、上一頁和下一頁。") },
    { el: () => [$("#search-form")], say: () => KL("在搜尋框輸入名稱或問題來搜尋，按 {0} 會問 AI。", KEY("Mod+Enter")) },
    { el: () => [$("#nx-split")], say: () => T("分割畫面讓分頁和地圖同時顯示。") },
    { el: () => [$("#nx-folders")], say: () => T("筆記、日記、附件和知識庫都在「資料夾」，網頁和檔案也從這裡加入。") },
    { el: () => [$("#nx-set")], say: () => T("主題顏色、語言和連接 AI 都在「設定」，介面導覽也能從這裡再看一次。") },
    { el: () => [document.querySelector("#nx-row .nx-add:not(.nx-chat)")], say: () => T("點擊「+」可以再打開一篇筆記。") },
    { el: () => [document.querySelector("#nx-row .nx-chat")], say: () => T("點擊這個按鈕和 AI 對話。") },
  ];
  const P = { on: false, steps: [], i: 0, raf: 0, back: null, key: "" };
  const back = document.createElement("div"), ring = document.createElement("div"), card = document.createElement("div");
  back.className = "tr-back"; ring.className = "tr-ring"; card.className = "tr-card";
  ring.setAttribute("aria-hidden", "true"); ring.innerHTML = "<i></i>";
  card.setAttribute("role", "dialog"); card.setAttribute("aria-label", T("介面導覽"));
  card.innerHTML = '<div class="tr-in"><p class="tr-say" aria-live="polite"></p><div class="tr-acts"><button type="button" class="ghost" data-tr="skip">' + esc(T("跳過")) +
    '</button><span class="tr-n"></span><button type="button" class="primary" data-tr="next"></button></div></div>';
  back.hidden = ring.hidden = card.hidden = true;
  document.body.append(back, ring, card);
  const say = card.querySelector(".tr-say"), count = card.querySelector(".tr-n"), next = card.querySelector("[data-tr=next]");

  const els = st => st.el().filter(vis);
  // the frame around every control of the step (one box around the three of 回首頁, 上一頁, 下一頁)
  function box(st) {
    const rs = els(st).map(e => e.getBoundingClientRect()); if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
    return { left: l - PAD, top: t - PAD, width: r - l + PAD * 2, height: b - t + PAD * 2 };
  }
  function place() {
    const st = P.steps[P.i], b = st && box(st);
    if (!b) return false;
    const k = [b.left, b.top, b.width, b.height, innerWidth, innerHeight, P.i].map(Math.round).join(",");
    if (k === P.key) return true;
    P.key = k;
    const one = els(st), cr = one.length === 1 ? parseFloat(getComputedStyle(one[0]).borderTopLeftRadius) || 0 : 999;
    ring.style.transform = "translate(" + b.left + "px," + b.top + "px)"; ring.style.width = b.width + "px"; ring.style.height = b.height + "px";
    ring.style.borderRadius = Math.min(cr + PAD, b.height / 2) + "px";
    // the card: under the control, or over it when the window ends first; never past the window's edges
    const cw = card.offsetWidth, ch = card.offsetHeight, under = b.top + b.height + GAP + ch <= innerHeight - 12 || b.top - GAP - ch < 12;
    const x = Math.max(12, Math.min(innerWidth - cw - 12, b.left + b.width / 2 - cw / 2));
    const y = Math.max(12, Math.min(innerHeight - ch - 12, under ? b.top + b.height + GAP : b.top - GAP - ch));
    card.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
    card.querySelector(".tr-in").style.transformOrigin = Math.round(Math.max(0, Math.min(cw, b.left + b.width / 2 - x))) + "px " + (under ? "0" : "100%");
    return true;
  }
  function draw() {
    const last = P.i === P.steps.length - 1;
    say.textContent = P.steps[P.i].say(); count.textContent = (P.i + 1) + " / " + P.steps.length; next.textContent = last ? T("完成") : T("下一步");
    P.key = ""; place();
  }
  function follow() {              // the window is resized, the map settles: the frame stays on its control
    cancelAnimationFrame(P.raf);
    const go = () => { if (!P.on) return; if (!place()) { move(1, true); return; } P.raf = requestAnimationFrame(go); };
    P.raf = requestAnimationFrame(go);
  }
  // to the next step whose control is on screen (d: 1 or -1); past the last one the tour is done
  function move(d, lost) {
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
    P.on = true; P.steps = steps; P.i = 0; P.back = document.activeElement;
    for (const x of [back, ring, card]) { x.hidden = false; x.classList.remove("in"); x.classList.add("now"); }   // .now: placed at once, no glide from the last time
    draw(); void card.offsetWidth;
    for (const x of [back, ring, card]) { x.classList.remove("now"); x.classList.add("in"); }
    next.focus({ preventScroll: true }); follow();
    return true;
  }
  function stop() {
    if (!P.on) return;
    P.on = false; cancelAnimationFrame(P.raf);
    try { localStorage.setItem(SEEN, "1"); } catch (e) {}
    for (const x of [back, ring, card]) x.classList.remove("in");
    back.hidden = true;            // the page takes clicks at once; the frame and the card fade out over it
    setTimeout(() => { if (!P.on) ring.hidden = card.hidden = true; }, 160);
    if (P.back && P.back.isConnected && P.back.focus) P.back.focus({ preventScroll: true });
  }
  card.addEventListener("click", e => { const b = e.target.closest("[data-tr]"); if (!b || !P.on) return;   /* (not on the card fading out) */ if (b.dataset.tr === "skip") stop(); else move(1); });
  document.addEventListener("keydown", e => {
    if (!P.on || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
    const skip = card.querySelector("[data-tr=skip]"), hit = b => { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { pressKey(b); b.click(); } };
    if (e.key === "Escape") hit(skip);
    else if (e.key === "ArrowRight" || ((e.key === "Enter" || e.key === " ") && document.activeElement !== skip)) hit(next);
    else if (e.key === "Enter" || e.key === " ") hit(skip);
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); move(-1); }
    else if (e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); (document.activeElement === next ? skip : next).focus({ preventScroll: true }); }   // the keyboard stays in the card
  }, true);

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
  NX.tour = { start, stop, on: () => P.on };
})();
