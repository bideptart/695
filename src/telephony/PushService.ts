import {Platform} from 'react-native';
import VoipPushNotification from 'react-native-voip-push-notification';
import {reportIncomingCall} from './CallKeepService';

/* ---------------------------------------------------------------------------
   Waking a handset that is asleep.

   A phone in a pocket has no live connection to the switch — iOS suspends the
   app and Android dozes it. The ONLY way to ring it is for the platform to ask
   Apple or Google to wake us. Everything in this file exists for that one
   moment.

   Our platform already has the server half of this: notification-api builds a
   real Apple VoIP push (apns-push-type: voip) and a high-priority Android
   message, and login already stores both tokens against the device. What did
   not exist is anything in the CALL path that calls it — see
   ../../backend-link/ for that piece.
   --------------------------------------------------------------------------- */

export interface CallPushPayload {
  callerId: string;
  callerName?: string;
  extension?: string;
  domain?: string;
  callUuid?: string;
}

let cachedFcmToken = '';
let cachedVoipToken = '';

/* Firebase is Android-only in this app, and its iOS native module is excluded
   in react-native.config.js — iOS is woken by a VoIP push sent straight to
   Apple, never through Firebase. A top-level import would therefore crash on
   iOS at startup, reaching for a module that is not in the binary. Required
   lazily, and only on Android. */
let fcmWarned = false;
function fcm(): any | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-firebase/messaging').default;
  } catch {
    /* Firebase is not configured in this build — no google-services.json, so
       the native side is not initialised. That is a legitimate state: Android
       cannot be woken for a call until the inbound-call push link in
       backend-link/ is applied anyway, so a test build ships without it.

       Degrading here rather than throwing matters because this runs at module
       scope from index.js, before React has mounted. An exception here is not
       a broken feature, it is an app that will not start. The Me screen
       already tells the person their phone cannot ring. */
    if (!fcmWarned) {
      fcmWarned = true;
      console.warn('Firebase messaging unavailable; this phone cannot be woken for calls.');
    }
    return null;
  }
}

const readCallPayload = (raw: any): CallPushPayload | null => {
  const d = raw?.data ?? raw ?? {};
  const type = String(d.type ?? '').toLowerCase();
  if (type && type !== 'call') {
    return null;
  }
  const callerId = String(d.callerId ?? d.caller_id ?? d.from ?? '').trim();
  if (!callerId) {
    return null;
  }
  return {
    callerId,
    callerName: d.callerName ?? d.caller_name ?? d.title ?? undefined,
    extension: d.extension ?? undefined,
    domain: d.domain ?? undefined,
    callUuid: d.callUuid ?? d.call_uuid ?? d.uuid ?? undefined,
  };
};

/* Called from index.js at module scope, NOT from a component.

   A push that wakes the app from a cold start is delivered before React has
   mounted anything. A handler registered inside a useEffect does not exist yet
   at that moment and the call is silently lost. */
export function registerCallPushHandlers(): void {
  if (Platform.OS === 'ios') {
    /* On iOS the rule is absolute: when a VoIP push arrives you MUST report an
       incoming call to CallKit before this callback returns. Apple kills the
       app — and revokes its PushKit privileges after repeated offences — if you
       do not. So this reports the call first and lets SIP catch up afterwards;
       it never waits for the network. */
    VoipPushNotification.addEventListener('notification', (notification: any) => {
      const payload = readCallPayload(notification);
      if (payload) {
        reportIncomingCall(payload);
      }
      VoipPushNotification.onVoipNotificationCompleted(
        notification?.uuid ?? payload?.callUuid ?? '',
      );
    });

    VoipPushNotification.addEventListener('register', (token: string) => {
      cachedVoipToken = token;
    });

    VoipPushNotification.addEventListener('didLoadWithEvents', (events: any[]) => {
      /* Events that arrived while the app was being launched. Without draining
         this queue, the very first call after a cold start is the one that
         goes missing — the hardest kind of bug to reproduce by hand. */
      (events ?? []).forEach(event => {
        if (event?.name === 'RNVoipPushRemoteNotificationReceivedEvent') {
          const payload = readCallPayload(event?.data);
          if (payload) {
            reportIncomingCall(payload);
          }
        }
        if (event?.name === 'RNVoipPushRemoteNotificationsRegisteredEvent') {
          cachedVoipToken = String(event?.data ?? '');
        }
      });
    });
  }

  if (Platform.OS === 'android') {
    /* A data-only, high-priority message. It must be data-only: a message
       carrying a `notification` block is handed to the system tray instead of
       to us, and the app is never woken to ring. notification-api's Android
       branch is built this way already. */
    const messaging = fcm();
    messaging?.().setBackgroundMessageHandler(async (remoteMessage: unknown) => {
      const payload = readCallPayload(remoteMessage);
      if (payload) {
        reportIncomingCall(payload);
      }
    });
  }
}

/* Collected BEFORE sign-in, because the login request is the only place the
   platform accepts these tokens. */
export async function collectPushTokens(): Promise<{
  device_token?: string;
  device_token_voip?: string;
}> {
  const out: {device_token?: string; device_token_voip?: string} = {};

  try {
    const messaging = fcm();
    if (messaging) {
      const status = await messaging().requestPermission();
      const granted =
        status === messaging.AuthorizationStatus.AUTHORIZED ||
        status === messaging.AuthorizationStatus.PROVISIONAL;
      if (granted) {
        cachedFcmToken = await messaging().getToken();
        out.device_token = cachedFcmToken;
      }
    }
  } catch {
    /* Refusing notifications is a legitimate choice. The app still works for
       calls made and received while it is open; it simply cannot be woken. The
       Me screen tells the person that plainly rather than failing silently. */
  }

  if (Platform.OS === 'ios') {
    try {
      VoipPushNotification.registerVoipToken();
      /* The token arrives asynchronously on the 'register' event. Give it a
         moment; if it has not arrived, sign in without it and refresh on the
         next launch rather than blocking the person at the login screen. */
      const token = await waitForVoipToken(3000);
      if (token) {
        out.device_token_voip = token;
      }
    } catch {
      /* Same reasoning as above. */
    }
  }

  return out;
}

function waitForVoipToken(timeoutMs: number): Promise<string> {
  if (cachedVoipToken) {
    return Promise.resolve(cachedVoipToken);
  }
  return new Promise(resolve => {
    const started = Date.now();
    const tick = setInterval(() => {
      if (cachedVoipToken) {
        clearInterval(tick);
        resolve(cachedVoipToken);
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(tick);
        resolve('');
      }
    }, 150);
  });
}

export const getCachedTokens = () => ({
  device_token: cachedFcmToken,
  device_token_voip: cachedVoipToken,
});

/* Whether this handset can be rung while it is asleep. Shown honestly on the
   Me screen: a person who has refused notifications should know their phone
   will not ring, rather than discovering it by missing a call. */
export const canBeWokenForCalls = (): boolean =>
  Platform.OS === 'ios' ? Boolean(cachedVoipToken) : Boolean(cachedFcmToken);
