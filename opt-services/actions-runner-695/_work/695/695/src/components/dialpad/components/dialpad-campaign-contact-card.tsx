import { useCallback, useState } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import { stageInitials } from './dialpad-campaign-stage-head';

import { contactLocalTime, isAwkwardHourForContact } from '@/lib/contact-local-time';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import CustomAvatar from '@/components/custom/custom-avatar';
import { isExtensionDialTarget, normalizeDialTargetUserPart } from '@/lib/extension-utility';
import { Ban, Clock3, Eye, Loader2, PhoneCall, RotateCcw, ShieldCheck, SkipForward } from 'lucide-react';
import DialpadCampaignLeadDetails from './dialpad-campaign-lead-details';
import { useCampaignLeadContact } from './use-campaign-lead-contact';
import { REACH_WORDS, reachOf } from '@/lib/campaign-reach';
import DialpadCountdownRingTimer from './dialpad-countdown-ring-timer';
import DialpadCallTimer from './dialpad-call-timer';

export type CampaignContactCard = {
  _id?: string;
  campaignId?: string;
  allowSkipping?: boolean;
  campaignDetail?: {
    campaignName?: string;
    campaignType?: string;
  };
  campaign_detail?: {
    _id?: string;
    name?: string;
    dialMethod?: string;
    callerId?: string[];
    allowSkipping?: boolean;
    dialerSetting?: {
      preview_time?: number;
      wrapup_time?: number;
    };
  };
  contactName?: string;
  contactNumber?: string;
  contactId?: string;
  requestStatus?: string;
  leadStatus?: string;
  remainingCallAttempts?: number;
  totalCallAttempts?: number;
  /* Set from the contact when the lead was made. A preview-only lead must be
     placed by a person even on a campaign where the system dials. */
  previewOnly?: boolean;
  ownerExtension?: string | null;
};

export type SkipReason = { _id: string; name: string };

export type CampaignSkipStatus = 'SKIPPED' | 'NOT_DIALED';

type DialpadCampaignContactCardProps = {
  firstCampaignCard: CampaignContactCard;
  onCall: () => void;
  onSkip: (
    status?: CampaignSkipStatus,
    options?: {
      isManual?: boolean;
      dispositionId?: string;
      dispositionName?: string;
      /* Free text the agent typed alongside the reason. */
      note?: string;
    },
  ) => void;
  /* Reasons the campaign asks for on a skip. Empty means skip straight away. */
  skipReasons?: SkipReason[];
  /* Every disposition the campaign switched on, offered on the skip panel. */
  agentDispositions?: SkipReason[];
  /* True while another call has the agent's attention; the clock stands still. */
  pauseTimer?: boolean;
  canCall: boolean;
  canSkip: boolean;
  showCallButton?: boolean;
  isSkipLoading?: boolean;
  allowSkipping?: boolean;
  previewTimeSeconds?: number;
  timerReferenceTimestampMs?: number;
  timerKey?: string;
  onTimerValueChange?: (remainingSeconds: number) => void;
  /* The campaign call screen: the same card laid out as the customer card
     with its actions in a dock. Every element keeps its place in the tree
     (the countdown above all), so switching size never restarts a clock. */
  fullPage?: boolean;
};

const DialpadCampaignContactCard = ({
  firstCampaignCard,
  onCall,
  onSkip,
  canCall,
  canSkip,
  showCallButton = true,
  isSkipLoading = false,
  allowSkipping = false,
  previewTimeSeconds = 0,
  timerReferenceTimestampMs,
  timerKey,
  onTimerValueChange,
  skipReasons = [],
  agentDispositions = [],
  pauseTimer = false,
  fullPage = false,
}: DialpadCampaignContactCardProps) => {
  const { sessions, activeSessionId, activeCampaign, setCampaignSkipRequest, openDialpad } =
    useDialpad();
  const currentSession = activeSessionId ? sessions?.[activeSessionId] : null;
  console.log('DialpadCampaignContactCard currentSession:', currentSession);
  const dialMethodValue =
    `${activeCampaign?.dialMethod || activeCampaign?.campaignType || ''}`.trim() ||
    firstCampaignCard?.campaignDetail?.campaignType?.trim() ||
    '';
  const normalizedDialMethod = dialMethodValue.toUpperCase();
  const isServerDialedCampaign = isServerDialed(normalizedDialMethod);

  const sessionStatus = `${currentSession?.status || ''}`.trim();
  const hasSessionStatus = Boolean(sessionStatus);
  const formattedSessionStatus = sessionStatus.replace(/_/g, ' ').toUpperCase();
  const sessionStatusKey = sessionStatus.toLowerCase();
  const isSessionLive = ['accepted', 'confirmed'].includes(sessionStatusKey);
  const isSessionOver = ['ended', 'failed', 'terminated'].includes(sessionStatusKey);

  const contactName = firstCampaignCard?.contactName?.trim() || 'Unknown Contact';
  const contactNumber = firstCampaignCard?.contactNumber?.trim() || 'No Number';
  const normalizedPresenceTarget = normalizeDialTargetUserPart(contactNumber);
  const shouldShowPresence =
    Boolean(normalizedPresenceTarget) && isExtensionDialTarget(normalizedPresenceTarget);

  /* What the campaign asked for when the preview countdown runs out. Older
     campaigns saved before this setting existed have nothing stored, and they
     get the safe answer. */
  const previewTimeoutAction = String(
    (activeCampaign as any)?.dialerSetting?.preview_timeout_action || 'RETURN_TO_POOL',
  ).toUpperCase();

  /* The countdown running out must never leave the agent holding a lead with
     nothing to do. By default the lead goes back to be offered again, which
     keeps a person in charge of every call that gets placed. Dialling on the
     agent's behalf is opt-in per campaign, and only when the call could
     actually be placed - otherwise we fall back to returning the lead rather
     than silently doing nothing. */
  const handleTimerEnds = () => {
    /* Preview means the PERSON places every call. Dialling on their behalf
       when the countdown ran out - a per-campaign option until 14 Sep 2026 -
       rang real numbers nobody had chosen to ring ("even I didn't call this
       guy, the call still went through"). The countdown running out now
       always returns the lead, whatever an older campaign still stores. */
    void previewTimeoutAction;
    onSkip('NOT_DIALED');
  };

  /* A preview-only lead always gets a Call button, whatever the campaign does
     with everything else. */
  const hasCallAction = showCallButton || Boolean(firstCampaignCard?.previewOnly);
  const hasSkipAction = allowSkipping;
  const hasAnyAction = hasCallAction || hasSkipAction;
  const shouldUseTwoColumns = hasCallAction && hasSkipAction;

  /* The person behind the lead (their contact record), for the full card. */
  const { contact: leadContact } = useCampaignLeadContact(fullPage ? firstCampaignCard?._id : null);
  const leadRecord = firstCampaignCard as Record<string, any>;

  /* The customer card's chips on the campaign call screen: what the lead and
     its contact say - their time, the attempt, do-not-call and consent, as
     the prototype's card has them. */
  const leftAttempts = Number(firstCampaignCard?.remainingCallAttempts);
  const totalAttempts = Number(firstCampaignCard?.totalCallAttempts);
  const hasAttemptFigures =
    Number.isFinite(leftAttempts) && Number.isFinite(totalAttempts) && totalAttempts > 0;
  const theirTime = contactLocalTime(contactNumber);
  const company = String(
    (firstCampaignCard as any)?.company ||
      (firstCampaignCard as any)?.organisation ||
      (firstCampaignCard as any)?.organization ||
      leadContact?.profile?.company ||
      leadContact?.company ||
      '',
  ).trim();
  const onDnc =
    leadRecord?.isDnc === true ||
    leadContact?.is_dnc === true ||
    String(leadContact?.tag || '').toUpperCase() === 'DNC';
  const consentStatus = String(
    leadRecord?.consent?.status || leadContact?.consent?.status || '',
  ).toUpperCase();
  const consentWord =
    consentStatus === 'GIVEN' ? 'given' : consentStatus === 'REFUSED' ? 'refused' : 'not recorded';
  /* Where and when, as the prototype's chip says it: "web form 3 Aug". */
  const consentRecord = (leadRecord?.consent?.status ? leadRecord?.consent : leadContact?.consent) || {};
  const consentDay = (() => {
    const d = new Date(String(consentRecord?.date || consentRecord?.givenAt || consentRecord?.updatedAt || ''));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  })();
  const consentDetail =
    consentStatus === 'GIVEN' || consentStatus === 'REFUSED'
      ? [String(consentRecord?.source || '').trim().toLowerCase(), consentDay].filter(Boolean).join(' ')
      : '';
  /* The prototype's "Last time:" line under the card: when the lead was last
     called and how it went, or that it never has been. */
  const lastTime = (() => {
    const ended = new Date(String(leadRecord?.callEndTime || ''));
    if (!leadRecord?.callEndTime || Number.isNaN(ended.getTime())) return '';
    const d = leadRecord?.disposition;
    const label = String(
      (typeof d === 'string' ? d : '') ||
        (typeof d?.disposition === 'string' ? d.disposition : d?.disposition?.name) ||
        d?.name ||
        '',
    ).trim();
    const outcome =
      label && label.toLowerCase() !== 'no disposition'
        ? label
        : leadRecord?.systemDisposition
          ? (() => {
              const reach = reachOf({ status: String(leadRecord.systemDisposition) });
              return reach === 'unclear'
                ? String(leadRecord.systemDisposition).replace(/_/g, ' ').toLowerCase()
                : REACH_WORDS[reach].label;
            })()
          : '';
    const talk = Number(leadRecord?.billSec) || 0;
    return [
      ended.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      outcome ? outcome.charAt(0).toLowerCase() + outcome.slice(1) : '',
      talk > 0 ? `talked ${Math.floor(talk / 60)}:${String(talk % 60).padStart(2, '0')}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  })();
  /* The preview countdown's seconds, read off its own tick for the dock's
     sentence; the countdown itself stays where it is. */
  const [previewLeft, setPreviewLeft] = useState<number | null>(null);
  const handlePreviewTick = useCallback(
    (remainingSeconds: number) => {
      setPreviewLeft(remainingSeconds);
      onTimerValueChange?.(remainingSeconds);
    },
    [onTimerValueChange],
  );
  const fullPageChips = fullPage ? (
    <div className="cx-dial-cpchips">
      {theirTime ? (
        <span className={`cx-dial-chipf${isAwkwardHourForContact(contactNumber) ? ' warn' : ''}`}>
          <Clock3 aria-hidden="true" />
          <b>{theirTime}</b> their time
        </span>
      ) : null}
      {hasAttemptFigures ? (
        <span className={`cx-dial-chipf${leftAttempts <= 1 ? ' warn' : ''}`}>
          <RotateCcw aria-hidden="true" />
          Attempt{' '}
          <b>
            {Math.max(1, Math.min(totalAttempts, totalAttempts - leftAttempts + 1))} of {totalAttempts}
          </b>
          {leftAttempts <= 1 ? ' · last one' : ''}
        </span>
      ) : null}
      {onDnc ? (
        <span className="cx-dial-chipf warn">
          <Ban aria-hidden="true" />
          On do-not-call
        </span>
      ) : null}
      <span className={`cx-dial-chipf${consentStatus === 'GIVEN' ? ' ok' : ' warn'}`}>
        <ShieldCheck aria-hidden="true" />
        Consent {consentWord}
        {consentDetail ? ` · ${consentDetail}` : ''}
      </span>
      {firstCampaignCard?.previewOnly ? (
        <span className="cx-dial-chipf">
          <Eye aria-hidden="true" />
          Preview only — you place this call
        </span>
      ) : null}
    </div>
  ) : null;

  if (isServerDialedCampaign) {
    return (
      <div className="overflow-hidden rounded-2xl border border-[#d6e5ff] bg-gradient-to-br from-[#f7fbff] via-white to-[#f3f8ff] p-3 shadow-[0_12px_24px_rgba(14,67,145,0.14)]">
        <div className="flex items-center justify-center rounded-xl border border-dashed border-[#c6d9fb] bg-white/70 px-3 py-5 text-center">
          <p className="text-[12px] font-semibold text-[#1f4f8f] sm:text-[13px]">
            Waiting for call to come in
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        fullPage
          ? 'cx-dial-pvstage'
          : 'overflow-hidden rounded-2xl border border-[#d6e5ff] bg-gradient-to-br from-[#f7fbff] via-white to-[#f3f8ff] p-3 shadow-[0_12px_24px_rgba(14,67,145,0.14)]'
      }
    >
      {/* On the campaign call screen this first row is the stage head: the
          person, their number and local time, and the call's state or the
          preview countdown on the right (campaign-call-screen.css). */}
      <div className={fullPage ? 'cx-dial-sh cx-dial-sh-lead' : 'flex items-start gap-3'}>
        <CustomAvatar
          name={contactName}
          size={fullPage ? '48' : '40'}
          showPresence={shouldShowPresence}
          extension={shouldShowPresence ? normalizedPresenceTarget : ''}
          isActivityInfo={false}
        />

        <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={
                fullPage ? 'cx-dial-nm truncate' : 'truncate text-[13px] font-semibold text-[#17385e]'
              }
            >
              {contactName}
            </p>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <p className="truncate text-[12px] text-[#49668f]">{contactNumber}</p>
              {fullPage && company ? <span className="cx-dial-shco">{company}</span> : null}
              {/* The agent has no other way to know it is six in the morning
                  where this person is. Shown only when the number itself fixes
                  the zone - a clock that is confidently an hour out is worse
                  than no clock, so a number we cannot place says nothing. */}
              {contactLocalTime(contactNumber) ? (
                <span
                  className={`shrink-0 text-[11px] font-medium tabular-nums ${
                    isAwkwardHourForContact(contactNumber)
                      ? 'text-amber-700'
                      : 'text-[#8098bb]'
                  }`}
                  title={
                    isAwkwardHourForContact(contactNumber)
                      ? 'Outside 09:00-21:00 where this contact is'
                      : 'Local time where this contact is'
                  }
                >
                  {contactLocalTime(contactNumber)} their time
                </span>
              ) : null}
            </div>
          </div>

          {hasSessionStatus && fullPage ? (
            /* The prototype's call-state chip on the campaign call screen:
               ringing, the talk clock, on hold or ended - in words, read
               from the same session the raw status comes from - with the
               Recording chip beside it while the call is being recorded. */
            <span className="cx-dial-shr">
            {isSessionLive && currentSession?.isRecording ? (
              <span className="cx-dial-recchip" role="status">
                <span className="cx-dial-sdot" aria-hidden="true" />
                Recording
              </span>
            ) : null}
            <span
              className={`cx-dial-state ${
                isSessionLive ? (currentSession?.isOnHold ? 'hold' : 'live') : isSessionOver ? 'over' : 'ring'
              }`}
              role="status"
              title={isSessionLive ? (currentSession?.isOnHold ? 'On hold' : 'Connected') : undefined}
            >
              {isSessionLive ? (
                <>
                  <span className="cx-dial-sdot" aria-hidden="true" />
                  {currentSession?.isOnHold ? 'On hold' : null}
                  <DialpadCallTimer connectedAt={currentSession?.connectedAt} />
                </>
              ) : isSessionOver ? (
                'Call ended'
              ) : (
                <>
                  <PhoneCall aria-hidden="true" />
                  Ringing…
                </>
              )}
            </span>
            </span>
          ) : hasSessionStatus ? (
            <span className="shrink-0 rounded-full border border-ucass-active-bg bg-ucass-active-bg px-2 py-0.5 text-[10px] font-semibold tracking-[0.04em] text-[#1f4f8f]">
              {formattedSessionStatus}
            </span>
          ) : previewTimeSeconds > 0 ? (
            <DialpadCountdownRingTimer
              key={timerKey}
              currentTimeSeconds={previewTimeSeconds}
              referenceTimestampMs={timerReferenceTimestampMs}
              onTimeEnds={handleTimerEnds}
              onTick={fullPage ? handlePreviewTick : onTimerValueChange}
              paused={pauseTimer}
              size="compact"
              className={fullPage ? 'shrink-0 cx-dial-pvclock' : 'shrink-0'}
            />
          ) : null}
        </div>
      </div>

      {/* The customer card under the stage head (prototype .cprof): the
          person again with their company, the chips, and the lead's stored
          record, read-only - the same reader the Contact tab uses. It stays
          during the call too, as the prototype's card does. */}
      {fullPage ? (
        <div className="cx-dial-pvbody">
          <div className="cx-dial-card">
            <div className="cx-dial-cprof">
              <span className="cx-dial-cpav" aria-hidden="true">
                {stageInitials(contactName) || <PhoneCall />}
              </span>
              <div className="min-w-0">
                <p className="cx-dial-nm truncate">{contactName}</p>
                <p className="cx-dial-co2">
                  {company || 'No company on the record'}
                  {firstCampaignCard?.campaignDetail?.campaignName ? (
                    <>
                      {' '}
                      · on <b>{firstCampaignCard.campaignDetail.campaignName}</b>
                    </>
                  ) : null}
                </p>
              </div>
            </div>
            {fullPageChips}
            <div className="cx-dial-cpfields">
              {/* While this lead's call is up the stored row still says
                  "waiting to be called" (it was read before the call); the
                  card says what is true now. */}
              <DialpadCampaignLeadDetails
                lead={
                  hasSessionStatus && !isSessionOver
                    ? { ...firstCampaignCard, requestStatus: 'IN_PROCESS' }
                    : firstCampaignCard
                }
                activeSession={null}
                contact={leadContact}
              />
            </div>
            <p className="cx-dial-cplast">
              <Clock3 aria-hidden="true" />
              <span>
                <b>Last time:</b> {lastTime || 'never called'}
              </span>
            </p>
          </div>
        </div>
      ) : null}

      {!hasSessionStatus && hasAnyAction ? (
        <div
          className={
            fullPage
              ? 'cx-dial-dock'
              : `mt-3 grid ${shouldUseTwoColumns ? 'grid-cols-2' : 'grid-cols-1'} gap-2`
          }
        >
          {fullPage ? (
            <span className="cx-dial-dtxt">
              {previewTimeSeconds > 0 ? (
                previewLeft !== null ? (
                  <>
                    Goes back to the list in{' '}
                    <b className="cx-dial-mono">
                      {Math.floor(previewLeft / 60)}:{String(previewLeft % 60).padStart(2, '0')}
                    </b>{' '}
                    — call or skip before then.
                  </>
                ) : (
                  'Goes back to the list when the timer runs out — call or skip before then.'
                )
              ) : (
                'You place this call.'
              )}
            </span>
          ) : null}
          {hasCallAction ? (
            <button
              type="button"
              onClick={onCall}
              disabled={!canCall}
              title={
                fullPage && !canCall
                  ? firstCampaignCard?.contactNumber?.trim()
                    ? 'Your phone line is not connected yet'
                    : 'This lead has no number to call'
                  : undefined
              }
              className={
                fullPage
                  ? 'cx-dial-dbtn go'
                  : 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white transition hover:bg-[#1856c0] disabled:cursor-not-allowed disabled:bg-[#a7bce3]'
              }
            >
              <PhoneCall className="h-3.5 w-3.5" />
              {fullPage ? 'Call now' : 'Call'}
            </button>
          ) : null}

          {hasSkipAction ? (
            <button
              type="button"
              onClick={() => {
                /* When the campaign wants a reason, ask before letting go of the lead. */
                /* Ask on the right, where there is room for a sentence. The
                   card only raises the question; the panel decides what the
                   agent picked and hands it straight back to onSkip.

                   That panel only exists in the MAXI dialer, and nothing used
                   to open it: pressed from the floating dialer, Skip set the
                   request and then nothing appeared at all, which is why the
                   owner could not skip a record on 13 Sep even though the
                   campaign's Configuration tab said skipping was allowed.
                   Open the side the question is asked on before asking it. */
                openDialpad('maxi');
                setCampaignSkipRequest({
                  campaignNumberId: String(firstCampaignCard?._id || '').trim(),
                  contactName,
                  contactNumber,
                  contactId: String(firstCampaignCard?.contactId || '').trim() || undefined,
                  campaignId: String(
                    activeCampaign?._id || firstCampaignCard?.campaignId || '',
                  ).trim(),
                  campaignName: String(
                    activeCampaign?.name ||
                      firstCampaignCard?.campaignDetail?.campaignName ||
                      '',
                  ).trim(),
                  campaignType: normalizedDialMethod,
                  reasons: skipReasons,
                  dispositions: agentDispositions,
                  onConfirm: ({ dispositionId, dispositionName, note }) =>
                    onSkip('SKIPPED', {
                      isManual: true,
                      ...(dispositionId ? { dispositionId, dispositionName } : {}),
                      ...(note ? { note } : {}),
                    }),
                });
              }}
              disabled={!canSkip || isSkipLoading}
              className={
                fullPage
                  ? 'cx-dial-dbtn ghost'
                  : 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#cbdcff] bg-white px-3 text-[12px] font-semibold text-[#23456f] transition hover:bg-[#f3f7ff] disabled:cursor-not-allowed disabled:opacity-60'
              }
            >
              {isSkipLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <SkipForward className="h-3.5 w-3.5" />
              )}
              {isSkipLoading ? 'Skipping' : fullPage ? 'Skip…' : 'Skip'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default DialpadCampaignContactCard;
