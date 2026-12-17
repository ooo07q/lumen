// 介面導覽 (the first-run tour, 2026-12-17; the question box in its card, 2026-12-18). The first time Lumen's own screen shows (a folder is open, the start screen and
// the 連接 AI dialog are gone), a frame goes from one control to the next, with one sentence beside it and 下一步 at the card's
// bottom right. 跳過 or Esc ends it; ended or finished, it does not start by itself again (localStorage "lumen.tour").
// 設定 › 介面導覽 plays it again. A step whose control is not on screen is left out. The frame is the light of the guide's
// 指給你看 (guide.css .gd-ring): the theme's own colour as a line, so every theme and mode has its own.
// The card holds a question box (the user, 2026-12-18: 「在導覽小卡裡直接問 AI」): the guide's passages are found without an AI;
// with one connected the answer is written in the card (guide.js NX.guide.tour: /api/guide/ask, /api/ai/poll), and each
// [c:key] in it is a button that moves the frame to that control; without one the passages are listed with 連接 AI.
// Motion: the frame and the card glide to the next control (240ms, --ease-in-out); they come and go as a menu does (150ms,
// opacity and scale .97); the keys (Enter, →, ←, Esc) move as the buttons do.
(() => {
  const $ = s => document.querySelector(s), SEEN = "lumen.tour", PAD = 6, GAP = 14;
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const STEPS = [
    { el: () => [$("#search-form")], say: () => KL("在搜尋框輸入名稱或問題來搜尋，按 {0} 會問 AI。", KEY("Mod+Enter")) },
    // (a new folder has no pages yet: the map shows 從哪裡開始？ alone, so the sentence says where the pages come from)
    { el: () => [[...document.querySelectorAll(".km .km-core")].find(vis)], say: () => [...document.querySelectorAll(".km .km-core")].find(vis)?.closest(".km-empty") ? T("用 AI 整理筆記之後，知識庫的頁面會顯示在地圖上。") : T("知識庫的頁面會顯示在地圖上，點擊名稱就能從那個頁面看起。") },
    { el: () => [$("#nx-logo")], say: () => T("點擊「Lumen」可以切換資料夾。") },
    { el: () => [$("#nx-home"), $("#nx-back"), $("#nx-fwd")], say: () => T("這三個按鈕是回首頁、上一頁和下一頁。") },
    { el: () => [$("#nx-split")], say: () => T("分割畫面讓分頁和地圖同時顯示。") },
    { el: () => [$("#nx-folders")], say: () => T("筆記、日記、附件和知識庫都在「資料夾」，網頁和檔案也從這裡加入。") },
    { el: () => [$("#nx-set")], say: () => T("主題顏色、語言和連接 AI 都在「設定」，介面導覽也能從這裡再看一次。") },
    { el: () => [document.querySelector("#nx-row .nx-add:not(.nx-chat)")], say: () => T("點擊「+」可以從最近開過的筆記再打開一篇，或搜尋別的筆記。") },
    { el: () => [document.querySelector("#nx-row .nx-chat")], say: () => T("點擊這個按鈕和 AI 對話。") },
  ];
  const EX = ["怎麼加入網頁？", "筆記怎麼變成地圖上的頁面？"];
  const P = { on: false, steps: [], i: 0, raf: 0, back: null, key: "", at: null, ask: 0, job: null };   // at: a control 指給你看 from an answer; ask: which question is current; job: the answer being written
  const back = document.createElement("div"), ring = document.createElement("div"), card = document.createElement("div");
  back.className = "tr-back"; ring.className = "tr-ring"; card.className = "tr-card";
  ring.setAttribute("aria-hidden", "true"); ring.innerHTML = "<i></i>";
  card.setAttribute("role", "dialog"); card.setAttribute("aria-label", T("介面導覽"));
  card.innerHTML = '<div class="tr-in"><p class="tr-say" aria-live="polite"></p>' +
    '<form class="tr-ask"><input class="tr-q" type="text" maxlength="200" autocomplete="off" spellcheck="false" placeholder="' + esc(T("問一個怎麼用 Lumen 的問題")) + '" aria-label="' + esc(T("問一個怎麼用 Lumen 的問題")) + '"></form>' +
    '<div class="tr-ex">' + EX.map(x => '<button type="button" data-tx="' + esc(T(x)) + '">' + esc(T(x)) + "</button>").join("") + '</div><div class="tr-a" aria-live="polite" hidden></div>' +
    '<div class="tr-acts"><button type="button" class="ghost" data-tr="skip">' + esc(T("跳過")) +
    '</button><span class="tr-n"></span><button type="button" class="primary" data-tr="next"></button></div></div>';
  back.hidden = ring.hidden = card.hidden = true;
  document.body.append(back, ring, card);
  const say = card.querySelector(".tr-say"), count = card.querySelector(".tr-n"), next = card.querySelector("[data-tr=next]"), skip = card.querySelector("[data-tr=skip]"),
    qi = card.querySelector(".tr-q"), ans = card.querySelector(".tr-a");

  const els = st => { if (P.at) { if (vis(P.at)) return [P.at]; P.at = null; card.classList.remove("pointing"); } return st.el().filter(vis); };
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
    const k = [b.left, b.top, b.width, b.height, innerWidth, innerHeight, P.i, ch].map(Math.round).join(",");
    if (k === P.key) return true;
    P.key = k;
    const one = els(st), cr = one.length === 1 ? parseFloat(getComputedStyle(one[0]).borderTopLeftRadius) || 0 : 999;
    ring.style.transform = "translate(" + b.left + "px," + b.top + "px)"; ring.style.width = b.width + "px"; ring.style.height = b.height + "px";
    ring.style.borderRadius = Math.min(cr + PAD, b.height / 2) + "px";
    // the card: under the control, or over it when the window ends first, or beside it; never past the window's edges. Where none
    // of them leaves the control clear (a big frame in a small window) the one that covers least is taken
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), cx = cl(b.left + b.width / 2 - cw / 2, 12, innerWidth - cw - 12), cy = cl(b.top + b.height / 2 - ch / 2, 12, innerHeight - ch - 12);
    const cand = [[cx, b.top + b.height + GAP, 1], [cx, b.top - GAP - ch, 0], [b.left + b.width + GAP, cy, 1], [b.left - GAP - cw, cy, 1]].map(([x, y, u]) => [cl(x, 12, innerWidth - cw - 12), cl(y, 12, innerHeight - ch - 12), u]);
    const cover = ([x, y]) => Math.max(0, Math.min(x + cw, b.left + b.width) - Math.max(x, b.left)) * Math.max(0, Math.min(y + ch, b.top + b.height) - Math.max(y, b.top));
    let best = cand[0]; for (const c of cand) if (cover(c) < cover(best) - 1) best = c;
    const [x, y] = best, under = best[1] >= b.top + b.height / 2 ? 1 : 0, side = best === cand[2] || best === cand[3];
    card.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
    card.querySelector(".tr-in").style.transformOrigin = Math.round(Math.max(0, Math.min(cw, b.left + b.width / 2 - x))) + "px " + (side ? "50%" : under ? "0" : "100%");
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
    P.i = i; clearAsk(); draw(); if (lost) follow();
  }

  // ---------- the question in the card: the guide's passages, and the AI's answer when one is connected (guide.js NX.guide.tour)
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const echo = q => '<p class="tr-q-echo">' + esc(q) + "</p>";
  const showA = h => { ans.innerHTML = h; ans.hidden = !h; P.key = ""; };
  function clearAsk(keep) {         // another step, or a new question: the one asked before is let go (and an answer still being written is stopped)
    P.ask++; if (P.job) { const id = P.job; P.job = null; window.api("/api/ai/stop", { id }).catch(() => {}); }
    P.at = null; card.classList.remove("pointing"); showA(""); if (!keep) qi.value = ""; P.key = "";
  }
  const aiOn = async () => {
    if (typeof CONN === "undefined") return false;
    if (!CONN.known) { try { setConn(await window.api("/api/connect/status")); } catch (e) {} }
    return !!(CONN.claude || CONN.chatgpt);
  };
  const connectBtn = () => '<div class="tr-a-acts"><button type="button" data-tr="connect">' + esc(T("連接 AI")) + "</button></div>";
  function noAI(q, hits) {          // no AI: the guide's passages, found without one, and the way to connect
    const seen = new Set(); hits = hits.filter(h => !seen.has(h.page) && seen.add(h.page)).slice(0, 3);     // one a page
    showA(echo(q) + (hits.length ? "<p>" + esc(T("說明裡相關的段落：")) + "</p>" + hits.map(h => '<p class="tr-hit"><button type="button" class="linkish" data-tp="' + esc(h.id) + '">' + esc(h.t === h.h ? h.t : h.t + " › " + h.h) + "</button><br>" +
      '<span class="muted">' + esc(h.x.match(/^.*?(?:[。！？!?]|\.(?=\s)|$)/s)[0]) + "</span></p>").join("") + '<p class="muted">' + esc(T("連接 AI 之後，這裡會直接回答。")) + "</p>" : "<p>" + esc(T("說明裡沒有寫到這件事。換個說法再問一次。")) + "</p>") + connectBtn());
  }
  async function ask(q) {
    q = q.trim(); const g = window.NX && NX.guide && NX.guide.tour;
    if (!q || !P.on || !g) return;
    clearAsk(true); const tok = P.ask, live = () => tok === P.ask && P.on;
    showA(echo(q) + '<p><span class="spin"></span></p>');
    let hits = []; try { hits = await g.find(q); } catch (e) {}
    if (!live()) return;
    let on = await aiOn(); if (!live()) return;
    let job = null;
    if (on && hits.length) {
      try { job = await g.ask(q, hits.map(h => h.id)); }
      catch (e) { if (!live()) return; if (e.data && e.data.connect) on = false; else return showA(echo(q) + "<p>" + esc(TS(e.message)) + "</p>"); }
    }
    if (!on) return noAI(q, hits);
    if (!job) return showA(echo(q) + "<p>" + esc(T("說明裡沒有寫到這件事。換個說法再問一次。")) + "</p>");
    P.job = job.id; let miss = 0, last = null;
    while (live()) {
      await sleep(250); if (!live()) return;
      let p; try { p = await window.api("/api/ai/poll?id=" + job.id); miss = 0; }
      catch (e) { if (!e.data && ++miss < 20) continue; P.job = null; return showA(echo(q) + "<p>" + esc(TS(e.message)) + "</p>"); }
      const key = p.status + "\n" + p.text;
      if (key !== last) { last = key; showA(echo(q) + (p.text ? '<div class="tr-a-txt">' + g.html(p.text) + "</div>" : "<p><span class=\"spin\"></span></p>") + (p.status === "error" && p.error ? "<p>" + esc(TS(p.error)) + "</p>" : "")); }
      if (p.status !== "running") { P.job = null; return; }
    }
  }
  function pointTo(key) {           // an answer names a control: the frame goes there; 下一步 goes on from the step it was on
    const g = NX.guide.tour, t = g.target(key);
    if (t.multi) { stop(); setTimeout(() => g.point(key), 60); return; }     // it takes several presses (a menu): the guide's light walks them
    ans.querySelectorAll(".tr-note").forEach(x => x.remove());
    if (!t.el || !vis(t.el)) { ans.insertAdjacentHTML("beforeend", '<p class="muted tr-note">' + esc(T("畫面上現在沒有這個按鈕。")) + "</p>"); P.key = ""; return; }
    P.at = t.el; card.classList.add("pointing"); P.key = ""; place();
  }

  function start() {
    if (P.on) return false;
    const steps = STEPS.filter(box);
    if (!steps.length) return false;
    const m = $("#menu"); if (m) m.hidden = true;
    P.on = true; P.steps = steps; P.i = 0; P.back = document.activeElement; clearAsk();
    for (const x of [back, ring, card]) { x.hidden = false; x.classList.remove("in"); x.classList.add("now"); }   // .now: placed at once, no glide from the last time
    draw(); void card.offsetWidth;
    for (const x of [back, ring, card]) { x.classList.remove("now"); x.classList.add("in"); }
    next.focus({ preventScroll: true }); follow();
    return true;
  }
  function stop() {
    if (!P.on) return;
    clearAsk(); P.on = false; cancelAnimationFrame(P.raf);
    try { localStorage.setItem(SEEN, "1"); } catch (e) {}
    for (const x of [back, ring, card]) x.classList.remove("in");
    back.hidden = true;            // the page takes clicks at once; the frame and the card fade out over it
    setTimeout(() => { if (!P.on) ring.hidden = card.hidden = true; }, 160);
    if (P.back && P.back.isConnected && P.back.focus) P.back.focus({ preventScroll: true });
  }
  card.addEventListener("click", e => {
    if (!P.on) return;   /* (not on the card fading out) */
    const t = e.target, b = t.closest("[data-tr]"), x = t.closest("[data-tx]"), c = t.closest("[data-gc]"), l = t.closest("[data-tp]");
    if (c) { e.preventDefault(); e.stopPropagation(); return pointTo(c.dataset.gc); }     // (the guide's own light would start on its own otherwise)
    if (x) { qi.value = x.dataset.tx; return ask(x.dataset.tx); }
    if (l) { const id = l.dataset.tp; stop(); return setTimeout(() => NX.guide.open({ k: "page", id: id.split(":")[0], hit: id }), 60); }
    if (!b) return;
    if (b.dataset.tr === "skip") stop();
    else if (b.dataset.tr === "connect") { stop(); setTimeout(() => showConnect(), 60); }
    else move(1);
  });
  card.querySelector(".tr-ask").addEventListener("submit", e => e.preventDefault());
  document.addEventListener("keydown", e => {
    if (!P.on || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
    const a = document.activeElement, eat = () => { e.preventDefault(); e.stopImmediatePropagation(); }, hit = b => { eat(); if (!e.repeat) { pressKey(b); b.click(); } };
    if (a === qi) {                // typing a question: only Enter (ask), Esc (end) and Tab are the tour's; the arrows and the rest are the box's
      if (e.key === "Enter") { eat(); ask(qi.value); }
      else if (e.key === "Escape") hit(skip);
      else if (e.key === "Tab") tab(e, eat);
      return;
    }
    if (e.key === "Escape") hit(skip);
    else if (e.key === "Tab") tab(e, eat);
    else if ((e.key === "Enter" || e.key === " ") && card.contains(a) && a.tagName === "BUTTON" && a !== next) { e.stopImmediatePropagation(); if (!e.repeat) pressKey(a); }   // the button's own press (a hint, 跳過, 連接 AI)
    else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") hit(next);
    else if (e.key === "ArrowLeft") { eat(); move(-1); }
  }, true);
  function tab(e, eat) {             // the keyboard stays in the card
    eat();
    const k = [...card.querySelectorAll("button, input")].filter(vis), i = k.indexOf(document.activeElement);
    k[(i + (e.shiftKey ? k.length - 1 : 1)) % k.length].focus({ preventScroll: true });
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
  NX.tour = { start, stop, on: () => P.on };
})();
