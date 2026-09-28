"""Make a locked-and-applied greeting recording actually play for everyone.

WHY. Company > Greetings offers one switch per recording, "Give this to
everyone" (`apply`), and used to offer a second, "Lock it" (`locked`),
removed from the screen on 3 Sep 2026 at the customer's request - the flag
is still read and written, only its row is gone. The two together are meant
to mean, exactly as they already do for Company > Phone rules >
`display_number` in this same file:

    apply=true,  locked=true   the company's recording, for everyone,
                                whatever the person has set for themselves
    apply=true,  locked=false  the company's recording is a starting point;
                                a person who has set their own keeps it
    apply=false, locked=true   nothing is forced; a person's own is not
                                overruled, only their own control is hidden
    (neither set)              the person's own if they have one, else the
                                company's

`greeting_file_for` reads only `locked`, and treats it alone as "force the
company's file for everyone" - the first column above, without checking
`apply` at all. So a company whose only stored flag is `locked: true`
(legacy `override: false`, which companyRuleFlags.js's own comment reads as
"nothing copied, control disabled" - row three above) has every person's own
recording silently overridden by the company's, which is the opposite of
what that flag combination is supposed to mean.

WHAT IT DOES. Reads the SAME two flags the same way `_rule_flags` already
reads them for `display_number`, a few hundred lines above in this file -
one call to the existing helper, no new logic invented - and forces the
company's recording only when both `apply` and `locked` are true. Every
other combination is unchanged: the person's own recording wins when they
have one, the company's plays otherwise, and a call that reached no rule at
all behaves exactly as it does today.

This does not make "Give this to everyone" copy the recording onto anybody's
own Greetings tab - that is a separate, bigger piece (see
src/lib/company-apply-push.ts's own note on greetings in the website repo)
and is not touched here. This fixes what a live call actually plays.

Idempotent: a marker comment records that the fix is present, and a second
run stops before touching anything. The anchor must match exactly once or
the patch refuses to write.
"""

import io
import os
import py_compile
import shutil
import sys
import time

PATH = sys.argv[1]
MARKER = "# greeting_apply_lock: force the company recording only when apply AND locked"

with io.open(PATH, encoding="utf-8") as handle:
    text = handle.read()

if MARKER in text:
    print("already applied: %s" % PATH)
    raise SystemExit(0)

ANCHOR = '''def greeting_file_for(db_name, company_uuid, extension, slot):
    """Which recording plays for this slot: (filename, "person" | "company"),
    or (None, None). The person's own choice wins unless the company has
    locked the slot; the company's applies where the person has none."""
    company_block = _first_greeting_block(company_greetings(db_name), slot) if db_name else {}
    locked = company_block.get("locked") is True
    if extension and not locked:
        try:
            record = person_record(company_uuid, extension)
        except Exception:
            record = None
        greetings = _person_dict(record.get("greetings")) if isinstance(record, dict) else {}
        person_file = _greeting_block_file(_first_greeting_block(greetings, slot))
        if person_file:
            return person_file, "person"
    company_file = _greeting_block_file(company_block)
    if company_file:
        return company_file, "company"
    return None, None
'''

REPLACEMENT = '''def greeting_file_for(db_name, company_uuid, extension, slot):
    """Which recording plays for this slot: (filename, "person" | "company"),
    or (None, None). The person's own choice wins unless the company both
    applies AND locks the slot - the same two flags and the same
    `_rule_flags` reading `display_number` already uses above - which plays
    the company's for everyone. Locked alone, with apply not set, forces
    nothing: that combination means the person keeps what they have and
    only loses the ability to change it themselves, not the value itself.
    """
    ''' + MARKER + '''
    company_block = _first_greeting_block(company_greetings(db_name), slot) if db_name else {}
    apply_flag, locked_flag = _rule_flags(company_block)
    forced = apply_flag and locked_flag
    if extension and not forced:
        try:
            record = person_record(company_uuid, extension)
        except Exception:
            record = None
        greetings = _person_dict(record.get("greetings")) if isinstance(record, dict) else {}
        person_file = _greeting_block_file(_first_greeting_block(greetings, slot))
        if person_file:
            return person_file, "person"
    company_file = _greeting_block_file(company_block)
    if company_file:
        return company_file, "company"
    return None, None
'''

count = text.count(ANCHOR)
if count != 1:
    raise SystemExit("no single match for greeting_file_for (found %d) - nothing written" % count)

# _rule_flags must already exist above this function - it is display_number's
# own helper, reused rather than duplicated. Refuse rather than write a call
# to a function that is not there.
helper_at = text.find("def _rule_flags(")
anchor_at = text.index(ANCHOR)
if helper_at < 0 or helper_at >= anchor_at:
    raise SystemExit("_rule_flags is not defined above greeting_file_for - nothing written")

text = text.replace(ANCHOR, REPLACEMENT)

backup = "%s.bak-greeting-apply-lock-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S"))
shutil.copy2(PATH, backup)

with io.open(PATH, "w", encoding="utf-8") as handle:
    handle.write(text)

try:
    py_compile.compile(PATH, doraise=True)
except py_compile.PyCompileError as e:
    shutil.copy2(backup, PATH)
    raise SystemExit("patched file does not compile, original restored: %s" % e)

print("patched %s (backup %s)" % (PATH, os.path.basename(backup)))
