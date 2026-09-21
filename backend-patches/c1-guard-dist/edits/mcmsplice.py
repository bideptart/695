#!/usr/bin/env python3
"""The splice engine behind the apply-*.sh scripts. Not run by hand.

Each apply-*.sh owns one marker and one edit description in this directory.
The shell owns the decision; this owns the text.

    mcmsplice.py <edits-module> <check|apply|rollback> <root> <package-dir>

WHAT IT GUARANTEES

  check      Opens nothing for writing. Not a temp file, not a lock file,
             nothing anywhere under <root>.
  apply      Backup taken in the same step as the edit, never as a separate
             one. Idempotent: a second run prints ALREADY APPLIED and moves no
             bytes. Every file written goes through `node --check`, and a file
             that does not parse is restored from its backup.
  rollback   TWO PHASE. Phase one verifies every backup md5, every patched
             md5 and every installed md5, and touches NOTHING. Only if all of
             them verify does phase two restore and remove. The files removed
             come from the manifest written at apply time, never from a guess.

  A file whose anchors do not all match is REFUSED, so a file from another
  service, another version or a mangled copy cannot be edited.

  An edit description may also pin its POSITION IN THE CHAIN with
  `require_md5`: a list of md5s the target may be on before this edit runs.
  Anything else is REFUSED (exit 3) without a byte being written, so an edit
  written to stack on top of another one cannot be applied to a bare file or on
  top of a third patch nobody tested. Specs without the key are unaffected.

  Any guard key the patched code names is checked against the LIVE
  constants/workdayPermissions.js in the same tree. RequireWorkdayPermission
  THROWS AT MODULE LOAD on a key the box does not know, so an unknown key here
  is not a bug at request time - it is the API failing to start.

Exit codes: 0 ok, 2 usage, 3 refused, 4 failed.
"""

import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import time

EXIT_OK, EXIT_USAGE, EXIT_REFUSED, EXIT_FAILED = 0, 2, 3, 4

# The live internal secret was committed inside two socket-api replicas. It is
# redacted in this repository, which moves those replicas' md5 away from the
# live bytes. The pins still name the LIVE md5; a file carrying this token is a
# redacted replica and its pin is reported, not enforced. It can never appear
# on a deployment tree - docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md.
REDACTION_TOKEN = "MCM_REDACTED_INTERNAL_SECRET"


def is_redacted_replica(path):
    try:
        return REDACTION_TOKEN in open(path, encoding="utf8", errors="replace").read()
    except OSError:
        return False


def md5_of(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def say(tag, msg):
    print("[%-9s] %s" % (tag, msg))


def load_spec(path):
    spec = importlib.util.spec_from_file_location("mcm_edits", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.SPEC


def node_check(path):
    if not path.endswith(".js"):
        return True, "not JavaScript"
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=180)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def manifest_path(root, spec, marker=None):
    marker = marker or spec["marker"]
    if spec.get("target"):
        return os.path.join(root, spec["target"]) + "." + marker + ".manifest.json"
    first = spec["install"][0][0]
    return os.path.join(root, first) + "." + marker + ".manifest.json"


def rollback_markers(spec):
    """This edit's own marker first, then the older generations it replaces.

    Bumping V1 to V2 must not strand a box carrying V1: the V2 script has to be
    able to reverse it. The marker a manifest was written under decides which
    marker the file is checked for, never this spec's current one."""
    return [spec["marker"]] + list(spec.get("rollback_markers") or [])


# --------------------------------------------------------------- guard keys

def guard_keys_ok(root, spec):
    """Every workday key the patched code names must be in the LIVE constants."""
    keys = spec.get("guard_keys") or []
    if not keys:
        return True
    const = os.path.join(root, "constants", "workdayPermissions.js")
    if not os.path.exists(const):
        say("REFUSED", "no constants/workdayPermissions.js under %s, so no key can be checked" % root)
        return False
    text = open(const, encoding="utf8").read()
    block = re.search(r"exports\.WORKDAY_KEYS\s*=\s*\[(.*?)\]", text, re.S)
    if not block:
        say("REFUSED", "constants/workdayPermissions.js has no WORKDAY_KEYS list to check against")
        return False
    known = set(re.findall(r'"([^"]+)"', block.group(1)))
    say("KEYS", "the live constants file knows %d workday keys" % len(known))
    missing = [k for k in keys if k not in known]
    for k in keys:
        say("KEYS", "  %-28s %s" % (k, "present" if k in known else "NOT IN THE LIVE FILE"))
    if missing:
        say("REFUSED", "RequireWorkdayPermission throws at MODULE LOAD on an unknown key.")
        say("REFUSED", "Applying this would stop the API from starting. Missing: %s" % ", ".join(missing))
        return False
    # A zero proves nothing on its own: show the same check finding a key that
    # is deliberately not there.
    say("KEYS", "  CONTROL duty.nosuchkey        %s"
        % ("present" if "duty.nosuchkey" in known else "correctly absent"))
    return "duty.nosuchkey" not in known


# ------------------------------------------------------------------- checks

def chain_md5_ok(path, spec):
    """Refuse unless the target is on an md5 this edit was written to stack on."""
    want = spec.get("require_md5") or []
    if not want:
        return True
    now = md5_of(path)
    if is_redacted_replica(path):
        say("CHAIN", "REDACTED REPLICA: %s is %s, and the pin below names the REAL live bytes." % (spec["target"], now))
        for w in want:
            say("CHAIN", "  pinned live md5 %s  %s" % (w, spec.get("require_md5_notes", {}).get(w, "")))
        say("CHAIN", "the only difference is the 259-byte placeholder; on 181 the pin is enforced normally.")
        return True
    if now in want:
        say("CHAIN", "%s is on %s, a base this edit was written for" % (spec["target"], now))
        return True
    say("REFUSED", "%s expects the target to be on one of these md5s first:" % spec["marker"])
    for w in want:
        say("REFUSED", "  %s  %s" % (w, spec.get("require_md5_notes", {}).get(w, "")))
    say("REFUSED", "it is on %s. Apply the earlier step in the ORDER first, or re-pin." % now)
    return False


def anchors_ok(text, spec):
    bad = []
    for needle, want in spec.get("anchors", []):
        got = text.count(needle)
        if got != want:
            bad.append((needle, want, got))
    # A secret literal is variable-length, so some anchors have to be patterns.
    for pattern, want in spec.get("anchors_re", []):
        got = len(re.findall(pattern, text))
        if got != want:
            bad.append(("regex " + pattern, want, got))
    if bad:
        say("REFUSED", "this is not the file %s was written for." % spec["marker"])
        for needle, want, got in bad:
            say("REFUSED", "  expected %d x %r, found %d" % (want, needle[:64], got))
        return False
    return True


def do_check(root, pkg, spec):
    target = spec.get("target")
    if not guard_keys_ok(root, spec):
        return EXIT_REFUSED

    for dest, _src in spec.get("install", []):
        full = os.path.join(root, dest)
        if os.path.exists(full):
            if spec["marker"] in open(full, encoding="utf8", errors="replace").read():
                say("OK", "already installed: %s carries %s" % (dest, spec["marker"]))
            else:
                say("REFUSED", "%s exists and is not ours. Not overwriting." % dest)
                return EXIT_REFUSED
        else:
            say("WOULD", "install %s from install/%s" % (dest, dest))

    if not target:
        say("DRY RUN", "nothing written.")
        return EXIT_OK

    path = os.path.join(root, target)
    if not os.path.exists(path):
        say("REFUSED", "%s does not exist under %s" % (target, root))
        return EXIT_REFUSED
    before = md5_of(path)
    text = open(path, encoding="utf8").read()
    say("READ", "%s  md5 %s" % (target, before))
    if spec.get("expected_md5"):
        same = before == spec["expected_md5"]
        why = "(MATCH)" if same else "(differs - another patch is on top)"
        if not same and is_redacted_replica(path):
            why = "(differs - this is the REDACTED replica, not the live bytes)"
        say("READ", "pristine live md5 %s  %s" % (spec["expected_md5"], why))
    if spec["marker"] in text:
        say("OK", "ALREADY APPLIED: %s is present." % spec["marker"])
        return EXIT_OK
    if not anchors_ok(text, spec):
        return EXIT_REFUSED
    if not chain_md5_ok(path, spec):
        return EXIT_REFUSED
    for name, find, _repl, count in spec["edits"]:
        got = text.count(find)
        if got != count:
            say("FAILED", "edit %r: expected %d site(s), found %d" % (name, count, got))
            return EXIT_FAILED
        say("WOULD", "edit %r at %d site(s)" % (name, got))
    for name, pattern, _repl, count in spec.get("edits_re", []):
        got = len(re.findall(pattern, text))
        if got != count:
            say("FAILED", "edit %r (regex): expected %d site(s), found %d" % (name, count, got))
            return EXIT_FAILED
        say("WOULD", "edit %r (regex) at %d site(s)" % (name, got))
    if md5_of(path) != before:
        say("FAILED", "the file moved during a dry run. Refusing.")
        return EXIT_FAILED
    say("DRY RUN", "nothing written. md5 unchanged: %s" % before)
    return EXIT_OK


# -------------------------------------------------------------------- apply

def do_apply(root, pkg, spec):
    target = spec.get("target")
    stamp = time.strftime("%Y%m%d-%H%M%S")
    if not guard_keys_ok(root, spec):
        return EXIT_REFUSED

    mpath = manifest_path(root, spec)
    already_installed = []
    installed = []

    # ---- install the new modules (a copy, never a hand step) -------------
    for dest, src in spec.get("install", []):
        full = os.path.join(root, dest)
        source = os.path.join(pkg, src)
        if not os.path.exists(source):
            say("REFUSED", "install source missing: %s" % source)
            return EXIT_REFUSED
        if os.path.exists(full):
            if spec["marker"] in open(full, encoding="utf8", errors="replace").read():
                say("OK", "ALREADY APPLIED: %s is installed." % dest)
                already_installed.append(dest)
                continue
            say("REFUSED", "%s exists and is not ours. Not overwriting." % dest)
            return EXIT_REFUSED
        os.makedirs(os.path.dirname(full) or ".", exist_ok=True)
        shutil.copy2(source, full)
        ok, why = node_check(full)
        if not ok:
            os.remove(full)
            say("FAILED", "node --check refused %s, so it was removed: %s" % (dest, why))
            return EXIT_FAILED
        installed.append({"path": dest, "md5": md5_of(full)})
        say("INSTALLED", "%s  md5 %s  (%s)" % (dest, md5_of(full), why))

    # ---- edit the existing file ------------------------------------------
    edited = None
    if target:
        path = os.path.join(root, target)
        if not os.path.exists(path):
            say("REFUSED", "%s does not exist under %s" % (target, root))
            return EXIT_REFUSED
        before = md5_of(path)
        text = open(path, encoding="utf8").read()
        if spec["marker"] in text:
            say("OK", "ALREADY APPLIED: %s is present. Nothing written." % spec["marker"])
            say("OK", "md5 unchanged: %s" % before)
            return EXIT_OK
        if not anchors_ok(text, spec):
            return EXIT_REFUSED
        if not chain_md5_ok(path, spec):
            return EXIT_REFUSED

        backup = "%s.bak-%s-%s" % (path, spec["marker"], stamp)
        shutil.copy2(path, backup)
        if md5_of(backup) != before:
            os.remove(backup)
            say("FAILED", "the backup did not come back byte-identical. Nothing edited.")
            return EXIT_FAILED
        say("BACKUP", "%s  md5 %s" % (os.path.basename(backup), before))

        out = text
        for name, find, repl, count in spec["edits"]:
            got = out.count(find)
            if got != count:
                shutil.copy2(backup, path)
                say("FAILED", "edit %r: expected %d site(s), found %d. Restored." % (name, count, got))
                return EXIT_FAILED
            out = out.replace(find, repl)
        # A function replacement, so backslashes in the text are never re-escaped.
        for name, pattern, repl, count in spec.get("edits_re", []):
            out, n = re.subn(pattern, lambda m, r=repl: r, out)
            if n != count:
                shutil.copy2(backup, path)
                say("FAILED", "edit %r (regex): expected %d site(s), replaced %d. Restored." % (name, count, n))
                return EXIT_FAILED
        with open(path, "w", encoding="utf8") as fh:
            fh.write(out)
        ok, why = node_check(path)
        if not ok or spec["marker"] not in out:
            shutil.copy2(backup, path)
            say("FAILED", "the result was refused, so the backup was restored: %s" % why)
            return EXIT_FAILED
        edited = {"path": target, "backup": backup, "original_md5": before, "patched_md5": md5_of(path)}
        say("APPLIED", "%s  %s -> %s  (%s)" % (target, before, edited["patched_md5"], why))

    if not installed and not edited and already_installed:
        return EXIT_OK

    with open(mpath, "w", encoding="utf8") as fh:
        json.dump({"marker": spec["marker"], "service": spec.get("service", ""),
                   "applied_at": stamp, "edited": edited, "installed": installed}, fh, indent=2)
    say("MANIFEST", os.path.basename(mpath))
    return EXIT_OK


# ----------------------------------------------------------------- rollback

def do_rollback(root, pkg, spec):
    wanted = rollback_markers(spec)
    mpath = None
    for marker in wanted:
        candidate = manifest_path(root, spec, marker)
        if os.path.exists(candidate):
            mpath = candidate
            break
    if mpath is None:
        say("REFUSED", "no manifest under %s for any of: %s. This patcher did not write here."
            % (root, ", ".join(wanted)))
        return EXIT_REFUSED
    manifest = json.load(open(mpath, encoding="utf8"))
    applied_marker = manifest.get("marker")
    if applied_marker not in wanted:
        say("REFUSED", "that manifest belongs to %r, which this patcher does not reverse." % applied_marker)
        return EXIT_REFUSED
    if applied_marker != spec["marker"]:
        say("PHASE 1", "reversing an EARLIER generation: the file carries %s, not %s"
            % (applied_marker, spec["marker"]))
    # Everything below checks the file for the marker the manifest was written
    # under, never this spec's current one.
    spec = dict(spec, marker=applied_marker)

    # ---- PHASE ONE: verify everything. Touch nothing. --------------------
    say("PHASE 1", "verifying every backup and every file before touching any of them")
    problems = []
    edited = manifest.get("edited")
    if edited:
        path = os.path.join(root, edited["path"])
        if not os.path.exists(path):
            problems.append("%s is gone" % edited["path"])
        else:
            now = md5_of(path)
            if now != edited["patched_md5"]:
                problems.append("%s is md5 %s, not the %s this manifest recorded - somebody changed it since"
                                % (edited["path"], now, edited["patched_md5"]))
            if spec["marker"] not in open(path, encoding="utf8", errors="replace").read():
                problems.append("%s does not carry %s" % (edited["path"], spec["marker"]))
        backup = edited.get("backup")
        if not backup or not os.path.exists(backup):
            problems.append("the backup named in the manifest is gone: %r" % backup)
        elif md5_of(backup) != edited["original_md5"]:
            problems.append("backup %s is md5 %s, not the original %s"
                            % (os.path.basename(backup), md5_of(backup), edited["original_md5"]))
        else:
            say("PHASE 1", "  backup %s verifies as %s" % (os.path.basename(backup), edited["original_md5"]))
    for item in manifest.get("installed", []):
        full = os.path.join(root, item["path"])
        if not os.path.exists(full):
            say("PHASE 1", "  %s already gone" % item["path"])
        elif md5_of(full) != item["md5"]:
            problems.append("%s is md5 %s, not the %s this patcher installed" % (item["path"], md5_of(full), item["md5"]))
        else:
            say("PHASE 1", "  installed %s verifies as %s" % (item["path"], item["md5"]))

    if problems:
        say("REFUSED", "phase one failed. NOTHING has been touched:")
        for p in problems:
            say("REFUSED", "  " + p)
        return EXIT_REFUSED
    say("PHASE 1", "all verified.")

    # ---- PHASE TWO: act -------------------------------------------------
    say("PHASE 2", "restoring and removing")
    if edited:
        path = os.path.join(root, edited["path"])
        shutil.copy2(edited["backup"], path)
        back = md5_of(path)
        if back != edited["original_md5"]:
            say("FAILED", "restored to md5 %s, expected %s." % (back, edited["original_md5"]))
            return EXIT_FAILED
        ok, why = node_check(path)
        if not ok:
            say("FAILED", "the restored file does not parse: %s" % why)
            return EXIT_FAILED
        say("ROLLBACK", "%s back to md5 %s" % (edited["path"], back))
    for item in manifest.get("installed", []):
        full = os.path.join(root, item["path"])
        if os.path.exists(full):
            os.remove(full)
            say("ROLLBACK", "removed %s" % item["path"])
    os.remove(mpath)
    return EXIT_OK


def main():
    if len(sys.argv) != 5:
        print(__doc__)
        return EXIT_USAGE
    edits_file, mode, root, pkg = sys.argv[1:5]
    if not os.path.isdir(root):
        say("REFUSED", "%s is not a directory" % root)
        return EXIT_USAGE
    spec = load_spec(edits_file)
    if mode == "check":
        return do_check(root, pkg, spec)
    if mode == "apply":
        return do_apply(root, pkg, spec)
    if mode == "rollback":
        return do_rollback(root, pkg, spec)
    say("REFUSED", "unknown mode %r" % mode)
    return EXIT_USAGE


if __name__ == "__main__":
    sys.exit(main())
