"""The note list's cache (server.py tree_scan) must give the same /api/tree as a fresh scan, also after notes were
added, renamed, moved or deleted while Lumen was closed.  Run: python3 tools/tree_cache_test.py  (prints 0 when all pass).
Works in a scratch folder only; the data folder is a scratch one too."""
import os, sys, json, shutil, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
SCR = tempfile.mkdtemp(prefix="lumen-treetest-")
os.environ["LUMEN_APP_DIR"] = os.path.join(SCR, "app")
VAULT = os.path.join(SCR, "vault")
sys.argv = ["server.py", "--port", "0"]
sys.path.insert(0, os.path.dirname(HERE))
import server

fails = []


def put(rel, text="# t\nbody\n"):
    p = os.path.join(VAULT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w", encoding="utf-8").write(text)


def settle():
    time.sleep(2.2)          # the cache trusts a folder only once its change is older than 2 s


def fresh_tree():
    server.TREE_CACHE_ON = False
    try:
        return json.dumps(server.api_tree({}), sort_keys=True)
    finally:
        server.TREE_CACHE_ON = True


LISTED = []
_orig_list = server._list_folder
server._list_folder = lambda rel, inraw: (LISTED.append(rel), _orig_list(rel, inraw))[1]


def legacy_same(label):
    """The list is what the plain walks of wiki.py and server.py find."""
    v = server.V.fresh()
    notes, att, _, _ = server.tree_scan([p.rel for p in v.pages])
    ok = sorted(notes) == sorted(r for r in server.wiki.raw_files() if r.endswith(".md")) and att == server.attachment_files()
    if not ok:
        fails.append(label + " (plain walk)")
    print(("ok   " if ok else "FAIL ") + label + " (plain walk)")


def check(label, restart=True, listed=None):
    if restart:
        server.tree_forget()                  # a new launch: nothing in memory, the saved file stays
        server.open_vault(VAULT)
    LISTED.clear()
    got = json.dumps(server.api_tree({}), sort_keys=True)
    seen = sorted(LISTED)
    want = fresh_tree()
    ok = got == want and (listed is None or seen == listed)
    if not ok:
        fails.append(label)
    print(("ok   " if ok else "FAIL ") + label + ("" if listed is None or seen == listed else "  listed %r, wanted %r" % (seen, listed)))
    legacy_same(label)


for rel in ("a.md", "Books/b1.md", "Books/b2.md", "Books/sub/c.md", "Empty/.keep", "wiki/Page One.md", "wiki/deep/Page Two.md", "Attachments/p.png"):
    put(rel, "---\ntitle: x\ntype: topic\n---\nbody\n")
settle()
server.open_vault(VAULT)
check("first scan", restart=False)
check("restart, nothing changed", listed=[])
assert os.path.exists(server.tree_file()), "no cache file written"
os.remove(os.path.join(VAULT, "Books/b2.md")); settle(); check("deleted a note", listed=["Books"])
os.rename(os.path.join(VAULT, "a.md"), os.path.join(VAULT, "a2.md")); settle(); check("renamed a note", listed=["."])
put("Empty/new.md"); settle(); check("note added to a folder that was empty", listed=["Empty"])
put("Books/sub/deeper/d.md"); settle(); check("note in a new nested folder")
shutil.move(os.path.join(VAULT, "Books/sub"), os.path.join(VAULT, "Moved")); settle(); check("folder moved")
put("wiki/deep/Page Three.md", "---\ntitle: y\ntype: topic\n---\nmore\n"); settle(); check("page added")
os.remove(os.path.join(VAULT, "wiki/Page One.md")); settle(); check("page deleted")
put("Attachments/q.png"); settle(); check("attachment added")
put("a2.md", "# edited\n"); check("note edited in place")
put("Books/b1.md", "# edited again\n" * 50); check("note edited, without restart", restart=False)
put("late.md"); check("changed less than 2 s ago", restart=False)      # must not be trusted yet
# a saved file that is not what we wrote must never break the list
path = server.tree_file()
for label, junk in (("not JSON", "{{{ nope"), ("a list", "[1, 2]"), ("wrong shape", json.dumps({"key": server.tree_key(), "raw": {"dirs": {".": {"m": "x", "sub": 5}}}, "wiki": [1]})),
                    ("raw is a list", json.dumps({"key": server.tree_key(), "raw": [], "wiki": {"dirs": 3, "b": 4}}))):
    server.tree_forget()
    open(path, "w", encoding="utf-8").write(junk)
    check("saved file: " + label, restart=False)
    saved = json.load(open(path, encoding="utf-8"))
    if saved.get("key") != server.tree_key():
        fails.append("rewritten after " + label)
# another vault's key (or any key change): nothing reused
server.tree_forget()
saved["key"][1] = "/somewhere/else"
json.dump(saved, open(path, "w", encoding="utf-8"))
LISTED.clear()
server.tree_scan([])
if len(LISTED) < 5:
    fails.append("key change did not rescan")
print("ok   key change rescans" if len(LISTED) >= 5 else "FAIL key change")

# ---- warm-up: the scan started when the server is listening (server.tree_warm) ----
import threading
SCANS = []
_orig_raw = server._scan_raw
_gate = threading.Event()
_gate.set()


REACHED = threading.Event()                   # the warm-up's folder checks are done and it is held at the gate
ENTERED = threading.Event()                   # a /api/tree request reached tree_scan


def _counting_raw(old):
    SCANS.append(1)
    res = _orig_raw(old)
    REACHED.set()
    _gate.wait(20)                            # a test can hold the scan open, after its folder checks (the window #31 left open)
    return res


_orig_tree_scan = server.tree_scan
server.tree_scan = lambda rels: (ENTERED.set(), _orig_tree_scan(rels))[1]


server._scan_raw = _counting_raw


def warm_case(label, ok):
    if not ok:
        fails.append(label)
    print(("ok   " if ok else "FAIL ") + label)


def api_in_thread(out, i):
    out[i] = json.dumps(server.api_tree({}), sort_keys=True)


settle()                                     # folders changed less than 2 s ago are listed again, by design
server.tree_forget(); server.open_vault(VAULT)
want = fresh_tree()
SCANS.clear(); _gate.clear(); REACHED.clear()
w = server.tree_warm()
REACHED.wait(20)
out = [None] * 3
ts = [threading.Thread(target=api_in_thread, args=(out, i)) for i in range(3)]
ENTERED.clear()
for t in ts:
    t.start()
ENTERED.wait(20)
time.sleep(0.2)                              # only for the negative check: they must still be waiting
warm_case("requests wait while the warm-up runs", all(o is None for o in out))
_gate.set()
for t in ts:
    t.join(20)
warm_case("three requests mid warm-up: one scan only", len(SCANS) == 1)
warm_case("those requests got the same list as a fresh scan", all(o == want for o in out))
SCANS.clear()
api_in_thread(out, 0)
warm_case("a request after the warm-up is the usual one scan", len(SCANS) == 1 and out[0] == want)

# a later /api/tree still sees changes
server.tree_forget(); server.open_vault(VAULT)
server.tree_warm().join(20)
put("after_warm.md"); settle()
SCANS.clear()
api_in_thread(out, 0)
warm_case("a change after the warm-up shows (rescans)", len(SCANS) == 1 and "after_warm.md" in out[0])

# a note added while the warm-up is held open is not lost for requests that come after it
server.tree_forget(); server.open_vault(VAULT)
_gate.clear(); SCANS.clear(); REACHED.clear(); ENTERED.clear()
w = server.tree_warm(); REACHED.wait(20)
t = threading.Thread(target=api_in_thread, args=(out, 1)); t.start(); ENTERED.wait(20)
server.tree_forget()                         # a vault switch or forget while it runs: that scan is not handed out
_gate.set(); t.join(20)
warm_case("tree_forget during warm-up: request gets its own scan", len(SCANS) == 2 and out[1] == fresh_tree())

# the warm-up fails: nobody waits for ever
server.tree_forget(); server.open_vault(VAULT)
def _boom(old):
    raise RuntimeError("disk gone")
server._scan_raw = _boom
server.tree_warm().join(10)
server._scan_raw = _counting_raw
SCANS.clear()
t = threading.Thread(target=api_in_thread, args=(out, 2)); t.start(); t.join(10)
warm_case("failed warm-up: request still answers", not t.is_alive() and out[2] == fresh_tree())
server._scan_raw = _orig_raw



def held_warm_request(change):
    """Warm-up held after its folder checks; `change()` happens then; a request that comes now waits for the warm-up.
    Returns (its list, the scans that ran)."""
    server._scan_raw = _counting_raw
    server.tree_forget(); server.open_vault(VAULT)
    _gate.clear(); SCANS.clear(); REACHED.clear(); ENTERED.clear()
    server.tree_warm()
    assert REACHED.wait(20)
    change()
    res = [None]
    t = threading.Thread(target=api_in_thread, args=(res, 0)); t.start()
    ENTERED.wait(20)
    _gate.set()
    t.join(30)
    scans = len(SCANS)
    server._scan_raw = _orig_raw
    return res[0], scans


settle()
# (a) a note added by Lumen after the warm-up's folder checks, before the request: it is in the list
got, n = held_warm_request(lambda: server.api_new({"title": "viaLumen"}))
warm_case("note added by Lumen during warm-up shows", "viaLumen.md" in got and got == fresh_tree())
# (b) a note written by another app (a plain file write)
settle()
got, n = held_warm_request(lambda: put("byFinder.md"))
warm_case("note written by another process during warm-up shows", "byFinder.md" in got and got == fresh_tree())
# a note deleted and renamed by another app
settle()
got, n = held_warm_request(lambda: (os.remove(os.path.join(VAULT, "byFinder.md")), os.rename(os.path.join(VAULT, "a2.md"), os.path.join(VAULT, "a3.md"))))
_want = fresh_tree()
_paths = [r["path"] for r in json.loads(got)["raw"]]
warm_case("note deleted and renamed outside during warm-up", "byFinder.md" not in _paths and "a3.md" in _paths and "a2.md" not in _paths and got == _want)
# (c) a page added during the warm-up: the right list, the folder checks of the notes run once
settle()
got, n = held_warm_request(lambda: put("wiki/deep/Page Four.md", "---\ntitle: z\ntype: topic\n---\nnew\n"))
warm_case("page added during warm-up: list right", "Page Four" in got and got == fresh_tree())
SCANS.clear(); server.tree_forget(); server.open_vault(VAULT)
settle()
got, n = held_warm_request(lambda: put("wiki/deep/Page Five.md", "---\ntitle: z\ntype: topic\n---\nnew\n"))
warm_case("page added during warm-up: _scan_raw ran once", n == 1)
# nothing changed: still one scan, and the saved list ends up consistent with the pages
got, n = held_warm_request(lambda: None)
warm_case("nothing changed: one scan", n == 1)
settle()
server.tree_forget(); server.open_vault(VAULT)
LISTED.clear()
got = json.dumps(server.api_tree({}), sort_keys=True)
_seen = list(LISTED)
warm_case("saved list after a page change is consistent", _seen == [] and got == fresh_tree())

# ---- folders inside their 2 s window at the warm-up (#31): relisted by the warm-up, or only those by the request ----
OFF = [0.0]                                   # the clock the cache sees: real time plus this
server._now = lambda: time.time() + OFF[0]
PAUSED, RELEASE = threading.Event(), threading.Event()
PAUSES = []


def _pause_gate(ev, secs):
    PAUSES.append(secs)
    PAUSED.set()
    RELEASE.wait(20)


server._pause = _pause_gate


def racy_warm(change):
    """A vault settled on disk, then `change()` (folders now racy), then the warm-up held while it waits for the windows."""
    settle()
    server.tree_forget(); server.open_vault(VAULT)
    server._scan_raw = _orig_raw
    change()
    OFF[0] = 0.0
    PAUSED.clear(); RELEASE.clear(); PAUSES.clear()
    w = server.tree_warm()
    assert PAUSED.wait(20), "warm-up did not wait for the windows"
    return w


def racy_dirs(w):
    return sorted(r for r, e in w.res[4].items() if e["racy"])


# (a) the windows pass before the page asks: the warm-up lists them itself, the request lists nothing
w = racy_warm(lambda: put("Fresh/n1.md"))
want_racy = racy_dirs(w)
OFF[0] = 3.0                                  # time passes
RELEASE.set(); w.join(20)
LISTED.clear()
got = json.dumps(server.api_tree({}), sort_keys=True)
warm_case("racy folder, window passed before the request: request lists nothing", LISTED == [] and got == fresh_tree() and "Fresh/n1.md" in got)
warm_case("  (the folders it waited for were the fresh ones)", "Fresh" in want_racy and not w.is_alive())
OFF[0] = 0.0

# (b) the page asks inside the window: only the racy folders are listed, a note added later still shows
w = racy_warm(lambda: put("Fresh2/m1.md"))
want_racy = racy_dirs(w)
LISTED.clear()
got = json.dumps(server.api_tree({}), sort_keys=True)
warm_case("request inside the window: only the racy folders listed", sorted(LISTED) == want_racy and "Fresh2" in want_racy and got == fresh_tree() and "Fresh2/m1.md" in got)
put("Fresh2/m2.md")
LISTED.clear()
got = json.dumps(server.api_tree({}), sort_keys=True)
warm_case("a note added after that shows on the next request", "Fresh2/m2.md" in got and got == fresh_tree() and "Fresh2" in LISTED)
RELEASE.set(); server.tree_forget(); w.join(20)

# (c) a folder changed after the warm-up: only that folder is listed
settle()
server.tree_forget(); server.open_vault(VAULT)
server.tree_warm().join(20)
w = None
server.tree_forget(); server.open_vault(VAULT)
_gate.clear(); REACHED.clear(); ENTERED.clear(); LISTED.clear()
server._scan_raw = _counting_raw
server.tree_warm(); assert REACHED.wait(20)
put("Books/after_warm2.md")
res = [None]
t = threading.Thread(target=api_in_thread, args=(res, 0)); t.start(); ENTERED.wait(20); _gate.set(); t.join(30)
server._scan_raw = _orig_raw
warm_case("folder changed after the warm-up: only it is listed", LISTED == ["Books"] and "Books/after_warm2.md" in res[0] and res[0] == fresh_tree())
server._now = time.time
server._pause = lambda ev, s: ev.wait(s)

leftover = [f for f in os.listdir(os.path.dirname(path)) if f.endswith(".tmp")]
if leftover:
    fails.append("tmp files left")
print(len(fails))
sys.exit(1 if fails else 0)
