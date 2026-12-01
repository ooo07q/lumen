// The map: the knowledge base is one map, asked from the top box. Each key is matched on this computer;
// a pause asks Jev once; a full search and Claude run only when pressed.
(() => {
  const $ = s => document.querySelector(s), input = $("#search"), T = NX.tag, T0 = window.T, L = window.KL, PAUSE = 600, LONG = 2000, HOLD = !/[?&]hold=0/.test(location.search);   // HOLD: saves Jev (real test 2026-11-30: +2 letters changes the shown pages no more than asking the same line twice)
  // the same line with only a few letters more, and no page name newly in it: what Jev last found still stands for now
  const few = (a, b) => { if (!b.startsWith(a) || b === a) return false; const x = b.slice(a.length); return /^[\x00-\x7f]+$/.test(x) ? !/\s\S/.test(x) && x.length <= 6 : [...x].length <= 3; };
  let asked = null; const newName = (a, b) => { const had = new Set(match(a).map(h => h.path)); return match(b).some(h => !had.has(h.path)); };
  const MX = { v: 0 }; let G = null, by = null, alive = () => false, el, stage, svg, core, P, K = null, sel = -1, timer = 0, seq = 0, raf = 0, last = 0, comp = false, more = null, jev = null, srcs = null, focusIn = false, readAt = 0, chats = [], B = null, prevAng = new Map(), run = 0;
  const things = new Map(), JC = new Map(), norm = s => jevKey(s); if (window.__demo) window.__demo.forget = () => JC.clear();   // comparison demo only: start over
  NX.atMap = () => NX.home() && NX.view() === 3 && NX.curPlace() === "wiki" && alive();
  const ASKWAY = '<button type="button" data-km="trail">' + T0("問這條路") + "</button>";
  const stripCost = h => h.replace(/<[^>]+>/g, "");
  const askCost = (t, n, key) => NX.cost(NX.estAsk(t, n)) + (NX.JEV() && !(key && JEV_CACHE.has(jevKey(key))) ? '<span class="cost"> · Jev ' + stripCost(NX.cost(Math.round(S.tree.pages.length * 180 / 1000))) + "</span>" : "");
  const draft = () => input.value.trim();
  const vis = () => KM_V[MX.v];
  // ---- which page, and what surrounds it
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const pill = (h, cls) => { const t = h.type || (h.node && h.node.type); return { id: h.path, path: h.path, label: h.title, cls: cls || "", line: true, k: [h.node ? "" : t === "journal" ? T0("日記") : t === "source" ? T0("來源") : T0("筆記"), h.unsure ? T0("Jev 不確定") : ""].filter(Boolean).join(" · "), open: !h.node, unsure: !!h.unsure }; };
  function around(c) {
    const out = [];
    if (srcs && srcs.of === c.path && srcs.on) { out.push({ id: "src-back", label: T0("← 相連的頁"), cls: "ai", act: "src" }); srcs.list.forEach(s => out.push({ id: s.path, path: s.notes[0] || s.path, label: s.title, cls: "note", k: T0("來源"), open: true, line: true })); return out; }
    if (!K.typing && focusIn && !input.value) { out.push({ id: "chats", label: T0("對話紀錄"), cls: "ai", act: "chats" }); chats.slice(0, 2).forEach(x => out.push({ id: "c:" + x.id, label: x.title || T0("對話"), cls: "ai", k: T0("接著問"), act: "chat", arg: x.id })); }
    const m = !K.typing && NX.Mind.all().find(x => /wrote|walked/.test(x.kind) && x.path !== c.path && by.has(x.path) && Date.now() - x.t < 6 * 3600e3);
    const nb = c.n.map(p => by.get(p)).filter(Boolean).slice(0, K.narrow ? 5 : 8).map(n => pill({ path: n.path, title: n.title, node: n }));
    nb.slice(0, 8).forEach(x => out.push(x));
    if (m && !out.some(x => x.id === m.path)) out.push({ id: m.path, path: m.path, label: m.title, cls: "ai", k: T0("Lumen 記得"), line: false });
    if (c.sources) out.push({ id: "src", label: L("來源 {0}", c.sources), cls: "ai", act: "src" });
    if (!K.typing && B) NX.startQs(B).slice(0, 1).forEach((q, i) => out.push({ id: "q" + i, label: q, cls: "ai", k: T0("可以問"), act: "fill", arg: q }));
    return out;
  }
  // the names you typed, wherever they are: whole names first, then names inside a sentence, then summaries that say it
  function match(s) {
    const q = fold(s), out = [], seen = new Set(), put = x => { if (x && !seen.has(x.path) && out.length < 14) { seen.add(x.path); const n = by.get(x.path); if (n || /^(source|journal|raw)$/.test(x.type || x.kind)) out.push({ path: x.path, title: x.title, type: n ? n.type : x.type || x.kind, node: n }); } };
    if (!q) return out;
    const sc = QINDEX.map(e => quickScore(e, q)).filter(Boolean).sort((a, b) => b.score - a.score).map(h => h.e);
    sc.filter(e => by.has(e.path)).slice(0, 7).forEach(put); NX.found(s).forEach(h => put(h.p)); sc.filter(e => !by.has(e.path)).slice(0, 4).forEach(put);
    if (q.length >= 2 && out.length < 4) G.filter(n => fold(n.summary).includes(q)).slice(0, 5).forEach(put);
    return out;
  }
  function way(a, b) { const from = new Map([[a, null]]), Q = [a]; while (Q.length) { const x = Q.shift(); if (x === b) { const o = []; for (let y = b; y; y = from.get(y)) o.unshift(y); return o; } for (const y of (by.get(x) || { n: [] }).n) if (!from.has(y)) { from.set(y, x); Q.push(y); } } return null; }
  // ---- where the names stand: round the card, never on it or on each other; what does not fit waits
  const size = new Map(); let ruler;
  function measure(p) { const key = p.label + "|" + (p.k || "") + (p.cls || "") + innerWidth; if (!size.has(key)) { if (!ruler || !ruler.isConnected) { ruler = document.createElement("div"); ruler.className = "km-n"; ruler.style.visibility = "hidden"; stage.append(ruler); } ruler.className = "km-n " + (p.cls || ""); ruler.innerHTML = face(p); const b = ruler.firstChild; size.set(key, [b.offsetWidth, b.offsetHeight]); ruler.className = "km-n"; ruler.innerHTML = ""; } return size.get(key); }
  const face = p => '<button type="button" class="km-b"' + (/^say/.test(p.cls) ? ' tabindex="-1"' : p.cls === "dot" ? ' tabindex="-1" aria-label="' + esc(p.label) + '"' : "") + ">" + (p.cls === "dot" ? "" : (p.k ? '<span class="km-k">' + esc(p.k) + "</span>" : "") + esc(p.label)) + "</button>";
  function ring(list, f) {
    const bw = K.box.w, bh = K.box.h, cyT = -bh / 2 - 70, cyB = bh / 2, W = K.W, bot = K.narrow ? 96 : 66, top = 10, H = K.H; f = f || .84;
    const rx = Math.max(bw / 2 + 90, Math.min(W / 2 - 90, W / 2 * f)), ry = Math.max(bh / 2 + 60, H / 2 * f);
    for (let n = list.length; n > 0; n--) {
      const it = list.slice(0, n), free = it.map((_, i) => -Math.PI / 2 + Math.PI / n + i * 2 * Math.PI / n), d = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const ang = new Map(); for (const p of it.filter(p => prevAng.has(p.id))) { let j = 0; free.forEach((a, i) => { if (d(a, prevAng.get(p.id)) < d(free[j], prevAng.get(p.id))) j = i; }); ang.set(p, free.splice(j, 1)[0]); }
      it.forEach(p => { if (!ang.has(p)) ang.set(p, free.shift()); });
      const a = it.map(p => { const [w, h] = measure(p); return { p, w, h, x: Math.cos(ang.get(p)) * rx * (p.near || 1), y: Math.sin(ang.get(p)) * ry * (p.near || 1) }; });
      const inCore = o => { const ox = o.w / 2 + bw / 2 + 14 - Math.abs(o.x), dyT = o.y + o.h / 2 + 14 - cyT, dyB = cyB + 14 - (o.y - o.h / 2); return ox > 0 && dyT > 0 && dyB > 0 ? [ox, dyT, dyB] : null; };
      for (let r = 0; r < 120; r++) { let mv = false;
        for (const o of a) { const c = inCore(o); if (c && Math.min(...c) > .5) { mv = true; const m = Math.min(...c); if (m === c[0]) o.x += (o.x >= 0 ? 1 : -1) * m; else if (m === c[1]) o.y -= m; else o.y += m; } }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const p = a[i], q = a[j], ox = (p.w + q.w) / 2 + 10 - Math.abs(p.x - q.x), oy = (p.h + q.h) / 2 + 10 - Math.abs(p.y - q.y); if (ox > .5 && oy > .5) { mv = true; if (ox < oy) { const s = p.x <= q.x ? 1 : -1; p.x -= s * ox / 2; q.x += s * ox / 2; } else { const s = p.y <= q.y ? 1 : -1; p.y -= s * oy / 2; q.y += s * oy / 2; } } }
        for (const o of a) { o.x = Math.max(-W / 2 + 12 + o.w / 2, Math.min(W / 2 - 12 - o.w / 2, o.x)); o.y = Math.max(-H / 2 + top + o.h / 2, Math.min(H / 2 - bot - o.h / 2, o.y)); }
        if (!mv) break; }
      const bad = a.some(o => inCore(o) && Math.min(...inCore(o)) > 4) || a.some((p, i) => a.slice(i + 1).some(q => (p.w + q.w) / 2 + 4 > Math.abs(p.x - q.x) && (p.h + q.h) / 2 + 4 > Math.abs(p.y - q.y)));
      if (!bad) { prevAng = new Map(a.map(o => [o.p.id, Math.atan2(o.y / ry, o.x / rx)])); return a.map(o => Object.assign(o.p, { x: o.x, y: o.y, o: 1 })); }
    }
    return [];
  }
  // ---- one spring for everything, so whatever is half way there turns around smoothly
  function put(id, x, y, o, born) { let t = things.get(id); if (!t) { t = { x: born ? born[0] : x, y: born ? born[1] : y, vx: 0, vy: 0, o: 0 }; things.set(id, t); } t.tx = x; t.ty = y; t.to = o; t.gone = false; return t; }
  function paint() { for (const [id, t] of things) if (t.el) { t.el.style.transform = "translate(" + t.x.toFixed(2) + "px," + t.y.toFixed(2) + "px) translate(-50%,-50%)"; t.el.style.opacity = t.o.toFixed(3); }
    if (K) for (const l of K.drawn) { const a = things.get(l.a), b = things.get(l.b); if (!a || !b) { l.el.style.opacity = 0; continue; } l.el.setAttribute("x1", K.W / 2 + a.x); l.el.setAttribute("y1", K.H / 2 + a.y); l.el.setAttribute("x2", K.W / 2 + b.x); l.el.setAttribute("y2", K.H / 2 + b.y); l.el.style.opacity = Math.min(a.o, b.o).toFixed(2); } }
  function step(dt) { let on = false; const w = 26, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (const [id, t] of things) { for (let i = 0; i < n; i++) { t.vx += (w * w * (t.tx - t.x) - 2 * w * t.vx) * h; t.vy += (w * w * (t.ty - t.y) - 2 * w * t.vy) * h; t.x += t.vx * h; t.y += t.vy * h; } t.o += (t.to - t.o) * (1 - Math.exp(-dt * (t.gone ? 26 : 18)));
      if (Math.abs(t.tx - t.x) + Math.abs(t.ty - t.y) < .1 && Math.abs(t.to - t.o) < .01 && Math.hypot(t.vx, t.vy) < 1) { t.x = t.tx; t.y = t.ty; t.o = t.to; t.vx = t.vy = 0; if (t.gone) { t.el && t.el.remove(); things.delete(id); } } else on = true; }
    paint(); return on; }
  function loop(now) { raf = 0; const dt = Math.min(.05, (now - (last || now - 16)) / 1000); last = now; if (!stage || !stage.isConnected) { things.clear(); last = 0; return; } if (step(dt)) raf = requestAnimationFrame(loop); else last = 0; }
  const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
  // ---- the card in the middle
  function card(c) {
    if (core._p !== c.path) { core._p = c.path; core.querySelector(".km-t").textContent = T0(NX.TYPE[c.type] || ""); core.querySelector("h1").textContent = c.title; core.querySelector("p").textContent = c.summary || "";
      core.querySelector("[data-ph-open]").dataset.phOpen = c.path; }
    const s = draft(); core.querySelector(".km-acts .cost-in").innerHTML = askCost(s || c.title, s ? Math.max(1, K.hits.length) : 3, s);
  }
  // one thing at a time, under the card: what Lumen thinks you want, and the button for it
  function suggest(c) {
    const s = draft(), n = K.hits.length, top = K.hits[0]; let h = "";
    const full = '<button type="button" data-km="full">' + T0("找全部") + "</button>", est = NX.JEV() ? NX.cost(Math.round(S.tree.pages.length * 180 / 1000)) : "";
    const say = (t, line, acts) => T(t, t === 2 ? "Jev" : "Lumen") + " " + line + (acts ? '<div class="km-acts">' + acts + "</div>" : "");
    if (K.loading) h = say(2, T0("正在依意思找…"));
    else if (!s && vis().thread) h = vis().guide && K.note && (!K.path || K.path.length < 3) ? say(1, esc(K.note)) : K.path && K.path.length > 2 ? say(1, L("這條思路走了 {0} 頁。", K.path.length), ASKWAY + askCost("", 3)) : "";
    else if (!s) { const m = NX.Mind.last("walked"); h = K.walked.length >= 3 ? say(1, L("你從「{0}」走到「{1}」。", esc(K.walked[0]), esc(K.walked[2])), ASKWAY + askCost("", 3)) : ""; }
    else if (K.ask && !n) h = say(1, T0("沒有符合的名稱，按「找全部」才會搜尋。"), full + est);
    else if (more && more.down) h = say(1, more.n ? L("Jev 沒回應，先用關鍵字找到 {0} 頁。", more.n) : T0("Jev 沒回應，關鍵字也沒找到。"));
    else if (more) h = say(more.jev ? 2 : 1, more.n ? L("找到 {0} 頁，最接近的在圖上。", more.n) : T0("沒有找到相近的頁。"), more.n ? '<button type="button" data-km="list">' + T0("列出全部") + "</button>" : "");
    else if ((vis().meet || vis().rel) && K.meet && K.note) h = say(K.meet.seen ? 2 : 1, esc(K.waiting ? K.note.replace(T0("Jev 還沒看內容。"), "") : K.note) + (K.waiting ? T0("Jev 正在看內容…") : ""), ASKWAY + askCost("", 3));
    else if (jev && jev.intent) { const t = esc(c.title);
      h = say(2, !n ? T0("這幾頁裡沒有，可以找全部。") : top.node && !NX.isAsk(s) && vis().name === "聚焦" ? L("這幾頁有關，按 Enter 留在「{0}」。", esc(top.title)) : top.node && !NX.isAsk(s) ? L("這幾頁有關，按 Enter 到「{0}」。", esc(top.title)) : T0("這幾頁和你問的有關。"), full + est); }
    else if (K.waiting) h = say(2, T0("正在找有幫助的頁…"));
    else if ((vis().says || vis().name === "路徑") && K.note) h = say(1, esc(K.note), K.way1 ? ASKWAY + askCost("", 3) : "");
    else if (n) h = say(1, top.node && c.path !== top.path ? L("按 Enter 到「{0}」。", esc(top.title)) : n > 1 ? L("還有 {0} 個名稱也符合，按 ↑↓ 選。", n - 1) : T0("按 Enter 留在這頁。"));
    else h = say(1, T0("沒有符合的名稱。"), full + est);
    const box = core.querySelector(".km-sug"); if (box._h !== h) { box._h = h; box.innerHTML = h; }
  }
  // ---- draw: the version decides who stands where
  const YES = window.KM_YES || .8, NO = .2;   // the same lines as everywhere in Lumen (tools/jev.py)
  function draw(first) {
    if (!alive() || !stage.isConnected) return;
    const s = draft(); K.typing = !!s; stage.classList.toggle("thread", !!vis().guide); K.W = stage.clientWidth; K.H = stage.clientHeight; K.narrow = K.W < 760; if (!K.W) return;
    if (s && !more) { K.hits = match(s); K.names = K.hits.length; if (jev && jev.hits) { const p = new Map(jev.hits.map(x => [x.path, x.p])), w = h => p.has(h.path) ? p.get(h.path) : .5; const got = jevPick(jev.hits, "p", K.hits.length); K.unsure = !K.hits.length && !!got[0] && !!got[0].unsure; for (const x of got) if (K.hits.length < 14 && !K.hits.some(h => h.path === x.path)) { const n = by.get(x.path); if (n || x.title) K.hits.push({ path: x.path, title: n ? n.title : x.title, type: n ? n.type : x.type, node: n, unsure: x.unsure }); } const lead = K.hits[0] && K.names ? K.hits.shift() : null; K.hits = K.hits.map((h, i) => [h, w(h) - i / 1000]).sort((a, b) => b[1] - a[1]).map(x => x[0]); if (lead) K.hits.unshift(lead); } } else if (!s) K.hits = [];
    // a typo, or letters still on their way: the last answer stays in the middle
    if (s && !K.hits.length && K.lastHits && !more) K.hits = []; const keep = s && !K.hits.length && K.shown && by.has(K.shown.path) && K.shown;
    let L; const cur0 = K.real = K.cur; if (keep && (vis().turns || vis().name === "聚焦")) K.cur = K.shown;
    K.jev = jev; K.meet = null; const probe = vis().lay(K).core; card(probe); K.note = ""; suggest(probe); K.box = { w: core.offsetWidth, h: core.offsetHeight };
    K.path = K.go = null; L = vis().lay(K); K.note = L.note; K.way1 = L.core.path !== cur0.path && K.path ? K.path : null; suggest(L.core); K.cur = cur0; K.shown = L.core;
    if (core.offsetHeight !== K.box.h) { K.box.h = core.offsetHeight; if (!keep) L = vis().lay(K); }
    const ids = new Set(["core"]), ct = put("core", L.cx || 0, (L.cy || 0) + (L.cx == null && L.cy == null ? -6 : 0), 1); ct.el = core;
    if (first) { ct.x = ct.tx; ct.y = ct.ty; ct.o = 1; }
    for (const p of L.pills) { ids.add(p.id); const t = put(p.id, p.x, p.y, p.o == null ? 1 : p.o, [p.x * .86, p.y * .86]);
      const f = face(p); if (!t.el) { t.el = document.createElement("div"); stage.append(t.el); } const cls = "km-n " + (p.cls || ""); t.el.dataset.c = cls; if (t.f !== f) { t.f = f; t.el.innerHTML = f; } t.el._km = p; if (p.cls === "dot") t.el.title = p.label; else t.el.removeAttribute("title"); }
    for (const [id, t] of things) if (!ids.has(id) && !t.gone) { t.gone = true; t.to = 0; t.tx = t.x * 1.06; t.ty = t.y * 1.06; t.el.style.pointerEvents = "none"; } else if (ids.has(id) && t.el !== core) t.el.style.pointerEvents = "";
    K.pills = L.pills.filter(p => p.cls !== "dot" && !/^say/.test(p.cls)); if (sel >= K.pills.length) sel = -1; mark();
    const dim = new Set(L.pills.filter(p => p.unsure).map(p => p.id)); svg.innerHTML = ""; K.drawn = L.lines.map(([a, b, on]) => { const l = document.createElementNS("http://www.w3.org/2000/svg", "line"); if (on || dim.has(a) || dim.has(b)) l.setAttribute("class", dim.has(a) || dim.has(b) ? "maybe" : on === true ? "on" : on); svg.append(l); return { a, b, el: l }; });
    if (first) { for (const t of things.values()) { t.x = t.tx; t.y = t.ty; } } paint(); go();
  }
  function mark() { for (const t of things.values()) if (t.el && t.el !== core) t.el.className = (t.el.dataset.c || "km-n") + (K.pills[sel] && t.el._km && K.pills[sel].id === t.el._km.id && !t.gone ? " sel" : ""); }
  // ---- a key, a pause, a press
  function typed() {
    if (!NX.atMap() || comp) return; jevStop("map"); const s = draft(); sel = -1; more = null; jev = null; K.ask = false; K.waiting = K.loading = false; clearTimeout(timer); const my = ++seq; if (P) P.typed();
    if (P) P.set("idle"); if (srcs) srcs.on = false;
    relP = relate(s); const key = jk(s); if (key && JC.has(key) && NX.JEV()) jev = JC.get(key);
    const held = HOLD && !jev && key && asked && !vis().meet && !K.rel && asked.of === K.cur.path && few(asked.s, s) && !newName(asked.s, s); if (held) jev = asked.r;
    draw(); if (P && K.hits.length && P.state !== "notice") P.set("notice", 700);
    if (key && (!jev || held) && NX.JEV()) timer = setTimeout(() => pause(s, key, my), held ? LONG : PAUSE); if (jev && !held) asked = { s, r: jev, of: K.cur.path };
  }
  const jk = s => norm(s) && norm(s) + (vis().meet ? "|" + K.cur.path : vis().rel && K.rel ? "|" + K.rel.things.map(t => t.path).join() : "");   // 交會 also depends on the page you are on
  // which things this sentence is about, and what the pages say of them: asked on this Mac only
  let relN = 0, relPick = "", relP = null; const RC = new Map();
  async function relate(s) { if (!vis().rel) { K.rel = null; return; } const n = ++relN; if (!s) { K.rel = null; relPick = ""; return; } const key = s + "|" + relPick; let r = RC.get(key);
    if (!r) { await new Promise(x => setTimeout(x, 90)); if (n !== relN) return; r = await api("/api/home/relate?q=" + encodeURIComponent(s) + "&pick=" + encodeURIComponent(relPick)).catch(() => null); if (r) RC.set(key, r); if (n !== relN || !NX.atMap()) return; K.rel = r && r.things.length > 1 ? r : null; const k2 = jk(s); if (!jev && JC.has(k2) && NX.JEV()) jev = JC.get(k2); draw(); }
    else K.rel = r.things.length > 1 ? r : null; }
  const relate1 = p => { const had = relPick.split("|").filter(x => x && !K.rel.things.some(t => [t.path, ...t.alts.map(a => a.path)].includes(x) && [t.path, ...t.alts.map(a => a.path)].includes(p))); relPick = had.concat(p).join("|"); typed(); };
  async function pause(s, key, my) {
    if (my !== seq || !NX.atMap()) return;
    await relP; if (my !== seq || !NX.atMap()) return;   // the things in the sentence first, or Jev would not be asked about them
    key = jk(s); if (JC.has(key)) { jev = JC.get(key); draw(); return; } const c = new Set(K.hits.filter(h => h.node).map(h => h.path)); ((K.shown || K.cur).n || []).slice(0, 10).forEach(p => c.add(p)); for (const n of G) { if (c.size >= 28) break; c.add(n.path); }
    K.waiting = true; suggest(K.shown); P.set("think"); run++;
    const r = await api("/api/home/km", { text: s, paths: [...c].slice(0, 28), meet: (vis().meet || vis().rel) && K.meet ? { names: K.meet.names, cand: K.meet.cand, words: K.meet.words } : null }).catch(() => null); if (r && r.intent) { JC.set(key, r); asked = { s, r, of: K.cur.path }; }
    if (my !== seq || !NX.atMap()) return; K.waiting = false; P.set("idle"); jev = r && r.intent ? r : null; draw(); if (!K.hits.length) P.set("confused", 3000);
  }
  async function full() {
    const s = draft(), my = ++seq; if (!s) return; clearTimeout(timer); K.loading = true; K.waiting = false; more = null; P.set("think"); suggest(K.shown);
    const r = await jevSearch("map", "/api/search?notes=1&q=" + encodeURIComponent(s) + (NX.JEV() ? "" : "&mode=bm25")).catch(() => ({ results: [], notes: [] })); if (my !== seq || !NX.atMap()) return;
    K.loading = false; P.set("idle"); const a = r.results || [], ns = r.notes || []; K.hits = a.slice(0, 10).map(x => ({ path: x.path, title: x.title, type: x.type, node: by.get(x.path) })).concat(ns.slice(0, 3).map(x => ({ path: x.path, title: x.title, type: "raw" })));
    if (jevKeep(r)) JEV_CACHE.set(jevKey(s), r); if (r.mode === "stale") return; more = { n: a.length + ns.length, jev: r.mode === "jev", down: NX.JEV() && !jevKeep(r) }; if (!K.hits.length) P.set("confused", 3000); else P.play("hop"); draw();
  }
  function centre(p) { const n = by.get(p); if (!n) return; const was = K.cur; K.cur = n; input.value = ""; seq++; clearTimeout(timer); more = jev = null; K.waiting = K.loading = false; sel = -1; if (srcs) srcs.on = false;
    if (was.path !== p) { NX.Mind.add("walked", { key: p, path: p, title: n.title }); if (window.LXSwipe) LXSwipe.walk(p, true); K.walked = K.walked.filter(x => x !== n.title).concat(n.title).slice(-3); P.play("hop"); } draw(); }
  const send = t => { const s = t || draft(); if (!s) { fill(L("「{0}」在我的筆記裡是怎麼被討論的？", K.cur.title)); return; } clearTimeout(timer); seq++; NX.Mind.add("asked", { key: s, q: s }); input.value = ""; input.blur(); askAI(s); };
  const fill = s => { input.value = s; input.focus(); typed(); };
  async function act(p, tab) {
    if (p.fn) { p.fn(); return draw(); } if (p.act === "fill") return fill(p.arg); if (p.act === "chats") { NX.chat(); return showChats(); } if (p.act === "chat") { NX.chat(); return openChat(p.arg); }
    if (p.act === "src") { const c = K.shown || K.cur; if (srcs && srcs.of === c.path) { srcs.on = !srcs.on; return draw(); } const n = await api("/api/home/node?path=" + encodeURIComponent(c.path)).catch(() => null); if (n && NX.atMap()) { srcs = { of: c.path, list: n.sources, on: true }; draw(); } return; }
    if (p.open || tab) return openNote(p.path, { newTab: tab }); centre(p.path);
  }
  const rq = window.renderQuick; window.renderQuick = k => { if (!NX.atMap()) return rq(k); $("#quick").hidden = true; typed(); };
  input.addEventListener("compositionstart", () => comp = true); input.addEventListener("compositionend", () => { comp = false; setTimeout(typed, 0); });
  input.addEventListener("focus", () => { focusIn = true; if (NX.atMap() && !draft()) draw(); }); input.addEventListener("blur", () => setTimeout(() => { focusIn = false; if (NX.atMap() && !draft()) draw(); }, 160));
  input.addEventListener("keydown", e => {
    if (!NX.atMap() || e.isComposing || e.keyCode === 229 || comp) return; const a = K.pills;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (!a.length) return; sel = sel < 0 ? (e.key === "ArrowDown" ? 0 : a.length - 1) : (sel + (e.key === "ArrowDown" ? 1 : -1) + a.length) % a.length; mark(); }
    else if (e.key === "Escape") { if (sel >= 0) { sel = -1; mark(); } else if (input.value) { input.value = ""; typed(); } else input.blur(); }
    else if (e.key === "Enter") { const s = draft(), ask = e.metaKey || e.ctrlKey || (s && NX.isAsk(s)); pressKey(sel >= 0 && a[sel] ? stage.querySelector(".km-n.sel .km-b") : ask ? core.querySelector(".km-acts .primary") : core.querySelector("[data-ph-open]")); if (sel >= 0 && a[sel]) act(a[sel], e.metaKey || e.ctrlKey); else if (e.metaKey || e.ctrlKey || (s && NX.isAsk(s))) send(); else if (s) { const h = K.hits[0]; if (K.go) act(K.go); else if (h) act(pill(h)); else if (!K.loading) { K.ask = true; P.set("confused", 1500); draw(); } } }
    else return; e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // ---- the screen
  NX.brain = async (box, ok) => {
    if (!G) box.innerHTML = '<p class="muted km-wait">' + T0("正在載入 Lumen AI…") + "</p>";
    if (stale) { stale = false; G = null; NX.brainData = null; }
    [G, B, chats] = await Promise.all([G || api("/api/home/graph").then(r => r.nodes), NX.brain0(), api("/api/chats").then(r => r.chats).catch(() => [])]); if (!ok()) return;
    by = new Map(G.map(n => [n.path, n])); const keep = input.value; things.clear(); prevAng.clear(); srcs = null; more = jev = null; sel = -1; alive = ok;
    const m = NX.Mind.last("walked"), want = NX.lsGet("focus", null), cur = by.get(want) || (m && by.get(m.path)) || G[0]; NX.lsSet("focus", null);
    if (!cur) { box.innerHTML = '<p class="muted">' + T0("Lumen AI 還沒有頁，先用 AI 整理一篇筆記。") + "</p>"; return; }
    K = { cur, shown: cur, rel: null, pick: relate1, hits: [], pills: [], drawn: [], walked: K ? K.walked : [], box: { w: 400, h: 240 }, nodes: G, by, hash, pill, around, ring, way, measure, named: () => [...new Set(NX.found(draft()).map(h => h.p.path))].filter(p => by.has(p)), reading: () => core.matches(":hover") && performance.now() - readAt < 1500 };
    const todo = S.tree.raw.filter(f => !f.done && !closed(f.path) && f.d === "ingest");
    box.innerHTML = '<div class="km"><svg class="km-lines" aria-hidden="true"></svg><section class="km-core" aria-live="polite"><span class="lu-slot"></span><div class="km-t"></div><h1></h1><p></p><div class="km-acts"><button type="button" data-ph-open="">' + T0("打開這頁") + '</button><button type="button" class="primary" data-km="send">✦ ' + L("請 {0} 回答", NX.ain()) + '</button><span class="cost-in"></span></div><div class="km-sug"></div></section>' +
      (todo.length ? '<div class="km-foot">' + L("{0} 篇還沒整理", todo.length) + ' <button type="button" class="ph-link" data-km="ingest">✦ ' + T0("用 AI 整理最新的一篇") + "</button>" + NX.cost(NX.estIngest("x".repeat(3000))) + "</div>" : "") + "</div>";
    stage = box.querySelector(".km"); svg = stage.querySelector("svg"); core = stage.querySelector(".km-core"); P = NX.pal(core.querySelector(".lu-slot"), "guide");
    core.addEventListener("pointermove", () => readAt = performance.now());
    stage.addEventListener("click", e => { const b = e.target.closest(".km-b"), d = e.target.closest("[data-km]");
      if (b) return act(b.parentElement._km, e.metaKey || e.ctrlKey); if (!d) return; const k = d.dataset.km;
      if (k === "send") send(); else if (k === "full") full(); else if (k === "list") window.ask(draft()); else if (k === "centre") centre((K.shown || K.cur).path); else if (k === "add") fill(draft().replace(/[？?。\s]+$/, "") + d.dataset.arg);
      else if (k === "ingest") startAgent("ingest", { path: todo[0].path });
      else if (k === "trail") send(L("「{0}」在我的筆記裡有什麼關係？", (K.way1 || vis().thread && K.path || K.walked).join(T0("」、「")))); });
    if (window.LXSwipe) LXSwipe.walk(cur.path, false);
    input.value = keep; draw(true); if (window.ResizeObserver) new ResizeObserver(() => { if (stage.isConnected) { size.clear(); draw(true); } }).observe(stage);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { size.clear(); draw(true); }); if (draft()) typed();
  };
  // the pages changed (organised, undone, renamed, edited in Obsidian): the map reads them again
  let stale = false; const rt0 = window.refreshTree;
  window.refreshTree = async function () {
    const first = !S.tree, r = await rt0.apply(this, arguments); if (first) return r;
    stale = true; if (!NX.atMap()) return r;
    const [g, b] = await Promise.all([api("/api/home/graph"), api("/api/home/brain")]).catch(() => []);
    if (!g || !NX.atMap() || !K) return r;
    stale = false; G = g.nodes; NX.brainData = B = b; by = new Map(G.map(n => [n.path, n])); K.nodes = G; K.by = by;
    K.cur = by.get(K.cur.path) || G[0]; K.shown = by.get(K.shown.path) || K.cur; if (K.cur) draw();
    return r;
  };
  NX.brain0 = async () => NX.brainData || (NX.brainData = await api("/api/home/brain"));
  MX.v = 0; const items = [], moveHighlight = () => {};
  const s0 = NX.sync; const at = () => { const on = !!(NX.home() && NX.view() === 3 && NX.curPlace() === "wiki"); if (document.body.classList.contains("km-at") !== on) { document.body.classList.toggle("km-at", on); if (on) moveHighlight(); else if (stage) { clearTimeout(timer); seq++; } } };
  new MutationObserver(at).observe($("#view"), { childList: true, attributes: true }); if ($("#home")) new MutationObserver(at).observe($("#home"), { childList: true, attributes: true }); new MutationObserver(at).observe(document.body, { attributes: true, attributeFilter: ["class"] }); NX.sync = () => { s0(); setTimeout(at, 0); };
  at();
  NX.km = () => ({ v: vis().name, core: K && K.shown && K.shown.title, cur: K && K.cur.title, hits: K ? K.hits.map(h => h.title) : [], pills: K ? K.pills.map(p => p.label) : [], sug: core && core.querySelector(".km-sug").innerText.replace(/\n+/g, " | "), run, rects: [...document.querySelectorAll(".km-n:not(.dot) > .km-b, .km-core")].filter(b => b.isConnected && b.offsetWidth && getComputedStyle(b.parentElement).visibility !== "hidden").map(b => { const r = b.getBoundingClientRect(); return [b.className === "km-core" ? "CORE" : b.textContent.slice(0, 14), r.left, r.top, r.right, r.bottom]; }) });
})();
