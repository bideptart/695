/* Whether somebody who is signed in is held at the payment step
 * (src/lib/payment-gate.ts).
 *
 * The browser keeps a flag when a sign-in or a sign-up finds the account
 * unpaid, and nothing but the payment ever removed it. After a sign-up
 * abandoned at the payment step, the next person to sign in on that browser -
 * with a paid account - was sent to that payment step with no way out.
 *
 * Both directions matter and both are checked: a paid account is not held by
 * a stale flag, and NOTHING lets an unpaid sign-up through.
 *
 * Run by the core gate against a fresh bundle, from the repository root.
 */
const fs = require('node:fs');
const path = require('node:path');
const { paymentGate, serverSaysPaid, serverSaysUnpaid } = require('./payment-gate.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const paid = { uuid: 'u', company_info: { payment_verified: true, payment_status: 1 } };
const paidAsNumber = { uuid: 'u', company_info: { payment_verified: 1 } };
const unpaid = { uuid: 'u', company_info: { payment_verified: false, payment_status: 0 } };
const unpaidAsNumber = { uuid: 'u', company_info: { payment_verified: 0, payment_status: '0' } };
const silent = { uuid: 'u', company_info: { name: 'Test company' } };

/* ---- a paid account is not held by somebody else's flag ----------------------- */
is('paid, with a stale flag in the browser: let through, and the flag is to go', paymentGate({ flag: true, user: paid }), { finishPayment: false, staleFlag: true });
is('the same when the server says 1', paymentGate({ flag: true, user: paidAsNumber }), { finishPayment: false, staleFlag: true });
is('paid, no flag: let through, nothing to remove', paymentGate({ flag: false, user: paid }), { finishPayment: false, staleFlag: false });

/* ---- an unpaid sign-up is not let through -------------------------------------- */
is('unpaid, with the flag: held', paymentGate({ flag: true, user: unpaid }), { finishPayment: true, staleFlag: false });
is('unpaid, with no flag at all: still held - the server said so', paymentGate({ flag: false, user: unpaid }), { finishPayment: true, staleFlag: false });
is('the same in the other spelling the server uses', [paymentGate({ flag: true, user: unpaidAsNumber }), paymentGate({ flag: false, user: unpaidAsNumber })], [{ finishPayment: true, staleFlag: false }, { finishPayment: true, staleFlag: false }]);

/* The gate opens on the server's explicit word and on nothing else. */
is('the server does not say: the flag stands', paymentGate({ flag: true, user: silent }), { finishPayment: true, staleFlag: false });
is('the person has not loaded yet: the flag stands', [paymentGate({ flag: true, user: undefined }), paymentGate({ flag: true, user: null }), paymentGate({ flag: true, user: {} })], [{ finishPayment: true, staleFlag: false }, { finishPayment: true, staleFlag: false }, { finishPayment: true, staleFlag: false }]);
for (const almost of ['true', 'Y', 'yes', '1', 2, {}, [], 'paid']) {
  is(`${JSON.stringify(almost)} is not the server saying paid`, [serverSaysPaid({ company_info: { payment_verified: almost } }), paymentGate({ flag: true, user: { company_info: { payment_verified: almost } } }).finishPayment], [false, true]);
}
is('a paid word on the person, not the company, does not open it', paymentGate({ flag: true, user: { payment_verified: true, company_info: {} } }), { finishPayment: true, staleFlag: false });
is('no flag and nothing said: nobody is held', paymentGate({ flag: false, user: silent }), { finishPayment: false, staleFlag: false });
is('a flag that is not exactly set is no flag', paymentGate({ flag: 'true', user: silent }).finishPayment, false);

/* The unpaid rule is the one the guard has always applied. */
is('unpaid needs both halves, as before', [serverSaysUnpaid(unpaid), serverSaysUnpaid({ company_info: { payment_verified: false } }), serverSaysUnpaid({ payment_verified: 0, company_info: { payment_status: 0 } }), serverSaysUnpaid(paid)], [true, false, true, false]);
is('contradictory answers hold the person: unpaid on the person and status 0 beats nothing', paymentGate({ flag: false, user: { payment_verified: false, company_info: { payment_status: 0 } } }).finishPayment, true);

/* ---- where it is used ---------------------------------------------------------- */
{
  const read = (...parts) => fs.readFileSync(path.join(process.cwd(), 'src', ...parts), 'utf8').replace(/\r\n/g, '\n');
  const guard = read('auth', 'auth-provider.tsx');
  is('the guard asks the rule, and removes a flag the server contradicts',
    [/const gate = paymentGate\(\{ flag: paymentFlag, user \}\);/.test(guard), /if \(gate\.finishPayment\) \{\s*return <Navigate to="\/get-started\?step=payment"/.test(guard), /if \(!gate\.staleFlag\) return;[\s\S]{0,120}localStorage\.removeItem\(PAYMENT_REQUIRED_FLAG_KEY\)/.test(guard)],
    [true, true, true]);
  const login = read('pages', 'login', 'index.tsx');
  const finish = login.slice(login.indexOf('const finishSignIn = (data: any) => {'), login.indexOf('const { mutate: mutateSendOtp'));
  const unpaidBranch = finish.slice(finish.indexOf('if (!paymentVerified) {'), finish.indexOf('} else if (paymentVerified && !freeDID) {'));
  const paidBranches = finish.slice(finish.indexOf('} else if (paymentVerified && !freeDID) {'));
  is('a paid sign-in removes the flag, in both of its branches', (paidBranches.match(/clearStalePaymentFlag\(\);/g) || []).length, 2);
  is('an unpaid sign-in sets it and never removes it', [/localStorage\.setItem\(PAYMENT_REQUIRED_FLAG_KEY, 'true'\)/.test(unpaidBranch), /clearStalePaymentFlag|removeItem\(PAYMENT_REQUIRED_FLAG_KEY/.test(unpaidBranch)], [true, false]);
}

console.log(`payment-gate: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
