import JsSIP from 'jssip';
import InCallManager from 'react-native-incall-manager';
import {mediaDevices} from 'react-native-webrtc';
import {SIP_DEVICE_SUFFIX} from '@/config/env';
import type {SipCredentials} from '@/api/auth';
import * as CallKeep from './CallKeepService';

/* ---------------------------------------------------------------------------
   Signalling.

   This deliberately mirrors the web console's JsSIP setup (see
   src/context/dialpad-context.tsx in the web repository) so that one platform
   behaviour is not implemented twice in two different ways. The differences
   from the browser are all consequences of being a handset:

     - a different registration suffix, so the two clients ring together
       instead of stealing each other's calls
     - a much longer registration lifetime, because a phone that re-registers
       every 60 seconds flattens its battery
     - the operating system's call screen is driven alongside every state
       change, which the browser has no equivalent of
   --------------------------------------------------------------------------- */

export type SipStatus = 'stopped' | 'connecting' | 'registered' | 'failed';

export interface ActiveCall {
  id: string;
  callUuid: string;
  remoteNumber: string;
  remoteName: string;
  direction: 'in' | 'out';
  state: 'ringing' | 'connecting' | 'active' | 'held' | 'ended';
  startedAt: number | null;
  muted: boolean;
}

interface Listeners {
  onStatus?: (status: SipStatus, detail?: string) => void;
  onCall?: (call: ActiveCall | null) => void;
}

let ua: JsSIP.UA | null = null;
let session: any = null;
let listeners: Listeners = {};
let current: ActiveCall | null = null;
let credentialKey = '';

const emitCall = () => listeners.onCall?.(current ? {...current} : null);
const emitStatus = (s: SipStatus, detail?: string) => listeners.onStatus?.(s, detail);

export function setListeners(l: Listeners): void {
  listeners = l;
}

export function connect(creds: SipCredentials, displayName: string): void {
  const key = `${creds.wss_url}|${creds.domain}|${creds.extension}`;
  if (ua && credentialKey === key) {
    if (!ua.isConnected()) {
      ua.start();
    }
    return;
  }
  if (ua) {
    disconnect();
  }

  try {
    JsSIP.debug.disable();
    const socket = new JsSIP.WebSocketInterface(creds.wss_url);

    ua = new JsSIP.UA({
      sockets: [socket],
      /* `_mobile`, never `_web`. Two clients sharing one SIP identity means
         whichever registered last silently receives every call and the other
         goes dead with no error shown anywhere. Separate identities ring
         together, which is also what makes moving a live call between devices
         work without building anything for it. */
      uri: `sip:${creds.extension}${SIP_DEVICE_SUFFIX}@${creds.domain}`,
      password: creds.password,
      registrar_server: `sip:${creds.domain}`,
      session_timers: false,
      /* The browser uses 60 seconds so a closed tab stops being an inbound
         target quickly. A handset cannot afford that — re-registering every
         minute keeps the radio awake and visibly drains the battery. Ten
         minutes, with the push path as the real safety net for a sleeping
         phone. */
      register_expires: 600,
      display_name: displayName,
    });

    ua.on('connecting', () => emitStatus('connecting'));
    ua.on('connected', () => emitStatus('connecting'));
    ua.on('registered', () => emitStatus('registered'));
    ua.on('unregistered', () => emitStatus('stopped'));
    ua.on('registrationFailed', (e: any) =>
      emitStatus('failed', e?.cause || 'Registration refused'),
    );
    ua.on('disconnected', (e: any) => emitStatus('failed', e?.cause || 'Connection lost'));
    ua.on('newRTCSession', handleNewSession);

    credentialKey = key;
    ua.start();
  } catch (error: any) {
    emitStatus('failed', error?.message || 'Could not start the phone');
  }
}

export function disconnect(): void {
  try {
    session?.terminate?.();
  } catch {
    /* Already gone. */
  }
  try {
    ua?.stop();
  } catch {
    /* Already stopped. */
  }
  ua = null;
  session = null;
  current = null;
  credentialKey = '';
  InCallManager.stop();
  emitCall();
  emitStatus('stopped');
}

export const isRegistered = (): boolean => Boolean(ua?.isRegistered());

function handleNewSession(event: any): void {
  const incoming = event.session;

  /* One call at a time in this version. A second arriving call is refused with
     "busy here" rather than silently dropped, so the caller hears something
     truthful. */
  if (session && session.status !== 8 /* TERMINATED */) {
    if (incoming.direction === 'incoming') {
      incoming.terminate({status_code: 486, reason_phrase: 'Busy Here'});
    }
    return;
  }

  session = incoming;
  const remoteNumber = String(incoming.remote_identity?.uri?.user ?? '').trim();
  const remoteName = String(incoming.remote_identity?.display_name ?? '').trim() || remoteNumber;

  if (incoming.direction === 'incoming') {
    /* The operating system is very likely already ringing for this call — the
       push arrived seconds before the INVITE. Reuse that call rather than
       reporting a second one, or the person sees the phone ring twice. */
    const matched = CallKeep.matchPendingCall(remoteNumber);
    const callUuid = matched ?? CallKeep.reportIncomingCall({callerId: remoteNumber, callerName: remoteName});

    current = {
      id: incoming.id,
      callUuid,
      remoteNumber,
      remoteName,
      direction: 'in',
      state: 'ringing',
      startedAt: null,
      muted: false,
    };
  } else {
    current = {
      id: incoming.id,
      callUuid: current?.callUuid ?? incoming.id,
      remoteNumber,
      remoteName,
      direction: 'out',
      state: 'connecting',
      startedAt: null,
      muted: false,
    };
  }

  attachSessionEvents(incoming);
  emitCall();
}

function attachSessionEvents(s: any): void {
  s.on('progress', () => {
    if (current?.direction === 'out') {
      CallKeep.reportOutgoingRinging(current.callUuid);
    }
  });

  s.on('accepted', () => {
    if (!current) {
      return;
    }
    current.state = 'active';
    current.startedAt = Date.now();
    CallKeep.reportConnected(current.callUuid);
    /* CallKit and ConnectionService own the audio session. InCallManager only
       has to pick the route — earpiece for a voice call, not the loudspeaker,
       which is what it defaults to and which startles people. */
    InCallManager.start({media: 'audio', auto: false});
    InCallManager.setForceSpeakerphoneOn(false);
    emitCall();
  });

  s.on('confirmed', () => {
    if (current && current.state !== 'active') {
      current.state = 'active';
      current.startedAt = current.startedAt ?? Date.now();
      emitCall();
    }
  });

  s.on('hold', () => {
    if (current) {
      current.state = 'held';
      emitCall();
    }
  });
  s.on('unhold', () => {
    if (current) {
      current.state = 'active';
      emitCall();
    }
  });

  s.on('failed', (e: any) => finishCall(e?.cause));
  s.on('ended', () => finishCall());
}

function finishCall(cause?: string): void {
  if (current) {
    /* Tell the operating system, or the native call screen sits there showing a
       call that ended — the single most common complaint about softphones that
       get this wrong. */
    if (current.state === 'ringing' && cause) {
      CallKeep.reportCallFailed(current.callUuid);
    } else {
      CallKeep.endCall(current.callUuid);
    }
    current.state = 'ended';
    emitCall();
  }
  session = null;
  current = null;
  InCallManager.stop();
  emitCall();
}

async function audioConstraints() {
  return mediaDevices.getUserMedia({audio: true, video: false});
}

export async function answer(): Promise<void> {
  if (!session) {
    return;
  }
  const stream = await audioConstraints();
  session.answer({
    mediaStream: stream,
    pcConfig: {iceServers: []},
  });
}

export function hangup(): void {
  try {
    session?.terminate();
  } catch {
    finishCall();
  }
}

export async function call(target: string, displayNumber?: string): Promise<void> {
  if (!ua?.isRegistered()) {
    throw new Error('Not connected to the phone system yet.');
  }
  const number = target.replace(/\s+/g, '');
  const callUuid = `out-${Date.now()}`;
  CallKeep.startOutgoingCall(callUuid, displayNumber ?? number);

  current = {
    id: callUuid,
    callUuid,
    remoteNumber: number,
    remoteName: displayNumber ?? number,
    direction: 'out',
    state: 'connecting',
    startedAt: null,
    muted: false,
  };
  emitCall();

  const stream = await audioConstraints();
  ua.call(`sip:${number}@${currentDomain()}`, {
    mediaStream: stream,
    pcConfig: {iceServers: []},
    mediaConstraints: {audio: true, video: false},
  });
}

function currentDomain(): string {
  return credentialKey.split('|')[1] ?? '';
}

export function setMute(muted: boolean): void {
  if (!session || !current) {
    return;
  }
  if (muted) {
    session.mute({audio: true});
  } else {
    session.unmute({audio: true});
  }
  current.muted = muted;
  CallKeep.setMuted(current.callUuid, muted);
  emitCall();
}

export function setHold(held: boolean): void {
  if (!session || !current) {
    return;
  }
  if (held) {
    session.hold();
  } else {
    session.unhold();
  }
  CallKeep.setOnHold(current.callUuid, held);
}

export function setSpeaker(on: boolean): void {
  InCallManager.setForceSpeakerphoneOn(on);
}

export function sendDtmf(digit: string): void {
  session?.sendDTMF(digit);
}

/* A blind transfer: hand the call to another extension and step out of it.
   Attended transfer needs a second call leg and is deliberately left for a
   later version rather than shipped half-working. */
export function transfer(target: string): void {
  if (!session) {
    return;
  }
  session.refer(`sip:${target}@${currentDomain()}`);
}

export const getActiveCall = (): ActiveCall | null => (current ? {...current} : null);
