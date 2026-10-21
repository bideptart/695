import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_DIAL_LENGTH } from './constants';
import type { CallerIdOption } from './types';
import { isDialpadInput } from './utils';
import { cn } from '@/lib/utils';
import { useDialpad } from '@/hooks/use-dialpad';
import { useDialpadCallerIdOptions } from '@/hooks/use-dialpad-caller-id-options';
import {
  useGroupCallerIdOptions,
  isGroupCallerIdOption,
} from '@/hooks/use-group-caller-id-options';
import { isCompanyCallerIdOption } from '@/hooks/use-company-caller-id-options';
import { AppWindow as AppWindowIcon, Minus, Settings, Tablet, X } from 'lucide-react';
import DialpadGuideModal from './components/dialpad-guide-modal';
import DialpadMaxiSidePanel, { type DialpadMaxiTab } from './components/dialpad-maxi-side-panel';
import DialpadCampaignIdleWorkspace from './components/dialpad-campaign-idle-workspace';
import DialpadCampaignSkipPanel from './components/dialpad-campaign-skip-panel';
import DialpadMicroFrame from './components/dialpad-micro-frame';
import DialpadMiniFrame from './components/dialpad-mini-frame';
import DialpadTranscriptManager from './components/dialpad-transcript-manager';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { getDialpadSessionDisplayInfo, getHeaderFirstValue } from './session-display';
import { autoAnswerPlan } from '@/lib/campaign-timers';
import { playZipTone } from '@/lib/zip-tone';
import { pickDialpadScreen } from '@/lib/dialpad-screen';
import { campaignLeadOfSession, isCampaignCallSession } from './campaign-lead-identity';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import { holdsRingingPopup } from '@/lib/inbound-lead-screen';
import { boardRowForCall, campaignLegNotMine } from '@/lib/campaign-lead-owner';
import { useCampaignBoard } from '@/hooks/use-campaign-board';
import { useUser } from '@/hooks/use-user';
import DialpadAudioSettings from './components/dialpad-audio-settings';
import { dialModeOf } from '@/lib/campaign-role';
import { markOfferDeclined } from '@/hooks/use-inbound-offer-log';
import DialpadCampaignCallHead from './components/dialpad-campaign-call-head';
import './campaign-call-screen.css';

type DialpadScreenState = 'idle' | 'ringing' | 'connected' | 'ended';
type DialpadRenderMode = 'route' | 'overlay';
/* A campaign leg whose agent's phone answers by itself answers AT ONCE.
   It used to wait the campaign's "Answer after (seconds)" (2 s by default),
   which on the switch's own measurement of 15 Sep 2026 was 2.0 s of the
   3.80 s median between the agent's phone ringing and it picking up - all of
   it silence for a customer who had already said hello. The stored number is
   now the window, not the delay: autoAnswerPlan (src/lib/campaign-timers.ts). */

type DialpadProps = {
  mode?: DialpadRenderMode;
  overlayMaxiTabOverride?: DialpadMaxiTab | null;
  onOverlayMaxiTabOverrideChange?: (tab: DialpadMaxiTab | null) => void;
};

const parseBooleanFlag = (value: unknown): boolean | null => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }

  const normalizedValue = String(value ?? '')
    .trim()
    .toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalizedValue)) return true;
  if (['false', '0', 'no', 'off'].includes(normalizedValue)) return false;
  return null;
};

const Dialpad = ({
  mode = 'route',
  overlayMaxiTabOverride = null,
  onOverlayMaxiTabOverrideChange,
}: DialpadProps) => {
  const queryClient = useQueryClient();
  const location = useLocation();
  const isPhoneRoute = location.pathname.startsWith('/phone');
  const buttonCursorClass =
    '[&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-not-allowed';
  const {
    modalSize,
    setModalSize,
    isDialpadOpen,
    openDialpad,
    closeDialpad,
    // setCampaignContactCards,
    makeCall,
    campaignContactCards,
    activeCampaign,
    joinedCampaignId,
    sessions,
    activeSessionId,
    setActiveSessionId,
    answerCall,
    holdCall,
    unholdCall,
    muteCall,
    unmuteCall,
    endCall,
    toggleSpeakerCall,
    switchActiveSession,
    clearSession,
    sendDtmf,
    isRegistered,
    uaStatus,
    campaignSkipRequest,
    sipContact,
  } = useDialpad();
  const { user } = useUser();
  /* Own numbers, or the company's spare ones for a person who has none - the
     hook decides, so this list matches what the console shows. */
  const { callerIdOptions, defaultCallerIdOption, updateCallerIdSelection } =
    useDialpadCallerIdOptions();

  /* Numbers belonging to a group this person is in — a queue or department the
     company has allowed them to present as. Empty unless the company has
     switched that on, so this is purely additive: a tenant that has not enabled
     it sees exactly the list it saw before. */
  const { groupCallerIdOptions } = useGroupCallerIdOptions();
  /* The number of the campaign this person has joined, offered alongside their
     own. A campaign member does not need a personal DID to work its leads, and
     without this an agent who has none saw "No number assigned" on a campaign
     that plainly has one, and could not dial at all.
     It has to live in THIS list rather than just being selected: the effect
     below resets any selection that is not one of these options, so a
     synthetic pick made elsewhere was silently thrown away on the next render.
     Only while joined, and only when it is not already one of their own. */
  const joinedCampaignCallerId = useMemo<CallerIdOption | null>(() => {
    if (!String(joinedCampaignId || '').trim()) return null;
    const raw = String((activeCampaign?.callerId || [])[0] || '').trim();
    const digits = raw.replace(/\D/g, '');
    if (!digits) return null;
    const owned = [...callerIdOptions, ...groupCallerIdOptions].some(
      (option) => String((option as any)?.number || '').replace(/\D/g, '') === digits,
    );
    if (owned) return null;
    return {
      id: `campaign-${digits}`,
      label: String(activeCampaign?.name || '').trim() || 'Campaign number',
      country: String((activeCampaign as any)?.country || 'US').toUpperCase(),
      number: raw,
    };
  }, [activeCampaign, joinedCampaignId, callerIdOptions, groupCallerIdOptions]);

  const allCallerIdOptions = useMemo(
    () => [
      ...callerIdOptions,
      ...groupCallerIdOptions,
      ...(joinedCampaignCallerId ? [joinedCampaignCallerId] : []),
    ],
    [callerIdOptions, groupCallerIdOptions, joinedCampaignCallerId],
  );
  const [typedNumber, setTypedNumber] = useState('');
  const [selectedCallerId, setSelectedCallerId] = useState<CallerIdOption>(defaultCallerIdOption);
  const [isCallerIdOpen, setIsCallerIdOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isAudioSettingsOpen, setIsAudioSettingsOpen] = useState(false);
  const [dialpadScreen, setDialpadScreen] = useState<DialpadScreenState>('idle');
  const [localMaxiTabOverride, setLocalMaxiTabOverride] = useState<DialpadMaxiTab | null>(null);
  const [, setActiveMaxiTab] = useState<DialpadMaxiTab>('call-history');
  const [routeModalSizeOverride, setRouteModalSizeOverride] = useState<'mini' | 'maxi' | null>(
    null,
  );
  const frameViewportClass =
    mode === 'overlay'
      ? 'max-h-[calc(100dvh-2rem)] w-full'
      : 'max-h-[calc(100dvh-7rem)] sm:max-h-[calc(100dvh-6.5rem)]';
  const contentViewportClass = mode === 'overlay' ? '' : frameViewportClass;

  const maxiTabOverride =
    mode === 'overlay' ? overlayMaxiTabOverride || null : localMaxiTabOverride;

  const canCall =
    typedNumber.replace(/\D/g, '').length >= 3 &&
    isRegistered &&
    selectedCallerId?.id !== 'no-caller-id';
  const isCampaignInProgress = useMemo(() => {
    const activeCampaignId = String(activeCampaign?._id || '').trim();
    const joinedCampaignValue = String(joinedCampaignId || '').trim();
    return Boolean(activeCampaignId || joinedCampaignValue || campaignContactCards !== null);
  }, [activeCampaign?._id, campaignContactCards, joinedCampaignId]);
  const isManualDialDisabled = dialpadScreen === 'idle' && isCampaignInProgress;
  const activeSessionFromId = activeSessionId ? sessions?.[activeSessionId] : null;
  const allSessions = useMemo(
    () => Object.values(sessions).sort((left, right) => right.startedAt - left.startedAt),
    [sessions],
  );
  const activeSession = activeSessionFromId || allSessions[0] || null;
  const activeSessionStatus = String(activeSession?.status || '').toLowerCase();
  const isActiveSessionConnected = ['accepted', 'confirmed', 'connected'].includes(
    activeSessionStatus,
  );
  const activeSessionDialTarget = String(
    activeSession?.remoteNumber || activeSession?.extension || '',
  ).trim();
  const isActiveSessionExtensionCall =
    isActiveSessionConnected && isExtensionDialTarget(activeSessionDialTarget);
  const isActiveSessionConferenceCall =
    isActiveSessionConnected && Boolean(activeSession?.conferenceData);
  const isActiveSessionMonitoringCall =
    getDialpadSessionDisplayInfo(activeSession).isMonitoringCall;
  /* The campaign call screen stays the campaign call screen when the agent
     consults a colleague (an extension) or merges into a conference: folding
     it into the small dialer mid-transfer took away the customer card, the
     dock and the place the wrap-up opens (12 Oct 2026). Elsewhere, and for a
     monitoring call, the rule is unchanged. */
  const keepsCampaignCallScreen = mode === 'overlay' && isCampaignInProgress;
  const isMaxiRestrictedForActiveSession =
    isActiveSessionMonitoringCall ||
    (!keepsCampaignCallScreen && (isActiveSessionExtensionCall || isActiveSessionConferenceCall));
  const isMiniOnlyForActiveSession = isActiveSessionMonitoringCall;
  const shouldUseMaxiInRouteMode =
    !isMaxiRestrictedForActiveSession &&
    (dialpadScreen === 'connected' || dialpadScreen === 'ringing');
  const routeResolvedModalSize =
    routeModalSizeOverride || (shouldUseMaxiInRouteMode ? 'maxi' : 'mini');
  const baseResolvedModalSize = mode === 'overlay' ? modalSize : routeResolvedModalSize;
  const resolvedModalSize = isMiniOnlyForActiveSession
    ? 'mini'
    : isMaxiRestrictedForActiveSession && baseResolvedModalSize === 'maxi'
      ? 'mini'
      : baseResolvedModalSize;
  const isMaxiMode = resolvedModalSize === 'maxi';
  /* Matches the rule the overlay uses to size itself, so the header and the
     frame cannot disagree about which dialer this is. */
  const isFullPageCampaign = mode === 'overlay' && isMaxiMode && isCampaignInProgress;
  const isHold = Boolean(activeSession?.isOnHold);
  const isMuted = Boolean(activeSession?.isMuted);
  const isSpeakerOn = activeSession?.isSpeakerOn ?? true;
  const hasAnySession = allSessions.length > 0;
  const routeModeSizeSwitcher = (
    <div className="flex w-full items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => setIsAudioSettingsOpen(true)}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#e3eaf8] bg-white px-2.5 text-[11px] font-semibold text-[#36557f] transition hover:bg-[#edf3ff] hover:text-primary"
      >
        <Settings className="h-3.5 w-3.5" /> Audio & network
      </button>
      {hasAnySession && !isMaxiRestrictedForActiveSession && !isMiniOnlyForActiveSession ? (
        <div className="inline-flex items-center gap-1 rounded-xl border border-[#e3eaf8] bg-[linear-gradient(180deg,#fdfefe_0%,#f6f9ff_100%)] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
        <button
          type="button"
          onClick={() => setRouteModalSizeOverride('maxi')}
          aria-label="Switch to maxi view"
          title="Maxi"
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#36557f] transition',
            resolvedModalSize === 'maxi'
              ? 'bg-primary text-white shadow-[0_4px_10px_rgba(33,96,217,0.28)]'
              : 'hover:bg-[#e7efff]',
          )}
        >
          <AppWindowIcon className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setRouteModalSizeOverride('mini')}
          aria-label="Switch to mini view"
          title="Mini"
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#36557f] transition',
            resolvedModalSize === 'mini'
              ? 'bg-primary text-white shadow-[0_4px_10px_rgba(33,96,217,0.28)]'
              : 'hover:bg-[#e7efff]',
          )}
        >
          <Tablet className="h-3.5 w-3.5" />
        </button>
        </div>
      ) : null}
    </div>
  );
  const previousSessionCountRef = useRef(allSessions.length);
  const hasInitializedRouteSessionStatusesRef = useRef(false);
  const previousRouteSessionStatusesRef = useRef<Record<string, string>>({});
  const liveSessions = useMemo(
    () => allSessions.filter((session) => !['ended', 'failed'].includes(session.status)),
    [allSessions],
  );
  const ringingSession = useMemo(() => {
    const ringingStatuses = new Set(['incoming', 'connecting', 'ringing']);

    if (
      activeSession &&
      activeSession.direction === 'incoming' &&
      ringingStatuses.has(activeSession.status)
    ) {
      return activeSession;
    }

    return (
      liveSessions.find(
        (session) => session.direction === 'incoming' && ringingStatuses.has(session.status),
      ) || null
    );
  }, [activeSession, liveSessions]);
  const microDisplaySession = useMemo(
    () => (dialpadScreen === 'ringing' ? ringingSession || activeSession : activeSession),
    [activeSession, dialpadScreen, ringingSession],
  );

  const appendDialValue = useCallback(
    (value: string) => {
      if (!isDialpadInput(value)) return;
      if (dialpadScreen === 'idle' && isManualDialDisabled) return;

      if (dialpadScreen === 'connected' && activeSessionId) {
        sendDtmf(activeSessionId, value);
      }

      setTypedNumber((prev) => {
        if (prev.length >= MAX_DIAL_LENGTH) return prev;
        return `${prev}${value}`;
      });
    },
    [activeSessionId, dialpadScreen, isManualDialDisabled, sendDtmf],
  );

  const removeLastDialValue = useCallback(() => {
    if (isManualDialDisabled && dialpadScreen === 'idle') return;
    setTypedNumber((prev) => prev.slice(0, -1));
  }, [dialpadScreen, isManualDialDisabled]);

  const handleTypedNumberChange = useCallback(
    (value: string) => {
      if (isManualDialDisabled && dialpadScreen === 'idle') return;
      const sanitized = value.replace(/[^0-9*#+]/g, '').slice(0, MAX_DIAL_LENGTH);
      setTypedNumber(sanitized);
    },
    [dialpadScreen, isManualDialDisabled],
  );

  const handleSelectCallerId = useCallback(
    (option: CallerIdOption) => {
      setSelectedCallerId(option);
      setIsCallerIdOpen(false);

      /* A shared group number applies to this call only and is deliberately not
         saved. Saving it would make a number belonging to a queue somebody's
         standing outbound identity, and the server is likely to refuse a number
         not assigned to them anyway — which would surface as an error on a
         choice the screen had already applied, leaving the two disagreeing.
         The call itself reads the selection from state, so nothing is lost. */
      if (isGroupCallerIdOption(option) || isCompanyCallerIdOption(option)) return;

      void updateCallerIdSelection(option);
    },
    [updateCallerIdSelection],
  );

  const handleOpenMaxiTab = useCallback(
    (tab: DialpadMaxiTab) => {
      if (isMaxiRestrictedForActiveSession) return;

      if (mode === 'overlay') {
        onOverlayMaxiTabOverrideChange?.(tab);
      } else {
        setLocalMaxiTabOverride(tab);
      }

      if (mode === 'overlay') {
        setModalSize('maxi');
      } else {
        setRouteModalSizeOverride('maxi');
      }
    },
    [isMaxiRestrictedForActiveSession, mode, onOverlayMaxiTabOverrideChange, setModalSize],
  );

  const handleOpenContactInfoTab = useCallback(() => {
    handleOpenMaxiTab('contact-info');
  }, [handleOpenMaxiTab]);

  const handleMaxiTabOverrideApplied = useCallback(() => {
    if (mode === 'overlay') {
      onOverlayMaxiTabOverrideChange?.(null);
      return;
    }

    setLocalMaxiTabOverride(null);
  }, [mode, onOverlayMaxiTabOverrideChange]);

  const handleMaxiTabChange = useCallback((tab: DialpadMaxiTab) => {
    setActiveMaxiTab(tab);
  }, []);

  useEffect(() => {
    setSelectedCallerId((prevSelected) => {
      const isExistingOption = allCallerIdOptions.some((option) => option.id === prevSelected.id);
      if (isExistingOption) return prevSelected;
      return defaultCallerIdOption;
    });
  }, [allCallerIdOptions, defaultCallerIdOption]);

  /* Joined to a campaign: present its number. A customer who was rung from the
     campaign number, or who rang it, then sees the same number when someone on
     the team calls them back from the dialpad. Only applied when that number
     is one this person may present; leaving the campaign puts the usual
     default back (unless they picked something else meanwhile). */
  const campaignNumberRef = useRef<string>('');
  useEffect(() => {
    const digits = (value: any) => String(value || '').replace(/\D/g, '');
    const rawCampaignNumber = String((activeCampaign?.callerId || [])[0] || '').trim();
    const campaignNumber = digits(rawCampaignNumber);
    const joined = Boolean(String(joinedCampaignId || '').trim()) && campaignNumber;
    if (joined) {
      const match = allCallerIdOptions.find((option) => digits((option as any)?.number) === campaignNumber);
      /* The campaign's own entry is in allCallerIdOptions while joined (see
         joinedCampaignCallerId above), so `match` finds it whether the number
         belongs to this person or to the campaign. */
      const campaignOption = match;
      if (campaignOption && campaignNumberRef.current !== campaignNumber) {
        campaignNumberRef.current = campaignNumber;
        setSelectedCallerId(campaignOption);
      }
      return;
    }
    if (campaignNumberRef.current) {
      const leaving = campaignNumberRef.current;
      campaignNumberRef.current = '';
      setSelectedCallerId((prev) => (digits((prev as any)?.number) === leaving ? defaultCallerIdOption : prev));
    }
  }, [activeCampaign, joinedCampaignId, allCallerIdOptions, defaultCallerIdOption]);

  useEffect(() => {
    if (mode === 'overlay' && !isDialpadOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditableTarget =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (isEditableTarget || dialpadScreen !== 'idle' || isManualDialDisabled) return;

      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault();
        removeLastDialValue();
        return;
      }

      if (isDialpadInput(event.key)) {
        event.preventDefault();
        appendDialValue(event.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    appendDialValue,
    dialpadScreen,
    isDialpadOpen,
    isManualDialDisabled,
    mode,
    removeLastDialValue,
  ]);

  const handleCall = useCallback(() => {
    if (isManualDialDisabled && dialpadScreen === 'idle') return;
    if (!typedNumber) return;
    if (!isRegistered) return;
    if (selectedCallerId?.id === 'no-caller-id') return;
    /* Manual dials were the one path that sent no X-CallerId. Every other
       route — call-log redial, campaigns, callbacks, notifications — sets it,
       and the switch falls back to its own default number when it is absent.
       So typing a number and pressing Call presented whatever the switch chose,
       ignoring the caller ID shown right above the keypad.

       Internal extensions get an empty value, matching the callback path: a
       DID as the caller ID on an extension-to-extension call is meaningless. */
    const manualCallerId = isExtensionDialTarget(typedNumber)
      ? ''
      : selectedCallerId?.id !== 'no-caller-id'
        ? selectedCallerId?.number || ''
        : '';

    const didStartCall = makeCall(typedNumber, {
      extraHeaders: [`X-CallerId: ${manualCallerId}`],
    });
    if (!didStartCall) return;
    setDialpadScreen('connected');
  }, [
    dialpadScreen,
    isManualDialDisabled,
    isRegistered,
    makeCall,
    selectedCallerId?.id,
    typedNumber,
  ]);

  const handleHoldToggle = useCallback(() => {
    if (!activeSessionId || !activeSession) return;
    if (isHold) {
      unholdCall(activeSessionId);
      return;
    }
    holdCall(activeSessionId);
  }, [activeSession, activeSessionId, holdCall, isHold, unholdCall]);

  const handleMuteToggle = useCallback(() => {
    if (!activeSessionId || !activeSession) return;
    if (isMuted) {
      unmuteCall(activeSessionId);
      return;
    }
    muteCall(activeSessionId);
  }, [activeSession, activeSessionId, isMuted, muteCall, unmuteCall]);

  const handleHangup = useCallback(() => {
    if (activeSessionId) {
      endCall(activeSessionId);
    }
    setDialpadScreen('idle');
  }, [activeSessionId, endCall]);

  const handleSpeakerToggle = useCallback(() => {
    if (!activeSessionId || !activeSession) return;
    toggleSpeakerCall(activeSessionId);
  }, [activeSession, activeSessionId, toggleSpeakerCall]);

  const handleSwitchSession = useCallback(
    (sessionId: string) => {
      if (!sessionId) return;
      const selectedSession = sessions[sessionId];
      if (!selectedSession) return;

      setActiveSessionId(sessionId);

      if (['ended', 'failed'].includes(selectedSession.status)) {
        setDialpadScreen('ended');
        return;
      }

      if (sessionId !== activeSessionId) {
        switchActiveSession(sessionId);
      }
    },
    [activeSessionId, sessions, setActiveSessionId, switchActiveSession],
  );

  const handleAcceptIncomingCall = useCallback(
    (sessionId: string) => {
      if (!sessionId) return;
      answerCall(sessionId);
      setDialpadScreen('connected');
    },
    [answerCall],
  );

  const autoAnsweredSessionIdRef = useRef<string | null>(null);
  const autoAnswerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sessionId = ringingSession?.id;
    const autoAnsweringSetting =
      ringingSession?.campaignMetaData?.response?.dialerSetting?.auto_answering ??
      ringingSession?.campaignMetaData?.response?.auto_answering;
    const autoAnswerFromHeader = parseBooleanFlag(
      getHeaderFirstValue(ringingSession?.headers, 'x-autoanswer'),
    );
    /* No delay: the customer said hello before this leg was even created, so
       every millisecond here is silence on their end. The stored "answer
       after" number is the window instead - past it the call is left for the
       agent to take by hand. See autoAnswerPlan. */
    const plan = autoAnswerPlan({
      fromHeader: autoAnswerFromHeader,
      windowSecondsFromHeader: getHeaderFirstValue(
        ringingSession?.headers,
        'x-autoanswertimeout',
      ),
      autoAnswering: autoAnsweringSetting,
      inboundCampaignCall: inboundCampaignCallOfSession(ringingSession).inbound,
      ringingForMs: ringingSession?.startedAt ? Date.now() - ringingSession.startedAt : undefined,
    });

    if (autoAnswerTimeoutRef.current) {
      clearTimeout(autoAnswerTimeoutRef.current);
      autoAnswerTimeoutRef.current = null;
    }

    if (!sessionId || !plan.enabled) return;
    if (autoAnsweredSessionIdRef.current === sessionId) return;

    autoAnswerTimeoutRef.current = setTimeout(() => {
      autoAnswerTimeoutRef.current = null;
      if (autoAnsweredSessionIdRef.current === sessionId) return;

      autoAnsweredSessionIdRef.current = sessionId;
      /* The zip tone first, so the agent knows a person is about to be on
         the line - the one thing every established dialer does that an
         auto-answer without it leaves out. */
      playZipTone();
      handleAcceptIncomingCall(sessionId);
    }, plan.delayMs);

    return () => {
      if (autoAnswerTimeoutRef.current) {
        clearTimeout(autoAnswerTimeoutRef.current);
        autoAnswerTimeoutRef.current = null;
      }
    };
  }, [handleAcceptIncomingCall, ringingSession]);

  const handleRejectIncomingCall = useCallback(
    (sessionId: string) => {
      if (!sessionId) return;
      /* The Inbound room says "You declined" rather than "Missed" for it. */
      markOfferDeclined(sessionId);
      endCall(sessionId);
    },
    [endCall],
  );

  const handleCallAgain = useCallback(() => {
    if (!isRegistered) return;

    const callbackTarget =
      activeSession?.remoteNumber && activeSession?.remoteNumber !== '-'
        ? activeSession?.remoteNumber
        : activeSession?.extension;

    if (selectedCallerId?.id === 'no-caller-id' && !callbackTarget) return;

    if (!callbackTarget) return;

    if (activeSession?.id) {
      clearSession(activeSession.id);
    }

    const selectedUserCallerId = String(selectedCallerId?.number || '').trim();
    const callerIdFromSessionDidHeader = getHeaderFirstValue(activeSession?.headers, 'x-did');
    const callbackCallerId = selectedUserCallerId || callerIdFromSessionDidHeader || '';

    const didStartCall = makeCall(callbackTarget, {
      forceRefreshContactInfo: true,
      extraHeaders: [
        `X-ContactName: `,
        `X-CallerId: ${callbackTarget?.length <= 4 ? '' : callbackCallerId}`,
      ],
    });
    if (!didStartCall) return;
    setDialpadScreen('connected');
  }, [
    activeSession?.extension,
    activeSession?.id,
    activeSession?.remoteNumber,
    clearSession,
    isRegistered,
    makeCall,
    selectedCallerId?.id,
  ]);

  const handleAddNotes = useCallback(() => {
    handleOpenMaxiTab('notes');
  }, [handleOpenMaxiTab]);

  const handleCloseDialpadFromHeader = useCallback(() => {
    // setCampaignContactCards(null);
    closeDialpad();
  }, [closeDialpad]);

  const handleCloseEndedSession = useCallback(() => {
    const isLastSession = allSessions.length <= 1;

    if (activeSession?.id) {
      clearSession(activeSession.id);
    }

    if (resolvedModalSize === 'micro' && (!activeSession?.id || isLastSession)) {
      closeDialpad();
    }
  }, [activeSession?.id, allSessions.length, clearSession, closeDialpad, resolvedModalSize]);

  /* On a campaign, a colleague's call that has ended (the consult behind a
     Transfer now, an Add, or a colleague who hung up) gives the screen back
     to the customer's call: its wrap-up, or the call itself on hold. Left as
     the active session it showed a plain "Call ended" page and hid the
     wrap-up behind the Call sessions picker (12 Oct 2026). */
  useEffect(() => {
    if (mode !== 'overlay' || !isCampaignInProgress || !activeSession?.id) return;
    if (!['ended', 'failed', 'terminated'].includes(String(activeSession.status || '').toLowerCase())) return;
    const isCampaignCall = (session: any) =>
      Boolean(
        String(session?.campaignMetaData?.id || session?.liveCallData?.campaign_uuid || '').trim() ||
          String(session?.liveCallData?.forward_type || '').toUpperCase() === 'CAMPAIGN' ||
          String(getHeaderFirstValue(session?.headers, 'x-forwardtype') || '').toUpperCase() === 'CAMPAIGN' ||
          String(getHeaderFirstValue(session?.headers, 'x-campaignuuid') || '').trim(),
      );
    if (isCampaignCall(activeSession)) return;
    if (!allSessions.some((session) => session.id !== activeSession.id && isCampaignCall(session))) return;
    clearSession(activeSession.id);
  }, [activeSession, allSessions, clearSession, isCampaignInProgress, mode]);

  /* A campaign leg that ended without this agent ever being the one put
     through - the board shows the lead talking to another agent - is not
     theirs to wrap up (15 Oct 2026: 8706 got the wrap-up for the lead 1000
     was talking to). The leg's own evidence (cancelled, "Call completed
     elsewhere", an answer the switch never took) is handled where the leg
     ends, in the dialpad context; this is the board's half. Such a leg is
     never shown as the ended screen and is cleared at once: the agent is
     back to "Ready for the next call". */
  const campaignBoard = useCampaignBoard(joinedCampaignId || activeCampaign?._id);
  const myCampaignExtension = String(user?.user_info?.extension || '').trim();
  const notMineSessionIds = useMemo(() => {
    const ids = new Set<string>();
    if (!campaignBoard) return ids;
    const rows = campaignBoard?.calls?.rows;
    for (const session of allSessions) {
      if (!['ended', 'failed'].includes(String(session.status || '').toLowerCase())) continue;
      if (session.direction !== 'incoming' || !isCampaignCallSession(session)) continue;
      const row = boardRowForCall(rows, {
        sipCallId:
          getHeaderFirstValue(session.headers, 'x-cid') || String(session.liveCallData?.sip_call_id || ''),
        leadId: campaignLeadOfSession(session).leadId,
      });
      if (!row) continue;
      const reason = campaignLegNotMine(session, {
        row,
        me: { extension: myCampaignExtension, sipContact },
        agents: campaignBoard?.agents?.rows,
      });
      if (reason) ids.add(session.id);
    }
    return ids;
  }, [allSessions, campaignBoard, myCampaignExtension, sipContact]);
  useEffect(() => {
    notMineSessionIds.forEach((id) => clearSession(id));
  }, [clearSession, notMineSessionIds]);

  /* One rule, tested in src/lib/dialpad-screen.ts. The change it carries: a
     SECOND call arriving no longer replaces a live conversation with a
     full-screen Accept/Reject - the agent keeps Hold, Mute and Hang up, and
     takes the waiting call from the work list underneath when they are ready.
     A first call behaves exactly as before. */
  useEffect(() => {
    setDialpadScreen(
      pickDialpadScreen({
        activeSession: activeSession && notMineSessionIds.has(activeSession.id) ? null : activeSession,
        ringingSession,
      }),
    );
  }, [activeSession, notMineSessionIds, ringingSession]);

  useEffect(() => {
    const previousSessionCount = previousSessionCountRef.current;
    const currentSessionCount = allSessions.length;

    if (previousSessionCount > 0 && currentSessionCount === 0) {
      setDialpadScreen('idle');
      if (!isCampaignInProgress) {
        closeDialpad();
      }
    }

    previousSessionCountRef.current = currentSessionCount;
  }, [allSessions.length, closeDialpad, isCampaignInProgress]);

  useEffect(() => {
    if (mode !== 'route' || !isPhoneRoute) return;

    const endedStatuses = new Set(['ended', 'failed']);
    const currentSessionStatuses = allSessions.reduce<Record<string, string>>((acc, session) => {
      acc[session.id] = session.status;
      return acc;
    }, {});

    if (!hasInitializedRouteSessionStatusesRef.current) {
      previousRouteSessionStatusesRef.current = currentSessionStatuses;
      hasInitializedRouteSessionStatusesRef.current = true;
      return;
    }

    const shouldRefetchCallList = allSessions.some((session) => {
      if (!endedStatuses.has(session.status)) return false;
      const previousStatus = previousRouteSessionStatusesRef.current[session.id];
      return previousStatus ? !endedStatuses.has(previousStatus) : true;
    });

    previousRouteSessionStatusesRef.current = currentSessionStatuses;

    if (!shouldRefetchCallList) return;

    void queryClient.invalidateQueries({ queryKey: ['callListing'] }).catch((error) => {
      console.error('Failed to refetch call list on /phone route session end/fail:', error);
    });
  }, [allSessions, isPhoneRoute, mode, queryClient]);

  useEffect(() => {
    if (mode !== 'route') return;
    if (hasAnySession) return;
    if (!routeModalSizeOverride) return;
    setRouteModalSizeOverride(null);
  }, [hasAnySession, mode, routeModalSizeOverride]);

  useEffect(() => {
    if (mode !== 'overlay') return;
    if (hasAnySession) return;
    if (modalSize !== 'micro') return;
    setModalSize('mini');
  }, [hasAnySession, modalSize, mode, setModalSize]);

  /* A campaign call is never left in the small dialer. The context opens
     the full page when the campaign's leg arrives; this is the same rule
     read from the screen's side, so a leg that came in while the dialer was
     micro or mini (another call's bar, a page that shrank it) is still
     surfaced the moment it rings or is answered. Once per call: an agent who
     then makes it small themselves is left alone. */
  const surfacedCampaignSessionsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (mode !== 'overlay' || !isCampaignInProgress) return;
    if (isMiniOnlyForActiveSession || isMaxiRestrictedForActiveSession) return;
    const session = activeSession;
    if (!session?.id || !isCampaignCallSession(session)) return;
    const status = String(session.status || '').toLowerCase();
    if (!['incoming', 'ringing', 'connecting', 'accepted', 'confirmed'].includes(status)) return;
    if (surfacedCampaignSessionsRef.current.has(session.id)) return;
    /* A lead's inbound call rings in the pop-up off the campaign screen only
       when this tab lost its join (or the call is not this tab's joined
       campaign); once answered, use-open-campaign-screen takes it there.
       A call into the joined campaign is taken to the campaign screen while
       it rings (dialpad-global-overlay; owner, 21 Oct 2026). */
    if (
      !session.hasAnswered &&
      holdsRingingPopup({
        call: inboundCampaignCallOfSession(session),
        pathname: location.pathname,
        sessionCampaignId: session.campaignMetaData?.id,
        joinedCampaignId,
      })
    )
      return;
    surfacedCampaignSessionsRef.current.add(session.id);
    if (!isDialpadOpen) openDialpad('maxi');
    else if (modalSize !== 'maxi') setModalSize('maxi');
  }, [
    activeSession,
    isCampaignInProgress,
    isDialpadOpen,
    isMaxiRestrictedForActiveSession,
    isMiniOnlyForActiveSession,
    joinedCampaignId,
    location.pathname,
    modalSize,
    mode,
    openDialpad,
    setModalSize,
  ]);

  useEffect(() => {
    if (mode !== 'overlay') return;
    if (isMiniOnlyForActiveSession) {
      if (modalSize !== 'mini') {
        setModalSize('mini');
      }
      return;
    }
    if (!isMaxiRestrictedForActiveSession) return;
    if (modalSize !== 'maxi') return;
    setModalSize('mini');
  }, [isMaxiRestrictedForActiveSession, isMiniOnlyForActiveSession, modalSize, mode, setModalSize]);

  return (
    <>
      <DialpadTranscriptManager />
      {mode === 'overlay' ? (
        <div
          className={cn(
            'flex h-full min-h-0 w-full flex-col',
            frameViewportClass,
            buttonCursorClass,
            /* The campaign call screen's own look, scoped to this class so the
               floating dialer, /phone and ordinary calls are untouched. */
            isFullPageCampaign && 'cx-dial',
            /* Inbound campaigns get the prototype's flatter room (round 21). */
            isFullPageCampaign &&
              dialModeOf(activeCampaign?.dialMethod || activeCampaign?.campaignType) === 'Inbound' &&
              'is-inroom',
          )}
        >
          <div
            className={cn(
              'flex touch-none select-none items-center justify-between bg-white',
              /* The full-page campaign dialer is not draggable, so the header
                 must not offer a grab cursor it cannot honour - and it gets
                 room to say what the agent is looking at. */
              isFullPageCampaign
                ? 'cx-dial-head gap-3 border-b border-ucass-active-bg px-4 py-2'
                : 'dialpad-overlay-drag-handle cursor-grab px-1.5 py-1 active:cursor-grabbing',
            )}
          >
            {isFullPageCampaign ? (
              /* Back to My campaigns (the old Close), the campaign and how it
                 dials, and today's figures. Refused while a call or its
                 wrap-up is on screen: closing then hid the call completely. */
              <DialpadCampaignCallHead
                campaign={activeCampaign}
                onBack={handleCloseDialpadFromHeader}
                backReason={
                  liveSessions.length
                    ? 'End the call first'
                    : hasAnySession
                      ? 'Finish wrap-up first'
                      : ''
                }
                refreshStats={!hasAnySession && !campaignSkipRequest}
              />
            ) : null}

            {hasAnySession && !isMiniOnlyForActiveSession ? (
              <div className="inline-flex items-center gap-1 rounded-xl bg-[#f5f8ff] p-1">
                {!isMaxiRestrictedForActiveSession ? (
                  <button
                    type="button"
                    onClick={() => setModalSize('maxi')}
                    aria-label="Switch to maxi view"
                    title="Maxi"
                    className={cn(
                      'inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#36557f] transition',
                      resolvedModalSize === 'maxi'
                        ? 'bg-primary text-white shadow-[0_4px_10px_rgba(33,96,217,0.28)]'
                        : 'hover:bg-[#e7efff]',
                    )}
                  >
                    <AppWindowIcon className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setModalSize('mini')}
                  aria-label="Switch to mini view"
                  title="Mini"
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#36557f] transition',
                    resolvedModalSize === 'mini'
                      ? 'bg-primary text-white shadow-[0_4px_10px_rgba(33,96,217,0.28)]'
                      : 'hover:bg-[#e7efff]',
                  )}
                >
                  <Tablet className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setModalSize('micro')}
                  aria-label="Switch to micro view"
                  title="Micro"
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#36557f] transition',
                    resolvedModalSize === 'micro'
                      ? 'bg-primary text-white shadow-[0_4px_10px_rgba(33,96,217,0.28)]'
                      : 'hover:bg-[#e7efff]',
                  )}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setIsAudioSettingsOpen(true)}
              aria-label="Phone audio and network settings"
              title="Audio & network"
              className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#2f4d75] transition hover:bg-[#edf3ff] hover:text-primary"
            >
              <Settings className="h-4 w-4" />
            </button>

            {/* On the campaign call screen the way out is "My campaigns" at
                the start of the bar, so the corner X is not drawn twice. */}
            {isFullPageCampaign ? null : (
            <button
              type="button"
              onClick={handleCloseDialpadFromHeader}
              aria-label="Close dialpad"
              title="Close"
              className={cn(
                'inline-flex items-center justify-center rounded-lg text-[#2f4d75] transition hover:bg-[#edf3ff] hover:text-primary',
                /* Filling the screen, the way out has to be obvious - a 32px
                   icon in an empty corner reads as decoration. */
                isFullPageCampaign
                  ? 'h-10 gap-1.5 border border-ucass-active-bg px-3 text-[13px] font-medium'
                  : 'h-8 w-8',
              )}
            >
              <X className={isFullPageCampaign ? 'h-5 w-5' : 'h-4 w-4'} />
              {isFullPageCampaign ? <span>Close</span> : null}
            </button>
            )}
          </div>

          <div
            className={cn(
              resolvedModalSize === 'micro'
                ? 'flex w-full items-start justify-center px-1 pb-1'
                : 'min-h-0 flex-1',
            )}
          >
            {resolvedModalSize === 'micro' ? (
              <DialpadMicroFrame
                session={microDisplaySession}
                dialpadScreen={dialpadScreen}
                isHold={isHold}
                isMuted={isMuted}
                onHoldToggle={handleHoldToggle}
                onMuteToggle={handleMuteToggle}
                onExpandToMaxi={() => {
                  if (!isMaxiRestrictedForActiveSession) {
                    setModalSize('maxi');
                  }
                }}
                onAcceptRinging={() =>
                  ringingSession && handleAcceptIncomingCall(ringingSession.id)
                }
                onRejectRinging={() =>
                  ringingSession && handleRejectIncomingCall(ringingSession.id)
                }
                onCallAgain={handleCallAgain}
                onCloseEndedSession={handleCloseEndedSession}
                onEndCall={handleHangup}
                showExpandButton={false}
                className="origin-top"
              />
            ) : (
              <div
                className={cn(
                  'relative h-full min-h-0 w-full items-start ',
                  contentViewportClass,
                  isMaxiMode
                    ? (isFullPageCampaign
                      /* Three columns: the queue, the call itself, and the
                         script and tabs (campaign-call-screen.css). The pieces
                         keep their places in the tree - a column is chosen in
                         CSS - so nothing on a live call is remounted when the
                         screen changes size. */
                      ? cn('cx-dial-cols', dialpadScreen === 'idle' && 'is-idle')
                      : 'grid grid-cols-1 md:grid-cols-[minmax(0,35%)_minmax(0,65%)] xxl:grid-cols-[minmax(0,30%)_minmax(0,70%)] gap-1')
                    : 'mx-auto flex w-full justify-center' /* the frame sets the width; the body fills it */,
                )}
              >
                <div
                  className={cn(
                    isFullPageCampaign
                      ? 'cx-dial-pass'
                      : isMaxiMode
                        ? 'h-full min-h-0 min-w-0'
                        : 'h-full min-h-0 w-full ',
                  )}
                >
                  <DialpadMiniFrame
                    dialpadScreen={dialpadScreen}
                    campaignContactCards={campaignContactCards}
                    allSessions={allSessions}
                    activeSessionId={activeSessionId}
                    activeSession={activeSession}
                    ringingSession={ringingSession}
                    typedNumber={typedNumber}
                    canCall={canCall}
                    isManualDialDisabled={isManualDialDisabled}
                    isSipRegistered={isRegistered}
                    sipStatus={uaStatus}
                    callerIdOptions={allCallerIdOptions}
                    selectedCallerId={selectedCallerId}
                    isCallerIdOpen={isCallerIdOpen}
                    isHold={isHold}
                    isMuted={isMuted}
                    isSpeakerOn={isSpeakerOn}
                    onSwitchSession={handleSwitchSession}
                    onToggleCallerId={() => setIsCallerIdOpen((prev) => !prev)}
                    onSelectCallerId={handleSelectCallerId}
                    onOpenGuide={() => setIsGuideOpen(true)}
                    onContactLinkClick={handleOpenContactInfoTab}
                    onTypedNumberChange={handleTypedNumberChange}
                    onBackspace={removeLastDialValue}
                    onPressKey={appendDialValue}
                    onCall={handleCall}
                    onAcceptRinging={() =>
                      ringingSession && handleAcceptIncomingCall(ringingSession.id)
                    }
                    onRejectRinging={() =>
                      ringingSession && handleRejectIncomingCall(ringingSession.id)
                    }
                    onAddNotes={handleAddNotes}
                    onCallAgain={handleCallAgain}
                    onCloseEndedSession={handleCloseEndedSession}
                    onHoldToggle={handleHoldToggle}
                    onMuteToggle={handleMuteToggle}
                    onSpeakerToggle={handleSpeakerToggle}
                    onEndCall={handleHangup}
                    onOpenMaxiTab={handleOpenMaxiTab}
                    fullPage={isFullPageCampaign}
                    className={
                      isFullPageCampaign
                        ? ''
                        : isMaxiMode
                          ? 'h-full w-full max-w-none px-3 pb-3 pt-3 sm:px-4 sm:pb-4 sm:pt-3'
                          : 'h-full'
                    }
                    contentClassName="h-full min-h-0"
                  />
                </div>

                {/* The prototype's skip sheet: with no call on screen, the
                    skip question floats over the lead in the middle column and
                    the shift pane keeps its place on the right. With a call on
                    screen the side panel answers it, as before - so it is
                    rendered in exactly one place either way. */}
                {isFullPageCampaign && !hasAnySession && campaignSkipRequest ? (
                  <div className="cx-dial-skipsheet" role="dialog" aria-label="Skip this person">
                    <DialpadCampaignSkipPanel request={campaignSkipRequest} fullPage />
                  </div>
                ) : null}
                {isMaxiMode ? (
                  <div className={isFullPageCampaign ? 'cx-dial-right' : 'h-full min-h-0 min-w-0'}>
                    {/* A pending Skip question is answered in the side panel, which
                        is the one place that renders it; the idle workspace must
                        step aside for it or Skip does nothing (14 Sep). */}
                    {isFullPageCampaign && !hasAnySession ? (
                      /* No call in front of them: the lead's tabs have nothing
                         to say, so the pane shows where the shift stands and
                         who is waiting instead of a screen of white. */
                      <DialpadCampaignIdleWorkspace campaign={activeCampaign} />
                    ) : (
                    <DialpadMaxiSidePanel
                      sessions={allSessions}
                      activeSessionId={activeSessionId}
                      typedNumber={typedNumber}
                      activeTabOverride={maxiTabOverride}
                      onActiveTabOverrideApplied={handleMaxiTabOverrideApplied}
                      onActiveTabChange={handleMaxiTabChange}
                      fullPage={isFullPageCampaign}
                      className="h-full w-full max-w-none"
                    />
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            'flex h-full min-h-0 w-full flex-col',
            frameViewportClass,
            buttonCursorClass,
          )}
        >
          <div className="min-h-0 flex-1">
            <div
              className={cn(
                'relative h-full min-h-0 w-full items-start ',
                contentViewportClass,
                isMaxiMode
                  ? (isFullPageCampaign
                      /* A percentage column is right inside a box and wrong across a
                         whole screen: 35% of a wide monitor is a 700px keypad. Pin the
                         dialer to a comfortable width and give every remaining pixel to
                         the lead, the script and the notes, which is the part an agent
                         actually reads. */
                      ? 'grid grid-cols-1 md:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] gap-3 px-3 pb-3'
                      : 'grid grid-cols-1 md:grid-cols-[minmax(0,35%)_minmax(0,65%)] xxl:grid-cols-[minmax(0,30%)_minmax(0,70%)] gap-1')
                  : 'mx-auto flex w-full justify-center' /* the frame sets the width; the body fills it */,
              )}
            >
              <div className={cn(isMaxiMode ? 'h-full min-h-0 min-w-0' : 'h-full min-h-0 w-full')}>
                <DialpadMiniFrame
                  dialpadScreen={dialpadScreen}
                  campaignContactCards={campaignContactCards}
                  allSessions={allSessions}
                  activeSessionId={activeSessionId}
                  activeSession={activeSession}
                  ringingSession={ringingSession}
                  typedNumber={typedNumber}
                  canCall={canCall}
                  isManualDialDisabled={isManualDialDisabled}
                  isSipRegistered={isRegistered}
                  sipStatus={uaStatus}
                  callerIdOptions={allCallerIdOptions}
                  selectedCallerId={selectedCallerId}
                  isCallerIdOpen={isCallerIdOpen}
                  isHold={isHold}
                  isMuted={isMuted}
                  isSpeakerOn={isSpeakerOn}
                  onSwitchSession={handleSwitchSession}
                  onToggleCallerId={() => setIsCallerIdOpen((prev) => !prev)}
                  onSelectCallerId={handleSelectCallerId}
                  onOpenGuide={() => setIsGuideOpen(true)}
                  onContactLinkClick={handleOpenContactInfoTab}
                  onTypedNumberChange={handleTypedNumberChange}
                  onBackspace={removeLastDialValue}
                  onPressKey={appendDialValue}
                  onCall={handleCall}
                  onAcceptRinging={() =>
                    ringingSession && handleAcceptIncomingCall(ringingSession.id)
                  }
                  onRejectRinging={() =>
                    ringingSession && handleRejectIncomingCall(ringingSession.id)
                  }
                  onAddNotes={handleAddNotes}
                  onCallAgain={handleCallAgain}
                  onCloseEndedSession={handleCloseEndedSession}
                  onHoldToggle={handleHoldToggle}
                  onMuteToggle={handleMuteToggle}
                  onSpeakerToggle={handleSpeakerToggle}
                  onEndCall={handleHangup}
                  onOpenMaxiTab={handleOpenMaxiTab}
                  topAccessory={routeModeSizeSwitcher}
                  className={
                    isMaxiMode
                      ? 'h-full w-full max-w-none px-3 pb-3 pt-3 sm:px-4 lg:px-2 xxl:px-4 sm:pb-4 lg:pt-3'
                      : 'h-full'
                  }
                  contentClassName="h-full min-h-0"
                />
              </div>

              {isMaxiMode ? (
                <div className="h-full min-h-0 min-w-0">
                  <DialpadMaxiSidePanel
                    sessions={allSessions}
                    activeSessionId={activeSessionId}
                    typedNumber={typedNumber}
                    activeTabOverride={maxiTabOverride}
                    onActiveTabOverrideApplied={handleMaxiTabOverrideApplied}
                    onActiveTabChange={handleMaxiTabChange}
                    className="h-full w-full max-w-none"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <DialpadGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
      <DialpadAudioSettings open={isAudioSettingsOpen} onOpenChange={setIsAudioSettingsOpen} />
    </>
  );
};

export default Dialpad;
