// Lumen without a left or right column: the four places on top, one entry (the search box, ⌘K, 資料夾) to every file
(() => {
  const q = s => document.querySelector(s), B = document.body, PN = { journal: T("日記"), raw: T("筆記"), assets: T("附件"), wiki: T("知識庫") };
  let popFor = null, acting = false, jobOpen = false;
  B.classList.add("nx", "nx-one");
  // ---- columns are gone
  window.rightHidden = () => true; window.toggleSide = () => {}; window.saveLayout = () => {};
  const al0 = applyLayout; window.applyLayout = () => { L.leftOff = L.rightOff = true; al0(); };
  q("header.top").insertAdjacentHTML("afterbegin", '<div class="nx-l"></div>');
  q(".top-name").outerHTML = '<button type="button" class="top-name" id="nx-logo" lang="en" translate="no" aria-haspopup="menu" title="' + T("切換資料夾") + '">Lumen</button>'; q(".nx-l").prepend(q("#nx-logo"));
  q("header.top").insertAdjacentHTML("beforeend", '<div class="nx-r"><button type="button" id="nx-folders" aria-haspopup="dialog" aria-expanded="false">' + T("資料夾") + '</button><button type="button" class="nx-ic" id="nx-set" title="' + T("設定") + '" aria-label="' + T("設定") + '">' + q("#set-btn").querySelector("svg").outerHTML + "</button></div>");
  q("header.top").insertAdjacentHTML("afterend", '<section id="nx-job" hidden><button type="button"><i class="nx-job-dot" aria-hidden="true"></i><span></span></button><div id="nx-job-body" hidden></div></section>');
  q(".center").insertAdjacentHTML("beforeend", '<section id="nx-foot" aria-label="' + T('連結') + '"></section>');
  B.insertAdjacentHTML("beforeend", '<div id="nx-pop" hidden><div class="nx-pk"></div><div class="nx-recs"></div></div>');
  const files = document.createElement("div"); files.id = "nx-files"; files.append(q("#lhead-name").parentElement, q("#filter"), q("#sub"), q("#tree")); q(".left").append(files);
  q("#nx-foot").append(q("#panel"));
  const pop = q("#nx-pop");
  // ---- where you are
  const placeOf = t => !t ? "raw" : t.path && inJournal(t.path) ? "journal" : t.kind === "file" ? "assets" : (t.note && t.note.page) || (t.path && !mine(t.path)) ? "wiki" : "raw";
  const here = () => NX.home() ? (NX.curPlace() === "chat" ? "wiki" : NX.curPlace()) : tab() ? placeOf(tab()) : "raw";
  const mark = () => { if (!S.tree) return; q("#nx-folders").setAttribute("aria-expanded", !!popFor || !!(NX.folders && NX.folders.isOpen())); };
  function go(k) { closePop(); NX.showPlace(k); sync(); }
  // the places' own row of tabs (#nx-tabs) was taken out (2026-12-09): it had been hidden since the 資料夾 panel took the places over, and dragging a place to an edge with it could never happen
  window.addEventListener("popstate", () => { closePop(); setTimeout(sync, 0); });
  // ---- panels
  const recent = () => { try { return JSON.parse(localStorage.getItem("nx.recent") || "[]"); } catch (e) { return []; } };
  function remember(p) { try { localStorage.setItem("nx.recent", JSON.stringify([p].concat(recent().filter(x => x !== p)).slice(0, 30))); } catch (e) {} }
  const known = p => S.tree.raw.some(x => x.path === p) || S.tree.pages.some(x => x.path === p);
  const kindOf = p => inJournal(p) ? "journal" : S.tree.pages.some(x => x.path === p) ? "wiki" : /\.md$/i.test(p) ? "raw" : "assets";
  const nameOf = p => { const g = S.tree.pages.find(x => x.path === p); return g ? g.title : baseName(p); };
  function drawPop(k) {
    S.sideTab = k; q("#filter").value = ""; pop.append(files); renderTree(); q("#tree").scrollTop = 0;
    const rs = recent().filter(known).slice(0, 5);
    q(".nx-recs").innerHTML = k !== "results" && rs.length ? ("<h4>" + T("最近看過") + "</h4>") + rs.map(p => '<button type="button" class="nx-rec" data-path="' + esc(p) + '"><span>' + esc(nameOf(p)) + "</span><em>" + PN[kindOf(p)] + "</em></button>").join("") : "";
    q(".nx-pk").innerHTML = NX.railOrder().map(x => '<button type="button" data-nx-pk="' + x + '" aria-pressed="' + (x === k) + '">' + PN[x] + "</button>").join("") + (!S.tree || S.tree.read_only || !/raw|journal|wiki/.test(k) ? "" : '<button type="button" data-nx-new>' + { raw: T("＋ 新筆記"), journal: T("＋ 今天"), wiki: T("檢查") }[k] + "</button>");
    vObserve();
  }
  function openPop(k, anchor, moving) {
    if (NX.folders) NX.folders.hide();
    const again = popFor && pop._at === anchor; popFor = k; pop._at = anchor; if (!again) pop.hidden = true; drawPop(k); const r = anchor.getBoundingClientRect(), w = Math.min(Math.max(420, r.width), innerWidth - 24); pop.style.width = w + "px";
    const x = Math.max(12, Math.min(r.left, innerWidth - w - 12)); pop.style.left = x + "px"; pop.style.top = r.bottom + 8 + "px"; pop.style.maxHeight = "min(640px, " + (innerHeight - r.bottom - 24) + "px)"; pop.style.setProperty("--ox", Math.max(12, r.left + r.width / 2 - x) + "px");
    if (!again) pop.classList.toggle("in", !!moving); pop.hidden = false; vObserve(); mark();
  }
  function closePop() { if (!popFor) return; popFor = null; pop.hidden = true; q(".left").append(files); mark(); }
  pop.addEventListener("click", e => { const r = e.target.closest(".nx-rec"), k = e.target.closest("[data-nx-pk]"); if (r) { openNote(r.dataset.path, { newTab: e.metaKey || e.ctrlKey }); closePop(); } else if (k) { popFor = k.dataset.nxPk; drawPop(popFor); } else if (e.target.closest("[data-nx-new]")) { q("#lhead-act").click(); closePop(); } });
  q("#tree").addEventListener("click", e => { const r = e.target.closest(".row[data-path]"); if (r && !e.target.closest("[data-del]") && popFor && !(e.metaKey || e.ctrlKey)) closePop(); });
  q("#lhead-act").addEventListener("click", () => closePop());
  document.addEventListener("pointerdown", e => { if (popFor && !e.target.closest("#nx-pop, #menu, .modal-back, #search-form, #nx-folders, .toast, .nx-picker")) closePop(); }, true);
  document.addEventListener("keydown", e => {
    if (!popFor || e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape" && q("#menu").hidden && q("#modal").hidden) { closePop(); e.stopPropagation(); return; }
    const inside = pop.contains(e.target) || e.target === input; if (!inside || !/^(ArrowUp|ArrowDown|Enter)$/.test(e.key) || (e.target === input && input.value.trim())) return;
    if (e.key === "Enter" && e.target.tagName === "BUTTON") return;
    const a = [...pop.querySelectorAll(".nx-rec, #tree .row")].filter(x => x.offsetParent), i = a.findIndex(x => x.classList.contains("nx-sel"));
    if (e.key === "Enter") { if (a[i]) { e.preventDefault(); e.stopPropagation(); pressKey(a[i]); const f = a[i].dataset.folder; a[i].click(); if (f) { const n = pop.querySelector('[data-folder="' + CSS.escape(f) + '"]'); if (n) n.classList.add("nx-sel"); } } return; }
    e.preventDefault(); e.stopPropagation(); const j = i < 0 ? (e.key === "ArrowDown" ? 0 : a.length - 1) : Math.max(0, Math.min(a.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))); a.forEach((x, n) => x.classList.toggle("nx-sel", n === j)); if (a[j]) a[j].scrollIntoView({ block: "nearest" });
  }, true);
  // 一個入口: the search box opens the panel; typing turns it into the search list
  // prototype pick "首頁只動地圖": on the map the search box only moves the map; elsewhere an empty search box opens the
  // 資料夾 panel under it. At the panel's top, typing is the usual search; inside a folder it finds names in that folder.
  const entry = () => { const F = NX.folders;
    if (NX.home() && NX.view() === 3) { closePop(); return; }
    if (F.fromBox() && F.depth() > 1) { F.filter(); return; }
    if (input.value.trim()) { closePop(); if (F.fromBox()) F.hide(); return; }
    if (!F.isOpen()) F.show({ box: input }); };
  input.addEventListener("focus", entry); input.addEventListener("click", entry); input.addEventListener("input", entry);
  q("#nx-folders").addEventListener("click", () => { if (popFor) closePop(); NX.folders.toggle(); });   // the 資料夾 panel: folders.js
  // ---- search results: always in the same place as the files
  const ask0 = window.ask;
  window.ask = function (s) { if (!s) return; const p = ask0(s); S.sideTab = "results";
    openPop("results", NX.home() && NX.view() === 3 ? q("#nx-folders") : q("#search-form"), true);
    return p; };
  // ---- one menu for a file, wherever it is listed
  async function moveDialog(p) {
    const root = inJournal(p) ? S.tree.journal : kindOf(p) === "assets" ? S.tree.assets : ROOT(), dirs = new Set([root]); for (const f of S.tree.raw) if (!root || f.path.startsWith(root + "/")) { let d = dirOf(f.path); if (inJournal(f.path) !== inJournal(p)) continue; while (d && d !== root && d.length > root.length) { dirs.add(d); d = dirOf(d); } }
    const to = await pickFolder([...dirs].sort(), dirOf(p), d => d === root ? T("最上層") : notesRel(d)); if (to != null) moveFile(p, to);   // the list and its filter: app.js
  }
  function fileMenu(e, p, row) { e.preventDefault(); e.stopPropagation(); const own = mine(p) && !S.tree.read_only, items = [{ label: T("打開"), fn: () => { openNote(p); closePop(); } }, { label: T("在新分頁打開"), fn: () => openNote(p, { newTab: true }) }];
    if (/\.html?$/i.test(p) && own) items.push({ label: T("轉成筆記"), fn: () => htmlToNote(p) });
    if (own) { items.push(null, { label: T("更改名稱…"), fn: () => renameFile(p) }, { label: T("移動到…"), fn: () => moveDialog(p) }); if (/\.md$/.test(p)) items.push({ label: T("版本紀錄…"), fn: () => showHistory(p) }); items.push({ label: T("刪除…"), danger: true, fn: () => deleteFile(p) }); }
    // a row of the search-results tab: the menu opens as the split button's does, its top-left right under the row, growing from it (the user, 2026-12-12)
    const fr = row && row.closest(".fr-list"), rr = fr && row.getBoundingClientRect();
    if (fr) showMenu(rr.left, rr.bottom + 4, items, [rr.left, rr.bottom], false, row); else showMenu(e.clientX, e.clientY, items, null, true); }
  document.addEventListener("contextmenu", e => { const r = e.target.closest(".nx-rec[data-path], #quick .qi[data-path], #tree .row[data-path], .fr-list .row[data-path], .fp-row[data-path]"); if (r) fileMenu(e, r.dataset.path, r); }, true);
  // ---- settings (the gear) and the vault (the logo): two menus that behave alike
  q("#nx-set").onclick = e => q("#set-btn").onclick(e);
  q("#nx-logo").addEventListener("click", async e => { const b = e.currentTarget, r = b.getBoundingClientRect(); let d; try { d = await api("/api/vaults"); } catch (err) { return; }
    const cur = d.vaults.find(x => x.path === d.current), shown = (cur ? [cur] : []).concat(d.vaults.filter(x => x.exists && x.path !== d.current).slice(0, 3)), twin = n => shown.filter(x => x.name === n).length > 1;
    const items = shown.map(x => ({ label: (x.path === d.current ? "✓ " : "　 ") + x.name + (twin(x.name) ? "（" + (x.path.split("/").slice(-2, -1)[0] || "") + "）" : ""), fn: () => x.path !== d.current && switchVault("/api/vault/open", { path: x.path }), x: x.path !== d.current ? () => forgetVault(x) : null }));   // ×: off the list (app.js forgetVault, 2026-12-10)
    items.push({ label: "　 " + T("其他資料夾…"), fn: () => showStart() }, null, { label: T("在 Finder 中顯示"), fn: () => api("/api/reveal", {}).catch(err => toast(err.message)) });
    showMenu(r.left, r.bottom + 6, items, [r.left, r.bottom], false, b); });
  // ---- AI: asking happens in 知識庫, work shows on the top line
  const sa0 = window.startAgent; window.startAgent = function (t, x) { if (S.tree && !S.tree.read_only) NX.jobTab(); acting = true; const p = sa0(t, x); acting = false; jobOpen = true; job(); return p; };
  const ask1 = window.askAI; let from = false;
  window.askAI = function (s, o, find) { from = !NX.home(); closePop(); return ask1(s, o, find); };
  NX.chat = fresh => { if (acting) return; closePop(); if (!(NX.home() && NX.view() === 3)) { NX.showPlace("wiki"); } NX.chatMode(fresh === true); sync(); };
  // asked inside the conversation on screen: it stays there, with its background. Asked while a note is on screen (alone or
  // beside the map): a new conversation next to it, that note as the background (a journal goes along only when 日記給誰看 lets that AI see it, askAI)
  window.showRight = function (name) { if (name !== "ai" || acting || !S.tree) return; from = false;
    const t = tab(), v = q("#view"), shown = t && v && v.dataset.tab === String(t.id) && (NX.split() || !NX.home());
    const note = shown && t.kind === "note" && t.note && !NX.askCtx ? { path: t.path, title: t.title, private: !!t.note.private } : null;
    const fresh = !!NX.askFresh; NX.askFresh = false;   // asked from the guide: a new conversation, even with one on screen (app.js askAI)
    if (fresh || !(shown && t.kind === "chat" && q("#ph-chat"))) NX.chat(!!note || fresh);
    if (note) { AI.ctx = note; updateAICtx(); }
    if (NX.askCtx) { AI.ctx = NX.askCtx; NX.askCtx = null; updateAICtx(); } };
  document.addEventListener("click", e => { if (e.target.closest("[data-nx-chats]")) { NX.chat(); showChats(); } });
  const ra0 = window.renderAI; window.renderAI = function () { ra0(); job(); };
  const JOB = { starting: T("正在準備…"), planning: T("正在閱讀，規劃怎麼整理…"), planned: T("計畫好了，等你看過"), waiting: T("計畫好了，等你看過"), acting: T("正在整理知識庫…"), done: T("整理好了"), error: T("沒有完成"), cancelled: T("已取消"), stopped: T("已停止") };
  const JOB_REC = { planning: T("AI 正在閱讀兩邊的說法…"), acting: T("AI 正在把衝突記錄到頁面上…"), done: T("記好了") };   // 記下矛盾 (2026-12-09)
  let seenJob = null;
  function job() {
    const t = [...AI.turns].reverse().find(x => x.kind === "agent"), el = q("#nx-job"), chat = !!q("#ph-chat"), last = AI.turns[AI.turns.length - 1] === t;
    const live = t && /starting|planning|acting/.test(t.status), show = t && last && !t.restored && !chat && seenJob !== t;
    // 整理進 Lumen is a page (its conversation tab, home.js NX.jobTab). Away from it, one pill under the top bar says how it
    // goes; pressing it brings the page back (2026-12-07: the strip that dropped the conversation over the screen is gone)
    park(); if (show) { el.hidden = false; el.querySelector("span").textContent = ((t.task === "contradiction" && JOB_REC[t.status]) || JOB[t.status] || T("整理")) + (t.task === "lint" ? T("（檢查知識庫）") : ""); }
    el.classList.toggle("live", !!live); el.classList.toggle("on", !!show); el.dataset.st = t ? t.status : "";   // its circle (one.css, 圈點): working, waiting for you, done
  }
  function park() { const ai = q("#ai"); if (ai.parentElement === q("#nx-job-body")) { q(".right").append(ai); } }
  q("#nx-job > button").addEventListener("click", () => { const t = AI.turns[AI.turns.length - 1]; if (t && !/starting|planning|acting|planned/.test(t.status)) seenJob = t; NX.chat(); job(); });
  // ---- the note: properties in one line, organised state in one line, links at the end
  const pc0 = window.propCard;
  window.propCard = function () {
    const h0 = q("#nx-prop"); if (h0) h0.remove(); pc0(); const c = q("#panel > .prop-card"), head = q("#view > .note-head"), t = tab(); if (!c || !head || !t) return;
    const sum = [...c.querySelectorAll("dl dd")].slice(0, 5).map(x => x.textContent.trim()).filter(Boolean).join(" · ") || (t.propEdit ? T("修改中") : T("沒有屬性"));
    const h = document.createElement("div"); h.id = "nx-prop"; h.className = t.propEdit || t.nxProp ? "open" : ""; h.innerHTML = '<button type="button" class="nx-sum" aria-expanded="' + !!(t.propEdit || t.nxProp) + '"><b>' + T('屬性') + '</b><span></span><i aria-hidden="true">▾</i></button>'; h.querySelector("span").textContent = sum; h.append(c); head.after(h);
    h.querySelector(".nx-sum").addEventListener("click", () => { t.nxProp = !h.classList.contains("open"); h.classList.toggle("open", t.nxProp); h.querySelector(".nx-sum").setAttribute("aria-expanded", t.nxProp); underline(); });
  };
  window.propEdit = on => { const t = tab(); if (!t) return; t.propEdit = on; t.nxProp = true; propCard(); };
  const rp0 = window.renderPanel;
  window.renderPanel = function (p) { rp0(p); dress(); };
  const rv0 = window.renderView; window.renderView = function () { rv0(); dress(); sync(); };
  function dress() {
    if ((NX.home() && !NX.split()) || !tab()) return;
    const l = q('#panel .psec[data-sec="links"]');
    if (l && !l.querySelector(".nx-all")) { const n = l.querySelectorAll(".mention").length; l.classList.add("nx-shut"); l.insertAdjacentHTML("afterbegin", '<button type="button" class="nx-all" aria-expanded="false">' + (n ? KL("還有 {0} 個名稱沒加上連結", n) + " ▾" : T("潛在連結") + " ▾") + "</button>"); }
    if (NX.noteHead) { NX.noteHead(); underline(); return; }
    const o0 = q("#nx-org"); if (o0) o0.remove(); const org = q('#panel .psec[data-sec="organized"]'), head = q("#view > .note-head");
    if (org && org.textContent.trim() && head && panelData && tab().path === panelData.path) { const d = document.createElement("div"), p = panelData; d.id = "nx-org"; d.innerHTML = '<button type="button" class="nx-sum" aria-expanded="false"><b></b><span></span><i aria-hidden="true">▾</i></button><div class="nx-orgb" hidden></div>'; d.querySelector("b").textContent = p.organized ? T("已整理") : T("還沒整理"); d.querySelector("span").textContent = p.organized ? p.organized.source.title : ""; const c = document.createElement("div"); c.innerHTML = org.innerHTML; d.querySelector(".nx-orgb").append(c); (q("#nx-prop") || head).after(d);
      d.addEventListener("click", e => { const a = e.target.closest("[data-path]"), g = e.target.closest("[data-ingest-note]"); if (a) openNote(a.dataset.path, { newTab: e.metaKey }); else if (g) startAgent("ingest", { path: g.dataset.ingestNote }); else if (e.target.closest(".nx-sum")) { const b = d.querySelector(".nx-orgb"); b.hidden = !b.hidden; d.querySelector(".nx-sum").setAttribute("aria-expanded", !b.hidden); underline(); } }); }
    underline();
  }
  document.addEventListener("click", e => { const b = e.target.closest(".nx-all"); if (!b) return; const s = b.parentElement, on = s.classList.toggle("nx-shut"); b.setAttribute("aria-expanded", !on); });
  // ---- names of the knowledge base in the note: the dashed lines and the margin beside the paragraph are assist.js (旁註, 2026-12-09; no card on a name since 2026-12-10)
  let uT = 0;
  function underline() { clearTimeout(uT); uT = setTimeout(() => { if (window.Assist) Assist.tab(); }, 60); }
  NX.underline = underline; NX.pc0 = pc0;
  // ---- writing pages: Lumen by the title, one thing at a time
  const one = () => { const b = q("#pal-body"); if (!b || b._nx) return; const items = [...b.children].flatMap(c => c.classList.contains("nx-morebtn") ? [] : c.id === "pal-c" ? [...c.querySelectorAll(".m-card")] : [c]).filter(x => x.textContent.trim() && !x.classList.contains("jev-off") && !x.classList.contains("nx-keep")).sort((x, y) => (+getComputedStyle(x.closest("#pal-body > *")).order || 0) - (+getComputedStyle(y.closest("#pal-body > *")).order || 0));
    b.querySelectorAll(".nx-more").forEach(x => x.classList.remove("nx-more")); const old = b.querySelector(".nx-morebtn"); b._nx = true; if (old) old.remove();
    if (!b._open) items.slice(1).forEach(x => { x.classList.add("nx-more"); }); const c = b.querySelector("#pal-c"); if (c && !b._open && ![...c.querySelectorAll(".m-card")].some(x => !x.classList.contains("nx-more"))) c.classList.add("nx-more");
    if (items.length > 1) b.insertAdjacentHTML("beforeend", '<button type="button" class="nx-morebtn" aria-expanded="' + !!b._open + '">' + (b._open ? T("只看一句") : KL("還有 {0} 項", items.length - 1) + " ▾") + "</button>"); b._nx = false; };
  document.addEventListener("click", e => { if (e.target.closest(".nx-morebtn")) { const b = q("#pal-body"); b._open = !b._open; one(); } });
  let oneQ = 0; const onePal = new MutationObserver(ms => { for (const m of ms) if (m.target.closest && m.target.closest("#pal-body") && ![...m.addedNodes, ...m.removedNodes].every(n => n.classList && n.classList.contains("nx-morebtn"))) { if (!oneQ) oneQ = setTimeout(() => { oneQ = 0; one(); }, 0); return; } }); for (const x of ["#view", "#home"]) if (q(x)) onePal.observe(q(x), { childList: true, subtree: true });
  function seat() { const m = q("#n-main"), s = q("#pal-lu"); if (!m || !s || s.closest(".nx-th")) return; const h = m.querySelector(".w-title, .j-date, .a-title"); if (!h) return; const d = document.createElement("div"); d.className = "nx-th"; h.before(d); d.append(h, s); }
  for (const x of ["#view", "#home"]) if (q(x)) new MutationObserver(() => seat()).observe(q(x), { childList: true, subtree: true });
  // ---- everything in step
  function sync() {
    if (!S.tree) return; mark(); job(); if (!S.tabs.length || (NX.home() && !NX.split())) underline();
  }
  NX.sync = () => setTimeout(() => { seat(); one(); sync(); }, 0);
  const on0 = window.openNote; window.openNote = function (p, o) { if (!(o && o.background)) remember(p); const r = on0(p, o); sync(); return r; };
  const ac0 = window.activate; window.activate = function (i, pu) { const r = ac0(i, pu); dress(); sync(); return r; };
  const rt0 = window.refreshTree; window.refreshTree = async function () { const r = await rt0(); mark(); return r; };
  addEventListener("resize", () => { if (popFor) closePop(); });
  (async () => { while (!S.tree || !NX.railOrder) await new Promise(r => setTimeout(r, 60)); sync(); })();
  NX.closePop = closePop; NX.go = go; NX.state = () => ({ popFor, here: here(), jobOpen });
})();
