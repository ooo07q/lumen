// The conversation as a book with side notes (2026-12-04, the user's choice from the /prototype of the chat tab: 旁註).
// The answer keeps a reading column; what is about it (its background, a job's stages, its
// buttons) stands in a narrow column beside it. A narrow tab puts that column under the answer (chat-side.css).
// Drawn on top of renderAI: the turns keep their own markup, this only adds the stages and moves
// the side things into one column. A new turn or step arrives with opacity + 4px; opening a conversation does not.
(() => {
  const T = window.T || (s => s);
  const STAGE = { ingest: ["讀這篇", "計畫", "整理", "完成"], lint: ["檢查", "完成"], contradiction: ["閱讀兩邊說法", "計畫", "記下", "完成"] };
  const LABEL = { "讀這篇": T("閱讀這篇筆記"), "計畫": T("計畫"), "整理": T("整理"), "完成": T("完成"), "檢查": T("檢查"), "閱讀兩邊說法": T("閱讀兩邊說法"), "記下": T("記錄") };
  const at = t => t.task === "lint" ? (t.status === "done" ? 1 : 0) : ({ starting: 0, planning: 0, waiting: 1, acting: 2, done: 3 })[t.status] ?? 0;
  const seenTurn = new Set(), seenStep = new Set(); let lastId;
  // a step is known by its words, not its place: the last six move up as steps arrive, only a new one fades in
  function side() {
    const conv = document.querySelector("#ai-conv"); if (!conv || typeof AI === "undefined") return;
    const quiet = AI.id !== lastId; lastId = AI.id;   // another conversation opened: it is already there, nothing arrives
    [...conv.querySelectorAll(":scope .ai-turn")].forEach((el, i) => {
      const t = AI.turns[i]; if (!t) return;
      const key = (AI.id || "") + "|" + (t.id || "") + "|" + (t.q || t.label || "") + "|" + i;
      if (!seenTurn.has(key)) { seenTurn.add(key); if (!quiet) el.classList.add("cs-new"); }
      el.querySelectorAll(".ag-step").forEach(s => { const k = key + "|" + s.textContent.replace(/ · .*$/, ""); if (!seenStep.has(k)) { seenStep.add(k); if (!quiet) s.classList.add("cs-new-step"); } });
      // the answer's own block holds the column, and 停止 stands in it while nothing is written yet (2026-12-07). The waiting lines
      // (「Jev 選模型…」「Sonnet 想一下…」) stay where 「找相關的頁…」 is, in the same look (2026-12-08, the user's choice)
      el.querySelectorAll(":scope > .ai-a.muted").forEach(x => { if (x.querySelector(":scope > .ai-wait") || !x.querySelector(":scope > .spin")) return; const w = document.createElement("span"); w.className = "ai-wait";
        [...x.childNodes].filter(c => !(c.nodeType === 1 && c.matches(".cs-side, .ai-acts"))).forEach(c => w.appendChild(c)); x.prepend(w); });
      // while nothing is written yet the waiting line holds the column, so 停止 sits beside it in every waiting state (2026-12-08)
      const as = [...el.querySelectorAll(":scope > .ai-a")], written = as.find(x => !x.classList.contains("muted") && [...x.childNodes].some(n => !(n.nodeType === 1 && n.matches(".ai-acts, .cs-side")) && n.textContent.trim())), a = written || as.find(x => x.querySelector(":scope > .ai-wait")) || as.find(x => !x.classList.contains("muted")) || as[0]; if (!a || a.querySelector(":scope > .cs-side")) return;
      const col = document.createElement("div"); col.className = "cs-side";
      const ctx = el.querySelector(":scope > .ai-ctxline"); if (ctx) col.appendChild(ctx);
      as.filter(x => x !== a && x.isConnected).forEach(x => x.querySelectorAll(":scope > .ai-acts").forEach(b => col.appendChild(b)));
      el.querySelectorAll(":scope > .ai-acts").forEach(b => col.appendChild(b));
      if (t.kind === "agent" && STAGE[t.task] && !["cancelled", "error", "stopped"].includes(t.status)) {   // where a job is, at a glance
        const n = at(t), live = /starting|planning|acting/.test(t.status), ol = document.createElement("ol"); ol.className = "cs-stage";
        STAGE[t.task].forEach((x, j) => { const li = document.createElement("li"); li.textContent = LABEL[x]; li.className = j < n || t.status === "done" ? "ok" : j === n ? (live ? "now live" : "now") : ""; ol.appendChild(li); });
        col.appendChild(ol);
      }
      [...a.children].filter(c => c.matches(".ai-acts, .ai-meta, .ag-changes, .ai-used")).forEach(c => col.appendChild(c));   // .ai-used: the pages the AI read (app.js readHtml)
      if (col.children.length) a.appendChild(col);
    });
  }
  window.csSide = side;   // an answer being written is redrawn alone (app.js patchTurn): its side column is made the same way
  const base = window.renderAI;
  window.renderAI = function () { const r = base.apply(this, arguments); side(); return r; };
})();
