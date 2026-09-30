#!/usr/bin/env python3
"""Sign-up: one email, one account - fold the email (trim + lower-case) before the
duplicate check in /api/validator/account, /api/signup and /api/signup-on-trial, and
store the folded spelling. Idempotent; anchored; backs up as .bak-email-normalize-<stamp>.
Usage: patch_default_api_email_normalize.py <dist/controllers dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
def patch(name, edits):
    p = os.path.join(d, name); s = open(p).read()
    if "email-normalize" in s: print(name, "already patched"); return
    for old, new, n in edits:
        c = s.count(old); assert c == n, (name, old[:60], c)
        s = s.replace(old, new)
    shutil.copy2(p, p + ".bak-email-normalize-" + stamp); open(p, "w").write(s); print(name, "patched")
patch("ValidatorController.js", [
 ("""            const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            const userLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        { email }, // Check for the provided email
""", """            const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            // email-normalize: one person, one account - case-insensitive, trimmed
            const normalizedEmail = String(email !== null && email !== void 0 ? email : "").trim().toLowerCase();
            const userLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        { email: normalizedEmail }, // Check for the provided email
""", 1),
 ("_user.email === email ? authResponse_1.default.EMAIL_NOT_UNIQUE",
  'String(_user.email || "").trim().toLowerCase() === normalizedEmail ? authResponse_1.default.EMAIL_NOT_UNIQUE', 1),
])
patch("AuthController.js", [
 ("""? _a : "").trim();
            const existsLookup = {
""", """? _a : "").trim();
            // email-normalize: fold once so the duplicate check, the stored row and the credentials mail agree
            value.email = String(value.email || "").trim().toLowerCase();
            const existsLookup = {
""", 2),
])
