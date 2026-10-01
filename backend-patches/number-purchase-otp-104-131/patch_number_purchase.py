#!/usr/bin/env python3
"""Super-admin number buying on Number Stock, approved by a code emailed to admin@ucaas.co.in.
Marker: number-purchase-otp-104-131.

NEW   controllers/Admin/NumberPurchaseController.js   request / resend / verify / cancel / list (see its header)
NEW   helpers/NumberPurchaseExecutor.js               the purchase step - queues only, until the DIDWW script
NEW   routers/Admin/numberPurchaseRoute.js            super-admin only; RateLimit on the code routes
EDIT  routers/Admin/index.js                          mount /number-purchase behind AdminMiddleware
md5-guarded, all-or-nothing, idempotent. Usage: <dist dir> <files dir> [--check]"""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "number-purchase-otp-104-131"; md5 = lambda b: hashlib.md5(b).hexdigest()
NEW = ["controllers/Admin/NumberPurchaseController.js", "helpers/NumberPurchaseExecutor.js", "routers/Admin/numberPurchaseRoute.js"]
TARGET = "routers/Admin/index.js"; EXPECT = "7088f0cdf3db3a241ed5bd68b1d2a0a9"
EDITS = [
 ('const companyOpsRoute_1 = __importDefault(require("./companyOpsRoute")); // admin-company-ops-104-131\n',
  'const companyOpsRoute_1 = __importDefault(require("./companyOpsRoute")); // admin-company-ops-104-131\n'
  'const numberPurchaseRoute_1 = __importDefault(require("./numberPurchaseRoute")); // number-purchase-otp-104-131\n'),
 ('adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default); // admin-company-ops-104-131\n',
  'adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default); // admin-company-ops-104-131\n'
  'adminRoute.use("/number-purchase", AdminMiddleware_1.default, numberPurchaseRoute_1.default); // number-purchase-otp-104-131\n'),
]
path = os.path.join(d, TARGET); src = open(path, "rb").read(); text = src.decode()
same = lambda n: os.path.exists(os.path.join(d, n)) and open(os.path.join(d, n), "rb").read() == open(os.path.join(F, n), "rb").read()
if TAG in text and all(same(n) for n in NEW):
    print("   already applied"); sys.exit(0)
if md5(src) != EXPECT:
    sys.exit(f"STOP: {TARGET} is {md5(src)}, expected {EXPECT} - it changed since this patch was written")
out = text
for a, b in EDITS:
    if out.count(a) != 1: sys.exit(f"STOP: anchor not found exactly once: {a[:60]!r}")
    out = out.replace(a, b)
for n in NEW:
    if not os.path.exists(os.path.join(F, n)): sys.exit(f"STOP: missing {n}")
    if os.path.exists(os.path.join(d, n)): sys.exit(f"STOP: {n} already exists on the host")
print(f"   {TARGET}: md5 ok, anchors ok; new: {', '.join(NEW)}")
if CHECK: sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S"); shutil.copy2(path, f"{path}.bak-{TAG}-{stamp}")
written = []
try:
    for n in NEW:
        dst = os.path.join(d, n); os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(os.path.join(F, n), dst + ".tmp"); os.replace(dst + ".tmp", dst); written.append(dst)
    open(path + ".tmp", "w").write(out); os.replace(path + ".tmp", path)   # the mount goes in last
except Exception as e:
    for w in written: os.remove(w)
    shutil.copy2(f"{path}.bak-{TAG}-{stamp}", path)
    sys.exit(f"STOP: write failed ({e}); new files removed, {TARGET} restored")
print(f"   written; backup {TARGET}.bak-{TAG}-{stamp}")
