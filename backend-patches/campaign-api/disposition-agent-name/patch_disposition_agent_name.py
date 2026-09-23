#!/usr/bin/env python3
"""CC-13: keep WHO chose a wrap-up code, at the one place that writes it.

The defect
----------
`call_notes_with_disposition.disposition` is cast through `AgentDispositionSchema`,
which declares `fullName` and `user_uuid`. Every client sends `name` and `uuid`.
Mongoose removes both on the way in, so only the extension survives and a
supervisor reading back who labelled a call gets a number, not a person.

Why the fix is here and not in the browser or the schema
--------------------------------------------------------
* **Not the browser.** The live Joi validator in front of this route,
  `notesDispositionSaveValidation`, declares the disposition object with
  `name` and `uuid` **required** and rejects unknown keys. A browser changed to
  send `fullName`/`user_uuid` gets a 422 and every wrap-up save on the platform
  stops. (Proved on 181 against the running joi 17.13.4, with two controls.)
  A frontend release is also not free: `main` is 13 commits ahead of what is
  serving, so it would carry the owner's sign-up rewrite with it.
* **Not the schema.** Renaming `fullName` -> `name` would rename a stored field
  and orphan anything already written under the old name, and it would break the
  live reader in `CallScriptRepository.aggregateScriptAnswers`, which reads
  `row.disposition?.fullName` today.
* **Here.** `callNoteDispositionSave` is the *only* writer of that field in the
  whole platform (searched across `/var/www/prod/*/dist`, with a control).
  Mapping wire names to storage names here fixes every client at once — the
  browser and the separate mobile app — renames nothing, and is a no-op for a
  payload that already uses the schema's names.

What it does NOT touch
----------------------
`campaign_number.disposition`, written further down the same method, is an
untyped `Object` whose readers expect `name`. It is left byte-for-byte alone.

Anchored on the RUNNING bundle on 104.194.8.181 ("181"), not on a source tree:
the campaign-api checkout on 215 is behind production (board P0-16) and carries
another builder's in-flight dialler work.

Idempotent: the marker is checked first, the anchor is asserted to occur EXACTLY
once, and a second run prints ALREADY APPLIED and leaves the md5 unchanged.

--check is the DEFAULT and writes nothing. Writing requires --apply.
(Board P0-21: two scripts in this repository had opposite defaults and a live
call-path deploy happened when a dry run was intended.)

    python3 patch_disposition_agent_name.py /path/to/index.js
    python3 patch_disposition_agent_name.py --apply /var/www/prod/campaign-api/dist/src/index.js
"""
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time

DEFAULT_TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

MARK = "mcm:disposition-agent-name:v1"

# The compiled bundle this patch was written against, read from 181 on 20 Sep 2026.
# A different md5 is reported, not refused: another builder's patch may have landed
# first. The anchor below is what actually decides whether it is safe.
KNOWN_MD5 = "b3638aed96c30ddef3a8bd8ba9a29397"

# --- the anchor ---------------------------------------------------------------
# These bytes live INSIDE the eval("...") string literal that carries
# ./src/repositories/CallNotesWithDispositionRepository.ts, so the newlines are
# the two characters backslash-n, not real newlines.
ANCHOR = (
    "let notesDispositionUpdate = {\\n"
    "                company_uuid: userData.company_uuid,\\n"
    "                disposition: requestData.disposition,\\n"
)

# A string that must NOT be in the bundle, so a zero from these searches means
# something.
CONTROL_ABSENT = "zzz-not-a-real-anchor-cc13"

# Strings that must still be present AFTER patching: the untouched campaign_number
# write, and the route this handler hangs off. If either vanished, the patch did
# something it was not asked to do.
CONTROL_PRESENT = [
    "campaignSavePayload.disposition = requestData?.disposition || null;",
    "notes-disposition/save",
]

# --- the replacement ----------------------------------------------------------
# Written as plain JavaScript and escaped before insertion. A raw newline here
# would end the eval string literal and break the bundle.
NEW_CODE_PLAIN = (
    "/* mcm:disposition-agent-name:v1 - CC-13: who chose the wrap-up code.\n"
    "\n"
    "               `disposition` is cast through AgentDispositionSchema, which\n"
    "               declares `fullName` and `user_uuid`. Every client sends `name`\n"
    "               and `uuid`, so mongoose dropped both on the way in and only the\n"
    "               extension was stored: a supervisor reading back who labelled a\n"
    "               call saw a number, not a person, and for a reassigned extension\n"
    "               not reliably even that.\n"
    "\n"
    "               Mapped here, at the single writer, so every client is fixed at\n"
    "               once. Nothing is renamed, so nothing already stored is orphaned.\n"
    "               The wire contract is unchanged: the Joi schema in front of this\n"
    "               route requires `name` and `uuid` and rejects unknown keys, so\n"
    "               asking clients for the schema's names would 422 every save.\n"
    "\n"
    "               Order of preference: what the payload already calls by the\n"
    "               schema's names, then what it calls by the wire's names, then the\n"
    "               authenticated caller from the gateway headers - which a client\n"
    "               cannot get wrong or leave out. A payload that already uses\n"
    "               fullName/user_uuid passes through untouched.\n"
    "\n"
    "               `campaign_number.disposition` further down is deliberately NOT\n"
    "               touched: it is an untyped Object whose readers expect `name`. */\n"
    "            const textOf = (value) => (typeof value === \"string\" ? value.trim() : \"\");\n"
    "            const callerFullName = [textOf(userData?.first_name), textOf(userData?.last_name)]\n"
    "                .filter(Boolean)\n"
    "                .join(\" \")\n"
    "                .trim() || textOf(userData?.username) || textOf(userData?.email);\n"
    "            const namedDisposition = (() => {\n"
    "                const given = requestData?.disposition;\n"
    "                if (!given || typeof given !== \"object\" || Array.isArray(given))\n"
    "                    return given;\n"
    "                const out = { ...given };\n"
    "                const agentName = textOf(out.fullName) || textOf(given.name) || callerFullName;\n"
    "                const agentUuid = textOf(out.user_uuid) || textOf(given.uuid) || textOf(userData?.user_uuid);\n"
    "                if (agentName)\n"
    "                    out.fullName = agentName;\n"
    "                if (agentUuid)\n"
    "                    out.user_uuid = agentUuid;\n"
    "                return out;\n"
    "            })();\n"
    "            let notesDispositionUpdate = {\n"
    "                company_uuid: userData.company_uuid,\n"
    "                disposition: namedDisposition,\n"
)
REPLACEMENT = json.dumps(NEW_CODE_PLAIN)[1:-1]


def node_check(source_text):
    """node --check the patched bytes before anything is written to the live path."""
    fd, path = tempfile.mkstemp(suffix=".js")
    try:
        with io.open(fd, "w", encoding="utf-8") as fh:
            fh.write(source_text)
        proc = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return proc.returncode == 0, (proc.stderr or proc.stdout).strip()
    finally:
        os.unlink(path)


def main(argv):
    apply_it = "--apply" in argv
    args = [a for a in argv if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET

    if not os.path.exists(target):
        print("TARGET MISSING: %s" % target)
        return 2

    original = io.open(target, encoding="utf-8").read()
    before_md5 = hashlib.md5(original.encode("utf-8")).hexdigest()
    print("target      : %s" % target)
    print("md5 before  : %s%s" % (
        before_md5,
        "" if before_md5 == KNOWN_MD5 else "  (not the bundle this was written against - the anchor decides)",
    ))

    # --- idempotence: the marker is checked before anything else ---
    if MARK in original:
        print("ALREADY APPLIED (marker %r present); md5 unchanged: %s" % (MARK, before_md5))
        return 0

    # --- anchor and controls ---
    problems = []
    n_anchor = original.count(ANCHOR)
    if n_anchor != 1:
        problems.append("anchor: expected exactly 1 occurrence, found %d" % n_anchor)
    if CONTROL_ABSENT in original:
        problems.append("the absent-control string is present, so a zero proves nothing")
    for needle in CONTROL_PRESENT:
        if original.count(needle) < 1:
            problems.append("control %r is missing from the bundle BEFORE patching" % needle)
    if "namedDisposition" in original:
        problems.append("`namedDisposition` already exists in the bundle without the marker")

    print("control     : an invented anchor occurs %d times (must be 0)" % original.count(CONTROL_ABSENT))
    print("control     : campaign_number write present %d time(s) (must be >= 1)"
          % original.count(CONTROL_PRESENT[0]))

    if problems:
        print("REFUSED - nothing written:")
        for p in problems:
            print("  - %s" % p)
        return 2

    print("anchor      : present exactly once")

    patched = original.replace(ANCHOR, REPLACEMENT, 1)
    after_md5 = hashlib.md5(patched.encode("utf-8")).hexdigest()

    okay, err = node_check(patched)
    print("node --check: %s" % ("PASS" if okay else "FAIL - " + err))
    if not okay:
        print("REFUSED - nothing written: the patched bundle does not parse")
        return 2

    if MARK not in patched:
        print("REFUSED - nothing written: the marker is not in the patched text")
        return 2
    if "disposition: requestData.disposition,\\n" in patched:
        print("REFUSED - nothing written: the old field assignment survived the replace")
        return 2
    for needle in CONTROL_PRESENT:
        if patched.count(needle) != original.count(needle):
            print("REFUSED - nothing written: control %r changed count" % needle)
            return 2

    if not apply_it:
        print("md5 after   : %s (predicted)" % after_md5)
        print("CHECK ONLY - nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-dispositionagentname-%s" % (target, stamp)
    # Backup and rewrite in the same operation: no window where only one exists.
    io.open(backup, "w", encoding="utf-8").write(original)
    io.open(target, "w", encoding="utf-8").write(patched)
    written_md5 = hashlib.md5(io.open(target, encoding="utf-8").read().encode("utf-8")).hexdigest()
    print("APPLIED")
    print("backup      : %s" % backup)
    print("md5 after   : %s%s" % (
        written_md5, "" if written_md5 == after_md5 else "  MISMATCH against prediction"))
    return 0 if written_md5 == after_md5 else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
