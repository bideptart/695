/* The public pricing page, rendered.
 *
 * Why this exists. Every other test on this page tests `src/lib/`, and on
 * 19 Sep that was not enough: one branch moved the comparison table onto a new
 * row builder (src/lib/plan-parity.ts) while another wrote the quoted-plan fix
 * into the old one (buildCompare in src/lib/plan-compare.ts). Both merged
 * without a conflict, every library test went on passing - they call
 * buildCompare directly - and the page rendered from a function that had never
 * received the fix. A library test cannot see that, because the thing that
 * broke is which function the component calls.
 *
 * So this renders the real page: src/pages/pricing/index.tsx, with the real
 * PlanCards and CompareTable under it, to static HTML with react-dom/server.
 * Only two things are stubbed, both in tests/pricing-stubs/ - the plan-list
 * hook, so the records come from a fixture instead of the network, and the
 * organisation hook, which supplies nothing but the header logo. Everything
 * the visitor reads is produced by the code that produces it in production.
 *
 * It is not a browser test: no layout, no CSS, no clicking. It answers "does
 * this page put the right plans and the right cells on the screen", which is
 * the question the 19 Sep regression turned on. Which tab a click opens is
 * covered by driving ?product= instead, because the component reads the tab
 * out of the query string.
 *
 *     node tests/pricing-page-test.cjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Pricing from '../src/pages/pricing';
import { PRODUCT_SLUG, type PricingPlan, type ProductLine } from '../src/lib/pricing-cards';
import liveFixture from './product-plans-live-fixture.json';
import { PRODUCTS } from '../src/lib/product-plans';
import { SELL_LADDER, SUPPORT_LADDER } from '../src/lib/pricing-fallback';

const live = liveFixture as unknown as PricingPlan[];

const render = (plans: PricingPlan[], search = ''): string => {
  (globalThis as Record<string, unknown>).__TEST_PLANS__ = plans;
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/pricing${search}`]}>
      <Pricing />
    </MemoryRouter>,
  );
};

const tab = (product: ProductLine) => `?product=${PRODUCT_SLUG[product]}`;

/* --- reading the rendered page ------------------------------------------- */

const strip = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();

/** The plan cards, in the order they are laid out. */
const cardNames = (html: string): string[] =>
  [...html.matchAll(/data-plan="([^"]*)"/g)].map(([, n]) => n);

/** The comparison table's column heads, in order. */
const columnNames = (html: string): string[] =>
  [...html.matchAll(/<span class="pp-colname">([^<]*)<\/span>/g)].map(([, n]) => n);

/** The column heads that carry their own "Talk to sales" - the quoted ones. */
const quotedColumns = (html: string): string[] =>
  [...html.matchAll(/<th[^>]*class="pp-colhead[^"]*"[^>]*>([\s\S]*?)<\/th>/g)]
    .filter(([, body]) => body.includes('pp-colcta'))
    .map(([, body]) => (body.match(/<span class="pp-colname">([^<]*)<\/span>/) || [, ''])[1]);

type Cell = 'check' | 'none' | string;

const cellsOf = (row: string): Cell[] =>
  [...row.matchAll(/<td class="pp-cell[^"]*">([\s\S]*?)<\/td>/g)].map(([, body]) =>
    body.includes('pp-tick') ? 'check' : body.includes('pp-dash') ? 'none' : strip(body),
  );

/** Every comparison row, as a label and one cell per column. */
const tableRows = (html: string): { label: string; cells: Cell[] }[] =>
  html
    .split('<tr')
    .slice(1)
    .map((row) => {
      const label = row.match(/<th scope="row" class="pp-rowlabel">([\s\S]*?)<\/th>/);
      return label ? { label: strip(label[1]), cells: cellsOf(row) } : null;
    })
    .filter((r): r is { label: string; cells: Cell[] } => r !== null);

const rowNamed = (html: string, label: string) => tableRows(html).find((r) => r.label === label);

/* --- a business-phone ladder shaped the way production shapes it ---------- */

const seatCost = (m: number, y: number) => [
  { type: 'MONTHLY', original_price: m },
  { type: 'YEARLY', original_price: y },
];

const withModules = (modules: Record<string, unknown>) => ({ features: { plan_features: modules } });

const standard = {
  uuid: 'bp-std', plan_name: 'Business phone Standard', description: 'A small team.',
  product_line: 'BUSINESS', status: 'A', show_on_pricing: 1, billing_model: 'PER_SEAT',
  tier: 'Standard', tier_rank: 1, min_seats: 1, trial_period: 14, cost: seatCost(20, 204),
  ...withModules({
    advance_call_management: { IS_SHOW: true, access: { RECORDING: true } },
    virtual_numbers: { IS_SHOW: true },
    phone_system_action: { IS_SHOW: true, access: { IVR: true, DEPARTMENT: true } },
  }),
} as unknown as PricingPlan;

const pro = {
  uuid: 'bp-pro', plan_name: 'Business phone Pro', description: 'A growing business.',
  product_line: 'BUSINESS', status: 'A', show_on_pricing: 1, billing_model: 'PER_SEAT',
  tier: 'Pro', tier_rank: 2, min_seats: 3, is_popular: 1, trial_period: 14, cost: seatCost(32, 326),
  ...withModules({
    advance_call_management: { IS_SHOW: true, access: { RECORDING: true } },
    virtual_numbers: { IS_SHOW: true },
    phone_system_action: { IS_SHOW: true, access: { IVR: true, DEPARTMENT: true, QUEUE: true } },
    integration: { IS_SHOW: true, access: { HUBSPOT: true } },
  }),
} as unknown as PricingPlan;

/* The record as super-admin actually leaves it: sold on a quote, so nobody
   fills in its feature flags or its seat minimum, because nobody buys it
   through the checkout. This is the record the 19 Sep regression printed as a
   column of dashes. */
const enterprise = {
  uuid: 'bp-ent', plan_name: 'Business phone Enterprise', description: 'Built around you.',
  product_line: 'BUSINESS', status: 'A', show_on_pricing: 1, billing_model: 'QUOTE',
  tier: 'Enterprise', tier_rank: 3, cost: [], features: {},
} as unknown as PricingPlan;

const ladder = [standard, pro, enterprise];

/* --- the plans are on the page ------------------------------------------- */

test('the business phone tab shows its plans as cards and as columns', () => {
  const html = render(ladder, tab('BUSINESS'));
  assert.deepEqual(cardNames(html), [
    'Business phone Standard', 'Business phone Pro', 'Business phone Enterprise',
  ]);
  assert.deepEqual(columnNames(html), [
    'Business phone Standard', 'Business phone Pro', 'Business phone Enterprise',
  ]);
  assert.ok(!html.includes('Plans could not be loaded'));
});

test('the tab a visitor lands on with no query string is business phone', () => {
  assert.deepEqual(cardNames(render(ladder)), cardNames(render(ladder, tab('BUSINESS'))));
});

test('every merchandised product line gets a tab that shows its own plans', () => {
  /* SUPPORT is absent on purpose: Contact centre is still sold and still
     renews, but it is no longer one of the four tabs. The test below pins
     that, so the day it comes back this one fails and says so. */
  const lines: ProductLine[] = ['BUSINESS', 'SELL', 'AI'];
  /* Business phone, with no quoted record of its own, ends on the synthesised
     Enterprise rung; Sell does not; the AI tab sells on a quote and shows no
     price list. */
  const expected = (line: ProductLine) => {
    const recs = live.filter((p) => p.product_line === line);
    const names = recs.map((p) => p.plan_name);
    if (line === 'AI') return [];
    return line !== 'BUSINESS' || recs.some((p) => p.billing_model === 'QUOTE') ? names : [...names, 'Enterprise'];
  };
  for (const line of lines) {
    const html = render(live, tab(line));
    assert.ok(live.some((p) => p.product_line === line), `the fixture has no ${line} plans`);
    assert.deepEqual([...cardNames(html)].sort(), [...expected(line)].sort(), `${line} cards`);
    assert.deepEqual([...columnNames(html)].sort(), [...expected(line)].sort(), `${line} columns`);
    /* Every line's tab is offered, not only the one being read. */
    for (const other of lines) assert.ok(html.includes(`pp-tab-${PRODUCT_SLUG[other]}`), `${other} tab`);
  }
});

test('the Support prices on the page are the ones create-plans.sh will publish', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const rung of SUPPORT_LADDER) {
    const rec = JSON.parse(fs.readFileSync(path.join(process.cwd(), `deliverables/cx-records/support-${rung.tier.toLowerCase()}.json`), 'utf8'));
    const c = Object.fromEntries(rec.cost.map((r: { type: string }) => [r.type, r]));
    assert.deepEqual(
      [rung.monthly, rung.quarterly, rung.sixMonth, rung.yearList, rung.yearCharged, rung.seats, rung.rank],
      [c.MONTHLY.original_price, c.QUARTERLY.original_price, c.SIX_MONTH.original_price, c.YEARLY.original_price, c.YEARLY.discount_price, rec.min_seats, rec.tier_rank],
      `Support ${rung.tier}: the page and the record disagree`,
    );
    assert.deepEqual(rung.bullets, rec.pricing_bullets, `Support ${rung.tier}: bullets differ`);
  }
});

test('Contact centre is on no tab of the public page, with or without Support records', () => {
  const html = render(live, tab('BUSINESS'));
  assert.ok(live.some((p) => p.product_line === 'SUPPORT'), 'the fixture has no Contact centre plans, so this proves nothing');
  assert.ok(!html.includes(`pp-tab-${PRODUCT_SLUG.SUPPORT}`), 'a Contact centre tab is being drawn');
  assert.ok(html.includes(`pp-tab-${PRODUCT_SLUG.CX}`), 'there is no Support tab');
});

test('once Support has a plan, it takes the slot and Contact centre is on no tab', () => {
  const cc = live.filter((p) => p.product_line === 'SUPPORT');
  const withSupport = [...live, ...cc.map((p) => ({ ...p, uuid: `cx-${p.uuid}`, plan_name: p.plan_name.replace('Contact centre', 'Support'), product_line: 'CX' }))] as PricingPlan[];
  const html = render(withSupport, tab('BUSINESS'));
  assert.ok(html.includes(`pp-tab-${PRODUCT_SLUG.CX}`), 'no Support tab');
  assert.ok(!html.includes(`pp-tab-${PRODUCT_SLUG.SUPPORT}`), 'a Contact centre tab is still being drawn');
  for (const line of ['BUSINESS', 'SELL', 'CX', 'AI'] as ProductLine[]) {
    const names = cardNames(render(withSupport, tab(line)));
    for (const p of cc) assert.ok(!names.includes(p.plan_name), `${p.plan_name} leaked onto the ${line} tab`);
  }
});

test('a deep link to one plan opens the tab that plan lives in', () => {
  const html = render(live, `?planId=${live.find((p) => p.product_line === 'SELL')!.uuid}`);
  const names = cardNames(html);
  assert.ok(names.length > 0, 'the deep link opened no ladder');
  /* The Sell tab: every card is a Sell plan, and Sell has no Enterprise rung. */
  assert.ok(names.every((n) => n.startsWith('Sales dialer')), names.join(', '));
});

test('a plan the admin hid is on no tab', () => {
  const hidden = [standard, pro, { ...enterprise, show_on_pricing: 0 }] as PricingPlan[];
  const names = cardNames(render(hidden, tab('BUSINESS')));
  assert.ok(!names.includes('Business phone Enterprise'), 'the hidden record is still showing');
  /* The ladder still ends on a quoted rung - the synthesised one - because a
     priced ladder always does; the admin's hidden record is simply not it. */
  assert.deepEqual(names, ['Business phone Standard', 'Business phone Pro', 'Enterprise']);
});

/* --- the quoted column ---------------------------------------------------
   This is the block that would have caught 19 Sep. It asserts the behaviour
   through the rendered table, so it holds whichever library function the
   component is wired to. */

test('the quoted column head carries the action that replaces its price', () => {
  const html = render(ladder, tab('BUSINESS'));
  assert.deepEqual(quotedColumns(html), ['Business phone Enterprise']);
  assert.ok(html.includes('Talk to sales<span class="sr-only"> about Business phone Enterprise</span>'));
});

test('an unconfigured quoted record is not a column of dashes', () => {
  const rows = tableRows(render(ladder, tab('BUSINESS')));
  const shared = rows.filter((r) => r.cells[0] === 'check' && r.cells[1] === 'check');
  assert.ok(shared.length > 3, `expected shared capability rows, got ${shared.length}`);
  for (const row of shared) {
    assert.equal(row.cells[2], 'check', `"${row.label}" is blank on the quoted plan`);
  }
});

test('the quoted column never invents a capability no priced plan sells', () => {
  for (const row of tableRows(render(ladder, tab('BUSINESS')))) {
    if (row.cells[0] === 'none' && row.cells[1] === 'none') {
      assert.notEqual(row.cells[2], 'check', `"${row.label}" was invented on the quoted plan`);
    }
  }
});

test('a quoted plan inherits from the plans below it, never from one above', () => {
  /* Hold queues are on Pro and not on Standard. The quoted plan sits above
     both, so it gets them; Standard, below Pro, must not. */
  const queues = rowNamed(render(ladder, tab('BUSINESS')), 'Hold queues');
  assert.deepEqual(queues?.cells, ['none', 'check', 'check']);
});

test('a seat minimum nobody has typed in says so rather than promising one', () => {
  assert.deepEqual(rowNamed(render(ladder, tab('BUSINESS')), 'Seat minimums')?.cells,
    ['1', '3', 'As agreed']);
});

test('a quoted record that does carry a seat minimum prints it', () => {
  const priced = [standard, pro, { ...enterprise, min_seats: 25 }] as PricingPlan[];
  assert.deepEqual(rowNamed(render(priced, tab('BUSINESS')), 'Seat minimums')?.cells,
    ['1', '3', '25']);
});

test('the priced columns are the same whether or not a quoted plan is beside them', () => {
  const withQuote = tableRows(render(ladder, tab('BUSINESS')));
  const without = tableRows(render([standard, pro], tab('BUSINESS')));
  assert.equal(withQuote.length, without.length);
  withQuote.forEach((row, i) => {
    assert.equal(row.label, without[i].label);
    assert.deepEqual(row.cells.slice(0, 2), without[i].cells.slice(0, 2), `"${row.label}" changed`);
  });
});

/* --- the cards still say what the records say ----------------------------- */

/* --- pinned 23 Sep: both of these were live, were dropped by a deploy that
   should not have touched them, and nothing failed. Now something does. --- */

test('a priced ladder with no quoted record still ends on an Enterprise rung, as a card and a column', () => {
  const html = render([standard, pro] as PricingPlan[], tab('BUSINESS'));
  assert.equal(cardNames(html).at(-1), 'Enterprise', cardNames(html).join(', '));
  assert.equal(columnNames(html).at(-1), 'Enterprise', columnNames(html).join(', '));
  assert.ok(quotedColumns(html).length >= 1, 'the Enterprise column has no Talk to sales');
});

test('Enterprise is a Business phone rung only: Sell and Support stop at Premium, as the reference does', () => {
  for (const q of ['?product=sell', '?product=support']) {
    const html = render(today, q);
    assert.ok(cardNames(html).length === 3, `${q}: ${cardNames(html).join(', ')}`);
    assert.ok(!cardNames(html).includes('Enterprise'), `${q} shows an Enterprise card`);
    assert.ok(!columnNames(html).includes('Enterprise'), `${q} compares an Enterprise column`);
  }
  assert.equal(cardNames(render(today, '')).at(-1), 'Enterprise', 'Business phone lost its Enterprise rung');
});

test('the AI tab sells on a conversation: no plan cards, no price, and a way to talk to sales', () => {
  const html = render(live, tab('AI'));
  const aiNames = live.filter((p) => p.product_line === 'AI').map((p) => p.plan_name);
  assert.ok(aiNames.length, 'the fixture has no AI plans, so this proves nothing');
  assert.deepEqual(cardNames(html), [], 'AI plans are being sold as priced cards');
  assert.deepEqual(columnNames(html), [], 'the AI tab is drawing a comparison table');
  assert.ok(html.includes('pp-band'), 'the AI band is missing');
  assert.ok(/Talk to sales/.test(html), 'there is no way to talk to sales');
});

test('every class the AI band uses has a style rule', () => {
  /* The band once shipped unstyled - its markup came across, its CSS did not,
     and every render test still passed because they read markup. This reads
     the stylesheet. */
  const fs = require('node:fs');
  const path = require('node:path');
  /* The runner compiles this file into a temp dir but runs it with cwd at the repo root. */
  const root = process.cwd();
  const css = fs.readFileSync(path.join(root, 'src/pages/pricing/pricing.css'), 'utf8');
  const tsx = fs.readFileSync(path.join(root, 'src/pages/pricing/ai-agent-band.tsx'), 'utf8');
  const used = [...new Set([...tsx.matchAll(/className="([^"]+)"/g)].flatMap(([, c]) => c.split(/\s+/)).filter((c) => c.startsWith('pp-')))];
  assert.ok(used.length > 5, 'found too few classes to be reading the band');
  const missing = used.filter((c) => !new RegExp(`\\.${c.replace(/-/g, '\\-')}(?![\\w-])`).test(css));
  assert.deepEqual(missing, [], `unstyled: ${missing.join(', ')}`);
});

test('the AI tab promises chat, never calls or live transcripts', () => {
  const html = render(live, tab('AI'));
  const band = html.slice(html.indexOf('pp-band'));
  const text = band.replace(/<[^>]+>/g, ' ');
  assert.ok(!/answer(s)? every call|voice and chat agents|live transcripts|caller verified/i.test(text), text.slice(0, 400));
  assert.ok(/web chat/i.test(text), 'the band no longer says what the agent does');
});

test('a quoted card asks for a conversation and a priced one sells', () => {
  const html = render(ladder, tab('BUSINESS'));
  assert.ok(html.includes("Let&#x27;s talk") || html.includes("Let's talk"));
  assert.ok(html.includes('Buy now'));
  assert.ok(html.includes('Priced on a quote'));
});

/* --- the four tabs, on the data production has today ----------------------
   No Sell record and no Support record exist yet; Contact centre does. The
   page must still show all four tabs, the way the reference names them. */

const today = live.filter((p) => p.product_line !== 'SELL' && p.product_line !== 'CX');
const tabNames = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*id="pp-tab-[^"]*"[^>]*>([^<]+)<\/button>/g)].map(([, n]) => n);
const cardTitles = (html: string): string[] =>
  [...html.matchAll(/<h2 class="pp-name"[^>]*>([^<]+)<\/h2>/g)].map(([, n]) => n);

test('four tabs, in order: Business phone, Sell, Support, AI agents', () => {
  assert.ok(today.some((p) => p.product_line === 'SUPPORT'), 'the fixture has no Contact centre plans');
  assert.ok(!today.some((p) => p.product_line === 'SELL'), 'the fixture still has Sell records');
  assert.deepEqual(tabNames(render(today)), ['Business phone', 'Sell', 'Support', 'AI agents']);
});

test('with no Sell record, the Sell tab prints every rung\'s price and sells through sales', () => {
  const html = render(today, '?product=sell');
  assert.deepEqual(cardNames(html), ['Sell Essentials', 'Sell Advanced', 'Sell Premium']);
  for (const price of ['$45', '$99', '$155']) assert.ok(html.includes(price), `${price} is missing`);
  assert.ok(!/Buy now/.test(html.slice(html.indexOf('pp-grid'))), 'a Sell rung offers Buy now with no record to charge it');
  assert.ok((html.match(/Talk to sales/g) || []).length >= 3, 'each rung should offer Talk to sales');
  assert.deepEqual(columnNames(html), ['Sell Essentials', 'Sell Advanced', 'Sell Premium'], 'Sell compares its own three rungs');
});

test('the Sell comparison is the dialer\'s own rows, and climbs only where the records do', () => {
  const html = render(today, '?product=sell');
  const row = (label: string) => {
    const r = rowNamed(html, label);
    assert.ok(r, `no "${label}" row on the Sell tab`);
    return r!.cells.slice(0, 3);
  };
  assert.deepEqual(row('Preview campaigns'), ['check', 'check', 'check']);
  assert.deepEqual(row('Progressive campaigns'), ['none', 'check', 'check']);
  assert.deepEqual(row('Answering machine detection'), ['none', 'check', 'check']);
  assert.deepEqual(row('Predictive campaigns'), ['none', 'none', 'check']);
  assert.deepEqual(row('A minimum number of agents before predictive starts'), ['none', 'none', 'check']);
  /* Compliance is on every rung, because the campaign screens offer it to every rung. */
  assert.deepEqual(row('Do-not-call list'), ['check', 'check', 'check']);
  assert.deepEqual(row('Calling minutes included, per seat'), ['2,000', '2,000', '2,000']);
  /* Still being built: a dash, not a promise. */
  assert.deepEqual(row('Voicemail drop'), ['none', 'none', 'none']);
  /* Not a business-phone table wearing a Sell heading. */
  assert.ok(!rowNamed(html, 'Internet fax') && !rowNamed(html, 'Hold queues'), 'business-phone rows on the Sell tab');
  assert.ok(!tableRows(html).some((r) => /power dial/i.test(r.label)), 'a row sells a pacing mode no campaign can use');
});

test('every Sell card promises only what its own column ticks', () => {
  const html = render(today, '?product=sell');
  const cards = html.split('<article').slice(1);
  const ticked = (label: string, col: number) => rowNamed(html, label)?.cells[col] === 'check';
  const tiers = ['Essentials', 'Advanced', 'Premium'];
  tiers.forEach((tier, col) => {
    const card = strip(cards.find((c) => c.includes(`data-plan="Sell ${tier}"`)) || '');
    assert.ok(card, `Sell ${tier} card missing`);
    if (/Progressive campaigns/.test(card)) assert.ok(ticked('Progressive campaigns', col), `Sell ${tier} promises progressive`);
    if (/Predictive campaigns/.test(card)) assert.ok(ticked('Predictive campaigns', col), `Sell ${tier} promises predictive`);
    if (/Answering machine detection/.test(card)) assert.ok(ticked('Answering machine detection', col), `Sell ${tier} promises AMD`);
    assert.ok(!/screen capture|blocked list|dedicated onboarding|power dial|pooled/i.test(card), `Sell ${tier} promises something the dialer does not do: ${card.slice(0, 200)}`);
  });
});

test('a Sell record turns the campaign screens on for the team, not just the flag', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const t of ['essentials', 'advanced', 'premium']) {
    const rec = JSON.parse(fs.readFileSync(path.join(process.cwd(), `deliverables/sell-records/sell-${t}.json`), 'utf8'));
    const c = rec.features.plan_features.campaign;
    assert.equal(c.IS_SHOW, true, `sell-${t}: campaign module off`);
    for (const a of ['view', 'add', 'edit', 'pause', 'summary']) assert.equal(c.action[a], true, `sell-${t}: campaign.action.${a} is off, so the sidebar hides Campaigns`);
  }
});

test('the page speaks our words: no retired names, no template copy', () => {
  const pages = ['', '?product=sell', '?product=support', '?product=ai-agent'].map((q) => strip(render(today, q)));
  for (const text of pages) {
    const retired = text.match(/\b(Leads?|Sites?|Departments?|User management)\b/);
    assert.ok(!retired, `a retired word is on the pricing page: "${retired && retired[0]}"`);
    for (const t of ['Get a better understanding of your traffic', 'Build strategic funnels', 'Watch demo', 'Contact sales', 'Virtual Phone Numbers', 'International Top-Up', 'Login'])
      assert.ok(!text.includes(t), `template or off-voice copy on the pricing page: "${t}"`);
    const unit = text.match(/per user|Unlimited users|Up to [\d,]+ users?|From [\d,]+ users/);
    assert.ok(!unit, `the billing unit is a seat, not a user: "${unit && unit[0]}"`);
    assert.ok(text.length > 500, 'the page did not render');
  }
});

test('the Sell prices on the page are the ones create-plans.sh will publish', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const rung of SELL_LADDER) {
    const rec = JSON.parse(fs.readFileSync(path.join(process.cwd(), `deliverables/sell-records/sell-${rung.tier.toLowerCase()}.json`), 'utf8'));
    const c = Object.fromEntries(rec.cost.map((r: { type: string }) => [r.type, r]));
    assert.deepEqual(
      [rung.monthly, rung.yearList, rung.yearCharged, rung.seats, rung.rank, rung.salesLed ? 1 : 0],
      [c.MONTHLY.original_price, c.YEARLY.original_price, c.YEARLY.discount_price, rec.min_seats, rec.tier_rank, rec.sales_led],
      `Sell ${rung.tier}: the page and the record disagree`,
    );
    assert.deepEqual(rung.bullets, rec.pricing_bullets, `Sell ${rung.tier}: bullets differ`);
  }
});

test('once the records exist, placement is the reference\'s: Essentials self-serve, Advanced and Premium Talk to sales with the price', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const load = (dir: string, pre: string) => ['essentials', 'advanced', 'premium'].map((t, i) => ({
    ...JSON.parse(fs.readFileSync(path.join(process.cwd(), `deliverables/${dir}/${pre}-${t}.json`), 'utf8')),
    uuid: `${pre}-${t}-rec`,
  }));
  const withRecords = [...today, ...load('cx-records', 'support'), ...load('sell-records', 'sell')] as PricingPlan[];
  for (const [search, name, prices] of [['?product=sell', 'Sell', ['$45', '$99', '$155']], ['?product=support', 'Support', ['$95', '$135', '$170']]] as const) {
    const html = render(withRecords, search);
    const cards = html.split('<article').slice(1);
    const card = (tier: string) => cards.find((c) => c.includes(`data-plan="${name} ${tier}"`)) || '';
    assert.ok(card('Essentials'), `${name} Essentials card missing`);
    assert.ok(/Buy now/.test(card('Essentials')) && /Try free/.test(card('Essentials')), `${name} Essentials should be Buy now + Try free`);
    for (const tier of ['Advanced', 'Premium']) {
      assert.ok(/Talk to sales/.test(card(tier)) && !/Buy now/.test(card(tier)), `${name} ${tier} should be Talk to sales`);
    }
    for (const p of prices) assert.ok(html.includes(p), `${name}: ${p} is not printed`);
    assert.ok(!cards.some((c) => /catalogue-/.test(c)), `${name}: ladder cards shown beside real records`);
  }
});

test('with no Support record, the Support tab sells the reference ladder at the reference prices, through sales', () => {
  const html = render(today, '?product=support');
  assert.deepEqual(cardNames(html), ['Support Essentials', 'Support Advanced', 'Support Premium']);
  const cc = today.filter((p) => p.product_line === 'SUPPORT').map((p) => p.plan_name);
  for (const n of cc) assert.ok(!cardNames(html).includes(n), `${n} is on the Support tab`);
  for (const price of ['$95', '$135', '$170']) assert.ok(html.includes(price), `${price} is missing`);
  assert.ok(!/Buy now/.test(html.slice(html.indexOf('pp-grid'))), 'a Support rung offers Buy now with no record to charge it');
  assert.ok(/The prices shown are the prices you pay/.test(html), 'the page does not say how to buy Support');
});

test('the Support description promises nothing its own comparison marks as missing', () => {
  const html = render(today, '?product=support');
  const blurb = (html.match(/<p class="pp-blurb">([^<]*)<\/p>/) || [])[1] || '';
  assert.ok(blurb.length > 10, 'could not read the Support description');
  const gaps = tableRows(html).filter((r) => r.cells.every((c) => c === 'none')).map((r) => r.label);
  assert.ok(gaps.some((g) => /live assist/i.test(g)), 'the comparison no longer marks live assist as missing');
  assert.ok(!/real-time|real time|live assist|live coaching/i.test(blurb), `the description promises a missing feature: "${blurb}"`);
});

test('the Support comparison is read from the flags our Contact centre plans actually carry', () => {
  const html = render(today, '?product=support');
  const cols = columnNames(html).filter((c) => c !== 'Enterprise');
  assert.deepEqual(cols, ['Support Essentials', 'Support Advanced', 'Support Premium']);
  const rows = tableRows(html);
  assert.ok(rows.length > 20, `only ${rows.length} comparison rows`);
  const ticks = rows.reduce((n, r) => n + r.cells.slice(0, 3).filter((c) => c === 'check').length, 0);
  assert.ok(ticks > 0, 'no row is ticked, so the flags were not carried across');
  /* Advanced adds the AI chat agent, Premium the four social channels - the
     ladder the Contact centre records already encode. */
  const climbs = (r: { cells: Cell[] }) => r.cells[0] !== 'check' && r.cells[2] === 'check';
  assert.ok(rows.some(climbs), 'nothing is ticked on Premium that Essentials lacks: the ladder did not carry across');
  assert.ok(!rows.some((r) => r.cells[0] === 'check' && r.cells[2] === 'none'), 'Premium lacks something Essentials has');
});

test('old ?product=contact-centre links still land on the Support tab', () => {
  assert.deepEqual(cardNames(render(today, '?product=contact-centre')), cardNames(render(today, '?product=support')));
});

test('a real Sell record replaces the catalogue cards entirely', () => {
  const html = render(live, '?product=sell');
  assert.ok(live.some((p) => p.product_line === 'SELL'), 'the fixture has no Sell records');
  assert.ok(!cardNames(html).some((n) => /^Sell (Essentials|Advanced|Premium)$/.test(n)), 'catalogue cards shown beside real records');
});

test('a page with no plans says so instead of rendering an empty grid', () => {
  const html = render([]);
  assert.deepEqual(cardNames(html), []);
  assert.ok(html.includes('Plans could not be loaded'));
});
