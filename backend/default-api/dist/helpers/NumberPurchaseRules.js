"use strict";
/* number-purchase-script-104-131 - pure rules for buying numbers (no database, no network; unit-tested).
 *
 * plan      what the super-admin chose:  { local: { California: 3, ... }, tollfree: 2 }
 * quote     what the dry run found at the carrier for that plan: lines, per-bucket counts, totals
 * approved  what the emailed code approves: the quote's own counts (never more than the plan) and a
 *           price ceiling = the highest unit price in the quote
 * record    what actually happened, from the shelf rows the run tagged */
Object.defineProperty(exports, "__esModule", { value: true });

const STATES = ["California", "Texas", "Florida", "New York"];
const DEFAULT_PLAN = { local: { California: 3, Texas: 3, Florida: 2, "New York": 2 }, tollfree: 0 };
const MAX_PER_RUN = 10;
const QUOTE_TTL_S = 15 * 60;
exports.STATES = STATES; exports.DEFAULT_PLAN = DEFAULT_PLAN; exports.MAX_PER_RUN = MAX_PER_RUN; exports.QUOTE_TTL_S = QUOTE_TTL_S;

const whole = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_PER_RUN;
const planTotal = (p) => Object.values((p && p.local) || {}).reduce((a, n) => a + Number(n || 0), 0) + Number((p && p.tollfree) || 0);
exports.planTotal = planTotal;

/** A clean plan (zero entries dropped), or throws with a message fit for the screen. */
const normalisePlan = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Choose what to buy.");
    for (const k of Object.keys(raw)) if (k !== "local" && k !== "tollfree") throw new Error(`Unknown number type: ${k}.`);
    const local = {};
    const src = raw.local || {};
    if (typeof src !== "object" || Array.isArray(src)) throw new Error("Local amounts are invalid.");
    for (const [state, n] of Object.entries(src)) {
        if (!STATES.includes(state)) throw new Error(`${state} is not one of ${STATES.join(", ")}.`);
        if (!whole(n)) throw new Error(`${state}: a whole number 0-${MAX_PER_RUN}.`);
        if (n) local[state] = n;
    }
    const tollfree = raw.tollfree === undefined || raw.tollfree === null ? 0 : raw.tollfree;
    if (!whole(tollfree)) throw new Error(`Toll-free: a whole number 0-${MAX_PER_RUN}.`);
    const plan = {};
    if (Object.keys(local).length) plan.local = local;
    if (tollfree) plan.tollfree = tollfree;
    const total = planTotal(plan);
    if (total < 1) throw new Error("Choose at least one number.");
    if (total > MAX_PER_RUN) throw new Error(`That is ${total} numbers; at most ${MAX_PER_RUN} per purchase.`);
    return plan;
};
exports.normalisePlan = normalisePlan;

const planType = (p) => (p.local && p.tollfree ? "mixed" : p.tollfree ? "tollfree" : "local");
exports.planType = planType;

const describePlan = (p) => {
    const parts = Object.entries((p && p.local) || {}).map(([s, n]) => `${n} ${s}`);
    const local = parts.length ? `local: ${parts.join(", ")}` : "";
    const tf = p && p.tollfree ? `toll-free: ${p.tollfree}` : "";
    return [local, tf].filter(Boolean).join(" · ");
};
exports.describePlan = describePlan;

/* ---------- money ---------- */
const micros = (usd) => Math.round(Number(usd || 0) * 1e6);
const usd = (m) => (Number(m || 0) / 1e6);
const money = (m) => `$${usd(m).toFixed(2)}`;
exports.micros = micros; exports.usd = usd; exports.money = money;

/* ---------- script events ("@@ {json}" lines) ---------- */
const parseEvents = (text) => String(text || "").split("\n").filter((l) => l.startsWith("@@ ")).map((l) => { try { return JSON.parse(l.slice(3)); } catch (e) { return null; } }).filter(Boolean);
exports.parseEvents = parseEvents;

/** The quote a dry run produced. */
const quoteFromEvents = (events) => {
    const lines = events.filter((e) => e.ev === "quote_line").map((e) => ({ type: e.type, region: e.region || null, number: e.number, area_code: e.area_code, area_name: e.area_name || null, setup_micros: micros(e.setup), monthly_micros: micros(e.monthly), preferred: !!e.preferred }));
    const buckets = events.filter((e) => e.ev === "bucket").map((e) => ({ type: e.type, region: e.region || null, have: e.have, asked: e.asked, buying: e.buying, available: e.available }));
    const bb = events.find((e) => e.ev === "balance_before");
    const fatal = events.find((e) => e.ev === "fatal");
    return {
        lines, buckets,
        count: lines.length,
        setup_micros: lines.reduce((a, l) => a + l.setup_micros, 0),
        monthly_micros: lines.reduce((a, l) => a + l.monthly_micros, 0),
        balance_micros: bb ? micros(bb.balance) : null,
        short: buckets.filter((b) => b.buying < b.asked).map((b) => ({ type: b.type, region: b.region, asked: b.asked, available: b.buying })),
        fatal: fatal ? fatal.error : null,
    };
};
exports.quoteFromEvents = quoteFromEvents;

/** What the code approves: the quoted count per bucket (never above the plan), and a price ceiling. */
const approvedFromQuote = (quote) => {
    const plan = {};
    for (const l of quote.lines) {
        if (l.type === "tollfree") plan.tollfree = (plan.tollfree || 0) + 1;
        else { plan.local = plan.local || {}; plan.local[l.region] = (plan.local[l.region] || 0) + 1; }
    }
    const max = (k) => quote.lines.reduce((a, l) => Math.max(a, l[k]), 0);
    return { plan, count: quote.lines.length, max_unit_setup: usd(max("setup_micros")), max_unit_monthly: usd(max("monthly_micros")) };
};
exports.approvedFromQuote = approvedFromQuote;

/* ---------- the record ---------- */
/** One line per shelf row the run tagged. */
const lineFromInventory = (r) => {
    const s = String(r.status || "");
    const outcome = s === "free" || s === "held" || s === "sold" ? "bought"
        : s === "released" ? "released"
        : s === "failed" ? (r.didww_order_id ? "failed_charged" : "failed")
        : r.didww_order_id ? "failed_charged" : "unknown"; /* 'ordering' after the run ended: a crash mid-purchase */
    const counts = outcome === "bought" || outcome === "failed_charged";
    return {
        outcome,
        did_number: r.did_number || null,
        did_type: r.did_type,
        region: r.region_name || null,
        area_code: r.area_code || null,
        area_name: r.area_name || null,
        setup_micros: counts ? micros(r.setup_cost) : 0,
        monthly_micros: counts ? micros(r.monthly_cost) : 0,
        didww_order_id: r.didww_order_id || null,
        didww_did_id: r.didww_did_id || null,
        inventory_uuid: r.uuid,
        note: outcome === "bought" ? null
            : String(r.status_note || (s === "ordering" ? (r.didww_order_id ? "Run ended after the order was placed; may be billed - check the carrier." : "Run ended mid-purchase; check the carrier for this number.") : "")).slice(0, 255) || null,
    };
};
exports.lineFromInventory = lineFromInventory;

const ORDER = { bought: 0, failed_charged: 1, unknown: 2, failed: 3, released: 4 };
/** Totals and the overall outcome. `approvedCount` is what the code approved. */
const summarise = ({ lines, approvedCount, balanceBefore, balanceAfter, fatal }) => {
    const sorted = lines.slice().sort((a, b) => (ORDER[a.outcome] - ORDER[b.outcome]) || String(a.did_number).localeCompare(String(b.did_number)));
    const n = (o) => sorted.filter((l) => l.outcome === o).length;
    const bought = n("bought");
    const charged = n("failed_charged") + n("unknown");
    const outcome = bought === approvedCount && !charged && !fatal ? "completed" : bought > 0 || charged > 0 ? "partial" : "failed";
    return {
        lines: sorted,
        count_bought: bought,
        count_failed_charged: charged,
        count_failed: n("failed"),
        count_released: n("released"),
        setup_micros: sorted.reduce((a, l) => a + l.setup_micros, 0),
        monthly_micros: sorted.reduce((a, l) => a + l.monthly_micros, 0),
        balance_before_micros: balanceBefore == null ? null : balanceBefore,
        balance_after_micros: balanceAfter == null ? null : balanceAfter,
        carrier_charge_micros: balanceBefore == null || balanceAfter == null ? null : balanceBefore - balanceAfter,
        outcome,
    };
};
exports.summarise = summarise;

const recordNo = (year, n) => `PUR-${year}-${String(n).padStart(6, "0")}`;
exports.recordNo = recordNo;

/* ---------- receipt email ---------- */
const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const OUTCOME_WORD = { bought: "Bought", failed_charged: "Failed after order - may be billed", unknown: "Unknown - check the carrier", failed: "Not bought", released: "Released - price above approved" };
exports.OUTCOME_WORD = OUTCOME_WORD;
const receiptHtml = (rec, lines) => {
    const row = (l) => `<tr><td style="padding:4px 10px 4px 0">${esc(l.did_number ? "+" + String(l.did_number).replace(/^\+/, "") : "—")}</td><td style="padding:4px 10px 4px 0">${esc(l.did_type === "tollfree" ? "Toll-free" : `Local${l.region ? ", " + l.region : ""}`)}</td><td style="padding:4px 10px 4px 0">${esc(OUTCOME_WORD[l.outcome] || l.outcome)}</td><td style="padding:4px 10px 4px 0;text-align:right">${money(l.setup_micros)}</td><td style="padding:4px 0;text-align:right">${money(l.monthly_micros)}</td></tr>`;
    const charge = rec.carrier_charge_micros == null ? "not available" : money(rec.carrier_charge_micros);
    return `<div style="font-family:Arial,sans-serif;font-size:13px;color:#101828;line-height:1.5">
<p style="margin:0 0 4px;font-size:16px;font-weight:700">Purchase record ${esc(rec.record_no)}</p>
<p style="margin:0 0 14px;color:#667085">${esc(rec.count_bought)} of ${esc(rec.quote_count)} approved numbers bought from ${esc(rec.vendor)} · ${esc(String(rec.outcome).toUpperCase())}</p>
<table style="font-size:13px;border-collapse:collapse;margin-bottom:14px">
<tr><td style="padding:2px 14px 2px 0;color:#667085">Setup (one-off)</td><td style="text-align:right">${money(rec.setup_micros)}</td><td style="padding-left:14px;color:#667085">quoted ${money(rec.quote_setup_micros)}</td></tr>
<tr><td style="padding:2px 14px 2px 0;color:#667085">Monthly (recurring)</td><td style="text-align:right">${money(rec.monthly_micros)}</td><td style="padding-left:14px;color:#667085">quoted ${money(rec.quote_monthly_micros)}</td></tr>
<tr><td style="padding:2px 14px 2px 0;color:#667085">Carrier charge</td><td style="text-align:right">${charge}</td><td style="padding-left:14px;color:#667085">balance ${rec.balance_before_micros == null ? "—" : money(rec.balance_before_micros)} → ${rec.balance_after_micros == null ? "—" : money(rec.balance_after_micros)}</td></tr>
</table>
<table style="font-size:12px;border-collapse:collapse"><tr style="color:#667085"><td style="padding:4px 10px 4px 0">Number</td><td style="padding:4px 10px 4px 0">Type</td><td style="padding:4px 10px 4px 0">Outcome</td><td style="padding:4px 10px 4px 0;text-align:right">Setup</td><td style="padding:4px 0;text-align:right">Monthly</td></tr>${lines.map(row).join("")}</table>
<p style="margin:14px 0 0;font-size:12px;color:#667085">Requested by ${esc(rec.requested_by_email || "super-admin")} · approved by emailed code · issued ${esc(String(rec.issued_at || "").slice(0, 19).replace("T", " "))} UTC. The carrier charge is the balance difference over the run; it can include other carrier activity in that window.</p>
</div>`;
};
exports.receiptHtml = receiptHtml;
