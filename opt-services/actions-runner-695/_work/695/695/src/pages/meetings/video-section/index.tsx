import Loader from '@/components/custom/loader';
import { useJitsi } from '@/hooks/use-jitsi';
import { useMeetingSessionId } from '@/hooks/use-meeting-session-id';
import { useUser } from '@/hooks/use-user';
import { leaveMeeting, validateMeet } from '@/services/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PreMeetLayout from './pre-meet';
import DuringMeet from './during-meet';
import PostMeetLayout from './post-meet';
import MeetingEndedCountdown, { HOST_ENDED_REASONS } from './post-meet/meeting-ended-countdown';
import MeetError from './meet-error-modal';
import { AxiosError } from 'axios';
import {
  GUEST_MEETING_TOKEN_KEY,
  GUEST_MEETING_TOKEN_UPDATED_EVENT,
  handleAlert,
  parseResponse,
  SESSION_NAME,
  removeEnvPrefix,
} from '@/lib/utils';
import GuestScreen from './guest-screen';
import MeetingAppShell from './meeting-app-shell';
import { AUTOJOIN_PARAM } from '@/lib/meeting-join-prefs';
import '@/styles/video-redesign.css';
import './room.css';
import MeetingShell from './meeting-shell';
import { useSocketEvents } from '@/hooks/use-socket-events';

const initialState = {
  meetName: '',
  hostName: '',
  isGuestAuthorized: false,
  isGuest: false,
  isPortalUser: false,
  isPasswordRequired: false,
  isPasswordAuth: false,
  meetUniqueKey: '',
  meetDuration: 0,
  isMeetDuration: true,
  isAvCall: false,
  meetingInvities: [],
  endUtc: null,
};

const VideoSection = () => {
  const {
    isJitsiLoaded,
    setRoomCode,
    roomCode,
    createConnection,
    isJitsiConnection,
    setWaitingScreen,
    isMeetingEnded,
    isRoomJoined,
    getAVPermissions,
    setIsHost,
    setUserName,
    setIsMember,
    setLobbyScreen,
    endMeetingForSelf,
    endMeetingForAll,
    userEmail,
    isHost,
  } = useJitsi();
  const { socketEventsManager, handleTerminateCall, handleMeetDecline } = useSocketEvents();
  const { user, handleSetUser } = useUser();
  const sessionId = useMeetingSessionId();
  const [searchParams] = useSearchParams();
  const [meetState, setMeetState] = useState(initialState);
  const [apiMeetingData, setApiMeetingData] = useState(initialState);
  const [readyForMeet, setReadyForMeet] = useState(false);
  const [viewType, setViewType] = useState('grid');
  const [modalState, setModalState] = useState(false);
  const [connectStalled, setConnectStalled] = useState(false);
  const [startUtcTime, setStartUtcTime] = useState({
    time: '',
    timeZone: '',
    code: '',
    message: '',
  });
  const latestGuestStateRef = useRef({ isGuest: false, hasUuid: false });
  /* Whether this tab was in the call, so the "host ended it" countdown is
     shown only to people who were actually in the meeting. */
  const wasInRoomRef = useRef(false);
  const [endedCountdownDone, setEndedCountdownDone] = useState(false);
  const finishEndedCountdown = useCallback(() => setEndedCountdownDone(true), []);
  const navigate = useNavigate();
  const postMeetingRedirectPath = user?.isGuest && !user?.uuid ? '/' : '/dashboard';

  useEffect(() => {
    if (isRoomJoined) wasInRoomRef.current = true;
  }, [isRoomJoined]);

  useEffect(() => {
    latestGuestStateRef.current = {
      isGuest: Boolean(user?.isGuest),
      hasUuid: Boolean(user?.uuid),
    };
  }, [user?.isGuest, user?.uuid]);

  const clearGuestMeetingSession = useCallback(() => {
    sessionStorage.removeItem(GUEST_MEETING_TOKEN_KEY);
    window.dispatchEvent(new Event(GUEST_MEETING_TOKEN_UPDATED_EVENT));
    if (user?.isGuest && !user?.uuid) {
      handleSetUser({
        isGuest: false,
        guest_meeting_token: undefined,
        guest_info: undefined,
      });
    }
  }, [handleSetUser, user?.isGuest, user?.uuid]);
  const {
    data: meetingData,
    isError,
    error: meetError,
    isFetched,
  } = useQuery({
    queryKey: [
      'validateMeet',
      {
        meetingId: roomCode,
        token: user?.token ? user?.token : undefined,
        sessionId,
        confirm: false,
      },
    ],
    queryFn: ({ queryKey }) => validateMeet(queryKey[1]),
    select: (data) => data?.data?.data?.result,
    enabled: Boolean(roomCode),
  });

  const { mutate: leaveMeetingMutate } = useMutation({
    mutationKey: ['leaveMeeting'],
    mutationFn: leaveMeeting,
    onSuccess: () => {
      handleEndMeeting();
    },
  });

  // Leave meeting when user closes tab, closes browser, or refreshes
  useEffect(() => {
    if (!roomCode) return;

    const leavePayload = {
      meetingId: roomCode,
      sessionId,
      type: isHost ? 'host' : user?.uuid ? 'user' : 'guest',
    };

    const handleConfirmedUnload = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      leaveMeetingMutate(leavePayload);
    };

    window.addEventListener('pagehide', handleConfirmedUnload);

    return () => {
      window.removeEventListener('pagehide', handleConfirmedUnload);
    };
  }, [isRoomJoined, roomCode, sessionId, isHost, user?.uuid, leaveMeetingMutate]);

  const handleEndMeeting = () => {
    clearGuestMeetingSession();
    if (user?.uuid) handleSocketEvent();
    endMeetingForSelf(false);
    if (isHost) navigate(postMeetingRedirectPath);
  };

  const handleSocketEvent = () => {
    socketEventsManager?.emit(
      'user-presence-update',
      {
        doc: {
          userId: user?.user_info?.extension,
          domain: user?.sip_credentials?.domain,
          uuid: user?.uuid,
          status: 'online',
          onCall: false,
          timeObj: {
            holiday_start_date: null,
            holiday_end_date: null,
          },
        },
      },
      (response: any) => {
        console.log('User-presence-update:', response);
      },
    );
  };

  useEffect(() => {
    if (!meetingData?._id && meetingData?.sessionId && meetingData?.sessionId !== sessionId) {
      handleAlert({ text: 'Session is already opened in another tab', type: 'error' });
      endMeetingForSelf(false);
      navigate(postMeetingRedirectPath);
    }
  }, [meetingData, sessionId, endMeetingForSelf, navigate, postMeetingRedirectPath]);

  useEffect(() => {
    if (isError) {
      const axiosError = meetError as AxiosError<any>;
      const res = axiosError?.response?.data?.error?.message;

      const errorResponse = parseResponse(res);
      const isGuest = errorResponse?.password === true;

      setMeetState((prev) => ({
        ...prev,
        isGuest: isGuest,
        isPasswordRequired: errorResponse?.password ? true : false,
      }));
      if (!isGuest) {
        const rawMessage =
          (typeof errorResponse === 'string' && errorResponse) ||
          errorResponse?.message ||
          (typeof res === 'string' && res) ||
          '';
        setModalState(true);
        setStartUtcTime({
          time: errorResponse?.data?.start_local_time,
          timeZone: errorResponse?.data?.timezone,
          code: errorResponse?.code || '',
          message: String(rawMessage || ''),
        });
      }
    }
  }, [isError]);

  useEffect(() => {
    getAVPermissions()
      .then((res: any) => {
        if (!res) {
          // Prompt for permission; the pre-meet screen surfaces a denial.
          navigator.mediaDevices
            .getUserMedia({ video: true, audio: true })
            .then((response) => {
              response?.getTracks()?.forEach((track) => {
                track.stop();
              });
            })
            .catch((err) => {
              console.log('Camera/mic permission not granted', err);
            });
        }
      })
      .catch((err) => {
        console.log('Unable to read camera/mic permission state', err);
      });
  }, []);

  useEffect(() => {
    if (searchParams && searchParams.get('meetCode')) {
      setRoomCode((searchParams.get('meetCode') || '') as string);
    }
  }, []);

  // The connection screen used to spin forever on a failed connect
  // (CONNECTION_FAILED only logs to the console). After 20s of not being
  // connected, offer a retry instead of an endless loader.
  useEffect(() => {
    const stillConnecting =
      !isMeetingEnded?.value && (!isJitsiLoaded || !isJitsiConnection || !isFetched);
    if (!stillConnecting) {
      setConnectStalled(false);
      return;
    }
    const timer = window.setTimeout(() => setConnectStalled(true), 20000);
    return () => window.clearTimeout(timer);
  }, [isJitsiLoaded, isJitsiConnection, isFetched, isMeetingEnded?.value]);

  useEffect(() => {
    if (roomCode && isJitsiLoaded) {
      createConnection();
    }
  }, [roomCode, isJitsiLoaded]);

  useEffect(() => {
    const currentUserName = user?.uuid
      ? `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim()
      : user?.guest_info?.name || '';

    if (currentUserName) {
      setUserName(currentUserName);
    }
  }, [user?.user_info, user?.guest_info, user?.uuid]);

  useEffect(() => {
    if (meetingData && Object.keys(meetingData)) {
      setApiMeetingData(meetingData);
      const token = localStorage.getItem(SESSION_NAME);
      const {
        hostName = '',
        meetingId,
        isHost,
        duration,
        name,
        isHostJoined,
        allowHost,
        passwordRequired = false,
        meeting_invites = {},
      } = meetingData;
      if (!isHostJoined && allowHost === 'N') {
        setWaitingScreen(true);
      }
      if (allowHost === 'N') {
        setLobbyScreen(true);
      }

      if (isHost) {
        setIsHost(true);
      }
      const members = meeting_invites?.user_detail || [];
      const isMemberInInvites = members?.some((el: any) => el.email === userEmail);

      setIsMember(!!token || isMemberInInvites || false);

      localStorage.setItem('host_name', hostName);
      setMeetState((prev) => ({
        ...prev,
        meetName: name ?? 'Meeting',
        hostName: hostName ?? '',
        isGuest: token ? false : true,
        isPasswordRequired: passwordRequired,
        meetUniqueKey: meetingId,
        meetDuration: duration,
        isPortalUser: Boolean(token),
        isMeetDuration: true,
        isAvCall: false,
        meetingInvities: meeting_invites?.user_detail?.length ? meeting_invites?.user_detail : [],
      }));
      if (token) setReadyForMeet(true);
    }
  }, [meetingData]);

  useEffect(() => {
    if (!apiMeetingData?.endUtc) return;

    const endTime = new Date(apiMeetingData.endUtc).getTime();
    const alertedMinutes = new Set<number>();

    const interval = setInterval(() => {
      const now = Date.now();
      const diffMs = endTime - now;
      const diffMinutes = Math.ceil(diffMs / (1000 * 60));

      // Show alert at last 5,4,3,2,1 mins
      if ([5, 4, 3, 2, 1].includes(diffMinutes) && !alertedMinutes.has(diffMinutes)) {
        if (isMeetingEnded && !isMeetingEnded?.value && isRoomJoined) {
          alertedMinutes.add(diffMinutes);
          handleAlert({
            text: `Meeting will end in ${diffMinutes} minute${diffMinutes > 1 ? 's' : ''}`,
            type: 'warning',
          });
        }
      }

      // Stop timer when meeting ends
      if (diffMs <= 0) {
        clearInterval(interval);
        const meetingActorUuid = user?.uuid || user?.guest_info?.uuid;
        if (isHost) {
          handleTerminateCall({
            chatId: roomCode || removeEnvPrefix(roomCode) || '',
            userID: meetingActorUuid,
          });
          if (user?.uuid) handleSocketEvent();
          endMeetingForAll();
          navigate(postMeetingRedirectPath);
        } else {
          handleMeetDecline({
            chatId: roomCode || removeEnvPrefix(roomCode) || '',
            userID: meetingActorUuid,
          });
          if (user?.uuid) handleSocketEvent();
          endMeetingForSelf(false, 'Meeting has ended');
        }
      }
    }, 1000); // Check every second for exact countdown precision

    return () => clearInterval(interval);
  }, [
    apiMeetingData?.endUtc,
    endMeetingForSelf,
    isMeetingEnded,
    isRoomJoined,
    navigate,
    postMeetingRedirectPath,
    isHost,
    user,
    roomCode,
    handleTerminateCall,
    handleMeetDecline,
  ]);

  useEffect(() => {
    return () => {
      sessionStorage.removeItem(GUEST_MEETING_TOKEN_KEY);
      window.dispatchEvent(new Event(GUEST_MEETING_TOKEN_UPDATED_EVENT));
      if (latestGuestStateRef.current.isGuest && !latestGuestStateRef.current.hasUuid) {
        handleSetUser({
          isGuest: false,
          guest_meeting_token: undefined,
          guest_info: undefined,
        });
      }
    };
  }, [handleSetUser]);

  // Ending a meeting intentionally disconnects Jitsi before rendering the
  // post-meeting state. Do not send participants back to the connection loader
  // after the host ends the meeting for everyone.
  /* Chrome for a signed-in person on every screen except the call itself. A
     guest has no account behind those menus, so they keep the clean join
     screen; the live call stays full-bleed because it sizes against the whole
     viewport.

     Declared above the connecting early return on purpose: that branch renders
     its own MeetingShell, so leaving it outside the wrapper meant the loading
     screen - the one you look at longest - was the only screen still showing
     the old standalone header.

     `Boolean(user?.uuid)` is the same test MeetingShell uses for a portal user.
     Not `!user.isGuest`: that flag is still true for a signed-in person part
     way through this flow. */
  const isPortalUser = Boolean(user?.uuid);
  /* A tab opened from the Meetings page popup (?autojoin=1) is the meeting
     itself: no app header or rail while it connects and joins, so it does not
     flash the 695 portal first. */
  const isAutoJoinTab = searchParams.get(AUTOJOIN_PARAM) === '1';
  const showAppChrome = isPortalUser && !isRoomJoined && !isAutoJoinTab;
  const Shell = showAppChrome ? MeetingAppShell : Fragment;

  const isConnecting =
    !isMeetingEnded?.value && (!isJitsiLoaded || !isJitsiConnection || !isFetched);
  if (isConnecting && isAutoJoinTab && !connectStalled) {
    return (
      <div className="vmx-room vmx-lobby-page">
        <div className="lobby-card lobby-autojoin" role="status" aria-live="polite">
          <span className="lobby-autojoin-spinner" aria-hidden="true" />
          <h1 className="lobby-title">Joining {meetState?.meetName || 'your meeting'}…</h1>
          <p className="lobby-sub">Connecting to the meeting server.</p>
        </div>
      </div>
    );
  }
  if (isConnecting) {
    return (
      <Shell>
        <MeetingShell
          status="Connecting"
          meetingName={meetState?.meetName}
          hostName={meetState?.hostName}
          meetingCode={meetState?.meetUniqueKey || searchParams.get('meetCode') || ''}
          width="narrow"
        >
          <div className="flex w-full flex-col items-center justify-center gap-3 rounded-xl border border-gray-200 bg-white p-7 text-center shadow-sm">
            {connectStalled ? (
              <>
                <h5 className="font-semibold text-gray-800">Still trying to connect</h5>
                <p className="text-sm text-gray-600">
                  We haven&apos;t been able to reach the meeting. Check your internet connection,
                  then try again.
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded-lg border border-primary bg-white px-4 py-2 text-sm font-medium text-primary hover:bg-primary hover:text-white"
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(postMeetingRedirectPath)}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90"
                  >
                    Leave
                  </button>
                </div>
              </>
            ) : (
              <>
                <Loader variant="blue" size="lg" />
                <p className="text-sm text-gray-600">Getting the meeting ready…</p>
              </>
            )}
          </div>
        </MeetingShell>
      </Shell>
    );
  }
  return (
    <Shell>
      {meetState?.isGuest && !meetState?.isGuestAuthorized && !readyForMeet ? (
        <GuestScreen
          meetState={meetState}
          isPasswordRequired={meetState.isPasswordRequired}
          isPasswordAuth={meetState.isPasswordAuth}
          isGuest={meetState.isGuest}
          setMeetState={setMeetState}
          setReadyForMeet={setReadyForMeet}
          setStartUtcTime={setStartUtcTime}
          setMeetingData={setApiMeetingData}
        />
      ) : null}
      {readyForMeet && !isMeetingEnded?.value && (
        <>
          {isMeetingEnded && !isMeetingEnded?.value && !isRoomJoined && (
            <PreMeetLayout meetState={meetState} setMeetState={setMeetState} />
          )}

          {isMeetingEnded && !isMeetingEnded?.value && isRoomJoined && (
            <DuringMeet
              meetState={meetState}
              apiMeetingData={apiMeetingData}
              viewType={viewType}
              setViewType={setViewType}
              meetingData={meetingData}
            />
          )}
        </>
      )}
      {/* The host used to be excluded here, so ending the meeting for everyone
          left them on a blank page; the End dialog now also sends them to
          /video. Participants whose host ended the call first get the
          5-second "Meeting ended" countdown. */}
      {isMeetingEnded?.value &&
        (!meetingData?.isHost &&
        wasInRoomRef.current &&
        !endedCountdownDone &&
        HOST_ENDED_REASONS.includes(String(isMeetingEnded?.reason || '')) ? (
          <MeetingEndedCountdown onDone={finishEndedCountdown} />
        ) : (
          <PostMeetLayout meetState={meetState} />
        ))}
      {modalState && (
        <MeetError
          startUtcTime={startUtcTime}
          modalState={modalState}
          setModalState={setModalState}
        />
      )}
    </Shell>
  );
};

export default VideoSection;
