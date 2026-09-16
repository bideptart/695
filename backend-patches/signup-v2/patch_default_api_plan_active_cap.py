#!/usr/bin/env python3
"""Admin plans: drop the hard cap of four active plans on change-status. The pricing
page is driven by show_on_pricing / sort_order now and lays out any number of cards,
so the cap only blocked the admin (12 Sep: three 422s while re-activating Professional).
Idempotent, anchored. Usage: <dist dir>"""
import sys, os, shutil, time, re
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "controllers/Admin/PlansController.js"); s = open(p).read()
if "plan-active-cap-removed" in s: print("already patched"); sys.exit(0)
i = s.index('if (status == "A" && model.status !== "A") {')
j = s.index("model.status = status;", i)
block = s[i:j]
assert "MAX_ACTIVE_PLANS" in block and block.count("{") == block.count("}"), "cap block anchor changed"
s = s[:i] + "// plan-active-cap-removed: the pricing page decides what is shown (show_on_pricing / sort_order); no cap on active plans\n            " + s[j:]
shutil.copy2(p, p + ".bak-plan-active-cap-" + stamp); open(p, "w").write(s); print("patched")
