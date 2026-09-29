"""Shared apply / rollback engine for the Stage-1 re-cuts on 104.131.68.96 (see README.md)."""

import glob
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import time


class Refused(Exception):
    pass


def md5_bytes(b):
    return hashlib.md5(b).hexdigest()


def md5_file(p):
    with open(p, "rb") as fh:
        return md5_bytes(fh.read())


def read(p):
    with open(p, encoding="utf-8") as fh:
        return fh.read()


def write(p, text):
    with open(p, "w", encoding="utf-8") as fh:
        fh.write(text)


def node_check(path):
    """node --check refuses a name that does not end .js, so check a scratch copy."""
    scratch = tempfile.mkdtemp(prefix="s1-check-")
    try:
        probe = os.path.join(scratch, "probe.js")
        shutil.copyfile(path, probe)
        r = subprocess.run(["node", "--check", probe], capture_output=True, text=True)
        return r.returncode == 0, (r.stderr or "").strip().splitlines()[-1:] or ["ok"]
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def installed_text(spec, rel):
    """An installed file is the payload plus the marker, so rollback can recognise it."""
    return read(spec.installs[rel]) + "\n/* %s */\n" % spec.marker


def edited(spec, rel, text):
    for old, new in spec.edits[rel]:
        n = text.count(old)
        if n != 1:
            raise Refused("%s: an anchor appears %d times, expected exactly 1 - these are not "
                          "the bytes this patcher was cut against" % (rel, n))
        text = text.replace(old, new, 1)
    return text


def later_marker(spec, rel, text):
    for marker, package in spec.later_markers.get(rel, []):
        if marker in text:
            return marker, package
    return None


def parse_args(argv):
    args = [a for a in argv if not a.startswith("--")]
    accepted = set()
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            accepted.add(argv[i + 1].strip().lower())
        elif a.startswith("--accept-md5="):
            accepted.add(a.split("=", 1)[1].strip().lower())
    args = [a for a in args if a.lower() not in accepted]
    known = {"--apply", "--rollback", "--check", "--accept-md5"}
    for a in argv:
        if a.startswith("--") and a.split("=", 1)[0] not in known:
            raise SystemExit(64)
    if len(args) != 1:
        raise SystemExit(64)
    return args[0], "--apply" in argv, "--rollback" in argv, accepted


def say(*parts):
    print(" ".join(str(p) for p in parts))


# ------------------------------------------------------------------ apply
def apply(spec, dist, write_it, accepted):
    say("target :", dist)
    say("marker :", spec.marker, "   mode:", "APPLY" if write_it else "DRY RUN (nothing is written)")
    paths = {rel: os.path.join(dist, rel) for rel in spec.edits}
    for rel, p in paths.items():
        if not os.path.isfile(p):
            raise Refused("missing file: %s" % p)
    texts = {rel: read(p) for rel, p in paths.items()}

    carrying = [rel for rel, t in texts.items() if spec.marker in t]
    installs_here = [rel for rel in spec.installs if os.path.isfile(os.path.join(dist, rel))]
    if len(carrying) == len(paths) and len(installs_here) == len(spec.installs):
        say("ALREADY APPLIED: %s is on every file. Nothing written." % spec.marker)
        for rel, p in paths.items():
            say("  %-55s md5 %s" % (rel, md5_file(p)))
        return 0
    if carrying:
        raise Refused("half-applied: %s is on %s but not on every file. Run the rollback first."
                      % (spec.marker, ", ".join(carrying)))

    for rel, p in paths.items():
        got = md5_file(p)
        if got in spec.accept_pre[rel] or got in accepted:
            say("  pin ok %-48s md5 %s" % (rel, got))
            continue
        late = later_marker(spec, rel, texts[rel])
        if late:
            raise Refused("%s carries %s (%s). That is an ORDERING mistake, not drift: roll that "
                          "step back first, apply this one, then re-apply it. Do NOT re-cut this "
                          "patcher." % (rel, late[0], late[1]))
        raise Refused("%s md5 is %s; this patcher accepts %s. The file has changed since the read "
                      "this was cut against. Re-read the live bytes before doing anything."
                      % (rel, got, " ".join(sorted(spec.accept_pre[rel]))))
    for rel in spec.installs:
        if os.path.exists(os.path.join(dist, rel)):
            raise Refused("%s already exists and does not come from this patcher" % rel)
    for rel, needed in list(spec.controls.items()) + list(spec.requires.items()):
        for c in needed:
            if c not in texts[rel]:
                raise Refused("%s: %r is missing - wrong file?" % (rel, c))

    new = {rel: edited(spec, rel, texts[rel]) for rel in paths}
    for rel, controls in spec.controls.items():
        for c in controls:
            if new[rel].count(c) != texts[rel].count(c):
                raise Refused("%s: the edit moved control %r" % (rel, c))
    if spec.postcheck:
        spec.postcheck(texts, new)
    for rel in paths:
        want = spec.expect_post.get(rel, {}).get(md5_bytes(texts[rel].encode("utf-8")))
        got = md5_bytes(new[rel].encode("utf-8"))
        if want and got != want:
            raise Refused("%s: the edit produced md5 %s, not the pinned %s" % (rel, got, want))
    for rel in paths:
        if spec.marker not in new[rel]:
            raise Refused("%s: the edit did not carry the marker" % rel)

    if not write_it:
        for rel in spec.installs:
            say("  would install %s (payload md5 %s)" % (rel, md5_file(spec.installs[rel])))
        for rel in paths:
            say("  would edit    %-48s -> md5 %s" % (rel, md5_bytes(new[rel].encode("utf-8"))))
        say("DRY RUN: the patch fits. Nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    done_installs, backups = [], {}
    try:
        # New files first: a controller that requires a missing helper will not load.
        for rel in spec.installs:
            dest = os.path.join(dist, rel)
            write(dest, installed_text(spec, rel))
            done_installs.append(dest)
            ok, why = node_check(dest)
            if not ok:
                raise RuntimeError("%s does not parse: %s" % (rel, why))
            say("INSTALLED", rel, "md5", md5_file(dest))
        for rel, p in paths.items():
            before = md5_file(p)
            b = "%s.bak-%s-%s" % (p, spec.marker, stamp)
            shutil.copy2(p, b)
            if md5_file(b) != before:
                raise RuntimeError("backup of %s did not come back byte-identical" % rel)
            backups[rel] = b
            write(p, new[rel])
            ok, why = node_check(p)
            if not ok:
                raise RuntimeError("%s does not parse after the edit: %s" % (rel, why))
            say("EDITED", rel, before, "->", md5_file(p))
            say("BACKUP", os.path.basename(b))
    except Exception as err:  # restore everything this run touched
        for rel, b in backups.items():
            shutil.copy2(b, paths[rel])
            os.remove(b)
        for dest in done_installs:
            if os.path.exists(dest):
                os.remove(dest)
        say("FAILED and restored:", err)
        return 4
    say("APPLIED %s. Nothing is live until default-api is reloaded (owner approval)." % spec.marker)
    return 0


# ------------------------------------------------------------------ rollback
def rollback(spec, dist, write_it, accepted):
    say("target :", dist)
    say("marker :", spec.marker, "   mode:", "ROLLBACK" if write_it else "ROLLBACK REPORT ONLY (nothing is written)")
    problems, plan_restore, plan_remove, already = [], {}, [], []
    for rel in spec.edits:
        p = os.path.join(dist, rel)
        if not os.path.isfile(p):
            problems.append("%s is missing" % rel)
            continue
        backups = sorted(glob.glob("%s.bak-%s-*" % (p, spec.marker)))
        live = md5_file(p)
        live_text = read(p)
        if spec.marker not in live_text:
            already.append(rel)  # nothing of this patch is on the live file, so there is nothing to undo
            continue
        if not backups:
            problems.append("%s carries %s but has no backup beside it" % (rel, spec.marker))
            continue
        b = backups[-1]
        bmd5 = md5_file(b)
        btext = read(b)
        if spec.marker in btext:
            problems.append("%s: backup %s already carries %s, so it is not the pre-patch file"
                            % (rel, os.path.basename(b), spec.marker))
            continue
        if bmd5 not in spec.accept_pre[rel] and bmd5 not in accepted:
            problems.append("%s: backup %s is md5 %s, not a pre-image this patcher accepts (%s)"
                            % (rel, os.path.basename(b), bmd5, " ".join(sorted(spec.accept_pre[rel]))))
            continue
        if live == bmd5:
            already.append(rel)
            continue
        # CA-Q13: the live file must be exactly what THIS patch made from THAT backup.
        try:
            expected = md5_bytes(edited(spec, rel, btext).encode("utf-8"))
        except Refused as err:
            problems.append(str(err))
            continue
        if live != expected and live not in accepted:
            late = later_marker(spec, rel, live_text)
            hint = (" It carries %s (%s): roll that back first." % late) if late else ""
            problems.append("%s: live file is %s, not the %s this patch produced from %s. Something "
                            "changed it after --apply, and rolling back would destroy that.%s Read it, "
                            "then re-run with --accept-md5 %s only if the difference is understood."
                            % (rel, live, expected, os.path.basename(b), hint, live))
            continue
        ok, why = node_check(b)
        if not ok:
            problems.append("%s: backup does not parse: %s" % (rel, why))
            continue
        plan_restore[rel] = b
    for rel in spec.installs:
        dest = os.path.join(dist, rel)
        if not os.path.exists(dest):
            continue
        if spec.marker not in read(dest):
            problems.append("%s exists but does not carry %s; this patcher did not install it" % (rel, spec.marker))
            continue
        live = md5_file(dest)
        want = md5_bytes(installed_text(spec, rel).encode("utf-8"))
        if live != want and live not in accepted:
            problems.append("%s: live file is %s, not the %s this patch installs (CA-Q13). Re-run with "
                            "--accept-md5 %s only if the difference is understood." % (rel, live, want, live))
            continue
        plan_remove.append(dest)
    if problems:
        say("REFUSED: phase one failed. Nothing was written:")
        for p in problems:
            say("   -", p)
        return 3
    if not plan_restore and not plan_remove:
        say("NOTHING TO ROLL BACK: every file is already its pre-patch self.")
        return 0
    for rel, b in plan_restore.items():
        say("PHASE 1 ok  %-48s <- %s" % (rel, os.path.basename(b)))
    for dest in plan_remove:
        say("PHASE 1 ok  remove %s" % os.path.relpath(dest, dist))
    if not write_it:
        say("REPORT ONLY. Re-run with --rollback --apply to restore.")
        return 0
    # Edited files first, installed files last, so no require() ever points at a missing file.
    for rel, b in plan_restore.items():
        p = os.path.join(dist, rel)
        shutil.copy2(b, p)
        if md5_file(p) != md5_file(b) or spec.marker in read(p):
            say("FAILED: %s did not come back as its backup" % rel)
            return 4
        say("RESTORED", rel, "md5", md5_file(p))
    for dest in plan_remove:
        os.remove(dest)
        say("REMOVED", os.path.relpath(dest, dist))
    say("ROLLED BACK %s. Reload default-api to put the old bytes in the running process." % spec.marker)
    return 0


class Spec:
    def __init__(self, marker, edits, accept_pre, installs=None, controls=None,
                 later_markers=None, postcheck=None, expect_post=None, requires=None):
        self.marker = marker
        self.edits = edits
        self.accept_pre = {k: set(v) for k, v in accept_pre.items()}
        self.installs = installs or {}
        self.controls = controls or {}
        self.later_markers = later_markers or {}
        self.postcheck = postcheck
        self.expect_post = expect_post or {}
        self.requires = requires or {}


def main(spec, argv):
    try:
        dist, write_it, do_rollback, accepted = parse_args(argv)
    except SystemExit:
        print("usage: %s <default-api dist> [--apply] [--rollback] [--accept-md5 <hex>]..." % sys.argv[0],
              file=sys.stderr)
        return 64
    try:
        if do_rollback:
            return rollback(spec, dist, write_it, accepted)
        return apply(spec, dist, write_it, accepted)
    except Refused as err:
        say("REFUSED:", err)
        say("Nothing was written.")
        return 3
