import fs from "fs/promises";
import path from "path";
import {
  store,
  addCalls,
  removeCalls,
  addConfMember,
  updateConfMember,
  removeConfMember,
  addConf,
  removeConf,
  transcriptionDbPath,
} from "../store";
import { ESLController, fsServer } from "./ESLController";
import { parseValetInfo } from "./ParkController";
const dispatch = store.dispatch;
import { NatsController } from "./NatsController";
import { TranscriptController } from "./TranscriptController";
import { CallCenterController } from "./CallCenterController";
import { CampaignOutcomeController } from "./CampaignOutcomeController";
import { resolveCallTiming } from "../utils/callTiming";
import jwt from "jsonwebtoken";

const CONFERENCE_TRANSCRIPTION_ENABLED = false;
const conferenceLiveCallMap = new Map<
  string,
  {
    started_at: string;
    closed_call_uuids: Set<string>;
    snapshot?: Record<string, any>;
    terminalized?: boolean;
    terminalized_at?: string;
    terminalized_reason?: string;
  }
>();
const conferenceMemberTimelineMap = new Map<
  string,
  Map<
    string,
    {
      unique_id: string;
      name: string;
      number: string;
      joined: string | null;
      left: string | null;
      // MCM_CONF_MEMBER_CONTROL:timeline-type - mute / hold as the switch last reported them
      muted?: boolean;
      held?: boolean;
      // MCM_CONF_MEMBER_CONTROL:timeline-held-muted - whether they were muted before Hold, so Resume does not unmute them
      heldMuted?: boolean;
    }
  >
>();
const queueHangupFallbackMap = new Map<string, number>();
const queueHangupFallbackWindowMs = 5000;
const confMemberInitialResolveDelayMs = 600;
const confMemberNameRetryIntervalMs = 700;
const confMemberNameRetryAttempts = 3;
const bridgeNameResolutionCacheWindowMs = 30 * 1000;
const bridgeNameResolutionCache = new Map<
  string,
  {
    row: Record<string, any>;
    createdAt: number;
  }
>();
const forcedHangupFallbackMap = new Map<
  string,
  {
    call_uuid: string;
    aliases: string[];
    payload: Record<string, any>;
    created_at: number;
  }
>();
const forcedHangupFallbackWindowMs = 5 * 60 * 1000;
const transcriptFinalizationState = new Map<
  string,
  {
    state: "in_progress" | "done";
    updatedAt: number;
  }
>();
const transcriptFinalizationStateTtlMs = 24 * 60 * 60 * 1000;


/* Park slots 71..79, handed out in turn per lot rather than "lowest free", so
   two callers parked a minute apart never share a number. The switch is asked
   which slots are taken right before parking; "" means let the switch choose. */
/* MCM_PARK_RETURN: ring the parker back when a parked call times out, and
   leave the caller in the lot when they do not answer. */
const __parkReturnTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
const __parkNumber = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const PARK_TIMEOUT_SECONDS = Math.min(900, Math.max(30, __parkNumber("PARK_TIMEOUT_SECONDS", 120)));
const PARK_RETRY_SECONDS = Math.min(600, Math.max(20, __parkNumber("PARK_RETRY_SECONDS", 60)));
const PARK_RETURN_ATTEMPTS = Math.min(10, Math.max(1, Math.floor(__parkNumber("PARK_RETURN_ATTEMPTS", 4))));
const PARK_RING_SECONDS = 25;
/* The switch's own timeout: only reached when every ring-back went unanswered. */
const PARK_LAST_RESORT_SECONDS =
  PARK_TIMEOUT_SECONDS + (PARK_RETURN_ATTEMPTS - 1) * PARK_RETRY_SECONDS + PARK_RETURN_ATTEMPTS * PARK_RING_SECONDS + 30;

interface ParkReturn {
  partner: string;
  lot: string;
  owner: string;
  domain: string;
  callerNumber: string;
  callerName: string;
  attempt: number;
}

/** The parker's phones that are registered right now: 1000_web, 1000_p1 ... */
async function __parkerDevices(owner: string, domain: string): Promise<string[]> {
  try {
    const raw = await ESLController.api("show", "registrations as json");
    const rows = (JSON.parse(String(raw || "{}")).rows || []) as any[];
    const own = new RegExp(`^${owner.replace(/[^0-9A-Za-z]/g, "")}(_web|_hw|_p\\d+)?$`);
    return Array.from(
      new Set(
        rows
          .filter((row) => String(row?.realm || "") === domain && own.test(String(row?.reg_user || "")))
          .map((row) => String(row.reg_user)),
      ),
    );
  } catch (err) {
    console.warn("Park: could not read registrations", err);
    return [];
  }
}

async function __stillParked(partner: string, lot: string): Promise<boolean | null> {
  try {
    const xml = await ESLController.api("valet_info", lot);
    if (!String(xml || "").includes("<lots")) return null;
    return parseValetInfo(xml, lot).some((row) => row.uuid === partner);
  } catch {
    return null;
  }
}

function __scheduleParkReturn(job: ParkReturn, seconds: number) {
  const existing = __parkReturnTimers.get(job.partner);
  if (existing) clearTimeout(existing);
  __parkReturnTimers.set(
    job.partner,
    setTimeout(() => {
      __parkReturnTimers.delete(job.partner);
      __returnParkedCall(job).catch((err) => console.warn("Park: ring-back failed", err));
    }, seconds * 1000),
  );
}

async function __returnParkedCall(job: ParkReturn): Promise<void> {
  const parked = await __stillParked(job.partner, job.lot);
  if (parked === false) return; // picked up, or the caller hung up
  if (job.attempt > PARK_RETURN_ATTEMPTS) {
    console.log(`Park: ${job.partner} still parked after ${PARK_RETURN_ATTEMPTS} ring-backs; the switch's last resort applies`);
    return;
  }
  const devices = await __parkerDevices(job.owner, job.domain);
  const next = () => __scheduleParkReturn({ ...job, attempt: job.attempt + 1 }, PARK_RETRY_SECONDS);
  if (!devices.length) {
    console.log(`Park: ring-back ${job.attempt}/${PARK_RETURN_ATTEMPTS} for ${job.partner}: ${job.owner} has no phone registered; caller stays parked`);
    next();
    return;
  }
  const clean = (value: string) => String(value || "").replace(/[^0-9A-Za-z +._-]/g, "").trim().slice(0, 40);
  const label = clean(job.callerName) || clean(job.callerNumber) || "caller";
  const vars = [
    "ignore_early_media=true",
    `originate_timeout=${PARK_RING_SECONDS}`,
    `origination_caller_id_name='Parked: ${label}'`,
    `origination_caller_id_number=${clean(job.callerNumber).replace(/[^0-9+]/g, "") || "0"}`,
    `sip_h_X-Domain=${job.domain}`,
    `park_return_for=${job.partner}`,
  ].join(",");
  const dial = devices.map((device) => `user/${device}@${job.domain}`).join(",");
  console.log(`Park: ring-back ${job.attempt}/${PARK_RETURN_ATTEMPTS} for ${job.partner} -> ${devices.join(",")}`);
  await ESLController.event(
    { command: "originate", arg: `{${vars}}${dial} &park()`, fsServer },
    async (result: any) => {
      const body = String(typeof result?.getBody === "function" ? result.getBody() : result?.body || result || "").trim();
      const answered = /^\+OK\s+([0-9a-f-]{36})/i.exec(body);
      if (!answered) {
        console.log(`Park: ring-back ${job.attempt} for ${job.partner} not answered (${body.slice(0, 60)}); caller stays parked`);
        next();
        return;
      }
      const parkerLeg = answered[1];
      /* Somebody may have picked the caller up while the parker's phone rang. */
      if ((await __stillParked(job.partner, job.lot)) === false) {
        await ESLController.api("uuid_kill", `${parkerLeg} NORMAL_CLEARING`);
        return;
      }
      const bridged = String(await ESLController.api("uuid_bridge", `${parkerLeg} ${job.partner}`)).trim();
      console.log(`Park: ring-back ${job.attempt} answered on ${parkerLeg}, bridge to ${job.partner}: ${bridged || "none"}`);
      if (!bridged.startsWith("+OK")) {
        await ESLController.api("uuid_kill", `${parkerLeg} NORMAL_CLEARING`);
        next();
      }
    },
  );
}

const __lastParkSlot: Map<string, number> = new Map();
async function __nextParkSlot(lot: string): Promise<string> {
  const first = 71;
  const last = 79;
  let taken = new Set<string>();
  try {
    const xml = await ESLController.api("valet_info", lot);
    const block = String(xml || "");
    const m = block.match(/<lot name="([^"]*)">([\s\S]*?)<\/lot>/g) || [];
    for (const part of m) {
      if (!part.includes(`<lot name="${lot}">`)) continue;
      for (const ext of part.match(/<extension>(\d+)<\/extension>/g) || []) {
        taken.add(ext.replace(/<[^>]+>/g, ""));
      }
    }
  } catch (err) {
    console.warn("Park: valet_info failed, letting the switch choose", err);
    return "";
  }
  const start = __lastParkSlot.get(lot) || last;
  for (let i = 1; i <= last - first + 1; i++) {
    let slot = start + i;
    if (slot > last) slot = first + (slot - last - 1);
    if (!taken.has(String(slot))) {
      __lastParkSlot.set(lot, slot);
      return String(slot);
    }
  }
  return "";
}

export class CallController {
  /* MCM_LIVE_SNAPSHOT_V1:C - read-only view of the calls esl-manager tracks, for the
     callcenter.live.snapshot responder (controllers/mcm-live-snapshot.cjs). */
  public static mcmLiveSnapshotSource() {
    return {
      tracked: aLegMap,
      build: __buildTrackedCallPayload,
      getState: () => store.getState() as any,
      esl: () => ESLController,
    };
  } /* MCM_LIVE_SNAPSHOT_V1:C_END */

  public static testing() {
    __saveTranscriptFile("epoupmkuracm65pfmi79");
  }

  public static getSentimentCallPayload(lookup: {
    sipCallId?: string;
    callUUID?: string;
    callId?: string;
    calledUniqueId?: string;
    bLegUuid?: string;
    overrides?: Record<string, any>;
  }) {
    return __resolveSentimentCallPayload(lookup);
  }

  public static async eslEvent(event) {
    /* MCM_PARK_RECEIVED_V1:E - MCM_MERGE_QUEUE_LEG_V1:E: note each channel's own SIP Call-ID and domains */
    try {
      mcmQueueLeg.note(event);
    } catch (_mq) {
      /* never in the way of the event */
    } /* MCM_PARK_RECEIVED_V1:E_END */
    console.log("CallController ~ eslEvent ~ event.type:", event.type);
    switch (event.type) {
      case "CHANNEL_CREATE":
        await __onChannelCreate(event);
        break;
      case "CHANNEL_BRIDGE":
        __onChannelBridge(event);
        break;
      case "CHANNEL_UNBRIDGE":
        await __onChannelUnBridge(event);
        break;
      case "CHANNEL_ORIGINATE":
        await __onChannelOriginate(event);
        break;
      case "CHANNEL_HANGUP":
        await __onChannelHangup(event);
        break;
      case "CHANNEL_HOLD":
        await __onChannelHold(event);
        break;
      case "CHANNEL_UNHOLD":
        await __onChannelUnhold(event);
        break;
      case "CHANNEL_STATE":
        await __onChannelState(event);
        break;
      case "CHANNEL_ANSWER":
      case "CHANNEL_CALLSTATE":
        await __onChannelCallState(event);
        break;
      case "CUSTOM":
        await __onCustom(event);
        break;
    }
  }

  public static async addCallToConf(data) {
    const confId = data?.confId;
    if (confId) {
      __addCallToConf(data);
    } else {
      __createConferenceFromBridgedCalls(data);
    }
  }

  /** MCM_CONF_MEMBER_CONTROL:member-control
   *  Mute, unmute, hold, resume or hang up ONE person in a conference, by
   *  their conference member id. Only the conference host may, and only in
   *  the conference's own tenant: socket-api stamps requester_extension and
   *  domain from the login token, never from what the browser sent. */
  public static async controlConferenceMember(data) {
    const confId = String(data?.confId || "").trim();
    const uniqueId = String(data?.uniqueId || "").trim();
    const action = String(data?.action || "").trim();
    const command = (
      { mute: "mute", unmute: "unmute", hold: "hold", unhold: "unhold", drop: "hup" } as Record<string, string>
    )[action];
    const requester = __normalizeUser(data?.requester_extension);
    const domain = String(data?.domain || "").trim().toLowerCase();
    const refuse = (why: string) =>
      console.warn(
        `[conf-member-control] refused ${action || "?"} conf=${confId || "?"} member=${uniqueId || "?"}: ${why}`,
      );

    if (!command) return refuse("unknown action");
    if (!confId || !uniqueId) return refuse("missing conference or member");
    if (!requester || !domain) return refuse("no extension or domain on the token");

    const members = __getConferenceMembersSnapshot(confId);
    const target = members.find((member) => member?.uniqueId === uniqueId);
    if (!target) return refuse("not a member of this conference");
    if (!members.some((member) => String(member?.domain || "").trim().toLowerCase() === domain)) {
      return refuse(`conference is not in ${domain}`);
    }
    const conference = __getConferenceEntry(confId);
    if (!__isConferenceOwnerMember(conference, { number: requester })) {
      return refuse(`ext ${requester} is not the host`);
    }
    if (__normalizeUser(__conferenceMemberNumber(target)) === requester) {
      return refuse("the host controls their own line from the call bar");
    }
    const memberId = String(target?.memberId || "").trim();
    if (!/^\d+$/.test(memberId)) return refuse("member id not known yet");

    // MCM_CONF_MEMBER_CONTROL:hold-route - hold is done by hand: the switch's own conference hold is only a flag here
    if (action === "hold" || action === "unhold") {
      return __holdConferenceMember({
        confId,
        uniqueId,
        memberId,
        hold: action === "hold",
        fsServer: target?.fsServer || fsServer,
        label: `${domain} ext ${requester}`,
      });
    }
    const reply = String(
      (await ESLController.api(
        "conference",
        `${confId} ${command} ${memberId}`,
        target?.fsServer || fsServer,
      )) || "",
    ).trim();
    console.log(
      `[conf-member-control] ${domain} ext ${requester} ${action} member ${memberId} in ${confId}: ${reply || "no reply"}`,
    );
    if (!/^\+?OK/i.test(reply) || action === "drop") {
      // A hang-up is confirmed by the switch's del-member, which republishes the roster.
      return;
    }
    __setConferenceMemberState(
      confId,
      uniqueId,
      action === "mute" || action === "unmute"
        ? { muted: action === "mute" }
        : { held: action === "hold" },
    );
  }

  public static async removeCallToConf(data) {
    const fsServer = data?.fsServer;
    const uniqueId = data?.uniqueId;
    const event = {
      command: "uuid_kill",
      arg: `${uniqueId} NORMAL_CLEARING `,
      fsServer: fsServer,
    };
    ESLController.event(event);
  }

  public static async mergeCall(data) {
    const state = store.getState();
    const bridgeCalls = state.bridgeCalls;
    const call = bridgeCalls.filter(
      (call) => call.sipCallId === data.sipCallId,
    );
    if (call.length > 0) {
      const fsServer = call[0].fsServer;
      const callerUniqueId = call[0].callerUniqueId;
      const newcall = data.newcall;

      if (call[0].callerUser === data.sipUser) {
        const event = {
          command: "uuid_transfer",
          arg: `${callerUniqueId} -both ${callerUniqueId} XML conference`,
          fsServer: fsServer,
        };
        ESLController.event(event);
        const event1 = {
          command: "conference",
          arg: `conference ${callerUniqueId} dial {conference_auto_outcall_caller_id_number=${call[0].callerUser},sip_from_user=${call[0].callerUser},sip_h_X-Domain=${call[0].domain}}loopback/${newcall}/internal`,
          fsServer: fsServer,
        };
        await delay(2000);
        ESLController.event(event1);
      } else if (call[0].calledUser === data.sipUser) {
        const event = {
          command: "uuid_transfer",
          arg: `${callerUniqueId} -both ${callerUniqueId} XML conference`,
          fsServer: fsServer,
        };
        ESLController.event(event);
        const event1 = {
          command: "conference",
          arg: `conference ${callerUniqueId} dial {sip_from_user=${call[0].callerUser},sip_h_X-Domain=${call[0].domain}}loopback/${newcall}/internal`,
          fsServer: fsServer,
        };
        await delay(2000);
        ESLController.event(event1);
      }
    }
  }

  public static async seperateCall(data) {
    const fsServer = data.fsServer;
    const callerUniqueId = data.uniqueId;
    const confId = data.confId;
    const newcall = data.newcall;

    let event = {
      command: "uuid_setvar",
      arg: `${callerUniqueId} conference_callback ${confId}`,
      fsServer: fsServer,
    };
    ESLController.event(event);
    await delay(2000);
    event = {
      command: "uuid_transfer",
      arg: `${callerUniqueId} ${newcall} XML internal`,
      fsServer: fsServer,
    };
    ESLController.event(event);
  }

  public static async transferUuid(data) {
    const requestedUuid =
      data.uuid || data.call_uuid || data.callUuid || data.uniqueId;
    const targetType = __resolveTransferTargetType(data);
    const targetValue = String(
      data.value || data.forward_value || data.forwardValue || data.extension || "",
    ).trim();
    const targetName = __decodeMaybeUriComponent(
      String(data.name || data.forward_name || data.forwardName || targetValue).trim(),
    );
    const resolvedFsServer = data.fsServer || data.server || fsServer;

    if (!requestedUuid || !targetType || !targetValue) {
      const reason = !requestedUuid
        ? "missing uuid"
        : !targetType
          ? "unsupported transfer type"
          : "missing transfer value";
      console.warn(
        "CallController.transferUuid invalid payload:",
        JSON.stringify({ reason, payload: data }),
      );
      return { ok: false, reason };
    }

    const trackedALegUuid =
      __resolveTrackedALegUuidFromUniqueId(requestedUuid) || requestedUuid;
    const trackedALegData = aLegMap.get(trackedALegUuid);
    const transferContext = __transferContextForType(targetType);
    const transferArg = `${trackedALegUuid} ${targetValue} XML ${transferContext}`;
    const updatedTrackedCall = trackedALegData
      ? {
        ...trackedALegData,
        forward_type: targetType,
        forward_value: targetValue,
        forward_name: targetName,
        agent_extension:
          targetType === "EXTENSION"
            ? targetValue
            : trackedALegData.agent_extension,
        agent_name:
          targetType === "EXTENSION"
            ? targetName
            : trackedALegData.agent_name,
      }
      : undefined;

    if (updatedTrackedCall) {
      aLegMap.set(trackedALegUuid, updatedTrackedCall);
    }

    console.log(
      "CallController.transferUuid request:",
      JSON.stringify({
        requestedUuid,
        trackedALegUuid,
        type: targetType,
        value: targetValue,
        context: transferContext,
        fsServer: resolvedFsServer,
      }),
    );

    await __setTransferVars(trackedALegUuid, {
      type: targetType,
      value: targetValue,
      name: targetName,
      fsServer: resolvedFsServer,
    });

    NatsController.publishCallcenterEvents({
      type: "call-human-handoff",
      ...__buildTrackedCallPayload(trackedALegUuid, updatedTrackedCall || trackedALegData, {
        forward_type: targetType,
        forward_value: targetValue,
        forward_name: targetName,
        current_context: "human-handoff",
        ai_agent_status: "Transferred",
        handoff_type: targetType,
        handoff_value: targetValue,
        handoff_name: targetName,
        status: "transferring",
      }),
    });

    const event = {
      command: "uuid_transfer",
      arg: transferArg,
      fsServer: resolvedFsServer,
    };

    ESLController.event(event, (result) => {
      const body =
        typeof result?.getBody === "function"
          ? result.getBody()
          : result?.body || result;
      console.log(`CallController.transferUuid response uuid=${trackedALegUuid}:`, body);
    });

    return {
      ok: true,
      uuid: trackedALegUuid,
      type: targetType,
      value: targetValue,
      context: transferContext,
    };
  }

  /** Park the other party of the call the phone is on. See patch_esl_park.py. */
  public static async parkCall(data) {
    const owner = __normalizeUser(data?.conferenceOwner || data?.owner || "");
    const sipCallId = String(data?.sipCallId || data?.callerSipCallId || "").trim();
    const leg =
      __resolveLocalLegBySipCallId(sipCallId, owner) ||
      (await __mcmParkReceivedLeg(data, sipCallId, owner)); /* MCM_PARK_RECEIVED_V1:A */
    const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
    const record = bridgeCalls.find((call) =>
      [call?.sipCallId, call?.xCid, call?.callerUniqueId, call?.calledUniqueId]
        .map((value) => String(value || "").trim())
        .includes(sipCallId),
    );
    const domain = String(data?.domain || record?.domain || "").trim();
    if (!leg || !domain) {
      console.warn(`Park: cannot resolve leg or domain sipCallId=${sipCallId} leg=${leg || "none"} domain=${domain || "none"}`);
      return;
    }
    /* MCM_PARK_V2 */
    const getvar = async (uuid: string, name: string): Promise<string> => {
      const value = String(await ESLController.api("uuid_getvar", `${uuid} ${name}`)).trim();
      return /^-ERR|^_undef_$/.test(value) ? "" : value;
    };
    /* Only the switch knows whose call this is. Every leg of a tenant's call
       carries sip_h_X-Domain; the lot is that tenant's and no other. What the
       request says about the tenant is never used to choose the lot, only
       checked: a request naming a different tenant is refused. */
    const legDomain = (await getvar(leg, "sip_h_X-Domain")) || String(record?.domain || "").trim();
    if (!legDomain) {
      console.warn(`Park: refused, tenant of leg ${leg} could not be read owner=${owner}`);
      return;
    }
    if (String(data?.domain || "").trim() && String(data.domain).trim() !== legDomain) {
      console.warn(`Park: refused, leg ${leg} belongs to ${legDomain}, not ${data.domain} owner=${owner}`);
      return;
    }
    /* MCM_PARK_OWNER: socket-api now names the asker from the token
       (MCM_PARK_LOCK). The leg must be theirs: a browser's own leg carries
       their login as sip_from_user (calls they place) or dialed_user /
       presence_id (calls they receive). */
    if (data?.token_stamped) {
      const login = (value: string) => String(value || "").split("@")[0].replace(/_(web|hw|p\d+)$/, "").trim();
      const channel = await getvar(leg, "channel_name");
      const owners = new Set(
        [
          await getvar(leg, "sip_from_user"),
          await getvar(leg, "dialed_user"),
          await getvar(leg, "presence_id"),
          channel.includes(".invalid") ? "" : channel.split("/").pop() || "",
        ]
          .map(login)
          .filter(Boolean),
      );
      if (!owners.has(owner)) {
        console.warn(`Park: refused, leg ${leg} belongs to ${Array.from(owners).join("/") || "nobody known"}, not ${owner}`);
        return;
      }
    }
    const partner = (await getvar(leg, "signal_bond")) || (await getvar(leg, "bridge_uuid"));
    if (!partner) {
      console.warn(`Park: refused, leg ${leg} has nobody bridged to it owner=${owner}`);
      return;
    }
    const lot = `park-${legDomain}`;
    /* The slots in use, read from the switch right before parking. null means
       the switch did not answer. */
    let taken: Set<string> | null = null;
    try {
      const xml = await ESLController.api("valet_info", lot);
      if (String(xml || "").includes("<lots")) {
        taken = new Set(parseValetInfo(xml, lot).map((row) => row.slot));
      }
    } catch (err) {
      console.warn("Park: valet_info failed", err);
    }
    const wanted = String(data?.slot ?? "").replace(/\D/g, "");
    let slot = "";
    if (wanted) {
      if (!/^7[1-9]$/.test(wanted)) {
        console.warn(`Park: refused, slot ${wanted} is not 71-79 lot=${lot} owner=${owner}`);
        return;
      }
      /* valet_park on an occupied slot picks the parked call UP: sending a
         second caller there would join two customers to each other. */
      if (!taken || taken.has(wanted)) {
        console.warn(`Park: refused, slot ${wanted} is ${taken ? "occupied" : "unverified"} lot=${lot} owner=${owner}`);
        return;
      }
      slot = wanted;
    } else if (taken) {
      for (let candidate = 71; candidate <= 79; candidate++) {
        if (!taken.has(String(candidate))) {
          slot = String(candidate);
          break;
        }
      }
      if (!slot) {
        console.warn(`Park: refused, every slot is in use lot=${lot} owner=${owner}`);
        return;
      }
    }

    /* Who is being parked. On a call the agent placed, the agent's leg is the
       switch's "inbound" one and its destination is the customer; otherwise
       the customer is the caller on the other leg. */
    const safe = (value: string) => String(value || "").replace(/[;,'"\\\n\r]/g, " ").trim().slice(0, 64);
    const agentPlacedIt = (await getvar(leg, "direction")) === "inbound";
    const callerNumber = safe(
      agentPlacedIt
        ? await getvar(leg, "destination_number")
        : /* MCM_PARK_RECEIVED_V1:B */ (await getvar(leg, "sip_from_user")) || (await getvar(partner, "caller_id_number")),
    );
    const callerName = safe(
      agentPlacedIt ? await getvar(leg, "callee_id_name") : await getvar(partner, "caller_id_name"),
    );
    const now = Math.floor(Date.now() / 1000);
    const timeout = PARK_LAST_RESORT_SECONDS; /* MCM_PARK_RETURN: the call manager rings back first */
    const earlier = await getvar(partner, "park_log");
    const origin = (await getvar(partner, "park_origin_leg")) || leg;
    const facts = [
      `park_origin_leg=${origin}`,
      `park_log=${earlier ? `${earlier}|` : ""}${now}:${slot || "auto"}:${safe(owner) || "unknown"}`,
      `park_parked_by=${safe(owner)}`,
      `park_caller_number=${callerNumber}`,
      `park_caller_name=${callerName}`,
      /* Nobody picked it up: ring the person who parked it. */
      `valet_parking_timeout=${timeout}`,
      `valet_parking_orbit_exten=${safe(owner)}`,
      "valet_parking_orbit_dialplan=XML",
      "valet_parking_orbit_context=extension",
    ];
    if (safe(owner)) {
      await ESLController.api("uuid_setvar_multi", `${partner} ${facts.join(";")}`);
    } else {
      await ESLController.api("uuid_setvar_multi", `${partner} ${facts.slice(0, 5).join(";")}`);
    }

    /* A recording on the agent's leg stops when that leg ends. Close it there
       and carry on into the same file from the leg that stays. */
    const recording = `/opt/call-recordings/tmp/${leg}.wav`;
    let recordingMoved = false;
    try {
      if (require("fs").existsSync(recording)) {
        const hook = await getvar(leg, "api_hangup_hook");
        await ESLController.api("uuid_record", `${leg} stop ${recording}`);
        await ESLController.api("uuid_setvar", `${leg} api_hangup_hook`);
        await ESLController.api(
          "uuid_setvar_multi",
          `${partner} RECORD_APPEND=true${hook && !/[;]/.test(hook) ? `;api_hangup_hook=${hook}` : ""}`,
        );
        const started = String(await ESLController.api("uuid_record", `${partner} start ${recording}`)).trim();
        recordingMoved = started.startsWith("+OK");
        console.log(`Park: recording ${recording} continues on ${partner}: ${started || "none"}`);
      }
    } catch (err) {
      console.warn("Park: could not carry the recording over", err);
    }

    const destination = slot ? `${lot} ${slot}` : `${lot} auto in 71 79`;
    /* -bleg moves the party the agent is talking to, in either call direction. */
    const reply = String(
      await ESLController.api("uuid_transfer", `${leg} -bleg 'valet_park:${destination}' inline`),
    ).trim();
    console.log(
      `Park: partner ${partner} of ${leg} -> lot=${lot} slot=${slot || "auto"} owner=${owner} ` +
        `timeout=${timeout}s recording=${recordingMoved ? "carried" : "none"} reply=${reply || "none"}`,
    );
    if (!reply.startsWith("+OK")) return;
    if (safe(owner)) {
      __scheduleParkReturn(
        { partner, lot, owner: safe(owner), domain: legDomain, callerNumber, callerName, attempt: 1 },
        PARK_TIMEOUT_SECONDS,
      );
    }
    /* The customer is in the lot; the agent's own leg has nobody on it now. */
    setTimeout(() => {
      ESLController.api("uuid_kill", `${leg} NORMAL_CLEARING`).catch(() => undefined);
    }, 800);
  }

  public static async hangupUuid(data) {
    const resolvedFsServer = data.fsServer || data.server || fsServer;
    const requestedUuid =
      data.uuid || data.call_uuid || data.callUuid || data.uniqueId;

    if (!requestedUuid) {
      console.warn("CallController.hangupUuid missing uuid in payload:", data);
      return;
    }

    const trackedALegUuid =
      __resolveTrackedALegUuidFromUniqueId(requestedUuid) || requestedUuid;
    const trackedALegData = aLegMap.get(trackedALegUuid);
    const companionUuid =
      data.b_leg_uuid ||
      data.bLegUuid ||
      __findTrackedOtherLegUuid(trackedALegUuid, trackedALegData);
    const fallbackPayload = trackedALegData
      ? __buildTrackedCallPayload(trackedALegUuid, trackedALegData, {
        b_leg_uuid: companionUuid || "",
        status: "hangup",
        hangup_cause: data.hangup_cause || data.hangupCause || "NORMAL_CLEARING",
        talk_time_sec: data.talk_time_sec || data.talkTimeSec || 0,
      })
      : {
        call_uuid: trackedALegUuid || requestedUuid,
        b_leg_uuid: companionUuid || "",
        caller_number: data.caller_number || data.callerNumber || "",
        caller_name: data.caller_name || data.callerName || "",
        called_number: data.called_number || data.calledNumber || "",
        direction: data.direction || "",
        call_type: data.call_type || data.callType || "",
        domain: data.domain || "",
        forward_type: data.forward_type || data.forwardType || "",
        forward_value: data.forward_value || data.forwardValue || "",
        did_number: data.did_number || data.didNumber || "",
        campaign_type: data.campaign_type || data.campaignType || "",
        campaign_name: data.campaign_name || data.campaignName || "",
        campaign_uuid: data.campaign_uuid || data.campaignUuid || "",
        campaign_number_uuid: data.campaign_number_uuid || data.campaignNumberUuid || "",
        contact_uuid: data.contact_uuid || data.contactUuid || "",
        contact_name: data.contact_name || data.contactName || "",
        context_path: data.context_path || data.contextPath || [],
        current_context: data.current_context || data.currentContext || "",
        agent_extension: data.agent_extension || data.agentExtension || "",
        agent_name: data.agent_name || data.agentName || "",
        start_time: data.start_time || data.startTime || "",
        answered_time: data.answered_time || data.answeredTime || "",
        status: "hangup",
        hangup_cause: data.hangup_cause || data.hangupCause || "NORMAL_CLEARING",
        talk_time_sec: data.talk_time_sec || data.talkTimeSec || 0,
      };
    const uuidsToKill = Array.from(
      new Set(
        [requestedUuid, trackedALegUuid, companionUuid].filter(
          (uuid): uuid is string => Boolean(uuid),
        ),
      ),
    );

    __registerForcedHangupFallback(fallbackPayload, ...uuidsToKill);

    console.log(
      "CallController.hangupUuid request:",
      JSON.stringify({
        requestedUuid,
        trackedALegUuid,
        companionUuid: companionUuid || "",
        fsServer: resolvedFsServer,
        targets: uuidsToKill,
      }),
    );

    for (const uuid of uuidsToKill) {
      const event = {
        command: "uuid_kill",
        arg: `${uuid} NORMAL_CLEARING`,
        fsServer: resolvedFsServer,
      };

      ESLController.event(event, (result) => {
        const body =
          typeof result?.getBody === "function"
            ? result.getBody()
            : result?.body || result;
        console.log(`CallController.hangupUuid response uuid=${uuid}:`, body);
      });
    }
  }
}

// The phone's own leg of a call, found by the SIP Call-ID the phone knows.
// For a call the phone received that id is the X-cid the switch sent, i.e. the
// A-leg uuid; for a call the phone made it is the phone's own INVITE Call-ID.
// Until 5 Sep 2026 Merge depended on live-call records the phone never gets
// for plain browser calls, so every merge arrived with empty uuids.
const __resolveLocalLegBySipCallId = (sipCallId: string, owner: string): string => {
  const wanted = String(sipCallId || "").trim();
  if (!wanted) {
    return "";
  }
  const isLocalLeg = (channelName: string) => {
    const name = String(channelName || "");
    return name.includes(".invalid") || (!!owner && name.includes(`/${owner}@`));
  };
  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const hit = bridgeCalls.find((call) =>
    [call?.sipCallId, call?.xCid, call?.callerUniqueId, call?.calledUniqueId]
      .map((value) => String(value || "").trim())
      .includes(wanted),
  );
  if (hit) {
    if (isLocalLeg(hit.callerchannelName)) {
      return hit.callerUniqueId || "";
    }
    if (isLocalLeg(hit.calledchannelName)) {
      return hit.calledUniqueId || "";
    }
    return hit.callerUniqueId || hit.calledUniqueId || "";
  }
  for (const [uuid, tracked] of aLegMap.entries()) {
    const t: any = tracked;
    if (String(t?.sipCallId || "") === wanted || String(t?.xCid || "") === wanted) {
      return uuid;
    }
  }
  return "";
};

/* MCM_PARK_RECEIVED_V1:L - what Park on a RECEIVED call stands on (src port, 24 Oct 2026;
   lib/index.js has had it since 7 / 20 / 23 Oct).
   MCM_MERGE_INCOMING_V1: the leg of a bridge in the asker's domain whose own
   sip_call_id is the one the browser reported (asks the switch). */
const mcmMergeOwnLegs = new Set<string>();
const mcmLegBySipCallId = async (sipCallId: string, requesterDomain: string): Promise<string> => {
  const wanted = String(sipCallId || "").trim();
  if (!wanted) return "";
  const domain = String(requesterDomain || "").trim().toLowerCase();
  try {
    for (const call of ((store.getState() as any).bridgeCalls || []) as any[]) {
      if (domain && String(call?.domain || "").trim().toLowerCase() !== domain) continue;
      for (const uuid of [call?.callerUniqueId, call?.calledUniqueId]) {
        if (!uuid) continue;
        const own = String((await ESLController.api("uuid_getvar", `${uuid} sip_call_id`)) || "").trim();
        if (own === wanted) {
          console.log(`[merge-incoming] SIP Call-ID ${wanted} is leg ${uuid}`);
          mcmMergeOwnLegs.add(uuid);
          setTimeout(() => mcmMergeOwnLegs.delete(uuid), 60000);
          return uuid;
        }
      }
    }
  } catch (err) {
    console.warn("[merge-incoming] lookup failed", err);
  }
  return "";
};
/* MCM_MERGE_QUEUE_LEG_V1: the leg index (controllers/mcm-merge-queue-leg.cjs). */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mcmQueueLeg = require("./mcm-merge-queue-leg.cjs")({
  T: __resolveLocalLegBySipCallId,
  legacy: mcmLegBySipCallId,
  own: mcmMergeOwnLegs,
  getState: () => store.getState() as any,
  esl: () => ESLController,
});
/* MCM_PARK_RECEIVED_V1:A helper - the browser's own leg of a call the switch rang it with. */
const __mcmParkReceivedLeg = async (data, sipCallId: string, owner: string): Promise<string> => {
  const domain = String(data?.domain || "").trim();
  if (!sipCallId || !domain) return "";
  try {
    const leg = await mcmQueueLeg.resolve(sipCallId, owner, domain);
    console.log(`[park-received] SIP Call-ID ${sipCallId} is leg ${leg || "none"} domain=${domain} owner=${owner}`);
    return leg || "";
  } catch (err) {
    console.warn("[park-received] lookup failed", err);
    return "";
  }
}; /* MCM_PARK_RECEIVED_V1:L_END */

// MCM_CONF_MEMBER_CONTROL:member-merge
// Who asked, from the login token: socket-api stamps requester_extension and
// requester_domain on add-call-conf. Absent (an older socket-api) means none
// of the participant paths below run and everything behaves as before.
const __trustedRequester = (data) => {
  const extension = __normalizeUser(data?.requester_extension);
  const domain = String(data?.requester_domain || "").trim();
  return {
    extension: /^[0-9A-Za-z_.-]{1,32}$/.test(extension) ? extension : "",
    domain,
    domainKey: domain.toLowerCase(),
  };
};

const __publishConferenceMergeResult = (
  requester: { extension: string; domain: string },
  result: { ok: boolean; reason?: string; confId?: string },
) => {
  console.log(
    `[conf-member-merge] ${requester.domain} ext ${requester.extension}: ${result.ok ? "joined" : "refused"} ${result.confId || ""} ${result.reason || ""}`,
  );
  NatsController.publishEvent("socket.emitRoom", {
    socketId: requester.domain,
    emitter: "conference-merge-result",
    payload: {
      requester_extension: requester.extension,
      conference_id: result.confId || "",
      ok: result.ok,
      reason: result.reason || "",
      at: new Date().toISOString(),
    },
  });
};

/** A participant (host or not) merging their other call into the conference
 *  they are in. Returns true when this merge was theirs to handle - joined or
 *  refused - and false when it is an ordinary two-call merge. */
const __mergeIntoMemberConference = async (data, callerUuid: string, childUuid: string) => {
  const requester = __trustedRequester(data);
  if (!requester.extension || !requester.domainKey) {
    return false;
  }
  const allMembers = (store.getState().conferenceMembers || []) as any[];
  const myMember = allMembers
    .filter(
      (member) =>
        __normalizeUser(__conferenceMemberNumber(member)) === requester.extension &&
        String(member?.domain || "").trim().toLowerCase() === requester.domainKey,
    )
    .sort((a, b) => (b?.member_joined_timestamp || 0) - (a?.member_joined_timestamp || 0))[0];
  if (!myMember?.confId) {
    return false;
  }
  const confId = String(myMember.confId);
  const confMembers = __getConferenceMembersSnapshot(confId);
  const memberUuids = new Set(confMembers.map((member) => member?.uniqueId).filter(Boolean));
  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const bridgeOf = (uuid: string) =>
    bridgeCalls.find((call) => call?.callerUniqueId === uuid || call?.calledUniqueId === uuid);
  const inConference = (uuid: string) => {
    if (memberUuids.has(uuid)) return true;
    const bridge = bridgeOf(uuid);
    return Boolean(bridge && (memberUuids.has(bridge.callerUniqueId) || memberUuids.has(bridge.calledUniqueId)));
  };
  const legs = [callerUuid, childUuid].filter(Boolean);
  const outside = legs.filter((uuid) => !inConference(uuid));
  // Theirs only when the conference is one of the two calls: it is either the
  // leg the switch could not place (the call the conference sent to their
  // browser has no Call-ID the switch tracked) or a leg already in it.
  if (legs.length === 2 && outside.length === 2) {
    return false;
  }
  const refuse = (reason: string) => {
    __publishConferenceMergeResult(requester, { ok: false, reason, confId });
    return true;
  };
  if (outside.length !== 1) {
    return refuse("Your other call was not found on the switch. Try Merge again in a moment.");
  }
  if (confMembers.length >= 5) {
    return refuse("This conference is full (5 people). Someone has to leave before another can join.");
  }
  const bridge = bridgeOf(outside[0]);
  if (!bridge) {
    return refuse("Your other call is not connected yet. Merge once they have answered.");
  }
  // The asker's own side of that call: their extension on the channel scores
  // above a browser contact (*.invalid), so a call to a colleague on a browser
  // phone still tells the two sides apart.
  const sideScore = (channelName: string, user: string) => {
    const name = String(channelName || "");
    if (
      name.includes(`/${requester.extension}@`) ||
      name.includes(`/${requester.extension}_`) ||
      __normalizeUser(user) === requester.extension
    ) {
      return 2;
    }
    return name.includes(".invalid") ? 1 : 0;
  };
  const callerScore = sideScore(bridge.callerchannelName, bridge.callerUser);
  const calledScore = sideScore(bridge.calledchannelName, bridge.calledUser);
  if (callerScore === calledScore) {
    return refuse("Could not tell which side of your other call to bring in.");
  }
  const mine = callerScore > calledScore ? bridge.callerUniqueId : bridge.calledUniqueId;
  const far = callerScore > calledScore ? bridge.calledUniqueId : bridge.callerUniqueId;
  if (!far || memberUuids.has(far)) {
    return refuse("That person is already in this conference.");
  }
  const targetFsServer = bridge.fsServer || myMember.fsServer || fsServer;
  await ESLController.api("uuid_setvar", `${far} mcm_conf_added_by ${requester.extension}`, targetFsServer);
  const moved = String(
    (await ESLController.api("uuid_transfer", `${far} ${confId} XML conference`, targetFsServer)) || "",
  ).trim();
  console.log(
    `[conf-member-merge] move ${far} into ${confId} for ext ${requester.extension}: ${moved || "no reply"}`,
  );
  if (!/^\+?OK/i.test(moved)) {
    return refuse("The switch did not move the call into the conference. Both calls are unchanged.");
  }
  // Their own line to that person has nobody on it now; end it.
  if (mine && !memberUuids.has(mine)) {
    setTimeout(() => {
      ESLController.api("uuid_kill", `${mine} NORMAL_CLEARING`, targetFsServer);
    }, 2500);
  }
  __publishConferenceMergeResult(requester, { ok: true, confId });
  return true;
};

const __createConferenceFromBridgedCalls = async (data) => {
  // Expected input:
  // - callerUniqueId: the local/common leg of the first call to anchor in conference
  // - childUniqueId: the local/common leg of the second call whose bridged party
  //   should be added via "-bleg"
  const conferenceOwner = __normalizeUser(data.conferenceOwner);
  const callerUniqueId =
    data.callerUniqueId || __resolveLocalLegBySipCallId(data.callerSipCallId, conferenceOwner);
  const childUniqueId =
    data.childUniqueId || __resolveLocalLegBySipCallId(data.childSipCallId, conferenceOwner);
  if (!data.callerUniqueId || !data.childUniqueId) {
    console.log(
      `Merge legs resolved by SIP Call-ID caller=${callerUniqueId || "none"} (${data.callerSipCallId || ""}) child=${childUniqueId || "none"} (${data.childSipCallId || ""})`,
    );
  }

  // MCM_CONF_MEMBER_CONTROL:member-merge-route - a merge that involves the conference the asker is already in
  if (await __mergeIntoMemberConference(data, callerUniqueId, childUniqueId)) {
    return;
  }

  const confId = `${callerUniqueId}_${childUniqueId}`;

  if (!callerUniqueId || !childUniqueId) {
    console.warn("__createConferenceFromBridgedCalls missing UUIDs", JSON.stringify({ callerUniqueId: data?.callerUniqueId || "", childUniqueId: data?.childUniqueId || "", }),
    );
    return;
  }

  console.log(
    `Creating conference from bridged calls confId=${confId} anchorUuid=${callerUniqueId} secondCallLocalUuid=${childUniqueId} conferenceOwner=${conferenceOwner || "none"}`,
  );

  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const childBridgeCall = bridgeCalls.find(
    (call) =>
      call?.callerUniqueId === childUniqueId ||
      call?.calledUniqueId === childUniqueId,
  );
  const childUser = childBridgeCall ? __normalizeUser(childBridgeCall?.callerUniqueId === childUniqueId ? childBridgeCall?.callerUser : childBridgeCall?.calledUser,) : "";
  const shouldTransferChildDirectly =
    Boolean(conferenceOwner) &&
    Boolean(childUser) &&
    childUser !== conferenceOwner;
  const childTransferArg = shouldTransferChildDirectly
    ? `${childUniqueId} ${confId} XML conference`
    : `${childUniqueId} -bleg ${confId} XML conference`;

  console.log(
    `Conference child transfer decision confId=${confId} childUuid=${childUniqueId} childUser=${childUser || "unknown"} owner=${conferenceOwner || "none"} mode=${shouldTransferChildDirectly ? "direct" : "bleg"}`,
  );

  let event;
  event = {
    command: "uuid_transfer",
    arg: `${callerUniqueId} -both ${confId} XML conference`,
    fsServer: fsServer,
  };
  ESLController.event(event);
  await delay(2000);
  event = {
    command: "uuid_transfer",
    arg: childTransferArg,
    fsServer: fsServer,
  };
  ESLController.event(event);

  // adding conference in list, when owner hangup, child will also hangup
  const confevent = {
    confId: confId,
    callerUniqueId: callerUniqueId,
    conferenceOwner,
    fsServer: fsServer,
  };
  dispatch(addConf(confevent));
};

const __addCallToConf = async (data) => {
  const {
    confId,
    sipUser: user,
    newcall,
    domain,
    fsServer: initialFsServer,
    childUniqueId,
    callerUniqueId,
  } = data;

  if (!confId) {
    console.warn("Missing confId or fsServer. Aborting call transfer.");
    return;
  }

  // Determine uuid based on direction (internal explicit UUID joins).
  // const uuid = data.direction === "outbound" ? childUniqueId : callerUniqueId;
  console.log(
    `__addCallToConf request confId=${confId || ""} direction=${data.direction || ""} uuid=${childUniqueId || ""} callerUniqueId=${callerUniqueId || ""} childUniqueId=${childUniqueId || ""} newcall=${newcall || ""}`,
  );

  const state = store.getState();
  const { conferenceMembers } = state;

  let fsServer = initialFsServer;

  // MCM_CONF_MEMBER_CONTROL:add-tenant-and-added-by - the asker comes from the login token (socket-api). Never add
  // into another tenant's conference; remember who added the person.
  const addRequester = __trustedRequester(data);
  if (addRequester.domainKey) {
    const conferenceDomains = conferenceMembers
      .filter((member) => member.confId === confId)
      .map((member) => String(member?.domain || "").trim().toLowerCase())
      .filter(Boolean);
    if (conferenceDomains.length && !conferenceDomains.includes(addRequester.domainKey)) {
      console.warn(`[conf-add] refused: conference ${confId} is not in ${addRequester.domain}`);
      return;
    }
  }
  const addedByVar = addRequester.extension ? `,mcm_conf_added_by=${addRequester.extension}` : "";
  if (childUniqueId && addRequester.extension) {
    await ESLController.api(
      "uuid_setvar",
      `${childUniqueId} mcm_conf_added_by ${addRequester.extension}`,
      initialFsServer || undefined,
    );
  }

  if (!fsServer) {
    const member = conferenceMembers.find((m) => m.confId === confId);
    if (member) {
      fsServer = member.fsServer;
    }
  }

  let event = childUniqueId
    ? {
      command: "uuid_transfer",
      arg: `${childUniqueId} ${confId} XML conference`,
      fsServer,
    }
    : {
      command: "conference",
      arg: `${confId} dial {sip_from_user=${user},sip_h_X-Domain=${domain},conference_name=${confId}${addedByVar}}loopback/${newcall}/internal`, // MCM_CONF_MEMBER_CONTROL:add-dial-added-by
      fsServer,
    };
  ESLController.event(event);
};

const __normalizeTransferType = (value?: string | null): string => {
  const transferType = String(value || "").trim().toUpperCase();
  const supportedTypes = new Set([
    "EXTENSION",
    "QUEUE",
    "IVR",
    "DEPARTMENT",
    "GROUP",
    "PHONE",
    "NUMBER",
    "VOICEMAIL",
    "VOICEMAILGROUP",
    "AI",
  ]);

  return supportedTypes.has(transferType) ? transferType : "";
};

const __resolveTransferTargetType = (data): string => {
  const explicitType =
    data.transfer_type ||
    data.transferType ||
    data.target_type ||
    data.targetType ||
    data.forward_type ||
    data.forwardType;

  const resolvedExplicitType = __normalizeTransferType(explicitType);
  if (resolvedExplicitType) {
    return resolvedExplicitType;
  }

  const typeField = String(data.type || "").trim();
  const resolvedTypeField = __normalizeTransferType(typeField);
  if (resolvedTypeField) {
    return resolvedTypeField;
  }

  if (typeField.toLowerCase() === "call-transfer" && data.value) {
    return "EXTENSION";
  }

  return "";
};

const __transferContextForType = (transferType: string): string => {
  switch (transferType) {
    case "EXTENSION":
      return "extension";
    case "QUEUE":
      return "queue";
    case "IVR":
      return "ivr";
    case "DEPARTMENT":
    case "GROUP":
      return "department";
    case "PHONE":
    case "NUMBER":
      return "number";
    case "VOICEMAIL":
      return "voicemail";
    case "VOICEMAILGROUP":
      return "voicemailgroup";
    case "AI":
      return "ai";
    default:
      return transferType.toLowerCase();
  }
};

const __setTransferVars = async (
  uuid: string,
  options: {
    type: string;
    value: string;
    name: string;
    fsServer?: string;
  },
) => {
  const setVar = async (name: string, value: string) => {
    await ESLController.api("uuid_setvar", `${uuid} ${name} ${value}`, options.fsServer);
  };

  await setVar("forward_type", options.type);
  await setVar("forward_value", options.value);
  await setVar("forward_name", options.name || options.value);
  await setVar("sip_h_X-ForwardType", options.type);
  await setVar("sip_h_X-ForwardValue", options.value);
  await setVar("sip_h_X-ForwardName", options.name || options.value);
  await setVar("ai_agent_status", "Transferred");
  /* MCM_CAMPAIGN_DELIVERY_V1: a transfer inside the company must not carry the
     carrier flag. The dialer's and click-to-call legs are originated with
     sip_h_X-Outbound; FreeSWITCH copies it onto the INVITE to the agent, and
     Kamailio then takes its carrier branch, skips the browser alias and
     answers 478 (14 Oct 2026, "Bring to my phone"). The queue script unsets
     it before ringing an agent; a transfer must too. */
  if (["EXTENSION", "QUEUE", "IVR", "DEPARTMENT", "GROUP", "VOICEMAIL", "VOICEMAILGROUP"].includes(String(options.type || "").toUpperCase())) {
    await ESLController.api("uuid_setvar", `${uuid} sip_h_X-Outbound`, options.fsServer);
  }
};

// Track processed queue call bridges to prevent duplicates
const processedQueueBridges = new Map();

// A-leg UUID → minimal call-start data (inbound from public context)
type TrackedCall = {
  caller_number: string;
  called_number: string;
  start_time: string;
  answered_time?: string;
  xCid?: string;
  sipCallId?: string;
  other_leg_uuid?: string;
  context_path: string[];
  call_type?: string;
  direction?: string;
  domain?: string;
  accountcode?: any;
  did_number?: string;
  forward_type?: string;
  forward_value?: string;
  forward_name?: string;
  campaign_type?: string;
  campaign_name?: string;
  campaign_uuid?: string;
  campaign_number_uuid?: string;
  agent_extension?: string;
  agent_name?: string;
  contact_uuid?: string;
  contact_name?: string;
  on_hold?: boolean;
  is_internal_extension?: boolean;
  deferred_public_start?: boolean;
};

const aLegMap = new Map<string, TrackedCall>();

// B-leg UUID → A-leg UUID (for hangup resolution)
const bLegToALegMap = new Map<string, string>();
const queueAgentByBLegMap = new Map<
  string,
  {
    agent_extension: string;
    agent_name: string;
  }
>();

// Extract clean extension number from a Channel-Name like sofia/internal/1000_web@domain.com → 1000
const __extractExtension = (channel: string): string => {
  if (!channel.includes("/")) return "";
  const userAtDomain = channel.split("/").pop() || "";
  const user = userAtDomain.split("@")[0];
  return user.replace(/_web$|_hw$/, "");
};

const __extractDomain = (channel: string): string => {
  if (!channel.includes("@")) return "";
  const rawDomain = channel.split("@").pop() || "";
  return rawDomain.split(";")[0].trim();
};

const __firstEventValue = (event, fields: string[]): string => {
  for (const field of fields) {
    const value = __getEventValue(event, field);
    if (value) {
      return value;
    }
  }
  return "";
};

const __baseDomain = (process.env.BASE_DOMAIN || "").trim().toLowerCase();
const __databasePrefix = (process.env.DATABASE_PREFIX || "").trim();
const __failedTranscriptionDir = (
  process.env.FAILED_TRANSCRIPTION_PATH || "/opt/call-json-cdr/failed_transcription"
).trim();

const __normalizeDomainHost = (domain: string): string => {
  return (domain || "")
    .trim()
    .toLowerCase()
    .split(";")[0]
    .split(":")[0]
    .trim();
};

const __resolveTranscriptRetryDbName = (domain: string): string => {
  const normalizedDomain = __normalizeDomainHost(domain);
  if (!normalizedDomain || !__baseDomain) {
    return "";
  }

  if (!normalizedDomain.endsWith(`.${__baseDomain}`)) {
    return "";
  }

  const tenantKey = normalizedDomain.slice(0, -(__baseDomain.length + 1));
  if (!tenantKey) {
    return "";
  }

  return `${__databasePrefix}${tenantKey}`;
};

const __failedTranscriptionFileName = (dbName: string, uuid: string): string => {
  const sanitize = (value: string) =>
    String(value || "").replace(/[\/\\:\s]/g, "_");

  return `${sanitize(dbName)}__${sanitize(uuid)}.json`;
};

const __queueTranscriptRetryPayload = async (
  payload: Record<string, unknown>,
) => {
  const uuid = String(payload.uuid || "").trim();
  if (!uuid) {
    throw new Error("missing uuid for transcript retry payload");
  }

  const domain = String(payload.domain || "").trim();
  const dbName =
    String(payload.dbName || "").trim() || __resolveTranscriptRetryDbName(domain);
  const normalizedPayload = {
    ...payload,
    dbName,
  };

  await fs.mkdir(__failedTranscriptionDir, { recursive: true });
  const filePath = path.join(
    __failedTranscriptionDir,
    __failedTranscriptionFileName(dbName || "pending_db", uuid),
  );
  await fs.writeFile(filePath, JSON.stringify(normalizedPayload, null, 2));
  console.warn(
    `Queued transcript retry payload at: ${filePath}`,
  );
};

const __isAllowedTrackedDomain = (domain: string): boolean => {
  if (!__baseDomain) {
    return false;
  }

  const normalizedDomain = __normalizeDomainHost(domain);
  if (!normalizedDomain) {
    return false;
  }

  return (
    normalizedDomain === __baseDomain ||
    normalizedDomain.endsWith(`.${__baseDomain}`)
  );
};

const __resolveEventDomain = (event, fallback = ""): string => {
  const channelDomain =
    __extractDomain(__getEventValue(event, "Channel-Name") || "") ||
    __extractDomain(__getEventValue(event, "Other-Leg-Channel-Name") || "");

  const candidate =
    __firstEventValue(event, [
      "variable_sip_h_X-Domain",
      "variable_sip_h_x-domain",
      "variable_domain_name",
    ])
    || fallback
    || channelDomain;
  return __isAllowedTrackedDomain(candidate) ? __normalizeDomainHost(candidate) : "";
};

const __resolveEventCompanyUuid = (event, fallback = ""): string => {
  return __firstEventValue(event, [
    "company_uuid",
    "variable_company_uuid",
  ])
    || fallback;
};

const __resolveEventAccountcode = (event, fallback = ""): string => {
  return __firstEventValue(event, [
    "variable_accountcode",
    "accountcode",
  ])
    || fallback;
};

const __parseUuidDumpValue = (dump: string, key: string): string => {
  if (!dump || !key) {
    return "";
  }

  const candidateKeys = Array.from(new Set([
    key,
    key.startsWith("variable_") ? key.substring("variable_".length) : `variable_${key}`,
  ]));

  const lines = dump.split(/\r?\n/);
  for (const line of lines) {
    for (const candidateKey of candidateKeys) {
      if (line.startsWith(`${candidateKey}=`)) {
        return line.substring(candidateKey.length + 1).trim();
      }
      if (line.startsWith(`${candidateKey}:`)) {
        return line.substring(candidateKey.length + 1).trim();
      }
    }
  }

  return "";
};

const __decodeMaybeUriComponent = (value: string): string => {
  const normalizedValue = (value || "").trim();
  if (!normalizedValue || !normalizedValue.includes("%")) {
    return normalizedValue;
  }

  try {
    return decodeURIComponent(normalizedValue);
  } catch (err) {
    return normalizedValue;
  }
};

const __normalizeLiveValue = (value: string): string => {
  const trimmed = __decodeMaybeUriComponent((value || "").trim());
  if (!trimmed || trimmed === "_undef_" || trimmed === "UNDEF") {
    return "";
  }
  return trimmed;
};

const __loadLiveTransitionVars = async (event, uuid: string) => {
  const context = __getEventValue(event, "Caller-Context") || "";
  if (!uuid || !["public", "ai", "ai-conference"].includes(context)) {
    return null;
  }

  try {
    const dump = await ESLController.api("uuid_dump", uuid, event.fsServer);
    if (!dump || dump.startsWith("-ERR")) {
      return null;
    }

    return {
      domain: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-Domain")
        || __parseUuidDumpValue(dump, "domain")
      ),
      company_uuid: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "company_uuid"),
      ),
      accountcode: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "accountcode")
      ),
      forward_type: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-ForwardType")
        || __parseUuidDumpValue(dump, "forward_type"),
      ),
      forward_name: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-ForwardName")
        || __parseUuidDumpValue(dump, "forward_name"),
      ),
      forward_value: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-ForwardValue")
        || __parseUuidDumpValue(dump, "forward_value"),
      ),
      campaign_uuid: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-CampaignUuid")
        || __parseUuidDumpValue(dump, "sip_h_X-CampaignUUID")
        || __parseUuidDumpValue(dump, "campaign_uuid"),
      ),
      campaign_number_uuid: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-CampaignNumberUuid")
        || __parseUuidDumpValue(dump, "sip_h_X-CampaignNumberUUID")
        || __parseUuidDumpValue(dump, "campaign_number_uuid"),
      ),
      did_number: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "sip_h_X-DID")
        || __parseUuidDumpValue(dump, "did_number"),
      ),
      agent_extension: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "agent_extension")
        || __parseUuidDumpValue(dump, "cc_agent"),
      ),
      agent_name: __normalizeLiveValue(
        __parseUuidDumpValue(dump, "ai_agent_name")
        || __parseUuidDumpValue(dump, "agent_name")
      ),
    };
  } catch (err) {
    console.warn(`Failed to load live transition vars uuid=${uuid} context=${context}`, err);
    return null;
  }
};

const __shouldPublishRingingUpdate = (
  trackedCall?: {
    call_type?: string;
    called_number?: string;
    context_path?: string[];
  },
  currentContext = "",
): boolean => {
  if (!trackedCall) {
    return false;
  }

  if (trackedCall.call_type !== "outbound") {
    return true;
  }

  if (!trackedCall.called_number) {
    return false;
  }

  return (trackedCall.context_path || []).length > 0 || !!currentContext;
};

const __getForwardName = (event): string => {
  return __decodeMaybeUriComponent(__firstEventValue(event, [
    "variable_sip_h_X-ForwardName",
    "variable_sip_h_x-forwardname",
    "variable_forward_name",
  ]));
};

const __normalizeAgentExtension = (value: string): string => {
  const trimmedValue = (value || "").trim();
  const userPart = trimmedValue.includes("@")
    ? trimmedValue.split("@")[0]
    : trimmedValue;
  return userPart.replace(/_web$|_hw$/, "");
};

const __isNumericAgentExtension = (value: string): boolean =>
  /^[0-9]{2,6}$/.test((value || "").trim());

const __pickNumericAgentExtension = (...candidates: string[]): string => {
  for (const candidate of candidates) {
    const normalized = __normalizeAgentExtension(candidate || "");
    if (__isNumericAgentExtension(normalized)) {
      return normalized;
    }
  }

  return "";
};

const __resolveHoldEventAgentExtension = (event): string => {
  const channelName = __getEventValue(event, "Channel-Name") || "";
  const otherLegChannelName = __getEventValue(event, "Other-Leg-Channel-Name") || "";
  const fromAgentHeaders = __pickNumericAgentExtension(__firstEventValue(event, ["variable_agent_extension", "agent_extension", "cc_agent", "variable_cc_agent",]));
  if (fromAgentHeaders) { return fromAgentHeaders; }

  const fromChannelName = __pickNumericAgentExtension(__extractExtension(channelName),);
  if (fromChannelName) {
    return fromChannelName;
  }

  const fromOtherLegChannelName = __pickNumericAgentExtension(__extractExtension(otherLegChannelName));
  if (fromOtherLegChannelName) {
    return fromOtherLegChannelName;
  }

  return __pickNumericAgentExtension(__firstEventValue(event, ["variable_effective_caller_id_number", "Caller-Caller-Id-Number", "Caller-Orig-Caller-ID-Number",]),);
};


const __trimDialPrefix = (value: string, dialPrefix: string): string => {
  if (!value || !dialPrefix) {
    return value || "";
  }

  return value.startsWith(dialPrefix)
    ? value.substring(dialPrefix.length)
    : value;
};

const __getAgentExtensionFromEvent = (event): string => {
  const value =
    __firstEventValue(event, [
      "cc_agent",
      "variable_cc_agent",
      "variable_agent_extension",
      "agent_extension",
    ]) || "";
  return __normalizeAgentExtension(value);
};

const __getAgentNameFromEvent = (event): string => {
  const explicitAgentName = __firstEventValue(event, [
    "variable_agent_name",
    "agent_name",
  ]);

  if (explicitAgentName) {
    return __decodeMaybeUriComponent(explicitAgentName.trim());
  }

  return "";
};

const __resolveQueueAgentIdentity = (
  event,
  channelName = "",
): {
  agentExtension: string;
  agentName: string;
} => {
  const explicitAgentName = __getAgentNameFromEvent(event);
  const explicitAgentExtension = __getAgentExtensionFromEvent(event);
  const ccAgentValue = __decodeMaybeUriComponent(
    __firstEventValue(event, ["variable_cc_agent", "cc_agent", "CC-Agent"]) || "",
  );
  const ccAgentExtension = __normalizeAgentExtension(ccAgentValue);
  const channelExtension = __extractExtension(channelName);
  const agentExtension =
    explicitAgentExtension || ccAgentExtension || channelExtension || "";

  let agentName = explicitAgentName;
  if (!agentName && ccAgentValue) {
    agentName = __normalizeAgentExtension(ccAgentValue);
  }
  if (!agentName) {
    agentName = agentExtension;
  }

  return {
    agentExtension,
    agentName,
  };
};

const __getAIAgentExtensionFromEvent = (
  event,
  aLegData?: {
    agent_extension?: string;
    forward_value?: string;
  },
  fallback = "",
): string => {
  const value =
    __firstEventValue(event, [
      "variable_ai_conversation_agent_uuid",
      "variable_ai_agent_id",
      "variable_agent_extension",
      "variable_sip_h_X-ForwardValue",
      "variable_sip_h_x-forwardvalue",
      "variable_forward_value",
    ]) ||
    aLegData?.agent_extension ||
    aLegData?.forward_value ||
    fallback;

  return __normalizeAgentExtension(value);
};

const __getAIAgentNameFromEvent = (
  event,
  aLegData?: {
    agent_name?: string;
    forward_name?: string;
  },
  fallback = "",
): string => {
  return __decodeMaybeUriComponent((__firstEventValue(event, [
    "variable_ai_agent_name",
    "variable_agent_name",
    "variable_sip_h_X-ForwardName",
    "variable_sip_h_x-forwardname",
    "variable_forward_name",
  ]) || aLegData?.agent_name || aLegData?.forward_name || fallback).trim());
};

const __logAgentNameResolution = (
  event,
  resolvedAgentName: string,
  resolvedAgentExtension: string,
  extra: Record<string, any> = {},
) => {
  const snapshot = {
    variable_agent_name: __getEventValue(event, "variable_agent_name") || "",
    variable_cc_agent: __getEventValue(event, "variable_cc_agent") || "",
    variable_effective_caller_id_name:
      __getEventValue(event, "variable_effective_caller_id_name") || "",
    variable_caller_id_name:
      __getEventValue(event, "variable_caller_id_name") || "",
    caller_caller_id_name:
      __getEventValue(event, "Caller-Caller-Id-Name") || "",
    caller_orig_caller_id_name:
      __getEventValue(event, "Caller-Orig-Caller-ID-Name") || "",
    variable_effective_caller_id_number:
      __getEventValue(event, "variable_effective_caller_id_number") || "",
    caller_caller_id_number:
      __getEventValue(event, "Caller-Caller-Id-Number") || "",
    caller_destination_number:
      __getEventValue(event, "Caller-Destination-Number") || "",
    variable_destination_number:
      __getEventValue(event, "variable_destination_number") || "",
    variable_forward_name:
      __getEventValue(event, "variable_forward_name") || "",
    variable_forward_value:
      __getEventValue(event, "variable_forward_value") || "",
    channel_name: __getEventValue(event, "Channel-Name") || "",
    other_leg_channel_name:
      __getEventValue(event, "Other-Leg-Channel-Name") || "",
    resolved_agent_extension: resolvedAgentExtension,
    resolved_agent_name: resolvedAgentName,
    ...extra,
  };
};

const __getContactUuidFromEvent = (event): string => {
  return __firstEventValue(event, [
    "variable_sip_h_X-ContactUuid",
    "variable_sip_h_x-contactuuid",
    "variable_contact_uuid",
    "contact_uuid",
  ]);
};

const __getContactNameFromEvent = (event): string => {
  return __decodeMaybeUriComponent(__firstEventValue(event, [
    "variable_sip_h_X-ContactName",
    "variable_sip_h_x-contactname",
    "variable_contact_name",
    "contact_name",
  ]));
};

const __getDidNumberFromEvent = (event): string => {
  return __decodeMaybeUriComponent(__firstEventValue(event, [
    "variable_sip_h_X-DID",
    "variable_sip_h_x-did",
    "variable_did_number",
    "did_number",
  ]));
};

const __getCampaignUuidFromEvent = (event): string => {
  return __firstEventValue(event, [
    "variable_sip_h_X-CampaignUuid",
    "variable_sip_h_X-CampaignUUID",
    "variable_sip_h_x-campaignuuid",
    "variable_campaign_uuid",
  ]);
};

const __decodeCampaignHeader = (value: string): string => {
  if (!value) {
    return "";
  }

  try {
    return decodeURIComponent(value);
  } catch (err) {
    console.warn(`Failed to decode campaign header value=${value}`, err);
    return value;
  }
};

const __getCampaignTypeFromEvent = (event): string => {
  return __firstEventValue(event, [
    "variable_sip_h_X-CampaignType",
    "variable_sip_h_x-campaigntype",
    "variable_campaign_type",
  ]);
};

const __getCampaignNameFromEvent = (event): string => {
  return __decodeCampaignHeader(
    __firstEventValue(event, [
      "variable_sip_h_X-CampaignName",
      "variable_sip_h_x-campaignname",
      "variable_campaign_name",
    ]),
  );
};

const __getCampaignNumberUuidFromEvent = (event): string => {
  return __firstEventValue(event, [
    "variable_sip_h_X-CampaignNumberUuid",
    "variable_sip_h_X-CampaignNumberUUID",
    "variable_sip_h_x-campaignnumberuuid",
    "variable_campaign_number_uuid",
  ]);
};

const __preserveTrackedCampaignRouting = (
  forwardType: string,
  forwardValue: string,
  trackedForwardType = "",
  trackedForwardValue = "",
  campaignUuid = "",
) => {
  const trackedType = (trackedForwardType || "").toUpperCase();
  const currentType = (forwardType || "").toUpperCase();

  if (campaignUuid) {
    return {
      forwardType: "CAMPAIGN",
      forwardValue: forwardValue || trackedForwardValue || campaignUuid,
    };
  }

  if (
    trackedType === "CAMPAIGN" &&
    currentType !== "QUEUE" &&
    currentType !== "GROUP"
  ) {
    return {
      forwardType: "CAMPAIGN",
      forwardValue: forwardValue || trackedForwardValue,
    };
  }

  return {
    forwardType,
    forwardValue,
  };
};

const __resolveTrackedALegUuid = (event): string | null => {
  const callUuid = __getEventValue(event, "Unique-ID") || "";
  const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
  const otherLegUuid = __getEventValue(event, "Other-Leg-Unique-ID") || "";

  if (aLegMap.has(callUuid)) {
    return callUuid;
  }
  if (xCid && aLegMap.has(xCid)) {
    return xCid;
  }
  if (bLegToALegMap.has(callUuid)) {
    return bLegToALegMap.get(callUuid) || null;
  }
  if (otherLegUuid && aLegMap.has(otherLegUuid)) {
    return otherLegUuid;
  }

  return null;
};

const __getTimingFields = (aLegData?: {
  start_time?: string;
  answered_time?: string;
}) => ({
  start_time: aLegData?.start_time || "",
  answered_time: aLegData?.answered_time || "",
});

const __findTrackedOtherLegUuid = (
  aLegUuid: string,
  aLegData?: {
    other_leg_uuid?: string;
  },
) => {
  const eventOtherLegUuid = aLegData?.other_leg_uuid || "";
  if (eventOtherLegUuid && eventOtherLegUuid !== aLegUuid) {
    return eventOtherLegUuid;
  }

  for (const [bLegUuid, trackedALegUuid] of bLegToALegMap.entries()) {
    if (trackedALegUuid === aLegUuid && bLegUuid !== aLegUuid) {
      return bLegUuid;
    }
  }

  return "";
};

const __getDirection = (
  aLegData?: {
    direction?: string;
    call_type?: string;
  },
  fallback = "",
) => {
  if (aLegData?.direction) {
    return aLegData.direction;
  }
  if (aLegData?.call_type === "outbound") {
    return "outbound";
  }
  return fallback;
};

const __hasQueuedRouting = (
  aLegData?: {
    call_type?: string;
    forward_type?: string;
    context_path?: string[];
  },
  contextPath: string[] = [],
  forwardType = "",
) => {
  const trackedCallType = (aLegData?.call_type || "").toLowerCase();
  const trackedForwardType = (aLegData?.forward_type || "").toUpperCase();
  const currentForwardType = (forwardType || "").toUpperCase();
  const mergedContextPath = [...(aLegData?.context_path || []), ...contextPath];

  return (
    trackedCallType === "queue" ||
    trackedCallType === "group" ||
    trackedForwardType === "QUEUE" ||
    trackedForwardType === "GROUP" ||
    currentForwardType === "QUEUE" ||
    currentForwardType === "GROUP" ||
    mergedContextPath.includes("queue") ||
    mergedContextPath.includes("group")
  );
};

const __isInternalConferenceUser = (name?: string | null) =>
  Boolean(name) && name.length <= 6 && /^[0-9]+$/.test(name);

const __isAICallRoute = (
  context = "",
  forwardType = "",
  aLegData?: {
    call_type?: string;
    forward_type?: string;
    context_path?: string[];
  },
) => {
  const trackedCallType = (aLegData?.call_type || "").toLowerCase();
  const trackedForwardType = (aLegData?.forward_type || "").toUpperCase();
  const currentForwardType = (forwardType || "").toUpperCase();
  const contextPath = aLegData?.context_path || [];

  return (
    context === "ai" ||
    context === "ai-conference" ||
    contextPath.includes("ai") ||
    contextPath.includes("ai-conference") ||
    trackedCallType === "ai" ||
    trackedForwardType === "AI" ||
    currentForwardType === "AI"
  );
};

const __isAIActiveContext = (context = "") =>
  context === "ai" || context === "ai-conference";

const __resolveAIAgentStatus = (
  currentContext = "",
  aLegData?: {
    call_type?: string;
    forward_type?: string;
    context_path?: string[];
  },
) => {
  const contextPath = aLegData?.context_path || [];
  const resolvedContext =
    currentContext || contextPath[contextPath.length - 1] || "";

  if (
    !__isAICallRoute(resolvedContext, aLegData?.forward_type || "", aLegData)
  ) {
    return "";
  }

  if (
    contextPath.includes("ai-conference") &&
    !__isAIActiveContext(resolvedContext)
  ) {
    return "Transferred";
  }

  if (resolvedContext === "ai-conference") {
    return "Connected";
  }

  return "Connecting";
};

const __getTalkTimeSecondsFromTrackedCall = (aLegData?: {
  answered_time?: string;
}) => {
  if (!aLegData?.answered_time) {
    return 0;
  }

  const answeredAt = Date.parse(aLegData.answered_time);
  if (Number.isNaN(answeredAt)) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - answeredAt) / 1000));
};

const __resolveTrackedALegUuidFromUniqueId = (
  uniqueId: string,
): string | null => {
  if (!uniqueId) {
    return null;
  }

  if (aLegMap.has(uniqueId)) {
    return uniqueId;
  }

  if (bLegToALegMap.has(uniqueId)) {
    return bLegToALegMap.get(uniqueId) || null;
  }

  for (const [aLegUuid, aLegData] of aLegMap.entries()) {
    if (aLegData.other_leg_uuid === uniqueId) {
      return aLegUuid;
    }
  }

  return null;
};

const __cleanupTrackedCall = (
  aLegUuid: string,
  ...uuidsToRemove: Array<string | undefined>
) => {
  const aLegData = aLegMap.get(aLegUuid);
  aLegMap.delete(aLegUuid);

  const knownUuids = new Set<string>([aLegUuid]);
  if (aLegData?.other_leg_uuid) {
    knownUuids.add(aLegData.other_leg_uuid);
  }
  uuidsToRemove
    .filter(Boolean)
    .forEach((uuid) => knownUuids.add(uuid as string));

  for (const [bLegUuid, trackedALegUuid] of bLegToALegMap.entries()) {
    if (trackedALegUuid === aLegUuid || knownUuids.has(bLegUuid)) {
      bLegToALegMap.delete(bLegUuid);
      queueAgentByBLegMap.delete(bLegUuid);
    }
  }
};

const __cleanupExpiredForcedHangupFallbacks = () => {
  const now = Date.now();
  const expiredAliases = new Set<string>();

  for (const [alias, entry] of forcedHangupFallbackMap.entries()) {
    if (now - entry.created_at > forcedHangupFallbackWindowMs) {
      expiredAliases.add(alias);
      entry.aliases.forEach((knownAlias) => expiredAliases.add(knownAlias));
    }
  }

  expiredAliases.forEach((alias) => forcedHangupFallbackMap.delete(alias));
};

const __registerForcedHangupFallback = (
  payload: Record<string, any>,
  ...aliases: Array<string | undefined>
) => {
  __cleanupExpiredForcedHangupFallbacks();

  const callUuid = String(payload?.call_uuid || "");
  if (!callUuid) {
    return;
  }

  const uniqueAliases = Array.from(
    new Set(
      [callUuid, ...aliases].filter((alias): alias is string => Boolean(alias)),
    ),
  );

  const entry = {
    call_uuid: callUuid,
    aliases: uniqueAliases,
    payload: {
      ...payload,
      call_uuid: callUuid,
    },
    created_at: Date.now(),
  };

  uniqueAliases.forEach((alias) => {
    forcedHangupFallbackMap.set(alias, entry);
  });
};

const __consumeForcedHangupFallback = (
  ...aliases: Array<string | undefined>
) => {
  __cleanupExpiredForcedHangupFallbacks();

  for (const alias of aliases) {
    if (!alias) {
      continue;
    }

    const entry = forcedHangupFallbackMap.get(alias);
    if (entry) {
      entry.aliases.forEach((knownAlias) => {
        forcedHangupFallbackMap.delete(knownAlias);
      });
      return entry;
    }
  }

  return null;
};

/* Answering-machine verdict per channel uuid, read off the hangup event
   (campaign-amd.lua leaves mcm_amd_result / mcm_amd_message on the leg).
   Merged into every call-end payload for that uuid. */
const __amdVerdictByUuid = new Map<string, { amd_result: string; amd_message: string }>();
const __rememberAmdVerdict = (event: any) => {
  const result = String(__getEventValue(event, "variable_mcm_amd_result") || "").trim();
  if (!result) return;
  const message = String(__getEventValue(event, "variable_mcm_amd_message") || "").trim();
  for (const key of [__getEventValue(event, "Unique-ID"), __getEventValue(event, "variable_uuid"), __getEventValue(event, "Other-Leg-Unique-ID")]) {
    if (key) __amdVerdictByUuid.set(String(key), { amd_result: result, amd_message: message });
  }
  if (__amdVerdictByUuid.size > 5000) __amdVerdictByUuid.delete(__amdVerdictByUuid.keys().next().value as string);
};

/* The dialer engine learns how one of its own legs ended from this, whether
   or not the leg was ever answered (an unanswered leg is never a tracked
   call, so the usual call-end never fired for it). */
const __publishCampaignLegEnd = (event: any) => {
  try {
    const campaignUuid = String(__getEventValue(event, "variable_sip_h_X-CampaignUuid") || "").trim();
    if (!campaignUuid) return;
    if (String(__getEventValue(event, "Call-Direction") || "").toLowerCase() !== "outbound") return;
    const billsec = Number(__getEventValue(event, "variable_billsec")) || 0;
    void NatsController.publishCallcenterEvents({
      type: "call-end",
      campaign_uuid: campaignUuid,
      campaign_number_uuid: String(__getEventValue(event, "variable_sip_h_X-CampaignNumberUuid") || ""),
      sip_call_id: String(__getEventValue(event, "variable_sip_call_id") || __getEventValue(event, "variable_sip_h_X-cid") || ""),
      call_uuid: String(__getEventValue(event, "Unique-ID") || ""),
      hangup_cause: String(__getEventValue(event, "variable_hangup_cause") || __getEventValue(event, "Hangup-Cause") || "NORMAL_CLEARING"),
      talk_time_sec: billsec,
      direction: "outbound",
      called_number: String(__getEventValue(event, "Caller-Destination-Number") || ""),
      amd_result: String(__getEventValue(event, "variable_mcm_amd_result") || ""),
      amd_message: String(__getEventValue(event, "variable_mcm_amd_message") || ""),
      status: "hangup",
    }).catch((err: any) => console.error("campaign leg end publish failed:", err));
  } catch (err) {
    console.error("campaign leg end publish failed:", err);
  }
};

const __buildTrackedCallPayload = (
  aLegUuid: string,
  aLegData?: TrackedCall,
  overrides: Record<string, any> = {},
) => {
  const currentContext =
    overrides.current_context ||
    aLegData?.context_path?.[aLegData.context_path.length - 1] ||
    "";
  const bLegUuid =
    overrides.b_leg_uuid || __findTrackedOtherLegUuid(aLegUuid, aLegData);

  return {
    ...(__amdVerdictByUuid.get(aLegUuid) || {}),
    call_uuid: aLegUuid,
    b_leg_uuid: bLegUuid,
    sip_call_id: aLegData?.sipCallId || aLegData?.xCid || "",
    caller_number: aLegData?.caller_number || "",
    called_number: aLegData?.called_number || "",
    direction: __getDirection(aLegData, "inbound"),
    call_type: aLegData?.call_type || "direct",
    domain: aLegData?.domain || "",
    forward_type: aLegData?.forward_type || "",
    forward_value: aLegData?.forward_value || "",
    forward_name: aLegData?.forward_name || "",
    did_number: aLegData?.did_number || "",
    campaign_type: aLegData?.campaign_type || "",
    campaign_name: aLegData?.campaign_name || "",
    campaign_uuid: aLegData?.campaign_uuid || "",
    campaign_number_uuid: aLegData?.campaign_number_uuid || "",
    contact_uuid: aLegData?.contact_uuid || "",
    contact_name: aLegData?.contact_name || "",
    context_path: aLegData?.context_path || [],
    current_context: currentContext,
    agent_extension: aLegData?.agent_extension || "",
    agent_name: aLegData?.agent_name || "",
    ...__getTimingFields(aLegData),
    ...overrides,
  };
};

const __hasOnlyPublicContext = (aLegData?: TrackedCall) => {
  const contextPath = aLegData?.context_path || [];
  return contextPath.length === 0 || contextPath.every((context) => context === "public");
};

const __hasDeferredPublicStart = (aLegData?: TrackedCall) => {
  if (!aLegData?.deferred_public_start) {
    return false;
  }

  return (
    aLegData?.direction === "inbound" &&
    (aLegData?.call_type || "direct") === "direct" &&
    __hasOnlyPublicContext(aLegData)
  );
};

const __releaseDeferredPublicStart = (
  aLegUuid?: string | null,
  aLegData?: TrackedCall,
  reason = "unknown",
): TrackedCall | undefined => {
  if (!aLegUuid || !aLegData || !aLegData.deferred_public_start) {
    return aLegData;
  }

  const releasedCall: TrackedCall = {
    ...aLegData,
    deferred_public_start: false,
  };
  aLegMap.set(aLegUuid, releasedCall);

  console.log(
    `Releasing deferred public call-start a_leg=${aLegUuid} reason=${reason} context_path=${JSON.stringify(releasedCall.context_path || [])}`,
  );

  NatsController.publishCallcenterEvents({
    type: "call-start",
    call_uuid: aLegUuid,
    caller_number: releasedCall.caller_number || "",
    called_number: releasedCall.called_number || "",
    direction: "inbound",
    status: "connecting",
    domain: releasedCall.domain || "",
    accountcode: releasedCall.accountcode || "",
    fsServer: fsServer,
    start_time: releasedCall.start_time || new Date().toISOString(),
    answered_time: releasedCall.answered_time || "",
  });

  return releasedCall;
};

const __publishTrackedRingingEvent = (
  aLegUuid?: string | null,
  aLegData?: TrackedCall,
  overrides: Record<string, any> = {},
  source = "unknown",
) => {
  if (!aLegUuid || !aLegData) {
    console.warn(
      `Skipping call-ringing publish: missing tracked CHANNEL_CREATE snapshot source=${source} a_leg=${aLegUuid || ""}`,
    );
    return false;
  }

  if (__hasDeferredPublicStart(aLegData)) {
    console.log(
      `Skipping deferred public call-ringing source=${source} a_leg=${aLegUuid}`,
    );
    return false;
  }

  NatsController.publishCallcenterEvents({
    type: "call-ringing",
    status: "ringing",
    ...__buildTrackedCallPayload(aLegUuid, aLegData, overrides),
  });
  return true;
};

const __resolveSentimentCallPayload = (lookup: {
  sipCallId?: string;
  callUUID?: string;
  callId?: string;
  calledUniqueId?: string;
  bLegUuid?: string;
  overrides?: Record<string, any>;
}) => {
  const overrides = lookup.overrides || {};
  const candidateIds = [
    lookup.callUUID,
    lookup.callId,
    lookup.calledUniqueId,
    lookup.bLegUuid,
  ].filter(Boolean) as string[];

  for (const candidateId of candidateIds) {
    const trackedALegUuid = __resolveTrackedALegUuidFromUniqueId(candidateId);
    if (!trackedALegUuid) {
      continue;
    }

    const trackedALegData = aLegMap.get(trackedALegUuid);
    if (!trackedALegData) {
      continue;
    }

    return {
      answered_by: "",
      status: "answered",
      ...__buildTrackedCallPayload(trackedALegUuid, trackedALegData, overrides),
    };
  }

  const state = store.getState() as any;
  const bridgeCalls = state.bridgeCalls || [];
  const matchedBridgeCall = bridgeCalls.find((call) => {
    const lookupValues = candidateIds.concat(lookup.sipCallId || "");
    return lookupValues.some(
      (value) =>
        value &&
        (call?.sipCallId === value ||
          call?.callerUniqueId === value ||
          call?.calledUniqueId === value),
    );
  });

  if (matchedBridgeCall) {
    const direction =
      matchedBridgeCall.direction ||
      (matchedBridgeCall.calledDialed ? "outbound" : "inbound");
    const callUUID =
      lookup.callUUID ||
      matchedBridgeCall.callerUniqueId ||
      matchedBridgeCall.calledUniqueId ||
      "";
    const bLegUuid =
      lookup.bLegUuid ||
      matchedBridgeCall.calledUniqueId ||
      matchedBridgeCall.callerUniqueId ||
      "";

    return {
      call_uuid: callUUID,
      b_leg_uuid: bLegUuid,
      caller_number:
        matchedBridgeCall.caller_number ||
        matchedBridgeCall.callerNumber ||
        matchedBridgeCall.callerUser ||
        "",
      called_number:
        matchedBridgeCall.called_number ||
        matchedBridgeCall.calledNumber ||
        matchedBridgeCall.calledUser ||
        "",
      direction,
      answered_by:
        matchedBridgeCall.answered_by || matchedBridgeCall.answeredBy || "",
      call_type:
        matchedBridgeCall.call_type ||
        matchedBridgeCall.callType ||
        (direction === "outbound" ? "outbound" : "direct"),
      domain: matchedBridgeCall.domain || "",
      forward_type:
        matchedBridgeCall.forward_type || matchedBridgeCall.forwardType || "",
      forward_value:
        matchedBridgeCall.forward_value || matchedBridgeCall.forwardValue || "",
      forward_name:
        matchedBridgeCall.forward_name || matchedBridgeCall.forwardName || "",
      did_number:
        matchedBridgeCall.did_number || matchedBridgeCall.didNumber || "",
      campaign_type:
        matchedBridgeCall.campaign_type || matchedBridgeCall.campaignType || "",
      campaign_name:
        matchedBridgeCall.campaign_name || matchedBridgeCall.campaignName || "",
      campaign_uuid:
        matchedBridgeCall.campaign_uuid || matchedBridgeCall.campaignUuid || "",
      campaign_number_uuid:
        matchedBridgeCall.campaign_number_uuid || matchedBridgeCall.campaignNumberUuid || "",
      contact_uuid:
        matchedBridgeCall.contact_uuid || matchedBridgeCall.contactUuid || "",
      contact_name:
        matchedBridgeCall.contact_name || matchedBridgeCall.contactName || "",
      context_path:
        matchedBridgeCall.context_path || matchedBridgeCall.contextPath || [],
      current_context:
        matchedBridgeCall.current_context ||
        matchedBridgeCall.currentContext ||
        "",
      agent_extension:
        matchedBridgeCall.agent_extension ||
        matchedBridgeCall.agentExtension ||
        "",
      agent_name:
        matchedBridgeCall.agent_name || matchedBridgeCall.agentName || "",
      start_time: matchedBridgeCall.start_time || "",
      answered_time: matchedBridgeCall.answered_time || "",
      status: "answered",
      ...overrides,
    };
  }

  return {
    call_uuid: lookup.callUUID || lookup.calledUniqueId || lookup.callId || "",
    b_leg_uuid: lookup.bLegUuid || lookup.callId || "",
    caller_number: "",
    called_number: "",
    direction: "",
    answered_by: "",
    call_type: "",
    domain: "",
    forward_type: "",
    forward_value: "",
    forward_name: "",
    did_number: "",
    campaign_type: "",
    campaign_name: "",
    campaign_uuid: "",
    campaign_number_uuid: "",
    contact_uuid: "",
    contact_name: "",
    context_path: [],
    current_context: "",
    agent_extension: "",
    agent_name: "",
    ...resolveCallTiming({
      sipCallId: lookup.sipCallId,
      callUuid: lookup.callUUID,
      callId: lookup.callId,
      calledUniqueId: lookup.calledUniqueId,
      bLegUuid: lookup.bLegUuid,
    }),
    status: "answered",
    ...overrides,
  };
};

const __resolveEventBLegUuid = (
  event,
  aLegUuid: string,
  aLegData?: {
    other_leg_uuid?: string;
  },
) => {
  const otherLegUuid = __getEventValue(event, "Other-Leg-Unique-ID") || "";
  if (otherLegUuid && otherLegUuid !== aLegUuid) {
    return otherLegUuid;
  }

  const trackedOtherLegUuid = __findTrackedOtherLegUuid(aLegUuid, aLegData);
  if (trackedOtherLegUuid && trackedOtherLegUuid !== aLegUuid) {
    return trackedOtherLegUuid;
  }

  const eventUuid = __getEventValue(event, "Unique-ID") || "";
  if (eventUuid && eventUuid !== aLegUuid) {
    return eventUuid;
  }

  const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
  if (xCid && xCid !== aLegUuid) {
    return xCid;
  }

  return "";
};

const __markTrackedCallAsConference = (
  memberUniqueId: string,
  confId: string,
  domain = "",
) => {
  const aLegUuid = __resolveTrackedALegUuidFromUniqueId(memberUniqueId);
  if (!aLegUuid) {
    return null;
  }

  const aLegData = aLegMap.get(aLegUuid);
  if (!aLegData) {
    return null;
  }

  const contextPath = aLegData.context_path?.includes("conference")
    ? aLegData.context_path
    : [...(aLegData.context_path || []), "conference"];

  const updatedCall = {
    ...aLegData,
    context_path: contextPath,
    domain: domain || aLegData.domain,
    forward_type: "conference",
    forward_value: confId,
    forward_name: confId,
  };

  aLegMap.set(aLegUuid, updatedCall);
  return { aLegUuid, aLegData: updatedCall };
};

const __getConferenceMembersSnapshot = (confId: string) =>
  store
    .getState()
    .conferenceMembers.filter((member) => member.confId === confId);

const __isConferenceMemberUniqueId = (
  confId: string,
  uniqueId?: string | null,
) => {
  if (!confId || !uniqueId) {
    return false;
  }

  return __getConferenceMembersSnapshot(confId).some(
    (member) => member?.uniqueId === uniqueId,
  );
};


const __conferenceMemberNumber = (member) =>
  member?.userNumber || member?.userName || "";

const __conferenceMemberLabel = (member) =>
  member?.userName || __conferenceMemberNumber(member) || "";

const __fallbackConferenceMemberName = (memberNumber: string): string =>
  __isInternalConferenceUser(memberNumber)
    ? memberNumber
    : "Unknown Contact";

const __isNumericLikeDisplayValue = (value: string): boolean =>
  /^[+0-9]{2,20}$/.test(String(value || "").trim());

const __isUsableMemberDisplayName = (value: string): boolean => {
  const trimmedValue = String(value || "").trim();
  if (!trimmedValue) {
    return false;
  }
  if (trimmedValue === "Unknown Contact") {
    return false;
  }
  return !__isNumericLikeDisplayValue(trimmedValue);
};

const __stripDialPrefixForNameResolution = (value: string): string => {
  const trimmedValue = String(value || "").trim();
  if (!trimmedValue) {
    return "";
  }

  for (const prefix of ["77701", "77705"]) {
    if (trimmedValue.startsWith(prefix)) {
      return trimmedValue.slice(prefix.length);
    }
  }

  return trimmedValue;
};

const __cacheBridgeCallForNameResolution = (row?: Record<string, any>) => {
  if (!row) {
    return;
  }

  const now = Date.now();
  const callerUniqueId = String(row.callerUniqueId || "").trim();
  const calledUniqueId = String(row.calledUniqueId || "").trim();

  if (callerUniqueId) {
    bridgeNameResolutionCache.set(`caller:${callerUniqueId}`, {
      row: { ...row },
      createdAt: now,
    });
  }

  if (calledUniqueId) {
    bridgeNameResolutionCache.set(`called:${calledUniqueId}`, {
      row: { ...row },
      createdAt: now,
    });
  }
};

const __getBridgeCallsForNameResolution = () => {
  const now = Date.now();
  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const cachedCalls: Record<string, any>[] = [];

  for (const [cacheKey, item] of bridgeNameResolutionCache.entries()) {
    if (now - item.createdAt > bridgeNameResolutionCacheWindowMs) {
      bridgeNameResolutionCache.delete(cacheKey);
      continue;
    }
    cachedCalls.push(item.row);
  }

  return [...bridgeCalls, ...cachedCalls];
};

const __resolveMemberDisplayNameFromBridgeCalls = (
  memberNumber: string,
  domain = "",
  memberUniqueId = "",
): string => {
  if (!memberNumber && !memberUniqueId) {
    return "";
  }

  const bridgeCalls = __getBridgeCallsForNameResolution();
  const normalizedMemberNumber = __stripDialPrefixForNameResolution(memberNumber);
  for (let i = bridgeCalls.length - 1; i >= 0; i -= 1) {
    const row = bridgeCalls[i] || {};
    if (domain && row.domain && row.domain !== domain) {
      continue;
    }

    const agentExtension = String(row.agent_extension || row.agentExtension || "").trim();
    const agentName = String(row.agent_name || row.agentName || "").trim();
    const contactUuid = String(row.contact_uuid || row.contactUuid || "").trim();
    const contactName = String(row.contact_name || row.contactName || "").trim();
    const calledUniqueId = String(row.calledUniqueId || row.called_unique_id || "").trim();
    const callerUniqueId = String(row.callerUniqueId || row.caller_unique_id || "").trim();
    const calledUser = __stripDialPrefixForNameResolution(
      String(row.calledUser || row.called_user || "").trim(),
    );
    const callerUser = __stripDialPrefixForNameResolution(
      String(row.callerUser || row.caller_user || "").trim(),
    );
    const forwardType = String(row.forwardType || row.forward_type || "").toUpperCase();
    const normalizedMemberUniqueId = String(memberUniqueId || "").trim();

    // If conference event includes a member uniqueId, only trust calls rows that
    // explicitly contain that same leg uniqueId.
    if (normalizedMemberUniqueId) {
      if (
        calledUniqueId !== normalizedMemberUniqueId &&
        callerUniqueId !== normalizedMemberUniqueId
      ) {
        continue;
      }
    }

    if (
      agentExtension &&
      __stripDialPrefixForNameResolution(agentExtension) === normalizedMemberNumber &&
      __isUsableMemberDisplayName(agentName)
    ) {
      return agentName;
    }

    const isContactUuidMatch = Boolean(contactUuid && contactUuid === memberNumber);
    const isContactNumberMatch = Boolean(
      normalizedMemberNumber &&
      (
        calledUser === normalizedMemberNumber ||
        callerUser === normalizedMemberNumber
      ),
    );
    const isMatchedPhoneLegByUniqueId = Boolean(
      normalizedMemberUniqueId &&
      forwardType === "PHONE" &&
      (
        calledUniqueId === normalizedMemberUniqueId ||
        callerUniqueId === normalizedMemberUniqueId
      ),
    );
    if (isContactUuidMatch || isContactNumberMatch) {
      if (
        __isUsableMemberDisplayName(contactName) &&
        contactName !== agentName &&
        // Never assign agent name as contact name for another member.
        (!__isUsableMemberDisplayName(agentName) || contactName !== agentName)
      ) {
        return contactName;
      }
    }

    if (isMatchedPhoneLegByUniqueId) {
      const isAgentMember =
        __stripDialPrefixForNameResolution(agentExtension) === normalizedMemberNumber;
      if (
        !isAgentMember &&
        __isUsableMemberDisplayName(contactName) &&
        contactName !== agentName
      ) {
        return contactName;
      }
    }
  }

  return "";
};

const __resolveConferenceMemberDisplayNameForWrite = (
  memberNumber: string,
  domain = "",
  memberUniqueId = "",
): string =>
  __resolveMemberDisplayNameFromBridgeCalls(
    memberNumber,
    domain,
    memberUniqueId,
  ) || __fallbackConferenceMemberName(memberNumber);

const __refreshConferenceMemberNameByUniqueId = (
  memberUniqueId: string,
  options: {
    confId?: string;
    userNumber?: string;
    domain?: string;
  } = {},
) => {
  if (!memberUniqueId) {
    return;
  }

  const targetMember = store.getState().conferenceMembers.find(
    (member) =>
      member.uniqueId === memberUniqueId &&
      (!options.confId || member.confId === options.confId),
  );

  if (!targetMember) {
    return;
  }

  const memberNumber = options.userNumber || __conferenceMemberNumber(targetMember);
  const domain = options.domain || targetMember.domain || "";
  const resolvedName = __resolveMemberDisplayNameFromBridgeCalls(
    memberNumber,
    domain,
    memberUniqueId,
  );

  // Late correction only promotes confident names from Calls rows.
  if (!__isUsableMemberDisplayName(resolvedName)) {
    return;
  }

  if (
    targetMember.userName === resolvedName &&
    targetMember.displayName === resolvedName
  ) {
    return;
  }

  dispatch(
    updateConfMember({
      uniqueId: memberUniqueId,
      userName: resolvedName,
      displayName: resolvedName,
      userNumber: memberNumber,
    }),
  );
};

const __scheduleConferenceMemberNameRefresh = (options: {
  uniqueId: string;
  confId: string;
  userNumber: string;
  domain: string;
}) => {
  if (!options.uniqueId) {
    return;
  }

  for (let attempt = 1; attempt <= confMemberNameRetryAttempts; attempt += 1) {
    setTimeout(() => {
      __refreshConferenceMemberNameByUniqueId(options.uniqueId, options);
    }, confMemberNameRetryIntervalMs * attempt);
  }
};

const __upsertConferenceMemberTimeline = (
  confId: string,
  member: {
    uniqueId: string;
    userName: string;
    userNumber?: string;
    domain?: string;
    member_joined_timestamp?: number;
  },
  overrides: Record<string, any> = {},
) => {
  const conferenceTimeline =
    conferenceMemberTimelineMap.get(confId) || new Map();
  const existingMember = conferenceTimeline.get(member.uniqueId);
  const joined =
    overrides.joined ||
    existingMember?.joined ||
    (member.member_joined_timestamp
      ? new Date(member.member_joined_timestamp).toISOString()
      : new Date().toISOString());

  conferenceTimeline.set(member.uniqueId, {
    unique_id: member.uniqueId,
    name:
      overrides.name ||
      existingMember?.name ||
      __resolveConferenceMemberDisplayNameForWrite(
        __conferenceMemberNumber(member),
        member.domain || "",
        member.uniqueId,
      ),
    number: overrides.number || existingMember?.number || __conferenceMemberNumber(member),
    joined,
    left:
      overrides.left !== undefined
        ? overrides.left
        : existingMember?.left || null,
    // MCM_CONF_MEMBER_CONTROL:timeline-keep-state - a roster rebuild must not forget who is muted or held
    muted: existingMember?.muted === true,
    held: existingMember?.held === true,
    heldMuted: existingMember?.heldMuted === true, // MCM_CONF_MEMBER_CONTROL:timeline-keep-held-muted
  });

  conferenceMemberTimelineMap.set(confId, conferenceTimeline);
};

const __buildConferenceMembersPayload = (
  confId: string,
  confMembers = __getConferenceMembersSnapshot(confId),
) => {
  const conferenceTimeline =
    conferenceMemberTimelineMap.get(confId) || new Map();
  const conference = __getConferenceEntry(confId);

  confMembers.forEach((member) => {
    __upsertConferenceMemberTimeline(confId, member, { left: null });
  });

  return [...conferenceTimeline.values()].map((member) => ({
    uniqueId: member.unique_id,
    fsServer: fsServer || "",
    name: member.name || member.number,
    number: member.number,
    is_owner: __isConferenceOwnerMember(conference, member),
    joined: member.joined,
    left: member.left,
    // MCM_CONF_MEMBER_CONTROL:roster-state
    is_muted: member.muted === true,
    is_held: member.held === true,
    added_by: conferenceAddedBy.get(member.unique_id) || null, // MCM_CONF_MEMBER_CONTROL:roster-added-by
  }));
};

/** Record a member's mute / hold state and tell the browsers, once per change. */
const __setConferenceMemberState = (
  confId: string,
  uniqueId: string,
  state: { muted?: boolean; held?: boolean; heldMuted?: boolean }, // MCM_CONF_MEMBER_CONTROL:state-held-muted
) => {
  const timeline = conferenceMemberTimelineMap.get(confId);
  const entry = timeline?.get(uniqueId);
  if (!timeline || !entry) {
    return;
  }
  const next = { ...entry, ...state };
  if (next.muted === entry.muted && next.held === entry.held) {
    return;
  }
  timeline.set(uniqueId, next);
  __publishConferenceMembershipUpdate(confId);
};

// MCM_CONF_MEMBER_CONTROL:hold-with-music
// Hold one conference member: they stop being heard (a quiet mute, no
// "you are muted" prompt) and hear the hold music instead of the room
// (uuid_displace replaces the audio sent to their leg). FreeSWITCH's own
// `conference hold` only flags the member here; they kept hearing everyone.
const conferenceHoldMusic = "local_stream://moh";
const __holdConferenceMember = async (options: {
  confId: string;
  uniqueId: string;
  memberId: string;
  hold: boolean;
  fsServer: string;
  label: string;
}) => {
  const { confId, uniqueId, memberId, hold, label } = options;
  const entry = conferenceMemberTimelineMap.get(confId)?.get(uniqueId);
  if (!entry) {
    return;
  }
  const run = async (command: string, arg: string) =>
    String((await ESLController.api(command, arg, options.fsServer)) || "").trim();
  const ok = (reply: string) => /^\+?OK/i.test(reply);

  if (hold) {
    if (entry.held) {
      return;
    }
    const mutedBefore = entry.muted === true;
    const mute = mutedBefore ? "already muted" : await run("conference", `${confId} mute ${memberId} quiet`);
    const music = await run("uuid_displace", `${uniqueId} start ${conferenceHoldMusic} 0`);
    console.log(
      `[conf-member-control] ${label} hold member ${memberId} in ${confId}: mute=${mute || "no reply"} music=${music || "no reply"}`,
    );
    if (!ok(music)) {
      // No music means no hold: put them back as they were rather than leave them silent.
      if (!mutedBefore && ok(mute)) await run("conference", `${confId} unmute ${memberId} quiet`);
      return;
    }
    __setConferenceMemberState(confId, uniqueId, {
      held: true,
      heldMuted: mutedBefore,
      ...(mutedBefore || ok(mute) ? { muted: true } : {}),
    });
    return;
  }

  const music = await run("uuid_displace", `${uniqueId} stop ${conferenceHoldMusic}`);
  const keepMuted = entry.heldMuted === true;
  const unmute = keepMuted ? "kept muted" : await run("conference", `${confId} unmute ${memberId} quiet`);
  console.log(
    `[conf-member-control] ${label} unhold member ${memberId} in ${confId}: music=${music || "no reply"} unmute=${unmute || "no reply"}`,
  );
  __setConferenceMemberState(confId, uniqueId, {
    held: false,
    heldMuted: false,
    ...(keepMuted || !ok(unmute) ? {} : { muted: false }),
  });
};

const __getConferenceTrackedALegUuids = (confId: string) => {
  const aLegUuids = new Set<string>();
  const conference = store
    .getState()
    .conference.find((item) => item.confId === confId);

  if (Array.isArray(conference?.sourceCallUuids)) {
    conference.sourceCallUuids.forEach((uuid) => {
      if (uuid) {
        aLegUuids.add(uuid);
      }
    });
  }

  __getConferenceMembersSnapshot(confId).forEach((member) => {
    const aLegUuid = __resolveTrackedALegUuidFromUniqueId(member.uniqueId);
    if (aLegUuid) {
      aLegUuids.add(aLegUuid);
    }
  });

  return [...aLegUuids];
};

const __resolveConferenceMemberSipCallId = (
  eventInfo: { uniqueId: string; xCid?: string },
  trackedConferenceCallForMember?: { aLegData?: any } | null,
) => {
  const trackedXCid = trackedConferenceCallForMember?.aLegData?.xCid;
  if (trackedXCid) {
    return trackedXCid;
  }

  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const matchedBridgeCall = bridgeCalls.find(
    (call) =>
      call?.callerUniqueId === eventInfo.uniqueId ||
      call?.calledUniqueId === eventInfo.uniqueId,
  );

  if (matchedBridgeCall?.xCid) {
    return __sipCallId(matchedBridgeCall.xCid);
  }

  return eventInfo.xCid || "";
};

const __buildConferenceSipCallIds = (
  confMembers = __getConferenceMembersSnapshot(""),
) =>
  [
    ...new Set(
      confMembers
        .map(
          (member) =>
            member?.xCid ||
            member?.sipCallId ||
            browserContactSipIds.get(member?.uniqueId), // MCM_CONF_MEMBER_CONTROL:browser-sip-ids
        )
        .filter(Boolean),
    ),
  ];

const __getConferenceEntry = (confId: string) =>
  store.getState().conference.find((item) => item.confId === confId);

const __normalizeUser = (value?: string | null) =>
  String(value || "")
    .trim()
    .replace(/_web$|_hw$/, "");

const __isConferenceOwnerMember = (
  conference: any,
  member?: { unique_id?: string; uniqueId?: string; number?: string } | null,
) => {
  if (!conference || !member) {
    return false;
  }

  const configuredOwner = __normalizeUser(conference?.conferenceOwner);
  const memberNumber = __normalizeUser(member?.number);
  if (configuredOwner) {
    return Boolean(memberNumber && configuredOwner === memberNumber);
  }

  // Legacy conferences did not carry conferenceOwner; only then use the anchor UUID.
  const ownerUuid = String(conference?.callerUniqueId || "").trim();
  const memberUuid = String(member?.unique_id || member?.uniqueId || "").trim();
  return Boolean(ownerUuid && memberUuid && ownerUuid === memberUuid);
};

const __isConferenceOwnerUniqueId = (
  confId: string,
  userName?: string | null,
) => {
  if (!confId) {
    return false;
  }

  const conference = __getConferenceEntry(confId);
  if (!conference) {
    return false;
  }

  const configuredOwner = __normalizeUser(conference?.conferenceOwner);
  if (!configuredOwner) {
    // Legacy conferences without explicit conferenceOwner are not owner-teardown eligible.
    return false;
  }

  const normalizedUserName = __normalizeUser(userName);
  if (!normalizedUserName) {
    return false;
  }

  return normalizedUserName === configuredOwner;
};

const __kickConferenceAndCleanup = async (
  confId: string,
  fsServer?: string,
) => {
  const conference = __getConferenceEntry(confId);
  if (!conference) {
    return false;
  }

  const targetFsServer = fsServer || conference.fsServer;

  console.log(
    `Conference owner left, tearing down confId=${confId} ownerUuid=${conference.callerUniqueId}`,
  );

  if (targetFsServer) {
    const event = {
      command: "conference",
      arg: `${confId} kick all`,
      fsServer: targetFsServer,
    };
    await delay(2000);
    ESLController.event(event);
  } else {
    console.warn(
      `Conference ${confId} has no fsServer for kick all; removing local conference state only`,
    );
  }

  const terminalized = __terminalizeConferenceCall(
    confId,
    "kick-all teardown",
  );
  if (!terminalized) {
    console.log(
      `Conference ${confId} kick-all teardown completed without terminal publish (already closed or missing)`,
    );
  }

  dispatch(
    removeConf({
      callerUniqueId: conference.callerUniqueId,
      confId,
    }),
  );

  return true;
};

const __terminalizeConferenceCall = (
  confId: string,
  reason: string,
) => {
  const conferenceCall = conferenceLiveCallMap.get(confId);
  if (!conferenceCall) {
    return false;
  }

  if (conferenceCall.terminalized) {
    console.log(
      `Conference ${confId} already terminalized; skipping duplicate close (${reason})`,
    );
    return false;
  }

  const startedAt = conferenceCall.started_at || new Date().toISOString();
  const terminalPayload = __buildConferenceVirtualCallPayload(confId, startedAt, {
    status: "hangup",
    hangup_cause: "NORMAL_CLEARING",
    talk_time_sec: 0,
  });

  console.log(
    `Conference ${confId} terminalized via ${reason}`,
    JSON.stringify({
      started_at: startedAt,
      members: terminalPayload.conference_member_count,
    }),
  );

  NatsController.publishCallcenterEvents({
    type: "call-end",
    ...terminalPayload,
  });
  NatsController.publishCallcenterEvents({
    type: "conference-end",
    ...terminalPayload,
  });

  conferenceLiveCallMap.set(confId, {
    ...conferenceCall,
    terminalized: true,
    terminalized_at: new Date().toISOString(),
    terminalized_reason: reason,
    snapshot: terminalPayload,
  });

  return true;
};

const __getConferenceSourceTrackedCalls = (confId: string) =>
  __getConferenceTrackedALegUuids(confId)
    .map((aLegUuid) => ({
      aLegUuid,
      aLegData: aLegMap.get(aLegUuid),
    }))
    .filter((item) => item.aLegData);

const __buildConferenceVirtualCallPayload = (
  confId: string,
  startedAt: string,
  overrides: Record<string, any> = {},
) => {
  const conference = __getConferenceEntry(confId);
  const confMembers = __getConferenceMembersSnapshot(confId);
  const conferenceCall = conferenceLiveCallMap.get(confId);
  const sourceCalls = __getConferenceSourceTrackedCalls(confId);
  const primarySourceCall =
    sourceCalls.find(
      (item) =>
        item.aLegData?.direction === "inbound" ||
        item.aLegData?.call_type === "direct" ||
        item.aLegData?.did_number,
    )?.aLegData || sourceCalls[0]?.aLegData;
  const fallbackSnapshot = conferenceCall?.snapshot || {};
  const externalMember = confMembers.find(
    (member) => !__isInternalConferenceUser(__conferenceMemberNumber(member)),
  );
  const internalMembers = confMembers.filter((member) =>
    __isInternalConferenceUser(__conferenceMemberNumber(member)),
  );
  const primaryInternalMember = internalMembers[0];
  return {
    conference_id: confId,
    call_uuid: confId,
    caller_number:
      primarySourceCall?.caller_number ||
      __conferenceMemberNumber(externalMember) ||
      __conferenceMemberNumber(primaryInternalMember) ||
      fallbackSnapshot.caller_number ||
      "conference",
    called_number: confId,
    direction:
      primarySourceCall?.direction ||
      fallbackSnapshot.direction ||
      (externalMember ? "inbound" : "outbound"),
    call_type: "conference",
    domain:
      primarySourceCall?.domain ||
      fallbackSnapshot.domain ||
      externalMember?.domain ||
      primaryInternalMember?.domain ||
      "",
    company_uuid:
      primarySourceCall?.accountcode || fallbackSnapshot.company_uuid,
    forward_type: "conference",
    forward_value: confId,
    forward_name: confId,
    agent_extension:
      __conferenceMemberNumber(primaryInternalMember) ||
      primarySourceCall?.agent_extension ||
      fallbackSnapshot.agent_extension ||
      "",
    agent_name:
      __conferenceMemberLabel(primaryInternalMember) ||
      primarySourceCall?.agent_name ||
      fallbackSnapshot.agent_name ||
      "conference",
    did_number:
      primarySourceCall?.did_number || fallbackSnapshot.did_number || "",
    contact_uuid:
      primarySourceCall?.contact_uuid || fallbackSnapshot.contact_uuid || "",
    contact_name:
      primarySourceCall?.contact_name || fallbackSnapshot.contact_name || "",
    current_context: "conference",
    context_path: ["conference"],
    sip_call_ids: __buildConferenceSipCallIds(confMembers),
    conference_members: __buildConferenceMembersPayload(confId, confMembers),
    conference_member_count: confMembers.length,
    start_time: startedAt,
    answered_time: startedAt,
    ...overrides,
  };
};

const __publishConferenceMembershipUpdate = (
  confId: string,
  confMembers = __getConferenceMembersSnapshot(confId),
  overrides: Record<string, any> = {},
) => {
  const conferenceCall = conferenceLiveCallMap.get(confId);
  const startedAt = conferenceCall?.started_at || new Date().toISOString();
  const status =
    overrides.status || (confMembers.length > 0 ? "answered" : "hangup");

  NatsController.publishCallcenterEvents({
    type: "conference-update",
    ...__buildConferenceVirtualCallPayload(confId, startedAt, {
      status,
      ...overrides,
    }),
  });
};

const __shouldPublishConferenceMembershipUpdateAfterDelMember = (options: {
  confId: string;
  remainingMembers: any[];
  teardownTriggered?: boolean;
}) => {
  if (options.teardownTriggered) {
    return false;
  }

  const conferenceCall = conferenceLiveCallMap.get(options.confId);
  if (conferenceCall?.terminalized) {
    return false;
  }

  if (conferenceCall && options.remainingMembers.length <= 1) {
    return false;
  }

  return true;
};

const __publishConferenceVirtualCall = (confId: string) => {
  const confMembers = __getConferenceMembersSnapshot(confId);
  if (confMembers.length < 3) {
    return;
  }

  const existingConference = conferenceLiveCallMap.get(confId);
  if (existingConference?.terminalized) {
    console.log(
      `Conference ${confId} already terminalized; skipping virtual call publish`,
    );
    return;
  }
  const startedAt = existingConference?.started_at || new Date().toISOString();
  const createdPayload = __buildConferenceVirtualCallPayload(
    confId,
    startedAt,
    {
      status: existingConference ? "answered" : "created",
    },
  );
  const activePayload = existingConference
    ? createdPayload
    : __buildConferenceVirtualCallPayload(confId, startedAt, {
      status: "answered",
    });

  // NatsController.publishCallcenterEvents({
  //   type: existingConference ? "call-update" : "call-start",
  //   ...createdPayload,
  // });

  // if (!existingConference) {
  //   NatsController.publishCallcenterEvents({
  //     type: "call-update",
  //     ...activePayload,
  //   });
  // }

  if (!existingConference) {
    conferenceLiveCallMap.set(confId, {
      started_at: startedAt,
      closed_call_uuids: new Set<string>(),
      snapshot: activePayload,
    });
  } else {
    conferenceLiveCallMap.set(confId, {
      ...existingConference,
      snapshot: activePayload,
    });
  }
};

const __closeConferenceSourceCalls = (confId: string) => {
  const conferenceCall = conferenceLiveCallMap.get(confId);
  if (!conferenceCall) {
    return;
  }

  __getConferenceTrackedALegUuids(confId).forEach((aLegUuid) => {
    if (conferenceCall.closed_call_uuids.has(aLegUuid)) {
      return;
    }

    const trackedCall = aLegMap.get(aLegUuid);
    if (!trackedCall) {
      return;
    }

    const mergedCall = {
      ...trackedCall,
      forward_type: "conference",
      forward_value: confId,
      forward_name: confId,
      context_path: trackedCall.context_path?.includes("conference")
        ? trackedCall.context_path
        : [...(trackedCall.context_path || []), "conference"],
    };

    NatsController.publishCallcenterEvents({
      type: "call-end",
      ...__buildTrackedCallPayload(aLegUuid, mergedCall, {
        current_context: "conference",
        hangup_cause: "CONFERENCE_MERGE",
        status: "hangup",
        talk_time_sec: __getTalkTimeSecondsFromTrackedCall(mergedCall),
      }),
    });

    conferenceCall.closed_call_uuids.add(aLegUuid);
    __cleanupTrackedCall(aLegUuid);
  });
};

const __setAnsweredTime = (
  aLegUuid: string,
  answeredTime = new Date().toISOString(),
) => {
  const aLegData = aLegMap.get(aLegUuid);
  if (!aLegData) {
    return __getTimingFields();
  }

  if (aLegData.answered_time) {
    return __getTimingFields(aLegData);
  }

  const updatedData = {
    ...aLegData,
    answered_time: answeredTime,
  };

  aLegMap.set(aLegUuid, updatedData);
  return __getTimingFields(updatedData);
};

const __publishHoldState = (
  event,
  type: "call-hold" | "call-unhold",
  agentStatus: "On Hold" | "Answered",
) => {
  const aLegUuid = __resolveTrackedALegUuid(event);
  if (!aLegUuid) {
    return;
  }

  const aLegData = aLegMap.get(aLegUuid);
  const agentExtension =
    __getAgentExtensionFromEvent(event) || aLegData?.agent_extension || "";
  const agentName =
    __getAgentNameFromEvent(event) ||
    aLegData?.agent_name ||
    aLegData?.forward_name ||
    agentExtension ||
    aLegData?.agent_extension ||
    "";
  NatsController.publishCallcenterEvents({
    type,
    call_uuid: aLegUuid,
    b_leg_uuid: __resolveEventBLegUuid(event, aLegUuid, aLegData),
    caller_number: aLegData?.caller_number || "",
    called_number: aLegData?.called_number || "",
    direction: __getDirection(aLegData),
    domain: aLegData?.domain || "",
    forward_type: aLegData?.forward_type || "",
    forward_value: aLegData?.forward_value || "",
    call_type: aLegData?.call_type || "",
    did_number: aLegData?.did_number || "",
    contact_uuid: aLegData?.contact_uuid || "",
    contact_name: aLegData?.contact_name || "",
    context_path: aLegData?.context_path || [],
    current_context:
      aLegData?.context_path?.[aLegData.context_path.length - 1] || "",
    agent_extension: agentExtension,
    agent_name: agentName,
    agent_status: agentStatus,
    status: type === "call-hold" ? "on_hold" : "bridged",
    ...__getTimingFields(aLegData),
  });
};

const __shouldPublishHoldForEvent = (
  event,
  aLegData?: {
    agent_extension?: string;
    forward_value?: string;
    call_type?: string;
  },
) => {
  if (!aLegData) {
    return false;
  }

  const eventAgentExtension = __resolveHoldEventAgentExtension(event);
  const trackedAgentExtension = __pickNumericAgentExtension(aLegData.agent_extension || "", aLegData.forward_value || "",);
  if (!trackedAgentExtension) { return true; }
  if (!eventAgentExtension) { return false; }
  return eventAgentExtension === trackedAgentExtension;
};

const __syncHoldStateFromCallState = (event) => {
  const channelCallState = (
    __getEventValue(event, "Channel-Call-State") || ""
  ).toUpperCase();
  if (!["HELD", "UNHELD", "ACTIVE"].includes(channelCallState)) {
    return;
  }

  const aLegUuid = __resolveTrackedALegUuid(event);
  if (!aLegUuid) {
    return;
  }

  const aLegData = aLegMap.get(aLegUuid);
  if (!aLegData) {
    return;
  }

  if (!__shouldPublishHoldForEvent(event, aLegData)) {
    return;
  }

  const wasOnHold = Boolean(aLegData.on_hold);
  if (channelCallState === "HELD" && !wasOnHold) {
    aLegMap.set(aLegUuid, { ...aLegData, on_hold: true });
    __publishHoldState(event, "call-hold", "On Hold");
    return;
  }

  if (
    (channelCallState === "UNHELD" || channelCallState === "ACTIVE") &&
    wasOnHold
  ) {
    aLegMap.set(aLegUuid, { ...aLegData, on_hold: false });
    __publishHoldState(event, "call-unhold", "Answered");
  }
};

const __onChannelCreate = (event) => {
  const callUuid = __getEventValue(event, "Unique-ID");
  if (!callUuid) return;

  const channelName = __getEventValue(event, "Channel-Name") || "";
  const context = __getEventValue(event, "Caller-Context") || "";
  const callDialed = __getEventValue(event, "variable_call_dialed");
  const callReceived = __getEventValue(event, "variable_call_received");
  const callerIdNum =
    __getEventValue(event, "variable_effective_caller_id_number") ||
    __getEventValue(event, "Caller-Caller-Id-Number") ||
    "";
  const rawDestNum = __getEventValue(event, "Caller-Destination-Number") || "";
  const dialPrefix = __getEventValue(event, "variable_dial_prefix") || "";
  const destNum = __trimDialPrefix(rawDestNum, dialPrefix);
  const direction = __getEventValue(event, "Call-Direction") || "";
  const otherLegUuidRaw = __getEventValue(event, "Other-Leg-Unique-ID") || "";

  console.log(
    `CHANNEL_CREATE uuid=${callUuid} dir=${direction} call_dialed=${callDialed} call_received=${callReceived} from=${callerIdNum} to=${destNum} channel=${channelName} context=${context} other_leg=${otherLegUuidRaw}`,
  );

  // --- A-LEG: first inbound leg arriving from PSTN/SIP, no custom vars yet ---
  if (channelName.startsWith("sofia/inbound/") && context === "public") {
    const startTime = new Date().toISOString();
    const resolvedDomain = __resolveEventDomain(event, "");
    const xCid = __getXCid(event);
    const sipCallId = __sipCallId(
      __getEventValue(event, "variable_sip_h_X-cid") ||
      __getEventValue(event, "variable_sip_call_id") ||
      __getEventValue(event, "sip_call_id"),
    );
    // Caller-Caller-Id-Number can be empty on SIP trunks — fall back to Channel-Name
    // Channel-Name format: sofia/inbound/+13037821151@host:port
    const callerFromChannel = channelName.split("/")[2]?.split("@")[0] || "";
    const effectiveCallerNumber = callerIdNum || callerFromChannel;

    // Add A-leg to map so it can be found by CHANNEL_CALLSTATE and B-legs via x-cid lookup
    aLegMap.set(callUuid, {
      caller_number: effectiveCallerNumber,
      called_number: destNum,
      xCid,
      sipCallId,
      domain: resolvedDomain,
      accountcode: __resolveEventCompanyUuid(event),
      start_time: startTime,
      answered_time: "",
      context_path: ["public"],
      direction: "inbound",
      call_type: "direct",
      deferred_public_start: true,
    });
    return;
  }

  // Internal extension-to-extension calls arrive as an inbound internal A-leg.
  const sourceExtension =
    __extractExtension(channelName) ||
    __getName(__getEventValue(event, "Caller-Username")) ||
    callerIdNum;
  const resolvedDomain = __resolveEventDomain(event, "");
  const isInternalExtensionCreate =
    direction === "inbound" &&
    channelName.startsWith("sofia/internal/") &&
    context === "internal" &&
    !callDialed &&
    !callReceived &&
    Boolean(sourceExtension) &&
    Boolean(destNum) &&
    /^[0-9]{2,6}$/.test(sourceExtension) &&
    /^[0-9]{2,6}$/.test(destNum);

  if (isInternalExtensionCreate) {
    const startTime = new Date().toISOString();
    const agentExtension = __getAgentExtensionFromEvent(event);
    const rawAgentName = __getAgentNameFromEvent(event);
    const callerDisplayName = __decodeMaybeUriComponent(
      __getEventValue(event, "variable_effective_caller_id_name") ||
      __getEventValue(event, "Caller-Caller-Id-Name") ||
      __getEventValue(event, "variable_caller_id_name") ||
      __getEventValue(event, "variable_origination_caller_id_name") ||
      "",
    );
    const normalizedRawAgentName = (rawAgentName || "").trim();
    const normalizedCallerDisplayName = (callerDisplayName || "").trim();
    const rawAgentNameIsNumeric = /^[0-9]{2,6}$/.test(normalizedRawAgentName);
    const callerDisplayNameIsNumeric = /^[0-9]{2,6}$/.test(normalizedCallerDisplayName);
    const agentName =
      (normalizedRawAgentName && !rawAgentNameIsNumeric ? normalizedRawAgentName : "") ||
      (normalizedCallerDisplayName && !callerDisplayNameIsNumeric ? normalizedCallerDisplayName : "") ||
      "";
    const xCid = __getXCid(event);
    const sipCallId = __sipCallId(
      __getEventValue(event, "variable_sip_h_X-cid") ||
      __getEventValue(event, "variable_sip_call_id") ||
      __getEventValue(event, "sip_call_id"),
    );

    aLegMap.set(callUuid, {
      caller_number: sourceExtension,
      called_number: destNum,
      xCid,
      sipCallId,
      start_time: startTime,
      answered_time: "",
      context_path: [context],
      call_type: "extension",
      direction: "local",
      domain: resolvedDomain,
      accountcode: __resolveEventCompanyUuid(event),
      forward_type: "EXTENSION",
      forward_value: destNum,
      forward_name: destNum,
      agent_extension: agentExtension,
      agent_name: agentName,
      is_internal_extension: true,
    });

    NatsController.publishCallcenterEvents({
      type: "call-start",
      call_uuid: callUuid,
      caller_number: sourceExtension,
      called_number: destNum,
      direction: "local",
      status: "connecting",
      call_type: "extension",
      domain: resolvedDomain,
      accountcode: __resolveEventCompanyUuid(event),
      fsServer: event.fsServer || fsServer,
      forward_type: "EXTENSION",
      forward_value: destNum,
      agent_extension: agentExtension,
      agent_name: agentName,
      start_time: startTime,
      answered_time: "",
    });
    return;
  }

  // --- OUTBOUND: user-placed call (call_dialed=Y) ---
  // OR inbound B-leg enrichment (call_received=Y with matching A-leg via x-cid)
  if (callDialed === "Y" || callReceived === "Y") {
    const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
    const domain = __getEventValue(event, "variable_sip_h_X-Domain") || "";
    let forwardType = __getEventValue(event, "variable_sip_h_X-ForwardType")
      || __getEventValue(event, "variable_sip_h_x-forwardtype")
      || __getEventValue(event, "variable_forward_type") || "";
    let forwardValue = __getEventValue(event, "variable_sip_h_X-ForwardValue")
      || __getEventValue(event, "variable_sip_h_x-forwardvalue")
      || __getEventValue(event, "variable_forward_value") || "";
    const didNumber = __getDidNumberFromEvent(event);
    const contactUuid = __getContactUuidFromEvent(event);
    const contactName = __getContactNameFromEvent(event);
    const campaignUuid = __getCampaignUuidFromEvent(event);
    const campaignType = __getCampaignTypeFromEvent(event);
    const campaignName = __getCampaignNameFromEvent(event);
    const campaignNumberUuid = __getCampaignNumberUuidFromEvent(event);
    const otherLegChannelName =
      __getEventValue(event, "Other-Leg-Channel-Name") || "";
    const sourceExtension =
      __extractExtension(otherLegChannelName) ||
      __extractExtension(channelName) ||
      __getName(__getEventValue(event, "Caller-Username")) ||
      "";
    let forwardName = __getForwardName(event);

    if (campaignUuid) {
      forwardType = "CAMPAIGN";
      forwardValue = forwardValue || campaignUuid;
    }

    ({ forwardType, forwardValue } = __preserveTrackedCampaignRouting(
      forwardType,
      forwardValue,
    ));

    if (callDialed === "Y") {
      if (!forwardValue) {
        forwardValue = sourceExtension;
      }
      if (!forwardName) {
        forwardName = forwardValue || sourceExtension;
      }
    }

    const agentExtension = __getAgentExtensionFromEvent(event);
    const agentName = __getAgentNameFromEvent(event);

    let callType = "direct";
    if (callDialed === "Y") {
      callType = "outbound";
    } else if (forwardType) {
      const ft = forwardType.toUpperCase();
      if (ft === "QUEUE") callType = "queue";
      else if (ft === "CAMPAIGN") callType = "campaign";
      else callType = forwardType.toLowerCase();
    }
    if (callType === "direct") {
      __logAgentNameResolution(
        event,
        agentName,
        agentExtension,
        {
          call_uuid: callUuid,
          forward_name: forwardName,
          forward_type: forwardType,
          source_extension: sourceExtension,
        },
      );
    }

    // B-LEG: enrichment for an existing A-leg inbound call — keyed by X-cid = A-leg UUID
    if (callReceived === "Y" && xCid && aLegMap.has(xCid)) {
      bLegToALegMap.set(callUuid, xCid);
      let aLegData = aLegMap.get(xCid);

      // Update context path if entering new context
      const contextPath = aLegData?.context_path || [];
      if (!contextPath.includes(context)) {
        contextPath.push(context);
        // Save updated context path back to aLegMap
        aLegData = { ...aLegData, context_path: contextPath };
        aLegMap.set(xCid, aLegData);
      }

      const hasQueuedRouting = __hasQueuedRouting(
        aLegData,
        contextPath,
        forwardType,
      );
      if (hasQueuedRouting || context === "queue") {
        const queueAgentIdentity = __resolveQueueAgentIdentity(event, channelName);
        if (queueAgentIdentity.agentExtension || queueAgentIdentity.agentName) {
          queueAgentByBLegMap.set(callUuid, {
            agent_extension: queueAgentIdentity.agentExtension,
            agent_name: queueAgentIdentity.agentName,
          });
        }
      }
      if (context === "public" || hasQueuedRouting) {
        console.log(
          `CHANNEL_CREATE skip generic ringing a_leg=${xCid} b_leg=${callUuid} context=${context} queued=${hasQueuedRouting}`,
        );
        return;
      }

      // Extract agent information
      const agentExtension = __getAgentExtensionFromEvent(event);
      const agentName = __getAgentNameFromEvent(event);
      __logAgentNameResolution(
        event,
        agentName,
        agentExtension,
        {
          call_uuid: xCid,
          b_leg_uuid: callUuid,
          context,
          domain,
          forward_type: forwardType,
          forward_value: forwardValue,
        },
      );

      NatsController.publishCallcenterEvents({
        type: "call-ringing",
        call_uuid: xCid,
        b_leg_uuid: callUuid,
        caller_number: aLegData?.caller_number || "",
        direction: __getDirection(aLegData, "inbound"),
        status: "ringing",
        domain,
        forward_type: forwardType,
        forward_value: forwardValue,
        call_type: callType,
        did_number: didNumber,
        campaign_type: campaignType,
        campaign_name: campaignName,
        campaign_uuid: campaignUuid,
        campaign_number_uuid: campaignNumberUuid,
        contact_uuid: contactUuid,
        contact_name: contactName,
        context_path: contextPath,
        current_context: context,
        agent_extension: agentExtension,
        agent_name: agentName,
        ...__getTimingFields(aLegData),
      });
      return;
    }

    // IVR/TRANSFER: channel with x-cid pointing to A-leg but no call_received tag
    // This handles transfers, IVR menus, and intermediate routing legs
    if (xCid && aLegMap.has(xCid) && !callReceived) {
      bLegToALegMap.set(callUuid, xCid);
      let aLegData = aLegMap.get(xCid);

      const ivrDomain =
        __getEventValue(event, "variable_sip_h_X-Domain") ||
        __getEventValue(event, "variable_sip_h_x-domain") ||
        "";
      const ivrForwardType =
        __getEventValue(event, "variable_sip_h_X-ForwardType") ||
        __getEventValue(event, "variable_sip_h_x-forwardtype") ||
        __getEventValue(event, "variable_forward_type") ||
        "";
      const ivrForwardValue =
        __getEventValue(event, "variable_sip_h_X-ForwardValue") ||
        __getEventValue(event, "variable_sip_h_x-forwardvalue") ||
        __getEventValue(event, "variable_forward_value") ||
        "";

      console.log(
        `CHANNEL_CREATE IVR/TRANSFER uuid=${callUuid} a_leg=${xCid} channel=${channelName} context=${context} forward_type=${ivrForwardType}`,
      );

      // Update context path if entering new context
      const ivrContextPath = aLegData?.context_path || [];
      if (!ivrContextPath.includes(context)) {
        ivrContextPath.push(context);
        // Save updated context path back to aLegMap
        aLegData = { ...aLegData, context_path: ivrContextPath };
        aLegMap.set(xCid, aLegData);
      }

      const hasQueuedRouting = __hasQueuedRouting(
        aLegData,
        ivrContextPath,
        ivrForwardType,
      );
      if (context === "public" || hasQueuedRouting) {
        console.log(
          `CHANNEL_CREATE skip ivr/transfer ringing a_leg=${xCid} b_leg=${callUuid} context=${context} queued=${hasQueuedRouting}`,
        );
        return;
      }

      const isAICallRoute = __isAICallRoute(context, ivrForwardType, aLegData);
      const isAIActiveContext = isAICallRoute && __isAIActiveContext(context);
      const transferForwardName =
        __getForwardName(event) || aLegData?.forward_name || "";
      const agentExtension = isAIActiveContext
        ? __getAIAgentExtensionFromEvent(event, aLegData, ivrForwardValue || __extractExtension(channelName))
        : __getAgentExtensionFromEvent(event);
      const agentName = isAIActiveContext
        ? __getAIAgentNameFromEvent(event, aLegData, transferForwardName || agentExtension)
        : (__getAgentNameFromEvent(event) || transferForwardName || agentExtension);
      const eventType = isAICallRoute && context === "ai-conference" ? "call-answered" : "call-ringing";
      const eventStatus = eventType === "call-answered" ? "answered" : "ringing";
      const aiAgentStatus = isAICallRoute ? __resolveAIAgentStatus(context, aLegData) : "";
      const visibleAgentExtension = isAIActiveContext ? "" : agentExtension;
      const visibleAgentName = isAIActiveContext ? "" : agentName;
      if (
        aLegData &&
        (agentExtension !== aLegData.agent_extension ||
          agentName !== aLegData.agent_name)
      ) {
        aLegData = {
          ...aLegData,
          agent_extension: agentExtension,
          agent_name: agentName,
        };
        aLegMap.set(xCid, aLegData);
      }
      const timingFields =
        eventType === "call-answered"
          ? __setAnsweredTime(xCid)
          : __getTimingFields(aLegData);
      __logAgentNameResolution(
        event,
        agentName,
        agentExtension,
        {
          call_uuid: xCid,
          b_leg_uuid: callUuid,
          context,
          domain: ivrDomain,
          forward_type: ivrForwardType,
          forward_value: ivrForwardValue,
        },
      );

      NatsController.publishCallcenterEvents({
        type: eventType,
        call_uuid: xCid,
        b_leg_uuid: callUuid,
        caller_number: aLegData?.caller_number || "",
        direction: __getDirection(aLegData),
        status: eventStatus,
        domain: ivrDomain,
        forward_type: ivrForwardType,
        forward_value: ivrForwardValue,
        forward_name: transferForwardName || aLegData?.forward_name || "",
        call_type: aLegData?.call_type || context || "transfer",
        campaign_type: aLegData?.campaign_type || "",
        campaign_name: aLegData?.campaign_name || "",
        campaign_uuid: aLegData?.campaign_uuid || "",
        campaign_number_uuid: aLegData?.campaign_number_uuid || "",
        context_path: ivrContextPath,
        current_context: context,
        agent_extension: visibleAgentExtension,
        agent_name: visibleAgentName,
        ai_agent_status: aiAgentStatus || undefined,
        ...timingFields,
      });
      return;
    }

    // OUTBOUND: no prior A-leg, publish call-start directly
    if (callDialed === "Y") {
      const startTime = new Date().toISOString();
      const outboundCallerNumber = didNumber || callerIdNum;
      const xCid = __getXCid(event);
      const sipCallId = __sipCallId(
        __getEventValue(event, "variable_sip_h_X-cid") ||
        __getEventValue(event, "variable_sip_call_id") ||
        __getEventValue(event, "sip_call_id"),
      );
      console.log(
        `CHANNEL_CREATE OUTBOUND [${callUuid}] from=${callerIdNum} to=${destNum} call_type=${callType} call_dialed=${callDialed}`,
      );

      aLegMap.set(callUuid, {
        caller_number: outboundCallerNumber,
        called_number: destNum,
        xCid,
        sipCallId,
        start_time: startTime,
        answered_time: "",
        other_leg_uuid: otherLegUuidRaw || "",
        context_path: [],
        call_type: callType,
        direction: "outbound",
        domain,
        accountcode: __resolveEventCompanyUuid(event),
        did_number: didNumber,
        forward_type: forwardType,
        forward_value: forwardValue,
        forward_name: forwardName,
        campaign_type: campaignType,
        campaign_name: campaignName,
        campaign_uuid: campaignUuid,
        campaign_number_uuid: campaignNumberUuid,
        agent_extension: agentExtension,
        agent_name: agentName,
        contact_uuid: contactUuid,
        contact_name: contactName,
      });
      if (otherLegUuidRaw) {
        bLegToALegMap.set(otherLegUuidRaw, callUuid);
      }

      const callStartEvent = {
        type: "call-start",
        call_uuid: callUuid,
        sip_call_id: sipCallId || xCid || "",
        caller_number: outboundCallerNumber,
        called_number: destNum,
        direction: "outbound",
        status: "connecting",
        call_type: callType,
        forward_type: forwardType,
        forward_value: forwardValue,
        campaign_type: campaignType,
        campaign_name: campaignName,
        campaign_uuid: campaignUuid,
        campaign_number_uuid: campaignNumberUuid,
        did_number: didNumber,
        contact_uuid: contactUuid,
        contact_name: contactName,
        domain,
        accountcode: __resolveEventCompanyUuid(event),
        fsServer: event.fsServer || fsServer,
        agent_extension: agentExtension,
        agent_name: agentName,
        start_time: startTime,
        answered_time: "",
      };

      console.log(
        `[OUTBOUND CALL-START] Publishing event: uuid=${callUuid} direction=outbound call_type=${callType}`,
      );
      console.log(
        `[OUTBOUND CALL-START] Event payload:`,
        JSON.stringify(callStartEvent, null, 2),
      );

      NatsController.publishCallcenterEvents(callStartEvent);

      console.log(`[OUTBOUND CALL-START] Event published to NATS: ${callUuid}`);
      return;
    }
  }

  // --- Everything else: agent legs, loopback, internal ---
  console.log(
    `CHANNEL_CREATE skip uuid=${callUuid} channel=${channelName} context=${context} call_dialed=${callDialed} call_received=${callReceived} other_leg=${otherLegUuidRaw}`,
  );
};

const __onChannelBridge = (event) => {
  const eventInfo = __getEventInfo(event);
  const otherLegChannelName =
    __getEventValue(event, "Other-Leg-Channel-Name") || "";
  const campaignUuid =
    __getCampaignUuidFromEvent(event) ||
    "";
  const domain = __getEventValue(event, "variable_sip_h_X-Domain") || __getEventValue(event, "variable_sip_h_x-domain") || "";
  let forwardType = __getEventValue(event, "variable_sip_h_X-ForwardType") || __getEventValue(event, "variable_sip_h_x-forwardtype") || __getEventValue(event, "variable_forward_type") || "";
  let forwardValue = __getEventValue(event, "variable_sip_h_X-ForwardValue") || __getEventValue(event, "variable_sip_h_x-forwardvalue") || __getEventValue(event, "variable_forward_value") || "";
  ({ forwardType, forwardValue } = __preserveTrackedCampaignRouting(forwardType, forwardValue, "", "", campaignUuid,));
  const didNumber = __getDidNumberFromEvent(event) || "";
  const contactUuid = __getContactUuidFromEvent(event) || "";
  const contactName = __getContactNameFromEvent(event) || "";
  // Check if this is a queue call bridge by looking for cc_queue_call variable
  const isQueueCall =
    __getEventValue(event, "variable_cc_queue_call") === "true";
  if (isQueueCall) {
    let agentName = __getAgentNameFromEvent(event);
    let agentExtension = __getAgentExtensionFromEvent(event);

    const memberUuid = __getEventValue(event, "variable_uuid"); // Caller UUID
    const queueId = __getEventValue(event, "variable_cc_queue_id");
    const queueName = __getEventValue(event, "variable_cc_queue_name") || "";
    const eventUuid = __getEventValue(event, "Unique-ID") || "";
    const bridgeUuid = __getEventValue(event, "Other-Leg-Unique-ID") || (eventUuid && eventUuid !== memberUuid ? eventUuid : "") || "";
    const otherLegChannelName = __getEventValue(event, "Other-Leg-Channel-Name") || "";

    const cachedQueueAgent = bridgeUuid ? queueAgentByBLegMap.get(bridgeUuid) : undefined;
    if ((!agentName || !agentExtension) && cachedQueueAgent) {
      agentName = agentName || cachedQueueAgent.agent_name || "";
      agentExtension = agentExtension || cachedQueueAgent.agent_extension || "";
    }

    // Create unique key for this bridge
    const bridgeKey = `${memberUuid}-${agentName}`;
    const now = Date.now();

    // Check if we've processed this bridge recently (within 5 seconds)
    const lastProcessed = processedQueueBridges.get(bridgeKey);
    if (lastProcessed && now - lastProcessed < 5000) {
      // Duplicate bridge event - skip
    } else {
      console.log("QUEUE CALL BRIDGE DETECTED - Agent:", agentName, "Member:", memberUuid, "Queue:", queueId,);

      // Extract additional call details for NATS event
      let callerNumber = __getEventValue(event, "Caller-Caller-Id-Number") || __getEventValue(event, "Caller-Id-Number") || "";
      const channelUuid = __getEventValue(event, "Unique-ID") || "";

      // Look up A-leg data using memberUuid - it's the A-leg UUID
      let contextPath: string[] = [];
      let currentContext = "";
      const aLegData = aLegMap.get(memberUuid);
      if (aLegData) {
        contextPath = aLegData.context_path || [];
        if (contextPath.length > 0) {
          currentContext = contextPath[contextPath.length - 1];
        }
        // Get caller_number from A-leg if not already available
        if (!callerNumber && aLegData.caller_number) {
          callerNumber = aLegData.caller_number;
        }
      }

      let updatedALegData = aLegData;
      const answeredTime = updatedALegData?.answered_time || new Date().toISOString();
      if (memberUuid) {
        updatedALegData = {
          ...(updatedALegData || {}),
          caller_number: callerNumber || updatedALegData?.caller_number || "",
          called_number: updatedALegData?.called_number || "",
          start_time: updatedALegData?.start_time || new Date().toISOString(),
          call_type: "queue",
          direction: updatedALegData?.direction || "inbound",
          domain: domain || updatedALegData?.domain || "",
          forward_type: updatedALegData?.forward_type || "QUEUE",
          forward_value: updatedALegData?.forward_value || queueId || "",
          forward_name: updatedALegData?.forward_name || queueName || "",
          contact_uuid: contactUuid,
          contact_name: contactName,
          agent_extension: agentExtension || updatedALegData?.agent_extension || "",
          agent_name: agentName || updatedALegData?.agent_name || "",
          other_leg_uuid: bridgeUuid || updatedALegData?.other_leg_uuid || "",
          answered_time: answeredTime,
          context_path:
            contextPath.length > 0
              ? contextPath
              : updatedALegData?.context_path || [],
          did_number: didNumber || updatedALegData?.did_number || "",
        };
        aLegMap.set(memberUuid, updatedALegData);
        if (bridgeUuid) {
          bLegToALegMap.set(bridgeUuid, memberUuid);
        }
      }

      updatedALegData = __releaseDeferredPublicStart(
        memberUuid,
        updatedALegData,
        "queue-bridge",
      );
      if (updatedALegData) {
        contextPath = updatedALegData.context_path || contextPath;
        currentContext =
          contextPath.length > 0
            ? contextPath[contextPath.length - 1]
            : currentContext;
      }

      // Update agent status when bridge succeeds
      // if (agentName && memberUuid) {
      //   CallCenterController.updateAgentStatusToOnCall(
      //     agentName,
      //     memberUuid,
      //     queueId,
      //   );
      // }

      // Publish queue call bridge event to NATS
      NatsController.publishCallcenterEvents({
        type: "queue-call-bridge",
        call_uuid: memberUuid,
        b_leg_uuid: bridgeUuid,
        agent_name: agentName,
        agent_extension: agentExtension,
        queue: queueId,
        queue_uuid: queueId,
        direction: updatedALegData?.direction || "inbound",
        forward_type: updatedALegData?.forward_type || "QUEUE",
        forward_value: updatedALegData?.forward_value || queueId || "",
        forward_name: updatedALegData?.forward_name || queueName || "",
        did_number: didNumber || updatedALegData?.did_number || "",
        contact_uuid: contactUuid,
        contact_name: contactName,
        caller_number: callerNumber,
        channel_uuid: channelUuid,
        other_leg_channel: otherLegChannelName,
        domain: domain,
        context_path: contextPath,
        current_context: currentContext,
        sip_call_id: eventInfo.sipCallId || updatedALegData?.sipCallId || "",
        status: "answered",
        timestamp: new Date().toISOString(),
        ...__getTimingFields(updatedALegData),
      });

      // Mark this bridge as processed
      processedQueueBridges.set(bridgeKey, now);

      // Clean up old entries (keep map from growing indefinitely)
      if (processedQueueBridges.size > 100) {
        const oldestKey = processedQueueBridges.keys().next().value;
        processedQueueBridges.delete(oldestKey);
      }
    }
  } else {
    // Non-queue bridge: check if this bridges a channel we are tracking via x-cid
    const bridgeUuid = __getEventValue(event, "Unique-ID");
    const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
    const otherLegUuid = __getEventValue(event, "Other-Leg-Unique-ID") || "";
    console.log(
      `CHANNEL_BRIDGE non-queue check uuid=${bridgeUuid} x_cid=${xCid} aLegMap_has=${aLegMap.has(xCid)} aLegMap_size=${aLegMap.size}`,
    );
    let aLegUuid = bridgeUuid && aLegMap.has(bridgeUuid) ? bridgeUuid : null;
    if (!aLegUuid && xCid && aLegMap.has(xCid)) {
      aLegUuid = xCid;
    }
    if (!aLegUuid && bridgeUuid && bLegToALegMap.has(bridgeUuid)) {
      aLegUuid = bLegToALegMap.get(bridgeUuid) || null;
    }
    if (!aLegUuid && otherLegUuid && aLegMap.has(otherLegUuid)) {
      aLegUuid = otherLegUuid;
    }

    if (aLegUuid) {
      bLegToALegMap.set(bridgeUuid, aLegUuid);
      let aLegData = aLegMap.get(aLegUuid);
      if (
        aLegData &&
        bridgeUuid &&
        bridgeUuid !== aLegUuid &&
        aLegData.other_leg_uuid !== bridgeUuid
      ) {
        aLegData = { ...aLegData, other_leg_uuid: bridgeUuid };
        aLegMap.set(aLegUuid, aLegData);
      }
      const currentContext = aLegData?.context_path?.[aLegData.context_path.length - 1] || "";
      const isAICallRoute = __isAICallRoute(currentContext, forwardType, aLegData);
      const isAIActiveContext = isAICallRoute && __isAIActiveContext(currentContext);
      const agentExtension = isAIActiveContext
        ? __getAIAgentExtensionFromEvent(event, aLegData, __extractExtension(otherLegChannelName))
        : (__getAgentExtensionFromEvent(event) || __extractExtension(otherLegChannelName));
      const agentName = isAIActiveContext
        ? __getAIAgentNameFromEvent(event, aLegData, agentExtension)
        : (__getAgentNameFromEvent(event) || __getForwardName(event) || agentExtension);
      const timingFields = __setAnsweredTime(aLegUuid);
      const resolvedBLegUuid = __resolveEventBLegUuid(
        event,
        aLegUuid,
        aLegData,
      );
      if (aLegData) {
        aLegData = {
          ...aLegData,
          xCid: xCid || aLegData.xCid || "",
          sipCallId: eventInfo.sipCallId || aLegData.sipCallId || "",
        };
        aLegMap.set(aLegUuid, aLegData);
      }
      aLegData = __releaseDeferredPublicStart(
        aLegUuid,
        aLegData,
        "nonqueue-bridge",
      );
      const aiAgentStatus = isAICallRoute
        ? __resolveAIAgentStatus(currentContext, aLegData)
        : undefined;
      if ((aLegData?.call_type || "direct") === "direct") {
        __logAgentNameResolution(
          event,
          agentName,
          agentExtension,
          {
            a_leg_uuid: aLegUuid,
            b_leg_uuid: resolvedBLegUuid,
            tracked_agent_name: aLegData?.agent_name || "",
            tracked_forward_name: aLegData?.forward_name || "",
            tracked_caller_number: aLegData?.caller_number || "",
          },
        );
      }

      console.log(
        `CHANNEL_BRIDGE non-queue a_leg=${aLegUuid} b_leg=${resolvedBLegUuid} event_uuid=${bridgeUuid} other_leg_uuid=${otherLegUuid} other_leg_channel=${otherLegChannelName} domain=${domain}`,
      );

      const skipBridgePublish = aLegData?.call_type === "outbound";

      if (skipBridgePublish) {
        console.log(
          `CHANNEL_BRIDGE outbound early-media skip a_leg=${aLegUuid} b_leg=${resolvedBLegUuid}`,
        );
      } else {
        if (aLegData?.is_internal_extension) {
          NatsController.publishCallcenterEvents({
            type: "call-answered",
            call_uuid: aLegUuid,
            b_leg_uuid: resolvedBLegUuid,
            caller_number: aLegData?.caller_number || "",
            called_number: aLegData?.called_number || "",
            direction: __getDirection(aLegData),
            call_type: aLegData?.call_type || "extension",
            domain,
            accountcode: aLegData?.accountcode || "",
            fsServer: event.fsServer || fsServer,
            forward_type: forwardType,
            forward_value: forwardValue,
            forward_name:
              aLegData?.forward_name || __getForwardName(event) || "",
            did_number: didNumber,
            contact_uuid: contactUuid,
            contact_name: contactName,
            context_path: aLegData?.context_path || [],
            current_context: currentContext,
            agent_extension: agentExtension,
            agent_name: agentName,
            agent_status: "Connected",
            ai_agent_status: aiAgentStatus,
            status: "answered",
            ...timingFields,
          });
        }

        NatsController.publishCallcenterEvents({
          type: "call-bridge",
          call_uuid: aLegUuid,
          b_leg_uuid: resolvedBLegUuid,
          sip_call_id: eventInfo.sipCallId,
          caller_number: aLegData?.caller_number || "",
          called_number: aLegData?.called_number || "",
          direction: __getDirection(aLegData),
          answered_by: agentExtension,
          call_type: aLegData?.call_type || "direct", // Include call_type to distinguish queue vs direct calls
          domain,
          accountcode: aLegData?.accountcode || "",
          fsServer: event.fsServer || fsServer,
          forward_type: forwardType,
          forward_value: forwardValue,
          forward_name: aLegData?.forward_name || __getForwardName(event) || "",
          did_number: didNumber,
          contact_uuid: contactUuid,
          contact_name: contactName,
          context_path: aLegData?.context_path || [],
          current_context: currentContext,
          agent_extension: agentExtension,
          agent_name: agentName,
          agent_status: "Connected",
          ai_agent_status: aiAgentStatus,
          status: "answered",
          ...timingFields,
        });
      }
    }
  }
  const trackedALegUuid =
    __resolveTrackedALegUuid(event) ||
    eventInfo.callerUniqueId ||
    eventInfo.calledUniqueId;
  const trackedALegData = trackedALegUuid
    ? aLegMap.get(trackedALegUuid)
    : undefined;
  const trackedTiming = trackedALegUuid
    ? __getTimingFields(trackedALegData)
    : __getTimingFields();
  const storedTiming = resolveCallTiming({
    sipCallId: eventInfo.sipCallId,
    callerUniqueId: eventInfo.callerUniqueId,
    calledUniqueId: eventInfo.calledUniqueId,
  });
  const eventOtherLegChannel =
    __getEventValue(event, "Other-Leg-Channel-Name") || "";
  const fallbackAgentExtension =
    __getAgentExtensionFromEvent(event) ||
    trackedALegData?.agent_extension ||
    eventInfo.callerUser ||
    __extractExtension(eventOtherLegChannel) ||
    eventInfo.calledUser ||
    "";
  const eventAgentNameRaw = (__getAgentNameFromEvent(event) || "").trim();
  const eventAgentName = /^[0-9]{2,6}$/.test(eventAgentNameRaw)
    ? ""
    : eventAgentNameRaw;
  const callerDisplayName = __decodeMaybeUriComponent(
    __getEventValue(event, "variable_effective_caller_id_name") ||
    __getEventValue(event, "Caller-Caller-Id-Name") ||
    __getEventValue(event, "variable_caller_id_name") ||
    __getEventValue(event, "variable_origination_caller_id_name") ||
    __getEventValue(event, "Caller-Orig-Caller-ID-Name") ||
    "",
  );
  const normalizedCallerDisplayName = (callerDisplayName || "").trim();
  const safeCallerDisplayName = /^[0-9]{2,6}$/.test(normalizedCallerDisplayName)
    ? ""
    : normalizedCallerDisplayName;
  const fallbackAgentName =
    eventAgentName ||
    safeCallerDisplayName ||
    __getForwardName(event) ||
    trackedALegData?.forward_name ||
    fallbackAgentExtension;
  const trackedAgentName = (trackedALegData?.agent_name || "").trim();
  const useTrackedAgentName =
    !!trackedAgentName && !/^[0-9]{2,6}$/.test(trackedAgentName);
  const resolvedAgentName = useTrackedAgentName
    ? trackedAgentName
    : fallbackAgentName;
  const explicitContactName = (__getContactNameFromEvent(event) || "").trim();
  const trackedContactName = (trackedALegData?.contact_name || "").trim();
  const safeTrackedContactName =
    trackedContactName && trackedContactName !== resolvedAgentName
      ? trackedContactName
      : "";
  const fallbackContactName =
    explicitContactName ||
    safeTrackedContactName ||
    "Unknown Contact";

  const addCallsPayload = {
    ...eventInfo,
    company_uuid: eventInfo.company_uuid || (trackedALegData as any)?.company_uuid || "",
    accountcode: eventInfo.accountcode || (trackedALegData as any)?.accountcode || "",
    contact_uuid:
      __getContactUuidFromEvent(event) || trackedALegData?.contact_uuid || "",
    contact_name: fallbackContactName,
    agent_extension: trackedALegData?.agent_extension || fallbackAgentExtension,
    agent_name: resolvedAgentName,
    start_time: trackedTiming.start_time || storedTiming.start_time,
    answered_time: trackedTiming.answered_time || storedTiming.answered_time,
  };
  console.log(
    "CallController ~ __onChannelBridge ~ addCallsPayload:",
    addCallsPayload,
  );

  dispatch(addCalls(addCallsPayload));
  __cacheBridgeCallForNameResolution(addCallsPayload);
  __refreshConferenceMemberNameByUniqueId(eventInfo.callerUniqueId, {
    domain: eventInfo.domain,
  });
  __refreshConferenceMemberNameByUniqueId(eventInfo.calledUniqueId, {
    domain: eventInfo.domain,
  });
};

const __onChannelUnBridge = (event) => {
  // console.dir(event, { maxArrayLength: null });
  const eventInfo = __getEventInfo(event);
  // console.log("__onChannelUnBridge ~ eventInfo:", eventInfo);
  const rowToRemove = ((store.getState() as any).bridgeCalls || []).find(
    (call) => call?.callerUniqueId === eventInfo.callerUniqueId,
  );
  __cacheBridgeCallForNameResolution(rowToRemove);
  dispatch(removeCalls(eventInfo));
};

const __onChannelOriginate = (event) => {
  const eventInfo = __getEventInfo(event);
  // console.log("__onChannelOriginate ~ eventInfo:", eventInfo);
};

const __onChannelHangup = async (event) => {
  // Campaign leads: tell the campaign service how this call ended (no-answer,
  // busy, answered...) so attempts, retries and counters move. Fire and
  // forget; it never delays or fails the rest of the hangup handling.
  void CampaignOutcomeController.reportHangup(event);
  __rememberAmdVerdict(event);
  __publishCampaignLegEnd(event);
  const eventInfo = __getEventInfo(event);

  // Check if this was a queue call - reset agent status to Available
  const isQueueCall =
    __getEventValue(event, "variable_cc_queue_call") === "true";
  if (isQueueCall) {
    const agentName = __getAgentNameFromEvent(event);

    const memberUuid =
      __getEventValue(event, "variable_uuid") ||
      eventInfo.callerUniqueId ||
      __getEventValue(event, "Unique-ID");
    const queueId = __getEventValue(event, "variable_cc_queue_id");

    // Get talk time from variable_talk_time (in seconds)
    const talkTimeStr = __getEventValue(event, "variable_talk_time");
    const talkTimeSeconds = talkTimeStr ? parseInt(talkTimeStr, 10) : 0;

    console.log("QUEUE CALL HANGUP DETECTED - Agent:", agentName, "Member:", memberUuid, "Queue:", queueId, "Talk Time:", talkTimeSeconds, "seconds",);

    const hangupCause =
      __getEventValue(event, "variable_hangup_cause") ||
      __getEventValue(event, "Hangup-Cause") ||
      "NORMAL_CLEARING";
    if (memberUuid) {
      const fallbackKey = `${memberUuid}:${hangupCause}`;
      const now = Date.now();
      const lastPublished = queueHangupFallbackMap.get(fallbackKey) || 0;
      const trackedALegUuid =
        (aLegMap.has(memberUuid) ? memberUuid : null) ||
        bLegToALegMap.get(memberUuid) ||
        null;
      const trackedCall = trackedALegUuid
        ? aLegMap.get(trackedALegUuid)
        : undefined;
      if (now - lastPublished > queueHangupFallbackWindowMs) {
        queueHangupFallbackMap.set(fallbackKey, now);
        console.log(`QUEUE CALL HANGUP FALLBACK publishing call-end member=${memberUuid} tracked=${trackedALegUuid || ""} cause=${hangupCause} queue=${queueId || ""}`,);
        NatsController.publishCallcenterEvents({
          type: "call-end",
          ...__buildTrackedCallPayload(trackedALegUuid || memberUuid, trackedCall, {
            queue: queueId,
            queue_uuid: queueId,
            call_type: trackedCall?.call_type || "queue",
            forward_type: trackedCall?.forward_type || "QUEUE",
            forward_value: trackedCall?.forward_value || queueId || "",
            current_context:
              trackedCall?.context_path?.[trackedCall.context_path.length - 1]
              || "queue",
            status: "hangup",
            hangup_cause: hangupCause,
            talk_time_sec: talkTimeSeconds,
            domain: trackedCall?.domain || eventInfo.domain || __resolveEventDomain(event),
            b_leg_uuid: trackedALegUuid
              ? __resolveEventBLegUuid(event, trackedALegUuid, trackedCall)
              : (__getEventValue(event, "Other-Leg-Unique-ID") || ""),
          }),
        });
      }

      if (trackedALegUuid) {
        __cleanupTrackedCall(trackedALegUuid, memberUuid);
      }
    }

    // Reset agent status back to Available when call ends
    if (agentName && memberUuid) {
      await CallCenterController.resetAgentStatusToAvailable(
        agentName,
        memberUuid,
        queueId,
      );

      // Record call statistics for routing strategies
      await CallCenterController.recordAgentCallEnd(
        agentName,
        talkTimeSeconds,
        queueId,
      );
    }
  } else {
    // Non-queue call hangup: resolve A-leg UUID and publish call-end once.
    const talkTimeStr = __getEventValue(event, "variable_talk_time");
    const talkTimeSec = talkTimeStr ? parseInt(talkTimeStr, 10) : 0;
    const hangupCause =
      __getEventValue(event, "variable_hangup_cause") ||
      __getEventValue(event, "Hangup-Cause") ||
      "";
    const hangupUuid = eventInfo.callerUniqueId;
    const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";

    // Resolution order:
    // 1. x-cid is set and points to an A-leg (B-leg or any child leg hanging up)
    // 2. hangupUuid is itself an A-leg (A-leg hanging up directly)
    // 3. bLegToALegMap fallback
    let aLegUuid: string | null = null;
    if (xCid && aLegMap.has(xCid)) {
      aLegUuid = xCid;
    } else if (aLegMap.has(hangupUuid)) {
      aLegUuid = hangupUuid;
    } else if (bLegToALegMap.has(hangupUuid)) {
      aLegUuid = bLegToALegMap.get(hangupUuid) || null;
    }

    if (aLegUuid && aLegMap.has(aLegUuid)) {
      // LOSE_RACE: this B-leg lost to another that answered first — A-leg is still alive
      if (hangupCause === "LOSE_RACE") {
        const losingLegData = aLegMap.get(hangupUuid);
        if (losingLegData) {
          const losingTimingFields = __getTimingFields(losingLegData);
          __cleanupTrackedCall(hangupUuid);
          console.log(
            `CHANNEL_HANGUP LOSE_RACE closing losing_leg=${hangupUuid} winner_a_leg=${aLegUuid}`,
          );
          NatsController.publishCallcenterEvents({
            type: "call-end",
            call_uuid: hangupUuid,
            b_leg_uuid: losingLegData.other_leg_uuid || "",
            sip_call_id: losingLegData.sipCallId || eventInfo.sipCallId || "",
            caller_number: losingLegData.caller_number || "",
            called_number:
              losingLegData.called_number ||
              losingLegData.did_number ||
              __getEventValue(event, "Caller-Destination-Number") ||
              "",
            direction: __getDirection(losingLegData),
            talk_time_sec: talkTimeSec,
            hangup_cause: "LOSE_RACE",
            status: "hangup",
            domain:
              losingLegData.domain || eventInfo.domain || __resolveEventDomain(event),
            accountcode: losingLegData.accountcode || "",
            fsServer: event.fsServer || fsServer,
            ...losingTimingFields,
          });
          return;
        }

        bLegToALegMap.delete(hangupUuid);
        queueAgentByBLegMap.delete(hangupUuid);
        console.log(
          `CHANNEL_HANGUP LOSE_RACE skip a_leg=${aLegUuid} hangup_uuid=${hangupUuid}`,
        );
        return;
      }
      // Only end the call if A-leg itself is hanging up, not when ringing B-legs fail
      // This preserves aLegMap for later CHANNEL_BRIDGE events from answering B-legs
      const isALegHangup = hangupUuid === aLegUuid;
      if (!isALegHangup) {
        bLegToALegMap.delete(hangupUuid);
        queueAgentByBLegMap.delete(hangupUuid);
        console.log(
          `CHANNEL_HANGUP B-leg fail keep a_leg=${aLegUuid} hangup_uuid=${hangupUuid} cause=${hangupCause}`,
        );
        return;
      }
      // A-leg is hanging up: remove from maps and end the call
      const aLegData = aLegMap.get(aLegUuid);
      const timingFields = __getTimingFields(aLegData);
      aLegMap.delete(aLegUuid);
      bLegToALegMap.delete(hangupUuid);
      queueAgentByBLegMap.delete(hangupUuid);
      if (__hasDeferredPublicStart(aLegData)) {
        console.log(
          `CHANNEL_HANGUP flushing deferred public-only call a_leg=${aLegUuid} hangup_uuid=${hangupUuid} cause=${hangupCause}`,
        );
        __consumeForcedHangupFallback(aLegUuid, hangupUuid, xCid);
        return;
      }
      console.log(
        `CHANNEL_HANGUP call-end a_leg=${aLegUuid} hangup_uuid=${hangupUuid} x_cid=${xCid} talk=${talkTimeSec}s cause=${hangupCause}`,
      );
      NatsController.publishCallcenterEvents({
        type: "call-end",
        call_uuid: aLegUuid,
        caller_number: aLegData?.caller_number || "",
        called_number:
          aLegData?.called_number ||
          aLegData?.did_number ||
          __getEventValue(event, "Caller-Destination-Number") ||
          "",
        direction: __getDirection(aLegData),
        talk_time_sec: talkTimeSec,
        hangup_cause: hangupCause,
        domain:
          aLegData?.domain || eventInfo.domain || __resolveEventDomain(event),
        accountcode: aLegData?.accountcode || "",
        fsServer: event.fsServer || fsServer,
        ...timingFields,
      });
      __consumeForcedHangupFallback(aLegUuid, hangupUuid, xCid);
    } else {
      const forcedHangupFallback = __consumeForcedHangupFallback(
        hangupUuid,
        xCid,
        __getEventValue(event, "Other-Leg-Unique-ID") || "",
      );

      if (forcedHangupFallback) {
        const fallbackPayload = {
          ...forcedHangupFallback.payload,
          type: "call-end",
          call_uuid: forcedHangupFallback.call_uuid,
          b_leg_uuid:
            forcedHangupFallback.payload.b_leg_uuid ||
            __getEventValue(event, "Other-Leg-Unique-ID") ||
            "",
          caller_number:
            forcedHangupFallback.payload.caller_number ||
            eventInfo.callerUser ||
            "",
          called_number:
            forcedHangupFallback.payload.called_number ||
            eventInfo.calledUser ||
            "",
          domain:
            forcedHangupFallback.payload.domain ||
            eventInfo.domain ||
            __resolveEventDomain(event),
          hangup_cause:
            forcedHangupFallback.payload.hangup_cause ||
            hangupCause ||
            "NORMAL_CLEARING",
          talk_time_sec:
            talkTimeSec || forcedHangupFallback.payload.talk_time_sec || 0,
          status: "hangup",
        };

        console.log(
          `CHANNEL_HANGUP forced fallback call-end a_leg=${forcedHangupFallback.call_uuid} hangup_uuid=${hangupUuid} x_cid=${xCid} cause=${hangupCause}`,
        );
        NatsController.publishCallcenterEvents(fallbackPayload);
      }
    }
  }

  // TRANSCRIPTION CLEANUP: Stop transcription on call hangup
  const hasActiveTranscription = TranscriptController.hasActiveTranscription({
    sipCallId: eventInfo.sipCallId,
    callerUniqueId: eventInfo.callerUniqueId,
    calledUniqueId: eventInfo.calledUniqueId,
  });
  const hasTranscriptBuffer = __hasTranscriptState(eventInfo.sipCallId);

  if (!hasActiveTranscription && !hasTranscriptBuffer) {
    console.log(
      `TRANSCRIPTION CLEANUP: Skipping inactive transcription for call ${eventInfo.callerUniqueId}`,
    );
  } else {
    console.log(
      `TRANSCRIPTION CLEANUP: Stopping transcription for call ${eventInfo.callerUniqueId}`,
    );
    try {
      let stopped = false;
      // Stop transcription for both legs
      if (hasActiveTranscription) {
        stopped = await TranscriptController.cleanupTrans({
          sipCallId: eventInfo.sipCallId,
          callerUniqueId: eventInfo.callerUniqueId,
          calledUniqueId: eventInfo.calledUniqueId,
        });
      }

      if (!stopped) {
        console.log(
          `TRANSCRIPTION CLEANUP: No active transcription found for ${eventInfo.sipCallId}`,
        );
      }

      if (hasTranscriptBuffer || stopped) {
        // Save the transcript file
        await __saveTranscriptFile(eventInfo.sipCallId, {
          callUUID: eventInfo.callerUniqueId,
          callerUniqueId: eventInfo.callerUniqueId,
          calledUniqueId: eventInfo.calledUniqueId,
        });
      }
    } catch (err) {
      console.error(
        `TRANSCRIPTION CLEANUP: Error stopping transcription for ${eventInfo.sipCallId}:`,
        err.message,
      );
    }
  }

  const storeState = store.getState();
  const hangupChannelUser = __normalizeUser(
    __extractExtension(eventInfo.callerchannelName || "") || eventInfo.callerUser,
  );
  const ownedConference = storeState.conference.find((conf) =>
    __isConferenceOwnerUniqueId(conf.confId, hangupChannelUser,) &&
    __isConferenceMemberUniqueId(conf.confId, eventInfo.callerUniqueId),
  );
  console.log("__onChannelHangup ~ owner check:", JSON.stringify({ callerUniqueId: eventInfo.callerUniqueId, callerUser: eventInfo.callerUser, callerchannelName: eventInfo.callerchannelName, hangupChannelUser, }),
  );
  console.log("__onChannelHangup ~ ownedConference:", ownedConference);
  if (ownedConference) {
    await __kickConferenceAndCleanup(
      ownedConference.confId,
      ownedConference.fsServer,
    );
  }
};

const __onCustom = async (event) => {
  await __learnBrowserContactNumber(event); // MCM_CONF_MEMBER_CONTROL:browser-number-ask
  await __learnConferenceMemberFacts(event); // MCM_CONF_MEMBER_CONTROL:member-facts-ask
  const eventInfo = __getMemberInfo(event);
  const eventMemberNumber = eventInfo.userNumber || eventInfo.userName || "";

  // MCM_CONF_MEMBER_CONTROL:switch-member-state - the switch reports mute and hold itself, whoever caused them
  const memberStateChange = (
    {
      "mute-member": { muted: true },
      "unmute-member": { muted: false },
      "hold-member": { held: true },
      "unhold-member": { held: false },
    } as Record<string, { muted?: boolean; held?: boolean }>
  )[eventInfo.action];
  if (memberStateChange) {
    __setConferenceMemberState(eventInfo.confId, eventInfo.uniqueId, memberStateChange);
    return;
  }

  if (eventInfo.action === "add-member") {
    const state = store.getState();

    // Check if member already exists to prevent duplicate processing
    const existingMember = state.conferenceMembers.find(
      (member) =>
        member.uniqueId === eventInfo.uniqueId &&
        member.confId === eventInfo.confId,
    );

    if (existingMember) {
      console.log(
        "Duplicate add-member event ignored for:",
        eventInfo.userName,
        "in conf:",
        eventInfo.confId,
      );
      return; // Skip duplicate processing
    }

    // Give CHANNEL_BRIDGE a short head start so Calls rows are available.
    await delay(confMemberInitialResolveDelayMs);

    const memberAfterDelay = store.getState().conferenceMembers.find(
      (member) =>
        member.uniqueId === eventInfo.uniqueId &&
        member.confId === eventInfo.confId,
    );
    if (memberAfterDelay) {
      console.log(
        "Duplicate add-member after delay ignored for:",
        eventInfo.userName,
        "in conf:",
        eventInfo.confId,
      );
      return;
    }

    // Generate unique audioStreamId for this member's audio stream
    const audioStreamId = `${eventInfo.confId}_${eventInfo.uniqueId}_audio`;

    const finalMemberName = __resolveConferenceMemberDisplayNameForWrite(
      eventMemberNumber,
      eventInfo.domain,
      eventInfo.uniqueId,
    );

    // Add member to store with speaker identification metadata
    dispatch(
      addConfMember({
        ...eventInfo,
        userName: finalMemberName,
        userNumber: eventMemberNumber,
        displayName: finalMemberName,
        memberId: eventInfo.memberId,
        member_joined_timestamp: Date.now(),
        audioStreamId: audioStreamId,
        speakerDiarizationIndex: null, // Will be assigned on first utterance
        isSpeaking: false,
        lastUtteranceTime: null,
      }),
    );

    // Get updated state after adding the member
    let updatedState = store.getState();
    let confMembers = updatedState.conferenceMembers.filter(
      (member) => member.confId === eventInfo.confId,
    );
    const trackedConferenceCallForMember = __markTrackedCallAsConference(
      eventInfo.uniqueId,
      eventInfo.confId,
      eventInfo.domain,
    );
    const memberXCid = __resolveConferenceMemberSipCallId(
      eventInfo,
      trackedConferenceCallForMember,
    );
    if (memberXCid) {
      dispatch(
        updateConfMember({
          uniqueId: eventInfo.uniqueId,
          xCid: memberXCid,
          sipCallId: memberXCid,
        }),
      );

      const refreshedMemberName =
        __resolveMemberDisplayNameFromBridgeCalls(
          eventMemberNumber,
          eventInfo.domain,
          eventInfo.uniqueId,
        );
      if (refreshedMemberName && refreshedMemberName !== eventMemberNumber) {
        dispatch(
          updateConfMember({
            uniqueId: eventInfo.uniqueId,
            userName: refreshedMemberName,
            displayName: refreshedMemberName,
            userNumber: eventMemberNumber,
          }),
        );
      }

      updatedState = store.getState();
      confMembers = updatedState.conferenceMembers.filter(
        (member) => member.confId === eventInfo.confId,
      );
    }
    __upsertConferenceMemberTimeline(eventInfo.confId, {
      uniqueId: eventInfo.uniqueId,
      userName: eventMemberNumber,
      userNumber: eventMemberNumber,
      domain: eventInfo.domain,
      member_joined_timestamp: Date.now(),
    });
    __scheduleConferenceMemberNameRefresh({
      uniqueId: eventInfo.uniqueId,
      confId: eventInfo.confId,
      userNumber: eventMemberNumber,
      domain: eventInfo.domain || "",
    });
    console.log("__onCustom ~ confMembers:", confMembers);

    // Emit callcenter events for app-to-app legs that are joined via conference members.
    // This covers internal extension-to-extension calls (e.g., 1000 -> 7152) that do not
    // produce normal CHANNEL_CREATE call-start events.
    // const trackedConferenceCall = trackedConferenceCallForMember;
    // if (trackedConferenceCall) {
    //   NatsController.publishCallcenterEvents({
    //     type: "call-update",
    //     ...__buildTrackedCallPayload(
    //       trackedConferenceCall.aLegUuid,
    //       trackedConferenceCall.aLegData,
    //       {
    //         status: trackedConferenceCall.aLegData.answered_time
    //           ? "answered"
    //           : "ringing",
    //         current_context: "conference",
    //       },
    //     ),
    //   });
    // }

    const shouldPublishSyntheticInternalConferenceCall =
      confMembers.length === 2 &&
      confMembers.every((member) =>
        __isInternalConferenceUser(__conferenceMemberNumber(member)),
      );

    if (
      shouldPublishSyntheticInternalConferenceCall &&
      __isInternalConferenceUser(eventMemberNumber)
    ) {
      const otherInternal = confMembers.find(
        (member) =>
          member.uniqueId !== eventInfo.uniqueId &&
          __isInternalConferenceUser(__conferenceMemberNumber(member)),
      );

      if (otherInternal) {
        const nowIso = new Date().toISOString();
        const callerNumber = __conferenceMemberNumber(otherInternal);
        const calledNumber = eventMemberNumber;
        const trackedConferenceCall = aLegMap.get(eventInfo.uniqueId);

        if (!trackedConferenceCall) {
          aLegMap.set(eventInfo.uniqueId, {
            caller_number: callerNumber,
            called_number: calledNumber,
            start_time: nowIso,
            answered_time: nowIso,
            other_leg_uuid: otherInternal.uniqueId,
            context_path: ["conference"],
            call_type: "extension",
            direction: "outbound",
            domain: eventInfo.domain || otherInternal.domain || "",
            forward_type: "conference",
            forward_value: eventInfo.confId,
            forward_name: eventInfo.confId,
            agent_extension: calledNumber,
            agent_name: calledNumber,
            is_internal_extension: true,
          });
        }

        NatsController.publishCallcenterEvents({
          type: "call-start",
          call_uuid: eventInfo.uniqueId,
          caller_number: callerNumber,
          called_number: calledNumber,
          direction: "outbound",
          call_type: "extension",
          forward_type: "conference",
          forward_value: eventInfo.confId,
          domain: eventInfo.domain || otherInternal.domain || "",
          agent_extension: calledNumber,
          agent_name: calledNumber,
          status: "connecting",
          start_time: nowIso,
          answered_time: "",
        });

        NatsController.publishCallcenterEvents({
          type: "call-answered",
          call_uuid: eventInfo.uniqueId,
          caller_number: callerNumber,
          called_number: calledNumber,
          direction: "outbound",
          call_type: "extension",
          forward_type: "conference",
          forward_value: eventInfo.confId,
          domain: eventInfo.domain || otherInternal.domain || "",
          agent_extension: calledNumber,
          agent_name: calledNumber,
          status: "answered",
          start_time: nowIso,
          answered_time: nowIso,
        });

        NatsController.publishCallcenterEvents({
          type: "call-bridge",
          call_uuid: eventInfo.uniqueId,
          caller_number: callerNumber,
          called_number: calledNumber,
          answered_by: calledNumber,
          call_type: "extension",
          forward_type: "conference",
          forward_value: eventInfo.confId,
          domain: eventInfo.domain || otherInternal.domain || "",
          agent_extension: calledNumber,
          agent_name: calledNumber,
          status: "answered",
          start_time: nowIso,
          answered_time: nowIso,
        });
      }
    }

    if (confMembers.length >= 3) {
      __publishConferenceVirtualCall(eventInfo.confId);
      __closeConferenceSourceCalls(eventInfo.confId);
    }

    __publishConferenceMembershipUpdate(eventInfo.confId, confMembers, {
      conference_action: "add-member",
      changed_member: {
        uniqueId: eventInfo.uniqueId,
        fsServer: fsServer || "",
        name: __resolveConferenceMemberDisplayNameForWrite(
          eventMemberNumber,
          eventInfo.domain,
          eventInfo.uniqueId,
        ),
        number: eventMemberNumber,
        is_owner: __isConferenceOwnerUniqueId(
          eventInfo.confId,
          eventMemberNumber,
        ),
        joined: new Date().toISOString(),
        left: null,
      },
    });

    console.log(
      `Conference ${eventInfo.confId} now has ${confMembers.length} members:`,
      confMembers.map((m) => __conferenceMemberLabel(m)).join(", "),
    );

    if (CONFERENCE_TRANSCRIPTION_ENABLED) {
      TranscriptController.startConferenceTranscription({
        confId: eventInfo.confId,
        domain: eventInfo.domain,
        requestId: eventInfo.confId,
      }).catch((err) => {
        console.error(
          `Conference transcription bootstrap failed for ${eventInfo.confId}:`,
          err.message,
        );
      });
    }
  }

  if (eventInfo.action === "del-member") {
    console.log("Removing member from conf =>", eventInfo);
    const ownerLeftConference = __isConferenceOwnerUniqueId(
      eventInfo.confId,
      eventInfo.userName,
    );

    const currentState = store.getState();
    const conferenceMembers = currentState.conferenceMembers.filter(
      (member) => member.confId === eventInfo.confId,
    );
    const removedMember = conferenceMembers.find(
      (member) => member.uniqueId === eventInfo.uniqueId,
    );
    __upsertConferenceMemberTimeline(
      eventInfo.confId,
      {
        uniqueId: eventInfo.uniqueId,
        userName: eventMemberNumber,
        userNumber: eventMemberNumber,
        domain: eventInfo.domain,
        member_joined_timestamp: removedMember?.member_joined_timestamp,
      },
      {
        left: new Date().toISOString(),
      },
    );

    // Remove member from store first
    dispatch(removeConfMember(eventInfo));

    if (CONFERENCE_TRANSCRIPTION_ENABLED) {
      TranscriptController.stopConferenceTranscription({
        confId: eventInfo.confId,
        uniqueId: eventInfo.uniqueId,
      }).catch((err) => {
        console.error(
          `Conference member transcription cleanup failed for ${eventInfo.confId}:`,
          err.message,
        );
      });
    }

    // Get updated state after removing the member
    const updatedState = store.getState();
    const remainingMembers = updatedState.conferenceMembers.filter(
      (member) => member.confId === eventInfo.confId,
    );

    const shouldTeardownSingleOwnerConference =
      remainingMembers.length <= 1 &&
      remainingMembers.some((member) =>
        __isConferenceOwnerUniqueId(
          eventInfo.confId,
          __conferenceMemberNumber(member),
        ),
      );
    const shouldTeardownConference =
      ownerLeftConference || shouldTeardownSingleOwnerConference;

    if (shouldTeardownConference) {
      await __kickConferenceAndCleanup(eventInfo.confId, eventInfo.fsServer);
    }

    if (
      __shouldPublishConferenceMembershipUpdateAfterDelMember({
        confId: eventInfo.confId,
        remainingMembers,
        teardownTriggered: shouldTeardownConference,
      })
    ) {
      __publishConferenceMembershipUpdate(eventInfo.confId, remainingMembers, {
        conference_action: "del-member",
        changed_member: {
          uniqueId: eventInfo.uniqueId,
          fsServer: fsServer || "",
          name: __resolveConferenceMemberDisplayNameForWrite(
            eventMemberNumber,
            eventInfo.domain,
            eventInfo.uniqueId,
          ),
          number: eventMemberNumber,
          is_owner: __isConferenceOwnerUniqueId(
            eventInfo.confId,
            eventMemberNumber,
          ),
          joined: removedMember?.member_joined_timestamp
            ? new Date(removedMember.member_joined_timestamp).toISOString()
            : null,
          left: new Date().toISOString(),
        },
        status: remainingMembers.length > 0 ? "answered" : "hangup",
      });
    } else {
      console.log(
        `Conference ${eventInfo.confId} del-member skipped membership update after terminal state`,
      );
    }

    if (conferenceLiveCallMap.has(eventInfo.confId)) {
      const conferenceCall = conferenceLiveCallMap.get(eventInfo.confId);
      if (conferenceCall?.terminalized) {
        if (remainingMembers.length === 0) {
          conferenceLiveCallMap.delete(eventInfo.confId);
          conferenceMemberTimelineMap.delete(eventInfo.confId);
          console.log(
            `Conference ${eventInfo.confId} terminalized earlier; cleaned up after final member removal`,
          );
        } else {
          console.log(
            `Conference ${eventInfo.confId} already terminalized; skipping duplicate close on del-member`,
          );
        }
      } else if (remainingMembers.length >= 2) {
        __publishConferenceVirtualCall(eventInfo.confId);
      } else {
        const endedConferencePayload = __buildConferenceVirtualCallPayload(
          eventInfo.confId,
          conferenceCall?.started_at || "",
          {
            status: "hangup",
            hangup_cause: "NORMAL_CLEARING",
            talk_time_sec: 0,
          },
        );

        NatsController.publishCallcenterEvents({
          type: "call-end",
          ...endedConferencePayload,
        });
        NatsController.publishCallcenterEvents({
          type: "conference-end",
          ...endedConferencePayload,
        });
        conferenceLiveCallMap.set(eventInfo.confId, {
          ...conferenceCall,
          terminalized: true,
          terminalized_at: new Date().toISOString(),
          terminalized_reason: "member-count teardown",
          snapshot: endedConferencePayload,
        });
        if (remainingMembers.length === 0) {
          conferenceLiveCallMap.delete(eventInfo.confId);
          conferenceMemberTimelineMap.delete(eventInfo.confId);
        }
      }
    }

    const trackedALegUuid = __resolveTrackedALegUuidFromUniqueId(
      eventInfo.uniqueId,
    );
    const trackedCall = trackedALegUuid
      ? aLegMap.get(trackedALegUuid)
      : undefined;

    if (trackedALegUuid && trackedCall) {
      NatsController.publishCallcenterEvents({
        type: "call-end",
        ...__buildTrackedCallPayload(trackedALegUuid, trackedCall, {
          current_context: "conference",
          talk_time_sec: __getTalkTimeSecondsFromTrackedCall(trackedCall),
          hangup_cause: "NORMAL_CLEARING",
          status: "hangup",
        }),
      });

      __cleanupTrackedCall(trackedALegUuid, eventInfo.uniqueId);
    } else if (__isInternalConferenceUser(eventMemberNumber)) {
      const internalPeer = remainingMembers.find(
        (member) =>
          member.uniqueId !== eventInfo.uniqueId &&
          __isInternalConferenceUser(__conferenceMemberNumber(member)),
      );

      if (internalPeer) {
        const trackedCall =
          aLegMap.get(eventInfo.uniqueId) ||
          aLegMap.get(removedMember?.uniqueId) ||
          undefined;
        const talkTimeSec = __getTalkTimeSecondsFromTrackedCall(trackedCall);

        NatsController.publishCallcenterEvents({
          type: "call-end",
          call_uuid: eventInfo.uniqueId,
          caller_number:
            trackedCall?.caller_number || __conferenceMemberNumber(internalPeer),
          called_number: trackedCall?.called_number || eventMemberNumber,
          direction: __getDirection(trackedCall, "outbound"),
          call_type: trackedCall?.call_type || "extension",
          forward_type: trackedCall?.forward_type || "EXTENSION",
          forward_value: trackedCall?.forward_value || eventMemberNumber,
          domain:
            trackedCall?.domain ||
            eventInfo.domain ||
            internalPeer.domain ||
            "",
          agent_extension:
            trackedCall?.agent_extension || eventMemberNumber,
          agent_name: trackedCall?.agent_name || eventInfo.userName || eventMemberNumber,
          talk_time_sec: talkTimeSec,
          hangup_cause: "NORMAL_CLEARING",
          status: "hangup",
          ...__getTimingFields(trackedCall),
        });

        __cleanupTrackedCall(eventInfo.uniqueId, removedMember?.uniqueId);
      }
    }

    if (remainingMembers.length < 3) {
      if (CONFERENCE_TRANSCRIPTION_ENABLED) {
        TranscriptController.stopConferenceTranscription({
          confId: eventInfo.confId,
        }).catch((err) => {
          console.error(
            `Conference transcription shutdown failed for ${eventInfo.confId}:`,
            err.message,
          );
        });
      }
    }
  }
};

const __onChannelState = (event) => {
  const channelState = __getEventValue(event, "Channel-State") || "";
  const answerState = __getEventValue(event, "Answer-State") || "";
  const callUuid = __getEventValue(event, "Unique-ID") || "";
  const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
  const channelName = __getEventValue(event, "Channel-Name") || "";

  console.log(
    `CHANNEL_STATE uuid=${callUuid} channel_state=${channelState} answer_state=${answerState} x_cid=${xCid} channel=${channelName}`,
  );

  // Ringing: callee channel just started ringing, x-cid links to A-leg
  if (answerState === "ringing" && xCid && aLegMap.has(xCid)) {
    console.log(`CHANNEL_STATE ringing a_leg=${xCid} b_leg=${callUuid}`);
    let aLegData = aLegMap.get(xCid);
    const currentContext =
      aLegData?.context_path?.[aLegData.context_path.length - 1] || "";
    const isAICallRoute = __isAICallRoute(
      currentContext,
      aLegData?.forward_type || "",
      aLegData,
    );
    const isInboundTrackedCall = aLegData?.direction === "inbound";
    if (
      currentContext === "public" &&
      !isAICallRoute &&
      !isInboundTrackedCall
    ) {
      console.log(
        `CHANNEL_STATE skip public-context ringing a_leg=${xCid} b_leg=${callUuid}`,
      );
      return;
    }
    if (isAICallRoute && aLegData?.answered_time) {
      console.log(
        `CHANNEL_STATE skip stale AI ringing a_leg=${xCid} b_leg=${callUuid}`,
      );
      return;
    }
    if (!__shouldPublishRingingUpdate(aLegData)) {
      console.log(
        `CHANNEL_STATE skip partial ringing a_leg=${xCid} b_leg=${callUuid}`,
      );
      return;
    }
    const resolvedDomain = __resolveEventDomain(event, "");
    if (aLegData && !aLegData.domain && resolvedDomain) {
      aLegData = { ...aLegData, domain: resolvedDomain };
      aLegMap.set(xCid, aLegData);
    }
    const resolvedBLegUuid = __resolveEventBLegUuid(event, xCid, aLegData);
    __publishTrackedRingingEvent(
      xCid,
      aLegData,
      {
        b_leg_uuid: resolvedBLegUuid,
        ai_agent_status: isAICallRoute
          ? __resolveAIAgentStatus(currentContext, aLegData)
          : undefined,
      },
      "CHANNEL_STATE:answerState:ringing:xCid",
    );
  }

  if (answerState === "ringing" && aLegMap.has(callUuid)) {
    let aLegData = aLegMap.get(callUuid);
    const resolvedDomain = __resolveEventDomain(event, "");
    if (aLegData && !aLegData.domain && resolvedDomain) {
      aLegData = { ...aLegData, domain: resolvedDomain };
      aLegMap.set(callUuid, aLegData);
    }
    const currentContext =
      aLegData?.context_path?.[aLegData.context_path.length - 1] || "";
    const isAICallRoute = __isAICallRoute(
      currentContext,
      aLegData?.forward_type || "",
      aLegData,
    );
    const isInboundTrackedCall = aLegData?.direction === "inbound";
    if (
      currentContext === "public" &&
      !isAICallRoute &&
      !isInboundTrackedCall
    ) {
      console.log(
        `CHANNEL_STATE skip public-context outbound ringing call_uuid=${callUuid}`,
      );
      return;
    }
    if (!__shouldPublishRingingUpdate(aLegData)) {
      console.log(
        `CHANNEL_STATE skip incomplete outbound ringing call_uuid=${callUuid}`,
      );
      return;
    }
    if (isAICallRoute && aLegData?.answered_time) {
      console.log(
        `CHANNEL_STATE skip stale outbound AI ringing call_uuid=${callUuid}`,
      );
      return;
    }
    const hasQueuedRouting = __hasQueuedRouting(
      aLegData,
      aLegData?.context_path || [],
      aLegData?.forward_type || "",
    );
    if (hasQueuedRouting) {
      console.log(`CHANNEL_STATE skip queued ringing call_uuid=${callUuid}`);
      return;
    }
    console.log(`CHANNEL_STATE outbound ringing call_uuid=${callUuid}`);
    __publishTrackedRingingEvent(
      callUuid,
      aLegData,
      {
        b_leg_uuid: __resolveEventBLegUuid(event, callUuid, aLegData),
        ai_agent_status: isAICallRoute
          ? __resolveAIAgentStatus(currentContext, aLegData)
          : undefined,
      },
      "CHANNEL_STATE:answerState:ringing:outbound",
    );
  }
};

const __onChannelHold = (event) => {
  const aLegUuid = __resolveTrackedALegUuid(event);
  if (!aLegUuid) {
    return;
  }

  const aLegData = aLegMap.get(aLegUuid);
  if (
    !aLegData ||
    aLegData.on_hold ||
    !__shouldPublishHoldForEvent(event, aLegData)
  ) {
    return;
  }

  aLegMap.set(aLegUuid, { ...aLegData, on_hold: true });
  __publishHoldState(event, "call-hold", "On Hold");
};

const __onChannelUnhold = (event) => {
  const aLegUuid = __resolveTrackedALegUuid(event);
  if (!aLegUuid) {
    return;
  }

  const aLegData = aLegMap.get(aLegUuid);
  if (
    !aLegData ||
    !aLegData.on_hold ||
    !__shouldPublishHoldForEvent(event, aLegData)
  ) {
    return;
  }

  aLegMap.set(aLegUuid, { ...aLegData, on_hold: false });
  __publishHoldState(event, "call-unhold", "Answered");
};

const __onChannelCallState = async (event) => {
  __syncHoldStateFromCallState(event);

  const callUuid = __getEventValue(event, "Unique-ID") || "";
  const xCid = __getEventValue(event, "variable_sip_h_X-cid") || "";
  const context = __getEventValue(event, "Caller-Context") || "";
  const channelState = __getEventValue(event, "Channel-State") || "";
  const channelName = __getEventValue(event, "Channel-Name") || "";

  console.log(
    `CHANNEL_CALLSTATE uuid=${callUuid} channel_state=${channelState} context=${context} x_cid=${xCid} channel=${channelName}`,
  );

  // Determine which A-leg UUID to update
  let aLegUuid: string | null = null;

  // Case 1: This IS an A-leg (in aLegMap directly)
  if (aLegMap.has(callUuid)) {
    aLegUuid = callUuid;
  }
  // Case 2: This is a B-leg (has x-cid pointing to A-leg)
  else if (xCid && aLegMap.has(xCid)) {
    aLegUuid = xCid;
  }
  console.log(
    `CHANNEL_CALLSTATE resolved a_leg_uuid=${aLegUuid} for call_uuid=${callUuid}`,
  );
  // If we found an A-leg, check for context transitions
  if (aLegUuid && context) {
    let aLegData = aLegMap.get(aLegUuid);
    const contextPath = aLegData?.context_path || [];
    console.log(
      `CHANNEL_CALLSTATE resolved contextPath=${contextPath} for call_uuid=${context}`,
    );
    // If this is a new context, add it and publish with full payload
    if (!contextPath.includes(context)) {
      contextPath.push(context);
      console.log(
        `CHANNEL_CALLSTATE context transition a_leg=${aLegUuid} new_context=${context} context_path=${JSON.stringify(contextPath)}`,
      );
      if (aLegData) {
        aLegData = { ...aLegData, context_path: contextPath };
        aLegMap.set(aLegUuid, aLegData);
      }

      if (context !== "public") {
        aLegData = __releaseDeferredPublicStart(
          aLegUuid,
          aLegData,
          `context:${context}`,
        );
      }

      // Extract all optional fields from event
      const liveVars = await __loadLiveTransitionVars(event, aLegUuid);
      const domain = __resolveEventDomain(event, liveVars?.domain || aLegData?.domain || "");
      let forwardType = __getEventValue(event, "variable_sip_h_X-ForwardType")
        || __getEventValue(event, "variable_sip_h_x-forwardtype")
        || __getEventValue(event, "variable_forward_type")
        || liveVars?.forward_type
        || "";
      let forwardValue = __getEventValue(event, "variable_sip_h_X-ForwardValue")
        || __getEventValue(event, "variable_sip_h_x-forwardvalue")
        || __getEventValue(event, "variable_forward_value")
        || liveVars?.forward_value
        || "";
      let forwardName = __getForwardName(event) || liveVars?.forward_name || "";
      const didNumber = __getDidNumberFromEvent(event)
        || liveVars?.did_number
        || "";
      const contactUuid = __getContactUuidFromEvent(event);
      const contactName = __getContactNameFromEvent(event);
      const campaignUuid = __getCampaignUuidFromEvent(event);
      const campaignType =
        __getCampaignTypeFromEvent(event) || aLegData?.campaign_type || "";
      const campaignName =
        __getCampaignNameFromEvent(event) || aLegData?.campaign_name || "";
      const campaignNumberUuid =
        __getCampaignNumberUuidFromEvent(event)
        || liveVars?.campaign_number_uuid
        || aLegData?.campaign_number_uuid
        || "";
      const sipCallId =
        __sipCallId(
          __getEventValue(event, "variable_sip_h_X-cid") ||
          __getEventValue(event, "variable_sip_call_id") ||
          __getEventValue(event, "sip_call_id"),
        ) ||
        aLegData?.sipCallId ||
        "";
      const xCid = __getXCid(event) || aLegData?.xCid || "";
      let isAICallRoute = __isAICallRoute(context, forwardType, aLegData);
      const agentExtension = isAICallRoute
        ? __getAIAgentExtensionFromEvent(event, aLegData, liveVars?.agent_extension || "")
        : (__getAgentExtensionFromEvent(event) || __normalizeAgentExtension(liveVars?.agent_extension || ""));
      const agentName = isAICallRoute
        ? __getAIAgentNameFromEvent(event, aLegData, liveVars?.agent_name || forwardName || agentExtension)
        : (__getAgentNameFromEvent(event) || (liveVars?.agent_name || ""));
      const resolvedBLegUuid = __resolveEventBLegUuid(event, aLegUuid, aLegData);

      if (campaignUuid) {
        forwardType = "CAMPAIGN";
        forwardValue = forwardValue || campaignUuid;
      }

      ({ forwardType, forwardValue } = __preserveTrackedCampaignRouting(
        forwardType,
        forwardValue,
        aLegData?.forward_type,
        aLegData?.forward_value,
        campaignUuid,
      ));

      if (aLegData) {
        aLegData = {
          ...aLegData,
          context_path: contextPath,
          domain: domain || aLegData?.domain || "",
          forward_type: forwardType || aLegData?.forward_type || "",
          forward_value: forwardValue || aLegData?.forward_value || "",
          forward_name: forwardName || aLegData?.forward_name || "",
          did_number: didNumber || aLegData?.did_number || "",
          contact_uuid: contactUuid || aLegData?.contact_uuid || "",
          contact_name: contactName || aLegData?.contact_name || "",
          campaign_type: campaignType || aLegData?.campaign_type || "",
          campaign_name: campaignName || aLegData?.campaign_name || "",
          campaign_uuid: campaignUuid || aLegData?.campaign_uuid || "",
          campaign_number_uuid:
            campaignNumberUuid || aLegData?.campaign_number_uuid || "",
          xCid,
          sipCallId,
          agent_extension: aLegData?.is_internal_extension
            ? (aLegData?.agent_extension || agentExtension || "")
            : (agentExtension || aLegData?.agent_extension || ""),
          agent_name: aLegData?.is_internal_extension
            ? (aLegData?.agent_name || agentName || "")
            : (agentName || aLegData?.agent_name || ""),
        };
        aLegMap.set(aLegUuid, aLegData);
      }
      isAICallRoute = __isAICallRoute(context, forwardType, aLegData);

      const hasQueuedRouting = __hasQueuedRouting(
        aLegData,
        contextPath,
        forwardType,
      );
      if (hasQueuedRouting) {
        forwardType = "QUEUE";
        forwardValue =
          forwardValue ||
          __getEventValue(event, "variable_sip_h_X-Queue") ||
          __getEventValue(event, "variable_sip_h_x-queue") ||
          __getEventValue(event, "variable_cc_queue_id") ||
          aLegData?.forward_value ||
          "";
        forwardName =
          forwardName ||
          __getEventValue(event, "variable_cc_queue_name") ||
          __getEventValue(event, "variable_queue_name") ||
          aLegData?.forward_name ||
          "";
      }

      if (aLegData) {
        aLegData = {
          ...aLegData,
          context_path: contextPath,
          domain: domain || aLegData.domain,
          call_type: hasQueuedRouting ? "queue" : aLegData.call_type,
          forward_type: forwardType || aLegData.forward_type,
          forward_value: forwardValue || aLegData.forward_value,
          forward_name: forwardName || aLegData.forward_name,
          did_number: didNumber || aLegData.did_number,
          campaign_type: campaignType || aLegData.campaign_type,
          campaign_name: campaignName || aLegData.campaign_name,
          campaign_uuid: campaignUuid || aLegData.campaign_uuid,
          campaign_number_uuid:
            campaignNumberUuid || aLegData.campaign_number_uuid,
          sipCallId: sipCallId || aLegData.sipCallId || "",
          contact_uuid: contactUuid || aLegData.contact_uuid,
          contact_name: contactName || aLegData.contact_name,
          agent_extension: aLegData?.is_internal_extension
            ? (aLegData.agent_extension || agentExtension || "")
            : (agentExtension || aLegData.agent_extension),
          agent_name: aLegData?.is_internal_extension
            ? (aLegData.agent_name || agentName || "")
            : (agentName || aLegData.agent_name),
        };
        aLegMap.set(aLegUuid, aLegData);
      }

      if (aLegData?.is_internal_extension) {
        __publishTrackedRingingEvent(
          aLegUuid,
          aLegData,
          {
            b_leg_uuid: resolvedBLegUuid,
            current_context: context,
            context_path: contextPath,
          },
          "CHANNEL_CALLSTATE:internal_extension",
        );
        return;
      }

      if (aLegData?.call_type === "outbound") {
        if (channelState === "CS_CONSUME_MEDIA") {
          __publishTrackedRingingEvent(
            aLegUuid,
            aLegData,
            {
              b_leg_uuid: resolvedBLegUuid,
              current_context: context,
              context_path: contextPath,
            },
            "CHANNEL_CALLSTATE:outbound_consume_media",
          );
        }
        return;
      }

      if (hasQueuedRouting) {
        if (context !== "queue") {
          return;
        }
        NatsController.publishCallcenterEvents({
          type: "call-waiting",
          call_uuid: aLegUuid,
          b_leg_uuid: resolvedBLegUuid,
          caller_number: aLegData?.caller_number || "",
          direction: __getDirection(aLegData, "inbound"),
          status: "waiting",
          domain: domain || aLegData?.domain || "",
          forward_type: forwardType || aLegData?.forward_type || "",
          forward_value: forwardValue || aLegData?.forward_value || "",
          forward_name: forwardName || aLegData?.forward_name || "",
          call_type: "queue",
          did_number: didNumber || aLegData?.did_number || "",
          campaign_type: campaignType || aLegData?.campaign_type || "",
          campaign_name: campaignName || aLegData?.campaign_name || "",
          campaign_uuid: campaignUuid || aLegData?.campaign_uuid || "",
          campaign_number_uuid:
            campaignNumberUuid || aLegData?.campaign_number_uuid || "",
          contact_uuid: contactUuid || aLegData?.contact_uuid || "",
          contact_name: contactName || aLegData?.contact_name || "",
          context_path: contextPath,
          current_context: context,
          agent_extension: "",
          agent_name: "",
          ...__getTimingFields(aLegData),
        });
        return;
      }

      // Context transitions should not mark a call answered on their own.
      // The real answered state is emitted from CHANNEL_ANSWER / CHANNEL_BRIDGE.
      let call_state = "call-ringing";
      let callType = aLegData?.call_type || context || "direct";
      if (aLegData?.call_type === "outbound") {
        callType = "outbound";
      } else if (isAICallRoute) {
        callType = aLegData?.call_type || "ai";
      } else if (context === "public") {
        return;
      } else if (forwardType) {
        const ft = forwardType.toUpperCase();
        if (ft === "QUEUE") {
          callType = "queue";
          call_state = "call-waiting";
        } else callType = forwardType.toLowerCase();
      } else if (context === "extension") {
        callType = aLegData?.call_type || "extension";
      }
      if (isAICallRoute && context === "ai-conference") {
        call_state = "call-answered";
      }
      const isIvrAnsweredEvent =
        event.type === "CHANNEL_ANSWER" &&
        context === "ivr" &&
        !isAICallRoute;
      if (isIvrAnsweredEvent) {
        call_state = "call-answered";
      }
      const isAIActiveContext = isAICallRoute && __isAIActiveContext(context);
      const isAIAnsweredEvent =
        event.type === "CHANNEL_ANSWER" &&
        isAIActiveContext;
      if (isAIAnsweredEvent) {
        call_state = "call-answered";
      }

      const timingFields =
        call_state === "call-answered"
          ? __setAnsweredTime(aLegUuid)
          : __getTimingFields(aLegData);
      const aiAgentStatus = isAICallRoute
        ? __resolveAIAgentStatus(context, aLegData)
        : "";
      const visibleAgentExtension = isAIActiveContext
        ? ""
        : agentExtension || aLegData?.agent_extension || "";
      const visibleAgentName = isAIActiveContext
        ? ""
        : (agentName || aLegData?.agent_name || forwardName || aLegData?.forward_name || visibleAgentExtension);
      if (call_state === "call-ringing") {
        __publishTrackedRingingEvent(
          aLegUuid,
          aLegData,
          {
            b_leg_uuid: resolvedBLegUuid,
            current_context: context,
            context_path: contextPath,
            ai_agent_status: aiAgentStatus || undefined,
          },
          "CHANNEL_CALLSTATE:context_transition",
        );
      } else {
        // Publish context transition event with full payload
        NatsController.publishCallcenterEvents({
          type: call_state,
          call_uuid: aLegUuid,
          b_leg_uuid: resolvedBLegUuid,
          caller_number: aLegData?.caller_number || "",
          direction: __getDirection(
            aLegData,
            call_state === "call-waiting" || call_state === "call-ringing"
              ? "inbound"
              : "",
          ),
          status:
            call_state === "call-waiting"
              ? "waiting"
              : call_state === "call-answered"
                ? "answered"
                : "ringing",
          domain: domain || aLegData?.domain || "",
          forward_type: forwardType || aLegData?.forward_type || "",
          forward_value: forwardValue || aLegData?.forward_value || "",
          call_type: callType,
          did_number: didNumber || aLegData?.did_number || "",
          campaign_type: campaignType || aLegData?.campaign_type || "",
          campaign_name: campaignName || aLegData?.campaign_name || "",
          campaign_uuid: campaignUuid || aLegData?.campaign_uuid || "",
          campaign_number_uuid:
            campaignNumberUuid || aLegData?.campaign_number_uuid || "",
          contact_uuid: contactUuid || aLegData?.contact_uuid || "",
          contact_name: contactName || aLegData?.contact_name || "",
          context_path: contextPath,
          current_context: context,
          forward_name: forwardName || aLegData?.forward_name || "",
          answered_by:
            call_state === "call-answered" && isIvrAnsweredEvent
              ? "IVR"
              : call_state === "call-answered" && (isAIAnsweredEvent || isAIActiveContext)
                ? "AI"
                : undefined,
          agent_extension: visibleAgentExtension,
          agent_name: visibleAgentName,
          agent_status:
            !isAICallRoute || !__isAIActiveContext(context)
              ? call_state === "call-answered"
                ? "Connected"
                : undefined
              : undefined,
          ai_agent_status: aiAgentStatus || undefined,
          ...timingFields,
        });
      }
    }
  }

  if (aLegUuid) {
    let aLegData = aLegMap.get(aLegUuid);
    if (aLegData?.call_type === "outbound" && event.type === "CHANNEL_ANSWER") {
      const timingFields = __setAnsweredTime(aLegUuid);
      const resolvedOtherLegUuid =
        __getEventValue(event, "Other-Leg-Unique-ID") ||
        __findTrackedOtherLegUuid(aLegUuid, aLegData) ||
        (callUuid !== aLegUuid ? callUuid : "") ||
        __getEventValue(event, "variable_sip_h_X-cid") ||
        callUuid;
      if (
        aLegData &&
        resolvedOtherLegUuid &&
        resolvedOtherLegUuid !== aLegUuid &&
        aLegData.other_leg_uuid !== resolvedOtherLegUuid
      ) {
        aLegData = { ...aLegData, other_leg_uuid: resolvedOtherLegUuid };
        aLegMap.set(aLegUuid, aLegData);
      }
      const campaignUuid = __getCampaignUuidFromEvent(event);
      const domain = __resolveEventDomain(event, aLegData?.domain || "");
      let forwardType = __getEventValue(event, "variable_sip_h_X-ForwardType")
        || __getEventValue(event, "variable_sip_h_x-forwardtype")
        || __getEventValue(event, "variable_forward_type")
        || aLegData?.forward_type
        || "";
      let forwardValue = __getEventValue(event, "variable_sip_h_X-ForwardValue")
        || __getEventValue(event, "variable_sip_h_x-forwardvalue")
        || __getEventValue(event, "variable_forward_value")
        || aLegData?.forward_value
        || "";
      ({ forwardType, forwardValue } = __preserveTrackedCampaignRouting(
        forwardType,
        forwardValue,
        aLegData?.forward_type,
        aLegData?.forward_value,
        campaignUuid,
      ));
      const didNumber = __getDidNumberFromEvent(event)
        || aLegData?.did_number
        || "";
      const contactUuid = __getContactUuidFromEvent(event)
        || aLegData?.contact_uuid
        || "";
      const contactName = __getContactNameFromEvent(event)
        || aLegData?.contact_name
        || "";
      const campaignType = __getCampaignTypeFromEvent(event)
        || aLegData?.campaign_type
        || "";
      const campaignName = __getCampaignNameFromEvent(event)
        || aLegData?.campaign_name
        || "";
      const campaignNumberUuid = __getCampaignNumberUuidFromEvent(event)
        || aLegData?.campaign_number_uuid
        || "";
      const sipCallId =
        __sipCallId(
          __getEventValue(event, "variable_sip_h_X-cid") ||
          __getEventValue(event, "variable_sip_call_id") ||
          __getEventValue(event, "sip_call_id"),
        ) || "";
      const agentExtension = __getAgentExtensionFromEvent(event);
      const agentName = __getAgentNameFromEvent(event);
      if (
        agentExtension !== aLegData.agent_extension ||
        agentName !== aLegData.agent_name
      ) {
        aLegMap.set(aLegUuid, {
          ...aLegData,
          agent_extension: agentExtension,
          agent_name: agentName,
        });
      }
      const currentContext =
        aLegData?.context_path?.[aLegData.context_path.length - 1] || "";
      const isAICallRoute = __isAICallRoute(
        currentContext,
        forwardType,
        aLegData,
      );
      const aiAgentStatus = isAICallRoute
        ? __resolveAIAgentStatus(currentContext, aLegData)
        : undefined;

      console.log(
        `CHANNEL_ANSWER outbound answered a_leg=${aLegUuid} b_leg=${resolvedOtherLegUuid}`,
      );

      NatsController.publishCallcenterEvents({
        type: "call-answered",
        call_uuid: aLegUuid,
        b_leg_uuid: resolvedOtherLegUuid,
        caller_number: aLegData?.caller_number || "",
        called_number: aLegData?.called_number || "",
        direction: __getDirection(aLegData, "outbound"),
        call_type: "outbound",
        domain,
        accountcode: aLegData?.accountcode || "",
        fsServer: event.fsServer || fsServer,
        forward_type: forwardType,
        forward_value: forwardValue,
        did_number: didNumber,
        campaign_type: campaignType,
        campaign_name: campaignName,
        campaign_uuid: campaignUuid,
        campaign_number_uuid: campaignNumberUuid,
        contact_uuid: contactUuid,
        contact_name: contactName,
        context_path: aLegData?.context_path || [],
        current_context: currentContext,
        agent_name: agentName,
        agent_extension: agentExtension,
        ai_agent_status: aiAgentStatus,
        status: "answered",
        ...timingFields,
      });

      NatsController.publishCallcenterEvents({
        type: "call-bridge",
        call_uuid: aLegUuid,
        b_leg_uuid: resolvedOtherLegUuid,
        sip_call_id: sipCallId,
        caller_number: aLegData?.caller_number || "",
        called_number: aLegData?.called_number || "",
        direction: __getDirection(aLegData, "outbound"),
        answered_by: agentExtension,
        call_type: "outbound",
        domain,
        accountcode: aLegData?.accountcode || "",
        fsServer: event.fsServer || fsServer,
        forward_type: forwardType,
        forward_value: forwardValue,
        forward_name: aLegData?.forward_name || __getForwardName(event) || "",
        did_number: didNumber,
        campaign_type: campaignType,
        campaign_name: campaignName,
        campaign_uuid: campaignUuid,
        campaign_number_uuid: campaignNumberUuid,
        contact_uuid: contactUuid,
        contact_name: contactName,
        agent_extension: agentExtension,
        agent_name: agentName,
        ai_agent_status: aiAgentStatus,
        status: "answered",
        ...timingFields,
      });
    }
  }
};

const __getEventInfo = (event) => {
  const dialPrefix = __getEventValue(event, "variable_dial_prefix");
  const rawCallerUser = __getName(__getEventValue(event, "Caller-Username"));
  const rawCalledUser = __getName(
    __getEventValue(event, "Other-Leg-Destination-Number"),
  );
  const calledReceived = __getEventValue(event, "variable_call_received");

  // Remove dial prefix from caller and called numbers only when calledReceived == "Y"
  let callerUser = rawCallerUser;
  let calledUser = rawCalledUser;

  if (calledReceived === "Y") {
    callerUser =
      dialPrefix && rawCallerUser && rawCallerUser.startsWith(dialPrefix)
        ? rawCallerUser.substring(dialPrefix.length)
        : rawCallerUser;

    calledUser =
      dialPrefix && rawCalledUser && rawCalledUser.startsWith(dialPrefix)
        ? rawCalledUser.substring(dialPrefix.length)
        : rawCalledUser;
  }

  // Prefer the globally propagated X-cid for correlation; fall back to the SIP Call-ID only when X-cid is missing.
  const sipCallIdValue =
    __getEventValue(event, "variable_sip_h_X-cid") ||
    __getEventValue(event, "sip_h_X-cid") ||
    __getEventValue(event, "variable_sip_call_id") ||
    __getEventValue(event, "sip_call_id");

  return {
    eventType: event.type,
    calledchannelName: __getEventValue(event, "Other-Leg-Channel-Name"),
    callerchannelName: __getEventValue(event, "Channel-Name"),
    calledUniqueId: __getEventValue(event, "Other-Leg-Unique-ID"),
    callerUniqueId: __getEventValue(event, "Unique-ID"),
    xCid: __getXCid(event),
    sipCallId: __sipCallId(sipCallIdValue),
    calledDialed: __getEventValue(event, "variable_call_dialed"),
    calledReceived: calledReceived,
    dialprefix: dialPrefix,
    callerUser: callerUser,
    calledUser: calledUser,
    domain: __resolveEventDomain(event),
    company_uuid: __resolveEventCompanyUuid(event),
    accountcode: __resolveEventAccountcode(event),
    action: __getEventValue(event, "Action"),
    memberUniqueId: __getEventValue(event, "Conference-Name"),
    confId: __getEventValue(event, "Caller-Unique-ID-Name"),
    forwardType:
      __getEventValue(event, "variable_forward_type") ||
      __getEventValue(event, "variable_sip_h_X-ForwardType"),
  };
};

// MCM_CONF_MEMBER_CONTROL:browser-number-learn
// A browser phone's leg is named after its random contact, and conference
// events carry no channel variables - so the extension it was dialled as
// (dialed_user, e.g. "8706_web") is asked of the switch once, when the member
// joins, and remembered by leg uuid for that member's later events.
const browserContactNumbers = new Map<string, string>();
const __learnBrowserContactNumber = async (event) => {
  if (__getEventValue(event, "Action") !== "add-member") {
    return;
  }
  const channelName = String(__getEventValue(event, "Channel-Name") || "");
  const uniqueId = String(__getEventValue(event, "Unique-ID") || "").trim();
  if (!uniqueId || !/@[^@]*\.invalid$/i.test(channelName) || browserContactNumbers.has(uniqueId)) {
    return;
  }
  for (const variable of ["dialed_user", "callee_id_number"]) {
    const value = String(
      (await ESLController.api("uuid_getvar", `${uniqueId} ${variable}`, event.fsServer || fsServer)) || "",
    )
      .trim()
      .replace(/_web$|_hw$/, "");
    if (/^[0-9]{2,8}$/.test(value)) {
      if (browserContactNumbers.size > 5000) {
        browserContactNumbers.clear();
      }
      browserContactNumbers.set(uniqueId, value);
      console.log(`[browser-contact-number] ${uniqueId} is ext ${value} (${variable})`);
      return;
    }
  }
  console.log(`[browser-contact-number] ${uniqueId}: no extension found for ${channelName}`);
};

// MCM_CONF_MEMBER_CONTROL:member-facts
// Facts about a member that conference events do not carry, asked of the
// switch once when they join: who added them (mcm_conf_added_by, set by the
// add or merge that brought them in) and, for a browser phone, the Call-ID of
// the leg the switch sent to that browser - the id the phone itself knows.
const conferenceAddedBy = new Map<string, string>();
const browserContactSipIds = new Map<string, string>();
const __switchVar = async (uniqueId: string, variable: string, targetFsServer?: string) => {
  const value = String(
    (await ESLController.api("uuid_getvar", `${uniqueId} ${variable}`, targetFsServer || fsServer)) || "",
  ).trim();
  return value === "_undef_" || /^-ERR/i.test(value) ? "" : value;
};
const __learnConferenceMemberFacts = async (event) => {
  if (__getEventValue(event, "Action") !== "add-member") {
    return;
  }
  const uniqueId = String(__getEventValue(event, "Unique-ID") || "").trim();
  if (!uniqueId) {
    return;
  }
  if (conferenceAddedBy.size > 5000) conferenceAddedBy.clear();
  if (browserContactSipIds.size > 5000) browserContactSipIds.clear();
  const addedBy = __normalizeUser(await __switchVar(uniqueId, "mcm_conf_added_by", event.fsServer));
  if (/^[0-9A-Za-z_.-]{1,32}$/.test(addedBy)) {
    conferenceAddedBy.set(uniqueId, addedBy);
  }
  const channelName = String(__getEventValue(event, "Channel-Name") || "");
  if (browserContactSipIds.has(uniqueId)) {
    return;
  }
  // The phone's own leg: the member itself when the browser leg was moved in,
  // or - when the conference dialled the person (loopback/<ext>-a) - the leg
  // bridged to the other half of that loopback.
  let phoneLeg = "";
  if (/@[^@]*\.invalid$/i.test(channelName)) {
    phoneLeg = uniqueId;
  } else if (/^loopback\//i.test(channelName)) {
    const otherHalf = await __switchVar(uniqueId, "other_loopback_leg_uuid", event.fsServer);
    if (otherHalf) {
      phoneLeg =
        (await __switchVar(otherHalf, "bridge_uuid", event.fsServer)) ||
        (await __switchVar(otherHalf, "signal_bond", event.fsServer));
    }
  }
  if (!/^[0-9a-f-]{36}$/i.test(phoneLeg)) {
    return;
  }
  const sipCallId = await __switchVar(phoneLeg, "sip_call_id", event.fsServer);
  if (/^[A-Za-z0-9@._:+-]{6,128}$/.test(sipCallId)) {
    browserContactSipIds.set(uniqueId, sipCallId);
  }
};

const __getMemberInfo = (event) => {
  const dialPrefixes = ["77701", "77705"]; // List of dial prefixes to remove
  const rawUserName = __getConfMemberName(
    __getEventValue(event, "Channel-Name"),
  );
  const channelName = __getEventValue(event, "Channel-Name");
  const conferenceDomain = __getEventValue(event, "Conference-Domain");

  // Remove dial prefix from userName if present (check all prefixes)
  let userName = rawUserName;
  if (rawUserName) {
    for (const prefix of dialPrefixes) {
      if (rawUserName.startsWith(prefix)) {
        userName = rawUserName.substring(prefix.length);
        break;
      }
    }
  }

  // MCM_CONF_MEMBER_CONTROL:browser-member-number - a browser phone's channel is named after its random contact
  // (abc123@abc123.invalid), which says nothing about who it is. The switch
  // dialled that leg as the user's extension, so name the member by that.
  const isBrowserContactChannel = /@[^@]*\.invalid$/i.test(String(channelName || ""));
  if (isBrowserContactChannel) {
    const dialedUser = String(
      browserContactNumbers.get(String(__getEventValue(event, "Unique-ID") || "").trim()) || // MCM_CONF_MEMBER_CONTROL:browser-number-use
      __firstEventValue(event, ["variable_dialed_user", "variable_user_name"]) || "",
    )
      .trim()
      .replace(/_web$|_hw$/, "");
    if (/^[0-9A-Za-z*#+_.-]{1,32}$/.test(dialedUser)) {
      userName = dialedUser;
    }
  }

  // Extract domain from channelName if Conference-Domain is 'cluecon.com'
  let domain = conferenceDomain;
  if (
    conferenceDomain === "cluecon.com" &&
    channelName &&
    channelName.includes("@")
  ) {
    const domainFromChannel = channelName.split("@")[1];
    if (domainFromChannel) {
      domain = domainFromChannel;
    }
  }
  // MCM_CONF_MEMBER_CONTROL:browser-member-domain - never take a browser contact's fake host as the tenant
  if (isBrowserContactChannel && /\.invalid$/i.test(String(domain || ""))) {
    domain =
      __firstEventValue(event, ["variable_dialed_domain", "variable_domain_name"]) ||
      conferenceDomain;
  }

  return {
    eventType: event.type,
    channelName: channelName,
    uniqueId: __getEventValue(event, "Unique-ID"),
    memberId: __firstEventValue(event, [
      "Member-ID",
      "Conference-Member-ID",
      "Member-ID-Number",
      "Conference-Member-ID-Number",
      "variable_conference_member_id",
    ]),
    userName: userName,
    userNumber: userName,
    displayName: "",
    domain: domain,
    action: __getEventValue(event, "Action"),
    confId: __getEventValue(event, "Conference-Name"),
    xCid: __getXCid(event),
    sipCallId: __sipCallId(
      __getEventValue(event, "variable_sip_h_X-cid") ||
      __getEventValue(event, "variable_sip_call_id") ||
      __getEventValue(event, "sip_call_id")
    ),
    fsServer: event.fsServer,
  };
};

const __getConfMemberName = (channelName) => {
  if (channelName) {
    if (channelName.includes("loopback")) {
      const arr2 = channelName.split("/");
      const name = arr2[1].split("-");
      return name[0];
    } else {
      const arr = channelName.split("@");
      const name = arr[0].split("/");
      if (name[2].includes("_")) {
        const name1 = name[2].split("_");
        return name1[0];
      } else {
        return name[2];
      }
    }
  } else {
    return null;
  }
};

const __getName = (channelName) => {
  if (channelName) {
    if (channelName.includes("_")) {
      const name = channelName.split("_");
      return name[0];
    } else {
      return channelName;
    }
  } else {
    return null;
  }
};

const __sipCallId = (sipCallId) => {
  if (sipCallId) {
    if (sipCallId.includes("@")) {
      return sipCallId.split("@")[0];
    } else {
      return sipCallId;
    }
  } else {
    return null;
  }
};

const __getXCid = (event) =>
  __sipCallId(__getEventValue(event, "variable_sip_h_X-cid")) || "";

const __getEventValue = (event, field) => {
  let headers = event.headers || [];
  for (let i = 0; i < headers.length; i++) {
    let hdr = headers[i];
    if (hdr.name === field) {
      return hdr.value;
    }
  }
  return null;
};

const __mergeSameSpeakerText = (transcriptData) => {
  if (!transcriptData || transcriptData.length === 0) {
    return transcriptData;
  }

  const merged = [];
  let currentEntry = { ...transcriptData[0] };

  for (let i = 1; i < transcriptData.length; i++) {
    const currentItem = transcriptData[i];

    // If same speaker, merge the text
    if (currentItem.speaker === currentEntry.speaker) {
      currentEntry.text += " " + currentItem.text;
      currentEntry.end_time = currentItem.end_time; // Update end time to the latest
    } else {
      // Different speaker, push current entry and start new one
      merged.push(currentEntry);
      currentEntry = { ...currentItem };
    }
  }

  // Don't forget to push the last entry
  merged.push(currentEntry);

  return merged;
};

const __countWords = (text: string): number => {
  const normalized = String(text || "").trim();
  if (!normalized) {
    return 0;
  }
  return normalized.split(/\s+/).filter(Boolean).length;
};

const __buildSpeakerWordCounts = (transcriptData): Record<string, number> => {
  const countsMap: Record<string, number> = {};

  for (const item of transcriptData || []) {
    const wordCount = __countWords(item?.text || "");
    if (!wordCount) {
      continue;
    }

    const speakerKey =
      String(item?.speaker || "").trim() ||
      String(item?.speakerIndex ?? "").trim() ||
      "unknown";

    countsMap[speakerKey] = (countsMap[speakerKey] || 0) + wordCount;
  }

  return countsMap;
};

const NOT_ENOUGH_DATA_MESSAGE = "Not enough data!";
const EMPTY_SENTIMENT_SCORES = {
  positive: 0,
  neutral: 0,
  negative: 0,
};

const __normalizeSipCallId = (sipCallId: any): string => {
  return String(sipCallId || "").trim();
};

const __pruneTranscriptFinalizationState = () => {
  const now = Date.now();
  for (const [sipCallId, snapshot] of transcriptFinalizationState.entries()) {
    if (now - snapshot.updatedAt > transcriptFinalizationStateTtlMs) {
      transcriptFinalizationState.delete(sipCallId);
    }
  }
};

const __beginTranscriptFinalization = (sipCallId: any): boolean => {
  const normalizedSipCallId = __normalizeSipCallId(sipCallId);
  if (!normalizedSipCallId) {
    return true;
  }

  __pruneTranscriptFinalizationState();

  const existing = transcriptFinalizationState.get(normalizedSipCallId);
  if (existing) {
    console.log(
      `Skipping transcript finalization duplicate for sipCallId=${normalizedSipCallId} state=${existing.state}`,
    );
    return false;
  }

  transcriptFinalizationState.set(normalizedSipCallId, {
    state: "in_progress",
    updatedAt: Date.now(),
  });
  return true;
};

const __completeTranscriptFinalization = (sipCallId: any) => {
  const normalizedSipCallId = __normalizeSipCallId(sipCallId);
  if (!normalizedSipCallId) {
    return;
  }

  transcriptFinalizationState.set(normalizedSipCallId, {
    state: "done",
    updatedAt: Date.now(),
  });
};

const __resetTranscriptFinalization = (sipCallId: any) => {
  const normalizedSipCallId = __normalizeSipCallId(sipCallId);
  if (!normalizedSipCallId) {
    return;
  }

  transcriptFinalizationState.delete(normalizedSipCallId);
};

const __saveTranscriptFile = async (
  sipCallId,
  finalMeta: {
    callUUID?: string;
    callerUniqueId?: string;
    calledUniqueId?: string;
  } = {},
) => {
  if (!__beginTranscriptFinalization(sipCallId)) {
    return;
  }

  try {
    const rawData = await __getTranscriptFile(sipCallId);

    if (rawData.length > 0) {
      // Merge consecutive messages from same speaker
      const mergedData = __mergeSameSpeakerText(rawData);
      const summaryText = NOT_ENOUGH_DATA_MESSAGE;
      const resolvedSentimentLabel = NOT_ENOUGH_DATA_MESSAGE;
      const resolvedSentimentScorePercent = 0;
      const resolvedSentimentScores = { ...EMPTY_SENTIMENT_SCORES };
      const resolvedLanguage = {
        name: "",
        code: "",
        confidence: 0,
      };
      const resolvedCsat = {
        score: null,
        label: "",
        reason: "",
      };
      const resolvedKeywords = "";
      const resolvedIntent = "unknown";
      const resolvedIntentConfidence = 0;
      const agentUser = mergedData[0];
      const transcriptMetaRow = mergedData.find(
        (row) => row?.company_uuid || row?.companyUuid || row?.accountcode || row?.accountCode,
      ) || {};
      const resolvedAccountcode =
        transcriptMetaRow.company_uuid ||
        transcriptMetaRow.companyUuid ||
        transcriptMetaRow.accountcode ||
        transcriptMetaRow.accountCode ||
        "";

      const filename = `${agentUser.calledUniqueId}_transcript.json`;
      const filepath = path.resolve(
        __dirname,
        process.env.TRANSCRIPTPATH,
        filename,
      );

      const data = {
        speaker: rawData,
        speaker_word: JSON.stringify({
          speaker_word: __buildSpeakerWordCounts(rawData),
        }),
        summary: summaryText,
        sentiment: resolvedSentimentLabel || "",
        sentiment_score: resolvedSentimentScorePercent,
        sentiment_scores: resolvedSentimentScores,
        language: resolvedLanguage,
        csat: resolvedCsat,
        keywords: resolvedKeywords,
        intent: resolvedIntent,
        intent_confidence: resolvedIntentConfidence,
      };

      try {
        await fs.writeFile(filepath, JSON.stringify(data, null, 2));
        console.log("Transcript saved at:", filepath);
      } catch (err) {
        console.error("Failed to write transcript file:", err);
        throw err;
      }

      try {
        const callbackUrl = process.env.CALLBACK_URL || "";
        const jwtSecret = process.env.JWT_SECRET_KEY || "";
        const callbackPayload = {
          type: "transcript",
          sipcallID: sipCallId,
          uuid: finalMeta.callUUID || agentUser.calledUniqueId || agentUser.callId || "",
          transcriptedFile: filename,
          accountcode: resolvedAccountcode || "",
          callback: callbackUrl,
          mediaUrl: process.env.MEDIA_URL || "",
          domain: agentUser?.domain || "",
          dbName: __resolveTranscriptRetryDbName(agentUser?.domain || ""),
        };

        if (callbackUrl && jwtSecret) {

          const jwtToken = jwt.sign({ username: "asr" }, jwtSecret, {
            algorithm: "HS256", expiresIn: "1d",
          },
          );

          const callbackResponse = await fetch(callbackUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${jwtToken}`,
            },
            body: JSON.stringify(callbackPayload),
          });

          const callbackBody = await callbackResponse.text();
          let decodedBody: any = { raw: callbackBody };
          try {
            decodedBody = callbackBody ? JSON.parse(callbackBody) : {};
          } catch {
            // Keep raw body fallback
          }

          if (!callbackResponse.ok) {
            console.error(
              `__saveTranscriptFile callback failed status=${callbackResponse.status} url=${callbackUrl} body=${callbackBody}`,
            );
            await __queueTranscriptRetryPayload(callbackPayload);
          } else {
            console.log("__saveTranscriptFile callback response:", decodedBody);
          }
        } else {
          console.warn(
            `__saveTranscriptFile callback skipped callback_url=${callbackUrl ? "set" : "missing"} jwt_secret=${jwtSecret ? "set" : "missing"}`,
          );
          await __queueTranscriptRetryPayload(callbackPayload);
        }
      } catch (err) {
        console.error("__saveTranscriptFile callback failure:", err?.message || err);
        const callbackUrl = process.env.CALLBACK_URL || "";
        await __queueTranscriptRetryPayload({
          type: "transcript",
          sipcallID: sipCallId,
          uuid: finalMeta.callUUID || agentUser.calledUniqueId || agentUser.callId || "",
          transcriptedFile: filename,
          accountcode: resolvedAccountcode || "",
          callback: callbackUrl,
          mediaUrl: process.env.MEDIA_URL || "",
          domain: agentUser?.domain || "",
          dbName: __resolveTranscriptRetryDbName(agentUser?.domain || ""),
        });
      }
    } else {
      __resetTranscriptFinalization(sipCallId);
      return;
    }

    __completeTranscriptFinalization(sipCallId);
  } catch (err) {
    __resetTranscriptFinalization(sipCallId);
    throw err;
  }
};

const __hasTranscriptState = (sipCallId) => {
  if (!sipCallId) {
    return false;
  }

  try {
    return store
      .getState()
      .transcription.some((item) => item.sipCallId === sipCallId);
  } catch (err) {
    console.error("Error checking transcript state:", err.message);
    return false;
  }
};

const __getTranscriptFile = async (sipCallId) => {
  try {
    const stateTranscription = store
      .getState()
      .transcription.filter((item) => item.sipCallId === sipCallId);

    if (stateTranscription.length > 0) {
      return stateTranscription;
    }
  } catch (err) {
    console.error("Error reading transcript state:", err.message);
  }

  try {
    const filedata = await fs.readFile(transcriptionDbPath, "utf8");
    const json = JSON.parse(filedata);

    if (Array.isArray(json.Transcription)) {
      return json.Transcription.filter((item) => item.sipCallId === sipCallId);
    }
  } catch (err) {
    if (err?.code !== "ENOENT") {
      console.error(
        "Error reading transcript file:",
        transcriptionDbPath,
        err.message,
      );
    }
  }

  return [];
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));


