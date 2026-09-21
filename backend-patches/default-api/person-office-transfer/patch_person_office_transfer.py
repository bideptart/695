"""Add POST /api/user/office-transfer/:uuid to the compiled default-api.

WHAT IT DOES
------------
Installs two NEW files and inserts ONE block into one existing file:

    dist/helpers/personOfficeTransfer.js          NEW   the pure decision
    dist/controllers/PersonOfficeTransferController.js  NEW   the handler
    dist/routers/userRoute.js                     EDIT  one require + one route

`dist/controllers/UserController.js` is NOT touched. Moving somebody between
offices is an action with its own authorization, its own audit entry and its own
transaction, not an eleventh key on `update`'s ten-key destructure — and that
file belongs to another lane this cycle.

SAFETY, in the order it happens
-------------------------------
1. `--check` is the DEFAULT. Nothing is written without `--apply`.
2. Every file is `node --check`ed BEFORE it is installed, from the real path it
   will occupy, so a syntax error can never reach a running service.
3. Every file that is touched is backed up in the SAME operation that touches
   it, to `<file>.bak-person-office-transfer-<timestamp>`.
4. Idempotent. A marker string decides; a second run prints ALREADY APPLIED and
   the md5 is unchanged. The md5 of every file is printed before and after so
   that "unchanged" is a number a reviewer can check rather than a claim.
5. The anchor must match EXACTLY ONCE or the script stops without writing
   anything. It is not a regex.

Usage
-----
    python3 patch_person_office_transfer.py [ROOT] [--apply]

ROOT defaults to the current directory and must be the default-api root, i.e.
the directory holding `dist/`. On 104.194.8.181 that is /var/www/prod/default-api.

    python3 patch_person_office_transfer.py /var/www/prod/default-api
        -> reports what would change, writes nothing

    python3 patch_person_office_transfer.py /var/www/prod/default-api --apply
        -> writes, after backing up

Applying does NOT make the route live: node caches modules, so the service has
to be restarted separately, by somebody with the owner's approval to do it.

IT IS A DEPLOYABLE, AND IT IS IN THE ORDER - RC2 phase 4
--------------------------------------------------------
RC2 listed this package as "not in any chain", which reads like "not a
deployable". It is one: it installs a helper and a controller and adds one
route. What it stood down from is a DIFFERENT file - `UserController.js`, whose
edit is handed on by document in HANDOVER-update-refusal.md - and standing down
from one file is not standing down from the package.

It now has a place in the consolidated order: LAST on `routers/userRoute.js`,
step 9b, after `account-people-truth`, which is the only other package in this
release that writes that file. `scripts/prove-deploy-chains.sh` replays it there
and rolls it back in exact reverse.

**The route has no caller on any screen yet.** `src/lib/person-transfer.ts` is
built and tested, but `src/pages/admin-settings/people/update-forwarding` still
posts `site_uuid` to `/api/user/update`. Deploying this adds a working endpoint
that nothing calls; it does not by itself stop the edit drawer saying it moved
somebody. That is the handover above, and it is not done.
"""
import hashlib
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

MARKER = "MCM_PERSON_OFFICE_TRANSFER_V1"
STAMP = time.strftime("%Y%m%d-%H%M%S")

# THE PIN - RC2 phase 4. This patcher had no whole-file pin: it checked its
# anchor matched once and edited whatever router it found. Both md5s were
# MEASURED on host 215 by replaying RC2's consolidated deploy order against a
# replica of the bytes read read-only from 181 on 21 September 2026. An md5 in
# neither position is REFUSED with exit code 3.
EXPECTED_ROUTE_MD5 = {
    "ac41dd7ede656e708d5925be91fea952": "live on 181, nothing applied",
    "2d113c9eb4c6eaed102cc286d7324ef3":
        "after account-people-truth, the only other package in this release "
        "that writes this file",
}

HERE = Path(__file__).resolve().parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(args[0]) if args else Path(".")
APPLY = "--apply" in sys.argv

DIST = ROOT / "dist"
HELPER = DIST / "helpers" / "personOfficeTransfer.js"
CONTROLLER = DIST / "controllers" / "PersonOfficeTransferController.js"
ROUTE = DIST / "routers" / "userRoute.js"

NEW_FILES = [
    (HERE / "personOfficeTransfer.js", HELPER),
    (HERE / "PersonOfficeTransferController.js", CONTROLLER),
]

# The anchor: the existing /update route line, matched in full and required to
# appear exactly once. The new block goes immediately after it, so the transfer
# route sits beside the edit route it replaces the broken half of.
ROUTE_ANCHOR = 'userRoute.post("/update/:uuid?", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`'

ROUTE_BLOCK = '''
/* MCM_PERSON_OFFICE_TRANSFER_V1
   Moving a person to another office. An ACTION, not a field on /update: it
   authorizes BOTH the office they are leaving and the office they are going to
   (helpers/adminScope.js checks only the one they are at), writes the three
   rows an office lives in inside one transaction, and writes its own audit
   entry inside that same transaction. Deliberately NOT added to PEOPLE_RULES:
   it records itself, and the middleware would record it twice.
   `dry_run: true` in the body returns the full list of what would change and
   writes nothing. */
const PersonOfficeTransferController_1 = require("../controllers/PersonOfficeTransferController");
userRoute.post("/office-transfer/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`, { target: (req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; } }), (0, responseHelper_1.catchErrors)(PersonOfficeTransferController_1.transferOffice));
'''


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest() if path.exists() else "(absent)"


def node_check(path, label):
    """Syntax-check a file from a real path before it is installed.

    A temp file with no .js name is rejected by node --check, so the check is
    run against the source path itself, which already has one.
    """
    result = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit(f"REFUSING TO WRITE: {label} is not valid JavaScript\n{result.stderr}")
    print(f"  node --check {label}: ok")


def backup(path):
    """Copy the file beside itself, in the same operation that is about to
    change it. Never a separate step somebody can forget to run."""
    target = path.with_name(path.name + f".bak-person-office-transfer-{STAMP}")
    shutil.copy2(path, target)
    print(f"  backed up -> {target.name}")
    return target


class Refused(Exception):
    """A refusal that exits 3: this is not a tree or a file this patcher was
    written for. Exit 1 is reserved for something going wrong while writing."""


def plan_new(source, target):
    """PHASE ONE for a whole-file install. Decides; writes nothing.

    "Already applied" is decided by comparing the bytes, NOT by a marker string.
    The first rehearsal of this script used a marker and re-installed the
    controller on every run: the marker lives in the helper, the controller does
    not carry one, so the check silently never matched. The md5 happened to be
    unchanged, which is exactly how that goes unnoticed. Comparing the bytes
    cannot be wrong about a whole-file install, and it still upgrades correctly
    when an OLDER version of the file is present, because then the bytes differ.
    """
    if not source.exists():
        raise Refused(f"REFUSING: source missing: {source}")
    node_check(source, source.name)
    if target.exists() and md5(target) == md5(source):
        print(f"{target}: ALREADY APPLIED (md5 {md5(target)}, byte-identical to the source)")
        return None
    if not target.parent.is_dir():
        raise Refused(f"REFUSING: {target.parent} is not a directory - is ROOT the default-api root?")
    print(f"{target}: md5 before {md5(target)}")
    print(f"{target}: would install ({source.stat().st_size} bytes)")
    return {"target": target, "text": source.read_text(encoding="utf-8"),
            "backup": target.exists()}


def plan_route():
    """PHASE ONE for the one edit. Decides; writes nothing."""
    if not ROUTE.exists():
        raise Refused(f"REFUSING: {ROUTE} not found - is ROOT the default-api root?")
    src = ROUTE.read_text(encoding="utf-8")
    before = md5(ROUTE)
    if MARKER in src:
        print(f"{ROUTE}: ALREADY APPLIED (md5 {before})")
        return None
    if before not in EXPECTED_ROUTE_MD5:
        lines = [f"REFUSING: {ROUTE.name} is md5 {before}, which is in neither",
                 "          position this patcher knows:"]
        for known, why in EXPECTED_ROUTE_MD5.items():
            lines.append(f"            {known}  {why}")
        lines += [
            "          Nothing comes after this package on this file in the order,",
            "          so this is DRIFT rather than an ORDERING mistake. Re-read the",
            "          live bytes, re-cut the anchor, and add the new position BY",
            "          NAME. Never add an md5 you cannot account for.",
            "          Nothing was written.",
        ]
        raise Refused("\n".join(lines))
    print(f"{ROUTE}: md5 before {before}  [{EXPECTED_ROUTE_MD5[before]}]")
    found = src.count(ROUTE_ANCHOR)
    if found != 1:
        raise Refused(f"REFUSING: anchor matched {found} times in {ROUTE}, expected exactly 1")
    line_end = src.index("\n", src.index(ROUTE_ANCHOR)) + 1
    print(f"{ROUTE}: would insert {len(ROUTE_BLOCK)} bytes after the /update route")
    return {"target": ROUTE, "text": src[:line_end] + ROUTE_BLOCK + src[line_end:],
            "backup": True}


def main():
    print(f"root: {ROOT.resolve()}")
    print("mode: APPLY (files will be written)" if APPLY else "mode: CHECK (default - nothing is written)")

    # PHASE ONE. Every target is decided before any of them is written, so a
    # refusal on the LAST one cannot leave the first two installed.
    try:
        planned = [plan_new(source, target) for source, target in NEW_FILES]
        planned.append(plan_route())
    except Refused as refusal:
        print(refusal)
        return 3
    planned = [item for item in planned if item]

    if not planned:
        print("\nNothing to do: every part is already applied.")
        return 0

    # Every output is built and parsed in a PRIVATE temporary tree, never under
    # the target root, and only then is anything moved.
    stage = Path(tempfile.mkdtemp(prefix="mcm-person-office-transfer-"))
    try:
        for item in planned:
            probe = stage / item["target"].name
            probe.write_text(item["text"], encoding="utf-8")
            node_check(probe, item["target"].name)
            item["staged"] = probe

        if not APPLY:
            print("\nNothing was written. Re-run with --apply to write.")
            return 0

        # PHASE TWO.
        for item in planned:
            if item["backup"]:
                backup(item["target"])
            shutil.copyfile(item["staged"], item["target"])
            print(f"{item['target']}: written, md5 after {md5(item['target'])}")
    finally:
        shutil.rmtree(stage, ignore_errors=True)

    print("\nApplied. The route is NOT live until default-api is restarted,")
    print("which is a separate act needing the owner's approval.")
    return 0


sys.exit(main())
