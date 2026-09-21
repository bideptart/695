/* Every patcher under backend-patches/ must be a dry run when it is called
 * with no flags. Audit defect D-1, 21 Sep 2026: six of them wrote by default,
 * and on 181 a bare `python3 patch_site_tenant_scope.py` would have rewritten
 * the live default-api bundle, because its default target is the live path.
 *
 * This reads source only. It never executes a patcher, and never touches a
 * host. The control is a known-bad fixture written to a temp directory: if the
 * detector cannot see writing-by-default in a file built to have it, a zero
 * from the real sweep proves nothing.
 */

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const AREA = path.join(ROOT, 'backend-patches');

let pass = 0;
const failures = [];
const check = (name, fn) => {
  try {
    fn();
    pass += 1;
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
};

function walk(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

const isPatcher = (file) => {
  const base = path.basename(file);
  return (/^patch_.*\.py$/.test(base) || /^patch-.*\.cjs$/.test(base)
    || /^apply.*\.sh$/.test(base));
};

/* Writing is the default when the flag that suppresses writing is the one the
 * caller has to type. Safe: the flag that ENABLES writing is the one typed.
 *
 * Deliberately narrow. It reads the gate expression, not the whole file, so a
 * patcher that merely mentions --check in its help text is not accused. */
const SUPPRESS_FLAG_GATE = [
  // python: check_only = "--check" in argv    <- suppress-flag decides
  /(?:check_only|dry_run|dryRun|DRY_RUN)\s*=\s*(?:"--check"|'--check')\s+in\s+/,
  // python argparse: --check as the opt-in to safety
  /add_argument\(\s*["']--check["'][^)]*store_true/,
  // shell: MODE defaults to apply
  /MODE=\$\{1:-apply\}/,
  // node: const check = process.argv.includes('--check')  used as the gate
  /(?:checkOnly|dryRun)\s*=\s*process\.argv\.includes\(\s*['"]--check['"]\s*\)/,
];

/* A patcher may accept --check as a courtesy alias while --apply is the real
 * gate. patch_integration_health.py does exactly that (`writing = args.apply
 * and not args.check`), and it is safe. So an --apply gate acquits. */
const APPLY_GATE = [
  /["']--apply["']\s+not\s+in\s+(?:sys\.argv|argv)/,
  /add_argument\(\s*["']--apply["'][^)]*store_true/,
  /(?:args|opts)\.apply\b/,
  /includes\(\s*['"]--apply['"]\s*\)/,
  /\[\[\s*"?\$\{?MODE\}?"?\s*==\s*"?--apply/,
];

const readsAsWriteByDefault = (text) =>
  SUPPRESS_FLAG_GATE.some((p) => p.test(text))
  && !APPLY_GATE.some((p) => p.test(text));

/* ---------------------------------------------- the control, run FIRST */

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'patcher-gate-control-'));
const badPy = path.join(scratch, 'patch_known_bad.py');
fs.writeFileSync(badPy, [
  '#!/usr/bin/env python3',
  '"""A deliberately unsafe patcher. It exists only so this test can prove',
  'its own detector works. It is never executed and never shipped."""',
  'import sys',
  'def main():',
  '    args = [a for a in sys.argv[1:] if not a.startswith("--")]',
  '    check_only = "--check" in sys.argv',
  '    if check_only:',
  '        return 0',
  '    return 1',
  '',
].join('\n'));

const badSh = path.join(scratch, 'apply-known-bad.sh');
fs.writeFileSync(badSh, '#!/usr/bin/env bash\nMODE=${1:-apply}\necho "$MODE"\n');

check('CONTROL: the detector sees a python patcher that writes by default', () => {
  assert.ok(readsAsWriteByDefault(fs.readFileSync(badPy, 'utf8')),
    'known-bad python fixture was NOT flagged — the detector is blind, so a '
    + 'clean sweep below would prove nothing');
});

check('CONTROL: the detector sees a wrapper that defaults to apply', () => {
  assert.ok(readsAsWriteByDefault(fs.readFileSync(badSh, 'utf8')),
    'known-bad shell fixture was NOT flagged');
});

check('NEGATIVE CONTROL: a safe patcher shape is not flagged', () => {
  const good = [
    'import sys',
    'def main():',
    '    args = [a for a in sys.argv[1:] if not a.startswith("--")]',
    '    check_only = "--apply" not in sys.argv',
    '    if check_only:',
    '        return 0',
    '',
  ].join('\n');
  assert.ok(!readsAsWriteByDefault(good),
    'the safe shape was flagged — the detector is too broad and would block '
    + 'a correct patcher');
});

fs.rmSync(scratch, { recursive: true, force: true });

/* --------------------------------------------------------- the real sweep */

const patchers = fs.existsSync(AREA) ? walk(AREA).filter(isPatcher).sort() : [];

check('there are patchers to check at all', () => {
  assert.ok(patchers.length >= 20,
    `found only ${patchers.length} patchers under backend-patches/ — the `
    + 'sweep is looking in the wrong place');
});

const offenders = [];
for (const file of patchers) {
  const text = fs.readFileSync(file, 'utf8');
  if (readsAsWriteByDefault(text)) offenders.push(path.relative(ROOT, file));
}

/* A ratchet, not a cliff. These 45 were already on origin/main when D-1 was
 * filed on 21 Sep 2026 and belong to build/ci-and-browser-tests-20260921 —
 * one builder per file, so this lane does not edit them. The list may only
 * shrink. Any offender NOT on it fails the gate, which is what stops the
 * defect coming back through a new patch. */
const INHERITED_FROM_MAIN = new Set([
  'backend-patches/default-api/patch_auto_recharge_hardening.py',
  'backend-patches/default-api/patch_did_bind_trunk_v3.py',
  'backend-patches/default-api/patch_did_error_unmask.py',
  'backend-patches/default-api/patch_did_label_update_route.py',
  'backend-patches/default-api/patch_did_order_by_reservation.py',
  'backend-patches/default-api/patch_did_order_id_compat.py',
  'backend-patches/default-api/patch_did_order_return_contract.py',
  'backend-patches/default-api/patch_did_renewal_never_deletes_included.py',
  'backend-patches/default-api/patch_did_reserved_fallback.py',
  'backend-patches/default-api/patch_forwarding_action_tenant_scope.py',
  'backend-patches/default-api/patch_identity_company_scope.py',
  'backend-patches/default-api/patch_number_one_owner.py',
  'backend-patches/default-api/patch_outside_number_rows.py',
  'backend-patches/default-api/patch_plan_activate_limit.py',
  'backend-patches/default-api/patch_swagger_production_gate.py',
  'backend-patches/esl-manager/patch_held_calls.py',
  'backend-patches/esl-manager/patch_monitor_and_live_snapshot.py',
  'backend-patches/esl-manager/patch_park_lots.py',
  'backend-patches/ivr-digits/patch_digits_dialed.py',
  'backend-patches/ivr-menu-ai/patch_ai_menu_key.py',
  'backend-patches/plan-status-default/patch_plan_status_default.py',
  'backend-patches/queue-agent-service/patch_wrapup_modes.py',
  'backend-patches/socket-api/patch_held_calls.py',
  'backend-patches/socket-api/patch_monitor_and_live_snapshot.py',
  'backend-patches/socket-api/patch_park_lots.py',
  'backend-patches/switch/patch_after_ring_targets.py',
  'backend-patches/switch/patch_after_ring_toll_fraud.py',
  'backend-patches/switch/patch_call_waiting.py',
  'backend-patches/switch/patch_coaching_recording.py',
  'backend-patches/switch/patch_external_transfer_guard.py',
  'backend-patches/switch/patch_geographic_routing.py',
  'backend-patches/switch/patch_holiday_hours.py',
  'backend-patches/switch/patch_international_transfer_guard.py',
  'backend-patches/switch/patch_lua_agent_leg_timeout.py',
  'backend-patches/switch/patch_main_number_caller_id.py',
  'backend-patches/switch/patch_menu_key_outside_number_guard.py',
  'backend-patches/switch/patch_queue_member_ring.py',
  'backend-patches/switch/patch_router_concurrency.py',
  'backend-patches/switch/patch_site_hours.py',
  'backend-patches/switch/patch_split_hours.py',
  'backend-patches/switch/patch_transfer_to_voicemail.py',
  'backend-patches/switch/patch_user_call_blocking.py',
  'backend-patches/switch/patch_vm_transfer_hardening.py',
]);

const fresh = offenders.filter((rel) => !INHERITED_FROM_MAIN.has(rel));
const remaining = offenders.filter((rel) => INHERITED_FROM_MAIN.has(rel));

check('no NEW patcher writes by default', () => {
  assert.deepStrictEqual(fresh, [],
    'these write unless a suppress-flag is typed, and they are not on the '
    + 'inherited backlog. Writing must need an explicit --apply:\n    '
    + fresh.join('\n    '));
});

console.log(`  inherited backlog still open: ${remaining.length} of `
  + `${INHERITED_FROM_MAIN.size} (owned by build/ci-and-browser-tests-20260921)`);

/* The six from D-1 by name, so a regression names itself rather than arriving
 * as an anonymous count. */
const D1 = [
  'backend-patches/default-api/patch_site_tenant_scope.py',
  'backend-patches/default-api/patch_site_admin_role.py',
  'backend-patches/default-api/patch_company_settings_read_guard.py',
  'backend-patches/default-api/patch_tenant_scope_did_and_card.py',
  'backend-patches/tenant-api/patch_tenant_bind_loopback.py',
  'backend-patches/tenant-api/patch_tenant_internal_auth.py',
];

for (const rel of D1) {
  check(`D-1: ${rel} needs --apply to write`, () => {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `${rel} is missing`);
    const text = fs.readFileSync(full, 'utf8');
    assert.ok(/"--apply" not in (?:sys\.argv|argv)/.test(text),
      'the write gate does not read --apply');
    assert.ok(!readsAsWriteByDefault(text), 'still writes by default');
  });
}

console.log(`patchers-default-dry-run: ${pass} passed, ${failures.length} failed `
  + `(${patchers.length} patchers swept)`);
if (failures.length) {
  for (const line of failures) console.error(`  FAIL ${line}`);
  process.exit(1);
}
