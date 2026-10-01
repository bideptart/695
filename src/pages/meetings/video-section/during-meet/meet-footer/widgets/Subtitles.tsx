import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const normalizeJid = (value: string = '') =>
  String(value || '')
    .trim()
    .split('/')
    .pop()
    ?.toLowerCase() || '';

const getChatUserNameByJid = (users: any[] = [], jid = '') => {
  const normalizedJid = normalizeJid(jid);
  if (!normalizedJid || !Array.isArray(users)) return '';

  const matchedUser = users.find((chatUser: any) => {
    const candidates = [
      chatUser?.jid,
      chatUser?.user_jid,
      chatUser?.meeting_jid,
      chatUser?.jitsi_jid,
      chatUser?.jitsiJid,
    ]
      .map((candidate) => normalizeJid(candidate))
      .filter(Boolean);

    return candidates.includes(normalizedJid);
  });

  if (!matchedUser) return '';
  return (
    matchedUser?.name ||
    `${matchedUser?.first_name || ''} ${matchedUser?.last_name || ''}`.trim() ||
    ''
  );
};

const formatSubtitleTime = (value: any) => {
  if (!value) return '';
  const time = typeof value === 'number' ? new Date(value) : new Date(String(value));
  if (Number.isNaN(time.getTime())) return '';
  return time.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
};

const getStoredSubtitleText = (subtitle: any) => {
  const textValue = subtitle?.text;
  if (typeof textValue === 'string') {
    return textValue.trim();
  }

  if (textValue && typeof textValue === 'object' && !Array.isArray(textValue)) {
    const firstObjectText = Object.values(textValue).find(
      (value) => typeof value === 'string' && String(value || '').trim(),
    ) as string | undefined;
    return String(firstObjectText || '').trim();
  }

  const textByLanguage = subtitle?.text_by_language;
  if (textByLanguage && typeof textByLanguage === 'object' && !Array.isArray(textByLanguage)) {
    const firstMappedText = Object.values(textByLanguage).find(
      (value) => typeof value === 'string' && String(value || '').trim(),
    ) as string | undefined;
    return String(firstMappedText || '').trim();
  }

  return '';
};

export type SubtitleLine = {
  key: string;
  speaker: string;
  text: string;
  time: string;
  fingerprint: string;
};

/*
 * Subtitle lines for this meeting with speaker names resolved: socket
 * subtitles when the server sends them, else the ones from the Jitsi
 * transcriber. Shared by the transcript panel and the captions pill.
 */
export const useSubtitleLines = (): SubtitleLine[] => {
  const {
    roomCode,
    participantsListing = [],
    userID = '',
    userName = '',
    subtitlesData: jitsiSubtitles = [],
  } = useJitsi();
  const { meetingSubtitlesByChatId = {}, allChats = [] } = useSocketEvents();

  const subtitlesChatKey =
    roomCode && meetingSubtitlesByChatId?.[roomCode]
      ? roomCode
      : Object.keys(meetingSubtitlesByChatId || {}).find(
          (key) => key === roomCode || key.endsWith(`_${roomCode}`),
        ) || '';

  const socketSubtitles = Array.isArray(meetingSubtitlesByChatId?.[subtitlesChatKey])
    ? meetingSubtitlesByChatId[subtitlesChatKey]
    : [];

  const subtitlesArray = socketSubtitles.length ? socketSubtitles : jitsiSubtitles;
  const currentChat = allChats?.find((chat: any) => chat?.chatId === roomCode);

  return useMemo(() => {
    const getSpeakerName = (subtitle: any) => {
      const normalizedIncomingJid = normalizeJid(subtitle?.jid || subtitle?.participant || '');
      const normalizedLocalJid = normalizeJid(userID);

      if (
        normalizedIncomingJid &&
        normalizedLocalJid &&
        normalizedIncomingJid === normalizedLocalJid
      ) {
        return userName || 'You';
      }

      const participant = Array.isArray(participantsListing)
        ? participantsListing.find((item: any) => normalizeJid(item?._id) === normalizedIncomingJid)
        : null;

      if (participant?._displayName) {
        return participant._displayName;
      }

      const chatUserName = getChatUserNameByJid(currentChat?.users || [], normalizedIncomingJid);
      if (chatUserName) return chatUserName;

      return subtitle?.username || 'Unknown';
    };

    return (subtitlesArray || [])
      .map((subtitle: any, index: number) => {
        const text = getStoredSubtitleText(subtitle);
        return {
          key: String(subtitle?.message_id || subtitle?.participant || subtitle?.jid || index),
          speaker: text ? getSpeakerName(subtitle) : '',
          text,
          time: formatSubtitleTime(subtitle?.timestamp),
          fingerprint: `${subtitle?.message_id || ''}|${subtitle?.timestamp || ''}|${text}`,
        };
      })
      .filter((line: SubtitleLine) => Boolean(line.text));
  }, [subtitlesArray, userID, userName, participantsListing, currentChat?.users]);
};

/** Captions pill over the stage: the latest line only. */
export const CaptionsPill = () => {
  const lines = useSubtitleLines();
  const last = lines[lines.length - 1];
  if (!last) return null;
  return (
    <div className="live-captions" aria-live="polite">
      <strong>{last.speaker}:</strong> <span>{last.text}</span>
    </div>
  );
};

/** Transcript panel tab. */
const Subtitles = () => {
  const subtitlesToDisplay = useSubtitleLines();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevLastMessageFingerprintRef = useRef('');
  const isFirstRenderRef = useRef(true);
  const isAtBottomRef = useRef(true);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [newMessageCount, setNewMessageCount] = useState(0);

  const lastMessageFingerprint =
    subtitlesToDisplay?.[subtitlesToDisplay.length - 1]?.fingerprint || '';

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
  };

  const getBottomThreshold = (container: HTMLDivElement) =>
    Math.max(24, Math.min(96, Math.round(container.clientHeight * 0.08)));

  const getDistanceFromBottom = (container: HTMLDivElement) =>
    Math.max(0, container.scrollHeight - container.scrollTop - container.clientHeight);

  const updateScrollState = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const threshold = getBottomThreshold(container);
    const distanceFromBottom = getDistanceFromBottom(container);
    const atBottom = distanceFromBottom <= threshold;

    isAtBottomRef.current = atBottom;
    setIsAtBottom(atBottom);
    if (atBottom) {
      setNewMessageCount(0);
    }
  }, []);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      prevLastMessageFingerprintRef.current = lastMessageFingerprint;
      scrollToBottom('auto');
      return;
    }

    if (
      !lastMessageFingerprint ||
      prevLastMessageFingerprintRef.current === lastMessageFingerprint
    ) {
      return;
    }

    if (isAtBottomRef.current) {
      scrollToBottom('auto');
    } else {
      setNewMessageCount((prev) => prev + 1);
    }

    prevLastMessageFingerprintRef.current = lastMessageFingerprint;
  }, [lastMessageFingerprint]);

  useEffect(() => {
    updateScrollState();
  }, [subtitlesToDisplay, updateScrollState]);

  return (
    <div className="live-transcript">
      <div ref={scrollContainerRef} onScroll={updateScrollState} className="live-transcript-list">
        {subtitlesToDisplay.length ? (
          <>
            {subtitlesToDisplay.map((line) => (
              <div key={line.key} className="live-transcript-line">
                <div className="live-msg-meta">
                  <strong>{line.speaker}</strong>
                  {line.time ? <time>{line.time}</time> : null}
                </div>
                <div className="live-bubble">{line.text}</div>
              </div>
            ))}
            <div ref={bottomRef} />
          </>
        ) : (
          <div className="live-empty">No transcript yet. Captions appear here as people speak.</div>
        )}
      </div>
      {!isAtBottom && newMessageCount > 0 ? (
        <button
          type="button"
          onClick={() => {
            scrollToBottom('smooth');
            setNewMessageCount(0);
          }}
          className="live-new-lines"
        >
          <ChevronDown className="h-4 w-4" />
          {newMessageCount > 1 ? `${newMessageCount} new` : 'New'}
        </button>
      ) : null}
    </div>
  );
};

export default Subtitles;
