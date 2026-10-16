/* What this browser keeps when somebody signs out, and what it forgets.
 *
 * Sign out used to remove the session token and one other key. Everything else
 * the portal had written for the person stayed in the browser: the filters on
 * their conversations, the notifications they had hidden, the people they had
 * starred, their own labels on their contacts, a number they were waiting for,
 * the admin screens they had last opened. The next person to sign in on that
 * browser - at a shared desk, that is a colleague, and on a shared machine it
 * can be somebody from another company - was shown some of it, and all of it
 * could be read out of the browser's storage.
 *
 * THE RULE IS A KEEP LIST, NOT A REMOVE LIST. A remove list is only ever as
 * complete as the day it was written: the next screen to store something for a
 * person would be missed. So everything goes except what is named below, and a
 * new key is forgotten at sign-out unless somebody decides, here, that it
 * belongs to the device rather than to the person.
 *
 * What is kept belongs to THIS BROWSER ON THIS MACHINE, and says nothing about
 * who was signed in or what they looked at - with two exceptions that are named
 * as such. Each entry says why it is here.
 *
 * Session storage is emptied whole: it holds drafts and steps of a flow in
 * progress, and a sign-out ends every flow.
 *
 * No React and no I/O of its own: the two stores are handed in
 * (tests/sign-out-storage-test.cjs).
 */

export interface KeptKey {
  key: string;
  why: string;
}

/** Keys kept by exact name. */
export const KEPT_AT_SIGN_OUT: KeptKey[] = [
  {
    key: 'ucaas-device-id',
    why: 'Names this browser in the list of signed-in devices. Without it every sign-in is a new device, and the limit on sessions throws out one of the account\'s other sessions each time.',
  },
  {
    key: 'ucaas-device-secret',
    why: 'EXCEPTION, a credential: the secret the server issued when "remember this device" was ticked. It only lets a correct password skip the e-mailed code, the server keeps a hash and replaces it on every use, and forgetting it at sign-out would make the tick box mean nothing.',
  },
  {
    key: 'ucaas-remember-device',
    why: 'Whether the "remember this device" box was ticked last time. It is read on the sign-in page, before anybody is signed in.',
  },
  { key: 'mcm-theme', why: 'Light or dark.' },
  {
    key: 'org_uuid',
    why: 'Which site this address serves (the organisation the sign-in page is branded for). Sent with the sign-in request itself; public.',
  },
  { key: 'mcm_chat_sidebar_width_v2', why: 'How wide the conversation list was dragged.' },
  { key: 'mcm_contact_panel_width', why: 'How wide the contact panel was dragged.' },
  { key: 'unified_webrtc_audio_devices_v1', why: 'Which microphone and speaker of this computer the softphone uses.' },
  {
    key: 'mcm_sip_browser_contact_v1',
    why: 'A random name for this browser as a softphone endpoint. It names the browser, not the person, and a new one each time would leave stale registrations behind.',
  },
  {
    key: 'mcm_notification_prefs_v1',
    why: 'Pop-up and sound choices from My Account > Notifications. They belong to this browser, not to the account (lib/notification-prefs.ts): a desk PC that rings loudly and a laptop that does not. Kinds and volumes only; nothing about calls or people.',
  },
  { key: 'signup_v2', why: 'A developer switch for which sign-up page the pricing page opens.' },
  {
    key: 'fax695TestRun.v1',
    why: 'EXCEPTION: a tester\'s recorded results for the fax test run, on the staging site only. The plan itself has the tester sign out part way through, and a run is hours of notes.',
  },
];

/** Keys kept by what they begin with. */
export const KEPT_PREFIXES_AT_SIGN_OUT: KeptKey[] = [
  {
    key: 'mcm-site-info:',
    why: 'The site\'s public branding (name, logo, colours), cached so the sign-in page does not flash unbranded.',
  },
];

export const isKeptAtSignOut = (key: string): boolean =>
  KEPT_AT_SIGN_OUT.some((kept) => kept.key === key) ||
  KEPT_PREFIXES_AT_SIGN_OUT.some((kept) => key.startsWith(kept.key));

type Store = Pick<Storage, 'length' | 'key' | 'removeItem'>;

const keysOf = (store: Store): string[] => {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (typeof key === 'string') keys.push(key);
  }
  return keys;
};

/**
 * Forget the person: everything in local storage that is not on the keep
 * list, and everything in session storage.
 *
 * Never throws - storage that cannot be read or written (a private window,
 * blocked site data) must not stop a sign-out. Returns the local keys it
 * removed, for the test and for nothing else.
 */
export const forgetSignedInPerson = (
  local: Store | null | undefined,
  session: Store | null | undefined,
): string[] => {
  const removed: string[] = [];
  try {
    if (local) {
      /* Listed first and removed afterwards: removing while counting shifts
         the positions and skips every other key. */
      for (const key of keysOf(local)) {
        if (isKeptAtSignOut(key)) continue;
        local.removeItem(key);
        removed.push(key);
      }
    }
  } catch {
    /* Storage blocked or unavailable: nothing more can be removed. */
  }
  try {
    if (session) for (const key of keysOf(session)) session.removeItem(key);
  } catch {
    /* as above */
  }
  return removed;
};

/* ---- what is held in memory -------------------------------------------------
 *
 * Emptying storage is not enough when a screen also holds the person's things
 * in memory and writes them back as it is torn down. The Messenger does: it
 * keeps unsent drafts in module memory and persists them on unmount and on
 * `beforeunload` - and sign-out reloads the page, so the drafts were written
 * back into session storage AFTER the wipe, and session storage survives a
 * reload. The next person on that tab was shown what the last one had typed.
 *
 * So forgetting has two halves, in this order: first everything that holds
 * something in memory is told to drop it (an event, because those screens are
 * loaded on demand and this file must not import them), then storage is
 * emptied. A holder must also refuse to write once there is no session - see
 * `mayKeepForSession`.
 */
export const PERSON_FORGOTTEN_EVENT = 'mcm:person-forgotten';

/** In this browser: memory first, then storage. Never throws. */
export const forgetSignedInPersonHere = (): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    window.dispatchEvent(new CustomEvent(PERSON_FORGOTTEN_EVENT));
  } catch {
    /* A browser without CustomEvent still has its storage emptied. */
  }
  let local: Storage | null = null;
  let session: Storage | null = null;
  try {
    local = window.localStorage;
    session = window.sessionStorage;
  } catch {
    /* Storage blocked outright: nothing is kept there either. */
  }
  return forgetSignedInPerson(local, session);
};

/**
 * Forget the person in THIS TAB ONLY: what is held in memory, and this tab's
 * session storage. Local storage is left alone.
 *
 * For a tab that learns from another tab that its session is gone - signed
 * out there, ended there, or replaced by somebody else's. Local storage is
 * shared, and by now it is the other tab's: already emptied by the sign-out,
 * or already holding the next person's things. Session storage is not shared.
 * It belongs to the tab, it survives the reload that follows, and it is where
 * the last person's unsent drafts were still sitting when the next person
 * signed in on that tab.
 */
export const forgetPersonInThisTab = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PERSON_FORGOTTEN_EVENT));
  } catch {
    /* Storage is still emptied. */
  }
  try {
    forgetSignedInPerson(null, window.sessionStorage);
  } catch {
    /* Storage blocked outright: nothing is kept there either. */
  }
};

/**
 * Whether something may be written to storage on behalf of a signed-in
 * person: only while there is a session. The token is the first thing a
 * sign-out removes, so anything that checks this cannot write a person's
 * things back after they have left - however late it runs.
 */
export const mayKeepForSession = (token: unknown): boolean => typeof token === 'string' && token.trim().length > 0;

/**
 * Whether a session that simply stopped working takes the person's stored
 * things with it.
 *
 * When the portal cannot read who is signed in (the server did not answer
 * after its retries) it drops the token and returns to the sign-in page. That
 * is a sign-out and is treated as one - except while a sign-up payment or a
 * plan renewal is in progress. Those keep their place in storage so that the
 * person can carry on from the step they were on, exactly as before; the
 * token they were using is removed either way.
 */
export const forgetsPersonWhenSessionIsLost = (flags: {
  paymentRequired: boolean;
  planPending: boolean;
}): boolean => !flags.paymentRequired && !flags.planPending;
