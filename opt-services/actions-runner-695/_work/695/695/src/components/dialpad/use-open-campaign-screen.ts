import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import {
  CAMPAIGN_SCREEN_PATH,
  campaignScreenFor,
  isCampaignScreenPath,
  ringsOnCampaignScreen,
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
 *
 * `ring` is the ringing side (owner, 21 Oct 2026): a call into the campaign
 * this tab has joined opens the campaign screen while it still rings, so it
 * is offered on the full page; anything else (no join, another campaign, an
 * agent already on a call) is left to the pop-up and returns false.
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

  const ring = useCallback(
    (session: DialpadSession | null | undefined, otherCallLive: boolean): boolean => {
      if (
        !ringsOnCampaignScreen({
          call: inboundCampaignCallOfSession(session),
          sessionCampaignId: session?.campaignMetaData?.id,
          joinedCampaignId,
          otherCallLive,
        })
      )
        return false;
      if (!isCampaignScreenPath(location.pathname)) navigate(CAMPAIGN_SCREEN_PATH);
      openDialpad('maxi');
      return true;
    },
    [joinedCampaignId, location.pathname, navigate, openDialpad],
  );

  return { decide, open, ring };
};
