window.NX = Object.assign(window.NX || {}, { sync() {}, chat() {} });
// Two main screens, each can be the page Lumen opens on.
// 筆記: write notes, the journal, look at attachments. 知識庫: ask it, search it, walk it.
// A small character (Lumen) lives on every screen and shows the three layers at work:
// layer 1 (on this Mac) runs on this Mac on every pause; layer 2 「Jev」 once per finished paragraph;
// layer 3 (Claude or ChatGPT) only when you press, with an estimate of the tokens it will use.
(() => {
  const NAMES = { 2: T("筆記"), 3: "Lumen AI" }, VIEWS = [2, 3];   // 問答 is part of 知識庫
  let CHAT = false;                                    // 知識庫 is showing the conversation instead of the map
  let SPLIT = false; const host = () => $(SPLIT ? "#home" : "#view");   // split: the main screen stands in its own pane, the note keeps #view
  let V = 3, HOME = true, PL = null, seq = 0, BRAIN = null;
  const orig = { renderView, openNote, activate, showRight, loadPanel, renderAI };
  const lsGet = (k, d) => { try { const v = localStorage.getItem("proto." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem("proto." + k, JSON.stringify(v)); } catch (e) {} };
  const brain = async () => BRAIN || (BRAIN = await api("/api/home/brain"));
  const TYPE = { concept: T("概念"), entity: T("人物・實體"), source: T("來源"), analysis: T("分析") };
  const still = () => false;   // everything moves, whatever Reduce Motion says (the user's choice)
  // what Lumen and Jev find pops in the way the settings menu does (opacity + scale 0.97 → 1, 150ms, the strong ease-out),
  // growing from the left where its label is. Only what is new pops: the same results drawn again stay still.
  const POP_IN = "#q-t1,#q-t2,#q-t3,#q-note,#q-mode,#q-next,#q-rest,#k-jev,#pal-body,#pal-next,#pal-t1b,#pal-t2,#pal-t3,#a-jev";
  const SHOWN = new Map();   // box id -> what it showed last (boxes are often rebuilt, so remember by id)
  new MutationObserver(recs => {
    for (const r of recs) {
      if (!r.target.matches || !r.target.matches(POP_IN)) continue;
      const was = SHOWN.get(r.target.id) || new Set();
      [...r.removedNodes].forEach(n => was.add(n.textContent.trim()));
      SHOWN.set(r.target.id, new Set([...r.target.children].map(n => n.textContent.trim())));
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1 || !n.textContent.trim() || was.has(n.textContent.trim())) continue;
        n.style.transformOrigin = "left center";
        n.animate([{ opacity: 0, transform: "scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 150, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  // ---------- home on / off
  function setCols(leftOff, rightOff) { L.leftOff = leftOff; L.rightOff = rightOff; applyLayout(); railSync(); }
  function homeCols() { setCols(true, true); }
  function enterHome() {
    if (!HOME) PL = { left: L.leftOff, right: L.rightOff };
    HOME = true; document.body.classList.add("proto-home");
    document.body.classList.remove("proto-v1", "proto-v2", "proto-v3"); document.body.classList.add("proto-v" + V);
    homeCols(); renderHome(); homeBtn();
  }
  function leaveHome() {
    if (!HOME || SPLIT) return;
    HOME = false; document.body.classList.remove("proto-home", "proto-chat");
    const ai = $("#ai");
    if (ai.parentElement !== $(".right")) {
      $(".right").appendChild(ai); AI.ctx = undefined;
      S.rtab = "note"; ai.hidden = true; $("#panel").hidden = false;   // back from a chat: what is under the note shows again
      document.querySelectorAll(".rtabs button").forEach(b => b.classList.toggle("on", b.dataset.rtab === S.rtab));
    }
    if (PL) setCols(PL.left, PL.right); else setCols(false, false);
    homeBtn(); railMark();
  }
  window.renderView = function () {
    if (SPLIT && !tab()) setSplit(false, "home");
    if (SPLIT) { if (!$("#ph-chat") && !($("#ph") && host().dataset.shown === "home" + V)) renderHome(); return orig.renderView(); }
    if (HOME || !tab()) {
      if (!HOME) { HOME = true; document.body.classList.add("proto-home"); homeBtn(); }
      if ($("#ph-chat") || ($("#ph") && $("#view").dataset.shown === "home" + V)) return;   // a redraw mustn't wipe what you typed
      return renderHome();
    }
    return orig.renderView();
  };
  function setSplit(on, keep) {                                      // both sides stay as they are: what is on screen moves, nothing is drawn again
    if (on === SPLIT || (on && !tab())) return false;
    const v = $("#view"), h = $("#home"), move = (a, b) => { b.replaceChildren(...a.childNodes); b.dataset.shown = a.dataset.shown || ""; a.dataset.shown = ""; };
    if (on) {
      if (HOME) { move(v, h); SPLIT = true; v.dataset.tab = ""; orig.renderView(); orig.loadPanel(); } else { SPLIT = true; enterHome(); }
    } else if (keep === "note") { SPLIT = false; leaveHome(); seq++; h.replaceChildren(); h.dataset.shown = ""; navRecord(); }
    else { if (tab()) stash(); v.replaceChildren(); panelWait++; SPLIT = false; move(h, v); v.dataset.tab = ""; }
    document.body.classList.toggle("nx-split", SPLIT); return true;
  }
  window.loadPanel = function (f) { if (HOME && !SPLIT) return; return orig.loadPanel(f); };
  window.openNote = function (p, o) { if (!(o && o.background)) leaveHome(); return orig.openNote(p, o); };   // in the background: the main screen stays (split() opens one this way first)
  window.activate = function (i, push) { leaveHome(); return orig.activate(i, push); };
  window.showRight = function (name) {
    if (HOME && name === "ai") { if (V === 3) chatMode(); else if (V === 2 && $("#pal-chat")) palChat(); return; }
    return orig.showRight(name);
  };

  // the rail: each place goes to its main screen (Lumen opens on the one you chose). There is no 首頁 button.
  const homeBtn = () => {};
  // the places can be put in any order: drag one up or down (it follows the pointer exactly; the others make room),
  // or Alt+↑/↓ on a focused one. The order is saved, and the tabs at the top of each main screen follow it.
  const PLACES = ["journal", "raw", "assets", "wiki"];
  const railOrder = () => { const o = lsGet("railOrder", PLACES).filter(k => PLACES.includes(k)); return o.concat(PLACES.filter(k => !o.includes(k))); };
  function applyRailOrder() { let at = $("#rail .rail-line"); for (const k of railOrder()) { const b = $('#rail [data-go="' + k + '"]'); if (!b) continue; at.after(b); at = b; } }
  function saveRailOrder(o) { lsSet("railOrder", o); applyRailOrder(); railMark(); const t = $("#place-tabs"); if (t) t.outerHTML = placeTabs(); }
  applyRailOrder();
  PLACES.forEach(k => { const b = $('#rail [data-go="' + k + '"]'); if (b) { b.title = T(b.title) + T(" · 拖曳可調整順序"); b.classList.add("rail-place"); } });
  let railDrag = null, eatClick = false;
  $("#rail").addEventListener("pointerdown", e => {
    const b = e.target.closest(".rail-place"); if (!b || e.button !== 0) return;
    const list = [...document.querySelectorAll("#rail .rail-place")];
    railDrag = { b, list, from: list.indexOf(b), y0: e.clientY, id: e.pointerId, on: false, step: b.offsetHeight + parseFloat(getComputedStyle($("#rail")).rowGap || 4) };
  });
  $("#rail").addEventListener("pointermove", e => {
    const d = railDrag; if (!d || e.pointerId !== d.id) return;
    let dy = e.clientY - d.y0;
    if (!d.on) { if (Math.abs(dy) < 5) return; d.on = true; d.b.setPointerCapture(d.id); $("#rail").classList.add("rail-sorting"); d.b.classList.add("rail-drag"); }
    const lo = -d.from * d.step, hi = (d.list.length - 1 - d.from) * d.step;       // past the ends it gives a little, then resists
    if (dy < lo) dy = lo + (dy - lo) * .2; if (dy > hi) dy = hi + (dy - hi) * .2;
    d.b.style.transform = "translateY(" + dy + "px)";                               // 1:1 with the pointer
    d.to = Math.max(0, Math.min(d.list.length - 1, d.from + Math.round(dy / d.step)));
    d.list.forEach((x, i) => { if (x === d.b) return;
      const shift = d.to > d.from && i > d.from && i <= d.to ? -d.step : d.to < d.from && i < d.from && i >= d.to ? d.step : 0;
      x.style.transform = shift ? "translateY(" + shift + "px)" : ""; });
  });
  function railDrop(e) {
    const d = railDrag; if (!d || (e && e.pointerId !== d.id)) return; railDrag = null;
    if (!d.on) return;
    eatClick = true; setTimeout(() => eatClick = false, 0);
    const to = d.to ?? d.from;
    d.b.classList.add("rail-settle"); d.b.style.transform = "translateY(" + (to - d.from) * d.step + "px)";   // settles into its slot
    const done = () => {
      d.b.removeEventListener("transitionend", done); clearTimeout(tm);
      $("#rail").classList.remove("rail-sorting"); d.b.classList.remove("rail-drag", "rail-settle");
      d.list.forEach(x => x.style.transform = "");
      const o = d.list.map(x => x.dataset.go); o.splice(to, 0, o.splice(d.from, 1)[0]); saveRailOrder(o);
    };
    const tm = setTimeout(done, 260); d.b.addEventListener("transitionend", done);
  }
  $("#rail").addEventListener("pointerup", railDrop); $("#rail").addEventListener("pointercancel", railDrop);
  window.addEventListener("click", e => { if (eatClick && e.target.closest("#rail")) { e.stopPropagation(); e.preventDefault(); eatClick = false; } }, true);
  $("#rail").addEventListener("keydown", e => {
    const b = e.target.closest(".rail-place"); if (!b || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault(); const o = railOrder(), i = o.indexOf(b.dataset.go), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (j < 0 || j >= o.length) return; o.splice(j, 0, o.splice(i, 1)[0]); saveRailOrder(o); b.focus();
  });
  // 知識庫 has its own box for finding pages and asking AI, so ⌘K goes there instead of the (hidden) top bar
  window.addEventListener("keydown", e => {
    if (!(HOME && V === 3) || !(e.metaKey || e.ctrlKey) || e.key !== "k") return;
    const q = $("#q1") || $("#ph-chat textarea"); if (!q) return;
    e.preventDefault(); e.stopPropagation(); pressKey(q.closest(".search")); q.focus(); if (q.select) q.select();
  }, true);
  const GO = { chat: [3], raw: [2, "notes"], journal: [2, "journal"], assets: [2, "assets"], wiki: [3] };
  function railMark() {
    document.querySelectorAll("#rail [data-go]").forEach(b => {
      const g = GO[b.dataset.go];
      b.classList.toggle("proto-on", HOME && g && g[0] === V && (V !== 2 || g[1] === lsGet("tab2", "notes")));
    });
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("#rail [data-go]"); if (!b || !GO[b.dataset.go]) return;
    e.stopPropagation(); e.preventDefault();
    const [v, t] = GO[b.dataset.go];
    if (t) lsSet("tab2", t);
    CHAT = false; go(v);
  }, true);
  function go(v) { setActive(VIEWS.indexOf(v)); }
  // back and forward (⌘[ ⌘], the mouse's side buttons) walk through the main screens as well as the notes:
  // each screen you go to is a history entry {home: place}; ← → (outside a text box) step through them in the tabs' order
  const curPlace = () => V === 3 ? (CHAT ? "chat" : "wiki") : ({ notes: "raw", journal: "journal", assets: "assets" })[lsGet("tab2", "notes")] || "raw";
  function showPlace(k) { if (k === "ai") k = "wiki"; const [v, t] = GO[k]; CHAT = k === "chat"; if (t) lsSet("tab2", t); if (v === V && HOME) renderHome(); else go(v); }
  function homeRecord() {
    if (NAV.restoring) return;
    const k = curPlace(), cur = history.state, url = location.pathname + location.search;
    if (!cur) history.replaceState({ i: NAV.i, home: k }, "", url);
    else if (cur.home !== k) { NAV.i++; NAV.max = NAV.i; history.pushState({ i: NAV.i, home: k }, "", url); try { sessionStorage.setItem("nav-max", NAV.max); } catch (err) {} }
  }
  window.addEventListener("popstate", e => {
    const st = e.state; if (!st) return;
    if (st.home) { if (st.focus) lsSet("focus", st.focus); NAV.i = st.i || 0; NAV.restoring = true; try { showPlace(st.home); } finally { NAV.restoring = false; } }
    else if (st.tab != null && HOME) { leaveHome(); orig.renderView(); }   // back to the note you had open
  });

  function renderHome() {
    const v = host(), my = ++seq, ai = $("#ai");
    if (ai.parentElement !== $(".right")) $(".right").appendChild(ai);   // never wipe the conversation with the view
    v.dataset.tab = ""; v.dataset.shown = "home" + V; if (!SPLIT) panelWait++; homeRecord();
    document.body.classList.remove("proto-chat");
    if (V === 3 && CHAT && AI.turns.length) return chatMode();
    v.innerHTML = placeTabs() + '<div class="ph ph' + V + '" id="ph"><p class="muted"><span class="spin"></span></p></div>';
    const el = $("#ph");
    railMark();
    if (!S.tree) return;
    (V === 2 ? homeNotes : NX.brain)(el, () => my === seq && HOME).catch(e => { el.innerHTML = '<p class="muted">' + esc(e.message) + "</p>"; });
    homeBtn(); NX.sync();
  }
  document.addEventListener("click", e => {
    const ph = e.target.closest("#ph, #ph-chat"); if (!ph) return;
    const o = e.target.closest("[data-ph-open]");
    if (o) { e.stopPropagation(); openNote(o.dataset.phOpen, { newTab: e.metaKey || e.ctrlKey }); }
  }, true);
  // ================================================================ the character: the six "Lumen AI Bots" forms
  // One hooded figure (cream cloak, dark face, two glowing eyes, gold halo) in six forms from the user's art:
  //   guide     思考・整理・提供方向  — lantern, star on the cloak, a big halo with a tall star       → 問答
  //   studio    創作・發想・陪你專注  — headphones, eyes closed, sitting by books, a paper sail      → 筆記
  //   explore   搜尋・研究・拓展視野  — hat with goggles, backpack, map, a tilted ring, sky light   → Jev searching
  //   archive   知識・筆記・沉澱與連結 — round glasses, an open book, loose pages floating          → 知識庫, 附件, reading
  //   companion 陪伴・對話・舒緩焦慮  — eyes closed, a cat asleep in front, a wide halo arc        → 日記, dozing
  //   builder   規劃・執行・把想法落地 — right hand raised, glass panels circling, two rings         → Claude working, plans
  // Motion rules: every part is its own HTML layer moved only with transform/opacity (smooth in Chrome and in
  // Safari's engine). Changing form: the old props leave fast (160 ms), the body gives a small squash, the new props
  // arrive one after another (240–320 ms, 40 ms apart) — CSS transitions, so a change mid-way turns around smoothly.
  // The float never stops; the eyes ease toward where the form looks (pointer, book, raised hand, scanning).
  const PALS = new Set();
  let lastAct = Date.now();
  const STAR4 = "M0-5L1.1-1.1 5 0 1.1 1.1 0 5-1.1 1.1-5 0-1.1-1.1Z";
  const svg = (cls, inner, vb) => '<div class="pp ' + cls + '"><svg viewBox="' + (vb || "0 0 100 100") + '" aria-hidden="true">' + inner + "</svg></div>";
  const BODY = '<svg class="lu-body" viewBox="0 0 100 100" aria-hidden="true">' +
    '<path class="c-body" d="M28 52C22 68 16 82 9 95c13 4 27 5 41 5s28-1 41-5c-7-13-13-27-19-43z"/>' +
    '<path class="c-fold" d="M37 62c-2 11-5 21-10 31M63 62c2 11 6 21 11 31M50 64v34M44 70c-1 8-2 16-5 24"/>' +
    '<path class="c-hood" d="M44 8c10-4 24-2 34 8-6 0-11 3-11 9 8 9 11 21 9 33H24c-3-16 2-32 12-42 2-4 5-7 8-8z"/>' +
    '<path class="c-crease" d="M70 17c-3 2-4 5-3 8M40 14c-4 5-7 11-8 18"/>' +
    '<path class="c-rim" d="M31 57c-2-15 5-27 19-29 14 2 21 14 19 29"/>' +
    '<path class="c-face" d="M50 30c10 0 17 7 17 16s-7 15-17 15-17-6-17-15 7-16 17-16z"/>' +
    '<path class="c-tie" d="M45.5 59q4.5 3.4 9 0l-2.2 4.4h-4.6z"/>' +
    '<g class="c-dust"><circle cx="34" cy="74" r=".7"/><circle cx="60" cy="88" r=".6"/><circle cx="70" cy="70" r=".7"/><circle cx="41" cy="22" r=".6"/><circle cx="62" cy="14" r=".5"/></g>' +
    '<ellipse class="c-foot" cx="42" cy="99" rx="4" ry="1.8"/><ellipse class="c-foot" cx="58" cy="99" rx="4" ry="1.8"/></svg>';
  const EYES = '<svg viewBox="0 0 100 100" aria-hidden="true"><defs><filter id="lu-bloom" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="1.8"/></filter></defs>' +
    '<g class="e-open"><g filter="url(#lu-bloom)" opacity=".85"><rect x="42.2" y="39" width="4.6" height="11" rx="2.3"/><rect x="53.2" y="39" width="4.6" height="11" rx="2.3"/></g>' +
    '<rect x="42.2" y="39" width="4.6" height="11" rx="2.3"/><rect x="53.2" y="39" width="4.6" height="11" rx="2.3"/></g>' +
    '<g class="e-calm"><g filter="url(#lu-bloom)" opacity=".7"><path d="M41.3 45.5q3.2 3 6.4 0M52.3 45.5q3.2 3 6.4 0"/></g><path d="M41.3 45.5q3.2 3 6.4 0M52.3 45.5q3.2 3 6.4 0"/></g>' +
    '<g class="e-happy"><path d="M41.3 46.5q3.2-4 6.4 0M52.3 46.5q3.2-4 6.4 0"/></g></svg>';
  const STAR_PATH = "M66 73l1.8 4 4.3.4-3.3 2.9.9 4.3-3.7-2.2-3.7 2.2.9-4.3-3.3-2.9 4.3-.4z";
  const BACK = // behind the body, moving with it
    svg("p-sail f-studio", '<path class="g-sail" d="M30 36L99 0 93 64z"/><path class="g-sail-line" d="M30 36L93 64M52 25l8 34"/>') +
    svg("p-pack f-explore", '<rect class="g-pack" x="5" y="55" width="25" height="33" rx="7"/><path class="g-pack-d" d="M5 64q12.5-7 25 0"/><rect class="g-pack-p" x="9" y="70" width="17" height="12" rx="3"/><rect class="g-buckle" x="15.5" y="67.5" width="4" height="3" rx=".6"/>');
  const FRONT = // in front of the body, moving with it
    svg("p-star f-guide", '<path class="g-emblem" d="' + STAR_PATH + '"/>') +
    '<div class="pp p-lantern f-guide"><div class="lantern-swing"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="lu-lamp" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#fff6d8"/><stop offset=".45" stop-color="#ffd27a"/><stop offset="1" stop-color="#b7792c"/></radialGradient></defs>' +
    '<path class="g-ring" d="M21.4 62.6q2.6-3.4 5.2 0"/><path class="g-metal" d="M17 66.2h14l-2.2-3.4h-9.6z"/><path class="g-glass" d="M18 66h12v16H18z" fill="url(#lu-lamp)"/>' +
    '<path class="g-frame" d="M18 66v16M30 66v16M24 66v16M18 74h12"/><ellipse class="g-flame" cx="24" cy="75" rx="2.3" ry="3.6"/><path class="g-metal" d="M16.5 82h15l-2.2 4h-10.6z"/>' +
    '<ellipse class="g-hand" cx="24" cy="60.6" rx="3.8" ry="3.2"/></svg><div class="lamp-glow"></div></div></div>' +
    svg("p-phones f-studio", '<path class="g-band" d="M25 47C23 20 36 9 51 9s27 11 25 38"/><path class="g-band-hi" d="M30 30c3-10 11-16 21-16"/>' +
      '<rect class="g-cup" x="16.5" y="38.5" width="12.5" height="19.5" rx="5.8"/><rect class="g-cup" x="71" y="38.5" width="12.5" height="19.5" rx="5.8"/>' +
      '<rect class="g-cup-rim" x="19" y="41.5" width="7.5" height="13.5" rx="3.7"/><rect class="g-cup-rim" x="73.5" y="41.5" width="7.5" height="13.5" rx="3.7"/>') +
    svg("p-books f-studio", '<rect class="bk1" x="-2" y="88" width="30" height="7.5" rx="1"/><rect class="bk2" x="1" y="81" width="26" height="7" rx="1"/><rect class="bk3" x="-1" y="74.5" width="25" height="6.5" rx="1"/>' +
      '<path class="bk-edge" d="M24 90.5h3M23 83.5h3M21 77h2.5"/>') +
    svg("p-hat f-explore", '<ellipse class="h-brim" cx="52" cy="16.5" rx="21" ry="4.3"/><path class="h-crown" d="M38 15.5c0-7 4-11.5 14-11.5s14 4.5 14 11.5z"/><path class="h-band" d="M38.6 12.6h26.8"/>' +
      '<path class="h-strap" d="M41 9.2h22"/><circle class="h-gog" cx="46" cy="9.2" r="3.6"/><circle class="h-gog" cx="57.6" cy="9.2" r="3.6"/><circle class="h-gog-hi" cx="45" cy="8.2" r=".9"/><circle class="h-gog-hi" cx="56.6" cy="8.2" r=".9"/>') +
    svg("p-strap f-explore", '<path class="g-strap" d="M33 60c8 6 18 14 26 24"/>') +
    svg("p-map f-explore", '<path class="g-map" d="M63 57l27-4.5 4.5 27-27 4.5z"/><path class="g-map-f" d="M72 55.5l4 27M81 54l4 27"/><path class="g-route" d="M67 75q7-9 12-3t11-9"/><circle class="g-x" cx="90" cy="63" r="1.2"/>' +
      '<ellipse class="g-hand" cx="66.5" cy="74" rx="3.7" ry="3.2"/>') +
    svg("p-glasses f-archive", '<circle class="g-lens" cx="44.5" cy="44.5" r="5.7"/><circle class="g-lens" cx="55.5" cy="44.5" r="5.7"/><path class="g-wire" d="M50.2 44q-.2-1.6 0 0M38.8 43.5l-4.6-1.4M61.2 43.5l4.6-1.4"/>') +
    svg("p-book f-archive", '<path class="g-cover" d="M23 76.5l27 3 27-3v16.5l-27 3-27-3z"/><path class="g-page" d="M50 77c-8-4-17-4-25-1v15c8-3 17-3 25 1z"/><path class="g-page" d="M50 77c8-4 17-4 25-1v15c-8-3-17-3-25 1z"/>' +
      '<path class="g-pline" d="M29 80c5-1.4 10-1.4 16 .4M29 84c5-1.4 10-1.4 16 .4M29 88c5-1.4 10-1.4 16 .4M55 80.4c6-1.8 11-1.8 16-.4M55 84.4c6-1.8 11-1.8 16-.4M55 88.4c6-1.8 11-1.8 16-.4"/>' +
      '<ellipse class="g-hand" cx="24.5" cy="84" rx="3.6" ry="3.2"/><ellipse class="g-hand" cx="75.5" cy="84" rx="3.6" ry="3.2"/>') +
    '<div class="pp p-cat f-companion"><div class="cat-breathe"><svg viewBox="0 0 100 100" aria-hidden="true">' +
      '<path class="g-tail" d="M86 93q9-1 7 5-2 3-11 2"/><path class="g-cat" d="M29 86c6-8 31-10 47-6 12 3 16 10 12 15-4 4-21 5-37 4-12 0-23-2-22-8z"/>' +
      '<path class="g-stripe" d="M52 80q2.2 4.5 0 9M60 79q2.4 5 0 10M68 80q2.2 4.5 0 9.5M76 82q1.8 3.6 0 7.4"/>' +
      '<path class="g-cat" d="M20.5 81.6l-1.4-8.4 7.4 4.6zM35 80.6l3.6-8 2.4 8.4z"/><path class="g-ear" d="M21.6 79.8l-.6-4 3.4 2.2zM36.6 79.6l1.6-3.6 1 3.8z"/>' +
      '<circle class="g-cat" cx="30" cy="87" r="10"/><path class="g-catline" d="M24.6 88.2q2 1.8 4 0M31.4 88.2q2 1.8 4 0"/><path class="g-nose" d="M30 91.2l-1.1.9h2.2z"/>' +
      '<path class="g-whisker" d="M22 91.5l-6-.8M22 93l-5.6 1M38 91.5l6-.8M38 93l5.6 1"/><ellipse class="g-cat" cx="40" cy="96.4" rx="4.4" ry="2.2"/></svg></div></div>' +
    '<div class="pp p-arm f-builder"><svg viewBox="0 0 100 100" aria-hidden="true"><path class="c-sleeve" d="M62 66C68 58 73 48 76 38l9 2.6C82 52 76 62 69 70z"/><path class="c-fold" d="M70 60c3-5 6-11 8-18"/>' +
      '<rect class="g-hand" x="79.4" y="20.5" width="2.6" height="9" rx="1.3"/><ellipse class="g-hand" cx="80.6" cy="32.4" rx="4" ry="4.4"/><path class="tip" transform="translate(80.7 17) scale(.7)" d="' + STAR4 + '"/></svg></div>';
  const HALOS = // behind everything, floating on its own
    svg("h-guide f-guide", '<ellipse class="halo" cx="52" cy="44" rx="47" ry="42" transform="rotate(-24 52 44)"/><path class="halo-star" transform="translate(57 -2) scale(1 2.6)" d="' + STAR4 + '"/>') +
    svg("h-studio f-studio", '<ellipse class="halo faint" cx="50" cy="42" rx="40" ry="36" transform="rotate(-10 50 42)"/>') +
    svg("h-explore f-explore", '<ellipse class="halo" cx="46" cy="13" rx="34" ry="6.5" transform="rotate(-12 46 13)"/>') +
    svg("h-archive f-archive", '<ellipse class="halo" cx="50" cy="40" rx="31" ry="29"/>') +
    svg("h-companion f-companion", '<path class="halo" d="M6 44A46 46 0 0 1 94 34"/><path class="halo-star" transform="translate(9 52) scale(.8)" d="' + STAR4 + '"/>') +
    svg("h-builder f-builder", '<ellipse class="halo cool" cx="50" cy="72" rx="47" ry="10"/><ellipse class="halo cool" cx="50" cy="42" rx="40" ry="8.5" transform="rotate(-8 50 42)"/>');
  const PAPERS = [["-4%", "14%", -20], ["84%", "2%", 16], ["86%", "68%", -12]].map(([l, t, r], i) =>
    '<div class="pp p-paper f-archive" style="left:' + l + ";top:" + t + '"><div class="paper-drift d' + i + '" style="--r:' + r + 'deg"><svg viewBox="0 0 14 17" aria-hidden="true"><rect class="g-loose" width="14" height="17" rx="1"/><path class="g-pline" d="M3 4h8M3 7h8M3 10h6M3 13h7"/></svg></div></div>').join("");
  const PANELS = '<div class="pp p-panels f-builder">' + [[-14, 8, -8], [2, -10, 6], [78, -6, 10], [92, 30, -6], [-18, 52, 8], [88, 70, 4]].map(([x, y, r], i) =>
    '<i style="left:' + x + "%;top:" + y + "%;--r:" + r + "deg;animation-delay:" + (-i * .7) + 's"><b></b><b></b></i>').join("") + "</div>";
  const AMB = '<div class="amb a-gold"></div><div class="amb a-violet"></div><div class="amb a-sky"></div><div class="amb a-cool"></div>';
  const SPARKS = [1, 2, 3].map(i => '<span class="lu-spark s' + i + '"><svg viewBox="-6 -6 12 12" aria-hidden="true"><path d="' + STAR4 + '"/></svg></span>').join("");
  // where each form looks (percent of the avatar); null = follow the pointer
  const GAZE = { guide: null, studio: [0, 1], explore: "scan", archive: [0, 6], companion: [0, 1], builder: [5, -6] };
  // Lumen in 3D: the six forms are six characters. Moving to another page changes at once; a task changes it only when it
  // lasts (a quick look-up shows in the pose), and then it stays a while, so it never flickers between characters.
  const MODEL3 = { guide: "guide-rig", studio: "card-c2-rig", explore: "card-c3-rig", archive: "card-c4-rig", companion: "card-c5-rig", builder: "card-c6-rig" };
  const L3 = (() => {
    const SETTLE = { think: 700, deep: 250, sleepy: 0, other: 900 }, STAY = 6000;
    let on = !!window.Lu3D && !new URLSearchParams(location.search).has("flat"), stage = null, perch = null, P = null, shown = null, at = 0, t = 0, was = "";
    if (on) try { const c = document.createElement("canvas").getContext("webgl2"); on = !!c; if (c) c.getExtension("WEBGL_lose_context")?.loseContext(); } catch (e) { on = false; }
    const off = () => { on = false; document.querySelectorAll(".lu3d-on").forEach(x => x.classList.remove("lu3d-on")); };
    function go(f) { clearTimeout(t); t = 0; shown = f; at = Date.now(); stage.show(MODEL3[f], P.el); }
    return {
      has: p => on && p === P,
      get stage() { return stage; }, get shown() { return shown; }, get perch() { return perch; },
      take(p) { if (!on) return; if (!stage) { stage = Lu3D.create({ scale: 1.35, z: 4, failed: off, changed: () => perch && perch.recheck() }); perch = window.Lu3DPerch && Lu3DPerch(stage); } P = p; p.el.classList.add("lu3d-on"); this.state(p); go(p.formNow()); },
      state(p) { if (this.has(p)) { const s = p.el.dataset.state; stage.state(s === "private" ? "idle" : s); if (perch && s !== was) perch.state(s); was = s; } },
      form(p) {
        if (!this.has(p)) return; const f = p.formNow(); clearTimeout(t); t = 0; if (f === shown) return; if (p.el.dataset.state === "confused") return;   // puzzled: the same one stays
        const s = p.el.dataset.state, need = SETTLE[s] ?? SETTLE.other, left = s === "deep" || p.el.dataset.state === "sleepy" ? 0 : STAY - (Date.now() - at);
        t = setTimeout(() => { if (this.has(p) && p.el.isConnected && p.formNow() !== shown) go(p.formNow()); }, Math.max(need, left));
      },
    };
  })();
  function pal(el, role, flat) {
    role = role || "guide";
    el.classList.add("lu"); el.dataset.state = "idle"; el.dataset.form = role;
    el.setAttribute("role", "img"); el.setAttribute("aria-label", "Lumen");
    el.innerHTML = AMB + '<div class="lu-halos">' + HALOS + "</div>" + PANELS +
      '<div class="lu-float"><div class="lu-react"><div class="lu-bob"><div class="lu-pose">' + BACK + BODY +
      '<div class="lu-eyes"><div class="lu-lids">' + EYES + "</div></div>" + FRONT + "</div></div></div></div>" + PAPERS + SPARKS +
      '<span class="lu-lock" aria-hidden="true"><svg viewBox="0 0 12 12"><rect x="2" y="5.5" width="8" height="6" rx="1.4"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none"/></svg></span>';
    const react = el.querySelector(".lu-react"), bob = el.querySelector(".lu-bob"), eyes = el.querySelector(".lu-eyes"), lids = el.querySelector(".lu-lids");
    const E = "cubic-bezier(0.23, 1, 0.32, 1)";
    let base = role, temp = null, tempT = 0, until = 0, timer = 0, blinkT = 0, lastReact = 0, scanT = 0, bobA = null;
    let gx = 0, gy = 0, tx = 0, ty = 0, gazing = false, ptrX = 0, ptrY = 0;
    function gaze() {                                  // damped: eases toward the target, never jumps
      gx += (tx - gx) * .16; gy += (ty - gy) * .16;
      eyes.style.transform = "translate3d(" + gx.toFixed(2) + "%," + gy.toFixed(2) + "%,0)";
      if (Math.abs(tx - gx) > .02 || Math.abs(ty - gy) > .02) requestAnimationFrame(gaze); else gazing = false;
    }
    function look(x, y) { tx = x; ty = y; if (!gazing) { gazing = true; requestAnimationFrame(gaze); } }
    function formNow() {
      const s = el.dataset.state;
      return s === "deep" ? "builder" : s === "think" ? "explore" : s === "sleepy" || s === "private" ? "companion" : temp || base;
    }
    function applyForm() {
      L3.state(P); L3.form(P);
      const f = formNow(); if (el.dataset.form === f) return;
      el.dataset.form = f;
      if (!still()) react.animate([{ transform: "none" }, { transform: "translateY(2%) scale(1.04, .95)", offset: .35 }, { transform: "translateY(-2%) scale(.98, 1.02)", offset: .7 }, { transform: "none" }], { duration: 380, easing: E });
      // studio nods to the music; leaving it eases back instead of snapping
      if (f === "studio" && !bobA && !still()) bobA = bob.animate([{ transform: "translateY(0) rotate(0deg)" }, { transform: "translateY(1.6%) rotate(-1.5deg)" }, { transform: "translateY(0) rotate(0deg)" }, { transform: "translateY(1.6%) rotate(1.5deg)" }, { transform: "translateY(0) rotate(0deg)" }], { duration: 2200, iterations: Infinity, easing: "ease-in-out" });
      else if (f !== "studio" && bobA) { const cur = getComputedStyle(bob).transform; bobA.cancel(); bobA = null; if (cur && cur !== "none") bob.animate([{ transform: cur }, { transform: "none" }], { duration: 240, easing: E }); }
      gazeForm();
    }
    function gazeForm() {
      clearInterval(scanT);
      const g = GAZE[el.dataset.form];
      if (g === "scan") { let side = 1; look(5, -1); scanT = setInterval(() => { side = -side; look(5 * side, -1 - Math.random() * 2); }, 900); }
      else if (g) look(g[0], g[1]);
      else P.look(ptrX, ptrY);
    }
    const P = {
      el, role, formNow,
      set(s, ms) {
        if (!ms) {
          const st = s;
          P._base = st;
          if (Date.now() >= until || /deep|think|private/.test(st)) { clearTimeout(timer); until = 0; el.dataset.state = st; }
          applyForm(); return;
        }
        el.dataset.state = s; until = Date.now() + ms; clearTimeout(timer); applyForm();
        timer = setTimeout(() => { until = 0; el.dataset.state = P._base || "idle"; applyForm(); }, ms);
      },
      form(f, ms) {                                    // a passing form (reading → archive, a plan → builder)
        temp = f; clearTimeout(tempT); applyForm();
        if (ms) tempT = setTimeout(() => { temp = null; applyForm(); }, ms);
      },
      get state() { return el.dataset.state; },
      play(kind) {
        if (L3.has(P)) { L3.stage.play(kind); return; }
        if (still()) { el.querySelector(".a-gold").animate([{ opacity: .2 }, { opacity: .5 }, { opacity: .2 }], { duration: 320, easing: "ease-out" }); return; }
        const K = {
          hop: [[{ transform: "none" }, { transform: "translateY(-7%) scale(.98, 1.03)", offset: .4 }, { transform: "none" }], 420],
          nod: [[{ transform: "none" }, { transform: "translateY(3%) rotate(-3deg)", offset: .45 }, { transform: "none" }], 320],
          tilt: [[{ transform: "none" }, { transform: "rotate(6deg)", offset: .45 }, { transform: "none" }], 520],
          lean: [[{ transform: "none" }, { transform: "translateX(-4%) rotate(-4deg)", offset: .4 }, { transform: "none" }], 560],
        };
        if (kind === "blink") return blink();
        if (kind === "glance") { if (GAZE[el.dataset.form] !== null) return blink(); const d = Math.random() < .5 ? -6 : 6; look(d, 2); setTimeout(gazeForm, 520); return; }
        const k = K[kind]; if (k) react.animate(k[0], { duration: k[1], easing: E });
      },
      typed() {
        lastAct = Date.now(); if (el.dataset.state === "sleepy") P.set("idle");
        if (L3.has(P)) return;                          // the 3D one reads the keys itself
        const now = Date.now();
        if (now - lastReact < 700 || Math.random() > .4) return;
        lastReact = now;
        P.play(["nod", "glance", "blink", "nod", "tilt", "glance", "hop", "lean"][Math.floor(Math.random() * 8)]);
      },
      look(x, y) {
        ptrX = x; ptrY = y;
        if (still() || el.dataset.state === "happy" || GAZE[el.dataset.form] !== null) return;
        const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height * .45;
        const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 320) * 5;
        look(dx / d * k, dy / d * k * .8);
      },
      stop() { clearTimeout(timer); clearTimeout(blinkT); clearTimeout(tempT); clearInterval(scanT); if (bobA) bobA.cancel(); PALS.delete(P); },
    };
    function blink() {
      if (still() || !/idle|notice/.test(el.dataset.state) || /studio|companion/.test(el.dataset.form)) return;
      lids.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.08)", offset: .45 }, { transform: "scaleY(1)" }], { duration: 170, easing: "ease-in-out" });
    }
    (function blinks() { blinkT = setTimeout(() => { if (!el.isConnected) return P.stop(); blink(); if (Math.random() < .2) setTimeout(blink, 260); blinks(); }, 2600 + Math.random() * 3800); })();
    el.addEventListener("pointerenter", () => { if (el.dataset.state !== "deep" && !L3.has(P)) P.play("hop"); });
    if (role === "studio" && !still()) { el.dataset.form = ""; applyForm(); }
    gazeForm();
    PALS.add(P);
    if (!flat) L3.take(P);
    return P;
  }
  window.protoPal = pal; window.protoL3 = L3; window.protoChat = () => chatMode();                              // dev: the avatar sheet uses it
  let ptr = null;
  addEventListener("pointermove", e => {
    lastAct = Date.now();
    const first = !ptr; ptr = [e.clientX, e.clientY];
    if (first) requestAnimationFrame(() => { for (const P of PALS) if (P.el.isConnected) { if (P.state === "sleepy") P.set("idle"); P.look(...ptr); } ptr = null; });
  }, { passive: true });
  setInterval(() => {                                   // no one around for 45 s: it dozes off (and the cat comes)
    for (const P of [...PALS]) {
      if (!P.el.isConnected) { P.stop(); continue; }
      if (Date.now() - lastAct > 45000 && P.state === "idle") P.set("sleepy");
    }
  }, 5000);
  const say = (el, html) => { if (!el) return; el.innerHTML = html; el.animate([{ opacity: 0, transform: "translateY(2px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }); };
  // ================================================================ the three layers
  // the AI the answers come from: the one picked in the model menu (Claude or ChatGPT); buttons follow it at once
  const AIN = () => isGpt(aiModel()) ? "ChatGPT" : "Claude Code", ain = () => '<span class="ain">' + AIN() + "</span>";
  const refreshAin = () => document.querySelectorAll(".ain").forEach(x => { if (x.textContent !== AIN()) x.textContent = AIN(); });
  const setPref0 = setPref, setConn0 = setConn;
  window.setPref = function (k, v) { setPref0(k, v); if (k === "aiModel") refreshAin(); };
  window.setConn = function (st) { setConn0(st); refreshAin(); };
  const TIER = { 1: T("相關概念"), 2: "Jev", get 3() { return "✦ " + AIN(); } };
  // Which information helps most with what you are doing now. The suggestion is first (one at a time), then what Jev
  // found by meaning; only the two lists after that follow the intent: remembering or planning → your notes first.
  // C 相關概念, J Jev 語意搜尋, N 相關筆記. The two that matter most are open; the rest wait behind 「還有 N 項」.
  const RANK = { reading: "JNC", plan: "JNC", critique: "JNC", argue: "JNC", research: "JNC" };
  const rank = intent => RANK[intent] || "JCN";
  function order(intent, boxes, rest) {
    let shown = 0, hidden = 0;
    [...rank(intent)].forEach((k, i) => { for (const b of [].concat(boxes[k] || [])) { if (!b) continue; b.style.order = i + 1;
      if (!rest) continue;
      const n = b.querySelectorAll("button").length, wait = !!b.querySelector(".q-wait"), late = n > 0 && shown >= 2; b.classList.toggle("later", late);
      if (late) hidden += n; else if (n || wait) shown++; } });
    if (rest) rest.innerHTML = hidden ? '<button type="button" class="ph-link" data-q-rest>' + KL("還有 {0} 項", hidden) + "</button>" : "";
  }
  const FOUND = m => m.jev ? m.unsure ? T("最接近的頁，Jev 不確定") : "Jev 語意搜尋" : m.linked ? T("Lumen 從連結找到") : T("Lumen 依關鍵字找到");
  const tag = (n, text) => '<span class="tier t' + n + '"><i></i>' + esc(text || TIER[n]) + "</span>";
  // layer 3's price, before you press: question + the pages it will read + a typical answer (an estimate)
  const estAsk = (q, pages) => Math.round((1500 + q.length / 1.5 + Math.min(pages, 6) * 1800 + 3000) / 1000);
  const estRead = text => Math.round((2500 + text.length / 1.5 + 3000) / 1000);
  const estIngest = text => Math.round((14000 + text.length * 1.3) / 1000);
  const cost = k => '<span class="cost">' + KL("約 {0} token", /^zh|ja/.test(LANG) && k >= 10 ? (k / 10).toFixed(1).replace(/\.0$/, "") + T(" 萬") : LANG === "ko" && k >= 10 ? (k / 10).toFixed(1).replace(/\.0$/, "") + "만" : /^zh/.test(LANG) ? k + " 千" : LANG === "ja" ? k * 1000 : LANG === "ko" ? k + "천" : k + "k") + "</span>";
  // layer 2 runs once per finished paragraph (it ends with 。！？. or a new line, and you paused)
  const JEV_DONE = new Map();
  function lastParagraph(text) {
    const parts = text.split(/\n+/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return "";
    const ends = /[。！？.!?]$/.test(parts[parts.length - 1]) || /\n\s*$/.test(text);
    const p = ends ? parts[parts.length - 1] : parts[parts.length - 2] || "";
    return p.replace(/\[\[|\]\]/g, "").length >= 12 ? p : "";
  }
  const sure = r => { const l = (r.results || []).filter(x => x.type === "concept" || x.type === "entity" || x.type === "source"); if (r.mode !== "jev") return l; return jevPick(l, "score"); };
  const jevRow = x => '<button type="button" class="ph-link pal-row" data-ph-open="' + esc(x.path) + '">' + esc(x.title) + '<span class="muted"> · ' + esc(TYPE[x.type] || "") + (x.unsure ? " · " + T("Jev 不確定") : "") + "</span></button>";
  async function jevMeaning(p, hs, box) {
    const JJ = box === "journal"; if (JJ && !JSHARE("jev")) return { jev: false, pages: [] };
    const key = (JEV() ? "j:" : "k:") + jevKey(p);
    if (JEV_DONE.has(key)) return JEV_DONE.get(key);
    if (!JEV() && hs && hs.length) {                // no Jev: the pages linked to the names you wrote
      const pr = Promise.all(hs.slice(0, 2).map(h => api("/api/home/node?path=" + encodeURIComponent(h.p.path)).catch(() => null))).then(ns => {
        const seen = new Set(hs.map(h => h.p.path)), pages = [];
        for (const n of ns) for (const x of (n && n.neighbors) || []) if (!seen.has(x.path)) { seen.add(x.path); pages.push(x); }
        return { jev: false, linked: true, pages: pages.slice(0, 4) };
      });
      JEV_DONE.set(key, pr);
      return pr;
    }
    const on = JEV(), drop = () => { if (JEV_DONE.get(key) === pr) JEV_DONE.delete(key); };
    const pr = jevSearch(box || "note", "/api/search?near=1&" + (JJ ? "journal=1&" : "notes=1&") + "q=" + encodeURIComponent(p.slice(0, 400)) + (on ? "" : "&mode=bm25")).then(r => { if (on && !jevKeep(r)) drop(); return r; }, e => { drop(); throw e; }).then(r => ({
      jev: r.mode === "jev", pages: sure(r).slice(0, 4), unsure: !!(sure(r)[0] || {}).unsure,
      more: sure(r).slice(0, 10),   // for "not linked yet"
      notes: (r.notes || []).slice(0, 5),
    })).catch(() => ({ jev: false, pages: [] }));
    JEV_DONE.set(key, pr);
    return pr;
  }
  function noteChip(x) {   // one of your notes (found on this Mac, not by Jev); a chapter file says which book it is from
    const bk = inJournal(x.path) ? T("日記") : x.path.split("/").slice(1, -1).pop();
    return '<button type="button" class="ph-chip" data-ph-open="' + esc(x.path) + '" title="' + esc(x.path) + '">' + (bk ? '<span class="muted">' + esc(bk.length > 14 ? bk.slice(0, 14) + "…" : bk) + " · </span>" : "") + esc(x.title) + "</button>";
  }
  // ================================================================ is Jev there? (Lumen does not guess what you are doing: it only shows pages that help)
  const JEV = () => jevUsable();
  const by = (p, text) => tag(p.by, (p.by === 2 ? T("Jev 建議") : p.by === 0 ? T("Lumen 記得") : T("建議")) + (text ? T("：") + text : ""));

  // ================================================================ one help loop for every screen
  // remember what you just did → guess what you want → offer ONE next step → learn from what you take or turn down.
  // Everything here stays on this Mac (localStorage); journal text is never recorded.
  const Mind = {
    all: () => lsGet("mind", []),
    add(kind, data) {                                  // kinds: asked, saved, walked, wrote, answered
      const a = Mind.all().filter(x => !(x.kind === kind && x.key === data.key));
      a.unshift(Object.assign({ kind, t: Date.now() }, data)); lsSet("mind", a.slice(0, 24));
    },
    set(kind, key, patch) { lsSet("mind", Mind.all().map(x => x.kind === kind && x.key === key ? Object.assign(x, patch) : x)); },
    last(kind, hours) { return Mind.all().find(x => x.kind === kind && Date.now() - x.t < (hours || 6) * 3600e3) || null; },
  };
  // a step you turned down twice (and took less than half as often) stops being offered
  const Learn = {
    get: a => lsGet("learn", {})[a] || { y: 0, n: 0 },
    mark(a, ok) { const L = lsGet("learn", {}), x = L[a] || { y: 0, n: 0 }; ok ? x.y++ : x.n++; L[a] = x; lsSet("learn", L); },
    quiet: a => { const x = Learn.get(a); return x.n >= 2 && x.n > x.y * 2; },
  };
  // the form the character takes for what you are doing (the six forms of the user's "Lumen AI Bots" art)
  const FORM = { lookup: "archive", explain: "guide", compare: "builder", explore: "explore", critique: "guide", note: "studio",
    capture: "studio", reading: "archive", connect: "explore", argue: "guide", research: "explore", plan: "builder", question: "guide",
    resume: "companion", answer: "studio", grow: "archive", trail: "explore", dwell: "archive" };
  // act: what the step is (for learning); empty when it was turned down too often
  const nextBox = (p, line, buttons, k, act) => act && Learn.quiet(act) ? "" :
    '<div class="next ph-in"' + (act ? ' data-act="' + esc(act) + '"' : "") + '><div class="next-k">' + by(p) + '</div><div class="next-line">' + line + "</div>" +
    '<div class="acts">' + (buttons || "") + (act ? ('<button type="button" class="ghost" data-nope>' + T('不用') + '</button>') : "") + "</div>" + (k ? cost(k) : "") + "</div>";
  const showForm = (P, intent) => { if (P && FORM[intent]) P.form(FORM[intent], 4000); };
  document.addEventListener("click", e => {             // capture: record before a handler redraws the box
    const box = e.target.closest(".next[data-act]"); if (!box) return;
    if (e.target.closest("[data-nope]")) {
      Learn.mark(box.dataset.act, false);
      box.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(-2px)" }], { duration: 140, easing: "ease-out" }).onfinish = () => box.remove();
      return;
    }
    if (e.target.closest("button")) Learn.mark(box.dataset.act, true);
  }, true);
  document.addEventListener("click", e => {             // any screen can send you to a page in the knowledge base
    const kf = e.target.closest("#ph [data-k-focus], #ph-chat [data-k-focus]"); if (!kf) return;
    lsSet("focus", kf.dataset.kFocus); CHAT = false; go(3);
  }, true);                                             // capture: the chat stops clicks from bubbling
  // what to offer on an empty screen: pick up where you left off, on any screen
  function resume(screen) {
    const out = [], saved = Mind.last("saved", 12), walked = Mind.last("walked", 3), wrote = Mind.last("wrote", 6), asked = Mind.last("answered", 3);
    if (saved && !saved.ingested && screen !== "brain")
      out.push(nextBox({ by: 0 }, KL("剛存的〈{0}〉還沒整理進 Lumen AI。", esc(saved.title)), '<button type="button" class="primary" data-ph-ingest="' + esc(saved.path) + '" data-mind-ingest="' + esc(saved.path) + '">' + T('✦ 整理進 Lumen AI') + '</button>', estIngest("x".repeat(saved.len || 2000)), "resume-ingest"));
    if (screen === "notes" && asked) out.push(nextBox({ by: 0 }, KL("剛才問了「{0}」。把回答寫成筆記？", esc(asked.q.slice(0, 40))), '<button type="button" data-answer-note>' + T('寫成筆記') + '</button>', 0, "resume-answer-note"));
    else if (screen === "notes" && walked) out.push(nextBox({ by: 0 }, KL("你剛才在看「{0}」。寫寫你的想法？", esc(walked.title)), '<button type="button" data-write-about="' + esc(walked.title) + '">' + T('寫寫看') + '</button>', 0, "resume-write"));
    return out.filter(Boolean).slice(0, screen === "ask" ? 1 : 2).join("");
  }
  // an answer or a page becomes a draft in 筆記
  function draftFrom(title, body) { lsSet("draft", { title, body }); lsSet("tab2", "notes"); if (V === 2) renderHome(); else go(2); }
  document.addEventListener("click", e => {
    if (e.target.closest("[data-answer-note]")) {
      const a = Mind.last("answered", 3), t = AI.turns.filter(x => x.status === "done" && x.text && !(x.ctx && x.ctx.journal)).pop();
      if (a) draftFrom(a.q.slice(0, 30), (t && t.q === a.q ? t.text : "") + "\n\n" + T("我的想法：") + "\n");
      return;
    }
    const w = e.target.closest("[data-write-about]"); if (w) { draftFrom("", "[[" + w.dataset.writeAbout + "]] "); return; }
    const g = e.target.closest("[data-mind-ingest]"); if (g) Mind.set("saved", g.dataset.mindIngest, { ingested: true });
  }, true);
  const jevOffLine = () => JEV() ? "" : '<div class="jev-off">' + tag(1, T("Jev 關著")) + " " + T("先用關鍵字找；打開 Jev 會更準。") + "</div>";


  // ================================================================ shared: what Lumen notices while you write
  // All of it runs on this Mac (names in the knowledge base, keyword search of your notes); AI is used only when you ask.
  let NAMEIDX = null;
  function names() {
    if (NAMEIDX) return NAMEIDX;
    NAMEIDX = [];
    for (const p of S.tree.pages) {
      if (p.type !== "concept" && p.type !== "entity") continue;
      for (const n of [p.title, ...(p.aliases || [])]) if (n && n.length >= 2) NAMEIDX.push({ n: n.toLowerCase(), cjk: /[㐀-鿿぀-ヿ]/.test(n), p });
    }
    return NAMEIDX;
  }
  function found(text) {
    const low = text.toLowerCase(), hits = new Map();
    for (const x of names()) {
      const i = low.indexOf(x.n);
      if (i < 0) continue;
      if (!x.cjk && (/[a-z0-9]/.test(low[i - 1] || "") || /[a-z0-9]/.test(low[i + x.n.length] || ""))) continue;
      const linked = low.includes("[[" + x.p.title.toLowerCase());
      const h = hits.get(x.p.path);
      if (!h || i < h.i) hits.set(x.p.path, { p: x.p, i, word: text.substr(i, x.n.length), linked });
    }
    return [...hits.values()].sort((a, b) => a.i - b.i).slice(0, 6);
  }
  const isAsk = s => { s = s.trim(); return !!s && !s.includes("\n") && (/[?？]$/.test(s) || /(嗎|吗|呢)$/.test(s) ||
    /^(為什麼|怎麼|怎樣|如何|什麼|哪|是否|有沒有|請|幫我|比較|總結|解釋|列出|找出|告訴)/.test(s) || /^(what|why|how|who|when|which)\b/i.test(s)); };
  const pastNotes = async q => { try { return ((await api("/api/search?mode=notes&notes=1&q=" + encodeURIComponent(q))).notes || []).slice(0, 3); } catch (e) { return []; } };
  function linkWord(box, w, t) {                                    // the first mention becomes [[a link]]
    const i = box.value.toLowerCase().indexOf(w.toLowerCase());
    if (i < 0) return;
    const v = box.value.slice(0, i) + "[[" + (w === t ? t : t + "|" + w) + "]]" + box.value.slice(i + w.length);
    if (box.put) box.put(v); else box.value = v;
  }
  const noteTitle = (t, b) => t.trim() || b.split("\n")[0].replace(/[#\[\]?？]/g, "").slice(0, 30).trim() || T("未命名");
  // One note being written. Saves run one after another; a note changed elsewhere is never overwritten.
  function noteFile(d) {
    const N = { path: d.path || "", mtime: 0, head: "" }, id = d.id || (d.id = Date.now() + "-" + Math.random());
    let last = null, chain = Promise.resolve(), named = "";
    const own = () => lsGet("draft", {}).id === id;
    N.id = id;
    N.load = async () => {
      if (!N.path) return null;
      try { const n = await api("/api/note?path=" + encodeURIComponent(N.path)), m = n.text.match(/^---\n[\s\S]*?\n---\n?/); N.head = m ? m[0] : ""; N.mtime = n.mtime; return n.text.slice(N.head.length).replace(/\n$/, ""); }
      catch (e) { return undefined; }
    };
    N.loaded = (title, body) => { last = body; named = title; };
    N.keep = (title, body) => { if (own() || !lsGet("draft", {}).id) lsSet("draft", { id, title, body, path: N.path }); };
    N.save = (title, body, rename) => chain = chain.catch(() => {}).then(async () => {
      if (!N.path) {
        if (!body.trim()) return;
        const r = await api("/api/new", { dir: ROOT(), title: noteTitle(title, body), text: body.trimEnd() + "\n" });
        N.path = r.path; last = body; named = title; N.mtime = (await api("/api/note?path=" + encodeURIComponent(N.path))).mtime; N.keep(title, body);
        refreshTree(); Mind.add("saved", { key: N.path, path: N.path, title: baseName(N.path), len: body.length });
      } else if (body !== last) {
        try { N.mtime = (await api("/api/save", { path: N.path, text: N.head + body.trimEnd() + "\n", mtime: N.mtime })).mtime; last = body; }
        catch (e) {                                          // changed elsewhere: that text stays, yours goes into a note of its own
          if (!/別處/.test(e.message)) throw e;
          const was = baseName(N.path), r = await api("/api/new", { dir: ROOT(), title: was, text: N.head + body.trimEnd() + "\n" });
          N.path = r.path; last = body; N.mtime = (await api("/api/note?path=" + encodeURIComponent(N.path))).mtime; N.copied = baseName(N.path); named = title = N.copied; N.keep(title, body); refreshTree();
        }
      }
      if (rename && N.path && title.trim() && title !== named) {
        const old = N.path, r = await api("/api/rename", { path: old, name: title.trim() }); N.path = r.path; named = title; N.keep(title, body);
        const n = await api("/api/note?path=" + encodeURIComponent(N.path)); N.mtime = n.mtime; const m = n.text.match(/^---\n[\s\S]*?\n---\n?/); N.head = m ? m[0] : "";
        refreshTree(); Mind.add("saved", { key: N.path, path: N.path, title: baseName(N.path), len: body.length });
      }
    });
    return N;
  }
  document.addEventListener("click", e => { const g = e.target.closest("#ph [data-ph-ingest]"); if (g) startAgent("ingest", { path: g.dataset.phIngest }); });
  const nameCard = (x, nd) => '<div class="m-card' + (x.linked ? " linked" : "") + '"><div class="k">' + (TYPE[x.p.type] || "") + " · Lumen AI</div><b>" + esc(x.p.title) + "</b>" +
    (nd && nd.sources ? '<div class="muted">' + KL("{0} 篇來源寫過它", nd.sources) + "</div>" : "") +
    '<div class="acts">' + (x.linked ? ('<span class="muted">' + T('已連結') + '</span>') : '<button type="button" data-link="' + esc(x.p.title) + '" data-word="' + esc(x.word) + '">' + T('連過去') + '</button>') +
    '<button type="button" data-ph-open="' + esc(x.p.path) + '">' + T('打開') + '</button></div></div>';
  const startQs = b => {
    const n = b.nodes, out = [];
    const pair = n.find(x => x.neighbors.length && x.type === "concept");
    if (pair) out.push(KL("「{0}」和「{1}」有什麼關係？", pair.title, pair.neighbors[0].title));
    if (n[1]) out.push(KL("我的筆記怎麼談「{0}」？", n[1].title));
    if (b.recent[0]) out.push(KL("《{0}》的重點是什麼？", b.recent[0].title));
    return out;
  };
  function askHere(q, where) {                                       // where: the element the conversation moves into
    S.rtab = "ai"; AI.ctx = null;
    const ai = $("#ai"); where.appendChild(ai); ai.hidden = false;
    askAI(q);
  }


  // ================================================================ 1 問答
  let chatPal = null;
  function chatMode() {
    if (!HOME) return;
    CHAT = true; S.rtab = "ai"; document.body.classList.add("proto-chat"); homeRecord();
    const v = host();
    if (!$("#ph-chat")) {
      v.innerHTML = placeTabs() + '<div class="ph-chat" id="ph-chat"><div class="chat-head"><span class="lu-slot" id="chat-lu"></span><span class="lu-say" id="chat-say"></span>' +
        '<button type="button" class="ghost" id="chat-back">' + T('回 Lumen AI') + '</button><button type="button" class="ghost" id="chat-new">' + T('新對話') + '</button></div><div id="chat-next"></div></div>';
      $("#ph-chat").addEventListener("click", e => e.stopPropagation());
      chatPal = pal($("#chat-lu"), "guide");
      $("#chat-new").addEventListener("click", () => { AI.turns = []; AI.ctx = undefined; AI.id = null; AI.saved = ""; AI.list = null; CHAT = false; renderHome(); });
      $("#chat-back").addEventListener("click", () => { CHAT = false; renderHome(); });
    }
    const ai = $("#ai"); $("#ph-chat").appendChild(ai); ai.hidden = false;
    $("#ph-chat").appendChild($("#chat-next"));
    AI.ctx = null;
    renderAI(); railSync();
  }
  // the character follows the conversation: deep while Claude works, happy when an answer arrives
  let doneSeen = 0, lastStatus = "";
  window.renderAI = function () {
    orig.renderAI();
    const t = AI.turns[AI.turns.length - 1], P = V === 3 ? chatPal : palP, sayEl = V === 3 ? $("#chat-say") : $("#pal-say");
    if (!t || !P || !P.el.isConnected) return;
    const busy = /finding|asking|writing|starting|running|planning/.test(t.status || "");
    if (busy) {
      const now = t.status + (t.model || "") + (t.retried || "");
      if (P.state !== "deep" || now !== lastStatus) {
        lastStatus = now; P.set("deep");
        say(sayEl, t.status === "finding" ? tag(1) + " 先在 Lumen AI 找相關的頁…" : tag(3) + " " + (t.model ? cap(t.model) : AIN()) + (t.retried ? (" " + T("重新回答…")) : t.text ? (" " + T("在寫…")) : " " + T("在想…")));
      }
      const cn = $("#chat-next"); if (cn) cn.innerHTML = "";
    } else if (P.state === "deep" || doneSeen !== AI.turns.length) {
      doneSeen = AI.turns.length; P.set("idle");
      if (t.status === "done") {
        P.set("happy", 1400); say(sayEl, tag(3) + " " + T("回答好了。裡面的頁都可以點。"));
        const jn = t.ctx && t.ctx.journal;   // an answer about the journal goes no further
        if (t.q && !jn) Mind.add("answered", { key: t.q, q: t.q });
        const cn = $("#chat-next"), top = t.text ? found(t.text)[0] : null;
        const cv = $("#ai-conv"); if (cv && !cv._held) requestAnimationFrame(() => { if (cv.isConnected && !cv._held) showTurn(cv); });   // the box below takes room: the question stays in sight
        if (V === 3 && cn && !jn) cn.innerHTML = nextBox({ by: 1 }, T("接下來？"), '<button type="button" data-answer-note>' + T('把回答寫成筆記') + '</button>' +
          (top ? '<button type="button" data-k-focus="' + esc(top.p.path) + '">' + KL("到 Lumen AI 看「{0}」", esc(top.p.title)) + "</button>" : ""), 0, "after-answer");
      }
      else if (t.status === "error") { P.set("confused", 5000); say(sayEl, t.suggest ? KL("{0} 連試 3 次都不行，要換一個模型嗎？", cap(t.suggest)) : T("這次沒有回答成功，可以再問一次。")); }
    }
  };
  // ================================================================ 2 筆記 · 日記 · 附件
  let palP = null;
  function palChat() {
    NX.chat();
  }
  const T2 = { raw: ["notes", T("筆記")], journal: ["journal", T("日記")], assets: ["assets", T("附件")], wiki: ["wiki", "Lumen AI"] };   // same order as the rail
  // a tap changes the page at once, which redraws the tabs: the pressed look carries over to the new ones for its ~120 ms
  let tabP = { k: "", t: -1e9 };
  document.addEventListener("pointerdown", e => { const t = e.button === 0 && e.target.closest && e.target.closest(".n-tabs [data-tab2]"); if (t) tabP = { k: t.dataset.tab2, t: performance.now() }; }, true);
  const placeTabs = () => { const on = V === 3 ? "wiki" : lsGet("tab2", "notes"), left = PRESS_MS - (performance.now() - tabP.t);
    if (left > 0) setTimeout(() => document.querySelectorAll(".n-tabs .pressed").forEach(x => x.classList.remove("pressed")), left);
    return '<div class="n-tabs place-tabs" id="place-tabs" role="tablist">' + railOrder().map(k => T2[k]).map(([k, n]) =>
      '<button type="button" role="tab" data-tab2="' + k + '" aria-selected="' + (k === on) + (left > 0 && k === tabP.k ? '" class="pressed' : "") + '">' + T(n) + "</button>").join("") + "</div>"; };
  document.addEventListener("click", e => {
    const t = e.target.closest(".n-tabs [data-tab2]"); if (!t) return;
    const k = t.dataset.tab2;
    if (k === "wiki") { if (V !== 3 || CHAT) { CHAT = false; go(3); } return; }
    lsSet("tab2", k); if (V === 2) renderHome(); else go(2);
  });
  async function homeNotes(el, alive) {
    const b = await brain(); if (!alive()) return;
    const tab2 = lsGet("tab2", "notes");
    el.innerHTML =
      '<div class="n-grid"><div class="n-main ph-in" id="n-main"></div>' +
      '<aside class="pal" id="pal"><div class="pal-head"><span class="lu-slot" id="pal-lu"></span><div class="pal-who"><b>Lumen</b><span class="lu-say" id="pal-say"></span></div></div>' +
      '<div class="pal-body" id="pal-body"></div><div class="pal-chat" id="pal-chat"></div></aside></div>';
    palP = pal($("#pal-lu"), tab2 === "journal" ? "companion" : tab2 === "assets" ? "archive" : "studio");
    $("#pal-chat").addEventListener("click", e => e.stopPropagation());
    if (tab2 === "journal") return notesJournal(b, alive);
    if (tab2 === "assets") return notesAssets(alive);
    return notesWrite(b, alive);
  }
  // the same editor as in a note (what you see is what you get); to the rest of this file it is a text box
  function writer(main, d, placeholder) {
    main.innerHTML = '<input class="w-title" id="w-title" placeholder="' + T('標題') + '" value="' + esc(d.title || "") + '">' +
      '<div class="w-body wys" id="w-body" contenteditable="true" spellcheck="false" role="textbox" aria-multiline="true" aria-label="' + esc(placeholder) + '" data-ph="' + esc(placeholder) + '"></div>' +
      '<div class="w-acts" id="w-acts"></div>';
    const bo = $("#w-body"); let md = null, native = false, enter = false;
    const grow = () => bo.classList.toggle("none", !bo.value.trim() && bo.children.length < 2 && !bo.querySelector(".li, .h, .raw, .table, .hr, img"));
    Object.defineProperty(bo, "value", { get: () => md === null ? md = Wys.value(bo) : md, set: v => { Wys.mount(bo, v); md = v; grow(); } });
    bo.put = v => { bo.focus({ preventScroll: true }); Wys.swap(bo, v); md = v; grow(); };
    bo.value = d.body || "";
    bo.addEventListener("keydown", e => { enter = e.key === "Enter"; }, true);
    bo.addEventListener("input", () => { native = true; md = null; }, true);
    Wys.attach(bo, () => { md = null; grow(); if (native) { native = false; return; } bo.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: enter ? "insertParagraph" : "" })); });   // a new line, a tick, undo: told as typing too
    for (const n of ["paste", "drop"]) bo.addEventListener(n, e => { const t = n === "paste" ? e.clipboardData : e.dataTransfer; if (t && t.files && t.files.length) { e.preventDefault(); toast(T("先打開這篇筆記，再放圖片或檔案。")); } });
    bo._open = name => { const p = resolveLink(name); if (p) openNote(p); };
    return { ti: $("#w-title"), bo, grow };
  }
  let notePara = "";
  async function notesWrite(b, alive) {
    const d = lsGet("draft", { title: "", body: "" }), N = noteFile(d), was = d.body, now = await N.load();
    if (!alive()) return;
    if (N.path && now === undefined) { d.title = d.body = ""; d.path = N.path = ""; }   // the note was deleted or moved: a fresh page
    else if (now != null) { d.body = now; if (!d.title) d.title = ""; N.loaded(d.title || "", now); }
    lsSet("draft", { id: N.id, title: d.title || "", body: d.body || "", path: N.path });
    const { ti, bo, grow } = writer($("#n-main"), d, T("從這裡開始寫…"));
    const body = $("#pal-body"), sayEl = $("#pal-say"), P = palP;
    $("#w-acts").innerHTML = '<span id="w-state" role="status">' + (N.path ? T("會自動儲存。") : T("開始寫，就會建立一篇筆記。")) + '</span><button class="ghost" id="w-new" type="button"' + (N.path ? "" : " hidden") + '>' + T('寫新的一篇') + '</button>';
    let timer = 0, tok = 0, saved = N.path ? { path: N.path, title: baseName(N.path), text: d.body } : null;
    const react = async () => {
      const my = ++tok, text = ti.value + "\n" + bo.value, hs = found(text);
      let html = "";
      if (saved) html += '<div class="pal-sec saved-sec"><div class="k">' + tag(1, T("已儲存")) + "</div><b>" + esc(saved.title) + "</b>" +
        '<div class="acts"><button type="button" data-ph-open="' + esc(saved.path) + '">' + T('打開') + '</button>' + (shut() ? "" : '<button type="button" class="primary" data-ingest="' + esc(saved.path) + '" data-mind-ingest="' + esc(saved.path) + '">' + T('✦ 整理進 Lumen AI') + '</button>') + '</div>' + (shut() ? "" : cost(estIngest(saved.text))) +
        (saved.names && saved.names[0] ? '<div class="acts"><button type="button" class="ghost" data-k-focus="' + esc(saved.names[0].path) + '">' + KL("到 Lumen AI 看「{0}」", esc(saved.names[0].title)) + "</button></div>" : "") + "</div>";
      if (!text.trim()) {
        if (!saved) say(sayEl, T("寫什麼都可以，寫到 Lumen AI 裡的名稱我會告訴你。"));
        html += resume("notes") + '<div class="pal-sec"><div class="k">' + T('或者問我') + '</div>' + startQs(b).map(x => '<button type="button" class="ph-chip" data-pal-ask="' + esc(x) + '">' + esc(x) + "</button>").join("") + "</div>";
        body.innerHTML = html; P.set("idle"); return;
      }
      // layer 1: on every pause
      const held = {}; for (const id of ["#pal-next", "#pal-t2"]) held[id] = $(id) ? $(id).innerHTML : ""; const t2n = $("#pal-t2n") ? $("#pal-t2n").outerHTML : "";
      if (hs.length) html += '<div class="pal-sec" id="pal-c"><div class="k">' + tag(1) + "</div>" + hs.map(x => nameCard(x, b.nodes.find(n => n.title === x.p.title))).join("") + "</div>";
      body.innerHTML = '<div id="pal-next"></div>' + html + '<div id="pal-t1b"></div><div id="pal-t2"></div><div id="pal-t3"></div>' + jevOffLine();   // #pal-t2n (Jev's notes) goes before #pal-t3
      for (const [id, h] of Object.entries(held)) if (h && $(id)) $(id).innerHTML = h; if (t2n) $("#pal-t3").insertAdjacentHTML("beforebegin", t2n);                                          // the last suggestions stay until new ones come
      if (notePara !== jevKey(paraNow())) jevStop("note");        // the words changed: what was not sent yet is not sent
      if (hs[0]) Mind.add("wrote", { key: hs[0].p.path, path: hs[0].p.path, title: hs[0].p.title });
      if (hs.length && !hs.every(x => x.linked)) { if (P.state !== "notice") { P.set("notice", 900); P.play("hop"); } say(sayEl, KL("找到「{0}」。要連過去嗎？", esc(hs[0].p.title))); }
      const ps = hs[0] ? await pastNotes(hs[0].p.title) : [];
      if (my !== tok || !alive()) return;
      if (ps.length) $("#pal-t1b").innerHTML = '<div class="pal-sec"><div class="k">' + tag(1, T("Lumen 找到你以前也寫過")) + "</div>" + ps.map(n => '<button type="button" class="ph-link pal-row" data-ph-open="' + esc(n.path) + '">' + esc(n.title) + "</button>").join("") + "</div>";
      const all = (ti.value + "\n" + bo.value).trim();
      if (shut()) { $("#pal-t3").innerHTML = '<div class="pal-sec muted">' + T("這篇像日記，不會送給任何 AI。") + "</div>"; return; }
      $("#pal-t3").innerHTML = '<div class="pal-sec"><div class="k">' + tag(3, T("✦ 想要更深的看法")) + '</div><button type="button" class="ph-chip" data-pal-read>' + KL("請 {0} 看看這段：缺什麼、和 Lumen AI 哪裡不一樣", ain()) + '</button>' + cost(estRead(all)) + "</div>";
    };
    // layer 2 (Jev): on a new line, or 2 seconds without a key; the last paragraph, or the whole note while it is still short
    const shut = () => closed(N.path || (ROOT() ? ROOT() + "/" : "") + (ti.value.trim() || "x") + ".md");   // a note no AI sees: by where it is, or by the name it is about to have
    let deepT = 0, deep = 0;
    const paraNow = () => { const short = bo.value.trim(); return lastParagraph(bo.value) || (short.length <= 400 ? short : ""); };
    const deepNote = async () => {
      clearTimeout(deepT); if (!alive()) return; const my = ++deep, text = ti.value + "\n" + bo.value, hs = found(text); if (!text.trim()) return;
      nextStep(hs); if (shut()) { jevStop("note"); P.set("idle"); if ($("#pal-t2")) $("#pal-t2").innerHTML = ""; return; }
      const para = paraNow(); if (notePara !== jevKey(para)) jevStop("note"); notePara = jevKey(para);
      if (!para) { if ($("#pal-t2")) $("#pal-t2").innerHTML = ""; return; }
      if (JEV() && !JEV_DONE.has("j:" + jevKey(para))) { P.set("think"); say(sayEl, tag(2) + " " + T("依意思找相關的頁…")); }
      const m = await jevMeaning(para, hs);
      if (my !== deep || !alive() || !$("#pal-t2")) return;
      const ps = hs[0] ? await pastNotes(hs[0].p.title) : []; if (my !== deep || !alive() || !$("#pal-t2")) return;
      $("#pal-t2").innerHTML = ""; if ($("#pal-t2n")) $("#pal-t2n").remove();
      P.set("idle");
      const extra = m.pages.filter(x => !hs.some(h => h.p.path === x.path)), more = (m.notes || []).filter(x => !ps.some(n => n.path === x.path));
      if (more.length) $("#pal-t3").insertAdjacentHTML("beforebegin", '<div class="pal-sec" id="pal-t2n" style="order:' + (($("#pal-t1b") || {}).style.order || 3) + '"><div class="k">' + tag(1, T("相關筆記")) + "</div>" + more.map(noteChip).join("") + "</div>");
      if (extra.length) {
        $("#pal-t2").innerHTML = '<div class="pal-sec"><div class="k">' + tag(m.jev ? 2 : 1, FOUND(m)) + "</div>" +
          extra.map(jevRow).join("") + "</div>";
        say(sayEl, m.jev ? tag(2) + " " + (extra[0].unsure ? KL("最接近的是「{0}」，Jev 不確定。", esc(extra[0].title)) : KL("這段和「{0}」意思相近。", esc(extra[0].title))) : m.linked ? KL("Lumen AI 裡，「{0}」和你寫到的頁連在一起。", esc(extra[0].title)) : KL("「{0}」裡也有這些字。", esc(extra[0].title)));
        P.play("tilt");
      }
    };
    // a fact, not a guess: names that are known and not linked yet
    function nextStep(hs) {
      const box = $("#pal-next"); if (!box) return; const n = hs.filter(x => !x.linked).length;
      box.innerHTML = n > 1 ? nextBox({ by: 1 }, KL("這裡有 {0} 個 Lumen AI 裡有的名字，要都連過去嗎？", n), '<button type="button" data-link-all>' + T('全部連過去') + '</button>', 0, "note-link-all") : "";
    }
    const changed = line => { N.keep(ti.value, bo.value); P.typed(); clearTimeout(timer); line = line && JEV(); timer = setTimeout(() => { react(); if (line) deepNote(); }, line ? 60 : 500); clearTimeout(deepT); deep++; if (!line) deepT = setTimeout(deepNote, JEV() ? 2000 : 560); clearTimeout(st); st = setTimeout(() => flush(), 800); };
    let st = 0;
    const flush = async rename => {                          // also when the page is left, so nothing waits in a timer
      clearTimeout(st);
      const t = ti.value, text = bo.value;
      try {
        await N.save(t, text, rename);
        if (N.path) { saved = { path: N.path, title: baseName(N.path), text, names: found(text).map(x => x.p) }; }
        if (N.copied && alive()) { ti.value = N.copied; toast(KL("這篇在別處改過了，你寫的另存成「{0}」。", N.copied)); N.copied = ""; }
        if (N.path && alive()) { $("#w-state").textContent = T("已儲存") + " " + new Date().toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit", hour12: false }); $("#w-new").hidden = false; const c = document.querySelector("#pal-body .saved-sec"); if (!c) react(); else c.querySelector("b").textContent = saved.title; }
        return true;
      } catch (e) { if (alive()) $("#w-state").textContent = T("沒存成：") + e.message; else toast(T("沒存成：") + e.message); return false; }
    };
    ti.addEventListener("change", () => { if (N.path) flush(true); });
    bo.addEventListener("blur", () => { if (bo.value.trim() && N.touched) flush(); });
    const leave = () => { if (N.touched) flush(); };
    addEventListener("pagehide", function ph() { if (!bo.isConnected) { removeEventListener("pagehide", ph); return; } leave(); });
    document.addEventListener("click", function go1() { if (!bo.isConnected) { document.removeEventListener("click", go1, true); return; } if (N.touched && st) leave(); }, true);
    $("#w-new").addEventListener("click", async () => { if (N.touched && !(await flush(true))) return; lsSet("draft", { title: "", body: "" }); renderHome(); });
    const typed = e => { N.touched = true; changed(!!e && /^insert(LineBreak|Paragraph)$/.test(e.inputType || "")); };
    ti.addEventListener("input", typed); bo.addEventListener("input", typed);
    const ask = s => { palChat(); askAI(s); };
    $("#n-main").parentElement.addEventListener("click", e => {
      const a = e.target.closest("[data-pal-ask]"); if (a) { ask(a.dataset.palAsk); return; }
      if (e.target.closest("[data-pal-read]")) { if (shut()) return; ask(T("看看我正在寫的這段，告訴我缺了什麼、和 Lumen AI 哪裡說法不一樣：") + "\n\n" + (ti.value ? ti.value + "\n" : "") + bo.value); return; }
      if (e.target.closest("[data-pal-counter]")) { ask(T("從 Lumen AI 找出反對或質疑這段看法的說法，標出出處：") + "\n\n" + bo.value); return; }
      if (e.target.closest("[data-pal-research]")) { ask(T("這段筆記還缺哪些事實或來源？先從 Lumen AI 找，標出出處：") + "\n\n" + bo.value); return; }
      if (e.target.closest("[data-link-all]")) { for (const x of found(ti.value + "\n" + bo.value).filter(x => !x.linked)) linkWord(bo, x.word, x.p.title); P.set("happy", 900); typed(); clearTimeout(timer); react(); return; }
      if (e.target.closest("[data-to-checks]")) { bo.value = bo.value.split("\n").map(l => l.trim() && !/^\s*- \[[ x]\]/.test(l) ? "- [ ] " + l.replace(/^\s*([-*•]|\d+[.、)])\s*/, "") : l).join("\n"); P.set("happy", 900); typed(); clearTimeout(timer); react(); return; }
      if (e.target.closest("[data-save-ingest]")) { (async () => { if (!(await flush(true)) || !N.path) return; Mind.set("saved", N.path, { ingested: true }); palChat(); startAgent("ingest", { path: N.path }); })(); return; }
      const g = e.target.closest("[data-ingest]"); if (g) { palChat(); startAgent("ingest", { path: g.dataset.ingest }); return; }
      const l = e.target.closest("[data-link]"); if (l) { linkWord(bo, l.dataset.word, l.dataset.link); P.set("happy", 900); typed(); clearTimeout(timer); react(); }
    });
   // an old conversation that came back by itself must not hide what Lumen finds
    react(); deepNote(); if (!d.body) bo.focus();
  }
  async function notesJournal(b, alive) {
    const P = palP, sayEl = $("#pal-say"), main = $("#n-main");
    P.set("private");
    const evening = new Date().getHours() >= 19;
    say(sayEl, JSAY());
    $("#pal-body").innerHTML = '<div class="pal-sec muted">' + T('寫到 Lumen AI 裡的名稱，會在這裡出現。') + '</div>';
    const today = new Date(), ymd = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    const f = S.tree.raw.find(x => inJournal(x.path) && x.path.includes(ymd));
    let path = f ? f.path : null, text = "";
    if (!path && evening) say(sayEl, T("晚上了，今天還沒寫日記。") + JSAY());
    if (path) { try { text = (await api("/api/note?path=" + encodeURIComponent(path))).text; } catch (e) {} }
    if (!alive()) return;
    const head = text.match(/^---\n[\s\S]*?\n---\n?/), fm = head ? head[0] : "";
    const { bo, grow } = writer(main, { body: text.slice(fm.length) }, T("今天發生了什麼？"));
    $("#w-title").remove();
    main.insertAdjacentHTML("afterbegin", '<div class="j-date">' + today.toLocaleDateString(LANG, { month: "long", day: "numeric", weekday: "long" }) + "</div>");
    $("#w-acts").innerHTML = '<span id="j-state">' + (path ? T("自動存到今天的日記。") : T("開始寫，就會建立今天的日記。")) + "</span>";
    let timer = 0, saving = null, jt = 0, jn = 0, jp = null;
    // who may see it: off until you turn it on; what each one gets is said before you do
    const WHO = [["jev", T("停筆 2 秒，剛寫的那段會送給 Jev，找相關的頁。")], ["claude", T("按下「看看今天的日記」，今天的日記和相關的頁會送給 Claude。")], ["chatgpt", T("按下「看看今天的日記」，今天的日記和相關的頁會送給 ChatGPT。")]];
    const asker = () => { const m = usableModel(); return isGpt(m) ? "chatgpt" : "claude"; };
    const shareHtml = () => '<details class="pal-sec j-share nx-keep"><summary>' + T('日記給誰看') + '</summary>' + WHO.map(([k, t]) => '<button type="button" class="j-sw" role="switch" aria-checked="' + JSHARE(k) + '" data-jshare="' + k + '"><span><b>' + JNAMES[k] + "</b><small>" + t + "</small></span><i></i></button>").join("") + '<p class="muted">' + T('沒打開的都看不到；日記也不會整理進 Lumen AI。') + '</p></details>';
    const askHtml = () => JSHARE(asker()) && bo.value.trim() ? '<div class="pal-sec"><button type="button" class="ph-chip" data-jask>' + KL("✦ 請 {0} 看看今天的日記", JNAMES[asker()]) + "</button>" + cost(estRead(bo.value)) + "</div>" : "";
    const jev = async () => {
      const my = ++jn, box = $("#j-jev"), short = bo.value.trim(), para = lastParagraph(bo.value) || (short.length <= 400 ? short : "");
      if (!box) return; if (!JSHARE("jev") || !JEV() || !para) { box.innerHTML = ""; jp = null; return; }
      if (jevKey(para) === jp) return; jp = jevKey(para); jevStop("journal");
      const hs = found(bo.value), m = await jevMeaning(para, hs, "journal"); if (my !== jn || !$("#j-jev") || !JSHARE("jev")) return;
      const ps = m.jev ? m.pages.filter(x => !hs.some(h => h.p.path === x.path)) : [];
      $("#j-jev").innerHTML = ps.length ? '<div class="pal-sec"><div class="k">' + tag(2, FOUND(m)) + "</div>" + ps.map(jevRow).join("") + "</div>" : "";
    };
    const save = async () => {
      if (!path) { const r = await api("/api/journal", {}); path = r.path; await refreshTree(); const n = await api("/api/note?path=" + encodeURIComponent(path)); const h = n.text.match(/^---\n[\s\S]*?\n---\n?/); saving = h ? h[0] : ""; }
      await api("/api/save", { path, text: (saving != null ? saving : fm) + bo.value });
      $("#j-state").textContent = T("已儲存") + " " + new Date().toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit" });
    };
    const react = () => {
      const hs = found(bo.value);
      if (!$("#j-jev")) $("#pal-body").innerHTML = '<div id="j-names"></div><div id="j-jev"></div><div id="j-ask" class="nx-keep"></div>' + shareHtml();
      $("#j-names").innerHTML = hs.length ? '<div class="pal-sec"><div class="k">' + tag(1) + "</div>" + hs.map(x => nameCard(x, b.nodes.find(n => n.title === x.p.title))).join("") + "</div>" : '<div class="pal-sec muted">' + T('寫到 Lumen AI 裡的名稱，會在這裡出現。') + '</div>';
      $("#j-ask").innerHTML = askHtml();
      if (hs.some(x => !x.linked)) P.play("nod");
    };
    bo.addEventListener("input", () => { P.typed(); jn++; jevStop("journal"); clearTimeout(jt); jt = setTimeout(jev, 2000); clearTimeout(timer); timer = setTimeout(() => { react(); save().catch(e => toast(T("沒存成：") + e.message)); }, 800); });
    $("#pal-body").addEventListener("click", async e => {
      const w = e.target.closest("[data-jshare]");
      if (w) { const on = w.getAttribute("aria-checked") !== "true";
        try { S.tree.journal_share = await api("/api/journal/share", { who: w.dataset.jshare, on }); } catch (x) { toast(T("沒有改成：") + x.message); return; }
        document.querySelectorAll("[data-jshare]").forEach(b => b.setAttribute("aria-checked", String(JSHARE(b.dataset.jshare)))); say(sayEl, JSAY());
        if (w.dataset.jshare === "jev") { if (!on) { jevStop("journal"); jn++; clearTimeout(jt); } jp = null; if (!on) jev(); } $("#j-ask").innerHTML = askHtml(); return; }
      if (e.target.closest("[data-jask]")) { if (!JSHARE(asker())) return; clearTimeout(timer); try { await save(); } catch (x) { toast(T("沒存成：") + x.message); return; } palChat(); askAI(T("讀今天的日記，說說它和 Lumen AI 裡哪些頁有關，標出出處。"), { model: usableModel(), ctx: { path, title: baseName(path), private: true, journal: true }, attach: [] }); return; }
      const l = e.target.closest("[data-link]"); if (l) { linkWord(bo, l.dataset.word, l.dataset.link); grow(); react(); save().catch(() => {}); } });
    react(); bo.focus();
  }
  async function notesAssets(alive) {
    const P = palP, sayEl = $("#pal-say"), main = $("#n-main");
    let data; try { data = await api("/api/attachments"); } catch (e) { data = { files: [] }; }
    if (!alive()) return;
    const files = data.files.slice().sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 40);
    main.innerHTML = '<h2 class="a-title">' + T('附件') + '</h2><p class="lead">' + KL("{0} 個附件。點一個，看哪些筆記連到它。", data.files.length) + "</p>" +
      (files.length ? '<div class="a-list">' + files.map(f => '<button type="button" class="a-row" data-asset="' + esc(f.path) + '"><span class="a-ext">' + esc((f.path.split(".").pop() || "").toUpperCase().slice(0, 4)) + "</span><span>" + esc(baseName(f.path)) + "</span></button>").join("") + "</div>" : '<p class="muted">' + T('還沒有附件。') + '</p>');
    say(sayEl, T("點一個附件，我列出連到它的筆記。"));
    $("#pal-body").innerHTML = "";
    main.addEventListener("click", async e => {
      const a = e.target.closest("[data-asset]"); if (!a) return;
      main.querySelectorAll(".a-row").forEach(r => r.classList.toggle("on", r === a));
      const name = a.dataset.asset.split("/").pop();
      P.set("notice", 700); P.play("hop");
      // 連結筆記: only the notes that really link this file; what is merely similar goes under 相關筆記
      const f0 = data.files.find(f => f.path === a.dataset.asset) || {}, ns = (f0.used_by || []).map(p => ({ path: p, title: baseName(p).replace(/\.md$/, ""), priv: closed(p) }));
      const like = JEV() ? [] : (await pastNotes(name.replace(/\.[^.]+$/, ""))).filter(x => !ns.some(n => n.path === x.path));
      if (!alive() || !main.querySelector('.a-row.on[data-asset="' + CSS.escape(a.dataset.asset) + '"]')) return;
      const rows = xs => xs.map(n => '<button type="button" class="ph-link pal-row" data-ph-open="' + esc(n.path) + '">' + esc(n.title) + "</button>").join("");
      const likeSec = (n, xs) => xs.length ? '<div class="pal-sec"><div class="k">' + tag(n, T("相關筆記")) + "</div>" + rows(xs) + "</div>" : "";
      $("#pal-body").innerHTML = '<div class="pal-sec"><div class="k">' + tag(1, T("連結筆記")) + "</div><b>" + esc(name) + "</b>" +
        '<div id="a-notes">' + (ns.length ? rows(ns) : '<div class="muted">' + T('沒有筆記連到它。') + '</div>') + "</div>" +
        '<div class="acts"><button type="button" class="primary" data-ph-open="' + esc(a.dataset.asset) + '">' + T('打開') + '</button></div></div>' + likeSec(1, like);
      say(sayEl, ns.length ? KL("有 {0} 篇筆記連到它。", ns.length) : T("沒有筆記連到它。"));
      if (!JEV()) return;
      const my = a.dataset.asset, words = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\b\d+\b/g, "").trim();
      if (words.length < 2) return;
      $("#pal-body").insertAdjacentHTML("beforeend", '<div class="pal-sec" id="a-jev"><div class="k">' + tag(2, T("依檔名的意思找…")) + "</div></div>");
      const m = await jevMeaning(words, [], "asset");
      const box = $("#a-jev"); if (!box || !main.querySelector('.a-row.on[data-asset="' + CSS.escape(my) + '"]')) return;
      const pg = m.pages.filter(x => !ns.some(n => n.path === x.path)), nt = (m.notes || []).filter(x => !ns.some(n => n.path === x.path)).slice(0, 4);
      box.innerHTML = pg.length ? '<div class="k">' + tag(m.jev ? 2 : 1, FOUND(m)) + "</div>" +
        pg.map(jevRow).join("") : "";
      if (nt.length) box.insertAdjacentHTML("afterend", likeSec(m.jev ? 2 : 1, nt));
      if (pg.length) say(sayEl, tag(2) + " " + (pg[0].unsure ? KL("依檔名，最接近的是「{0}」，Jev 不確定。", esc(pg[0].title)) : KL("依檔名，它和「{0}」有關。", esc(pg[0].title))));
    });
  }

  // ================================================================ which main screen
  let current = 0;
  function mount(i) { V = VIEWS[i]; if (HOME) { document.body.classList.remove("proto-v1", "proto-v2", "proto-v3"); document.body.classList.add("proto-v" + V); homeCols(); renderHome(); } else enterHome(); }
  function setActive(i) {
    if (i < 0 || i >= VIEWS.length) return;
    current = i;
    const url = new URL(location); url.searchParams.set("v", VIEWS[i]); history.replaceState(history.state, "", url);
    try { sessionStorage.setItem("proto.v", String(VIEWS[i])); } catch (e) {}   // the app drops the query string on load
    mount(i);
  }
  document.addEventListener("keydown", e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {   // the next or previous place, in the tabs' order
      const o = railOrder(), i = o.indexOf(curPlace() === "chat" ? "wiki" : curPlace()); showPlace(o[(i + (e.key === "ArrowRight" ? 1 : -1) + o.length) % o.length]); }
  });
  let requested = parseInt(new URLSearchParams(location.search).get("v"), 10);
  if (!(requested >= 1)) try { requested = parseInt(sessionStorage.getItem("proto.v"), 10); } catch (e) {}
  if (!(requested >= 1)) { requested = lsGet("start", 3); if (requested === 1 || requested === 2) lsSet("tab2", requested === 1 ? "journal" : "notes"); }          // a fresh start: the page you chose to open on
  current = requested === 3 ? 1 : 0;
  V = VIEWS[current];
  (async () => { while (!S.tree) await new Promise(r => setTimeout(r, 100)); PL = { left: L.leftOff, right: L.rightOff }; HOME = false; enterHome(); })();   // start on the home
  Object.assign(NX, { found, isAsk, startQs, brain, ain, cost, estAsk, estIngest, JEV, Mind, tag, draftFrom, TYPE, pal, say, showPlace, curPlace, railOrder, saveRailOrder, renderHome, chatMode, lsGet, lsSet, home: () => HOME, split: () => SPLIT, setSplit, view: () => V, setP: p => { palP = p; } });
})();
