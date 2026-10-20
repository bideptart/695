import type { DialpadSession } from '@/context/dialpad-context';
import { cn } from '@/lib/utils';
import { AlertCircle, Headphones, MicOff, PauseCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DialpadMaxiTab } from './dialpad-maxi-side-panel';
import { KEYPAD_KEYS } from '../constants';
import type { CallerIdOption } from '../types';
import DialpadCallButton from './dialpad-call-button';
import DialpadAiConversationOverview from './dialpad-ai-conversation-overview';
import DialpadCallerId from './dialpad-caller-id';
import DialpadConnectedScreen from './dialpad-connected-screen';
import DialpadCampaignOverview from './dialpad-campaign-overview';
import DialpadContactLink from './dialpad-contact-link';
import DialpadEndedScreen from './dialpad-ended-screen';
import DialpadWorkList from './dialpad-work-list';
import DialpadKeypad from './dialpad-keypad';
import DialpadNumberDisplay from './dialpad-number-display';
import DialpadRingingScreen from './dialpad-ringing-screen';
import DialpadSessionSwitcher from './dialpad-session-switcher';
import DialpadCampaignDirectCall, { useDirectCallBanner } from './dialpad-campaign-direct-call';
import { getMonitoringCallLabel } from '../session-display';
import { isLiveSession } from '../utils/merge-calls';

type DialpadScreenState = 'idle' | 'ringing' | 'connected' | 'ended';

type DialpadMiniFrameProps = {
  dialpadScreen: DialpadScreenState;
  campaignContactCards:
    | {
        campaignDetail?: {
          campaignName?: string;
          campaignType?: string;
        };
        requestStatus?: string;
        leadStatus?: string;
      }[]
    | null;
  allSessions: DialpadSession[];
  activeSessionId: string | null;
  activeSession: DialpadSession | null;
  ringingSession: DialpadSession | null;
  typedNumber: string;
  canCall: boolean;
  isManualDialDisabled?: boolean;
  isSipRegistered: boolean;
  sipStatus: string;
  /* Widened for shared group numbers, which carry a source and group name.
     Plain options still satisfy it, so existing callers are unaffected. */
  callerIdOptions: Array<CallerIdOption & { source?: string; groupName?: string }>;
  selectedCallerId: CallerIdOption;
  isCallerIdOpen: boolean;
  isHold: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  onSwitchSession: (sessionId: string) => void;
  onToggleCallerId: () => void;
  onSelectCallerId: (option: CallerIdOption) => void;
  onOpenGuide: () => void;
  onContactLinkClick: () => void;
  onTypedNumberChange: (value: string) => void;
  onBackspace: () => void;
  onPressKey: (value: string) => void;
  onCall: () => void;
  onAcceptRinging: () => void;
  onRejectRinging: () => void;
  onAddNotes: () => void;
  onCallAgain: () => void;
  onCloseEndedSession: () => void;
  onHoldToggle: () => void;
  onMuteToggle: () => void;
  onSpeakerToggle: () => void;
  onEndCall: () => void;
  onOpenMaxiTab: (tab: DialpadMaxiTab) => void;
  /* Only the full-page campaign dialer sets this. Everything else keeps the
     floating dialer exactly as it is. */
  fullPage?: boolean;
  topAccessory?: ReactNode;
  className?: string;
  contentClassName?: string;
};

const DialpadMiniFrame = ({
  dialpadScreen,
  campaignContactCards,
  allSessions,
  activeSessionId,
  activeSession,
  ringingSession,
  typedNumber,
  canCall,
  isManualDialDisabled = false,
  isSipRegistered,
  sipStatus,
  callerIdOptions,
  selectedCallerId,
  isCallerIdOpen,
  isHold,
  isMuted,
  isSpeakerOn,
  onSwitchSession,
  onToggleCallerId,
  onSelectCallerId,
  onOpenGuide,
  onContactLinkClick,
  onTypedNumberChange,
  onBackspace,
  onPressKey,
  onCall,
  onAcceptRinging,
  onRejectRinging,
  onAddNotes,
  onCallAgain,
  onCloseEndedSession,
  onHoldToggle,
  onMuteToggle,
  onSpeakerToggle,
  onEndCall,
  onOpenMaxiTab,
  fullPage = false,
  topAccessory,
  className,
  contentClassName,
}: DialpadMiniFrameProps) => {
  const directBanner = useDirectCallBanner();
  const isCallConnected = ['accepted', 'confirmed'].includes(
    String(activeSession?.status || '').toLowerCase(),
  );
  const contactDialTarget = String(
    activeSession?.remoteNumber || activeSession?.extension || '',
  ).trim();
  const contactDialTargetDigitsCount = contactDialTarget.replace(/\D/g, '').length;
  const hasSessionContactId = Boolean(String(activeSession?.contactInfo?._id || '').trim());
  const sessionContactInfo = activeSession?.contactInfo;
  const firstName =
    sessionContactInfo?.first_name ||
    sessionContactInfo?.firstName ||
    sessionContactInfo?.name?.first;
  const lastName =
    sessionContactInfo?.last_name || sessionContactInfo?.lastName || sessionContactInfo?.name?.last;
  const mergedName = `${firstName || ''} ${lastName || ''}`.trim();
  const directName =
    typeof sessionContactInfo?.name === 'string' ? sessionContactInfo.name.trim() : '';
  const monitoringCallLabel = getMonitoringCallLabel(contactDialTarget);
  const isConferenceSession = Boolean(activeSession?.conferenceData);
  const resolvedContactName = isConferenceSession
    ? 'Conference Call'
    : monitoringCallLabel || mergedName || directName || 'Unknown Contact';
  const isUnknownContact = resolvedContactName === 'Unknown Contact';
  /* Not on the campaign call screen: the person is a lead the campaign
     already holds (their card is on screen), and the prototype has no link. */
  const shouldShowDialpadContactLink =
    !fullPage &&
    isCallConnected &&
    contactDialTargetDigitsCount > 4 &&
    !hasSessionContactId &&
    isUnknownContact;
  const idleCanCall = canCall && !isManualDialDisabled;
  /* The banners name the person, as the prototype's do, when the call
     knows who it is. */
  const bannerName =
    !isConferenceSession && !monitoringCallLabel && !isUnknownContact
      ? resolvedContactName.split(/\s+/)[0]
      : '';
  /* Full-page campaign dialer, sitting idle, with manual dialling switched
     off — the one case where the keypad cannot do anything at all. */
  const isCampaignStandby = fullPage && isManualDialDisabled;
  /* This browser's calls the dialer is already showing: the ringing card or
     the call, and - with two or more - the switcher and the calls list. The
     work list below leaves their rows out, so the call on screen is not
     repeated as "1 call is waiting for you" under itself (20 Oct 2026). */
  const onScreenSessionIds =
    allSessions.length > 1
      ? allSessions.map((item) => item.id)
      : [activeSession?.id, dialpadScreen === 'ringing' ? ringingSession?.id : null];
  /* On a connected call with two or more calls up, the calls list on the
     call screen names every call and switches between them; the picker
     above it said the same thing a second time. */
  const liveSessionCount = allSessions.filter((item) => isLiveSession(item)).length;
  const callsListShown = dialpadScreen === 'connected' && liveSessionCount > 1;

  return (
    <div
      className={cn(
        /* On the campaign call screen this box steps out of the way: its
           pieces are laid into the screen's columns by
           campaign-call-screen.css, without moving in the tree. */
        fullPage
          ? 'cx-dial-pass'
          : cn(
              'flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[30px] border border-white/80 bg-white  sm:rounded-[32px]',
              'xs:p-2 xl:p-4',
            ),
        className,
      )}
    >
      {topAccessory ? <div className="mb-2 flex items-center">{topAccessory}</div> : null}

      {allSessions.length > 1 ? (
        fullPage ? (
          /* In a conference the stage lists everyone on it and the calls
             list has the calls, so the picker ("Conference Call -
             Connected") said nothing new (owner, 20 Oct 2026). */
          isConferenceSession && dialpadScreen === 'connected' ? null : (
          <div className="cx-dial-switch">
            <DialpadSessionSwitcher
              sessions={allSessions}
              activeSessionId={activeSessionId ?? allSessions[0]?.id ?? null}
              onSwitchSession={onSwitchSession}
            />
          </div>
          )
        ) : callsListShown ? null : (
          <DialpadSessionSwitcher
            sessions={allSessions}
            activeSessionId={activeSessionId ?? allSessions[0]?.id ?? null}
            onSwitchSession={onSwitchSession}
          />
        )
      ) : null}

      <div
        className={cn(
          ' flex min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y w-full',
          contentClassName,
          fullPage && 'cx-dial-body',
        )}
      >
        {/* The call screen's banners: what the customer can and cannot hear
            right now, said in words. The buttons are the same Mute and Hold
            the call controls below use. A null slot elsewhere, so the screen
            under it keeps its place. */}
        {fullPage && dialpadScreen === 'connected' && (isMuted || isHold) ? (
          <div className="cx-dial-bans">
            {isMuted ? (
              <div className="cx-dial-ban info" role="status">
                <MicOff aria-hidden="true" />
                <span>
                  You&rsquo;re muted — {bannerName || 'the customer'} can&rsquo;t hear you.
                </span>
                <button type="button" onClick={onMuteToggle}>
                  Unmute
                </button>
              </div>
            ) : null}
            {isHold ? (
              <div className="cx-dial-ban hold" role="status">
                <PauseCircle aria-hidden="true" />
                <span>{bannerName || 'The customer'} is on hold.</span>
                <button type="button" onClick={onHoldToggle}>
                  Resume
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {dialpadScreen === 'idle' ? (
          <div className="flex h-full min-h-0 w-full flex-col">
            {/* <DialpadBalance /> */}

            {/* A campaign's calls go out on the campaign's own number, so the
                full-page campaign screen has no caller-ID picker (the shift
                tab on the right says which number the customer sees). */}
            {fullPage ? (
              <div className="cx-dial-hide">
                <DialpadCallerId
                  options={callerIdOptions}
                  selectedOption={selectedCallerId}
                  isOpen={isCallerIdOpen}
                  onToggle={onToggleCallerId}
                  onSelect={onSelectCallerId}
                  onOpenGuide={onOpenGuide}
                />
              </div>
            ) : (
              <DialpadCallerId
                options={callerIdOptions}
                selectedOption={selectedCallerId}
                isOpen={isCallerIdOpen}
                onToggle={onToggleCallerId}
                onSelect={onSelectCallerId}
                onOpenGuide={onOpenGuide}
              />
            )}

            {!isSipRegistered ? (
              <div className="mb-2 flex items-center gap-2 rounded-lg border border-[#ffd8b4] bg-[#fff8ef] px-2.5 py-2 text-[11px] font-medium text-[#9a4f00] sm:text-xs">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                SIP not registered ({sipStatus}). Please wait before calling.
              </div>
            ) : null}

            {/* A campaign agent never dials: the campaign hands them each
                contact, and every key here is already inert
                (isManualDialDisabled). On the full page that left a keypad
                filling half the column that could not be pressed — furniture
                that reads as broken. Say what is actually happening instead.
                The floating dialer keeps its keypad, and so does the full page
                the moment manual dialling is allowed again. */}
            {isCampaignStandby ? (
              <div
                className={cn(
                  'flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-ucass-active-bg bg-[linear-gradient(180deg,#ffffff_0%,#f8fbff_100%)] px-5 py-8 text-center',
                  /* The campaign call screen draws its own waiting state in
                     the middle column (dialpad-campaign-overview), so this
                     one would say it twice. */
                  fullPage && 'cx-dial-hide',
                )}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ucass-active-bg text-[#1f4f8f]">
                  <Headphones className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <p className="text-[13px] font-semibold text-[#183960]">Standing by</p>
                  <p className="text-[11.5px] leading-relaxed text-[#5d7394]">
                    The campaign brings you each contact, so there is nothing to dial by
                    hand. The next one appears here as soon as it is ready.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <DialpadNumberDisplay
                  typedNumber={typedNumber}
                  onTypedNumberChange={onTypedNumberChange}
                  onBackspace={onBackspace}
                  onEnterPress={idleCanCall ? onCall : undefined}
                  disabled={isManualDialDisabled}
                />

                <div className="lg:my-auto space-y-3 sm:space-y-4 xs:min-h-[300px] xs:mt-18">
                  <DialpadKeypad
                    keys={KEYPAD_KEYS}
                    onPressKey={onPressKey}
                    wide={fullPage}
                    disabled={isManualDialDisabled}
                  />
                  <DialpadCallButton canCall={idleCanCall} onCall={onCall} />
                </div>
              </>
            )}
          </div>
        ) : dialpadScreen === 'ringing' ? (
          <DialpadRingingScreen
            session={ringingSession}
            onAccept={onAcceptRinging}
            onReject={onRejectRinging}
            fullPage={fullPage}
          />
        ) : dialpadScreen === 'ended' ? (
          <DialpadEndedScreen
            session={activeSession}
            onAddNotes={onAddNotes}
            onOpenPanelTab={onOpenMaxiTab}
            onCallAgain={onCallAgain}
            onClose={onCloseEndedSession}
            fullPage={fullPage}
          />
        ) : (
          <div className="flex h-full min-h-0 w-full flex-col">
            {shouldShowDialpadContactLink ? (
              <DialpadContactLink onClick={onContactLinkClick} />
            ) : null}
            <DialpadConnectedScreen
              session={activeSession}
              onHoldToggle={onHoldToggle}
              onMuteToggle={onMuteToggle}
              onSpeakerToggle={onSpeakerToggle}
              onEndCall={onEndCall}
              isHold={isHold}
              isMuted={isMuted}
              isSpeakerOn={isSpeakerOn}
              onOpenMaxiTab={onOpenMaxiTab}
              fullPage={fullPage}
            />
          </div>
        )}
      </div>
      {/* Both of these sit below the scrolling area rather than inside it, so
          they must not be squeezed by it either — without shrink-0 a long lead
          card is compressed instead of the call area giving up its room. */}
      <div className={fullPage ? 'cx-dial-pass' : 'shrink-0'}>
        {/* Every call that is waiting for this agent right now - one ringing
            here, one they put on hold, a queue caller, a campaign customer who
            answered. Above the campaign card because it is the thing to act on;
            renders nothing at all when there is nothing waiting. */}
        {fullPage && directBanner ? (
          /* A call to the agent's own number during a campaign (Blended):
             its line sits with the calls waiting for them, in the same row. */
          <div className="cx-dial-work">
            <DialpadCampaignDirectCall banner={directBanner} />
            <DialpadWorkList onScreenSessionIds={onScreenSessionIds} />
          </div>
        ) : (
          <DialpadWorkList
            className={fullPage ? 'cx-dial-work' : ''}
            onScreenSessionIds={onScreenSessionIds}
          />
        )}
        <DialpadCampaignOverview
          campaignContactCards={campaignContactCards}
          dialpadScreen={dialpadScreen}
          fullPage={fullPage}
        />
        <DialpadAiConversationOverview
          session={activeSession}
          dialpadScreen={dialpadScreen}
          fullPage={fullPage}
        />
      </div>
    </div>
  );
};

export default DialpadMiniFrame;
