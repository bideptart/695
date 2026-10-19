#!/usr/bin/env python3
"""MCM_SMART_LISTS_V1 - contact-api part (dist/src/index.js, webpack "eval" bundle).

    python3 patch_contact_api.py <bundle> <helper-path> --check    # say what would change
    python3 patch_contact_api.py <bundle> <helper-path> --apply    # write it
    python3 patch_contact_api.py <bundle> <helper-path> --revert   # take exactly this edit out again

ONE edit, in module ./src/routes/api.ts, right after the contact/group/delete
route (an original line, found exactly once):

  - require(<helper-path>).install({ repo: ContactRepository, HttpException,
    mongoose, joi }) - wraps the repository's group methods (see the helper);
  - POST /api/v1/contact/group/smart/preview  (ContactAuth first)
  - POST /api/v1/contact/group/smart/refresh  (ContactAuth first)

Both new routes sit before the router's catch-all 404. The module strings are
JSON-like (backslash-n, backslash-quote), so the text below is written exactly
as it appears in the file. After the edit, the routes module string is decoded
and compiled by Node (vm.Script) to prove it still parses.

--revert replaces the inserted text with the original anchor (it must occur
exactly once), so it does not depend on other patches' order.
"""
import json
import subprocess
import sys

MARK = "MCM_SMART_LISTS_V1"

ANCHOR = (
    r"this.router.post(`${this.path}/contact/group/delete`, (0, Validator_1.default)"
    r"(Contact_2.contactGroupDeleteValidation, 'body'), ContactAuth_1.ContactAuth, this.contact.deleteContactGroup);"
)
REQUIRED = [
    r'"./src/repositories/ContactRepository.ts"',
    r'"./src/exceptions/HttpException.ts"',
    r'this.router.use(`/*`, (req, res) => {',
]


def insert(helper):
    req = "require('" + helper.replace("\\", "/").replace("'", "") + "')"
    return (
        ANCHOR
        + r"\n        /* " + MARK + r": smart lists - the rule is evaluated and the members written to groupMeta, like a static list (helper outside the bundle). */"
        + r"\n        const mcmSmartLists = " + req + r".install({ repo: __webpack_require__(\"./src/repositories/ContactRepository.ts\").ContactRepository, HttpException: __webpack_require__(\"./src/exceptions/HttpException.ts\").HttpException, mongoose: __webpack_require__(\"mongoose\"), joi: __webpack_require__(\"joi\") });"
        + r"\n        this.router.post(`${this.path}/contact/group/smart/preview`, ContactAuth_1.ContactAuth, mcmSmartLists.previewRoute);"
        + r"\n        this.router.post(`${this.path}/contact/group/smart/refresh`, ContactAuth_1.ContactAuth, mcmSmartLists.refreshRoute);"
        + r"\n        /* /" + MARK + r" */"
    )


def module_strings_with(text, needle):
    pos = 0
    while True:
        at = text.find(needle, pos)
        if at < 0:
            return
        start = text.rfind('eval("', 0, at)
        if start < 0:
            yield None, "could not find the module's eval string"
            return
        i = start + len("eval(")
        j = i + 1
        while j < len(text):
            if text[j] == "\\":
                j += 2
                continue
            if text[j] == '"':
                break
            j += 1
        try:
            yield json.loads(text[i:j + 1]), ""
        except ValueError as err:
            yield None, "module string is not decodable: %s" % err
        pos = j + 1


def modules_compile(text):
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    n = 0
    for code, err in module_strings_with(text, MARK):
        if code is None:
            return False, err
        res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
        if res.returncode != 0:
            return False, (res.stderr or "").strip()[:400]
        n += 1
    return n == 1, "" if n == 1 else "expected the marker in exactly 1 module, found %d" % n


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    bundle, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(bundle, encoding="utf-8").read()
    new_text = insert(helper)

    if mode == "--revert":
        if MARK not in text:
            print("contact-api bundle: not patched - nothing to revert")
            return 0
        n = text.count(new_text)
        if n != 1:
            print("STOPPING: the inserted text was found %d times (helper path %s), expected 1 - cannot take it out exactly" % (n, helper))
            return 1
        out = text.replace(new_text, ANCHOR, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the edit out")
            return 1
        with open(bundle, "w", encoding="utf-8") as fh:
            fh.write(out)
        print("contact-api bundle: reverted (1 edit taken out)")
        return 0

    if MARK in text:
        print("contact-api bundle: already patched (%s present)" % MARK)
        return 1 if mode == "--apply" else 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor (contact/group/delete route) found %d times, expected 1 - not the bundle this kit was written for" % n)
        return 1
    for r in REQUIRED:
        if r not in text:
            print("STOPPING: expected text not in the bundle: %s" % r)
            return 1
    if "/contact/group/smart/" in text:
        print("STOPPING: the bundle already has /contact/group/smart/ routes from somewhere else")
        return 1
    out = text.replace(ANCHOR, new_text, 1)
    ok, err = modules_compile(out)
    if not ok:
        print("STOPPING: the patched routes module does not compile: %s" % err)
        return 1
    if mode == "--check":
        print("contact-api bundle: anchor found once; the patched routes module compiles (vm.Script) - --apply would add 2 routes + the install line")
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(out)
    print("contact-api bundle: patched (1 edit; routes module compiles)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
