import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

const TURNSTILE_SCRIPT_ID = 'cloudflare-turnstile-script';
const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAAJIystrqehYNKVT';
/* How long `getToken` waits for the widget to produce one. Past this the
   challenge is almost certainly waiting on a click, and the caller is told so
   rather than left with a spinner. */
const TOKEN_WAIT_MS = 12000;

type TurnstileTheme = 'auto' | 'light' | 'dark';
type TurnstileSize = 'normal' | 'compact' | 'flexible';

type TurnstileRenderOptions = {
  sitekey: string;
  action?: string;
  theme?: TurnstileTheme;
  size?: TurnstileSize;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': (errorCode?: string) => void;
  'timeout-callback': () => void;
  'refresh-expired': 'auto';
  'response-field': false;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

const loadTurnstile = () => {
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }

  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const handleLoad = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        reject(new Error('Cloudflare Turnstile did not initialize.'));
      }
    };

    const handleError = () => {
      document.getElementById(TURNSTILE_SCRIPT_ID)?.remove();
      reject(new Error('Unable to load Cloudflare Turnstile. Please try again.'));
    };

    const existingScript = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', handleLoad, { once: true });
      existingScript.addEventListener('error', handleError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    turnstileScriptPromise = null;
    throw error;
  });

  return turnstileScriptPromise;
};

export type UseTurnstileOptions = {
  siteKey?: string;
  action?: string;
  theme?: TurnstileTheme;
  size?: TurnstileSize;
  onVerify?: (token: string) => void;
  onExpire?: () => void;
  onError?: (errorCode?: string) => void;
};

export const useTurnstile = ({
  siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || DEFAULT_TURNSTILE_SITE_KEY,
  action,
  theme = 'auto',
  size = 'flexible',
  onVerify,
  onExpire,
  onError,
}: UseTurnstileOptions = {}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onVerify, onExpire, onError });
  /* The live token, and whoever is waiting for the next one. A token is
     single-use at the verifier, so a caller that is about to spend one asks
     for its own through `getToken` instead of reading state that another
     request may already have used up. */
  const tokenRef = useRef<string | null>(null);
  const waitersRef = useRef<{ resolve: (value: string) => void; reject: (reason: Error) => void }[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    callbacksRef.current = { onVerify, onExpire, onError };
  }, [onError, onExpire, onVerify]);

  const settleWaiters = useCallback((value: string | null, reason?: string) => {
    const waiting = waitersRef.current;
    waitersRef.current = [];
    for (const waiter of waiting) {
      if (value) waiter.resolve(value);
      else waiter.reject(new Error(reason || 'The human check did not finish.'));
    }
  }, []);

  const clearVerification = useCallback(() => {
    tokenRef.current = null;
    setToken(null);
    setIsLoading(true);
  }, []);

  const reset = useCallback(() => {
    clearVerification();
    setError(null);

    if (widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [clearVerification]);

  useEffect(() => {
    let isCancelled = false;

    setIsLoading(true);
    setError(null);
    setToken(null);

    void loadTurnstile()
      .then((turnstile) => {
        if (isCancelled || !containerRef.current) return;

        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          size,
          callback: (verificationToken) => {
            if (isCancelled) return;
            tokenRef.current = verificationToken;
            setToken(verificationToken);
            setIsLoading(false);
            setError(null);
            settleWaiters(verificationToken);
            callbacksRef.current.onVerify?.(verificationToken);
          },
          'expired-callback': () => {
            if (isCancelled) return;
            clearVerification();
            callbacksRef.current.onExpire?.();
          },
          'error-callback': (errorCode) => {
            if (isCancelled) return;
            tokenRef.current = null;
            setToken(null);
            setIsLoading(false);
            setError('Security verification failed. Please try again.');
            settleWaiters(null, 'Security verification failed.');
            callbacksRef.current.onError?.(errorCode);
          },
          'timeout-callback': () => {
            if (isCancelled) return;
            clearVerification();
            callbacksRef.current.onExpire?.();
          },
          'refresh-expired': 'auto',
          'response-field': false,
        });
      })
      .catch((loadError: unknown) => {
        if (isCancelled) return;
        setIsLoading(false);
        settleWaiters(null, 'The human check could not be loaded.');
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'Unable to load Cloudflare Turnstile. Please try again.',
        );
        callbacksRef.current.onError?.();
      });

    return () => {
      isCancelled = true;
      settleWaiters(null, 'The human check was closed.');

      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [action, clearVerification, settleWaiters, siteKey, size, theme]);

  /* An unspent token, waited for rather than read.

     Cloudflare refuses a token that has already been verified once, and any
     token at all after five minutes. A form that makes two server calls
     therefore cannot send the same one twice, and a form someone took their
     time over cannot send the one it got on load. Callers await this
     immediately before each request instead.

     Without `force` a token nothing has spent yet is handed straight back,
     and a caller that arrives while the challenge is still running waits for
     it rather than sending nothing. With `force` the widget is re-run and the
     next token is waited for, which is what a caller wants after spending
     one. */
  const getToken = useCallback(
    (force = false): Promise<string> => {
      if (!force && tokenRef.current) return Promise.resolve(tokenRef.current);
      if (!widgetIdRef.current || !window.turnstile) {
        return Promise.reject(new Error('The human check is not ready yet.'));
      }

      const waiting = new Promise<string>((resolve, reject) => {
        const waiter = { resolve, reject };
        waitersRef.current.push(waiter);
        window.setTimeout(() => {
          if (!waitersRef.current.includes(waiter)) return;
          waitersRef.current = waitersRef.current.filter((entry) => entry !== waiter);
          reject(new Error('The human check timed out.'));
        }, TOKEN_WAIT_MS);
      });

      if (force) {
        clearVerification();
        setError(null);
        window.turnstile.reset(widgetIdRef.current);
      }
      return waiting;
    },
    [clearVerification],
  );

  return {
    containerRef,
    token,
    isVerified: Boolean(token),
    isLoading,
    error,
    reset,
    getToken,
  };
};

export type TurnstileHandle = {
  reset: () => void;
  getToken: (force?: boolean) => Promise<string>;
};

export type TurnstileProps = UseTurnstileOptions & {
  className?: string;
};

export const Turnstile = forwardRef<TurnstileHandle, TurnstileProps>(
  ({ className = '', ...options }, ref) => {
    const { containerRef, isVerified, isLoading, error, reset, getToken } = useTurnstile(options);

    useImperativeHandle(ref, () => ({ reset, getToken }), [getToken, reset]);

    return (
      <div className={className}>
        <div ref={containerRef} aria-label="Security verification" />
        <div className="mt-2 min-h-5 text-sm" aria-live="polite">
          {error && (
            <span className="text-red-600" role="alert">
              {error}
            </span>
          )}
          {!error && isVerified && <span className="text-green-600">Verification complete.</span>}
          {!error && isLoading && <span className="text-gray-500">Checking your browser…</span>}
        </div>
      </div>
    );
  },
);

Turnstile.displayName = 'Turnstile';
