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

test('Contact centre is on no tab of the public page, with or without Support records', () => {
  const html = render(live, tab('BUSINESS'));
  assert.ok(live.some((p) => p.product_line === 'SUPPORT'), 'the fixture has no Contact centre plans, so this proves nothing');
  assert.ok(!live.some((p) => p.product_line === 'CX'), 'the fixture has Support records, so this proves nothing');
  assert.ok(!html.includes(`pp-tab-${PRODUCT_SLUG.SUPPORT}`), 'a Contact centre tab is being drawn');
  /* And no Support tab either: the list has no Support plan, and the page has
     no ladder of its own to fill the tab with. */
  assert.ok(!html.includes(`pp-tab-${PRODUCT_SLUG.CX}`), 'a Support tab is being drawn with no Support plan on the list');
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
    const html = render(withRecords, q);
    assert.ok(cardNames(html).length === 3, `${q}: ${cardNames(html).join(', ')}`);
    assert.ok(!cardNames(html).includes('Enterprise'), `${q} shows an Enterprise card`);
    assert.ok(!columnNames(html).includes('Enterprise'), `${q} compares an Enterprise column`);
  }
  assert.equal(cardNames(render(withRecords, '')).at(-1), 'Enterprise', 'Business phone lost its Enterprise rung');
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

/* --- the tabs are the plan list's ---------------------------------------------
   A product line has a tab when the list carries a plan for it, and not
   otherwise. The page used to keep a ladder of its own for Sell and for
   Support - three rungs each, with prices typed into the portal - and print it
   whenever the list showed no plan on that line. A line the provider had
   hidden in the back office therefore stayed on sale here, at figures the back
   office could not change. `today` is that case: a list with no Sell and no
   Support plan on it. `withRecords` is the same list with the six records
   create-plans.sh publishes (deliverables/), which is what production has. */

const today = live.filter((p) => p.product_line !== 'SELL' && p.product_line !== 'CX');
const published = (dir: string, pre: string): PricingPlan[] => {
  const fs = require('node:fs');
  const path = require('node:path');
  return ['essentials', 'advanced', 'premium'].map((t) => ({
    ...JSON.parse(fs.readFileSync(path.join(process.cwd(), `deliverables/${dir}/${pre}-${t}.json`), 'utf8')),
    uuid: `${pre}-${t}-rec`,
  }));
};
const withRecords = [...today, ...published('cx-records', 'support'), ...published('sell-records', 'sell')] as PricingPlan[];
const tabNames = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*id="pp-tab-[^"]*"[^>]*>([^<]+)<\/button>/g)].map(([, n]) => n);
const cardTitles = (html: string): string[] =>
  [...html.matchAll(/<h2 class="pp-name"[^>]*>([^<]+)<\/h2>/g)].map(([, n]) => n);
void cardTitles;

/* What the page used to print from its own ladders. */
const TYPED_LADDER_PRICES = ['$45', '$99', '$155', '$95', '$135', '$170'];

test('four tabs, in order, when the list has a plan on each line: Business phone, Sell, Support, AI agents', () => {
  assert.deepEqual(tabNames(render(withRecords)), ['Business phone', 'Sell', 'Support', 'AI agents']);
});

test('a line with no plan on the list has no tab, and the page prints no ladder of its own', () => {
  assert.ok(today.some((p) => p.product_line === 'SUPPORT'), 'the fixture has no Contact centre plans');
  assert.ok(!today.some((p) => p.product_line === 'SELL' || p.product_line === 'CX'), 'the fixture still has Sell or Support records');
  assert.deepEqual(tabNames(render(today)), ['Business phone', 'AI agents']);
  /* Asking for the tab by name does not conjure it: the visitor lands on
     Business phone, with its own plans. */
  for (const q of ['?product=sell', '?product=support', '?product=contact-centre']) {
    const html = render(today, q);
    assert.deepEqual(cardNames(html), cardNames(render(today)), `${q} did not land on Business phone`);
    assert.ok(!cardNames(html).some((n) => /^(Sell|Support) (Essentials|Advanced|Premium)$/.test(n)), `${q}: a rung of the typed ladder is on the page`);
    for (const price of TYPED_LADDER_PRICES) assert.ok(!html.includes(`>${price}<`), `${q}: ${price}, a price typed into the portal, is printed`);
    assert.ok(!/The prices shown are the prices you pay/.test(html), `${q}: the ladder's note is still printed`);
  }
});

test('hiding every plan of a line in the back office takes the line off the page', () => {
  /* The records exist, and the provider has switched each one off the price
     list (show_on_pricing 0). */
  const hidden = withRecords.map((p) => (p.product_line === 'SELL' ? { ...p, show_on_pricing: 0 } : p)) as PricingPlan[];
  assert.deepEqual(tabNames(render(hidden)), ['Business phone', 'Support', 'AI agents']);
  const html = render(hidden, '?product=sell');
  assert.ok(!cardNames(html).some((n) => n.startsWith('Sell ')), 'a hidden Sell plan is on the page');
});

test('the source of the page holds no ladder to fall back on', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  assert.ok(!fs.existsSync(path.join(process.cwd(), 'src/lib/pricing-fallback.ts')), 'src/lib/pricing-fallback.ts is back');
  for (const file of ['src/pages/pricing/index.tsx', 'src/pages/pricing/plan-cards.tsx', 'src/lib/pricing-cards.ts']) {
    const code = fs.readFileSync(path.join(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/pricing-fallback|withCatalogueLines|catalogue_only|_LADDER\b/.test(code), `${file} still reaches for a ladder`);
  }
});

test('the Sell comparison is the dialer\'s own rows, and climbs only where the records do', () => {
  const html = render(withRecords, '?product=sell');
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
  const html = render(withRecords, '?product=sell');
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
  const pages = ['', '?product=sell', '?product=support', '?product=ai-agent'].map((q) => strip(render(withRecords, q)));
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

test('once the records exist, placement is the reference\'s: Essentials self-serve, Advanced and Premium Talk to sales with the price', () => {
  for (const [search, name, prices] of [['?product=sell', 'Sell', ['$45', '$99', '$155']], ['?product=support', 'Support', ['$95', '$135', '$170']]] as const) {
    const html = render(withRecords, search);
    const cards = html.split('<article').slice(1);
    const card = (tier: string) => cards.find((c) => c.includes(`data-plan="${name} ${tier}"`)) || '';
    assert.ok(card('Essentials'), `${name} Essentials card missing`);
    assert.ok(/Buy now/.test(card('Essentials')) && /Try free/.test(card('Essentials')), `${name} Essentials should be Buy now + Try free`);
    for (const tier of ['Advanced', 'Premium']) {
      assert.ok(/Talk to sales/.test(card(tier)) && !/Buy now/.test(card(tier)), `${name} ${tier} should be Talk to sales`);
    }
    /* The prices are the records' own - read off the files, not off a list here. */
    for (const p of prices) assert.ok(html.includes(p), `${name}: ${p} is not printed`);
  }
});

test('the Support description promises nothing its own comparison marks as missing', () => {
  const html = render(withRecords, '?product=support');
  const blurb = (html.match(/<p class="pp-blurb">([^<]*)<\/p>/) || [])[1] || '';
  assert.ok(blurb.length > 10, 'could not read the Support description');
  const gaps = tableRows(html).filter((r) => r.cells.every((c) => c === 'none')).map((r) => r.label);
  assert.ok(gaps.some((g) => /live assist/i.test(g)), 'the comparison no longer marks live assist as missing');
  assert.ok(!/real-time|real time|live assist|live coaching/i.test(blurb), `the description promises a missing feature: "${blurb}"`);
});

test('the Support comparison is read from the flags the Support records carry', () => {
  const html = render(withRecords, '?product=support');
  const cols = columnNames(html).filter((c) => c !== 'Enterprise');
  assert.deepEqual(cols, ['Support Essentials', 'Support Advanced', 'Support Premium']);
  const rows = tableRows(html);
  assert.ok(rows.length > 20, `only ${rows.length} comparison rows`);
  const ticks = rows.reduce((n, r) => n + r.cells.slice(0, 3).filter((c) => c === 'check').length, 0);
  assert.ok(ticks > 0, 'no row is ticked, so the flags were not carried across');
  /* Advanced adds the AI chat agent, Premium the four social channels. */
  const climbs = (r: { cells: Cell[] }) => r.cells[0] !== 'check' && r.cells[2] === 'check';
  assert.ok(rows.some(climbs), 'nothing is ticked on Premium that Essentials lacks: the ladder did not carry across');
  assert.ok(!rows.some((r) => r.cells[0] === 'check' && r.cells[2] === 'none'), 'Premium lacks something Essentials has');
});

test('old ?product=contact-centre links still land on the Support tab', () => {
  const support = cardNames(render(withRecords, '?product=support'));
  assert.deepEqual(support, ['Support Essentials', 'Support Advanced', 'Support Premium']);
  assert.deepEqual(cardNames(render(withRecords, '?product=contact-centre')), support);
});

test('the Sell tab shows the Sell plans on the list, whatever they are called', () => {
  const html = render(live, '?product=sell');
  const sell = live.filter((p) => p.product_line === 'SELL').map((p) => p.plan_name);
  assert.ok(sell.length, 'the fixture has no Sell records');
  assert.deepEqual([...cardNames(html)].sort(), [...sell].sort());
});

/* --- what each plan sells as an add-on -----------------------------------
   From the `addons` list each plan row carries (src/lib/plan-addons.ts). The
   names and prices below are ones the portal never held, so a figure on the
   page can only have come from the rows. */

const addon = (state: string, over: Record<string, unknown> = {}) => ({
  id: 'fax', name: 'Paper-free fax', per: 'number', state, price: 7.25, setup_fee: 1.5, purchasable: true, reason: null, ...over,
});
const meetings = (state: string, over: Record<string, unknown> = {}) => ({
  id: 'big-rooms', name: 'Bigger rooms', per: 'account', state, price: 31, setup_fee: 0, purchasable: true, reason: null, ...over,
});
const withAddons = [
  { ...standard, addons: [addon('INCLUDED', { price: 0, setup_fee: 0 }), meetings('ADD_ON')] },
  { ...pro, addons: [addon('ADD_ON'), meetings('ADD_ON', { price: null })] },
  /* As the server sends them: a NOT_AVAILABLE entry still carries the
     catalogue's price and a sentence about the signed-in company's own plan;
     an entry not sold from the Add-ons screen carries a price too. */
  { ...enterprise, addons: [addon('NOT_AVAILABLE', { price: 10, purchasable: false, reason: 'Fax is not available on your plan yet.' }), meetings('ADD_ON', { price: 12, purchasable: false, reason: 'Arranged with your account manager.' })] },
] as unknown as PricingPlan[];

test('each plan column says how THAT plan is sold the add-on: included, its price, or not available', () => {
  const html = render(withAddons, tab('BUSINESS'));
  assert.deepEqual(columnNames(html), ['Business phone Standard', 'Business phone Pro', 'Business phone Enterprise']);
  const fax = rowNamed(html, 'Paper-free fax');
  assert.ok(fax, 'the add-on the plan rows list has no row');
  /* Included on Standard; $7.25 a number a month, plus the one-off fee, on Pro;
     a dash on Enterprise. Nobody is signed in here, so the dash is explained
     by the plan - the server's sentence is about somebody's own plan, and is
     not shown. */
  assert.equal(fax!.cells[0], 'Included');
  assert.equal(fax!.cells[1], '$7.25 a number a monthplus $1.50 once');
  assert.equal(fax!.cells[2], 'none');
  assert.ok(html.includes('data-hint="Not available on this plan."'), 'the dash has no explanation on hover or focus');
  assert.ok(html.includes('<span class="sr-only"> Not available on this plan.</span>'), 'the explanation is not in the markup for a screen reader');
  assert.ok(!html.includes('on your plan'), 'a sentence about "your plan" is shown to somebody signed out');
  /* The catalogue's price on a NOT_AVAILABLE entry is not a price on that plan. */
  assert.ok(!/\$10\b/.test(strip(html.slice(html.indexOf('Paper-free fax')))), 'a price is printed for an add-on the plan does not sell');
  const rooms = rowNamed(html, 'Bigger rooms');
  assert.equal(rooms!.cells[0], '$31 a account a month');
  assert.equal(rooms!.cells[1], 'Price not set');
  /* Not sold from the Add-ons screen: said as that, with no price to buy it at. */
  assert.ok(String(rooms!.cells[2]).startsWith('Sold separately'), String(rooms!.cells[2]));
  assert.ok(!/\$12\b/.test(String(rooms!.cells[2])), 'a price is printed for something not sold from the Add-ons screen');
  assert.ok(!html.includes('Arranged with your account manager.'), 'the server\'s sentence is shown to somebody signed out');
  assert.ok(!html.includes('data-testid="pp-addons-words"'), 'the old-server sentence is printed beside real rows');
});

test('`addons: null` on the plan rows is read like the old server: a sentence, no rows', () => {
  const html = render(ladder.map((p) => ({ ...p, addons: null })) as unknown as PricingPlan[], tab('BUSINESS'));
  assert.ok(html.includes('data-testid="pp-addons-words"'), 'no sentence where the server could not read its add-ons');
  assert.ok(!html.includes('pp-groupname">Add-ons<'), 'an Add-ons section is drawn from nothing');
});

test('an add-on the plan rows do not list is not on the page, and nothing is called "Add-on" from a list of ours', () => {
  const html = render(withAddons, tab('BUSINESS'));
  const labels = tableRows(html).map((r) => r.label);
  for (const typed of ['Internet fax', 'Automatic spam call detection', 'Large meetings', 'Meeting room devices']) {
    assert.ok(!labels.includes(typed), `"${typed}", a row typed into the portal, is on the page`);
  }
  assert.ok(!tableRows(html).some((r) => r.cells.includes('Add-on')), 'a cell still says "Add-on" off a typed list');
});

test('plan rows with no add-on lists (the old server): a sentence, and no add-on row of ours', () => {
  const html = render(ladder, tab('BUSINESS'));
  const words = (html.match(/<p class="pp-compare-note" data-testid="pp-addons-words">([\s\S]*?)<\/p>/) || [])[1] || '';
  assert.ok(/shown on the Add-ons page/.test(strip(words)), `the comparison does not say where add-ons are: "${strip(words)}"`);
  assert.ok(!/[$\d]/.test(strip(words)), 'the sentence carries a figure');
  assert.ok(!tableRows(html).some((r) => r.cells.includes('Add-on')), 'a cell says "Add-on" with no list from the server');
  assert.ok(!rowNamed(html, 'Internet fax'), 'a typed fax row is back');
  assert.ok(!html.includes('pp-groupname">Add-ons<'), 'an Add-ons section is drawn with nothing from the server in it');
});

test('a quoted rung the page adds itself says "As agreed" for an add-on, not a price it was never given', () => {
  const html = render(withAddons.slice(0, 2), tab('BUSINESS'));
  assert.equal(columnNames(html).at(-1), 'Enterprise');
  assert.equal(rowNamed(html, 'Paper-free fax')!.cells[2], 'As agreed');
});

test('a page with no plans says so instead of rendering an empty grid', () => {
  const html = render([]);
  assert.deepEqual(cardNames(html), []);
  assert.ok(html.includes('Plans could not be loaded'));
});
