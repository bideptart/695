/* The server's price list for add-ons, and the pure arithmetic around it.
 *
 * addon-catalogue (18 Sep 2026): the price list itself now lives in the
 * addon_catalogue table, written from the super-admin Add-ons screen
 * (AdminAddonController). This file no longer owns the data - it owns the
 * synchronous, always-available VIEW of it that the rest of the backend
 * already depends on, refreshed from the database in the background so
 * every existing caller (CompanyAddonController, unchanged by this) keeps
 * reading ADDON_CATALOGUE / findAddon() / purchasableAddons() exactly as it
 * always has, with no await added anywhere.
 *
 * LEGACY_SEED_ADDON_CATALOGUE below is what ADDON_CATALOGUE used to be: the
 * hard-coded array, kept only as (a) the synchronous fallback this module
 * serves before its first successful database read, and the answer it keeps
 * giving if the database is briefly unreachable, and (b) the source the
 * addon-catalogue migration seeded the table from. It is not read live.
 *
 * The browser shows a catalogue too (portal src/lib/product-plans.ts) but it
 * never decides a price: the licence purchase learnt that lesson when a
 * customer could set their own charge_amount. Everything charged for an add-on
 * comes from this file, quantity from the request, and nothing else.
 *
 * "purchasable" is deliberately narrower than "available". Numbers are bought
 * on the Numbers page, where the number itself is chosen, and extra storage
 * has its own flow; charging a monthly number fee here with no number attached
 * would bill twice. Those rows stay in the catalogue so the screen can say
 * where to go, and refuse to sell them.
 *
 * "entitlement_key" is the dotted path in companies.plan_features the platform
 * actually reads for the feature. Only where such a switch exists is one
 * named; everywhere else the add-on is recorded and billed and the key is
 * null - honest, and the guard/meter can read company_addons later.
 *
 * Compiled twin: backend-patches/plans-billing/addons/AddonCatalogue.js (the
 * one installed on 104 until the source build is safe). Keep the *shape* the
 * same if that file is ever patched again; it does not need this DB read.
 */
import AddonCatalogueEntry from "../models/AddonCatalogueEntry";

export type AddonPer = "seat" | "number" | "brand" | "device" | "account" | "GB";

export interface AddonDefinition {
    id: string;
    name: string;
    /* US dollars a month per unit. */
    price: number;
    /* One-off, per unit, charged whole (not prorated). */
    setup_fee: number;
    per: AddonPer;
    /* 0 = cannot be bought here; 1 = account-wide, once. */
    max_qty: number;
    purchasable: boolean;
    reason: string | null;
    entitlement_key: string | null;
    grants: Record<string, number> | null;
}

const LEGACY_SEED_ADDON_CATALOGUE: AddonDefinition[] = [
    { id: "international", name: "International calling pool", price: 20, setup_fee: 0, per: "seat", max_qty: 500, purchasable: true, reason: null, entitlement_key: null, grants: { intl_pool_minutes: 2000 } },
    { id: "ai-copilot", name: "AI Copilot", price: 10, setup_fee: 0, per: "seat", max_qty: 500, purchasable: true, reason: null, entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: null },
    { id: "screen-capture", name: "Agent screen capture", price: 6, setup_fee: 0, per: "seat", max_qty: 500, purchasable: true, reason: null, entitlement_key: null, grants: null },
    { id: "spam-watch", name: "Spam and robocall watch", price: 15, setup_fee: 0, per: "number", max_qty: 200, purchasable: true, reason: null, entitlement_key: null, grants: null },
    { id: "compliance", name: "Messaging compliance pack", price: 10, setup_fee: 25, per: "brand", max_qty: 20, purchasable: true, reason: null, entitlement_key: null, grants: null },
    { id: "room-device", name: "Room and desk devices", price: 8, setup_fee: 0, per: "device", max_qty: 200, purchasable: true, reason: null, entitlement_key: null, grants: null },
    { id: "large-meeting", name: "Large meetings", price: 25, setup_fee: 0, per: "account", max_qty: 1, purchasable: true, reason: null, entitlement_key: null, grants: null },
    { id: "toll-free", name: "Toll-free number", price: 12, setup_fee: 0, per: "number", max_qty: 0, purchasable: false, reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, grants: null },
    { id: "extra-number", name: "Extra local number", price: 3, setup_fee: 0, per: "number", max_qty: 0, purchasable: false, reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, grants: null },
    { id: "storage", name: "Extra storage", price: 0.5, setup_fee: 0, per: "GB", max_qty: 0, purchasable: false, reason: "Extra storage has its own purchase on Licences & resources.", entitlement_key: null, grants: null },
];

/* The live view every existing caller reads. Seeded synchronously from the
   legacy array so it is never empty, then kept in step with the database by
   mutating this SAME array in place (length = 0, then push) rather than
   reassigning the binding - a reassignment is not guaranteed to reach a
   caller that captured the reference, an in-place mutation always does. */
export const ADDON_CATALOGUE: AddonDefinition[] = [...LEGACY_SEED_ADDON_CATALOGUE];

const CACHE_MS = 60_000;

const refreshFromDb = async (): Promise<void> => {
    try {
        const rows = await AddonCatalogueEntry.findAll({ where: { status: "A" }, order: [["sort_order", "ASC"], ["created_at", "ASC"]] });
        const mapped: AddonDefinition[] = rows.map((r) => ({
            id: r.addon_key,
            name: r.name,
            price: Number(r.price),
            setup_fee: Number(r.setup_fee),
            per: r.per,
            max_qty: Number(r.max_qty),
            purchasable: Boolean(r.purchasable),
            reason: r.reason,
            entitlement_key: r.entitlement_key,
            grants: r.grants,
        }));
        ADDON_CATALOGUE.length = 0;
        ADDON_CATALOGUE.push(...mapped);
    } catch {
        /* The table may not be migrated yet, or the database may be briefly
           unreachable - either way the last good cache (or the seed, on the
           very first boot) keeps serving rather than the catalogue going
           empty or every caller here needing a try/catch of its own. */
    }
};

/* Fire once at import time so the first request after a deploy already has
   a real chance at live data, without making module load itself async, then
   keep refreshing on a plain interval. This runs unconditionally - unlike a
   refresh triggered from inside findAddon()/purchasableAddons(), it also
   keeps ADDON_CATALOGUE warm for CompanyAddonController.catalogue(), which
   reads the array directly and would otherwise never see an update from a
   deploy that nobody happens to also call quote/buy against. */
void refreshFromDb();
setInterval(() => {
    void refreshFromDb();
}, CACHE_MS).unref();

export const purchasableAddons = (): AddonDefinition[] => ADDON_CATALOGUE.filter((a) => a.purchasable);

export const findAddon = (id: unknown): AddonDefinition | null => {
    const key = String(id ?? "").trim().toLowerCase();
    return ADDON_CATALOGUE.find((a) => a.id === key) ?? null;
};

/* The same rule CommonHelper.calculateDeductCost applies to a seat: price per
   day of the plan period, times the days left, two decimals, never under 51
   cents once it is above zero (Stripe's floor). */
export const prorate = (monthly: unknown, planDays: unknown, remainingDays: unknown): number => {
    const days = Number(planDays);
    const left = Number(remainingDays);
    const price = Number(monthly);
    if (!Number.isFinite(price) || price <= 0) return 0;
    if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(left) || left <= 0) return 0;
    const cost = Number(((price / days) * Math.min(left, days)).toFixed(2));
    return cost > 0 && cost < 0.51 ? 0.51 : cost;
};

export type AddonQuote =
    | { ok: false; error: string }
    | {
          ok: true;
          addon_id: string;
          name: string;
          per: AddonPer;
          qty: number;
          monthly_price: number;
          setup_fee: number;
          prorated_unit: number;
          /* Per unit, untaxed: prorated recurring part plus the whole set-up fee.
             Passed with qty to getCalculatedTaxDetail exactly as a seat is. */
          actual_cost: number;
          sub_total: number;
          monthly_total: number;
          plan_days: number;
          remaining_days: number;
          entitlement_key: string | null;
      };

export const quoteFor = (addon: AddonDefinition | null, qty: unknown, planDays: unknown, remainingDays: unknown): AddonQuote => {
    const n = Number(qty);
    if (!addon || !addon.purchasable) return { ok: false, error: "This add-on cannot be bought here." };
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
    if (addon.max_qty && n > addon.max_qty) return { ok: false, error: `At most ${addon.max_qty} of this add-on can be held.` };
    const prorated_unit = prorate(addon.price, planDays, remainingDays);
    const setup = Number(addon.setup_fee || 0);
    const actual_cost = Number((prorated_unit + setup).toFixed(2));
    if (!(actual_cost > 0)) return { ok: false, error: "Nothing left to charge for this period." };
    return {
        ok: true,
        addon_id: addon.id,
        name: addon.name,
        per: addon.per,
        qty: n,
        monthly_price: addon.price,
        setup_fee: setup,
        prorated_unit,
        actual_cost,
        sub_total: Number((actual_cost * n).toFixed(2)),
        monthly_total: Number((addon.price * n).toFixed(2)),
        plan_days: Number(planDays),
        remaining_days: Number(remainingDays),
        entitlement_key: addon.entitlement_key,
    };
};

/* Set a dotted path on a copy of the plan-features tree. Some rows are wrapped
   ({ plan_features: {...} }); the wrapper is kept as found. Missing branches
   are created. The input is never mutated. */
export const setDeep = (tree: unknown, path: string, value: unknown): any => {
    const src: any = tree && typeof tree === "object" && !Array.isArray(tree) ? tree : {};
    const wrapped = Object.keys(src).length === 1 && src.plan_features && typeof src.plan_features === "object";
    const root = JSON.parse(JSON.stringify(wrapped ? src.plan_features : src));
    const parts = String(path || "").split(".").filter(Boolean);
    if (!parts.length) return wrapped ? { plan_features: root } : root;
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!node[parts[i]] || typeof node[parts[i]] !== "object") node[parts[i]] = {};
        node = node[parts[i]];
    }
    node[parts[parts.length - 1]] = value;
    return wrapped ? { plan_features: root } : root;
};

/* What the webhook writes back to companies.plan_features after a purchase:
   the tree with the add-on's key switched on, or null when the add-on has no
   key (then the column is left alone). */
export const entitlementPatch = (tree: unknown, addon: AddonDefinition | null): any => {
    if (!addon || !addon.entitlement_key) return null;
    return setDeep(tree, addon.entitlement_key, true);
};

/* The company_addons row the webhook inserts, from the intent's metadata. */
export const recordShape = (meta: any, companyUuid: string, userUuid: string | null | undefined, chargeToken: string, today: string | Date) => {
    const addon = findAddon(meta?.addon_id);
    const qty = Number(meta?.qty ?? 0);
    if (!addon || !Number.isInteger(qty) || qty < 1) return null;
    return {
        company_uuid: companyUuid,
        user_uuid: userUuid || null,
        addon_id: addon.id,
        name: addon.name,
        qty,
        unit_price: addon.price,
        setup_fee: addon.setup_fee || 0,
        per: addon.per,
        entitlement_key: addon.entitlement_key,
        status: "ACTIVE" as const,
        starts_at: today,
        ends_at: null,
        charge_token: chargeToken,
    };
};

export interface RenewalLine {
    uuid: string;
    addon_id: string;
    name: string;
    qty: number;
    unit_price: number;
    months: number;
    amount: number;
}

/* What the renewal charges for the add-ons a company holds: every ACTIVE row,
   qty x unit price x months of the plan period. Cancelled rows are not
   renewed - that is what cancelling means. Nothing prorated: a renewal buys
   the whole next period. */
export const renewalLines = (rows: any[], months: unknown) => {
    const m = Math.max(1, Number(months) || 1);
    const lines: RenewalLine[] = [];
    for (const r of Array.isArray(rows) ? rows : []) {
        if (!r || r.status !== "ACTIVE") continue;
        const qty = Number(r.qty || 0);
        const unit = Number(r.unit_price || 0);
        if (!(qty > 0) || !(unit > 0)) continue;
        lines.push({ uuid: r.uuid, addon_id: r.addon_id, name: r.name, qty, unit_price: unit, months: m, amount: Number((qty * unit * m).toFixed(2)) });
    }
    const sub_total = Number(lines.reduce((t, l) => t + l.amount, 0).toFixed(2));
    const summary = lines.map((l) => `${l.name} x ${l.qty}`).join(", ");
    return { lines, sub_total, summary, uuids: lines.map((l) => l.uuid), qty_total: lines.reduce((t, l) => t + l.qty, 0) };
};

/* Rows whose paid-for time has run out: CANCELLED with ends_at on or before
   today. The renewal marks them ENDED. */
export const expiredAt = (rows: any[], today: unknown): string[] => {
    const day = String(today ?? "").slice(0, 10);
    return (Array.isArray(rows) ? rows : [])
        .filter((r) => r && r.status === "CANCELLED" && r.ends_at && String(r.ends_at).slice(0, 10) <= day)
        .map((r) => r.uuid);
};
