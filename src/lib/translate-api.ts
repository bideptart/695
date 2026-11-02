import { captainFetch as authedFetch } from '@/lib/captain-api';

/**
 * Live call translation (the Translate button on the active call).
 *
 * Talks to the call-translation service on this host (`/xlate-api`, proxied by
 * nginx to the translator's control API). The service finds the signed-in
 * user's answered call on the switch itself, so nothing here identifies the
 * call: it acts only on the caller's own call, resolved from their token.
 *
 * `authedFetch` is the captain helper — it attaches the session token and turns
 * a 401 into the usual "session ended" flow; nothing captain-specific in it.
 */
export const TRANSLATE_API_BASE = '/xlate-api/v1';

export type TranslateLanguage = { code: string; name: string; native: string };

/* "Auto-detect": that person hears the language they themselves speak, which the
   service recognises from their first sentence or two. */
export const AUTO_LANGUAGE = 'auto';

export type TranslateAccent = 'american' | 'british' | 'indian';

export const TRANSLATE_ACCENTS: { code: TranslateAccent; name: string }[] = [
  { code: 'american', name: 'American' },
  { code: 'british', name: 'British' },
  { code: 'indian', name: 'Indian' },
];

export type TranslateState = 'off' | 'connecting' | 'on' | 'paused';

export type TranslatePlan = {
  entitled: boolean;
  included_minutes: number;
  included_left: number;
  rate_per_minute: number;
};

export type TranslateStatus = {
  state: TranslateState;
  in_call: boolean;
  lang_a?: string | null;
  lang_b?: string | null;
  /* the language each person was heard speaking (shown next to Auto-detect) */
  detected_a?: string | null;
  detected_b?: string | null;
  /* you also hear the other person's own voice, quietly under the translation */
  original_voice?: boolean;
  /* the accent the translated voice uses when it speaks English */
  accent?: TranslateAccent;
  /* the company's add-on: null when the service does not meter (billing off) */
  plan?: TranslatePlan | null;
};

export class TranslateError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/* Same list the service offers; used until (or if) the service's own list loads,
   so the picker is never empty. */
export const FALLBACK_LANGUAGES: TranslateLanguage[] = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'ar', name: 'Arabic', native: 'العربية' },
  { code: 'zh', name: 'Chinese (Mandarin)', native: '中文' },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'ur', name: 'Urdu', native: 'اردو' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
];

const PREFS_KEY = 'mcm-call-translate-langs';

/** The pair this person used last time, else English for them and Auto-detect for the other party. */
export const loadLanguagePrefs = (): { a: string; b: string } => {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (saved && typeof saved.a === 'string' && typeof saved.b === 'string') return saved;
  } catch {
    /* storage unavailable or corrupt: fall through to the defaults */
  }
  return { a: 'en', b: AUTO_LANGUAGE };
};

export const saveLanguagePrefs = (a: string, b: string) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ a, b }));
  } catch {
    /* a convenience only */
  }
};

export const translateStateLabel = (state: TranslateState | undefined): string =>
  state === 'on' ? 'Translating' : state === 'connecting' ? 'Connecting…' : state === 'paused' ? 'Paused' : 'Off';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authedFetch(`${TRANSLATE_API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON error page (e.g. the service is down behind nginx) */
  }
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new TranslateError(
      err?.code || `http_${res.status}`,
      err?.message || (res.status >= 500 ? 'Translation service is not available right now.' : 'Request failed.'),
    );
  }
  return body as T;
}

export const translateApi = {
  languages: () => call<{ languages: TranslateLanguage[] }>('/languages').then((r) => r.languages),
  status: () => call<TranslateStatus>('/call/status'),
  start: (lang_a: string, lang_b: string) =>
    call<TranslateStatus>('/call/start', { method: 'POST', body: JSON.stringify({ lang_a, lang_b }) }),
  setLanguages: (lang_a: string, lang_b: string) =>
    call<TranslateStatus>('/call/languages', { method: 'POST', body: JSON.stringify({ lang_a, lang_b }) }),
  setOriginalVoice: (on: boolean) =>
    call<TranslateStatus>('/call/original', { method: 'POST', body: JSON.stringify({ on }) }),
  setAccent: (accent: TranslateAccent) =>
    call<TranslateStatus>('/call/accent', { method: 'POST', body: JSON.stringify({ accent }) }),
  pause: () => call<TranslateStatus>('/call/pause', { method: 'POST' }),
  resume: () => call<TranslateStatus>('/call/resume', { method: 'POST' }),
};
