#!/usr/bin/env python3
"""Sign-in on the new backend (104.131.68.96): no more lockouts, Google sign-in, and the two
guards on /update-user-setting. Marker: login-flow-104-131.

1. validators/AuthValidator.js - the website sends `device_token` to /send-otp (from a browser
   the old host trusted) and `remember_device` to /verify-otp (when "remember this device" is
   ticked). This host's schemas are strict and did not list either, so those people got
   '"device_token" is not allowed' / '"remember_device" is not allowed' and could not sign in.
   Both are now ACCEPTED; this host's trusted-device logic does not read them, so a stored
   token simply means one more emailed code. (Restoring server-issued rotating device secrets,
   MCM_TRUST_SECRET_V1, is separate work: it replaces this host's weaker device_id scheme.)
2. controllers/AuthController.js - Google sign-in (POST /api/auth/google), copied byte for byte
   from the old host's googleLogin (22 Sep read) with its module-level Google client. Every
   helper it calls already exists here. google-auth-library is loaded from node_modules when
   installed, else from the pinned vendored copy default-api/vendor/google-auth-library
   (11.0.2, the lockfile's version) so the existing node_modules is never rewritten.
3. routers/authRoute.js - /auth/google (RateLimit in front, as on the old host), and
   CompanyPolicyLock + VoicemailPinPolicy back in front of /update-user-setting (both
   middlewares already exist on this host; the route had dropped them).

Usage: <dist dir> <files dir> [--check]. md5-guarded, all-or-nothing, backups *.bak-login-flow-<stamp>."""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "login-flow-104-131"; stamp = time.strftime("%Y%m%d-%H%M%S")
md5 = lambda b: hashlib.md5(b).hexdigest()
method = open(os.path.join(F, "googleLogin.method.js")).read()
module_old = open(os.path.join(F, "google.module.old.js")).read()
REQ_OLD = 'const { OAuth2Client: GoogleOAuth2Client } = require("google-auth-library");'
assert module_old.count(REQ_OLD) == 1, "module block shape"
module = ("/* login-flow-104-131: Google sign-in, as on the old host. The library is loaded from\n"
          "   node_modules when installed there, else from the pinned vendored copy. */\n"
          "const GoogleOAuth2Client = (() => { try { return require(\"google-auth-library\").OAuth2Client; } catch (e) { return require(\"../../vendor/google-auth-library/node_modules/google-auth-library\").OAuth2Client; } })();\n"
          + module_old.replace(REQ_OLD + "\n", ""))
EDITS = {
 "validators/AuthValidator.js": ("8f26ee8ebec40146fa4dfd788b0c03bd", [
  ("""       get an OTP. Read by the trusted-device check in sendOtp. */
    remember_device: joi_1.default.boolean().optional(),
});""",
   """       get an OTP. Read by the trusted-device check in sendOtp. */
    remember_device: joi_1.default.boolean().optional(),
    /* login-flow-104-131: a browser the old host trusted sends the secret it was issued.
       Accepted so that person can sign in; this host does not read it, so they get a code. */
    device_token: joi_1.default.string().max(200).allow(null, "").optional(),
});"""),
  ("""        "any.required": "otp is required",
    }),
    device_id: joi_1.default.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    version: joi_1.default.string().trim().allow(null, "").optional().messages({""",
   """        "any.required": "otp is required",
    }),
    device_id: joi_1.default.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    /* login-flow-104-131: sent when "remember this device" is ticked. Accepted so the
       code is not refused; trust on this host is decided at /send-otp. */
    remember_device: joi_1.default.boolean().optional(),
    version: joi_1.default.string().trim().allow(null, "").optional().messages({"""),
 ]),
 "controllers/AuthController.js": ("1fad63e29c9ec6082d6680c4c227a625", [
  ('const AUTH_SECURITY_SERVICE = "mycountrymobile-api";\n', 'const AUTH_SECURITY_SERVICE = "mycountrymobile-api";\n' + module),
  ('        this.purchaseDid = this.purchaseDid.bind(this);\n', '        this.purchaseDid = this.purchaseDid.bind(this);\n        this.googleLogin = this.googleLogin.bind(this); // login-flow-104-131\n'),
  ('    purchaseDid(req, res) {\n', method + '    purchaseDid(req, res) {\n'),
 ]),
 "routers/authRoute.js": ("a3933a08461bf0d319cc2f9477b4ab61", [
  ('const RateLimit_1 = require("../middlewares/RateLimit");\n',
   'const RateLimit_1 = require("../middlewares/RateLimit");\n'
   'const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock"); // login-flow-104-131\n'
   'const VoicemailPinPolicy_1 = require("../middlewares/VoicemailPinPolicy"); // login-flow-104-131\n'),
  # The handlers are destructured from an INSTANCE (`= new AuthController_1.default()`); the module
  # exports the class, so AuthController_1.default.googleLogin would be undefined. As on the old host,
  # googleLogin joins the destructured names and the route uses it.
  ('const { ssoStart, ssoCallback,', 'const { googleLogin /* login-flow-104-131 */, ssoStart, ssoCallback,'),
  ('authRoute.post("/purchase-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchaseDid));\n',
   'authRoute.post("/purchase-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchaseDid));\n'
   '/* login-flow-104-131: Google sign-in, rate limited as on the old host. */\n'
   'authRoute.post("/auth/google", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(googleLogin));\n'),
  ('authRoute.post("/update-user-setting", (0, validator_1.validate)(AuthValidator_1.updateUserSettingValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(updateUserSetting));\n',
   '/* login-flow-104-131: the company-policy lock and the voicemail-PIN policy guard this route again, as on the old host. */\n'
   'authRoute.post("/update-user-setting", (0, validator_1.validate)(AuthValidator_1.updateUserSettingValidation), AuthMiddleware_1.default, CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(updateUserSetting));\n'),
 ]),
}
problems, writes = [], []
for rel, (want, edits) in EDITS.items():
    b = open(os.path.join(d, rel), "rb").read(); s = b.decode()
    if TAG in s: print(f"  {rel}: already patched"); continue
    if md5(b) != want: problems.append(f"{rel}: md5 {md5(b)} is not the measured {want}"); continue
    for i, (a, n) in enumerate(edits, 1):
        c = s.count(a)
        if c != 1: problems.append(f"{rel}: anchor {i} found {c} times"); break
        s = s.replace(a, n)
    else:
        writes.append((rel, s)); print(f"  {rel}: md5 matches, {len(edits)} anchor(s) found once")
if problems: print("\nNOT SAFE - nothing written:"); [print("  - " + x) for x in problems]; sys.exit(1)
if CHECK: print("\n--check: nothing written"); sys.exit(0)
for rel, s in writes:
    p = os.path.join(d, rel); shutil.copy2(p, p + f".bak-login-flow-{stamp}"); open(p, "w").write(s); print(f"  wrote {rel}")
print(f"\nlogin flow: done. Backups *.bak-login-flow-{stamp}")
