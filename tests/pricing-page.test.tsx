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
  for (const line of lines) {
    const html = render(live, tab(line));
    const wanted = live.filter((p) => p.product_line === line).map((p) => p.plan_name);
    assert.ok(wanted.length, `the fixture has no ${line} plans`);
    assert.deepEqual([...cardNames(html)].sort(), [...wanted].sort(), `${line} cards`);
    assert.deepEqual([...columnNames(html)].sort(), [...wanted].sort(), `${line} columns`);
    /* Every line's tab is offered, not only the one being read. */
    for (const other of lines) assert.ok(html.includes(`pp-tab-${PRODUCT_SLUG[other]}`), `${other} tab`);
  }
});

test('with no Support plan yet, Contact centre keeps the slot and nothing goes unsold', () => {
  const html = render(live, tab('BUSINESS'));
  assert.ok(live.some((p) => p.product_line === 'SUPPORT'), 'the fixture has no SUPPORT plans, so this proves nothing');
  assert.ok(!live.some((p) => p.product_line === 'CX'), 'the fixture already has CX plans, so this is the wrong case');
  assert.ok(html.includes(`pp-tab-${PRODUCT_SLUG.SUPPORT}`), 'Contact centre lost its tab before Support had a plan');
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
  assert.ok(cardNames(html).every((n) => n.startsWith('Sales dialer')), cardNames(html).join(', '));
});

test('a plan the admin hid is on no tab', () => {
  const hidden = [standard, pro, { ...enterprise, show_on_pricing: 0 }] as PricingPlan[];
  assert.deepEqual(cardNames(render(hidden, tab('BUSINESS'))), [
    'Business phone Standard', 'Business phone Pro',
  ]);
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
    assert.deepEqual(row.cells.slice(0, 2), without[i].cells, `"${row.label}" changed`);
  });
});

/* --- the cards still say what the records say ----------------------------- */

test('a quoted card asks for a conversation and a priced one sells', () => {
  const html = render(ladder, tab('BUSINESS'));
  assert.ok(html.includes("Let&#x27;s talk") || html.includes("Let's talk"));
  assert.ok(html.includes('Buy now'));
  assert.ok(html.includes('Priced on a quote'));
});

test('a page with no plans says so instead of rendering an empty grid', () => {
  const html = render([]);
  assert.deepEqual(cardNames(html), []);
  assert.ok(html.includes('Plans could not be loaded'));
});
