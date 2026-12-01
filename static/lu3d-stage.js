/* Lumen's 3D character on a page: one character at a time, each in its own frame (lu3d.html). Changing character or
   place turns the old one into light, which flies over and gathers into the new one.
   Lu3D.create({scale}) → stage; stage.show(model, slot, state) … */
(() => {
  "use strict";
  const N = 620, MS = 1150, KEEP = 3;                          // points of light, length of a change, frames kept ready
  const glow = document.createElement("canvas"); glow.width = glow.height = 64;
  { const g = glow.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,248,224,1)"); r.addColorStop(.16, "rgba(255,226,160,.85)"); r.addColorStop(.45, "rgba(240,176,84,.22)"); r.addColorStop(1, "rgba(240,160,60,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  function create(opt) {
    opt = Object.assign({ scale: 1.7, z: 4 }, opt);
    const layer = document.createElement("div"); layer.className = "lu3d-layer"; layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:" + opt.z; document.body.appendChild(layer);
    const cv = document.createElement("canvas"); cv.style.cssText = "position:absolute;display:none"; layer.appendChild(cv); const cx = cv.getContext("2d");
    const pool = new Map();                                     // model → { frame, ready, used, api() }
    let lastT = 0, hiddenAt = 0, cur = null, want = null, tr = null, state = "idle", raf = 0, alive = false;
    const api = c => { try { return c && c.ready && c.frame.contentWindow.lu3d; } catch (e) { return null; } };
    function load(model) {
      let c = pool.get(model); if (c) { c.used = performance.now(); return c; }
      const frame = document.createElement("iframe"); frame.tabIndex = -1; frame.title = "";
      frame.style.cssText = "position:absolute;border:0;background:transparent;color-scheme:normal;opacity:0;width:130px;height:130px;left:-400px;top:0";
      c = { model, frame, ready: false, used: performance.now(), at: null, waiting: [] }; pool.set(model, c);
      frame.src = "lu3d.html?embed=1&bare=1&m=" + model + (opt.still ? "&still=1" : ""); layer.insertBefore(frame, cv);
      const t0 = performance.now();
      (function wait() { if (!frame.isConnected) return; let w = null; try { w = frame.contentWindow; } catch (e) {}
        if (w && w.ready && w.lu3d) { c.ready = true; c.ms = Math.round(performance.now() - t0); c.waiting.splice(0).forEach(f => f()); return; }
        if (performance.now() - t0 > 8000) { frame.remove(); pool.delete(model); if (opt.failed) opt.failed(model); return; }
        setTimeout(wait, 40); })();
      return c;
    }
    const whenReady = (c, f) => c.ready ? f() : c.waiting.push(f);
    function evict() { const extra = [...pool.values()].filter(c => c !== cur && (!tr || (c !== tr.a && c !== tr.b)) && (!want || c.model !== want.model)).sort((a, b) => a.used - b.used);
      while (pool.size > KEEP && extra.length) { const c = extra.shift(); c.frame.remove(); pool.delete(c.model); } }
    // where a character goes: centred on its slot, a bit larger (the halo reaches out); cut where the page scrolls it away (away from its place: only top and bottom, never sideways)
    function rectOf(slot) { const r = slot.getBoundingClientRect(), s = Math.max(r.width, r.height) * opt.scale * 1.3; return { x: r.left + r.width / 2 - s / 2, y: r.top + r.height / 2 - s / 2, s }; }
    function clips(slot) { const out = []; for (let p = slot.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)) out.push(p); return out; }
    function place(c, slot) {
      if (!slot || !slot.isConnected) return false;
      if (c.slot !== slot) { c.slot = slot; c.clips = clips(slot); }
      const r = rectOf(slot); if (!r.s) return false;
      let cl = c.clips, side = true;                             // side: cut by the box's left and right edge too
      if (c === cur) {                                          // away from its own place, or on the way
        if (perch && (!perch.el.isConnected || !api(c))) { const n = c.at; perch = null; if (n) { off.x = n.x - r.x; off.y = n.y - r.y; start0(); } }
        if (perch) { const q = perch.el.getBoundingClientRect(), b = box(c); r.x = q.left + perch.dx - b.l * r.s; r.y = q.top + perch.dy - b.t * r.s; cl = perch.clips; side = false; }
        if (off.x || off.y) { const f = clamp(Math.hypot(off.x, off.y) / (off.d || 1), 0, 1), lift = Math.min(54, off.d * .2) * 4 * f * (1 - f); r.x += off.x; r.y += off.y - lift; cl = []; }
      }
      const st = c.frame.style, k = [r.x, r.y, r.s].map(v => Math.round(v * 2) / 2).join();
      let l = 0, t = 0, R = innerWidth, b = innerHeight; for (const p of cl) { const q = p.getBoundingClientRect(); t = Math.max(t, p.scrollTop > 1 ? q.top : q.top - 60); b = Math.min(b, q.bottom); l = Math.max(l, q.left - 14); R = Math.min(R, q.right); }
      const cut = [Math.max(0, t - r.y), side ? Math.max(0, r.x + r.s - R) : 0, Math.max(0, r.y + r.s - b), side ? Math.max(0, l - r.x) : 0].map(v => Math.round(Math.min(v, r.s)));
      const ck = cut.join();
      if (c.k !== k) { c.k = k; st.left = st.top = "0"; st.transform = "translate3d(" + r.x + "px," + r.y + "px,0)"; if (c.s !== r.s) { c.s = r.s; st.width = st.height = r.s + "px"; } }
      if (c.ck !== ck) { c.ck = ck; st.clipPath = ck === "0,0,0,0" ? "" : "inset(" + cut.map(v => v + "px").join(" ") + ")"; }
      c.at = r; return true;
    }
    // a spring carries what is left of the way to the new place, so turning round mid-way keeps its speed
    let perch = null; const off = { x: 0, y: 0, vx: 0, vy: 0, d: 0 };
    const start0 = () => { off.d = Math.hypot(off.x, off.y); const a = api(cur); if (a && off.d > 30) { a.hop(clamp(off.d / 500, .35, .8)); a.look(clamp(-off.x / 160, -.9, .9), clamp(off.y / 260, -.5, .5), 650); } };
    function box(c) { if (!c.box && api(c)) { const P = api(c).points(900), X = P.map(p => p[0]).sort((a, b) => a - b), Y = P.map(p => p[1]).sort((a, b) => a - b), n = P.length; c.box = { l: X[n * .008 | 0], r: X[n * .992 | 0], t: Y[n * .005 | 0], b: Y[n - 1] }; } return c.box || { l: .25, r: .75, t: .2, b: .8 }; }
    function moveTo(p) { const was = cur.at; perch = p; off.x = off.y = 0; off.d = 0; place(cur, cur.slot); const n = cur.at; if (!was || !n) return; off.x = was.x - n.x; off.y = was.y - n.y; start0(); place(cur, cur.slot); }
    function step(dt) {
      if (!off.x && !off.y && !off.vx && !off.vy) return; const w = 7.2, z = .86, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
      for (let i = 0; i < n; i++) { off.vx += (-w * w * off.x - 2 * z * w * off.vx) * h; off.vy += (-w * w * off.y - 2 * z * w * off.vy) * h; off.x += off.vx * h; off.y += off.vy * h; }
      if (Math.abs(off.x) + Math.abs(off.y) < .3 && Math.abs(off.vx) + Math.abs(off.vy) < 4) off.x = off.y = off.vx = off.vy = 0;
      const a = api(cur); if (a && cur.s) a.move(off.vx / cur.s, off.vy / cur.s);
    }
    const mark = (slot, on) => { if (slot) slot.classList.toggle("lu3d-on", on); };
    const park = c => { c.frame.style.opacity = 0; c.frame.style.transform = "translate3d(-4000px,0,0)"; c.k = ""; const a = api(c); if (a) { a.pause(true); a.dissolve(0); } };
    function show(model, slot, opts) {
      opts = opts || {}; want = { model, slot, instant: opts.instant };
      const c = load(model);
      whenReady(c, () => { if (want && want.model === model) next(); });
      start();
    }
    function next() {
      if (tr || !want) return;
      const c = pool.get(want.model); if (!c || !c.ready || !want.slot || !want.slot.isConnected) return;
      const moved = cur && cur.slot !== want.slot, same = cur === c;
      if (same && !moved && !hiddenAt) return;
      const slot = want.slot, gone = hiddenAt && performance.now() - hiddenAt > 1200;
      if (same && moved && !gone) { const r = rectOf(slot); if (Math.hypot(r.x - cur.at.x, r.y - cur.at.y) < 6) { hiddenAt = 0; cur.frame.style.opacity = 1; mark(slot, true); place(cur, slot); return; } }   // the page was only redrawn
      if (!cur || want.instant || gone) {                               // the first one gathers out of light where it stands
        const old = cur; if (old && old !== c) { mark(old.slot, false); park(old); }
        begin(null, c, slot); return; }
      if (same) { begin({ c, rect: cur.at, pts: api(c).points(N), ghost: true }, c, slot); return; }   // the same one goes to another place
      begin({ c: cur, rect: cur.at, pts: api(cur).points(N) }, c, slot);
    }
    function begin(from, c, slot) {
      if (!cur || cur.slot !== slot) perch = null;
      off.x = off.y = off.vx = off.vy = 0; { const was = cur; cur = c; place(c, slot); cur = was; }
      const a = api(c); a.move(0, 0); a.resize(); a.pause(false); a.setState(state); a.dissolve(1); c.frame.style.opacity = 0; c.used = performance.now();
      const toP = a.points(N), R = c.at;
      const A = from ? from.pts.map(p => [from.rect.x + p[0] * from.rect.s, from.rect.y + p[1] * from.rect.s]) : toP.map(() => { const q = Math.random() * 6.283, r = R.s * (.25 + Math.random() * .45); return [R.x + R.s / 2 + Math.cos(q) * r, R.y + R.s * .55 + Math.sin(q) * r * .8]; });
      const B = toP.map(p => [p[0], p[1]]);
      A.sort((p, q) => q[1] - p[1]); B.sort((p, q) => q[1] - p[1]);   // the feet's light makes the feet, the hood's light the hood
      const s = R.s, far = from ? Math.hypot(R.x - from.rect.x, R.y - from.rect.y) : 0, ms = MS + Math.min(350, far * .35);
      const parts = A.slice(0, B.length).map((p, i) => { const h = i / A.length, q = Math.random() * 6.283, w = s * (.06 + Math.random() * .16);
        return { a: p, b: B[i], d: .04 + h * .2 + Math.random() * .08, e: .62 + h * .2 + Math.random() * .12, cx: Math.cos(q) * w, cy: Math.sin(q) * w - s * (.06 + Math.random() * .2), z: s * (.006 + Math.random() * Math.random() * .02), tw: Math.random() * 6.283 }; });
      tr = { a: from && !from.ghost ? from.c : null, b: c, slot, t0: performance.now(), ms, parts, from };
      const fr = from ? from.rect : R, m = s * .35, x0 = Math.min(fr.x, R.x) - m, y0 = Math.min(fr.y, R.y) - m, x1 = Math.max(fr.x + fr.s, R.x + R.s) + m, y1 = Math.max(fr.y + fr.s, R.y + R.s) + m, dpr = Math.min(2, devicePixelRatio);
      const box = tr.box = { x: Math.max(0, x0), y: Math.max(0, y0) }; box.w = Math.min(innerWidth, x1) - box.x; box.h = Math.min(innerHeight, y1) - box.y;
      cv.width = Math.max(1, box.w * dpr); cv.height = Math.max(1, box.h * dpr); cv.style.cssText = "position:absolute;left:" + box.x + "px;top:" + box.y + "px;width:" + box.w + "px;height:" + box.h + "px"; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!from) mark(slot, true); else { mark(from.c.slot, true); mark(slot, true); }
      cur = c; hiddenAt = 0; c.slot = null; place(c, slot);
    }
    function drawTr(now) {
      const k = clamp((now - tr.t0) / tr.ms, 0, 1), a = api(tr.a), b = api(tr.b), R = tr.b.at;
      if (a) { a.dissolve(smooth(.0, .46, k)); tr.a.frame.style.opacity = 1 - smooth(.26, .5, k); }
      if (b) { b.dissolve(1 - smooth(.5, 1, k)); tr.b.frame.style.opacity = smooth(.5, .74, k); }
      cx.clearRect(0, 0, tr.box.w, tr.box.h); cx.globalCompositeOperation = "lighter";
      for (const p of tr.parts) {
        const u = (k - p.d) / (p.e - p.d); if (u <= 0 || u >= 1) continue;
        const e = u * u * (3 - 2 * u), tx = R.x + p.b[0] * R.s, ty = R.y + p.b[1] * R.s, bow = Math.sin(e * Math.PI), sw = Math.sin(u * 5 + p.tw) * R.s * .012;
        const x = p.a[0] + (tx - p.a[0]) * e + p.cx * bow + sw, y = p.a[1] + (ty - p.a[1]) * e + p.cy * bow, z = p.z * (.7 + .6 * bow) * 2.2;
        cx.globalAlpha = Math.min(1, u * 7) * Math.min(1, (1 - u) * 6) * (.36 + .26 * Math.sin(now * .012 + p.tw));
        cx.drawImage(glow, x - tr.box.x - z, y - tr.box.y - z, z * 2, z * 2);
      }
      cx.globalAlpha = 1;
      if (k >= 1) { const t = tr; tr = null; cv.style.display = "none"; if (t.a) { park(t.a); } if (b) b.dissolve(0); t.b.frame.style.opacity = 1; evict(); if (opt.changed) opt.changed(t.b.model); next(); }
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(.05, (now - (lastT || now)) / 1000); lastT = now; if (cur && !tr) step(dt);
      if (cur) { const s = tr ? tr.slot : cur.slot;
        if (!place(cur, s)) { if (!hiddenAt) hiddenAt = now; if (!tr) { if (now - hiddenAt > 400) cur.frame.style.opacity = 0; if (now - hiddenAt > 4000) { const a = api(cur); if (a) a.pause(true); } } }
        else if (hiddenAt) { hiddenAt = 0; const a = api(cur); if (a) a.pause(false); if (!tr) cur.frame.style.opacity = 1; } }
      if (tr) drawTr(now);
    }
    function start() { if (!alive) { alive = true; raf = requestAnimationFrame(loop); } }
    let px = 0, py = 0, pq = false;
    addEventListener("pointermove", e => { px = e.clientX; py = e.clientY; if (pq) return; pq = true; requestAnimationFrame(() => { pq = false; const a = api(cur); if (a && cur.at) a.feed(px - cur.at.x, py - cur.at.y); }); }, { passive: true });
    document.addEventListener("pointerdown", e => { const a = api(cur); if (!a || !cur.at || tr) return; const b = box(cur), x = (e.clientX - cur.at.x) / cur.at.s, y = (e.clientY - cur.at.y) / cur.at.s;
      if (x > b.l && x < b.r && y > b.t && y < b.b && (!e.target.closest || cur.slot.contains(e.target) || !e.target.closest("button, a, input, textarea, [role=button]"))) a.tap(e.clientX - cur.at.x, e.clientY - cur.at.y); }, true);
    document.addEventListener("keydown", e => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.isContentEditable) return; if (e.metaKey || e.ctrlKey) return; const a = api(cur); if (a) a.typedKey(e); }, true);
    return { show, load, get model() { return cur && cur.model; }, get busy() { return !!tr; }, get slot() { return cur && (tr ? tr.slot : cur.slot); }, pool,
      state(s) { if (s === state) return; state = s; const a = api(cur); if (a) a.setState(s); },
      play(k) { const a = api(cur); if (a) a.play(k === "lean" ? "nod" : k); }, api: () => api(cur),
      body() { if (!cur || !cur.at) return null; const b = box(cur); return { w: (b.r - b.l) * cur.at.s, h: (b.b - b.t) * cur.at.s }; },
      pos() { const b = box(cur); return { x: cur.at.x + b.l * cur.at.s, y: cur.at.y + b.t * cur.at.s }; },
      goTo(el, dx, dy) { if (cur && !tr) moveTo({ el, dx, dy, clips: clips(el) }); }, home() { if (cur && !tr && perch) moveTo(null); }, keep() {}, rehost(el) { if (!perch) return false; perch.el = el; perch.clips = clips(el); return true; },   // the same spot, drawn again as a new element
     
      get away() { return !!perch; },
      get moving() { return !!(off.x || off.y); }, goal() { if (!perch) return null; const q = perch.el.getBoundingClientRect(); return { x: q.left + perch.dx, y: q.top + perch.dy }; },
      anchored() { if (!perch || !perch.el.isConnected) return false; const b = box(cur), y = cur.at.y + b.t * cur.at.s + 10, y2 = cur.at.y + b.b * cur.at.s - 14; let t = 0, e = innerHeight; for (const p of perch.clips) { const q = p.getBoundingClientRect(); t = Math.max(t, q.top - 20); e = Math.min(e, q.bottom); } return perch.el.getClientRects().length > 0 && y > t && y2 < e; },
      _step(dt) { if (cur && !tr) { step(dt); place(cur, cur.slot); } },
      _tick(now) { if (tr) drawTr(now); }, get _tr() { return tr; } };
  }
  window.Lu3D = { create };
})();
