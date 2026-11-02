#!/usr/bin/env bash
# "Unauthorized internal request #SMS" when adding a person.
#
# Cause: after Add people, default-api asks notification-api to tell the new
# person (e-mail and SMS). notification-api sends the SMS through sms-api, which
# refuses every internal call without `x-secure-code: $PRIVATE_CALL_SECRET`.
# notification-api's .env has no PRIVATE_CALL_SECRET, so it sends an empty code
# and sms-api answers 401; notification-api turns that into a 500 and the
# portal shows "Unauthorized internal request #SMS".
#
# Fix: put the same PRIVATE_CALL_SECRET (copied from default-api's .env, the
# value sms-api already has) into notification-api's .env, then restart
# notification-api once. Nothing is sent, and no secret is printed.
#
#   bash apply-notification-internal-auth.sh              apply
#   bash apply-notification-internal-auth.sh --rollback   put the backup back
set -euo pipefail

SRC=/var/www/prod/default-api/.env
ENVF=/var/www/prod/notification-api/.env
BACKUP=$ENVF.bak-privcall-20261102

if [[ "${1:-}" == "--rollback" ]]; then
  [[ -f "$BACKUP" ]] || { echo "No backup at $BACKUP"; exit 1; }
  cp -p "$BACKUP" "$ENVF"
  pm2 restart notification-api >/dev/null
  echo "Rolled back and restarted notification-api."
  exit 0
fi

VAL=$(grep '^PRIVATE_CALL_SECRET=' "$SRC" | head -1 | cut -d= -f2-)
[[ -n "$VAL" ]] || { echo "STOPPING: default-api has no PRIVATE_CALL_SECRET."; exit 1; }
SMSVAL=$(grep '^PRIVATE_CALL_SECRET=' /var/www/prod/sms-api/.env | head -1 | cut -d= -f2-)
[[ "$VAL" == "$SMSVAL" ]] || { echo "STOPPING: default-api and sms-api hold different secrets; not copying."; exit 1; }

if grep -q '^PRIVATE_CALL_SECRET=' "$ENVF"; then
  if [[ "$(grep '^PRIVATE_CALL_SECRET=' "$ENVF" | head -1 | cut -d= -f2-)" == "$VAL" ]]; then
    echo "notification-api already has the secret."
  else
    cp -p "$ENVF" "$BACKUP"
    python3 - "$ENVF" "$VAL" <<'EOF'
import sys
p, v = sys.argv[1], sys.argv[2]
lines = open(p).read().split("\n")
lines = [("PRIVATE_CALL_SECRET=" + v if l.startswith("PRIVATE_CALL_SECRET=") else l) for l in lines]
open(p, "w").write("\n".join(lines))
EOF
    echo "Replaced the secret in notification-api/.env (backup $BACKUP)."
  fi
else
  cp -p "$ENVF" "$BACKUP"
  # make sure the file ends in a newline BEFORE appending, or the last line is corrupted
  [[ -z "$(tail -c1 "$ENVF")" ]] || printf '\n' >> "$ENVF"
  printf 'PRIVATE_CALL_SECRET=%s\n' "$VAL" >> "$ENVF"
  echo "Added PRIVATE_CALL_SECRET to notification-api/.env (backup $BACKUP)."
fi

pm2 restart notification-api >/dev/null
sleep 6
pm2 jlist | python3 -c 'import sys,json;[print("notification-api",p["pm2_env"]["status"],"restarts",p["pm2_env"].get("restart_time")) for p in json.load(sys.stdin) if p["name"]=="notification-api"]'
echo "Done. Try Add people again. Rollback: bash $0 --rollback"
