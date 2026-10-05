// Floatchat external website widget SDK — entry point.
// Ported/trimmed from Floatchat-web-app: app/javascript/entrypoints/sdk.js
//
// Host embeds:
//   window.floatchatSettings = { position, type, launcherTitle, hideMessageBubble };
//   floatchatSDK.run({ websiteToken: '<inbox id>', baseUrl: 'https://host' });
//
// Website-widget-consolidation Phase 2 (final) -- message creation always goes
// through inbox-api now. There is no more captain-api widget backend in this
// SDK: run() no longer takes a `backend` option (a stray one on an old cached
// embed snippet is simply ignored), and IFrameHelper.getUrl() always builds the
// /widget/inbox-widget.html URL. This does NOT touch Captain AI itself -- once a
// message lands in inbox-api, Inbox#captain_assistant_id + CaptainAiReplyJob
// (inbox-api, channel-agnostic) still hand it to captain-api for an AI reply
// exactly as before; only the visitor-facing "where does a new message get
// created" path was ever captain-api-or-inbox-api. `inboxApiUrl` still resolves
// from an explicit run() argument or DEFAULT_INBOX_API_URL below -- see that
// constant's own comment.
import { IFrameHelper } from './iframe-helper';
import { onBubbleClick } from './bubble';
import { addClasses, removeClasses } from './dom';
import { getSettings } from './settings';
import {
  getCookie, setCookie, removeCookie, newSessionKey, sessionCookieName, identityCookieName,
} from './cookies';

// Baked in at SDK build time (same VITE_INBOX_API_BASE_URL env var
// website-inbox-settings.tsx/done-step.tsx already read to build their
// copy-pasteable snippet's `inboxApiUrl` line) so a widget snippet no longer
// has to spell out this deployment's backend URL in plain text on every
// customer's site -- run({ websiteToken, baseUrl }) alone is enough; an
// explicit `inboxApiUrl` argument, when a caller does pass one, still wins
// (self-hosted deployments pointing at a non-default inbox-api instance,
// tests, etc).
const DEFAULT_INBOX_API_URL = import.meta.env.VITE_INBOX_API_BASE_URL || '';

const readIdentity = websiteToken => {
  try {
    const raw = getCookie(identityCookieName(websiteToken));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const run = ({ websiteToken, baseUrl, inboxApiUrl } = {}) => {
  if (!websiteToken) {
    console.error('Floatchat: websiteToken is required');
    return;
  }
  // Always inbox-api -- see this file's header comment. A caller can still pass
  // an explicit inboxApiUrl (self-hosted deployments, tests); otherwise this
  // falls back to DEFAULT_INBOX_API_URL (VITE_INBOX_API_BASE_URL baked in at
  // SDK build time).
  const resolvedInboxApiUrl = inboxApiUrl || DEFAULT_INBOX_API_URL;
  if (!resolvedInboxApiUrl) {
    console.error('Floatchat: inboxApiUrl is required (and no VITE_INBOX_API_BASE_URL was baked into this build)');
    return;
  }
  if (window.$floatchat && window.$floatchat.hasLoaded) return;

  const origin = baseUrl || window.location.origin;
  const settings = getSettings();

  // Session identity lives on the host page.
  const ck = sessionCookieName(websiteToken);
  let sessionKey = getCookie(ck);
  if (!sessionKey) {
    sessionKey = newSessionKey();
    setCookie(ck, sessionKey);
  }

  window.$floatchat = {
    baseUrl: origin,
    websiteToken,
    sessionKey,
    identity: readIdentity(websiteToken),
    hasLoaded: false,
    isOpen: false,
    identityToken: null,
    widgetColor: '#000000',
    inboxApiUrl: resolvedInboxApiUrl,
    ...settings,
  };

  // inbox-api's Api::WebhooksController#web_widget_config response is shaped to
  // match captain-api's old GET /public/inboxes/{id} response on exactly the
  // fields read below (widget_color/widget_position/launcher_title/widget_type),
  // left over from when this SDK supported both backends -- no captain-api branch
  // needed here anymore.
  const configUrl = `${resolvedInboxApiUrl}/api/webhooks/web-widget/${encodeURIComponent(websiteToken)}?host=${encodeURIComponent(window.location.hostname)}`;

  fetch(configUrl)
    .then(r => r.json())
    .then(json => {
      const cfg = json.data || {};
      if (cfg.enabled === false) return;
      window.$floatchat.widgetColor = cfg.widget_color || '#000000';
      if (cfg.widget_position) window.$floatchat.position = cfg.widget_position === 'left' ? 'left' : 'right';
      if (cfg.launcher_title) window.$floatchat.launcherTitle = cfg.launcher_title;
      // The inbox's "Type" setting drives the bubble design unless the host page
      // explicitly set floatchatSettings.type.
      if (!(window.floatchatSettings || {}).type && cfg.widget_type) {
        window.$floatchat.type = cfg.widget_type === 'expanded_bubble' ? 'expanded_bubble' : 'standard';
      }

      IFrameHelper.createFrame({
        baseUrl: origin, websiteToken, sessionKey, identity: window.$floatchat.identity,
        inboxApiUrl: window.$floatchat.inboxApiUrl,
      });
    })
    .catch(err => console.error('Floatchat: failed to load widget config', (err && err.message)));
};

const api = {
  run,
  isOpen: false,
  hasLoaded: false,

  toggle(state) {
    IFrameHelper.events.toggleBubble(state);
  },

  toggleBubbleVisibility(visibility) {
    const widgetElm = document.querySelector('.woot--bubble-holder');
    const holder = document.querySelector('.woot-widget-holder');
    if (visibility === 'hide') {
      addClasses(holder, 'woot-widget--without-bubble');
      addClasses(widgetElm, 'woot-hidden');
      if (window.$floatchat) window.$floatchat.hideMessageBubble = true;
    } else if (visibility === 'show') {
      removeClasses(widgetElm, 'woot-hidden');
      removeClasses(holder, 'woot-widget--without-bubble');
      if (window.$floatchat) window.$floatchat.hideMessageBubble = false;
    }
  },

  // identifier + user profile + server-computed HMAC (see /identity-token).
  // Always inbox-api's own POST .../web-widget/:website_token/identity-token
  // (Api::WebhooksController#web_widget_identity_token) -- see this file's
  // header comment.
  setUser(identifier, user, identifierHash) {
    if (!identifier || typeof identifier !== 'string') {
      throw new Error('setUser: identifier must be a non-empty string');
    }
    if (!identifierHash) {
      throw new Error('setUser: identifierHash is required (HMAC-SHA256, server-side)');
    }
    const s = window.$floatchat || {};
    const url = `${s.inboxApiUrl}/api/webhooks/web-widget/${encodeURIComponent(s.websiteToken)}/identity-token`;
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        identifier_hash: identifierHash,
        name: (user && user.name) || null,
        email: (user && user.email) || null,
        phone_number: (user && user.phone_number) || null,
        avatar_url: (user && user.avatar_url) || null,
        custom_attributes: (user && user.custom_attributes) || null,
      }),
    })
      .then(r => r.json())
      .then(json => {
        const token = json.data && json.data.widget_auth_token;
        if (token) {
          window.$floatchat.identityToken = token;
          IFrameHelper.sendMessage('set-identity', { widget_auth_token: token });
        }
      })
      .catch(err => console.error('Floatchat: setUser failed', (err && err.message)));
  },

  clearUser() {
    if (window.$floatchat) window.$floatchat.identityToken = null;
    IFrameHelper.sendMessage('clear-identity', {});
  },

  reset() {
    const s = window.$floatchat;
    if (!s) return;
    if (s.isOpen) onBubbleClick({ toggleValue: false });
    removeCookie(sessionCookieName(s.websiteToken));
    const newKey = newSessionKey();
    setCookie(sessionCookieName(s.websiteToken), newKey);
    s.sessionKey = newKey;
    const iframe = IFrameHelper.getAppFrame();
    if (iframe) {
      iframe.src = IFrameHelper.getUrl({
        baseUrl: s.baseUrl,
        websiteToken: s.websiteToken,
        sessionKey: newKey,
        hostname: window.location.hostname,
        inboxApiUrl: s.inboxApiUrl,
      });
    }
  },
};

// Keep `isOpen` / `hasLoaded` observable on the public object.
Object.defineProperty(api, 'isOpen', {
  get: () => !!(window.$floatchat && window.$floatchat.isOpen),
  set: v => { if (window.$floatchat) window.$floatchat.isOpen = v; },
});
Object.defineProperty(api, 'hasLoaded', {
  get: () => !!(window.$floatchat && window.$floatchat.hasLoaded),
});

window.floatchatSDK = api;
export default api;
