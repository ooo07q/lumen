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
leftover = [f for f in os.listdir(os.path.dirname(path)) if f.endswith(".tmp")]
if leftover:
    fails.append("tmp files left")
print(len(fails))
sys.exit(1 if fails else 0)
