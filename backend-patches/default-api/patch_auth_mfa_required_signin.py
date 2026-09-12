#!/usr/bin/env python3
"""Company > Security > "Require multi-factor authentication" + "MFA exception
list" become real at sign-in (9 Sep 2026).

What sign-in does today (LIVE dist/controllers/AuthController.js, api2):

  /login      password checked; then, if an `otp` row with verified=1 exists for
              this email + device_id, a session token is handed out at once
              (the "recognised device" shortcut) and those rows are deleted.
  /send-otp   when the body says remember_device=true and such a row is newer
              than TRUSTED_DEVICE_DAYS (30), answers otp_required=false and the
              website finishes the sign-in on the /login token; otherwise a code
              is emailed and /verify-otp hands out the token.

So there are TWO places a password sign-in can finish without the emailed code,
and both must obey the company rule. This anchored patch of the LIVE file (it
carries other hand-applied changes, so it is never replaced whole) adds one
helper set and gates both places:

  * company_security.mfa.required = true  ->  the shortcut in /login and the
    skip in /send-otp are refused for everyone in that company EXCEPT the
    uuids in mfa.exempt_user_uuids. Refused = the code is emailed, as on a
    brand-new device. The password is unchanged; SSO/SAML sign-ins never pass
    through /login or /send-otp, so they are never prompted.
  * An ADMIN / SUB-ADMIN / SUPER-ADMIN uuid (or a role whose name contains
    "ADMIN") on the exception list is IGNORED with a log line - the screen
    refuses to add one, and the server now refuses to honour one.
  * Rule not set (no Security page ever saved)  ->  exactly today's behaviour.
  * Rule could not be read (DB error)  ->  treated as required: one extra email
    is the safe failure. Logged as [MFA_REQUIRED].

The rule is read straight from the company's own database (`company_settings`
section row, falling back to the older "Company Default" template row) over
the API's existing connection - the same table samlLoadTenantSecurity in this
file already reads for SSO - and cached for 30 seconds per company.

Self-contained: no new module, nothing under dist/lib. Supersedes
backend-patches/company-settings-enforcement/default-api/patch_auth_mfa_required.py
(which gated /send-otp only, read the rule through tenant-api and failed OPEN
when tenant-api answered "no rules"). Do not apply both; this one's anchors
refuse if that one is in.

    python3 patch_auth_mfa_required_signin.py            # dry run
    python3 patch_auth_mfa_required_signin.py --apply    # backup + write
    FILE=/path/to/copy python3 patch_auth_mfa_required_signin.py

Then: pm2 reload default-api   (cluster mode: zero-downtime)
Verify: pm2 logs default-api --lines 50 | grep MFA_REQUIRED  after a sign-in on a
company with the rule on: "[MFA_REQUIRED] second factor kept ..." and the code
is emailed even with "Skip the code on this device" ticked.
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/var/www/prod/default-api/dist/controllers/AuthController.js")

HELPERS = r'''/* ── Company > Security > "Require MFA" (9 Sep 2026) ─────────────────────
   Whether a person may finish a password sign-in WITHOUT the emailed code.
   Two callers: the /login "recognised device" shortcut and the /send-otp
   30-day skip. Reads the company's own company_settings row (same table SSO
   reads above), 30-second cache per company. Unreadable rule = ask for the
   code; unset rule = today's behaviour. Admins on the exception list are
   ignored with a log line. */
const MFA_RULE_TTL_MS = 30 * 1000;
const MFA_ADMIN_ROLES = ["ADMIN", "SUB-ADMIN", "SUPER-ADMIN", "SUPERADMIN"];
const mfaRuleCache = new Map();
function mfaParseJson(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") {
        try { return JSON.parse(value); } catch (e) { return null; }
    }
    return typeof value === "object" ? value : null;
}
/* { security: <section object or null>, failed: boolean } */
function mfaLoadCompanySecurity(dbName) {
    return __awaiter(this, void 0, void 0, function* () {
        const db = String(dbName || "").trim();
        if (!db) return { security: null, failed: false };
        if (!/^[A-Za-z0-9_]+$/.test(db)) return { security: null, failed: true };
        const cached = mfaRuleCache.get(db);
        if (cached && cached.expiresAt > Date.now()) return cached.value;
        const sequelize = Otp_1.default.sequelize;
        let value;
        try {
            let security = null;
            try {
                const [rows] = yield sequelize.query("SELECT `settings` FROM `" + db + "`.`company_settings` WHERE `section` = 'company_security' LIMIT 1");
                if (rows && rows[0]) security = mfaParseJson(rows[0].settings);
            }
            catch (tableErr) {
                /* older tenant: no company_settings table yet, fall through to the template row */
                if (!/ER_NO_SUCH_TABLE|doesn't exist/.test(String(tableErr && tableErr.message || tableErr))) throw tableErr;
            }
            if (!security) {
                const [rows] = yield sequelize.query("SELECT `settings` FROM `" + db + "`.`user_template` WHERE `name` = 'Company Default' LIMIT 1");
                const blob = rows && rows[0] ? mfaParseJson(rows[0].settings) : null;
                security = blob && typeof blob === "object" ? mfaParseJson(blob.company_security) : null;
            }
            value = { security: security && typeof security === "object" && !Array.isArray(security) ? security : null, failed: false };
        }
        catch (err) {
            console.error(`[MFA_REQUIRED] rule could not be read db=${db}: ${(err && err.message) || err}`);
            value = { security: null, failed: true };
        }
        mfaRuleCache.set(db, { value, expiresAt: Date.now() + (value.failed ? 5000 : MFA_RULE_TTL_MS) });
        return value;
    });
}
/* An admin can never be exempted: fixed roles, or any role whose name has ADMIN in it. */
function mfaIsAdmin(user) {
    return __awaiter(this, void 0, void 0, function* () {
        const role = String((user && user.role) || "").trim().toUpperCase();
        if (MFA_ADMIN_ROLES.includes(role) || role.includes("ADMIN")) return true;
        let roleUuid = user && user.role_uuid;
        let customRoleUuid = user && user.custom_role_uuid;
        if (customRoleUuid === undefined) {
            const row = yield User_1.default.findOne({ where: { uuid: String(user.uuid) }, attributes: ["role_uuid", "custom_role_uuid"], raw: true });
            roleUuid = row && row.role_uuid;
            customRoleUuid = row && row.custom_role_uuid;
        }
        if (roleUuid) {
            const r = yield Role_1.default.findOne({ where: { uuid: String(roleUuid) }, attributes: ["name"], raw: true });
            if (r && String(r.name || "").toUpperCase().includes("ADMIN")) return true;
        }
        if (customRoleUuid) {
            const CustomRole = require("../models/CustomRole").default;
            const c = yield CustomRole.findOne({ where: { uuid: String(customRoleUuid) }, attributes: ["name"], raw: true });
            if (c && String(c.name || "").toUpperCase().includes("ADMIN")) return true;
        }
        return false;
    });
}
/* true = the second factor may be skipped for this person (today's behaviour);
   false = the emailed code must be completed. Never throws. */
function mfaSecondFactorSkipAllowed(user, where) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            if (!user || !user.uuid) return true;
            const company = yield Company_1.default.findOne({ where: { uuid: String(user.company_uuid || "") }, attributes: ["uuid", "db_name"], raw: true });
            const dbName = company && company.db_name;
            if (!dbName) return true; // no tenant database: nothing to hold a rule
            const { security, failed } = yield mfaLoadCompanySecurity(dbName);
            if (failed) {
                console.warn(`[MFA_REQUIRED] second factor kept (rule unreadable) at=${where} user=${user.uuid} db=${dbName}`);
                return false;
            }
            const mfa = security && typeof security === "object" ? security.mfa : null;
            if (!mfa || mfa.required !== true) return true;
            const exempt = Array.isArray(mfa.exempt_user_uuids) ? mfa.exempt_user_uuids.map((v) => String(v || "").trim()) : [];
            if (exempt.includes(String(user.uuid))) {
                if (yield mfaIsAdmin(user)) {
                    console.warn(`[MFA_REQUIRED] exemption ignored, admin cannot be exempted at=${where} user=${user.uuid} role=${user.role || ""} db=${dbName}`);
                    return false;
                }
                return true;
            }
            console.warn(`[MFA_REQUIRED] second factor kept at=${where} user=${user.uuid} db=${dbName}`);
            return false;
        }
        catch (err) {
            console.error(`[MFA_REQUIRED] check failed, keeping the second factor at=${where}: ${(err && err.message) || err}`);
            return false;
        }
    });
}
/* /send-otp runs before there is a session: every account with this email
   must allow the skip, or the code is sent. */
function mfaSkipAllowedForEmail(email) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const people = yield User_1.default.findAll({ where: { email: String(email || "").trim().toLowerCase() }, attributes: ["uuid", "company_uuid", "role", "role_uuid", "custom_role_uuid"], raw: true, limit: 5 });
            if (!people || !people.length) return true;
            for (const person of people) {
                if (!(yield mfaSecondFactorSkipAllowed(person, "send-otp"))) return false;
            }
            return true;
        }
        catch (err) {
            console.error(`[MFA_REQUIRED] lookup failed, keeping the second factor at=send-otp: ${(err && err.message) || err}`);
            return false;
        }
    });
}
'''

REPLACEMENTS = [
    (
        "mfa helpers (before samlBuildClient)",
        "function samlBuildClient(sso, companyUuid) {\n",
        HELPERS + "function samlBuildClient(sso, companyUuid) {\n",
    ),
    (
        "/login recognised-device shortcut",
        """                    const checkOtpRecord = yield Otp_1.default.findOne({
                        where: {
                            otp_receiver: email,
                            device_id,
                            verified: 1,
                        },
                        limit: 1,
                        order: [["id", "DESC"]],
                    });
                    if (checkOtpRecord) {
""",
        """                    const checkOtpRecord = yield Otp_1.default.findOne({
                        where: {
                            otp_receiver: email,
                            device_id,
                            verified: 1,
                        },
                        limit: 1,
                        order: [["id", "DESC"]],
                    });
                    /* Company > Security > "Require MFA": no token without the
                       emailed code unless the company allows it for this person. */
                    const mfaShortcutAllowed = checkOtpRecord ? yield mfaSecondFactorSkipAllowed(findUser, "login") : false;
                    if (checkOtpRecord && mfaShortcutAllowed) {
""",
    ),
    (
        "/send-otp 30-day skip",
        "                const rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;\n",
        """                let rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;
                /* Company > Security > "Require MFA": the 30-day device trust is
                   refused for everyone but the company's exception list. */
                if (rememberDevice) {
                    rememberDevice = yield mfaSkipAllowedForEmail(normalizedEmail);
                    if (!rememberDevice) {
                        console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);
                    }
                }
""",
    ),
]


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patched_text(src):
    """Apply every replacement to `src`; returns (text, ok, report lines)."""
    out, ok, lines = src, True, []
    for label, old, new in REPLACEMENTS:
        if new in out:
            lines.append("  [skip] %-40s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            lines.append("  [FAIL] %-40s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        lines.append("  [ ok ] %-40s" % label)
    return out, ok, lines


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    print("file :", FILE)
    print("md5  :", md5(FILE))
    out, ok, lines = patched_text(src)
    print("\n".join(lines))
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-mfa-required-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Now: pm2 reload default-api")


if __name__ == "__main__":
    main()
