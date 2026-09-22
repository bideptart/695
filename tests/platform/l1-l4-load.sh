#!/usr/bin/env bash
# L1 - reporting fan-out across 83 tenant databases.
# L4 - the invoice run for every company at once, twice, with no duplicates.
#
# L1 is the one the pack calls "the single most likely way to take the phone
# system down", because the old tenantDb() opened a new connection pool on
# every call. The repo's own benchmark asserts its ceiling from inside the
# process. This script ALSO samples Threads_connected on the server itself,
# from a separate connection, because a process counting its own connections
# is not evidence about the server.
#
# HOST: 134.119.214.215, throwaway MySQL container. Never 104.194.8.181, and
# no call is set up anywhere: the effect on live call setup time is NOT
# measured here and cannot be from this machine.
#
# Run: bash tests/platform/l1-l4-load.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
require_container
pa10_api_env

banner "L1+L4" "reporting fan-out, and the month-end invoice run twice over"

SAMPLES="${PA10_EVIDENCE}/l1-threads-connected.txt"
: > "$SAMPLES"

start_sampler() {
  (
    while :; do
      docker exec "$PA10_CONTAINER" mysql -uroot -p"$DB_PASSWORD" -N -B \
        -e "SHOW STATUS LIKE 'Threads_connected'" 2>/dev/null | awk '{print $2}' >> "$SAMPLES"
      sleep 0.25
    done
  ) &
  SAMPLER_PID=$!
}
stop_sampler() { kill "$SAMPLER_PID" 2>/dev/null; wait "$SAMPLER_PID" 2>/dev/null; }

echo "--- Idle baseline, before anything runs ------------------------"
start_sampler; sleep 3; stop_sampler
IDLE_MAX="$(sort -n "$SAMPLES" | tail -1)"
echo "    Threads_connected at rest: max ${IDLE_MAX:-?} over $(wc -l < "$SAMPLES") samples"
echo "    [host: ${PA10_DB}]"

echo
echo "--- L1: the repo's fan-out benchmark, with an outside sampler ---"
echo "    ${PLATFORM_API}/tests/integration/pa8-l1-load.test.ts"
: > "$SAMPLES"
start_sampler
START="$(date +%s.%N)"
OUT="$(cd "$PLATFORM_API" && PA_TEST_DB_PORT="$PA10_DB_PORT" \
        npx tsx --test --test-concurrency=1 tests/integration/pa8-l1-load.test.ts 2>&1)"
RC=$?
END="$(date +%s.%N)"
stop_sampler
P="$(printf '%s' "$OUT" | awk '/^# pass /{print $3}' | tail -1)"
F="$(printf '%s' "$OUT" | awk '/^# fail /{print $3}' | tail -1)"
PEAK="$(sort -n "$SAMPLES" | tail -1)"
N="$(wc -l < "$SAMPLES")"

# THE LABEL. pa8-l1-load.test.ts APPENDS its measurement to the tracked file
# BENCHMARKS-PA8.md and hardcodes "container pa-test-int on 127.0.0.1:33620"
# into every block, whatever container it actually ran against. The pack's own
# rule is to name the host every piece of evidence came from, and five tracker
# rows were once thrown away for naming the wrong machine. So: take the block
# it just appended, correct the label to the container this run really used,
# keep it as THIS lane's evidence, and put the lane repo's file back.
BENCH="${PLATFORM_API}/BENCHMARKS-PA8.md"
MINE="${PA10_EVIDENCE}/l1-benchmark-correctly-labelled.md"
if ! git -C "$PLATFORM_API" diff --quiet -- BENCHMARKS-PA8.md 2>/dev/null; then
  git -C "$PLATFORM_API" diff -- BENCHMARKS-PA8.md \
    | sed -n 's/^+//p' | grep -v '^++' \
    | sed "s#container pa-test-int on 127\.0\.0\.1:33620#container ${PA10_CONTAINER} on 127.0.0.1:${PA10_DB_PORT}#g" \
    > "$MINE"
  # Restore ONLY if every appended block is one this run produced. Another lane
  # is editing that repository's working tree right now, and discarding their
  # append to tidy up mine would be worse than leaving the file dirty.
  OTHERS="$(git -C "$PLATFORM_API" diff -- BENCHMARKS-PA8.md \
    | grep -c '^+Measured on' || true)"
  MINE_N="$(grep -c '^Measured on' "$MINE" || true)"
  if [ "${OTHERS:-0}" -eq "${MINE_N:-0}" ]; then
    git -C "$PLATFORM_API" checkout -- BENCHMARKS-PA8.md
  else
    amber "    NOT restoring BENCHMARKS-PA8.md: it holds ${OTHERS} appended"
    amber "    blocks and only ${MINE_N} are this run's. Another lane is"
    amber "    editing that tree; theirs is not mine to discard."
  fi
  echo "    The benchmark's own evidence block said 'pa-test-int on 33620'."
  echo "    It ran against ${PA10_CONTAINER} on 127.0.0.1:${PA10_DB_PORT}."
  echo "    Corrected copy: ${MINE}"
  echo "    ${PLATFORM_API}/BENCHMARKS-PA8.md restored - this lane edits no"
  echo "    lane repository, and a benchmark should not append to a tracked file."
  LABEL_OK="$(grep -c "${PA10_CONTAINER}" "$MINE" 2>/dev/null || echo 0)"
  check "this lane's L1 evidence names the container it really ran against" \
        "$([ "${LABEL_OK:-0}" -ge 1 ] && echo yes || echo no)" "yes"
  check "the lane repository is left unmodified" \
        "$(git -C "$PLATFORM_API" status --porcelain -- BENCHMARKS-PA8.md | wc -l)" "0"
fi

check "the L1 benchmark's own assertions pass (${P:-0} of them)" "${F:-1}" "0"
[ "${F:-1}" != "0" ] && printf '%s\n' "$OUT" | grep -A10 '^ *not ok' | head -40
printf '    elapsed: %.1f s\n' "$(echo "$END - $START" | bc)"
echo "    Threads_connected measured ON THE SERVER during the run:"
echo "      peak ${PEAK:-?}   idle baseline ${IDLE_MAX:-?}   samples ${N}"
echo "      [host: ${PA10_DB}]"

CEILING="${PA10_L1_CEILING:-20}"
if [ "${PEAK:-999}" -le "$CEILING" ]; then
  check "server-side connections stayed under the stated ceiling of ${CEILING}" "${PEAK}" "${PEAK}"
else
  check "server-side connections stayed under the stated ceiling of ${CEILING}" "${PEAK}" "<= ${CEILING}"
fi

echo
echo "    CONTROL: the sampler was not asleep. It must have seen the run."
if [ "${PEAK:-0}" -gt "${IDLE_MAX:-0}" ]; then
  check "the sampler saw connections rise above the idle baseline" "yes (${IDLE_MAX} -> ${PEAK})" "yes (${IDLE_MAX} -> ${PEAK})"
else
  check "the sampler saw connections rise above the idle baseline" "no rise seen" "a rise"
  echo "      A peak equal to idle means the sampler may have measured nothing."
fi

echo
echo "--- L4: the invoice run for every company, timed, then repeated -"
echo "    Seeding synthetic companies with a month of ledger rows."
SEEDOUT="$(cd /home/ucaas/wt-platform-account && node tests/platform/seed-l4.mjs 2>&1)"
echo "$SEEDOUT" | sed 's/^/      /'
MONTH="$(printf '%s' "$SEEDOUT" | awk -F'month=' '/month=/{print $2}' | awk '{print $1}')"
MONTH="${MONTH:-2026-08}"

run_invoices() { # run_invoices <label>
  local label="$1"
  local t0 t1
  t0="$(date +%s.%N)"
  ( cd "$PLATFORM_API" && npx tsx src/cli/tick.ts invoice-run --month "$MONTH" ) \
    > "${PA10_EVIDENCE}/l4-${label}.log" 2>&1
  local rc=$?
  t1="$(date +%s.%N)"
  printf '    %-8s rc=%s  %.1f s\n' "$label" "$rc" "$(echo "$t1 - $t0" | bc)"
  tail -3 "${PA10_EVIDENCE}/l4-${label}.log" | sed 's/^/        /'
}

echo "    month: ${MONTH}"
# Counted BEFORE the run. The first version of this script counted invoices
# for the month afterwards and found 2 - which were the two the seed had
# already put there. The run had in fact built nothing and failed 102 times
# out of 102, and the "control" passed anyway. Count the delta, and count the
# run's own rows, not the table's.
BEFORE="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.invoice WHERE period_start = '${MONTH}-01'")"
echo "    invoices for that month BEFORE any run: ${BEFORE:-?}"

run_invoices "first"
AFTER1="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.invoice WHERE period_start = '${MONTH}-01'")"
BUILT1="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.invoice_run_company WHERE state='built'")"
FAILED1="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.invoice_run_company WHERE state='failed'")"
echo "    invoices after the first run:  ${AFTER1:-?}   built=${BUILT1:-?} failed=${FAILED1:-?}"
if [ "${FAILED1:-0}" -gt 0 ]; then
  amber "    the run reported failures. The reasons, grouped:"
  pa10_sql "SELECT COUNT(*) AS n, LEFT(error,90) AS reason
              FROM ${DB_CONTROL_NAME}.invoice_run_company
             WHERE state='failed' GROUP BY reason" | sed 's/^/        /'
fi
check "no company failed to be invoiced" "${FAILED1:-x}" "0"

run_invoices "second"
AFTER2="$(pa10_sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.invoice WHERE period_start = '${MONTH}-01'")"
echo "    invoices after the second run: ${AFTER2:-?}"

check "a repeat run produced no extra invoices" "${AFTER2:-x}" "${AFTER1:-y}"

DUPES="$(pa10_sql "SELECT COUNT(*) FROM (
    SELECT company_uuid, period_start, COUNT(*) c
      FROM ${DB_CONTROL_NAME}.invoice
     WHERE period_start = '${MONTH}-01'
     GROUP BY company_uuid, period_start HAVING c > 1) d")"
check "no company has two invoices for the same month" "${DUPES:-x}" "0"
if [ "${DUPES:-0}" -gt 0 ]; then
  amber "    Which company, and what it now holds:"
  pa10_sql "SELECT i.company_uuid, i.invoice_number, i.status, i.total_micros
              FROM ${DB_CONTROL_NAME}.invoice i
              JOIN (SELECT company_uuid FROM ${DB_CONTROL_NAME}.invoice
                     WHERE period_start='${MONTH}-01'
                     GROUP BY company_uuid HAVING COUNT(*)>1) d
                ON d.company_uuid = i.company_uuid
             WHERE i.period_start='${MONTH}-01' ORDER BY i.company_uuid, i.id" | sed 's/^/        /'
  amber "    READ THIS CAREFULLY. The repeat of the SAME run is clean: the"
  amber "    second execution added nothing, which is the pack's L4 condition"
  amber "    as written. What is not clean is a company that already had an"
  amber "    ISSUED invoice for this exact period from another path - the run"
  amber "    built it a second, draft invoice for the same amount rather than"
  amber "    skipping it. Nothing in createOrResumeRun or the per-company step"
  amber "    looks at the invoice table for that period before building."
  amber "    Recorded as PA10-F2."
fi

echo
echo "    CONTROL: the run built something. Two zeros would satisfy both"
echo "    checks above and mean nothing at all."
DELTA=$(( ${AFTER1:-0} - ${BEFORE:-0} ))
echo "    invoices the first run added: ${DELTA}   (before ${BEFORE}, after ${AFTER1})"
if [ "$DELTA" -ge 1 ]; then
  check "the first run actually created invoices" "${DELTA} new" "${DELTA} new"
else
  check "the first run actually created invoices" "0 new" "at least 1 new"
fi

echo
echo "--- What L1 and L4 do NOT say ----------------------------------"
echo "  215 is a much larger machine than 181, the data is synthetic, and no"
echo "  call was being set up during either run. L1's pass condition has two"
echo "  halves - a connection ceiling AND no effect on call setup time. Only"
echo "  the first half is measurable from here."

verdict "L1+L4"
