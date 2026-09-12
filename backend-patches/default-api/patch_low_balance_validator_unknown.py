#!/usr/bin/env python3
"""The low-balance endpoint refuses to be told who to email.

`POST /api/user/update-low-balance-settings` is guarded by

    Joi.object({ enabled, on_amount }).unknown(false)

`.unknown(false)` is an ACTIVE refusal, not the default silence: send one extra
key and the request is rejected outright. So a screen that adds "which address
should the alert go to" does not merely fail to save the address - it fails to
save the THRESHOLD alongside it, and the person sees their alert amount revert
with no explanation.

The controller behind it already stores whatever it is given:

    const low_balance_settings = { ...req.body, email_send: true };
    await User.update({ low_balance_settings }, { where: { uuid } });

`low_balance_settings` is a JSON column, so the recipient needs no migration and
no new column - only the validator's permission to arrive.

WHAT CHANGES
  `.unknown(false)` -> `.unknown(true)` on this one schema. `enabled` and
  `on_amount` keep their validation exactly as they are: still required, still a
  boolean, still a money-shaped string. The only difference is that a field this
  schema has not been taught is ignored instead of fatal.

WHY THAT IS THE RIGHT DEFAULT HERE
  This is the third time the same shape of bug has cost a whole save on this
  platform - queue media greetings, queue service levels, and now this. A
  validator's job on a settings blob is to protect the fields it knows about,
  not to decide that a field it has never heard of should take the rest of the
  form down with it.

  Narrow by design: only this schema is touched. Nothing else in the file
  changes, and every other `.unknown(false)` in it keeps refusing.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/default-api/dist/validators/UserValidator.js"
# The DEFINITION, not the `exports.a = exports.b = ... = void 0;` declaration
# line at the top of the file, which carries the same name. The first attempt
# anchored on the bare name, found two, and refused - which is the assertion
# doing its job rather than patching the wrong one.
ANCHOR = "exports.updateLowBalanceSettings = joi_1.default.object({"


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    if text.count(ANCHOR) != 1:
        print("REFUSING: expected exactly 1 %r, found %d" % (ANCHOR, text.count(ANCHOR)))
        return 1

    start = text.index(ANCHOR)
    # The schema ends at the first `}).unknown(` after the anchor. Bounded so a
    # later schema in the same file can never be caught by mistake.
    # This schema's own closing `})` - the first one at column 0 after the anchor.
    end = text.find("\n})", start)
    if end >= 0:
        end += 1  # point at the `}` itself
    if end == -1 or end - start > 2000:
        print("REFUSING: could not find this schema's own `}).unknown(` terminator")
        return 1

    """Two shapes reach production, and both refuse unknown keys.

    On one box the schema ends `}).unknown(false);` - an explicit refusal.
    On the other it ends plainly `});` - and a bare Joi.object() ALSO rejects
    unknown keys, because that is Joi's default. Same behaviour, written two
    ways, so the patch has to recognise both or it silently does nothing on one
    of the two machines.
    """
    tail_explicit = "}).unknown(false);"
    tail_bare = "});"

    if "}).unknown(true);" in text[start:end + 40]:
        print("ALREADY APPLIED: this schema already tolerates unknown keys.")
        return 0

    if text.startswith(tail_explicit, end):
        segment_end = end + len(tail_explicit)
        replaced = "}).unknown(true);"
        shape = "explicit .unknown(false)"
    elif text.startswith(tail_bare, end):
        segment_end = end + len(tail_bare)
        replaced = "}).unknown(true);"
        shape = "bare }); (Joi refuses unknown keys by default)"
    else:
        print("REFUSING: the schema ends in neither known shape")
        print("  saw: %r" % text[end:end + 40])
        return 1

    print("schema shape: %s" % shape)
    patched = text[:end] + replaced + text[segment_end:]

    # The fault, restated as assertions.
    if patched.count("}).unknown(true);") != text.count("}).unknown(true);") + 1:
        print("REFUSING: the tolerance was not added exactly once")
        return 1
    if abs(len(patched) - len(text)) > len(replaced):
        print("REFUSING: more changed than this one schema terminator")
        return 1
    for keep in ('"Enabled is required"', '"On amount must be a valid amount"'):
        if patched.count(keep) != text.count(keep):
            print("REFUSING: the validation this schema DOES do has changed (%s)" % keep)
            return 1

    out = "/root/mcm-patches-20260905/UserValidator.low-balance-unknown.js"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then reload default-api.")
        return 0

    backup = "%s.bak-lowbalunknown-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("NOW: pm2 reload default-api   (reload - it runs 2 cluster instances)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
