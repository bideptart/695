# `functions.lua` — one credential redacted in this copy (AUDIT D-A5)

**This file is a copy of the live FreeSWITCH script on 104.194.8.181. It is not
what the switch is running.** One value in it was a real credential, so this
copy no longer carries it.

| | |
|---|---|
| Line | 454, inside `function curl(cmd)` |
| What it was | an `Authorization: Bearer` header — base64 of a `user:password` pair for the media/API endpoint |
| What is there now | `REDACTED_ROTATE_ON_181_BEARR`, **exactly the same number of bytes** |
| md5 of this file as read off 181 | `58ffc09a387a8c1fc3598f475550c093` |
| md5 of this file as committed, redacted | `e919a37761fbc82494bd677635c0560d` |
| Bytes different between the two | that token only — one line, same length, line endings untouched (CRLF, 604 of them, before and after) |

Anything that needs the file as 181 has it must use the **first** md5. Nothing
in this repository pins either value today; this row exists so that if
something starts to, it pins the right one deliberately.

## Redaction is not rotation

**The switch on 181 is still sending the original credential.** Removing it
from a git branch does not change that, and anybody who has ever had a copy of
this branch has the value. The fix is the owner's: rotate the credential on
104.194.8.181 and on whatever accepts it, then update the live `functions.lua`.
That request is on the owner-decisions list in
`docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`.

`.github/secret-scan-allowlist.txt` still names this file and still says OPEN,
pointing at the redacted line, because the underlying problem is open until the
rotation happens. The allowlist entry is not a dismissal.

## Do not "fix" this by copying the live file back

Re-copying `functions.lua` off 181 would re-commit the credential. If the file
has to be refreshed, redact line 454 again in the same commit.
