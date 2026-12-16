# Lumen

[中文](README.md)

Lumen is a notes app that runs on your own computer. Notes and a journal live in one folder. Paste a link and the web page is saved as a note. PDFs can become notes too.

Connect an AI and it reads your notes and writes knowledge base pages from them. Each note gets a source page. People and ideas get pages of their own, and the pages link to each other. When two sources disagree, the AI records both sides. You ask a question, the AI answers from those pages, and any page it cites opens with a click. The AI writes only to the knowledge base. Your notes are never changed.

## Download

Get the installer from [Releases](https://github.com/ooo07q/lumen-app/releases/latest). No terminal, git or Python needed.

| Computer | File to download |
|---|---|
| Mac with Apple silicon (M1 or later) | the one ending in `_aarch64.dmg` |
| Mac with an Intel processor | the one ending in `_x64.dmg` |
| Windows 10 or 11 | the one ending in `_x64-setup.exe` |

Not sure which Mac you have? Click the Apple menu at the top left and choose About This Mac. "Chip" means Apple silicon; "Processor" means Intel.

Lumen isn't signed with a paid Apple or Microsoft developer certificate, so the system can't tell who made it and blocks it the first time. Follow the steps below to allow it once. After that it opens like any other app.

### macOS

1. Open the downloaded `.dmg` and drag Lumen into the Applications folder.
2. Open Lumen from Applications. macOS says Apple could not verify that Lumen is free of malware: click Done.

   <img src="docs/readme/mac-en-1-blocked.png" width="260" alt="“Lumen” Not Opened, with Move to Trash and Done">

3. Open System Settings → Privacy & Security and scroll down to Security. On the line saying “Lumen” was blocked to protect your Mac, click Open Anyway.

   <img src="docs/readme/mac-en-2-settings.png" width="475" alt="Security in Privacy & Security: “Lumen” was blocked to protect your Mac, with Open Anyway">

4. A dialog asks whether to open “Lumen”: click Open Anyway again.

   <img src="docs/readme/mac-en-3-confirm.png" width="260" alt="Open “Lumen”?, with Move to Trash, Open Anyway and Done">

5. Use Touch ID, or click Use Password… and enter your Mac's password. Lumen opens.

### Windows

1. Open the downloaded `-setup.exe`.
2. When "Windows protected your PC" appears, click More info, then Run anyway.
3. The installer installs for your user account only and needs no administrator rights. Lumen opens when it's done.

<!-- Screenshots (clean Windows): the two screens of step 2 -->

### First launch and updates

- The first time it opens, Lumen downloads the Python it needs, so stay connected to the internet. Later launches don't wait for it.
- On a Mac, if your folder is in Documents, Desktop or Downloads, macOS asks whether Lumen may access it. Click Allow.
- When a new version is out, Lumen asks "A new version is available. Update now?" Click Update and it downloads the new version, installs it and opens again. Click Later and it asks next time.
- The close button only puts Lumen away; it keeps running. On a Mac, click the Lumen icon in the Dock to bring it back; on Windows it is minimised to the taskbar. To quit, press ⌘Q (Ctrl+Q on Windows). If the AI is still working or a note isn't saved, Lumen asks first.

## The three places in a folder

| Place | What it is |
|---|---|
| Notes | your own notes and attachments, including notes made from web pages and PDFs |
| Journal | one entry per day; it opens on today. By default it stays on this computer and goes to no AI |
| Knowledge base | the pages the AI organises, in the folder's `wiki/`; read only |

The folder is an ordinary folder on your computer. A folder that already holds Markdown notes opens in Lumen as it is.

## Connecting an AI and Jev

Click Settings at the top right, then Connect AI…. You sign in on each service's own page, so Lumen never sees your password.

| Service | What it does | Needs | Who bills it |
|---|---|---|---|
| Claude Code | answers questions, organises notes, checks the knowledge base | at least a Claude Pro subscription (Max works too). If Claude Code isn't installed yet, Lumen installs it with Anthropic's official installer | counts against your own Claude plan |
| ChatGPT | the same as Claude Code | at least a ChatGPT Go plan (Plus and Pro work too) | counts against your own ChatGPT plan |
| Jev | searches knowledge base pages by meaning and makes quick, small judgements for Lumen | a TypeSafe key | billed separately through TypeSafe's API, paid to TypeSafe |

AI features need at least one of Claude Code and ChatGPT. Jev is optional: it only returns judgements, writes no text and changes no files. All payments go to Anthropic, OpenAI or TypeSafe, not to Lumen or its author. Lumen itself is free. To see your usage, open Connect AI… and click Manage usage.

With Jev, search, the map and the side notes match by meaning, and when organising a note the AI can read less of the parts that don't matter. The less sure Jev is, the fainter a name and its line, and the least likely results aren't listed. No scores are shown. Without Jev, these match names and keywords only.

- AI only: everything works, but search, the map and the side notes match keywords only, which is much weaker.
- Jev only: search, the map and the side notes work by meaning, but you can't ask the AI or organise notes.
- Neither: writing notes and the journal, saving links as notes, converting PDFs, and browsing the map and links all work. Answering questions, organising and checking the knowledge base need an AI.

## Using Lumen

### The map and search

Lumen opens on the map. The card in the middle is the page you are on. The pages you have seen sit above it, joined by a line, and related pages are listed on both sides. Type a name or a sentence in the search box at the top and the map turns to the pages that match. For a full search, click "Search the knowledge base and notes for everything on …", then "List every page about …". The results open in a new tab.

### Asking the AI

Type a question in the search box and press ⌘ + Enter (Ctrl + Enter on Windows). Lumen gives the related pages and the note you have open to the AI. Each conversation is a tab. You can write an answer into a note, or click Save to the knowledge base. Type @ in the conversation's input box to add more pages for the AI to read.

### Organising a note

Open a note and click Organise into the knowledge base in the row at the top. The AI first reads the note and the related pages, then lists a plan: the note's key points and the pages it will add or update. No file changes at this step.

You read the plan, write any changes in the box under it, and click Start. When the AI is done, it lists every file it added, changed or deleted, with the differences. If you don't like the result, click Undo all. A long note is organised one part at a time. In the folder panel, under To organise, you can tick several notes and queue them, and each plan still waits for your approval.

The knowledge base has a Check button in the folder panel. The AI looks for conflicts, broken links and missing pages, lists a plan, and fixes things only after you agree.

### Side notes, links and PDFs

- Side notes: while you write, the notes on the right follow the paragraph your cursor is in. They show the knowledge base pages it mentions, related notes you wrote before, and a question you could ask. Names with a page but no link yet can all be linked at once; ⌘Z (Ctrl+Z on Windows) undoes that. To hide them, change it under Settings → General.
- Links: paste a link in the search box and press Enter, or use ＋ → Add a web page or file in the folder panel. Lumen reads the page and saves it as a note; the page itself isn't kept. A YouTube video is saved with its title, description and transcript.
- PDFs: drop one into the window or into the attachments, and Lumen turns it into a note in the background. The first time, To organise in the folder panel asks you. Click Convert to notes and Lumen downloads the converter ([uv](https://docs.astral.sh/uv/)), once.

### Who sees the journal

At first the journal goes to no AI. On a journal page, click Provided to and choose Jev, Claude Code and ChatGPT one by one. The journal is never organised into the knowledge base. The first time you open a folder, Lumen lists the folders that look like journals, keeps them from every AI, and asks you to confirm each one. You can change this later under Settings → General.

### Also

Notes, conversations and search results each open in a tab, and the split view button puts the map and a tab side by side. Every save keeps the previous version, so you can compare or restore it. Deleted files go to the Trash. ⌘K (Ctrl+K on Windows) jumps to the search box; ⌘[ and ⌘] (Ctrl+[ and Ctrl+] on Windows) go back and forward.

## Where things are, and what the AI can do

| What | Where |
|---|---|
| Notes, journal, attachments | everything in the folder outside `wiki/` |
| Knowledge base | the folder's `wiki/` |
| Earlier versions, deleted files | the folder's `.lumen/history/` and `.trash/` |
| Settings, sign-ins, caches, error log | Mac: `~/Library/Application Support/Lumen/`; Windows: `%APPDATA%\Lumen\` |

The server runs on this computer only (127.0.0.1), and every read or write needs the access code.

- The AI writes only to `wiki/`. Notes, journal and attachments can't be changed, moved or deleted, and after each run Lumen checks that nothing outside `wiki/` changed.
- The journal reaches an AI only when you choose it under Provided to. Folders kept from AI reach neither Jev nor the AI.
- The AI has no terminal and no web access, only Lumen's fixed tools. It reads no CLAUDE.md in the folder and loads none of your own Claude Code settings.

## Run from source

You need Python 3. On a Mac, the one that comes with the system is fine.

```
git clone https://github.com/ooo07q/lumen-app.git ~/Lumen
python3 ~/Lumen/server.py --open
```

Lumen opens in your browser. The first time, you create a new folder or open one you already have. Later, click "Lumen" at the top left to switch folders. The address printed in the terminal ends with an access code (`http://127.0.0.1:8765/?k=…`). Open it once and that browser remembers it. Without the code, other websites can't read your notes.

| Option | What it does |
|---|---|
| `--vault PATH` | open this folder; without it, Lumen opens the folder used last |
| `--read-only` | read-only mode: notes, journal and knowledge base are never written |
| `--port 8765` | use another port; if it is busy, a free one is picked |
| `--open` | open the browser after starting |

The interface comes in English, 繁體中文, 简体中文, 日本語 and 한국어, and follows the system language. Change it under Settings → Language.

## Credits

The word-frequency and Chinese-conversion data Lumen uses are listed in [CREDITS.md](CREDITS.md). Changes are in [CHANGELOG.md](CHANGELOG.md).
