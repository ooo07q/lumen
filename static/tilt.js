/* Knowledge-map tilt: cards lean toward the mouse (springs, one rAF loop, mouse/trackpad only). */
(() => {
  "use strict";
  const PERSP = 700, MAX_CORE = 5, MAX_NB = 10, PAR_CORE = 2, PAR_NB = 3.5;
  const OMEGA = 14, ZETA = 0.53;               // ~14% overshoot, settles in ~0.5s
  const EPS = 0.01;
  const mqFine = matchMedia("(hover: hover) and (pointer: fine)");
  const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
  const mqNarrow = matchMedia("(max-width: 760px)");
  const st = new WeakMap();                    // el -> {p:[rx,ry,tx,ty], v:[...], t:[...]}
  let px = 0, py = 0, inside = false, raf = 0, last = 0;

  const ok = () => mqFine.matches && !mqReduce.matches && !mqNarrow.matches;
  const cards = () => document.querySelectorAll(".k-stage .k-core, .k-stage .k-nb");
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function state(el) {
    let s = st.get(el);
    if (!s) st.set(el, s = { p: [0, 0, 0, 0], v: [0, 0, 0, 0], t: [0, 0, 0, 0] });
    return s;
  }
  function targets() {
    const ring = document.querySelector(".k-stage .k-ring");
    const on = inside && ok() && ring;
    const r = on ? ring.getBoundingClientRect() : null;
    for (const el of cards()) {
      const s = state(el), t = s.t;
      if (!on || !r.width || el.offsetParent !== ring) { t[0] = t[1] = t[2] = t[3] = 0; continue; }
      const core = el.classList.contains("k-core");
      const mx = px - r.left, my = py - r.top, hw = r.width / 2, hh = r.height / 2;
      const dx = clamp((mx - el.offsetLeft) / hw, -1, 1), dy = clamp((my - el.offsetTop) / hh, -1, 1);
      const near = 1 - 0.4 * clamp(Math.hypot(mx - el.offsetLeft, my - el.offsetTop) / (hw * 1.2), 0, 1);
      const max = core ? MAX_CORE : MAX_NB, par = core ? PAR_CORE : PAR_NB;
      t[0] = -dy * max * near;                  // rotateX
      t[1] = dx * max * near;                   // rotateY
      t[2] = clamp((mx - hw) / hw, -1, 1) * par * near;
      t[3] = clamp((my - hh) / hh, -1, 1) * par * near;
    }
  }
  function write(el, s) {
    const p = s.p, flat = Math.abs(p[0]) + Math.abs(p[1]) + Math.abs(p[2]) + Math.abs(p[3]) < 0.02;
    if (flat && !s.t.some(Boolean)) {
      if (el.classList.contains("tilt-on")) { el.classList.remove("tilt-on"); el.style.removeProperty("--tf"); }
      return;
    }
    el.style.setProperty("--tf", "translate(" + p[2].toFixed(2) + "px," + p[3].toFixed(2) + "px) perspective(" + PERSP + "px) rotateX(" + p[0].toFixed(2) + "deg) rotateY(" + p[1].toFixed(2) + "deg)");
    if (el.classList.contains("k-core")) {
      el.style.setProperty("--sx", (-p[1] * 2).toFixed(2));
      el.style.setProperty("--sy", (p[0] * 2).toFixed(2));
      el.style.setProperty("--lx", (50 + p[1] * 8).toFixed(1) + "%");
      el.style.setProperty("--ly", (30 - p[0] * 8).toFixed(1) + "%");
    }
    el.classList.add("tilt-on");
  }
  function frame(now) {
    raf = 0;
    if (document.hidden) { last = 0; return; }
    const dt = Math.min((now - (last || now)) / 1000, 1 / 20); last = now;
    targets();
    let busy = false;
    const k = OMEGA * OMEGA, c = 2 * ZETA * OMEGA;
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (const el of cards()) {
      const s = state(el);
      for (let i = 0; i < 4; i++) {
        let x = s.p[i], v = s.v[i];
        for (let j = 0; j < n; j++) { v += (k * (s.t[i] - x) - c * v) * h; x += v * h; }
        if (Math.abs(x - s.t[i]) < EPS && Math.abs(v) < EPS) { x = s.t[i]; v = 0; } else busy = true;
        s.p[i] = x; s.v[i] = v;
      }
      write(el, s);
    }
    if (busy || (inside && ok())) raf = requestAnimationFrame(frame); else last = 0;
  }
  function wake() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }

  document.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    px = e.clientX; py = e.clientY;
    inside = !!(e.target.closest && e.target.closest(".k-right, .k-stage"));
    wake();
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { inside = false; wake(); });
  addEventListener("blur", () => { inside = false; wake(); });
  document.addEventListener("visibilitychange", () => { last = 0; if (!document.hidden) wake(); });
  // map re-rendered: new cards start flat; wake so they can pick up the pointer
  new MutationObserver(ms => {
    if (!inside) return;
    for (const m of ms) if (m.target.id === "k-stage" || (m.target.classList && m.target.classList.contains("k-stage"))) { wake(); return; }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
