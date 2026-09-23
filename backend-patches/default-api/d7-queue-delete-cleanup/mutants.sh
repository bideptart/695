#!/usr/bin/env bash
# Does the D7 harness actually bite? Each mutant breaks ONE thing the test
# claims to prove; every one of them must make the harness EXIT NON-ZERO.
# A mutant that passes is a test that proves nothing.
#
#   usage: DEFAULT_API_REPO=<default-api worktree> mutants.sh
#
# It copies the repo's four files to a scratch tree, mutates the copy, and
# points the harness at that. The real worktree is never edited.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${DEFAULT_API_REPO:?set DEFAULT_API_REPO to the default-api worktree}"
WORK="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/src/helpers" "$WORK/src/services" "$WORK/src/controllers/CallQueue"
cp "$SRC/src/helpers/removalRouting.ts" "$SRC/src/helpers/queueRemoval.ts" "$SRC/src/helpers/routingSlots.ts" "$WORK/src/helpers/"
cp "$SRC/src/services/QueueReferenceCleanup.ts" "$WORK/src/services/"
cp "$SRC/src/controllers/CallQueue/CallQueueControllerNew.ts" "$WORK/src/controllers/CallQueue/"

pass=0; fail=0
run() { DEFAULT_API_REPO="$WORK" D7_BASE_REF=none node "$HERE/tests/d7-queue-delete-cleanup-test.cjs" >"$WORK/out.txt" 2>&1; echo $?; }
show() { tail -25 "$WORK/out.txt"; }
reset() {
  cp "$SRC/src/helpers/removalRouting.ts" "$SRC/src/helpers/queueRemoval.ts" "$SRC/src/helpers/routingSlots.ts" "$WORK/src/helpers/"
  cp "$SRC/src/services/QueueReferenceCleanup.ts" "$WORK/src/services/"
  cp "$SRC/src/controllers/CallQueue/CallQueueControllerNew.ts" "$WORK/src/controllers/CallQueue/"
}
mutant() { # <name> <expected-failing-case-substring>
  local rc; rc=$(run)
  if [ "$rc" -ne 0 ] && grep -q "FAIL.*$2" "$WORK/out.txt"; then
    echo "KILLED   $1  (exit $rc; the case that caught it names \"$2\")"; pass=$((pass+1))
  else
    echo "SURVIVED $1  (exit $rc) -- the harness does not actually test this"; fail=$((fail+1))
    grep -m3 "^  FAIL" "$WORK/out.txt" || true
  fi
  reset
}

echo "=== 0. unmutated: the harness must PASS ==="
rc=$(run)
if [ "$rc" -eq 0 ]; then echo "PASS     baseline (exit 0)"; pass=$((pass+1));
else echo "FAIL     baseline exits $rc -- mutants below prove nothing"; fail=$((fail+1)); tail -20 "$WORK/out.txt"; fi

echo
echo "=== the mutants ==="

# M1 -- stop splitting the tilde form, so a menu key that also asks for a skill
#       is no longer recognised as naming the queue.
python3 - "$WORK/src/helpers/routingSlots.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace("    return at < 0 ? text : text.slice(0, at).trim();", "    return text;")
open(p, "w").write(s)
PY
mutant "M1 the '~' skill form is no longer split" "tilde form"

# M2 -- stop excluding the queue being deleted from the sweep of other queues.
python3 - "$WORK/src/services/QueueReferenceCleanup.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace('.find({ company_uuid, _id: { $ne: queueId } })', '.find({ company_uuid })')
open(p, "w").write(s)
PY
mutant "M2 the queue being deleted is swept too" "not written to itself"

# M3 -- write each row as it is read, instead of reading everything first.
python3 - "$WORK/src/services/QueueReferenceCleanup.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace('''    for (const write of writes) {
        await write.run();
        write.note();
    }''', '''    for (const write of writes) {
        await write.run();
        write.note();
    }
    /* mutant: nothing changes here; the real mutation is below */''')
s = s.replace('''        writes.push({
            run: async () => {
                await db.query(
                    `
                        UPDATE did_numbers''', '''        await db.query(
                    `
                        UPDATE did_numbers''', 1)
s = s.replace('''                        SET forward_call_actions = :forward_call_actions
                        WHERE uuid = :uuid AND company_uuid = :company_uuid AND deleted_at IS NULL
                    `,
                    {
                        replacements: { uuid: row.uuid, company_uuid, forward_call_actions: payload },
                        type: QueryTypes.UPDATE,
                    },
                );
            },
            note: () => report.numbers.push({ uuid: String(row.uuid), cleared: result.cleared }),
        });''', '''                        SET forward_call_actions = :forward_call_actions
                        WHERE uuid = :uuid AND company_uuid = :company_uuid AND deleted_at IS NULL
                    `,
                    {
                        replacements: { uuid: row.uuid, company_uuid, forward_call_actions: payload },
                        type: QueryTypes.UPDATE,
                    },
                );
        report.numbers.push({ uuid: String(row.uuid), cleared: result.cleared });''', 1)
open(p, "w").write(s)
PY
mutant "M3 numbers are written as they are read, not after every read" "NOTHING was written by that run"

# M4 -- delete the queue first and clean up afterwards, the old order.
python3 - "$WORK/src/controllers/CallQueue/CallQueueControllerNew.ts" <<'PY'
import sys, re
p = sys.argv[1]; s = open(p).read()
cleanup_start = s.index("            const queueId = String(requestedData?.uuid")
cleanup_end = s.index("            const campaignApiResponse = await CampaignApiService.callCampaignApi(\n                \"queue/delete\",")
block = s[cleanup_start:cleanup_end]
rest = s[cleanup_end:]
call_end = rest.index("            );\n") + len("            );\n")
s = s[:cleanup_start] + rest[:call_end] + block + rest[call_end:]
open(p, "w").write(s)
PY
mutant "M4 the queue is deleted BEFORE the clean-up" "deleted LAST"

# M5 -- let the tenant schema through unchecked.
python3 - "$WORK/src/helpers/queueRemoval.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace('typeof name === "string" && /^[A-Za-z0-9_]{1,64}$/.test(name);',
              'typeof name === "string" && name.length > 0;')
open(p, "w").write(s)
PY
mutant "M5 a tenant schema name is no longer checked" "skipped, not injected"

# M6 -- clear the whole routing record instead of the one slot (the C7 defect,
#       reintroduced on this trigger).
python3 - "$WORK/src/helpers/removalRouting.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace('''            emptyDestinationSlot(bh);
            cleared.push("call_handling.business_hours");''',
'''            delete actions.media;
            emptyDestinationSlot(bh);
            cleared.push("call_handling.business_hours");''')
open(p, "w").write(s)
PY
mutant "M6 the welcome greeting is thrown away with the slot" "welcome greeting survives"

echo
echo "-----------------------------------------"
echo "killed $pass  survived $fail"
[ "$fail" -eq 0 ] || exit 1
