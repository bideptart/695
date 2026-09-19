import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {AppState as RNAppState} from 'react-native';
import {
  DeviceRegistration,
  SessionUser,
  login as apiLogin,
  logout as apiLogout,
  readSipCredentials,
  restoreSession,
  verifyOtp as apiVerifyOtp,
} from '@/api/auth';
import {setUnauthorizedHandler} from '@/api/client';
import {canBeWokenForCalls, collectPushTokens} from '@/telephony/PushService';
import * as CallKeep from '@/telephony/CallKeepService';
import * as Sip from '@/telephony/SipService';
import type {ActiveCall, SipStatus} from '@/telephony/SipService';

interface AppStateValue {
  ready: boolean;
  user: SessionUser | null;
  signedIn: boolean;
  sipStatus: SipStatus;
  sipDetail: string;
  call: ActiveCall | null;
  canBeWoken: boolean;
  signIn: (email: string, password: string) => Promise<{requiresOtp: boolean}>;
  submitOtp: (email: string, otp: string) => Promise<void>;
  signOut: () => Promise<void>;
  placeCall: (number: string, name?: string) => Promise<void>;
  answerCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleHold: () => void;
  setSpeaker: (on: boolean) => void;
  sendDtmf: (digit: string) => void;
  transferCall: (target: string) => void;
}

const Ctx = createContext<AppStateValue | null>(null);

export const useApp = (): AppStateValue => {
  const value = useContext(Ctx);
  if (!value) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return value;
};

export function AppProvider({children}: {children: React.ReactNode}) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [sipStatus, setSipStatus] = useState<SipStatus>('stopped');
  const [sipDetail, setSipDetail] = useState('');
  const [call, setCall] = useState<ActiveCall | null>(null);
  const heldRef = useRef(false);
  const pushTokens = useRef<DeviceRegistration>({});

  const displayName = useMemo(() => {
    const first = String(user?.first_name ?? '').trim();
    const last = String(user?.last_name ?? '').trim();
    return [first, last].filter(Boolean).join(' ') || String(user?.extension ?? '');
  }, [user]);

  /* --- wiring the operating system's call screen to SIP ------------------ */
  useEffect(() => {
    Sip.setListeners({
      onStatus: (status, detail) => {
        setSipStatus(status);
        setSipDetail(detail ?? '');
      },
      onCall: next => setCall(next),
    });

    CallKeep.setupCallKeep({
      /* These fire when the person uses the phone's own call screen — the
         green button on the lock screen, or the mute control in the system
         call UI. They must drive SIP, or the native screen and the actual call
         drift apart and the person is left looking at a lie. */
      onAnswer: () => {
        Sip.answer().catch(() => Sip.hangup());
      },
      onEnd: () => Sip.hangup(),
      onMute: (_uuid, muted) => Sip.setMute(muted),
      onHold: (_uuid, held) => Sip.setHold(held),
      onDtmf: (_uuid, digits) => Sip.sendDtmf(digits),
    }).catch(() => {
      /* Setup fails when the person refuses the phone-account permission on
         Android. Calling still works while the app is open; the Me screen
         says so rather than pretending otherwise. */
    });
  }, []);

  /* --- restore a previous session --------------------------------------- */
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      Sip.disconnect();
    });

    (async () => {
      const restored = await restoreSession();
      if (restored) {
        setUser(restored.user);
      }
      /* Collect push tokens early even when already signed in: the operating
         system rotates them, and a rotated token that never reaches the
         platform means a phone that quietly stops ringing. */
      pushTokens.current = await collectPushTokens();
      setReady(true);
    })();
  }, []);

  /* --- keep the SIP registration matched to the session ------------------ */
  useEffect(() => {
    const creds = readSipCredentials(user);
    if (!creds) {
      Sip.disconnect();
      return;
    }
    Sip.connect(creds, displayName);
  }, [user, displayName]);

  /* --- re-register when the app comes back to the foreground ------------- */
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', state => {
      if (state !== 'active') {
        return;
      }
      const creds = readSipCredentials(user);
      /* Coming back from the background after the operating system has torn
         the socket down. Without this the app looks signed in and silently
         cannot receive anything. */
      if (creds && !Sip.isRegistered()) {
        Sip.connect(creds, displayName);
      }
    });
    return () => sub.remove();
  }, [user, displayName]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!pushTokens.current.device_token && !pushTokens.current.device_token_voip) {
      pushTokens.current = await collectPushTokens();
    }
    const result = await apiLogin(email, password, pushTokens.current);
    if (!result.requiresOtp) {
      setUser(result.user);
    }
    return {requiresOtp: result.requiresOtp};
  }, []);

  const submitOtp = useCallback(async (email: string, otp: string) => {
    const result = await apiVerifyOtp(email, otp, pushTokens.current);
    setUser(result.user);
  }, []);

  const signOut = useCallback(async () => {
    Sip.disconnect();
    CallKeep.endAllCalls();
    await apiLogout();
    setUser(null);
  }, []);

  const placeCall = useCallback(async (number: string, name?: string) => {
    await Sip.call(number, name);
  }, []);

  const answerCall = useCallback(() => {
    Sip.answer().catch(() => Sip.hangup());
  }, []);

  const endCall = useCallback(() => Sip.hangup(), []);

  const toggleMute = useCallback(() => {
    const active = Sip.getActiveCall();
    if (active) {
      Sip.setMute(!active.muted);
    }
  }, []);

  const toggleHold = useCallback(() => {
    /* A ref, not state: nothing in this provider renders from it, and holding
       it as state caused a re-render of every consumer on each hold toggle. */
    heldRef.current = !heldRef.current;
    Sip.setHold(heldRef.current);
  }, []);

  const value = useMemo<AppStateValue>(
    () => ({
      ready,
      user,
      signedIn: Boolean(user),
      sipStatus,
      sipDetail,
      call,
      canBeWoken: canBeWokenForCalls(),
      signIn,
      submitOtp,
      signOut,
      placeCall,
      answerCall,
      endCall,
      toggleMute,
      toggleHold,
      setSpeaker: Sip.setSpeaker,
      sendDtmf: Sip.sendDtmf,
      transferCall: Sip.transfer,
    }),
    [
      ready,
      user,
      sipStatus,
      sipDetail,
      call,
      signIn,
      submitOtp,
      signOut,
      placeCall,
      answerCall,
      endCall,
      toggleMute,
      toggleHold,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
