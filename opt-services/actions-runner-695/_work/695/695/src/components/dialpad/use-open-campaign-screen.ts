import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import {
  CAMPAIGN_SCREEN_PATH,
  campaignScreenFor,
  isCampaignScreenPath,
  type CampaignScreenDecision,
} from '@/lib/inbound-lead-screen';

/**
 * Take a joined Inbound campaign's lead call to the full-page campaign
 * screen (owner, 20 Oct 2026): Campaigns › My campaigns, the dialer at full
 * size - the way the workspace's "Open dialer" opens it - instead of the
 * on-call bar and /phone that an ordinary call gets.
 *
 * `decide` says whether a session is such a call (lib/inbound-lead-screen.ts);
 * `open` acts on it and returns false, doing nothing, for any other call. A
 * tab that has forgotten its join (a reload) gets it back from the call's
 * campaign, as "Open dialer" does; when that campaign has not loaded yet the
 * workspace restores it from the roster on arrival.
 */
export const useOpenCampaignScreen = () => {
  const { joinedCampaignId, setJoinedCampaignId, setActiveCampaign, openDialpad } = useDialpad();
  const navigate = useNavigate();
  const location = useLocation();

  const decide = useCallback(
    (session: DialpadSession | null | undefined): CampaignScreenDecision =>
      campaignScreenFor({
        call: inboundCampaignCallOfSession(session),
        sessionCampaignId: session?.campaignMetaData?.id,
        joinedCampaignId,
      }),
    [joinedCampaignId],
  );

  const open = useCallback(
    (session: DialpadSession | null | undefined): boolean => {
      const decision = decide(session);
      if (!decision.open) return false;
      if (decision.restoreJoin) {
        const campaign: any = session?.campaignMetaData?.response;
        if (campaign && String(campaign?._id || '').trim() === decision.campaignId) {
          setJoinedCampaignId(decision.campaignId);
          setActiveCampaign({
            ...campaign,
            selectedCallerId: Array.isArray(campaign?.callerId) ? (campaign.callerId[0] ?? null) : null,
          });
        }
      }
      if (!isCampaignScreenPath(location.pathname)) navigate(CAMPAIGN_SCREEN_PATH);
      openDialpad('maxi');
      return true;
    },
    [decide, location.pathname, navigate, openDialpad, setActiveCampaign, setJoinedCampaignId],
  );

  return { decide, open };
};
