#!/usr/bin/env python3
"""Scanned PDFs through tools/pdf2raw.py (ticket #18). No Jev, no AI; the network only for uv to fetch packages.

  python3 tools/pdf_ocr_test.py [path/to/uv[.exe]]      (uv: the argument, else LUMEN_UV, else the one on PATH)

It draws small scanned PDFs at run time (generic sentences rendered with a system font, embedded as pictures, no
text layer) in a temp vault: an English page, a Traditional Chinese page, a vertical Chinese page, and a two-page
spread. It runs pdf2raw the way wiki.py convert_pdfs does (wiki.pdf2raw_cmd: uv and its --with list), then checks the
notes and their `ocr:` frontmatter (Mac: apple-vision, Windows: windows-ocr). What it checks depends on the OCR
languages the computer has:
  - Mac, or Windows with Traditional Chinese: all five scans are read ("zh-Hant installed: tested reading");
  - Windows without it: the two Chinese scans are skipped with ocr_missing == ["zh-Hant"], server.py's api_queue
    reports it, English still reads ("zh-Hant missing: tested the missing-language report").
It also checks, with fakes, the WinRT result -> (text, x, y, height) conversion, the CJK space joining, the Windows
engine pick and the retry once a missing language is installed. Exit status is not 0 on a failure.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
WIN = sys.platform == "win32"

EN = ["The quick brown fox jumps over the lazy dog.", "A short test page with plain words only.",
      "Reading these lines needs no special setup.", "Every sentence here is made up for testing."]
ZH = ["今天早上的天氣非常晴朗", "我們一起走到附近的公園", "路邊的樹木長出了新葉子", "孩子們在草地上開心玩耍",
      "傍晚時大家一起回家吃飯", "晚餐之後還要整理房間"]
ZH_DENSE = ["今天早上的天氣非常晴朗", "我們一起走到附近的公園", "路邊的樹木長出了新葉子", "孩子們在草地上開心玩耍",
            "傍晚時大家一起回家吃飯", "晚餐之後還要整理房間"] * 4     # 24 lines
ZH_V = ["今天早上的天氣非常晴朗", "我們一起走到附近的公園", "路邊的樹木長出了新葉子", "孩子們在草地上開心玩耍",
        "傍晚時大家一起回家吃飯"]
ZH_BIG = ["今天天氣很好呢", "我們去公園玩耍", "樹木長出新葉子", "孩子們在玩耍", "大家一起回家吃", "晚餐非常豐盛", "飯後一起去散步", "月亮今晚很明亮"]
ZH_SMALL = [(ZH[i % 6] + ZH_DENSE[(i + 2) % 6] + ZH[(i + 4) % 6])[:40] for i in range(56)]    # 56 lines of 33-40 characters
ZH_BOOK = ["第3章　春天的公園", "「今天的天氣非常晴朗，」他說。", "我們在2026年4月走到公園，", "路邊有12棵樹，都長出了新葉子。",
           "孩子們在草地上玩耍，", "「別跑太快！」母親喊著。", "傍晚時大家一起回家吃飯，", "晚餐之後還要整理房間。"]
MIX_ZH = ["今天早上的天氣非常晴朗", "我們一起走到附近的公園", "路邊的樹木長出了新葉子", "孩子們在草地上開心玩耍",
          "傍晚時大家一起回家吃飯", "晚餐之後還要整理房間"]
MIX_EN = ["The weather was clear and warm this morning.", "Children played on the grass near the park.",
          "We walked home together before the evening meal."]
MIX = [MIX_ZH[0], MIX_ZH[1], MIX_EN[0], MIX_ZH[2], MIX_ZH[3], MIX_EN[1], MIX_ZH[4], MIX_ZH[5], MIX_EN[2]]
FIG_WORD = "圖一"
LEFT = ["Left page first line here.", "Left page second line here.", "Left page third line here.", "Left page last line here."]
RIGHT = ["Right page first line here.", "Right page second line here.", "Right page third line here.", "Right page last line here."]


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def font_path(cjk):
    c = ([r"C:\Windows\Fonts\msjh.ttc", r"C:\Windows\Fonts\mingliu.ttc", r"C:\Windows\Fonts\msyh.ttc"] if WIN else
         ["/System/Library/Fonts/STHeiti Medium.ttc", "/System/Library/Fonts/Hiragino Sans GB.ttc",
          "/System/Library/Fonts/Supplemental/Songti.ttc"])
    l = [r"C:\Windows\Fonts\arial.ttf"] if WIN else ["/System/Library/Fonts/Supplemental/Arial.ttf"]
    for p in (c if cjk else l + c):
        if os.path.exists(p):
            return p
    sys.exit("no system font found for the test pages")


# ---------- inner mode: runs under uv (pymupdf4llm, pillow, numpy), never needs the OCR packages ----------

def make_pdfs(out):
    import pymupdf
    from PIL import Image, ImageDraw, ImageFont

    def save(name, img):
        doc = pymupdf.open()
        page = doc.new_page(width=img.width * 72 / 200, height=img.height * 72 / 200)   # the image at 200 dpi
        buf = __import__("io").BytesIO()
        img.save(buf, "PNG")
        page.insert_image(page.rect, stream=buf.getvalue())
        doc.save(os.path.join(out, name))

    def sheet(w, h):
        im = Image.new("L", (w, h), 255)
        return im, ImageDraw.Draw(im)

    f_en, f_zh = font_path(False), font_path(True)
    im, d = sheet(1654, 2339)                                       # Chinese, dense: 24 lines
    ft = ImageFont.truetype(f_zh, 44)
    for i, t in enumerate(ZH_DENSE):
        d.text((160, 120 + i * 88), t, font=ft, fill=0)
    save("dense.pdf", im)
    im, d = sheet(1654, 2339)                                       # Chinese, big type: few characters a line
    ft = ImageFont.truetype(f_zh, 150)
    for i, t in enumerate(ZH_BIG):
        d.text((160, 100 + i * 250), t, font=ft, fill=0)
    save("big.pdf", im)
    im, d = sheet(1654, 2339)                                       # Chinese, small type over the whole page
    ft = ImageFont.truetype(f_zh, 26)
    for i, t in enumerate(ZH_SMALL):
        d.text((100, 80 + i * 39), t, font=ft, fill=0)
    save("small.pdf", im)
    import numpy as np                                               # Chinese, a noisy grey scan: speckle, slight tilt
    im, d = sheet(1654, 2339)
    im.paste(225, (0, 0, im.width, im.height))
    ft = ImageFont.truetype(f_zh, 50)
    for i, t in enumerate(ZH):
        d.text((160, 200 + i * 120), t, font=ft, fill=40)
    im = im.rotate(1.5, fillcolor=225, resample=Image.BICUBIC)
    a = np.asarray(im).astype(float) + np.random.RandomState(1).normal(0, 14, (im.height, im.width))
    a[np.random.RandomState(2).rand(*a.shape) < 0.004] = 40
    save("noisy.pdf", Image.fromarray(np.clip(a, 0, 255).astype("uint8")))
    im, d = sheet(1654, 2339)                                       # Chinese, a book page: 「」，。 and digits
    ft = ImageFont.truetype(f_zh, 50)
    for i, t in enumerate(ZH_BOOK):
        d.text((160, 200 + i * 120), t, font=ft, fill=0)
    save("book.pdf", im)
    im, d = sheet(1654, 2339)                                       # English with a picture, a bar chart and one Chinese word
    fte, ftz = ImageFont.truetype(f_en, 46), ImageFont.truetype(f_zh, 46)
    for i, t in enumerate(EN):
        d.text((160, 150 + i * 90), t, font=fte, fill=0)
    d.rectangle((160, 600, 1300, 1000), fill=140)
    d.ellipse((400, 650, 900, 950), fill=60)
    for i in range(4):
        d.rectangle((160, 1100 + i * 80, 160 + 250 * (i + 1), 1150 + i * 80), fill=0)
    d.text((160, 1500), "Figure 1: plain bars " + FIG_WORD, font=ftz, fill=0)
    save("figure.pdf", im)
    im, d = sheet(1654, 2339)                                       # Chinese and English lines on one page
    ftz, fte = ImageFont.truetype(f_zh, 50), ImageFont.truetype(f_en, 42)
    for i, t in enumerate(MIX):
        d.text((160, 200 + i * 110), t, font=ftz if i not in (2, 5, 8) else fte, fill=0)
    save("mixed.pdf", im)
    im, d = sheet(1654, 2339)                                       # English
    ft = ImageFont.truetype(f_en, 46)
    for i, t in enumerate(EN):
        d.text((160, 200 + i * 110), t, font=ft, fill=0)
    save("english.pdf", im)
    im, d = sheet(1654, 2339)                                       # Chinese, horizontal
    ft = ImageFont.truetype(f_zh, 52)
    for i, t in enumerate(ZH):
        d.text((160, 200 + i * 120), t, font=ft, fill=0)
    save("chinese.pdf", im)
    im, d = sheet(1654, 2339)                                       # Chinese, vertical: columns right to left
    ft = ImageFont.truetype(f_zh, 60)
    for c, t in enumerate(ZV := ZH_V):
        for j, ch in enumerate(t):
            d.text((1400 - c * 150, 200 + j * 85), ch, font=ft, fill=0)
    save("vertical.pdf", im)
    im, d = sheet(2339, 1654)                                       # a two-page spread (landscape, empty gutter)
    ft = ImageFont.truetype(f_en, 40)
    for i, (a, b) in enumerate(zip(LEFT, RIGHT)):
        d.text((140, 250 + i * 140), a, font=ft, fill=0)
        d.text((1400, 250 + i * 140), b, font=ft, fill=0)
    save("spread.pdf", im)


class Obj:
    def __init__(self, **kw):
        self.__dict__.update(kw)


def unit_tests():
    """The Windows code against fakes of the WinRT classes (the real ones exist only on Windows)."""
    import asyncio, io, types
    sys.path.insert(0, HERE)
    import pdf2raw
    import wiki
    from PIL import Image

    def check(cond, what):
        if not cond:
            fail("unit: " + what)

    # CJK space joining: Windows spaces CJK characters apart
    check(pdf2raw.win_join(["今", "天", "天", "氣"]) == "今天天氣", "CJK words joined without spaces")
    check(pdf2raw.win_join(["Hello", "world", "你", "好", "2026"]) == "Hello world你好2026", "mixed line joined")
    check(pdf2raw.win_join(["a", " ", "b"]) == "a b", "blank words skipped")
    # tuples: (text, x, y_top, height), 0-1
    t = pdf2raw.win_tuples([(["Hi", "you"], [(10, 20, 30, 10), (50, 22, 30, 12)])], 100, 200)
    check(t == [("Hi you", 0.1, 0.1, 0.07)], "tuples %r" % (t,))
    check(pdf2raw.win_tuples([([], [])], 10, 10) == [], "empty line dropped")
    check(pdf2raw.lines_to_text(pdf2raw.win_tuples([(["今", "天"], [(0, 0, 10, 10)]), (["好"], [(0, 11, 10, 10)])], 100, 100)) == "今天好",
          "CJK lines run together")
    col = lambda x: (list("今天早上的天氣"), [(x, 100 + 60 * i, 50, 55) for i in range(7)])
    row = (list("今天早上"), [(100 + 60 * i, 500, 55, 55) for i in range(4)])
    check(pdf2raw.win_is_vertical([col(900), col(750), col(600)]), "columns are vertical text")
    check(not pdf2raw.win_is_vertical([row, row, row]) and not pdf2raw.win_is_vertical([]), "rows are not")
    good = "The quick brown fox jumps over the lazy dog. Reading these lines needs no special setup at all."
    junk = "J E 7 U fi §C Jl qF ~ | xq zzv wk 3 + Vv ; l1 rn ll ii hh -- ' I l | 1 7"
    check(pdf2raw.english_share(good) > 0.8 and pdf2raw.english_share(junk) < 0.2 and pdf2raw.english_share("") == 0,
          "english_share %.2f / %.2f" % (pdf2raw.english_share(good), pdf2raw.english_share(junk)))
    from PIL import Image, ImageDraw, ImageFont
    f_en, f_zh = ImageFont.truetype(font_path(False), 23), ImageFont.truetype(font_path(True), 25)   # 100 dpi
    im = Image.new("L", (800, 1100), 255)
    d = ImageDraw.Draw(im)
    en, rows = [], []
    for i, t in enumerate(MIX_EN * 2):                       # six English lines, read
        d.text((60, 60 + i * 60), t, font=f_en, fill=0)
        en.append((t, 60 / 800, (60 + i * 60) / 1100, 28 / 1100))
    for i, t in enumerate(MIX_ZH[:4]):                       # four Chinese lines no OCR line covers
        d.text((60, 460 + i * 60), t, font=f_zh, fill=0)
    d.rectangle((60, 760, 600, 900), fill=120)               # a picture, rules, and a bar chart
    for y in (920, 930):
        d.line((60, y, 700, y), fill=0, width=2)
    for i in range(3):
        d.rectangle((60, 950 + i * 40, 60 + 150 * (i + 1), 975 + i * 40), fill=0)
    pix = Obj(samples=im.tobytes(), width=800, height=1100, stride=800)
    check(pdf2raw.unread_bands(pix, en) == (6, 4), "unread_bands: %r" % (pdf2raw.unread_bands(pix, en),))
    check(pdf2raw.unread_bands(pix, []) == (0, 0), "unread_bands without lines")
    check(pdf2raw.english_share("\n".join(MIX_EN)) > 0.6, "english_share of English")
    import tempfile
    fake_path = os.path.join(tempfile.mkdtemp(), "x.pdf")
    open(fake_path, "wb").write(b"%PDF")
    rel2 = wiki.vrel(fake_path)
    mt = os.path.getmtime(fake_path)
    real_b, real_m, real_s = pdf2raw.ocr_backend, pdf2raw.win_missing, pdf2raw.skipped
    try:
        pdf2raw.ocr_backend = lambda: "windows-ocr"
        for entry, missing, want, what in (({"mtime": mt, "ocr_missing": ["zh-Hant"]}, ["zh-Hant"], True, "still missing: stands"),
                                           ({"mtime": mt, "ocr_missing": ["zh-Hant"]}, [], False, "installed now: read again"),
                                           ({"mtime": mt}, [], True, "no language involved: stands"),
                                           ({"mtime": mt - 5, "ocr_missing": ["zh-Hant"]}, ["zh-Hant"], False, "PDF changed: read again")):
            pdf2raw.win_missing, pdf2raw.skipped = (lambda m=missing: m), (lambda e=entry: {rel2: e})
            check(pdf2raw.skip_stands(rel2, fake_path) == want, "skip_stands: " + what)
    finally:
        pdf2raw.ocr_backend, pdf2raw.win_missing, pdf2raw.skipped = real_b, real_m, real_s
    # language tags
    for tag, want in [("zh-Hant-TW", "zh-Hant"), ("zh-TW", "zh-Hant"), ("zh-Hans-CN", None), ("en-US", "en"), ("en", "en"), ("de-DE", None)]:
        check(wiki.ocr_tag(tag) == want, "ocr_tag(%r)" % tag)

    # the engine pick and the WinRT call path, with fake winrt modules
    class Lang:
        def __init__(self, tag):
            self.language_tag = tag

    class Rect:
        def __init__(self, x, y, w, h):
            self.x, self.y, self.width, self.height = x, y, w, h

    calls = []

    def fake(name, **attrs):
        m = types.ModuleType(name)
        m.__dict__.update(attrs)
        sys.modules[name] = m
        return m

    class Engine:
        def __init__(self, tag):
            self.tag = tag

        async def recognize_async(self, bmp):
            calls.append(self.tag)
            w = lambda s, x: Obj(text=s, bounding_rect=Rect(x, 40, 20, 30))
            return Obj(lines=[Obj(words=[w("你", 100), w("好", 120)]), Obj(words=[w("ok", 300)])])

    class OcrEngine:
        installed = ["en-US", "zh-Hant-TW"]
        max_image_dimension = 4000
        available_recognizer_languages = property(lambda self: [Lang(t) for t in OcrEngine.installed])

        @staticmethod
        def try_create_from_language(lang):
            return Engine(wiki.ocr_tag(lang.language_tag))

    class Meta(type):
        available_recognizer_languages = property(lambda cls: [Lang(t) for t in cls.installed])

    OcrEngine = Meta("OcrEngine", (), dict(vars(OcrEngine)))

    async def aw(v):
        return v

    class Writer:
        def __init__(self, s): pass
        def write_bytes(self, b): pass
        def store_async(self): return aw(1)
        def flush_async(self): return aw(True)
        def detach_stream(self): pass

    class Stream:
        def seek(self, n): pass

    class Decoder:
        pixel_width, pixel_height = 400, 200
        @staticmethod
        def create_async(stream): return aw(Decoder)
        @staticmethod
        def get_software_bitmap_async(): return aw(object())

    for n in ("winrt", "winrt.windows", "winrt.windows.media", "winrt.windows.graphics", "winrt.windows.storage"):
        fake(n)
    fake("winrt.windows.media.ocr", OcrEngine=OcrEngine)
    fake("winrt.windows.graphics.imaging", BitmapDecoder=Decoder)
    fake("winrt.windows.storage.streams", DataWriter=Writer, InMemoryRandomAccessStream=Stream)
    buf = io.BytesIO()
    Image.new("L", (400, 200), 255).save(buf, "PNG")
    png = buf.getvalue()

    pdf2raw._WIN.clear()
    lines = pdf2raw.win_lines(png, ["zh-Hant", "en-US"])
    check(calls == ["zh-Hant"] and lines[0][0] == "你好" and lines[1][0] == "ok", "zh engine used, CJK joined: %r %r" % (calls, lines))
    check(abs(lines[0][1] - 0.25) < 1e-9 and abs(lines[0][2] - 0.2) < 1e-9 and abs(lines[0][3] - 0.15) < 1e-9, "normalised: %r" % (lines[0],))
    calls.clear()
    pdf2raw.win_lines(png, ["en-US"])
    check(calls == ["en"], "en engine for English: %r" % calls)
    check(pdf2raw.win_missing() == [], "nothing missing when both are installed")
    OcrEngine.installed = ["en-US"]
    pdf2raw._WIN.clear()
    calls.clear()
    pdf2raw.win_lines(png, ["zh-Hant", "en-US"])
    check(calls == ["en"] and pdf2raw.win_missing() == ["zh-Hant"], "zh missing: falls back to en, reports zh-Hant")
    OcrEngine.installed = []
    pdf2raw._WIN.clear()
    check(pdf2raw.win_lines(png, ["en-US"]) == [] and pdf2raw.win_missing() == ["zh-Hant", "en"], "no engine: no lines, both missing")

    # a skip waits for the language: kept while it is missing, tried again once it is installed
    att = os.path.join(wiki.VAULT, "Attachments")
    os.makedirs(att, exist_ok=True)
    pdf = os.path.join(att, "scan.pdf")
    open(pdf, "wb").write(b"%PDF-1.4\n")
    rel = wiki.vrel(pdf)
    wiki.choose_pdfs([rel])                      # only PDFs the user picked are tried (again)
    with open(wiki.PDF2RAW_SKIPPED, "w", encoding="utf-8") as f:
        json.dump({rel: {"reason": "x", "mtime": os.path.getmtime(pdf), "ocr_missing": ["zh-Hant"]}}, f)
    real = wiki.installed_ocr_langs
    try:
        wiki.installed_ocr_langs = lambda: {"en"}
        todo, failed = wiki.waiting_pdfs()
        check([r for r, _ in failed] == [rel] and not todo, "skip kept while zh-Hant is missing")
        check(wiki.ocr_missing_pdfs(failed) == ["zh-Hant"], "missing reported")
        wiki.installed_ocr_langs = lambda: {"en", "zh-Hant"}
        todo, failed = wiki.waiting_pdfs()
        check(todo == [rel] and not failed, "tried again once zh-Hant is installed")
        wiki.installed_ocr_langs = lambda: None
        todo, failed = wiki.waiting_pdfs()
        check(todo == [rel] and not failed, "tried again when Windows can't be asked")
        check(wiki.ocr_missing_pdfs([(rel, "x")]) == ["zh-Hant"], "the skip entry's word stands when Windows can't be asked")
    finally:
        wiki.installed_ocr_langs = real
        os.remove(wiki.PDF2RAW_SKIPPED)
        os.remove(pdf)
    print("ok  unit tests (WinRT fakes, CJK joining, retry rule)")


# ---------- outer mode ----------

def squash(s):
    return "".join(s.split())


def similar(want, got):
    """How much of `want` (in order) is in `got`, 0-1."""
    import difflib
    a, b = squash(want), squash(got)
    m = difflib.SequenceMatcher(None, a, b, autojunk=False)
    return sum(x.size for x in m.get_matching_blocks()) / max(1, len(a))


KEEP = os.path.join(tempfile.gettempdir(), "lumen-ocr-last-enonly.txt")   # where the en-only run left its folder


def retry_after_install(uv, tmp):
    """Run 2 on Windows: the language was installed after run 1 (en-only) left its vault and data folder; the retry the app
    makes (wiki.waiting_pdfs, then wiki.convert_pdfs) must turn the skipped Chinese scan into a note."""
    if not os.path.exists(KEY := KEEP):
        print("no en-only run before this one: the retry after installing was not tested")
        return
    old = open(KEY, encoding="utf-8").read().strip()
    os.remove(KEY)
    vault, data = os.path.join(old, "vault"), os.path.join(old, "data")
    skipf = os.path.join(data, ".pdf2raw_skipped.json")
    before = open(skipf, encoding="utf-8").read() if os.path.exists(skipf) else "(none)"
    code = ("import sys; sys.path.insert(0, %r); import wiki; todo, failed = wiki.waiting_pdfs(); "
            "print('waiting:', todo, 'failed:', [f for f, _ in failed]); wiki.convert_pdfs()" % HERE)
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, encoding="utf-8",
                       env=dict(os.environ, LUMEN_VAULT=vault, LUMEN_DATA=data, LUMEN_UV=uv, PYTHONIOENCODING="utf-8"))
    after = open(skipf, encoding="utf-8").read() if os.path.exists(skipf) else "(none)"
    note = [f for f in os.listdir(vault) if f.endswith(".md") and "chinese" in open(os.path.join(vault, f), encoding="utf-8").read()[:600]]
    print("retry after installing zh-Hant:\n" + r.stdout + r.stderr[-800:])
    if not note:
        fail("the skipped Chinese scan did not become a note after zh-Hant was installed.\nskip entry before: %s\nafter: %s"
             % (before, after))
    print("ok  retry after installing: chinese.pdf became " + note[0])


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) > 2 and sys.argv[1] == "--inner":
        os.environ.setdefault("LUMEN_VAULT", sys.argv[3] if len(sys.argv) > 3 else tempfile.mkdtemp())
        return make_pdfs(sys.argv[2]) if sys.argv[2] != "unit" else unit_tests()
    uv = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else (os.environ.get("LUMEN_UV") or shutil.which("uv"))
    if not uv or not os.path.exists(uv):
        fail("uv not found: pass its path as the first argument")
    tmp = tempfile.mkdtemp(prefix="lumen-ocr-")
    vault, data, app = (os.path.join(tmp, n) for n in ("vault", "data", "app"))
    att = os.path.join(vault, "Attachments")
    for d in (att, data, os.path.join(app, "bin")):
        os.makedirs(d)
    env = dict(os.environ, LUMEN_VAULT=vault, LUMEN_DATA=data, PYTHONIOENCODING="utf-8", LUMEN_NO_RECENT="1")
    sys.path.insert(0, HERE)
    os.environ.update(LUMEN_VAULT=vault, LUMEN_DATA=data)
    import wiki                                           # LUMEN_VAULT / LUMEN_DATA are read when it loads
    import importlib
    importlib.reload(wiki)
    base = [uv, "run", "--quiet", "--no-project", "--python", wiki.PDF2RAW_PYTHON, "--with", "pymupdf4llm>=2.1,<3", "--with", "numpy", "--with", "pillow"]
    me = os.path.abspath(__file__)

    def run(cmd, **kw):
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", env=env, **kw)
        if r.returncode:
            fail("%s\n%s\n%s" % (" ".join(cmd[-3:]), r.stdout, r.stderr[-2000:]))
        return r.stdout

    run(base + ["python", me, "--inner", "unit", vault])
    print("ok  unit tests (WinRT fakes, CJK joining, retry rule)")
    run(base + ["python", me, "--inner", att, vault])
    print("ok  made the scanned PDFs in " + att)

    out = run(wiki.pdf2raw_cmd(uv))                       # as wiki.py convert_pdfs does
    print(out.strip())

    have = wiki.installed_ocr_langs() if WIN else None
    if WIN and "zh-Hant" in (have or set()):
        retry_after_install(uv, tmp)
    zh = True if not WIN else "zh-Hant" in (have or set())
    if WIN and "en" not in (have or set()):
        fail("Windows has no English OCR language: the test needs it (installed: %r)" % have)
    print("zh-Hant installed: tested reading" if zh else "zh-Hant missing: tested the missing-language report")

    notes = {}
    for fn in os.listdir(vault):
        if fn.endswith(".md"):
            t = open(os.path.join(vault, fn), encoding="utf-8").read()
            notes[t.split("pdf:", 1)[1].split("]]")[0] if "pdf:" in t else fn] = t
    skipped = json.load(open(os.path.join(data, ".pdf2raw_skipped.json"), encoding="utf-8")) \
        if os.path.exists(os.path.join(data, ".pdf2raw_skipped.json")) else {}
    backend = "windows-ocr" if WIN else "apple-vision"

    def note_of(name):
        for k, t in notes.items():
            if name in k:
                return t
        return None

    def read(name, want, needle=0.8):
        t = note_of(name)
        if t is None:
            fail("%s: no note was made (skipped: %r; output: %s)" % (name, skipped, out))
        if 'ocr: "%s ' % backend not in t:
            fail("%s: no `ocr: %s ...` in the frontmatter" % (name, backend))
        body = t.split("\n---", 1)[1]
        got = similar(want, body)
        if got < needle:
            fail("%s: only %.0f%% of the text was read: %r" % (name, got * 100, body[:400]))
        print("ok  %s read (%.0f%%): %s" % (name, got * 100, [l for l in t.splitlines() if l.startswith("ocr:")][0]))
        return body

    read("english", " ".join(EN))
    read("figure", " ".join(EN), 0.8)                  # a picture, bars and one Chinese word don't make it unread
    body = read("spread", " ".join(LEFT + RIGHT))
    if squash(body).find(squash(LEFT[-1])) > squash(body).find(squash(RIGHT[0])):
        fail("spread: the left page should come before the right one")
    print("ok  spread: left page, then right page")
    hard = {"chinese": ("".join(ZH), 0.7), "dense": ("".join(ZH_DENSE), 0.7), "vertical": ("".join(ZH_V), 0.6),
            "big": ("".join(ZH_BIG), 0.7), "small": ("".join(ZH_SMALL), 0.6), "noisy": ("".join(ZH), 0.5),
            "book": ("".join(ZH_BOOK), 0.6), "mixed": ("".join(MIX), 0.7)}
    if zh:
        for name, (want, needle) in hard.items():
            read(name, want, needle)
        body = note_of("mixed")                                    # both languages in the one note, each readable
        for what, needle in ((MIX_ZH[3], 0.8), (MIX_EN[1], 0.9)):
            if similar(what, body) < needle:
                fail("mixed: %r is not readable in %r" % (what, body[:500]))
        print("ok  mixed: a Chinese line and an English sentence both read")
        return
    for name in hard:     # the English engine alone: none of them may become a note; each says why it was skipped
        if note_of(name) is not None:
            fail("%s: written as a note although zh-Hant is missing: %r" % (name, note_of(name)[:600]))
        s = next((v for k, v in skipped.items() if name in k), None)
        if not s or s.get("ocr_missing") != ["zh-Hant"] or s.get("no_ocr"):
            fail("%s: skip entry should have ocr_missing == ['zh-Hant'] and no no_ocr, got %r" % (name, s))
        r = s["reason"]
        print("ok  %-8s skipped, ocr_missing == ['zh-Hant']; decided by: %s; %s" % (
            name, "not-English" if "no English" in r else "too-little-text" if "too little" in r else "other", r))
    wiki.choose_pdfs(["Attachments/" + f for f in os.listdir(att) if f.endswith(".pdf")])   # the user picked them
    with open(KEEP, "w", encoding="utf-8") as f:       # run 2 (after the language is installed) retries this vault
        f.write(tmp)
    # server.py's api_queue reports it (in this process, with the server's own code)
    sys.argv = [os.path.join(REPO, "server.py")]
    os.environ.update(LUMEN_APP_DIR=app, LUMEN_NO_BACKGROUND="1")
    sys.path.insert(0, REPO)
    os.chdir(REPO)
    import server
    server.open_vault(vault)
    server.wiki.choose_pdfs(["Attachments/" + f for f in os.listdir(att) if f.endswith(".pdf")])
    code, q = server.api_queue({})
    pdfs = q["pdfs"]
    if code != 200 or pdfs.get("ocr_missing") != ["zh-Hant"] or pdfs.get("no_ocr") or "scan_ocr" in pdfs:
        fail("api_queue pdfs: %r" % (pdfs,))
    print("ok  api_queue: pdfs.ocr_missing == ['zh-Hant']")


if __name__ == "__main__":
    main()
    print("all ok")
