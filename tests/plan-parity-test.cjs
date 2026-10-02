/* The public comparison table's rows, without a browser.
 *   npx esbuild src/lib/plan-parity.ts --bundle --platform=node --format=cjs --outfile=tests/plan-parity.build.cjs
 *   node tests/plan-parity-test.cjs
 *
 * plan-parity.ts is what the pricing page actually renders - compare-table.tsx
 * calls buildParity, not buildCompare - and until now it had no test of its
 * own. These cases pin three things:
 *
 *   which rows a tab answers with, because for months every tab but the
 *   contact centre answered with the business-phone rows, so two AI agents
 *   were compared on internet fax and maximum meeting length;
 *
 *   what a quoted column prints, because a quoted plan's record is never
 *   filled in - nobody buys it through the checkout - and read literally it
 *   draws a column of dashes beside the plans it is meant to be the largest of;
 *
 *   that a gap stays a gap. Eight rows on the AI tab are things we do not have,
 *   and no amount of inheritance or negotiation may turn one into a tick.
 */
const f = require('./plan-parity.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const cost = (m) => [
  { type: 'MONTHLY', original_price: m, discount_enabled: false, discount_price: 0 },
  { type: 'YEARLY', original_price: m * 12, discount_enabled: false, discount_price: 0 },
];

/* The `ai` module as the live records carry it: two independent access flags,
   neither a superset of the other. */
const aiModule = (chat, voice) => ({ IS_SHOW: true, access: { CHAT: chat, VOICE: voice } });

/* The two live AI plans, as /api/plan/list returns them on 19 Sep 2026. */
const voice = {
  uuid: 'aiv', plan_name: 'AI voice agent', product_line: 'AI', tier: 'AI voice agent',
  tier_rank: 1, billing_model: 'PER_SEAT', min_seats: 1, licenses: 500, show_on_pricing: 1, status: 'A',
  ai_call_free_minutes: 100, ai_call_rate: '0.250', ai_message_free_reply: 0, ai_message_rate: '0.020',
  cost: cost(45),
  features: { plan_features: {
    ai: aiModule(false, true),
    billing: { IS_SHOW: true },
    reports: { IS_SHOW: true },
    monitoring: { IS_SHOW: true },
    virtual_numbers: { IS_SHOW: true },
    omni_channel: { IS_SHOW: false, access: { WHATSAPP: true, TELEGRAM: true, FACEBOOK: true, INSTAGRAM: true } },
    advance_call_management: { IS_SHOW: true, access: { RECORDING: false, TRANSCRIPTION: false, TRANSFER: true } },
  } },
};
const chat = {
  uuid: 'aic', plan_name: 'AI chat agent', product_line: 'AI', tier: 'AI chat agent',
  tier_rank: 2, billing_model: 'PER_SEAT', min_seats: 1, licenses: 500, show_on_pricing: 1, status: 'A',
  ai_call_free_minutes: 0, ai_call_rate: '0.250', ai_message_free_reply: 1000, ai_message_rate: '0.020',
  cost: cost(25),
  features: { plan_features: {
    ai: aiModule(true, false),
    billing: { IS_SHOW: true },
    reports: { IS_SHOW: true },
    monitoring: { IS_SHOW: true },
    virtual_numbers: { IS_SHOW: false },
    omni_channel: { IS_SHOW: false, access: { WHATSAPP: true, TELEGRAM: true } },
    advance_call_management: { IS_SHOW: true, access: { RECORDING: false, TRANSCRIPTION: false } },
  } },
};
/* The quoted plan as it exists today: a record nobody has configured, which is
   exactly the case the inheritance and the "As agreed" rules are written for. */
const scale = {
  uuid: 'ais', plan_name: 'AI agent', product_line: 'AI', tier: 'AI agent',
  tier_rank: 3, billing_model: 'QUOTE', min_seats: 1, show_on_pricing: 1, status: 'A',
  cost: cost(0),
  features: { plan_features: {} },
};
/* The same plan once somebody has switched its own flags on. */
const scaleConfigured = {
  ...scale,
  uuid: 'aisc',
  ai_message_free_reply: 5000,
  ai_message_rate: '0.015',
  features: { plan_features: { ai: aiModule(true, false), billing: { IS_SHOW: true } } },
};

const build = (plans) => f.buildParity(plans, 'MONTHLY', null, 'AI');
const allRows = (table) => table.sections.flatMap((s) => s.rows);
const row = (table, label) => allRows(table).find((r) => r.label === label);
const cellAt = (table, label, i) => {
  const r = row(table, label);
  return r ? r.cells[i] : null;
};
const says = (table, label, i, text) => {
  const c = cellAt(table, label, i);
  return !!c && c.kind === 'text' && c.text === text;
};
const ticks = (table, label, i) => {
  const c = cellAt(table, label, i);
  return !!c && c.kind === 'check';
};
const dash = (table, label, i) => {
  const c = cellAt(table, label, i);
  return !!c && c.kind === 'none';
};

console.log('  --- which rows a tab answers with ---');
t('the AI tab has AI rows of its own', f.sectionsForProduct('AI') === f.AI_PARITY_SECTIONS);
t('the contact centre keeps its own rows', f.sectionsForProduct('SUPPORT') === f.SUPPORT_PARITY_SECTIONS);
t('business phone is unchanged, and is still the fallback', f.sectionsForProduct('BUSINESS') === f.PARITY_SECTIONS
  && f.sectionsForProduct(undefined) === f.PARITY_SECTIONS);
t('Sell answers with the dialer rows, not the business-phone ones', f.sectionsForProduct('SELL') === f.SELL_PARITY_SECTIONS
  && !f.SELL_PARITY_SECTIONS.flatMap((s) => s.rows.map((r) => r.label)).some((l) => /fax|whiteboard|meeting/i.test(l)));
const aiLabels = f.AI_PARITY_SECTIONS.flatMap((s) => s.rows.map((r) => r.label.toLowerCase()));
t('no AI row asks about fax, whiteboards, hold queues or meeting length',
  !aiLabels.some((l) => /fax|whiteboard|hold queue|meeting|hd voice|porting/.test(l)));
t('every AI row label is used once', new Set(aiLabels).size === aiLabels.length);
t('the five AI sections are in a readable order',
  f.AI_PARITY_SECTIONS.map((s) => s.key).join() === 'ai_agent,ai_knowledge,ai_channels,ai_charges,ai_reporting');

console.log('  --- the two AI flags are two rows, not a ladder ---');
const both = build([voice, chat]);
t('the voice plan answers calls and not chat', ticks(both, 'Answers phone calls on its own', 0) && dash(both, 'Answers web chat on its own', 0));
t('the chat plan answers chat and not calls', ticks(both, 'Answers web chat on its own', 1) && dash(both, 'Answers phone calls on its own', 1));

console.log('  --- allowances and rates, read off the record ---');
t('the included minutes are printed', says(both, 'AI voice minutes included', 0, '100'));
t('an allowance of nothing on a priced plan is a dash, not a zero', dash(both, 'AI voice minutes included', 1));
t('the included replies are printed', says(both, 'AI replies included', 1, '1,000'));
t('the overage rate is money plus its unit', says(both, 'Each further voice minute', 0, '$0.25 a minute')
  && says(both, 'Each further reply', 1, '$0.02 a reply'));
t('a very large allowance reads as unlimited',
  says(build([{ ...chat, ai_message_free_reply: 999999999 }]), 'AI replies included', 0, 'Unlimited'));
t('a missing column is a dash rather than a zero or a NaN',
  dash(build([{ ...chat, ai_message_free_reply: null, ai_message_rate: '' }]), 'AI replies included', 0)
  && dash(build([{ ...chat, ai_message_free_reply: null, ai_message_rate: '' }]), 'Each further reply', 0));
t('no seat row on this tab, because the AI agent is not sold by the seat',
  !aiLabels.some((l) => /seat|users on the plan/.test(l)));

console.log('  --- the quoted column ---');
const solo = build([scale]);
/* The same quoted plan once chat is switched on in its record, and nothing
   else. This is the shape the owner is asked to put the record in while the
   voice runtime is down. */
const scaleChat = { ...scale, uuid: 'aisq', features: { plan_features: { ai: aiModule(true, false), billing: { IS_SHOW: true } } } };
const chatOnly = build([scaleChat]);
t('a blank allowance on a quoted plan that HAS the capability is negotiated, not absent',
  says(chatOnly, 'AI replies included', 0, 'As agreed') && says(chatOnly, 'Each further reply', 0, 'As agreed'));
t('an allowance for something the plan does not carry is a dash, not an offer to negotiate it',
  dash(chatOnly, 'AI voice minutes included', 0) && dash(chatOnly, 'Each further voice minute', 0));
t('a record with nothing switched on offers to negotiate nothing at all',
  dash(solo, 'AI replies included', 0) && dash(solo, 'AI voice minutes included', 0)
  && dash(solo, 'Each further reply', 0) && dash(solo, 'Each further voice minute', 0));
t('the guard is the flag on the record, so switching voice on is one flag and no code',
  says(build([{ ...scaleChat, features: { plan_features: { ai: aiModule(true, true) } } }]), 'AI voice minutes included', 0, 'As agreed'));
t('a quoted plan with its own numbers prints them instead of "As agreed"',
  says(build([scaleConfigured]), 'AI replies included', 0, '5,000')
  && says(build([scaleConfigured]), 'Each further reply', 0, '$0.015 a reply'));
t('a rate finer than a cent is not rounded up to one',
  says(build([scaleConfigured]), 'Each further reply', 0, '$0.02 a reply') === false
  && says(build([{ ...chat, ai_message_rate: '1' }]), 'Each further reply', 0, '$1.00 a reply'));
t('a quoted plan alone still shows its own flags',
  ticks(build([scaleConfigured]), 'Answers web chat on its own', 0)
  && dash(build([scaleConfigured]), 'Answers phone calls on its own', 0));
t('an unconfigured quoted plan standing alone has nothing to inherit and says so',
  dash(solo, 'Answers web chat on its own', 0));

console.log('  --- a quoted column beside priced ones ---');
const ladder = build([voice, chat, scale]);
t('the quoted column inherits every tick the priced plans have',
  ticks(ladder, 'Answers phone calls on its own', 2) && ticks(ladder, 'Answers web chat on its own', 2));
t('it inherits from every plan below it, not only the one directly beneath',
  ticks(ladder, 'One of your own phone numbers', 2) && ticks(ladder, 'One of your own phone numbers', 0)
  && dash(ladder, 'One of your own phone numbers', 1));
t('the quoted column is the fullest column',
  allRows(ladder).filter((r) => r.cells[2].kind === 'check').length
    >= Math.max(
      allRows(ladder).filter((r) => r.cells[0].kind === 'check').length,
      allRows(ladder).filter((r) => r.cells[1].kind === 'check').length,
    ));
t('inheriting never takes a tick away from a priced column, nor adds one to it',
  ticks(ladder, 'Answers phone calls on its own', 0) && dash(ladder, 'Answers phone calls on its own', 1)
  && ticks(ladder, 'Answers web chat on its own', 1) && dash(ladder, 'Answers web chat on its own', 0));
t('a priced plan below a quoted one still inherits nothing',
  dash(build([scale, chat]), 'Answers web chat on its own', 0));

console.log('  --- a gap stays a gap ---');
const GAPS = [
  'Charged only when the AI takes a real action',
  'A prepaid credit pool shared across every channel',
  'WhatsApp, answered by the AI',
  'Facebook and Instagram, answered by the AI',
  'Telegram, answered by the AI',
  'SMS, answered by the AI',
  'Email, answered by the AI',
  'The AI scores each conversation for satisfaction',
];
t('all eight gaps are listed rather than quietly dropped', GAPS.every((l) => !!row(ladder, l)));
t('a gap is a dash in every column, the quoted one included',
  GAPS.every((l) => row(ladder, l).cells.every((c) => c.kind === 'none')));
t('the omni-channel flags on the record cannot turn an AI gap into a tick',
  build([{ ...voice, features: { plan_features: { ...voice.features.plan_features, omni_channel: { IS_SHOW: true, access: { WHATSAPP: true, TELEGRAM: true } } } } }])
    .sections.flatMap((s) => s.rows)
    .filter((r) => /WhatsApp|Telegram/.test(r.label))
    .every((r) => r.cells.every((c) => c.kind === 'none')));
t('nothing on the AI tab claims a recording or a transcript of an AI call',
  !aiLabels.some((l) => /record|transcript/.test(l)));

console.log('  --- what the section headers count ---');
const charges = ladder.sections.find((s) => s.key === 'ai_charges');
t('"have" counts the rows with something in them, "total" counts them all',
  charges.total === 5 && charges.have === 5 && charges.have <= charges.total);
const channels = ladder.sections.find((s) => s.key === 'ai_channels');
t('a section that is mostly gaps says so honestly', channels.total === 7 && channels.have === 2);

console.log('  --- the column heads ---');
t('the quoted column is marked quoted and prints no price',
  ladder.columns[2].quoted === true && ladder.columns[2].priceLine === 'Priced on a quote'
  && ladder.columns[0].quoted === false);

console.log('  --- what a plan sells as an add-on is the plan row\'s own list ---');
/* The table used to decide add-on cells itself: a row named an add-on, and a
   plan without the feature printed the word "Add-on" - the same on every plan,
   whatever the provider had set for that plan. Fax was worse: a tick wherever
   the plan record carried `messages.access.FAX`, which the back office turns
   on for every new plan. The cells are the server's now: each plan row's
   `addons` list (src/lib/plan-addons.ts). Names and prices here are ones the
   portal never held. */
const phone = (over = {}) => ({
  uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', tier_rank: 1,
  billing_model: 'PER_SEAT', min_seats: 1, licenses: 50, show_on_pricing: 1, status: 'A', cost: cost(20),
  features: { plan_features: {
    messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: true }, action: { send_fax: true } },
    virtual_numbers: { IS_SHOW: true },
  } },
  ...over,
});
const fax = (state, over = {}) => ({ id: 'fax', name: 'Paper-free fax', per: 'number', state, price: 7.25, setup_fee: 1.5, purchasable: true, reason: null, ...over });
const rooms = (state, over = {}) => ({ id: 'big-rooms', name: 'Bigger rooms', per: 'account', state, price: 31, setup_fee: 0, purchasable: true, reason: null, ...over });
const business = (plans) => f.buildParity(plans, 'MONTHLY', null, 'BUSINESS');
const three = business([
  phone({ uuid: 'a', addons: [fax('INCLUDED', { price: 0, setup_fee: 0 }), rooms('ADD_ON')] }),
  phone({ uuid: 'b', addons: [fax('ADD_ON'), rooms('ADD_ON', { price: null })] }),
  phone({ uuid: 'c', addons: [fax('NOT_AVAILABLE', { reason: 'Fax is not sold on this plan.' })] }),
]);
const addOnSection = three.sections.find((sec) => sec.key === f.ADD_ONS_SECTION_KEY);
t('the add-ons are a section of their own, last, named from the server\'s rows',
  !!addOnSection && three.sections.at(-1) === addOnSection && addOnSection.rows.map((r) => r.label).join() === 'Paper-free fax,Bigger rooms');
t('a plan that includes it says Included', says(three, 'Paper-free fax', 0, 'Included'));
t('a plan that sells it prints that plan\'s price and unit, and the one-off fee under it',
  says(three, 'Paper-free fax', 1, '$7.25 a number a month') && cellAt(three, 'Paper-free fax', 1).sub === 'plus $1.50 once');
t('a plan that does not sell it gets a dash, explained by the plan - signed out, the server\'s sentence is not shown',
  dash(three, 'Paper-free fax', 2) && cellAt(three, 'Paper-free fax', 2).hint === 'Not available on this plan.');
const threeSignedIn = f.buildParity([
  phone({ uuid: 'c', addons: [fax('NOT_AVAILABLE', { price: 10, purchasable: false, reason: 'Fax is not available on your plan yet.' }), rooms('ADD_ON', { price: 12, purchasable: false, reason: 'Bought where the room is booked.' })] }),
], 'MONTHLY', null, 'BUSINESS', true);
t('signed in, the server\'s sentence follows the plan\'s wording',
  cellAt(threeSignedIn, 'Paper-free fax', 0).hint === 'Not available on this plan. Fax is not available on your plan yet.');
t('a NOT_AVAILABLE cell prints no price, though its entry carries the catalogue\'s', dash(threeSignedIn, 'Paper-free fax', 0) && !/\$|10/.test(JSON.stringify(cellAt(threeSignedIn, 'Paper-free fax', 0))));
t('something not sold from the Add-ons screen says "Sold separately" and prints no price',
  says(threeSignedIn, 'Bigger rooms', 0, 'Sold separately') && cellAt(threeSignedIn, 'Bigger rooms', 0).hint === 'Bought where the room is booked.'
  && !/\$|12/.test(JSON.stringify(cellAt(threeSignedIn, 'Bigger rooms', 0))));
t('a price that is not set says so, and prints no figure', says(three, 'Bigger rooms', 1, 'Price not set'));
t('a plan whose list leaves an add-on out does not offer it', dash(three, 'Bigger rooms', 2) && /Not offered/.test(cellAt(three, 'Bigger rooms', 2).hint));
t('the section counts its rows like any other', addOnSection.total === 2 && addOnSection.have === 2 && three.addOnsWords === null);
t('no add-on cell is a tick: a quoted column inherits capabilities, never a price',
  addOnSection.rows.every((r) => r.cells.every((c) => c.kind !== 'check')));
/* The plan's own flags decide nothing about an add-on. */
const flagsOff = business([phone({ addons: [fax('INCLUDED', { price: 0 })], features: { plan_features: { messages: { IS_SHOW: true, access: { FAX: false } } } } })]);
const flagsOn = business([phone({ addons: [fax('NOT_AVAILABLE')] })]);
t('fax included by the provider is Included though the plan\'s FAX flag is off', says(flagsOff, 'Paper-free fax', 0, 'Included'));
t('fax taken off a plan is a dash though the plan\'s FAX flag is on', dash(flagsOn, 'Paper-free fax', 0));
/* With no lists from the server there are no add-on rows and no fallback. */
const oldServer = business([phone(), phone({ uuid: 'b' })]);
t('plan rows with no `addons`: no add-on section, and a sentence in its place',
  !oldServer.sections.some((sec) => sec.key === f.ADD_ONS_SECTION_KEY) && /Add-ons page/.test(oldServer.addOnsWords) && !/[$\d]/.test(oldServer.addOnsWords));
const everyCell = (table) => table.sections.flatMap((sec) => sec.rows.flatMap((r) => r.cells));
t('and no cell anywhere says "Add-on" from a list of the portal\'s', !everyCell(oldServer).some((c) => c.kind === 'text' && c.text === 'Add-on')
  && !everyCell(three).some((c) => c.kind === 'text' && c.text === 'Add-on'));
t('the rows that were only ever add-ons are gone from the feature sections',
  !f.PARITY_SECTIONS.flatMap((sec) => sec.rows.map((r) => r.label)).some((l) => /^(Internet fax|Automatic spam call detection|Large meetings|Meeting room devices)$/.test(l)));
t('no feature row names an add-on any more', [f.PARITY_SECTIONS, f.SUPPORT_PARITY_SECTIONS, f.SELL_PARITY_SECTIONS, f.AI_PARITY_SECTIONS]
  .every((set) => set.every((sec) => sec.rows.every((r) => !('addon' in r)))));
/* A feature the plan carries is still a tick; one it lacks is a dash, not an offer. */
t('a feature row still ticks where the plan carries it', ticks(three, 'Additional numbers', 0));
t('and is a dash where it does not', dash(business([phone({ features: { plan_features: { virtual_numbers: { IS_SHOW: false } } } })]), 'Additional numbers', 0));
/* A column with no record behind it - the quoted rung the page adds. */
const withQuoted = business([phone({ addons: [fax('ADD_ON')] }), { uuid: 'enterprise-business', plan_name: 'Enterprise', billing_model: 'QUOTE', product_line: 'BUSINESS', licenses: null, cost: null }]);
t('a quoted column with no list says "As agreed", like its other blanks', says(withQuoted, 'Paper-free fax', 1, 'As agreed'));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
