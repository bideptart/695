#!/usr/bin/env python3
"""My Account > Notifications becomes real: voicemail, missed-call and text
alerts go out by the person's OWN toggles (15 Sep 2026).

WHAT THE PAGE DOES TODAY (LIVE)

  /admin-settings/account/notifications shows three events - Voicemail, Missed
  calls, SMS - with four channels each (e-mail, in-app, text, mobile) and saves
  them flat into users.notification_settings. The save works. NOTHING READS IT:

    voicemail   dist/controllers/VoicemailProcess/index.js mails a copy only when
                the COMPANY switch (Company > Ringing & voicemail > "Email a copy")
                is on, and hands notification-api a hard-coded
                { voicemail: { email: true, ... } }. The person's toggles are
                ignored; in-app, text and mobile are never attempted.
    missed      SmsController.missedCallNotification exists (POST /api/v1/webhook/
                missed-call, unauthenticated) and nothing on the platform calls it.
    sms         sms-api tries an in-app alert on every inbound text but reads
                getUser.settings.notification_settings - the pre-3-Sep wrapped
                shape - so for everybody with the flat column it posts
                notification-api an undefined settings block (400) and for the few
                still-wrapped rows an e-mail with no content. Nobody is told.

WHAT THIS PATCH DOES (default-api dist, four files + two new ones)

  INSTALLS  helpers/personNotify.js
              One reader for the column (flat, wrapped, or a JSON string; a
              person who never saved = e-mail + in-app on, text + mobile off),
              one delivery plan (a channel is asked for only when chosen AND
              deliverable: an address, an extension, a number, a device token),
              one POST to notification-api with THAT plan as the settings block.
            controllers/MissedCallProcess/index.js
              POST /api/internal/missed-call (PrivateCallAuth). Finds the person
              on the extension, reads their "Missed calls" choices, delivers.
              Refuses a call uuid it has seen in six hours.

  EDITS     controllers/VoicemailProcess/index.js   (3 anchored replacements)
              The mailbox owner row now carries uuid/phone/name/notification_settings.
              Step 4 becomes: the PERSON's voicemail choices decide e-mail, in-app,
              text (to the number typed on the page) and mobile; the company's
              "Email a copy" rule stays as an EXTRA recipient when it says
              send_to = address. When the company switch is off, the person's own
              toggles alone decide. The log line gains "sent=email=.. socket=..".
            routers/internalRoute.js                 (1 anchored insertion)
              Mounts /api/internal/missed-call behind PrivateCallAuth.
            controllers/SmsController.js             (2 anchored replacements)
              getInboundSms: after the carrier has been answered, the DID owner's
              "SMS Notifications" choices are delivered (e-mail with the first
              160 characters, in-app, mobile). sms-api's own dead attempt is
              handed an all-off block so the person is told exactly once.

  NOTHING ELSE MOVES. forgot_password, security alerts, OTP, meeting and calendar
  notifications keep their own paths. The company voicemail switch is not
  removed, only demoted from "the only gate" to "an extra copy".

  The missed-call TRIGGER is a separate patch on the switch host's ingester:
  backend-patches/cdr-ingest/patch_missed_call_alert.py. Without it this route
  is mounted and idle.

USAGE (the two .js files must sit next to this script)

    python3 patch_notifications_person_toggles.py            # dry run
    python3 patch_notifications_person_toggles.py --apply    # backups + write
    DIST=/tmp/copy/dist python3 patch_notifications_person_toggles.py --apply

Then: pm2 reload default-api   (cluster mode: zero-downtime)

VERIFY
    pm2 logs default-api --lines 200 | grep -E "voicemail-process|missed-call|SMS_NOTIFY"
      voicemail-process <uuid>: ... emailed=<addr> sent=email=yes socket=yes sms=no push=no
      missed-call <uuid>: ext=1000 from=+1... email=yes socket=yes sms=no push=no
      [SMS_NOTIFY] inbound to=+1... ext=1000 from=+1... email=no socket=yes ...

TO REVERSE: restore the .bak-person-notify-* files this script writes, delete
helpers/personNotify.js and controllers/MissedCallProcess/, reload.
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
HERE = os.path.dirname(os.path.abspath(__file__))
MARK = "MCM_PERSON_NOTIFY_V1"
STAMP = time.strftime("%Y%m%d-%H%M%S")

# New files: (source next to this script, destination under DIST)
INSTALL = [
    ("personNotify.js", "helpers/personNotify.js"),
    ("MissedCallProcess.js", "controllers/MissedCallProcess/index.js"),
]

# ---------------------------------------------------------------- VoicemailProcess
VM_REQUIRE_OLD = """const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
"""
VM_REQUIRE_NEW = """const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
/* MCM_PERSON_NOTIFY_V1: the mailbox owner's own Notifications choices. */
const personNotify_1 = require("../../helpers/personNotify");
"""

VM_OWNER_OLD = """                    `SELECT email, settings FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`,"""
VM_OWNER_NEW = """                    `SELECT uuid, email, phone, first_name, last_name, settings, notification_settings FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`,"""

VM_EMAIL_OLD = """        // 4. Email, if the company asked for it.
        try {
            const notify = companySettings ? companySettings.voicemail_notify : null;
            if (!notify || !notify.enabled) {
                result.notes.push("voicemail email is off for this company");
            } else {
                let address = "";
                if (String(notify.send_to || "person") === "address") {
                    address = String(notify.address || "").trim();
                } else if (owner) {
                    address = String(owner.email || "").trim();
                }
                if (!address) {
                    result.notes.push(`no address to mail (mailbox ${mailboxExt || "unknown"})`);
                } else {
                    const when = row?.start_stamp ? new Date(row.start_stamp).toUTCString() : "just now";
                    const who = callerName ? `${callerName} (${caller})` : caller;
                    const subject = `New voicemail from ${who}${mailboxExt ? ` for extension ${mailboxExt}` : ""}`;
                    const transcriptHtml = result.transcript
                        ? `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${escapeHtml(result.transcript)}</p>`
                        : decision.on
                            ? `<p><i>No transcript was produced for this message.</i></p>`
                            : `<p><i>Voicemail to text is switched off for this mailbox.</i></p>`;
                    const html = [
                        `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
                        `<p>You have a new voicemail.</p>`,
                        `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${escapeHtml(who)}</td></tr>`,
                        `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${escapeHtml(when)}</td></tr>`,
                        `<tr><td style="padding:2px 12px 2px 0"><b>Length</b></td><td>${formatDuration(row?.recording_duration)}</td></tr>`,
                        mailboxExt ? `<tr><td style="padding:2px 12px 2px 0"><b>Mailbox</b></td><td>${escapeHtml(mailboxExt)}</td></tr>` : "",
                        `</table>`,
                        `<p><b>Transcript</b></p>`, transcriptHtml,
                        `<p><a href="${PORTAL_URL}/phone">Listen in the portal</a> (Phone &rsaquo; Voicemails).</p>`,
                        `<p style="color:#5A6572;font-size:13px">${escapeHtml(String(company.name || ""))} &middot; My Country Mobile</p>`,
                        `</div>`,
                    ].join("");
                    await sendMail(address, subject, html);
                    result.emailed_to = address;
                }
            }
        } catch (e) { result.notes.push(`email failed: ${String(e?.response?.data?.message || e.message).slice(0, 200)}`); }
"""
VM_EMAIL_NEW = """        // 4. Deliver. MCM_PERSON_NOTIFY_V1: the mailbox OWNER's own My Account >
        //    Notifications choices decide e-mail / in-app / text / mobile (a
        //    person who never saved = e-mail + in-app). The company's "Email a
        //    copy of new voicemail" rule is kept as an EXTRA recipient when it
        //    names an address; when it is off, the person's toggles alone decide.
        try {
            const notifyRule = companySettings ? companySettings.voicemail_notify : null;
            const companyOn = !!(notifyRule && notifyRule.enabled);
            const extraAddress = companyOn && String(notifyRule.send_to || "person") === "address"
                ? String(notifyRule.address || "").trim() : "";
            const when = row?.start_stamp ? new Date(row.start_stamp).toUTCString() : "just now";
            const who = callerName ? `${callerName} (${caller})` : caller;
            const subject = `New voicemail from ${who}${mailboxExt ? ` for extension ${mailboxExt}` : ""}`;
            const transcriptHtml = result.transcript
                ? `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${escapeHtml(result.transcript)}</p>`
                : decision.on
                    ? `<p><i>No transcript was produced for this message.</i></p>`
                    : `<p><i>Voicemail to text is switched off for this mailbox.</i></p>`;
            const html = [
                `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
                `<p>You have a new voicemail.</p>`,
                `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${escapeHtml(who)}</td></tr>`,
                `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${escapeHtml(when)}</td></tr>`,
                `<tr><td style="padding:2px 12px 2px 0"><b>Length</b></td><td>${formatDuration(row?.recording_duration)}</td></tr>`,
                mailboxExt ? `<tr><td style="padding:2px 12px 2px 0"><b>Mailbox</b></td><td>${escapeHtml(mailboxExt)}</td></tr>` : "",
                `</table>`,
                `<p><b>Transcript</b></p>`, transcriptHtml,
                `<p><a href="${PORTAL_URL}/phone">Listen in the portal</a> (Phone &rsaquo; Voicemails).</p>`,
                `<p style="color:#5A6572;font-size:13px">${escapeHtml(String(company.name || ""))} &middot; My Country Mobile</p>`,
                `</div>`,
            ].join("");
            const sentTo = [];
            if (!owner) {
                result.notes.push(`no mailbox owner for extension ${mailboxExt || "unknown"}`);
            } else {
                let devices = [];
                try {
                    const [drows] = await database_1.sequelize.query(
                        `SELECT device_token, device_type FROM devices_securities
                          WHERE user_uuid = :uuid AND device_token IS NOT NULL AND device_token <> '' ORDER BY created_at DESC LIMIT 5`,
                        { replacements: { uuid: owner.uuid } });
                    devices = Array.isArray(drows) ? drows : [];
                } catch (e) { result.notes.push(`device lookup failed: ${e.message}`); }
                const choice = personNotify_1.personChoice(owner.notification_settings, "voicemail");
                const plan = personNotify_1.deliveryPlan(choice, { email: owner.email, extension: mailboxExt, accountPhone: owner.phone, hasDevice: devices.length > 0 });
                const length = formatDuration(row?.recording_duration);
                result.sent = await personNotify_1.sendPersonNotification({
                    type: "voicemail",
                    plan,
                    to: String(owner.email || "").trim(),
                    companyUuid,
                    email: { subject, html },
                    socket: personNotify_1.socketData({
                        type: "voicemail", domain: personNotify_1.tenantDomain(dbName), extension: mailboxExt,
                        from: caller, name: callerName, did: row?.destination_number, time: row?.start_stamp,
                        duration: row?.recording_duration, vmFile: fileName,
                        userUuid: owner.uuid, companyUuid, callId: callUuid,
                    }),
                    sms: { body: `New voicemail from ${who} for extension ${mailboxExt || "?"} (${length}). Listen: ${PORTAL_URL}/phone` },
                    push: { title: "New voicemail", body: `From ${who} (${length})`, user: { uuid: owner.uuid, devices } },
                });
                result.notes.push(`person's choice: ${choice.saved ? "saved" : "default"}`);
                if (plan.why.length) result.notes.push(...plan.why);
                if (plan.email && !/FAILED|email leg reported failure/.test(result.sent)) sentTo.push(String(owner.email || "").trim());
            }
            if (extraAddress && !sentTo.some((a) => a.toLowerCase() === extraAddress.toLowerCase())) {
                /* The company's copy goes the same proven way (the website's
                   mail provider), not the plain SMTP call sendMail makes, which
                   Gmail has been refusing. */
                const copy = await personNotify_1.sendPersonNotification({
                    type: "voicemail",
                    plan: { email: true, socket: false, sms: false, push: false, phone: "", why: [] },
                    to: extraAddress, companyUuid,
                    email: { subject, html },
                });
                if (/FAILED|email leg reported failure/.test(copy)) {
                    result.notes.push(`company copy address not mailed: ${copy}`);
                } else {
                    sentTo.push(extraAddress);
                    result.notes.push("company copy address mailed");
                }
            } else if (!companyOn) {
                result.notes.push("company copy is off");
            }
            result.emailed_to = sentTo.join(",");
        } catch (e) { result.notes.push(`email failed: ${String(e?.response?.data?.message || e.message).slice(0, 200)}`); }
"""

VM_LOG_OLD = """        console.log(`voicemail-process ${callUuid}: to_text=${decision.on ? "on" : "off"} (${decision.source}) transcript=${result.transcript ? result.transcript.length + " chars" : "none"} emailed=${result.emailed_to || "no"} ${result.notes.join("; ")}`);"""
VM_LOG_NEW = """        console.log(`voicemail-process ${callUuid}: to_text=${decision.on ? "on" : "off"} (${decision.source}) transcript=${result.transcript ? result.transcript.length + " chars" : "none"} emailed=${result.emailed_to || "no"} sent=${result.sent || "none"} ${result.notes.join("; ")}`);"""

VM_RESULT_OLD = """        const result = { call_uuid: callUuid, transcript: "", transcript_document: null, emailed_to: "", to_text: null, notes: [] };"""
VM_RESULT_NEW = """        const result = { call_uuid: callUuid, transcript: "", transcript_document: null, emailed_to: "", sent: "", to_text: null, notes: [] };"""

# ---------------------------------------------------------------- internalRoute
ROUTE_OLD = """internalRoute.post("/voicemail-process", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(VoicemailProcess_1.default.process));
"""
ROUTE_NEW = """internalRoute.post("/voicemail-process", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(VoicemailProcess_1.default.process));
/* MCM_PERSON_NOTIFY_V1: the CDR ingester on the switch posts each missed call
   to a person here; the person's own Notifications choices decide delivery.
   See controllers/MissedCallProcess. */
const MissedCallProcess_1 = __importDefault(require("../controllers/MissedCallProcess"));
internalRoute.post("/missed-call", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(MissedCallProcess_1.default.process));
"""

# ---------------------------------------------------------------- SmsController
SMS_CALL_OLD = """                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
"""
SMS_CALL_NEW = """                /* MCM_PERSON_NOTIFY_V1: the number owner's own "SMS Notifications"
                   choices are delivered by notifyInboundSms below, after the
                   carrier has been answered and never in its way. sms-api's own
                   attempt reads getUser.settings.notification_settings - the
                   pre-3-Sep wrapped shape - so for a flat column it posted
                   notification-api an undefined block (400) and for a wrapped one
                   an e-mail with no content. It is handed an all-off block here so
                   the person is told exactly once. */
                const smsOwnerForNotify = owner ? Object.assign({}, (owner.dataValues || owner)) : null;
                if (owner) {
                    owner.settings = { notification_settings: { sms: { email: false, socket: false, sms: false, push: false } } };
                }
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                if (smsOwnerForNotify) {
                    SmsController.notifyInboundSms(smsOwnerForNotify, decodedData, dbName).catch((error) => {
                        console.error("[SMS_NOTIFY] failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    });
                }
"""

SMS_EXPORT_OLD = """exports.SmsController = SmsController;
"""
SMS_EXPORT_NEW = """/* MCM_PERSON_NOTIFY_V1: tell the number's owner a text arrived, by their own
   My Account > Notifications > "SMS Notifications" choices: e-mail (from, to,
   the first 160 characters), in-app, mobile. The page keeps the "text me about
   a text" toggle disabled for this event, so sms is never asked for here. */
SmsController.notifyInboundSms = (owner, decodedData, dbName) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const personNotify = require("../helpers/personNotify");
    const from = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR) || "").trim();
    const to = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) || "").trim();
    const text = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT) || "");
    const extension = String((owner === null || owner === void 0 ? void 0 : owner.extension) || "").trim();
    const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
    const notes = [];
    let devices = Array.isArray(owner === null || owner === void 0 ? void 0 : owner.devices)
        ? owner.devices.map((d) => (d && d.dataValues) ? d.dataValues : d).filter((d) => d && d.device_token) : [];
    const choice = personNotify.personChoice(owner === null || owner === void 0 ? void 0 : owner.notification_settings, "sms");
    const plan = personNotify.deliveryPlan(choice, { email: owner === null || owner === void 0 ? void 0 : owner.email, extension, accountPhone: "", hasDevice: devices.length > 0 });
    plan.sms = false; // never text a person about a text
    let companyName = "";
    try {
        const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "name", "db_name"] });
        companyName = String((company === null || company === void 0 ? void 0 : company.name) || "");
        if (!dbName) dbName = String((company === null || company === void 0 ? void 0 : company.db_name) || "");
    } catch (e) { notes.push(`company lookup failed: ${e.message}`); }
    const domain = String((owner === null || owner === void 0 ? void 0 : owner.domain) || personNotify.tenantDomain(dbName) || "");
    const name = `${(owner === null || owner === void 0 ? void 0 : owner.first_name) || ""} ${(owner === null || owner === void 0 ? void 0 : owner.last_name) || ""}`.trim() || "there";
    const portal = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\\/+$/, "");
    const snippet = personNotify.preview(text, 160);
    const html = [
        `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
        `<p>Hi ${personNotify.escapeHtml(name)}, you have a new text message.</p>`,
        `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${personNotify.escapeHtml(from || "unknown")}</td></tr>`,
        `<tr><td style="padding:2px 12px 2px 0"><b>To</b></td><td>${personNotify.escapeHtml(to)}</td></tr>`,
        `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${personNotify.escapeHtml(new Date().toUTCString())}</td></tr></table>`,
        `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${personNotify.escapeHtml(snippet || "(no text)")}</p>`,
        `<p><a href="${portal}/messenger">Reply in the portal</a> (Messages).</p>`,
        `<p style="color:#5A6572;font-size:13px">${personNotify.escapeHtml(companyName)} &middot; My Country Mobile</p>`,
        `</div>`,
    ].join("");
    const sent = yield personNotify.sendPersonNotification({
        type: "sms",
        plan,
        to: String((owner === null || owner === void 0 ? void 0 : owner.email) || "").trim(),
        companyUuid,
        email: { subject: `New text message from ${from || "unknown"}`, html },
        socket: personNotify.socketData({
            type: "sms", domain, extension, from: from || "unknown", did: to, time: new Date().toISOString(),
            userUuid: owner === null || owner === void 0 ? void 0 : owner.uuid, companyUuid, message: snippet,
        }),
        push: { title: `Text from ${from || "unknown"}`, body: snippet || "(no text)", user: { uuid: owner === null || owner === void 0 ? void 0 : owner.uuid, devices } },
    });
    notes.push(`person's choice: ${choice.saved ? "saved" : "default"}`);
    if ((_a = plan.why) === null || _a === void 0 ? void 0 : _a.length) notes.push(...plan.why);
    console.log(`[SMS_NOTIFY] inbound to=${to} ext=${extension || "?"} from=${from || "unknown"} ${sent}${notes.length ? " (" + notes.join("; ") + ")" : ""}`);
    return sent;
});
exports.SmsController = SmsController;
"""

FILES = [
    ("controllers/VoicemailProcess/index.js", [
        ("voicemail: require personNotify", VM_REQUIRE_OLD, VM_REQUIRE_NEW),
        ("voicemail: owner row columns", VM_OWNER_OLD, VM_OWNER_NEW),
        ("voicemail: result.sent field", VM_RESULT_OLD, VM_RESULT_NEW),
        ("voicemail: step 4 by the person's toggles", VM_EMAIL_OLD, VM_EMAIL_NEW),
        ("voicemail: log line", VM_LOG_OLD, VM_LOG_NEW),
    ]),
    ("routers/internalRoute.js", [
        ("route: /api/internal/missed-call", ROUTE_OLD, ROUTE_NEW),
    ]),
    ("controllers/SmsController.js", [
        ("sms: fan out after the carrier is answered", SMS_CALL_OLD, SMS_CALL_NEW),
        ("sms: notifyInboundSms", SMS_EXPORT_OLD, SMS_EXPORT_NEW),
    ]),
]


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patched_text(src, replacements):
    """Apply every replacement; returns (text, ok, report lines)."""
    out, ok, lines = src, True, []
    for label, old, new in replacements:
        if new in out:
            lines.append("  [skip] %-46s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            lines.append("  [FAIL] %-46s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        lines.append("  [ ok ] %-46s" % label)
    return out, ok, lines


def main():
    apply_it = "--apply" in sys.argv
    print("dist :", DIST)
    ok_all = True
    plan = []  # (dest path, new text) to write

    # 1. New files.
    for src_name, rel in INSTALL:
        src_path = os.path.join(HERE, src_name)
        dest = os.path.join(DIST, rel)
        if not os.path.exists(src_path):
            print("  [FAIL] %-46s %s is not next to this script" % (rel, src_name))
            ok_all = False
            continue
        text = open(src_path, encoding="utf-8").read()
        if MARK not in text:
            print("  [FAIL] %-46s %s lacks the %s marker" % (rel, src_name, MARK))
            ok_all = False
            continue
        if os.path.exists(dest) and open(dest, encoding="utf-8").read() == text:
            print("  [skip] %-46s already installed (identical)" % rel)
            continue
        print("  [ ok ] %-46s %s" % (rel, "replace (differs)" if os.path.exists(dest) else "install"))
        plan.append((dest, text))

    # 2. Anchored edits.
    for rel, replacements in FILES:
        path = os.path.join(DIST, rel)
        if not os.path.exists(path):
            print("  [FAIL] %-46s missing" % rel)
            ok_all = False
            continue
        src = open(path, encoding="utf-8").read()
        print("file :", rel, "md5", md5(path))
        out, ok, lines = patched_text(src, replacements)
        print("\n".join(lines))
        if not ok:
            ok_all = False
            continue
        if out != src:
            print("  size change: %+d bytes" % (len(out) - len(src)))
            plan.append((path, out))

    if not ok_all:
        sys.exit("ANCHORS DID NOT MATCH - nothing written. The dist has been hand-edited since\n"
                 "this patch was written; re-read the blocks above before trying again.")
    if not plan:
        print("nothing to do - already applied")
        return
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return

    for dest, text in plan:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.exists(dest):
            bak = "%s.bak-person-notify-%s" % (dest, STAMP)
            shutil.copy2(dest, bak)
            print("backup:", bak)
        open(dest, "w", encoding="utf-8").write(text)
        print("wrote :", dest, "md5", md5(dest))
    print("Now: pm2 reload default-api")


if __name__ == "__main__":
    main()
