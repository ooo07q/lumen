"use strict";
// Lumen's page: the notes tree, note tabs and editor, search, the AI chat and settings. Talks to server.py.
// md.js (loaded first) renders Markdown and reads window.TREE.

const $ = (s, el = document) => el.querySelector(s);
const TYPE_ZH = { concept: T("概念"), entity: T("人物・實體"), source: T("來源"), analysis: T("分析"), overview: T("總覽") };
const TYPE_ORDER = ["concept", "entity", "source", "analysis", "overview"];
const QUEUE_LABEL = { "ingest": T("建議整理"), "continue a work": T("接著整理同一本書"), "check": T("其他筆記"),
  "duplicate?": T("可能和別的筆記重複"), "reconvert": T("轉檔不完整，要重新轉檔"), "skip (no content)": T("沒有內容") };
// Jev in plain words: the people using Lumen may never have heard of it, nor of probabilities
const REL_WORD = [T("和知識庫現有的主題都無關，整理它等於開一個新主題"), T("只順帶提到知識庫裡有的內容"),
  T("和知識庫裡的主題相同，能補上新的論點、例子或資料"), T("是原著或重要研究，知識庫好幾個頁面都在討論")];
// what Jev suggests, said as the suggestion itself, never as a score (the user, 2026-12-12: 不要寫分數直接寫具體的建議內容)
function jevSays(t) {
  const rel = t.relevance != null ? REL_WORD[t.relevance] : "";
  if (t.decision === "ingest" && rel) return KL("Jev 建議整理：{0}。", esc(rel));
  if (t.decision === "continue a work") return T("Jev 建議接著整理：同一本書已經開始整理。");
  if (t.decision === "check") return rel ? esc(rel) + T("。") : "";   // Jev between 0.2 and 0.8: no suggestion and no words of doubt
  return KL("Jev：{0}。", esc(QUEUE_LABEL[t.decision] || t.decision));
}
function triageExplain() { return ""; }   // how much a note holds is not said (the user, 2026-12-12)
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const S = {
  tree: null, rawRoot: null, sideTab: store.get("side-tab", "raw"), rawMode: store.get("raw-mode", "tree"), results: null,
  locked: new Set(store.get("locked-notes", [])),   // notes locked to reading; every other editable note opens ready to type in
  open: new Set(store.get("open-folders", [])), queueOpen: new Set(),
  kbType: store.get("kb-type", "concept"), pdfTidy: store.get("pdf-tidy", true),
  tabs: [], active: -1, checking: new Set(), checkFail: new Map(), panelFor: null, sigs: null,
};
window.TREE = { names: {}, images: {} };

async function api(path, body) {
  let r; try { r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}); }
  catch (e) { if (e && e.name === "AbortError") throw e; const x = new Error(T("連接不上 Lumen，確認它還開著再試一次。")); x.offline = true; throw x; }   // the browser's own words ("Failed to fetch") are English: say it in the interface's (break-ui)
  const j = await r.json().catch(() => ({ error: "bad response" }));
  if (r.status === 401 && j.nokey) showStart("nokey");
  else if (r.status === 409 && j.novault) showStart();
  if (!r.ok) { const e = new Error(TS(j.error) || r.status); e.data = j; throw e; }
  return j;
}

let toastTimer;
function toast(msg, action) {   // action: {label, fn}, or a list of them (buttons side by side)
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  for (const a of [].concat(action || [])) {
    const b = document.createElement("button"); b.textContent = a.label;
    b.onclick = () => { t.hidden = true; a.fn(); };
    t.append(" ", b);
  }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), action ? 8000 : 3500);
}

// a small dialog in place of confirm(): resolves true on OK. With a text field the field takes the keyboard, its name
// picked (data-sel: how much of it, e.g. a file's name without its extension); closed, the focus goes back where it was
// (opened from a menu: to the button that opened the menu). keys(e): a key the dialog's own content takes first (true: taken)
function dialog(title, html, ok = T("確定"), danger = false, keys = null) {
  const was = document.activeElement, fromMenu = !was || was === document.body || $("#menu").contains(was);
  const back = fromMenu ? (MENU.src && MENU.src.isConnected && $("#menu").contains(was) ? MENU.src : null) : was;
  return new Promise(res => {
    $("#modal-title").textContent = title; $("#modal-body").innerHTML = html;
    const okb = $("#modal-ok"); okb.textContent = ok; okb.classList.toggle("danger", danger); $("#modal-cancel").hidden = false; $("#modal-body").onchange = null;
    $("#modal").hidden = false;
    const fld = $("#modal-body").querySelector('input:not([type]), input[type=text], textarea');
    if (fld) { fld.focus(); const n = fld.dataset.sel != null ? +fld.dataset.sel : fld.value.length; fld.setSelectionRange(0, n); }
    else okb.focus();
    const done = v => { $("#modal").hidden = true; document.removeEventListener("keydown", key, true); if (back && back.isConnected && back.getClientRects().length) back.focus({ preventScroll: true }); res(v); };
    const key = e => { if (e.isComposing || e.keyCode === 229) return;   // Enter that ends a typed word (IME) is not OK
      if (keys && keys(e)) return;
      if (e.key === "Escape") { e.preventDefault(); done(false); } else if (e.key === "Enter") { e.preventDefault(); if (!okb.disabled) done(true); } };   // a disabled OK (nothing chosen yet) takes no Enter either
    document.addEventListener("keydown", key, true);
    okb.onclick = () => done(true); $("#modal-cancel").onclick = () => done(false);
    $("#modal").onclick = e => { if (e.target.id === "modal") done(false); };
  });
}

// How Lumen looks, per browser: theme, text size, reading width, the help lines, the right column's sections.
// side: the 旁註 beside notes, journals and Lumen pages, one switch (2026-12-12, the user; it was 6 section switches and 這頁的摘要)
const VIEW_DEF = { theme: "auto", size: "m", width: "m", pal: "default", help: true, side: true, bigAsk: true };   // bigAsk: a web page that makes a very big note asks first (addsrc.js)
const VIEW = Object.assign({}, VIEW_DEF, store.get("view", {}));
// the old section switches are not carried over (the user, 2026-12-12): everyone starts from the one switch, on
if ("hide" in VIEW || "summaries" in VIEW) { delete VIEW.hide; delete VIEW.summaries; store.set("view", VIEW); }
function applyView() {
  const r = document.documentElement;
  r.classList.add("no-trans");                     // a theme switch is instant: no colour fades on every button
  VIEW.theme === "auto" ? r.removeAttribute("data-theme") : r.setAttribute("data-theme", VIEW.theme);
  void getComputedStyle(r).color; setTimeout(() => r.classList.remove("no-trans"), 0);
  if (window.LumenThemes) LumenThemes.set(VIEW.pal);
  r.dataset.size = VIEW.size; r.dataset.width = VIEW.width;
  r.classList.toggle("no-help", !VIEW.help); r.classList.toggle("no-side", !VIEW.side);   // no-side: assist.js takes the 旁註 away at once
}
applyView();
const PAGES = [[3, T("知識庫")], [2, T("筆記")], [1, T("日記")]], startPage = () => { const n = NX.lsGet("start", 3); return n === 1 || n === 2 ? n : 3; };   // where Lumen opens
const vsw = (k, label, on) => '<label class="vsw"><span>' + label + '</span><input type="checkbox" role="switch" data-k="' + esc(k) + '"' + (on ? " checked" : "") + "><i></i></label>";
const GENERAL = { en: "General", ja: "一般", ko: "일반" }[LANG.slice(0, 2)] || "一般";   // T("一般") is already the thinking level
const THEME = { en: "Theme", ja: "テーマ", ko: "테마" }[LANG.slice(0, 2)] || toHans("主題");   // T("主題") is already "topic"
// 「主題」 (2026-12-07): one row shows the theme in use; the 24 others fold under it and open on a press
const palDots = v => { const p = LumenThemes.list.find(x => x.id === v); return p ? p.sw.map(c => '<i style="background:' + c + '"></i>').join("") : '<i class="pd-def"></i>'; };
const palName = v => { const p = LumenThemes.list.find(x => x.id === v); return p ? T(p.n) : T("預設"); };
const palHtml = () => {
  const cur = LumenThemes.get(), one = (v, name) => '<label><input type="radio" name="v-pal" data-v="pal" value="' + esc(v) + '"' + (cur === v ? " checked" : "") + '><b class="pdots">' + palDots(v) + "</b><span>" + esc(name) + "</span></label>";
  return "<h4>" + THEME + '</h4><div class="vpal-w"><button type="button" class="vpal-cur" aria-expanded="false" aria-controls="vpal"><b class="pdots">' + palDots(cur) + "</b><span>" + esc(palName(cur)) + '</span><i class="vpal-chev" aria-hidden="true"></i></button>' +
    '<div class="vpal-fold"><div><div class="vpal" id="vpal" role="radiogroup" aria-label="' + THEME + '">' + one("default", T("預設")) + LumenThemes.list.map(p => one(p.id, T(p.n))).join("") + "</div></div></div></div>";
};
function showViewSettings() {
  const seg = (k, label, list, cur) => "<h4>" + label + '</h4><div class="vseg" role="radiogroup" aria-label="' + label + '" style="--n:' + list.length + '">' + list.map(([v, l]) => '<label><input type="radio" name="v-' + k + '" data-v="' + k + '" value="' + v + '"' + (String(cur) === String(v) ? " checked" : "") + "><span>" + l + "</span></label>").join("") + "<i></i></div>";
  const html = '<div class="vset">' +
    seg("theme", T("外觀"), [["auto", T("跟隨系統")], ["light", T("淺色")], ["dark", T("深色")]], VIEW.theme) +
    palHtml() +
    seg("size", T("內文字級"), [["s", T("小")], ["m", T("中")], ["l", T("大")]], VIEW.size) +
    seg("width", T("內文寬度"), [["s", T("窄")], ["m", T("中")], ["l", T("寬")]], VIEW.width) +
    seg("start", T("預設頁面"), PAGES, startPage()) +
    "<h4>" + T("旁註顯示") + '</h4><div class="vsws one">' + vsw("side", T("在文字旁列出相關的頁面和筆記"), VIEW.side) + "</div>" +
    privHtml(S.tree.private || [], true) +
    "<h4>" + T("說明文字") + '</h4><div class="vsws one">' + vsw("help", T("顯示功能說明"), VIEW.help) + "</div>" +
    "<h4>" + T("加入網頁或檔案") + '</h4><div class="vsws one">' + vsw("bigAsk", T("網頁轉成的筆記太大時先問"), VIEW.bigAsk) + "</div></div>";
  const out = dialog(GENERAL, html, T("完成"));
  $("#modal-cancel").hidden = true;
  $("#modal-body").onchange = e => {
    const i = e.target, v = i.dataset.v, k = i.dataset.k || "";
    if (k.startsWith("ai:")) { privSet({ [k.slice(3)]: i.checked }).catch(() => { i.checked = !i.checked; }); return; }
    if (v === "start") { NX.lsSet("start", +i.value); return; }
    if (v === "pal") { const c = $("#modal-body .vpal-cur"); if (c) { c.querySelector(".pdots").innerHTML = palDots(i.value); c.querySelector("span").textContent = palName(i.value); } }
    if (v) VIEW[v] = i.value;
    else if (k === "help" || k === "side" || k === "bigAsk") VIEW[k] = i.checked;
    else return;
    store.set("view", VIEW); applyView();
  };
  $("#modal-body").onclick = e => { const b = e.target.closest("[data-priv-add]"); if (b) privAdd(b);
    const f = e.target.closest(".vpal-cur"); if (f) { const open = f.getAttribute("aria-expanded") !== "true"; f.setAttribute("aria-expanded", open); f.parentElement.classList.toggle("open", open); } };
  return out;
}
// ---- folders no AI sees: what Lumen found by itself, and what the user adds
const privName = x => x.path === "#notes" ? KL("檔名或標籤像日記的單篇筆記（{0} 篇）", x.n) : x.path.replace(/^raw\//, ""), privWhy = x => x.path === "#notes" ? T("例如：") + x.names.join(T("、")) : x.why === "name" ? T("名稱像日記") : x.why === "dates" ? KL("{0} 篇，檔名多半是日期", x.n) : "";
const privRow = x => vsw("ai:" + x.path, esc(privName(x)) + (privWhy(x) ? "<small>" + esc(privWhy(x)) + "</small>" : ""), x.on);
const privHtml = (rows, add) => '<div class="vpriv"><h4>' + T("不提供給 AI 的資料夾") + '</h4><div class="vsws one">' + rows.map(privRow).join("") + "</div>" + (add && !S.tree.read_only ? '<button type="button" class="ghost" data-priv-add>' + T("＋ 加入資料夾") + "</button>" : "") + "</div>";
async function privSet(set) {
  try { S.tree.private = (await api("/api/private", { set })).private; await refreshTree(); }
  catch (e) { toast(T("修改失敗：") + e.message); throw e; }
}
function privAdd(b) {
  const have = new Set(S.tree.private.map(x => x.path)), dirs = new Set(), r = b.getBoundingClientRect(), root = S.tree.notes_root;
  for (const f of S.tree.raw) for (let d = f.path.split("/").slice(0, -1); d.length; d.pop()) { const p = d.join("/"); if (p !== root && p !== S.tree.journal && !inJournal(p) && !have.has(p) && !p.startsWith(S.tree.assets + "/") && p !== S.tree.assets) dirs.add(p); }
  const list = [...dirs].sort((a, c) => a.localeCompare(c)).map(p => ({ label: p.replace(/^raw\//, ""), fn: () => privSet({ [p]: true }).then(() => { const o = $("#modal-body .vpriv"); if (o) o.outerHTML = privHtml(S.tree.private, true); }).catch(() => {}) }));
  showMenu(r.left, r.bottom + 4, list.length ? list : [{ label: T("沒有別的資料夾"), fn: () => {} }], [r.left, r.top], false, b);
  if (list.length) menuFind(list.map(x => x.label));
}
// a search field at the top of a menu of folders (2026-12-12, the user: 「這個點開加入一個 Lumen 搜尋功能」): the rows that match stay,
// by the same keys as 移動到 (pinyin, zhuyin), Enter takes the first, ↓ goes into the list, the first Esc empties the field
function menuFind(labels) {
  const m = $("#menu"), ks = labels.map(folderKeys), bs = [...m.querySelectorAll("button[data-i]")];
  const f = document.createElement("input"); f.type = "search"; f.className = "m-find"; f.placeholder = T("搜尋資料夾"); f.setAttribute("aria-label", T("搜尋資料夾"));
  const none = document.createElement("div"); none.className = "m-none muted"; none.textContent = T("沒有符合的資料夾"); none.hidden = true;
  m.prepend(f, none);
  f.addEventListener("input", () => { const q = fold(findNorm(f.value)); let n = 0; bs.forEach((b, i) => { const on = !q || folderHit(ks[+b.dataset.i], q); b.hidden = !on; n += on; }); none.hidden = n > 0; });
  f.addEventListener("keydown", e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") { e.preventDefault(); const b = bs.find(x => !x.hidden); if (b) b.click(); }
  });
  f.focus({ preventScroll: true });
}
// Opening a vault for the first time: what Lumen closed by itself is said, and the user decides. Until then it stays closed.
let privAsked = "";
async function privAsk() {
  const ask = (S.tree.private || []).filter(x => x.ask); if (!ask.length || privAsked === S.tree.vault_path || !$("#modal").hidden || document.hidden) return; privAsked = S.tree.vault_path;
  const pr = dialog(T("這些看起來是日記"), '<div class="vset"><p class="muted">' + T("這些筆記先不提供給任何 AI。之後也可以到「設定」的「一般」更改。") + '</p><div class="vsws one">' + ask.map(privRow).join("") + "</div></div>", T("儲存設定"));
  $("#modal-cancel").hidden = true; const on = Object.fromEntries(ask.map(x => [x.path, x.on]));
  $("#modal-body").onchange = e => { const k = e.target.dataset.k || ""; if (k.startsWith("ai:")) on[k.slice(3)] = e.target.checked; };
  if (await pr) privSet(on).catch(() => { privAsked = ""; });
}

const jevUsable = () => S.tree && S.tree.jev;   // Jev runs whenever it is connected; there is no on/off switch (2026-12-08, the user)
const baseName = p => p.split("/").pop().replace(/\.md$/, "");
const tab = () => S.tabs[S.active];

// ============================================================ left column
// Four sections: 日記 (the journal folder), 筆記 (the rest of the human's notes, by folder or as the to-do
// queue), 附件 (the attachment folder), 知識庫 (wiki/, by type). Search results get a fifth tab when used.
// The notes are raw/ in a vault laid out that way (S.tree.notes_root = "raw"), else the whole vault except
// wiki/ (notes_root = "").

const SKIP_DECISIONS = new Set(["reconvert", "skip (no content)"]);
const inJournal = p => S.tree && p.startsWith(S.tree.journal + "/");
// Not for any AI: the journal, the folders closed to it, and notes that read like a journal (the server decides; this is for what the page offers).
// A note the list doesn't have yet (just made): by its folder, then by its name.
function closed(p) {
  if (!S.tree || !p || inJournal(p)) return !!p;
  if (!closed.of || closed.at !== S.tree) { closed.at = S.tree; closed.of = new Map(S.tree.raw.map(f => [f.path, !!f.p])); closed.dir = new Map((S.tree.private || []).map(x => [x.path, x.on])); const d = S.tree.diary; closed.rx = d ? [new RegExp(d.word), new RegExp(d.day)] : []; }
  if (closed.of.has(p)) return closed.of.get(p);
  for (let d = p.split("/").slice(0, -1); d.length; d.pop()) if (closed.dir.has(d.join("/"))) return closed.dir.get(d.join("/"));
  return closed.dir.get("#notes") !== false && /\.md$/i.test(p) && mine(p) && closedName(baseName(p));
}
const closedName = n => { closed("x"); return (closed.rx || []).some(r => r.test(n.toLowerCase().replace(/_/g, " ")) || r.test(n.toLowerCase())); };
const ROOT = () => (S.tree && S.tree.notes_root) || "";
const joinPath = (a, b) => a ? a + "/" + b : b;
const notesRel = p => ROOT() && p.startsWith(ROOT() + "/") ? p.slice(ROOT().length + 1) : p;    // path inside the notes
function fileFolder(d) {   // a folder as the folder panel names it: 附件 / sub for the attachments (the server's attachment folders), else inside the notes
  const r = [S.tree.assets, (ROOT() ? ROOT() + "/" : "") + "assets"].filter(Boolean).sort((a, b) => b.length - a.length).find(x => d === x || d.startsWith(x + "/"));
  if (r) return [T("附件")].concat(d.slice(r.length + 1).split("/").filter(Boolean)).join(" / ");
  return !d || d === ROOT() ? T("筆記最上層") : notesRel(d).split("/").join(" / ");
}
const unitOf = p => { const r = notesRel(p).split("/"); return r.length === 1 ? p : joinPath(ROOT(), r[0]); };

function buildRawTree(files) {
  const root = { dirs: {}, files: [], total: 0, todo: 0 };
  for (const f of files) {
    if (inJournal(f.path)) continue;                       // the journal has its own section
    const parts = notesRel(f.path).split("/");
    let node = root;
    node.total++; if (!f.done) node.todo++;
    for (const d of parts.slice(0, -1)) {
      node = node.dirs[d] = node.dirs[d] || { dirs: {}, files: [], total: 0, todo: 0 };
      node.total++; if (!f.done) node.todo++;
    }
    node.files.push(f);
  }
  return root;
}

const TRASH_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
// the human's files (movable, deletable): not wiki/ (the AI's), the tools, templates or hidden folders
const mine = p => ROOT() ? p.startsWith(ROOT() + "/") : !/^(wiki|tools|templates)\//.test(p) && !/(^|\/)\./.test(p);
const thisOne = p => T(inJournal(p) ? "這篇日記" : !/\.md$/i.test(p) ? "這個檔案" : mine(p) ? "這篇筆記" : "這個頁面");   // names what a sentence is about (2026-12-12, the user: no vague 這篇)
const nf = n => Number(n).toLocaleString(document.documentElement.lang || undefined);   // 1,209
function rowFile(path, label, extra = "", pre = "", bare = false) {
  const t = tab();
  const on = t && (t.path === path);
  const own = !bare && mine(path) && !S.tree.read_only, drag = mine(path) && !S.tree.read_only;   // bare (the search-results tab): no trash, but a note still drags into a folder (2026-12-12)
  return '<div class="row' + (on ? " active" : "") + '" data-path="' + esc(path) + '" title="' + esc(label) + '"' + (drag ? ' draggable="true"' : "") + '><span class="caret">' + pre + '</span><span class="name">' + esc(label) + "</span>" + extra +
    (own ? '<button class="row-del" data-del="' + esc(path) + T('" title="移到垃圾桶">') + TRASH_SVG + "</button>" : "") + "</div>";
}
// Long lists (a 1,200-chapter folder): rows are built in chunks of VCHUNK, and only chunks within VMARGIN px of
// the view are in the page; the rest are empty boxes of the same height, so the scrollbar is right. Rows are 28px.
const VCHUNK = 15, VMARGIN = 1000, VROW = 28;
let vChunks = [];                                   // chunk html, by data-chunk; reset by each renderTree
function rowsHtml(rows) {
  if (rows.length <= VCHUNK * 2) return rows.join("");
  let html = "";
  for (let i = 0; i < rows.length; i += VCHUNK) {
    const part = rows.slice(i, i + VCHUNK);
    html += '<div class="vchunk" data-chunk="' + vChunks.length + '" style="height:' + part.length * VROW + 'px"></div>';
    vChunks.push(part.join(""));
  }
  return html;
}
function vShow(c, on) {
  if (on === !!c.dataset.on) return;
  if (on) { c.innerHTML = vChunks[+c.dataset.chunk] || ""; c.style.height = ""; c.dataset.on = "1"; return; }
  if (dragPath || c.contains(document.activeElement)) return;      // a row being dragged or focused stays
  c.style.height = c.offsetHeight + "px"; c.innerHTML = ""; delete c.dataset.on;
}
const vIO = new IntersectionObserver(es => es.forEach(e => vShow(e.target, e.isIntersecting)), { root: $("#tree"), rootMargin: VMARGIN + "px 0px" });
function vObserve() {                               // after the tree is rebuilt: fill what's in view now (no blank frame), then watch
  const t = $("#tree"), cs = t.querySelectorAll(".vchunk");
  vIO.disconnect();
  if (!cs.length) return;
  const top = t.getBoundingClientRect().top;
  const near = [...cs].filter(c => { const r = c.getBoundingClientRect(); return r.bottom > top - VMARGIN && r.top < top + t.clientHeight + VMARGIN; });
  near.forEach(c => vShow(c, true));
  cs.forEach(c => vIO.observe(c));
}
// The one to-do marker, used everywhere a raw note is listed: orange = waiting to be organised,
// grey = Jev found nothing to organise (empty or broken conversion).
function ingestLabel(path) {
  const f = (S.tree.raw || []).find(x => x.path === path);
  return f && f.parts && f.parts[0] > 0 && f.parts[0] < f.parts[1]
    ? T("接著整理下一部分（已整理 ") + f.parts[0] + "/" + f.parts[1] + T("）") : T("整理進知識庫");
}
function dot(f) {
  if (f.done) return "";
  if (f.parts && f.parts[0] > 0)                  // a long note organised a part at a time, not finished yet
    return T('<span class="count" title="長篇一次整理一部分：已整理 ') + f.parts[0] + " / " + f.parts[1] + T(' 部分"><span class="new"></span>') + f.parts[0] + "/" + f.parts[1] + "</span>";
  const skip = SKIP_DECISIONS.has(f.d);
  return '<span class="new' + (skip ? " skip" : "") + '" title="' + (skip ? T("不用整理：") + esc(QUEUE_LABEL[f.d]) : T("還沒整理") + (f.d && f.d !== "check" ? T("：Jev 建議「") + esc(QUEUE_LABEL[f.d] || f.d) + T("」") : "")) + '"></span>';
}

function renderRawNode(node, prefix, filter) {
  let html = "";
  for (const d of Object.keys(node.dirs).sort((a, b) => a.localeCompare(b))) {
    const key = joinPath(prefix, d), child = node.dirs[d];
    const inner = filter ? renderRawNode(child, key, filter) : "";
    if (filter && !inner && !d.toLowerCase().includes(filter)) continue;
    const open = S.open.has(key) || (filter && inner);
    html += '<div class="folder"><div class="row" data-folder="' + esc(key) + '" title="' + esc(d) + '"><span class="caret">' + (open ? "▾" : "▸") + '</span><span class="name">' + esc(d) +
      '</span><span class="count" title="' + (child.todo ? KL("{0} 篇還沒整理，共 {1} 篇", child.todo, child.total) : KL("共 {0} 篇", child.total)) + '">' + (child.todo ? '<span class="new"></span>' + nf(child.todo) + " / " : "") + nf(child.total) + "</span></div>" +
      (open ? '<div class="kids">' + (inner || renderRawNode(child, key, "")) + "</div>" : "") + "</div>";
  }
  const rows = [];
  for (const f of node.files) {
    const name = baseName(f.path);
    if (filter && !name.toLowerCase().includes(filter)) continue;
    rows.push(rowFile(f.path, name, dot(f)));
  }
  return html + rowsHtml(rows);
}

// Same buttons as before: change only which is on and the counts, so the button just tapped stays and shows its press
function patchButtons(el, html) {
  const t = document.createElement("div"); t.innerHTML = html;
  const a = el.querySelectorAll("button"), b = t.querySelectorAll("button"), key = x => x.dataset.mode || x.dataset.type;
  if (!a.length || a.length !== b.length || [...a].some((x, i) => key(x) !== key(b[i]))) { el.innerHTML = html; return; }
  a.forEach((x, i) => { x.classList.toggle("on", b[i].classList.contains("on")); if (x.innerHTML !== b[i].innerHTML) x.innerHTML = b[i].innerHTML; });
}
function renderSub() {
  const el = $("#sub");
  if (S.sideTab === "wiki") {
    const counts = {};
    for (const p of S.tree.pages) counts[p.type] = (counts[p.type] || 0) + 1;
    patchButtons(el, TYPE_ORDER.filter(t => counts[t]).map(t =>
      '<button data-type="' + t + '" class="' + (S.kbType === t ? "on" : "") + '">' + TYPE_ZH[t] + ' <span>' + counts[t] + "</span></button>").join("") +
      '<button data-type="all" class="' + (S.kbType === "all" ? "on" : "") + T('">全部</button>'));
  } else if (S.sideTab === "raw") {
    const todo = S.tree.raw.filter(f => !f.done && !closed(f.path) && !SKIP_DECISIONS.has(f.d)).length;
    patchButtons(el, '<div class="seg"><button data-mode="tree" class="' + (S.rawMode === "tree" ? "on" : "") + T('">資料夾</button>') +
      '<button data-mode="todo" class="' + (S.rawMode === "todo" ? "on" : "") + T('"><span class="new"></span>還沒整理 <span>') + nf(todo) + "</span></button></div>");
  } else { el.hidden = true; return; }
  el.hidden = false;
}

function renderTree() {
  const el = $("#tree"), filter = $("#filter").value.trim().toLowerCase();
  vChunks = [];
  railSync();
  $("#filter").placeholder = { journal: T("篩選日期"), raw: T("篩選筆記"), assets: T("篩選附件"), wiki: T("篩選名稱"), results: T("篩選") }[S.sideTab];
  if (!S.tree) { $("#sub").innerHTML = ""; el.innerHTML = '<p class="muted pad"><span class="spin"></span></p>'; return; }   // list not loaded yet: refreshTree draws it
  renderSub();
  if (S.sideTab === "journal") renderJournal(el, filter);
  else if (S.sideTab === "raw" && S.rawMode === "todo") renderQueue(el, filter);
  else if (S.sideTab === "raw") {
    const notes = S.tree.raw.filter(f => !inJournal(f.path));
    el.innerHTML = '<div class="hint">' + KL('{0} 篇筆記，{1} 篇已整理進知識庫。<span class="new"></span> 還沒整理。', nf(notes.length), nf(notes.filter(f => f.done).length)) + "</div>" + renderRawNode(S.rawRoot, ROOT(), filter);
  } else if (S.sideTab === "assets") renderAssets(el, filter);
  else if (S.sideTab === "wiki") {
    const types = S.kbType === "all" ? TYPE_ORDER : [S.kbType];
    let html = "";
    for (const t of types) {
      const ps = S.tree.pages.filter(p => p.type === t && (!filter || p.title.toLowerCase().includes(filter)));
      if (!ps.length) continue;
      if (types.length > 1) html += '<div class="group sticky">' + TYPE_ZH[t] + " · " + ps.length + "</div>";
      html += rowsHtml(ps.map(p => rowFile(p.path, p.title)));
    }
    el.innerHTML = html || T('<div class="hint">沒有符合的頁面。</div>');
  } else if (S.sideTab === "results") renderResults(el, filter);
  vObserve();
}

// Search results (Enter in the search box): knowledge-base pages (Jev ranks them by meaning, else keywords),
// then your own notes and journal by keywords in their text (searched on this Mac only).
function renderResults(el, filter) {
  const r = S.results;
  if (!r) { el.innerHTML = '<div class="hint">' + esc(T("在上方搜尋框輸入後按 Enter。")) + "</div>"; return; }
  if (r.loading) { el.innerHTML = '<div class="hint"><span class="spin"></span> ' + esc(r.jev ? T("Jev 正在搜尋相關的頁面…") : T("正在搜尋…")) + "</div>"; return; }
  el.innerHTML = resultsHtml(r, filter);
}
// the two groups of a search, for the left column and for the results' own tab (tab: every row in the page, no trash button)
function resultsHtml(r, filter, tabbed) {
  const pick = xs => (xs || []).filter(x => x.path && !x.missing && (!filter || x.title.toLowerCase().includes(filter)));
  // with Jev the pages are Jev's alone, best first: none at 0.2 or below, faint below 0.8; the pages found by keywords are left out (2026-12-13, the user)
  const pages = pick(r.mode === "jev" ? (r.results || []).filter(x => !x.bm25 && !(x.score <= .2)) : r.results), notes = pick(r.notes), rows = tabbed ? a => a.join("") : rowsHtml, row = (p, t, x) => rowFile(p, t, x, "", tabbed);
  let html = r.error ? '<div class="hint">' + esc(T("Jev 沒有回應，Lumen 改用關鍵字搜尋。")) + "</div>" : "";
  if (pages.length) html += '<div class="group sticky">' + esc(T("知識庫")) + " · " + nf(pages.length) + '<span class="r-how">' + esc(r.mode === "jev" ? T("依語意") : T("依關鍵字")) + "</span></div>" +
    rows(pages.map(x => { const h = row(x.path, x.title, '<span class="r-kind">' + esc(TYPE_ZH[x.type] || "") + "</span>"); return r.mode === "jev" && x.score < .8 ? h.replace('<div class="row', '<div class="row unsure' + (jevTier(x.score) === 2 ? " unsure2" : "")) : h; }));
  if (notes.length) html += '<div class="group sticky">' + esc(T("你的筆記")) + " · " + nf(notes.length) + '<span class="r-how">' + esc(T("內文含關鍵字")) + "</span></div>" +
    rows(notes.map(x => row(x.path, x.title, inJournal(x.path) ? '<span class="r-kind">' + esc(T("日記")) + "</span>" : "")));
  if (!pages.length && !notes.length) html += '<div class="hint">' + esc(filter ? T("沒有符合篩選的結果。") : T("「{q}」沒有找到。換個說法，或按 {key} 問 AI。").replace("{q}", r.q).replace("{key}", KEY("Mod+Enter"))) + "</div>";
  return html;
}

// ---------- 日記

const WEEK = [T("日"), T("一"), T("二"), T("三"), T("四"), T("五"), T("六")];
function renderJournal(el, filter) {
  const js = S.tree.raw.filter(f => inJournal(f.path)).map(f => ({ ...f, name: baseName(f.path) }))
    .filter(f => !filter || f.name.toLowerCase().includes(filter)).sort((a, b) => b.name.localeCompare(a.name));
  let html = '<div class="hint help">' + (JANY().length ? KL("{0} 篇日記，", js.length) + JSAY() : KL("{0} 篇日記，只留在這台電腦：不提供給任何 AI，也不會整理進知識庫。", js.length)) + "</div>";
  if (!js.length) html += T('<div class="hint">現在還沒有日記。可以按上面的「＋ 今天」開始寫。</div>');
  let month = null;
  for (const f of js) {
    const m = f.name.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const mk = m ? monthLabel(+m[1], +m[2]) : T("其他");
    if (mk !== month) { html += '<div class="group">' + mk + "</div>"; month = mk; }
    const label = m ? dayLabel(+m[1], +m[2], +m[3], WEEK[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]) : f.name;
    html += rowFile(f.path, label + (m && f.name.length > 10 ? " " + f.name.slice(10) : ""));
  }
  el.innerHTML = html;
}

// ---------- 筆記 › 待整理 (triage order; the same notes the orange dots mark)

// 「Jev 正在替新筆記排順序…」 with its spinner, while Jev ranks new notes (資料夾 › 筆記 › 還沒整理, folders.js)
const rankHint = q => q.ranking ? T('<div class="hint"><span class="spin"></span> Jev 正在替新筆記排順序…</div>') : "";
// The PDF lines under 「打開一篇筆記…」 on 資料夾 › 筆記 › 還沒整理 (folders.js): waiting, converting, failed, and the missing
// scan-language hints (server.py api_queue, ticket #18). q is /api/queue's answer; "" when there is nothing to say.
function pdfHints(q) {
  const ocrMissing = (q.pdfs && q.pdfs.ocr_missing) || [];
  const P = q.pdfs || {}, need = P.tool ? 0 : (P.unpicked || []).length || P.waiting;   // without the converter: the PDFs not picked yet (else the picked ones)
  return (P.waiting || need ? '<div class="hint">' + (P.converting ? KL('<span class="spin"></span> 正在把 {0} 個 PDF 轉成筆記…', P.waiting)
      : P.setup === "installing" ? T('<span class="spin"></span> 正在下載轉檔工具…')
      : !P.tool ? KL("有 {0} 個 PDF 要先轉成筆記，第一次會先下載轉檔工具。", need) +
        (P.error ? T('<br><span class="cn-err">上次安裝失敗：') + esc(P.error) + "</span>" : "")
      : KL("有 {0} 個 PDF 等著轉成筆記。", P.waiting)) + "</div>" : "") +
    (q.pdfs && q.pdfs.failed.length ? T('<div class="hint">轉不出文字的 PDF：') + q.pdfs.failed.map(f => esc(baseName(f))).join(T("、")) +
      "</div>" : "") +
    // a scan that failed for lack of a Windows text-recognition language (server.py api_queue, ticket #18), or a
    // computer that can't read scans at all
    (ocrMissing.includes("zh-Hant") ? '<div class="hint">' + esc(T("無法讀取的掃描 PDF 如果是中文，請先在 Windows 設定加上「中文（繁體，台灣）」語言。")) + "</div>" : "") +
    (ocrMissing.includes("en") ? '<div class="hint">' + esc(T("無法讀取的掃描 PDF 如果是英文，請先在 Windows 設定加上「English (United States)」語言。")) + "</div>" : "") +
    (q.pdfs && q.pdfs.no_ocr && !ocrMissing.length ? '<div class="hint">' + esc(T("這台電腦讀不出掃描 PDF 裡的文字。")) + "</div>" : "");
}
let queueData = null;
async function renderQueue(el, filter) {
  if (!queueData) {
    el.innerHTML = T('<div class="hint"><span class="spin"></span> 正在讀取…</div>');
    try { queueData = await api("/api/queue"); } catch (e) { el.innerHTML = '<div class="hint">' + esc(e.message) + "</div>"; return; }
    if (S.sideTab !== "raw" || S.rawMode !== "todo") return;
  }
  const q = queueData, judged = new Set(q.units.map(u => u.unit));
  // notes and books waiting that triage hasn't ranked yet
  const unranked = new Map();
  for (const f of S.tree.raw) {
    if (f.done || closed(f.path)) continue;
    const unit = unitOf(f.path);
    if (!judged.has(unit)) unranked.set(unit, (unranked.get(unit) || 0) + 1);
  }
  const units = [...q.units, ...[...unranked].map(([unit, files]) => ({ unit, files, decision: "unranked" }))];
  let html = T('<div class="hint">打開一篇筆記，按「整理進知識庫」；你的筆記不會被更改。</div>') +
    rankHint(q) + pdfHints(q);
  if (q.ranking || (q.pdfs && (q.pdfs.converting || q.pdfs.setup === "installing"))) setTimeout(() => { if (S.sideTab === "raw" && S.rawMode === "todo") { queueData = null; renderTree(); } }, 8000);
  let last = null;
  for (const u of units.filter(u => !filter || u.unit.toLowerCase().includes(filter))) {
    if (u.decision !== last) { html += '<div class="group">' + esc(u.decision === "unranked" ? (q.ranking ? T("Jev 正在排順序") : !S.tree.jev ? T("還沒排順序，連接 Jev 後會自動排") : T("還沒排順序")) : QUEUE_LABEL[u.decision] || u.decision) + "</div>"; last = u.decision; }
    const name = notesRel(u.unit).replace(/\.md$/, "");
    const pr = "";   // no score on the list: the order says it, and the note says why (the user, 2026-12-12)
    if (/\.md$/.test(u.unit)) { html += rowFile(u.unit, name, u.parts ? '<span class="count">' + T("已整理 ") + u.parts[0] + "/" + u.parts[1] + "</span>" : ""); continue; }
    const open = S.queueOpen.has(u.unit);
    html += '<div class="folder"><div class="row" data-queue-folder="' + esc(u.unit) + '"><span class="caret">' + (open ? "▾" : "▸") + '</span><span class="name">' + esc(name) +
      '</span><span class="count">' + KL("{0} 篇筆記", u.files) + (pr ? " · " + pr : "") + "</span></div>";
    if (open) html += '<div class="kids">' + rowsHtml(S.tree.raw.filter(f => f.path.startsWith(u.unit + "/")).map(f => rowFile(f.path, f.path.slice(u.unit.length + 1).replace(/\.md$/, ""), dot(f)))) + "</div>";
    html += "</div>";
  }
  el.innerHTML = html; vObserve();
}

// ---------- 附件

let assetsData = null;
const FILE_KIND = [[/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i, T("圖片"), "🖼"], [/\.pdf$/i, "PDF", "📄"], [/\.(mp3|m4a|wav|ogg)$/i, T("音訊"), "🎵"],
  [/\.(mp4|mov|webm)$/i, T("影片"), "🎬"], [/\.html?$/i, T("網頁"), "🌐"], [/\.(txt|csv|tsv|json|js|css|py|xml|ya?ml|tex|bib|log)$/i, T("文字"), "📃"]];
const fileKind = p => (FILE_KIND.find(([rx]) => rx.test(p)) || [null, T("檔案"), "📎"]).slice(1);
const fmtSize = n => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB";

let assetsP = null;   // one request at a time: a file page and its panel ask together
async function loadAssets(force) {
  if (!assetsData || force) assetsData = await (assetsP || (assetsP = api("/api/attachments").finally(() => { assetsP = null; })));
  return assetsData;
}

async function renderAssets(el, filter) {
  if (!assetsData) {
    el.innerHTML = T('<div class="hint"><span class="spin"></span> 正在讀取…</div>');
    try { await loadAssets(); } catch (e) { el.innerHTML = '<div class="hint">' + esc(e.message) + "</div>"; return; }
    if (S.sideTab !== "assets") return;
  }
  const fs = assetsData.files.filter(f => !filter || f.path.toLowerCase().includes(filter));
  let html = '<div class="hint">' + KL("{0} 個附件；把檔案拖進筆記或貼上，就會儲存成附件並加上連結。", assetsData.files.length) + "</div>";
  if (!assetsData.files.length) html += T('<div class="hint">還沒有附件。') + (S.tree.vault ? "" : "") + "</div>";
  let folder = null;
  for (const f of fs) {
    const inside = f.path.startsWith(assetsData.dir + "/");     // or next to a note
    const sub = inside ? f.path.slice(assetsData.dir.length + 1).split("/").slice(0, -1).join(" / ")
      : T("筆記資料夾裡：") + (dirOf(notesRel(f.path)).split("/").join(" / ") || T("最上層"));
    if (sub !== folder) {
      if (sub || folder !== null) html += '<div class="group" data-dir="' + esc(inside ? assetsData.dir + (sub ? "/" + sub.split(" / ").join("/") : "") : dirOf(f.path)) + '">' + esc(sub || T("（最上層）")) + "</div>";
      folder = sub;
    }
    const [, icon] = fileKind(f.path);
    html += rowFile(f.path, f.path.split("/").pop(), '<span class="count">' + (f.used_by.length ? "" : T('<span class="unused">沒有筆記用到</span> ')) + fmtSize(f.size) + "</span>", icon);
  }
  el.innerHTML = html;
}

$("#tree").addEventListener("click", e => {
  const del = e.target.closest("[data-del]");
  if (del) { e.stopPropagation(); deleteFile(del.dataset.del); return; }
  const row = e.target.closest(".row");
  if (!row) return;
  if (row.dataset.folder) {
    const k = row.dataset.folder;
    S.open.has(k) ? S.open.delete(k) : S.open.add(k);
    store.set("open-folders", [...S.open]); renderTree(); return;
  }
  if (row.dataset.queueFolder) {
    const k = row.dataset.queueFolder;
    S.queueOpen.has(k) ? S.queueOpen.delete(k) : S.queueOpen.add(k);
    renderTree(); return;
  }
  if (row.dataset.path) openAny(row.dataset.path, { newTab: e.metaKey || e.ctrlKey });
});
$("#tree").addEventListener("auxclick", e => {
  const row = e.target.closest(".row[data-path]");
  if (row && e.button === 1) { e.preventDefault(); openAny(row.dataset.path, { newTab: true, background: true }); }
});
function setSideTab(name) {                                   // the left column's place: journal, notes, attachments, knowledge base
  S.sideTab = name; if (name !== "results") store.set("side-tab", name);
  $("#filter").value = ""; renderTree(); $("#tree").scrollTop = 0;
}
$("#sub").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.type) { S.kbType = b.dataset.type; store.set("kb-type", S.kbType); }
  if (b.dataset.mode) { S.rawMode = b.dataset.mode; store.set("raw-mode", S.rawMode); }
  renderTree(); $("#tree").scrollTop = 0;
});
let filterTimer;
$("#filter").addEventListener("input", () => { clearTimeout(filterTimer); filterTimer = setTimeout(renderTree, 150); });

async function openToday() {
  try {
    const r = await api("/api/journal", {});
    await refreshTree();
    S.sideTab = "journal"; store.set("side-tab", "journal"); renderTree();
    await openNote(r.path, { edit: true });
    toast(r.created ? T("建立了今天的日記。") : T("打開今天的日記。"));
  } catch (e) { toast(T("建立日記失敗：") + e.message); }
}

// ---------- moving, importing and deleting files (raw/ only; wiki pages belong to the AI)

const sectionRoot = () => ({ journal: S.tree.journal, assets: S.tree.assets }[S.sideTab] ?? ROOT());
const dirOf = p => p.split("/").slice(0, -1).join("/");
function dropDir(target) {
  const f = target.closest("[data-folder]"); if (f) return f.dataset.folder;
  const d = target.closest("[data-dir]"); if (d) return d.dataset.dir;
  const r = target.closest(".row[data-path]"); if (r && mine(r.dataset.path)) return dirOf(r.dataset.path);
  return sectionRoot();
}
const tree = $("#tree");
let dragPath = null;
tree.addEventListener("dragstart", e => {
  const r = e.target.closest(".row[data-path][draggable]");
  if (!r) return;
  dragPath = r.dataset.path;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("application/x-vault-path", dragPath);
  e.dataTransfer.setData("text/plain", "[[" + baseName(dragPath) + "]]");   // dropped into the editor: a link
});
tree.addEventListener("dragend", () => { dragPath = null; clearDrop(); });
// a note in the search-results tab drags the same way: onto 資料夾 (it opens) and a folder there (folders.js), or into a note as a link
$("#view").addEventListener("dragstart", e => {
  const r = e.target.closest(".fr-list .row[data-path][draggable]"); if (!r) return;
  dragPath = r.dataset.path; r.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("application/x-vault-path", dragPath);
  e.dataTransfer.setData("text/plain", "[[" + baseName(dragPath) + "]]");
});
$("#view").addEventListener("dragend", e => { const r = e.target.closest && e.target.closest(".row"); if (r) r.classList.remove("dragging"); dragPath = null; clearDrop(); });
window.dragNote = () => dragPath;
const clearDrop = () => document.querySelectorAll(".drop-target").forEach(x => x.classList.remove("drop-target"));
tree.addEventListener("dragover", e => {
  const files = [...e.dataTransfer.types].includes("Files");
  if ((!dragPath && !files) || S.sideTab === "wiki" || S.sideTab === "results" || S.tree.read_only) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = dragPath ? "move" : "copy";
  clearDrop();
  (e.target.closest("[data-folder]") || e.target.closest("[data-dir]") || tree).classList.add("drop-target");
});
tree.addEventListener("dragleave", e => { if (e.target === tree) clearDrop(); });
tree.addEventListener("drop", async e => {
  if (S.sideTab === "wiki" || S.sideTab === "results") return;
  e.preventDefault(); clearDrop();
  const dir = dropDir(e.target);
  if (dragPath) { const p = dragPath; dragPath = null; return moveFile(p, dir); }
  const files = [...e.dataTransfer.files];
  if (files.length) importFiles(files, dir);
});

// 「搬到哪裡？」 (2026-12-10, the user: option 2 on the decide page): the keyboard starts in a small field above the folders. Typing
// filters them, anywhere in the name, or by pinyin initials from each level on (課程/哲學: "kczx", "zx"); 注音 and 拼音 typing land as
// characters and match as such; typed text matches as search does (fold: 哲學 finds 哲学, 軟體 finds 软件). ↑↓ and Home／End move
// the chosen row, Enter moves, Esc empties the field first, then closes.
// No table to ship: a character's initial is where it falls among the first characters of each initial in the browser's own
// pinyin order (Intl.Collator); a character with several readings counts one (行: x). Each listed character is the first of its
// initial in that order (扨 sorts as rèn and 它 after 他, so 软 was s and 他 was s; fixed 2026-12-11).
const PY = (() => { try { const c = new Intl.Collator("zh-Hans-CN-u-co-pinyin"); return c.compare("八", "阿") > 0 && c.compare("妈", "八") > 0 ? c : null; } catch (e) { return null; } })();
const PYB = "吖丷嚓咑妸发旮哈丌咔垃呣拏喔妑七呥仨他屲夕丫帀", PYL = "abcdefghjklmnopqrstwxyz";
const findNorm = s => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const pyInitial = ch => { if (!PY || !/\p{Script=Han}/u.test(ch)) return ch; let k = -1; for (let i = 0; i < PYB.length && PY.compare(ch, PYB[i]) >= 0; i++) k = i; return k < 0 ? ch : PYL[k]; };
function folderKeys(label) {
  const segs = label.split("/").map(x => [...findNorm(x)].map(pyInitial).join(""));
  return { text: fold(findNorm(label)), py: segs.map((_, i) => segs.slice(i).join("")) };
}
const folderHit = (k, q) => k.text.includes(q) || (/^[a-z]+$/.test(q) && k.py.some(p => p.startsWith(q)));
// the folder chosen, or null; dirs: the folders listed, here: where the note is now, label(d): a folder's name in the list
async function pickFolder(dirs, here, label) {
  const ks = dirs.map(d => folderKeys(label(d)));
  let view = dirs.map((_, i) => i), sel = Math.max(0, dirs.indexOf(here)), find, list, none;
  const okb = $("#modal-ok");
  const pick = i => {
    const os = list.querySelectorAll(".mv-opt");
    if (!os.length) { sel = 0; find.removeAttribute("aria-activedescendant"); return; }
    sel = Math.max(0, Math.min(os.length - 1, i));
    os.forEach((o, k) => o.setAttribute("aria-selected", String(k === sel)));
    find.setAttribute("aria-activedescendant", os[sel].id); os[sel].scrollIntoView({ block: "nearest" });
  };
  const draw = () => {
    const q = fold(findNorm(find.value)), was = view[sel];
    view = dirs.map((_, i) => i).filter(i => !q || folderHit(ks[i], q));
    list.innerHTML = view.map((i, k) => '<div class="mv-opt" role="option" id="mv-' + i + '" data-k="' + k + '"><span class="mv-lab">' + esc(label(dirs[i])) + "</span>" +
      (dirs[i] === here ? '<span class="mv-here">' + T("目前位置") + "</span>" : "") + "</div>").join("");
    none.hidden = view.length > 0; list.hidden = !view.length; okb.disabled = !view.length;
    pick(q ? 0 : Math.max(0, view.indexOf(was)));   // typing: the first match; emptied: the row that was chosen
  };
  const keys = e => {
    if (e.key === "Escape" && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ""; draw(); find.focus(); return true; }   // the first Esc empties the field
    if (document.activeElement !== find) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); pick(sel + (e.key === "ArrowDown" ? 1 : -1)); return true; }
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); pick(e.key === "Home" ? 0 : view.length - 1); return true; }
    return false;
  };
  const shown = dialog(T("移動到哪裡？"), '<div class="mv-pick"><input type="text" class="mv-find" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="mv-list" aria-label="' +
    T("搜尋資料夾") + '" placeholder="' + T("搜尋資料夾") + '" autocomplete="off" spellcheck="false"><div class="mv-list" id="mv-list" role="listbox" aria-label="' + T("資料夾") + '"></div>' +
    '<p class="mv-none" role="status" hidden>' + T("沒有符合的資料夾") + "</p></div>", T("移動"), false, keys);
  const body = $("#modal-body");
  find = body.querySelector(".mv-find"); list = body.querySelector(".mv-list"); none = body.querySelector(".mv-none");
  find.addEventListener("input", e => { if (!e.isComposing) draw(); });   // while 注音 or 拼音 composes, the list waits for the characters
  find.addEventListener("compositionend", draw);
  list.addEventListener("mousedown", e => { if (e.target.closest(".mv-opt")) e.preventDefault(); });   // the field keeps the keyboard
  list.addEventListener("click", e => { const o = e.target.closest(".mv-opt"); if (o) pick(+o.dataset.k); });
  list.addEventListener("dblclick", e => { if (e.target.closest(".mv-opt")) okb.click(); });
  draw();
  const yes = await shown, to = yes && view.length ? dirs[view[sel]] : null;
  okb.disabled = false;
  return to;
}

async function moveFile(path, dir) {
  if (dirOf(path) === dir) return;
  const f = S.tree.raw.find(x => x.path === path);
  if (f && f.done && !(await dialog(T("移動已整理的筆記？"), T("<p>移動後，這篇筆記會先顯示成「還沒整理」，等 AI 下次整理時記錄新位置。</p>"), T("移動")))) return;
  const release = holdSaves(path);
  try {
    const r = await api("/api/move", { path, dir });
    if (MOVING) MOVING.to = r.path;
    let kept = null;
    for (const t of S.tabs) if (t.path === path) {
      t.path = r.path;
      if (!t.note) continue;
      t.note = Object.assign({}, t.note, { path: r.path });          // the note shows its new folder, as after a rename
      if (t === tab() && t.editing && $("#editor")) kept = t;        // the editor stays, with what was typed meanwhile (keepEditing)
      else if (!t.dirty) reloadTab(t);
      else if (tab() === t) renderView();                            // unsaved words stay (t.editText)
    }
    if (kept) await keepEditing(kept, true);
    release();
    lockMoved(path, r.path);
    if (tab() && tab().path === r.path) history.replaceState(Object.assign({}, history.state, { path: r.path }), "", "#" + encodeURIComponent(r.path));
    if (NX.renamePath) NX.renamePath(path, r.path);
    if (dir && dir !== ROOT() && S.sideTab === "raw") S.open.add(dir);
    await refreshTree();
    toast(T("移動到 ") + (notesRel(dir) && dir !== ROOT() ? notesRel(dir) + "/" : T("筆記最上層")), { label: T("復原"), fn: () => moveFile(r.path, dirOf(path)) });
  } catch (e) { toast(T("移動失敗：") + e.message); }
  finally { release(); }
}

async function importFiles(files, dir) {
  let notes = 0, atts = 0, last = null; const needPdf = []; let toolOk = false;
  for (const f of files) {
    if (f.size > 200 * 1048576) { toast(T("「") + f.name + T("」超過 200 MB")); continue; }
    try {
      const r = await api("/api/import", { name: f.name, dir, data: await fileToBase64(f) });
      r.note ? notes++ : atts++; last = r.path;
      if (typeof r.pdf_tool === "boolean") { needPdf.push(r.path); toolOk = r.pdf_tool; }   // a PDF: always asked (nothing converts unless picked)
    } catch (e) { toast(T("「") + f.name + T("」匯入失敗：") + e.message); }
  }
  if (!last) return;
  await refreshTree();
  toast(notes && atts ? KL("匯入 {0} 篇筆記、{1} 個附件。", notes, atts) : notes ? KL("匯入 {0} 篇筆記。", notes) : KL("匯入 {0} 個附件。", atts));
  if (files.length === 1) openNote(last);
  if (needPdf.length) offerPdfSetup(needPdf, toolOk);
}

// A PDF needs converting into a note before it can be searched or organised; the first time, Lumen asks once and then
// downloads the converter itself (the user never has to know its name).
async function offerPdfSetup(files, tool) {   // files: the PDFs just added; only those are converted. tool: the converter is already installed (no download sentence)
  if (!files || !files.length) return;
  if (!(await dialog(T("把 PDF 轉成筆記？"), T(tool ? "<p>轉成筆記後就能搜尋和整理。</p>" : "<p>轉成筆記後就能搜尋和整理，第一次會先下載轉檔工具。</p>"), T("轉成筆記")))) return;
  await setupPdf(files);
}
async function setupPdf(files) {   // files: the PDFs the user picked (rel paths); nothing converts unless picked
  try { await api("/api/pdf/setup", { files }); toast(T("正在準備轉檔，完成後 PDF 會出現在筆記裡。")); queueData = null; renderTree(); if (window.NX && NX.folders && NX.folders.renew) NX.folders.renew(); }
  catch (e) { toast(T("開始轉檔失敗：") + e.message); }
}

async function deleteFile(path) {
  if (!mine(path)) { toast(T("知識庫的頁面由 AI 維護，不能在這裡刪除。")); return; }
  let warn = [];
  try { warn = (await api("/api/delete", { path, dry: true })).warnings; } catch (e) {}
  const name = path.split("/").pop();
  let body = T("<p>會移到垃圾桶，之後可以復原。</p>");
  if (warn.includes("processed")) body += T(/\.html?$/i.test(path) ? "<p>AI 已經把這個網頁整理進知識庫。刪除後，整理好的頁面會留著，但頁面上這個網頁的來源連結會打不開。</p>" : /\.pdf$/i.test(path) ? "<p>AI 已經把這個 PDF 整理進知識庫。刪除後，整理好的頁面會留著，但頁面上這個 PDF 的來源連結會打不開。</p>" : "<p>AI 已經把這篇筆記整理進知識庫。刪除後，整理好的頁面會留著，但頁面上這篇筆記的來源連結會打不開。</p>");
  const used = warn.find(w => w.startsWith("used:"));
  if (used) body += KL("<p>有 {0} 篇筆記連結到這個附件。刪除後，這些筆記裡會顯示找不到檔案。</p>", used.slice(5));
  const t = S.tabs.find(x => x.path === path);
  if (t && t.dirty) body += KL("<p>{0}還有沒儲存的修改，會一起刪除。</p>", thisOne(path));
  if (!(await dialog(T("刪除「") + name + T("」？"), body, T("刪除"), true))) return;
  try {
    const r = await api("/api/delete", { path });
    for (let i = S.tabs.length - 1; i >= 0; i--) if (S.tabs[i].path === path) { S.tabs[i].dirty = false; await closeTab(i); }
    recentRenamed(path, null);         // and it leaves 最近
    closedForget(c => c.p === path);   // deleted: ⌘Z won't open it again, not even after 復原 brings it back (2026-12-09, the user)
    await refreshTree();
    toast(T("已刪除「") + name + T("」。"), { label: T("復原"), fn: async () => {
      try { await api("/api/restore", { trash: r.trash, path: r.path }); await refreshTree(); toast(T("已復原。")); }
      catch (e) { toast(T("復原失敗：") + e.message); }
    } });
  } catch (e) { toast(T("刪除失敗：") + e.message); }
}

// the panel of 加入網頁或檔案 (addsrc.js) shows how it goes: the line, the count, 停止, and the question when the note
// will be too big; it also says why when it fails
const CONVERTING = new Set();   // pages being turned into notes: their 轉成筆記 stays off until it ends or is stopped, even when the view is drawn again (2026-12-10 QA: a second press stopped the first run)
async function htmlToNote(path, btn) {
  if (CONVERTING.has(path)) return;
  CONVERTING.add(path);
  if (btn) { btn.disabled = true; btn.textContent = T("轉換中…"); }
  let r = null;
  try { r = await NX.addSource.convertPage(path, btn); }
  finally { CONVERTING.delete(path); }
  if (!r) { const b = tab() && tab().path === path && $('#view [data-act="html2note"]'); if (b) { b.disabled = false; b.textContent = T("轉成筆記"); } return; }
  try {
    await refreshTree(); await loadAssets(true);
    if (tab() && tab().path === path) renderView();
    await openNote(r.path, { newTab: true });
    toast(r.existing ? T("這個網頁之前已經轉成筆記了，打開那篇筆記。") : T("轉成筆記了，在筆記最上層。可以拖到別的資料夾。"));
  } catch (e) { toast(e.message); }
}

// right-click menu on files and tabs
function showMenu(x, y, items, from, instant, src) {    // from: the trigger point it grows out of (default x, y); instant: a right-click menu, no entry motion
  const m = $("#menu");
  m.classList.toggle("instant", !!instant);
  const one = (it, i) => '<button data-i="' + i + '"' + (it.danger ? ' class="danger"' : "") + ">" + esc(it.label) + "</button>";
  // a row that can leave the menu (it.x: a recent vault, 2026-12-10): a × at its end, seen on hover and on the keyboard's focus
  m.innerHTML = items.map((it, i) => !it ? "<hr>" : it.x ? '<div class="mrow">' + one(it, i) + '<button type="button" class="mx" data-x="' + i + '" tabindex="-1" aria-label="' + esc(it.xLabel || T("從清單移除（資料夾不動）")) + '" title="' + esc(it.xLabel || T("從清單移除（資料夾不動）")) + '">' + X_ICON + "</button></div>" : one(it, i)).join("");
  m.hidden = false;
  m.querySelectorAll("button[data-i]").forEach(b => { if (b.scrollWidth > b.clientWidth) b.title = items[+b.dataset.i].label.replace(/^[✓\s　]+/, ""); });   // cut short (…): the whole label on hover
  const r = { width: m.offsetWidth, height: m.offsetHeight };   // its real size (the entry animation starts it scaled)
  if (x == null) x = from[0] - r.width;                           // x null: right edge lines up with the trigger
  const left = Math.max(8, Math.min(x, innerWidth - r.width - 8)), top = Math.min(y, innerHeight - r.height - 8);
  m.style.left = left + "px"; m.style.top = top + "px";
  const [fx, fy] = from || [x, y], clamp = (v, hi) => Math.max(0, Math.min(hi, v));
  m.style.transformOrigin = clamp(fx - left, r.width) + "px " + clamp(fy - top, r.height) + "px";   // grows out of its trigger
  m.onclick = e => { const x = e.target.closest("[data-x]"); if (x) return menuDrop(x.closest(".mrow"), items[+x.dataset.x]);
    const b = e.target.closest("button"); if (b) { m.hidden = true; items[+b.dataset.i].fn(); } };
  const ev = window.event, tg = ev && ev.target && ev.target.closest ? ev.target : null;
  MENU.src = src || (!instant && tg ? tg.closest("button, [data-act], .icon-btn") : null);   // the button that opened it: pressing it again closes the menu
  MENU.skip = null;
  if (!instant) { const f = m.querySelector("button"); if (f) f.focus({ preventScroll: true }); }   // the keyboard goes on inside the menu (↑ ↓, Enter, Esc)
}
const MENU = { src: null, skip: null };
const X_ICON = '<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>';
// a row taken out of the open menu: it goes as a menu comes (150ms, opacity and .97, --ease-out, its height closing with
// it) and the menu stays open; the keyboard moves to the row now in its place, else the one before
function menuDrop(row, it) {
  if (!row || row.classList.contains("out")) return;
  const m = $("#menu"), kb = row.contains(document.activeElement), rows = [...m.querySelectorAll(":scope > button[data-i], :scope > .mrow:not(.out) > button[data-i]")], mine = row.querySelector("button[data-i]"), i = rows.indexOf(mine);
  row.style.height = row.offsetHeight + "px"; void row.offsetHeight; row.classList.add("out");
  setTimeout(() => row.remove(), 150);
  if (kb) { const n = rows[i + 1] || rows[i - 1]; if (n) n.focus({ preventScroll: true }); }
  it.x();
}
// a recent vault off the list (the folder stays), from the menu of 「Lumen」; 復原 puts it back where it stood
async function forgetVault(x) {
  let r; try { r = await api("/api/vault/forget", { path: x.path }); } catch (e) { toast(e.message); return; }
  if (!r.was) return;
  toast(KL("已從清單移除「{0}」。", x.name), { label: T("復原"), fn: async () => {
    try { await api("/api/vault/forget", { restore: r.was, at: r.at }); toast(T("已復原。")); } catch (e) { toast(T("復原失敗：") + e.message); } } });
}
// the dialogs (2026-12-09): the top one keeps the keyboard. Esc closes it wherever the focus is; Tab and ⇧Tab go round inside it
function modalTop() {
  if (!$("#modal").hidden) return $("#modal");
  const c = $("#connect"); if (c && !c.hidden) return c;
  return $("#start").hidden ? null : $("#start");
}
// the keyboard ring follows the last way the focus moved (2026-12-10): a press hides it; Tab, the arrows, Home, End and Page keys show it.
// So a menu opened with the mouse and shut with Esc leaves no ring on its button; one opened from the keyboard does (style.css .by-mouse).
// Before the menu and dialog keys below, which stop the event.
addEventListener("pointerdown", () => document.documentElement.classList.add("by-mouse"), true);
addEventListener("keydown", e => { if (/^(Tab|Arrow|Home$|End$|Page)/.test(e.key)) document.documentElement.classList.remove("by-mouse"); }, true);
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
addEventListener("keydown", e => {
  const top = modalTop(); if (!top || e.isComposing || e.keyCode === 229 || !$("#menu").hidden) return;
  if (e.key === "Escape" && top !== $("#modal")) {           // #modal: dialog() closes it itself
    if (top.id === "connect") { e.preventDefault(); e.stopImmediatePropagation(); closeConnect(); }
    else if (startState && startState.v.current) { e.preventDefault(); e.stopImmediatePropagation(); top.hidden = true; }
    return;
  }
  if (e.key !== "Tab") return;
  const radio = x => x.type === "radio" && x.name, pick = x => radio(x) ? top.querySelector('input[type=radio][name="' + CSS.escape(x.name) + '"]:checked') || x : x;
  const all = [...top.querySelectorAll(FOCUSABLE)].filter(x => x.getClientRects().length && getComputedStyle(x).visibility !== "hidden"); if (!all.length) return;
  const same = (a, b) => a === b || (radio(a) && radio(b) && a.name === b.name), a = document.activeElement, first = all[0], last = all[all.length - 1];
  if (!top.contains(a) || (e.shiftKey ? same(a, first) : same(a, last))) { e.preventDefault(); pick(e.shiftKey ? last : first).focus(); }
}, true);
addEventListener("keydown", e => {                 // Esc closes an open menu (it closes the same way a click outside does) and nothing behind it
  const m = $("#menu");
  if (m.hidden) return;
  const a = document.activeElement, row = a && a.closest && a.closest("#menu .mrow:not(.out)");
  if (row && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {   // a row with a ×: → goes to it, ← back to the row
    e.preventDefault(); e.stopImmediatePropagation(); row.querySelector(e.key === "ArrowRight" ? ".mx" : "button[data-i]").focus({ preventScroll: true }); return; }
  if (row && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); e.stopImmediatePropagation(); const x = row.querySelector(".mx"); if (window.pressKey) pressKey(x); x.click(); return; }
  if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {   // ↑ ↓ move between the items, round the ends (the × are reached with →)
    const bs = [...m.querySelectorAll("button:not([disabled]):not(.mx):not([hidden])")].filter(b => !b.closest(".out")), i = bs.indexOf(a && a.matches(".mx") ? a.closest(".mrow").querySelector("button[data-i]") : a); if (!bs.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const j = e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : i < 0 ? (e.key === "ArrowDown" ? 0 : bs.length - 1) : (i + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length;
    bs[j].focus({ preventScroll: true }); return;
  }
  if (e.key !== "Escape") return;
  if (a && a.matches && a.matches("#menu .m-find") && a.value) { e.preventDefault(); e.stopImmediatePropagation(); a.value = ""; a.dispatchEvent(new Event("input")); return; }   // the first Esc empties the menu's search field
  e.preventDefault(); e.stopImmediatePropagation(); m.hidden = true;
  if (MENU.src && MENU.src.isConnected) MENU.src.focus({ preventScroll: true });
}, true);
document.addEventListener("mousedown", e => {
  const m = $("#menu");
  MENU.skip = !m.hidden && MENU.src && MENU.src.isConnected && MENU.src.contains(e.target) ? MENU.src : null;
  if (!e.target.closest("#menu")) m.hidden = true;
});
document.addEventListener("click", e => {          // the click after that press (or Enter / Space on the button) must not open the menu again
  const m = $("#menu"), s = MENU.skip || (!m.hidden && e.detail === 0 && MENU.src && MENU.src.isConnected && MENU.src.contains(e.target) ? MENU.src : null);
  MENU.skip = null;
  if (s && s.contains(e.target)) { m.hidden = true; e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener("click", e => { const b = e.target.closest("[data-more]"); if (b) { b.nextElementSibling.hidden = false; b.remove(); } });
document.addEventListener("scroll", e => { if (e.target !== $("#menu")) $("#menu").hidden = true; }, true);
// press feedback for taps: with tap-to-click, :active lasts ~0ms, so a pointer press also gets .pressed, kept at least PRESS_MS (Enter, Space and shortcuts too: pressKey)
const PRESS_MS = 120;
let pressEl = null, pressAt = 0, pressTimer = 0;
function pressEnd() { clearTimeout(pressTimer); if (pressEl) pressEl.classList.remove("pressed"); pressEl = null; }
document.addEventListener("pointerdown", e => {
  pressEnd();
  if (e.button !== 0 || e.ctrlKey) return;                       // left button only: ctrl-click is a right-click on a Mac
  const b = e.target.closest && e.target.closest("button, [role=button], .search, #ai-input");   // the box to ask presses like the search box (2026-12-04)
  if (!b || b.disabled || b.getAttribute("aria-disabled") === "true") return;
  pressEl = b; pressAt = performance.now(); b.classList.add("pressed");
}, true);
function pressUp() {                                            // timers can fire a ms early, so it checks again: the press really lasts PRESS_MS (2026-12-13, the user)
  if (!pressEl) return; clearTimeout(pressTimer);
  const left = PRESS_MS - (performance.now() - pressAt);
  pressTimer = left > 0 ? setTimeout(pressUp, left + 1) : (pressEnd(), 0);
}
document.addEventListener("pointerup", pressUp, true);
function pressKey(el) {                                          // a key did what this button does: it shows the same press
  if (!el || el.disabled || !el.offsetParent) return;
  pressEnd(); pressEl = el; pressAt = performance.now(); el.classList.add("pressed"); pressUp();
}
document.addEventListener("keydown", e => {
  if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || !(e.key === "Enter" || e.key === " ")) return;
  const b = e.target.closest && e.target.closest("button, [role=button]");
  if (b && b.getAttribute("aria-disabled") !== "true") pressKey(b);
}, true);
document.addEventListener("pointercancel", pressUp, true);       // a drag or scroll that takes over the pointer ends the press too
tree.addEventListener("contextmenu", e => {
  const f = e.target.closest(".row[data-folder]");
  if (f && !S.tree.read_only) {
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [{ label: T("在這裡新增筆記"), fn: () => newNote(f.dataset.folder) }], null, true);
    return;
  }
  const r = e.target.closest(".row[data-path]");
  if (!r) return;
  e.preventDefault();
  const p = r.dataset.path, items = [{ label: T("打開"), fn: () => openNote(p) }, { label: T("在新分頁打開"), fn: () => openNote(p, { newTab: true }) }];
  if (/\.html?$/i.test(p) && mine(p) && !S.tree.read_only) items.push({ label: T("轉成筆記"), fn: () => htmlToNote(p) });
  if (mine(p) && !S.tree.read_only) {
    items.push(null, { label: T("更改名稱…"), fn: () => renameFile(p) });
    if (/\.md$/.test(p)) items.push({ label: T("版本紀錄…"), fn: () => showHistory(p) });
    items.push({ label: T("刪除…"), danger: true, fn: () => deleteFile(p) });
  }
  showMenu(e.clientX, e.clientY, items, null, true);
});

// ============================================================ tabs

// The open tabs stay until you close them (2026-12-07, the user: 「原本的tab都不要消失，包括agent對話匡，除非用戶自己關掉」).
// A light list per notes folder: notes and files by path, conversations by their saved id. Kept on every tab-bar draw
// and when the page goes away; read back once at start (restoreTabs). Nothing is written to the notes folder.
let TABS_READY = false;
const tabsKey = () => "tabs:" + (S.tree ? S.tree.vault_path : "");
function keepTabs() {
  if (!TABS_READY || !S.tree || !(window.NX && NX.booted)) return;   // not while the kept tabs are still coming back
  const list = [], at = [];
  S.tabs.forEach((t, i) => { const e = t.kind === "note" || t.kind === "file" ? { k: t.kind, p: t.path, s: t.scroll ? Math.round(t.scroll) : undefined } : t.kind === "chat" ? { k: "chat", id: window.chatIdOf ? window.chatIdOf(t) : null, t: t.title } : t.kind === "find" ? { k: "find", q: t.q } : null; if (e) { at[i] = list.length; list.push(e); } });
  // what was on screen too (2026-12-08, the user: 「重新整理後…維持用戶最後的使用狀態」): only the map, the map with a tab beside it, or a tab alone; and where the map stood
  const N = window.NX, mode = N && N.split && N.split() ? "split" : N && N.home && N.home() ? "map" : "tab", focus = N && N.kmFocus ? N.kmFocus() : null;
  store.set(tabsKey(), { list, active: at[S.active] ?? -1, mode, focus: mode === "tab" ? (store.get(tabsKey(), {}) || {}).focus || null : focus });
}
addEventListener("pagehide", () => {   // where you were in the note on screen comes back too
  const t = tab(), N = window.NX; if (t && t.kind === "note" && !(N && N.home && N.home() && !N.split()) && $("#view").dataset.tab === String(t.id)) t.scroll = $(".center").scrollTop;
  keepTabs();
});
// a tab that comes back on screen opens once home.js has started, in place of the main screen (else the main screen would cover it)
const atBoot = f => { if (window.NX && NX.booted) f(); else NX.atBoot = f; };
function restoreTabs(h) {
  const kept = store.get(tabsKey(), null); TABS_READY = true;
  const was = kept && Array.isArray(kept.list) ? kept.list[kept.active] : null;
  if (h && was && was.p === h && kept.mode) h = "";        // the address names the tab that was open: the kept list also knows how it showed
  if (h) atBoot(() => openNote(h));
  if (kept && kept.focus && !h) whenMap(() => { if (NX.kmGo && NX.kmGo(kept.focus) && history.state && history.state.home) history.replaceState(Object.assign({}, history.state, { focus: kept.focus }), ""); });   // the map comes back to the page it stood on (its history entry too)
  if (!kept || !Array.isArray(kept.list) || !kept.list.length) return false;
  const has = p => S.tree.raw.some(f => f.path === p) || S.tree.pages.some(f => f.path === p);
  NAV.restoring = true; const map = [];
  try {
    kept.list.forEach((e, j) => {
      if ((e.k === "note" && e.p && has(e.p)) || (e.k === "file" && e.p)) { openNote(e.p, { newTab: true, background: true }); map[j] = S.tabs.length - 1; if (e.s > 0) S.tabs[map[j]].scroll = S.tabs[map[j]].scrollBack = e.s; }
      else if (e.k === "chat" && window.restoreChatTab) { window.restoreChatTab(e.id || "", e.t); map[j] = S.tabs.length - 1; }
      else if (e.k === "find" && e.q && !S.tabs.some(t => t.kind === "find" && t.q === e.q)) { S.tabs.push({ id: "find:" + (++tabSeq), kind: "find", q: e.q, title: e.q, r: null }); map[j] = S.tabs.length - 1; }   // searched again when shown
    });
  } finally { NAV.restoring = false; }
  if (!S.tabs.length) return false;
  const i = map[kept.active];
  const a = i >= 0 ? i : 0;
  const mode = kept.mode || (S.tabs[a].kind === "chat" ? "split" : "tab");   // lists kept before 2026-12-08 have no mode
  if (h) renderTabbar();                                    // a note in the address still wins (openNote after this)
  else if (mode === "map") { S.active = a; renderTabbar(); }   // only the map was showing: the tabs wait in the bar, none opens
  else if (mode === "split") { S.active = a; renderTabbar(); whenHome(() => { if (S.active === a && tab() === S.tabs[a] && NX.openKeptChat) NX.openKeptChat(a); }); }   // beside the main screen, once it is up
  else atBoot(() => { if (S.tabs[a]) activate(a); });      // (S.active stays unset till then: activate would take the scroll of a page not drawn yet)
  return true;
}
function whenMap(f) { let n = 0; const go = () => { if (window.NX && NX.atMap && NX.atMap()) f(); else if (++n < 100) setTimeout(go, 100); }; setTimeout(go, 0); }
function whenHome(f) { let n = 0; const up = () => window.NX && NX.booted && NX.home() && (NX.view() === 3 ? NX.atMap() : $("#view").dataset.shown === "home" + NX.view());
  const go = () => { if (up()) f(); else if (++n < 100) setTimeout(go, 100); }; setTimeout(go, 0); }

function renderTabbar() {
  keepTabs(); navRefs();
  const bar = $("#tabbar");
  bar.hidden = S.tabs.length === 0;
  bar.innerHTML = S.tabs.map((t, i) => '<div class="tab' + (i === S.active ? " on" : "") + '" draggable="true" data-i="' + i + '" title="' + esc(t.title || "") + '"' + (t.kind === "chat" ? ' data-chat-tab=""' : "") + '>' +
    (t.kind === "compare" ? T('<span class="tab-kind">比較</span>') : t.kind === "find" ? '<svg class="tab-find" viewBox="0 0 16 16" width="12" height="12" aria-label="' + esc(T("搜尋結果")) + '"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : t.kind === "file" ? '<span class="tab-kind file">' + fileKind(t.path)[1] + "</span>" : "") + '<span class="tab-title">' + esc(t.title) + "</span>" + (t.kind === "note" && S.locked.has(t.path) ? '<svg class="tab-lock" viewBox="0 0 20 20" width="12" height="12" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' : "") +
    (t.dirty ? T('<span class="tab-dirty" title="還沒儲存">●</span>') : "") + '<button class="tab-x" data-close="' + i + T('" title="關閉">×</button></div>')).join("");
}

$("#tabbar").addEventListener("click", e => {
  const x = e.target.closest("[data-close]");
  if (x) { closeTab(+x.dataset.close); return; }
  const t = e.target.closest(".tab");
  if (t) activate(+t.dataset.i);
});
$("#tabbar").addEventListener("auxclick", e => {
  const t = e.target.closest(".tab");
  if (t && e.button === 1) closeTab(+t.dataset.i);
});
$("#tabbar").addEventListener("contextmenu", e => {
  const el = e.target.closest(".tab");
  if (!el) return;
  e.preventDefault();
  const i = +el.dataset.i, t = S.tabs[i];
  showMenu(e.clientX, e.clientY, (window.NX && NX.splitItems ? NX.splitItems(t) : []).concat([{ label: T("關閉"), fn: () => closeTab(S.tabs.indexOf(t)) },
    { label: T("關閉其他分頁"), fn: () => { for (let j = S.tabs.length - 1; j >= 0; j--) if (S.tabs[j] !== t && !S.tabs[j].dirty) closeTab(j); } },
    { label: T("關閉右邊的分頁"), fn: () => { for (let j = S.tabs.length - 1; j > S.tabs.indexOf(t); j--) if (!S.tabs[j].dirty) closeTab(j); } }]), null, true);
});
// drag a tab to reorder; the active tab stays active wherever it goes
let dragTab = null;
$("#tabbar").addEventListener("dragstart", e => {
  const t = e.target.closest(".tab");
  if (!t) return;
  dragTab = +t.dataset.i;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("application/x-note-tab", String(dragTab));
  t.classList.add("dragging");
});
$("#tabbar").addEventListener("dragover", e => {
  if (dragTab == null) return;
  e.preventDefault();
  const t = e.target.closest(".tab");
  $("#tabbar").querySelectorAll(".tab").forEach(x => x.classList.remove("drop-before", "drop-after"));
  if (!t || +t.dataset.i === dragTab) return;
  const r = t.getBoundingClientRect();
  t.classList.add(e.clientX < r.left + r.width / 2 ? "drop-before" : "drop-after");
});
$("#tabbar").addEventListener("drop", e => {
  if (dragTab == null) return;
  e.preventDefault();
  const t = e.target.closest(".tab");
  let to = S.tabs.length;
  if (t) { const r = t.getBoundingClientRect(); to = +t.dataset.i + (e.clientX < r.left + r.width / 2 ? 0 : 1); }
  const cur = tab(), [moved] = S.tabs.splice(dragTab, 1);
  if (to > dragTab) to--;
  S.tabs.splice(to, 0, moved);
  S.active = S.tabs.indexOf(cur);
  dragTab = null; renderTabbar();
});
$("#tabbar").addEventListener("dragend", () => { dragTab = null; renderTabbar(); });

// the right column keeps what it shows while the next one loads; a spinner only if it takes over 400ms
let panelWait = 0;
function panelSpin(html) { const n = ++panelWait; setTimeout(() => { if (panelWait === n) $("#panel").innerHTML = html; }, 400); }
const SCROLL_AT = new Map();   // "kind:path" → where you were, so a note opened again comes back to the same place
function stash() {
  const t = tab();
  if (!t) return;
  t.scroll = $(".center").scrollTop;
  t.peek = false;
  if (t.path) SCROLL_AT.set(t.kind + ":" + t.path, t.scroll);
  const ed = $("#editor");
  if (t.editing && ed) t.editText = Wys.value(ed);
  if (t.dirty && !t.external) saveTab(t, true);    // leaving the tab: save it (the text is taken now)
}

// ---------- back / forward
// Every note or tab you go to is a browser history entry {i, tab, path}, so the browser's back and
// forward buttons, ⌘[ ⌘], the mouse's side buttons and the ‹ › in the top bar (topbar.js) all work.
const NAV = { i: 0, max: 0, restoring: false };
// every history entry is a step of the map ("home") or of the tabs ("tab"); with a split view 上一頁/下一頁 walk only the half
// the pointer last pressed (NX.lastPane), skipping the other half's entries. Entries of an unknown kind (before a reload) count for both.
NAV.kind = {}; NAV.at = {}; NAV.id = {}; NAV.rf = {}; NAV.ua = {};   // at: the entry each half is showing (the other half's steps do not move it); id: the tab of an entry with no path (a conversation, a comparison); rf: which one it is
// kept for the window's life (as nav-max), so a reload still knows which half each entry belongs to; a tab entry keeps its path when a reload clears its tab id
try { const k = JSON.parse(sessionStorage.getItem("nav-kind")); if (k) { NAV.kind = k[0] || {}; NAV.at = k[1] || {}; NAV.id = k[2] || {}; NAV.rf = k[3] || {}; NAV.ua = k[4] || {}; } } catch (e) {}
// a step with no path names WHICH conversation (chat:<saved id>) or comparison (compare:<key>) it is, not only its tab (2026-12-09, the user):
// tab ids are new after a reload, and a conversation closed and opened again (⌘Z) is a new tab. NAV.ref: tab id → that name, for the steps
// recorded before the conversation had its id (it gets one when first saved); kept for the window's life like the rest.
const navRef = t => !t ? null : t.kind === "guide" ? "guide" : t.kind === "find" ? "find:" + t.q : t.kind === "compare" ? String(t.id) : t.kind === "chat" ? ((c => c ? "chat:" + c : null)(window.chatIdOf && window.chatIdOf(t))) : null;
NAV.ref = {}; try { NAV.ref = JSON.parse(sessionStorage.getItem("nav-ref")) || {}; } catch (e) {}
const navFind = (id, ref) => { let i = id != null ? S.tabs.findIndex(t => t.id === id) : -1; ref = ref || (id != null ? NAV.ref[id] : null);   // the same tab, else the tab showing the same conversation now
  if (i < 0 && ref) i = S.tabs.findIndex(t => navRef(t) === ref); return i; };
function navRefs() {   // what each conversation tab is now (renderTabbar); the step on screen learns it too
  let ch = false;
  for (const t of S.tabs) { const r = navRef(t); if (r && NAV.ref[t.id] !== r) { NAV.ref[t.id] = r; ch = true; } }
  if (ch) { const ks = Object.keys(NAV.ref); if (ks.length > 300) for (const k of ks.slice(0, ks.length - 300)) delete NAV.ref[k];
    try { sessionStorage.setItem("nav-ref", JSON.stringify(NAV.ref)); } catch (e) {} }
  const st = history.state, t = tab(), r = navRef(t);
  if (st && !st.home && !st.path && t && st.tab === t.id && r && st.ref !== r) history.replaceState(Object.assign({}, st, { ref: r }), "");
}
const navMark = x => { if (x && x.i != null) { const k = x.home ? "home" : ("tab" in x) || x.path ? "tab" : null; if (k) { NAV.kind[x.i] = k; NAV.at[k] = x.i; } else delete NAV.kind[x.i];
    if (k === "tab" && !x.path) { NAV.id[x.i] = x.tab; if (x.ref) NAV.rf[x.i] = x.ref; else delete NAV.rf[x.i]; } else { delete NAV.id[x.i]; delete NAV.rf[x.i]; } }
  try { sessionStorage.setItem("nav-kind", JSON.stringify([NAV.kind, NAV.at, NAV.id, NAV.rf, NAV.ua])); } catch (e) {} };
// the browser's own back and forward (its buttons, the mouse's side buttons, a swipe) are one step of the whole window. In a split
// view they act on the half last pressed, as ⌘[ ⌘] and ‹ › do (2026-12-09, the user): a step that lands on the other half's entry
// is passed on, before anything is drawn, to the entry ⌘[ ⌘] would go to; with nowhere to go, it goes back where it was.
// A page picked from the browser's held-down list goes to that page, as in any browser, and its half becomes the one in use (2026-12-10, the user).
// NAV.expect: the entry a step of Lumen's own is going to (it goes through as it is); NAV.bounce: the way back, which draws nothing.
// NAV.ua: entry → made right after a press or key of the user's. The browser's back passes over steps made without one (Chrome the step
// before it, Safari the step itself), so a jump of more than one entry is a pick only when some entry jumped over was made by hand.
NAV.act = false;
for (const t of ["pointerdown", "keydown", "touchend"]) window.addEventListener(t, e => { if (e.isTrusted) NAV.act = true; }, true);
const navHand = j => NAV.ua[j] === true;
window.addEventListener("popstate", e => {
  const st = e.state, at = st && st.i != null ? st.i : null;
  if (at == null) return;
  if (NAV.bounce === at) { NAV.bounce = null; e.stopImmediatePropagation(); return; }
  if (NAV.expect === at) { NAV.expect = null; return; }
  NAV.expect = null;
  const was = NAV.i;
  if (at === was || !(typeof NX !== "undefined" && NX.split && NX.split() && NX.lastPane)) return;   // one window: as it is
  let picked = false;
  for (let j = Math.min(at, was) + 1; j < Math.max(at, was); j++) if (navHand(j) && navHand(j + 1)) { picked = true; break; }
  if (picked) { const k = st.home ? "home" : ("tab" in st) || st.path ? "note" : null; if (k) NX.lastPane = k; return; }   // picked from the list: that page, in its half
  const o = NAV.target(at > was ? 1 : -1);   // one step for that half, even when the browser went further (it passes over steps made without a click)
  if (was + o === at) return;
  e.stopImmediatePropagation();
  if (o) { NAV.expect = was + o; history.go(was + o - at); } else { NAV.bounce = was; history.go(was - at); }
}, true);
for (const f of ["pushState", "replaceState"]) { const o = history[f]; history[f] = function () {
  const r = o.apply(this, arguments), x = history.state;
  if (x && x.i != null) { if (f === "pushState") { for (const k of Object.keys(NAV.ua)) if (+k > x.i) delete NAV.ua[k]; NAV.ua[x.i] = NAV.act && !(navigator.userActivation && !navigator.userActivation.isActive); NAV.act = false; for (const k of Object.keys(NAV.kind)) if (+k > x.i) delete NAV.kind[k]; for (const k of Object.keys(NAV.id)) if (+k > x.i) delete NAV.id[k]; for (const k of Object.keys(NAV.rf)) if (+k > x.i) delete NAV.rf[k]; for (const k in NAV.at) if (NAV.at[k] > x.i) NAV.at[k] = x.i; if (NAV.moved && NAV.moved.some(m => m[2] >= x.i)) { for (const m of NAV.moved) if (m[2] >= x.i) m[2] = x.i - 1; try { sessionStorage.setItem("nav-moved", JSON.stringify(NAV.moved)); } catch (e) {} } } navMark(x); }
  return r; }; }
window.addEventListener("popstate", e => { navMark(e.state); if (window.NX && NX.folders && NX.folders.isOpen()) NX.folders.hide(); });   // the 資料夾 panel belongs to the page it opened on, like a menu
// a conversation's (or comparison's) step whose tab was closed has nothing to open again: 上一頁/下一頁 pass over it (2026-12-09 QA: it left an empty screen)
const navGone = j => (NAV.id[j] != null || NAV.rf[j] != null) && navFind(NAV.id[j], NAV.rf[j]) < 0;
NAV.target = d => {   // d = -1 back, +1 forward: the history offset for the half in use (0: nowhere to go)
  const half = typeof NX !== "undefined" && NX.split && NX.split() && NX.lastPane ? (NX.lastPane === "home" ? "home" : "tab") : null;
  const from = half && NAV.at[half] != null ? NAV.at[half] : NAV.i, lim = d < 0 ? 0 : NAV.max;
  for (let j = from + d; d < 0 ? j >= lim : j <= lim; j += d) { if (navGone(j)) continue; const k = NAV.kind[j]; if (!half || !k || k === half) return j - NAV.i; }
  return 0;
};
NAV.step = d => { const o = NAV.target(d); if (o) { NAV.expect = NAV.i + o; history.go(o); } return !!o; };
try { NAV.max = +sessionStorage.getItem("nav-max") || 0; } catch (e) {}
// a note renamed or moved (a folder too): the steps made before keep its old path, so the way back follows it to the new one
// (2026-12-09 QA: back to a renamed note said 找不到這篇筆記). [from, to, upto]: only steps up to upto were made under the old name,
// so a new note later given the old name is not sent elsewhere. NX.renamePath (home.js) is what the rename and move call.
NAV.moved = []; try { NAV.moved = JSON.parse(sessionStorage.getItem("nav-moved")) || []; } catch (e) {}
const navPath = (p, i) => { if (p) for (const [a, b, upto] of NAV.moved) if (i <= upto && (p === a || p.startsWith(a + "/"))) p = b + p.slice(a.length); return p; };
function navRenamed(from, to) {
  if (!from || !to || from === to || NAV.moved.some(([a, b, upto]) => a === from && b === to && upto === NAV.max)) return;   // told already (the map and a tab both saw a page renamed outside Lumen)
  NAV.moved.push([from, to, NAV.max]); if (NAV.moved.length > 200) NAV.moved.shift();
  try { sessionStorage.setItem("nav-moved", JSON.stringify(NAV.moved)); } catch (e) {}
  const cl = closedList(); let ch = false;                // a closed tab follows its note too, so ⌘Z opens it where it is now
  const nm = (k, p) => k === "note" ? baseName(p) : p.split("/").pop();
  for (const c of cl) if (c.p && (c.p === from || c.p.startsWith(from + "/"))) { const p = to + c.p.slice(from.length); if (c.t === nm(c.k, c.p)) c.t = nm(c.k, p); c.p = p; ch = true; }
  if (ch) closedSave(cl);
  recentRenamed(from, to);
  keptRenamed(from, to);
  const st = history.state, p = st && st.path && navPath(st.path, st.i);
  if (p && p !== st.path) history.replaceState(Object.assign({}, st, { path: p }), "", "#" + encodeURIComponent(p));   // the step on screen too
  else if (!st && location.hash) { const h = decodeURIComponent(location.hash.slice(1)), q = navPath(h, NAV.max); if (q !== h) history.replaceState(st, "", "#" + encodeURIComponent(q)); }   // a fresh start on an address with the old name
}
// the other lists kept on this computer that name a file or folder by its place follow it too (2026-12-13): the kept tabs,
// locked notes, open folders, the map's walk (km.trail), the page the map stands on and what Lumen remembers (home.js
// proto.focus, proto.mind), the map's own cards (km-extra), where each note was scrolled to, and the conversation's
// background, @ files and pages (saved with it). What else holds a place itself can listen for "lx-renamed".
function keptRenamed(from, to) {
  const hit = p => typeof p === "string" && (p === from || p.startsWith(from + "/")), nw = p => hit(p) ? to + p.slice(from.length) : p;
  const deep = (x, keys) => Array.isArray(x) ? x.map(y => deep(y, keys)) : x && typeof x === "object"
    ? Object.fromEntries(Object.entries(x).map(([k, v]) => [keys ? nw(k) : k, typeof v === "string" ? (keys || k === "path" || k === "p" || k === "at" || k === "tip" || k === "focus" ? nw(v) : v) : deep(v, keys)])) : keys ? nw(x) : x;
  const redo = (area, k, keys) => { try { const a = window[area], v = a.getItem(k); if (v == null) return; const x = JSON.parse(v), y = deep(x, keys); if (JSON.stringify(y) !== v) a.setItem(k, JSON.stringify(y)); } catch (e) {} };
  redo("localStorage", tabsKey(), false); redo("localStorage", "km.trail", true); redo("localStorage", "proto.focus", true); redo("localStorage", "proto.mind", false);
  redo("sessionStorage", "km-extra", true);
  if ([...S.locked].some(hit)) { S.locked = new Set([...S.locked].map(nw)); lockSave(); }
  if ([...S.open].some(hit)) { S.open = new Set([...S.open].map(nw)); store.set("open-folders", [...S.open]); }
  for (const [k, v] of [...SCROLL_AT]) { const i = k.indexOf(":"), p = k.slice(i + 1); if (hit(p)) { SCROLL_AT.delete(k); SCROLL_AT.set(k.slice(0, i + 1) + nw(p), v); } }
  AI.attach.forEach(a => { if (hit(a.path)) a.path = nw(a.path); });
  if (AI.ctx && hit(AI.ctx.path)) AI.ctx.path = nw(AI.ctx.path);
  let ch = false; const fix = o => { if (o && hit(o.path)) { o.path = nw(o.path); ch = true; } };
  AI.turns.forEach(t => { fix(t.ctx); fix(t.ctxUsed); (t.attach || []).forEach(fix); (t.attUsed || []).forEach(fix); (t.used || []).forEach(fix); (t.sources || []).forEach(fix); });
  if (ch && AI.turns.length) saveChat();
  window.dispatchEvent(new CustomEvent("lx-renamed", { detail: { from, to } }));
}
// the notes opened lately (nx.recent: the + menu, 最近 in 資料夾; km.habit: the map's habits) follow a rename or a move, a
// folder's too, so a note renamed and closed stays in 最近 (2026-12-10 QA); to: null drops it (moved to the Trash)
function recentRenamed(from, to) {
  const hit = p => p === from || p.startsWith(from + "/"), nw = p => to + p.slice(from.length);
  try { const a = JSON.parse(localStorage.getItem("nx.recent") || "[]");
    if (a.some(hit)) { const b = []; for (const p of a) { const q = hit(p) ? (to == null ? null : nw(p)) : p; if (q && !b.includes(q)) b.push(q); } localStorage.setItem("nx.recent", JSON.stringify(b)); } } catch (e) {}
  try { const h = JSON.parse(localStorage.getItem("km.habit"));
    if (h && Object.keys(h).some(hit)) { for (const p of Object.keys(h)) if (hit(p)) { const x = h[p]; delete h[p]; if (to == null) continue; const q = nw(p), y = h[q]; h[q] = y ? { n: y.n + x.n, t: Math.max(y.t, x.t) } : x; } localStorage.setItem("km.habit", JSON.stringify(h)); } } catch (e) {}
}
function navRecord() {
  const t = tab();
  if (NAV.restoring || !t) return;
  const st = { i: NAV.i, tab: t.id, path: t.path || null }, ref = navRef(t);
  if (ref) st.ref = ref;
  if (t.kind === "guide" && window.NX && NX.guide) st.g = NX.guide.key(t);   // the page of the guide it shows (guide.js)
  const cur = history.state, url = t.path ? "#" + encodeURIComponent(t.path) : location.pathname;
  if (!cur || (cur.tab == null && !cur.home)) history.replaceState(st, "", url);   // first page: no empty entry before it (a main screen is one)
  else if (cur.tab !== st.tab || cur.path !== st.path || (cur.g || null) !== (st.g || null)) {
    st.i = ++NAV.i; NAV.max = NAV.i;
    history.pushState(st, "", url);
  }
  try { sessionStorage.setItem("nav-max", NAV.max); } catch (e) {}
}
window.addEventListener("popstate", async e => {
  const st = e.state;
  if (!st) return;
  const was = NAV.i; NAV.i = st.i || 0;
  if (st.home) return;                               // a step of the main screen (home.js): a tab or path it carries from an older address is not this half's (2026-12-09 QA: back on the map changed the journal beside it)
  const i = navFind(st.tab, st.path ? null : st.ref); // its tab, or (after a reload, or closed and opened again) the tab of the same conversation
  if (!st.path && (st.tab != null || st.ref) && i < 0) {   // its tab was closed and there is nothing to open again: on past it, or back where you were
    const d = NAV.i < was ? -1 : 1, o = NAV.target(d) || (was !== NAV.i ? was - NAV.i : 0); if (o) { NAV.expect = NAV.i + o; history.go(o); } return; }
  NAV.restoring = true;
  try {
    const path = navPath(st.path, NAV.i);
    if (path !== st.path) history.replaceState(Object.assign({}, st, { path }), "", "#" + encodeURIComponent(path));   // renamed or moved since: the step learns where it is now
    if (i >= 0 && S.tabs[i].id !== st.tab) history.replaceState(Object.assign({}, history.state, { tab: S.tabs[i].id }), "");   // found by what it shows: the step names its tab now
    if (i >= 0) {
      if (st.g && S.tabs[i].kind === "guide" && window.NX && NX.guide && NX.guide.key(S.tabs[i]) !== st.g) NX.guide.go(S.tabs[i], st.g);   // the guide's tab went on to another of its pages
      if (i !== S.active) activate(i, false);
      if (path && S.tabs[i].path !== path) await openNote(path);   // that tab went on to another note
    } else if (path) await openNote(path);                           // the tab was closed since
  } finally { NAV.restoring = false; }
});
// back and forward between notes: ⌘[ and ⌘], and the ‹ › in the top bar (topbar.js), which call this same NAV.go (2026-12-09)
NAV.go = d => {
  if (modalTop()) return false;                                   // a dialog open: nothing moves behind it
  $("#menu").hidden = true;                                       // a menu belongs to the page it opened on
  return NAV.step(d);
};
document.addEventListener("keydown", e => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== "[" && e.key !== "]")) return;
  e.preventDefault(); NAV.go(e.key === "[" ? -1 : 1);
});

function activate(i, push = true) {
  if (i === S.active && $("#view").dataset.tab === String(tab() && tab().id)) return;
  stash();
  S.active = i;
  renderTabbar(); renderView(); renderTree(); loadPanel();
  if (push) navRecord();
}

async function closeTab(i) {
  const t = S.tabs[i];
  if (t.dirty && !t.external) { if (i === S.active) stash(); await saveTab(t, true); i = S.tabs.indexOf(t); if (i < 0) return; }
  if (t.dirty && !(await dialog(T("「") + t.title + T("」還沒儲存"), T("<p>關閉分頁會放棄還沒儲存的修改。</p>"), T("關閉，不儲存"), true))) return;
  stash();
  S.tabs.splice(i, 1);
  if (S.active >= S.tabs.length) S.active = S.tabs.length - 1;
  else if (i < S.active) S.active--;
  renderTabbar(); renderView(); renderTree(); loadPanel();
  const n = tab(), N = window.NX;                    // closing isn't a step back: just fix the address
  if (history.state && history.state.home) return;   // the step on screen is the main screen's: it stays as it is
  if (!n && N && N.homePlace) {                      // the last one closed: what shows is the main screen, and its step says so (2026-12-09 QA: an empty step led to an empty screen)
    const f = N.kmFocus && N.kmFocus(), st = { i: (history.state && history.state.i) || NAV.i, home: N.homePlace() }; if (st.home === "wiki") st.focus = f || "#home";
    history.replaceState(st, "", location.pathname + location.search); return; }
  const st = Object.assign({}, history.state, n ? { tab: n.id, path: n.path || null, ref: navRef(n) } : { tab: null, path: null }); if (!st.ref) delete st.ref;
  delete st.g; if (n && n.kind === "guide" && window.NX && NX.guide) st.g = NX.guide.key(n);   // the guide's page, only when the guide is the tab shown   // the step now names the tab shown, and nothing of the one closed
  history.replaceState(st, "",
    n && n.path ? "#" + encodeURIComponent(n.path) : location.pathname);
}

// ---------- ⌘Z: the tab closed last opens again (2026-12-09, the user), like ⌘⇧T in a browser; again for the one before.
// Notes and files by path, conversations by their saved id (with their saved turns), comparisons as they were; up to 20,
// for this window's life. A note no longer there (deleted) is passed over; a renamed or moved one is followed (navRenamed).
// ⌘Z typed where text is written (the editor, a field, the 問 AI box) stays undo. ⌘[ ⌘] still pass over a closed tab's steps.
const CLOSED_MAX = 20, closedKey = () => "tabs-closed:" + (S.tree ? S.tree.vault_path : "");
function closedList() { try { return JSON.parse(sessionStorage.getItem(closedKey())) || []; } catch (e) { return []; } }
function closedSave(l) { try { sessionStorage.setItem(closedKey(), JSON.stringify(l.slice(-CLOSED_MAX))); } catch (e) {} }
function closedForget(f) { const l = closedList(), k = l.filter(c => !f(c)); if (k.length !== l.length) closedSave(k); }
function closedEntry(t, at) {   // what it takes to open this tab again (null: nothing to open, e.g. a conversation never asked anything)
  if (!t) return null;
  if ((t.kind === "note" || t.kind === "file") && t.path) return { k: t.kind, p: t.path, t: t.title, at };
  if (t.kind === "chat") { const r = navRef(t); return r ? { k: "chat", id: r.slice(5), t: t.title, at } : null; }
  if (t.kind === "compare" && t.s) return { k: "compare", s: t.s, t: t.title, at };
  if (t.kind === "guide" && window.NX && NX.guide) return { k: "guide", g: NX.guide.key(t), t: t.title, at };
  if (t.kind === "find") return { k: "find", q: t.q, t: t.title, at };
  return null;
}
addEventListener("DOMContentLoaded", () => {   // outermost, after home.js's own (which clears a conversation before it goes): what the tab was is taken first
  const c = window.closeTab;
  window.closeTab = async function (i) {
    const t = S.tabs[i], e = closedEntry(t, i);
    const r = await c.apply(this, arguments);
    if (e && t && !S.tabs.includes(t)) { const l = closedList(); l.push(e); closedSave(l); }   // closed for real (not kept back to save it)
    return r;
  };
});
const isTyping = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
let reopening = false;
async function reopenTab() {
  if (reopening) return false; reopening = true;
  try {
    const l = closedList(), has = p => S.tree && (S.tree.raw.some(f => f.path === p) || S.tree.pages.some(f => f.path === p));
    let e;
    while ((e = l.pop())) {
      if ((e.k === "note" || e.k === "file") && (!has(e.p) || S.tabs.some(t => t.kind === e.k && t.path === e.p))) continue;   // gone, or open already
      if (e.k === "chat" && (S.tabs.some(t => navRef(t) === "chat:" + e.id) || !(await api("/api/chat?id=" + encodeURIComponent(e.id)).catch(() => null)))) continue;   // open already, or deleted from 對話紀錄
      if (e.k === "compare" && S.tabs.some(t => t.id === "compare:" + e.s.key)) continue;
      if (e.k === "guide" && S.tabs.some(t => t.kind === "guide")) continue;
      if (e.k === "find" && S.tabs.some(t => t.kind === "find" && t.q === e.q)) continue;
      break;
    }
    closedSave(l);
    return e ? reopenOne(e) : false;
  } finally { reopening = false; }
}
function reopenOne(e) {
  const place = t => {   // back where it stood in the tab bar
    const j = S.tabs.indexOf(t), at = Math.min(e.at ?? j, S.tabs.length - 1); if (j < 0 || at === j) return j;
    const cur = tab(); S.tabs.splice(j, 1); S.tabs.splice(at, 0, t); S.active = S.tabs.indexOf(cur); return at; };
  if (e.k === "compare") { openCompare(e.s); place(tab()); renderTabbar(); }
  else if (e.k === "find") { const t = openFind(e.q); if (!t) return false; place(t); renderTabbar(); }   // searched again (renderFind)
  else if (e.k === "guide") { if (!window.NX || !NX.guide) return false; const t = NX.guide.open(null, { background: true }); NX.guide.go(t, e.g); activate(place(t)); }
  else if (e.k === "chat") {
    if (!window.restoreChatTab) return false;
    window.restoreChatTab(e.id, e.t); const i = place(S.tabs[S.tabs.length - 1]);
    if (window.NX && NX.home && NX.home() && !NX.split() && NX.openKeptChat) { stash(); NX.openKeptChat(i); navRecord(); }   // from the map: beside it, as a conversation opens
    else activate(i);
  } else {
    openNote(e.p, { newTab: true, background: true });     // the tab is there at once; its note comes in as it does for any tab
    const t = S.tabs.find(x => x.kind === e.k && x.path === e.p); if (!t) return false;
    activate(place(t));
  }
  toast(KL("重新打開「{0}」", e.t || ""));
  return true;
}
document.addEventListener("keydown", e => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || e.defaultPrevented || e.isComposing) return;
  if (isTyping(e.target) || isTyping(document.activeElement) || modalTop()) return;   // typing: ⌘Z is undo there
  e.preventDefault(); reopenTab();
});

let tabSeq = Date.now() - 1.7e12;   // tab ids are never used twice, not even after a reload: history steps name their tab by id (2026-12-09 QA: a reload gave an old step's id to another tab)
// the conversation is a tab of its own (2026-12-04): before anything is drawn where it was, it goes back to its place on the right, hidden
function parkAI(el) { const ai = $("#ai"); if (ai && el && el.contains(ai)) { $(".right").appendChild(ai); ai.hidden = true; } }
const openAny = (path, opt) => openNote(path, opt);
async function openNote(path, opt = {}) {
  const kind = /\.md$/i.test(path) ? "note" : "file";
  const existing = S.tabs.findIndex(t => t.kind === kind && t.path === path);
  if (existing >= 0) { if (!opt.background) activate(existing); if (opt.edit) startEdit(true); return; }
  const t = { id: ++tabSeq, kind, path, title: kind === "note" ? baseName(path) : path.split("/").pop(), note: null, loading: kind === "note" };
  const cur = tab();
  if (opt.newTab || !cur || cur.dirty || cur.kind !== "note") {
    S.tabs.push(t);
    if (!opt.background) { stash(); S.active = S.tabs.length - 1; }
  } else { stash(); t.id = cur.id; S.tabs[S.active] = t; }       // same tab, new note: keeps its id for back/forward
  renderTabbar();
  if (!opt.background) { navRecord(); renderView(); renderTree(); }
  if (kind === "file") { if (!opt.background) loadPanel(); return; }
  try { t.note = await api("/api/note?path=" + encodeURIComponent(path)); }
  catch (e) { t.error = e.message; }
  t.loading = false;
  if (t.note) t.title = t.note.page ? t.note.page.title : (splitFrontmatter(t.note.text).fm.title || baseName(path));
  renderTabbar();
  if (tab() === t) { renderView(); loadPanel(); if (opt.edit) startEdit(true); }
}

function openCompare(s) {
  stash();
  const key = "compare:" + s.key;
  const i = S.tabs.findIndex(t => t.id === key);
  if (i >= 0) { activate(i); return; }
  const t = { id: key, kind: "compare", title: s.topic.title + T("：兩種說法"), s, notes: [null, null] };
  S.tabs.push(t); S.active = S.tabs.length - 1; navRecord();
  renderTabbar(); renderView(); loadPanel();
  Promise.all([s.a.path, s.b.path].map(p => api("/api/note?path=" + encodeURIComponent(p)).catch(e => ({ error: e.message })))).then(ns => {
    t.notes = ns;
    if (tab() === t) renderView();
  });
}

// ============================================================ center

const RENDER_MAX = 250000;

// "+22": the rest of a long list (aliases, tags), shown in place on click
const moreBtn = (rest, sep) => rest.length ? '<button class="link-btn more-items" data-more="1" title="' + T("顯示全部") + '">+' + rest.length + '</button><span class="more-rest" hidden>' + sep + rest.join(sep) + "</span>" : "";
function headHtml(n, t) {
  const { fm } = splitFrontmatter(n.text);
  const title = n.page ? n.page.title : (fm.title || baseName(n.path));
  const renamable = n.editable;           // your own note: click the title to rename (file name, and `title:` if it has one)
  const chips = [];
  if (n.page) {
    chips.push('<span class="chip ai">' + esc(T("AI 整理的{0}").replace("{0}", T(TYPE_ZH[n.page.type] || n.page.type))) + "</span>");
    if (n.page.updated) chips.push(T("更新 ") + esc(n.page.updated));
    if (n.page.aliases.length) chips.push(T("又名 ") + n.page.aliases.slice(0, 6).map(esc).join(T("、")) + moreBtn(n.page.aliases.slice(6).map(esc), T("、")));
  } else {
    // a day of the journal says 日記, the same whoever may see it (日記給誰看 says who: the button on its line; 2026-12-12, the user)
    chips.push(n.journal ? '<span class="chip journal">' + esc(T("日記")) + "</span>" : T('<span class="chip">你的筆記</span>'));
    if (fm.source && /^https?:/.test(fm.source)) chips.push('<a href="' + esc(fm.source) + T('" target="_blank" rel="noopener">來源</a>'));
    if (fm.pdf && !(t && t.editing)) {                      // tidying changes how the text is shown: reading only
      chips.push(T('<button class="link-btn" data-act="pdf-layout" title="PDF 轉出來的筆記常有斷行、頁首頁尾和圖中文字。修正只影響顯示，檔案不變。">') + (S.pdfTidy ? T("顯示原始排版") : T("修正排版")) + "</button>");
    }
    if (n.private && !n.journal) chips.push(T('<span class="chip todo" title="不提供給任何 AI，也不會整理進知識庫。可以到「設定」的「一般」更改設定。">不提供給 AI</span>'));
  }
  const fmm = n.text.match(/^---\n([\s\S]*?)\n---/);         // tags, from the note's properties
  const tags = fmm ? (Props.parse(fmm[1]).find(p => /^tags?$/.test(p.key || "") && p.kind === "list") || { items: [] }).items : [];
  const tagHtml = x => '<span class="tag">#' + esc(String(x).replace(/^#/, "")) + "</span>";
  if (tags.length && n.page) chips.push(tags.slice(0, 8).map(tagHtml).join(" ") + moreBtn(tags.slice(8).map(tagHtml), " "));
  const folder = n.path.split("/").slice(0, -1).filter((x, i) => !(i === 0 && x === "raw"));   // the notes folder goes unsaid
  if (!n.journal && folder.length) chips.push("<span>" + esc(folder.join(" / ")) + "</span>");
  return (renamable ? T('<h1 class="renamable" data-act="rename" title="點擊更改名稱">') : "<h1>") + esc(title) + '</h1><div class="meta">' + chips.map(c => '<span class="mc">' + c + "</span>").join("") + "</div>" +
    (n.page && n.page.summary ? '<p class="summary">' + esc(n.page.summary) + "</p>" : "");
}

function bodyHtml(n, full) {
  let { body } = splitFrontmatter(n.text);
  const h1 = body.match(/^\s*# +(.+)\n/);
  if (h1 && n.page && h1[1].trim() === n.page.title) body = body.slice(h1[0].length);
  if (S.pdfTidy && /^---\n[\s\S]*?\npdf:/.test(n.text)) body = tidyPdf(body);
  if (!full && body.length > RENDER_MAX) return md(body.slice(0, RENDER_MAX)) + T('<div class="truncated">內容很長，先顯示前 ') + Math.round(RENDER_MAX / 1000) + T(' 千字。<button data-show-all>顯示全部</button></div>');
  return md(body);
}

function renderView() {
  const v = $("#view"), t = tab();
  if (!t || t.kind !== "chat") parkAI(v);
  v.dataset.tab = t ? String(t.id) : "";
  clearTimeout(renderView.spin);
  if (!t) {
    v.dataset.shown = ""; panelWait++;
    v.innerHTML = '<div class="empty lumen-def" lang="en"><h2>Lumen</h2><p><i>(noun, Latin)</i></p><p>Meaning: <i>“A gentle light that<br>brings clarity or warmth”</i></p></div>';
    $("#panel").innerHTML = T('<div class="panel-empty muted">打開筆記後，這裡會出現連結和建議。</div>');
    return;
  }
  if (t.kind === "guide" || t.kind === "find") { panelWait++; $("#panel").innerHTML = ""; }   // 使用說明 and a search's results are no page: nothing of the last page stays under them (2026-12-13, the user: the links of 「Jev」 under the results)
  if (t.kind === "guide") return NX.guide.render(v, t);   // 使用說明 (guide.js)
  if (t.kind === "find") return renderFind(v, t);           // a search's results
  if (t.kind === "compare" || t.kind === "file") { v.dataset.shown = ""; return t.kind === "compare" ? renderCompare(v, t) : renderFile(v, t); }
  if (t.kind === "chat") { v.dataset.shown = "chat"; return NX.chatView(v); }
  if (t.loading) {   // keep the last note on screen while this one loads; a spinner only if it takes over 400ms
    renderView.spin = setTimeout(() => { if (tab() === t && t.loading) { v.innerHTML = '<p class="muted pad"><span class="spin"></span></p>'; v.dataset.shown = ""; } }, 400);
    return;
  }
  const shown = t.kind + ":" + t.path, isNew = v.dataset.shown !== shown;
  if (t.error) { v.innerHTML = '<p class="muted pad">' + esc(t.error) + "</p>"; return; }
  const n = t.note;
  let tools = "";
  if (n.editable && !t.editing && !S.locked.has(t.path) && !t.peek) { t.editing = true; t.msg = ""; t.editBase = t.editText ?? n.text; }   // editable notes open ready to type in
  if (n.editable) tools = '<div class="note-tools">' + T('<button data-act="more" class="ghost more" title="更多：版本、刪除">⋯</button>') + '<span class="muted save-msg">' + esc(t.msg || (t.editing ? T("修改會自動儲存 · 拖進或貼上檔案會儲存成附件") : "")) + "</span></div>";
  if (t.external) tools += KL('<div class="banner">{0}在別處被更改過，載入新版本會放棄這裡的修改。<button data-act="reload">載入新版本</button></div>', thisOne(t.path));
  else if (t.fork && t.fork.to === t.path) tools += forkBanner(t);
  v.innerHTML = '<div class="note-head">' + headHtml(n, t) + "</div>" + tools +
    (t.editing ? '<div id="editor" class="editor wys" contenteditable="true" spellcheck="false"></div>' : '<article id="note" class="note">' + bodyHtml(n, t.full) + "</article>");
  if (t.editing) {
    const ed = $("#editor");
    Wys.mount(ed, t.editText ?? n.text);
    let native = false;
    ed.addEventListener("input", () => { native = true; }, true);
    Wys.attach(ed, () => { noteChanged(t); if (native) { native = false; return; } ed.dispatchEvent(new InputEvent("input", { bubbles: true })); });   // undo, redo, a tick: told as typing too, so the margin notes see it (2026-12-09 QA: after 全部連過去 and ⌘Z they still said 已連結)
    ed._open = name => { const rel = resolveLink(name) || attachmentRel(name); if (rel) openNote(rel, { newTab: true }); };
    ed.before(Wys.bar(ed, pickAttachments));
  }
  { const c = $(".center"); c.style.overflowAnchor = "none"; clearTimeout(c._anchor); c._anchor = setTimeout(() => { c.style.overflowAnchor = ""; }, 1500);   // the place was measured with the lines that are drawn in after this (properties, organised, the tool line): the browser must not move it for them (2026-12-09 QA: each reload went 7px further down)
    c.scrollTop = t.scroll ?? SCROLL_AT.get(shown) ?? 0; }
  if (n.editable) t.scrollBack = $(".center").scrollTop;   // the tool line (note.js line) comes in after this and would move the place up by its height
  v.dataset.shown = shown;
  if (isNew) v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });   // a different note fades in; opacity only; never blocks clicks or typing
  if (t.renameNow) { t.renameNow = false; startTitleRename(t); }
  if (S.panelFor === t.path) propCard();                    // reading ↔ editing changes what the card offers
  updateAICtx();
}

function renderCompare(v, t) {
  const s = t.s;
  const col = (n, side, card) => {
    if (!n) return '<div class="cmp-col"><p class="muted"><span class="spin"></span></p></div>';
    if (n.error) return '<div class="cmp-col"><p class="muted">' + esc(n.error) + "</p></div>";
    return '<div class="cmp-col" data-side="' + side + '"><div class="cmp-tag">' + side + '</div><div class="note-head">' + headHtml(n) + '</div><article class="note small">' + bodyHtml(n, true) + "</article></div>";
  };
  v.innerHTML = T('<div class="cmp-head">Jev 認為這兩個來源對 <a data-open="') + esc(s.topic.path) + '">' + esc(s.topic.title) + T("</a> 的說法可能互相衝突。兩邊提到它的地方已經標出來。") + T('<button data-act="next-hl">下一處</button></div><div class="cmp">') + col(t.notes[0], "A") + T('<div class="gutter cmp-g" title="拖曳調整，雙擊回到一半"></div>') + col(t.notes[1], "B") + "</div>";
  if (t.notes[0] && t.notes[1]) {
    const names = [s.topic.title, ...(s.topic.aliases || [])];
    v.querySelectorAll(".cmp-col .note").forEach(el => highlight(names, el, false));
  }
}

function fileHead(t, info, ready) {
  const u = "/file?path=" + encodeURIComponent(t.path), [kind] = fileKind(t.path);
  return '<div class="note-head"><h1>' + esc(t.title) + T('</h1><div class="meta"><span class="chip">附件 · ').replace('"meta"', info || ready ? '"meta"' : '"meta f-wait"') + kind + "</span>" +
    (info ? "<span>·</span>" + fmtSize(info.size) : "") + "<span>·</span><span>" + esc(fileFolder(dirOf(t.path))) + "</span>" +
    (info && info.converting ? '<span>·</span><span class="muted">' + T("正在轉成筆記…") + "</span>" : "") + "<span>·</span>" +
    '<a href="' + u + T('" target="_blank" rel="noopener">在新視窗打開</a>') + (kind === T("檔案") ? '<span>·</span><a href="' + u + T('" download>下載</a>') : "") +
    (!S.tree.read_only ? T('<span>·</span><a data-act="delete">刪除</a>') : "") + "</div></div>";
}
// new facts about the open file: only the line under the title is drawn again, so a PDF is not loaded twice
function fileHeadNow(t) {
  const h = $("#view > .note-head"), info = assetsData && assetsData.files.find(f => f.path === t.path); if (tab() !== t || t.kind !== "file" || !h) return;
  if (((info && info.note) || null) !== t.fileNote && fileKind(t.path)[0] === T("網頁")) return renderView();   // a web page turned into a note: its box says so
  h.outerHTML = fileHead(t, info, true);
}

function renderFile(v, t) {
  const u = "/file?path=" + encodeURIComponent(t.path), [kind] = fileKind(t.path);
  const info = assetsData && assetsData.files.find(f => f.path === t.path);
  let body;
  if (kind === T("圖片")) body = '<img class="file-img" src="' + u + '" alt="">';
  else if (kind === "PDF") body = '<iframe class="file-frame" src="' + u + (t.page ? "#page=" + t.page : "") + '"></iframe>';
  else if (kind === T("網頁")) {
    const made = info && info.note;
    body = '<div class="to-note">' + (made
      ? T('<div><strong>已經轉成筆記</strong>：<a class="wl" data-path="') + esc(made) + '">' + esc(baseName(made)) + "</a></div>" +
        T('<div class="muted">網頁的文字已經在那篇筆記裡，這裡是原始網頁的預覽。</div>')
      : T('<div class="to-note-row"><div><strong>這裡只是預覽</strong>：轉成筆記後才能搜尋和整理。</div>') +
        (S.tree.read_only ? "" : T('<button data-act="html2note" class="primary">轉成筆記</button>')) + "</div>") +
      '</div><iframe class="file-frame" sandbox src="' + u + '"></iframe>';
  }
  else if (kind === T("音訊")) body = '<audio controls src="' + u + '"></audio>';
  else if (kind === T("影片")) body = '<video class="file-img" controls src="' + u + '"></video>';
  else if (kind === T("文字")) body = '<iframe class="file-frame text" src="' + u + '"></iframe>';
  else body = T('<p class="muted">這種檔案沒辦法在這裡預覽。</p>');
  v.innerHTML = fileHead(t, info) + '<div class="file-body">' + body + "</div>"; t.fileNote = (info && info.note) || null;
  if (!info) loadAssets(true).then(() => fileHeadNow(t), () => fileHeadNow(t));   // the size is asked for as the page opens; the line waits for it (2026-12-10)
  const cb = CONVERTING.has(t.path) && v.querySelector('[data-act="html2note"]');
  if (cb) { cb.disabled = true; cb.textContent = T("轉換中…"); }
}

function startEdit(focus) {
  const t = tab();
  if (!t || t.kind !== "note" || !t.note || !t.note.editable) return;
  t.peek = false;
  if (!t.editing) { t.editing = true; t.msg = ""; t.editBase = t.editText ?? t.note.text; renderView(); }
  if (focus && $("#editor")) $("#editor").focus();
}
// to reading: save what's left, then show the note as text
async function stopEdit(t) {
  const ed = tab() === t ? $("#editor") : null;
  if (t.editing && ed) t.editText = Wys.value(ed);
  t.editing = false;
  if (t.dirty && !t.external) await saveTab(t);
  if (t.editText != null) t.note = Object.assign({}, t.note, { text: t.editText });
  if (tab() === t) renderView();
}
// back to the text from before this editing session (the menu offers it only when there is something to go back to)
async function revertEdit(t) {
  if (t.editing) {
    const now = $("#editor") ? Wys.value($("#editor")) : liveText(t);
    if (now === t.editBase) return;
    if (!(await dialog(T("回到這次開始編輯前的內容？"), T("<p>之前的內容也可以從「版本」找回。</p>"), T("還原這次編輯"), true))) return;
    t.editText = t.editBase; t.dirty = true; t.editing = false;
    await saveTab(t);
    t.note = Object.assign({}, t.note, { text: t.editText }); renderView();
  } else if (!t.dirty || await dialog(T("放棄還沒儲存的修改？"), "", T("放棄修改"), true)) reloadTab(t);
}
function lockSave() { store.set("locked-notes", [...S.locked]); }
function lockMoved(from, to) { if (S.locked.delete(from)) { S.locked.add(to); lockSave(); } }   // a locked note keeps its lock when renamed or moved
async function toggleLock(t) {
  if (S.locked.has(t.path)) { S.locked.delete(t.path); lockSave(); t.peek = false; renderTabbar(); if (tab() === t) renderView(); }
  else { S.locked.add(t.path); lockSave(); t.peek = false; await stopEdit(t); renderTabbar(); }
}

let RENAMING = null;           // a rename in flight: a save waits for it, so it goes to the new name
let MOVING = null;             // { path, done }: a note being renamed or moved; its saves (autosave too) wait, then go to the new path
function holdSaves(path) {
  let end; const done = new Promise(r => { end = r; });
  MOVING = { path, to: null, done };
  return () => { if (MOVING && MOVING.done === done) MOVING = null; end(); };
}
// after a rename or move, the note on screen keeps its editor: what was typed meanwhile, the undo steps and the caret
// stay (2026-12-10 QA: words typed right after naming a new note were lost when the editor was drawn again from disk)
async function keepEditing(t, fresh) {
  const ed = $("#editor");
  if (fresh) {
    let n; try { n = await api("/api/note?path=" + encodeURIComponent(t.path)); } catch (e) { return; }
    if (tab() !== t || $("#editor") !== ed) return;
    const was = t.note.text;
    t.note = n; t.ver = (t.ver || 0) + 1;
    if (n.text !== was) {                            // the rename changed the file too (its `title:`, links to itself): the same lines change here
      const now = Wys.value(ed), next = carryLines(was, n.text, now);
      if (next !== now) Wys.swap(ed, next);
      if (t.editBase != null) t.editBase = carryLines(was, n.text, t.editBase);
    }
  }
  const h = $("#view > .note-head"), old = h && h.querySelector(":scope > h1, :scope > .title-input");
  if (old) { const x = document.createElement("div"); x.innerHTML = headHtml(t.note, t); old.replaceWith(x.querySelector("h1")); }
  const mini = $("#view .nt-mini"); if (mini) mini.textContent = (($("#view > .note-head h1") || {}).textContent) || "";
  $("#view").dataset.shown = t.kind + ":" + t.path;
  if (liveText(t) !== t.note.text) { if (!t.dirty) { t.dirty = true; t.dirtySince = Date.now(); } autoSave(t); }
  else if (!t.saving) { t.dirty = false; t.dirtySince = null; }
  renderTabbar(); loadPanel(true); if (S.panelFor === t.path) propCard(); updateAICtx();
}
function carryLines(a, b, cur) {   // the lines that changed from a to b, changed the same way in cur; a line cur changed itself stays as typed
  const A = a.split("\n"), B = b.split("\n");
  if (A.length !== B.length) return cur === a ? b : cur;
  const C = cur.split("\n");
  A.forEach((l, i) => { if (l === B[i]) return; const j = C[i] === l ? i : C.indexOf(l); if (j >= 0) C[j] = B[i]; });
  return C.join("\n");
}
async function save() {
  if (RENAMING) await RENAMING.catch(() => {});
  return saveTab(tab());
}
// ---------- autosave: an edited note saves itself AUTOSAVE_IDLE after typing stops, and at least every
// AUTOSAVE_MAX while typing goes on; also when editing ends, the tab is left or closed, or the window loses focus.
// A save never redraws the editor (the caret and undo stay), and never overwrites a note changed elsewhere.
const AUTOSAVE_IDLE = 2000, AUTOSAVE_MAX = 10000;
function liveText(t) {                               // the tab's text now: its editor if it's on screen
  const ed = t.editing && tab() === t ? $("#editor") : null;
  return ed ? Wys.value(ed) : t.editText ?? t.note.text;
}
function noteChanged(t) {
  if (!t.dirty) { t.dirty = true; t.dirtySince = Date.now(); renderTabbar(); }
  clearTimeout(t.autoTimer);
  t.autoTimer = setTimeout(() => autoSave(t), Math.max(0, Math.min(AUTOSAVE_IDLE, t.dirtySince + AUTOSAVE_MAX - Date.now())));
}
function autoSave(t) {
  if (!t.dirty || t.external || !S.tabs.includes(t)) return;
  const ed = t.editing && tab() === t ? $("#editor") : null;
  if (ed && ed._composing) { t.autoTimer = setTimeout(() => autoSave(t), 500); return; }   // mid-word (注音): wait for it
  saveTab(t, true);
}
function showSaveMsg(t) {
  if (tab() !== t) return;
  const m = $(".save-msg");
  if (m && t.editing) m.textContent = t.msg; else renderView();
}
async function saveTab(t, auto) {
  while (t && MOVING && (MOVING.path === t.path || MOVING.to === t.path)) await MOVING.done;   // never to the old name of a note being renamed or moved
  if (!t || t.kind !== "note" || !(t.editing || t.dirty)) return;
  if (t.saving) { t.again = true; return t.saving; }     // one save at a time; the newer text goes next
  clearTimeout(t.autoTimer);
  const text = liveText(t);
  if (t.editing) t.editText = text;
  t.saving = (async () => {
    try {
      const r = await api("/api/save", { path: t.path, text, mtime: t.note.mtime, base: bases(t), fork: T("（你的版本）") });
      if (r.forked) forkedTo(t, text, r);
      else { t.note.text = text; t.note.mtime = r.mtime; t.mine = (t.mine || []).concat(textSig(text)).slice(-20); }
      t.external = false; t.ver = (t.ver || 0) + 1;
      if (liveText(t) === t.note.text) { t.dirty = false; t.dirtySince = null; }
      else t.again = true;                           // typed while it was saving
      const d = new Date();
      t.msg = T(auto ? "已自動儲存 " : "已儲存 ") + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
      renderTabbar(); showSaveMsg(t);
      if (tab() === t && !t.propEdit) propCard();          // not while its form is being typed in
      if (!t.editing) loadPanel(true); else if (tab() === t) syncPanel();   // while writing: names just typed get their dashed line and show under 潛在連結
    } catch (e) {
      t.msg = T("儲存失敗：") + e.message;
      if (e.data && /別處/.test(e.data.error || "")) markExternal(t);
      else showSaveMsg(t);
    } finally {
      t.saving = null;
      if (t.again) { t.again = false; if (t.dirty) noteChanged(t); }
    }
  })();
  return t.saving;
}

// what the tab last read or saved, as the server's text_sig: a save tells it, so a file only written again elsewhere (iCloud) is no conflict
function textSig(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return s.length + ":" + (h >>> 0).toString(16).padStart(8, "0");
}
const bases = t => [textSig(t.note.text)].concat(t.mine || []);   // and what it saved lately: a late copy of its own write coming back (iCloud) is no conflict either
// changed elsewhere while you were typing (2026-12-10, the user: 另存一篇): the server saved your words as a note of their own next to
// it, 「name（你的版本）」, and the file keeps the other version. The tab follows your note with its editor as it is (caret, undo, what is
// typed meanwhile); one sentence above it says so and opens the other.
function forkedTo(t, text, r) {
  const from = t.path, ed = t.editing && tab() === t ? $("#editor") : null;
  t.path = r.path; t.title = baseName(r.path); t.fork = { from, to: r.path };
  t.note = Object.assign({}, t.note, { path: r.path, text: r.text, mtime: r.mtime });
  if (r.text !== text) {                             // its `title:` took the new name: the same line changes here
    if (ed) {
      const now = Wys.value(ed), next = carryLines(text, r.text, now), top = ed._undo && ed._undo[ed._undo.length - 1], redo = ed._redo;
      if (next !== now) Wys.swap(ed, next);
      if (ed._undo) {                                // not an undo step of its own: ⌘Z takes back what you typed, and keeps the new name
        if (ed._undo[ed._undo.length - 1] !== top) ed._undo.pop();
        ed._redo = redo || [];
        for (const st of ed._undo.concat(ed._redo)) st.md = carryLines(text, r.text, st.md);
      }
    }
    else if (t.editText != null) t.editText = carryLines(text, r.text, t.editText);
    if (t.editBase != null) t.editBase = carryLines(text, r.text, t.editBase);
  }
  if (tab() === t) {
    history.replaceState(Object.assign({}, history.state, { path: r.path }), "", "#" + encodeURIComponent(r.path));
    if (ed) { keepEditing(t); const old = $("#view > .banner.fork"); if (old) old.remove(); ed.insertAdjacentHTML("beforebegin", forkBanner(t)); }
    else renderView();
  }
  renderTabbar();
  for (const o of S.tabs) if (o !== t && o.path === from && !o.dirty) reloadTab(o);
  refreshTree();
}
const forkBanner = t => '<div class="banner fork">' + esc(KL("{0}在別處被更改過，你寫的內容另外儲存成「{1}」。", thisOne(t.path), t.title)) + ' <button data-act="open-orig">' + T("打開原檔") + "</button></div>";

// changed elsewhere while this tab has unsaved text and it could not be saved as a note of its own: nothing is saved over it, and
// what you typed stays in the editor (the banner offers the new version)
function markExternal(t) {
  t.external = true; t.msg = T("儲存失敗：") + KL("{0}在別處被更改過，重新載入再修改", thisOne(t.path));
  if (tab() !== t) return;
  const ed = t.editing && $("#editor");
  if (!ed) { renderView(); return; }
  t.editText = Wys.value(ed);                          // the editor stays as it is: caret, undo and the text just typed
  if (!$("#view > .banner")) ed.insertAdjacentHTML("beforebegin", KL('<div class="banner">{0}在別處被更改過，載入新版本會放棄這裡的修改。<button data-act="reload">載入新版本</button></div>', thisOne(t.path)));
  showSaveMsg(t);
}

async function reloadTab(t, look) {
  try {
    const n = await api("/api/note?path=" + encodeURIComponent(t.path));
    if (look) {                                      // the regular look saw the file change: typed meanwhile, it saves (另存一篇 if the words differ);
      if (t.dirty) { saveTab(t, true); return; }     // the same words (iCloud wrote it again): the editor stays as it is, undo too
      if (n.text === t.note.text) { t.note.mtime = n.mtime; t.ver = (t.ver || 0) + 1; return; }
      if ((t.mine || []).includes(textSig(n.text))) { t.dirty = true; t.dirtySince = Date.now(); saveTab(t, true); return; }   // an older save of its own came back late: the newer words go over it again
    }
    Object.assign(t, { note: n, dirty: false, editText: undefined, external: false, ver: (t.ver || 0) + 1 });
    if (t.editing) t.editBase = n.text;
    if (!t.editing || (t.msg || "").startsWith(T("儲存失敗："))) t.msg = "";   // the new version is in: no save failed on it
    if (tab() === t) { renderTabbar(); renderView(); loadPanel(true); }
  } catch (e) {}
}

$("#view").addEventListener("click", e => {
  const att = e.target.closest("a.att");
  if (att) { e.preventDefault(); openNote(att.dataset.file, { newTab: e.metaKey || e.ctrlKey || tab().kind === "compare" }); return; }
  const a = e.target.closest("a.wl");
  if (a && a.dataset.path) { e.preventDefault(); openNote(a.dataset.path, { newTab: e.metaKey || e.ctrlKey || tab().kind === "compare" }); return; }
  const o = e.target.closest("[data-open]");
  if (o) { openNote(o.dataset.open, { newTab: true }); return; }
  if (e.target.closest("[data-show-all]")) { tab().full = true; renderView(); return; }
  const pk = tab();
  if (pk && pk.peek && e.target.closest("#note") && !e.target.closest("a, button") && !String(getSelection())) { startEdit(true); return; }   // marks shown from the right column: a click goes back to typing
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const t = tab();
  const act = b.dataset.act;
  if (act === "save") save();
  else if (act === "reload") reloadTab(t);
  else if (act === "open-orig") { const f = t.fork && t.fork.from; t.fork = null; b.closest(".banner").remove(); if (f) openNote(f, { newTab: true }); }
  else if (act === "next-hl") nextHighlight();
  else if (act === "delete") deleteFile(t.path);
  else if (act === "more") {
    const r = b.getBoundingClientRect();
    const ed = $("#editor"), back = t.editing ? (ed ? Wys.value(ed) : liveText(t)) !== t.editBase : t.dirty;
    const lk = S.locked.has(t.path);
    const sel = getSelection(), at = ed && sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null, hid = NX.lineMore().concat(t.editing ? NX.hiddenTools().map(x => ({ label: x.title, fn: () => { if (at) { ed.focus({ preventScroll: true }); sel.removeAllRanges(); sel.addRange(at); } x.click(); } })) : []);   // what the line has no room for
    showMenu(null, r.bottom + 4, hid.concat(hid.length ? [null] : [], [{ label: (lk ? "✓ " : "") + T("鎖定（唯讀）"), fn: () => toggleLock(t) }, null], back ? [{ label: t.editing ? T("還原這次編輯") : T("放棄修改"), fn: () => revertEdit(t) }] : [],
      [{ label: T("以前的版本…"), fn: () => showHistory(t.path) }, { label: T("移到垃圾桶"), fn: () => deleteFile(t.path) }]), [r.right, r.bottom]);
  }
  else if (act === "history") showHistory(t.path);
  else if (act === "rename") startTitleRename(t);
  else if (act === "pdf-layout") { S.pdfTidy = !S.pdfTidy; store.set("pdf-tidy", S.pdfTidy); renderView(); }
  else if (act === "html2note") htmlToNote(t.path, b);
});

document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); save(); }
  if ((e.metaKey || e.ctrlKey) && e.key === "w" && tab()) { e.preventDefault(); closeTab(S.active); }
});
window.addEventListener("blur", () => { const t = tab(); if (t && t.dirty && !t.external) saveTab(t, true); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { const t = tab(); if (t && t.dirty && !t.external) saveTab(t, true); } });
window.addEventListener("beforeunload", e => {
  for (const t of S.tabs) {                          // a last try for unsaved notes (small ones fit a keepalive request)
    if (!t.dirty || t.external || t.kind !== "note") continue;
    try { fetch("/api/save", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
                               body: JSON.stringify({ path: t.path, text: liveText(t), mtime: t.note.mtime, base: bases(t), fork: T("（你的版本）") }) }); } catch (err) {}
  }
  if (S.tabs.some(t => t.dirty) && !QUIT.going) { e.preventDefault(); e.returnValue = ""; }
});

// The desktop app (main.rs older_lumen) calls this when the Lumen an update replaced still runs beside this one (an
// update from 0.4.2 or before could leave it): one sentence and 好, then the app ends the old one (/__lumen/older-ok).
// Esc or a press outside closes it the same way: the old one ends either way.
window.lumenOlderClosing = function () {
  dialog(T("更新完成"), "<p>" + esc(T("舊的 Lumen 視窗會關閉。")) + "</p>", T("好")).then(() => location.assign("/__lumen/older-ok"));
  $("#modal-cancel").hidden = true;
};

// The desktop app (src-tauri/src/main.rs) calls lumenBeforeQuit() when its window is closed or ⌘Q is pressed, and
// quits on "quit". On "ask", Lumen first saves the notes it can, asks here if AI work is running or a note is still
// unsaved, and opens /__lumen/quit to go on (QUIT.go), which the app takes as quitting. In a browser nothing calls it.
const QUIT = { asking: false, going: false, go: () => location.assign("/__lumen/quit") };
function aiBusy() {                                  // synchronous on purpose: the app waits for the answer
  try { const x = new XMLHttpRequest(); x.open("GET", "/api/busy", false); x.send(); return x.status === 200 && JSON.parse(x.responseText).ai > 0; }
  catch (err) { return false; }
}
window.lumenBeforeQuit = function () {
  if (QUIT.asking) return "ask";
  const ai = aiBusy();
  if (!ai && !S.tabs.some(t => t.dirty)) return "quit";
  QUIT.asking = true;
  (async () => {
    for (const t of S.tabs) if (t.dirty && !t.external) { try { await saveTab(t, true); } catch (err) {} }
    const dirty = S.tabs.some(t => t.dirty), ai2 = ai && aiBusy();
    const go = !dirty && !ai2 || await dialog(T("關閉 Lumen？"), (ai2 ? T("<p>AI 還在處理，關閉後會停止。</p>") : "") +
      (dirty ? T("<p>有筆記還沒儲存，關閉會放棄這些修改。</p>") : ""), T("關閉"), true);
    QUIT.asking = false;
    if (go) { QUIT.going = true; QUIT.go(); }
  })();
  return "ask";
};
// the desktop app saved a download (exports, 下載): where it went
window.lumenSaved = function (name, ok) {
  toast(ok ? KL("「{0}」已儲存到「下載」資料夾。", name) : T("檔案沒有儲存成功，請再下載一次。"));
};
// The desktop app's own words follow Lumen's language: 結束 Lumen (Quit Lumen in a Mac's app menu, the taskbar button's
// menu on Windows). On Windows the page gives the keys a Mac's menu gives: Ctrl+Q quits as ⌘Q does (asking first, as
// above), and Ctrl+W with no tab open puts Lumen away as the close button does (minimized to its taskbar button).
const SHELL = window.__TAURI_INTERNALS__;
if (SHELL) SHELL.invoke("set_labels", { quit: T("結束 Lumen"), lang: LANG }).catch(() => {});
document.addEventListener("keydown", e => {
  if (!SHELL || KEY_MAC || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === "q") { e.preventDefault(); if (lumenBeforeQuit() === "quit") { QUIT.going = true; QUIT.go(); } }
  else if (k === "w" && !tab()) { e.preventDefault(); SHELL.invoke("close_window").catch(() => {}); }
});

// ---------- attachments: drop or paste files into a note

function fileToBase64(file) {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => bad(r.error);
    r.readAsDataURL(file);
  });
}

async function attach(files) {
  const t = tab();
  if (!t || t.kind !== "note" || !t.note) return;
  if (!t.note.editable) { toast(t.note.raw ? T("唯讀模式，不能加上附件。") : T("知識庫的頁面是 AI 寫的，附件請加在資料夾的筆記或附件。")); return; }
  const links = [];
  for (const f of files) {
    try {
      const r = await api("/api/attach", { name: f.name || "pasted.png", data: await fileToBase64(f) });
      TREE.images[r.name.toLowerCase()] = r.path; assetsData = null;
      if (typeof r.pdf_tool === "boolean") setTimeout(() => offerPdfSetup([r.path], r.pdf_tool), 4000);
      links.push((r.image ? "![[" : "[[") + r.name + "]]");
    } catch (e) { toast(T("「") + f.name + T("」儲存失敗：") + e.message); }
  }
  if (!links.length) return;
  const ins = links.join("\n");
  if (t.editing) {
    const ed = $("#editor");
    ed.focus();
    Wys.insertMd(ed, ins);
    toast(T("附件儲存好了，連結插在游標處，會自動儲存。"));
  } else {
    if (t.dirty) { toast(T("先儲存或放棄修改，再加上附件。")); return; }
    t.editing = true; t.editText = t.note.text.replace(/\s*$/, "") + "\n\n" + ins + "\n"; t.dirty = true;
    renderTabbar(); renderView(); await save(); t.editing = false; renderView();
    toast(T("附件儲存好了，連結加在筆記最後。"));
  }
}

// the editor's 📎 button: pick images or files; they go in as attachments at the caret
let PICK_RANGE = null;
function pickAttachments() {
  const s = getSelection();
  PICK_RANGE = s.rangeCount && $("#editor") && $("#editor").contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
  const inp = document.createElement("input");
  inp.type = "file"; inp.multiple = true;
  inp.addEventListener("change", () => {
    if (PICK_RANGE) { const s2 = getSelection(); s2.removeAllRanges(); s2.addRange(PICK_RANGE); }
    if (inp.files.length) attach([...inp.files]);
  });
  inp.click();
}

const view = $("#view");
// a file dragged over: the frame shows while it is over the view, and goes whenever the drag ends anywhere
// (leaving from a child, leaving the window, dropping outside or pressing Esc used to leave it on)
let dropN = 0; const dropOff = () => { dropN = 0; view.classList.remove("drop"); }, isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
view.addEventListener("dragenter", e => { if (isFiles(e)) { dropN++; view.classList.add("drop"); } });
view.addEventListener("dragover", e => { if (isFiles(e)) { e.preventDefault(); view.classList.add("drop"); } });
view.addEventListener("dragleave", e => { if (isFiles(e) && --dropN <= 0) dropOff(); });
document.addEventListener("dragleave", e => { if (!e.relatedTarget) dropOff(); });
for (const ev of ["drop", "dragend"]) document.addEventListener(ev, dropOff);
addEventListener("blur", dropOff);
view.addEventListener("drop", e => {
  dropOff();
  if (!e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault(); attach([...e.dataTransfer.files]);
});
view.addEventListener("paste", e => {
  const files = [...(e.clipboardData ? e.clipboardData.files : [])];
  if (files.length && e.target.closest && e.target.closest("#editor")) { e.preventDefault(); attach(files); }
});

// ---------- highlight names in a note

let hlIndex = -1;
const scrollMotion = () => "smooth";
function highlight(names, root, scroll = true) {
  root = root || $("#note");
  if (!root) return 0;
  root.querySelectorAll("mark.hl").forEach(m => m.replaceWith(document.createTextNode(m.textContent)));
  root.normalize();
  const words = [...new Set(names.filter(w => w && w.length >= 2).map(foldAt))].sort((a, b) => b.length - a.length);   // 马斯克 lights 馬斯克 too
  if (!words.length) return 0;
  const rx = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")).join("|"), "gi");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let first = null, count = 0;
  for (const node of nodes) {
    const tx = node.nodeValue, fx = foldAt(tx); rx.lastIndex = 0;   // matched folded, cut from the text as written (same places)
    if (!rx.test(fx)) continue;
    rx.lastIndex = 0;
    const frag = document.createDocumentFragment(); let last = 0, m;
    while ((m = rx.exec(fx))) {
      frag.append(tx.slice(last, m.index));
      const mark = document.createElement("mark"); mark.className = "hl"; mark.textContent = tx.slice(m.index, m.index + m[0].length);
      frag.append(mark); first = first || mark; count++; last = m.index + m[0].length;
    }
    frag.append(tx.slice(last)); node.replaceWith(frag);
  }
  hlIndex = 0;
  if (first && scroll) first.scrollIntoView({ behavior: scrollMotion(), block: "center" });
  return count;
}
function nextHighlight() {
  const marks = [...document.querySelectorAll("#view mark.hl")];
  if (!marks.length) return;
  hlIndex = (hlIndex + 1) % marks.length;
  marks[hlIndex].scrollIntoView({ behavior: scrollMotion(), block: "center" });
}

// ============================================================ right panel

function mentionRow(m) {
  const no = m.refers != null && m.refers <= 0.2;
  return '<div class="mention' + (no ? " no" : "") + (m.linked ? "" : " un") + '" data-path="' + esc(m.path) + '" data-names="' + esc(JSON.stringify([m.title, ...(m.aliases || []), ...m.matched])) +
    '"><span class="w' + (m.weight != null ? " w" + m.weight : "") + '"></span><span><span class="t">' + esc(m.title) + '</span> <span class="muted">' + esc(TYPE_ZH[m.type] || "") +
    '</span><span class="s">' + esc(m.summary) + '</span></span><span class="x">×' + m.n + "</span></div>";
}

// 是真的衝突，記到〇〇 (2026-12-09): Lumen's AI writes the conflict on the topic page (both claims, with their sources);
// once it is there the server no longer lists the pair (jev.noted). While a run for it is on, or after it, the button is gone.
const recording = key => AI.turns.some(t => t.kind === "agent" && t.task === "contradiction" && t.key === key && !t.undone && !["error", "cancelled", "stopped"].includes(t.status));
function suggestionCard(s) {
  const rec = S.tree && !S.tree.read_only && !recording(s.key) ? '<button data-record="' + esc(s.key) + '">' + KL("是真的衝突，記錄到「{0}」", esc(s.topic.title)) + "</button>" : "";
  return '<div class="card contra" data-key="' + esc(s.key) + T('"><div class="kind">可能衝突') + '</div><div class="body">' +
    '<a data-path="' + esc(s.a.path) + '">' + esc(s.a.title) + T('</a> 和 <a data-path="') + esc(s.b.path) + '">' + esc(s.b.title) + T("</a> 對 ") +
    '<a data-path="' + esc(s.topic.path) + '">' + esc(s.topic.title) + T("</a> 的說法可能衝突。</div>") +
    '<div class="acts"><button data-compare="' + esc(s.key) + T('">並排比較</button><button data-dismiss="') + esc(s.key) + T('">看過，沒問題</button>') + rec + "</div></div>";
}

function recordedCard(r) {
  const label = { contradiction: T("已記錄的衝突"), positions: T("不同看法（立場）"), question: T("待解的問題") }[r.kind] || r.kind;
  return '<div class="card ' + (r.kind === "contradiction" ? "contra" : "positions") + '"><div class="kind">' + label + '</div><details><summary>' + inline(r.title) + "</summary><div>" + md(r.text) + "</div></details></div>";
}

let panelData = null;
async function loadPanel(force) {
  const t = tab(), el = $("#panel");
  if (!t || t.kind === "chat" || t.kind === "guide" || t.kind === "find") return;
  if (t.kind === "compare") { renderComparePanel(t); return; }
  if (t.kind === "file") { renderFilePanel(t); return; }
  if (!t.note) { panelSpin('<p class="muted"><span class="spin"></span></p>'); return; }
  const path = t.path;
  if (!force && S.panelFor === path && panelData) return renderPanel(panelData);
  panelSpin(T('<p class="muted"><span class="spin"></span> 正在搜尋連結…</p>'));
  let p;
  try { p = await api("/api/panel?path=" + encodeURIComponent(path)); }
  catch (e) { panelWait++; el.innerHTML = '<p class="muted">' + esc(e.message) + "</p>"; return; }
  if (!tab() || tab().path !== path) return;
  S.panelFor = path; panelData = p;
  renderPanel(p);
  if (mine(path) && VIEW.side && !p.checked && !p.private && jevUsable() && p.mentions.length && !S.checking.has(path) && !(Date.now() - (S.checkFail.get(path) || 0) < CHECK_PAUSE)) runCheck(path);
}

// the pages changed while a note is open: its panel and status line follow, quietly (no spinner, no Jev).
// Writing goes on undisturbed; with the cursor inside the panel itself it waits for the next poll.
async function syncPanel() {
  const t = tab(); S.panelStale = false;
  if (!t || t.kind !== "note" || !t.note || (window.NX && NX.home() && !NX.split())) { S.panelFor = null; return; }   // not on screen: read again when it is
  const at = document.activeElement, box = at && at.closest("#panel, #nx-prop, .prop-card");
  if (box && at.matches("input, textarea, select, [contenteditable]")) { S.panelStale = true; return; }
  let p; try { p = await api("/api/panel?path=" + encodeURIComponent(t.path)); } catch (e) { S.panelStale = true; return; }
  if (tab() !== t) return;
  S.panelFor = t.path; panelData = p; renderPanel(p);
}

async function renderFilePanel(t) {
  const el = $("#panel");
  panelSpin('<p class="muted"><span class="spin"></span></p>');
  try { await loadAssets(true); } catch (e) { panelWait++; el.innerHTML = '<p class="muted">' + esc(e.message) + "</p>"; return; }
  if (tab() === t) panelWait++;
  if (tab() !== t) return;
  const f = assetsData.files.find(x => x.path === t.path);
  const used = f ? f.used_by : [];
  el.innerHTML = T('<h3>用到這個附件的筆記 <span class="n">') + used.length + "</span></h3>" +
    (used.length ? '<div class="linklist">' + used.map(p => '<a data-path="' + esc(p) + '">' + esc(baseName(p)) + "</a>").join("") + "</div>"
      : T('<div class="note-line">沒有筆記連結到它，把它拖進一篇筆記就會加上連結。</div>')) +
    T('<div class="note-line" style="margin-top:16px">附件不提供給 Jev，也不會拿來搜尋連結。</div>');
  fileHeadNow(t);      // size now known
}

function renderComparePanel(t) {
  panelWait++;
  const s = t.s;
  $("#panel").innerHTML = T("<h3>正在比較</h3>") + suggestionCard(s).replace('<button data-compare="' + esc(s.key) + T('">並排比較</button>'), "") +
    '<div class="note-line">' + T("真的衝突就記錄下來，不是的話按「看過，沒問題」。") + "</div>";
}

function renderPanel(p) {
  panelWait++;
  const el = $("#panel"), isRaw = mine(p.path);
  let html = "";
  const sec = n => { html += (html ? "</div>" : "") + '<div class="psec" data-sec="' + n + '">'; };
  sec("suggest");
  if (p.suggestions.length || p.stale) html += T('<h3>建議 <span class="n">') + (p.suggestions.length || "") + "</span></h3>";   // nothing to see: no section
  html += p.suggestions.map(suggestionCard).join("");
  if (p.stale) html += T('<div class="note-line">有些判斷已經過時，下次檢查知識庫時會重新判斷。</div>');
  sec("recorded");                                           // its own part: on a Lumen page the 旁註 puts it first (assist.js body)
  if (p.recorded && p.recorded.length) html += T("<h3>這個頁面記錄的不同說法</h3>") + p.recorded.map(recordedCard).join("");

  sec("organized");
  if (isRaw) {
    if (p.organized) {
      html += T('<h3>已整理成</h3><div class="linklist"><a data-path="') + esc(p.organized.source.path) + '"><strong>' + esc(p.organized.source.title) + "</strong></a></div>";
      if (p.organized.pages.length) html += T('<div class="note-line">累積到 ') + p.organized.pages.length + T(' 個概念・人物頁面：</div><div class="linklist">') +
        p.organized.pages.slice(0, 30).map(c => '<a data-path="' + esc(c.path) + '">' + esc(c.title) + "</a>").join("") + "</div>";
    } else if (!p.private) {
      html += T('<h3>還沒整理</h3><div class="note-line">') + (p.triage ? jevSays(p.triage) : T("Jev 還沒看過這篇筆記。")) +
        "</div>" + triageExplain(p.triage) + (!S.tree || S.tree.read_only ? "" : '<div class="ai-acts"><button data-ingest-note="' + esc(p.path) + '">' + ingestLabel(p.path) + "</button></div>");
    }
  }

  sec("atts");
  const atts = noteAttachments(tab() && tab().note ? tab().note.text : "");
  if (atts.length) html += T('<h3>用到的附件 <span class="n">') + atts.length + '</span></h3><div class="linklist">' +
    atts.map(a => '<a data-path="' + esc(a) + '">' + fileKind(a)[1] + " " + esc(a.split("/").pop()) + "</a>").join("") + "</div>";

  const unlinked = p.mentions.filter(m => !m.linked), linked = p.mentions.filter(m => m.linked);
  sec("links");
  html += T('<h3>潛在連結 <span class="n">') + (unlinked.length || "") + "</span></h3>" +
    (unlinked.length ? T('<div class="note-line help">筆記中寫到了知識庫這些頁面的名稱，但還沒加上連結。</div>') : "");
  if (isRaw) {
    if (p.private) html += T('<div class="banner">不提供給 Jev，只看字面：出現頁面的名稱就列出來。</div>');
    else if (S.checking.has(p.path)) html += T('<div class="banner ok"><span class="spin"></span> Jev 正在判斷每個名稱是不是真的指那個頁面…</div>');
    else if (!p.checked && unlinked.length) html += T('<div class="note-line">目前只比對名稱，同名但意思不同的也會列出。</div>') +
      (jevUsable() ? T('<div class="note-line"><a id="check-now">請 Jev 判斷</a></div>') : "");
  }
  else html += unlinked.filter(m => !(m.refers != null && m.refers <= 0.2)).slice(0, 60).map(mentionRow).join("");   // Jev said no: not listed
  sec("linked");
  if (linked.length) html += T('<h3>已連結 <span class="n">') + linked.length + "</span></h3>" + linked.slice(0, 40).map(mentionRow).join("");
  sec("backlinks");
  if (p.backlinks) html += T('<h3>誰連結到這個頁面 <span class="n">') + p.backlinks.length + '</span></h3><div class="linklist">' +
    p.backlinks.slice(0, 80).map(c => '<a data-path="' + esc(c.path) + '">' + esc(c.title) + "</a>").join("") + (p.backlinks.length > 80 ? KL('<div class="note-line">…還有 {0} 個頁面</div>', p.backlinks.length - 80) : "") + "</div>";
  html += T('<p class="note-line help" style="margin-top:24px">點擊一列，會在筆記裡標出這個名稱。</p>');
  html += "</div>";
  el.innerHTML = html;
  const c = $("#check-now");
  if (c) c.onclick = () => runCheck(p.path);
  propCard();
}

// ---------- your note's properties as a card at the top of 這篇筆記 (prototype pick 側邊卡, 2026-11-28)
// Names lead somewhere: the author to their page in the knowledge base, the book to its note, the pages into the PDF.
// 修改 turns the card into the form; it edits the editor's own properties block (hidden in the note), so changes save
// and undo like any other edit.
const propLink = v => { const m = String(v || "").match(/^\[\[([^\]|#^]+)(?:\|([^\]]*))?\]\]$/); return m ? { path: m[1].trim(), name: (m[2] || m[1].split("/").pop()).trim() } : null; };
function propRows(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return "";
  const P = {};
  for (const p of Props.parse(m[1])) if (p.key) P[p.key] = p.kind === "list" ? p.items : p.kind === "text" ? p.value : null;
  const list = k => [].concat(P[k] || []).map(x => String(x).replace(/^\[\[|\]\]$/g, "").trim()).filter(Boolean);
  const few = (xs, html, sep) => xs.slice(0, 3).map(html).join(sep) + moreBtn(xs.slice(3).map(html), sep);   // a long list: three, then "+22"
  const person = a => {
    const pg = ((S.tree || {}).pages || []).find(x => x.type === "entity" && (x.title === a || (x.aliases || []).includes(a)));
    return pg ? '<button class="prop-link" data-prop-open="' + esc(pg.path) + '" title="' + esc(T("打開知識庫裡的人物頁面")) + '">' + esc(a) + "</button>"
      : '<span title="' + esc(T("知識庫還沒有這個人的頁面")) + '">' + esc(a) + "</span>";
  };
  const book = propLink(P.book), pdfL = propLink(P.pdf) || (P.pdf ? { path: String(P.pdf) } : null);
  const pdf = pdfL ? (pdfL.path.includes("/") ? pdfL.path : attachmentRel(pdfL.path)) : null;
  const pages = P.pages ? String(P.pages) : "", first = parseInt(pages, 10) || 1;
  const url = [].concat(P.source || [], P.url || []).find(v => /^https?:\/\//.test(v));
  const row = (k, v) => v ? "<dt>" + esc(T(k)) + "</dt><dd>" + v + "</dd>" : "";
  return row("作者", few(list("author"), person, T("、"))) +
    row("書", book ? '<button class="prop-link" data-prop-open="' + esc(book.path.endsWith(".md") ? book.path : book.path + ".md") + '" title="' + esc(T("打開整本書的筆記")) + '">' + esc(book.name) + "</button>" : "") +
    row("頁碼", pages ? (pdf ? '<button class="prop-link" data-prop-pdf="' + esc(pdf) + '" data-page="' + first + '" title="' + esc(T("打開 PDF 的第 {n} 頁").replace("{n}", first)) + '">p.' + esc(pages) + "</button>" : "p." + esc(pages)) : "") +
    row("PDF", pdf && !pages ? '<button class="prop-link" data-prop-pdf="' + esc(pdf) + '" data-page="1">' + esc(baseName(pdf)) + "</button>" : "") +
    row("發佈日期", few(list("published"), esc, T("、"))) +
    row("建立日期", few(list("created"), esc, T("、"))) +
    row("來源", url ? '<a class="prop-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)) + "</a>" : "") +
    row("別名", few(list("aliases"), esc, T("、"))) +
    row("標籤", few(list(P.tags ? "tags" : "tag"), x => '<span class="tag">#' + esc(x.replace(/^#/, "")) + "</span>", " ")) +
    row("說明", P.description ? esc(String(P.description)) : "");
}
function propCard() {
  const el = $("#panel"), t = tab();
  if (!el) return;
  const old = el.querySelector(".prop-card"); if (old) old.remove();
  if (!t || t.kind !== "note" || !t.note || t.note.page) return;
  const canEdit = t.editing && $("#editor");
  if (!canEdit) t.propEdit = false;
  const rows = t.propEdit ? "" : propRows(liveText(t));
  if (!rows && !canEdit) return;                            // reading a note without properties: no card
  const btn = canEdit ? '<button type="button" class="prop-edit">' + esc(t.propEdit ? T("完成") : T("修改")) + "</button>" : "";
  el.insertAdjacentHTML("afterbegin", '<div class="prop-card' + (t.propEdit ? " editing" : "") + '"><div class="prop-head"><h3>' + esc(T("屬性")) + "</h3>" + btn + "</div>" +
    (t.propEdit ? '<div class="prop-form"></div>' : rows ? "<dl>" + rows + "</dl>" : '<p class="muted prop-none">' + esc(T("沒有屬性")) + "</p>") + "</div>");
  if (t.propEdit) {                                         // the form: the editor's own properties block, seen from here
    const ed = $("#editor"), fm = Wys.propsBlock(ed), box = el.querySelector(".prop-form");
    fm._pp.open = true; fm._pp.raw = false;
    fm._pp.props = fm._pp.props.filter(p => !(p.isNew && !p.key && !p.named));   // a name that was never typed doesn't pile up
    Props.mount(box, "", { state: fm._pp, before: () => fm._ppBefore(), after: () => fm._ppAfter(), open: name => ed._open && ed._open(name) });
    if (!fm._pp.props.some(p => p.key)) { const nb = box.querySelector(".pp-new"); if (nb) nb.click(); }   // none yet: start the first
  }
}
function propEdit(on) {
  const t = tab(); if (!t) return;
  t.propEdit = on;
  if (on && rightHidden()) showRight("note"); else if (on && S.rtab !== "note") showRight("note");
  propCard();
}
async function openPdfAt(rel, page) {
  await openNote(rel, { newTab: true });
  const t = S.tabs.find(x => x.path === rel);
  if (t && t.page !== page) { t.page = page; if (tab() === t) renderView(); }
}
document.addEventListener("click", e => {
  const o = e.target.closest("[data-prop-open]"); if (o) { openNote(o.dataset.propOpen, { newTab: e.metaKey || e.ctrlKey }); return; }
  const p = e.target.closest("[data-prop-pdf]"); if (p) { openPdfAt(p.dataset.propPdf, +p.dataset.page); return; }
  if (e.target.closest(".prop-edit")) propEdit(!tab().propEdit);
});

function noteAttachments(text) {
  const out = new Set();
  for (const m of text.matchAll(/\[\[([^\]|#^]+)/g)) {
    const rel = TREE.images[m[1].trim().split("/").pop().toLowerCase()];
    if (rel) out.add(rel);
  }
  return [...out];
}

const CHECK_PAUSE = 5 * 60 * 1000;   // after Jev fails on a note, wait this long before checking it again by itself (the button still checks now)
async function runCheck(path) {
  S.checking.add(path);
  if (tab() && tab().path === path && panelData) renderPanel(panelData);
  let err = null;
  try { const r = await api("/api/check", { path }); if (r.asked && !r.answered) err = T("Jev 這次沒有回應，請再試一次。"); } catch (e) { err = e.message; }
  S.checking.delete(path);
  if (err) S.checkFail.set(path, Date.now()); else S.checkFail.delete(path);   // a failed check is not run again by itself for CHECK_PAUSE: the panel reloading after it would ask again at once, forever
  if (tab() && tab().path === path) {
    await loadPanel(true);
    if (err) $("#panel").insertAdjacentHTML("afterbegin", jevSpent(err) ? '<div class="banner">' + esc(JEV_SPENT()) + T("先列出名稱相同的頁面。") + "</div>" : T('<div class="banner">Jev 沒有回應：') + esc(err) + T("。先列出名稱相同的頁面。</div>"));
  }
}

$("#panel").addEventListener("click", async e => {
  const ing = e.target.closest("[data-ingest-note]");
  if (ing) { startAgent("ingest", { path: ing.dataset.ingestNote }); return; }
  const rec = e.target.closest("[data-record]");
  if (rec) { const k = rec.dataset.record, t = tab(), s = t && t.kind === "compare" && t.s.key === k ? t.s : ((panelData || {}).suggestions || []).find(x => x.key === k);
    if (s) { startAgent("contradiction", { key: k }); rec.closest(".acts").querySelectorAll("[data-record]").forEach(x => x.remove()); } return; }
  const cmp = e.target.closest("[data-compare]");
  if (cmp) { const s = panelData.suggestions.find(x => x.key === cmp.dataset.compare); if (s) openCompare(s); return; }
  const dis = e.target.closest("[data-dismiss]");
  if (dis) {
    await api("/api/dismiss", { key: dis.dataset.dismiss });
    const card = dis.closest(".card"); card.style.opacity = .45;
    card.querySelector(".acts").innerHTML = T('<span class="muted" style="font-size:12px">已略過，不會再出現。</span> <button data-undo="') + esc(dis.dataset.dismiss) + T('">復原</button>');
    return;
  }
  const undo = e.target.closest("[data-undo]");
  if (undo) { await api("/api/dismiss", { key: undo.dataset.undo, undo: true }); loadPanel(true); return; }
  const a = e.target.closest("a[data-path]");
  if (a) { openNote(a.dataset.path, { newTab: e.metaKey || e.ctrlKey || (tab() && tab().kind === "compare") }); return; }
  const m = e.target.closest(".mention");
  if (m) {
    if (e.target.closest(".t")) { openNote(m.dataset.path, { newTab: e.metaKey || e.ctrlKey }); return; }
    const ct = tab();
    if (ct && ct.editing) { ct.peek = true; await stopEdit(ct); }   // marks need the reading view; a click in the note goes back to editing
    if (!highlight(JSON.parse(m.dataset.names))) openNote(m.dataset.path, { newTab: e.metaKey || e.ctrlKey });
  }
});

// ============================================================ search

// While typing: titles, aliases (Chinese names included) and note names, matched in the browser with
// Traditional folded to Simplified, best matches first. Enter (or the last row) searches page contents.
const input = $("#search"), quick = $("#quick");
let quickSel = -1, T2S = {}, QINDEX = [];
api("/api/t2s").then(t => { T2S = t; buildQuickIndex(); markLinks(); }).catch(() => {});
const fold = s => { s = s.toLowerCase(); let o = ""; for (const c of s) o += T2S[c] || c; return zhTerms(o); };
// the same fold where a place in the text matters (the name found in a sentence, a name lit in a note): a character whose
// other form is longer in the page's code units (a rare one) stays as it is, so every place stays put; case is kept
const foldAt = s => { let o = ""; for (const c of s) { const f = T2S[c]; o += f && f.length === c.length ? f : c; } return zhTerms(o); };
// then mainland wording to Taiwan wording (信息 → 資訊, 軟件 → 軟體; tools/zh_terms.json, as wiki.zh): the longest listed word
// at each place, by its first character; a word and its other form are the same length, so places stay put
let ZHT = null;
function zhTerms(s) {
  if (!ZHT || ZHT.t !== T2S) {
    ZHT = new Map(); ZHT.t = T2S;
    const t = T2S.terms || {};
    for (const k in t) if (k.length === t[k].length) { const a = ZHT.get(k[0]) || []; a.push([k, t[k]]); ZHT.set(k[0], a); }
    for (const a of ZHT.values()) a.sort((x, y) => y[0].length - x[0].length);
  }
  if (!ZHT.size) return s;
  let o = "", i = 0, from = 0;
  while (i < s.length) {
    const a = ZHT.get(s[i]), w = a && a.find(x => s.startsWith(x[0], i));
    if (w) { o += s.slice(from, i) + w[1]; i += w[0].length; from = i; } else i++;
  }
  return from ? o + s.slice(from) : s;
}
// A date typed as 3/12, 3-12, 3.12, 3月 (a month, any year), 3月12日, 3月12號, 3월 12일, Mar 12, 12 March, 2026/3/12, 2026年3月12日, 2026-03 or 2026年3月
// gives a test for journal file names (they start with YYYY-MM-DD); anything else gives null. Only the name is read.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function journalDay(s) {
  const t = s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  let y = 0, m = 0, d = 0, x;
  if ((x = t.match(/^(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*(?:[\/\-.月]\s*(\d{1,2})\s*[日號号일]?|月|월)?$/))) [y, m, d] = [+x[1], +x[2], +(x[3] || 0)];
  else if ((x = t.match(/^(\d{1,2})\s*[\/\-.月월]\s*(\d{1,2})\s*[日號号일]?$/))) [m, d] = [+x[1], +x[2]];
  else if ((x = t.match(/^(\d{1,2})\s*[月월]$/))) m = +x[1];   // 3月: that month in every year
  else if ((x = t.match(/^([a-z]{3})[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?$/)) && MON[x[1]]) [m, d, y] = [MON[x[1]], +x[2], +(x[3] || 0)];
  else if ((x = t.match(/^(\d{1,2}) ([a-z]{3})[a-z]*\.?(?:,? (\d{4}))?$/)) && MON[x[2]]) [d, m, y] = [+x[1], MON[x[2]], +(x[3] || 0)];
  else return null;
  if (m < 1 || m > 12 || d > 31) return null;
  const p2 = n => String(n).padStart(2, "0"), md = "-" + p2(m) + (d ? "-" + p2(d) : "");
  return name => { const n = name.slice(0, 10); return /^\d{4}-\d{2}-\d{2}/.test(name) && (y ? n.startsWith(y + md) : n.slice(4, 4 + md.length) === md); };
}

function buildQuickIndex() {
  if (!S.tree) return;
  QINDEX = S.tree.pages.map(p => ({ path: p.path, title: p.title, type: p.type, kind: "wiki",
    keys: [p.title, ...(p.aliases || [])].map(k => [fold(k), k]) }));
  for (const f of S.tree.raw) {
    const n = baseName(f.path);
    QINDEX.push({ path: f.path, title: n, kind: inJournal(f.path) ? "journal" : "raw", done: f.done, d: f.d, keys: [[fold(n), n]] });
  }
}

function quickScore(e, q) {
  let best = 0, via = null;
  for (const [k, orig] of e.keys) {
    const i = k.indexOf(q);
    if (i < 0) continue;
    let sc = k === q ? 100 : i === 0 ? 80 : /[\s\-_(（,.:：、·'"]/.test(k[i - 1]) ? 65 : 40;
    sc -= Math.min(k.length, 60) / 10;                         // shorter names first
    if (sc > best) { best = sc; via = orig; }
  }
  if (!best) return null;
  if (e.kind === "wiki") best += e.type === "source" ? 2 : 6;     // concept / person pages before sources
  return { e, score: best, via: via !== e.title ? via : null };
}

// With Jev on, a pause in typing (0.45 s) asks Jev too; its answer replaces the list's top group.
const JEV_CACHE = new Map();
const JEV_NEAR = new Map();     // the drop-down's answers: Jev scored only the pages it picked by name (like the map), not the whole list's
// the same words with other marks, width or capitals are the same question (the server files answers the same way)
const jevKey = s => { const t = s.normalize("NFKC").toLowerCase().replace(/[，。、！？；：…「」『』《》〈〉“”‘’"(),!?;:]|\.(?=\s|$)/g, " ").split(/\s+/).filter(Boolean).join(" ").replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, "$1"); return t || s.trim(); };
// each box numbers its searches, so the server can drop what it has not sent yet for words that have since changed
const JTURN = { id: Math.random().toString(36).slice(2, 10), n: {}, busy: {} };
async function jevTurn(box, run) {
  const n = JTURN.n[box] = (JTURN.n[box] || 0) + 1, name = JTURN.id + "-" + box;
  JTURN.busy[box] = n;
  try { return await run(name, n); } finally { if (JTURN.busy[box] === n) delete JTURN.busy[box]; }
}
function jevStop(box) {
  if (!JTURN.busy[box]) return;
  delete JTURN.busy[box];
  api("/api/search/stop", { box: JTURN.id + "-" + box, turn: ++JTURN.n[box] }).catch(() => {});
}
const jevSearch = (box, url) => jevTurn(box, (name, n) => api(url + "&box=" + name + "&turn=" + n));
const jevKeep = r => r && !r.error && r.mode === "jev";        // only an answer is remembered, never a failure
let jevFail = null;                                            // the last failure, shown until the words change
let jevTimer, jevSeq = 0, jevAsked = "";
const jevReady = raw => jevUsable() && raw.length >= (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(raw) ? 2 : 3);
function jevQuick(raw) {
  clearTimeout(jevTimer);
  if (jevFail && jevFail.raw !== raw) jevFail = null;
  if (jevAsked !== jevKey(raw)) jevStop("top");
  if (!jevReady(raw) || JEV_CACHE.has(jevKey(raw)) || JEV_NEAR.has(jevKey(raw)) || jevFail || JTURN.busy.top) return;
  jevTimer = setTimeout(async () => {
    const seq = ++jevSeq;
    jevAsked = jevKey(raw);
    let r;
    try { r = await jevSearch("top", "/api/search?near=1&q=" + encodeURIComponent(raw)); } catch (e) { r = { error: e.message }; }   // 2026-12-13, the user: the map's way, 2–4 requests instead of ~15
    if (jevKeep(r)) JEV_NEAR.set(jevKey(raw), r);
    else if (r.mode !== "stale" && input.value.trim() === raw) jevFail = Object.assign({ raw }, r);
    if (JEV_NEAR.size > 50) JEV_NEAR.delete(JEV_NEAR.keys().next().value);
    if (r.mode !== "stale" && seq === jevSeq && jevKey(input.value.trim()) === jevKey(raw) && document.activeElement === input) renderQuick(true);
  }, 450);
}

function renderQuick(keepSel) {
  const raw = input.value.trim(), q = fold(raw);
  const selPath = keepSel === true && quickSel >= 0 ? (quick.querySelectorAll(".qi")[quickSel] || {}).dataset : null;
  quickSel = -1;
  if (!q || window.NX && NX.folders && NX.folders.ownsBox()) { quick.hidden = true; return; }   // inside a folder the panel lists what is typed
  // a date lists that day's journal entries first (by file name); pages and notes whose names match still follow
  const days = journalDay(raw), dayHits = days ? QINDEX.filter(e => e.kind === "journal" && days(e.title)).sort((a, b) => b.title.localeCompare(a.title)).map(e => ({ e, score: 200 })) : [];   // newest first
  const hits = dayHits.concat(QINDEX.map(e => quickScore(e, q)).filter(h => h && !dayHits.some(d => d.e === h.e)).sort((a, b) => b.score - a.score));
  const useJev = !days && jevReady(raw), jr = useJev ? JEV_CACHE.get(jevKey(raw)) || JEV_NEAR.get(jevKey(raw)) || (jevFail && jevFail.raw === raw ? jevFail : null) : null;
  const wiki = hits.filter(h => h.e.kind === "wiki").slice(0, useJev ? 4 : 7), notes = hits.filter(h => h.e.kind !== "wiki" && !dayHits.includes(h)).slice(0, useJev ? 3 : 5);
  const row = h => '<div class="qi" data-path="' + esc(h.e.path) + '"><span class="qt">' + esc(h.e.title) + "</span>" +
    (h.via ? '<span class="via">' + esc(h.via) + "</span>" : "") + '<span class="muted">' +
    (h.e.kind === "wiki" ? esc(TYPE_ZH[h.e.type] || "") : h.e.kind === "journal" ? T("日記") : T("筆記")) + "</span></div>";
  let html = "";
  if (useJev) {
    html += '<div class="qg">' + T("Jev 語意搜尋") + "</div>";
    if (!jr) html += T('<div class="qg"><span class="spin"></span> Jev 正在判斷…</div>');
    else if (jevSpent(jr.error)) html += '<div class="qg">' + esc(JEV_SPENT()) + T("下面只列名稱相符的頁面。") + "</div>";
    else if (jr.error || jr.mode !== "jev") html += T('<div class="qg">Jev 沒有回應') + (jr.error ? T("：") + esc(jr.error) : "") + T("，下面只列名稱相符的頁面。</div>");
    else html += jr.results.filter(x => !x.bm25 && !(x.score <= .2)).slice(0, 7).map(x => {   // no numbers; three steps of faintness (kl.js jevTier)
      const t = x.score != null && x.score < .8 ? jevTier(x.score) : 0;
      return '<div class="qi' + (t ? " weak" + (t === 2 ? " weak2" : "") : "") + '" data-path="' + esc(x.path) + '"><span class="qt">' + esc(x.title) + '</span><span class="muted">' +
        esc(TYPE_ZH[x.type] || "") + "</span></div>"; }).join("");
  }
  if (dayHits.length) html += '<div class="qg">' + T("日記") + "</div>" + dayHits.slice(0, 31).map(row).join("");
  if (wiki.length) html += '<div class="qg">' + (useJev ? T("相關內容") : T("知識庫")) + "</div>" + wiki.map(row).join("");
  if (notes.length) html += T('<div class="qg">筆記</div>') + notes.map(row).join("");
  if (!hits.length) html += T('<div class="qg">標題和別名裡沒有「') + esc(raw) + T("」</div>");
  const aiRow = T('<div class="qi ai-row" data-ai="1"><span class="qt">問 AI：「') + esc(raw) + T("」") + '</span><span class="muted">' + KEY("Mod+Enter") + "</span></div>";
  const asking = questionLike(raw);
  if (asking) html = aiRow + html; else html += aiRow;
  html += '<div class="qi" data-ask="1"><span>↵ ' + (useJev ? T("列出 Jev 在知識庫裡找到的所有相關頁面") : jevUsable() ? T("用 Jev 搜尋和「") + esc(raw) + T("」相關的頁面") : T("用關鍵字搜尋內容「") + esc(raw) + T("」")) + "</span></div>";
  quick.innerHTML = html;
  quick.hidden = false;
  const items = [...quick.querySelectorAll(".qi")];
  if (selPath) quickSel = items.findIndex(d => (d.dataset.path && d.dataset.path === selPath.path) || (d.dataset.ai && selPath.ai));
  else if (asking) quickSel = 0;                 // a question: Enter asks the AI
  if (quickSel >= 0) items[quickSel].classList.add("sel");
  if (!days) jevQuick(raw);
}
// WebKit (the Mac app, Safari) sends an empty deleteCompositionText just before a chosen word: no listener on the box reads it as "cleared" (list, 資料夾 panel,
// the map's step); if the word really was deleted to nothing, compositionend tells them once (#61, 2026-12-20)
let transient = false;
input.addEventListener("input", e => { if (e.inputType === "deleteCompositionText" && !input.value) { transient = true; e.stopImmediatePropagation(); } else transient = false; }, true);
input.addEventListener("compositionend", () => { if (transient && !input.value) input.dispatchEvent(new Event("input", { bubbles: true })); transient = false; });
input.addEventListener("input", () => renderQuick());
input.addEventListener("focus", () => { if (input.value.trim()) renderQuick(); });
input.addEventListener("keydown", e => {
  if (e.isComposing || e.keyCode === 229) return;              // Enter that confirms a Chinese IME candidate
  const items = [...quick.querySelectorAll(".qi")];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); if (!items.length || quick.hidden) return;
    quickSel = (quickSel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((d, i) => d.classList.toggle("sel", i === quickSel));
    items[quickSel].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Escape") { quick.hidden = true; input.blur(); }
  else if (e.key === "Enter") {
    e.preventDefault();
    const it = quickSel >= 0 && !quick.hidden ? items[quickSel] : null;
    pressKey(it || $("#search-form"));
    quick.hidden = true;
    if (it && it.dataset.path) return openNote(it.dataset.path, { newTab: e.metaKey || e.ctrlKey });
    if ((it && it.dataset.ai) || e.metaKey || e.ctrlKey) return askAI(input.value);
    openFind(input.value.trim()); input.blur();   // the results as a tab of their own, as 列出全部 opens them (the user, 2026-12-12)
  }
});
quick.addEventListener("mousedown", e => {
  const d = e.target.closest(".qi");
  if (!d) return;
  e.preventDefault(); quick.hidden = true;
  d.dataset.path ? openNote(d.dataset.path, { newTab: e.metaKey || e.ctrlKey }) : d.dataset.ai ? askAI(input.value) : (openFind(input.value.trim()), input.blur());
});
input.addEventListener("blur", () => setTimeout(() => (quick.hidden = true), 150));
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); pressKey($("#search-form")); input.focus(); input.select(); }
});

async function ask(q) {
  if (!q) return;
  const jev = jevUsable();
  S.results = { loading: true, jev, q };
  if (L.leftOff) toggleSide("left");                         // the results show in the left column
  S.sideTab = "results"; $("#filter").value = ""; renderTree(); $("#tree").scrollTop = 0;
  S.results = await searchAll(q, jev);
  if (S.sideTab === "results") renderTree();
}
// one search of everything: 知識庫 pages (Jev by meaning, else keywords) and the notes' text; ask() above and the results' tab both use it
async function searchAll(q, jev = jevUsable()) {
  const cached = jev ? JEV_CACHE.get(jevKey(q)) : null;
  const url = "/api/search?notes=1&q=" + encodeURIComponent(q);
  let r;
  try {
    if (cached && !cached.error) r = cached.notes ? Object.assign({}, cached) : Object.assign({}, cached, { notes: (await api(url + "&mode=notes")).notes });   // pages already ranked while typing (the map's 搜尋全部 has the notes too)
    else r = await api(url + (jev ? "" : "&mode=bm25"));
  } catch (e) { r = { mode: "bm25", results: [], notes: [], error: e.message }; }
  r.q = q; return r;
}

// ---------- the results of a search, as a tab of their own (2026-12-12, the user: 「列出全部後開一個新的分頁」): opened from the map's
// 列出全部, it takes the screen like a note or 使用說明 (window.activate leaves the map). One tab per question; the same question
// again goes back to its tab. Rows open their page or note in a tab of its own (⌘-click too), so the list stays.
function openFind(q, r) {
  q = (q || "").trim(); if (!q) return null;
  let t = S.tabs.find(x => x.kind === "find" && x.q === q);
  if (!t) { t = { id: "find:" + (++tabSeq), kind: "find", q, title: q, r: r && !r.error ? Object.assign({}, r, { q }) : null }; S.tabs.push(t); }
  else if (r && !r.error) t.r = Object.assign({}, r, { q });
  const map = window.NX && NX.home && NX.home() && !NX.split();   // only the map on screen: the list takes its place, as a note does
  if (map) $("#view").dataset.tab = "";
  window.activate(S.tabs.indexOf(t));
  return t;
}
function renderFind(v, t) {
  const r = t.r, isNew = v.dataset.shown !== "find:" + t.q;
  v.innerHTML = '<div class="fr-page"><div class="note-head"><h1>' + esc(t.q) + '</h1><div class="meta"><span class="mc"><span class="chip">' + esc(T("搜尋結果")) + "</span></span></div></div>" +
    '<div class="tree fr-list">' + (r ? resultsHtml(r, "", true) : '<div class="hint"><span class="spin"></span> ' + esc(jevUsable() ? T("Jev 正在搜尋相關的頁面…") : T("正在搜尋…")) + "</div>") + "</div></div>";
  v.dataset.shown = "find:" + t.q;
  if (isNew) { $(".center").scrollTop = t.scroll || 0; v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }); }   // as a different note fades in
  if (!r && !t.busy) { t.busy = true; searchAll(t.q).then(x => { t.busy = false; t.r = x; if (tab() === t) { v.dataset.shown = "find:" + t.q; renderView(); } }); }   // after a reload, or ⌘Z: searched again
}
$("#view").addEventListener("click", e => {
  const row = e.target.closest(".fr-list .row[data-path]"); if (!row) return;
  openAny(row.dataset.path, { newTab: e.metaKey || e.ctrlKey });
});
$("#view").addEventListener("auxclick", e => {
  const row = e.target.closest(".fr-list .row[data-path]");
  if (row && e.button === 1) { e.preventDefault(); openAny(row.dataset.path, { newTab: true, background: true }); }
});

// ============================================================ live updates

function markLinks() {
  document.querySelectorAll(".atom.wl[data-md^='[[']").forEach(a => { const m = a.dataset.md.match(/^\[\[([^\]|\\]+)/); if (m) a.classList.toggle("missing", !resolveLink(m[1])); });
}
async function refreshTree() {
  const t = await api("/api/tree");
  for (const k of ["names", "images"]) t[k] = Object.assign(Object.create(null), t[k]);   // a name such as "constructor" must not find Object's own function (2026-12-09 QA: a clipped page with [[Constructor]] broke the panel)
  const first = !S.tree, jevWas = !!(S.tree && S.tree.jev); S.tree = t; window.TREE = t;
  if (t.moves && !MOVING && !RENAMING) await takeMoves(t.moves);   // at the start: before the kept tabs, 最近 and the map's walk are read
  if (jevWas !== !!t.jev && $("#ai-model")) renderAI();   // 自動 comes and goes with Jev
  // links in an editor drawn before their page was there (made since, or the list not in yet) are marked again: a missing one looks faint (vis.css)
  markLinks();
  if (first) setTimeout(() => window.dispatchEvent(new Event("lx-tree")), 0);   // the home waits for the list: it starts right after this start-up step, not at its next look
  if (first && !AI.turns.length) { const last = store.get(lastChatKey(), null); window.__aiFirst = (last ? openChat(last) : Promise.resolve()).then(() => api("/api/agent/running")).then(r => { if (!window.__tabsKept) resumeAgent(r.id); }).catch(() => {}); }   // kept conversation tabs show a running job in its own tab (home.js), not in the last talk
  if (first) setTimeout(privAsk, 400);
  S.rawRoot = buildRawTree(t.raw);
  queueData = null; assetsData = null;
  buildQuickIndex();
  renderTree();
}

async function poll() {
  try {
    const paths = S.tabs.filter(t => t.kind === "note").map(t => "path=" + encodeURIComponent(t.path) + "&fid=" + encodeURIComponent(t.fid || (t.note && t.note.fid) || "")).join("&");
    // what each tab knew when asking: a save of its own that starts or lands while this look waits (the tree can take a while)
    // makes the answer old for that tab, so it waits for the next look (2026-12-09 QA: four windows writing at once reloaded the editor, losing undo and the caret)
    const ver = new Map(S.tabs.map(t => [t, (t.saving ? "s" : "") + (t.ver || 0)]));
    const mv = MV.id ? "since=" + MV.seq + "&mid=" + encodeURIComponent(MV.id) : "";
    const c = await api("/api/changes" + (paths || mv ? "?" + [paths, mv].filter(Boolean).join("&") : ""));
    if (c.moves && !MOVING && !RENAMING) await takeMoves(c.moves);   // renamed or moved, in Lumen or outside it (a rename of Lumen's own in flight: the next look)
    if (S.sigs && (c.raw !== S.sigs.raw || c.wiki !== S.sigs.wiki)) {
      await refreshTree();
      if (c.wiki !== S.sigs.wiki) S.panelStale = true;
    }
    if (S.panelStale) await syncPanel();
    S.sigs = { raw: c.raw, wiki: c.wiki };
    for (const t of S.tabs) if (t.kind === "note" && c.fids && c.fids[t.path]) t.fid = c.fids[t.path];   // its identity now (an editor saving through a new file gives it a new one)
    if (c.moved && !MOVING && !RENAMING) for (const [from, to] of Object.entries(c.moved)) await followMoved(from, to);
    for (const t of S.tabs) {
      if (t.kind !== "note" || !t.note || c.mtimes[t.path] == null) continue;
      if (t.saving || Math.abs(c.mtimes[t.path] - t.note.mtime) < 0.001) continue;   // its own save, in flight
      if (ver.get(t) !== (t.ver || 0) + "") continue;                                    // saved (or loaded) since it asked: the next look tells
      if (t.dirty) { if (!t.external) saveTab(t, true); }   // typing: the save keeps your words, in a note of their own if the file's changed
      else reloadTab(t, true);
    }
  } catch (e) {}
  setTimeout(poll, 4000);
}

// a note open in a tab renamed or moved outside Lumen (Finder or another app; the server finds it by its identity): the tab,
// its title, and the steps back and forward follow it to the new name, as after a rename in Lumen (2026-12-12, the user).
// A note copied then deleted (a move to another disk) is a new file: its tab stays as for a deleted note.
async function followMoved(from, to) {
  let kept = null, hit = false;
  for (const t of S.tabs) if (t.kind === "file" && t.path === from) { hit = true; t.path = to; t.title = to.split("/").pop(); if (tab() === t) loadPanel(); }   // an image or a PDF open in a tab (2026-12-13)
  for (const t of S.tabs) if (t.kind === "note" && t.path === from) {
    hit = true; t.path = to; t.title = baseName(to);
    if (!t.note) continue;
    t.note = Object.assign({}, t.note, { path: to });
    if (t === tab() && t.editing && $("#editor")) kept = t;        // the editor stays, with what was typed meanwhile (keepEditing)
    else if (!t.dirty) reloadTab(t).then(() => { if (t.note && t.path === to) { t.title = t.note.page ? t.note.page.title : (splitFrontmatter(t.note.text).fm.title || baseName(to)); renderTabbar(); } });
    else if (tab() === t) renderView();                            // unsaved words stay (t.editText) and save to the new name
  }
  if (!hit) return;
  lockMoved(from, to);
  const st = history.state; if (tab() && tab().path === to && st && !st.home) history.replaceState(Object.assign({}, st, { path: to }), "", "#" + encodeURIComponent(to));
  if (NX.renamePath) NX.renamePath(from, to);   // the steps back and forward, 最近 and closed tabs lead to the new name too
  if (kept) await keepEditing(kept, true);
  renderTabbar(); if (!kept && tab() && tab().path === to) renderView(); renderTree();
}
// The server keeps each file's identity with its place and logs every rename or move, in Lumen or outside it (Finder, another
// app), while Lumen runs or while it was closed (server.py fid_look; 2026-12-13, the user: 「lumen外面改名後也更新到lumen裡對應的檔案」).
// Each move in the log is taken once: the tabs, and every list kept on this computer that names a file by its place
// (navRenamed). MV: the log's id and the last move taken, kept per notes folder so a start after a rename while closed takes it.
const MV = { id: null, seq: 0 }, mvKey = () => "moves:" + (S.tree ? S.tree.vault_path : "");
async function takeMoves(m) {
  if (!m || !m.id) return;
  if (!MV.id) { const k = store.get(mvKey(), null); if (k && k.id) Object.assign(MV, { id: k.id, seq: k.seq || 0 }); else MV.seq = -1; }   // -1: nothing taken yet on this computer
  const all = MV.id !== m.id;                                // another log (the app's data was cleared): every move in it
  const todo = (m.log || []).filter(([n]) => all || n > MV.seq);
  for (const [, from, to] of todo) {
    const under = p => p === from || (typeof p === "string" && p.startsWith(from + "/"));
    for (const p of [...new Set(S.tabs.filter(t => (t.kind === "note" || t.kind === "file") && under(t.path)).map(t => t.path))]) await followMoved(p, to + p.slice(from.length));
    navRenamed(from, to);
  }
  Object.assign(MV, { id: m.id, seq: Math.max(all ? 0 : MV.seq, m.seq || 0, ...todo.map(x => x[0])) });
  store.set(mvKey(), { id: MV.id, seq: MV.seq });
}

// ============================================================ resizable columns
// Drag the line between two columns; double-click it to collapse or bring back that side. Remembered.

const L = { left: store.get("w-left", 280), right: store.get("w-right", 340), leftOff: store.get("off-left", false), rightOff: store.get("off-right", false),
  cmp: store.get("w-cmp", 0.5) };
// Under NARROW px the right column hides itself so the note keeps its room; opening it then lasts until the window widens.
const NARROW = 1000;
const isNarrow = () => innerWidth < NARROW;
function rightHidden() { return L.rightOff || (isNarrow() && !L.peek); }
let wasNarrow = isNarrow();
addEventListener("resize", () => { const n = isNarrow(); if (n !== wasNarrow) { wasNarrow = n; L.peek = false; applyLayout(); } });
// the line you are reading stays put when a column opens, closes or is dragged
let readAnchor = null;   // reused while you haven't scrolled, so closing and reopening a column comes back exactly
function grabReadLine() {
  const c = $(".center"), note = $("#note") || $("#editor");
  if (!c || !note || c.scrollTop < 1 || !document.caretRangeFromPoint) return null;
  if (readAnchor && Math.abs(c.scrollTop - readAnchor.scroll) < 1 && readAnchor.node.isConnected) return readAnchor;
  const bar = $("#tabbar"), top = Math.max(c.getBoundingClientRect().top, bar ? bar.getBoundingClientRect().bottom : 0), x = note.getBoundingClientRect().left + (parseFloat(getComputedStyle(note).paddingLeft) || 0) + 4;   // inside the text, past the editor's padding
  for (const dy of [24, 36, 52, 76]) {     // the first line you can read, just under the tab bar
    const rg = document.caretRangeFromPoint(x, top + dy);
    if (!rg || !note.contains(rg.startContainer)) continue;
    const n = rg.startContainer;
    if (n.nodeType === 3 && n.length) {
      const r = document.createRange(), o = Math.min(rg.startOffset, n.length - 1);
      r.setStart(n, o); r.setEnd(n, o + 1);
      const b = r.getBoundingClientRect();
      if (b.height) return { box: r, node: n, y: b.top };   // keep the node: a range moves elsewhere when the note re-renders
    } else {
      const el = n.nodeType === 1 ? n : n.parentElement;
      if (el && el !== note) return { box: el, node: el, y: el.getBoundingClientRect().top };
    }
  }
  return null;
}
function holdReadLine(a) {
  if (!a) return;
  const c = $(".center");
  c.scrollTop += a.box.getBoundingClientRect().top - a.y;   // the page scrolls in whole pixels: within 1px
  readAnchor = Object.assign(a, { scroll: c.scrollTop });
}
let slideGen = 0;
function applyLayout() {
  const anchor = slideGen ? null : grabReadLine();     // while a column slides, the slide holds the line itself
  const c = $("#cols");
  // set on the grid itself, not through an inherited variable: a variable makes every row in the tree recompute its style on each drag frame
  c.style.gridTemplateColumns = (L.leftOff ? 0 : L.left) + "px 5px minmax(0, 1fr) 5px " + (rightHidden() ? 0 : L.right) + "px";
  c.classList.toggle("left-off", L.leftOff); c.classList.toggle("right-off", rightHidden());
  const cmpA = (L.cmp * 100).toFixed(1) + "%";
  if (cmpA !== applyLayout.cmpA) { applyLayout.cmpA = cmpA; document.documentElement.style.setProperty("--cmp-a", cmpA); }   // only when the compare split moves
  if (typeof syncToggles === "function") syncToggles();
  holdReadLine(anchor);
}
function saveLayout() {
  store.set("w-left", L.left); store.set("w-right", L.right); store.set("off-left", L.leftOff); store.set("off-right", L.rightOff); store.set("w-cmp", L.cmp);
}
function dragGutter(g, e, onMove) {
  e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add("on"); document.body.classList.add("resizing");
  const move = ev => onMove(ev);
  const up = () => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.classList.remove("on"); document.body.classList.remove("resizing"); saveLayout(); };
  g.addEventListener("pointermove", move); g.addEventListener("pointerup", up);
}
document.querySelectorAll(".gutter[data-gutter]").forEach(g => {
  const side = g.dataset.gutter;
  g.addEventListener("pointerdown", e => {
    const x0 = e.clientX, w0 = L[side + "Off"] ? 0 : L[side];
    dragGutter(g, e, ev => {
      const w = side === "left" ? w0 + ev.clientX - x0 : w0 - (ev.clientX - x0);
      if (w < 120) L[side + "Off"] = true;                       // drag almost shut: collapse
      else { L[side + "Off"] = false; L[side] = Math.round(Math.min(Math.max(w, 180), window.innerWidth * 0.45)); }
      applyLayout();
    });
  });
  g.addEventListener("dblclick", () => { L[side + "Off"] = !L[side + "Off"]; applyLayout(); saveLayout(); });
});
$("#view").addEventListener("pointerdown", e => {
  const g = e.target.closest(".cmp-g");
  if (!g) return;
  const box = g.parentElement.getBoundingClientRect();
  dragGutter(g, e, ev => { L.cmp = Math.min(Math.max((ev.clientX - box.left) / box.width, 0.2), 0.8); applyLayout(); });
});
$("#view").addEventListener("dblclick", e => { if (e.target.closest(".cmp-g")) { L.cmp = 0.5; applyLayout(); saveLayout(); } });
function toggleSide(side) {
  const slide = innerWidth > 760;
  const cols = $("#cols"), off = () => (side === "left" ? L.leftOff : rightHidden()), closing = !off();
  const anchor = slide ? grabReadLine() : null, gen = slide ? ++slideGen : 0;   // no slide: applyLayout holds the line itself
  const col = $(side === "left" ? ".left" : ".right");
  if (slide) {
    cols.style.transition = "grid-template-columns 180ms cubic-bezier(0.23, 1, 0.32, 1)"; document.body.classList.add("sliding");   // the user chose this over instant (prototype, 2026-11-28)
    // like Notion: the column keeps its full width and slides behind the edge instead of being squeezed (left hugs its right edge)
    col.style.width = L[side] + "px"; col.style.justifySelf = side === "left" ? "unsafe end" : "start";
  }
  if (side === "right" && isNarrow()) { if (L.rightOff) L.rightOff = false; L.peek = rightHidden(); }
  else L[side + "Off"] = !L[side + "Off"];
  applyLayout(); saveLayout();
  if (!slide) return;
  if (closing) cols.classList.remove(side + "-off");      // stay visible while it slides shut
  const end = performance.now() + 190;
  const finish = () => {
    if (gen !== slideGen) return;                          // a newer toggle took over (CSS retargets from where it is), or already done
    cols.style.transition = ""; document.body.classList.remove("sliding");
    // both columns: a slide of the other column that this one took over never ran its own finish
    for (const c of document.querySelectorAll("#cols > .left, #cols > .right")) c.style.width = c.style.justifySelf = "";
    cols.classList.toggle("left-off", L.leftOff); cols.classList.toggle("right-off", rightHidden());
    slideGen = 0; holdReadLine(anchor);
  };
  const step = () => {
    if (gen !== slideGen) return;
    holdReadLine(anchor);
    if (performance.now() < end) requestAnimationFrame(step); else finish();
  };
  requestAnimationFrame(step);
  setTimeout(finish, 260);                                 // frames pause in a hidden window; the slide still ends
}
$("#toggle-left").onclick = () => toggleSide("left");
$("#toggle-right").onclick = () => toggleSide("right");
$("#toggle-left").title = KL("顯示／隱藏左欄（{0}）", KEY("Mod+\\")); $("#toggle-right").title = KL("顯示／隱藏右欄（{0}）", KEY("Mod+Shift+\\"));
function syncToggles() {
  $("#toggle-left").classList.toggle("on", !L.leftOff); $("#toggle-right").classList.toggle("on", !rightHidden());
  $("#toggle-left").setAttribute("aria-pressed", String(!L.leftOff)); $("#toggle-right").setAttribute("aria-pressed", String(!rightHidden()));
  railSync();
};
applyLayout();

// ============================================================ start

(async function start() {
  try { await refreshTree(); } catch (e) { return; }       // no key or no vault: the start screen is showing
  $("#vault-name").textContent = S.tree.vault;
  const where = tilde(S.tree.vault_path, S.tree.home);
  $("#vault-where").textContent = S.tree.protected ? T("受保護・唯讀") : S.tree.read_only ? T("唯讀") : "";
  $("#vault-where").classList.toggle("prot", !!S.tree.protected);
  $("#brand").title = T("正在使用：") + where + (S.tree.protected ? "\n" + T("這個資料夾受保護：筆記、日記和知識庫都只能讀取，不能修改。") : "") + T("\n點擊切換資料夾");
  if ($("#nx-logo")) $("#nx-logo").title = $("#brand").title;   // the visible Lumen button says it too (qa32 TOP-06: #brand is hidden)
  document.title = S.tree.vault + " · Lumen";
  if (!["journal", "raw", "assets", "wiki"].includes(S.sideTab)) S.sideTab = "raw";
  renderTree();
  NAV.i = (history.state && history.state.i) || 0;
  if (history.state && history.state.tab != null) history.replaceState(Object.assign({}, history.state, { tab: null }), "");
  const h = decodeURIComponent(location.hash.slice(1));
  restoreTabs(h);                                           // and the note in the address, if any
  poll();
})();

// ============================================================ new note, rename, version history

async function newNote(dir) {
  try {
    const r = await api("/api/new", { dir: dir ?? ROOT(), title: T("未命名") });
    await refreshTree();
    if (dir && S.sideTab === "raw") { S.open.add(dir); store.set("open-folders", [...S.open]); renderTree(); }
    await openNote(r.path, { edit: true, newTab: true });
    const t = S.tabs.find(x => x.path === r.path);
    if (t) { t.renameNow = true; renderView(); }
  } catch (e) { toast(T("新增失敗：") + e.message); }
}

// the title of a note whose title is its file name: click, type, Enter
function startTitleRename(t) {
  const h = $("#view h1.renamable");
  if (!h || !t.note) return;
  const old = h.textContent;
  const inp = document.createElement("input");
  inp.className = "title-input"; inp.value = old; inp.setAttribute("aria-label", T("筆記名稱"));
  h.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = async ok => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== old) await renameFile(t.path, v);
    else renderView();
    if (t.editing && $("#editor")) $("#editor").focus();
  };
  inp.addEventListener("keydown", e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  inp.addEventListener("blur", () => finish(true));
}

function renameFile(path, name) {
  const job = renameJob(path, name);
  const p = job.finally(() => { if (RENAMING === p) RENAMING = null; });
  RENAMING = p;
  return job;
}
async function renameJob(path, name) {
  const isNote = /\.md$/.test(path), file = path.split("/").pop();
  const oldName = isNote ? baseName(path) : file;
  if (name == null) {
    const dot = oldName.lastIndexOf("."), sel = isNote || dot < 1 ? oldName.length : dot;   // the name picked, not its extension
    const ok = await dialog(T("更改名稱"), '<input id="rename-input" class="dialog-input" value="' + esc(oldName) + '" data-sel="' + sel + '">' +
      "<p>" + (isNote ? T("其他筆記裡連結到它的地方會一起更新。") : T("筆記裡連結到這個附件的地方會一起更新。")) + "</p>", T("更改名稱"));
    name = $("#rename-input").value.trim();
    if (!ok || !name || name === oldName) return;
  }
  const t0 = S.tabs.find(x => x.path === path);
  if (t0 && t0.dirty) {                          // unsaved edits are saved first, so nothing is lost
    if (t0 !== tab()) { toast(T("「") + t0.title + T("」還有沒儲存的修改，先儲存再更改名稱。")); return; }
    await saveTab(t0);
    if (t0.dirty) return;                        // the save failed; its message is on the note
  }
  const release = holdSaves(path);
  try {
    const r = await api("/api/rename", { path, name });
    if (!r.renamed) return;
    lockMoved(path, r.path);
    if (MOVING) MOVING.to = r.path;               // saves wait until the note on screen has the renamed file's mtime
    let kept = null;
    for (const t of S.tabs) if (t.path === path) {
      t.path = r.path; t.title = t.kind === "note" ? baseName(r.path) : r.path.split("/").pop();
      if (!t.note) continue;
      t.note = Object.assign({}, t.note, { path: r.path });
      if (t === tab() && t.editing && $("#editor")) kept = t;   // typed in while the rename ran: the editor stays (keepEditing)
      else reloadTab(t);                                         // its `title:` may have changed
    }
    if (tab() && tab().path === r.path) history.replaceState(Object.assign({}, history.state, { path: r.path }), "", "#" + encodeURIComponent(r.path));
    if (NX.renamePath) NX.renamePath(path, r.path);   // the pages back and forward lead to the new name too (nav)
    if (kept) await keepEditing(kept, true);
    release();
    await refreshTree(); assetsData = null;
    if (!kept || tab() !== kept) { renderTabbar(); renderView(); }
    const newName = isNote ? baseName(r.path) : r.path.split("/").pop();
    let msg = T("名稱已更改為「") + newName + T("」");
    if (r.relinked.length) msg += KL("，{0} 篇筆記裡的連結也一起更新", r.relinked.length);
    toast(msg + T("。"), { label: T("復原"), fn: () => renameFile(r.path, oldName) });
  } catch (e) { toast(T("更改名稱失敗：") + e.message); const t = tab(); if (t && t.path === path && t.editing && $("#editor")) keepEditing(t); else renderView(); }
  finally { release(); }
}

// line diff for the version view: common head and tail, then LCS on what's left (bounded)
function lineDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a2 = A.slice(s, A.length - e), b2 = B.slice(s, B.length - e), out = [];
  for (let i = 0; i < s; i++) out.push([" ", A[i]]);
  if (a2.length * b2.length > 4e6) { a2.forEach(l => out.push(["-", l])); b2.forEach(l => out.push(["+", l])); }
  else {
    const n = a2.length, m = b2.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a2[i] === b2[j]) { out.push([" ", a2[i]]); i++; j++; }
      else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) out.push(["+", b2[j++]]);
      else out.push(["-", a2[i++]]);
    }
  }
  for (let i = A.length - e; i < A.length; i++) out.push([" ", A[i]]);
  return out;
}
function diffHtml(cur, ver) {
  const d = lineDiff(cur, ver), keep = new Set();
  d.forEach((x, i) => { if (x[0] !== " ") for (let k = i - 2; k <= i + 2; k++) keep.add(k); });
  if (!keep.size) return T('<p class="muted">和現在的內容一樣。</p>');
  let html = "", gap = false;
  d.forEach((x, i) => {
    if (!keep.has(i)) { if (!gap) { html += '<div class="d-gap">⋯</div>'; gap = true; } return; }
    gap = false;
    html += '<div class="d-' + (x[0] === "+" ? "add" : x[0] === "-" ? "del" : "same") + '">' + (esc(x[1]) || "&nbsp;") + "</div>";
  });
  return html;
}

async function showHistory(path) {
  let r;
  try { r = await api("/api/history?path=" + encodeURIComponent(path)); } catch (e) { toast(e.message); return; }
  const name = baseName(path);
  if (!r.versions.length) {
    await dialog(T("「") + name + T("」的版本"), T("<p>還沒有較早的版本，之後每次儲存都會先留下前一個版本。</p>"), T("關閉"));
    return;
  }
  let cur = "";
  try { cur = (await api("/api/note?path=" + encodeURIComponent(path))).text; } catch (e) {}
  const html = '<div class="hist"><div class="hist-list">' + r.versions.map(v => '<button data-v="' + esc(v.id) + '">' + esc(v.time) + "<span>" + fmtSize(v.size) + "</span></button>").join("") +
    T('</div><div class="hist-view" id="hist-view"><p class="muted">選一個版本，看它和現在差在哪。</p></div></div>') +
    T('<p class="d-legend"><span class="d-del">現在有、還原後會移除</span> <span class="d-add">這個版本有、還原後會回來</span>　還原前，現在的內容會先儲存成一個版本。</p>');
  $("#modal .modal").classList.add("wide");
  let sel = null;
  const p = dialog(T("「") + name + T("」的版本"), html, T("還原這個版本"));
  const okb = $("#modal-ok"); okb.disabled = true;
  $("#modal-body .hist-list").onclick = async e => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    document.querySelectorAll(".hist-list button").forEach(x => x.classList.toggle("on", x === b));
    try {
      const v = await api("/api/history?path=" + encodeURIComponent(path) + "&id=" + encodeURIComponent(b.dataset.v));
      sel = b.dataset.v; okb.disabled = false;
      $("#hist-view").innerHTML = diffHtml(cur, v.text);
    } catch (err) { $("#hist-view").innerHTML = '<p class="muted">' + esc(err.message) + "</p>"; }
  };
  const ok = await p;
  $("#modal .modal").classList.remove("wide"); okb.disabled = false;
  if (!ok || !sel) return;
  const t = S.tabs.find(x => x.path === path);
  if (t && t.dirty && !(await dialog(T("放棄還沒儲存的修改？"), KL("<p>{0}還有沒儲存的修改，還原會取代它們。</p>", thisOne(path)), T("還原"), true))) return;
  try {
    await api("/api/history/restore", { path, id: sel });
    if (t) { t.editing = false; await reloadTab(t); }
    toast(T("還原了 ") + r.versions.find(v => v.id === sel).time + T(" 的版本。"), { label: T("復原"), fn: () => showHistory(path) });
  } catch (e) { toast(T("還原失敗：") + e.message); }
}

async function showAgentDiff(id, path) {
  let r;
  try { r = await api("/api/agent/diff?id=" + encodeURIComponent(id) + "&path=" + encodeURIComponent(path)); } catch (e) { toast(e.message); return; }
  $("#modal .modal").classList.add("wide");
  await dialog(T("「") + baseName(path) + T("」這次的修改"), '<div class="hist-view">' + (r.old ? diffHtml(r.old, r.new) : '<div class="d-add">' + esc(r.new).replace(/\n/g, "<br>") + "</div>") + "</div>" +
    T('<p class="d-legend"><span class="d-add">這次新增的</span> <span class="d-del">這次移除的</span></p>'), T("關閉"));
  $("#modal .modal").classList.remove("wide");
}

// ============================================================ vaults: start screen and switcher

const tilde = (p, h = startState && startState.v && startState.v.home) => { const s = String(p || "");   // the home folder as ~ (C:/Users/me on Windows too)
  return h && (s === h || s.startsWith(h + "/")) ? "~" + s.slice(h.length) : s.replace(/^\/Users\/[^/]+/, "~"); };
let startState = null;

async function showStart(mode) {
  const el = $("#start");
  if (mode === "nokey") {
    el.innerHTML = T('<div class="start-card"><h1>Lumen</h1><p>這個頁面要從 Lumen 的<strong>啟動連結</strong>打開。</p>') +
      T('<p class="muted">請用啟動 Lumen 時終端機顯示的網址打開，這個瀏覽器之後會記得。</p></div>');
    el.hidden = false; return;
  }
  let v;
  try { v = await api("/api/vaults"); } catch (e) { return; }
  startState = { v, mode: mode || null, path: null };
  el.hidden = false;
  renderStart();
  const f = el.querySelector(".start-close, .vault-open:not([disabled]), button"); if (f) f.focus({ preventScroll: true });   // the keyboard starts inside it
  if (mode === "open" || mode === "create") browse(mode === "create" ? (v.home + "/Documents") : v.home);
}

function renderStart() {
  const { v, mode } = startState, el = $("#start");
  const rows = v.vaults.map(x => '<div class="vault-row' + (x.path === v.current ? " current" : "") + '">' +
    '<button class="vault-open" data-open-vault="' + esc(x.path) + '" title="' + esc(x.name + "\n" + tilde(x.path)) + '"' + (x.exists ? "" : " disabled") + '><strong>' + esc(x.name) + "</strong><span>" + esc(tilde(x.path)) + "</span></button>" +
    (x.path === v.current ? T('<span class="chip">正在用</span>') : "") + (x.protected ? T('<span class="chip warn">受保護・唯讀</span>') : "") + (x.exists ? "" : T('<span class="chip warn">找不到資料夾</span>')) +
    // the one in use stays on the list; any other: × at the row's end takes it off the list, the folder is not touched (2026-12-09)
    (x.path === v.current ? "" : '<button type="button" class="vault-x" data-forget="' + esc(x.path) + '" title="' + T("從清單移除（資料夾不動）") + '" aria-label="' + T("從清單移除（資料夾不動）") + '">×</button>') + "</div>").join("");
  el.innerHTML = '<div class="start-card">' + (v.current ? T('<button class="start-close" data-s="close" title="回到筆記">×</button>') : "") +
    "<h1>" + (v.current ? T("切換資料夾") : T("歡迎使用 Lumen")) + "</h1>" +
    T('<p class="muted">Lumen 用電腦上的一個資料夾來放你的筆記、日記和知識庫；AI 不會更改你的筆記。</p>') +
    (rows ? T('<div class="group">最近用過') + '</div><div class="vault-list">' + rows + "</div>" : "") +
    '<div class="start-acts"><button data-s="create" class="' + (mode === "create" ? "primary" : "") + T('">＋ 建立新的資料夾</button><button data-s="open" class="') + (mode === "open" ? "primary" : "") + T('">打開一個資料夾…</button></div>') +
    '<div id="start-pane"></div></div>';
}

async function browse(path) {
  let b;
  try { b = await api("/api/browse?path=" + encodeURIComponent(path)); } catch (e) { toast(e.message); return; }
  startState.path = b.path;
  const create = startState.mode === "create";
  const pane = $("#start-pane");
  pane.innerHTML = '<div class="browser"><div class="places">' + b.places.map(p => '<button data-browse="' + esc(p.path) + '" class="' + (p.path === b.path ? "on" : "") + '">' + esc(p.name) + "</button>").join("") + "</div>" +
    '<div class="crumbs">' + (b.parent != null ? '<button data-browse="' + esc(b.parent) + T('" title="上一層">←</button>') : "") + '<span>' + (b.drives ? T("本機") : esc(tilde(b.path))) + "</span>"
 + (b.vault ? T('<span class="chip">Lumen 使用過的資料夾</span>') : "") + "</div>" +
    '<div class="folders">' + (b.folders.length ? b.folders.map(f => '<button data-browse="' + esc(f.path) + '"><span>📁 ' + esc(f.sys ? TS(f.name) : f.name) + "</span>" + (f.vault ? T('<span class="chip">Lumen 使用過的資料夾</span>') : "") + "</button>").join("") : T('<p class="muted">沒有子資料夾</p>')) + "</div>" +
    '<div class="browse-acts">' + (b.drives ? ""                  // Windows' list of drives: nothing to open or make here
      : create
      ? T('<label>名稱 <input id="new-vault-name" class="dialog-input" placeholder="例如：讀書筆記"></label><button class="primary" data-s="do-create">在「') + esc(b.name) + T('」裡建立</button>')
      : b.root ? (b.drive ? T('<span class="muted small">選一個放筆記的資料夾，不能是整個磁碟</span>')   // the top of a Windows drive (the user, 2026-12-14)
        : T('<span class="muted small">選一個放筆記的資料夾，不能是整個個人資料夾</span>'))
        : T('<button class="primary" data-s="do-open">打開「') + esc(b.name) + T("」</button>")) + "</div></div>" +
    '<p class="muted small">' + (create ? T("會建立一個新資料夾。")
      : T("打開既有的資料夾，不會改動裡面的檔案；AI 整理的頁面只寫在知識庫的資料夾。")) + "</p>";
  if (create) $("#new-vault-name").focus();
}

async function switchVault(action, body) {
  if (S.tabs.some(t => t.dirty) && !(await dialog(T("還有沒儲存的修改"), T("<p>切換資料夾會關掉所有分頁，沒儲存的修改會被刪除。</p>"), T("切換"), true))) return;
  try {
    await api(action, body);
    S.tabs.forEach(t => (t.dirty = false));
    try { sessionStorage.removeItem("nav-max"); } catch (e) {}
    location.href = "/";
  } catch (e) { toast(e.message); }
}

$("#start").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.openVault) return switchVault("/api/vault/open", { path: b.dataset.openVault });
  if (b.dataset.forget) {                         // the keyboard stays in the list: on the next row's ×, else the one before, else the list
    const xs = [...$("#start").querySelectorAll("[data-forget]")], i = xs.indexOf(b), kb = document.activeElement === b;
    try { await api("/api/vault/forget", { path: b.dataset.forget }); startState.v = await api("/api/vaults"); } catch (err) { toast(err.message); return; }
    renderStart();
    if (kb) { const n = $("#start").querySelectorAll("[data-forget]"), f = n[Math.min(i, n.length - 1)] || $("#start .vault-open:not([disabled])"); if (f) f.focus({ preventScroll: true }); }
    return;
  }
  if (b.dataset.browse != null) return browse(b.dataset.browse);
  const s = b.dataset.s;
  if (s === "close") { $("#start").hidden = true; return; }
  if (s === "open" || s === "create") { startState.mode = s; renderStart(); return browse(s === "create" ? startState.v.home + "/Documents" : startState.v.home); }
  if (s === "do-open") return switchVault("/api/vault/open", { path: startState.path });
  if (s === "do-create") {
    const name = $("#new-vault-name").value.trim();
    if (!name) { $("#new-vault-name").focus(); return; }
    return switchVault("/api/vault/create", { parent: startState.path, name });
  }
});
$("#start").addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "new-vault-name" && !e.isComposing) $("#start [data-s=do-create]").click();
});

$("#brand").addEventListener("click", async e => {
  let v;
  try { v = await api("/api/vaults"); } catch (err) { return; }
  const r = $("#brand").getBoundingClientRect();
  // only what matters now: this vault and the last few others (same-named ones show their folder), one row for
  // the rest. Display, language, Jev and connecting AI live in Settings (the gear at the bottom of the rail).
  const recent = v.vaults.filter(x => x.exists && x.path !== v.current).slice(0, 3);
  const cur = v.vaults.find(x => x.path === v.current);
  const shown = (cur ? [cur] : []).concat(recent);
  const dup = name => shown.filter(x => x.name === name).length > 1;
  const where = x => x.path.split("/").slice(-2, -1)[0] || "";
  const items = shown.map(x => ({ label: (x.path === v.current ? "✓ " : T("　 ")) + x.name + (dup(x.name) ? "（" + where(x) + "）" : ""),
    fn: () => x.path !== v.current && switchVault("/api/vault/open", { path: x.path }), x: x.path !== v.current ? () => forgetVault(x) : null }));
  items.push({ label: T("　 ") + T("其他資料夾…"), fn: () => showStart() }, null,
    { label: SYS_WIN ? T("在檔案總管中顯示") : T("在 Finder 中顯示"), fn: () => api("/api/reveal", {}).catch(err => toast(err.message)) });
  showMenu(r.right + 6, r.top, items, [r.right, r.top + r.height / 2], false, $("#brand"));   // the vault sits in the rail: the menu opens beside it
});

// ============================================================ ask AI (Claude Code, answers only)
// One box for everything: typing finds pages; Enter searches; ⌘↵ (or the "問 AI" row, first when the text reads
// like a question) asks. The conversation lives in the right column's AI tab, next to the note's suggestions.
// The app finds the pages (Jev, or keywords with Jev off) and sends them with the open note (never the journal);
// Claude Code, with no tools, writes the answer with [[page]] citations.

const AI = { turns: [], ctx: undefined, attach: [], id: null, saved: "", list: null };   // ctx undefined: follow the open note; null: none. attach: files picked with @

// ---------- conversations are kept in the vault (.lumen/chats), so a refresh or a restart brings them back.
// A turn is saved once it has finished; what was sent with it isn't (only the question, answer and pages used).
// A question is saved as soon as it is asked (2026-12-09 QA: a reload before the answer lost both): its answer is read
// again after a reload if it is still being written (openChat), else it shows as stopped.
const TURN_END = ["done", "error", "stopped", "cancelled"];
const lastChatKey = () => "ai-last:" + (S.tree ? S.tree.vault_path : "");
const chatTimer = new Map();   // one waiting save per conversation: saving one never cancels another (each conversation is a tab)
function saveChat() {
  if (!S.tree || S.tree.read_only) return;
  const turns = AI.turns.filter(t => TURN_END.includes(t.status) || (t.kind !== "agent" && t.q)).map(t => {
    if (!TURN_END.includes(t.status)) return { q: t.q, ctx: t.ctx, attach: t.attach, guide: t.guide, id: t.id, status: t.status === "writing" && t.id ? "writing" : "stopped" };   // still on its way: the question, and where to read the answer
    const c = Object.assign({}, t); delete c.live; delete c.readOpen; return c; });
  if (!turns.length) return;
  if (!AI.id) AI.id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const sig = AI.id + JSON.stringify(turns);
  if (sig === AI.saved) return;
  const id = AI.id, first = !AI.saved;               // taken now: by the time it is written another conversation may be on screen; a new one is written at once
  clearTimeout(chatTimer.get(id));
  chatTimer.set(id, setTimeout(() => {
    api("/api/chat/save", { id, turns }).then(() => { if (AI.id === id) AI.saved = sig; store.set(lastChatKey(), id); }).catch(() => {});
  }, first ? 0 : 400));
}
async function openChat(id) {
  try {
    const c = await api("/api/chat?id=" + encodeURIComponent(id));
    if (id !== AI.id) AI.turns.forEach(leave);
    AI.turns = (c.turns || []).map(t => Object.assign(t, { restored: true }));
    AI.id = id; AI.saved = id + JSON.stringify(c.turns); AI.list = null; AI.ctx = undefined; AI.attach = [];
    store.set(lastChatKey(), id);
    AI.turns.forEach(t => { if (t.kind !== "agent" && !TURN_END.includes(t.status)) { if (t.status === "writing" && t.id) pollAsk(t, true); else t.status = "stopped"; } });   // asked before a reload: the answer still being written goes on showing
  } catch (e) { store.set(lastChatKey(), null); }
  renderAI();
}
async function showChats() {
  try { AI.list = (await api("/api/chats")).chats; } catch (e) { toast(e.message); return; }
  renderAI();
}
function chatListHtml() {
  if (!AI.list.length) return T('<p class="muted pad">還沒有儲存下來的對話。</p>');
  const when = x => new Date(x * 1000).toLocaleString(document.documentElement.lang || "zh-Hant", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return '<div class="chat-list">' + AI.list.map(c => '<div class="chat-row' + (c.id === AI.id ? " on" : "") + '"><button class="chat-open" data-chat="' + esc(c.id) + '"><span class="chat-t">' +
    esc(c.title || T("（沒有標題）")) + '</span><span class="muted small">' + when(c.updated) + "</span></button>" +
    '<button class="ghost chat-del" data-chat-del="' + esc(c.id) + T('" title="把這段對話移到垃圾桶">×</button></div>')).join("") + "</div>";
}
const CLAUDE_MODELS = [["auto", T("Claude Code：自動（Jev 選）")], ["haiku", T("Claude Haiku：快、省")], ["sonnet", T("Claude Sonnet：一般")], ["opus", T("Claude Opus：仔細、耗額度")], ["fable", T("Claude Fable：最強、最耗額度")]];
const GPT_TIER = { fast: T("快、省"), balanced: T("一般"), strong: T("最強、最耗額度") };
let GPT_MODELS = [];          // the models the user's ChatGPT plan offers, from its catalogue (costs no usage)
const isGpt = m => String(m || "").startsWith("chatgpt");
const CONN = { known: false, claude: false, chatgpt: false, fable: false, extra: false };   // fable: this Claude plan can use it (the server says)   // which AIs are connected: the menu offers only those
function setConn(st) {
  const was = CONN.known + "," + CONN.claude + "," + CONN.chatgpt + "," + CONN.fable + "," + CONN.extra;
  Object.assign(CONN, { known: true, claude: !!st.claude.connected, chatgpt: !!st.chatgpt.connected, fable: !!st.claude.fable, extra: !!st.claude.fable_extra });
  if (!CONN.fable && aiModel() === "fable") setPref("aiModel", "auto");        // the plan can't use it: back to 自動
  if (was !== CONN.known + "," + CONN.claude + "," + CONN.chatgpt + "," + CONN.fable + "," + CONN.extra && $("#ai-model")) renderAI();
}
function aiModels() {
  const gpt = (jevUsable() ? [["chatgpt", T("ChatGPT：自動（Jev 選）")]] : []).concat(GPT_MODELS.map(m =>
    ["chatgpt:" + m.slug, "ChatGPT " + m.name + T("：") + GPT_TIER[m.tier] + (m.legacy ? T("（舊版）") : "")]));
  if (CONN.known && !CONN.claude && !CONN.chatgpt) return [[aiModel(), T("還沒連接 AI")]];
  const all = (!CONN.known || CONN.claude ? claudeModels() : []).concat(!CONN.known || CONN.chatgpt ? gpt : []);
  if (!all.some(([v]) => v === aiModel()) && isGpt(aiModel()) && CONN.chatgpt) all.push([aiModel(), "ChatGPT " + aiModel().slice(8)]);
  return all;
}
// Fable is listed only for a plan that can use it, as ChatGPT's models are listed from the plan's own catalogue
const usableModel = () => aiModel() === "fable" && !CONN.fable ? (jevUsable() ? "auto" : "sonnet") : aiModel();      // a saved Fable the plan can't use is 自動 (without Jev: Sonnet)
const claudeModels = () => CLAUDE_MODELS.filter(([v]) => (v !== "fable" || CONN.fable) && (v !== "auto" || jevUsable())).map(([v, l]) => [v, v === "fable" && CONN.extra ? T("Claude Fable：最強、可能另外收費") : l]);
async function loadGptModels() {
  try { GPT_MODELS = (await api("/api/connect/chatgpt/models")).list || []; } catch (e) { GPT_MODELS = []; }
  if ($("#ai-model")) renderAI();
}
const AI_EFFORTS = [["auto", T("思考：自動")], ["low", T("思考：少")], ["medium", T("思考：一般")], ["high", T("思考：仔細")]];
function pref(k) { try { return localStorage.getItem("lumen." + k) || localStorage.getItem("notesapp." + k) || "auto"; } catch (e) { return "auto"; } }
function setPref(k, v) { try { localStorage.setItem("lumen." + k, v); } catch (e) {} }
const JNAMES = { jev: "Jev", claude: "Claude Code", chatgpt: "ChatGPT" }, JANY = () => Object.keys(JNAMES).filter(JSHARE);
const JSAY = () => { const on = JANY().map(k => JNAMES[k]); return on.length ? KL("今天的日記會提供給 {0}。", on.join(T("、"))) : T("日記只留在這台電腦。"); };
const JSHARE = k => !!(S.tree && S.tree.journal_share && S.tree.journal_share[k]);   // who the user lets see the journal
// Without Jev nothing picks for you: no 自動 in the menus, and a saved 自動 shows as the model and thinking you last picked
// yourself, else Sonnet at 一般, as an ordinary choice (2026-12-10, the user). With Jev again, 自動 is back as it was.
const lastPick = (k, ok, dflt) => { const v = pref(k); return v !== "auto" && ok(v) ? v : dflt; };
const aiModel = () => { const m = pref("aiModel"); if (jevUsable() || (m !== "auto" && m !== "chatgpt")) return m;
  if (m === "auto") return lastPick("aiModelLast", v => CLAUDE_MODELS.some(([x]) => x === v && x !== "auto") && (v !== "fable" || CONN.fable), "sonnet");
  const g = GPT_MODELS.find(x => x.tier === "balanced") || GPT_MODELS[0];
  return lastPick("aiModelLastGpt", v => isGpt(v) && v !== "chatgpt" && (!GPT_MODELS.length || GPT_MODELS.some(x => "chatgpt:" + x.slug === v)), g ? "chatgpt:" + g.slug : m); };
const aiEffort = () => { const e = pref("aiEffort"); return jevUsable() || e !== "auto" ? e : lastPick("aiEffortLast", v => AI_EFFORTS.some(([x]) => x === v), "medium"); };
const aiEfforts = () => AI_EFFORTS.filter(([v]) => v !== "auto" || jevUsable());
S.rtab = "note";

function questionLike(raw) {
  return /[?？]\s*$/.test(raw) || /(嗎|吗|呢)\s*$/.test(raw) || raw.length >= 18 ||
    /^(為什麼|为什么|怎麼|怎么|怎樣|如何|什麼|什么|哪|是否|有沒有|有没有|請|请|幫我|帮我|比較|比较|總結|总结|解釋|解释|整理|列出|找出|告訴|告诉)/.test(raw) ||
    /^(what|why|how|who|when|which|compare|summari[sz]e|explain|list)\b/i.test(raw);
}

function showRight(name) {
  if (rightHidden()) toggleSide("right");
  S.rtab = name;
  document.querySelectorAll(".rtabs button").forEach(b => b.classList.toggle("on", b.dataset.rtab === name));
  $("#panel").hidden = name !== "note"; $("#ai").hidden = name !== "ai";
  if (name === "ai") { if (!$("#ai").innerHTML) renderAI(); updateAICtx(); }
  railSync();
}
document.querySelector(".rtabs").addEventListener("click", e => { const b = e.target.closest("[data-rtab]"); if (b) showRight(b.dataset.rtab); });

function aiContext() {
  if (AI.ctx === null) return null;
  const t = tab();
  const c = AI.ctx && AI.ctx.path ? AI.ctx           // picked from the suggestions under the box (2026-12-04), or set by 問 AI on a page
    : t && t.kind === "note" && t.note ? { path: t.path, title: t.title, private: !!t.note.private } : null;
  // a day of the journal, however it became the background (its 問 AI, the search box): marked, so askAI sends it when
  // 日記給誰看 lets that AI see it, and keeps what was said about it out of later questions (2026-12-09, the user)
  return c && c.private && !c.journal && inJournal(c.path) ? Object.assign({}, c, { journal: true }) : c;
}
// the journal as the background goes to the AI the question goes to only when 日記給誰看 lets that one see it
const jSees = (ctx, model) => !!ctx && !!ctx.journal && JSHARE(isGpt(model || usableModel()) ? "chatgpt" : "claude");

// a Fable run was refused: ask again whether this plan can use it (the server remembers a refusal)
async function refreshFable() { try { setConn(await api("/api/connect/status")); } catch (e) {} }
// opt (from a suggested model): the model for this question only, with the same background and files as before;
// find: what the knowledge base is searched for, when not the question itself (請 AI 看看這段: NX.readFind)
// opt.guide ({ids, lang, page}, guide.js): asked from the 使用說明 with its passages only, never a note (server.py api_guide_ask);
// it opens a new conversation and is answered there like any other question (2026-12-12, the user: not inside the guide page)
// a question typed in the conversation: in one the guide began, the guide answers it again (guide.js askMore; the user, 2026-12-12)
function askInChat(q) {
  const g = AI.turns.length && AI.turns[0].guide;
  if (g && window.NX && NX.guide && NX.guide.askMore && String(q || "").trim()) { $("#ai-input").value = ""; return NX.guide.askMore(String(q).trim(), [...AI.turns].reverse().find(t => t.guide).guide); }
  return askAI(q);
}
async function askAI(q, opt, find) {
  q = String(q || "").trim();
  if (!q) return;
  const g = opt && opt.guide;
  if (!opt || g) { input.value = ""; quick.hidden = true; input.blur(); }
  if ($("#ai-input") && !opt) $("#ai-input").value = "";
  if (g && !g.more) NX.askFresh = true;              // a conversation of its own (one.js showRight); the next question in it stays there
  showRight("ai");
  AI.list = null;
  const turn = { q, ctx: opt ? opt.ctx : aiContext(), attach: opt ? opt.attach : AI.attach.slice(), find, guide: g || undefined, status: g ? "asking" : "finding", sources: [], text: "" };
  AI.turns.push(turn); renderAI();
  if (!g) {
    const jev = jevUsable();
    const fq = String(find || q);
    let r = jev ? JEV_CACHE.get(jevKey(fq)) : null;
    try { if (!r || r.error) r = await api("/api/search?q=" + encodeURIComponent(fq) + (jev ? "" : "&mode=bm25")); }
    catch (e) { r = { mode: "bm25", results: [], error: e.message }; }
    if (turn.early) return;
    turn.mode = r.mode; turn.searchError = r.error; turn.sources = (r.results || []).filter(x => !x.bm25).slice(0, 8);   // the AI gets Jev's pages only, as before (2026-12-13: the search now leaves out those at 0.2 or below, and the keyword rows after them must not move up into their place)
    turn.status = "asking"; renderAI();
  }
  // what was said about the journal stays in that one question: it never goes along with a later one, to anyone
  const seesJ = turn.jSent = jSees(turn.ctx, opt && opt.model);
  const history = AI.turns.filter(t => t !== turn && t.status === "done" && !(t.ctx && t.ctx.journal)).map(t => ({ q: t.q, a: t.text }));
  try {
    const pick = opt && opt.model || usableModel(), gpt = isGpt(pick);
    const a = g ? await api("/api/guide/ask", { q, ids: g.ids, lang: g.lang, page: g.page, provider: gpt ? "chatgpt" : "claude", model: pick, effort: aiEffort(), jev: !!jevUsable() })
      : await api("/api/ai/ask", { q, context: turn.ctx && (!turn.ctx.private || seesJ) ? turn.ctx.path : null, journal: seesJ, attach: turn.attach.map(x => x.path),
      sources: turn.sources.map(x => x.path), history, provider: gpt ? "chatgpt" : "claude",
      model: pick, effort: aiEffort(), jev: !!jevUsable() });
    Object.assign(turn, { id: a.id, used: a.used, ctxUsed: a.context, attUsed: a.attached || [], choice: a.choice, status: "writing" });
  } catch (e) {
    turn.status = "error"; turn.error = e.message; renderAI();
    if (e.data && e.data.connect) showConnect();
    return;
  }
  if (turn.early) { turn.status = "stopped"; stopTurn(turn); return renderAI(); }
  renderAI();
  return pollAsk(turn);
}
async function pollAsk(turn, again) {                // again: read back after a reload; an answer the server no longer has shows as stopped
  let miss = 0;
  while (turn.status === "writing") {
    await new Promise(res => setTimeout(res, 250));
    let p;
    try { p = await api("/api/ai/poll?id=" + turn.id); miss = 0; }
    catch (e) { if (!(e.data) && ++miss < 20) continue; if (again) turn.status = "stopped"; else { turn.status = "error"; turn.error = e.message; } break; }
    const changed = p.text !== turn.text || p.status !== "running";
    if (p.model !== turn.model || p.why !== turn.why || p.retried !== turn.retried || !!p.held !== !!turn.held) Object.assign(turn, { model: p.model, effort: p.effort, why: p.why, retried: p.retried, held: p.held }), renderAI();
    turn.suggest = p.suggest || null;
    turn.text = p.text; turn.seconds = p.seconds; turn.resets = p.resets;
    if (p.status !== "running") { turn.status = p.status; turn.error = p.error; if (p.status === "error" && p.model === "fable") refreshFable(); }
    if (changed) p.status === "running" ? patchTurn(turn) : renderAI();
  }
  renderAI();
}

// ------------------------------------------------------------ the wiki agent (plan → your OK → act → undo)
const AGENT_STEPS = 6;
async function startAgent(task, extra) {
  if (S.tree.read_only) return toast(S.tree.protected ? T("這個資料夾受保護：筆記、日記和知識庫都只能讀取，不能修改。") : T("這個資料夾現在是唯讀模式，只能讀取，不能修改。"));
  showRight("ai");
  const m = usableModel(), e = aiEffort(), gpt = isGpt(m);
  AI.list = null;
  const turn = { kind: "agent", task, key: extra && extra.key, status: "starting", steps: [] };
  AI.turns.push(turn); renderAI();
  // 自動（Jev 選）: Jev picks for the job too (2026-12-10, the user); where Jev may not see it, the model and thinking you last picked
  const body = Object.assign({ task, provider: gpt ? "chatgpt" : "claude", model: m, effort: e, jev: !!jevUsable(), ui_lang: LANG,
    last_model: pref(gpt ? "aiModelLastGpt" : "aiModelLast"), last_effort: pref("aiEffortLast") }, extra);
  try { const r = await api("/api/agent/start", body); turn.id = r.id; }
  catch (err) {
    if (err.data && err.data.running) resumeAgent(err.data.running);
    turn.status = "error"; turn.error = err.message; renderAI();
    if (err.data && err.data.connect) showConnect();
    return;
  }
  pollAgent(turn);
}
// 停止: what the button says until the run has really ended; a failed try gives the button back
function stopTurn(t) {
  t.stopping = true;
  api(t.kind === "agent" ? "/api/agent/stop" : "/api/ai/stop", { id: t.id })
    .catch(err => { t.stopping = false; toast(T("停止失敗：") + err.message); renderAI(); });
}
const stopBtn = (attr, t) => '<div class="ai-acts"><button ' + attr + '="' + esc(t.id) + '"' + (t.stopping ? " disabled" : "") + ">" + (t.stopping ? T("正在停止…") : T("停止")) + "</button></div>";
function leave(t) {
  if (t.kind === "agent") return;
  if (t.status === "writing") stopTurn(t); else if (t.status === "finding" || t.status === "asking") { t.early = true; t.status = "stopped"; }
}
// a run this page doesn't show (reloaded, a new chat, another window): show it again, with its buttons
function resumeAgent(id) {
  if (!id || AI.turns.some(t => t.id === id)) return;
  const turn = { kind: "agent", id, status: "planning", steps: [] };
  AI.turns.push(turn); renderAI(); pollAgent(turn);
}
async function pollAgent(turn) {
  let last = "", miss = 0;
  for (;;) {
    let p;
    try { p = await api("/api/agent/poll?id=" + turn.id); miss = 0; }
    catch (e) { if (!(e.data) && ++miss < 10) { await new Promise(res => setTimeout(res, 1000)); continue; } turn.status = "error"; turn.error = e.message; break; }   // a hiccup: the run goes on, so its stop button stays
    Object.assign(turn, p);
    const sig = p.status + p.steps.length + (p.live || "").length, st = p.status + "|" + !!p.plan;
    if (sig !== last) { last = sig; if (st === turn._st) patchTurn(turn); else { turn._st = st; renderAI(); } }   // progress inside a stage: only this job is redrawn (scrolling is never cut); a new stage redraws all
    if (!["planning", "acting"].includes(p.status)) break;
    await new Promise(res => setTimeout(res, 1000));
  }
  renderAI();
  if (turn.status === "error" && turn.model === "fable") refreshFable();
  if (turn.status === "done") { await refreshTree(); await syncPanel(); }
}
const KIND = { created: T('<span class="ag-k created">新增</span>'), changed: T('<span class="ag-k changed">更改</span>'), deleted: T('<span class="ag-k deleted">刪除</span>') };
function stepsHtml(t, phase) {
  const st = t.steps.filter(x => x.phase === phase);
  if (!st.length) return "";
  const row = x => '<div class="ag-step' + (x.ok === false ? " bad" : "") + '">' + (x.ok === false ? "✗ " : x.ok ? "· " : "… ") + esc(TS(x.what)) + "</div>";
  const live = (phase === "plan" ? t.status === "planning" : t.status === "acting");
  if (live) return '<div class="ag-steps">' + st.slice(-AGENT_STEPS).map(row).join("") + "</div>";
  return '<details class="ag-steps"><summary>' + (phase === "plan" ? T("閱讀和搜尋的步驟") : T("做過的步驟")) + "</summary>" + st.map(row).join("") + "</details>";
}
function planHtml(plan, task) {
  if (!plan) return T('<div class="banner">AI 沒有照格式列出計畫。閱讀上面它寫的內容，再決定要不要繼續。</div>');
  const li = xs => xs.map(x => "<li>" + x + "</li>").join("");
  let h = '<div class="ag-plan"><div class="ag-sum">' + esc(plan.summary || "") + "</div>";
  if ((plan.takeaways || []).length) h += (task === "contradiction" ? "<h4>" + T("兩邊的說法") + "</h4><ul>" : T("<h4>這篇筆記的重點</h4><ul>")) + li(plan.takeaways.map(esc)) + "</ul>";
  if ((plan.create || []).length) h += KL("<h4>新增 {0} 個頁面</h4><ul>", plan.create.length) + li(plan.create.map(x => md("[[" + x.page + "]]").replace(/^<p>|<\/p>$/g, "") +  ' <span class="muted">' + esc(TYPE_ZH[x.type] || x.type || "") + "</span><div class=\"muted\">" + esc(x.why || "") + "</div>")) + "</ul>";
  if ((plan.update || []).length) h += KL("<h4>更新 {0} 個頁面</h4><ul>", plan.update.length) + li(plan.update.map(x => md("[[" + x.page + "]]").replace(/^<p>|<\/p>$/g, "") + '<div class="muted">' + esc(x.why || "") + "</div>")) + "</ul>";
  if (plan.notes) h += T('<h4>其他說明</h4><p class="muted">') + esc(plan.notes) + "</p>";
  return h + "</div>";
}
const AG_SEEN = new Map();   // turn id → status last rendered; a new stage (plan ready, done) enters once
const AG_ENTER = new Map();  // turn id → time the entrance started: renders in the same moment (pollAgent renders twice) keep it
function agentHtml(t) {
  const name = { ingest: T("整理筆記"), analysis: T("儲存進知識庫"), lint: T("檢查知識庫"), contradiction: T("記錄衝突") }[t.task] || T("工作");
  let h = '<div class="ai-turn ag"><div class="ai-q">' + esc(TS(t.label) || name) + "</div>";
  const prev = AG_SEEN.get(t.id); AG_SEEN.set(t.id, t.status);
  if (prev !== undefined && prev !== t.status && (t.status === "waiting" || t.status === "done")) AG_ENTER.set(t.id, performance.now());
  const enter = performance.now() - (AG_ENTER.get(t.id) || -1e9) < 32;   // within one frame of the stage change; later re-renders don't replay it
  const open = () => '<div class="ag-stage' + (enter ? " ag-enter" : "") + '">';
  h += '<div class="ai-a">';
  if (t.status === "starting") h += T('<div class="muted"><span class="spin"></span> 正在準備…</div>');
  const rec = t.task === "contradiction";   // 記下矛盾: its own words, not an ingest's (2026-12-09)
  if (t.status === "planning") h += rec ? '<div class="muted"><span class="spin"></span> ' + T("AI 正在閱讀兩邊的說法…") + "</div>" : T('<div class="muted"><span class="spin"></span> AI 正在閱讀這篇筆記，規劃怎麼整理…</div>');
  h += stepsHtml(t, "plan");
  let s1 = h.length;
  if (t.message) h += md(t.message);
  if (t.plan !== undefined && t.status !== "planning" && t.status !== "starting" && t.task && (t.message || t.plan)) h += planHtml(t.plan, t.task);
  if (t.status === "waiting") h += T('<p class="note-line">這是 AI 的計畫，還沒更改任何檔案，想調整就在輸入框寫下來。</p><textarea class="ag-note" rows="2" placeholder="例如：不要新增「X」頁面；整篇筆記都要閱讀"></textarea>') +
    '<div class="ai-acts"><button class="primary" data-ag-go="' + esc(t.id) + (rec ? '">' + T("記錄下來") + '</button><button data-ag-cancel="' : T('">開始整理</button><button data-ag-cancel="')) + esc(t.id) + T('">取消</button></div>') +
    T('<p class="muted small">AI 只更改知識庫的頁面，不滿意可以全部復原。</p>');
  if (t.status === "waiting") h = h.slice(0, s1) + open() + h.slice(s1) + "</div>";
  if (t.status === "acting") h += rec ? '<div class="muted"><span class="spin"></span> ' + T("AI 正在把衝突記錄到頁面上…") + "</div>" : T('<div class="muted"><span class="spin"></span> AI 正在寫摘要、補進相關的頁面…</div>');
  h += stepsHtml(t, "act");
  if (t.status === "acting" && t.live) h += '<div class="muted small">' + esc(t.live.slice(-200)) + "</div>";
  let s2 = h.length;
  if (t.status === "done" || ((t.status === "stopped" || t.status === "error") && (t.changes || []).length)) {
    if (t.report && t.status === "done") h += md(t.report);
    const ch = t.changes || [];
    h += '<div class="ag-changes"><h4>' + (ch.length ? KL("更改了 {0} 個檔案", ch.length) : T("沒有更改任何檔案")) + (t.undone ? T("（已全部復原）") : "") + "</h4>" +
      ch.map(c => '<div class="ag-ch">' + (KIND[c.kind] || '<span class="ag-k">' + esc(c.kind) + "</span>") + '<a class="wl" data-path="' + esc(c.path) + '">' + esc(c.path.replace(/^wiki\//, "").replace(/\.md$/, "")) + "</a>" +
        '<button class="ghost" data-ag-diff="' + esc(c.path) + '" data-ag-id="' + esc(t.id) + T('">差異</button></div>')).join("") + "</div>";
    if ((t.outside || []).length) h += T('<div class="banner">注意：這段時間知識庫以外也有檔案被更改：') + t.outside.slice(0, 5).map(esc).join(T("、")) + "</div>";
    if (ch.length && !t.undone) h += '<div class="ai-acts"><button data-ag-undo="' + esc(t.id) + T('">全部復原</button></div>');
  }
  if (t.status === "done" && t.part && t.part.next && !t.undone)
    h += KL('<p class="muted small">這篇筆記很長，這次整理第 {0} 部分，共 {1} 部分。</p>', t.part.i + 1, t.part.n) +
      '<div class="ai-acts"><button class="primary" data-ag-next="' + esc(t.part.path) + '" data-ag-part="' + t.part.next.i + T('">整理下一部分：') + esc(t.part.next.name) + "</button></div>";
  else if (t.status === "done" && t.part && !t.part.next) h += T('<p class="muted small">這篇筆記的 ') + t.part.n + T(" 個部分都整理過了。</p>");
  if (t.status === "done") h = h.slice(0, s2) + open() + h.slice(s2) + "</div>";
  if (t.status === "error") h += T('<div class="banner">沒有完成：') + esc(errSay(t)) + (/log ?in|login|auth|登入/i.test(t.error || "") ? T("。在終端機輸入 <code>claude</code> 登入後再試。") : "") + "</div>";
  if (t.status === "stopped") h += T('<div class="ai-meta">已停止。</div>');
  if (t.status === "cancelled") h += T('<div class="ai-meta">沒有執行。</div>');
  if (["planning", "acting"].includes(t.status)) h += stopBtn("data-ag-stop", t);
  return h + "</div></div>";
}

// A run's error as the page says it. The usage-limit sentence names when the limit resets: the server writes the time as
// this computer's clock, the page redraws it in its own language (下午6:50, 6:50 PM, 18:50), with the date when not today.
function errSay(t) {
  const s = TS(t.error || "");
  if (!t.resets) return s;
  const d = new Date(t.resets * 1000), today = d.toDateString() === new Date().toDateString();
  return s.replace(/(\d{1,2}\/\d{1,2} )?\d{1,2}:\d{2}/, d.toLocaleString(LANG, Object.assign(today ? {} : { month: "numeric", day: "numeric" }, { hour: "numeric", minute: "2-digit" })));
}

function turnHtml(t) {
  if (t.kind === "agent") return agentHtml(t);
  let h = '<div class="ai-turn"><div class="ai-q">' + esc(t.q) + "</div>";
  // jSent: whether the journal went with this question (a turn saved before 2026-12-09 has none: then a journal background was sent)
  if (t.guide) h += T('<div class="ai-ctxline">背景：') + esc(T("Lumen 使用說明")) + "</div>";   // the manual's passages, no note
  if (t.ctx) h += T('<div class="ai-ctxline">背景：') + esc(t.ctx.title) + (t.ctx.private && (t.jSent === undefined ? !t.ctx.journal : !t.jSent) ? T("（日記，不提供給 AI）") : "") + "</div>";
  const early = '<div class="ai-acts"><button data-stop-early="' + AI.turns.indexOf(t) + '">' + T("停止") + "</button></div>";
  if (t.status === "finding") return h + T('<div class="ai-a muted"><span class="spin"></span> 搜尋相關的頁面…</div>') + early + "</div>";
  if (t.status === "asking") return h + T('<div class="ai-a muted"><span class="spin"></span> 交給 Claude Code…</div>') + early + "</div>";
  if (t.status === "writing" && !t.text) h += '<div class="ai-a muted"><span class="spin"></span> ' + (!t.model ? (t.choice === "auto" ? T("Jev 正在選模型…") : T("正在準備…")) :
    esc(cap(t.model)) + (t.held ? T(" 在寫，Jev 正在確認開頭…") : t.retried ? T(" 重新回答（第 ") + (t.retried + 1) + T(" 次）…") : T(" 想一下…"))) + "</div>";
  h += '<div class="ai-a">' + (t.text ? (t.guide && window.NX && NX.guide ? NX.guide.marks(md(t.text)) : md(t.text)) : "") + (t.status === "writing" && t.text ? '<span class="ai-caret"></span>' : "");
  if (t.status === "error" && t.suggest) h += suggestHtml(t);
  else if (t.status === "error") h += T('<div class="banner">沒有回答：') + esc(errSay(t)) +
    (/log ?in|login|auth|登入/i.test(t.error || "") ? T("。在終端機輸入 <code>claude</code> 登入後再試。") : "") + "</div>";
  if (t.status === "stopped") h += T('<div class="ai-meta">已停止。</div>');
  if (t.status !== "writing") h += readHtml(t);
  if (t.status === "writing") h += stopBtn("data-stop", t);
  else if (t.status === "done" && t.guide) h += /\[c:\w+\]/.test(t.text) ? '<div class="ai-meta">' + esc(T("按框起來的名稱，畫面上的那個按鈕會亮起來。")) + "</div>" : "";   // an answer from the guide: nothing to save into the knowledge base
  else if (t.status === "done") h += '<div class="ai-acts">' + (t.ctx && t.ctx.journal ? "" : '<button data-save="' + AI.turns.indexOf(t) + T('" title="把這個回答整理成知識庫裡的一個頁面，之後搜尋得到">儲存進知識庫</button>')) +
    (t.ctx && !t.ctx.private && mine(t.ctx.path) ? '<button data-ingest="' + esc(t.ctx.path) + T('">整理「') + esc(t.ctx.title) + T("」</button>") : "") + "</div>";
  return h + "</div></div>";
}

// The pages the AI read for this answer, as links (2026-12-13, the user: the list came back without the line it hung on, so no
// count, model or seconds): the background note, the files picked with @ and the pages found; for an answer from the guide,
// the guide's pages its passages come from. Closed until pressed; it opens like a menu (chat-side.css .ai-used) and stays
// open through a redraw (t.readOpen).
function readHtml(t) {
  let links = "";
  if (t.guide) {
    const ids = [...new Set(((t.guide && t.guide.ids) || []).slice(0, 8).map(i => String(i).split(":")[0]))];
    links = ids.length && window.NX && NX.guide && NX.guide.marks ? NX.guide.marks(ids.map(id => "[p:" + id + "]").join("")) : "";
  } else {
    const seen = new Set(t.ctxUsed && t.ctxUsed.path ? [t.ctxUsed.path] : []), all = (t.attUsed || []).concat(t.used || []).filter(u => u && u.path && !seen.has(u.path) && seen.add(u.path));   // the background note is already named above it (2026-12-13, the user)
    links = all.map(u => '<a class="wl" data-path="' + esc(u.path) + '">' + esc(u.title || baseName(u.path)) + "</a>").join("");
  }
  if (!links) return "";
  return '<details class="ai-used" data-read="' + AI.turns.indexOf(t) + '"' + (t.readOpen ? " open" : "") + "><summary>" + esc(T("閱讀了這些頁面")) + '</summary><div class="ai-used-list">' + links + "</div></details>";
}
// opened by a press or a key (Enter or Space on the label is a click too): only then does the list grow in; a redraw shows it as it is
$("#ai").addEventListener("click", e => {
  const s = e.target.closest(".ai-used > summary"); if (!s) return;
  const d = s.parentElement, t = AI.turns[+d.dataset.read];
  d.classList.toggle("opening", !d.open);
  if (t) t.readOpen = !d.open;
}, true);

// Three runs gave no proper answer: say so once and offer the other models (nothing runs until one is pressed)
function suggestHtml(t) {
  const others = claudeModels().filter(([v]) => v !== "auto" && v !== t.suggest).map(([v]) => [v, "Claude " + cap(v) + (v === "fable" && CONN.extra ? T("（可能另外收費）") : "")])
    .concat(CONN.chatgpt ? [["chatgpt", "ChatGPT"]] : []);
  return '<div class="banner">' + esc(cap(t.suggest)) + T(" 試了 3 次都沒有正常回答，要換一個模型嗎？") + "</div>" +
    '<div class="ai-acts">' + others.map(([v, l]) => '<button data-retry-model="' + v + '" data-retry-turn="' + AI.turns.indexOf(t) + '">' + esc(l) + "</button>").join("") + "</div>";
}
const cap = m => m ? m[0].toUpperCase() + m.slice(1) : "";
document.addEventListener("change", e => {
  const v = e.target.value, own = v !== "auto" && v !== "chatgpt";   // a model or thinking you picked yourself: what shows without Jev
  if (e.target.id === "ai-model") { setPref("aiModel", v); if (own) setPref(isGpt(v) ? "aiModelLastGpt" : "aiModelLast", v); }
  if (e.target.id === "ai-effort") { setPref("aiEffort", v); if (own) setPref("aiEffortLast", v); }
});

// the conversation follows the newest words, like any chat (2026-12-04, the user's choice: before, the question stayed at
// the top and a long answer ran on below the box). Scrolling up to read stops it; back at the bottom it follows again.
function showTurn(c) { if (!AI.list) c.scrollTop = c.scrollHeight; }   // 對話紀錄 opens at the top, the newest first

// While an answer is written (2026-12-07): only that answer is redrawn, so the conversation is never rebuilt under your
// fingers (a trackpad's glide goes on, the scroll stays yours). New paragraphs arrive like a new step (opacity + 4px,
// 160ms); following the newest words glides down (220ms ease-out) instead of jumping. Away from the bottom, a ↓ button
// takes you back and following starts again.
const convGap = c => c.scrollHeight - c.scrollTop - c.clientHeight;
function downBtn(c) { const b = $("#ai .ai-down"); if (b && c) b.classList.toggle("on", !AI.list && convGap(c) > 120); }
let glideRaf = 0;
// the pointer on an answer's buttons (停止 above all): the conversation does not glide on under it, or 停止 runs away from the
// pointer while the answer comes in (2026-12-12, the user's recording: three tries before it stopped). It follows again after.
const aimed = c => !!c.querySelector(".ai-acts:hover") || !!(STOP_DOWN.b && c.contains(STOP_DOWN.b));
const STOP_DOWN = { b: null, r: null, at: 0 };
function glideEnd(c, ms) {
  cancelAnimationFrame(glideRaf);
  const from = c.scrollTop, t0 = performance.now(), d = ms || 220;
  const step = n => { if (c._held || !c.isConnected || aimed(c)) return; const k = Math.min(1, (n - t0) / d), e = 1 - Math.pow(1 - k, 3);
    c.scrollTop = from + (c.scrollHeight - c.clientHeight - from) * e; if (k < 1) glideRaf = requestAnimationFrame(step); else downBtn(c); };
  glideRaf = requestAnimationFrame(step);
}
function patchTurn(turn) {
  const c = $("#ai-conv"), all = c ? c.querySelectorAll(":scope > .ai-turn") : [], i = AI.turns.indexOf(turn), el = all[i];
  if (!c || AI.list || !el || all.length !== AI.turns.length) return renderAI();
  const body = x => x ? [...x.children].filter(y => !y.matches(".cs-side, .ai-caret")) : [];
  const n0 = body(el.querySelector(":scope > .ai-a:not(.muted)")).length, hadText = !!el.querySelector(":scope > .ai-a:not(.muted)");
  const tmp = document.createElement("div"); tmp.innerHTML = turnHtml(turn); const nw = tmp.firstElementChild; if (!nw) return renderAI();
  // the buttons that are the same stay the same elements (停止 above all): one redrawn under a press lost the click, as the
  // answer came in four times a second (2026-12-12, the user: 「按停止沒有反應」)
  const sig = b => [...b.attributes].filter(x => x.name !== "class").map(x => x.name + "=" + x.value).join(" ") + "|" + b.textContent, olds = [...el.querySelectorAll(".ai-acts button")];
  const had = olds.includes(document.activeElement) && document.activeElement;   // a button reached with Tab keeps the focus
  el.replaceWith(nw); if (window.csSide) window.csSide();
  nw.querySelectorAll(".ai-acts button").forEach(b => { const i = olds.findIndex(o => sig(o) === sig(b)); if (i >= 0) b.replaceWith(olds.splice(i, 1)[0]); });
  if (had && had.isConnected) had.focus({ preventScroll: true });
  if (turn.kind !== "agent") body(nw.querySelector(":scope > .ai-a:not(.muted)")).slice(hadText ? n0 : 0).forEach(x => x.classList.add("cs-new-step"));   // a job's new steps are marked by chat-side.js
  if (!c._held && i === AI.turns.length - 1) glideEnd(c); else downBtn(c);
}

function renderAI() {
  const el = $("#ai");
  const old = $("#ai-input"), draft = old ? old.value : "", focused = old && document.activeElement === old, caret0 = old ? old.selectionStart : 0;
  const conv0 = $("#ai-conv"), turn = AI.turns[AI.turns.length - 1], asked = turn && turn !== AI.seen && !turn.restored;   // a question just asked is shown, wherever you had scrolled to
  if (!AI.list) AI.seen = turn;
  const atEnd = conv0 && conv0.scrollHeight - conv0.scrollTop - conv0.clientHeight < 4;   // measured now: you may have just come back down before the scroll event
  const held = conv0 && conv0._held && !atEnd && !asked, was = conv0 ? conv0.scrollTop : 0;   // you scrolled up by yourself: it stays where you are
  let conv = "";
  if (!AI.turns.length) {
    const ctx = aiContext();
    const ex = askIdeas(ctx);
    conv = T('<div class="ai-intro"><h3>問 AI</h3><p>Lumen 會把相關的頁面和打開的筆記提供給 AI，AI 只回答，不更改檔案。</p>') +
      '<div class="ai-examples">' + ex.map(x => '<button data-example="' + esc(x) + '">' + esc(x) + "</button>").join("") + "</div></div>";
  }
  conv += AI.turns.map(turnHtml).join("");
  if (AI.list) conv = chatListHtml();
  el.innerHTML = '<div class="ai-head"><span>' + (AI.list ? T("對話紀錄") : T("對話")) + "</span><span>" +
    (AI.list ? T('<button class="ghost" data-chats-close>回到對話</button>') : T('<button class="ghost" data-chats>對話紀錄</button>')) +
    (AI.turns.length || AI.list ? T('<button class="ghost" data-new>新對話</button>') : "") + "</span></div>" +
    '<div class="ai-conv" id="ai-conv">' + conv + "</div>" +
    '<div class="ai-down-wrap"><button type="button" class="ai-down" title="' + T("到最新的地方") + '" aria-label="' + T("到最新的地方") + '"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4v12M5 11l5 5 5-5"/></svg></button></div>' +
    '<div class="ai-composer"><div id="ai-at" class="ai-at" hidden></div><div id="ai-ctx" class="ai-ctx"></div>' +
    T('<textarea id="ai-input" rows="2" placeholder="接著問…（Enter 送出，輸入 @ 選擇背景）"></textarea>') +
    T('<div class="ai-send-row"><select id="ai-model" title="回答用的模型">').replace('<div class="ai-send-row">', '<div class="ai-send-row"><button class="ai-opt" id="ai-opt" type="button"></button>') + aiModels().map(([v, l]) => '<option value="' + v + '"' + (v === aiModel() ? " selected" : "") + ">" + l + "</option>").join("") +
    "</select>" +
    (jevUsable() ? T('<select id="ai-effort" title="AI 回答前要想多久。選「自動」時，照你在問題裡的要求；沒說的話，由 Jev 依問題難度決定。">') : T('<select id="ai-effort" title="AI 回答前要想多久。">')) + aiEfforts().map(([v, l]) => '<option value="' + v + '"' + (v === aiEffort() ? " selected" : "") + ">" + l + "</option>").join("") +
    T('</select><button class="primary" id="ai-send">送出</button></div><div id="ai-sends" class="muted"></div></div>');
  const inp = $("#ai-input"); inp.value = draft; if (focused) inp.focus();
  const c = $("#ai-conv"); c._held = !!held; if (AI.list) c.scrollTop = conv0 && conv0.querySelector(".chat-list") ? was : 0; else if (held) c.scrollTop = was; else showTurn(c);
  // held: you are reading further up. Any move up lets go at once (wheel, trackpad, scrollbar, keys); following starts
  // again only when you are back at the very bottom (2026-12-04, the user's rule). Lumen itself only ever scrolls down.
  let prev = c.scrollTop;
  c.addEventListener("wheel", e => { if (e.deltaY < 0) { c._held = true; cancelAnimationFrame(glideRaf); } }, { passive: true });
  const hand = () => { c._hand = performance.now(); };   // your own hand on the conversation: only then does a move up count as reading back
  ["pointerdown", "touchmove", "keydown"].forEach(k => c.addEventListener(k, hand, { passive: true }));
  if (!window.__convKeys) { window.__convKeys = true; document.addEventListener("keydown", e => { const k = $("#ai-conv"); if (k && /^(PageUp|ArrowUp|Home| )$/.test(e.key) && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) k._hand = performance.now(); }, true); }
  c.addEventListener("scroll", () => { const up = c.scrollTop < prev - 1; prev = c.scrollTop;
    if (up && performance.now() - (c._hand || 0) < 600) { c._held = true; cancelAnimationFrame(glideRaf); } else if (c.scrollHeight - c.scrollTop - c.clientHeight < 4) c._held = false; downBtn(c); }, { passive: true });
  $("#ai .ai-down").addEventListener("click", () => { c._held = false; glideEnd(c, 320); });
  downBtn(c);
  updateAICtx();
  if (focused && AT.start >= 0) { inp.selectionStart = inp.selectionEnd = caret0; renderAt(inp); }   // a redraw (the connection check) mustn't close the @ list
  saveChat();
}

// What to ask, at most three (2026-12-12, the user: not the same two questions for everyone): the open note first, then from the
// pages you go to most (km.habit, as the map's 「你常看的頁面」: a month halves a visit). Two of them that link to each other: how
// they relate; the most visited page: what the notes say about it; the note you open most: its main points. Nothing is sent
// anywhere to make them. Journals and notes closed to AI are never named; a question already asked lately is not offered again.
// With no habits yet, the map's own start questions (home.js startQs: the pages most linked).
function askIdeas(ctx) {
  const out = [], said = new Set(), put = q => { if (!q || said.has(q) || out.includes(q) || out.length >= 3) return false; out.push(q); return true; };
  try { NX.Mind.all().forEach(x => { if (x.q) said.add(x.q); }); } catch (e) {}
  if (ctx && !ctx.private) put(((S.tree && S.tree.pages) || []).some(p => p.path === ctx.path) ? T("這個頁面的重點是什麼？") : T("這篇筆記的重點是什麼？"));
  let h = {}; try { h = JSON.parse(localStorage.getItem("km.habit")) || {}; } catch (e) {}
  const now = Date.now(), page = new Map(((S.tree && S.tree.pages) || []).map(p => [p.path, p])), note = new Set(((S.tree && S.tree.raw) || []).filter(f => /\.md$/i.test(f.path)).map(f => f.path));
  const often = Object.keys(h).filter(p => p !== (ctx && ctx.path) && h[p] && h[p].n > 0).map(p => [p, h[p].n * Math.pow(.5, (now - h[p].t) / 2592e6)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const pages = often.filter(p => page.has(p)).slice(0, 12), notes = often.filter(p => note.has(p) && !closed(p)), n0 = out.length;
  const brain = (window.NX && NX.brainData && NX.brainData.nodes) || [], near = p => (window.NX && NX.kmNear && NX.kmNear(p)) || ((brain.find(x => x.path === p) || {}).neighbors || []).map(x => x.path);
  const pair = pages.flatMap((p, i) => pages.slice(i + 1).filter(q => near(p).includes(q) || near(q).includes(p)).map(q => [p, q]))[0];
  const two = pair && put(KL("「{0}」和「{1}」有什麼關係？", page.get(pair[0]).title, page.get(pair[1]).title));
  const one = pages.find(p => !two || !pair.includes(p)); if (one) put(KL("筆記裡怎麼討論「{0}」？", page.get(one).title));   // the pair asked about already: its first page may stand alone
  if (notes[0]) put(KL("《{0}》的重點是什麼？", baseName(notes[0]).replace(/\.(pdf|html?|epub)$/i, "")));   // a PDF or web page saved as a note: its name without the old ending
  if (out.length === n0 && window.NX && NX.startQs && NX.brainData) try { NX.startQs(NX.brainData).forEach(put); } catch (e) {}
  return out;
}
// No background yet (2026-12-04): the notes open in tabs, then the Lumen AI pages you go to most, counted on this Mac
// (km.habit: walks, opens and questions; a month halves a visit). One tap makes it the background. Journals and private
// notes are never offered here.
function ctxSuggest(att) {
  const skip = new Set((att || []).map(a => a.path)), open = [], often = [];
  for (const t of S.tabs) if (t.kind === "note" && t.note && !t.note.private && !inJournal(t.path) && !skip.has(t.path)) { skip.add(t.path); open.push({ path: t.path, title: t.title }); }
  let h = {}; try { h = JSON.parse(localStorage.getItem("km.habit")) || {}; } catch (e) {}
  const now = Date.now(), page = new Map(((S.tree && S.tree.pages) || []).map(p => [p.path, p]));
  Object.keys(h).filter(p => page.has(p) && !skip.has(p)).map(p => [p, h[p].n * Math.pow(.5, (now - h[p].t) / 2592e6)]).sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(0, 4 - open.length)).forEach(([p]) => often.push({ path: p, title: page.get(p).title, type: page.get(p).type }));
  return { open: open.slice(0, 3), often };
}
function ctxSuggestHtml(att) {
  // the suggestions live in the @ list now (2026-12-04, the user's choice): this row only says how to get them
  return "";   // with no background the box itself says how to pick one (its placeholder): one line, not two
}
function updateAICtx() {
  const box = $("#ai-ctx");
  if (!box) return;
  const ctx = aiContext();
  const att = AI.attach.filter(a => !ctx || a.path !== ctx.path);
  const sees = jSees(ctx);                            // the journal goes along: the chip says to whom
  box.innerHTML = (ctx ? T('<span class="chip ctx">以「') + esc(ctx.title) + T("」為背景") + (sees ? KL("（日記，會提供給 {0}）", JNAMES[isGpt(usableModel()) ? "chatgpt" : "claude"]) : ctx.private ? T("（日記，不提供給 AI）") : "") + T(' <button data-ctx-off title="不要用它當背景">×</button></span>')
    : AI.ctx === null && tab() && tab().kind === "note" ? T('<button class="link-btn" data-ctx-on>＋ 用目前的筆記當背景</button>') : ctxSuggestHtml(att)) +
    att.map(a => '<span class="chip ctx at">@' + esc(a.title) + ' <button data-at-off="' + esc(a.path) + T('" title="不要用這個附件當背景">×</button></span>')).join("");
  $("#ai-sends").textContent = T("會提供給 ") + (isGpt(aiModel()) ? "ChatGPT" : "Claude Code") + T("：問題、相關的頁面") + (ctx && (!ctx.private || sees) ? T("、背景筆記") : "") +
    (att.length ? T("、@ 的附件") : "") + T("、這段對話。");
  aiOptLabel();
}

// 停止 works on the press and release, not on the browser's click: while an answer comes in, the answer is redrawn several
// times a second, and a button taken out of the page under a press gets no click even when it is put back; the conversation
// may also have moved it from under the pointer. Let go on it, or where it was pressed: it stops. Let go elsewhere: nothing.
const STOP_SEL = "[data-stop], [data-stop-early], [data-ag-stop]";
$("#ai").addEventListener("pointerdown", e => { const b = !e.button && e.target.closest(STOP_SEL); STOP_DOWN.b = b || null; STOP_DOWN.r = b ? b.getBoundingClientRect() : null; });
document.addEventListener("pointerup", e => {
  const { b, r } = STOP_DOWN; STOP_DOWN.b = STOP_DOWN.r = null; if (!b) return;
  const on = e.target.closest && e.target.closest(STOP_SEL), same = x => x && ["stop", "stopEarly", "agStop"].some(k => b.dataset[k] != null && x.dataset[k] === b.dataset[k]);
  if (!same(on) && (e.clientX < r.left - 4 || e.clientX > r.right + 4 || e.clientY < r.top - 4 || e.clientY > r.bottom + 4)) return;
  const now = same(on) ? on : b.isConnected ? b : [...document.querySelectorAll("#ai " + STOP_SEL)].find(same);
  if (!now || now.disabled) return;
  STOP_DOWN.at = performance.now(); now.click();   // the browser's own click, if it still comes, is not a second press
}, true);
$("#ai").addEventListener("click", e => {
  const a = e.target.closest("a.wl");
  if (a && a.dataset.path) { e.preventDefault(); openNote(a.dataset.path, { newTab: e.metaKey || e.ctrlKey }); return; }
  const att = e.target.closest("a.att");
  if (att) { e.preventDefault(); openNote(att.dataset.file); return; }
  const b = e.target.closest("button");
  if (!b) return;
  if ((b.dataset.gc || b.dataset.gp != null) && window.NX && NX.guide) return NX.guide.link(b);   // a control or a page named in an answer from the guide
  if (b.dataset.example) return askAI(b.dataset.example);
  if (b.dataset.retryModel) {                       // the same question, this model, this question only (the saved choice stays)
    const t = AI.turns[+b.dataset.retryTurn];
    if (t && t.suggest) { AI.turns.splice(+b.dataset.retryTurn, 1);        // the new try takes the place of the failed one
      return askAI(t.q, { model: b.dataset.retryModel, ctx: t.ctx, attach: t.attach || [], guide: t.guide }, t.find); }
    return;
  }
  if (b.matches(STOP_SEL) && e.detail && performance.now() - (STOP_DOWN.at || 0) < 800) return;   // already pressed (pointerup above)
  if (b.dataset.stopEarly) { const t = AI.turns[+b.dataset.stopEarly]; if (t) { t.early = true; t.status = "stopped"; renderAI(); } return; }   // before anything is asked
  if (b.dataset.stop) { const t = AI.turns.find(x => x.id === b.dataset.stop); if (t) { stopTurn(t); renderAI(); } return; }
  if (b.dataset.save !== undefined) {
    const t = AI.turns[+b.dataset.save];
    return startAgent("analysis", { q: t.q, answer: t.text, sources: (t.used || []).map(u => u.path) });
  }
  if (b.dataset.ingest) return startAgent("ingest", { path: b.dataset.ingest });
  if (b.dataset.agNext) return startAgent("ingest", { path: b.dataset.agNext, part: +b.dataset.agPart });
  if (b.dataset.agGo) {
    const note = (b.closest(".ai-a").querySelector(".ag-note") || {}).value || "";
    const t = AI.turns.find(x => x.id === b.dataset.agGo);
    api("/api/agent/approve", { id: b.dataset.agGo, note }).then(() => { t.status = "acting"; renderAI(); pollAgent(t); }).catch(err => toast(err.message));
    return;
  }
  if (b.dataset.agCancel) { const t = AI.turns.find(x => x.id === b.dataset.agCancel); api("/api/agent/stop", { id: t.id }).then(() => { t.status = "cancelled"; renderAI(); }); return; }
  if (b.dataset.agStop) {
    const t = AI.turns.find(x => x.id === b.dataset.agStop); if (t) { stopTurn(t); renderAI(); }
    return;
  }
  if (b.dataset.agDiff) return showAgentDiff(b.dataset.agId, b.dataset.agDiff);
  if (b.dataset.agUndo) {
    const t = AI.turns.find(x => x.id === b.dataset.agUndo);
    dialog(T("全部復原？"), KL("<p>這次更改的 {0} 個頁面會回到更改前，新增的頁面移到垃圾桶。</p>", t.changes.length), T("全部復原"), true).then(ok => {
      if (!ok) return;
      api("/api/agent/undo", { id: t.id }).then(async () => { t.undone = true; renderAI(); await refreshTree(); await syncPanel(); toast(T("已復原。")); }).catch(err => toast(err.message));
    });
    return;
  }
  if (b.hasAttribute("data-ctx-off")) { AI.ctx = null; updateAICtx(); return; }
  if (b.dataset.ctxPick) { const p = b.dataset.ctxPick, t = S.tabs.find(x => x.kind === "note" && x.path === p), pg = ((S.tree && S.tree.pages) || []).find(x => x.path === p);
    AI.ctx = { path: p, title: t ? t.title : pg ? pg.title : baseName(p), private: !!(t && t.note && t.note.private) }; updateAICtx(); return; }
  if (b.dataset.atOff) { AI.attach = AI.attach.filter(a => a.path !== b.dataset.atOff); updateAICtx(); return; }
  if (b.hasAttribute("data-ctx-on")) { AI.ctx = undefined; updateAICtx(); return; }
  if (b.hasAttribute("data-new")) { AI.turns.forEach(leave); AI.turns = []; AI.ctx = undefined; AI.attach = []; AI.id = null; AI.saved = ""; AI.list = null; store.set(lastChatKey(), null); renderAI(); return; }
  if (b.hasAttribute("data-chats")) return showChats();
  if (b.hasAttribute("data-chats-close")) { AI.list = null; renderAI(); return; }
  if (b.dataset.chat) return openChat(b.dataset.chat);
  if (b.dataset.chatDel) {
    const id = b.dataset.chatDel;
    api("/api/chat/delete", { id }).then(() => {
      closedForget(c => c.k === "chat" && c.id === id);
      if (id === AI.id) { AI.turns = []; AI.id = null; AI.saved = ""; store.set(lastChatKey(), null); }
      showChats(); toast(T("已移到垃圾桶。"));
    }).catch(err => toast(err.message));
    return;
  }
  if (b.id === "ai-send") { askInChat($("#ai-input").value); return; }
});
// ---------- @ in the chat box: pick files (notes, knowledge pages) to send as background with the question.
// "@" or "＠" after a space, the start, or a CJK character opens the list; the letters after it filter it (titles and
// aliases, like the quick search); ↑↓ choose, Enter/Tab pick, Esc closes. The journal is never offered.
const AT = { start: -1, hits: [], sel: 0, rel: {}, key: "", timer: null };
function atQuery(inp) {
  const before = inp.value.slice(0, inp.selectionStart);
  const m = before.match(/(^|[^A-Za-z0-9._%+-])[@＠]([^\s@＠]{0,40})$/);
  return m ? { start: before.length - m[2].length - 1, q: m[2] } : null;
}
// The background the related pages are judged on: the open note, the picked files, the text typed (without the @query).
// Cached per key, so typing after the @ or opening it again does not ask again.
function atBackground(inp) {
  const a = atQuery(inp), c = aiContext();
  const typed = a ? inp.value.slice(0, a.start) + inp.value.slice(inp.selectionStart) : inp.value;
  const ctx = c && !c.private ? c.path : null;
  const attach = AI.attach.map(x => x.path);
  const find = a ? a.q.trim() : "";                 // the words typed after @: what the person is looking for
  return { key: JSON.stringify([ctx, attach, typed.trim(), find, jevUsable()]), body: { context: ctx, attach, q: typed.trim(), find, jev: jevUsable() } };
}
function atRelated(inp) {
  const bg = atBackground(inp);
  AT.key = bg.key;
  const c = AT.rel[bg.key];
  if (c) return c;
  clearTimeout(AT.timer);
  AT.timer = setTimeout(async () => {
    let r;
    try { r = await jevTurn("at", (box, turn) => api("/api/ai/related", Object.assign({ box, turn }, bg.body))); } catch (e) { r = { mode: "bm25", results: [] }; }
    if (r.mode === "stale") return;
    // kept whole: which of Jev's answers show is chosen in atRows (jevPick), after the pages that can't be picked are left out
    const got = AT.rel[bg.key] = { mode: r.mode, results: r.results || [] };
    if (bg.body.jev && !jevKeep(r)) setTimeout(() => { if (AT.rel[bg.key] === got) delete AT.rel[bg.key]; }, 5000);   // a failure is shown, not remembered
    const i2 = $("#ai-input");
    if (AT.key === bg.key && i2 && AT.start >= 0 && !$("#ai-at").hidden) renderAt(i2);   // same selection: only the rows change
  }, bg.body.find ? 400 : 250);                     // typing: wait for a pause before asking Jev
  return { wait: true, results: [] };
}
// The related pages that can be picked, as rows. Jev's scores: what shows is chosen where everything else in Lumen
// chooses (jevPick); below 0.8 a row is faint, with no words. Nothing typed after @: every sure page, then the next down
// to 0.5 until there are 8 (2026-12-09, the user's choice); with words: as for any search. Keywords (BM25): in their order.
const AT_FILL = { n: 8, floor: .5 };
function atRows(rel, skip, named) {
  const l = rel.results.filter(r => !closed(r.path) && !skip(r.path));
  return (rel.mode === "jev" ? jevPick(l, "score", named, named ? null : AT_FILL) : l)
    .map(r => ({ e: { path: r.path, title: r.title, kind: "wiki", type: r.type }, rel: true, weak: r.unsure || 0 }));
}
function atHits(q, rel) {
  const f = fold(q.trim());
  const picked = new Set(AI.attach.map(a => a.path));
  const ctxPath = (aiContext() || {}).path;
  const okE = e => e.kind !== "journal" && !closed(e.path) && !picked.has(e.path) && e.path !== ctxPath;
  if (!f) {                                          // nothing typed yet: the related pages (the notes open in tabs are not added: 2026-12-09)
    // no background and nothing attached: first the notes open in tabs and the pages you go to most; one becomes the background
    const sg = !aiContext() && !AI.attach.length ? ctxSuggest([]) : { open: [], often: [] };
    const pg = new Map(((S.tree && S.tree.pages) || []).map(p => [p.path, p]));
    const sug = sg.open.map(x => ({ e: { path: x.path, title: x.title, kind: pg.has(x.path) ? "wiki" : "raw", type: (pg.get(x.path) || {}).type }, sug: "open" }))
      .concat(sg.often.map(x => ({ e: { path: x.path, title: x.title, kind: "wiki", type: x.type }, sug: "often" })));
    if (sug.length) { const had = new Set(sug.map(h => h.e.path)); return sug.concat(atHitsRest(rel, had, ctxPath, picked)).slice(0, 10); }
    const out = atRows(rel, p => picked.has(p) || p === ctxPath, false);
    return rel.mode === "jev" ? out : out.slice(0, AT_FILL.n);   // Jev: every sure page shows, the list scrolls
  }
  // typed: what Jev (or BM25) judged for the words with the background, in its order, then names that match
  const out = atRows(rel, p => picked.has(p) || p === ctxPath, true).slice(0, 5);
  const seen = new Set(out.map(h => h.e.path));
  const names = QINDEX.filter(e => okE(e) && !seen.has(e.path)).map(e => quickScore(e, f)).filter(Boolean).sort((a, b) => b.score - a.score);
  return out.concat(names).slice(0, 8);
}
function atHitsRest(rel, seen, ctxPath, picked) {    // the related pages after the suggestions, without repeats
  return atRows(rel, p => picked.has(p) || p === ctxPath || seen.has(p), false).slice(0, 5);
}
function renderAt(inp) {
  const box = $("#ai-at"), a = atQuery(inp);
  if (!box) return;
  if (!a) { box.hidden = true; AT.start = -1; return; }
  const rel = atRelated(inp);
  AT.start = a.start; AT.hits = atHits(a.q, rel); AT.sel = Math.min(AT.sel, Math.max(0, AT.hits.length - 1));
  const relN = AT.hits.filter(h => h.rel).length;
  const label = rel.wait ? '<div class="qg"><span class="spin"></span> ' + (a.q ? (jevUsable() ? T("Jev 正在判斷…") : T("正在搜尋…")) : T("搜尋和目前背景最相關的…")) + "</div>"
    : relN ? '<div class="qg">' + (a.q ? (rel.mode === "jev" ? T("Jev 語意搜尋") : T("關鍵字：和「") + esc(a.q) + T("」最相關")) : (rel.mode === "jev" ? T("Jev：和目前背景最相關") : T("關鍵字：和目前背景相關"))) + "</div>" : "";
  const sugN = AT.hits.filter(h => h.sug).length, head = (h, i) => !sugN ? "" : h.sug && (i === 0 || AT.hits[i - 1].sug !== h.sug) ? '<div class="qg">' + (h.sug === "open" ? T("從開著的筆記選一篇，當成問 AI 的背景") : T("從常看的頁面選一個，當成問 AI 的背景")) + "</div>"
    : !h.sug && i > 0 && AT.hits[i - 1].sug ? label : "";
  box.innerHTML = (sugN ? "" : label) + (AT.hits.length ? AT.hits.map((h, i) => head(h, i) + (a.q && !h.rel && (i === 0 ? !rel.wait : AT.hits[i - 1].rel) ? '<div class="qg">' + T("相關內容") + "</div>" : "") +
      '<div class="qi' + (i === AT.sel ? " sel" : "") + (h.weak ? " weak" + (h.weak === 2 ? " weak2" : "") : "") + '" data-at="' + i + '"><span class="qt">' + esc(h.e.title) + '</span><span class="muted">' +
      (h.e.kind === "wiki" ? esc(TYPE_ZH[h.e.type] || T("知識庫")) : T("筆記")) + "</span></div>").join("")
    : rel.wait ? "" : '<div class="qg">' + (a.q ? T("沒有名稱含「") + esc(a.q) + T("」的檔案") : T("知識庫裡沒有和目前背景明顯相關的頁面。")) + "</div>");
  box.hidden = false;
  const on = box.querySelector(".qi.sel"); if (on) on.scrollIntoView({ block: "nearest" });   // a list longer than the box: ↑↓ keep the chosen row in sight
}
function pickAt(i) {
  const inp = $("#ai-input"), h = AT.hits[i];
  if (!inp || !h || AT.start < 0) return;
  const end = inp.selectionStart;
  inp.value = inp.value.slice(0, AT.start) + inp.value.slice(end);
  inp.selectionStart = inp.selectionEnd = AT.start;
  if (h.sug) AI.ctx = { path: h.e.path, title: h.e.title, private: false };   // a suggestion becomes the background, as the row above used to
  else if (!AI.attach.some(a => a.path === h.e.path)) AI.attach.push({ path: h.e.path, title: h.e.title });
  AT.start = -1; AT.sel = 0; $("#ai-at").hidden = true; updateAICtx(); inp.focus();
}
$("#ai").addEventListener("input", e => { if (e.target.id === "ai-input") { AT.sel = 0; renderAt(e.target); } });
$("#ai").addEventListener("keydown", e => {
  if (e.target.id !== "ai-input" || AT.start < 0 || $("#ai-at").hidden || e.isComposing || e.keyCode === 229) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); e.stopImmediatePropagation();
    if (AT.hits.length) AT.sel = (AT.sel + (e.key === "ArrowDown" ? 1 : -1) + AT.hits.length) % AT.hits.length;
    renderAt(e.target);
  } else if ((e.key === "Enter" || e.key === "Tab") && AT.hits.length) { e.preventDefault(); e.stopImmediatePropagation(); pickAt(AT.sel); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); AT.start = -1; $("#ai-at").hidden = true; }
}, true);
$("#ai").addEventListener("mousedown", e => {
  const r = e.target.closest("[data-at]");
  if (r) { e.preventDefault(); pickAt(+r.dataset.at); }
});
$("#ai").addEventListener("focusout", e => { if (e.target.id === "ai-input") setTimeout(() => { const b = $("#ai-at"); if (b && document.activeElement.id !== "ai-input") b.hidden = true; }, 150); });
$("#ai").addEventListener("keydown", e => {
  if (e.target.id !== "ai-input" || e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault(); pressKey($("#ai-send")); askInChat(e.target.value);
});


// ============================================================ connect AI (Claude, ChatGPT, Jev) and the wiki's language
// Each person uses their own: their Claude subscription through Claude Code (Anthropic's own sign-in in the
// browser; the app never sees it), their ChatGPT plan through OpenAI's "Sign in with ChatGPT", their own Jev key.


const CN = { open: false, timer: null, models: null, jevMsg: "", codeMsg: "" };

function showConnect() {
  let el = $("#connect");
  if (!el) {
    el = document.createElement("div"); el.id = "connect"; el.className = "cn-back";
    el.innerHTML = T('<div class="cn" role="dialog" aria-modal="true" aria-label="連接 AI"><div class="cn-head"><h2>連接 AI</h2>') +
      T('<button class="ghost" data-cn-close title="關閉">✕</button></div><div id="cn-body"><p class="muted">檢查中…</p></div></div>');
    document.body.append(el);
    el.addEventListener("click", connectClick);
    el.addEventListener("keydown", e => {
      if (e.key === "Enter" && e.target.id === "cn-jev-key") connectClick({ target: $("[data-cn=jev-save]") });
    });
  }
  el.hidden = false; CN.open = true;
  if (!el.contains(document.activeElement)) el.querySelector("[data-cn-close]").focus({ preventScroll: true });   // the keyboard starts inside it
  refreshConnect();
}
function closeConnect() {
  const el = $("#connect"); if (el) el.hidden = true;
  CN.open = false; clearTimeout(CN.timer);
}

async function refreshConnect() {
  clearTimeout(CN.timer); CN.timer = 0;
  if (!CN.open) return;
  let st;
  try { st = await api("/api/connect/status"); } catch (e) { $("#cn-body").innerHTML = '<p class="cn-err">' + esc(e.message) + "</p>"; return; }
  if (!CN.open) return;
  const keep = { key: ($("#cn-jev-key") || {}).value || "", focus: document.activeElement && document.activeElement.id };
  const html = [claudeCard(st.claude), chatgptCard(st.chatgpt), jevCard(st.jev)];
  const body = $("#cn-body");
  if (!body.querySelector(".cn-slot")) {
    body.innerHTML = T('<p class="muted cn-lead">要使用 AI 功能，需要連接 Claude Code 或 ChatGPT 至少一個。Lumen 看不到你的密碼，用量算在你自己的方案裡。</p>') +
      '<div class="cn-slot"></div><div class="cn-slot"></div><div class="cn-slot"></div>';
  }
  // only the cards that changed are redrawn: a poll while Claude installs never swallows a click elsewhere
  body.querySelectorAll(".cn-slot").forEach((slot, i) => {
    if (slot.dataset.html !== html[i]) { slot.innerHTML = html[i]; slot.dataset.html = html[i]; }
  });
  if ($("#cn-jev-key") && !$("#cn-jev-key").value) $("#cn-jev-key").value = keep.key;
  if (keep.focus && $("#" + keep.focus) && document.activeElement.id !== keep.focus) $("#" + keep.focus).focus();
  if (st.chatgpt.welcome) gptWelcome();
  const cj = st.claude.job || {};
  if (cj.status === "running" || (cj.status === "waiting" && !st.claude.logged_in)) CN.timer = setTimeout(refreshConnect, 2000);
  // the answer box uses whichever AI is connected, without asking
  setConn(st);
  if (st.chatgpt.connected && !st.claude.connected && !isGpt(aiModel())) setPref("aiModel", "chatgpt");
  if (!st.chatgpt.connected && st.claude.connected && isGpt(aiModel())) setPref("aiModel", "auto");
  if (st.chatgpt.connected && !GPT_MODELS.length) loadGptModels();
  if (!st.chatgpt.connected) GPT_MODELS = [];
  if (CN.waitGpt && !st.chatgpt.connected) CN.timer = setTimeout(refreshConnect, 2000);
  else if (st.jev.spent && !CN.timer) CN.timer = setTimeout(refreshConnect, 5000);
  if (st.chatgpt.connected) CN.waitGpt = false;
}

// Every card follows one rule: 未連接 → 「連接」; 連接中… → 「取消」; 已連接 → 「中斷連接」 (and 「管理用量」 where the
// service has a usage page). Each card: what it is for, what is in use now, the buttons, one line on what Lumen keeps.
const CN_STATE = { off: T("未連接"), wait: T("正在連接…"), on: T("已連接") };
// Connected: the name, what is in use and the buttons; what it is for and the fine print only before connecting
// (disconnecting asks first, and says what it does)
function card(name, st, o) {
  const on = st === "on";
  return '<section class="cn-card"><div class="cn-row"><h3>' + name + (o.sub ? '<span class="cn-sub">' + o.sub + "</span>" : "") + '</h3><span class="cn-state ' + st + '">' + CN_STATE[st] + "</span></div>" +
    (on ? "" : "<p>" + o.purpose + "</p>") + (o.detail ? '<div class="cn-detail">' + o.detail + "</div>" : "") +
    '<div class="cn-acts">' + o.acts + "</div>" + (o.err ? '<p class="cn-err">' + o.err + "</p>" : "") +
    (o.note && !on ? '<p class="muted small">' + o.note + "</p>" : "") + "</section>";
}
const cnBtn = (cn, label, primary) => '<button class="' + (primary ? "primary" : "ghost") + '" data-cn="' + cn + '">' + label + "</button>";
const cnLink = (href, label) => '<a href="' + href + '" target="_blank" rel="noopener">' + label + "</a>";
// where to get what a card needs, before it is connected (#54): a plan, or a key
const CN_GET = { claude: "https://claude.com/pricing", chatgpt: "https://chatgpt.com/pricing", jevKeys: "https://console.typesafe.ai/keys", jev: "https://console.typesafe.ai/" };
// Jev's credits used up (HTTP 402, #54): one plain sentence wherever Jev's error shows
const JEV_SPENT = () => T("TypeSafe 的額度用完了，儲值後就能繼續使用 Jev。");
const jevSpent = err => /HTTP 402\b/.test(String(err || ""));

function claudeCard(c) {
  const job = c.job || {};
  const installing = job.kind === "install" && job.status === "running";
  const waiting = job.kind === "login" && job.status === "waiting" && !c.logged_in;
  const o = { sub: T("至少需要 Claude Pro 訂閱"), purpose: T("用你的 Claude 訂閱回答問題、整理知識庫。") };
  let st;
  if (c.connected) {
    st = "on";
    const plan = c.subscription ? "Claude " + (c.plan ? cap(c.plan) + " " : "") + T("訂閱") : T("Claude 金鑰（按用量計費）");
    o.detail = T("目前使用：你的 ") + esc(plan) + T("。") + (c.subscription ? "" : T('<span class="cn-err">這不是訂閱登入，會按用量另外計費。</span>'));
    o.acts = cnBtn("claude-disconnect", T("中斷連接")) + cnLink("https://claude.ai/settings/usage", T("管理用量"));
    o.note = T("中斷連接只是 Lumen 不再使用 Claude Code，你在 Claude Code 的登入不受影響。");
  } else if (installing || waiting) {
    st = "wait";
    o.detail = installing ? installProgress(c.install || {})
      : job.terminal ? T("已經打開另一個視窗，照網頁的說明在瀏覽器登入，完成後這裡會自動變成已連接。")
      : T("瀏覽器會出現 Claude 的登入頁面，登入並按「Authorize」，這裡會自動變成已連接。");
    o.acts = cnBtn("claude-cancel", T("取消")) + (waiting && !job.terminal ? cnBtn("claude-terminal", T("瀏覽器沒出現？改用終端機登入")) : "") + cnLink(CN_GET.claude, T("訂閱 Claude"));
    o.note = T("登入完全在 Anthropic 的網頁完成，Lumen 不經手你的帳號密碼。");
  } else {
    st = "off";
    o.acts = cnBtn("claude-connect", T("連接 Claude Code"), true) + cnLink(CN_GET.claude, T("訂閱 Claude"));
    o.note = c.logged_in ? T("你已經登入 Claude Code，按一下就會用它。")
      : c.installed ? T("在瀏覽器登入，Lumen 不經手你的帳號密碼。") : T("會先安裝 Claude Code，再到瀏覽器登入。");
  }
  if (job.status === "error" && job.error) o.err = esc(job.error) + (job.tail ? '<br><span class="small">' + esc(job.tail.slice(-200)) + "</span>" : "");
  return card("Claude Code", st, o);
}

// The official installer's progress: getting ready → downloading (bar, MB, time left) → installing → sign-in.
function installProgress(p) {
  const mins = s => s >= 90 ? T("約 ") + Math.round(s / 60) + T(" 分鐘") : T("不到 2 分鐘");
  let pct = 0, line;
  if (p.phase === "setup") { pct = 100; line = T("下載完成，正在安裝…"); }
  else if (p.phase === "download" && p.pct != null) {
    pct = p.pct;
    line = pct + "%・" + p.mb + " / " + p.total_mb + " MB" + (p.eta != null ? T("・還要") + mins(p.eta) : "");
  } else if (p.phase === "download") line = T("已下載 ") + p.mb + " MB";
  else line = T("選擇最快的下載路線…");
  const bar = '<div class="cn-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct +
    '"' + (p.phase === "download" && p.pct == null || !p.phase || p.phase === "start" ? ' data-busy="1"' : "") +
    '><span style="width:' + pct + '%"></span></div>';
  return T("正在用 Anthropic 官方安裝程式安裝 Claude Code，裝好會直接帶你登入。") + bar +
    '<div class="muted small cn-progress-line">' + esc(line) + "</div>";
}

function chatgptCard(g) {
  const o = { sub: T("至少需要 ChatGPT Go 方案"), purpose: T("用你的 ChatGPT 方案回答問題、整理知識庫。") };
  let st;
  if (g.connected) {
    st = "on";
    o.detail = T("目前使用：<b>Using ChatGPT plan</b>") + (g.email ? T('<span class="muted">（') + esc(g.email) + T("）</span>") : "") + T("。") +
      (g.plan_use ? "" : T('<span class="cn-err">你沒有同意讓 Lumen 使用方案額度，請中斷後重新連接。</span>'));
    o.acts = cnBtn("gpt-signout", T("中斷連接")) + cnLink("https://chatgpt.com/settings/usage", T("管理用量"));
    o.note = T("中斷連接會取消授權並刪除 Lumen 的 ChatGPT 登入。");
  } else if (CN.waitGpt) {
    st = "wait";
    o.detail = T("等你在瀏覽器同意…如果 OpenAI 的頁面說「無法取得必要權限」，表示這個帳號的方案不能用在其他 App。");
    o.acts = cnBtn("gpt-cancel", T("取消")) + cnLink(CN_GET.chatgpt, T("訂閱 ChatGPT"));
    o.note = T("登入完全在 OpenAI 的網頁完成，Lumen 不經手你的帳號密碼。");
  } else {
    st = "off";
    o.acts = '<button class="primary cn-gpt" data-cn="gpt-start">Continue with ChatGPT</button>' + cnLink(CN_GET.chatgpt, T("訂閱 ChatGPT"));
    o.note = T("在 OpenAI 的網頁同意後就完成連接。用量算在你的 ChatGPT 方案，和其他 App 共用同一份額度。");
  }
  return card("ChatGPT", st, o);
}

function jevCard(j) {
  const o = { sub: T("選用：需要 TypeSafe 金鑰"), purpose: T("Jev 依語意搜尋和判斷，用量透過 API 另外計費，費用付給 TypeSafe。強烈建議同時連接 AI 和 Jev，發揮 Lumen 的全部功能。沒有 Jev 也能照常使用 Lumen，但搜尋、地圖、旁註等功能只會比對關鍵字，效果會明顯變差。") };
  let st;
  if (j.connected) {
    st = "on";
    o.detail = j.spent ? '<span class="cn-err">' + esc(JEV_SPENT()) + "</span>" : T("目前使用：你的 TypeSafe 金鑰。");
    o.acts = cnBtn("jev-remove", T("中斷連接")) + cnLink(CN_GET.jev, j.spent ? T("儲值") : T("管理用量"));
    o.note = j.source === "app" ? T("中斷連接會刪除 Lumen 儲存的金鑰。") : T("中斷連接只是 Lumen 不再使用 Jev，你的金鑰檔案不受影響。");
  } else if (CN.jevEditing) {
    st = "off";                                    // nothing is running yet: it waits for the key
    o.detail = T('<input id="cn-jev-key" type="password" autocomplete="off" placeholder="貼上 TypeSafe 金鑰">');
    o.acts = cnBtn("jev-save", T("儲存"), true) + cnBtn("jev-cancel", T("取消")) + cnLink(CN_GET.jevKeys, T("建立金鑰"));
    o.note = T("貼上金鑰後按「儲存」，金鑰只儲存在這台電腦。");
  } else {
    st = "off";
    o.acts = cnBtn("jev-connect", T("連接 Jev"), true) + cnLink(CN_GET.jevKeys, T("建立金鑰"));
    o.note = T("在 TypeSafe 網站建立金鑰，再按「連接 Jev」貼上。");
  }
  if (CN.jevMsg) o.err = esc(CN.jevMsg);
  return card("Jev", st, o);
}

async function gptWelcome() {
  await api("/api/connect/chatgpt/welcomed", {}).catch(() => {});
  dialog("You're using your ChatGPT plan", "<p>Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings.</p>" +
    T('<p class="muted">之後在 Lumen 裡用 ChatGPT 回答，用量算在你的 ChatGPT 方案。可以在 <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener">ChatGPT 設定 → Usage</a> 查看。</p>'), "知道了");
}

async function connectClick(e) {
  const t = e.target.closest ? e.target.closest("[data-cn], [data-cn-close]") : e.target;
  if (!t) { if (e.target && e.target.id === "connect") closeConnect(); return; }
  if (t.hasAttribute("data-cn-close")) return closeConnect();
  const what = t.dataset.cn;
  const run = async (path, body = {}) => { try { return await api(path, body); } catch (err) { toast(err.message); return null; } };
  const sure = (name, more) => dialog(T("中斷 ") + name + T(" 連接？"), "<p>" + more + T("之後隨時可以再連接。</p>"), T("中斷連接"), true);
  if (what === "claude-connect") await run("/api/connect/claude/connect");
  else if (what === "claude-terminal") await run("/api/connect/claude/terminal");
  else if (what === "claude-cancel") await run("/api/connect/claude/cancel");
  else if (what === "claude-disconnect") { if (await sure("Claude Code", T("Lumen 不再使用 Claude Code；你在 Claude Code 的登入不受影響。"))) await run("/api/connect/claude/disconnect"); }
  else if (what === "gpt-start") { if (await run("/api/connect/chatgpt/start")) CN.waitGpt = true; }
  else if (what === "gpt-cancel") CN.waitGpt = false;
  else if (what === "gpt-signout") { if (await sure("ChatGPT", T("Lumen 會取消授權並刪除這台電腦上的 ChatGPT 登入。"))) await run("/api/connect/chatgpt/signout"); }
  else if (what === "jev-connect") { const r = await run("/api/connect/jev/connect"); CN.jevMsg = ""; if (r && r.need_key) CN.jevEditing = true; else await refreshTree(); }
  else if (what === "jev-cancel") { CN.jevEditing = false; CN.jevMsg = ""; }
  else if (what === "jev-save") {
    const k = ($("#cn-jev-key") || {}).value.trim(); if (!k) return;
    t.disabled = true; t.textContent = T("正在測試…");
    try { await api("/api/connect/jev/save", { key: k }); CN.jevMsg = ""; CN.jevEditing = false; await refreshTree(); }
    catch (err) { CN.jevMsg = err.message; }
  }
  else if (what === "jev-remove") {
    const own = ((await api("/api/connect/status").catch(() => ({}))).jev || {}).source === "app";
    if (await sure("Jev", own ? T("Lumen 會刪除它儲存的金鑰。") : T("Lumen 不再使用 Jev；你的金鑰檔案不受影響。"))) { await run("/api/connect/jev/remove"); await refreshTree(); }
    CN.jevMsg = "";
  }
  refreshConnect();
}

// at start: the ChatGPT plan's models for the model menu; on the first run, nothing connected → the page once
(async () => {
  try {
    // asked once the note list is in (after 1.5s when none comes: the start screen). The answer takes two runs of the Claude
    // program; asked together with the list, it made the list, and the home behind it, arrive later.
    await new Promise(r => { window.addEventListener("lx-tree", r, { once: true }); setTimeout(r, 1500); });
    const st = await api("/api/connect/status");
    if (st.chatgpt.connected && !st.claude.connected && !isGpt(aiModel())) setPref("aiModel", "chatgpt");
    if (!st.chatgpt.connected && st.claude.connected && isGpt(aiModel())) setPref("aiModel", "auto");
    setConn(st);
    if (st.chatgpt.connected) loadGptModels();
    if (store.get("connect-seen", false)) return;
    if (!(st.claude.connected || st.chatgpt.connected)) showConnect();
    store.set("connect-seen", true);
  } catch (e) {}
})();

// ============================================================ rail: the strip on the far left
// One button per place (journal, notes, files, wiki), asking AI and settings; the vault sits on top. Each place's
// own action (today's entry, a new note, checking the wiki) sits in the left column's header, not in a shared "+".
// Clicking the place you're already in folds the left column, like most editors. (Chosen in the prototype, 2026-11-28.)
function railSync() {
  const rail = $("#rail");
  if (!rail || !S.tree) return;
  rail.querySelectorAll("[data-go]").forEach(b => {
    const g = b.dataset.go, on = g === "ai" ? !rightHidden() && S.rtab === "ai" : !L.leftOff && S.sideTab === g;
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
  });
  $("#lhead-name").textContent = { journal: T("日記"), raw: T("筆記"), assets: T("附件"), wiki: T("知識庫"), results: T("搜尋") }[S.sideTab] || "";
  const act = { journal: [T("＋ 今天"), T("打開今天的日記，沒有就用範本建立")], raw: [T("＋ 新筆記"), T("在筆記最上層新增一篇筆記，右鍵點擊資料夾可以新增在那裡")],
    wiki: [T("檢查"), T("用 AI 檢查知識庫：概念的衝突、過時的連結、缺少的頁面")] }[S.sideTab];
  const b = $("#lhead-act");
  b.hidden = !act || !!S.tree.read_only;
  if (act) { b.textContent = act[0]; b.title = act[1]; }
}
$("#rail").addEventListener("click", e => {
  const b = e.target.closest("[data-go]");
  if (!b) return;
  const go = b.dataset.go;
  if (go === "ai") { if (!rightHidden() && S.rtab === "ai") toggleSide("right"); else showRight("ai"); return; }
  if (!L.leftOff && S.sideTab === go) { toggleSide("left"); return; }
  if (L.leftOff) toggleSide("left");
  if (S.sideTab !== go) setSideTab(go);
  railSync();
});
$("#lhead-act").onclick = () => {
  if (S.sideTab === "journal") openToday();
  else if (S.sideTab === "raw") newNote();
  else if (S.sideTab === "wiki") startAgent("lint", {});
};
// Settings: general, the language, connecting AI. Nothing about files or vaults.
$("#set-btn").onclick = e => {
  const b = e.currentTarget, r = b.getBoundingClientRect(), at = items => showMenu(null, r.bottom + 6, items, [r.right, r.bottom], false, b);
  const lang = () => at(Object.entries(LANGS).map(([k, name]) => ({ label: (k === LANG && chosenLang() ? "✓ " : T("　 ")) + name, fn: () => k !== LANG && setLang(k) }))
    .concat([null, { label: (chosenLang() ? T("　 ") : "✓ ") + T("跟隨系統"), fn: () => chosenLang() && setLang("") }]));
  const items = [{ label: GENERAL, fn: () => showViewSettings() }, { label: T("語言") + T("：") + LANGS[LANG], fn: () => setTimeout(lang, 0) }, null];
  items.push({ label: T("連接 AI…"), fn: () => showConnect() });
  if (window.NX && NX.tour) items.push(null, { label: T("介面導覽"), fn: () => setTimeout(() => NX.tour.start(), 160) });   // tour.js: the first-run tour, again (once the menu has gone)
  at(items);
};
// The AI box's one options button: model and thinking, with what gets sent in its tooltip
function aiOptLabel() {
  const b = $("#ai-opt"), m = $("#ai-model"), ef = $("#ai-effort");
  if (!b || !m || !ef) return;
  const name = sel => (sel.options[sel.selectedIndex] || { textContent: "" }).textContent;
  b.textContent = name(m).replace(/（.*?）|\(.*?\)/g, "").trim() + " · " + name(ef) + " ▾";
  b.title = $("#ai-sends").textContent;
}
$("#ai").addEventListener("click", e => {
  const b = e.target.closest("#ai-opt");
  if (!b) return;
  const m = $("#ai-model"), ef = $("#ai-effort"), r = b.getBoundingClientRect();
  const pick = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true })); aiOptLabel(); };
  const opts = sel => [...sel.options].map(o => ({ label: (o.selected ? "✓ " : T("　 ")) + o.textContent, fn: () => pick(sel, o.value) }));
  showMenu(r.left, r.top, opts(m).concat([null], opts(ef)), [r.left + r.width / 2, r.top]);
  const menu = $("#menu");   // the box sits at the bottom of the window: open upward, growing out of the button
  menu.style.top = Math.max(8, r.top - menu.offsetHeight - 4) + "px";
  menu.style.transformOrigin = Math.round(r.left + r.width / 2 - menu.offsetLeft) + "px 100%";
});
railSync();

// Narrow windows: side columns sit over the note, so tapping the note closes them, and they start closed
const SMALL = matchMedia("(max-width: 760px)");
function narrowClose() { if (!L.leftOff) toggleSide("left"); if (!rightHidden()) toggleSide("right"); }
$(".center").addEventListener("pointerdown", () => { if (SMALL.matches) narrowClose(); });
SMALL.addEventListener("change", () => { if (SMALL.matches) narrowClose(); });
if (SMALL.matches) narrowClose();
