// Injected by the shell only in a build with --features fps-test (never in a release): measures how fast the page's
// animation frames come and posts one JSON line to __REPORT__ (fps_test.py listens). Window must be on screen.
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const frames = (ms, each) => new Promise(done => {
    const t = []; let t0 = 0;
    const tick = now => { t.push(now); each && each(now); if (now - (t0 ||= now) < ms) requestAnimationFrame(tick); else done(t); };
    requestAnimationFrame(tick);
  });
  const hz = t => { const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b); return { hz: +(1000 / (d.reduce((s, x) => s + x, 0) / d.length)).toFixed(1), median_ms: +d[d.length >> 1].toFixed(2), n: t.length }; };
  await sleep(3000);
  const raf = hz(await frames(3000));
  // a CSS transition on `left` (not compositor-only): count how many distinct positions the page shows per second
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;top:0;left:0;width:20px;height:20px;background:#888;opacity:.01;pointer-events:none;z-index:99999;transition:left 2s linear";
  document.body.appendChild(el); void el.offsetWidth;
  el.style.left = "600px";
  const seen = new Set();
  const t = await frames(2000, () => seen.add(getComputedStyle(el).left));
  el.remove();
  const css = { distinct_positions_per_s: +(seen.size / (2000 / 1000)).toFixed(1), ...hz(t) };
  const out = { raf, css, dpr: devicePixelRatio, hidden: document.hidden, ua: navigator.userAgent };
  await fetch("__REPORT__?" + encodeURIComponent(JSON.stringify(out)), { mode: "no-cors" });
})();
