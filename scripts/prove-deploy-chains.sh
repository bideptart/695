#!/usr/bin/env bash
# Replay EVERY deploy chain in RC2 against a replica of the live bytes, forward
# and then in exact reverse, and fail if any md5 does not land where this
# release says it will.
#
# THIS IS THE SCRIPT THE OWNER'S DEVELOPER RE-RUNS ON DEPLOY DAY, after
# re-reading 181 and re-cutting the pins (scripts/recut-pins-for-deploy-day.md).
# It contacts no host, installs nothing and restarts nothing. Every byte it
# touches is under a throwaway directory.
#
#   bash scripts/prove-deploy-chains.sh              # full run
#   bash scripts/prove-deploy-chains.sh <work-dir>   # keep the replica to look at
#   MCM_LIVE=<dir> bash scripts/prove-deploy-chains.sh
#                                                    # a different dated live copy
#
# Exit 0 only if every check passed. Any mismatch is exit 1.
#
# THE REPLICA. `backend-patches/live-bytes-181/<stamp>/` is a dated read-only
# copy of 181, laid out as the host's own absolute paths. It does not hold every
# file default-api's dist contains, so the 156-file closure shipped with
# c12-service-half is the base and the dated copy is laid OVER it. Where both
# have a path they must agree, and this checks that rather than assuming it.
#
# WHAT IT NOW COVERS. Until RC2 phase 5 this script left the socket-api and
# esl-manager chains out, because e14/e15 were being revised. They are V2 now
# and e16-e25 are merged, so both ladders are replayed here:
#   §1b  socket-api   e09 -> e14 V2 -> e16 -> e18 -> e31 -> e21 -> e22 -> e23
#                         -> e26 -> e27 -> e30
#   e31 (24 Sep 2026) inserts BETWEEN e18 and e21: the in-call audit hop. e21's
#   require_md5 was re-measured onto e31's output the same day.
#   §1c  esl-manager  e10 -> e15 V2 -> e17 -> e19
#   §1d  the two D-R2 log fixes, e28 (chat-api) and e29 (default-api), on the
#        00:00 22 Sep read. They chain on nothing and are a different service
#        each, but they must land BEFORE the rotation - see the README §4.1.
# both rolled back in exact reverse with the rest. §1b's md5s are REDACTED
# md5s: the live internal service secret was compiled into socket-api's bundle,
# so every committed replica carries a same-length placeholder instead (§0c).
# Each edit names BOTH generations in `require_md5` — the live bytes the
# patcher must accept on the host and the redacted replica the harness patches
# — so nothing here is a relaxed pin. The LIVE ladder is in
# docs/DEPLOY-CHAINS-RC2-2026-09-21.md.
# The switch chain has its own replica and its own runner (section 5 below).

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
BP="$ROOT/backend-patches"

# AUDIT D-A9. `WORK="${1:-$(mktemp -d ...)}"` was unchecked, and `set -u` does
# not help: a command substitution that FAILS yields an empty string, not an
# unset variable. With TMPDIR pointing at a directory that did not exist, this
# script created /logs /tree /original /module-load and 733 unpacked live-byte
# files at the FILESYSTEM ROOT of the build host, and still reported 202 checks
# passed. Every guard below exists because of that run.
if [ "$#" -ge 1 ]; then
  WORK="$1"
else
  WORK="$(mktemp -d -t prove-chains-XXXXXX || true)"
fi
refuse_work() {
  echo "REFUSED: $1" >&2
  echo "         Give an explicit work directory: bash scripts/prove-deploy-chains.sh <work-dir>" >&2
  exit 1
}
[ -n "${WORK:-}" ] || refuse_work "no work directory. mktemp produced nothing (a bad or full TMPDIR does this)."
case "$WORK" in
  /*) ;;
  *) WORK="$(pwd)/$WORK" ;;
esac
WORK="${WORK%/}"
[ -n "$WORK" ] || refuse_work "the work directory resolved to the filesystem root."
[ "$WORK" != "/" ] || refuse_work "the work directory is /. This script deletes and rewrites it."
[ -d "$WORK" ] || refuse_work "the work directory '$WORK' does not exist. Create it first, deliberately."
[ -w "$WORK" ] || refuse_work "the work directory '$WORK' is not writable."
# Never inside the tracked tree: a run would rewrite the repository it proves.
case "$WORK/" in
  "$ROOT"/*) refuse_work "the work directory '$WORK' is inside the repository at $ROOT." ;;
esac
# Every path derived from WORK must start with it, checked before any write.
under_work() { # under_work <path> — refuse anything that escapes the sandbox
  case "$1" in
    "$WORK"/*) : ;;
    *) echo "REFUSED: '$1' is not under the work directory '$WORK'." >&2; exit 1 ;;
  esac
}

LOGS="$WORK/logs"
R="$WORK/tree"
ORIG="$WORK/original"
# module-load-and-symbols.cjs CLEARS <work>/replica and builds its own there,
# so this replica is deliberately NOT called that.
MLWORK="$WORK/module-load"

# Two dated reads are used, and they are not the same shape. The FILE read is
# a loose tree laid out as 181's own absolute paths; the CLOSURE read is the
# whole dist as one tarball. Each is the newest of its kind.
# A dated read that covers only part of 181 carries a PARTIAL-READ file beside
# it, and is never chosen as the BASE. Without this rule a two-file read of one
# service sorts newest, wins the glob, and 59 files simply vanish from the
# replica - which reads as 59 packages that "are not on this host".
live_base() {
  local d
  for d in $(ls -1d "$BP"/live-bytes-181/*/var 2>/dev/null | sort -r); do
    [ -f "$(dirname "$d")/PARTIAL-READ" ] && continue
    printf '%s\n' "$d"; return
  done
}
LIVE="${MCM_LIVE:-$(live_base)}"
# An empty glob used to make `dirname` yield "." and the run carried on against
# the repository root, which is how 41 gitignored live files went unnoticed.
if [ -z "$LIVE" ]; then
  echo "REFUSED: no backend-patches/live-bytes-181/<stamp>/var read is on this disk." >&2
  echo "         The dated copies of 181 are what the replica is built from." >&2
  exit 1
fi
LIVE="$(dirname "${LIVE%/}")"

for d in "$LOGS" "$R" "$ORIG" "$MLWORK"; do under_work "$d"; done
# WORK itself is emptied, not removed: the caller created it and it was proven
# above to exist, to be writable, not to be /, and not to be inside the repo.
find "$WORK" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
mkdir -p "$LOGS" "$R" "$ORIG" "$MLWORK"

# `set -e` and pipefail cover the SET-UP above, where an unnoticed failure is
# how the replica ends up somewhere it should not be. They are switched off for
# the body, which deliberately runs patchers that exit 3 and counts the answer:
# under `set -e` the first proven refusal would end the run as a pass. `set -u`
# stays on throughout. Every path is still checked with under_work() before it
# is written or removed.
set +e +o pipefail

PASS=0
FAIL=0
note() { printf '%s\n' "$*"; }
head2() { note ""; note "==============================================================================="; note "  $*"; note "==============================================================================="; }
check() { # check <what> <expected> <got>
  if [ "$2" = "$3" ]; then printf '    PASS  %-56s %s\n' "$1" "$3"; PASS=$((PASS + 1));
  else printf '    FAIL  %-56s expected %s, got %s\n' "$1" "$2" "$3"; FAIL=$((FAIL + 1)); fi
}
# The same discipline as require_md5: a base is named OUTRIGHT, never relaxed.
# Several dated reads of one file can be in play at once, so a starting check
# may name more than one - each of them an exact file somebody measured.
check_any() { # check_any <what> "<md5> [<md5> ...]" <got>
  local w
  for w in $2; do
    if [ "$w" = "$3" ]; then printf '    PASS  %-56s %s\n' "$1" "$3"; PASS=$((PASS + 1)); return; fi
  done
  printf '    FAIL  %-56s expected one of [%s], got %s\n' "$1" "$2" "$3"; FAIL=$((FAIL + 1))
}
md5() { if [ -f "$1" ]; then md5sum "$1" | cut -d' ' -f1; else echo absent; fi; }
treeprint() { ( cd "$1" && find . -type f | sort | xargs md5sum 2>/dev/null | md5sum | cut -d' ' -f1 ); }

# ---------------------------------------------------------------------------
head2 "0. the replica, built from $(basename "$LIVE")"

if [ ! -d "$LIVE" ]; then
  note "  REFUSED: no dated live copy under backend-patches/live-bytes-181/"
  exit 1
fi

mkdir -p "$R/default-api/dist" "$R/tenant-api/dist" "$R/socket-api/dist" \
         "$R/crm-integration-api/dist" "$R/esl-manager/lib" "$R/fs-xml-api"
# The live API is CommonJS; this repository is "type":"module". Without this,
# every dist file loaded from the replica dies with "exports is not defined".
printf '{ "type": "commonjs" }\n' > "$R/package.json"

# The WHOLE default-api and tenant-api dist, as read read-only from 181 on
# 21 Sep 2026 at 18:30 UTC, minus backups and source maps. A partial replica
# makes a patcher say "that file is not on this host" and look like a refusal
# when it is only a gap in the copy.
CLOSURE="$(ls -1 "$BP"/live-bytes-181/*/default-api-and-tenant-api-dist.tgz 2>/dev/null | sort | tail -1)"
if [ -z "$CLOSURE" ]; then
  note "  REFUSED: no dated dist closure under backend-patches/live-bytes-181/"
  exit 1
fi
tar -xzf "$CLOSURE" -C "$R" > "$LOGS/closure.log" 2>&1
check "the dated default-api + tenant-api dist closure unpacked" "0" "$?"
note "  closure : $(basename "$(dirname "$CLOSURE")")  $(find "$R" -type f | wc -l) files"
# The 156-file closure c12-service-half ships is an EARLIER read. Where it and
# today's read have the same path they must agree, and that is checked rather
# than assumed.
OLDC="$WORK/c12-closure"
mkdir -p "$OLDC"
tar -xzf "$BP/default-api/c12-service-half/live-bytes/default-api-dist-closure.tgz" -C "$OLDC" 2>/dev/null
# A file MAY disagree, but only one this document names, and only between the
# two hashes it names. A dated read is never rewritten to make a gate green, so
# when the live bytes move the movement is recorded HERE, as a from->to pair.
# Anything else - another path, or these two on a third hash - still fails.
moved_ok() { # moved_ok <rel> <old-md5> <new-md5>
  case "$1:$2:$3" in
    # 22 Sep 2026 07:25 UTC, host 181. The patch named `ai2`, applied by a
    # session that is not this one, changed ONE CORS origin near line 87 of
    # app.js. All three anchors c12 matches on still occur exactly once, so
    # this is a re-cut pin and not a rewritten package. See
    # docs/DEPLOY-DAY-PREP-2026-09-22.md.
    "app.js:7d4da60a1866599cf12648bddf215aa6:b12a943227b451759deba7981ca3eee5") return 0 ;;
  esac
  return 1
}
older=0
allowed_moves=0
while IFS= read -r rel; do
  [ -f "$R/default-api/dist/$rel" ] || continue
  a="$(md5 "$OLDC/$rel")"; b="$(md5 "$R/default-api/dist/$rel")"
  [ "$a" = "$b" ] && continue
  if moved_ok "$rel" "$a" "$b"; then
    note "    MOVED SINCE, and named in this script: $rel  $a -> $b"
    allowed_moves=$((allowed_moves + 1))
  else
    note "    DISAGREES with the c12 closure: $rel  $a -> $b"
    older=$((older + 1))
  fi
done < <(cd "$OLDC" && find . -type f -printf '%P\n')
check "c12's own 156-file closure agrees with today's read, bar the named moves" "0" "$older"
# THE CONTROL. An allowance that never fires is an allowance nobody can tell
# from a dead branch, so the count it fired is asserted too.
check "the named move (app.js, the 22 Sep ai2 CORS edit) is present" "1" "$allowed_moves"

# Today's dated bytes go over the closure, and must agree where both have a file.
disagree=0
lay_over() { # lay_over <dated-read-dir> — the caller decides what a disagreement means
LAID=0
while IFS= read -r rel; do
  src="$1/$rel"
  case "$rel" in
    var/www/prod/default-api/dist/*)       dst="$R/default-api/dist/${rel#var/www/prod/default-api/dist/}" ;;
    var/www/prod/tenant-api/dist/*)        dst="$R/tenant-api/dist/${rel#var/www/prod/tenant-api/dist/}" ;;
    var/www/prod/socket-api/dist/*)        dst="$R/socket-api/dist/${rel#var/www/prod/socket-api/dist/}" ;;
    var/www/prod/crm-integration-api/dist/*) dst="$R/crm-integration-api/dist/${rel#var/www/prod/crm-integration-api/dist/}" ;;
    opt/esl-manager/lib/*)                 dst="$R/esl-manager/lib/${rel#opt/esl-manager/lib/}" ;;
    opt/fs-xml-api-1.2.5/*)                dst="$R/fs-xml-api/${rel#opt/fs-xml-api-1.2.5/}" ;;
    *) continue ;;
  esac
  if [ -f "$dst" ] && [ "$(md5 "$dst")" != "$(md5 "$src")" ]; then
    note "    DISAGREES with today's live bytes: $rel"
    note "      closure $(md5 "$dst")   today $(md5 "$src")"
    disagree=$((disagree + 1))
  fi
  mkdir -p "$(dirname "$dst")"
  cp -p "$src" "$dst"
  LAID=$((LAID + 1))
done < <(cd "$1" && find . -type f ! -name MD5SUMS ! -name 'READ-FROM-181.txt' ! -name 'PARTIAL-READ' -printf '%P\n')
}
lay_over "$LIVE"
# Named from the reads actually in use, not from the 21 Sep pair that was
# hard-coded here: the label went on lying the moment a newer read landed.
check "the $(basename "$LIVE") file read agrees with the $(basename "$(dirname "$CLOSURE")") dist closure" "0" "$disagree"

# A PARTIAL read - one service photographed again after the base read - is laid
# over the base ON REQUEST, never by default. A file it carries is NEWER than
# the base's, so `disagree` is reset first: a disagreement here is the point,
# not a fault. Point it at `<stamp>` (not `<stamp>/var`), the way a deploy-day
# operator names a read.
if [ -n "${MCM_LIVE_OVERLAY:-}" ]; then
  if [ ! -d "$MCM_LIVE_OVERLAY" ]; then
    note "  REFUSED: MCM_LIVE_OVERLAY=$MCM_LIVE_OVERLAY is not a directory"
    exit 1
  fi
  disagree=0
  lay_over "$MCM_LIVE_OVERLAY"
  note "  overlay : $(basename "$MCM_LIVE_OVERLAY")  $LAID file(s) laid over the base, $disagree of them newer bytes"
fi

# tenant-api's other live files come from the two packages that rescued them.
for pkg in c2-recordings-scope c10-voicemail-access; do
  [ -d "$BP/$pkg/live-bytes/tenant-api" ] || continue
  while IFS= read -r rel; do
    [ -f "$R/tenant-api/dist/$rel" ] && continue
    mkdir -p "$(dirname "$R/tenant-api/dist/$rel")"
    cp -p "$BP/$pkg/live-bytes/tenant-api/$rel" "$R/tenant-api/dist/$rel"
  done < <(cd "$BP/$pkg/live-bytes/tenant-api" && find . -type f -printf '%P\n')
done

# The two D-R2 logger targets, read off 181 at 00:00 on 22 Sep. They are a
# DIFFERENT dated read from the 18:06/18:30 pair above and a different service,
# so they get their own sub-tree rather than being mixed into the replica whose
# provenance is stated at the top of this section.
LOGFIX="$BP/c1-guard-dist/live-bytes/20260922-0000"
for rel in chat-api/dist/src/index.js \
           default-api/dist/services/SecurityAlertApiService.js; do
  if [ -f "$LOGFIX/$rel" ]; then
    mkdir -p "$(dirname "$R/log-fixes/$rel")"
    cp -p "$LOGFIX/$rel" "$R/log-fixes/$rel"
  fi
done

cp -a "$R/." "$ORIG/"
note "  replica : $R"
note "  files   : $(find "$R" -type f | wc -l)"
note ""
note "  the live md5s this run is pinned to:"
for f in default-api/dist/controllers/UserController.js \
         default-api/dist/controllers/AuthController.js \
         default-api/dist/controllers/DID/DidController.js \
         default-api/dist/controllers/DID/DidwwControllerOwn.js \
         default-api/dist/routers/mediaRoute.js \
         default-api/dist/routers/tenantRoute.js \
         default-api/dist/services/RetentionSweepService.js \
         default-api/dist/helpers/adminScope.js \
         default-api/dist/helpers/CommonHelper.js \
         default-api/dist/controllers/CronController.js \
         default-api/dist/middlewares/CompanyPolicyLock.js \
         default-api/dist/middlewares/AuditTrail.js \
         default-api/dist/services/AdminScopeService.js \
         tenant-api/dist/routers/api.js \
         socket-api/dist/src/index.js \
         crm-integration-api/dist/src/index.js \
         esl-manager/lib/index.js \
         fs-xml-api/dialplan_service.py ; do
  printf '    %-56s %s\n' "$f" "$(md5 "$R/$f")"
done

D="$R/default-api/dist"
T="$R/tenant-api/dist"
DA="$R/default-api"
TA="$R/tenant-api"
BPC1="$BP/c1-guard-dist"

# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
head2 "0c. the redacted socket-api replica differs from 181 by the placeholder ONLY"
note "  socket-api's bundle carried the live internal service secret compiled in"
note "  as an env fallback. Every committed replica of it is redacted with a"
note "  259-byte, SAME-LENGTH placeholder, so offsets hold and the content"
note "  anchors the patchers match on are untouched."
SOCK_REPLICA="$R/socket-api/dist/src/index.js"
SOCK_1403="$BPC1/live-bytes/20260921-1403/socket-api/dist/src/index.js"
PLACEHOLDER="MCM_REDACTED_INTERNAL_SECRET"
check "the replica carries exactly one placeholder" "1" \
  "$(grep -c "$PLACEHOLDER" "$SOCK_REPLICA" 2>/dev/null || echo 0)"
check "it carries no compiled-in JWT any more" "0" \
  "$(grep -cE 'ey''J[A-Za-z0-9_-]{8,}\.ey''J[A-Za-z0-9_-]{8,}\.' "$SOCK_REPLICA" 2>/dev/null | head -1)"
# Two dated reads, two byte counts, each recorded against the read it is. The
# 21 Sep file is 100,560 bytes; the 22 Sep 11:40 rewrite is 100,600.
check_any "the byte count is one recorded for a live read" "100560 100600" \
  "$(wc -c < "$SOCK_REPLICA" | tr -d ' ')"
# Only the SAME read can be byte-identical to the 14:03 copy. A newer read is
# a different file, and saying so is the point of naming both generations.
if [ "$(wc -c < "$SOCK_REPLICA" | tr -d ' ')" = "100560" ]; then
  check "the two redacted copies of the same live file are byte-identical" "same" \
    "$(cmp -s "$SOCK_REPLICA" "$SOCK_1403" && echo same || echo different)"
else
  check "a newer read of socket-api is NOT the 14:03 copy" "different" \
    "$(cmp -s "$SOCK_REPLICA" "$SOCK_1403" && echo same || echo different)"
fi
check "the placeholder span is 259 bytes, so the length is unchanged" "259" \
  "$(python3 -c 'import sys
d=open(sys.argv[1],"rb").read(); i=d.find(b"MCM_REDACTED_INTERNAL_SECRET")
print(len(d[i:i+259]) if i>=0 else 0)' "$SOCK_REPLICA")"
note "  CONTROL, and the limit of what this can prove offline: restoring the"
note "  REAL md5 93518945669af4363c6c261adae54400 needs the secret itself, which"
note "  is not in this tree and must not be. That last hop is"
note "  backend-patches/c1-guard-dist/exercise/verify-redaction.py, which reads"
note "  the secret off 181 over ssh, never prints it, and checks all three"
note "  replicas. It is NOT run here, because this script contacts no host."

# ---------------------------------------------------------------------------
head2 "0b. PRE-FLIGHT: a symbol C7 reads, in a file nothing in this release patches"
# c7-delete-keeps-routing derives a number's owner through
# `exports.__mcmOwnerFromRouting` in dist/models/DIDNumber.js. No package in
# this release writes that file, so if the symbol is not there - or is there
# twice - C7 is reading something nobody in this programme put there. C7 itself
# refuses exit 3 without it; this catches it before a single hop runs.
DIDMODEL="$D/models/DIDNumber.js"
check "DIDNumber.js is on the replica" "present" \
  "$([ -f "$DIDMODEL" ] && echo present || echo absent)"
check "DIDNumber.js is the file C7 was written against" \
  "c090b57dc8d88dda3e1841aaae17f295" "$(md5 "$DIDMODEL")"
check "exports.__mcmOwnerFromRouting occurs EXACTLY once" "1" \
  "$(grep -c 'exports\.__mcmOwnerFromRouting' "$DIDMODEL" 2>/dev/null; true)"
# THE CONTROL. A zero, or a one, proves nothing until the same search finds
# something known to be absent and something known to be there.
check "the control: a symbol that is NOT in this file reads as 0" "0" \
  "$(grep -c 'exports\.__mcmZzqqNotARealSymbol' "$DIDMODEL" 2>/dev/null; true)"
check "the control: a symbol that IS in this file is found" "1" \
  "$([ "$(grep -c 'DIDNumber' "$DIDMODEL" 2>/dev/null; true)" -gt 0 ] && echo 1 || echo 0)"

# A hop. Runs a real patcher against the replica and records the md5 ladder.
#
#   hop <label> <file-under-replica> <expected-before> <command...>
#
# `-` for <expected-before> means "do not assert, just record".
LADDER=""
LABELS=""
ROLLBACK_PLAN=""
# One row of the ladder, for a file a hop moved as well as the one it names.
ladder_row() { LADDER="$LADDER
$1|$2|$3|$4"; }
hop() {
  local label="$1" rel="$2" want="$3"; shift 3
  LABELS="$LABELS
$label"
  local file="$R/$rel"
  local before; before="$(md5 "$file")"
  if [ "$want" != "-" ]; then check_any "$label: starts on the expected bytes" "$want" "$before"; fi
  local log="$LOGS/$(printf '%s' "$label" | tr ' /()' '____').log"
  "$@" > "$log" 2>&1
  local rc=$?
  local after; after="$(md5 "$file")"
  check "$label: exit 0" "0" "$rc"
  if [ "$before" = "$after" ] && [ "$before" != absent ]; then
    printf '    FAIL  %-56s the file did not move\n' "$label: changed the bytes"; FAIL=$((FAIL + 1))
  else
    printf '    PASS  %-56s %s -> %s\n' "$label: changed the bytes" "$before" "$after"; PASS=$((PASS + 1))
  fi
  case "$rel" in
    *.js) node --check "$file" > "$log.nodecheck" 2>&1; check "$label: node --check" "0" "$?" ;;
    *.py) python3 -m py_compile "$file" > "$log.pycompile" 2>&1; check "$label: py_compile" "0" "$?" ;;
  esac
  LADDER="$LADDER
$label|$rel|$before|$after"
}

# A hop that must NOT move the file: a refusal, with its exit code asserted.
refuse() { # refuse <label> <file-under-replica> <expected-exit> <command...>
  local label="$1" rel="$2" want="$3"; shift 3
  LABELS="$LABELS
$label"
  local file="$R/$rel"
  local before; before="$(md5 "$file")"
  "$@" > "$LOGS/refuse_$(printf '%s' "$label" | tr ' /()' '____').log" 2>&1
  check "$label: exit $want" "$want" "$?"
  check "$label: moved no bytes" "$before" "$(md5 "$file")"
}

# A dry run must write NOTHING anywhere under the replica.
dryrun_writes_nothing() { # dryrun_writes_nothing <label> <command...>
  local label="$1"; shift
  local before; before="$(treeprint "$R")"
  "$@" > "$LOGS/dry_$(printf '%s' "$label" | tr ' /()' '____').log" 2>&1
  check "$label: dry run wrote nothing under the replica" "$before" "$(treeprint "$R")"
}

# Remember a rollback command so section 4 can run them in exact reverse.
roll() { ROLLBACK_PLAN="$*
$ROLLBACK_PLAN"; }
# The same, but the line is kept verbatim, for a rollback whose own arguments
# need quoting that joining "$*" would lose.
rollraw() { ROLLBACK_PLAN="$1
$ROLLBACK_PLAN"; }

# ---------------------------------------------------------------------------
head2 "1. the consolidated deploy order, on ONE replica of default-api"
note "  Three --root shapes are in use and they are NOT interchangeable:"
note "    <dist>          c1-guard-dist, c2-*, c10-voicemail-access, D-1"
note "    <install root>  c10-voicemail-levels, c5-*, c6-* (they append dist/)"
note "    positional      account-people-truth, the two internal-auth halves"
note ""

# ---- step 1: constants before routers -------------------------------------
dryrun_writes_nothing "e01 workday-permission-keys" \
  bash "$BPC1/apply-workday-permission-keys.sh" --root "$D"
hop "e01 workday-permission-keys" "default-api/dist/constants/workdayPermissions.js" \
  "20fd43c75401a8d029c4a5ac20489132" \
  bash "$BPC1/apply-workday-permission-keys.sh" --apply --root "$D"
roll bash "$BPC1/apply-workday-permission-keys.sh" --rollback --root "$D"

# ---- step 2: D-1, before the guard-dist AuthController edits ---------------
dryrun_writes_nothing "D-1 settings privilege" \
  bash "$BP/c1-settings-privilege/apply-settings-privilege.sh" --check --root "$D"
hop "D-1 settings privilege" "default-api/dist/controllers/AuthController.js" \
  "52f2989ae5e68be2928e9f9cf4ca008e" \
  bash "$BP/c1-settings-privilege/apply-settings-privilege.sh" --apply --root "$D"
roll bash "$BP/c1-settings-privilege/apply-settings-privilege.sh" --rollback --root "$D"
check "D-1 also moved UserController" "658852094e6598ad7a11d4bd7fc7d5d0" \
  "$(md5 "$D/controllers/UserController.js")"
check "D-1 installed the helper" "present" \
  "$([ -f "$D/helpers/settingsPrivilege.js" ] && echo present || echo absent)"

# ---- step 3: the rest of c1-guard-dist, minter before its readers ----------
hop "e02 queue-duty-scope-service" "default-api/dist/services/QueueDutyScopeService.js" "-" \
  bash "$BPC1/apply-queue-duty-scope-service.sh" --apply --root "$D"
roll bash "$BPC1/apply-queue-duty-scope-service.sh" --rollback --root "$D"
hop "e05 admin-office-scope" "default-api/dist/helpers/adminScope.js" \
  "d2ca5a430ea8bf7c6a9c9c4ae4b20697" \
  bash "$BPC1/apply-admin-office-scope.sh" --apply --root "$D"
roll bash "$BPC1/apply-admin-office-scope.sh" --rollback --root "$D"
hop "e03 workday-permission-guard" "default-api/dist/middlewares/WorkdayPermissionGuard.js" \
  "0eb09c61fb9004fa7c607b3429a58760" \
  bash "$BPC1/apply-workday-permission-guard.sh" --apply --root "$D"
roll bash "$BPC1/apply-workday-permission-guard.sh" --rollback --root "$D"
hop "e04 call-queue-duty-route" "default-api/dist/routers/callQueueRoute.js" \
  "e409dee03a3ed6bf5bbe3fd772c090f4" \
  bash "$BPC1/apply-call-queue-duty-route.sh" --apply --root "$D"
roll bash "$BPC1/apply-call-queue-duty-route.sh" --rollback --root "$D"
hop "e06 audit-record-rejections" "default-api/dist/middlewares/AuditTrail.js" \
  "3fec0fc696f721ec319a2ce3bcb9ed72" \
  bash "$BPC1/apply-audit-record-rejections.sh" --apply --root "$D"
roll bash "$BPC1/apply-audit-record-rejections.sh" --rollback --root "$D"
hop "e07 auth-monitor-claims the minter" "default-api/dist/controllers/AuthController.js" \
  "c8c98ee647d9c22394b0b9d0eee95aac" \
  bash "$BPC1/apply-auth-monitor-claims.sh" --apply --root "$D"
roll bash "$BPC1/apply-auth-monitor-claims.sh" --rollback --root "$D"
hop "e08 auth-logout-self-only MA-4" "default-api/dist/controllers/AuthController.js" \
  "2013a8214567fcfffae45783c0987fce" \
  bash "$BPC1/apply-auth-logout-self-only.sh" --apply --root "$D"
roll bash "$BPC1/apply-auth-logout-self-only.sh" --rollback --root "$D"
hop "e11 admin-scope-provenance" "default-api/dist/helpers/adminScope.js" "-" \
  bash "$BPC1/apply-admin-scope-provenance.sh" --apply --root "$D"
roll bash "$BPC1/apply-admin-scope-provenance.sh" --rollback --root "$D"
hop "e12 admin-scope-route-rules" "default-api/dist/services/AdminScopeService.js" \
  "3cf64a4f187845b3426bc0b2a802c70d" \
  bash "$BPC1/apply-admin-scope-route-rules.sh" --apply --root "$D"
roll bash "$BPC1/apply-admin-scope-route-rules.sh" --rollback --root "$D"

# tenantRoute.js: contact-center-authz first, then e13, then c10 access.
note ""
note "  the six files contact-center-authz pins, as the deploy order leaves them:"
for f in constants/workdayPermissions.js middlewares/WorkdayPermissionGuard.js \
         routers/callQueueRoute.js routers/tenantRoute.js \
         routers/TenantRouter/tenantQueueAlerts.js routers/campaignRoute.js \
         controllers/Tenant/TenantController.js; do
  printf '    %-52s %s\n' "$f" "$(md5 "$D/$f")"
done
hop "cc-authz queue-scope guard" "default-api/dist/routers/tenantRoute.js" \
  "37524bfa48a28e9d5a3dd9634c81bb16" \
  python3 "$BP/contact-center-authz/patch_queue_scope_guard.py" --root "$D" --apply
# One rollback script covers both contact-center-authz patchers, so it is
# registered at the position of the EARLIER one: in exact reverse it then runs
# AFTER c1-guard-dist step 13, which went onto the same router after it.
roll bash "$BP/contact-center-authz/rollback-queue-scope-guard.sh" --apply --root "$D"
hop "e13 tenant-report-permission" "default-api/dist/routers/tenantRoute.js" "-" \
  bash "$BPC1/apply-tenant-report-permission.sh" --apply --root "$D"
roll bash "$BPC1/apply-tenant-report-permission.sh" --rollback --root "$D"
hop "cc-authz queue-series scope" "default-api/dist/controllers/Tenant/TenantController.js" \
  "11feac22cf68cb5936042a59c4bfab0f" \
  python3 "$BP/contact-center-authz/patch_tenant_queue_series_scope.py" --root "$D" --apply

# ---- step 5: recordings, people, the delete-integrity set ------------------
hop "c2-recordings-scope default-api" "default-api/dist/routers/mediaRoute.js" \
  "460c4100ae346bbf650509a31f8d818e" \
  python3 "$BP/c2-recordings-scope/patch_default_api_recording_scope.py" --root "$D" --apply
roll python3 "$BP/c2-recordings-scope/patch_default_api_recording_scope.py" --root "$D" --rollback
hop "c2-ai-recap-scope" "default-api/dist/routers/aiRoute.js" \
  "2b4e83785191f67eaf06fa801e739f50" \
  python3 "$BP/c2-ai-recap-scope/patch_default_api_ai_recap_scope.py" --root "$D" --apply
roll python3 "$BP/c2-ai-recap-scope/patch_default_api_ai_recap_scope.py" --root "$D" --rollback
hop "account-people-truth" "default-api/dist/controllers/UserController.js" \
  "658852094e6598ad7a11d4bd7fc7d5d0" \
  bash "$BP/account-people-truth/apply-dist.sh" "$DA" --apply
roll bash "$BP/account-people-truth/apply-dist.sh" "$DA" --rollback
# --- UserController.js: C7 -> c6b/user -> c6b/routing ----------------------
#
# RE-CUT 22 September 2026, and this is the fix for the Stage 1 Step 5b stop.
# This script used to run c6b/user BEFORE c7 and assert neither end of any of
# the three hops ("-" for the before-md5, no after-md5 at all), so the two
# packages' contradictory pin sets never showed up here: c7 accepted only bytes
# that had c6b/user in front of them, c6b/user accepted only bytes that did not,
# and RC2 section 3 puts c7 at Step 5b and both c6b rungs at Step 7. The deploy
# hit that head on and stopped.
#
# The order below is RC2 section 3's, and every hop now asserts BOTH ends.
# Swapping c7 and c6b/user re-cuts nothing: c7's anchor block (the delete block)
# and c6b/user's five anchors (the require line, update-caller-id,
# update-status and the two bulk-role sites) are disjoint regions, each still
# matching exactly once either way round, and the two orders converge on the
# same 1accce1e. c6b/routing is LAST of the three either way - its anchor is
# c7's output and its require line is c6b/user's output, which its own two
# refusals below prove by name.
UC="default-api/dist/controllers/UserController.js"
# THE CONTROL FOR THE ORDER, in place, on the bytes 181 is sitting on today:
# c6b/user must refuse HERE, exit 3, and move nothing.
refuse "c6b user-controller REFUSES before c7" "$UC" "3" \
  python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_user_controller.py" \
    --root "$DA" --apply
grep -q "ORDER: c7-delete-keeps-routing" "$LOGS/refuse_c6b_user-controller_REFUSES_before_c7.log"
check "  and the refusal reads as ORDERING, naming c7" "0" "$?"
hop "c7-delete-keeps-routing" "$UC" "fbf01b0c2eedcf0c9ad5831efec05d1d" \
  python3 "$BP/default-api/c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py" \
    --target "$D/controllers/UserController.js" --apply
check "c7-delete-keeps-routing: lands on the ladder's bytes" \
  "739699b954badc5439c945acb7652d86" "$(md5 "$R/$UC")"
rollraw "python3 '$BP/default-api/c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py' --target '$D/controllers/UserController.js' --rollback \"\$(ls -1t '$D'/controllers/UserController.js.bak-c7-delete-keeps-routing-* | head -1)\""
hop "c6b user-controller" "$UC" "739699b954badc5439c945acb7652d86" \
  python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_user_controller.py" \
    --root "$DA" --apply
check "c6b user-controller: lands on the ladder's bytes" \
  "1accce1e0444a891679926de2ff83c90" "$(md5 "$R/$UC")"
roll python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_user_controller.py" --root "$DA" --rollback
hop "c6b person-delete-routing LAST" "$UC" "1accce1e0444a891679926de2ff83c90" \
  python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_person_delete_routing.py" \
    --root "$DA" --apply
check "c6b person-delete-routing: lands on the ladder's bytes" \
  "4f182a38093ba70ef0397ad3d3c5a5d6" "$(md5 "$R/$UC")"
roll python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_person_delete_routing.py" --root "$DA" --rollback
hop "c14-reserved-role-names" "default-api/dist/controllers/Roles/index.js" \
  "009cd40eb17f207677f07795d118f1d3" \
  python3 "$BP/default-api/c14-reserved-role-names/patch_c14_reserved_role_names.py" \
    --target "$D/controllers/Roles/index.js" --apply
# c14 takes the BACKUP as the argument to --rollback, not a flagless undo.
rollraw "python3 '$BP/default-api/c14-reserved-role-names/patch_c14_reserved_role_names.py' --target '$D/controllers/Roles/index.js' --rollback \"\$(ls -1t '$D'/controllers/Roles/index.js.bak-* | head -1)\""

# ---- step 5c: d6 and d7, the two packages the ORDER named and no ladder did -
#
# ADDED 22 September 2026, by the completeness check in section 5c below.
# `d6-menu-delete-keeps-routing` writes TWO live controllers and had a row for
# neither; `d7-queue-delete-cleanup` writes one and installs three, and had a
# row for none. Both were in RC2 section 3 step 5c the whole time. The proof
# was green because it had no row to fail: it had never visited either file.
#
# BOTH TAKE A FOURTH --root SHAPE: the HOST'S OWN ABSOLUTE PATHS, so the root
# has to contain var/www/prod/default-api/dist. The replica is laid out as
# <service>/dist, so a symlink farm points the host path at it rather than a
# second copy of the tree - a copy would be a different set of bytes from the
# one every other hop is patching, which is the whole point of one replica.
HOSTROOT="$WORK/hostroot"
under_work "$HOSTROOT"
mkdir -p "$HOSTROOT/var/www/prod"
ln -sfn "$R/default-api" "$HOSTROOT/var/www/prod/default-api"
check "the host-path root reaches the same replica bytes" \
  "$(md5 "$D/controllers/Tenant/TenantController.js")" \
  "$(md5 "$HOSTROOT/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js")"

D6="$BP/default-api/d6-menu-delete-keeps-routing/patch_d6_delete_keeps_routing.py"
D6MENU="default-api/dist/controllers/Tenant/TenantController.js"
D6DEPT="default-api/dist/controllers/Tenant/TenantDepartmentController.js"
dryrun_writes_nothing "d6 menu-delete-keeps-routing" \
  python3 "$D6" --root "$HOSTROOT"
d6_dept_before="$(md5 "$R/$D6DEPT")"
hop "d6 menu-delete-keeps-routing" "$D6MENU" "94401c96656ef50d715616d13465ed97" \
  python3 "$D6" --root "$HOSTROOT" --apply
check "d6 menu: lands on the ladder's bytes" \
  "aec06e5478f28dacf8a93c0fbe3b7ca4" "$(md5 "$R/$D6MENU")"
# The SECOND file the same command writes. `hop` follows one file; this is the
# other, recorded as its own ladder row so the completeness check can see it.
check "d6 department: starts on the expected bytes" \
  "6e7c1a4bcca0d04609f722c5f2619c53" "$d6_dept_before"
check "d6 department: lands on the ladder's bytes" \
  "d5ba3a0743a484b1ddde7e2b27717ebe" "$(md5 "$R/$D6DEPT")"
node --check "$R/$D6DEPT" > "$LOGS/d6-dept-nodecheck.log" 2>&1
check "d6 department: node --check" "0" "$?"
ladder_row "d6 menu-delete-keeps-routing (dept)" "$D6DEPT" \
  "$d6_dept_before" "$(md5 "$R/$D6DEPT")"
roll python3 "$D6" --root "$HOSTROOT" --rollback

D7="$BP/default-api/d7-queue-delete-cleanup/patch_d7_queue_delete_cleanup.py"
dryrun_writes_nothing "d7 queue-delete-cleanup" \
  python3 "$D7" --root "$HOSTROOT"
hop "d7 queue-delete-cleanup" \
  "default-api/dist/controllers/CallQueue/CallQueueControllerNew.js" \
  "b167051111bf02d3da9a78328516b755" \
  python3 "$D7" --root "$HOSTROOT" --apply
check "d7: lands on the bytes 181 measured this morning" \
  "c84c54b7f7a7a9300f729de7af407faa" \
  "$(md5 "$R/default-api/dist/controllers/CallQueue/CallQueueControllerNew.js")"
for f in helpers/routingSlots.js helpers/queueRemoval.js services/QueueReferenceCleanup.js; do
  check "d7 installed $f" "present" "$([ -f "$D/$f" ] && echo present || echo absent)"
done
roll python3 "$D7" --root "$HOSTROOT" --rollback

note ""
note "  THE ORDER CONTROL for d6. Its own file is the one the ORDER moved under"
note "  it: cc-authz's queue-series scope goes on TenantController.js at step 3"
note "  and d6 at step 5c. Driven here against a copy still on the PRISTINE"
note "  bytes, d6 must exit 3, write nothing, and say ORDERING rather than drift."
D6ORDER="$WORK/d6-order-control"
under_work "$D6ORDER"
rm -rf "$D6ORDER"
mkdir -p "$D6ORDER/var/www/prod"
cp -a "$ORIG/default-api" "$D6ORDER/var/www/prod/default-api"
d6o="$D6ORDER/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js"
check "d6 control: the copy starts on the pristine bytes" \
  "11feac22cf68cb5936042a59c4bfab0f" "$(md5 "$d6o")"
python3 "$D6" --root "$D6ORDER" --apply > "$LOGS/d6-order-control.log" 2>&1
check "d6 control: exit 3 on the pristine bytes" "3" "$?"
check "d6 control: wrote nothing" "11feac22cf68cb5936042a59c4bfab0f" "$(md5 "$d6o")"
grep -q "ORDERING mistake" "$LOGS/d6-order-control.log"
check "d6 control: and it says ORDERING, not drift" "0" "$?"
grep -q "patch_tenant_queue_series_scope.py" "$LOGS/d6-order-control.log"
check "d6 control: and it names the package to run first" "0" "$?"
grep -q "Do NOT re-cut this pin" "$LOGS/d6-order-control.log"
check "d6 control: and tells the deployer not to re-cut the pin" "0" "$?"
# THE CONTROL FOR THE CONTROL: the same patcher on the same copy, with
# queue-series run first, must be ACCEPTED. A refusal that refuses everything
# proves nothing about order.
python3 "$BP/contact-center-authz/patch_tenant_queue_series_scope.py" \
  --root "$D6ORDER/var/www/prod/default-api/dist" --apply > "$LOGS/d6-order-control-qs.log" 2>&1
check "d6 control: queue-series on the copy gives the ORDER position" \
  "94401c96656ef50d715616d13465ed97" "$(md5 "$d6o")"
python3 "$D6" --root "$D6ORDER" --apply > "$LOGS/d6-order-control-accept.log" 2>&1
check "  CONTROL: d6 ACCEPTS the same copy once queue-series has run" "0" "$?"
check "  and produces the published value" "aec06e5478f28dacf8a93c0fbe3b7ca4" "$(md5 "$d6o")"
note ""

# default-api SENDS the internal-auth header before tenant-api REQUIRES it.
# DEPLOY DAY, 22 Sep: a dry run of this patcher against 181's real tree printed
# THREE files, not the one the chain document names. The other two were being
# patched and rolled back here all along, silently, so a developer backing up
# "the file this step touches" would have backed up a third of it. They are
# measured by name now. The md5s are today's live bytes, read off 181.
hop "internal auth default-api sends" "default-api/dist/services/TenantApiService.js" "-" \
  python3 "$BP/default-api/patch_tenant_client_auth_header.py" "$D" --apply
note "  the OTHER two files this one step rewrites, named nowhere in the chain document:"
check "  services/admin/TenantApiService.js moved too" "moved" \
  "$([ "$(md5 "$D/services/admin/TenantApiService.js")" != "c5177405ef7b8baf9aaaa8847b5d29ea" ] && echo moved || echo unchanged)"
check "  helpers/tenantHelper.js moved too" "moved" \
  "$([ "$(md5 "$D/helpers/tenantHelper.js")" != "68ee8bf09a39b186656cb80d24899241" ] && echo moved || echo unchanged)"
# `roll` only QUEUES the undo; section 6 runs it. That section's byte-for-byte
# comparison against the untouched copy is what proves these two come back.
roll python3 "$BP/default-api/patch_tenant_client_auth_header.py" "$D" --rollback

# The reach cache is HERE and not beside the rest of c2 on purpose: it reads
# services/TenantApiService.js and refuses unless the hop above has already run,
# because the cost it removes was measured on those bytes and no others.
hop "c2-recordings-scope reach-cache" "default-api/dist/services/RecordingScopeService.js" \
  "62cc05ee5fd90425ae06f5c4ad9623ff" \
  python3 "$BP/c2-recordings-scope/patch_default_api_reach_cache.py" --root "$D" --apply
roll python3 "$BP/c2-recordings-scope/patch_default_api_reach_cache.py" --root "$D" --rollback

# ---- step 7: C5, then C6 --------------------------------------------------
hop "c5-settings-resolver" "default-api/dist/middlewares/CompanyPolicyLock.js" \
  "90de325bd57580f44f27b25389c52581" \
  python3 "$BP/default-api/c5-settings-resolver/patch_c5_settings_resolver.py" --root "$DA" --apply
roll python3 "$BP/default-api/c5-settings-resolver/patch_c5_settings_resolver.py" --root "$DA" --rollback
check "c5 installed settingsResolver.js which is absent on 181" "present" \
  "$([ -f "$D/services/settingsResolver.js" ] && echo present || echo absent)"
hop "c5 did-caller-id" "default-api/dist/controllers/DID/DidController.js" \
  "dc6853b4626485df58c47b2fa57bf53f" \
  python3 "$BP/default-api/c5-settings-resolver/patch_c5_did_caller_id.py" --root "$DA" --apply
roll python3 "$BP/default-api/c5-settings-resolver/patch_c5_did_caller_id.py" --root "$DA" --rollback
hop "c5-apply-scope" "default-api/dist/routers/companySelfRoute.js" \
  "2a2fee1fdacf2898bbbe708ed4006ed2" \
  python3 "$BP/default-api/c5-apply-scope/patch_c5_apply_scope.py" --root "$DA" --apply
roll python3 "$BP/default-api/c5-apply-scope/patch_c5_apply_scope.py" --root "$DA" --rollback
hop "c6 did-controller" "default-api/dist/controllers/DID/DidController.js" "-" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_did_controller.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_did_controller.py" --root "$DA" --rollback
hop "c6 didww-own" "default-api/dist/controllers/DID/DidwwControllerOwn.js" \
  "30cf31b36b60f7b6cc8db5d45154b6c6" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_didww_own.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_didww_own.py" --root "$DA" --rollback
hop "c6 didww-provider" "default-api/dist/controllers/DID/DidwwController.js" \
  "506e597b5d089ebc1b642591aae657fa" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_didww_provider.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_didww_provider.py" --root "$DA" --rollback
hop "c6 person-purge" "default-api/dist/services/DeletedUserService.js" \
  "5aa482d1d0080c5485ca901a376c6af1" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_person_purge.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_person_purge.py" --root "$DA" --rollback

# ---- step 8: C10 ----------------------------------------------------------
hop "c6b did-controller THIRD" "default-api/dist/controllers/DID/DidController.js" \
  "0e895ba5c57236e7a3a20cb92ccedb1f" \
  python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_did_controller.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6b-governed-writers-final/patchers/patch_c6b_did_controller.py" --root "$DA" --rollback

hop "c10 voicemail pin policy" "default-api/dist/middlewares/VoicemailPinPolicy.js" \
  "770c85807b8ffa8b64c5a41bccf8a172" \
  python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_voicemail_pin_policy.py" --root "$DA" --apply
roll python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_voicemail_pin_policy.py" --root "$DA" --rollback
hop "c10 retention sweep" "default-api/dist/services/RetentionSweepService.js" \
  "a5a6899d99ba40c902a0b7999b9c4db6" \
  python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py" --root "$DA" --apply
roll python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py" --root "$DA" --rollback
hop "c6 queue retention after C10" "default-api/dist/services/RetentionSweepService.js" "-" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_queue_retention.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_queue_retention.py" --root "$DA" --rollback
note ""
note "  THE STAGE 1 POSITION, with c10's listen-grant SKIPPED-BY-DESIGN."
note "  listen-grant is a bare RequirePermission('voicemail.action.mailbox_listen')"
note "  with no scope switch, and that key is in 0 role trees on 181 (control:"
note "  permission LIKE '%reports%' = 24 rows), so applying it refuses every"
note "  voicemail playback for every customer. Only the role-tree migration mints"
note "  it, and that is sandbox-only. So the rung is skipped and the ORDER hands"
note "  c10-voicemail-access b00e2893 instead of c6c9abae. This control proves"
note "  the hop AT THAT POSITION, on a copy, before the main ladder goes on to"
note "  prove the un-skipped one. RC2 section 3 step 8."
STAGE1="$WORK/stage1-listen-grant-skipped"
under_work "$STAGE1"
rm -rf "$STAGE1"
mkdir -p "$STAGE1"
cp -a "$R/default-api" "$STAGE1/"
S1D="$STAGE1/default-api/dist"
check "stage1: mediaRoute.js is on the Stage 1 bytes" \
  "b00e289384dc91dd1a5027e4e495b90c" "$(md5 "$S1D/routers/mediaRoute.js")"
check "stage1: tenantRoute.js is on its ORDER position" \
  "2431c607fe3bce442e7f74ed44b1a235" "$(md5 "$S1D/routers/tenantRoute.js")"
check "stage1: SitePolicyController.js is untouched" \
  "e06238327f75d76063d294954c2acd57" "$(md5 "$S1D/controllers/SitePolicyController.js")"
python3 "$BP/c10-voicemail-access/patch_default_api_voicemail_access.py" --root "$S1D" --apply \
  > "$LOGS/stage1-voicemail-access.log" 2>&1
check "stage1: c10-voicemail-access exit 0" "0" "$?"
check "stage1: mediaRoute.js post-md5" \
  "f1f503c22e42e9fa6b0357945116c196" "$(md5 "$S1D/routers/mediaRoute.js")"
check "stage1: tenantRoute.js post-md5" \
  "8abe4a6e551d970204c2693bca6a91eb" "$(md5 "$S1D/routers/tenantRoute.js")"
check "stage1: SitePolicyController.js post-md5" \
  "8af1e00e11742f7d14463c5adb6ee47e" "$(md5 "$S1D/controllers/SitePolicyController.js")"
for f in routers/mediaRoute.js routers/tenantRoute.js controllers/SitePolicyController.js \
         helpers/voicemailScope.js services/VoicemailScopeService.js \
         middlewares/VoicemailScopeGuard.js; do
  node --check "$S1D/$f" > "$LOGS/stage1-nodecheck.log" 2>&1
  check "stage1: node --check $f" "0" "$?"
done
python3 "$BP/c10-voicemail-access/patch_default_api_voicemail_access.py" --root "$S1D" --rollback \
  > "$LOGS/stage1-voicemail-access-rollback.log" 2>&1
check "stage1: rollback exit 0" "0" "$?"
check "stage1: rollback puts mediaRoute.js back" \
  "b00e289384dc91dd1a5027e4e495b90c" "$(md5 "$S1D/routers/mediaRoute.js")"
note ""
note "  THE OFF-ORDER CONTROL. 181 carries e1edd175 on tenantRoute.js: e13"
note "  applied to the PRISTINE file, without contact-center-authz. Reproduced"
note "  here from the committed pristine bytes, and then BOTH packages must"
note "  refuse it - cc-authz because e13 is its successor, c10-voicemail-access"
note "  because the position is not one the order produces."
OFFORDER="$WORK/off-order-control"
under_work "$OFFORDER"
rm -rf "$OFFORDER"
mkdir -p "$OFFORDER"
cp -a "$ORIG/default-api" "$OFFORDER/"
OOD="$OFFORDER/default-api/dist"
check "off-order: starts from the pristine tenantRoute.js" \
  "37524bfa48a28e9d5a3dd9634c81bb16" "$(md5 "$OOD/routers/tenantRoute.js")"
bash "$BPC1/apply-tenant-report-permission.sh" --apply --root "$OOD" \
  > "$LOGS/off-order-e13.log" 2>&1
check "off-order: e13 alone reproduces the bytes 181 is on" \
  "e1edd1756a337ddda26584b4972674b5" "$(md5 "$OOD/routers/tenantRoute.js")"
ood_before="$(md5 "$OOD/routers/tenantRoute.js")"
python3 "$BP/contact-center-authz/patch_queue_scope_guard.py" --root "$OOD" --apply \
  > "$LOGS/off-order-ccauthz.log" 2>&1
check "off-order: cc-authz refuses, exit 3" "3" "$?"
check "off-order: cc-authz moved no bytes" "$ood_before" "$(md5 "$OOD/routers/tenantRoute.js")"
grep -q "ORDERING mistake" "$LOGS/off-order-ccauthz.log"
check "off-order: and it says ORDERING, not drift" "0" "$?"
python3 "$BP/c10-voicemail-access/patch_default_api_voicemail_access.py" --root "$OOD" \
  > "$LOGS/off-order-voicemail-access.log" 2>&1
grep -q "KNOWN OFF-ORDER position" "$LOGS/off-order-voicemail-access.log"
check "off-order: c10-voicemail-access names it off-order" "0" "$?"
grep -q "Do NOT re-cut this pin" "$LOGS/off-order-voicemail-access.log"
check "off-order: and tells the deployer not to re-cut the pin" "0" "$?"
check "off-order: c10-voicemail-access moved no bytes" "$ood_before" "$(md5 "$OOD/routers/tenantRoute.js")"
note ""

hop "c10 listen grant" "default-api/dist/routers/mediaRoute.js" \
  "b00e289384dc91dd1a5027e4e495b90c" \
  python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_voicemail_listen_grant.py" --root "$DA" --apply
roll python3 "$BP/c10-voicemail-levels/patchers/patch_default_api_voicemail_listen_grant.py" --root "$DA" --rollback
hop "c10-voicemail-access default-api" "default-api/dist/routers/mediaRoute.js" "-" \
  python3 "$BP/c10-voicemail-access/patch_default_api_voicemail_access.py" --root "$D" --apply
roll python3 "$BP/c10-voicemail-access/patch_default_api_voicemail_access.py" --root "$D" --rollback

# ---- the two C6 release patchers go LAST on their two files ---------------
hop "c6 CommonHelper release LAST" "default-api/dist/helpers/CommonHelper.js" \
  "5b4c2de0688aa3fe9ae815ab63a67000" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_common_helper_release.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_common_helper_release.py" --root "$DA" --rollback
hop "c6 CronController purge LAST" "default-api/dist/controllers/CronController.js" \
  "1b62a0ce82c0f72fe50ab5a6b1a9e497" \
  python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_cron_purge_release.py" --root "$DA" --apply
roll python3 "$BP/default-api/c6-governed-writers/patchers/patch_c6_cron_purge_release.py" --root "$DA" --rollback

# ---- step 9: C12, which lands on five files other packages have moved ------
note ""
note "  the five files C12 pins, as the deploy order leaves them at step 9:"
for f in app.js routers/callQueueRoute.js routers/TenantRouter/tenantDepartment.js \
         services/DeletedUserService.js controllers/UserController.js; do
  printf '    %-52s %s\n' "$f" "$(md5 "$D/$f")"
done
hop "c12 service half" "default-api/dist/controllers/UserController.js" \
  "4f182a38093ba70ef0397ad3d3c5a5d6" \
  python3 "$BP/default-api/c12-service-half/install_c12.py" --target "$D" --apply
check "c12 service half: lands on the ladder's bytes" \
  "b0cc3ed9f8463b54f221f4f95afb1354" "$(md5 "$R/default-api/dist/controllers/UserController.js")"
roll python3 "$BP/default-api/c12-service-half/install_c12.py" --target "$D" --rollback

# ---- step 9b: person-office-transfer, LAST on userRoute.js ------------------
# RC2 phase 4. It WAS "not in any chain", which read as "not a deployable". It
# is one: it installs a helper, a controller and one route. What it stood down
# from is a DIFFERENT file (UserController.js), handed on by document. It goes
# last on userRoute.js so its pin has one position to name rather than one per
# predecessor, and its ROOT is the default-api root, not the dist.
dryrun_writes_nothing "person-office-transfer" \
  python3 "$BP/default-api/person-office-transfer/patch_person_office_transfer.py" "$DA"
hop "person-office-transfer" "default-api/dist/routers/userRoute.js" \
  "2d113c9eb4c6eaed102cc286d7324ef3" \
  python3 "$BP/default-api/person-office-transfer/patch_person_office_transfer.py" "$DA" --apply
roll bash "$BP/default-api/person-office-transfer/rollback-person-office-transfer.sh" "$DA" --apply

# ---- the three default-api and tenant-api rungs of the SECURITY lanes -------
#
# ADDED 22 September 2026, by the completeness check. All three are in RC2
# step 4 and in DEPLOY-CHAINS section 2's ladder table, and none of them was in
# any byte ladder: e20 is the rung the whole socket chain depends on - default-
# api mints the identity socket-api reads - and e24/e25 are the dual-secret
# halves that must land before the internal-secret rotation.
head2 "1a. the default-api rungs the socket and rotation lanes depend on"
note "  e20 goes FIRST of the socket work: without the sender, every scope on"
note "  socket-api reads as nothing. e24 and e25 are the two halves of the"
note "  dual-secret PrivateCallAuth and go BEFORE the rotation, not after."
dryrun_writes_nothing "e20 default socket internal sender" \
  bash "$BPC1/apply-default-socket-internal-sender.sh" --root "$D"
hop "e20 default socket internal sender" "default-api/dist/services/SocketApiService.js" \
  "c2123609b1569d7f2495a8aac9216717" \
  bash "$BPC1/apply-default-socket-internal-sender.sh" --apply --root "$D"
roll bash "$BPC1/apply-default-socket-internal-sender.sh" --rollback --root "$D"
hop "e24 default private-call dual secret" "default-api/dist/middlewares/PrivateCallAuth.js" \
  "6834e0a3b7495d91e29b233788714af8" \
  bash "$BPC1/apply-default-private-call-dual-secret.sh" --apply --root "$D"
roll bash "$BPC1/apply-default-private-call-dual-secret.sh" --rollback --root "$D"

# ---------------------------------------------------------------------------
# CA-Q16/CA-B3: AuditLogService.record() stops failing silently. Dedicated,
# SELF-CONTAINED replica - not chained onto $D - because $D's own chain has a
# pre-existing, unresolved ordering ambiguity this package did not create and
# does not fix: "e06 audit-record-rejections" (above, already in this ladder)
# and "audit-outcome/files" (Step 0.2, marked not_exercised in
# docs/deploy-order.json - it needs a live DB) BOTH pin the SAME pre-image
# (3fec0fc696f721ec319a2ce3bcb9ed72) for middlewares/AuditTrail.js, and
# CA-B1's own default-api incall-audit hop (which this package builds on) was
# never added to this script either - board row CA-B1 says that half was
# "confirmed against live-read bytes... tested directly", not through this
# ladder. Flagged for the Auditor rather than silently resolved here.
#
# So: seed a throwaway replica straight from this package's own committed
# pristine fixtures (byte-identical to live 181, read there via ssh cat/md5sum
# on 24 Sep 2026 - see the package README's md5 table), run --check, --apply,
# idempotent re-apply, and --rollback --apply against it, and remove it. None
# of it touches $R/$D, none of it is added to $ROLLBACK_PLAN, so section 6's
# byte-for-byte-back accounting (which only knows about $ORIG/$R) is unaffected.
head2 "1a2. CA-Q16/CA-B3 audit-write-failclosed (dedicated replica, default-api)"
CAB3PKG="$BP/default-api/audit-write-failclosed"
CAB3R="$WORK/cab3-replica"
rm -rf "$CAB3R"
mkdir -p "$CAB3R/services" "$CAB3R/controllers" "$CAB3R/middlewares"
cp -r "$CAB3PKG/tests/fixtures/pristine/." "$CAB3R/"
check_any "CA-B3: replica seeded on the pinned live-181 AuditLogService.js" \
  "e0afc3c47e04da35de1d0fb1630e51fc" "$(md5 "$CAB3R/services/AuditLogService.js")"
# dryrun_writes_nothing/hop are hardcoded to $R (the shared replica); this
# section is deliberately OUTSIDE $R, so their tree snapshot and file lookup
# are done by hand here against $CAB3R instead, same method (treeprint, md5).
CAB3_BEFORE="$(treeprint "$CAB3R")"
python3 "$CAB3PKG/patch_audit_write_failclosed.py" "$CAB3R" \
  > "$LOGS/cab3_check.log" 2>&1
check "CA-B3: --check exit 0" "0" "$?"
check "CA-B3: --check wrote nothing under its replica" "$CAB3_BEFORE" "$(treeprint "$CAB3R")"
CAB3_PRE="$(md5 "$CAB3R/services/AuditLogService.js")"
python3 "$CAB3PKG/patch_audit_write_failclosed.py" "$CAB3R" --apply \
  > "$LOGS/cab3_apply.log" 2>&1
check "CA-B3 audit-write-failclosed: exit 0" "0" "$?"
CAB3_POST="$(md5 "$CAB3R/services/AuditLogService.js")"
if [ "$CAB3_PRE" = "$CAB3_POST" ]; then
  printf '    FAIL  %-56s the file did not move\n' "CA-B3 audit-write-failclosed: changed the bytes"; FAIL=$((FAIL + 1))
else
  printf '    PASS  %-56s %s -> %s\n' "CA-B3 audit-write-failclosed: changed the bytes" "$CAB3_PRE" "$CAB3_POST"; PASS=$((PASS + 1))
fi
python3 "$CAB3PKG/patch_audit_write_failclosed.py" "$CAB3R" --apply \
  > "$LOGS/cab3_idempotent_reapply.log" 2>&1
check "CA-B3: idempotent re-apply exit 0" "0" "$?"
grep -q "ALREADY APPLIED" "$LOGS/cab3_idempotent_reapply.log"
check "CA-B3: idempotent re-apply prints ALREADY APPLIED" "0" "$?"
for rel in services/AuditLogService.js controllers/CompanyApplyScopeController.js \
           controllers/IncallAuditController.js middlewares/AuditTrail.js \
           services/inviteRevoke.js middlewares/AiRecapScopeGuard.js \
           middlewares/RecordingScopeGuard.js middlewares/VoicemailScopeGuard.js \
           services/auditWriteCoverage.js; do
  node --check "$CAB3R/$rel" > "$LOGS/cab3_nodecheck_$(printf '%s' "$rel" | tr '/' '_').log" 2>&1
  check "CA-B3: node --check $rel" "0" "$?"
done
python3 "$CAB3PKG/patch_audit_write_failclosed.py" "$CAB3R" --rollback --apply \
  > "$LOGS/cab3_rollback.log" 2>&1
check "CA-B3: rollback exit 0" "0" "$?"
check "CA-B3: rollback restores the pinned pre-image byte for byte" \
  "e0afc3c47e04da35de1d0fb1630e51fc" "$(md5 "$CAB3R/services/AuditLogService.js")"
[ -f "$CAB3R/services/auditWriteCoverage.js" ] && CAB3LEFT=1 || CAB3LEFT=0
check "CA-B3: rollback removed the installed coverage manifest" "0" "$CAB3LEFT"
rm -rf "$CAB3R"

# ---------------------------------------------------------------------------
# CA-B6b: the server side CA-B6 was refuted for lacking (docs/audits/
# AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md item (e)). Two dedicated,
# SELF-CONTAINED replicas, same reasoning as CA-B3's just above: neither
# services/settingsResolver.js (default-api) nor controllers/
# CompanySettingsController.js (tenant-api) is touched by any hop already in
# $D/$T, so chaining onto the shared replica would add ordering risk this
# package did not create and does not need - a fresh replica straight from
# each package's own committed pristine fixture (byte-identical to live 181,
# read there via ssh cat/md5sum on 24 Sep 2026 - see each package's README)
# proves the same four properties (--check writes nothing, --apply,
# idempotent re-apply, --rollback --apply byte-exact) without it.
head2 "1a3. CA-B6b supervision-policy-defaults (dedicated replica, default-api)"
CABDPKG="$BP/default-api/supervision-policy-defaults"
CABDR="$WORK/cab6b-default-api-replica"
rm -rf "$CABDR"
mkdir -p "$CABDR/services"
cp "$CABDPKG/tests/fixtures/pristine/services/settingsResolver.js" "$CABDR/services/"
check_any "CA-B6b default-api: replica seeded on the pinned live-181 settingsResolver.js" \
  "ae4ada5ea8782f2efefa68b237213a06" "$(md5 "$CABDR/services/settingsResolver.js")"
CABD_BEFORE="$(treeprint "$CABDR")"
python3 "$CABDPKG/patch_supervision_policy_defaults.py" "$CABDR" \
  > "$LOGS/cab6b_da_check.log" 2>&1
check "CA-B6b default-api: --check exit 0" "0" "$?"
check "CA-B6b default-api: --check wrote nothing under its replica" "$CABD_BEFORE" "$(treeprint "$CABDR")"
CABD_PRE="$(md5 "$CABDR/services/settingsResolver.js")"
python3 "$CABDPKG/patch_supervision_policy_defaults.py" "$CABDR" --apply \
  > "$LOGS/cab6b_da_apply.log" 2>&1
check "CA-B6b default-api: --apply exit 0" "0" "$?"
CABD_POST="$(md5 "$CABDR/services/settingsResolver.js")"
if [ "$CABD_PRE" = "$CABD_POST" ]; then
  printf '    FAIL  %-56s the file did not move\n' "CA-B6b default-api: changed the bytes"; FAIL=$((FAIL + 1))
else
  printf '    PASS  %-56s %s -> %s\n' "CA-B6b default-api: changed the bytes" "$CABD_PRE" "$CABD_POST"; PASS=$((PASS + 1))
fi
node --check "$CABDR/services/settingsResolver.js" > "$LOGS/cab6b_da_nodecheck1.log" 2>&1
check "CA-B6b default-api: node --check settingsResolver.js" "0" "$?"
node --check "$CABDR/services/supervisionPolicyDefaults.js" > "$LOGS/cab6b_da_nodecheck2.log" 2>&1
check "CA-B6b default-api: node --check supervisionPolicyDefaults.js" "0" "$?"
python3 "$CABDPKG/patch_supervision_policy_defaults.py" "$CABDR" --apply \
  > "$LOGS/cab6b_da_reapply.log" 2>&1
check "CA-B6b default-api: idempotent re-apply exit 0" "0" "$?"
grep -q "ALREADY APPLIED" "$LOGS/cab6b_da_reapply.log"
check "CA-B6b default-api: idempotent re-apply prints ALREADY APPLIED" "0" "$?"
python3 "$CABDPKG/patch_supervision_policy_defaults.py" "$CABDR" --rollback --apply \
  > "$LOGS/cab6b_da_rollback.log" 2>&1
check "CA-B6b default-api: rollback exit 0" "0" "$?"
check "CA-B6b default-api: rollback restores the pinned pre-image byte for byte" \
  "ae4ada5ea8782f2efefa68b237213a06" "$(md5 "$CABDR/services/settingsResolver.js")"
[ -f "$CABDR/services/supervisionPolicyDefaults.js" ] && CABDLEFT=1 || CABDLEFT=0
check "CA-B6b default-api: rollback removed the installed registry" "0" "$CABDLEFT"
rm -rf "$CABDR"

head2 "1a4. CA-B6b supervision-policy-save-guard (dedicated replica, tenant-api)"
CABTPKG="$BP/tenant-api/supervision-policy-save-guard"
CABTR="$WORK/cab6b-tenant-api-replica"
rm -rf "$CABTR"
mkdir -p "$CABTR/controllers"
cp "$CABTPKG/tests/fixtures/pristine/controllers/CompanySettingsController.js" "$CABTR/controllers/"
check_any "CA-B6b tenant-api: replica seeded on the pinned live-181 CompanySettingsController.js" \
  "cfaa558e6bff3ea943f2a7da9a59eea0" "$(md5 "$CABTR/controllers/CompanySettingsController.js")"
CABT_BEFORE="$(treeprint "$CABTR")"
python3 "$CABTPKG/patch_supervision_policy_save_guard.py" "$CABTR" \
  > "$LOGS/cab6b_ta_check.log" 2>&1
check "CA-B6b tenant-api: --check exit 0" "0" "$?"
check "CA-B6b tenant-api: --check wrote nothing under its replica" "$CABT_BEFORE" "$(treeprint "$CABTR")"
CABT_PRE="$(md5 "$CABTR/controllers/CompanySettingsController.js")"
python3 "$CABTPKG/patch_supervision_policy_save_guard.py" "$CABTR" --apply \
  > "$LOGS/cab6b_ta_apply.log" 2>&1
check "CA-B6b tenant-api: --apply exit 0" "0" "$?"
CABT_POST="$(md5 "$CABTR/controllers/CompanySettingsController.js")"
if [ "$CABT_PRE" = "$CABT_POST" ]; then
  printf '    FAIL  %-56s the file did not move\n' "CA-B6b tenant-api: changed the bytes"; FAIL=$((FAIL + 1))
else
  printf '    PASS  %-56s %s -> %s\n' "CA-B6b tenant-api: changed the bytes" "$CABT_PRE" "$CABT_POST"; PASS=$((PASS + 1))
fi
node --check "$CABTR/controllers/CompanySettingsController.js" > "$LOGS/cab6b_ta_nodecheck1.log" 2>&1
check "CA-B6b tenant-api: node --check CompanySettingsController.js" "0" "$?"
node --check "$CABTR/helpers/supervisionPolicyEnforcement.js" > "$LOGS/cab6b_ta_nodecheck2.log" 2>&1
check "CA-B6b tenant-api: node --check supervisionPolicyEnforcement.js" "0" "$?"
python3 "$CABTPKG/patch_supervision_policy_save_guard.py" "$CABTR" --apply \
  > "$LOGS/cab6b_ta_reapply.log" 2>&1
check "CA-B6b tenant-api: idempotent re-apply exit 0" "0" "$?"
grep -q "ALREADY APPLIED" "$LOGS/cab6b_ta_reapply.log"
check "CA-B6b tenant-api: idempotent re-apply prints ALREADY APPLIED" "0" "$?"
python3 "$CABTPKG/patch_supervision_policy_save_guard.py" "$CABTR" --rollback --apply \
  > "$LOGS/cab6b_ta_rollback.log" 2>&1
check "CA-B6b tenant-api: rollback exit 0" "0" "$?"
check "CA-B6b tenant-api: rollback restores the pinned pre-image byte for byte" \
  "cfaa558e6bff3ea943f2a7da9a59eea0" "$(md5 "$CABTR/controllers/CompanySettingsController.js")"
[ -f "$CABTR/helpers/supervisionPolicyEnforcement.js" ] && CABTLEFT=1 || CABTLEFT=0
check "CA-B6b tenant-api: rollback removed the installed enforcement table" "0" "$CABTLEFT"
rm -rf "$CABTR"

# ---------------------------------------------------------------------------
# The socket-api and esl-manager ladders, replayed against the DATED live
# copies. Until RC2 phase 5 this script left both out and its header said
# e14/e15 were "being revised"; they are V2 now, e16-e25 are merged, and both
# ladders belong in the byte proof like everything else.
#
# ONE THING TO UNDERSTAND BEFORE READING THE MD5s. Every committed replica of
# socket-api's bundle is REDACTED: the live internal service secret was
# compiled into it as an env fallback, so the copy here has a 259-byte,
# same-length placeholder in its place (§0c). The replica therefore starts on
# 22228aaa..., not on the live 93518945..., and every md5 below is a REDACTED
# md5. The edits name BOTH generations outright in `require_md5` - the live
# bytes the patcher must accept on the host, and the redacted replica the
# harness patches - so nothing here is a relaxed pin. The live ladder is the
# one in docs/DEPLOY-CHAINS-RC2-2026-09-21.md.
head2 "1b. the socket-api ladder, on the dated live copy (redacted replica)"
SAPI="$BPC1"
SOCK="$R/socket-api/dist"
# Two dated reads of this file are in play: the 21 Sep 14:03 bytes and the
# 22 Sep 11:40 bytes another session wrote. Both are named, redacted md5s.
SOCK_BASES="22228aaa304a379d0c84e226ac0d05fa fc272eaf055d3ccf4a034d7050950585"
check_any "the replica starts on a read of socket-api we measured" "$SOCK_BASES" \
  "$(md5 "$SOCK/src/index.js")"
hop "e09 socket monitor scope" "socket-api/dist/src/index.js" "$SOCK_BASES" \
  bash "$SAPI/apply-socket-monitor-scope.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-monitor-scope.sh" --rollback --root "$SOCK"
hop "e14 socket hangup identity V2" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-hangup-identity.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-hangup-identity.sh" --rollback --root "$SOCK"
hop "e16 socket callctl identity" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-callctl-identity.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-callctl-identity.sh" --rollback --root "$SOCK"
hop "e18 socket transcript identity" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-transcript-identity.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-transcript-identity.sh" --rollback --root "$SOCK"
# e31, added 24 Sep 2026: audits every loop verb this bundle can act on, plus
# the new record-control event, before esl-manager is told. Inserted BETWEEN
# e18 and e21 - e21's require_md5 was re-measured onto e31's own output the
# same day it landed (see edits/e31_socket_incall_audit.py and e21's docstring).
hop "e31 socket incall audit" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-incall-audit.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-incall-audit.sh" --rollback --root "$SOCK"
hop "e21 socket internal call auth" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-internal-call-auth.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-internal-call-auth.sh" --rollback --root "$SOCK"
hop "e22 socket internal secret source" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-internal-secret-source.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-internal-secret-source.sh" --rollback --root "$SOCK"
hop "e23 socket transcribe login" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-transcribe-login.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-transcribe-login.sh" --rollback --root "$SOCK"
# The final re-audit round of 22 Sep continues the SAME ladder: the README's
# §4.1 puts the relay allowlist, the fail-closed gate and the removal of the
# socket login on top of e23, in that order, and each chains on the one before.
hop "e26 socket relay field allowlist" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-relay-field-allowlist.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-relay-field-allowlist.sh" --rollback --root "$SOCK"
hop "e27 socket internal gate fail closed" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-internal-gate-fail-closed.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-internal-gate-fail-closed.sh" --rollback --root "$SOCK"
hop "e30 socket transcribe login removed" "socket-api/dist/src/index.js" "-" \
  bash "$SAPI/apply-socket-transcribe-login-removed.sh" --apply --root "$SOCK"
roll bash "$SAPI/apply-socket-transcribe-login-removed.sh" --rollback --root "$SOCK"
note ""
note "  ORDER REFUSAL, the control for the ladder above: run a later rung"
note "  against the UNPATCHED replica and it must refuse, exit 3, writing"
note "  nothing. A ladder that applies in any order proves nothing about order."
SOCKX="$WORK/socket-order-control"
under_work "$SOCKX"
mkdir -p "$SOCKX/src"
# From the replica's OWN untouched original, not from $LIVE: with an overlay in
# play $LIVE still holds the base read, and the control would then prove the
# order against bytes this run never laddered.
cp -a "$ORIG/socket-api/dist/." "$SOCKX/"
sockx_before="$(md5 "$SOCKX/src/index.js")"
bash "$SAPI/apply-socket-internal-call-auth.sh" --apply --root "$SOCKX" > "$LOGS/socket-order-control.log" 2>&1
check "e21 on an unpatched replica: exit 3" "3" "$?"
check "e21 on an unpatched replica: wrote nothing" "$sockx_before" "$(md5 "$SOCKX/src/index.js")"
# The same control for the TOP of the ladder. e30 is the last rung, so it has
# the most to chain on and is the one most likely to be run out of order.
sockx_before="$(md5 "$SOCKX/src/index.js")"
bash "$SAPI/apply-socket-transcribe-login-removed.sh" --apply --root "$SOCKX" > "$LOGS/socket-order-control-e30.log" 2>&1
check "e30 on an unpatched replica: exit 3" "3" "$?"
check "e30 on an unpatched replica: wrote nothing" "$sockx_before" "$(md5 "$SOCKX/src/index.js")"

head2 "1d. the two D-R2 log fixes, on the 00:00 22 Sep read of 181"
note "  These are the ONLY hops in this script that touch chat-api, and the"
note "  only ones on a 22 Sep read. Neither chains on anything - they are"
note "  different services and different files from the ladder above - but the"
note "  README is explicit that both must land BEFORE the rotation, or the new"
note "  credential goes into the same two world-readable logs within hours."
LOGFIXR="$R/log-fixes"
if [ -f "$LOGFIXR/chat-api/dist/src/index.js" ]; then
  hop "e28 chat-api config log redaction" "log-fixes/chat-api/dist/src/index.js" \
    "86e33cf1465ccac044623be9379daeee" \
    bash "$SAPI/apply-chat-config-log-redaction.sh" --apply --root "$LOGFIXR/chat-api/dist"
  roll bash "$SAPI/apply-chat-config-log-redaction.sh" --rollback --root "$LOGFIXR/chat-api/dist"
else
  note "    FAIL  e28 has no replica to run against: $LOGFIXR/chat-api/dist"
  FAIL=$((FAIL + 1))
fi
if [ -f "$LOGFIXR/default-api/dist/services/SecurityAlertApiService.js" ]; then
  hop "e29 default-api alert error redaction" \
    "log-fixes/default-api/dist/services/SecurityAlertApiService.js" \
    "e3149d65cbd586a8b019cd8312e197f9" \
    bash "$SAPI/apply-default-alert-error-redaction.sh" --apply --root "$LOGFIXR/default-api/dist"
  roll bash "$SAPI/apply-default-alert-error-redaction.sh" --rollback --root "$LOGFIXR/default-api/dist"
else
  note "    FAIL  e29 has no replica to run against: $LOGFIXR/default-api/dist"
  FAIL=$((FAIL + 1))
fi

head2 "1c. the esl-manager ladder, on the dated live copy"
note "  esl-manager's replica carries no secret and is not redacted, so these"
note "  md5s are the live ones: e10 -> e15 V2 -> e17 -> e19."
note "  23 Sep 2026: re-staged from live-bytes-181/20260923T1150Z, a dated read"
note "  of 3b77824f70499e575aaccdf566b028fd (218,207 bytes, mtime 08:56:44), the"
note "  codex/multileg-controls deploy. The base this run picked for every OTHER"
note "  service ($(basename "$LIVE")) stays in place; only esl-manager's own"
note "  file is re-staged here, on top of it."
ESL_2309="$BP/live-bytes-181/20260923T1150Z/opt/esl-manager/lib/index.js"
if [ -f "$ESL_2309" ]; then
  cp -p "$ESL_2309" "$R/esl-manager/lib/index.js"
  check "esl-manager re-staged from 20260923T1150Z" "3b77824f70499e575aaccdf566b028fd" \
    "$(md5 "$R/esl-manager/lib/index.js")"
  # $ORIG was snapshotted from the $LIVE-based replica BEFORE this re-stage, so
  # it must be updated too or section 6's "byte-for-byte back" check compares
  # the post-rollback file against the WRONG baseline and fails on a file that
  # is actually fine.
  cp -p "$R/esl-manager/lib/index.js" "$ORIG/esl-manager/lib/index.js"
else
  note "  REFUSED: no backend-patches/live-bytes-181/20260923T1150Z esl-manager fixture on disk."
  note "           Falling back to $(basename "$LIVE")'s own esl-manager read."
  FAIL=$((FAIL + 1))
fi
hop "e10 esl monitor reach" "esl-manager/lib/index.js" \
  "3b77824f70499e575aaccdf566b028fd 1d1c58dc0c1da978fae1f559970d5753 5e8f15b4636cbdf7844d165092731187" \
  bash "$SAPI/apply-esl-monitor-reach.sh" --apply --root "$R/esl-manager/lib"
roll bash "$SAPI/apply-esl-monitor-reach.sh" --rollback --root "$R/esl-manager/lib"
hop "e15 esl hangup tenant V2" "esl-manager/lib/index.js" "-" \
  bash "$SAPI/apply-esl-hangup-tenant.sh" --apply --root "$R/esl-manager/lib"
roll bash "$SAPI/apply-esl-hangup-tenant.sh" --rollback --root "$R/esl-manager/lib"
hop "e17 esl callctl tenant" "esl-manager/lib/index.js" "-" \
  bash "$SAPI/apply-esl-callctl-tenant.sh" --apply --root "$R/esl-manager/lib"
roll bash "$SAPI/apply-esl-callctl-tenant.sh" --rollback --root "$R/esl-manager/lib"
# CA-Q9, 23 Sep 2026, DECIDED: e19 no longer refuses. Row 9 (OLD_CONFMEM, "our
# tenant proof in front of the other lane's member decision") is retired - the
# same rule CA-Q6 already applied to e15's removeCallToConf edit - because
# section 7's own confMemberControl gate genuinely refuses on today's bytes
# (unconditional return on !d.ok before any switch command, one of its own
# reasons is "requester-not-in-conference"). e19 re-cut to prove that gate is
# present instead of duplicating it. See CA-Q9 on the board and the docstring.
hop "e19 esl transcript tenant" "esl-manager/lib/index.js" "-" \
  bash "$SAPI/apply-esl-transcript-tenant.sh" --apply --root "$R/esl-manager/lib"
roll bash "$SAPI/apply-esl-transcript-tenant.sh" --rollback --root "$R/esl-manager/lib"

head2 "2. tenant-api"
hop "c2-recordings-scope tenant-api" "tenant-api/dist/routers/api.js" \
  "aeb73ddae0b79504cbbef0cb0e0af088" \
  python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T" --apply
roll python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T" --rollback
hop "c10-voicemail-access tenant-api" "tenant-api/dist/repositories/CallListRepository.js" \
  "a9e890a5881c1315c8e3dd556f8ee7bb" \
  python3 "$BP/c10-voicemail-access/patch_tenant_api_voicemail_access.py" --root "$T" --apply
roll python3 "$BP/c10-voicemail-access/patch_tenant_api_voicemail_access.py" --root "$T" --rollback
hop "internal auth tenant-api requires" "tenant-api/dist/middlewares/TenantAuthMiddleware.js" "-" \
  python3 "$BP/tenant-api/patch_tenant_internal_auth.py" \
    "$T/middlewares/TenantAuthMiddleware.js" --apply
# This rung had NO rollback registered. It was passing section 6 only because
# c2's rollback used to overwrite this file from its own backup whatever state
# it was in - which would have thrown the internal-auth edit away silently on a
# real host. c2's rollback now refuses a file that is not the one it installed,
# so the undo this rung always needed is registered here, at its own position.
rollraw "cp -p \"\$(ls -1t '$T'/middlewares/TenantAuthMiddleware.js.bak-internalauth-* | head -1)\" '$T/middlewares/TenantAuthMiddleware.js'"
# e25, tenant-api's half of the dual-secret PrivateCallAuth. In the ORDER at
# step 4 and in no ladder until the completeness check asked for it.
hop "e25 tenant private-call dual secret" "tenant-api/dist/middlewares/PrivateCallAuth.js" \
  "4b26650cd2f7881d9f2c07474bedf940" \
  bash "$BPC1/apply-tenant-private-call-dual-secret.sh" --apply --root "$T"
roll bash "$BPC1/apply-tenant-private-call-dual-secret.sh" --rollback --root "$T"

# ---------------------------------------------------------------------------
# 2b. THE SAME TENANT LADDER, FROM THE SECOND BASE.
#
# ADDED 22 September 2026. `LIVE` above is the 07:58 read, so the ladder in
# section 2 starts from CallListRepository.js `018c9bfc`. That is NOT what 181
# is on: an office developer put a self-only clause on one of the file's two
# call-list scope blocks at 11:55:26 and restarted tenant-api, leaving
# `c5ed107e`. The deployer's 14:29 read is committed under
# live-bytes-181/20260922T1429Z/ but nests one directory deeper than the glob
# above reaches, deliberately - laying it over the main replica would move the
# base every other documented tenant md5 is cut from.
#
# So the second base gets its own replica and its own full ladder, applied and
# then rolled back in exact reverse, with the module-load gate on the fully
# patched result. Both sets are in DEPLOY-CHAINS §2.2.
head2 "2b. the tenant-api ladder from the SECOND base (c5ed107e, live since 11:55)"
TC5="$WORK/tenant-c5ed"
under_work "$TC5"
rm -rf "$TC5"
mkdir -p "$TC5"
cp -a "$ORIG/tenant-api" "$TC5/"
T5="$TC5/tenant-api/dist"
printf '{ "type": "commonjs" }\n' > "$TC5/tenant-api/package.json"
READ1429="$BP/live-bytes-181/20260922T1429Z/tenant-api/var/www/prod/tenant-api/dist"
if [ ! -f "$READ1429/repositories/CallListRepository.js" ]; then
  note "    FAIL  the 14:29 read of 181 is not on this disk: $READ1429"
  FAIL=$((FAIL + 1))
else
for rel in repositories/CallListRepository.js middlewares/TenantAuthMiddleware.js \
           routers/api.js controllers/VoicemailController.js middlewares/PrivateCallAuth.js; do
  cp -p "$READ1429/$rel" "$T5/$rel"
done
cp -a "$T5" "$TC5/pristine"
note "  the second base, as read off 181 at 14:29 UTC on 22 September:"
check "2b: CallListRepository.js starts on the peer's bytes" \
  "c5ed107eacb8cbc37483487ca08c39cb" "$(md5 "$T5/repositories/CallListRepository.js")"
check "2b: TenantAuthMiddleware.js starts where the 07:58 read left it" \
  "c163590ec9ebda5265fe1082d3ba325c" "$(md5 "$T5/middlewares/TenantAuthMiddleware.js")"
check "2b: routers/api.js starts where the 07:58 read left it" \
  "aeb73ddae0b79504cbbef0cb0e0af088" "$(md5 "$T5/routers/api.js")"
# THE CONTROL for the base itself: the two bases differ by the peer's ONE line.
check "2b: the two bases differ on exactly one line" "1" \
  "$(diff "$ORIG/tenant-api/dist/repositories/CallListRepository.js" \
          "$T5/repositories/CallListRepository.js" | grep -c '^>')"
check "2b: and that line is the peer's self_only clause" "1" \
  "$(grep -c 'request.self_only === true' "$T5/repositories/CallListRepository.js")"

# A dry run on this base must write nothing either.
tc5_before="$(treeprint "$T5")"
python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T5" --check \
  > "$LOGS/2b-c2-check.log" 2>&1
check "2b: c2 --check exit 0" "0" "$?"
check "2b: c2 --check wrote nothing under the replica" "$tc5_before" "$(treeprint "$T5")"
grep -q "plain x1, self_only x1" "$LOGS/2b-c2-check.log"
check "2b: and it names BOTH anchor shapes it found" "0" "$?"

# --- rung 1: c2-recordings-scope --------------------------------------------
python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T5" --apply \
  > "$LOGS/2b-c2-apply.log" 2>&1
check "2b: c2 tenant half exit 0" "0" "$?"
tc5_c2_position="$(md5 "$T5/repositories/CallListRepository.js")"
check "2b: c2 -> CallListRepository.js" "553a7345796bb2bb8bfd05d8f7615ee3" "$tc5_c2_position"
check "2b: c2 -> TenantAuthMiddleware.js" "c705f6172fc8ebed4c8f09999d2977ad" \
  "$(md5 "$T5/middlewares/TenantAuthMiddleware.js")"
check "2b: c2 -> routers/api.js" "edba087d14e253239ab75f565666dc10" \
  "$(md5 "$T5/routers/api.js")"
# The whole point of the re-cut anchor: the peer's line is still there, once.
check "2b: the peer's self_only line survives c2, exactly once" "1" \
  "$(grep -c 'request.self_only === true' "$T5/repositories/CallListRepository.js")"
check "2b: and BOTH call-list blocks were narrowed" "2" \
  "$(grep -c 'supervisor reaches their contact centres' "$T5/repositories/CallListRepository.js")"
for f in repositories/CallListRepository.js middlewares/TenantAuthMiddleware.js routers/api.js \
         utils/recordingScope.js utils/tenantRecordingScope.js utils/recordingRowHandler.js; do
  node --check "$T5/$f" > "$LOGS/2b-nodecheck.log" 2>&1
  check "2b: node --check $f" "0" "$?"
done
# Idempotence, on this base as on the other.
tc5_js="$( (cd "$T5" && find . -name '*.js' -type f | sort | xargs md5sum) | md5sum | cut -d' ' -f1)"
python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T5" --apply \
  > "$LOGS/2b-c2-reapply.log" 2>&1
check "2b: a second c2 --apply exits 0" "0" "$?"
check "2b: and moves no .js byte" "$tc5_js" \
  "$( (cd "$T5" && find . -name '*.js' -type f | sort | xargs md5sum) | md5sum | cut -d' ' -f1)"

# --- rung 2: c10-voicemail-access -------------------------------------------
python3 "$BP/c10-voicemail-access/patch_tenant_api_voicemail_access.py" --root "$T5" --apply \
  > "$LOGS/2b-c10-apply.log" 2>&1
check "2b: c10 tenant half exit 0" "0" "$?"
check "2b: c10 -> CallListRepository.js" "4b5d7d72e74c049449b3bf2d12de2bad" \
  "$(md5 "$T5/repositories/CallListRepository.js")"
check "2b: c10 -> VoicemailController.js" "1c0e0a1e0fe402686f32a404c881148f" \
  "$(md5 "$T5/controllers/VoicemailController.js")"

# THE ORDER CONTROL, on a SEPARATE copy of the same base. Re-running c2 on the
# tree above would prove nothing: c2's marker is on the file, so a second run is
# correctly a no-op. The question is what c2 does to a file c10 reached FIRST,
# which is the mistake a deployer can actually make. It must refuse, exit 3, and
# move nothing. A ladder that applies in any order proves nothing about order.
TC5O="$WORK/tenant-c5ed-order-control"
under_work "$TC5O"
rm -rf "$TC5O"
mkdir -p "$TC5O"
cp -a "$TC5/pristine" "$TC5O/dist"
check "2b CONTROL: the copy starts on the peer's bytes" \
  "c5ed107eacb8cbc37483487ca08c39cb" "$(md5 "$TC5O/dist/repositories/CallListRepository.js")"
python3 "$BP/c10-voicemail-access/patch_tenant_api_voicemail_access.py" --root "$TC5O/dist" --apply \
  > "$LOGS/2b-order-control-c10.log" 2>&1
check "2b CONTROL: c10 alone on the base exits 0" "0" "$?"
tc5_order="$(md5 "$TC5O/dist/repositories/CallListRepository.js")"
python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$TC5O/dist" --apply \
  > "$LOGS/2b-order-control.log" 2>&1
check "2b CONTROL: c2 run AFTER c10 refuses, exit 3" "3" "$?"
check "2b CONTROL: and it moved no bytes" "$tc5_order" \
  "$(md5 "$TC5O/dist/repositories/CallListRepository.js")"
grep -q "018c9bfc" "$LOGS/2b-order-control.log" && grep -q "c5ed107e" "$LOGS/2b-order-control.log"
check "2b CONTROL: and the refusal prints BOTH accepted bases" "0" "$?"
# AND THE CONTROL FOR THE CONTROL: c2 in the right order on the same base is
# accepted. A refusal that refuses everything says nothing about order.
check "2b CONTROL: c2 FIRST on the same base was accepted (above)" \
  "553a7345796bb2bb8bfd05d8f7615ee3" "$tc5_c2_position"
# Nothing under the control copy is left for later sections to trip over.
check "2b CONTROL: c2 left no marker on the control copy" "0" \
  "$(grep -c 'MCM_RECORDING_SCOPE_V1' "$TC5O/dist/repositories/CallListRepository.js" || true)"

# --- rung 3: the internal-auth requirer, rung 4: e25 -------------------------
python3 "$BP/tenant-api/patch_tenant_internal_auth.py" \
  "$T5/middlewares/TenantAuthMiddleware.js" --apply > "$LOGS/2b-internalauth.log" 2>&1
check "2b: internal-auth requirer exit 0" "0" "$?"
check "2b: internal-auth -> TenantAuthMiddleware.js" "95f00ee79fe24c25f2ced1e3cba19257" \
  "$(md5 "$T5/middlewares/TenantAuthMiddleware.js")"
bash "$BPC1/apply-tenant-private-call-dual-secret.sh" --apply --root "$T5" \
  > "$LOGS/2b-e25.log" 2>&1
check "2b: e25 tenant dual secret exit 0" "0" "$?"
check "2b: e25 -> PrivateCallAuth.js" "a143462dd85d6823dfdd411ff5e39b65" \
  "$(md5 "$T5/middlewares/PrivateCallAuth.js")"

# --- the fully patched second-base tree LOADS -------------------------------
node "$ROOT/scripts/module-load-gate.cjs" "$TC5/tenant-api" --service tenant-api --fully-patched \
  > "$LOGS/2b-module-load-gate.log" 2>&1
T5RC=$?
sed 's/^/  /' "$LOGS/2b-module-load-gate.log" | tail -10
check "2b: every tenant-api module loads on the fully patched second base" "0" "$T5RC"

# --- every rollback, in EXACT REVERSE ---------------------------------------
note ""
note "  2b rollbacks, in exact reverse: e25, internal-auth, c10, c2."
bash "$BPC1/apply-tenant-private-call-dual-secret.sh" --rollback --root "$T5" \
  > "$LOGS/2b-rb-e25.log" 2>&1 < /dev/null
check "2b: e25 rollback exit 0" "0" "$?"
cp -p "$(ls -1t "$T5"/middlewares/TenantAuthMiddleware.js.bak-internalauth-* | head -1)" \
  "$T5/middlewares/TenantAuthMiddleware.js"
check "2b: internal-auth undone from its own backup" "c705f6172fc8ebed4c8f09999d2977ad" \
  "$(md5 "$T5/middlewares/TenantAuthMiddleware.js")"
python3 "$BP/c10-voicemail-access/patch_tenant_api_voicemail_access.py" --root "$T5" --rollback \
  > "$LOGS/2b-rb-c10.log" 2>&1 < /dev/null
check "2b: c10 rollback exit 0" "0" "$?"
check "2b: c10 rollback puts CallListRepository.js back on c2's position" \
  "553a7345796bb2bb8bfd05d8f7615ee3" "$(md5 "$T5/repositories/CallListRepository.js")"
python3 "$BP/c2-recordings-scope/patch_tenant_api_recording_scope.py" --root "$T5" --rollback \
  > "$LOGS/2b-rb-c2.log" 2>&1 < /dev/null
check "2b: c2 rollback exit 0" "0" "$?"
check "2b: c2 rollback puts the PEER'S OWN BYTES back" \
  "c5ed107eacb8cbc37483487ca08c39cb" "$(md5 "$T5/repositories/CallListRepository.js")"
tc5_differ=0
while IFS= read -r rel; do
  cmp -s "$TC5/pristine/$rel" "$T5/$rel" || { note "    DIFFERS  $rel"; tc5_differ=$((tc5_differ + 1)); }
done < <(cd "$TC5/pristine" && find . -type f -printf '%P\n' | sort)
check "2b: every file of the second base is byte-for-byte back" "0" "$tc5_differ"
tc5_extra="$( (cd "$T5" && find . -type f ! -name '*.bak-*' ! -name '*.manifest.json' -printf '%P\n' | sort) \
  | comm -13 <(cd "$TC5/pristine" && find . -type f -printf '%P\n' | sort) - | wc -l)"
check "2b: no installed file is left behind (backups excepted)" "0" "$tc5_extra"
fi

head2 "3. crm-integration-api, order independent"
hop "crm owner scope" "crm-integration-api/dist/src/index.js" \
  "7039913a66eff03573243950c20b8c16" \
  python3 "$BP/crm-integration-api/patch_crm_owner_scope.py" \
    --target "$R/crm-integration-api/dist/src/index.js" --apply
# both crm rollbacks take their target through TARGET in the environment.
roll env TARGET="$R/crm-integration-api/dist/src/index.js" bash "$BP/crm-integration-api/rollback-crm-owner-scope.sh" --apply
hop "crm integration health" "crm-integration-api/dist/src/index.js" "-" \
  python3 "$BP/crm-integration-api/patch_integration_health.py" \
    --path "$R/crm-integration-api/dist/src/index.js" --apply
roll bash "$BP/crm-integration-api/rollback-integration-health.sh" --apply --path "$R/crm-integration-api/dist/src/index.js"

head2 "3b. the refusals that have to happen, each with an acceptance beside it"
# A whole-file mismatch used to be a NOTE in c7 and c14: they patched a file
# they had not checked and said so in passing. Both refuse exit 3 now. The
# CONTROL is the accepted case: without it, exit 3 would only mean "it refuses
# everything".
FOREIGN="$WORK/foreign"
rm -rf "$FOREIGN"; mkdir -p "$FOREIGN/controllers/Roles" "$FOREIGN/models" "$FOREIGN/lib"
tar -xzf "$CLOSURE" -C "$FOREIGN" --strip-components=2 \
    default-api/dist/controllers/UserController.js \
    default-api/dist/controllers/Roles/index.js \
    default-api/dist/models/DIDNumber.js 2>/dev/null
printf '\n// a byte nobody in this programme wrote\n' >> "$FOREIGN/controllers/UserController.js"
printf '\n// a byte nobody in this programme wrote\n' >> "$FOREIGN/controllers/Roles/index.js"
before_u="$(md5 "$FOREIGN/controllers/UserController.js")"
python3 "$BP/default-api/c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py" \
  --target "$FOREIGN/controllers/UserController.js" --apply > "$LOGS/c7-refusal.log" 2>&1
check "c7 REFUSES a whole-file mismatch, exit 3" "3" "$?"
check "c7 wrote nothing" "$before_u" "$(md5 "$FOREIGN/controllers/UserController.js")"
grep -q "REFUSED: whole-file md5 is" "$LOGS/c7-refusal.log"
check "  and says which md5 it found and which it accepts" "0" "$?"
before_r="$(md5 "$FOREIGN/controllers/Roles/index.js")"
python3 "$BP/default-api/c14-reserved-role-names/patch_c14_reserved_role_names.py" \
  --target "$FOREIGN/controllers/Roles/index.js" --apply > "$LOGS/c14-refusal.log" 2>&1
check "c14 REFUSES a whole-file mismatch, exit 3" "3" "$?"
check "c14 wrote nothing" "$before_r" "$(md5 "$FOREIGN/controllers/Roles/index.js")"
# THE CONTROLS. The same trees with the extra byte taken off must be accepted.
CTRL="$WORK/refusal-control"
rm -rf "$CTRL"; mkdir -p "$CTRL/controllers/Roles" "$CTRL/models" "$CTRL/lib"
tar -xzf "$CLOSURE" -C "$CTRL" --strip-components=2 \
    default-api/dist/controllers/UserController.js \
    default-api/dist/controllers/Roles/index.js \
    default-api/dist/models/DIDNumber.js 2>/dev/null
python3 "$BP/default-api/c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py" \
  --target "$CTRL/controllers/UserController.js" --apply > "$LOGS/c7-control.log" 2>&1
check "  CONTROL: c7 accepts the same tree unaltered" "0" "$?"
python3 "$BP/default-api/c14-reserved-role-names/patch_c14_reserved_role_names.py" \
  --target "$CTRL/controllers/Roles/index.js" --apply > "$LOGS/c14-control.log" 2>&1
check "  CONTROL: c14 accepts the same tree unaltered" "0" "$?"

head2 "4. the FULLY patched tree loads"
# Run on the fully patched tree, never per package: RequireWorkdayPermission
# throws at MODULE LOAD on an unknown guard key, so a package that is fine on
# its own can still stop the API from starting once the routers are on too.
node "$BPC1/exercise/module-load-and-symbols.cjs" "$MLWORK" > "$LOGS/module-load.log" 2>&1
MRC=$?
sed 's/^/  /' "$LOGS/module-load.log" | tail -30
check "module-load and symbol checks on the fully patched tree" "0" "$MRC"

# ---------------------------------------------------------------------------
# 4b. THE MODULE-LOAD GATE, ON THE REPLICA THE LADDER ABOVE JUST BUILT.
#
# The harness in 4 builds its OWN seven-file mirror and applies only the
# c1-guard-dist ladder, so the combination that took default-api down at 13:04
# on 22 September 2026 — contact-center-authz's campaignRoute edit on top of
# that ladder — was never loaded anywhere until pm2 loaded it in production.
# This one runs against $R, the tree every hop in section 1 has been applied
# to, and it REQUIRES every router the app mounts plus every file the ORDER
# names. Any throw at load is a failure, because a throw at load is the API
# not starting.
#
# It runs HERE, before the rollbacks in section 6, because after those every
# file is back where it started and there is no patched tree left to load.
head2 "4b. the module-load gate on the fully patched replica"
node "$ROOT/scripts/module-load-gate.cjs" "$DA" --service default-api --fully-patched \
  > "$LOGS/module-load-gate-default-api.log" 2>&1
GRC=$?
sed 's/^/  /' "$LOGS/module-load-gate-default-api.log" | tail -22
check "default-api: every module loads on the fully patched replica" "0" "$GRC"

node "$ROOT/scripts/module-load-gate.cjs" "$TA" --service tenant-api --fully-patched \
  > "$LOGS/module-load-gate-tenant-api.log" 2>&1
TRC=$?
sed 's/^/  /' "$LOGS/module-load-gate-tenant-api.log" | tail -12
check "tenant-api: every module loads on the fully patched replica" "0" "$TRC"

# THE CONTROL. A gate that cannot fail says nothing, so the same gate is run
# over a scratch COPY with a temporal dead zone planted in it, and that run has
# to fail. The planted file still passes `node --check`, which is the whole
# argument for this gate existing.
GATECTRL="$WORK/module-load-control"
under_work "$GATECTRL"
rm -rf "$GATECTRL"; mkdir -p "$GATECTRL"
cp -a "$DA/dist" "$GATECTRL/dist"
printf '{ "type": "commonjs" }\n' > "$GATECTRL/package.json"
node "$ROOT/scripts/module-load-gate.cjs" "$GATECTRL" --service default-api --control \
  > "$LOGS/module-load-gate-control.log" 2>&1
check "  CONTROL: a planted temporal dead zone FAILS the gate" "0" "$?"
grep -q "node --check on the planted file: exit 0" "$LOGS/module-load-gate-control.log"
check "  and node --check passed on that same planted file" "0" "$?"
grep -q "before initialization" "$LOGS/module-load-gate-control.log"
check "  and the gate names the error the API died of" "0" "$?"

head2 "5. the switch chain, on its own replica"
bash "$BP/c10-voicemail-levels/exercise/run-switch-chain.sh" > "$LOGS/switch-chain.log" 2>&1
check "run-switch-chain.sh exit 0" "0" "$?"
grep -q "py_compile OK on the fully chained file" "$LOGS/switch-chain.log"
check "the fully chained dialplan compiles" "0" "$?"
grep -q "restored to pre-patch: yes" "$LOGS/switch-chain.log"
check "the switch rollback restores the pre-patch bytes" "0" "$?"
python3 "$BP/switch/test_target_argument_order.py" > "$LOGS/switch-argv.log" 2>&1
check "both C4/C13 argument orders read the same target" "0" "$?"

# All eight step-6 packages (C4/C13/C14/C10-group-mailbox/C12x2/caller-id-policy/
# supervision-policy-defaults), on the newest dated live-bytes-181 read of the
# router, then rolled back in exact reverse. Rung 7 (caller-id-policy,
# CA-B2/CA-Q10) added 24 Sep 2026; rung 8 (supervision-policy-defaults, CA-B6b)
# added the same day.
note ""
note "  the router ladder, on the newest dated live read:"
sed -n '/^base /,/^LADDER RESTORED/p' "$LOGS/switch-chain.log" | sed 's/^/    /'
grep -q "^LADDER c12room exit=0" "$LOGS/switch-chain.log"
check "the full 7-package ladder reaches hop 5 (c12-room-operators)" "0" "$?"
grep -qE "^LADDER cip +exit=0" "$LOGS/switch-chain.log"
check "the full 7-package ladder reaches hop 6/rung 7 (caller-id-policy)" "0" "$?"
grep -q "LADDER py_compile OK on the full-ladder file" "$LOGS/switch-chain.log"
check "the full-ladder file compiles" "0" "$?"
grep -q "LADDER RESTORED to base: yes" "$LOGS/switch-chain.log"
check "the full ladder rolls back in exact reverse to the base md5" "0" "$?"
grep -q "LADDER no installed files left behind: yes" "$LOGS/switch-chain.log"
check "no file the ladder installed is left behind after rollback" "0" "$?"

head2 "5a. the python module-load gate, on the fully-ladder replica"
# node --check has no python equivalent claim: py_compile proves the file
# PARSES, not that it LOADS. Build a fresh full-ladder replica (same base
# run-switch-chain.sh picked) and import it for real, pymysql stubbed.
# dialplan_service.py does `from channel_limit import ...` etc. at module
# scope, so the sibling *.py files it lives beside on 181 must sit next to it
# too, or the gate reports an ImportError that is really "fixture
# incomplete", not a defect in the six packages. None of the six packages
# WRITE those siblings (git status confirms - the ladder only touches
# dialplan_service.py, routing_options.py, group_mailbox.py,
# c12_caller_id_name.py, c12_room_members.py) so per COMMON-RULES they are
# not committed here; they are read from the scratch replica named in the
# brief, overridable with MCM_FSX_SIBLINGS_DIR.
FSXSIB="${MCM_FSX_SIBLINGS_DIR:-$ROOT/../fsx-live}"
FSXG="$WORK/fsxml-gate"
under_work "$FSXG"
rm -rf "$FSXG"; mkdir -p "$FSXG"
FSXSRC="$(ls -1 "$BP"/live-bytes-181/*/opt/fs-xml-api-1.2.5/dialplan_service.py 2>/dev/null | sort | tail -1)"
cp "$FSXSRC" "$FSXG/dialplan_service.py"
FSXSIBCOUNT=0
if [ -d "$FSXSIB" ]; then
  for sib in call_waiting.py campaign_connect.py channel_limit.py consent_notice.py \
             mwi.py person_endpoints.py queue_media.py toll_fraud.py voicemail_inbox.py; do
    if [ -f "$FSXSIB/$sib" ]; then
      cp "$FSXSIB/$sib" "$FSXG/$sib"
      FSXSIBCOUNT=$((FSXSIBCOUNT + 1))
    fi
  done
fi
if [ "$FSXSIBCOUNT" -eq 0 ]; then
  note "  REFUSED: no fs-xml-api sibling-module replica at $FSXSIB (MCM_FSX_SIBLINGS_DIR)."
  note "           dialplan_service.py imports these at module scope; the gate cannot run without them."
  FAIL=$((FAIL + 1))
else
FSXM() { md5sum "$FSXG/dialplan_service.py" | cut -d' ' -f1; }
FB=$(FSXM); python3 "$BP/switch/c4-office-hours-resolved/patch_office_hours_resolved.py" "$FSXG/dialplan_service.py" --apply --accept-md5 "$FB" > "$LOGS/fsxg-c4.log" 2>&1
FB=$(FSXM); python3 "$BP/switch/c13-open-closed-routing/patch_routing_options.py" "$FSXG/dialplan_service.py" --apply --accept-md5 "$FB" > "$LOGS/fsxg-c13.log" 2>&1
FB=$(FSXM); python3 "$BP/switch/c14-switch-policy-parity/patch_switch_policy_parity.py" --root "$FSXG" --apply --accept-md5 "$FB" > "$LOGS/fsxg-c14.log" 2>&1
FB=$(FSXM); python3 "$BP/c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py" --root "$FSXG" --apply --accept-md5 "$FB" > "$LOGS/fsxg-c10.log" 2>&1
python3 "$BP/fs-xml-api/c12-caller-id-name/apply-c12-caller-id-name.py" --target "$FSXG/dialplan_service.py" --apply > "$LOGS/fsxg-c12name.log" 2>&1
python3 "$BP/fs-xml-api/c12-room-operators/apply-c12-room-operators.py" --target "$FSXG/dialplan_service.py" --apply > "$LOGS/fsxg-c12room.log" 2>&1
FB=$(FSXM); FB=$(FSXM); python3 "$BP/switch/caller-id-policy/patch_caller_id_policy.py" --root "$FSXG" --apply --accept-md5 "$FB" > "$LOGS/fsxg-cip.log" 2>&1
check "  rung 7 (caller-id-policy) applies on the module-load replica" "0" "$?"
FB=$(FSXM); python3 "$BP/switch/supervision-policy-defaults/patch_switch_supervision_policy_defaults.py" --root "$FSXG" --apply --accept-md5 "$FB" > "$LOGS/fsxg-spd.log" 2>&1
check "  rung 8 (supervision-policy-defaults) applies on the module-load replica" "0" "$?"
for f in dialplan_service.py routing_options.py group_mailbox.py c12_caller_id_name.py c12_room_members.py; do
  python3 -m py_compile "$FSXG/$f" > "$LOGS/fsxg-pycompile-$f.log" 2>&1
  check "  py_compile: $f" "0" "$?"
done
python3 "$ROOT/scripts/python-module-load-gate.py" "$FSXG" --service fs-xml-api > "$LOGS/fsxg-gate.log" 2>&1
GRC2=$?
sed 's/^/  /' "$LOGS/fsxg-gate.log"
check "fs-xml-api: dialplan_service.py imports for real on the fully-ladder replica" "0" "$GRC2"

python3 "$ROOT/scripts/python-module-load-gate.py" "$FSXG" --service fs-xml-api --control \
  > "$LOGS/fsxg-gate-control.log" 2>&1
sed 's/^/  /' "$LOGS/fsxg-gate-control.log"
check "  CONTROL: a planted NameError FAILS the gate" "0" "$?"
grep -q "py_compile.*exit 0" "$LOGS/fsxg-gate-control.log"
check "  and py_compile passed on that same planted file" "0" "$?"
grep -q "NameError" "$LOGS/fsxg-gate-control.log"
check "  and the gate names the error the router died of" "0" "$?"
fi

# ---------------------------------------------------------------------------
# AUDIT D-A10. `default-api/c13-routing-options` was in the deploy ORDER and in
# neither this script nor DEPLOY-CHAINS, so a developer following the byte
# detail would complete the call-router chain and never run it. It goes LAST of
# the C13 work, AFTER the two switch patches above: it is the hop that adds
# `capabilities.routing_options: true` to the office catalogue. Run before the
# switch reads the key, it turns three honest read-only previews into three
# inert controls; left out, the office API refuses `routing_options` with a 400
# before the transaction opens.
head2 "5b. default-api c13-routing-options — LAST of the C13 work"
C13REG="$R/default-api/dist/services/policyRegistry.js"
C13PATCH="$BP/default-api/c13-routing-options/patch-dist-routing-options.cjs"
dryrun_writes_nothing "c13 routing options (default-api)" \
  node "$C13PATCH" "$C13REG"
hop "c13 routing options (default-api)" "default-api/dist/services/policyRegistry.js" \
  "58ffc7c95e8f3e2951043565ec2ac7a5" \
  node "$C13PATCH" "$C13REG" --apply
roll node "$C13PATCH" "$C13REG" --rollback
grep -q "capabilities: { routing_options:" "$C13REG"
check "the office catalogue now reports the capability" "0" "$?"
node "$BP/default-api/c13-routing-options/test-routing-options-contract.cjs" "$C13REG" \
  > "$LOGS/c13-contract.log" 2>&1
check "the registry contract test passes on the patched file" "0" "$?"
# A second --apply must be a no-op, and a foreign file must be refused.
node "$C13PATCH" "$C13REG" --apply > "$LOGS/c13-reapply.log" 2>&1
check "a second --apply is a no-op" "0" "$?"
grep -q "ALREADY APPLIED" "$LOGS/c13-reapply.log"
check "and it says already applied" "0" "$?"
refuse "c13 routing options: a foreign file" "default-api/dist/services/MediaApiService.js" "1" \
  node "$C13PATCH" "$R/default-api/dist/services/MediaApiService.js" --apply

head2 "THE LADDER"
printf '%s\n' "$LADDER" | awk -F'|' 'NF==4 {printf "  %-40s %-54s %s -> %s\n", $1, $2, substr($3,1,8), substr($4,1,8)}'

# ---------------------------------------------------------------------------
# THE CHECK THAT ASKS WHETHER THE LADDER IS THE RIGHT LADDER. Everything above
# asks whether each hop landed where this release says; this asks whether the
# hops above are the hops the ORDER calls for. Twice on 22 September 2026 they
# were not and the run was green anyway - c6b/user-controller, then d6, whose
# two live controllers had a row between them of exactly none. It runs HERE,
# before section 6, because it needs the fully patched tree: an "also written"
# claim is verified by the file having moved and a "read only" claim by its
# not having, and after the rollbacks every file is back where it started.
head2 "5c. COMPLETENESS — is this ladder the ladder the ORDER asks for?"
printf '%s\n' "$LADDER" | awk -F'|' 'NF==4 {printf "%s\t%s\t%s\t%s\n", $1, $2, $3, $4}' \
  > "$WORK/ladder.tsv"
printf '%s\n' "$LABELS" | sed '/^$/d' > "$WORK/labels.txt"
node "$HERE/check-deploy-order-complete.cjs" \
  "$ROOT/docs/deploy-order.json" "$WORK/ladder.tsv" "$WORK/labels.txt" \
  "$R" "$ORIG" "$LOGS" > "$LOGS/completeness.log" 2>&1
CRC=$?
sed '/^RESULT /d' "$LOGS/completeness.log"
cpass="$(sed -n 's/^RESULT pass=\([0-9]*\) .*/\1/p' "$LOGS/completeness.log")"
cfail="$(sed -n 's/^RESULT .*fail=\([0-9]*\)$/\1/p' "$LOGS/completeness.log")"
if [ -z "${cpass:-}" ]; then
  note "    FAIL  the completeness check produced no RESULT line (exit $CRC)"
  tail -20 "$LOGS/completeness.log" | sed 's/^/          /'
  FAIL=$((FAIL + 1))
else
  PASS=$((PASS + cpass))
  FAIL=$((FAIL + cfail))
  note ""
  note "  completeness: $cpass passed, $cfail failed"
fi

# THE CONTROL FOR THE CHECK ITSELF. A completeness check that passes whatever
# it is given is the thing that was wrong before. So the same check is run
# again over a ladder and a label list with d6's hop cut out of both - exactly
# the state the branch was in this morning - and it must FAIL, and must name
# d6 and both of d6's files.
note ""
note "  THE CONTROL: the same check, on this run's evidence with d6's hop"
note "  removed from it. That is the state the branch was in at 884d6eb2."
grep -v '^d6 menu-delete-keeps-routing' "$WORK/ladder.tsv" > "$WORK/ladder-no-d6.tsv"
grep -v '^d6 menu-delete-keeps-routing' "$WORK/labels.txt" > "$WORK/labels-no-d6.txt"
check "the control's ladder really is missing d6's two rows" "2" \
  "$(( $(wc -l < "$WORK/ladder.tsv") - $(wc -l < "$WORK/ladder-no-d6.tsv") ))"
node "$HERE/check-deploy-order-complete.cjs" \
  "$ROOT/docs/deploy-order.json" "$WORK/ladder-no-d6.tsv" "$WORK/labels-no-d6.txt" \
  "$R" "$ORIG" "$LOGS" > "$LOGS/completeness-control.log" 2>&1
check "CONTROL: the completeness check FAILS without d6's hop" "1" "$?"
grep -q "FAIL  d6-menu-delete-keeps-routing: exercised by this run" "$LOGS/completeness-control.log"
check "  and it names d6 as the package that was never driven" "0" "$?"
# THE SECOND CONTROL, for the FILE tier rather than the package tier. d6 stays
# in the label list, so the package counts as driven, and only its ladder rows
# are gone - which is the shape the defect actually had: the hop was written
# down nowhere, but nobody was checking the files either.
node "$HERE/check-deploy-order-complete.cjs" \
  "$ROOT/docs/deploy-order.json" "$WORK/ladder-no-d6.tsv" "$WORK/labels.txt" \
  "$R" "$ORIG" "$LOGS" > "$LOGS/completeness-control-files.log" 2>&1
check "CONTROL: it FAILS on the two files even when d6 was driven" "1" "$?"
grep -q "FAIL  d6-menu-delete-keeps-routing: controllers/Tenant/TenantController.js has a ladder row of its own" \
  "$LOGS/completeness-control-files.log"
check "  and it names TenantController.js as the file with no row" "0" "$?"
grep -q "FAIL  d6-menu-delete-keeps-routing: controllers/Tenant/TenantDepartmentController.js has a ladder row of its own" \
  "$LOGS/completeness-control-files.log"
check "  and TenantDepartmentController.js, d6's second file, too" "0" "$?"
# and the acceptance beside the refusal: the unaltered evidence passes.
check "  CONTROL: the same check on the real ladder passes" "0" "$cfail"

head2 "6. every rollback, in EXACT REVERSE"
printf '%s\n' "$ROLLBACK_PLAN" > "$WORK/rollback-plan.sh"
n=0
while IFS= read -r line; do
  [ -n "$line" ] || continue
  case "$line" in '#'*) continue ;; esac
  n=$((n + 1))
  # < /dev/null matters: without it a patcher given an empty argument reads
  # the REST OF THE PLAN off stdin and tries to run it as a script.
  eval "$line" > "$LOGS/rollback-$n.log" 2>&1 < /dev/null
  rc=$?
  if [ $rc -ne 0 ]; then
    printf '    FAIL  rollback %-2s exit %-46s %s\n' "$n" "$rc" "$(printf '%s' "$line" | sed 's#.*/##' | cut -c1-60)"
    FAIL=$((FAIL + 1))
    sed 's/^/          /' "$LOGS/rollback-$n.log" | tail -6
  else
    PASS=$((PASS + 1))
  fi
done < "$WORK/rollback-plan.sh"
note "  $n rollbacks run, in exact reverse of the order they were applied"

note ""
note "  the replica, byte for byte against the live copy it was built from:"
differ=0
while IFS= read -r rel; do
  if ! cmp -s "$ORIG/$rel" "$R/$rel"; then
    note "    DIFFERS  $rel   $(md5 "$ORIG/$rel") -> $(md5 "$R/$rel")"
    differ=$((differ + 1))
  fi
done < <(cd "$ORIG" && find . -type f -printf '%P\n' | sort)
check "every original file is byte-for-byte back" "0" "$differ"
extra="$( (cd "$R" && find . -type f ! -name '*.bak-*' ! -name '*.pre-rollback-*' ! -path './*/.*-backup/*' -printf '%P\n' | sort) | comm -13 <(cd "$ORIG" && find . -type f -printf '%P\n' | sort) - | grep -v '__pycache__' | wc -l)"
note "  files left behind after every rollback (backups excepted):"
(cd "$R" && find . -type f ! -name '*.bak-*' ! -name '*.pre-rollback-*' ! -path './*/.*-backup/*' -printf '%P\n' | sort) \
  | comm -13 <(cd "$ORIG" && find . -type f -printf '%P\n' | sort) - | grep -v '__pycache__' | sed 's/^/    /' 
check "no installed file is left behind (backups excepted)" "0" "$extra"

head2 "RESULT"
note "  checks passed: $PASS    checks failed: $FAIL"
note "  logs: $LOGS"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
