import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FALLBACK_LANGUAGES,
  translateApi,
  TranslateError,
  type TranslateAccent,
  type TranslateLanguage,
  type TranslateStatus,
} from '@/lib/translate-api';

/* How often the call's translation state is re-read while a call is up. The
   state can change without this tab doing anything (the other party hangs up,
   the service pauses on a fault), so the button must not show a stale "on". */
const POLL_MS = 4000;
const POLL_FAST_MS = 1000; // while connecting

/** Translation state of the signed-in user's live call, plus the actions the
    Translate panel needs. `enabled` = a call is connected; off = idle, no polling. */
export function useCallTranslation(enabled: boolean) {
  const [status, setStatus] = useState<TranslateStatus | null>(null);
  const [languages, setLanguages] = useState<TranslateLanguage[]>(FALLBACK_LANGUAGES);
  const [busy, setBusy] = useState<null | 'start' | 'languages' | 'pause' | 'resume' | 'original' | 'accent'>(null);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await translateApi.status();
      if (alive.current) {
        setStatus(s);
        setAvailable(true);
      }
    } catch (e) {
      if (alive.current && !(e instanceof TranslateError && e.code === 'no_call')) setAvailable(false);
    }
  }, []);

  const fast = status?.state === 'connecting' || busy === 'start';

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      setError(null);
      return;
    }
    translateApi
      .languages()
      .then((l) => alive.current && l?.length && setLanguages(l))
      .catch(() => undefined);
    void refresh();
    const t = window.setInterval(() => void refresh(), fast ? POLL_FAST_MS : POLL_MS);
    return () => window.clearInterval(t);
  }, [enabled, refresh, fast]);

  const run = useCallback(
    async (kind: NonNullable<typeof busy>, fn: () => Promise<TranslateStatus>) => {
      setBusy(kind);
      setError(null);
      try {
        const s = await fn();
        if (alive.current) setStatus(s);
        return true;
      } catch (e) {
        if (alive.current) setError(e instanceof Error ? e.message : 'Something went wrong.');
        void refresh();
        return false;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [refresh],
  );

  return {
    status,
    languages,
    busy,
    error,
    available,
    refresh,
    start: (a: string, b: string) => run('start', () => translateApi.start(a, b)),
    applyLanguages: (a: string, b: string) => run('languages', () => translateApi.setLanguages(a, b)),
    setOriginalVoice: (on: boolean) => run('original', () => translateApi.setOriginalVoice(on)),
    setAccent: (accent: TranslateAccent) => run('accent', () => translateApi.setAccent(accent)),
    pause: () => run('pause', () => translateApi.pause()),
    resume: () => run('resume', () => translateApi.resume()),
  };
}

export type CallTranslation = ReturnType<typeof useCallTranslation>;
