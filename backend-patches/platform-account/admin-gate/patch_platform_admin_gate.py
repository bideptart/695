#!/usr/bin/env python3
"""W2.1 - put one permission gate in front of every /api/admin route, and close
D-1 and D-4 in the same pass.

HOST: 104.131.68.96 ("mcm-backend-new", hostname Unified-Backend), since the
runtime moved there 25 Sep. 104.194.8.181 ("181", reliablesite) and
142.93.121.121 are RETIRED and must never be targeted. Nothing in this file
writes to the host by itself; deploy.sh does that, and only with --apply.

TARGETS, re-read from 104.131.68.96 on 2026-09-28 (D0 redo; see
docs/ADMIN-ROUTE-PERMISSIONS.md and delivery/platform-admin-gate/README.md
"D0 redo (28 September)"):

  dist/routers/Admin/index.js                    md5 6cd81220a820d4ffa829b6c7dea07902   4538 bytes
  dist/controllers/Admin/OrganisationController.js  md5 95d5c6b1e4f6147aaf5317a385452097  69909 bytes (unchanged)
  dist/controllers/CronController.js             md5 8100946c7e32478653093f0a78f4c212 151394 bytes

  KNOWN BLOCKER, not fixed here: another lane rewrote CronController.js's
  autoRechargeLowBalanceHandler() (its own GET_LOCK + Stripe-idempotency-key
  fix for the same double-charge bug D-4 targets) after these bytes were
  measured. D4_CLAIM_ANCHOR and D4_STRIPE_ANCHOR below now match ZERO times,
  not once - --check on this host correctly ABORTS before writing anything.
  This blocks the WHOLE atomic apply (all three files validate before any is
  written), including the router/D-1 portion, until an owner decides whether
  D-4's separate mechanism is still wanted alongside the one already there.
  See docs/ADMIN-ROUTE-PERMISSIONS.md "D0 redo" for how the router and D-1
  portions were proven on their own, against a proof-only copy of this script
  with the CronController.js edit removed - never shipped, never used to
  patch a real host.

ANCHORED, NOT REBUILT
---------------------
default-api's running build carries 350 hand-patches. A rebuild from source
would silently revert them, including the security ones, so this is a surgical
edit to the compiled output: three anchors, each required to appear EXACTLY
ONCE, plus one new directory of new files. If an anchor is missing or doubled
the patcher aborts and changes nothing.

WHAT IT DOES
------------
1. Installs dist/platformGate/ and dist/helpers/autoRechargeIdempotency.js.
   These are new paths. Nothing else in the build refers to them today.

2. dist/routers/Admin/index.js - immediately before `exports.default = adminRoute;`
   it installs the gate. It is installed LAST on purpose: the boot check walks
   the router stack, so every sub-router must already be mounted. The gate is
   then moved to the FRONT of that stack, so it runs before any handler.

   The service refuses to start if ADMIN_JWT_SECRET is unset, is the same key as
   JWT_SECRET, or if any mounted route carries no permission key.

3. D-1 - dist/controllers/Admin/OrganisationController.js. get-meta-data is
   reached before anybody logs in (the tenant app holds its whole boot on it for
   colours, logos and the Stripe publishable key), so it stays open and instead
   stops answering with api_url and status. The full row is read through
   GET /organisation/get/:uuid, which is behind the gate.

4. D-4 - dist/controllers/CronController.js. The auto-recharge refill takes a
   database-backed claim before any money moves, and hands the same key to
   Stripe. Three sweeps inside one window produce one charge. Needs the
   migration 20260922090000-create-auto-recharge-attempts-table.js first.

IDEMPOTENT
----------
Every edit is fenced by the marker below. A second run prints ALREADY APPLIED
and leaves every file byte identical. The backup is written in the same
operation that rewrites the file.

ABSENT-CONTROL
--------------
Before editing CronController.js the patcher proves its own search works: the
same scan finds `idempotencyKey` elsewhere in that file (the plan-renewal,
did-renewal and extra-storage paths all use one) and finds none inside the
auto-recharge handler. A zero there would otherwise prove nothing.

USAGE
-----
    python3 patch_platform_admin_gate.py --check  <dist-root>   # default, reads only
    python3 patch_platform_admin_gate.py --apply  <dist-root>
"""

import hashlib
import json
import os
import re
import shutil
import sys
import time

MARKER = "MCM_PLATFORM_ADMIN_GATE_V1"

# The live bytes these anchors were measured against, re-read on
# 104.131.68.96, 2026-09-28 (D0 redo). OrganisationController.js is
# byte-identical to the 2026-09-23 pin, so its D-1 anchors are unaffected;
# index.js and CronController.js both changed (see the module docstring for
# what moved, and the CronController.js/D-4 blocker above).
EXPECTED_MD5 = {
    "routers/Admin/index.js": "6cd81220a820d4ffa829b6c7dea07902",
    "controllers/Admin/OrganisationController.js": "95d5c6b1e4f6147aaf5317a385452097",
    "controllers/CronController.js": "8100946c7e32478653093f0a78f4c212",
}

MODULE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "module")


# --------------------------------------------------------------------------
# 1. the admin router
# --------------------------------------------------------------------------

ROUTER_ANCHOR = "exports.default = adminRoute;"

ROUTER_INSERT = """/* {MARKER} - W2.1, 21 September 2026.
   One gate in front of every admin route. Installed last so the boot check sees
   every sub-router, then moved to the front of the stack so it runs first. */
try {{
    const platformGate_mcm = require("../../platformGate");
    const database_mcm = require("../../config/database");
    platformGate_mcm.installPlatformGate(adminRoute, database_mcm.sequelize);
}} catch (platformGateError_mcm) {{
    console.error("{MARKER}: refusing to start -", platformGateError_mcm && platformGateError_mcm.message);
    throw platformGateError_mcm;
}}
{anchor}""".format(MARKER=MARKER, anchor=ROUTER_ANCHOR)


# --------------------------------------------------------------------------
# 2. D-1, the organisation metadata
# --------------------------------------------------------------------------

D1_LIST_ANCHOR = "const ORGANISATION_METADATA_ATTRIBUTES = ["

# The list is derived from what the customer application actually reads before
# anybody logs in. 31 fields went to unauthenticated callers; 16 do now.
D1_LIST_INSERT = """/* MARKER_TOKEN D-1 - get-meta-data answers unauthenticated callers, so it
   answers with exactly what the customer app needs before login and nothing
   else. 31 fields used to come back; these 16 do. Dropped: sub_domain, api_url,
   status and the eleven social and app-store fields, which nothing reads. The
   full row is read through GET /organisation/get/:uuid, behind the gate. */
const PUBLIC_ORGANISATION_METADATA_ATTRIBUTES_MARKER_TOKEN = () => ([
    "uuid", "domain", "source_name", "fav_title", "fav_icon", "small_logo",
    "large_logo", "login_image", "primary_color", "secondary_color",
    "active_sidebar_color", "active_sidebar_bg_color", "login_page_bg_color",
    "stripe_publish_key", "address", "invoice_email",
]);
""".replace("MARKER_TOKEN", MARKER)

D1_CALL_ANCHOR = (
    "const organisation = yield this.getOrganisationMetaDataFromDb("
    "value === null || value === void 0 ? void 0 : value.domain);"
)

D1_CALL_INSERT = (
    "const organisation = yield this.getOrganisationMetaDataFromDb("
    "value === null || value === void 0 ? void 0 : value.domain, "
    "PUBLIC_ORGANISATION_METADATA_ATTRIBUTES_{MARKER}()); /* {MARKER} D-1 */"
).format(MARKER=MARKER)

D1_SIG_ANCHOR = (
    "this.getOrganisationMetaDataFromDb = (domain) => __awaiter(this, void 0, void 0, function* () {"
)

D1_SIG_INSERT = (
    "this.getOrganisationMetaDataFromDb = (domain, attributes_{MARKER}) => "
    "__awaiter(this, void 0, void 0, function* () {{"
).format(MARKER=MARKER)

D1_ATTR_ANCHOR = "attributes: [...ORGANISATION_METADATA_ATTRIBUTES],"

D1_ATTR_INSERT = (
    "attributes: [...(attributes_{MARKER} || ORGANISATION_METADATA_ATTRIBUTES)], /* {MARKER} D-1 */"
).format(MARKER=MARKER)


# --------------------------------------------------------------------------
# 3. D-4, the auto-recharge claim
# --------------------------------------------------------------------------

D4_CLAIM_ANCHOR = (
    "                        const payment_method_id = getCard === null || getCard === void 0 "
    "? void 0 : getCard.payment_method_id;\n"
)

D4_CLAIM_INSERT = D4_CLAIM_ANCHOR + """                        /* {MARKER} D-4 - one charge per company per window, whoever is sweeping. */
                        const autoRechargeIdem_{MARKER} = require("../helpers/autoRechargeIdempotency");
                        const claim_{MARKER} = yield autoRechargeIdem_{MARKER}.claimAttempt(database_1.sequelize, {{
                            companyUuid: user && user.company ? user.company.uuid : null,
                            thresholdAmount: Number(threshold_amount),
                            refillAmount: Number(refill_amount),
                            at: new Date(),
                        }});
                        if (!claim_{MARKER}.claimed) {{
                            if (claim_{MARKER}.reason === "store_unavailable") {{
                                console.error("CRON:- autoRechargeLowBalanceHandler: refusing to charge, the attempt store is unreadable");
                            }}
                            return;
                        }}
""".format(MARKER=MARKER)

D4_STRIPE_ANCHOR = """                                        user_agent: null,
                                    },
                                });
"""

D4_STRIPE_INSERT = """                                        user_agent: null,
                                    },
                                }, { idempotencyKey: claim_MARKER_TOKEN.key }); /* MARKER_TOKEN D-4 */
""".replace("MARKER_TOKEN", MARKER)


EDITS = [
    ("routers/Admin/index.js", [(ROUTER_ANCHOR, ROUTER_INSERT)]),
    ("controllers/Admin/OrganisationController.js", [
        (D1_LIST_ANCHOR, D1_LIST_INSERT + D1_LIST_ANCHOR),
        (D1_SIG_ANCHOR, D1_SIG_INSERT),
        (D1_ATTR_ANCHOR, D1_ATTR_INSERT),
        (D1_CALL_ANCHOR, D1_CALL_INSERT),
    ]),
    ("controllers/CronController.js", [
        (D4_CLAIM_ANCHOR, D4_CLAIM_INSERT),
        (D4_STRIPE_ANCHOR, D4_STRIPE_INSERT),
    ]),
]


def md5(path):
    with open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def absent_control(source):
    """Prove the scan works before trusting the zero it returns."""
    handler = source.find("autoRechargeLowBalanceHandler() {")
    if handler < 0:
        raise SystemExit("ABORT: autoRechargeLowBalanceHandler not found in CronController.js")
    end = source.find("renewZohoWebhookSubscriptionsCron", handler)
    if end < 0:
        end = handler + 20000
    inside = source[handler:end].count("idempotencyKey")
    outside = source.count("idempotencyKey") - inside
    if outside == 0:
        raise SystemExit(
            "ABORT: the control failed - `idempotencyKey` was not found ANYWHERE in "
            "CronController.js, so finding none inside the auto-recharge handler "
            "proves nothing. Check the file, not the patch."
        )
    return inside, outside


def validate_one(root, rel, pairs, report):
    """Returns the patched text, or None when this file is already patched."""
    path = os.path.join(root, rel)
    if not os.path.isfile(path):
        raise SystemExit("ABORT: %s is not in this dist tree" % rel)

    with open(path, "r", encoding="utf-8") as fh:
        source = fh.read()

    digest = md5(path)
    drifted = EXPECTED_MD5.get(rel) not in (None, digest)

    if MARKER in source:
        report.append("  %-46s ALREADY APPLIED" % rel)
        return None

    if drifted:
        raise SystemExit(
            "ABORT: %s is not the build this patch was anchored on.\n"
            "  expected md5 %s\n  found    md5 %s\n"
            "Re-read the file from 181 and re-measure the anchors before applying."
            % (rel, EXPECTED_MD5[rel], digest)
        )

    if rel == "controllers/CronController.js":
        inside, outside = absent_control(source)
        report.append("  control: `idempotencyKey` appears %d times elsewhere in this file "
                      "and %d times inside the auto-recharge handler" % (outside, inside))

    patched = source
    for old, new in pairs:
        found = patched.count(old)
        if found != 1:
            raise SystemExit(
                "ABORT: %s - expected this anchor exactly once, found %d:\n  %r"
                % (rel, found, old[:110])
            )
        patched = patched.replace(old, new, 1)

    if MARKER not in patched:
        raise SystemExit("ABORT: %s - the marker is missing after patching" % rel)

    report.append("  %-46s %d anchor(s) matched exactly once" % (rel, len(pairs)))

    # D-PA2-2: nothing is written here. Every file is validated first; the whole
    # set is committed together, after the last anchor has matched.
    return patched


def plan_module(root, report, apply):
    """Works out what the module install would change. Writes nothing."""
    targets = [
        (os.path.join(MODULE_DIR, "platformGate"), os.path.join(root, "platformGate")),
        (os.path.join(MODULE_DIR, "helpers", "autoRechargeIdempotency.js"),
         os.path.join(root, "helpers", "autoRechargeIdempotency.js")),
    ]
    todo = []
    for src, dst in targets:
        if not os.path.exists(src):
            raise SystemExit("ABORT: the module to install is missing: %s" % src)
        if os.path.exists(dst) and tree_identical(src, dst):
            report.append("  %-46s already identical" % os.path.relpath(dst, root))
            continue
        todo.append((src, dst))
        report.append("  %-46s %s" % (os.path.relpath(dst, root),
                                      "installed" if apply else "would be installed"))
    return todo


def commit_module(root, todo, manifest):
    """Installs the module, recording in the manifest what was new and what was
    replaced, so the rollback can undo exactly this."""
    for src, dst in todo:
        rel = os.path.relpath(dst, root)
        existed = os.path.exists(dst)
        saved = None
        if existed:
            saved = dst + ".bak-platformgate-" + manifest["stamp"]
            if os.path.isdir(dst):
                shutil.copytree(dst, saved)
            else:
                shutil.copy2(dst, saved)
        if os.path.isdir(src):
            staged = dst + ".platformgate-staged"
            if os.path.exists(staged):
                shutil.rmtree(staged)
            shutil.copytree(src, staged)
            if existed:
                shutil.rmtree(dst)
            os.rename(staged, dst)          # rename is atomic within one filesystem
        else:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            staged = dst + ".platformgate-staged"
            shutil.copy2(src, staged)
            os.rename(staged, dst)
        manifest["module"].append({
            "path": rel,
            "kind": "dir" if os.path.isdir(dst) else "file",
            "was_new": not existed,
            "backup": None if saved is None else os.path.relpath(saved, root),
        })


def commit_file(root, rel, text, manifest):
    """Backup, write to a temp file beside the target, then rename over it."""
    path = os.path.join(root, rel)
    backup = path + ".bak-platformgate-" + manifest["stamp"]
    shutil.copy2(path, backup)              # backup in the same operation
    staged = path + ".platformgate-staged"
    with open(staged, "w", encoding="utf-8") as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    shutil.copystat(path, staged)
    os.rename(staged, path)                 # atomic: no half-written file is ever seen
    manifest["files"].append({
        "path": rel,
        "backup": os.path.relpath(backup, root),
        "md5_after": md5(path),
    })
    return backup


def tree_identical(a, b):
    if os.path.isfile(a):
        return os.path.isfile(b) and md5(a) == md5(b)
    if not os.path.isdir(b):
        return False
    for base, _dirs, files in os.walk(a):
        for name in files:
            pa = os.path.join(base, name)
            pb = os.path.join(b, os.path.relpath(pa, a))
            if not os.path.isfile(pb) or md5(pa) != md5(pb):
                return False
    return True


MANIFEST_NAME = "platformgate-manifest.json"


def main():
    argv = sys.argv[1:]
    apply = "--apply" in argv
    rest = [a for a in argv if a not in ("--apply", "--check")]
    if len(rest) != 1:
        raise SystemExit("usage: patch_platform_admin_gate.py [--check|--apply] <dist-root>")

    root = os.path.abspath(rest[0])
    if not os.path.isdir(root):
        raise SystemExit("ABORT: %s is not a directory" % root)
    if os.path.basename(root) != "dist":
        print("note: %s is not named 'dist'. Continuing, but check the path." % root)

    stamp = time.strftime("%Y%m%d-%H%M%S")
    report = []
    print("PLATFORM ADMIN GATE - %s" % ("APPLY" if apply else "CHECK ONLY (default)"))
    print("dist root: %s" % root)
    print("")

    # ---------------- phase 1: validate everything. Nothing is written. -------
    module_todo = plan_module(root, report, apply)

    patched_text = {}
    already = 0
    for rel, pairs in EDITS:
        text = validate_one(root, rel, pairs, report)
        if text is None:
            already += 1
        else:
            patched_text[rel] = text

    if already and patched_text:
        raise SystemExit(
            "ABORT: this tree is HALF PATCHED - %d file(s) already carry the marker "
            "and %d do not. Roll back with the manifest before trying again."
            % (already, len(patched_text))
        )

    changed = bool(module_todo) or bool(patched_text)

    print("\n".join(report))
    print("")
    if not changed:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        return 0
    if not apply:
        print("CHECK ONLY: every anchor matched exactly once and nothing was written.")
        print("Run again with --apply to patch, then node --check, then reload.")
        return 0

    # ---------------- phase 2: commit. Every anchor has already matched. ------
    manifest = {
        "marker": MARKER,
        "stamp": stamp,
        "dist_root": root,
        "written_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "files": [],
        "module": [],
    }
    manifest_path = os.path.join(root, MANIFEST_NAME)

    try:
        for rel in [r for r, _ in EDITS if r in patched_text]:
            before = md5(os.path.join(root, rel))
            commit_file(root, rel, patched_text[rel], manifest)
            manifest["files"][-1]["md5_before"] = before
        commit_module(root, module_todo, manifest)
    finally:
        # The manifest is written even on a failure, so a partial commit is
        # recoverable. This is the file rollback reads.
        with open(manifest_path, "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, indent=1)

    for entry in manifest["files"]:
        print("  %-46s backup %s" % (entry["path"], os.path.basename(entry["backup"])))
    print("  manifest: %s" % manifest_path)
    print("")
    print("PATCHED. Next, in order:")
    print("  1. node --check on every file listed above")
    print("  2. run the migration that creates auto_recharge_attempts")
    print("  3. set ADMIN_JWT_SECRET (a different key from JWT_SECRET)")
    print("  4. reload, then verify-live.sh")
    return 0


if __name__ == "__main__":
    sys.exit(main())
