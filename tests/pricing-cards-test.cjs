/* The pricing page's decisions, without a browser.
 *   npx esbuild src/lib/pricing-cards.ts --format=cjs --outfile=tests/pricing-cards.build.cjs
 *   node tests/pricing-cards-test.cjs */
const f = require('./pricing-cards.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const cost = (m, y, yd) => [{ type: 'MONTHLY', original_price: m, discount_enabled: false, discount_price: 0 }, { type: 'QUARTERLY', original_price: m * 3 }, { type: 'YEARLY', original_price: y, discount_enabled: yd !== undefined, discount_price: yd || 0, discount: yd ? 25 : 0 }];
const us = [{ country_name: 'Canada' }, { country_name: 'United States' }];
const basic = { uuid: 'b', plan_name: 'Basic', licenses: null, trial_period: null, free_calls: 0, free_sms: 0, cost: cost(0, 0), call_countries: us };
const starter = { uuid: 's', plan_name: 'Starter', licenses: 5, trial_period: 0, free_calls: 1000, free_sms: 100, free_storage: '5.00', did_number_type: ['Local', 'Mobile', 'Toll Free'], cost: cost(18, 216, 162), call_countries: us };
const pro = { uuid: 'p', plan_name: 'Professional', licenses: 50, trial_period: 14, free_calls: 999999999, free_sms: 500, free_storage: '25.00', cost: cost(30, 360, 270), call_countries: us };
const ultimate = { uuid: 'u', plan_name: 'Ultimate', licenses: 3000, trial_period: 0, free_calls: 999999999, free_sms: 1000, did_count: 4, credits: '20.0000', cost: cost(2, 24, 378), call_countries: us };
console.log('  --- prices ---');
let v = f.priceView(pro, 'MONTHLY');
t('monthly is the list price', v.kind === 'priced' && v.perMonth === 30 && v.perYear === null && v.savePct === null);
v = f.priceView(pro, 'YEARLY');
t('annual is the discounted year per month', v.kind === 'priced' && v.perMonth === 22.5 && v.perYear === 270 && v.listPerMonth === 30 && v.savePct === 25);
t('starter annual', f.priceView(starter, 'YEARLY').perMonth === 13.5);
t('basic is free', f.priceView(basic, 'MONTHLY').kind === 'free' && f.priceView(basic, 'YEARLY').kind === 'free');
t('the broken ultimate record becomes a quote, both cycles', f.priceView(ultimate, 'MONTHLY').kind === 'quote' && f.priceView(ultimate, 'YEARLY').kind === 'quote');
t('a year cheaper than a month is a quote', f.priceView({ uuid: 'x', plan_name: 'X', cost: cost(50, 40) }, 'MONTHLY').kind === 'quote');
t('a DISCOUNTED year cheaper than a month is a quote too', f.priceView({ uuid: 'x', plan_name: 'X', cost: cost(2, 24, 1) }, 'YEARLY').kind === 'quote' && f.priceView({ uuid: 'x', plan_name: 'X', cost: cost(2, 24, 1) }, 'MONTHLY').kind === 'quote');
t('a plain discounted year is still a price', f.priceView({ uuid: 'x', plan_name: 'X', cost: cost(30, 360, 270) }, 'YEARLY').perMonth === 22.5);
t('no record at all is a quote', f.priceView({ uuid: 'x', plan_name: 'X' }, 'MONTHLY').kind === 'quote');
t('annual without a yearly price falls back to monthly billing', f.priceView({ uuid: 'x', plan_name: 'X', cost: [{ type: 'MONTHLY', original_price: 10 }] }, 'YEARLY').cycle === 'MONTHLY');
t('save up to 25%', f.maxSavingPct([basic, starter, pro, ultimate]) === 25);
t('money prints cents only when needed', f.money(30) === '$30' && f.money(22.5) === '$22.50' && f.money(1350) === '$1,350');
console.log('  --- words ---');
t('seats', f.seatLine(starter) === 'Up to 5 users' && f.seatLine(ultimate) === 'Up to 3,000 users' && f.seatLine(basic) === 'Unlimited users');
let b = f.bullets(pro);
t('pro bullets say unlimited calling', b[0] === 'Unlimited calling in Canada and United States, per user' && b.includes('500 texts a month, per user') && b.includes('25 GB recording storage'));
b = f.bullets(starter);
t('starter bullets say the minutes and the number types', b[0] === '1,000 calling minutes a month in Canada and United States, per user' && b.includes('Local, mobile, toll-free numbers'));
b = f.bullets(basic);
t('basic bullets say pay as you go', b[0] === 'No monthly fee, no seat charge' && b[1].startsWith('Pay per number'));
t('ultimate bullets say numbers and credit', f.bullets(ultimate).includes('4 phone numbers included') && f.bullets(ultimate).includes('$20 calling credit to start'));
console.log('  --- order and badge ---');
t('cheapest first, quote last', f.orderPlans([ultimate, pro, starter, basic]).map((p) => p.uuid).join() === 'b,s,p,u');
t('the trial plan is the popular one', f.popularUuid([basic, starter, pro, ultimate]) === 'p');
t('without a trial the dearest priced plan is popular', f.popularUuid([basic, starter, { ...pro, trial_period: 0 }]) === 'p');
console.log('  --- the admin controls ---');
t('a plan switched off the page is not listed', f.orderPlans([basic, { ...starter, show_on_pricing: 0 }, pro]).map((p) => p.uuid).join() === 'b,p');
t('missing flag means shown', f.shownOnPricing(basic) === true && f.shownOnPricing({ ...basic, show_on_pricing: '1' }) === true && f.shownOnPricing({ ...basic, show_on_pricing: 0 }) === false);
t('admin position wins, unpositioned go after, cheapest first among them', f.orderPlans([{ ...basic, sort_order: 0 }, { ...starter, sort_order: 2 }, { ...pro, sort_order: 1 }, ultimate]).map((p) => p.uuid).join() === 'p,s,b,u');
t('the admin badge beats the trial heuristic', f.popularUuid([basic, { ...starter, is_popular: 1 }, pro]) === 's' && f.popularUuid([basic, starter, pro]) === 'p');
t('admin bullets replace the written ones', f.bullets({ ...pro, pricing_bullets: [' Hold queues ', '', 'Open API'] }).join('|') === 'Hold queues|Open API' && f.bullets({ ...pro, pricing_bullets: [] })[0].startsWith('Unlimited calling'));
t('the rung badge is dropped when the name already ends with it', f.tierBadge({ plan_name: 'Contact centre Essentials', tier: 'Essentials' }) === null && f.tierBadge({ plan_name: 'Professional', tier: 'Professional' }) === null && f.tierBadge({ plan_name: 'Ultimate', tier: 'Premium' }) === 'Premium' && f.tierBadge({ plan_name: 'Basic', tier: '' }) === null);
console.log('  --- buttons ---');
t('new flow by default', f.signupBase(null, true) === '/get-started' && f.signupBase(undefined, true) === '/get-started');
t('old flow stays a backup', f.signupBase('off', true) === '/sign-up' && f.signupBase('on', false) === '/get-started');
let c = f.ctasFor(pro, 'YEARLY', '/get-started');
t('pro: buy now + 14 day trial into the new flow', c.primary.label === 'Buy now' && c.primary.href === '/get-started?planId=p&isTrial=false' && c.trial.label === 'Try free for 14 days' && c.trial.href === '/get-started?planId=p&isTrial=true');
c = f.ctasFor(starter, 'MONTHLY', '/get-started');
t('starter: buy now, no trial, says so', c.primary.label === 'Buy now' && c.trial === null && c.note === 'No free trial on this plan.');
c = f.ctasFor(basic, 'MONTHLY', '/get-started');
t('basic: get started', c.primary.label === 'Get started' && c.primary.href === '/get-started?planId=b&isTrial=false');
c = f.ctasFor(ultimate, 'MONTHLY', '/get-started');
t('quote: talk to sales through the older form', c.primary.label === 'Talk to sales' && c.primary.href === '/sign-up?planId=custom&isTrial=false' && c.trial === null);
t('uuid is url-encoded', f.signupHref('/get-started', 'a b', true) === '/get-started?planId=a%20b&isTrial=true');

/* ---------------------------------------------------------------------------
   Product lines and billing models. The six columns are the contract in
   /root/AGENT-SYNC/signup-v2/PRODUCT-LINES-SYNC.md; the fixtures below carry
   them exactly as the API will return them.
   --------------------------------------------------------------------------- */
const seatPlan = { uuid: 'cc1', plan_name: 'Essentials', product_line: 'SUPPORT', tier: 'Essentials', tier_rank: 0, billing_model: 'PER_SEAT', min_seats: 3, licenses: 100, trial_period: 14, free_calls: 999999999, free_sms: 500, cost: cost(65, 780, 585), call_countries: us };
const seatPlan2 = { uuid: 'cc2', plan_name: 'Advanced', product_line: 'SUPPORT', tier: 'Advanced', tier_rank: 1, billing_model: 'PER_SEAT', min_seats: 3, licenses: 200, trial_period: 0, cost: cost(95, 1140, 855), call_countries: us };
const quotePlan = { uuid: 'cc9', plan_name: 'Enterprise', product_line: 'SUPPORT', tier: 'Enterprise', tier_rank: 9, billing_model: 'QUOTE', cost: cost(0, 0), call_countries: us };
const poolPlan = { uuid: 'ai1', plan_name: 'Answer', product_line: 'AI', tier: 'Starter', tier_rank: 0, billing_model: 'POOL', pool_size: 1000, licenses: 0, min_seats: 1, free_sms: 200, cost: cost(49, 588, 441), call_countries: us };
const sellPlan = { uuid: 'sd1', plan_name: 'Dialer', product_line: 'SELL', tier: 'Starter', tier_rank: 0, billing_model: 'PER_SEAT', licenses: 25, cost: cost(40, 480), call_countries: us };

console.log('  --- product lines ---');
t('the four products keep our words', f.PRODUCT_NAME.BUSINESS === 'Business phone' && f.PRODUCT_NAME.SUPPORT === 'Contact centre' && f.PRODUCT_NAME.SELL === 'Sell' && f.PRODUCT_NAME.AI === 'AI agents');
t('an unlabelled record is a business phone plan', f.productOf(pro) === 'BUSINESS' && f.productOf({ ...pro, product_line: null }) === 'BUSINESS' && f.productOf({ ...pro, product_line: 'nonsense' }) === 'BUSINESS');
t('the record\'s product wins', f.productOf(seatPlan) === 'SUPPORT' && f.productOf(poolPlan) === 'AI' && f.productOf({ ...sellPlan, product_line: 'sell' }) === 'SELL');
t('a slug opens a tab, in either spelling', f.productFromSlug('contact-centre') === 'SUPPORT' && f.productFromSlug('contact-center') === 'SUPPORT' && f.productFromSlug('AI-Agent') === 'AI' && f.productFromSlug('rubbish') === null && f.productFromSlug(null) === null);
t('only products with a visible plan get a tab', f.visibleProducts([pro, { ...seatPlan, show_on_pricing: 0 }]).join() === 'BUSINESS'
  && f.visibleProducts([]).join() === '');
t('Contact centre is never a tab on the public page - existing companies keep it, new ones buy Support',
  f.visibleProducts([pro, seatPlan, poolPlan]).join() === 'BUSINESS,AI' && f.visibleProducts([seatPlan]).join() === '');
t('once Support has a plan it takes the slot, and Contact centre leaves the page',
  f.visibleProducts([pro, seatPlan, poolPlan, { ...seatPlan, uuid: 'cx1', product_line: 'CX' }]).join() === 'BUSINESS,CX,AI'
  && f.visibleProducts([{ ...seatPlan, product_line: 'CX' }]).join() === 'CX');
t('a Support plan the admin hid does not make a tab', f.visibleProducts([pro, { ...seatPlan, uuid: 'cx2', product_line: 'CX', show_on_pricing: 0 }]).join() === 'BUSINESS');
t('plans are grouped by product, rung first', f.orderPlans([quotePlan, poolPlan, seatPlan2, seatPlan, pro]).map((p) => p.uuid).join() === 'p,cc1,cc2,cc9,ai1');
t('one product at a time, in card order', f.plansForProduct([quotePlan, seatPlan2, seatPlan, pro], 'SUPPORT').map((p) => p.uuid).join() === 'cc1,cc2,cc9');
t('the tab in the url wins', f.initialProduct('sales-dialer', null, [pro, sellPlan]) === 'SELL');
t('a planId deep link opens that plan\'s tab', f.initialProduct(null, 'nope', [pro, seatPlan]) === 'BUSINESS'
  && f.initialProduct(null, 'p', [pro, seatPlan]) === 'BUSINESS');
t('a Contact centre link, by slug or by planId, lands on Support when Support is there',
  f.initialProduct(null, 'cc1', [pro, seatPlan, { ...seatPlan, uuid: 'cx1', product_line: 'CX' }]) === 'CX'
  && f.initialProduct('contact-centre', null, [pro, seatPlan, { ...seatPlan, uuid: 'cx1', product_line: 'CX' }]) === 'CX'
  && f.initialProduct(null, 'cc1', [pro, seatPlan]) === 'BUSINESS');
t('business phone by default, and the first tab there is one when there is no business plan', f.initialProduct(null, null, [pro, seatPlan]) === 'BUSINESS' && f.initialProduct(null, null, [seatPlan, poolPlan]) === 'AI');
t('a tab asked for but empty falls back', f.initialProduct('ai-agent', null, [pro, seatPlan]) === 'BUSINESS');
t('the grid is as wide as the plans need, no wider', [1, 2, 3, 4].map((n) => f.cardColumns(n, 4)).join() === '1,2,3,4');
t('five plans go three and two, not four and one', f.cardColumns(5, 4) === 3 && f.cardColumns(6, 4) === 3 && f.cardColumns(7, 4) === 4 && f.cardColumns(8, 4) === 4 && f.cardColumns(9, 4) === 3);
t('a narrow screen is capped at two', f.cardColumns(3, 2) === 2 && f.cardColumns(1, 2) === 1 && f.cardColumns(0, 4) === 1);

console.log('  --- the three billing models ---');
t('per seat is the default', f.billingModelOf(pro) === 'PER_SEAT' && f.billingModelOf({ ...pro, billing_model: 'pool' }) === 'POOL' && f.billingModelOf(quotePlan) === 'QUOTE');
t('a quoted plan prints no price on either cycle', f.priceView(quotePlan, 'MONTHLY').kind === 'quote' && f.priceView({ ...pro, billing_model: 'QUOTE' }, 'YEARLY').kind === 'quote');
t('a quoted plan goes to the sales form', f.ctasFor(quotePlan, 'MONTHLY', '/get-started').primary.href === '/sign-up?planId=custom&isTrial=false');
t('a pool plan buys like any other plan', f.ctasFor(poolPlan, 'MONTHLY', '/get-started').primary.href === '/get-started?planId=ai1&isTrial=false');
t('a pool price is the pool, not a seat', f.priceCadence(poolPlan, f.priceView(poolPlan, 'MONTHLY')) === 'a month, billed monthly'
  && f.priceCadence(poolPlan, f.priceView(poolPlan, 'MONTHLY')).includes('user') === false);
t('a per-seat price says per user', f.priceCadence(seatPlan, f.priceView(seatPlan, 'MONTHLY')) === 'per user / month, billed monthly'
  && f.priceCadence(seatPlan, f.priceView(seatPlan, 'YEARLY')) === 'per user / month, billed annually ($585 a year)');
t('a quoted plan has no cadence to print', f.priceCadence(quotePlan, f.priceView(quotePlan, 'MONTHLY')) === 'Priced for your team, on a quote');
t('a pool says what it includes', f.poolLine(poolPlan) === '1,000 conversations a month' && f.poolLine(pro) === null && f.poolLine({ ...poolPlan, pool_size: 1 }) === '1 conversation a month');
t('the seat line never claims users for a pool', f.seatLine(poolPlan) === '1,000 conversations a month' && f.seatLine(quotePlan) === 'Sized with you' && f.seatLine(seatPlan) === 'Up to 100 users');
t('a minimum only shows when it is more than one', f.minSeatsLine(seatPlan) === 'From 3 users' && f.minSeatsLine(pro) === null && f.minSeatsLine({ ...poolPlan, min_seats: 5 }) === null);
t('the tier name comes off the record', f.tierLabel(seatPlan) === 'Essentials' && f.tierLabel(pro) === null);
t('the rung label is dropped when the name already carries it', f.tierBadge(seatPlan2) === null && f.tierBadge({ ...seatPlan2, plan_name: 'Contact centre Advanced' }) === null && f.tierBadge({ ...seatPlan2, plan_name: 'Ultimate' }) === 'Advanced' && f.tierBadge(pro) === null);
t('a pool bullet is the company\'s, not per user', f.bullets(poolPlan)[0] === '1,000 conversations a month, shared across the company' && f.bullets(poolPlan).some((b) => b.includes('per user')) === false);
t('a quoted card stays quiet and promises no ticks', f.bullets(quotePlan).length === 3 && f.bullets(quotePlan).join(' ').includes('$') === false);
t('a quoted plan is left out of the saving pill', f.maxSavingPct([quotePlan, seatPlan]) === 25 && f.maxSavingPct([quotePlan]) === 0);

/* ---------------------------------------------------------------------------
   The AI agent category, sold on a quote.

   The reference product publishes no price and no tiers for its AI agent; ours
   has two per-seat plans and a quoted one. These cases pin the shape the page
   takes when the category becomes a single quoted card - which is a shape no
   tab has ever had before, because every other ladder has something priced in
   it - and they pin the words, because a quoted card's bullets are the only
   lines on this page that are written rather than read off a record.
   --------------------------------------------------------------------------- */
console.log('  --- the AI agent category ---');
const aiVoice = { uuid: 'aiv', plan_name: 'AI voice agent', product_line: 'AI', tier: 'AI voice agent', tier_rank: 1, billing_model: 'PER_SEAT', min_seats: 1, licenses: 500, ai_call_free_minutes: 100, cost: cost(45, 540, 459), call_countries: us };
const aiChat = { uuid: 'aic', plan_name: 'AI chat agent', product_line: 'AI', tier: 'AI chat agent', tier_rank: 2, billing_model: 'PER_SEAT', min_seats: 1, licenses: 500, ai_message_free_reply: 1000, cost: cost(25, 300, 255), call_countries: us };
const aiQuote = { uuid: 'ais', plan_name: 'AI agent', product_line: 'AI', tier: 'AI agent', tier_rank: 3, billing_model: 'QUOTE', min_seats: 1, cost: cost(0, 0), call_countries: us };

t('a quoted AI plan prints no price on either cycle',
  f.priceView(aiQuote, 'MONTHLY').kind === 'quote' && f.priceView(aiQuote, 'YEARLY').kind === 'quote');
t('its only button is Talk to sales, and there is no trial beside it',
  f.ctasFor(aiQuote, 'MONTHLY', '/get-started').primary.label === 'Talk to sales'
  && f.ctasFor(aiQuote, 'MONTHLY', '/get-started').primary.href === f.TALK_TO_SALES_PATH
  && f.ctasFor(aiQuote, 'MONTHLY', '/get-started').trial === null);
t('it is sized rather than seat-capped', f.seatLine(aiQuote) === 'Sized with you' && f.priceCadence(aiQuote, f.priceView(aiQuote, 'MONTHLY')) === 'Priced for your team, on a quote');
t('a lone quoted card gets no "Most popular" badge, because nothing is priced to compare it with',
  f.popularUuid([aiQuote]) === null);
t('the category still opens from its own slug and its own tab',
  f.initialProduct('ai-agent', null, [pro, aiQuote]) === 'AI'
  && f.plansForProduct([aiQuote, aiVoice, aiChat], 'AI').map((p) => p.uuid).join() === 'aiv,aic,ais');
t('hiding the two priced AI plans leaves the quoted one as the whole category',
  f.plansForProduct([{ ...aiVoice, show_on_pricing: 0 }, { ...aiChat, show_on_pricing: 0 }, aiQuote], 'AI').map((p) => p.uuid).join() === 'ais'
  && f.visibleProducts([pro, { ...aiVoice, show_on_pricing: 0 }, { ...aiChat, show_on_pricing: 0 }, aiQuote]).join() === 'BUSINESS,AI');

console.log('  --- the billing switch has to have something to switch ---');
t('a tab with a priced plan keeps the switch', f.showsBillingSwitch([pro]) === true && f.showsBillingSwitch([aiVoice, aiChat, aiQuote]) === true);
t('a tab of nothing but quoted cards does not draw one', f.showsBillingSwitch([aiQuote]) === false);
t('nor does a tab of nothing at all, or one that is free either way', f.showsBillingSwitch([]) === false && f.showsBillingSwitch([basic]) === false);
t('and the saving pill has nothing to be a saving on', f.maxSavingPct([aiQuote]) === 0);

console.log('  --- what a quoted AI card says ---');
const aiPoints = f.bullets(aiQuote);
t('the AI category has lines of its own, not the enterprise ones', aiPoints.length === 4 && aiPoints !== f.bullets(quotePlan) && aiPoints[0].startsWith('An agent set up on your own documents'));
t('a quoted plan in any other line keeps the three it had', f.bullets(quotePlan).length === 3 && f.bullets({ ...quotePlan, product_line: 'SELL' }).length === 3);
const aiWords = aiPoints.join(' ').toLowerCase();
t('no bullet promises a capability the runtime cannot honour today',
  /call|voice|telegram|recording|transcript|credit/.test(aiWords) === false);
t('no bullet prints a price, because the card has none', aiWords.includes('$') === false);
t('the metering is the promise, and it is the one we can keep', aiWords.includes('metered at your contract rate'));
t('the admin can still overrule every line from the record',
  f.bullets({ ...aiQuote, pricing_bullets: ['Only this'] }).join('|') === 'Only this');

console.log('  --- the copy under the tab strip ---');
t('the AI blurb no longer says the agent answers calls',
  /call/i.test(f.PRODUCT_BLURB.AI) === false && f.PRODUCT_BLURB.AI.includes('web chat'));
t('the other three blurbs are untouched',
  f.PRODUCT_BLURB.BUSINESS.startsWith('Calls, texts and meetings')
  && f.PRODUCT_BLURB.SUPPORT.startsWith('Queues, routing')
  && f.PRODUCT_BLURB.SELL.startsWith('Outbound calling campaigns'));
t('only the quoted category explains what replaces a price',
  typeof f.PRODUCT_NOTE.AI === 'string' && f.PRODUCT_NOTE.AI.includes('quote')
  && f.PRODUCT_NOTE.BUSINESS === undefined && f.PRODUCT_NOTE.SUPPORT === undefined && f.PRODUCT_NOTE.SELL === undefined);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
