/*
 * Wire format for browser captions. It mirrors what Jigasi sends, so the
 * jitsi context's existing subtitlesListener shows remote captions unchanged:
 * it needs `type`, `participant.{id,name}`, `message_id`, `language` (base
 * language matched against the viewer's caption language), `stability`
 * (> 0.85 or the line is dropped), `transcript[0].text` and `timestamp`.
 */

/* Same string values as the private constants in src/context/jitsi-context.tsx. */
export const P_NAME_REQUESTING_TRANSCRIPTION = 'requestingTranscription';
export const P_NAME_TRANSCRIPTION_LANGUAGE = 'transcription_language';
export const JSON_TYPE_TRANSCRIPTION_RESULT = 'transcription-result';
/** Marks payloads that came from a participant's browser, not Jigasi. */
export const BROWSER_CAPTION_SOURCE = 'browser-speech';

/*
 * The bridge channel (sendEndpointMessage) is the normal path. When it is not
 * open (just after joining, during a bridge reconnect) captions go over the
 * XMPP MUC instead, but this server's prosody drops json-messages of type
 * transcription-result from ordinary participants (verified 2 Oct 2026), so
 * there the payload travels wrapped in a relay envelope and the receiving
 * browser unwraps it.
 */
export const JSON_TYPE_CAPTION_RELAY = 'mcm-caption-relay';

/** Same threshold as STABLE_SUBTITLE_FACTOR in the jitsi context. */
export const STABLE_SUBTITLE_FACTOR = 0.85;
export const INTERIM_STABILITY = 0.95;
export const FINAL_STABILITY = 1;

export interface TranscriptionPayload {
  type: typeof JSON_TYPE_TRANSCRIPTION_RESULT;
  source: typeof BROWSER_CAPTION_SOURCE;
  participant: { id: string; name: string };
  message_id: string;
  language: string;
  is_interim: boolean;
  stability: number;
  transcript: Array<{ text: string; confidence: number }>;
  timestamp: string;
}

export const buildTranscriptionPayload = (input: {
  participantId: string;
  participantName: string;
  messageId: string;
  language: string;
  text: string;
  isFinal: boolean;
  confidence?: number;
  timestamp?: Date;
}): TranscriptionPayload => ({
  type: JSON_TYPE_TRANSCRIPTION_RESULT,
  source: BROWSER_CAPTION_SOURCE,
  participant: { id: input.participantId, name: input.participantName },
  message_id: input.messageId,
  language: input.language,
  is_interim: !input.isFinal,
  stability: input.isFinal ? FINAL_STABILITY : INTERIM_STABILITY,
  transcript: [
    {
      text: input.text,
      confidence: Number.isFinite(input.confidence) ? Number(input.confidence) : 0,
    },
  ],
  timestamp: (input.timestamp || new Date()).toISOString(),
});

export const wrapCaptionRelay = (payload: TranscriptionPayload) => ({
  type: JSON_TYPE_CAPTION_RELAY,
  payload,
});

/** The transcription-result inside a relay envelope, or null. */
export const unwrapCaptionRelay = (data: any): TranscriptionPayload | null => {
  if (!data || data.type !== JSON_TYPE_CAPTION_RELAY) return null;
  const inner = data.payload;
  return inner && inner.type === JSON_TYPE_TRANSCRIPTION_RESULT ? inner : null;
};

/**
 * Whether the jitsi context's subtitlesListener would show this payload to a
 * viewer whose caption language code is `viewerLanguage` (e.g. 'en'): same
 * base language and stability above STABLE_SUBTITLE_FACTOR.
 */
export const isShownToViewer = (payload: any, viewerLanguage: string) =>
  payload?.type === JSON_TYPE_TRANSCRIPTION_RESULT &&
  baseLanguage(payload?.language) === baseLanguage(viewerLanguage) &&
  Number(payload?.stability || 0) > STABLE_SUBTITLE_FACTOR;

export interface ParsedCaption {
  participantId: string;
  participantName: string;
  messageId: string;
  language: string;
  text: string;
  isFinal: boolean;
  timestamp: string;
}

/** A transcription-result from anyone (browser or Jigasi), or null. */
export const parseTranscriptionMessage = (data: any): ParsedCaption | null => {
  if (!data || data.type !== JSON_TYPE_TRANSCRIPTION_RESULT) return null;
  const text = String(data?.transcript?.[0]?.text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  const participantId = String(data?.participant?.id || '');
  return {
    participantId,
    participantName: String(data?.participant?.name || ''),
    messageId: String(data?.message_id || ''),
    language: String(data?.language || ''),
    text,
    isFinal: data?.is_interim === false || data?.is_interim === 'false',
    timestamp: String(data?.timestamp || new Date().toISOString()),
  };
};

export const baseLanguage = (language: string = '') =>
  String(language || '')
    .split(/[-_]/)[0]
    ?.trim()
    .toLowerCase() || '';

const isTruthyProperty = (value: any) => value === true || value === 'true';

/**
 * Who in the room wants captions, and in which recognition language.
 * `participants` are lib-jitsi-meet JitsiParticipant objects.
 */
export const collectCaptionRequests = (participants: any[] = []) => {
  const languages: string[] = [];
  let count = 0;
  participants.forEach((participant: any) => {
    const requested = participant?.getProperty?.(P_NAME_REQUESTING_TRANSCRIPTION);
    if (!isTruthyProperty(requested)) return;
    count += 1;
    const lang = participant?.getProperty?.(P_NAME_TRANSCRIPTION_LANGUAGE);
    if (typeof lang === 'string' && lang.trim()) languages.push(lang.trim());
  });
  return { count, languages };
};

/**
 * Language this browser should recognise in. The local viewer's own caption
 * language wins (it is the language they chose for the meeting); otherwise the
 * most requested remote language; otherwise en-US.
 */
/**
 * English is recognised in the speaker's own variant: the US model mishears
 * Indian English badly, which is most of "it misses words". Uses an English
 * locale from the browser's languages if one is set, else en-IN for an India
 * time zone, else the language as given. Viewers match captions on the base
 * language ("en"), so the variant never hides a line from anyone.
 */
export const localizeEnglish = (lang: string) => {
  if (baseLanguage(lang) !== 'en') return lang;
  try {
    const own = (navigator.languages || [navigator.language]).find(
      (l) => /^en-/i.test(l) && !/^en-US$/i.test(l),
    );
    if (own) return own;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (/Asia\/(Kolkata|Calcutta)/.test(tz)) return 'en-IN';
  } catch {
    // keep the given language
  }
  return lang;
};

export const pickRecognitionLanguage = (
  localLanguage: string | null,
  remoteLanguages: string[] = [],
  fallback = 'en-US',
) => localizeEnglish(pickRawRecognitionLanguage(localLanguage, remoteLanguages, fallback));

const pickRawRecognitionLanguage = (
  localLanguage: string | null,
  remoteLanguages: string[] = [],
  fallback = 'en-US',
) => {
  if (localLanguage) return localLanguage;
  const counts = new Map<string, number>();
  remoteLanguages.forEach((lang) => counts.set(lang, (counts.get(lang) || 0) + 1));
  let best = '';
  let bestCount = 0;
  counts.forEach((count, lang) => {
    if (count > bestCount) {
      best = lang;
      bestCount = count;
    }
  });
  return best || fallback;
};

export const createMessageId = (): string => {
  const c: any = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (c?.randomUUID) return String(c.randomUUID());
  return `cap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};
