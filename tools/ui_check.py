#!/usr/bin/env python3
"""Checks for DESIGN.md that code can make: run before every commit, must report 0.

1. Jev's scores are only cut at 0.8 (yes) and 0.2 (no). The 0.7 and 0.6 that fill up a short list are in one place
   only: jevPick in static/kl.js.
2. Interface text uses Lumen's words, and no technical ones.
(Four languages: tools/i18n_check.py.)  With --self-test: plants a violation of each kind and must catch it.
"""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = re.compile(r"^(i18n|colors|km-demo|lu3d|avatar)")                # translations; drafts; drawings
PAGES = re.findall(r'src="([\w-]+\.js)"', open(os.path.join(ROOT, "static", "index.html"), encoding="utf-8").read())
SCORE = re.compile(r"(?:\.(?:p|score|rel|relevance|prob\w*)|\.each\[\w+\]|noul\([^()]*\)|float\(m\.group\(1\)\))\s*[<>]=?\s*(0?\.\d+)")
BAN = ["猜", "認得", "依意思找到", "用你的額度", "知識庫"]               # 猜, 認得: Lumen does not guess or "know" you
TECH = re.compile(r"raw/|Markdown|\blint\b|\bingest\b|\bAPI\b|\bJSON\b")
STR = re.compile(r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'|`(?:[^`\\]|\\.)*`')


def scores(name, text):
    return ["%s:%d  Jev 的分數用了 %s（只能用 0.8 和 0.2）" % (name, i, m.group(1)) for i, ln in enumerate(text.split("\n"), 1)
            for m in SCORE.finditer(ln) if float(m.group(1)) not in (0.8, 0.2)]


def words(name, text):
    out = []
    for m in STR.finditer(re.sub(r"(?m)(^|\s)//.*$", lambda x: " " * len(x.group(0)), text)):
        s = re.sub(r"^[^<>]*=\\?[\"'][^<>]*>|<[^>]*>|<[^>]*$|\$\{[^}]*\}", " ", m.group(0))
        if not re.search(r"[一-鿿]", s):
            continue
        for w in [b for b in BAN if b in s] + TECH.findall(s):
            out.append("%s:%d  「%s」 %s" % (name, text.count("\n", 0, m.start()) + 1, w, s[:60].replace("\n", " ")))
    return out


def run(files):
    return [x for n, t in files for x in (scores(n, t) + (words(n, t) if n.startswith("static/") else []))]


def main():
    if "--self-test" in sys.argv:
        bad = [("static/x.js", 'if (x.p >= .5) y = T("猜你想找");\nz = "API 金鑰";'), ("server.py", "if x.get('p') and r.score > 0.6: pass")]
        good = [("static/x.js", 'if (x.p >= .8 && x.p > .2) y = T("找到了"); // 猜'), ("server.py", "if r.score >= 0.8: pass")]
        ok = len(run(bad)) == 4 and not run(good)
        print("self-test", "ok" if ok else "FAILED", run(bad), run(good))
        return 0 if ok else 1
    files = [("static/" + f, open(os.path.join(ROOT, "static", f), encoding="utf-8").read()) for f in sorted(os.listdir(os.path.join(ROOT, "static")))
             if f.endswith(".js") and not SKIP.match(f) and (f in PAGES or not PAGES)]
    files.append(("server.py", open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()))
    out = run(files)
    print("\n".join(out + ["%d found in %d files" % (len(out), len(files))]))
    return 1 if out else 0


if __name__ == "__main__":
    sys.exit(main())
