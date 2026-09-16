#!/usr/bin/env python3
"""One number, one owner: clear the person when a number is pointed at a shared line.

THE RULE

A number has exactly one owner. Both reference products enforce this in the data
model rather than in validation — one makes the owner an enum on the number
(USER, PHONE, IVR_CONFIG, GROUP), the other makes it the assignment target — so
neither can express "this number belongs to Sam AND rings the Support queue".

THE SWITCH ALREADY BEHAVES THIS WAY

`dialplan_service.py` resolves an inbound call from `forward_call_actions` alone:
`lookup_did` fetches the row, then the router reads
`call_handling.business_hours.type` and dispatches on it. `did_numbers.user_uuid`
is never consulted on the inbound path. So when a number is both assigned to a
person and forwarded to a queue, the queue rings and the person receives nothing
— while every screen, and the `owner_type` column, report that the person owns
it.

WHAT CREATES THAT STATE

`assignDid` cannot: its person branch only matches a number whose
`forward_call_actions` is null or empty, so a routed number is already refused.

`callForwarding` can, and does. It writes the new routing while explicitly
carrying the existing person across:

    /* Carry the row's person through so the owner hook keeps "person" ... */
    user_uuid: oldRecord.user_uuid || null,

`__mcmOwnerFromRouting` in models/DIDNumber.js then returns "person" whenever
`user_uuid` is set without ever looking at the routing, so the row records the
person as owner and Numbers-by-line hides it from the line it actually rings.

Two rows on production are in this state (15 Sep 2026): +12135103420 pointed at
queue "test leads" and +16059713935 at queue "AYIZSHEIKH", both still assigned to
extension 1000. Neither is that person's `caller_id`, so clearing the assignment
changes nothing for their outbound calls.

WHAT THIS CHANGES

One expression. When the routing being saved points at a shared line — a queue,
a menu, a group or an AI receptionist — the person is cleared, because the switch
is about to send those calls to the line and the assignment would be a fiction.
Every other destination (an extension, an outside number, voicemail, a greeting,
a hang-up) carries the person through exactly as before, so pointing a person's
own number at their voicemail still leaves it theirs.

DELIBERATELY NOT IN THIS PATCH

  * The toll-free rule (a toll-free number should not be one person's direct
    line). Row B7 of SECTION-1-FIX.md has toll-free BLOCKED pending a question to
    the carrier, so that belongs to whoever answers it. The browser already
    refuses it.
  * The shared-line cap. Row B10 is Lane B's and `sharedLineCapRefusal` above
    this code is already theirs.

USAGE
    python3 patch_number_one_owner.py --check  [--file PATH]
    python3 patch_number_one_owner.py --write  [--file PATH]

Idempotent. Guarded on the md5 of the file it was written against, so it cannot
silently overwrite concurrent work in this file — if Lane B lands a change, this
refuses and must be re-anchored rather than forced.
"""

import argparse
import hashlib
import pathlib
import shutil
import subprocess
import sys
import time

DEFAULT_FILE = "/var/www/prod/default-api/dist/controllers/DID/DidController.js"

# Live file as of 15 Sep 2026 11:01 UTC, carrying Lane B's room-phone work.
EXPECTED_MD5 = "dc6853b4626485df58c47b2fa57bf53f"

MARKER = "/*MCM_ONE_OWNER_V1*/"

# The helper goes in beside the other module-level helpers, immediately before
# the cap helper Lane B added, so the two sit together and neither moves.
HELPER_ANCHOR = "const spareNumberWhere = (did_number, sanitizeNumber) => ({"

HELPER = '''/*MCM_ONE_OWNER_V1*/
/* A number has one owner. The switch dispatches an inbound call on
   forward_call_actions alone and never reads user_uuid, so a number pointed at a
   shared line rings that line no matter who it is assigned to — and keeping the
   assignment makes every screen report an owner who will never get the calls.
   Pointing a number at a line therefore takes it off the person. Any other
   destination leaves the assignment alone. */
const __MCM_SHARED_LINE_TYPES = ["QUEUE", "IVR", "DEPARTMENT", "AI"];
const __mcmOwnerAfterRouting = (currentUserUuid, forward_call_actions) => {
    var _m, _n;
    const type = String((_n = (_m = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.call_handling) === null || _m === void 0 ? void 0 : _m.business_hours) === null || _n === void 0 ? void 0 : _n.type || "").trim().toUpperCase();
    if (__MCM_SHARED_LINE_TYPES.includes(type))
        return null;
    return currentUserUuid || null;
};
'''

OLD = (
    "                    /* Carry the row's person through so the owner hook keeps "
    '"person" (a person assignment wins). */\n'
    "                    user_uuid: oldRecord.user_uuid || null,"
)

NEW = (
    "                    /* Carry the row's person through so the owner hook keeps "
    '"person" (a person assignment wins) — unless the number is being pointed at a\n'
    "                       shared line, which the switch will ring instead of the person. */\n"
    "                    " + MARKER + "user_uuid: __mcmOwnerAfterRouting(oldRecord.user_uuid, forward_call_actions),"
)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=DEFAULT_FILE)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--write", action="store_true")
    ap.add_argument("--allow-different-md5", action="store_true")
    args = ap.parse_args()

    path = pathlib.Path(args.file)
    if not path.is_file():
        print(f"FAIL  no such file: {path}")
        return 2

    original = path.read_text(encoding="utf-8")
    digest = hashlib.md5(original.encode("utf-8")).hexdigest()

    if MARKER in original:
        print(f"OK    already applied ({path}); 0 files ready")
        return 0

    if digest != EXPECTED_MD5 and not args.allow_different_md5:
        print(f"FAIL  target md5 {digest} != expected {EXPECTED_MD5}")
        print("      This file is shared with Lane B of SECTION-1-FIX.md and has moved.")
        print("      Re-read it and re-anchor. Do NOT pass --allow-different-md5 to")
        print("      get past a concurrent edit; you would be guessing.")
        return 3

    if original.count(OLD) != 1:
        print(f"FAIL  expected 1 occurrence of the carry-through line, found {original.count(OLD)}")
        return 4
    if original.count(HELPER_ANCHOR) != 1:
        print(f"FAIL  expected 1 helper anchor, found {original.count(HELPER_ANCHOR)}")
        return 5

    patched = original.replace(OLD, NEW, 1).replace(HELPER_ANCHOR, HELPER + HELPER_ANCHOR, 1)

    if args.check:
        print(f"OK    {path}")
        print(f"      md5 {digest} matches; 1 call site + 1 helper ready to patch")
        print("      1 file ready")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_suffix(path.suffix + f".bak-oneowner-{stamp}")
    shutil.copy2(path, backup)
    path.write_text(patched, encoding="utf-8")

    probe = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
    if probe.returncode != 0:
        shutil.copy2(backup, path)
        print("FAIL  node --check rejected the patched file; rolled back")
        print(probe.stderr.strip())
        return 6

    print(f"OK    patched {path}")
    print(f"      backup {backup}")
    print(f"      md5 {digest} -> {hashlib.md5(patched.encode('utf-8')).hexdigest()}")
    print("      node --check passed")
    print("      pm2 reload default-api   (reload, not restart: 2-instance cluster)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
