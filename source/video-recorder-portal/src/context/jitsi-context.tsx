import useJitsiScript from '@/hooks/use-jitsi-script';
import { getEnv } from '@/lib/utils';
import { conference } from '@/lib/conference';
import { createContext, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initOptions, jitsiConfig } from './jitsi-config';

const WHITEBOARD_COMMAND = 'WHITEBOARD_ACTION';

type RemoteTrackBucket = {
  audio?: any;
  camera?: any;
  desktop?: any;
};

type JoinMeetingParams = {
  meetingCode?: string;
  displayName?: string;
  xmppId?: string;
  xmppPassword?: string;
  configOverrides?: Record<string, unknown>;
  interfaceConfigOverrides?: Record<string, unknown>;
  useHostPageLocalStorage?: boolean;
  localStorageContent?: Record<string, unknown>;
};

type JitsiContextType = {
  isJitsiLoaded: boolean;
  roomCode: string;
  isConnecting: boolean;
  isConnectionReady: boolean;
  isRoomJoined: boolean;
  connectionError: string;
  meetingEndedReason: string;
  meetingName: string;
  userName: string;
  userID: string;
  isHost: boolean;
  roomInstance: any;
  localAudioTrack: any;
  localVideoTrack: any;
  desktopAudioTrack: any;
  desktopVideoTrack: any;
  isLocalAudioMuted: boolean;
  isLocalVideoMuted: boolean;
  isHandRaised: boolean;
  remoteHandRaised: string[];
  isScreenShareEnabled: boolean;
  remoteTracks: Record<string, RemoteTrackBucket>;
  participantsIds: Set<string>;
  participantsListing: any[];
  dominantSpeaker: string;
  currentActiveScreenShareId: string;
  connectionQuality: Record<string, any>;
  audioLevels: Record<string, number>;
  whiteBoardState: any;
  isUserSubtitlesOn: boolean;
  setRoomCode: (code: string) => void;
  joinMeeting: (params?: JoinMeetingParams) => Promise<void>;
  leaveMeeting: (reason?: string) => Promise<void>;
  handlePresentatingView: (participantId?: string) => void;
};

const initialContext: JitsiContextType = {
  isJitsiLoaded: false,
  roomCode: '',
  isConnecting: false,
  isConnectionReady: false,
  isRoomJoined: false,
  connectionError: '',
  meetingEndedReason: '',
  meetingName: '',
  userName: 'Guest',
  userID: '',
  isHost: false,
  roomInstance: null,
  localAudioTrack: null,
  localVideoTrack: null,
  desktopAudioTrack: null,
  desktopVideoTrack: null,
  isLocalAudioMuted: false,
  isLocalVideoMuted: false,
  isHandRaised: false,
  remoteHandRaised: [],
  isScreenShareEnabled: false,
  remoteTracks: {},
  participantsIds: new Set(),
  participantsListing: [],
  dominantSpeaker: '',
  currentActiveScreenShareId: '',
  connectionQuality: {},
  audioLevels: {},
  whiteBoardState: {},
  isUserSubtitlesOn: false,
  setRoomCode: () => undefined,
  joinMeeting: async () => undefined,
  leaveMeeting: async () => undefined,
  handlePresentatingView: () => undefined,
};

export const JitsiContext = createContext<JitsiContextType>(initialContext);

const normalizeParticipantId = (id: unknown) => {
  if (!id) return '';
  const raw = String(id).trim();
  return raw.includes('/') ? raw.split('/').pop() || raw : raw;
};

const getParticipantRawId = (participant: any) => {
  return String(participant?._id || participant?.getId?.() || '').trim();
};

const idsMatch = (a: unknown, b: unknown) => {
  const rawA = String(a || '').trim();
  const rawB = String(b || '').trim();
  if (!rawA || !rawB) return false;
  return rawA === rawB || normalizeParticipantId(rawA) === normalizeParticipantId(rawB);
};

const coerceBoolean = (value: unknown) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return !!value;
};

const parseJsonSafely = (value: any) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return !!value && typeof value === 'object' && !Array.isArray(value);
};

const mergeDeep = (base: Record<string, any>, overrides: Record<string, unknown>) => {
  const merged: Record<string, any> = { ...base };

  Object.entries(overrides).forEach(([key, value]) => {
    if (isPlainObject(value) && isPlainObject(merged[key])) {
      merged[key] = mergeDeep(merged[key] as Record<string, any>, value);
      return;
    }
    merged[key] = value;
  });

  return merged;
};

const syncHostPageLocalStorage = (payload?: Record<string, unknown>) => {
  if (!payload || typeof window === 'undefined') return;

  Object.entries(payload).forEach(([key, value]) => {
    if (!key) return;

    try {
      if (value === null || value === undefined) {
        window.localStorage.removeItem(key);
        return;
      }

      if (typeof value === 'string') {
        window.localStorage.setItem(key, value);
        return;
      }

      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore localStorage errors
    }
  });
};

const parseWhiteboardCommandPayload = (payload: any, fromId = '') => {
  if (!payload) return null;
  const actionValue = payload?.value ?? payload?.attributes?.action ?? payload?.action ?? payload;
  const parsedAction = typeof actionValue === 'string' ? parseJsonSafely(actionValue) : actionValue;
  if (!parsedAction || typeof parsedAction !== 'object') return null;
  const hasWhiteboardToggle = Object.prototype.hasOwnProperty.call(parsedAction, 'isWhiteBoardopen');
  return {
    ...parsedAction,
    ...(hasWhiteboardToggle
      ? { isWhiteBoardopen: coerceBoolean(parsedAction?.isWhiteBoardopen) }
      : {}),
    startedBy: normalizeParticipantId(parsedAction?.startedBy || fromId) || parsedAction?.startedBy || '',
  };
};

const disposeTrack = (track: any) => {
  if (!track) return;
  try {
    track.track?.stop?.();
  } catch {
    // ignore
  }
  try {
    track.dispose?.();
  } catch {
    // ignore
  }
};

const RESERVED_ROOM_PREFIXES = ['qa_', 'live_', 'dev_'];

const hasReservedRoomPrefix = (code: string) => {
  const normalizedCode = String(code || '').trim().toLowerCase();
  return RESERVED_ROOM_PREFIXES.some((prefix) => normalizedCode.startsWith(prefix));
};

const buildSluggedRoomCode = (roomCode: string, slug: string) => {
  const code = String(roomCode || '').trim();
  const normalizedSlug = String(slug || '').trim();
  if (!code) return '';
  if (!normalizedSlug) return code;
  if (hasReservedRoomPrefix(code)) return code;
  if (code.toLowerCase().startsWith(`${normalizedSlug.toLowerCase()}_`)) return code;
  return `${normalizedSlug}_${code}`;
};

const buildConferenceRoomName = (roomCode: string) => {
  const slug = String(getEnv()?.VITE_APP_SLUG || '').trim();
  return buildSluggedRoomCode(roomCode, slug);
};

const getTrackTypeKey = (track: any) => {
  if (!track) return '';
  const videoType = track?.videoType || track?.getVideoType?.();
  if (videoType === 'desktop') return 'desktop';
  const mediaType = track?.getType?.();
  if (mediaType === 'video') return 'camera';
  if (mediaType === 'audio') return 'audio';
  return '';
};

export const JitsiContextProvider = ({ children }: { children: ReactNode }) => {
  const { isLoaded: isJitsiLoaded } = useJitsiScript();

  const [roomCode, setRoomCodeState] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnectionReady, setIsConnectionReady] = useState(false);
  const [isRoomJoined, setIsRoomJoined] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [meetingEndedReason, setMeetingEndedReason] = useState('');
  const [meetingName, setMeetingName] = useState('');
  const [userName, setUserName] = useState('Guest');
  const [userID, setUserID] = useState('');
  const [roomInstance, setRoomInstance] = useState<any>(null);

  const [localAudioTrack, setLocalAudioTrack] = useState<any>(null);
  const [localVideoTrack, setLocalVideoTrack] = useState<any>(null);
  const [remoteTracks, setRemoteTracks] = useState<Record<string, RemoteTrackBucket>>({});
  const [participantsIds, setParticipantsIds] = useState<Set<string>>(new Set());
  const [participantsListing, setParticipantsListing] = useState<any[]>([]);
  const [dominantSpeaker, setDominantSpeaker] = useState('');
  const [currentActiveScreenShareId, setCurrentActiveScreenShareId] = useState('');
  const [connectionQuality, setConnectionQuality] = useState<Record<string, any>>({});
  const [audioLevels, setAudioLevels] = useState<Record<string, number>>({});
  const [remoteHandRaised, setRemoteHandRaised] = useState<string[]>([]);
  const [whiteBoardState, setWhiteBoardState] = useState<any>({});

  const joiningRef = useRef(false);
  const connectionRef = useRef<any>(null);
  const conferenceCleanupRef = useRef<(() => void) | null>(null);
  const connectionCleanupRef = useRef<(() => void) | null>(null);
  const leaveMeetingRef = useRef<((reason?: string) => Promise<void>) | null>(null);
  const joinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setRoomCode = useCallback((code: string) => {
    setRoomCodeState(code.trim());
  }, []);

  const upsertParticipant = useCallback((participant: any) => {
    const participantId = getParticipantRawId(participant);
    if (!participantId) return;

    setParticipantsIds((prev) => {
      if (prev.has(participantId)) return prev;
      const next = new Set(prev);
      next.add(participantId);
      return next;
    });

    setParticipantsListing((prev) => {
      const index = prev.findIndex((item) => idsMatch(getParticipantRawId(item), participantId));
      if (index === -1) return [...prev, participant];
      const next = [...prev];
      next[index] = participant;
      return next;
    });
  }, []);

  const syncParticipantsFromRoom = useCallback((room?: any) => {
    const activeRoom = room || roomInstance;
    if (!activeRoom) return;
    const list = activeRoom.getParticipants?.() || [];
    if (!list.length) return;

    setParticipantsIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      list.forEach((participant: any) => {
        const id = getParticipantRawId(participant);
        if (!id) return;
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setParticipantsListing((prev) => {
      let changed = false;
      const next = [...prev];
      list.forEach((participant: any) => {
        const id = getParticipantRawId(participant);
        if (!id) return;
        const index = next.findIndex((item) => idsMatch(getParticipantRawId(item), id));
        if (index === -1) {
          next.push(participant);
          changed = true;
        } else if (next[index] !== participant) {
          next[index] = participant;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [roomInstance]);

  const cleanupLocalMediaTracks = useCallback(() => {
    disposeTrack(localAudioTrack);
    disposeTrack(localVideoTrack);
    setLocalAudioTrack(null);
    setLocalVideoTrack(null);
  }, [localAudioTrack, localVideoTrack]);

  const removeParticipantById = useCallback((participantIdRaw: string) => {
    const participantId = String(participantIdRaw || '').trim();
    if (!participantId) return;

    setParticipantsIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => !idsMatch(id, participantId)));
      return next.size === prev.size ? prev : next;
    });

    setParticipantsListing((prev) => {
      const next = prev.filter((participant) => !idsMatch(getParticipantRawId(participant), participantId));
      return next.length === prev.length ? prev : next;
    });

    setRemoteTracks((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.keys(next).forEach((key) => {
        if (idsMatch(key, participantId)) {
          delete next[key];
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setConnectionQuality((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.keys(next).forEach((key) => {
        if (idsMatch(key, participantId)) {
          delete next[key];
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setAudioLevels((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.keys(next).forEach((key) => {
        if (idsMatch(key, participantId)) {
          delete next[key];
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setRemoteHandRaised((prev) => prev.filter((id) => !idsMatch(id, participantId)));

    setCurrentActiveScreenShareId((prev) => (idsMatch(prev, participantId) ? '' : prev));

    setWhiteBoardState((prev: any) => {
      const ownerLeft = prev?.isWhiteBoardopen && idsMatch(prev?.startedBy, participantId);
      return ownerLeft ? { ...prev, isWhiteBoardopen: false, updatedAt: Date.now() } : prev;
    });
  }, []);

  const leaveMeeting = useCallback(async (reason = '') => {
    joiningRef.current = false;

    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }

    conferenceCleanupRef.current?.();
    conferenceCleanupRef.current = null;

    const room = roomInstance;
    setRoomInstance(null);
    conference._room = null;

    if (room) {
      try {
        await room.leave();
      } catch {
        // ignore
      }
    }

    cleanupLocalMediaTracks();

    connectionCleanupRef.current?.();
    connectionCleanupRef.current = null;

    const connection = connectionRef.current;
    connectionRef.current = null;

    if (connection) {
      try {
        connection.disconnect();
      } catch {
        // ignore
      }
    }

    setIsConnecting(false);
    setIsConnectionReady(false);
    setIsRoomJoined(false);
    setUserID('');
    setMeetingName('');
    setRemoteTracks({});
    setParticipantsIds(new Set());
    setParticipantsListing([]);
    setDominantSpeaker('');
    setCurrentActiveScreenShareId('');
    setConnectionQuality({});
    setAudioLevels({});
    setRemoteHandRaised([]);
    setWhiteBoardState({});

    if (reason) setMeetingEndedReason(reason);
  }, [cleanupLocalMediaTracks, roomInstance]);

  useEffect(() => {
    leaveMeetingRef.current = leaveMeeting;
  }, [leaveMeeting]);

  const attachConferenceListeners = useCallback((room: any) => {
    const events = window.JitsiMeetJS.events;
    const conferenceEvents = events.conference;
    const connectionQualityEvents = events.connectionQuality || {};
    const subscriptions: Array<{ event: string; handler: (...args: any[]) => void }> = [];

    const on = (eventName: string, handler: (...args: any[]) => void) => {
      room.on(eventName, handler);
      subscriptions.push({ event: eventName, handler });
    };

    const updateConstraints = (count?: number) => {
      const participantCount = count ?? (room.getParticipants?.()?.length || 0) + 1;
      let maxHeight = 720;
      const lastN = 25;
      if (participantCount === 1) {
        maxHeight = 2160;
      }
      else if (participantCount <= 2) {
        maxHeight = 1080;
      } else if (participantCount <= 4) {
        maxHeight = 720;
      } else if (participantCount <= 10) {
        maxHeight = 360;
      } else {
        maxHeight = 180;
      }

      try {
        if (typeof room.setReceiverConstraints === 'function') {
          room.setReceiverConstraints({
            lastN,
            defaultConstraints: { maxHeight },
          });
          console.log('[JITSI][CONSTRAINTS_UPDATED]', { participantCount, maxHeight, lastN });
        } else if (typeof room.setReceiverVideoConstraint === 'function') {
          room.setReceiverVideoConstraint(maxHeight);
          console.log('[JITSI][CONSTRAINTS_UPDATED_LEGACY]', { participantCount, maxHeight });
        }
      } catch (error) {
        console.error('[JITSI][CONSTRAINTS_ERROR]', error);
      }
    };

    const onTrackAdded = (track: any) => {
      if (track.isLocal?.()) return;

      const participantId = String(track.getParticipantId?.() || '').trim();
      if (!participantId) return;

      const trackType = getTrackTypeKey(track);
      if (!trackType) return;

      setRemoteTracks((prev) => {
        const normalizedId = normalizeParticipantId(participantId);
        const baseBucket = {
          ...(prev[participantId] || {}),
          ...(normalizedId ? prev[normalizedId] || {} : {}),
        };
        const nextBucket = { ...baseBucket, [trackType]: track };
        return {
          ...prev,
          [participantId]: nextBucket,
          ...(normalizedId ? { [normalizedId]: nextBucket } : {}),
        };
      });

      setParticipantsIds((prev) => {
        if (prev.has(participantId)) return prev;
        const next = new Set(prev);
        next.add(participantId);
        return next;
      });

      if (trackType === 'desktop') {
        setCurrentActiveScreenShareId((prev) => prev || participantId);
      }

      const roomParticipant = room.getParticipants?.()?.find((participant: any) =>
        idsMatch(getParticipantRawId(participant), participantId),
      );
      if (roomParticipant) {
        upsertParticipant(roomParticipant);
      }

      const displayName = roomParticipant?._displayName || roomParticipant?.getDisplayName?.() || '';
      const isMuted = Boolean(track?.isMuted?.() ?? track?.muted);
      const hasStream = Boolean(track?.stream);
      const videoType = track?.videoType || track?.getVideoType?.() || '';

      console.log('[JITSI][TRACK_ADDED]', {
        participantId,
        normalizedParticipantId: normalizeParticipantId(participantId),
        displayName,
        trackType,
        videoType,
        isMuted,
        hasStream,
      });
    };

    const onTrackRemoved = (track: any) => {
      if (track.isLocal?.()) return;

      const participantId = String(track.getParticipantId?.() || '').trim();
      if (!participantId) return;

      const trackType = getTrackTypeKey(track);
      if (!trackType) return;

      setRemoteTracks((prev) => {
        const next = { ...prev };

        const key = Object.keys(next).find((id) => idsMatch(id, participantId));
        if (!key) return prev;

        const bucket = { ...next[key] };
        delete bucket[trackType as keyof RemoteTrackBucket];

        if (!Object.keys(bucket).length) {
          delete next[key];
        } else {
          next[key] = bucket;
        }

        if (trackType === 'desktop') {
          setCurrentActiveScreenShareId((current) => {
            if (!idsMatch(current, key)) return current;
            const nextSharer = Object.keys(next).find((id) => !!next[id]?.desktop);
            return nextSharer || '';
          });
        }

        return next;
      });

      console.log('[JITSI][TRACK_REMOVED]', {
        participantId,
        normalizedParticipantId: normalizeParticipantId(participantId),
        trackType,
        videoType: track?.videoType || track?.getVideoType?.() || '',
      });
    };

    const whiteboardCommandListener = (payload: any, from: string) => {
      const parsedPayload = parseWhiteboardCommandPayload(payload, from);
      if (!parsedPayload) return;
      setWhiteBoardState((prev: any) => ({ ...prev, ...parsedPayload }));
    };

    room.addCommandListener(WHITEBOARD_COMMAND, whiteboardCommandListener);

    on(conferenceEvents.TRACK_ADDED, onTrackAdded);
    on(conferenceEvents.TRACK_REMOVED, onTrackRemoved);

    on(conferenceEvents.CONFERENCE_JOINED, () => {
      if (joinTimeoutRef.current) {
        clearTimeout(joinTimeoutRef.current);
        joinTimeoutRef.current = null;
      }

      setIsRoomJoined(true);
      setIsConnecting(false);
      joiningRef.current = false;

      const localId = room.myUserId?.() || '';
      setUserID(localId);
      try {
        room.setLocalParticipantProperty('ISJOINED', `${true}`);
      } catch {
        // ignore
      }

      syncParticipantsFromRoom(room);

      const existingTracks = room.getRemoteTracks?.() || [];
      existingTracks.forEach((track: any) => onTrackAdded(track));

      updateConstraints();

      console.log('[JITSI][JOINED]', {
        myUserId: localId,
        participantsFromRoom: (room.getParticipants?.() || []).map((participant: any) =>
          getParticipantRawId(participant),
        ),
      });
    });

    on(conferenceEvents.CONFERENCE_LEFT, () => {
      setIsRoomJoined(false);
    });

    if (conferenceEvents.CONFERENCE_FAILED) {
      on(conferenceEvents.CONFERENCE_FAILED, (error: any) => {
        joiningRef.current = false;
        setIsConnecting(false);
        setIsRoomJoined(false);
        setConnectionError(error?.message || error?.name || 'Failed to join the conference.');
      });
    }

    if (conferenceEvents.CONFERENCE_ERROR) {
      on(conferenceEvents.CONFERENCE_ERROR, (error: any) => {
        joiningRef.current = false;
        setIsConnecting(false);
        setConnectionError(error?.message || error?.name || 'Conference error occurred.');
      });
    }

    on(conferenceEvents.USER_JOINED, (id: string, participant: any) => {
      console.log("Participant Joined", participant);
      if (participant) {
        upsertParticipant(participant);
      } else {
        syncParticipantsFromRoom(room);
      }

      if (id && !participant) {
        setParticipantsIds((prev) => {
          if (prev.has(id)) return prev;
          const next = new Set(prev);
          next.add(id);
          return next;
        });
      }
      updateConstraints();
    });

    on(conferenceEvents.USER_LEFT, (id: string) => {
      removeParticipantById(id);
      updateConstraints();
    });

    on(conferenceEvents.SUBJECT_CHANGED, (subject: string) => {
      setMeetingName(subject || '');
    });

    on(conferenceEvents.DOMINANT_SPEAKER_CHANGED, (id: string) => {
      setDominantSpeaker(id || '');
      if (id) {
        try {
          if (typeof room.setReceiverConstraints === 'function') {
            const participantCount = (room.getParticipants?.()?.length || 0) + 1;
            let maxHeight = 720;
            if (participantCount > 4) maxHeight = 180;
            else if (participantCount > 2) maxHeight = 360;

            room.setReceiverConstraints({
              lastN: 25,
              selectedEndpoints: [id],
              defaultConstraints: { maxHeight },
              constraints: {
                [id]: { maxHeight: 720 },
              },
            });
          }
        } catch (error) {
          console.error('[JITSI][DOMINANT_SPEAKER_CONSTRAINTS_ERROR]', error);
        }
      }
    });

    on(conferenceEvents.TRACK_MUTE_CHANGED, (track: any) => {
      if (track.isLocal?.()) return;
      onTrackAdded(track);
    });

    on(conferenceEvents.PARTICIPANT_PROPERTY_CHANGED, (participant: any, key: string, _old: string, value: string) => {
      if (participant) {
        upsertParticipant(participant);
      }

      if (key === 'ISJOINED' && value === 'true' && participant) {
        upsertParticipant(participant);
      }

      if (key === 'HAND_RAISED' && participant) {
        const participantId = getParticipantRawId(participant);
        if (!participantId) return;

        setRemoteHandRaised((prev) => {
          const has = prev.some((id) => idsMatch(id, participantId));
          if (value === 'true' && !has) return [...prev, participantId];
          if (value !== 'true' && has) return prev.filter((id) => !idsMatch(id, participantId));
          return prev;
        });
      }
    });

    on(conferenceEvents.KICKED, (_id: string, reason: string) => {
      void leaveMeeting(reason || 'You have been removed from the meeting.');
    });

    on(conferenceEvents.PARTICIPANT_KICKED, (_guiltyId: string, victimId: string, reason: string) => {
      if (idsMatch(victimId, room.myUserId?.())) {
        void leaveMeeting(reason || 'You have been removed from the meeting.');
      }
    });

    on(conferenceEvents.ENDPOINT_MESSAGE_RECEIVED, (participant: any, message: any) => {
      if (message?.type !== WHITEBOARD_COMMAND) return;
      const parsedPayload = parseWhiteboardCommandPayload(message?.action ?? message, participant?._id);
      if (!parsedPayload) return;
      setWhiteBoardState((prev: any) => ({ ...prev, ...parsedPayload }));
    });

    on(conferenceEvents.TRACK_AUDIO_LEVEL_CHANGED, (id: string, level: number) => {
      if (typeof level !== 'number' || Number.isNaN(level)) return;
      const audioLevel = Math.min(30, Math.max(0, Math.round(level * 100)));
      setAudioLevels((prev) => ({
        ...prev,
        [id]: audioLevel,
        [normalizeParticipantId(id)]: audioLevel,
      }));
    });

    if (connectionQualityEvents.LOCAL_STATS_UPDATED) {
      on(connectionQualityEvents.LOCAL_STATS_UPDATED, (stats: any) => {
        const localRawId = room.myUserId?.() || '';
        if (!localRawId) return;
        setConnectionQuality((prev) => ({
          ...prev,
          [localRawId]: stats,
          [normalizeParticipantId(localRawId)]: stats,
        }));
      });
    }

    if (connectionQualityEvents.REMOTE_STATS_UPDATED) {
      on(connectionQualityEvents.REMOTE_STATS_UPDATED, (id: string, stats: any) => {
        if (!id) return;
        setConnectionQuality((prev) => ({
          ...prev,
          [id]: stats,
          [normalizeParticipantId(id)]: stats,
        }));
      });
    }

    conferenceCleanupRef.current = () => {
      try {
        room.removeCommandListener(WHITEBOARD_COMMAND, whiteboardCommandListener);
      } catch {
        // ignore
      }

      subscriptions.forEach(({ event, handler }) => {
        try {
          room.off(event, handler);
        } catch {
          // ignore
        }
      });
    };
  }, [leaveMeeting, removeParticipantById, syncParticipantsFromRoom, upsertParticipant]);

  const joinMeeting = useCallback(async (params?: JoinMeetingParams) => {
    const nextRoomCode = (params?.meetingCode || roomCode || '').trim();

    if (!nextRoomCode) {
      setConnectionError('Meeting code is missing in URL.');
      return;
    }

    if (!isJitsiLoaded || !window.JitsiMeetJS) {
      setConnectionError('Jitsi script is not loaded yet.');
      return;
    }

    if (joiningRef.current) return;

    joiningRef.current = true;
    setMeetingEndedReason('');
    setConnectionError('');
    setIsConnecting(true);
    setRoomCodeState(nextRoomCode);

    const displayNameFromUrl = params?.displayName || 'Recorder';
    setUserName(displayNameFromUrl);

    try {
      window.JitsiMeetJS.init(initOptions);
    } catch {
      // ignore already initialized
    }

    try {
      window.JitsiMeetJS.setLogLevel(window.JitsiMeetJS.logLevels.ERROR);
    } catch {
      // optional
    }

    let serviceUrl = jitsiConfig.websocket || jitsiConfig.bosh;
    const slug = String(getEnv()?.VITE_APP_SLUG || '').trim();
    const roomCodeForTransport = buildSluggedRoomCode(nextRoomCode, slug);

    serviceUrl += `?room=${roomCodeForTransport}`;

    const runtimeConfigBase = {
      ...jitsiConfig,
      serviceUrl,
      websocketKeepAliveUrl: jitsiConfig.websocketKeepAliveUrl
        ? `${jitsiConfig.websocketKeepAliveUrl}?room=${roomCodeForTransport}`
        : undefined,
    };
    const runtimeConfig = mergeDeep(runtimeConfigBase, {
      ...(params?.configOverrides || {}),
      interfaceConfig: params?.interfaceConfigOverrides || {},
    });
    const conferenceRoomName = buildConferenceRoomName(nextRoomCode);

    console.log('[JITSI][JOIN_ATTEMPT]', {
      roomCode: nextRoomCode,
      conferenceRoomName,
      slug: getEnv()?.VITE_APP_SLUG,
    });

    const connection = new window.JitsiMeetJS.JitsiConnection(null, null, runtimeConfig);
    connectionRef.current = connection;

    const connectionEvents = window.JitsiMeetJS.events.connection;

    const onEstablished = () => {
      setIsConnectionReady(true);

      const room = connection.initJitsiConference(conferenceRoomName, runtimeConfig);
      setRoomInstance(room);
      conference._room = room;

      room.setDisplayName(displayNameFromUrl);
      room.setLocalParticipantProperty('isHost', 'false');
      room.setLocalParticipantProperty('isMember', 'false');
      room.setLocalParticipantProperty('iAmRecorder', 'true');

      attachConferenceListeners(room);
      room.join();
    };

    const onFailed = (err: any) => {
      if (joinTimeoutRef.current) {
        clearTimeout(joinTimeoutRef.current);
        joinTimeoutRef.current = null;
      }

      joiningRef.current = false;
      setIsConnecting(false);
      setIsConnectionReady(false);
      conference._room = null;
      setConnectionError(err?.message || 'Jitsi connection failed.');
    };

    const onDisconnected = () => {
      setIsConnectionReady(false);
    };

    connection.addEventListener(connectionEvents.CONNECTION_ESTABLISHED, onEstablished);
    connection.addEventListener(connectionEvents.CONNECTION_FAILED, onFailed);
    connection.addEventListener(connectionEvents.CONNECTION_DISCONNECTED, onDisconnected);

    connectionCleanupRef.current = () => {
      if (joinTimeoutRef.current) {
        clearTimeout(joinTimeoutRef.current);
        joinTimeoutRef.current = null;
      }

      try {
        connection.removeEventListener(connectionEvents.CONNECTION_ESTABLISHED, onEstablished);
        connection.removeEventListener(connectionEvents.CONNECTION_FAILED, onFailed);
        connection.removeEventListener(connectionEvents.CONNECTION_DISCONNECTED, onDisconnected);
      } catch {
        // ignore
      }
    };

    joinTimeoutRef.current = setTimeout(() => {
      joiningRef.current = false;
      setIsConnecting(false);
      setConnectionError('Joining conference timed out. Please retry with the same meeting code.');
    }, 30000);

    if (params?.useHostPageLocalStorage) {
      syncHostPageLocalStorage(params?.localStorageContent || {});
    }

    const usernameOverride = window.localStorage.getItem('xmpp_username_override')?.trim() || '';
    const passwordOverride = window.localStorage.getItem('xmpp_password_override')?.trim() || '';
    const xmppId = (params?.xmppId || usernameOverride).trim();
    const xmppPassword = (params?.xmppPassword || passwordOverride).trim();
    if (xmppId || xmppPassword) {
      connection.connect({
        id: xmppId,
        password: xmppPassword,
      });
    } else {
      connection.connect();
    }
  }, [attachConferenceListeners, isJitsiLoaded, roomCode]);

  useEffect(() => {
    return () => {
      void leaveMeetingRef.current?.();
    };
  }, []);

  useEffect(() => {
    console.log('[JITSI][STATE]', {
      participantsIds: Array.from(participantsIds || []),
      remoteTrackKeys: Object.keys(remoteTracks || {}),
      currentActiveScreenShareId,
    });
  }, [participantsIds, remoteTracks, currentActiveScreenShareId]);

  const handlePresentatingView = useCallback((participantId?: string) => {
    setCurrentActiveScreenShareId(participantId || '');
  }, []);

  const value = useMemo<JitsiContextType>(() => ({
    isJitsiLoaded,
    roomCode,
    isConnecting,
    isConnectionReady,
    isRoomJoined,
    connectionError,
    meetingEndedReason,
    meetingName,
    userName,
    userID,
    isHost: false,
    roomInstance,
    localAudioTrack,
    localVideoTrack,
    desktopAudioTrack: null,
    desktopVideoTrack: null,
    isLocalAudioMuted: !!localAudioTrack?.isMuted?.(),
    isLocalVideoMuted: !!localVideoTrack?.isMuted?.(),
    isHandRaised: false,
    remoteHandRaised,
    isScreenShareEnabled: !!currentActiveScreenShareId,
    remoteTracks,
    participantsIds,
    participantsListing,
    dominantSpeaker,
    currentActiveScreenShareId,
    connectionQuality,
    audioLevels,
    whiteBoardState,
    isUserSubtitlesOn: false,
    setRoomCode,
    joinMeeting,
    leaveMeeting,
    handlePresentatingView,
  }), [
    isJitsiLoaded,
    roomCode,
    isConnecting,
    isConnectionReady,
    isRoomJoined,
    connectionError,
    meetingEndedReason,
    meetingName,
    userName,
    userID,
    roomInstance,
    localAudioTrack,
    localVideoTrack,
    remoteHandRaised,
    currentActiveScreenShareId,
    remoteTracks,
    participantsIds,
    participantsListing,
    dominantSpeaker,
    connectionQuality,
    audioLevels,
    whiteBoardState,
    setRoomCode,
    joinMeeting,
    leaveMeeting,
    handlePresentatingView,
  ]);

  return <JitsiContext.Provider value={value}>{children}</JitsiContext.Provider>;
};
