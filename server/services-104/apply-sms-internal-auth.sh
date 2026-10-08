#!/usr/bin/env bash
# Stops the SMS service logging people out of the portal.
#
# What was happening on 695: sms-api's SmsAuth refuses every request that does
# not carry `x-secure-code: $PRIVATE_CALL_SECRET` ("Unauthorized internal
# request", 401). Two things were missing at once:
#
#   1. /var/www/prod/sms-api/.env had no PRIVATE_CALL_SECRET at all, so the
#      check could never pass for anybody.
#   2. default-api's SmsApiService never sent the header.
#
# default-api relays the upstream status as-is, and the portal treats ANY 401
# as "your session has ended" (services/api/axios.tsx removes the token and
# signs the user out). So opening Inbox, the dashboard SMS graph or 10DLC
# signed the user out - 147 times between 28 Sep and 1 Oct 2026.
#
# Three changes:
#
#   a. sms-api/.env        PRIVATE_CALL_SECRET, copied from default-api's .env
#                          (the same value tenant-api, chat-api, campaign-api,
#                          security-api and inbox-api already share).
#   b. SmsApiService.js    send `x-secure-code` on every call to sms-api.
#   c. SmsApiService.js    an upstream 401 is reported to the browser as 502.
#                          The user's own session was already checked by
#                          AuthMiddleware before the call was made; a 401 from
#                          a service behind us is our fault, not theirs, and
#                          must never sign anybody out.
#
# default-api ships dist/ with no src/, so (b) and (c) are applied to the
# compiled file. A rebuild or a host move loses them - re-run this script.
#
#   bash server/services-104/apply-sms-internal-auth.sh            # report only
#   bash server/services-104/apply-sms-internal-auth.sh --apply    # change + restart
#
# Sessions live in the database (devices_securities), so restarting default-api
# does not sign anybody out. The API is away for a few seconds.
#
# To back out: the script prints the exact two `cp` lines when it applies.
set -euo pipefail

# Anything other than nothing or exactly --apply is refused. It used to fall
# through to report-only, so `--apply.` - the full stop copied along with the
# command - printed a report that looked like a run and changed nothing.
APPLY=0
case "${1:-}" in
  "")      ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to report, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

DEFAULT_API=/var/www/prod/default-api
SMS_API=/var/www/prod/sms-api
TARGET=$DEFAULT_API/dist/services/SmsApiService.js
MARKER=MCM_SMS_INTERNAL_AUTH_V1
STAMP=$(date +%Y%m%d-%H%M%S)

die() { echo "STOPPING: $*" >&2; exit 1; }
say() { echo; echo "== $*"; }

# `|| true`: a key that is not there is an answer, not a failure - without it
# pipefail ends the script silently on the very absence it is here to find.
read_env() { { grep -E "^$2=" "$1" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r'; }

[ -f "$TARGET" ] || die "$TARGET not found"
[ -f "$SMS_API/.env" ] || die "$SMS_API/.env not found"
[ -f "$DEFAULT_API/.env" ] || die "$DEFAULT_API/.env not found"

SECRET=$(read_env "$DEFAULT_API/.env" PRIVATE_CALL_SECRET)
[ -n "$SECRET" ] || die "default-api has no PRIVATE_CALL_SECRET to share"
SMS_SECRET=$(read_env "$SMS_API/.env" PRIVATE_CALL_SECRET)
SMS_PORT=$(read_env "$DEFAULT_API/.env" SMS_PORT)
[ -n "$SMS_PORT" ] || die "default-api has no SMS_PORT"

say "1. sms-api secret"
if [ -z "$SMS_SECRET" ]; then
  echo "   PRIVATE_CALL_SECRET is NOT set in sms-api - will be added"
  NEED_ENV=1
elif [ "$SMS_SECRET" = "$SECRET" ]; then
  echo "   already set and matches default-api"
  NEED_ENV=0
else
  die "sms-api has a PRIVATE_CALL_SECRET that differs from default-api's - decide which is right by hand"
fi

say "2. default-api SmsApiService.js"
HEADER_ANCHOR='"X-db-name": user === null || user === void 0 ? void 0 : user.db_name,'
STATUS_ANCHOR='throw new SmsApiError(responseMessage, error.response.status);'
if grep -q "$MARKER" "$TARGET"; then
  echo "   already patched ($MARKER present)"
  NEED_PATCH=0
else
  [ "$(grep -cF "$HEADER_ANCHOR" "$TARGET")" = 1 ] || die "header anchor is not unique in $TARGET - the file has changed, re-cut the patch"
  [ "$(grep -cF "$STATUS_ANCHOR" "$TARGET")" = 1 ] || die "status anchor is not unique in $TARGET - the file has changed, re-cut the patch"
  echo "   both anchors found exactly once - will be patched"
  NEED_PATCH=1
fi

probe() {
  # $1 = extra curl args. Prints "<status> <message>".
  curl -s -m 8 -X POST -H 'Content-Type: application/json' "$@" -d '{}' \
    -w ' %{http_code}' "http://localhost:${SMS_PORT}/api/v1/sms/did-list" |
    python3 -c 'import sys,json,re
raw=sys.stdin.read(); m=re.search(r" (\d{3})$",raw); body=raw[:m.start()] if m else raw
try: msg=(json.loads(body).get("error") or {}).get("message") or json.loads(body).get("message") or ""
except Exception: msg=body[:60]
print((m.group(1) if m else "???"), msg)'
}

say "3. what sms-api says right now"
echo "   with the secret:    $(probe -H "x-secure-code: $SECRET")"
echo "   without the secret: $(probe)"

if [ $APPLY = 0 ]; then
  say "report only - nothing changed. Re-run with --apply to make the changes above."
  exit 0
fi

if [ $NEED_ENV = 0 ] && [ $NEED_PATCH = 0 ]; then
  say "nothing to do"
  exit 0
fi

say "4. applying"
if [ $NEED_ENV = 1 ]; then
  cp -a "$SMS_API/.env" "$SMS_API/.env.bak-privcall-$STAMP"
  # A file that does not end in a newline would have the key glued to its last line.
  [ -z "$(tail -c1 "$SMS_API/.env")" ] || echo >> "$SMS_API/.env"
  printf 'PRIVATE_CALL_SECRET=%s\n' "$SECRET" >> "$SMS_API/.env"
  echo "   sms-api/.env updated (backup .env.bak-privcall-$STAMP)"
fi

if [ $NEED_PATCH = 1 ]; then
  cp -a "$TARGET" "$TARGET.bak-smsauth-$STAMP"
  python3 - "$TARGET" <<'PY'
import sys
path = sys.argv[1]
src = open(path).read()

header_anchor = '"X-db-name": user === null || user === void 0 ? void 0 : user.db_name,'
header_new = header_anchor + '''
            /*MCM_SMS_INTERNAL_AUTH_V1*/
            /* sms-api's SmsAuth refuses anything without this. It was never
               sent, so every SMS call came back 401 and the portal read that
               as an expired session. */
            "x-secure-code": String(process.env.PRIVATE_CALL_SECRET || "").trim(),'''

status_anchor = 'throw new SmsApiError(responseMessage, error.response.status);'
status_new = '''/* The caller's session was checked by AuthMiddleware before this
               request was made. A 401 from sms-api is therefore about US - a
               missing or wrong internal secret - and passing it through signs
               the user out of the portal for something they did not do. */
            const upstreamStatus = Number(error.response.status);
            throw new SmsApiError(responseMessage, upstreamStatus === 401 ? 502 : upstreamStatus);'''

assert src.count(header_anchor) == 1 and src.count(status_anchor) == 1
src = src.replace(header_anchor, header_new).replace(status_anchor, status_new)
open(path, 'w').write(src)
PY
  if ! node --check "$TARGET"; then
    cp -a "$TARGET.bak-smsauth-$STAMP" "$TARGET"
    die "patched file does not parse - restored the original, nothing restarted"
  fi
  echo "   SmsApiService.js patched and parses (backup .bak-smsauth-$STAMP)"
fi

say "5. restarting"
# Plain restart, not --update-env: both apps read .env themselves through
# dotenv, and --update-env would push this shell's environment into them.
[ $NEED_ENV = 1 ] && pm2 restart sms-api >/dev/null && echo "   sms-api restarted"
[ $NEED_PATCH = 1 ] && pm2 restart default-api >/dev/null && echo "   default-api restarted"

say "6. what sms-api says now"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -s -o /dev/null -m 3 "http://localhost:${SMS_PORT}/" && break
  sleep 1
done
WITH=$(probe -H "x-secure-code: $SECRET")
WITHOUT=$(probe)
echo "   with the secret:    $WITH"
echo "   without the secret: $WITHOUT"
case "$WITH" in
  *"Unauthorized internal request"*) echo "   FAILED: the secret is still being refused" ;;
  *) echo "   OK: the secret is accepted (the remaining complaint, if any, is about tenant headers this probe does not send)" ;;
esac
case "$WITHOUT" in
  *"Unauthorized internal request"*) echo "   OK: a request without the secret is still refused" ;;
  *) echo "   WARNING: a request without the secret was not refused" ;;
esac

say "to back out"
[ $NEED_ENV = 1 ] && echo "   cp -a $SMS_API/.env.bak-privcall-$STAMP $SMS_API/.env && pm2 restart sms-api"
[ $NEED_PATCH = 1 ] && echo "   cp -a $TARGET.bak-smsauth-$STAMP $TARGET && pm2 restart default-api"
exit 0
