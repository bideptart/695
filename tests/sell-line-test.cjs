/* The sales dialer line, without a browser.
 *   npx esbuild src/lib/product-plans.ts --format=cjs --outfile=tests/product-plans.build.cjs --bundle --platform=node
 *   npx esbuild src/lib/product-plans-live.ts --format=cjs --outfile=tests/product-plans-live.build.cjs --bundle --platform=node
 *   npx esbuild src/lib/pricing-cards.ts --format=cjs --outfile=tests/pricing-cards.build.cjs --bundle --platform=node
 *   node tests/sell-line-test.cjs
 *
 * `product-plans-live-test.cjs` proves the merge machinery for all four
 * ladders. This file is about one decision inside the sales dialer, which that
 * file cannot see: the rungs are named for how much product you get
 * (Essentials, Advanced, Premium) and NOT for the three dialling modes.
 *
 * The modes are a per-campaign setting — `DIALER_TYPE` in
 * src/pages/auto-dialer/campaign/add-edit-campaign/consts.ts offers all three
 * in a dropdown when somebody builds a campaign — so a customer runs a preview
 * campaign and a predictive campaign in the same afternoon. Selling the mode
 * as the subscription would tell that customer they had bought one of the
 * three. The cases below pin the naming, the aliases that carry an unrenamed
 * database record across, and the commercial wording (quoted price, the phone
 * seat underneath, the pooled minutes) that the line needs before anybody
 * could reveal it.
 *
 * Nothing here asserts that the line is ON. Whether the dialer appears on the
 * pricing page is `show_on_pricing`, which is a database decision and the
 * owner's to make; what is tested is that the line renders correctly whichever
 * way that switch is set, and under either billing model.
 */
const cat = require('./product-plans.build.cjs');
const live = require('./product-plans-live.build.cjs');
const cards = require('./pricing-cards.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lower = (s) => String(s || '').trim().toLowerCase();

/* Both bundles inline their own copy of the catalogue, so a rebuild of one and
   not the other produces failures that look like a broken rename and are
   really a stale file. Checked first, and said in words. */
const fs = require('fs');
const path = require('path');
const fresh = (built, src) =>
  fs.statSync(path.join(__dirname, built)).mtimeMs >= fs.statSync(path.join(__dirname, '..', src)).mtimeMs;
console.log('  --- the bundles under test ---');
t('every bundle is newer than its source (if this fails, rerun the esbuild lines at the top of this file)',
  fresh('product-plans.build.cjs', 'src/lib/product-plans.ts')
  && fresh('product-plans-live.build.cjs', 'src/lib/product-plans.ts')
  && fresh('product-plans-live.build.cjs', 'src/lib/product-plans-live.ts')
  && fresh('pricing-cards.build.cjs', 'src/lib/pricing-cards.ts'));

const dialer = cat.PRODUCTS.find((p) => p.id === 'dialer');
const rung = (name) => (dialer.tiers || []).find((x) => x.name === name);
const labels = (tier) => (tier.features || []).map((f) => f.label);
const allText = (tier) => (tier.features || []).map((f) => `${f.label} ${f.detail || ''}`).join(' ').toLowerCase();

/* The three dialling modes, as the campaign builder spells them. */
const MODES = ['Preview', 'Progressive', 'Predictive'];

console.log('  --- the rungs are commercial, not modes ---');
t('the line exists and has three rungs', !!dialer && dialer.tiers.length === 3);
t('they are Essentials, Advanced, Premium, in that order',
  dialer.tiers.map((x) => x.name).join() === 'Essentials,Advanced,Premium');
t('no rung is named after a dialling mode',
  dialer.tiers.every((x) => !MODES.some((m) => lower(m) === lower(x.name))));
t('the rungs match the contact centre ladder, so a visitor comparing the two lines compares like with like',
  same(dialer.tiers.map((x) => x.name),
    cat.PRODUCTS.find((p) => p.id === 'contact-centre').tiers.map((x) => x.name)));
t('the product is called Sales dialer, the same words the pricing page uses for the line',
  dialer.name === cards.PRODUCT_NAME.SELL);

console.log('  --- the modes survive as features inside the rungs ---');
t('preview dialling is in Essentials', allText(rung('Essentials')).includes('preview campaigns'));
t('progressive dialling is in Advanced', allText(rung('Advanced')).includes('progressive campaigns'));
t('predictive dialling is in Premium', allText(rung('Premium')).includes('predictive campaigns'));
t('each mode is named on exactly one rung, so nobody has to guess where it starts',
  MODES.every((m) => dialer.tiers.filter((x) => labels(x).some((l) => lower(l).startsWith(lower(m)))).length === 1));
t('the note tells a visitor the mode is a campaign setting rather than a plan',
  /campaign/i.test(dialer.note) && /preview, progressive and predictive/i.test(dialer.note));

console.log('  --- the rungs ladder upwards ---');
t('Essentials sits on a Business phone Pro seat', rung('Essentials').builtOn === 'Business phone Pro');
t('Advanced builds on Essentials and Premium on Advanced',
  rung('Advanced').builtOn === 'Essentials' && rung('Premium').builtOn === 'Advanced');
t('exactly one rung is the recommended one',
  dialer.tiers.filter((x) => x.recommended).length === 1 && rung('Advanced').recommended === true);
t('the seat floor never drops as you climb',
  dialer.tiers.every((x, i, a) => i === 0 || x.minimumSeats >= a[i - 1].minimumSeats));

console.log('  --- the commercial wording ---');
t('every rung is quoted; this file invents no dialer price',
  dialer.tiers.every((x) => x.monthlyPerSeat === null));
t('the note says the price is quoted, and on what', /quoted on your volume/i.test(dialer.note)
  && /list size/i.test(dialer.note) && /how many agents/i.test(dialer.note));
t('the note says a dialer seat carries a Business phone Pro seat',
  /business phone pro seat/i.test(dialer.note));
t('the note says the minutes are pooled, and the figure agrees with the line that prints it',
  /pooled across your account/i.test(dialer.note)
  && dialer.includedMinutesPerSeat === 2000
  && allText(rung('Essentials')).includes('2,000 connected minutes'));
t('the note keeps inbound answering on a Contact centre seat, not this one',
  /contact centre seat/i.test(dialer.note));
t('the per-minute rates are outbound and inbound, and outbound is the dearer',
  dialer.usage.length === 2 && dialer.usage[0].rate > dialer.usage[1].rate && dialer.usage[1].rate > 0);
t('an unanswered ring is stated to be free', dialer.usage.some((u) => /costs nothing/i.test(u.detail || '')));

console.log('  --- readiness is honest ---');
t('only voicemail drop is marked as still being built',
  same(dialer.tiers.flatMap((x) => x.features.filter((f) => f.readiness === 'build').map((f) => f.label)),
    ['Voicemail drop']));
t('every other line claims to work today',
  dialer.tiers.flatMap((x) => x.features).every((f) => f.readiness === 'live' || f.readiness === 'build'));

/* ------------------------------------------------------------------ */
/* Renaming the rungs without renaming the database on the same day     */

const cost = (m, y) => [
  { type: 'MONTHLY', original_price: m, discount_enabled: false, discount_price: 0 },
  { type: 'YEARLY', original_price: y, discount_enabled: false, discount_price: 0 },
];
/* One SELL record, as /api/plan/list returns it. */
const sell = (o) => ({
  uuid: o.uuid,
  plan_name: o.plan_name || `Sales dialer ${o.tier}`,
  description: o.description || null,
  product_line: 'SELL',
  tier: o.tier,
  tier_rank: o.rank,
  billing_model: o.model || 'QUOTE',
  min_seats: o.min_seats ?? 3,
  licenses: 100,
  show_on_pricing: o.hidden ? 0 : 1,
  sort_order: 0,
  is_popular: o.popular ? 1 : 0,
  free_calls: 999999999,
  free_sms: 500,
  free_storage: '25.00',
  did_count: 0,
  credits: 0,
  call_countries: [{ country_name: 'United States' }],
  cost: o.cost || cost(o.monthly ?? 0, (o.monthly ?? 0) * 12),
});

const dialerOf = (rows) => live.productsFromPlans(rows).find((p) => p.id === 'sales-dialer');
const tierOf = (rows, name) => (dialerOf(rows) || { tiers: [] }).tiers.find((x) => x.name === name);

/* The ladder as the records are expected to carry it once they are renamed. */
const RENAMED = [
  sell({ uuid: 'd1', tier: 'Essentials', rank: 1, min_seats: 3 }),
  sell({ uuid: 'd2', tier: 'Advanced', rank: 2, min_seats: 3, popular: true }),
  sell({ uuid: 'd3', tier: 'Premium', rank: 3, min_seats: 5 }),
];
/* The ladder as the records stand before anybody touches them. */
const OLD_NAMES = [
  sell({ uuid: 'd1', tier: 'Preview', plan_name: 'Sales dialer Preview', rank: 1, min_seats: 3 }),
  sell({ uuid: 'd2', tier: 'Progressive', plan_name: 'Sales dialer Progressive', rank: 2, min_seats: 3, popular: true }),
  sell({ uuid: 'd3', tier: 'Predictive', plan_name: 'Sales dialer Predictive', rank: 3, min_seats: 5 }),
];

console.log('  --- a record still carrying the old rung name ---');
t('the catalogue records what each rung used to be called',
  same(dialer.tiers.map((x) => x.alsoKnownAs), [['Preview'], ['Progressive'], ['Predictive']]));
/* The NAME on a card is a fact off the record, not prose off this file — it is
   the name on the invoice, and printing a different one would be inventing a
   plan. So renaming the catalogue moves the writing across and leaves the
   heading alone; the heading only changes when the database does. That is the
   one visible thing still waiting on a data change, and it is asserted here
   rather than left to be discovered on the page. */
t('the card keeps the name the record gives it, which is the name on the invoice',
  dialerOf(OLD_NAMES).tiers.map((x) => x.name).join() === 'Preview,Progressive,Predictive');
t('a "Preview" record gets the Essentials writing, word for word',
  same(tierOf(OLD_NAMES, 'Preview').features, rung('Essentials').features)
  && tierOf(OLD_NAMES, 'Preview').who === rung('Essentials').who);
t('so do the other two', same(tierOf(OLD_NAMES, 'Progressive').features, rung('Advanced').features)
  && same(tierOf(OLD_NAMES, 'Predictive').features, rung('Premium').features));
t('the card is still keyed on the record, not on the catalogue',
  tierOf(OLD_NAMES, 'Preview').id === 'd1' && tierOf(OLD_NAMES, 'Predictive').id === 'd3');
t('apart from its heading, an unrenamed ladder reads exactly like a renamed one',
  same(dialerOf(OLD_NAMES).tiers.map((x) => ({ ...x, id: null, name: null, builtOn: null })),
    dialerOf(RENAMED).tiers.map((x) => ({ ...x, id: null, name: null, builtOn: null }))));
t('"everything in X" names the rung as this page has it, not as the file has it',
  tierOf(OLD_NAMES, 'Progressive').builtOn === 'Preview'
  && tierOf(OLD_NAMES, 'Preview').builtOn === 'Business phone Pro'
  && tierOf(RENAMED, 'Advanced').builtOn === 'Essentials');

console.log('  --- an old name never outranks a name still in use ---');
/* Two records, one calling itself by the retired name of the rung above the
   one the other record is on. The live name must win, or a rename would start
   shuffling customers between rungs. */
const MIXED = [
  sell({ uuid: 'm1', tier: 'Progressive', rank: 1 }),
  sell({ uuid: 'm2', tier: 'Advanced', rank: 2 }),
];
t('the record that says "Advanced" is the one that gets the Advanced writing',
  (dialerOf(MIXED).tiers.find((x) => x.id === 'm2') || {}).who === rung('Advanced').who);
t('and the one still saying "Progressive" does not take it as well',
  dialerOf(MIXED).tiers.filter((x) => x.who === rung('Advanced').who).length === 1);
t('no retired name anywhere in the catalogue collides with a name still in use',
  (() => {
    const liveNames = new Set(cat.PRODUCTS.flatMap((p) => p.tiers.map((x) => lower(x.name))));
    return cat.PRODUCTS.every((p) => p.tiers.every((x) => (x.alsoKnownAs || []).every((o) => !liveNames.has(lower(o)))));
  })());
t('and no two rungs of one product claim the same retired name',
  cat.PRODUCTS.every((p) => {
    const olds = p.tiers.flatMap((x) => (x.alsoKnownAs || []).map(lower));
    return new Set(olds).size === olds.length;
  }));

console.log('  --- ready whichever way the owner sets the switches ---');
t('quoted records print no price at all',
  dialerOf(RENAMED).tiers.every((x) => x.monthlyPerSeat === null)
  && live.annualSavingPct(dialerOf(RENAMED)) === 0);
t('a quoted rung still states its seat floor, because a quote has one',
  tierOf(RENAMED, 'Essentials').minimumSeats === 3 && tierOf(RENAMED, 'Premium').minimumSeats === 5);
/* If the owner later list-prices the lower rungs, the same records drive the
   same cards and the figures come straight off them — no catalogue edit. */
const PRICED = [
  sell({ uuid: 'p1', tier: 'Essentials', rank: 1, model: 'PER_SEAT', min_seats: 3, monthly: 39, cost: cost(39, 420) }),
  sell({ uuid: 'p2', tier: 'Advanced', rank: 2, model: 'PER_SEAT', min_seats: 3, monthly: 95, cost: cost(95, 1020), popular: true }),
  sell({ uuid: 'p3', tier: 'Premium', rank: 3, model: 'QUOTE', min_seats: 5 }),
];
t('switching a rung to per-seat prints the record\'s own figures, with no catalogue change',
  tierOf(PRICED, 'Essentials').monthlyPerSeat === 39 && tierOf(PRICED, 'Essentials').annualPrice === 420
  && tierOf(PRICED, 'Advanced').monthlyPerSeat === 95);
t('the writing on a priced rung is the same writing as on a quoted one',
  same(tierOf(PRICED, 'Advanced').features, rung('Advanced').features));
t('a mixed ladder keeps the quoted rung quoted', tierOf(PRICED, 'Premium').monthlyPerSeat === null);
t('the yearly saving is worked out from the records, not from a flat guess',
  live.annualSavingPct(dialerOf(PRICED)) === 11);

console.log('  --- the launch switch is show_on_pricing, and nothing else ---');
t('with the line switched off the pricing page has no dialer tab',
  !cards.visibleProducts(OLD_NAMES.map((p) => ({ ...p, show_on_pricing: 0 }))).includes('SELL')
  && dialerOf(OLD_NAMES.map((p) => ({ ...p, show_on_pricing: 0 }))) === undefined);
t('with it switched on the tab appears, with all three rungs',
  cards.visibleProducts(RENAMED).includes('SELL') && dialerOf(RENAMED).tiers.length === 3);
t('switching on one rung shows that rung alone rather than a half-empty ladder',
  dialerOf([RENAMED[0], { ...RENAMED[1], show_on_pricing: 0 }, { ...RENAMED[2], show_on_pricing: 0 }]).tiers.map((x) => x.name).join() === 'Essentials');
t('a quoted card sends the visitor to sales, not to checkout',
  cards.ctasFor(RENAMED[0], 'MONTHLY', '/get-started').primary.label === 'Talk to sales'
  && cards.ctasFor(RENAMED[0], 'MONTHLY', '/get-started').trial === null);
t('and the line under the price says it is sized with you',
  cards.seatLine(RENAMED[2]) === 'Sized with you'
  && cards.priceCadence(RENAMED[2], cards.priceView(RENAMED[2], 'MONTHLY')) === 'Priced for your team, on a quote');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
