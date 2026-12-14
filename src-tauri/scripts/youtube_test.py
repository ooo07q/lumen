#!/usr/bin/env python3
"""Reading YouTube transcripts in the packaged app's hidden window, with real videos (ticket #13). Needs the network.

  python3 src-tauri/scripts/youtube_test.py src-tauri/target/release/bundle/macos/Lumen.app      (macOS)
  python src-tauri/scripts/youtube_test.py src-tauri/target/release/bundle/nsis/<name>-setup.exe  (Windows: installs it
                                                                       into a temporary folder and uninstalls it after)

The app is opened with LUMEN_READ_TRANSCRIPT (main.rs read_for_test): it reads each video below in a hidden window,
the way the page asks for a saved video's transcript, writes the answers to its app data folder and quits. It checks
that every video with a transcript comes back whole (enough lines, in order, the last one near the end of the video)
and that a video that doesn't exist comes back as an error, not as lines.

Run it before a release and whenever every video asks for a pasted transcript: a failure naming nobutton or norows
means YouTube changed its page and src-tauri/youtube.js needs to follow. Exit 2 means YouTube refused this machine
(blocked or noload for every video, which happens on cloud machines such as GitHub's): that says nothing about
whether reading works, so it isn't a pass.
"""
import json
import os
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import launcher_test as lt                       # the app (or installer) from argv, install() and fail()

# video id, seconds (YouTube's own length), fewest lines, what the first lines hold
VIDEOS = [("arj7oStGLkU", 844, 100, "Tim Urban, TED: 50 caption tracks"),
          ("zjkBMFhNj_g", 3588, 400, "an hour-long talk, automatic captions only"),
          ("jNQXAC9IVRw", 19, 2, "the first YouTube video, 19 seconds"),
          ("kJQP7kiw5Fk", 282, 20, "a music video, lyrics")]
MISSING = "aaaaaaaaaaa"                          # no such video


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tmp = tempfile.mkdtemp(prefix="lumen-youtube-")
    uninstall = lt.install(tmp) if lt.WINDOWS else None
    data = os.path.join(tmp, "data")
    os.makedirs(data)
    want = ",".join("%s:%d" % (v, n) for v, n, _, _ in VIDEOS) + ",%s:60" % MISSING
    env = dict(os.environ, LUMEN_APP_DIR=data, LUMEN_READ_TRANSCRIPT=want)
    started = time.time()
    p = subprocess.Popen([lt.EXE], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        p.wait(timeout=60 * (len(VIDEOS) + 1) + 60)
    except subprocess.TimeoutExpired:
        p.kill()
        lt.fail("the app did not finish reading within %d s" % (time.time() - started))
    finally:
        if uninstall:
            subprocess.run([uninstall, "/S"], timeout=120)
    out = os.path.join(data, "transcript_test.json")
    if not os.path.isfile(out):
        lt.fail("the app wrote no answers (%s)" % out)
    answers = {a["vid"]: a["answer"] for a in json.load(open(out, encoding="utf-8"))}
    print("read in %d s" % (time.time() - started))

    refused, bad = 0, []
    for vid, length, fewest, what in VIDEOS:
        a = answers.get(vid) or {}
        lines = a.get("lines")
        if not lines:
            refused += a.get("error") in ("blocked", "noload")
            bad.append("%s (%s): %s" % (vid, what, a.get("error") or a))
            print("FAIL %s (%s): %s" % (vid, what, a.get("error") or a))
            continue
        stamps = [x[0] for x in lines]
        if len(lines) < fewest or stamps != sorted(stamps) or not all(isinstance(x[1], str) and x[1] for x in lines) \
                or stamps[-1] < length - max(120, length / 5):
            bad.append("%s (%s): %d lines, last at %s of %d s" % (vid, what, len(lines), stamps[-1], length))
            print("FAIL " + bad[-1])
        else:
            print("ok   %s (%s): %d lines, last at %d of %d s" % (vid, what, len(lines), stamps[-1], length))
    m = answers.get(MISSING) or {}
    if m.get("lines") or not m.get("error"):
        bad.append("%s (no such video) came back as %s" % (MISSING, m))
        print("FAIL " + bad[-1])
    else:
        print("ok   %s (no such video): %s" % (MISSING, m["error"]))
    if os.path.isdir(os.path.expanduser("~/.Trash")) and not lt.WINDOWS:
        os.replace(tmp, os.path.expanduser("~/.Trash/" + os.path.basename(tmp)))
    if refused == len(VIDEOS):
        print("YOUTUBE REFUSED THIS MACHINE: no video page loaded, so this run says nothing about reading transcripts "
              "here. Try on a home or office computer.")
        sys.exit(2)
    if bad:
        sys.exit(1)
    print("PASS")


if __name__ == "__main__":
    main()
