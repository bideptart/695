#!/usr/bin/env python3
"""SMPP gateway, SMS compliance and RCS compliance admin routes on the new backend (104.131.68.96).

Re-applies what ran on the old host on 23 Sep (marker INBOX_ADMIN_V1): seven dist files and six
lines in routers/Admin/index.js mounting them behind AdminMiddleware. The files come from
backend-patches/inbox-feature-rescue-20260925 (byte copies, md5-verified). Every action is a thin
proxy to inbox-api (INBOX_API_URL) with the existing PRIVATE_CALL_SECRET - no new secret.

Usage:  <dist dir> <rescue dir> --check   verify, write nothing
        <dist dir> <rescue dir>           apply (index.js backed up as *.bak-INBOX_ADMIN_V1-<stamp>)
All-or-nothing: a file already present that is not byte-identical, or an index.js whose md5 is
not the measured one, stops it before anything is written."""
import sys, os, shutil, time, hashlib
d, src = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "INBOX_ADMIN_V1"; stamp = time.strftime("%Y%m%d-%H%M%S")
FILES = ["services/InboxApiService.js",
         "routers/Admin/smppGatewayRoute.js", "routers/Admin/smsComplianceRoute.js", "routers/Admin/rcsComplianceRoute.js",
         "controllers/Admin/SmppGatewayController.js", "controllers/Admin/SmsComplianceController.js", "controllers/Admin/RcsComplianceController.js"]
INDEX = "routers/Admin/index.js"; INDEX_MD5 = "8b337f1132229d3d11c6b5de69b18df8"
A1 = 'const addonRoute_1 = __importDefault(require("./addonRoute"));\n'
B1 = A1 + ('/*INBOX_ADMIN_V1*/const smppGatewayRoute_1 = __importDefault(require("./smppGatewayRoute"));\n'
           '/*INBOX_ADMIN_V1*/const smsComplianceRoute_1 = __importDefault(require("./smsComplianceRoute"));\n'
           '/*INBOX_ADMIN_V1*/const rcsComplianceRoute_1 = __importDefault(require("./rcsComplianceRoute"));\n')
A2 = 'adminRoute.use("/addon", AdminMiddleware_1.default, addonRoute_1.default);\n'
B2 = A2 + ('/*INBOX_ADMIN_V1*/adminRoute.use("/smpp-gateway", AdminMiddleware_1.default, smppGatewayRoute_1.default);\n'
           '/*INBOX_ADMIN_V1*/adminRoute.use("/sms-compliance", AdminMiddleware_1.default, smsComplianceRoute_1.default);\n'
           '/*INBOX_ADMIN_V1*/adminRoute.use("/rcs-compliance", AdminMiddleware_1.default, rcsComplianceRoute_1.default);\n')
md5 = lambda b: hashlib.md5(b).hexdigest()
problems, writes = [], []
for rel in FILES:
    new = open(os.path.join(src, rel), "rb").read(); p = os.path.join(d, rel)
    if os.path.exists(p):
        if open(p, "rb").read() == new: print(f"  {rel}: already installed")
        else: problems.append(f"{rel}: present and not ours - not overwriting")
    else: writes.append((rel, new)); print(f"  {rel}: absent, will be installed")
s = open(os.path.join(d, INDEX), "rb").read()
if TAG.encode() in s: print(f"  {INDEX}: already mounted")
elif md5(s) != INDEX_MD5: problems.append(f"{INDEX}: md5 {md5(s)} is not the measured {INDEX_MD5}")
else:
    t = s.decode()
    for a in (A1, A2):
        if t.count(a) != 1: problems.append(f"{INDEX}: anchor found {t.count(a)} times")
    if not problems: writes.append((INDEX, t.replace(A1, B1).replace(A2, B2).encode())); print(f"  {INDEX}: md5 matches, both anchors found once, will mount 3 routes")
if problems: print("\nNOT SAFE - nothing written:"); [print("  - " + x) for x in problems]; sys.exit(1)
if CHECK: print("\n--check: nothing written"); sys.exit(0)
for rel, data in writes:
    p = os.path.join(d, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p): shutil.copy2(p, p + f".bak-{TAG}-{stamp}")
    open(p, "wb").write(data); print(f"  wrote {rel}")
print(f"\ninbox admin routes: done. Rollback: restore {INDEX}.bak-{TAG}-{stamp}; the 7 files can stay (unmounted they do nothing).")
