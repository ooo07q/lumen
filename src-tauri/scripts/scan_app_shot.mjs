// Screenshot of the packaged app's page, read through WebView2's (or WKWebView's) debugging port, for scan_app_test.py.
//   node scan_app_shot.mjs <debug port> <out png> [lang]
// Opens 筆記 > 還沒整理 (the 「AI 整理」 side panel's to-do list), in the given language (default zh-Hant), saves the
// page as a PNG and prints the list's text as JSON on one line.
import { writeFileSync } from "node:fs";

const [port, out, lang = "zh-Hant"] = process.argv.slice(2);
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
await js(`document.querySelector('[data-go="raw"]')?.click()`); await sleep(500);
await js(`document.querySelector('[data-mode="todo"]')?.click()`); await sleep(3000);
const text = await js(`document.querySelector("#tree")?.innerText || ""`);
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify({ text }));
ws.close();
process.exit(0);
