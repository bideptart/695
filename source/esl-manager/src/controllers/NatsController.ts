"use strict";
import { connect, JSONCodec } from "nats";
import { CallController } from "./CallController";
import { CampaignController } from "./CampaignController";
import { CallCenterController } from "./CallCenterController";
import { TranscriptController } from "./TranscriptController";
import { MonitorController } from "./MonitorController";
import { ParkController } from "./ParkController";
import { HeldController } from "./HeldController";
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

  private static resolveDomainFromTrackedCall(event: any): string {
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
      const call: any = CallController.getSentimentCallPayload({ callUUID, calledUniqueId, bLegUuid });
      return normalizeMaybeUnknown(call?.domain);
    } catch (err) {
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
            case "call-transfer":
              CallController.transferUuid(jsn);
              break;
            case "call-seperate":
              CallController.seperateCall(jsn);
              break;
            case "merge-call":
              CallController.mergeCall(jsn);
              break;
            case "call-monitor":
              // fire-and-forget path (socket "call-monitor" / HTTP relay);
              // the request/reply path is callcenter.monitor below.
              MonitorController.monitorCall(jsn).then((result) => {
                console.log("call-monitor result:", JSON.stringify(result));
              });
              break;
          }
          // CallController.eslEvent(jc.decode(m.data));
        }
      })();

      // ---- supervisor monitoring + live snapshot (request/reply) ----
      // callcenter.monitor        {mode, domain, supervisor_extension, target_uuid|agent_extension}
      // callcenter.live.snapshot  {domain}  -> every tracked call still on the switch
      const monitorSub = nc.subscribe("callcenter.monitor");
      (async () => {
        for await (const m of monitorSub) {
          let response: any;
          try {
            const req: any = jc.decode(m.data);
            response = await MonitorController.monitorCall(req);
          } catch (err) {
            response = { ok: false, error: err?.message || "monitor failed" };
          }
          try {
            m.respond(jc.encode({ response }));
          } catch (err) {
            console.warn("callcenter.monitor respond failed:", err?.message || err);
          }
        }
      })();

      const snapshotSub = nc.subscribe("callcenter.live.snapshot");
      (async () => {
        for await (const m of snapshotSub) {
          let response: any;
          try {
            const req: any = jc.decode(m.data);
            const snap = await CallController.liveSnapshot({ domain: req?.domain, fsServer: req?.fsServer });
            response = { status: 200, ...snap };
          } catch (err) {
            response = { status: 500, verified: false, count: 0, rows: [], error: err?.message || "snapshot failed" };
          }
          try {
            m.respond(jc.encode({ response }));
          } catch (err) {
            console.warn("callcenter.live.snapshot respond failed:", err?.message || err);
          }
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

      // callcenter.held.calls  {domain}  -> every call on hold in that tenant (read-only)
      const heldSub = nc.subscribe("callcenter.held.calls");
      (async () => {
        for await (const m of heldSub) {
          let response: any;
          try {
            const req: any = jc.decode(m.data);
            response = await HeldController.heldCalls({ domain: req?.domain, fsServer: req?.fsServer });
          } catch (err) {
            response = { ok: false, rows: [], error: err?.message || "held calls failed" };
          }
          try {
            m.respond(jc.encode({ response }));
          } catch (err) {
            console.warn("callcenter.held.calls respond failed:", err?.message || err);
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
          try {
            for (const item of jsn as any[]) {
              try {
                CampaignController.originateCall(item);
                msg.respond(jc.encode({ status: 200, success: true, data: { message: "Call originated successfully", }, }),);
              } catch (err) {
                console.error(
                  "Error calling originateCallInternal for item",
                  item,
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
      if (!normalizedEvent.domain) {
        // A call-end for an untracked leg used to go out with domain "" and
        // socket-api dropped it ("emitRoom skipped because room is empty"),
        // leaving the row on every Monitoring screen for good.
        const trackedDomain = this.resolveDomainFromTrackedCall(normalizedEvent);
        if (trackedDomain) {
          normalizedEvent.domain = trackedDomain;
        }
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
