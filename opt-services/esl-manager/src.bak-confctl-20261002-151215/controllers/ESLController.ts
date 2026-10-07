"use strict";

import ESL from "modesl";
import { CallController } from "./CallController";
import { CallCenterController } from "./CallCenterController";
import { eventSequencer } from "../utils/EventSequencer";
export const fsServer = process.env.FSSERVER;
const eslHost = process.env.ESLHOST;
const eslPort = process.env.ESLPORT;
const eslPassword = process.env.ESLPASSWORD;
let esl = null;

const normalizeEventValue = (value: any): string => {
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

  return normalized.includes("@") ? normalized.split("@")[0] : normalized;
};

const getEventHeader = (event: any, ...names: string[]): string => {
  for (const name of names) {
    try {
      const value = event?.getHeader?.(name);
      const normalized = normalizeEventValue(value);
      if (normalized) {
        return normalized;
      }
    } catch (err) {
      // modesl may throw for missing headers; fall through to array lookup.
    }
  }

  if (Array.isArray(event?.headers)) {
    for (const name of names) {
      const header = event.headers.find((item: any) => item?.name === name);
      const normalized = normalizeEventValue(header?.value);
      if (normalized) {
        return normalized;
      }
    }
  }

  return "";
};

const toCallKey = (value: string): string => `call:${value}`;
const toConferenceKey = (value: string): string => `conf:${value}`;

const resolveSequencerRoute = (event: any) => {
  const eventType = normalizeEventValue(event?.type) || "UNKNOWN";
  const eventSubclass = getEventHeader(event, "Event-Subclass");
  const fsMetadata = {
    fs_event_sequence: getEventHeader(event, "Event-Sequence"),
    fs_event_date_timestamp: getEventHeader(event, "Event-Date-Timestamp"),
    fs_event_name: getEventHeader(event, "Event-Name") || eventType,
  };

  if (eventType === "CUSTOM" && eventSubclass === "conference::maintenance") {
    const conferenceValues = [
      getEventHeader(event, "Conference-Name"),
      getEventHeader(event, "conference_name"),
      getEventHeader(event, "Conference-Unique-ID"),
      getEventHeader(event, "confId"),
      getEventHeader(event, "conf_id"),
      getEventHeader(event, "variable_conference_name"),
    ].filter(Boolean);
    const primary = conferenceValues[0];
    if (!primary) {
      const fallback = `conf:unknown:${eventType}`;
      console.warn("EVENT_SEQUENCER using fallback conference key", {
        event_type: eventType,
        event_subclass: eventSubclass,
        fs_event_sequence: fsMetadata.fs_event_sequence,
      });
      return { key: fallback, aliases: [fallback], metadata: fsMetadata };
    }
    const aliases = conferenceValues.map(toConferenceKey);
    return { key: toConferenceKey(primary), aliases, metadata: fsMetadata };
  }

  const callValues = [
    getEventHeader(event, "variable_sip_h_X-cid", "variable_sip_h_X-CID", "sip_h_X-cid", "sip_h_X-CID"),
    getEventHeader(event, "Channel-Call-UUID"),
    getEventHeader(event, "Unique-ID"),
    getEventHeader(event, "Other-Leg-Unique-ID"),
    getEventHeader(event, "variable_uuid"),
  ].filter(Boolean);
  const primary = callValues[0];
  if (!primary) {
    const fallback = `call:unknown:${eventType}`;
    console.warn("EVENT_SEQUENCER using fallback call key", {
      event_type: eventType,
      fs_event_sequence: fsMetadata.fs_event_sequence,
    });
    return { key: fallback, aliases: [fallback], metadata: fsMetadata };
  }

  const aliases = callValues.map(toCallKey);
  return { key: toCallKey(primary), aliases, metadata: fsMetadata };
};

export class ESLController {
  public static async init() {
    // Clean up old connection if exists - only remove our custom listeners
    if (esl) {
      esl.removeListener("esl::**", this.handleEvent);
      esl.removeListener("error", this.handleError);
      esl.removeListener("esl::ready", this.handleReady);
      esl.removeListener("esl::end", this.handleEnd);
      esl = null;
    }

    esl = new ESL.Connection(eslHost, eslPort, eslPassword, () => {
      console.log("ESL.Connection");

      esl.api("status", function (res) {
        //res is an esl.Event instance
        console.log(res.getBody());
      });

      // Subscribe to specific events instead of ALL for better performance
      const events = [
        "CHANNEL_CREATE",
        "CHANNEL_BRIDGE",
        "CHANNEL_UNBRIDGE",
        "CHANNEL_ORIGINATE",
        "CHANNEL_HANGUP",
        "CHANNEL_ANSWER",
        "CHANNEL_HOLD",
        "CHANNEL_UNHOLD",
        "CHANNEL_STATE",
        "CHANNEL_CALLSTATE",
        "BACKGROUND_JOB",
        // subscribe to all CUSTOM events and specifically the callcenter::info subclass
        "CUSTOM conference::maintenance", // For add-member and del-member events
        "CUSTOM callcenter::info",
        "CUSTOM callcenter::queue",
      ];

      esl.subscribe(events, () => {
        console.log("Subscribed to events:", events.join(", "));
      });

      // Register event handler
      esl.on("esl::**", this.handleEvent);
    });

    esl.on("error", this.handleError);
    esl.on("esl::ready", this.handleReady);
    esl.on("esl::end", this.handleEnd);
  }

  private static handleEvent = (event: any) => {
    console.log("ESLController ~ handleEvent ~ event?.type:", event?.type);
    if (!event) return; // Skip if event is undefined

    event.fsServer = fsServer;
    switch (event?.type) {
      case "CHANNEL_CREATE":
      case "CHANNEL_BRIDGE":
      case "CHANNEL_UNBRIDGE":
      case "CHANNEL_ORIGINATE":
      case "CHANNEL_HANGUP":
      case "BACKGROUND_JOB":
      case "CHANNEL_ANSWER":
      case "CHANNEL_HOLD":
      case "CHANNEL_UNHOLD":
      case "CHANNEL_STATE":
      case "CHANNEL_CALLSTATE":
        ESLController.dispatchCallControllerEvent(event);
        break;
      case "CUSTOM":
        const eventSubclass = event.getHeader("Event-Subclass");
        // Log callcenter::queue events
        if (eventSubclass === "callcenter::queue") {
          const headers = {};
          if (Array.isArray(event.headers)) {
            event.headers.forEach((h: any) => {
              if (h && h.name && h.value) {
                headers[h.name] = h.value;
              }
            });
          }
          // console.log("All Headers:", JSON.stringify(headers, null, 2));
          // console.log("==============================");

          // Route callcenter::queue events to CallCenterController for processing and NATS publishing
          CallCenterController.eslCallcenterQueueEvent(event);
        } else if (eventSubclass === "callcenter::info") {
          // Route callcenter::info events to CallCenterController
          CallCenterController.eslCallcenterEvent(event);
        } else {
          // Only route non-callcenter events to CallController
          ESLController.dispatchCallControllerEvent(event);
        }
        break;
    }
  };

  private static dispatchCallControllerEvent(event: any): void {
    event.fsServer = fsServer;

    const task = () => CallController.eslEvent(event);
    if (!eventSequencer.isEnabled()) {
      void Promise.resolve().then(task).catch((err) => {
        console.error("CallController ESL event handler failed", err?.message || err);
      });
      return;
    }

    const route = resolveSequencerRoute(event);
    eventSequencer.enqueue(
      route.key,
      route.aliases,
      event?.type || "UNKNOWN",
      route.metadata,
      task,
    );
  }

  private static handleError = async (error: any) => {
    console.log("FreeSWITCH ESL Error");
    console.log(error);
    esl = null;
    if (error.code === "ECONNREFUSED") {
      await delay(5000);
      ESLController.init();
    }
  };

  private static handleReady = () => {
    console.log("Connected to FreeSWITCH ESL");
  };

  private static handleEnd = async () => {
    console.log("FreeSWITCH ESL connection closed");
    esl = null;
    await delay(5000);
    ESLController.init();
  };

  /** Send a background API command. Resolves true once the command was handed
   *  to the switch, false when there is no connection (nothing was sent) - a
   *  caller that needs to know, such as a campaign originate, can tell the
   *  difference; every other caller ignores the value as before. */
  public static async event(event, cb = null): Promise<boolean> {
    if (!esl || fsServer !== event.fsServer) {
      return false;
    }
    await esl.bgapi(event.command, event.arg, (result) => {
      if (typeof cb === "function") {
        return cb(result);
      }
    });
    return true;
  }

  /** Run a dialplan application on a live channel. Unlike the API line this
   *  carries arguments with spaces, which valet_park needs. */
  public static execute(app: string, arg: string, uuid: string, targetFsServer = fsServer) {
    if (!esl || targetFsServer !== fsServer) {
      console.warn(`ESL execute skipped app=${app} uuid=${uuid}: not connected`);
      return;
    }
    esl.execute(app, arg, uuid, (result) => {
      try {
        console.log(`ESL execute ${app} on ${uuid}:`, result?.getHeader?.("Reply-Text") || "sent");
      } catch (err) {
        console.log(`ESL execute ${app} on ${uuid}: sent`);
      }
    });
  }

  public static async api(command: string, arg = "", targetFsServer = fsServer): Promise<string> {
    return new Promise((resolve) => {
      if (!esl || targetFsServer !== fsServer) {
        resolve("");
        return;
      }

      const fullCommand = [command, arg].filter(Boolean).join(" ").trim();
      esl.api(fullCommand, (result) => {
        try {
          resolve(result?.getBody?.() || "");
        } catch (err) {
          console.warn(`ESL api failed command=${fullCommand}`, err);
          resolve("");
        }
      });
    });
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
