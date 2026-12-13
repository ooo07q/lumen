"use strict";
// 旁註 (the prototype the user kept, 2026-12-09): while you write, what Lumen finds for the paragraph you are in stands in
// the margin beside it. One implementation for every writing surface: a note in a tab (app.js #editor) and the 筆記 and
// 日記 places (home.js writer()).
// - names of the knowledge base: the panel's rule (server.py raw_mentions) on the words on screen, 0.5 s after the last
//   key; a dashed line under the first time each appears, only a hint (2026-12-10, the user: 簡化 3, 只有旁註能按): a click
//   there places the caret, ⌘-click opens the page as a link does; what to do with it is in the margin (its name opens
//   the page, 連過去), and over a row, or on it from the keyboard, the note marks where that name is written. No card
//   on hover any more. finds(), the one rule (2026-12-10, the user): names are looked for only in a note that can be
//   changed; elsewhere (a read-only knowledge base or journal, a page being read: a Lumen page, a note locked to
//   reading) nothing is asked, judged or drawn: no dashed line, no names in the margin; a real [[link]] still opens
//   with ⌘-click;
// - Jev, by meaning: on a new line, or 2 s without a key, for that paragraph; jevPick (kl.js) decides what shows and
//   anything under 0.8 is faint, with no words about it;
// - your notes that wrote about it (a search on this Mac), one question to ask, and 請 AI 看看這段 with its price: it sends
//   the title and that paragraph only; with words selected in the note it reads 看看選的這幾句 and sends the title and them
//   (2026-12-10, the user: no longer the whole note, nor the note as background).
// 固定 (2026-12-12, the user, the prototype's 細線): pinned by default, it stands beside the text; 取消固定 (kept on this Mac)
// leaves numbers by the paragraphs, and a number opens it for that paragraph (draw()). Typing, pinned, its rows fade and
// its head stays; not pinned, it folds away; half a second without a key, it is back. It is as
// tall as what the pane shows and stays still while the page scrolls; what does not fit scrolls inside it, under the
// wheel over it (pinned(), 2026-12-12); a new paragraph brings it back to its top (toTop()).
// A page just opened shows it at once, beside the first paragraph in view, from this Mac only (names, notes); Jev waits for writing.
// Under them, always (2026-12-10: it never goes while a note is open), the whole note: how many names are not linked yet,
// with 全部連過去 (two or more); ▾ opens them (what each is, how many times, its one line, 連過去), grouped as Jev judged
// them. It was the 潛在連結 part under the note. On a line with nothing of its own (「p.46」, an empty line, code) the
// margin stays with the nearest paragraph. Then the page's own parts that were under it (已連結, 誰連到這頁, 建議, 這篇的附件).
// A page being read (a note locked to reading) has the same column at its top: the names and those parts. A Lumen page
// has 這頁記下的爭議 first (2026-12-12, the user), then 和這頁相連 (each page it links to or that links to it, once),
// 在地圖上看 under it, then its 建議 and attachments (ties(), 2026-12-10, the user: 簡化 4, option 2).
// One switch, 一般 › 旁註顯示 (2026-12-12, the user; it was seven): off (<html class="no-side">, app.js applyView), there
// is no 旁註 on notes, journals or Lumen pages: no column, no number, no dashed line, nothing asked of Lumen or Jev for
// it (attach() waits, sideChanged()).
// Jev not connected: one line says so (about the connection, not the results).
// Little room beside the text: smaller letters and words that wrap, as the map's side lists; under 96px of room (a note
// tab under about 940px wide) a number by the paragraph opens its rows under that paragraph, in the text column (drawer()).
// Nothing goes to Jev or an AI from a note closed to them (closed() in app.js), and from the journal only what the
// user allowed in 日記給誰看.
window.Assist = (() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NARROW = 96;
  const PAST_N = 3, NOTES_N = 4;                              // 以前也寫過 and 相關筆記: as many as the 筆記 page showed                                          // the least room beside the text for the margin (where())
  const PAUSE = 500, JEV_WAIT = 2000, NEAR_WAIT = 560, BIG = 200000;      // as the writing page had them (home.js); without Jev the pages come from links, at once
  const SKIP = ".atom, a, code, pre, .raw, .pp, button, .wl, .fm, h1.renamable";
  const live = new Set();                                    // on screen: the tab's editor and a writing place can both be, in split view
  const ZW = /[​﻿]/g;

  // ---------------------------------------------------------------- the words on the page
  const blockOf = (ed, n) => { let b = n && (n.nodeType === 1 ? n : n.parentElement); while (b && b.parentElement !== ed) b = b.parentElement; return b && b.parentElement === ed ? b : null; };
  const said = b => b ? b.textContent.replace(ZW, "").trim() : "";
  const long = s => s.replace(/\[\[|\]\]/g, "").length >= 12;
  // the paragraph Lumen looks at: the one with the caret; a line just begun counts the one before it until it has a sentence
  function focusOf(I) {
    const at = I.at && I.at.isConnected && I.ed.contains(I.at) ? I.at : null; if (!at || at.classList.contains("fm")) return null;
    if (long(said(at))) return at;
    for (let b = at.previousElementSibling; b; b = b.previousElementSibling) { if (b.classList.contains("fm")) break; if (said(b)) return long(said(b)) ? b : at; }
    return at;
  }
  const wordsOf = m => [m.title, ...(m.aliases || []), ...(m.matched || [])].filter(w => w && w.length >= 2);
  // names and words compared folded as the server finds them (app.js foldAt: 工作记忆 is 工作記憶, 信息 is 資訊); every place stays put
  const fz = s => { try { return foldAt(s); } catch (e) { return s; } };
  // Japanese and Korean names keep the server's edges (tools/wiki.py name_edges): not inside a longer katakana word (タイ in
  // タイム); a Hangul name starts a word and only particles may follow it (삼성은, not 삼성전자 or 한국어)
  const KATA = "\\u30a1-\\u30fa\\u30fc-\\u30ff\\u31f0-\\u31ff\\uff66-\\uff9f", WCH = "0-9A-Za-z_\\u00c0-\\u024f\\u3041-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af";
  const HAN = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/, KAT = new RegExp("[" + KATA + "]"), KANA = /[\u3041-\u30ff\u31f0-\u31ff\uff66-\uff9f]/;
  const KO = "(?:이라는|에서|에게|한테|께서|이랑|하고|으로|까지|부터|처럼|보다|이나|이다|이며|이고|라는|이란|은|는|이|가|을|를|의|에|와|과|랑|도|로|만|등|나|란)";
  const edge = (c, left) => KAT.test(c) ? (left ? "(?<![" + KATA + "])" : "(?![" + KATA + "])") : HAN.test(c) ? (left ? "(?<![" + WCH + "])" : "(?=" + KO + "{0,2}(?![" + WCH + "]))")
    : /\w/.test(c) ? "\\b" : "";
  const rxOf = ws => new RegExp(ws.sort((a, b) => b.length - a.length).map(w => { const e = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return KANA.test(w) || HAN.test(w) ? edge(w[0], true) + e + edge(w[w.length - 1], false) : (/^\w/.test(w) ? "\\b" : "") + e + (/\w$/.test(w) ? "\\b" : ""); }).join("|"), "gi");
  // the caret's block with nothing of its own (the page number 「p.46」, the properties, an empty line, a code block, a line
  // with no name): the margin stays, for the nearest paragraph before it, or after it at the top of the note, or the one
  // it showed last (the user, 2026-12-10: the 旁註 is always there while a note is open)
  const bare = b => !b || !b.isConnected || b.matches(".fm, .raw, .hr");
  function nearest(I, at, own) {
    if (at && I.ed.contains(at)) {
      for (let b = at.previousElementSibling; b; b = b.previousElementSibling) { if (b.classList.contains("fm")) break; if (own(b)) return b; }
      for (let b = at.nextElementSibling; b; b = b.nextElementSibling) if (own(b)) return b;
    }
    if (I.shown && I.shown.isConnected && I.ed.contains(I.shown)) return I.shown;
    for (const b of I.ed.children) if (own(b)) return b;
    return null;
  }
  // where each name is: the first time in the note (its dashed line), the first time in the paragraph (the margin's 連過去),
  // and how many times in the note (the whole-note list): all from the words on screen, so the list, its count and
  // 全部連過去 always agree (one source, 2026-12-10)
  function scan(I) {
    const ref = I.o.refers ? I.o.refers() : null, wt = I.o.weights ? I.o.weights() : null;
    I.keep = (finds(I) ? I.ms || [] : []).filter(m => { const r = m.refers != null ? m.refers : ref ? ref.get(m.title) : null; m.r = r == null ? null : r;
      m.w = m.weight != null ? m.weight : wt && wt.has(m.title) ? wt.get(m.title) : null; return !(r != null && r <= .2); });
    const by = new Map(); for (const m of I.keep) if (!m.linked) for (const w of wordsOf(m)) { const k = fz(w.toLowerCase()); if (!by.has(k)) by.set(k, m); }
    I.hits = []; I.paraHits = []; I.count = new Map(); I.bn = new Map();   // bn: each paragraph's names not linked yet (its number, nums())
    const rx = by.size ? rxOf([...by.keys()]) : null, lw = I.keep.filter(m => m.linked).flatMap(wordsOf).map(w => fz(w.toLowerCase()));
    const named = b => { const s = said(b); if (rx) { rx.lastIndex = 0; if (rx.test(fz(s))) return true; } const low = fz(s.toLowerCase()); return lw.some(w => low.includes(w)); };
    const own = b => !bare(b) && !!said(b) && (long(said(b)) || named(b));
    const f0 = focusOf(I); I.focus = own(f0) ? f0 : nearest(I, f0 || I.at, own);
    if (!rx) return;
    const used = new Set(), here = new Set(), f = I.focus, all = !(I.md && I.md.length > BIG), np = new Set(by.values()).size;   // a book chapter: the server's counts
    const w = document.createTreeWalker(I.ed, 4, { acceptNode: n => n.parentElement.closest(SKIP) ? 2 : 1 }); let n;
    while ((n = w.nextNode())) {
      const inF = !!f && f.contains(n); if (!all && !inF && used.size === np) continue;
      rx.lastIndex = 0; let x, bk; const d = fz(n.data);
      while ((x = rx.exec(d))) {
        const p = by.get(x[0].toLowerCase()); if (!p) continue;
        if (p.type === "entity" && /[A-Za-z]/.test(x[0]) && p.matched && p.matched.length && !p.matched.includes(x[0])) continue;   // a person or company in the very forms the server counted ("apple" Jev did not take stays plain)
        const mk = () => { const r = document.createRange(); r.setStart(n, x.index); r.setEnd(n, x.index + x[0].length); return { r, p, w: n.data.substr(x.index, x[0].length) }; };
        I.count.set(p, (I.count.get(p) || 0) + 1);
        if (bk === undefined) bk = blockOf(I.ed, n); if (bk) { if (!I.bn.has(bk)) I.bn.set(bk, new Set()); I.bn.get(bk).add(p); }
        if (!used.has(p)) { used.add(p); I.hits.push(mk()); }
        if (inF && !here.has(p)) { here.add(p); I.paraHits.push(mk()); }
      }
    }
    if (!all) for (const p of used) I.count.set(p, p.n || I.count.get(p));
  }
  // the names in the paragraph: not linked yet (in the order they come), then the ones already linked
  function names(I) {
    const f = I.focus; if (!f) return [];
    const low = fz(said(f).toLowerCase()), un = I.paraHits.map(h => h.p);
    return un.concat(I.keep.filter(m => m.linked && wordsOf(m).some(w => low.includes(fz(w.toLowerCase())))));
  }

  // ---------------------------------------------------------------- what goes in the margin
  const unsure = r => r != null && r < .8;
  // how many sources (organised notes) wrote about a page: the map's list of pages (NX.brain0, /api/home/brain), asked once
  // and kept until the pages change; until it comes, the rows go without it and are drawn again (2026-12-10: back as it was
  // on the name cards of the 筆記 page before the 旁註)
  let SRC = null, srcAsk = null;
  const sources = title => {
    const b = NX.brainData; if (!b) { if (!srcAsk && NX.brain0) srcAsk = NX.brain0().then(() => { srcAsk = null; for (const J of live) if (J.m && !J.gone) draw(J); }, () => { srcAsk = null; }); return 0; }
    if (!SRC || SRC.b !== b) { SRC = new Map((b.nodes || []).map(n => [n.title, n.sources || 0])); SRC.b = b; }
    return SRC.get(title) || 0;
  };
  // a name: the name and what it is in one piece (they wrap together), how many sources wrote about it, 連過去 under them;
  // in the whole-note list also how many times and the page's one-line description, and the row itself marks the name
  // in the note (find(): as a row of 已連結 does)
  const row = (I, m, n) => { const k = sources(m.title);
    return '<div class="as-name' + (unsure(m.r) ? " as-weak" + (jevTier(m.r) === 2 ? " as-weak2" : "") : "") + (n ? " as-wn" : "") + '" data-key="' + (n ? "w:" : "m:") + esc(m.title) + (m.linked ? ":l" : "") + '" data-as-row="' + esc(m.path) + '"' + (n ? ' data-as-find="' + esc(m.path) + '" tabindex="0"' : "") + '><span class="as-nm"><button type="button" class="ph-link' + (m.linked ? "" : " as-un") + '" data-as-open="' + esc(m.path) + '">' + esc(m.title) + '</button> <span class="muted">' + esc(TYPE_ZH[m.type] || "") + (n > 1 ? " ×" + n : "") + "</span></span>" +
    (k ? '<span class="as-src">' + KL("{0} 篇來源寫過它", k) + "</span>" : "") +
    (m.linked ? '<span class="as-done">' + T("已連結") + "</span>" : I.canLink ? '<button type="button" class="as-mini" data-as-link="' + esc(m.title) + '"' + (n ? " data-as-any" : "") + ">" + T("加上連結") + "</button>" : "") +
    (n && m.summary ? '<span class="as-sum">' + esc(m.summary) + "</span>" : "") + "</div>"; };
  // the whole note (it was the 潛在連結 part under the note until 2026-12-10): the names not linked yet, folded under one line
  // with 全部連過去; open, grouped as Jev judged them (主題, 有討論, 順帶提到; names it has not seen last). Under 0.8 faint,
  // 0.2 or less not listed (scan), no words about doubt
  let wholeOpen = false;
  function whole(I) {
    if (!finds(I)) return "";                                 // no names looked for here
    const un = I.keep.filter(m => !m.linked && I.count.has(m)), k = un.length;
    if (!k) return "";   // nothing to link: no words (the user, 2026-12-12)
    let h = '<div class="pal-sec as-whole psec" data-sec="links" data-key="whole"><div class="as-all"><button type="button" class="as-tog" data-as-tog aria-expanded="' + wholeOpen + '">' + KL("有 {0} 個名稱還沒加上連結", k) + '&nbsp;<i aria-hidden="true">▾</i></button>' +
      (I.canLink && k >= 2 ? '<button type="button" class="as-mini" data-as-all>' + T("全部加上連結") + "</button>" : "") + "</div>";
    if (!wholeOpen) return h + "</div>";
    if (I.o.checking && I.o.checking()) h += '<div class="as-wait" data-key="w-check"><i class="as-spin" aria-hidden="true"></i>' + T("Jev 正在判斷每個名稱是不是真的指那個頁面…") + "</div>";
    const rows = ms => ms.map(m => row(I, m, I.count.get(m))).join("");
    if (!un.some(m => m.w != null)) return h + '<div class="as-list">' + rows(un) + "</div></div>";
    for (const [label, f] of [[T("主題"), m => m.w === 2], [T("有討論"), m => m.w === 1], [T("順帶提到"), m => m.w === 0 || (m.w == null && m.r != null)], [T("名稱沒被 Jev 看過"), m => m.r == null && m.w == null]]) {
      const ms = un.filter(f); if (ms.length) h += '<div class="as-list"><div class="as-sub" data-key="w-' + esc(label) + '">' + label + " · " + ms.length + "</div>" + rows(ms) + "</div>";
    }
    return h + "</div>";
  }
  // 「a name」？ stays one piece when the words wrap: the bracket never ends a line alone; a name longer than the line breaks
  // inside, with each bracket held to its first and last letter (escaped text: an entity counts as one letter)
  const keepQuoted = h => h.replace(/([「『“‘])([^「」『』“”‘’]{1,120})([」』”’][？?。.!！]?)/g, (s, a, t, z) => {
    const m = t.match(/^(&[#\w]+;|.)([\s\S]*?)(&[#\w]+;|.)?$/su); if (!m) return s;
    return '<span class="as-nb"><span class="as-nw">' + a + m[1] + "</span>" + m[2] + '<span class="as-nw">' + (m[3] || "") + z + "</span></span>"; });
  const jevRow = x => '<button type="button" class="ph-link pal-row' + (x.unsure ? " weak" + (x.unsure === 2 ? " weak2" : "") : "") + '" data-as-open="' + esc(x.path) + '" data-key="j:' + esc(x.path) + '">' + esc(x.title) + '<span class="muted"> · ' + esc(TYPE_ZH[x.type] || "") + "</span></button>";
  const noteRow = x => '<button type="button" class="ph-link pal-row" data-as-open="' + esc(x.path) + '" data-key="n:' + esc(x.path) + '" title="' + esc(x.path) + '">' + esc(x.title) + "</button>";
  // a related note (found on this Mac by the words, not by Jev): which book it is from when it is a chapter, and the line
  // of it where the words are (server.py note_search, snip), as the 筆記 page had them before the 旁註
  const relRow = x => { const bk = inJournal(x.path) ? T("日記") : x.path.split("/").slice(1, -1).pop();
    return '<button type="button" class="ph-link pal-row as-rel" data-as-open="' + esc(x.path) + '" data-key="r:' + esc(x.path) + '" title="' + esc(x.path) + '">' + (bk ? '<span class="muted">' + esc(bk.length > 14 ? bk.slice(0, 14) + "…" : bk) + " · </span>" : "") + esc(x.title) +
      (x.snip ? '<span class="as-snip"><span>' + esc(x.snip) + "</span></span>" : "") + "</button>"; };
  function question(I, ns, pages) {
    const sure = pages.filter(x => !x.unsure), a = ns[0], b = ns[1] || I.keep.find(m => a && m !== a) || sure[0];
    if (a && b) return KL("「{0}」和「{1}」有什麼關係？", a.title, b.title);
    const one = a || sure[0]; if (one) return KL("筆記裡怎麼討論「{0}」？", one.title);
    const p = I.past.find(x => x.path !== (I.o.path() || ""));   // never the note you are in (it asked about itself)
    return p ? KL("《{0}》的重點是什麼？", p.title) : "";
  }
  // the page's own parts, as they were under it until 2026-12-10 (已連結, 誰連到這頁, 建議, 這篇的附件, 整理狀況): the tab's panel
  // (app.js renderPanel, #panel, kept out of sight) copied in, and a press there passed on to the same spot in the panel,
  // so every button does what it did. A long list shows MANY, then 再 N 個
  const MANY = 8, moreOpen = new Set();
  function panelPart(I, ks = ["linked", "backlinks", "suggest", "recorded", "atts", "organized"]) {
    const P = I.o.panel && I.o.panel(); if (!P) return "";
    let h = "";
    for (const k of ks) {   // 整理狀況 last (2026-12-10)
      const s = P.querySelector('.psec[data-sec="' + k + '"]'); if (!s || !s.textContent.trim()) continue;
      const c = document.createElement("div"); c.className = "pal-sec as-panel psec"; c.dataset.sec = k; c.dataset.key = "w-p:" + k; c.innerHTML = s.innerHTML;
      c.querySelectorAll("p.note-line.help").forEach(x => x.classList.add("as-gone"));   // 「點一列…」: about the old place
      c.querySelectorAll("[id]").forEach(x => x.removeAttribute("id"));
      c.querySelectorAll(".mention").forEach(x => { x.tabIndex = 0; x.setAttribute("role", "button"); });   // reached with Tab, pressed with Enter or Space (keyNav)
      c.querySelectorAll(".linklist > a").forEach(x => { x.tabIndex = 0; x.setAttribute("role", "link"); });
      c.querySelectorAll(".mention > .x").forEach(x => { const t = x.previousElementSibling; if (t) t.dataset.x = [...x.childNodes].map(n => n.nodeName === "BR" ? "\n" : n.textContent).join(""); });   // ×2's room at the top right (assist.css)
      if (!c.querySelector(":scope > :not(.as-gone)")) continue;
      const rows = c.querySelectorAll(".linklist > a, .mention"), key = (I.o.path() || "") + "|" + k;
      if (rows.length > MANY) {
        if (!moreOpen.has(key)) [...rows].slice(MANY).forEach(x => x.classList.add("as-gone"));
        const last = rows[rows.length - 1], at = last.matches(".linklist > a") ? last.parentElement : last;   // right under the list
        at.insertAdjacentHTML("afterend", '<button type="button" class="as-more" data-as-more="' + esc(key) + '">' + (moreOpen.has(key) ? T("收起") : KL("還有 {0} 個", rows.length - MANY)) + "</button>");
      }
      h += c.outerHTML;
    }
    return h;
  }
  // ---------------------------------------------------------------- a Lumen page: 和這頁相連 (2026-12-10, the user: 簡化 4, option 2)
  // Exactly the pages linked with this one either way (2026-12-12, the user): each page it links to (server.py api_panel
  // outlinks) or that links to it (backlinks), once and with no direction; never a name it only writes. What it is, ×how
  // many times this page names it, its one line under them; Jev under 0.8 faint, no words. Its name opens the page (⌘: a
  // new tab); the row marks where the page stands in the text (find()), or opens it when it is not in the text, as the
  // list under the page did; over a row, or on it from the keyboard, the text marks it (lit()). A long list shows MANY,
  // then 再 N 個. 在地圖上看 under it: the map, standing on this page
  const sideOn = () => !document.documentElement.classList.contains("no-side");
  // finds(): the one rule for the names in the text (2026-12-10, the user): only in a note that can be changed. Elsewhere
  // nothing is asked of the server or judged by Jev for the text, the margin lists no names and the text has no dashed
  // line (scan, pause, judge, the lines)
  function finds(I) { return I.canLink; }
  function tiesOf(I) {
    const p = I.o.ties && I.o.ties(); if (!p) return [];
    const out = [], had = new Set(), add = x => { if (!x.path || had.has(x.path)) return; had.add(x.path); out.push(x); };
    const to = new Set((p.outlinks || []).map(x => x.path));   // the names it links, most written first, then the other pages it links to, then the pages linking to it
    for (const m of p.mentions || []) if (m.linked && (!p.outlinks || to.has(m.path))) add({ title: m.title, path: m.path, type: m.type, summary: m.summary, n: m.n, r: m.refers, aliases: m.aliases, matched: m.matched });
    for (const x of p.outlinks || []) add({ title: x.title, path: x.path, type: x.type, summary: x.summary, aliases: x.aliases });
    for (const b of p.backlinks || []) add({ title: b.title, path: b.path, type: b.type, summary: b.summary, aliases: b.aliases });
    return out;
  }
  const tieRow = x => { const c = x.n ? "×" + x.n : "";
    return '<div class="as-tie' + (unsure(x.r) ? " as-weak" + (jevTier(x.r) === 2 ? " as-weak2" : "") : "") + '" data-key="t:' + esc(x.path) + '" data-as-row="' + esc(x.path) + '" data-as-find="' + esc(x.path) + '" tabindex="0"><span' + (c ? ' data-x="' + c + '"' : "") + '><span class="ph-link" role="link" tabindex="0" data-as-open="' + esc(x.path) + '">' + esc(x.title) + '</span> <span class="muted">' + esc(TYPE_ZH[x.type] || "") + "</span>" +
      (x.summary ? '<span class="as-sum">' + esc(x.summary) + "</span>" : "") + "</span>" + (c ? '<span class="x">' + c + "</span>" : "") + "</div>"; };
  function ties(I) {
    const xs = I.ties = tiesOf(I), key = (I.o.path() || "") + "|ties", all = moreOpen.has(key);
    const h = xs.length ? '<div class="pal-sec as-ties" data-key="w-ties"><h3>' + T("和這個頁面有連結") + ' <span class="n">' + xs.length + "</span></h3>" + (all ? xs : xs.slice(0, MANY)).map(tieRow).join("") +
      (xs.length > MANY ? '<button type="button" class="as-more" data-as-more="' + esc(key) + '">' + (all ? T("收起") : KL("還有 {0} 個", xs.length - MANY)) + "</button>" : "") + "</div>" : "";
    return h + '<div class="pal-sec as-tomap" data-key="w-map"><button type="button" class="ph-chip" data-as-map>' + T("在地圖上看") + "</button></div>";
  }
  // the map, standing on this page as a click on it does: beside the tab, or as the screen (km.js NX.kmStand; a source or an
  // analysis, which the map does not hold, too)
  function toMap(path) {
    if (NX.kmStand) return NX.kmStand(path);
    NX.lsSet("focus", path); NX.showPlace("wiki");
  }
  // a press in a copied part: the same element in the panel gets it (with ⌘ for a new tab), so it acts as it always did
  function passOn(I, e, sec) {
    const path = []; for (let x = e.target; x && x !== sec; x = x.parentElement) path.unshift([...x.parentElement.children].indexOf(x));
    let t = (I.o.panel && I.o.panel() || document.createElement("i")).querySelector('.psec[data-sec="' + sec.dataset.sec + '"]');
    for (const i of path) t = t && t.children[i];
    if (!t || (e.target.closest("summary") && sec.contains(e.target))) return;   // a 記下的爭議 opens where it is
    close(I); t.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }));
  }
  // 請 AI 看看這段: what it sends is the title and the paragraph the margin is beside, or, with words selected in the note,
  // the title and those words (看看選的這幾句). Both labels stand in one place, the other one hidden, so the button keeps its
  // size when the label changes (assist.css .as-read)
  const readWhat = I => I.sel ? { p: I.sel, s: true } : { p: said(I.focus), s: false };
  const readHtml = I => I.readH = '<div class="pal-sec" data-key="read"><button type="button" class="ph-chip as-read' + (I.sel ? " sel" : "") + '" data-as-read><span class="as-rl">' + I.o.read.label(false) + '</span><span class="as-rl">' + I.o.read.label(true) + "</span></button></div>";
  // the words selected in the note, block by block (the properties left out), as plain text; "" when none
  function selText(I) {
    const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return "";
    const r = s.getRangeAt(0); if (!r.intersectsNode(I.ed)) return "";
    const first = r.startContainer === I.ed ? I.ed.children[r.startOffset] : blockOf(I.ed, r.startContainer) || I.ed.firstElementChild, out = [];
    for (let b = first; b; b = b.nextElementSibling) {
      if (!r.intersectsNode(b)) break;
      if (b.matches(".fm")) continue;
      const x = document.createRange(); x.selectNodeContents(b);
      if (b.contains(r.startContainer)) x.setStart(r.startContainer, r.startOffset);
      if (b.contains(r.endContainer)) x.setEnd(r.endContainer, r.endOffset);
      const t = x.toString().replace(ZW, "").trim(); if (t) out.push(t);
    }
    return out.join("\n");
  }
  // the selection changed: the button's label changes where it is (no redraw, so a hand on it or the
  // keyboard's focus stays), and what the margin holds (_html, which the number's card copies) says the same
  function selNow(I) {
    if (I.reading || !I.o.read) return;
    const t = selText(I); if (t === I.sel) return; I.sel = t;
    const was = I.readH; if (!was) return; const now = readHtml(I);
    for (const root of [I.m, I.dr && I.dr.body]) { if (!root) continue; const x = root.querySelector('[data-key="read"]'); if (!x || !root._html) continue;
      x.querySelector("[data-as-read]").classList.toggle("sel", !!t); root._html = root._html.replace(was, now); }
  }
  function body(I) {
    const o = I.o;
    // n: the number by the paragraph (圈點, 2026-12-11): how many rows the margin has for here, every row counted (faint ones too)
    if (I.page) return { html: panelPart(I, ["recorded"]) + ties(I) + panelPart(I, ["suggest", "atts"]), n: (I.ties || []).length };   // a Lumen page: 這頁記下的爭議 first, 和這頁相連, 在地圖上看, then its 建議 and attachments
    if (I.reading) { const h = whole(I) + panelPart(I); return { html: h, n: finds(I) ? I.keep.filter(m => !m.linked && I.count.has(m)).length : 0 }; }   // a page being read: the whole page's parts, at its top
    if (o.empty && !Wys.value(I.ed).trim()) { const h = o.empty(); return { html: h, n: 0 }; }
    // what Jev found: for the whole note until you write (whole()), then for the paragraph you write in; a paragraph with
    // nothing asked of its own (too short, or not written in) keeps the whole note's (2026-12-10, the user)
    const f = I.focus, ns = f ? names(I) : [], wj = I.wrote && I.jev ? I.jev : I.whole, j = wj && wj !== "wait" ? wj : null, self = o.path() || "";
    const pages = j ? (j.pages || []).filter(x => !I.keep.some(m => m.path === x.path)).slice(0, 3) : [];
    const past = I.past.filter((x, i, a) => x.path !== self && a.findIndex(y => y.path === x.path) === i).slice(0, PAST_N);
    const rel = j ? (j.notes || []).filter(x => x.path !== self && !past.some(y => y.path === x.path)).slice(0, NOTES_N) : [];
    let html = "";
    // .as-key: what matters for this paragraph (the names, what Jev found, 以前也寫過), first, so the column's top shows it (toTop()); 相關筆記 after them
    if (ns.length) html += '<div class="pal-sec as-key"><div class="k">' + NX.tag(1) + "</div>" + ns.map(m => row(I, m)).join("") + "</div>";
    if (wj === "wait") html += '<div class="pal-sec as-key"><div class="as-wait"><i class="as-spin" aria-hidden="true"></i>' + NX.tag(2) + " " + T("依語意搜尋相關的頁面…") + "</div></div>";
    else if (pages.length) html += '<div class="pal-sec as-jev as-key"><div class="k">' + NX.tag(j.jev ? 2 : 1, NX.FOUND(j)) + "</div>" + pages.map(jevRow).join("") + "</div>";
    if (past.length) html += '<div class="pal-sec as-past as-key"><div class="k">' + NX.tag(1, T("Lumen 找到你以前也寫過")) + "</div>" + past.map(noteRow).join("") + "</div>";
    if (rel.length) html += '<div class="pal-sec as-rels"><div class="k">' + NX.tag(1, T("相關筆記")) + "</div>" + rel.map(relRow).join("") + "</div>";
    if (f && o.canAI()) {
      const q = o.questions !== false && question(I, ns, pages);
      if (q) html += '<div class="pal-sec" data-key="q:' + esc(q) + '"><div class="k">' + T("可以問") + '</div><button type="button" class="ph-chip" data-as-ask="' + esc(q) + '">' + keepQuoted(esc(q)) + "</button></div>";
      if (o.read) html += readHtml(I);
    }
    html += whole(I) + panelPart(I);                          // always there: the margin never goes while a note is open
    if (o.shutLine && o.shutLine()) html += '<div class="pal-sec muted">' + esc(o.shutLine()) + "</div>";
    else if (!NX.JEV() && o.canJev()) html += '<div class="pal-sec as-off" data-key="off">' + NX.tag(1, T("沒有連接 Jev")) + " " + T("先用關鍵字搜尋；連接 Jev 後會更準確。") + "</div>";   // about the connection only, never about what was found
    return { html, n: ns.length + pages.length + past.length };   // the rows about this paragraph (.as-key), faint ones too
  }
  // things that arrive: opacity and 4px, 200ms, 30ms apart; what was already there stays still
  function arrive(root, seen) {
    let i = 0;
    for (const el of $$("[data-key]", root)) { const k = el.dataset.key; if (seen.has(k)) continue; seen.add(k); el.classList.add("as-new"); el.style.setProperty("--d", Math.min(i++, 5) * 30 + "ms"); el.addEventListener("animationend", () => el.classList.remove("as-new"), { once: true }); }
  }

  // ---------------------------------------------------------------- drawing: the margin, the numbers, the dashed lines
  // 固定 (2026-12-12, the user: the prototype's 細線, round 4): pinned, the 旁註 stands beside the text whenever there is room.
  // It is pinned by default; 取消固定 is kept in this Mac's settings (NX.lsSet "asFix"), one choice for every 旁註 on screen.
  // Not pinned: a number by each paragraph that names a page (and by the caret's paragraph: its count, 0 too, faint); a
  // number pressed opens the 旁註 for that paragraph; the same number, 收起, Esc or a press outside it closes it. Pinned beside
  // the text, the numbers go (the user: 數字不用顯示出來，除非沒有固定). No room beside the text: the numbers, pinned or not;
  // a number opens that paragraph's rows under it, in the text column (drawer()); room coming back, what was open there moves
  // beside the text. A page being read (a 知識庫 page) has no numbers: the button by its title opens it (pill()).
  let FIX = null;
  const fixed = () => FIX != null ? FIX : (FIX = !(NX.lsGet && NX.lsGet("asFix", true) === false));
  function setFix(on, I, from) {
    FIX = on; if (NX.lsSet) NX.lsSet("asFix", on);
    for (const J of live) { if (!on) J.open = false; if (J.m && !J.gone) draw(J); }
    const b = on && from && from.isConnected && from.querySelector("[data-as-fix]");
    if (b && b.offsetParent) b.focus({ preventScroll: true }); else backTo(I);
  }
  // the head: 固定 / 取消固定 and 收起 alone (pinned beside the text there is nothing to close); it names nothing
  function headText() { return ""; }   // the head names nothing: the 旁註 is always about where you are (the user, 2026-12-12)
  const headHtml = () => '<div class="as-head"><h3></h3><span class="as-acts"><button type="button" class="as-act" data-as-fix aria-pressed="false"></button><button type="button" class="as-act" data-as-shut>' + T("收起") + "</button></span></div>";
  function head(I, box, inCol) {
    const h = headText(I), t = box.querySelector(".as-head h3"); if (t._h !== h) { t.innerHTML = h; t._h = h; }
    const f = box.querySelector("[data-as-fix]"), l = fixed() ? T("取消固定") : T("固定"); if (f.textContent !== l) f.textContent = l;
    f.setAttribute("aria-pressed", String(fixed())); box.querySelector("[data-as-shut]").hidden = inCol && fixed();
  }
  function draw(I) {
    if (!alive(I)) return;
    const { html, n } = body(I), m = I.m, first = I.n === undefined, d = I.dr;
    // the paragraph is told by its place, not its element: a button that redraws it (bold, a list) is not a move
    let top = I.focus && I.focus.isConnected ? I.focus : null; while (top && top.parentElement && top.parentElement !== I.ed) top = top.parentElement; const at = top ? [...I.ed.children].indexOf(top) : -1, moved = at !== I.seenAt;
    if (moved) { I.seen = new Set([...I.seen].filter(k => /^w/.test(k))); I.seenAt = at; }   // the whole note's part stays still when the paragraph changes
    if (I.focus) I.shown = I.focus;
    const fa = document.activeElement, fr = fa && fa !== document.body ? (m.contains(fa) ? m : d && d.body.contains(fa) ? d.body : null) : null, fp = [];   // the focus inside: where it is
    if (fr) for (let x = fa; x !== fr; x = x.parentElement) fp.unshift([...x.parentElement.children].indexOf(x));
    if (m._html !== html) { m.innerHTML = html; m._html = html; arrive(m, I.seen); litRows(I); }
    if (moved) toTop(I);
    I.col.classList.toggle("empty", !html); I.n = html ? n || 0 : -1;
    head(I, I.col, true);
    if (d) {                                                   // rows under a paragraph: the same rows; what comes in with them does not arrive again
      if (d.body._html !== html) { d.body.innerHTML = html; d.body._html = html; if (d.fresh) for (const k of $$("[data-key]", d.body)) d.seen.add(k.dataset.key); else arrive(d.body, d.seen); litRows(I); }
      d.fresh = false; head(I, d.el, false);
    }
    counts(I);
    if (fr && !fr.contains(document.activeElement)) {          // drawn again under the keyboard's focus: it stays on the same spot
      let x = fr; for (const i of fp) x = x && x.children[i];
      if (!x && fa.matches("[data-as-tog]")) x = fr.querySelector("[data-as-tog]");
      if (x && x.focus) x.focus({ preventScroll: true });
    }
    where(I, first);
  }
  // each paragraph's number: the caret's paragraph, how many rows the 旁註 has for it (0 too); every other paragraph long
  // enough to be one, how many names it has (not linked yet, then linked, as names() counts them)
  function counts(I) {
    const c = I.cnt = new Map(); if (I.reading) return;
    if (I.focus && I.n >= 0) c.set(I.focus, I.n);
    if (!finds(I)) return;
    const lk = I.keep.filter(m => m.linked);
    for (const b of I.ed.children) {
      if (b === I.focus || bare(b)) continue; const s = said(b); if (!long(s)) continue;
      const un = I.bn && I.bn.get(b); let k = un ? un.size : 0;
      if (lk.length) { const low = fz(s.toLowerCase()); k += lk.filter(m => wordsOf(m).some(w => low.includes(fz(w.toLowerCase())))).length; }
      if (k) c.set(b, k);
    }
  }
  // a pane too narrow for text and margin side by side (a 1190px window split left/right, 2026-12-10): the text column
  // gives up width on its right, so the margin gets its full 260px wherever the text can spare it (assist.css --as-g); never under 20em of the text's letters; only when even that
  // is not enough, the numbers. assist.css works it out from the pane's width alone (#view.as-on, --as-g), so it follows a
  // window or the line between the panes in the same frame, and typing never moves it.
  // Then the margin, every frame the room changes (2026-12-10, the user: live, smooth, never in steps): all is measured
  // first, then written; its width is the room up to 260px, its letters 13px at 216px of room down to 11px at 120px in one
  // slope (--as-s: the same slope from 1 to 0, for what shrinks with them), words that wrap at every width, so nothing
  // changes at once at 216px (2026-12-10); under 96px of room the numbers (back to the column at 104px, so a hand resting at
  // the edge does not make them flicker), the two taking turns in a cross-fade (assist.css .as-gone)
  function where(I, jump) {
    if (!alive(I)) return;
    const { col, host, area, ed } = I, h0 = host.getBoundingClientRect(), a0 = area.getBoundingClientRect(), e0 = ed.getBoundingClientRect(), room = a0.right - e0.right - 40;
    const narrow = I.narrow ? room < NARROW + 8 : room < NARROW, w = Math.max(0, Math.min(260, room)), f = Math.max(11, Math.min(13, 11 + (w - 120) / 48));
    if (I.narrow !== undefined && narrow !== I.narrow) roomTurned(I, narrow);
    if (jump) { col.style.transition = I.nums.style.transition = "none"; }   // coming out of nothing: it appears where it belongs
    if (!narrow || col.hidden) { col.style.width = w + gutter(I) + "px"; col.style.setProperty("--as-f", f.toFixed(2) + "px"); col.style.setProperty("--as-s", ((f - 11) / 2).toFixed(3)); }   /* fading out for the numbers: its last size, so it does not wrap taller */
    pinned(I, e0);
    mode(I, narrow, jump);
    nums(I, h0, a0, e0);
    pill(I);
    if (jump) { void col.offsetWidth; col.style.transition = I.nums.style.transition = ""; }
    if (I.dr) placeDrawer(I, h0, e0);
  }
  // the room beside the text came or went (a window or a pane resized): what was open under a paragraph moves beside the
  // text, on that paragraph (pinned or not); an unpinned 旁註 beside the text closes when the room goes (its numbers stay)
  function roomTurned(I, narrow) {
    if (!narrow && I.dr) { const a = I.dr.anchor; shut(I, false, true); if (!I.reading && a.parentElement === I.ed) I.at = a; if (!fixed()) I.open = true; }
    else if (narrow && I.open && !fixed()) I.open = false;
  }
  // the column, pinned (2026-12-12, the user: 旁注和筆記、日記、Lumen 頁面同高，滑動時固定位置，除非直接滑旁注): as tall as
  // what the pane shows, from under the bars on top to the pane's bottom (seen()), on notes, journals and Lumen pages, full
  // page, a tab or split. It stands in .as-pin, a sticky line of no height where the host's content ends (.as-foot, a still
  // line of no height just before it, says where that is): its sticky bottom is set so it is held from the first pixel of
  // scroll to the last, at the place it reaches with the page at its end, so the browser keeps it still in every frame and
  // no script moves it while scrolling. It stays after the text, so Tab reaches it after the text as before. What does not
  // fit scrolls inside it (assist.css); the wheel over it moves it, not the page. Its line (細線) keeps away from its top and
  // bottom by a part of its height (gapOf(), --as-gap), so it follows the pane as it is resized or split
  const gapOf = h => Math.round(Math.max(8, Math.min(48, h * .05)));
  function pinned(I, e0) {
    const { m, col, pin, foot, host } = I, sc = scroller(I), root = sc === document.scrollingElement;
    if (foot.parentElement !== host || foot.nextElementSibling !== pin) { host.insertBefore(foot, I.nums.parentElement === host ? I.nums : null); foot.after(pin); }
    const r = root ? 0 : sc.getBoundingClientRect().top, v = seen(I), ly = lift(I, sc), nat = foot.getBoundingClientRect().top - ly - r + sc.scrollTop, B = Math.max(0, Math.ceil(end(sc, r)) - nat);   // what the page has under it, to a whole pixel, so the browser's rounding never lets it go at the end
    if (I.pinB == null || Math.abs(I.pinB - B) > .25) { pin.style.bottom = B + "px"; I.pinB = B; }
    const p0 = pin.getBoundingClientRect(), h = Math.max(0, v.b - v.t);
    col.style.top = v.t - p0.top + ly + "px"; col.style.height = h + "px"; col.style.left = e0.right + 28 - p0.left + "px"; col.style.setProperty("--as-gap", gapOf(h) + "px");
    // the line is as long as what the margin holds (the user, 2026-12-12: 旁注的線和旁注的高度平行): from under its top gap to
    // the end of its rows, never past the column's own bottom gap; a short margin has a short line
    { const c0 = col.getBoundingClientRect().top, ends = [...m.children].map(k => k.getBoundingClientRect()).filter(r => r.height).map(r => r.bottom - c0), L = m.scrollHeight - m.clientHeight > 1 || !ends.length ? h : Math.min(h, Math.max(...ends) + gapOf(h)), g = gapOf(L); col.style.setProperty("--as-gap", g + "px"); col.style.setProperty("--as-end", Math.max(g, h - L + g) + "px"); }
    m.classList.toggle("as-fits", m.scrollHeight - m.clientHeight < 1);   // nothing more to show: the wheel over it goes to the page (assist.css)
  }
  // how far an animation moves the host down at this moment (a place arriving: home.css ph-in, 4px): the column is set
  // where it stays once the motion ends, and goes with the host while it moves
  function lift(I, sc) {
    let y = 0;
    for (let x = I.host; x && x !== sc && x !== document.body; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.transform !== "none") y += new DOMMatrixReadOnly(cs.transform).m42; if (cs.translate !== "none") y += parseFloat(cs.translate.split(" ")[1]) || 0; }
    return y;
  }
  // where the page's own content ends (its parts' boxes, not its scroll length: the column reaches as far as the page goes,
  // so a length measured with it could only grow)
  function end(sc, r) {
    if (sc === document.scrollingElement) return sc.scrollHeight;
    let e = 0;
    for (const k of sc.children) { const cs = getComputedStyle(k); if (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed" || cs.position === "sticky") continue; e = Math.max(e, k.getBoundingClientRect().bottom + (parseFloat(cs.marginBottom) || 0)); }
    return Math.max(sc.clientHeight, e - r + sc.scrollTop + (parseFloat(getComputedStyle(sc).paddingBottom) || 0));
  }
  // the room its scroll bar keeps (assist.css scrollbar-gutter): added to the column's width, so the words keep the width
  // the room gives them and the bar stands in the 12px left before the pane's edge
  function gutter(I) {
    const m = I.m; if (m.hidden || !m.isConnected || !m.offsetWidth) return I.gut || 0;
    const g = m.offsetWidth - m.clientWidth - (parseFloat(getComputedStyle(m).borderLeftWidth) || 0); if (g >= 0) I.gut = g; return I.gut || 0;
  }
  // a new paragraph: the column back at its top, where that paragraph's own rows are (.as-key comes first in body());
  // never while it is in use: the wheel, a finger or a press in it in the last 1.5 s, or the keyboard in it
  function toTop(I) { const m = I.m; if (!m.scrollTop || m.contains(document.activeElement) || performance.now() - (I.mUse || -1e9) < 1500) return; m.scrollTop = 0; }
  // what shows: the column beside the text, pinned or opened by a number, while there is room; typing, an unpinned one folds
  // away (圈點, 2026-12-11: faded and hidden, its room kept, so the page under the caret never changes height) and is back
  // half a second after the last key; a pinned one stays, only its rows fade (.as-typing), its head stays. The numbers
  // whenever it is not pinned beside the text. Each comes and goes as a menu does (150ms, opacity and .97, assist.css)
  function mode(I, narrow, jump) {
    I.narrow = narrow;
    const open = !narrow && (fixed() || !!I.open), num = !I.reading && (narrow || !fixed());
    I.col.classList.toggle("as-typing", open && fixed() && !!I.typing);
    turn(I.col, open, open && !fixed() && !!I.typing, jump); turn(I.nums, num, false, jump);
  }
  function turn(el, on, fold, jump) {
    const st = on ? (fold ? "fold" : "on") : "off", was = el._st; if (was === st) return; el._st = st;
    clearTimeout(el._t);
    if (on) { el.hidden = false; el.classList.remove("as-gone"); el.classList.toggle("as-fold", fold); return; }
    if (jump || was === undefined || el.hidden || was === "fold") { el.hidden = true; el.classList.remove("as-gone", "as-fold"); return; }
    el.classList.add("as-gone"); el._t = setTimeout(() => { if (el._st !== "off") return; el.hidden = true; el.classList.remove("as-gone"); }, 150);
  }
  // the numbers by the text, each on its paragraph's first line, right of the text; the one whose paragraph is open framed
  const isOpen = (I, b) => I.dr ? I.dr.anchor === b : I.col._st === "on" && !fixed() && b === I.focus;
  function nums(I, h0, a0, e0) {
    const box = I.nums, had = I.numEl, keep = new Set(); if (box.hidden) return;
    const tr = e0.right - (parseFloat(getComputedStyle(I.ed).paddingRight) || 0);   // where the text ends: the numbers stand just after it, clear of the column's line
    let want = I.cnt || new Map();
    if (I.reading) want = new Map();
    for (const [b, n] of want) {
      if (!b.isConnected) continue;
      let x = had.get(b); const fresh = !x;
      if (fresh) { x = document.createElement("button"); x.type = "button"; x.className = "as-mark"; x.title = T("和這段有關"); x.setAttribute("aria-haspopup", "dialog"); x._b = b; box.append(x); had.set(b, x); x.style.transition = "none"; }
      keep.add(b);
      if (x.textContent !== String(n)) x.textContent = n;
      x.classList.toggle("cur", b === I.focus); x.classList.toggle("as-zero", !n); x.setAttribute("aria-expanded", String(isOpen(I, b)));
      const r = b.getBoundingClientRect(), mw = x.offsetWidth || 24;
      x.style.left = Math.max(0, Math.min(tr - h0.left + 12, e0.right + 22 - h0.left - mw, a0.right - h0.left - mw - 6)) + "px"; x.style.setProperty("--y", r.top - h0.top + 8 + "px");   // the number stays by its paragraph
      if (fresh) { void x.offsetWidth; x.style.transition = ""; }
    }
    for (const [b, x] of had) if (!keep.has(b)) { x.remove(); had.delete(b); }
  }
  // a page being read (a 知識庫 page, a note locked to reading): no numbers; a button by its title (和這個頁面有連結 and how
  // many, for a 知識庫 page) opens the 旁註, beside the text or under the title; hidden while it is pinned beside the text
  const pillAt = I => I.reading ? I.host.querySelector(":scope > .note-head .meta") : null;
  function pill(I) {
    const at = pillAt(I); let p = I.pill;
    if (!at) { if (p) { p.remove(); I.pill = null; } return; }
    if (!p || p.parentElement !== at) {
      if (p) p.remove();
      p = I.pill = document.createElement("button"); p.type = "button"; p.className = "ph-chip as-pill"; p.setAttribute("aria-haspopup", "dialog"); p.innerHTML = '<span></span><span class="n"></span>'; at.append(p);
      p.addEventListener("click", e => press(I, I.host.querySelector(":scope > .note-head"), e.detail === 0));
    }
    const l = I.page ? T("和這個頁面有連結") : T("旁註"), n = I.n >= 0 ? String(I.n) : "";
    if (p.firstChild.textContent !== l) p.firstChild.textContent = l; if (p.lastChild.textContent !== n) p.lastChild.textContent = n;
    p.hidden = fixed() && !I.narrow; p.setAttribute("aria-expanded", String(I.col._st === "on" || !!I.dr));
  }
  // a number (or the button by a page's title) pressed: the 旁註 for that paragraph beside the text when there is room, else
  // its rows under it; pressed again (an unpinned one), closed. From the keyboard, the focus goes into it
  function press(I, b, kbd) {
    if (!b || !alive(I)) return;
    I.typing = false;
    if (!I.narrow) {
      if (I.col._st === "on" && !fixed() && (I.reading || b === I.focus)) { closeCol(I, true); return; }
      if (!fixed()) I.open = true;
      if (!I.reading && b !== I.focus) { I.at = b; I.auto = false; scan(I); lines(I); }
      draw(I); if (!I.reading) pause(I);
      if (kbd) inTo(I.col); return;
    }
    if (I.dr && I.dr.anchor === b) { shut(I, true); return; }
    drawer(I, b, kbd);
  }
  function closeCol(I, back) { if (!I.open) return; I.open = false; where(I); if (back) backTo(I); }
  const inTo = box => { const f = box.querySelector(".as-margin button, .as-margin [tabindex]"); if (f) f.focus({ preventScroll: true }); };
  function backTo(I) { const x = I.pill && !I.pill.hidden ? I.pill : !I.nums.hidden && (I.numEl.get(I.focus) || I.nums.querySelector(".as-mark")); if (x && x.isConnected) x.focus({ preventScroll: true }); }
  // no room beside the text: a number opens that paragraph's rows under it, in the text column; the text below moves down
  // to make room (a style on that paragraph, so the note itself is not touched, 200ms); the 旁註 stays with that paragraph
  // while they are open (I.lock), wherever the caret goes; the same number, 收起 or Esc closes them. 固定 is there too
  function drawer(I, b, kbd) {
    if (I.dr) shut(I, false, true);
    const el = document.createElement("section"); el.className = "as-drawer"; el.setAttribute("aria-label", T("和這段有關"));
    el.innerHTML = headHtml() + '<div class="as-margin as-body"></div>';
    I.dr = { el, anchor: b, body: el.querySelector(".as-body"), seen: new Set(), fresh: true };
    I.wire(el); I.host.append(el);
    if (!I.reading && b.parentElement === I.ed) { I.at = b; I.lock = true; I.auto = false; scan(I); lines(I); }
    draw(I); settle(I);
    if (kbd) inTo(el);
    if (!I.reading) pause(I);
  }
  function shut(I, back, now) {
    const d = I.dr; if (!d) return; I.dr = null; I.lock = false;
    if (now) { d.el.remove(); I.st.textContent = ""; }
    else { d.el.classList.add("as-out"); setTimeout(() => d.el.remove(), 150); reserve(I, d, true); settle(I); }
    if (back) { where(I); backTo(I); }
  }
  const close = I => shut(I);                                 // a row that opens a page or a question, 在地圖上看: the rows under the paragraph go
  function placeDrawer(I, h0, e0) {
    const d = I.dr, a = d.anchor; if (!a.isConnected) { shut(I, false, true); return; }
    const cs = getComputedStyle(I.ed), l = e0.left + (parseFloat(cs.paddingLeft) || 0), r = e0.right - (parseFloat(cs.paddingRight) || 0);
    if (d.mb == null) d.mb = parseFloat(getComputedStyle(a).marginBottom) || 0;
    d.el.style.left = l - h0.left + "px"; d.el.style.width = Math.max(0, r - l) + "px"; d.el.style.top = a.getBoundingClientRect().bottom - h0.top + 12 + "px";
    d.el.classList.toggle("as-typing", !!I.typing); d.el.classList.toggle("as-cols", r - l >= 480 && !I.reading);   // a wide text column: the rows in two
    const h = d.el.offsetHeight; d.el.style.setProperty("--as-gap", gapOf(h) + "px");
    const want = Math.round(d.mb + h + 24); if (d.res !== want) { d.res = want; reserve(I, d); settle(I); }
  }
  // the room under the paragraph: its own margin, then the rows' height (a rule on it, never on the note's text); going, its
  // margin goes back in the same 200ms
  function reserve(I, d, back) {
    const p = d.anchor.parentElement, sel = p && p.id ? "#" + CSS.escape(p.id) + " > :nth-child(" + ([...p.children].indexOf(d.anchor) + 1) + ")" : "";
    I.st.textContent = sel ? sel + "{margin-bottom:" + (back ? d.mb : d.res) + "px;transition:margin-bottom 200ms var(--ease-out)}" : "";
    if (back) { const css = I.st.textContent; setTimeout(() => { if (I.st.textContent === css) I.st.textContent = ""; }, 220); }
  }
  // while the text below moves (200ms), what is drawn over it (dashed names, numbers, the rows) moves with it
  function settle(I) { const t0 = performance.now(); cancelAnimationFrame(I.tSet); const go = () => { if (!alive(I)) return; now(I); if (performance.now() - t0 < 260) I.tSet = requestAnimationFrame(go); }; I.tSet = requestAnimationFrame(go); }
  // the dashed lines: where they go is read first (lineRects), then they are drawn (drawLines), so a frame reads once.
  function lineRects(I) {
    if (!alive(I) || !finds(I)) return [];
    const hs = I.hits.filter(h => I.ed.contains(h.r.startContainer) && h.r.toString() === h.w); if (!hs.length) return [];
    const h0 = I.host.getBoundingClientRect(), out = [];
    for (const h of hs) for (const b of h.r.getClientRects()) out.push([b.left - h0.left, b.bottom - h0.top - 2, b.width]);
    return out;
  }
  function drawLines(I, L) {
    if (I.un) { I.un.remove(); I.un = null; }
    if (!alive(I) || !L.length || !finds(I)) return;
    const box = document.createElement("div"); box.className = "nx-un"; box.setAttribute("aria-hidden", "true");
    for (const [l, t, w] of L) { const i = document.createElement("i"); i.style.cssText = "left:" + l + "px;top:" + t + "px;width:" + w + "px"; box.append(i); }
    I.host.append(box); I.un = box;
  }
  function lines(I) { drawLines(I, lineRects(I)); }
  // once a frame at most (it waited for 60ms of stillness, so a window being resized left the margin where it was, 2026-12-10)
  const now = I => { cancelAnimationFrame(I.tL); I.tL = 0; if (!alive(I)) return; const L = lineRects(I); where(I); drawLines(I, L); };
  const relayout = I => { if (!I.tL) I.tL = requestAnimationFrame(() => now(I)); };
  // beside the text or a number: decided by where() from this surface's own room (its pane or #view, right of the text column),
  // again whenever the panes change: split on or off, left/right or top/bottom, the divider dragged (split.js sets #cols' grid
  // and the body's class). The resize observers alone missed it in Safari: a pane gone from half to full width kept its number
  const panesChanged = () => { for (const I of live) relayout(I); };
  // 旁註顯示 turned (app.js applyView, <html class="no-side">): off, every 旁註 on screen goes at once (its column, number,
  // card, dashed lines and marks; what was asked of Lumen or Jev is dropped) and the surface waits; on, each comes back
  let sideWas = sideOn();
  const waiting = [];                                         // surfaces attached while it is off: { ed, o }
  function sideChanged() {
    const on = sideOn(); if (on === sideWas) return; sideWas = on;
    if (!on) for (const I of [...live]) { if (I !== tabI && I.ed.isConnected) waiting.push({ ed: I.ed, o: I.o }); stop(I); }
    else for (const w of waiting.splice(0)) if (w.ed.isConnected && ![...live].some(I => I.ed === w.ed)) attach(w.ed, w.o);
    tabSync();
  }
  new MutationObserver(sideChanged).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const watchPanes = () => { const c = document.getElementById("cols"); if (!c || !document.body) return setTimeout(watchPanes, 200);
    const mo = new MutationObserver(panesChanged); mo.observe(c, { attributes: true, attributeFilter: ["style", "class"] }); mo.observe(document.body, { attributes: true, attributeFilter: ["class"] }); };
  watchPanes();

  // ---------------------------------------------------------------- the engine: a pause, a new line, Jev
  const PAST = new Map();                                     // a name's notes, for this window; a search on this Mac, not Jev
  const past = title => { if (!PAST.has(title)) { PAST.set(title, NX.pastNotes(title)); if (PAST.size > 60) PAST.delete(PAST.keys().next().value); } return PAST.get(title); };
  async function pause(I) {
    if (!alive(I)) return;
    if (I.typing && performance.now() - (I.keyAt || 0) >= PAUSE - 40) { I.typing = false; where(I); }   // half a second without a key: the margin unfolds (a new line asks at once, and still waits for that)
    const my = ++I.seq, md = Wys.value(I.ed);
    if (!finds(I)) { I.md = null; I.maybe = 0; }              // no names looked for here (finds()): asked again once they are
    else if (md !== I.md && md.length > BIG && I.o.mentions) { I.ms = I.o.mentions() || I.ms; I.md = md; }   // a book chapter: the panel's names (after each save) instead of asking on every pause
    else if (md !== I.md) {
      try { const r = await api("/api/mentions", ask(I, md)); if (my !== I.seq || !alive(I)) return; I.ms = r.mentions || []; I.md = md; I.maybe = r.maybe || 0; }
      catch (e) { if (my !== I.seq || !alive(I)) return; }   // Lumen not answering: the names found before stay
    }
    clearTimeout(I.t3); if (I.maybe) I.t3 = setTimeout(() => judge(I), I.auto ? 0 : JEV_WAIT - PAUSE);
    scan(I); lines(I);
    const key = I.focus && long(said(I.focus)) ? jevKey(said(I.focus)) : "";
    if (I.jevFor && I.jevFor !== key) { jevStop(I.o.box); I.jevFor = ""; I.deep++; }   // the words changed: what was not sent yet is not sent
    I.jev = key && I.held.has(key) ? I.held.get(key) : key && key === I.jevFor ? "wait" : null;
    // 以前也寫過: your notes about the paragraph's first name; with no name there (or before you write), about the note's
    // own: the name it says most, else its title (2026-12-10, the user: it shows even when the paragraph names nothing)
    const ns = names(I), pq = I.o.past === false || I.reading ? "" : I.wrote && ns[0] ? ns[0].title : noteName(I);
    if (pq !== I.pastQ) { I.past = []; I.pastQ = pq; }     // the same question: what it found stays while it is asked again
    draw(I);
    if (I.o.paused && !I.auto) I.o.paused(ns);              // a page just opened is not something you wrote
    if (!pq) return;
    const ps = await past(pq); if (my !== I.seq || !alive(I) || pq !== I.pastQ) return;
    if (JSON.stringify(ps || []) !== JSON.stringify(I.past)) { I.past = ps || []; draw(I); }
  }
  // what the note is about, for 以前也寫過 before a paragraph has a name: the first name in it not linked yet (as the 筆記
  // page took the first name it found), else the first it links to, else its title
  function noteName(I) {
    const top = I.hits[0] && I.hits[0].p;
    if (top) return top.title;
    const l = I.keep.find(m => m.linked); if (l) return l.title;
    const t = (I.o.title ? I.o.title() : "") || baseName(I.o.path() || "");
    return t.trim().length >= 2 ? t.trim() : "";
  }
  // the whole note, once, when it opens: what Jev finds for it by meaning and the notes near it in words (its title and its
  // first 400 characters, as for a paragraph); shown until you write. Only where Jev may read the note (canJev); its own
  // search box (box + "-all"), so a paragraph's search does not drop it, except the journal's, which jevMeaning knows by name
  async function wholeAsk(I) {
    if (!alive(I) || I.reading || !I.o.canJev() || I.whole) return;
    const body = Wys.value(I.ed).replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/<!--[\s\S]*?-->/g, " ").replace(/\[\[([^\]|]*\|)?|\]\]/g, "").replace(/\s+/g, " ").trim();
    const t = ((I.o.title ? I.o.title() : "") || baseName(I.o.path() || "")).trim(), q = ((t ? t + "\n" : "") + body).slice(0, 400);
    if (body.length < 12) return;
    const box = I.o.box === "journal" ? "journal" : I.o.box + "-all", my = ++I.wseq; I.wbox = box;
    if (NX.JEV()) { I.whole = "wait"; draw(I); }
    const m = await NX.jevMeaning(q, I.keep.filter(x => I.count.has(x) || x.linked).slice(0, 4).map(p => ({ p })), box, true);
    if (my !== I.wseq || !alive(I)) return;
    I.wbox = ""; I.whole = m; draw(I);
  }
  // a name that could be an ordinary word ("apple"): the server asks Jev about the note as a whole, once per wording (server.py
  // with_maybe); 0.8 or more and it is the name, under that it is not shown. Only where Jev may read this note
  const ask = (I, md, judge) => ({ text: md, path: I.o.path() || "", jev: !!I.o.canJev(), journal: I.o.box === "journal", judge: !!judge });
  async function judge(I) {
    if (!alive(I) || !I.maybe || !finds(I) || !I.o.canJev() || !NX.JEV()) return;
    const my = I.seq, md = I.md;
    try { const r = await api("/api/mentions", ask(I, md, true)); if (my !== I.seq || !alive(I) || md !== I.md) return; I.ms = r.mentions || []; I.maybe = 0; }
    catch (e) { return; }
    if (I.reading) { scan(I); lines(I); draw(I); return; }
    scan(I); lines(I); draw(I);
  }
  async function think(I) {
    if (!alive(I) || I.reading) return;
    scan(I); const f = I.focus, para = f ? said(f) : "";       // the same paragraph the margin is beside
    if (!I.o.canJev() || !long(para)) return;
    const key = jevKey(para);
    if (I.held.has(key)) { I.jev = I.held.get(key); draw(I); return; }
    if (I.jevFor && I.jevFor !== key) jevStop(I.o.box);
    const my = ++I.deep; I.jevFor = key;
    if (NX.JEV()) { I.jev = "wait"; draw(I); }
    const m = await NX.jevMeaning(para.slice(0, 400), names(I).map(p => ({ p })), I.o.box, true);   // true: 相關筆記 with their lines (relRow)
    if (my !== I.deep || !alive(I)) return;
    I.jevFor = ""; I.held.set(key, m); if (I.held.size > 30) I.held.delete(I.held.keys().next().value);
    if (I.focus === f) { I.jev = m; draw(I); }
  }

  // ---------------------------------------------------------------- 連過去: [[Name]] (or [[Name|the word]]) over that very word
  function link(I, title, inPara) {
    if (!alive(I) || !I.canLink) return false;
    scan(I);
    const h = (inPara && I.paraHits.find(x => x.p.title === title)) || I.hits.find(x => x.p.title === title);
    if (!h || h.r.toString() !== h.w) { toast(T("這個詞剛剛變了，沒有加上連結。")); return false; }
    const s = getSelection(), at0 = I.at, keep = !inPara && s.rangeCount && I.ed.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : null;
    I.ed.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(h.r.cloneRange());
    if (s.toString() !== h.w) { toast(T("這個詞剛剛變了，沒有加上連結。")); return false; }
    Wys.insertMd(I.ed, "[[" + h.p.title + (h.w === h.p.title ? "" : "|" + h.w) + "]]");
    if (!inPara) {                                           // from the whole-note list: the caret and the margin stay where they were
      if (keep && keep.startContainer.isConnected) { s.removeAllRanges(); s.addRange(keep); }
      if (at0 && at0.isConnected) I.at = at0;
    }
    h.p.linked = true; scan(I); lines(I); draw(I);           // at once; the next pause asks again
    if (I.o.linked) I.o.linked();
    return true;
  }

  // 全部連過去: each name not linked yet, the first time it appears, one after another through Wys; one step to undo; then saved
  function linkAll(I) {
    if (!alive(I) || !I.canLink) return;
    const ed = I.ed, u = ed._undo, n0 = u ? u.length : 0, s = getSelection(), at0 = I.at;
    const keep = s.rangeCount && ed.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : null;   // a live range: it follows the words put in before it
    let n = 0; scan(I);
    for (let i = 0; i < 80; i++) {
      const h = I.hits.find(x => x.r.toString() === x.w); if (!h) break;
      ed.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(h.r.cloneRange());
      if (s.toString() !== h.w) break;
      Wys.insertMd(ed, "[[" + h.p.title + (h.w === h.p.title ? "" : "|" + h.w) + "]]");
      h.p.linked = true; n++; scan(I);
    }
    if (u && u.length > n0 + 1) u.splice(n0 + 1);           // ⌘Z takes them all back at once
    if (keep && keep.startContainer.isConnected) { s.removeAllRanges(); s.addRange(keep); }
    else if (at0 && at0.isConnected) { const r = document.createRange(); r.selectNodeContents(at0); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
    if (at0 && at0.isConnected) I.at = at0;                   // the margin stays beside the paragraph it was beside
    scan(I); lines(I); draw(I);
    if (!n) return;
    if (I.o.linked) I.o.linked();
    if (I.o.saveNow) I.o.saveNow();
  }

  // a name not linked yet, under the pointer: the first time it is written (its dashed line, I.hits), as it stands now
  const hitAt = (I, x, y) => I.hits.find(h => I.ed.contains(h.r.startContainer) && h.r.toString() === h.w && [...h.r.getClientRects()].some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom + 2));

  // ---------------------------------------------------------------- one writing surface
  const alive = I => { if (I.ed.isConnected) return true; stop(I); return false; };
  function stop(I) {
    if (I.gone) return; I.gone = true; live.delete(I);
    clearTimeout(I.t1); clearTimeout(I.t2); clearTimeout(I.t3); clearTimeout(I.tS); cancelAnimationFrame(I.tL); cancelAnimationFrame(I.tSet); I.deep++; I.seq++; I.wseq++;
    if (I.jevFor) jevStop(I.o.box); if (I.wbox) jevStop(I.wbox);
    unfind(I);
    for (const [el, ev, f, c] of I.offs) el.removeEventListener(ev, f, c);
    if (I.ro) I.ro.disconnect();
    lit(I, null);
    for (const x of [I.col, I.pin, I.foot, I.nums, I.dr && I.dr.el, I.st, I.pill, I.un]) if (x) x.remove();
    I.dr = null;
  }
  // o: host (holds the margin; position: relative), area (its right edge bounds the margin), box (Jev's: "tab", "note", "journal"),
  // path(), canJev(), canAI(), read: { label(sel), go(text, sel) } (請 AI 看看這段), ask(q), open(path, e), and optionally
  // mentions() (names already known: the panel's), refers() (Jev's judgement of each name), weights() and checking() (how
  // much the note is about each name, Jev checking it now: the whole-note list's groups), empty() (an empty page),
  // shutLine(), questions: false, past: false, paused(names), linked(), saveNow() (after 全部連過去). o.reading: a page being read: dashed lines, and the page's
  // parts beside it (whole(), panelPart() from o.panel(): the tab's #panel). o.page: a Lumen page (being read), its column
  // 和這頁相連 from o.ties() (the tab's panel data: mentions and backlinks), then 在地圖上看 (ties()).
  function attach(ed, o) {
    if (!sideOn()) {                                          // 旁註 off: nothing is drawn or asked; it starts when switched on (sideChanged())
      for (let i = waiting.length - 1; i >= 0; i--) if (!waiting[i].ed.isConnected || waiting[i].ed === ed) waiting.splice(i, 1);
      waiting.push({ ed, o });
      return { ed, o, gone: false, refresh() {}, stop() {}, forget() {} };
    }
    const I = { ed, o, host: o.host, area: o.area || o.host, ms: o.mentions ? o.mentions() || [] : [], md: null, hits: [], paraHits: [], keep: [], past: [], held: new Map(), seen: new Set(),
      at: null, focus: null, sel: "", jev: null, jevFor: "", seq: 0, deep: 0, offs: [], wrote: false, whole: null, wseq: 0, wbox: "", pastQ: null, canLink: !o.readOnly && !o.reading, reading: !!o.reading, page: !!(o.reading && o.page), gone: false };
    const on = (el, ev, f, c) => { el.addEventListener(ev, f, c); I.offs.push([el, ev, f, c]); };
    live.add(I);
    // the column: its head (headText(), 固定, 收起) and under it the rows (I.m, what scrolls); the numbers (nums()); rows opened
    // under a paragraph (drawer()) and the room kept for them (I.st)
    I.col = document.createElement("aside"); I.col.className = "as-col empty"; I.col.hidden = true; I.col.setAttribute("aria-label", T("和這段有關")); I.col.innerHTML = headHtml();
    I.m = document.createElement("div"); I.m.className = "as-margin"; I.col.append(I.m);
    I.nums = document.createElement("div"); I.nums.className = "as-nums"; I.nums.hidden = true; I.numEl = new Map();
    I.st = document.createElement("style"); document.head.append(I.st);
    I.foot = document.createElement("div"); I.foot.className = "as-foot"; I.pin = document.createElement("div"); I.pin.className = "as-pin"; I.pin.append(I.col);   // pinned()
    I.host.append(I.foot, I.pin, I.nums);
    for (const t of ["wheel", "touchstart", "pointerdown"]) on(I.m, t, () => { I.mUse = performance.now(); }, { passive: true });   // the column in use (toTop())
    // the margin's own buttons, and the number's card
    const act = e => {
      const more = e.target.closest("[data-as-more]"), sec = e.target.closest(".as-panel");
      if (e.target.closest("[data-as-fix]")) { setFix(!fixed(), I, e.target.closest(".as-col, .as-drawer")); return; }
      if (e.target.closest("[data-as-shut]")) { if (e.target.closest(".as-drawer")) shut(I, true); else closeCol(I, true); return; }
      if (more) { const k = more.dataset.asMore; if (!moreOpen.delete(k)) moreOpen.add(k); draw(I); return; }   // 再 N 個 / 收起
      if (sec) { passOn(I, e, sec); return; }
      const l = e.target.closest("[data-as-link]"), op = e.target.closest("[data-as-open]"), q = e.target.closest("[data-as-ask]"), fd = e.target.closest("[data-as-find]");
      if (fd && !e.target.closest("button, [data-as-open]")) { rowPress(I, fd, e); return; }   // the row, not its name or 連過去: the name in the note
      if (l) { link(I, l.dataset.asLink, !("asAny" in l.dataset)); return; }
      if (e.target.closest("[data-as-tog]")) { wholeOpen = !wholeOpen; for (const J of live) if (J.m) draw(J); return; }   // open or folded in every margin on screen
      if (e.target.closest("[data-as-all]")) { linkAll(I); return; }
      if (e.target.closest("[data-as-map]")) { close(I); toMap(o.path()); return; }
      if (op) { close(I); o.open(op.dataset.asOpen, e); return; }
      if (q) { close(I); o.ask(q.dataset.asAsk); return; }
      if (e.target.closest("[data-as-read]") && o.read && o.canAI()) { const w = readWhat(I); close(I); o.read.go(w.p, w.s); }
    };
    const keepSel = e => { if (e.target.closest("[data-as-read]")) e.preventDefault(); };   // a press on 看看選的這幾句 leaves the words selected
    // a row of the page's parts from the keyboard: Enter or Space does what a press does (the row's own press: its name
    // marked in the page; ⌘ with it: the page in a new tab, as ⌘ on the name), with the same pressed look
    const keyNav = e => {
      if ((e.key !== "Enter" && e.key !== " ") || e.isComposing || e.altKey) return;
      if (e.target.matches('[role="link"][data-as-open]')) { e.preventDefault(); if (window.pressKey) pressKey(e.target); close(I); o.open(e.target.dataset.asOpen, e); return; }   // a name of 和這頁相連 (a span, so it wraps around ×2)
      const fr = e.target.closest("[data-as-find]");
      if (fr && fr === e.target) { e.preventDefault(); if (window.pressKey) pressKey(fr); rowPress(I, fr, e); return; }
      const r = e.target.closest(".as-panel .mention, .as-panel .linklist > a"); if (!r || r !== e.target) return;
      e.preventDefault(); if (window.pressKey) pressKey(r);
      passOn(I, { target: (e.metaKey || e.ctrlKey) && r.querySelector(".t") || r, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }, r.closest(".as-panel"));
    };
    // over a row of a name, or on it from the keyboard (its name, 連過去, the row itself): the text marks where it is written;
    // off it, the marks go (under a paragraph too)
    I.wire = box => {
      on(box, "click", act); on(box, "mousedown", keepSel); on(box, "keydown", keyNav);
      on(box, "pointerover", e => { if (e.pointerType === "touch") return; const r = e.target.closest("[data-as-row]"); lit(I, r && r.dataset.asRow); });
      on(box, "pointerleave", () => lit(I, null));
      on(box, "focusin", e => { const r = e.target.closest("[data-as-row]"); lit(I, r && r.dataset.asRow); });
      on(box, "focusout", e => { if (!box.contains(e.relatedTarget)) lit(I, null); });
    };
    I.wire(I.col);
    // a name not linked yet in the text is a hint: a click places the caret (the editor's own); ⌘-click (Ctrl-click) opens
    // its page as a link there does: in an editor through Wys (a tab: a new tab), on a page being read as its links do
    on(ed, "click", e => {
      if (!(e.metaKey || e.ctrlKey) || e.button) return; const h = hitAt(I, e.clientX, e.clientY); if (!h) return;
      e.preventDefault(); if (!I.reading && ed._open) ed._open(h.p.title); else o.open(h.p.path, e);
    });
    on(I.nums, "click", e => { const x = e.target.closest(".as-mark"); if (x) press(I, x._b, e.detail === 0); });
    // an unpinned 旁註 beside the text: a press outside it (not in the text, not on a number) closes it; Esc closes it, or the
    // rows under a paragraph, while the keyboard is in this page
    on(document, "pointerdown", e => { const t = e.target; if (!I.open || fixed() || I.col._st !== "on" || I.col.contains(t) || ed.contains(t) || (t.closest && t.closest(".as-mark, .as-pill"))) return; closeCol(I, false); }, true);
    on(document, "keydown", e => {
      if (e.key !== "Escape" || e.isComposing) return; const a = document.activeElement; if (a && a !== document.body && !I.host.contains(a)) return;
      if (I.dr) { e.preventDefault(); e.stopPropagation(); shut(I, true); }
      else if (I.open && !fixed() && I.col._st === "on") { e.preventDefault(); e.stopPropagation(); closeCol(I, true); }
    }, true);
    on(document, "keydown", e => { if (e.key === "Escape" && I.found && !e.isComposing && !I.dr) unfind(I); });
    on(ed, "pointerdown", () => unfind(I));
    I.ro = new ResizeObserver(() => now(I)); I.ro.observe(I.host); if (I.area !== I.host) I.ro.observe(I.area); if (scroller(I) !== document.scrollingElement) I.ro.observe(scroller(I));   // the pane's own height too (the column is as tall); after the browser has laid out the new size, before it paints: the same frame
    // the pane or the page moved by an animation that has ended (a place arriving, ⌘[ ⌘] sliding): pinned() measured it
    // part way, as a resize never says; measured again once it is still
    const settled = e => { const t = e.target; if (!I.col.contains(t) && t.contains && t.contains(I.host)) relayout(I); };
    on(document, "animationend", settled, true); on(document, "transitionend", settled, true); on(document, "animationcancel", settled, true);
    on(window, "resize", () => relayout(I));
    if (o.reading) {                                         // reading: the dashed lines and their card, and beside the page its own parts (2026-12-10)
      I.refresh = () => { if (!alive(I)) return; I.ms = o.mentions ? o.mentions() || [] : I.ms; scan(I); lines(I); draw(I); };
      I.refresh(); I.stop = () => stop(I); I.forget = () => {};
      if (!o.mentions && finds(I)) api("/api/mentions", ask(I, Wys.value(ed))).then(r => { if (!alive(I)) return; I.ms = r.mentions || []; I.md = Wys.value(ed); I.maybe = r.maybe || 0; I.refresh(); if (I.maybe) judge(I); }).catch(() => {});   // no panel to ask: once
      return I;
    }
    // typing: it steps back; a pause: names (0.5 s); a new line or 2 s: Jev, for that paragraph
    const quiet = () => { I.typing = true; I.keyAt = performance.now(); if (I.narrow !== undefined) mode(I, I.narrow); };   // typing, from the first key: not pinned, the 旁註 folds away; pinned, its rows fade (mode())
    // only keys fold it: a toolbar button, a picked file or an undo changes the text without typing, and the 旁註 stays
    // still (the user, 2026-12-12: 按一個按鈕旁注就會閃一下)
    const typed = e => {
      if (ed._composing) return;
      const key = !e || e.isTrusted && (!e.inputType || /^(insertText|insertCompositionText|insertParagraph|insertLineBreak|delete(Content|Word|Soft|Hard))/.test(e.inputType));   // a press the page makes itself (the editor's buttons) is not a key
      I.auto = false; I.wrote = true; unfind(I); lit(I, null); // written in: the paragraph's results from now on (body())
      const s = getSelection(), b = s.rangeCount && blockOf(ed, s.getRangeAt(0).startContainer); if (b && !I.lock) I.at = b;   // rows open under a paragraph: the 旁註 stays with it
      if (e && !e.isTrusted) { relayout(I); return; }   // the editor's own buttons: the rows stay as they are
      if (key) quiet(); clearTimeout(I.t1);   // a paste, a drop, an undo: the rows follow the new text, the 旁註 does not fold clearTimeout(I.t2); clearTimeout(I.t3); clearTimeout(I.tS); I.deep++;
      relayout(I);
      I.t1 = setTimeout(() => pause(I), PAUSE); I.t2 = setTimeout(() => think(I), NX.JEV() ? JEV_WAIT : NEAR_WAIT);
    };
    on(ed, "input", typed); on(ed, "compositionend", () => setTimeout(() => typed(), 0));
    on(ed, "compositionstart", () => { quiet(); clearTimeout(I.t1); relayout(I); });   // an input method: folded from its first key, as typing
    on(ed, "keydown", e => { if (e.key !== "Enter" || e.isComposing || ed._composing || e.metaKey || e.ctrlKey) return; clearTimeout(I.t2); clearTimeout(I.t1);
      setTimeout(() => { if (!alive(I)) return; const s = getSelection(); if (s.rangeCount && !I.lock) I.at = blockOf(ed, s.getRangeAt(0).startContainer) || I.at; pause(I).then(() => think(I)); }, 60); });
    // the caret moved to another paragraph (a click, the arrows): the margin follows it; Jev waits for writing there
    on(document, "selectionchange", () => { selNow(I); const s = getSelection(); if (!s.rangeCount) return; const b = blockOf(ed, s.getRangeAt(0).startContainer); if (!b) return; I.auto = false; if (b === I.at || I.lock) return; I.at = b; if (I.typing) return; clearTimeout(I.tS); I.tS = setTimeout(() => pause(I), 150); });
    I.refresh = () => { if (!alive(I)) return; if ((I.md == null || I.md.length > BIG) && o.mentions) I.ms = o.mentions() || I.ms; scan(I); lines(I); draw(I); };
    I.stop = () => stop(I);
    I.forget = () => { I.deep++; I.wseq++; if (I.jevFor) jevStop(o.box); if (I.wbox) jevStop(I.wbox); I.jevFor = I.wbox = ""; I.held.clear(); I.jev = I.whole = null; draw(I); };   // Jev may no longer see it: what it found goes too
    // the caret is in the text already (a new page): start beside it; otherwise beside the first paragraph in view, at once.
    // Opening asks only this Mac (names, notes you wrote): Jev waits until you write (think() runs from typed() and Enter only)
    const s = getSelection(); if (s.rangeCount && ed.contains(s.getRangeAt(0).startContainer)) I.at = blockOf(ed, s.getRangeAt(0).startContainer) || ed.firstElementChild;
    else if (document.activeElement === ed) I.at = ed.firstElementChild;
    else { I.at = inView(I); I.auto = true; }
    scan(I); lines(I); pause(I).then(() => wholeAsk(I));
    return I;
  }
  // a row of the names not linked yet, pressed: the note scrolls to where that name first is and every place it stands is
  // marked as a search marks it (the colour of mark, var(--mark)), as a row of 已連結 does; drawn over the words (the CSS
  // Custom Highlight API), so the text being written is not touched and the caret stays. Gone on the next key in the note,
  // a press elsewhere in it, or Esc
  const FIND = "as-find", LIT = "as-lit";
  const target = (I, key) => key ? I.keep.find(m => m.path === key) || (I.ties || []).find(x => x.path === key) : null;
  // where a page stands in the text: its names written out (its title, other names, the forms counted) outside links and
  // code, and the links to it (a page's links, an editor's [[ ]]), in the order of the text
  function spots(I, x) {
    const rs = [], ws = wordsOf(x);
    if (ws.length) {
      const rx = rxOf(ws.map(fz)), w = document.createTreeWalker(I.ed, 4, { acceptNode: n => n.parentElement.closest(SKIP) ? 2 : 1 }); let n;
      while ((n = w.nextNode()) && rs.length < 400) { rx.lastIndex = 0; let m; const d = fz(n.data); while ((m = rx.exec(d))) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); rs.push(r); } }
    }
    for (const a of I.ed.querySelectorAll("a.wl[data-path], .atom.wl[data-md^='[[']")) {
      const t = a.dataset.path || (a.dataset.md.match(/^\[\[([^\]|]+)/) || [])[1], to = a.dataset.path || (t && window.resolveLink ? resolveLink(t) : null);
      if (to !== x.path || rs.length >= 400) continue; const r = document.createRange(); r.selectNodeContents(a); rs.push(r);
    }
    return rs.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
  }
  function find(I, key) {
    if (!alive(I)) return false;
    scan(I); const m = target(I, key); if (!m) return false;
    const rs = spots(I, m);
    if (!rs.length) return false;
    unfind(I);
    if (window.CSS && CSS.highlights && window.Highlight) { CSS.highlights.set(FIND, new Highlight(...rs)); I.found = true; }
    const sc = scroller(I), b = rs[0].getBoundingClientRect(), v = seen(I);
    if (sc) sc.scrollBy({ top: b.top + b.height / 2 - (v.t + v.b) / 2, behavior: "smooth" });   // the same glide as 已連結's scrollIntoView (center)
    return true;
  }
  // a row pressed (or Enter on it): its name marked in the text; a row of 和這頁相連 for a page not in the text opens it
  function rowPress(I, row, e) { if (!find(I, row.dataset.asFind) && row.matches(".as-tie")) I.o.open(row.dataset.asFind, e); }
  // over a row, or on it from the keyboard: the same marks, without moving the text; the row stays lit while they show
  function lit(I, key) {
    key = key || null;
    if (I.litKey !== key) {
      I.litKey = key;
      if (window.CSS && CSS.highlights && window.Highlight) {
        const x = key && !I.typing && alive(I) ? target(I, key) : null, rs = x ? spots(I, x) : [];
        if (rs.length) CSS.highlights.set(LIT, new Highlight(...rs)); else if (I.litOn || !key) CSS.highlights.delete(LIT);
        I.litOn = !!rs.length;
      }
    }
    litRows(I);
  }
  function litRows(I) { for (const box of [I.m, I.dr && I.dr.body]) if (box) for (const r of box.querySelectorAll("[data-as-row]")) r.classList.toggle("as-lit", !!I.litKey && r.dataset.asRow === I.litKey); }
  function unfind(I) { if (!I.found) return; I.found = false; if (window.CSS && CSS.highlights) CSS.highlights.delete(FIND); }
  // what scrolls the note (.center for a tab, the page for a writing place), and the part of the window it shows, under the
  // bars that stay at its top (the note's tool row), in the window's coordinates
  function scroller(I) {
    if (I.sc && I.sc.isConnected && I.sc.contains(I.host)) return I.sc;
    for (let x = I.host; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x).overflowY; if (o === "auto" || o === "scroll") return I.sc = x; }
    return I.sc = document.scrollingElement;
  }
  // (2026-12-12: the same with the page at its top or scrolled, so the pinned column never moves): under the room the pane
  // keeps on top (its padding: the tabs or the capsule standing there in a split) and under a bar that stays at the top
  // of the note when the note starts there (note.css .nt-bar), down to the pane's bottom
  function seen(I) {
    const sc = scroller(I), root = sc === document.scrollingElement, r = root ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
    let t = Math.max(0, r.top + (root ? 0 : parseFloat(getComputedStyle(sc).paddingTop) || 0)); const b = Math.min(innerHeight, r.bottom);
    const c = [...I.host.children].find(c => !ours(c));
    if (c && getComputedStyle(c).position === "sticky") {
      const hs = getComputedStyle(I.host), top = I.host.getBoundingClientRect().top - r.top + sc.scrollTop + (parseFloat(hs.borderTopWidth) || 0) + (parseFloat(hs.paddingTop) || 0);   // where it starts with the page at its top
      if (top <= t - r.top + 2) t = Math.max(t, r.top + top + c.offsetHeight);
    }
    return { t, b };
  }
  // the paragraph at the top of what is on screen (the first one, on a page just opened): the first whose first line is not
  // above the view or under the bars that stay on top of it
  function inView(I) {
    const e0 = I.ed.getBoundingClientRect(), x = e0.left + Math.min(40, e0.width / 2); let first = null;
    for (const b of I.ed.children) {
      if (b.classList.contains("fm") || !said(b)) continue; first = first || b;
      const r = b.getBoundingClientRect(); if (r.bottom < 0) continue; if (r.top > innerHeight) break;
      const y = r.top + Math.min(8, r.height / 2), at = y >= 0 && document.elementFromPoint(x, y);
      if (at && (at === I.ed || I.ed.contains(at))) return b;
    }
    return first || [...I.ed.children].find(b => !b.classList.contains("fm")) || null;
  }

  // ---------------------------------------------------------------- the note in a tab
  let tabI = null;
  function tabOpts(t, reading) {
    const pd = () => panelData && panelData.path === t.path ? panelData : null;
    const jn = () => inJournal(t.path);
    // bare: this question goes without the note as its background (請 AI 看看這段); the conversation keeps the note for the next one
    const ask = (q, find, bare) => { const from = { path: t.path, title: t.title, private: !!(t.note && t.note.private) }; NX.jobTab(); AI.ctx = from; if (window.updateAICtx) updateAICtx(); askAI(q, { ctx: bare ? null : from, attach: [] }, find); };
    return { host: $("#view"), area: $("#view"), box: jn() ? "journal" : "tab", reading, read: { label: NX.readLabel, go: (p, s) => ask(NX.readQ(t.title, p, s), NX.readFind(t.title, p), true) },
      readOnly: !!(S.tree && S.tree.read_only),
      path: () => t.path, mentions: () => (pd() || {}).mentions || [],
      refers: () => { const p = pd(); return p ? new Map(p.mentions.filter(m => m.refers != null).map(m => [m.title, m.refers])) : null; },
      weights: () => { const p = pd(); return p && p.checked ? new Map(p.mentions.filter(m => m.weight != null).map(m => [m.title, m.weight])) : null; },   // how much the note is about each name, when Jev checked it
      checking: () => !!(S.checking && S.checking.has(t.path)),
      panel: () => { const p = $("#panel"); return p && pd() ? p : null; },   // the page's own parts, drawn for this note
      page: !mine(t.path), ties: () => pd(),                  // a Lumen page (app.js mine(): not one of your notes; a note locked to reading is not one): 和這頁相連 from what the panel was given (ties())
      canJev: () => jn() ? JSHARE("jev") : !closed(t.path), canAI: () => !closed(t.path), past: jn() ? false : undefined, title: () => t.title || "",
      shutLine: () => !jn() && closed(t.path) ? T("不提供給 Jev，只看字面。") : "",   // a note no AI may see: said in the margin, as the banner over its list said it (2026-12-10)
      ask, open: (p, e) => openNote(p, { newTab: !!(e && (e.metaKey || e.ctrlKey)) }),
      saveNow: () => { if (typeof autoSave !== "function") return; clearTimeout(t.autoTimer); autoSave(t); } };
  }
  // after the tab's view or its panel is drawn (one.js dress): the editor gets its margin, a note being read its dashed lines
  function tabSync(soft) {
    const t = typeof tab === "function" ? tab() : null, home = window.NX && NX.home && NX.home() && !NX.split();
    const ed = $("#view #editor"), rd = $("#view #note"), want = !home && t && t.kind === "note" && t.note && $("#view").dataset.shown === "note:" + t.path ? ed || rd : null;   // the note on screen is this tab's (not the last one, kept while this one loads)
    if (tabI && (tabI.ed !== want || tabI.gone || !sideOn())) { stop(tabI); tabI = null; }
    const v = $("#view"); if (v) { v.classList.toggle("as-on", !!want && sideOn()); v.classList.toggle("as-none", !!want && !sideOn()); }   // the parts under the page are beside it now, or gone with the 旁註 (one.css)
    if (!want || !sideOn()) return;
    if (!S.tree) { clearTimeout(tsT); tsT = setTimeout(() => tabSync(soft), 200); return; }   // a note opened before the knowledge base's list came: its margin waits for it
    if (!tabI) tabI = attach(want, tabOpts(t, !ed)); else if (!soft) tabI.refresh();
  }
  // the view drawn again by any path (some skip one.js's dress): the margin goes with the editor that is there now
  const ours = n => n.nodeType === 1 && n.matches(".nx-un, .as-margin, .as-pin, .as-foot, .as-nums, .as-drawer");   // not mine(): that is app.js's, a path among your notes
  let tsT = 0;
  const watch = () => { const v = $("#view"); if (!v) return setTimeout(watch, 200);
    new MutationObserver(ms => { if (ms.every(m => [...m.addedNodes, ...m.removedNodes].every(ours))) return; clearTimeout(tsT); tsT = setTimeout(() => tabSync(true), 30); }).observe(v, { childList: true }); };
  watch();
  // the panel changed in place (看過，沒問題, a check running): its copy beside the page follows
  let pT = 0;
  const watchPanel = () => { const p = $("#panel"); if (!p) return setTimeout(watchPanel, 200);
    new MutationObserver(() => { clearTimeout(pT); pT = setTimeout(() => { if (tabI && !tabI.gone) draw(tabI); }, 30); }).observe(p, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] }); };
  watchPanel();

  return { attach, tab: tabSync, live: () => [...live] };
})();
