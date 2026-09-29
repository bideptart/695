#!/usr/bin/env python3
"""Sign-up validations on the new backend, in order, with no external dependency on the path.

  middlewares/SignupIdentityValidationGuard.js  REPLACED: local phone check (libphonenumber format +
                                                type, our-own-DID); Telnyx line-type lookup only when
                                                SIGNUP_PHONE_LOOKUP=on, and never a 503 on its outage
  middlewares/SignupPlanGuard.js                NEW: plan open to a new account (active, shown, public
                                                line, self-serve)
  routers/authRoute.js     /signup, /signup-on-trial: captcha > attempts > phone > PLAN > handler
  routers/validatorRoute.js /account: rate limit > captcha(partial) > phone(if sent) > PLAN(if named) > handler
md5-guarded, all-or-nothing, idempotent. Usage: <dist dir> <files dir> [--check]"""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "signup-phone-check-104-131"; md5 = lambda b: hashlib.md5(b).hexdigest()
WHOLE = {"middlewares/SignupIdentityValidationGuard.js": "8e0bf043a27a6ead551158d9f215da1d", "middlewares/SignupPlanGuard.js": None}
EDITS = {
 "routers/authRoute.js": ("f9ed2b8e65c9e4b45d1d4535f47be923", [
  ('const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");\n',
   'const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");\n'
   'const SignupPlanGuard_1 = require("../middlewares/SignupPlanGuard"); // signup-phone-check-104-131\n'),
  ('authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signup));',
   'authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, SignupPlanGuard_1.signupPlanGuard /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(signup));'),
  ('authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signupOnTrial));',
   'authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, SignupPlanGuard_1.signupPlanGuard /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(signupOnTrial));'),
 ]),
 "routers/validatorRoute.js": ("53501bc05452aa424bfe41029a73f73e", [
  ('SignupIdentityValidationGuard_1.signupIdentityValidationGuardOptional /* signup-lead-gate */, (0, responseHelper_1.catchErrors)(account));',
   'SignupIdentityValidationGuard_1.signupIdentityValidationGuardOptional /* signup-lead-gate */, require("../middlewares/SignupPlanGuard").signupPlanGuardOptional /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(account));'),
 ]),
}
problems, writes = [], []
for rel, want in WHOLE.items():
    new = open(os.path.join(F, rel), "rb").read(); p = os.path.join(d, rel)
    cur = open(p, "rb").read() if os.path.exists(p) else None
    if cur == new: print(f"  {rel}: already installed"); continue
    if want is None and cur is not None: problems.append(f"{rel}: exists and is not ours"); continue
    if want is not None and (cur is None or md5(cur) != want): problems.append(f"{rel}: md5 {md5(cur) if cur else 'absent'} is not the measured {want}"); continue
    writes.append((rel, new)); print(f"  {rel}: {'absent, will be installed' if cur is None else 'md5 matches, will be replaced'}")
for rel, (want, edits) in EDITS.items():
    b = open(os.path.join(d, rel), "rb").read(); s = b.decode()
    if TAG in s: print(f"  {rel}: already patched"); continue
    if md5(b) != want: problems.append(f"{rel}: md5 {md5(b)} is not the measured {want}"); continue
    for i, (a, n) in enumerate(edits, 1):
        if s.count(a) != 1: problems.append(f"{rel}: anchor {i} found {s.count(a)} times"); break
        s = s.replace(a, n)
    else: writes.append((rel, s.encode())); print(f"  {rel}: md5 matches, {len(edits)} anchor(s) found once")
if problems: print("\nNOT SAFE - nothing written:"); [print("  - " + x) for x in problems]; sys.exit(1)
if CHECK: print("\n--check: nothing written"); sys.exit(0)
if not writes: print("\nsignup validations: already installed - nothing written"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
for rel, data in writes:
    p = os.path.join(d, rel)
    if os.path.exists(p): shutil.copy2(p, p + f".bak-signup-validations-{stamp}")
    open(p, "wb").write(data); print(f"  wrote {rel}")
print(f"\nsignup validations: done. Backups *.bak-signup-validations-{stamp}; new file on rollback: middlewares/SignupPlanGuard.js")
