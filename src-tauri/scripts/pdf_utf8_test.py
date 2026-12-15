#!/usr/bin/env python3
"""Chinese text through Lumen's tool pipes (ticket #6). Stdlib only; needs the network (uv fetches the PDF converter).

  python3 src-tauri/scripts/pdf_utf8_test.py path/to/uv[.exe]

It runs server.py's own code on a fresh app data folder and a fresh vault holding Attachments/中文測試.pdf (its
title 中文標題), with the given uv where Lumen keeps its own (app data/bin/uv, uv.exe on Windows). Lumen's background
tidy runs wiki.py, which runs pdf2raw.py through uv: two pipes, each read as UTF-8. It checks that
  1. Lumen found uv by its name on this system;
  2. the tidy's output names the PDF in Chinese;
  3. the note written from the PDF has the Chinese title intact.
"""
import os
import shutil
import sys
import tempfile
import time

UV = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else sys.exit(__doc__)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NAME, TITLE = "中文測試", "中文標題"


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def pdf(title):
    """A one-page PDF whose document title is `title` (UTF-16 in the info dictionary), with a page of plain text
    (enough of it that it isn't taken for a scan)."""
    line = b"(This page is here so the converter has real text to read, line %d of a short test document.) Tj T*"
    text = b"BT /F1 11 Tf 14 TL 72 720 Td " + b" ".join(line % i for i in range(1, 31)) + b" ET"
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
            b"/Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n%s\nendstream" % (len(text), text),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            b"<< /Title <FEFF%s> >>" % title.encode("utf-16-be").hex().upper().encode()]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, o)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


def main():
    sys.stdout.reconfigure(encoding="utf-8")   # this script's own report only; the tools keep the system's defaults
    tmp = tempfile.mkdtemp(prefix="lumen-utf8-")
    app, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(os.path.join(app, "bin"))
    os.makedirs(os.path.join(vault, "Attachments"))
    with open(os.path.join(app, "connect_off.json"), "w") as f:
        f.write('["jev"]')                                  # no Jev: the tidy runs wiki.py, and no Jev calls are made
    shutil.copy2(UV, os.path.join(app, "bin", "uv.exe" if os.name == "nt" else "uv"))
    with open(os.path.join(vault, "Attachments", NAME + ".pdf"), "wb") as f:
        f.write(pdf(TITLE))
    os.environ.update(LUMEN_APP_DIR=app, LUMEN_NO_RECENT="1")
    os.environ.pop("LUMEN_NO_BACKGROUND", None)
    os.environ.pop("TYPESAFE_API_KEY", None)
    sys.argv = [os.path.join(REPO, "server.py")]
    sys.path.insert(0, REPO)
    os.chdir(REPO)
    import server
    print("app data: " + app)

    server.open_vault(vault)              # as when the user opens it: a tidy starts 3 s later; it converts nothing until the PDF is picked
    found = server.pdf_tool()
    if os.path.basename(found) != os.path.basename(os.path.join(app, "bin", "uv.exe" if os.name == "nt" else "uv")):
        fail("Lumen did not find its uv by this system's name (found %r)" % found)
    print("ok  1. Lumen found " + found)

    rel = "Attachments/" + NAME + ".pdf"
    time.sleep(8)                          # let the first tidy run: nothing is picked, so nothing converts
    if any(f.endswith(".md") for _, _, fs in os.walk(vault) for f in fs):
        fail("a note was made from a PDF nobody picked")
    if rel not in [u["path"] for u in server.wiki.unpicked_pdfs()]:
        fail("the PDF should show as unpicked before a pick: %r" % (server.wiki.unpicked_pdfs(),))
    print("ok  1b. before a pick nothing converts and the PDF is unpicked")
    code, res = server.api_pdf_setup({"files": [rel]})            # the user picks it (the converter is there already)
    if code != 200 or res.get("picked") != [rel]:
        fail("/api/pdf/setup answered %s %r" % (code, res))

    def named(text):
        return NAME in text or TITLE in text

    # Every run's output is kept until the next run ends, and a run takes seconds: reading it every 0.2 s sees each one.
    # A run that finds nothing left to convert (queued while another converted) replaces the one that named the PDF.
    seen, end, asked = [], time.time() + 600, time.time() + 20
    while time.time() < end and not any(named(o) for o in seen):
        o = server._BG["out"]
        if o and (not seen or seen[-1] != o):
            seen.append(o)
        if time.time() > asked and not server._BG["running"] and not seen:
            server.background_tidy(force=True)          # (no run by itself within 20 s: start one)
            asked = end
        time.sleep(0.2)
    out = next((o for o in seen if named(o)), "\n---\n".join(seen))
    if not named(out):
        fail("no tidy's output names the PDF in Chinese:\n" + out)
    print("ok  2. the tidy's output names it: " + next(l.strip() for l in out.splitlines() if named(l)))

    notes = []
    for root, _, files in os.walk(vault):
        notes += [os.path.join(root, f) for f in files if f.endswith(".md")]
    if not any(TITLE in open(n, encoding="utf-8").read() for n in notes):
        fail("no note holds the title %s (notes: %s)" % (TITLE, [os.path.relpath(n, vault) for n in notes]))
    print("ok  3. the note has the title intact")
    if sys.platform == "darwin":
        os.replace(tmp, os.path.expanduser("~/.Trash/" + os.path.basename(tmp)))
    print("PASS")


if __name__ == "__main__":
    main()
