#!/usr/bin/env python3
"""Add Number -> "Number Type" returns 422 because the request goes nowhere.

    python3 backend-patches/default-api/patch_didww_group_types.py [--apply]

WHAT IS WRONG
`GET /api/didw/group-types?country_iso=US` is served by DidwwControllerOwn's
groupTypes(), which does:

    POST {DID_WW_URL}group/type   body {country_iso}   header Api-Key

`group/type` is a path on the in-house wholesale middle layer, but DID_WW_URL
points at the real carrier (https://api.didww.com/v3/). DIDWW has no such
route, so the call 404s, the catch block answers 422 with a bare
{"success":false}, and the dropdown stays empty. Confirmed by hand:

    POST https://api.didww.com/v3/group/type   -> 404
    GET  https://api.didww.com/v3/did_group_types -> 200

This is a real product bug, not a clone artefact - production runs the same
code. It is invisible there only because production's DIDWW key currently
answers 401 on everything, so the screen fails earlier.

THE FIX
Call DIDWW's own endpoint, GET did_group_types, and flatten its JSON:API
envelope ({id, attributes:{name}}) to the {id, name} pairs the rest of the
function already filters on and the wizard already reads:

    step-one.tsx:432  item.name -> label, item.id -> value

The existing filter to local / mobile / tollfree is left exactly as it was, so
the set of choices offered does not change. did_group_types is a global list -
DIDWW does not accept a country filter on it (`country.iso is not allowed`),
and the country still constrains the following steps (region, prefix), so
nothing is lost by dropping country_iso from this one call.

Refuses to write unless both replacements match exactly once.
"""
import re
import shutil
import subprocess
import sys
import time

TARGET = "/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js"

OLD = """const country_iso = req.query.country_iso;
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}group/type`, { country_iso }, {
                    headers: didHelper_1.WW_HEADER2,
                    // httpAgent: HTTP_AGENT
                });
                const information = response.data.data;
                """

NEW = """// DIDWW's own endpoint. The previous call was POST `${DID_WW_URL}group/type`,
                // a path that only exists on the in-house wholesale layer, so against the
                // real carrier it 404d and this screen's dropdown was always empty.
                // did_group_types takes no country filter ("country.iso is not allowed"),
                // and the country still narrows the region and prefix steps that follow.
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_group_types`, {
                    headers: Object.assign(Object.assign({}, didHelper_1.WW_HEADER2), { Accept: "application/vnd.api+json" }),
                });
                // Flatten JSON:API {id, attributes:{name}} to the {id, name} pairs the
                // filter below and the Add Number wizard both expect.
                const information = (response.data.data || []).map((row) => ({
                    id: row.id,
                    name: ((row.attributes || {}).name) || "",
                }));
                """


def main():
    apply = "--apply" in sys.argv
    src = open(TARGET, encoding="utf-8").read()

    if "did_group_types" in src:
        print("already patched - nothing to do")
        return 0

    n = src.count(OLD)
    if n != 1:
        print(f"REFUSING: expected the old call exactly once, found {n}")
        return 1

    out = src.replace(OLD, NEW)

    if not apply:
        print("dry run OK - the one replacement matches. Re-run with --apply")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = f"{TARGET}.bak-groupTypes-{stamp}"
    shutil.copy2(TARGET, backup)
    open(TARGET, "w", encoding="utf-8").write(out)

    check = subprocess.run(["node", "--check", TARGET], capture_output=True, text=True)
    if check.returncode != 0:
        shutil.copy2(backup, TARGET)
        print("syntax check failed, reverted:\n" + check.stderr)
        return 1

    print(f"patched. backup: {backup}")
    print("now: pm2 restart default-api")
    print("verify: curl -s 'http://127.0.0.1:3000/api/didw/group-types?country_iso=US'")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
