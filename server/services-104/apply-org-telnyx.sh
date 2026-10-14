#!/usr/bin/env bash
# Fax (Telnyx) settings the super admin can manage from the back office.
#
# WHAT WAS WRONG
#   - Saving an organisation's Telnyx details needed the API key AND the Fax
#     Application ID every time, so changing the ID meant typing the key again
#     (the back office leaves a blank key out, and the save was refused).
#   - The webhook public key - without which every fax event is refused, since
#     TELNYX_WEBHOOK_MODE=enforce - could only be set in the server's .env.
#   - Nothing told the super admin which address the Telnyx Fax Application
#     must send its events to, or whether it does.
#
# WHAT THIS CHANGES in default-api (compiled dist/, patched in place):
#   POST /api/admin/organisation/add-telnyx-details
#        any of: telnyx_api_key, telnyx_fax_connection_id, telnyx_public_key
#        (clear_public_key: true removes the organisation's public key). What is
#        not sent keeps what is stored. Values that cannot be right (a web
#        address in a key field, an ID with letters, a public key that is not
#        Ed25519) are refused with the reason. Signed-in check first.
#   POST /api/admin/organisation/telnyx-status   what is set, what is missing, the
#        two webhook addresses, the webhook mode. Never a secret.
#   POST /api/admin/organisation/telnyx-check    asks Telnyx (read only) whether the key
#        works, the Fax Application exists, and where it sends its events.
#   Fax webhooks: accepted when they verify against the server's TELNYX_PUBLIC_KEY
#        OR a public key saved on an organisation. Before, the server's key only.
#
#   bash server/services-104/apply-org-telnyx.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-org-telnyx.sh --apply    # also patch the live files and restart default-api
#
# Sessions are in the database, so the restart signs nobody out; the API is away
# for a few seconds. If default-api does not come back, the originals are put back
# and default-api restarted on them, by this script.
#
# BACKING OUT: the last lines of --apply print the exact command. A patched dist/
# does not survive a rebuild of default-api - run this again after one.
# Marker: MCM_ORG_TELNYX_V1.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/org-telnyx"
PATCHER="$KIT/patch_dist.py"
TEST="$KIT/test/org-telnyx.test.cjs"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -f "$TEST" ] && [ -d "$LIVE/dist" ] || die "missing $KIT or $LIVE/dist"
FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | awk '{print $2}')

say "1. the live files"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2>&1; RC=$?
sed 's/^/   /' "$WORK/live.check"
[ $RC = 0 ] || die "the live files are not what this patch was cut for. Nothing was changed."
if ! grep -q 'would ' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "2. on a copy of the live files"
mkdir -p "$WORK/copy" && cp -a "$LIVE/dist" "$WORK/copy/dist" || die "could not copy $LIVE/dist"
ln -s "$LIVE/node_modules" "$WORK/copy/node_modules"
D="$WORK/copy/dist"
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
for f in $FILES; do node --check "$D/$f" || die "$f does not parse after patching. The live files were not touched."; done
python3 "$PATCHER" "$D" --check | grep -q 'would ' && die "a second run would change the copy again - the patch is not repeatable"
echo "   patched, every file parses, a second run changes nothing"
ORG_TELNYX_DIST="$D" node --test "$TEST" > "$WORK/test.out" 2>&1 || { grep -E '^not ok|^# (pass|fail)' "$WORK/test.out" | sed 's/^/   /'; die "the tests failed on the patched copy. The live files were not touched."; }
grep -E '^# (tests|pass|fail)' "$WORK/test.out" | sed 's/^/   /'

mkdir -p "$WORK/round" && cp -a "$LIVE/dist" "$WORK/round/dist" || die "could not copy $LIVE/dist a second time"
PATCH_STAMP=trip python3 "$PATCHER" "$WORK/round/dist" > /dev/null || die "the second copy could not be patched"
python3 "$PATCHER" "$WORK/round/dist" --restore trip > /dev/null || die "the second copy could not be put back"
for f in $FILES; do
  if [ -e "$LIVE/dist/$f" ]; then
    cmp -s "$LIVE/dist/$f" "$WORK/round/dist/$f" || die "patch, then --restore, does not give back $f byte for byte"
  else
    [ ! -e "$WORK/round/dist/$f" ] || die "patch, then --restore, leaves the new file $f behind"
  fi
done
echo "   patch, then --restore: the originals, byte for byte, and the new files gone"

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  exit 0
fi

say "3. applying to the live files"
restore() {
  python3 "$PATCHER" "$LIVE/dist" --restore "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. They are kept beside each file as <file>.bak-orgtelnyx-$STAMP" >&2
  return 1
}
PATCH_STAMP="$STAMP" python3 "$PATCHER" "$LIVE/dist" | sed 's/^/   /' || { restore; die "the patcher did not finish on the live files; the originals were put back and nothing was restarted."; }
for f in $FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree; the originals were put back and nothing was restarted."; }; done
echo "   patched and parsing (originals kept as <file>.bak-orgtelnyx-$STAMP)"

pm2 restart default-api > /dev/null || { restore; pm2 restart default-api > /dev/null; die "pm2 could not restart default-api. The originals were put back."; }
echo "   default-api restarted"

say "4. is default-api up, with the new routes there and behind sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  [ "$(probe /api/admin/organisation/telnyx-status)" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
ALL=1
for r in /api/admin/organisation/add-telnyx-details /api/admin/organisation/telnyx-status /api/admin/organisation/telnyx-check; do
  c=$(probe "$r"); echo "   POST $r with no session: $c"; [ "$c" = "401" ] || ALL=0
done
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   process: ${STATE:-unknown} s"
if [ $UP = 0 ] || [ $ALL = 0 ] || ! echo "$STATE" | grep -q '^online'; then
  echo "   default-api is not answering as it should - putting the originals back"
  restore && pm2 restart default-api > /dev/null
  die "default-api did not come back on the patched files. The originals were put back and default-api restarted on them."
fi

say "done"
echo "   The back office can now save each fax value on its own, set the webhook public key, and check the setup with Telnyx."
echo "   To back out:  python3 $PATCHER $LIVE/dist --restore $STAMP && pm2 restart default-api"
