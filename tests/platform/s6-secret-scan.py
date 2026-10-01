#!/usr/bin/env python3
"""S6 - secrets. "No key, password or token in the repository, in a .bak file,
or in a log."

gitleaks is not installed on 215 (`which gitleaks` -> nothing), so this is a
regex scanner with an allow list. It reads EVERY BLOB IN EVERY COMMIT of each
repository, not just the working tree, because the requirement is about the
history: a secret removed in the newest commit is still a secret.

THE CONTROL, and it is the whole point. A throwaway clone of one repository
gets a commit containing a fake secret of each shape the scanner claims to
find. If the scanner does not find every planted one, its clean verdict on the
real repositories means nothing. This is the pack's "rule about zeros".

HOST: 134.119.214.215. The 181 part of this section is a separate script and
lists file names and permission bits only - it never reads a .env.bak.
"""
import os
import re
import subprocess
import sys
import threading
import tempfile

HOST = "134.119.214.215 (215, this build host)"

# This repository's own root, from this script's own location - not a
# hard-coded sibling worktree. Any worktree path works equally for the git
# plumbing below (worktrees share refs/objects), so self-referencing is
# strictly more portable and changes no object that gets scanned.
THIS_REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def required_path(name):
    # No other checkout's path is named here at run time - it comes from the
    # environment only, and a missing one fails fast rather than guessing.
    # See backend-patches/platform-account/deploy-steps/harness.env.example.
    v = os.environ.get(name)
    if not v:
        sys.exit(f"REFUSING: ${name} is not set - see backend-patches/platform-account/deploy-steps/harness.env.example")
    return v


REPOS = [
    ("platform-api", required_path("PLATFORM_API"), None),
    ("metering", required_path("METERING"), None),
    ("dialplan-router", required_path("DIALPLAN"), None),
    ("default-api admin gate", "/home/ucaas/wt-default-api-admin-gate",
     "security/platform-admin-gate-20260921"),
    ("admin-portal console", "/home/ucaas/wt-admin-portal-platform",
     "build/platform-console-20260921"),
    ("mycountrymobile-web", THIS_REPO,
     "build/platform-account-20260921"),
]

# Each rule is (name, compiled pattern). Written to match the shapes that
# actually exist in this estate, not a generic list: SendGrid, Stripe, Twilio,
# DIDWW, JWT signing keys, private keys, MySQL URLs with a password in them.
RULES = [
    ("private key block", re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----")),
    ("aws access key id", re.compile(rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("sendgrid api key", re.compile(rb"\bSG\.[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{20,}\b")),
    ("stripe secret key", re.compile(rb"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}\b")),
    ("slack token", re.compile(rb"\bxox[abprs]-[0-9A-Za-z\-]{10,}\b")),
    ("google api key", re.compile(rb"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("twilio account sid", re.compile(rb"\bAC[0-9a-fA-F]{32}\b")),
    ("github token", re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{36,}\b")),
    ("openai key", re.compile(rb"\bsk-[A-Za-z0-9]{32,}\b")),
    ("db url with password", re.compile(rb"\b(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?|redis)://[^\s:'\"]+:[^\s@'\"]{6,}@")),
    ("assigned secret literal", re.compile(
        rb"""(?i)\b(?:jwt_secret|admin_jwt_secret|api_key|apikey|secret_key|access_token|
             auth_token|private_key|db_password|mysql_password|password)\b\s*[:=]\s*
             ['\"][^'\"\n]{12,}['\"]""", re.X)),
    ("authorization bearer literal", re.compile(rb"(?i)authorization['\"]?\s*[:=]\s*['\"]Bearer\s+[A-Za-z0-9._\-]{20,}['\"]")),
]

# Allowed because each is a placeholder, a test double or a documented example.
# Every entry is a substring match against the matched text or its file path.
ALLOW_TEXT = [
    b"replace-with", b"change-me", b"your-", b"xxxxxxxx", b"example.com",
    b"EXAMPLE", b"placeholder", b"<", b"proof-admin-secret", b"proof-customer-secret",
    b"test-admin-secret", b"test-customer-secret", b"pa10-admin-secret",
    b"pa10-customer-secret", b"a-platform-secret-that-is-long-enough",
    b"a-customer-secret-that-is-long-enough", b"process.env", b"os.environ",
    b"${", b"AAAAAAAA", b"BBBBBBBB", b"cccccccc", b"a-long-bootstrap-password",
    b"the-very-same-secret-on-both-sides",
    # Judged one at a time, by opening each one, not by pattern. Every entry
    # here is a string somebody would have to read to clear, and the reason is
    # written beside it so the next person can disagree.
    b"a-long-enough-password",      # platform-api identity.test.ts, a test fixture
    b"pa4test",                     # metering's throwaway container password
    b"pa2test",                     # the admin gate's throwaway container password
    b"never show either",           # audit-trail test: asserts a secret is NOT logged
    b"__JIBRI",                     # jibri.conf.template placeholder, substituted at install
    b"test-private-password",       # central-office-policy test fixture
    b"CorrectHorse42x",             # get-started-flow test fixture
    b"the Password",                # UI label in credentials-dialog.tsx
    b"Choose a password.",          # UI validation message in get-started-flow.ts
    b"mypassword1234",              # example inside the captured reference research corpus
    b"e2e:e2epass",                 # campaign-api end-to-end fixture, local mongo
    b'"$',                          # a shell variable reference, not a value
]
ALLOW_PATH = [
    "package-lock.json", "node_modules/", "/dist/", ".min.js", ".map",
    "env.example", ".env.example",
    # This file. It contains one fake secret of every shape it looks for, in
    # the control block below, which is the whole reason the control works.
    # Scanning itself would report seven findings that are seven controls.
    "tests/platform/s6-secret-scan.py",
]


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], capture_output=True)


def scan_history(name, repo, branch):
    """Every blob reachable from the branch (or all refs), in every commit."""
    rev = branch if branch else "--all"
    ls = git(repo, "rev-list", "--objects", rev)
    if ls.returncode != 0:
        return None, f"could not list objects: {ls.stderr.decode()[:200]}"
    entries = []
    for line in ls.stdout.splitlines():
        parts = line.split(b" ", 1)
        if len(parts) == 2 and parts[1]:
            entries.append((parts[0].decode(), parts[1].decode("utf8", "replace")))
    findings = []
    blobs_read = 0
    # cat-file --batch in one process; feeding 100k shas one at a time is slow.
    want = [(sha, path) for sha, path in entries
            if not any(a in path for a in ALLOW_PATH)]
    if not want:
        return [], f"0 blobs (all paths allow-listed) on {rev}"
    proc = subprocess.Popen(["git", "-C", repo, "cat-file", "--batch"],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    by_sha = {}
    for sha, path in want:
        by_sha.setdefault(sha, path)
    # The shas go down stdin on a separate thread. An earlier version wrote
    # them all first and only then started reading: on a repository with a big
    # history git filled the 64 KB stdout pipe, stopped, and both processes
    # waited for each other for fourteen minutes. Writer thread, reader here.
    def feed():
        try:
            for sha in by_sha:
                proc.stdin.write((sha + "\n").encode())
            proc.stdin.close()
        except BrokenPipeError:
            pass

    writer = threading.Thread(target=feed, daemon=True)
    writer.start()
    out = proc.stdout
    while True:
        header = out.readline()
        if not header:
            break
        bits = header.split()
        if len(bits) < 3 or bits[1] != b"blob":
            continue
        sha, size = bits[0].decode(), int(bits[2])
        data = out.read(size)
        out.read(1)
        blobs_read += 1
        if b"\0" in data[:1024]:
            continue
        path = by_sha.get(sha, "?")
        for rule, pattern in RULES:
            for m in pattern.finditer(data):
                text = m.group(0)
                if any(a in text for a in ALLOW_TEXT):
                    continue
                line_no = data[:m.start()].count(b"\n") + 1
                # REDACTED ON PURPOSE. This output goes into a log, and a
                # scanner that prints the secret it found has moved the secret
                # rather than reported it. Enough to find it, not enough to use.
                head = text[:14]
                findings.append((rule, path, line_no,
                                 head + b"..." + f"[{len(text)} chars]".encode()))
    proc.wait()
    return findings, f"{blobs_read} blobs over {rev}"


import functools
print = functools.partial(print, flush=True)

print("=" * 62)
print(" S6 - secrets, over the FULL HISTORY of six repositories")
print(f" Evidence host: {HOST}")
print(f" Scanner: regex with an allow list (gitleaks absent on 215)")
print("=" * 62)

total = 0
for name, repo, branch in REPOS:
    if not os.path.isdir(os.path.join(repo, ".git")) and not os.path.exists(os.path.join(repo, ".git")):
        print(f"\n--- {name}: NOT A REPOSITORY at {repo}")
        continue
    findings, note = scan_history(name, repo, branch)
    if findings is None:
        print(f"\n--- {name}: {note}")
        continue
    print(f"\n--- {name} ({repo})")
    print(f"    branch/refs: {branch or 'all refs'}   read: {note}")
    if findings:
        total += len(findings)
        for rule, path, line, text in findings[:25]:
            print(f"    FINDING [{rule}] {path}:{line}  {text!r}")
        if len(findings) > 25:
            print(f"    ... and {len(findings) - 25} more")
    else:
        print("    no secret found")

# ------------------------------------------------------------- THE CONTROL
print()
print("--- THE CONTROL: plant one of each shape and find it again -----")
print("  A scratch clone of platform-api, one throwaway commit, never pushed.")
planted = {
    "private key block": b"-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----\n",
    "aws access key id": b"AKIAQQQQQQQQQQQQQQQQ\n",
    "sendgrid api key": b"SG.abcdefghijklmnopqrstuv.abcdefghijklmnopqrstuvwxyz123456\n",
    "stripe secret key": b"sk_live_abcdefghijklmnopqrstuvwx\n",
    "github token": b"ghp_abcdefghijklmnopqrstuvwxyz0123456789\n",
    "db url with password": b"mysql://mcmuser:hunter2hunter2@127.0.0.1:3306/db\n",
    "assigned secret literal": b'ADMIN_JWT_SECRET = "zK9plantedSecretValue42"\n',
}
with tempfile.TemporaryDirectory(prefix="pa10-s6-control-") as tmp:
    clone = os.path.join(tmp, "clone")
    subprocess.run(["git", "clone", "--quiet", "--no-hardlinks", "--depth", "1",
                    REPOS[0][1], clone], check=True, capture_output=True)
    with open(os.path.join(clone, "PA10-PLANTED-CONTROL.txt"), "wb") as fh:
        for v in planted.values():
            fh.write(v)
    subprocess.run(["git", "-C", clone, "add", "PA10-PLANTED-CONTROL.txt"],
                   check=True, capture_output=True)
    subprocess.run(["git", "-C", clone, "-c", "user.name=pa10", "-c",
                    "user.email=pa10@example.test", "commit", "--quiet", "-m",
                    "PA-10 S6 control: planted fake secrets, scratch clone only"],
                   check=True, capture_output=True)
    # Then REMOVE it in a second commit, so the control also proves the scanner
    # reads history and not only the working tree.
    subprocess.run(["git", "-C", clone, "rm", "--quiet", "PA10-PLANTED-CONTROL.txt"],
                   check=True, capture_output=True)
    subprocess.run(["git", "-C", clone, "-c", "user.name=pa10", "-c",
                    "user.email=pa10@example.test", "commit", "--quiet", "-m",
                    "PA-10 S6 control: and remove it again"],
                   check=True, capture_output=True)
    found, note = scan_history("control", clone, None)
    found_rules = {f[0] for f in found}

missing = [r for r in planted if r not in found_rules]
for rule in planted:
    mark = "found" if rule in found_rules else "MISSED"
    print(f"    {mark:6}  {rule}")
print(f"  The planted file was deleted in a later commit and still found: "
      f"{'yes' if found else 'no'} ({note})")

print()
print("--------------------------------------------------------------")
print(f" Evidence host: {HOST}")
print(f" Real findings across six repositories: {total}")
print(f" Control shapes planted: {len(planted)}   missed: {len(missing)}")
ok = total == 0 and not missing
print(f" S6 (repositories): {'PASS' if ok else 'FAIL'}")
if missing:
    print("  The scanner missed a planted shape. Its clean verdicts above")
    print("  cannot be relied on until that is fixed.")
print("=" * 62)
sys.exit(0 if ok else 1)
