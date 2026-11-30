// The top of a note: where it comes from in one line, then what Lumen knows about it with the one next step, then the tools.
(() => {
  const q = s => document.querySelector(s), open = new WeakMap();                       // per tab: is the reason / the list of pages showing
  const SAY = { "ingest": "還沒整理進 Lumen AI，Jev 建議整理。", "continue a work": "還沒整理進 Lumen AI，同一本書已經開始整理。", "check": "還沒整理進 Lumen AI，Jev 不確定值不值得。",
    "duplicate?": "還沒整理進 Lumen AI，Jev 覺得可能和別篇重複。", "reconvert": "這篇轉檔不完整，要重新轉。", "skip (no content)": "Jev 在這篇找不到內容。" };
  // ---- what the note is and where it comes from, after 你的筆記
  window.propCard = function () {
    const h0 = q("#nx-prop"); if (h0) h0.remove(); NX.pc0(); const c = q("#panel > .prop-card"), head = q("#view > .note-head"), meta = head && head.querySelector(".meta"), t = tab();
    if (head) head.querySelectorAll(".nt-p").forEach(x => x.remove());
    if (!c || !meta || !t) return;
    const dt = [...c.querySelectorAll("dl dt")], val = k => { const d = dt.find(x => x.textContent === T(k)); return d && d.nextElementSibling; }, add = (html, label) => { const s = document.createElement("span"); s.className = "mc nt-p"; if (label) s.title = T(label); s.innerHTML = html; meta.append(s); };
    const book = val("書"), where = [...meta.children].find(x => !x.classList.contains("nt-p") && x.textContent.trim() === (t.path || "").split("/").slice(1, -1).join(" / "));
    if (where) where.hidden = !!(book && book.textContent.trim() === (t.path || "").split("/").slice(-2, -1)[0]);   // the folder is the book: say it once, as the link
    for (const k of ["作者", "書", "頁碼", "PDF", "發布日期", "標籤"]) if (val(k)) add(val(k).innerHTML, k);
    const on = !!(t.propEdit || t.nxProp); add('<button type="button" class="nt-more" data-nt="prop" aria-expanded="' + on + '">' + (dt.length || t.propEdit ? T("屬性") + '<i aria-hidden="true">▾</i>' : T("加屬性")) + "</button>");
    const h = document.createElement("div"); h.id = "nx-prop"; h.className = on ? "open" : ""; h.append(c); head.after(h);
    if (q("#nt-lu")) q("#nt-lu").after(h);
  };
  // ---- what Lumen knows about it
  NX.noteHead = function () {
    const head = q("#view > .note-head"), t = tab(), p = panelData; let d = q("#nt-lu"); if (!head || !t) { if (d) d.remove(); tools(); return; }
    const org = q('#panel .psec[data-sec="organized"]');
    if (!(p && t.path === p.path && org && org.textContent.trim())) { if (d) d.remove(); tools(); return; }
    if (!d) { d = document.createElement("div"); d.id = "nt-lu"; d.setAttribute("role", "status"); }
    const r = p.triage, o = p.organized, n = o ? o.pages.length : 0, on = !!open.get(t), b = (o ? n : r && (r.relevance != null || r.priority != null)) ? '<button type="button" class="nt-more" data-nt="why" aria-expanded="' + on + '">' + (o ? KL("看這 {0} 頁", n) : T("為什麼？")) + '<i aria-hidden="true">▾</i></button>' : "";
    const say = o ? T("已整理進 Lumen AI：") + '<a class="prop-link" data-nt-open="' + esc(o.source.path) + '">' + esc(o.source.title) + "</a>" + (n ? KL("，寫進 {0} 頁。", n) : T("。")) : esc(T((r && SAY[r.decision]) || (r ? "還沒整理進 Lumen AI。" : "還沒整理進 Lumen AI，Jev 還沒看過。")));
    const why = o ? '<div class="nt-pages">' + o.pages.map(x => '<a class="ph-chip" data-path="' + esc(x.path) + '" data-nt-open="' + esc(x.path) + '">' + esc(x.title) + "</a>").join("") + "</div>" : r ? (r.relevance != null ? "<p>" + KL("{0}。內容是{1}。", esc(T(REL_WORD[r.relevance] || "")), esc(T(SUB_WORD[r.substance] || ""))) + "</p>" : "") + (r.priority != null ? "<p>" + KL("排序 {0} 分，越高越先整理。", r.priority) + "</p>" : "") : "";
    const go = !o && !S.tree.read_only && org.querySelector("[data-ingest-note]");
    d.innerHTML = '<div class="nt-row"><p class="nt-say">' + say + "</p>" + b + (go ? '<button type="button" data-nt-go="' + esc(p.path) + '">' + go.innerHTML + "</button>" : "") + '</div><div class="nt-why"' + (on ? "" : " hidden") + ">" + why + "</div>";
    if (d.previousElementSibling !== head) head.after(d); if (q("#nx-prop")) d.after(q("#nx-prop")); tools();
  };
  // ---- one bar: the tools, whether it is saved, and ⋯
  const I = (d, w) => '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="' + (w || 1.5) + '" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
  const ICON = { ul: I('<path d="M8 5.5h8M8 10h8M8 14.5h8"/><path d="M4 5.5h.01M4 10h.01M4 14.5h.01" stroke-width="2.4"/>'), dash: I('<path d="M3.5 5.5h2M3.5 10h2M3.5 14.5h2M8.5 5.5H16M8.5 10H16M8.5 14.5H16"/>'), ol: I('<path d="M8.5 5.5H16M8.5 10H16M8.5 14.5H16M3.6 4.4l1.2-.6v4M3.4 12.6c.3-.9 2-.8 1.9.3-.1.8-1.4 1.2-1.9 2.4h2"/>'), check: I('<circle cx="10" cy="10" r="6.2"/><path d="M7.4 10.2l1.8 1.8 3.5-3.8"/>'),
    table: I('<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8.2h14M8.4 8.2V16M12.8 8.2V16"/>'), attach: I('<path d="M15.5 9.5l-5.8 5.8a3.3 3.3 0 0 1-4.7-4.7l6.4-6.4a2.2 2.2 0 0 1 3.1 3.1l-6.3 6.3a1.1 1.1 0 0 1-1.6-1.6l5.6-5.6"/>'), outdent: I('<path d="M4 4.5h12M9.5 8.2H16M9.5 11.8H16M4 15.5h12M6.4 7.8L4 10l2.4 2.2"/>'), indent: I('<path d="M4 4.5h12M9.5 8.2H16M9.5 11.8H16M4 15.5h12M4 7.8L6.4 10 4 12.2"/>') };
  function tools() {
    const bar = q("#view > .wys-bar"), tl = q("#view > .note-tools"); if (!bar) return;
    const w = document.createElement("div"); w.className = "nt-bar"; bar.before(w); w.append(bar); if (tl) w.append(tl);
    bar.querySelectorAll("button[data-t]").forEach(b => { b.setAttribute("aria-label", b.title); if (ICON[b.dataset.t]) b.innerHTML = ICON[b.dataset.t]; });
    const m = w.querySelector(".save-msg"), full = T("修改會自動儲存 · 拖進或貼上檔案會存成附件"); if (m) { m.title = full; if (m.textContent === full) m.textContent = T("自動儲存"); m.setAttribute("role", "status"); }
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-nt]"), o = e.target.closest("[data-nt-open]"), g = e.target.closest("[data-nt-go]"), t = tab(); if (!t) return;
    if (o) { e.preventDefault(); e.stopPropagation(); openNote(o.dataset.ntOpen, { newTab: e.metaKey || e.ctrlKey }); }
    else if (g) startAgent("ingest", { path: g.dataset.ntGo });
    else if (b && b.dataset.nt === "why") { const d = q("#nt-lu .nt-why"), on = d.hidden; d.hidden = !on; open.set(t, on); b.setAttribute("aria-expanded", on); NX.underline(); }
    else if (b) { if (!b.querySelector("i")) { propEdit(true); return; } t.nxProp = !q("#nx-prop").classList.contains("open"); q("#nx-prop").classList.toggle("open", t.nxProp); b.setAttribute("aria-expanded", t.nxProp); NX.underline(); }
  }, true);
})();
