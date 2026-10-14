/* Stripe test / live, per company: what the back office asks for, where to find
 * it, and how to read what the server says. No React, no requests.
 *
 * The server (apply-stripe-modes.sh, docs/STRIPE-MODES.md version 2) keeps a
 * test and a live key set per organisation, a default mode for NEW companies,
 * and a mode per company. The checks here mirror its own
 * (helpers/stripeModes.js), so a value is refused before it is sent; the
 * server checks again, and with Stripe.
 */

export type Mode = "test" | "live";
export const MODES: Mode[] = ["test", "live"];
export const MODE_WORD: Record<Mode, string> = { test: "Test", live: "Live" };

export const STRIPE_LINKS = {
  keys: { test: "https://dashboard.stripe.com/test/apikeys", live: "https://dashboard.stripe.com/apikeys" } as Record<Mode, string>,
  webhooks: { test: "https://dashboard.stripe.com/test/webhooks", live: "https://dashboard.stripe.com/webhooks" } as Record<Mode, string>,
  keysDoc: "https://docs.stripe.com/keys",
  restrictedKeysDoc: "https://docs.stripe.com/keys/restricted-api-keys",
  webhooksDoc: "https://docs.stripe.com/webhooks",
  testCards: "https://docs.stripe.com/testing",
  goLive: "https://docs.stripe.com/get-started/checklist/go-live",
} as const;

/** The events the platform's webhook must receive, in both modes. */
export const WEBHOOK_EVENTS = [
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "payment_intent.amount_capturable_updated",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
  "charge.dispute.funds_withdrawn",
  "charge.dispute.funds_reinstated",
];

export const SETUP_STEPS = (mode: Mode): { title: string; body: string; link?: { href: string; label: string } }[] => [
  {
    title: `Copy the ${mode} API keys`,
    body:
      mode === "test"
        ? "In Stripe, switch the dashboard to Test mode (or a sandbox) › Developers › API keys. Copy the Publishable key (pk_test_…) and reveal the Secret key (sk_test_…)."
        : "In Stripe, with Test mode OFF › Developers › API keys. Copy the Publishable key (pk_live_…) and reveal the Secret key (sk_live_…). A restricted key (rk_live_…) also works if it may read Account and use PaymentIntents, Customers, PaymentMethods, Checkout and Refunds.",
    link: { href: STRIPE_LINKS.keys[mode], label: `Open ${mode} API keys` },
  },
  {
    title: "Add the webhook",
    body: `Developers › Webhooks › Add endpoint, in ${mode} mode. Paste the webhook URL below, choose the ${WEBHOOK_EVENTS.length} events listed, and save. Then open the endpoint and reveal its Signing secret (whsec_…). Test and live each have their own signing secret.`,
    link: { href: STRIPE_LINKS.webhooks[mode], label: `Open ${mode} webhooks` },
  },
  {
    title: "Save here",
    body: "The keys are checked with Stripe before anything is saved: both must be of this mode and from the same account, and Stripe must accept them. A warning says if the webhook is missing or lacks events.",
  },
  ...(mode === "live"
    ? [{ title: "Before any company goes live", body: "Work through Stripe's go-live checklist.", link: { href: STRIPE_LINKS.goLive, label: "Go-live checklist" } }]
    : [{ title: "Test cards", body: "In test mode use Stripe's test cards, such as 4242 4242 4242 4242 with any future date and any CVC.", link: { href: STRIPE_LINKS.testCards, label: "Stripe test cards" } }]),
];

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : value === null || value === undefined ? "" : String(value).trim());
const looksLikeUrl = (value: string) => /^(https?:)?\/\//i.test(value) || /^[\w-]+(\.[\w-]+)+\//.test(value);

export const keyFacts = (value: unknown): { kind: "publishable" | "secret" | "restricted" | "webhook" | null; mode: Mode | null; account: string | null } => {
  const key = text(value);
  const match = /^(pk|sk|rk)_(test|live)_([0-9A-Za-z]+)$/.exec(key);
  if (match) return { kind: match[1] === "pk" ? "publishable" : match[1] === "sk" ? "secret" : "restricted", mode: match[2] as Mode, account: match[3].slice(0, 16) };
  if (/^whsec_[0-9A-Za-z]+$/.test(key)) return { kind: "webhook", mode: null, account: null };
  return { kind: null, mode: null, account: null };
};

export interface KeyForm {
  account_name: string;
  publish_key: string;
  secret_key: string;
  webhook_secret: string;
}
export type KeyField = keyof KeyForm;

/** Why a typed value cannot be right for this mode, or "". Empty is not a problem (it keeps what is saved). */
export const fieldProblem = (mode: Mode, field: KeyField, value: unknown): string => {
  const v = text(value);
  if (!v) return "";
  if (looksLikeUrl(v)) return field === "webhook_secret" ? "That is a web address. The signing secret starts with whsec_." : "That is a web address, not a key.";
  const facts = keyFacts(v);
  if (field === "publish_key") {
    if (facts.kind !== "publishable") return `A publishable key starts with pk_${mode}_.`;
    if (facts.mode !== mode) return `That is a ${facts.mode} key. The ${mode} keys need pk_${mode}_.`;
  }
  if (field === "secret_key") {
    if (facts.kind !== "secret" && facts.kind !== "restricted") return `A secret key starts with sk_${mode}_ (or a restricted key with rk_${mode}_).`;
    if (facts.mode !== mode) return `That is a ${facts.mode} key. The ${mode} keys need sk_${mode}_ or rk_${mode}_.`;
  }
  if (field === "webhook_secret" && facts.kind !== "webhook") return "A signing secret starts with whsec_.";
  if (field === "account_name" && v.length > 120) return "The account name is too long.";
  return "";
};

export interface MaskedSet {
  mode: Mode;
  complete: boolean;
  accountName: string;
  accountId: string;
  publishKey: { set: boolean; last4: string };
  secretKey: { set: boolean; last4: string; kind: string };
  webhookSecret: { set: boolean; last4: string };
  savedAt: string | null;
  savedBy: string | null;
  fromActive: boolean;
}

export interface OrgStripe {
  uuid: string;
  site: string;
  defaultMode: Mode | null;
  defaultModeSet: boolean;
  sets: Record<Mode, MaskedSet>;
  companies: { test: number; live: number; unset: number };
  webhookUrl: string | null;
}

type Loose = Record<string, unknown>;
const field = (from: unknown, key: string): unknown => (from && typeof from === "object" ? (from as Loose)[key] : undefined);
const resultOf = (body: unknown): Loose | null => {
  const result = field(field(body, "data"), "result");
  return result && typeof result === "object" ? (result as Loose) : null;
};
const modeOf = (value: unknown): Mode | null => (value === "test" || value === "live" ? value : null);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

const readSet = (mode: Mode, raw: unknown): MaskedSet => ({
  mode,
  complete: field(raw, "complete") === true,
  accountName: text(field(raw, "account_name")),
  accountId: text(field(raw, "account_id")),
  publishKey: { set: field(field(raw, "publish_key"), "set") === true, last4: text(field(field(raw, "publish_key"), "last4")) },
  secretKey: { set: field(field(raw, "secret_key"), "set") === true, last4: text(field(field(raw, "secret_key"), "last4")), kind: text(field(field(raw, "secret_key"), "kind")) },
  webhookSecret: { set: field(field(raw, "webhook_secret"), "set") === true, last4: text(field(field(raw, "webhook_secret"), "last4")) },
  savedAt: text(field(raw, "saved_at")) || null,
  savedBy: text(field(raw, "saved_by")) || null,
  fromActive: field(raw, "from_active") === true,
});

/** POST admin/stripe-modes/organisation (or the `organisation` inside a keys answer), or null. */
export const readOrganisation = (body: unknown): OrgStripe | null => {
  let result = resultOf(body);
  if (result && field(result, "organisation")) result = field(result, "organisation") as Loose;
  if (!result || !field(result, "sets")) return null;
  const sets = field(result, "sets");
  const companies = field(result, "companies");
  return {
    uuid: text(result.uuid),
    site: text(result.site),
    defaultMode: modeOf(result.default_mode),
    defaultModeSet: result.default_mode_set === true,
    sets: { test: readSet("test", field(sets, "test")), live: readSet("live", field(sets, "live")) },
    companies: { test: count(field(companies, "test")), live: count(field(companies, "live")), unset: count(field(companies, "unset")) },
    webhookUrl: text(result.webhook_url) || null,
  };
};

export interface Warning {
  code: string;
  text: string;
  needsConsent?: boolean;
}
const readWarnings = (raw: unknown): Warning[] =>
  Array.isArray(raw) ? raw.map((w) => ({ code: text(field(w, "code")), text: text(field(w, "text")), needsConsent: field(w, "needsConsent") === true })).filter((w) => w.text) : [];

/** The warnings a keys save answered with. */
export const readKeyWarnings = (body: unknown): Warning[] => readWarnings(field(resultOf(body), "warnings"));

export interface CompanyModeRow {
  uuid: string;
  name: string;
  planStatus: string | null;
  createdAt: string | null;
  mode: Mode | null;
  followsDefault: boolean;
  hasCustomer: boolean;
  cards: number;
  parkedCards: number;
  extraStorageGb: number;
  autoRechargeUsers: number;
  firstUserEmail: string | null;
}

export interface CompanyModePage {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  defaultMode: Mode | null;
  rows: CompanyModeRow[];
}

export const readCompanies = (body: unknown): CompanyModePage | null => {
  const result = resultOf(body);
  if (!result || !Array.isArray(result.rows)) return null;
  return {
    page: count(result.page) || 1,
    limit: count(result.limit) || 25,
    total: count(result.total),
    totalPages: count(result.totalPages),
    defaultMode: modeOf(result.default_mode),
    rows: (result.rows as unknown[]).map((r) => ({
      uuid: text(field(r, "uuid")),
      name: text(field(r, "name")),
      planStatus: text(field(r, "plan_status")) || null,
      createdAt: text(field(r, "created_at")) || null,
      mode: modeOf(field(r, "mode")),
      followsDefault: field(r, "follows_default") === true,
      hasCustomer: field(r, "has_customer") === true,
      cards: count(field(r, "cards")),
      parkedCards: count(field(r, "parked_cards")),
      extraStorageGb: count(field(r, "extra_storage_gb")),
      autoRechargeUsers: count(field(r, "auto_recharge_users")),
      firstUserEmail: text(field(r, "first_user_email")) || null,
    })),
  };
};

export interface PreviewRow {
  companyUuid: string;
  name: string;
  from: Mode | null;
  to: Mode;
  unchanged: boolean;
  warnings: Warning[];
  blocked: string;
  cardsNow: number;
  cardsAfter: number;
  customerAfter: boolean;
  problem: string;
}

export const readPreview = (body: unknown): PreviewRow[] => {
  const result = resultOf(body);
  if (!result || !Array.isArray(result.rows)) return [];
  return (result.rows as unknown[]).map((r) => ({
    companyUuid: text(field(r, "company_uuid")),
    name: text(field(r, "name")),
    from: modeOf(field(r, "from")),
    to: (modeOf(field(r, "to")) || modeOf(result.mode) || "test") as Mode,
    unchanged: field(r, "unchanged") === true,
    warnings: readWarnings(field(r, "warnings")),
    blocked: text(field(r, "blocked")),
    cardsNow: count(field(r, "cards_now")),
    cardsAfter: count(field(r, "cards_after")),
    customerAfter: field(r, "customer_after") === true,
    problem: text(field(r, "problem")),
  }));
};

export interface SwitchResult {
  companyUuid: string;
  name: string;
  done: boolean;
  unchanged: boolean;
  problem: string;
  needsConsent: boolean;
  cardsParked: number;
  cardsRestored: number;
}

export const readSwitch = (body: unknown): SwitchResult[] => {
  const result = resultOf(body);
  if (!result || !Array.isArray(result.results)) return [];
  return (result.results as unknown[]).map((r) => ({
    companyUuid: text(field(r, "company_uuid")),
    name: text(field(r, "name")),
    done: field(r, "done") === true,
    unchanged: field(r, "unchanged") === true,
    problem: text(field(r, "problem")),
    needsConsent: field(r, "needs_consent") === true,
    cardsParked: count(field(r, "cards_parked")),
    cardsRestored: count(field(r, "cards_restored")),
  }));
};

export interface HistoryRow {
  at: string;
  action: string;
  mode: string | null;
  from: string | null;
  to: string | null;
  companyName: string | null;
  by: string | null;
  reason: string | null;
  detail: string;
}

const ACTION_WORDS: Record<string, string> = {
  "keys.saved": "Keys saved",
  "keys.refused": "Keys refused",
  "default.changed": "Default changed",
  "company.switched": "Company switched",
  "switch.refused": "Switch refused",
};

export const readHistory = (body: unknown): HistoryRow[] => {
  const rows = field(resultOf(body), "rows");
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    const detail = field(r, "detail");
    const action = text(field(r, "action"));
    let said = "";
    if (action === "switch.refused") said = text(field(detail, "problem"));
    else if (action === "company.switched") said = `${count(field(detail, "cards_parked"))} card(s) parked, ${count(field(detail, "cards_restored"))} brought back`;
    else if (action === "default.changed") said = `${text(field(detail, "scope")) === "all" ? "New and existing companies" : "New companies only"}; ${count(field(detail, "pinned_to_old_default"))} kept in the old mode`;
    else if (action === "keys.refused") said = "Refused before saving";
    return {
      at: text(field(r, "at")),
      action: ACTION_WORDS[action] || action,
      mode: text(field(r, "mode")) || null,
      from: text(field(r, "from")) || null,
      to: text(field(r, "to")) || null,
      companyName: text(field(r, "company_name")) || null,
      by: text(field(r, "by")) || null,
      reason: text(field(r, "reason")) || null,
      detail: said,
    };
  });
};

/** What a keys save sends, and why it cannot be sent yet. Empty fields keep what is saved. */
export const planKeys = (mode: Mode, form: KeyForm, saved: MaskedSet): { body: Record<string, string> | null; problems: Partial<Record<KeyField, string>>; why: string } => {
  const problems: Partial<Record<KeyField, string>> = {};
  for (const name of ["account_name", "publish_key", "secret_key", "webhook_secret"] as KeyField[]) {
    const why = fieldProblem(mode, name, form[name]);
    if (why) problems[name] = why;
  }
  const has = (name: KeyField, savedFlag: boolean) => Boolean(text(form[name])) || savedFlag;
  if (!problems.publish_key && !has("publish_key", saved.publishKey.set)) problems.publish_key = `The ${mode} keys need the publishable key.`;
  if (!problems.secret_key && !has("secret_key", saved.secretKey.set)) problems.secret_key = `The ${mode} keys need the secret key.`;
  if (!problems.webhook_secret && !has("webhook_secret", saved.webhookSecret.set)) problems.webhook_secret = `The ${mode} keys need the webhook signing secret.`;
  const pk = keyFacts(form.publish_key);
  const sk = keyFacts(form.secret_key);
  if (!problems.secret_key && pk.account && sk.account && pk.account !== sk.account) problems.secret_key = "The publishable and secret keys come from different Stripe accounts.";
  const first = Object.values(problems)[0];
  if (first) return { body: null, problems, why: first };
  const body: Record<string, string> = {};
  for (const name of ["account_name", "publish_key", "secret_key", "webhook_secret"] as KeyField[]) if (text(form[name])) body[name] = text(form[name]);
  if (!Object.keys(body).length) return { body: null, problems, why: "Nothing has changed yet." };
  return { body, problems, why: "" };
};

/** Why a guarded action (switching companies, changing the default) cannot be sent yet, or "". */
export const guardWhy = (mode: Mode, { confirm, reason, password, needPassword }: { confirm: string; reason: string; password: string; needPassword: boolean }): string => {
  if (text(confirm).toUpperCase() !== mode.toUpperCase()) return `Type ${mode.toUpperCase()} to confirm.`;
  if (text(reason).length < 10) return "Give a reason of at least 10 characters; it is kept in the history.";
  if (needPassword && !text(password)) return "Your password is needed again for this.";
  return "";
};

/** A list of company uuids, in batches the server takes at once. */
export const batches = <T,>(items: T[], size = 25): T[][] => {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
};

/** The query keys the Stripe mode screens share, so a switch refreshes all of them. */
export const STRIPE_MODE_KEYS = {
  org: (uuid: string) => ["stripeModeOrg", uuid],
  companies: (uuid: string) => ["stripeModeCompanies", uuid],
  history: (uuid: string) => ["stripeModeHistory", uuid],
};


export interface Guard {
  confirm: string;
  reason: string;
  password: string;
}

