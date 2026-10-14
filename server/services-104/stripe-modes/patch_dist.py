#!/usr/bin/env python3
"""Stripe test / live modes per company - default-api dist/ patch.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

docs/STRIPE-MODES.md (version 2) is the specification. The columns and tables
it reads are added first by schema.cjs (apply-stripe-modes.sh runs it); with
them missing, getStripeDetails falls back to what it always did.

WHAT CHANGES

  new   helpers/stripeModes.js                    the decisions
        helpers/stripeModeContext.js              the mode of the event being handled
        helpers/stripeModeStore.js                the reads and writes
        middlewares/stripeWebhookMode.js          runs the Stripe webhook in the event's own
                                                  mode; guards companies.stripe_token
        controllers/Admin/StripeModesController.js  the back office's Stripe screens
        routers/Admin/stripeModesRoute.js         POST /api/admin/stripe-modes/*

  edit  helpers/CommonHelper.js                   getStripeDetails asks stripeModeStore first:
                                                  the keys of the company's mode (null: as before)
        routers/paymentRoute.js                   the webhook route runs behind stripeWebhookMode
        controllers/Stripe/PaymentController.js   the webhook's four lookups by customer also find
                                                  a company by the customer it keeps for the
                                                  mode it is not in
        routers/Admin/index.js                    /stripe-modes mounted behind AdminMiddleware
        routers/Admin/organisationRoute.js        add-stripe-details: signed-in check first, and
                                                  the same checks as /stripe-modes/keys
        controllers/UserController.js             GET /api/user/info adds `stripe`: the company's
                                                  mode and publishable key (never a secret)
        controllers/Admin/CompanyController.js    the companies list adds each row's stripe_mode

Same engine as org-telnyx/patch_dist.py and back-office-api/patch_dist.py.

Marker: MCM_STRIPE_MODES_V2.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_STRIPE_MODES_V2"
HERE = os.path.dirname(os.path.abspath(__file__))

NEEDS = [
    ("helpers/CommonHelper.js", "static getStripeDetails()"),
    ("controllers/Stripe/PaymentController.js", "paymentStatusWebhook"),
    ("middlewares/AdminMiddleware.js", "Admin_1.default.findOne"),
    ("helpers/authHelper.js", "validatePassword"),
    ("models/Company.js", "stripe_token"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)






# --- helpers/CommonHelper.js ---------------------------------------------------------------
DETAILS_WAS = """    static getStripeDetails() {
        return __awaiter(this, arguments, void 0, function* (company_uuid = null, website_uuid = null) {
            var _a, _b, _c, _d, _e;
"""
DETAILS = DETAILS_WAS + """            /*MCM_STRIPE_MODES_V2*/
            /* Stripe test / live per company (helpers/stripeModeStore): the keys
               of the company's mode - or of the webhook event being handled.
               null: this organisation has no modes yet, and what follows runs
               exactly as before. */
            const modeAwareDetails = yield require("./stripeModeStore").detailsFor(company_uuid, website_uuid);
            if (modeAwareDetails)
                return modeAwareDetails;
"""


def common_helper(src):
    return edit(src, DETAILS_WAS, DETAILS, "getStripeDetails")


# --- routers/paymentRoute.js ------------------------------------------------------------
WEBHOOK_WAS = "PaymentRoute.post(`/webhook/payment-status`, (0, responseHelper_1.catchErrors)(Main.paymentStatusWebhook));\n"
WEBHOOK = """/*MCM_STRIPE_MODES_V2*/
/* The event's own mode (livemode) chooses the keys: its signing secret, and
   every Stripe call made while it is handled. */
PaymentRoute.post(`/webhook/payment-status`, require("../middlewares/stripeWebhookMode").default, (0, responseHelper_1.catchErrors)(Main.paymentStatusWebhook));
"""


def payment_route(src):
    return edit(src, WEBHOOK_WAS, WEBHOOK, "webhook route")


# --- controllers/Stripe/PaymentController.js -------------------------------------------
LOOKUP_A_WAS = """            return Company_1.default.findOne({
                where: { stripe_token: resolvedCustomerId },
            });
"""
LOOKUP_A = """            /*MCM_STRIPE_MODES_V2*/
            return require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, resolvedCustomerId);
"""
LOOKUP_B_WAS = """const company = yield Company_1.default.findOne({
                                where: { stripe_token: customerId }
                            });"""
LOOKUP_B = """const company = /*MCM_STRIPE_MODES_V2*/ yield require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, customerId);"""
LOOKUP_C_WAS = "const company = yield Company_1.default.findOne({ where: { stripe_token: customerId } });"
LOOKUP_C = """const company = /*MCM_STRIPE_MODES_V2*/ yield require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, customerId);"""


def payment_controller(src):
    src = edit(src, LOOKUP_A_WAS, LOOKUP_A, "findCompanyByStripeCustomerId")
    src = edit(src, LOOKUP_B_WAS, LOOKUP_B, "webhook lookups (failed, succeeded)", times=2)
    return edit(src, LOOKUP_C_WAS, LOOKUP_C, "webhook lookup (refunded)")


# --- routers/Admin/index.js ---------------------------------------------------------------
MOUNT_WAS = 'adminRoute.use("/notifications", AdminMiddleware_1.default, notificationsRoute_1.default);\n'
MOUNT = MOUNT_WAS + """/*MCM_STRIPE_MODES_V2*/
adminRoute.use("/stripe-modes", AdminMiddleware_1.default, require("./stripeModesRoute").default);
"""


def admin_index(src):
    return edit(src, MOUNT_WAS, MOUNT, "admin mount")


# --- routers/Admin/organisationRoute.js --------------------------------------------------
STRIPE_ROUTE_WAS = 'organisationRoutes.post("/add-stripe-details", (0, validator_1.validate)(OrganisationValidator_1.addStripeValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addStripeDetails));\n'
STRIPE_ROUTE = """/*MCM_STRIPE_MODES_V2*/
/* Signed-in check first; then the same checks as /api/admin/stripe-modes/keys:
   the mode comes from the keys' own prefixes, and a mixed or foreign pair is refused. */
const stripeModesLegacy = new (require("../../controllers/Admin/StripeModesController").StripeModesController)();
organisationRoutes.post("/add-stripe-details", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.addStripeValidator), (0, responseHelper_1.catchErrors)(stripeModesLegacy.legacyStripeDetails));
"""


def organisation_route(src):
    return edit(src, STRIPE_ROUTE_WAS, STRIPE_ROUTE, "add-stripe-details route")


# --- controllers/UserController.js -------------------------------------------------------
USER_INFO_WAS = '            response["device_token"] = current_device_uuid;\n'
USER_INFO = USER_INFO_WAS + """            /*MCM_STRIPE_MODES_V2*/
            /* The company's Stripe mode and its own publishable key, for the portal's
               card fields and its TEST MODE banner. Never a secret. */
            try {
                response["stripe"] = yield require("../helpers/stripeModeStore").paymentFor(company_uuid);
            }
            catch (stripeModeError) {
                response["stripe"] = null;
            }
"""


def user_controller(src):
    return edit(src, USER_INFO_WAS, USER_INFO, "user info")


# --- controllers/Admin/CompanyController.js ----------------------------------------------
LIST_WAS = """                    "uuid",
                    "name",
                    "plan_start_date",
"""
LIST = """                    /*MCM_STRIPE_MODES_V2*/
                    [
                        sequelize_1.Sequelize.literal(`(SELECT COALESCE(Company.stripe_mode, ws.stripe_default_mode, CASE WHEN ws.stripe_publish_key LIKE 'pk_live_%' THEN 'live' WHEN ws.stripe_publish_key LIKE 'pk_test_%' THEN 'test' END) FROM website_settings AS ws WHERE ws.uuid = Company.website_uuid)`),
                        "stripe_mode",
                    ],
""" + LIST_WAS


def admin_company_controller(src):
    return edit(src, LIST_WAS, LIST, "companies list attributes")


FILES = [
    ("helpers/CommonHelper.js", common_helper),
    ("routers/paymentRoute.js", payment_route),
    ("controllers/Stripe/PaymentController.js", payment_controller),
    ("routers/Admin/index.js", admin_index),
    ("routers/Admin/organisationRoute.js", organisation_route),
    ("controllers/UserController.js", user_controller),
    ("controllers/Admin/CompanyController.js", admin_company_controller),
]

HELPERS = [
    ("stripeModes.js", "helpers/stripeModes.js"),
    ("stripeModeContext.js", "helpers/stripeModeContext.js"),
    ("stripeModeStore.js", "helpers/stripeModeStore.js"),
    ("stripeWebhookMode.js", "middlewares/stripeWebhookMode.js"),
    ("StripeModesController.js", "controllers/Admin/StripeModesController.js"),
    ("stripeModesRoute.js", "routers/Admin/stripeModesRoute.js"),
]

BACKUP = "bak-stripemodes"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-stripemodes"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-stripemodes"
CUT_LABEL = "MCM_STRIPE_MODES_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".stripe-modes-%s.json" % stamp)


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
