#!/usr/bin/env python3
"""Notes in subfolders, from outside (ticket #7). Stdlib only; no network, no Jev, no AI.

  python3 src-tauri/scripts/paths_test.py

It starts server.py on a fresh app data folder and a fresh vault whose notes sit two folders deep, with a knowledge base
page drawn from one of them and a concept page, and asks it over HTTP the way the page does. It checks that
  1. no answer holds a \\ anywhere (the vault's own text has none, so any \\ is a Windows path leaking out);
  2. the note list, the map and a note's side panel name the notes by their folder paths, and the source page is
     matched to the note it was drawn from (its source_path);
  3. a note moves into another folder, and is listed there;
  4. a note renamed in Lumen keeps its identity, and a [[folder/name]] link to it is rewritten;
  5. a note renamed outside Lumen is found again by its identity (/api/changes: moved, and the moves log);
  6. the folder browser answers; on Windows it lists the drives above each drive's root.
On a Mac this shows that nothing changed there; only a run on Windows shows the Windows paths are right.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WIN = os.name == "nt"
NOTES = {
    "書/章節/甲.md": "# 甲\n\n連到 [[乙]] 和 [[書/其他/丙]]。\n",
    "書/其他/丙.md": "# 丙\n\n一段文字。\n",
    "筆記/乙.md": "# 乙\n\n另一段文字。\n",
    "wiki/sources/甲.md": "---\ntype: source\ntitle: 甲\ncreated: 2026-12-14\nupdated: 2026-12-14\nsummary: 甲的摘要\n"
                          "source_path: \"書/章節/甲.md\"\n---\n\n# 甲\n\n講到 [[概念]]。\n",
    "wiki/concepts/概念.md": "---\ntype: concept\ntitle: 概念\ncreated: 2026-12-14\nupdated: 2026-12-14\nsummary: 一個概念\n"
                             "---\n\n# 概念\n\n出自 [[甲]]。\n",
}


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


NOT_PATHS = {"diary"}                  # /api/tree's diary: the regular expressions a journal's names are read with


def backslashes(x, where=""):
    """Every place in this JSON holding a \\ (as 'key.key[i]: value')."""
    if isinstance(x, dict):
        return [b for k, v in x.items() if k not in NOT_PATHS
                for b in backslashes(k, where + "{key}") + backslashes(v, where + "." + str(k))]

    if isinstance(x, list):
        return [b for i, v in enumerate(x) for b in backslashes(v, "%s[%d]" % (where, i))]
    return ["%s: %r" % (where, x)] if isinstance(x, str) and "\\" in x else []


class Lumen:
    def __init__(self, port, key):
        self.base, self.key = "http://127.0.0.1:%d" % port, key

    def call(self, path, body=None, ok=True):
        req = urllib.request.Request(self.base + path, headers={"Cookie": "lumen_key=" + self.key},
                                     data=None if body is None else json.dumps(body).encode())
        if body is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                code, out = r.status, json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            code, out = e.code, json.loads(e.read().decode("utf-8") or "{}")
        bad = backslashes(out)
        if bad:
            fail("%s answered with \\ in it:\n  %s" % (path, "\n  ".join(bad[:10])))
        if ok and code != 200:
            fail("%s answered %d: %s" % (path, code, out))
        return out

    def get(self, url, **q):
        return self.call(url + ("?" + urllib.parse.urlencode(q, doseq=True) if q else ""))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tmp = tempfile.mkdtemp(prefix="lumen-paths-")
    app, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(app)
    with open(os.path.join(app, "connect_off.json"), "w") as f:
        f.write('["jev"]')                                  # no Jev calls
    for rel, text in NOTES.items():
        full = os.path.join(vault, *rel.split("/"))
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as f:
            f.write(text)
    os.makedirs(os.path.join(vault, "journal"))
    os.makedirs(os.path.join(vault, "Attachments"))
    env = dict(os.environ, LUMEN_APP_DIR=app, LUMEN_NO_RECENT="1", LUMEN_NO_BACKGROUND="1", PYTHONIOENCODING="utf-8")
    env.pop("TYPESAFE_API_KEY", None)
    port = free_port()
    log = open(os.path.join(tmp, "server.log"), "w", encoding="utf-8")
    server = subprocess.Popen([sys.executable, os.path.join(REPO, "server.py"), "--port", str(port), "--vault", vault],
                              cwd=REPO, env=env, stdout=log, stderr=subprocess.STDOUT)
    try:
        run(app, vault, port, server, os.path.join(tmp, "server.log"))
    finally:
        server.terminate()
        server.wait(timeout=20)
        log.close()
    if os.path.isdir(os.path.expanduser("~/.Trash")):        # a Mac: to the Trash; elsewhere it stays in the temp folder
        os.replace(tmp, os.path.expanduser("~/.Trash/" + os.path.basename(tmp)))

    print("PASS" + ("" if WIN else " (not Windows: this shows nothing changed here, not that Windows works)"))


def run(app, vault, port, server, logfile):
    end = time.time() + 60
    while True:
        if server.poll() is not None:
            fail("the server stopped (%s):\n%s" % (server.returncode, open(logfile, encoding="utf-8").read()[-3000:]))

        try:
            key = open(os.path.join(app, "access_key")).read().strip()
            lumen = Lumen(port, key)
            lumen.get("/api/vaults")
            break
        except (OSError, ValueError):
            if time.time() > end:
                fail("the server did not answer within 60 s")
            time.sleep(0.3)

    # 2. the note list, the map, the side panel
    tree = lumen.get("/api/tree")
    raw = {r["path"]: r for r in tree["raw"]}
    for rel in ("書/章節/甲.md", "書/其他/丙.md", "筆記/乙.md"):
        if rel not in raw:
            fail("the note list lacks %s (it has %s)" % (rel, sorted(raw)))
    if not raw["書/章節/甲.md"]["done"]:
        fail("書/章節/甲.md is not matched to the page drawn from it (source_path)")
    pages = {p["path"] for p in tree["pages"]}
    if not {"wiki/sources/甲.md", "wiki/concepts/概念.md"} <= pages:
        fail("the page list lacks the knowledge base pages (it has %s)" % sorted(pages))
    if tree["journal"] != "journal" or tree["assets"] != "Attachments":
        fail("journal/attachments folders: %r, %r" % (tree["journal"], tree["assets"]))
    print("ok  2a. note list: notes and pages by folder path; 甲 is matched to its source page")
    graph = lumen.get("/api/home/graph")
    if "wiki/concepts/概念.md" not in json.dumps(graph, ensure_ascii=False):
        fail("the map lacks wiki/concepts/概念.md: %s" % graph)
    node = lumen.get("/api/home/node", path="wiki/concepts/概念.md")
    src = [s for s in node["sources"] if s["title"] == "甲"]
    if not src or src[0]["path"] != "wiki/sources/甲.md" or src[0]["notes"] != ["書/章節/甲.md"]:
        fail("the map's card for 概念 does not lead to 甲 and its note: %s" % node["sources"])
    print("ok  2b. map: 概念 grew from wiki/sources/甲.md, drawn from 書/章節/甲.md")
    panel = lumen.get("/api/panel", path="書/章節/甲.md")
    if not panel.get("organized") or panel["organized"]["source"].get("path") != "wiki/sources/甲.md":
        fail("the side panel of 書/章節/甲.md does not show its source page: %s" % panel.get("organized"))
    lumen.get("/api/panel", path="wiki/sources/甲.md")
    print("ok  2c. side panel: 書/章節/甲.md shows wiki/sources/甲.md")

    # 3. a move into another folder
    moved = lumen.call("/api/move", {"path": "筆記/乙.md", "dir": "書/其他"})
    if moved.get("path") != "書/其他/乙.md":
        fail("the move answered %s" % moved)
    if "書/其他/乙.md" not in {r["path"] for r in lumen.get("/api/tree")["raw"]}:
        fail("the moved note is not listed in its new folder")
    print("ok  3. 筆記/乙.md moved to 書/其他/乙.md")

    # 4. a rename in Lumen: same identity, the [[folder/name]] link follows
    fid = lumen.get("/api/note", path="書/其他/丙.md")["fid"]
    if not fid:
        fail("書/其他/丙.md has no identity")
    ren = lumen.call("/api/rename", {"path": "書/其他/丙.md", "name": "丁"})
    if ren.get("path") != "書/其他/丁.md":
        fail("the rename answered %s" % ren)
    after = lumen.get("/api/note", path="書/其他/丁.md")
    if after["fid"] != fid:
        fail("the renamed note's identity changed: %s -> %s" % (fid, after["fid"]))
    text = lumen.get("/api/note", path="書/章節/甲.md")["text"]
    if "[[書/其他/丁]]" not in text:
        fail("the link to the renamed note was not rewritten: %r" % text)
    print("ok  4. 丙 renamed to 丁 in Lumen: same identity, [[書/其他/丁]] rewritten")

    # 5. a rename outside Lumen: found again by identity
    fid = lumen.get("/api/note", path="書/章節/甲.md")["fid"]
    lumen.get("/api/changes")                               # a look before the rename, as the page polls
    os.rename(os.path.join(vault, "書", "章節", "甲.md"), os.path.join(vault, "書", "章節", "甲二.md"))
    ch = lumen.get("/api/changes", path="書/章節/甲.md", fid=fid)
    if ch["moved"].get("書/章節/甲.md") != "書/章節/甲二.md":
        fail("a note renamed outside Lumen was not found by its identity: moved = %s" % ch["moved"])
    if ["書/章節/甲.md", "書/章節/甲二.md"] not in [x[1:] for x in ch["moves"]["log"]]:
        fail("the moves log lacks the rename: %s" % ch["moves"]["log"])
    print("ok  5. 甲 renamed to 甲二 outside Lumen: found by its identity, in the moves log")

    # 6. the folder browser
    vs = lumen.get("/api/vaults")
    home = lumen.get("/api/browse", path=vs["home"])
    if not home.get("root") or home.get("drive"):
        fail("the home folder is not a root of the browser, or is taken for a drive: %s" % home)
    if WIN:
        top = lumen.get("/api/browse", path=":drives")
        names = [f["name"] for f in top["folders"]]
        sysdrive = os.environ.get("SYSTEMDRIVE", "C:").upper()
        if sysdrive not in names:
            fail("the drives list lacks %s: %s" % (sysdrive, names))
        root = lumen.get("/api/browse", path=sysdrive + "/")
        if root.get("parent") != ":drives" or not root.get("root") or not root.get("drive"):
            fail("%s/ is not a drive's top leading up to the drives list: %s" % (sysdrive, root))
        if home.get("drive") or not top.get("drives"):
            fail("the home folder is taken for a drive, or the drives list is not marked: %s / %s" % (home.get("drive"), top.get("drives")))
        print("ok  6. folder browser: drives %s; %s/ leads up to them" % (names, sysdrive))
    else:
        print("ok  6. folder browser: the home folder answers (drives are Windows only)")


if __name__ == "__main__":
    main()
