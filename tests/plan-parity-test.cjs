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

console.log('  --- fax is an add-on, never a plan tick ---');
/* docs/FAX-LICENCE-MODEL.md: "Fax is never part of a seat plan. It is sold as
   a fax-line licence, a recurring add-on available on every plan the provider
   allows it on." The row used to read the plan's `messages.access.FAX` flag
   and print a tick where it was on - and the back office creates every new
   plan with that flag on - so the pricing page said "included" of something
   the Add-ons page sells the same company a licence for. */
const FAX = 'Internet fax';
const phone = (over = {}) => ({
  uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', tier_rank: 1,
  billing_model: 'PER_SEAT', min_seats: 1, licenses: 50, show_on_pricing: 1, status: 'A', cost: cost(20),
  fax_rate_card_uuid: '8c0e5d5e-0000-4000-8000-00000000fa01',
  features: { plan_features: { messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: false }, action: { send_fax: false } } } },
  ...over,
});
const withFlag = (on) => ({ plan_features: { messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: on }, action: { send_fax: on } } } });
const business = (plans) => f.buildParity(plans, 'MONTHLY', null, 'BUSINESS');
const faxRow = f.PARITY_SECTIONS.flatMap((sec) => sec.rows).find((r) => r.label === FAX);
t('the fax row is not read off a plan flag', !!faxRow && faxRow.module === undefined && faxRow.access === undefined && faxRow.soldSeparately === true);
t('a plan with fax rates sells it as an add-on', says(business([phone()]), FAX, 0, 'Add-on'));
t('the plan\'s FAX flag being ON does not make it a tick', says(business([phone({ features: withFlag(true) })]), FAX, 0, 'Add-on')
  && !ticks(business([phone({ features: withFlag(true) })]), FAX, 0));
t('nor does the flag being off take the add-on away', says(business([phone({ features: withFlag(false) })]), FAX, 0, 'Add-on'));
t('the one-plan reader agrees', f.parityCell(faxRow, phone({ features: withFlag(true) })).text === 'Add-on');
/* Round 3: a plan with no fax rate card is not sold fax - there is nothing to
   price a page by. Only a record that SAYS it has none. */
t('a plan whose record has no fax rate card gets a dash, not an offer',
  dash(business([phone({ fax_rate_card_uuid: null })]), FAX, 0) && dash(business([phone({ fax_rate_card_uuid: '' })]), FAX, 0)
  && dash(business([phone({ fax_rate_card_uuid: '   ' })]), FAX, 0));
t('and the dash is not turned back into "Add-on"', f.parityCell(faxRow, phone({ fax_rate_card_uuid: null })).kind === 'none');
const noColumn = phone(); delete noColumn.fax_rate_card_uuid;
t('a column with no record behind it says nothing about rate cards, and nothing said is not "no"',
  says(business([noColumn]), FAX, 0, 'Add-on'));
const quotedPhone = { uuid: 'enterprise-business', plan_name: 'Enterprise', billing_model: 'QUOTE', product_line: 'BUSINESS', licenses: null, cost: null };
const mixed = business([phone(), phone({ uuid: 'basic', plan_name: 'Basic', fax_rate_card_uuid: null }), quotedPhone]);
t('each column answers for its own plan', says(mixed, FAX, 0, 'Add-on') && dash(mixed, FAX, 1) && says(mixed, FAX, 2, 'Add-on'));
t('a quoted column never turns the row into a tick by inheriting', mixed.sections.flatMap((sec) => sec.rows).find((r) => r.label === FAX).cells.every((c) => c.kind !== 'check'));
/* The other add-on rows are unchanged: read off the plan first, "Add-on" where
   the plan does not carry it. */
const numbersOn = { plan_features: { virtual_numbers: { IS_SHOW: true }, messages: { IS_SHOW: true, access: { FAX: false } } } };
t('a row that IS part of some plans still ticks where the plan carries it', ticks(business([phone({ features: numbersOn })]), 'Additional numbers', 0));
t('and still says "Add-on" where it does not', says(business([phone()]), 'Additional numbers', 0, 'Add-on'));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
