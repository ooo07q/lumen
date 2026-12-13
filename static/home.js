window.NX = Object.assign(window.NX || {}, { sync() {}, chat() {} });
// Two main screens, each can be the page Lumen opens on.
// 筆記: write notes, the journal, look at attachments. 知識庫: ask it, search it, walk it.
// A small character (Lumen) lives on every screen and shows the three layers at work:
// layer 1 (on this Mac) runs on this Mac on every pause; layer 2 「Jev」 once per finished paragraph;
// layer 3 (Claude or ChatGPT) only when you press, with an estimate of the tokens it will use.
(() => {
  const NAMES = { 2: T("筆記"), 3: T("知識庫") }, VIEWS = [2, 3];   // 問答 is part of 知識庫
  let CHAT = false;                                    // 知識庫 is showing the conversation instead of the map
  let SPLIT = false; const host = () => $(SPLIT ? "#home" : "#view");   // split: the main screen stands in its own pane, the note keeps #view
  let V = 3, HOME = true, PL = null, seq = 0, BRAIN = null;
  const orig = { renderView, openNote, activate, showRight, loadPanel, renderAI };
  const lsGet = (k, d) => { try { const v = localStorage.getItem("proto." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem("proto." + k, JSON.stringify(v)); } catch (e) {} };
  const brain = async () => BRAIN || (BRAIN = await api("/api/home/brain"));
  const TYPE = { concept: T("概念"), entity: T("人物・實體"), source: T("來源"), analysis: T("分析") };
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
    HOME = false; document.body.classList.remove("proto-home", "proto-chat"); document.documentElement.classList.remove("lx-wait");   // no map to open with: the bar shows at once
    const ai = $("#ai");
    const own = tab() && tab().kind === "chat" && $("#view").contains(ai);   // a conversation tab shown alone keeps its conversation (only the map is left)
    if (ai.parentElement !== $(".right") && !own) {
      $(".right").appendChild(ai); AI.ctx = undefined;
      S.rtab = "note"; ai.hidden = true; $("#panel").hidden = false;   // back from a chat: what is under the note shows again
      document.querySelectorAll(".rtabs button").forEach(b => b.classList.toggle("on", b.dataset.rtab === S.rtab));
    }
    if (PL) setCols(PL.left, PL.right); else setCols(false, false);
    homeBtn(); railMark();
  }
  window.renderView = function () {
    if (SPLIT && !tab()) setSplit(false, "home");
    if (SPLIT) { if (!($("#ph") && host().dataset.shown === "home" + V)) renderHome(); return orig.renderView(); }
    if (HOME || !tab()) {
      if (!HOME) { HOME = true; document.body.classList.add("proto-home"); homeBtn(); }
      if ($("#ph") && $("#view").dataset.shown === "home" + V) return;   // a redraw mustn't wipe what you typed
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
    else { if (tab()) stash(); parkAI(v); v.replaceChildren(); panelWait++; SPLIT = false; move(h, v); v.dataset.tab = ""; }
    document.body.classList.toggle("nx-split", SPLIT); return true;
  }
  window.loadPanel = function (f) { if (HOME && !SPLIT) return; return orig.loadPanel(f); };
  // a note opened from the map (its card, a page in a list on it, a tab, or 下一頁) leaves the words typed there behind: the box is empty on the
  // note (2026-12-09, the user); ⌘[ back to the typing step brings them again (its history entry keeps them). Beside the map (split) they stay with the map.
  function leaveMap() { const box = $("#search"), typed = !SPLIT && NX.atMap && NX.atMap() && box && box.value; leaveHome(); if (typed && !HOME) { box.value = ""; if (NX.addSource && NX.addSource.hint) NX.addSource.hint(); } }
  window.openNote = function (p, o) { if (!(o && o.background)) leaveMap(); return orig.openNote(p, o); };   // in the background: the main screen stays (split() opens one this way first)
  window.activate = function (i, push) { leaveMap(); return orig.activate(i, push); };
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
  NX.homePlace = () => curPlace();
  NX.renamePath = navRenamed;   // app.js: call with (old path, new path) after a note, file or folder is renamed or moved
  function showPlace(k) { if (k === "chat") return chatMode(); if (k === "ai") k = "wiki"; const [v, t] = GO[k]; CHAT = k === "chat"; if (t) lsSet("tab2", t); if (v === V && HOME) renderHome(); else go(v); }
  function homeRecord() {
    if (NAV.restoring) return;
    const k = curPlace(), cur = history.state, url = location.pathname + location.search;
    if (!cur) history.replaceState({ i: NAV.i, home: k }, "", url);
    else if (cur.home !== k) { NAV.i++; NAV.max = NAV.i; history.pushState({ i: NAV.i, home: k }, "", url); try { sessionStorage.setItem("nav-max", NAV.max); } catch (err) {} }
  }
  window.addEventListener("popstate", e => {
    const st = e.state; if (!st) return;
    const qk = $("#quick"); if (qk) qk.hidden = true;   // the list belonged to the words on the screen you left
    if (st.home) { NAV.i = st.i || 0; NAV.restoring = true;
      try { if (HOME && st.home === curPlace() && NX.kmGo && NX.kmGo(st.focus, st.q, st.pick)) return;   // still on the map: it moves there, as a click does
        if (st.focus) lsSet("focus", st.focus); const box = $("#search"); if (box) box.value = st.q || "";   // the words that were in the box on that screen, or none
        showPlace(st.home); } finally { NAV.restoring = false; } }
    else if (st.tab != null && HOME && !SPLIT && (st.path || S.tabs.some(t => t.id === st.tab))) { leaveMap(); orig.renderView(); }   // back to the note you had open (forward from the typing step too: its words stay with the map)
  });

  function renderHome() {
    const v = host(), my = ++seq, ai = $("#ai");
    parkAI(v); void ai;   // never wipe the conversation with the view
    v.dataset.tab = ""; v.dataset.shown = "home" + V; if (!SPLIT) panelWait++; homeRecord();
    document.body.classList.remove("proto-chat");
    if (V === 3 && CHAT && AI.turns.length) return chatMode();
    v.innerHTML = placeTabs() + '<div class="ph ph' + V + '" id="ph"><p class="muted"><span class="spin"></span></p></div>';
    const el = $("#ph");
    railMark();
    if (!S.tree) return;
    if (V !== 3 || CHAT) document.documentElement.classList.remove("lx-wait");   // the opening plays only with the map (km.css)
    (V === 2 ? homeNotes : NX.brain)(el, () => my === seq && HOME).catch(e => { el.innerHTML = '<p class="muted">' + esc(e.message) + "</p>"; });
    homeBtn(); NX.sync();
  }
  document.addEventListener("click", e => {
    const ph = e.target.closest("#ph, #ph-chat"); if (!ph) return;
    const o = e.target.closest("[data-ph-open]");
    if (o) { e.stopPropagation(); openNote(o.dataset.phOpen, { newTab: e.metaKey || e.ctrlKey }); }
  }, true);
  // ================================================================ no character (2026-12-04)
  // The drawn and the 3D character were taken out at the user's request (「不要有任何角色」). What used to drive it still
  // calls pal(): it now keeps only the state (set / play / typed …) and draws nothing, and its slot stays hidden.
  // The old drawing is in git history (before 2026-12-04) if it ever comes back.
  function pal(el) {
    el.hidden = true; el.dataset.state = "idle";
    let timer = 0;
    const P = {
      el,
      set(s, ms) { clearTimeout(timer); el.dataset.state = s; if (ms) timer = setTimeout(() => { el.dataset.state = "idle"; }, ms); },
      get state() { return el.dataset.state; },
      form() {}, play() {}, typed() {}, look() {}, stop() { clearTimeout(timer); },
    };
    return P;
  }
  window.protoChat = () => chatMode();
  const say = (el, html) => { if (!el) return; el.innerHTML = html; el.animate([{ opacity: 0, transform: "translateY(2px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }); };
  // ================================================================ the three layers
  // the AI the answers come from: the one picked in the model menu (Claude or ChatGPT); buttons follow it at once
  const AIN = () => isGpt(aiModel()) ? "ChatGPT" : "Claude Code", ain = () => '<span class="ain">' + AIN() + "</span>";
  const refreshAin = () => document.querySelectorAll(".ain").forEach(x => { if (x.textContent !== AIN()) x.textContent = AIN(); });
  const setPref0 = setPref, setConn0 = setConn;
  window.setPref = function (k, v) { setPref0(k, v); if (k === "aiModel") refreshAin(); };
  window.setConn = function (st) { setConn0(st); refreshAin(); };
  const TIER = { 1: T("相關概念"), 2: "Jev", get 3() { return AIN(); } };   // no star anywhere (2026-12-04, the user's choice): the tag is its name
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
  const FOUND = m => m.jev ? T("Jev 語意搜尋") : m.linked ? T("Lumen 從連結找到") : T("Lumen 依關鍵字找到");   // Jev under 0.8: the same label, the rows only fainter (jevTier; the user, 2026-12-13)
  const tag = (n, text) => '<span class="tier t' + n + '"><i></i>' + esc(text || TIER[n]) + "</span>";
  // 請 AI 看看這段 sends the note's title and the paragraph the cursor is in; with words selected, the title and them
  // (sel, 看看選的這幾句). Not the whole note, and not the note as background (2026-12-10, the user)
  const readLabel = sel => KL(sel ? "請 {0} 看看選的這幾句和知識庫哪裡不一樣" : "請 {0} 看看這段和知識庫哪裡不一樣", ain());
  const readQ = (title, text, sel) => T(sel ? "看看選的這幾句，說說和知識庫哪裡說法不一樣：" : "看看正在寫的這段，說說和知識庫哪裡說法不一樣：") + "\n\n" + ((title || "").trim() ? title.trim() + "\n" : "") + String(text || "").trim();
  // what it searches the knowledge base for: the title and that paragraph or those words, up to 600 characters (the note's
  // start when there is none), not the whole note, which no search address holds (2026-12-10, the user)
  const READ_FIND = 600;
  const readFind = (title, para, text) => (((title || "").trim() + "\n" + ((para || "").trim() || String(text || "").replace(/^---\n[\s\S]*?\n---\n?/, "").trim())).trim()).slice(0, READ_FIND);
  // Jev by meaning, for a paragraph (assist.js asks for the one being written) or a whole note as it opens (snip: its related
  // notes come with the line where the words are, server.py note_search): each text once
  const JEV_DONE = new Map();
  const sure = r => { const l = (r.results || []).filter(x => x.type === "concept" || x.type === "entity" || x.type === "source"); if (r.mode !== "jev") return l; return jevPick(l, "score"); };
  const jevRow = x => '<button type="button" class="ph-link pal-row' + (x.unsure ? " weak" + (x.unsure === 2 ? " weak2" : "") : "") + '" data-ph-open="' + esc(x.path) + '">' + esc(x.title) + '<span class="muted"> · ' + esc(TYPE[x.type] || "") + "</span></button>";
  async function jevMeaning(p, hs, box, snip) {
    const JJ = box === "journal"; if (JJ && !JSHARE("jev")) return { jev: false, pages: [] };
    const key = (JEV() ? "j:" : "k:") + (snip ? "s:" : "") + jevKey(p);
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
    const pr = jevSearch(box || "note", "/api/search?near=1&" + (JJ ? "journal=1&" : "notes=1&") + (snip ? "snip=1&" : "") + "q=" + encodeURIComponent(p.slice(0, 400)) + (on ? "" : "&mode=bm25")).then(r => { if (on && !jevKeep(r)) drop(); return r; }, e => { drop(); throw e; }).then(r => ({
      jev: r.mode === "jev", pages: sure(r).slice(0, 4),
      more: sure(r).slice(0, 10),   // for "not linked yet"
      notes: (r.notes || []).slice(0, 5),
    })).catch(() => ({ jev: false, pages: [] }));
    JEV_DONE.set(key, pr);
    return pr;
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
  const nextBox = (p, line, buttons, act) => act && Learn.quiet(act) ? "" :
    '<div class="next ph-in"' + (act ? ' data-act="' + esc(act) + '"' : "") + '><div class="next-k">' + by(p) + '</div><div class="next-line">' + line + "</div>" +
    '<div class="acts">' + (buttons || "") + (act ? ('<button type="button" class="ghost" data-nope>' + T('不用') + '</button>') : "") + "</div></div>";
  const showForm = (P, intent) => { if (P && FORM[intent]) P.form(FORM[intent], 4000); };
  document.addEventListener("click", e => {             // capture: record before a handler redraws the box
    const box = e.target.closest(".next[data-act]"); if (!box) return;
    if (box.closest(".ai-next") && e.target.closest("button")) nextHTML = "";   // answered (either way): it is not drawn again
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
      out.push(nextBox({ by: 0 }, KL("剛儲存的「{0}」還沒整理進知識庫。", esc(saved.title)), '<button type="button" class="primary" data-ph-ingest="' + esc(saved.path) + '" data-mind-ingest="' + esc(saved.path) + '">' + T('整理進知識庫') + '</button>', "resume-ingest"));
    if (screen === "notes" && asked) out.push(nextBox({ by: 0 }, KL("剛才問了「{0}」。把回答寫成筆記？", esc(asked.q.slice(0, 40))), '<button type="button" data-answer-note>' + T('寫成筆記') + '</button>', "resume-answer-note"));
    else if (screen === "notes" && walked) out.push(nextBox({ by: 0 }, KL("你剛才在看「{0}」。寫寫你的想法？", esc(walked.title)), '<button type="button" data-write-about="' + esc(walked.title) + '">' + T('寫寫看') + '</button>', "resume-write"));
    return out.filter(Boolean).slice(0, screen === "ask" ? 1 : 2).join("");
  }
  // an answer or a page becomes a draft in 筆記
  function draftFrom(title, body) { lsSet("draft", { title, body }); lsSet("tab2", "notes"); if (V === 2) renderHome(); else go(2); }
  document.addEventListener("click", e => {
    if (e.target.closest("[data-answer-note]")) {
      const a = Mind.last("answered", 3), t = AI.turns.filter(x => x.status === "done" && x.text && !(x.ctx && x.ctx.journal)).pop();
      if (a) draftFrom(a.q.slice(0, 30), (t && t.q === a.q ? t.text : "") + "\n\n" + T("想法：") + "\n");
      return;
    }
    const w = e.target.closest("[data-write-about]"); if (w) { draftFrom("", "[[" + w.dataset.writeAbout + "]] "); return; }
    const g = e.target.closest("[data-mind-ingest]"); if (g) Mind.set("saved", g.dataset.mindIngest, { ingested: true });
  }, true);


  // ================================================================ shared: what Lumen notices while you write
  // All of it runs on this Mac (names in the knowledge base, keyword search of your notes); AI is used only when you ask.
  let NAMEIDX = null;
  function names() {
    if (NAMEIDX && NAMEIDX.tree === S.tree && NAMEIDX.t === T2S) return NAMEIDX;
    NAMEIDX = []; NAMEIDX.tree = S.tree; NAMEIDX.t = T2S;   // made again for a new list, and once the table for 简/繁 is in
    for (const p of S.tree.pages) {
      if (p.type !== "concept" && p.type !== "entity") continue;
      for (const n of [p.title, ...(p.aliases || [])]) if (n && n.length >= 2) NAMEIDX.push({ n: foldAt(n.toLowerCase()), cjk: /[㐀-鿿぀-ヿ]/.test(n), p });
    }
    return NAMEIDX;
  }
  function found(text) {
    const low = foldAt(text.toLowerCase()), hits = new Map();   // folded: 工作记忆 finds the page called 工作記憶; the word is kept as written
    for (const x of names()) {
      const i = low.indexOf(x.n);
      if (i < 0) continue;
      if (!x.cjk && (/[a-z0-9]/.test(low[i - 1] || "") || /[a-z0-9]/.test(low[i + x.n.length] || ""))) continue;
      const linked = low.includes("[[" + foldAt(x.p.title.toLowerCase()));
      const h = hits.get(x.p.path);
      if (!h || i < h.i) hits.set(x.p.path, { p: x.p, i, word: text.substr(i, x.n.length), linked });
    }
    return [...hits.values()].sort((a, b) => a.i - b.i).slice(0, 6);
  }
  const isAsk = s => { s = s.trim(); return !!s && !s.includes("\n") && (/[?？]$/.test(s) || /(嗎|吗|呢)$/.test(s) ||
    /^(為什麼|怎麼|怎樣|如何|什麼|哪|是否|有沒有|請|幫我|比較|總結|解釋|列出|找出|告訴)/.test(s) || /^(what|why|how|who|when|which)\b/i.test(s)); };
  const pastNotes = async q => { try { return ((await api("/api/search?mode=notes&notes=1&q=" + encodeURIComponent(q))).notes || []).slice(0, 3); } catch (e) { return []; } };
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
        const old = N.path, r = await api("/api/rename", { path: old, name: title.trim() }); N.path = r.path; named = title; N.keep(title, body); if (NX.renamePath) NX.renamePath(old, r.path);
        const n = await api("/api/note?path=" + encodeURIComponent(N.path)); N.mtime = n.mtime; const m = n.text.match(/^---\n[\s\S]*?\n---\n?/); N.head = m ? m[0] : "";
        refreshTree(); Mind.add("saved", { key: N.path, path: N.path, title: baseName(N.path), len: body.length });
      }
    });
    return N;
  }
  document.addEventListener("click", e => { const g = e.target.closest("#ph [data-ph-ingest]"); if (g) startAgent("ingest", { path: g.dataset.phIngest }); });
  const startQs = b => {
    const n = b.nodes, out = [];
    const pair = n.find(x => x.neighbors.length && x.type === "concept");
    if (pair) out.push(KL("「{0}」和「{1}」有什麼關係？", pair.title, pair.neighbors[0].title));
    if (n[1]) out.push(KL("筆記裡怎麼討論「{0}」？", n[1].title));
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
  // the conversation opens as its own tab, like a note (2026-12-04): beside the map, on the side notes take in split view
  // (the right unless you moved it). Before, it took the place of the map.
  // Each conversation is a tab of its own (2026-12-04), like a note: 新對話 opens a new one, one from 對話紀錄 opens in its
  // own (or goes to it if it is open). The one on screen lives in AI; the others keep theirs in their tab until shown again.
  const AIK = ["turns", "id", "saved", "ctx", "attach", "list", "draft"], freshAI = () => ({ turns: [], id: null, saved: "", ctx: null, attach: [], list: null, draft: "" });   // draft: what is typed and not sent stays with its conversation
  let aiOwner = null;                                                  // the tab whose conversation is in AI now
  const chatTab = c => ({ id: ++tabSeq, kind: "chat", path: null, title: T("新對話"), chat: c });
  function swapTo(t) {
    if (aiOwner === t) return;
    const inp = $("#ai-input");
    if (aiOwner && S.tabs.includes(aiOwner)) { AI.draft = inp ? inp.value : ""; aiOwner.chat = Object.fromEntries(AIK.map(k => [k, AI[k]])); }
    if (t.chat) { Object.assign(AI, t.chat); if (inp) inp.value = AI.draft || ""; }   // the first tab ever takes what AI already holds (the last conversation)
    t.chat = null; aiOwner = t; doneSeen = -1; lastStatus = "";      // the line at the top says where this conversation stands, not the last one
    if (t.want != null) {                                              // a conversation tab kept over a reload (2026-12-07): its talk is read back now,
      const w = t.want; t.want = null; t.pending = w;                                 // after the start-up's own read (app.js __aiFirst), then a job still running shows again
      const go = () => { if (aiOwner !== t) { t.pending = null; t.want = w; t.chat = freshAI(); return; }   // left before it was read: read it next time
        (w ? o0(w) : Promise.resolve((AI.id || AI.turns.length) ? (Object.assign(AI, freshAI()), renderAI()) : 0))
          .then(() => { t.pending = null; if (aiOwner === t) chatTitle(); return !w && aiOwner === t && api("/api/agent/running"); }).then(r => r && aiOwner === t && resumeAgent(r.id)).catch(() => {}); };
      (window.__aiFirst || Promise.resolve()).then(go, go);
    }
  }
  function chatTitle() {                                              // the tab says what was asked first, short
    if (!aiOwner || aiOwner.pending != null) return; const q = (AI.turns.find(x => x.q) || {}).q, ag = AI.turns.find(x => x.kind === "agent") || {}, k = ag.task;
    const n = q ? (q.length > 18 ? q.slice(0, 17) + "…" : q) : k === "lint" ? T("檢查知識庫") : k === "contradiction" ? (TS(ag.label) || T("記錄衝突")) : k ? T("整理筆記") : T("新對話");   // 記下矛盾：X, as its heading says (the tab ends in … when it is long)
    if (!q && !k && aiOwner.kept) return;                              // a kept tab (a job read back from the server) keeps the name it had
    if (aiOwner.title !== n) { aiOwner.title = n; renderTabbar(); }
  }
  window.chatIdOf = t => (t.pending != null ? t.pending : t === aiOwner ? AI.id : (t.chat && t.chat.id) || t.want) || null;   // app.js keepTabs
  // a name Lumen gave (not a question) is kept by what it means, so it follows the language (2026-12-09 QA: 「새 대화」 stayed in English)
  const NAMED = { "新對話": "新对话", "整理筆記": "整理笔记", "檢查知識庫": "检查知识库" };
  const ownName = s => Object.keys(NAMED).find(k => [k, NAMED[k], LUMEN_EN[k], LUMEN_JA[k], LUMEN_KO[k]].includes(s));
  window.restoreChatTab = (id, title) => { const t = chatTab(freshAI()); t.want = id; if (title) { const k = ownName(title); t.title = k ? T(k) : title; t.kept = true; } S.tabs.push(t); window.__tabsKept = true; };
  // a conversation not asked anything yet: 新對話 goes to it instead of opening a second empty one (2026-12-09, the user)
  const blank = c => c.kind === "chat" && !(c === aiOwner ? AI.turns.length || AI.id : c.want || c.pending || (c.chat && (c.chat.turns.length || c.chat.id)));
  function openChatTab(c) {
    const e = c ? -1 : S.tabs.findIndex(blank);
    if (e >= 0) { if (e !== S.active) { stash(); S.active = e; } if (!SPLIT && HOME) setSplit(true); else window.renderView(); renderTabbar(); navRecord(); return; }
    stash(); S.tabs.push(chatTab(c || freshAI())); S.active = S.tabs.length - 1; if (!SPLIT && HOME) setSplit(true); else window.renderView(); renderTabbar(); navRecord(); }   // a tab on the whole screen: the new one takes its place there
  const o0 = window.openChat;
  window.openChat = function (id) {                                    // a saved conversation: its own tab
    const open = S.tabs.find(t => t.kind === "chat" && (t === aiOwner ? AI.id : t.chat && t.chat.id) === id);
    if (open === aiOwner && tab() === open) { AI.list = null; renderAI(); return; }   // the one on screen: back to it
    if (open) { activate(S.tabs.indexOf(open)); return; }
    if (aiOwner && S.tabs.includes(aiOwner) && (AI.turns.length || AI.id)) { AI.list = null; openChatTab(); }
    return o0(id);
  };
  { const c0 = window.closeTab; window.closeTab = function (i) {     // closing a conversation stops what is still being written in it
    const t = S.tabs[i]; if (t && t.kind === "chat") { (t === aiOwner ? AI.turns : (t.chat || {}).turns || []).forEach(leave); if (t === aiOwner) { Object.assign(AI, freshAI()); aiOwner = null; } }
    return c0.apply(this, arguments); }; }
  function chatMode(fresh) {                                          // fresh: asked from a note, so a conversation of its own, next to that note
    if (!S.tree) return;
    CHAT = false; document.body.classList.remove("proto-chat");
    let i = S.tabs.indexOf(aiOwner); if (i < 0) i = S.tabs.findIndex(t => t.kind === "chat");
    const used = c => c === aiOwner ? AI.turns.length || AI.id : c.want != null || (c.chat && (c.chat.turns.length || c.chat.id));
    if (fresh && i >= 0 && used(S.tabs[i])) { const e = S.tabs.findIndex(blank); if (e >= 0) i = e; else { const at = S.active >= 0 ? S.active + 1 : S.tabs.length; S.tabs.splice(at, 0, chatTab(freshAI())); i = at; } }   // an empty conversation already open takes the question
    if (i < 0) { S.tabs.push(chatTab(aiOwner ? freshAI() : null)); i = S.tabs.length - 1; }
    // the note on screen before the conversation took its place: asked from a note, it goes along as the background (one.js)
    const was = tab(); NX.chatFrom = was && was.kind === "note" && was.note ? { path: was.path, title: was.title, private: !!was.note.private } : null;
    if (S.active !== i || !SPLIT) { stash(); S.active = i; AI.ctx = null; }   // come from the map or a note: no background; asked from inside the tab, the one you picked stays
    if (!SPLIT) setSplit(true); else window.renderView();
    if (tab() && $("#view").dataset.tab !== String(tab().id)) window.renderView();   // from a full-screen note the split keeps that note on screen: show the conversation (2026-12-07)
    renderTabbar(); navRecord();
  }
  NX.openKeptChat = i => { if (!S.tabs[i]) return; S.active = i; if (!SPLIT) setSplit(true); if ($("#view").dataset.tab !== String(tab().id)) window.renderView(); renderTabbar(); };   // app.js restoreTabs
  // organising or checking opens like a question (2026-12-04): in a conversation tab, not on a line at the top. It takes
  // the place of the note it came from: the next tab after it, in the same pane (full screen if the note was). From the map
  // with no note on screen: beside the map, like a question. Started inside a conversation, it stays in that conversation.
  NX.jobTab = function () {
    if (!S.tree) return;
    CHAT = false; document.body.classList.remove("proto-chat");
    const cur = tab(), seen = cur && (SPLIT || !(NX.home && NX.home()));
    const prev = NX.jobAfter;                                          // the next of several queued notes (addsrc.js): it goes on in the
    if (prev && !(cur && cur === aiOwner && seen)) {                   // queue's conversation; you are elsewhere, so the screen stays (the pill under the top bar shows it)
      const own = S.tabs.find(t => t.kind === "chat" && (t === aiOwner ? AI.turns : (t.chat || {}).turns || []).includes(prev));
      if (own !== aiOwner) { const t = own || chatTab(freshAI()); if (!own) { t.title = T("整理筆記"); S.tabs.push(t); } swapTo(t); }
      renderTabbar(); return;
    }
    if (!(cur && cur === aiOwner && seen)) { stash(); const at = cur ? S.active + 1 : S.tabs.length; S.tabs.splice(at, 0, chatTab(freshAI())); S.active = at; }
    if (!seen && !SPLIT) setSplit(true); else window.renderView();
    renderTabbar(); navRecord();
  };
  function chatView(v) {
    let box = v.querySelector("#ph-chat");
    if (!box) {
      v.innerHTML = '<div class="ph-chat" id="ph-chat"><div class="chat-head"><span class="lu-slot" hidden id="chat-lu"></span><span class="lu-say" id="chat-say"></span>' +
        '<button type="button" class="ghost" id="chat-list"></button><button type="button" class="ghost" id="chat-new">' + T('新對話') + '</button></div><div id="chat-next"></div></div>';
      box = $("#ph-chat");
      box.addEventListener("click", e => e.stopPropagation());
      chatPal = pal($("#chat-lu"), "guide"); doneSeen = -1;   // drawn again (back to this tab): the line says where the last answer stands
      // one header row: the conversation's own row (對話 / 對話紀錄 / 新對話) is hidden here (home.css) and its buttons live in this one
      $("#chat-new").addEventListener("click", () => openChatTab());   // a new conversation is a new tab; the one you were in stays in its own
      $("#chat-list").addEventListener("click", () => { if (AI.list) { AI.list = null; renderAI(); } else showChats(); });
    }
    swapTo(tab());
    const ai = $("#ai"); if (ai.parentElement !== box || ai.nextElementSibling !== $("#chat-next")) box.insertBefore(ai, $("#chat-next")); ai.hidden = false; S.rtab = "ai";   // moved only when it must: a move takes the focus out of the box
    renderAI(); railSync();
  }
  // the character follows the conversation: deep while Claude works, happy when an answer arrives
  let doneSeen = 0, lastStatus = "";
  // what to do after an answer lives inside the box to ask, as its first row (2026-12-04, the user's choice: one card, not
  // a second one under it). The box is drawn again on every renderAI, so the row is kept here and put back each time.
  let nextHTML = "", nextFor = null, nextNew = false;
  const placeNext = () => {
    if (nextFor !== AI.id) nextHTML = "";
    const comp = $("#ph-chat .ai-composer"); if (!comp) return;
    let n = comp.querySelector(":scope > .ai-next"); if (!nextHTML) { if (n) n.remove(); return; }
    if (!n) { n = document.createElement("div"); n.className = "ai-next" + (nextNew ? " ai-next-new" : ""); nextNew = false; comp.prepend(n); }   // only its first showing moves
    if (n.innerHTML !== nextHTML) n.innerHTML = nextHTML;
  };
  window.renderAI = function () {
    orig.renderAI(); if ($("#ph-chat")) chatTitle(); placeNext();
    const cl = $("#chat-list"), cn0 = $("#chat-new"); if (cl) cl.textContent = AI.list ? T("回到對話") : T("對話紀錄"); if (cn0) cn0.hidden = !(AI.turns.length || AI.list);
    const t = AI.turns[AI.turns.length - 1], inTab = !!$("#ph-chat"), P = inTab ? chatPal : palP, sayEl = inTab ? $("#chat-say") : $("#pal-say");
    if (!t && P && P.el.isConnected) { P.set("idle"); if (sayEl && sayEl.textContent) sayEl.textContent = ""; }   // an empty conversation: an empty line
    if (!t || !P || !P.el.isConnected) return;
    const busy = /finding|asking|writing|starting|running|planning|acting/.test(t.status || "");   // acting: a job writing the pages (2026-12-04: the line said 在想… through it)
    if (busy) {
      const now = t.status + (t.model || "") + (t.retried || "");
      if (P.state !== "deep" || now !== lastStatus) {
        lastStatus = now; P.set("deep");
        say(sayEl, t.status === "finding" ? tag(1) + " " + T("正在知識庫裡搜尋相關的頁面…") : t.status === "acting" ? tag(3) + " " + T("正在整理…") : tag(3) + " " + (t.model ? cap(t.model) : AIN()) + (t.retried ? (" " + T("正在重新回答…")) : t.text ? (" " + T("正在寫…")) : " " + T("正在想…")));
      }
      nextHTML = ""; placeNext();
    } else if (t.kind === "agent" && (P.state === "deep" || doneSeen !== AI.turns.length + t.status)) {
      // a job (整理 / 檢查) has its own words: waiting for you, or finished; not 「回答好了」
      doneSeen = AI.turns.length + t.status; P.set("idle");
      say(sayEl, tag(3) + " " + (t.status === "waiting" ? T("計畫好了，等你看過") : t.status === "done" ? (t.task === "lint" ? T("檢查好了") : t.task === "contradiction" ? T("記好了") : T("整理好了")) :
        t.status === "cancelled" ? T("已取消") : t.status === "stopped" ? T("已停止") : t.status === "error" ? T("沒有完成") : ""));
    } else if (t.kind !== "agent" && (P.state === "deep" || doneSeen !== AI.turns.length)) {   // a job's line is the branch above's, every time
      const fresh = P.state === "deep" || !t.restored;   // a conversation read back (opened from the list, ⌘Z, a reload) was answered before: no 「回答好了」 (2026-12-10)
      doneSeen = AI.turns.length; P.set("idle");
      if (t.status === "done" && !fresh) { if (sayEl && sayEl.textContent) sayEl.textContent = ""; nextHTML = ""; placeNext(); }
      else if (t.status === "done") {
        P.set("happy", 1400); say(sayEl, tag(3) + " " + T("回答好了。裡面的頁面都可以點擊打開。"));
        const jn = t.ctx && t.ctx.journal;   // an answer about the journal goes no further
        if (t.q && !jn && !t.guide) Mind.add("answered", { key: t.q, q: t.q });
        const top = t.text ? found(t.text)[0] : null;
        const cv = $("#ai-conv"); if (cv && !cv._held) requestAnimationFrame(() => { if (cv.isConnected && !cv._held) showTurn(cv); });   // the row of what to do next takes room: the end stays in sight
        if (inTab && !jn && !t.guide) nextFor = AI.id, nextNew = true, nextHTML = nextBox({ by: 1 }, T("接著做什麼？"), '<button type="button" data-answer-note>' + T('把回答寫成筆記') + '</button>' +
          (top ? '<button type="button" data-k-focus="' + esc(top.p.path) + '">' + KL("到知識庫看「{0}」", esc(top.p.title)) + "</button>" : ""), "after-answer");
        placeNext();
      }
      else if (t.status === "stopped" || t.status === "cancelled") say(sayEl, tag(3) + " " + (t.status === "stopped" ? T("已停止") : T("已取消")));   // before 2026-12-04 the line kept saying 「在想…」
      else if (t.status === "error") { P.set("confused", 5000); say(sayEl, t.suggest ? KL("{0} 試了 3 次都沒有正常回答，要換一個模型嗎？", cap(t.suggest)) : T("這次沒有回答成功，可以再問一次。")); }
    }
  };
  // ================================================================ 2 筆記 · 日記 · 附件
  let palP = null;
  function palChat() {
    NX.chat();
  }
  const T2 = { raw: ["notes", T("筆記")], journal: ["journal", T("日記")], assets: ["assets", T("附件")], wiki: ["wiki", T("知識庫")] };   // same order as the rail
  // a tap changes the page at once, which redraws the tabs: the pressed look carries over to the new ones for its ~120 ms
  let tabP = { k: "", t: -1e9 };
  document.addEventListener("pointerdown", e => { const t = e.button === 0 && e.target.closest && e.target.closest(".n-tabs [data-tab2]"); if (t) tabP = { k: t.dataset.tab2, t: performance.now() }; }, true);
  const placeTabs = () => { const on = V === 3 ? "wiki" : lsGet("tab2", "notes"), left = PRESS_MS - (performance.now() - tabP.t);
    if (left > 0) setTimeout(() => document.querySelectorAll(".n-tabs .pressed").forEach(x => x.classList.remove("pressed")), left + 1);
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
    // 筆記 and 日記: what Lumen finds stands beside the paragraph being written (assist.js, 旁註, 2026-12-09); 附件 keeps its column
    el.innerHTML = '<div class="n-grid"><div class="n-main ph-in" id="n-main"></div>' + (tab2 === "assets" ?
      '<aside class="pal" id="pal"><div class="pal-head"><span class="lu-slot" hidden id="pal-lu"></span><div class="pal-who"><b>Lumen</b><span class="lu-say" id="pal-say"></span></div></div>' +
      '<div class="pal-body" id="pal-body"></div><div class="pal-chat" id="pal-chat"></div></aside>' : "") + "</div>";
    palP = tab2 === "assets" ? pal($("#pal-lu"), "archive") : null;
    if (tab2 === "assets") $("#pal-chat").addEventListener("click", e => e.stopPropagation());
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
    for (const n of ["paste", "drop"]) bo.addEventListener(n, e => { const t = n === "paste" ? e.clipboardData : e.dataTransfer; if (t && t.files && t.files.length) { e.preventDefault(); toast(T("先打開這篇筆記，再加上圖片或檔案。")); } });
    bo._open = name => { const p = resolveLink(name); if (p) openNote(p); };
    return { ti: $("#w-title"), bo, grow };
  }
  async function notesWrite(b, alive) {
    const d = lsGet("draft", { title: "", body: "" }), N = noteFile(d), now = await N.load();
    if (!alive()) return;
    if (N.path && now === undefined) { d.title = d.body = ""; d.path = N.path = ""; }   // the note was deleted or moved: a fresh page
    else if (now != null) { d.body = now; if (!d.title) d.title = ""; N.loaded(d.title || "", now); }
    lsSet("draft", { id: N.id, title: d.title || "", body: d.body || "", path: N.path });
    const { ti, bo } = writer($("#n-main"), d, T("從這裡開始寫…"));
    $("#w-acts").innerHTML = '<span id="w-state" role="status">' + (N.path ? T("會自動儲存。") : T("開始寫，就會建立一篇筆記。")) + '</span><button class="ghost" id="w-new" type="button"' + (N.path ? "" : " hidden") + '>' + T('寫新的筆記') + '</button><span class="w-saved" id="w-saved"></span>';
    let saved = N.path ? { path: N.path, title: baseName(N.path), text: d.body } : null, st = 0;
    const shut = () => closed(N.path || (ROOT() ? ROOT() + "/" : "") + (ti.value.trim() || "x") + ".md");   // a note no AI sees: by where it is, or by the name it is about to have
    // the note, once saved: open it, or have it organised into Lumen (the price before you press); under the text, as the tab's line has them.
    // After a save here, also the Lumen page it is most about (the name it says most often; the first, on a tie), on the map
    const most = text => { const low = foldAt(text.toLowerCase()); let top = null, best = 0;
      for (const h of found(text)) { const k = [h.p.title, ...(h.p.aliases || [])].filter(w => w && w.length >= 2).reduce((n, w) => n + low.split(foldAt(w.toLowerCase())).length - 1, 0); if (k > best) { best = k; top = h.p; } }
      return top; };
    // a save starts when the text loses focus, that is on the press of one of these buttons: drawn again only when it changed, and after the click
    const savedLine = () => { const w = $("#w-saved"); if (!w) return;
      if (w.querySelector(":active")) { document.addEventListener("pointerup", () => setTimeout(savedLine, 0), { once: true }); return; }
      const h = saved ? '<button type="button" class="ghost" data-ph-open="' + esc(saved.path) + '">' + T('打開') + '</button>' +
      (shut() ? "" : '<button type="button" class="ghost" data-ingest="' + esc(saved.path) + '" data-mind-ingest="' + esc(saved.path) + '">' + T('整理進知識庫') + '</button>') +
      (saved.top ? '<button type="button" class="ghost" data-k-focus="' + esc(saved.top.path) + '">' + KL("到知識庫看「{0}」", esc(saved.top.title)) + "</button>" : "") : "";
      if (w._h !== h) { w.innerHTML = h; w._h = h; } };
    const ask = (s, find) => { palChat(); askAI(s, undefined, find); };
    // beside the paragraph: names, Jev, notes you wrote before, a question and 請 AI 看看這段 (assist.js); an empty page: where you left off, and questions
    Assist.attach(bo, { host: $("#n-main"), area: $("#ph"), box: "note", path: () => N.path, title: () => ti.value,
      canJev: () => !shut(), canAI: () => !shut(), shutLine: () => shut() ? T("這篇筆記像日記，不提供給任何 AI。") : "",
      empty: () => (ti.value + bo.value).trim() ? "" : resume("notes") + '<div class="pal-sec"><div class="k">' + T('可以問') + '</div>' + startQs(b).map(x => '<button type="button" class="ph-chip" data-as-ask="' + esc(x) + '">' + esc(x) + "</button>").join("") + "</div>",
      read: { label: readLabel, go: (p, s) => { if (!shut()) { palChat(); askAI(readQ(ti.value, p, s), { ctx: null, attach: [] }, readFind(ti.value, p)); } } },
      ask, open: (p, e) => openNote(p, { newTab: !!(e && (e.metaKey || e.ctrlKey)) }), saveNow: () => flush(),
      paused: ns => { if (ns[0]) Mind.add("wrote", { key: ns[0].path, path: ns[0].path, title: ns[0].title }); } });
    const changed = () => { N.keep(ti.value, bo.value); clearTimeout(st); st = setTimeout(() => flush(), 800); };
    const flush = async rename => {                          // also when the page is left, so nothing waits in a timer
      clearTimeout(st);
      const t = ti.value, text = bo.value;
      try {
        await N.save(t, text, rename);
        if (N.path) saved = { path: N.path, title: baseName(N.path), text, top: most(text) };
        if (N.copied && alive()) { ti.value = N.copied; toast(KL("這篇筆記在別處被更改過，你寫的內容另外儲存成「{0}」。", N.copied)); N.copied = ""; }
        if (N.path && alive()) { $("#w-state").textContent = T("已儲存") + " " + new Date().toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit", hour12: false }); $("#w-new").hidden = false; savedLine(); }
        return true;
      } catch (e) { if (alive()) $("#w-state").textContent = T("儲存失敗：") + e.message; else toast(T("儲存失敗：") + e.message); return false; }
    };
    ti.addEventListener("change", () => { if (N.path) flush(true); });
    bo.addEventListener("blur", () => { if (bo.value.trim() && N.touched) flush(); });
    const leave = () => { if (N.touched) flush(); };
    addEventListener("pagehide", function ph() { if (!bo.isConnected) { removeEventListener("pagehide", ph); return; } leave(); });
    document.addEventListener("click", function go1() { if (!bo.isConnected) { document.removeEventListener("click", go1, true); return; } if (N.touched && st) leave(); }, true);
    $("#w-new").addEventListener("click", async () => { if (N.touched && !(await flush(true))) return; lsSet("draft", { title: "", body: "" }); renderHome(); });
    const typed = () => { N.touched = true; changed(); };
    ti.addEventListener("input", typed); bo.addEventListener("input", typed);
    $("#n-main").addEventListener("click", e => { const g = e.target.closest("[data-ingest]"); if (g) { palChat(); startAgent("ingest", { path: g.dataset.ingest }); } });
    savedLine(); if (!d.body) bo.focus();
  }
  // 日記: the day's page. What Lumen finds stands beside the paragraph as in 筆記 (assist.js), on the journal's terms: the names
  // (found on this Mac) always; Jev only when 日記給誰看 lets it; no question or AI button beside the text. Who may see the
  // journal: the 給誰看 button beside the date, the same as on a day in a tab (note.js NX.jsChip, 2026-12-10); the one button
  // that sends the day to an AI stays under the day's text: it is about the whole day.
  async function notesJournal(b, alive) {
    const main = $("#n-main"), evening = new Date().getHours() >= 19;
    const today = new Date(), ymd = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    const f = S.tree.raw.find(x => inJournal(x.path) && x.path.includes(ymd));
    let path = f ? f.path : null, text = "";
    if (path) { try { text = (await api("/api/note?path=" + encodeURIComponent(path))).text; } catch (e) {} }
    if (!alive()) return;
    const head = text.match(/^---\n[\s\S]*?\n---\n?/), fm = head ? head[0] : "";
    const { bo } = writer(main, { body: text.slice(fm.length) }, T("今天發生了什麼？"));
    $("#w-title").remove();
    main.insertAdjacentHTML("afterbegin", '<div class="j-head"><div class="j-date">' + today.toLocaleDateString(LANG, { month: "long", day: "numeric", weekday: "long" }) + "</div>" + NX.jsChip() + "</div>");
    const ro = !!S.tree.read_only;   // a read-only vault: the journal is shown, not written (as notes are there)
    if (ro) { bo.contentEditable = "false"; bo.setAttribute("aria-readonly", "true"); }
    let timer = 0, saving = null;
    const asker = () => { const m = usableModel(); return isGpt(m) ? "chatgpt" : "claude"; };
    const who = () => (!path && evening ? T("晚上了，今天還沒寫日記。") : "") + JSAY();
    const askHtml = () => JSHARE(asker()) && bo.value.trim() ? '<button type="button" class="ph-chip" data-jask>' + KL("請 {0} 看看今天的日記", JNAMES[asker()]) + "</button>" : "";
    $("#w-acts").innerHTML = '<span id="j-state">' + (ro ? (S.tree.protected ? T("這個資料夾受保護：筆記、日記和知識庫都只能讀取，不能修改。") : T("這個資料夾現在是唯讀模式，只能讀取，不能修改。")) : path ? T("自動儲存到今天的日記。") : T("開始寫，就會建立今天的日記。")) + '</span><span class="j-who" id="j-who"></span>';
    $("#j-who").textContent = who();
    main.insertAdjacentHTML("beforeend", '<div class="j-ask" id="j-ask">' + askHtml() + "</div>");
    Assist.attach(bo, { host: main, area: $("#ph"), box: "journal", path: () => path || "", reading: ro, readOnly: ro,
      canJev: () => JSHARE("jev"), canAI: () => false, questions: false, past: false, ask() {},
      open: (p, e) => openNote(p, { newTab: !!(e && (e.metaKey || e.ctrlKey)) }) });
    const save = async () => {
      if (!path) { const r = await api("/api/journal", {}); path = r.path; await refreshTree(); const n = await api("/api/note?path=" + encodeURIComponent(path)); const h = n.text.match(/^---\n[\s\S]*?\n---\n?/); saving = h ? h[0] : ""; }
      await api("/api/save", { path, text: (saving != null ? saving : fm) + bo.value });
      $("#j-state").textContent = T("已儲存") + " " + new Date().toLocaleTimeString(LANG, { hour: "2-digit", minute: "2-digit" }); $("#j-who").textContent = who();
    };
    bo.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { timer = 0; $("#j-ask").innerHTML = askHtml(); save().catch(e => toast(T("儲存失敗：") + e.message)); }, 800); });
    // leaving or hiding the page with a save still waiting: it goes now, in a request that outlives the page (app.js does the same for tabs)
    const flushNow = () => { if (!timer) return; clearTimeout(timer); timer = 0;
      const body = path ? { path, text: (saving != null ? saving : fm) + bo.value } : { text: bo.value };   // no journal yet: /api/journal makes it with this text
      try { fetch(path ? "/api/save" : "/api/journal", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(r => r.json()).then(j => { if (!path && j.path) { path = j.path; saving = ""; refreshTree(); } }).catch(() => {}); } catch (e) {} };
    addEventListener("pagehide", function ph() { if (!bo.isConnected) { removeEventListener("pagehide", ph); return; } flushNow(); });
    document.addEventListener("visibilitychange", function vc() { if (!bo.isConnected) { document.removeEventListener("visibilitychange", vc); return; } if (document.hidden) flushNow(); });
    main.addEventListener("click", async e => {
      if (e.target.closest("[data-jask]")) { if (!JSHARE(asker())) return; clearTimeout(timer); try { await save(); } catch (x) { toast(T("儲存失敗：") + x.message); return; } palChat(); askAI(T("閱讀今天的日記，說說它和知識庫裡哪些頁面有關"), { model: usableModel(), ctx: { path, title: baseName(path), private: true, journal: true }, attach: [] }); return; } });
    // 給誰看 changed (here, or on a day in a tab beside it): the line under the text and the AI button follow; what Jev found
    // goes with Jev (note.js jsSet)
    addEventListener("lx-jshare", function js() { if (!bo.isConnected) { removeEventListener("lx-jshare", js); return; } $("#j-who").textContent = who(); $("#j-ask").innerHTML = askHtml(); });
    if (!ro) bo.focus();
  }
  async function notesAssets(alive) {
    const P = palP, sayEl = $("#pal-say"), main = $("#n-main");
    let data; try { data = await api("/api/attachments"); } catch (e) { data = { files: [] }; }
    if (!alive()) return;
    const files = data.files.slice().sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 40);
    main.innerHTML = '<h2 class="a-title">' + T('附件') + '</h2><p class="lead">' + KL("{0} 個附件。點擊一個附件，看哪些筆記連結到它。", data.files.length) + "</p>" +
      (files.length ? '<div class="a-list">' + files.map(f => '<button type="button" class="a-row" data-asset="' + esc(f.path) + '"><span class="a-ext">' + esc((f.path.split(".").pop() || "").toUpperCase().slice(0, 4)) + "</span><span>" + esc(baseName(f.path)) + "</span></button>").join("") + "</div>" : '<p class="muted">' + T('還沒有附件。') + '</p>');
    say(sayEl, T("點擊一個附件，就會列出連結到它的筆記。"));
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
        '<div id="a-notes">' + (ns.length ? rows(ns) : '<div class="muted">' + T('沒有筆記連結到它。') + '</div>') + "</div>" +
        '<div class="acts"><button type="button" class="primary" data-ph-open="' + esc(a.dataset.asset) + '">' + T('打開') + '</button></div></div>' + likeSec(1, like);
      say(sayEl, ns.length ? KL("有 {0} 篇筆記連結到它。", ns.length) : T("沒有筆記連結到它。"));
      if (!JEV()) return;
      const my = a.dataset.asset, words = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\b\d+\b/g, "").trim();
      if (words.length < 2) return;
      $("#pal-body").insertAdjacentHTML("beforeend", '<div class="pal-sec" id="a-jev"><div class="k">' + tag(2, T("依檔名的語意搜尋…")) + "</div></div>");
      const m = await jevMeaning(words, [], "asset");
      const box = $("#a-jev"); if (!box || !main.querySelector('.a-row.on[data-asset="' + CSS.escape(my) + '"]')) return;
      const pg = m.pages.filter(x => !ns.some(n => n.path === x.path)), nt = (m.notes || []).filter(x => !ns.some(n => n.path === x.path)).slice(0, 4);
      box.innerHTML = pg.length ? '<div class="k">' + tag(m.jev ? 2 : 1, FOUND(m)) + "</div>" +
        pg.map(jevRow).join("") : "";
      if (nt.length) box.insertAdjacentHTML("afterend", likeSec(m.jev ? 2 : 1, nt));
      if (pg.length) say(sayEl, tag(2) + " " + (pg[0].unsure ? KL("依檔名，最接近的是「{0}」。", esc(pg[0].title)) : KL("依檔名，它和「{0}」有關。", esc(pg[0].title))));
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
  // ← → no longer switch places (2026-12-09, the user): the places' tabs are not on screen, so the keys did something nobody could see coming
  let requested = parseInt(new URLSearchParams(location.search).get("v"), 10);
  if (!(requested >= 1)) try { requested = parseInt(sessionStorage.getItem("proto.v"), 10); } catch (e) {}
  const again = requested >= 1;   // a reload: the place on screen before it comes back (sessionStorage lives as long as the window)
  if (!(requested >= 1)) { requested = lsGet("start", 3); if (requested === 1 || requested === 2) lsSet("tab2", requested === 1 ? "journal" : "notes"); }          // a fresh start: the page you chose to open on
  current = requested === 3 ? 1 : 0;
  V = VIEWS[current];
  if (!again) try { sessionStorage.setItem("proto.v", String(V)); } catch (e) {}   // a reload of this window is not a fresh start: the 預設頁面 does not pull it back
  const treeIn = new Promise(r => window.addEventListener("lx-tree", r, { once: true }));   // app.js says when the note list is in; the look every 100ms stays as the net under it
  (async () => { while (!S.tree) await Promise.race([treeIn, new Promise(r => setTimeout(r, 100))]); PL = { left: L.leftOff, right: L.rightOff };
    // a reload with a tab on screen (app.js restoreTabs): that tab opens straight away, the main screen is not drawn first
    const back = NX.atBoot; NX.atBoot = null; NX.booted = true; if (back) back(); NX.restored = again || !HOME; if (!HOME) return;
    HOME = false; NAV.restoring = !!(history.state && history.state.i != null); try { enterHome(); } finally { NAV.restoring = false; } })();   // start on the home (a reload adds no step: the entry on screen stays, a tab's one too beside the map)
  Object.assign(NX, { found, isAsk, startQs, brain, ain, readFind, readQ, readLabel, jevMeaning, pastNotes, FOUND, JEV, Mind, tag, draftFrom, TYPE, pal, say, showPlace, curPlace, railOrder, saveRailOrder, renderHome, chatMode, chatView, lsGet, lsSet, home: () => HOME, split: () => SPLIT, setSplit, view: () => V, setP: p => { palP = p; } });
})();
