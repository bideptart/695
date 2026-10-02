import { useJitsi } from '@/hooks/use-jitsi';
import { COUNTRY_CODES } from '@/pages/meetings/video-section/utils';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTranscriptionPayload,
  collectCaptionRequests,
  createMessageId,
  isShownToViewer,
  P_NAME_REQUESTING_TRANSCRIPTION,
  P_NAME_TRANSCRIPTION_LANGUAGE,
  parseTranscriptionMessage,
  pickRecognitionLanguage,
  type TranscriptionPayload,
  unwrapCaptionRelay,
  wrapCaptionRelay,
} from './protocol';
import { createThrottle, SpeechCaptioner } from './recognizer';
import { captionStatusStore, transcriptStore } from './store';

const INTERIM_SEND_INTERVAL_MS = 250;
const RELAY_INTERIM_INTERVAL_MS = 1000;

const conferenceEvents = () => (window as any)?.JitsiMeetJS?.events?.conference || {};

/**
 * Writes a caption into the context's subtitlesData exactly as its
 * updateSubtitleMessage does: one latest line per participant.
 */
const upsertSubtitleLine = (setState: any, payload: TranscriptionPayload) => {
  if (typeof setState !== 'function') return;
  const line = {
    participant: payload.participant.id,
    username: payload.participant.name,
    message_id: payload.message_id,
    text: payload.transcript?.[0]?.text || '',
    language: payload.language,
    timestamp: payload.timestamp,
  };
  setState((prev: any) => {
    const subtitlesData = [...(prev?.subtitlesData || [])];
    const index = subtitlesData.findIndex((msg: any) => msg?.participant === line.participant);
    if (index !== -1) subtitlesData[index] = line;
    else subtitlesData.push(line);
    return { ...prev, subtitlesData };
  });
};

/**
 * Browser captions for the meeting, mounted once for the whole call.
 *
 * Runs this browser's speech recognition on its own microphone whenever
 * anyone in the room wants captions (the local toggle, or a participant with
 * `requestingTranscription` set), broadcasts the results as Jigasi-shaped
 * transcription-result endpoint messages, shows the local speaker's own
 * captions through the context's subtitlesData, and records every final line
 * (own and incoming) in the transcript store.
 */
export const useLiveCaptions = () => {
  const {
    roomInstance,
    roomCode,
    userID,
    userName,
    isRoomJoined,
    isUserSubtitlesOn,
    subtitleLanguage,
    isLocalAudioMuted,
    localAudioTrack,
    participantsListing,
    setState,
  } = useJitsi();

  /* Re-evaluated when someone's caption properties change or people come and go. */
  const [requestsVersion, setRequestsVersion] = useState(0);

  useEffect(() => {
    transcriptStore.beginSession(String(roomCode || ''));
    captionStatusStore.update({ viewerOptedIn: false });
  }, [roomCode]);

  useEffect(() => {
    if (isUserSubtitlesOn) captionStatusStore.update({ viewerOptedIn: true });
  }, [isUserSubtitlesOn, roomCode]);

  useEffect(() => {
    const events = conferenceEvents();
    if (!roomInstance?.on || !events.PARTICIPANT_PROPERTY_CHANGED) return;
    const onPropertyChanged = (_participant: any, name: string) => {
      if (name === P_NAME_REQUESTING_TRANSCRIPTION || name === P_NAME_TRANSCRIPTION_LANGUAGE) {
        setRequestsVersion((v) => v + 1);
      }
    };
    const onMembership = () => setRequestsVersion((v) => v + 1);
    roomInstance.on(events.PARTICIPANT_PROPERTY_CHANGED, onPropertyChanged);
    if (events.USER_JOINED) roomInstance.on(events.USER_JOINED, onMembership);
    if (events.USER_LEFT) roomInstance.on(events.USER_LEFT, onMembership);
    return () => {
      roomInstance.off?.(events.PARTICIPANT_PROPERTY_CHANGED, onPropertyChanged);
      if (events.USER_JOINED) roomInstance.off?.(events.USER_JOINED, onMembership);
      if (events.USER_LEFT) roomInstance.off?.(events.USER_LEFT, onMembership);
    };
  }, [roomInstance]);

  const remoteRequests = useMemo(() => {
    try {
      return collectCaptionRequests(roomInstance?.getParticipants?.() || []);
    } catch {
      return { count: 0, languages: [] as string[] };
    }
    // participantsListing / requestsVersion are the change signals for getParticipants().
  }, [roomInstance, participantsListing, requestsVersion]);

  const localLanguage = isUserSubtitlesOn
    ? (COUNTRY_CODES as Record<string, string[]>)[subtitleLanguage || 'en']?.[1] || 'en-US'
    : null;
  const language = pickRecognitionLanguage(localLanguage, remoteRequests.languages);
  const wanted = Boolean(
    roomInstance && isRoomJoined && (isUserSubtitlesOn || remoteRequests.count > 0),
  );
  const micLive = Boolean(localAudioTrack) && !isLocalAudioMuted;
  const shouldListen = wanted && micLive;

  /* Latest values for the recognition and message callbacks. */
  const latest = useRef({
    roomInstance,
    userID,
    userName,
    language,
    isUserSubtitlesOn,
    subtitleLanguage,
    setState,
  });
  latest.current = {
    roomInstance,
    userID,
    userName,
    language,
    isUserSubtitlesOn,
    subtitleLanguage,
    setState,
  };

  const recognizerRef = useRef<SpeechCaptioner | null>(null);
  const utteranceIdRef = useRef<string | null>(null);
  const throttleRef = useRef<ReturnType<typeof createThrottle<string>> | null>(null);

  useEffect(() => {
    let lastRelayedInterimAt = 0;

    const send = (payload: TranscriptionPayload) => {
      const room = latest.current.roomInstance;
      if (!room) return;
      try {
        room.sendEndpointMessage('', payload);
        return;
      } catch {
        // Bridge channel not open: fall back to the XMPP MUC below.
      }
      // Over XMPP keep interims sparse (the MUC is rate limited); finals always go.
      const now = Date.now();
      if (payload.is_interim && now - lastRelayedInterimAt < RELAY_INTERIM_INTERVAL_MS) return;
      if (payload.is_interim) lastRelayedInterimAt = now;
      try {
        room.sendMessage(wrapCaptionRelay(payload));
      } catch (error) {
        console.warn('[captions] could not send caption', error);
      }
    };

    const emit = (text: string, isFinal: boolean, confidence = 0) => {
      const { userID: myId, userName: myName, language: lang, isUserSubtitlesOn: showOwn } =
        latest.current;
      const messageId = utteranceIdRef.current || createMessageId();
      utteranceIdRef.current = messageId;
      const payload = buildTranscriptionPayload({
        participantId: String(myId || ''),
        participantName: String(myName || ''),
        messageId,
        language: lang,
        text,
        isFinal,
        confidence,
      });
      send(payload);

      // The context only shows captions from others; show your own the same way.
      if (showOwn) upsertSubtitleLine(latest.current.setState, payload);

      if (isFinal) {
        transcriptStore.add({
          participantId: payload.participant.id,
          speaker: payload.participant.name,
          messageId: payload.message_id,
          text,
          timestamp: payload.timestamp,
          language: payload.language,
        });
        utteranceIdRef.current = null;
      }
    };

    const throttle = createThrottle<string>((text) => emit(text, false), INTERIM_SEND_INTERVAL_MS);
    throttleRef.current = throttle;

    const recognizer = new SpeechCaptioner({
      onInterim: (text) => throttle.call(text),
      onFinal: (text, confidence) => {
        throttle.cancel();
        emit(text, true, confidence);
      },
      onStatus: (status, message) => captionStatusStore.update({ status, message }),
    });
    recognizerRef.current = recognizer;
    captionStatusStore.update({ supported: recognizer.supported, ...recognizer.getStatus() });

    return () => {
      throttle.cancel();
      recognizer.destroy();
      recognizerRef.current = null;
      throttleRef.current = null;
      utteranceIdRef.current = null;
      captionStatusStore.update({ wanted: false, muted: false, status: 'idle', message: '' });
    };
  }, []);

  useEffect(() => {
    captionStatusStore.update({ wanted, muted: wanted && !micLive });
    const recognizer = recognizerRef.current;
    if (!recognizer) return;
    if (shouldListen) {
      recognizer.start(language);
    } else {
      throttleRef.current?.cancel();
      utteranceIdRef.current = null;
      recognizer.stop();
    }
  }, [shouldListen, wanted, micLive, language]);

  /*
   * Incoming captions: final lines from everyone else go into the transcript
   * history; captions that arrived in the XMPP relay envelope are shown here
   * (the context's listener only understands the bare transcription-result).
   */
  useEffect(() => {
    const events = conferenceEvents();
    if (!roomInstance?.on || !events.ENDPOINT_MESSAGE_RECEIVED) return;
    const onMessage = (participant: any, data: any) => {
      const relayed = unwrapCaptionRelay(data);
      const payload = relayed || data;
      const caption = parseTranscriptionMessage(payload);
      if (!caption) return;
      const senderId = String(participant?.getId?.() || participant?._id || '');
      const speakerId = caption.participantId || senderId;
      if (!speakerId || speakerId === String(latest.current.userID || '')) return;

      if (relayed && latest.current.isUserSubtitlesOn) {
        const viewerLanguage =
          (COUNTRY_CODES as Record<string, string[]>)[latest.current.subtitleLanguage || 'en']?.[0] ||
          'en';
        if (isShownToViewer(relayed, viewerLanguage)) {
          upsertSubtitleLine(latest.current.setState, {
            ...relayed,
            participant: { id: speakerId, name: caption.participantName },
          });
        }
      }

      if (!caption.isFinal) return;
      transcriptStore.add({
        participantId: speakerId,
        speaker: caption.participantName || participant?.getDisplayName?.() || '',
        messageId: caption.messageId,
        text: caption.text,
        timestamp: caption.timestamp,
        language: caption.language,
      });
    };
    roomInstance.on(events.ENDPOINT_MESSAGE_RECEIVED, onMessage);
    return () => {
      roomInstance.off?.(events.ENDPOINT_MESSAGE_RECEIVED, onMessage);
    };
  }, [roomInstance]);
};
