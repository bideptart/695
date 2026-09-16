#!/usr/bin/env python3
"""send-otp-signup: the Joi schema must allow captchaToken (the guard verifies it, then Joi refused
the extra key -> "captchaToken" is not allowed, blocking every sign-up once CAPTCHA_SIGNUP=on).
Idempotent, anchored. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "validators/AuthValidator.js"); s = open(p).read()
if "captcha-field-otp" in s: print("already patched"); sys.exit(0)
old = """exports.sendOtpSignupValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({"""
new = """exports.sendOtpSignupValidation = joi_1.default.object({
    captchaToken: joi_1.default.string().allow(null, "").optional(), // captcha-field-otp
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({"""
assert s.count(old) == 1, s.count(old)
shutil.copy2(p, p + ".bak-captcha-field-otp-" + stamp); open(p, "w").write(s.replace(old, new)); print("patched")
