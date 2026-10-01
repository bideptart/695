// Session identity lives on the HOST page (first-party cookie), mirroring Chatwoot's
// `cw_conversation`. Kept as the existing `fc_conversation_<token>` name.

export const getCookie = name => {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
};

export const setCookie = (name, value) => {
  const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie =
    name + '=' + encodeURIComponent(value) + '; expires=' + expires + '; path=/; SameSite=Lax';
};

export const removeCookie = name => {
  document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
};

export const newSessionKey = () =>
  window.crypto && window.crypto.randomUUID
    ? window.crypto.randomUUID()
    : 'w' + Date.now() + Math.random().toString(16).slice(2);

export const sessionCookieName = token => 'fc_conversation_' + token;

// Visitor identity (name/email/phone), same first-party-per-host-page scoping as
// the session cookie above — a returning visitor on THIS website is remembered;
// a different website (or a different browser) starts fresh.
export const identityCookieName = token => 'fc_identity_' + token;
