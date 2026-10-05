#!/usr/bin/env bash
# Takes off sale the numbers in the platform's own stock that a company has
# already had. A one-off, for the rows that were there before the third round
# of numbers work; run by a person.
#
# THE RULE (the product owner, 2 October 2026): a call number from the
# provider's own stock that a company has released does not go back on sale
# before it has AGED - 45 days from its release for a +1 number - and then
# only by the nightly job. The third round and number ageing keep it for
# everything that happens from now on (apply-numbers-round-3.sh,
# apply-number-ageing.sh). This is for what is ALREADY in the stock table,
# did_inventory: rows that went back on sale the moment their number was
# released, with no ageing at all.
#
# WHAT IT CHANGES - a stock row that says `free` (on sale) for a number that
#   * is on an account now                      -> `sold`, to that company
#   * was on an account and has been released   -> `released`: held back
#     while it ages (a number row that is kept for its 30 days, or a row in
#     the archive of released numbers)
# `released` is the stock's own word for "not stock, and nobody's": the stock
# script writes it for a number it lets go of, the back office's stock totals
# leave it out, and the third round writes it when a carrier gives a released
# number up. The live default-api knows it already - it does not offer such a
# row, and answers "That number has just been taken" to anybody who asks for
# one - so THIS SCRIPT DOES NOT NEED THE THIRD ROUND TO BE INSTALLED FIRST. It
# checks that the status column can hold the word, and refuses if it cannot.
# The note each row had is kept inside the new note.
#
# A ROW THIS HAS MARKED `released` IS HELD BACK WHILE ITS NUMBER AGES, AND THE
# NIGHTLY JOB PUTS IT BACK ON SALE. The company that released the number can
# bring it back with Undo until its 30 days end. After that, with number
# ageing installed (apply-number-ageing.sh), the nightly job does NOT give the
# number back to the carrier: it archives the number row, the stock row stays
# `released`, and once the number has aged - and the carrier still holds it,
# and nobody has it - the job puts the row back on sale. It does that only
# when NUMBER_RELIST_MODE=relist is set; until then it writes each night what
# it would put back (NUMBER_RELIST_REPORT). The carrier goes on billing for
# the number all the while: it is the provider's stock.
# (With the third round alone, before number ageing is installed, such a row
# is dealt with as any released call number: the job tells the carrier to let
# the number go only when VOICE_NUMBER_RELEASE_MODE=release is set, and
# otherwise writes one report line for it each night and keeps the row.)
#
# IT IS A ONE-OFF, AND IT LEAVES WHAT THE NIGHTLY JOB RE-LISTED ALONE. A row
# the nightly job has put back on sale is, again, a `free` row for a number a
# company has had. It is known by its note, which the job begins with "back on
# sale", and is NOT taken off sale a second time; the report counts such rows
# apart. The bare run changes nothing and shows every row it would change.
#
# WHAT IT ONLY REPORTS - a stock row that says `sold` for a number that has no
# number row at all. It is not on sale, so the rule is not broken; what it
# should say is for a person to decide. It is listed, and never changed.
#
#   bash server/services-104/retire-released-stock.sh            # report only: what it would change
#   bash server/services-104/retire-released-stock.sh --apply    # change it, in one transaction
#
# With --apply it first writes what every row it is about to change says NOW,
# and the statements that put each one back, to
#   /var/backups/mcm-retire-released-stock/before-<stamp>.json
#   /var/backups/mcm-retire-released-stock/put-back-<stamp>.sql
# (owner-only). Then one transaction: the rows are read again, locked, and if
# anything about them has changed since they were shown it stops and changes
# nothing; each row is changed only while it still says `free`, and every
# statement must change exactly one row. Afterwards the rows are read again
# and shown. A second run finds nothing to do.
#
# Reads default-api's own database settings; prints no secret. Nothing is
# restarted, and nothing needs to be.
set -uo pipefail

die() { echo "STOPPING: $*" >&2; exit 2; }
APPLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) [ $APPLY = 0 ] || die "--apply was given twice. Nothing was changed."; APPLY=1; shift ;;
    *)       die "unknown argument '$1'. Use no argument to report, or exactly --apply to change the rows. Nothing was changed." ;;
  esac
done

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_API="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mcm-retire-released-stock}"
NODE_BIN="${NODE_BIN:-node}"
LIB="$HERE/numbers-round-3/retireStock.js"
STAMP=$(date -u +%Y%m%d-%H%M%S)
[ -f "$LIB" ] || die "$LIB is missing. Nothing was changed."
command -v "$NODE_BIN" > /dev/null 2>&1 || die "node was not found. Nothing was changed."
[ -f "$DEFAULT_API/.env" ] || die "$DEFAULT_API/.env was not found. Nothing was changed."
cd "$DEFAULT_API" 2>/dev/null || die "$DEFAULT_API not found. Nothing was changed."

APPLY="$APPLY" LIB="$LIB" DEFAULT_API="$DEFAULT_API" BACKUP_DIR="$BACKUP_DIR" STAMP="$STAMP" "$NODE_BIN" - <<'NODE'
require('dotenv').config({ path: `${process.env.DEFAULT_API}/.env`, quiet: true });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const R = require(process.env.LIB);
const APPLY = process.env.APPLY === '1';
const stop = (m) => { console.error(`STOPPING: ${m}`); process.exit(2); };
const say = (m) => console.log(`\n== ${m}`);
const today = new Date().toISOString().slice(0, 10);
const shown = (v) => (v === null || v === undefined || v === '' ? '-' : v);

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });

  /* What there is. `lock` is for the second reading, inside the transaction. */
  const read = async (lock) => {
    const [stock] = await db.query(`SELECT uuid, did_number, status, status_note, company_uuid, sold_at, held_until, held_by, updated_at FROM did_inventory WHERE status IN ('free', 'sold') ORDER BY did_number${lock ? ' FOR UPDATE' : ''}`);
    const forms = [];
    for (const row of stock) { const digits = String(row.did_number || '').replace(/\D/g, ''); if (digits) forms.push(digits, `+${digits}`); }
    const [numbers] = forms.length ? await db.query('SELECT did_number, company_uuid, deleted_at FROM did_numbers WHERE did_number IN (?)', [forms]) : [[]];
    const [archived] = forms.length ? await db.query('SELECT did_number FROM deleted_did_numbers WHERE did_number IN (?)', [forms]) : [[]];
    return { stock, numbers, archived };
  };

  say('the stock table');
  const [[column]] = await db.query("SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_inventory' AND COLUMN_NAME = 'status'");
  const accepts = R.columnAccepts(column && column.type);
  if (!accepts.ok) { await db.end(); stop(`${accepts.message}. Nothing was changed.`); }
  console.log(`   its status column is ${column.type}: it can hold "released" and "sold".`);

  const made = R.plan(Object.assign(await read(false), { today }));
  console.log(`   rows that say free or sold: ${made.counts.stock}   free: ${made.counts.free}   sold: ${made.counts.sold}`);
  console.log(`   free, for a number no company has had: ${made.counts.freeAndNeverHeld} - on sale, and left as they are`);
  if (made.counts.relisted) console.log(`   free, put back on sale by the nightly job once the number had aged: ${made.counts.relisted} - on sale by the rule, and left as they are`);

  say(`on sale, for a number a company has had - ${APPLY ? 'being taken' : 'would be taken'} off sale: ${made.retire.length}`);
  if (!made.retire.length) console.log('   none.');
  for (const one of made.retire) {
    console.log(`   ${one.did_number}  (row ${one.uuid})  ${one.why}`);
    console.log(`      status:      ${one.was.status} -> ${one.to}`);
    console.log(`      company:     ${shown(one.was.company_uuid)} -> ${shown(one.company)}`);
    console.log(`      note:        ${shown(one.was.status_note)} -> ${one.note}`);
    console.log(`      last change: ${shown(one.was.updated_at)}`);
  }

  say(`sold, for a number that has no number row at all - reported, never changed: ${made.soldWithoutNumber.length}`);
  if (!made.soldWithoutNumber.length) console.log('   none.');
  for (const one of made.soldWithoutNumber) {
    console.log(`   ${one.did_number}  (row ${one.uuid})  sold ${shown(one.sold_at)} to ${shown(one.company_uuid)}; ${one.archived ? `in the archive of released numbers (${one.archived})` : 'not in the archive of released numbers either'}`);
  }
  if (made.soldWithoutNumber.length) console.log('   These are not on sale. What each should say - released, if the carrier no longer has the number - is for a person to decide.');

  if (!made.retire.length) {
    say('nothing to do - no stock row is on sale for a number a company has had.');
    await db.end(); process.exit(0);
  }

  say(APPLY ? 'to put back what is changed below' : 'how it would be put back');
  R.putBack(made).forEach((line) => console.log(`   ${line}`));

  if (!APPLY) {
    say(`report only - nothing was changed. Re-run with --apply to take the ${made.retire.length} row(s) above off sale.`);
    console.log('   A row marked released is held back while its number ages; the nightly job puts it back on sale once it has (apply-number-ageing.sh).');
    await db.end(); process.exit(0);
  }

  /* What the rows say now, kept before anything is written. */
  const dir = process.env.BACKUP_DIR;
  const before = path.join(dir, `before-${process.env.STAMP}.json`);
  const back = path.join(dir, `put-back-${process.env.STAMP}.sql`);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(before, `${JSON.stringify({ taken: new Date().toISOString(), rows: made.retire.map((one) => Object.assign({ uuid: one.uuid, did_number: one.did_number }, one.was)) }, null, 1)}\n`, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(back, `-- Puts back what retire-released-stock.sh changed at ${process.env.STAMP} (UTC). In mysql, on default-api's database.\n${R.putBack(made).join('\n')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) { await db.end(); stop(`what the rows say now could not be kept in ${dir} (${error.message}). Nothing was changed.`); }
  say('kept, before anything is written');
  console.log(`   ${before}`);
  console.log(`   ${back}`);

  say('writing');
  await db.beginTransaction();
  try {
    /* Read again, locked: if a row was sold, held or changed since it was
       shown above, stop rather than carry out a plan made from older rows. */
    const again = R.plan(Object.assign(await read(true), { today }));
    if (!R.samePlan(again, made)) throw new Error('the stock or the number rows changed while this was running. Run it again');
    for (const statement of R.statements(made)) {
      const [done] = await db.query(statement.sql, statement.values);
      if (done.affectedRows !== statement.rows) throw new Error(`${done.affectedRows} rows matched where exactly ${statement.rows} was wanted (row ${statement.values[3]})`);
    }
    await db.commit();
  } catch (error) {
    await db.rollback();
    await db.end();
    stop(`${error.message}. Nothing was changed. (The two files above describe rows that were NOT changed; they can be deleted.)`);
  }

  say('read again, after the change');
  const after = R.plan(Object.assign(await read(false), { today }));
  const [now] = await db.query('SELECT uuid, did_number, status, company_uuid, status_note FROM did_inventory WHERE uuid IN (?) ORDER BY did_number', [made.retire.map((one) => one.uuid)]);
  for (const row of now) console.log(`   ${row.did_number}  ${row.status}  company ${shown(row.company_uuid)}  note: ${shown(row.status_note)}`);
  const wrong = now.filter((row) => { const wanted = made.retire.find((one) => one.uuid === row.uuid); return !wanted || row.status !== wanted.to; });
  await db.end();
  if (wrong.length || now.length !== made.retire.length || after.retire.length) {
    stop(`after the change ${wrong.length} row(s) do not say what was written, and ${after.retire.length} row(s) are still on sale for a number a company has had. Look at the rows above; ${back} puts back what was changed.`);
  }
  say(`DONE - ${made.retire.length} stock row(s) taken off sale. Nothing was restarted.`);
  console.log('   A row marked released is held back while its number ages; the nightly job puts it back on sale once it has (apply-number-ageing.sh).');
  console.log(`   To put them back: mysql ... < ${back}`);
  process.exit(0);
})().catch((e) => { console.error(`STOPPING: ${e.code || ''} ${e.message}`); process.exit(1); });
NODE
