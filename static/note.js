// The top of a note: one line under the tabs holds it all and stays (tools, what Lumen knows about it, properties); scroll and the title joins it.
(() => {
  const q = s => document.querySelector(s), bar = () => q("#view > .nt-bar"); let pop = null;          // the menu that is open under the line: "why" or "prop"
  const SAY = { "ingest": "還沒整理進知識庫，Jev 建議整理。", "continue a work": "還沒整理進知識庫，同一本書已經開始整理。", "check": "還沒整理進知識庫。",
    "duplicate?": "還沒整理進知識庫，Jev 覺得可能和別的筆記重複。", "reconvert": "這篇筆記轉檔不完整，要重新轉檔。", "skip (no content)": "Jev 在這篇筆記找不到內容。" };
  // ---- the properties: a menu of their own, on the line
  window.propCard = function () {
    const h0 = q("#nx-prop"); if (h0) h0.remove(); NX.pc0(); const c = q("#panel > .prop-card"), head = q("#view > .note-head"), t = tab(), b = line();
    if (!c || !head || !t || !b) { if (b) b.querySelector(".nt-pb").hidden = true; return; }
    const on = !!(t.propEdit || t.nxProp), h = document.createElement("div"), pb = b.querySelector(".nt-pb"); h.id = "nx-prop"; h.className = "nt-pop" + (on ? " open" : ""); h.append(c);
    const at = (t.path || "").split("/").slice(0, -1).filter((x, i) => !(i === 0 && x === "raw")).join(" / "); if (at && !t.propEdit) h.insertAdjacentHTML("beforeend", '<p class="nt-at">' + T("資料夾") + "　" + esc(at) + "</p>");
    if (on) pop = "prop"; pb.hidden = false; pb.setAttribute("aria-expanded", on); pb.firstChild.data = c.querySelector("dl dt") || t.propEdit || /^---\n(?!---)/.test(liveText(t)) ? T("屬性") : T("加上屬性"); b.append(h); place(h, pb); mark();
  };
  // ---- what Lumen knows about it
  NX.noteHead = function () {
    const t = tab(), p = panelData, b = line(); if (!b || !t) return;
    const org = q('#panel .psec[data-sec="organized"]'), end = b.querySelector(".nt-lu");
    if (!(p && t.path === p.path && org && org.textContent.trim())) { end.innerHTML = ""; if (pop === "why") shut(); return; }
    const r = p.triage, o = p.organized, n = o ? o.pages.length : 0, go = !o && !(S.tree && S.tree.read_only) && org.querySelector("[data-ingest-note]"), was = pop === "why";
    const say = o ? T("已整理進知識庫：") + '<a class="prop-link" data-nt-open="' + esc(o.source.path) + '">' + esc(o.source.title) + "</a>" + (n ? KL("，寫進 {0} 個頁面。", n) : T("。")) : esc(T((r && SAY[r.decision]) || (r ? "還沒整理進知識庫。" : "還沒整理進知識庫，Jev 還沒看過。")));
    const why = o ? '<div class="nt-pages">' + o.pages.map(x => '<a class="ph-chip" data-path="' + esc(x.path) + '" data-nt-open="' + esc(x.path) + '">' + esc(x.title) + "</a>").join("") + "</div>" : r ? (r.relevance != null ? "<p>" + esc(T(REL_WORD[r.relevance] || "")) + T("。") + "</p>" : "") : "";
    end.innerHTML = '<button type="button" class="nt-state" data-nt="why" aria-haspopup="dialog" aria-expanded="' + was + '" title="' + esc(T(o ? "已整理" : "還沒整理")) + '"><span class="nt-dot' + (o ? " ok" : "") + '"></span><span class="nt-s" role="status">' + T(o ? "已整理" : "還沒整理") + "</span></button>" + (go ? '<button type="button" data-nt-go="' + esc(p.path) + '">' + go.innerHTML + "</button>" : "") + '<div id="nt-lu" class="nt-pop' + (was ? " open" : "") + '"><p class="nt-say">' + say + "</p>" + why + "</div>";
    if (was) place(q("#nt-lu"), end.firstChild);
  };
  // ---- the line: the tools, then the state, the properties, whether it is saved, and ⋯
  const I = (d, w) => '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="' + (w || 1.5) + '" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
  const ICON = { ul: I('<path d="M8 5.5h8M8 10h8M8 14.5h8"/><path d="M4 5.5h.01M4 10h.01M4 14.5h.01" stroke-width="2.4"/>'), dash: I('<path d="M3.5 5.5h2M3.5 10h2M3.5 14.5h2M8.5 5.5H16M8.5 10H16M8.5 14.5H16"/>'), ol: I('<path d="M8.5 5.5H16M8.5 10H16M8.5 14.5H16M3.6 4.4l1.2-.6v4M3.4 12.6c.3-.9 2-.8 1.9.3-.1.8-1.4 1.2-1.9 2.4h2"/>'), check: I('<circle cx="10" cy="10" r="6.2"/><path d="M7.4 10.2l1.8 1.8 3.5-3.8"/>'),
    table: I('<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8.2h14M8.4 8.2V16M12.8 8.2V16"/>'), attach: I('<path d="M15.5 9.5l-5.8 5.8a3.3 3.3 0 0 1-4.7-4.7l6.4-6.4a2.2 2.2 0 0 1 3.1 3.1l-6.3 6.3a1.1 1.1 0 0 1-1.6-1.6l5.6-5.6"/>'), outdent: I('<path d="M4 4.5h12M9.5 8.2H16M9.5 11.8H16M4 15.5h12M6.4 7.8L4 10l2.4 2.2"/>'), indent: I('<path d="M4 4.5h12M9.5 8.2H16M9.5 11.8H16M4 15.5h12M4 7.8L6.4 10 4 12.2"/>') };
  const esT = k => esc(T(k));
  function line() {
    const v = q("#view"), w0 = bar(); if (w0) return w0; const tl = q("#view > .note-tools"); if (!tl || !q("#view > .note-head")) return null;
    const wys = q("#view > .wys-bar"), t = tab(), w = document.createElement("div"), end = document.createElement("div"); w.className = "nt-bar"; pop = null; if (t) t.nxProp = t.propEdit = false;
    w.innerHTML = '<b class="nt-mini"></b>'; w.firstChild.textContent = (q("#view > .note-head h1") || {}).textContent || ""; if (wys) w.append(wys); else w.insertAdjacentHTML("beforeend", '<span class="nt-fill">' + (t && S.locked.has(t.path) ? esT("鎖定中，只能讀取") : "") + "</span>");
    end.className = "nt-end"; end.innerHTML = '<span class="nt-lu"></span>' + (t && t.path && inJournal(t.path) ? NX.jsChip() : "") + '<button type="button" class="nt-ask" data-nt-ask title="' + esT("問 AI 這個頁面") + '">' + I('<path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.5 3v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z"/>', 1.5) + '<span class="nt-al">' + esT("問 AI") + '</span></button><button type="button" class="nt-pb" data-nt="prop" aria-haspopup="dialog" aria-expanded="false" hidden>' + T("屬性") + '<i aria-hidden="true">▾</i></button>'; end.append(tl); w.append(end); v.prepend(w);
    const m = tl.querySelector(".save-msg"), more = tl.querySelector(".more"); if (m && more) more.before(m); if (wys) { wys.querySelectorAll("button[data-t]").forEach(b => { b.setAttribute("aria-label", b.title); if (ICON[b.dataset.t]) b.innerHTML = ICON[b.dataset.t]; }); groups(wys); }
    const meta = q("#view > .note-head .meta"); if (meta) { for (const x of meta.children) if (!x.querySelector("a[href], button, .chip.todo, .chip.journal")) x.hidden = true; meta.hidden = ![...meta.children].some(x => !x.hidden); }   // the line has the rest
    saved(); mark(); FIT.disconnect(); FIT.observe(w); FIT.observe(end); if (wys) FIT.observe(wys);
    if (t && t.scrollBack != null) { const c = q(".center"), s = t.scrollBack; t.scrollBack = null; if (Math.abs(c.scrollTop - s) < 80) c.scrollTop = s; }   // a reload's place in the note was measured with this line in: the line came after it was set (app.js restoreTabs)
    return w;
  }
  function saved() { const m = q(".nt-bar .save-msg"), full = T("修改會自動儲存 · 拖進或貼上檔案會儲存成附件"); if (!m) return; if (m.textContent === full) m.textContent = T("自動儲存"); m.setAttribute("role", "status"); m.classList.toggle("err", m.textContent.startsWith(T("儲存失敗："))); m.title = m.classList.contains("err") ? m.textContent : full; }
  // ---- the line fits its pane in every language and width (2026-12-10, the user's choice on the decide page): the tools fold
  // into menus by group, step by step, each tool still seen in its group. Steps (each adds to the one before):
  // 1 格式 清單 插入 become menus · 2 縮排 goes into 清單, 自動儲存 into ⋯ · 3 已整理 keeps its dot, 給誰看 its word (who, in its
  // menu) · 4 all tools in one menu 「Aa」, 問 AI keeps its icon · 5 the ▾ of 屬性 and 給誰看 · 6 屬性 into ⋯ · 7 整理進 Lumen
  // into ⋯ · 8 the rest may squeeze. 給誰看 (a day of the journal) never goes into ⋯: it is the one place a tab changes it.
  // The title on the line gives way before any step. It steps down only with 12px to spare, so a pane dragged to the edge of a step does not flicker.
  const GROUPS = { fmt: [["b", "i", "u", "s"], "格式"], list: [["ul", "dash", "ol", "check"], "清單"], ins: [["table", "attach"], "插入"], ind: [["outdent", "indent"], "縮排"] };
  function groups(wys) {
    const dd = (g, label, tip) => '<button type="button" class="nt-dd" data-g="' + g + '" aria-haspopup="menu" aria-expanded="false"' + (tip ? ' title="' + esT(tip) + '" aria-label="' + esT(tip) + '"' : "") + ">" + label + '<i aria-hidden="true">▾</i></button>';
    for (const g of ["fmt", "list", "ins"]) { const b = wys.querySelector('button[data-t="' + GROUPS[g][0][0] + '"]'); if (b) b.insertAdjacentHTML("beforebegin", dd(g, esT(GROUPS[g][1]))); }
    wys.insertAdjacentHTML("afterbegin", dd("all", "Aa", "全部工具"));
  }
  const tl = t => { const b = q('.nt-bar .wys-bar button[data-t="' + t + '"]'); if (!b) return null; const m = /^(.*?)\s+([⇧⌥⌃⌘]+\S+)$/.exec(b.title) || [0, b.title, ""]; return { label: m[1], kbd: m[2], icon: b.innerHTML, b }; };
  const head = h => ({ head: T(h) });
  function groupItems(g, w) {
    const of = k => GROUPS[k][0].map(tl).filter(Boolean), with2 = w.classList.contains("fit2");
    if (g === "all") { const st = q(".nt-bar .wys-bar select"); return [head("樣式"), ...[...st.options].filter(o => o.value).map(o => ({ label: o.textContent, style: o.value })), head("格式"), ...of("fmt"), head("清單"), ...of("list"), head("插入"), ...of("ins"), head("縮排"), ...of("ind")]; }
    if (g === "list" && with2) return [head("清單"), ...of("list"), head("縮排"), ...of("ind")];
    return of(g);
  }
  // a group's menu: Lumen's own menu (app.js showMenu: ↑ ↓, Enter, Esc back to the button, 150ms in), with each tool's icon and shortcut
  function openGroup(btn) {
    const w = bar(), ed = q("#editor"), sel = getSelection(), at = ed && sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const list = groupItems(btn.dataset.g, w), items = list.filter(x => !x.head).map(x => ({ label: x.label, fn: () => {
      if (at) { ed.focus({ preventScroll: true }); sel.removeAllRanges(); sel.addRange(at); }
      if (x.style) { const st = q(".nt-bar .wys-bar select"); st.dispatchEvent(new MouseEvent("mousedown")); st.value = x.style; st.dispatchEvent(new Event("change")); } else x.b.click(); } }));
    const r = btn.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, items, [r.left + r.width / 2, r.bottom], false, btn);
    let k = 0; const m = q("#menu"), bs = [...m.querySelectorAll("button[data-i]")];
    for (const x of list) { if (x.head) { const h = document.createElement("div"); h.className = "nt-mh"; h.setAttribute("role", "presentation"); h.textContent = x.head; if (bs[k]) bs[k].before(h); else m.append(h); continue; }
      const b = bs[k++]; b.innerHTML = '<span class="nt-mi" aria-hidden="true">' + (x.icon || "") + '</span><span class="nt-ml">' + esc(x.label) + "</span>" + (x.kbd ? "<kbd>" + esc(x.kbd) + "</kbd>" : ""); }
    hug(m, r); btn.setAttribute("aria-expanded", "true");
  }
  function hug(m, r) { const W = m.offsetWidth, H = m.offsetHeight, left = Math.max(8, Math.min(parseFloat(m.style.left), innerWidth - W - 8)); m.style.left = left + "px"; m.style.top = Math.max(8, Math.min(parseFloat(m.style.top), innerHeight - H - 8)) + "px"; m.style.transformOrigin = Math.round(r.left + r.width / 2 - left) + "px 0"; }   // its new size, still out of its button
  new MutationObserver(() => { if (q("#menu").hidden) document.querySelectorAll('.nt-bar [aria-expanded="true"]:is(.nt-dd, .more)').forEach(b => b.setAttribute("aria-expanded", "false")); }).observe(q("#menu"), { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("click", e => { const b = e.target.closest(".nt-bar .nt-dd"); if (!b || e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); openGroup(b); }, true);   // (app.js stops a press that closed this menu)   // before the tool row's own click (wys.js)
  document.addEventListener("keydown", e => { const b = e.target.closest && e.target.closest(".nt-bar .nt-dd"); if (b && e.key === "ArrowDown" && q("#menu").hidden) { e.preventDefault(); if (window.pressKey) pressKey(b); openGroup(b); } });
  // ⋯ once 自動儲存 has left the line: it heads the menu (after app.js drew it)
  document.addEventListener("click", e => { const mo = e.target.closest(".nt-bar .note-tools .more"), w = bar(), m = q("#menu"), sm = w && w.querySelector(".save-msg:not(.err)");
    if (!mo || m.hidden || !w.classList.contains("fit2") || !sm || !sm.textContent.trim() || m.querySelector(".nt-mh")) return;
    m.insertAdjacentHTML("afterbegin", '<div class="nt-mh" role="presentation"></div>'); m.firstChild.textContent = sm.textContent; m.firstChild.title = sm.title; hug(m, mo.getBoundingClientRect()); mo.setAttribute("aria-expanded", "true"); });
  const STEPS = 8, room = w => { const cs = getComputedStyle(w); let n = 0, need = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    for (const x of w.children) { const c = getComputedStyle(x); if (c.display === "none" || c.position === "absolute") continue; n++; if (x.classList.contains("nt-mini")) continue; need += Math.max(x.offsetWidth, x.scrollWidth) + parseFloat(c.marginLeft) + parseFloat(c.marginRight); }
    return w.clientWidth - need - Math.max(0, n - 1) * parseFloat(cs.columnGap || 0); };
  const step = (w, n) => { for (let i = 1; i <= STEPS; i++) w.classList.toggle("fit" + i, i <= n); w.dataset.fit = n; };
  function fit(w) {
    if (!w || !w.isConnected || !w.clientWidth) return; let n = +w.dataset.fit || 0; const n0 = n; step(w, n);
    while (n < STEPS && room(w) < 0) step(w, ++n);
    while (n > 0) { step(w, n - 1); if (room(w) >= 12) n--; else { step(w, n); break; } }
    const r = room(w); w.classList.toggle("nt-nomini", r < (w.classList.contains("nt-nomini") ? 72 : 56));   // the title on the line: only with room for a few letters
    if (n !== n0) { if (pop) { const b = q('.nt-bar [data-nt="' + pop + '"]'); if (b) place(q(pop === "prop" ? "#nx-prop" : "#nt-lu"), b); } const m = q("#menu"); if (!m.hidden && MENU.src && w.contains(MENU.src)) { if (MENU.src.matches(".nt-js") && MENU.src.offsetParent) jsPlace(); else m.hidden = true; } }   // a step changes the line: a menu out of it closes (給誰看's stays: a switch in it may be what changed the line)
  }
  const FIT = new ResizeObserver(es => { for (const w of new Set(es.map(e => e.target.closest(".nt-bar")))) fit(w); });
  // what left the line is at the top of ⋯ (app.js), in the line's order
  NX.lineMore = () => { const w = bar(); if (!w) return []; const pb = w.querySelector(".nt-pb"), g = w.querySelector("[data-nt-go]"), a = [];
    if (g && !g.offsetParent) a.push({ label: g.textContent.trim(), fn: () => g.click() });
    if (pb && !pb.hidden && !pb.offsetParent) a.push({ label: pb.firstChild.data, fn: () => pb.click() });
    return a; };
  // ---- 日記給誰看 (2026-12-10, the user's choice on the decide page): one button on the journal page (home.js) and on a day of the
  // journal in a tab or split view, the same switches in its menu (one setting, server.py journal_share); each says what goes where
  const JWHO = [["jev", "停止輸入 2 秒，正在寫的這一段會提供給 Jev 即時搜尋相關的頁面。"], ["claude", "用日記當背景問 AI 時，那天的日記和相關的頁面會提供給 Claude Code。"], ["chatgpt", "用日記當背景問 AI 時，那天的日記和相關的頁面會提供給 ChatGPT。"]];
  const jsWho = () => JANY().length ? JANY().map(k => JNAMES[k]).join(T("、")) : T("只有這台電腦");
  // .shared: someone may see the journal; a narrow line, where the button shows only 給誰看, puts it in the accent (note.css; 2026-12-12, the user)
  NX.jsChip = () => '<button type="button" class="nt-js' + (JANY().length ? " shared" : "") + '" data-js-open aria-haspopup="menu" aria-expanded="false" aria-label="' + esc(KL("日記提供給誰：{0}", jsWho())) + '"><span class="nt-jl">' + esT("提供給誰") + '</span><span class="nt-jv">' + esc(jsWho()) + '</span><i aria-hidden="true">▾</i></button>';
  const jsMenuOn = () => { const m = q("#menu"); return !m.hidden && m.querySelector(".nt-jsw") ? m : null; };
  function jsPlace() { const m = jsMenuOn(), b = MENU.src; if (!m || !b || !b.isConnected) return; const r = b.getBoundingClientRect(), W = m.offsetWidth, left = Math.max(8, Math.min(r.right - W, innerWidth - W - 8));
    m.style.left = left + "px"; m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + "px"; m.style.transformOrigin = Math.round(r.left + r.width / 2 - left) + "px 0"; }   // its right edge under the button's
  function jsSync() {
    document.querySelectorAll(".nt-js").forEach(b => { b.querySelector(".nt-jv").textContent = jsWho(); b.classList.toggle("shared", JANY().length > 0); b.setAttribute("aria-label", KL("日記提供給誰：{0}", jsWho())); });
    document.querySelectorAll("#menu .nt-jsw").forEach(b => b.setAttribute("aria-checked", String(JSHARE(b.dataset.jshare))));
    jsPlace();
  }
  // the menu: Lumen's own (app.js showMenu: ↑ ↓, Esc back to the button, 150ms in); a switch keeps it open
  function jsOpen(btn) {
    const r = btn.getBoundingClientRect(); showMenu(r.right, r.bottom + 4, JWHO.map(([k]) => ({ label: JNAMES[k], fn() {} })), [r.left + r.width / 2, r.bottom], false, btn);
    const m = q("#menu"); m.querySelectorAll("button[data-i]").forEach(b => { const [k, say] = JWHO[+b.dataset.i]; b.className = "j-sw nt-jsw"; b.dataset.jshare = k; b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(JSHARE(k)));
      b.innerHTML = "<span><b>" + esc(JNAMES[k]) + "</b><small>" + esT(say) + '</small></span><i aria-hidden="true"></i>'; b.removeAttribute("title"); });
    m.insertAdjacentHTML("afterbegin", '<div class="nt-mh" role="presentation">' + esT("日記提供給誰") + "</div>"); m.insertAdjacentHTML("beforeend", '<p class="nt-jfoot">' + esT("只提供給上面選擇的 AI，日記不會整理進知識庫。") + "</p>");
    m.onclick = e => { const b = e.target.closest("[data-jshare]"); if (b) jsSet(b.dataset.jshare); };
    jsPlace(); btn.setAttribute("aria-expanded", "true");
  }
  async function jsSet(k) {
    const on = !JSHARE(k);
    try { S.tree.journal_share = await api("/api/journal/share", { who: k, on }); } catch (x) { toast(T("修改失敗：") + x.message); return; }
    if (k === "jev" && !on) for (const I of Assist.live()) if (I.o && I.o.box === "journal" && I.forget) I.forget();   // Jev may no longer see the day: what it found goes too
    jsSync(); if (window.updateAICtx) updateAICtx();
    dispatchEvent(new CustomEvent("lx-jshare", { detail: { who: k, on } }));   // the journal page's line under the text (home.js)
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-js-open]"); if (!b || e.defaultPrevented) return; e.preventDefault(); jsOpen(b); });
  document.addEventListener("keydown", e => { const b = e.target.closest && e.target.closest("[data-js-open]"); if (b && e.key === "ArrowDown" && q("#menu").hidden) { e.preventDefault(); if (window.pressKey) pressKey(b); jsOpen(b); } });
  new MutationObserver(() => { if (q("#menu").hidden) document.querySelectorAll('.nt-js[aria-expanded="true"]').forEach(b => b.setAttribute("aria-expanded", "false")); }).observe(q("#menu"), { attributes: true, attributeFilter: ["hidden"] });
  const ss0 = window.showSaveMsg; window.showSaveMsg = t => { ss0(t); saved(); };
  const mark = () => { const b = bar(), c = q(".center"); if (b) b.classList.toggle("on", c.scrollTop > 64); };
  q(".center").addEventListener("scroll", mark, { passive: true });
  // ---- one menu at a time, out of the button that opened it
  const seen = b => b.offsetParent ? b : bar().querySelector(".note-tools .more") || b;   // a button that went into ⋯: its menu comes out of ⋯
  function place(p, b) { const w = bar(); if (!w || !p) return; const r = seen(b).getBoundingClientRect(), W = w.getBoundingClientRect(), wide = Math.min(p.id === "nx-prop" ? 420 : 320, W.width - 24), x = Math.max(12, Math.min(r.right - W.left - wide, W.width - wide - 12)); p.style.width = wide + "px"; p.style.left = x + "px"; p.style.transformOrigin = Math.round(r.left + r.width / 2 - W.left - x) + "px 0"; }
  function shut() {
    const was = pop; pop = null; document.querySelectorAll(".nt-bar .nt-pop.open").forEach(x => x.classList.remove("open")); document.querySelectorAll(".nt-bar [data-nt]").forEach(x => x.setAttribute("aria-expanded", "false"));
    const t = tab(); if (was === "prop" && t) { const ed = t.propEdit; t.nxProp = t.propEdit = false; if (ed) propCard(); }
  }
  function show(k, b) { const again = pop === k; shut(); if (again) return; pop = k; const t = tab(); if (k === "prop") { t.nxProp = true; if (!q("#nx-prop dl dt")) { propEdit(true); return; } } const p = q(k === "prop" ? "#nx-prop" : "#nt-lu"); if (!p) { pop = null; return; } place(p, b); p.classList.add("open"); b.setAttribute("aria-expanded", "true"); }
  window.propEdit = on => { const t = tab(); if (!t) return; pop = "prop"; t.propEdit = on; t.nxProp = true; propCard(); const k = on && [...document.querySelectorAll("#nx-prop .pp-key")].find(x => !x.value); if (k) k.focus(); };
  document.addEventListener("pointerdown", e => { if (pop && !e.target.closest(".nt-pop, [data-nt], .menu, .modal-back, .quick, .toast, [class*=pp-], .nx-picker")) shut(); }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && pop && !e.isComposing && q("#menu").hidden && q("#modal").hidden) { const b = q('.nt-bar [data-nt="' + pop + '"]'); shut(); if (b) seen(b).focus(); e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener("resize", () => { if (pop) { const b = q('.nt-bar [data-nt="' + pop + '"]'); if (b) place(q(pop === "prop" ? "#nx-prop" : "#nt-lu"), b); } });
  NX.hiddenTools = () => [];   // since 2026-12-10 every tool stays on the line, in its group's menu
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-nt]"), o = e.target.closest("[data-nt-open]"), g = e.target.closest("[data-nt-go]"), t = tab(); if (!t) return;
    if (o) { e.preventDefault(); e.stopPropagation(); shut(); openNote(o.dataset.ntOpen, { newTab: e.metaKey || e.ctrlKey }); }
    else if (g) startAgent("ingest", { path: g.dataset.ntGo });
    else if (b) show(b.dataset.nt, b);
  }, true);
  // 問 AI on every page (2026-12-07): the conversation opens beside it with this page as the background (one.js NX.chatFrom)
  document.addEventListener("click", e => { if (!e.target.closest("[data-nt-ask]")) return;
    const t = tab(), from = t && t.kind === "note" && t.note ? { path: t.path, title: t.title, private: !!t.note.private } : null;   // a new conversation next to this page, the page as its background
    NX.jobTab(); AI.ctx = from; window.updateAICtx && updateAICtx(); setTimeout(() => { const i = q("#ai-input"); if (i) i.focus(); }, 60); });
  // a page with no tool line (Lumen's own pages): the button stands at the end of the line under the title
  const askOnPage = () => { const meta = q("#view > .note-head .meta"); if (meta && !bar() && !meta.querySelector("[data-nt-ask]")) { meta.hidden = false; meta.insertAdjacentHTML("beforeend", '<button type="button" class="nt-ask" data-nt-ask title="' + esT("問 AI 這個頁面") + '">' + I('<path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.5 3v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z"/>', 1.5) + esT("問 AI") + "</button>"); } };
  { const v = q("#view"); if (v) new MutationObserver(askOnPage).observe(v, { childList: true }); }
})();
