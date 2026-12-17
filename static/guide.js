// 使用說明 (the usage guide, 2026-12-12). Its words: static/guide/manual.json, built from the two spec pages by tools/guide_build.py
// (Traditional Chinese; manual.en/ja/ko.json the same passages translated, picked by the interface language). The way in is the search box: a question about using Lumen, or a problem with it, finds
// the guide as a Lumen page is found, on the map or among the box's rows (server.py /api/guide/find: Jev scores the manual's
// passages and says whether the question is about the app; keywords when Jev is not connected). The guide opens as a tab, the way Lumen opens any page that is not a file (a
// comparison, a conversation): a tab of its own, the one already open if there is one; it takes the screen like a note
// (window.activate leaves the map), or its pane beside the map in a split view. Inside it, three layers:
//   1 the passages Jev found (kl.js jevPick: up to 3, below 0.8 faint);
//   2 問 AI with them: only the manual's passages and the settings go out, never a note (server.py api_guide_ask); the answer
//     comes in a new conversation, as every question does (app.js askAI opt.guide; 2026-12-12, the user);
//   3 指給你看: a named control lights where it really is, one step at a time; the user presses each one.
//     Esc or a press elsewhere puts the light out. For a problem, Lumen's settings and recent errors are read (never a note).
(() => {
  const $ = s => document.querySelector(s), input = $("#search"), quick = $("#quick");
  const G = { m: null, p: null, find: new Map(), want: "", timer: 0, cur: null, qv: new Map(), state: null };
  // the manual in the interface's language, Traditional Chinese when there is none; the server finds and answers in the same one
  const GLANG = ["en", "ja", "ko"].includes(LANG) ? LANG : "zh-Hant";
  const get = f => fetch(f, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const api = (path, body) => window.api(path.startsWith("/api/guide/") ? (body ? path : path + (path.includes("?") ? "&" : "?") + "lang=" + GLANG) : path, body && path.startsWith("/api/guide/") ? Object.assign({ lang: GLANG }, body) : body);
  const manual = () => G.m ? Promise.resolve(G.m) : G.p || (G.p = (GLANG === "zh-Hant" ? get("/guide/manual.json") : get("/guide/manual." + GLANG + ".json").catch(() => get("/guide/manual.json"))).then(m => {
    m.page = Object.fromEntries(m.pages.map(p => [p.id, p])); G.m = m; return m; }).catch(e => { G.p = null; throw e; }));
  const pass = id => { const [p, s, x] = String(id).split(":"), pg = G.m && G.m.page[p], sec = pg && pg.secs[+s]; return sec && sec.x[+x] != null ? { id, page: pg, h: sec.h, x: sec.x[+x], si: +s } : null; };
  const onMap = () => !!(window.NX && NX.atMap && NX.atMap());
  const TITLE = () => T("使用說明");

  // ---------- the words of the manual: [c:key] a control (指給你看), [p:id] another page; its keys as this system writes them (keys.js)
  const cname = k => (G.m && G.m.controls[k]) || k, ptitle = id => (G.m && G.m.page[id] ? G.m.page[id].t : id);
  const chip = k => '<button type="button" class="gd-c" data-gc="' + esc(k) + '" title="' + esc(KL("指給你看「{0}」在哪裡", cname(k))) + '">' + esc(cname(k)) + "</button>";
  const plink = (id, hit) => '<button type="button" class="ph-link gd-p" data-gp="' + esc(id) + '"' + (hit ? ' data-hit="' + esc(hit) + '"' : "") + ">" + esc(ptitle(id)) + "</button>";
  const inline = s => esc(keysIn(s)).replace(/\[c:(\w+)\]/g, (m, k) => G.m && G.m.controls[k] ? chip(k) : "").replace(/\[p:([\w-]+)\]/g, (m, id) => G.m && G.m.page[id] ? plink(id) : "")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  const Q = { en: ["“", "”"], ko: ["‘", "’"] }[LANG] || ["「", "」"];      // a name in running text, as each language quotes it
  const plain = s => keysIn(String(s)).replace(/\[c:(\w+)\]/g, (m, k) => Q[0] + cname(k) + Q[1]).replace(/\[p:([\w-]+)\]/g, (m, id) => Q[0] + ptitle(id) + Q[1]);

  // ================================================================== 1 the search box
  // The guide is found the way a Lumen page is (2026-12-12, the user: 「不要有下拉選單」, the same in every layout): wherever the map
  // shows (alone, or beside a tab) the passage that answers stands on the map as its card, as a page whose name you type does
  // (km.js guideCard: 打開這頁 opens the guide there, the green button asks with the guide); with a note or another tab on the
  // whole screen, where a page is a row of the box's list, its pages are rows among Lumen's pages. No list of its own.
  const ready = raw => raw.length >= (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(raw) ? 2 : 3) && !/^(https?:\/\/|www\.)/i.test(raw);
  // 2: sure the words are about using Lumen: the card on the map, its rows first among the pages; 1: its rows after them, faint; 0: not shown.
  // Jev: its yes (0.8) that the question is about using Lumen; unsure, only with a how-to or problem word. No Jev: that word.
  function strength(r) {
    if (!r || !r.hits || !r.hits.length) return 0;
    if (r.mode === "jev") return r.app >= .8 ? 2 : r.app > .2 && r.how ? 1 : 0;
    return r.mode === "kw" && r.how ? 2 : 0;
  }
  const full = q => { const r = G.find.get(q); return r && !r.gated ? r : null; };   // the box's answer may hold Jev's no without the passages (server.py guide_jev gate): the guide's own page asks for them
  const picked = r => r.mode === "jev" ? jevPick(r.hits, "score").slice(0, 3) : r.hits.slice(0, 3);
  const unrow = () => quick.querySelectorAll(".gd-r").forEach(x => x.remove());
  // the words as they stand, found: { raw, r, s, hits } or null (not found yet, or not about Lumen)
  function cur(raw) {
    const r = ready(raw) && G.find.get(raw), s = strength(r);
    if (!s) return null;
    const c = G.cur && G.cur.raw === raw && G.cur.r === r ? G.cur : { raw, r, s, hits: picked(r) };
    return c.hits.length ? (G.cur = c) : null;
  }
  // a row as a page's row in the box's list (app.js renderQuick): the guide's page, the kind of page beside it; one row a page
  function rows(c) {
    const seen = new Set();
    return c.hits.filter(h => !seen.has(h.page) && seen.add(h.page)).map(h => '<div class="qi gd-r' + (h.unsure || c.s < 2 ? " gd-weak" + (h.unsure === 2 ? " gd-weak2" : "") : "") + '" data-gd="pass" data-id="' + esc(h.id) + '"><span class="qt">' + esc(h.t) +
      '</span><span class="muted">' + esc(TITLE()) + "</span></div>").join("");
  }
  function draw(raw) {
    unrow();
    const c = cur(raw);
    if (onMap()) { if (window.NX && NX.kmDraw) NX.kmDraw(); return; }   // the map draws it as its card
    if (!c || quick.hidden) return;
    if (!G.m) { manual().then(() => { if (input.value.trim() === raw) draw(raw); }).catch(() => {}); return; }
    // in the group of Lumen's pages (or the pages Jev found): first when sure, after them when not; no such group, a Lumen group of
    // its own where that group would stand, before the notes and the 問 AI rows
    const qg = [...quick.querySelectorAll(".qg")], has = x => x.nextElementSibling && x.nextElementSibling.matches(".qi[data-path]");
    let at = qg.find(x => x.textContent === T("知識庫") || x.textContent === T("相關內容")) || qg.find(x => x.textContent === T("Jev 語意搜尋") && has(x));
    if (at) { if (c.s < 2) while (at.nextElementSibling && at.nextElementSibling.matches(".qi[data-path]")) at = at.nextElementSibling; at.insertAdjacentHTML("afterend", rows(c)); return resel(); }
    const before = [...quick.children].find((x, i) => x.matches(".qg") && x.textContent === T("筆記") || x.matches(".qi[data-ai]") && i || x.matches(".qi[data-ask]"));
    const html = '<div class="qg gd-r">' + esc(T("知識庫")) + "</div>" + rows(c);
    before ? before.insertAdjacentHTML("beforebegin", html) : quick.insertAdjacentHTML("beforeend", html);
    resel();
  }
  // the row lit before the guide's rows came in stays lit, and ↑↓ go on from it (app.js counts the rows by place)
  const resel = () => { try { quickSel = [...quick.querySelectorAll(".qi")].findIndex(x => x.classList.contains("sel")); } catch (e) {} };
  function offer() {
    const raw = input.value.trim();
    if (!ready(raw) || (window.NX && NX.folders && NX.folders.ownsBox && NX.folders.ownsBox())) { unrow(); G.cur = null; clearTimeout(G.timer); G.want = ""; return; }
    if (G.find.has(raw)) return draw(raw);
    unrow(); G.cur = null;
    if (G.want === raw) return;                        // asked already, or waiting for the pause
    G.want = raw; clearTimeout(G.timer);
    G.timer = setTimeout(() => api("/api/guide/find?gate=1&q=" + encodeURIComponent(raw)).then(r => {
      G.find.set(raw, r); if (G.find.size > 60) G.find.delete(G.find.keys().next().value);
      if (input.value.trim() === raw) draw(raw);
    }).catch(() => { if (G.want === raw) G.want = ""; }), 450);
  }
  const rq = window.renderQuick;
  window.renderQuick = function () { const r = rq.apply(this, arguments); offer(); return r; };
  // the map's card (km.js): the passage that answers best, the others beside it; only when sure the words are about using Lumen
  function card(raw) {
    const c = cur(raw); if (!c || c.s < 2 || !G.m) { if (c && !G.m) manual().then(() => window.NX && NX.kmDraw && NX.kmDraw()).catch(() => {}); return null; }
    return { raw, mode: c.r.mode, app: c.r.app, hits: c.hits.map(h => ({ id: h.id, page: h.page, t: h.t, h: h.h, x: plain(h.x), unsure: h.unsure || 0 })) };
  }
  // open: the guide at that passage, as 打開這頁 opens a page; ask: with the guide only, in a new conversation (not a page of the guide)
  function act(kind, id, raw) {
    const c = cur(raw != null ? raw : input.value.trim());
    quick.hidden = true; unrow(); input.blur();
    if (kind === "pass") return open({ k: "page", id: id.split(":")[0], hit: id });
    if (!c) return;
    G.qv.set(c.raw, { k: "q", q: c.raw, hits: c.hits.map(h => h.id), mode: c.r.mode });
    return ask(c.raw);
  }
  quick.addEventListener("mousedown", e => {
    const d = e.target.closest(".gd-r.qi"); if (!d) return;
    e.preventDefault(); e.stopImmediatePropagation(); act("pass", d.dataset.id);
  }, true);
  document.addEventListener("keydown", e => {   // Enter on the guide's row opens it, as on a page's row (app.js)
    if (e.target !== input || e.isComposing || e.keyCode === 229 || quick.hidden || e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
    const sel = quick.querySelector(".qi.sel.gd-r"); if (!sel) return;
    e.preventDefault(); e.stopImmediatePropagation(); pressKey(sel); act("pass", sel.dataset.id);
  }, true);

  // ================================================================== the tab
  const vkey = v => !v ? "i" : v.k === "q" ? "q:" + v.q : v.k === "page" ? "p:" + v.id + (v.hit ? "#" + v.hit : "") : "i";
  function unkey(k) {
    if (!k || k === "i") return { k: "index" };
    if (k.startsWith("p:")) { const [id, hit] = k.slice(2).split("#"); return { k: "page", id, hit: hit || null }; }
    const q = k.slice(2); return G.qv.get(q) || { k: "q", q, hits: null };
  }
  const gtab = () => S.tabs.find(t => t.kind === "guide");
  // the way a comparison or a conversation opens: its own tab, the one already there if any (app.js openCompare); a step of history each time it shows another page
  function open(view, opt) {
    let t = gtab();
    if (!t) { t = { id: "guide:" + (++tabSeq), kind: "guide", title: TITLE(), view }; S.tabs.push(t); } else t.view = view;
    if (opt && opt.background) { renderTabbar(); return t; }
    const i = S.tabs.indexOf(t);
    const map = window.NX && NX.home && NX.home() && !NX.split();     // only the map on screen: the guide takes its place, as a note does
    if (i === S.active && $("#view").dataset.tab === String(t.id) && !map) { stash(); renderView(); navRecord(); }
    else { if (map) $("#view").dataset.tab = ""; window.activate(i); }
    return t;
  }
  // a step back or forward to another page of the guide (app.js popstate): shown without making a new step
  function go(t, key) { t.view = unkey(key); if (tab() === t) renderView(); }
  function render(v, t) {
    const key = vkey(t.view), isNew = v.dataset.shown !== "guide:" + key;
    if (!G.m) { v.innerHTML = '<p class="muted pad"><span class="spin"></span></p>'; manual().then(() => { if (tab() === t) renderView(); }).catch(e => { if (tab() === t) v.innerHTML = '<p class="muted pad">' + esc(e.message) + "</p>"; }); return; }
    v.innerHTML = '<div class="gd-wrap">' + pageHtml(t.view) + "</div>";      // the wrap is what guide.css measures
    v.dataset.shown = "guide:" + key;
    const c = $(".center");
    if (isNew) {
      c.scrollTop = 0;
      const h = v.querySelector(".gd-hit"); if (h) h.scrollIntoView({ block: "center" });
      v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });   // as a different note fades in (app.js renderView)
    }
    if (t.view.k === "q") { if (!t.view.hits) refind(t); else diag(t.view); }
  }
  async function refind(t) {     // a question's page after a reload of its step: the passages again
    const v = t.view; let r;
    try { r = full(v.q) || await api("/api/guide/find?q=" + encodeURIComponent(v.q)); } catch (e) { r = { hits: [] }; }
    G.find.set(v.q, r); v.hits = picked(r).map(h => h.id); v.mode = r.mode; G.qv.set(v.q, v);
    if (tab() === t && t.view === v) renderView();
  }
  const head = (title, chipText) => '<div class="note-head"><h1>' + esc(title) + '</h1><div class="meta"><span class="mc"><span class="chip">' + esc(chipText || TITLE()) + '</span></span><span class="muted">' +
    esc(KL("{0} 版的說明", G.m.made)) + "</span></div></div>";
  function toc(view) {
    const on = view.k === "page" && G.m.page[view.id] ? G.m.page[view.id].on : view.k === "q" ? [...new Set((view.hits || []).flatMap(id => { const p = pass(id); return p ? p.page.on : []; }))].slice(0, 6) : [];
    return '<aside class="gd-toc" aria-label="' + esc(T("使用說明的頁面")) + '"><div class="gd-k">' + esc(TITLE()) + "</div>" +
      '<button type="button" class="ph-link gd-p gd-tl' + (view.k === "index" ? " on" : "") + '" data-gp="">' + esc(T("全部頁面")) + "</button>" +
      G.m.pages.map(p => '<button type="button" class="ph-link gd-p gd-tl' + (view.k === "page" && view.id === p.id ? " on" : "") + '" data-gp="' + esc(p.id) + '">' + esc(p.t) + "</button>").join("") +
      (on.length ? '<div class="gd-k">' + esc(T("在畫面上")) + '</div><div class="gd-on">' + on.map(chip).join("") + "</div>" : "") + "</aside>";
  }
  function pageHtml(view) {
    const m = G.m;
    if (view.k === "page" && m.page[view.id]) {
      const p = m.page[view.id];
      return '<div class="gd-page"><div class="gd-main">' + head(p.t) + '<div class="note gd-body"><p class="gd-sum">' + inline(p.sum) + "</p>" +
        p.secs.map((s, si) => "<h2>" + esc(s.h) + "</h2>" + s.x.map((x, xi) => { const id = p.id + ":" + si + ":" + xi; return '<p data-pid="' + esc(id) + '"' + (view.hit === id ? ' class="gd-hit"' : "") + ">" + inline(x) + "</p>"; }).join("")).join("") +
        (p.rel.length ? "<h2>" + esc(T("相關說明")) + '</h2><p class="gd-rel">' + p.rel.filter(id => m.page[id]).map(id => plink(id)).join("") + "</p>" : "") + "</div></div>" + toc(view) + "</div>";
    }
    if (view.k === "q") {
      const hits = (view.hits || []).map(pass).filter(Boolean), weak = new Map((G.find.get(view.q) && picked(G.find.get(view.q)) || []).filter(h => h.unsure).map(h => [h.id, h.unsure]));
      return '<div class="gd-page"><div class="gd-main">' + head(view.q) + '<div class="note gd-body">' +
        (problem(view.q) ? "<h2>" + esc(T("Lumen 現在")) + '</h2><div id="gd-diag" class="gd-diag"><p class="muted"><span class="spin"></span></p></div>' : "") +
        "<h2>" + esc(view.mode === "kw" ? T("說明裡用關鍵字找到的") : T("說明裡用 Jev 找到的")) + "</h2>" +
        (view.hits == null ? '<p class="muted"><span class="spin"></span></p>' : hits.length ? hits.map(h => '<div class="gd-pass' + (weak.has(h.id) ? " gd-weak" + (weak.get(h.id) === 2 ? " gd-weak2" : "") : "") + '"><div class="gd-src">' + plink(h.page.id, h.id) + " › " + esc(h.h) + "</div><p>" + inline(h.x) + "</p></div>").join("")
          : '<p class="muted">' + esc(T("說明裡沒有寫到這件事。換個說法再問一次。")) + "</p>") +
        (hits.length ? "<h2>" + esc(T("問 AI")) + '</h2><div id="gd-a">' + ansHtml() + "</div>" : "") +
        (hits.length ? "<h2>" + esc(T("接著閱讀")) + '</h2><p class="gd-rel">' + [...new Set(hits.map(h => h.page.id))].map(id => plink(id)).join("") + "</p>" : "") +
        "</div></div>" + toc(view) + "</div>";
    }
    return '<div class="gd-page"><div class="gd-main">' + head(TITLE()) + '<div class="note gd-body"><p class="gd-sum">' + esc(T("Lumen 每個畫面怎麼用，照使用的順序寫成一個個頁面。")) + "</p>" +
      m.pages.map(p => '<div class="gd-ix">' + plink(p.id) + '<p class="muted">' + inline(p.sum) + "</p></div>").join("") + "</div></div>" + toc(view) + "</div>";
  }
  document.addEventListener("click", e => {
    const g = e.target.closest && e.target.closest(".gd-page [data-gp]");
    if (g) { e.preventDefault(); return open(g.dataset.gp ? { k: "page", id: g.dataset.gp, hit: g.dataset.hit || null } : { k: "index" }); }
    const c = e.target.closest && e.target.closest("[data-gc]");
    if (c) { e.preventDefault(); return point(c.dataset.gc); }
    const t = tab(); if (!t || t.kind !== "guide" || t.view.k !== "q" || !e.target.closest("#view")) return;
    if (e.target.closest("[data-gd-ask]")) return ask(t.view.q);
    const mb = e.target.closest("[data-gd-model]"); if (mb) return modelMenu(mb);
  });

  // ---------- the state check (a problem): settings and recent errors only
  const problem = q => /為什麼|为什么|失敗|不能|不行|沒反應|沒有反應|錯誤|壞了|不見|沒出現|一直|卡住|怎麼不|沒有回答|不會動|why|fail|error|broken|can'?t|doesn'?t|won'?t|not working|missing|disappear|なぜ|どうして|できない|できません|消え|表示されない|動かない|エラー|失敗|왜|안 돼|안돼|안 되|사라|오류|에러|실패/i.test(q);
  const aboutSide = q => /旁註|旁注|margin|傍注|곁주|옆 메모/i.test(q);
  const clock = s => new Date(s * 1000).toLocaleString(LANG, Object.assign(new Date(s * 1000).toDateString() === new Date().toDateString() ? {} : { month: "numeric", day: "numeric" }, { hour: "numeric", minute: "2-digit" }));
  async function diag(view) {
    if (!problem(view.q)) return;
    let st; try { st = await api("/api/guide/state"); } catch (e) { st = null; }
    G.state = st;
    const el = $("#gd-diag"), t = tab(); if (!el || !t || t.view !== view) return;
    if (!st) { el.innerHTML = '<p class="muted">' + esc(T("現在無法讀取 Lumen 的設定。")) + "</p>"; return; }
    const who = { jev: "Jev", claude: "Claude Code", chatgpt: "ChatGPT" }, j = Object.keys(who).filter(k => st.journal[k]).map(k => who[k]);
    const rows = [
      ["Claude Code", !st.claude ? T("沒有連接") : st.limit ? KL("已連接，用量到上限，{0} 重置", clock(st.limit)) : T("已連接"), !!st.limit || !st.claude],
      ["ChatGPT", st.chatgpt ? T("已連接") : T("沒有連接"), false],
      ["Jev", st.jev ? T("已連接") : T("沒有連接，搜尋和旁註只比對關鍵字"), !st.jev],
      [T("旁註"), VIEW.side ? T("開著") : T("關著"), !VIEW.side && aboutSide(view.q)],
      [T("日記提供給誰"), j.length ? j.join(T("、")) : T("只有這台電腦"), false],
      [T("不提供給 AI 的資料夾"), KL("{0} 個資料夾", st.closed), false],
    ];
    if (st.read_only) rows.push([T("目前的資料夾"), T("只能讀取，不能修改"), true]);
    const e = st.errors;
    rows.push([T("最近的錯誤"), e.length ? KL("{0} 次，最後一次在 {1}：{2}", e.length, clock(e[e.length - 1].when), TS(e[e.length - 1].why)) : T("沒有"), !!e.length]);
    const pts = [...new Set([].concat(st.limit || !st.claude || !st.jev ? ["connect"] : [], !VIEW.side && aboutSide(view.q) ? ["sidesw"] : []))];
    el.classList.toggle("bad", rows.some(r => r[2]));
    el.innerHTML = "<dl>" + rows.map(r => "<dt>" + esc(r[0]) + "</dt><dd" + (r[2] ? ' class="bad"' : "") + ">" + esc(r[1]) + "</dd>").join("") + "</dl>" +
      (pts.length ? '<div class="gd-on">' + pts.map(chip).join("") + "</div>" : "") + '<p class="gd-only muted">' + esc(T("只看設定和錯誤紀錄，不看筆記內容。")) + "</p>";
  }

  // ================================================================== 2 問 AI, from the manual only
  const who = m => isGpt(m) ? "ChatGPT" : "Claude Code";
  const optLabel = () => { const m = aiModels().find(([v]) => v === usableModel()), ef = aiEfforts().find(([v]) => v === aiEffort());
    return ((m ? m[1] : usableModel()).replace(/（.*?）|\(.*?\)/g, "").trim()) + " · " + (ef ? ef[1] : aiEffort()) + " ▾"; };
  function ansHtml() {
    return '<div class="gd-ask"><button type="button" class="ph-chip gd-askb" data-gd-ask>' + esc(KL("請 {0} 用這幾段說明回答", who(usableModel()))) + "</button>" +
      '<button type="button" class="ghost gd-model" data-gd-model title="' + esc(T("模型和思考深度，和問 AI 用同一個設定")) + '">' + esc(optLabel()) + "</button>" +
      '<p class="gd-priv muted">' + esc(T("只把說明和設定提供給 AI，不提供你的筆記。")) + "</p></div>";
  }
  function drawAns(q) { const t = tab(), el = $("#gd-a"); if (el && t && t.kind === "guide" && t.view.k === "q" && t.view.q === q) el.innerHTML = ansHtml(q); }
  // the same model and thinking as every other 問 AI (the prefs the AI box's menu sets). The answer comes in a new conversation
  // tab, read and stopped there like any other (app.js askAI); before 2026-12-12 it was written here, in the guide's page.
  function ask(q) {
    const t = tab(), v = G.qv.get(q) || (t && t.kind === "guide" && t.view.k === "q" && t.view.q === q ? t.view : null);
    if (!v || !v.hits || !v.hits.length) return;
    return askAI(q, { model: usableModel(), ctx: null, attach: [], guide: { ids: v.hits.slice(), lang: GLANG,
      page: { "旁註（在文字旁列出相關的頁面和筆記）": !!VIEW.side, "顯示功能說明": !!VIEW.help } } });
  }
  // the next question in a conversation the guide began: answered from the guide too, in the same conversation, never with
  // a note (the user, 2026-12-12); its passages are found for it, else the last ones stay
  async function askMore(q, last) {
    let r; try { r = full(q) || await api("/api/guide/find?q=" + encodeURIComponent(q)); G.find.set(q, r); } catch (e) { r = { hits: [] }; }
    const ids = picked(r).map(h => h.id);
    return askAI(q, { model: usableModel(), ctx: null, attach: [], guide: Object.assign({}, last || {}, { ids: ids.length ? ids : (last && last.ids) || [], lang: GLANG, more: true }) });
  }
  // an answer from the guide in the conversation: [c:key] a control (指給你看), [p:id] a page of the guide, as in the guide itself
  function marks(html) {
    html = keysIn(html);                // the manual is written with a Mac's keys: Ctrl on Windows (keys.js)
    if (!G.m) { manual().then(() => window.renderAI && $("#ai-conv") && renderAI()).catch(() => {}); return html.replace(/\[c:(\w+)\]/g, "$1").replace(/\[p:([\w-]+)\]/g, ""); }
    return html.replace(/\[c:(\w+)\]/g, (m, k) => G.m.controls[k] ? chip(k) : "").replace(/\[p:([\w-]+)\]/g, (m, id) => G.m.page[id] ? plink(id) : "");
  }
  function link(b) { if (b.dataset.gc) return point(b.dataset.gc); open(b.dataset.gp ? { k: "page", id: b.dataset.gp, hit: b.dataset.hit || null } : { k: "index" }); }
  function modelMenu(b) {
    const r = b.getBoundingClientRect();
    const set = (k, v) => { const own = v !== "auto" && v !== "chatgpt"; setPref(k, v); if (own) setPref(k === "aiModel" ? (isGpt(v) ? "aiModelLastGpt" : "aiModelLast") : "aiEffortLast", v); if ($("#ai-model")) renderAI(); const t = tab(); if (t && t.kind === "guide") drawAns(t.view.q); };
    const rows = (list, cur, k) => list.map(([v, l]) => ({ label: (v === cur ? "✓ " : T("　 ")) + l, fn: () => set(k, v) }));
    showMenu(r.left, r.bottom + 6, rows(aiModels(), usableModel(), "aiModel").concat([null], rows(aiEfforts(), aiEffort(), "aiEffort")), [r.left + r.width / 2, r.bottom], false, b);
  }

  // ================================================================== 3 指給你看: the real control lights; the user presses each step
  const STEPS = { gear: ["gear"], general: ["gear", "m-general"], connect: ["gear", "m-connect"], sidesw: ["gear", "m-general", "d-side"],
    privsw: ["gear", "m-general", "d-priv"], bigask: ["gear", "m-general", "d-big"], helpsw: ["gear", "m-general", "d-help"],
    search: ["search"], folders: ["folders"], home: ["home"], split: ["split"], plus: ["plus"], chat: ["chat"], back: ["back"], fwd: ["fwd"],
    ingest: ["t-note", "ingest"], ask: ["t-note", "ask"], js: ["t-journal", "js"] };
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const menuItem = label => { const m = $("#menu"); return m && !m.hidden ? [...m.querySelectorAll("button")].find(b => b.textContent.trim() === label) : null; };
  const sw = k => { const i = document.querySelector('#modal:not([hidden]) input[data-k="' + k + '"]'); return i && i.closest(".vsw"); };
  const shown = sel => [...document.querySelectorAll("#view " + sel + ", #home " + sel)].find(vis) || null;
  const tabEl = f => { const i = S.tabs.findIndex(f); return i >= 0 ? document.querySelector('#tabbar .tab[data-i="' + i + '"]') : null; };
  const isNote = t => t.kind === "note" && t.path && !inJournal(t.path) && !(S.tree && S.tree.pages.some(p => p.path === t.path));
  const STEP = {
    gear: { say: () => T("按「設定」"), el: () => $("#nx-set") },
    "m-general": { say: () => T("按「一般」"), el: () => menuItem(GENERAL) },
    "m-connect": { say: () => T("按「連接 AI…」"), el: () => menuItem(T("連接 AI…")) },
    "d-side": { say: () => T("旁註只有這一個設定"), el: () => sw("side") },
    "d-priv": { say: () => T("每個資料夾一個設定"), el: () => document.querySelector("#modal:not([hidden]) .vpriv") },
    "d-big": { say: () => T("這個設定"), el: () => sw("bigAsk") },
    "d-help": { say: () => T("這個設定"), el: () => sw("help") },
    search: { say: () => T("搜尋框"), el: () => $("#search-form") },
    folders: { say: () => T("資料夾"), el: () => $("#nx-folders") },
    home: { say: () => T("回首頁"), el: () => $("#nx-home") },
    split: { say: () => T("分割畫面"), el: () => $("#nx-split") },
    plus: { say: () => T("再打開一篇筆記"), el: () => document.querySelector("#nx-row .nx-add:not(.nx-chat)") },
    chat: { say: () => T("和 AI 對話"), el: () => document.querySelector("#nx-row .nx-chat") },
    back: { say: () => T("上一頁"), el: () => $("#nx-back") },
    fwd: { say: () => T("下一頁"), el: () => $("#nx-fwd") },
    "t-note": { say: () => T("先回到這篇筆記"), el: () => tabEl(isNote), skip: () => !!shown(".nt-bar"),
      none: { say: () => T("先用搜尋框打開一篇筆記"), el: () => $("#search-form") } },
    "t-journal": { say: () => T("先打開日記"), el: () => tabEl(t => t.kind === "note" && t.path && inJournal(t.path)), skip: () => !!shown(".nt-js"),
      none: { say: () => T("在「資料夾」打開日記"), el: () => $("#nx-folders") } },
    ingest: { say: () => T("整理進知識庫"), el: () => shown("[data-nt-go]") },
    ask: { say: () => T("問 AI 這個頁面"), el: () => shown(".nt-ask") },
    js: { say: () => T("日記提供給誰"), el: () => shown(".nt-js") },
  };
  const P = { on: false, steps: [], i: 0, el: null, raf: 0, tok: 0, end: false };
  const ring = document.createElement("div"), tip = document.createElement("div");
  ring.className = "gd-ring"; tip.className = "gd-tip"; ring.hidden = tip.hidden = true; ring.setAttribute("aria-hidden", "true"); tip.setAttribute("role", "status");
  document.body.append(ring, tip);
  function point(key) {
    stopPoint(true);
    if (!STEPS[key]) return;
    $("#menu").hidden = true;
    P.steps = STEPS[key].filter(s => !(STEP[s].skip && STEP[s].skip())); P.i = 0; P.on = true; P.n = P.steps.length;
    step();
  }
  async function step() {
    const tok = ++P.tok; let st = STEP[P.steps[P.i]], el = null;
    for (let k = 0; k < 60 && !el; k++) { el = st.el(); if (el && !vis(el)) el = null; if (!el) { if (st.none && k === 0 && !st.el()) break; await new Promise(r => setTimeout(r, 40)); } if (tok !== P.tok) return; }   // a menu or dialog the last press opened
    P.end = false;
    if (!el && st.none) { st = st.none; el = st.el(); P.end = true; }   // nothing to go back to: say where to start, and stop there
    if (!el || !vis(el)) { stopPoint(); toast(T("畫面上現在沒有這個按鈕。")); return; }
    P.el = el;
    if (el.closest(".modal, .cn, #menu")) el.scrollIntoView({ block: "nearest" });
    tip.innerHTML = (P.n > 1 && !P.end ? '<span class="gd-n">' + (P.i + 1) + " / " + P.n + "</span>" : "") + esc(st.say());
    ring.hidden = tip.hidden = false; ring.classList.remove("in"); tip.classList.remove("in"); void ring.offsetWidth;
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; ring.style.borderRadius = (r >= 99 ? 999 : r + 5) + "px";
    follow(); ring.classList.add("in"); tip.classList.add("in");
  }
  function follow() {
    cancelAnimationFrame(P.raf);
    const go = () => {
      if (!P.on || !P.el) return;
      if (!P.el.isConnected || !vis(P.el)) { const n = STEP[P.steps[P.i]] && STEP[P.steps[P.i]].el(); if (n && n !== P.el && vis(n)) P.el = n; else return stopPoint(); }   // drawn again: the new one
      const r = P.el.getBoundingClientRect(), pad = 5;
      Object.assign(ring.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
      const tw = tip.offsetWidth, th = tip.offsetHeight, box = P.el.closest("#menu");
      if (box) {                                   // a menu's row: the words stand beside the menu, not over the next row
        const m = box.getBoundingClientRect(), left = m.left - tw - 10 > 8;
        tip.style.left = (left ? m.left - tw - 10 : m.right + 10) + "px"; tip.style.top = r.top + r.height / 2 - th / 2 + "px"; tip.style.transformOrigin = left ? "100% 50%" : "0 50%";
      } else {
        const below = r.bottom + pad + 8 + th < innerHeight - 8;
        tip.style.left = Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2)) + "px";
        tip.style.top = (below ? r.bottom + pad + 8 : r.top - pad - 8 - th) + "px"; tip.style.transformOrigin = below ? "50% 0" : "50% 100%";
      }
      P.raf = requestAnimationFrame(go);
    };
    go();
  }
  function stopPoint(now) {
    P.tok++;
    if (!P.on) return;
    P.on = false; cancelAnimationFrame(P.raf);
    if (now) { ring.hidden = tip.hidden = true; ring.classList.remove("in"); tip.classList.remove("in"); return; }
    ring.classList.remove("in"); tip.classList.remove("in");
    setTimeout(() => { if (!P.on) ring.hidden = tip.hidden = true; }, 160);
  }
  function pressed() {               // the lit control did what it always does; the next one lights
    if (P.end || P.i >= P.steps.length - 1) { setTimeout(() => stopPoint(), 60); return; }
    P.i++; cancelAnimationFrame(P.raf); P.el = null; ring.classList.remove("in"); tip.classList.remove("in"); setTimeout(step, 80);   // the menu it was in may close now: not followed any more
  }
  document.addEventListener("pointerdown", e => {
    if (!P.on || !P.el || e.button) return;
    if (e.target.closest && e.target.closest("[data-gc]")) return;     // another 指給你看 starts its own path
    if (P.el.contains(e.target)) pressed(); else stopPoint();
  }, true);
  document.addEventListener("keydown", e => {
    if (!P.on) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); stopPoint(); return; }
    if ((e.key === "Enter" || e.key === " ") && P.el && P.el.contains(document.activeElement)) pressed();
  }, true);

  // ---------- what app.js asks of the guide's tab
  // ---------- the tour's question box (tour.js, 2026-12-18): the same passages, the same /api/guide/ask, the same 指給你看
  // find: the passages for a question (none when Jev says it is not about Lumen); ask: sends them; target: the one control a
  // [c:key] names ({ el }), or { multi: true } when it takes several presses (a menu, a dialog): then point() lights it step by step
  const tourFind = async q => {
    await manual(); let r;
    try { r = full(q) || await api("/api/guide/find?q=" + encodeURIComponent(q)); } catch (e) { return []; }
    G.find.set(q, r);
    if (!r.hits || !r.hits.length || (r.mode === "jev" && r.app != null && r.app <= .2)) return [];
    return picked(r).map(h => ({ id: h.id, page: h.page, t: h.t, h: h.h, x: plain(h.x) }));
  };
  const tourAsk = (q, ids) => { const pick = usableModel(), gpt = isGpt(pick);
    return api("/api/guide/ask", { q, ids, page: { "旁註（在文字旁列出相關的頁面和筆記）": !!VIEW.side, "顯示功能說明": !!VIEW.help },
      provider: gpt ? "chatgpt" : "claude", model: pick, effort: aiEffort(), jev: !!jevUsable() }); };
  const tourTarget = key => { const names = (STEPS[key] || []).filter(n => !(STEP[n].skip && STEP[n].skip()));
    return names.length === 1 ? { el: STEP[names[0]].el() } : names.length ? { multi: true } : {}; };
  NX.guide = { open, go, render, key: t => vkey(t.view), askMore, card, act, marks, link,
    tour: { find: tourFind, ask: tourAsk, target: tourTarget, point, html: text => marks(md(text)) } };
})();
