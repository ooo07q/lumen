#!/usr/bin/env python3
"""Lumen's child processes, on this system (tickets #8 and #25). Stdlib only; no network, no Jev, no AI.

  python3 src-tauri/scripts/procs_test.py

It loads server.py on a fresh app data folder and a fresh vault (a short note two folders deep, two knowledge base
pages) and checks that
  1. the tools process answers the way NotesTools drives it: initialize, tools/list, outline, search (#25);
  2. lean_context, the step 「Jev 判斷重點、搜尋相關的頁面」 of 「AI 整理」 with Jev off (outline in one tools process,
     search in a second one at the same time), ends and finds the related page (#25);
  3. stopping a run (kill_proc) stops the process and what it started, a grandchild included, also when the process
     itself has ended (#8);
  4. open, show in folder, the terminal sign-in and both installers use the system's own ways: checked for Windows,
     the Mac and other systems alike, by the commands they would run (#8; nothing is opened or installed).
Every wait has a limit. A tools process that hangs writes where it waits (faulthandler) and the test prints it, with
where the test itself waits.
"""
import faulthandler
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WIN = os.name == "nt"
NOTE = "書/章節/習慣的力量.md"
FILES = {
    NOTE: "# 習慣的力量\n\n習慣由提示、慣性行為和獎賞組成。改變習慣要保留提示和獎賞，換掉中間的行為。\n",
    "wiki/concepts/習慣迴路.md": "---\ntype: concept\ntitle: 習慣迴路\ncreated: 2026-12-14\nupdated: 2026-12-14\n"
                                "summary: 提示、慣性行為、獎賞\n---\n\n# 習慣迴路\n\n習慣由提示、慣性行為和獎賞組成。\n",
    "wiki/concepts/睡眠.md": "---\ntype: concept\ntitle: 睡眠\ncreated: 2026-12-14\nupdated: 2026-12-14\n"
                            "summary: 睡眠和記憶\n---\n\n# 睡眠\n\n睡眠讓記憶穩定。\n",
}
LIMIT = 60          # seconds for any one step; on a Mac each takes well under 5
TMP = tempfile.mkdtemp(prefix="lumen-procs-")
DUMPS = os.path.join(TMP, "dumps")


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def show_dumps():
    for f in sorted(os.listdir(DUMPS)) if os.path.isdir(DUMPS) else []:
        text = open(os.path.join(DUMPS, f), encoding="utf-8", errors="replace").read().strip()
        if text:
            print("---- tools process %s: where it waits\n%s" % (f, text[-4000:]))


def within(name, fn):
    """fn() in a thread, at most LIMIT seconds; on a hang, where everything waits."""
    box = {}

    def run():
        try:
            box["r"] = fn()
        except BaseException as e:            # noqa: BLE001 - reported below
            box["e"] = e
    t = threading.Thread(target=run, daemon=True)
    t0 = time.time()
    t.start()
    t.join(LIMIT)
    if t.is_alive():
        print("---- this test: where it waits")
        faulthandler.dump_traceback(all_threads=True)
        show_dumps()
        fail("%s did not end in %d s" % (name, LIMIT))
    if "e" in box:
        show_dumps()
        fail("%s: %r" % (name, box["e"]))
    print("ok   %s (%.1f s)" % (name, time.time() - t0))
    return box.get("r")


def alive(pid):
    if WIN:
        out = subprocess.run(["tasklist", "/FI", "PID eq %d" % pid, "/NH"], capture_output=True, text=True,
                             errors="replace").stdout
        return str(pid) in out.split()
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:                                       # a zombie (exited, not yet reaped) counts as gone
        st = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        return bool(st) and not st.startswith("Z")
    except OSError:
        return True


def gone(pid, secs=10):
    end = time.time() + secs
    while time.time() < end:
        if not alive(pid):
            return True
        time.sleep(0.2)
    return False


# ---------------------------------------------------------------- setup: a fresh vault and app data, server loaded
app, vault = os.path.join(TMP, "data"), os.path.join(TMP, "vault")
os.makedirs(app)
os.makedirs(DUMPS)
with open(os.path.join(app, "connect_off.json"), "w") as f:
    f.write('["jev"]')
shutil.copytree(os.path.join(REPO, "scaffold"), vault, ignore=shutil.ignore_patterns(".DS_Store", ".gitkeep"))
for rel, text in FILES.items():
    os.makedirs(os.path.dirname(os.path.join(vault, rel)), exist_ok=True)
    with open(os.path.join(vault, rel), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
os.environ.update(LUMEN_APP_DIR=app, LUMEN_NO_RECENT="1", LUMEN_NO_BACKGROUND="1")
os.environ.pop("TYPESAFE_API_KEY", None)
sys.argv = [os.path.join(REPO, "server.py")]
sys.path.insert(0, REPO)
os.chdir(REPO)
import server   # noqa: E402
import connect  # noqa: E402
server.open_vault(vault)

# the tools process as the app starts it, with a hang dump every 20 s into DUMPS (faulthandler, then agent_mcp.py)
wrap = os.path.join(TMP, "agent_mcp_wrap.py")
with open(wrap, "w", encoding="utf-8") as f:
    f.write("import faulthandler, os, runpy, sys\n"
            "f = open(os.path.join(%r, 'pid-%%d.txt' %% os.getpid()), 'w')\n"
            "faulthandler.dump_traceback_later(20, repeat=True, file=f)\n"
            "sys.argv = [%r]\n"
            "runpy.run_path(%r, run_name='__main__')\n" % (DUMPS, server.MCP_SCRIPT, server.MCP_SCRIPT))
server.MCP_SCRIPT = wrap


def job():
    return {"id": "procs", "task": "ingest", "mode": "lean", "path": NOTE, "jev": False, "whole": False, "part": None,
            "stopped": False, "model": "haiku", "effort": "low"}


# ---------------------------------------------------------------- 1. the tools process, step by step (#25)
env = dict(server.mcp_env(job(), "plan"), LUMEN_AGENT_FILES="1")
t = within("tools process starts (initialize, tools/list)", lambda: server.NotesTools(env, job()))
try:
    out, err = within("outline {file, hits}", lambda: t.call("outline", {"file": NOTE, "hits": True}))
    if err or not out.startswith(NOTE + ": ~"):
        fail("outline: %r" % out[:300])
    out, err = within("search", lambda: t.call("search", {"query": "習慣 提示 獎賞", "n": 10}))
    if err or "習慣迴路" not in out:
        fail("search: %r" % out[:300])
    # Jev not connected: read gives the note as it is, Jev never asked (it was, whenever a key file existed)
    out, err = within("read, Jev not connected", lambda: t.call("read", {"path": NOTE}))
    if err or "Jev" in out or "改變習慣" not in out:
        fail("read with Jev not connected: %r" % out[:300])
finally:
    t.close()

# ---------------------------------------------------------------- 2. lean_context: two tools processes at once (#25)
# Jev not connected: the note goes whole and Jev is never asked (with no key it exited, which ended the job's thread:
# planning forever on the Windows runner). Its key file is moved out of reach, so a call would fail the test.
server.jev.KEY_FILE = os.path.join(TMP, "no-jev-key")
ctx = within("lean_context (outline and search at the same time)", lambda: server.lean_context(job()))
for want in ("# The outline for the note", "# The note `%s` (~" % NOTE, " tokens; whole)", "改變習慣",
             "wiki/concepts/習慣迴路.md"):
    if want not in ctx:
        fail("lean_context lacks %r:\n%s" % (want, ctx[:1500]))

# ---------------------------------------------------------------- 3. stopping a run stops its whole tree (#8)
# a parent that starts a child and says its id, as Claude Code starts the tools process
CHILD = "import subprocess, sys, time; c = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)']);" \
        " print(c.pid, flush=True); time.sleep(120)"
p = connect.start_tree([sys.executable, "-c", CHILD], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True)
kid = int(within("a process with a child starts", p.stdout.readline).strip())
server.kill_proc(p)
if not gone(p.pid) or not gone(kid):
    fail("after kill_proc: parent %s, child %s" % ("alive" if alive(p.pid) else "gone", "alive" if alive(kid) else "gone"))
p.wait(timeout=10)
print("ok   kill_proc stops the process and its child")

# the parent has ended, its child goes on (on Windows taskkill /T can't find it then; the job object can)
p = connect.start_tree([sys.executable, "-c", CHILD.rsplit("time.sleep(120)", 1)[0] + "pass"],
                       stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True)
kid = int(within("a process that leaves a child behind starts", p.stdout.readline).strip())
p.wait(timeout=10)
if not alive(kid):
    fail("the child ended with its parent: this case is not tested")
connect.kill_tree(p)
if not gone(kid):
    fail("kill_tree left the child of an ended process")
print("ok   kill_tree stops what an ended process left behind")

j = job()
t = within("a run's tools process starts", lambda: server.helper(j, env))
tp = t.proc.pid
j["stopped"] = True
server.kill_proc(t.proc)
if not gone(tp):
    fail("the tools process outlived kill_proc")
t.close()
print("ok   kill_proc stops a tools process")

# ---------------------------------------------------------------- 4. the system's own ways, as commands (#8)
real = connect.SYSTEM
try:
    target = os.path.join(vault, "書", "章節", "習慣的力量.md")
    connect.SYSTEM = "windows"
    if connect.open_cmd(target) != ("startfile", target):
        fail("Windows open: %r" % (connect.open_cmd(target),))
    if connect.open_cmd(target, reveal=True) != 'explorer /select,"%s"' % os.path.normpath(target):
        fail("Windows show in folder: %r" % connect.open_cmd(target, reveal=True))
    for tool, url in (("claude", "https://claude.ai/install.ps1"), ("uv", "https://astral.sh/uv/install.ps1")):
        c = connect.install_cmd(tool)
        if c[0] != "powershell" or not c[-1].endswith("irm %s | iex" % url) or "UTF8" not in c[-1]:
            fail("Windows %s installer: %r" % (tool, c))
    uname = getattr(os, "uname", None)
    if uname:
        del os.uname                          # Windows has none: _curl_home must not ask
    try:
        if connect._curl_home() is not None:
            fail("_curl_home on Windows")
    finally:
        if uname:
            os.uname = uname
    connect.SYSTEM = "mac"
    if connect.open_cmd(target) != ["open", target] or connect.open_cmd(target, True) != ["open", "-R", target]:
        fail("Mac open: %r %r" % (connect.open_cmd(target), connect.open_cmd(target, True)))
    if connect.install_cmd("claude") != ["/bin/bash", "-c", "curl -fsSL https://claude.ai/install.sh | bash"] or \
            connect.install_cmd("uv") != ["/bin/sh", "-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"]:
        fail("Mac installers: %r %r" % (connect.install_cmd("claude"), connect.install_cmd("uv")))
    connect.SYSTEM = "other"
    if connect.open_cmd(target, True) != ["xdg-open", os.path.dirname(target)]:
        fail("other systems, show in folder: %r" % connect.open_cmd(target, True))
finally:
    connect.SYSTEM = real
print("ok   open, show in folder and installers per system")

# the terminal sign-in writes the system's own file and opens it (the opening itself is recorded, not done)
opened = []
real_open, real_bin = connect.open_with_system, connect.claude_bin
connect.open_with_system = lambda path, reveal=False: opened.append(path) or ""
connect.claude_bin = lambda: os.path.join(TMP, "Claude Code", "claude.exe" if WIN else "claude")
try:
    code, _ = connect.claude_terminal()
    want = "Claude login.cmd" if WIN else "Claude login.command"
    if code != 200 or [os.path.basename(x) for x in opened] != [want]:
        fail("terminal sign-in: %s %r" % (code, opened))
    text = open(opened[0], encoding="utf-8").read()
    want = '"%s" auth login --claudeai' % connect.claude_bin() if WIN else "auth login --claudeai"
    if want not in text:
        fail("terminal sign-in file: %r" % text)
finally:
    connect.open_with_system, connect.claude_bin = real_open, real_bin
    connect.CLAUDE_JOB.update({"kind": None, "status": "idle", "proc": None, "terminal": False})
print("ok   terminal sign-in file: %s" % os.path.basename(opened[0]))

shutil.rmtree(TMP, ignore_errors=True)
print("PASS")
