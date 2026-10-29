/* The get-started flow's decisions, without a server.
 *   npx esbuild src/lib/get-started-flow.ts --bundle --platform=node --format=cjs --outfile=tests/get-started-flow.build.cjs --alias:@=./src
 *   node tests/get-started-flow-test.cjs */
const f = require('./get-started-flow.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const pro = { uuid: 'p', plan_name: 'Pro', licenses: 50, cost: [{ type: 'MONTHLY', original_price: 30 }, { type: 'YEARLY', original_price: 360, discount_enabled: true, discount_price: 270, discount: 25 }] };
console.log('  --- steps ---');
t('email sign-up starts at identify gate; the code lives in that modal', f.stepsFor('trial')[0] === 'identify' && f.stepsFor('trial').indexOf('verify') === -1 && f.GATE_STEPS.join() === 'identify' && f.isGateStep('identify') && !f.isGateStep('account'));
t('after a planId with no proof, welcome is next; proved identity skips to company name', f.stepAfterPlanPicked() === 'welcome' && f.stepAfterPlanPicked({ skipOtp: true }) === 'account');
t('trial, free and buy keep company name then address after identify', f.stepsFor('trial').join() === 'identify,account,company,team,payment,creating,number' && f.stepsFor('trial', { trialNeedsCard: false }).join() === 'identify,account,company,team,creating,number' && f.stepsFor('free').join() === 'identify,account,company,creating,number' && f.stepsFor('buy').join() === 'identify,account,company,plan,payment,creating,number');
t('the card switch still decides whether a trial asks for a card', f.trialNeedsCard({ trial_requires_card: 'N' }) === false && f.trialNeedsCard({}) === true && f.trialNeedsCard({ trial_requires_card: 'Y' }) === true && f.nextStep('free', 'identify') === 'account' && f.nextStep('free', 'account') === 'company' && f.nextStep('free', 'company') === 'creating' && f.stepsFor('trial', { trialNeedsCard: false }).indexOf('payment') === -1 && f.stepsFor('trial').includes('payment'));
t('google skips identify and keeps each path', f.stepsFor('trial', { skipOtp: true }).join() === 'account,company,team,payment,creating,number' && f.stepsFor('free', { skipOtp: true }).join() === 'account,company,creating,number' && f.stepsFor('buy', { skipOtp: true }).join() === 'account,company,plan,payment,creating,number' && f.railIndexFor('buy', 'done', { skipOtp: true }) === 6);
t('buy now goes through identify, company name, address, then payment', f.stepsFor('buy').join() === 'identify,account,company,plan,payment,creating,number');
t('next and previous walk the list', f.nextStep('buy', 'identify') === 'account' && f.nextStep('buy', 'account') === 'company' && f.nextStep('buy', 'company') === 'plan' && f.prevStep('buy', 'company') === 'account' && f.prevStep('buy', 'plan') === 'company' && f.nextStep('trial', 'number') === null && f.prevStep('trial', 'identify') === null && f.nextStep('buy', 'account', { skipOtp: true }) === 'company');
t('company name lights the first rail dot; welcome and identify light none', f.railIndexFor('buy', 'identify') === -1 && f.railIndexFor('buy', 'verify') === -1 && f.railIndexFor('buy', 'welcome') === -1 && f.railIndexFor('buy', 'account') === 0 && f.railIndexFor('buy', 'company') === 1 && f.railIndexFor('buy', 'account', { skipOtp: true }) === 0);
t('railStepsFor drops the identify gate', f.railStepsFor('buy').join() === 'account,company,plan,payment,creating,number' && f.railStepsFor('buy', { skipOtp: true }).join() === 'account,company,plan,payment,creating,number');
t('pricing handoff needs an email', f.parsePricingHandoff(null) === null && f.parsePricingHandoff(JSON.stringify({ name: 'A' })) === null && f.PRICING_HANDOFF_STORAGE_KEY === 'gs_pricing_handoff');
t('pricing handoff keeps email name credential', (() => { const h = f.parsePricingHandoff(JSON.stringify({ email: ' a@b.com ', name: 'C', credential: ' tok ' })); return h && h.email === 'a@b.com' && h.name === 'C' && h.credential === 'tok'; })());

console.log('  --- which plans the flow can sell ---');
const basicRow = { uuid: 'b', plan_name: 'Basic', cost: [{ type: 'MONTHLY', original_price: 0 }, { type: 'YEARLY', original_price: 0 }] };
const brokenRow = { uuid: 'u', plan_name: 'Ultimate', cost: [{ type: 'MONTHLY', original_price: 2 }, { type: 'YEARLY', original_price: 24, discount_enabled: true, discount_price: 378 }] };
t('a priced plan is sellable', f.planSellable(pro) === true);
t('a free plan is not sold, it is free', f.planSellable(basicRow) === false && f.isFreePlan(basicRow) === true && f.isFreePlan(pro) === false);
t('nonsense price rows are not sellable', f.planSellable(brokenRow) === false && f.planSellable({ uuid: 'x', plan_name: 'X' }) === false);
t('buy becomes free for a no-fee plan, trial stays trial on a plan with one', f.effectivePath('buy', basicRow) === 'free' && f.effectivePath('buy', pro) === 'buy' && f.effectivePath('trial', { ...basicRow, trial_period: 7 }) === 'trial' && f.effectivePath('trial', { ...pro, trial_period: 14 }) === 'trial');
t('a trial link on a plan with no trial buys instead (the server refuses PLAN_HAS_NO_TRIAL)', f.effectivePath('trial', { ...pro, trial_period: 0 }) === 'buy' && f.effectivePath('trial', { ...pro, trial_period: null }) === 'buy' && f.effectivePath('trial', basicRow) === 'free' && f.planHasTrial({ trial_period: 14 }) && !f.planHasTrial({ trial_period: 0 }));
t('cycles with a real price only', f.cyclesFor(pro).join() === 'YEARLY,MONTHLY' && f.cyclesFor({ ...pro, cost: [{ type: 'MONTHLY', original_price: 30 }, { type: 'YEARLY', original_price: 0 }] }).join() === 'MONTHLY');
t('trial link without a plan lands on the plan with a trial', f.trialPlanOf([basicRow, { ...pro, uuid: 'p1', trial_period: 0 }, { ...pro, trial_period: 14 }]).uuid === 'p' && f.trialPlanOf([basicRow]) === null);
t('trial end date counts the plan days', f.trialEndsOn({ trial_period: 14 }, new Date(2026, 8, 11)) === 'September 25, 2026' && f.trialEndsOn({}, new Date(2026, 8, 11)) === 'September 11, 2026');
t('trial payload carries the card with a zero amount', JSON.stringify(f.signupPayload({ form: { first_name: 'A', last_name: 'B', email: 'a@b.co', phone: '+15550100', company_name: 'C', company_address: '1', company_city: '', company_state: 'CA', company_country: 'US', company_postal_code: '9', timezone: 'x' }, planUuid: 'p', seats: 1, cycle: 'MONTHLY', isTrial: true, paymentMethodId: 'pm_1', deviceId: 'd' }).payment) === '{"amount":"0.00","payment_method_id":"pm_1"}');
console.log('  --- seats and money ---');
t('monthly seat price', f.seatPricePerMonth(pro, 'MONTHLY') === 30);
t('annual seat price uses the discount, per month', f.seatPricePerMonth(pro, 'YEARLY') === 22.5);
t('subtotal for 5 seats a year', f.subtotal(pro, 5, 'YEARLY') === 1350);
t('seats clamp to the plan ceiling', f.clampSeats(99, pro) === 50 && f.clampSeats(0, pro) === 1 && f.clampSeats('abc', pro) === 1 && f.clampSeats(7, { licenses: 0 }) === 7);
console.log('  --- what the server said ---');
t('phone taken', f.existsReason('Phone Already Exists.') === 'phone');
t('company taken', f.existsReason('Company Already Exists.') === 'company');
t('unknown message is null', f.existsReason('Something else') === null);
t('a validation message is not a duplicate (F-2)', f.existsReason('Please use a valid mobile phone number.') === null && f.existsReason('Please enter valid email address.') === null && f.existsReason('Mobile number is already in use') === 'phone');
console.log('  --- setting things up ---');
t('ready when the workspace is built', f.provisionState({ workspace_ready: true, numbers: 0, is_trial: true, payment_verified: false }, 3) === 'ready');
t('working while waiting', f.provisionState({ workspace_ready: false, numbers: 0, is_trial: true, payment_verified: false }, 3) === 'working');
t('stuck after the limit', f.provisionState(null, f.PROVISION_MAX_POLLS) === 'stuck');
t('the status check keeps one key however many polls have run (a moving key fires the next check at once)', JSON.stringify(f.signupStatusQueryKey('tok')) === JSON.stringify(['signupStatus', 'tok']) && f.signupStatusQueryKey('tok').length === 2);
t('the whole allowance lasts about 90 seconds at the poll interval', f.PROVISION_POLL_MS === 3000 && f.PROVISION_MAX_POLLS * f.PROVISION_POLL_MS === 90000);
console.log('  --- payloads ---');
t('one name becomes first and last', f.splitName('Saurabh').last_name === 'Saurabh' && f.splitName('Saurabh Powar').last_name === 'Powar');
t('phone is +digits', f.e164('+1 (605) 971-3935') === '+16059713935' && f.e164('') === '');
t('password rules', f.passwordProblems('short').length === 3 && f.passwordProblems('CorrectHorse42x').length === 0);
const form = { first_name: 'Ada', last_name: 'Lovelace', email: ' a@b.com ', phone: '+1 605 971 3935', company_name: 'Co', password: 'CorrectHorse42x', company_country: 'US', company_state: 'SD', company_city: 'Sioux Falls', company_address: '1 Main', company_postal_code: '57105', timezone: 'America/Chicago' };
const trial = f.signupPayload({ form, planUuid: 'p', seats: 3, cycle: 'YEARLY', isTrial: true, deviceId: 'd', websiteUuid: 'w' });
t('trial payload: Y, no payment, no password, trimmed email, duration in months', trial.is_trial === 'Y' && !trial.payment && !('password' in trial) && trial.email === 'a@b.com' && trial.plan_duration === 12 && trial.website_uuid === 'w');
t('buy monthly sends 1, and only 1 or 12 are offered', f.signupPayload({ form, planUuid: 'p', seats: 1, cycle: 'MONTHLY', isTrial: false, deviceId: 'd' }).plan_duration === 1 && f.SIGNUP_CYCLES.join() === 'YEARLY,MONTHLY');
const buy = f.signupPayload({ form, planUuid: 'p', seats: 5, cycle: 'MONTHLY', isTrial: false, taxCalculationId: 'tx', amount: 161.1, paymentMethodId: 'pm_1', deviceId: 'd', captchaToken: 'ct' });
t('buy payload carries card, tax and captcha', buy.payment.payment_method_id === 'pm_1' && buy.payment.amount === '161.1' && buy.tax_calculation_id === 'tx' && buy.captchaToken === 'ct');
t('trial payload may omit the tax id', trial.tax_calculation_id === '');
const quoteBody = f.taxQuoteBody({ planUuid: 'p', licenses: 2, planDuration: 1, form, websiteUuid: 'w' });
t('tax quote sends city and website', quoteBody.city === 'Sioux Falls' && quoteBody.website_uuid === 'w' && quoteBody.type === 'SIGNUP');
t('tax id unwraps nested success', f.taxCalculationIdOf(f.taxFromQuoteResponse({ data: { data: { result: { tax_calculation_id: 'taxcalc_1' } } } })) === 'taxcalc_1');
t('tax id is empty when the quote has none', f.taxCalculationIdOf(f.taxFromQuoteResponse({ data: { data: { message: 'ok' } } })) === '');
t('account check payload', f.accountCheckPayload(form, 'p').phone === '+16059713935');
const st = f.numberScreenState({ auth: { uuid: 'u', company_uuid: 'c' }, token: 'tok' }, 'p', ['US']);
t('number screen state matches the old hand-off', st.signUpResponseData.current.token === 'tok' && st.accessToken === 'tok' && st.planUuid === 'p' && st.isLogin === false);
console.log('  --- the number step ---');
t('rail: exists sits on company name, done sits past the end', f.railIndexFor('trial', 'exists') === 0 && f.railIndexFor('trial', 'done') === 6 && f.railIndexFor('buy', 'creating') === 4);
t('countries: plan list first, de-duplicated and upper-cased', f.numberCountryOptions([{ country_name: 'United States', country_code_iso2: 'us' }, { country_name: 'United States', country_code_iso2: 'US' }], [{ name: 'Canada', isoCode: 'CA' }]).map((c) => c.value).join() === 'US');
t('countries: only the allow-list comes out, so Canada is dropped and the United States kept', f.SIGNUP_NUMBER_COUNTRIES.join() === 'US' && f.numberCountryOptions([{ country_name: 'Canada', country_code_iso2: 'CA' }, { country_name: 'United States', country_code_iso2: 'US' }], []).map((c) => c.value).join() === 'US' && f.isSignupNumberCountry('us') === true && f.isSignupNumberCountry('CA') === false);
t('countries: the general list is narrowed the same way', f.numberCountryOptions([], [{ name: 'Canada', isoCode: 'CA' }, { name: 'United States', isoCode: 'us' }, { name: '', isoCode: 'XX' }]).map((c) => c.label).join() === 'United States');
t('countries: nothing allowed in either list, or nothing at all, gives the United States alone', JSON.stringify(f.numberCountryOptions([{ country_name: 'Canada', country_code_iso2: 'CA' }], [{ name: 'Canada', isoCode: 'CA' }])) === '[{"label":"United States","value":"US"}]' && JSON.stringify(f.numberCountryOptions([], [])) === '[{"label":"United States","value":"US"}]' && JSON.stringify(f.numberCountryOptions(null, undefined)) === '[{"label":"United States","value":"US"}]');
t('type labels', f.numberTypeLabel('Toll-free') === 'Toll-free' && f.numberTypeLabel('local') === 'Local' && f.numberTypeLabel('Mobile') === 'Mobile');
const stage = (o) => f.numberListStage({ typeId: 't', loading: false, source: 'empty', regionId: '', areaId: '', groupId: '', groupCount: 0, count: 0, ...o });
t('stage: nothing until a type is picked, then loading', stage({ typeId: '' }) === 'choose-type' && stage({ loading: true }) === 'loading');
t('stage: stock answers from type alone', stage({ source: 'inventory', count: 5 }) === 'stock');
t('stage: empty shelf asks region, then area, then group, then lists', stage({}) === 'choose-region' && stage({ regionId: 'r' }) === 'choose-area' && stage({ regionId: 'r', areaId: 'a', groupCount: 2 }) === 'choose-group' && stage({ regionId: 'r', areaId: 'a', groupId: 'g', source: 'carrier', count: 3 }) === 'carrier');
t('stage: none when the area code has no groups or no numbers', stage({ regionId: 'r', areaId: 'a', groupCount: 0 }) === 'none' && stage({ regionId: 'r', areaId: 'a', groupId: 'g', source: 'carrier', count: 0 }) === 'none');
t('countdown', f.secondsLeft(10000, 7500) === 3 && f.secondsLeft(1000, 5000) === 0 && f.countdownLabel(119) === '01:59' && f.PURCHASE_WINDOW_SECONDS === 120);
t('pretty numbers', f.prettyNumber('16055550100') === '+1 (605) 555-0100' && f.prettyNumber('6055550100') === '(605) 555-0100' && f.prettyNumber('+442071234567') === '+442071234567' && f.prettyNumber('') === '');
const bp = f.buyNumberPayload({ number: '16055550100', didId: 'd1', userUuid: 'u', companyUuid: 'c', deviceId: 'dev', apiBase: 'https://api2.example', features: null });
t('buy payload matches the old screen', bp.caller_id === '16055550100' && bp.did_id.join() === 'd1' && bp.type === 'signup' && bp.callback_url === 'https://api2.example/api/didw/callback' && Array.isArray(bp.features) && bp.features.length === 0 && bp.company_uuid === 'c');
t('buy problems name what is missing', f.buyNumberProblems({ number: '', didId: '', userUuid: 'u', companyUuid: '' }).join('; ') === 'pick a number first; the sign-up did not return your company id' && f.buyNumberProblems({ number: 'n', didId: 'd', userUuid: 'u', companyUuid: 'c' }).length === 0);
t('credentials sent only when the buy answer says so', f.credentialsSentFromBuyResult({ credentials_sent: true }) === true && f.credentialsSentFromBuyResult({ credentials_sent: false }) === false && f.credentialsSentFromBuyResult({}) === false && f.credentialsSentFromBuyResult(null) === false);
console.log('  --- account form checks ---');
t('email format', f.emailLooksValid('adnan@mcmbpo.com') && !f.emailLooksValid('adnan@mcmbpo') && !f.emailLooksValid('') && !f.emailLooksValid('a b@c.com'));
const empty = { first_name: '', last_name: '', email: '', phone: '', company_name: '', password: '', company_country: 'US', company_state: '', company_city: '', company_address: '', company_postal_code: '', timezone: '' };
t('empty form: every needed field named, email first', Object.keys(f.accountProblems(empty)).join() === 'email,first_name,last_name,company_name,phone,company_address,company_state,company_city,company_postal_code');
t('bad email and short phone are named', f.accountProblems({ ...form, email: 'adnan@mcmbpo' }).email.includes('email address') && f.accountProblems({ ...form, phone: '+1 5' }).phone.includes('short') && Object.keys(f.accountProblems(form)).length === 0);
t('the pop-up asks for an email and nothing else on identifyProblem', f.identifyProblem('') .includes('work email is needed') && f.identifyProblem('adnan@mcmbpo').includes('email address') && f.identifyProblem('  adnan@mcmbpo.com  ') === '');
t('the identify modal asks for email then names', Object.keys(f.identifyProblems(empty)).join() === 'email,first_name,last_name' && Object.keys(f.identifyProblems({ ...empty, first_name: 'Ada', last_name: 'Lee', email: 'a@b.com' })).length === 0);
t('the company details screen asks for company and phone, not the email', Object.keys(f.detailsProblems(empty)).join() === 'company_name,phone' && Object.keys(f.detailsProblems({ ...empty, email: '' })).includes('email') === false);
t('the address screen asks only for the address', Object.keys(f.addressProblems(empty)).join() === 'company_address,company_state,company_city,company_postal_code');
t('identify plus company name plus address are the whole form', Object.keys({ ...f.identifyProblems(empty), ...f.detailsProblems(empty), ...f.addressProblems(empty) }).join() === Object.keys(f.accountProblems(empty)).join());
t('short names are refused like classic sign-up', f.identifyProblems({ ...empty, first_name: 'A', last_name: 'B', email: 'a@b.com' }).first_name.includes('at least 3') && f.identifyProblems({ ...empty, first_name: 'A', last_name: 'B', email: 'a@b.com' }).last_name.includes('at least 3'));
t('live fieldProblem skips empty until Continue', f.fieldProblem(empty, 'company_name', { requirePresence: false }) === '' && f.fieldProblem(empty, 'company_name').includes('needed'));
t('the pop-up check carries the email alone, lower case and trimmed', JSON.stringify(f.identifyCheckPayload('  Adnan@MCMBPO.com ')) === '{"email":"adnan@mcmbpo.com"}');
t('phone prefix follows the country, never over typed digits', f.phonePrefix('91') === '+91 ' && f.phonePlaceholder('91') === '+91 555 0100' && f.phoneWithPrefix('', '1', '91') === '+91 ' && f.phoneWithPrefix('+1 ', '1', '91') === '+91 ' && f.phoneWithPrefix('+1 605 555', '1', '91') === '+1 605 555');
console.log('  --- code step ---');
t('code errors in plain words', f.otpErrorText('Invalid or expired OTP.') === 'That code is not right. Check the email or send a new one.' && f.otpErrorText('Too many attempts') === 'Too many attempts');
t('code digits capped at six', f.otpDigits('24680012') === '246800' && f.otpDigits('2a4b') === '24' && f.RESEND_COOLDOWN_SECONDS === 30);
t('typing into a full box starts over (T-7)', f.otpNext('111111', '2111111', '2') === '2' && f.otpNext('11111', '211111', '2') === '211111' && f.otpNext('111111', '246800', null) === '246800' && f.otpNext('111111', '11111', null) === '11111');
console.log('  --- money and seats ---');
t('money has two decimals', f.money(22.5) === '$22.50' && f.money(2) === '$2.00' && f.money('x') === '$0.00');
t('seat entry says when it clamps', f.seatEntry('999', pro).seats === 50 && f.seatEntry('999', pro).note.includes('up to 50') && f.seatEntry('', pro).seats === 1 && f.seatEntry('', pro).note.includes('set to 1') && f.seatEntry('5', pro).note === '');
console.log('  --- the link ---');
t('buy unless the link says trial', f.pathFromParams(null) === 'buy' && f.pathFromParams('false') === 'buy' && f.pathFromParams('true') === 'trial' && f.pathFromParams('TRUE') === 'trial');
const ultimateRow = { ...brokenRow, trial_period: 0 };
t('the linked plan wins when the flow can sell it', f.choosePlan([ultimateRow, pro, basicRow], 'p', 'buy').uuid === 'p' && f.choosePlan([ultimateRow, pro, basicRow], 'b', 'buy').uuid === 'b');
t('a linked plan priced on a quote falls back to the first sellable plan', f.choosePlan([ultimateRow, pro], 'u', 'buy').uuid === 'p' && f.choosePlan([ultimateRow], 'u', 'buy') === null);
t('a trial link without a usable plan lands on the sellable plan with a trial', f.choosePlan([ultimateRow, { ...pro, uuid: 'p0', trial_period: 0 }, { ...pro, trial_period: 14 }], '', 'trial').uuid === 'p' && f.choosePlan([ultimateRow, { ...pro, uuid: 'p0', trial_period: 0 }], 'nonsense', 'trial').uuid === 'p0');
/* --- new accounts choose from the four tabs; existing accounts are untouched --- */
{
  const mo = (n) => [{ type: 'MONTHLY', original_price: n, discount_enabled: false, discount_price: 0 }];
  const biz = { uuid: 'biz', plan_name: 'Business phone Pro', product_line: 'BUSINESS', cost: mo(32), trial_period: 14 };
  const cc = { uuid: 'cc', plan_name: 'Contact centre Advanced', product_line: 'SUPPORT', cost: mo(95), trial_period: 14 };
  const sup = { uuid: 'sup', plan_name: 'Support Advanced', product_line: 'CX', cost: mo(135) };
  const sell = { uuid: 'sell', plan_name: 'Sell Advanced', product_line: 'SELL', cost: mo(99) };
  const ai = { uuid: 'ai', plan_name: 'AI chat agent', product_line: 'AI', cost: mo(25) };
  const all = [cc, ai, sup, sell, biz];
  t('a new account can sign up to each of the four tabs by link',
    ['biz', 'sell', 'sup', 'ai'].every((id) => f.choosePlan(all, id, 'buy').uuid === id));
  t('a link to Contact centre does not start a new company on it',
    f.choosePlan(all, 'cc', 'buy').uuid !== 'cc');
  t('...and says why, and that companies already on it keep it',
    /no longer offered to new accounts/.test(f.planLinkNote('cc', all, f.choosePlan(all, 'cc', 'buy'), 'buy'))
    && /already on it keep it/.test(f.planLinkNote('cc', all, f.choosePlan(all, 'cc', 'buy'), 'buy')));
  t('with no link, a new account lands on Business phone, whatever order the API lists plans in',
    f.choosePlan(all, '', 'buy').uuid === 'biz' && f.choosePlan([...all].reverse(), '', 'buy').uuid === 'biz');
  t('a trial link with no plan picks the first trial on the tabs, never Contact centre',
    f.choosePlan([cc, sup, biz], '', 'trial').uuid === 'biz');
  t('CONTROL: an unlabelled legacy record counts as Business phone, so old plans still sell',
    f.openToNewAccounts({ uuid: 'x', cost: mo(20) }) === true);
  t('only the sign-up flow narrows: Contact centre is still a real, sellable record',
    f.planSellable(cc) === true && f.openToNewAccounts(cc, all) === false);
  t('Contact centre is closed to new companies whether or not a Support plan exists yet',
    f.openToNewAccounts(cc, [cc, biz, ai]) === false && f.choosePlan([cc, biz, ai], 'cc', 'buy').uuid === 'biz'
    && /no longer offered to new accounts/.test(f.planLinkNote('cc', [cc, biz, ai], f.choosePlan([cc, biz, ai], 'cc', 'buy'), 'buy')));
}
t('the note says when the linked plan is on a quote or has no trial', f.planLinkNote('u', [ultimateRow, pro], pro, 'buy').includes('priced on a quote') && f.planLinkNote('p', [ultimateRow, pro], { ...pro, trial_period: 0 }, 'trial').includes('no free trial') && f.planLinkNote('p', [pro], { ...pro, trial_period: 14 }, 'trial') === '');
t('plan link note only for an unknown plan', f.planLinkNote('nonsense', [pro], pro).includes('out of date') && f.planLinkNote('p', [pro], pro) === '' && f.planLinkNote('', [pro], pro) === '' && f.planLinkNote('x', [], null) === '');
t('trial heading never invents a length', f.trialHeading({ trial_period: 14 }) === 'Start your 14-day free trial' && f.trialHeading({ trial_period: 0 }) === 'Start your free trial' && f.trialHeading(null) === 'Start your free trial');
console.log('  --- carrying on after a reload ---');
const saved = f.serializeFlow({ step: 'plan', path: 'buy', form: { ...form, password: 'secret' }, planUuid: 'p', cycle: 'YEARLY', seats: 3, team: {}, verifiedEmail: 'a@b.com', result: null, mainNumber: '' });
t('saved flow drops the password and keeps the step', !saved.includes('secret') && f.restoreFlow(saved).step === 'plan' && f.restoreFlow(saved).seats === 3);
t('saved flow refused when old, junk or missing', f.restoreFlow(saved, Date.now() + f.FLOW_MAX_AGE_MS + 1) === null && f.restoreFlow('{bad') === null && f.restoreFlow('{"step":"nope","form":{"email":"x"},"savedAt":1}') === null && f.restoreFlow(null) === null);
const rs = (step, result) => f.resumeStep({ ...f.restoreFlow(saved), step, result });
t('resume: identify stays identify; old verify links open identify; account and address stay', rs('exists') === 'account' && rs('verify') === 'account' && rs('identify') === 'identify' && rs('account') === 'account' && rs('company') === 'company' && rs('plan') === 'plan' && rs('payment') === 'payment');
t('resume: after the account exists, setting up decides', rs('number', { token: 't' }) === 'creating' && rs('creating', { token: 't' }) === 'creating' && rs('number', null) === 'account' && rs('done', { token: 't' }) === 'done' && rs('done', null) === 'account');
t('safe step: with a token only setting up and done exist', f.safeStep('team', { verifiedEmail: 'a@b.com', token: 't' }) === 'creating' && f.safeStep('account', { token: 't' }) === 'creating' && f.safeStep('done', { token: 't' }) === 'done');
t('trial noun', f.trialNoun({ trial_period: 14 }) === 'Your 14-day trial' && f.trialNoun({ trial_period: 0 }) === 'Your trial');
t('safe step: identify is open before the email is proved; later steps are not', f.safeStep('plan', {}) === 'identify' && f.safeStep('identify', {}) === 'identify' && f.safeStep('verify', {}) === 'identify' && f.safeStep('company', {}) === 'identify' && f.safeStep('account', {}) === 'identify' && f.safeStep('team', { verifiedEmail: 'a@b.com' }) === 'team' && f.safeStep('verify', { verifiedEmail: 'a@b.com' }) === 'account' && f.safeStep('creating', {}) === 'identify');
t('safe step: a verified email lands on company name, never on a step that needs a token', f.safeStep('account', { verifiedEmail: 'a@b.com' }) === 'account' && f.safeStep('company', { verifiedEmail: 'a@b.com' }) === 'company' && f.safeStep('creating', { verifiedEmail: 'a@b.com' }) === 'account' && f.safeStep('number', { verifiedEmail: 'a@b.com' }) === 'account' && f.safeStep('done', { verifiedEmail: 'a@b.com' }) === 'account' && f.safeStep('welcome', { verifiedEmail: 'a@b.com' }) === 'welcome');
console.log('  --- back and forward ---');
t('step from the address', f.stepFromParam('plan') === 'plan' && f.stepFromParam('exists') === null && f.stepFromParam('nope') === null && f.stepFromParam(null) === null);
t('step written into the address, the welcome screen bare', f.withStep('planId=p&isTrial=true', 'verify') === '?planId=p&isTrial=true&step=verify' && f.withStep('planId=p&step=verify', 'account') === '?planId=p&step=account' && f.withStep('planId=p&step=verify', 'welcome') === '?planId=p' && f.withStep('', 'welcome') === '');
t('the pop-up steps are addressable, so Back walks out of it', f.stepFromParam('identify') === 'identify' && f.stepFromParam('verify') === 'verify' && f.withStep('', 'identify') === '?step=identify');
console.log('  --- Login Google handoff ---');
t('parse google_signup needs a credential', f.parseGoogleSignupHandoff(null) === null && f.parseGoogleSignupHandoff('{bad') === null && f.parseGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', name: 'A B' })) === null);
t('parse google_signup keeps email name credential', (() => { const h = f.parseGoogleSignupHandoff(JSON.stringify({ email: ' a@b.com ', name: 'C developer', credential: ' tok ' })); return h && h.email === 'a@b.com' && h.name === 'C developer' && h.credential === 'tok' && f.GOOGLE_SIGNUP_STORAGE_KEY === 'google_signup'; })());
t('handoff applies with no saved flow or still at the gate', !!f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), null) && !!f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), 'welcome') && !!f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), 'identify'));
t('handoff ignored once past the gate', f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), 'verify') === null && f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), 'company') === null && f.resolveGoogleSignupHandoff(JSON.stringify({ email: 'a@b.com', credential: 't' }), 'payment') === null);
console.log('  --- words ---');
t('landline and bad email in plain words', f.accountServerError('Please use a valid mobile phone number.').includes('landline') && f.accountServerError('Please enter valid email address.').includes('email address') && f.accountServerError('Something else') === 'Something else');
t('company hint uses the place', f.companyNameHint('QA Trial 1221', 'Pune') === 'Add a word so it is different, for example "QA Trial 1221 Pune".' && f.companyNameHint('Co', '') === 'Add a word so it is different, for example "Co HQ".');
t('number countries line', f.numberCountriesLine(['United States', 'Canada']) === 'This plan includes numbers in United States and Canada. Numbers in other countries can be added later under Numbers.' && f.numberCountriesLine([]) === '' && f.joinNames(['A', 'B', 'C']) === 'A, B and C');
console.log('  --- failed requests ---');
t('no response and 5xx get plain words, 4xx keeps the server text', f.requestErrorText({ status: 0, message: 'Network Error', fallback: 'x' }).includes('could not reach the server') && f.requestErrorText({ status: 503, message: 'Service Unavailable', fallback: 'x' }) === 'The server could not answer just now (HTTP 503). Try again in a moment.' && f.requestErrorText({ status: 422, message: 'Invalid or expired OTP.', fallback: 'x' }) === 'Invalid or expired OTP.' && f.requestErrorText({ status: 422, message: '', fallback: 'x' }) === 'x');
console.log('  --- incomplete payment + signup draft ---');
t('parseIncompleteSignup needs email uuid company plan', f.parseIncompleteSignup({}) === null && f.parseIncompleteSignup({ email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p' })?.email === 'a@b.com');
t('readIncompleteSignupPayload recognises SIGNUP_PAYMENT_INCOMPLETE', !!f.readIncompleteSignupPayload({ response: { data: { code: 'SIGNUP_PAYMENT_INCOMPLETE', email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p', token: 't' } } }));
t('safe step: incomplete payment stays on payment', f.safeStep('company', { verifiedEmail: 'a@b.com', incompletePayment: true }) === 'payment');
t('parseSignupDraft rejects bad step/path', f.parseSignupDraft({ step: 'creating', path: 'buy', payload: {} }) === null && f.parseSignupDraft({ step: 'plan', path: 'buy', payload: { form: { first_name: 'A' } } })?.step === 'plan');
t('formFromSignupDraft never restores password', f.formFromSignupDraft({ step: 'account', path: 'buy', payload: { form: { first_name: 'A', password: 'x', email: 'a@b.com' } } }).password === '' && f.formFromSignupDraft({ step: 'account', path: 'buy', payload: { form: { first_name: 'A', email: 'a@b.com' } } }).first_name === 'A');
t('buildSignupDraftBody strips password', f.buildSignupDraftBody({ draftToken: 'tok', step: 'company', path: 'buy', form: { ...form, password: 'secret' }, planUuid: 'p', cycle: 'YEARLY', seats: 2, team: {} }).payload.form.password === '' && f.buildSignupDraftBody({ draftToken: 'tok', step: 'company', path: 'buy', form, planUuid: 'p', cycle: 'YEARLY', seats: 2, team: {} }).draft_token === 'tok');
t('readSignupDraftFromVerify prefers incomplete over draft', (() => {
  const r = f.readSignupDraftFromVerify({ data: { result: { signup_payment_incomplete: true, email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p', token: 't', draft_token: 'd', signup_draft: { step: 'plan', path: 'buy', payload: {} } } } });
  return r.incomplete && r.incomplete.email === 'a@b.com' && r.draftToken === 'd';
})());
t('readSignupDraftFromVerify returns draft when no incomplete', (() => {
  const r = f.readSignupDraftFromVerify({ data: { result: { draft_token: 'd1', signup_draft: { step: 'company', path: 'trial', payload: { form: { first_name: 'Sam' } } } } } });
  return r.incomplete === null && r.numberIncomplete === null && r.draftToken === 'd1' && r.draft?.step === 'company' && r.draft?.path === 'trial';
})());
t('readSignupDraftFromVerify prefers number-incomplete over draft', (() => {
  const r = f.readSignupDraftFromVerify({ data: { result: { signup_number_incomplete: true, code: 'SIGNUP_NUMBER_INCOMPLETE', email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p', token: 't', draft_token: 'd' } } });
  return r.numberIncomplete && r.numberIncomplete.email === 'a@b.com' && r.incomplete === null;
})());
t('CONTROL: SIGNUP_DRAFT_TOKEN_KEY is session-scoped name', f.SIGNUP_DRAFT_TOKEN_KEY === 'gs_draft_token');
t('readSignupDraftPrompt recognises SIGNUP_DRAFT_EXISTS', (() => {
  const r = f.readSignupDraftPrompt({ response: { data: { code: 'SIGNUP_DRAFT_EXISTS', message: 'You already started signing up with this email. Continue where you left off, or start fresh.', data: { code: 'SIGNUP_DRAFT_EXISTS', email: 'a@b.com', signup_draft: { step: 'company', path: 'buy', payload: { form: { first_name: 'Sam' } } } } } } });
  return r && r.email === 'a@b.com' && r.draft?.step === 'company' && r.draft?.payload?.form?.first_name === 'Sam';
})());
t('draft resume label names the step', f.draftResumeLabel({ step: 'payment', path: 'buy', payload: {} }) === 'payment' && f.draftResumeLabel({ step: 'company', path: 'buy', payload: {} }) === 'your company address');
t('draft message is not an exists reason', f.existsReason('You already started signing up with this email. Continue where you left off, or start fresh.') === null && f.existsReason('Email Already Exists.') === 'email');
t('readSignupNumberIncompletePayload recognises no-number paid signup', (() => {
  const r = f.readSignupNumberIncompletePayload({ response: { data: { code: 'SIGNUP_NUMBER_INCOMPLETE', message: 'Signup number incomplete. Choose your main number to finish.', data: { code: 'SIGNUP_NUMBER_INCOMPLETE', email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p', token: 't' } } } });
  return r && r.email === 'a@b.com' && r.token === 't';
})());
t('number-incomplete message is not an exists reason', f.existsReason('Signup number incomplete. Choose your main number to finish.') === null && f.existsReason('You still have a pending signup. Please complete that.') === null);
t('readSignupCredentialsIncompletePayload recognises missing login email', (() => {
  const r = f.readSignupCredentialsIncompletePayload({ response: { data: { code: 'SIGNUP_CREDENTIALS_INCOMPLETE', message: 'Signup incomplete. Login details were not sent yet. Continue to finish.', data: { code: 'SIGNUP_CREDENTIALS_INCOMPLETE', email: 'a@b.com', uuid: 'u', company_uuid: 'c', plan_uuid: 'p', token: 't' } } } });
  const p = f.credentialsIncompleteAsDraftPrompt(r);
  return r && r.email === 'a@b.com' && p && p.credentialsResume && p.credentialsResume.token === 't';
})());
t('credentials-incomplete message is not an exists reason', f.existsReason('Signup incomplete. Login details were not sent yet. Continue to finish.') === null);
console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
