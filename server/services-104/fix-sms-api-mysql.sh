#!/usr/bin/env bash
# Points the SMS service at the MySQL that is actually on this server.
#
# sms-api's .env was half-moved off the old managed database: the host was
# changed to 127.0.0.1, but the port (25060) and the password are still the
# managed database's. Nothing listens on 127.0.0.1:25060, so every start since
# 26 Sep 2026 has logged "Unable to connect to the sql database: ECONNREFUSED",
# and anything in the service that reads MySQL fails - the per-company
# "is SMS switched on" check before a send, and the fax module's check of who a
# fax line belongs to (which answers 503 and refuses to send).
#
# default-api reads the same database (mycountrymobile_db) with the same user,
# and it works. This copies default-api's host, port, user, password and
# database name into sms-api's SQL_DB_* settings.
#
#   bash server/services-104/fix-sms-api-mysql.sh            # report only
#   bash server/services-104/fix-sms-api-mysql.sh --apply    # change .env, restart sms-api
#
# --apply proves the new settings connect BEFORE it restarts anything, and
# restores the old .env if they do not. No value is ever printed.
#
# To back out: --apply prints the exact line.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to report, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

DEFAULT_ENV=/var/www/prod/default-api/.env
SMS_DIR=/var/www/prod/sms-api
SMS_ENV=$SMS_DIR/.env
STAMP=$(date +%Y%m%d-%H%M%S)

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
read_env() { { grep -E "^$2=" "$1" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r'; }
[ -f "$DEFAULT_ENV" ] && [ -f "$SMS_ENV" ] || die "an .env file is missing"

# Connects with sms-api's own settings, read from the file given, and asks the
# one question the fax module asks. Prints a single word or an error code.
try_connect() { # $1 = env file
  ( cd "$SMS_DIR" && ENV_FILE="$1" node -e '
    const fs = require("fs");
    const env = {};
    for (const line of fs.readFileSync(process.env.ENV_FILE, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2];
    }
    const { Sequelize } = require("sequelize");
    const db = new Sequelize(env.SQL_DB_NAME || "", env.SQL_DB_USER || "root", env.SQL_DB_PASSWORD || "", {
      host: env.SQL_DB_HOST || "127.0.0.1", port: Number(env.SQL_DB_PORT) || 3306, dialect: "mysql", logging: false,
      dialectOptions: { connectTimeout: 5000 },
    });
    db.query("SELECT COUNT(*) AS n FROM did_numbers WHERE deleted_at IS NULL", { type: "SELECT" })
      .then((rows) => { console.log("connected (" + rows[0].n + " numbers readable)"); return db.close(); })
      .catch((e) => { console.log("FAILED " + ((e.parent && e.parent.code) || e.name)); process.exit(1); });
  ' 2>/dev/null )
}

say "1. settings (values hidden)"
SAME=1
for pair in DB_HOST:SQL_DB_HOST DB_PORT:SQL_DB_PORT DB_USER:SQL_DB_USER DB_PASSWORD:SQL_DB_PASSWORD DB_NAME:SQL_DB_NAME; do
  from="${pair%%:*}"; to="${pair##*:}"
  a=$(read_env "$DEFAULT_ENV" "$from"); b=$(read_env "$SMS_ENV" "$to")
  [ -n "$a" ] || die "default-api has no $from"
  if [ "$a" = "$b" ]; then echo "   $to: same as default-api's $from"
  else echo "   $to: DIFFERS from default-api's $from"; SAME=0; fi
done

say "2. can sms-api reach MySQL with what it has now?"
NOW=$(try_connect "$SMS_ENV")
echo "   ${NOW:-FAILED (no answer)}"

if [ $SAME = 1 ]; then
  say "nothing to change - the settings already match default-api's"
  exit 0
fi
if [ $APPLY = 0 ]; then
  say "report only - nothing changed. Re-run with --apply to copy default-api's settings and restart sms-api."
  exit 0
fi

say "3. applying"
BACKUP="$SMS_ENV.bak-mysql-$STAMP"
cp -a "$SMS_ENV" "$BACKUP" || die "could not back up $SMS_ENV"
DEFAULT_ENV="$DEFAULT_ENV" SMS_ENV="$SMS_ENV" python3 - <<'PY' || { cp -a "$BACKUP" "$SMS_ENV"; die "could not rewrite the settings; the old .env was restored"; }
import os, re
def read(path):
    out = {}
    for line in open(path).read().splitlines():
        m = re.match(r'^([A-Z0-9_]+)=(.*)$', line)
        if m: out[m.group(1)] = m.group(2)
    return out
src = read(os.environ['DEFAULT_ENV'])
wanted = {'SQL_DB_HOST': src['DB_HOST'], 'SQL_DB_PORT': src['DB_PORT'], 'SQL_DB_USER': src['DB_USER'],
          'SQL_DB_PASSWORD': src['DB_PASSWORD'], 'SQL_DB_NAME': src['DB_NAME']}
path = os.environ['SMS_ENV']
lines = open(path).read().split('\n')
seen = set()
for i, line in enumerate(lines):
    m = re.match(r'^([A-Z0-9_]+)=', line)
    if m and m.group(1) in wanted:
        lines[i] = '%s=%s' % (m.group(1), wanted[m.group(1)]); seen.add(m.group(1))
missing = [k for k in wanted if k not in seen]
if missing:
    if lines and lines[-1] == '': lines.pop()
    lines += ['%s=%s' % (k, wanted[k]) for k in missing] + ['']
open(path, 'w').write('\n'.join(lines))
PY
chmod --reference="$BACKUP" "$SMS_ENV"; chown --reference="$BACKUP" "$SMS_ENV"
echo "   .env updated (backup $(basename "$BACKUP"))"

AFTER=$(try_connect "$SMS_ENV")
echo "   with the new settings: ${AFTER:-FAILED (no answer)}"
case "$AFTER" in
  connected*) ;;
  *) cp -a "$BACKUP" "$SMS_ENV"; die "the new settings do not connect either. The old .env was restored and nothing was restarted." ;;
esac

pm2 restart sms-api > /dev/null || die "pm2 could not restart sms-api. The .env is updated; restart it by hand."
echo "   sms-api restarted"

say "4. does the running service read MySQL now?"
PORT=$(read_env "$SMS_ENV" PORT); PORT=${PORT:-3004}
SECRET=$(read_env "$SMS_ENV" PRIVATE_CALL_SECRET)
for _ in $(seq 1 30); do
  [ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://localhost:$PORT/")" != "000" ] && break
  sleep 1
done
sleep 1
ANSWER=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -H "x-secure-code: $SECRET" -H 'x-tenant-company_uuid: 00000000-0000-0000-0000-000000000000' \
  -H 'x-user-uuid: 00000000-0000-0000-0000-000000000000' -d '{"fromVirtualNumber":"+10000000000"}' \
  "http://localhost:$PORT/api/v1/fax/to-number-list")
case "$ANSWER" in
  403) echo "   yes: asked who owns a number nobody owns, and it answered 403 (looked up, not found)" ;;
  503) echo "   NO: the fax line lookup still answers 503. Look at: pm2 logs sms-api --err --lines 30" ;;
  404) echo "   the fax module is not installed, so this cannot be asked; the connection test above passed" ;;
  *)   echo "   unexpected answer $ANSWER from fax/to-number-list" ;;
esac
STARTUP=$(tail -n 20 ~/.pm2/logs/sms-api-out.log 2>/dev/null | grep -c 'SQL-DB connected' || true)
echo "   'SQL-DB connected' in the service's start-up log: $([ "$STARTUP" -gt 0 ] && echo yes || echo 'not seen')"

say "to back out"
echo "   cp -a $BACKUP $SMS_ENV && pm2 restart sms-api"
