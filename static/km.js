// The map: the knowledge base is one map, asked from the top box. Each key is matched on this computer;
// a pause asks Jev once; a full search and Claude run only when pressed.
(() => {
  const $ = s => document.querySelector(s), input = $("#search"), T = NX.tag, T0 = window.T, L = window.KL, PAUSE = 600, LONG = 2000, HOLD = !/[?&]hold=0/.test(location.search);   // HOLD: saves Jev (real test 2026-11-30: +2 letters changes the shown pages no more than asking the same line twice)
  // the same line with only a few letters more, and no page name newly in it: what Jev last found still stands for now
  const few = (a, b) => { if (!b.startsWith(a) || b === a) return false; const x = b.slice(a.length); return /^[\x00-\x7f]+$/.test(x) ? !/\s\S/.test(x) && x.length <= 6 : [...x].length <= 3; };
  let asked = null, toMap = false; const newName = (a, b) => { const had = new Set(match(a).map(h => h.path)); return match(b).some(h => !had.has(h.path)); };
  const MX = { v: 0 }; let G = null, by = null, alive = () => false, stage, svg, core, P, K = null, sel = -1, timer = 0, seq = 0, raf = 0, last = 0, comp = false, more = null, jev = null, srcs = null, lastQ = "", focusIn = false, readAt = 0, chats = [], B = null, prevAng = new Map(), run = 0;
  const things = new Map(), JC = new Map(), norm = s => jevKey(s);
  // the search box with Jev connected (2026-12-13, the user: 「全部都用 Jev」, and A for the wait): the whole map is drawn from Jev's answer for the words
  // (server km_map), not from names matched here. Until it answers the map stays as it was and the line under the card says Jev is searching.
  // jq: the words the map shows; jr: Jev's answer for them; JMC: answers kept per words and 換成, so a step back or the same words again do not wait; jx: words Jev did not answer, matched by name
  let jq = "", jr = null, jt = 0, ja = null, jx = ""; const JMC = new Map(), JMW = 600, jm = () => !!NX.JEV() && !(jx && norm(draft()) === jx), jkey = (s, pick) => norm(s) + "#" + (pick || "");
  NX.atMap = () => NX.home() && NX.view() === 3 && NX.curPlace() === "wiki" && alive() && !(NX.folders && NX.folders.ownsBox());
  // back and forward on the map: the things on screen move to the screen you go to, as a click moves them, instead of the map
  // being built again from nothing (2026-12-06, the user: the motion must stay). false: not on the map, home.js builds it.
  setTimeout(() => document.documentElement.classList.remove("lx-wait"), 3000);   // the map never came (an error, a chat, a slow disk): show the bar anyway
  NX.kmGo = (focus, q, pick) => { if (!K || !stage || !stage.isConnected || !NX.atMap()) return false; const home = !focus || focus === "#home", n = home ? null : by.get(focus) || by.get(now(focus)); if (!home && !n) return false;
    if (n && n.path !== focus && history.state && history.state.focus === focus) history.replaceState(Object.assign({}, history.state, { focus: n.path }), "");   // a step made before the page was renamed: it learns the new name
    if (home && !K.home && window.KM_H && KM_H.reset) KM_H.reset(K.cur && K.cur.path);
    seq++; clearTimeout(timer); more = jev = null; K.waiting = K.loading = false; sel = -1; if (srcs) srcs.on = false; input.value = q || ""; relPick = q ? pick || "" : "";   /* a step back to before a 「換成」 shows what was chosen then */
    if (jm()) { jstop(); const r = q && JMC.get(jkey(q, relPick)); jset(r ? q : "", r || null); }   // Jev's map for these words, when it was asked before; else the page, and the wait
    if (home) K.home = true; else { K.home = false; K.cur = K.shown = n; } unhint(); draw(); if (q) typed(); return true; };
  // 在地圖上看 (assist.js, 2026-12-11): the map stands on this page as a click on it does (a step back and forward walk), beside
  // the tab, or as the screen from a page on the whole screen. The map holds concepts and people; another page (a source, an
  // analysis) is asked for once and stands as a card of its own, the pages it ties to around it (extra, kept with by, and
  // for the window's life, so a reload or a step back still finds it)
  const kept = k => { try { return JSON.parse(sessionStorage.getItem(k)) || []; } catch (e) { return []; } }, keep = (k, m, n) => { try { sessionStorage.setItem(k, JSON.stringify([...m].slice(-n))); } catch (e) {} };
  const extra = new Map(kept("km-extra")), byOf = g => { const m = new Map(g.map(n => [n.path, n])); for (const [p, n] of extra) if (!m.has(p)) m.set(p, n); return m; };
  const nodeOf = r => ({ path: r.path, title: r.title, type: r.type, summary: r.summary, fid: r.fid, n: (r.neighbors || []).map(x => x.path), links: 0, sources: 0, tags: [] });
  // Those cards follow their page (2026-12-12, the user): renamed or moved (in Finder or another app), its title, summary or links
  // changed (an AI job, an edit outside Lumen), each is asked again when the pages change (refreshTree below, after poll in
  // app.js); a page no longer there leaves, as a page gone from the map does. moved: old path → new, so a step back made
  // under the old name still finds it (fid: the file's identity, the server finds a renamed file by it)
  const moved = new Map(kept("km-moved")), now = p => { for (let i = 0; i < 9 && p && moved.has(p); i++) p = moved.get(p); return p; };
  // a page on the map renamed or moved outside Lumen (a concept, a person…; 2026-12-12, the user): the map's pages read again
  // name it by its new path; its file's identity (fid) is the same, so its old path leads to the new one in moved, and the card,
  // the walk and the steps back and forward follow it (follow, kmGo). G0: the map's pages as last read, to compare with
  let G0 = null;
  const track = g => { if (G0 && g) { const at = new Map(g.filter(n => n.fid).map(n => [n.fid, n.path])), has = new Set(g.map(n => n.path)); let ch = false;
      for (const o of G0) { const p = o.fid && !has.has(o.path) && at.get(o.fid); if (p && p !== o.path) { moved.set(o.path, p); ch = true; if (NX.renamePath) NX.renamePath(o.path, p); } }   // the tabs' steps, 最近 and the habits too (app.js navRenamed)
      if (ch) keep("km-moved", moved, 50); }
    if (g) G0 = g; return g; };
  let exOld = false, exRun = Promise.resolve();   // exOld: the pages changed since the cards were asked; exRun: one asking at a time, each after the one before
  const reask = () => exRun = exRun.then(async () => { exOld = false;
    const ask = [...extra].map(([p, n]) => fetch("/api/home/node?path=" + encodeURIComponent(p) + (n.fid ? "&fid=" + encodeURIComponent(n.fid) : "")).then(r => r.status === 404 ? null : r.ok ? r.json() : undefined, () => undefined).then(r => [p, r]));
    const got = new Map(await Promise.all(ask)), out = new Map(); let ch = false;
    for (const [p, n] of extra) { const r = got.get(p); if (r === undefined) { out.set(p, n); continue; }   // not asked, or no answer (Lumen away): as it was
      if (!r || !r.path) { ch = true; continue; }   // deleted, or out of the knowledge base
      const m = nodeOf(r); if (m.path !== p) moved.set(p, m.path); if (JSON.stringify(m) !== JSON.stringify(n)) ch = true; out.set(m.path, m); }
    if (ch) { extra.clear(); for (const [p, n] of out) extra.set(p, n); keep("km-extra", extra, 20); keep("km-moved", moved, 50); }
    return ch; }).catch(() => false);
  const known = async p => { if (!p) return false; if (by && by.has(p)) return true; let n = extra.get(p);
    if (!n) { const r = await api("/api/home/node?path=" + encodeURIComponent(p)).catch(() => null); if (!r || !r.path) return false;
      n = nodeOf(r); extra.set(n.path, n); keep("km-extra", extra, 20); }
    if (by) by.set(n.path, n); return true; };
  NX.kmStand = async p => { if (!(await known(p))) return false;
    if (K && stage && stage.isConnected && NX.atMap() && by.has(p)) { if (NX.split()) NX.lastPane = "home"; centre(p); return true; }   // beside a tab, ⌘[ then takes this step back (split.js NX.lastPane)
    NX.lsSet("focus", p); NX.showPlace("wiki"); return true; };
  NX.kmDraw = () => { if (K && stage && stage.isConnected && NX.atMap()) draw(); };   // the guide found something for the words in the box (guide.js)
  NX.kmFocus = () => K && !K.home && K.cur ? K.cur.path : null;   // the page the map stands on (app.js keepTabs: a reload comes back to it)
  NX.kmHome = () => { if (!K) return; if (window.KM_H && KM_H.reset) KM_H.reset(K.cur && K.cur.path); K.home = true; input.value = ""; unhint(); if (window.LXSwipe) LXSwipe.walk(null, true); draw(); };   // the capsule's home button
  const ASKWAY = '<button type="button" data-km="trail">' + T0("問這幾個頁面") + "</button>";
  // no token counts on the map (2026-12-12, the user: every token line leaves the interface); the buttons ask as before
  const draft = () => { const v = input.value.trim(); return NX.addSource && NX.addSource.isUrl(v) ? "" : v; };   // a link in the box is saved with Enter (addsrc.js), not searched; it is still a step back (typed)
  const vis = () => KM_V[MX.v];
  const unhint = () => NX.addSource && NX.addSource.hint && NX.addSource.hint();   // the box was changed by the map, not by a key: the 存成筆記 hint follows it (addsrc.js)
  // ---- which page, and what surrounds it
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const pill = (h, cls) => { const t = h.type || (h.node && h.node.type); return { id: h.path, path: h.path, label: h.title, cls: cls || "", line: true, k: [h.node ? "" : t === "journal" ? T0("日記") : t === "source" ? T0("來源") : T0("筆記")].filter(Boolean).join(" · "), open: !h.node, unsure: h.unsure === true ? 1 : h.unsure || 0 }; };
  function around(c) {
    const out = [];
    if (srcs && srcs.of === c.path && srcs.on) { out.push({ id: "src-back", label: T0("← 有連結的頁面"), cls: "ai", act: "src" }); srcs.list.forEach(s => out.push({ id: s.path, path: s.notes[0] || s.path, label: s.title, cls: "note", k: T0("來源"), open: true, line: true })); return out; }
    if (!K.typing && focusIn && !input.value) { out.push({ id: "chats", label: T0("對話紀錄"), cls: "ai", act: "chats" }); chats.slice(0, 2).forEach(x => out.push({ id: "c:" + x.id, label: x.title || T0("對話"), cls: "ai", k: T0("接著問"), act: "chat", arg: x.id })); }
    const m = !K.typing && NX.Mind.all().find(x => /wrote|walked/.test(x.kind) && x.path !== c.path && by.has(x.path) && Date.now() - x.t < 6 * 3600e3);
    const nb = c.n.map(p => by.get(p)).filter(Boolean).slice(0, K.narrow ? 5 : 8).map(n => pill({ path: n.path, title: n.title, node: n }));
    nb.slice(0, 8).forEach(x => out.push(x));
    if (m && !out.some(x => x.id === m.path)) out.push({ id: m.path, path: m.path, label: m.title, cls: "ai", k: T0("Lumen 記得"), line: false });
    if (c.sources) out.push({ id: "src", label: L("來源 {0}", c.sources), cls: "ai", act: "src" });
    if (!K.typing && B) NX.startQs(B).slice(0, 1).forEach((q, i) => out.push({ id: "q" + i, label: q, cls: "ai", act: "fill", arg: q }));
    return out;
  }
  // the names you typed, wherever they are: whole names first, then names inside a sentence, then summaries that say it
  function match(s) {
    const q = fold(s), out = [], seen = new Set(), put = x => { if (x && !seen.has(x.path) && out.length < 14) { seen.add(x.path); const n = by.get(x.path); if (n || /^(source|journal|raw)$/.test(x.type || x.kind)) out.push({ path: x.path, title: x.title, type: n ? n.type : x.type || x.kind, node: n }); } };
    if (!q) return out;
    const sc = QINDEX.map(e => quickScore(e, q)).filter(Boolean).sort((a, b) => b.score - a.score).map(h => h.e);
    sc.filter(e => by.has(e.path)).slice(0, 7).forEach(put); NX.found(s).forEach(h => put(h.p)); sc.filter(e => !by.has(e.path)).slice(0, 4).forEach(put);
    if (q.length >= 2 && out.length < 4) G.filter(n => fold(n.summary || "").includes(q)).slice(0, 5).forEach(put);
    return out;
  }
  function way(a, b) { const from = new Map([[a, null]]), Q = [a]; while (Q.length) { const x = Q.shift(); if (x === b) { const o = []; for (let y = b; y; y = from.get(y)) o.unshift(y); return o; } for (const y of (by.get(x) || { n: [] }).n) if (!from.has(y)) { from.set(y, x); Q.push(y); } } return null; }
  // ---- where the names stand: round the card, never on it or on each other; what does not fit waits
  const size = new Map(); let ruler;
  // A wrapped, balanced name would leave its box at the full max width with empty sides: measure() narrows the box to the widest line (p.fit),
  // then widens it 2px at a time until the same lines come back
  const hug = p => /\b(quiet|over|step|ask)\b/.test(p.cls || "");
  function lineFit(b) { const r = document.createRange(); r.selectNodeContents(b); const rows = new Map(); for (const c of r.getClientRects()) { if (!c.width) continue; const k = Math.round(c.top); const o = rows.get(k) || [1e9, -1e9]; rows.set(k, [Math.min(o[0], c.left), Math.max(o[1], c.right)]); } if (rows.size < 2) return 0; const cs = getComputedStyle(b), pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth); return Math.ceil(Math.max(...[...rows.values()].map(o => o[1] - o[0])) + pad) + 1; }
  function measure(p) { const key = p.label + "|" + (p.k || "") + (p.cls || "") + (p.mw || "") + innerWidth; if (!size.has(key)) { if (!ruler || !ruler.isConnected) { ruler = document.createElement("div"); ruler.className = "km-n"; ruler.style.visibility = "hidden"; stage.append(ruler); } ruler.className = "km-n " + (p.cls || ""); ruler.innerHTML = face(p, true); const b = ruler.firstChild; const h0 = b.offsetHeight; let fit = hug(p) ? lineFit(b) : 0; const w0 = b.offsetWidth; if (fit && fit < w0) { b.style.setProperty("--km-w", fit + "px"); while (b.offsetHeight > h0 && fit < w0) b.style.setProperty("--km-w", (fit += 2) + "px"); if (fit >= w0) { fit = 0; b.style.removeProperty("--km-w"); if (p.mw) b.style.setProperty("--km-w", p.mw + "px"); } } else fit = 0; size.set(key, [b.offsetWidth, b.offsetHeight, fit]); ruler.className = "km-n"; ruler.innerHTML = ""; } p.fit = size.get(key)[2]; return size.get(key); }
  // a grey caption that belongs to a page opens that page as its name does (click, ⌘-click, Tab); one that belongs to no page (a heading,
  // 「還有 N 頁」) stays plain text, out of the Tab order (2026-12-10, the user on the decide page: 「灰字說明要能點」)
  const plain = p => /^say/.test(p.cls || "") && !p.path && !p.fn;
  const face = (p, raw) => { const w = !raw && hug(p) && measure(p)[2] || p.mw; return '<button type="button" class="km-b"' + (w ? ' style="--km-w:' + w + 'px"' : "") + (plain(p) ? ' tabindex="-1"' : p.cls === "dot" ? ' tabindex="-1" aria-label="' + esc(p.label) + '"' : "") + ">" + (p.cls === "dot" ? "" : (p.k ? '<span class="km-k">' + esc(p.k) + "</span><wbr>" + '<span class="km-l">' + esc(p.label) + "</span>" : esc(p.label))) + "</button>"; };   // <wbr>: a narrow name may wrap after its small label, not inside its first word (2026-12-10)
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
    if (K) for (const l of K.drawn) { const a = things.get(l.a), b = things.get(l.b); if (!a || !b) { l.el.style.opacity = 0; continue; }
      // each end stops at the border of its card or pill (sizes cached in t.hw / t.hh when the lines are drawn)
      const dx = b.x - a.x, dy = b.y - a.y, ax = Math.abs(dx), ay = Math.abs(dy), cut = t => Math.min(ax ? (t.hw || 0) / ax : 9, ay ? (t.hh || 0) / ay : 9), sa = cut(a), sb = cut(b), hid = sa + sb >= 1;
      l.el.setAttribute("x1", K.W / 2 + a.x + dx * sa); l.el.setAttribute("y1", K.H / 2 + a.y + dy * sa); l.el.setAttribute("x2", K.W / 2 + b.x - dx * sb); l.el.setAttribute("y2", K.H / 2 + b.y - dy * sb); l.el.style.opacity = hid ? 0 : Math.min(a.o, b.o).toFixed(2); } }
  function step(dt) { let on = false; const w = 26, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (const [id, t] of things) { for (let i = 0; i < n; i++) { t.vx += (w * w * (t.tx - t.x) - 2 * w * t.vx) * h; t.vy += (w * w * (t.ty - t.y) - 2 * w * t.vy) * h; t.x += t.vx * h; t.y += t.vy * h; } t.o += (t.to - t.o) * (1 - Math.exp(-dt * (t.gone ? 26 : 18)));
      if (Math.abs(t.tx - t.x) + Math.abs(t.ty - t.y) < .1 && Math.abs(t.to - t.o) < .01 && Math.hypot(t.vx, t.vy) < 1) { t.x = t.tx; t.y = t.ty; t.o = t.to; t.vx = t.vy = 0; if (t.gone) { t.el && t.el.remove(); things.delete(id); } } else on = true; }
    const cc = things.get("core"); if (cc && K && K.home && K.thList) { let f = -1e9; for (const [tid, hh] of K.thList) { const th = things.get(tid); if (th && th.o > .01) f = Math.max(f, th.y + hh); } f += 4 + K.box.h / 2; if (f > -1e8 && cc.y < f) { cc.y = f; if (cc.vy < 0) cc.vy = 0; on = true; } }   /* the card never rises into a theme still in view (its box as it stands this frame, not where it is going) */
    paint(); return on; }
  function loop(now) { raf = 0; const dt = Math.min(.05, (now - (last || now)) / 1000); last = now; if (!stage || !stage.isConnected) { things.clear(); last = 0; return; } if (step(dt)) raf = requestAnimationFrame(loop); else last = 0; }
  const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
  // ---- the card in the middle
  function card(c) {
    const ck = [c.path, c.title, c.summary, c.type, c.gd || ""].join("\n");   // the same page with a new title or summary is written again (2026-12-12)
    if (core._k !== ck) { core._k = ck; core.querySelector(".km-t").textContent = c.gd ? T0("Lumen 使用說明") : T0(NX.TYPE[c.type] || ""); core.querySelector("h1").textContent = c.title; core.querySelector("p").textContent = c.summary || "";
      const o = core.querySelector(".km-acts > button:not(.primary)");   // 打開這頁: a page opens by its path (home.js); the guide's passage in the guide's tab (km click below)
      if (c.gd) { delete o.dataset.phOpen; o.dataset.km = "gopen"; } else { delete o.dataset.km; o.dataset.phOpen = c.path; }
      // the buttons name the page (2026-12-12, the user): 打開「X」的頁面, 請 Claude Code 說明「X」; a long name ends in …, whole on hover
      const go = core.querySelector(".km-acts > .primary"); o.dataset.fit = "open"; go.dataset.fit = "ask"; o.dataset.q = go.dataset.q = c.title || "";
      core.classList.toggle("gd-weak", !!c.gd && !!c.unsure); core.classList.toggle("gd-weak2", !!c.gd && c.unsure === 2); }
    fitBtns();
  }
  // a button that names what was typed or the page stays on one line in the card as it is: a long name ends in … (as many letters as fit), whole on hover
  // (2026-12-12, the user: 「user input 太長就點點，讓按鈕說明保持一行」); the card keeps its size
  const FIT = { open: q => L("打開「{0}」的頁面", q), ask: q => L("請 {0} 說明「{1}」", NX.ain(), q), full: q => L("在知識庫和筆記裡搜尋所有「{0}」相關的頁面", q), list: q => L("列出全部和「{0}」相關的頁面", q) };
  function fitBtn(b) {
    const k = b.dataset.fit, q = b.dataset.q; if (!FIT[k] || q == null || !b.isConnected) return;
    const key = (b.parentElement ? b.parentElement.clientWidth : 0) + "|" + q; if (b._fit === key) return; b._fit = key;   // the same room: nothing to measure again
    const ch = [...q], put = n => { b.innerHTML = FIT[k](esc(n >= ch.length ? q : ch.slice(0, n).join("").trimEnd() + "…")); }, fits = () => b.scrollWidth <= b.clientWidth + 1;
    b.classList.remove("wrap"); put(ch.length); if (fits() || !b.clientWidth) { b.title = ""; return; }
    let lo = 1, hi = ch.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; put(m); if (fits()) lo = m; else hi = m - 1; }
    // what the name says comes first: when … would leave too little of it to recognise, the button wraps and shows it whole
    if (lo < Math.min(ch.length, 10)) { b.classList.add("wrap"); put(ch.length); b.title = ""; return; }
    put(lo); b.title = q;
  }
  // only with the window at its full size (2026-12-12, the user: 「初始的狀態都是一行，用戶調整視窗大小的時候照慣例變多排」): a smaller window shows the whole name and wraps
  // one line only while the card has its full size, i.e. the map side has its full room; a side made narrower (the split's divider dragged) wraps as usual (2026-12-13, the user)
  const wide = () => core.offsetWidth >= 399;
  function fitBtns() { if (!core) return; const one = wide(); core.classList.toggle("one-line", one); core.querySelectorAll("button[data-fit]").forEach(b => { if (one) fitBtn(b); else if (b.dataset.q != null && FIT[b.dataset.fit]) { b.classList.remove("wrap"); b.innerHTML = FIT[b.dataset.fit](esc(b.dataset.q)); b.title = ""; b._fit = ""; } }); }
  // one thing at a time, under the card: what Lumen thinks you want, and the button for it
  function suggest(c) {
    const s = jm() ? jq : draft(), n = K.hits.length, top = K.hits[0]; let h = "";
    const full = '<button type="button" data-km="full" data-fit="full" data-q="' + esc(s) + '">' + FIT.full(esc(s)) + "</button>";   // says what it searches and for what (the user, 2026-12-12); fitBtn keeps it on one line
    const leadT = () => K.leadT || "";   // the page lit under the card, named (2026-12-08)
    const say = (t, line, acts) => T(t, t === 2 ? "Jev" : "Lumen") + " " + line + (acts ? '<div class="km-acts">' + acts + "</div>" : "");
    if (c.gd) h = say(1, T0("只把說明和設定提供給 AI，不提供你的筆記。"));   // the green button asks with the guide alone (guide.js ask)
    else if (K.loading) h = say(2, T0("正在依語意搜尋…"));
    else if (!s && vis().thread) h = vis().guide && K.note && (!K.path || K.path.length < 3) ? say(1, esc(K.note)) : K.path && K.path.length > 2 ? say(1, L("你看過了 {0} 個頁面。", K.path.length), ASKWAY) : "";
    else if (!s) { h = K.walked.length >= 3 ? say(1, L("你從「{0}」看到「{1}」。", esc(K.walked[0]), esc(K.walked[2])), ASKWAY) : ""; }
    else if (K.ask && !n) h = say(1, T0("沒有符合的名稱。"), full);
    else if (more && more.down) h = say(1, more.n ? (more.n === 1 ? T0("Jev 沒有回應，先用關鍵字搜尋到 1 個頁面。") : L("Jev 沒有回應，先用關鍵字搜尋到 {0} 個頁面。", more.n)) : T0("Jev 沒有回應，關鍵字也沒找到。"));
    else if (more) h = say(more.jev ? 2 : 1, more.n ? T0("最相關的頁面顯示在地圖上。") : T0("沒有找到相近的頁面。"), more.n ? '<button type="button" data-km="list" data-fit="list" data-q="' + esc(s) + '">' + FIT.list(esc(s)) + "</button>" : "");   // names what it lists (2026-12-13, the user)
    else if ((vis().meet || vis().rel) && K.meet && K.note) h = say(K.meet.seen ? 2 : 1, esc(K.waiting ? K.note.replace(T0("Jev 還沒看內容。"), "") : K.note) + (K.waiting ? T0("Jev 正在看內容…") : ""), full);   // two or more things typed: the search over 知識庫 and 筆記, not a second way to ask the AI (the card's button asks; the user, 2026-12-12)
    else if (jev && jev.intent) {
      h = !n ? say(2, T0("這幾個頁面裡沒有，可以用 Jev 搜尋全部頁面。"), full) : top.node && !NX.isAsk(s) && leadT() ? '<div class="km-acts">' + full + "</div>" : NX.JEV() ? '<div class="km-acts">' + full + "</div>" : say(2, T0("這幾個頁面和你問的有關。"), full); }   /* with Jev the map is its answer: no sentence, only the search (2026-12-13, the user) */   // the page under the card names itself (Jev 覺得最有幫助的頁面): the card does not say it again (2026-12-12, the user)
    else if (K.waiting) h = say(2, T0("正在搜尋有幫助的頁面…"));
    else if ((vis().says || vis().name === "路徑") && K.note) h = say(1, esc(K.note), K.way1 ? ASKWAY : "");
    else if (n) h = say(1, T0("點擊一個頁面打開。"));
    else h = say(1, T0("沒有符合的名稱。"), full);
    const nw = jm() && K.jnone && norm(draft()) === norm(K.jnone) ? K.jnone : "", nq = esc(nw.length > 24 ? nw.slice(0, 23) + "…" : nw);
    if (K.jw) h = esc(T0("Jev 正在搜尋相關的頁面…"));
    else if (nw && !K.loading && !c.gd) h = say(2, L("知識庫裡沒有和「{0}」相關的頁面。", nq), more ? (more.n ? '<button type="button" data-km="list" data-fit="list" data-q="' + esc(nw) + '">' + FIT.list(esc(nw)) + "</button>" : "") : '<button type="button" data-km="full" data-fit="full" data-q="' + esc(nw) + '">' + FIT.full(esc(nw)) + "</button>");   // 搜尋全部 and then 列出全部 stay   // Jev's map (jm): the map is still the one from before these words (the sentence names Jev itself: no tag before it)
    else if (K.jm && !n && !c.gd && !more && !K.loading) h = say(2, T0("沒有找到相近的頁面。"), full);   // Jev found no page of the map for the words
    const box = core.querySelector(".km-sug"); if (box._h !== h) { box._h = h; box.innerHTML = h; fitBtns(); }
  }
  // ---- habits: every page you walk to, open or ask about, counted on this Mac; recent visits count more (a month halves them)
  const HB = "km.habit", habit = () => { try { const h = JSON.parse(localStorage.getItem(HB)); if (h) return h; } catch (e) {} return seed(); };
  function seed() {   // the first time: what was already remembered (notes opened lately, the last steps), the newest counting most
    const h = {}, now = Date.now(), add = (p, n, t) => { if (!p) return; const x = h[p] || (h[p] = { n: 0, t: 0 }); x.n += n; x.t = Math.max(x.t, t); };
    try { (JSON.parse(localStorage.getItem("nx.recent")) || []).forEach((p, i) => add(p, Math.max(.3, 1 - i / 30), now - i * 36e5)); } catch (e) {}
    NX.Mind.all().forEach(x => add(x.path, /walked|wrote|saved/.test(x.kind) ? 1 : .5, x.t || now));
    try { localStorage.setItem(HB, JSON.stringify(h)); } catch (e) {} return h;
  }
  const used1 = (p, w) => { if (!p) return; const h = habit(), x = h[p] || { n: 0, t: 0 }; x.n += w || 1; x.t = Date.now(); h[p] = x; const k = Object.keys(h); if (k.length > 400) k.sort((a, b) => h[a].t - h[b].t).slice(0, k.length - 400).forEach(x => delete h[x]); try { localStorage.setItem(HB, JSON.stringify(h)); } catch (e) {} };
  const weight = () => { const h = habit(), now = Date.now(), o = new Map(); for (const p in h) o.set(p, h[p].n * Math.pow(.5, (now - h[p].t) / 2592e6)); return o; };
  { const o0 = window.openNote; window.openNote = function (p, o) { if (!(o && o.background)) used1(p); return o0(p, o); }; }
  // ---- the home: no page in the middle; themes above, busy and new pages left, the last walk right, a question below. All on this Mac.
  let themes = null;
  function themesOf() {   // pages grouped by their links (label propagation); a theme is named after its most linked page
    if (themes && themes.of === G) return themes.list; const lab = new Map(G.map(n => [n.path, n.path])), L0 = p => by.get(p).links;
    for (let r = 0; r < 12; r++) { let ch = 0; for (const n of G) { const c = new Map(); for (const x of n.n) if (by.has(x)) { const l = lab.get(x); c.set(l, (c.get(l) || 0) + 1); } if (!c.size) continue; let best = lab.get(n.path), bn = c.get(best) || 0; for (const [l, v] of c) if (v > bn || (v === bn && L0(l) > L0(best))) { best = l; bn = v; } if (best !== lab.get(n.path)) { lab.set(n.path, best); ch++; } } if (!ch) break; }
    const g = new Map(); for (const [p, l] of lab) { if (!g.has(l)) g.set(l, []); g.get(l).push(p); }
    const list = [...g.values()].filter(a => a.length >= 4).map(a => a.sort((p, q) => L0(q) - L0(p))).sort((a, b) => b.length - a.length);
    themes = { of: G, list }; return list;
  }
  // a theme: pages of one linked group that share a tag. A group can mix several subjects (in the test 知識庫 one held 295
  // pages: political philosophy, ethics, economics… and Whisky, linked through Brand), so it is cut by its tags one after
  // another: the tag its pages share most and the other pages share least (words for a kind of page left out, each tag in one
  // theme only) takes its pages; the next is chosen among the pages left; and so on while a tag is on 3 pages and a tenth of
  // those left. Pages under no such tag are in no theme; a group with none at all stays one theme, called after its busiest
  // page ("… 一帶"). A theme's page and its examples are always its own pages. (2026-12-09)
  const KIND = new Set(["person", "people", "entity", "entities", "concept", "concepts", "source", "sources", "company", "organization", "philosopher", "philosophers"]);
  let parts = null;
  function themeParts() {
    if (parts && parts.of === G) return parts.list;
    const all = new Map(), taken = new Set(), list = [], tags = p => by.get(p).tags || [];
    for (const n of G) for (const g of n.tags || []) all.set(g, (all.get(g) || 0) + 1);
    for (const grp of themesOf()) {
      let left = grp, got = 0;
      for (;;) {
        const c = new Map(); for (const p of left) for (const g of tags(p)) if (!KIND.has(g) && !taken.has(g)) c.set(g, (c.get(g) || 0) + 1);
        let best = null, bs = 0; for (const [g, n] of c) { const s = n * n / all.get(g); if (n >= Math.max(3, Math.ceil(left.length * .1)) && s > bs) { best = g; bs = s; } }
        if (!best) break;
        taken.add(best); got++; list.push({ t: left.filter(p => tags(p).includes(best)), tag: best.replace(/[-_]+/g, " ") }); left = left.filter(p => !tags(p).includes(best));
      }
      if (!got) list.push({ t: grp, tag: "" });
    }
    parts = { of: G, list }; return list;
  }
  let SG = { key: "", scores: null };
  function askSuggest(mine, cand) { const key = mine.join("|") + "#" + cand.join("|"); if (SG.key === key || !NX.JEV()) return; SG = { key, scores: null };
    api("/api/home/suggest", { mine, cand }).then(r => { if (SG.key !== key) return; SG.scores = r && r.scores; if (NX.atMap() && K.home && !draft()) draw(); }).catch(() => {}); }
  function home() {
    const L0h = p => by.get(p).links, H = window.KM_H, [a, b] = H.edges(K), bh = K.box.h / 2, pills = [], lines = [], used = new Set();
    // the grey columns beside the card stay while there is room beside it, not above a fixed width (2026-12-04, as the walked map
    // does); with less room their letters get smaller (13 → 12 → 11px) and they wrap to the room, before they are left out
    const side = K.W / 2 - K.box.w / 2, wide = side >= 96, fs = side >= 190 ? "" : side >= 140 ? " fs12" : " fs11", smw = side < 172 ? Math.max(80, Math.round(side - 16)) : 0;
    const pg = (p, k, cls, g) => { used.add(p); const q = Object.assign(H.page(K, p, (cls || "quiet") + fs), { id: "h:" + g + ":" + p, k }); if (smw) q.mw = smw; if (/^near/.test(g)) q.still = true; return q; };   // near: the pages Jev picks come later and change; they fade where they stand, no slide; a page that changes place fades out there and in at its new place (2026-12-06)   // g keeps a theme and the same page in a column apart
    // themes, in a row along the top
    const wt = weight(), w = p => wt.get(p) || 0, mine = [...wt.keys()].filter(p => by.has(p)).sort((p, q) => w(q) - w(p)), fresh0 = !mine.length;
    // themes: the ones you spend time in first, each named after the page you use most in it; with no habits yet, the biggest
    const th = themeParts().map(x => ({ t: x.t.slice().sort((p, q) => w(q) - w(p) || L0h(q) - L0h(p)), tag: x.tag, s: x.t.reduce((y, p) => y + w(p), 0), n: x.t.length })).sort((a, b) => b.s - a.s || b.n - a.n).slice(0, 4), cols = Math.min(2, th.length) || 1, cw = Math.min(360, (K.W - 24) / cols); let low = a, rowTop = a + 14;   // themes two by two (2026-12-06)
    th.forEach(({ t, tag }, i) => { if (i && i % cols === 0) rowTop = low + 18; t.slice(1, 3).forEach(p => used.add(p)); const inRow = Math.min(cols, th.length - i + i % cols), x = (i % cols - (inRow - 1) / 2) * cw, q = pg(t[0], "", "step", "th"); if (smw) q.mw = Math.round(Math.min(340, cw - 24)); q.label = tag || L("{0} 一帶", by.get(t[0]).title); const m = K.measure(q)[1]; q.x = x; q.y = rowTop + m / 2; q.o = 1; pills.push(q); low = Math.max(low, q.y + m / 2);
      if (cw >= 140) { const s = { id: "h:ts" + i, label: tag ? L("{0} 等 {1} 個頁面", t.slice(0, 2).map(p => by.get(p).title).join(T0("、")), t.length) : L("還有 {0} 等 {1} 個頁面", t.slice(1, 3).map(p => by.get(p).title).join(T0("、")), t.length - 1), cls: "say over" + (cw >= 260 ? "" : cw >= 210 ? " fs12" : " fs11"), path: t[0], o: 1, mw: Math.round(cw - 20) }, sm = K.measure(s)[1]; s.x = x; s.y = q.y + m / 2 + 8 + sm / 2; pills.push(s); low = Math.max(low, s.y + sm / 2); } });
    // The themes over the card: whether they stand is a state kept in K.th, not read afresh from the height. Shrinking only takes them away, growing
    // (with 40px of room to spare) only brings them back; they leave first (the card waits just under them), then the card glides up; on the way back the
    // card glides down first, then they come in (THW). The card never reaches their box: it is kept 16px under them whenever they stand.
    { const tl = pills.filter(q => /^h:t[hs]/.test(q.id)).map(q => [q.id, K.measure(q)[1] / 2]); if (tl.length) K.thList = tl; }
    const THW = 240, THL = 200, nowT = performance.now(), lowT = low, stN = H.strip(K), dH = K.hSeen == null ? 0 : K.H - K.hSeen; K.hSeen = K.H; if (dH) K.hDir = Math.sign(dH);
    const fit = Math.min(b - (lowT + 48 + 2 * bh), wide ? b - 40 - (lowT + 18 + 90) : 1e9);   // room left over for them: the card 16px under them and the question below the card; under 0 they do not fit
    if (K.th == null) { K.th = fit >= 0 && !stN ? "on" : "off"; K.thT = -1e9; }
    else if (K.th === "on" && (fit < 0 || stN)) { K.th = "off"; K.thT = nowT; }
    else if (K.th === "off" && !stN && ((K.hDir > 0 && fit >= 40) || fit >= 120)) { K.th = "on"; K.thT = nowT; }
    const cth = things.get("core"), clear = !cth || cth.y >= lowT + (K.dy || 0) + 24 + bh, thIn = K.th === "on" && nowT >= K.thT + THW && clear, hold = K.th === "off" && nowT < K.thT + THL && !stN, wait = K.th === "on" && !thIn;
    if (!thIn) { pills.length = 0; if (!hold && !wait) low = a; }
    if (hold || wait) { clearTimeout(K.thTimer); K.thTimer = setTimeout(() => { if (K && K.home && stage.isConnected && NX.atMap() && !draft()) draw(); }, Math.max(60, (hold ? K.thT + THL : K.thT + THW) - nowT + 20)); }
    const st = H.strip(K), cy = st ? Math.max(a + bh, (a + b) / 2) : hold ? lowT + 16 + bh : Math.min(low + 70 + bh, b - bh - (K.th === "on" ? 32 : 80)), tp = cy - bh, y0 = st ? a : Math.max(low + 18, Math.min(tp - 10, low + 28)), y1 = st ? b : b - 40, x = -H.sideX(K);   // the lists start under the themes, never over them; in a short strip they stand beside the card, top to bottom (2026-12-08)
    let right = false;
    if (wide) {
      const near = new Map(); mine.slice(0, 8).forEach(p => by.get(p).n.forEach(x => { if (by.has(x) && !wt.has(x)) near.set(x, (near.get(x) || 0) + w(p)); }));
      const hub = fresh0 ? G.filter(n => !used.has(n.path)).sort((p, q) => q.links - p.links).slice(0, 3).map(n => pg(n.path, "", "", "hub")) : mine.slice(0, 3).map(p => pg(p, "", "", "mine"));
      const fresh = fresh0 ? G.filter(n => !used.has(n.path) && n.created).sort((p, q) => q.created.localeCompare(p.created)).slice(0, 3).map(n => pg(n.path, "", "", "new")) : nextTo(near);
      function nextTo(near) { const c = [...near.keys()].sort((p, q) => near.get(q) - near.get(p)).slice(0, 16), sc = SG.key.endsWith("#" + c.join("|")) && SG.scores; askSuggest(mine.slice(0, 8), c);
        if (!sc) return c.filter(p => !used.has(p)).slice(0, 3).map((p, i) => pg(p, "", "", "near" + i));   // Jev has not answered (or is off)
        return jevPick(c.filter(p => !used.has(p)).map(p => ({ p, s: sc[p] || 0 })), "s").map((x, i) => pg(x.p, "", "", "near" + i)); }
      // the left list says what it is, a small heading over each kind, like the lists beside a page (2026-12-08)
      // a heading is at most as wide as the pages under it: a long one wraps instead of running off the left edge (2026-12-10 QA, English at 1000px)
      const cap = (id, t) => Object.assign({ id: "cap:h" + id, label: t, cls: "say cap", o: 1 }, smw ? { mw: smw } : {}), left = (hub.length ? [cap("a", fresh0 ? T0("連結最多") : T0("你常看的頁面"))].concat(hub) : []).concat(fresh.length ? [cap("b", fresh0 ? T0("最近加入") : T0("和常看的頁面相近"))].concat(fresh) : []),
        put = H.col(K, left, x, y0, y1, st ? 6 : 8, !st, true);
      while (put.length && /^cap:/.test(put[put.length - 1].id)) put.pop(); if (!put.some(q => q.path)) put.length = 0;   // no room for a single page: no heading or 「還有 N 頁」 alone either (break-ui)
      { const j = put.findIndex((q, i) => /^cap:/.test(q.id) && put[i + 1] && /^more:/.test(put[i + 1].id)); if (j > 0) { const t = put[j + 1], h = K.measure(put[j])[1], th = K.measure(t)[1]; t.y = put[j].y - h / 2 + th / 2; put.splice(j, 1); } }   // a heading with only 「還有 N 頁」 under it goes; the count stays
      pills.push(...put);
      const ch = H.peek(K); for (let n = Math.min(6, ch.length); n > 0; n--) { const ps = ch.slice(-n), list = ps.map((p, i) => Object.assign(H.page(K, p, "quiet trail been" + fs), { id: "h:t:" + p, k: i ? "" : T0("接著上次的頁面") }, smw ? { mw: smw } : {})), got = H.col(K, list, -x, y0, y1, st ? 6 : 8, !st); if (got.length < n) continue; right = true; pills.push(...got); got.forEach((q, i) => { if (got[i + 1]) lines.push([q.id, got[i + 1].id, "way"]); }); break; }
    }
    const two = mine.slice(0, 12).flatMap((p, i) => mine.slice(i + 1, 12).filter(q => by.get(p).n.includes(q)).map(q => [p, q]))[0], qs = two ? [L("「{0}」和「{1}」有什麼關係？", by.get(two[0]).title, by.get(two[1]).title)] : B ? NX.startQs(B) : []; if (qs[0]) { const q = Object.assign({ id: "h:q", label: qs[0], cls: "next1 ask", fn: () => fill(qs[0]), o: 1 }, wide && smw && !st ? { mw: Math.round(K.box.w) } : {}); const m = K.measure(q)[1], pb = st ? b : Math.max(b, K.H / 2 - 24);   /* the question may stand in the bottom margin the lists keep clear: it is there whenever the window has room under the card */
    /* little room beside the card: the question under it is no wider than the card, clear of the lists (2026-12-10) */ if (hold || cy + bh + 26 + m < pb) { q.x = 0; q.y = cy + bh + 26 + m / 2; pills.push(q); lines.push(["core", q.id, "way"]); } else if (st && wide && !right) { q.mw = Math.min(340, Math.round(K.W / 2 - K.box.w / 2 - 36)); const [qw, qh] = K.measure(q); if (qh <= b - a) { q.x = Math.min(-x, K.W / 2 - 12 - qw / 2); q.y = cy; pills.push(q); lines.push(["core", q.id, "way"]); } } }   // a short strip: the question stands right of the card, wrapped to the room there
    // the card and the question under it sit in the middle of the room; everything else keeps its place to them, as far as the
    // room allows: nothing goes past the top or the bottom edge (2026-12-06; before, the whole group was centred)
    const ext = pills.filter(q => q.y != null).map(q => [q.y - K.measure(q)[1] / 2, q.y + K.measure(q)[1] / 2]), top = Math.min(cy - bh, ...ext.map(e => e[0])), bot = Math.max(cy + bh, ...ext.map(e => e[1]));
    const hq = pills.find(q => q.id === "h:q"), pb = hq ? hq.y + K.measure(hq)[1] / 2 : cy + bh, dy = Math.round(Math.max(a - top, Math.min((st ? b : Math.max(b, K.H / 2 - 24)) - bot, -(cy - bh + pb) / 2)));
    pills.forEach(q => { if (q.y != null) q.y += dy; });
    K.dy = dy;
    return { core: HOME, cx: 0, cy: cy + dy, pills, lines, note: "" };
  }
  // a typo or something else (2026-12-09, the user: by relevance, never a count of letters): how near the words are to a page's
  // closest name or alias, folded as the box matches names: 1 − edits / the longer length (two letters swapped are one edit).
  // The page they last named stays only at NEAR or more and when no other page or note is nearer; else the box searches as usual.
  // NEAR from tests: typos Humxq .60, Kantt .80, Descartez .89, Burnoutx .88, Nvidai .83; Burnout recovery .50, Kantx ethics .33
  const NEAR = .55;
  const edits = (a, b) => { a = [...a]; b = [...b]; let p2 = null, p = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) { let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (p2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1); c.push(v); } p2 = p; p = c; }
    return p[b.length]; };
  const nearness = (e, q, over = 0) => { const n = [...q].length; let best = 0; for (const [k] of e.keys) { const m = Math.max([...k].length, n); if (1 - Math.abs(m - Math.min([...k].length, n)) / m <= Math.max(best, over)) continue; best = Math.max(best, 1 - edits(q, k) / m); } return best; };
  function typoOf(s, path) { const q = fold(s), e = QINDEX.find(x => x.path === path); if (!e) return false; const mine = nearness(e, q); return mine >= NEAR && !QINDEX.some(x => x !== e && nearness(x, q, mine) > mine); }
  const HOME = { path: "", title: "", type: "", summary: "", n: [] }, NONE = { path: "", title: "", type: "", summary: "", n: [] }, GUIDE = { path: "", title: "", type: "", summary: "", n: [], gd: "" };
  // 使用說明 (2026-12-12, the user: 「不要有下拉選單，而是讓地圖顯示對應內容的使用說明」): words Jev is sure are about using Lumen (guide.js card)
  // find the guide as a name finds its page: the passage that answers best is the card, 打開這頁 opens the guide there and the green
  // button asks with the guide only; its other passages stand round it (a press opens the guide there, as a note's name opens the
  // note), and pages whose names match too stay beside it. A page named exactly what was typed keeps the card.
  const named = s => { const f = fold(s); return QINDEX.some(e => by.has(e.path) && e.keys.some(k => k[0] === f)); };
  function guideLay(g) {
    const top = g.hits[0]; Object.assign(GUIDE, { title: top.t, summary: top.x, gd: top.id, unsure: top.unsure });
    const list = g.hits.slice(1).map(h => ({ id: "gd:" + h.id, label: h.h, k: h.t === top.t ? "" : h.t, gd: h.id, unsure: h.unsure, line: true }))
      .concat(K.hits.slice(0, Math.min(K.names || 0, 3)).filter(h => h.node).map(h => pill(h)));
    const pills = ring(list); return { core: GUIDE, cx: 0, cy: 0, pills, lines: pills.map(p => ["core", p.id]), note: "" };
  }
  // ---- draw: the version decides who stands where
  const YES = window.KM_YES || .8, NO = .2;   // the same lines as everywhere in Lumen (tools/jev.py)
  function draw(first) {
    if (!K || !stage || !alive() || !stage.isConnected) return;
    const J = jm(); if (J && !draft() && (jq || K.jw)) { jstop(); jset("", null); }   // the box emptied (a page clicked, a question sent, Esc): the map leaves the words
    const s = J ? jq : draft(); K.typing = !!s; K.jm = J && !!s; stage.classList.toggle("thread", !!vis().guide); const W0 = K.W, H0 = K.H; K.W = stage.clientWidth; K.H = stage.clientHeight; if (!first && W0 && H0 && (W0 !== K.W || H0 !== K.H)) for (const t of things.values()) { t.x += (W0 - K.W) / 2; t.y += (H0 - K.H) / 2; }   /* the map counts from its middle: a new size keeps everything where it stands on screen, then the spring takes it on */ K.narrow = K.W < 760; if (!K.W) return; stage.style.setProperty("--kn", Math.min(1, Math.max(0, (760 - K.W) / 100)).toFixed(3));   /* km.css: sizes follow the width smoothly */
    // a typo keeps the page the words last named (the first name they match, not the card: that can still be the one for the words before), as if its name still
    // matched, also once Jev has answered (see typoOf; before, Jev's answer put back the card you were on)
    // It is a hit, not the card under you: K.cur stays the page you stand on (on the home screen K.shown is the empty home card)
    if (s && !more && J) jhits(); else if (s && !more) { K.hits = match(s); const tk = !K.hits.length && !comp && K.tk && by.get(K.tk.path); if (tk && typoOf(s, tk.path)) K.hits = [{ path: tk.path, title: tk.title, type: tk.type, node: tk }]; else if (K.hits[0] && by.has(K.hits[0].path)) K.tk = { s, path: K.hits[0].path }; K.names = K.hits.length; if (jev && jev.hits) { const p = new Map(jev.hits.map(x => [x.path, x.p])), w = h => p.has(h.path) ? p.get(h.path) : .5; const got = jevPick(jev.hits, "p", K.hits.length); K.unsure = !K.hits.length && !!got[0] && !!got[0].unsure; for (const x of got) if (K.hits.length < 14 && !K.hits.some(h => h.path === x.path)) { const n = by.get(x.path); if (n || x.title) K.hits.push({ path: x.path, title: n ? n.title : x.title, type: n ? n.type : x.type, node: n, unsure: x.unsure }); } const lead = K.hits[0] && K.names ? K.hits.shift() : null; K.hits = K.hits.map((h, i) => [h, w(h) - i / 1000]).sort((a, b) => b[1] - a[1]).map(x => x[0]); if (lead) K.hits.unshift(lead); } } else if (!s) K.hits = [];
    // no name matches and no typo: the card shows no page, unless a Chinese word is still being chosen
    if (s && !K.hits.length && K.lastHits && !more) K.hits = [];
    // words Jev found no page for (K.jnone: jset left the map on the home card) can still be a question about Lumen: the guide's card stands there
    const gs = s || (J && K.jnone && norm(draft()) === norm(K.jnone) ? K.jnone : "");
    // a page Jev is sure of wins over the guide only when Jev is surer of it than that the words are about using Lumen (2026-12-13 QA: 「日記をAIに渡すには…」,
    // about Lumen 0.89, lost to a page at 0.8+; the user: Jev 已經判斷出是在問 Lumen，卡片卻沒換)
    const g0 = gs && !comp && NX.guide && NX.guide.card ? NX.guide.card(J ? gs : input.value.trim()) : null, top = J && jr && jr.hits[0] ? +jr.hits[0].p || 0 : 0;
    const gd = K.gd = g0 && !(J ? top >= YES && !(g0.app > top) : named(s)) ? g0 : null;
    const keep = !gd && s && !K.hits.length && comp && K.shown && by.has(K.shown.path) && K.shown, none = !gd && s && !K.hits.length && !keep;
    let L; const cur0 = K.real = K.cur; if (keep && (vis().turns || vis().name === "聚焦")) K.cur = K.shown;
    K.jev = jev; K.meet = null; K.more = !!more; const atHome = K.home && !s && !gd; core.classList.toggle("home", atHome || !!none); if (none) NONE.title = s; if (atHome) { HOME.title = T0("從哪裡開始？"); HOME.summary = T0("輸入一個名稱、問一個問題，或從地圖上選一個頁面。"); }
    const lay = () => { if (atHome) return home(); if (none) return { core: NONE, cx: 0, cy: 0, pills: [], lines: [], note: "" }; if (gd) return guideLay(gd); const r = vis().lay(K); return r; };
    const probe = atHome ? HOME : none ? NONE : gd ? guideLay(gd).core : vis().lay(K).core; card(probe); if (!probe.gd) { const u = K.jm && (K.hits.find(h => h.path === probe.path) || {}).unsure; core.classList.toggle("gd-weak", !!u); core.classList.toggle("gd-weak2", u === 2); } K.note = ""; suggest(probe);   /* Jev's card under 0.8: its summary faint, as the guide's (guide.css) */
    // the card's whole height, also what scrolls inside it on a map shorter than the card (km.css max-height), so the fit below still makes it smaller first
    const tall = () => core.offsetHeight + core.scrollHeight - core.clientHeight, cur1 = K.cur, fitAt = n => { K.cur = cur1; fit(n); K.box = { w: core.offsetWidth, h: tall() };
      K.path = K.go = null; let L = lay(); K.note = L.note; K.way1 = L.core.path !== cur0.path && K.path ? K.path : null; suggest(L.core); K.cur = cur0; K.shown = L.core;
      if (tall() !== K.box.h) { K.box.h = tall(); if (!keep) L = lay(); }
      L.lost = inside(L) + (L.want || 0); return L; };   /* want: the list beside the card found no room under it either (km-relate.js aside) */
    // the card fits the room it has (2026-12-12, the user: 「下一步那塊往上的時候，主卡也要自動適應位置和大小，不要重疊」): it gives up a little at a time (km.css .fit1–6)
    // until it stands at the map's middle with nothing over or under it; where no size does both, the size with nothing overlapping and the card nearest the middle
    // While the tour's card stands over the map (NX.kmAvoid) and is in this card's way, the last step (FITS: no kind, no summary) is the last resort: the card keeps its kind and the start of its passage and stands off the middle first (2026-12-19, #58, the user)
    let best = null, n = 0, tour = false; for (; ; n++) { L = fitAt(n); if (n === 0) tour = !!L.avhit; const bad = clash(L) + L.lost + (tour && n === FITS ? 20 : 0), off = L.mid || L.away ? Math.abs(L.cy || 0) : 0; if (!bad && off < 1 || atHome || none) { best = null; break; }
      if (!best || bad < best.bad || bad === best.bad && off < best.off - 1) best = { n, bad, off }; if (n === FITS) break; }
    if (best && best.n !== n) L = fitAt(best.n);
    { const ld = L.pills.find(p => /\blead\b/.test(p.cls || "") && p.path), lt = ld ? ld.label || "" : ""; if (lt !== K.leadT) { K.leadT = lt; suggest(L.core); } }   // the card names the page lit on the map as drawn
    const ids = new Set(["core"]), ct = put("core", L.cx || 0, (L.cy || 0) + (L.cx == null && L.cy == null ? -6 : 0), 1); ct.el = core;
    if (first) { ct.x = ct.tx; ct.y = ct.ty; ct.o = 1; }
    // Jev below 0.8 (a page it filled in, or a line it drew faint): the name is faint too, at .55 like every faint row (km.css); no words say so (2026-12-10, the user on the decide page)
    if (K.jm && K.rel) for (const p of L.pills) if (/^alt:/.test(p.id) && K.rel.things.some(t => t.alts.some(a => a.path === p.path && a.unsure))) p.unsure = Math.max(...K.rel.things.flatMap(t => t.alts.filter(a => a.path === p.path).map(a => a.unsure || 0)));   // a 「換成」 Jev is not sure of
    const dim = new Set(L.pills.filter(p => p.unsure).map(p => p.id)), tier2 = new Set(L.pills.filter(p => p.unsure === 2).map(p => p.id)), faint = new Set(dim); L.lines.forEach(([a, b, on]) => { if (/\bmaybe\b/.test(on)) [a, b].forEach(x => x !== "core" && faint.add(x)); });
    for (const p of L.pills) { ids.add(p.id); const t = put(p.id, p.x, p.y, p.o == null ? 1 : p.o, p.still ? null : [p.x * .86, p.y * .86]); t.still = !!p.still;
      const f = face(p); if (!t.el) { t.el = document.createElement("div"); stage.append(t.el); } const cls = "km-n " + (p.cls || "") + (plain(p) ? " plain" : "") + (faint.has(p.id) ? " unsure" + (p.unsure === 2 ? " unsure2" : "") : ""); t.el.dataset.c = cls; if (t.f !== f) { t.f = f; t.el.innerHTML = f; } t.el._km = p; if (p.cls === "dot") t.el.title = p.label; else t.el.removeAttribute("title"); }
    for (const [id, t] of things) if (!ids.has(id) && !t.gone) { t.gone = true; t.to = 0; if (!t.still) { t.tx = t.x * 1.06; t.ty = t.y * 1.06; } t.el.style.pointerEvents = "none"; } else if (ids.has(id) && t.el !== core) t.el.style.pointerEvents = "";
    K.pills = L.pills.filter(p => p.cls !== "dot" && !/^say/.test(p.cls)); if (sel >= K.pills.length) sel = -1; mark();
    svg.innerHTML = ""; for (const t of things.values()) { const e = t.el && (t.el === core ? core : t.el.querySelector(".km-b") || t.el.firstElementChild); t.hw = e ? e.offsetWidth / 2 : 0; t.hh = e ? e.offsetHeight / 2 : 0; } K.drawn = L.lines.map(([a, b, on]) => { const l = document.createElementNS("http://www.w3.org/2000/svg", "line"); if (on || dim.has(a) || dim.has(b)) l.setAttribute("class", dim.has(a) || dim.has(b) ? "maybe" + (tier2.has(a) || tier2.has(b) ? " maybe2" : "") : on === true ? "on" : on); svg.append(l); return { a, b, el: l }; });
    fitBtns(); if (first) { for (const t of things.values()) { t.x = t.tx; t.y = t.ty; } } paint(); go();
  }
  // how much the card gives up when the map is short, one step at a time (km.css): 1 its spacing, 2 Lumen's line beside its button, 3 the summary in two lines,
  // 4 smaller type, 5 the summary in one line and the title in two, 6 no summary and no kind. Its buttons always stay
  const FITS = 6, fit = n => { for (let i = 1; i <= FITS; i++) core.classList.toggle("fit" + i, i <= n); };
  // the rect of what else stands over the map, counted from the map's middle like everything here (null: nothing)
  const avoid = () => { const f = NX.kmAvoid && NX.kmAvoid(); if (!f) return null; const r = stage.getBoundingClientRect(), dx = r.left + K.W / 2, dy = r.top + K.H / 2; return [f[0] - dx, f[1] - dy, f[2] - dx, f[3] - dy]; };
  // what a layout would overlap, counted before it is drawn: anything over the card or past the map's top or bottom edge, and anything over the lit next page
  function clash(L) { const H2 = K.H / 2, bw = K.box.w / 2, bh = K.box.h / 2, cx = L.cx || 0, cy = L.cy || 0, hit = (r, s) => Math.min(r[2], s[2]) - Math.max(r[0], s[0]) > 1 && Math.min(r[3], s[3]) - Math.max(r[1], s[1]) > 1;
    const box = [cx - bw, cy - bh, cx + bw, cy + bh], R = L.pills.filter(p => p.x != null && p.y != null && p.cls !== "dot" && p.o !== 0).map(p => { const [w, h] = measure(p); return [p.x - w / 2, p.y - h / 2, p.x + w / 2, p.y + h / 2, /\blead\b/.test(p.cls || "")]; });
    let n = 0; R.forEach((r, i) => { if (r[1] < -H2 - 1 || r[3] > H2 + 1 || hit(r, box)) n++; if (r[4]) R.forEach((s, j) => { if (j !== i && hit(r, s)) n++; }); }); return n; }
  // the card is never cut off by the map's edge (2026-12-08): a layout that put it past the top or the bottom moves, with all it drew, as far as needed
  function inside(L) { if (L.cy == null) return 0; const big = K.box.h > K.H - 12 ? 1 + Math.ceil((K.box.h - K.H + 12) / 16) : 0;   // returns what did not fit (the fit in draw): the card taller than the map (more as it is taller, so the smallest card wins), the things left out
    const bh = Math.min(K.box.h, K.H - 12) / 2, lo = -K.H / 2 + 6, hi = K.H / 2 - 6; let away = 0;
    // another card standing over the map (the tour's, tour.js NX.kmAvoid): the card keeps clear of it, above or below it as far as the map's edge allows; one more that did not fit when it had to move,
    // many more when no place leaves it clear, so the loop in draw gives up size first and moves the card only where no size does both
    const av = avoid(), bw = K.box.w / 2, cx = L.cx || 0;
    if (av && cx - bw < av[2] && cx + bw > av[0] && L.cy + bh > av[1] && L.cy - bh < av[3]) {
      const c = [av[1] - bh, av[3] + bh].filter(y => y - bh >= lo - .5 && y + bh <= hi + .5).sort((a, b) => Math.abs(a - L.cy) - Math.abs(b - L.cy))[0];
      L.avhit = true; if (c == null) away = 40; else { away = 1; const d = c - L.cy; L.cy = c; L.away = true; for (const p of L.pills) if (p.y != null) p.y += d; }
    }
    const t = L.cy - bh, b = L.cy + bh; const dy = t < lo ? lo - t : b > hi ? Math.max(lo - t, hi - b) : 0; if (!dy) return big + away; L.cy += dy; for (const p of L.pills) if (p.y != null) p.y += dy;
    // what that pushed past the map's edge is left out, with its lines, rather than cut in half (a tiny split, 2026-12-09)
    const out = new Set(L.pills.filter(p => p.y != null && (p.y - K.measure(p)[1] / 2 < -K.H / 2 || p.y + K.measure(p)[1] / 2 > K.H / 2)).map(p => p.id)); if (!out.size) return big + away;
    L.pills = L.pills.filter(p => !out.has(p.id)); L.lines = L.lines.filter(([a, b]) => !out.has(a) && !out.has(b)); return big + away + out.size; }
  function mark() { for (const t of things.values()) if (t.el && t.el !== core) t.el.className = (t.el.dataset.c || "km-n") + (K.pills[sel] && t.el._km && K.pills[sel].id === t.el._km.id && !t.gone ? " sel" : ""); }
  // ---- a key, a pause, a press
  // names: while a Chinese word is still being chosen (underlined), only the names that match are drawn, like typing
  // English; Jev and the reading of what the words are about wait for the word to be chosen (2026-12-07)
  // names (a word still being chosen) never makes or ends a step, so one half-chosen can never go back (WebKit's empty deleteCompositionText, 2026-12-20, #61)
  function typed(names) {
    if (!NX.atMap() || (comp && !names)) return; lastQ = input.value; if (!K) return emptyTyped(); jevStop("map"); const s = draft(); if (!names && window.LXSwipe && LXSwipe.query) LXSwipe.query(input.value.trim()); sel = -1; more = null; jev = null; K.ask = false; K.waiting = K.loading = false; clearTimeout(timer); const my = ++seq;
    if (P) P.set("idle"); if (srcs) srcs.on = false; if (jm()) return jtyped(s, my, names);
    if (!names) relP = relate(s); const key = jk(s); if (key && JC.has(key) && NX.JEV()) jev = JC.get(key);
    const held = HOLD && !jev && key && asked && !vis().meet && !K.rel && asked.of === K.cur.path && few(asked.s, s) && !newName(asked.s, s); if (held) jev = asked.r;
    draw(); if (P && K.hits.length && P.state !== "notice") P.set("notice", 700);
    if (!names && key && (!jev || held) && NX.JEV()) timer = setTimeout(() => pause(s, key, my), held ? LONG : PAUSE); if (jev && !held) asked = { s, r: jev, of: K.cur.path };
  }
  // Jev's map (jm above): the words wait JMW after the last key, then one request; a newer key drops it. Known words and a 「換成」 of known words come at once
  const jstop = () => { clearTimeout(jt); if (ja) ja.abort(); ja = null; };
  // Jev scores every page 0.2 or less for the words (2026-12-13, the user: zebra): nothing goes on the map, no card, no slot; it keeps the view from
  // before the words, as while Jev reads them, and the line under the card says so (K.jnone: the words), with the search over everything
  const jnone = r => !!r && Math.max(0, ...(r.hits || []).map(x => +x.p || 0), ...((r.rel && r.rel.things) || []).map(t => +t.p || 0)) <= NO;
  const jset = (s, r) => { K.jnone = s && jnone(r) ? s : ""; if (K.jnone) s = "", r = null; jq = s; jr = r; jev = r; K.jw = false; K.rel = r && r.rel && r.rel.things.length > 1 ? Object.assign({}, r.rel, { things: r.rel.things.map(t => Object.assign({}, t, { unsure: t.p < YES ? jevTier(t.p) : 0, alts: jevPick(t.alts, "p", true) })) }) : null; };   // 「換成」: Jev's next pages for that word, as any short list
  // the card: Jev's page for the whole of the words; under it its others, as any short list of Jev's (jevPick); 0.2 or less never shows
  const jhits = () => { const h = (jr && jr.hits || []).filter(x => x.p > NO), one = h.slice(0, 1).map(x => x.p < YES ? Object.assign({}, x, { unsure: jevTier(x.p) }) : x);
    K.hits = one.concat(jevPick(h.slice(1), "p", true)).map(x => { const n = by.get(x.path); return { path: x.path, title: n ? n.title : x.title, type: n ? n.type : x.type, node: n, unsure: x.unsure || 0 }; }); if (!K.rel && !K.hits.some(h => h.node)) K.hits = []; K.names = 0; K.unsure = false; };   // none on the map: no page in the middle
  function jtyped(s, my, names) { jev = jr; jstop();
    if (!s) { jset("", null); return draw(); }
    if (names) return;   // a Chinese word still being chosen: the map waits for it
    const key = jkey(s, relPick), r = JMC.get(key); if (r) { jset(s, r); return draw(); }
    const pick = norm(s) === norm(jq); if (!pick) { K.jw = true; P.set("think"); draw(); }   // only a 「換成」 (the same words): the map stays as it is, with no line, for the moment it takes
    jt = setTimeout(async () => { const a = ja = new AbortController();
      const r = await fetch("/api/home/km", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: s, map: 1, pick: relPick.split("|").filter(Boolean) }), signal: a.signal }).then(x => x.json()).catch(() => null);
      if (a !== ja) return; ja = null; if (my !== seq || !NX.atMap()) return; P.set("idle");
      if (!r || !r.intent) { jx = norm(s); K.jw = false; return typed(); }   // Jev did not answer: these words are matched by name, as without Jev
      JMC.set(key, r); if (JMC.size > 200) JMC.delete(JMC.keys().next().value); jset(s, r); draw(); }, pick ? 0 : JMW); }
  const jk = s => norm(s) && norm(s) + (vis().meet ? "|" + K.cur.path : vis().rel && K.rel ? "|" + K.rel.things.map(t => t.path).join() : "");   // 交會 also depends on the page you are on
  // which things this sentence is about, and what the pages say of them: asked on this Mac only
  let relN = 0, relPick = "", relP = null; const RC = new Map();
  async function relate(s) { if (!vis().rel) { K.rel = null; return; } const n = ++relN; if (!s) { K.rel = null; relPick = ""; return; } const key = s + "|" + relPick; let r = RC.get(key);
    if (!r) { await new Promise(x => setTimeout(x, 90)); if (n !== relN) return; r = await api("/api/home/relate?q=" + encodeURIComponent(s) + "&pick=" + encodeURIComponent(relPick)).catch(() => null); if (r) RC.set(key, r); if (n !== relN || !NX.atMap()) return; K.rel = r && r.things.length > 1 ? r : null; const k2 = jk(s); if (!jev && JC.has(k2) && NX.JEV()) jev = JC.get(k2); draw(); }
    else K.rel = r.things.length > 1 ? r : null; }
  const relate1 = p => { const had = relPick.split("|").filter(x => x && !K.rel.things.some(t => [t.path, ...t.alts.map(a => a.path)].includes(x) && [t.path, ...t.alts.map(a => a.path)].includes(p))); relPick = had.concat(p).join("|"); if (window.LXSwipe && LXSwipe.pick) LXSwipe.pick(relPick); typed(); };   // each 「換成」 is a step: 上一頁 returns to what was there before (the user, 2026-12-13)
  // walking the map with Jev connected: Jev reads the pages linked to the card and says which helps most to go on from here, given the pages walked
  // before (2026-12-13, the user); one question per page and walk, kept for the window's life, so back and forward do not ask again
  const WJ = new Map(); let wjAt = "";
  // typing (2026-12-13, the user: 照你的建議改由 Jev 排): the same question for the card's page, so its 和這個頁面有連結 are Jev's too, asked once per page
  function walkJev(c0) {
    if (!K || (!c0 && (K.home || !K.cur)) || !NX.JEV()) return null; const c = c0 || K.cur, seen = K.walked.filter(t => t !== c.title), key = c.path + "|" + seen.join("|"), had = WJ.get(key);
    if (had !== undefined) return had; if (wjAt === key) return null; wjAt = key;
    const paths = (c.n || []).filter(p => by.has(p)).slice(0, 90); if (!paths.length) { WJ.set(key, { fail: true }); return WJ.get(key); }
    const back = r => { WJ.set(key, r && r.hits && r.hits.length ? { hits: r.hits } : { fail: true }); if (wjAt === key) wjAt = ""; if (K && NX.atMap() && (c0 ? !!draft() : K.cur === c && !draft())) draw(); };   // no answer: this page goes back to the links (Lumen), as without Jev
    api("/api/home/km", { text: c.title, paths, walk: { seen } }).then(back).catch(() => back(null));
    return null; }
  async function pause(s, key, my) {
    if (my !== seq || !NX.atMap()) return;
    await relP; if (my !== seq || !NX.atMap()) return;   // the things in the sentence first, or Jev would not be asked about them
    key = jk(s); if (JC.has(key)) { jev = JC.get(key); draw(); return; } const c = new Set(K.hits.filter(h => h.node).map(h => h.path)); ((K.shown || K.cur).n || []).slice(0, 10).forEach(p => c.add(p)); for (const n of G) { if (c.size >= 28) break; c.add(n.path); }
    K.waiting = true; suggest(K.shown); P.set("think"); run++;
    const r = await api("/api/home/km", { text: s, paths: [...c].slice(0, 28), meet: (vis().meet || vis().rel) && K.meet ? { names: K.meet.names, cand: K.meet.cand, words: K.meet.words } : null }).catch(() => null); if (r && r.intent) { JC.set(key, r); asked = { s, r, of: K.cur.path }; }
    if (my !== seq || !NX.atMap()) return; K.waiting = false; P.set("idle"); jev = r && r.intent ? r : null; draw(); if (!K.hits.length) P.set("confused", 3000);
  }
  async function full() {
    // the card stays on the page it showed for the words (2026-12-12, the user: 康德 then 搜尋全部 sometimes put Global Justice in the middle,
    // as Jev's order of the results changes from one search to the next); the results stand round it
    const s = draft(), my = ++seq; if (!s) return; const stay = !core.classList.contains("home") && K.shown && by.has(K.shown.path) ? K.shown : null; clearTimeout(timer); K.loading = true; K.waiting = false; more = null; P.set("think"); suggest(K.shown);
    const r = await jevSearch("map", "/api/search?notes=1&q=" + encodeURIComponent(s) + (NX.JEV() ? "" : "&mode=bm25")).catch(() => ({ results: [], notes: [] })); if (my !== seq || !NX.atMap()) return;
    K.loading = false; P.set("idle"); const a = r.results || [], ns = r.notes || []; K.hits = (stay ? [{ path: stay.path, title: stay.title, type: stay.type, node: stay }] : []).concat(a.filter(x => !stay || x.path !== stay.path).slice(0, 10).map(x => ({ path: x.path, title: x.title, type: x.type, node: by.get(x.path) }))).concat(ns.slice(0, 3).map(x => ({ path: x.path, title: x.title, type: "raw" })));
    if (jevKeep(r)) JEV_CACHE.set(jevKey(s), r); if (r.mode === "stale") return;
    if (K.jnone && a.some(x => x.score > NO)) { K.jnone = ""; jq = s; }   // the words had no page on the map, but the search over everything found some above 0.2: they go on the map
    more = { n: a.length + ns.length, jev: r.mode === "jev", down: NX.JEV() && !jevKeep(r), r }; if (!K.hits.length) P.set("confused", 3000); draw();
  }
  function centre(p) { const n = by.get(p); if (!n) return; const was = K.cur, wasHome = K.home, typing = !!draft(), same = typing && (K.shown || K.cur).path === p; K.home = false; K.cur = n; seq++; clearTimeout(timer); more = jev = null; K.waiting = K.loading = false; sel = -1; if (srcs) srcs.on = false;
    if (was.path !== p) { used1(p); NX.Mind.add("walked", { key: p, path: p, title: n.title }); if (window.LXSwipe) LXSwipe.walk(p, true, same); K.walked = K.walked.filter(x => x !== n.title).concat(n.title).slice(-3); }
    else if ((wasHome || typing) && window.LXSwipe) LXSwipe.walk(p, true, same);   // the same page, but the screen changed (from home, or from typing): still a step
    if (input.value) { input.value = ""; relate(""); unhint(); }   // a page clicked while typing becomes the card: the words were for the step before it (its history entry keeps them)
    draw(); }
  // one click asks (2026-12-04); before, an empty box only got the question written into it
  // the green button asks about the card, always; what is typed in the box goes to the AI only with ⌘↵ (2026-12-07, the user's rule)
  let kbAsk = 0;
  // The box is emptied by a question: the map then stands on the card it showed, a page of the map (2026-12-12, the user: after
  // 問 Claude Code the map went to 「從哪裡開始？」, at once or at the next click in the box, when the words were typed on the
  // home screen). It is drawn now, not at the next redraw; it is a step of 上一頁/下一頁 after the typing step (the user, 2026-12-12).
  const leaveBox = stay => { more = jev = null; sel = -1; K.waiting = K.loading = false; relate(""); unhint();
    if (stay && stay.path && by.has(stay.path) && !K.gd) { K.home = false; K.cur = stay;
      if (window.LXSwipe) LXSwipe.walk(stay.path, true, false); } };   // a step of its own after the typing one: 上一頁 goes back to the words, then home (the user, 2026-12-12: 歷史要多一步)
  const send = t => { if (!t && K.gd && draft()) { clearTimeout(timer); seq++; const raw = input.value.trim(); input.value = ""; leaveBox(null); NX.guide.act("ask", null, raw); return draw(); }   // the guide's card: asked with the guide only, in a new conversation (guide.js)
    const d = draft(), s = t || (d && performance.now() - kbAsk < 600 ? d : L("筆記裡怎麼討論「{0}」？", (K.shown || K.cur).title)); clearTimeout(timer); seq++; NX.Mind.add("asked", { key: s, q: s }); NX.found(s).forEach(h => used1(h.p.path, 2)); input.value = ""; input.blur();
    // asked from the box or the card: the page the card shows goes along as the background, the one you see (the user, 2026-12-13,
    // replacing 2026-12-05's K.cur, the page from before typing); with nothing typed that is K.cur; one.js puts it in the box
    const bg = d && K.shown && K.shown.path && !core.classList.contains("home") ? K.shown : !K.home && K.cur && K.cur.path ? K.cur : null;
    NX.askCtx = bg ? { path: bg.path, title: bg.title, private: false } : null; leaveBox(d && K.shown); askAI(s); draw(); };
  const fill = s => { input.value = s; input.focus(); typed(); };
  function emptyTyped() { const p = document.querySelector(".km-empty .km-core p"); if (p) p.textContent = draft() ? L("知識庫還沒有頁面可以搜尋，按 {0} 問 AI。", KEY("Mod+Enter")) : T0("知識庫還沒有頁面，先用 AI 整理一篇筆記。"); }
  async function act(p, tab) {
    if (p.gd) return NX.guide.act("pass", p.gd);   // a passage of the guide opens there, as a note's name opens the note
    if (p.fn) { p.fn(); return draw(); } if (p.act === "fill") return fill(p.arg); if (p.act === "chats") { NX.chat(); return showChats(); } if (p.act === "chat") { NX.chat(); return openChat(p.arg); }
    if (p.act === "src") { const c = K.shown || K.cur; if (srcs && srcs.of === c.path) { srcs.on = !srcs.on; return draw(); } const n = await api("/api/home/node?path=" + encodeURIComponent(c.path)).catch(() => null); if (n && NX.atMap()) { srcs = { of: c.path, list: n.sources, on: true }; draw(); } return; }
    if (p.open || tab) return openNote(p.path, { newTab: tab }); centre(p.path);
  }
  // the drop-down list is only for a note or journal on the whole screen; wherever the map shows (alone or beside a tab), typing searches on the map (2026-12-08, the user)
  const rq = window.renderQuick; window.renderQuick = k => {
    if (!NX.atMap()) {
      if (!NX.home() || (NX.folders && NX.folders.ownsBox()) || !input.value.trim()) return rq(k);
      $("#quick").hidden = true; toMap = true; NX.showPlace("wiki"); let n = 0; const go = () => NX.atMap() ? typed() : ++n < 20 && setTimeout(go, 50); return go();
    }
    $("#quick").hidden = true; if (window.event && window.event.type === "focus" && input.value === lastQ && K) return; typed(); };   // the box focused again with the same words (app.js asks on focus): the map keeps what it found, 搜尋全部 too (2026-12-13, the user)
  // WebKit's empty deleteCompositionText comes just before the chosen word: not a clearing (2026-12-20, #61)
  input.addEventListener("compositionstart", () => comp = true); input.addEventListener("input", e => { if (comp && e.inputType !== "deleteCompositionText") typed(true); }); input.addEventListener("compositionend", () => { comp = false; setTimeout(typed, 0); });
  input.addEventListener("focus", () => { focusIn = true; if (NX.atMap() && !draft()) draw(); }); input.addEventListener("blur", () => setTimeout(() => { focusIn = false; if (NX.atMap() && !draft()) draw(); }, 160));
  // In the box, Enter opens no page (2026-12-08, the user's choice): it lights the page Lumen suggests, nothing more; a page opens with a
  // click. ↑↓ no longer pick pages (they move the caret). ⌘Enter asks the AI what you typed. Esc clears.
  input.addEventListener("keydown", e => {
    if (!NX.atMap() || e.isComposing || e.keyCode === 229 || comp || !K) return; const a = K.pills;   // no pages yet: ⌘Enter goes on to app.js, which asks the AI
    if (e.key === "Escape") { if (sel >= 0) { sel = -1; mark(); } else if (input.value) { input.value = ""; unhint(); typed(); } else input.blur(); }
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { if (draft()) { kbAsk = performance.now(); pressKey(core.querySelector(".km-acts .primary")); send(); } }   // nothing typed: nothing is asked
    else if (e.key === "Enter") { if (draft() && sel < 0 && a.length) { const L = a.findIndex(p => /\blead\b/.test(p.cls || "")), o = a.findIndex(p => p.path && p.path !== (K.shown || K.cur).path); sel = L >= 0 ? L : o >= 0 ? o : 0; mark(); } }
    else return; e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // ---- the screen
  NX.brain = async (box, ok) => {
    const was = document.body.classList.contains("km-at");   // the map was the screen until now (drawn again in place), not a note or another screen
    if (!G) box.innerHTML = '<p class="muted km-wait">' + T0("正在載入 Lumen…") + "</p>";
    if (exOld) { await reask(); if (!ok()) return; if (G && by) by = byOf(G); }   // the cards of pages off the map, asked again after the pages changed
    { const f = NX.lsGet("focus", null); if (f && now(f) !== f && !(by && by.has(f))) NX.lsSet("focus", now(f)); }   // a step back made under the page's old name
    // Coming back to the map after the pages changed (a note saved, a page organised) used to drop them and wait for both
    // lists again behind a spinner (80–300 ms, 2026-12-07). Now the map draws at once from what it has and reads them again
    // behind it, unless the page it should centre on is new to it: then it waits, as before.
    const want0 = NX.lsGet("focus", null), m0 = NX.Mind.last("walked"), need = want0 || (m0 && m0.path);
    let again = null;
    if (stale && G && B && by && (!need || by.has(need))) { stale = false; early = null; again = Promise.all([api("/api/home/graph"), api("/api/home/brain")]).catch(() => []); }
    else if (stale) { stale = false; G = null; NX.brainData = null; early = null; }
    const e = early || {}, from = (p, k, u) => Promise.resolve(p).then(r => r && r[k] || api(u).then(r => r[k]));   // what was asked early, else asked now
    const ch = from(e.c, "chats", "/api/chats").catch(() => chats);   // the past conversations only show when the box is clicked: never waited for
    [G, B] = await Promise.all([G || from(e.g, "nodes", "/api/home/graph"), NX.brain0()]); early = null; if (!ok()) return; track(G);
    ch.then(c => { if (Array.isArray(c)) chats = c; });
    by = byOf(G);
    // the words in the box stay when they are this screen's (back to a typing step, the box still in use, typing that brought the map);
    // words typed in a note's list do not come along (the home button empties the box; they made two extra steps back, 2026-12-09)
    const hs = history.state, mine = !!hs && hs.home && hs.q != null && hs.q === input.value.trim(), keep = mine || toMap || was ? input.value : ""; relPick = mine ? hs.pick || "" : relPick; toMap = false; things.clear(); prevAng.clear(); srcs = null; more = jev = null; sel = -1; alive = ok; jstop(); jq = ""; jr = null;
    { const f = NX.lsGet("focus", null); if (f && f !== "#home" && !by.has(f)) { await known(f); if (!ok()) return; } }   // a page the map does not hold (back to it after a reload)
    if (window.KM_H && KM_H.moved) KM_H.moved({ by }, now);   // the walk follows the pages changed while the map was away
    const m = NX.Mind.last("walked"), want = NX.lsGet("focus", null), cur = by.get(want) || by.get(now(want)) || (m && (by.get(m.path) || by.get(now(m.path)))) || G[0]; NX.lsSet("focus", null);
    if (!cur) {   // nothing organised yet: the card says so where the map would stand, and the box still asks the AI (2026-12-08, break-ui)
      K = null; stage = null; box.innerHTML = '<div class="km km-empty"><section class="km-core home"><h1>' + T0("從哪裡開始？") + '</h1><p></p><div class="km-acts"><button type="button" class="primary" data-km-add>' + T0("加入網頁或檔案") + "</button></div></section></div>";
      const add = box.querySelector("[data-km-add]"); add.addEventListener("click", () => NX.addSource && NX.addSource.open(add)); emptyTyped(); return; }
    K = { home: !by.get(want), cur, shown: cur, rel: null, pick: relate1, wj: walkJev, wjOn: () => !!NX.JEV() && !K.home && !(walkJev() || {}).fail, hits: [], pills: [], drawn: [], walked: K ? K.walked : [], box: { w: 400, h: 240 }, nodes: G, by, hash, pill, around, ring, way, measure, named: () => [...new Set(NX.found(draft()).map(h => h.p.path))].filter(p => by.has(p)), reading: () => core.matches(":hover") && performance.now() - readAt < 1500 };
    box.innerHTML = '<div class="km"><svg class="km-lines" aria-hidden="true"></svg><section class="km-core" aria-live="polite"><span class="lu-slot"></span><div class="km-t"></div><h1></h1><p></p><div class="km-acts"><button type="button" data-ph-open="">' + T0("打開這個頁面") + '</button><button type="button" class="primary" data-km="send">' + L("請 {0} 回答", NX.ain()) + '</button></div><div class="km-sug"></div></section>' + "</div>";
    stage = box.querySelector(".km"); svg = stage.querySelector("svg"); core = stage.querySelector(".km-core"); P = NX.pal(core.querySelector(".lu-slot"));
    core.addEventListener("pointermove", () => readAt = performance.now());
    stage.addEventListener("click", e => { const b = e.target.closest(".km-b"), d = e.target.closest("[data-km]");
      if (b) return act(b.parentElement._km, e.metaKey || e.ctrlKey); if (!d) return; const k = d.dataset.km;
      if (k === "send") send(); else if (k === "gopen") { if (K.gd) NX.guide.act("pass", K.gd.hits[0].id); } else if (k === "full") full(); else if (k === "list") { const r = more && more.r; window.openFind ? openFind(draft(), r) : window.ask(draft()); } else if (k === "centre") centre((K.shown || K.cur).path); else if (k === "add") fill(draft().replace(/[？?。\s]+$/, "") + d.dataset.arg);
      else if (k === "trail") send(L("「{0}」在筆記裡有什麼關係？", (K.way1 || vis().thread && K.path || K.walked).join(T0("」、「")))); });
    if (mine) history.replaceState(Object.assign({}, hs, { focus: K.home ? "#home" : cur.path }), "");   // back to a typing step: it stays one, so 下一頁 still leads on from it
    else if (window.LXSwipe) LXSwipe.walk(K.home ? null : cur.path, false);   // opened on home: back returns to home, not to the page behind it
    input.value = keep; unhint(); draw(true);
    if (again) again.then(([g, b]) => { if (!g || !ok() || !NX.atMap() || !K || stale) return; G = track(g.nodes); NX.brainData = B = b; by = byOf(G); K.nodes = G; K.by = by; follow(); });
    { const de = document.documentElement; if (de.classList.contains("lx-wait")) { de.classList.replace("lx-wait", "lx-in"); setTimeout(() => de.classList.remove("lx-in"), 900); }   // the opening (km.css), once per page load
      else stage.classList.add("km-back"); }   // back on the map from a note or another screen: the map blooms in as it does at the opening (2026-12-07)
    if (window.ResizeObserver) { let once = true; new ResizeObserver(() => { if (stage.isConnected) { size.clear(); draw(once); once = false; } }).observe(stage); }   // later sizes: everything moves there with the one spring
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { size.clear(); draw(true); }); if (draft()) typed();
  };
  // the pages changed (organised, undone, renamed, edited in another app): the map reads them again
  let stale = false; const rt0 = window.refreshTree;
  window.refreshTree = async function () {
    const first = !S.tree, r = await rt0.apply(this, arguments); if (first) return r;
    stale = true; early = null; if (extra.size) exOld = true; if (!NX.atMap()) return r;
    const [g, b] = await Promise.all([api("/api/home/graph"), api("/api/home/brain"), exOld && reask()]).catch(() => []);
    if (!g || !NX.atMap() || !K) return r;
    stale = false; G = track(g.nodes); NX.brainData = B = b; by = byOf(G); K.nodes = G; K.by = by; follow();
    return r;
  };
  // the card after the pages changed: the same page (under its new name if renamed or moved), else the first, as a page gone from the map
  function follow() { const was = K.cur.path; const at = p => by.get(p) || by.get(now(p)); K.cur = at(was) || G[0]; K.shown = at(K.shown.path) || K.cur; if (window.KM_H && KM_H.moved) KM_H.moved(K, now);
    const hs = history.state; if (K.cur && K.cur.path !== was && now(was) === K.cur.path && hs && hs.home && hs.focus === was) history.replaceState(Object.assign({}, hs, { focus: K.cur.path }), "");   // the step on screen learns the new name
    if (K.cur) draw(); }
  // The map's pages are asked for while the page is still starting: the note list (/api/tree) takes the longest and the map
  // waits for it, so with these already in, the map draws as soon as that list arrives (2026-12-06). Used once; a failed
  // one is simply asked again the usual way.
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
  let early = NX.view() === 3 ? { g: get("/api/home/graph"), b: get("/api/home/brain"), c: get("/api/chats") } : null;
  NX.brain0 = async () => { const e = early; if (e && e.b) { const b = await e.b; e.b = null; if (b && early === e && !NX.brainData) NX.brainData = b; } return NX.brainData || (NX.brainData = await api("/api/home/brain")); };
  MX.v = 0; const moveHighlight = () => {};
  const s0 = NX.sync; const at = () => { const on = !!(NX.home() && NX.view() === 3 && NX.curPlace() === "wiki"); if (document.body.classList.contains("km-at") !== on) { document.body.classList.toggle("km-at", on); if (on) moveHighlight(); else if (stage) { clearTimeout(timer); seq++; } } };
  new MutationObserver(at).observe($("#view"), { childList: true, attributes: true }); if ($("#home")) new MutationObserver(at).observe($("#home"), { childList: true, attributes: true }); new MutationObserver(at).observe(document.body, { attributes: true, attributeFilter: ["class"] }); NX.sync = () => { s0(); setTimeout(at, 0); };
  at();
  NX.kmNear = p => by && by.has(p) ? by.get(p).n : null;   // the pages a page links with, as the map knows them (app.js askIdeas)
  NX.km = () => ({ jw: !!(K && K.jw), jq, v: vis().name, core: K && K.shown && K.shown.title, cur: K && K.cur.title, hits: K ? K.hits.map(h => h.title) : [], pills: K ? K.pills.map(p => p.label) : [], sug: core && core.querySelector(".km-sug").innerText.replace(/\n+/g, " | "), run, rects: [...document.querySelectorAll(".km-n:not(.dot) > .km-b, .km-core")].filter(b => b.isConnected && b.offsetWidth && getComputedStyle(b.parentElement).visibility !== "hidden").map(b => { const r = b.getBoundingClientRect(); return [b.className === "km-core" ? "CORE" : b.textContent.slice(0, 14), r.left, r.top, r.right, r.bottom]; }) });
})();
