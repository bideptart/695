#!/usr/bin/env bash
# Undoes exactly what the patcher recorded in platformgate-manifest.json, which
# is written even when the apply fails part way. HOST: 181 (reliablesite).
# Nothing is restarted here; the running process keeps the old code until a reload.
#
# D-PA2-2: the previous version guessed at a backup stamp and exited 1 without
# restoring anything if any one backup was missing, which is precisely the state
# a failed apply leaves behind.
set -euo pipefail

# Static cross-check, kept in plain text on purpose: the exact set of paths
# patch_platform_admin_gate.py can ever write. The manifest is still what
# drives the restore (correct - it records exactly what one real run did),
# but before touching a single file this list is checked against it in both
# directions, so a manifest naming something this patcher does not own is
# refused rather than acted on.
# controllers/CronController.js is deliberately absent: D-4 is withdrawn from
# this delivery (28 September) - see README.md. This patcher never touches it.
STATIC_ANCHORED_FILES=(
  "routers/Admin/index.js"
  "controllers/Admin/OrganisationController.js"
)
STATIC_MODULE_PATHS=(
  "platformGate"
)

DIST="${1:-/var/www/prod/default-api/dist}"
MANIFEST="$DIST/platformgate-manifest.json"

if [ ! -f "$MANIFEST" ]; then
  echo "ABORT: no manifest at $MANIFEST" >&2
  echo "Nothing was rolled back. If this tree was patched by an older bundle," >&2
  echo "restore the .bak-platformgate-* files by hand and remove platformGate/." >&2
  exit 1
fi

echo "host:     $(hostname)"
echo "dist:     $DIST"
echo "manifest: $MANIFEST"
python3 - "$DIST" "$MANIFEST" "${#STATIC_ANCHORED_FILES[@]}" "${STATIC_ANCHORED_FILES[@]}" "${STATIC_MODULE_PATHS[@]}" <<'PY'
import json, os, shutil, subprocess, sys

dist, manifest_path, n_files = sys.argv[1], sys.argv[2], int(sys.argv[3])
static_files = sys.argv[4:4 + n_files]
static_module = sys.argv[4 + n_files:]

m = json.load(open(manifest_path))
print("stamp:    %s   written %s" % (m["stamp"], m.get("written_at", "?")))

# 0. cross-check the manifest against the static list BEFORE touching anything.
# D-PA2-12: a subset manifest (a real partial apply) is accepted; only a file outside the static list refuses.
def entry_paths(entries, label):
    try:
        return [e["path"] for e in entries]
    except (TypeError, KeyError):
        print("REFUSED: manifest '%s' entries are malformed" % label, file=sys.stderr)
        sys.exit(1)

manifest_files = entry_paths(m.get("files", []), "files")
outside_static = sorted(set(manifest_files) - set(static_files))
if outside_static:
    print("REFUSED: the manifest names a file the static list does not own: %s"
          % ", ".join(outside_static), file=sys.stderr)
    sys.exit(1)

manifest_module_paths = entry_paths(m.get("module", []), "module")
for p in manifest_module_paths:
    if not any(p == s or p.startswith(s + "/") for s in static_module):
        print("REFUSED: the manifest names a module path the static list does not own: %s"
              % p, file=sys.stderr)
        sys.exit(1)
print("cross-check: manifest is a subset of the static file list")

problems = []

# 1. the edited files, back from their own recorded backups
for entry in m.get("files", []):
    target = os.path.join(dist, entry["path"])
    backup = os.path.join(dist, entry["backup"])
    if not os.path.isfile(backup):
        problems.append("missing backup for %s: %s" % (entry["path"], backup))
        continue
    shutil.copy2(backup, target)
    rc = subprocess.run(["node", "--check", target],
                        capture_output=True, text=True)
    if rc.returncode != 0:
        problems.append("restored %s does not parse: %s" % (entry["path"], rc.stderr.strip()))
        continue
    import hashlib
    got = hashlib.md5(open(target, "rb").read()).hexdigest()
    want = entry.get("md5_before")
    if want and got != want:
        problems.append("%s restored to %s, manifest recorded %s" % (entry["path"], got, want))
        continue
    print("restored: %-46s -> %s" % (entry["path"], got))

# 2. the module: remove what was new, put back what was replaced
for entry in m.get("module", []):
    target = os.path.join(dist, entry["path"])
    if entry.get("was_new"):
        if os.path.isdir(target):
            shutil.rmtree(target)
        elif os.path.exists(target):
            os.remove(target)
        print("removed:  %s" % entry["path"])
    else:
        backup = os.path.join(dist, entry["backup"]) if entry.get("backup") else None
        if not backup or not os.path.exists(backup):
            problems.append("missing module backup for %s" % entry["path"])
            continue
        if os.path.isdir(target):
            shutil.rmtree(target)
        elif os.path.exists(target):
            os.remove(target)
        if os.path.isdir(backup):
            shutil.copytree(backup, target)
        else:
            shutil.copy2(backup, target)
        print("restored: %s (from its pre-patch copy)" % entry["path"])

# 3. anything the apply staged and never renamed
for base, dirs, files in os.walk(dist):
    for name in list(files) + list(dirs):
        if name.endswith(".platformgate-staged"):
            p = os.path.join(base, name)
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
            print("cleaned:  %s" % os.path.relpath(p, dist))

if problems:
    print("")
    for p in problems:
        print("PROBLEM: %s" % p)
    sys.exit(1)
PY

rm -f "$MANIFEST"

# The marker must be gone. A zero here is only worth having with a control.
if grep -rl "MCM_PLATFORM_ADMIN_GATE_V1" "$DIST" --exclude='*.bak-platformgate-*' >/dev/null 2>&1; then
  echo "WARNING: the marker is still present under $DIST" >&2
  grep -rl "MCM_PLATFORM_ADMIN_GATE_V1" "$DIST" --exclude='*.bak-platformgate-*' >&2
  exit 1
fi
if ! grep -rl "adminRoute" "$DIST/routers/Admin/index.js" >/dev/null 2>&1; then
  echo "WARNING: the control failed - 'adminRoute' was not found either, so the" >&2
  echo "marker search proves nothing. Check the tree by hand." >&2
  exit 1
fi

echo "ROLLED BACK. The marker is gone; the control (adminRoute) is still found."
echo "The process still holds the old code until it is reloaded."
