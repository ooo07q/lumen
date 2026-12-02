// split view. The main screen (日記 筆記 附件 知識庫) moves into its own pane, the note tab keeps its own;
// there is still only one Lumen running, so nothing is asked or saved twice and what you were writing stays as it is.
(() => {
  const $ = s => document.querySelector(s), cols = $("#cols"), div = $(".sp-div"), PN = { journal: T("日記"), raw: T("筆記"), assets: T("附件"), wiki: "Lumen AI" };
  const ST = Object.assign({ dir: "row", r: .5, note: 2 }, NX.lsGet("split", {}));      // dir: row = left/right; r: the first pane's share; note: which side the tab is on (1 or 2)
  const keep = () => NX.lsSet("split", ST), narrow = () => cols.clientWidth < 720, dir = () => narrow() ? "col" : ST.dir;
  const MIN = d => d === "row" ? 340 : 170, size = d => (d === "row" ? cols.clientWidth : cols.clientHeight) - 1;
  const clamp = (r, d) => { const s = size(d), m = Math.min(MIN(d), s * .4) / s; return Math.max(m, Math.min(1 - m, r)); };
  function lay() {
    const on = NX.split(); btn.setAttribute("aria-pressed", on); div.hidden = !on;
    if (!on) { for (const p of ["grid-template-columns", "grid-template-rows", "--a-note", "--a-home", "--a-div"]) cols.style.removeProperty(p); return; }
    const d = dir(), r = clamp(ST.r, d), t = "minmax(0," + r.toFixed(4) + "fr) 1px minmax(0," + (1 - r).toFixed(4) + "fr)", at = i => d === "row" ? "1 / " + i : i + " / 1";
    cols.style.setProperty("grid-template-columns", d === "row" ? t : "minmax(0,1fr)", "important"); cols.style.setProperty("grid-template-rows", d === "row" ? "minmax(0,1fr)" : t, "important");
    cols.style.setProperty("--a-note", at(ST.note === 1 ? 1 : 3)); cols.style.setProperty("--a-home", at(ST.note === 1 ? 3 : 1)); cols.style.setProperty("--a-div", at(2));
    div.setAttribute("aria-orientation", d === "row" ? "vertical" : "horizontal"); div.setAttribute("aria-valuenow", Math.round(r * 100));
  }
  const al = applyLayout; window.applyLayout = function () { al.apply(this, arguments); lay(); };
  addEventListener("resize", () => NX.split() && lay());
  new MutationObserver(lay).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  // ---- on, off, the other way
  async function split(d, note) {
    if (d) ST.dir = d; if (note) ST.note = note; keep();
    if (!NX.split()) { if (!S.tabs.length) { let p = []; try { p = JSON.parse(localStorage.getItem("nx.recent") || "[]"); } catch (e) {} p = p.find(x => S.tree.raw.some(y => y.path === x) || S.tree.pages.some(y => y.path === x)); if (!p) return toast(T("先打開一篇，再分屏。"), true); await openNote(p, { background: true }); S.active = 0; renderTabbar(); if (tab().note === null) return; }
      if (S.active < 0) S.active = 0; NX.setSplit(true); }
    lay(); NX.sync();
  }
  function only(side) { if (NX.setSplit(false, side)) { lay(); NX.sync(); } }
  const here = d => NX.split() && dir() === d, label = (on, s) => (on ? "✓ " : "　 ") + T(s);
  function items() {
    const a = [{ label: label(here("row"), T("左右分屏")), fn: () => split("row") }, { label: label(here("col"), T("上下分屏")), fn: () => split("col") }]; if (narrow()) a.shift();
    if (NX.split()) a.push(null, { label: "　 " + T("對調位置"), fn: () => { ST.note = 3 - ST.note; keep(); lay(); } }, { label: "　 " + T("只看主頁面"), fn: () => only("home") }, { label: "　 " + T("只看分頁"), fn: () => only("note") });
    return a;
  }
  NX.splitItems = t => { const go = d => { const i = S.tabs.indexOf(t); if (i >= 0 && i !== S.active) activate(i); split(d); }; return [narrow() ? 0 : { label: T("左右分屏"), fn: () => go("row") }, { label: T("上下分屏"), fn: () => go("col") }, NX.split() ? { label: T("只看分頁"), fn: () => { const i = S.tabs.indexOf(t); if (i >= 0 && i !== S.active) activate(i); only("note"); } } : 0].filter(Boolean).concat(null); };
  $("#nx-folders").insertAdjacentHTML("beforebegin", '<button type="button" class="nx-ic" id="nx-split" aria-pressed="false" aria-haspopup="menu" title="' + T("分屏（⌥⌘\\）") + '" aria-label="' + T("分屏") + '"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M10 3.5v13"/></svg></button>');
  const btn = $("#nx-split"); btn.addEventListener("click", e => { const r = btn.getBoundingClientRect(); showMenu(null, r.bottom + 6, items(), [r.right, r.bottom], false, btn); });
  document.addEventListener("keydown", e => { if (!(e.metaKey || e.ctrlKey) || !e.altKey || e.code !== "Backslash") return; e.preventDefault(); e.stopPropagation(); pressKey(btn); NX.split() ? only(NX.lastPane === "home" ? "home" : "note") : split(); }, true);
  document.addEventListener("pointerdown", e => { const p = e.target.closest && e.target.closest(".cols > .center"); if (p) NX.lastPane = p.id === "home-pane" ? "home" : "note"; }, true);
  // ---- the line between: it is the pointer while held; past the end it gives a little, then comes back
  let D = null, raf = 0;
  div.addEventListener("pointerdown", e => { if (e.button || D) return; const d = dir(); D = { id: e.pointerId, d, off: (d === "row" ? e.clientX : e.clientY) - (d === "row" ? div.getBoundingClientRect().left : div.getBoundingClientRect().top), p: 0 }; D.was = ST.r; div.setPointerCapture(e.pointerId); div.dataset.held = ""; document.body.classList.add("sp-drag"); e.preventDefault(); div.focus({ preventScroll: true }); });
  div.addEventListener("pointermove", e => { if (!D || e.pointerId !== D.id) return; const b = cols.getBoundingClientRect(); D.p = D.d === "row" ? e.clientX - D.off - b.left : e.clientY - D.off - b.top; D.mv = true; if (!raf) raf = requestAnimationFrame(follow); });
  function follow() { raf = 0; if (!D || !D.mv) return; const s = size(D.d), r = clamp(D.p / s, D.d), over = D.p - r * s, give = Math.sign(over) * Math.min(16, Math.abs(over) * .2); if (r !== ST.r) { ST.r = r; lay(); } div.style.transform = give ? (D.d === "row" ? "translateX(" : "translateY(") + give.toFixed(1) + "px)" : ""; }
  const drop = e => { if (!D || (e && e.pointerId !== D.id)) return; if (raf) { cancelAnimationFrame(raf); follow(); } D = null; delete div.dataset.held; div.style.transform = ""; document.body.classList.remove("sp-drag"); keep(); };
  div.addEventListener("pointerup", drop); div.addEventListener("pointercancel", drop); div.addEventListener("lostpointercapture", drop);
  div.addEventListener("dblclick", () => { ST.r = .5; keep(); lay(); });
  div.addEventListener("keydown", e => { const d = dir(), k = d === "row" ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (e.key === "Escape" && D) { ST.r = D.was; drop(); lay(); } else if (k) { ST.r = clamp(ST.r + k * (e.shiftKey ? .1 : .02), d); keep(); lay(); } else if (e.key === "Enter") { ST.r = .5; keep(); lay(); } else return; e.preventDefault(); e.stopPropagation(); });
  // ---- drag a tab, or the name of a main screen, to an edge: it lands there, the other one takes the rest
  const zone = document.createElement("div"); zone.className = "sp-zone"; zone.innerHTML = "<i><b></b></i>"; document.body.append(zone); let what = null;
  const top = () => { const c = cols.getBoundingClientRect(); return { l: c.left, t: c.top, r: c.right, b: c.bottom }; };
  document.addEventListener("dragstart", e => { const t = e.target.closest && e.target.closest("#tabbar .tab, [data-nx-tab]"); if (!t || !(S.tabs.length)) return;
    what = t.dataset.nxTab ? { place: t.dataset.nxTab } : { tab: S.tabs[+t.dataset.i] }; setTimeout(() => { if (what) open(); }, 0); });
  const end = () => { what = null; zone.classList.remove("on"); delete zone.dataset.at; };
  document.addEventListener("dragend", end); addEventListener("blur", end);
  function edge(e) { const b = zone.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height, a = [["left", x], ["right", 1 - x], ["top", y], ["bottom", 1 - y]].filter(p => !narrow() || /top|bottom/.test(p[0])).sort((p, q) => p[1] - q[1])[0]; return a[1] < .34 ? a[0] : ""; }
  const open = () => { const b = top(); zone.style.cssText = "left:" + b.l + "px;top:" + b.t + "px;width:" + (b.r - b.l) + "px;height:" + (b.b - b.t) + "px"; delete zone.dataset.at; zone.classList.add("on"); };
  const show = e => { const at = edge(e); if (!at) { delete zone.dataset.at; return ""; } if (zone.dataset.at !== at) { zone.dataset.at = at; const i = zone.firstChild, h = /left|right/.test(at), r = clamp(ST.r, h ? "row" : "col"), pc = ((/left|top/.test(at) ? r : 1 - r) * 100).toFixed(2); i.style.cssText = h ? "top:6px;bottom:6px;width:calc(" + pc + "% - 9px);" + at + ":6px" : "left:6px;right:6px;height:calc(" + pc + "% - 9px);" + at + ":6px"; i.firstChild.textContent = what.place ? T(PN[what.place]) : what.tab.title; } return at; };
  const land = e => { const at = edge(e), w = what; end(); if (!at || !w) return false; const d = /left|right/.test(at) ? "row" : "col", first = /left|top/.test(at);
    if (w.tab) { const i = S.tabs.indexOf(w.tab); if (i < 0) return; if (NX.split() || !NX.home()) { if (i !== S.active) activate(i); } else S.active = i; split(d, first ? 1 : 2); }
    else { if (NX.home()) NX.go(w.place); ST.note = first ? 2 : 1; if (!NX.split() && !NX.home()) { ST.dir = d; keep(); NX.lsSet("tab2", { journal: "journal", raw: "notes", assets: "assets" }[w.place] || NX.lsGet("tab2", "notes")); split(d).then(() => NX.go(w.place)); } else split(d); }
    return true; };
  zone.addEventListener("dragover", e => { if (what && show(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } });
  zone.addEventListener("dragleave", () => delete zone.dataset.at);
  zone.addEventListener("drop", e => { e.preventDefault(); land(e); });
  NX.drag = { start: w => { what = w; open(); }, over: show, drop: land, end, top };
  // ---- the pages' narrow-window rules, again for a narrow pane
  function panes() { const out = []; for (const sh of document.styleSheets) { let rs; try { rs = sh.cssRules; } catch (e) { continue; } for (const r of rs) if (r instanceof CSSMediaRule) { const m = /^\((max|min)-width:\s*(\d+)px\)$/.exec(r.conditionText.trim()); if (!m) continue;
      for (const x of r.cssRules) if (x.selectorText && !/^(:root|html|body)$/.test(x.selectorText.trim())) { if (m[1] === "max") out.push("@container pane (max-width:" + m[2] + "px){" + x.cssText + "}"); else out.push("@container pane (max-width:" + (m[2] - 1) + "px){" + x.selectorText + "{" + [...x.style].map(p => p + ":revert-layer").join(";") + "}}"); } } }
    return out.filter(x => !/revert-layer/.test(x)).join("\n"); }
  const st = document.createElement("style"); st.textContent = panes(); document.head.append(st);
  NX.lay = lay; NX.splitState = () => Object.assign({ on: NX.split(), as: dir() }, ST); lay();
})();
