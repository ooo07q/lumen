// Note tabs: the one you drag is under the pointer, the others make room, and let go it settles with the speed it had.
// Closed by hand or by key, a tab leaves and the rest close the gap.
(() => {
  const bar = document.querySelector("#tabbar"), EDGE = 24;
  let D = null, R = null, raf = 0, eat = false, ptr = 0, until = 0, ids = [];
  const rt0 = window.renderTabbar, els = () => [...bar.querySelectorAll(":scope > .tab")];
  document.addEventListener("pointerdown", () => { ptr = performance.now(); }, true);
  document.addEventListener("click", () => { ptr = performance.now(); }, true);
  document.addEventListener("keydown", e => { if (!/^(Shift|Meta|Control|Alt)$/.test(e.key)) ptr = performance.now(); }, true);
  // ---- drawn again: a tab that is still here slides from where it was
  window.renderTabbar = function () {
    if (D && D.on) return;
    if (R) { if (!(S.tabs.length === ids.length && S.tabs.every(t => ids.includes(t)))) { const s = R.s; R = null; done(s, true); } return; }   // a tab opened or closed: the one in the air lands now
    const now = performance.now(), was = new Map(); els().forEach((x, i) => was.set(ids[i], { r: x.getBoundingClientRect(), x }));
    const gone = ids.filter(t => !S.tabs.includes(t)), play = bar.offsetParent && ((gone.length && now - ptr < 1500) || now < until);
    document.querySelectorAll(".tb-bye").forEach(x => { if (!play) x.remove(); });
    rt0(); ids = [...S.tabs]; const list = els(); list.forEach((x, i) => { x.draggable = false; const o = was.get(ids[i]); if (o && o.x.dataset.t && o.x.title === x.title) x.dataset.t = o.x.dataset.t; });   // its icon at once: vis.js puts it there a moment later, and the widths would jump
    if (!play) return;
    const b = bar.getBoundingClientRect();
    if (gone.length && now - ptr < 1500) { until = now + 170; for (const t of gone.slice(0, 1)) { const o = was.get(t); if (!o || !o.r.width || o.r.right < b.left || o.r.left > b.right) continue; const g = o.x; g.removeAttribute("data-i"); g.classList.add("tb-bye"); g.inert = true; g.style.cssText = "left:" + o.r.left + "px;top:" + o.r.top + "px;width:" + o.r.width + "px;height:" + o.r.height + "px;box-sizing:border-box"; document.body.append(g); g.getBoundingClientRect(); g.classList.add("go"); setTimeout(() => g.remove(), 140); } }
    const mv = []; list.forEach((x, i) => { const o = was.get(ids[i]); if (!o) return; const d = o.r.left - x.getBoundingClientRect().left; if (Math.abs(d) > .5) mv.push([x, d]); });
    for (const [x, d] of mv) x.style.transform = "translateX(" + d + "px)";
    if (mv.length) { bar.getBoundingClientRect(); for (const [x] of mv) { x.classList.add("tb-move"); x.style.transform = ""; x.addEventListener("transitionend", e => { if (e.target === x) x.classList.remove("tb-move"); }); } }
  };
  // ---- in hand
  bar.addEventListener("pointerdown", e => {
    if (e.button || D || !e.isPrimary || e.target.closest(".tab-x")) return; let el = e.target.closest(".tab"); if (!el) return;
    let hold = null; if (R) { const s = R, inHand = s.t === S.tabs[+el.dataset.i] || (e.clientX >= s.x && e.clientX <= s.x + s.w); hold = inHand ? { t: s.t, x: s.x, y: s.y } : null; finish(); el = hold ? els()[S.tabs.indexOf(hold.t)] : document.elementFromPoint(e.clientX, e.clientY); el = el && el.closest(".tab"); if (!el) return; }
    const t = S.tabs[+el.dataset.i], r = el.getBoundingClientRect(); D = { id: e.pointerId, t, el, sx: e.clientX, sy: e.clientY, far: 0, gx: e.clientX - (hold ? hold.x : r.left), x: r.left, y: r.top, w: r.width, h: r.height, v: 0, at: [] };
    if (hold) { D.held = true; e.preventDefault(); lift(e); }
  });
  function lift(e) {
    const list = els(), from = S.tabs.indexOf(D.t); if (from < 0 || !list[from]) { D = null; return; }
    Object.assign(D, { on: true, list, from, to: from, el: list[from], L: list.map(x => x.offsetLeft), w0: list.map(x => x.offsetWidth) }); const gap = list.length > 1 ? Math.max(0, D.L[1] - D.L[0] - D.w0[0]) : 0; D.step = D.w + gap;
    const h = document.createElement("div"); h.className = "tb-hand in"; h.style.width = D.w + "px"; h.style.height = D.h + "px"; const c = D.el.cloneNode(true); c.removeAttribute("data-i"); h.append(c); document.body.append(h); D.hand = h;
    D.el.classList.add("tb-gap"); bar.classList.add("tb-sort"); document.body.classList.add("sp-drag"); put(D.x, D.y); h.getBoundingClientRect(); h.classList.remove("in");
    try { bar.setPointerCapture(D.id); } catch (x) {} move(e);
  }
  const put = (x, y) => { D.px = x; D.py = y; D.hand.style.transform = "translate(" + x + "px," + y + "px)"; };
  function move(e) { D.ex = e.clientX; D.ey = e.clientY; D.far = Math.max(D.far, Math.hypot(D.ex - D.sx, D.ey - D.sy)); const n = performance.now(); D.at.push([n, e.clientX, e.clientY]); while (D.at.length > 2 && n - D.at[0][0] > 80) D.at.shift(); if (!raf) raf = requestAnimationFrame(frame); }
  // out of the row: above, below, or sideways past its ends (2026-12-07: going left over the top bar no longer needs a detour up or down).
  // Sideways the tab follows the hand 1:1, no rubber band at the row's ends: that pull-back made a jump when it let go.
  function frame() {
    raf = 0; if (!D || !D.on) return; const b = bar.getBoundingClientRect(), dy = D.ey - D.sy, out = D.ey < b.top - EDGE || D.ey > b.bottom + EDGE || D.ex < b.left - EDGE || D.ex > b.right + EDGE; let x = D.ex - D.gx;
    
    put(x, D.y + (Math.abs(dy) <= EDGE ? dy * .2 : dy - Math.sign(dy) * EDGE * .8));
    if (!out && bar.scrollWidth > bar.clientWidth) { const p = D.ex - b.left, s = p < 32 ? -1 : p > b.width - 32 ? 1 : 0; if (s) { const n = performance.now(), dt = D.sl ? Math.min(.05, (n - D.sl) / 1000) : 0; D.sl = n; D.acc = (D.acc || 0) + s * 480 * dt; const k = Math.trunc(D.acc); D.acc -= k; if (k) bar.scrollLeft += k; if (s < 0 ? bar.scrollLeft > 0 : bar.scrollLeft < bar.scrollWidth - bar.clientWidth - 1) raf = requestAnimationFrame(frame); } else D.sl = 0; }
    const mid = x - b.left + bar.scrollLeft + D.w / 2; let to = D.from; if (!out) { to = 0; D.list.forEach((_, i) => { if (i !== D.from && D.L[i] + D.w0[i] / 2 < mid) to++; }); }
    if (to !== D.to) { D.to = to; D.list.forEach((o, i) => { if (i === D.from) return; const s = to > D.from && i > D.from && i <= to ? -D.step : to < D.from && i < D.from && i >= to ? D.step : 0; o.style.transform = s ? "translateX(" + s + "px)" : ""; }); }
    if (window.NX && NX.drag) { if (out && !D.zone) { D.zone = true; NX.drag.start({ tab: D.t }); } else if (!out && D.zone) { D.zone = false; NX.drag.end(); } if (D.zone) D.hand.classList.toggle("over", !!NX.drag.over({ clientX: D.ex, clientY: D.ey })); else D.hand.classList.remove("over"); }
  }
  addEventListener("pointermove", e => { if (!D || e.pointerId !== D.id) return; if (!D.on) { if (!(e.buttons & 1)) { D = null; return; } if (Math.abs(e.clientX - D.sx) < 4 && Math.abs(e.clientY - D.sy) < 8) return; lift(e); if (!D) return; } e.preventDefault(); move(e); });
  function up(e, cancel) {
    if (!D || (e && e.pointerId !== D.id)) return; if (!D.on) { D = null; return; }
    if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!cancel) frame(); if (raf) { cancelAnimationFrame(raf); raf = 0; }
    eat = true; setTimeout(() => { eat = false; }, 0); try { bar.releasePointerCapture(D.id); } catch (x) {}
    const s = D; document.body.classList.remove("sp-drag");
    if (s.zone) { if (!cancel && NX.drag.over({ clientX: s.ex, clientY: s.ey })) { R = null; D = null; s.to = s.from; done(s); NX.drag.drop({ clientX: s.ex, clientY: s.ey }); return; } NX.drag.end(); }
    if (cancel) s.to = s.from; const a = s.at[0], z = s.at[s.at.length - 1], still = !z || performance.now() - z[0] > 80, vel = k => still || !a || z[0] - a[0] < 4 ? 0 : (z[k] - a[k]) / (z[0] - a[0]) * 1000, v = vel(1), vy = vel(2) * (Math.abs(s.ey - s.sy) <= EDGE ? .2 : 1);
    const b = bar.getBoundingClientRect(), tx = b.left - bar.scrollLeft + (s.to > s.from ? s.L[s.to] + s.w0[s.to] - s.w : s.L[s.to]);
    s.hand.classList.remove("over"); s.hand.classList.add("land"); const slip = !cancel && !s.zone && !s.held && s.to === s.from && s.far <= 24;   // a hand that slips while clicking: it was still a click
    R = { s, t: s.t, hand: s.hand, w: s.w, x: s.px, y: s.py, vx: Math.max(-3000, Math.min(3000, v)), vy: Math.max(-3000, Math.min(3000, vy)), tx, ty: s.y, last: performance.now() }; D = null; if (slip) { const i = S.tabs.indexOf(s.t); if (i >= 0 && i !== S.active) activate(i); }
    if (cancel === "key" || document.hidden) finish(); else { const r = R; requestAnimationFrame(settle); setTimeout(() => { if (R === r) finish(); }, 900); }   // a window put away draws no frames: never left half way
  }
  function settle(now) {       // a spring: 0.35 s, bounce 0.15
    if (!R) return; let dt = Math.min(.032, Math.max(.001, (now - R.last) / 1000)); R.last = now; const k = 322, c = 30.5;
    for (let n = 0; n < 4; n++) { const h = dt / 4; R.vx += (-k * (R.x - R.tx) - c * R.vx) * h; R.x += R.vx * h; R.vy += (-k * (R.y - R.ty) - c * R.vy) * h; R.y += R.vy * h; }
    R.hand.style.transform = "translate(" + R.x + "px," + R.y + "px)";
    if (Math.abs(R.x - R.tx) < .4 && Math.abs(R.y - R.ty) < .4 && Math.abs(R.vx) < 12 && Math.abs(R.vy) < 12) finish(); else requestAnimationFrame(settle);
  }
  function finish() { if (!R) return; const s = R.s; R = null; done(s); }
  function done(s, keep) {
    s.hand.remove(); bar.classList.remove("tb-sort"); const i = S.tabs.indexOf(s.t), cur = tab();
    if (i >= 0 && s.to !== s.from) { S.tabs.splice(i, 1); S.tabs.splice(Math.min(s.to, S.tabs.length), 0, s.t); S.active = S.tabs.indexOf(cur); }
    if (!keep) { until = 0; ptr = 0; } window.renderTabbar();
  }
  addEventListener("pointerup", e => up(e)); addEventListener("pointercancel", e => up(e, true)); addEventListener("blur", () => up(null, "key"));
  addEventListener("keydown", e => { if (e.key === "Escape" && D && D.on) { e.preventDefault(); e.stopImmediatePropagation(); up(null, "esc"); } }, true);
  addEventListener("click", e => { if (eat) { eat = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  bar.addEventListener("wheel", e => { if (D && D.on) e.preventDefault(); }, { passive: false });
})();
