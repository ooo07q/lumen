#!/usr/bin/env python3
"""A YouTube video's transcript going into its note, from outside (ticket #13). Stdlib only; no network, no Jev, no AI.

  python3 src-tauri/scripts/transcript_test.py

It starts server.py on a fresh app data folder and an empty vault, makes a video note the way saving a YouTube link
does (title, source, the player), and gives it a transcript over HTTP the two ways the page can:
  1. lines read by the desktop app's YouTube window ({lines: [[seconds, text], ...]}): they go under 「字幕」 as
     paragraphs of about 30 seconds, each starting with its moment as a link into the video;
  2. text the person pasted ({text}): it goes under 「字幕」 as it is (the only way in a browser);
that bad input is refused with nothing written, and that when the app could not read a transcript, why goes into the
error record the 使用說明 state check reads (/api/clip/unread), so a YouTube redesign shows there.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WATCH = "https://www.youtube.com/watch?v=arj7oStGLkU"


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


class Lumen:
    def __init__(self, port, key, vault):
        self.base, self.key, self.vault = "http://127.0.0.1:%d" % port, key, vault

    def call(self, path, body, ok=True):
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode(),
                                     headers={"Cookie": "lumen_key=" + self.key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                code, out = r.status, json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            code, out = e.code, json.loads(e.read().decode("utf-8") or "{}")
        if ok and code != 200:
            fail("%s answered %d: %s" % (path, code, out))
        return code, out

    def read(self, rel):
        with open(os.path.join(self.vault, *rel.split("/")), encoding="utf-8") as f:
            return f.read()

    def video_note(self, title):
        """A note like the one saving a YouTube link makes before its transcript is in."""
        _, r = self.call("/api/clip/text", {"title": title, "text": "![](%s)\n\n## 影片說明\n\n一段影片說明。" % WATCH,
                                            "source": WATCH})
        return r["path"]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tmp = tempfile.mkdtemp(prefix="lumen-transcript-")
    app, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(app)
    os.makedirs(vault)
    with open(os.path.join(app, "connect_off.json"), "w") as f:
        f.write('["jev"]')                                  # no Jev calls
    env = dict(os.environ, LUMEN_APP_DIR=app, LUMEN_NO_RECENT="1", LUMEN_NO_BACKGROUND="1", PYTHONIOENCODING="utf-8")
    env.pop("TYPESAFE_API_KEY", None)
    port = free_port()
    logfile = os.path.join(tmp, "server.log")
    log = open(logfile, "w", encoding="utf-8")
    server = subprocess.Popen([sys.executable, os.path.join(REPO, "server.py"), "--port", str(port), "--vault", vault],
                              cwd=REPO, env=env, stdout=log, stderr=subprocess.STDOUT)
    try:
        run(app, vault, port, server, logfile)
    finally:
        server.terminate()
        server.wait(timeout=20)
        log.close()
    if os.path.isdir(os.path.expanduser("~/.Trash")):        # a Mac: to the Trash; elsewhere it stays in the temp folder
        os.replace(tmp, os.path.expanduser("~/.Trash/" + os.path.basename(tmp)))
    print("PASS")


def run(app, vault, port, server, logfile):
    end = time.time() + 60
    while True:
        if server.poll() is not None:
            fail("the server stopped (%s):\n%s" % (server.returncode, open(logfile, encoding="utf-8").read()[-3000:]))
        try:
            lumen = Lumen(port, open(os.path.join(app, "access_key")).read().strip(), vault)
            urllib.request.urlopen(urllib.request.Request(lumen.base + "/api/vaults",
                                                          headers={"Cookie": "lumen_key=" + lumen.key}), timeout=5)
            break
        except OSError:
            if time.time() > end:
                fail("the server did not answer within 60 s")
            time.sleep(0.3)

    # 1. lines from the YouTube window: paragraphs of about 30 seconds, ending at a sentence end (or at 60 seconds)
    rel = lumen.video_note("讀到字幕的影片")
    lines = [[0, "譯者: Adrienne Lin"], [12.4, "大學的時候，"], [19, "我主修政治學。"], [34, "（笑聲）"],
             [41, "計畫本來就應該像這樣"], [70, "結果呢"], [101, "很快啦。"], [3725, "一小時之後。"]]
    lumen.call("/api/clip/transcript", {"path": rel, "lines": lines, "lang": "zh"})
    text = lumen.read(rel)
    want = ("## 字幕\n\n"
            "[00:00](%s&t=0s) 譯者: Adrienne Lin 大學的時候， 我主修政治學。 （笑聲）\n\n"
            "[00:41](%s&t=41s) 計畫本來就應該像這樣 結果呢 很快啦。\n\n"
            "[1:02:05](%s&t=3725s) 一小時之後。\n") % (WATCH, WATCH, WATCH)
    if not text.endswith(want):
        fail("the lines did not become the 字幕 paragraphs:\n%s\n--- wanted the note to end with:\n%s" % (text, want))
    if text.count("## 影片說明") != 1 or "source: " not in text:
        fail("the rest of the note changed:\n" + text)

    # the same in English: the heading follows the language
    rel = lumen.video_note("English video")
    lumen.call("/api/clip/transcript", {"path": rel, "lines": [[3, "Hello there."]], "lang": "en"})
    if not lumen.read(rel).endswith("## Transcript\n\n[00:03](%s&t=3s) Hello there.\n" % WATCH):
        fail("the English heading or the line is wrong:\n" + lumen.read(rel))

    # 2. pasted text goes in as it is
    rel = lumen.video_note("貼上字幕的影片")
    lumen.call("/api/clip/transcript", {"path": rel, "text": "0:00\n第一句\n0:05\n第二句", "lang": "zh"})
    if not lumen.read(rel).endswith("## 字幕\n\n0:00\n第一句\n0:05\n第二句\n"):
        fail("the pasted transcript did not go in as it is:\n" + lumen.read(rel))

    # 3. bad input is refused and nothing is written
    rel = lumen.video_note("沒有字幕的影片")
    before = lumen.read(rel)
    for body in ({"path": rel, "lines": []}, {"path": rel, "lines": [[0, "  "]]}, {"path": rel, "lines": "0 hi"},
                 {"path": rel, "lines": [["x", "hi"]]}, {"path": rel, "lines": [[0]]}, {"path": rel, "lines": [[float("inf"), "hi"]]},
                 {"path": rel, "lines": [[0, "字" * 20001]]}, {"path": rel, "text": ""},
                 {"path": "../outside.md", "lines": [[0, "hi"]]}):
        code, out = lumen.call("/api/clip/transcript", body, ok=False)
        if code != 400 or not out.get("error"):
            fail("%r was not refused: %d %s" % (body, code, out))
    if lumen.read(rel) != before:
        fail("a refused transcript still changed the note:\n" + lumen.read(rel))

    # 4. why the app could not read one: in the error record, in words; anything else is refused
    lumen.call("/api/clip/unread", {"reason": "nobutton"})
    code, out = lumen.call("/api/clip/unread", {"reason": "<script>"}, ok=False)
    if code != 400:
        fail("an unknown reason was not refused: %d %s" % (code, out))
    req = urllib.request.Request(lumen.base + "/api/guide/state", headers={"Cookie": "lumen_key=" + lumen.key})
    errs = json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8"))["errors"]
    if len(errs) != 1 or "顯示轉錄稿" not in errs[0]["why"] or "YouTube" not in errs[0]["why"]:
        fail("the error record does not say why the transcript was not read: %s" % errs)


if __name__ == "__main__":
    main()
