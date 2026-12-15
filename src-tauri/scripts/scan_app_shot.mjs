// Screenshot of the packaged app's page, read through WebView2's (or WKWebView's) debugging port, for scan_app_test.py.
//   node scan_app_shot.mjs <debug port> <out png> [lang] [hint text to look for]
// Opens 資料夾 > 筆記 > 還沒整理 (the 「AI 整理」 to-do list), in the given language (default zh-Hant), saves the
// page as a PNG and prints on one line as JSON whether the panel is on screen and whether the hint with that text is.
import { writeFileSync } from "node:fs";

const [port, out, lang = "zh-Hant", needle = "無法讀取的掃描 PDF"] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let page, seen = "";
for (let i = 0; i < 40 && !page; i++) {
  try {
    const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(t => t.type === "page");
    seen = pages.map(t => t.url).join(" | ");
    page = pages.find(t => /127\.0\.0\.1/.test(t.url)) || pages[0];     // (the loading page, if the server's isn't shown)
  } catch (e) { seen = String(e); }
  if (!page) await sleep(500);
}
if (!page) { console.error("no page on debugging port " + port + " (" + seen + ")"); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0; const wait = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async expr => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await js(`localStorage.setItem("lumen.lang", ${JSON.stringify(lang)}); localStorage.setItem("side-tab", "raw"); localStorage.setItem("raw-mode", "todo");`);
await send("Page.reload"); await sleep(5000);
await js(`document.querySelector("[data-cn-close]")?.click()`); await sleep(500);   // a fresh app data folder opens 連接 AI first
// as a person opens it: 資料夾 (top bar) > 筆記 > 還沒整理 (static/one.js, folders.js; the old left column is always off here)
await js(`document.querySelector("#nx-folders")?.click()`); await sleep(1200);
await js(`document.querySelector('.fp-pg:not(.gone) .fp-place[data-place="raw"]')?.click()`); await sleep(1200);
await js(`[...document.querySelectorAll(".fp-pg:not(.gone) .fp-row")].find(b => b.querySelector(".fp-l")?.textContent.trim() === "還沒整理")?.click()`);
await sleep(4000);                                  // (it asks /api/queue when opened)
const found = await js(`(() => {
  const vis = el => {                               // on screen: sized, inside the window, not hidden, not covered
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1) return "no size";
    if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.1) return "hidden by style";
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return "outside the window";
    const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + Math.min(r.height / 2, 12), 0), innerHeight - 1);
    const top = document.elementFromPoint(x, y);
    return top && (el === top || el.contains(top) || top.contains(el)) ? "" : "covered by " + (top ? top.tagName + "." + top.className : "nothing");
  };
  const pg = document.querySelector(".fp-pg:not(.gone)");
  const hint = [...document.querySelectorAll(".hint")].find(h => h.textContent.includes(${JSON.stringify(needle)}));
  return JSON.stringify({ panel: pg ? vis(pg) : "no panel", panelText: pg ? pg.innerText : "", hintFound: !!hint, hintWhy: hint ? vis(hint) : "not in the page" });
})()`);
const text = JSON.parse(found || "{}");
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify(text));
ws.close();
process.exit(0);
