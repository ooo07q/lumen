// The 資料夾 panel (prototype pick "從按鈕長出來"): it grows out of the button, and folders open inside it one level at a
// time: the next level slides in from the right, going back it slides in from the left. The panel is as tall as what it
// shows. ＋ on the right adds a note or a journal entry where you are; in Lumen AI the same place runs 檢查.
(() => {
  const q = s => document.querySelector(s);
  const H = s => esc(String(s ?? ""));
  const dayOf = (p, full) => { const n = baseName(p), m = n.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (full && USE_DICT ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(LANG, { year: "numeric", month: "short", day: "numeric", weekday: "short" }) : (full ? monthLabel(+m[1], +m[2]) + " " : "") + dayLabel(+m[1], +m[2], +m[3], WEEK[new Date(+m[1], +m[2] - 1, +m[3]).getDay()])) + (n.length > 10 ? " " + n.slice(10) : "") : n; };   // full: with the month, where no month heading is above it (en, ja, ko: the language's own whole date)
  const notesN = (n, todo) => todo === 0 ? KL("{0} 篇", n) : todo === n ? KL("{0} 篇，都還沒整理", n) : KL("{0} 篇，{1} 篇還沒整理", n, todo);
  const flash = el => { if (el) pressKey(el); };   // a key press looks like a click

  // ---------- order: A–Z, Z–A, oldest or newest added (remembered; none chosen keeps the usual order) ----------
  const ORDERS = [["old", "加入時間：最舊的在前"], ["new", "加入時間：最新的在前"]];
  const order = () => { try { const o = localStorage.getItem("nx.folderSort"); return ORDERS.some(x => x[0] === o) ? o : ""; } catch (e) { return ""; } };
  function arrange(list) {   // pin: "top" / "end" stay where they are (還沒整理, 沒放進資料夾的筆記)
    const o = order(); if (!o) return list;
    const top = list.filter(x => x.pin === "top"), end = list.filter(x => x.pin === "end"), mid = list.filter(x => !x.pin);
    mid.sort((a, b) => (a.t || 0) - (b.t || 0)); if (o === "new") mid.reverse();
    return top.concat(mid, end);
  }
  const minT = fs => fs.reduce((a, f) => Math.min(a, f.b || a), Infinity) || 0;

  // ---------- what is in the folders ----------
  let M = null;
  function model() {
    if (M && M.t === S.tree) return M;
    const t = S.tree, A = (t.assets || "") + "/", R = ROOT() ? ROOT() + "/" : "";
    const journal = t.raw.filter(f => inJournal(f.path)).map(f => f.path).sort().reverse();
    const notes = t.raw.filter(f => !inJournal(f.path) && !(t.assets && f.path.startsWith(A)) && /\.md$/i.test(f.path));
    const fm = new Map(), loose = [];
    for (const f of notes) {
      const r = R && f.path.startsWith(R) ? f.path.slice(R.length) : f.path, i = r.indexOf("/");
      if (i < 0) loose.push(f); else { const k = r.slice(0, i); if (!fm.has(k)) fm.set(k, []); fm.get(k).push(f); }
    }
    const byName = (a, b) => baseName(a.path).localeCompare(baseName(b.path), undefined, { numeric: true });
    loose.sort(byName); for (const v of fm.values()) v.sort(byName);
    const assets = [...new Set(Object.values(t.images || {}))].sort((a, b) => baseName(a).localeCompare(baseName(b)));
    const types = {}; for (const p of t.pages) (types[p.type] = types[p.type] || []).push(p);
    for (const k in types) types[k].sort((a, b) => a.title.localeCompare(b.title));
    const bm = new Map(t.raw.map(f => [f.path, f.b || 0]));
    return M = { t, bm, journal, notes, folders: [...fm].sort((a, b) => b[1].length - a[1].length), loose, assets, types, R };
  }
  const leaf = (path, label, kind, flag, t) => ({ path, label, kind, flag: flag || "", t: t || 0 });
  const noteLeaf = f => leaf(f.path, baseName(f.path), T("筆記"), f.done ? "" : T("還沒整理"), f.b);
  const types = m => Object.keys(TYPE_ZH).filter(k => m.types[k]);
  function root() {
    const m = model(), todo = fs => fs.filter(f => !f.done).length;
    const months = () => { const g = new Map(); for (const p of m.journal) { const x = baseName(p).match(/^(\d{4})-(\d{2})/), k = x ? x[0] : ""; if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
      return [...g].map(([k, ps]) => ({ place: "journal", sort: 1, k: k || "~", t: Math.min(...ps.map(p => m.bm.get(p) || Infinity)) || 0, label: k ? monthLabel(+k.slice(0, 4), +k.slice(5)) : T("其他"), sub: KL("{0} 篇", ps.length), kids: () => ps.map(p => ({ ...leaf(p, dayOf(p), T("日記"), "", m.bm.get(p)), k: baseName(p) })) })); };
    // a folder shows its own folders first, then its notes: the same levels as on disk
    const fold = (dir, label, fs) => ({ place: "raw", sort: 1, t: minT(fs), dir, label, sub: notesN(fs.length, todo(fs)), kids: () => nest(fs, dir) });
    const nest = (fs, base) => { const sub = new Map(), here = [];
      for (const f of fs) { const r = f.path.slice(base.length + 1), i = r.indexOf("/"); if (i < 0) here.push(f); else { const k = r.slice(0, i); if (!sub.has(k)) sub.set(k, []); sub.get(k).push(f); } }
      return [...sub].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([k, v]) => fold(base + "/" + k, k, v)).concat(here.map(noteLeaf)); };   // (arrange() reorders them when a sort is chosen)
    const folder = ([k, fs]) => fold(m.R + k, k, fs);
    // 還沒整理: the notes still to organise, in the order Jev suggests (asked for when you open it)
    const queue = () => { const lab = u => u.decision === "unranked" ? (n._q ? T("Jev 正在排順序") : T("還沒排順序")) : QUEUE_LABEL[u.decision] || "";
      const n = { place: "raw", pin: "top", todo: true, dir: ROOT(), label: T("還沒整理"), sub: KL("{0} 篇", todo(m.notes)), kids: () => n._k || [],
        // under the sentence come the PDF lines (waiting, converting, failed, a missing scan language), only when there are some
        get note() { return T('<div class="hint">打開一篇筆記，按「整理進知識庫」；你的筆記不會被更改。</div>') + (n._q ? rankHint({ ranking: true }) : "") + (n._p ? pdfHints({ pdfs: n._p }) : ""); },
        load: async () => { const qd = await api("/api/queue"), judged = new Set(qd.units.map(u => u.unit)), un = new Set();
          n._p = qd.pdfs || null; n._q = !!qd.ranking; clearTimeout(n._t);
          if (n._q || (n._p && (n._p.converting || n._p.setup === "installing"))) n._t = setTimeout(() => { if (el && stack[stack.length - 1] === n) renew(); }, 8000);   // 8 s refresh while Jev ranks, converting or installing (the rows move into their ranked order when it ends), as long as this page is open (renew keeps the scroll and the row picked)
          for (const f of m.t.raw) if (!f.done && !closed(f.path) && !judged.has(unitOf(f.path))) un.add(unitOf(f.path));
          // PDFs not picked yet come first, ticked like the notes: only the picked ones are converted (addsrc.js todoPage)
          const pdfs = ((qd.pdfs && qd.pdfs.unpicked) || []).map(f => ({ ...leaf(f.path, baseName(f.path).replace(/\.pdf$/i, ""), T("附件"), "PDF", f.mtime), pdf: true }));
          return pdfs.concat(qd.units.concat([...un].map(unit => ({ unit, decision: "unranked" }))).map(u => { const name = notesRel(u.unit).replace(/\.md$/, "");
            return /\.md$/.test(u.unit) ? leaf(u.unit, name, T("筆記"), lab(u)) : { place: "raw", dir: u.unit, label: name, sub: lab(u), kids: () => m.t.raw.filter(f => f.path.startsWith(u.unit + "/") && !f.done).map(noteLeaf) }; })); } };
      return n; };
    const jnote = '<div class="hint">' + (JANY().length ? KL("{0} 篇日記，", m.journal.length) + JSAY() : KL("{0} 篇日記，只留在這台電腦：不提供給任何 AI，也不會整理進知識庫。", m.journal.length)) + "</div>";
    return { label: T("資料夾"), kids: () => inOrder([
      { place: "journal", sort: 1, label: T("日記"), sub: KL("{0} 篇", m.journal.length), peek: m.journal.slice(0, 2).map(p => dayOf(p, true)), note: jnote, kids: months },
      { place: "raw", sort: 1, label: T("筆記"), sub: notesN(m.notes.length, todo(m.notes)), peek: m.folders.slice(0, 3).map(x => x[0]),
        kids: () => (todo(m.notes) ? [queue()] : []).concat(m.folders.map(folder)).concat(m.loose.length ? [{ place: "raw", sort: 1, pin: "end", dir: ROOT(), label: T("沒放進資料夾的筆記"), sub: notesN(m.loose.length, todo(m.loose)), kids: () => m.loose.map(noteLeaf) }] : []) },
      { place: "assets", label: T("附件"), sub: KL("{0} 個", m.assets.length), peek: m.assets.slice(0, 3).map(p => p.split("/").pop()), kids: () => m.assets.map(p => leaf(p, p.split("/").pop(), T("附件"))) },
      { place: "wiki", sort: 1, label: T("知識庫"), sub: KL("{0} 個頁面", m.t.pages.length), peek: types(m).slice(0, 3).map(k => TYPE_ZH[k] + " " + KL("{0} 個頁面", m.types[k].length)),   // sorted like the notes (the user, 2026-12-12)
        kids: () => types(m).map(k => ({ place: "wiki", sort: 1, t: minT(m.types[k]), label: TYPE_ZH[k], sub: KL("{0} 個頁面", m.types[k].length), kids: () => m.types[k].map(p => leaf(p.path, p.title, TYPE_ZH[k], "", p.b)) })) },
    ]) };
  }
  // the four places stand in your order, the one kept for every list of them (home.js NX.railOrder)
  const inOrder = ps => { const o = NX.railOrder ? NX.railOrder() : []; return ps.slice().sort((a, b) => o.indexOf(a.place) - o.indexOf(b.place)); };
  function search(s) {   // names only: a journal entry is found by its date, never by what it says
    const m = model(), k = fold(s), has = x => fold(String(x)).includes(k), on = journalDay(s), out = [];   // a date (3/12, 3月12日, 2026-03…): that day's entries first, by file name only
    if (on) for (const p of m.journal) if (on(baseName(p))) out.push(leaf(p, dayOf(p, true), T("日記")));   // names folded as the search box folds them: 对话 finds 對話
    for (const p of m.t.pages) if (has(p.title) || (p.aliases || []).some(has)) out.push(leaf(p.path, p.title, TYPE_ZH[p.type] || T("知識庫")));
    for (const f of m.notes) if (has(baseName(f.path))) out.push(noteLeaf(f));
    if (!on) for (const p of m.journal) if (has(baseName(p)) || has(dayOf(p, true))) out.push(leaf(p, dayOf(p, true), T("日記")));
    for (const p of m.assets) if (has(p.split("/").pop())) out.push(leaf(p, p.split("/").pop(), T("附件")));
    return out;
  }

  // ---------- the panel ----------
  // Opened from the search box (O.box), the panel has no box of its own: it grows out of the search box, at the top what
  // you type there is the usual search (the panel steps aside), and inside a folder it finds names in that folder.
  let el = null, stack = [], sel = 0, rows = [], O = {};
  const inp = () => O.box || el.querySelector(".fp-f input"), page = () => el.querySelector(".fp-pg:not(.gone)");
  const typesOut = () => !!O.box && stack.length === 1;
  function show(opts) {
    if (el || !S.tree) return;
    NX.closePop && NX.closePop();
    O = opts || {};
    const b = O.box ? q("#search-form") : q("#nx-folders"), r = b.getBoundingClientRect();
    el = document.createElement("div"); el.className = "fp"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", T("資料夾"));
    el.innerHTML = '<div class="fp-h"><button type="button" class="fp-back" aria-label="' + T("回上一層") + '" hidden>‹</button><div class="fp-t"></div><span class="fp-act"></span></div>' +
      '<div class="fp-f"><input aria-label="' + T("搜尋日記、筆記、附件或頁面") + '"></div><div class="fp-vp"></div>';
    document.body.append(el);
    if (O.box) { el.querySelector(".fp-f").remove(); O.ph = O.box.placeholder; }
    const w = el.offsetWidth, left = O.box ? Math.max(12, Math.min(r.left, innerWidth - w - 12)) : Math.max(12, Math.min(r.right - w, innerWidth - w - 12));
    el.style.left = left + "px"; el.style.top = r.bottom + 8 + "px";
    el.style.transformOrigin = Math.round(O.box ? Math.min(w / 2, r.left + 40 - left) : r.left + r.width / 2 - left) + "px 0";   // grows out of the button or the search box
    stack = [root()]; draw(0);
    el.getBoundingClientRect(); el.classList.add("in"); b.setAttribute("aria-expanded", "true");
    el.querySelector(".fp-back").onclick = back;
    el.querySelector(".fp-act").onclick = act;
    if (!O.box) { inp().oninput = () => draw(0); inp().focus({ preventScroll: true }); }
  }
  function recent() {   // the last five you opened, under the four places
    let a = []; try { a = JSON.parse(localStorage.getItem("nx.recent") || "[]"); } catch (e) {}
    const t = S.tree, out = [];
    for (const p of a) { const g = t.pages.find(x => x.path === p), r = !g && t.raw.find(x => x.path === p); if (!g && !r) continue;
      out.push(g ? leaf(p, g.title, TYPE_ZH[g.type] || T("知識庫")) : inJournal(p) ? leaf(p, dayOf(p, true), T("日記")) : leaf(p, baseName(p), T("筆記"))); if (out.length === 5) break; }
    return out;
  }
  function items() {
    const cur = stack[stack.length - 1], f = inp().value.trim();
    if (!f && stack.length === 1) return recent().concat(cur.kids());   // 最近 first, then the four places
    if (!f) return sorted(cur);
    if (stack.length === 1) return search(f).slice(0, 300);
    const k = fold(f), on = journalDay(f);
    if (on && cur.place === "journal" && stack.length === 2) return model().journal.filter(p => on(baseName(p))).map(p => leaf(p, dayOf(p, true), T("日記")));   // a date in 日記 looks past the months
    return sorted(cur).filter(n => on && n.path && inJournal(n.path) ? on(baseName(n.path)) : fold(n.label).includes(k));
  }
  const sorted = cur => cur.sort ? arrange(cur.kids()) : cur.kids();
  function html(list) {
    const top = stack.length === 1 && !inp().value.trim();
    if (!list.length) return '<div class="fp-empty">' + (inp().value.trim() ? T("沒有符合的名稱。") : T("這裡還沒有東西。")) + "</div>";   // nothing typed: the place is empty, not the search
    if (top) return list.map((n, i) => n.kids ? '<button type="button" class="fp-place" data-i="' + i + '" data-place="' + n.place + '" title="' + T("拖曳可調整順序") + '"><b>' + H(n.label) + "<span>" + H(n.sub) + "</span><i>›</i></b>" + (n.peek.length ? "<em>" + H(n.peek.join(T("、"))) + "</em>" : "") + "</button>"
      : (i === 0 ? '<div class="fp-hd">' + T("最近看過") + "</div>" : "") + '<button type="button" class="fp-row" data-i="' + i + '" data-path="' + H(n.path) + '"><span class="fp-l">' + H(n.label) + '</span><span class="fp-s">' + H(n.kind) + "</span></button>").join("");
    const glob = stack.length === 1;
    return list.map((n, i) => '<button type="button" class="fp-row" data-i="' + i + '"' + (n.path ? ' data-path="' + H(n.path) + '"' : "") + '><span class="fp-l">' + H(n.label) + '</span><span class="fp-s">' +
      H(n.kids ? n.sub : glob ? n.kind + (n.flag ? T("・") + n.flag : "") : n.flag) + "</span>" + (n.kids ? '<span class="fp-c">›</span>' : "") + "</button>").join("");
  }
  // ＋ adds where you are: in 日記 today's entry; in 筆記 the 筆記 page, a fresh one to write on (2026-12-10: only 設定 ›
  // 預設頁面 led there); inside a folder of 筆記 a note in that folder; at the top it asks which
  function actFor() {
    if (S.tree.read_only) return "";
    const cur = stack[stack.length - 1];
    if (cur.place === "wiki") return "check";
    return stack.length === 1 || cur.place === "journal" || cur.place === "raw" ? "add" : "";
  }
  function act(e) {
    const cur = stack[stack.length - 1], b = e && e.currentTarget || el.querySelector(".fp-act");
    if (actFor() === "check") { hide(); startAgent("lint", {}); return; }
    const note = () => { hide(); newNote(cur.dir ?? ROOT()); }, day = () => { hide(); openToday(); };
    // 加入網頁或檔案 (addsrc.js): a third way to add, next to a note and a journal entry; it grows out of this ＋
    const r = b.getBoundingClientRect(), src = { label: T("加入網頁或檔案"), fn: () => { hide(); NX.addSource.open(r); } };
    const write = () => { hide(); const d = NX.lsGet("draft", {}); if (d.path || !(d.body || "").trim()) NX.lsSet("draft", { title: "", body: "" }); NX.showPlace("raw"); };   // text not saved yet stays on it
    if (cur.place === "journal") day();
    else if (cur.place === "raw" && stack.length === 2) write();
    else if (cur.place === "raw") showMenu(null, r.bottom + 6, [{ label: T("新增筆記"), fn: note }].concat(NX.addSource ? [src] : []), [r.right, r.bottom], false, b);
    else showMenu(null, r.bottom + 6, [{ label: T("新增筆記"), fn: note }, { label: T("新增日記"), fn: day }].concat(NX.addSource ? [src] : []), [r.right, r.bottom], false, b);
  }
  const addName = cur => cur.place === "journal" ? "新增日記" : cur.place === "raw" ? (stack.length === 2 ? "寫新的筆記" : "新增筆記") : "新增";
  function sortMenu(e) {
    const b = e.currentTarget, r = b.getBoundingClientRect(), o = order();
    showMenu(null, r.bottom + 6, ORDERS.map(([k, s]) => ({ label: (k === o ? "✓ " : T("　 ")) + T(s), fn: () => { try { localStorage.setItem("nx.folderSort", k); } catch (x) {} if (el) draw(0); } })), [r.right, r.bottom], false, b);
  }
  function draw(dir) {
    const vp = el.querySelector(".fp-vp"), cur = stack[stack.length - 1], a = actFor(), ab = el.querySelector(".fp-act");
    el.querySelector(".fp-t").textContent = cur.label; el.querySelector(".fp-back").hidden = stack.length < 2;
    const so = cur.sort && stack.length > 1 && !cur.todo && !inp().value.trim() ? '<button type="button" class="fp-sort" aria-haspopup="menu" aria-label="' + T("排序") + '" title="' + T("排序") + '"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 4h10M3 8h7M3 12h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg></button>' : "";
    ab.innerHTML = so + (a === "add" ? '<button type="button" class="fp-add" aria-label="' + T(addName(cur)) + '" title="' + T(addName(cur)) + '"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg></button>'
      : a === "check" ? '<button type="button" class="fp-chk">' + T("檢查") + "</button>" : "");
    ab.onclick = null; const sb = ab.querySelector(".fp-sort"); if (sb) sb.onclick = sortMenu; const btn = ab.querySelector(".fp-add, .fp-chk"); if (btn) btn.onclick = act;
    inp().placeholder = stack.length < 2 ? (O.box ? O.ph : T("搜尋日記、筆記、附件或頁面")) : findIn(cur.label, inp());
    rows = items(); sel = rows.length ? 0 : -1;
    const pg = document.createElement("div"); pg.className = "fp-pg";
    pg.innerHTML = (cur.note && !inp().value.trim() ? cur.note : "") + (cur.load && !cur._k ? T('<div class="hint"><span class="spin"></span> 正在讀取…</div>') : html(rows));
    pg.onclick = e => { const b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i, e.metaKey || e.ctrlKey); };
    const old = page();
    if (dir && old) {   // in: the new level comes from the right; back: from the left (the same motion mirrored)
      pg.classList.add(dir > 0 ? "r2" : "l"); vp.append(pg); pg.getBoundingClientRect(); pg.classList.remove("r2", "l");
      old.classList.add("gone", dir > 0 ? "l2" : "r"); setTimeout(() => old.remove(), 260);
    } else { if (old) old.remove(); vp.append(pg); }
    if (cur.todo && cur._k && NX.addSource && !S.tree.read_only) NX.addSource.todoPage(pg, rows, fit);   // 還沒整理: tick several (addsrc.js)
    fit(); mark(true);
  }
  function fit() {   // as tall as the level it shows, up to what fits under the button
    const vp = el.querySelector(".fp-vp"), pg = page(), room = Math.min(560, innerHeight - el.getBoundingClientRect().top - 24) - el.querySelector(".fp-h").offsetHeight - (O.box ? 0 : el.querySelector(".fp-f").offsetHeight);
    vp.style.height = Math.max(48, Math.min(room, pg.scrollHeight)) + "px";
  }
  function mark(still) { const p = page(); if (!p) return; p.querySelectorAll("[data-i]").forEach((b, i) => b.classList.toggle("on", i === sel)); const on = p.querySelector(".on"); if (on && !still) on.scrollIntoView({ block: "nearest" }); }   // still: a fresh draw (the panel is still growing to its height, so scrolling to the row would hide the lines above the list)
  function pick(i, newTab) { const n = rows[i]; if (!n) return; if (n.kids) { stack.push(n); inp().value = ""; draw(1); if (n.load && !n._l) n._l = n.load().then(k => { n._k = k; }, () => { n._k = []; }).then(() => { if (el && stack[stack.length - 1] === n) draw(0); }); } else { hide(); openNote(n.path, { newTab }); } }
  function back() { if (stack.length < 2) return; stack.pop(); inp().value = ""; draw(-1); }
  function key(e) {
    const dlg = q("#modal"); if (dlg && !dlg.hidden) return false;   // a dialog opened from the panel (刪除, 改名, 搬到) takes Esc and Enter
    if (!q("#menu").hidden || (e.metaKey || e.ctrlKey) && e.key !== "Enter") return false;
    if (O.box && document.activeElement !== O.box && !el.contains(document.activeElement)) return false;
    if (e.isComposing || e.keyCode === 229 || typesOut() && O.box.value.trim()) return false;   // at the top, typed words belong to the search
    const empty = !inp().value;
    if (e.key === "Escape") { if (!empty) { inp().value = ""; draw(0); } else hide(); }
    else if (e.key === "ArrowDown") { sel = Math.min(rows.length - 1, sel + 1); mark(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); mark(); }
    else if (e.key === "Enter" || e.key === "ArrowRight" && empty) { flash(page() && page().querySelector(".on")); pick(sel, e.key === "Enter" && (e.metaKey || e.ctrlKey)); }
    else if ((e.key === "ArrowLeft" || e.key === "Backspace") && empty && stack.length > 1) { flash(el.querySelector(".fp-back")); back(); }
    else return false;
    return true;
  }
  // the list changed (a rename, move or delete from the right-click menu, a file added, a change from elsewhere): the
  // panel stays at the level it shows and lists it anew, keeping the row picked and the scroll; a folder that is gone
  // leaves the panel at the level above it
  function renew() {
    if (!el || D) return;
    const nst = [root()];
    for (const o of stack.slice(1)) {
      const n = nst[nst.length - 1].kids().find(x => x.kids && x.place === o.place && x.label === o.label && x.dir === o.dir); if (!n) break;
      if (n.load) { n._k = o._k; n._p = o._p; n._q = o._q; n._l = n.load().then(k => { n._k = k; }, () => { n._k = n._k || []; }).then(() => { if (el && stack[stack.length - 1] === n) { const pg = page(), top = pg ? pg.scrollTop : 0, was = sel; draw(0); sel = Math.min(was, rows.length - 1); if (page()) page().scrollTop = top; mark(true); } }); }   // 還沒整理 asks again; the old list shows meanwhile
      nst.push(n);
    }
    const same = nst.length === stack.length, pg = page(), top = pg ? pg.scrollTop : 0, was = sel, on = rows[sel], k = on && (on.path || on.label);
    stack = nst; draw(0);
    if (!same) return;
    const i = k == null ? -1 : rows.findIndex(n => (n.path || n.label) === k);
    sel = i >= 0 ? i : Math.min(was, rows.length - 1); if (page()) page().scrollTop = top; mark();
  }
  const rt = window.refreshTree;
  if (typeof rt === "function") window.refreshTree = async function () { const r = await rt.apply(this, arguments); if (el) renew(); return r; };
  // files dropped on the panel (addsrc.js takes the drop): inside a folder of 筆記 they go into that folder
  const dropDir = () => { if (!el || S.tree.read_only) return null; const cur = stack[stack.length - 1]; return cur.place === "raw" && cur.dir ? cur.dir : null; };
  // 「在『名字』裡找」: the folder's name in this language's quotes; a long one ends in … inside them, so the hint fits the box (2026-12-10)
  function findIn(name, box) {
    const ch = Array.from(name), say = n => KL("在「{0}」裡搜尋", n < ch.length ? ch.slice(0, n).join("").trimEnd() + "…" : name), w = box.clientWidth - 26;
    if (w <= 0) return say(Math.min(ch.length, 24));
    const c = findIn.c || (findIn.c = document.createElement("canvas").getContext("2d")); c.font = getComputedStyle(box).font;
    let n = ch.length; while (n > 1 && c.measureText(say(n)).width > w) n--; return say(n);
  }
  function hide() { if (!el) return; const x = el; el = null; if (O.box) O.box.placeholder = O.ph; q("#nx-folders").setAttribute("aria-expanded", "false"); x.classList.remove("in"); setTimeout(() => x.remove(), 160); }
  addEventListener("keydown", e => { if (el && !(e.altKey) && key(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // ---------- the order of the four places (2026-12-09): drag one up or down (it stays under the pointer, the others make room,
  // let go and it settles into its slot), or ⌥↑ ⌥↓ on the one picked; keys and pointer move them the same way ----------
  let D = null, eat = false;
  const places = () => { const p = page(); return p ? [...p.querySelectorAll(":scope > .fp-place")] : []; };
  const atTop = () => el && stack.length === 1 && !inp().value.trim();
  function reorder(o, k) {   // saves, draws the level again and lets each place slide from where it stood
    const pg = page(), was = new Map(places().map(x => [x.dataset.place, x.getBoundingClientRect().top])), foc = document.activeElement && document.activeElement.closest && document.activeElement.closest(".fp-place");
    NX.saveRailOrder(o); rows = items(); sel = rows.findIndex(n => n.kids && n.place === k); pg.classList.add("fp-sorting"); pg.innerHTML = html(rows); mark();
    const now = places(); now.forEach(x => { const d = was.get(x.dataset.place) - x.getBoundingClientRect().top; if (Math.abs(d) > .5) { x.style.transition = "none"; x.style.transform = "translateY(" + d + "px)"; } });
    pg.getBoundingClientRect(); now.forEach(x => { x.style.transition = ""; x.style.transform = ""; }); if (foc) { const b = now.find(x => x.dataset.place === k); if (b) b.focus({ preventScroll: true }); }
    clearTimeout(pg._st); pg._st = setTimeout(() => pg.classList.remove("fp-sorting"), 260);
  }
  const slot = d => d.to > d.from ? d.T[d.to] + d.H[d.to] - d.H[d.from] - d.T[d.from] : d.T[d.to] - d.T[d.from];
  function room(d) { const s = d.H[d.from] + d.gap; d.ps.forEach((x, i) => { if (i !== d.from) x.style.transform = d.to > d.from && i > d.from && i <= d.to ? "translateY(" + -s + "px)" : d.to < d.from && i < d.from && i >= d.to ? "translateY(" + s + "px)" : ""; }); }
  addEventListener("pointerdown", e => { const b = e.button === 0 && atTop() && e.target.closest(".fp-pg:not(.gone) > .fp-place"); if (!b) return; const ps = places();
    D = { b, ps, from: ps.indexOf(b), to: ps.indexOf(b), y0: e.clientY, id: e.pointerId, on: false, T: ps.map(x => x.offsetTop), H: ps.map(x => x.offsetHeight) }; D.gap = ps.length > 1 ? D.T[1] - D.T[0] - D.H[0] : 0; }, true);
  addEventListener("pointermove", e => { const d = D; if (!d || e.pointerId !== d.id) return; let dy = e.clientY - d.y0;
    if (!d.on) { if (!(e.buttons & 1)) { D = null; return; } if (Math.abs(dy) < 5) return; d.on = true; try { d.b.setPointerCapture(d.id); } catch (x) {} page().classList.add("fp-sorting"); d.b.classList.add("fp-drag"); }
    e.preventDefault(); const n = d.ps.length - 1, lo = d.T[0] - d.T[d.from], hi = d.T[n] + d.H[n] - d.H[d.from] - d.T[d.from];   // past the ends it gives a little, then resists
    if (dy < lo) dy = lo + (dy - lo) * .2; if (dy > hi) dy = hi + (dy - hi) * .2; d.b.style.transform = "translateY(" + dy + "px)";   // 1:1 with the pointer
    const a = d.T[d.from] + dy, z = a + d.H[d.from]; let to = 0; d.T.forEach((y, i) => { const c = y + d.H[i] / 2; if (i < d.from ? a > c : i > d.from && z > c) to++; });   // past half of a neighbour: that one makes room
    if (to !== d.to) { d.to = to; room(d); } }, true);
  function drop(e, cancel) { const d = D; if (!d || (e && e.pointerId !== d.id)) return; D = null; if (!d.on) return; eat = true; setTimeout(() => { eat = false; }, 0);
    if (cancel && d.to !== d.from) { d.to = d.from; room(d); } d.b.classList.remove("fp-drag"); d.b.style.transform = d.to === d.from ? "" : "translateY(" + slot(d) + "px)";   // it settles into its slot
    setTimeout(() => { if (!el || !d.b.isConnected) return; if (d.to === d.from) { page().classList.remove("fp-sorting"); return; } const o = d.ps.map(x => x.dataset.place); o.splice(d.to, 0, o.splice(d.from, 1)[0]); reorder(o, o[d.to]); }, 210); }
  addEventListener("pointerup", e => drop(e), true); addEventListener("pointercancel", e => drop(e, true), true);
  addEventListener("click", e => { if (eat && el && el.contains(e.target)) { eat = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  addEventListener("keydown", e => {
    if (!e.altKey || e.metaKey || e.ctrlKey || !/^Arrow(Up|Down)$/.test(e.key) || !atTop() || D) return;
    if (O.box && document.activeElement !== O.box && !el.contains(document.activeElement)) return;
    const f = document.activeElement && document.activeElement.closest && document.activeElement.closest(".fp-place"), k = f ? f.dataset.place : rows[sel] && rows[sel].kids && rows[sel].place; if (!k) return;
    e.preventDefault(); e.stopImmediatePropagation(); const o = places().map(x => x.dataset.place), i = o.indexOf(k), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (i < 0 || j < 0 || j >= o.length) return; o.splice(j, 0, o.splice(i, 1)[0]); reorder(o, k); }, true);
  document.addEventListener("pointerdown", e => { if (el && !el.contains(e.target) && !e.target.closest("#nx-folders, #menu, .modal-back, .toast" + (O.box ? ", #search-form" : ""))) hide(); }, true);
  addEventListener("resize", () => { if (el) hide(); });
  // a reload opens the panel again at the level it showed (sessionStorage: only this window, so a fresh start opens without it)
  addEventListener("pagehide", () => { try { if (el && !O.box) sessionStorage.setItem("nx.folders", JSON.stringify(stack.slice(1).map(n => n.label))); else sessionStorage.removeItem("nx.folders"); } catch (e) {} });
  function reopen(labels) {
    show(); if (!el) return;
    for (const l of labels) { const n = items().find(x => x.kids && x.label === l); if (!n) break; stack.push(n);
      if (n.load && !n._l) n._l = n.load().then(k => { n._k = k; }, () => { n._k = []; }).then(() => { if (el && stack[stack.length - 1] === n) draw(0); }); }
    draw(0);
  }
  { let kept = null; try { kept = JSON.parse(sessionStorage.getItem("nx.folders")); sessionStorage.removeItem("nx.folders"); } catch (e) {}
    if (Array.isArray(kept)) { let n = 0; const go = () => { if (S.tree && NX.booted && document.body.classList.contains("nx-top-ready")) reopen(kept); else if (++n < 100) setTimeout(go, 100); }; setTimeout(go, 0); } }
  // fromBox: the panel is open from the search box; ownsBox: inside a folder, what is typed there finds names in it
  // a note dragged from the search-results tab (app.js dragNote): resting on 資料夾 opens the panel; on a folder of 筆記 it goes
  // into that folder; resting 600ms on a folder opens it, so a folder inside can be reached; the panel's own level takes it too
  const dragging = () => window.dragNote && window.dragNote();
  let rest = null; const unrest = () => { clearTimeout(rest && rest.t); rest = null; };
  const dirOfRow = b => { const n = b && rows[+b.dataset.i]; return n && n.kids && n.place === "raw" && !n.todo ? (n.dir || ROOT()) : null; };
  document.addEventListener("dragover", e => {
    if (!dragging() || S.tree.read_only) return;
    const fb = e.target.closest && e.target.closest("#nx-folders");
    if (fb) { e.preventDefault(); if (!el && (!rest || rest.k !== "btn")) { unrest(); rest = { k: "btn", t: setTimeout(() => { if (dragging()) show(); }, 450) }; } return; }
    if (!el || !el.contains(e.target)) { if (rest && rest.k !== "btn") unrest(); return; }
    const b = e.target.closest(".fp-row[data-i], .fp-place[data-i]"), d = dirOfRow(b) || (!b && dropDir());
    document.querySelectorAll(".drop-target").forEach(x => x.classList.remove("drop-target"));
    if (!d) { unrest(); return; }
    e.preventDefault(); e.dataTransfer.dropEffect = "move"; (b || page() || el).classList.add("drop-target");
    if (b && (!rest || rest.b !== b)) { unrest(); const i = +b.dataset.i; rest = { b, t: setTimeout(() => { if (dragging() && el) { sel = i; pick(i); } }, 600) }; }
  });
  document.addEventListener("drop", e => {
    const p = dragging(); if (!p || !el || !el.contains(e.target)) return;
    const b = e.target.closest(".fp-row[data-i], .fp-place[data-i]"), d = dirOfRow(b) || (!b && dropDir()); unrest();
    document.querySelectorAll(".drop-target").forEach(x => x.classList.remove("drop-target"));
    if (!d) return; e.preventDefault(); e.stopPropagation(); moveFile(p, d);
  }, true);
  document.addEventListener("dragend", unrest);
  NX.folders = { show, hide, toggle: o => el ? hide() : show(o), isOpen: () => !!el, fromBox: () => !!(el && O.box), ownsBox: () => !!(el && O.box && !typesOut()), filter: () => draw(0), depth: () => stack.length, dropDir, renew };
})();
