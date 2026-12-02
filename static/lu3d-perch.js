/* Where Lumen's character stands: it stays in its own place, and only leaves it for three things: you typing in the ask
   box (it goes to the box's top edge), Jev looking for something (beside the results) and Claude working (beside the
   stop button). The mouse never moves it, and neither does writing on a big page. In a side panel it stays inside that
   panel; left alone it goes back to its own place. It only stands where there is room: never over words or buttons. */
(() => {
  "use strict";
  const FIELD = "textarea, input:not([type]), input[type=text], input[type=search], [contenteditable=true]";
  const SKIP = ".rail, .place-tabs, .proto-picker, .menu, .modal-back, .toast, .topbar, .q-head, .pal-head, .chat-head, #lu-sheet";
  const REST = 12000;
  window.Lu3DPerch = function (stage) {
    const root = () => document.querySelector(".center") || document.body;
    let last = null, mirror = null, lastMove = 0, lastDo = performance.now(), typeAt = 0, askT = 0, deep = null, crowded = false;
    // the text of a <textarea> as lines on the page (a hidden copy with the same type and wrapping), and where the caret is
    function fieldLines(el) {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (!mirror) { mirror = document.createElement("div"); mirror.setAttribute("aria-hidden", "true"); document.body.appendChild(mirror); }
      mirror.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;z-index:-1;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;margin:0;border-style:solid;border-color:transparent";
      for (const k of ["font", "letterSpacing", "lineHeight", "textAlign", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"]) mirror.style[k] = cs[k];
      Object.assign(mirror.style, { left: r.left - el.scrollLeft + "px", top: r.top - el.scrollTop + "px", width: r.width + "px" });
      const at = el.selectionStart ?? el.value.length, a = document.createTextNode(el.value.slice(0, at)), m = document.createElement("span"), b = document.createTextNode(el.value.slice(at));
      m.textContent = "​"; mirror.replaceChildren(a, m, b);
      const caret = m.getBoundingClientRect(), lines = [], g = document.createRange();
      for (const n of [a, b]) if (n.length) { g.selectNodeContents(n); for (const q of g.getClientRects()) if (q.bottom > r.top && q.top < r.bottom && q.width > 1) lines.push(q); }
      mirror.replaceChildren(); return { caret, lines };
    }
    function caretOf(el) {
      if ("value" in el) return el.value.length < 20000 ? fieldLines(el) : { caret: null, lines: [el.getBoundingClientRect()] };
      const s = getSelection(); if (!s.rangeCount || !el.contains(s.anchorNode)) return { caret: null, lines: [] };
      const g = s.getRangeAt(0).cloneRange(); g.collapse(true); let q = g.getClientRects()[0];
      if (!q) { const n = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement; q = n.getBoundingClientRect(); }
      return { caret: q, lines: [] };
    }
    // everything it must not stand on: words, fields, buttons, pictures
    function obstacles(target, field, fl) {
      const out = [], R = root(), vh = innerHeight, vw = innerWidth, add = q => { if (q.width > 1 && q.height > 1 && q.bottom > 0 && q.top < vh && q.right > 0 && q.left < vw) out.push(q); };
      const w = document.createTreeWalker(R, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() && n.parentElement && !n.parentElement.closest("textarea, script, style, .lu") ? 1 : 2 }), g = document.createRange();
      for (let n, i = 0; (n = w.nextNode()) && i < 1500; i++) { const p = n.parentElement.getBoundingClientRect(); if (p.bottom < -200 || p.top > vh + 200) continue; g.selectNodeContents(n); for (const q of g.getClientRects()) add(q); }
      for (const e of R.querySelectorAll("button, input, textarea, select, img, video, canvas, iframe, .k-core, .next, .place-tabs")) {
        if (e.closest(".lu") || e === field) continue; if (e.tagName === "BUTTON" && !e.offsetParent) continue; add(e.getBoundingClientRect()); }
      const own = (field || target).closest(".pal"); for (const e of document.querySelectorAll(".pal")) if (e !== own) add(e.getBoundingClientRect());
      for (const e of document.querySelectorAll(".ask-box")) if (e !== target) add(e.getBoundingClientRect());
      if (field) { if (fl && fl.lines.length) fl.lines.forEach(add); else if (field.tagName === "INPUT") add(field.getBoundingClientRect()); }
      for (const e of document.querySelectorAll(".proto-picker, .menu:not([hidden]), .quick:not([hidden])")) add(e.getBoundingClientRect());
      return out;
    }
    function bounds(el) {   // the part of the page its place scrolls in, below the top bar
      let l = 0, t = 0, r = innerWidth, b = innerHeight; const tb = document.querySelector(".topbar, .top"); if (tb) t = Math.max(t, tb.getBoundingClientRect().bottom);
      const rail = document.querySelector(".rail"); if (rail) { const q = rail.getBoundingClientRect(); if (q.height > innerHeight / 2) l = Math.max(l, q.right); }
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(o.overflowY + o.overflowX)) { const q = p.getBoundingClientRect(); t = Math.max(t, q.top - (p.scrollTop > 1 ? 0 : 14)); b = Math.min(b, q.bottom); l = Math.max(l, q.left); r = Math.min(r, q.right); } }
      return { l, t, r, b };
    }
    const area = (a, o) => { let s = 0; for (const q of o) { const w = Math.min(a.r, q.right) - Math.max(a.l, q.left), h = Math.min(a.b, q.bottom) - Math.max(a.t, q.top); if (w > 0 && h > 0) s += w * h; } return s; };
    function choose(el, T, kind, field, fl, P) {
      const B = stage.body(); if (!B) return null;
      const w = B.w, h = B.h, box = el.getBoundingClientRect(), C = [], put = (x, feet, cost) => C.push({ x, y: feet - h, cost });
      {
        const cx = kind === "caret" ? T.left : (T.left + T.right) / 2, lo = box.left + 4, hi = Math.max(lo, box.right - w - 4);
        const at = x => Math.max(lo, Math.min(hi, x));
        put(at(cx - w * .5), box.top + 2, kind === "caret" ? 0 : .04); put(at(box.right - w - 8), box.top + 2, kind === "caret" ? .05 : 0); put(at(box.left + 8), box.top + 2, .08);
        for (const f of [.2, .4, .6, .8]) put(at(box.left + box.width * f - w / 2), box.top + 2, .1);
        put(box.right + 6, box.bottom + 2, .06); put(box.left - w - 6, box.bottom + 2, .08);
        put(box.right + 6, box.top + h * .7, .1); put(box.left - w - 6, box.top + h * .7, .12);
        put(at(box.right - w - 8), box.bottom + h + 4, .14); put(at(box.left + 8), box.bottom + h + 4, .16);
        put(box.right + w * .7, box.bottom, .2); put(box.left - w * 1.7, box.bottom, .2); put(at(cx - w / 2), box.bottom + h + 4, .16);
        if (kind === "caret" && box.height > h) put(box.right - w - 4, box.bottom - 4, .2);
      }
      const O = obstacles(el, field, fl), V = bounds(el), now = stage.pos(); let best = null;
      for (const c of C) {
        const a = { l: c.x + w * .03, r: c.x + w * .97, t: c.y + h * .04, b: c.y + h - 5 };
        if (a.l < V.l || a.r > V.r || a.t < V.t || a.b > V.b - 4) continue;
        if (P && (c.x < P.left || c.x + w > P.right || c.y < P.top || c.y + h > P.bottom)) continue;   // its place is in a panel: stay fully in it
        const cover = area(a, O) / ((a.r - a.l) * (a.b - a.t)); if (cover > .012) continue;
        const s = c.cost + cover * 3 + Math.min(.12, Math.hypot(c.x - now.x, c.y - now.y) / 6000);
        if (!best || s < best.s) best = { x: c.x, y: c.y, s };
      }
      return best && { dx: best.x - box.left, dy: best.y - box.top, x: best.x, y: best.y };
    }
    // is it standing on words or buttons now? (moved: where it is on its way to)
    function covering(moved) {
      const B = stage.body(), el = last; if (!B || !el || !el.isConnected) return false;
      const p = moved ? stage.goal() : stage.pos(); if (!p || !moved && stage.moving) return false;
      const field = el.matches(FIELD) ? el : null, a = { l: p.x + B.w * .03, r: p.x + B.w * .97, t: p.y + B.h * .04, b: p.y + B.h - 5 };
      return area(a, obstacles(field ? el.closest(".ask-box, .ai-box, form") || el : el, field, field && caretOf(field))) / ((a.r - a.l) * (a.b - a.t)) > .03;
    }
    function go(el, opts) {
      if (!el || !el.isConnected || !stage.slot || stage.busy || el.closest(SKIP) || !root().contains(el)) return false;
      if (document.querySelector(".modal-back:not([hidden]), .menu:not([hidden])")) return false;
      const field = el.matches(FIELD) ? el : null; let T = el.getBoundingClientRect(), kind = "thing", fl = null, host = el;
      if (field) { if (T.height > 190) return false; fl = caretOf(field); kind = "caret"; if (fl.caret) T = fl.caret; host = el.closest(".ask-box, .ai-box, form") || el; }   // a big page you write on never moves it
      const pal = stage.slot.closest(".pal"), p = choose(host, T, kind, field, fl, pal && pal.getBoundingClientRect()); if (!p) return false;
      const n = stage.pos(); if (Math.hypot(p.x - n.x, p.y - n.y) < 26) { stage.keep(); return true; }
      last = el; lastMove = performance.now(); stage.goTo(host, p.dx, p.dy); return true;
    }
    // wait a beat, so it answers to what you settle on instead of running after every move
    function soon(el, ms, wait) { clearTimeout(askT); const f = () => { const left = (wait || 700) - (performance.now() - lastMove); if (left > 0 || stage.busy) askT = setTimeout(f, Math.max(left, 200)); else go(el); }; askT = setTimeout(f, ms); }
    const did = () => lastDo = performance.now();
    const typed = e => { const f = e.target.closest && e.target.closest(FIELD); if (!f || !root().contains(f)) return; did(); typeAt = performance.now(); soon(f, 320, 900); };
    document.addEventListener("input", typed, true);   // real typing only: not autofocus, not a click
    document.addEventListener("keyup", e => { if (/^(Arrow|Enter|Home|End|Page)/.test(e.key)) typed(e); }, true);
    document.addEventListener("scroll", did, { passive: true, capture: true });
    const seen = q => [...document.querySelectorAll(q)].find(x => { const r = x.getBoundingClientRect(); return r.width && r.top > 40 && r.bottom < innerHeight; });
    setInterval(() => { if (document.hidden || !stage.slot || stage.busy || !stage.away) return;
      if (deep && last && !last.isConnected && seen("[data-ag-stop], [data-stop]")) return;
      if (covering() && !(last && last.isConnected && go(last) && !covering(true))) { crowded = true; stage.home(); return; }   // words came in where it stands: home, until something else happens
      if (!stage.anchored() || performance.now() - lastDo > REST) stage.home(); }, 400);
    return { go, home: () => stage.home(),
      recheck() { if (stage.away && !(last && go(last))) stage.home(); },   // another character, another size: does it still fit here?
      state(s) {
        crowded = false;
        if (s !== "deep") deep = null;
        if (s === "sleepy") { clearTimeout(askT); stage.home(); }
        else if (s === "deep") {   // beside the stop button for as long as Claude works; the button is often drawn again
          const stay = () => {
            if (deep !== stay) return;
            const b = seen("[data-ag-stop], [data-stop]");
            if (b && !stage.busy && !crowded && !b.closest("#ph-chat")) {   // in a conversation it stays in its place: the answer grows where the stop button is
              if (stage.away && last === b) did();
              else if (stage.away && last && !last.isConnected && stage.rehost(b)) { last = b; did(); }
              else if (go(b)) did();
            }
            setTimeout(stay, 200);
          };
          deep = stay; stay();
        } else if (s === "think") { const x = seen(".q-wait, #q-t2, #pal-t2, #a-jev"); if (x && performance.now() - typeAt > 1500) { did(); soon(x, 250, 600); } }
      } };
  };
})();
