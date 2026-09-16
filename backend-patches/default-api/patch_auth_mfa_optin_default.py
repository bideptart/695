#!/usr/bin/env python3
"""Two-factor at sign-in becomes OPT-IN: no emailed code unless the company has
switched it on (13 Sep 2026, owner's decision).

WHAT SIGN-IN DOES TODAY (LIVE dist/controllers/AuthController.js)

  /login      the password is checked and a token is returned.
  /send-otp   a six-digit code is emailed to EVERY account on EVERY sign-in.
              The only ways past it are the 30-day trusted-device skip (the
              person must tick "Skip the code on this device for 30 days" and
              have completed a code on that device inside 30 days) and the
              MASTER_OTP staff code, which only works from an allowlisted IP.

              Company > Security > "Require MFA" currently makes that STRICTER:
              when it is on, the 30-day skip is refused, so the code is asked
              for every single time. It has no "off" position that removes the
              code, because the code was never optional.

WHAT THIS PATCH CHANGES

  TWO anchored replacements, because a sign-in needs BOTH of them and either one
  alone is broken:

    /login    today the session token is put in the response ONLY when this
              device already has a verified `otp` row (the recognised-device
              shortcut). On a brand-new device /login answers 200 with NO token
              and the website has to wait for /verify-otp to get one. So
              silencing the code without this half would sign people into a
              tokenless dead end. Patched: when two-factor is off for this
              person, the token is issued on the password alone, on any device.

    /send-otp today a code is emailed on every sign-in. Patched: when two-factor
              is off, no code is generated, nothing is emailed, and
              `otp_required: false` comes straight back - the same answer the
              30-day trusted-device skip already returns, which the website
              already understands, so no frontend deploy is needed for the
              behaviour itself.

  The company's existing rule decides, at both sites:

    Require MFA OFF (the default, and also every company that has never opened
                     the Security page)
        -> password only. The token comes from /login and no code is sent.

    Require MFA ON
        -> exactly today's behaviour: no token from /login without a completed
           code, the code emailed on every sign-in, the 30-day device trust
           refused. The exception list still works, and an admin still cannot
           be exempted.

    Rule unreadable (database error)
        -> counts as ON, so the code is asked for. `mfaSecondFactorSkipAllowed`
           and `mfaSkipAllowedForEmail` already fail closed; this patch inherits
           that, so a broken database asks for MORE proof, never less.

  Nothing else moves. /verify-otp, the signup code (`send-otp-signup`),
  forgot-password and SAML/SSO are untouched. The MASTER_OTP path is untouched.
  A sign-in that issues a token without a code is logged as [MFA_OPTIN], so who
  got in on a password alone is still auditable.

SCOPE - READ THIS BEFORE APPLYING

  This default-api serves EVERY tenant on this box, so it flips the default for
  every customer on it at once, not just one company. That is the intent, but
  it is not a small blast radius. A company that wants the code back turns it on
  itself in Admin > Company info > Security.

REQUIRES patch_auth_mfa_required_signin.py to be in already - this patch reuses
its `mfaSkipAllowedForEmail` helper and refuses to run without it.

    python3 patch_auth_mfa_optin_default.py            # dry run
    python3 patch_auth_mfa_optin_default.py --apply    # backup + write
    FILE=/path/to/copy python3 patch_auth_mfa_optin_default.py

Then: pm2 reload default-api   (cluster mode: zero-downtime)

VERIFY, on a company with Require MFA off:
    pm2 logs default-api --lines 50 | grep MFA_OPTIN
      -> "[MFA_OPTIN] no code sent, two-factor is off email=... device=..."
    and the sign-in lands in the app without a code dialog.
  On a company with Require MFA on, nothing changes: "[MFA_REQUIRED] ..." and
  the code arrives by email as before.

TO REVERSE: restore the .bak-mfa-optin-* file this script writes and reload.
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/var/www/prod/default-api/dist/controllers/AuthController.js")

# The helper this patch leans on. Its absence means patch_auth_mfa_required_signin.py
# has not been applied to this file, and the company rule cannot be read at all.
REQUIRED_HELPER = "function mfaSkipAllowedForEmail(email) {"

LOGIN_OLD = """                    /* Company > Security > "Require MFA": no token without the
                       emailed code unless the company allows it for this person. */
                    const mfaShortcutAllowed = checkOtpRecord ? yield mfaSecondFactorSkipAllowed(findUser, "login") : false;
                    if (checkOtpRecord && mfaShortcutAllowed) {
"""

LOGIN_NEW = """                    /* Two-factor at sign-in is OPT-IN (13 Sep 2026). When the
                       company has not switched Company > Security > "Require MFA"
                       on, the password checked above is the whole sign-in and the
                       session token is issued here, on any device - without this
                       half, a device that has never completed a code gets a 200
                       with no token and cannot get in at all.

                       When it IS on, the old rule stands unchanged: a token only
                       for a device that has already completed an emailed code, and
                       only if the company allows it for this person. An unreadable
                       rule counts as on, so a database problem asks for the code
                       rather than handing out a token. */
                    const mfaEnforcedAtLogin = !(yield mfaSecondFactorSkipAllowed(findUser, "login"));
                    if (!mfaEnforcedAtLogin && !checkOtpRecord) {
                        console.warn(`[MFA_OPTIN] token issued on the password alone, two-factor is off user=${findUser.uuid} device=${device_id}`);
                    }
                    if (!mfaEnforcedAtLogin) {
"""

SENDOTP_OLD = """                let rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;
                /* Company > Security > "Require MFA": the 30-day device trust is
                   refused for everyone but the company's exception list. */
                if (rememberDevice) {
                    rememberDevice = yield mfaSkipAllowedForEmail(normalizedEmail);
                    if (!rememberDevice) {
                        console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);
                    }
                }
"""

SENDOTP_NEW = """                /* Two-factor at sign-in is OPT-IN (13 Sep 2026). A company that
                   has not switched Company > Security > "Require MFA" on gets no
                   emailed code at all - the password already checked by /login is
                   the whole sign-in. Turning it on restores the code.

                   `mfaSkipAllowedForEmail` answers true when nothing is enforcing
                   the second factor for this email, and false both when the rule
                   says it is required and when the rule could not be read - so a
                   database problem asks for the code rather than waving it past. */
                const mfaEnforced = !(yield mfaSkipAllowedForEmail(normalizedEmail));
                if (!mfaEnforced) {
                    console.warn(`[MFA_OPTIN] no code sent, two-factor is off email=${normalizedEmail} device=${normalizedDeviceId}`);
                    return res.status(200).json({
                        success: true,
                        message: "Two-factor authentication is off for this company",
                        otp_required: false,
                        data: { otp_required: false },
                    });
                }
                /* Two-factor IS on here, so the emailed code is required on every
                   sign-in and the 30-day device trust below stays refused - which
                   is what "Require MFA" has meant since 9 Sep. */
                const rememberDevice = false;
                console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);
"""

REPLACEMENTS = [
    ("/login token without a code", LOGIN_OLD, LOGIN_NEW),
    ("/send-otp no code when it is off", SENDOTP_OLD, SENDOTP_NEW),
]


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patched_text(src):
    """Apply every replacement to `src`; returns (text, ok, report lines)."""
    out, ok, lines = src, True, []
    for label, old, new in REPLACEMENTS:
        if new in out:
            lines.append("  [skip] %-36s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            lines.append("  [FAIL] %-36s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        lines.append("  [ ok ] %-36s" % label)
    return out, ok, lines


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    print("file :", FILE)
    print("md5  :", md5(FILE))

    if REQUIRED_HELPER not in src:
        sys.exit(
            "MISSING PREREQUISITE: mfaSkipAllowedForEmail() is not in this file.\n"
            "Apply patch_auth_mfa_required_signin.py first - without it there is no\n"
            "way to read the company's rule, and this patch would turn the code off\n"
            "for everybody with no way to turn it back on."
        )

    out, ok, lines = patched_text(src)
    print("\n".join(lines))
    if not ok:
        sys.exit(
            "ANCHORS DID NOT MATCH - nothing written. Sign-in has been hand-edited\n"
            "since this patch was written; re-read both blocks before trying again.\n"
            "Half of this patch is worse than none: /send-otp silent while /login\n"
            "still withholds the token would lock everybody out."
        )
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return

    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return

    bak = "%s.bak-mfa-optin-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Now: pm2 reload default-api")


if __name__ == "__main__":
    main()
