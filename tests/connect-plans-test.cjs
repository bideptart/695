/* The CONNECT / business-phone ladder: its three rungs, the quoted one that is
   not live yet, and the rung collision waiting behind it.
     npx esbuild src/lib/product-plans.ts      --bundle --platform=node --format=cjs --outfile=tests/product-plans.build.cjs
     npx esbuild src/lib/product-plans-live.ts --bundle --platform=node --format=cjs --outfile=tests/product-plans-live.build.cjs
     npx esbuild src/lib/pricing-cards.ts      --bundle --platform=node --format=cjs --outfile=tests/pricing-cards.build.cjs
     node tests/connect-plans-test.cjs */
const cat = require('./product-plans.build.cjs');
const live = require('./product-plans-live.build.cjs');
const cards = require('./pricing-cards.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const business = cat.PRODUCTS.find((p) => p.id === 'business-phone');
const tierNamed = (name) => business.tiers.find((x) => x.name === name);

/* A plan record shaped the way production shapes this ladder. The Enterprise
   row really does carry a zero-cost price row alongside its QUOTE model, so the
   fixture carries one too — a test built on a tidier record than the database
   holds would pass while the page printed "$0". */
const seatCost = (m, y) => [{ type: 'MONTHLY', original_price: m }, { type: 'YEARLY', original_price: y }];
const rec = (over) => Object.assign({
  product_line: 'BUSINESS', status: 'A', show_on_pricing: 1, billing_model: 'PER_SEAT',
}, over);

const standard = rec({ uuid: 'bp-std', plan_name: 'Business phone Standard', tier: 'Standard', tier_rank: 1, cost: seatCost(20, 204) });
const proPlan = rec({ uuid: 'bp-pro', plan_name: 'Business phone Pro', tier: 'Pro', tier_rank: 2, min_seats: 3, is_popular: 1, cost: seatCost(32, 326) });
const enterprise = rec({ uuid: 'bp-ent', plan_name: 'Business phone Enterprise', tier: 'Enterprise', tier_rank: 3, billing_model: 'QUOTE', min_seats: 25, show_on_pricing: 0, cost: seatCost(0, 0) });
/* Hidden today, and sitting on the same rung as Enterprise. */
const professional = rec({ uuid: 'legacy-prof', plan_name: 'Professional', tier: 'Professional', tier_rank: 3, show_on_pricing: 0, cost: seatCost(30, 270) });

const ladder = (rows) => (live.productsFromPlans(rows).find((p) => p.id === 'business-phone') || { tiers: [] }).tiers;

console.log('  --- the catalogue ladder ---');
t('three rungs, in order', business.tiers.map((x) => x.name).join() === 'Standard,Pro,Enterprise');
t('the rung names are bare rungs, not qualified plan names', business.tiers.every((x) => !x.name.toLowerCase().startsWith('business phone')));
t('Pro is the badged rung', tierNamed('Pro').recommended === true && !tierNamed('Standard').recommended && !tierNamed('Enterprise').recommended);
t('each rung above the first names the one beneath it', tierNamed('Pro').builtOn === 'Standard' && tierNamed('Enterprise').builtOn === 'Pro');
/* The quoted-pricing wording lives on the tier, not on the product: filling in
   this product's `note` would make the pool-product fallback unreachable. */
t('the product keeps no note, so the pool fallback stays reachable', business.note === undefined);
t('the quoted rung leads with how it is priced', /^Priced on a quote/.test(tierNamed('Enterprise').features[0].label));

console.log('  --- the quoted rung ---');
const ent = tierNamed('Enterprise');
/* The writing carries no price and no seat floor for any rung: both are the
   plan record's. (It used to carry a typed figure beside every tier.) */
t('the writing carries no price, for this rung or any other', business.tiers.every((x) => !('monthlyPerSeat' in x) && !('annualPrice' in x)));
t('nor a seat floor', business.tiers.every((x) => !('minimumSeats' in x)));
t('and the file keeps no flat annual discount to price a year with', !('annualPerSeat' in cat) && !('ANNUAL_DISCOUNT' in cat));
t('Enterprise says what it adds, and repeats nothing from Pro', ent.features.length >= 12
  && ent.features.every((f) => !tierNamed('Pro').features.some((p) => p.label === f.label)));
t('no rung repeats a feature label within itself', business.tiers.every((x) => new Set(x.features.map((f) => f.label)).size === x.features.length));
t('every Enterprise line is live or says it is coming', ent.features.every((f) => f.readiness === 'live' || f.readiness === 'build'));
t('no Enterprise line quotes a figure', ent.features.every((f) => !/\$\d/.test(`${f.label} ${f.detail || ''}`)));
const adds = ent.features.map((f) => f.label).join(' | ');
t('Enterprise adds identity, governance and paperwork over Pro',
  /Single sign-on/.test(adds) && /Directory provisioning/.test(adds) && /multi-factor/i.test(adds)
  && /Change log/.test(adds) && /retention/i.test(adds) && /signed agreement/i.test(adds));

console.log('  --- today: Enterprise is hidden ---');
let tiers = ladder([standard, proPlan, enterprise, professional]);
t('only the two shown rungs are drawn', tiers.map((x) => x.name).join() === 'Standard,Pro');
t('both keep their written lines', tiers.every((x) => x.who.length > 10 && x.features.length > 5));
t('Pro still names Standard beneath it', tiers[1].builtOn === 'Standard');

console.log('  --- the moment Enterprise is revealed ---');
tiers = ladder([standard, proPlan, { ...enterprise, show_on_pricing: 1 }, professional]);
t('three rungs, Enterprise last', tiers.map((x) => x.name).join() === 'Standard,Pro,Enterprise');
const liveEnt = tiers[2];
t('the zero-cost record still prints no price', liveEnt.monthlyPerSeat === null && liveEnt.annualPrice === null);
t('it picks up its written description', liveEnt.who === ent.who && liveEnt.who.length > 10);
t('it picks up every written line', liveEnt.features.length === ent.features.length);
t('it names Pro beneath it', liveEnt.builtOn === 'Pro');
t('its seat floor comes off the record, not the file', liveEnt.minimumSeats === 25
  && ladder([standard, proPlan, { ...enterprise, show_on_pricing: 1, min_seats: null }]) [2].minimumSeats === 1);
t('a quoted rung is left out of the yearly saving', live.annualSavingPct({ tiers: [liveEnt] }) === 0);

console.log('  --- a blank tier column must not strip the editorial ---');
tiers = ladder([
  { ...standard, tier: '' },
  { ...proPlan, tier: null },
  { ...enterprise, tier: '', show_on_pricing: 1 },
]);
t('the rung is still found from "product name + rung"', tiers.map((x) => x.name).join() === 'Business phone Standard,Business phone Pro,Business phone Enterprise');
t('and every rung keeps its written lines', tiers.every((x) => x.who.length > 10) && tiers[2].features.length === ent.features.length);
t('one piece of prose is never used on two rungs', new Set(tiers.map((x) => x.who)).size === 3);

console.log('  --- the rung-3 collision ---');
t('no collision while Professional is hidden', cards.rungCollisions([standard, proPlan, enterprise, professional]).length === 0);
let clash = cards.rungCollisions([standard, proPlan, { ...enterprise, show_on_pricing: 1 }, { ...professional, show_on_pricing: 1 }]);
t('revealing both fires it', clash.length === 1 && clash[0].rank === 3 && clash[0].product === 'BUSINESS');
t('it names both plans', clash[0].plans.map((p) => p.name).sort().join() === 'Business phone Enterprise,Professional');
t('it says how to fix it', /different tier rank/.test(cards.describeRungCollision(clash[0])) && /Business phone/.test(cards.describeRungCollision(clash[0])));
t('a retired plan is not on the ladder at all', cards.rungCollisions([{ ...enterprise, show_on_pricing: 1 }, { ...professional, show_on_pricing: 1, status: 'R' }]).length === 0);
t('a record with no show_on_pricing column counts, because a visitor sees it',
  cards.rungCollisions([{ ...enterprise, show_on_pricing: 1 }, { ...professional, show_on_pricing: undefined }]).length === 1);
t('the same rank in two different lines is not a collision',
  cards.rungCollisions([{ ...enterprise, show_on_pricing: 1 }, rec({ uuid: 'cc', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', tier_rank: 3, cost: seatCost(125, 1275) })]).length === 0);
t('missing status means live', cards.planIsActive({ uuid: 'x', plan_name: 'X' }) === true && cards.planIsActive({ uuid: 'x', plan_name: 'X', status: 'R' }) === false);
t('the whole legacy ladder revealed at once reports every clash',
  cards.rungCollisions([
    standard, proPlan, { ...enterprise, show_on_pricing: 1 }, { ...professional, show_on_pricing: 1 },
    rec({ uuid: 'l-basic', plan_name: 'Basic', tier: 'Basic', tier_rank: 1, cost: seatCost(0, 0) }),
    rec({ uuid: 'l-start', plan_name: 'Starter', tier: 'Starter', tier_rank: 2, cost: seatCost(18, 162) }),
    rec({ uuid: 'l-ult', plan_name: 'Ultimate', tier: 'Ultimate', tier_rank: 0, cost: seatCost(42, 378) }),
  ]).map((c) => c.rank).join() === '1,2,3');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
