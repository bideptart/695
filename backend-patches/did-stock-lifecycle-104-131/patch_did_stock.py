#!/usr/bin/env python3
"""Number Stock shows every number: assigned, free, expired, released. Marker: did-stock-lifecycle-104-131.

NEW   helpers/DidStockLifecycle.js        the lifecycle query (read-only; see its header)
EDIT  controllers/Admin/DidController.js  getInventoryLevels / getInventoryList delegate to it. They used to
                                          read only India numbers with status 'A' (the ucaas.in shelf), so on
                                          this backend - US numbers only - the screen was empty, and released
                                          or expired numbers were never shown anywhere on it.
md5-guarded, all-or-nothing, idempotent. Usage: <dist dir> <files dir> [--check]"""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "did-stock-lifecycle-104-131"; md5 = lambda b: hashlib.md5(b).hexdigest()
NEW = ["helpers/DidStockLifecycle.js"]
TARGET = "controllers/Admin/DidController.js"; EXPECT = "7ae69f642d1943d583be26d6df5795ae"
START = "    getInventoryLevels(req, res) {\n"; END = "\n}\nexports.default = DidController;"
REPLACEMENT = '''    /* did-stock-lifecycle-104-131: every number in one of four states (assigned, free, expired,
       released) across did_numbers and deleted_did_numbers, any country - see helpers/DidStockLifecycle.js.
       The response keeps the old fields (free, sold, held, failed; status, region_name) as well. */
    getInventoryLevels(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const stock = require("../../helpers/DidStockLifecycle");
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield stock.levels(DIDNumber_1.default.sequelize, req));
        });
    }
    getInventoryList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const stock = require("../../helpers/DidStockLifecycle");
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield stock.list(DIDNumber_1.default.sequelize, req));
        });
    }'''
path = os.path.join(d, TARGET); src = open(path, "rb").read(); text = src.decode()
if TAG in text and all(os.path.exists(os.path.join(d, n)) and open(os.path.join(d, n), "rb").read() == open(os.path.join(F, n), "rb").read() for n in NEW):
    print("   already applied"); sys.exit(0)
if md5(src) != EXPECT:
    sys.exit(f"STOP: {TARGET} is {md5(src)}, expected {EXPECT} - it changed since this patch was written")
i = text.find(START); j = text.find(END)
if i < 0 or j < 0 or j < i or text.count(START) != 1 or text.count(END) != 1:
    sys.exit("STOP: anchors not found exactly once")
out = text[:i] + REPLACEMENT + text[j:]
for n in NEW:
    if not os.path.exists(os.path.join(F, n)): sys.exit(f"STOP: missing {n}")
    if os.path.exists(os.path.join(d, n)): sys.exit(f"STOP: {n} already exists on the host with other content")
print(f"   {TARGET}: md5 ok, anchors ok ({len(text)} -> {len(out)} bytes); new: {', '.join(NEW)}")
if CHECK: sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S"); shutil.copy2(path, f"{path}.bak-{TAG}-{stamp}")
for n in NEW: shutil.copy2(os.path.join(F, n), os.path.join(d, n))
open(path, "w").write(out)
print(f"   written; backup {TARGET}.bak-{TAG}-{stamp}")
