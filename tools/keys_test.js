// Shortcut labels per system (static/keys.js): ⌘ on a Mac, Ctrl elsewhere. Run: node tools/keys_test.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "keys.js"), "utf8");
const on = platform => { const c = { navigator: { platform, userAgent: "" } }; vm.createContext(c); vm.runInContext(src, c); return c; };
const mac = on("MacIntel"), win = on("Win32");
let n = 0;
const eq = (a, b) => { assert.strictEqual(a, b); n++; };

// a label in code
eq(mac.KEY("Mod+B"), "⌘B");
eq(win.KEY("Mod+B"), "Ctrl+B");
eq(mac.KEY("Mod+Shift+X"), "⇧⌘X");
eq(win.KEY("Mod+Shift+X"), "Ctrl+Shift+X");
eq(mac.KEY("Mod+["), "⌘[");
eq(win.KEY("Mod+]"), "Ctrl+]");
eq(mac.KEY("Mod+\\"), "⌘\\");
eq(win.KEY("Mod+Shift+\\"), "Ctrl+Shift+\\");
eq(mac.KEY("Mod+Enter"), "⌘ + Enter");
eq(win.KEY("Mod+Enter"), "Ctrl+Enter");
eq(mac.KEY("Alt"), "⌥");
eq(win.KEY("Alt"), "Alt");
eq(mac.KEY("Mod+P"), "⌘P");
eq(win.KEY("Mod+P"), "Ctrl+P");
eq(mac.KEY_ARIA("Mod+["), "Meta+[");
eq(win.KEY_ARIA("Mod+["), "Control+[");

// text written with a Mac's keys (the usage guide): the same on a Mac, this system's keys elsewhere
const t = "按 ⌘[ ⌘] 回到上一頁；按住 ⌘ 點擊開新分頁；⌘Z 復原，⇧⌘Z 重做；⌥↑ ⌥↓ 移動；按 ⌘ + Enter 或 ⌘Enter 問 AI（⌘↵）；⌘K、⌘\\。";
eq(mac.keysIn(t), t);
eq(win.keysIn(t), "按 Ctrl+[ Ctrl+] 回到上一頁；按住 Ctrl 點擊開新分頁；Ctrl+Z 復原，Ctrl+Shift+Z 重做；Alt+↑ Alt+↓ 移動；按 Ctrl+Enter 或 Ctrl+Enter 問 AI（Ctrl+Enter）；Ctrl+K、Ctrl+\\。");
eq(win.keysIn("Press ⌘[ to go back, ⌥-click to split."), "Press Ctrl+[ to go back, Alt-click to split.");
eq(win.keysIn("no keys here"), "no keys here");
eq(on("iPhone").KEY("Mod+B"), "⌘B");
eq(on("Linux x86_64").KEY("Mod+B"), "Ctrl+B");
console.log("keys_test: " + n + " passed");
