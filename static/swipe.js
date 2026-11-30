// Two-finger swipe on a trackpad = back / forward (fingers to the right = back, like Safari).
// While the fingers are down only the half circle moves, 1:1; the page changes when they lift.
// A page is not told when fingers lift, so the root itself scrolls sideways (swipe.css: the app is fixed and stays put) and
// snaps to its middle: the browser holds it where the fingers hold it, and lets it go the moment they lift.
// It walks the same browser history as ⌘[ ⌘] (app.js: notes and tabs; home.js: the main screens), plus the concepts walked on the knowledge map.
(function () {
  const T = 70, MID = 1000, FLICK = .5, EASE = "cubic-bezier(0.23, 1, 0.32, 1)", MS = 180;
  const NO = "iframe, embed, object, canvas, .file-frame, [data-noswipe]";
  let mode = "idle", armed = false, el = null, timer = 0;
  let acc = 0, sx = 0, sy = 0, base = 0, moved = false, vel = [], peak = 0, peakW = 0, off = 0, low = 0, lastW = 0, px = 0, py = 0, dir = 0;
  const root = document.documentElement, now = () => performance.now(), pos = () => MID - root.scrollLeft;   // > 0: fingers to the right
  try { history.scrollRestoration = "manual"; } catch (e) {}
  const centre = () => { if (mode === "idle" && Math.abs(pos()) > 1) root.scrollLeft = MID; };
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nav = () => (typeof NAV !== "undefined" ? NAV : { i: 0, max: 0 });
  const can = d => d > 0 ? nav().i > 0 : d < 0 ? nav().i < nav().max : false;   // d > 0: back, d < 0: forward

  // the knowledge map: each concept you walk to becomes a history entry (home.js calls this; ⌘[ and swipes then step back through them)
  window.LXSwipe = {
    walk(path, walked) {
      const cur = history.state;
      if (!cur || !cur.home || cur.focus === path || (typeof NAV !== "undefined" && NAV.restoring)) return;
      if (!walked) { if (!cur.focus) history.replaceState(Object.assign({}, cur, { focus: path }), ""); return; }   // the concept the screen opened on
      const i = ++NAV.i; NAV.max = i; try { sessionStorage.setItem("nav-max", NAV.max); } catch (err) {}
      history.pushState({ i, home: cur.home, focus: path }, "", location.pathname + location.search);
    }
  };

  function arrows() {
    if (el) return el;
    const mk = c => { const d = document.createElement("div"); d.className = "sw-arrow " + c; d.setAttribute("aria-hidden", "true");
      d.innerHTML = '<svg viewBox="0 0 44 44"><path d="M39 22H5M19 8L5 22l14 14"/></svg>'; document.body.appendChild(d); return d; };
    return el = { back: mk("back"), fwd: mk("fwd") };
  }
  const hiddenX = a => a.classList.contains("fwd") ? 150 : -150;
  function place(a, out, arm) {            // out = how far the half circle sticks out of the edge (px); follows the fingers 1:1
    const s = a.classList.contains("fwd") ? -1 : 1;
    a.style.transition = "none"; a.style.willChange = "transform";
    a.style.transform = "translate3d(" + (s * (out - 150)) + "px,0,0)";
    if (arm) a.setAttribute("data-armed", ""); else a.removeAttribute("data-armed");
  }
  function retract(a) {
    a.removeAttribute("data-armed");
    a.style.transition = reduce() ? "none" : "transform " + MS + "ms " + EASE;
    a.style.transform = "translate3d(" + hiddenX(a) + "px,0,0)"; a.style.willChange = "";
  }
  function draw() {
    const a = arrows(), d = acc > 0 ? 1 : -1, on = d > 0 ? a.back : a.fwd, other = d > 0 ? a.fwd : a.back;
    other.style.transition = "none"; other.style.transform = "translate3d(" + hiddenX(other) + "px,0,0)"; other.removeAttribute("data-armed");   // the other side is just out of the way
    const p = Math.abs(acc), ok = can(d); armed = ok && p >= T;
    if (ok) place(on, p <= 50 ? p : 50 + 23 * (1 - Math.exp((50 - p) / 23)), armed); else retract(on);   // 1:1 at first, then ever more slowly, to just under half the circle
  }
  function hide() { if (el) { retract(el.back); retract(el.fwd); } armed = false; }
  function blocked(t) { return t instanceof Element && !!t.closest(NO); }      // things that scroll sideways keep the gesture by themselves
  function begin(m) { mode = m; acc = sx = sy = 0; moved = false; vel = []; base = pos(); peak = peakW = off = dir = 0; }
  // the fingers left the trackpad: far enough, or a quick flick that was still going outward
  function lift() {
    const t = now(), v = vel.filter(x => t - x[0] < 120), n = v.length > 1 ? v.reduce((s, x) => s + x[1], 0) / Math.max(16, v[v.length - 1][0] - v[0][0]) : 0;
    const d = acc > 0 ? 1 : -1, out = n * d, p = Math.abs(acc), go = moved && can(d) && (p >= T ? out > -.3 : p >= 24 && out > FLICK);
    hide(); mode = "done"; low = Math.abs(pos()); clearTimeout(timer); timer = setTimeout(quiet, 140);
    if (go) d > 0 ? history.back() : history.forward();
  }
  const home = () => moved && Math.abs(pos()) <= 2 && Math.abs(acc) > 5 && Math.abs(base + acc) > 5 && now() - lastW > 40;   // back in the middle, though the fingers stopped elsewhere
  function quiet() { timer = 0; if (mode === "track") { if (home()) lift(); else if (!moved || Math.abs(acc) < 8) { hide(); mode = "idle"; centre(); } } else { mode = "idle"; if (now() - lastW > 100) setTimeout(centre, 500); } }
  window.addEventListener("wheel", e => {
    if (e.ctrlKey || e.shiftKey || e.deltaMode !== 0) return;      // pinch-zoom, shift+wheel and mouse wheels are not swipes
    const dx = -e.deltaX; lastW = now(); clearTimeout(timer); timer = setTimeout(quiet, mode === "track" ? 300 : 140);
    if (mode === "idle") begin(blocked(e.target) ? "ignore" : "start");
    if (mode === "start") { sx += dx; sy += Math.abs(e.deltaY); acc = sx; if (Math.abs(sx) + sy >= 4) mode = Math.abs(sx) > sy * 1.5 ? "track" : "ignore"; }
    else if (mode === "track") acc += dx;
    if (mode !== "track") return;
    vel.push([lastW, dx]); if (vel.length > 12) vel.shift();
    const d = acc > 0 ? 1 : -1; if (d !== dir) { dir = d; peak = peakW = off = 0; }
    peakW = Math.max(peakW, acc * d);
    if (moved) draw();
  }, { passive: true });
  window.addEventListener("scroll", e => {
    if (e.target !== document) return;
    const p = pos();
    if (mode === "done") { const a = Math.abs(p); if (a > low + 8 && now() - lastW < 60) { begin("track"); moved = true; } else low = Math.min(low, a); return; }   // fingers back down while it was settling
    if (mode === "idle") { if (Math.abs(p) > 1 && !timer) setTimeout(() => { if (now() - lastW > 100) centre(); }, 150); return; }
    if (mode !== "track") return;
    if (!moved && Math.abs(p - base) >= 1) { moved = true; draw(); }
    const o = (p - base) * dir; peak = Math.max(peak, o);
    // it goes back to the middle although the fingers did not bring it back: nobody is holding it any more (seen twice, so a late event is not taken for it)
    if (home()) return lift();
    const back = (peak - o) - (peakW - acc * dir); if (back > 4 && back > off) { if (off) return lift(); off = back; } else if (back <= 4) off = 0;
  }, { passive: true, capture: true });
  // Safari can miss the lift after a long rest; one finger moving the pointer, a click or a key also mean the two fingers are gone
  const gone = () => { if (mode === "track" && now() - lastW > 150) lift(); };
  window.addEventListener("pointermove", e => { if (Math.abs(e.screenX - px) + Math.abs(e.screenY - py) < 4) return; px = e.screenX; py = e.screenY; gone(); }, { passive: true });
  window.addEventListener("pointerdown", gone, true); window.addEventListener("keydown", gone, true); window.addEventListener("blur", () => { if (mode === "track") { hide(); mode = "idle"; centre(); } });
  window.addEventListener("scrollend", () => { if (mode === "track" && home()) lift(); }, true);
  window.addEventListener("resize", () => { if (mode === "idle") root.scrollLeft = MID; });
  root.scrollLeft = MID; addEventListener("load", () => { root.scrollLeft = MID; });
  window.LXSwipe.look = () => ({ mode, acc, armed, pos: pos() });
})();
