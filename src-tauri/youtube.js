// Runs in the desktop app's hidden YouTube window (main.rs read_transcript), on the video's own page: keeps the video
// silent, presses 「顯示轉錄稿」 under it, reads the transcript panel line by line (scrolling it until no more lines
// come) and leaves the answer in window.__lumenTranscript, which the app reads before closing the window:
//   {lines: [[seconds, text], ...]}, or {error: "none"} (the video has no transcript) or {error: "timeout"}.
// Both panels YouTube shows are read: the newer one (transcript-segment-view-model) and the older one
// (ytd-transcript-segment-renderer).
(function () {
  if (window.top !== window || !/(^|\.)youtube\.com$/.test(location.hostname)) return;
  const LIMIT = 40000, NONE = 10000;                 // give up after 40 s; no 「顯示轉錄稿」 10 s after the page is there
  const t0 = Date.now();
  let seen = 0, pressed = 0, count = -1, still = 0, pageAt = 0;
  const secs = s => String(s || "").trim().split(":").reduce((a, b) => a * 60 + (parseInt(b, 10) || 0), 0);
  const text = e => (e ? e.textContent : "").replace(/\s+/g, " ").trim();
  const finish = r => { window.__lumenTranscript = r; clearInterval(tick); quiet(); };
  function quiet() {                                 // no sound and no playing: only the transcript is wanted
    for (const v of document.querySelectorAll("video")) { v.muted = true; if (!v.paused) v.pause(); }
  }
  function rows() {
    let r = [...document.querySelectorAll("transcript-segment-view-model")]
      .map(e => [e, e.querySelector('[aria-hidden="true"]'), e.querySelector('[role="text"]')]);
    if (!r.length) r = [...document.querySelectorAll("ytd-transcript-segment-renderer")]
      .map(e => [e, e.querySelector(".segment-timestamp"), e.querySelector(".segment-text")]);
    return r.filter(x => x[1] && x[2]);
  }
  const tick = setInterval(() => {
    quiet();
    if (Date.now() - t0 > LIMIT) return finish({ error: "timeout" });
    const r = rows();
    if (r.length) {                                  // the panel is open: wait until scrolling brings no more lines
      if (r.length === count) { if (++still >= 3) return finish({ lines: r.map(x => [secs(text(x[1])), text(x[2])]).filter(x => x[1]) }); }
      else { count = r.length; still = 0; r[r.length - 1][0].scrollIntoView({ block: "end" }); }
      return;
    }
    const b = document.querySelector("ytd-video-description-transcript-section-renderer button");
    if (b && pressed < 3 && Date.now() - seen > 2500) { pressed++; seen = Date.now(); b.click(); return; }
    if (!pageAt && document.querySelector("ytd-watch-metadata, #above-the-fold")) pageAt = Date.now();
    if (!b && pageAt && Date.now() - pageAt > NONE) finish({ error: "none" });
  }, 500);
})();
