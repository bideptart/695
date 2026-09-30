/**
 * Meta JS SDK loader + shared `window.FB` typings, used by both the
 * WhatsApp Embedded Signup step (whatsapp-embedded-step.tsx) and the
 * Facebook Page connect step (facebook-step.tsx). Split out here now
 * that a second consumer needs it, rather than each step declaring its
 * own `Window.FB` global — TS doesn't allow two conflicting
 * declarations of the same global interface member in one program, and
 * the two flows' `FB.login()` calls really do take different option
 * shapes (see below), so they can't just share whatsapp-embedded-step's
 * original narrower type as-is.
 *
 * `FB.login`'s real signature differs by flow: Embedded Signup passes
 * `config_id`/`response_type: 'code'` and gets back an OAuth `code`; a
 * normal Facebook Login (this file's actual use in facebook-step.tsx)
 * passes `scope` and gets back a page-access-ready `accessToken`
 * directly (see Meta's JS SDK docs for both). One `login` signature
 * with a union `opts` type covers both call shapes — the two flows
 * never mix fields, so this doesn't weaken either caller's typing.
 */
declare global {
  interface Window {
    FB?: {
      init: (opts: { appId: string; version: string; xfbml?: boolean }) => void;
      login: (
        callback: (response: {
          status?: string;
          authResponse?: { code?: string; accessToken?: string } | null;
        }) => void,
        opts:
          | { config_id: string; response_type: 'code'; override_default_response_type: true }
          // auth_type: 'reauthorize' forces Facebook's login dialog to
          // re-prompt for permissions even if this browser already has a
          // valid FB session for the app — needed by the inbox settings
          // page's "Reconnect" action (social-inbox-settings.tsx) so a
          // fresh accessToken actually comes back instead of Facebook
          // silently reusing whatever's cached, which is often the same
          // stale/invalidated authorization that triggered the reconnect.
          | { scope: string; auth_type?: 'reauthorize' },
      ) => void;
      AppEvents?: { logPageView: () => void };
    };
    fbAsyncInit?: () => void;
  }
}

export const META_SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';
/** Matches whatsapp-embedded-step.tsx's original default — Meta's JS SDK
 * versions the Graph API calls it makes on the login popup's behalf, not
 * the REST calls a backend makes separately (inbox-api's own Graph API
 * calls pin their own, newer version — see FacebookPagesLookupService/
 * MetaEmbeddedSignupService's GRAPH_API_BASE). */
export const META_GRAPH_API_VERSION = 'v19.0';

/** Loads the Meta JS SDK script once and resolves when window.FB is
 * ready. Safe to call more than once (e.g. re-mounting a step) — resolves
 * immediately if window.FB already exists, and never appends a second
 * script tag. */
export const loadMetaSdk = (appId: string, version: string = META_GRAPH_API_VERSION) =>
  new Promise<void>((resolve) => {
    if (window.FB) {
      resolve();
      return;
    }
    window.fbAsyncInit = () => {
      window.FB?.init({ appId, version, xfbml: true });
      resolve();
    };
    if (document.getElementById('meta-js-sdk')) return;
    const script = document.createElement('script');
    script.id = 'meta-js-sdk';
    script.src = META_SDK_SRC;
    script.async = true;
    script.defer = true;
    document.body.appendChild(script);
  });

export {};
