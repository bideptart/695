#!/usr/bin/env bash
# Shows, and with explicit flags sets, what a fax licence is: the `fax` row of
# addon_catalogue. The command-line twin of the back office's Add-ons screen,
# for a provider who wants it scripted. docs/FAX-LICENCE-MODEL.md says what each
# setting means.
#
#   bash server/services-104/set-fax-licence-config.sh
#       shows the row and its plan overrides as they are, and what default-api
#       answers from them. Writes nothing.
#
#   bash server/services-104/set-fax-licence-config.sh --price 12.50 --on-sale yes
#       shows what those two settings would change. Writes nothing.
#
#   bash server/services-104/set-fax-licence-config.sh --price 12.50 --on-sale yes --apply
#       writes exactly those two, in one transaction, and nothing else.
#
# The settings - each optional, NONE WITH A DEFAULT. The values are the
# provider's, not ours: a setting that is not named is left exactly as it is,
# and --apply with no setting named is refused.
#
#   --price <amount>              price per line per month            addon_catalogue.price
#   --setup-fee <amount>          one-off fee per licence             addon_catalogue.setup_fee
#   --included-pages <n|none>     pages included per line per month   grants.fax_included_pages
#   --max-pages-per-fax <n|none>  most pages in one fax               grants.fax_max_pages_per_fax
#   --max-lines <n|none>          most licences a company may hold    addon_catalogue.max_qty (none = 0 = no limit)
#   --on-sale <yes|no>            whether licences can be bought      purchasable (and status A when yes)
#
# "none" takes a setting away ("not set"); it is never written as a number.
#
# What it does not do: create the row (the back office does - a row needs a
# name and a unit, and this will not make them up), change the sentence shown
# when it is not on sale (`reason`), or edit a plan's override. It shows the
# overrides; they are set on the Add-ons screen.
#
# default-api reads the row on the next request - nothing to restart. The
# Add-ons card list (GET /api/company-addon/catalogue) follows within a minute.
#
# Reads default-api's own database settings; prints no secret.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_API="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
[ -f "$HERE/fax-licence/licenceScripts.js" ] || { echo "STOPPING: $HERE/fax-licence/licenceScripts.js is missing." >&2; exit 2; }
ARGS_JSON=$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1:]))' "$@") || { echo "STOPPING: the arguments could not be read. Nothing was changed." >&2; exit 2; }

# The arguments are judged before the database is opened.
ARGS_JSON="$ARGS_JSON" LIB="$HERE/fax-licence" node -e '
const parsed = require(`${process.env.LIB}/licenceScripts.js`).parseConfigFlags(JSON.parse(process.env.ARGS_JSON));
if (!parsed.ok) { console.error(`STOPPING: ${parsed.message} Nothing was changed.`); process.exit(2); }
' || exit 2

cd "$DEFAULT_API" 2>/dev/null || { echo "STOPPING: $DEFAULT_API not found." >&2; exit 2; }
ARGS_JSON="$ARGS_JSON" LIB="$HERE/fax-licence" DEFAULT_API="$DEFAULT_API" SELF="bash ${BASH_SOURCE[0]}" node - <<'NODE'
require('dotenv').config({ path: `${process.env.DEFAULT_API}/.env`, quiet: true });
const mysql = require('mysql2/promise');
const S = require(`${process.env.LIB}/licenceScripts.js`);
const L = require(`${process.env.LIB}/faxLicence.js`);
const { apply, changes } = S.parseConfigFlags(JSON.parse(process.env.ARGS_JSON));
const stop = (m) => { console.error(`STOPPING: ${m}`); process.exit(2); };
const say = (m) => console.log(`\n== ${m}`);
const COLUMNS = 'uuid, addon_key, name, price, setup_fee, per, max_qty, purchasable, reason, entitlement_key, grants, status, updated_at';
const grantsOf = (v) => { if (typeof v === 'string') { try { return grantsOf(JSON.parse(v)); } catch { return {}; } } return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
const notSet = (v) => (v === null || v === undefined ? 'not set' : String(v));

const show = (row) => {
  const grants = grantsOf(row.grants);
  const line = (label, where, value) => console.log(`   ${label.padEnd(36)}${where.padEnd(34)}${value}`);
  line('price per line per month', 'price', row.price);
  line('one-off fee per licence', 'setup_fee', row.setup_fee);
  line('on sale', 'purchasable, status', `${Number(row.purchasable) === 1 && row.status === 'A' ? 'yes' : 'no'}   (purchasable ${row.purchasable}, status ${row.status})`);
  line('why not (shown instead of Buy)', 'reason', notSet(row.reason));
  line('most licences a company may hold', 'max_qty', Number(row.max_qty) > 0 ? row.max_qty : 'no limit   (0)');
  line('pages included per line per month', 'grants.fax_included_pages', notSet(grants.fax_included_pages));
  line('most pages in one fax', 'grants.fax_max_pages_per_fax', notSet(grants.fax_max_pages_per_fax));
  const others = Object.keys(grants).filter((key) => !['fax_included_pages', 'fax_max_pages_per_fax'].includes(key));
  if (others.length) line('other grants (left alone)', 'grants', others.map((key) => `${key}=${JSON.stringify(grants[key])}`).join(', '));
  line('sold per', 'per', row.per);
  line('last changed', 'updated_at', row.updated_at);
};
const answer = (row) => {
  const config = L.licenceConfig(row, null);
  console.log(`   on_sale ${config.on_sale}${config.reason ? `   reason "${config.reason}"` : ''}`);
  console.log(`   price ${notSet(config.price)}   setup_fee ${notSet(config.setup_fee)}   included_pages ${notSet(config.included_pages)}   max_pages_per_fax ${notSet(config.max_pages_per_fax)}   max_lines ${notSet(config.max_lines)}`);
};

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
  const wanted = Object.keys(changes).length > 0;

  say('the fax row as it is (addon_catalogue, addon_key = fax)');
  const [[row]] = await db.query(`SELECT ${COLUMNS} FROM addon_catalogue WHERE addon_key = 'fax'`);
  if (!row) {
    console.log('   there is no such row. default-api answers "Fax licences are not on sale." and falls back to no figure of its own.');
    console.log('   Create it in the back office (Add-ons): it needs a name and a unit, and this script will not make them up.');
    await db.end();
    if (wanted) stop('there is no fax row to change. Nothing was changed.');
    process.exit(0);
  }
  show(row);

  say('its plan overrides (addon_plan_overrides)');
  /* Two reads, not a join: the two tables do not share a collation. */
  const [overrides] = await db.query('SELECT plan_uuid, state, override_price FROM addon_plan_overrides WHERE addon_uuid = ? ORDER BY plan_uuid', [row.uuid]);
  const [plans] = overrides.length ? await db.query('SELECT uuid, plan_name FROM plans WHERE uuid IN (?)', [overrides.map((o) => o.plan_uuid)]) : [[]];
  const planName = Object.fromEntries(plans.map((plan) => [plan.uuid, plan.plan_name]));
  if (!overrides.length) console.log('   none: every plan sells it at the price above, when it is on sale.');
  for (const o of overrides) {
    o.plan_name = planName[o.plan_uuid];
    const meaning = { INCLUDED: 'free on this plan', NOT_AVAILABLE: 'not sold on this plan', ADD_ON: o.override_price === null ? 'sold at the price above' : `sold at ${o.override_price}` }[o.state] || o.state;
    console.log(`   ${String(o.plan_name || '(plan not found)').padEnd(30)} ${o.plan_uuid}   ${String(o.state).padEnd(14)} ${meaning}`);
  }

  say('what default-api answers from it, on a plan with no override');
  answer(row);

  if (!wanted) {
    say('report only - no setting was named, so there is nothing to write.');
    console.log(`   The settings: ${S.CONFIG_FLAGS.join(', ')}. None has a default.`);
    await db.end(); process.exit(0);
  }

  say(`what ${apply ? 'is being' : 'would be'} written`);
  const update = S.configUpdate(row, changes);
  update.lines.forEach((l) => console.log(`   ${l}`));
  const after = Object.assign({}, row, update.set);
  for (const warning of S.configWarnings(after)) console.log(`   NOTE: ${warning}`);
  if (!update.changed) {
    say('nothing to do - every value given is the value already there.');
    await db.end(); process.exit(0);
  }
  console.log('   and then default-api would answer:');
  answer(after);

  if (!apply) {
    say('report only - nothing was changed. Re-run with --apply to write exactly these.');
    await db.end(); process.exit(0);
  }

  say('writing');
  await db.beginTransaction();
  try {
    const [[locked]] = await db.query(`SELECT ${COLUMNS} FROM addon_catalogue WHERE uuid = ? FOR UPDATE`, [row.uuid]);
    if (!locked) throw new Error('the row has gone');
    /* Worked out again from the row as it is now, under the lock: somebody in
       the back office may have changed it since it was read above. */
    const fresh = S.configUpdate(locked, changes);
    const statement = S.configStatement(row.uuid, fresh.set);
    const [done] = await db.query(statement.sql, statement.values);
    if (done.affectedRows !== 1) throw new Error(`${done.affectedRows} rows matched, wanted exactly 1`);
    await db.commit();
    console.log(`   written: ${Object.keys(fresh.set).join(', ')}`);
  } catch (error) {
    await db.rollback();
    await db.end();
    stop(`${error.message}. Nothing was changed.`);
  }
  const [[now]] = await db.query(`SELECT ${COLUMNS} FROM addon_catalogue WHERE uuid = ?`, [row.uuid]);
  say('the fax row now');
  show(now);

  say('to back out');
  const undo = S.configUndoFlags(row, changes);
  console.log('   The values as they were, as the command that puts them back:');
  console.log(`   ${process.env.SELF} ${undo.join(' ')} --apply`);
  if ('onSale' in changes && changes.onSale && row.status !== 'A') console.log(`   (the row's status was ${row.status}; switching it on set it to A. "--on-sale no" does not set it back - deactivate it in the back office if that is wanted.)`);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error(`STOPPING: ${e.code || ''} ${e.message}`); process.exit(1); });
NODE
