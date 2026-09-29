#!/usr/bin/env python3
"""Prove a dist patch on a COPY of the live bundle, never the live file.

For each patch given: copy the reference bundle, run --check, run --apply,
confirm the mark is present and the second --apply is a no-op, then syntax-check
the outer bundle AND re-parse every eval'd module (node --check on the bundle
alone does not parse the module strings). Exit non-zero on any failure.

    python3 harness.py <reference-bundle.js> patch_a.py [patch_b.py ...]
"""
import json, os, re, shutil, subprocess, sys, tempfile

def modules(text):
    i = 0
    while True:
        i = text.find('eval("', i)
        if i < 0: return
        j = i + 6; buf = []
        while j < len(text):
            c = text[j]
            if c == "\\": buf.append(text[j:j+2]); j += 2; continue
            if c == '"': break
            buf.append(c); j += 1
        yield json.loads('"' + "".join(buf) + '"'); i = j

def syntax_ok(js, label):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
        f.write(js); p = f.name
    r = subprocess.run(["node", "--check", p], capture_output=True, text=True)
    os.unlink(p)
    if r.returncode != 0:
        print(f"SYNTAX FAIL in {label}:\n{r.stderr[:800]}"); return False
    return True

def main(ref, patches):
    work = tempfile.mkdtemp(prefix="dist-patch-")
    bundle = os.path.join(work, "index.js"); shutil.copy(ref, bundle)
    ok = True
    for patch in patches:
        for mode in ("--check", "--apply"):
            r = subprocess.run([sys.executable, patch, mode, bundle], capture_output=True, text=True)
            print(f"{os.path.basename(patch)} {mode}: {r.stdout.strip()}")
            if r.returncode != 0: ok = False
        r = subprocess.run([sys.executable, patch, "--apply", bundle], capture_output=True, text=True)
        if "already applied" not in r.stdout: print(f"{patch}: second apply was not a no-op"); ok = False
    text = open(bundle, encoding="utf-8").read()
    ok &= syntax_ok(text, "outer bundle")
    n = 0
    for n, mod in enumerate(modules(text), 1):
        src = re.search(r"sourceURL=webpack://[^/]+/(.*?)\?", mod)
        # a module body is a function body; wrap it so `return`/`exports` parse
        if not syntax_ok("(function(module, exports, __webpack_require__){" + mod + "\n})", src.group(1) if src else f"module {n}"): ok = False
    print(f"{n} modules re-parsed; {'ALL OK' if ok else 'FAILED'}")
    shutil.rmtree(work); return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2:]))
