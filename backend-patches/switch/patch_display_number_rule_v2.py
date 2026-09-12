#!/usr/bin/env python3
"""Upgrade for a switch already carrying display_number_caller_id: the replacement
number is matched against did_numbers in E.164 (+digits) as well as bare digits,
and goes out in the stored form. Anchored, idempotent, dry run by default."""
import hashlib, shutil, sys, time
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/opt/fs-xml-api-1.2.5/dialplan_service.py")
OLD = '    if mtype == "R":\n        if not digits or not company_owns_did(company_uuid, digits):\n            log("warn", "display-number rule refused: not one of the company\'s numbers", number=value, kept=base)\n            return caller_id\n        result = digits\n'
NEW = '    if mtype == "R":\n        # did_numbers keeps numbers in E.164 with the plus; a rule typed without\n        # it must still match, and the caller ID goes out the way the company\n        # stores it (the same form the location and campaign rules use).\n        candidates = ["+" + digits, digits] if digits else []\n        owned = next((c for c in candidates if company_owns_did(company_uuid, c)), None)\n        if not owned:\n            log("warn", "display-number rule refused: not one of the company\'s numbers", number=value, kept=base)\n            return caller_id\n        result = owned\n'
def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()
s = open(PATH, encoding="utf-8").read(); print("file:", PATH, "md5:", md5(PATH))
if NEW in s: print("already applied"); sys.exit(0)
if s.count(OLD) != 1: print("FAIL: anchor found", s.count(OLD), "times"); sys.exit(2)
out = s.replace(OLD, NEW, 1); compile(out, PATH, "exec"); print("  [ ok ] anchor; compiles")
if "--apply" not in sys.argv: print("DRY RUN."); sys.exit(0)
bak = "%s.bak-display-number-v2-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S")); shutil.copy2(PATH, bak)
open(PATH, "w", encoding="utf-8").write(out); print("applied; backup", bak, "md5 now", md5(PATH), "- now: systemctl restart fs-xml-api")
