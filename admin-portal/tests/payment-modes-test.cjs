/* Stripe test / live per company, as the back office reads and checks it
 * (src/components/PaymentModes/paymentModes.ts).
 *
 * Pinned: a key of the wrong mode, two accounts, a web address, or a missing
 * value is refused before it is sent, with the reason; a save sends only what
 * was typed; the guard asks for the mode typed, a reason and (for live) the
 * password; the answers are read without making anything up.
 */
const P = require('./bundle-source.cjs')('src/components/PaymentModes/paymentModes.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const saved = (over = {}) => Object.assign({ mode: 'live', complete: false, accountName: '', accountId: '', publishKey: { set: false, last4: '' }, secretKey: { set: false, last4: '', kind: '' }, webhookSecret: { set: false, last4: '' }, savedAt: null, savedBy: null, fromActive: false }, over);
const form = (over = {}) => Object.assign({ account_name: '', publish_key: '', secret_key: '', webhook_secret: '' }, over);

console.log('  --- what a key may be ---');
t('a live key in the test set is called that', /live key/.test(P.fieldProblem('test', 'secret_key', 'sk_live_51GQYprGlzkjp8EJSabc')));
t('a web address as the signing secret is called that', /web address/.test(P.fieldProblem('live', 'webhook_secret', 'https://695api.example.test/api/payment/webhook/payment-status')));
t('a restricted key is a secret key', P.fieldProblem('live', 'secret_key', 'rk_live_51GQYprGlzkjp8EJSabc') === '');
t('empty is not a problem by itself', P.fieldProblem('live', 'publish_key', '') === '');

console.log('  --- what a save sends ---');
let plan = P.planKeys('live', form({ publish_key: 'pk_live_51BBBBBBBBBBBBBBBx', secret_key: 'sk_live_51CCCCCCCCCCCCCCCx', webhook_secret: 'whsec_x' }), saved());
t('two accounts: refused before sending', plan.body === null && /different Stripe accounts/.test(plan.problems.secret_key));
plan = P.planKeys('live', form({ publish_key: 'pk_live_51BBBBBBBBBBBBBBBx' }), saved());
t('nothing saved and only one key typed: the rest are asked for', plan.body === null && /secret key/.test(plan.why));
plan = P.planKeys('live', form({ webhook_secret: 'whsec_new' }), saved({ publishKey: { set: true, last4: '1111' }, secretKey: { set: true, last4: '2222', kind: 'secret' }, webhookSecret: { set: true, last4: '3333' } }));
t('only the signing secret changed: only it is sent', plan.body && Object.keys(plan.body).join() === 'webhook_secret');
plan = P.planKeys('test', form(), saved({ mode: 'test', publishKey: { set: true, last4: 'a' }, secretKey: { set: true, last4: 'b', kind: 'secret' }, webhookSecret: { set: true, last4: 'c' } }));
t('nothing typed: nothing to send, and it says so', plan.body === null && /Nothing has changed/.test(plan.why));

console.log('  --- the guard ---');
t('the mode must be typed', /Type LIVE/.test(P.guardWhy('live', { confirm: 'yes', reason: 'a long enough reason', password: 'x', needPassword: true })));
t('a reason of 10 characters', /at least 10/.test(P.guardWhy('live', { confirm: 'live', reason: 'short', password: 'x', needPassword: true })));
t('the password, for live', /password/.test(P.guardWhy('live', { confirm: 'LIVE', reason: 'a long enough reason', password: '', needPassword: true })));
t('no password asked for test', P.guardWhy('test', { confirm: 'TEST', reason: 'a long enough reason', password: '', needPassword: false }) === '');

console.log('  --- reading the answers ---');
const org = P.readOrganisation({ data: { result: { uuid: 'o', site: 's', default_mode: 'test', default_mode_set: false, sets: { test: { complete: true, publish_key: { set: true, last4: 'abcd' }, secret_key: { set: true, last4: 'efgh', kind: 'secret' }, webhook_secret: { set: true, last4: 'ijkl' }, from_active: true }, live: { complete: false, publish_key: { set: false }, secret_key: { set: false }, webhook_secret: { set: false } } }, companies: { test: 3, live: 1, unset: 0 }, webhook_url: 'https://api/x' } } });
t('organisation read', org && org.defaultMode === 'test' && org.sets.test.complete && org.sets.test.fromActive && !org.sets.live.complete && org.companies.test === 3);
t('the organisation inside a keys answer is read too', P.readOrganisation({ data: { result: { organisation: { uuid: 'o', sets: { test: {}, live: {} } }, warnings: [] } } }).uuid === 'o');
t('not an organisation: null', P.readOrganisation({ data: { result: { rows: [] } } }) === null);
const list = P.readCompanies({ data: { result: { page: 1, limit: 25, total: 1, totalPages: 1, default_mode: 'live', rows: [{ uuid: 'c', name: 'C', mode: 'live', follows_default: true, cards: 2, parked_cards: 1, extra_storage_gb: 0, auto_recharge_users: 1 }] } } });
t('companies read', list && list.rows[0].mode === 'live' && list.rows[0].followsDefault && list.rows[0].parkedCards === 1);
const preview = P.readPreview({ data: { result: { mode: 'live', rows: [{ company_uuid: 'c', name: 'C', from: 'test', to: 'live', warnings: [{ code: 'x', text: 'careful', needsConsent: true }], blocked: '', cards_now: 1, cards_after: 0 }] } } });
t('preview read, with the consent flag', preview[0].warnings[0].needsConsent === true && preview[0].from === 'test');
const results = P.readSwitch({ data: { result: { results: [{ company_uuid: 'c', name: 'C', done: false, problem: 'in progress', needs_consent: false }] } } });
t('results read', results[0].done === false && results[0].problem === 'in progress');
const history = P.readHistory({ data: { result: { rows: [{ at: '2026-10-14T10:00:00Z', action: 'company.switched', from: 'test', to: 'live', company_name: 'C', by: 'a@b', detail: { cards_parked: 2, cards_restored: 0 } }] } } });
t('history read in words', history[0].action === 'Company switched' && /2 card\(s\) parked/.test(history[0].detail));
t('batches of 25', P.batches(Array.from({ length: 60 }, (_, i) => i)).map((b) => b.length).join() === '25,25,10');
t('every Stripe link goes to Stripe', [...Object.values(P.STRIPE_LINKS.keys), ...Object.values(P.STRIPE_LINKS.webhooks), P.STRIPE_LINKS.goLive, P.STRIPE_LINKS.testCards].every((h) => /^https:\/\/(dashboard|docs)\.stripe\.com\//.test(h)));
t('the twelve webhook events', P.WEBHOOK_EVENTS.length === 12 && P.WEBHOOK_EVENTS.includes('charge.refunded'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
