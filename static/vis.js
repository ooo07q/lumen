// What a name stands for: marks it with data-t (concept, entity, source, …, note, journal, file); vis.css draws the icon.
(() => {
  const NAMES = ".ph-chip, .k-nb, .pal-row, .ph-link, .lx-row, .quick .qi, .ai-at .qi, .tree .res .row, .linklist a, .prop-link, .tab, .mention .t, .m-card > .k, .k-core > .k, .k-src .ph-link";
  const KEYS = ["path", "phOpen", "kGo", "kPick", "qOpen", "kFocus", "asset", "lxFocus", "lxOpen", "propOpen"];
  let tree = null, type = new Map();
  const kind = p => {
    if (!p) return null;
    if (S.tree !== tree) { tree = S.tree; type = new Map(tree ? tree.pages.map(x => [x.path, x.type]) : []); }
    return type.get(p) || (inJournal(p) ? "journal" : /\.md$/i.test(p) ? "note" : /\.[a-z0-9]{1,5}$/i.test(p) ? "file" : null);
  };
  const pathOf = el => { for (const k of KEYS) if (el.dataset[k]) return el.dataset[k]; return null; };
  function mark(el) {
    if (el.closest(".acts, .next, .linklist.files")) return;
    const p = el.matches(".mention .t") ? el.closest(".mention").dataset.path
      : el.matches(".m-card > .k, .k-core > .k") ? (el.parentElement.querySelector("[data-ph-open]") || { dataset: {} }).dataset.phOpen
      : el.matches(".tab") ? (el.querySelector(".tab-kind") ? null : el.title) : pathOf(el);
    const k = el.matches(".k-src > .ph-link") && !el.closest("#k-jev") ? "source" : el.matches(".tab[data-chat-tab]") ? "chat" : kind(p);   // the button opens the note, the name is the source's
    if (k) { if (el.dataset.t !== k) el.dataset.t = k; } else if (el.dataset.t) delete el.dataset.t;
  }
  const scan = r => { if (r.nodeType !== 1) return; if (r.matches(NAMES)) mark(r); r.querySelectorAll(NAMES).forEach(mark); };
  new MutationObserver(ms => {
    if (!S.tree) return;
    if (S.tree !== tree) { kind("x"); scan(document.body); return; }
    for (const m of ms) if (!(m.target.closest && m.target.closest("#editor, .w-body, .note"))) m.addedNodes.forEach(scan);
  }).observe(document.body, { childList: true, subtree: true });
})();
