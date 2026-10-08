import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { ChevronDown, Download } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UNSUPPORTED_MESSAGE } from '../../captions/recognizer';
import { formatTranscriptText, useCaptionStatus, useTranscriptEntries } from '../../captions/store';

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
 * Speaker names: the local user, then the room's participant list, then the
 * meeting chat's members, then whatever name the caption carried.
 */
const useSpeakerNameResolver = () => {
  const { roomCode, participantsListing = [], userID = '', userName = '' } = useJitsi();
  const { allChats = [] } = useSocketEvents();
  const currentChat = allChats?.find((chat: any) => chat?.chatId === roomCode);
  const chatUsers = currentChat?.users;

  return useCallback(
    (participantId: string, fallbackName = '') => {
      const normalizedIncomingJid = normalizeJid(participantId || '');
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

      const chatUserName = getChatUserNameByJid(chatUsers || [], normalizedIncomingJid);
      if (chatUserName) return chatUserName;

      return fallbackName || 'Unknown';
    },
    [userID, userName, participantsListing, chatUsers],
  );
};

/*
 * Subtitle lines for this meeting with speaker names resolved: socket
 * subtitles when the server sends them, else the latest caption per person
 * (from browser speech recognition or a Jitsi transcriber). Used by the
 * captions pill, and by the transcript tab before any final line exists.
 */
export const useSubtitleLines = (): SubtitleLine[] => {
  const { roomCode, subtitlesData: jitsiSubtitles = [] } = useJitsi();
  const { meetingSubtitlesByChatId = {} } = useSocketEvents();
  const resolveSpeaker = useSpeakerNameResolver();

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

  return useMemo(
    () =>
      (subtitlesArray || [])
        .map((subtitle: any, index: number) => {
          const text = getStoredSubtitleText(subtitle);
          return {
            key: String(subtitle?.message_id || subtitle?.participant || subtitle?.jid || index),
            speaker: text
              ? resolveSpeaker(subtitle?.jid || subtitle?.participant || '', subtitle?.username)
              : '',
            text,
            time: formatSubtitleTime(subtitle?.timestamp),
            fingerprint: `${subtitle?.message_id || ''}|${subtitle?.timestamp || ''}|${text}`,
          };
        })
        .filter((line: SubtitleLine) => Boolean(line.text)),
    [subtitlesArray, resolveSpeaker],
  );
};

/* A caption stays on screen this long after its text last changed. */
const CAPTION_VISIBLE_MS = 7000;
const CAPTION_MAX_LINES = 2;
const NOTICE_VISIBLE_MS = 10000;

/** Notice about this browser's own captioning, or '' when all is well. */
const useOwnCaptionNotice = () => {
  const { supported, status, message, wanted, muted } = useCaptionStatus();
  if (!supported || status === 'unsupported') return UNSUPPORTED_MESSAGE;
  if (wanted && !muted && status === 'error') return message;
  return '';
};

/** Captions pill over the stage: the most recent line(s), cleared after a pause. */
export const CaptionsPill = () => {
  const lines = useSubtitleLines();
  const notice = useOwnCaptionNotice();
  /* When each line's current text was first seen here (sender clocks differ). */
  const [seenAt, setSeenAt] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const [noticeShownAt, setNoticeShownAt] = useState<Record<string, number>>({});

  useEffect(() => {
    setSeenAt((prev) => {
      const next: Record<string, number> = {};
      let changed = false;
      const at = Date.now();
      lines.forEach((line) => {
        next[line.fingerprint] = prev[line.fingerprint] ?? at;
        if (prev[line.fingerprint] === undefined) changed = true;
      });
      if (!changed && Object.keys(prev).length === Object.keys(next).length) return prev;
      return next;
    });
    setNow(Date.now());
  }, [lines]);

  useEffect(() => {
    if (!notice) return;
    setNoticeShownAt((prev) => (prev[notice] ? prev : { ...prev, [notice]: Date.now() }));
    setNow(Date.now());
  }, [notice]);

  const visible = lines
    .filter((line) => seenAt[line.fingerprint] !== undefined)
    .filter((line) => now - seenAt[line.fingerprint] < CAPTION_VISIBLE_MS)
    .sort((a, b) => seenAt[a.fingerprint] - seenAt[b.fingerprint])
    .slice(-CAPTION_MAX_LINES);
  const noticeAt = notice ? noticeShownAt[notice] : undefined;
  const showNotice = Boolean(notice) && noticeAt !== undefined && now - noticeAt < NOTICE_VISIBLE_MS;

  /* Wake up when the oldest visible caption or the notice should disappear. */
  useEffect(() => {
    const deadlines = visible.map((line) => seenAt[line.fingerprint] + CAPTION_VISIBLE_MS);
    if (showNotice && noticeAt !== undefined) deadlines.push(noticeAt + NOTICE_VISIBLE_MS);
    if (!deadlines.length) return;
    const wait = Math.max(50, Math.min(...deadlines) - Date.now());
    const timer = window.setTimeout(() => setNow(Date.now()), wait);
    return () => window.clearTimeout(timer);
  }, [visible, seenAt, showNotice, noticeAt]);

  if (!visible.length && !showNotice) return null;
  return (
    <div className="live-captions" aria-live="polite">
      {visible.map((line) => (
        <div key={line.key} className="live-captions-line">
          <strong>{line.speaker}:</strong> <span>{line.text}</span>
        </div>
      ))}
      {!visible.length && showNotice ? <div className="live-captions-note">{notice}</div> : null}
    </div>
  );
};

const downloadTextFile = (fileName: string, text: string) => {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * Transcript lines: the session's final lines from everyone (browser
 * captions and incoming transcriber results), oldest first. Until the first
 * final line exists it falls back to the server's / latest caption lines.
 */
const useTranscriptLines = () => {
  const entries = useTranscriptEntries();
  const fallback = useSubtitleLines();
  const resolveSpeaker = useSpeakerNameResolver();

  const history = useMemo(
    () =>
      entries.map((entry) => ({
        key: entry.key,
        speaker: resolveSpeaker(entry.participantId, entry.speaker),
        text: entry.text,
        time: formatSubtitleTime(entry.timestamp),
        timestamp: entry.timestamp,
        fingerprint: entry.key,
      })),
    [entries, resolveSpeaker],
  );

  return { lines: history.length ? history : fallback, history };
};

/** Transcript panel tab. */
const Subtitles = () => {
  const { roomCode, meetingName } = useJitsi();
  const { lines: subtitlesToDisplay, history } = useTranscriptLines();
  const notice = useOwnCaptionNotice();
  const { wanted, muted, supported } = useCaptionStatus();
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

  const handleDownload = () => {
    if (!history.length) return;
    const title = `Transcript${meetingName ? ` - ${meetingName}` : ''}`;
    const day = new Date().toISOString().slice(0, 10);
    const safeRoom = String(roomCode || 'meeting').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60);
    downloadTextFile(`transcript-${safeRoom}-${day}.txt`, formatTranscriptText(history, title));
  };

  const statusNote =
    notice ||
    (supported && wanted && muted ? "You're muted, so your speech isn't being captioned." : '');

  return (
    <div className="live-transcript">
      <div className="live-transcript-tools">
        <span className="live-transcript-count">
          {history.length
            ? `${history.length} line${history.length === 1 ? '' : 's'}`
            : 'Live transcript'}
        </span>
        <button
          type="button"
          className="live-transcript-download"
          onClick={handleDownload}
          disabled={!history.length}
          title={history.length ? 'Download transcript (.txt)' : 'Nothing to download yet'}
        >
          <Download className="h-4 w-4" />
          Download transcript
        </button>
      </div>
      {statusNote ? (
        <div className="live-transcript-note" role="status">
          {statusNote}
        </div>
      ) : null}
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
