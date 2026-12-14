// Shortcut labels, one place for every screen (ticket #9, 2026-12-13): ⌘ on a Mac, Ctrl elsewhere. A label is written as
// names, KEY("Mod+Shift+X"): ⇧⌘X on a Mac, Ctrl+Shift+X on Windows. Mod is ⌘ or Ctrl; Enter is 「⌘ + Enter」 on a Mac, never ⌘↵
// (docs/design-rules.md › Words). keysIn() rewrites text written with a Mac's keys (the usage guide) the same way.
// The keys themselves already take ⌘ or Ctrl everywhere (e.metaKey || e.ctrlKey).
var KEY_MAC = /Mac|iPhone|iPad|iPod/.test((typeof navigator !== "undefined" && (navigator.platform || navigator.userAgent)) || "");
// Windows: where files are shown is File Explorer, not Finder (「在檔案總管中顯示」, ticket #8)
var SYS_WIN = /Win/.test((typeof navigator !== "undefined" && (navigator.platform || navigator.userAgent)) || "");
var KEY_MODS = ["Ctrl", "Alt", "Shift", "Mod"];   // a Mac's order (⌃⌥⇧⌘); elsewhere Ctrl (or Mod) comes first
var KEY_GLYPH = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘" };

function KEY(spec) {
  const ps = spec.split(/\+(?!$)/), last = ps.pop(), mods = KEY_GLYPH[last] ? ps.concat(last) : ps, key = KEY_GLYPH[last] ? "" : last;
  if (KEY_MAC) {
    const m = KEY_MODS.filter(x => mods.includes(x)).map(x => KEY_GLYPH[x]).join("");
    return key === "Enter" ? m + " + Enter" : m + key;
  }
  const m = [...new Set(["Mod"].concat(KEY_MODS).filter(x => mods.includes(x)).map(x => x === "Mod" ? "Ctrl" : x))];
  return m.concat(key ? [key] : []).join("+");
}
// for aria-keyshortcuts
function KEY_ARIA(spec) { return spec.replace(/Mod/g, KEY_MAC ? "Meta" : "Control"); }

var KEY_NAME = Object.fromEntries(Object.entries(KEY_GLYPH).map(([n, g]) => [g, n]));
function keysIn(text) {
  if (KEY_MAC || typeof text !== "string") return text;
  return text.replace(/([⌃⌥⇧⌘]+)(?:\s*\+\s*(Enter)|(Enter|↵|[A-Za-z0-9[\]\\↑↓←→]))?/g, (all, mods, k1, k2) =>
    KEY([...mods].map(c => KEY_NAME[c]).concat(k1 || k2 ? [k1 || k2 === "↵" ? "Enter" : k2] : []).join("+")));
}
