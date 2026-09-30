/**
 * Instagram Business Login — redirect-based OAuth, NOT a JS SDK popup
 * like Facebook Login (see facebook-sdk.ts). Meta's current Instagram
 * messaging surface ("Instagram API with Instagram Login" / "Business
 * Login for Instagram") only supports a server-side authorization-code
 * redirect flow: this file builds that redirect URL and reads back the
 * `code`/`state`/`error` Instagram's redirect sends to this same page —
 * the actual code -> token exchange happens server-side in inbox-api
 * (InstagramLoginService), since it needs INSTAGRAM_APP_SECRET, which
 * never belongs in the browser. See instagram-step.tsx and
 * instagram-channel-build-plan.md, Phase 2.
 */

// Real, checked bug (not a setup/config issue): this used to point at
// api.instagram.com/oauth/authorize, which is the OLD/legacy Instagram
// Basic Display API's authorization domain. Confirmed directly against
// Meta's current "Business Login for Instagram" docs
// (developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login)
// that the CURRENT authorization endpoint for this product is
// www.instagram.com, not api.instagram.com -- sending the user to the
// wrong domain is exactly why the login screen appeared (some Instagram
// login page loads either way) but the redirect back to this app never
// happened: it wasn't the Business Login product's own OAuth handler.
// The subsequent token-exchange calls in InstagramLoginService
// (api.instagram.com/oauth/access_token for the short-lived token,
// graph.instagram.com/access_token for the long-lived one) are a
// separate, still-correct part of the flow -- only this authorization
// URL was wrong.
export const INSTAGRAM_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';

/** Scope Chatwoot's own Instagram integration requests for DM messaging
 * (confirmed against developers.chatwoot.com/self-hosted/instagram-app-review
 * and Meta's current Instagram Platform docs while researching the build
 * plan) — instagram_business_basic for the profile fields this step
 * shows (username/name/profile picture), instagram_business_manage_messages
 * for actually sending/receiving DMs. Meta adds the `human_agent` 24h-
 * window-bypass permission automatically once manage_messages is
 * granted — it isn't a separate scope to request here. */
export const INSTAGRAM_LOGIN_SCOPE = 'instagram_business_basic,instagram_business_manage_messages';

/** This step's own URL with no query string — used as BOTH the
 * redirect_uri Instagram sends the browser back to AND (unchanged) the
 * page that then reads `code` off the URL via readInstagramCallbackParams
 * below. Must exactly match a redirect URI registered on the Instagram
 * Login product in the Meta App dashboard. Plain window.location.origin
 * (not an env-configured public URL) — Instagram only needs to redirect
 * the USER'S BROWSER here, not reach it server-to-server the way a
 * webhook URL does, so localhost works fine for local dev. */
export const buildInstagramRedirectUri = () =>
  `${window.location.origin}/channels/inboxes/new/instagram`;

export const buildInstagramAuthorizeUrl = (appId: string, state: string) => {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: buildInstagramRedirectUri(),
    scope: INSTAGRAM_LOGIN_SCOPE,
    response_type: 'code',
    state,
  });
  return `${INSTAGRAM_AUTHORIZE_URL}?${params.toString()}`;
};

export interface InstagramCallbackParams {
  code: string | null;
  state: string | null;
  error: string | null;
  errorDescription: string | null;
}

/** Reads Instagram's redirect callback params off the current URL —
 * `code`/`state` on success, `error`/`error_description` if the user
 * denied access. Doesn't touch history/routing itself — the caller
 * (instagram-step.tsx) clears the query string once it's done reading
 * these (via history.replaceState) so a page refresh doesn't try to
 * replay an already-used authorization code. */
export const readInstagramCallbackParams = (): InstagramCallbackParams => {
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
 * Instagram and back (unlike React component state, which remounts
 * fresh) — and compared against what comes back on the redirect. */
export const INSTAGRAM_OAUTH_STATE_KEY = 'instagram_oauth_state';

export const generateInstagramOauthState = () => {
  const state = window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  sessionStorage.setItem(INSTAGRAM_OAUTH_STATE_KEY, state);
  return state;
};

export const consumeStoredInstagramOauthState = () => {
  const state = sessionStorage.getItem(INSTAGRAM_OAUTH_STATE_KEY);
  sessionStorage.removeItem(INSTAGRAM_OAUTH_STATE_KEY);
  return state;
};

/** Reauthorize mode marker — set by the settings page's "Reconnect"
 * button (social-inbox-settings.tsx) right before kicking off the same
 * OAuth redirect a brand-new connect uses, and read back by
 * instagram-step.tsx on the redirect-back visit. Instagram's own
 * `state` param is already spoken for by the CSRF check above and
 * can't also carry "and apply this to inbox X", so this rides
 * alongside it in a second sessionStorage key instead. Cleared by
 * instagram-step.tsx as soon as it's read, same one-shot-use pattern
 * as INSTAGRAM_OAUTH_STATE_KEY. */
export const INSTAGRAM_REAUTHORIZE_INBOX_ID_KEY = 'instagram_reauthorize_inbox_id';

/** Kicks off the Instagram OAuth redirect in reauthorize mode for an
 * existing inbox — same redirect URL/CSRF state as a brand-new connect
 * (buildInstagramAuthorizeUrl/generateInstagramOauthState), just also
 * stamping the target inbox id so instagram-step.tsx knows to apply the
 * result to this inbox instead of continuing the add-inbox wizard. */
export const startInstagramReauthorize = (appId: string, inboxId: number | string) => {
  sessionStorage.setItem(INSTAGRAM_REAUTHORIZE_INBOX_ID_KEY, String(inboxId));
  const state = generateInstagramOauthState();
  window.location.href = buildInstagramAuthorizeUrl(appId, state);
};
