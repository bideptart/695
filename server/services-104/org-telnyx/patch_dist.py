#!/usr/bin/env python3
"""Fax (Telnyx) settings the super admin can actually manage - default-api dist/ patch.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

WHAT CHANGES

  new   helpers/orgTelnyx.js                     the decisions (what is valid, what a save keeps)
        controllers/Admin/OrgTelnyxController.js save / status / check

  edit  validators/OrganisationValidator.js      add-telnyx-details takes any of the API key, the
                                                 Fax Application ID and the webhook public key;
                                                 a value left out keeps what is stored
        routers/Admin/organisationRoute.js       add-telnyx-details goes to the new save (signed-in
                                                 check FIRST, then the form); two new routes,
                                                 telnyx-status and telnyx-check
        middlewares/TelnyxWebhookAuth.js         a fax webhook is accepted when it verifies against
                                                 the server's TELNYX_PUBLIC_KEY OR a public key
                                                 saved on an organisation (before: the server's
                                                 key only, when it was set)

The old OrganisationController.addTelnyxDetails stays in the file, unused.

Same engine as back-office-api/patch_dist.py: exact-text anchors that must
occur once, every file worked out before the first is written, originals kept
as <file>.bak-orgtelnyx-<stamp>, a note of what was written, --restore that
looks before it puts back.

Marker: MCM_ORG_TELNYX_V1.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_ORG_TELNYX_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

NEEDS = [
    ("controllers/Admin/OrganisationController.js", "addTelnyxDetails"),
    ("models/Admin/Organisation.js", "telnyx_details"),
    ("helpers/CommonHelper.js", "static decrypt"),
    ("helpers/TelnyxWebhookVerifier.js", "verifyTelnyxSignature"),
    ("middlewares/AdminMiddleware.js", "Admin_1.default.findOne"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)




# --- validators/OrganisationValidator.js --------------------------------------------------
VALIDATOR_WAS = 'exports.addTelnyxValidator = joi_1.default.object({\n    uuid: joi_1.default.string().trim().required().max(36).messages({\n        "string.base": "uuid should be of type string",\n        "string.empty": "uuid can not be empty",\n        "string.max": "uuid must be less than or equal to 36 characters long",\n        "any.required": "uuid is required",\n    }),\n    telnyx_details: joi_1.default.object({\n        telnyx_api_key: joi_1.default.string().trim().required().max(255).messages({\n            "string.base": "telnyx_api_key should be of type string",\n            "string.empty": "telnyx_api_key can not be empty",\n            "string.max": "telnyx_api_key must be less than or equal to 255 characters long",\n            "any.required": "telnyx_api_key is required",\n        }),\n        telnyx_fax_connection_id: joi_1.default.string().trim().required().max(255).messages({\n            "string.base": "telnyx_fax_connection_id should be of type string",\n            "string.empty": "telnyx_fax_connection_id can not be empty",\n            "string.max": "telnyx_fax_connection_id must be less than or equal to 255 characters long",\n            "any.required": "telnyx_fax_connection_id is required",\n        }),\n    }).required().messages({\n        "object.base": "telnyx_details should be of type object",\n        "any.required": "telnyx_details is required",\n    }),\n});\n'

VALIDATOR = """/*MCM_ORG_TELNYX_V1*/
/* Any of the three may be sent; a value left out, or sent empty, keeps what is
   stored (helpers/orgTelnyx.js decides what is valid and what must be there
   after the save). clear_public_key removes the organisation's public key. */
const telnyxText = (name) => joi_1.default.string().trim().allow("").max(4096).messages({
    "string.base": `${name} should be of type string`,
    "string.max": `${name} is too long`,
});
exports.addTelnyxValidator = joi_1.default.object({
    uuid: joi_1.default.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    telnyx_details: joi_1.default.object({
        telnyx_api_key: telnyxText("telnyx_api_key"),
        telnyx_fax_connection_id: telnyxText("telnyx_fax_connection_id"),
        telnyx_public_key: telnyxText("telnyx_public_key"),
        clear_public_key: joi_1.default.boolean(),
    }).required().messages({
        "object.base": "telnyx_details should be of type object",
        "any.required": "telnyx_details is required",
    }),
});
exports.telnyxOrganisationValidator = joi_1.default.object({
    uuid: joi_1.default.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "any.required": "uuid is required",
    }),
});
"""


def organisation_validator(src):
    return edit(src, VALIDATOR_WAS, VALIDATOR, "addTelnyxValidator")


# --- routers/Admin/organisationRoute.js ---------------------------------------------------
ROUTE_WAS = 'organisationRoutes.post("/add-telnyx-details", (0, validator_1.validate)(OrganisationValidator_1.addTelnyxValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addTelnyxDetails));\n'
ROUTE = """/*MCM_ORG_TELNYX_V1*/
/* Fax settings: signed-in check first, then the form. A save keeps what is not
   sent; status and check never answer with a secret. */
const orgTelnyxController = new (require("../../controllers/Admin/OrgTelnyxController").OrgTelnyxController)();
organisationRoutes.post("/add-telnyx-details", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.addTelnyxValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.save));
organisationRoutes.post("/telnyx-status", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.telnyxOrganisationValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.status));
organisationRoutes.post("/telnyx-check", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.telnyxOrganisationValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.check));
"""


def organisation_route(src):
    return edit(src, ROUTE_WAS, ROUTE, "add-telnyx-details route")


# --- middlewares/TelnyxWebhookAuth.js -----------------------------------------------------
AUTH_KEYS_WAS = '/* A webhook burst must not become a burst of identical queries. Short enough\n   that setting the key takes effect while somebody is still watching the log. */\nconst CACHE_MS = 60000;\nlet cachedKey = "";\nlet cachedAt = 0;\n\nconst publicKeyFromDb = () => __awaiter(void 0, void 0, void 0, function* () {\n    var _a;\n    if (cachedKey && Date.now() - cachedAt < CACHE_MS)\n        return cachedKey;\n    try {\n        const rows = yield Organisation_1.default.findAll({ attributes: ["uuid", "telnyx_details"] });\n        for (const row of rows) {\n            const details = (row === null || row === void 0 ? void 0 : row.telnyx_details) || {};\n            const key = String((_a = details.telnyx_public_key) !== null && _a !== void 0 ? _a : "").trim();\n            if (key) {\n                cachedKey = key;\n                cachedAt = Date.now();\n                return key;\n            }\n        }\n        /* Remember the absence too, so a missing key does not mean a query per\n           webhook - it is the reason code that matters, not freshness. */\n        cachedKey = "";\n        cachedAt = Date.now();\n        return "";\n    }\n    catch (error) {\n        /* The database being away is not a reason to throw out of a webhook.\n           No key means unverified, and the mode decides what that costs. */\n        return "";\n    }\n});\n\n'

AUTH_KEYS = """/*MCM_ORG_TELNYX_V1*/
/* A webhook burst must not become a burst of identical queries. Short enough
   that setting a key takes effect while somebody is still watching the log -
   and a save in the back office forgets the cache at once (forgetCachedKeys). */
const CACHE_MS = 60000;
let cachedKeys = null;
let cachedAt = 0;
const orgTelnyx_1 = require("../helpers/orgTelnyx");

/* Every public key saved on an organisation, in row order. */
const publicKeysFromDb = () => __awaiter(void 0, void 0, void 0, function* () {
    if (cachedKeys && Date.now() - cachedAt < CACHE_MS)
        return cachedKeys;
    try {
        const rows = yield Organisation_1.default.findAll({ attributes: ["uuid", "telnyx_details"] });
        cachedKeys = rows.map((row) => String(((row === null || row === void 0 ? void 0 : row.telnyx_details) || {}).telnyx_public_key || "").trim()).filter(Boolean);
        cachedAt = Date.now();
        return cachedKeys;
    }
    catch (error) {
        /* The database being away is not a reason to throw out of a webhook.
           The server's key is still tried; the mode decides what failing costs. */
        return [];
    }
});
const forgetCachedKeys = () => { cachedKeys = null; cachedAt = 0; };
exports.forgetCachedKeys = forgetCachedKeys;

"""

AUTH_VERIFY_WAS = """        const publicKey = String(process.env.TELNYX_PUBLIC_KEY || "").trim() || (yield publicKeyFromDb());
        result = (0, TelnyxWebhookVerifier_1.verifyTelnyxSignature)({
            publicKey,
            signature: request.headers["telnyx-signature-ed25519"],
            timestamp: request.headers["telnyx-timestamp"],
            /* Set by the body parser in app.js. Absent means the raw body was
               never kept and the check cannot work at all - which the reason
               code says out loud rather than passing silently. */
            rawBody: request.rawBody,
        });
"""

AUTH_VERIFY = """        /*MCM_ORG_TELNYX_V1*/
        /* The server's key first, then each organisation's: one that verifies
           is enough. With none at all the verifier says missing_public_key. */
        const keys = orgTelnyx_1.candidateKeys(process.env.TELNYX_PUBLIC_KEY, yield publicKeysFromDb());
        for (const publicKey of (keys.length ? keys : [""])) {
            const attempt = (0, TelnyxWebhookVerifier_1.verifyTelnyxSignature)({
                publicKey,
                signature: request.headers["telnyx-signature-ed25519"],
                timestamp: request.headers["telnyx-timestamp"],
                /* Set by the body parser in app.js. Absent means the raw body was
                   never kept and the check cannot work at all - which the reason
                   code says out loud rather than passing silently. */
                rawBody: request.rawBody,
            });
            if (!result || attempt.valid)
                result = attempt;
            if (attempt.valid)
                break;
        }
"""


def webhook_auth(src):
    src = edit(src, AUTH_KEYS_WAS, AUTH_KEYS, "webhook key cache")
    return edit(src, AUTH_VERIFY_WAS, AUTH_VERIFY, "webhook key choice")


FILES = [
    ("validators/OrganisationValidator.js", organisation_validator),
    ("routers/Admin/organisationRoute.js", organisation_route),
    ("middlewares/TelnyxWebhookAuth.js", webhook_auth),
]

HELPERS = [
    ("orgTelnyx.js", "helpers/orgTelnyx.js"),
    ("OrgTelnyxController.js", "controllers/Admin/OrgTelnyxController.js"),
]

BACKUP = "bak-orgtelnyx"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-orgtelnyx"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-orgtelnyx"
CUT_LABEL = "MCM_ORG_TELNYX_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".org-telnyx-%s.json" % stamp)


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
