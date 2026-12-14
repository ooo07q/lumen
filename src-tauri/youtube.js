// Runs in the desktop app's hidden YouTube window (main.rs read_transcript), on every page that window opens. Lumen
// only opens it for a video that has a transcript (YouTube's own data says so, clip.py youtube), and main.rs puts the
// video's length in window.__lumenLength first. On the video's page it keeps every video silent from the first moment,
// presses 「顯示轉錄稿」, reads the transcript panel line by line, scrolling it until the last line reaches the end of
// the video, and leaves the answer in window.__lumenTranscript for the app:
//   {lines: [[seconds, text], ...]}, only when they reach the end of the video, or {error: why}, why being
//   blocked (a consent, sign-in or check page instead of the video), noload (the video's page never came),
//   nobutton (no 「顯示轉錄稿」), norows (the panel opened but no line could be read), partial (lines stop well before
//   the end). nobutton and norows mostly mean YouTube changed its page (server.py UNREAD says each in words).
// Both panels YouTube shows are read: the newer one (transcript-segment-view-model) and the older one
// (ytd-transcript-segment-renderer).
(function () {
  if (window.top !== window) return;
  // silent from the first moment: a video or an ad that starts, or turns its sound on, is muted and paused at once
  const hush = e => { const v = e.target; if (v instanceof HTMLMediaElement) { v.muted = true; if (!v.paused) v.pause(); } };
  for (const ev of ["play", "playing", "volumechange", "loadedmetadata"]) document.addEventListener(ev, hush, true);
  const LIMIT = 40000, PAGE = 15000, NONE = 10000;   // give up after 40 s; the page must be there by 15 s, the button 10 s after
  const length = +window.__lumenLength || 0, t0 = Date.now();
  let pressed = 0, pressedAt = 0, pageAt = 0, count = -1, still = 0;
  const secs = s => String(s || "").trim().split(":").reduce((a, b) => a * 60 + (parseInt(b, 10) || 0), 0);
  const text = e => (e ? e.textContent : "").replace(/\s+/g, " ").trim();
  // the last line is near the end of the video (closing music or applause may have no words): 2 minutes or a fifth
  const whole = lines => !length || lines.length && lines[lines.length - 1][0] >= length - Math.max(120, length / 5);
  const finish = r => { if (window.__lumenTranscript) return; window.__lumenTranscript = r; clearInterval(tick); quiet(); };
  function quiet() {
    for (const v of document.querySelectorAll("video, audio")) { v.muted = true; if (!v.paused) v.pause(); }
  }
  function rows() {
    let r = [...document.querySelectorAll("transcript-segment-view-model")]
      .map(e => ({ el: e, at: e.querySelector('[aria-hidden="true"]'), says: e.querySelector('[role="text"]') }));
    if (!r.length) r = [...document.querySelectorAll("ytd-transcript-segment-renderer")]
      .map(e => ({ el: e, at: e.querySelector(".segment-timestamp"), says: e.querySelector(".segment-text") }));
    return r.filter(x => x.at && x.says);
  }
  const tick = setInterval(() => {
    quiet();
    const late = Date.now() - t0 > LIMIT;
    if (!/^((www|m)\.)?youtube\.com$/.test(location.hostname) || location.pathname !== "/watch") return finish({ error: "blocked" });
    const r = rows();
    if (r.length) {                                  // the panel is open: scroll it until no more lines come
      const lines = r.map(x => [secs(text(x.at)), text(x.says)]).filter(x => x[1]);
      if (r.length === count) still++; else { count = r.length; still = 0; }
      if (still >= 3 && whole(lines)) return finish({ lines });
      if (late) return finish(lines.length ? { error: "partial" } : { error: "norows" });
      r[r.length - 1].el.scrollIntoView({ block: "end" });
      return;
    }
    if (late) return finish({ error: pressed ? "norows" : pageAt ? "nobutton" : "noload" });
    if (!pageAt && document.querySelector("ytd-watch-metadata")) pageAt = Date.now();
    if (!pageAt) return Date.now() - t0 > PAGE && finish({ error: "noload" });
    const b = document.querySelector("ytd-video-description-transcript-section-renderer button");
    if (b && pressed < 3 && Date.now() - pressedAt > 2500) { pressed++; pressedAt = Date.now(); b.click(); return; }
    if (!b && !pressed && Date.now() - pageAt > NONE) return finish({ error: "nobutton" });
    if (pressed >= 3 && Date.now() - pressedAt > 5000) finish({ error: "norows" });
  }, 500);
})();
