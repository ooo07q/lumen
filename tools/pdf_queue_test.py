"""PDF status the pages rely on: /api/clip says `pdf_tool` for a PDF link, and /api/queue says `pdfs.converting` only
when a conversion can run (the converter is there) or is running.  Run: python3 tools/pdf_queue_test.py  (prints 0 when all pass).
Scratch vault and data folder; no network, no converter, no AI."""
import os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCR = tempfile.mkdtemp(prefix="lumen-pdfq-")
os.environ["LUMEN_APP_DIR"] = os.path.join(SCR, "app")
VAULT = os.path.join(SCR, "vault")
os.makedirs(VAULT)
sys.argv = ["server.py", "--port", "0"]
sys.path.insert(0, os.path.dirname(HERE))
import server, clip

fails = []


def check(label, ok):
    if not ok:
        fails.append(label)
    print(("ok   " if ok else "FAIL ") + label)


def pdf(rel):
    p = os.path.join(VAULT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "wb").write(b"%PDF-1.4\n" + b"A realistic page of text. " * 400)   # (only names and sizes matter here)


os.makedirs(os.path.join(VAULT, "raw", "assets"))
open(os.path.join(VAULT, "raw", "x.md"), "w").write("# x\n")
pdf("raw/assets/a.pdf")
server.open_vault(VAULT)
server.background_tidy = lambda force=False: None
server.wiki.choose_pdfs(["raw/assets/a.pdf"])
clip.page = lambda url, ctx, job=None: {"file": "x.pdf", "ctype": "pdf", "data": b"%PDF-1.4\n"}

for tool in ("", "/fake/uv"):
    server.pdf_tool = lambda tool=tool: tool
    code, r = server.api_clip({"url": "https://example.com/x.pdf", "again": True})
    check("clip pdf_tool %s" % bool(tool), code == 200 and r.get("pdf") is True and r.get("pdf_tool") is bool(tool))
    for running in (False, True):
        server._BG["running"] = running
        p = server.api_queue({})[1]["pdfs"]
        check("queue converting tool=%s running=%s" % (bool(tool), running), p["converting"] is (bool(tool) and running))

server.pdf_tool = lambda: ""
server._BG["running"] = True
server._PDFSETUP["status"] = "installing"
p = server.api_queue({})[1]["pdfs"]
check("installing is not converting", p["converting"] is False and p["setup"] == "installing")

# ---- picking
import shutil, json
server.wiki.PDF_CHOSEN and os.path.exists(server.wiki.PDF_CHOSEN) and os.remove(server.wiki.PDF_CHOSEN)
server.open_vault(VAULT)                                   # (reload: waiting_pdfs is the real one again)
server.pdf_tool = lambda: "/fake/uv"
server._BG["running"] = True
for f in os.listdir(os.path.join(VAULT, "raw", "assets")):      # (the clip checks above saved one)
    os.remove(os.path.join(VAULT, "raw", "assets", f))
pdf("raw/assets/a.pdf")
pdf("raw/assets/b.pdf")
P = lambda: server.api_queue({})[1]["pdfs"]
p = P()
check("nothing picked: nothing waits", p["waiting"] == 0 and p["converting"] is False)
check("nothing picked: both unpicked, with size and mtime",
      [u["path"] for u in p["unpicked"]] == ["raw/assets/a.pdf", "raw/assets/b.pdf"] and all(u["size"] > 9000 and u["mtime"] for u in p["unpicked"]))
check("400 on no files", server.api_pdf_setup({})[0] == 400 and server.api_pdf_setup({"files": []})[0] == 400)
check("400 when nothing usable", server.api_pdf_setup({"files": ["raw/x.md"]})[0] == 400)
code, r = server.api_pdf_setup({"files": ["raw/assets/a.pdf", "raw/x.md", "nope.pdf"]})
check("pick one: ignored reported", code == 200 and r["picked"] == ["raw/assets/a.pdf"] and sorted(r["ignored"]) == ["nope.pdf", "raw/x.md"])
p = P()
check("pick one of two: only it waits", p["waiting"] == 1 and server.wiki.waiting_pdfs()[0] == ["raw/assets/a.pdf"])
check("the other stays unpicked", [u["path"] for u in p["unpicked"]] == ["raw/assets/b.pdf"])
check("chosen set is outside the vault", not server.wiki.PDF_CHOSEN.startswith(VAULT + os.sep))
pdf("raw/assets/c.pdf")
p = P()
check("a PDF added later stays unpicked", p["waiting"] == 1 and [u["path"] for u in p["unpicked"]] == ["raw/assets/b.pdf", "raw/assets/c.pdf"])
# converted: a note points to it
open(os.path.join(VAULT, "raw", "b.md"), "w").write('---\npdf: "[[raw/assets/b.pdf]]"\n---\nbody\n')
server.wiki._PDF_LINKS.clear()
p = P()
check("already converted: stays put, not unpicked", [u["path"] for u in p["unpicked"]] == ["raw/assets/c.pdf"] and p["waiting"] == 1)
# convert_pdfs hands pdf2raw only the picked ones
seen = []
server.wiki.subprocess.run = lambda cmd, **k: (seen.append(cmd), type("R", (), {"stdout": "ok", "stderr": ""})())[1]
os.environ["LUMEN_UV"] = os.path.abspath(__file__)      # (any existing file: a clean runner has no uv)
server.wiki.convert_pdfs()
check("pdf2raw gets only the picked PDF", len(seen) == 1 and [c for c in seen[0] if c.endswith(".pdf")] == [os.path.join(server.wiki.VAULT, "raw/assets/a.pdf")])
print(len(fails))
sys.exit(1 if fails else 0)
