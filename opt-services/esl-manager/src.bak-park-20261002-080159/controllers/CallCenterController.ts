import { ESLController } from "./ESLController";
import { QueueStatsController } from "./QueueStatsController";
import { NatsController } from "./NatsController";
import { CallController } from "./CallController";

// Deduplication cache for bridge-failed events
// Key: agent_name:member_uuid:timestamp, Value: timestamp processed
const processedBridgeFailures = new Map<string, number>();
const DEDUP_TIMEOUT_MS = 5000; // Keep dedup entries for 5 seconds

export class CallCenterController {
  private static normalizeMaybeUnknown(value: string | null): string {
    if (!value) {
      return "";
    }

    const normalized = value.toString().trim();
    if (!normalized) {
      return "";
    }

    const lowered = normalized.toLowerCase();
    if (lowered === "unknown" || lowered === "undefined" || lowered === "null") {
      return "";
    }

    return normalized;
  }

  private static parseContextPath(value: string | null): string[] {
    if (!value) {
      return [];
    }

    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => typeof item === "string" && item.trim());
      }
    } catch (err) {
      // Fall back to a simple split when the payload is not JSON.
    }

    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  /**
   * Helper function to parse headers from modesl Event
   * Headers are stored as an array of { name, value } objects
   */
  private static getHeadersMap(event: any): { [key: string]: string } {
    const headerMap = {};
    if (Array.isArray(event.headers)) {
      for (const header of event.headers) {
        if (header && typeof header === 'object' && header.name && header.value) {
          headerMap[header.name] = header.value;
        }
      }
    }
    return headerMap;
  }

  /**
   * Helper function to safely get header value with fallbacks
   */
  private static getHeader(
    headerMap: any,
    ...names: string[]
  ): string | null {
    for (const name of names) {
      if (headerMap[name]) {
        return headerMap[name];
      }
    }
    return null;
  }

  private static normalizeSipCallId(value: string | null): string {
    const normalized = this.normalizeMaybeUnknown(value);
    if (!normalized) {
      return "";
    }

    if (normalized.includes("@")) {
      return normalized.split("@")[0];
    }

    return normalized;
  }

  private static resolveSipCallId(headerMap: any): string {
    return this.normalizeSipCallId(
      this.getHeader(
        headerMap,
        "variable_sip_h_X-cid",
        "sip_h_X-cid",
        "sip_call_id",
      ),
    );
  }

  private static isTruthy(value: string | null): boolean {
    if (!value) {
      return false;
    }
    return value === "true";
  }

  private static extractDomain(value: string | null): string | null {
    if (!value || !value.includes("@")) {
      return null;
    }

    const domainPart = value.split("@").pop();
    if (!domainPart) {
      return null;
    }

    return domainPart.split(/[;:>]/)[0] || null;
  }

  private static resolveDomain(headerMap: any): string | null {
    return this.getHeader(
      headerMap,
      "variable_sip_h_X-Domain",
      "sip_h_X-Domain",
    )
      || this.getHeader(headerMap, "domain")
      || this.extractDomain(this.getHeader(headerMap, "CC-Agent"))
      || this.extractDomain(this.getHeader(headerMap, "agent_name"))
      || this.extractDomain(this.getHeader(headerMap, "Other-Leg-Channel-Name"))
      || this.extractDomain(this.getHeader(headerMap, "other_leg_channel"))
      || this.extractDomain(this.getHeader(headerMap, "Channel-Name"));
  }

  private static getQueueForwardType(queueUUID: string | null, queue: string | null): string {
    return queueUUID || queue ? "QUEUE" : "";
  }

  private static getQueueForwardValue(headerMap: any): string {
    return this.getHeader(
      headerMap,
      "sip_h_X-Queue"
    );
  }

  private static getQueueForwardName(headerMap: any): string {
    return this.getHeader(
      headerMap,
      "sip_h_X-ForwardName"
    );
  }

  private static getMeaningfulAgentValue(...values: Array<string | null>): string {
    for (const value of values) {
      const normalized = this.normalizeMaybeUnknown(value);
      if (normalized) {
        return normalized;
      }
    }

    return "";
  }


  private static buildNormalizedQueueBaseEvent(headerMap: any, eventType: string): any {
    const queue = this.getHeader(headerMap, "queue", "queue_id", "CC-Queue");
    const queueUUID = this.getHeader(headerMap, "queue_uuid", "queue_id", "CC-Queue");
    const memberUUID = this.getHeader(headerMap, "member_uuid", "CC-Member-UUID");
    const callUUID =
      this.getHeader(headerMap, "call_uuid")
      || memberUUID
      || this.getHeader(headerMap, "channel_uuid");
    const calledNumber = this.getHeader(
      headerMap,
      "called_number",
      "Caller-Destination-Number",
      "destination_number"
    );
    const event: any = {
      timestamp: new Date().toISOString(),
      type: eventType,
      domain: this.resolveDomain(headerMap),
    };
    const resolvedSipCallId = this.resolveSipCallId(headerMap);

    const assignIfPresent = (key: string, value: string | null) => {
      if (value) {
        event[key] = value;
      }
    };

    assignIfPresent("queue", queue);
    assignIfPresent("queue_name", this.getHeader(headerMap, "queue_name", "cc_queue_name"));
    assignIfPresent("queue_uuid", queueUUID);
    assignIfPresent("member_uuid", memberUUID);
    assignIfPresent("call_uuid", callUUID);
    assignIfPresent("caller_number", this.getHeader(headerMap, "did_number"));
    assignIfPresent("called_number", calledNumber);
    assignIfPresent("channel_uuid", this.getHeader(headerMap, "channel_uuid"));
    assignIfPresent("sip_call_id", resolvedSipCallId);
    assignIfPresent("bridge_uuid", this.getHeader(headerMap, "bridge_uuid"));
    assignIfPresent("b_leg_uuid", this.getHeader(headerMap, "b_leg_uuid", "bridge_uuid"));
    assignIfPresent("direction", this.getHeader(headerMap, "direction"));
    assignIfPresent("call_type", this.getHeader(headerMap, "call_type"));
    assignIfPresent("did_number", this.getHeader(headerMap, "did_number"));
    assignIfPresent("contact_uuid", this.getHeader(headerMap, "contact_uuid"));
    assignIfPresent("contact_name", this.getHeader(headerMap, "contact_name"));
    assignIfPresent("campaign_type", this.getHeader(
      headerMap,
      "campaign_type",
      "variable_campaign_type",
      "variable_sip_h_X-CampaignType",
      "variable_sip_h_x-campaigntype",
      "sip_h_X-CampaignType",
      "sip_h_x-campaigntype"
    ));
    assignIfPresent("campaign_name", this.getHeader(
      headerMap,
      "campaign_name",
      "variable_campaign_name",
      "variable_sip_h_X-CampaignName",
      "variable_sip_h_x-campaignname",
      "sip_h_X-CampaignName",
      "sip_h_x-campaignname"
    ));
    assignIfPresent("campaign_number_uuid", this.getHeader(
      headerMap,
      "sip_h_X-CampaignNumberUuid",
    ));
    assignIfPresent("campaign_uuid", this.getHeader(
      headerMap,
      "sip_h_X-CampaignUuid",
    ));
    assignIfPresent("status", this.getHeader(headerMap, "status"));
    assignIfPresent("start_time", this.getHeader(headerMap, "start_time"));
    assignIfPresent("answered_time", this.getHeader(headerMap, "answered_time"));
    if (this.isTruthy(this.getHeader(headerMap, "is_vip"))) {
      event.is_vip = true;
    }
    assignIfPresent("forward_type", this.getHeader(
      headerMap,
      "forward_type",
      "variable_forward_type",
      "variable_sip_h_X-ForwardType"
    ));
    assignIfPresent("forward_value", this.getHeader(
      headerMap,
      "forward_value",
      "variable_forward_value",
      "variable_sip_h_X-ForwardValue"
    ));
    assignIfPresent("forward_name", this.getHeader(
      headerMap,
      "forward_name",
      "variable_forward_name",
    ));
    assignIfPresent("agent_extension", this.getHeader(headerMap, "agent_extension"));
    assignIfPresent("agent_name", this.getHeader(headerMap, "agent_name"));
    assignIfPresent("other_leg_channel", this.getHeader(headerMap, "other_leg_channel", "Other-Leg-Channel-Name"));
    assignIfPresent("current_context", this.getHeader(headerMap, "current_context"));
    const contextPath = this.parseContextPath(this.getHeader(headerMap, "context_path"));
    if (contextPath.length > 0) {
      event.context_path = contextPath;
    }

    return event;
  }

  private static enrichQueueEventFromTrackedCall(event: any): any {
    if (!event) {
      return event;
    }

    const trackedCall = CallController.getSentimentCallPayload({
      sipCallId: event.sip_call_id,
      callUUID: event.call_uuid || event.member_uuid,
      calledUniqueId: event.channel_uuid,
      bLegUuid: event.b_leg_uuid || event.bridge_uuid,
    });

    if (!trackedCall) {
      return event;
    }

    const trackedContextPath = Array.isArray(trackedCall.context_path)
      ? trackedCall.context_path
      : [];
    const eventContextPath = Array.isArray(event.context_path)
      ? event.context_path
      : [];

    return {
      ...event,
      caller_number: event.caller_number || trackedCall.caller_number || "",
      called_number:
        event.called_number
        || trackedCall.called_number
        || trackedCall.did_number
        || "",
      did_number:
        event.did_number
        || trackedCall.did_number
        || trackedCall.called_number
        || "",
      domain: event.domain || trackedCall.domain || "",
      direction: event.direction || trackedCall.direction || "",
      contact_uuid: event.contact_uuid || trackedCall.contact_uuid || "",
      contact_name: event.contact_name || trackedCall.contact_name || "",
      campaign_type: event.campaign_type || trackedCall.campaign_type || "",
      campaign_name: event.campaign_name || trackedCall.campaign_name || "",
      campaign_uuid: event.campaign_uuid || trackedCall.campaign_uuid || "",
      campaign_number_uuid:
        event.campaign_number_uuid || trackedCall.campaign_number_uuid || "",
      forward_type: event.forward_type || trackedCall.forward_type || "",
      forward_value: event.forward_value || trackedCall.forward_value || "",
      forward_name: event.forward_name || trackedCall.forward_name || "",
      current_context:
        event.current_context
        || trackedCall.current_context
        || (trackedContextPath.length > 0
          ? trackedContextPath[trackedContextPath.length - 1]
          : ""),
      context_path:
        eventContextPath.length > 0 ? eventContextPath : trackedContextPath,
      start_time: event.start_time || trackedCall.start_time || "",
      answered_time: event.answered_time || trackedCall.answered_time || "",
    };
  }

  /**
   * Handle callcenter::info CUSTOM events
   * Events include: agent-status-change, agent-state-change, agent-offering,
   * bridge-agent-start, bridge-agent-end, bridge-agent-fail,
   * members-count, member-queue-start, member-queue-end
   */
  public static async eslCallcenterEvent(event) {
    try {
      // Parse headers from array structure
      const headerMap = this.getHeadersMap(event);

      const eventSubclass = this.getHeader(headerMap, "Event-Subclass");
      let action = this.getHeader(
        headerMap,
        "CC-Action",
        "Action",
        "action"
      );
      const resolvedSipCallId = this.resolveSipCallId(headerMap);

      let ccEvent: any = {
        timestamp: new Date().toISOString(),
        eventSubclass,
        action,
        domain: this.resolveDomain(headerMap),
        ...(resolvedSipCallId ? { sip_call_id: resolvedSipCallId } : {}),
      };

      // Parse based on action type
      switch (action) {
        case "agent-status-change":
          ccEvent = {
            ...ccEvent,
            type: "agent-status-change",
            agent: this.getHeader(headerMap, "CC-Agent"),
            agentStatus: this.getHeader(headerMap, "CC-Agent-Status"),
            statusChangeTime: this.getHeader(
              headerMap,
              "Event-Date-Timestamp"
            ),
          };
          break;

        case "agent-state-change":
          ccEvent = {
            ...ccEvent,
            type: "agent-state-change",
            agent: this.getHeader(headerMap, "CC-Agent"),
            agentState: this.getHeader(headerMap, "CC-Agent-State"),
            stateChangeTime: this.getHeader(
              headerMap,
              "Event-Date-Timestamp"
            ),
          };
          break;

        // case "agent-offering":
        //   ccEvent = {
        //     ...ccEvent,
        //     type: "agent-offering",
        //     queue: this.getHeader(headerMap, "CC-Queue"),
        //     agent: this.getHeader(headerMap, "CC-Agent"),
        //     memberUuid: this.getHeader(headerMap, "CC-Member-UUID"),
        //     memberSessionUuid: this.getHeader(headerMap, "CC-Member-Session-UUID"),
        //     memberCidName: this.getHeader(headerMap, "CC-Member-CID-Name"),
        //     memberCidNumber: this.getHeader(headerMap, "CC-Member-CID-Number"),
        //     offeringTime: this.getHeader(
        //       headerMap,
        //       "Event-Date-Timestamp"
        //     ),
        //   };
        //   console.log(
        //     "Agent offering call:",
        //     ccEvent.agent,
        //     "Queue:",
        //     ccEvent.queue,
        //     "Member:",
        //     ccEvent.memberUuid
        //   );
        //   break;

        case "member-offered":
          const eslEventAgentName = this.getHeader(headerMap, "agent_name", "CC-Agent");
          const eslEventAgentExtension = this.getHeader(headerMap, "agent_extension");
          const eslEventAgentNames = this.getHeader(headerMap, "agent_names", "agents");
          const eslEventAgentExtensions = this.getHeader(headerMap, "agent_extensions");
          ccEvent = {
            ...ccEvent,
            type: "member-offered",
            queue: this.getHeader(headerMap, "queue", "CC-Queue"),
            did_number: ccEvent.did_number || this.getHeader(headerMap, "did_number"),
            strategy: this.getHeader(headerMap, "strategy"),
            memberUuid: this.getHeader(headerMap, "member_uuid", "CC-Member-UUID"),
            callerNumber: this.getHeader(headerMap, "caller_number", "CC-Member-CID-Number"),
            offeringTime: this.getHeader(headerMap, "Event-Date-Timestamp"),
            ...(eslEventAgentName ? { agent_name: eslEventAgentName } : {}),
            ...(eslEventAgentExtension ? { agent_extension: eslEventAgentExtension } : {}),
            ...(eslEventAgentNames ? { agent_names: eslEventAgentNames } : {}),
            ...(eslEventAgentExtensions ? { agent_extensions: eslEventAgentExtensions } : {}),
          };
          break;

        case "bridge-agent-start":
          const bridgeStartAgentName = this.getHeader(headerMap, "agent_name", "CC-Agent");
          // Enrich agent name with display name from user_detail if available
          let enrichedBridgeStartAgentName = bridgeStartAgentName;
          if (bridgeStartAgentName) {
            const displayName = await this.getAgentDisplayName(bridgeStartAgentName);
            if (displayName) {
              enrichedBridgeStartAgentName = displayName;
            }
          }

          ccEvent = {
            ...ccEvent,
            type: "bridge-agent-start",
            queue: this.getHeader(headerMap, "queue", "CC-Queue"),
            agentName: enrichedBridgeStartAgentName,
            memberUuid: this.getHeader(headerMap, "member_uuid", "CC-Member-UUID"),
            callerNumber: this.getHeader(headerMap, "caller_number", "CC-Member-CID-Number"),
            duration: this.getHeader(headerMap, "duration", "call_duration"),
            startTime: this.getHeader(headerMap, "Event-Date-Timestamp"),
          };

          break;

        case "bridge-agent-end":
          const bridgeEndAgentName = this.getHeader(headerMap, "agent_name", "CC-Agent");
          // Enrich agent name with display name from user_detail if available
          let enrichedBridgeEndAgentName = bridgeEndAgentName;
          if (bridgeEndAgentName) {
            const displayName = await this.getAgentDisplayName(bridgeEndAgentName);
            if (displayName) {
              enrichedBridgeEndAgentName = displayName;
            }
          }

          ccEvent = {
            ...ccEvent,
            type: "bridge-agent-end",
            queue: this.getHeader(headerMap, "queue", "CC-Queue"),
            agentName: enrichedBridgeEndAgentName,
            memberUuid: this.getHeader(headerMap, "member_uuid", "CC-Member-UUID"),
            callerNumber: this.getHeader(headerMap, "caller_number", "CC-Member-CID-Number"),
            duration: this.getHeader(headerMap, "duration", "call_duration"),
            cause: this.getHeader(headerMap, "hang_cause", "cause"),
            endTime: this.getHeader(headerMap, "Event-Date-Timestamp"),
          };

          break;

        case "bridge-failed":
          const esl_failedAgentName = this.getHeader(headerMap, "agent_name", "CC-Agent");
          // Enrich agent name with display name from user_detail if available
          let enrichedEslFailedAgentName = esl_failedAgentName;
          if (esl_failedAgentName) {
            const displayName = await this.getAgentDisplayName(esl_failedAgentName);
            if (displayName) {
              enrichedEslFailedAgentName = displayName;
            }
          }
          ccEvent = {
            ...ccEvent,
            type: "bridge-failed",
            queue: this.getHeader(headerMap, "queue", "queue_id", "CC-Queue"),
            agentName: enrichedEslFailedAgentName,
            agents: this.getHeader(headerMap, "agents"),
            memberUuid: this.getHeader(headerMap, "member_uuid", "CC-Member-UUID"),
            callerNumber: this.getHeader(headerMap, "caller_number", "CC-Member-CID-Number"),
            cause: this.getHeader(headerMap, "cause"),
            failTime: this.getHeader(headerMap, "Event-Date-Timestamp"),
          };
          break;

        case "members-count":
          ccEvent = {
            ...ccEvent,
            type: "members-count",
            queue: this.getHeader(headerMap, "CC-Queue"),
            count: this.getHeader(headerMap, "CC-Count"),
            selection: this.getHeader(headerMap, "CC-Selection"),
            timestamp: this.getHeader(
              headerMap,
              "Event-Date-Timestamp"
            ),
          };

          break;

        case "member-queue-start":
          ccEvent = {
            ...ccEvent,
            type: "call-start", // Convert to unified call-start format
            call_uuid:
              this.getHeader(headerMap, "call_uuid") ||
              this.getHeader(headerMap, "member_uuid") ||
              this.getHeader(headerMap, "CC-Member-UUID"), // memberUuid → call_uuid
            call_type: "queue", // Indicate this is a queue call
            queue: this.getHeader(headerMap, "CC-Queue"),
          };
          break;

        case "member-queue-end":
          ccEvent = {
            ...ccEvent,
            type: "member-queue-end",
            call_uuid:
              this.getHeader(headerMap, "call_uuid") ||
              this.getHeader(headerMap, "member_uuid") ||
              this.getHeader(headerMap, "CC-Member-UUID"), // memberUuid → call_uuid
            hangup_cause: this.getHeader(headerMap, "CC-Hangup-Cause"), // hangupCause → hangup_cause
            cause: this.getHeader(headerMap, "CC-Cause"), // keep cause field
          };
          break;
      }

      // Validate event has meaningful data before publishing
      const isValidEvent = this.validateCallcenterEvent(ccEvent);

      if (isValidEvent) {
        // Handle bridge-failed event - record as no-answer
        if (ccEvent.type === "bridge-failed" && ccEvent.agentName && ccEvent.queue) {
          // Bridge failed - record as no-answer and increment counter
          await this.recordBridgeFailureAsNoAnswer(ccEvent.agentName, ccEvent.queue);
        } else if (ccEvent.type === "bridge-agent-start" && ccEvent.agentName && ccEvent.queue) {
          // Agent is now on call - update status to OnCall
          await this.setAgentOnCall(ccEvent.agentName, ccEvent.queue);
        } else if (ccEvent.type === "bridge-agent-end" && ccEvent.agentName && ccEvent.queue) {
          // Agent call ended - set back to Available
          await this.setAgentAvailable(ccEvent.agentName, ccEvent.queue);
        }

        // Live queue figures. Every entry point inside QueueStatsController is
        // wrapped and never throws: a statistics counter must not be able to
        // drop a real call.
        if (ccEvent.call_type === "queue" && ccEvent.type === "call-start") {
          QueueStatsController.onQueueStart(ccEvent.queue, ccEvent.call_uuid);
        } else if (ccEvent.type === "member-queue-end") {
          QueueStatsController.onQueueEnd(ccEvent.call_uuid);
        } else if (ccEvent.type === "bridge-agent-start") {
          QueueStatsController.onAgentOnCall(ccEvent.queue, ccEvent.agentName, ccEvent.call_uuid);
        } else if (ccEvent.type === "bridge-agent-end" || ccEvent.type === "bridge-failed") {
          QueueStatsController.onAgentAvailable(ccEvent.queue, ccEvent.agentName);
        }

        // Publish to NATS as callcenter.events
        await NatsController.publishCallcenterEvents(ccEvent);
      } else {
        console.log(
          "Skipping event - insufficient data:",
          ccEvent.type
        );
      }
    } catch (err) {
      console.error("Error handling callcenter event:", err);
    }
  }

  /**
   * Handle callcenter::queue CUSTOM events from Lua script
   * Events are published by callcenter-queue.lua as CUSTOM events with headers
   */
  public static async eslCallcenterQueueEvent(event) {
    try {
      // Cleanup old dedup entries periodically
      const now = Date.now();
      for (const [key, timestamp] of processedBridgeFailures.entries()) {
        if (now - timestamp > DEDUP_TIMEOUT_MS) {
          processedBridgeFailures.delete(key);
        }
      }

      // Parse headers from the CUSTOM event
      const headerMap = this.getHeadersMap(event);



      // Extract event type and data from headers
      const eventType = this.getHeader(headerMap, "callcenter_event_type");

      if (!eventType) {
        return;
      }

      // Build a normalized queue payload once so per-event cases only add behavior-specific fields.
      let ccEvent: any = this.buildNormalizedQueueBaseEvent(headerMap, eventType);
      const queueForwardType = this.getQueueForwardType(ccEvent.queue_uuid, ccEvent.queue);
      const queueForwardValue = this.getQueueForwardValue(headerMap);
      const queueForwardName = this.getQueueForwardName(headerMap);
      const meaningfulCallUuid = ccEvent.call_uuid || ccEvent.member_uuid || ccEvent.channel_uuid || "";

      // Parse based on event type
      switch (eventType) {
        case "member-queue-start":
        case "call-start":
          ccEvent = {
            ...ccEvent,
            type: "call-start", // Convert to unified call-start format
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            forward_name: ccEvent.forward_name || queueForwardName,
          };
          break;

        case "no-agents-available":
          ccEvent = {
            ...ccEvent,
            type: "no-agents-available",
            timeoutSeconds: this.getHeader(headerMap, "timeout_seconds"),
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            status: "waiting",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
          };
          console.log("No agents available for queue:", ccEvent.queue, "Timeout:", ccEvent.timeoutSeconds);
          break;

        case "call-waiting":
          ccEvent = {
            ...ccEvent,
            type: "call-waiting",
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            status: "waiting",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            agent_extension: "",
            agent_name: "",
          };
          break;

        case "member-offered":
          const offeredAgentName = this.getHeader(headerMap, "agent_name");
          const offeredAgentExtension = this.getHeader(headerMap, "agent_extension");
          const offeredAgentNames = this.getHeader(headerMap, "agent_names");
          const offeredAgentExtensions = this.getHeader(headerMap, "agent_extensions");
          ccEvent = {
            ...ccEvent,
            type: "member-offered",
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            did_number: ccEvent.did_number || this.getHeader(headerMap, "did_number"),
            strategy: this.getHeader(headerMap, "strategy"),
            agentCount: this.getHeader(headerMap, "agent_count"),
            ...(offeredAgentName ? { agent_name: offeredAgentName } : {}),
            ...(offeredAgentExtension ? { agent_extension: offeredAgentExtension } : {}),
            ...(offeredAgentNames ? { agent_names: offeredAgentNames } : {}),
            ...(offeredAgentExtensions ? { agent_extensions: offeredAgentExtensions } : {}),
          };
          break;

        case "member-bridged":
        case "call-bridge":
          const bridgeAgentName = this.getMeaningfulAgentValue(
            this.getHeader(headerMap, "agent_name"),
          );
          ccEvent = {
            ...ccEvent,
            type: "call-bridge", // Convert to unified call-bridge format
            call_uuid: meaningfulCallUuid,
            b_leg_uuid: ccEvent.b_leg_uuid || this.getHeader(headerMap, "bridge_uuid"),
            agent_name: bridgeAgentName,
            agent_extension: this.getMeaningfulAgentValue(this.getHeader(headerMap, "agent_extension")),
            call_type: "queue", // Indicate this is a queue call bridge
            direction: ccEvent.direction || "inbound",
            current_context: ccEvent.current_context || "queue",
            status: "answered", // Agent has answered in queue
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            did_number: ccEvent.did_number || this.getHeader(headerMap, "did_number"),
          };
          console.log("Member bridged to agent:", ccEvent.agent_name, "Queue:", ccEvent.queue, "Call UUID:", ccEvent.call_uuid);
          break;

        case "bridge-failed":
          const failedAgentName = this.getMeaningfulAgentValue(this.getHeader(headerMap, "agent_name"),
          );
          const failedAgentExtension = this.getMeaningfulAgentValue(this.getHeader(headerMap, "agent_extension"),
          );
          const failEventTimestamp = this.getHeader(headerMap, "Event-Date-Timestamp");


          ccEvent = {
            ...ccEvent,
            type: "bridge-failed",
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            status: "waiting",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            agent_name: failedAgentName,
            agent_extension: failedAgentExtension,
            agent_names: this.getHeader(headerMap, "agent_names"),
            agent_extensions: this.getHeader(headerMap, "agent_extensions"),
            cause: this.getHeader(headerMap, "cause"),
            agentState: "Waiting",
          };
          // Mark this event as processed
          processedBridgeFailures.set(failEventTimestamp, now);

          // Reset every person the queue script rang to Waiting so they can be
          // offered the next call. A ring-all miss names them all in
          // agent_extensions (comma-separated); a single ring names one in
          // agent_extension. The old code posted `"" + "@" + domain` for a
          // ring-all miss, which the picker logged as "agent update with
          // nobody named". The missed-call count itself is the queue
          // script's report to the picker (/agents/no-answer), not this
          // handler's.
          const failedExtensions = String(this.getHeader(headerMap, "agent_extensions") || failedAgentExtension || "")
            .split(",")
            .map((e) => e.trim().replace(/_web$|_hw$/, ""))
            .filter((e, i, all) => e && e !== "unknown" && all.indexOf(e) === i);
          if (failedExtensions.length && ccEvent.domain) {
            failedExtensions.forEach((e) => this.updateAgentStateInDatabase(e + "@" + ccEvent.domain, "Waiting", ccEvent.queue));
          } else {
            console.warn(
              "bridge-failed: no agent named on the event, nothing to reset",
              {
                call_uuid: ccEvent.call_uuid || "",
                agent_extension: failedAgentExtension || "",
                agent_extensions: this.getHeader(headerMap, "agent_extensions") || "",
                domain: ccEvent.domain || "",
              },
            );
          }
          break;

        case "member-queue-end":
          const endAgentName = this.getHeader(headerMap, "agent_name");
          ccEvent = {
            ...ccEvent,
            type: "member-queue-end",
            call_uuid: meaningfulCallUuid,
            hangup_cause: this.getHeader(headerMap, "hang_cause"), // hang_cause → hangup_cause
            cause: this.getHeader(headerMap, "cause"), // keep cause field
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
          };

          // Reset agent state to Waiting when call ends
          if (endAgentName) {
            this.updateAgentStateInDatabase(endAgentName, "Waiting", ccEvent.queue);
          }
          break;

        case "member-queue-timeout":
          ccEvent = {
            ...ccEvent,
            type: "member-queue-timeout",
            waitTime: this.getHeader(headerMap, "wait_time"),
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
          };
          break;

        case "agent-wrapup-required":
          const wrapupAgentName = this.getMeaningfulAgentValue(this.getHeader(headerMap, "agent_name"));
          // Check if display name is provided from Lua script (via fs-callcenter API)
          let enrichedWrapupAgentName = wrapupAgentName;
          const wrapupProvidedDisplayName = this.getMeaningfulAgentValue(
            this.getHeader(headerMap, "agent_display_name"),
          );

          if (wrapupProvidedDisplayName) {
            // Use the display name provided by Lua script (preferred)
            enrichedWrapupAgentName = wrapupProvidedDisplayName;
            console.log(`Using provided display name for agent-wrapup: ${wrapupAgentName} -> ${wrapupProvidedDisplayName}`);
          } else if (wrapupAgentName) {
            // Fallback: try to fetch display name from API if not provided
            const displayName = await this.getAgentDisplayName(wrapupAgentName);
            if (displayName) {
              enrichedWrapupAgentName = displayName;
            }
          }
          const wrapupDuration = this.getHeader(headerMap, "wrapup_duration");
          const wrapupCause = this.getHeader(headerMap, "cc_cause");

          ccEvent = {
            ...ccEvent,
            type: "agent-wrapup-required",
            call_uuid: meaningfulCallUuid,
            direction: ccEvent.direction || "inbound",
            call_type: "queue",
            current_context: ccEvent.current_context || "queue",
            forward_type: ccEvent.forward_type || queueForwardType,
            forward_value: ccEvent.forward_value || queueForwardValue,
            agentName: enrichedWrapupAgentName,
            wrapupDuration: parseInt(wrapupDuration || "15", 10),
            ccCause: wrapupCause,
            agentState: "Wrap-Up",
          };

          // The event carries agentName (not agent_name) and the ids live in
          // the headers / base event as channel_uuid and sip_call_id; the old
          // line printed "undefined" three times.
          console.log(
            "Agent wrap-up required:",
            enrichedWrapupAgentName || wrapupAgentName || "",
            "Duration:",
            wrapupDuration,
            "Cause:",
            wrapupCause,
            "Channel UUID:",
            this.getHeader(headerMap, "channel_uuid") || ccEvent.channel_uuid || ccEvent.call_uuid || "",
            "SIP Call ID:",
            this.getHeader(headerMap, "sip_call_id") || ccEvent.sip_call_id || ""
          );

          // Set agent to wrap-up state and schedule auto-reset
          if (wrapupAgentName && ccEvent.queue) {
            await this.setAgentWrappingUp(wrapupAgentName, ccEvent.queue, parseInt(wrapupDuration || "15", 10));
          }
          return;

        default:
          ccEvent = {
            ...ccEvent,
            type: eventType,
            data: headerMap,
          };
      }

      ccEvent = this.enrichQueueEventFromTrackedCall(ccEvent);

      // Validate event has meaningful data before publishing
      const isValidEvent = this.validateCallcenterQueueEvent(ccEvent);

      if (isValidEvent) {
        // Publish to NATS as callcenter.events
        await NatsController.publishCallcenterEvents(ccEvent);
      } else {
        if (ccEvent.type === "call-bridge") {
          console.log(
            "Skipping callcenter queue event - insufficient data:",
            ccEvent.type,
            JSON.stringify(ccEvent)
          );
        } else {
          console.log("Skipping callcenter queue event - insufficient data:", ccEvent.type);
        }
      }
    } catch (err) {
      console.error("Error handling callcenter queue event:", err);
    }
  }

  /**
   * Validate that callcenter queue event has required meaningful data
   * Returns true only if event has relevant non-null fields
   */
  private static validateCallcenterQueueEvent(ccEvent: any): boolean {
    const eventType = ccEvent.type;

    switch (eventType) {
      case "member-queue-start":
      case "call-start":
        // Require at least queue and call uuid
        return !!(ccEvent.queue && ccEvent.call_uuid);

      case "no-agents-available":
      case "call-waiting":
        // Require queue and call uuid so waiting state can be written deterministically
        return !!(ccEvent.queue && ccEvent.call_uuid);

      case "member-offered":
        // Require queue, member uuid, and at least one agent identifier
        return !!(ccEvent.queue && ccEvent.member_uuid && (ccEvent.agent_name || ccEvent.agent_names));

      case "member-bridged":
      case "call-bridge":
        // Allow the bridge when the real bridge leg exists, even if the agent label
        // is weak. The channel path can still enrich the agent identity later.
        return !!(
          ccEvent.call_uuid &&
          (ccEvent.b_leg_uuid || ccEvent.agent_name || ccEvent.agentName || ccEvent.agent_extension)
        );

      case "bridge-failed":
        // Require queue, call_uuid, and cause
        return !!(ccEvent.queue && ccEvent.call_uuid && ccEvent.cause);

      case "member-queue-end":
      case "call-end":
        // Both use same structure: queue, call_uuid, and cause
        return !!(ccEvent.queue && ccEvent.call_uuid && ccEvent.cause);

      case "member-queue-timeout":
        // Require queue and member uuid
        return !!(ccEvent.queue && ccEvent.member_uuid);

      case "agent-wrapup-required":
        // Require agent name, queue, and wrap-up duration
        return !!(ccEvent.agentName && ccEvent.queue && ccEvent.wrapupDuration);

      default:
        // For generic events, require at least queue or member uuid
        return !!(ccEvent.queue || ccEvent.member_uuid);
    }
  }

  /**
   * Validate that callcenter event has required meaningful data
   * Returns true only if event has relevant non-null fields
   */
  private static validateCallcenterEvent(ccEvent: any): boolean {
    const eventType = ccEvent.type || ccEvent.action;

    switch (eventType) {
      case "agent-status-change":
        // Require at least agent and status
        return !!(ccEvent.agent && ccEvent.agentStatus);

      case "agent-state-change":
        // Require at least agent and state
        return !!(ccEvent.agent && ccEvent.agentState);

      case "member-offered":
        // Require member info and at least one agent identifier
        return !!(ccEvent.memberUuid && (ccEvent.agent_name || ccEvent.agent_names));

      case "bridge-agent-start":
      case "bridge-agent-end":
        // Require at least agent and member info
        return !!(ccEvent.agentName && ccEvent.memberUuid);

      case "bridge-failed":
        // Require member info and either single agent or agent list
        return !!(ccEvent.memberUuid && (ccEvent.agentName || ccEvent.agents) && ccEvent.cause);

      case "agent-offering":
        // Require at least agent, queue and member
        return !!(ccEvent.agentName && ccEvent.queue && ccEvent.memberUuid);

      case "bridge-agent-start":
      case "bridge-agent-end":
        // Require at least agent, queue and member info
        return !!(ccEvent.agentName && ccEvent.queue && ccEvent.memberUuid);

      case "bridge-agent-fail":
        // Require at least agent, queue, member and hangup cause
        return !!(ccEvent.agentName && ccEvent.queue && ccEvent.memberUuid && ccEvent.cause);

      case "members-count":
        // Require queue and valid count
        return !!(
          ccEvent.queue &&
          ccEvent.count !== null &&
          ccEvent.count !== undefined
        );

      case "member-queue-start":
      case "call-start":
        // Both require queue and call_uuid
        return !!(ccEvent.queue && ccEvent.call_uuid);

      case "member-queue-end":
      case "call-end":
        // Require at least queue and call_uuid
        return !!(ccEvent.queue && ccEvent.call_uuid);

      default:
        // For generic events, require at least one meaningful field
        return !!(
          ccEvent.memberUuid ||
          ccEvent.agentName ||
          ccEvent.queue
        );
    }
  }

  public static async addQueue(data) {
    const event = {
      command: "callcenter_config",
      arg: `queue load ` + data?.value + `@` + data?.domain,
      fsServer: process.env.FSSERVER,
    };
    ESLController.event(event);
  }

  public static async updateQueue(data) {
    const event = {
      command: "callcenter_config",
      arg: `queue reload ` + data?.value + `@` + data?.domain,
      fsServer: process.env.FSSERVER,
    };
    ESLController.event(event);
  }

  public static async removeQueue(data) {
    const event = {
      command: "callcenter_config",
      arg: `queue unload ` + data?.value + `@` + data?.domain,
      fsServer: process.env.FSSERVER,
    };
    ESLController.event(event);
  }

  /**
   * Update agent state in fs-callcenter database (Idle, Waiting, Receiving, In a queue call)
   * This is a helper method to update agent state without changing status
   */
  private static async updateAgentStateInDatabase(
    agentName: string,
    newState: string,
    queueId?: string
  ) {
    try {
      if (!agentName) {
        console.log("No agent name provided for state update");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log(
          "Invalid agent name format (expected extension@domain):",
          agentName
        );
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/state`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        state: newState,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      await response.json();

      // Publish agent state change event
      await NatsController.publishCallcenterEvents({
        type: "agent-state-changed",
        agentName: agentName,
        state: newState,
        queue: queueId,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(
        `Error updating agent state for ${agentName}:`,
        err.message
      );
    }
  }

  public static async updateAgentStatusToOnCall(
    agentName: string,
    memberUuid: string,
    queueId?: string
  ) {
    try {
      if (!agentName) {
        console.log("No agent name provided for status update");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log(
          "Invalid agent name format (expected extension@domain):",
          agentName
        );
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/status`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        status: "On Queue Call",
        state: "Busy",
        memberUuid: memberUuid,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      // Try to parse response body for diagnostic info
      let result;
      try {
        result = await response.json();
      } catch (e) {
        // Response may not be JSON, that's OK
        result = { message: `HTTP ${response.status}` };
      }
    } catch (err) {
      console.error(
        `Error updating agent status for ${agentName}:`,
        err.message
      );
    }
  }

  public static async resetAgentStatusToAvailable(
    agentName: string,
    memberUuid: string,
    queueId?: string
  ) {
    try {
      if (!agentName) {
        console.log("No agent name provided for status reset");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log(
          "Invalid agent name format (expected extension@domain):",
          agentName
        );
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/status`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        status: "Available",
        state: "Waiting",
        memberUuid: memberUuid,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      try {
        await response.json();
      } catch (e) {
        // Response may not be JSON
      }
    } catch (err) {
      console.error(
        `Error resetting agent status for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Record call statistics when a queue call ends
   * Updates total calls, talk time, and idle time for routing strategies
   */
  public static async recordAgentCallEnd(
    agentName: string,
    talkTimeSeconds: number,
    queueId?: string
  ) {
    try {
      if (!agentName || talkTimeSeconds < 0) {
        console.log(
          "Invalid parameters for recording call end",
          agentName,
          talkTimeSeconds
        );
        return;
      }

      // Extract extension and domain from agent name
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log("Invalid agent name format:", agentName);
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/call-end`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        talk_time_seconds: talkTimeSeconds,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      await response.json();

      // Publish agent stats update event
      await NatsController.publishCallcenterEvents({
        type: "agent-call-completed",
        agentName: agentName,
        talkTime: talkTimeSeconds,
        queue: queueId,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(
        `Error recording call end for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Map to track wrap-up timers per agent
   * Key: agentName:queueId, Value: timeout handle
   */
  private static wrapupTimers = new Map<string, NodeJS.Timeout>();

  /**
   * Set agent status to Wrap-Up and schedule auto-reset to Available
   */
  public static async setAgentWrappingUp(agentName: string, queueId: string, wrapupSeconds: number = 15) {
    try {
      if (!agentName || !queueId) {
        console.log("Missing agent name or queue ID for setAgentWrappingUp");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log("Invalid agent name format:", agentName);
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/wrapup-start`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        wrapup_duration: wrapupSeconds,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`HTTP ${response.status}: Failed to set agent Wrap-Up`);
        return;
      }

      await response.json();

      // Publish agent wrap-up started event
      await NatsController.publishCallcenterEvents({
        type: "agent-wrapup-started",
        agentName: agentName,
        domain: domain,
        status: "Wrap-Up",
        queue: queueId,
        wrapupDuration: wrapupSeconds,
        timestamp: new Date().toISOString(),
      });

      // Cancel any existing wrap-up timer for this agent
      const timerKey = `${agentName}:${queueId}`;
      const existingTimer = this.wrapupTimers.get(timerKey);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      // Schedule auto-reset to Available after wrap-up duration
      const wrapupTimer = setTimeout(async () => {
        await this.setAgentAvailable(agentName, queueId);
        this.wrapupTimers.delete(timerKey);
      }, wrapupSeconds * 1000);

      this.wrapupTimers.set(timerKey, wrapupTimer);
    } catch (err) {
      console.error(
        `Error setting agent Wrap-Up for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Cancel wrap-up timer if agent status changes during wrap-up
   * Called when client manually updates agent status
   */
  public static cancelWrapupTimer(agentName: string, queueId: string) {
    const timerKey = `${agentName}:${queueId}`;
    const existingTimer = this.wrapupTimers.get(timerKey);
    if (existingTimer) {
      console.log(`Cancelling wrap-up timer for ${agentName}`);
      clearTimeout(existingTimer);
      this.wrapupTimers.delete(timerKey);
    }
  }

  /**
   * Set agent status to OnCall when a bridge is established
   */
  public static async setAgentOnCall(agentName: string, queueId: string) {
    try {
      if (!agentName || !queueId) {
        console.log("Missing agent name or queue ID for setAgentOnCall");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log("Invalid agent name format:", agentName);
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/call-start`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`HTTP ${response.status}: Failed to set agent OnCall`);
        return;
      }

      await response.json();

      // Publish agent status change event
      await NatsController.publishCallcenterEvents({
        type: "agent-call-started",
        agentName: agentName,
        status: "OnCall",
        queue: queueId,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(
        `Error setting agent OnCall for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Set agent status back to Available when a call ends
   */
  public static async setAgentAvailable(agentName: string, queueId: string) {
    try {
      if (!agentName || !queueId) {
        console.log("Missing agent name or queue ID for setAgentAvailable");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log("Invalid agent name format:", agentName);
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/call-complete`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`HTTP ${response.status}: Failed to set agent Available`);
        return;
      }

      await response.json();

      // Publish agent status change event
      await NatsController.publishCallcenterEvents({
        type: "agent-call-completed",
        agentName: agentName,
        status: "Available",
        queue: queueId,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(
        `Error setting agent Available for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Record bridge failure as no-answer
   * Called when bridge-failed event is received
   */
  private static async recordBridgeFailureAsNoAnswer(agentName: string, queueId: string) {
    try {
      if (!agentName || !queueId) {
        console.log("Missing agent name or queue ID for bridge failure");
        return;
      }

      // Extract extension and domain from agent name (format: extension@domain or extension_suffix@domain)
      const parts = agentName.split("@");
      if (parts.length !== 2) {
        console.log("Invalid agent name format:", agentName);
        return;
      }

      // Strip device suffix (_web, _hw) from extension
      let extension = parts[0].replace(/_web$|_hw$/, "");
      const domain = parts[1];

      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/no-answer`;

      const payload = {
        extension: extension,
        domain: domain,
        queue_id: queueId,
        timestamp: new Date().toISOString(),
      };

      const response = await fetch(fs_callcenter_url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.FS_CALLCENTER_TOKEN || ""}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`HTTP ${response.status}: Failed to record bridge failure as no-answer`);
        return;
      }

      await response.json();

      // Publish event
      await NatsController.publishCallcenterEvents({
        type: "bridge-failure-recorded",
        agentName: agentName,
        queue: queueId,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error(
        `Error recording bridge failure for ${agentName}:`,
        err.message
      );
    }
  }

  /**
   * Fetch agent display name from fs-callcenter API
   * Returns the agent's user_detail.name if available, otherwise returns null
   * This enriches SIP addresses (e.g., "1000@domain.ai") with actual user names (e.g., "kajal Kumari")
   */
  private static async getAgentDisplayName(agentSIPAddress: string): Promise<string | null> {
    try {
      const fs_callcenter_url = `http://localhost:9006/api/callcenter/agents/${encodeURIComponent(agentSIPAddress)}`;

      const response = await fetch(fs_callcenter_url, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        // Agent not found or error - silently continue with SIP address
        return null;
      }

      const agent = await response.json();

      // Extract display name from user_detail if available
      if (agent && agent.user_detail && agent.user_detail.name) {
        console.log(`Agent display name resolved: ${agentSIPAddress} -> ${agent.user_detail.name}`);
        return agent.user_detail.name;
      }

      return null;
    } catch (err) {
      // Non-blocking error - continue with SIP address if API fails
      console.warn(`Failed to fetch agent display name for ${agentSIPAddress}: ${err.message}`);
      return null;
    }
  }
}

