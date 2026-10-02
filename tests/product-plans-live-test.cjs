/* The in-app Plans & pricing screen's catalogue, without a browser.
 *   npx esbuild src/lib/product-plans.ts --format=cjs --outfile=tests/product-plans.build.cjs --bundle --platform=node
 *   npx esbuild src/lib/product-plans-live.ts --format=cjs --outfile=tests/product-plans-live.build.cjs --bundle --platform=node
 *   node tests/product-plans-live-test.cjs
 *
 * Two sets of rows are used, on purpose:
 *
 *   product-plans-live-fixture.json is the real GET /api/plan/list response,
 *   captured whole (ids and timestamps kept, since the screen keys cards on
 *   the uuid). It proves the mapper survives the records as they actually are
 *   on the day it is run, whatever ladder is seeded into them.
 *
 *   The rows built by hand below are the four ladders in the shape the
 *   contract specifies — the product-line columns of
 *   /root/AGENT-SYNC/signup-v2/PRODUCT-LINES-SYNC.md, carrying the catalogue's
 *   own tier names. They pin the editorial merge itself, which must not depend
 *   on what happens to be seeded today.
 */
const f = require('./product-plans-live.build.cjs');
const cat = require('./product-plans.build.cjs');
const liveRows = require('./product-plans-live-fixture.json');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* A record's four cost rows, as the API returns them. */
const cost = (m, y, yd) => [
  { type: 'MONTHLY', original_price: m, discount_enabled: false, discount_price: 0 },
  { type: 'QUARTERLY', original_price: m * 3 },
  { type: 'SIX_MONTH', original_price: m * 6 },
  { type: 'YEARLY', original_price: y, discount_enabled: yd !== undefined, discount_price: yd || 0 },
];
const us = [{ country_name: 'Canada' }, { country_name: 'United States' }];

/* One plan record. Everything the mapper reads, nothing it does not. */
const plan = (o) => ({
  uuid: o.uuid,
  plan_name: o.plan_name || o.tier,
  description: o.description || null,
  product_line: o.product_line,
  tier: o.tier,
  tier_rank: o.rank,
  billing_model: o.model || 'PER_SEAT',
  pool_size: o.pool_size ?? null,
  min_seats: o.min_seats ?? 1,
  is_popular: o.popular ? 1 : 0,
  show_on_pricing: o.hidden ? 0 : 1,
  sort_order: 0,
  licenses: o.licenses ?? 100,
  trial_period: o.trial ?? 0,
  free_calls: o.free_calls ?? 999999999,
  free_sms: o.free_sms ?? 500,
  free_storage: o.free_storage ?? '25.00',
  did_count: 0,
  credits: 0,
  call_countries: us,
  cost: o.cost || cost(o.monthly ?? 0, (o.monthly ?? 0) * 12, o.yearly),
});

/* The catalogue's own ladders, as records. 15% off the year, as the file's
   ANNUAL_DISCOUNT always said — except Standard, whose year is deliberately
   NOT 15% off so a multiplier and the record cannot both be right. */
const LADDER = [
  plan({ uuid: 'b1', product_line: 'BUSINESS', tier: 'Basic', rank: 1, monthly: 0, description: 'No monthly fee. Pay for the numbers you keep and the calls you make.', free_calls: 0, free_sms: 0, free_storage: '0.00', licenses: null }),
  plan({ uuid: 'b2', product_line: 'BUSINESS', tier: 'Standard', rank: 2, monthly: 20, yearly: 200, min_seats: 1 }),
  plan({ uuid: 'b3', product_line: 'BUSINESS', tier: 'Pro', rank: 3, monthly: 32, yearly: 326.4, min_seats: 3, popular: true }),
  plan({ uuid: 'b4', product_line: 'BUSINESS', tier: 'Enterprise', rank: 4, model: 'QUOTE', monthly: 25, cost: cost(25, 300, 17.99), min_seats: 25 }),
  plan({ uuid: 's1', product_line: 'SUPPORT', tier: 'Essentials', rank: 1, monthly: 65, yearly: 663, min_seats: 3 }),
  plan({ uuid: 's2', product_line: 'SUPPORT', tier: 'Advanced', rank: 2, monthly: 95, yearly: 969, min_seats: 3, popular: true }),
  plan({ uuid: 's3', product_line: 'SUPPORT', tier: 'Premium', rank: 3, monthly: 125, yearly: 1275, min_seats: 5 }),
  plan({ uuid: 'd1', product_line: 'SELL', tier: 'Essentials', rank: 1, model: 'QUOTE', min_seats: 3 }),
  plan({ uuid: 'd2', product_line: 'SELL', tier: 'Advanced', rank: 2, model: 'QUOTE', min_seats: 3, popular: true }),
  plan({ uuid: 'd3', product_line: 'SELL', tier: 'Premium', rank: 3, model: 'QUOTE', min_seats: 5 }),
  plan({ uuid: 'a1', product_line: 'AI', tier: 'AI voice agent', rank: 1, monthly: 45, yearly: 459 }),
  plan({ uuid: 'a2', product_line: 'AI', tier: 'AI chat agent', rank: 2, monthly: 25, yearly: 255, popular: true }),
];

const built = f.productsFromPlans(LADDER);
const byId = (id) => built.find((p) => p.id === id);
const tierOf = (productId, name) => (byId(productId) || { tiers: [] }).tiers.find((x) => x.name === name);
const edTier = (productId, name) =>
  (cat.PRODUCTS.find((p) => p.id === productId) || { tiers: [] }).tiers.find((x) => x.name === name);

/* Both bundles inline their own copy of the catalogue, so a rebuild of one and
   not the other produces a pile of failures that look like a broken merge and
   are really a stale file. Checked first, and said in words. */
const fs = require('fs');
const path = require('path');
const fresh = (built, src) =>
  fs.statSync(path.join(__dirname, built)).mtimeMs >= fs.statSync(path.join(__dirname, '..', src)).mtimeMs;
console.log('  --- the bundles under test ---');
t('both bundles are newer than their sources (if this fails, rerun the two esbuild lines at the top of this file)',
  fresh('product-plans.build.cjs', 'src/lib/product-plans.ts')
  && fresh('product-plans-live.build.cjs', 'src/lib/product-plans.ts')
  && fresh('product-plans-live.build.cjs', 'src/lib/product-plans-live.ts'));

/* The hand-built ladder above claims to carry the catalogue's own tier names.
   If somebody renames a tier in the catalogue, that claim stops being true and
   half the merge cases below would fail for a reason that has nothing to do
   with the merge — so it is checked first, by name, and says so plainly. */
console.log('  --- the ladder these cases are built on ---');
const CATALOGUE_TIERS = { 'business-phone': ['Standard', 'Pro', 'Enterprise'], 'contact-centre': ['Essentials', 'Advanced', 'Premium'], dialer: ['Essentials', 'Advanced', 'Premium'], 'ai-agent': ['AI voice agent', 'AI chat agent'] };
for (const [id, names] of Object.entries(CATALOGUE_TIERS)) {
  const have = (cat.PRODUCTS.find((p) => p.id === id) || { tiers: [] }).tiers.map((x) => x.name);
  t(`the catalogue still has ${id}: ${names.join(', ')}`, names.every((n) => have.includes(n)));
}

console.log('  --- the products, and their order ---');
t('four products, in the contract\'s order', built.map((p) => p.id).join() === 'business-phone,sell,contact-centre,ai-agent');
t('the customer-facing names are ours', built.map((p) => p.name).join() === 'Business phone,Sell,Contact centre,AI agents');
t('a product with no visible plan disappears', f.productsFromPlans(LADDER.filter((p) => p.product_line !== 'SELL')).map((p) => p.id).join() === 'business-phone,contact-centre,ai-agent');
t('a product whose every plan is switched off the page disappears too', f.productsFromPlans(LADDER.map((p) => (p.product_line === 'AI' ? { ...p, show_on_pricing: 0 } : p))).map((p) => p.id).join() === 'business-phone,sell,contact-centre');
t('no records at all means no products, not a crash', f.productsFromPlans([]).length === 0 && f.productsFromPlans(null).length === 0 && f.productsFromPlans([null, {}, 'x']).length === 0);
t('tiers come out in ladder order', byId('business-phone').tiers.map((x) => x.name).join() === 'Basic,Standard,Pro,Enterprise'
  && byId('contact-centre').tiers.map((x) => x.name).join() === 'Essentials,Advanced,Premium'
  && byId('sell').tiers.map((x) => x.name).join() === 'Essentials,Advanced,Premium'
  && byId('ai-agent').tiers.map((x) => x.name).join() === 'AI voice agent,AI chat agent');
t('the rung name is the tier, and the card is keyed on the record', tierOf('business-phone', 'Pro').id === 'b3' && tierOf('ai-agent', 'AI chat agent').id === 'a2');
t('a record with no tier name falls back to the plan name', f.productsFromPlans([plan({ uuid: 'z', plan_name: 'Something new', tier: null, product_line: 'BUSINESS', rank: 9, monthly: 5 })])[0].tiers[0].name === 'Something new');

console.log('  --- prices come from the record ---');
t('the monthly price is the record\'s', tierOf('business-phone', 'Standard').monthlyPerSeat === 20 && tierOf('contact-centre', 'Premium').monthlyPerSeat === 125 && tierOf('ai-agent', 'AI voice agent').monthlyPerSeat === 45);
t('a free plan is zero, which is a fact, not a missing answer', tierOf('business-phone', 'Basic').monthlyPerSeat === 0);
t('a QUOTE tier has no price, whatever its cost rows still say', tierOf('business-phone', 'Enterprise').monthlyPerSeat === null && tierOf('business-phone', 'Enterprise').annualPrice === null
  && byId('sell').tiers.every((x) => x.monthlyPerSeat === null));
t('the minimum comes from min_seats', tierOf('business-phone', 'Standard').minimumSeats === 1 && tierOf('business-phone', 'Pro').minimumSeats === 3 && tierOf('business-phone', 'Enterprise').minimumSeats === 25 && tierOf('contact-centre', 'Premium').minimumSeats === 5);
t('recommended follows is_popular, and only that', tierOf('business-phone', 'Pro').recommended === true
  && byId('business-phone').tiers.filter((x) => x.recommended).length === 1
  && tierOf('contact-centre', 'Advanced').recommended === true
  && tierOf('sell', 'Advanced').recommended === true
  && tierOf('ai-agent', 'AI chat agent').recommended === true
  && tierOf('contact-centre', 'Essentials').recommended === undefined);
t('nothing is badged when no record is flagged', f.productsFromPlans(LADDER.map((p) => ({ ...p, is_popular: 0 }))).every((p) => p.tiers.every((x) => x.recommended === undefined)));

console.log('  --- the year is the record\'s own figure, not a multiplier ---');
const standard = tierOf('business-phone', 'Standard');
t('the annual price is read off the record', standard.annualPrice === 200);
t('and it is NOT the flat 15% the catalogue assumes', cat.annualPerSeat(20) === 204 && standard.annualPrice !== cat.annualPerSeat(20));
t('a record with the catalogue discount agrees with it', tierOf('contact-centre', 'Essentials').annualPrice === 663 && cat.annualPerSeat(65) === 663);
t('the saving on the control is worked out from the records', f.annualSavingPct(byId('contact-centre')) === 15 && f.annualSavingPct(byId('ai-agent')) === 15);
t('the best saving in the product wins', f.annualSavingPct(byId('business-phone')) === 17);
t('a product with nothing to save promises nothing', f.annualSavingPct(byId('sell')) === 0 && f.annualSavingPct(null) === 0);
const flatYear = f.productsFromPlans([plan({ uuid: 'y', product_line: 'BUSINESS', tier: 'Standard', rank: 2, monthly: 10, cost: cost(10, 120) })]);
t('a year that is twelve months is a real price with no saving', flatYear[0].tiers[0].annualPrice === 120 && f.annualSavingPct(flatYear[0]) === 0);
const noYear = f.productsFromPlans([plan({ uuid: 'n', product_line: 'BUSINESS', tier: 'Standard', rank: 2, monthly: 10, cost: [{ type: 'MONTHLY', original_price: 10 }] })]);
t('a record with no yearly row says so with null, not with a guess', noYear[0].tiers[0].annualPrice === null);
t('null means the record has no year; the flat discount only covers a tier that never had one', f.tierAnnual(noYear[0].tiers[0], cat.annualPerSeat) === null
  && f.tierAnnual(standard, cat.annualPerSeat) === 200
  && f.tierAnnual(edTier('business-phone', 'Standard'), cat.annualPerSeat) === cat.annualPerSeat(edTier('business-phone', 'Standard').monthlyPerSeat));

console.log('  --- the editorial writing survives ---');
t('business phone: who and features are the file\'s, word for word', same(tierOf('business-phone', 'Standard').features, edTier('business-phone', 'Standard').features)
  && tierOf('business-phone', 'Standard').who === edTier('business-phone', 'Standard').who
  && same(tierOf('business-phone', 'Pro').features, edTier('business-phone', 'Pro').features)
  && same(tierOf('business-phone', 'Enterprise').features, edTier('business-phone', 'Enterprise').features));
t('contact centre: the same, matched on the rung name', same(tierOf('contact-centre', 'Essentials').features, edTier('contact-centre', 'Essentials').features)
  && same(tierOf('contact-centre', 'Advanced').features, edTier('contact-centre', 'Advanced').features)
  && tierOf('contact-centre', 'Premium').who === edTier('contact-centre', 'Premium').who);
t('the dialer and the AI agent keep theirs too', same(tierOf('sell', 'Advanced').features, edTier('dialer', 'Advanced').features)
  && same(tierOf('ai-agent', 'AI chat agent').features, edTier('ai-agent', 'AI chat agent').features));
/* Read off the file rather than typed in, so somebody editing the catalogue's
   wording gets a fair test rather than a red one. */
const buildLines = (tier) => tier.features.filter((x) => x.readiness === 'build').map((x) => x.label);
const detailed = (tier) => tier.features.filter((x) => !!x.detail);
t('every line still being built keeps its "Coming" mark', ['Standard', 'Pro', 'Enterprise'].every((n) =>
  same(buildLines(tierOf('business-phone', n)), buildLines(edTier('business-phone', n))))
  && buildLines(tierOf('business-phone', 'Standard')).length > 0);
t('a detail under a line survives as well', same(detailed(tierOf('business-phone', 'Standard')), detailed(edTier('business-phone', 'Standard')))
  && detailed(tierOf('business-phone', 'Standard')).length > 0);
t('"everything in X" names a rung this page shows', tierOf('business-phone', 'Pro').builtOn === 'Standard'
  && tierOf('contact-centre', 'Advanced').builtOn === 'Essentials'
  && tierOf('contact-centre', 'Essentials').builtOn === 'Business phone Pro'
  && tierOf('business-phone', 'Basic').builtOn === undefined);
t('the product summary and note are the file\'s', byId('contact-centre').note === cat.PRODUCTS.find((p) => p.id === 'contact-centre').note
  && byId('sell').summary === cat.PRODUCTS.find((p) => p.id === 'dialer').summary);
t('the dialer\'s per-minute rates ride along with it', byId('sell').usage.length === 2 && byId('sell').includedMinutesPerSeat === 2000
  && byId('business-phone').usage === undefined);
t('one piece of prose is never used on two cards', f.productsFromPlans([
  plan({ uuid: 'x1', product_line: 'BUSINESS', tier: 'Pro', rank: 2, monthly: 30 }),
  plan({ uuid: 'x2', product_line: 'BUSINESS', tier: 'Pro', plan_name: 'Pro (legacy)', rank: 3, monthly: 32 }),
])[0].tiers.filter((x) => x.who === edTier('business-phone', 'Pro').who).length === 1);

console.log('  --- a rung nobody has written about reads off the record ---');
const basic = tierOf('business-phone', 'Basic');
t('its sentence is the record\'s own description', basic.who === 'No monthly fee. Pay for the numbers you keep and the calls you make.');
t('its lines are the record\'s, through the same reader the public cards use', basic.features[0].label === 'No monthly fee, no seat charge' && basic.features[1].label.startsWith('Pay per number'));
t('and nothing read off a record ever claims to be coming', basic.features.every((x) => x.readiness === 'live'));
const unwritten = f.productsFromPlans([plan({ uuid: 'u1', product_line: 'SUPPORT', tier: 'Titanium', rank: 7, monthly: 200, description: 'A rung nobody has written about yet.', free_sms: 500 })])[0].tiers[0];
t('an unknown rung gets no prose rather than the wrong prose', unwritten.who === 'A rung nobody has written about yet.' && unwritten.builtOn === undefined
  && unwritten.features.every((x) => x.readiness === 'live') && unwritten.features.some((x) => x.label === '500 texts a month, per seat'));

console.log('  --- a conversation pool is not a seat ---');
const pools = f.productsFromPlans([
  plan({ uuid: 'p1', product_line: 'BUSINESS', tier: 'Starter pool', rank: 1, model: 'POOL', pool_size: 1000, monthly: 99, min_seats: 5, description: null, licenses: 0 }),
  plan({ uuid: 'p2', product_line: 'BUSINESS', tier: 'Growth pool', rank: 2, model: 'POOL', pool_size: 5000, monthly: 399, licenses: 0 }),
])[0];
t('the pool size rides on the tier', pools.tiers[0].poolSize === 1000 && pools.tiers[1].poolSize === 5000);
t('a per-seat tier carries no pool size', standard.poolSize === undefined && tierOf('business-phone', 'Enterprise').poolSize === undefined);
t('a minimum number of seats means nothing on a pool', pools.tiers[0].minimumSeats === 1);
t('the price is the pool\'s, and no line on it says "per seat"', pools.tiers[0].monthlyPerSeat === 99
  && pools.tiers[0].features.every((x) => !x.label.includes('per seat'))
  && pools.tiers[0].features[0].label === '1,000 conversations a month, shared across the company');
t('with no description of its own it says what it includes', pools.tiers[0].who === '1,000 conversations a month');
t('a product sold only as pools says so', pools.note.startsWith('Each plan here is a pool of conversations'));

console.log('  --- against the live records, whatever is seeded today ---');
const liveBuilt = f.productsFromPlans(liveRows);
t('the live response builds without a crash', Array.isArray(liveBuilt) && liveBuilt.length > 0);
t('the live products are a prefix-preserving subset of the contract, in order', same(liveBuilt.map((p) => p.id), ['business-phone', 'sell', 'contact-centre', 'ai-agent'].filter((id) => liveBuilt.some((p) => p.id === id))));
t('every live tier has a name, a sentence and at least one line', liveBuilt.every((p) => p.tiers.length > 0 && p.tiers.every((x) => !!x.name && typeof x.who === 'string' && x.features.length > 0)));
t('every live price is a number or an honest null', liveBuilt.every((p) => p.tiers.every((x) => x.monthlyPerSeat === null || (typeof x.monthlyPerSeat === 'number' && x.monthlyPerSeat >= 0))));
t('every live tier states its year, or states that there is none', liveBuilt.every((p) => p.tiers.every((x) => x.annualPrice === null || typeof x.annualPrice === 'number')));
t('no live tier invents a "Coming" line that the file did not write', liveBuilt.every((p) => p.tiers.every((x) => x.features.filter((ft) => ft.readiness === 'build').every((ft) =>
  cat.PRODUCTS.some((ep) => ep.tiers.some((et) => et.features.some((ef) => ef.label === ft.label && ef.readiness === 'build')))))));
t('wherever a live rung matches the file, the file\'s words are used whole', liveBuilt.every((p) => p.tiers.every((x) => {
  const ep = cat.PRODUCTS.find((e) => e.id === p.id || (p.id === 'sales-dialer' && e.id === 'dialer'));
  const et = ep && ep.tiers.find((e) => e.name.toLowerCase() === x.name.toLowerCase());
  return !et || (x.who === et.who && same(x.features, et.features));
})));
t('the saving shown on each live product is a whole percent below 100', liveBuilt.every((p) => {
  const s = f.annualSavingPct(p);
  return Number.isInteger(s) && s >= 0 && s < 100;
}));

console.log('  --- with no price list there is a sentence, and no price ---');
/* The screen used to fall back to the hand-written catalogue - its tiers at
   its own typed prices - while the records were on their way, when they could
   not be read and when they held nothing. Plans and prices are the server's:
   with none from it, the screen says so in words. */
t('plans to show: nothing is said in their place', f.priceListWords({ count: 3 }) === null && f.priceListWords({ count: 1, pending: true, failed: true }) === null);
t('on its way: says so', f.priceListWords({ count: 0, pending: true }) === f.PRICE_LIST_LOADING_TEXT);
t('not sent: says so, and that nothing about the plan has changed', f.priceListWords({ count: 0, failed: true }) === f.PRICE_LIST_NOT_SENT_TEXT
  && /Nothing about your plan has changed/.test(f.PRICE_LIST_NOT_SENT_TEXT));
t('sent, and nothing on it: a different sentence from "not sent"', f.priceListWords({ count: 0 }) === f.PRICE_LIST_NONE_TEXT
  && f.PRICE_LIST_NONE_TEXT !== f.PRICE_LIST_NOT_SENT_TEXT);
t('no list at all builds no product, so there is nothing to price', same(f.productsFromPlans([]), []) && same(f.productsFromPlans(undefined), []));
t('none of those sentences carries a figure', [f.PRICE_LIST_LOADING_TEXT, f.PRICE_LIST_NOT_SENT_TEXT, f.PRICE_LIST_NONE_TEXT].every((text) => !/[$\d]/.test(text)));
/* And the screen itself no longer reads the typed catalogue as a price list. */
const screen = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'pages', 'admin-settings', 'billing', 'plans-pricing', 'index.tsx'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
t('the Plans & pricing screen does not import the typed catalogue, its flat discount or its prices',
  !/\bPRODUCTS\b|ANNUAL_DISCOUNT|annualPerSeat/.test(screen));
t('and it asks for the sentence', /priceListWords\(/.test(screen));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
