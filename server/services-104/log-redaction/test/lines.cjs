/* The lines default-api writes straight to pm2's log that this patch edits:
 * each statement is taken OUT OF THE INSTALLED FILE and run with the names it
 * uses, so what is checked is what the server would write.
 *
 *   const { SITES, written } = require("./lines.cjs");
 *   node lines.cjs <dist>          every line, with the helper that tree has:
 *                                  exit 0 if none throws and none writes an
 *                                  address or a number whole; says which of
 *                                  the two ways the tree masks
 *
 * Every line is written in one of two ways and no other:
 *
 *   full   the helper on the tree has the function the line calls: an address
 *          is its first letter and its domain, a number its last four digits
 *   bare   the helper has no such function (an earlier copy of it, put back
 *          by another patch's --restore): a fixed mask, *****, and NOTHING
 *          THROWS - the [TRUSTED_DEVICE] line stands inside a try whose catch
 *          sends the person a code after all
 *
 * Every value below is made up.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ADDRESS = "ada.lovelace@example.com";
const CALLER = "+12125550100";
const LINE = "+14155550199";
const failure = new Error("smtp is down");

/* rel, the statement(s) to find, the names they use, what each writes with the helper, and with a helper that has no mask */
const SITES = [
    { rel: "controllers/AuthController.js", find: /console\.warn\(`\[MASTER_OTP\] bypass used [^\n]*\);/g, count: 2,
      names: { normalizedEmail: ADDRESS, normalizedDeviceId: "d-1", trustedClientIp: "203.0.113.9" },
      full: "[MASTER_OTP] bypass used email=a*****@example.com device=d-1 ip=203.0.113.9 env=production", bare: "[MASTER_OTP] bypass used email=***** device=d-1 ip=203.0.113.9 env=production" },
    { rel: "controllers/AuthController.js", find: /console\.warn\(`\[MFA_REQUIRED\] trusted-device skip refused [^\n]*\);/g, count: 1,
      names: { normalizedEmail: ADDRESS, normalizedDeviceId: "d-1" },
      full: "[MFA_REQUIRED] trusted-device skip refused email=a*****@example.com device=d-1", bare: "[MFA_REQUIRED] trusted-device skip refused email=***** device=d-1" },
    { rel: "controllers/AuthController.js", find: /console\.warn\(`\[TRUSTED_DEVICE\] otp skipped [^\n]*\);/g, count: 1,
      names: { normalizedEmail: ADDRESS, normalizedDeviceId: "d-1", trustedRows: [{ created_at: "2026-10-01" }], trustDays: 30 },
      full: "[TRUSTED_DEVICE] otp skipped email=a*****@example.com device=d-1 verified_at=2026-10-01 days=30", bare: "[TRUSTED_DEVICE] otp skipped email=***** device=d-1 verified_at=2026-10-01 days=30" },
    { rel: "services/MasterOtpSettingService.js", find: /console\.warn\(`\[MASTER_OTP\] settings changed [^\n]*\);/g, count: 1,
      names: { replacements: { updated_by_email: "ops.admin@example.com", updated_by: "u-9" }, normalizeIp: (ip) => ip, clientIp: "203.0.113.9", enabled: true, ips: ["203.0.113.9"], newOtp: "x" },
      full: "[MASTER_OTP] settings changed by=o*****@example.com ip=203.0.113.9 enabled=true ips=1 otp_changed=true", bare: "[MASTER_OTP] settings changed by=***** ip=203.0.113.9 enabled=true ips=1 otp_changed=true" },
    { rel: "services/AdminPortalAccessService.js", find: /console\.warn\(`\[ADMIN_ACCESS\] allowlist saved [^\n]*\);/g, count: 1,
      names: { data: { updated_by_email: "ops.admin@example.com" }, me: "203.0.113.9", ips: [1, 2] },
      full: "[ADMIN_ACCESS] allowlist saved by=o*****@example.com ip=203.0.113.9 count=2", bare: "[ADMIN_ACCESS] allowlist saved by=***** ip=203.0.113.9 count=2" },
    { rel: "services/UserInviteService.js", find: /console\.warn\(`UserInviteService: template [^\n]*\);/g, count: 1,
      names: { inviteEmail_1: { INVITE_TEMPLATE_NAME: "invite" }, user: { email: ADDRESS }, templated: { ok: false } },
      full: 'UserInviteService: template invite did not send to a*****@example.com (notification-api answered {"ok":false}); sending the plain body instead',
      bare: 'UserInviteService: template invite did not send to ***** (notification-api answered {"ok":false}); sending the plain body instead' },
    { rel: "services/UserInviteService.js", find: /console\.error\(`UserInviteService: invite e-mail to [^\n]*\);/g, count: 1,
      names: { user: { email: ADDRESS }, error: failure },
      full: "UserInviteService: invite e-mail to a*****@example.com failed: smtp is down", bare: "UserInviteService: invite e-mail to ***** failed: smtp is down" },
    { rel: "services/alerts/QueueAlertService.js", find: /console\.error\(`CRON:- queueMetricAlerts delivery failed [^\n]*\);/g, count: 1,
      names: { company: { db_name: "db_1" }, rule: { id: 7 }, recipient: { email: ADDRESS }, deliveryError: "Error: refused" },
      full: "CRON:- queueMetricAlerts delivery failed [db_1] rule 7 to a*****@example.com: Error: refused", bare: "CRON:- queueMetricAlerts delivery failed [db_1] rule 7 to *****: Error: refused" },
    { rel: "services/alerts/QueueAlertService.js", find: /console\.error\(`CRON:- queueMetricAlerts delivery failed [^\n]*\);/g, count: 1,
      names: { company: { db_name: "db_1" }, rule: { id: 7 }, recipient: { phone: CALLER }, deliveryError: "Error: refused" },
      full: "CRON:- queueMetricAlerts delivery failed [db_1] rule 7 to *****0100: Error: refused", bare: "CRON:- queueMetricAlerts delivery failed [db_1] rule 7 to *****: Error: refused" },
    { rel: "services/CompanySelfService.js", find: /console\.info\(`\[company-self\] \$\{JSON\.stringify\(\{ at:[^\n]*\);/g, count: 1,
      names: { companyUuid: "c-1", actor: { uuid: "u-1", email: ADDRESS, ip: "203.0.113.9" } }, dated: true,
      full: '[company-self] {"at":"<at>","company_uuid":"c-1","by":"u-1","email":"a*****@example.com","ip":"203.0.113.9","changed":[]}',
      bare: '[company-self] {"at":"<at>","company_uuid":"c-1","by":"u-1","email":"*****","ip":"203.0.113.9","changed":[]}' },
    { rel: "services/CompanySelfService.js", find: /console\.info\(`\[company-self\] \$\{JSON\.stringify\(\{\n[\s\S]*?\}\)\}`\);/g, count: 1,
      names: { companyUuid: "c-1", actor: { uuid: "u-1", email: ADDRESS, ip: "203.0.113.9" }, diff: [{ field: "name", to: "Acme" }] }, dated: true,
      full: '[company-self] {"at":"<at>","company_uuid":"c-1","by":"u-1","email":"a*****@example.com","ip":"203.0.113.9","changed":[{"field":"name","to":"Acme"}]}',
      bare: '[company-self] {"at":"<at>","company_uuid":"c-1","by":"u-1","email":"*****","ip":"203.0.113.9","changed":[{"field":"name","to":"Acme"}]}' },
    { rel: "controllers/UserController.js", find: /console\.error\(`addMember: invite for [^\n]*\);/g, count: 1,
      names: { created: { email: ADDRESS }, error: failure },
      full: "addMember: invite for a*****@example.com failed: smtp is down", bare: "addMember: invite for ***** failed: smtp is down" },
    { rel: "controllers/Admin/UserController.js", find: /console\.error\(`Admin addMember: invite for [^\n]*\);/g, count: 1,
      names: { normalizedEmail: ADDRESS, inviteError: failure },
      full: "Admin addMember: invite for a*****@example.com failed: smtp is down", bare: "Admin addMember: invite for ***** failed: smtp is down" },
    { rel: "controllers/SmsController.js", find: /console\.warn\(`\[SMS_OFF\] inbound dropped[^\n]*\);/g, count: 1,
      names: { companyUuid: "c-1", decodedData: { SMS_SRC_ADDR: CALLER, SMS_DST_ADDR: LINE }, keyword: "" },
      full: "[SMS_OFF] inbound dropped: texting is off for company=c-1 from=*****0100 to=*****0199 keyword=none", bare: "[SMS_OFF] inbound dropped: texting is off for company=c-1 from=***** to=***** keyword=none" },
    { rel: "controllers/SmsController.js", find: /console\.warn\(`\[SMS_BLOCKED\] inbound dropped[^\n]*\);/g, count: 1,
      names: { companyUuid: "c-1", decodedData: { SMS_SRC_ADDR: CALLER, SMS_DST_ADDR: LINE }, block: { _id: "b-1", kind: "number", line: "all" } },
      full: "[SMS_BLOCKED] inbound dropped: sender is blocked company=c-1 from=*****0100 to=*****0199 block=b-1 kind=number line=all",
      bare: "[SMS_BLOCKED] inbound dropped: sender is blocked company=c-1 from=***** to=***** block=b-1 kind=number line=all" },
    { rel: "controllers/SmsController.js", find: /console\.warn\(`\[SMS_KEYWORD\] help from [^\n]*\);/g, count: 1,
      names: { from: CALLER, to: LINE },
      full: "[SMS_KEYWORD] help from *****0199 to *****0100: no HELP reply saved under Company > Messaging, nothing sent", bare: "[SMS_KEYWORD] help from ***** to *****: no HELP reply saved under Company > Messaging, nothing sent" },
    { rel: "controllers/SmsController.js", find: /console\.warn\(`\[SMS_KEYWORD\] \$\{keyword\} from [^\n]*\);/g, count: 1,
      names: { keyword: "stop", from: CALLER, to: LINE },
      full: "[SMS_KEYWORD] stop from *****0199 to *****0100: already answered within the hour, nothing sent", bare: "[SMS_KEYWORD] stop from ***** to *****: already answered within the hour, nothing sent" },
    { rel: "controllers/SmsController.js", find: /console\.warn\(`\[SMS_KEYWORD\] \$\{keyword\} \$\{failed[^\n]*\);/g, count: 1,
      names: { keyword: "stop", failed: false, from: LINE, to: CALLER, status: 200, body: {}, _c: undefined },
      full: "[SMS_KEYWORD] stop replied from=*****0199 to=*****0100 status=200", bare: "[SMS_KEYWORD] stop replied from=***** to=***** status=200" },
    { rel: "controllers/SmsController.js", find: /console\.log\(`\[SMS_NOTIFY\] inbound [^\n]*\);/g, count: 1,
      names: { to: LINE, extension: "1001", from: CALLER, sent: "e-mail sent", notes: [] },
      full: "[SMS_NOTIFY] inbound to=*****0199 ext=1001 from=*****0100 e-mail sent", bare: "[SMS_NOTIFY] inbound to=***** ext=1001 from=***** e-mail sent" },
    { rel: "controllers/SmsController.js", find: /console\.log\(`\[SMS_NOTIFY\] inbound [^\n]*\);/g, count: 1,
      names: { to: LINE, extension: "", from: "", sent: "nothing sent", notes: ["no address"] },
      full: "[SMS_NOTIFY] inbound to=*****0199 ext=? from=unknown nothing sent (no address)", bare: "[SMS_NOTIFY] inbound to=***** ext=? from=***** nothing sent (no address)" },
    { rel: "lib/smsMessagingRules.js", find: /console\.error\(`\[SMS_OPTOUT\] lookup failed[^\n]*\);/g, count: 1,
      names: { customer_number: CALLER, error: failure },
      full: "[SMS_OPTOUT] lookup failed, treating *****0100 as opted out: smtp is down", bare: "[SMS_OPTOUT] lookup failed, treating ***** as opted out: smtp is down" },
    { rel: "lib/smsMessagingRules.js", find: /console\.warn\(`\[SMS_OPTOUT\] \$\{keyword === "stop"[^\n]*\);/g, count: 1,
      names: { keyword: "stop", company_uuid: "c-1", customer_number: CALLER, our: LINE, exports: { normaliseNumber: (number) => number } },
      full: "[SMS_OPTOUT] opted out company=c-1 customer=*****0100 via=*****0199", bare: "[SMS_OPTOUT] opted out company=c-1 customer=***** via=*****" },
    { rel: "lib/smsMessagingRules.js", find: /console\.error\(`\[SMS_OPTOUT\] failed to record [^\n]*\);/g, count: 1,
      names: { keyword: "stop", customer_number: CALLER, error: failure },
      full: "[SMS_OPTOUT] failed to record stop for *****0100: smtp is down", bare: "[SMS_OPTOUT] failed to record stop for *****: smtp is down" },
    { rel: "lib/smsMessagingRules.js", find: /console\.error\(`\[SMS_KEYWORD\] throttle lookup failed[^\n]*\);/g, count: 1,
      names: { customer_number: CALLER, error: failure },
      full: "[SMS_KEYWORD] throttle lookup failed, not replying to *****0100: smtp is down", bare: "[SMS_KEYWORD] throttle lookup failed, not replying to *****: smtp is down" },
    { rel: "controllers/MissedCallProcess/index.js", find: /console\.log\(`missed-call \$\{callUuid\}: ext=[^\n]*\);/g, count: 3,
      names: { callUuid: "call-1", extension: "1001", from: CALLER, companyUuid: "c-1", result: { sent: "e-mail sent", notes: [] } },
      full: ["missed-call call-1: ext=1001 from=*****0100 skipped: company c-1 not found", "missed-call call-1: ext=1001 from=*****0100 skipped: no person on that extension", "missed-call call-1: ext=1001 from=*****0100 e-mail sent"],
      bare: ["missed-call call-1: ext=1001 from=***** skipped: company c-1 not found", "missed-call call-1: ext=1001 from=***** skipped: no person on that extension", "missed-call call-1: ext=1001 from=***** e-mail sent"] },
    { rel: "controllers/VoicemailProcess/index.js", find: /console\.log\(`voicemail-process \$\{callUuid\}: [^\n]*\);/g, count: 1,
      names: { callUuid: "call-1", decision: { on: true, source: "person" }, result: { transcript: "hello", emailed_to: `${ADDRESS},grace.hopper@example.org`, sent: "e-mail", notes: ["ok"] } },
      full: "voicemail-process call-1: to_text=on (person) transcript=5 chars emailed=a*****@example.com,g*****@example.org sent=e-mail ok",
      bare: "voicemail-process call-1: to_text=on (person) transcript=5 chars emailed=***** sent=e-mail ok" },
];

/* What a line may never hold, whichever way it is written. */
const WHOLE = [ADDRESS, "ada.lovelace", "ops.admin", "grace.hopper", CALLER, LINE, "2125550100", "4155550199"];

/** The statements `find` finds in an installed file, each run with `names`:
    what each writes. `helper`, when given, stands in for the tree's
    helpers/requestLogRedaction - a tree whose helper is an earlier copy. */
function written(dist, rel, find, names, helper) {
    const file = path.join(dist, rel);
    const src = fs.readFileSync(file, "utf8");
    const found = [...src.matchAll(find)].map((one) => one[0]);
    return found.map((statement) => {
        const lines = [];
        const say = (...parts) => lines.push(parts.join(" "));
        const consoleLike = { warn: say, log: say, error: say, info: say };
        const requireLike = (name) => {
            if (helper && /requestLogRedaction$/.test(name)) { if (helper instanceof Error) throw helper; return helper; }
            return require(path.resolve(path.dirname(file), name));
        };
        // eslint-disable-next-line no-new-func
        new Function("console", "require", "process", ...Object.keys(names), statement)(consoleLike, requireLike, { env: { ENVIRONMENT: "production" } }, ...Object.values(names));
        return lines.join("\n");
    });
}

/** Every site on a tree: [{ site, wrote: [...], wanted: { full: [...], bare: [...] }, threw }]. */
function everyLine(dist, helper) {
    return SITES.map((site) => {
        const wanted = (kind) => (Array.isArray(site[kind]) ? site[kind] : Array(site.count).fill(site[kind]));
        let wrote = [], threw = null;
        try {
            wrote = written(dist, site.rel, site.find, site.names, helper).map((line) => (site.dated ? line.replace(/"at":"[^"]+"/, '"at":"<at>"') : line));
        }
        catch (error) { threw = error; }
        return { site, wrote, wanted: { full: wanted("full"), bare: wanted("bare") }, threw };
    });
}

module.exports = { SITES, WHOLE, written, everyLine };

if (require.main === module) {
    const dist = process.argv[2];
    if (!dist || !fs.existsSync(path.join(dist, "controllers/AuthController.js"))) { console.error("usage: node lines.cjs <dist>"); process.exit(2); }
    const same = (a, b) => a.length === b.length && a.every((line, i) => line === b[i]);
    let full = 0, bare = 0, wrong = 0;
    for (const { site, wrote, wanted, threw } of everyLine(dist)) {
        const leaked = wrote.some((line) => WHOLE.some((whole) => line.includes(whole)));
        if (threw) { wrong += 1; console.log(`not ok - ${site.rel}: THREW ${threw.message}`); }
        else if (leaked) { wrong += 1; console.log(`not ok - ${site.rel}: writes an address or a number whole`); }
        else if (same(wrote, wanted.full)) full += 1;
        else if (same(wrote, wanted.bare)) bare += 1;
        else { wrong += 1; console.log(`not ok - ${site.rel}: writes neither form (${wrote.length} of ${site.count} statements found)`); }
    }
    console.log(`${SITES.length} lines: ${full} written by the helper's functions, ${bare} with the fixed mask, ${wrong} wrong`);
    process.exit(wrong ? 1 : 0);
}
