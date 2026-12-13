# Lumen design rules

Rules the user set while building Lumen, checked against the code on 2026-12-13. Each one holds for every part of the app, not only the screen where it came up. A rule with no "Why" is one the user gave no reason for; don't invent one. The comment after each rule keeps the date and the user's words, so a later decision can be told from an older one.

`AGENTS.md` keeps the rules every task needs (Jev's cuts and tiers, the three places, motion timings). This file has the rest. `tools/ui_check.py` checks what code can check; its number is given where it applies.

## Words

- **Interface text is written through the de-AI skills from the first draft** (deai-abby, humanizer-tw, good-writing-tw): never drafted plainly and polished afterwards. One set of terms and one way of phrasing across the app.
  <!-- 2026-12-05 「優化的時候直接根據skill產出文字，不要你寫出來再用skill改」; 2026-12-08 「直接從0重寫…不要agent先寫出來再用skill修」 -->
- **One sentence per feature on the screen; the detail goes into 使用說明** (spec pages J7av and XNM6 → `tools/guide_build.py` → `static/guide/manual*.json`): what Jev or the AI change per feature, costs, limits, token use.
  Why: saves interface space; anyone who wants the detail asks the manual.
  <!-- 2026-12-12 「把jev和ai agent對lumen功能的詳細影響加入到使用手冊那邊，用戶想詳細了解的話去那邊問」 -->
- **zh-TW words** (ui_check BAN):
  - Verbs: 點擊 (not 點 or 點一下), 搜尋 (not the verb 找; 找到 and 沒有找到 as a result are fine), 輸入 (not 打), 閱讀 (not 讀), 新增／更改／刪除 (not 新／改／刪), 會被刪除／會移除 (not 丟掉 or 不見), 儲存 (not 另存 or 存成), 判斷重點 (not 挑重點).
  - Nouns: 看過 (not 走過), 有連結 (not 相連), 另一個頁面 (not 岔路), 衝突／不同說法／記錄 (not 爭議, 矛盾, 記下), 內容 (not 人或概念), 頁面 (never a bare 頁).
  - 設定, never 開關:「可以到「設定」的「一般」更改」.
  - 分割畫面 (左右／上下分割畫面), never 分屏 or 並排. 並排比較, the compare button, is a different thing.
  <!-- 2026-12-12 「「點」都改成「點擊」」「「找」都換成「搜尋」」「「打」改「輸入」、「讀」改「閱讀」…全面套用」「頁面都是「看過」不是「走過」，「相連」都改成「有連結」」「地圖的「岔路」換一個詞」「說明不要用什麼「開關」這種字詞，統一用「設定」」; 2026-12-08 「都改成「分割畫面」」 -->
- **連接 is only for a connection** (Claude Code, ChatGPT, Jev, the network: 連接不上這個網站). Every link between notes, pages and attachments is 連結.
  <!-- 2026-12-12 「只有連接AI的相關說明是「連接」其他是「連結」」 -->
- **The whole vault is 資料夾 / folder / フォルダ / 폴더.** 知識庫 is knowledge base / ナレッジベース / 지식 베이스. Never vault, 保管庫, ノート庫, 보관함 or 筆記庫 (i18n_check).
  <!-- 2026-12-12 「整個資料夾叫「資料夾」」「整個資料夾叫資料夾、英日韓也改名」 -->
- **A sentence names its place and its things.**
  - Never a bare direction: write 「輸入框」 or 「搜尋框」, not 下面, 上面 or 旁邊 (ui_check).
  - Never 「這幾頁」: name the pages, or a place on screen the eye can find.
  - A sentence about what the user typed names the typed things (「沒有一個頁面同時提到 Kant、Hume、robot。」), never 「這 N 件事」.
  - Map captions don't count results: 「最相關的頁面顯示在地圖上。」 The count belongs only in the 列出全部 tab's title.
  Why: be concrete.
  <!-- 2026-12-12 「寫在下面是寫在哪？具體一點」「「下面」指哪裡」「沒有一個頁面同時提到X, Y, Z...(depends on what users enter)」「B：不寫數字，只寫「最接近的在地圖上。」」; 2026-12-08 「是指這頁面上的哪幾頁？」 -->
- **No scores, percentages, points or shares on screen** (0.97, 60 %, 六成, 最高 3 分). Show what Jev judged as words: a suggestion, or a verb such as 「提到」. Show its strength only through jevTier faintness.
  Why: too much filler.
  <!-- 2026-12-08 「百分比不留，改成「提到」」; 2026-12-12 「現在廢話太多」「不要寫分數直接寫具體的建議內容」 -->
- **No token counts or usage estimates on screen** (ui_check rule 5). An estimate that decides whether to ask first still works, silently.
  Why: saves interface space.
  <!-- 2026-12-11 「把lumen關於token用量的說明…全部從介面移除，並把這些token相關內容一起整理進剛剛的lumen使用說明環節，節省介面空間」; 2026-12-12 「判斷照樣保留，只是不再顯示數字」 -->
- **A panel never restates what is already in view**, such as the note's own title at the top of its 旁註.
  <!-- 2026-12-12 「旁注打開不都是旁注那篇筆記？」 -->
- **Jev is connected or not; there is no "this time".** Text about Jev never says 「這次有用 Jev」 or 「這次沒有用 Jev」 (ui_check). Jev has no on/off switch anywhere: it runs whenever it is connected (`jevUsable`).
  Why: Jev is either connected or not, so a "this time" line means nothing.
  <!-- 2026-12-08 「現在只要連接JEV跟沒連接而已，這段話沒意義」「jev只要用戶連上api就是會一直開啟一直使用，取消開關按鈕了」 -->
- **A group of Jev results is labelled exactly 「Jev 語意搜尋」 at every score.** The tier shows only as faintness.
  <!-- 2026-12-12 「統一寫「Jev 語意搜尋」，只用淡色區分」 -->
- **Each service says who bills it.**
  - Claude Code and ChatGPT name their minimum plan (「至少需要 Claude Pro 訂閱」, 「至少需要 ChatGPT Go 方案」) and add 「用量算在你自己的方案裡」.
  - Jev says 「用量透過 API 另外計費，費用付給 TypeSafe」. That sentence is the only interface text allowed to say API (ui_check TECH_OK).
  Why: the user must know they pay extra, and that the money doesn't go to the author.
  <!-- 2026-12-12 「Jev 說明要寫「API」另外計費 跟claude gpt的說明一樣 讓用戶知道他要額外付費（不是付給我）」「統一說明要各自的最低付費方案」 -->
- **A message from Claude Code, ChatGPT or Anthropic** (limits, refusals, errors) reaches the user as one plain sentence in the interface language, never as the provider's English.
  <!-- 2026-12-10 「額度用完時…英文…要不要改成中文？（要）」「「整理進 Lumen」那類工作被安全機制擋下時，也照同樣方式處理？（要）」 -->
- **Shortcuts are written 「⌘ + Enter」**, never the glyph ⌘↵ (ui_check).
  <!-- 2026-12-08 「描述加上command符號+ enter」; 2026-12-12 the user's own sentence 「按 ⌘ + Enter 會問 AI」 -->
- **A name quoted in interface text appears whole inside 「」**, even when it holds its own 「」.
  <!-- 2026-12-09 「還是要加 確保對話名稱完整」 -->
- **Property labels**: `source` = 來源 (never 原文), `published` = 發佈日期, `created` = 建立日期.
  <!-- 2026-12-08 「屬性的「原文」改成「來源」…加上來源的「發佈日期」和「創建日期」」 -->
- **The Simplified Chinese interface is made from the zh-TW strings** by the table in `static/i18n.js`, never translated by hand. 著 becomes 着, except in 著作, 著者, 著名, 原著 and 顯著.
  <!-- 2026-12-09 「簡體介面把「著」統一換成「着」，「著作」這類詞保留…可以」 -->

## Colour and surfaces

- **Every colour comes from a theme token**, set per theme × light/dark in `static/themes.js` and `static/vis.css`. Never a fixed hex or system colour, and never a new colour without the user (ui_check: raw hex in CSS).
  - Input focus: `border-color: var(--go-line)` plus the 3px `--go-line` ring. This is one shared rule in vis.css, and a new input joins its selector list.
  - Headings and captions in the theme colour: `--go-ink`. The Jev and Lumen labels: `--muted`.
  - Dividers inside a frame: `--line-faint`. The frame's edge: `--sf-line`.
  - ×, icons and marks: `currentColor`, `--text`, `--muted`.
  Why: everything follows the chosen theme, in every theme, light and dark.
  <!-- 2026-12-07 「筆記日記的tab匡顏色也要根據主題顏色改變」; 2026-12-08 「這個X對應每個主題顏色更改」; 2026-12-12 「搜尋的這個邊框也按照每一個主題的顏色的淺色和深色主題去改變顏色」「其他輸入框打字時的邊框也改成主題色」「橫線…顏色一樣對應到每個主題和不同的淺深色版本」 -->
- **Every theme and mode, the default included, has exactly one frame colour `--sf-line`.** Every framed surface listed in `FRAMED` (themes.js) uses it.
  - Jev picks it from mixes of the theme's own colours (1.15–2.4:1). Candidates with harmony ≥ 0.8 stay, and the most clearly visible one wins.
  - A new framed surface joins `FRAMED`; it never gets a fixed border colour.
  Why: a frame that sticks out breaks harmony, but it must still be clearly visible.
  <!-- 2026-12-08 「讓每一個主題顏色都有一個屬於自己的統一的匡顏色」「清晰可見不一定要大於0.8選最高的就好」「「預設」主題也照樣改」 -->
- **Pills standing on the map have no coloured ring.** A solid `--panel` and a small shadow set them off. Only 你在這裡 has a fill.
  Why: the ring was louder than anything else on the map.
  <!-- 2026-12-05 「白匡重新設計成融入整體視覺邏輯」; 2026-12-06 「顏色demo都去掉這個匡」 -->
- **Inside a rounded frame, a tint is rounded to match it.** A row or option under the pointer, selected, focused by keyboard or pressed takes `border-radius: calc(var(--sf-r) - var(--sf-in))`, where `--sf-in` is the frame's padding.
  - A row or tab is one shape: an icon in it (×, trash) never gets a hover background of its own; it only changes colour.
  <!-- 2026-12-12 「ui底色邊緣圓角符合外匡，lumen所有ui照這個規則，淡淡的線分界也是」; tab ×: 「照你的改」 -->
- **圈點 is the one mark system** for notes, 旁註, the map and answers.
  - Lines mean links only: solid = linked, dashed = not linked yet.
  - Circles mean progress only: hollow ring = not yet, turning half-ring (`.as-spin`) = working, filled = done.
  - No pulsing dots. Line weight or style never carries another meaning. No ◆ and no ✦ anywhere (ui_check).
  Why: lines were doing too many jobs, and faintness alone is hard to notice.
  <!-- 2026-12-09 「不要用線的元素去區分視覺和操作邏輯」; 2026-12-10 「變淡不容易讓用戶在視覺上察覺」「keep 圈點」; 2026-12-08 「整個 Lumen 都不用 ◆」 -->
- **Check every UI change in every theme of `static/themes.js`, light and dark**, not only the default pair.
  <!-- 2026-12-10 「有些主題色的ui看起來很不清楚…每個主題色都確認」 -->

## Layout

- **Side columns and side text follow the pane's width continuously, every frame** (clamp/calc on the width, like `--as-g` and `--kn`). This covers the 旁註 and the labels beside the map.
  - They never switch at a breakpoint. They keep showing, shrinking and wrapping for as long as they can.
  - A split pane follows exactly the rule of the full window, and a top/bottom split never folds the 旁註.
  <!-- 2026-12-09 「讓旁註可以更窄,就像當初處理地圖左右兩邊的文字一樣」「地圖左右縮到這種程度 旁邊小字都要自是應調整大小保留」; 2026-12-10 「旁註要隨著視窗大小的移動及時調整大小，而不是像現在這樣突然出現」「分頁…應該要和全頁的旁注寬度一樣」 -->
- **The map's layout holds at every size and split.**
  - The centre card stays centred and shrinks (km.css `.fit1`–`.fit6`) rather than overlap anything.
  - The slot under the card never disappears.
  - Typed-thing pills keep their positions relative to each other.
  - The list beside the card moves or shrinks to at least 2 rows plus 「還有 N 個頁面」, but is never dropped.
  - Each page's helper text shows at every map size.
  <!-- 2026-12-11 「窄視窗和上下並排也要正好置中」; 2026-12-12 「下面的補上那塊左右分頁不管多小都不能消失」「上下兩邊的時候，左邊的字不能完全消失」; 2026-12-08 「地圖視窗這樣的寬度還是要顯示輔助文字，左右兩邊都適用…上下兩邊也一樣」 -->
- **No floating box (the AI box, the map card, a menu) runs past the window.** When room is short, it scrolls inside.
  <!-- 2026-12-12 「ai對話匡不能跑到螢幕外面」 -->
- **The capsule's fixed controls (「Lumen」, 上一頁, 下一頁) stay at every width.**
  - With nowhere to go, back and forward stay in place: disabled, no hover tint, opacity .5.
  - A narrow capsule shortens the search box's hint instead, down to the magnifier.
  Why: show the difference visually.
  <!-- 2026-12-09 「前後頁的按鈕要一直存在」; 2026-12-10 「也維持lumen一直存在」; 2026-12-12 「沒有下一頁的時候，下一頁的按鈕還是要在，只是按了沒反應，然後顏色變淡一點在視覺上做區分」 -->
- **A toolbar that runs out of room folds its tools into a Lumen menu**, in a set order (note.js). It never wraps, clips or squeezes a label. A control that is the only way to change a state (給誰看) never goes into ⋯.
  <!-- 2026-12-09 「筆記日記這裡的功能隨著視窗變小做成符合ｌｕｍｅｎ的下拉選單」 -->
- **Notes, journal days and 知識庫 pages share one layout.** What belongs to the page sits in the 旁註 on the right, not under the text.
  - On a 知識庫 page, the recorded conflicts come first.
  - The 旁註 is as tall as the visible pane and stays put while the text scrolls; it scrolls only under the pointer.
  - It shows from the moment the tab opens, wherever the caret is.
  <!-- 2026-12-09 「把最下面的那些內容像旁著一樣放到本體內容的右邊」「分頁剛打開時也顯示旁註」; 2026-12-11 「這部分的內容放旁注最上面」「旁注改和筆記日記ｌｕｍｅｎ頁面同高，滑動的時候固定位置，除非用戶直接滑旁注」 -->
- **Every list beside the map card has a small heading naming what it lists.**
  <!-- 2026-12-08 「左半部的資料上面註明這區塊是什麼資料」 -->
- **The Jev label beside a sentence has that sentence's size and baseline.**
  <!-- 2026-12-12 「Jev 和旁邊的字對其高度 然後一樣大」 -->

## Interaction

- **Anything that opens a new view opens the way a note does**: its own tab, or a full page in full-page mode. This covers 使用說明, an AI answer, 列出全部 and search results.
  - No view answers or lists inside another view's page.
  - A view that is not a page (使用說明, search results) shows nothing of the page before it.
  - Each thing added (web page, file, pasted text, PDF) opens in a new tab of its own, and earlier tabs stay.
  Why: 「符合大原則」「比照標準」.
  <!-- 2026-12-11 「如果用戶開分頁的話說明頁也從分頁打開 符合大原則」; 2026-12-12 「為什麼ai是在同一頁面回答而不是像標準流程開一個新分頁」「列出全部後開一個新的分頁…比照標準」; 2026-12-08 「每次加入一個新檔案或是網頁到筆記時，都要自動開啟一個新的tab」; 2026-12-13 the links of 「Jev」 under the results -->
- **A reload restores exactly what was on screen**: the tabs (conversations too), which one is open, map alone / map with a tab / tab alone, the split, where the map stood, and the back/forward steps. Nothing opens by itself; tabs close only when the user closes them.
  <!-- 2026-12-07 「原本的tab都不要消失，包括agent對話匡，除非用戶自己關掉」; 2026-12-08 「刷新頁面後保持在用戶刷新前的頁面狀態」 -->
- **Every action on the map is its own 上一頁/下一頁 step**: a new centre page, typing, 「換成」, asking from the box. 上一頁 goes back to the earlier words before it goes home. Back and forward glide the way a click does; returning to the map plays its opening bloom (keep-back-forward rule, AGENTS.md › Motion).
  <!-- 2026-12-05 「換中央就算一步每換一次中央的頁，上一頁就能回到它」; 2026-12-12 「歷史要多一步」「按換了robot的input後 返回上一頁直接回到地圖而不是回到剛剛的input」 -->
- **Enter in the map's search box only lights the suggested page.** A page opens on a click, and only ⌘ + Enter asks the AI; with nothing typed, nothing is asked. In the drop-down over a full-screen note, Enter opens the results tab.
  Why: the user chooses, not Lumen; no AI spend by accident.
  <!-- 2026-12-07 「中文輸入完按enter之後不要自動進入最近的一頁 讓用戶自己選擇」「一直按enter也不要打開jev覺得有幫助的頁面，除非用戶選擇」 -->
- **Every Enter handler first returns on `e.isComposing || e.keyCode === 229`.** Confirming an input-method candidate never submits or clears anything.
  Why: Chinese input must behave like English typing.
  <!-- 2026-12-07 「中文輸入的時候，有底線的狀態…按一次enter之後底線消失…再按一次enter」 -->
- **The search box's drop-down appears only over a full-screen note or journal.** Wherever the map shows, typing searches on the map. Help found from the search box shows on the map as a card, the same way a 知識庫 page is found.
  <!-- 2026-12-08 「筆記日記全屏的時候才顯示下拉清單」; 2026-12-12 「search box 搜尋旁注時不要有下拉選單，而是跟讓地圖顯示對應內容的使用說明…整體流程和找其他知識庫的lumen頁一樣」 -->
- **Every "ask the AI" control sends, as background, the page the user sees on that surface** (`K.shown`). `K.cur` is used only when nothing is typed.
  <!-- 2026-12-07 「我按問ai agent應該是要問卡片上的內容」; 2026-12-13 -->
- **A conversation started from 使用說明 gives the AI only guide passages and settings**, for every follow-up too, never notes. Its answers have no 「把回答寫成筆記」.
  <!-- 2026-12-12 「照你的改」 -->
- **Every page, note and journal day has a 問 AI button in its head row.**
  <!-- 2026-12-07 「每個概念筆記日記頁面都要加一個符合lumen視覺邏輯的問ai按鈕」 -->
- **Suggested questions for the AI are at most 3**, built from the open note and the pages the user viewed, never one fixed set.
  <!-- 2026-12-12 「這裡建議的兩個問題要根據用戶看過的頁面和使用習慣提供建議，最多三個」 -->
- **The question and the answer look different.** The question is set like the composer, on a framed `--sf-bg`, sans 15px. The answer stands on the page in `var(--serif)` 16px.
  <!-- 2026-12-07 「用戶輸入的prompt和回答的內容在視覺上有邏輯和uiux的區分」 -->
- **While an answer streams in, the view follows the newest words only when the user is at the bottom.** Away from the bottom, a ↓ button returns and resumes following. Only the streaming block is redrawn.
  <!-- 2026-12-07 「輸出的時候，用戶可以自然的上下移動…底部加一個移動到最底部的按鈕…停在最底部，則視窗隨著輸出內容往下走」 -->
- **Every waiting line uses one component**: spinner and words in one span, in the answer's own column, with 停止 beside it.
  <!-- 2026-12-08 「loading狀態統一和「找相關的頁...」的格式一樣」「位置和uiux樣式和motion effect…一樣」 -->
- **One setting per feature.** 設定 › 一般 › 旁註顯示 is one setting. Off, or in a read-only note, every trace of it goes: the column, the numbers, the dashed underlines and the name finding.
  <!-- 2026-12-09 「「筆記下面顯示」改名成「旁註顯示」」; 2026-12-10 「沒有旁註時，內文虛線都不要」; 2026-12-11 「旁註顯示只有一個開關」 -->
- **「和這頁相連」 lists each page linked in either direction, once**, with its one-line description under the name. 知識庫 pages never list names that aren't linked.
  <!-- 2026-12-10 「每個和這頁相連的的頁面下面要解釋這頁是什麼」; 2026-12-11 「只要lumen裡的一個元素連到另一個…就是互聯了，就要顯示」「Lumen 頁不要列出沒連結的名字」 -->
- **The same object gets the same control wherever it opens.** A journal day always has the one 「給誰看 ▾」.
  <!-- 2026-12-09 「不管日記從哪裡打開，上方工具列都有同一顆「給誰看 ▾」」 -->
- **Every way of sending a journal day to Claude or ChatGPT follows the one 「日記提供給誰」 setting.**
  <!-- 2026-12-09 「2. 照分享設定」 -->
- **A choice that needs Jev is not offered without Jev.** Without Jev, 「自動（Jev 選）」 is gone and the user picks the model and effort.
  <!-- 2026-12-09 「這個沒jev連接時就沒有這個選項，用戶要自己選model and effort」 -->
- **Lumen judges by relevance, never by a fixed count** (letters typed, items, levels) or a hand-written word rule. When work simply takes long, show that it is working; don't cap it.
  <!-- 2026-12-08 「上限用相關性判斷不要用硬性的數量」; 2026-12-09 「不要用3個字的硬性判斷，用相關性」「不要用數字限制，讓用戶知道拆需要時間」「不用加這些硬性條件…用通用的方式」 -->
- **Nothing is cut or refused silently.**
  - When a size limit can't be avoided, Lumen asks in place: 繼續存 (Enter), 不存 (Esc), 以後不提醒, with a setting that brings the question back.
  - When a web page can't be read in full, the source's own signals tell (never a character count), and the user is told what happened plus one way out.
  <!-- 2026-12-09 「先通知用戶，給用戶決定」「加一個「以後不提醒的」按鈕」; 2026-12-08 「不要用硬性的文字數量做判斷，如果遇到任何情況沒辦法完整抓取網站內容要告訴用戶，並提供建議的解決方案」 -->
- **Outside a text field, ⌘Z reopens the last tab closed with ×**, of any kind.
  <!-- 2026-12-09 「叉叉關掉的話我要command+z重新開啟」 -->
- **Esc on a panel running long work stops it and saves nothing.** A click outside only hides the panel, and the work goes on.
  <!-- 2026-12-09 「存網頁時：Esc 會停止；點面板外面則讓它繼續做完…照你的」 -->
- **On the map, the grey description under a page name does what the name does.** Captions that belong to no page (headings, 「還有 N 個頁面」) have no hover, press or pointer.
  <!-- 2026-12-10 「灰字說明要能點」 -->
- **A new note or journal day holds only its title**, with no template headings. There is no 「當成日記」 setting: the journal is where the user writes.
  <!-- 2026-12-07 「新增筆記的預設模板不用這些內容」; 2026-12-12 「不用啊 用戶會自己在日記的區塊裡寫日記啊」 -->
- **Don't add a feature that repeats what the map does** (finding words, related pages, sources). Extend the map instead.
  <!-- 2026-12-10 「先不要做…因為和地圖功能基本完全重複」「這看起來可以被原本地圖的機制完全取代」 -->

## Jev

- **With Jev connected, every judgement in the search box and on the map comes from Jev alone.** That covers search, splitting the typed words, matching words to pages, the slot under the card and walking the map. Local matching runs only without Jev, or when Jev fails.
  <!-- 2026-12-12 「如果有jev直接用jev，不要用lumen本機搜尋」「有開jev用jev 沒有的話用ｌｕｍｅｎ」「全程使用jev判斷不要用lumen」「拆詞用jev」 -->
- **Jev's search scores only 知識庫 pages.** Notes are matched by keyword and listed apart.
  <!-- 2026-12-12 「還是改成jev搜尋時只讀知識庫內容好了，因為筆記在沒有整理的情況下讓jev去搜尋的效果會不會降低？」 -->
- **The 0.8 / 0.2 cuts apply to every score Lumen decides with**, local scores and tables built with Jev included. Nothing under 0.8 is added by hand.
  <!-- 2026-12-09 「分數改成0.8以上」; 2026-12-10 「第一個不硬加」 -->
- **The slot under the map card is 「Jev 覺得最有幫助的頁面」**: Jev's single top page, even under 0.5. When every page is 0.2 or less, nothing goes on the map: no card, no slot.
  <!-- 2026-12-12 「哪怕關聯度只有0.3, 就是找到最高的一個」, then 「都低於0.2的話什麼都不放」 -->
- **In the search box's drop-down, the two faint tiers are .72 and .5**, not the .55 and .32 used elsewhere.
  Why: so the list stays readable.
  <!-- 2026-12-12 「透明度調低一點 這樣下拉選單才看得清楚」 -->
- **Ask Jev only what is still open.** Keep its answers and ask again only when the answer could change. Never resend the same questions in bulk.
  <!-- 2026-12-10 「每次問jev應該精準提問，不是一直重複丟給他一大堆問題」 -->
