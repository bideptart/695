#!/usr/bin/env bash
# Records, on 695, a fax number that already exists at the carrier.
#
# Why this exists: a fax number is ordered by the payment webhook. Stripe does
# not send its webhooks to 695 - it sends them to another deployment on the same
# Stripe account - so a purchase started on 695 on 1 Oct 2026 was authorised
# here and then ordered THERE: the number (+16146359495) appeared at Telnyx
# under that deployment's fax application and never appeared on 695. Moving the
# number to 695's application in the Telnyx portal makes its faxes arrive here,
# but 695 still has no record that the number is one of its own. This writes
# that record - the same row the payment webhook would have written.
#
# It is a repair for that situation, not a way to add numbers. A number bought
# properly through 695 needs none of this.
#
#   bash server/services-104/adopt-fax-number.sh <number> --company <uuid> --user <uuid>            # report only
#   bash server/services-104/adopt-fax-number.sh <number> --company <uuid> --user <uuid> --apply
#
# --monthly-cost defaults to 0. The deployment that took the payment has this
# number in ITS table and renews it; a non-zero cost here would make 695's
# renewal job charge the same card for the same number again.
#
# Before writing anything it asks the two outside parties what they hold:
#   the carrier   - is the number active, and is it on 695's fax application?
#                   If it is on another application its faxes go elsewhere, and
#                   this refuses to record it (--skip-carrier-check to override).
#                   The carrier's ids for the number are stored in the row, as
#                   the purchase would have stored them.
#   the payments  - was the card charged for it, or only authorised? Reported,
#     provider      never changed.
# Both are read-only and use default-api's own code and settings; no key is
# printed.
#
# It checks the number is not already recorded, that the person belongs to the
# company, and - after writing - that the fax service now recognises the line.
# To back out: --apply prints the exact line, right after the row is written.
# It is a hard delete of that one row. Never back out with a soft delete
# (deleted_at): that is how a number is released, and the nightly job gives a
# released fax number back to the carrier 30 days later.
set -uo pipefail

die() { echo "STOPPING: $*" >&2; exit 2; }
NUMBER="${1:-}"; [ -n "$NUMBER" ] || die "give the number first, e.g. +16145550100"
shift
COMPANY=""; ASSIGNEE=""; MONTHLY="0"; PACKAGE=""; APPLY=0; SKIP_CARRIER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --company)      [ $# -ge 2 ] || die "--company needs a uuid"; COMPANY="$2"; shift 2 ;;
    --user)         [ $# -ge 2 ] || die "--user needs a uuid"; ASSIGNEE="$2"; shift 2 ;;
    --monthly-cost) [ $# -ge 2 ] || die "--monthly-cost needs a number"; MONTHLY="$2"; shift 2 ;;
    --package)      [ $# -ge 2 ] || die "--package needs a uuid"; PACKAGE="$2"; shift 2 ;;
    --skip-carrier-check) SKIP_CARRIER=1; shift ;;
    --apply)        APPLY=1; shift ;;
    *)              die "unknown argument '$1'. Nothing was changed." ;;
  esac
done
[[ "$NUMBER" =~ ^\+1[2-9][0-9]{9}$ ]] || die "'$NUMBER' is not a US number written as +1 and ten digits."
[[ "$COMPANY" =~ ^[0-9a-f-]{36}$ ]] || die "--company <uuid> is required"
[[ "$ASSIGNEE" =~ ^[0-9a-f-]{36}$ ]] || die "--user <uuid> is required: a fax line is recorded for one person"
[[ "$MONTHLY" =~ ^[0-9]+(\.[0-9]+)?$ ]] || die "--monthly-cost must be a number"

DEFAULT_API=/var/www/prod/default-api
SMS_ENV=/var/www/prod/sms-api/.env
cd "$DEFAULT_API" || die "$DEFAULT_API not found"

NUMBER="$NUMBER" COMPANY="$COMPANY" ASSIGNEE="$ASSIGNEE" MONTHLY="$MONTHLY" PACKAGE="$PACKAGE" APPLY="$APPLY" SKIP_CARRIER="$SKIP_CARRIER" node - <<'NODE'
require('dotenv').config({ path: '/var/www/prod/default-api/.env' });
const mysql = require('mysql2/promise');
const { NUMBER, COMPANY, ASSIGNEE, MONTHLY, PACKAGE } = process.env;
const APPLY = process.env.APPLY === '1';
const SKIP_CARRIER = process.env.SKIP_CARRIER === '1';
const stop = (m) => { console.error(`STOPPING: ${m}`); process.exit(2); };
const DIST = '/var/www/prod/default-api/dist';
/* default-api's modules are chatty when loaded; keep their noise out of the report. */
const quietly = async (fn) => {
  const { log, info, warn } = console;
  console.log = console.info = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { log, info, warn }); }
};

/* How to undo what --apply wrote: a hard delete of that one row, by its own id.
   Not a soft delete. A fax number with deleted_at set counts as released, and
   30 days later default-api's nightly job gives a released fax number back to
   the carrier - for this number, one that another deployment has on its books
   and renews. */
const backOut = (uuid) => {
  console.log('\n== to back out');
  console.log('   Delete the row outright. Do NOT set deleted_at instead: a fax number marked that way counts as');
  console.log('   released, and 30 days later the nightly job gives it back to the carrier - while another');
  console.log('   deployment still has this number on its books and renews it.');
  console.log(`   mysql: DELETE FROM did_numbers WHERE uuid = '${uuid}';`);
};

/* What the carrier holds for this number. Read-only. */
const askCarrier = async () => {
  const details = await quietly(() => require(`${DIST}/helpers/CommonHelper`).default.getTelnyxDetails(COMPANY));
  const apiKey = String(details?.telnyx_api_key ?? '').trim();
  const faxApp = String(details?.telnyx_fax_connection_id ?? '').trim();
  if (!apiKey || !faxApp) throw new Error('695 has no carrier key or no fax application stored');
  const Telnyx = require('/var/www/prod/default-api/node_modules/telnyx');
  const client = new (Telnyx.default || Telnyx)({ apiKey });
  const found = await client.phoneNumbers.list({ filter: { phone_number: NUMBER } });
  const held = (found?.data || []).find((n) => n?.phone_number === NUMBER);
  if (!held) return { held: false, faxApp };
  let orderId = null;
  try {
    const orders = await client.numberOrders.list({ filter: { customer_reference: `company_uuid_${COMPANY}` } });
    const order = (orders?.data || []).find((o) => (o?.phone_numbers || []).some((n) => n?.phone_number === NUMBER));
    orderId = order?.id || null;
  } catch { /* the order id is a nicety; the number id is what matters */ }
  return { held: true, faxApp, id: held.id, status: held.status, app: String(held.connection_id ?? ''), appName: held.connection_name || '', orderId };
};

/* What the payments provider holds for the purchase. Read-only. */
const askPayments = async () => {
  const fs = require('fs');
  const day = new Date().toISOString().slice(0, 10);
  const file = `/var/www/prod/default-api/logs/requests-${day}.log`;
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  let intent = null;
  lines.forEach((line, i) => {
    if (!line.includes('/api/fax/buy-did-numbers - Body') || !line.includes(NUMBER)) return;
    for (let j = i + 1; j < Math.min(i + 40, lines.length); j += 1) {
      const m = lines[j].match(/Fax DID purchase is being processed.*?"payment_intent":"(pi_[A-Za-z0-9]+)/);
      if (m) { intent = m[1]; break; }
    }
  });
  if (!intent) return null;
  const pi = await quietly(() => require(`${DIST}/helpers/stripeHelper`).retrievePaymentIntent(intent, COMPANY));
  if (!JSON.stringify(pi?.metadata || {}).includes(NUMBER.slice(1))) return null;
  return {
    status: pi.status,
    authorised: (Number(pi.amount) || 0) / 100,
    charged: (Number(pi.amount_received) || 0) / 100,
    stage: pi.metadata?.did_manual_capture_status || 'not started',
    monthly: pi.metadata?.did_monthly_cost ?? null,
  };
};

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });

  console.log('\n== 0. what the outside parties hold');
  let carrier = null;
  try { carrier = await askCarrier(); } catch (e) { console.log(`   carrier: could not be asked (${String(e.message).slice(0, 120)})`); }
  if (carrier && !carrier.held) console.log(`   carrier: ${NUMBER} is NOT on this carrier account`);
  if (carrier && carrier.held) {
    console.log(`   carrier: ${NUMBER} is ${carrier.status}, on application "${carrier.appName || carrier.app}"`);
    console.log(`   carrier: that ${carrier.app === carrier.faxApp ? 'IS' : 'is NOT'} the fax application 695 is set up to use`);
  }
  const carrierOk = Boolean(carrier && carrier.held && carrier.app === carrier.faxApp);
  try {
    const paid = await askPayments();
    if (!paid) console.log('   payment: no payment for this number found in today\'s requests');
    else {
      const meaning = { succeeded: 'the card WAS charged', requires_capture: 'authorised only - the card has NOT been charged', canceled: 'cancelled - the card was NOT charged' }[paid.status] || paid.status;
      console.log(`   payment: ${meaning} (authorised ${paid.authorised.toFixed(2)}, charged ${paid.charged.toFixed(2)}; provisioning stage: ${paid.stage}; monthly price at purchase: ${paid.monthly ?? 'not recorded'})`);
    }
  } catch (e) { console.log(`   payment: could not be asked (${String(e.message).slice(0, 120)})`); }

  console.log('\n== 1. checks');
  const [existing] = await db.query('SELECT uuid, company_uuid, user_uuid, owner_type, owner_uuid, deleted_at FROM did_numbers WHERE did_number IN (?, ?)', [NUMBER, NUMBER.slice(1)]);
  const active = existing.filter((r) => !r.deleted_at);
  if (active.length) {
    /* The first version of this script wrote the row without the owner columns.
       default-api fills those in a model hook on every save (lib/numberOwner.js);
       a row written in SQL never passes through it. Complete such a row here. */
    const row = active[0];
    if (row.company_uuid !== COMPANY || row.user_uuid !== ASSIGNEE) stop(`${NUMBER} is already recorded on 695 for somebody else (row ${row.uuid}). Nothing was changed.`);
    if (row.owner_type === 'person' && row.owner_uuid === ASSIGNEE) { console.log(`   ${NUMBER} is already recorded on 695, complete (row ${row.uuid}). Nothing to do.`); await db.end(); process.exit(0); }
    if (row.owner_type) stop(`${NUMBER} is recorded with owner "${row.owner_type}", which this script did not write. Nothing was changed.`);
    console.log(`   ${NUMBER} is recorded (row ${row.uuid}) but has no owner on it: owner_type = person, owner_uuid = ${ASSIGNEE} is missing`);
    if (!APPLY) { console.log('\n== report only - nothing changed. Re-run with --apply to fill the owner in.'); await db.end(); process.exit(0); }
    const [done] = await db.query("UPDATE did_numbers SET owner_type = 'person', owner_uuid = ? WHERE uuid = ? AND owner_type IS NULL AND deleted_at IS NULL", [ASSIGNEE, row.uuid]);
    console.log(`\n== owner filled in (${done.affectedRows} row)`);
    backOut(row.uuid);
    await db.end(); process.exit(0);
  }
  console.log(`   ${NUMBER} is not recorded on 695${existing.length ? ' (a released row exists; a new one will be added)' : ''}`);
  const [[company]] = await db.query('SELECT uuid, is_trial, plan_status FROM companies WHERE uuid = ?', [COMPANY]);
  if (!company) stop('no such company.');
  const [[person]] = await db.query("SELECT uuid, company_uuid, site_uuid, CONCAT(first_name, ' ', last_name) AS name FROM users WHERE uuid = ? AND deleted_at IS NULL", [ASSIGNEE]);
  if (!person || person.company_uuid !== COMPANY) stop('that person is not in that company.');
  console.log(`   company found (plan ${company.plan_status}); the line is for ${person.name}`);

  console.log('\n== 2. the row');
  const row = {
    company_uuid: COMPANY, site_uuid: person.site_uuid || null, user_uuid: ASSIGNEE, created_by: ASSIGNEE,
    owner_type: 'person', owner_uuid: ASSIGNEE,
    did_number: NUMBER, did_country: 'United States', did_name: 'Fax DID',
    monthly_cost: Number(MONTHLY), setup_cost: 0, type: 'P', did_type: 'L', is_fax_enabled: 1,
    did_id: carrier?.id || null, did_order_id: carrier?.orderId || null,
    package_uuid: PACKAGE || null, features: JSON.stringify(['fax']), status: 'A',
  };
  Object.entries(row).forEach(([k, v]) => console.log(`   ${k} = ${v}`));
  console.log('   buy_date = today, renewal_date = today + 30 days');
  if (Number(MONTHLY) > 0) console.log('   NOTE: with a monthly cost, 695 will charge the company for this number at renewal.');

  if (!carrierOk && !SKIP_CARRIER) {
    console.log('\n== not recording it: the carrier check above did not pass. A fax line recorded here while the');
    console.log('   number sits on another application would send nothing and receive nothing.');
    await db.end(); process.exit(APPLY ? 2 : 0);
  }
  if (!APPLY) { console.log('\n== report only - nothing changed. Re-run with --apply to write this row.'); await db.end(); process.exit(0); }

  console.log('\n== 3. writing');
  const cols = Object.keys(row);
  await db.query(
    `INSERT INTO did_numbers (uuid, ${cols.join(', ')}, buy_date, renewal_date) VALUES (UUID(), ${cols.map(() => '?').join(', ')}, CURDATE(), DATE_ADD(CURDATE(), INTERVAL 30 DAY))`,
    cols.map((c) => row[c]));
  const [[written]] = await db.query('SELECT uuid FROM did_numbers WHERE did_number = ? AND deleted_at IS NULL', [NUMBER]);
  console.log(`   written: row ${written.uuid}`);
  backOut(written.uuid);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error(`STOPPING: ${e.code || ''} ${e.message}`); process.exit(1); });
NODE
RC=$?
[ $RC = 0 ] || exit $RC
[ $APPLY = 1 ] || exit 0

echo
echo "== 4. does the fax service recognise the line?"
read_env() { { grep -E "^$2=" "$1" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r'; }
SECRET=$(read_env "$SMS_ENV" PRIVATE_CALL_SECRET); PORT=$(read_env "$SMS_ENV" PORT); PORT=${PORT:-3004}
ask() { curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "x-secure-code: $SECRET" \
  -H "x-tenant-company_uuid: $COMPANY" -H "x-user-uuid: $1" -d "{\"fromVirtualNumber\":\"$NUMBER\"}" "http://localhost:$PORT/api/v1/fax/to-number-list"; }
MINE=$(ask "$ASSIGNEE"); OTHER=$(ask "00000000-0000-0000-0000-000000000000")
echo "   asked as the person it is for: $MINE (200 = recognised)"
echo "   asked as somebody else:        $OTHER (403 = refused, as it should be)"
[ "$MINE" = "200" ] && [ "$OTHER" = "403" ]
