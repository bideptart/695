/* Licensing: the data the screens and the server exchange.

   One file so the screens, the in-memory demo driver and the server patch all
   agree. Money is integer CENTS. Dates are UTC days, YYYY-MM-DD; moments are ISO
   timestamps. Plans are the server's own records (`PricingPlan`, /api/plan/list):
   no price is ever copied into this model, only the plan's uuid. */

import type { Cycle, PaySource, PricingPlan, UpgradeChargeMode } from './rules';

export type { Cycle, PaySource, PricingPlan, UpgradeChargeMode };

export type Role = 'owner' | 'location_admin' | 'group_admin' | 'agent' | 'super_admin';
/* The plan-expiry lifecycle (docs/LICENSING-CONTRACT.md §5b): hold = past due
   (everything works), restricted = day 7 (or a trial that ended), suspended =
   day 30, closed = day 60 and after (numbers quarantined, then released). */
export type AccountState = 'active' | 'trial' | 'hold' | 'restricted' | 'suspended' | 'closed';

export interface LifecycleView {
  state: string;
  dueDate: string | null;
  day: number | null;
  next: { state: string; on: string } | null;
  exempt: boolean;
  graceExtensionDays: number;
  exportOffered: boolean;
  settings: { noticeDays: number[]; pastDueGraceDays: number; suspendDay: number; closeDay: number; releaseDay: number; trialNumbersDay: number; trialDataDay: number } | null;
}
export type SeatStatus = 'assigned' | 'invited' | 'unassigned' | 'revoked' | 'suspended';

export interface Location {
  id: string;
  name: string;
  address: string;
  region: string;
  timezone: string;
  adminPersonId: string | null;
  active: boolean;
}

export interface Group {
  id: string;
  locationId: string;
  name: string;
}

export interface Person {
  id: string;
  name: string;
  email: string;
  role: Exclude<Role, 'super_admin'>;
  locationId: string;
  groupId: string | null;
}

export interface ScheduledPlanChange {
  toPlanUuid: string;
  effective: string;
  requestedBy: string;
  requestedAt: string;
}

/* One licence. The seat belongs to the organization; the person holds it. */
export interface Seat {
  id: string;
  personId: string | null;
  planUuid: string;
  status: SeatStatus;
  boughtAt: string;
  assignedAt: string | null;
  /* An invitation holds the seat until it is accepted. */
  invitedEmail: string | null;
  scheduled: ScheduledPlanChange | null;
  /* Add-on ids this person holds through the seat. */
  addonIds: string[];
  history: { at: string; event: string }[];
}

/* A row of the server's add-on catalogue, as /api/company-addon/catalogue
   returns it, with the plan overrides folded in for the organization's plans. */
export interface AddonCatalogueItem {
  id: string;
  name: string;
  description: string;
  per: 'user' | 'number' | 'account';
  priceCents: number | null;
  /* True when the price was removed for a role that may not see prices: a missing
     price then means "hidden", not "sold by Sales". */
  priceHidden?: boolean;
  setupFeeCents: number;
  purchasable: boolean;
  reason: string | null;
  maxQty: number;
  /* plan uuid -> override */
  overrides: Record<string, { state: 'ADD_ON' | 'INCLUDED' | 'NOT_AVAILABLE'; overridePriceCents: number | null }>;
}

export interface HeldAddon {
  addonId: string;
  qty: number;
  assignedPersonIds: string[];
  startsAt: string;
}

export interface Wallet {
  balanceCents: number;
  autoTopUp: { on: boolean; belowCents: number; addCents: number };
  topUpSteps: number[];
}

export interface CardOnFile {
  id: string;
  brand: string;
  last4: string;
  expires: string;
  primary: boolean;
}

export interface Trial {
  start: string;
  end: string;
  firstBill: string;
}

export interface Subscription {
  id: string;
  cycle: Cycle;
  /* The single renewal day of every seat. */
  renewal: string;
  cancelAtRenewal: boolean;
  trial: Trial | null;
  /* The owner's own plan. */
  mainPlanUuid: string;
}

export interface Organization {
  id: string;
  code: string;
  name: string;
  ownerPersonId: string;
  state: AccountState;
  subscribed: boolean;
  taxRate: number;
  createdAt: string;
}

export interface LicensingSettings {
  upgradeCharge: UpgradeChargeMode;
  pay: Record<'renewal' | 'seat' | 'plan_change' | 'addon', PaySource>;
  trialDays: number;
  /* Plans a trial may start on: plans.trial_period > 0 (as live sign-up). */
  trialPlanUuids: string[];
}

export type EntryKind = 'subscription' | 'seats' | 'plan_change' | 'addon' | 'topup' | 'renewal';
export type PaymentStatus = 'paid' | 'pending' | 'failed' | 'refunded';

/* Where a billing record comes from. 'licensing': the licensing_* tables.
   'billings': the company's existing billings table (its real history before
   and beside licensing - plan purchases and renewals, licences, add-ons,
   numbers, wallet refills), mapped read only by the server
   (licensing/lib/billingHistory.js). Absent = licensing (older servers). */
export type RecordSource = 'licensing' | 'billings';

export interface Order {
  id: string;
  at: string;
  kind: EntryKind;
  summary: string;
  amountCents: number | null;
  /* What the order adds to (or takes off) the monthly bill; null when it does not change it. */
  monthlyEffectCents?: number | null;
  status: 'completed' | 'scheduled' | 'requested' | 'cancelled';
  source?: RecordSource;
  /* What the bill was, in words, for a 'billings' order ("Plan renewal",
     "Phone number", "Storage"...). The Type column shows it before KIND_LABEL. */
  typeLabel?: string;
  /* billings.bill_no of a 'billings' record. */
  billNo?: string | null;
}

export interface Payment {
  id: string;
  at: string;
  method: 'card' | 'credits' | 'credits_and_card';
  cardLast4: string | null;
  amountCents: number;
  status: PaymentStatus;
  orderId: string | null;
  invoiceId: string | null;
  note: string;
  source?: RecordSource;
  /* The day the money was taken (YYYY-MM-DD), when it was. */
  paidAt?: string | null;
  /* The way it was paid when it is not card/credits ("PayPal", "Voucher"...). */
  methodLabel?: string | null;
  refundedCents?: number;
  billNo?: string | null;
}

export interface Invoice {
  id: string;
  at: string;
  period: string;
  lines: { label: string; qty: number; unitCents: number; amountCents: number }[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  status: 'paid' | 'due' | 'failed' | 'void';
  /* Invoice number (licensing: LI-…; billings: bill_no). */
  number?: string;
  source?: RecordSource;
  /* The day it was paid (YYYY-MM-DD), null when not paid. */
  paidAt?: string | null;
  typeLabel?: string;
  refundedCents?: number;
  billNo?: string | null;
}

export interface WalletEntry {
  id: string;
  at: string;
  kind: 'topup' | 'charge' | 'refund';
  amountCents: number;
  balanceAfterCents: number;
  note: string;
}

export interface ActivityEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
  result: 'done' | 'blocked' | 'failed';
}

export interface SalesRequest {
  id: string;
  at: string;
  planUuid: string;
  note: string;
  status: 'requested' | 'replied';
}

/* Everything one organization's Licensing screens read, scoped to the caller's
   role: a Location Admin's snapshot has only their location and no prices. */
export interface LicensingSnapshot {
  today: string;
  me: { personId: string; role: Role };
  org: Organization;
  subscription: Subscription | null;
  settings: LicensingSettings;
  plans: PricingPlan[];
  locations: Location[];
  groups: Group[];
  people: Person[];
  seats: Seat[];
  addonCatalogue: AddonCatalogueItem[];
  heldAddons: HeldAddon[];
  wallet: Wallet;
  cards: CardOnFile[];
  orders: Order[];
  payments: Payment[];
  invoices: Invoice[];
  walletEntries: WalletEntry[];
  activity: ActivityEntry[];
  salesRequests: SalesRequest[];
  /* Where the company is in the plan-expiry lifecycle (server; owner and super
     admin see the dates, others only the state). Absent on the demo driver. */
  lifecycle?: LifecycleView | null;
  /* Money is hidden for roles that may not see prices; the server omits it. */
  showPrices: boolean;
}

/* ----------------------------------------------------------- actions */

export interface MoneyResult {
  /* Id that makes the call safe to repeat: the same key never charges twice. */
  idempotencyKey: string;
  /* How the person chose to pay on the screen: the wallet or the card on file. Absent: the company's saved setting. */
  payWith?: 'credits' | 'card';
  /* With payWith 'card': which saved card (its payment-method id). Absent: the default card. */
  payCardId?: string;
}

export interface InviteInput extends MoneyResult {
  people: { name: string; email: string }[];
  role: Person['role'];
  locationId: string;
  groupId: string | null;
  planUuid: string;
}

export interface BuySeatsInput extends MoneyResult {
  planUuid: string;
  qty: number;
}

export interface ChangePersonPlanInput extends MoneyResult {
  seatId: string;
  toPlanUuid: string;
  when: 'now' | 'renewal';
}

export interface ChangeOwnPlanInput extends MoneyResult {
  toPlanUuid: string;
  when: 'now' | 'renewal';
  cycle: Cycle;
}

export interface AddonBuyInput extends MoneyResult {
  addonId: string;
  qty: number;
}

export interface AssignAddonInput {
  addonId: string;
  personIds: string[];
}

export interface TopUpInput extends MoneyResult {
  amountCents: number;
}

export interface LocationInput {
  name: string;
  address: string;
  /* sites.city / country / postal_code are NOT NULL on the server: city
     defaults to 'Unknown', country to the company's country, postal code to ''. */
  city?: string;
  country?: string;
  postalCode?: string;
  region: string;
  timezone: string;
  adminPersonId: string | null;
  newAdmin?: { name: string; email: string };
}

export interface SignUpInput extends MoneyResult {
  name: string;
  email: string;
  company: string;
  country: string;
  size: string;
  planUuid: string;
  cycle: Cycle;
  seats: number;
  trial: boolean;
  promoCode: string;
  /** The first phone number chosen in the last sign-up step, if any. Optional. */
  number?: string;
}

export type ActionResult = { ok: true; message: string; snapshot: LicensingSnapshot } | { ok: false; message: string; code: 'short_credits' | 'declined' | 'blocked' | 'invalid' | 'conflict' | 'error' };

/* The one interface the screens use. `httpApi` talks to default-api;
   `memoryApi` is a self-contained driver on the same rules for tests and
   previews. Both must give the same answers for the same input. */
export interface LicensingApi {
  load(orgId?: string): Promise<LicensingSnapshot>;

  invite(i: InviteInput): Promise<ActionResult>;
  resendInvite(seatId: string): Promise<ActionResult>;
  revokeInvite(seatId: string): Promise<ActionResult>;
  acceptInvite(seatId: string): Promise<ActionResult>;

  buySeats(i: BuySeatsInput): Promise<ActionResult>;
  assignSeat(seatId: string, personId: string): Promise<ActionResult>;
  revokeSeat(seatId: string): Promise<ActionResult>;
  reassignSeat(seatId: string, toPersonId: string): Promise<ActionResult>;
  /* Suspend a person's licence (keeps the seat, ends access) or reactivate it. */
  setSeatStatus(seatId: string, status: 'assigned' | 'suspended'): Promise<ActionResult>;
  setPersonRole(personId: string, role: Person['role']): Promise<ActionResult>;

  changePersonPlan(i: ChangePersonPlanInput): Promise<ActionResult>;
  cancelScheduledChange(seatId: string): Promise<ActionResult>;
  changeOwnPlan(i: ChangeOwnPlanInput): Promise<ActionResult>;
  talkToSales(planUuid: string, note: string): Promise<ActionResult>;

  buyAddon(i: AddonBuyInput): Promise<ActionResult>;
  assignAddon(i: AssignAddonInput): Promise<ActionResult>;

  topUp(i: TopUpInput): Promise<ActionResult>;
  setAutoTopUp(on: boolean, belowCents: number, addCents: number): Promise<ActionResult>;
  setPaySettings(pay: LicensingSettings['pay']): Promise<ActionResult>;

  createLocation(i: LocationInput): Promise<ActionResult>;
  updateLocation(id: string, i: Partial<LocationInput>): Promise<ActionResult>;
  setLocationActive(id: string, active: boolean): Promise<ActionResult>;

  simulateRenewal(): Promise<ActionResult>;
  cancelSubscription(cancel: boolean): Promise<ActionResult>;

  signUp(i: SignUpInput): Promise<ActionResult>;
}

/* Super Admin: read only, across every organization. */
export interface SuperAdminApi {
  organizations(): Promise<LicensingSnapshot[]>;
}
