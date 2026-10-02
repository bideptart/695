#!/usr/bin/env python3
"""Puts number ageing into a default-api dist/ tree: a call number that came
from the provider's own stock is not given back to the carrier when its 30
days are up - it ages, and the nightly job puts it back on sale.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

number-ageing/numberAgeing.js states the rule. Used twice by
apply-number-ageing.sh: on a scratch copy, which the tests then run against,
and on the live tree - so what is tested is what is installed.

IT GOES ON TOP OF THE THIRD ROUND (apply-numbers-round-3.sh, marker
MCM_NUMBERS_ROUND3_V1): the two files it edits are files that round edits, and
it calls that round's helpers (the carrier lookup, the release job's steps). A
tree without that round - its last cut, with the put-back that looks for a
number row inside its own statement - is refused before anything is worked
out: exit 4, nothing written.

WHAT IT CHANGES. Two new files are installed, the third round's helpers are
brought up to date, and two existing files are edited - each edit an exact-text
anchor that must occur exactly once. If default-api has changed underneath,
this stops and names the anchor rather than guessing, and writes nothing at
all: every file is worked out before the first is written.

    new   helpers/numberAgeing.js        the decisions
          helpers/numberAgeingStore.js   the stock, the number rows, the carrier (asked only)

    kept  the third round's helpers      every helper that round installs, from
    up to                                that round's own list and folders,
    date                                 whenever the tree's copy differs from
                                         this checkout's - as that round's
                                         patcher would install it. Today that
                                         is helpers/exposure.js: the line
                                         written for an ignored number callback
                                         no longer lets the order id it was
                                         sent begin a second log line

    edit  controllers/CronController.js  the nightly release first makes sure a
                                         row can be archived (and supplies the
                                         country the archive requires), then
                                         asks whether a call number is the
                                         provider's own stock before it would
                                         give it back to the carrier, and
                                         begins its ageing instead;
                                         a new method, relistAgedNumbersCron,
                                         puts aged numbers back on sale
          app.js                         the 02:30 UTC job runs that method
                                         after the release work - also when
                                         the release work threw, whose error
                                         is then thrown on as before

WHICH CUT. Every file this edits ends with a line naming the cut of the patch
that wrote it (MCM_NUMBER_AGEING_CUT, a short name for this file's exact
contents). A file that carries the marker AND this cut's stamp is up to date. A
file that carries the marker with another cut's stamp, or with none, was
written by a different cut of this same patch: it cannot be patched over (its
anchors are gone), so the run is refused, loudly, naming the files: exit 5,
nothing written. Put the originals back (--restore) and run again. The helpers
are not part of the cut: they are compared by content and installed again
whenever they differ.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-ageing-<stamp>; a file that was not there before is noted as
<file>.new-ageing-<stamp>), then what is about to be written is noted in one
place (<dist>/.number-ageing-<stamp>.json: each file and a checksum of its new
contents), and only then is anything written; each file is written whole or
not at all (beside its name, then moved onto it), the helpers before the edited
files. So a patcher that dies has either changed nothing or left every
original to put back.

HOW IT PUTS BACK, AND WHAT IT WILL NOT PUT BACK. --restore <stamp> puts back
exactly what that apply changed - and looks first, because every file this
patch touches but its own two helpers is the third round's, which may be put
back or cut again underneath it. For every file that apply touched:

    it is what the apply wrote         the original is put back (a new file is removed)
    it is still the original           nothing to do
    it is something else, and carries  left alone, and said: it is not this
    nothing of this patch              patch's any more (the third round was put
                                       back under it, or cut again, or brought
                                       its own helper up to date)
    it is something else, and DOES     REFUSED, exit 6, nothing put back: the
    carry this patch - or is one of    file still calls this patch's helpers,
    this patch's own two helpers,      and removing them would break it; and a
    which nothing else writes          helper of this patch that is not what
                                       that apply wrote was written by a later
                                       apply. The message says what to do

So putting this patch back never takes anything of the third round's with it:
the originals it kept of the two edited files ARE the third round's files.

BACKING OUT HAS AN ORDER: this patch FIRST, then the third round.

Marker: MCM_NUMBER_AGEING_V1.
"""
import hashlib
import importlib.util
import json
import os
import shutil
import sys

MARKER = "MCM_NUMBER_AGEING_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# What must already be on the tree, and where: the third round - its last cut -
# in the files this patch edits after it, and the helpers this patch calls.
NEEDS = [
    ("controllers/CronController.js", "MCM_NUMBERS_ROUND3_V1"),
    ("app.js", "MCM_NUMBERS_ROUND3_V1"),
    ("models/DIDNumber.js", "MCM_NUMBERS_ROUND3_V1"),
    ("helpers/numbersRound3.js", "voiceReleaseStep"),
    ("helpers/numbersRound3.js", "stockErrorStops"),
    ("helpers/numbersRound3Store.js", "shelfGivenUp"),
    ("helpers/numbersRound3Store.js", "NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))"),
    ("helpers/voiceCarrier.js", "findNumber"),
    ("helpers/exposure.js", "callbackIgnoredLine"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


def before(src, anchor, addition, label):
    return edit(src, anchor, addition + anchor, label)


# --- controllers/CronController.js -------------------------------------------------------

def cron_controller(src):
    src = after(src, 'const numbersRound3Store = require("../helpers/numbersRound3Store");\n',
                '/*MCM_NUMBER_AGEING_V1*/\n'
                'const numberAgeing = require("../helpers/numberAgeing");\n'
                'const numberAgeingStore = require("../helpers/numberAgeingStore");\n',
                'cron: the ageing helpers are loaded')
    src = after(src, '        this.cleanupDeletedDIDNumbersCron = this.cleanupDeletedDIDNumbersCron.bind(this);\n',
                '        /*MCM_NUMBER_AGEING_V1*/\n'
                '        this.relistAgedNumbersCron = this.relistAgedNumbersCron.bind(this);\n',
                'cron: the new method is bound')
    # A row the archive could not take is not started on: nothing is asked of a
    # carrier and no routing is cleared for a number whose row would then be
    # kept, every night, for ever.
    src = before(src, '                    const faxRelease = faxSettlement.carrierReleaseFor(didSnapshot, process.env.FAX_NUMBER_RELEASE_MODE);\n',
                 '''                    /*MCM_NUMBER_AGEING_V1*/
                    /* FIRST: can this row be archived at all? The archive
                       requires what a number row may not have - a country,
                       above all. A row with none was started on every night:
                       its carrier asked, its routing cleared - and then the
                       archive failed and all but the cleared routing was
                       rolled back. The country is supplied on the snapshot
                       that is archived (a +1 number's is the one +1 rows
                       carry; the number row is not changed), and a row that
                       still cannot be archived stops HERE, before anything
                       is asked or cleared: it is kept, and the line says
                       what it lacks (helpers/numberAgeing). */
                    const countryDefaulted = numberAgeingStore.readyForArchive(archivedDidSnapshot);
''', 'cron: a row that cannot be archived is not started on')
    # The release of a call number whose 30 days are up: a stock number that the
    # carrier still holds is not given back.
    src = after(src, '            const step = numbersRound3.voiceReleaseStep(held, Boolean(dbName));\n',
                '''            /*MCM_NUMBER_AGEING_V1*/
            /* What the carrier said of this number is kept for the step that
               runs after the release work, so that it is not asked twice in
               one night. */
            numberAgeingStore.heard(didNumber, held);
            /* A number that has a row in the provider's own stock, and that
               the carrier still holds, is NEVER given back to the carrier
               by this job: it is the provider's number, and it goes back on
               sale once it has aged (helpers/numberAgeing). Whatever
               VOICE_NUMBER_RELEASE_MODE says, the carrier is told nothing
               about it; only a number with no stock row follows that
               switch, below. Its routing is cleared as any released
               number's is, and the caller marks its stock row in the
               transaction that archives the row. If the stock cannot be
               read this throws, and the row is kept for the next night - a
               number is not given up on missing information. */
            if (numberAgeing.agesAtStep(step) && (yield numberAgeingStore.agesInStock(did))) {
                yield this.releaseDidForwardingForPurge(dbName, didNumber, did.uuid);
                return "ageing";
            }
''', 'cron: a stock number is not given back to the carrier')
    src = edit(src, '''                        if (givenUp) {
                            yield numbersRound3Store.shelfGivenUp(didSnapshot, givenUp, transaction);
                        }
''', '''                        /*MCM_NUMBER_AGEING_V1*/
                        /* A stock number the carrier still holds was not
                           given up at all: its ageing begins. Its stock row
                           says `released` - not on sale, and nobody's - with
                           a note of when it was released; the second step of
                           the nightly job puts it back on sale once it has
                           aged. In this transaction, as the other: both, or
                           neither and the row is kept for the next night.
                           (And a row archived with a country that had to be
                           supplied says so, once, here.) */
                        if (countryDefaulted !== null) {
                            numberAgeingStore.countryDefaulted(archivedDidSnapshot, countryDefaulted);
                        }
                        if (givenUp === "ageing") {
                            yield numberAgeingStore.startAgeing(didSnapshot, transaction);
                        }
                        else if (givenUp) {
                            yield numbersRound3Store.shelfGivenUp(didSnapshot, givenUp, transaction);
                        }
''', 'cron: the stock row of a number that ages is marked with the archive')
    return before(src, '    planInactive() {\n',
                  '''    /*MCM_NUMBER_AGEING_V1*/
    /* The second step of the nightly job (app.js, 02:30 UTC), after the
       release work above. The stock rows that say `released` are looked at,
       and a number that has AGED - 45 days at least for a +1 number, counted
       from the moment its company released it (NUMBER_AGEING_DAYS) - that
       the carrier still holds and that nobody has is put back on sale. Only
       when NUMBER_RELIST_MODE=relist is set in .env: in any other mode it
       writes what it would have done (NUMBER_RELIST_REPORT) and changes
       nothing. Every run ends with one NUMBER_RELIST_SUMMARY line. It never
       throws: what follows it in the job runs either way. */
    relistAgedNumbersCron() {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                return yield numberAgeingStore.relistAged();
            }
            catch (error) {
                console.error(`CRON:- relistAgedNumbersCron ${numberAgeing.relistNotRunLine({ error })}`);
                return null;
            }
        });
    }
''', 'cron: the step that puts aged numbers back on sale')


# --- app.js --------------------------------------------------------------------------------

def app_js(src):
    return edit(src, '            yield cronHandle.cleanupDeletedDIDNumbersCron();\n',
                '''            /*MCM_NUMBER_AGEING_V1*/
            /* The release work, and then - WHATEVER BECAME OF IT - the step
               that puts aged stock numbers back on sale
               (controllers/CronController: relistAgedNumbersCron;
               NUMBER_RELIST_MODE). The release work has no catch of its own
               around all of it: a database that cannot be read while it
               looks a company up throws out of it. That used to end the
               night's job, and still does - the error is thrown on below,
               exactly as it was - but not before the second step has run:
               a number that has aged does not wait for a release that
               failed. The second step never throws. */
            let releaseWorkError = null;
            try {
                yield cronHandle.cleanupDeletedDIDNumbersCron();
            }
            catch (error) {
                releaseWorkError = error;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron NUMBER_RELEASE_WORK_THREW reason=${String((error && error.message) || error).replace(/\\s+/g, " ").slice(0, 240)} - the release work did not finish tonight. The step that puts aged numbers back on sale runs all the same, and the error is then thrown on as it always was.`);
            }
            yield cronHandle.relistAgedNumbersCron();
            if (releaseWorkError) {
                throw releaseWorkError;
            }
''', 'app: the nightly job puts aged numbers back on sale after the release work, whatever became of it')


# (file, the edit)
FILES = [
    ("controllers/CronController.js", cron_controller),
    ("app.js", app_js),
]

def round3_helpers():
    """The third round's helpers, as its own patcher lists them: (source file,
    where it is installed). Read from that patcher, so that this one brings up
    to date exactly what that one would."""
    spec = importlib.util.spec_from_file_location("mcm_round3_patch_dist", os.path.join(HERE, "..", "numbers-round-3", "patch_dist.py"))
    module = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(module)
    return [(os.path.normpath(os.path.join("..", "numbers-round-3", name)), rel) for name, rel in module.HELPERS]


# (source file, relative to this folder; where it is installed). This patch's
# own two, and every helper of the third round - which are compared by
# content, so that a tree whose copy of one is older than this checkout's is
# brought up to date by this patch exactly as that round's own patcher would
# bring it (today that is one file: helpers/exposure.js, whose line for an
# ignored number callback no longer lets an order id begin a second log
# line). Afterwards that round's patcher, and every script that asks it
# whether the round is whole, finds nothing to do.
HELPERS = [
    ("numberAgeing.js", "helpers/numberAgeing.js"),
    ("numberAgeingStore.js", "helpers/numberAgeingStore.js"),
] + round3_helpers()

# The files that are this patch's alone: nothing else writes them, so one that
# is not what an apply wrote was written by another apply of this patch.
OWNED = [rel for name, rel in HELPERS if not name.startswith("../")]

BACKUP = "bak-ageing"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-ageing"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-ageing"
CUT_LABEL = "MCM_NUMBER_AGEING_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".number-ageing-%s.json" % stamp)


def this_cut():
    """Which cut of the patch this file is: a short name for its exact contents."""
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()[:12]


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def stamp_of(src):
    """The cut a patched file says it was written by, or None if it says none."""
    at = src.rfind("/*%s " % CUT_LABEL)
    if at < 0:
        return None
    end = src.find("*/", at)
    return src[at + len(CUT_LABEL) + 3:end].strip() if end > 0 else None


def stamped(src, cut):
    return "%s%s/*%s %s*/\n" % (src, "" if src.endswith("\n") else "\n", CUT_LABEL, cut)


def missing_groundwork(dist):
    """What this patch stands on and the tree does not have."""
    missing = []
    for rel, token in NEEDS:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path) or token not in read(path):
            missing.append("%s (%s)" % (rel, token))
    return missing


def put(path, text):
    """Writes a file whole or not at all: beside its name first, then moved onto
    it. The file keeps the mode and owner it had; a new one takes its folder's
    owner."""
    partial = "%s.%s" % (path, PARTIAL)
    with open(partial, "w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    like = os.stat(path) if os.path.exists(path) else None
    owner = like or os.stat(os.path.dirname(path))
    os.chmod(partial, (like.st_mode & 0o7777) if like else 0o644)
    try:
        os.chown(partial, owner.st_uid, owner.st_gid)
    except OSError:
        pass  # not root: the file is ours, which is what it would have been
    os.replace(partial, path)


def keep(path, stamp):
    """Keeps the original of a file that is about to be written, whole or not
    at all, with its times, mode and owner."""
    backup = "%s.%s-%s" % (path, BACKUP, stamp)
    partial = "%s.%s" % (backup, PARTIAL)
    shutil.copy2(path, partial)
    like = os.stat(path)
    try:
        os.chown(partial, like.st_uid, like.st_gid)
    except OSError:
        pass
    os.replace(partial, backup)


def note_created(path, stamp):
    """Notes that a file was not there before this apply."""
    open("%s.%s-%s" % (path, CREATED, stamp), "w").close()


def restore(dist, stamp):
    """Puts back what an apply with this stamp changed. It reads only what that
    apply left beside the files and in its note, so it works on a tree the
    patcher died half-way through - and on one it never started on. It looks
    at every file BEFORE it puts anything back (see the top of this file)."""
    note = manifest_path(dist, stamp)
    written = {}
    if os.path.isfile(note):
        try:
            written = json.loads(read(note)).get("files", {})
        except (ValueError, AttributeError):
            sys.stderr.write("STOPPING: the note of what that apply wrote (%s) cannot be read. Nothing was put back.\n" % note)
            return 6
    files = [rel for rel, _ in FILES] + [rel for _, rel in HELPERS]
    put_back, remove, left_alone, refused, leftovers, notes = [], [], [], [], [], []
    if os.path.exists("%s.%s" % (note, PARTIAL)):
        leftovers.append("%s.%s" % (note, PARTIAL))
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        created = "%s.%s-%s" % (path, CREATED, stamp)
        for leftover in ("%s.%s" % (path, PARTIAL), "%s.%s" % (backup, PARTIAL)):
            if os.path.exists(leftover):
                leftovers.append(leftover)
        if os.path.exists(created):
            notes.append(created)
        if not os.path.isfile(backup) and not os.path.exists(created):
            continue  # that apply did not touch this file
        now = read(path) if os.path.isfile(path) else None
        was = read(backup) if os.path.isfile(backup) else None
        if now == was:
            continue  # never written, or put back already
        if now is None:
            put_back.append(rel)  # the file is gone and its original was kept: the original goes back
        elif rel in written and digest(now) == written[rel]:
            (put_back if was is not None else remove).append(rel)
        elif MARKER in now or rel in OWNED:
            refused.append(rel)
        else:
            left_alone.append(rel)
    if refused:
        sys.stderr.write(
            "STOPPING: %s %s not what the apply with stamp %s wrote, and still %s this patch (%s): something else has written to %s since - "
            "a later apply of this patch (put THAT one back first: its stamp is in the newest *.%s-<stamp> names), or another patch on top of it. "
            "Putting the rest back would remove the helpers %s. Nothing was put back.\n"
            % (", ".join(refused), "is" if len(refused) == 1 else "are", stamp, "carries" if len(refused) == 1 else "carry", MARKER,
               "it" if len(refused) == 1 else "them", BACKUP, "it calls" if len(refused) == 1 else "they call"))
        return 6
    for leftover in leftovers:
        os.remove(leftover)
    for rel in put_back:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        partial = "%s.%s" % (path, PARTIAL)
        shutil.copy2(backup, partial)
        like = os.stat(backup)
        try:
            os.chown(partial, like.st_uid, like.st_gid)
        except OSError:
            pass
        os.replace(partial, path)
    for rel in remove:
        os.remove(os.path.join(dist, rel))
    for created in notes:
        os.remove(created)
    if os.path.isfile(note):
        os.remove(note)
    for rel in left_alone:
        print("   left alone: %s - it is not what that apply wrote and carries nothing of this patch (the third round was put back, cut again or brought up to date underneath)" % rel)
    print("   restored: %d files put back, %d new files removed (stamp %s)" % (len(put_back), len(remove), stamp))
    return 0


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    args = sys.argv[2:]
    if args[:1] == ["--restore"]:
        if len(args) != 2 or not args[1].replace("-", "").isalnum():
            sys.stderr.write("STOPPING: --restore takes exactly the stamp of the apply to undo. Nothing was changed.\n")
            return 2
        return restore(dist, args[1])
    extra = [arg for arg in args if arg not in ("--check", "--list")]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    if "--list" in args:
        # For the script that applies this: the files it touches, one per line.
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in args
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this patch goes on top of the third round of numbers and fax work - its last cut - and this tree does not carry it: %s. "
                         "Run apply-numbers-round-3.sh --apply first. Nothing was written.\n" % ", ".join(missing))
        return 4
    cut = this_cut()
    planned = []
    current = []
    stale = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = read(path)
            if MARKER in src:
                # Patched already - but by THIS cut? A file another cut wrote
                # cannot be patched over (its anchors are gone) and must not be
                # passed off as up to date.
                if stamp_of(src) == cut:
                    current.append(rel)
                else:
                    stale.append("%s (%s)" % (rel, stamp_of(src) or "an unstamped cut"))
                continue
            planned.append((path, rel, stamped(patch(src), cut)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    if stale:
        sys.stderr.write("STOPPING: this tree carries ANOTHER cut of this same patch (%s) in %d file%s: %s. This is cut %s. "
                         "It is not up to date and it cannot be patched over. Put the originals back first - "
                         "`python3 %s %s --restore <stamp>`, with the stamp in the names of the *.%s-<stamp> files that apply left beside each file - "
                         "then run this again. Nothing was written.\n"
                         % (MARKER, len(stale), "" if len(stale) == 1 else "s", ", ".join(stale), cut, os.path.abspath(__file__), dist, BACKUP))
        return 5
    for rel in current:
        print("   already patched: %s" % rel)
    helpers = []
    for name, rel in HELPERS:
        helper_src = read(os.path.join(HERE, name))
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and read(helper_path) == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only or not (planned or helpers):
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # First, every original is kept - before anything is written - and then
    # what is about to be written is noted. A patcher that dies while doing
    # either has changed nothing; one that dies while writing has every
    # original to put back (--restore).
    if stamp:
        for path, _, _ in helpers:
            if os.path.exists(path):
                keep(path, stamp)
            else:
                note_created(path, stamp)
        for path, _, _ in planned:
            keep(path, stamp)
        put(manifest_path(dist, stamp), json.dumps({
            "marker": MARKER, "cut": cut,
            "files": dict((rel, digest(new_src)) for _, rel, new_src in helpers + planned),
        }, indent=1, sort_keys=True) + "\n")
    # Then the helpers: an edited file that is loaded before the file it
    # calls exists cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
