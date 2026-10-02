/* The statement of account, as data — in the shape a customer expects a
 * phone-system bill to take.
 *
 * The reference platforms' invoices all read the same way, and customers who
 * have used one expect the next to match: a billing summary on top (what is
 * due, when, what credit was applied, how much of it is tax), then user
 * licences with their add-ons nested under the licence they belong to, then
 * other services and credits not tied to a licence, then what changed
 * mid-cycle, then taxes and fees, then payments. That order is followed here.
 * One section is ours alone: "included in the plan, and how much is used",
 * because a prepaid, allowance-based plan has to show its allowances somewhere.
 *
 * Two sources, never mixed:
 *
 *   buildStatement()    the customer's REAL statement — from current-plan-detail,
 *                       the billing ledger, the plan record and the wallet. Where
 *                       the platform does not count something yet, the line says
 *                       so; nothing is estimated.
 *   exampleStatement()  a SAMPLE built from the LIVE plan records and the
 *                       server's add-on catalogue, for the richest plan on sale
 *                       with the add-ons this account is offered, so every
 *                       section of the bill has something in it. Plan and
 *                       add-on prices are the server's; quantities and usage
 *                       are invented on purpose; it is flagged `example: true`
 *                       and the screen watermarks it. Never shown to anyone
 *                       but an administrator.
 *
 * No add-on price is kept in the portal. The example's add-on lines are priced
 * from `GET /api/company-addon/catalogue` (handed in as `readCatalogue()` read
 * it); an add-on the catalogue does not list, or lists with no price, has no
 * line, and when the catalogue did not arrive at all the example says so in
 * words in place of the lines - it never fills in a figure of its own.
 */

import type { CatalogueRow } from './addons';
import { knownNumber, roundMoney } from './billing-money';

export type Money = number | null;
export type LineKind = 'charge' | 'credit' | 'info';
export type LineStatus = 'settled' | 'pending' | 'failed';

export interface BillLine {
  label: string;
  detail?: string;
  /* Quantity and unit price where the charge genuinely has them ("8 seats ×
     $125.00"), because a checkable line is worth more than a total. */
  qty?: number | null;
  unit?: string;
  rate?: Money;
  amount: Money;
  kind: LineKind;
  date?: string | null;
  ref?: string | null;
  status?: LineStatus;
  /* Add-ons sit under the licence they belong to, as on the reference bill. */
  children?: BillLine[];
}

export interface AllowanceLine {
  label: string;
  /* Raw stored values; the screen renders them through the allowance meter so
     the unlimited sentinel is never printed as a number. */
  included: unknown;
  used: unknown;
  unit: string;
  note?: string;
}

export type SectionId = 'licences' | 'other' | 'beyond' | 'changes' | 'taxes' | 'payments';

export interface BillSection {
  id: SectionId;
  title: string;
  blurb: string;
  lines: BillLine[];
  /* Sum of the lines this section counts (settled charges, or settled
     credits for payments); null when nothing is priced. */
  subtotal: Money;
}

export interface Statement {
  example: boolean;
  period: { start: string | null; end: string | null };
  plan: { name: string; price: Money; per: string; seats: number | null; trial: boolean };
  /* The billing summary, as the reference prints it on top of every invoice. */
  summary: {
    totalDue: Money;
    dueDate: string | null;
    creditsApplied: Money;
    totalTax: Money;
    /* Ours: a prepaid wallet has a balance a bill must show. */
    wallet: Money;
    pending: Money;
    failed: Money;
  };
  sections: BillSection[];
  allowances: AllowanceLine[];
}

/* ------------------------------------------------------------------ ledger */

/* The billing ledger's `type` enum, sorted into the bill's sections. A type this
   list does not know goes to "other" as a charge rather than being dropped: a
   charge the customer cannot see is worse than one filed under the wrong
   heading. */
const SECTION_OF_TYPE: Record<string, SectionId> = {
  'Plan Payment': 'licences',
  'Plan Renew': 'licences',
  'Monthly Charge': 'licences',
  'Trial Plan': 'licences',
  'License Purchase': 'changes',
  /* An add-on bought mid-cycle is a licence line, nested on the reference bill. */
  'Add-on Purchase': 'licences',
  'Storage Payment': 'other',
  'DID Purchase': 'other',
  'DID Charges': 'other',
  'DID Monthly Charges': 'other',
  'DID Renew': 'other',
  'Balance Deduct': 'beyond',
  'Credit Expire': 'other',
  'Account Refill': 'payments',
  TOPUP: 'payments',
  'Free Credit': 'payments',
  'Referral Amount': 'payments',
  Refund: 'payments',
};

const CREDIT_TYPES = new Set(['Account Refill', 'TOPUP', 'Free Credit', 'Referral Amount', 'Refund']);

export const statusOf = (raw: unknown): LineStatus | undefined => {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'completed' || s === 'success' || s === 'paid') return 'settled';
  if (s === 'processing' || s === 'pending') return 'pending';
  if (s === 'failed' || s === 'cancelled' || s === 'canceled') return 'failed';
  return undefined;
};

export const amountOf = (txn: any): Money =>
  knownNumber(txn?.tax_detail?.total_amount) ?? knownNumber(txn?.amount);

export const taxOf = (txn: any): Money => knownNumber(txn?.tax_detail?.tax_amount);

export const sectionOf = (txn: any): SectionId => SECTION_OF_TYPE[String(txn?.type ?? '')] ?? 'other';

export const kindOf = (txn: any): LineKind => (CREDIT_TYPES.has(String(txn?.type ?? '')) ? 'credit' : 'charge');

/* Whether a ledger row belongs to the statement period. A row with no date is
   kept — hiding an undated charge would understate what was taken. */
export const inPeriod = (txn: any, start: string | null): boolean => {
  if (!start) return true;
  const when = Date.parse(String(txn?.created_at ?? ''));
  const from = Date.parse(start);
  if (Number.isNaN(when) || Number.isNaN(from)) return true;
  return when >= from;
};

export const lineFromTxn = (txn: any): BillLine => ({
  label: String(txn?.type ?? 'Charge'),
  detail: txn?.desc ? String(txn.desc) : undefined,
  amount: amountOf(txn),
  kind: kindOf(txn),
  date: txn?.created_at ?? null,
  ref: txn?.bill_no ?? null,
  status: statusOf(txn?.status),
});

const flat = (lines: BillLine[]): BillLine[] => lines.flatMap((l) => [l, ...(l.children ?? [])]);

const sum = (lines: BillLine[], pick: (l: BillLine) => boolean): Money => {
  let total = 0;
  let any = false;
  for (const l of flat(lines)) {
    if (!pick(l) || l.amount === null) continue;
    total += l.amount;
    any = true;
  }
  return any ? roundMoney(total) : null;
};

const settledCharge = (l: BillLine) => l.kind === 'charge' && (l.status ?? 'settled') === 'settled';
const settledCredit = (l: BillLine) => l.kind === 'credit' && (l.status ?? 'settled') === 'settled';

const SECTION_META: Record<SectionId, { title: string; blurb: string }> = {
  licences: { title: 'User licences', blurb: 'The plan seats billed this period, with the add-ons that belong to each licence underneath it.' },
  other: { title: 'Other services and credits', blurb: 'Numbers, storage and one-off services not tied to a user licence.' },
  beyond: { title: 'Usage beyond the plan', blurb: 'Calls, texts and AI beyond what the plan includes, at the published rate.' },
  changes: { title: 'Changes this period', blurb: 'Seats added or removed mid-cycle, charged for the part of the period they were in use.' },
  taxes: { title: 'Taxes and fees', blurb: 'Assessed on the charges above, based on the billing address on the account.' },
  payments: { title: 'Payments and credits', blurb: 'Money that came into the account this period, and credit applied to it.' },
};

const section = (id: SectionId, lines: BillLine[]): BillSection => ({
  id,
  ...SECTION_META[id],
  lines,
  subtotal: id === 'payments' ? sum(lines, settledCredit) : sum(lines, settledCharge),
});

export const periodWord = (planDuration: unknown): string => {
  const m = knownNumber(planDuration);
  if (m === 12) return 'year';
  if (m === 6) return 'six months';
  if (m === 3) return 'quarter';
  return 'month';
};

/* ------------------------------------------------------------------ real */

export interface LiveInputs {
  /* current_plan_details from /api/user/current-plan-detail */
  planDetail: any;
  /* license_detail and next_billing_details from the same call */
  licenceDetail?: any;
  nextBilling?: any;
  /* the company's own row from /api/plan/list, when it can be found */
  planRecord?: any;
  /* /api/billing/list rows, every page */
  transactions: any[];
  /* company_info.amount */
  wallet: unknown;
}

export const buildStatement = (input: LiveInputs): Statement => {
  const pd = input.planDetail ?? {};
  const rec = input.planRecord ?? {};
  const start = pd?.plan_start_date ?? null;
  const end = pd?.plan_expiration_date ?? null;
  const seats = knownNumber(input.licenceDetail?.total_licenses) ?? knownNumber(pd?.licenses) ?? null;
  const price = knownNumber(pd?.discount_enabled ? pd?.discount_price : pd?.original_price);

  const rows = (input.transactions ?? []).filter((t) => inPeriod(t, start));
  const by: Record<SectionId, BillLine[]> = { licences: [], other: [], beyond: [], changes: [], taxes: [], payments: [] };
  let taxTotal = 0;
  let anyTax = false;
  for (const t of rows) {
    by[sectionOf(t)].push(lineFromTxn(t));
    const tax = taxOf(t);
    if (tax !== null && statusOf(t?.status) !== 'failed') {
      taxTotal += tax;
      anyTax = true;
    }
  }
  for (const k of Object.keys(by) as SectionId[]) {
    by[k].sort((a, b) => Date.parse(String(b.date ?? '')) - Date.parse(String(a.date ?? '')));
  }
  /* Tax is recorded per charge, not as its own ledger row; the section shows the
     total the charges carried so the summary and the section agree. */
  if (anyTax) {
    by.taxes.push({ label: 'Taxes and fees on the charges above', detail: 'As recorded with each charge', amount: roundMoney(taxTotal), kind: 'charge', status: 'settled' });
  }

  const allowances: AllowanceLine[] = [
    {
      label: 'Domestic calling',
      included: pd?.call_duration,
      used: pd?.call_duration_used,
      unit: 'min',
      note: knownNumber(pd?.call_duration_used) === null ? 'Minutes are not counted back to this screen yet.' : undefined,
    },
    {
      label: 'Text messages',
      included: knownNumber(rec?.free_sms) !== null && seats ? Number(rec.free_sms) * seats : pd?.sms,
      used: pd?.sms_used,
      unit: 'texts',
      note: knownNumber(pd?.sms_used) === null ? 'Texts are taken from the plan allowance; the running total is not published to this screen yet.' : undefined,
    },
  ];
  if (knownNumber(rec?.intl_pool_minutes)) {
    allowances.push({
      label: 'International landline minutes',
      included: Number(rec.intl_pool_minutes) * (seats ?? 1),
      used: null,
      unit: 'min',
      note: 'Pooled across the account, 20 countries, landlines only. Counted by the usage meter; not published to this screen yet.',
    });
  }
  if (knownNumber(rec?.ai_message_free_reply)) {
    allowances.push({
      label: 'AI replies',
      included: Number(rec.ai_message_free_reply) * (seats ?? 1),
      used: null,
      unit: 'replies',
      note: 'Counted and charged by the AI meter; the running total is not published to this screen yet.',
    });
  }
  if (knownNumber(rec?.ai_call_free_minutes)) {
    allowances.push({
      label: 'AI voice minutes',
      included: Number(rec.ai_call_free_minutes) * (seats ?? 1),
      used: null,
      unit: 'min',
      note: 'Counted and charged by the AI meter; the running total is not published to this screen yet.',
    });
  }

  const sections = (['licences', 'other', 'beyond', 'changes', 'taxes', 'payments'] as SectionId[]).map((id) => section(id, by[id]));
  const all = ([] as BillLine[]).concat(...Object.values(by));
  const creditsApplied = sum(all, settledCredit);
  return {
    example: false,
    period: { start, end },
    plan: { name: String(pd?.plan_name ?? 'Current plan'), price, per: periodWord(pd?.plan_duration), seats, trial: pd?.is_trial === 'Y' },
    summary: {
      /* Owing = what has been raised but not taken: still processing, or failed
         and awaiting another attempt. Nothing that completed is due again. */
      totalDue: sum(all, (l) => l.kind === 'charge' && (l.status === 'pending' || l.status === 'failed')),
      dueDate: input.nextBilling?.next_billing_date ?? null,
      creditsApplied,
      totalTax: anyTax ? roundMoney(taxTotal) : null,
      wallet: knownNumber(input.wallet),
      pending: sum(all, (l) => l.status === 'pending'),
      failed: sum(all, (l) => l.status === 'failed'),
    },
    sections,
    allowances,
  };
};

/* ------------------------------------------------------------------ example */

const monthlyOf = (row: any): number =>
  knownNumber((Array.isArray(row?.cost) ? row.cost : []).find((c: any) => c?.type === 'MONTHLY')?.original_price) ?? 0;

/* The add-on catalogue the example is priced from: the rows the server sent,
   or null when it sent none. */
export type ExampleCatalogue = CatalogueRow[] | null | undefined;

/* One add-on line of the example, priced by the server's row for it. No row,
   no price on the row, or a row the plan includes at no charge: no line - a
   line cannot be shown for something with no price to show. 0 is what an unset
   price looks like in the catalogue, so it is not a price either. */
const addOnLine = (catalogue: ExampleCatalogue, id: string, qty: number, detail: string, date: string, ref: string): BillLine | null => {
  const row = (catalogue ?? []).find((candidate) => candidate.id === id);
  if (!row || row.includedWithPlan || row.price === null || !(row.price > 0)) return null;
  return { label: row.name, detail, qty, unit: row.per || undefined, rate: row.price, amount: roundMoney(row.price * qty), kind: 'charge', date, ref, status: 'settled' };
};

/* The one-off fee the server set on an add-on, as a line of its own in the
   month the add-on is first bought. */
const addOnFeeLine = (catalogue: ExampleCatalogue, id: string, detail: string, date: string, ref: string): BillLine | null => {
  const row = (catalogue ?? []).find((candidate) => candidate.id === id);
  if (!row || row.includedWithPlan || row.setupFee === null || !(row.setupFee > 0)) return null;
  return { label: `${row.name} — one-off fee`, detail, qty: 1, unit: row.per || undefined, rate: row.setupFee, amount: row.setupFee, kind: 'charge', date, ref, status: 'settled' };
};

/* Said in the example where its add-on lines would be, when the catalogue did
   not arrive. Words only: there is no figure to put there. */
export const EXAMPLE_ADD_ONS_NOT_SENT =
  'Add-on prices come from this account\u2019s add-on list, which could not be read just now, so the example shows no add-on lines.';
const addOnsNotSentLine = (date: string): BillLine => ({
  label: 'Add-ons',
  detail: EXAMPLE_ADD_ONS_NOT_SENT,
  amount: null,
  kind: 'info',
  date,
});

/* The richest plan on sale: the Contact centre Premium row when it is there,
   else the dearest per-seat plan shown. Every add-on is hung off it, so every
   section of the bill has something in it to review. */
export const pickExamplePlan = (rows: any[]): any => {
  const shown = (rows ?? []).filter((r) => Number(r?.show_on_pricing ?? 1) === 1 && String(r?.billing_model ?? 'PER_SEAT') === 'PER_SEAT');
  return (
    shown.find((r) => r?.product_line === 'SUPPORT' && String(r?.tier) === 'Premium') ??
    shown.sort((a, b) => monthlyOf(b) - monthlyOf(a))[0] ??
    null
  );
};

export const exampleStatement = (rows: any[], today = new Date(), catalogue: ExampleCatalogue = null): Statement => {
  const plan = pickExamplePlan(rows) ?? {};
  const aiVoice = (rows ?? []).find((r) => r?.product_line === 'AI' && /voice/i.test(String(r?.tier ?? r?.plan_name)));
  const aiChat = (rows ?? []).find((r) => r?.product_line === 'AI' && /chat/i.test(String(r?.tier ?? r?.plan_name)));
  const seats = 8;
  const price = monthlyOf(plan);
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const on = (day: number) => iso(new Date(start.getFullYear(), start.getMonth(), Math.min(day, end.getDate())));
  const daysInMonth = end.getDate();

  /* User licences, add-ons nested under the licence they belong to. */
  const perSeat = [addOnLine(catalogue, 'ai-copilot', seats, `${seats} seats`, on(1), 'EX-A1'), addOnLine(catalogue, 'screen-capture', seats, `${seats} seats`, on(1), 'EX-A2')].filter(Boolean) as BillLine[];
  const licences: BillLine[] = [
    {
      label: `${plan.plan_name ?? 'Plan'} — ${seats} seats`,
      detail: `${seats} × $${price.toFixed(2)} a seat, the month`,
      qty: seats, unit: 'seat', rate: price, amount: roundMoney(price * seats), kind: 'charge', date: on(1), ref: 'EX-1001', status: 'settled',
      children: perSeat,
    },
    ...(aiVoice
      ? [{ label: `${aiVoice.plan_name} — 1 seat`, detail: `1 × $${monthlyOf(aiVoice).toFixed(2)}, includes ${aiVoice.ai_call_free_minutes ?? 100} voice minutes`, qty: 1, unit: 'seat', rate: monthlyOf(aiVoice), amount: monthlyOf(aiVoice), kind: 'charge' as LineKind, date: on(1), ref: 'EX-1002', status: 'settled' as LineStatus }]
      : []),
    ...(aiChat
      ? [{ label: `${aiChat.plan_name} — 1 seat`, detail: `1 × $${monthlyOf(aiChat).toFixed(2)}, includes ${aiChat.ai_message_free_reply ?? 1000} replies`, qty: 1, unit: 'seat', rate: monthlyOf(aiChat), amount: monthlyOf(aiChat), kind: 'charge' as LineKind, date: on(1), ref: 'EX-1003', status: 'settled' as LineStatus }]
      : []),
  ];

  /* Other services: numbers, devices, one-offs. */
  const other: BillLine[] = [
    addOnLine(catalogue, 'toll-free', 1, '1 number, the month', on(1), 'EX-N1'),
    addOnLine(catalogue, 'extra-number', 3, '3 numbers, the month', on(1), 'EX-N2'),
    addOnLine(catalogue, 'fax', 2, '2 fax lines, the month', on(1), 'EX-N4'),
    addOnLine(catalogue, 'spam-watch', 2, '2 numbers watched', on(1), 'EX-N3'),
    addOnLine(catalogue, 'room-device', 2, '2 meeting-room phones', on(1), 'EX-D1'),
    addOnLine(catalogue, 'large-meeting', 1, '1 host', on(1), 'EX-D2'),
    addOnLine(catalogue, 'compliance', 1, 'Brand registration, the month', on(1), 'EX-C1'),
    /* The registration fee used to be a figure typed in here. It is the
       catalogue's one-off fee for that add-on, when it has one. */
    addOnFeeLine(catalogue, 'compliance', 'First month only', on(1), 'EX-C2'),
    addOnLine(catalogue, 'storage', 3, '3 GB over the included storage', on(daysInMonth), 'EX-S1'),
    /* No catalogue at all: the lines above are all absent, and the example
       says why instead of looking like an account with no add-ons. */
    ...(catalogue ? [] : [addOnsNotSentLine(on(1))]),
  ].filter(Boolean) as BillLine[];

  /* Usage beyond the plan, at the rates the plan carries. */
  const replyRate = knownNumber(aiChat?.ai_message_rate ?? plan?.ai_message_rate) ?? 0.02;
  const voiceRate = knownNumber(aiVoice?.ai_call_rate ?? plan?.ai_call_rate) ?? 0.25;
  const smsIncluded = (knownNumber(plan.free_sms) ?? 0) * seats;
  const smsUsed = smsIncluded + 180;
  const repliesIncluded = (knownNumber(plan.ai_message_free_reply) ?? 0) * seats + (knownNumber(aiChat?.ai_message_free_reply) ?? 0);
  const repliesUsed = repliesIncluded + 310;
  const voiceIncluded = knownNumber(aiVoice?.ai_call_free_minutes) ?? 0;
  const voiceUsed = voiceIncluded + 46;
  const beyond: BillLine[] = [
    { label: 'International calls — mobile', detail: '84 min to United Kingdom mobile at $0.035', qty: 84, unit: 'min', rate: 0.035, amount: 2.94, kind: 'charge', date: on(9), ref: 'EX-U1', status: 'settled' },
    { label: 'International calls — mobile', detail: '42 min to India mobile at $0.02', qty: 42, unit: 'min', rate: 0.02, amount: 0.84, kind: 'charge', date: on(14), ref: 'EX-U2', status: 'settled' },
    { label: 'Texts beyond the allowance', detail: `${smsUsed - smsIncluded} texts at $0.04`, qty: smsUsed - smsIncluded, unit: 'text', rate: 0.04, amount: roundMoney((smsUsed - smsIncluded) * 0.04), kind: 'charge', date: on(21), ref: 'EX-U3', status: 'settled' },
    { label: 'AI replies beyond the allowance', detail: `${repliesUsed - repliesIncluded} replies at $${replyRate.toFixed(2)}`, qty: repliesUsed - repliesIncluded, unit: 'reply', rate: replyRate, amount: roundMoney((repliesUsed - repliesIncluded) * replyRate), kind: 'charge', date: on(25), ref: 'EX-U4', status: 'settled' },
    ...(aiVoice ? [{ label: 'AI voice minutes beyond the allowance', detail: `${voiceUsed - voiceIncluded} min at $${voiceRate.toFixed(2)}`, qty: voiceUsed - voiceIncluded, unit: 'min', rate: voiceRate, amount: roundMoney((voiceUsed - voiceIncluded) * voiceRate), kind: 'charge' as LineKind, date: on(26), ref: 'EX-U5', status: 'settled' as LineStatus }] : []),
  ];

  /* A seat added on the 12th, charged for the days it was in use. */
  const addedOn = 12;
  const daysUsed = daysInMonth - addedOn + 1;
  const prorated = roundMoney((price * daysUsed) / daysInMonth);
  const changes: BillLine[] = [
    { label: `1 seat added — ${plan.plan_name ?? 'Plan'}`, detail: `${daysUsed} of ${daysInMonth} days at $${price.toFixed(2)}`, qty: 1, unit: 'seat', rate: price, amount: prorated, kind: 'charge', date: on(addedOn), ref: 'EX-CH1', status: 'settled' },
  ];

  /* Taxes: estimated at a flat rate for the example; the real bill records tax
     per charge from the tax service. The mid-cycle change is billed - and taxed -
     on the next billing date, so it is not in this period's invoice. */
  const TAX = 0.0825;
  const taxable = (sum(licences, settledCharge) ?? 0) + (sum(other, settledCharge) ?? 0);
  const taxes: BillLine[] = [
    { label: 'Sales tax (estimated 8.25%)', detail: 'On licences, services and changes', amount: roundMoney(taxable * TAX), kind: 'charge', date: on(daysInMonth), ref: 'EX-TX1', status: 'settled' },
    { label: 'Regulatory recovery fee', detail: '9 lines at $0.99', qty: 9, unit: 'line', rate: 0.99, amount: 8.91, kind: 'charge', date: on(daysInMonth), ref: 'EX-TX2', status: 'settled' },
  ];

  const invoiceTotal = roundMoney(taxable + (sum(taxes, settledCharge) ?? 0));
  const payments: BillLine[] = [
    { label: 'Card payment — invoice EX-1001', detail: 'Visa ending 4242', amount: invoiceTotal, kind: 'credit', date: on(1), ref: 'EX-P1', status: 'settled' },
    { label: 'Promotional credit applied', detail: 'Welcome credit', amount: 20, kind: 'credit', date: on(1), ref: 'EX-P2', status: 'settled' },
    { label: 'TOPUP', detail: 'Visa ending 4242', amount: 100, kind: 'credit', date: on(5), ref: 'EX-P3', status: 'settled' },
    { label: 'TOPUP', detail: 'Visa ending 4242 — declined', amount: 50, kind: 'credit', date: on(27), ref: 'EX-P4', status: 'failed' },
  ];

  const sections = [section('licences', licences), section('other', other), section('beyond', beyond), section('changes', changes), section('taxes', taxes), section('payments', payments)];
  const beyondTotal = sum(beyond, settledCharge) ?? 0;
  const changesTotal = sum(changes, settledCharge) ?? 0;
  const creditsApplied = 20;

  return {
    example: true,
    period: { start: iso(start), end: iso(end) },
    plan: { name: String(plan.plan_name ?? 'Plan'), price, per: 'month', seats, trial: false },
    summary: {
      /* The invoice was paid by card on the 1st and usage is taken from the
         wallet as it happens, so what is owing is the mid-cycle change, less the
         promotional credit, billed on the next date. */
      totalDue: roundMoney(Math.max(0, changesTotal - creditsApplied)),
      dueDate: iso(new Date(end.getFullYear(), end.getMonth() + 1, 1)),
      creditsApplied,
      totalTax: sum(taxes, settledCharge),
      /* The wallet after the month: top-up, less usage taken from it. */
      wallet: roundMoney(100 - beyondTotal),
      pending: null,
      failed: sum(payments, (l) => l.status === 'failed'),
    },
    sections,
    allowances: [
      { label: 'Domestic calling', included: plan.free_calls ?? 999999999, used: 12840, unit: 'min' },
      { label: 'Text messages', included: smsIncluded, used: smsUsed, unit: 'texts' },
      ...(knownNumber(plan.intl_pool_minutes) ? [{ label: 'International landline minutes', included: Number(plan.intl_pool_minutes) * seats, used: 6400, unit: 'min' }] : []),
      { label: 'AI replies', included: repliesIncluded, used: repliesUsed, unit: 'replies' },
      ...(aiVoice ? [{ label: 'AI voice minutes', included: voiceIncluded, used: voiceUsed, unit: 'min' }] : []),
      { label: 'Recording storage', included: (knownNumber(plan.free_storage) ?? 10) * 1024, used: ((knownNumber(plan.free_storage) ?? 10) + 3) * 1024, unit: 'MB' },
    ],
  };
};

/* ------------------------------------------------------------------ one invoice */

/* One ledger row as a bill of its own, in the same six sections as the
   statement, so an invoice and a statement read identically. A licence charge
   is shown as seats × per-seat price (the tax record carries both), because a
   checkable line beats a total; everything else is one line with the figures
   the row carries. Tax, the promotion and any refund are read from the record
   saved with the charge, never recalculated - recalculating would quietly
   "fix" a filed invoice whenever a rate changed. */
export const invoiceOf = (txn: any): Statement => {
  const status = statusOf(txn?.status);
  const tax = txn?.tax_detail ?? {};
  const seats = knownNumber(tax?.licenses) ?? knownNumber(txn?.total_license);
  const perSeatNet = knownNumber(tax?.plan_cost);
  const net = knownNumber(tax?.sub_total) ?? knownNumber(txn?.amount);
  const taxAmt = taxOf(txn);
  const total = amountOf(txn) ?? knownNumber(txn?.total_amount);
  const promo = knownNumber(txn?.promo_discount);
  const refund = knownNumber(txn?.refund_amount);
  const date = txn?.created_at ?? null;
  const ref = txn?.bill_no ?? null;
  const label = String(txn?.purchase_detail?.plan_name || txn?.type || 'Charge');
  const number = txn?.did_detail?.did_number ? `Number ${txn.did_detail.did_number}` : undefined;

  const by: Record<SectionId, BillLine[]> = { licences: [], other: [], beyond: [], changes: [], taxes: [], payments: [] };
  if (kindOf(txn) === 'credit') {
    by.payments.push({ label, detail: txn?.desc || undefined, amount: total, kind: 'credit', date, ref, status });
  } else if (seats !== null && seats > 0 && perSeatNet !== null) {
    by[sectionOf(txn)].push({ label, detail: `${seats} × $${perSeatNet.toFixed(2)} a seat`, qty: seats, unit: 'seat', rate: perSeatNet, amount: roundMoney(perSeatNet * seats), kind: 'charge', date, ref, status });
  } else {
    by[sectionOf(txn)].push({ label, detail: txn?.desc || number, amount: net, kind: 'charge', date, ref, status });
  }
  if (taxAmt !== null) {
    const where = tax?.tax_location ?? {};
    const place = [where?.city, where?.state, where?.country].filter(Boolean).join(', ');
    const pct = knownNumber(tax?.tax_percentage);
    by.taxes.push({ label: 'Tax', detail: [pct === null ? null : `${pct.toFixed(2)}%`, place || null].filter(Boolean).join(' · ') || undefined, amount: taxAmt, kind: 'charge', date, ref, status });
  }
  /* Any part of the total that is neither the goods nor the tax: reported, not
     hidden, and only when every figure it is built from is known. */
  if (net !== null && taxAmt !== null && total !== null) {
    const fee = roundMoney(total - net - taxAmt + (promo ?? 0));
    if (fee > 0.005) by.other.push({ label: 'Processing fee', amount: fee, kind: 'charge', date, ref, status });
  }
  if (kindOf(txn) === 'charge' && status === 'settled' && total !== null) {
    by.payments.push({ label: `Paid by ${txn?.mode || 'card'}${txn?.last_four_digit ? ` ending ${txn.last_four_digit}` : ''}`, amount: total, kind: 'credit', date, ref, status: 'settled' });
  }
  if (promo !== null && promo > 0) {
    by.payments.push({ label: `Promotion applied${txn?.promo_applied ? ` (${txn.promo_applied})` : ''}`, amount: promo, kind: 'credit', date, ref, status: 'settled' });
  }
  if (refund !== null && refund > 0) {
    by.payments.push({ label: 'Refunded', detail: txn?.refund_date ? `On ${String(txn.refund_date).slice(0, 10)}` : undefined, amount: refund, kind: 'credit', date: txn?.refund_date ?? date, ref, status: 'settled' });
  }

  const sections = (['licences', 'other', 'beyond', 'changes', 'taxes', 'payments'] as SectionId[]).map((id) => section(id, by[id]));
  const credits = (promo ?? 0) + (refund ?? 0);
  return {
    example: Boolean(txn?.example),
    period: { start: date, end: date },
    plan: { name: label, price: perSeatNet, per: 'month', seats, trial: false },
    summary: {
      totalDue: status === 'settled' ? 0 : total,
      dueDate: date,
      creditsApplied: credits > 0 ? roundMoney(credits) : null,
      totalTax: taxAmt,
      wallet: null,
      pending: status === 'pending' ? total : null,
      failed: status === 'failed' ? total : null,
    },
    sections,
    allowances: [],
  };
};

/* A sample ledger row, shaped exactly as /api/billing/list returns one, for
   reviewing the invoice layout before a real charge exists. Priced from the
   richest plan on sale; the seat count, tax rate and promotion are invented and
   the row is flagged `example` so the screen watermarks it. */
export const exampleInvoiceTxn = (rows: any[], today = new Date()): any => {
  const plan = pickExamplePlan(rows) ?? {};
  const seats = 8;
  const price = monthlyOf(plan);
  const taxPct = 8.25;
  const sub = roundMoney(price * seats);
  const taxAmt = roundMoney((sub * taxPct) / 100);
  const promo = 20;
  const first = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
  return {
    example: true,
    bill_no: 'EX-1001',
    type: 'Plan Payment',
    status: 'completed',
    mode: 'Credit Card',
    last_four_digit: '4242',
    created_at: first,
    desc: `${plan.plan_name ?? 'Plan'} — ${seats} seats, the month`,
    purchase_detail: { plan_name: plan.plan_name ?? 'Plan' },
    total_license: seats,
    promo_discount: promo,
    promo_applied: 'WELCOME20',
    tax_detail: {
      sub_total: sub,
      tax_amount: taxAmt,
      total_amount: roundMoney(sub + taxAmt - promo),
      licenses: seats,
      plan_cost: price,
      tax_per_license: roundMoney((price * taxPct) / 100),
      tax_percentage: taxPct,
      tax_location: { city: 'Austin', state: 'TX', country: 'US' },
    },
  };
};
