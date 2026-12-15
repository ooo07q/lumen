// 加入網頁或檔案 (2026-12-08). Things from outside become raw notes that can then be organised into Lumen:
// - a web address, from the ＋ in 資料夾 or typed in the search box (Enter): the server reads the page (clip.py) and saves a
//   note; a page saved before opens instead, a page with too little text asks for the text; a YouTube video keeps its title,
//   description and transcript (read by the desktop app in a hidden window, else pasted). The page itself is not kept.
// - files dropped anywhere on the window (an open note you can edit still takes them as attachments, as before), or chosen;
// - plain text or an image pasted where nothing takes it;
// - in 還沒整理, ticks to organise several notes one after another.
(() => {
  const $ = s => document.querySelector(s), H = s => esc(String(s ?? ""));
  const isUrl = s => /^(?:https?:\/\/[^\s/]+\.\S*|https?:\/\/\S+:\d+\S*|www\.[^\s/]+\.\S+)$/i.test(s.trim());
  const full = s => (s = s.trim(), /^www\./i.test(s) ? "https://" + s : s);
  const host = s => { try { return new URL(full(s)).hostname.replace(/^www\./, ""); } catch (e) { return s; } };
  const isYT = s => /(^|\.)(youtube\.com|youtu\.be)$/i.test(host(s));
  const stem = n => n.replace(/\.[^.]+$/, "");
  const IMG = /\.(png|jpe?g|gif|webp|svg|avif|bmp|heic)$/i;
  const editing = el => el && el.closest && (el.closest("input, textarea, select, [contenteditable=''], [contenteditable=true], #editor") || el.isContentEditable);

  // ---------- the panel
  let pop = null;
  function place(el, from) {   // under what opened it, growing out of it; with nothing to grow from, at the top middle
    const w = el.offsetWidth, r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : from;
    if (r && r.width) {
      const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12));
      el.style.left = left + "px"; el.style.top = Math.min(r.bottom + 8, innerHeight - 120) + "px";
      el.style.transformOrigin = Math.round(r.left + r.width / 2 - left) + "px 0";
    } else { el.style.left = Math.max(12, (innerWidth - w) / 2) + "px"; el.style.top = "72px"; el.style.transformOrigin = "50% 0"; }
  }
  function show(from) {
    hideHint();
    if (pop) return pop;
    NX.folders && NX.folders.hide();
    pop = document.createElement("div"); pop.className = "as-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", T("加入網頁或檔案"));
    document.body.append(pop); pop._from = from;
    return pop;
  }
  function open(from) {   // the start: a link to paste, files to choose
    if (work) return;     // a page is still being saved: its line stays
    const p = show(from);
    p.innerHTML = "<h3>" + T("加入網頁或檔案") + '</h3><input class="as-url" type="url" inputmode="url" spellcheck="false" placeholder="' + H(T("貼上網址，按 Enter")) + '">' +
      '<div class="as-msg" hidden></div><div class="as-acts"></div><div class="as-row"><button type="button" class="as-pick">' + T("選檔案…") + '</button><span class="muted">' +
      T("也可以把檔案直接拖進視窗。") + '</span><input class="as-file" type="file" multiple hidden></div>';
    const u = p.querySelector(".as-url"), f = p.querySelector(".as-file");
    u.onkeydown = e => { if (e.key === "Enter" && !e.isComposing && u.value.trim()) { e.preventDefault(); clip(u.value, from); } };
    p.querySelector(".as-pick").onclick = () => f.click();
    f.onchange = () => { if (f.files.length) addFiles([...f.files], from); };
    enter(p, from); u.focus({ preventScroll: true });
  }
  function enter(p, from) { if (p.classList.contains("in")) return; place(p, from); p.getBoundingClientRect(); p.classList.add("in"); }
  function hide() {
    stopWork();           // closed while a page was being saved (Esc, 停止): it stops and nothing is saved
    if (!pop) return; const x = pop; pop = null;
    x.classList.remove("in"); setTimeout(() => x.remove(), 130);
  }
  function msg(text, opt = {}) {   // the line under the box: reading…, an error, or a question with buttons
    const p = pop; if (!p) return;
    let m = p.querySelector(".as-msg"), a = p.querySelector(".as-acts");
    if (!m) { p.innerHTML = '<div class="as-msg"></div><div class="as-acts"></div>'; m = p.querySelector(".as-msg"); a = p.querySelector(".as-acts"); }
    m.hidden = !text; m.classList.toggle("err", !!opt.err);
    m.innerHTML = (opt.busy ? '<span class="spin"></span>' : "") + "<span>" + H(text) + "</span>";
    a.innerHTML = ""; for (const b of opt.acts || []) { const x = document.createElement("button"); x.type = "button"; x.textContent = b.label; if (b.primary) x.className = "primary"; x.onclick = () => { pressKey(x); b.fn(); }; a.append(x); }
    const first = a.querySelector(".primary") || a.querySelector("button"); if (first) first.focus({ preventScroll: true });
  }
  // a page being read and taken apart can take a while (2026-12-09, the user): the line says so; after a few seconds it
  // counts the seconds and offers 停止. Esc and 停止 stop it and nothing is saved; a click elsewhere leaves it working.
  // job: the id the server stops it by (html2md.stop); a new page to save replaces the one in progress.
  let work = null;
  const newJob = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function wait(text, job) {
    stopWork();
    const p = pop, w = { p, job, text, t0: Date.now(), gone: false };
    msg(text, { busy: true });
    w.timer = setInterval(() => {
      const m = p.querySelector(".as-msg span:not(.spin)"), s = Math.round((Date.now() - w.t0) / 1000);
      if (work !== w || !m) return clearInterval(w.timer);
      if (s < 4 || w.asking) return;
      let c = m.querySelector(".as-secs");
      if (!c) {
        c = document.createElement("span"); c.className = "as-secs muted"; m.append(c);   // in the line itself, after its words
        const b = document.createElement("button"); b.type = "button"; b.textContent = T("停止");
        b.onclick = () => { pressKey(b); hide(); }; p.querySelector(".as-acts").append(b);   // not focused: you may be typing elsewhere
      }
      c.textContent = " · " + (s >= 90 ? Math.round(s / 60) + T(" 分") : s + T(" 秒"));
    }, 1000);
    return (work = w);
  }
  function say(w, text) { w.text = text; const m = w.p.querySelector(".as-msg span:not(.spin)"); if (m && m.firstChild) m.firstChild.nodeValue = text; }   // the count stays
  // the note will be too big to open quickly (lists nested thousands deep make 50 MB to GBs): the server waits until the
  // person decides (the user's choice, 2026-12-09). 不存 and Esc stop it and nothing is saved; 繼續存 goes on.
  // 以後不提醒 saves it too and never asks again (2026-12-10, the user); the switch in 設定 → 一般 (VIEW.bigAsk, app.js) turns it back on.
  function bigAsk(w, size) {
    if (work !== w || pop !== w.p) return;
    const go = () => { w.asking = false; msg(w.text, { busy: true }); api("/api/clip/answer", { job: w.job, go: true }).catch(() => {}); };
    if (VIEW.bigAsk === false) return go();
    w.asking = true;
    msg(KL("這個網頁轉成筆記會超過 {0} MB，打開會很慢。", Math.floor(size / 1e6)), { acts: [
      { label: T("以後不提醒"), fn: () => { VIEW.bigAsk = false; store.set("view", VIEW); go(); } },
      { label: T("不儲存"), fn: () => hide() },
      { label: T("繼續儲存"), primary: true, fn: go }] });
  }
  function endWork(w) { clearInterval(w.timer); if (work === w) work = null; }
  function stopWork() {
    const w = work; if (!w) return;
    endWork(w); w.gone = true;
    if (w.job) api("/api/clip/stop", { job: w.job }).catch(() => {});
  }
  // api() for a page that may take minutes: the server keeps the connection busy until the answer (answer_slowly), whose
  // code comes in the JSON as `status`; before it, a line {ask: size} when the note will be too big (onAsk)
  async function slowApi(path, body, onAsk) {
    let r, j;
    try {
      r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Lumen-Wait": "1" }, body: JSON.stringify(body) });
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { const o = JSON.parse(line); if (o.ask != null && onAsk) onAsk(o.ask); } }
      }
      j = JSON.parse(buf + dec.decode());
    }
    catch (e) { const x = new Error(T("連接不上 Lumen，確認它還開著再試一次。")); x.offline = true; throw x; }
    const code = r.ok ? j.status || 200 : r.status;
    if (code === 401 && j.nokey) showStart("nokey");
    else if (code === 409 && j.novault) showStart();
    if (code >= 400) { const e = new Error(TS(j.error) || code); e.data = j; throw e; }
    return j;
  }

  // a note from text: pasted text, or the text of a page Lumen couldn't read by itself (its link goes in the note)
  function textForm(o, from) {
    stopWork();
    const p = show(from);
    p.innerHTML = '<div class="as-msg"><span>' + H(o.hint) + '</span></div><input class="as-title" placeholder="' + H(T("標題")) + '" value="' + H(o.title || "") + '">' +
      '<textarea class="as-text" placeholder="' + H(T("把網頁內容貼在這裡")) + '"></textarea><div class="as-acts"><button type="button" class="as-no">' + T("取消") +
      '</button><button type="button" class="primary as-ok">' + T("儲存成筆記") + "</button></div>";
    const t = p.querySelector(".as-text"), ti = p.querySelector(".as-title"), ok = p.querySelector(".as-ok");
    t.value = o.text || "";
    if (o.noTitle) ti.hidden = true;
    const save = async () => {
      if (!t.value.trim()) { t.focus(); return; }
      pressKey(ok); ok.disabled = true;
      try { if (o.save) await o.save(t.value); else await done(await api("/api/clip/text", { text: t.value, title: ti.value.trim(), source: o.source || "" })); }
      catch (e) { ok.disabled = false; toast(e.message); }
    };
    ok.onclick = save; p.querySelector(".as-no").onclick = hide;
    ti.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (e.metaKey || e.ctrlKey) save(); else t.focus(); } };
    t.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } };
    enter(p, from); (o.text || o.noTitle ? t : ti).focus({ preventScroll: true });
  }
  // saved: open the note, say where it went, and let the home offer to organise it
  async function done(r, say) {
    hide();
    NX.Mind && NX.Mind.add("saved", { key: r.path, path: r.path, title: r.title || baseName(r.path), len: 2000 });
    await refreshTree().catch(() => {});
    openNote(r.path, { newTab: true });               // each thing added gets a tab of its own; the last one stays
    toast(say || KL("已儲存成筆記「{0}」。", r.title || baseName(r.path)));
  }
  const reopen = path => { const t = S.tabs.find(x => x.kind === "note" && x.path === path); if (t && !t.dirty) reloadTab(t); };
  const LANG2 = () => String(LANG || "zh").slice(0, 2);
  // a video note's 說明: a short summary of its transcript (or of the video's own description), by Claude
  async function summary(r) {
    const say = m => { if (!r.quiet) toast(m); };   // quiet: the toast offering 貼上字幕 stays on screen
    if (!r.ai) return say(T("還沒有連接 AI，說明欄先放 YouTube 上原本的影片介紹。"));
    say(T("正在寫影片摘要…"));
    try { const x = await api("/api/clip/summary", { path: r.path, lang: LANG2() }); if (x.off) return say(T("還沒有連接 AI，說明欄先放 YouTube 上原本的影片介紹。")); if (x.description) { reopen(r.path); say(T("影片摘要已完成。")); } }
    catch (e) { toast(e.message); }
  }
  // no transcript came with the video: the person can copy it from YouTube's own transcript panel and paste it here
  function pasteTranscript(r) {
    textForm({ hint: T("在 YouTube 影片下方按「顯示轉錄稿」，全選複製後貼到輸入框。"), title: r.title, noTitle: true,
      save: async text => { await api("/api/clip/transcript", { path: r.path, text, lang: LANG2() }); hide(); reopen(r.path); summary(r); } });
  }
  // what to say and offer when a page could not be read in full (clip.py tells which case it is)
  const SAY = { login: "這個網頁要登入才看得到。", paywall: "這是付費內容，Lumen 只讀取到開頭。", blocked: "這個網站擋下了 Lumen。",
    script: "這個網頁要在瀏覽器裡打開才看得到內容。", thin: "Lumen 只讀取到這個網頁的一部分。", timeout: "這個網站太久沒有回應。",
    offline: "連接不上這個網站。", server: "這個網站暫時出了問題。", gone: "這個網頁已經不存在。", region: "這個網頁不開放給你所在的地區。",
    big: "這個檔案太大，Lumen 沒有儲存。", file: "這個網址是一個檔案，不是網頁。", http: "這個網頁打不開。" };
  function problem(code, r, url, from) {
    const browse = { label: T("在瀏覽器打開"), fn: () => window.open(url, "_blank", "noopener") };
    const paste = { label: T("改成貼上文字"), primary: true, fn: () => textForm({ hint: T("在瀏覽器打開這個網頁，全選、複製，貼到輸入框；網址會記在筆記裡。"), title: r.title || "", source: url }, from) };
    const keep = { label: T("先儲存讀取到的部分"), fn: () => clip(url, from, true, true) };
    const retry = { label: T("再試一次"), primary: true, fn: () => clip(url, from, true) };
    const pdf = { label: T("儲存成 PDF 再拖進來"), fn: () => { window.open(url, "_blank", "noopener"); msg(KL("在瀏覽器按 {0}，選「儲存為 PDF」，再把 PDF 拖進這個視窗。", KEY("Mod+P"))); } };
    const acts = { login: [browse, paste], paywall: r.partial ? [keep, paste] : [browse, paste], blocked: [browse, pdf, paste], script: [pdf, paste],
      thin: r.partial ? [keep, paste] : [pdf, paste], timeout: [browse, retry], offline: [retry], server: [browse, retry], gone: [browse], region: [browse],
      big: [browse], file: [browse], http: [browse, paste] }[code];
    msg(SAY[code] ? T(SAY[code]) : r.error || T("這個網頁打不開。"), { err: true, acts: acts || [] });
    if (code === "file") pop.querySelector(".as-msg span:last-child").textContent += " " + T("下載後拖進視窗就能加入。");
  }

  // ---------- a web address
  async function clip(url, from, again, anyway) {
    url = full(url);
    if (!pop) show(from);
    if (!pop.querySelector(".as-msg")) pop.innerHTML = "";
    const job = newJob(), w = wait(isYT(url) ? T("正在讀取影片的標題和說明…") : T("正在把網頁轉成筆記，網頁越大越久。"), job); enter(pop, from);
    const u = pop.querySelector(".as-url"); if (u) u.disabled = true;
    let r;
    try { r = await slowApi("/api/clip", { url, again: !!again, anyway: !!anyway, lang: LANG2(), job }, n => bigAsk(w, n)); }
    catch (e) { if (w.gone) return; endWork(w); if (u) { u.disabled = false; u.focus(); } if (e.data && e.data.problem && SAY[e.data.problem]) problem(e.data.problem, {}, url, from); else msg(e.message, { err: true }); return; }
    if (w.gone) return;   // stopped, or another page took its place: nothing was saved
    endWork(w);
    if (u) u.disabled = false;
    if (r.stopped) return hide();
    if (r.dup) { hide(); openNote(r.dup, { newTab: true }); return toast(KL("這個網頁已經儲存過：「{0}」。", r.title), { label: T("再儲存一次"), fn: () => clip(url, from, true) }); }   // saved before: that note opens (2026-12-09, the user); saving again stays one press away
    if (r.problem) return problem(r.problem, r, url, from);
    if (r.pdf) {   // r.pdf_tool: without the converter the consent (offerPdfSetup) comes instead of the promise
      const tool = r.pdf_tool;
      hide(); await refreshTree().catch(() => {}); openNote(r.file, { newTab: true });
      if (tool === false) { setTimeout(() => offerPdfSetup([r.file]), 600); return; }
      return toast(KL("PDF 儲存進附件「{0}」，Lumen 會把它轉成筆記。", r.title)); }
    if (r.video) return video(r);
    await done(r, r.image ? KL("圖片儲存成筆記「{0}」，圖片放在附件。", r.title) : "");
  }
  // a video note. YouTube's own data says whether the video has a transcript (r.captions). If it has one, the desktop
  // app reads it in a hidden window (main.rs read_transcript) and it goes under 字幕; when that fails, why goes into the
  // error record, and the person can have it read again or paste it. In a browser (python3 server.py, for developers)
  // there is no hidden window: pasting is the way. Then Claude writes the 說明 from it.
  async function video(r) {
    const noAI = r.ai ? "" : " " + T("還沒有連接 AI，說明欄先放 YouTube 上原本的影片介紹。");
    const quietly = () => summary(Object.assign({}, r, { quiet: true }));   // the toast before it stays on screen
    const paste = { label: T("貼上字幕"), fn: () => pasteTranscript(r) };
    if (!r.captions) { await done(r, KL("已儲存成筆記「{0}」，這部影片沒有字幕。", r.title) + noAI); return quietly(); }
    const ask = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
    if (!ask) { await done(r); toast(KL("已儲存成筆記「{0}」。", r.title) + noAI, paste); return quietly(); }
    await done(r, KL("已儲存成筆記「{0}」，正在讀取字幕…", r.title));
    return readTranscript(r, ask, noAI, paste);
  }
  async function readTranscript(r, ask, noAI, paste) {
    let x;
    try { x = JSON.parse(await ask("read_transcript", { vid: r.vid, hl: LANG2() === "zh" ? "zh-TW" : LANG2(), length: r.length || 0 })); }
    catch (e) { x = { error: "app" }; }
    if (x && Array.isArray(x.lines) && x.lines.length) {
      try {
        const t = S.tabs.find(t => t.kind === "note" && t.path === r.path);
        if (t && t.dirty) await saveTab(t, true);    // what the person typed meanwhile is saved first; the transcript goes after it
        await api("/api/clip/transcript", { path: r.path, lines: x.lines, lang: LANG2() });
        reopen(r.path); toast(T("字幕讀取完成") + (noAI ? "。" + noAI : "")); return r.ai && summary(r);
      } catch (e) { x = { error: "save" }; }
    }
    const why = (x && x.error) || "app";
    if (why !== "app") api("/api/clip/unread", { reason: why }).catch(() => {});   // (no window at all: nothing to look into)
    const again = { label: T("再讀取一次"), fn: () => { toast(T("正在讀取字幕…")); readTranscript(r, ask, noAI, paste); } };
    toast(T("Lumen 無法讀取字幕。") + noAI, [again, paste]);
    return summary(Object.assign({}, r, { quiet: true }));
  }

  // ---------- files: an image becomes a note showing it (the image goes to the attachments), a saved page a note
  // (the page isn't kept), a .md note goes in as it is, anything else to the attachments (a PDF is read into a note there)
  async function addFiles(files, from, dir) {   // dir: the notes folder they were dropped in (the 資料夾 panel), else the root
    stopWork(); show(from); pop.innerHTML = ""; const w = wait(KL("正在加入 {0} 個檔案…", files.length)); enter(pop, from);
    const made = []; let img = null, err = null; const needPdf = [];
    for (const f of files) {
      if (w.gone) return;   // stopped: what was added so far stays
      try {
        const name = f.name || T("貼上的圖片") + ".png", data = await fileToBase64(f);
        if (IMG.test(name) || /^image\//.test(f.type)) {
          const a = await api("/api/attach", { name: IMG.test(name) ? name : name + ".png", data });
          const r = await api("/api/clip/text", { title: stem(name), text: "![[" + a.name + "]]", dir }); made.push(r); img = img || r;
        } else if (/\.(txt|text)$/i.test(name) || f.type === "text/plain") {   // plain text: a note with its first line as the title
          const text = await f.text(), r = await api("/api/clip/text", { title: stem(name), text, dir }); made.push(r);
        } else if (/\.html?$/i.test(name)) {
          w.job = newJob(); say(w, T("正在把網頁轉成筆記，網頁越大越久。"));
          const r = await slowApi("/api/clip/html", { name, data, dir, job: w.job }, n => bigAsk(w, n)); w.job = null;
          if (r.stopped || w.gone) return;
          made.push(r.dup ? { path: r.dup, title: r.title } : r);
        } else {
          const r = await api("/api/import", { name, dir: dir || ROOT(), data }); if (r.pdf_tool === false) needPdf.push(r.path); if (r.note) made.push({ path: r.path, title: stem(name) }); else made.push({ path: r.path, title: name, file: true });
        }
      } catch (e) { w.job = null; err = e.message; }
    }
    if (w.gone) return;
    endWork(w);
    if (!made.length) { msg(err || T("無法讀取這個檔案，請再試一次"), { err: true }); return; }
    const one = made.length === 1 && made[0];
    if (one && !one.file) return done(one, img ? KL("圖片儲存成筆記「{0}」，圖片放在附件。", one.title) : "");
    hide(); await refreshTree().catch(() => {});
    for (const r of made) { if (!r.file) NX.Mind && NX.Mind.add("saved", { key: r.path, path: r.path, title: r.title, len: 2000 }); openNote(r.path, { newTab: true }); }
    toast(KL("加入了 {0} 個檔案。", made.length) + (err ? " " + err : ""));
    if (needPdf.length) setTimeout(() => offerPdfSetup(needPdf), 600);   // once for the whole batch: the user's yes to downloading the converter
  }

  // ---------- 轉成筆記 on a saved page (.html) already in the attachments (app.js htmlToNote): the same line, count, 停止
  // and size question as a page added here. The result ({path, existing}), or null when stopped or when it failed (the
  // panel says why).
  async function convertPage(path, from) {
    stopWork(); show(from); pop.innerHTML = ""; const job = newJob(), w = wait(T("正在把網頁轉成筆記，網頁越大越久。"), job);
    setTimeout(() => { if (work === w && pop === w.p) enter(pop, from); }, 400);   // a page done at once: no panel flashing by (its button says 轉換中…)
    let r;
    try { r = await slowApi("/api/html2note", { path, job }, n => bigAsk(w, n)); }
    catch (e) { if (w.gone) return null; endWork(w); msg(e.message, { err: true }); enter(pop, from); return null; }
    if (w.gone) return null;
    endWork(w); hide();
    return r.stopped ? null : r;
  }

  // ---------- the search box: a link typed there is not searched (km.js draft) and Enter saves it
  let hint = null;
  const box = () => $("#search"), form = () => $("#search-form") || box();
  const rq = window.renderQuick;
  window.renderQuick = k => { if (isUrl(box().value) && !(NX.atMap && NX.atMap())) { $("#quick").hidden = true; return; } return rq(k); };
  function showHint() {
    const v = box().value;
    if (!isUrl(v) || pop) return hideHint();
    if (!hint) {
      hint = document.createElement("button"); hint.type = "button"; hint.className = "as-hint";
      hint.onpointerdown = e => e.preventDefault();   // keep the box focused
      hint.onclick = () => go();
      document.body.append(hint);
    }
    hint.innerHTML = "<b>" + T("儲存成筆記") + "</b><small>" + H(host(v)) + "</small><kbd>Enter</kbd>";
    hint.title = T("按 Enter 儲存成筆記");
    const r = form().getBoundingClientRect(); hint.style.left = Math.max(12, r.left) + "px"; hint.style.top = r.bottom + 8 + "px";
    if (!hint.classList.contains("in")) { hint.getBoundingClientRect(); hint.classList.add("in"); }
  }
  function hideHint() { if (!hint) return; const x = hint; hint = null; x.classList.remove("in"); setTimeout(() => x.remove(), 130); }
  function go() {
    const v = box().value; if (!isUrl(v)) return;
    hint && pressKey(hint);
    box().value = ""; box().dispatchEvent(new Event("input", { bubbles: true })); box().blur();
    clip(v, form());
  }

  addEventListener("keydown", e => {
    if (e.target === box() && e.key === "Enter" && !e.isComposing && e.keyCode !== 229 && isUrl(e.target.value)) {
      e.preventDefault(); e.stopImmediatePropagation(); go(); return;
    }
    if (pop && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); hide(); }
  }, true);
  document.addEventListener("input", e => { if (e.target === box()) showHint(); }, true);
  document.addEventListener("focusout", e => { if (e.target === box()) setTimeout(() => { if (document.activeElement !== box()) hideHint(); }, 150); });
  document.addEventListener("pointerdown", e => { if (pop && !work && !pop.contains(e.target) && !e.target.closest("#menu, .modal-back, #toast, .toast")) hide(); }, true);
  addEventListener("resize", () => { hideHint(); if (pop) place(pop, pop._from); });

  // ---------- drop anywhere on the window; it takes effect when you let go
  let drop = null, depth = 0;
  const carries = e => { const t = e.dataTransfer && [...e.dataTransfer.types]; return t && (t.includes("Files") || t.includes("text/uri-list")); };
  const theirs = e => {   // places that already take drops: an open note you can edit, the sidebar tree, the tab bar
    if (e.target.closest && e.target.closest("#tree, #tabbar")) return true;
    const t = typeof tab === "function" && tab();
    return !!(t && t.kind === "note" && t.note && t.note.editable && !(NX.atMap && NX.atMap()) && e.target.closest && e.target.closest("#view"));
  };
  const frame = on => {
    if (on && !drop) { drop = document.createElement("div"); drop.className = "as-drop"; drop.innerHTML = "<span>" + T("放開就儲存成筆記。") + "</span>"; document.body.append(drop); drop.getBoundingClientRect(); drop.classList.add("in"); }
    else if (!on && drop) { const x = drop; drop = null; depth = 0; x.classList.remove("in"); setTimeout(() => x.remove(), 160); }
  };
  // over a place of ours, the note page's own frame (app.js) stays off: one frame, round the window
  document.addEventListener("dragenter", e => { if (!carries(e)) return; depth++; if (theirs(e)) return; frame(true); e.stopPropagation(); }, true);
  document.addEventListener("dragover", e => { if (!carries(e)) return; if (theirs(e)) { frame(false); return; } e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; frame(true); }, true);
  document.addEventListener("dragleave", e => { if (carries(e) && (--depth <= 0 || !e.relatedTarget)) frame(false); }, true);
  addEventListener("blur", () => frame(false));
  document.addEventListener("drop", e => {
    frame(false);
    if (!carries(e) || theirs(e) || S.tree && S.tree.read_only) return;
    e.preventDefault(); e.stopPropagation();
    const v = $("#view"); v && v.classList.remove("drop");
    const files = [...e.dataTransfer.files], fp = e.target.closest && e.target.closest(".fp");
    if (files.length) return addFiles(files, null, fp && NX.folders && NX.folders.dropDir ? NX.folders.dropDir() : null);   // on the 資料夾 panel: into the folder it shows
    const u = (e.dataTransfer.getData("text/uri-list") || "").split(/\r?\n/).find(x => x && !x.startsWith("#"));
    if (u && isUrl(u)) clip(u);
  }, true);

  // ---------- paste where nothing takes it: a link is read, text asks for a title, an image becomes a note
  document.addEventListener("paste", e => {
    if (e.defaultPrevented || editing(e.target) || editing(document.activeElement) || !$("#modal").hidden || !S.tree || S.tree.read_only) return;
    const c = e.clipboardData; if (!c) return;
    const files = [...c.files];
    if (files.length) { e.preventDefault(); addFiles(files); return; }
    const text = (c.getData("text/plain") || "").trim(); if (!text) return;
    e.preventDefault();
    if (isUrl(text)) clip(text);
    else textForm({ hint: T("確認標題就儲存成一篇筆記。"), title: text.split("\n")[0].replace(/^#+\s*/, "").slice(0, 60), text });
  });

  // ---------- 還沒整理 (the 資料夾 panel): tick notes, organise them one after another. Each still shows its plan for your OK.
  const picked = new Set(), pk = new Set(), Q = { list: [], cur: null, turn: null };   // pk: the PDFs ticked to convert
  function todoPage(pg, rows, fit) {
    const notes = rows.filter(n => n.path && /\.md$/i.test(n.path)), pdfs = rows.filter(n => n.pdf);
    if (!notes.length && !pdfs.length) return;
    const isPdf = p => /\.pdf$/i.test(p), sel = p => isPdf(p) ? pk : picked;
    for (const b of pg.querySelectorAll(".fp-row[data-path]")) {
      const p = b.dataset.path; if (!/\.(md|pdf)$/i.test(p)) continue;
      const ck = document.createElement("span"); ck.className = "as-ck"; ck.setAttribute("role", "checkbox"); ck.setAttribute("aria-checked", String(sel(p).has(p)));
      ck.setAttribute("aria-label", baseName(p)); b.prepend(ck);
      const st = Q.cur === p ? T("整理中") : Q.list.includes(p) ? T("排隊中") : ""; if (st) { b.classList.add("as-q"); b.querySelector(".fp-s").textContent = st; }
    }
    // PDFs and notes are two groups, each with its own button: 轉成筆記 under the PDF rows, 整理進知識庫 at the bottom
    let pbar = null, bar = null;
    if (pdfs.length) {
      const last = [...pg.querySelectorAll(".fp-row[data-path]")].filter(b => isPdf(b.dataset.path)).pop();
      pbar = document.createElement("div"); pbar.className = "as-bar as-pbar";
      pbar.innerHTML = '<span class="muted"></span><button type="button" class="as-all"></button><button type="button" class="primary as-go"></button>';
      last.after(pbar);
    }
    if (notes.length) {
      bar = document.createElement("div"); bar.className = "as-bar";
      bar.innerHTML = '<span class="muted">' + T("勾選幾篇筆記，一次整理。") + '</span><button type="button" class="as-all"></button><button type="button" class="primary as-go"></button>';
      pg.append(bar);
    }
    const paint = () => {
      if (bar) { const n = notes.filter(x => picked.has(x.path)).length, all = n === notes.length, go = bar.querySelector(".as-go");
        bar.querySelector(".as-all").textContent = all ? T("取消全選") : T("全選");
        go.disabled = !n; go.textContent = n > 1 ? KL("整理進知識庫（{0} 篇）", n) : T("整理進知識庫"); }
      if (pbar) { const n = pdfs.filter(x => pk.has(x.path)).length, go = pbar.querySelector(".as-go");
        pbar.querySelector(".as-all").textContent = n === pdfs.length ? T("取消全選") : T("全選");
        go.disabled = !n; go.textContent = T("轉成筆記"); }
      for (const c of pg.querySelectorAll(".as-ck")) { const p = c.parentElement.dataset.path; c.setAttribute("aria-checked", String(sel(p).has(p))); }
    };
    pg.addEventListener("click", e => {
      const c = e.target.closest(".as-ck"); if (!c) return;
      e.stopPropagation(); const p = c.parentElement.dataset.path, set = sel(p); set.has(p) ? set.delete(p) : set.add(p); paint();
    }, true);
    if (bar) {
      bar.querySelector(".as-all").onclick = e => { e.stopPropagation(); pressKey(e.currentTarget); const all = notes.every(x => picked.has(x.path)); for (const x of notes) all ? picked.delete(x.path) : picked.add(x.path); paint(); };
      bar.querySelector(".as-go").onclick = e => { e.stopPropagation(); pressKey(e.currentTarget); const ps = notes.map(x => x.path).filter(p => picked.has(p)); ps.forEach(p => picked.delete(p)); NX.folders.hide(); organise(ps); };
    }
    if (pbar) {
      pbar.querySelector(".as-all").onclick = e => { e.stopPropagation(); pressKey(e.currentTarget); const all = pdfs.every(x => pk.has(x.path)); for (const x of pdfs) all ? pk.delete(x.path) : pk.add(x.path); paint(); };
      pbar.querySelector(".as-go").onclick = e => { e.stopPropagation(); pressKey(e.currentTarget); const fs = pdfs.map(x => x.path).filter(p => pk.has(p)); fs.forEach(p => pk.delete(p)); setupPdf(fs); };   // the first time this also downloads the converter, as the line above says
    }
    paint(); fit && fit();
  }
  const END = ["done", "error", "cancelled", "stopped"];
  function organise(paths) {
    const add = paths.filter(p => p !== Q.cur && !Q.list.includes(p)); if (!add.length) return;
    Q.list.push(...add);
    toast(KL("排了 {0} 篇筆記，一篇一篇整理；每篇筆記的計畫要你看過。", Q.list.length + (Q.cur ? 1 : 0)));
    if (!Q.cur) next();
  }
  function next() {
    Q.cur = Q.list.shift() || null; if (!Q.cur) { Q.turn = null; return; }
    // the first one opens its page; the ones after it join that conversation without taking the screen (home.js NX.jobTab)
    NX.jobAfter = Q.turn || null; startAgent("ingest", { path: Q.cur }); NX.jobAfter = null;
    const turn = AI.turns[AI.turns.length - 1];   // startAgent may have moved to a new conversation: its turn is the last one there
    if (!turn || turn.kind !== "agent") { Q.cur = Q.turn = null; return; }
    Q.turn = turn;
    const wait = setInterval(() => { if (END.includes(turn.status) || turn.undone) { clearInterval(wait); next(); } }, 1500);
  }

  NX.addSource = { open, clip, convertPage, text: textForm, todoPage, isUrl, hint: showHint };   // hint: the box changed without a key (the map's Esc, home, back): the hint shows or goes with it
})();
