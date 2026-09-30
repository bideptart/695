#!/usr/bin/env python3
"""default-api: a new person's explicit settings are honoured in full (Section 1 item 10, audit row 9.6).

Applies to the COMPILED dist on the API host (104.194.8.181):
    dist/helpers/companyRuleFlags.js      (applyCompanyRules)
    dist/services/CompanyPolicyService.js (seedNewUserSettings)

Why
---
POST /api/user/add-member accepts `users[].settings` and says "anything the
caller sent for this person wins". In fact only the eight governed rule fields
were read from it, and with no company rules saved at all the explicit
settings were dropped entirely. A role's starter template (Default permissions
> "Which settings template a role starts with", website 14 Sep 2026) sends the
template's settings this way, so without this patch most of the template never
reaches the person.

What changes
------------
1. applyCompanyRules: after the governed fields, every other top-level key the
   caller sent is written over the generated default (`role` excepted - the
   person's role comes from the request, never from a template).
2. seedNewUserSettings: with no company rules, the explicit settings are still
   merged over the defaults instead of being ignored.

Apply / check
-------------
    python3 patch_seed_explicit_settings.py --check [DIST_DIR]
    python3 patch_seed_explicit_settings.py [DIST_DIR]
Idempotent, asserts every anchor exactly once, backs up, node --check's.
Then: pm2 restart default-api.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_SEED_EXPLICIT_V1*/"

FLAGS_OLD = (
    "    if (isPlainObject(explicit)) {\n"
    "        exports.RULE_FIELDS.forEach((field) => {\n"
    "            const path = (0, exports.ruleNodePath)(field);\n"
    "            const value = (0, exports.readPath)(explicit, path);\n"
    "            if (value !== undefined)\n"
    "                settings = (0, exports.setPath)(settings, path, value);\n"
    "        });\n"
    "    }\n"
    "    return { settings, applied };\n"
)
FLAGS_NEW = (
    "    if (isPlainObject(explicit)) {\n"
    "        exports.RULE_FIELDS.forEach((field) => {\n"
    "            const path = (0, exports.ruleNodePath)(field);\n"
    "            const value = (0, exports.readPath)(explicit, path);\n"
    "            if (value !== undefined)\n"
    "                settings = (0, exports.setPath)(settings, path, value);\n"
    "        });\n"
    "        " + MARKER + "Object.keys(explicit).forEach((key) => {\n"
    "            if (key === \"role\")\n"
    "                return;\n"
    "            const value = explicit[key];\n"
    "            if (value === undefined)\n"
    "                return;\n"
    "            settings = Object.assign(Object.assign({}, settings), { [key]: value });\n"
    "        });\n"
    "    }\n"
    "    return { settings, applied };\n"
)
POLICY_OLD = (
    "    if (policy.source === \"none\")\n"
    "        return { settings: defaults, applied: [] };\n"
    "    return seedInternationalCalling((0, companyRuleFlags_1.applyCompanyRules)(policy.settings, defaults, explicit), policy.settings, explicit);\n"
)
POLICY_NEW = (
    "    if (policy.source === \"none\")\n"
    "        return " + MARKER + "(0, companyRuleFlags_1.applyCompanyRules)(null, defaults, explicit);\n"
    "    return seedInternationalCalling((0, companyRuleFlags_1.applyCompanyRules)(policy.settings, defaults, explicit), policy.settings, explicit);\n"
)
FILES = [
    ("helpers/companyRuleFlags.js", [(FLAGS_OLD, FLAGS_NEW)]),
    ("services/CompanyPolicyService.js", [(POLICY_OLD, POLICY_NEW)]),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    dist = args[0] if args else DEFAULT_DIST
    texts, states = {}, set()
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if MARKER in text:
            for _o, n in edits:
                if n not in text:
                    print("DRIFT in", rel)
                    return 3
            states.add("applied")
        else:
            for o, _n in edits:
                c = text.count(o)
                if c != 1:
                    print("ANCHOR in %s found %d times (need 1)" % (rel, c))
                    return 3
            states.add("fresh")
        texts[rel] = text
    if states == {"applied"}:
        print("already applied:", dist)
        return 0
    if len(states) > 1:
        print("MIXED state - refusing")
        return 3
    if check:
        print("check ok: both anchors found once; not applied")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for o, n in edits:
            text = text.replace(o, n, 1)
        tmp = os.path.join(dist, rel) + ".seedexplicit.tmp.js"
        open(tmp, "w", encoding="utf-8").write(text)
        if subprocess.call(["node", "--check", tmp]) != 0:
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel)
            return 4
        staged.append(tmp)
    for rel, _e in FILES:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-seedexplicit-%s" % (path, stamp))
        os.replace(path + ".seedexplicit.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-seedexplicit-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
