#!/usr/bin/env python3
"""The bits every C6 patcher repeats, written once so all of them behave alike.

WHAT IT GUARANTEES, FOR EVERY PATCHER THAT USES IT

  --check     THE DEFAULT. Reads, reports, and writes NOTHING under the target.
  --apply     takes the backup in the SAME operation as the change.
  --rollback  two-phase: the backup's md5 is checked BEFORE a byte moves, and
              the restored file is checked AFTER, marker included.
  idempotent  a second --apply finds the marker and stops. No second backup.
  refusal     a file whose md5 is not the one the patcher was written for is
              refused with exit 3 - "not my file" is a different answer from
              "I broke", and a deploy script must be able to tell them apart
              without reading English.

Every edit is BLOCK SCOPED: the anchor is a whole function or a whole statement
that must appear EXACTLY ONCE. A substring that appears twice is a refusal, not
a guess.

Nothing here restarts anything. A patch on disk is not a patch in the running
process.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

# --check promises no write under the target, so no interpreter this starts
# leaves bytecode behind either.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

DEFAULT_ROOT = "/var/www/prod/default-api"
GUARD_REL = "dist/services/governedWriteGuard.js"


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def node_check(path):
    """A .js.bak-* file fails `node --check` on its extension, so this is only
    ever called on a real .js path."""
    result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    return result.returncode == 0, (result.stderr or result.stdout).strip()


def apply_edits(original, edits, known_md5):
    out = original
    for name, old, new in edits:
        count = out.count(old)
        if count == 0:
            raise SystemExit(
                "REFUSING: anchor not found for '%s'.\n"
                "This patcher was written for the bytes read off 181 on 21 Sep 2026\n"
                "(md5 %s). The file has moved on; re-read it and re-cut the anchors."
                % (name, known_md5)
            )
        if count != 1:
            raise SystemExit(
                "REFUSING: anchor for '%s' appears %d times, expected exactly once.\n"
                "A patcher that guesses which one you meant is worse than one that stops."
                % (name, count)
            )
        out = out.replace(old, new, 1)
    return out


def build_parser(doc):
    parser = argparse.ArgumentParser(
        description=doc, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--root", default=DEFAULT_ROOT, help="default-api install root")
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    # Declared so argparse does not reject the flag every refusal advertises.
    parser.add_argument("--accept-md5", metavar="HEX", action="append", default=[],
                        help="ADD one md5 to the accepted set for this run only")
    return parser


def any_c6_marker_left(root):
    """True while ANY C6 edit is still on the tree. Read from the files, never
    from a note somewhere else."""
    dist = os.path.join(root, "dist")
    for base, _dirs, names in os.walk(dist if os.path.isdir(dist) else root):
        for name in names:
            if not name.endswith(".js") or name.endswith(GUARD_REL.rsplit("/", 1)[-1]):
                continue
            try:
                with open(os.path.join(base, name), encoding="utf8", errors="ignore") as handle:
                    if "MCM_C6_" in handle.read():
                        return True
            except OSError:
                continue
    return False


def md5_set(known_md5, argv=None):
    """`known_md5` may be one hex string or a {hex: why} map of POSITIONS IN
    THE CHAIN. `--accept-md5 <hex>` ADDS one for a single run; it never
    replaces the set, and there is no blanket override anywhere.
    """
    if isinstance(known_md5, dict):
        out = dict(known_md5)
    else:
        out = {known_md5: "the bytes this patcher was written for"}
    argv = sys.argv[1:] if argv is None else argv
    for index, arg in enumerate(argv):
        if arg == "--accept-md5" and index + 1 < len(argv):
            out[argv[index + 1].strip().lower()] = "named on the command line for this run"
        elif arg.startswith("--accept-md5="):
            out[arg.split("=", 1)[1].strip().lower()] = "named on the command line for this run"
    return out


def _say_set(prefix, allowed):
    print(prefix)
    for known, why in allowed.items():
        print("  %s  %s" % (known, why))


def run(args, *, marker, rel_path, known_md5, edits, backup_tag, needs_guard=True,
        guard_source=None, extra_files=()):
    """The whole lifecycle of one patched file.

    `extra_files` is a list of (source path, path relative to the root) that
    this patch INSTALLS. They are written after the backup and before the
    patched file is moved into place, and a rollback removes them.
    """
    target = os.path.join(args.root, rel_path)
    guard = os.path.join(args.root, GUARD_REL)

    if not os.path.isfile(target):
        raise SystemExit("REFUSING: %s does not exist." % target)

    if args.rollback:
        return rollback(target, marker, known_md5, backup_tag, args.root, extra_files)

    current = read(target)
    current_md5 = md5_of(target)
    already = marker in current

    print("file    %s" % target)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present - already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    allowed = md5_set(known_md5)
    if current_md5 not in allowed:
        _say_set("REFUSING: this file's md5 is %s. This patcher accepts:" % current_md5, allowed)
        print(
            "Read the live bytes again and re-cut the pin as a SET, or pass\n"
            "--accept-md5 <hex> for one run if the difference is understood."
        )
        return 3

    new_text = apply_edits(current, edits, current_md5)

    print("\n%d edits resolve cleanly." % len(edits))
    for name, _, _ in edits:
        print("  - %s" % name)

    for source, rel in extra_files:
        if not os.path.isfile(source):
            print("REFUSING: %s is missing from this package." % source)
            return 3
        print("new file %s" % os.path.join(args.root, rel))

    if needs_guard and not os.path.isfile(guard):
        if guard_source and os.path.isfile(guard_source):
            print("guard   %s will be installed from this package" % guard)
        else:
            print(
                "REFUSING: %s is not installed and this package cannot supply it.\n"
                "Run the guard installer first - see this package's README ORDER section."
                % guard
            )
            return 3

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-%s-%s" % (target, backup_tag, stamp)
    shutil.copy2(target, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    if needs_guard and not os.path.isfile(guard) and guard_source:
        os.makedirs(os.path.dirname(guard), exist_ok=True)
        shutil.copy2(guard_source, guard)
        ok, message = node_check(guard)
        if not ok:
            os.remove(guard)
            raise SystemExit("REFUSING: the guard does not parse.\n%s" % message)
        print("wrote   %s  (md5 %s)" % (guard, md5_of(guard)))

    for source, rel in extra_files:
        destination = os.path.join(args.root, rel)
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        shutil.copy2(source, destination)
        ok, message = node_check(destination)
        if not ok:
            os.remove(destination)
            shutil.copy2(backup, target)
            raise SystemExit("REFUSING: %s does not parse; the target was put back.\n%s" % (destination, message))
        print("wrote   %s  (md5 %s)" % (destination, md5_of(destination)))

    tmp = target[: -len(".js")] + ".c6-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched file does not parse.\n%s" % message)
    os.replace(tmp, target)

    print("patched %s  (md5 %s)" % (target, md5_of(target)))
    print("\nNOT RELOADED. default-api is still running the old bytes until somebody\nrestarts it, and that needs the owner's approval.")
    return 0


def rollback(target, marker, known_md5, backup_tag, root=None, extra_files=()):
    directory = os.path.dirname(target)
    prefix = os.path.basename(target) + ".bak-%s-" % backup_tag
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    backup_md5 = md5_of(newest)
    print("restoring %s" % newest)
    print("md5       %s" % backup_md5)

    # PHASE ONE: before a byte moves. The backup must be the file this patcher
    # replaced, or nothing is restored.
    allowed = md5_set(known_md5)
    if backup_md5 not in allowed:
        _say_set("REFUSING: that backup's md5 is %s. This patcher restores only:" % backup_md5, allowed)
        print("Restoring it would install bytes nobody checked.")
        return 3

    if marker not in read(target):
        print("note: the live file does not carry %s - it may already be rolled back." % marker)

    shutil.copy2(newest, target)

    # Files this patch INSTALLED go with it. Leaving one behind would make the
    # next --apply look like it had already run.
    for _, rel in extra_files:
        if root is None:
            continue
        installed = os.path.join(root, rel)
        if os.path.isfile(installed):
            os.remove(installed)
            print("removed   %s" % installed)

    # PHASE TWO: after. What is on disk is what the backup held, and the marker
    # is gone. A rollback that leaves the marker makes the next --apply a silent
    # no-op.
    restored_md5 = md5_of(target)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if marker in read(target):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % marker)
        return 3
    print("restored  %s  (md5 %s)" % (target, restored_md5))

    # The shared guard belongs to whichever C6 patchers are still on the tree.
    # No single patcher may remove it, or rolling one back would break the
    # others - so the LAST one out takes it with it. Leaving it behind made
    # "roll everything back" stop short of the bytes it started from.
    if root is not None:
        guard = os.path.join(root, GUARD_REL)
        if os.path.isfile(guard) and not any_c6_marker_left(root):
            os.remove(guard)
            print("removed   %s (no C6 marker is left on this tree)" % guard)
    print("\nNOT RELOADED. The process runs the patched code until somebody restarts it.")
    return 0
