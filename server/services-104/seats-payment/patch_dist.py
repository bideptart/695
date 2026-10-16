#!/usr/bin/env python3
"""Add people: paid seats only for a payment the server verified - default-api dist/ patch.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

THE FAULT (verified on live, 15 Oct 2026)

  UserController.addMember skipped creating the PaymentIntent when the body
  carried payment.status, then created the people and raised
  companies.licenses when payment.status == "confirmed" - without asking
  Stripe, outside the transaction it had opened (which it also never closed on
  the 3-D Secure path, leaking a pooled connection each time).

WHAT CHANGES

  new   helpers/seatsPayment695.js     the checks, the use record, the audit row
  edit  controllers/UserController.js  addMember:
          - a client-confirmed payment is RETRIEVED from Stripe in the company's
            mode and must be succeeded, the server's amount (tax included), usd,
            the company's customer, and carry this company / add_member / the
            same seat count / tax calculation / set of people in its metadata;
            "confirmed" without a PaymentIntent id is refused (402)
          - the server's own PaymentIntent gains metadata.seat_order (a hash of
            the company and the e-mail addresses being added)
          - people + licence count + payment_intent_uses row in ONE transaction,
            company row locked and seats counted again inside it; a reused
            PaymentIntent is refused (409); the transaction is opened only when
            something will be written, and always closed
          - refusals write company_audit_logs (ids and codes only)

  The table payment_intent_uses is created by schema.cjs (apply-seats-payment.sh
  runs it first). Same engine as stripe-modes/patch_dist.py.

Marker: MCM_SEATS_PAYMENT_V1.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_SEATS_PAYMENT_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

NEEDS = [
    ("controllers/UserController.js", "addMember(req, res)"),
    ("helpers/stripeHelper.js", "exports.retrievePaymentIntent = retrievePaymentIntent"),
    ("helpers/CommonHelper.js", "stripeModeStore\").detailsFor"),
    ("services/AuditLogService.js", "static record(actor, event)"),
    ("config/database.js", "exports.sequelize"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


# --- controllers/UserController.js ---------------------------------------------------------
IMPORT_AT = 'const sequelize_1 = require("sequelize");\n'
IMPORT = """/* MCM_SEATS_PAYMENT_V1 */
const seatsPayment695_1 = require("../helpers/seatsPayment695");
"""

SOURCE_AT = """            let placeOrder;
            let paymentResp;
"""
SOURCE = """            /* MCM_SEATS_PAYMENT_V1: whose PaymentIntent paid - the one this
               server created ("server") or one the browser confirmed and this
               server retrieved and checked ("client_confirmed"). */
            let seatsSource695 = "server";
"""

ORDER_WAS = """                                notification_message: `${users_applying} new user has been added to your account.`,
                            }, provisioned === null || provisioned === void 0 ? void 0 : provisioned.uuid);
"""
ORDER = """                                notification_message: `${users_applying} new user has been added to your account.`,
                                /* MCM_SEATS_PAYMENT_V1: which people this pays for (a hash; no address leaves the server). */
                                seat_order: seatsPayment695_1.seatOrder(company_uuid, values),
                            }, provisioned === null || provisioned === void 0 ? void 0 : provisioned.uuid);
"""

VERIFY_WAS = "                        if (!payment.status) {\n"
VERIFY = """                        /* MCM_SEATS_PAYMENT_V1: "confirmed" is never taken on trust. When
                           the browser says it confirmed a payment (3-D Secure), the
                           PaymentIntent it names is retrieved from Stripe in the
                           company's mode and must be this payment: succeeded, this
                           amount, usd, this company's customer, add_member, these
                           seats - and not used before. Otherwise nobody is added. */
                        const seatsClientIntent695 = seatsPayment695_1.clientIntentId(payment);
                        const seatsClientPath695 = Boolean(payment.status) || Boolean(seatsClientIntent695);
                        if (seatsClientPath695) {
                            const seatsVerdict695 = yield seatsPayment695_1.verifyClientIntent({
                                intentId: seatsClientIntent695,
                                company_uuid,
                                amount: chargeAmountInCents,
                                currency: "usd",
                                seats: payable_users,
                                tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                                seat_order: seatsPayment695_1.seatOrder(company_uuid, values),
                            });
                            if (!seatsVerdict695.ok) {
                                yield seatsPayment695_1.auditRefusal(req, seatsVerdict695);
                                return _super.sendError.call(this, res, seatsVerdict695.message, { code: seatsVerdict695.code }, seatsVerdict695.status);
                            }
                            paymentResp = seatsVerdict695.intent;
                            seatsSource695 = "client_confirmed";
                        }
                        if (!seatsClientPath695) {
"""

PROVISION_WAS = """            let transaction = yield database_1.sequelize.transaction();
            try {
                if ((paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.status) === "succeeded" ||
                    ((payment === null || payment === void 0 ? void 0 : payment.status) == "confirmed" &&
                        users_applying > licenses_remaining) ||
                    users_applying <= licenses_remaining) {
                    const createdUsers = yield User_1.default.bulkCreate(values, {
                        validate: true,
                        individualHooks: true,
                        returning: true,
                    });
                    if (payable_users > 0) {
                        yield Company_1.default.update({
                            licenses: licenses + payable_users,
                        }, {
                            where: {
                                uuid: company_uuid,
                            },
                        });
                    }
                    yield transaction.commit();
"""
PROVISION = """            /* MCM_SEATS_PAYMENT_V1: paid seats only for a PaymentIntent this server
               created or retrieved, and saw succeed (never the request's own
               payment.status). The people, the licence count and the record that
               this PaymentIntent is spent go in ONE transaction, with the company
               row locked and the seats counted again inside it. The transaction
               is opened only when something will be written. */
            let transaction = null;
            try {
                const seatsPaid695 = payable_users > 0 &&
                    (paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.status) === "succeeded" &&
                    Boolean(paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.id);
                if ((users_applying > licenses_remaining && seatsPaid695) ||
                    users_applying <= licenses_remaining) {
                    transaction = yield database_1.sequelize.transaction();
                    const seatsLocked695 = yield seatsPayment695_1.lockSeats(company_uuid, users_applying, payable_users, transaction);
                    if (payable_users > 0) {
                        yield seatsPayment695_1.recordUse({
                            intentId: paymentResp.id,
                            company_uuid,
                            actor_uuid: uuid,
                            seats: payable_users,
                            amount: paymentResp.amount,
                            currency: paymentResp.currency,
                            source: seatsSource695,
                        }, transaction);
                    }
                    const createdUsers = yield User_1.default.bulkCreate(values, {
                        validate: true,
                        individualHooks: true,
                        returning: true,
                        transaction,
                    });
                    if (payable_users > 0) {
                        yield Company_1.default.update({
                            licenses: seatsLocked695.licenses + payable_users,
                        }, {
                            where: {
                                uuid: company_uuid,
                            },
                            transaction,
                        });
                    }
                    yield transaction.commit();
"""

CATCH_WAS = """                return _super.sendSuccess.call(this, res, successMessage, responsePayload);
            }
            catch (error) {
                console.error("Transaction Error:", error.message, error); // Original error message
                yield transaction.rollback();
                return _super.sendError.call(this, res, error === null || error === void 0 ? void 0 : error.message);
            }
"""
CATCH = """                return _super.sendSuccess.call(this, res, successMessage, responsePayload);
            }
            catch (error) {
                /* MCM_SEATS_PAYMENT_V1: nothing half-written stays, and a refusal
                   (seats taken meanwhile, payment already used) answers its own
                   status. A transaction already committed is left alone. */
                if (transaction && !transaction.finished) {
                    try {
                        yield transaction.rollback();
                    }
                    catch (rollbackError) {
                        console.error("addMember: rollback failed:", rollbackError === null || rollbackError === void 0 ? void 0 : rollbackError.message);
                    }
                }
                if (error && error.seatsRefusal) {
                    yield seatsPayment695_1.auditRefusal(req, error);
                    return _super.sendError.call(this, res, error.message, { code: error.code }, error.status);
                }
                console.error("Transaction Error:", error.message, error); // Original error message
                return _super.sendError.call(this, res, error === null || error === void 0 ? void 0 : error.message);
            }
"""


def user_controller(src):
    src = after(src, IMPORT_AT, IMPORT, "UserController import")
    src = after(src, SOURCE_AT, SOURCE, "addMember paymentResp declaration")
    src = edit(src, ORDER_WAS, ORDER, "addMember PaymentIntent metadata")
    src = edit(src, VERIFY_WAS, VERIFY, "addMember if (!payment.status)")
    src = edit(src, PROVISION_WAS, PROVISION, "addMember provisioning transaction")
    src = edit(src, CATCH_WAS, CATCH, "addMember catch")
    return src


FILES = [
    ("controllers/UserController.js", user_controller),
]

HELPERS = [
    ("seatsPayment695.js", "helpers/seatsPayment695.js"),
]

BACKUP = "bak-seatspay"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-seatspay"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-seatspay"
CUT_LABEL = "MCM_SEATS_PAYMENT_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".seats-payment-%s.json" % stamp)


def this_cut():
    """Which cut of the patch this file is: a short name for its exact contents."""
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()[:12]


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def stamp_of(src):
    """The cut a patched file says it was written by, or None if it says none."""
    at = src.rfind("/*%s " % CUT_LABEL)
    if at < 0:
        return None
    end = src.find("*/", at)
    return src[at + len(CUT_LABEL) + 3:end].strip() if end > 0 else None


def stamped(src, cut):
    return "%s%s/*%s %s*/\n" % (src, "" if src.endswith("\n") else "\n", CUT_LABEL, cut)


def missing_groundwork(dist):
    """What this patch stands on and the tree does not have."""
    missing = []
    for rel, token in NEEDS:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path) or token not in read(path):
            missing.append("%s (%s)" % (rel, token))
    return missing


def put(path, text):
    """Writes a file whole or not at all: beside its name first, then moved onto
    it. The file keeps the mode and owner it had; a new one takes its folder's
    owner."""
    partial = "%s.%s" % (path, PARTIAL)
    with open(partial, "w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    like = os.stat(path) if os.path.exists(path) else None
    owner = like or os.stat(os.path.dirname(path))
    os.chmod(partial, (like.st_mode & 0o7777) if like else 0o644)
    try:
        os.chown(partial, owner.st_uid, owner.st_gid)
    except OSError:
        pass  # not root: the file is ours, which is what it would have been
    os.replace(partial, path)


def keep(path, stamp):
    """Keeps the original of a file that is about to be written, whole or not
    at all, with its times, mode and owner."""
    backup = "%s.%s-%s" % (path, BACKUP, stamp)
    partial = "%s.%s" % (backup, PARTIAL)
    shutil.copy2(path, partial)
    like = os.stat(path)
    try:
        os.chown(partial, like.st_uid, like.st_gid)
    except OSError:
        pass
    os.replace(partial, backup)


def note_created(path, stamp):
    """Notes that a file was not there before this apply."""
    open("%s.%s-%s" % (path, CREATED, stamp), "w").close()


def restore(dist, stamp):
    """Puts back what an apply with this stamp changed. It reads only what that
    apply left beside the files and in its note, so it works on a tree the
    patcher died half-way through - and on one it never started on. It looks
    at every file BEFORE it puts anything back (see the top of this file)."""
    note = manifest_path(dist, stamp)
    written = {}
    if os.path.isfile(note):
        try:
            written = json.loads(read(note)).get("files", {})
        except (ValueError, AttributeError):
            sys.stderr.write("STOPPING: the note of what that apply wrote (%s) cannot be read. Nothing was put back.\n" % note)
            return 6
    files = [rel for rel, _ in FILES] + [rel for _, rel in HELPERS]
    put_back, remove, left_alone, refused, leftovers, notes = [], [], [], [], [], []
    if os.path.exists("%s.%s" % (note, PARTIAL)):
        leftovers.append("%s.%s" % (note, PARTIAL))
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        created = "%s.%s-%s" % (path, CREATED, stamp)
        for leftover in ("%s.%s" % (path, PARTIAL), "%s.%s" % (backup, PARTIAL)):
            if os.path.exists(leftover):
                leftovers.append(leftover)
        if os.path.exists(created):
            notes.append(created)
        if not os.path.isfile(backup) and not os.path.exists(created):
            continue  # that apply did not touch this file
        now = read(path) if os.path.isfile(path) else None
        was = read(backup) if os.path.isfile(backup) else None
        if now == was:
            continue  # never written, or put back already
        if now is None:
            put_back.append(rel)  # the file is gone and its original was kept: the original goes back
        elif rel in written and digest(now) == written[rel]:
            (put_back if was is not None else remove).append(rel)
        elif MARKER in now:
            refused.append(rel)
        else:
            left_alone.append(rel)
    if refused:
        sys.stderr.write(
            "STOPPING: %s %s not what the apply with stamp %s wrote, and still %s this patch (%s): something else has written to %s since - "
            "a later apply of this patch (put THAT one back first: its stamp is in the newest *.%s-<stamp> names), or another patch on top of it. "
            "Putting the rest back would remove the helpers %s. Nothing was put back.\n"
            % (", ".join(refused), "is" if len(refused) == 1 else "are", stamp, "carries" if len(refused) == 1 else "carry", MARKER,
               "it" if len(refused) == 1 else "them", BACKUP, "it calls" if len(refused) == 1 else "they call"))
        return 6
    for leftover in leftovers:
        os.remove(leftover)
    for rel in put_back:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        partial = "%s.%s" % (path, PARTIAL)
        shutil.copy2(backup, partial)
        like = os.stat(backup)
        try:
            os.chown(partial, like.st_uid, like.st_gid)
        except OSError:
            pass
        os.replace(partial, path)
    for rel in remove:
        os.remove(os.path.join(dist, rel))
    for created in notes:
        os.remove(created)
    if os.path.isfile(note):
        os.remove(note)
    for rel in left_alone:
        print("   left alone: %s - it is not what that apply wrote and carries nothing of this patch (something underneath was put back or re-cut)" % rel)
    print("   restored: %d files put back, %d new files removed (stamp %s)" % (len(put_back), len(remove), stamp))
    return 0


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    args = sys.argv[2:]
    if args[:1] == ["--restore"]:
        if len(args) != 2 or not args[1].replace("-", "").isalnum():
            sys.stderr.write("STOPPING: --restore takes exactly the stamp of the apply to undo. Nothing was changed.\n")
            return 2
        return restore(dist, args[1])
    extra = [arg for arg in args if arg not in ("--check", "--list")]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    if "--list" in args:
        # For the script that applies this: the files it touches, one per line.
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in args
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this tree is not the default-api this patch was cut for - missing: %s. Nothing was written.\n" % ", ".join(missing))
        return 4
    cut = this_cut()
    planned = []
    current = []
    stale = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = read(path)
            if MARKER in src:
                # Patched already - but by THIS cut? A file another cut wrote
                # cannot be patched over (its anchors are gone) and must not be
                # passed off as up to date.
                if stamp_of(src) == cut:
                    current.append(rel)
                else:
                    stale.append("%s (%s)" % (rel, stamp_of(src) or "an unstamped cut"))
                continue
            planned.append((path, rel, stamped(patch(src), cut)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    if stale:
        sys.stderr.write("STOPPING: this tree carries ANOTHER cut of this same patch (%s) in %d file%s: %s. This is cut %s. "
                         "It is not up to date and it cannot be patched over. Put the originals back first - "
                         "`python3 %s %s --restore <stamp>`, with the stamp in the names of the *.%s-<stamp> files that apply left beside each file - "
                         "then run this again. Nothing was written.\n"
                         % (MARKER, len(stale), "" if len(stale) == 1 else "s", ", ".join(stale), cut, os.path.abspath(__file__), dist, BACKUP))
        return 5
    for rel in current:
        print("   already patched: %s" % rel)
    helpers = []
    for name, rel in HELPERS:
        helper_src = read(os.path.join(HERE, name))
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and read(helper_path) == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only or not (planned or helpers):
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # First, every original is kept - before anything is written - and then
    # what is about to be written is noted. A patcher that dies while doing
    # either has changed nothing; one that dies while writing has every
    # original to put back (--restore).
    if stamp:
        for path, _, _ in helpers:
            if os.path.exists(path):
                keep(path, stamp)
            else:
                note_created(path, stamp)
        for path, _, _ in planned:
            keep(path, stamp)
        put(manifest_path(dist, stamp), json.dumps({
            "marker": MARKER, "cut": cut,
            "files": dict((rel, digest(new_src)) for _, rel, new_src in helpers + planned),
        }, indent=1, sort_keys=True) + "\n")
    # Then the new files: an edited file that is loaded before the file it
    # calls exists cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
