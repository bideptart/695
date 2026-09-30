/* API-only: verified code, then a trial WITHOUT a card on a card-required plan must be refused. */
const { mailbox, waitForCode } = require('./lib');
const API = 'https://api2.mycountrymobile.com';
const ORG = 'a894b6f1-9b23-48e7-b3be-36297753d991';
const H = { 'Content-Type': 'application/json', 'X-ORG-ID': ORG, 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36' };
const post = async (path, body) => { const r = await fetch(API + path, { method: 'POST', headers: H, body: JSON.stringify(body) }); return { status: r.status, body: await r.text() }; };
(async () => {
  const box = await mailbox();
  const ts = String(Date.now()).slice(-6);
  const phone = '+919876' + ts;
  const device = 'cardrule-' + ts;
  const common = { first_name: 'Probe', last_name: 'Tester', email: box.email, phone, company_name: `Card Rule ${ts}`, company_address: '12 MG Road', company_city: 'Pune', company_state: 'MH', company_country: 'IN', company_postal_code: '411001', timezone: 'Asia/Kolkata', plan_uuid: 'b7b0c1d2-e3f4-5678-g9h0-abcdefg01234', licenses: 1, plan_duration: 1, website_uuid: ORG, device_id: device };
  console.log('account', (await post('/api/validator/account', { email: box.email, company_name: common.company_name, plan_uuid: common.plan_uuid, phone, licenses: 1, plan_duration: 1 })).body.slice(0, 80));
  console.log('send otp', (await post('/api/send-otp-signup', { email: box.email, device_id: device, website_uuid: ORG, name: 'Probe Tester' })).body.slice(0, 80));
  const { code } = await waitForCode(box);
  console.log('verify', (await post('/api/verify-otp', { email: box.email, otp: code, device_id: device })).body.slice(0, 80));
  const r = await post('/api/signup-on-trial', { ...common, tax_calculation_id: 'probe', is_trial: 'Y', otp: code });
  console.log('trial without card ->', r.status, r.body.slice(0, 200));
  const r2 = await post('/api/signup-on-trial', { ...common, tax_calculation_id: 'probe', is_trial: 'Y', otp: code, licenses: 500 });
  console.log('trial with 500 seats ->', r2.status, r2.body.slice(0, 200));
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
