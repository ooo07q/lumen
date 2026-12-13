"""Check that every interface string has English, Japanese and Korean: the T("…") and KL("…") literals in static/*.js and the
Chinese text in static/index.html must be keys of i18n-en.js, i18n-ja.js and i18n-ko.js, or rows of i18n-home.js
(Chinese, English, Japanese, Korean). Run after changing interface text."""
import json, os, re, sys
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "static")
read = lambda f: open(os.path.join(HERE, f), encoding="utf-8").read()
def table(f):
    t = read(f)
    return json.loads(t[t.index("{"):t.rindex("}") + 1])
EN, JA, KO = table("i18n-en.js"), table("i18n-ja.js"), table("i18n-ko.js")
for r in re.findall(r'\[((?:"(?:[^"\\]|\\.)*",\s*){3}"(?:[^"\\]|\\.)*")\]', read("i18n-home.js")):
    z, e, j, k = json.loads("[" + r + "]")
    EN.setdefault(z, e), JA.setdefault(z, j), KO.setdefault(z, k)
STR = r'("(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\')'
val = lambda lit: json.loads(lit) if lit[0] == '"' else json.loads('"' + lit[1:-1].replace("\\'", "'").replace('"', '\\"') + '"')
want = {}
def first_arg(t, i):
    """The first argument of a call whose text starts at i: up to the first comma or closing bracket at its own depth."""
    d, j = 0, i
    while j < len(t):
        c = t[j]
        if c in "\"'`":
            q, j = c, j + 1
            while j < len(t) and t[j] != q:
                j += 2 if t[j] == "\\" else 1
        elif c in "([{":
            d += 1
        elif c in ")]}":
            if not d:
                break
            d -= 1
        elif c == "," and not d:
            break
        j += 1
    return t[i:j]
def choices(arg):
    """The string literals that are answers of a ternary at the argument's own depth (right after ? or :)."""
    if "?" not in arg:
        return []
    return [val(m.group(1)) for m in re.finditer(r"[?:]\s*" + STR + r"\s*(?=[:),]|$)", arg)]
files = sorted(f for f in os.listdir(HERE) if f.endswith(".js") and not f.startswith("i18n"))
for f in files:
    t = read(f)
    for m in re.finditer(r"(?<![\w$.])(?:T|KL|L|TT|T0)\(" + STR, t):
        s = val(m.group(1))
        if re.search("[一-鿿]", s):
            want.setdefault(s, f)
    # a choice inside the call, T(a ? "…" : "…"): each answer of the ternary is a string to translate too
    for m in re.finditer(r"(?<![\w$.])(?:T|KL|L|TT|T0)\((?=[^\"'])", t):
        for s in choices(first_arg(t, m.end())):
            if re.search("[一-鿿]", s):
                want.setdefault(s, f)
html = read("index.html")
for s in re.findall(r'(?:title|placeholder|aria-label)="([^"]*[一-鿿][^"]*)"', html) + [t.strip() for t in re.findall(r">([^<>]*[一-鿿][^<>]*)<", html)]:
    want.setdefault(s, "index.html")
bad = 0
for name, D in (("English", EN), ("Japanese", JA), ("Korean", KO)):
    gone = sorted(w for w in want if w not in D)
    for w in gone:
        print("no %s:" % name, want[w], json.dumps(w, ensure_ascii=False))
    print("%s: %d of %d" % (name, len(want) - len(gone), len(want)))
    bad += len(gone)
for name, D in (("Japanese", JA), ("Korean", KO)):      # an English entry without one would show in English
    gone = [k for k in EN if k not in D]
    for k in gone:
        print("no %s:" % name, json.dumps(k, ensure_ascii=False))
    bad += len(gone)
sys.exit(1 if bad else 0)
