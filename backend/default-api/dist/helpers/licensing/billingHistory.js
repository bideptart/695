"use strict";
/* The company's REAL billing history, read from the existing `billings` table
   (dist/models/Billing.js), mapped onto the licensing snapshot's Order /
   Invoice / Payment shapes (src/lib/licensing/types.ts). Pure: no SQL, no clock.

   Why: the 73 companies moved onto licensing by the backfill have no
   licensing_orders / licensing_invoices / licensing_payments rows, so Billing &
   Orders showed empty Orders and Billing history although every one of them
   has paid bills in `billings` (plan purchases and renewals, licences, add-ons,
   numbers, wallet refills). Those rows are shown as they are - read only,
   nothing invented, money in integer cents, newest first - and merged with the
   licensing_* rows. A billings row that licensing itself MIRRORED (store
   mirrorBilling: charge_token = licensing_payments.uuid) is skipped, because
   the licensing_* rows already list it.

   Per billings row (one bill):
     purchase types   -> one Order (what was bought) + one Invoice (the bill)
                         + one Payment (the money), linked by orderId/invoiceId
     refills / TOPUP  -> one Payment only (money into the wallet, nothing bought)
     Refund           -> one Payment, status 'refunded'
     wallet usage movements (Balance Deduct, Monthly Charge, Credit Expire,
     Free Credit, Referral Amount) are not bills and are left out.
   Every mapped record carries source: 'billings' and billNo. */

const KIND = {
  "Plan Renew": { kind: "renewal", label: "Plan renewal" },
  "Plan Payment": { kind: "subscription", label: "Plan purchase" },
  "Trial Plan": { kind: "subscription", label: "Trial plan" },
  "License Purchase": { kind: "seats", label: "Licences" },
  "Add-on Purchase": { kind: "addon", label: "Add-on" },
  "Storage Payment": { kind: "addon", label: "Storage" },
  "DID Purchase": { kind: "addon", label: "Phone number" },
  "DID Renew": { kind: "addon", label: "Phone number renewal" },
  "DID Charges": { kind: "addon", label: "Phone number charges" },
  "DID Monthly Charges": { kind: "addon", label: "Phone number monthly charge" },
};
const TOPUP = { "Account Refill": "Wallet top-up", TOPUP: "Wallet top-up" };
const REFUND = "Refund";

const ORDER_STATUS = { Completed: "completed", Pending: "requested", Processing: "requested", Failed: "cancelled", Cancel: "cancelled", Refunded: "cancelled" };
const INVOICE_STATUS = { Completed: "paid", Pending: "due", Processing: "due", Failed: "failed", Cancel: "void", Refunded: "void" };
const PAYMENT_STATUS = { Completed: "paid", Pending: "pending", Processing: "pending", Failed: "failed", Cancel: "failed", Refunded: "refunded" };
const METHOD = { "Credit Card": "card", Wallet: "credits", "Account Balance": "credits" };
const METHOD_LABEL = { "Credit Card": "Card", Wallet: "Wallet", "Account Balance": "Wallet", Paypal: "PayPal", Cash: "Cash", Voucher: "Voucher", FreeDID: "Free number", Gift: "Gift" };

const cents = (v) => {
  if (v === null || v === undefined || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const day = (v) => {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
  return m ? m[1] : null;
};
const iso = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v).includes("T") || String(v).length <= 10 ? v : `${String(v).replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const text = (v) => String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim();

/** True when this billings row is a licensing mirror (already in licensing_*). */
function isMirror(row, licensingPaymentIds) {
  const t = text(row.charge_token);
  if (t && licensingPaymentIds && licensingPaymentIds.has(t)) return true;
  return /^Licensing:/.test(text(row.desc)) && !!t;
}

/**
 * billings rows -> { orders, invoices, payments }, newest first.
 * opts.planNames: Map(plan_uuid -> plan_name); opts.licensingPaymentIds: Set of
 * licensing_payments.uuid (mirrors to skip).
 */
function mapBillings(rows, opts = {}) {
  const planNames = opts.planNames || new Map();
  const skip = opts.licensingPaymentIds || new Set();
  const out = { orders: [], invoices: [], payments: [] };
  const seen = new Set();
  const sorted = (rows || []).slice().sort((a, b) => {
    const x = iso(a.created_at) || "";
    const y = iso(b.created_at) || "";
    return x < y ? 1 : x > y ? -1 : Number(b.id || 0) - Number(a.id || 0);
  });
  for (const r of sorted) {
    if (!r || isMirror(r, skip)) continue;
    const type = text(r.type);
    const kind = KIND[type];
    const topup = TOPUP[type];
    if (!kind && !topup && type !== REFUND) continue;
    const status = text(r.status) || "Pending";
    const ref = text(r.bill_no) || text(r.uuid).slice(0, 8);
    let id = ref;
    if (seen.has(id)) id = `${ref}-${text(r.uuid).slice(0, 8)}`;
    seen.add(id);
    const at = iso(r.created_at) || (day(r.paid_date) ? `${day(r.paid_date)}T00:00:00.000Z` : null);
    if (!at) continue;
    const subtotal = cents(r.amount);
    const totalRaw = cents(r.total_amount);
    const total = totalRaw > 0 ? totalRaw : subtotal;
    const tax = Math.max(0, cents(r.tax_amount) || (totalRaw > subtotal ? totalRaw - subtotal : 0));
    const sub = Math.max(0, total - tax);
    const paidOn = status === "Completed" ? day(r.paid_date) || at.slice(0, 10) : null;
    const plan = r.plan_uuid && r.plan_uuid !== "0" ? planNames.get(r.plan_uuid) || null : null;
    const desc = text(r.desc);
    const label = kind ? kind.label : topup || "Refund";
    const summary = [plan ? `${label} · ${plan}` : label, desc && desc.toLowerCase() !== label.toLowerCase() ? desc : null].filter(Boolean).join(" — ").slice(0, 255);
    const licences = Number(r.total_license) > 1 ? Number(r.total_license) : null;
    const method = METHOD[text(r.mode)] || "card";
    const last4 = text(r.last_four_digit) || null;
    const refundCents = cents(r.refund_amount);
    const start = day(r.start_date);
    const end = day(r.renewal_date);
    const common = { source: "billings", billNo: text(r.bill_no) || null };
    const orderId = kind ? `ORD-${id}` : null;
    const invoiceId = kind ? `INV-${id}` : null;
    if (kind) {
      out.orders.push(Object.assign({ id: orderId, at, kind: kind.kind, typeLabel: label, summary: licences ? `${summary} (${licences} licences)` : summary, amountCents: total, monthlyEffectCents: null, status: ORDER_STATUS[status] || "requested" }, common));
      out.invoices.push(Object.assign({
        id: invoiceId, number: text(r.bill_no) || id, at,
        period: start && end ? `${start} to ${end}` : paidOn || at.slice(0, 10),
        lines: [{ label: plan ? `${label} · ${plan}` : desc || label, qty: 1, unitCents: sub, amountCents: sub }],
        subtotalCents: sub, taxCents: tax, totalCents: total,
        status: refundCents > 0 && refundCents >= total && total > 0 ? "void" : INVOICE_STATUS[status] || "due",
        paidAt: paidOn, typeLabel: label, refundedCents: refundCents,
      }, common));
    }
    out.payments.push(Object.assign({
      id: `PAY-${id}`, at, method, methodLabel: METHOD_LABEL[text(r.mode)] || null, cardLast4: method === "card" ? last4 : null,
      amountCents: total, status: type === REFUND ? "refunded" : refundCents > 0 && refundCents >= total && total > 0 ? "refunded" : PAYMENT_STATUS[status] || "pending",
      orderId, invoiceId, note: summary, paidAt: paidOn, refundedCents: refundCents,
    }, common));
  }
  return out;
}

const byNewest = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);

/** licensing_* records + mapped billings records, one list each, newest first, no duplicates by id. */
function mergeHistory(lic, legacy) {
  const merge = (a, b) => {
    const ids = new Set(a.map((x) => x.id));
    return a.map((x) => Object.assign({ source: "licensing" }, x)).concat(b.filter((x) => !ids.has(x.id))).sort(byNewest);
  };
  return { orders: merge(lic.orders || [], legacy.orders || []), invoices: merge(lic.invoices || [], legacy.invoices || []), payments: merge(lic.payments || [], legacy.payments || []) };
}

module.exports = { mapBillings, mergeHistory, isMirror, KIND, TOPUP };
