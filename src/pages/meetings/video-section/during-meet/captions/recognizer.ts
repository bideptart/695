/*
 * Browser speech recognition for live captions.
 *
 * The meeting server has no transcriber (the Jigasi dial is answered with
 * feature-not-implemented), so every participant's browser transcribes its
 * own microphone with the Web Speech API and broadcasts the text. This module
 * is the recognition wrapper only: no React, no Jitsi. The constructor and the
 * timers are injectable so the restart / backoff / throttle logic can be
 * tested with a fake SpeechRecognition.
 */

export type CaptionStatus =
  | 'idle'
  | 'unsupported'
  | 'starting'
  | 'listening'
  | 'retrying'
  | 'error';

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((event?: any) => void) | null;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: ((event?: any) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface Timers {
  setTimeout: (fn: () => void, ms: number) => any;
  clearTimeout: (id: any) => void;
  now: () => number;
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  now: () => Date.now(),
};

export const getSpeechRecognitionCtor = (): SpeechRecognitionCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as SpeechRecognitionCtor | null;
};

export interface RecognizerCallbacks {
  onInterim?: (text: string) => void;
  onFinal?: (text: string, confidence: number) => void;
  onStatus?: (status: CaptionStatus, message: string) => void;
}

export interface RecognizerOptions extends RecognizerCallbacks {
  ctor?: SpeechRecognitionCtor | null;
  timers?: Timers;
  /** Delay before restarting after a normal end (Chrome ends after silence). */
  restartDelayMs?: number;
  /** First backoff delay after a failure; doubles per consecutive failure. */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Consecutive failures before the status turns into a visible error. */
  failuresBeforeError?: number;
}

/* Errors that will not fix themselves by retrying: recognition stops until
   the inputs change (language, mute, captions toggled). */
const FATAL_ERRORS: Record<string, string> = {
  'not-allowed':
    "Microphone access for captions was blocked. Allow the microphone for this site to caption your speech.",
  'service-not-allowed':
    "This browser's speech service isn't available, so your own speech can't be captioned.",
  'audio-capture': 'No microphone was found, so your own speech can\'t be captioned.',
  'language-not-supported': "This browser can't caption the selected language.",
};

/* Errors that mean "this session failed": retried with backoff. */
const RETRY_ERRORS = new Set(['network', 'bad-grammar']);

export const UNSUPPORTED_MESSAGE =
  "This browser can't caption your own speech. You'll still see captions from others.";

export class SpeechCaptioner {
  private readonly ctor: SpeechRecognitionCtor | null;
  private readonly timers: Timers;
  private readonly restartDelayMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly failuresBeforeError: number;
  private callbacks: RecognizerCallbacks;

  private rec: SpeechRecognitionLike | null = null;
  private wantOn = false;
  private active = false;
  private pending = false;
  private fatal = false;
  private lang = 'en-US';
  private pendingInterim = '';
  private activeLang = '';
  private restartTimer: any = null;
  private failures = 0;
  private sessionFailed = false;
  private gotResultThisSession = false;
  private quickEnds: number[] = [];
  private status: CaptionStatus = 'idle';
  private message = '';

  constructor(options: RecognizerOptions = {}) {
    this.ctor = options.ctor === undefined ? getSpeechRecognitionCtor() : options.ctor;
    this.timers = options.timers || defaultTimers;
    // Restart straight away: words spoken during the gap were simply lost.
    this.restartDelayMs = options.restartDelayMs ?? 0;
    this.backoffBaseMs = options.backoffBaseMs ?? 1000;
    this.backoffMaxMs = options.backoffMaxMs ?? 30000;
    this.failuresBeforeError = options.failuresBeforeError ?? 3;
    this.callbacks = {
      onInterim: options.onInterim,
      onFinal: options.onFinal,
      onStatus: options.onStatus,
    };
    if (!this.ctor) this.setStatus('unsupported', UNSUPPORTED_MESSAGE);
  }

  get supported() {
    return Boolean(this.ctor);
  }

  get running() {
    return this.wantOn;
  }

  getStatus() {
    return { status: this.status, message: this.message };
  }

  setCallbacks(callbacks: RecognizerCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /** Start (or keep running, switching language if needed). */
  start(lang: string) {
    if (!this.ctor) {
      this.setStatus('unsupported', UNSUPPORTED_MESSAGE);
      return;
    }
    const languageChanged = Boolean(lang) && lang !== this.lang;
    if (lang) this.lang = lang;
    if (!this.wantOn || languageChanged) {
      // A fresh request (or new language) gets a fresh chance after a fatal error.
      this.fatal = false;
      this.failures = 0;
      this.quickEnds = [];
    }
    this.wantOn = true;
    if (this.fatal) return;

    if (this.active) {
      if (this.activeLang !== this.lang) {
        // onend restarts in the new language.
        this.abortCurrent();
      }
      return;
    }
    if (this.pending || this.restartTimer) return;
    this.startSession();
  }

  stop() {
    const busy = this.active || this.pending;
    this.wantOn = false;
    this.pending = false;
    this.clearRestart();
    if (busy) this.abortCurrent();
    this.failures = 0;
    this.quickEnds = [];
    if (this.ctor) this.setStatus('idle', '');
  }

  destroy() {
    this.stop();
    if (this.rec) {
      const r = this.rec;
      r.onstart = null;
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      try {
        r.abort();
      } catch {
        /* already stopped */
      }
      this.rec = null;
    }
    this.active = false;
    this.callbacks = {};
  }

  private setStatus(status: CaptionStatus, message: string) {
    if (this.status === status && this.message === message) return;
    this.status = status;
    this.message = message;
    this.callbacks.onStatus?.(status, message);
  }

  private clearRestart() {
    if (this.restartTimer) {
      this.timers.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private abortCurrent() {
    if (!this.rec) return;
    try {
      this.rec.abort();
    } catch {
      /* already ending */
    }
  }

  private create(): SpeechRecognitionLike {
    const r = new (this.ctor as SpeechRecognitionCtor)();
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => {
      this.active = true;
      this.pending = false;
      this.activeLang = r.lang;
      if (this.wantOn && this.failures < this.failuresBeforeError) this.setStatus('listening', '');
    };
    r.onresult = (event: any) => this.handleResult(event);
    r.onerror = (event: any) => this.handleError(event);
    r.onend = () => this.handleEnd();
    return r;
  }

  private startSession() {
    if (!this.rec) this.rec = this.create();
    this.rec.lang = this.lang;
    this.pending = true;
    this.sessionFailed = false;
    this.gotResultThisSession = false;
    if (this.status !== 'listening' && this.status !== 'retrying' && this.status !== 'error') {
      this.setStatus('starting', '');
    }
    try {
      this.rec.start();
    } catch {
      // InvalidStateError: a session is still winding down; retry shortly.
      // A fixed pause, not the (zero) restart delay, so this never spins.
      this.pending = false;
      this.scheduleRestart(Math.max(this.restartDelayMs, 250));
    }
  }

  private handleResult(event: any) {
    const results = event?.results;
    if (!results) return;
    let interim = '';
    let finals = '';
    let confidence = 0;
    let finalCount = 0;
    for (let i = event.resultIndex || 0; i < results.length; i += 1) {
      const result = results[i];
      const alt = result?.[0];
      if (!alt) continue;
      if (result.isFinal) {
        finals += alt.transcript || '';
        confidence += Number(alt.confidence) || 0;
        finalCount += 1;
      } else {
        interim += alt.transcript || '';
      }
    }
    this.gotResultThisSession = true;
    if (this.failures) {
      this.failures = 0;
      this.setStatus('listening', '');
    }
    const finalText = finals.replace(/\s+/g, ' ').trim();
    const interimText = interim.replace(/\s+/g, ' ').trim();
    if (finalText) {
      this.callbacks.onFinal?.(finalText, finalCount ? confidence / finalCount : 0);
    }
    // What has been heard but not settled yet; kept so a session end cannot drop it.
    this.pendingInterim = interimText;
    if (interimText) this.callbacks.onInterim?.(interimText);
  }

  private handleError(event: any) {
    const code = String(event?.error || '');
    const fatalMessage = FATAL_ERRORS[code];
    if (fatalMessage) {
      this.fatal = true;
      this.pending = false;
      this.clearRestart();
      this.setStatus('error', fatalMessage);
      return;
    }
    if (RETRY_ERRORS.has(code)) this.sessionFailed = true;
    /* "no-speech" and "aborted" are normal: onend restarts the session. */
  }

  private handleEnd() {
    this.active = false;
    this.pending = false;
    /* Chrome ends a session after a pause or about a minute, and whatever was
       still "interim" at that moment never comes back as final. Keep it. */
    if (this.pendingInterim) {
      const words = this.pendingInterim;
      this.pendingInterim = '';
      this.callbacks.onFinal?.(words, 0);
    }
    if (!this.wantOn || this.fatal) return;

    const now = this.timers.now();
    if (!this.gotResultThisSession) {
      this.quickEnds = this.quickEnds.filter((t) => now - t < 10000);
      this.quickEnds.push(now);
    } else {
      this.quickEnds = [];
    }
    // A session that errored, or many result-less ends in a row, is a failure.
    const failed = this.sessionFailed || this.quickEnds.length > 6;
    if (!failed) {
      // Language switch or Chrome's normal end after silence.
      this.scheduleRestart(this.activeLang !== this.lang ? 0 : this.restartDelayMs);
      return;
    }

    this.failures += 1;
    this.quickEnds = [];
    const delay = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** (this.failures - 1));
    if (this.failures >= this.failuresBeforeError) {
      this.setStatus(
        'error',
        "Captions for your speech keep failing (the browser's speech service can't be reached). Retrying…",
      );
    } else {
      this.setStatus('retrying', '');
    }
    this.scheduleRestart(delay);
  }

  /** Consecutive failed sessions (exposed for tests). */
  get failureCount() {
    return this.failures;
  }

  private scheduleRestart(delay: number) {
    this.clearRestart();
    this.restartTimer = this.timers.setTimeout(() => {
      this.restartTimer = null;
      if (this.wantOn && !this.active && !this.pending && !this.fatal) this.startSession();
    }, delay);
  }
}

/**
 * Leading + trailing throttle: the first call goes out at once, later calls
 * inside the window collapse into one trailing call with the latest value.
 * `flush()` cancels the pending trailing call (used when a final result
 * supersedes the interim one).
 */
export const createThrottle = <T>(
  fn: (value: T) => void,
  intervalMs: number,
  timers: Timers = defaultTimers,
) => {
  let last = -Infinity;
  let timer: any = null;
  let pending: { value: T } | null = null;

  const fire = (value: T) => {
    last = timers.now();
    fn(value);
  };

  const call = (value: T) => {
    const elapsed = timers.now() - last;
    if (elapsed >= intervalMs && !timer) {
      fire(value);
      return;
    }
    pending = { value };
    if (!timer) {
      timer = timers.setTimeout(() => {
        timer = null;
        const next = pending;
        pending = null;
        if (next) fire(next.value);
      }, Math.max(0, intervalMs - elapsed));
    }
  };

  const cancel = () => {
    if (timer) timers.clearTimeout(timer);
    timer = null;
    pending = null;
  };

  return { call, cancel };
};
