#!/usr/bin/env bash
# Brings the fax lines that existed before the licence model under it
# (docs/FAX-LICENCE-MODEL.md, "Bringing existing lines under the model").
#
# A line bought the old way has no licence row. Once apply-fax-licence.sh is
# live a line needs one: without it the company shows more lines than licences,
# and cannot add another line or see a sensible answer. This gives each company
# one fax licence per fax number it already has and has no licence for, priced
# at WHAT THAT NUMBER WAS PAYING (did_numbers.monthly_cost), and sets the
# number's own monthly cost to 0 - one charge, not two. From then on the licence
# renews with the plan, and the number-renewal job charges nothing for the
# number.
#
#   bash server/services-104/backfill-fax-licences.sh                      # report only: what it would write
#   bash server/services-104/backfill-fax-licences.sh --company <uuid>     # one company only
#   bash server/services-104/backfill-fax-licences.sh --apply              # write it, in one transaction
#
# It prints every row it would write, in full, and the exact statements that
# undo it. It writes nothing without --apply.
#
# What it will not do:
#   * invent a price. A licence is recorded at the number's own monthly cost.
#     A number that was paying nothing gets a licence at 0.00, and the report
#     says so - if it should be charged, set the licence's price by hand
#   * touch a number the company already holds a licence for. If such a number
#     still carries a monthly cost, that is two charges for one line; it is
#     reported and left for a person to decide
#   * write twice. Each licence row carries the number it was made for
#     (charge_token = backfill:<the number's uuid>); a number that has one is
#     skipped, whatever became of that licence since
#   * turn on a switch in companies.plan_features. A line is used by the person
#     it is assigned to; no role key or plan switch is needed for that
#
# It needs the `fax` row in addon_catalogue (a licence row carries its name and
# unit) and refuses without it. It does not need fax to be on sale.
#
# Reads default-api's own database settings; prints no secret. default-api is
# not restarted and does not need to be.
set -uo pipefail

die() { echo "STOPPING: $*" >&2; exit 2; }
COMPANY=""; APPLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --company) [ $# -ge 2 ] || die "--company needs a uuid. Nothing was changed."; [ -z "$COMPANY" ] || die "--company was given twice. Nothing was changed."; COMPANY="$2"; shift 2 ;;
    --apply)   [ $APPLY = 0 ] || die "--apply was given twice. Nothing was changed."; APPLY=1; shift ;;
    *)         die "unknown argument '$1'. Use no argument to report, --company <uuid> to look at one company, --apply to write. Nothing was changed." ;;
  esac
done
[ -z "$COMPANY" ] || [[ "$COMPANY" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || die "--company '$COMPANY' is not a uuid. Nothing was changed."

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_API="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
[ -f "$HERE/fax-licence/licenceScripts.js" ] || die "$HERE/fax-licence/licenceScripts.js is missing."
cd "$DEFAULT_API" 2>/dev/null || die "$DEFAULT_API not found."

COMPANY="$COMPANY" APPLY="$APPLY" LIB="$HERE/fax-licence" DEFAULT_API="$DEFAULT_API" node - <<'NODE'
require('dotenv').config({ path: `${process.env.DEFAULT_API}/.env`, quiet: true });
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const S = require(`${process.env.LIB}/licenceScripts.js`);
const COMPANY = process.env.COMPANY;
const APPLY = process.env.APPLY === '1';
const stop = (m) => { console.error(`STOPPING: ${m}`); process.exit(2); };
const say = (m) => console.log(`\n== ${m}`);
const today = new Date().toISOString().slice(0, 10);

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
  const only = COMPANY ? ' AND company_uuid = ?' : '';
  const args = COMPANY ? [COMPANY] : [];
  const read = async (conn) => {
    const [[entry]] = await conn.query("SELECT uuid, addon_key, name, per, entitlement_key, status FROM addon_catalogue WHERE addon_key = 'fax'");
    const [numbers] = await conn.query(`SELECT uuid, company_uuid, did_number, user_uuid, created_by, monthly_cost, buy_date, created_at FROM did_numbers WHERE is_fax_enabled = 1 AND deleted_at IS NULL${only} ORDER BY company_uuid, created_at`, args);
    const [held] = await conn.query(`SELECT uuid, company_uuid, addon_id, qty, unit_price, status, ends_at, charge_token FROM company_addons WHERE addon_id = 'fax'${only}`, args);
    return { entry, numbers, held };
  };

  say(`what there is${COMPANY ? ` (company ${COMPANY})` : ''}`);
  const found = await read(db);
  console.log(`   fax numbers that are not released: ${found.numbers.length}   fax licence rows: ${found.held.length}   fax row in the catalogue: ${found.entry ? `"${found.entry.name}", per ${found.entry.per}` : 'NONE'}`);
  const plan = S.backfillPlan({ entry: found.entry, numbers: found.numbers, held: found.held, today });
  if (!plan.ok) { await db.end(); stop(`${plan.message} Nothing was changed.`); }

  say('each company with fax numbers');
  if (!plan.companies.length) console.log('   none.');
  const [names] = plan.companies.length
    ? await db.query('SELECT uuid, name FROM companies WHERE uuid IN (?)', [plan.companies.map((c) => c.company_uuid)]).catch(() => [[]])
    : [[]];
  const nameOf = Object.fromEntries(names.map((c) => [c.uuid, c.name]));
  for (const c of plan.companies) {
    console.log(`   ${c.company_uuid}  ${nameOf[c.company_uuid] ? `"${nameOf[c.company_uuid]}"  ` : ''}licences held ${c.held}, lines ${c.consumed}: ${c.missing ? `${c.missing} without a licence, adding ${c.adding}` : 'nothing to add'}`);
  }

  say(`licence rows it ${APPLY ? 'is writing' : 'would write'} (company_addons): ${plan.inserts.length}`);
  for (const row of plan.inserts) {
    row.uuid = crypto.randomUUID();
    console.log(`   for ${row.for_number}:`);
    for (const [key, value] of Object.entries(row)) if (key !== 'for_number') console.log(`      ${key} = ${value === null ? 'NULL' : value}`);
  }
  say(`numbers whose own monthly cost ${APPLY ? 'is being' : 'would be'} set to 0 (did_numbers): ${plan.updates.length}`);
  for (const update of plan.updates) console.log(`   ${update.did_number} (row ${update.uuid}): monthly_cost ${update.monthly_cost_was} -> 0`);
  if (plan.notes.length) { say('to look at'); plan.notes.forEach((note) => console.log(`   ${note}`)); }

  if (!plan.inserts.length && !plan.updates.length) {
    say('nothing to do - every fax number has a licence.');
    await db.end(); process.exit(0);
  }

  say(APPLY ? 'to back out what is written below' : 'how it would be backed out');
  console.log('   In mysql, on default-api\'s database, all of these:');
  S.backfillBackOut(plan).forEach((line) => console.log(`   ${line}`));

  if (!APPLY) {
    say('report only - nothing was changed. Re-run with --apply to write exactly the rows above.');
    await db.end(); process.exit(0);
  }

  say('writing');
  await db.beginTransaction();
  try {
    /* Counted again inside the transaction: if anything was bought, released
       or backfilled since the report above, stop rather than write a plan
       made from older rows. */
    const again = S.backfillPlan(Object.assign(await read(db), { today }));
    if (!S.samePlan(again, plan)) throw new Error('the fax numbers or licences changed while this was running. Run it again');
    for (const statement of S.backfillStatements(plan, () => crypto.randomUUID())) {
      const [done] = await db.query(statement.sql, statement.values);
      if (done.affectedRows !== statement.rows) throw new Error(`${done.affectedRows} rows matched where exactly ${statement.rows} was wanted (${statement.sql.slice(0, 40)}...)`);
    }
    await db.commit();
  } catch (error) {
    await db.rollback();
    await db.end();
    stop(`${error.message}. Nothing was changed.`);
  }
  console.log(`   written: ${plan.inserts.length} licence row(s), ${plan.updates.length} number(s) set to a monthly cost of 0.`);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error(`STOPPING: ${e.code || ''} ${e.message}`); process.exit(1); });
NODE
