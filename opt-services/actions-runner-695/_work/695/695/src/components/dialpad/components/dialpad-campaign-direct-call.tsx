import { useMemo } from 'react';
import { Info, Pause, Phone, PhoneIncoming, PhoneOff } from 'lucide-react';
import { useDialpad } from '@/hooks/use-dialpad';
import { useCampaignInboundMode } from '@/hooks/use-campaign-inbound-mode';
import { directCallBanner, type CallLike } from '@/lib/campaign-direct-call';
import { isCampaignCallSession } from '../campaign-lead-identity';

/* The campaign screen's line about a call to the agent's own number (Blended
   mode, prototype round 19). The call itself is answered, held and ended on
   the screen below exactly as before; this only says what it means for the
   campaign. Rules and wording: src/lib/campaign-direct-call.ts. */

export const useDirectCallBanner = () => {
  const { sessions, activeCampaign, joinedCampaignId } = useDialpad();
  const { mode, flag } = useCampaignInboundMode(activeCampaign);
  return useMemo(() => {
    if (!String(joinedCampaignId || '').trim()) return null;
    const calls: CallLike[] = Object.values(sessions || {}).map((session: any) => ({
      id: String(session?.id || ''),
      status: String(session?.status || ''),
      direction: String(session?.direction || ''),
      kind: isCampaignCallSession(session)
        ? 'campaign'
        : String(session?.queueMetaData?.id || '').trim()
          ? 'queue'
          : 'direct',
      who: String(session?.remoteName || '').trim() || String(session?.remoteNumber || '').trim(),
    }));
    return directCallBanner({
      calls,
      campaignName: String(activeCampaign?.name || activeCampaign?.campaignName || ''),
      mode,
      flag,
    });
  }, [activeCampaign, flag, joinedCampaignId, mode, sessions]);
};

const ICON = { ringing: PhoneIncoming, waiting: Phone, live: Pause } as const;

const DialpadCampaignDirectCall = ({ banner }: { banner: NonNullable<ReturnType<typeof useDirectCallBanner>> }) => {
  const { answerCall, endCall } = useDialpad();
  const Icon = ICON[banner.state];
  return (
    <div className={`cx-dial-direct ${banner.state}`} role="group" aria-label="Call to your own number">
      <Icon aria-hidden="true" />
      <div className="cx-dial-direct-tx">
        <b>{banner.title}</b>
        <span>{banner.detail}</span>
        {banner.note ? (
          <span className="cx-dial-direct-note">
            <Info aria-hidden="true" />
            {banner.note}
          </span>
        ) : null}
      </div>
      {/* The prototype's Accept / Decline sit on the line itself, so the
          call is answered without looking for it below the lead's card.
          Decline sends the caller where the person's own rules say. */}
      {banner.state === 'ringing' ? (
        <div className="cx-dial-direct-acts">
          <button type="button" className="cx-dial-dbtn go sm" onClick={() => answerCall(banner.callId)}>
            <Phone aria-hidden="true" />
            Accept
          </button>
          <button type="button" className="cx-dial-dbtn ghost sm" onClick={() => endCall(banner.callId)}>
            <PhoneOff aria-hidden="true" />
            Decline
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default DialpadCampaignDirectCall;
