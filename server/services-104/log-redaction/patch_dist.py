#!/usr/bin/env python3
"""Closes the gaps the first hour of the logs showed in default-api's log
redaction. Applied to a default-api dist/ tree.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

Used twice by apply-log-redaction.sh: on a scratch copy, which the tests then
run against, and on the live tree - so what is tested is what is installed.

IT GOES ON TOP OF THE THIRD ROUND (apply-numbers-round-3.sh, marker
MCM_NUMBERS_ROUND3_V1), which put every log default-api writes through one
redaction (helpers/requestLogRedaction) by way of one of its own helpers
(helpers/numbersRound3: redactedFormat, redactedStream). A tree without that
round is refused before anything is worked out: exit 4, nothing written.

WHAT IT CHANGES. Almost all of it is in two helpers that the third round
installed and that are compared BY CONTENT, so they need no new cut of that
round: this patcher brings the third round's helpers up to what this checkout
has - every one of them, exactly as that round's own patcher would, so that
afterwards that patcher finds nothing to do. Today that is

    helpers/requestLogRedaction.js   a document's address in the forms the
                                     platform uses inside itself, the file's
                                     name beside it, a stored fax's name, the
                                     `credential` a sign-in with Google posts
                                     and a signed token under any name; and
                                     what an internal call's answer is, for
                                     the service log
    helpers/numbersRound3.js         redactedFormat: a service-log line is made
                                     again without the body of the answer it
                                     carries, before it is redacted
    helpers/exposure.js              (if number ageing has not brought it up to
                                     date already: an ignored callback's id)

and twelve existing files are edited - each edit an exact-text anchor that
must occur exactly as many times as stated. If default-api has changed underneath,
this stops and names the anchor rather than guessing, and writes nothing at
all: every file is worked out before the first is written.

THE LINES default-api WRITES STRAIGHT TO pm2's LOG (console.*), past every
redaction, that named a person by their whole e-mail address or telephone
number. Each writes what the helper makes of it instead - an address as its
first letter and its domain, a number as its last four digits:

    controllers/AuthController.js            [MASTER_OTP] bypass used (two
                                             places), [MFA_REQUIRED] trusted-
                                             device skip refused,
                                             [TRUSTED_DEVICE] otp skipped
    services/MasterOtpSettingService.js      [MASTER_OTP] settings changed by=
    services/AdminPortalAccessService.js     [ADMIN_ACCESS] allowlist saved by=
    services/UserInviteService.js            an invitation that did not send (2)
    services/alerts/QueueAlertService.js     an alert that could not be delivered
    services/CompanySelfService.js           [company-self] (2): who changed
                                             the company's own details
    controllers/UserController.js            addMember: an invitation that failed
    controllers/Admin/UserController.js      the same, from the back office
    controllers/SmsController.js             [SMS_OFF], [SMS_BLOCKED],
                                             [SMS_KEYWORD] (3), [SMS_NOTIFY]:
                                             who a text came from, and to
                                             which number
    lib/smsMessagingRules.js                 [SMS_OPTOUT] (3), [SMS_KEYWORD]:
                                             the customer's number
    controllers/MissedCallProcess/index.js   missed-call (3): who called
    controllers/VoicemailProcess/index.js    voicemail-process: who it was
                                             e-mailed to

EVERY ONE OF THOSE CALLS IS GUARDED. The helper it calls is the third round's,
and another patch's --restore can put an EARLIER copy of that helper back -
one with no maskEmail in it (number ageing applied first, then this patch,
then number ageing put back). An unguarded call would then throw - and the
[TRUSTED_DEVICE] line stands inside the try whose catch sends the person a
code after all: trusted devices would stop skipping it. So each call site
looks for the function, and if it is not there - or anything at all goes
wrong - writes a fixed mask (*****) and carries on. It cannot throw.

WHICH CUT. Every file this edits ends with a line naming the cut of the patch
that wrote it (MCM_LOG_REDACTION_CUT, a short name for this file's exact
contents). A file that carries the marker AND this cut's stamp is up to date. A
file that carries the marker with another cut's stamp, or with none, was
written by a different cut of this same patch: it cannot be patched over (its
anchors are gone), so the run is refused, loudly, naming the files: exit 5,
nothing written. Put the originals back (--restore) and run again. The helpers
are not part of the cut: they are compared by content and installed again
whenever they differ.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-logredaction-<stamp>), then what is about to be written is noted in
one place (<dist>/.log-redaction-<stamp>.json: each file and a checksum of its
new contents), and only then is anything written; each file is written whole or
not at all (beside its name, then moved onto it), the helpers before the edited
files. So a patcher that dies has either changed nothing or left every original
to put back.

HOW IT PUTS BACK, AND WHAT IT WILL NOT PUT BACK. --restore <stamp> puts back
exactly what that apply changed - and looks first, because every file this
patch touches is another patch's too. For every file that apply touched:

    it is what the apply wrote         the original is put back
    it is still the original           nothing to do
    it is something else, and carries  left alone, and said: it is not this
    nothing of this patch              patch's any more (the third round, or
                                       number ageing, has written it since)
    it is something else, and DOES     REFUSED, exit 6, nothing put back. The
    carry this patch - or is what a    message says what to do (a later apply
    LATER apply of this patch wrote    goes back first)

A helper put back is the helper as it was before this patch: the redaction
then has the gaps again. Nothing else of the third round is disturbed.

A STAMP NO APPLY EVER HAD is an error: exit 7, "nothing on this tree was left
by an apply with that stamp", nothing put back - a stamp typed wrongly must not
answer "restored". (The script that applies this asks for the restore of a
stamp it made itself, after a patcher that did not finish; a patcher that
died before it kept a single original has left nothing, and for the script -
log-redaction/restore-tree.sh - that answer means "nothing to put back".)

Marker: MCM_LOG_REDACTION_V1.
"""
import hashlib
import importlib.util
import json
import os
import shutil
import sys

MARKER = "MCM_LOG_REDACTION_V1"
HERE = os.path.dirname(os.path.abspath(__file__))
ROUND3 = os.path.join(HERE, "..", "numbers-round-3")

# What must already be on the tree, and where: the third round, in the files
# this patch edits after it, and the helpers it brings up to date.
NEEDS = [
    ("controllers/AuthController.js", "MCM_NUMBERS_ROUND3_V1"),
    ("app.js", 'require("./helpers/numbersRound3").redactedStream(accessLogStream)'),
    ("helpers/responseHelper.js", "redactedFormat(winston_1.default)"),
    ("helpers/numbersRound3.js", "redactedFormat"),
    ("helpers/requestLogRedaction.js", "redactLogText"),
    ("middlewares/Logger.js", "requestLogRedaction.redactLogText(log)"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


# --- the lines that name a person in pm2's log ----------------------------------------------
# console.warn goes to pm2's error log as it is: nothing redacts it on the
# way. Each of these lines named a person by their whole address.

def masked(value, function="maskEmail", helpers="../helpers"):
    """The expression a line writes in place of a person's address or number:
    the helper's function if the helper on the tree has it, a fixed mask if it
    has not - or if anything at all goes wrong. It cannot throw (see the top of
    this file)."""
    return ('((value) => { try { const mask = require("%s/requestLogRedaction").%s; '
            'return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(%s)'
            % (helpers, function, value))


NOTE = "/*MCM_LOG_REDACTION_V1*/"


def auth_controller(src):
    """The sign-in, in its two forms (a code sent by e-mail, and the second
    step of a sign-in): the support code used instead of the person's own; a
    trusted device's sign-in that skipped its code, or was refused that."""
    src = edit(src,
               '                    console.warn(`[MASTER_OTP] bypass used email=${normalizedEmail} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`);\n',
               """                    /*MCM_LOG_REDACTION_V1*/
                    /* Who it was stays traceable - the first letter of the
                       address and its domain, the device, where from - and
                       the address itself is not written to pm2's log
                       (helpers/requestLogRedaction: maskEmail; a helper
                       without it writes a fixed mask, and nothing throws). */
                    console.warn(`[MASTER_OTP] bypass used email=${""" + masked("normalizedEmail") + """} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`);
""", 'sign-in: the line written when the support code is used', times=2)
    src = edit(src,
               '                        console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);\n',
               '                        /*MCM_LOG_REDACTION_V1*/ console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${' + masked("normalizedEmail") + '} device=${normalizedDeviceId}`);\n',
               'sign-in: the line written when a trusted device may not skip its code')
    return edit(src,
                '                    console.warn(`[TRUSTED_DEVICE] otp skipped email=${normalizedEmail} device=${normalizedDeviceId} verified_at=${trustedRows[0].created_at} days=${trustDays}`);\n',
                '                    /*MCM_LOG_REDACTION_V1*/ console.warn(`[TRUSTED_DEVICE] otp skipped email=${' + masked("normalizedEmail") + '} device=${normalizedDeviceId} verified_at=${trustedRows[0].created_at} days=${trustDays}`);\n',
                'sign-in: the line written when a trusted device skips its code')


def master_otp_settings(src):
    return edit(src,
                '        console.warn(`[MASTER_OTP] settings changed by=${replacements.updated_by_email || replacements.updated_by || "unknown"} ip=${normalizeIp(clientIp)} enabled=${enabled} ips=${ips.length} otp_changed=${Boolean(newOtp)}`);\n',
                """        /*MCM_LOG_REDACTION_V1*/
        /* The administrator's address as its first letter and its domain
           (helpers/requestLogRedaction: maskEmail). The row itself keeps who
           it was, whole: updated_by, updated_by_email. */
        console.warn(`[MASTER_OTP] settings changed by=${""" + masked('replacements.updated_by_email || replacements.updated_by || "unknown"') + """} ip=${normalizeIp(clientIp)} enabled=${enabled} ips=${ips.length} otp_changed=${Boolean(newOtp)}`);
""", 'support code settings: the line written when they are changed')


def admin_access(src):
    return edit(src,
                '        console.warn(`[ADMIN_ACCESS] allowlist saved by=${data.updated_by_email || data.updated_by || "unknown"} ip=${me} count=${ips.length}`);\n',
                """        /*MCM_LOG_REDACTION_V1*/
        /* The administrator's address as its first letter and its domain; the
           saved file itself keeps who it was, whole. */
        console.warn(`[ADMIN_ACCESS] allowlist saved by=${""" + masked('data.updated_by_email || data.updated_by || "unknown"') + """} ip=${me} count=${ips.length}`);
""", 'back-office access: the line written when the allowlist is saved')


def in_line(src, was, value, label, helpers="../helpers", times=1):
    """One ${...} of a console line: `was` is the text of the line around it,
    with @@ where the value stands. The marker goes inside the ${...}, where a
    comment may stand."""
    assert was.count("@@") == 1
    return edit(src, was.replace("@@", "${%s}" % value), was.replace("@@", "${%s %s}" % (NOTE, masked(value, "maskContact", helpers))), label, times=times)


def user_invite(src):
    src = in_line(src, "did not send to @@ (notification-api answered", "user.email", "invitation: the line written when the template did not send")
    return in_line(src, "UserInviteService: invite e-mail to @@ failed:", "user.email", "invitation: the line written when the e-mail failed")


def queue_alert(src):
    return in_line(src, "rule ${rule.id} to @@: ${deliveryError}", "recipient.email || recipient.phone", "queue alerts: the line written when an alert could not be delivered", helpers="../../helpers")


def company_self(src):
    src = edit(src, "by: actor.uuid, email: actor.email, ip: actor.ip, changed: [] })",
               "by: actor.uuid, email: /*MCM_LOG_REDACTION_V1*/ %s, ip: actor.ip, changed: [] })" % masked("actor.email", "maskContact"),
               "the company's own details: the line written when nothing changed")
    return edit(src, "        by: actor.uuid,\n        email: actor.email,\n        ip: actor.ip,\n        changed: diff,\n",
                "        by: actor.uuid,\n        /*MCM_LOG_REDACTION_V1*/ email: %s,\n        ip: actor.ip,\n        changed: diff,\n" % masked("actor.email", "maskContact"),
                "the company's own details: the line written when they changed")


def user_controller(src):
    return in_line(src, "addMember: invite for @@ failed:", "created === null || created === void 0 ? void 0 : created.email", "people: the line written when an invitation failed")


def admin_user_controller(src):
    return in_line(src, "Admin addMember: invite for @@ failed:", "normalizedEmail", "back office, people: the line written when an invitation failed", helpers="../../helpers")


def sms_controller(src):
    was_from = "decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR"
    was_to = "decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR"
    both = "from=${%s} to=${%s}" % (was_from, was_to)
    both_masked = "from=${%s %s} to=${%s}" % (NOTE, masked(was_from, "maskContact"), masked(was_to, "maskContact"))
    src = edit(src, both + ' keyword=${keyword || "none"}', both_masked + ' keyword=${keyword || "none"}', "texts: the line written when texting is off for the company")
    src = edit(src, both + " block=${block", both_masked + " block=${block", "texts: the line written when the sender is blocked")
    swapped = "from ${%s %s} to ${%s}:" % (NOTE, masked("to", "maskContact"), masked("from", "maskContact"))
    src = edit(src, "[SMS_KEYWORD] help from ${to} to ${from}: no HELP reply saved", "[SMS_KEYWORD] help %s no HELP reply saved" % swapped, "texts: the line written when there is no HELP reply to send")
    src = edit(src, "[SMS_KEYWORD] ${keyword} from ${to} to ${from}: already answered within the hour", "[SMS_KEYWORD] ${keyword} %s already answered within the hour" % swapped,
               "texts: the line written when a keyword was already answered")
    src = edit(src, 'console.warn(`[SMS_KEYWORD] ${keyword} ${failed ? "reply refused" : "replied"} from=${from} to=${to} status=${status}',
               'console.warn(`[SMS_KEYWORD] ${keyword} ${failed ? "reply refused" : "replied"} from=${%s %s} to=${%s} status=${status}' % (NOTE, masked("from", "maskContact"), masked("to", "maskContact")),
               "texts: the line written when a keyword was answered")
    return edit(src, 'console.log(`[SMS_NOTIFY] inbound to=${to} ext=${extension || "?"} from=${from || "unknown"} ${sent}',
                '/*MCM_LOG_REDACTION_V1*/ console.log(`[SMS_NOTIFY] inbound to=${%s} ext=${extension || "?"} from=${%s} ${sent}' % (masked("to", "maskContact"), masked('from || "unknown"', "maskContact")),
                "texts: the line written when a person is told of a text")


def sms_rules(src):
    src = in_line(src, "treating @@ as opted out:", "customer_number", "texts: the line written when the opt-out list could not be read")
    src = edit(src, "customer=${customer_number} via=${(0, exports.normaliseNumber)(our)}",
               "customer=${%s %s} via=${%s}" % (NOTE, masked("customer_number", "maskContact"), masked("(0, exports.normaliseNumber)(our)", "maskContact")),
               "texts: the line written when a customer opts out or back in")
    src = in_line(src, "failed to record ${keyword} for @@:", "customer_number", "texts: the line written when an opt-out could not be recorded")
    return in_line(src, "not replying to @@:", "customer_number", "texts: the line written when a keyword is not answered")


def missed_call(src):
    value = 'from || "unknown"'
    src = in_line(src, "from=@@ skipped: company ${companyUuid} not found`", value, "missed call: the line written when the company is not found", helpers="../../helpers")
    src = in_line(src, "from=@@ skipped: no person on that extension`", value, "missed call: the line written when nobody has the extension", helpers="../../helpers")
    return in_line(src, 'from=@@ ${result.sent || "nothing sent"}', value, "missed call: the line written when a person is told", helpers="../../helpers")


def voicemail(src):
    return in_line(src, "emailed=@@ sent=", 'result.emailed_to || "no"', "voicemail: the line written when a voicemail is passed on", helpers="../../helpers")


# (file, the edit)
FILES = [
    ("controllers/AuthController.js", auth_controller),
    ("services/MasterOtpSettingService.js", master_otp_settings),
    ("services/AdminPortalAccessService.js", admin_access),
    ("services/UserInviteService.js", user_invite),
    ("services/alerts/QueueAlertService.js", queue_alert),
    ("services/CompanySelfService.js", company_self),
    ("controllers/UserController.js", user_controller),
    ("controllers/Admin/UserController.js", admin_user_controller),
    ("controllers/SmsController.js", sms_controller),
    ("lib/smsMessagingRules.js", sms_rules),
    ("controllers/MissedCallProcess/index.js", missed_call),
    ("controllers/VoicemailProcess/index.js", voicemail),
]


def round3_helpers():
    """The third round's helpers, as its own patcher lists them: (source file,
    where it is installed). Read from that patcher, so that this one brings up
    to date exactly what that one would."""
    spec = importlib.util.spec_from_file_location("mcm_round3_patch_dist", os.path.join(ROUND3, "patch_dist.py"))
    module = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(module)
    return [(os.path.normpath(os.path.join("..", "numbers-round-3", name)), rel) for name, rel in module.HELPERS]


# (source file, relative to this folder; where it is installed). All of them
# are the third round's, or an earlier patch's that the third round installs.
HELPERS = round3_helpers()

# This patch has no file of its own: nothing here is its alone.
OWNED = []

BACKUP = "bak-logredaction"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-logredaction"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-logredaction"
CUT_LABEL = "MCM_LOG_REDACTION_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".log-redaction-%s.json" % stamp)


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
    # What OTHER applies of this patch wrote: a file that is now what one of
    # them wrote was written by a later apply, and that one goes back first.
    later = set()
    prefix, suffix = os.path.basename(manifest_path(dist, "")).split(".json")[0], ".json"
    for name in os.listdir(dist):
        if not (name.startswith(prefix) and name.endswith(suffix)) or os.path.join(dist, name) == note:
            continue
        try:
            theirs = json.loads(read(os.path.join(dist, name))).get("files", {})
        except (ValueError, AttributeError, OSError):
            continue
        for rel, sum_written in theirs.items():
            path = os.path.join(dist, rel)
            if os.path.isfile(path) and digest(read(path)) == sum_written and written.get(rel) != sum_written:
                later.add(rel)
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
        elif MARKER in now or rel in OWNED or rel in later:
            refused.append(rel)
        else:
            left_alone.append(rel)
    began = os.path.isfile(note) or bool(leftovers) or bool(notes) or any(
        os.path.isfile("%s.%s-%s" % (os.path.join(dist, rel), BACKUP, stamp)) for rel in files)
    if not began:
        sys.stderr.write("STOPPING: nothing on this tree was left by an apply with stamp %s - no kept original, no note of what it wrote. "
                         "Is the stamp right? It is the one in the names of the *.%s-<stamp> files beside the patched files. Nothing was put back.\n" % (stamp, BACKUP))
        return 7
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
        print("   left alone: %s - it is not what that apply wrote and carries nothing of this patch (the third round, or a patch that brings its helpers up to date, has written it since)" % rel)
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
        sys.stderr.write("STOPPING: this patch goes on top of the third round of numbers and fax work, which put the logs through the redaction, and this tree does not carry it: %s. "
                         "Run apply-numbers-round-3.sh --apply first. Nothing was written.\n" % ", ".join(missing))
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
    # Then the helpers: an edited file that is loaded before the file it
    # calls exists cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
