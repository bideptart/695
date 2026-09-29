#!/usr/bin/env bash
#
# One deploy at a time. Nothing more.
#
#   bash scripts/with-deploy-lock.sh -- sudo bash scripts/deploy-frontend.sh --apply
#   bash scripts/with-deploy-lock.sh --wait 600 -- sudo bash scripts/deploy-frontend.sh --apply
#   bash scripts/with-deploy-lock.sh --status
#
# WHY THIS EXISTS
#
# scripts/deploy-frontend.sh already notices a collision: it records the live
# index.html sha at preflight (step 4) and refuses to publish if it moved by the
# time it gets to step 7. That is detection, and it is worth having - but it is
# not exclusion. Two deploys can still start together, both build, both pass
# preflight, and the loser only finds out after it has already copied a backup
# aside. Worse, the window between step 7's check and step 8's rename is not
# covered at all: two runs that clear step 7 within the same second can both
# rsync assets into the live tree and race on the index.html rename.
#
# Four different bundles went live in two hours on 18 Sep. On 19 Sep the log
# shows the SAME commit (a30a1a2) publishing two different entry bundles sixteen
# minutes apart. The deploy path is contended and run by hand from more than one
# session. It needs a lock, not a smoke alarm.
#
# HOW IT LOCKS
#
# flock(2) on a lock file, held by this wrapper for the whole life of the child
# command. The kernel owns the lock, so:
#   - acquisition is atomic; there is no check-then-create race to lose
#   - the lock CANNOT go stale. If the holder is killed, panics, or its SSH
#     session dies, the kernel drops the lock immediately. There is no timeout to
#     tune and no "is that pid still alive?" guesswork.
# That is why this is flock and not a mkdir/pidfile lock with a staleness
# timeout: a timeout is only ever an estimate of what flock knows for certain.
#
# WHAT A TIMEOUT IS STILL FOR
#
# A lock released by a dead process tells you nothing about the state it left
# behind. A deploy killed between "rsync assets" and "rename index.html" leaves
# the live tree half-published and the lock wide open. So the wrapper also drops
# a breadcrumb naming the running deploy, and removes it on a clean exit. If a
# later run finds a breadcrumb whose process is gone, it STOPS and says so,
# rather than piling a second deploy on top of an interrupted one. That is the
# check a bare flock does not give you.

set -uo pipefail

LOCK="${MCM_DEPLOY_LOCK:-/var/lock/mcm-deploy.lock}"
MARK="$LOCK.inprogress"
WAIT=0            # seconds to wait for the lock; 0 = fail immediately
FORCE_CLEAR=0
ACTION=run

usage() {
  cat >&2 <<'EOF'
usage:
  with-deploy-lock.sh [--wait SECONDS] [--force-clear] -- COMMAND [ARGS...]
  with-deploy-lock.sh --status
  with-deploy-lock.sh --help

  --wait SECONDS   wait up to SECONDS for a running deploy to finish
                   (default: do not wait, exit 9 immediately)
  --force-clear    clear a breadcrumb left by an interrupted deploy, and run
                   anyway. Only after you have checked what that deploy left
                   behind. Never as a reflex.
  --status         say whether a deploy is running, and print the breadcrumb

exit codes:
  9   another deploy holds the lock (or the wait timed out)
  10  an earlier deploy was interrupted; its breadcrumb is still there
  *   otherwise, the child command's own exit code, passed through unchanged
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --wait)        WAIT="${2:-}"; shift 2 || true ;;
    --force-clear) FORCE_CLEAR=1; shift ;;
    --status)      ACTION=status; shift ;;
    --help|-h)     usage; exit 0 ;;
    --)            shift; break ;;
    *)             echo "unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

case "$WAIT" in ''|*[!0-9]*) echo "--wait needs a whole number of seconds" >&2; exit 2 ;; esac

# The lock lives in a world-writable sticky directory (/run/lock is 1777), so
# anyone could have put something there first. Refuse anything that is not a
# plain file we can open - a symlink here would redirect a root deploy's writes.
if [ -e "$LOCK" ] && { [ -L "$LOCK" ] || [ ! -f "$LOCK" ]; }; then
  echo "STOPPING: $LOCK exists and is not a regular file. Refusing to use it." >&2
  exit 2
fi

lockdir=$(dirname "$LOCK")
[ -d "$lockdir" ] || mkdir -p "$lockdir" 2>/dev/null
if ! ( : >> "$LOCK" ) 2>/dev/null; then
  echo "STOPPING: cannot open $LOCK for writing." >&2
  echo "  Set MCM_DEPLOY_LOCK to a path this account can write, and make sure" >&2
  echo "  every deploy path on this host uses the SAME one - two different lock" >&2
  echo "  files are the same as no lock at all." >&2
  exit 2
fi
chmod 0644 "$LOCK" 2>/dev/null || true

show_mark() {
  if [ -f "$MARK" ]; then sed 's/^/     /' "$MARK"; else echo "     (none)"; fi
}

if [ "$ACTION" = status ]; then
  if flock -n 9 9>>"$LOCK"; then
    echo "no deploy is holding the lock ($LOCK)"
    if [ -f "$MARK" ]; then
      echo "BUT a breadcrumb is still here, so a deploy was interrupted:"
      show_mark
      exit 10
    fi
    exit 0
  else
    echo "a deploy IS running and holds $LOCK:"
    show_mark
    exit 9
  fi
fi

[ $# -gt 0 ] || { echo "nothing to run - put the command after --" >&2; usage; exit 2; }

# Hold the lock on fd 9 for as long as this shell lives. The child inherits it,
# but the wrapper is what waits, so the lock is released the moment this process
# ends - cleanly or not.
exec 9>>"$LOCK"
if [ "$WAIT" -gt 0 ]; then
  flock -w "$WAIT" -E 9 9 || {
    echo "STOPPING: waited ${WAIT}s and another deploy still holds $LOCK." >&2
    echo "  it says:" >&2; show_mark >&2
    exit 9
  }
else
  flock -n -E 9 9 || {
    echo "STOPPING: another deploy is running. Nothing was touched." >&2
    echo "  it says:" >&2; show_mark >&2
    echo "  Wait for it, or re-run with --wait 600 to queue behind it." >&2
    exit 9
  }
fi

# We hold the lock. Anything still here was left by a deploy that died.
if [ -f "$MARK" ]; then
  if [ "$FORCE_CLEAR" = 1 ]; then
    echo "WARNING: clearing a breadcrumb from an interrupted deploy, as asked:"
    show_mark
    rm -f "$MARK"
  else
    echo "STOPPING: an earlier deploy was interrupted and never finished." >&2
    show_mark >&2
    echo >&2
    echo "  The lock is free, so that process is gone - but it may have left the" >&2
    echo "  live tree half-published: assets copied, index.html not yet flipped." >&2
    echo "  Check what is actually being served, and the dist.bak-deploy-* backup" >&2
    echo "  named above, BEFORE deploying over it. Then re-run with --force-clear." >&2
    exit 10
  fi
fi

{
  echo "pid:     $$"
  echo "user:    $(id -un)"
  echo "host:    $(hostname)"
  echo "started: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "command: $*"
} > "$MARK" 2>/dev/null
chmod 0644 "$MARK" 2>/dev/null || true

# The marker a deploy script checks for. scripts/deploy-frontend.sh refuses
# --apply without it, so this wrapper is the only way in.
export MCM_DEPLOY_LOCK_HELD="$$"
export MCM_DEPLOY_LOCK_FILE="$LOCK"

# sudo resets the environment, which would throw the marker away on the very
# invocation this was written for. Ask sudo to keep those two and nothing else.
if [ "$1" = sudo ]; then
  shift
  set -- sudo --preserve-env=MCM_DEPLOY_LOCK_HELD,MCM_DEPLOY_LOCK_FILE "$@"
fi

"$@"
rc=$?

rm -f "$MARK"
exit $rc
