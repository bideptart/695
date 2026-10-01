#!/usr/bin/env python3
"""Sign up with Google, and with enterprise SSO, on the new backend (104.131.68.96).

/signup and /signup-on-trial demand a verified emailed code (validateSignupOtpVerification).
On the old host a proof of the SAME email from Google (header x-google-credential, a Google ID
token verified against our client id) or from our own SSO sign-up token (header x-sso-credential,
HMAC-signed with JWT_SECRET, purpose sso_signup, 30-minute expiry, minted by ssoMakeSignupToken
after an Auth0 login) stood in for the code. This host still mints the SSO token but has no
validator for it, and ignores the Google header - so both routes asked those people for a code.

Changes (controllers/AuthController.js):
  - ssoSignupTokenValid(token, email): the old host's validator, with the signature compared in
    constant time (crypto.timingSafeEqual) instead of `!==`.
  - both `const signupOtpBlock = yield validateSignupOtpVerification(req, value);` become: the
    code is only demanded when neither proof is valid FOR THE EMAIL BEING SIGNED UP.
Requires login-flow-104-131 (it installs googleSsoVerifiedForEmail). Anchored, idempotent.
Usage: <dist dir> [--check]   backup *.bak-signup-sso-proof-<stamp>"""
import sys, os, shutil, time
d = sys.argv[1]; CHECK = "--check" in sys.argv[2:]
TAG = "signup-sso-proof-104-131"; REL = "controllers/AuthController.js"
p = os.path.join(d, REL); s = open(p).read()
if TAG in s: print(f"  {REL}: already patched"); sys.exit(0)
if "login-flow-104-131" not in s or "async function googleSsoVerifiedForEmail(" not in s:
    print("NOT SAFE: login-flow-104-131 is not installed (googleSsoVerifiedForEmail missing) - apply it first"); sys.exit(1)
A1 = "    return `${data}.${signature}`;\n};\nclass AuthController extends BaseController_1.default {\n"
B1 = ("    return `${data}.${signature}`;\n};\n"
      "/* signup-sso-proof-104-131: the validator for the token above, as on the old host, with the\n"
      "   signature compared in constant time. Proves the caller came from our SSO login for THIS email. */\n"
      "const ssoSignupTokenValid = (token, email) => {\n"
      "    try {\n"
      "        const crypto = require(\"crypto\");\n"
      "        if (!token) return false;\n"
      "        const parts = String(token).split(\".\");\n"
      "        if (parts.length !== 3) return false;\n"
      "        const expected = Buffer.from(crypto.createHmac(\"sha256\", process.env.JWT_SECRET || \"\").update(parts[0] + \".\" + parts[1]).digest(\"base64url\"));\n"
      "        const given = Buffer.from(parts[2]);\n"
      "        if (!process.env.JWT_SECRET || expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;\n"
      "        const payload = JSON.parse(Buffer.from(parts[1], \"base64url\").toString(\"utf8\"));\n"
      "        if (!payload || payload.purpose !== \"sso_signup\") return false;\n"
      "        if (!payload.exp || Math.floor(Date.now() / 1000) > payload.exp) return false;\n"
      "        return String(payload.email || \"\").trim().toLowerCase() === String(email || \"\").trim().toLowerCase();\n"
      "    }\n"
      "    catch (e) {\n"
      "        return false;\n"
      "    }\n"
      "};\n"
      "class AuthController extends BaseController_1.default {\n")
A2 = "                const signupOtpBlock = yield validateSignupOtpVerification(req, value);\n"
B2 = ("                // signup-sso-proof-104-131: a Google or SSO proof of THIS email stands in for the code.\n"
      "                const _signupEmail = (value && value.email) || (req.body && req.body.email) || \"\";\n"
      "                const _ssoOtpOk = (yield googleSsoVerifiedForEmail((req.headers && req.headers[\"x-google-credential\"]) || \"\", _signupEmail)) || ssoSignupTokenValid((req.headers && req.headers[\"x-sso-credential\"]) || \"\", _signupEmail);\n"
      "                const signupOtpBlock = _ssoOtpOk ? null : yield validateSignupOtpVerification(req, value);\n")
n1, n2 = s.count(A1), s.count(A2)
if n1 != 1 or n2 != 2: print(f"NOT SAFE: anchors found {n1} (want 1) and {n2} (want 2)"); sys.exit(1)
if "const ssoSignupTokenValid" in s or "function ssoSignupTokenValid" in s: print("NOT SAFE: ssoSignupTokenValid already defined"); sys.exit(1)
if CHECK: print(f"  {REL}: login-flow present, anchors 1 and 2x found\n--check: nothing written"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S"); shutil.copy2(p, p + f".bak-signup-sso-proof-{stamp}")
open(p, "w").write(s.replace(A1, B1).replace(A2, B2)); print(f"  patched {REL} (backup .bak-signup-sso-proof-{stamp})")
