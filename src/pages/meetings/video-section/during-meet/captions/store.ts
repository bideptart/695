import { useSyncExternalStore } from 'react';
import type { CaptionStatus } from './recognizer';

/*
 * Module stores for browser captions, fed by the LiveCaptions controller that
 * is mounted for the whole meeting:
 *  - transcriptStore: running history of FINAL lines from everyone this
 *    session (the context's subtitlesData keeps only the latest line per person);
 *  - captionStatusStore: how this browser's own recognition is doing, for the
 *    notices in the captions pill and the Transcript tab.
 */

type Listener = () => void;

const createStore = <T>(initial: T) => {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set: (next: T) => {
      if (Object.is(next, state)) return;
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export interface TranscriptEntry {
  /** participantId|messageId, unique per spoken line. */
  key: string;
  participantId: string;
  speaker: string;
  text: string;
  /** ISO time the line was spoken (sender clock). */
  timestamp: string;
  language: string;
}

const MAX_TRANSCRIPT_LINES = 2000;

const transcript = createStore<{ sessionId: string; entries: TranscriptEntry[] }>({
  sessionId: '',
  entries: [],
});

export const transcriptStore = {
  subscribe: transcript.subscribe,
  get: () => transcript.get().entries,
  /** Starts a new history when the meeting changes; keeps it otherwise. */
  beginSession: (sessionId: string) => {
    if (transcript.get().sessionId === sessionId) return;
    transcript.set({ sessionId, entries: [] });
  },
  add: (entry: Omit<TranscriptEntry, 'key'> & { messageId: string }) => {
    const text = entry.text.trim();
    if (!text) return;
    const { messageId, ...rest } = entry;
    const key = `${entry.participantId}|${messageId || entry.timestamp}`;
    const current = transcript.get();
    if (current.entries.some((line) => line.key === key)) return;
    const entries = [...current.entries, { ...rest, text, key }];
    if (entries.length > MAX_TRANSCRIPT_LINES) entries.splice(0, entries.length - MAX_TRANSCRIPT_LINES);
    transcript.set({ ...current, entries });
  },
  clear: () => transcript.set({ ...transcript.get(), entries: [] }),
};

export const useTranscriptEntries = () =>
  useSyncExternalStore(transcriptStore.subscribe, transcriptStore.get, transcriptStore.get);

export interface CaptionStatusState {
  supported: boolean;
  /** This browser is currently asked to caption its own speech. */
  wanted: boolean;
  /** Paused because the microphone is muted. */
  muted: boolean;
  /** The local viewer turned captions on at some point this meeting. */
  viewerOptedIn: boolean;
  status: CaptionStatus;
  message: string;
}

const captionStatus = createStore<CaptionStatusState>({
  supported: true,
  wanted: false,
  muted: false,
  viewerOptedIn: false,
  status: 'idle',
  message: '',
});

export const captionStatusStore = {
  subscribe: captionStatus.subscribe,
  get: captionStatus.get,
  update: (patch: Partial<CaptionStatusState>) => {
    const current = captionStatus.get();
    const changed = (Object.keys(patch) as Array<keyof CaptionStatusState>).some(
      (key) => patch[key] !== current[key],
    );
    if (changed) captionStatus.set({ ...current, ...patch });
  },
};

export const useCaptionStatus = () =>
  useSyncExternalStore(captionStatusStore.subscribe, captionStatusStore.get, captionStatusStore.get);

/** Plain-text transcript for the Download button. */
export const formatTranscriptText = (
  entries: Array<Pick<TranscriptEntry, 'speaker' | 'text' | 'timestamp'>>,
  title = 'Meeting transcript',
) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const lines = entries.map((entry) => {
    const time = new Date(entry.timestamp);
    const stamp = Number.isNaN(time.getTime())
      ? ''
      : `[${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}] `;
    return `${stamp}${entry.speaker || 'Unknown'}: ${entry.text}`;
  });
  const first = entries[0] ? new Date(entries[0].timestamp) : null;
  const header = [title];
  if (first && !Number.isNaN(first.getTime())) header.push(`Date: ${first.toLocaleString()}`);
  header.push('');
  return `${[...header, ...lines].join('\n')}\n`;
};
