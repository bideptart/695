"""Sheet row 12 (profile photo): stop /api/user/update clearing the photo of
every person it touches for an unrelated reason.

WHAT IS WRONG TODAY
-------------------
In the live compiled handler on 104.194.8.181,
`/var/www/prod/default-api/dist/controllers/UserController.js`, the `update`
method builds its write object field by field. Every field is guarded — it is
written only when the request carried it:

    if (settings)        obj["settings"] = settings;
    if (caller_id)       obj["caller_id"] = caller_id;
    if (greetings)       obj["greetings"] = greetings;
    if (call_forwarding) obj["call_forwarding"] = ...;

One is not:

    obj["profile"] = profile !== null && profile !== void 0 ? profile : null;

No `if`. So any request to this endpoint that does not carry `profile` writes
NULL over the column, and that person's photo is gone. Not the photo screen —
any screen. `/api/user/update` is the only write path the product has for a
person record, so attaching a voicemail greeting, applying a company holiday and
a bulk settings run all pass through here, and all three omit `profile`.

WHAT THIS CHANGES
-----------------
One line becomes two: the same assignment, guarded the way its four neighbours
already are.

    if (profile !== undefined)
        obj["profile"] = profile !== null && profile !== void 0 ? profile : null;

`!== undefined`, not a truthiness test, and this is the whole point of the
patch. A request carrying `profile: ""` is a person who pressed "Remove photo"
on the Basic info screen (src/pages/settings/basic-info/profile-update-payload.ts
sends exactly that), and it must still clear the column. Only the ABSENCE of the
key changes meaning: from "clear it" to "leave it alone".

Nothing else in the handler is touched. No column is added, no migration runs,
and no customer's stored value is read or rewritten by this patch.

BLAST RADIUS
------------
Requests that carry `profile` behave exactly as they do now — the guard is true
and the same assignment runs. Requests that omit it stop destroying data. There
is no request for which this patch makes the handler write something it did not
write before.

COMPANION CHANGE, ALREADY ON THE BRANCH
---------------------------------------
The website side is fixed independently and does not depend on this patch:
src/lib/person-record-echo.ts puts the field back into the three payloads that
omitted it (voicemail-greeting.ts, bulk-user-settings.ts,
company-holiday-apply.tsx), with 22 assertions in tests/person-record-echo-test.cjs.
Either half alone stops the loss for those three screens; this half also covers
callers that are not the website — the mobile app, Zapier, anything future.

USAGE
-----
    cd /var/www/prod/default-api
    python3 patch_user_update_preserve_profile.py            # --check is the DEFAULT
    python3 patch_user_update_preserve_profile.py --apply    # writes, after a backup
    python3 patch_user_update_preserve_profile.py --rollback # restores this patch's backup

--check is the default deliberately (board P0-21): running this script with no
arguments must never change a live file.

Idempotent: a second --apply reports "already applied" and writes nothing.
`node --check` is run on the patched bytes BEFORE they replace the live file, so
a syntax error can never reach the running process.
"""
import hashlib
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")

APPLY = "--apply" in sys.argv
ROLLBACK = "--rollback" in sys.argv
CHECK = not APPLY and not ROLLBACK  # the default, whatever else was typed

TARGET = ROOT / "dist/controllers/UserController.js"
BACKUP_SUFFIX = ".bak-preserve-profile-20260920"

# The exact live bytes, read from 104.194.8.181 on 2026-09-20.
# File md5 at that moment: b346ec0601c72e79bf94fdd17a98aa4d
EXPECTED_MD5 = "b346ec0601c72e79bf94fdd17a98aa4d"

OLD = '            obj["profile"] = profile !== null && profile !== void 0 ? profile : null;\n'
NEW = (
    "            /* Guarded like its neighbours: a request that does not carry\n"
    "               `profile` must leave the photo alone. An empty string is still\n"
    '               a clear — that is "Remove photo" — only absence changed meaning. */\n'
    "            if (profile !== undefined)\n"
    '                obj["profile"] = profile !== null && profile !== void 0 ? profile : null;\n'
)

# The marker that makes a second run a no-op. Present only after this patch.
MARKER = "if (profile !== undefined)\n"


def md5_of(path: Path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def node_check(text: str, label: str) -> None:
    """Refuse to write bytes node cannot parse. Checked BEFORE the live file moves."""
    # The .js extension is load-bearing: `node --check` refuses to parse a file
    # whose extension it does not recognise, and that refusal is indistinguishable
    # from a syntax error at the exit code. Without it the patch can never apply.
    scratch = TARGET.parent / f".{TARGET.stem}.candidate-{os.getpid()}-{int(time.time())}.js"
    scratch.write_text(text, encoding="utf-8")
    try:
        result = subprocess.run(
            ["node", "--check", str(scratch)], capture_output=True, text=True
        )
        if result.returncode != 0:
            raise SystemExit(
                f"node --check FAILED on {label}; the live file has not been touched.\n"
                f"{result.stderr.strip()}"
            )
        print(f"node --check passed on {label}")
    finally:
        scratch.unlink(missing_ok=True)


def backup_path() -> Path:
    return TARGET.with_name(TARGET.name + BACKUP_SUFFIX)


def do_rollback() -> None:
    backup = backup_path()
    if not backup.exists():
        raise SystemExit(f"No backup at {backup}; nothing this patch made can be undone.")

    restored = backup.read_text(encoding="utf-8")
    node_check(restored, "the backup being restored")

    if MARKER in restored:
        raise SystemExit(
            f"{backup} already contains the patch marker. That is not a pre-patch "
            "backup and restoring it would undo nothing. Refusing."
        )

    shutil.copy2(backup, TARGET)
    after = TARGET.read_text(encoding="utf-8")

    # The rollback proves its own undo, rather than reporting success from an exit code.
    if MARKER in after:
        raise SystemExit("ROLLBACK FAILED: the marker is still present after restoring.")
    if OLD not in after:
        raise SystemExit("ROLLBACK FAILED: the original line is not back in the file.")
    print(f"rolled back: {TARGET} restored from {backup}")
    print(f"  marker gone: yes    original line present: yes    md5 now {md5_of(TARGET)}")
    print("  RESTART REQUIRED: pm2 restart default-api")


def main() -> None:
    if not TARGET.exists():
        raise SystemExit(f"{TARGET} does not exist. Run this from /var/www/prod/default-api.")

    if ROLLBACK:
        do_rollback()
        return

    src = TARGET.read_text(encoding="utf-8")
    live_md5 = md5_of(TARGET)

    if MARKER in src:
        print(f"{TARGET}: already applied (marker present, md5 {live_md5})")
        return

    if src.count(OLD) != 1:
        raise SystemExit(
            f"{TARGET}: the anchor line matched {src.count(OLD)} times, expected exactly 1. "
            "The live file is not what this patch was written against. Stopping."
        )

    if live_md5 != EXPECTED_MD5:
        print(
            f"NOTE: {TARGET} md5 is {live_md5}, not the {EXPECTED_MD5} this patch was\n"
            "      written against. The anchor line is still unique, so the edit is safe,\n"
            "      but say so in the release log: the file has moved since 20 Sep."
        )

    patched = src.replace(OLD, NEW)

    if CHECK:
        print(f"{TARGET}: WOULD apply (md5 {live_md5}). Nothing has been changed.")
        print("  --- replacing ---")
        print("  " + OLD.rstrip())
        print("  --- with ---")
        for line in NEW.rstrip().split("\n"):
            print("  " + line)
        node_check(patched, "the patched bytes (dry run)")
        print("Run again with --apply to write it.")
        return

    node_check(patched, "the patched bytes")

    backup = backup_path()
    if backup.exists():
        raise SystemExit(
            f"{backup} already exists. Move it aside first — overwriting it would "
            "destroy the only copy of the pre-patch file."
        )

    # Backup and write in the same operation: the file is never edited without a copy.
    shutil.copy2(TARGET, backup)
    TARGET.write_text(patched, encoding="utf-8")

    after = TARGET.read_text(encoding="utf-8")
    if MARKER not in after:
        raise SystemExit("APPLY FAILED: the marker is not present after writing.")

    print(f"{TARGET}: applied")
    print(f"  backup   {backup} (md5 {md5_of(backup)})")
    print(f"  md5 now  {md5_of(TARGET)}")
    print("  RESTART REQUIRED: pm2 restart default-api")
    print("  Then prove it is the running code, not just the file on disk:")
    print("    ls --time-style=full-iso -l dist/controllers/UserController.js")
    print("    pm2 describe default-api | grep uptime      # the process must be NEWER")


if __name__ == "__main__":
    main()
