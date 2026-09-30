/**
 * Google/Microsoft OAuth for the Email channel's Add Inbox wizard step
 * — same redirect-based shape as instagram-oauth.ts (full-page
 * navigation, not a JS-SDK popup: both Google's IMAP/SMTP scope and
 * Microsoft's Graph/IMAP scopes only support a server-side
 * authorization-code redirect flow, no embeddable popup SDK equivalent
 * to Meta's), parameterized by provider instead of two near-duplicate
 * files since the shape really is identical between the two here — see
 * inbox-api.tsx's own comment on why GoogleAuthController/
 * MicrosoftAuthController share one result interface. The actual code
 * -> token exchange happens server-side in inbox-api
 * (GoogleEmailLoginService/MicrosoftEmailLoginService), since it needs
 * a client secret, which never belongs in the browser. See
 * email-step.tsx.
 */

export type EmailOauthProvider = 'google' | 'microsoft';

const AUTHORIZE_URLS: Record<EmailOauthProvider, string> = {
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
  microsoft: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
};

/** Must match, token-for-token, GoogleEmailLoginService/
 * MicrosoftEmailLoginService's own scope handling on the backend —
 * Google's token endpoint doesn't re-check scope, but Microsoft's does
 * (see MicrosoftEmailLoginService::SCOPE's comment). Kept in sync by
 * hand; this app has no shared frontend/backend config layer to source
 * it from once, same as every other provider scope string here. */
const SCOPES: Record<EmailOauthProvider, string> = {
  google: 'email profile https://mail.google.com/',
  microsoft:
    'offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send openid profile email',
};

/** This step's own URL with no query string, one per provider — used as
 * BOTH the redirect_uri the provider sends the browser back to AND
 * (unchanged) the page that then reads `code` off the URL via
 * readEmailOauthCallbackParams below. Must exactly match a redirect URI
 * registered on the OAuth client (Google Cloud Console / Azure App
 * registration — see inbox-api's .env.example for exactly where).
 * Plain window.location.origin (not an env-configured public URL) —
 * same reasoning as buildInstagramRedirectUri: the provider only needs
 * to redirect the USER'S BROWSER here, not reach it server-to-server,
 * so localhost works fine for local dev. */
export const buildEmailOauthRedirectUri = (provider: EmailOauthProvider) =>
  `${window.location.origin}/channels/inboxes/new/email/${provider}`;

export const buildEmailOauthAuthorizeUrl = (
  provider: EmailOauthProvider,
  clientId: string,
  state: string,
) => {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: buildEmailOauthRedirectUri(provider),
    scope: SCOPES[provider],
    response_type: 'code',
    state,
  });
  if (provider === 'google') {
    // Required on every authorize request to guarantee a refresh_token
    // comes back — see GoogleEmailLoginService's header comment. Google
    // only issues one when the consent screen is actually shown;
    // without prompt=consent, a returning user who already granted
    // access gets silently re-authorized with NO refresh_token in the
    // response, which GoogleEmailLoginService then rejects outright
    // rather than creating a channel that can never renew its access
    // token.
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
  }
  return `${AUTHORIZE_URLS[provider]}?${params.toString()}`;
};

export interface EmailOauthCallbackParams {
  code: string | null;
  state: string | null;
  error: string | null;
  errorDescription: string | null;
}

/** Reads the provider's redirect callback params off the current URL —
 * `code`/`state` on success, `error`/`error_description` if the user
 * denied access (both providers use this same param naming). Doesn't
 * touch history/routing itself — the caller (email-step.tsx) clears the
 * query string once it's done reading these (via history.replaceState)
 * so a page refresh doesn't try to replay an already-used authorization
 * code. */
export const readEmailOauthCallbackParams = (): EmailOauthCallbackParams => {
  const params = new URLSearchParams(window.location.search);
  return {
    code: params.get('code'),
    state: params.get('state'),
    error: params.get('error'),
    errorDescription: params.get('error_description'),
  };
};

/** A random-enough state value for one login attempt's CSRF check,
 * stashed in sessionStorage — survives the full-page redirect out to
 * Google/Microsoft and back (unlike React component state, which
 * remounts fresh) — and compared against what comes back on the
 * redirect. One shared key for both providers: only one email-connect
 * attempt is ever in flight in a given browser tab at a time, same
 * reasoning as instagram-oauth.ts's single INSTAGRAM_OAUTH_STATE_KEY. */
export const EMAIL_OAUTH_STATE_KEY = 'email_oauth_state';

export const generateEmailOauthState = () => {
  const state = window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  sessionStorage.setItem(EMAIL_OAUTH_STATE_KEY, state);
  return state;
};

export const consumeStoredEmailOauthState = () => {
  const state = sessionStorage.getItem(EMAIL_OAUTH_STATE_KEY);
  sessionStorage.removeItem(EMAIL_OAUTH_STATE_KEY);
  return state;
};
