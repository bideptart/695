#!/usr/bin/env bash
# Tells 695 which Telnyx Fax application its fax numbers belong to.
#
# A fax number bought through the portal is ordered from Telnyx with
# `connection_id` = website_settings.telnyx_details.telnyx_fax_connection_id,
# and that application's webhook is where Telnyx then sends every inbound fax
# and delivery receipt for the number. 695 has its own application
# (FAX-MCM-695, webhook https://695api.mycountrymobile.com/api/fax/webhook/inbound).
# Until its ID is stored here, a number bought on 695 is attached to whatever
# ID the row already holds - and its faxes go to that application's webhook.
#
# Why a script and not the super-admin screen: the 695 admin portal has no
# Telnyx option, and the API route behind it (POST /api/admin/organisation/
# add-telnyx-details) REPLACES the whole object - sent without the API key it
# stores an empty one. This changes the one field and leaves the rest alone.
#
#   bash server/services-104/set-telnyx-fax-connection.sh <application-id>            # report only
#   bash server/services-104/set-telnyx-fax-connection.sh <application-id> --apply
#   bash server/services-104/set-telnyx-fax-connection.sh <application-id> --apply --website <uuid>
#
# It never prints the API key - only whether one is stored and how long the
# stored (encrypted) value is, so you can see it did not change.
#
# default-api reads this row on every request, so nothing needs restarting.
#
# To back out: --apply prints the exact command. The previous value of each row
# is written to /root/695-telnyx-details-backup-<stamp>.json (mode 600) first.
set -euo pipefail

DEFAULT_API=/var/www/prod/default-api

usage() { sed -n '17,19p' "$0" | sed 's/^# \{0,3\}//' >&2; }
die() { echo "STOPPING: $*" >&2; exit 2; }

APP_ID="${1:-}"
[ -n "$APP_ID" ] || { usage; exit 2; }
shift
# Telnyx application IDs are long decimal numbers. Anything else is a typo or a
# value from the wrong box, and this is not the place to find that out later.
[[ "$APP_ID" =~ ^[0-9]{15,25}$ ]] || die "'$APP_ID' is not a Telnyx application ID (15-25 digits)."

APPLY=0
WEBSITE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply)   APPLY=1; shift ;;
    --website) [ $# -ge 2 ] || die "--website needs a uuid"; WEBSITE="$2"; shift 2 ;;
    *)         die "unknown argument '$1'. Nothing was changed." ;;
  esac
done

[ -f "$DEFAULT_API/.env" ] || die "$DEFAULT_API/.env not found"
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="/root/695-telnyx-details-backup-$STAMP.json"

cd "$DEFAULT_API"
APP_ID="$APP_ID" APPLY="$APPLY" WEBSITE="$WEBSITE" BACKUP="$BACKUP" node - <<'NODE'
require('dotenv').config({ path: '/var/www/prod/default-api/.env' });
const mysql = require('mysql2/promise');
const fs = require('fs');

const { APP_ID, WEBSITE, BACKUP } = process.env;
const APPLY = process.env.APPLY === '1';
const stop = (message) => { console.error(`STOPPING: ${message}`); process.exit(2); };

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  /* Lengths and key names only. The API key column value never leaves MySQL. */
  const read = async () => (await db.query(
    `SELECT ws.uuid,
            JSON_TYPE(ws.telnyx_details) AS shape,
            JSON_KEYS(ws.telnyx_details) AS key_names,
            CHAR_LENGTH(JSON_UNQUOTE(JSON_EXTRACT(ws.telnyx_details, '$.telnyx_api_key'))) AS api_key_len,
            JSON_UNQUOTE(JSON_EXTRACT(ws.telnyx_details, '$.telnyx_fax_connection_id')) AS fax_connection_id,
            (SELECT COUNT(*) FROM companies c WHERE c.website_uuid = ws.uuid) AS companies
       FROM website_settings ws
      ORDER BY companies DESC`))[0];

  const show = (rows) => rows.forEach((r) => console.log(
    `   ${r.uuid}  companies=${r.companies}  api key: ${r.api_key_len ? `stored (${r.api_key_len} chars)` : 'NOT stored'}` +
    `  fax connection id: ${r.fax_connection_id || '(none)'}`));

  const before = await read();
  console.log('\n== 1. website settings rows on 695');
  show(before);

  let targets = before.filter((r) => (WEBSITE ? r.uuid === WEBSITE : r.api_key_len > 0));
  if (WEBSITE && targets.length === 0) stop(`no website_settings row has uuid ${WEBSITE}.`);
  if (!WEBSITE && targets.length === 0) {
    stop('no row has a Telnyx API key stored. The connection ID alone will not make fax work; ' +
         'name the row with --website <uuid> if you want it set anyway.');
  }
  if (!WEBSITE && targets.length > 1) {
    stop(`${targets.length} rows have a Telnyx API key. Say which one with --website <uuid>.`);
  }
  for (const t of targets) {
    /* A value Sequelize wrote as a JSON string, or anything that is not an
       object, would be mangled by JSON_SET. Refuse rather than guess. */
    if (t.shape !== null && t.shape !== 'OBJECT') {
      stop(`telnyx_details on ${t.uuid} is stored as ${t.shape}, not an object. Fix that by hand first.`);
    }
  }

  console.log('\n== 2. what would change');
  const todo = targets.filter((t) => t.fax_connection_id !== APP_ID);
  targets.forEach((t) => console.log(
    t.fax_connection_id === APP_ID
      ? `   ${t.uuid}: already ${APP_ID} - nothing to do`
      : `   ${t.uuid}: fax connection id ${t.fax_connection_id || '(none)'} -> ${APP_ID}; API key untouched`));

  if (!APPLY) {
    console.log('\n== report only - nothing changed. Re-run with --apply to make the change above.');
    await db.end();
    return;
  }
  if (todo.length === 0) { console.log('\n== nothing to do'); await db.end(); return; }

  console.log('\n== 3. applying');
  const [saved] = await db.query(
    'SELECT uuid, telnyx_details FROM website_settings WHERE uuid IN (?)', [todo.map((t) => t.uuid)]);
  fs.writeFileSync(BACKUP, JSON.stringify(saved, null, 2), { mode: 0o600 });
  console.log(`   previous values saved to ${BACKUP}`);

  for (const t of todo) {
    const [result] = await db.query(
      `UPDATE website_settings
          SET telnyx_details = JSON_SET(COALESCE(telnyx_details, JSON_OBJECT()), '$.telnyx_fax_connection_id', ?)
        WHERE uuid = ?`, [APP_ID, t.uuid]);
    console.log(`   ${t.uuid}: ${result.affectedRows} row updated`);
  }

  console.log('\n== 4. what is stored now');
  const after = await read();
  show(after);
  let ok = true;
  for (const t of todo) {
    const now = after.find((r) => r.uuid === t.uuid);
    if (now.fax_connection_id !== APP_ID) { ok = false; console.log(`   FAILED: ${t.uuid} does not hold ${APP_ID}`); }
    if ((now.api_key_len || 0) !== (t.api_key_len || 0)) { ok = false; console.log(`   FAILED: the API key on ${t.uuid} changed length`); }
  }
  console.log(ok ? '   OK: the connection ID is stored and the API key is unchanged' : '   SEE FAILED ABOVE');

  console.log('\n== to back out');
  todo.forEach((t) => console.log(t.fax_connection_id
    ? `   bash ${process.argv[1] === '-' ? 'server/services-104/set-telnyx-fax-connection.sh' : process.argv[1]} ${t.fax_connection_id} --apply --website ${t.uuid}`
    : `   (${t.uuid} had no connection ID before; its previous value is in ${BACKUP})`));

  await db.end();
  process.exit(ok ? 0 : 1);
})().catch((error) => { console.error(`STOPPING: ${error.code || ''} ${error.message}`); process.exit(1); });
NODE
