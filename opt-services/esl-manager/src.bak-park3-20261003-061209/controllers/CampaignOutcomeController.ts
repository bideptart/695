/* Campaign call outcomes (6 Sep 2026).
 *
 * A preview or progressive campaign call is dialled by the agent's browser.
 * The console stamps the call with X-CampaignUuid / X-CampaignNumberUuid, and
 * the campaign service keeps the lead's attempts, retry time and counters in
 * its `calls/contact-activity` webhook. Nothing ever called that webhook for a
 * browser-dialled call: the switch's CDR posting is off on purpose, and the
 * browser only reports "connecting" and "answered". So every no-answer left the
 * lead untouched - never counted, never retried, never exhausted - and the
 * campaign list stayed at 0 dialled.
 *
 * This reports the outcome from the switch, once per call, the moment the
 * agent's leg hangs up. The agent's leg is the one that carries the campaign
 * headers from the browser and knows how the far end finished
 * (originate_disposition).
 *
 * Since 10 Sep 2026 the customer's leg of a server-placed (engine) call is
 * reported as well - the campaign service is safe for a second report of the
 * same call (its replay guard never spends a second attempt or downgrades an
 * answered call). That leg carries the engine's own sip id (X-cid), the
 * queue's routing record, the machine-detection verdict and, once bridged,
 * the switch's bridge_epoch; the agent it reached is named by the queue
 * script, by the bridged leg's own caller id, or by the agent leg seen at
 * its hangup.
 */
const RELAY_URL =
  process.env.CAMPAIGN_OUTCOME_URL ||
  "http://127.0.0.1:3000/api/v1/calls/contact-activity";
const RELAY_TIMEOUT_MS = 8000;

// The relay route on the gateway is a private service call: it wants the
// platform's PRIVATE_CALL_SECRET as a Bearer token (the value default-api,
// campaign-api and tenant-api already hold; esl-manager reads its own copy
// from /opt/esl-manager/.env). Without it the gateway answers 401 and the
// outcome is lost, so a missing value is said out loud on every report.
const relayHeaders = (): Record<string, string> => {
  const secret = (process.env.PRIVATE_CALL_SECRET || "").trim();
  if (secret) return { "Content-Type": "application/json", Authorization: `Bearer ${secret}` };
  console.error("CampaignOutcome ~ PRIVATE_CALL_SECRET is not set in esl-manager's environment; the gateway will refuse this outcome report");
  return { "Content-Type": "application/json" };
};
const REPORTED_TTL_MS = 10 * 60 * 1000;

const reported = new Map<string, number>();

const header = (event: any, name: string): string => {
  const headers = Array.isArray(event?.headers) ? event.headers : [];
  for (const h of headers) {
    if (h && h.name === name) return String(h.value ?? "");
  }
  return "";
};

const decode = (value: string): string => {
  try {
    return decodeURIComponent(String(value || "").replace(/\+/g, "%2B"));
  } catch {
    return String(value || "");
  }
};

const microsToIso = (value: string): string => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  return new Date(Math.floor(n / 1000)).toISOString();
};

const secondsBetween = (fromMicros: string, toMicros: string): number => {
  const a = Number(fromMicros);
  const b = Number(toMicros);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0 || b < a) return 0;
  return Math.round((b - a) / 1000000);
};

const forget = (uuid: string) => {
  const now = Date.now();
  for (const [key, at] of reported) {
    if (now - at > REPORTED_TTL_MS) reported.delete(key);
  }
  reported.set(uuid, now);
};

/** An extension-shaped agent identity ("1000", "1000_web", "1000@domain"),
 *  else "": a display name or a customer's number is never an extension. */
const extensionOf = (value: string): string => {
  const cleaned = String(value || "").replace(/_web$|_hw$/i, "").replace(/@.*$/, "").trim();
  return /^\d{2,7}$/.test(cleaned) ? cleaned : "";
};

/** The customer's leg of a server-placed (engine) campaign call: the leg the
 *  campaign service's originate created. It is outbound, carries the sip id
 *  the engine chose (X-cid) and the originate's own forward_type=CAMPAIGN,
 *  and was not spawned by another leg. The agent's leg carries the same
 *  X-cid and campaign headers but never forward_type; a browser-dialled
 *  carrier leg has no X-cid. */
const isEngineLeg = (event: any): boolean =>
  header(event, "Call-Direction").toLowerCase() === "outbound" &&
  !!header(event, "variable_sip_h_X-cid") &&
  header(event, "variable_forward_type").toUpperCase() === "CAMPAIGN" &&
  !header(event, "variable_originating_leg_uuid");

/** Agent extensions seen on the agent legs of engine calls, by the engine's
 *  sip id, for the customer leg's report when it hangs up second. */
const agentByCid = new Map<string, { extension: string; at: number }>();

const noteAgentLeg = (event: any) => {
  const cid = header(event, "variable_sip_h_X-cid");
  const extension = extensionOf(header(event, "variable_agent_extension")) || extensionOf(header(event, "variable_cc_agent"));
  if (!cid || !extension || !header(event, "variable_sip_h_X-CampaignUuid") || isEngineLeg(event)) return;
  const now = Date.now();
  for (const [key, entry] of agentByCid) {
    if (now - entry.at > REPORTED_TTL_MS) agentByCid.delete(key);
  }
  agentByCid.set(cid, { extension, at: now });
};

/** The queue's routing record, as the flat channel variables the campaign
 *  service reads for its skill-match verdict. {} when the leg carries none,
 *  so a report without a record leaves an earlier verdict alone. */
const routingFields = (event: any): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const name of ["cc_route_polls", "cc_route_caller_skill", "cc_route_waived", "cc_route_caller_waived",
    "cc_route_dropped", "cc_route_skills", "cc_route_round", "cc_route_rounds", "cc_route_held", "cc_route_bar", "cc_route_reason"]) {
    const value = header(event, "variable_" + name);
    if (value) out[name] = value;
  }
  return out.cc_route_polls || out.cc_route_caller_skill ? out : {};
};

export class CampaignOutcomeController {
  /** Build the webhook payload for a hung-up agent leg, or null when this leg
   *  is not a browser-dialled campaign call. Pure, so it can be tested. */
  static buildPayload(event: any): Record<string, any> | null {
    const campaignUuid = decode(header(event, "variable_sip_h_X-CampaignUuid")).trim();
    const campaignNumberUuid = decode(header(event, "variable_sip_h_X-CampaignNumberUuid")).trim();
    if (!campaignUuid || !campaignNumberUuid) return null;

    // Only the agent's own leg: inbound to the switch from the agent's phone.
    // The carrier leg is outbound and carries the same headers (exported), and
    // a server-dialled predictive leg is outbound too.
    const direction = header(event, "Call-Direction").toLowerCase();
    const engineLeg = isEngineLeg(event);
    if (direction !== "inbound" && !engineLeg) return null;

    const callUuid = header(event, "Unique-ID");
    if (!callUuid) return null;

    const isCallbackLeg = header(event, "variable_sip_h_X-CampaignCallback") === "1";
    const rawAgent = isCallbackLeg
      ? header(event, "variable_agent_extension") || header(event, "variable_cc_agent") || ""
      : header(event, "Caller-Username") || header(event, "variable_sip_from_user") || "";
    // On the engine's customer leg the queue script names the agent it bridged
    // (agent_extension / cc_agent); when it did not get to, the bridged leg's
    // own caller id and the agent leg seen at its hangup say who.
    const extension = engineLeg
      ? extensionOf(header(event, "variable_agent_extension")) ||
        extensionOf(header(event, "variable_cc_agent")) ||
        extensionOf(header(event, "Other-Leg-Caller-ID-Number")) ||
        extensionOf(header(event, "Other-Leg-Username")) ||
        extensionOf(agentByCid.get(header(event, "variable_sip_h_X-cid"))?.extension || "")
      : rawAgent.replace(/_web$/i, "").replace(/@.*$/, "").trim();

    const domain =
      header(event, "variable_sip_h_X-Domain") ||
      header(event, "variable_domain_name") ||
      header(event, "variable_sip_from_host") ||
      "";
    const accountcode =
      header(event, "variable_sip_h_X-Billing-Owner-UUID") ||
      header(event, "variable_accountcode") ||
      "";

    const answeredAt = header(event, "Caller-Channel-Answered-Time");
    const createdAt = header(event, "Caller-Channel-Created-Time");
    // CHANNEL_HANGUP arrives before the hangup time is stamped; "now" is close enough.
    const hungUpAt = Number(header(event, "Caller-Channel-Hangup-Time")) > 0
      ? header(event, "Caller-Channel-Hangup-Time")
      : String(Date.now() * 1000);
    const durationVar = Number(header(event, "variable_duration"));
    const duration = Number.isFinite(durationVar) && durationVar > 0
      ? durationVar
      : secondsBetween(createdAt, hungUpAt);

    let hangupCause: string;
    let answered: boolean;
    let billsec: number;
    let bridgedEpochSec = 0;
    if (engineLeg) {
      // The customer's leg of an engine call: the queue answered it at once,
      // so "answered" means an agent was bridged in (the switch stamps
      // bridge_epoch the moment that happens; the script's cc_agent_bridged
      // lands only after the bridge returns, usually after this event), and
      // talk time runs from that bridge. A customer who answered and reached
      // nobody was abandoned; one who never answered ended for the switch's
      // own reason (NO_ANSWER, USER_BUSY, NORMAL_TEMPORARY_FAILURE...).
      const bridgedEpoch = Number(header(event, "variable_bridge_epoch")) || 0;
      const customerAnswered = Number(answeredAt) > 0;
      answered = header(event, "variable_cc_agent_bridged") === "true" || bridgedEpoch > 0;
      bridgedEpochSec = bridgedEpoch;
      billsec = answered
        ? (bridgedEpoch > 0
          ? Math.max(0, Math.round(Number(hungUpAt) / 1000000 - bridgedEpoch))
          : Number(header(event, "variable_billsec")) || 0)
        : 0;
      hangupCause = answered
        ? "NORMAL_CLEARING"
        : customerAnswered
          ? "ABANDONED"
          : header(event, "variable_hangup_cause") || header(event, "Hangup-Cause") || "NO_ANSWER";
    } else if (isCallbackLeg) {
      // The customer's own leg: it was answered by the queue at once, so
      // "answered" means an agent was bridged in, and talk time runs from that
      // bridge. The queue script leaves these on the leg.
      const bridgedEpoch = Number(header(event, "variable_bridge_epoch")) || 0;
      answered = header(event, "variable_cc_agent_bridged") === "true" || bridgedEpoch > 0;
      billsec = answered
        ? Math.max(0, Math.round(Number(hungUpAt) / 1000000 - bridgedEpoch))
        : 0;
      hangupCause = answered
        ? "NORMAL_CLEARING"
        : header(event, "variable_cc_cause") || header(event, "variable_hangup_cause") || header(event, "Hangup-Cause") || "NO_ANSWER";
    } else {
      const billsecVar = Number(header(event, "variable_billsec"));
      billsec = Number.isFinite(billsecVar) && billsecVar > 0
        ? billsecVar
        : secondsBetween(answeredAt, hungUpAt);
      // How the far end finished. The agent's own leg usually ends with
      // NORMAL_CLEARING even when the customer never answered; the bridge result
      // is what the campaign needs.
      hangupCause =
        header(event, "variable_originate_disposition") ||
        header(event, "variable_last_bridge_hangup_cause") ||
        header(event, "variable_hangup_cause") ||
        header(event, "Hangup-Cause") ||
        "NORMAL_CLEARING";
      answered = billsec > 0 && (
        hangupCause === "SUCCESS" || hangupCause === "NORMAL_CLEARING" || !!answeredAt && Number(answeredAt) > 0
      );
    }

    // A customer calling a campaign number back: the router tags the leg and
    // sends it to the campaign's queue. Same outcome record, marked as a
    // callback, with the customer's number as the phone.
    const isCallback = isCallbackLeg;
    const phone = isCallback
      ? header(event, "Caller-Caller-ID-Number") || decode(header(event, "variable_sip_h_X-ContactNumber")) || ""
      : engineLeg
        // The dialled number as the engine sent it: the leg's own destination is
        // the carrier's routing form of it, and "outbound" once the campaign
        // context answered.
        ? decode(header(event, "variable_sip_h_X-ContactNumber")) || header(event, "Caller-Destination-Number") || ""
        : header(event, "Caller-Destination-Number") ||
          decode(header(event, "variable_sip_h_X-ContactNumber")) ||
          "";
    const didNumber =
      decode(header(event, "variable_effective_caller_id_number")) ||
      decode(header(event, "variable_sip_h_X-CallerId")) ||
      "";

    // The customer's leg carries the switch's verdict when detection ran.
    // A machine is not a person: the lead keeps its attempt count going
    // like a no-answer, and the record says why.
    const amdResult = header(event, "variable_mcm_amd_result") || "";
    const amdMessage = header(event, "variable_mcm_amd_message") === "left";
    if (amdResult === "MACHINE") {
      answered = false;
      hangupCause = amdMessage ? "VOICEMAIL_LEFT" : "ANSWERING_MACHINE";
    }

    return {
      domain,
      accountcode,
      // Only a person who was actually bridged is the call's agent.
      extension: engineLeg && !answered ? "" : extension,
      type: "CAMPAIGN",
      value: campaignUuid,
      CampaignNumberUuid: campaignNumberUuid,
      ContactUUID: decode(header(event, "variable_sip_h_X-ContactUuid")).trim() || null,
      CampaignType: decode(header(event, "variable_sip_h_X-CampaignType")).trim() || null,
      name: decode(header(event, "variable_sip_h_X-ContactName")).trim() || null,
      phone,
      direction: isCallback ? "inbound" : "outbound",
      didNumber: (isCallback ? header(event, "Caller-Destination-Number") : didNumber) || null,
      didName: null,
      time: microsToIso(hungUpAt) || new Date().toISOString(),
      hangupCause,
      status: answered ? "COMPLETED" : hangupCause,
      duration,
      billsec: answered ? billsec : 0,
      // The engine's own sip id (X-cid) is what the campaign service knows the
      // call by; a browser-dialled leg keeps its SIP Call-ID as before.
      sipcallID: (engineLeg ? header(event, "variable_sip_h_X-cid") : "") || header(event, "variable_sip_call_id") || null,
      callID: callUuid,
      category: isCallback ? "CALLBACK" : "CALL",
      contactType: "LEAD",
      isVoicemail: amdMessage,
      amdResult: amdResult || null,
      source: "switch",
      // The queue's routing record, when the leg carries one (skill match).
      ...routingFields(event),
      // What only the engine's customer leg can say.
      ...(engineLeg
        ? {
          engine: true,
          bridged: answered,
          talkSec: billsec,
          agentExtension: extension || null,
          bridgedAt: bridgedEpochSec > 0 ? new Date(bridgedEpochSec * 1000).toISOString() : null,
          answeredAt: Number(answeredAt) > 0 ? microsToIso(answeredAt) : null,
        }
        : {}),
    };
  }

  /** Fire-and-forget from the hangup handler. Never throws. */
  static async reportHangup(event: any): Promise<void> {
    // An agent leg of an engine call: remember who it was for the customer
    // leg's report. Never blocks the report.
    try { noteAgentLeg(event); } catch (err) { /* nothing to remember */ }
    let payload: Record<string, any> | null = null;
    try {
      payload = CampaignOutcomeController.buildPayload(event);
    } catch (err) {
      console.error("CampaignOutcome ~ buildPayload failed:", err);
      return;
    }
    if (!payload) return;
    const callUuid = String(payload.callID);
    if (reported.has(callUuid)) return;
    forget(callUuid);
    // A customer who called back and did not reach an agent has not used up
    // one of the campaign's attempts on themselves. The missed call is in the
    // call history; the lead stays exactly as it was so the dialer tries again.
    if (payload.category === "CALLBACK" && payload.status !== "COMPLETED") {
      console.log(`CampaignOutcome ~ callback from ${payload.phone} for lead ${payload.CampaignNumberUuid} was not answered (${payload.hangupCause}); lead left unchanged`);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RELAY_TIMEOUT_MS);
    try {
      const response = await fetch(RELAY_URL, {
        method: "POST",
        headers: relayHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await response.text();
      console.log(
        `CampaignOutcome ~ reported call=${callUuid} lead=${payload.CampaignNumberUuid} cause=${payload.hangupCause} billsec=${payload.billsec} -> HTTP ${response.status} ${text.slice(0, 160)}`,
      );
    } catch (err) {
      console.error(`CampaignOutcome ~ report failed call=${callUuid}:`, err);
    } finally {
      clearTimeout(timer);
    }
  }
}
