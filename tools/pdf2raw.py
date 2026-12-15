#!/usr/bin/env python3
"""Convert PDFs anywhere under raw/assets/ into Web Clipper–style notes in raw/.

Run through uv (wiki.py status does this automatically when PDFs are waiting):
  uv run --no-project --with "pymupdf4llm>=2.1,<3" --with pyobjc-framework-Vision --with numpy --with pillow python tools/pdf2raw.py [--dry-run] [--out-dir DIR] [--ocr] [PDF ...]
  (Windows: instead of pyobjc-framework-Vision, the winrt-* packages listed in wiki.py WINRT_PACKAGES, with --python ">=3.11")

For each PDF that no raw note points to yet (frontmatter `pdf:`):
1. Metadata: DOI or arXiv id from the first pages → Crossref / arXiv API (title, authors, date,
   abstract). Falls back to the PDF's own metadata, then the file name.
2. Convert with pymupdf4llm, page by page, without running headers/footers.
   - `<!-- p.N -->` marks the start of every page (an HTML comment, hidden when the note is shown).
   - Figures go to raw/assets/<title>/<Author><Year>-p<page>-<n>.png and are linked as ![[name]].
     Tiny images (logos, icons) are dropped.
   - Hyphenated line breaks are joined. References are kept.
3. Papers → raw/<title>.md. Books (no DOI/arXiv, 80+ pages, a table of contents) → raw/<title>/ with
   an index note plus one note per chapter. A book with no chapters to split (e.g. one chapter or an
   excerpt carrying the book's DOI) stays a single note.
   A book whose PDF has no outline can get a hand-written chapter list, tools/chapters/<pdf name>.txt:
   `Chapter title | PDF page` per line (the page as in <!-- p.N -->), optional `title:`, `author:`
   (repeatable) and `published:` lines to fix the metadata, `#` for comments. It is used instead of
   the outline and follows the PDF when the PDF is renamed.
4. A wiki source page whose source_path is missing but whose url has the same DOI/arXiv id is
   pointed at the new note (re-imported PDFs keep their wiki pages).
5. Never overwrites a file. Scanned PDFs (almost no text, an unreadable text layer, or text on under
   half the pages; --ocr forces it) are OCR'd with Apple Vision (macOS, via
   pyobjc-framework-Vision) or Windows' built-in text recognition (Windows.Media.Ocr, via the winrt-* packages;
   one engine per installed language): the language is picked from sample pages (Traditional Chinese or English),
   the note gets `ocr:` in its frontmatter. Pages that read as almost nothing are retried as vertical
   Chinese (直排): each column is cut into glyphs and re-laid as a horizontal line (needs numpy, Pillow).
   A landscape page with a text-free gutter in its middle is a scanned two-page spread: its two
   halves are OCR'd separately, left then right. If OCR is unavailable or finds too little text, the PDF is reported, not written. On Windows a scan that
   can't be read while a language pack it may need (Traditional Chinese, English) is not installed is skipped with
   `ocr_missing` (those languages) in .pdf2raw_skipped.json; once one is installed it is picked up again.
6. The PDF is renamed to match its note (papers: the note's file name; books: the book's title),
   so raw/assets/ reads like the notes (it stays in its folder). `pdf:` in the frontmatter is the only link back to it.

Prints one line per PDF.
"""
import argparse, contextlib, datetime, glob, html, io, json, os, re, shutil, subprocess, sys, unicodedata
import xml.etree.ElementTree as ET

import pymupdf
with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
    import pymupdf4llm   # prints an optional-OCR notice on import

VAULT = os.path.abspath(os.path.expanduser(os.environ.get("LUMEN_VAULT")
                                           or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
RAW = os.path.join(VAULT, "raw") if os.path.isdir(os.path.join(VAULT, "raw")) else VAULT    # as wiki.py
DATA = os.path.abspath(os.environ.get("LUMEN_DATA") or (os.path.join(VAULT, "tools") if os.path.isdir(os.path.join(VAULT, "tools"))
                                                        else os.path.join(VAULT, ".lumen")))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wiki                                     # the same vault (LUMEN_VAULT, else this tools/ folder's)
ATTACH, ATTACH_DIRS, PDF_DIRS = wiki.ATTACH, wiki.ATTACH_DIRS, wiki.PDF_DIRS   # PDFs anywhere under PDF_DIRS
IMG_DIR = ATTACH                                # figures: <attachments>/<note title>/
TODAY = datetime.date.today().isoformat()
SKIPPED = os.path.join(DATA, ".pdf2raw_skipped.json")   # PDFs that could not be converted
CHAPTERS_DIR = os.path.join(DATA, "chapters")            # hand-written chapter lists (books without an outline)
# What reading a PDF found (its pages' text and pictures, or what OCR read, and the metadata found online), kept by the
# PDF's content, so the same PDF again (its note deleted, the PDF added a second time, a run cut short) is not read
# again. Only in Lumen's app data folder ($LUMEN_DATA), never in the notes; the newest CACHE_KEEP PDFs are kept.
CACHE_DIR = os.path.join(os.environ["LUMEN_DATA"], "pdf-cache") if os.environ.get("LUMEN_DATA") else None
CACHE_KEEP = 40

DOI_RE = re.compile(r"\b(10\.\d{4,9}/[^\s\"<>\])]+)", re.I)
ARXIV_RE = re.compile(r"arXiv:\s*(\d{4}\.\d{4,5})(v\d+)?", re.I)
BOOK_TYPES = {"book", "monograph", "edited-book", "reference-book"}


# ---------- helpers ----------

def q(s):
    return json.dumps(s, ensure_ascii=False)


def safe_name(s):
    s = re.sub(r"€{2,}", " ", s)   # some outlines use "€€€" as a tab ("1€€€The Challenge of the Future")
    s = re.sub(r"[\x00-\x1f\x7f]", "", s)   # control characters (some outlines pad titles with NULs)
    return re.sub(r"\s+", " ", re.sub(r'[\\/:*?"<>|#^\[\]]', "", s)).strip()[:150].rstrip(". ")


def curl_json(url):
    r = subprocess.run(["curl", "-sL", "--max-time", "25", "-A", "llm-wiki/1.0", url],
                       capture_output=True)
    try:
        return json.loads(r.stdout.decode("utf-8", "ignore")) if r.returncode == 0 else None
    except ValueError:
        return None


def frontmatter(path, n=4000):
    try:
        t = open(path, encoding="utf-8", errors="ignore").read(n)
    except OSError:
        return ""
    m = re.match(r"---\n(.*?)\n---", t, re.S)
    return m.group(1) if m else ""


def skipped():
    try:
        return json.load(open(SKIPPED, encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def remember_skip(rel_pdf, reason, no_ocr=False, ocr_missing=None):
    """no_ocr: a scan, and this computer can't read scans at all (no Apple Vision / Windows text recognition).
    ocr_missing: Windows OCR languages (["zh-Hant", "en"]) the scan may need that aren't installed; wiki.py tries the
    PDF again once one of them is. server.py tells the user both."""
    d = skipped()
    d[rel_pdf] = dict({"reason": reason, "mtime": os.path.getmtime(os.path.join(VAULT, rel_pdf))},
                      **({"no_ocr": True} if no_ocr else {}), **({"ocr_missing": list(ocr_missing)} if ocr_missing else {}))
    with open(SKIPPED, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)


def converted_pdfs():
    """PDF paths (relative to the vault) that some raw note already points to via `pdf:`."""
    done = set()
    for p in glob.glob(os.path.join(RAW, "**", "*.md"), recursive=True):
        if any(p.startswith(d + os.sep) for d in ATTACH_DIRS):
            continue
        m = re.search(r'^pdf:\s*"?\[\[([^\]|]+)', frontmatter(p), re.M)
        if m:
            done.add(m.group(1).strip())
    return done


# ---------- metadata ----------

def ids_from(doc):
    text = "".join(doc[i].get_text() for i in range(min(2, doc.page_count)))
    text += " " + " ".join(v for v in doc.metadata.values() if isinstance(v, str))
    doi = DOI_RE.search(text)
    arx = ARXIV_RE.search(text) or re.match(r"(\d{4}\.\d{4,5})(v\d+)?$", os.path.splitext(os.path.basename(doc.name))[0])
    return (doi.group(1).rstrip(".,;") if doi else None), (arx.group(1) if arx else None)


def crossref(doi):
    d = curl_json("https://api.crossref.org/works/" + doi)
    m = (d or {}).get("message")
    if not m:
        return None
    parts = (m.get("published") or m.get("issued") or {}).get("date-parts", [[None]])[0]
    date = "-".join(f"{x:02d}" if i else str(x) for i, x in enumerate(parts) if x) if parts and parts[0] else None
    abstract = re.sub(r"<[^>]+>", " ", m.get("abstract") or "")
    return {"title": (m.get("title") or [None])[0],
            "authors": [" ".join(x for x in (a.get("given"), a.get("family")) if x) or a.get("name", "")
                        for a in m.get("author", [])],
            "published": date, "abstract": re.sub(r"\s+", " ", html.unescape(abstract)).strip(),
            "url": "https://doi.org/" + doi, "type": m.get("type", "")}


def arxiv(aid):
    r = subprocess.run(["curl", "-sL", "--max-time", "25", f"https://export.arxiv.org/api/query?id_list={aid}"],
                       capture_output=True)
    try:
        e = ET.fromstring(r.stdout).find("{http://www.w3.org/2005/Atom}entry")
    except ET.ParseError:
        return None
    if e is None:
        return None
    ns = "{http://www.w3.org/2005/Atom}"
    g = lambda k: re.sub(r"\s+", " ", (e.findtext(ns + k) or "")).strip()
    if not g("title"):
        return None
    return {"title": g("title"), "authors": [g2.findtext(ns + "name") for g2 in e.findall(ns + "author")],
            "published": g("published")[:10], "abstract": g("summary"),
            "url": f"https://arxiv.org/abs/{aid}", "type": "preprint"}


def online(doc):
    """The metadata Crossref or arXiv have for the PDF's DOI / arXiv id, or None."""
    doi, aid = ids_from(doc)
    meta = (crossref(doi) if doi else None) or (arxiv(aid) if aid else None)
    if meta:
        meta["id"] = doi or aid
    return meta


def metadata(doc, first_text, found=None):
    """found: what online() gave (when it was asked before); else it is asked now."""
    meta = found or online(doc)
    if meta:
        return meta
    doi, aid = ids_from(doc)
    pm = doc.metadata
    h1 = re.search(r"^#\s+(.+)$", first_text, re.M)
    title = (pm.get("title") or "").strip() or (re.sub(r"[*_]", "", h1.group(1)).strip() if h1 else "") \
        or os.path.splitext(os.path.basename(doc.name))[0]
    authors = []
    for part in (a.strip() for a in re.split(r";| and | & ", pm.get("author") or "")):
        bits = [b.strip() for b in part.split(",") if b.strip()]
        if ";" in (pm.get("author") or "") and len(bits) == 2 and " " not in bits[0]:   # "Vogel, Ezra F.;" → "Ezra F. Vogel"
            authors.append(f"{bits[1]} {bits[0]}")
        else:
            authors += bits
    return {"title": title, "authors": authors, "published": None, "abstract": "", "url": "",
            "type": "", "id": doi or aid}


# ---------- conversion ----------

def short_id(meta):
    fam = (meta["authors"][0].split()[-1] if meta["authors"] else meta["title"].split()[0])
    fam = re.sub(r"[^\w]", "", fam)[:20] or "pdf"
    return fam + (meta.get("published") or "")[:4]


def convert(doc):
    # pymupdf4llm turns spaces in image_path into "_" and then cannot find its own images (a vault named
    # a test vault failed every PDF with pictures, 2026-12-09): a temporary folder with no spaces
    import tempfile
    tmp = tempfile.mkdtemp(prefix="pdf2raw_")
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        chunks = pymupdf4llm.to_markdown(doc, page_chunks=True, write_images=True, image_path=tmp,
                                         header=False, footer=False, show_progress=False)
    return chunks, tmp


def vision_lines(png, langs):
    """Apple Vision OCR on one PNG: [(text, x, y_top, height)] in page coordinates (0–1, top = 0)."""
    import objc, Vision
    from Foundation import NSData
    with objc.autorelease_pool():
        req = Vision.VNRecognizeTextRequest.alloc().init()
        req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
        req.setRecognitionLanguages_(langs)
        req.setUsesLanguageCorrection_(True)
        data = NSData.dataWithBytes_length_(png, len(png))
        Vision.VNImageRequestHandler.alloc().initWithData_options_(data, None).performRequests_error_([req], None)
        out = []
        for o in req.results() or []:
            c = o.topCandidates_(1)
            if c:
                b = o.boundingBox()
                out.append((c[0].string(), b.origin.x, 1 - b.origin.y - b.size.height, b.size.height))
        return out


CJK = re.compile(r"[㐀-鿿豈-﫿]")

# ---------- Windows text recognition (Windows.Media.Ocr, through the winrt-* packages) ----------

_WIN = {}   # engines by tag ("zh-Hant", "en"), found once


def win_engines():
    """{"zh-Hant": OcrEngine, "en": OcrEngine} for the installed recognizer languages (Windows.Media.Ocr reads one
    language per engine). Raises ImportError when the winrt packages or Windows' text recognition aren't there."""
    if "engines" not in _WIN:
        from winrt.windows.media.ocr import OcrEngine
        out, seen = {}, []
        for lang in OcrEngine.available_recognizer_languages:
            tag = wiki.ocr_tag(lang.language_tag)
            eng = OcrEngine.try_create_from_language(lang) if tag and tag not in out else None
            if eng:
                out[tag] = eng
            seen.append(str(lang.language_tag) + ("" if eng or not tag else " (no engine)"))
        _WIN["engines"], _WIN["seen"] = out, seen
    return _WIN["engines"]


def win_join(words):
    """A line's words as text: Windows spaces CJK characters apart; no space next to CJK."""
    out = ""
    for w in words:
        w = w.strip()
        if not w:
            continue
        if out and not (CJK.search(out[-1]) or CJK.search(w[0])):
            out += " "
        out += w
    return out


def win_tuples(lines, width, height):
    """[(text, x, y_top, height)] (0-1, top = 0) from [(words, [(x, y, w, h) per word])] of an image width x height."""
    out = []
    for words, rects in lines:
        text = win_join(words)
        if not text or not rects:
            continue
        x0, y0 = min(r[0] for r in rects), min(r[1] for r in rects)
        y1 = max(r[1] + r[3] for r in rects)
        out.append((text, x0 / width, y0 / height, (y1 - y0) / height))
    return out


async def _win_read(engine, png):
    from winrt.windows.graphics.imaging import BitmapDecoder
    from winrt.windows.storage.streams import DataWriter, InMemoryRandomAccessStream
    stream = InMemoryRandomAccessStream()
    writer = DataWriter(stream)
    writer.write_bytes(png)
    await writer.store_async()
    await writer.flush_async()
    writer.detach_stream()
    stream.seek(0)
    decoder = await BitmapDecoder.create_async(stream)
    bmp = await decoder.get_software_bitmap_async()
    res = await engine.recognize_async(bmp)
    return [([w.text for w in ln.words],
             [(w.bounding_rect.x, w.bounding_rect.y, w.bounding_rect.width, w.bounding_rect.height) for w in ln.words])
            for ln in res.lines], decoder.pixel_width, decoder.pixel_height


def win_is_vertical(lines):
    """True when most multi-character lines Windows read run top to bottom (a page of vertical text, which Windows reads
    column by column but in the wrong order and poorly): [(words, rects)] as _win_read gives them."""
    tall = [r for _, r in lines if len(r) >= 3]
    n = sum(1 for r in tall if (max(a[1] + a[3] for a in r) - min(a[1] for a in r)) >
            2 * (max(a[0] + a[2] for a in r) - min(a[0] for a in r)))
    return bool(tall) and n * 2 >= len(tall) and n >= 2


def win_lines(png, langs):
    """Windows OCR on one PNG: [(text, x, y_top, height)] as vision_lines. Chinese when `langs` asks for it and its
    engine is installed, else English (the Chinese engine reads Latin text too, when English isn't installed)."""
    import asyncio
    from winrt.windows.media.ocr import OcrEngine
    eng = win_engines()
    order = ["zh-Hant", "en"] if "zh-Hant" in langs else ["en", "zh-Hant"]
    engine = next((eng[t] for t in order if t in eng), None)
    if engine is None:
        return []
    from PIL import Image
    im = Image.open(io.BytesIO(png))
    cap = OcrEngine.max_image_dimension
    if max(im.size) > cap:                       # larger than the engine reads: scaled down (coordinates are 0-1 anyway)
        k = cap / max(im.size)
        im = im.resize((max(1, int(im.width * k)), max(1, int(im.height * k))))
        buf = io.BytesIO()
        im.save(buf, "PNG")
        png = buf.getvalue()
    lines, w, h = asyncio.run(_win_read(engine, png))
    if "zh-Hant" in langs and win_is_vertical(lines):
        return []          # nothing: ocr_page then re-lays the columns as horizontal lines (vertical_png), as on a Mac
    return win_tuples(lines, w or 1, h or 1)


ENGLISH_MIN = 0.3   # English prose scores 0.6-0.95 (numbers and tables lower, ~0.45); Latin letters and symbols made out
                    # of Chinese score 0-0.2 (only words of 3+ letters count: "ll", "ii", "hh" are noise that is in the list)


def english_share(text):
    """The share of `text`'s non-space characters that sit in common English words of 3+ letters (tools/wordfreq/en.txt)."""
    freq = wiki.word_freq("en")
    total = len(re.sub(r"\s", "", text))
    return sum(len(w) for w in re.findall(r"[A-Za-z]{3,}", text) if w.lower() in freq) / total if total else 0.0


UNREAD = [0, 0]     # text-like bands of ink on the pages read so far: [with an OCR line, with none] (unread_bands)
UNREAD_MIN, UNREAD_SHARE = 3, 0.25   # a scan with this many unread bands, and more than this share of all, isn't read


def unread_bands(pix, lines):
    """(covered, unread): the bands of ink on a page (gray pixmap) that look like lines of text, split by whether an OCR
    line (text, x, y_top, height; 0-1) sits on them. Windows' English engine drops Chinese lines without a trace, so
    this is how a page of Chinese lines among English ones shows. Not counted: bands much taller or shorter than the
    OCR lines (pictures, rules, boxes) and bands with fewer than 6 separate marks across (a bar of a chart)."""
    import numpy as np
    if not lines:
        return 0, 0
    gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.stride)[:, :pix.width]
    ink = gray < min(140, max(60, int(np.median(gray)) - 70))
    mh = sorted(l[3] for l in lines)[len(lines) // 2] * pix.height
    spans = [(l[2] * pix.height - 0.5 * l[3] * pix.height, (l[2] + l[3]) * pix.height + 0.5 * l[3] * pix.height) for l in lines]
    cov = unread = 0
    for a, b in _runs(ink.sum(axis=1) > 2, 2):
        if not 0.5 * mh <= b - a <= 2.5 * mh or len(_runs(ink[a:b].sum(axis=0) > 0, 1)) < 6:
            continue
        mid = (a + b) / 2
        if any(x <= mid <= y for x, y in spans):
            cov += 1
        else:
            unread += 1
    return cov, unread


def win_en_only(langs):
    """Windows' text recognition has English but no Traditional Chinese engine, and this scan is read as English."""
    return ocr_backend() == "windows-ocr" and langs == ["en-US"] and "zh-Hant" not in win_engines()


def win_not_english(pages, langs):
    """Windows with no Traditional Chinese engine: why a scan read with the English engine can't be trusted, else ''.
    Evidence (CI run, 2026-12-15): on Chinese text that engine returns almost nothing (0-16 characters a page), not garbage,
    so a Chinese scan fails the length check; english_share is only a guard against garbage. Chinese lines among English
    ones are dropped silently: unread_bands sees them (a page with 3+ unread text bands, over a quarter of all)."""
    if not win_en_only(langs):
        return ""
    share = english_share("\n".join(t for _, t in pages))
    cov, unread = UNREAD
    if share < ENGLISH_MIN:
        return "english share %.2f" % share
    if unread >= UNREAD_MIN and unread > UNREAD_SHARE * (cov + unread):
        return "%d of %d lines of text were not read" % (unread, cov + unread)
    return ""


def win_seen():
    """What Windows' own list of OCR languages held when this process looked (for the skip line), as text."""
    try:
        win_engines()
    except Exception as e:     # noqa: BLE001
        return "none (%s)" % type(e).__name__
    return ", ".join(_WIN.get("seen") or []) or "none"


def skip_stands(rel, path):
    """Does the skip entry for this PDF still hold? It does while the PDF is unchanged, unless a Windows OCR language it
    was missing is installed now (wiki.py waiting_pdfs sends it back for the same reason: both must agree, or the PDF
    is sent here and left alone, as in the packaged-app test 2026-12-15)."""
    s = skipped().get(rel)
    if not s or s.get("mtime") != os.path.getmtime(path):
        return False
    if s.get("ocr_missing") and ocr_backend() == "windows-ocr" and set(s["ocr_missing"]) - set(win_missing()):
        return False
    return True


def win_missing():
    """The OCR languages a scan may need (zh-Hant, en) that Windows doesn't have installed."""
    try:
        have = win_engines()
    except ImportError:
        return []
    return [t for t in ("zh-Hant", "en") if t not in have]


def ocr_backend():
    """"apple-vision", "windows-ocr", or None (this computer can't read scans)."""
    if sys.platform == "darwin":
        try:
            import Vision  # noqa: F401  (pyobjc-framework-Vision)
        except ImportError:
            return None
        return "apple-vision"
    if sys.platform == "win32":
        try:
            win_engines()
        except Exception:    # noqa: BLE001 - no winrt packages, or Windows without Windows.Media.Ocr
            return None
        return "windows-ocr"
    return None


def recognise(png, langs):
    """The one place the OCR backend is picked: [(text, x, y_top, height)] for a PNG."""
    return win_lines(png, langs) if ocr_backend() == "windows-ocr" else vision_lines(png, langs)


def lines_to_text(lines):
    """Reading order (top to bottom), lines joined into paragraphs at larger vertical gaps."""
    if not lines:
        return ""
    h = sorted(l[3] for l in lines)[len(lines) // 2]
    # Group lines into rows (tops within half a line height), then left to right within a row.
    lines.sort(key=lambda l: l[2])
    rows, row = [], [lines[0]]
    for l in lines[1:]:
        if l[2] - row[0][2] < 0.5 * h:
            row.append(l)
        else:
            rows.append(row)
            row = [l]
    rows.append(row)
    lines = [l for r in rows for l in sorted(r, key=lambda l: l[1])]
    left = sorted(l[1] for l in lines)[len(lines) // 10]   # left margin, ignoring a few stray lines
    paras, cur, prev, px = [], "", None, left
    for t, x, y, hh in lines:
        t = t.strip()
        indent = x - left > 0.025 and x - px > 0.025       # first-line indent (block quotes stay whole)
        if prev is not None and (y - prev > 1.9 * h or indent):   # gap or indent
            paras.append(cur)
            cur = ""
        if not cur:
            cur = t
        elif cur.endswith("-") and t[:1].islower():
            cur = cur[:-1] + t                             # hyphenated line break
        elif CJK.search(cur[-1:]) or CJK.search(t[:1]):
            cur += t
        else:
            cur += " " + t
        prev, px = y, x
    paras.append(cur)
    return "\n\n".join(p for p in paras if p)


def _runs(mask, min_gap):
    """[(start, end)] of True runs in a 1-D mask, joining runs separated by gaps under min_gap."""
    out, start, last = [], None, None
    for i, v in enumerate(mask):
        if v:
            if start is None:
                start = i
            elif i - last > min_gap:
                out.append((start, last + 1))
                start = i
            last = i
    if start is not None:
        out.append((start, last + 1))
    return out


def vertical_png(pix):
    """Re-lay a page of vertical CJK text (columns read top to bottom, right to left) as horizontal
    lines, one per column, since Apple Vision and Windows OCR read horizontal text only. CJK glyphs are about as tall
    as a column is wide, which is how a column is cut into glyphs. None without numpy/Pillow or columns."""
    try:
        import numpy as np
        from PIL import Image
    except ImportError:
        return None
    gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
    ink = gray < 140
    w = ink.shape[1]
    cols = [c for c in _runs(ink.sum(axis=0) > 2, max(3, w // 200)) if c[1] - c[0] > w // 80][::-1]
    lines = []
    for x0, x1 in cols:
        cw = x1 - x0
        glyphs = []
        for a, b in _runs(ink[:, x0:x1].sum(axis=1) > 0, 1):
            if glyphs and b - glyphs[-1][0] <= 1.15 * cw:      # fragments of one glyph (三, 只)
                glyphs[-1] = (glyphs[-1][0], b)
            else:
                glyphs.append((a, b))
        cells = []
        for a, b in glyphs:                                     # touching glyphs: split evenly
            n = max(1, round((b - a) / (1.08 * cw)))
            cells += [(int(a + (b - a) * k / n), int(a + (b - a) * (k + 1) / n)) for k in range(n)]
        if not cells:
            continue
        pad = cw // 4
        line = Image.new("L", (sum(b - a for a, b in cells) + pad * (len(cells) + 1), int(1.3 * cw) + 2 * pad), 255)
        x = pad
        for a, b in cells:
            line.paste(Image.fromarray(gray[a:b, x0:x1]), (x, pad + max(0, (cw - (b - a)) // 2)))
            x += (b - a) + pad
        lines.append(line)
    if not lines:
        return None
    page = Image.new("L", (min(max(l.width for l in lines), 8000), sum(l.height + 10 for l in lines)), 255)
    y = 0
    for l in lines:
        page.paste(l, (0, y))
        y += l.height + 10
    buf = io.BytesIO()
    page.save(buf, "PNG")
    return buf.getvalue()


def ocr_page(doc, i, langs, clip=None):
    """[(text, x, y, h)] for one page (or the clip of it); a page that reads as almost nothing is
    tried as vertical text."""
    pix = doc[i].get_pixmap(dpi=200, colorspace=pymupdf.csGRAY, clip=clip)
    lines = recognise(pix.tobytes("png"), langs)
    if len(re.sub(r"\s", "", "".join(l[0] for l in lines))) < 60 and "zh-Hant" in langs:
        vpng = vertical_png(pix)
        vlines = recognise(vpng, langs) if vpng else []
        if len("".join(l[0] for l in vlines)) > 2 * len("".join(l[0] for l in lines)):
            lines = vlines
    return lines


def ocr_pages(doc):
    """OCR a scanned PDF with Apple Vision (macOS) or Windows' text recognition. Returns ([(page, text)], languages) or
    None when this computer has no OCR."""
    backend = ocr_backend()
    if not backend:
        return None
    # Pick languages from a few sample pages: Chinese model if the text is mostly CJK.
    probe = "".join(t for i in sorted({doc.page_count // 4, doc.page_count // 2, 3 * doc.page_count // 4})
                    for t, *_ in ocr_page(doc, i, ["zh-Hant", "en-US"]))
    UNREAD[:] = [0, 0]
    cjk = len(CJK.findall(probe))
    chinese = cjk > 0.3 * max(1, len(re.sub(r"\s", "", probe)))
    langs = (["zh-Hant", "en-US"] if backend == "windows-ocr" else ["zh-Hant", "zh-Hans", "en-US"]) if chinese else ["en-US"]
    return [(i + 1, ocr_text(doc, i, langs)) for i in range(doc.page_count)], langs


def gutter(page):
    """x (in points) between the two pages of a scanned spread: the middle of the widest run of
    columns without dark (text) pixels in the middle 40% of the page. None without numpy or a gap."""
    try:
        import numpy as np
    except ImportError:
        return None
    pix = page.get_pixmap(dpi=50, colorspace=pymupdf.csGRAY)
    a = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.stride)[:, :pix.width]
    ink = (a < max(110, int(np.median(a)) - 70)).sum(axis=0)   # light-grey text on a pale scan
    ink = ink - np.percentile(ink, 5)                 # dark scan borders darken every column alike
    lo, hi = int(0.3 * pix.width), int(0.7 * pix.width)
    empty = ink[lo:hi] <= 0.015 * pix.height         # a ruled line or specks may cross it
    runs = _runs(empty, 3)                            # the fold may leave a thin dark line
    if not runs:
        return None
    s, e = max(runs, key=lambda r: r[1] - r[0])
    if e - s < 0.02 * pix.width:
        return None
    return page.rect.x0 + (lo + (s + e) / 2) / pix.width * page.rect.width


def ocr_text(doc, i, langs):
    """A landscape page is taken for a scan of a two-page spread and read as two pages, left then
    right; read whole, Vision merges lines that line up across the gutter."""
    r = doc[i].rect
    mid = gutter(doc[i]) if r.width >= 1.25 * r.height else None
    def read(clip=None):
        lines = ocr_page(doc, i, langs, clip)
        if win_en_only(langs):
            c, u = unread_bands(doc[i].get_pixmap(dpi=100, colorspace=pymupdf.csGRAY, clip=clip), lines)
            UNREAD[0] += c
            UNREAD[1] += u
        return lines_to_text(lines)
    if mid is None:
        return read()
    halves = (pymupdf.Rect(r.x0, r.y0, mid, r.y1), pymupdf.Rect(mid, r.y0, r.x1, r.y1))
    return "\n\n".join(t for t in (read(h) for h in halves) if t)


def read_chapter_list(pdf):
    """tools/chapters/<pdf name>.txt: a hand-written chapter list for a book whose PDF has no outline.
    Header lines `title: …`, `author: …` (repeatable), `published: …` override the metadata;
    other lines are `Chapter title | page` (the PDF page, as in <!-- p.N -->); `#` starts a comment.
    Returns (overrides, [(title, page), ...]) or None when there is no list."""
    path = os.path.join(CHAPTERS_DIR, os.path.splitext(os.path.basename(pdf))[0] + ".txt")
    if not os.path.exists(path):
        return None
    over, chapters = {"authors": []}, []
    for line in open(path, encoding="utf-8"):
        line = line.split("#", 1)[0].strip() if line.lstrip().startswith("#") else line.strip()
        if not line:
            continue
        m = re.match(r"(title|author|published):\s*(.+)$", line)
        if m and "|" not in line:
            k, v = m.groups()
            if k == "author":
                over["authors"].append(v.strip())
            else:
                over[k] = v.strip()
            continue
        t, _, p = line.rpartition("|")
        if t.strip() and p.strip().isdigit():
            chapters.append((t.strip(), int(p)))
    if not over["authors"]:
        del over["authors"]
    return over, sorted(chapters, key=lambda x: x[1])


def chapters_from_outline(toc, npages):
    """Level-1 outline entries, sorted by page. An entry that spans over a quarter of the book and
    has level-2 children is replaced by them (books that nest every chapter under one part)."""
    top = sorted((p, i) for i, (lvl, t, p) in enumerate(toc) if lvl == 1 and p > 0)
    out = []
    for k, (p, i) in enumerate(top):
        end = top[k + 1][0] if k + 1 < len(top) else npages + 1
        kids = [(t, cp) for lvl, t, cp in toc[i + 1:] if lvl == 2 and p <= cp < end]
        stop = next((j for j, (lvl, *_ ) in enumerate(toc[i + 1:]) if lvl == 1), None)
        if stop is not None:
            kids = [(t, cp) for lvl, t, cp in toc[i + 1:i + 1 + stop] if lvl == 2 and p <= cp < end]
        if end - p > npages / 4 and len(kids) >= 2:
            if kids[0][1] > p:
                out.append((toc[i][1], p))
            out += sorted(kids, key=lambda x: x[1])
        else:
            out.append((toc[i][1], p))
    return out


def place_images(pages, tmp, folder, sid, dry):
    """Rename extracted images, drop tiny ones, rewrite links to ![[name]]."""
    taken = {os.path.basename(p) for p in glob.glob(os.path.join(IMG_DIR, "**", "*"), recursive=True)}
    kept = 0
    out = []
    for pno, text in pages:
        n = 0

        def sub(m):
            nonlocal n, kept
            src = m.group(1)
            src = src if os.path.isabs(src) else os.path.join(tmp, os.path.basename(src))
            try:
                pix = pymupdf.Pixmap(src)
                small = pix.width < 120 or pix.height < 80 or pix.width * pix.height < 30000
            except Exception:
                small = True
            if small:
                return ""
            n += 1
            name = f"{sid}-p{pno}-{n}.png"
            while name in taken:
                name = name[:-4] + "b.png"
            taken.add(name)
            kept += 1
            if not dry:
                os.makedirs(folder, exist_ok=True)
                shutil.move(src, os.path.join(folder, name))   # the temporary folder may be on another disk
            return f"![[{name}]]"

        out.append((pno, re.sub(r"!\[[^\]]*\]\(([^)]+)\)", sub, text)))
    for f in glob.glob(os.path.join(tmp, "*")):
        os.remove(f)
    os.rmdir(tmp)
    return out, kept


def clean(text):
    # Kangxi / CJK radical lookalikes (⾃ U+2F83) → the ordinary characters (自), or search misses them
    text = re.sub(r"[⺀-⻿⼀-⿟]", lambda m: unicodedata.normalize("NFKC", m.group()), text)
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)             # hyphenated line breaks
    text = re.sub(r"^(#{1,6}) \*\*(.+?)\*\*\s*$", r"\1 \2", text, flags=re.M)   # ## **Title** → ## Title
    text = re.sub(r"^#(?=[^#\s])", r"\\#", text, flags=re.M)  # a line starting "#word" is text, not a tag
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def body_of(pages):
    return "\n\n".join(f"<!-- p.{p} -->\n{clean(t)}" for p, t in pages if t.strip())


def fm(meta, pdf_rel, extra=None):
    lines = ["---", f"title: {q(meta['title'])}", f"source: {q(meta['url'])}" if meta["url"] else "source:", "author:"]
    lines += [f"  - {q('[[' + a + ']]')}" for a in meta["authors"] if a]
    lines.append(f"published: {meta['published']}" if meta.get("published") else "published:")
    lines.append(f"created: {TODAY}")
    desc = re.sub(r"\s+", " ", meta.get("abstract") or "")[:200].strip()
    lines.append(f"description: {q(desc)}" if desc else "description:")
    for k, v in (extra or {}).items():
        lines.append(f"{k}: {v}")
    lines.append(f"pdf: {q('[[' + pdf_rel + ']]')}")
    return "\n".join(lines + ["---"])


def write(path, text, dry):
    if os.path.exists(path):
        return False
    if not dry:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    return True


def unique_path(base_dir, name, ext=".md"):
    p = os.path.join(base_dir, name + ext)
    i = 2
    while os.path.exists(p):
        p = os.path.join(base_dir, f"{name} ({i}){ext}")
        i += 1
    return p


def relink_wiki(meta, new_rel, dry):
    """Point wiki source pages with a missing source_path and the same DOI/arXiv id at the new note."""
    if not meta.get("id"):
        return []
    done = []
    for p in glob.glob(os.path.join(VAULT, "wiki", "sources", "*.md")):
        t = open(p, encoding="utf-8").read()
        m = re.search(r'^source_path:\s*"?([^"\n]+)"?\s*$', t, re.M)
        if not m or os.path.exists(os.path.join(VAULT, m.group(1))):
            continue
        if meta["id"].lower() not in frontmatter(p).lower():
            continue
        if not dry:
            t = t.replace(m.group(0), f'source_path: "{new_rel}"', 1)
            t = re.sub(r"^updated: .*$", f"updated: {TODAY}", t, count=1, flags=re.M)
            open(p, "w", encoding="utf-8").write(t)
        done.append(os.path.splitext(os.path.basename(p))[0])
    return done


def rename_pdf(pdf, name, dry, out_dir):
    """Rename a PDF under raw/assets/ to `name`.pdf (never overwriting); return its new path."""
    if dry or out_dir or not any(os.path.abspath(pdf).startswith(d + os.sep) for d in PDF_DIRS):
        return pdf
    if os.path.splitext(os.path.basename(pdf))[0] == name:
        return pdf
    new = unique_path(os.path.dirname(pdf), name, ".pdf")
    os.rename(pdf, new)
    return new


# ---------- what reading a PDF found, kept by its content ----------

def cache_key(pdf, force_ocr):
    import hashlib
    h = hashlib.sha256()
    with open(pdf, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()[:40] + ("-ocr" if force_ocr else "")


def cache_get(key):
    """{pages, langs, skip, meta} and a temporary folder with its pictures, or (None, None)."""
    if not CACHE_DIR:
        return None, None
    d = os.path.join(CACHE_DIR, key)
    try:
        got = json.load(open(os.path.join(d, "read.json"), encoding="utf-8"))
    except (OSError, ValueError):
        return None, None
    import tempfile
    tmp = tempfile.mkdtemp(prefix="pdf2raw_")
    for f in glob.glob(os.path.join(d, "img", "*")):
        shutil.copy(f, tmp)
    os.utime(d)
    got["pages"] = [tuple(x) for x in got["pages"]]
    return got, tmp


def cache_put(key, pages, tmp, langs, skip, meta):
    """Keeps what was read (pictures copied from tmp, before they are moved into the notes); drops the oldest beyond
    CACHE_KEEP. A cache that can't be written is only a slower next time."""
    if not CACHE_DIR:
        return
    try:
        part = os.path.join(CACHE_DIR, key + ".part")
        shutil.rmtree(part, ignore_errors=True)
        os.makedirs(os.path.join(part, "img"))
        if tmp:
            for f in glob.glob(os.path.join(tmp, "*")):
                shutil.copy(f, os.path.join(part, "img"))
            pages = [(n, re.sub(r"(!\[[^\]]*\]\()[^)]*/([^/)]*\))", r"\1\2", t)) for n, t in pages]   # pictures by name: found in a new folder later
        with open(os.path.join(part, "read.json"), "w", encoding="utf-8") as f:
            json.dump({"pages": pages, "langs": langs, "skip": skip, "meta": meta}, f, ensure_ascii=False)
        d = os.path.join(CACHE_DIR, key)
        shutil.rmtree(d, ignore_errors=True)
        os.rename(part, d)
        old = sorted((e for e in os.scandir(CACHE_DIR) if e.is_dir() and not e.name.endswith(".part")),
                     key=lambda e: e.stat().st_mtime, reverse=True)[CACHE_KEEP:]
        for e in old:
            shutil.rmtree(e.path, ignore_errors=True)
    except OSError:
        pass


# ---------- main ----------

BOPOMOFO = re.compile(r"[ㄅ-ㄩˇˋˊ˙]")


def unreadable(text):
    """Why a text layer can't be used, or None: U+FFFD from fonts without a Unicode map, or Big5
    bytes read as another encoding (Bopomofo and kana scattered through hanzi)."""
    body = re.sub(r"\s", "", text)
    if not body:
        return None
    if body.count("\ufffd") > 0.05 * len(body):
        return "text layer is replacement characters"
    if len(BOPOMOFO.findall(body)) > 0.02 * len(body):
        return "text layer is mis-encoded (Big5?)"
    return None


def process(pdf, dry, out_dir, force_ocr=False):
    rel_pdf = wiki.vrel(pdf)
    doc = pymupdf.open(pdf)
    key = cache_key(pdf, force_ocr) if CACHE_DIR else None
    got, tmp = cache_get(key) if key else (None, None)
    if got:
        return write_notes(pdf, rel_pdf, doc, dry, out_dir, got["pages"], tmp, (got["pages"], got["langs"]) if got["langs"] else None,
                           got["skip"], got["meta"], key)
    chunks, tmp = convert(doc)
    pages = [(c["metadata"].get("page_number") or i + 1, c["text"]) for i, c in enumerate(chunks)]
    plain = [re.sub(r"!\[[^\]]*\]\([^)]*\)|\s", "", t) for _, t in pages]
    chars = sum(map(len, plain))
    ocr = None
    # OCR when the text layer is missing (scans), unreadable, or covers under half the pages
    # (a JSTOR cover page in front of scanned pages, a book with only its front matter as text).
    why_ocr = ("asked" if force_ocr else
               "almost no text" if chars < 150 * max(1, doc.page_count) * 0.3 else
               unreadable("".join(plain)) or
               ("text on under half the pages" if doc.page_count >= 3 and
                sum(len(t) >= 100 for t in plain) < 0.5 * doc.page_count else None))
    if why_ocr:
        # Scanned PDF: the "images" are whole pages, so drop them and OCR the pages instead.
        for f in glob.glob(os.path.join(tmp, "*")):
            os.remove(f)
        os.rmdir(tmp)
        ocr = ocr_pages(doc)
        ok = ocr and sum(len(re.sub(r"\s", "", t)) for _, t in ocr[0]) >= 150 * max(1, doc.page_count) * 0.3
        not_en = win_not_english(*ocr) if ok else ""     # Chinese read by the English engine: not text
        if not ok or not_en:
            nchars = sum(len(re.sub(r"\s", "", t)) for _, t in ocr[0]) if ocr else 0
            why = "almost no text (scanned PDF?)" + (
                "; OCR can't be trusted, Chinese scan? (%s)" % not_en if not_en else
                "; OCR found too little text" + ("" if ocr_backend() != "windows-ocr" else " (%d characters)" % nchars) if ocr
                else "; OCR unavailable")
            missing = win_missing() if ocr and ocr_backend() == "windows-ocr" else []   # a language pack it may need isn't installed
            if missing:
                why += "; Windows OCR language missing: " + ", ".join(missing) + " (Windows lists: " + win_seen() + ")"
            if ocr and key and not missing:  # OCR missing for now: not kept, so it is tried again once there
                cache_put(key, [], None, None, why, None)
            return write_notes(pdf, rel_pdf, doc, dry, out_dir, [], None, None, why, None, None, no_ocr=not ocr, ocr_missing=missing)
        pages, langs = ocr
        tmp = None
    found = online(doc)
    if key:
        cache_put(key, pages, tmp, ocr[1] if ocr else None, None, found)
    return write_notes(pdf, rel_pdf, doc, dry, out_dir, pages, tmp, ocr, None, found, None)


def write_notes(pdf, rel_pdf, doc, dry, out_dir, pages, tmp, ocr, skip, meta, cached, no_ocr=False, ocr_missing=None):
    """The notes from what reading the PDF found (pages, pictures in tmp, OCR's (pages, languages)); `skip`: why it
    can't be converted. meta: what online() found, else None (then it is read from the PDF itself, which is quick)."""
    if skip:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
        if not dry and not out_dir and os.path.abspath(os.path.join(VAULT, rel_pdf)).startswith(RAW + os.sep):
            remember_skip(rel_pdf, skip, no_ocr, ocr_missing)
        return f"skip  {os.path.basename(pdf)}: {skip}; not converted"
    if ocr:
        langs = ocr[1]
    meta = metadata(doc, pages[0][1] if pages else "", meta)
    manual = read_chapter_list(pdf)
    if manual:
        meta.update(manual[0])
    title = safe_name(meta["title"]) or safe_name(os.path.splitext(os.path.basename(pdf))[0])
    sid = short_id(meta)
    if ocr:
        nimg = 0
        warns_ocr = [f"OCR ({'+'.join(langs)})"]
        ocr_fm = {"ocr": q((ocr_backend() or "apple-vision") + " " + "+".join(langs))}
    else:
        pages, nimg = place_images(pages, tmp, os.path.join(IMG_DIR, title), sid, dry)
        warns_ocr, ocr_fm = [], {}
    base = out_dir or RAW
    toc1 = manual[1] if manual and manual[1] else chapters_from_outline([(l, re.sub(r"[\x00-\x1f\x7f]", "", tt).strip(), pg) for l, tt, pg in doc.get_toc()], doc.page_count)
    is_book = bool(manual and manual[1]) or meta.get("type") in BOOK_TYPES \
        or (not meta.get("id") and doc.page_count >= 80 and len(toc1) >= 3)
    if not toc1:
        is_book = False     # a book's DOI but no chapters (an excerpt, one chapter): a single note
    warns = [w for w, bad in (("no author", not meta["authors"]), ("no date", not meta.get("published")),
                              ("no DOI/arXiv id, metadata from the PDF itself", not meta.get("id"))) if bad] + warns_ocr
    npages = doc.page_count
    doc.close()                 # before the PDF is renamed: Windows can't rename a file that is open

    if not is_book:
        path = unique_path(base, title)
        rel_pdf = wiki.vrel(rename_pdf(pdf, os.path.splitext(os.path.basename(path))[0], dry, out_dir))
        text = fm(meta, rel_pdf, ocr_fm) + "\n\n" + body_of(pages) + "\n"
        write(path, text, dry)
        new_rel = wiki.vrel(path)
        relinked = relink_wiki(meta, new_rel, dry or bool(out_dir))
        msg = f"add   {os.path.basename(path)}  ({npages} pages, {nimg} images"
    else:
        folder = os.path.join(base, title)
        new_pdf = rename_pdf(pdf, title, dry, out_dir)
        if manual and new_pdf != pdf:   # the chapter list follows the PDF's new name
            old_list = os.path.join(CHAPTERS_DIR, os.path.splitext(os.path.basename(pdf))[0] + ".txt")
            new_list = os.path.join(CHAPTERS_DIR, os.path.splitext(os.path.basename(new_pdf))[0] + ".txt")
            if not os.path.exists(new_list):
                os.rename(old_list, new_list)
        rel_pdf = wiki.vrel(new_pdf)
        bounds = [p for _, p in toc1] + [npages + 1]
        chapters = []
        if toc1 and toc1[0][1] > 1:
            chapters.append(("Front matter", 1, toc1[0][1] - 1))
        chapters += [(t, bounds[i], bounds[i + 1] - 1) for i, (t, _) in enumerate(toc1)]
        links = []
        for ct, a, b in chapters:
            body = body_of([x for x in pages if a <= x[0] <= b])
            if not re.sub(r"<!-- p\.\d+ -->|!\[\[[^\]]*\]\]|\s", "", body):
                continue                              # no text (e.g. a cover page): no note
            cname = f"{len(links):02d} {safe_name(ct)[:80]}"
            cmeta = dict(meta, title=f"{meta['title']} — {ct}", abstract="")
            index_rel = wiki.vrel(os.path.join(folder, title))
            extra = {"book": q(f"[[{index_rel}|{title}]]"), "pages": q(f"{a}–{b}"), **ocr_fm}
            ctext = fm(cmeta, rel_pdf, extra) + "\n\n" + body + "\n"
            write(os.path.join(folder, cname + ".md"), ctext, dry)
            links.append(f"- [[{wiki.vrel(os.path.join(folder, cname))}|{cname}]] (pp. {a}–{b})")
        index = fm(meta, rel_pdf, {"chapters": len(links), **ocr_fm}) + "\n\n## Chapters\n\n" + "\n".join(links) + "\n"
        write(os.path.join(folder, title + ".md"), index, dry)
        relinked = relink_wiki(meta, wiki.vrel(os.path.join(folder, title + ".md")), dry or bool(out_dir))
        msg = f"add   {title}/ (book: {len(chapters)} chapters, {npages} pages, {nimg} images"
    if relinked:
        msg += "; wiki page relinked: " + ", ".join(relinked)
    if warns:
        msg += "; " + "; ".join(warns)
    if cached:
        msg += "; read before, not again"
    return msg + ")" + ("  [dry run]" if dry else "")


def main():
    # The PDF libraries print notices straight to the terminal (some only at exit).
    # Send all of that to /dev/null and keep a private handle for this script's own lines.
    out = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")     # (PYTHONIOENCODING doesn't reach this one)
    null = os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    os.dup2(null, 2)
    try:
        run(out)
    except Exception as e:
        print(f"warn  pdf2raw failed ({type(e).__name__}: {e})", file=out)


def run(out):
    ap = argparse.ArgumentParser()
    ap.add_argument("pdfs", nargs="*", help="specific PDFs (default: every unconverted PDF under raw/assets/)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--out-dir", help="write notes here instead of raw/ (for testing)")
    ap.add_argument("--ocr", action="store_true", help="OCR every page, ignoring the PDF's text layer")
    a = ap.parse_args()
    global IMG_DIR
    if a.out_dir:   # test mode: images go next to the notes, wiki pages are not touched
        IMG_DIR = os.path.join(os.path.abspath(a.out_dir), "images")
    done = converted_pdfs()
    todo = [os.path.abspath(p) for p in a.pdfs] or sorted(
        p for d in PDF_DIRS for p in glob.glob(os.path.join(d, "**", "*.pdf"), recursive=True)
        if wiki.vrel(p) not in done
        and not skip_stands(wiki.vrel(p), p))
    if not todo:
        print("no new PDFs", file=out)
        return
    for pdf in todo:
        try:
            print(process(pdf, a.dry_run, a.out_dir, a.ocr), file=out)
        except Exception as e:  # one bad PDF must not stop the rest
            print(f"warn  {os.path.basename(pdf)}: conversion failed ({type(e).__name__}: {e})", file=out)


if __name__ == "__main__":
    main()
