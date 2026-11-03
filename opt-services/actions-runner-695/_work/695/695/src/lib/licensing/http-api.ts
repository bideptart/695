/* Licensing: the production driver. It talks to default-api through the app's
   own http client (so the session token, the organisation header and the
   expired-session handling all apply) and never computes a price: the server
   answers every call with the new snapshot or a refusal.

   One path per method, all under /api/licensing/, as docs/LICENSING-CONTRACT.md
   defines them. Plans come from /api/plan/list and the add-on catalogue from
   /api/company-addon/catalogue whenever the snapshot does not carry them. */

import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import { routes } from '@/services/api/routes';
import type { ActionResult, AddonCatalogueItem, LicensingApi, LicensingSnapshot, PricingPlan, SuperAdminApi } from './types';
import { normaliseRecords } from './scope';

const BASE = '/api/licensing';

type Json = Record<string, unknown>;

/* The server wraps answers as { result } (or { data }); take what is inside. */
const unwrap = (body: unknown): unknown => {
  const b = body as Json | null | undefined;
  if (b && typeof b === 'object') {
    if ('result' in b && b.result !== undefined) return b.result;
    if ('data' in b && b.data !== undefined && !('today' in b)) return b.data;
  }
  return body;
};

const messageOf = (e: unknown): { message: string; status: number } => {
  const err = e as { response?: { status?: number; data?: { message?: string; error?: string } }; message?: string };
  return { message: err.response?.data?.message || err.response?.data?.error || err.message || 'Something went wrong.', status: err.response?.status ?? 0 };
};

const codeOf = (status: number, body: unknown): Extract<ActionResult, { ok: false }>['code'] => {
  const c = (body as { code?: string } | undefined)?.code;
  if (c === 'short_credits' || c === 'declined' || c === 'blocked' || c === 'invalid' || c === 'conflict') return c;
  if (status === 402) return 'short_credits';
  if (status === 403) return 'blocked';
  if (status === 400 || status === 422) return 'invalid';
  if (status === 409) return 'conflict';
  return 'error';
};

const request = async (method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown, params?: Json): Promise<unknown> => {
  const res = await apiClient({ method, url: path, data, params, hideToastOnError: true } as CustomAxiosRequestConfig);
  return res.data;
};

/* Every action is one POST. A refusal comes back as a result, never a throw, so
   the screen can say it in words. */
const act = async (path: string, body: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<ActionResult> => {
  try {
    const raw = await request(method, `${BASE}/${path}`, body ?? {});
    const out = unwrap(raw) as { snapshot?: LicensingSnapshot; message?: string; ok?: boolean; code?: string } | null;
    const message = out?.message ?? (raw as { message?: string } | null)?.message ?? 'Done.';
    if (out && out.ok === false) return { ok: false, message, code: codeOf(0, out) };
    const snapshot = out?.snapshot ?? (out && 'today' in out ? (out as unknown as LicensingSnapshot) : null);
    if (!snapshot) return { ok: false, code: 'error', message: 'The server did not send the new state. Reload the page.' };
    return { ok: true, message, snapshot: await fill(snapshot) };
  } catch (e) {
    const { message, status } = messageOf(e);
    return { ok: false, message, code: codeOf(status, (e as { response?: { data?: unknown } }).response?.data) };
  }
};

/* ---- plans and catalogue, fetched once per page load ---- */
let plansCache: Promise<PricingPlan[]> | null = null;
let catalogueCache: Promise<AddonCatalogueItem[]> | null = null;

const asList = (x: unknown): unknown[] => {
  const v = unwrap(x);
  if (Array.isArray(v)) return v;
  const inner = (v as { plans?: unknown; items?: unknown; catalogue?: unknown; rows?: unknown } | null) ?? {};
  for (const k of [inner.plans, inner.items, inner.catalogue, inner.rows]) if (Array.isArray(k)) return k;
  return [];
};

const loadPlans = (): Promise<PricingPlan[]> => {
  plansCache ??= request('GET', routes.GET_PLANS.URL).then((r) => asList(r) as PricingPlan[]);
  plansCache.catch(() => {
    plansCache = null;
  });
  return plansCache;
};

const loadCatalogue = (): Promise<AddonCatalogueItem[]> => {
  catalogueCache ??= request('GET', routes.COMPANY_ADDON_CATALOGUE.URL).then((r) => asList(r) as AddonCatalogueItem[]);
  catalogueCache.catch(() => {
    catalogueCache = null;
  });
  return catalogueCache;
};

/* Tells the navbar wallet what the balance is now. Every Licensing answer
   carries it, so a seat bought from the wallet (or any other spend through
   Licensing) shows in the navbar at once, as a top-up already does. Only a role
   that may see money sends it: the others get a wallet of zero in the snapshot. */
import { WALLET_BALANCE_EVENT } from './wallet-event';
export { WALLET_BALANCE_EVENT };
const announceWallet = (s: LicensingSnapshot): void => {
  try {
    const cents = s?.wallet?.balanceCents;
    if (s?.showPrices && typeof cents === 'number' && Number.isFinite(cents)) {
      window.dispatchEvent(new CustomEvent(WALLET_BALANCE_EVENT, { detail: { amount: cents / 100 } }));
    }
  } catch {
    /* the navbar is a convenience; never fail an action over it */
  }
};

const fill = async (raw: LicensingSnapshot): Promise<LicensingSnapshot> => {
  /* Orders, invoices and payments (licensing_* and the company's billings
     history) as cents, ISO dates, newest first. */
  const s = normaliseRecords(raw);
  const needPlans = !Array.isArray(s.plans) || s.plans.length === 0;
  const needCatalogue = !Array.isArray(s.addonCatalogue) || s.addonCatalogue.length === 0;
  const [plans, addonCatalogue] = await Promise.all([needPlans ? loadPlans().catch(() => []) : s.plans, needCatalogue ? loadCatalogue().catch(() => []) : s.addonCatalogue]);
  /* The lists fetched here are the public ones and carry prices. A role that may
     not see prices must not receive them just because the snapshot's own lists
     were empty, so strip every price from what was fetched for that role. */
  if (!s.showPrices) {
    announceWallet(s);
    return {
      ...s,
      plans: plans.map((p) => ({ ...p, cost: [] })),
      addonCatalogue: addonCatalogue.map((a) => ({
        ...a,
        priceCents: null,
        priceHidden: true,
        setupFeeCents: 0,
        overrides: Object.fromEntries(Object.entries(a.overrides ?? {}).map(([k, v]) => [k, { ...v, overridePriceCents: null }])),
      })),
    };
  }
  announceWallet(s);
  return { ...s, plans, addonCatalogue };
};

export const httpApi: LicensingApi & SuperAdminApi = {
  async load(orgId) {
    const raw = await request('GET', `${BASE}/snapshot`, undefined, orgId ? { orgId } : undefined);
    const body = unwrap(raw) as { snapshot?: LicensingSnapshot } | LicensingSnapshot;
    return fill(('snapshot' in body && body.snapshot ? body.snapshot : body) as LicensingSnapshot);
  },

  invite: (i) => act('invite', i),
  resendInvite: (seatId) => act(`invite/${seatId}/resend`, {}),
  revokeInvite: (seatId) => act(`invite/${seatId}/revoke`, {}),
  acceptInvite: (seatId) => act(`invite/${seatId}/accept`, {}),

  buySeats: (i) => act('seats/buy', i),
  assignSeat: (seatId, personId) => act(`seats/${seatId}/assign`, { personId }),
  revokeSeat: (seatId) => act(`seats/${seatId}/revoke`, {}),
  reassignSeat: (seatId, toPersonId) => act(`seats/${seatId}/reassign`, { toPersonId }),
  setSeatStatus: (seatId, status) => act(`seats/${seatId}/status`, { status }),
  setPersonRole: (personId, role) => act(`people/${personId}/role`, { role }),

  changePersonPlan: (i) => act(`seats/${i.seatId}/change-plan`, { toPlanUuid: i.toPlanUuid, when: i.when, idempotencyKey: i.idempotencyKey, payWith: i.payWith, payCardId: i.payCardId }),
  cancelScheduledChange: (seatId) => act(`seats/${seatId}/cancel-scheduled`, {}),
  changeOwnPlan: (i) => act('own-plan', i),
  talkToSales: (planUuid, note) => act('sales-requests', { planUuid, note }),

  buyAddon: (i) => act('addons/buy', i),
  assignAddon: (i) => act('addons/assign', i),

  topUp: (i) => act('wallet/top-up', i),
  setAutoTopUp: (on, belowCents, addCents) => act('wallet/auto-top-up', { on, belowCents, addCents }),
  setPaySettings: (pay) => act('settings/pay', { pay }),

  createLocation: (i) => act('locations', i),
  updateLocation: (id, i) => act(`locations/${id}`, i, 'PATCH'),
  setLocationActive: (id, active) => act(`locations/${id}/active`, { active }),

  simulateRenewal: () => act('renewal/simulate', {}),
  cancelSubscription: (cancel) => act('subscription/cancel', { cancel }),

  signUp: (i) => act('sign-up', i),

  async organizations() {
    const raw = await request('GET', '/api/admin/licensing/organizations', undefined, { offset: 0, limit: 200 });
    const body = unwrap(raw) as { organizations?: LicensingSnapshot[] } | LicensingSnapshot[] | null;
    const list = (Array.isArray(body) ? body : body?.organizations) ?? [];
    return Promise.all(list.map(fill));
  },
};
