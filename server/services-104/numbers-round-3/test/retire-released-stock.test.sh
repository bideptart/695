#!/usr/bin/env bash
# Tests retire-released-stock.sh - the script itself, run for real - in a
# throwaway directory tree. No database is opened: the sandbox's default-api
# has stand-ins for the two modules the script loads (./retire-stock-standin/),
# and the stand-in database keeps its tables in a JSON file in the sandbox,
# answers exactly the statements the script makes and refuses any other. The
# environment is emptied (env -i), so no setting of the machine it runs on -
# least of all a database password - leaks in.
#
#   bash server/services-104/numbers-round-3/test/retire-released-stock.test.sh
#
# Needs bash, coreutils and node. Every number and id below is made up.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SCRIPT="$ROOT/retire-released-stock.sh"
STANDIN="$HERE/retire-stock-standin"

TESTS=0; PASS=0; FAIL=0
ok()   { TESTS=$((TESTS + 1)); PASS=$((PASS + 1)); echo "ok $TESTS - $1"; }
no()   { TESTS=$((TESTS + 1)); FAIL=$((FAIL + 1)); echo "not ok $TESTS - $1"; [ -z "${2:-}" ] || printf '%s\n' "$2" | head -12 | sed 's/^/#    /'; }
is()   { if [ "$2" = "$3" ]; then ok "$1"; else no "$1" "got: $2
wanted: $3"; fi; }
has()  { if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else no "$1" "the output does not have: $3"; fi; }
lacks() { if printf '%s' "$2" | grep -qF -- "$3"; then no "$1" "the output has what it must not: $3"; else ok "$1"; fi; }

NODE=$(command -v node 2>/dev/null || true)
[ -n "$NODE" ] || { echo "not ok 1 - node was not found"; echo "# tests 1"; echo "# pass 0"; echo "# fail 1"; exit 1; }

SANDBOXES=""
cleanup() { local p; for p in $SANDBOXES; do case "$p" in */retire-stock-test.*) rm -rf "$p" ;; esac; done; }
trap cleanup EXIT

MINE="c0000000-0000-4000-8000-000000000001"
OTHER="c0000000-0000-4000-8000-000000000002"

# A throwaway default-api with the two stand-in modules, and a database of
# three tables. Sets SB, DB, LOG and RUN.
#   $1  the stock's status column type
#   $2  "matching" - rows the script must change - or "clean"
fresh() {
  SB=$(mktemp -d "${TMPDIR:-/tmp}/retire-stock-test.XXXXXX") || exit 1
  SANDBOXES="$SANDBOXES $SB"
  mkdir -p "$SB/default-api/node_modules/mysql2" "$SB/default-api/node_modules/dotenv"
  cp "$STANDIN/mysql2-promise.js" "$SB/default-api/node_modules/mysql2/promise.js"
  cp "$STANDIN/dotenv.js" "$SB/default-api/node_modules/dotenv/index.js"
  : > "$SB/default-api/.env"
  DB="$SB/db.json"; LOG="$SB/statements.log"; : > "$LOG"
  COLUMN="$1" KIND="$2" MINE="$MINE" OTHER="$OTHER" "$NODE" -e '
    const stock = (uuid, number, status, extra) => Object.assign({ uuid, did_number: number, status, status_note: null, company_uuid: null, sold_at: null, held_until: null, held_by: null, updated_at: "2026-09-11 10:57:44" }, extra);
    const { MINE, OTHER } = process.env;
    const tables = { column_type: process.env.COLUMN, did_inventory: [], did_numbers: [], deleted_did_numbers: [] };
    /* on sale, and no company has ever had them: left alone, always */
    tables.did_inventory.push(stock("s-new-1", "12125550101", "free"), stock("s-new-2", "12125550102", "free"));
    /* sold, and on the account of the company it was sold to: the ordinary state of a stock number */
    tables.did_inventory.push(stock("s-sold-1", "12125550110", "sold", { company_uuid: MINE, sold_at: "2026-09-12 09:00:00" }));
    tables.did_numbers.push({ did_number: "+12125550110", company_uuid: MINE, deleted_at: null });
    /* held by somebody choosing it right now, and released: neither free nor sold - not this script"s business */
    tables.did_inventory.push(stock("s-held-1", "12125550111", "held", { held_by: "tok", held_until: "2026-10-02 13:10:00" }), stock("s-gone-1", "12125550112", "released", { status_note: "given back to the carrier 2026-10-01, after its 30 days released" }));
    /* sold, and no number row at all: reported, never changed. One is in the archive of released numbers, one is not */
    tables.did_inventory.push(stock("s-orphan-1", "12125552435", "sold", { company_uuid: OTHER, sold_at: "2026-09-11 12:22:20" }), stock("s-orphan-2", "12125558235", "sold", { company_uuid: OTHER, sold_at: "2026-09-15 08:52:43" }));
    tables.deleted_did_numbers.push({ did_number: "+12125552435" });
    /* put back on sale by the nightly job once its number had aged (number ageing): on sale by the rule - left on sale, always */
    tables.did_inventory.push(stock("s-relisted-1", "12125559310", "free", { status_note: "back on sale 2026-11-03: released 2026-09-18, aged 45 days" }));
    tables.deleted_did_numbers.push({ did_number: "+12125559310" });
    if (process.env.KIND === "matching") {
      /* ON SALE, for a number a company has had */
      tables.did_inventory.push(
        stock("s-rel-1", "12125551627", "free", { status_note: "released 2026-09-18: unused", updated_at: "2026-09-18 11:10:26" }),   /* released, its number row kept */
        stock("s-rel-2", "12125554735", "free", { status_note: "released 2026-09-18: unused", updated_at: "2026-09-18 11:10:26" }),   /* released, stored without the + */
        stock("s-arch-1", "12125551735", "free"),                                                                                  /* only in the archive of released numbers */
        stock("s-live-1", "12125558070", "free", { status_note: "it" + String.fromCharCode(39) + "s back" }),                                                 /* on an account NOW */
      );
      tables.did_numbers.push(
        { did_number: "+12125551627", company_uuid: MINE, deleted_at: "2026-09-18 11:10:26" },
        { did_number: "12125554735", company_uuid: OTHER, deleted_at: "2026-09-18 11:10:26" },
        { did_number: "+12125558070", company_uuid: OTHER, deleted_at: null },
      );
      tables.deleted_did_numbers.push({ did_number: "+12125551735" });
    }
    require("fs").writeFileSync(process.argv[1], JSON.stringify(tables, null, 1) + "\n");
  ' "$DB"
  RUN=(env -i PATH="$PATH" DEFAULT_API_DIR="$SB/default-api" BACKUP_DIR="$SB/backups" NODE_BIN="$NODE" STANDIN_DB="$DB" STANDIN_LOG="$LOG" DB_NAME=sandbox)
}
digest() { sha256sum "$DB" | cut -d' ' -f1; }
row() { "$NODE" -e 'const t = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const r = t.did_inventory.find((one) => one.uuid === process.argv[2]); console.log([r.status, r.company_uuid === null ? "-" : r.company_uuid, r.held_by === null ? "-" : r.held_by].join(" "))' "$DB" "$1"; }
words() { tr '\n' ' ' < "$LOG" | sed 's/ $//'; }

# ---- arguments ------------------------------------------------------------------------
fresh "enum('ordering','free','held','sold','released','failed')" matching
BEFORE=$(digest)
for bad in "--nope" "--APPLY" "apply" "--apply --apply" "--apply now" "--report"; do
  # shellcheck disable=SC2086
  OUT=$("${RUN[@]}" bash "$SCRIPT" $bad 2>&1); RC=$?
  is "a wrong argument ($bad) is refused" "$RC" 2
  has "a wrong argument ($bad): says nothing was changed" "$OUT" "Nothing was changed."
done
is "a wrong argument: the database was never opened" "$(words)" ""
is "a wrong argument: no row changed" "$(digest)" "$BEFORE"

# ---- the bare run: a report, and nothing else ------------------------------------------
OUT=$("${RUN[@]}" bash "$SCRIPT" 2>&1); RC=$?
is "the bare run: completes" "$RC" 0
has "the bare run: says the column can hold the word" "$OUT" 'it can hold "released" and "sold"'
has "the bare run: counts what there is" "$OUT" "rows that say free or sold: 10   free: 7   sold: 3"
has "the bare run: a row the nightly job put back on sale after its number aged is counted apart, and left on sale" "$OUT" "free, put back on sale by the nightly job once the number had aged: 1 - on sale by the rule, and left as they are"
lacks "NEGATIVE CONTROL the bare run: the re-listed row is not among the rows to be taken off sale" "$OUT" "s-relisted-1"
has "the bare run: says what it leaves on sale" "$OUT" "free, for a number no company has had: 2 - on sale, and left as they are"
has "the bare run: four rows would be taken off sale" "$OUT" "would be taken off sale: 4"
has "the bare run: a released number -> released" "$OUT" "12125551627  (row s-rel-1)  released and still kept (1 number row)"
has "the bare run: a number row stored without the + is found" "$OUT" "12125554735  (row s-rel-2)  released and still kept (1 number row)"
has "the bare run: a number only in the archive is found" "$OUT" "12125551735  (row s-arch-1)  in the archive of released numbers (1 row)"
has "the bare run: a number on an account NOW -> sold, to its company" "$OUT" "company:     - -> $OTHER"
has "the bare run: the note a row had is kept in the new one" "$OUT" "(was free; note was: released 2026-09-18: unused)"
has "the bare run: reports the sold rows with no number row" "$OUT" "sold, for a number that has no number row at all - reported, never changed: 2"
has "the bare run: ...the one that is in the archive" "$OUT" "12125552435  (row s-orphan-1)  sold 2026-09-11 12:22:20 to $OTHER; in the archive of released numbers (1)"
has "the bare run: ...and the one that is not" "$OUT" "12125558235  (row s-orphan-2)  sold 2026-09-15 08:52:43 to $OTHER; not in the archive of released numbers either"
has "the bare run: prints how each row would be put back" "$OUT" "UPDATE did_inventory SET status = 'free', company_uuid = NULL, status_note = 'released 2026-09-18: unused', sold_at = NULL, held_until = NULL, held_by = NULL, updated_at = '2026-09-18 11:10:26' WHERE uuid = 's-rel-1' AND status = 'released';"
has "the bare run: a quote in a note is written so that it stays inside the note" "$OUT" "status_note = 'it''s back'"
has "the bare run: says it is a report" "$OUT" "report only - nothing was changed. Re-run with --apply to take the 4 row(s) above off sale."
has "the bare run: says a released number is held back while it ages, and who puts it back on sale" "$OUT" "A row marked released is held back while its number ages; the nightly job puts it back on sale once it has (apply-number-ageing.sh)."
has "the bare run: a released number's new note says it is held back while it ages" "$OUT" "-> held back since $(date -u +%Y-%m-%d) while it ages: the number was on an account and has been released (was free"
has "the bare run: a number on an account is not for sale, and its note says so" "$OUT" "-> not for sale since $(date -u +%Y-%m-%d): the number is on an account (was free"
is "NEGATIVE CONTROL the bare run: nothing says a released number is never sold again" "$(printf '%s' "$OUT" | grep -c -i -E 'never goes back|not for sale since [0-9-]+: the number was on an account')" "0"
lacks "the bare run: a number no company has had is not named" "$OUT" "12125550101"
lacks "the bare run: a held row is not named" "$OUT" "12125550111"
is "NEGATIVE CONTROL the bare run: only reads were made - no write, no transaction" "$(words)" "connect database=given select schema select stock select numbers select archive end"
is "NEGATIVE CONTROL the bare run: no row changed" "$(digest)" "$BEFORE"
is "the bare run: nothing was kept, because nothing was to be written" "$([ -e "$SB/backups" ] && echo there || echo none)" "none"

# ---- --apply ---------------------------------------------------------------------------
: > "$LOG"
OUT=$("${RUN[@]}" bash "$SCRIPT" --apply 2>&1); RC=$?
is "--apply: completes" "$RC" 0
has "--apply: says it is done" "$OUT" "DONE - 4 stock row(s) taken off sale. Nothing was restarted."
has "--apply: says a released number is held back while it ages, and who puts it back on sale" "$OUT" "A row marked released is held back while its number ages; the nightly job puts it back on sale once it has (apply-number-ageing.sh)."
is "--apply: a released number is released" "$(row s-rel-1)" "released - -"
is "--apply: the other released number is released" "$(row s-rel-2)" "released - -"
is "--apply: a number only in the archive is released" "$(row s-arch-1)" "released - -"
is "--apply: a number on an account now is sold, to the company that has it" "$(row s-live-1)" "sold $OTHER -"
is "NEGATIVE CONTROL --apply: a number no company has had is still on sale" "$(row s-new-1) / $(row s-new-2)" "free - - / free - -"
is "NEGATIVE CONTROL --apply: a number the nightly job put back on sale after it aged is still on sale - not taken off a second time" "$(row s-relisted-1)" "free - -"
is "NEGATIVE CONTROL --apply: an ordinary sold row is untouched" "$(row s-sold-1)" "sold $MINE -"
is "NEGATIVE CONTROL --apply: a held row is untouched" "$(row s-held-1)" "held - tok"
is "NEGATIVE CONTROL --apply: the sold rows with no number row are untouched" "$(row s-orphan-1) / $(row s-orphan-2)" "sold $OTHER - / sold $OTHER -"
is "--apply: one transaction, read again and locked inside it, four writes, then read again" "$(words)" "connect database=given select schema select stock select numbers select archive begin select stock for-update select numbers select archive update stock update stock update stock update stock commit select stock select numbers select archive select changed end"
is "--apply: two files were kept" "$(find "$SB/backups" -type f | wc -l | tr -d ' ')" "2"
BEFORE_FILE=$(find "$SB/backups" -name 'before-*.json'); BACK_FILE=$(find "$SB/backups" -name 'put-back-*.sql')
is "--apply: the files are the owner's alone" "$(stat -c '%a' "$BEFORE_FILE" "$BACK_FILE" | tr '\n' ' ')" "600 600 "
is "--apply: the kept file holds what each changed row said before" "$("$NODE" -e 'const k = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(k.rows.map((r) => [r.uuid, r.status, r.status_note, r.updated_at].join("|")).sort().join(" ; "))' "$BEFORE_FILE")" "s-arch-1|free||2026-09-11 10:57:44 ; s-live-1|free|it's back|2026-09-11 10:57:44 ; s-rel-1|free|released 2026-09-18: unused|2026-09-18 11:10:26 ; s-rel-2|free|released 2026-09-18: unused|2026-09-18 11:10:26"
is "--apply: the put-back file has one statement a changed row" "$(grep -c '^UPDATE did_inventory SET status = ' "$BACK_FILE")" "4"
has "--apply: a put-back statement names the row and the state it was left in" "$(cat "$BACK_FILE")" "WHERE uuid = 's-live-1' AND status = 'sold';"
has "--apply: the rows are read again and shown" "$OUT" "12125551627  released  company -  note: held back since"
AFTER=$(digest)

# ---- a second run: nothing left --------------------------------------------------------
: > "$LOG"
OUT=$("${RUN[@]}" bash "$SCRIPT" 2>&1); RC=$?
is "a second run, bare: completes" "$RC" 0
has "a second run, bare: finds nothing to do" "$OUT" "nothing to do - no stock row is on sale for a number a company has had."
has "a second run, bare: still reports the sold rows with no number row" "$OUT" "reported, never changed: 2"
OUT=$("${RUN[@]}" bash "$SCRIPT" --apply 2>&1); RC=$?
is "a second run, --apply: completes" "$RC" 0
has "a second run, --apply: finds nothing to do" "$OUT" "nothing to do - no stock row is on sale for a number a company has had."
is "a second run: no row changed" "$(digest)" "$AFTER"
is "a second run: no write and no transaction" "$(grep -c -E '^(update|begin|commit)' "$LOG")" "0"
is "a second run: no more files were kept" "$(find "$SB/backups" -type f | wc -l | tr -d ' ')" "2"

# ---- a stock in which nothing matches ----------------------------------------------------
fresh "enum('ordering','free','held','sold','released','failed')" clean
BEFORE=$(digest)
for arg in "" "--apply"; do
  # shellcheck disable=SC2086
  OUT=$("${RUN[@]}" bash "$SCRIPT" $arg 2>&1); RC=$?
  is "nothing matches (${arg:-bare}): completes" "$RC" 0
  has "nothing matches (${arg:-bare}): says so" "$OUT" "nothing to do - no stock row is on sale for a number a company has had."
  has "nothing matches (${arg:-bare}): says what is on sale and stays so" "$OUT" "free, for a number no company has had: 2"
done
is "nothing matches: no row changed" "$(digest)" "$BEFORE"
is "nothing matches: no write, no transaction" "$(grep -c -E '^(update|begin|commit)' "$LOG")" "0"
is "nothing matches: nothing was kept" "$([ -e "$SB/backups" ] && echo there || echo none)" "none"

# ---- a status column that cannot hold the word --------------------------------------------
fresh "enum('ordering','free','held','sold','failed')" matching
BEFORE=$(digest)
OUT=$("${RUN[@]}" bash "$SCRIPT" --apply 2>&1); RC=$?
is "a column that cannot hold released: refused" "$RC" 2
has "a column that cannot hold released: says why" "$OUT" "cannot hold \"released\". Nothing was changed."
is "NEGATIVE CONTROL a column that cannot hold released: nothing but the column was read" "$(words)" "connect database=given select schema end"
is "a column that cannot hold released: no row changed" "$(digest)" "$BEFORE"
fresh "" matching
OUT=$("${RUN[@]}" bash "$SCRIPT" --apply 2>&1); RC=$?
is "no status column at all: refused" "$RC" 2
has "no status column at all: says so" "$OUT" "has no status column that could be read. Nothing was changed."
fresh "varchar(16)" matching
OUT=$("${RUN[@]}" bash "$SCRIPT" 2>&1); RC=$?
is "a column that takes any text: goes on" "$RC" 0
has "a column that takes any text: would change the four rows" "$OUT" "would be taken off sale: 4"

# ---- something changes while it runs ---------------------------------------------------------
fresh "enum('ordering','free','held','sold','released','failed')" matching
BEFORE=$(digest)
OUT=$("${RUN[@]}" STANDIN_CHANGE_AT_LOCK=s-rel-2 bash "$SCRIPT" --apply 2>&1); RC=$?
is "a row is sold while the script runs: it stops" "$RC" 2
has "a row is sold while the script runs: says to run it again" "$OUT" "the stock or the number rows changed while this was running. Run it again. Nothing was changed."
is "NEGATIVE CONTROL a row is sold while the script runs: no write was made, and the transaction was rolled back" "$(grep -E '^(update|begin|commit|rollback)' "$LOG" | tr '\n' ' ')" "begin rollback "
is "a row is sold while the script runs: no row changed" "$(digest)" "$BEFORE"

fresh "enum('ordering','free','held','sold','released','failed')" matching
BEFORE=$(digest)
OUT=$("${RUN[@]}" STANDIN_UPDATE_MISSES=1 bash "$SCRIPT" --apply 2>&1); RC=$?
is "a write that changes no row: it stops" "$RC" 2
has "a write that changes no row: says which" "$OUT" "0 rows matched where exactly 1 was wanted"
is "NEGATIVE CONTROL a write that changes no row: rolled back, never committed" "$(grep -E '^(begin|commit|rollback)' "$LOG" | tr '\n' ' ')" "begin rollback "
is "a write that changes no row: no row changed" "$(digest)" "$BEFORE"

# ---- nowhere to keep what the rows say now ------------------------------------------------------
fresh "enum('ordering','free','held','sold','released','failed')" matching
BEFORE=$(digest)
: > "$SB/not-a-directory"
OUT=$("${RUN[@]}" BACKUP_DIR="$SB/not-a-directory/backups" bash "$SCRIPT" --apply 2>&1); RC=$?
is "nowhere to keep the before-state: it stops" "$RC" 2
has "nowhere to keep the before-state: says so" "$OUT" "could not be kept in"
is "NEGATIVE CONTROL nowhere to keep the before-state: no transaction was begun" "$(grep -c -E '^(update|begin|commit)' "$LOG")" "0"
is "nowhere to keep the before-state: no row changed" "$(digest)" "$BEFORE"

# ---- no default-api, no library -------------------------------------------------------------------
OUT=$(env -i PATH="$PATH" DEFAULT_API_DIR="$SB/nowhere" NODE_BIN="$NODE" bash "$SCRIPT" 2>&1); RC=$?
is "no default-api there: refused" "$RC" 2
has "no default-api there: says so" "$OUT" "was not found. Nothing was changed."

echo
echo "# tests $TESTS"
echo "# pass $PASS"
echo "# fail $FAIL"
[ "$FAIL" = 0 ]
