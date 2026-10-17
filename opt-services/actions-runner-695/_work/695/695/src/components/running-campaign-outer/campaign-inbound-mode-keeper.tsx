import { useEffect, useRef } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import { setProtectedFlagState, useInboundModeMemory } from '@/hooks/use-campaign-inbound-mode';
import {
  RENEW_EVERY_MS,
  effectiveMode,
  flagStateOfError,
  sessionWriteFor,
  type SessionWrite,
} from '@/lib/campaign-inbound-mode';
import { setCampaignSessionMode } from '@/services/api';

/* Keeps the switch's Protected flag in step with this tab's campaign session
   (src/lib/campaign-inbound-mode.ts). Mounted once on every signed-in page,
   beside the auto-joiner, and draws nothing.

   - Joined in Protected: set the flag, and renew it while the session lasts.
     The server stamps a 15-minute expiry, so a closed browser lapses by itself.
   - Changed to Blended, switched campaign, or left: lift what this tab set.
   - A tab that never joined sends nothing, so it cannot undo another window's
     session. */
const CampaignInboundModeKeeper = () => {
  const { joinedCampaignId, activeCampaign } = useDialpad();
  const { userUuid, memory } = useInboundModeMemory();
  const sentRef = useRef<SessionWrite | null>(null);

  const joinedId = String(joinedCampaignId || '').trim() || null;
  const campaign =
    joinedId && String(activeCampaign?._id || '').trim() === joinedId ? activeCampaign : { _id: joinedId };
  const mode = effectiveMode(campaign, memory);

  useEffect(() => {
    if (!userUuid) return;
    const write = sessionWriteFor({ joinedCampaignId: joinedId, mode, previous: sentRef.current });
    if (!write) return;
    sentRef.current = write.mode === 'off' ? null : write;
    if (write.mode === 'off') setProtectedFlagState('idle');
    setCampaignSessionMode({ mode: write.mode, campaign_id: write.campaignId })
      .then(() => {
        if (write.mode === 'protected') setProtectedFlagState('on');
      })
      .catch((error: any) => {
        if (write.mode === 'protected') setProtectedFlagState(flagStateOfError(error?.response?.status));
      });
  }, [joinedId, mode, userUuid]);

  /* Renewal: the same write again, on a timer, while Protected. A failed or
     missing endpoint is tried again on the next tick - the server script may
     be installed while the agent works. */
  useEffect(() => {
    if (!joinedId || mode !== 'protected') return undefined;
    const id = window.setInterval(() => {
      setCampaignSessionMode({ mode: 'protected', campaign_id: joinedId })
        .then(() => setProtectedFlagState('on'))
        .catch((error: any) => setProtectedFlagState(flagStateOfError(error?.response?.status)));
    }, RENEW_EVERY_MS);
    return () => window.clearInterval(id);
  }, [joinedId, mode]);

  return null;
};

export default CampaignInboundModeKeeper;
