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
