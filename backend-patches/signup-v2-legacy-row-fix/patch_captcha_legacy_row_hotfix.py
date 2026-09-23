#!/usr/bin/env python3
"""A standalone hotfix for the legacy captcha memo row, safe to run after
patch_default_api_signup_captcha_shared.py is already applied.

That patch's MARK ("signup-captcha-shared") is already stamped into every file
it touches, including the new middlewares/SignupCaptchaGuard.js it creates. Its
own idempotence check therefore reports "already patched" / "already present"
everywhere and writes nothing - so re-running it cannot deliver a correction
made to the SAME file after it first shipped. This is that correction, as its
own small anchored patch with its own marker, targeting the one function that
needed fixing.

THE BUG. A row written "1" is a legacy row from patch_default_api_signup_captcha_memo.py,
which stored a flag rather than a time. captchaMemoFirstSeen answered Date.now()
for those, reasoning that the row's own expiry bounded it. That reasoning is
wrong: the expiry bounds how long the ROW lives, not how long the LOOKUP WINDOW
counts it fresh. Freshness is `Date.now() - seen <= windowMs`, so answering
Date.now() makes the difference 0 on every read - perpetually fresh, against
every window, for the row's whole 60-minute life. The 300s bound on
/validator/account, the only thing holding the account-existence oracle shut,
was not enforced for those rows at all.

THE FIX. Legacy rows are now treated as unknown (return 0). A window that
cannot be measured must not be assumed to be open. The concession was only ever
for sign-ups in flight across the 19 Sep rollout; every such row expired within
60 minutes of it, so nothing is traded away now - and if one somehow appeared,
the caller re-verifies, is refused for a spent token, and the front-end mints a
fresh one.

Idempotent (own marker), anchored against the deployed bytes of
middlewares/SignupCaptchaGuard.js (7193 bytes, pulled 19 Sep 2026). Usage:
    <dist dir>            apply
    <dist dir> --check    report whether the anchor is present, write nothing
"""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "captcha-legacy-row-hotfix"
REL = "middlewares/SignupCaptchaGuard.js"

OLD = """/* When this token was FIRST verified with Cloudflare, or 0 if it was not.
   A row written "1" is a legacy row from patch_default_api_signup_captcha_memo.py:
   it was written under the old semantics and its own expiry already bounds it, so
   it is honoured rather than thrown out, which keeps sign-ups that are mid-flight
   across the deploy working. */
const captchaMemoFirstSeen = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            const raw = await r.get(key);
            if (raw === null || raw === undefined)
                return 0;
            if (raw === "1")
                return Date.now();
            const at = Number(raw);
            return Number.isFinite(at) && at > 0 ? at : 0;
        }
        catch (_a) { /* fall through to the local map */ }
    }"""

NEW = """/* When this token was FIRST verified with Cloudflare, or 0 if it was not, or if
   we cannot tell.

   captcha-legacy-row-hotfix: a row written "1" is a legacy row from
   patch_default_api_signup_captcha_memo.py, which stored a flag rather than a
   time. This function used to answer Date.now() for those, reasoning that the
   row's own expiry bounded it. That was wrong: the expiry bounds how long the
   ROW lives, not how long the LOOKUP WINDOW counts it fresh. Because freshness
   is `Date.now() - seen <= windowMs`, answering Date.now() made the difference
   0 on every read - perpetually fresh, against every window, for the row's
   whole 60-minute life. The 300s bound on /validator/account, the only thing
   holding the account-existence oracle shut, was not enforced for those rows.

   They are now treated as unknown. A window that cannot be measured must not
   be assumed to be open. The concession was only ever for sign-ups in flight
   across the 19 Sep rollout; every such row expired within 60 minutes of it,
   so nothing is traded away now - and if one somehow appeared, the caller
   re-verifies, is refused for a spent token, and the front-end mints a fresh
   one. A momentary re-press is the right price for keeping the oracle shut. */
const captchaMemoFirstSeen = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            const raw = await r.get(key);
            if (raw === null || raw === undefined)
                return 0;
            if (raw === "1")
                return 0;
            const at = Number(raw);
            return Number.isFinite(at) && at > 0 ? at : 0;
        }
        catch (_a) { /* fall through to the local map */ }
    }"""

p = os.path.join(d, REL)
if not os.path.exists(p):
    print("MISSING FILE: " + REL); sys.exit(1)
s = open(p).read()
if MARK in s:
    print("already patched: " + REL); sys.exit(0)
n = s.count(OLD)
if CHECK:
    print("   anchor: %s (%s, found %d)" % ("OK" if n == 1 else "NOT FOUND", REL, n))
    if n != 1:
        print("\nNOT SAFE TO APPLY. Re-cut the anchor from a fresh scp of the live file."); sys.exit(1)
    print("\nanchor present: safe to apply"); sys.exit(0)
assert n == 1, (REL, n)
shutil.copy2(p, p + ".bak-" + MARK + "-" + stamp)
open(p, "w").write(s.replace(OLD, NEW, 1))
print("patched: " + REL)
print("captcha legacy row hotfix: done")
