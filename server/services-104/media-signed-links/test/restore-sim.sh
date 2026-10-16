#!/usr/bin/env bash
# MCM_MEDIA_SIGNED_LINKS_V1 - the apply script's own backup / env / patch /
# restore functions, run on a SANDBOX copy of the four dists with dummy .env
# files (no real secret is read). Two stamps (install, then a second env step)
# are restored newest first; the sandbox must end byte-identical to pristine.
# No pm2, no network, nothing live.
# usage: restore-sim.sh <apply-media-signed-links.sh>
set -euo pipefail
SCRIPT="$1"
SB="$(mktemp -d)"; trap 'rm -rf "$SB"' EXIT
for s in default-api tenant-api sms-api video-api; do
  mkdir -p "$SB/prod/$s"; cp -a "/var/www/prod/$s/dist" "$SB/prod/$s/dist"
  printf 'PORT=1\nPRIVATE_CALL_SECRET=dummy-not-a-real-value\n' > "$SB/prod/$s/.env"; chmod 600 "$SB/prod/$s/.env"
done
printf 'LAST_LINE_WITHOUT_NEWLINE=1' > "$SB/prod/video-api/.env"
mkdir -p "$SB/pristine"; cp -a "$SB/prod/." "$SB/pristine/"
export MCM_MEDIA_LINKS_LIB=1 MCM_TEST_PROD_ROOT="$SB/prod"
# shellcheck disable=SC1090
. "$SCRIPT"
trap 'rm -rf "$SB" "$TMPD"' EXIT
fail_restore() { say "fail_restore: $2"; exit 1; }
ST1=20990101T000000Z; ST2=20990101T000001Z
env_secret_step "$ST1" > "$SB/log"
backup "$ST1" "${TA_FILES[@]/#/$TA/dist/}"; python3 "$PKG/tenant-api/patch_tenant_api.py" "$TA/dist" >> "$SB/log"
backup "$ST1" "${DA_FILES[@]/#/$DA/dist/}"; mark_added "$ST1" "${DA_HELPERS[@]/#/$DA/dist/}"; python3 "$PKG/default-api/patch_default_api.py" "$DA/dist" >> "$SB/log"
backup "$ST1" "$SA/dist/src/index.js" "$VA/dist/src/index.js"; mark_added "$ST1" "$SA/dist/src/mediaLinkToken.js" "$VA/dist/src/mediaLinkToken.js"
python3 "$PKG/sms-api/patch_sms_api.py" "$SA/dist" >> "$SB/log"; python3 "$PKG/video-api/patch_video_api.py" "$VA/dist" >> "$SB/log"
h() { sed -n 's/^MEDIA_LINK_SECRET=//p' "$1" | sha256sum; }
[ "$(h "$DA/.env")" = "$(h "$SA/.env")" ] && [ "$(h "$SA/.env")" = "$(h "$VA/.env")" ] && [ -n "$(sed -n 's/^MEDIA_LINK_SECRET=//p' "$DA/.env")" ] || { echo "FAIL secret not identical in the three env files"; exit 1; }
[ "$(grep -c 'LAST_LINE_WITHOUT_NEWLINE=1MEDIA' "$VA/.env" || true)" = 0 ] || { echo "FAIL env line joined"; exit 1; }
[ "$(stat -c %a "$DA/.env" "$SA/.env" "$VA/.env" | sort -u)" = 600 ] || { echo "FAIL env mode changed"; exit 1; }
grep -q '^MEDIA_LINK_MODE=log$' "$DA/.env" || { echo "FAIL no grace mode line"; exit 1; }
env_secret_step "$ST2" >> "$SB/log"
[ "$(grep -c '^MEDIA_LINK_SECRET=' "$DA/.env")" = 1 ] || { echo "FAIL second env step added a second secret"; exit 1; }
grep -q 'reusing the existing' "$SB/log" || { echo "FAIL second env step did not reuse"; exit 1; }
echo "  secret identical in 3 env files, mode 600 kept, grace line added, second run reuses: ok"
restore_stamp "$ST2"; restore_stamp "$ST1"
echo "  services the restore would restart: $(tr '\n' ' ' < "$TMPD/touched")"
if diff -r "$SB/prod" "$SB/pristine" > "$SB/diff"; then echo "  restore-sim: sandbox byte-identical to pristine after --restore: ok"
else echo "  restore-sim FAIL:"; head -20 "$SB/diff"; exit 1; fi
