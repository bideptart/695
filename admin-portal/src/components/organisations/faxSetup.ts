/* An organisation's fax (Telnyx) settings: what to ask for, where to find it,
 * and how to read what the server says. No React, no requests.
 *
 * Fax needs three things from the organisation's Telnyx account:
 *   - an API v2 key ("KEY…"), kept encrypted by the server;
 *   - the Fax Application ID (digits), the app the fax numbers are assigned to;
 *   - the account's webhook public key, so fax events can be proven to come
 *     from Telnyx. It may instead be set once for the whole server.
 * and one thing set in Telnyx: the Fax Application's webhook addresses.
 *
 * The checks here mirror the server's (helpers/orgTelnyx.js in
 * server/services-104/org-telnyx), so a value is refused before it is sent.
 */

export const TELNYX_LINKS = {
  apiKeys: "https://portal.telnyx.com/#/app/api-keys",
  publicKey: "https://portal.telnyx.com/#/api-keys/public-key",
  faxApps: "https://portal.telnyx.com/#/call-control/fax",
  searchNumbers: "https://portal.telnyx.com/#/app/numbers/search-numbers",
  myNumbers: "https://portal.telnyx.com/#/app/numbers/my-numbers",
  outboundProfiles: "https://portal.telnyx.com/#/app/outbound-profiles",
  faxQuickstart: "https://developers.telnyx.com/docs/programmable-fax/quickstart",
  faxWebhooks: "https://developers.telnyx.com/docs/programmable-fax/receiving-webhooks",
} as const;

/** The setup, in the order it is done. */
export const FAX_SETUP_STEPS: { title: string; body: string; link?: { href: string; label: string } }[] = [
  {
    title: "Create an API key",
    body: "In the Telnyx portal, Account settings › Keys & Credentials › API Keys › Create API Key. Copy it at once: Telnyx shows it only once. It starts with KEY.",
    link: { href: TELNYX_LINKS.apiKeys, label: "Open API Keys" },
  },
  {
    title: "Create a Fax Application",
    body: "Voice › Programmable Fax › Add New App. Give it a name, paste the two webhook addresses below into Webhook URL and Failover URL, and choose an outbound voice profile so faxes can be sent. Save, then copy the app's ID.",
    link: { href: TELNYX_LINKS.faxApps, label: "Open Programmable Fax" },
  },
  {
    title: "Copy the webhook public key",
    body: "Account settings › Keys & Credentials › Public Key. It is the 44-character text that proves fax events come from Telnyx.",
    link: { href: TELNYX_LINKS.publicKey, label: "Open Public Key" },
  },
  {
    title: "Fax numbers",
    body: "Numbers bought through this platform are added to the Fax Application for you. A number bought in the Telnyx portal must be assigned to the Fax Application there (My Numbers › the number › Connection or App).",
    link: { href: TELNYX_LINKS.myNumbers, label: "Open My Numbers" },
  },
  {
    title: "Save here, then Check with Telnyx",
    body: "The check asks Telnyx whether the key works, the app exists, and where it sends its events.",
  },
];

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : value === null || value === undefined ? "" : String(value).trim());
const looksLikeUrl = (value: string) => /^(https?:)?\/\//i.test(value) || /^[\w-]+(\.[\w-]+)+\//.test(value);

/** Why an API key cannot be right, or "" when it can (or is empty). */
export const apiKeyProblem = (value: unknown): string => {
  const key = text(value);
  if (!key) return "";
  if (looksLikeUrl(key)) return "That is a web address, not an API key.";
  if (/\s/.test(key)) return "An API key has no spaces in it.";
  if (!/^KEY[0-9A-Za-z_-]{20,}$/.test(key)) return "A Telnyx API v2 key starts with KEY and is about 58 characters long. API v1 keys are not used for fax.";
  return "";
};

/** Why a Fax Application ID cannot be right, or "" when it can (or is empty). */
export const connectionIdProblem = (value: unknown): string => {
  const id = text(value);
  if (!id) return "";
  if (looksLikeUrl(id)) return "That is a web address. The Fax Application ID is the number shown for the app.";
  if (!/^\d{6,32}$/.test(id)) return "A Fax Application ID is digits only (Telnyx shows about 19).";
  return "";
};

/** Why a webhook public key cannot be right, or "" when it can (or is empty). The server checks it fully. */
export const publicKeyProblem = (value: unknown): string => {
  const key = text(value);
  if (!key) return "";
  if (looksLikeUrl(key)) return "That is a web address. The public key is the 44-character text under Public Key.";
  if (/^KEY/.test(key)) return "That is an API key. The webhook public key is a different value.";
  if (key.includes("BEGIN PUBLIC KEY")) return "";
  if (!/^[A-Za-z0-9+/]{42,43}={0,2}$/.test(key)) return "A Telnyx webhook public key is 44 characters of letters, digits, + and / (ending in =).";
  return "";
};

export interface FaxForm {
  apiKey: string;
  connectionId: string;
  publicKey: string;
  clearPublicKey: boolean;
}

export interface FaxStatus {
  apiKey: { set: boolean; readable: boolean | null; last4: string; looksRight: boolean | null };
  connectionId: string;
  publicKey: {
    organisation: { set: boolean; last6: string; valid: boolean | null };
    server: { set: boolean; last6: string; valid: boolean | null };
  };
  webhookMode: "enforce" | "observe";
  webhookUrls: { inbound: string; failover: string } | null;
  ready: boolean;
  missing: string[];
}

const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
type Loose = Record<string, unknown>;
const field = (from: unknown, key: string): unknown => (from && typeof from === "object" ? (from as Loose)[key] : undefined);
const resultOf = (body: unknown): Loose | null => {
  const result = field(field(body, "data"), "result");
  return result && typeof result === "object" ? (result as Loose) : null;
};

/** The status the server sent (POST admin/organisation/telnyx-status), or null when it is not that shape. */
export const readStatus = (body: unknown): FaxStatus | null => {
  const result = resultOf(body);
  if (!result || !field(result, "api_key") || !field(result, "public_key")) return null;
  const apiKey = field(result, "api_key");
  const publicKey = field(result, "public_key");
  const urls = field(result, "webhook_urls");
  const side = (value: unknown) => ({ set: Boolean(field(value, "set")), last6: text(field(value, "last6")), valid: flag(field(value, "valid")) });
  return {
    apiKey: { set: Boolean(field(apiKey, "set")), readable: flag(field(apiKey, "readable")), last4: text(field(apiKey, "last4")), looksRight: flag(field(apiKey, "looks_right")) },
    connectionId: text(result.fax_connection_id),
    publicKey: { organisation: side(field(publicKey, "organisation")), server: side(field(publicKey, "server")) },
    webhookMode: result.webhook_mode === "enforce" ? "enforce" : "observe",
    webhookUrls: text(field(urls, "inbound")) ? { inbound: text(field(urls, "inbound")), failover: text(field(urls, "failover")) } : null,
    ready: Boolean(result.ready),
    missing: Array.isArray(result.missing) ? result.missing.map(text).filter(Boolean) : [],
  };
};

/** What is missing, in words. */
export const MISSING_WORDS: Record<string, string> = {
  telnyx_api_key: "the Telnyx API key",
  telnyx_fax_connection_id: "the Fax Application ID",
  telnyx_public_key: "a webhook public key (here, or on the server)",
};

export interface FaxCheck {
  reached: boolean;
  keyOk: boolean | null;
  appFound: boolean | null;
  appName: string;
  active: boolean | null;
  inboundUrl: string;
  failoverUrl: string;
  inboundOk: boolean | null;
  problem: string;
  checkedAt: string;
}

/** What the check answered (POST admin/organisation/telnyx-check), or null. */
export const readCheck = (body: unknown): FaxCheck | null => {
  const result = resultOf(body);
  if (!result || !("reached" in result)) return null;
  return {
    reached: Boolean(result.reached),
    keyOk: flag(result.key_ok),
    appFound: flag(result.app_found),
    appName: text(result.app_name),
    active: flag(result.active),
    inboundUrl: text(result.webhook_event_url),
    failoverUrl: text(result.webhook_event_failover_url),
    inboundOk: flag(result.inbound_url_ok),
    problem: text(result.problem),
    checkedAt: text(result.checked_at),
  };
};

/**
 * What a save sends, and why it cannot be sent yet.
 *
 *   stored        what is saved now (from the status, or the masked list row)
 *   serverUpdated false when the server still has the old save, which needs the
 *                 key and the ID every time and cannot take the public key
 */
export const planSave = (
  form: FaxForm,
  stored: { apiKeySet: boolean; connectionId: string; publicKeySet: boolean },
  serverUpdated: boolean,
): { body: Record<string, unknown> | null; problems: Partial<Record<keyof FaxForm, string>>; why: string } => {
  const problems: Partial<Record<keyof FaxForm, string>> = {};
  const apiKey = text(form.apiKey);
  const connectionId = text(form.connectionId);
  const publicKey = text(form.publicKey);
  const keyWhy = apiKeyProblem(apiKey);
  if (keyWhy) problems.apiKey = keyWhy;
  const idWhy = connectionIdProblem(connectionId);
  if (idWhy) problems.connectionId = idWhy;
  const publicWhy = publicKeyProblem(publicKey);
  if (publicWhy) problems.publicKey = publicWhy;

  if (!apiKey && !stored.apiKeySet && !problems.apiKey) problems.apiKey = "Fax needs the Telnyx API key.";
  if (!connectionId && !problems.connectionId) problems.connectionId = "Fax needs the Fax Application ID.";
  if (!serverUpdated) {
    if (!apiKey && !problems.apiKey) problems.apiKey = "Until the server update is installed, the API key must be typed again with every save.";
    if (publicKey && !problems.publicKey) problems.publicKey = "The public key can be saved here once the server update is installed.";
  }

  const changes = Boolean(apiKey) || connectionId !== text(stored.connectionId) || Boolean(publicKey) || (form.clearPublicKey && stored.publicKeySet);
  const first = Object.values(problems)[0];
  if (first) return { body: null, problems, why: first };
  if (!changes) return { body: null, problems, why: "Nothing has changed yet." };

  const details: Record<string, unknown> = {};
  if (apiKey) details.telnyx_api_key = apiKey;
  details.telnyx_fax_connection_id = connectionId;
  if (serverUpdated && publicKey) details.telnyx_public_key = publicKey;
  if (serverUpdated && !publicKey && form.clearPublicKey && stored.publicKeySet) details.clear_public_key = true;
  return { body: { telnyx_details: details }, problems, why: "" };
};

/** The field a server refusal is about, from its `data.problems`, keyed like the form. */
export const problemsFromServer = (data: unknown): Partial<Record<keyof FaxForm, string>> => {
  const problems = ((data as { data?: { problems?: unknown } } | null)?.data?.problems ?? null) as Record<string, unknown> | null;
  if (!problems || typeof problems !== "object") return {};
  const out: Partial<Record<keyof FaxForm, string>> = {};
  if (text(problems.telnyx_api_key)) out.apiKey = text(problems.telnyx_api_key);
  if (text(problems.telnyx_fax_connection_id)) out.connectionId = text(problems.telnyx_fax_connection_id);
  if (text(problems.telnyx_public_key)) out.publicKey = text(problems.telnyx_public_key);
  return out;
};
