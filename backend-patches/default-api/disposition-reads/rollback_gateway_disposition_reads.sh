#!/usr/bin/env bash
# Undo the default-api gateway half of mcm:disposition-reads:v1.
#
# Restores the newest .bak-dispositionreads-* for each of the four files and
# PROVES the undo per file: restored md5 == backup md5, marker gone, and a
# control string still present so a zero means something.
#
# --check is the DEFAULT and changes nothing.
#   ./rollback_gateway_disposition_reads.sh
#   ./rollback_gateway_disposition_reads.sh --apply
#   ./rollback_gateway_disposition_reads.sh --apply --reload
set -euo pipefail

ROOT="${ROOT:-/var/www/prod/default-api/dist}"
MARK="mcm:disposition-reads:v1"
SERVICE="${SERVICE:-default-api}"

FILES=(
  "controllers/Campaign/campaignController.js|disposition/list"
  "routers/campaignRoute.js|/disposition/list"
  "controllers/CallQueue/CallQueueControllerNew.js|listCallNotesDisposition"
  "routers/callQueueRoute.js|/notes/list"
)

APPLY=0; RELOAD=0
for a in "$@"; do
  case "$a" in
    --apply)  APPLY=1 ;;
    --reload) RELOAD=1 ;;
    --check)  APPLY=0 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "root        : $ROOT"
PLANNED=()
for entry in "${FILES[@]}"; do
  rel="${entry%%|*}"; control="${entry##*|}"
  path="$ROOT/$rel"
  [[ -f "$path" ]] || { echo "  $rel: MISSING — refusing"; exit 2; }
  if ! grep -q "$MARK" "$path"; then
    echo "  $rel: marker absent — already rolled back or never applied (control '$control' x$(grep -c "$control" "$path" || true))"
    continue
  fi
  backup="$(ls -1t "${path}".bak-dispositionreads-* 2>/dev/null | head -1 || true)"
  [[ -n "$backup" ]] || { echo "  $rel: marker present but NO BACKUP — refusing, nothing changed"; exit 2; }
  grep -q "$MARK" "$backup" && { echo "  $rel: the backup also carries the marker — refusing"; exit 2; }
  # node --check refuses a filename that is not *.js, so the backup is checked
  # through a temporary copy with the right extension.
  check_copy="$(mktemp --suffix=.js)"
  cp -a "$backup" "$check_copy"
  node --check "$check_copy" >/dev/null 2>&1 || { rm -f "$check_copy"; echo "  $rel: the backup does not parse — refusing"; exit 2; }
  rm -f "$check_copy"
  echo "  $rel: $(md5sum "$path" | awk '{print $1}') -> $(md5sum "$backup" | awk '{print $1}')  [$(basename "$backup")]"
  PLANNED+=("$path|$backup|$control|$rel")
done

if [[ ${#PLANNED[@]} -eq 0 ]]; then
  echo "Nothing to do: no file carries the marker."
  exit 0
fi

if [[ "$APPLY" -ne 1 ]]; then
  echo "CHECK ONLY — nothing changed. Re-run with --apply to restore ${#PLANNED[@]} file(s)."
  exit 0
fi

stamp="$(date -u +%Y%m%d-%H%M%S)"
for p in "${PLANNED[@]}"; do
  IFS='|' read -r path backup control rel <<<"$p"
  bak_md5="$(md5sum "$backup" | awk '{print $1}')"
  cp -a "$path" "${path}.pre-rollback-${stamp}"
  cp -a "$backup" "$path"
  after="$(md5sum "$path" | awk '{print $1}')"
  [[ "$after" == "$bak_md5" ]] || { echo "  $rel FAILED: md5 != backup"; exit 2; }
  grep -q "$MARK" "$path" && { echo "  $rel FAILED: marker still present"; exit 2; }
  n="$(grep -c "$control" "$path" || true)"
  [[ "$n" -ge 1 ]] || { echo "  $rel FAILED: control '$control' missing, so the marker check proves nothing"; exit 2; }
  echo "  $rel PROVEN: marker gone, control '$control' x$n, md5 == backup"
done

if [[ "$RELOAD" -eq 1 ]]; then
  echo "reloading $SERVICE ..."
  if command -v pm2 >/dev/null 2>&1 && pm2 describe "$SERVICE" >/dev/null 2>&1; then
    pm2 restart "$SERVICE" --update-env
  else
    systemctl restart "$SERVICE"
  fi
  sleep 3
  echo "--- process vs file (the process must be NEWER than the files) ---"
  ls -l --time-style=full-iso "$ROOT/routers/campaignRoute.js"
  pgrep -af "default-api" || true
else
  echo "NOT reloaded. The restored files are on disk; the running process still has the patched code."
fi
