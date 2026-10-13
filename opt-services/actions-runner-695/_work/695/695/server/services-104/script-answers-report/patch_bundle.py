#!/usr/bin/env python3
"""MCM_SCRIPT_ANSWERS_REPORT_V1 - register POST call-script/answers in
campaign-api's bundle.

    python3 patch_bundle.py <bundle> <helper-path> --check   # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply   # write it

One insertion in src/routes/api.ts, right after the call-script/detail route:

    require('<helper>').register(this.router, this.path, { Auth, getTenantDB })

The route sits behind the bundle's own Auth and reads only the caller's
company (see mcm-script-answers.cjs). The bundle is webpack's "eval" output,
so the anchor is written exactly as it appears in the file. It must occur
exactly once or nothing is written; the routes module is decoded and compiled
by Node (vm.Script) before anything is written.
"""
import json
import subprocess
import sys

MARK = "MCM_SCRIPT_ANSWERS_REPORT_V1"

ANCHOR = (
    r"this.router.post(`${this.path}call-script/detail`, Auth_1.Auth, "
    r"(0, Validator_1.default)(CallScript_1.callScriptByIdValidation, 'body'), Auth_1.Auth, "
    r"(0, exports.asyncHandler)(this.callScript.callScriptById));"
)


def insertion(helper):
    return (
        r'\n        /* ' + MARK + r': the script answers agents saved, read back (Call scripts › Answers, Leads). */'
        r"\n        require('" + helper + r"').register(this.router, this.path, {"
        r'\n            Auth: Auth_1.Auth,'
        r'\n            getTenantDB: (user) => __webpack_require__(\"./src/repositories/BaseTenantRepository.ts\").BaseTenantRepository.getTenantDBFromUser(user),'
        r'\n        });'
    )


def module_compiles(text):
    at = text.find(MARK)
    start = text.rfind('eval("', 0, at)
    if start < 0:
        return False, "could not find the module's eval string"
    i = start + len('eval(')
    j = i + 1
    while j < len(text):
        if text[j] == '\\':
            j += 2
            continue
        if text[j] == '"':
            break
        j += 1
    try:
        code = json.loads(text[i:j + 1])
    except ValueError as err:
        return False, "module string is not decodable: %s" % err
    if "initializeRoutes" not in code and "call-script/upsert" not in code:
        return False, "the marker landed outside the routes module"
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
    return res.returncode == 0, (res.stderr or "").strip()[:400]


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    bundle, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(bundle, encoding="utf-8").read()
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor (call-script/detail route) found %d times, expected 1 - "
              "the bundle is not the one this patch was written for" % n)
        return 1
    if "call-script/answers`" in text:
        print("STOPPING: a call-script/answers route is already registered")
        return 1
    new = text.replace(ANCHOR, ANCHOR + insertion(helper), 1)
    ok, err = module_compiles(new)
    if not ok:
        print("STOPPING: the patched routes module does not compile: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: 1 insertion (1 route), patched module compiles" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (1 insertion, module compiles)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
