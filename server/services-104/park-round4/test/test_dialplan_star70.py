#!/usr/bin/env python3
"""*70 options on a COPY of the dialplan service (round 4).

    python3 test_dialplan_star70.py <copy of /opt/fs-xml-api-1.2.5> <patch_dialplan_star70.py>

For each of: unpatched, facts, remove - a copy of dialplan_service.py is
made, patched, imported (the module has no import-time side effects; the
database helpers build_user_dialplan reads before the park block are stubbed)
and asked for *70 dialled directly and *70 reached by blind transfer, and for
*71 (which must not change). No database, no switch, no network.
"""
import importlib.util
import os
import re
import shutil
import subprocess
import sys
import tempfile

SRC, PATCHER = sys.argv[1], sys.argv[2]
USER = {"extension": "1000", "name": "Test One", "caller_id": "15550100000", "company_uuid": "c-1",
        "uuid": "u-1", "site_uuid": None}
DOMAIN = "t1.example.test"


def load(path, tag):
    sys.path.insert(0, os.path.dirname(path))
    try:
        spec = importlib.util.spec_from_file_location(f"dp_{tag}", path)
        dp = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(dp)
    finally:
        sys.path.pop(0)
    dp.get_caller_did = lambda *a, **k: "15550100000"
    dp.campaign_caller_id_override = lambda params, company, cid: cid
    dp.effective_recording_policy = lambda *a, **k: "off"
    dp.park_slot_state = lambda lot, slot, api=None: "occupied"
    dp.log = lambda *a, **k: None
    return dp


def actions(xml):
    return re.findall(r'<action application="([^"]*)" data="([^"]*)"', xml)


def run(dp, dest, transfer=False):
    params = {"Caller-Destination-Number": dest, "Caller-Context": "default"}
    if transfer:
        params["variable_sip_h_Referred-By"] = f"<sip:5806_web@{DOMAIN}>"
    return actions(dp.build_user_dialplan(params, USER, DOMAIN, transfer=transfer))


def main():
    results = []

    def check(name, ok, detail=""):
        results.append(ok)
        print(f"{'ok  ' if ok else 'FAIL'} {name}" + (f"  [{detail}]" if detail and not ok else ""))

    with tempfile.TemporaryDirectory() as tmp:
        variants = {}
        for mode in ("unpatched", "facts", "remove"):
            d = os.path.join(tmp, mode)
            shutil.copytree(SRC, d, ignore=shutil.ignore_patterns("*.bak*", "__pycache__", "*.log"))
            path = os.path.join(d, "dialplan_service.py")
            if mode != "unpatched":
                subprocess.run([sys.executable, PATCHER, path, mode], check=True, stdout=subprocess.DEVNULL)
                again = subprocess.run([sys.executable, PATCHER, path, mode], stdout=subprocess.DEVNULL)
                check(f"{mode}: patching twice is refused as already patched", again.returncode == 3)
            variants[mode] = load(path, mode)

        base = run(variants["unpatched"], "*70")
        check("unpatched: *70 is a bare valet_park (today)", base[-1] == ("valet_park", f"park-{DOMAIN} auto in 71 79")
              and not any(a == "set" and d.startswith("park_") for a, d in base))

        f = run(variants["facts"], "*70")
        sets = {d.split("=", 1)[0]: d.split("=", 1)[1] for a, d in f if a == "set"}
        check("facts: *70 still parks auto in 71-79, last", f[-1] == ("valet_park", f"park-{DOMAIN} auto in 71 79"))
        check("facts: parked_by = the dialler", sets.get("park_parked_by") == "1000")
        check("facts: park_log appends <epoch>:auto:<ext>", sets.get("park_log") == "${park_log}|${strepoch}:auto:1000")
        check("facts: caller ID of the parked leg", sets.get("park_caller_number") == "${caller_id_number}"
              and sets.get("park_caller_name") == "${caller_id_name}")
        check("facts: same last resort as the console (430 s) and orbit to the parker",
              sets.get("valet_parking_timeout") == "430" and sets.get("valet_parking_orbit_exten") == "1000"
              and sets.get("valet_parking_orbit_context") == "extension" and sets.get("valet_parking_orbit_dialplan") == "XML")
        check("facts: tenant still stamped", sets.get("sip_h_X-Domain") == DOMAIN)
        ft = run(variants["facts"], "*70", transfer=True)
        st = {d.split("=", 1)[0]: d.split("=", 1)[1] for a, d in ft if a == "set"}
        check("facts: blind transfer to *70 names the transferor (Referred-By), suffix removed",
              st.get("park_parked_by") == "5806" and st.get("valet_parking_orbit_exten") == "5806")

        r = run(variants["remove"], "*70")
        check("remove: no valet_park, a message, then hang up",
              not any(a == "valet_park" for a, _ in r) and r[-1] == ("hangup", "NORMAL_CLEARING")
              and sum(1 for a, _ in r if a == "playback") == 2)

        for mode in ("facts", "remove"):
            check(f"{mode}: *71 pickup unchanged", run(variants[mode], "*71") == run(variants["unpatched"], "*71"))
    print(f"{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
