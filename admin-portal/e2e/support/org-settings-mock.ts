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

export const orgSettingsMock = (options: { bare: boolean; telnyxCheck?: TelnyxCheckScenario; serverPublicKey?: boolean }) => {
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

  /** The answer, "not-found" for a route this server does not have, or null when the path is not one of these. */
  return (method: string, path: string, body: Json | null): { status: number; body: Json } | "not-found" | null => {
    if (method !== "POST") return null;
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
};
