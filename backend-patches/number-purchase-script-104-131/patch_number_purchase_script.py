#!/usr/bin/env python3
"""Number buying through the stock script, with quote -> emailed code -> purchase record.
Marker: number-purchase-script-104-131 (supersedes number-purchase-otp-104-131).

REPLACE (md5-guarded)  dist/controllers/Admin/NumberPurchaseController.js   plan, quote, code, run, record
                       dist/helpers/NumberPurchaseExecutor.js                starts the runner detached
                       dist/routers/Admin/numberPurchaseRoute.js             + options, status, send-code, record
                       dist/helpers/DidStockLifecycle.js                     Number Stock also shows the shelf
NEW                    dist/helpers/NumberPurchaseRules.js, NumberPurchaseSchema.js, NumberPurchaseMail.js,
                       NumberPurchaseRunner.js
INSTALL                /opt/did-inventory/stock-inventory.js   v2 of the rescued script: --plan (exact amounts,
                       local and/or toll-free), --request tag, price ceiling, event lines. Without --plan it is
                       byte-for-byte the old behaviour. Pinned by sha256 in NumberPurchaseRunner.js.
DIR                    /var/log/did-inventory (run logs)
Atomic writes; any failure restores every file. Idempotent. Usage: <dist> <files> [--check]"""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "number-purchase-script-104-131"; md5 = lambda b: hashlib.md5(b).hexdigest()
REPLACE = {
    "controllers/Admin/NumberPurchaseController.js": "6672a69de9ba4c1e23db13e866d57a78",
    "helpers/NumberPurchaseExecutor.js": "b4e122dba5acfc0c90f5d650a4b6573a",
    "routers/Admin/numberPurchaseRoute.js": "684d42b3a3e0b034386a4f9bbc3dc22b",
    "helpers/DidStockLifecycle.js": "30fe2cf865e4f9b0bc4227e2971f2cbb",
}
NEW = ["helpers/NumberPurchaseRules.js", "helpers/NumberPurchaseSchema.js", "helpers/NumberPurchaseMail.js", "helpers/NumberPurchaseRunner.js"]
SCRIPT_SRC, SCRIPT_DST = os.path.join(F, "opt/did-inventory/stock-inventory.js"), os.environ.get("NUMBER_STOCK_DIR", "/opt/did-inventory") + "/stock-inventory.js"
LOG_DIR = os.environ.get("NUMBER_PURCHASE_LOG_DIR", "/var/log/did-inventory")
src = lambda rel: open(os.path.join(F, rel), "rb").read()
cur = lambda p: open(p, "rb").read() if os.path.exists(p) else None

targets = [(os.path.join(d, r), src(r)) for r in list(REPLACE) + NEW] + [(SCRIPT_DST, open(SCRIPT_SRC, "rb").read())]
if all(cur(p) == b for p, b in targets):
    print("   already applied"); sys.exit(0)
for r, want in REPLACE.items():
    have = cur(os.path.join(d, r))
    if have is None: sys.exit(f"STOP: {r} is missing")
    if have != src(r) and md5(have) != want: sys.exit(f"STOP: {r} is {md5(have)}, expected {want} - it changed since this patch was written")
for r in NEW:
    have = cur(os.path.join(d, r))
    if have is not None and have != src(r): sys.exit(f"STOP: {r} already exists on the host with other content")
have = cur(SCRIPT_DST)
if have is not None and have != open(SCRIPT_SRC, "rb").read():
    sys.exit(f"STOP: {SCRIPT_DST} exists with other content (sha256 {hashlib.sha256(have).hexdigest()[:16]}) - not overwritten")
print(f"   md5 ok on {len(REPLACE)} files; {len(NEW)} new; script -> {SCRIPT_DST} (sha256 {hashlib.sha256(open(SCRIPT_SRC,'rb').read()).hexdigest()[:16]})")
if CHECK: sys.exit(0)

stamp = time.strftime("%Y%m%d-%H%M%S"); done = []   # (path, backup or None)
try:
    for p, body in targets:
        old = cur(p)
        if old == body: continue
        os.makedirs(os.path.dirname(p), exist_ok=True)
        bak = None
        if old is not None:
            bak = f"{p}.bak-{TAG}-{stamp}"; shutil.copy2(p, bak)
        with open(p + ".tmp", "wb") as fh: fh.write(body)
        os.chmod(p + ".tmp", 0o644); os.replace(p + ".tmp", p); done.append((p, bak))
    os.makedirs(LOG_DIR, mode=0o750, exist_ok=True)
except Exception as e:
    for p, bak in reversed(done):
        if bak: shutil.copy2(bak, p)
        else: os.remove(p)
    sys.exit(f"STOP: write failed ({e}); every file restored")
for p, bak in done: print(f"   wrote {p}" + (f"  (backup {os.path.basename(bak)})" if bak else "  (new)"))
