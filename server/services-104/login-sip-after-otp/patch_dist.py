#!/usr/bin/env python3
"""Calling credentials only after the e-mail code - default-api dist/ patch.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write (PATCH_STAMP=<stamp> keeps the originals)
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

THE FAULT (proven on a copy of live, 15-16 Oct 2026)

  The SIP secret FreeSWITCH checks is the person's bcrypt password hash
  (fs-directory-manager hands it to the directory; Kamailio has no auth).

  - POST /api/login, the FIRST step, before the e-mail code, answered 200 with
    sip_credentials {extension, password = the hash, domain, caller_id, wss_url,
    turn_*, stun_url} and auth.password (the same hash). A password alone was
    enough to register a phone over WSS and call, with no code.
  - POST /api/login/crm had the code check commented out: a password alone got a
    stored session token and sip_credentials. No caller anywhere; 0 requests in
    14 days of nginx logs.
  - POST /api/registeration (no auth at all) answered a phone number with that
    person's auth (hash included), sip_credentials and a token, and created a
    company + ADMIN for any e-mail. No caller anywhere; 0 requests in 14 days.
  - /api/login hands an EXPIRED company's admin a PLAN_RENEW session before the
    code, and that session may read GET /api/user/info - which carries
    sip_credentials.
  - verify-otp and Google sign-in answered auth.password (the hash) too.

WHAT CHANGES

  new   helpers/loginSipAfterOtp695.js   the decisions (see its header)
  edit  controllers/AuthController.js    login step 1: no sip_credentials unless a
                                         session was issued in this answer (trusted
                                         device); no `password` outside
                                         sip_credentials. verify-otp and Google:
                                         no `password` outside sip_credentials.
  edit  routers/authRoute.js             /login/crm and /registeration: 410 Gone.
  edit  routers/userRoute.js             GET /info for a PLAN_RENEW session: no
                                         sip_credentials. Normal sessions as before.

  The portal is not changed: it reads sip_credentials from GET /api/user/info
  after the code (user-context.tsx), never from the step-1 answer.

  Does not touch controllers/UserController.js (seats-payment, admin scope and
  stripe-modes do). Same engine as seats-payment/patch_dist.py.

Marker: MCM_LOGIN_SIP_AFTER_OTP_V1.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_LOGIN_SIP_AFTER_OTP_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

NEEDS = [
    ("controllers/AuthController.js", "    loginCRM(req, res) {"),
    ("controllers/AuthController.js", "    verifyOtp(req, res) {"),
    ("controllers/AuthController.js", "    async googleLogin(req, res) {"),
    ("routers/authRoute.js", "const authRoute = express_1.default.Router()"),
    ("routers/userRoute.js", "const Main = new UserController_1.default();"),
    ("middlewares/AuthMiddleware.js", "response.access_scope = access_scope;"),
    ("middlewares/AuthMiddleware.js", "\"GET:/api/user/info\","),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


# --- controllers/AuthController.js --------------------------------------------------------
AUTH_IMPORT_AT = 'const stunHelper_1 = require("../helpers/stunHelper");\n'
AUTH_IMPORT = """/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
"""

LOGIN_WAS = """                        }); // cleanup after successful OTP-gated login
                    }
                    return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, responsePayload);
"""
LOGIN = """                        }); // cleanup after successful OTP-gated login
                    }
                    /* MCM_LOGIN_SIP_AFTER_OTP_V1: the password alone is not a phone.
                       sip_credentials (whose password IS the SIP secret) go out here
                       only with a session issued in this same answer (a device that
                       already passed the code); otherwise they come with verify-otp
                       and GET /api/user/info. auth.password never leaves. */
                    return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, loginSipAfterOtp695_1.loginStepPayload(responsePayload));
"""

VERIFY_WAS = """                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.",
                    result: responsePayload,
                });
"""
VERIFY = """                /* MCM_LOGIN_SIP_AFTER_OTP_V1: after the code, sip_credentials as before;
                   auth.password (the hash) no longer. */
                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.",
                    result: loginSipAfterOtp695_1.withoutPasswordHashes(responsePayload),
                });
"""

GOOGLE_WAS = "            return responseHelper_1.sendSuccess(res, authResponse_1.default.LOGGED_IN, responsePayload);\n"
GOOGLE = """            /* MCM_LOGIN_SIP_AFTER_OTP_V1: auth.password (the hash) no longer leaves. */
            return responseHelper_1.sendSuccess(res, authResponse_1.default.LOGGED_IN, loginSipAfterOtp695_1.withoutPasswordHashes(responsePayload));
"""


def auth_controller(src):
    src = after(src, AUTH_IMPORT_AT, AUTH_IMPORT, "AuthController stunHelper import")
    src = edit(src, LOGIN_WAS, LOGIN, "login step-1 answer")
    src = edit(src, VERIFY_WAS, VERIFY, "verifyOtp answer")
    src = edit(src, GOOGLE_WAS, GOOGLE, "googleLogin answer")
    return src


# --- routers/authRoute.js -----------------------------------------------------------------
ROUTE_IMPORT_AT = 'const AuthController_1 = __importDefault(require("../controllers/AuthController"));\n'
ROUTE_IMPORT = """/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
"""
REG_WAS = 'authRoute.post("/registeration", (0, responseHelper_1.catchErrors)(Registeration));\n'
REG = """/* MCM_LOGIN_SIP_AFTER_OTP_V1: retired. It answered any phone number with that
   person's password hash, SIP credentials and a token, and made a company and an
   ADMIN for any e-mail, with no sign-in. No caller; 0 requests in 14 days. */
authRoute.post("/registeration", loginSipAfterOtp695_1.retiredRoute);
"""
CRM_WAS = 'authRoute.post("/login/crm", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(loginCRM)); //Commented: Might delete later (No use found) //05-03-2026\n'
CRM = """/* MCM_LOGIN_SIP_AFTER_OTP_V1: retired. Its e-mail code check was commented out,
   so a password alone got a session and SIP credentials. No caller; 0 requests
   in 14 days. */
authRoute.post("/login/crm", loginSipAfterOtp695_1.retiredRoute);
"""


def auth_route(src):
    src = after(src, ROUTE_IMPORT_AT, ROUTE_IMPORT, "authRoute AuthController import")
    src = edit(src, REG_WAS, REG, "/registeration route")
    src = edit(src, CRM_WAS, CRM, "/login/crm route")
    return src


# --- routers/userRoute.js -----------------------------------------------------------------
USER_IMPORT_AT = 'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));\n'
USER_IMPORT = """/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
"""
INFO_WAS = 'userRoute.get("/info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.info));\n'
INFO = """/* MCM_LOGIN_SIP_AFTER_OTP_V1: a PLAN_RENEW session (handed out by /api/login
   before the e-mail code) reads its account here, but not the SIP credentials. */
userRoute.get("/info", AuthMiddleware_1.default, loginSipAfterOtp695_1.noSipForRestrictedSession, (0, responseHelper_1.catchErrors)(Main.info));
"""


def user_route(src):
    src = after(src, USER_IMPORT_AT, USER_IMPORT, "userRoute AuthMiddleware import")
    src = edit(src, INFO_WAS, INFO, "GET /info route")
    return src


FILES = [
    ("controllers/AuthController.js", auth_controller),
    ("routers/authRoute.js", auth_route),
    ("routers/userRoute.js", user_route),
]

HELPERS = [
    ("loginSipAfterOtp695.js", "helpers/loginSipAfterOtp695.js"),
]

BACKUP = "bak-loginotp"
CREATED = "new-loginotp"
PARTIAL = "tmp-loginotp"
CUT_LABEL = "MCM_LOGIN_SIP_AFTER_OTP_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".login-sip-after-otp-%s.json" % stamp)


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
