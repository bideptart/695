#!/usr/bin/env python3
"""Add Number -> "State/Province" shows "No options" and the screen toasts 422.

    python3 backend-patches/default-api/patch_didww_region_list.py [--apply]

WHAT IS WRONG
`POST /api/didw/region-list` is served by DidwwControllerOwn.regionList(), which
does:

    POST {DID_WW_URL}region   body {country_iso}

`region` is a path on the in-house wholesale middle layer. DID_WW_URL points at
the real carrier, https://api.didww.com/v3/, which has no such route, so the
call 404s and the catch block answers 422. Same fault as the Number Type
dropdown - see patch_didww_group_types.py.

THE FIX
DIDWW's own endpoint is GET regions, and it filters on the country's id rather
than its ISO code (filter[country.iso] is rejected outright:
"country.iso is not allowed"). So this takes two calls:

    GET countries?filter[iso]=US        -> 3b11ad09-...-ae9c1604aaa8
    GET regions?filter[country.id]=...  -> Alabama, Alaska, Arizona, ...

The JSON:API envelope {id, attributes:{name}} is flattened to the {id, name}
pairs the wizard reads (step-one.tsx:459 maps location.name -> label,
location.id -> value). page[size] is set to 100 because DIDWW pages at 25 by
default and several countries have more regions than that - the US has 50-odd.

An unknown ISO returns an empty list rather than an error, because a country
with no regions is a normal answer for this screen and the caller already
handles an empty dropdown.

Refuses to write unless the old call matches exactly once.
"""
import shutil
import subprocess
import sys
import time

TARGET = "/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js"

OLD = """const { country_iso } = req.body;
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}region`, {
                    country_iso, //send in body
                }, {
                    headers: didHelper_1.WW_HEADER2,
                });
                const regions = response.data.data;
                """

NEW = """const { country_iso } = req.body; // regionList-patched
                // DIDWW's own endpoints. The previous call was POST
                // `${DID_WW_URL}region`, a wholesale-layer path that does not exist
                // on the carrier, so it 404d and this dropdown was always empty.
                // regions filters on the country's id, not its ISO
                // ("country.iso is not allowed"), hence the lookup first.
                const ddHeaders = Object.assign(Object.assign({}, didHelper_1.WW_HEADER2), { Accept: "application/vnd.api+json" });
                const countryResp = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}countries`, {
                    headers: ddHeaders,
                    params: { "filter[iso]": country_iso },
                });
                const countryRow = ((countryResp.data || {}).data || [])[0];
                if (!countryRow) {
                    return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: [] });
                }
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}regions`, {
                    headers: ddHeaders,
                    params: { "filter[country.id]": countryRow.id, "page[size]": 100 },
                });
                // Flatten JSON:API {id, attributes:{name}} to what the wizard reads.
                const regions = ((response.data || {}).data || []).map((row) => ({
                    id: row.id,
                    name: ((row.attributes || {}).name) || "",
                }));
                """


def main():
    apply = "--apply" in sys.argv
    src = open(TARGET, encoding="utf-8").read()

    # Marker unique to THIS patch. "filter[country.id]" alone is not - three
    # other handlers in the same file already use it, so that string as a guard
    # made the script report "already patched" without ever writing.
    if "regionList-patched" in src:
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
    backup = f"{TARGET}.bak-regionList-{stamp}"
    shutil.copy2(TARGET, backup)
    open(TARGET, "w", encoding="utf-8").write(out)

    check = subprocess.run(["node", "--check", TARGET], capture_output=True, text=True)
    if check.returncode != 0:
        shutil.copy2(backup, TARGET)
        print("syntax check failed, reverted:\n" + check.stderr)
        return 1

    print(f"patched. backup: {backup}")
    print("now: pm2 restart default-api")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
