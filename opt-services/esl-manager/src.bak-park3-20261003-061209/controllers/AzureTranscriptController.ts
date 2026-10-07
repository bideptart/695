import * as sdk from "microsoft-cognitiveservices-speech-sdk";
import { NatsController } from "./NatsController";
import { CallController } from "./CallController";
import { addTranscription, store } from "../store";
import { resolveSpeakerIdentity } from "../utils/speakerIdentity";
import { resolveCallTiming } from "../utils/callTiming";
import { analyzeAzureSentiment, toPercentScores } from "../utils/sentimentAnalysis";

const dispatch = store.dispatch;

// Map to track active calls
const callIds: Record<string, AzureCall> = {};

type SharedSentimentWindow = {
  transcriptBuffer: string[];
  startedAt: number;
  endedAt: number;
  lastSentiment: string;
  activeCallIds: Set<string>;
  flushInProgress: boolean;
};

const sentimentWindowsBySipCallId: Record<string, SharedSentimentWindow> = {};

type AzureCall = {
  transcriber: sdk.ConversationTranscriber;
  pushStream: sdk.PushAudioInputStream;
  sentimentMonitoringEnabled: boolean;
  audioChunksReceived: number;
  writeAudio: (chunk: ArrayBuffer) => void;
  close: () => void;
};

const LIVE_SENTIMENT_WINDOW_MS = 10 * 1000;
const parseBooleanValue = (value: any): boolean | null => {
  if (typeof value === "boolean") {
    return value;
  }

  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  if (["1", "true", "yes", "y", "on", "enabled"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "n", "off", "disabled"].includes(normalized)) {
    return false;
  }

  return null;
};

export class AzureTranscriptController {
  /**
   * WebSocket handler to receive packets per call
   */
  public static connection(ws) {
    let azureCall: AzureCall | undefined;
    let callId: string;
    let sipCallId: string, user: string, domain: string, webuser: string;
    let audioChunks = 0;
    let totalAudioChunks = 0;
    let audioBytes = 0;
    let audioSumSquares = 0;
    let audioSampleCount = 0;
    let audioMax = 0;
    let lastAudioStatsLogAt = Date.now();
    let noAudioWatchdog: ReturnType<typeof setTimeout> | undefined;

    const logAudioStats = (force = false) => {
      const now = Date.now();
      if (!force && now - lastAudioStatsLogAt < 5000) {
        return;
      }
      if (!audioChunks || !callId) {
        return;
      }

      const speakerIdentity = resolveSpeakerIdentity({
        callId,
        sipCallId,
        speakerIndex: null,
        webuser,
        user,
        domain,
      });
      const rms =
        audioSampleCount > 0
          ? Math.sqrt(audioSumSquares / audioSampleCount)
          : 0;

      console.log(
        `[AZURE AUDIO] callId=${callId} sipCallId=${sipCallId || ""} role=${speakerIdentity.speakerDetails?.role || ""} speaker=${speakerIdentity.speaker || ""} chunks=${audioChunks} bytes=${audioBytes} samples=${audioSampleCount} rms=${rms.toFixed(1)} max=${audioMax}`,
      );

      audioChunks = 0;
      audioBytes = 0;
      audioSumSquares = 0;
      audioSampleCount = 0;
      audioMax = 0;
      lastAudioStatsLogAt = now;
    };

    const addAudioStats = (chunk: ArrayBuffer) => {
      const view = new DataView(chunk);
      audioChunks += 1;
      totalAudioChunks += 1;
      audioBytes += view.byteLength;
      if (azureCall) {
        azureCall.audioChunksReceived = totalAudioChunks;
      }

      for (let offset = 0; offset + 1 < view.byteLength; offset += 2) {
        const sample = view.getInt16(offset, true);
        const absoluteSample = Math.abs(sample);
        audioSumSquares += sample * sample;
        audioSampleCount += 1;
        if (absoluteSample > audioMax) {
          audioMax = absoluteSample;
        }
      }

      logAudioStats(false);
    };

    ws.on("message", (message: any) => {
      if (isJsonString(message)) {
        const json = JSON.parse(message as string);
        callId = json.callUuid;
        sipCallId = json.sipCallId;
        user = json.user;
        domain = json.domain;
        webuser = json.webuser;

        azureCall = callIds[callId];
        if (noAudioWatchdog) {
          clearTimeout(noAudioWatchdog);
        }

        const noAudioWarnDelayMs = Math.max(
          1000,
          Number(process.env.AZURE_AUDIO_NO_FRAME_WARN_MS || 8000),
        );
        noAudioWatchdog = setTimeout(() => {
          if (audioChunks || !callId) {
            return;
          }

          const speakerIdentity = resolveSpeakerIdentity({
            callId,
            sipCallId,
            speakerIndex: null,
            webuser,
            user,
            domain,
          });
          console.warn(
            `[AZURE AUDIO] no audio received callId=${callId} sipCallId=${sipCallId || ""} role=${speakerIdentity.speakerDetails?.role || ""} speaker=${speakerIdentity.speaker || ""} waitedMs=${noAudioWarnDelayMs}`,
          );
        }, noAudioWarnDelayMs);
      } else if (azureCall) {
        // Convert Node Buffer to ArrayBuffer if needed
        let chunk: ArrayBuffer;
        if (message instanceof Buffer) {
          chunk = message.buffer.slice(
            message.byteOffset,
            message.byteOffset + message.byteLength,
          );
        } else {
          chunk = message as ArrayBuffer;
        }
        addAudioStats(chunk);
        azureCall.writeAudio(chunk);
        // console.log("Sent packet to Azure for callId:", callId, "size:", chunk.byteLength);
      }
    });

    ws.on("close", () => {
      if (noAudioWatchdog) {
        clearTimeout(noAudioWatchdog);
        noAudioWatchdog = undefined;
      }
      logAudioStats(true);
      const closingCallId = callId;
      if (azureCall) {
        azureCall.close();
        azureCall = undefined;
        if (closingCallId) {
          delete callIds[closingCallId];
        }
        console.log("Azure transcription closed for callId:", closingCallId);
      }
    });
  }

  /**
   * Setup Azure transcriber for a call
   */
  public static async setupAzureSpeech(
    callId: string,
    user: string,
    domain: string,
    webuser: string,
    sipCallId: string,
    calledUniqueId: string,
    requestId: string = "",
    sentimentMonitoringEnabled = true,
    companyUuid = "",
    accountcode = "",
  ): Promise<AzureCall> {
    const azureCall = _setupAzure(
      user,
      domain,
      webuser,
      callId,
      sipCallId,
      calledUniqueId,
      requestId,
      sentimentMonitoringEnabled,
      companyUuid,
      accountcode,
    );
    callIds[callId] = azureCall;
    return azureCall;
  }
}

/** Internal helper to setup Azure ConversationTranscriber */
const _setupAzure = (
  user: string,
  domain: string,
  webuser: string,
  callId: string,
  sipCallId: string,
  calledUniqueId: string,
  requestId: string = "",
  sentimentMonitoringEnabled = true,
  companyUuid = "",
  accountcode = "",
): AzureCall => {
  const partialSentimentAnalysisEnabled =
    parseBooleanValue(sentimentMonitoringEnabled) ?? true;
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    process.env.AZURE_SPEECH_KEY!,
    process.env.AZURE_SPEECH_REGION!,
  );
  speechConfig.speechRecognitionLanguage = "en-US";

  // Push stream to feed audio packets in real-time
  const pushStream = sdk.AudioInputStream.createPushStream();
  const audioConfig = sdk.AudioConfig.fromStreamInput(pushStream);
  const transcriber = new sdk.ConversationTranscriber(
    speechConfig,
    audioConfig,
  );

  // Track partial/final text separately so a matching final result is not dropped.
  let lastPartialTranscript = "";
  let lastFinalTranscript = "";
  let lastWindowPartialTranscript = "";
  let isClosed = false;

  const getSentimentWindow = () => {
    if (!sentimentWindowsBySipCallId[sipCallId]) {
      sentimentWindowsBySipCallId[sipCallId] = {
        transcriptBuffer: [],
        startedAt: 0,
        endedAt: 0,
        lastSentiment: "",
        activeCallIds: new Set<string>(),
        flushInProgress: false,
      };
    }

    sentimentWindowsBySipCallId[sipCallId].activeCallIds.add(callId);
    return sentimentWindowsBySipCallId[sipCallId];
  };

  const appendSentimentChunk = (text: string) => {
    const normalized = (text || "").trim();
    if (!normalized) {
      return;
    }
    getSentimentWindow().transcriptBuffer.push(normalized);
  };

  const flushSentimentWindow = async () => {
    const sentimentWindow = sentimentWindowsBySipCallId[sipCallId];
    if (
      !partialSentimentAnalysisEnabled ||
      !sentimentWindow ||
      sentimentWindow.transcriptBuffer.length === 0 ||
      sentimentWindow.flushInProgress
    ) {
      return;
    }

    const chunkText = sentimentWindow.transcriptBuffer.join(" ").trim();
    const windowStartedAt = sentimentWindow.startedAt;
    const windowEndedAt = sentimentWindow.endedAt;
    if (!chunkText) {
      sentimentWindow.transcriptBuffer = [];
      lastWindowPartialTranscript = "";
      sentimentWindow.startedAt = 0;
      sentimentWindow.endedAt = 0;
      return;
    }

    sentimentWindow.flushInProgress = true;
    sentimentWindow.transcriptBuffer = [];
    sentimentWindow.startedAt = 0;
    sentimentWindow.endedAt = 0;

    try {
      console.log(
        `[AZURE SENTIMENT] analyzing callId=${callId} sipCallId=${sipCallId} from=${windowStartedAt ? new Date(windowStartedAt).toISOString() : ""
        } to=${windowEndedAt ? new Date(windowEndedAt).toISOString() : ""
        } windowSeconds=${LIVE_SENTIMENT_WINDOW_MS / 1000} text=${JSON.stringify(chunkText)}`,
      );
      const sentiment = await analyzeAzureSentiment({
        text: chunkText,
      });
      console.log(
        `[AZURE SENTIMENT] result callId=${callId} sipCallId=${sipCallId} sentiment=${sentiment?.label || ""
        } scores=${JSON.stringify(toPercentScores(sentiment?.scores || {}))}`,
      );
      if (
        sentiment?.label &&
        sentiment.label !== sentimentWindow.lastSentiment
      ) {
        sentimentWindow.lastSentiment = sentiment.label;
        const callTiming = resolveCallTiming({
          sipCallId,
          callId,
          calledUniqueId,
        });
        const partialPayload = CallController.getSentimentCallPayload({
          sipCallId,
          callUUID: calledUniqueId || callId,
          callId,
          calledUniqueId,
          bLegUuid: callId,
          overrides: {
            status: "answered",
          },
        });

        NatsController.publishCallcenterEvents({
          type: "call-sentiment-partial",
          ...partialPayload,
          sip_call_id: sipCallId,
          sentiment: sentiment.label,
          sentiment_scores: toPercentScores(sentiment.scores),
          start_time: callTiming.start_time,
          answered_time: callTiming.answered_time,
          provider: sentiment.provider,
        });
      } else if (sentiment?.label) {
        console.log(
          `[AZURE SENTIMENT] unchanged callId=${callId} sipCallId=${sipCallId} sentiment=${sentiment.label}`,
        );
      }
    } catch (err) {
      console.error("Azure rolling sentiment failed:", err.message);
    } finally {
      lastWindowPartialTranscript = "";
      sentimentWindow.flushInProgress = false;
    }
  };
  /** Dispatch transcript to NATS/Redux */
  const handleTranscript = async (
    transcriptId?: string,
    transcript?: string,
    diarizationData?: any,
    isFinal = false,
  ) => {
    if (!transcript) return;
    if (isFinal) {
      if (transcript === lastFinalTranscript) return;
      lastFinalTranscript = transcript;
    } else {
      if (transcript === lastPartialTranscript) return;
      lastPartialTranscript = transcript;
    }

    const speakers = diarizationData?.Metadata?.Speakers;
    const speakerTag =
      Array.isArray(speakers) && speakers.length > 0
        ? String(speakers[0])
        : null;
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
        speaker,
        speakerIndex: speakerIdentity.speakerIndex,
        speakerDetails: speakerDetails,
        msg: transcript,
        sipCallId,
        requestId,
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
    //     speaker,
    //     speakerIndex: speakerIdentity.speakerIndex,
    //     speakerDetails: speakerDetails,
    //     msg: transcript,
    //     sipCallId,
    //     requestId,
    //     start_time: callTiming.start_time,
    //     answered_time: callTiming.answered_time,
    //     mode: "transcript",
    //   },
    // };

    // console.log(
    //   "AzureTranscriptController ~ handleTranscript ~ wssevent:",
    //   wssevent,
    // );
    // NatsController.publish(wssevent);

    dispatch(
      addTranscription({
        id: transcriptId,
        speaker,
        speakerIndex: speakerIdentity.speakerIndex,
        speakerDetails: speakerDetails,
        start_time: new Date().toISOString(),
        end_time: new Date().toISOString(),
        text: transcript,
        sipCallId,
        callId,
        calledUniqueId,
        user,
        webuser,
        domain,
        company_uuid: companyUuid,
        accountcode,
        sentimentMonitoringEnabled: partialSentimentAnalysisEnabled,
      }),
    );

    if (!partialSentimentAnalysisEnabled) {
      return;
    }

    const now = Date.now();
    const sentimentWindow = getSentimentWindow();
    if (!sentimentWindow.startedAt) {
      sentimentWindow.startedAt = now;
    }
    sentimentWindow.endedAt = now;

    if (isFinal) {
      if (lastWindowPartialTranscript) {
        if (transcript.startsWith(lastWindowPartialTranscript)) {
          appendSentimentChunk(
            transcript.slice(lastWindowPartialTranscript.length),
          );
        } else if (transcript !== lastWindowPartialTranscript) {
          appendSentimentChunk(transcript);
        }
      } else {
        appendSentimentChunk(transcript);
      }
      lastWindowPartialTranscript = "";
    } else {
      if (!lastWindowPartialTranscript) {
        appendSentimentChunk(transcript);
      } else if (transcript.startsWith(lastWindowPartialTranscript)) {
        appendSentimentChunk(
          transcript.slice(lastWindowPartialTranscript.length),
        );
      } else if (!lastWindowPartialTranscript.startsWith(transcript)) {
        appendSentimentChunk(transcript);
      }
      lastWindowPartialTranscript = transcript;
    }

    if (now - sentimentWindow.startedAt < LIVE_SENTIMENT_WINDOW_MS) {
      return;
    }

    await flushSentimentWindow();
  };

  // Partial transcript
  transcriber.transcribing = (_, e) => {
    const resultJSON = JSON.parse(e.result.json);
    handleTranscript(
      resultJSON.Offset,
      resultJSON.Text?.trim(),
      resultJSON,
      false,
    );
  };

  // Final transcript
  transcriber.transcribed = (_, e) => {
    if (e.result.reason === sdk.ResultReason.RecognizedSpeech) {
      const resultJSON = JSON.parse(e.result.json);
      handleTranscript(
        resultJSON.Offset,
        resultJSON.Text?.trim(),
        resultJSON,
        true,
      );
    } else if (e.result.reason === sdk.ResultReason.NoMatch) {
      console.warn(
        `Azure transcription no-match for callId=${callId} sipCallId=${sipCallId}:`,
        e.result.json || "",
      );
    }
  };

  transcriber.canceled = (_, e) => {
    console.error("Azure transcription canceled:", e.reason, e.errorDetails);
  };

  transcriber.sessionStopped = () => {
    isClosed = true;
    lastPartialTranscript = "";
    lastFinalTranscript = "";
    lastWindowPartialTranscript = "";
    const sentimentWindow = sentimentWindowsBySipCallId[sipCallId];
    if (sentimentWindow) {
      sentimentWindow.activeCallIds.delete(callId);
      if (sentimentWindow.activeCallIds.size === 0) {
        delete sentimentWindowsBySipCallId[sipCallId];
      }
    }
    console.log("Azure transcription session stopped for callId:", callId);
  };

  transcriber.startTranscribingAsync(
    () => console.log("Transcriber started for callId:", callId),
    (err) => console.error("Failed to start transcriber:", err),
  );

  return {
    transcriber,
    pushStream,
    sentimentMonitoringEnabled: partialSentimentAnalysisEnabled,
    audioChunksReceived: 0,
    writeAudio: (chunk: ArrayBuffer) => {
      if (isClosed) {
        return;
      }

      try {
        pushStream.write(chunk);
      } catch (err) {
        isClosed = true;
        console.warn(
          `Azure writeAudio ignored after stream close for callId=${callId}:`,
          err?.message || err,
        );
      }
    },
    close: () => {
      if (isClosed) {
        delete callIds[callId];
        return;
      }

      isClosed = true;
      void flushSentimentWindow();
      try {
        transcriber.stopTranscribingAsync(
          () => console.log("Transcription stopped"),
          (err) => console.error("Failed to stop transcriber:", err),
        );
      } catch (err) {
        console.error(`Failed stopping Azure transcriber for ${callId}:`, err?.message || err);
      }

      try {
        pushStream.close();
      } catch (err) {
        console.warn(`Failed closing Azure push stream for ${callId}:`, err?.message || err);
      }

      delete callIds[callId];
    },
  };
};

const isJsonString = (str: string) => {
  try {
    JSON.parse(str);
    return true;
  } catch {
    return false;
  }
};

/**
 * Check if Azure transcription exists for a call
 */
export const hasAzureTranscription = (callId: string) => {
  if (!callId) {
    return false;
  }
  return Boolean(callIds[callId]);
};

/**
 * Check whether an Azure transcription websocket has received audio frames.
 */
export const hasAzureReceivedAudio = (callId: string) => {
  if (!callId) {
    return false;
  }
  return Number(callIds[callId]?.audioChunksReceived || 0) > 0;
};

/**
 * Close Azure transcription for a call (full cleanup)
 */
export const closeAzureTranscription = (callId: string) => {
  if (!callId) {
    return false;
  }

  const azureCall = callIds[callId];
  if (!azureCall) {
    return false;
  }

  try {
    azureCall.close();
    delete callIds[callId];
    return true;
  } catch (err) {
    console.error(`Failed closing Azure transcription for ${callId}:`, err.message);
    return false;
  }
};
