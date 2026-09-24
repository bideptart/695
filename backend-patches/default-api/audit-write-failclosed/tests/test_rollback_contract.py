"""CA-B5 / CA-Q13 rollback contract: a foreign edit to a patched LIVE file is refused, never overwritten."""
import hashlib, os, shutil, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__))
PATCHER = os.path.join(HERE, "..", "patch_audit_write_failclosed.py")
PRISTINE = os.path.join(HERE, "fixtures", "pristine")
TARGET = "services/AuditLogService.js"
passed, failures = 0, []
def eq(name, got, want):
    global passed
    if got == want: passed += 1
    else: failures.append("%s: got %r, want %r" % (name, got, want))
def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()
def run(root, *flags): return subprocess.run([sys.executable, PATCHER, root] + list(flags), capture_output=True, text=True)
root = tempfile.mkdtemp(prefix="awf-rb-")
try:
    shutil.copytree(PRISTINE, root, dirs_exist_ok=True)
    t = os.path.join(root, TARGET); base = md5(t)
    eq("0 apply exit 0", run(root, "--apply").returncode, 0); patched = md5(t)
    eq("1 rollback --apply restores byte-identical", (run(root, "--rollback", "--apply").returncode, md5(t)), (0, base))
    eq("2 second rollback is a quiet exit 0", run(root, "--rollback", "--apply").returncode, 0)
    m0 = os.stat(t).st_mtime_ns; time.sleep(0.01); run(root, "--rollback", "--apply")
    eq("2 and writes nothing (mtime)", os.stat(t).st_mtime_ns, m0)
    for b in [x for x in os.listdir(os.path.dirname(t)) if x.startswith("AuditLogService.js.bak-")]: os.remove(os.path.join(os.path.dirname(t), b))
    eq("3 re-apply exit 0", run(root, "--apply").returncode, 0)
    with open(t, "a", encoding="utf8") as fh: fh.write("\n// another lane's edit\n")
    foreign = md5(t); r = run(root, "--rollback", "--apply")
    eq("4 foreign-edited live file refused exit 3", r.returncode, 3)
    eq("4 live file untouched", md5(t), foreign)
    eq("4 refusal names the live md5", foreign in r.stdout, True)
    eq("5 --accept-md5 <live> restores", (run(root, "--rollback", "--apply", "--accept-md5", foreign).returncode, md5(t)), (0, base))
    eq("6 report-only rollback writes nothing", (run(root, "--rollback").returncode, md5(t)), (0, base))
    # control: tampered backup still refused
    run(root, "--apply"); bk = sorted(x for x in os.listdir(os.path.dirname(t)) if x.startswith("AuditLogService.js.bak-"))[-1]
    with open(os.path.join(os.path.dirname(t), bk), "a") as fh: fh.write("\n# tampered\n")
    cur = md5(t); r = run(root, "--rollback", "--apply")
    eq("7 control: tampered backup refused exit 3", (r.returncode, md5(t)), (3, cur))
finally:
    shutil.rmtree(root, ignore_errors=True)
print("audit-write-failclosed rollback contract: %d passed, %d failed" % (passed, len(failures)))
for f in failures: print("  FAIL", f)
sys.exit(1 if failures else 0)
