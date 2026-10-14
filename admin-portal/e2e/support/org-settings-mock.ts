/*
 * What the mocked admin API answers about an organisation's fax (Telnyx)
 * settings, after the server update apply-org-telnyx.sh
 * (server/services-104/org-telnyx on feature/org-payments-fax-server):
 *
 *   POST admin/organisation/telnyx-status   { uuid } -> what is set, the webhook URLs, never a secret
 *   POST admin/organisation/telnyx-check    { uuid } -> what Telnyx said (read only)
 *   POST admin/organisation/add-telnyx-details  { uuid, telnyx_details:{ any of the three,
 *        clear_public_key? } } -> what was not sent is kept; a save that would
 *        leave the key or the ID missing, or a value that cannot be right, is a
 *        422 { success:false, message, data:{ problems:{ field: why } } }
 *
 * The shapes are the patch's own (OrgTelnyxController and helpers/orgTelnyx.js,
 * whose tests run them on a patched copy of the live default-api).
 *
 * WITHOUT THE UPDATE (serverWithoutAdditions): the two new routes answer 404 the
 * way Express does, and the save is the old one: both the key and the ID, every
 * time, and nothing else (Joi refuses an unknown key with 422 {status:false}).
 */
type Json = Record<string, unknown>;

export type TelnyxCheckScenario = "good" | "legacy-url" | "bad-key" | "no-app";

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const problemsOf = (sent: Json, stored: Json): Json => {
  const problems: Json = {};
  const key = text(sent.telnyx_api_key);
  const id = text(sent.telnyx_fax_connection_id);
  const pub = text(sent.telnyx_public_key);
  if (key && !/^KEY[0-9A-Za-z_-]{20,}$/.test(key)) problems.telnyx_api_key = "A Telnyx API v2 key starts with KEY and is about 58 characters long.";
  if (id && !/^\d{6,32}$/.test(id)) problems.telnyx_fax_connection_id = "A Fax Application ID is digits only (Telnyx shows about 19).";
  if (pub && !/^[A-Za-z0-9+/]{42,43}={0,2}$/.test(pub)) problems.telnyx_public_key = "That is not a Telnyx webhook public key.";
  if (!problems.telnyx_api_key && !key && !text(stored.telnyx_api_key)) problems.telnyx_api_key = "Fax needs the Telnyx API key.";
  if (!problems.telnyx_fax_connection_id && !id && !text(stored.telnyx_fax_connection_id)) problems.telnyx_fax_connection_id = "Fax needs the Fax Application ID.";
  return problems;
};

/*
 * STRIPE TEST / LIVE PER COMPANY, after apply-stripe-modes.sh
 * (server/services-104/stripe-modes on feature/org-payments-fax-server):
 *
 *   POST admin/stripe-modes/organisation { uuid }  both sets masked, the default, counts per mode
 *   POST admin/stripe-modes/keys   { uuid, mode, ... }  refused (422 {message, data:{problems}}) for a
 *        wrong prefix, two accounts, a web address, or a key Stripe refuses ("revoked" in it, here);
 *        saved otherwise, with warnings when the account has no webhook for the platform
 *   POST admin/stripe-modes/default { uuid, mode, scope, confirm, reason, password }
 *   POST admin/stripe-modes/companies { uuid, search?, mode?, page?, limit? }
 *   POST admin/stripe-modes/preview / switch { company_uuids, mode, ... }  (at most 25)
 *   POST admin/stripe-modes/audit { uuid }
 *
 * The password that is right here: "right password". A company named in
 * `stripeInFlight` has a payment still in progress at Stripe. The shapes are the
 * patch's own (StripeModesController and helpers/stripeModes.js, tested on a
 * patched copy of the live default-api against MySQL 8).
 */
export type StripeModeOptions = { inFlight?: string[]; liveKeys?: boolean };

const keyFacts = (value: unknown) => {
  const match = /^(pk|sk|rk)_(test|live)_([0-9A-Za-z]+)$/.exec(text(value));
  if (match) return { kind: match[1], mode: match[2], account: match[3].slice(0, 16) };
  if (/^whsec_[0-9A-Za-z]+$/.test(text(value))) return { kind: "whsec", mode: null, account: null };
  return { kind: null, mode: null, account: null };
};

export const orgSettingsMock = (options: {
  bare: boolean;
  telnyxCheck?: TelnyxCheckScenario;
  serverPublicKey?: boolean;
  companies?: () => Json[];
  stripe?: StripeModeOptions;
}) => {
  /* What each organisation holds, as the server stores it (the key "encrypted"). */
  const stored: Record<string, Json> = {
    "e2e-org-with-stripe": { telnyx_api_key: "enc:KEY0e2eStoredKeyStoredKeyStoredKey1234", telnyx_fax_connection_id: "1293384261075731499" },
    "e2e-org-no-stripe": {},
  };
  const apiUrl: Record<string, string> = {
    "e2e-org-with-stripe": "https://695api.example.test",
    "e2e-org-no-stripe": "https://new-api.example.test",
  };
  const serverKey = options.serverPublicKey === false ? "" : "SERVERKEYxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx12=";

  const statusOf = (uuid: string): Json => {
    const row = stored[uuid] || {};
    const key = text(row.telnyx_api_key).replace(/^enc:/, "");
    const orgPub = text(row.telnyx_public_key);
    const missing = [];
    if (!key) missing.push("telnyx_api_key");
    if (!text(row.telnyx_fax_connection_id)) missing.push("telnyx_fax_connection_id");
    if (!orgPub && !serverKey) missing.push("telnyx_public_key");
    const base = apiUrl[uuid];
    return {
      api_key: { set: Boolean(key), readable: key ? true : null, last4: key.slice(-4), looks_right: key ? true : null },
      fax_connection_id: text(row.telnyx_fax_connection_id),
      public_key: {
        organisation: orgPub ? { set: true, last6: orgPub.slice(-6), valid: true } : { set: false },
        server: serverKey ? { set: true, last6: serverKey.slice(-6), valid: true } : { set: false },
        same_as_server: false,
      },
      webhook_mode: "enforce",
      webhook_urls: base ? { inbound: `${base}/api/fax/webhook/inbound`, failover: `${base}/api/fax/webhook/failover`, legacy: [] } : null,
      ready: missing.length === 0,
      missing,
    };
  };

  const checkOf = (uuid: string): Json => {
    const base = apiUrl[uuid];
    const expected = { inbound: `${base}/api/fax/webhook/inbound`, failover: `${base}/api/fax/webhook/failover` };
    const scenario = options.telnyxCheck || "good";
    if (scenario === "bad-key") return { reached: true, key_ok: false, app_found: null, problem: "Telnyx refused the API key. Make a new key in the Telnyx portal and save it here.", expected };
    if (scenario === "no-app") return { reached: true, key_ok: true, app_found: false, problem: "The key works, but this Telnyx account has no Fax Application with that ID.", expected };
    const inbound = scenario === "legacy-url" ? `${base}/api/v1/webhook/fax` : expected.inbound;
    return {
      reached: true, key_ok: true, app_found: true, app_name: "695 fax", active: true,
      webhook_event_url: inbound, webhook_event_failover_url: expected.failover,
      inbound_url_ok: inbound === expected.inbound, failover_url_ok: true,
      problem: scenario === "legacy-url" ? `The Fax Application sends its events to the old address ${inbound}, which only keeps a copy: no fax is delivered. Change it to ${expected.inbound}.` : "",
      expected, checked_at: "2026-10-14T10:00:00.000Z",
    };
  };

  /* --- Stripe test / live ------------------------------------------------------------------- */
  const TEST_SET = { account_name: "695 Test", publish_key: "pk_test_51AAAAAAAAAAAAAAAtestkey", secret_key: "sk_test_51AAAAAAAAAAAAAAAtestsecret", webhook_secret: "whsec_test1234", account_id: "acct_1AAAAAAAAAAAAAAzz" };
  const LIVE_SET = { account_name: "695 Live", publish_key: "pk_live_51BBBBBBBBBBBBBBBlivekey", secret_key: "sk_live_51BBBBBBBBBBBBBBBlivesecret", webhook_secret: "whsec_live5678", account_id: "acct_1BBBBBBBBBBBBBBzz" };
  const stripeOrg: Record<string, { default_mode: "test" | "live" | null; sets: Record<string, Json | null> }> = {
    "e2e-org-with-stripe": { default_mode: null, sets: { test: null, live: options.stripe?.liveKeys ? { ...LIVE_SET } : null } },
    "e2e-org-no-stripe": { default_mode: null, sets: { test: null, live: null } },
  };
  const activeOf: Record<string, Json | null> = { "e2e-org-with-stripe": { ...TEST_SET, from_active: true }, "e2e-org-no-stripe": null };
  const companyMode: Record<string, "test" | "live" | null> = {};
  const parked: Record<string, number> = {};
  const history: Json[] = [];
  const inFlight = new Set(options.stripe?.inFlight || []);
  const PASSWORD = "right password";

  const defaultOf = (org: string) => stripeOrg[org]?.default_mode || (keyFacts(activeOf[org]?.publish_key).mode as "test" | "live" | null) || null;
  const setOf = (org: string, mode: string): Json | null => stripeOrg[org]?.sets[mode] || (keyFacts(activeOf[org]?.publish_key).mode === mode ? activeOf[org] : null);
  const complete = (mode: string, set: Json | null) => Boolean(set && keyFacts(set.publish_key).mode === mode && keyFacts(set.secret_key).mode === mode && keyFacts(set.webhook_secret).kind === "whsec");
  const masked = (mode: string, set: Json | null) => ({
    mode,
    complete: complete(mode, set),
    account_name: text(set?.account_name),
    account_id: text(set?.account_id),
    publish_key: set?.publish_key ? { set: true, prefix: `pk_${mode}_`, last4: text(set.publish_key).slice(-4) } : { set: false },
    secret_key: set?.secret_key ? { set: true, kind: "secret", prefix: `sk_${mode}_`, last4: text(set.secret_key).slice(-4) } : { set: false },
    webhook_secret: set?.webhook_secret ? { set: true, last4: text(set.webhook_secret).slice(-4) } : { set: false },
    saved_at: text(set?.saved_at) || null,
    saved_by: text(set?.saved_by) || null,
    checked_at: null,
    from_active: Boolean(set?.from_active),
  });
  const companiesOf = () => (options.companies ? options.companies() : []);
  const modeOfCompany = (org: string, uuid: string) => companyMode[uuid] || defaultOf(org);
  const orgAnswer = (org: string) => {
    const counts = { test: 0, live: 0, unset: 0 };
    for (const c of companiesOf()) counts[(modeOfCompany(org, String(c.uuid)) || "unset") as "test" | "live" | "unset"] += 1;
    return {
      uuid: org,
      site: org === "e2e-org-with-stripe" ? "695.mycountrymobile.com" : "new.example.test",
      default_mode: defaultOf(org),
      default_mode_set: Boolean(stripeOrg[org]?.default_mode),
      sets: { test: masked("test", setOf(org, "test")), live: masked("live", setOf(org, "live")) },
      companies: counts,
      webhook_url: `${apiUrl[org]}/api/payment/webhook/payment-status`,
    };
  };
  const stripeOk = (message: string, result: unknown) => ({ status: 200, body: { success: true, data: { message, result } } });
  const stripeRefuse = (message: string, problems?: Json) => ({ status: 422, body: { success: false, message, ...(problems ? { data: { problems } } : {}) } });
  const guardWhy = (mode: string, b: Json | null, needPassword: boolean) => {
    if (text(b?.confirm).toUpperCase() !== mode.toUpperCase()) return `Type ${mode.toUpperCase()} to confirm.`;
    if (text(b?.reason).length < 10) return "Give a reason of at least 10 characters; it is kept in the history.";
    if (needPassword && b?.password !== PASSWORD) return "Your password is needed again for this, and the one given is not right.";
    return "";
  };
  const factsOf = (org: string, row: Json, to: string) => {
    const uuid = String(row.uuid);
    const from = modeOfCompany(org, uuid);
    const cards = from === to ? 1 : parked[`${uuid}:${to}`] || 0;
    const autoRecharge = String(row.name || "").startsWith("Acme") ? 1 : 0;
    const extra = Number(row.extra_storage_space) || (String(row.name || "").startsWith("Bolt") ? 10 : 0);
    const warnings: Json[] = [];
    if (!cards && autoRecharge) warnings.push({ code: "auto_recharge_without_card", text: `Automatic top-up is on, and the company has no card in ${to} mode. Top-ups will fail, with an alert, until a card is added in ${to} mode.` });
    if (!cards && extra) warnings.push({ code: "extra_storage_without_card", text: `The company pays for ${extra} GB of extra storage and has no card in ${to} mode. If no card is added, the storage job removes the extra storage 7 days after its renewal date.`, needsConsent: true });
    if (!cards && !warnings.length) warnings.push({ code: "no_card", text: `The company has no card in ${to} mode yet; it will be asked for one at its next payment.` });
    return { from, cards, warnings };
  };
  const stripeAnswer = (path: string, b: Json | null): { status: number; body: Json } | null => {
    /* The session's own organisation (ORG_UUID) is the 695 one here. */
    const asked = text(b?.uuid);
    const org = stripeOrg[asked] ? asked : "e2e-org-with-stripe";
    if (path === "admin/stripe-modes/organisation") return stripeOrg[org] ? stripeOk("Stripe settings", orgAnswer(org)) : stripeRefuse("Website settings not found.");
    if (path === "admin/stripe-modes/keys") {
      const mode = text(b?.mode);
      if (mode !== "test" && mode !== "live") return stripeRefuse("Say which keys these are: test or live.");
      const was = setOf(org, mode) || {};
      const next: Json = { ...was };
      const problems: Json = {};
      for (const name of ["account_name", "publish_key", "secret_key", "webhook_secret"]) {
        const value = text(b?.[name]);
        if (!value) continue;
        if (/^https?:\/\//.test(value)) { problems[name] = name === "webhook_secret" ? "That is a web address. The webhook signing secret starts with whsec_ and is shown on the webhook endpoint's page in Stripe (Reveal)." : "That is a web address, not a key."; continue; }
        const f = keyFacts(value);
        if (name === "publish_key" && (f.kind !== "pk" || f.mode !== mode)) problems[name] = f.kind === "pk" ? `That is a ${f.mode} key. The ${mode} set needs pk_${mode}_.` : `A publishable key starts with pk_${mode}_.`;
        if (name === "secret_key" && (!["sk", "rk"].includes(String(f.kind)) || f.mode !== mode)) problems[name] = f.kind ? `That is a ${f.mode} key. The ${mode} set needs sk_${mode}_ or rk_${mode}_.` : `A secret key starts with sk_${mode}_ (or a restricted key with rk_${mode}_).`;
        if (name === "webhook_secret" && f.kind !== "whsec") problems[name] = "A webhook signing secret starts with whsec_.";
        next[name] = value;
      }
      if (!Object.keys(problems).length && keyFacts(next.publish_key).account !== keyFacts(next.secret_key).account) problems.secret_key = "The publishable and secret keys come from different Stripe accounts. Copy both from the same account's API keys page.";
      if (!Object.keys(problems).length && text(next.secret_key).includes("revoked")) problems.secret_key = "Stripe refused the secret key. Copy it again from the API keys page, or roll it there.";
      const first = Object.values(problems)[0];
      if (first) { history.unshift({ at: "2026-10-14T10:00:00.000Z", action: "keys.refused", mode, by: "admin@test.invalid" }); return stripeRefuse(String(first), problems); }
      for (const name of ["publish_key", "secret_key", "webhook_secret"]) if (!text(next[name])) return stripeRefuse(`The ${mode} set needs ${name}.`, { [name]: "needed" });
      stripeOrg[org].sets[mode] = { ...next, from_active: false, account_id: mode === "live" ? LIVE_SET.account_id : TEST_SET.account_id, saved_at: "2026-10-14T10:00:00.000Z", saved_by: "admin@test.invalid" };
      if (!stripeOrg[org].default_mode) stripeOrg[org].default_mode = defaultOf(org) || (mode as "test" | "live");
      history.unshift({ at: "2026-10-14T10:00:00.000Z", action: "keys.saved", mode, by: "admin@test.invalid" });
      return stripeOk(`The ${mode} keys are saved.`, { organisation: orgAnswer(org), warnings: [{ code: "webhook_missing", text: `This Stripe account has no ${mode} webhook for ${apiUrl[org]}/api/payment/webhook/payment-status. Add it in Stripe (Developers › Webhooks), then paste its signing secret here.` }] });
    }
    if (path === "admin/stripe-modes/default") {
      const mode = text(b?.mode);
      const why = guardWhy(mode, b, true);
      if (why) return stripeRefuse(why);
      if (!complete(mode, setOf(org, mode))) return stripeRefuse(`The ${mode} keys are not complete. Save and check them first.`);
      const from = defaultOf(org);
      let pinned = 0;
      for (const c of companiesOf()) if (!companyMode[String(c.uuid)] && from) { companyMode[String(c.uuid)] = from as "test" | "live"; pinned += 1; }
      if (from && !stripeOrg[org].sets[from]) stripeOrg[org].sets[from] = setOf(org, from);
      stripeOrg[org].default_mode = mode as "test" | "live";
      history.unshift({ at: "2026-10-14T10:01:00.000Z", action: "default.changed", from, to: mode, by: "admin@test.invalid", reason: text(b?.reason), detail: { scope: text(b?.scope), pinned_to_old_default: pinned } });
      return stripeOk(`New companies now start in ${mode} mode.`, { from, to: mode, pinned, scope: text(b?.scope), organisation: orgAnswer(org) });
    }
    if (path === "admin/stripe-modes/companies") {
      const words = text(b?.search).toLowerCase();
      let rows = companiesOf().filter((c) => !words || String(c.name).toLowerCase().includes(words));
      if (b?.mode) rows = rows.filter((c) => modeOfCompany(org, String(c.uuid)) === b.mode);
      const limit = Number(b?.limit) || 25;
      const page = Number(b?.page) || 1;
      return stripeOk("Companies", {
        page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit), default_mode: defaultOf(org),
        rows: rows.slice((page - 1) * limit, page * limit).map((c) => {
          const uuid = String(c.uuid);
          const mode = modeOfCompany(org, uuid);
          return {
            uuid, name: c.name, plan_status: c.plan_status ?? null, created_at: c.created_at ?? null, mode, follows_default: !companyMode[uuid],
            has_customer: true, cards: 1, parked_cards: (parked[`${uuid}:test`] || 0) + (parked[`${uuid}:live`] || 0),
            extra_storage_gb: String(c.name || "").startsWith("Bolt") ? 10 : 0, auto_recharge_users: String(c.name || "").startsWith("Acme") ? 1 : 0,
            first_user_email: `owner@${String(c.name || "company").toLowerCase().replace(/[^a-z]+/g, "-")}.test.invalid`,
          };
        }),
      });
    }
    if (path === "admin/stripe-modes/preview" || path === "admin/stripe-modes/switch") {
      const mode = text(b?.mode);
      const uuids = Array.isArray(b?.company_uuids) ? (b?.company_uuids as unknown[]).map(text) : [];
      if (uuids.length > 25) return stripeRefuse("At most 25 companies at a time.");
      const companies = companiesOf();
      if (path === "admin/stripe-modes/preview") {
        return stripeOk("Preview", {
          mode,
          rows: uuids.map((uuid) => {
            const row = companies.find((c) => c.uuid === uuid);
            if (!row) return { company_uuid: uuid, problem: "Company not found." };
            const f = factsOf(org, row, mode);
            return { company_uuid: uuid, name: row.name, from: f.from, to: mode, unchanged: f.from === mode, warnings: f.from === mode ? [] : f.warnings, blocked: inFlight.has(String(row.name)) ? "Stripe reports a payment Stripe is still processing. Switch once it has finished." : "", cards_now: 1, cards_after: f.cards, customer_after: f.cards > 0 };
          }),
        });
      }
      const why = guardWhy(mode, b, mode === "live");
      if (why) return stripeRefuse(why);
      return stripeOk("Switched", {
        mode,
        results: uuids.map((uuid) => {
          const row = companies.find((c) => c.uuid === uuid);
          if (!row) return { company_uuid: uuid, done: false, problem: "Company not found." };
          const f = factsOf(org, row, mode);
          if (f.from === mode) return { company_uuid: uuid, name: row.name, done: false, unchanged: true };
          if (!complete(mode, setOf(org, mode))) return { company_uuid: uuid, name: row.name, done: false, problem: `The organisation has no complete ${mode} keys yet.` };
          if (f.warnings.some((w) => w.needsConsent) && b?.accept_warnings !== true) return { company_uuid: uuid, name: row.name, done: false, needs_consent: true, problem: f.warnings.find((w) => w.needsConsent)?.text };
          if (inFlight.has(String(row.name))) { history.unshift({ at: "2026-10-14T10:02:00.000Z", action: "switch.refused", company_uuid: uuid, company_name: row.name, from: f.from, to: mode, by: "admin@test.invalid", detail: { problem: "payment in progress" } }); return { company_uuid: uuid, name: row.name, done: false, problem: "Stripe reports a payment Stripe is still processing. Switch once it has finished." }; }
          parked[`${uuid}:${f.from}`] = 1;
          const restored = parked[`${uuid}:${mode}`] || 0;
          delete parked[`${uuid}:${mode}`];
          companyMode[uuid] = mode as "test" | "live";
          history.unshift({ at: "2026-10-14T10:02:00.000Z", action: "company.switched", company_uuid: uuid, company_name: row.name, from: f.from, to: mode, by: "admin@test.invalid", reason: text(b?.reason), detail: { cards_parked: 1, cards_restored: restored } });
          return { company_uuid: uuid, name: row.name, done: true, from: f.from, to: mode, changed: true, cards_parked: 1, cards_restored: restored, warnings: f.warnings };
        }),
      });
    }
    if (path === "admin/stripe-modes/audit") return stripeOk("History", { rows: history });
    return null;
  };

  /** The mode of each company, for the companies list (null when the server has no modes). */
  const stripeModeOf = (uuid: string) => (options.bare ? null : modeOfCompany("e2e-org-with-stripe", uuid));

  /** The answer, "not-found" for a route this server does not have, or null when the path is not one of these. */
  const handler = (method: string, path: string, body: Json | null): { status: number; body: Json } | "not-found" | null => {
    if (method !== "POST") return null;
    if (path.startsWith("admin/stripe-modes/")) return options.bare ? "not-found" : stripeAnswer(path, body);
    const uuid = text(body?.uuid);
    if (path === "admin/organisation/telnyx-status") {
      if (options.bare) return "not-found";
      if (!(uuid in stored)) return { status: 422, body: { success: false, message: "Website settings not found." } };
      return { status: 200, body: { success: true, data: { message: "Fax settings", result: statusOf(uuid) } } };
    }
    if (path === "admin/organisation/telnyx-check") {
      if (options.bare) return "not-found";
      if (!(uuid in stored)) return { status: 422, body: { success: false, message: "Website settings not found." } };
      return { status: 200, body: { success: true, data: { message: "Fax settings checked", result: checkOf(uuid) } } };
    }
    if (path === "admin/organisation/add-telnyx-details") {
      const sent = (body?.telnyx_details as Json) || {};
      if (!(uuid in stored)) return { status: 422, body: { success: false, message: "Website settings not found." } };
      if (options.bare) {
        const extra = Object.keys(sent).find((name) => !["telnyx_api_key", "telnyx_fax_connection_id"].includes(name));
        if (extra) return { status: 422, body: { status: false, message: `"telnyx_details.${extra}" is not allowed`, errors: `"telnyx_details.${extra}" is not allowed` } };
        for (const name of ["telnyx_api_key", "telnyx_fax_connection_id"]) {
          if (!text(sent[name])) return { status: 422, body: { status: false, message: `${name} is required`, errors: `${name} is required` } };
        }
        stored[uuid] = { telnyx_api_key: `enc:${text(sent.telnyx_api_key)}`, telnyx_fax_connection_id: text(sent.telnyx_fax_connection_id) };
        return { status: 200, body: { success: true, data: { message: "Telnyx details added successfully." } } };
      }
      const row = stored[uuid];
      const problems = problemsOf(sent, row);
      const first = Object.values(problems)[0];
      if (first) return { status: 422, body: { success: false, message: first, data: { problems } } };
      const changed: string[] = [];
      if (text(sent.telnyx_api_key)) { row.telnyx_api_key = `enc:${text(sent.telnyx_api_key)}`; changed.push("telnyx_api_key"); }
      if (text(sent.telnyx_fax_connection_id) && text(sent.telnyx_fax_connection_id) !== text(row.telnyx_fax_connection_id)) { row.telnyx_fax_connection_id = text(sent.telnyx_fax_connection_id); changed.push("telnyx_fax_connection_id"); }
      if (text(sent.telnyx_public_key)) { row.telnyx_public_key = text(sent.telnyx_public_key); changed.push("telnyx_public_key"); }
      if (sent.clear_public_key === true && text(row.telnyx_public_key)) { delete row.telnyx_public_key; changed.push("telnyx_public_key"); }
      return { status: 200, body: { success: true, data: { message: changed.length ? "Fax settings saved." : "Nothing changed.", result: { changed, ...statusOf(uuid) } } } };
    }
    return null;
  };
  return Object.assign(handler, { stripeModeOf });
};
