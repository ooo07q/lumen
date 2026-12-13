// split view. The main screen (日記 筆記 附件 知識庫) moves into its own pane, the note tab keeps its own;
// there is still only one Lumen running, so nothing is asked or saved twice and what you were writing stays as it is.
(() => {
  const $ = s => document.querySelector(s), cols = $("#cols"), div = $(".sp-div");
  const ST = Object.assign({ dir: "row", r: .5, note: 2 }, NX.lsGet("split", {}));      // dir: row = left/right; r: the first pane's share; note: which side the tab is on (1 or 2)
  const keep = () => NX.lsSet("split", ST), narrow = () => cols.clientWidth < 720, dir = () => narrow() ? "col" : ST.dir;
  // a narrow window stacks the panes even when left/right was chosen: then the main screen keeps a thin strip and the tab (a note, the conversation) most of the height; that share is kept apart (ST.rn, the main screen's part) so the wide one is not changed (2026-12-08, break-ui)
  const forced = () => narrow() && ST.dir !== "col", HN = .25, gr = () => forced() ? (ST.note === 1 ? 1 - (ST.rn || HN) : ST.rn || HN) : ST.r, sr = v => { if (forced()) ST.rn = ST.note === 1 ? 1 - v : v; else ST.r = v; };
  // each pane's least size. The main screen's (the map) is where its notes still fit beside the card (2026-12-10, the user: the map
  // 440px wide keeps them, km-relate.js SIDE; 上下最多這樣: 170px high under the top bar, the short strip with its lists and 「還有 N 頁」)
  // The 170px are the map's own: with the map below, the capsule stands at the top of its pane (topbar.css nx-cap-low, its padding), so that pane is that much
  // taller (2026-12-12, the user's recording: dragged down to the end, the map had 112px and its card went past the window's bottom)
  const MAPW = 440, MAPH = 170, capIn = () => parseFloat(getComputedStyle($("#home-pane")).paddingTop) || 0, MIN = (d, home) => d === "row" ? (home ? MAPW : 340) : home ? MAPH + capIn() : 170;
  // the room the panes share: the top bar's padding is not theirs (2026-12-10: counted, the line stood ~30px under the pointer in a top/bottom split)
  const pad = d => { const c = getComputedStyle(cols); return d === "row" ? [parseFloat(c.paddingLeft) || 0, parseFloat(c.paddingRight) || 0] : [parseFloat(c.paddingTop) || 0, parseFloat(c.paddingBottom) || 0]; };
  const size = d => (d === "row" ? cols.clientWidth : cols.clientHeight) - pad(d)[0] - pad(d)[1] - 1;
  // in a small window each least size gives way: the tab's to 40% of the room, the map's to 55%, so both always fit
  const least = (d, home, s) => Math.min(MIN(d, home), s * (home ? .55 : .4)) / s;
  const clamp = (r, d) => { const s = size(d), lo = least(d, ST.note !== 1, s), hi = least(d, ST.note === 1, s); return Math.max(lo, Math.min(1 - hi, r)); };
  function lay() {
    const on = NX.split(); btn.setAttribute("aria-pressed", on); div.hidden = !on;
    if (!on) { for (const p of ["grid-template-columns", "grid-template-rows", "--a-note", "--a-home", "--a-div"]) cols.style.removeProperty(p); return; }
    const d = dir(), r = clamp(gr(), d), t = "minmax(0," + r.toFixed(4) + "fr) 1px minmax(0," + (1 - r).toFixed(4) + "fr)", at = i => d === "row" ? "1 / " + i : i + " / 1";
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
    if (!NX.split()) { if (!S.tabs.length) { let p = []; try { p = JSON.parse(localStorage.getItem("nx.recent") || "[]"); } catch (e) {} p = p.find(x => S.tree.raw.some(y => y.path === x) || S.tree.pages.some(y => y.path === x)); if (!p) return toast(T("先打開一篇筆記，再分割畫面。")); await openNote(p, { background: true }); S.active = 0; renderTabbar(); if (tab().note === null) return; }
      if (S.active < 0) S.active = 0; NX.setSplit(true); }
    lay(); NX.sync();
  }
  function only(side) { if (NX.setSplit(false, side)) { lay(); NX.sync(); } }
  const here = d => NX.split() && dir() === d, label = (on, s) => (on ? "✓ " : "　 ") + T(s);
  function items() {
    const a = [{ label: label(here("row"), T("左右分割畫面")), fn: () => split("row") }, { label: label(here("col"), T("上下分割畫面")), fn: () => split("col") }]; if (narrow()) a.shift();
    if (NX.split()) a.push(null, { label: "　 " + T("對調位置"), fn: () => { ST.note = 3 - ST.note; keep(); lay(); } }, { label: "　 " + T("只看主頁面"), fn: () => only("home") }, { label: "　 " + T("只看分頁"), fn: () => only("note") });
    return a;
  }
  NX.splitItems = t => { const go = d => { const i = S.tabs.indexOf(t); if (i >= 0 && i !== S.active) activate(i); split(d); }; return [narrow() ? 0 : { label: T("左右分割畫面"), fn: () => go("row") }, { label: T("上下分割畫面"), fn: () => go("col") }, NX.split() ? { label: T("只看分頁"), fn: () => { const i = S.tabs.indexOf(t); if (i >= 0 && i !== S.active) activate(i); only("note"); } } : 0].filter(Boolean).concat(null); };
  $("#nx-folders").insertAdjacentHTML("beforebegin", '<button type="button" class="nx-ic" id="nx-split" aria-pressed="false" title="' + T("分頁會左右分割視窗。按住 ⌥ 再點擊或是按右鍵，可換成上下分割") + '" aria-label="' + T("分割畫面") + '"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M10 3.5v13"/></svg></button>');
  const btn = $("#nx-split"), menu = () => { const r = btn.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, items(), [r.left, r.bottom], false, btn); };   // its top-left corner right under the button, growing down and right, never over it (the user, 2026-12-12)
  // one press: the note beside the map; pressed again, the half last used stays (NX.lastPane, the half ⌘[ ⌘] move), the other is kept as a tab.
  // ⌥ or a right click: the other ways (the user, 2026-12-12: right click is how Lumen offers more, as on tabs and folders)
  btn.addEventListener("click", e => { if (e.altKey) return menu(); NX.split() ? only(NX.lastPane === "note" ? "note" : "home") : split("row", 2); });
  // a right click, ⌥-click or the context-menu key: always the same menu at the same place, under the button (2026-12-12, the user, round 18:
  // opened where the pointer was, it stood somewhere else each time). Pressed again while it is open, the button only closes it (app.js MENU.src)
  btn.addEventListener("contextmenu", e => { e.preventDefault(); if (MENU.skip === btn) { MENU.skip = null; return; } menu(); });
  NX.splitOn = (d, note) => split(d, note); NX.splitOnly = only;
  // one press is always Lumen left, the tab right; 上下 only when chosen in the ⌥ menu or by dragging a tab to the
  // bottom edge, and it is not carried over to the next press (2026-12-04: a top/bottom split stuck with the tab on top, under the bar)
  // the half last used ("home" | "note"), which 上一頁/下一頁 move (app.js NAV.target). Kept for the window's life, so a reload goes on with
  // the same half; before any press it is the tab's half (2026-12-10 QA: after a reload ⌘[ took a step of the whole window, onto a map step that changed nothing)
  let pane = null; try { pane = sessionStorage.getItem("nx-pane"); } catch (e) {}
  Object.defineProperty(NX, "lastPane", { configurable: true, get: () => pane === "home" ? "home" : "note",
    set: v => { pane = v; try { sessionStorage.setItem("nx-pane", v); } catch (e) {} } });
  document.addEventListener("pointerdown", e => { const p = e.target.closest && e.target.closest(".cols > .center"); if (p) NX.lastPane = p.id === "home-pane" ? "home" : "note"; }, true);
  // a click into a PDF or file frame never reaches the page: the window loses focus to the frame, which is how it shows.
  // A text frame (same origin) passes ⌘[ ⌘] on and keeps its focus. A PDF or a web page's preview keeps the keyboard
  // (arrows, ⌘C work there) and ⌘[ ⌘] do nothing inside it (2026-12-09, the user's choice: no focus handed back)
  const navKey = e => { if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== "[" && e.key !== "]")) return; e.preventDefault(); if (!modalTop()) NAV.step(e.key === "[" ? -1 : 1); };
  // a text frame listens from when it loads, not from the click: after a PDF kept the keyboard, the window gets no blur to go by
  const textKeys = f => { let d = null; try { d = f.contentDocument; } catch (e) {} if (d && d.body && /^text\//.test(d.contentType || "") && !d.__nxKeys) { d.__nxKeys = true; d.addEventListener("keydown", navKey); } };
  document.addEventListener("load", e => { const f = e.target; if (f && f.tagName === "IFRAME" && f.closest(".cols > .center")) textKeys(f); }, true);
  addEventListener("blur", () => setTimeout(() => { const f = document.activeElement, p = f && f.tagName === "IFRAME" && f.closest(".cols > .center"); if (!p) return; NX.lastPane = p.id === "home-pane" ? "home" : "note"; textKeys(f); }, 0));
  // ---- the line between: it is the pointer while held; past the end it gives a little, then comes back
  let D = null, raf = 0;
  div.addEventListener("pointerdown", e => { if (e.button || D) return; const d = dir(); D = { id: e.pointerId, d, off: (d === "row" ? e.clientX : e.clientY) - (d === "row" ? div.getBoundingClientRect().left : div.getBoundingClientRect().top), p: 0 }; D.was = gr(); div.setPointerCapture(e.pointerId); div.dataset.held = ""; document.body.classList.add("sp-drag"); e.preventDefault(); div.focus({ preventScroll: true }); });
  div.addEventListener("pointermove", e => { if (!D || e.pointerId !== D.id) return; const b = cols.getBoundingClientRect(); D.p = (D.d === "row" ? e.clientX - D.off - b.left : e.clientY - D.off - b.top) - pad(D.d)[0]; D.mv = true; if (!raf) raf = requestAnimationFrame(follow); });
  function follow() { raf = 0; if (!D || !D.mv) return; const s = size(D.d), r = clamp(D.p / s, D.d), over = D.p - r * s, give = Math.sign(over) * Math.min(16, Math.abs(over) * .2); if (r !== gr()) { sr(r); lay(); } div.style.transform = give ? (D.d === "row" ? "translateX(" : "translateY(") + give.toFixed(1) + "px)" : ""; }
  const drop = e => { if (!D || (e && e.pointerId !== D.id)) return; if (raf) { cancelAnimationFrame(raf); follow(); } D = null; delete div.dataset.held; div.style.transform = ""; document.body.classList.remove("sp-drag"); keep(); };
  div.addEventListener("pointerup", drop); div.addEventListener("pointercancel", drop); div.addEventListener("lostpointercapture", drop);
  div.addEventListener("dblclick", () => { if (forced()) delete ST.rn; else ST.r = .5; keep(); lay(); });
  div.addEventListener("keydown", e => { const d = dir(), k = d === "row" ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (e.key === "Escape" && D) { sr(D.was); drop(); lay(); } else if (k) { sr(clamp(gr() + k * (e.shiftKey ? .1 : .02), d)); keep(); lay(); } else if (e.key === "Enter") { if (forced()) delete ST.rn; else ST.r = .5; keep(); lay(); } else return; e.preventDefault(); e.stopPropagation(); });
  // ---- drag a tab to an edge (tabs.js hands it over): it lands there, the other one takes the rest. Places are no longer dragged here: their row is gone (one.js, 2026-12-09)
  const zone = document.createElement("div"); zone.className = "sp-zone"; zone.innerHTML = "<i><b></b></i>"; document.body.append(zone); let what = null;
  const top = () => { const c = cols.getBoundingClientRect(); return { l: c.left, t: c.top, r: c.right, b: c.bottom }; };
  const end = () => { what = null; zone.classList.remove("on"); delete zone.dataset.at; };
  addEventListener("blur", end);
  function edge(e) { const b = zone.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height, a = [["left", x], ["right", 1 - x], ["top", y], ["bottom", 1 - y]].filter(p => (p[0] !== "top" || e.clientY >= topFrom(b)) && (!narrow() || /top|bottom/.test(p[0]))).sort((p, q) => p[1] - q[1])[0]; return a && a[1] < .25 ? a[0] : ""; }
  // the top edge is where the tabs are: letting a tab go just under the row (moving it along the row) must not split, so the
  // top zone starts TOP_GAP below the row (2026-12-09: the user wants a tab dragged up to land on top again)
  const TOP_GAP = 48, topFrom = b => { const r = document.getElementById("nx-row"), rb = r ? r.getBoundingClientRect().bottom : b.top; return (rb > b.top && rb < b.top + b.height * .3 ? rb : b.top) + TOP_GAP; };   // 48px below the tab row itself, not below the top of the panes (2026-12-09 QA: it split 25px under the row)
  const open = () => { const b = top(); zone.style.cssText = "left:" + b.l + "px;top:" + b.t + "px;width:" + (b.r - b.l) + "px;height:" + (b.b - b.t) + "px"; delete zone.dataset.at; zone.classList.add("on"); };
  const show = e => { const at = edge(e); if (!at) { delete zone.dataset.at; return ""; } if (zone.dataset.at !== at) { zone.dataset.at = at; const i = zone.firstChild, h = /left|right/.test(at), r = clamp(h ? ST.r : gr(), h ? "row" : "col"), pc = ((/left|top/.test(at) ? r : 1 - r) * 100).toFixed(2); i.style.cssText = h ? "top:6px;bottom:6px;width:calc(" + pc + "% - 9px);" + at + ":6px" : "left:6px;right:6px;height:calc(" + pc + "% - 9px);" + at + ":6px"; i.firstChild.textContent = what.tab.title; } return at; };
  const land = e => { const at = edge(e), w = what; end(); if (!at || !w) return false; const d = /left|right/.test(at) ? "row" : "col", first = /left|top/.test(at), i = S.tabs.indexOf(w.tab); if (i < 0) return false;
    if (NX.split() || !NX.home()) { if (i !== S.active) activate(i); split(d, first ? 1 : 2); } else { S.active = i; renderTabbar(); split(d, first ? 1 : 2).then(() => { if (tab() === w.tab) navRecord(); }); }   // only the map showed: the tab row lights the one that opened, and it is a step like a click on it (2026-12-09 QA)
    return true; };
  NX.drag = { start: w => { what = w; open(); }, over: show, drop: land, end, top };
  // ---- the pages' narrow-window rules, again for a narrow pane
  function panes() { const out = []; for (const sh of document.styleSheets) { let rs; try { rs = sh.cssRules; } catch (e) { continue; } for (const r of rs) if (r instanceof CSSMediaRule) { const m = /^\((max|min)-width:\s*(\d+)px\)$/.exec(r.conditionText.trim()); if (!m) continue;
      for (const x of r.cssRules) if (x.selectorText && !/^(:root|html|body)$/.test(x.selectorText.trim())) { if (m[1] === "max") out.push("@container pane (max-width:" + m[2] + "px){" + x.cssText + "}"); else out.push("@container pane (max-width:" + (m[2] - 1) + "px){" + x.selectorText + "{" + [...x.style].map(p => p + ":revert-layer").join(";") + "}}"); } } }
    return out.filter(x => !/revert-layer/.test(x)).join("\n"); }
  const st = document.createElement("style"); st.textContent = panes(); document.head.append(st);
  NX.lay = lay; NX.splitState = () => Object.assign({ on: NX.split(), as: dir() }, ST); lay();
})();
