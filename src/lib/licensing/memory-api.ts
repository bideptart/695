/* Licensing: a self-contained driver on the same rules as the server, for
   tests and previews. NOT loaded in a production build (the shell imports it
   only in dev or with ?licensing-demo=1). It never talks to a server and never
   holds a real price: plans and the add-on catalogue are handed in.

   Conventions the screens can rely on:
   - `buyAddon.qty` is the NEW TOTAL quantity ("Change quantity"). The charge is
     the prorated price of the units added; lowering it charges nothing and may
     not go below the number already assigned.
   - A downgrade, on anyone's seat, is ALWAYS scheduled for the renewal, whatever
     `when` says. An upgrade with `when: 'renewal'` is scheduled too.
   - Every call that moves money honours `idempotencyKey`: repeating a key
     returns the first answer and charges nothing again.
   - A failed payment never half-applies: the state is the one before the call. */

import {
  cancelScheduled,
  cycleBounds,
  cycleMonths,
  daysLeft,
  dueChanges,
  formatCents,
  isSalesLed,
  nextRenewal,
  parseDay,
  prorateCents,
  quotePlanChange,
  quoteSeats,
  resolvePayment,
  seatPrice,
  startTrial,
  topUpNeeded,
  withTax,
  addonAvailability,
  addonsLostOnMove,
  type ChargeKind,
  type Cycle,
  type LicensingPolicy,
  type PricingPlan,
} from './rules';
import { addonMonthlyCents, estimateNextBill } from './estimate';
import { fmtDay } from './view';
/* Preview-only promo codes (percent off the first paid order). Never used by the HTTP driver. */
const DEMO_PROMOS: Record<string, number> = { WELCOME10: 10 };
import { buildSampleOrgs, DEFAULT_SETTINGS, type OrgRecord } from './seed';
import type {
  ActionResult,
  AddonCatalogueItem,
  EntryKind,
  Invoice,
  LicensingApi,
  LicensingSettings,
  LicensingSnapshot,
  Person,
  Role,
  Seat,
  SuperAdminApi,
} from './types';

export const MEMORY_STORAGE_KEY = 'licensing-memory-v1';

type FailCode = Extract<ActionResult, { ok: false }>['code'];
type Fail = { ok: false; message: string; code: FailCode; commit?: boolean };
type Done = { ok: true; message: string };
type Outcome = Done | Fail;

const fail = (code: FailCode, message: string, commit = false): Fail => ({ ok: false, code, message, commit });
const done = (message: string): Done => ({ ok: true, message });

export interface MemoryApiOptions {
  /* The plan records, shaped like /api/plan/list. */
  plans: PricingPlan[];
  /* The add-on catalogue, shaped like /api/company-addon/catalogue. */
  addonCatalogue: AddonCatalogueItem[];
  /* Starting organizations; defaults to the guide's four samples. */
  orgs?: OrgRecord[];
  /* Where to keep state; defaults to localStorage when there is one. null = memory only. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  storageKey?: string;
  /* Starting context. */
  orgId?: string;
  role?: Role;
  personId?: string;
}

export interface MemoryContext {
  orgId: string;
  role: Role;
  personId: string | null;
}

export interface MemoryApi extends LicensingApi, SuperAdminApi {
  getContext(): MemoryContext;
  /* Switch sample organization and/or who is signed in. */
  setContext(c: Partial<MemoryContext>): void;
  organizationList(): { id: string; name: string; code: string; subscribed: boolean }[];
  /* The people who can be "signed in as" in this organization. */
  peopleFor(orgId?: string): Person[];
  /* Back to the samples. */
  reset(): void;
  /* Set the day (tests: move time without simulating a renewal). */
  setToday(day: string): void;
  /* Preview control: show the screens in another account state. */
  setAccountState(state: LicensingSnapshot['org']['state']): void;
}

interface Run {
  o: OrgRecord;
  me: Person;
  role: Role;
  policy: LicensingPolicy;
}

interface ActOpts {
  label: string;
  roles: Role[];
  key?: string;
  /* Allowed while the account is on hold or suspended (paying, renewing). */
  anyState?: boolean;
  /* Allowed before a plan is chosen. */
  unsubscribed?: boolean;
}

const defaultStorage = (): MemoryApiOptions['storage'] => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

export const createMemoryApi = (opts: MemoryApiOptions): MemoryApi => {
  const key = opts.storageKey ?? MEMORY_STORAGE_KEY;
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const planOf = (uuid: string) => opts.plans.find((p) => p.uuid === uuid) ?? null;
  const itemOf = (id: string) => opts.addonCatalogue.find((a) => a.id === id) ?? null;

  /* ------------------------------------------------------------- state */
  let orgs: Record<string, OrgRecord> = {};
  let ctx: MemoryContext = { orgId: '', role: 'owner', personId: null };

  const seed = () => {
    orgs = {};
    for (const o of opts.orgs ? structuredClone(opts.orgs) : buildSampleOrgs()) orgs[o.org.id] = o;
    const first = Object.keys(orgs)[0];
    ctx = { orgId: opts.orgId && orgs[opts.orgId] ? opts.orgId : first, role: opts.role ?? 'owner', personId: opts.personId ?? null };
  };

  const persist = () => {
    try {
      storage?.setItem(key, JSON.stringify({ v: 1, orgs, ctx }));
    } catch {
      /* private window or full storage: the demo still works in memory */
    }
  };

  const restore = (): boolean => {
    try {
      const raw = storage?.getItem(key);
      if (!raw) return false;
      const data = JSON.parse(raw) as { v?: number; orgs?: Record<string, OrgRecord>; ctx?: MemoryContext };
      if (data.v !== 1 || !data.orgs || !Object.keys(data.orgs).length || !data.ctx) return false;
      orgs = data.orgs;
      ctx = orgs[data.ctx.orgId] ? data.ctx : { ...data.ctx, orgId: Object.keys(orgs)[0] };
      return true;
    } catch {
      return false;
    }
  };

  seed();
  if (!restore()) persist();

  /* ----------------------------------------------------------- scoping */
  const meFor = (o: OrgRecord, c: MemoryContext): Person => {
    const byId = c.personId ? o.people.find((p) => p.id === c.personId) : undefined;
    if (byId && (c.role === 'super_admin' || byId.role === c.role)) return byId;
    if (c.role === 'super_admin' || c.role === 'owner') return o.people.find((p) => p.id === o.org.ownerPersonId)!;
    return o.people.find((p) => p.role === c.role) ?? o.people.find((p) => p.id === o.org.ownerPersonId)!;
  };

  const strip = (items: AddonCatalogueItem[]): AddonCatalogueItem[] =>
    items.map((a) => ({
      ...a,
      priceCents: null,
      priceHidden: true,
      setupFeeCents: 0,
      overrides: Object.fromEntries(Object.entries(a.overrides).map(([k, v]) => [k, { ...v, overridePriceCents: null }])),
    }));

  const snapshotOf = (o: OrgRecord, c: MemoryContext): LicensingSnapshot => {
    const me = meFor(o, c);
    const role = c.role;
    const money = role === 'owner' || role === 'super_admin';
    let people = o.people;
    let locations = o.locations;
    let groups = o.groups;
    let seats = o.seats;
    if (role === 'location_admin') {
      people = o.people.filter((p) => p.locationId === me.locationId);
      locations = o.locations.filter((l) => l.id === me.locationId);
      groups = o.groups.filter((g) => g.locationId === me.locationId);
    } else if (role === 'group_admin') {
      people = o.people.filter((p) => p.id === me.id || (me.groupId !== null && p.groupId === me.groupId));
      locations = o.locations.filter((l) => l.id === me.locationId);
      groups = o.groups.filter((g) => g.id === me.groupId);
    } else if (role === 'agent') {
      people = [me];
      locations = o.locations.filter((l) => l.id === me.locationId);
      groups = o.groups.filter((g) => g.id === me.groupId);
    }
    if (people !== o.people) {
      const ids = new Set(people.map((p) => p.id));
      /* Free seats stay visible to a location admin: they are what gets assigned. */
      seats = o.seats.filter((s) => (s.personId ? ids.has(s.personId) : role === 'location_admin' && s.status === 'unassigned'));
    }
    const ids = new Set(people.map((p) => p.id));
    const held = o.heldAddons.map((h) => ({ ...h, assignedPersonIds: h.assignedPersonIds.filter((id) => role === 'owner' || role === 'super_admin' || ids.has(id)) }));
    const snap: LicensingSnapshot = {
      today: o.today,
      me: { personId: me.id, role },
      org: o.org,
      subscription: o.subscription,
      settings: o.settings,
      plans: money ? opts.plans : opts.plans.map((p) => ({ ...p, cost: [] })),
      locations,
      groups,
      people,
      seats,
      addonCatalogue: money ? opts.addonCatalogue : strip(opts.addonCatalogue),
      heldAddons: role === 'agent' ? held.filter((h) => h.assignedPersonIds.length > 0).map((h) => ({ ...h, qty: h.assignedPersonIds.length })) : held,
      wallet: money ? o.wallet : { balanceCents: 0, autoTopUp: { on: false, belowCents: 0, addCents: 0 }, topUpSteps: [] },
      cards: money ? o.cards : [],
      orders: money || role === 'location_admin' ? o.orders.map((x) => (money ? x : { ...x, amountCents: null, monthlyEffectCents: null })) : [],
      payments: money ? o.payments : [],
      invoices: money ? o.invoices : [],
      walletEntries: money ? o.walletEntries : [],
      activity: money ? o.activity : [],
      salesRequests: money ? o.salesRequests : [],
      showPrices: money,
    };
    return structuredClone(snap);
  };

  /* ------------------------------------------------------- bookkeeping */
  const nid = (o: OrgRecord, prefix: string) => {
    o.seq += 1;
    return `${prefix}-${o.org.code.slice(-4)}-${o.seq}`;
  };
  const stamp = (o: OrgRecord) => `${o.today}T09:00:00Z`;
  const policyOf = (o: OrgRecord): LicensingPolicy => ({
    upgradeCharge: o.settings.upgradeCharge,
    pay: o.settings.pay,
    taxRate: o.org.taxRate,
    trialDays: o.settings.trialDays,
  });
  const log = (o: OrgRecord, actor: string, action: string, detail: string, result: 'done' | 'blocked' | 'failed' = 'done') => {
    o.activity.unshift({ id: nid(o, 'ACT'), at: stamp(o), actor, action, detail, result });
  };
  const seatLog = (o: OrgRecord, s: Seat, event: string) => s.history.unshift({ at: stamp(o), event });
  const holdsSeat = (o: OrgRecord, personId: string) => o.seats.some((s) => s.personId === personId && s.status !== 'unassigned' && s.status !== 'revoked');
  const ownerSeat = (o: OrgRecord) => o.seats.find((s) => s.personId === o.org.ownerPersonId && s.status !== 'revoked') ?? null;
  const cycleOf = (o: OrgRecord): Cycle => o.subscription?.cycle ?? 'MONTHLY';
  const nameOf = (o: OrgRecord, personId: string | null) => o.people.find((p) => p.id === personId)?.name ?? 'someone';

  /* Seats an org holds on each plan that are free to give. */
  const freeSeatOf = (o: OrgRecord, planUuid: string) => o.seats.find((s) => s.planUuid === planUuid && s.status === 'unassigned' && s.personId === null) ?? null;

  /* Keep each seat's addonIds in step with the add-on holdings. */
  const syncAddons = (o: OrgRecord) => {
    for (const s of o.seats) s.addonIds = [];
    for (const h of o.heldAddons) for (const pid of h.assignedPersonIds) o.seats.find((s) => s.personId === pid && s.status !== 'unassigned')?.addonIds.push(h.addonId);
  };
  const dropAddonsOf = (o: OrgRecord, personId: string) => {
    for (const h of o.heldAddons) h.assignedPersonIds = h.assignedPersonIds.filter((id) => id !== personId);
    syncAddons(o);
  };

  /* ------------------------------------------------------------ money */
  interface Paid {
    ok: true;
    orderId: string;
    totalCents: number;
    how: string;
  }

  /* Take a payment under the admin's pay setting. Mutates `o` only when it
     succeeds (callers work on a clone). During a free trial nothing is taken. */
  const charge = (
    o: OrgRecord,
    kind: ChargeKind,
    entry: EntryKind,
    subtotalCents: number,
    summary: string,
    lines: Invoice['lines'],
    over?: { source?: LicensingSettings['pay'][ChargeKind]; period?: string; monthlyCents?: number },
  ): Paid | Fail => {
    const trial = o.subscription?.trial;
    const sub = trial ? 0 : subtotalCents;
    const c = withTax(sub, o.org.taxRate);
    const at = stamp(o);
    const orderId = nid(o, 'ORD');
    const order = { id: orderId, at, kind: entry, summary: trial ? `${summary} (free trial, nothing charged)` : summary, amountCents: c.totalCents, monthlyEffectCents: trial ? 0 : over?.monthlyCents ?? null, status: 'completed' as const };
    if (c.totalCents <= 0) {
      o.orders.unshift(order);
      return { ok: true, orderId, totalCents: 0, how: trial ? 'Nothing charged during the free trial.' : 'Nothing to pay.' };
    }
    const card = o.cards.find((k) => k.primary) ?? o.cards[0];
    const cardWorks = !!card && card.last4 !== '0002';
    const source = over?.source ?? o.settings.pay[kind];
    let pp = resolvePayment(c.totalCents, source, o.wallet.balanceCents);

    if (!pp.ok && o.wallet.autoTopUp.on) {
      const step = Math.max(o.wallet.autoTopUp.addCents, 1);
      const need = topUpNeeded(c.totalCents, o.wallet.balanceCents, step);
      if (need > 0) {
        if (!cardWorks) return fail('declined', 'Auto top-up could not run: no working card on file.');
        o.wallet.balanceCents += need;
        o.walletEntries.unshift({ id: nid(o, 'WAL'), at, kind: 'topup', amountCents: need, balanceAfterCents: o.wallet.balanceCents, note: 'Auto top-up' });
        o.payments.unshift({ id: nid(o, 'PAY'), at, method: 'card', cardLast4: card!.last4, amountCents: need, status: 'paid', orderId: null, invoiceId: null, note: 'Auto top-up' });
        pp = resolvePayment(c.totalCents, source, o.wallet.balanceCents);
      }
    }
    if (!pp.ok) return fail('short_credits', `Not enough credits: ${formatCents(pp.shortByCents)} short. Top up the wallet or turn on auto top-up.`);
    if (pp.cardCents > 0 && !cardWorks) {
      return fail('declined', card ? 'The card was declined.' : 'No card on file. Add a card first.');
    }

    if (pp.creditsCents > 0) {
      o.wallet.balanceCents -= pp.creditsCents;
      o.walletEntries.unshift({ id: nid(o, 'WAL'), at, kind: 'charge', amountCents: -pp.creditsCents, balanceAfterCents: o.wallet.balanceCents, note: summary });
    }
    const paid = pp.creditsCents + pp.cardCents;
    const invoice: Invoice = {
      id: nid(o, 'INV'),
      at,
      period: over?.period ?? o.today,
      lines,
      subtotalCents: c.subtotalCents,
      taxCents: c.taxCents,
      totalCents: c.totalCents,
      status: 'paid',
    };
    o.invoices.unshift(invoice);
    o.orders.unshift(order);
    o.payments.unshift({
      id: nid(o, 'PAY'),
      at,
      method: pp.source === 'credits_and_card' ? 'credits_and_card' : pp.source === 'credits' ? 'credits' : 'card',
      cardLast4: pp.cardCents > 0 ? card!.last4 : null,
      amountCents: paid,
      status: 'paid',
      orderId,
      invoiceId: invoice.id,
      note: pp.reason,
    });
    return { ok: true, orderId, totalCents: c.totalCents, how: `${formatCents(c.totalCents)} charged. ${pp.reason.replace(/\.$/, "")}` };
  };

  const isFail = (x: Paid | Fail): x is Fail => !x.ok;

  /* Buy `qty` new unassigned seats of a plan and pay the prorated price. */
  const buySeatsOn = (r: Run, planUuid: string, qty: number, label: string): Paid | Fail => {
    const plan = planOf(planUuid)!;
    const sub = r.o.subscription!;
    const q = quoteSeats(plan, qty, sub.cycle, r.o.today, sub.renewal, r.policy);
    if (!q) return fail('invalid', 'This plan cannot be priced here.');
    const unit = seatPrice(plan, sub.cycle)!.periodCents;
    const paid = charge(r.o, 'seat', 'seats', q.charge.subtotalCents, label, [
      { label: `${plan.plan_name} (${q.daysCovered} days to ${sub.renewal})`, qty, unitCents: unit, amountCents: q.charge.subtotalCents },
    ], { monthlyCents: Math.round((unit * qty) / cycleMonths(sub.cycle)) });
    if (isFail(paid)) return paid;
    for (let i = 0; i < qty; i += 1) {
      r.o.seats.push({
        id: nid(r.o, 'SEAT'),
        personId: null,
        planUuid,
        status: 'unassigned',
        boughtAt: stamp(r.o),
        assignedAt: null,
        invitedEmail: null,
        scheduled: null,
        addonIds: [],
        history: [{ at: stamp(r.o), event: 'Seat bought' }],
      });
    }
    return paid;
  };

  /* ---------------------------------------------------------- the runner */
  const act = (a: ActOpts, fn: (r: Run) => Outcome): ActionResult => {
    const org = orgs[ctx.orgId];
    if (!org) return { ok: false, code: 'error', message: 'No organization selected.' };
    const role = ctx.role;
    const me0 = meFor(org, ctx);
    const refuse = (code: FailCode, message: string): ActionResult => {
      log(org, me0.name, a.label, message, 'blocked');
      persist();
      return { ok: false, code, message };
    };
    if (role === 'super_admin') return { ok: false, code: 'blocked', message: 'The Super Admin view is read only.' };
    if (!a.roles.includes(role)) return refuse('blocked', 'Your role cannot do this.');
    if (a.key && org.idem[a.key]) return { ok: true, message: org.idem[a.key], snapshot: snapshotOf(org, ctx) };
    if (!a.unsubscribed && !org.org.subscribed) return refuse('blocked', 'Choose a plan first.');
    if (!a.anyState && org.org.state !== 'active' && org.org.state !== 'trial') {
      const why: Record<string, string> = {
        hold: 'The account is on hold. Fix the payment first.',
        restricted: 'The account is restricted until the payment is made.',
        suspended: 'The account is suspended.',
        closed: 'The account is closed. Contact support.',
      };
      return refuse('blocked', why[org.org.state] ?? 'The account is not active.');
    }
    const work = structuredClone(org);
    const out = fn({ o: work, me: meFor(work, ctx), role, policy: policyOf(work) });
    if (!out.ok) {
      if (out.commit) {
        orgs[ctx.orgId] = work;
        log(work, me0.name, a.label, out.message, 'failed');
      } else {
        log(org, me0.name, a.label, out.message, out.code === 'short_credits' || out.code === 'declined' ? 'failed' : 'blocked');
      }
      persist();
      return { ok: false, code: out.code, message: out.message };
    }
    syncAddons(work);
    if (a.key) work.idem[a.key] = out.message;
    log(work, me0.name, a.label, out.message);
    orgs[ctx.orgId] = work;
    persist();
    return { ok: true, message: out.message, snapshot: snapshotOf(work, ctx) };
  };

  const OWNER: Role[] = ['owner'];
  const ADMINS: Role[] = ['owner', 'location_admin'];
  const inScope = (r: Run, p: Person | undefined): p is Person => !!p && (r.role === 'owner' || p.locationId === r.me.locationId);

  /* ------------------------------------------------------------ applying */
  const applyDue = (o: OrgRecord): string[] => {
    const sub = o.subscription!;
    const rows = o.seats.flatMap((s) => (s.scheduled ? [{ seatId: s.id, toPlanUuid: s.scheduled.toPlanUuid, effective: s.scheduled.effective, requestedBy: s.scheduled.requestedBy }] : []));
    const notes: string[] = [];
    for (const d of dueChanges(rows, sub.renewal)) {
      const s = o.seats.find((x) => x.id === d.seatId)!;
      const to = planOf(d.toPlanUuid);
      const from = planOf(s.planUuid);
      s.planUuid = d.toPlanUuid;
      s.scheduled = null;
      seatLog(o, s, `Moved to ${to?.plan_name ?? d.toPlanUuid} at the renewal`);
      const orderId = o.schedOrders[s.id];
      const order = o.orders.find((x) => x.id === orderId);
      if (order) order.status = 'completed';
      delete o.schedOrders[s.id];
      if (s.personId) {
        const lost = addonsLostOnMove(
          o.heldAddons.filter((h) => h.assignedPersonIds.includes(s.personId!)).map((h) => h.addonId),
          (id) => {
            const it = itemOf(id);
            return it ? addonAvailability(it, it.overrides[s.planUuid]) : 'not_offered';
          },
        );
        for (const id of lost) for (const h of o.heldAddons) if (h.addonId === id) h.assignedPersonIds = h.assignedPersonIds.filter((x) => x !== s.personId);
      }
      notes.push(`${nameOf(o, s.personId)}: ${from?.plan_name ?? '?'} to ${to?.plan_name ?? '?'}`);
    }
    if (o.pendingCycle) {
      sub.cycle = o.pendingCycle;
      o.pendingCycle = null;
      notes.push(`billing now ${sub.cycle === 'YEARLY' ? 'annual' : 'monthly'}`);
    }
    const mine = ownerSeat(o);
    if (mine) sub.mainPlanUuid = mine.planUuid;
    syncAddons(o);
    return notes;
  };

  const renewalBill = (o: OrgRecord) => {
    const snap = snapshotOf(o, { orgId: o.org.id, role: 'owner', personId: null });
    return estimateNextBill({ ...snap, plans: opts.plans, addonCatalogue: opts.addonCatalogue });
  };

  /* ================================================================ API */
  const api: MemoryApi = {
    async load(orgId) {
      if (orgId && orgs[orgId]) {
        ctx = { ...ctx, orgId, personId: null };
        persist();
      }
      return snapshotOf(orgs[ctx.orgId], ctx);
    },

    /* ---- people and invitations */
    async invite(i) {
      return act({ label: 'Invite people', roles: ADMINS, key: i.idempotencyKey }, (r) => {
        const plan = planOf(i.planUuid);
        if (!plan) return fail('invalid', 'Choose a plan.');
        if (isSalesLed(plan) || !seatPrice(plan, cycleOf(r.o))) return fail('blocked', `${plan.plan_name} is sold through sales. Use Talk to sales.`);
        const list = i.people.map((p) => ({ name: p.name.trim(), email: p.email.trim().toLowerCase() })).filter((p) => p.name || p.email);
        if (!list.length) return fail('invalid', 'Add at least one person.');
        if (list.some((p) => !p.name || !emailOk(p.email))) return fail('invalid', 'Each person needs a name and a valid e-mail.');
        const dupes = new Set<string>();
        for (const p of list) {
          if (dupes.has(p.email) || r.o.people.some((x) => x.email.toLowerCase() === p.email)) return fail('conflict', `${p.email} is already in this organization.`);
          dupes.add(p.email);
        }
        const loc = r.o.locations.find((l) => l.id === i.locationId);
        if (!loc || !loc.active) return fail('invalid', 'Choose an active location.');
        if (r.role === 'location_admin' && loc.id !== r.me.locationId) return fail('blocked', 'You can invite only into your own location.');
        if (r.role === 'location_admin' && (i.role === 'owner' || i.role === 'location_admin')) return fail('blocked', 'A Location Admin invites agents and Group Admins.');
        if (i.role === 'owner') return fail('invalid', 'There is one Account Owner.');
        if (i.groupId && !r.o.groups.some((g) => g.id === i.groupId && g.locationId === loc.id)) return fail('invalid', 'That group is not in this location.');

        let free = r.o.seats.filter((s) => s.planUuid === plan.uuid && s.status === 'unassigned' && s.personId === null).length;
        const toBuy = Math.max(0, list.length - free);
        let how = 'free seats used';
        if (toBuy > 0) {
          const paid = buySeatsOn(r, plan.uuid, toBuy, `${toBuy} x ${plan.plan_name} for ${list.length === 1 ? list[0].name : `${list.length} invitations`}`);
          if (isFail(paid)) return paid;
          how = `${toBuy} seat${toBuy === 1 ? '' : 's'} bought, ${paid.how}`;
        }
        free = 0;
        for (const p of list) {
          const seat = freeSeatOf(r.o, plan.uuid)!;
          const pid = nid(r.o, 'p');
          r.o.people.push({ id: pid, name: p.name, email: p.email, role: i.role, locationId: loc.id, groupId: i.groupId });
          seat.personId = pid;
          seat.status = 'invited';
          seat.invitedEmail = p.email;
          seatLog(r.o, seat, `Invitation sent to ${p.email}`);
          free += 1;
        }
        return done(`${free} invitation${free === 1 ? '' : 's'} sent on ${plan.plan_name} (${how}).`);
      });
    },

    async resendInvite(seatId) {
      return act({ label: 'Resend invitation', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || s.status !== 'invited') return fail('invalid', 'There is no invitation to resend.');
        if (!inScope(r, r.o.people.find((p) => p.id === s.personId))) return fail('blocked', 'That person is outside your location.');
        seatLog(r.o, s, `Invitation sent again to ${s.invitedEmail}`);
        return done(`Invitation sent again to ${s.invitedEmail}.`);
      });
    },

    async revokeInvite(seatId) {
      return act({ label: 'Revoke invitation', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || s.status !== 'invited') return fail('invalid', 'There is no invitation to revoke.');
        const p = r.o.people.find((x) => x.id === s.personId);
        if (!inScope(r, p)) return fail('blocked', 'That person is outside your location.');
        r.o.people = r.o.people.filter((x) => x.id !== p.id);
        const email = s.invitedEmail;
        s.personId = null;
        s.status = 'unassigned';
        s.invitedEmail = null;
        seatLog(r.o, s, `Invitation to ${email} revoked, seat is free`);
        return done(`Invitation to ${email} revoked. The seat is free to give.`);
      });
    },

    async acceptInvite(seatId) {
      return act({ label: 'Accept invitation (simulated)', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || s.status !== 'invited') return fail('invalid', 'There is no invitation to accept.');
        s.status = 'assigned';
        s.assignedAt = stamp(r.o);
        s.invitedEmail = null;
        seatLog(r.o, s, 'Invitation accepted');
        return done(`${nameOf(r.o, s.personId)} accepted the invitation.`);
      });
    },

    /* ---- seats */
    async buySeats(i) {
      return act({ label: 'Buy seats', roles: OWNER, key: i.idempotencyKey }, (r) => {
        const plan = planOf(i.planUuid);
        if (!plan) return fail('invalid', 'Choose a plan.');
        if (isSalesLed(plan) || !seatPrice(plan, cycleOf(r.o))) return fail('blocked', `${plan.plan_name} is sold through sales. Use Talk to sales.`);
        if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > (Number(plan.licenses) || 500)) return fail('invalid', `Choose between 1 and ${Number(plan.licenses) || 500} seats.`);
        const paid = buySeatsOn(r, plan.uuid, i.qty, `${i.qty} x ${plan.plan_name} seat${i.qty === 1 ? '' : 's'}`);
        if (isFail(paid)) return paid;
        return done(`${i.qty} seat${i.qty === 1 ? '' : 's'} of ${plan.plan_name} bought. ${paid.how}`);
      });
    },

    async assignSeat(seatId, personId) {
      return act({ label: 'Assign seat', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        const p = r.o.people.find((x) => x.id === personId);
        if (!s || s.status !== 'unassigned') return fail('invalid', 'That seat is not free.');
        if (!inScope(r, p)) return fail('blocked', 'That person is outside your location.');
        if (holdsSeat(r.o, p.id)) return fail('conflict', `${p.name} already has a seat.`);
        s.personId = p.id;
        s.status = 'assigned';
        s.assignedAt = stamp(r.o);
        seatLog(r.o, s, `Assigned to ${p.name}`);
        return done(`${p.name} now has a ${planOf(s.planUuid)?.plan_name ?? 'seat'} licence.`);
      });
    },

    async revokeSeat(seatId) {
      return act({ label: 'Revoke licence', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || (s.status !== 'assigned' && s.status !== 'suspended')) return fail('invalid', 'That seat is not assigned.');
        const p = r.o.people.find((x) => x.id === s.personId);
        if (!inScope(r, p)) return fail('blocked', 'That person is outside your location.');
        if (p.id === r.o.org.ownerPersonId) return fail('blocked', "The Account Owner's seat cannot be revoked.");
        dropAddonsOf(r.o, p.id);
        s.personId = null;
        s.status = 'unassigned';
        s.assignedAt = null;
        s.scheduled = null;
        delete r.o.schedOrders[s.id];
        seatLog(r.o, s, `Licence taken back from ${p.name}`);
        return done(`${p.name}'s licence was taken back. The seat is free to give and their add-ons ended.`);
      });
    },

    async setSeatStatus(seatId, status) {
      return act({ label: 'Change licence status', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || (s.status !== 'assigned' && s.status !== 'suspended')) return fail('invalid', 'That seat is not assigned.');
        const p = r.o.people.find((x) => x.id === s.personId);
        if (!inScope(r, p)) return fail('blocked', 'That person is outside your location.');
        if (p.id === r.o.org.ownerPersonId) return fail('blocked', "The Account Owner's seat cannot be suspended.");
        if (s.status === status) return fail('invalid', `${p.name} is already ${status === 'assigned' ? 'active' : 'suspended'}.`);
        s.status = status;
        seatLog(r.o, s, status === 'suspended' ? `Licence of ${p.name} suspended` : `Licence of ${p.name} reactivated`);
        return done(status === 'suspended' ? `${p.name} is suspended. They keep the seat and its cost but cannot use it.` : `${p.name} is active again.`);
      });
    },

    async setPersonRole(personId, role) {
      return act({ label: 'Change role', roles: ADMINS }, (r) => {
        const p = r.o.people.find((x) => x.id === personId);
        if (!p) return fail('invalid', 'Person not found.');
        if (!inScope(r, p)) return fail('blocked', 'That person is outside your location.');
        if (p.id === r.o.org.ownerPersonId) return fail('blocked', "The Account Owner's role cannot be changed here.");
        if (r.role !== 'owner' && role === 'location_admin') return fail('blocked', 'Only the Account Owner can make a Location Admin.');
        if (p.role === role) return fail('invalid', `${p.name} is already that role.`);
        p.role = role;
        return done(`${p.name} is now ${role.replace('_', ' ')}.`);
      });
    },

    async reassignSeat(seatId, toPersonId) {
      return act({ label: 'Reassign licence', roles: ADMINS }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        const to = r.o.people.find((x) => x.id === toPersonId);
        if (!s || (s.status !== 'assigned' && s.status !== 'suspended')) return fail('invalid', 'That seat is not assigned.');
        const from = r.o.people.find((x) => x.id === s.personId);
        if (!inScope(r, from) || !inScope(r, to)) return fail('blocked', 'Both people must be in your location.');
        if (from.id === r.o.org.ownerPersonId) return fail('blocked', "The Account Owner's seat cannot be moved.");
        if (holdsSeat(r.o, to.id)) return fail('conflict', `${to.name} already has a seat.`);
        dropAddonsOf(r.o, from.id);
        s.personId = to.id;
        seatLog(r.o, s, `Moved from ${from.name} to ${to.name}`);
        return done(`The licence moved from ${from.name} to ${to.name}.`);
      });
    },

    /* ---- plans */
    async changePersonPlan(i) {
      return act({ label: 'Change plan', roles: OWNER, key: i.idempotencyKey }, (r) => {
        const s = r.o.seats.find((x) => x.id === i.seatId);
        const to = planOf(i.toPlanUuid);
        if (!s || !s.personId || (s.status !== 'assigned' && s.status !== 'invited')) return fail('invalid', 'That seat is not held by anyone.');
        if (!to) return fail('invalid', 'Choose a plan.');
        if (s.personId === r.o.org.ownerPersonId) return fail('blocked', 'Change your own plan from My Plans.');
        const from = planOf(s.planUuid)!;
        const sub = r.o.subscription!;
        const q = quotePlanChange({ from, to, cycle: sub.cycle, when: i.when, today: r.o.today, renewal: sub.renewal, policy: r.policy });
        if (!q) return fail('invalid', 'This change cannot be priced here.');
        if (q.kind === 'same') return fail('invalid', 'They are already on that plan.');
        if (q.kind === 'sales') return fail('blocked', `${to.plan_name} is sold through sales. Use Talk to sales.`);
        if (q.kind === 'unpriced') return fail('blocked', 'This change cannot be priced here.');
        const who = nameOf(r.o, s.personId);

        if (q.scheduled) {
          s.scheduled = { toPlanUuid: to.uuid, effective: sub.renewal, requestedBy: r.me.name, requestedAt: stamp(r.o) };
          const old = r.o.schedOrders[s.id];
          if (old) {
            const prev = r.o.orders.find((x) => x.id === old);
            if (prev) prev.status = 'cancelled';
          }
          const orderId = nid(r.o, 'ORD');
          r.o.orders.unshift({ id: orderId, at: stamp(r.o), kind: 'plan_change', summary: `${who}: ${from.plan_name} to ${to.plan_name} on ${sub.renewal}`, amountCents: null, status: 'scheduled' });
          r.o.schedOrders[s.id] = orderId;
          seatLog(r.o, s, `Scheduled: ${to.plan_name} on ${sub.renewal}`);
          return done(`${who} moves to ${to.plan_name} on ${fmtDay(sub.renewal)}. Nothing is charged today.`);
        }

        const paid = charge(r.o, 'plan_change', 'plan_change', q.charge.subtotalCents, `${who}: ${from.plan_name} to ${to.plan_name}`, [
          { label: `${to.plan_name} (plan change for ${who})`, qty: 1, unitCents: q.charge.subtotalCents, amountCents: q.charge.subtotalCents },
        ], { monthlyCents: Math.round(((seatPrice(to, sub.cycle)?.periodCents ?? 0) - (seatPrice(from, sub.cycle)?.periodCents ?? 0)) / cycleMonths(sub.cycle)) });
        if (isFail(paid)) return paid;
        const lost = addonsLostOnMove(
          r.o.heldAddons.filter((h) => h.assignedPersonIds.includes(s.personId!)).map((h) => h.addonId),
          (id) => {
            const it = itemOf(id);
            return it ? addonAvailability(it, it.overrides[to.uuid]) : 'not_offered';
          },
        );
        for (const id of lost) for (const h of r.o.heldAddons) if (h.addonId === id) h.assignedPersonIds = h.assignedPersonIds.filter((x) => x !== s.personId);
        s.planUuid = to.uuid;
        if (s.scheduled) {
          const old = r.o.orders.find((x) => x.id === r.o.schedOrders[s.id]);
          if (old) old.status = 'cancelled';
          delete r.o.schedOrders[s.id];
        }
        s.scheduled = null;
        seatLog(r.o, s, `Moved to ${to.plan_name} today`);
        const gone = lost.length ? ` Add-ons ended: ${lost.map((id) => itemOf(id)?.name ?? id).join(', ')}.` : '';
        return done(`${who} is on ${to.plan_name} today. ${paid.how}.${gone}`);
      });
    },

    async cancelScheduledChange(seatId) {
      return act({ label: 'Cancel scheduled change', roles: OWNER }, (r) => {
        const s = r.o.seats.find((x) => x.id === seatId);
        if (!s || !s.scheduled) return fail('invalid', 'Nothing is scheduled for that seat.');
        const rows = [{ seatId: s.id, toPlanUuid: s.scheduled.toPlanUuid, effective: s.scheduled.effective, requestedBy: s.scheduled.requestedBy }];
        if (cancelScheduled(rows, s.id).length) return fail('error', 'Could not cancel.');
        s.scheduled = null;
        if (s.personId === r.o.org.ownerPersonId) r.o.pendingCycle = null;
        const order = r.o.orders.find((x) => x.id === r.o.schedOrders[s.id]);
        if (order) order.status = 'cancelled';
        delete r.o.schedOrders[s.id];
        seatLog(r.o, s, 'Scheduled change cancelled');
        return done(`The scheduled change for ${nameOf(r.o, s.personId)} was cancelled.`);
      });
    },

    async changeOwnPlan(i) {
      return act({ label: 'Change my plan', roles: OWNER, key: i.idempotencyKey }, (r) => {
        const sub = r.o.subscription!;
        const mine = ownerSeat(r.o);
        const to = planOf(i.toPlanUuid);
        if (!mine || !to) return fail('invalid', 'Choose a plan.');
        const from = planOf(mine.planUuid)!;
        const cycleChange = i.cycle !== sub.cycle;
        const q = quotePlanChange({ from, to, cycle: i.cycle, when: i.when, today: r.o.today, renewal: sub.renewal, policy: r.policy });
        if (!q && from.uuid !== to.uuid) return fail('invalid', 'This change cannot be priced here.');
        const kind = from.uuid === to.uuid ? 'same' : q!.kind;
        if (kind === 'sales') return fail('blocked', `${to.plan_name} is sold through sales. Use Talk to sales.`);
        if (kind === 'unpriced') return fail('blocked', 'This change cannot be priced here.');
        if (kind === 'same' && !cycleChange) return fail('invalid', 'That is already your plan.');
        if (kind === 'same' && !seatPrice(to, i.cycle)) return fail('blocked', 'That billing cycle is not sold for this plan.');

        const schedule = cycleChange || kind === 'downgrade' || kind === 'same' || (q?.scheduled ?? true) || i.when === 'renewal';
        if (schedule) {
          mine.scheduled = { toPlanUuid: to.uuid, effective: sub.renewal, requestedBy: r.me.name, requestedAt: stamp(r.o) };
          r.o.pendingCycle = cycleChange ? i.cycle : null;
          const old = r.o.orders.find((x) => x.id === r.o.schedOrders[mine.id]);
          if (old) old.status = 'cancelled';
          const orderId = nid(r.o, 'ORD');
          r.o.orders.unshift({
            id: orderId,
            at: stamp(r.o),
            kind: 'plan_change',
            summary: `Your plan: ${kind === 'same' ? from.plan_name : `${from.plan_name} to ${to.plan_name}`}${cycleChange ? `, billed ${i.cycle === 'YEARLY' ? 'annually' : 'monthly'}` : ''} on ${sub.renewal}`,
            amountCents: null,
            status: 'scheduled',
          });
          r.o.schedOrders[mine.id] = orderId;
          seatLog(r.o, mine, `Scheduled: ${to.plan_name} on ${sub.renewal}`);
          return done(`Your change to ${to.plan_name}${cycleChange ? ` (${i.cycle === 'YEARLY' ? 'annual' : 'monthly'} billing)` : ''} starts on ${fmtDay(sub.renewal)}. Nothing is charged today.`);
        }

        const paid = charge(r.o, 'plan_change', 'plan_change', q!.charge.subtotalCents, `Your plan: ${from.plan_name} to ${to.plan_name}`, [
          { label: `${to.plan_name} (your plan)`, qty: 1, unitCents: q!.charge.subtotalCents, amountCents: q!.charge.subtotalCents },
        ], { monthlyCents: Math.round(((seatPrice(to, sub.cycle)?.periodCents ?? 0) - (seatPrice(from, sub.cycle)?.periodCents ?? 0)) / cycleMonths(sub.cycle)) });
        if (isFail(paid)) return paid;
        mine.planUuid = to.uuid;
        mine.scheduled = null;
        sub.mainPlanUuid = to.uuid;
        seatLog(r.o, mine, `Moved to ${to.plan_name} today`);
        /* Add-ons depend on the main plan: drop the ones it no longer offers. */
        for (const h of r.o.heldAddons) {
          const it = itemOf(h.addonId);
          if (it && addonAvailability(it, it.overrides[to.uuid]) !== 'ok') {
            h.assignedPersonIds = [];
            h.qty = 0;
          }
        }
        r.o.heldAddons = r.o.heldAddons.filter((h) => h.qty > 0);
        return done(`You are on ${to.plan_name} today. ${paid.how}.`);
      });
    },

    async talkToSales(planUuid, note) {
      return act({ label: 'Talk to sales', roles: OWNER }, (r) => {
        const plan = planOf(planUuid);
        if (!plan) return fail('invalid', 'Choose a plan.');
        const id = nid(r.o, 'REQ');
        r.o.salesRequests.unshift({ id, at: stamp(r.o), planUuid, note: note.trim(), status: 'requested' });
        r.o.orders.unshift({ id: nid(r.o, 'ORD'), at: stamp(r.o), kind: 'subscription', summary: `Sales request: ${plan.plan_name}`, amountCents: null, status: 'requested' });
        return done(`Sales will reply about ${plan.plan_name}. Nothing changes until they do.`);
      });
    },

    /* ---- add-ons */
    async buyAddon(i) {
      return act({ label: 'Buy add-on', roles: OWNER, key: i.idempotencyKey }, (r) => {
        const it = itemOf(i.addonId);
        const sub = r.o.subscription!;
        if (!it) return fail('invalid', 'Unknown add-on.');
        const state = addonAvailability(it, it.overrides[sub.mainPlanUuid]);
        if (state === 'contact_sales') return fail('blocked', `${it.name} is priced by sales. Use Contact Sales.`);
        if (state !== 'ok') return fail('blocked', `${it.name} is not offered with your plan.`);
        if (!Number.isInteger(i.qty) || i.qty < 0 || i.qty > it.maxQty) return fail('invalid', `Choose between 0 and ${it.maxQty}.`);
        const held = r.o.heldAddons.find((h) => h.addonId === it.id);
        const have = held?.qty ?? 0;
        if (held && i.qty < held.assignedPersonIds.length) return fail('conflict', `${held.assignedPersonIds.length} are assigned. Take it back from people first.`);
        const delta = i.qty - have;
        if (delta === 0) return fail('invalid', 'That is the quantity you already have.');
        let how = 'Nothing charged.';
        if (delta > 0) {
          const unit = addonMonthlyCents(it, sub.mainPlanUuid)! * cycleMonths(sub.cycle);
          const { days } = cycleBounds(sub.renewal, sub.cycle);
          const sum = prorateCents(unit * delta, days, daysLeft(r.o.today, sub.renewal)) + it.setupFeeCents * delta;
          const paid = charge(r.o, 'addon', 'addon', sum, `${delta} x ${it.name}`, [{ label: `${it.name} (to ${sub.renewal})`, qty: delta, unitCents: Math.round(sum / delta), amountCents: sum }], { monthlyCents: Math.round((unit * delta) / cycleMonths(sub.cycle)) });
          if (isFail(paid)) return paid;
          how = paid.how;
        }
        if (held) held.qty = i.qty;
        else r.o.heldAddons.push({ addonId: it.id, qty: i.qty, assignedPersonIds: [], startsAt: r.o.today });
        r.o.heldAddons = r.o.heldAddons.filter((h) => h.qty > 0);
        return done(`${it.name}: you now have ${i.qty}. ${how}`);
      });
    },

    async assignAddon(i) {
      return act({ label: 'Assign add-on', roles: ADMINS }, (r) => {
        const it = itemOf(i.addonId);
        const held = r.o.heldAddons.find((h) => h.addonId === i.addonId);
        if (!it || !held) return fail('invalid', 'Buy this add-on first.');
        const chosen = new Set(i.personIds);
        for (const id of chosen) {
          const p = r.o.people.find((x) => x.id === id);
          if (!inScope(r, p)) return fail('blocked', 'Someone you chose is outside your location.');
          const seat = r.o.seats.find((s) => s.personId === id && (s.status === 'assigned' || s.status === 'suspended' || s.status === 'invited'));
          if (!seat) return fail('invalid', `${p.name} has no licence.`);
          if (addonAvailability(it, it.overrides[seat.planUuid]) !== 'ok') return fail('blocked', `${it.name} is not available on ${p.name}'s plan.`);
        }
        /* People outside the caller's reach keep what they have. */
        const kept = held.assignedPersonIds.filter((id) => !inScope(r, r.o.people.find((x) => x.id === id)));
        const next = [...kept, ...chosen];
        if (next.length > held.qty) return fail('conflict', `You have ${held.qty} of ${it.name}. Buy more first.`);
        held.assignedPersonIds = next;
        return done(`${it.name} is now assigned to ${next.length} ${next.length === 1 ? 'person' : 'people'}.`);
      });
    },

    /* ---- wallet and settings */
    async topUp(i) {
      return act({ label: 'Top up wallet', roles: OWNER, key: i.idempotencyKey, anyState: true }, (r) => {
        if (!Number.isInteger(i.amountCents) || i.amountCents < 500 || i.amountCents > 1_000_000) return fail('invalid', 'Choose between $5.00 and $10,000.00.');
        const card = r.o.cards.find((k) => k.primary) ?? r.o.cards[0];
        if (!card) return fail('declined', 'No card on file. Add a card first.');
        if (card.last4 === '0002') return fail('declined', 'The card was declined.');
        r.o.wallet.balanceCents += i.amountCents;
        r.o.walletEntries.unshift({ id: nid(r.o, 'WAL'), at: stamp(r.o), kind: 'topup', amountCents: i.amountCents, balanceAfterCents: r.o.wallet.balanceCents, note: 'Top-up by card' });
        r.o.payments.unshift({ id: nid(r.o, 'PAY'), at: stamp(r.o), method: 'card', cardLast4: card.last4, amountCents: i.amountCents, status: 'paid', orderId: null, invoiceId: null, note: 'Wallet top-up' });
        return done(`${formatCents(i.amountCents)} added. Balance ${formatCents(r.o.wallet.balanceCents)}.`);
      });
    },

    async setAutoTopUp(on, belowCents, addCents) {
      return act({ label: 'Auto top-up', roles: OWNER, anyState: true }, (r) => {
        if (on && (!(belowCents >= 0) || !(addCents >= 500))) return fail('invalid', 'Choose a refill amount of at least $5.00.');
        r.o.wallet.autoTopUp = { on, belowCents: on ? belowCents : r.o.wallet.autoTopUp.belowCents, addCents: on ? addCents : r.o.wallet.autoTopUp.addCents };
        return done(on ? `Auto top-up on: adds ${formatCents(addCents)} when a charge is not covered.` : 'Auto top-up is off.');
      });
    },

    async setPaySettings(pay) {
      return act({ label: 'Payment settings', roles: OWNER, anyState: true }, (r) => {
        const ok = new Set(['card', 'credits', 'credits_then_card']);
        for (const k of ['renewal', 'seat', 'plan_change', 'addon'] as const) if (!ok.has(pay[k])) return fail('invalid', 'Choose how each charge is paid.');
        r.o.settings.pay = { ...pay };
        return done('Payment settings saved.');
      });
    },

    /* ---- locations */
    async createLocation(i) {
      return act({ label: 'Add location', roles: OWNER }, (r) => {
        if (!i.name.trim()) return fail('invalid', 'Give the location a name.');
        if (r.o.locations.some((l) => l.name.toLowerCase() === i.name.trim().toLowerCase())) return fail('conflict', 'A location with that name exists.');
        const id = nid(r.o, 'loc');
        let adminId = i.adminPersonId;
        if (i.newAdmin) {
          if (!i.newAdmin.name.trim() || !emailOk(i.newAdmin.email)) return fail('invalid', 'The new admin needs a name and a valid e-mail.');
          if (r.o.people.some((p) => p.email.toLowerCase() === i.newAdmin!.email.trim().toLowerCase())) return fail('conflict', 'That e-mail is already in this organization.');
          adminId = nid(r.o, 'p');
          r.o.people.push({ id: adminId, name: i.newAdmin.name.trim(), email: i.newAdmin.email.trim().toLowerCase(), role: 'location_admin', locationId: id, groupId: null });
        } else if (adminId) {
          const p = r.o.people.find((x) => x.id === adminId);
          if (!p) return fail('invalid', 'Choose an existing person as admin.');
          if (p.role === 'agent' || p.role === 'group_admin') {
            p.role = 'location_admin';
            p.locationId = id;
            p.groupId = null;
          }
        }
        r.o.locations.push({ id, name: i.name.trim(), address: i.address.trim(), region: i.region, timezone: i.timezone, adminPersonId: adminId ?? null, active: true });
        return done(`Location ${i.name.trim()} created.`);
      });
    },

    async updateLocation(id, i) {
      return act({ label: 'Edit location', roles: OWNER }, (r) => {
        const l = r.o.locations.find((x) => x.id === id);
        if (!l) return fail('invalid', 'Unknown location.');
        if (i.name !== undefined && !i.name.trim()) return fail('invalid', 'Give the location a name.');
        if (i.name !== undefined) l.name = i.name.trim();
        if (i.address !== undefined) l.address = i.address.trim();
        if (i.region !== undefined) l.region = i.region;
        if (i.timezone !== undefined) l.timezone = i.timezone;
        if (i.adminPersonId !== undefined) {
          if (i.adminPersonId && !r.o.people.some((p) => p.id === i.adminPersonId)) return fail('invalid', 'Choose an existing person as admin.');
          l.adminPersonId = i.adminPersonId;
        }
        return done(`Location ${l.name} saved.`);
      });
    },

    async setLocationActive(id, active) {
      return act({ label: active ? 'Activate location' : 'Deactivate location', roles: OWNER }, (r) => {
        const l = r.o.locations.find((x) => x.id === id);
        if (!l) return fail('invalid', 'Unknown location.');
        if (!active) {
          if (r.o.locations.filter((x) => x.active).length <= 1) return fail('blocked', 'At least one location must stay active.');
          if (r.o.people.some((p) => p.locationId === id && holdsSeat(r.o, p.id))) return fail('blocked', 'Move or revoke the people here first.');
        }
        l.active = active;
        return done(`${l.name} is ${active ? 'active' : 'inactive'}.`);
      });
    },

    /* ---- renewal and cancellation */
    async simulateRenewal() {
      return act({ label: 'Simulate renewal', roles: OWNER, anyState: true }, (r) => {
        const o = r.o;
        const sub = o.subscription!;
        o.today = sub.renewal;
        /* 1. changes that fall due are applied FIRST, so the bill uses the new price. */
        const notes = applyDue(o);
        const changed = notes.length ? ` Applied first: ${notes.join('; ')}.` : '';
        if (sub.cancelAtRenewal) {
          o.org.state = 'suspended';
          for (const s of o.seats) if (s.status === 'assigned' || s.status === 'invited') s.status = 'suspended';
          return done(`The subscription ended on ${fmtDay(sub.renewal)} as you asked. Nothing was charged.${changed}`);
        }
        /* 2. then the renewal is billed under the renewal pay setting. */
        const bill = renewalBill(o);
        if (!bill || bill.unpriced.length) return fail('error', 'A seat on a plan with no price cannot be billed.');
        const nextDay = nextRenewal(sub.renewal, sub.cycle);
        const wasTrial = !!sub.trial;
        const trialBefore = sub.trial;
        sub.trial = null;
        const paid = charge(o, 'renewal',
          'renewal',
          bill.subtotalCents,
          wasTrial ? 'First bill after the free trial' : `${sub.cycle === 'YEARLY' ? 'Annual' : 'Monthly'} renewal`,
          bill.lines.map((l) => ({ label: l.label, qty: l.qty, unitCents: l.unitCents, amountCents: l.amountCents })),
          { period: `${sub.renewal} to ${nextDay}` },
        );
        if (isFail(paid)) {
          sub.trial = trialBefore;
          o.org.state = 'hold';
          o.invoices.unshift({
            id: nid(o, 'INV'),
            at: stamp(o),
            period: `${sub.renewal} to ${nextDay}`,
            lines: bill.lines.map((l) => ({ label: l.label, qty: l.qty, unitCents: l.unitCents, amountCents: l.amountCents })),
            subtotalCents: bill.subtotalCents,
            taxCents: bill.taxCents,
            totalCents: bill.totalCents,
            status: 'failed',
          });
          o.payments.unshift({ id: nid(o, 'PAY'), at: stamp(o), method: 'card', cardLast4: o.cards[0]?.last4 ?? null, amountCents: bill.totalCents, status: 'failed', orderId: null, invoiceId: null, note: paid.message });
          return fail(paid.code, `Renewal failed: ${paid.message} The account is on hold.${changed}`, true);
        }
        sub.trial = null;
        sub.renewal = nextDay;
        o.org.state = 'active';
        return done(`Renewed to ${fmtDay(nextDay)}. ${paid.how}.${changed}`);
      });
    },

    async cancelSubscription(cancel) {
      return act({ label: cancel ? 'Cancel subscription' : 'Keep subscription', roles: OWNER }, (r) => {
        const sub = r.o.subscription!;
        if (sub.cancelAtRenewal === cancel) return fail('invalid', cancel ? 'Already set to end at the renewal.' : 'Not set to end.');
        sub.cancelAtRenewal = cancel;
        return done(cancel ? `The subscription ends on ${fmtDay(sub.renewal)}. Nothing changes before then.` : 'Cancellation undone. The subscription continues.');
      });
    },

    /* ---- sign-up */
    async signUp(i) {
      const existing = Object.values(orgs).find((o) => o.idem[i.idempotencyKey]);
      if (existing) {
        ctx = { orgId: existing.org.id, role: 'owner', personId: existing.org.ownerPersonId };
        /* A repeat call with the same key may carry the number chosen in the last step. */
        const picked = (i.number ?? '').trim();
        if (picked && !existing.activity.some((a) => a.action === 'First number' && a.detail.includes(picked))) {
          log(existing, existing.people[0].name, 'First number', `Chose ${picked} as the first number`);
          persist();
        }
        return { ok: true, message: existing.idem[i.idempotencyKey], snapshot: snapshotOf(existing, ctx) };
      }
      const plan = planOf(i.planUuid);
      if (!plan) return { ok: false, code: 'invalid', message: 'Choose a plan.' };
      if (isSalesLed(plan) || !seatPrice(plan, i.cycle)) return { ok: false, code: 'blocked', message: `${plan.plan_name} is sold through sales.` };
      if (!i.name.trim() || !emailOk(i.email) || !i.company.trim()) return { ok: false, code: 'invalid', message: 'Name, a valid e-mail and a company name are required.' };
      if (!Number.isInteger(i.seats) || i.seats < 1 || i.seats > 500) return { ok: false, code: 'invalid', message: 'Choose between 1 and 500 people.' };
      if (i.trial && !(Number(plan.trial_period) > 0)) return { ok: false, code: 'invalid', message: 'This plan has no free trial.' };
      const promo = (i.promoCode ?? '').trim().toUpperCase();
      /* Demo driver only: one made-up code so the preview can show a promo being applied. Production passes the code to the server. */
      const promoPct = promo ? DEMO_PROMOS[promo] : 0;
      if (promo && !promoPct) return { ok: false, code: 'invalid', message: 'That promo code is not valid.' };
      const today = Object.values(orgs)[0]?.today ?? '2026-10-14';
      const n = Math.max(1000, ...Object.keys(orgs).map((k) => Number(k.replace(/\D/g, '')) || 0)) + 1;
      const id = `org-${n}`;
      const o: OrgRecord = {
        today,
        org: { id, code: `ORG-${n}`, name: i.company.trim(), ownerPersonId: `p-${n}-01`, state: i.trial ? 'trial' : 'active', subscribed: true, taxRate: 0, createdAt: `${today}T09:00:00Z` },
        subscription: null,
        settings: structuredClone(DEFAULT_SETTINGS),
        locations: [{ id: `loc-${n}-01`, name: 'Head office', address: '', region: i.country, timezone: 'UTC', adminPersonId: `p-${n}-01`, active: true }],
        groups: [],
        people: [{ id: `p-${n}-01`, name: i.name.trim(), email: i.email.trim().toLowerCase(), role: 'owner', locationId: `loc-${n}-01`, groupId: null }],
        seats: [],
        heldAddons: [],
        wallet: { balanceCents: 0, autoTopUp: { on: false, belowCents: 2000, addCents: 10000 }, topUpSteps: [5000, 10000, 25000] },
        cards: [{ id: `card-${n}`, brand: 'Visa', last4: '4242', expires: '12/2028', primary: true }],
        orders: [],
        payments: [],
        invoices: [],
        walletEntries: [],
        activity: [],
        salesRequests: [],
        pendingCycle: null,
        schedOrders: {},
        idem: {},
        seq: 100,
      };
      const trial = i.trial ? startTrial(today, o.settings.trialDays) : null;
      const renewal = trial ? trial.firstBill : nextRenewal(today, i.cycle);
      o.subscription = { id: `SUB-${n}`, cycle: i.cycle, renewal, cancelAtRenewal: false, trial, mainPlanUuid: plan.uuid };
      for (let k = 0; k < i.seats; k += 1) {
        o.seats.push({
          id: `seat-${n}-${String(k + 1).padStart(2, '0')}`,
          personId: k === 0 ? o.org.ownerPersonId : null,
          planUuid: plan.uuid,
          status: k === 0 ? 'assigned' : 'unassigned',
          boughtAt: `${today}T09:00:00Z`,
          assignedAt: k === 0 ? `${today}T09:00:00Z` : null,
          invitedEmail: null,
          scheduled: null,
          addonIds: [],
          history: [{ at: `${today}T09:00:00Z`, event: 'Seat bought at sign-up' }],
        });
      }
      const unit = seatPrice(plan, i.cycle)!.periodCents;
      const gross = unit * i.seats;
      const off = trial ? 0 : Math.round((gross * promoPct) / 100);
      const lines = [{ label: plan.plan_name, qty: i.seats, unitCents: unit, amountCents: gross }];
      if (off > 0) lines.push({ label: `Promo ${promo} (${promoPct}% off)`, qty: 1, unitCents: -off, amountCents: -off });
      const paid = charge(o, 'renewal', 'subscription', gross - off, `Subscription: ${i.seats} x ${plan.plan_name}`, lines, { source: 'card', period: `${today} to ${renewal}`, monthlyCents: Math.round((gross - off) / cycleMonths(i.cycle)) });
      if (isFail(paid)) return { ok: false, code: paid.code, message: paid.message };
      log(o, o.people[0].name, 'Sign up', `${o.org.name} signed up on ${plan.plan_name}`);
      if ((i.number ?? '').trim()) log(o, o.people[0].name, 'First number', `Chose ${i.number!.trim()} as the first number`);
      const msg = trial ? `Welcome. Your free trial runs until ${fmtDay(trial.end)}; the first bill is ${fmtDay(trial.firstBill)}.` : `Welcome. ${paid.how}.${off > 0 ? ` Promo ${promo} took ${formatCents(off)} off.` : ''}`;
      o.idem[i.idempotencyKey] = msg;
      orgs[id] = o;
      ctx = { orgId: id, role: 'owner', personId: o.org.ownerPersonId };
      persist();
      return { ok: true, message: msg, snapshot: snapshotOf(o, ctx) };
    },

    /* ---- Super Admin */
    async organizations() {
      return Object.values(orgs).map((o) => snapshotOf(o, { orgId: o.org.id, role: 'super_admin', personId: null }));
    },

    /* ---- driver controls */
    getContext: () => ({ ...ctx }),
    setContext(c) {
      const next = { ...ctx, ...c };
      if (!orgs[next.orgId]) return;
      if (c.orgId && c.orgId !== ctx.orgId && c.personId === undefined) next.personId = null;
      ctx = next;
      persist();
    },
    organizationList: () => Object.values(orgs).map((o) => ({ id: o.org.id, name: o.org.name, code: o.org.code, subscribed: o.org.subscribed })),
    peopleFor: (orgId) => structuredClone((orgs[orgId ?? ctx.orgId] ?? { people: [] }).people),
    reset() {
      seed();
      persist();
    },
    setAccountState(state) {
      const o = orgs[ctx.orgId];
      if (!o) return;
      o.org.state = state;
      if (state === 'trial' && o.subscription && !o.subscription.trial) {
        const trial = startTrial(o.today, o.settings.trialDays);
        o.subscription.trial = trial;
        o.subscription.renewal = trial.firstBill;
      } else if (state !== 'trial' && o.subscription?.trial) {
        o.subscription.trial = null;
      }
      persist();
    },
    setToday(day) {
      parseDay(day);
      for (const o of Object.values(orgs)) o.today = day;
      persist();
    },
  };
  return api;
};
