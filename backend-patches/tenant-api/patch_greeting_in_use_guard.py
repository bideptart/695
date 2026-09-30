#!/usr/bin/env python3
"""Refuse to silently delete a recording a phone menu is still playing.

-------------------------------------------------------------------------------
WHAT IS WRONG

`IvrFilesRepository.deleteGreeting` asks ONE question -- is this yours -- and
then destroys the row. It runs no query against `ivrs`, `queues`, company
settings or anybody's settings. The website deletes the row, deletes the audio,
and reports success. So the question an admin is actually asking when they click
Delete ("is anything using this?") is asked by neither end.

It has already happened. Scanning every tenant on 181 on 20 Sep 2026 for IVR
options of type GREETING or PROMPT and joining them to that tenant's own
library: 16 references across 13 tenants, and ONE ALREADY DANGLING. IVR "akash"
in `mcm_1787814329776` sends key 1 to `f873dd6c-...mp3`, which is not among that
tenant's 31 library rows. A caller who presses 1 hears nothing, and nothing in
the product says so to anybody.

-------------------------------------------------------------------------------
WHY THIS SERVICE AND NOT default-api

The first anchor for this work pointed at `default-api`'s `greetingDelete`.
Reading that handler ruled it out, and the reasoning is kept because it is the
reason this file exists:

  - `default-api` does not hold the data. IVRs live in the TENANT database;
    `default-api` proxies (`api.ts:261` routes `ivr/listing` to `ivr.ivrList`).
  - `default-api` does not know the filename before the delete. It reads
    `filename` out of the RESPONSE, after the row is already destroyed. The
    request body carries only `{ uuid }`.
  - So a guard there is three sequential network calls with a RACE between the
    check and the delete -- an IVR can be pointed at the recording in between --
    and it guards only the website.

Here, the row is already being fetched for the ownership check, `ivrs` is a
table in the SAME database, and every caller goes through it.

-------------------------------------------------------------------------------
HOW IT IS INSERTED, WITHOUT HAVING READ THE FUNCTION BODY

The anchor is the assignment line, asserted to appear EXACTLY ONCE:

    IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {

The guard is prepended as the first statement INSIDE that body. The original
body is not read, not reformatted and not moved -- it simply follows. That is
deliberate: this patch was written without the body in hand, and a technique
that needs it would have meant guessing at it.

-------------------------------------------------------------------------------
THE DEPENDENCY IS DISCOVERED FROM THE TARGET, NOT GUESSED

The guard has to turn `{ uuid }` into a FILE NAME, because filenames are what
consumers store. Lane B's warning, earned the hard way: "nothing anywhere holds
the library row's uuid. Matching on uuid would return zero findings for every
greeting on the platform and look like a clean bill of health."

So the guard needs this repository's own greetings model, and this patch does
NOT assume its name. It reads the target file's own `require("../models/...")`
lines, requires EXACTLY ONE that looks like a greetings/IVR-files model, and
bakes that name in. If it finds none, or more than one, it REFUSES and prints
what it saw. A patch that guesses a model name installs a guard that always
answers "nothing is using this", which is worse than no guard at all.

The connection idiom is not guessed either. It is transcribed from a LIVE
tenant-api dist file in this repository,
`backend-patches/tenant-api/running/CallListRepository.js`, where it appears 20
times:

    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
    throw new HttpException_1.HttpException(422, "...");

`require` is lazy INSIDE the guard rather than added to the file's require
block: CommonJS caches it, so it costs nothing after the first call, and it
cannot collide with a binding already in the file.

-------------------------------------------------------------------------------
WHAT THE GUARD DOES, AND THE TWO DIRECTIONS IT REFUSES TO FAIL IN

  in use, no acknowledgement  -> HttpException(409) naming what plays it
  in use, `confirm_in_use`    -> proceeds. Deletion is never forbidden outright:
                                 an admin replacing a recording deletes the old
                                 one a moment later and is right to.
  not in use                  -> proceeds, silently
  THE SCAN ITSELF FAILED      -> PROCEEDS, and logs that NO CHECK WAS POSSIBLE

That last line is the one worth arguing about, so it is stated plainly. Failing
closed would let one bad query make every greeting in the company undeletable,
which is a worse outage than the problem being fixed. But it must never be
mistaken for a clean bill of health, so it logs `GREETING_IN_USE_CHECK_FAILED`
and never reports "nothing is using this". An unloaded list reading as an empty
one is how a safeguard becomes a rubber stamp.

-------------------------------------------------------------------------------
THE COMMENTED-OUT DUPLICATE

`routers/api.js:137` carries a dead, commented-out copy of the
`greeting/delete` route. Lane R hit this exact shape on `/agent/status` -- an
anchor matched twice because a dead copy began with the same text, and it
survived only because the dead copy happened to lack the middleware. That was
luck. This patch does not touch `api.js` at all, and it asserts its own anchor
appears exactly once AFTER stripping comments, so a commented-out copy of the
assignment cannot be counted or patched.

-------------------------------------------------------------------------------
USAGE -- `--check` IS THE DEFAULT.

    python3 patch_greeting_in_use_guard.py            # report, writes nothing
    python3 patch_greeting_in_use_guard.py --apply    # back up, patch, node --check

Re-running with --apply prints ALREADY APPLIED and leaves the md5 unchanged.
THIS SCRIPT NEVER RESTARTS THE SERVICE.
"""

import argparse
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import time

TARGET = "/var/www/prod/tenant-api/dist/repositories/IvrFilesRepository.js"

MARKER = "MCM_GREETING_IN_USE_GUARD_V1"

# Recorded from the live file on 181, 20 September 2026 (coordinator read).
# INFORMATIONAL: a mismatch warns, it does not refuse, because another patch
# landing first legitimately changes it. The anchors decide.
EXPECTED_MD5 = "99813ab2265bf83cc34a76b53c5ee34e"

# The one anchor. Exact live bytes.
ANCHOR = ("IvrFilesRepository.deleteGreeting = async "
          "(tenantDbName, caller, greetingData) => {")

# A string certain to be in the file: a zero from the anchor means nothing until
# the same read finds something known to be present.
CONTROL = "IvrFilesRepository"

# Candidate greetings models. The patch requires exactly one match among the
# file's OWN require lines; it never invents one.
MODEL_REQUIRE = re.compile(
    r'const\s+(\w+)\s*=\s*(?:__importDefault\()?require\("\.\./models/(\w*(?:IvrFile|Greeting|Media)\w*)"\)'
)


def strip_js_comments(source):
    """Blank out // and /* */ comments so a dead copy cannot be counted.

    String contents are preserved; only comment bodies are replaced with
    spaces, so every offset stays where it was.
    """
    out = []
    i = 0
    n = len(source)
    quote = None
    while i < n:
        ch = source[i]
        if quote:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(source[i + 1])
                i += 2
                continue
            if ch == quote:
                quote = None
            i += 1
            continue
        if ch in "\"'`":
            quote = ch
            out.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < n and source[i + 1] == "/":
            while i < n and source[i] != "\n":
                out.append(" ")
                i += 1
            continue
        if ch == "/" and i + 1 < n and source[i + 1] == "*":
            while i < n and not (source[i] == "*" and i + 1 < n and source[i + 1] == "/"):
                out.append(" " if source[i] != "\n" else "\n")
                i += 1
            out.append("  ")
            i += 2
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def guard_source(model_alias):
    """The inserted statement plus the helper it calls.

    `model_alias` is the binding this file ALREADY uses for its greetings
    model, discovered from the file's own require lines.
    """
    return (
        "\n    /* " + MARKER + " -- refuse to silently delete a recording a menu still plays."
        "\n       Prepended as the first statement of this function; the original body"
        "\n       below is untouched. See backend-patches/tenant-api/"
        "\n       patch_greeting_in_use_guard.py for why this lives here and not in"
        "\n       default-api. */"
        "\n    await __mcmAssertGreetingNotInUse(tenantDbName, greetingData, "
        + model_alias + ");"
    )


HELPER_TEMPLATE = '''
/* ''' + MARKER + '''
 *
 * Is anything still playing this recording? Asked in the same service and the
 * same database as the delete, so there is no window between the answer and the
 * action.
 *
 * MATCHING IS ON FILE NAME, not uuid. Nothing anywhere stores the library row's
 * uuid -- an IVR option holds "df72ec25-....mp3" -- so matching on uuid would
 * return zero findings for every greeting on the platform and look like a clean
 * bill of health.
 *
 * FAILURE IS NOT A CLEAN RESULT. If the scan cannot run, the delete PROCEEDS
 * (one bad query must not make every recording in a company undeletable) but it
 * logs GREETING_IN_USE_CHECK_FAILED and never reports that nothing uses it.
 */
const __mcmGreetingSlots = ["greeting_short", "invalid_sound", "no_input_sound", "exit_sound"];

const __mcmParseOptions = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string") return [];
    try {
        const parsed = JSON.parse(value || "[]");
        return Array.isArray(parsed) ? parsed : [];
    }
    catch (error) {
        return [];
    }
};

/* The greetings model arrives as whatever binding this file already uses, and
   that is one of three shapes depending on how the module was compiled: the
   initialiser itself, a `default` export, or a namespace object holding an
   `initXxxModel`. Resolve all three rather than assuming one -- and if none
   resolves, THROW, so it lands in the scan-failed path and is logged. Silently
   returning here would report "nothing is using this" for every recording on
   the platform, which is the exact failure this guard exists to prevent. */
function __mcmInitModel(binding, sequelizeInstance) {
    if (typeof binding === "function") return binding(sequelizeInstance);
    if (binding && typeof binding.default === "function") return binding.default(sequelizeInstance);
    if (binding && typeof binding === "object") {
        for (const key of Object.keys(binding)) {
            if (/^init\w*Model$/.test(key) && typeof binding[key] === "function") {
                return binding[key](sequelizeInstance);
            }
        }
        /* Already an initialised model. */
        if (typeof binding.findOne === "function") return binding;
    }
    throw new Error("could not resolve the greetings model from its binding");
}

async function __mcmAssertGreetingNotInUse(tenantDbName, greetingData, greetingModel) {
    /* An explicit acknowledgement from the caller means "I know, delete it
       anyway". Deletion is never forbidden outright: an admin replacing a
       recording deletes the old one a moment later and is right to, and a
       product that forbids it gets worked around by leaving dead rows forever. */
    if (greetingData && greetingData.confirm_in_use === true) {
        return;
    }

    let uses = null;
    try {
        const database = require("../config/database").default;
        const { initIvrModel } = require("../models/IvrModel");
        const sequelizeInstance = database(tenantDbName);
        if (!sequelizeInstance) {
            throw new Error("Database connection not initialized.");
        }

        /* uuid -> filename, through this repository's OWN greetings model. */
        const uuid = String((greetingData && greetingData.uuid) || "").trim();
        if (!uuid) return;
        const GreetingModel = __mcmInitModel(greetingModel, sequelizeInstance);
        const row = await GreetingModel.findOne({ where: { uuid } });
        const filename = String((row && row.filename) || "").trim();
        /* No filename means nothing can reference it. Not an error. */
        if (!filename) return;

        const Ivr = initIvrModel(sequelizeInstance);
        const menus = await Ivr.findAll();
        uses = [];
        for (const menu of menus || []) {
            const name = String((menu && menu.name) || "").trim() || "an unnamed menu";
            for (const option of __mcmParseOptions(menu && menu.ivr_option)) {
                if (String((option && option.value) || "").trim() === filename) {
                    uses.push(`a caller who presses ${String((option && option.key) || "an option")} on "${name}"`);
                }
            }
            for (const slot of __mcmGreetingSlots) {
                if (String((menu && menu[slot]) || "").trim() === filename) {
                    uses.push(`the ${slot.replace(/_/g, " ")} on "${name}"`);
                }
            }
        }
    }
    catch (error) {
        /* NEVER a clean result. */
        console.error("GREETING_IN_USE_CHECK_FAILED: deleting without a check:",
            (error && error.message) || error);
        return;
    }

    if (!uses || uses.length === 0) return;

    const HttpExceptionModule = require("../exceptions/HttpException");
    const HttpException = HttpExceptionModule.HttpException || HttpExceptionModule.default;
    throw new HttpException(409,
        `This recording is still being played to callers: ${uses.join("; ")}. `
        + `Point ${uses.length === 1 ? "it" : "them"} at another recording first, `
        + `or send confirm_in_use to delete it and accept the silence.`);
}
'''


def md5_of(path):
    with io.open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with io.open(path, encoding="utf-8") as handle:
        return handle.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="actually write. Without it this reports and changes nothing.")
    parser.add_argument("--target", default=TARGET)
    args = parser.parse_args()

    target = args.target
    if not os.path.isfile(target):
        print("MISSING: %s" % target)
        return 2

    if ".bak" in target or ".candidate" in target:
        print("REFUSING: %s looks like a stale artefact, not a running file." % target)
        print("A plain `grep -rl` over a deploy directory returns these FIRST, and a")
        print("patch anchored on one applies cleanly to a file nothing runs.")
        return 7

    before_md5 = md5_of(target)
    source = read(target)
    stripped = strip_js_comments(source)

    print("target        : %s" % target)
    print("md5           : %s" % before_md5)
    print("md5 expected  : %s%s" % (EXPECTED_MD5,
                                    "" if before_md5 == EXPECTED_MD5 else "   <-- DIFFERENT"))
    if before_md5 != EXPECTED_MD5:
        print("NOTE: not byte-for-byte what this patch was written against. That is")
        print("      legitimate if another patch landed first. The anchors decide.")
    print("bytes         : %d" % len(source.encode("utf-8")))

    control_hits = stripped.count(CONTROL)
    print("control       : %d occurrence(s) of %r" % (control_hits, CONTROL))
    if control_hits < 1:
        print("REFUSING: the control is absent, so this is not the file this patch")
        print("          was written against. Nothing was changed.")
        return 3

    if MARKER in source:
        print("")
        print("ALREADY APPLIED (marker %s present)" % MARKER)
        print("md5 unchanged : %s" % md5_of(target))
        return 0

    raw_hits = source.count(ANCHOR)
    live_hits = stripped.count(ANCHOR)
    print("anchor (raw)  : %d" % raw_hits)
    print("anchor (live, comments stripped) : %d" % live_hits)
    if raw_hits != live_hits:
        print("NOTE: %d commented-out copy/copies of the anchor were ignored."
              % (raw_hits - live_hits))

    if live_hits != 1:
        print("REFUSING: expected exactly one LIVE anchor, found %d. Nothing was changed."
              % live_hits)
        return 4

    # Discover this repository's own greetings model rather than guessing.
    models = MODEL_REQUIRE.findall(stripped)
    print("greetings model candidates in this file: %s"
          % (", ".join("%s (%s)" % (alias, name) for alias, name in models) or "none"))
    if len(models) != 1:
        print("REFUSING: need exactly one greetings model require in this file, found %d."
              % len(models))
        print("          A guessed model name installs a guard that always answers")
        print("          'nothing is using this', which is worse than no guard.")
        return 5
    alias, model_name = models[0]
    print("using model   : %s (from ../models/%s)" % (alias, model_name))

    index = stripped.find(ANCHOR) + len(ANCHOR)
    patched = source[:index] + guard_source(alias) + source[index:]
    patched = patched + "\n" + HELPER_TEMPLATE

    if patched == source:
        print("REFUSING: substitution produced no change. Nothing was changed.")
        return 6

    print("would add     : %d bytes"
          % (len(patched.encode("utf-8")) - len(source.encode("utf-8"))))

    if not args.apply:
        print("")
        print("CHECK ONLY. Nothing was written. Re-run with --apply to patch.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-greetinginuse-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("backup        : %s" % backup)

    # The temp name MUST end in .js: `node --check` decides the module format
    # from the extension and refuses anything else outright, which reads from
    # the outside exactly like a broken patch. Lane H lost a run to this.
    tmp = target + ".mcm-tmp.js"
    with io.open(tmp, "w", encoding="utf-8") as handle:
        handle.write(patched)

    check = subprocess.call(["node", "--check", tmp])
    if check != 0:
        os.remove(tmp)
        print("REFUSING: node --check failed on the patched file.")
        print("The live file is untouched and the backup is at %s" % backup)
        return 8
    print("node --check  : OK")

    os.replace(tmp, target)
    print("md5 before    : %s" % before_md5)
    print("md5 after     : %s" % md5_of(target))
    print("")
    print("APPLIED ON DISK. NOTHING WAS RESTARTED, on purpose. tenant-api must be")
    print("restarted to run it, and that is a separate, approved act:")
    print("    pm2 restart tenant-api")
    print("A patch on disk is not a patch in the running process -- compare the")
    print("file mtime against the process start time before claiming this is live.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
