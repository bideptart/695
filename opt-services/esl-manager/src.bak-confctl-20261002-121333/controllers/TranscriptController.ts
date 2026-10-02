/*
 * Transcription Controller - optimized for low latency and duplicate-safe
 * final transcript handling.
 */

import { createClient, LiveTranscriptionEvents } from "@deepgram/sdk";
import { NatsController } from "./NatsController";
import { ESLController, fsServer } from "./ESLController";
import {
  AzureTranscriptController,
  hasAzureTranscription,
  hasAzureReceivedAudio,
  closeAzureTranscription,
} from "./AzureTranscriptController";
import { addTranscription, store } from "../store";
import {
  cleanupSpeakerTracking,
  registerCallParticipants,
  resolveSpeakerIdentity,
} from "../utils/speakerIdentity";
import { resolveCallTiming } from "../utils/callTiming";

let vad: any = null;
try {
  const VAD = require("node-vad");
  vad = new VAD(VAD.Mode.AGGRESSIVE);
} catch (err) {
  console.warn("node-vad not available, VAD processing disabled:", err.message);
}

const dispatch = store.dispatch;
const deepgramClient = createClient(process.env.DEEPGRAM_API_KEY);
let callIds = [];
const conferenceStreams = new Map<string, Set<string>>();

// Transcript buffer to prevent duplicate final results
let transcriptBuffer = new Map(); // Map<callUuid, {lastFinal: string, timestamp: number}>

// Transcription provider configuration
const transcriptionProvider = (process.env.TRANSCRIPTION_PROVIDER || "")
  .trim()
  .toLowerCase() || "deepgram";

/**
 * Extract speaker tag from provider-specific response
 * Deepgram: response.channel.alternatives[0].metadata?.speaker_tag || response.channel_index
 * Azure: response.privResult.Metadata?.Speakers || undefined
 */
const _extractSpeakerTag = (
  data,
  provider = transcriptionProvider,
): string | null => {
  try {
    if (provider === "deepgram") {
      // Try metadata speaker_tag first, fallback to channel_index
      const speakerTag = data.channel?.alternatives?.[0]?.metadata?.speaker_tag;
      if (speakerTag !== undefined && speakerTag !== null) {
        return String(speakerTag);
      }
      // Fallback: use channel index as speaker identifier
      if (
        data.channel_index !== undefined &&
        Array.isArray(data.channel_index)
      ) {
        return String(data.channel_index[0]); // First element is the speaker index
      }
      return null;
    } else if (provider === "azure") {
      // Azure speaker diarization metadata
      // Structure may vary: check privResult.Metadata.Speakers or similar
      const speakers = data.privResult?.Metadata?.Speakers;
      if (speakers && Array.isArray(speakers) && speakers.length > 0) {
        // Return first identified speaker index
        return String(speakers[0]);
      }
      return null;
    }
  } catch (err) {
    console.error("Error extracting speaker tag:", err.message);
  }
  return null;
};

// Utility function to extract common identifiers from Deepgram response
const extractDeepgramIdentifiers = (data) => {
  return {
    is_final: data.is_final,
    start: data.start,
    duration: data.duration,
    channel_index: data.channel_index,
    request_id: data.metadata?.request_id,
    speech_final: data.speech_final,
    type: data.type,
    transcript: data.channel?.alternatives?.[0]?.transcript || "",
    words_count: data.channel?.alternatives?.[0]?.words?.length || 0,
    utterance_end: data.utterance_end,
  };
};

const _decodeMaybeUriComponent = (value: any): string => {
  const normalizedValue = String(value || "").trim();
  if (!normalizedValue) {
    return "";
  }

  try {
    return decodeURIComponent(normalizedValue);
  } catch (_err) {
    return normalizedValue;
  }
};

const _parseAnsweredTime = (value: any): number => {
  const normalizedValue = String(value || "").trim();
  if (!normalizedValue) {
    return 0;
  }

  const parsed = Date.parse(normalizedValue);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const closeDeepgramSession = (callId: string, pauseStream = true) => {
  if (!callId) {
    return false;
  }

  if (pauseStream) {
    ESLController.event({
      command: `uuid_audio_stream ${callId} pause`,
      fsServer: process.env.FSSERVER,
    });
  }

  const deepgram = callIds[callId];
  if (!deepgram) {
    return false;
  }

  try {
    if (deepgram.getReadyState?.() === 1) {
      deepgram.requestClose();
    } else {
      deepgram.getConnection?.()?.close?.();
    }
  } catch (err) {
    console.error(
      `Failed closing Deepgram session for ${callId}:`,
      err.message,
    );
  }

  delete callIds[callId];
  return true;
};

const pauseTranscriptionSession = (callId: string) => {
  if (!callId) {
    return false;
  }

  ESLController.event({
    command: `uuid_audio_stream ${callId} pause`,
    fsServer: process.env.FSSERVER,
  });

  return true;
};

const stopTranscriptionStream = (callId: string) => {
  if (!callId) {
    return false;
  }

  ESLController.event({
    command: `uuid_audio_stream ${callId} stop`,
    fsServer: process.env.FSSERVER,
  });

  return true;
};

export class TranscriptController {
  private static _resolveTranscriptionTargets(state, data: any) {
    const call = TranscriptController._findCallByIdentifier(state, data);
    const sipCallId = data?.sipCallId || call?.sipCallId || "";
    const ids = new Set<string>();

    const addId = (value: any) => {
      const normalized = String(value || "").trim();
      if (normalized) {
        ids.add(normalized);
      }
    };

    addId(data?.callerUniqueId);
    addId(data?.calledUniqueId);
    addId(call?.callerUniqueId);
    addId(call?.calledUniqueId);

    if (sipCallId) {
      const transcriptRows = state?.transcription || [];
      transcriptRows.forEach((row) => {
        if (row?.sipCallId === sipCallId) {
          addId(row?.callId);
          addId(row?.calledUniqueId);
        }
      });
    }

    return {
      sipCallId,
      call,
      ids: Array.from(ids),
    };
  }

  public static hasActiveTranscription(data) {
    const state = store.getState();
    const targets = TranscriptController._resolveTranscriptionTargets(state, data);
    if (targets.ids.length === 0) {
      return false;
    }

    const isAzure = (process.env.TRANSCRIPTION_PROVIDER || "").trim().toLowerCase() === "azure";
    if (isAzure) {
      return targets.ids.some((id) => hasAzureTranscription(id));
    }

    return targets.ids.some((id) => Boolean(callIds[id]));
  }

  public static async connection(ws) {
    let deepgram;
    let uuid;
    let user;
    let domain;
    let webuser;

    ws.on("message", async function incoming(message) {
      if (isJsonString(message)) {
        const json = JSON.parse(message);
        console.log("TranscriptController ~ incoming ~ json:", json);
        uuid = json["callUuid"];
        user = json["user"];
        domain = json["domain"];
        webuser = json["webuser"];
        deepgram = callIds[uuid];
      } else if (deepgram) {
        if (deepgram.getReadyState() === 1 /* OPEN */) {
          //  console.log("socket: data sent to deepgram");

          // For faster transcription, we can bypass VAD processing
          // VAD processing can add latency - disable for ultra-low latency requirements
          const enableVAD = process.env.ENABLE_VAD === "true" && vad !== null;

          if (enableVAD && vad) {
            try {
              const result = await vad.processAudio(message, 16000); // sample rate 16kHz
              if (result === vad.constructor.Event.VOICE) {
                deepgram.send(message); // send only if voice detected
              } else {
                // console.log("Silent packet skipped");
              }
            } catch (err) {
              // console.error("VAD error:", err);
              // Fallback to sending without VAD if there's an error
              deepgram.send(message);
            }
          } else {
            // Send all audio data without VAD processing for fastest transcription
            deepgram.send(message);
          }
        }

        // else if (deepgram.getReadyState() === 3) {
        //   console.log("socket: data couldn't be sent to deepgram");
        //   console.log("socket: retrying connection to deepgram");
        //   /* Attempt to reopen the Deepgram connection */
        //   deepgram.requestClose();
        //   // deepgram = _setupDeepgram(user, domain, webuser, "", "", "");
        // } else {
        //   console.log("socket: data couldn't be sent to deepgram");
        // }
      }

      // wstream.write(message);
    });

    ws.on("close", (event) => {
      console.log("socket: client disconnected", event);
      const deepgram = callIds[uuid];

      if (deepgram) {
        if (deepgram.getReadyState?.() === 1) {
          deepgram.requestClose();
          console.log("Closed deepgram for call:", uuid);
        } else {
          deepgram.getConnection()?.close();
          console.log("Closed deepgram for call:", uuid);
        }

        delete callIds[uuid];
      }
    });
  }

  public static async setupDeepgram(
    callId,
    user,
    domain,
    webuser,
    sipCallId,
    calledUniqueId,
    requestId = "",
    _sentimentMonitoringEnabled = false,
    companyUuid = "",
    accountcode = "",
  ) {
    console.log("=== TRANSCRIPT SETUP ===");
    console.log("sipCallId:", sipCallId);
    console.log("callId:", callId);
    console.log("user:", user);
    console.log("webuser:", webuser);
    console.log("calledUniqueId:", calledUniqueId);
    console.log("=======================");

    return new Promise<void>(async (resolve, reject) => {
      let deepgram = _setupDeepgram(
        user,
        domain,
        webuser,
        callId,
        sipCallId,
        calledUniqueId,
        requestId,
        companyUuid,
        accountcode,
      );

      for (let i = 0; i < 100; i++) {
        if (deepgram.getReadyState() === 1 /* OPEN */) {
          callIds[callId] = deepgram;
          resolve();
          break;
        } else if (
          deepgram.getReadyState() >= 2 /* 2 = CLOSING, 3 = CLOSED */
        ) {
          deepgram.requestClose();
          reject();
          break;
        } else if (i === 99) {
          deepgram.requestClose();
          reject();
        }
        await sleep(2000);
      }
    });
  }


  public static async deepgramSummarize(req: { text: string }) {
    try {
      const url = `https://api.deepgram.com/v1/read?summarize=true&language=en`;
      const payload = { text: req.text };

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const responseStatus = response.status;
      const responseData = await response.json();

      if (responseStatus === 200) {
        return [{ summary: responseData?.results?.summary?.text }];
      } else {
        return [{ summary: "" }];
      }
    } catch (err) {
      console.error("Failed to call Deepgram:", err.message);
      return [{ summary: "" }];
    }
  }

  public static async deepgramSentiment(req: { text: string }) {
    try {
      const url = `https://api.deepgram.com/v1/read?sentiment=true&language=en`;
      const payload = { text: req.text };

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const responseStatus = response.status;
      const responseData = await response.json();
      if (responseStatus === 200) {
        return [{ sentiment: responseData?.results?.sentiments }];
      } else {
        return [{ sentiment: "" }];
      }
    } catch (err) {
      console.error("Failed to call Deepgram:", err.message);
      return [{ sentiment: "" }];
    }
  }

  public static async startTrans(data) {
    console.log("TranscriptController ~ startTrans ~ data:", data);
    let state = store.getState();

    // Use flexible call identification
    let call = TranscriptController._findCallByIdentifier(state, data);
    console.log("TranscriptController ~ startTrans ~ call:", call);

    if (!call) {
      /* This NATS event can arrive before CHANNEL_BRIDGE has finished being
         written into the store - a real, if brief, race, not a reason to make
         every call (the common case, where the call is already there) wait a
         flat 3 seconds before transcription can even begin looking for it.
         Poll on a short interval instead, so the wait is only ever as long as
         the store genuinely takes to catch up - typically well under 500ms,
         worst case the same 2s ceiling the old fixed retry could take anyway. */
      const pollIntervalMs = 250;
      const maxWaitMs = 2000;
      for (let waited = 0; waited < maxWaitMs && !call; waited += pollIntervalMs) {
        await sleep(pollIntervalMs);
        state = store.getState();
        call = TranscriptController._findCallByIdentifier(state, data);
      }
      console.log("TranscriptController ~ startTrans ~ call after retry:", call);
      if (!call) {
        console.warn("startTrans: Call not found. Searched with:", {
          sipCallId: data.sipCallId,
          callerUniqueId: data.callerUniqueId,
          calledUniqueId: data.calledUniqueId,
          confId: data.confId,
        });
        return;
      }
    }

    const sipCallId = call.sipCallId;
    const callerUniqueId = call.callerUniqueId;
    const calledUniqueId = call.calledUniqueId;
    const callerUser = String(call.callerUser || "").trim();
    const calledUser = String(call.calledUser || "").trim();
    const domain = String(data.domain || call.domain || "").trim();
    const calledReceived = call.calledReceived;
    const calledDialed = call.calledDialed;
    const callDirection =
      data.direction ||
      call.direction ||
      (calledDialed === "Y"
        ? "outbound"
        : calledReceived === "Y"
          ? "inbound"
          : "outbound");
    const isOutbound =
      data.call_dialed === "Y" ||
      calledDialed === "Y" ||
      call.call_type === "outbound" ||
      callDirection === "outbound";
    let user = callerUser;

    if (calledReceived === "Y") {
      user = calledUser;
    }

    // Extract agent information with web override capability
    const callerAgentInfo = TranscriptController._extractAgentInfo(
      {
        cc_agent: call.cc_agent,
        agent_name: call.agent_name,
        agent_extension: call.agent_extension,
      },
      data,
    );

    // Store agent info in call for later use in speaker tagging
    // const taggedSpeakers = TranscriptController._tagSpeaker(
    //   callerAgentInfo,
    //   { agentName: "", agentExtension: "", role: "Unknown" },
    //   callDirection,
    //   data,
    // );

    const resolvedAgentName = _decodeMaybeUriComponent(
      data.agent_name || call.agent_name || callerAgentInfo.agentName || "",
    );
    const resolvedAgentExtension =
      String(
        data.agent_extension ||
        call.agent_extension ||
        callerAgentInfo.agentExtension ||
        "",
      ).trim();
    const resolvedContactName =
      _decodeMaybeUriComponent(
        data.contact_name || call.contact_name || "Unknown Contact",
      ) || "Unknown Contact";
    const resolvedContactNumber = String(
      data.contact_number || data.contact_phone || call.contact_number || "",
    ).trim();

    const roleMapping = TranscriptController._resolveTranscriptLegRoles(
      call,
      data,
      callDirection,
      isOutbound,
      resolvedAgentExtension,
    );
    const agentLegCallId = roleMapping.agentLegCallId;
    const customerLegCallId = roleMapping.customerLegCallId;
    const transcriptRoomUser = String(
      resolvedAgentExtension ||
      data.agent_number ||
      (agentLegCallId === callerUniqueId ? callerUser : calledUser) ||
      calledUser ||
      callerUser ||
      "",
    ).trim();

    registerCallParticipants(sipCallId, [
      {
        callId: agentLegCallId,
        uniqueId: agentLegCallId,
        userName: resolvedAgentName || resolvedAgentExtension || "Agent",
        domain,
        role: "Agent",
        joinedAt: Date.now(),
        number: resolvedAgentExtension,
        extension: resolvedAgentExtension,
      },
      {
        callId: customerLegCallId,
        uniqueId: customerLegCallId,
        userName: resolvedContactName,
        domain,
        role: "Customer",
        joinedAt: Date.now(),
        number: resolvedContactNumber,
        extension: resolvedContactNumber,
      },
    ]);

    console.log("startTrans sipCallId => ", sipCallId);
    console.log("startTrans callerUniqueId => ", callerUniqueId);
    console.log("startTrans calledUniqueId => ", calledUniqueId);
    console.log("startTrans domain => ", domain);
    console.log("startTrans callDirection => ", callDirection);
    console.log("startTrans isOutbound => ", isOutbound);
    console.log("startTrans agentName => ", resolvedAgentName);
    console.log("startTrans contactName => ", resolvedContactName);
    console.log("startTrans contactNumber => ", resolvedContactNumber);

    let setupTranscription;

    const provider = (process.env.TRANSCRIPTION_PROVIDER || "").trim().toLowerCase();
    if (provider === "azure") {
      setupTranscription = AzureTranscriptController.setupAzureSpeech;
    } else if (provider === "deepgram") {
      setupTranscription = TranscriptController.setupDeepgram;
    } else {
      setupTranscription = AzureTranscriptController.setupAzureSpeech;
    }

    const requestId = data.requestId || data.sipCallId || ""; // Capture requestId from incoming NATS request
    const resolvedDomain = String(domain || "").trim();
    const companyUuid = call.company_uuid || call.companyUuid || "";
    const accountcode = call.accountcode || call.accountCode || "";
    const audioStreamStartDelayMs = Math.max(
      0,
      Number(process.env.TRANSCRIPT_AUDIO_STREAM_START_DELAY_MS || 750),
    );
    const audioStreamRetryNoAudioMs = Math.max(
      0,
      Number(process.env.TRANSCRIPT_AUDIO_STREAM_RETRY_NO_AUDIO_MS || 12000),
    );
    const audioStreamRetryStopStartDelayMs = Math.max(
      100,
      Number(process.env.TRANSCRIPT_AUDIO_STREAM_RETRY_STOP_START_DELAY_MS || 300),
    );
    const shouldRetryNoAudioStream =
      provider === "azure" && audioStreamRetryNoAudioMs > 0;
    const sentimentMonitoringEnabled =
      data.sentiment_monitoring ??
      data.sentimentMonitoring ??
      data.monitoring?.sentiment ??
      true;

    const buildAudioStreamArg = (callId: string, webuser: string) =>
      callId +
      " start ws://localhost:5555 mono 16k " +
      JSON.stringify({
        event: "start",
        callUuid: callId,
        sipCallId,
        user: transcriptRoomUser || user,
        domain: resolvedDomain,
        webuser: String(webuser || "").trim(),
      });

    const startAudioStream = (
      callId: string,
      webuser: string,
      delayMs: number,
      label: string,
      isRetry = false,
    ) => {
      const arg = buildAudioStreamArg(callId, webuser);
      console.log(
        `CallController ~ startTrans ~ ${label}${isRetry ? " retry" : ""}:`,
        arg,
      );

      const event = {
        command: "uuid_audio_stream",
        arg,
        fsServer: process.env.FSSERVER,
      };

      console.log(
        `CallController ~ startTrans ~ ${label}${isRetry ? " retry" : ""} delayedMs:`,
        delayMs,
      );
      setTimeout(() => ESLController.event(event), delayMs);
    };

    const scheduleNoAudioRetry = (
      callId: string,
      webuser: string,
      label: string,
      initialDelayMs: number,
    ) => {
      if (!shouldRetryNoAudioStream || !callId) {
        return;
      }

      setTimeout(async () => {
        const hadAzureSession = hasAzureTranscription(callId);
        if (!hadAzureSession) {
          console.warn(
            `[TRANSCRIPT AUDIO] skip no-audio retry callId=${callId} sipCallId=${sipCallId}: transcription session not active`,
          );
          return;
        }

        if (hasAzureReceivedAudio(callId)) {
          console.log(
            `[TRANSCRIPT AUDIO] no-audio retry not needed callId=${callId} sipCallId=${sipCallId}`,
          );
          return;
        }

        console.warn(
          `[TRANSCRIPT AUDIO] no audio received callId=${callId} sipCallId=${sipCallId} label=${label}; recreating ASR session and restarting uuid_audio_stream once`,
        );
        stopTranscriptionStream(callId);
        closeAzureTranscription(callId);
        setTimeout(
          async () => {
            try {
              await setupTranscription(
                callId,
                transcriptRoomUser || user,
                resolvedDomain,
                webuser,
                sipCallId,
                calledUniqueId,
                requestId,
                sentimentMonitoringEnabled,
                companyUuid,
                accountcode,
              );
              console.log(
                `[TRANSCRIPT AUDIO] recreated ASR session callId=${callId} sipCallId=${sipCallId} label=${label}`,
              );
              startAudioStream(callId, webuser, 0, label, true);
            } catch (err) {
              console.error(
                `[TRANSCRIPT AUDIO] failed to recreate ASR session callId=${callId} sipCallId=${sipCallId} label=${label}:`,
                err,
              );
            }
          },
          audioStreamRetryStopStartDelayMs,
        );
      }, initialDelayMs + audioStreamRetryNoAudioMs);
    };

    setupTranscription(
      callerUniqueId,
      transcriptRoomUser || user,
      resolvedDomain,
      callerUser,
      sipCallId,
      calledUniqueId,
      requestId,
      sentimentMonitoringEnabled,
      companyUuid,
      accountcode,
    )
      .then((_data1) => {
        startAudioStream(
          callerUniqueId,
          callerUser,
          audioStreamStartDelayMs,
          "arg1",
        );
        scheduleNoAudioRetry(
          callerUniqueId,
          callerUser,
          "arg1",
          audioStreamStartDelayMs,
        );
      })
      .catch((err) => {
        console.log("🚀 ~ CallController ~ startTrans ~ err-1:", err);
        console.log(
          "Error connecting azure-speech=>",
          data.sipCallId,
          callerUniqueId,
        );
      });

    setupTranscription(
      calledUniqueId,
      transcriptRoomUser || user,
      resolvedDomain,
      calledUser,
      sipCallId,
      calledUniqueId,
      requestId,
      sentimentMonitoringEnabled,
      companyUuid,
      accountcode,
    )
      .then((_data2) => {
        startAudioStream(
          calledUniqueId,
          calledUser,
          audioStreamStartDelayMs + 250,
          "arg2",
        );
        scheduleNoAudioRetry(
          calledUniqueId,
          calledUser,
          "arg2",
          audioStreamStartDelayMs + 250,
        );
      })
      .catch((err) => {
        console.log("CallController ~ startTrans ~ err-2:", err);
        console.log(
          "Error connecting azure-speech=>",
          data.sipCallId,
          callerUniqueId,
        );
      });

    const event3 = {
      command: "uuid_setvar",
      arg: `${calledUniqueId} transcript ${calledUniqueId}_transcript.json`,
      fsServer: process.env.FSSERVER,
    };
    ESLController.event(event3);

    const event4 = {
      command: "uuid_setvar",
      arg: `${callerUniqueId} transcript ${calledUniqueId}_transcript.json`,
      fsServer: process.env.FSSERVER,
    };
    ESLController.event(event4);
  }

  public static async stopTrans(data) {
    const state = store.getState();
    const targets = TranscriptController._resolveTranscriptionTargets(state, data);
    if (targets.ids.length === 0) {
      return false;
    }

    console.log("stopTrans sipCallId => ", targets.sipCallId);
    console.log("stopTrans targetIds => ", targets.ids);
    console.log("stopTrans provider => ", process.env.TRANSCRIPTION_PROVIDER);

    let pausedAny = false;
    targets.ids.forEach((id) => {
      pausedAny = pauseTranscriptionSession(id) || pausedAny;
    });

    return pausedAny;
  }

  public static async cleanupTrans(data) {
    const state = store.getState();
    const targets = TranscriptController._resolveTranscriptionTargets(state, data);
    if (targets.ids.length === 0) {
      return false;
    }

    const isAzure = (process.env.TRANSCRIPTION_PROVIDER || "").trim().toLowerCase() === "azure";
    let closedAny = false;

    console.log("cleanupTrans sipCallId => ", targets.sipCallId);
    console.log("cleanupTrans targetIds => ", targets.ids);
    console.log("cleanupTrans provider => ", process.env.TRANSCRIPTION_PROVIDER);

    targets.ids.forEach((id) => {
      if (isAzure) {
        closedAny = closeAzureTranscription(id) || closedAny;
      } else {
        closedAny = closeDeepgramSession(id) || closedAny;
      }
    });

    if (!closedAny) {
      return false;
    }

    cleanupSpeakerTracking(targets.sipCallId || data?.sipCallId || "", targets.ids);
    return true;
  }

  public static async startConferenceTranscription(data: {
    confId: string;
    domain?: string;
    requestId?: string;
  }) {
    const confId = data.confId;
    if (!confId) {
      return false;
    }

    const state = store.getState();
    const members = state.conferenceMembers.filter(
      (member) => member.confId === confId,
    );

    if (members.length < 3) {
      return false;
    }

    const existingStreams = conferenceStreams.get(confId) || new Set<string>();
    const membersToStart = members.filter(
      (member) => member.uniqueId && !existingStreams.has(member.uniqueId),
    );

    if (membersToStart.length === 0) {
      return false;
    }

    registerCallParticipants(
      confId,
      members.map((member) => {
        const displayName = member.name || member.userName || member.uniqueId;
        return {
          callId: member.uniqueId,
          uniqueId: member.uniqueId,
          userName: displayName,
          domain: member.domain || data.domain || "",
          role:
            member.userName && /^[0-9]{3,6}$/.test(member.userName)
              ? "Agent"
              : "Customer",
          joinedAt: member.member_joined_timestamp || Date.now(),
          audioStreamId: member.audioStreamId || null,
          confId: member.confId || confId,
          number: member.userName || "",
          extension: member.userName || "",
          source: "conference-member",
        };
      }),
    );

    for (const member of membersToStart) {
      const memberUniqueId = member.uniqueId;
      const memberUser = member.userName || member.uniqueId;
      const memberDomain = member.domain || data.domain || "";
      const requestId = data.requestId || confId;

      try {
        await TranscriptController.setupDeepgram(
          memberUniqueId,
          memberUser,
          memberDomain,
          memberUser,
          confId,
          memberUniqueId,
          requestId,
        );

        const startArg =
          memberUniqueId +
          " start ws://localhost:5555 mono 16k " +
          JSON.stringify({
            event: "start",
            callUuid: memberUniqueId,
            user: memberUser,
            domain: memberDomain,
            webuser: memberUser,
          });

        ESLController.event({
          command: "uuid_audio_stream",
          arg: startArg,
          fsServer: process.env.FSSERVER,
        });

        ESLController.event({
          command: "uuid_setvar",
          arg: `${memberUniqueId} transcript ${confId}_conference_transcript.json`,
          fsServer: process.env.FSSERVER,
        });

        existingStreams.add(memberUniqueId);
      } catch (err) {
        console.error(
          `Conference transcription start failed for ${memberUniqueId}:`,
          err.message,
        );
      }
    }

    conferenceStreams.set(confId, existingStreams);
    return existingStreams.size > 0;
  }

  public static async stopConferenceTranscription(data: {
    confId: string;
    uniqueId?: string;
  }) {
    const confId = data.confId;
    if (!confId) {
      return false;
    }

    const existingStreams = conferenceStreams.get(confId);
    if (!existingStreams || existingStreams.size === 0) {
      return false;
    }

    const targetIds = data.uniqueId
      ? [data.uniqueId]
      : Array.from(existingStreams);

    let closedAny = false;
    for (const targetId of targetIds) {
      if (!targetId || !existingStreams.has(targetId)) {
        continue;
      }

      closedAny = closeDeepgramSession(targetId) || closedAny;
      existingStreams.delete(targetId);
    }

    if (existingStreams.size === 0) {
      conferenceStreams.delete(confId);
    } else {
      conferenceStreams.set(confId, existingStreams);
    }

    cleanupSpeakerTracking(confId, targetIds);
    return closedAny;
  }

  public static async restartTrans(data) {
    const state = store.getState();
    const call = TranscriptController._findCallByIdentifier(state, data);

    if (call) {
      const provider = (process.env.TRANSCRIPTION_PROVIDER || "").trim().toLowerCase();
      if (provider === "azure" || !provider) {
        const targets = TranscriptController._resolveTranscriptionTargets(state, data);
        console.log("restartTrans azure full restart sipCallId => ", targets.sipCallId);
        console.log("restartTrans azure full restart targetIds => ", targets.ids);

        targets.ids.forEach((id) => {
          stopTranscriptionStream(id);
          closeAzureTranscription(id);
        });
        cleanupSpeakerTracking(targets.sipCallId || data?.sipCallId || "", targets.ids);

        setTimeout(() => {
          TranscriptController.startTrans({
            ...data,
            sipCallId: targets.sipCallId || data?.sipCallId,
          });
        }, 750);
        return true;
      }

      const callerUniqueId = call.callerUniqueId;
      const calledUniqueId = call.calledUniqueId;

      // const event = {
      //   command: `uuid_audio_stream ${callerUniqueId} resume`,
      //   fsServer: process.env.FSSERVER,
      // };

      // ESLController.event(event);

      const event1 = {
        command: `uuid_audio_stream ${callerUniqueId} resume`,
        fsServer: process.env.FSSERVER,
      };
      console.log("CallController ~ restartTrans ~ event:", event1);
      ESLController.event(event1);

      const event2 = {
        command: `uuid_audio_stream ${calledUniqueId} resume`,
        fsServer: process.env.FSSERVER,
      };
      console.log("CallController ~ restartTrans ~ event:", event2);
      ESLController.event(event2);
    }
  }

  /**
   * Flexible call identifier resolution
   * Accepts sipCallId, callerUniqueId, calledUniqueId, or confId
   */
  private static _findCallByIdentifier(state, data) {
    const bridgeCalls = Array.isArray(state?.bridgeCalls) ? state.bridgeCalls : [];
    const sipCallId = String(data?.sipCallId || "").trim();
    const callerUniqueId = String(data?.callerUniqueId || "").trim();
    const calledUniqueId = String(data?.calledUniqueId || "").trim();
    const confId = String(data?.confId || "").trim();
    const fallbackIdentifier =
      sipCallId ||
      callerUniqueId ||
      calledUniqueId ||
      confId;

    if (!fallbackIdentifier) {
      return null;
    }

    const candidates = bridgeCalls
      .map((call, index) => ({ call, index }))
      .filter(({ call }) => {
        const matchesSipCallId =
          sipCallId && String(call?.sipCallId || "").trim() === sipCallId;

        if (matchesSipCallId) {
          return true;
        }

        return (
          (callerUniqueId &&
            String(call?.callerUniqueId || "").trim() === callerUniqueId) ||
          (calledUniqueId &&
            String(call?.calledUniqueId || "").trim() === calledUniqueId) ||
          (confId && String(call?.confId || "").trim() === confId)
        );
      });

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((left, right) => {
      const leftCall = left.call || {};
      const rightCall = right.call || {};

      const score = (call) => {
        let currentScore = 0;
        if (sipCallId && String(call?.sipCallId || "").trim() === sipCallId) {
          currentScore += 100;
        }
        if (
          String(call?.eventType || "").trim().toUpperCase() ===
          "CHANNEL_BRIDGE"
        ) {
          currentScore += 20;
        }
        if (String(call?.callerUniqueId || "").trim()) {
          currentScore += 5;
        }
        if (String(call?.calledUniqueId || "").trim()) {
          currentScore += 5;
        }
        return currentScore;
      };

      const scoreDiff = score(rightCall) - score(leftCall);
      if (scoreDiff !== 0) {
        return scoreDiff;
      }

      const answeredDiff =
        _parseAnsweredTime(rightCall?.answered_time) -
        _parseAnsweredTime(leftCall?.answered_time);
      if (answeredDiff !== 0) {
        return answeredDiff;
      }

      return right.index - left.index;
    });

    return candidates[0].call;
  }

  private static _resolveTranscriptLegRoles(
    call,
    data,
    callDirection,
    _isOutbound,
    _agentExtension,
  ) {
    const callerUniqueId = String(call?.callerUniqueId || "").trim();
    const calledUniqueId = String(call?.calledUniqueId || "").trim();
    const callerChannelName = String(call?.callerchannelName || call?.callerChannelName || "")
      .trim()
      .toLowerCase();
    const calledChannelName = String(call?.calledchannelName || call?.calledChannelName || "")
      .trim()
      .toLowerCase();
    const callerUser = String(call?.callerUser || "").trim();
    const calledUser = String(call?.calledUser || "").trim();
    const agentExtension = String(
      _agentExtension ||
      data?.agent_extension ||
      data?.agent_number ||
      call?.agent_extension ||
      call?.cc_agent ||
      "",
    ).trim();
    const forwardType = String(call?.forwardType || call?.forward_type || "")
      .trim()
      .toUpperCase();
    const normalizedDirection = String(
      data?.direction || callDirection || call?.direction || "",
    )
      .trim()
      .toLowerCase();

    const normalizeEndpoint = (value: string) =>
      String(value || "")
        .trim()
        .toLowerCase()
        .replace(/_(web|hw)$/i, "");
    const normalizedAgentExtension = agentExtension.toLowerCase();
    const channelMatchesAgent = (channelName: string) => {
      if (!agentExtension || !channelName) {
        return false;
      }
      return (
        channelName.includes(`/${normalizedAgentExtension}_web@`) ||
        channelName.includes(`/${normalizedAgentExtension}_hw@`) ||
        channelName.includes(`/${normalizedAgentExtension}@`)
      );
    };
    const callerMatchesAgent =
      normalizeEndpoint(callerUser) === normalizedAgentExtension ||
      channelMatchesAgent(callerChannelName);
    const calledMatchesAgent =
      normalizeEndpoint(calledUser) === normalizedAgentExtension ||
      channelMatchesAgent(calledChannelName);

    if (callerMatchesAgent !== calledMatchesAgent) {
      return {
        agentLegCallId: callerMatchesAgent ? callerUniqueId : calledUniqueId,
        customerLegCallId: callerMatchesAgent ? calledUniqueId : callerUniqueId,
        reason: "agent-extension-leg-match",
        agentExtension,
      };
    }

    if (
      normalizedDirection === "inbound" &&
      (forwardType === "QUEUE" || forwardType === "CAMPAIGN")
    ) {
      return {
        agentLegCallId: calledUniqueId,
        customerLegCallId: callerUniqueId,
        reason: `${forwardType.toLowerCase()}-inbound`,
      };
    }

    if (normalizedDirection === "inbound") {
      return {
        agentLegCallId: calledUniqueId,
        customerLegCallId: callerUniqueId,
        reason: "direction-inbound",
      };
    }

    return {
      agentLegCallId: callerUniqueId,
      customerLegCallId: calledUniqueId,
      reason: "direction-outbound",
    };
  }

  /**
   * Extract agent information from ESL event and web overrides
   * Returns: { agentName, agentExtension, role: "Agent"|"Customer" }
   */
  private static _extractAgentInfo(callData, webOverride: any = {}) {
    // Priority 1: Web override
    if (webOverride.agent_name) {
      return {
        agentName: webOverride.agent_name,
        agentExtension: webOverride.agent_extension || "",
        role: "Agent",
      };
    }

    // Priority 2: ESL variables from call data
    const ccAgent = callData.cc_agent || "";
    const agentDisplayName = callData.cc_agent_name || "";
    const agentExtension = callData.agent_extension || "";

    if (ccAgent || agentDisplayName || agentExtension) {
      return {
        agentName: agentDisplayName || ccAgent || agentExtension,
        agentExtension: agentExtension || ccAgent,
        role: "Agent",
      };
    }

    return {
      agentName: "",
      agentExtension: "",
      role: "Unknown",
    };
  }

  /**
   * Tag speaker with role (Agent/Customer) based on call information
   * Uses call direction, ESL variables, and web overrides
   */
  private static _tagSpeaker(
    callerInfo,
    calledInfo,
    callDirection,
    webOverride: any = {},
  ) {
    // If web explicitly provides agent override, use it
    if (webOverride.agent_extension) {
      // Agent is the one with matching extension/name
      const agentExtension = webOverride.agent_extension;

      return {
        caller: {
          ...callerInfo,
          role:
            callerInfo.agentExtension === agentExtension
              ? "Agent"
              : "Customer",
        },
        called: {
          ...calledInfo,
          role:
            calledInfo.agentExtension === agentExtension
              ? "Agent"
              : "Customer",
        },
      };
    }

    // Use call direction and ESL variables
    const callerHasAgentInfo = callerInfo.role === "Agent";
    const calledHasAgentInfo = calledInfo.role === "Agent";

    // If only one has agent info, that's the agent
    if (callerHasAgentInfo && !calledHasAgentInfo) {
      return {
        caller: { ...callerInfo, role: "Agent" },
        called: { ...calledInfo, role: "Customer" },
      };
    }

    if (calledHasAgentInfo && !callerHasAgentInfo) {
      return {
        caller: { ...callerInfo, role: "Customer" },
        called: { ...calledInfo, role: "Agent" },
      };
    }

    if (callDirection === "inbound") {
      return {
        caller: { ...callerInfo, role: "Customer" },
        called: { ...calledInfo, role: "Agent" },
      };
    }

    return {
      caller: { ...callerInfo, role: "Agent" },
      called: { ...calledInfo, role: "Customer" },
    };
  }

}

const _setupDeepgram = (
  user,
  domain,
  webuser,
  callId = "",
  sipCallId = "",
  calledUniqueId = "",
  requestId = "",
  companyUuid = "",
  accountcode = "",
) => {
  console.log("TranscriptController ~ _setupDeepgram");

  // Ultra-fast transcription mode - can be toggled via environment variable
  const ultraFastMode = process.env.ULTRA_FAST_TRANSCRIPTION === "true";

  const deepgram = deepgramClient.listen.live({
    language: "multi",
    punctuate: true,
    smart_format: true,
    model: "nova-3", // Consider using "nova-2" for even faster processing if accuracy allows
    encoding: "linear16",
    sample_rate: 16000,
    channels: 1,
    multichannel: false,
    // channels: 2,
    // multichannel: true,
    numerals: true,
    endpointing: ultraFastMode ? 100 : 150, // More reasonable: 100-150ms instead of 25-50ms
    interim_results: true, // Enable interim results for faster feedback
    utterance_end_ms: ultraFastMode ? 800 : 1000, // Reasonable utterance detection
    vad_events: true, // Keep VAD events for better speech detection
  });

  let keepAlive;

  if (keepAlive) clearInterval(keepAlive);
  keepAlive = setInterval(() => {
    console.log("deepgram: keepalive", webuser);
    deepgram.keepAlive();
  }, 5 * 1000); // Reduced from 10s to 5s for better connection stability

  deepgram.addListener(LiveTranscriptionEvents.Open, async () => {
    deepgram.addListener(LiveTranscriptionEvents.Transcript, (data) => {
      // console.log("deepgram: packet received");
      // console.log("deepgram: transcript received");

      // console.dir(data, { depth: null, colors: true, maxArrayLength: null });

      // Log potential common identifiers between interim and final results
      // console.log("=== Deepgram Response Identifiers ===");
      // console.log("is_final:", data.is_final);
      // console.log("transcript:", data.channel.alternatives[0].transcript);
      // console.log("start:", data.start);
      // console.log("duration:", data.duration);
      // console.log("channel_index:", data.channel_index);
      // console.log("request_id:", data.metadata?.request_id);
      // console.log("model_info:", data.metadata?.model_info);
      // console.log("speech_final:", data.speech_final);
      // console.log("type:", data.type);
      // console.log("utterance_end:", data.utterance_end);
      // console.log("words:", data.channel?.alternatives?.[0]?.words?.length || 0, "words");
      // console.log("=====================================");

      let you = "N";
      if (webuser === user) {
        you = "Y";
      }

      if (data.channel.alternatives[0].transcript !== "") {
        // Only process final results to prevent duplicates
        // Skip all interim results
        //
        // Common identifiers between interim and final results:
        // - data.start: Start time offset in seconds
        // - data.duration: Duration of the audio segment
        // - data.channel_index: Audio channel information [0,2] or [1,2]
        // - data.metadata.request_id: Unique request identifier
        // - data.type: Usually "Results" for both interim and final
        // - Word-level timing: data.channel.alternatives[0].words (if enabled)
        //
        // Key differences:
        // - data.is_final: true for final, false for interim
        // - data.speech_final: may differ between interim/final
        // - Transcript content may be refined in final vs interim
        if (!data.is_final) {
          return;
        }

        // Get or create buffer for this call
        const bufferKey = `${sipCallId}:${callId}`;
        if (!transcriptBuffer.has(bufferKey)) {
          transcriptBuffer.set(bufferKey, {
            lastFinal: "",
            timestamp: Date.now(),
          });
        }
        const buffer = transcriptBuffer.get(bufferKey);

        const transcript = data.channel.alternatives[0].transcript;

        // Check for duplicate final results
        if (transcript === buffer.lastFinal || transcript.length === 0) {
          return;
        }

        // Update buffer with new final result
        buffer.lastFinal = transcript;
        buffer.timestamp = Date.now(); // const wssevent = {
        //   action: "transcript",
        //   domain: user + domain,
        //   data: {
        //     msg: data.channel.alternatives[0].transcript,
        //     you: you,
        //     sipCallId,
        //     mode: "transcript",
        //   },
        // };

        // let speaker = "";

        // if (JSON.stringify(data.channel_index) === JSON.stringify([0, 2])) {
        //   speaker = "Speaker 1";
        // } else if (
        //   JSON.stringify(data.channel_index) === JSON.stringify([1, 2])
        // ) {
        //   speaker = "Speaker 2";
        // }

        let transcriptId = Date.now();

        const speakerTag = _extractSpeakerTag(data, "deepgram");
        const speakerIdentity = resolveSpeakerIdentity({
          callId,
          sipCallId,
          speakerIndex: speakerTag,
          webuser,
          user,
          domain,
        });
        const speaker = speakerIdentity.speaker;
        const speakerDetails = speakerIdentity.speakerDetails;
        const callTiming = resolveCallTiming({
          sipCallId,
          callId,
          calledUniqueId,
        });

        const resolvedSocketUser = String(user || webuser || callId || "").trim();
        const resolvedSocketDomain = String(domain || "").trim();
        const resolvedSocketId =
          resolvedSocketUser && resolvedSocketDomain
            ? `${resolvedSocketUser}${resolvedSocketDomain}`
            : (resolvedSocketDomain || resolvedSocketUser || String(sipCallId || callId || ""));

        NatsController.publishEvent("socket.emitRoom", {
          socketId: resolvedSocketId,
          emitter: "transcript",
          payload: {
            id: transcriptId,
            speaker: speaker,
            speakerIndex: speakerIdentity.speakerIndex,
            speakerDetails: speakerDetails,
            msg: data.channel.alternatives[0].transcript,
            sipCallId,
            requestId,
            calledUniqueId,
            user: resolvedSocketUser,
            domain: resolvedSocketDomain,
            webuser: String(webuser || "").trim(),
            start_time: callTiming.start_time,
            answered_time: callTiming.answered_time,
            mode: "transcript",
          },
        });

        // const wssevent = {
        //   action: "transcript",
        //   domain: user + domain,
        //   data: {
        //     id: transcriptId,
        //     speaker: speaker,
        //     speakerIndex: speakerIdentity.speakerIndex,
        //     speakerDetails: speakerDetails,
        //     msg: data.channel.alternatives[0].transcript,
        //     sipCallId,
        //     requestId,
        //     calledUniqueId,
        //     user,
        //     domain,
        //     webuser,
        //     start_time: callTiming.start_time,
        //     answered_time: callTiming.answered_time,
        //     mode: "transcript",
        //   },
        // };

        // console.log("=== PUBLISHING TRANSCRIPT TO NATS ===");
        // console.log("sipCallId:", sipCallId);
        // console.log("speaker:", speaker);
        // console.log("speakerTag:", speakerIdentity.speakerIndex);
        // console.log("webuser:", webuser);
        // console.log("user:", user);
        // console.log(
        //   "transcript:",
        //   data.channel.alternatives[0].transcript.substring(0, 60),
        // );
        // console.log(
        //   "FULL NATS EVENT being published:",
        //   JSON.stringify(wssevent, null, 2),
        // );
        // console.log("======================================");

        const timestampDate = new Date();
        const time =
          timestampDate.toLocaleTimeString("en-US", { hour12: false }) +
          "," +
          timestampDate.getMilliseconds();

        const reduxPayload = {
          id: transcriptId,
          speaker: speaker,
          speakerIndex: speakerIdentity.speakerIndex,
          speakerDetails: speakerDetails,
          start_time: time,
          end_time: time,
          text: data.channel.alternatives[0].transcript,
          sipCallId,
          callId,
          calledUniqueId,
          user,
          webuser,
          domain,
          company_uuid: companyUuid,
          accountcode,
        };

        console.log("=== STORING IN REDUX ===");
        console.log(
          "Redux payload being stored:",
          JSON.stringify(reduxPayload, null, 2),
        );
        console.log("========================");

        dispatch(addTranscription(reduxPayload));

        // console.log("=== NATS PUBLISH ===");
        // NatsController.publish(wssevent);
        // console.log("Published to NATS channel: fsevents");
        // console.log("===================");
      }
      // ws.send(JSON.stringify(data));
    });

    deepgram.addListener(LiveTranscriptionEvents.Close, async () => {
      console.log(`deepgram: socket closed for user ${webuser}`);
      clearInterval(keepAlive);

      // Clean up transcript buffer for this call
      const bufferKey = `${sipCallId}:${callId}`;
      if (transcriptBuffer.has(bufferKey)) {
        transcriptBuffer.delete(bufferKey);
        console.log(`Cleaned up transcript buffer for ${bufferKey}`);
      }
    });

    deepgram.addListener(LiveTranscriptionEvents.Error, async (error) => {
      console.log("deepgram: error received");
      console.error(error);
    });

    deepgram.addListener(LiveTranscriptionEvents.Metadata, (_data) => {
      //   console.log("deepgram: packet received");
      //   console.log("deepgram: metadata received");
      //   console.log("ws: metadata sent to client", data);
      //   ws.send(JSON.stringify({ metadata: data }));
    });
  });

  return deepgram;
};

const isJsonString = (str) => {
  try {
    JSON.parse(str);
  } catch (e) {
    return false;
  }
  return true;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
