#!/usr/bin/env bash
# Missed-call alerts for calls between two people on the same account.
#
#   bash server/services-104/apply-internal-missed-alert.sh            # check only, changes nothing
#   bash server/services-104/apply-internal-missed-alert.sh --apply
#   bash server/services-104/apply-internal-missed-alert.sh --rollback <stamp>
#
# When one colleague rang another and nobody answered, the person who missed it
# got nothing: no entry under Missed Calls in the bell, no e-mail, no push. The
# call history loader (/opt/cdr-ingest.py, run every 60 s by cdr-ingest.timer)
# files those calls as direction "Local", and its missed-call rule only looked
# at "Inbound" calls. Calls from outside numbers were already covered.
# The reasoning and the four changes are in
# internal-missed-alert/patch_cdr_ingest_internal_missed.py.
#
# What it touches: /opt/cdr-ingest.py only. No service restart - the timer runs
# the new file on its next tick. No call is affected; the worst case is that the
# call history stops loading until the old file is put back, so --apply checks
# the next runs and puts the old file back by itself if one fails.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/internal-missed-alert"
LIVE=/opt/cdr-ingest.py
MARK=MCM_MISSED_ALERT_LOCAL_V2
MODE="${1:---check}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK=$(mktemp -d /tmp/internal-missed.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

say() { printf '%s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

case "$MODE" in
  --rollback)
    want="${2:-}"; [ -n "$want" ] || die "give the stamp: --rollback <stamp>"
    bak="$LIVE.bak-missedlocal-$want"
    [ -f "$bak" ] || die "no backup $bak"
    cp -a "$bak" "$LIVE"
    say "put back $bak -> $LIVE (the timer runs it on its next tick)"
    exit 0 ;;
  --check | --apply) ;;
  *) die "unknown option $MODE (use --check, --apply or --rollback <stamp>)" ;;
esac

[ -f "$LIVE" ] || die "$LIVE not found"
if grep -qF "$MARK" "$LIVE"; then
  say "cdr-ingest.py: already applied ($MARK)"
  exit 0
fi

say "=== 1. patching a copy and testing it (nothing live is touched) ==="
cp -a "$LIVE" "$WORK/cdr-ingest.py"
# V1 (the merged "Local" row) is live since 16 Oct 2026; V2 adds the shape an
# unanswered colleague call really has. Each step leaves an applied file alone.
python3 "$KIT/patch_cdr_ingest_internal_missed.py" "$WORK/cdr-ingest.py"
python3 "$KIT/patch_cdr_ingest_internal_missed_v2.py" "$WORK/cdr-ingest.py"
python3 -m py_compile "$WORK/cdr-ingest.py" || die "patched copy does not compile - nothing changed"
python3 "$KIT/internal_missed_test.py" "$WORK/cdr-ingest.py" >"$WORK/test.log" 2>&1 \
  || { cat "$WORK/test.log"; die "checks FAILED - nothing changed"; }
say "  checks: $(grep -E '^Ran ' "$WORK/test.log")  OK"
say "  lines changed: $(diff "$LIVE" "$WORK/cdr-ingest.py" | grep -c '^[<>]' || true)"

if [ "$MODE" = "--check" ]; then
  say ""
  say "Check only. Nothing changed. To install: $0 --apply"
  exit 0
fi

say "=== 2. installing ==="
cp -a "$LIVE" "$LIVE.bak-missedlocal-$STAMP"
install -m "$(stat -c %a "$LIVE")" "$WORK/cdr-ingest.py" "$LIVE"
say "  installed; backup $LIVE.bak-missedlocal-$STAMP"

say "=== 3. watching the next two timer runs ==="
since=$(date -u '+%Y-%m-%d %H:%M:%S')
ok=0
for _ in $(seq 1 30); do
  sleep 5
  runs=$(journalctl -u cdr-ingest --since "$since UTC" --no-pager -o cat 2>/dev/null | grep -c 'Deactivated successfully\|Finished' || true)
  failed=$(systemctl show cdr-ingest -p Result --value 2>/dev/null || echo unknown)
  if [ "$failed" != "success" ] && [ "$failed" != "unknown" ]; then
    cp -a "$LIVE.bak-missedlocal-$STAMP" "$LIVE"
    die "cdr-ingest run ended '$failed' - old file put back"
  fi
  if [ "$runs" -ge 2 ]; then ok=1; break; fi
done
[ "$ok" = 1 ] || say "  (fewer than two runs seen in 150 s - check: journalctl -u cdr-ingest -n 50)"
journalctl -u cdr-ingest --since "$since UTC" --no-pager -o cat 2>/dev/null | grep -iE 'error|traceback|missed-call alert' | tail -5 || true
say ""
say "Done ($STAMP). To test: from one extension ring a colleague, let it ring out or hang up,"
say "and within about a minute the colleague's bell shows it under Missed Calls."
say "Logged as '[missed-call alert] <uuid> ext=<theirs> from=<yours>: posted' in journalctl -u cdr-ingest."
say "To back out: $0 --rollback $STAMP"
