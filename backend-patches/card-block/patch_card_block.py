#!/usr/bin/env python3
"""Block card adding and card charging for companies named in a list file.

Applied to the COMPILED default-api dist on 104.194.8.181. Installs
dist/middlewares/CardBlockGuard.js and wires it into routes, the Stripe helpers,
the payment webhook and the renewal crons. See README.md in this folder.

Usage
    python3 patch_card_block.py [--dist DIST]                  dry run (default)
    python3 patch_card_block.py [--dist DIST] --apply          write
    python3 patch_card_block.py [--dist DIST] --rollback STAMP             dry run
    python3 patch_card_block.py [--dist DIST] --rollback STAMP --apply     restore

Every anchor must match exactly once, or nothing is written. Each touched file
is backed up as <file>.bak-card-block-<stamp> and node --check'ed; if any check
fails, every file written in that run is restored. A second --apply is a no-op.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
HERE = os.path.dirname(os.path.abspath(__file__))
GUARD_SRC = os.path.join(HERE, "CardBlockGuard.js")
GUARD_REL = "middlewares/CardBlockGuard.js"
MARK = "/*MCM_CARD_BLOCK_V1*/"
TAG = "card-block"

DEFINE = 'Object.defineProperty(exports, "__esModule", { value: true });\n'
ALWAYS = "CardBlockGuard_1.cardBlockAlways, "
IN_BODY = "CardBlockGuard_1.cardBlockWhenCardInBody, "

# (file, unique route prefix, guard). The guard goes right after the prefix.
ROUTES = [
    ("routers/cardRoute.js", 'CardRoute.post("/add", AuthMiddleware_1.default, blockTrialCards, ', ALWAYS),
    ("routers/cardRoute.js", 'CardRoute.post("/set-default", AuthMiddleware_1.default, ', ALWAYS),
    ("routers/paymentRoute.js", "PaymentRoute.post(`/plan-renew`, AuthMiddleware_1.default, ", ALWAYS),
    ("routers/paymentRoute.js", 'PaymentRoute.post("/charge", AuthMiddleware_1.default, ', ALWAYS),
    ("routers/paymentRoute.js", 'PaymentRoute.post("/add-fundV2", AuthMiddleware_1.default, ', ALWAYS),
    ("routers/paymentRoute.js", "PaymentRoute.post(`/initial-plan-payment`, RateLimit_1.RateLimit, ", ALWAYS),
    ("routers/paymentRoute.js", 'PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, ', ALWAYS),
    ("routers/didRoute.js", 'didRoute.post("/create-order", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/didWRoute.js", 'didRoute.post("/order", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/didWRoute.js", 'didRoute.post("/create-order", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/faxRoute.js", 'faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/planRoute.js", 'planRoute.post("/buy-extra-storage", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/userRoute.js", 'userRoute.post("/add-member", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/userRoute.js", 'userRoute.post("/buy-license", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/companyAddonRoute.js", 'companyAddonRoute.post("/buy", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/authRoute.js", 'authRoute.post("/purchase-did", AuthMiddleware_1.default, ', IN_BODY),
    ("routers/Admin/userRoute.js", 'userRoute.post("/add-member/:company_uuid", ', IN_BODY),
]

REFUSE_JS = "return { success: false, message: CardBlockGuard_1.CARD_BLOCK_MESSAGE };"

# (file, exact anchor, exact replacement). Replacements carry MARK.
EDITS = [
    ("helpers/stripeHelper.js",
     '                message: "company_uuid is required to create payment intent."\n'
     '            };\n'
     '        }\n',
     '                message: "company_uuid is required to create payment intent."\n'
     '            };\n'
     '        }\n'
     '        if ((0, CardBlockGuard_1.isCardBlocked)(resolvedCompanyUuid)) { ' + MARK + '\n'
     '            console.warn(`[card-block] refused payment intent for company ${resolvedCompanyUuid}`);\n'
     '            ' + REFUSE_JS + '\n'
     '        }\n'),
    ("helpers/stripeHelper.js",
     '                message: "company_uuid is required to save card.",\n'
     '            };\n'
     '        }\n',
     '                message: "company_uuid is required to save card.",\n'
     '            };\n'
     '        }\n'
     '        if ((0, CardBlockGuard_1.isCardBlocked)(resolvedCompanyUuid)) { ' + MARK + '\n'
     '            console.warn(`[card-block] refused saveCard for company ${resolvedCompanyUuid}`);\n'
     '            ' + REFUSE_JS + '\n'
     '        }\n'),
    ("helpers/CommonHelper.js",
     '            const stripeDetails = yield CommonHelper.getStripeDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid);\n',
     '            if ((0, CardBlockGuard_1.isCardBlocked)(userData === null || userData === void 0 ? void 0 : userData.company_uuid) || (0, CardBlockGuard_1.isCardBlocked)(userData && userData.auth && userData.auth.company_uuid)) { ' + MARK + '\n'
     '                console.warn("[card-block] refused CommonHelper.saveCard");\n'
     '                return { success: false, message: CardBlockGuard_1.CARD_BLOCK_MESSAGE, customerId: null };\n'
     '            }\n'
     '            const stripeDetails = yield CommonHelper.getStripeDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid);\n'),
    ("controllers/Stripe/PaymentController.js",
     'if (isSavedForFutureUse && (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.uuid)) {',
     'if (isSavedForFutureUse && (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.uuid) && !(0, CardBlockGuard_1.isCardBlocked)(checkoutCompany.uuid) ' + MARK + ') {'),
    ("controllers/Stripe/PaymentController.js",
     'if (isSavedForFutureUse && (company === null || company === void 0 ? void 0 : company.uuid)) {',
     'if (isSavedForFutureUse && (company === null || company === void 0 ? void 0 : company.uuid) && !(0, CardBlockGuard_1.isCardBlocked)(company.uuid) ' + MARK + ') {'),
    ("controllers/CronController.js",
     '                                if (card) {\n',
     '                                if (card && !(0, CardBlockGuard_1.isCardBlocked)(company === null || company === void 0 ? void 0 : company.uuid) ' + MARK + ') {\n'),
    ("controllers/CronController.js",
     '                        if (payment_method_id) {\n',
     '                        if (payment_method_id && !(0, CardBlockGuard_1.isCardBlocked)(user === null || user === void 0 ? void 0 : user.company_uuid) ' + MARK + ') {\n'),
]


def read(path):
    with open(path, "r", encoding="utf-8", newline="") as handle:
        return handle.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write(text)


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def refuse(message):
    sys.exit("REFUSING: " + message)


def require_line(rel):
    target = os.path.relpath(os.path.join("middlewares", "CardBlockGuard"), os.path.dirname(rel))
    if not target.startswith("."):
        target = "./" + target
    return 'const CardBlockGuard_1 = require("%s"); %s\n' % (target, MARK)


def apply_one(text, anchor, replacement, where):
    """Return (text, note). Already-applied wins; otherwise the anchor must be unique."""
    if text.count(replacement) == 1:
        return text, "already applied"
    if replacement in text:
        refuse("%s: replacement present more than once" % where)
    count = text.count(anchor)
    if count != 1:
        refuse("%s: anchor matches %d times, expected exactly 1:\n    %r" % (where, count, anchor[:160]))
    return text.replace(anchor, replacement, 1), "applied"


def plan(dist):
    by_file = {}
    for rel, prefix, guard in ROUTES:
        by_file.setdefault(rel, []).append((prefix, prefix + MARK + guard, "route " + prefix.strip()))
    for rel, anchor, replacement in EDITS:
        by_file.setdefault(rel, []).append((anchor, replacement, "edit " + anchor.strip()[:70]))

    plans = []
    for rel, edits in by_file.items():
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            refuse("%s does not exist" % path)
        original = read(path)
        text = original
        notes = []
        req = require_line(rel)
        if req in text:
            notes.append("require: already applied")
        elif "CardBlockGuard_1" in text:
            refuse("%s mentions CardBlockGuard_1 without this patch's require line" % rel)
        else:
            if text.count(DEFINE) != 1:
                refuse("%s: require anchor matches %d times" % (rel, text.count(DEFINE)))
            text = text.replace(DEFINE, DEFINE + req, 1)
            notes.append("require: applied")
        for anchor, replacement, label in edits:
            text, note = apply_one(text, anchor, replacement, "%s %s" % (rel, label))
            notes.append("%s: %s" % (label, note))
        plans.append((rel, path, original, text, notes))
    return plans


def node_check(path):
    result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    return result.returncode == 0, result.stderr.strip()


def do_apply(dist, really):
    plans = plan(dist)
    guard_path = os.path.join(dist, GUARD_REL)
    guard_new = read(GUARD_SRC)
    guard_cur = read(guard_path) if os.path.isfile(guard_path) else None

    changed = [p for p in plans if p[3] != p[2]]
    for rel, _path, _o, _t, notes in plans:
        for note in notes:
            print("%s: %s" % (rel, note))
    print("%s: %s" % (GUARD_REL, "unchanged" if guard_cur == guard_new else ("install" if guard_cur is None else "replace")))
    if not changed and guard_cur == guard_new:
        print("nothing to do; already applied")
        return
    if not really:
        print("dry run; nothing written (add --apply to write)")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    manifest = {"tag": TAG, "stamp": stamp, "dist": os.path.abspath(dist), "files": []}
    written = []

    def restore_all(reason):
        for entry in written:
            if entry["backup"]:
                shutil.copy2(entry["backup"], entry["path"])
            else:
                os.remove(entry["path"])
        refuse("%s; every file written in this run was restored" % reason)

    if guard_cur != guard_new:
        backup = None
        if guard_cur is not None:
            backup = "%s.bak-%s-%s" % (guard_path, TAG, stamp)
            shutil.copy2(guard_path, backup)
        write(guard_path, guard_new)
        entry = {"rel": GUARD_REL, "path": guard_path, "backup": backup, "sha256": sha(guard_new)}
        written.append(entry)
        ok, err = node_check(guard_path)
        if not ok:
            restore_all("node --check failed on %s: %s" % (guard_path, err))

    for rel, path, original, text, _notes in changed:
        backup = "%s.bak-%s-%s" % (path, TAG, stamp)
        shutil.copy2(path, backup)
        write(path, text)
        written.append({"rel": rel, "path": path, "backup": backup, "sha256": sha(text)})
        ok, err = node_check(path)
        if not ok:
            restore_all("node --check failed on %s: %s" % (path, err))

    manifest["files"] = written
    manifest_path = "%s.%s-%s.manifest.json" % (guard_path, TAG, stamp)
    write(manifest_path, json.dumps(manifest, indent=2) + "\n")
    print("applied; stamp %s; manifest %s" % (stamp, manifest_path))
    print("rollback: python3 %s --dist %s --rollback %s --apply" % (os.path.basename(__file__), dist, stamp))


def do_rollback(dist, stamp, really):
    guard_path = os.path.join(dist, GUARD_REL)
    manifest_path = "%s.%s-%s.manifest.json" % (guard_path, TAG, stamp)
    if not os.path.isfile(manifest_path):
        refuse("no manifest %s" % manifest_path)
    manifest = json.loads(read(manifest_path))
    for entry in manifest["files"]:
        path = os.path.join(dist, entry["rel"])
        if not os.path.isfile(path) or sha(read(path)) != entry["sha256"]:
            refuse("%s changed since this patch wrote it; restore by hand" % entry["rel"])
        if entry["backup"] and not os.path.isfile(os.path.join(dist, entry["rel"]) + ".bak-%s-%s" % (TAG, stamp)):
            refuse("backup missing for %s" % entry["rel"])
        print("%s: %s" % (entry["rel"], "restore backup" if entry["backup"] else "remove (installed new)"))
    if not really:
        print("dry run; nothing restored (add --apply to restore)")
        return
    for entry in manifest["files"]:
        path = os.path.join(dist, entry["rel"])
        if entry["backup"]:
            shutil.copy2(path + ".bak-%s-%s" % (TAG, stamp), path)
            ok, err = node_check(path)
            if not ok:
                refuse("node --check failed on restored %s: %s" % (path, err))
        else:
            os.remove(path)
    os.rename(manifest_path, manifest_path + ".rolled-back")
    print("rolled back %s" % stamp)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dist", default=DIST_DEFAULT)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", metavar="STAMP")
    args = parser.parse_args()
    if not os.path.isdir(args.dist):
        refuse("%s is not a directory" % args.dist)
    if args.rollback:
        do_rollback(args.dist, args.rollback, args.apply)
    else:
        do_apply(args.dist, args.apply)


if __name__ == "__main__":
    main()
