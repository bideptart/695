#!/usr/bin/env bash
#
# The build gate, with the three stages reported SEPARATELY and with their own
# true exit codes.
#
# Why this exists
# ---------------
# `.claude/agents/fullstack-engineer.md` says "npm run build runs test:core then
# tsc -b then vite build. All three pass before you claim anything." On 20 Sep
# 2026 a builder recorded "npm run build exited 0" for a build that exits 1. The
# command had been run as:
#
#     npm run build 2>&1 | tail -30
#
# A pipeline's exit status is the LAST command's, so that reads `tail`
# succeeding as `npm` succeeding. It is silent, it looks right, and it passes
# review. This script removes the opportunity: nothing here is piped, every
# stage's status is captured into a variable the moment it exits, and the table
# at the end prints those variables.
#
# It also refuses to blur two different failures. `npm run build` chains with
# `&&`, so the first stage to fail hides the rest, and an environment fault
# (cannot write dist/) looks exactly like a code fault (does not compile) --
# one number, 1, for both. This runs all three regardless and says which.
#
#   bash scripts/build-gate.sh              # the real gate
#   bash scripts/build-gate.sh --probe      # + classify a vite failure as env vs code
#
# Exit: 0 only if all three stages exited 0.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"

PROBE=0
[ "${1:-}" = "--probe" ] && PROBE=1

LOGDIR="${BUILD_GATE_LOGDIR:-$(mktemp -d)}"
mkdir -p "$LOGDIR"

ENVDIR=$(grep -oE "envDir:[[:space:]]*'[^']+'" vite.config.ts 2>/dev/null | cut -d"'" -f2)
OUTDIR="$HERE/dist"

say() { echo; echo "== $* =="; }

# --- preflight: name the environment faults BEFORE running, so a failure below
# --- is already classified when it happens.
say "0. preflight"
ENV_FAULT=0

if [ -e "$OUTDIR" ]; then
  owner=$(stat -c '%U:%G' "$OUTDIR")
  if [ ! -w "$OUTDIR" ] || ! (tmp="$OUTDIR/.gate-probe-$$"; mkdir "$tmp" 2>/dev/null && rmdir "$tmp"); then
    echo "   FAULT: $OUTDIR is not writable by $(id -un) (owned $owner)"
    echo "          vite must empty this directory before it writes. It cannot."
    echo "          This is an OWNERSHIP fault, not a code fault. The real fix is"
    echo "          someone with root running:"
    echo "              chown -R $(id -un):$(id -gn) $OUTDIR"
    ENV_FAULT=1
  else
    echo "   outDir writable ($owner)"
  fi
else
  echo "   outDir does not exist yet - vite will create it"
fi

if [ -n "$ENVDIR" ]; then
  if [ -r "$ENVDIR" ]; then
    echo "   envDir readable: $ENVDIR"
  else
    echo "   FAULT: envDir $ENVDIR is NOT readable by $(id -un)."
    echo "          vite will find no VITE_* variables, warn about nothing, and still"
    echo "          exit 0. The bundle compiles and every API call goes to the page's"
    echo "          own origin. A green gate here does NOT mean a deployable bundle."
    ENV_FAULT=1
  fi
fi

# --- the three stages, each run on its own, each status captured immediately.
run_stage() {
  local name="$1"; shift
  local log="$LOGDIR/${name}.log"
  say "$name"
  "$@" > "$log" 2>&1
  local status=$?          # captured here, before anything else can overwrite $?
  tail -6 "$log" | sed 's/^/   /'
  echo "   -> $name exited $status   (full log: $log)"
  return $status
}

run_stage test-core npm run test:core; S1=$?
run_stage tsc npx tsc -b;              S2=$?
run_stage vite npx vite build;         S3=$?

# --- optional: separate "cannot write the output" from "does not compile"
PROBE_NOTE=""
if [ "$PROBE" = 1 ] && [ "$S3" != 0 ]; then
  say "probe: does the same build succeed into a writable directory?"
  PDIR="$LOGDIR/probe-dist"
  npx vite build --outDir "$PDIR" --emptyOutDir > "$LOGDIR/probe.log" 2>&1
  PS=$?
  echo "   -> probe build exited $PS"
  if [ "$PS" = 0 ]; then
    PROBE_NOTE="vite compiles fine; it cannot WRITE $OUTDIR. Environment fault."
  else
    PROBE_NOTE="vite fails into a writable directory too. This is a CODE fault."
  fi
  echo "   $PROBE_NOTE"
  echo "   NOTE: a passing probe is a diagnosis, NOT a passing gate. The gate below"
  echo "         still reads FAIL, and it should, until the ownership is fixed."
fi

say "result"
printf '   %-12s %s\n' "stage" "exit"
printf '   %-12s %s\n' "test:core" "$S1"
printf '   %-12s %s\n' "tsc -b"    "$S2"
printf '   %-12s %s\n' "vite build" "$S3"
[ -n "$PROBE_NOTE" ] && echo "   $PROBE_NOTE"

if [ "$S1" = 0 ] && [ "$S2" = 0 ] && [ "$S3" = 0 ]; then
  echo
  echo "   GATE PASSED - all three stages exited 0."
  [ "$ENV_FAULT" = 1 ] && echo "   (but read the preflight faults above before claiming this is deployable)"
  exit 0
fi

echo
echo "   GATE FAILED. Do not record this as a pass, and do not record it as"
echo "   'npm run build exited 0' - quote the table."
exit 1
