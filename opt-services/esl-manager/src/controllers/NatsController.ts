"use strict";
import { connect, JSONCodec } from "nats";
import { CallController } from "./CallController";
import { ParkController } from "./ParkController";
import { CampaignController } from "./CampaignController";
import { CallCenterController } from "./CallCenterController";
import { TranscriptController } from "./TranscriptController";
import { attachCallTiming } from "../utils/callTiming";
import { getCurrentEventMetadata } from "../utils/EventSequencer";
const server = process.env.SERVER;
const options = { reconnectTimeWait: 5 * 1000, servers: server };

const jc = JSONCodec();
let nc = null;
const publishedCallEnds = new Map<string, number>();
const CALL_END_DEDUP_WINDOW_MS = 5000;

const normalizeMaybeUnknown = (value: any): string => {
  if (value === undefined || value === null) {
    return "";
  }

  const normalized = String(value).trim();
  if (!normalized) {
    return "";
  }

  const lowered = normalized.toLowerCase();
  if (lowered === "unknown" || lowered === "undefined" || lowered === "null") {
    return "";
  }

  return normalized;
};

const enrichTranscriptRequest = (payload: any) => {
  if (!payload || payload.type !== "transcript") {
    return payload;
  }

  const enrichedPayload = { ...payload };

  enrichedPayload.agent_extension = normalizeMaybeUnknown(enrichedPayload.agent_extension);
  enrichedPayload.agent_name = normalizeMaybeUnknown(enrichedPayload.agent_name);
  enrichedPayload.contact_name = normalizeMaybeUnknown(enrichedPayload.contact_name);
  enrichedPayload.contact_number = normalizeMaybeUnknown(
    enrichedPayload.contact_number ?? enrichedPayload.contact_phone,
  );
  enrichedPayload.contact_phone = normalizeMaybeUnknown(enrichedPayload.contact_phone);
  enrichedPayload.agent_number = normalizeMaybeUnknown(enrichedPayload.agent_number);
  enrichedPayload.direction = normalizeMaybeUnknown(enrichedPayload.direction);

  return enrichedPayload;
};

const buildCallParties = (event: any) => {
  const direction = normalizeMaybeUnknown(event?.direction).toLowerCase();

  switch (direction) {
    case "inbound":
      return {
        from: {
          name: event.caller_name || "Unknown Contact",
          number: event.caller_number || "",
        },
        to: {
          name: event.agent_name || "",
          number: event.agent_extension || "Waiting for Agent",
        },
      };
    case "outbound":
      return {
        from: {
          name: event.agent_name || event.caller_number,
          number: event.agent_extension || event.caller_number,
        },
        to: {
          name: event.contact_name || "Unknown Contact",
          number: event.called_number || "",
        },
      };
    default:
      return {
        from: {
          name: event.agent_name || event.caller_number,
          number: event.agent_extension || event.caller_number,
        },
        to: {
          name: event.contact_name || event.called_number,
          number: event.called_number || "",
        },
      };
  }
};

export class NatsController {
  private static normalizeSipCallId(value: any): string {
    const normalized = normalizeMaybeUnknown(value);
    if (!normalized) {
      return "";
    }

    if (normalized.includes("@")) {
      return normalized.split("@")[0];
    }

    return normalized;
  }

  private static resolveSipCallIdFromPayload(event: any): string {
    if (!event || typeof event !== "object") {
      return "";
    }

    return this.normalizeSipCallId(event["sip_call_id"] || event["sipCallId"] || event["variable_sip_h_X-cid"] || event["variable_sip_h_X-CID"] || event["sip_h_X-cid"] || event["sip_h_X-CID"] || event["x-cid"] || event["X-CID"] || event["variable_sip_call_id"]);
  }

  private static resolveSipCallIdFromTrackedCall(event: any): string {
    if (!event || typeof event !== "object") {
      return "";
    }

    const callUUID = event.call_uuid || event.callUuid || event.member_uuid || event.memberUuid || "";
    const calledUniqueId = event.channel_uuid || event.channelUuid || "";
    const bLegUuid = event.b_leg_uuid || event.bLegUuid || event.bridge_uuid || event.bridgeUuid || "";

    if (!callUUID && !calledUniqueId && !bLegUuid) {
      return "";
    }

    try {
      const call: any = CallController.getSentimentCallPayload({ callUUID, calledUniqueId, bLegUuid, });

      return this.normalizeSipCallId(call?.sipCallId || call?.sip_call_id);
    } catch (err) {
      console.warn("Failed to resolve sip_call_id from tracked call state:", err?.message || err);
      return "";
    }
  }

  public static async init() {
    try {
      nc = await connect(options);

      const cf = nc.subscribe("callfsevents");
      (async () => {
        for await (const m of cf) {
          let jsn = jc.decode(m.data);
          console.log(`NatsController callfsevents:`, jsn["type"]);
          console.log("Transcript request payload:", JSON.stringify(jsn));
          switch (jsn["type"]) {
            case "add-call-conf":
              CallController.addCallToConf(jsn);
              break;
            case "remove-call-conf":
              CallController.removeCallToConf(jsn);
              break;
            case "call-hangup":
              CallController.hangupUuid(jsn);
              break;
            case "park-call":
              CallController.parkCall(jsn);
              break;
            case "call-transfer":
              CallController.transferUuid(jsn);
              break;
            case "call-seperate":
              CallController.seperateCall(jsn);
              break;
            case "merge-call":
              CallController.mergeCall(jsn);
              break;
            // MCM_CONF_MEMBER_CONTROL:nats-route
            case "conf-member-control":
              CallController.controlConferenceMember(jsn);
              break;
          }
          // CallController.eslEvent(jc.decode(m.data));
        }
      })();

      // callcenter.park.lots  {domain}  -> every call parked in that tenant's lot (read-only)
      const parkSub = nc.subscribe("callcenter.park.lots");
      (async () => {
        for await (const m of parkSub) {
          let response: any;
          try {
            const req: any = jc.decode(m.data);
            response = await ParkController.parkLots({ domain: req?.domain, fsServer: req?.fsServer });
          } catch (err) {
            response = { ok: false, lot: "", rows: [], error: err?.message || "park lots failed" };
          }
          try {
            m.respond(jc.encode({ response }));
          } catch (err) {
            console.warn("callcenter.park.lots respond failed:", err?.message || err);
          }
        }
      })();

      const cc = nc.subscribe("cacheevents");
      (async () => {
        for await (const m of cc) {
          let jsn: any = jc.decode(m.data);
          console.log("Received cacheevents:", jsn.type || jsn.action);

          // Handle both type and action fields for flexibility
          const eventType = jsn["type"] || jsn["action"];

          switch (eventType) {
            case "update-queue":
              CallCenterController.updateQueue(jsn);
              break;
            case "remove-queue":
            case "delete-queue":
              CallCenterController.removeQueue(jsn);
              break;
            case "add-queue":
              CallCenterController.addQueue(jsn);
              break;
          }
        }
        // console.log("subscription closed");
      })();

      /* MCM_LIVE_SNAPSHOT_V1:B - callcenter.live.snapshot {domain} -> that company's calls in progress */
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require("./mcm-live-snapshot.cjs").register({
          nc,
          codec: jc,
          source: () => CallController.mcmLiveSnapshotSource(),
        });
      } catch (err) {
        console.warn("[MCM_LIVE_SNAPSHOT_V1] snapshot responder not registered:", err?.message || err);
      } /* MCM_LIVE_SNAPSHOT_V1:B_END */

      const transcript = nc.subscribe("transcript.request");
      (async () => {
        for await (const m of transcript) {
          let jsn: any = jc.decode(m.data);
          console.log(
            "NATS: transcript.request received with type:",
            jsn["type"],
          );

          switch (jsn["type"]) {
            case "transcript":
              jsn = enrichTranscriptRequest(jsn);
              jsn.sentiment_monitoring = jsn.sentiment_monitoring ?? jsn.sentimentMonitoring ?? jsn.monitoring?.sentiment ?? true;
              console.log("Starting transcription with flexible call identification",);
              console.log("Transcript request payload:", JSON.stringify(jsn));
              TranscriptController.startTrans(jsn);
              break;
            case "transcript-stop":
              console.log("Stopping transcription for:", jsn.sipCallId);
              TranscriptController.stopTrans(jsn);
              break;
            case "transcript-restart":
              console.log("Restarting transcription for:", jsn.sipCallId);
              TranscriptController.restartTrans(jsn);
              break;
            default:
              console.warn("Unknown transcript request type:", jsn["type"]);
          }
        }
      })();

      const cam = nc.subscribe("campaign-system-events-response");
      (async () => {
        for await (const msg of cam) {
          let jsn: any = jc.decode(msg.data);
          // The originate results this process publishes on the same subject
          // (publishOriginateResult) are not originate requests: skip them.
          if (NatsController.isOriginateResult(jsn)) continue;
          try {
            for (const item of jsn as any[]) {
              try {
                // Awaited, so a failure (no credit, no carrier, rate lookup,
                // switch not connected) is caught here and reported, instead
                // of a promise nobody listens to and a reply that says
                // "originated" before anything was tried.
                const sent = await CampaignController.originateCall(item, (reply) => NatsController.publishOriginateResult(item, reply));
                NatsController.publishOriginateResult(item, { ok: true, stage: "esl-manager", sipCallId: sent?.sipCallId || "", carrier: sent?.carrier || "" });
                msg.respond(jc.encode({ status: 200, success: true, data: { message: "Call originated successfully", }, }),);
              } catch (err) {
                console.error(
                  "Error calling originateCallInternal for item",
                  item,
                  err,
                );
                NatsController.publishOriginateResult(item, { ok: false, stage: "esl-manager", error: err });
                msg.respond(
                  jc.encode({
                    status: 422,
                    success: false,
                    error: {
                      message: err.message || "Unknown error",
                    },
                  }),
                );
              }
            }
          } catch (err) {
            console.error(
              "Error handling campaign-system-events-response payload",
              err,
            );
            msg.respond(
              jc.encode({
                status: 422,
                success: false,
                error: {
                  message: err.message || "Unknown error",
                },
              }),
            );
          }
        }
        console.log("subscription closed");
      })();
      await nc.closed().then(async () => {
        nc = null;
        await delay(5000);
        NatsController.init();
      });
    } catch (err) {
      console.log("NatsController ~ init ~ err:", err);
      nc = null;
      await delay(5000);
      NatsController.init();
    }
  }

  /** A message on campaign-system-events-response that is one of this
   *  process's own originate results, not a list of originate requests. */
  public static isOriginateResult(payload: any): boolean {
    return !!payload && !Array.isArray(payload) && typeof payload === "object"
      && typeof payload.type === "string" && payload.type.startsWith("originate-");
  }

  /** Tell the campaign service what became of an originate request, on the
   *  subject it already uses (campaign-system-events-response), as one object
   *  (never an array, which is the shape of a request):
   *    originate-sent    the command reached the switch (sip id, carrier)
   *    originate-failed  it never did (stage esl-manager, reason, message)
   *    originate-reply   the switch's own answer to the command (ok, cause)
   *  Never throws; without a connection nothing is published. */
  public static publishOriginateResult(item: any, result: any): void {
    if (!nc) return;
    const request = item || {};
    const outcome = result || {};
    const sipCallId = String(request.sipCallId || request.sip_call_id || outcome.sipCallId || "");
    const type = outcome.stage === "esl-manager"
      ? (outcome.ok ? "originate-sent" : "originate-failed")
      : "originate-reply";
    const event: any = {
      type,
      source: "esl-manager",
      at: new Date().toISOString(),
      sip_call_id: sipCallId,
      sipCallId,
      campaign_uuid: String(request.campaignId || ""),
      campaignId: String(request.campaignId || ""),
      campaign_number_uuid: String(request.campaignNumberId || ""),
      campaignNumberId: String(request.campaignNumberId || ""),
      contact_uuid: String(request.contactId || ""),
      domain: String(request.domain || ""),
      company_uuid: String(request.companyId || ""),
      campaign_type: String(request.campaignType || ""),
    };
    if (type === "originate-sent") {
      event.carrier = String(outcome.carrier || "");
    } else if (type === "originate-failed") {
      event.stage = "esl-manager";
      event.reason = CampaignController.originateFailureReason(outcome.error);
      event.message = String(outcome.error?.message || outcome.error || "");
    } else {
      event.stage = "switch";
      event.ok = !!outcome.ok;
      event.cause = String(outcome.cause || "");
      event.detail = String(outcome.detail || "");
    }
    try {
      nc.publish("campaign-system-events-response", jc.encode(event));
      console.log(`[campaign] ${type} sip=${sipCallId} lead=${event.campaign_number_uuid}${event.reason ? " reason=" + event.reason : ""}${event.cause ? " cause=" + event.cause : ""}`);
    } catch (err) {
      console.error("publishOriginateResult failed:", err?.message || err);
    }
  }

  public static async publishasr(event) {
    if (nc) {
      nc.publish("transcript-upload", jc.encode(event));
    }
  }

  public static async publish(event) {
    if (nc) {
      nc.publish("fsevents", jc.encode(attachCallTiming(event)));
    }
  }

  public static async publishTranscriptAndSentiment(event) {
    if (nc) {
      let subject = "transcript.events";
      if (event.action) {
        switch (event.action) {
          case "transcript-event":
            subject = "transcript.transcript-event";
            break;
          case "transcript-sentiment":
            subject = "transcript.transcript-sentiment";
            break;
          default:
            subject = "transcript.events";
        }
      }
      nc.publish(subject, jc.encode(attachCallTiming(event)));
    }
  }

  public static async publishCallcenterEvents(event) {
    if (nc) {
      const now = Date.now();
      for (const [key, timestamp] of publishedCallEnds.entries()) {
        if (now - timestamp > CALL_END_DEDUP_WINDOW_MS) {
          publishedCallEnds.delete(key);
        }
      }

      const enrichedEvent = attachCallTiming(event);
      const normalizedEvent = { ...enrichedEvent };
      const sequencedMetadata = getCurrentEventMetadata();
      normalizedEvent.event_ts = normalizedEvent.event_ts || new Date().toISOString();
      if (sequencedMetadata) {
        normalizedEvent.event_key = normalizedEvent.event_key || sequencedMetadata.event_key;
        normalizedEvent.event_seq = normalizedEvent.event_seq || sequencedMetadata.event_seq;
        if (sequencedMetadata.fs_event_sequence) {
          normalizedEvent.fs_event_sequence = normalizedEvent.fs_event_sequence || sequencedMetadata.fs_event_sequence;
        }
        if (sequencedMetadata.fs_event_date_timestamp) {
          normalizedEvent.fs_event_date_timestamp = normalizedEvent.fs_event_date_timestamp || sequencedMetadata.fs_event_date_timestamp;
        }
        if (sequencedMetadata.fs_event_name) {
          normalizedEvent.fs_event_name = normalizedEvent.fs_event_name || sequencedMetadata.fs_event_name;
        }
      }
      const resolvedSipCallId =
        this.resolveSipCallIdFromPayload(normalizedEvent) ||
        this.resolveSipCallIdFromTrackedCall(normalizedEvent);
      if (resolvedSipCallId) {
        normalizedEvent.sip_call_id = resolvedSipCallId;
      }
      const { from, to } = buildCallParties(normalizedEvent);
      from.number = (from.number ? from.number.split("_")[0].replace(/_web$|_hw$/, "") : "")
      to.number = (to.number ? to.number.split("_")[0].replace(/_web$|_hw$/, "") : "")
      normalizedEvent.from = from;
      normalizedEvent.to = to;
      let subject = "callcenter.events";

      if (normalizedEvent.type) {
        switch (normalizedEvent.type) {
          case "agent-status-change":
          case "agent-state-change": // Map to same subject
            subject = "callcenter.agent-status-change";
            break;
          case "member-offered":
            subject = "callcenter.member-offered";
            break;
          case "bridge-failed":
            subject = "callcenter.bridge-failed";
            break;
          case "call-start":
          case "member-queue-start": // Convert to call-start
            subject = "callcenter.call-start";
            break;
          // case "call-update":
          //   subject = "callcenter.call-update";
          //   break;
          case "conference-update":
            subject = "callcenter.conference-update";
            break;
          case "call-sentiment-partial":
            subject = "callcenter.call-sentiment-partial";
            break;
          case "call-sentiment-final":
            subject = "callcenter.call-sentiment-final";
            break;
          case "call-tags-final":
            subject = "callcenter.call-tags-final";
            break;
          case "call-human-handoff":
            subject = "callcenter.call-human-handoff";
            break;
          case "call-ringing":
            subject = "callcenter.call-ringing";
            break;
          case "call-hold":
            subject = "callcenter.call-hold";
            break;
          case "call-unhold":
            subject = "callcenter.call-unhold";
            break;
          case "call-bridge":
          case "member-bridged": // Convert to call-bridge
            subject = "callcenter.call-bridge";
            break;
          case "queue-call-bridge":
            subject = "callcenter.queue-call-bridge";
            break;
          case "call-answered":
            subject = "callcenter.call-answered";
            break;
          case "call-waiting":
            subject = "callcenter.call-waiting";
            break;
          case "member-queue-end":
          case "call-end":
            subject = "callcenter.call-end";
            normalizedEvent.type = "call-end";
            break;
          case "conference-end":
            subject = "callcenter.conference-end";
            break;
          default:
            subject = "callcenter.events";
        }
      }

      nc.publish(subject, jc.encode(normalizedEvent));

      // Also emit to websocket clients for real-time UI updates
      NatsController.publishEvent("socket.emitRoom", {
        socketId: normalizedEvent.domain,
        emitter: subject,
        payload: normalizedEvent,
      });
    }
  }

  public static async publishEvent(
    subject: string,
    data: any,
    timeout = 2000,
  ): Promise<any> {
    if (!nc) {
      console.error("NATS connection not initialized");
      return {
        status: 200,
        data: [],
      };
    }

    try {
      const msg = await nc.request(subject, jc.encode(data), {
        timeout,
      });

      const decodeData: any = jc.decode(msg.data);
      return decodeData.response;
    } catch (err) {
      console.error(`NATS request to ${subject} failed:`, err.message);
      return {
        status: 200,
        data: [],
      };
    }
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
