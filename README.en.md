# Lumen

[中文](README.md)

Lumen is a notes app that runs on your own computer. You write notes and a journal in one folder; paste a link and
the web page is saved as a note, and PDFs become notes too. Once you connect an AI, it reads your notes and organises
them into knowledge base pages: a source page for each note, a page of its own for each person and idea in it, links
between them, and a record of where two sources disagree. Ask a question and the AI answers from those pages; every
page in the answer opens with a click. The AI writes only to the knowledge base. Your own notes are never changed.

While you edit, headings, bold, lists, checkboxes and tables look like what they are, with no `#` or `**` marks. The
file is still saved as Markdown, and lines you didn't touch stay exactly as they were.

## Download

Get the installer from [Releases](https://github.com/ooo07q/lumen-app/releases/latest). No terminal, git or Python
needed.

| Computer | File to download |
|---|---|
| Mac with Apple silicon (M1 or later) | the one ending in `_aarch64.dmg` |
| Mac with an Intel processor | the one ending in `_x64.dmg` |
| Windows 10 or 11 | the one ending in `_x64-setup.exe` |

Not sure which Mac you have? Choose Apple menu → About This Mac. "Chip" means Apple silicon; "Processor" means Intel.

The first time you open Lumen, your system blocks it. Lumen isn't signed with a paid Apple or Microsoft developer
certificate, so the system can't tell who made it and warns you. Allow it once with the steps below; after that it
opens like any other app.

### macOS

1. Open the downloaded `.dmg` and drag Lumen into the Applications folder.
2. Open Lumen from Applications. macOS says Apple could not verify that Lumen is free of malware: click Done.

   <img src="docs/readme/mac-en-1-blocked.png" width="260" alt="“Lumen” Not Opened, with Move to Trash and Done">

3. Open System Settings → Privacy & Security and scroll down to Security. On the line saying “Lumen” was blocked to
   protect your Mac, click Open Anyway.

   <img src="docs/readme/mac-en-2-settings.png" width="475" alt="Security in Privacy & Security: “Lumen” was blocked to protect your Mac, with Open Anyway">

4. A dialog asks whether to open “Lumen”: click Open Anyway again.

   <img src="docs/readme/mac-en-3-confirm.png" width="260" alt="Open “Lumen”?, with Move to Trash, Open Anyway and Done">

5. Use Touch ID, or click Use Password… and enter your Mac's password. Lumen opens.

### Windows

1. Open the downloaded `-setup.exe`.
2. When "Windows protected your PC" appears, click More info, then Run anyway.
3. The installer installs for your user account only and needs no administrator rights. Lumen opens when it's done.

<!-- Screenshots (clean Windows): the two screens of step 2 -->

### First launch

The first time it opens, Lumen downloads the Python it needs into its own folder, so stay connected to the internet.
Once that's done, later launches don't wait for it.

On a Mac, if your folder is in Documents, Desktop or Downloads, macOS asks whether Lumen may access it: click Allow.

When there's a new version, Lumen asks "A new version is available. Update now?" after it opens. Update downloads it,
installs it and opens Lumen again; Later asks again next time.

## Three places

A folder holds three places, and Lumen keeps them apart:

| Place | What it is |
|---|---|
| Notes | your own notes and attachments, including notes made from web pages and PDFs |
| Journal | one entry per day; it opens on today. By default it stays on this computer and goes to no AI |
| Knowledge base | the pages the AI organises, in the folder's `wiki/`; read only |

The folder is an ordinary folder on your computer. A folder that already holds Markdown notes opens in Lumen as it is.

## Run from source

You can also skip the installer and run Lumen from source. You need Python 3 (on a Mac, the one that comes with the
system is fine). Nothing else to install.

```
git clone https://github.com/ooo07q/lumen-app.git ~/Lumen
python3 ~/Lumen/server.py --open
```

Lumen opens in your browser. The first time, you create a new folder or open one you already have. Later, click
"Lumen" at the top left to switch folders.

The address printed in the terminal carries an access code (`http://127.0.0.1:8765/?k=…`): the start link. Open it
once and that browser remembers it. Without the code, other websites can't reach your notes through your browser.

| Option | What it does |
|---|---|
| `--vault PATH` | open this folder; without it, Lumen opens the folder used last |
| `--read-only` | read-only mode: notes, journal and knowledge base can be read but nothing is written |
| `--port 8765` | use another port; if it is busy, a free one is picked |
| `--open` | open the browser after starting |

The interface comes in English, 繁體中文, 简体中文, 日本語 and 한국어 and follows the system language. Change it under
Settings → Language.

## Connecting an AI and Jev

Click Settings at the top right → Connect AI…. You sign in on each service's own page; Lumen never sees your password.

| Service | What it does | Needs | Who bills it |
|---|---|---|---|
| Claude Code | answers questions, organises notes, checks the knowledge base | a Claude Pro or Max subscription. If Claude Code isn't installed, Lumen installs it with Anthropic's official installer, then sends you to the browser to sign in | counts against your own Claude plan |
| ChatGPT | the same as Claude Code | a ChatGPT Go, Plus or Pro plan | counts against your own ChatGPT plan |
| Jev | searches knowledge base pages by meaning and makes quick small judgements for Lumen | a TypeSafe key | billed separately through TypeSafe's API, paid to TypeSafe |

AI features need at least one of Claude Code and ChatGPT. Jev is optional: it only returns judgements, writes no text
and changes no files. All payments go to Anthropic, OpenAI or TypeSafe, not to Lumen or its author; Lumen itself is
free. To see what you have used, open Connect AI… and click Manage usage.

## What changes with and without them

| Feature | With Jev | Without Jev |
|---|---|---|
| Typing in the search box | when you pause, Jev decides how many things the sentence names and which page each one is, and the map follows | with every letter, Lumen matches names and keywords on this computer |
| The slot under the map card | "Jev: the most helpful page" | "Next": suggested from the links |
| Related pages in the side notes | Jev searches by meaning for the paragraph you are writing | keyword matching only |
| Names in your notes | when a page name is also a common word (apple, idea), Jev reads the sentence and decides whether it means that page | decided on this computer; when unsure, it doesn't count |
| Organising a note | Jev picks out the key passages first so the AI reads less of the rest, then checks the source page for missed points | the AI reads the whole note |
| Notes not organised yet | Jev orders them and says whether each is worth organising | no suggestion |
| Conflicting sources | when the knowledge base is checked, Jev flags pairs of sources that may disagree | no new conflicts are flagged |
| Choosing a model | "Auto" is offered: Jev judges how hard a question or job is and picks the model and thinking effort | no "Auto"; your last choice is used |

The less sure Jev is, the fainter a name and its line; the least likely results aren't listed. No scores are shown.

The AI (Claude Code or ChatGPT) does the reading and writing: answering questions, organising notes, checking the
knowledge base, saving an answer into the knowledge base and recording conflicts. Without an AI, none of these work.

- AI only: everything works, but search, the map and the side notes match keywords only, and are clearly worse.
- Jev only: search, the map and the side notes work by meaning, but you can't ask the AI or organise notes.
- Neither: writing notes and the journal, saving links as notes, converting PDFs, and browsing the map and links all
  work; search matches names and keywords.

## Using Lumen

### The map and search

Lumen opens on the map. The card in the middle is the page you are on; the pages you have seen sit above it, joined by
a line, and related pages are listed on both sides. The home map shows up to four topics, the pages you read most and
where you left off ("The page where you left off").

Type a name or a sentence in the search box at the top and the map turns to the pages that match. When a sentence names
several things ("Nvidia and AI Chips"), each gets its own spot, and the lines meet at the page that discusses them
together. Click the search button on the card for a full search of the knowledge base and your notes, then List every page about … to
open the results in a new tab.

### Asking the AI

Type a question in the search box and press ⌘ + Enter. Lumen first searches the knowledge base for related pages and
gives them to the AI with the note you have open. Each conversation is a tab. When the answer is done, you can write it
into a note, look at a page it mentions on the map, or click Save to the knowledge base. Type @ in the conversation's input
box to add more pages for the AI to read.

### Organising a note

Open a note and click Organise into the knowledge base in the row at the top of the note. It runs in two steps:

1. The AI reads the note and the related knowledge base pages, and writes a plan: the note's key points and the pages
   it will add or update. No file is changed yet.
2. You read the plan, write any changes in the box under it, and click Start. The AI writes the source page and
   updates the related pages, then lists every file it added, changed or deleted, with the differences.

If you don't like the result, Undo all puts the changed pages back and moves the new ones to the Trash. A long note is
organised one part at a time; when a part is done, click to organise the next. Under To organise in the folder
panel you can tick several notes and queue them; each plan still waits for you.

In the folder panel, the knowledge base has a Check button: the AI looks through the whole knowledge base for
conflicts, broken links and missing pages, lists a plan, and fixes things only after you agree.

### Side notes

While you write, the side notes on the right follow the paragraph your cursor is in: the knowledge base pages it
mentions, related pages, related notes you wrote before, and a question you could ask. Names that have a page but no
link yet can all be linked at once, and ⌘Z undoes that in one step. To hide the side notes, change it under Settings →
General.

### Paste a link, save it as a note

Paste a link in the search box and press Enter, or use ＋ → Add a web page or file in the folder panel. Lumen reads
the page and saves it as a note; the page itself isn't kept. A YouTube video is saved with its title, description and
transcript. A link saved before opens the note you already have.

Drop a PDF into the window or into the attachments and Lumen turns it into a note in the background. Before the first
one, To organise in the folder panel asks you; click Convert to notes and Lumen downloads the converter
([uv](https://docs.astral.sh/uv/), into Lumen's own app folder, once).

### Who sees the journal

At first the journal goes to no AI. On a journal page, click Provided to and choose Jev, Claude Code and ChatGPT one
by one. The journal is never organised into the knowledge base. The first time you open a folder, Lumen lists the
folders that look like journals, keeps them from every AI, and asks you to confirm each one; change this later under
Settings → General, where you can also add folders of your own.

### Also

- Tabs and split view: notes, conversations and search results each open in a tab. The split view button puts the map
  and a tab side by side, left and right or top and bottom.
- Folder panel: recently viewed, journal, notes, attachments and knowledge base, one level at a time.
- Earlier versions: every save keeps the previous version, to compare or restore. Deleted files go to the Trash and
  can be restored.
- Help: ask the search box how Lumen works ("how do I share the journal with Claude Code") and the map's card turns
  into the matching help page.
- Keyboard: ⌘K jumps to the search box; ⌘[ and ⌘] go back and forward, as does a two-finger swipe.

## Where things are

| What | Where |
|---|---|
| Notes, journal, attachments | everything in the folder outside `wiki/` |
| Knowledge base | the folder's `wiki/` |
| Earlier versions | the folder's `.lumen/history/` |
| Deleted files | the folder's `.trash/` (restorable) |
| Settings, sign-ins, caches, error log | Mac: `~/Library/Application Support/Lumen/`; Windows: `%APPDATA%\Lumen\` |

The server runs on this computer only (127.0.0.1), and every read or write needs the access code.

## What the AI can and can't do

- It writes only to the knowledge base (`wiki/`). Your notes, journal and attachments can't be changed, moved or
  deleted; after each run Lumen checks that nothing outside `wiki/` changed.
- It can't read the journal unless you chose it under Provided to. Folders kept from AI reach neither Jev nor the AI.
- It has no terminal and no web access, only Lumen's fixed tools.
- It reads no CLAUDE.md in the folder and loads none of your own Claude Code settings.

## Credits

The word-frequency and Chinese-conversion data Lumen uses are listed in [CREDITS.md](CREDITS.md); changes are in
[CHANGELOG.md](CHANGELOG.md).
