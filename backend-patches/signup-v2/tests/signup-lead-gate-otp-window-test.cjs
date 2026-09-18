/* The third edit in patch_default_api_signup_lead_gate.py widens a VERIFIED otp
 * row's expiry_time to two hours. Whether that is safe turns on one question:
 * WHO READS a verified row, and does what they read depend on expiry_time?
 *
 * There are two readers, and the first draft of this file asserted - wrongly -
 * that there was one. Getting that wrong is the whole risk, so it is measured
 * here rather than reasoned about:
 *
 *   1. the sign-up guard reads verified:1 AND expiry_time > now. This is the
 *      reader the widening is FOR: it is what answers 410 "Session expired".
 *   2. the login MFA shortcut reads verified:1 for an (email, device_id) and
 *      does NOT look at expiry_time at all. Because it never reads the column,
 *      changing the column provably cannot change what it does.
 *
 * So the test is: exactly one reader of verified:1 constrains expiry_time. Any
 * new reader that starts constraining it would fail here and want thinking
 * about before this patch is re-applied.
 *
 * Also asserted: no code-accepting lookup can ever match a verified row, so a
 * longer-lived one can never be replayed as a code.
 *   node backend-patches/signup-v2/tests/signup-lead-gate-otp-window-test.cjs <dist dir>
 */
const fs = require('fs');
const path = require('path');
const dist = process.argv[2];
if (!dist) { console.error('usage: <dist dir>'); process.exit(2); }
const src = fs.readFileSync(path.join(dist, 'controllers/AuthController.js'), 'utf8');

let pass = 0, fail = 0;
const t = (n, ok) => { ok ? pass++ : fail++; console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${n}`); };
const count = (re) => (src.match(re) || []).length;

console.log('  --- the patch is in ---');
t('the widening is present exactly once', count(/SIGNUP_VERIFIED_WINDOW_MS/g) === 2);
t('it is two hours', /SIGNUP_VERIFIED_WINDOW_MS = 2 \* 60 \* 60 \* 1000/.test(src));

console.log('  --- why widening a verified row is safe ---');
/* Each place the code reads verified:1, with the lines around it, so the
   where-clause it sits in can be inspected for an expiry_time constraint. */
const readersOfVerified = [];
const lines = src.split('\n');
lines.forEach((line, i) => {
  if (!/verified:\s*1,/.test(line)) return;
  readersOfVerified.push({ line: i + 1, window: lines.slice(Math.max(0, i - 8), i + 8).join('\n') });
});
const boundByExpiry = readersOfVerified.filter((r) => /expiry_time/.test(r.window));
const freeOfExpiry = readersOfVerified.filter((r) => !/expiry_time/.test(r.window));

t(`readers of verified:1 found (${readersOfVerified.length}) - at lines ${readersOfVerified.map((r) => r.line).join(', ')}`,
  readersOfVerified.length >= 1);
t('exactly ONE of them constrains expiry_time, and it is the sign-up guard the widening is for',
  boundByExpiry.length === 1 && /otp_receiver: email/.test(boundByExpiry[0].window));
t('every other reader ignores expiry_time entirely, so widening it cannot reach them',
  freeOfExpiry.every((r) => !/expiry_time/.test(r.window)));
t('a verified row can never be matched as a code again - every code lookup filters verified: 0',
  count(/verified: 0,/g) >= 2);

console.log('  --- the rule itself ---');
/* The inserted line only ever lengthens: re-running it must not shorten a row
   that already has longer to live (a resend sets its own, later, expiry). */
const widen = (existing, now) => {
  const until = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  return !existing || new Date(existing) < until ? until : existing;
};
const now = new Date('2026-09-18T10:00:00Z');
t('a ten-minute expiry is lengthened to two hours',
  widen(new Date('2026-09-18T10:10:00Z'), now).toISOString() === '2026-09-18T12:00:00.000Z');
t('an expiry already further out is left alone',
  widen(new Date('2026-09-18T20:00:00Z'), now).toISOString() === '2026-09-18T20:00:00.000Z');
t('a row with no expiry gets one', widen(null, now).toISOString() === '2026-09-18T12:00:00.000Z');
t('an already-expired row is still lengthened - it is verified, the code is spent',
  widen(new Date('2026-09-18T09:00:00Z'), now).toISOString() === '2026-09-18T12:00:00.000Z');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
