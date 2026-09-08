import { useDialpad } from '@/hooks/use-dialpad';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import CustomAvatar from '@/components/custom/custom-avatar';
import { isExtensionDialTarget, normalizeDialTargetUserPart } from '@/lib/extension-utility';
import { Loader2, PhoneCall, SkipForward, X } from 'lucide-react';
import { useState } from 'react';
import DialpadCountdownRingTimer from './dialpad-countdown-ring-timer';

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
    options?: { isManual?: boolean; dispositionId?: string; dispositionName?: string },
  ) => void;
  /* Reasons the campaign asks for on a skip. Empty means skip straight away. */
  skipReasons?: SkipReason[];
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
  pauseTimer = false,
}: DialpadCampaignContactCardProps) => {
  const [askingSkipReason, setAskingSkipReason] = useState(false);
  console.log('🚀 ~ DialpadCampaignContactCard ~ firstCampaignCard:', firstCampaignCard);
  const { sessions, activeSessionId, activeCampaign } = useDialpad();
  console.log('🚀 ~ DialpadCampaignContactCard ~ activeCampaign:', activeCampaign);
  const currentSession = activeSessionId ? sessions?.[activeSessionId] : null;
  console.log('DialpadCampaignContactCard currentSession:', currentSession);
  const dialMethodValue =
    `${activeCampaign?.dialMethod || activeCampaign?.campaignType || ''}`.trim() ||
    firstCampaignCard?.campaignDetail?.campaignType?.trim() ||
    '';
  const normalizedDialMethod = dialMethodValue.toUpperCase();
  const isPredictiveDialMethod = isServerDialed(normalizedDialMethod);

  const sessionStatus = `${currentSession?.status || ''}`.trim();
  console.log('🚀 ~ DialpadCampaignContactCard ~ sessionStatus:', sessionStatus);
  const hasSessionStatus = Boolean(sessionStatus);
  const formattedSessionStatus = sessionStatus.replace(/_/g, ' ').toUpperCase();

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
    if (previewTimeoutAction === 'DIAL' && canCall) {
      onCall();
      return;
    }
    onSkip('NOT_DIALED');
  };

  /* A preview-only lead always gets a Call button, whatever the campaign does
     with everything else. */
  const hasCallAction = showCallButton || Boolean(firstCampaignCard?.previewOnly);
  const hasSkipAction = allowSkipping;
  const hasAnyAction = hasCallAction || hasSkipAction;
  const shouldUseTwoColumns = hasCallAction && hasSkipAction;

  if (isPredictiveDialMethod) {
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
    <div className="overflow-hidden rounded-2xl border border-[#d6e5ff] bg-gradient-to-br from-[#f7fbff] via-white to-[#f3f8ff] p-3 shadow-[0_12px_24px_rgba(14,67,145,0.14)]">
      <div className="flex items-start gap-3">
        <CustomAvatar
          name={contactName}
          size="40"
          showPresence={shouldShowPresence}
          extension={shouldShowPresence ? normalizedPresenceTarget : ''}
          isActivityInfo={false}
        />

        <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[#17385e]">{contactName}</p>
            <p className="truncate text-[12px] text-[#49668f]">{contactNumber}</p>
          </div>

          {hasSessionStatus ? (
            <span className="shrink-0 rounded-full border border-ucass-active-bg bg-ucass-active-bg px-2 py-0.5 text-[10px] font-semibold tracking-[0.04em] text-[#1f4f8f]">
              {formattedSessionStatus}
            </span>
          ) : previewTimeSeconds > 0 ? (
            <DialpadCountdownRingTimer
              key={timerKey}
              currentTimeSeconds={previewTimeSeconds}
              referenceTimestampMs={timerReferenceTimestampMs}
              onTimeEnds={handleTimerEnds}
              onTick={onTimerValueChange}
              paused={pauseTimer}
              size="compact"
              className="shrink-0"
            />
          ) : null}
        </div>
      </div>

      {!hasSessionStatus && hasAnyAction ? (
        <div className={`mt-3 grid ${shouldUseTwoColumns ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
          {hasCallAction ? (
            <button
              type="button"
              onClick={onCall}
              disabled={!canCall}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white transition hover:bg-[#1856c0] disabled:cursor-not-allowed disabled:bg-[#a7bce3]"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Call
            </button>
          ) : null}

          {hasSkipAction ? (
            <button
              type="button"
              onClick={() => {
                /* When the campaign wants a reason, ask before letting go of the lead. */
                if (skipReasons.length) {
                  setAskingSkipReason(true);
                  return;
                }
                onSkip('SKIPPED', { isManual: true });
              }}
              disabled={!canSkip || isSkipLoading}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#cbdcff] bg-white px-3 text-[12px] font-semibold text-[#23456f] transition hover:bg-[#f3f7ff] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSkipLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <SkipForward className="h-3.5 w-3.5" />
              )}
              {isSkipLoading ? 'Skipping' : 'Skip'}
            </button>
          ) : null}
        </div>
      ) : null}

      {askingSkipReason && skipReasons.length ? (
        <div className="mt-2 rounded-lg border border-[#e3e8f2] bg-[#f8fafd] p-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#23456f]">Why are you skipping?</span>
            <button
              type="button"
              aria-label="Cancel skip"
              className="rounded p-0.5 text-[#6b7a90] hover:bg-white"
              onClick={() => setAskingSkipReason(false)}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {skipReasons.map((reason) => (
              <button
                key={reason._id}
                type="button"
                disabled={!canSkip || isSkipLoading}
                className="rounded-md border border-[#cbdcff] bg-white px-2 py-1 text-[11px] font-medium text-[#23456f] hover:bg-[#eef4ff] disabled:opacity-60"
                onClick={() => {
                  setAskingSkipReason(false);
                  onSkip('SKIPPED', {
                    isManual: true,
                    dispositionId: reason._id,
                    dispositionName: reason.name,
                  });
                }}
              >
                {reason.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default DialpadCampaignContactCard;
