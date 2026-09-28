import { BrowserRouter, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import MeetingLoader from '@/components/MeetingLoader';
import { JitsiContextProvider } from '@/context/jitsi-context';
import { useJitsi } from '@/hooks/use-jitsi';
import { conference } from '@/lib/conference';
import DuringMeet from '@/pages/meetings/video-section/during-meet';

export { conference };

type RecorderJoinData = {
  baseUrl: string;
  roomName: string;
  params: Record<string, unknown>;
  decodedLocalStorageContent: {
    displayname?: string;
    email?: string;
    callStatsUserName?: string;
    xmpp_username_override?: string;
    xmpp_password_override?: string;
    [key: string]: string | undefined;
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return !!value && typeof value === 'object' && !Array.isArray(value);
};

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const parseJsonRecursive = (value: string) => {
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed === 'string') {
      return parseJsonRecursive(parsed);
    }
    return parsed;
  } catch {
    return null;
  }
};

const coerceParamValue = (value: string) => {
  const trimmed = String(value || '').trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (lower === 'null') return null;

  const parsed = parseJsonRecursive(trimmed);
  if (parsed !== null) return parsed;

  return trimmed.replace(/^["']|["']$/g, '');
};

const setNestedValue = (target: Record<string, unknown>, path: string, value: unknown) => {
  const keys = String(path || '')
    .split('.')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!keys.length) return;

  let current: Record<string, unknown> = target;
  keys.forEach((key, index) => {
    const isLast = index === keys.length - 1;
    if (isLast) {
      current[key] = value;
      return;
    }

    const next = current[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  });
};

const buildRecorderJoinDataFromUrl = ({
  href,
  pathname,
  hash,
  meetingCodeParam,
  meetCodeQuery,
}: {
  href: string;
  pathname: string;
  hash: string;
  meetingCodeParam?: string;
  meetCodeQuery?: string;
}): RecorderJoinData => {
  const cleanPathCode = String(pathname || '')
    .split('/')
    .filter(Boolean)
    .pop()
    ?.trim() || '';
  const roomName = String(meetingCodeParam || meetCodeQuery || cleanPathCode || '').trim();

  let baseUrl = '';
  try {
    const parsedUrl = new URL(href);
    baseUrl = roomName
      ? `${parsedUrl.origin}/${roomName}`
      : `${parsedUrl.origin}${parsedUrl.pathname}`;
  } catch {
    baseUrl = roomName || '';
  }

  const cleanHash = String(hash || '').replace(/^#/, '').trim();
  const rawParams: Record<string, string> = {};
  const params: Record<string, unknown> = {};
  if (cleanHash) {
    const hashParams = new URLSearchParams(cleanHash);
    hashParams.forEach((value, key) => {
      const decodedValue = safeDecode(value).trim();
      rawParams[key] = decodedValue;
      setNestedValue(params, key, coerceParamValue(decodedValue));
    });
  }

  const encodedLocalStorageContent = rawParams['appData.localStorageContent'] || '';
  const decodedLocalStorageContent: RecorderJoinData['decodedLocalStorageContent'] = {};
  if (encodedLocalStorageContent) {
    // Jibri URL can send this as encoded JSON string, sometimes quoted/escaped multiple times.
    const decoded = safeDecode(encodedLocalStorageContent).trim();
    let parsed = parseJsonRecursive(decoded);
    if (!parsed) {
      parsed = parseJsonRecursive(decoded.replace(/^["']|["']$/g, ''));
    }
    if (!parsed) {
      parsed = parseJsonRecursive(decoded.replace(/\\"/g, '"'));
    }

    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed as Record<string, unknown>).forEach(([key, value]) => {
        decodedLocalStorageContent[key] = String(value ?? '').trim();
      });
    }
  }

  return {
    baseUrl,
    roomName,
    params,
    decodedLocalStorageContent,
  };
};

const DirectJoinMeeting = () => {
  const location = useLocation();
  const { meetingCode: meetingCodeParam } = useParams();
  const [searchParams] = useSearchParams();
  const joinedCodeRef = useRef('');
  const leaveMeetingRef = useRef<(() => Promise<void>) | null>(null);
  const [meetingStartUtc] = useState(() => new Date().toISOString());

  const {
    isJitsiLoaded,
    isConnecting,
    isConnectionReady,
    isRoomJoined,
    connectionError,
    meetingEndedReason,
    setRoomCode,
    joinMeeting,
    leaveMeeting,
  } = useJitsi();

  const recorderJoinData = useMemo(() => {
    return buildRecorderJoinDataFromUrl({
      href: window.location.href,
      pathname: location.pathname,
      hash: location.hash,
      meetingCodeParam,
      meetCodeQuery: searchParams.get('meetCode') || '',
    });
  }, [location.hash, location.pathname, meetingCodeParam, searchParams]);

  const roomCode = useMemo(() => {
    return recorderJoinData.roomName;
  }, [recorderJoinData.roomName]);

  const configOverrides = useMemo(() => {
    return isRecord(recorderJoinData.params.config) ? recorderJoinData.params.config : {};
  }, [recorderJoinData.params.config]);

  const interfaceConfigOverrides = useMemo(() => {
    return isRecord(recorderJoinData.params.interfaceConfig) ? recorderJoinData.params.interfaceConfig : {};
  }, [recorderJoinData.params.interfaceConfig]);

  const localStorageContent = useMemo(() => {
    const appData = isRecord(recorderJoinData.params.appData) ? recorderJoinData.params.appData : null;
    const payload = appData ? appData.localStorageContent : null;
    if (isRecord(payload)) return payload;

    const fallback: Record<string, unknown> = {};
    Object.entries(recorderJoinData.decodedLocalStorageContent).forEach(([key, value]) => {
      fallback[key] = String(value ?? '').trim();
    });
    return fallback;
  }, [recorderJoinData.decodedLocalStorageContent, recorderJoinData.params.appData]);

  const useHostPageLocalStorage = useMemo(() => {
    return configOverrides.useHostPageLocalStorage === true;
  }, [configOverrides]);

  const displayName = useMemo(() => {
    return (searchParams.get('name') || 'Recorder').trim();
  }, [searchParams]);

  const xmppId = useMemo(() => {
    const queryValue = (searchParams.get('xmpp_username_override') || '').trim();
    if (queryValue) return queryValue;
    return String(recorderJoinData.decodedLocalStorageContent.xmpp_username_override || '').trim();
  }, [recorderJoinData.decodedLocalStorageContent.xmpp_username_override, searchParams]);

  const xmppPassword = useMemo(() => {
    const queryValue = (searchParams.get('xmpp_password_override') || '').trim();
    if (queryValue) return queryValue;
    return String(recorderJoinData.decodedLocalStorageContent.xmpp_password_override || '').trim();
  }, [recorderJoinData.decodedLocalStorageContent.xmpp_password_override, searchParams]);

  const hasXmppCredentials = useMemo(() => {
    return !!xmppId && !!xmppPassword;
  }, [xmppId, xmppPassword]);

  useEffect(() => {
    if (!roomCode) return;
    setRoomCode(roomCode);
  }, [roomCode, setRoomCode]);

  useEffect(() => {
    if (!roomCode || !isJitsiLoaded) return;
    if (!hasXmppCredentials) return;

    const alreadyTriedThisRoom = joinedCodeRef.current === roomCode;
    if (alreadyTriedThisRoom && (isConnecting || isConnectionReady || isRoomJoined)) {
      return;
    }

    joinedCodeRef.current = roomCode;
    void joinMeeting({
      meetingCode: roomCode,
      displayName,
      xmppId,
      xmppPassword,
      configOverrides,
      interfaceConfigOverrides,
      useHostPageLocalStorage,
      localStorageContent,
    });
  }, [
    configOverrides,
    displayName,
    interfaceConfigOverrides,
    isConnecting,
    isConnectionReady,
    isJitsiLoaded,
    isRoomJoined,
    joinMeeting,
    localStorageContent,
    roomCode,
    useHostPageLocalStorage,
    hasXmppCredentials,
    xmppId,
    xmppPassword,
  ]);

  useEffect(() => {
    leaveMeetingRef.current = () => leaveMeeting();
  }, [leaveMeeting]);

  useEffect(() => {
    return () => {
      void leaveMeetingRef.current?.();
    };
  }, []);
  window.APP = {
    conference,
  };
  if (!roomCode) {
    return (
      <section className="min-h-screen w-full flex flex-col items-center justify-center gap-2 bg-black text-white text-center px-4">
        <p>No meeting code found in URL.</p>
        <p>Use /&lt;meetingCode&gt;.</p>
      </section>
    );
  }

  if (!hasXmppCredentials) {
    return (
      <section className="min-h-screen w-full flex flex-col items-center justify-center gap-2 bg-black text-white text-center px-4">
        <p>Recorder credentials not found in URL.</p>
        <p>Provide xmpp_username_override and xmpp_password_override.</p>
      </section>
    );
  }

  if (meetingEndedReason) {
    return (
      <section className="min-h-screen w-full flex items-center justify-center bg-black text-white text-center px-4">
        <p>{meetingEndedReason}</p>
      </section>
    );
  }

  if (connectionError) {
    return (
      <section className="min-h-screen w-full flex items-center justify-center bg-black text-white text-center px-4">
        <p>Unable to join: {connectionError}</p>
      </section>
    );
  }

  if (!isJitsiLoaded || !isConnectionReady || !isRoomJoined) {
    const label = !isJitsiLoaded
      ? 'Loading Jitsi library...'
      : isConnecting
        ? 'Connecting to Jitsi server...'
        : 'Joining meeting...';

    return <MeetingLoader label={label} />;
  }

  return <DuringMeet meetingData={{ startUtc: meetingStartUtc }} />;
};

const App = () => {
  return (
    <JitsiContextProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/:meetingCode" element={<DirectJoinMeeting />} />
        </Routes>
      </BrowserRouter>
    </JitsiContextProvider>
  );
};

export default App;
