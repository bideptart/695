/* An organisation's fax (Telnyx) settings as the Fax settings drawer reads and
 * saves them (src/components/organisations/faxSetup.ts).
 *
 * Pinned: the checks refuse what cannot be a key, an ID or a public key, with a
 * reason a person can act on; a save sends only what changed and keeps the
 * stored key when none is typed; on a server without the update the drawer asks
 * for what that server needs; the status and check answers are read without
 * ever turning a missing value into a made-up one.
 */
const F = require('./bundle-source.cjs')('src/components/organisations/faxSetup.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const KEY = 'KEY0' + 'A1b2C3d4E5f6G7h8I9j0'.repeat(2) + '_xYz-123456789012';

console.log('  --- what a value may look like ---');
t('a v2 key is fine', F.apiKeyProblem(KEY) === '');
t('a web address in the key field is called that', /web address/.test(F.apiKeyProblem('https://portal.telnyx.com/#/app/api-keys')));
t('a v1-looking key is refused with the reason', /starts with KEY/.test(F.apiKeyProblem('a1b2c3d4e5f6')));
t('an empty key is not a problem by itself', F.apiKeyProblem('') === '');
t('an app ID is digits', F.connectionIdProblem('1293384261075731499') === '' && /digits only/.test(F.connectionIdProblem('fax-app-1')));
t('a 44-character public key is fine', F.publicKeyProblem('tyR0eQpGu8kbPZ7nH1+xV0w2s4kqXbq7m3n9Lp2Zr0A=') === '');
t('an API key in the public key field is called that', /API key/.test(F.publicKeyProblem(KEY)));
t('a PEM is left to the server', F.publicKeyProblem('-----BEGIN PUBLIC KEY-----\nMCow\n-----END PUBLIC KEY-----') === '');
t('the setup steps each have a title and words', F.FAX_SETUP_STEPS.length >= 4 && F.FAX_SETUP_STEPS.every((s) => s.title && s.body));
t('every link goes to Telnyx', Object.values(F.TELNYX_LINKS).every((href) => /^https:\/\/(portal|developers)\.telnyx\.com\//.test(href)));

console.log('  --- what a save sends ---');
const stored = { apiKeySet: true, connectionId: '1111111111', publicKeySet: false };
const form = (over) => Object.assign({ apiKey: '', connectionId: '1111111111', publicKey: '', clearPublicKey: false }, over);
let plan = F.planSave(form({}), stored, true);
t('nothing typed: nothing to send, and it says so', plan.body === null && /Nothing has changed/.test(plan.why));
plan = F.planSave(form({ connectionId: '2222222222' }), stored, true);
t('only the ID changed: the key is not sent, the stored one is kept', plan.body && plan.body.telnyx_details.telnyx_fax_connection_id === '2222222222' && !('telnyx_api_key' in plan.body.telnyx_details));
plan = F.planSave(form({ apiKey: KEY }), stored, true);
t('a new key is sent', plan.body && plan.body.telnyx_details.telnyx_api_key === KEY);
plan = F.planSave(form({ publicKey: 'tyR0eQpGu8kbPZ7nH1+xV0w2s4kqXbq7m3n9Lp2Zr0A=' }), stored, true);
t('a public key is sent', plan.body && plan.body.telnyx_details.telnyx_public_key);
plan = F.planSave(form({ clearPublicKey: true }), { ...stored, publicKeySet: true }, true);
t('removing the public key is sent as that', plan.body && plan.body.telnyx_details.clear_public_key === true);
plan = F.planSave(form({ connectionId: '' }), stored, true);
t('no ID: refused, and why', plan.body === null && /Fax Application ID/.test(plan.why));
plan = F.planSave(form({}), { apiKeySet: false, connectionId: '1111111111', publicKeySet: false }, true);
t('nothing saved and no key typed: refused, and why', plan.body === null && /API key/.test(plan.why));
plan = F.planSave(form({ apiKey: 'https://example.com/' }), stored, true);
t('a bad value is refused before it is sent', plan.body === null && plan.problems.apiKey);

console.log('  --- a server without the update ---');
plan = F.planSave(form({ connectionId: '2222222222' }), stored, false);
t('the key must be typed again, and it says why', plan.body === null && /server update/.test(plan.problems.apiKey));
plan = F.planSave(form({ apiKey: KEY, connectionId: '2222222222' }), stored, false);
t('key and ID: sent as that server needs', plan.body && plan.body.telnyx_details.telnyx_api_key === KEY && plan.body.telnyx_details.telnyx_fax_connection_id === '2222222222');
plan = F.planSave(form({ apiKey: KEY, publicKey: 'tyR0eQpGu8kbPZ7nH1+xV0w2s4kqXbq7m3n9Lp2Zr0A=' }), stored, false);
t('a public key cannot be saved there, and it says so', plan.body === null && /server update/.test(plan.problems.publicKey));

console.log('  --- reading the answers ---');
const status = F.readStatus({ data: { result: {
  api_key: { set: true, readable: true, last4: '1234', looks_right: true },
  fax_connection_id: '1293384261075731499',
  public_key: { organisation: { set: false }, server: { set: true, last6: 'abc12=', valid: true } },
  webhook_mode: 'enforce',
  webhook_urls: { inbound: 'https://api.test/api/fax/webhook/inbound', failover: 'https://api.test/api/fax/webhook/failover' },
  ready: true, missing: [],
} } });
t('status read', status && status.apiKey.last4 === '1234' && status.publicKey.server.set && status.webhookMode === 'enforce' && status.webhookUrls.inbound.endsWith('/inbound'));
t('not a status: null, not a made-up one', F.readStatus({ data: { result: { message: 'x' } } }) === null && F.readStatus(null) === null);
const check = F.readCheck({ data: { result: { reached: true, key_ok: true, app_found: true, app_name: '695 fax', active: true, webhook_event_url: 'https://x', inbound_url_ok: false, problem: 'It sends events elsewhere.' } } });
t('check read', check && check.appName === '695 fax' && check.inboundOk === false && /elsewhere/.test(check.problem));
t('a value the server did not send stays unknown', F.readCheck({ data: { result: { reached: false } } }).keyOk === null);
t('a refusal names its field', F.problemsFromServer({ data: { problems: { telnyx_fax_connection_id: 'digits only' } } }).connectionId === 'digits only');
t('every missing item has words', ['telnyx_api_key', 'telnyx_fax_connection_id', 'telnyx_public_key'].every((k) => F.MISSING_WORDS[k]));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
