// 介面導覽 (the first-run tour, 2026-12-17). The first time Lumen's own screen shows (a folder is open, the start screen and
// the 連接 AI dialog are gone), a frame goes from one control to the next, with one sentence beside it and 下一步 at the card's
// bottom right. 跳過 or Esc ends it; ended or finished, it does not start by itself again (localStorage "lumen.tour").
// 設定 › 介面導覽 plays it again. A step whose control is not on screen is left out. The frame is the light of the guide's
// 指給你看 (guide.css .gd-ring): the theme's own colour as a line, so every theme and mode has its own.
// Every step also has one or two example questions about the control it frames (the user, 2026-12-18: the tour should show
// that the search box answers how to use Lumen). Pressing one types it into the real search box, as the person's own typing
// would: the guide's passages come up in the box's list and as the map's card (guide.js), no AI, no waiting. The frame then
// takes only the results (the map's card, else the box's list; the box stays dim but can be pressed and typed in), and the card stands clear of them.
// With no map on screen (a page or a note on the whole screen) there is no card to show the passage, so the same card stands in the
// middle of the main area (#58, the .tr-pass block below) and the list stays shut. The passage card and the tour's card never overlap: the tour's
// card stands beside the passage card at its full size, and where the window leaves no such place the passage card gives up size a step at a time
// (km.css .fit1-6, as it does for the map's own 下一步 block) and then leaves the middle (see natural/seat/avoid below). 下一步 goes on from the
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
  const P = { on: false, steps: [], i: 0, raf: 0, back: null, key: "", res: false, typed: "", solo: false };   // res: an example's results show; typed: the words the tour put in the box; solo: the passage stands as a card of its own (no map shows it)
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

  // ---------- the passage as a card of its own (#58): with no map on screen (a page in front, a note on the whole screen) there is
  // nothing to show the passage as the map's card, so the same card stands in the middle of the main area: the map's own classes
  // (.km-core, so km.css and every theme draw it), the same words and the same two buttons (open the passage, ask with the guide
  // alone: guide.js act), and the box's list stays shut. It is the tour's while the box holds the words the tour typed.
  const solo = document.createElement("div"), quick = $("#quick");
  solo.className = "tr-pass"; solo.hidden = true;
  solo.innerHTML = '<section class="km-core" aria-live="polite"><div class="km-t"></div><h1></h1><p></p><div class="km-acts"><button type="button" data-tp="open" data-fit="open"></button>' +
    '<button type="button" class="primary" data-tp="ask" data-fit="ask"></button></div><div class="km-sug"></div></section>';
  document.body.append(solo);
  const sc = solo.firstElementChild, SF = { open: q => KL("打開「{0}」的頁面", q), ask: q => KL("請 {0} 說明「{1}」", NX.ain(), q) };
  let sdata = null, sOut = 0, sKey = "", sdy = 0, AV = null, AVK = "", NAT = null;   // sdy: how far the card stands off the middle; AV: the tour's card as an obstacle (below)
  // the map's card answers when a map shows (an empty folder's map has no passage to show), or when the page is about to bring it up: with the main
  // page on screen but not as the map (the notes list), typing in the box takes the person to the map (km.js renderQuick)
  const mapShows = () => { const c = core(), at = !!NX.atMap && NX.atMap(); return at ? !!c && !c.closest(".km-empty") : !!NX.home && !!NX.home() && !(NX.folders && NX.folders.ownsBox && NX.folders.ownsBox()); };
  // the middle of the main area: the pane(s) of the tab and of the main page, as the map's middle is its pane's
  function pane() {
    const ps = [...document.querySelectorAll("section.center")].filter(vis).map(e => e.getBoundingClientRect());
    if (!ps.length) return { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const l = Math.min(...ps.map(r => r.left)), t = Math.min(...ps.map(r => r.top)), r = Math.max(...ps.map(r => r.right)), b = Math.max(...ps.map(r => r.bottom));
    return { left: l, top: t, width: r - l, height: b - t };
  }
  // a button that names the page stays on one line as the map's does while the card has its full size (km.js fitBtn): a long name ends in …, whole on hover
  function fitBtns(q) {
    const one = sc.offsetWidth >= 399, ch = [...q]; sc.classList.toggle("one-line", one);
    for (const b of sc.querySelectorAll("button[data-fit]")) {
      const put = n => { b.innerHTML = SF[b.dataset.fit](esc(n >= ch.length ? q : ch.slice(0, n).join("").trimEnd() + "…")); }, fits = () => b.scrollWidth <= b.clientWidth + 1;
      b.classList.remove("wrap"); b.title = ""; put(ch.length);
      if (!one || fits() || !b.clientWidth) continue;
      let lo = 1, hi = ch.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; put(m); if (fits()) lo = m; else hi = m - 1; }
      if (lo < Math.min(ch.length, 10)) { b.classList.add("wrap"); put(ch.length); continue; }
      put(lo); b.title = q;
    }
  }
  // the card's size follows the room as the map's does: --kn from the width (km.js), then it gives up a little at a time (km.css .fit1–6) until it
  // stands at the middle of the pane with nothing over or under it, the tour's card (AV) included; where no size does both, the size with nothing
  // overlapping and the card nearest the middle (km.js draw, the same rule); while the tour's card is in its way the last step (.fit6: no kind, no summary)
  // is the last resort: the card keeps its kind and the start of its passage and leaves the middle first
  const tall = e => e.offsetHeight + e.scrollHeight - e.clientHeight;      // its whole height, also what scrolls inside it
  const fitSet = (e, n) => { for (let i = 1; i <= 6; i++) e.classList.toggle("fit" + i, i <= n); };
  function layoutSolo() {
    const p = pane(), k = [p.left, p.top, p.width, p.height].map(Math.round).join(",") + "|" + (sdata ? sdata.id : "") + "|" + AVK;
    if (k === sKey) return; sKey = k;
    Object.assign(solo.style, { left: p.left + "px", top: p.top + "px", width: p.width + "px", height: p.height + "px" });
    solo.style.setProperty("--kn", Math.min(1, Math.max(0, (760 - p.width) / 100)).toFixed(3));
    if (!sdata) return;
    const q = sdata.title, H = p.height, av = AV && [AV[0] - p.left, AV[1] - p.top, AV[2] - p.left, AV[3] - p.top]; let best = null, tour = false;
    for (let n = 0; n <= 6; n++) {
      fitSet(sc, n); fitBtns(q);
      const h = tall(sc), w = sc.offsetWidth, hb = Math.min(h, H - 12) / 2, big = h > H - 12 ? 1 + Math.ceil((h - H + 12) / 16) : 0; let y = H / 2, hit = 0;
      if (av && p.width / 2 - w / 2 < av[2] && p.width / 2 + w / 2 > av[0] && y + hb > av[1] && y - hb < av[3]) {     // over the tour's card: above it or below it, as far as the pane allows
        const c = [av[1] - hb, av[3] + hb].filter(c => c - hb >= 5.5 && c + hb <= H - 5.5).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
        if (n === 0) tour = true;
        if (c == null) hit = 40; else { hit = 1; y = c; }
      }
      const bad = big + hit + (tour && n === 6 ? 20 : 0), off = Math.abs(y - H / 2);
      if (!best || bad < best.bad || bad === best.bad && off < best.off - 1) best = { n, bad, off, dy: y - H / 2 };
      if (!bad) break;
    }
    fitSet(sc, best.n); fitBtns(q); sdy = best.dy; solo.style.setProperty("--dy", sdy.toFixed(1) + "px");
  }
  // the card as the frame sees it: its place without the .97 it comes in with
  function soloRect() {
    layoutSolo();
    const w = solo.getBoundingClientRect(), cw = sc.offsetWidth, ch = sc.offsetHeight, x = w.left + w.width / 2, y = w.top + w.height / 2 + sdy;
    return { left: x - cw / 2, top: y - ch / 2, right: x + cw / 2, bottom: y + ch / 2 };
  }
  const rectOf = e => e === sc ? soloRect() : e.getBoundingClientRect();
  function showSolo(c) {          // c: guide.js card(): the passage that answers is hits[0]
    const h = c.hits[0], fresh = solo.hidden || !solo.classList.contains("in");
    clearTimeout(sOut); sdata = { id: h.id, title: h.t, raw: c.raw };
    sc.querySelector(".km-t").textContent = T("Lumen 使用說明"); sc.querySelector("h1").textContent = h.t; sc.querySelector("p").textContent = h.x;
    sc.classList.toggle("gd-weak", !!h.unsure); sc.classList.toggle("gd-weak2", h.unsure === 2);   // Jev below 0.8 / 0.6: its summary faint, as the map's card (km.js card)
    sc.querySelector(".km-sug").innerHTML = NX.tag(1, "Lumen") + " " + esc(T("只把說明和設定提供給 AI，不提供你的筆記。"));
    solo.hidden = false; sKey = ""; P.solo = true; P.key = ""; ring.classList.add("solo");
    layoutSolo();
    if (fresh) { solo.classList.remove("in"); void solo.offsetWidth; }
    solo.classList.add("in");
  }
  function hideSolo() {
    if (!P.solo && solo.hidden) return;
    P.solo = false; P.key = ""; solo.classList.remove("in"); ring.classList.remove("solo");
    clearTimeout(sOut); sOut = setTimeout(() => { if (!P.solo) { solo.hidden = true; sdata = null; sKey = ""; } }, OUT + 20);
  }
  // the card stands while the words are the tour's, no map shows the passage and there is a passage to show: no anchor (nothing to show), the box's list is the answer as before
  function syncSolo(again) {
    if (!P.on || !P.res || search.value !== P.typed) return P.solo && hideSolo();
    if (mapShows()) return P.solo && hideSolo();
    if (P.solo && !again) return;
    const c = window.NX && NX.guide && NX.guide.card ? NX.guide.card(P.typed) : null;
    if (c) showSolo(c); else if (P.solo) hideSolo();
  }
  // the box's list stays shut while the card stands, whoever opens it (the page asks again when Jev answers)
  const soloOn = () => P.on && P.solo && search.value === P.typed;
  if (quick) new MutationObserver(() => { if (soloOn() && !quick.hidden) quick.hidden = true; }).observe(quick, { attributes: true, attributeFilter: ["hidden"] });
  solo.addEventListener("mousedown", e => e.preventDefault());      // the box keeps its focus
  solo.addEventListener("click", e => {
    const b = e.target.closest("[data-tp]"); if (b && sdata) soloGo(b.dataset.tp);
  });
  function soloGo(kind) {
    const d = sdata; stop(true);
    if (kind === "open") NX.guide.act("pass", d.id);
    else { search.value = ""; search.dispatchEvent(new Event("input", { bubbles: true })); NX.guide.act("ask", null, d.raw); }      // asked with the guide alone, the box emptied, as the map's green button does
  }

  // what the frame goes around: the step's controls; while an example's results show, only the results (the map's card, else the card of its own, else the box's list)
  const els = st => P.res ? (P.solo ? [sc] : [core(), $("#quick")].filter(vis).slice(0, 1)) : st.el().filter(vis);
  // the frame around every control of the step (one box around the three of 回首頁, 上一頁, 下一頁)
  function box(st) {
    const rs = els(st).map(rectOf); if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
    return { left: l - PAD, top: t - PAD, width: r - l + PAD * 2, height: b - t + PAD * 2 };
  }
  // ---------- the passage card and the tour's card never overlap (#58). The tour's card stands where the passage card would be clear of it at its
  // full size (natural: no .fitN, the middle of its pane): under it, over it, or beside it. Where no such place is left (a small window) it
  // stands at the nearest edge, and the passage card makes room as it does for its own 下一步 block: it gives up a little size at a time and
  // then stands off the middle (solo: layoutSolo; the map: km.js asks NX.kmAvoid, see inside()). The tour's place does not follow the
  // passage card's size, so the two never wait for each other.
  const FRAME = 12;                       // what the passage card keeps clear of the tour's card: its frame (PAD) and the frame's glow
  function natural(e) {
    const r = e === sc ? pane() : e.closest(".km").getBoundingClientRect(), mid = [r.left + r.width / 2, r.top + r.height / 2];
    const k = [mid[0], mid[1], e.offsetWidth, e === sc ? 1 : 0, e.querySelector("h1").textContent, e.querySelector("p").textContent, innerWidth].join("|");
    if (NAT && NAT.k === k) return NAT.r;
    const had = [1, 2, 3, 4, 5, 6].filter(i => e.classList.contains("fit" + i)); fitSet(e, 0);
    const h = tall(e), w = e.offsetWidth; for (const i of had) e.classList.add("fit" + i);
    NAT = { k, r: { left: mid[0] - w / 2 - PAD, top: mid[1] - h / 2 - PAD, right: mid[0] + w / 2 + PAD, bottom: mid[1] + h / 2 + PAD } };
    return NAT.r;
  }
  // the tour's card beside the passage card at its full size, the first place of under, over, right, left that leaves it clear; else the top or the bottom edge, the one with the least over it
  function seat(nb, cw, ch) {
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), W = innerWidth, H = innerHeight, cx = nb.left + (nb.right - nb.left) / 2 - cw / 2, cy = nb.top + (nb.bottom - nb.top) / 2 - ch / 2;
    const cand = [[cx, nb.bottom + GAP], [cx, nb.top - GAP - ch], [nb.right + GAP, cy], [nb.left - GAP - cw, cy]].map(([x, y]) => [cl(x, 12, W - cw - 12), cl(y, 12, H - ch - 12)]);
    const cover = ([x, y]) => Math.max(0, Math.min(x + cw, nb.right) - Math.max(x, nb.left)) * Math.max(0, Math.min(y + ch, nb.bottom) - Math.max(y, nb.top));
    for (const c of cand) if (cover(c) < 1) return c;
    return cover(cand[1]) < cover(cand[0]) - 1 ? cand[1] : cand[0];       // the window ends first: at its top or bottom edge, where the passage card can stand clear above or below
  }
  function avoid(r) {                     // the map and the card of its own keep clear of this (null: nothing)
    const k = r ? r.map(Math.round).join() : ""; if (k === AVK) return;
    AVK = k; AV = r; sKey = "";
    if (!P.solo && NX.kmDraw) NX.kmDraw();
  }
  NX.kmAvoid = () => AV;
  // the passage card the step frames now: the map's card or the card of its own (the one thing the frame is around, and a card)
  const pass = st => { const e = els(st); return e.length === 1 && e[0].classList.contains("km-core") ? e[0] : null; };
  function place() {
    syncSolo();       // (the person went on typing: the box's list is theirs again; the map came up: its card answers)
    const st = P.steps[P.i]; if (!st) return false;
    const cw = card.offsetWidth, ch = card.offsetHeight, pe = pass(st), nb = pe && natural(pe), at = nb && seat(nb, cw, ch);
    avoid(at && [at[0] - FRAME, at[1] - FRAME, at[0] + cw + FRAME, at[1] + ch + FRAME]);
    const b = box(st);
    if (!b) return false;
    const k = [b.left, b.top, b.width, b.height, innerWidth, innerHeight, P.i, ch, P.res ? 1 : 0, P.solo ? 1 : 0, at ? at.map(Math.round).join() : ""].join(",");
    if (k === P.key) return true;
    P.key = k;
    const one = els(st), cr = P.solo ? parseFloat(getComputedStyle(sc).borderTopLeftRadius) || 16 : P.res ? 16 : one.length === 1 ? parseFloat(getComputedStyle(one[0]).borderTopLeftRadius) || 0 : 999;
    ring.style.transform = "translate(" + b.left + "px," + b.top + "px)"; ring.style.width = b.width + "px"; ring.style.height = b.height + "px";
    ring.style.borderRadius = Math.min(cr + PAD, b.height / 2) + "px";
    // the card: under the control, or over it when the window ends first, or beside it; never past the window's edges. Where none
    // of them leaves the control clear (a big frame in a small window) the one that covers least is taken. Beside a passage card: seat() above
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), cx = cl(b.left + b.width / 2 - cw / 2, 12, innerWidth - cw - 12), cy = cl(b.top + b.height / 2 - ch / 2, 12, innerHeight - ch - 12);
    const cand = [[cx, b.top + b.height + GAP], [cx, b.top - GAP - ch], [b.left + b.width + GAP, cy], [b.left - GAP - cw, cy]].map(([x, y]) => [cl(x, 12, innerWidth - cw - 12), cl(y, 12, innerHeight - ch - 12)]);
    const cover = ([x, y]) => Math.max(0, Math.min(x + cw, b.left + b.width) - Math.max(x, b.left)) * Math.max(0, Math.min(y + ch, b.top + b.height) - Math.max(y, b.top));
    let best = cand[0]; for (const c of cand) if (cover(c) < cover(best) - 1) best = c;
    const [x, y] = at || best, side = !at && (best === cand[2] || best === cand[3]), under = !at && best === cand[0] || !!at && y >= b.top + b.height - 1;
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
    syncSolo(true);
    search.focus({ preventScroll: true }); search.dispatchEvent(new Event("input", { bubbles: true }));
    if (P.solo && quick) quick.hidden = true;
  }
  // the words the tour put there go, and the list with them, if they are still the tour's
  function leaveRes(clear) {
    if (!P.res) return;
    hideSolo(); P.res = false; back.style.pointerEvents = ""; P.key = "";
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
    P.on = true; P.steps = steps; P.i = 0; P.back = document.activeElement; P.res = false; P.typed = ""; P.solo = false;
    for (const x of [back, ring, card]) { x.hidden = false; x.classList.remove("in"); x.classList.add("now"); }   // .now: placed at once, no glide from the last time
    draw(); void card.offsetWidth;
    for (const x of [back, ring, card]) { x.classList.remove("now"); x.classList.add("in"); }
    next.focus({ preventScroll: true }); follow();
    return true;
  }
  function stop(keep) {            // keep: a result was pressed, the box is the person's now
    if (!P.on) return;
    leaveRes(!keep); hideSolo(); avoid(null); P.res = false; back.style.pointerEvents = ""; P.typed = "";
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
  const inside = t => !!t && t.nodeType === 1 && (card.contains(t) || !!t.closest("#search-form, #quick, .km .km-core, .tr-pass"));
  for (const n of ["pointerdown", "mousedown", "mouseup", "click", "dblclick", "contextmenu"]) document.addEventListener(n, e => {
    if (!P.on || !P.res || inside(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener("mousedown", e => {
    if (P.on && P.res && e.target.closest && e.target.closest("#quick .qi, .km .km-core") && !card.contains(e.target)) setTimeout(() => stop(true), 0);
  }, true);
  document.addEventListener("keydown", e => {
    if (!P.on || e.isComposing || e.keyCode === 229 || e.altKey) return;
    if (e.key === "Enter" && document.activeElement === search && soloOn() && sdata) {      // the card stands, so the box's list is shut: Enter does what the map's box does, for the card's two buttons: opens the passage (the lit row, guide.js), ⌘/Ctrl+Enter asks with it (km.js)
      e.preventDefault(); e.stopImmediatePropagation(); const ask = e.metaKey || e.ctrlKey;
      if (!e.repeat) { pressKey(sc.querySelector(ask ? ".primary" : "[data-tp=open]")); soloGo(ask ? "ask" : "open"); }
      return;
    }
    if (e.metaKey || e.ctrlKey) return;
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
