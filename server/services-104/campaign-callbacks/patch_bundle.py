#!/usr/bin/env python3
"""MCM_CAMPAIGN_CALLBACKS_V1 - register the three My-callbacks routes in
campaign-api's bundle.

    python3 patch_bundle.py <bundle> <helper-path> --check   # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply   # write it

The bundle is webpack's "eval" output: each module's code is a JSON-like string
inside eval("..."), so the anchor below is written exactly as it appears in the
file (backslash-quote included). One insertion, in src/routes/api.ts, right
after the in-queue callbacks routes:

    require('<helper>').register(this.router, this.path, { Auth, mongoose,
        getMainDB, getTenantDB })

which adds POST callbacks/list, callbacks/reschedule and callbacks/pass, each
behind the bundle's own Auth. The anchor must occur exactly once or nothing is
written. After patching, the routes module string is decoded and compiled by
Node to prove it parses.
"""
import json
import subprocess
import sys

MARK = "MCM_CAMPAIGN_CALLBACKS_V1"

ANCHOR = (
    r'this.router.post(`${this.path}queue/callbacks/cancel`, Auth_1.Auth, '
    r'(0, Validator_1.default)(QueueCallbacks_1.queueCallbackCancelValidation, \"body\"), '
    r'RequireAdmin_1.RequireAdmin, QueueCallbacks_1.cancelCallback);'
)


def insertion(helper):
    return (
        r'\n        /* ' + MARK + r': My callbacks - list, move and pass on campaign callbacks, on the lead. */'
        r"\n        require('" + helper + r"').register(this.router, this.path, {"
        r'\n            Auth: Auth_1.Auth,'
        r'\n            mongoose: __webpack_require__(\"mongoose\"),'
        r'\n            getMainDB: () => __webpack_require__(\"./src/config/DatabaseManager.ts\").default.getInstance().getMainDB(),'
        r'\n            getTenantDB: (user) => __webpack_require__(\"./src/repositories/BaseTenantRepository.ts\").BaseTenantRepository.getTenantDBFromUser(user),'
        r'\n        });'
    )


def patched(text, helper):
    return text.replace(ANCHOR, ANCHOR + insertion(helper), 1)


def module_compiles(text):
    """Decode the eval string that holds the routes module and compile it with Node."""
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
    if "./src/routes/api.ts" not in code and "initializeRoutes" not in code:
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
        print("STOPPING: anchor (queue/callbacks/cancel route) found %d times, expected 1 - "
              "the bundle is not the one this patch was written for" % n)
        return 1
    if "callbacks/list`" in text.replace("queue/callbacks/list`", ""):
        print("STOPPING: a callbacks/list route is already registered by something else")
        return 1
    new = patched(text, helper)
    ok, err = module_compiles(new)
    if not ok:
        print("STOPPING: the patched routes module does not compile: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: 1 insertion (3 routes), patched module compiles" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (1 insertion, module compiles)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
