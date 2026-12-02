// The top of a note: one line under the tabs holds it all and stays (tools, what Lumen knows about it, properties); scroll and the title joins it.
(() => {
  const q = s => document.querySelector(s), bar = () => q("#view > .nt-bar"); let pop = null;          // the menu that is open under the line: "why" or "prop"
  const SAY = { "ingest": "還沒整理進 Lumen AI，Jev 建議整理。", "continue a work": "還沒整理進 Lumen AI，同一本書已經開始整理。", "check": "還沒整理進 Lumen AI，Jev 不確定值不值得。",
    "duplicate?": "還沒整理進 Lumen AI，Jev 覺得可能和別篇重複。", "reconvert": "這篇轉檔不完整，要重新轉。", "skip (no content)": "Jev 在這篇找不到內容。" };
  // ---- the properties: a menu of their own, on the line
  window.propCard = function () {
    const h0 = q("#nx-prop"); if (h0) h0.remove(); NX.pc0(); const c = q("#panel > .prop-card"), head = q("#view > .note-head"), t = tab(), b = line();
    if (!c || !head || !t || !b) { if (b) b.querySelector(".nt-pb").hidden = true; return; }
    const on = !!(t.propEdit || t.nxProp), h = document.createElement("div"), pb = b.querySelector(".nt-pb"); h.id = "nx-prop"; h.className = "nt-pop" + (on ? " open" : ""); h.append(c);
    const at = (t.path || "").split("/").slice(0, -1).filter((x, i) => !(i === 0 && x === "raw")).join(" / "); if (at && !t.propEdit) h.insertAdjacentHTML("beforeend", '<p class="nt-at">' + T("資料夾") + "　" + esc(at) + "</p>");
    if (on) pop = "prop"; pb.hidden = false; pb.setAttribute("aria-expanded", on); pb.firstChild.data = c.querySelector("dl dt") || t.propEdit || /^---\n(?!---)/.test(liveText(t)) ? T("屬性") : T("加屬性"); b.append(h); place(h, pb); mark();
  };
  // ---- what Lumen knows about it
  NX.noteHead = function () {
    const t = tab(), p = panelData, b = line(); if (!b || !t) return;
    const org = q('#panel .psec[data-sec="organized"]'), end = b.querySelector(".nt-lu");
    if (!(p && t.path === p.path && org && org.textContent.trim())) { end.innerHTML = ""; if (pop === "why") shut(); return; }
    const r = p.triage, o = p.organized, n = o ? o.pages.length : 0, go = !o && !S.tree.read_only && org.querySelector("[data-ingest-note]"), was = pop === "why";
    const say = o ? T("已整理進 Lumen AI：") + '<a class="prop-link" data-nt-open="' + esc(o.source.path) + '">' + esc(o.source.title) + "</a>" + (n ? KL("，寫進 {0} 頁。", n) : T("。")) : esc(T((r && SAY[r.decision]) || (r ? "還沒整理進 Lumen AI。" : "還沒整理進 Lumen AI，Jev 還沒看過。")));
    const why = o ? '<div class="nt-pages">' + o.pages.map(x => '<a class="ph-chip" data-path="' + esc(x.path) + '" data-nt-open="' + esc(x.path) + '">' + esc(x.title) + "</a>").join("") + "</div>" : r ? (r.relevance != null ? "<p>" + KL("{0}。內容是{1}。", esc(T(REL_WORD[r.relevance] || "")), esc(T(SUB_WORD[r.substance] || ""))) + "</p>" : "") + (r.priority != null ? "<p>" + KL("排序 {0} 分，越高越先整理。", r.priority) + "</p>" : "") : "";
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
    w.innerHTML = '<b class="nt-mini"></b>'; w.firstChild.textContent = (q("#view > .note-head h1") || {}).textContent || ""; if (wys) w.append(wys); else w.insertAdjacentHTML("beforeend", '<span class="nt-fill">' + (t && S.locked.has(t.path) ? esT("鎖定中，只能讀") : "") + "</span>");
    end.className = "nt-end"; end.innerHTML = '<span class="nt-lu"></span><button type="button" class="nt-pb" data-nt="prop" aria-haspopup="dialog" aria-expanded="false" hidden>' + T("屬性") + '<i aria-hidden="true">▾</i></button>'; end.append(tl); w.append(end); v.prepend(w);
    const m = tl.querySelector(".save-msg"), more = tl.querySelector(".more"); if (m && more) more.before(m); if (wys) wys.querySelectorAll("button[data-t]").forEach(b => { b.setAttribute("aria-label", b.title); if (ICON[b.dataset.t]) b.innerHTML = ICON[b.dataset.t]; });
    const meta = q("#view > .note-head .meta"); if (meta) { for (const x of meta.children) if (!x.querySelector("a[href], button, .chip.todo")) x.hidden = true; meta.hidden = ![...meta.children].some(x => !x.hidden); }   // the line has the rest
    saved(); mark(); return w;
  }
  function saved() { const m = q(".nt-bar .save-msg"), full = T("修改會自動儲存 · 拖進或貼上檔案會存成附件"); if (!m) return; m.title = full; if (m.textContent === full) m.textContent = T("自動儲存"); m.setAttribute("role", "status"); m.classList.toggle("err", m.textContent.startsWith(T("沒存成："))); }
  const ss0 = window.showSaveMsg; window.showSaveMsg = t => { ss0(t); saved(); };
  const mark = () => { const b = bar(), c = q(".center"); if (b) b.classList.toggle("on", c.scrollTop > 64); };
  q(".center").addEventListener("scroll", mark, { passive: true });
  // ---- one menu at a time, out of the button that opened it
  function place(p, b) { const w = bar(); if (!w || !p) return; const r = b.getBoundingClientRect(), W = w.getBoundingClientRect(), wide = Math.min(p.id === "nx-prop" ? 420 : 320, W.width - 24), x = Math.max(12, Math.min(r.right - W.left - wide, W.width - wide - 12)); p.style.width = wide + "px"; p.style.left = x + "px"; p.style.transformOrigin = Math.round(r.left + r.width / 2 - W.left - x) + "px 0"; }
  function shut() {
    const was = pop; pop = null; document.querySelectorAll(".nt-bar .nt-pop.open").forEach(x => x.classList.remove("open")); document.querySelectorAll(".nt-bar [data-nt]").forEach(x => x.setAttribute("aria-expanded", "false"));
    const t = tab(); if (was === "prop" && t) { const ed = t.propEdit; t.nxProp = t.propEdit = false; if (ed) propCard(); }
  }
  function show(k, b) { const again = pop === k; shut(); if (again) return; pop = k; const t = tab(); if (k === "prop") { t.nxProp = true; if (!q("#nx-prop dl dt")) { propEdit(true); return; } } const p = q(k === "prop" ? "#nx-prop" : "#nt-lu"); if (!p) { pop = null; return; } place(p, b); p.classList.add("open"); b.setAttribute("aria-expanded", "true"); }
  window.propEdit = on => { const t = tab(); if (!t) return; pop = "prop"; t.propEdit = on; t.nxProp = true; propCard(); const k = on && [...document.querySelectorAll("#nx-prop .pp-key")].find(x => !x.value); if (k) k.focus(); };
  document.addEventListener("pointerdown", e => { if (pop && !e.target.closest(".nt-pop, [data-nt], .menu, .modal-back, .quick, .toast, [class*=pp-], .nx-picker")) shut(); }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && pop && !e.isComposing && q("#menu").hidden && q("#modal").hidden) { const b = q('.nt-bar [data-nt="' + pop + '"]'); shut(); if (b) b.focus(); e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener("resize", () => { if (pop) { const b = q('.nt-bar [data-nt="' + pop + '"]'); if (b) place(q(pop === "prop" ? "#nx-prop" : "#nt-lu"), b); } });
  // tools with no room on the line are in ⋯
  NX.hiddenTools = () => [...document.querySelectorAll(".nt-bar .wys-bar button[data-t]")].filter(b => !b.offsetParent);
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-nt]"), o = e.target.closest("[data-nt-open]"), g = e.target.closest("[data-nt-go]"), t = tab(); if (!t) return;
    if (o) { e.preventDefault(); e.stopPropagation(); shut(); openNote(o.dataset.ntOpen, { newTab: e.metaKey || e.ctrlKey }); }
    else if (g) startAgent("ingest", { path: g.dataset.ntGo });
    else if (b) show(b.dataset.nt, b);
  }, true);
})();
