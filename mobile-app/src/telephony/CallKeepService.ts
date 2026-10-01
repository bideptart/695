import {Platform} from 'react-native';
import RNCallKeep from 'react-native-callkeep';
import type {CallPushPayload} from './PushService';

/* ---------------------------------------------------------------------------
   The phone's own call screen.

   This is what makes the app feel like a phone rather than a website: the
   full-screen incoming call over the lock screen, the green and red buttons,
   the entry in the native call history, and correct behaviour when a normal
   carrier call arrives at the same time.

   iOS calls this CallKit, Android calls it ConnectionService. react-native-
   callkeep presents both behind one interface.
   --------------------------------------------------------------------------- */

type CallAction = (callUuid: string) => void;

interface Handlers {
  onAnswer?: CallAction;
  onEnd?: CallAction;
  onMute?: (callUuid: string, muted: boolean) => void;
  onHold?: (callUuid: string, held: boolean) => void;
  onDtmf?: (callUuid: string, digits: string) => void;
}

let handlers: Handlers = {};
let started = false;

/* A call reported to the operating system before SIP has caught up. iOS demands
   the call be reported the instant the push lands, which is always before the
   INVITE arrives, so the two have to be matched up afterwards by caller id. */
const pendingByUuid = new Map<string, CallPushPayload>();

export async function setupCallKeep(handlerSet: Handlers): Promise<void> {
  handlers = handlerSet;
  if (started) {
    return;
  }

  await RNCallKeep.setup({
    ios: {
      /* What iOS prints on its own call screen. Kept to the mark: the
         full name wraps to two lines there and reads as a sentence. */
      appName: 'MCM',
      supportsVideo: false,
      maximumCallGroups: '1',
      maximumCallsPerCallGroup: '2',
      includesCallsInRecents: true,
    },
    android: {
      alertTitle: 'Permission required',
      alertDescription:
        'MCM needs permission to show calls on your phone, so an incoming call appears the way a normal call does.',
      cancelButton: 'Not now',
      okButton: 'Allow',
      /* Required by the library's own type. Left empty on purpose: the
         permissions this app needs are declared in the manifest and requested
         by the platform at the right moment, and asking for extra ones up
         front is the fastest way to have someone refuse all of them. */
      additionalPermissions: [],
      /* Without a foreground service Android stops the audio a few seconds
         after the screen locks, and the call goes silent mid-sentence with no
         error anywhere. */
      foregroundService: {
        channelId: 'com.mycountrymobile.call',
        channelName: 'Ongoing calls',
        notificationTitle: 'On a call',
      },
      selfManaged: false,
    },
  });

  RNCallKeep.addEventListener('answerCall', ({callUUID}) => {
    handlers.onAnswer?.(callUUID);
  });
  RNCallKeep.addEventListener('endCall', ({callUUID}) => {
    pendingByUuid.delete(callUUID);
    handlers.onEnd?.(callUUID);
  });
  RNCallKeep.addEventListener('didPerformSetMutedCallAction', ({callUUID, muted}) => {
    handlers.onMute?.(callUUID, Boolean(muted));
  });
  RNCallKeep.addEventListener('didToggleHoldCallAction', ({callUUID, hold}) => {
    handlers.onHold?.(callUUID, Boolean(hold));
  });
  RNCallKeep.addEventListener('didPerformDTMFAction', ({callUUID, digits}) => {
    handlers.onDtmf?.(callUUID, String(digits ?? ''));
  });

  if (Platform.OS === 'android') {
    RNCallKeep.setAvailable(true);
  }

  started = true;
}

/* Called straight from the push handler. It must not await anything on the
   network: on iOS this has to complete inside the PushKit callback. */
export function reportIncomingCall(payload: CallPushPayload): string {
  const uuid = payload.callUuid || generateUuid();
  pendingByUuid.set(uuid, payload);
  RNCallKeep.displayIncomingCall(
    uuid,
    payload.callerId,
    payload.callerName || payload.callerId,
    'number',
    false,
  );
  return uuid;
}

/* The SIP INVITE has arrived for a call the operating system is already
   ringing. Matching is by caller id because the two arrive over completely
   different paths and share no identifier. */
export function matchPendingCall(callerId: string): string | null {
  const normalise = (v: string) => v.replace(/[^\d]/g, '').slice(-9);
  const wanted = normalise(callerId);
  for (const [uuid, payload] of pendingByUuid.entries()) {
    if (normalise(payload.callerId) === wanted) {
      return uuid;
    }
  }
  return null;
}

export function startOutgoingCall(callUuid: string, number: string, name?: string): void {
  RNCallKeep.startCall(callUuid, number, name || number, 'number', false);
}

export function reportConnected(callUuid: string): void {
  RNCallKeep.setCurrentCallActive(callUuid);
}

export function reportOutgoingRinging(callUuid: string): void {
  RNCallKeep.reportConnectingOutgoingCallWithUUID(callUuid);
  RNCallKeep.reportConnectedOutgoingCallWithUUID(callUuid);
}

export function endCall(callUuid: string): void {
  pendingByUuid.delete(callUuid);
  RNCallKeep.endCall(callUuid);
}

export function endAllCalls(): void {
  pendingByUuid.clear();
  RNCallKeep.endAllCalls();
}

/* Tells the operating system the call died before it was answered, so the
   native screen dismisses itself instead of ringing until it times out. */
export function reportCallFailed(callUuid: string): void {
  pendingByUuid.delete(callUuid);
  RNCallKeep.reportEndCallWithUUID(callUuid, 1 /* failed */);
}

export function setMuted(callUuid: string, muted: boolean): void {
  RNCallKeep.setMutedCall(callUuid, muted);
}

export function setOnHold(callUuid: string, held: boolean): void {
  RNCallKeep.setOnHold(callUuid, held);
}

function generateUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
