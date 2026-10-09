import { ArrowLeft, Megaphone } from 'lucide-react';
import { useAgentDayToday } from '@/hooks/use-agent-day';
import { useUser } from '@/hooks/use-user';
import { campaignWindow } from '@/lib/campaign-window';
import { dialModeOf } from '@/lib/campaign-role';

/**
 * The bar across the top of the full-page campaign call screen: the way back
 * to My campaigns, which campaign this is and how it dials, and the agent's
 * own figures for today.
 *
 * Presentation only. The back button is the screen's existing Close (it calls
 * the same handler); it is refused while a call or its wrap-up is on screen,
 * with the reason as its tooltip, because closing then hid the call entirely.
 *
 * The figures are the agent-day summary the idle pane already reads, under the
 * same query key, and only fetched while that pane is the one on screen - so
 * this bar adds no request of its own. During a call it shows the last answer.
 */

type DialpadCampaignCallHeadProps = {
  campaign: any;
  onBack: () => void;
  /** Non-empty: the back button is refused, and this says why. */
  backReason?: string;
  /** Whether the day's figures may be refreshed right now (no call on screen). */
  refreshStats?: boolean;
};

const clockText = (seconds: unknown): string => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const DialpadCampaignCallHead = ({
  campaign,
  onBack,
  backReason = '',
  refreshStats = true,
}: DialpadCampaignCallHeadProps) => {
  const { user } = useUser();
  const day = useAgentDayToday(refreshStats);
  const myUuid = String((user as any)?.uuid || (user as any)?.user_info?.uuid || '');
  const today = myUuid ? day.byUser?.[myUuid] : null;

  const name = String(campaign?.campaignName || campaign?.name || '').trim() || 'Campaign';
  const mode = dialModeOf(campaign?.dialMethod || campaign?.campaignType);
  /* "Open 09:00-18:00." / "Closed on Sundays." - the campaign's own hours,
     read by the same rule the dialler uses to decide whether it may call. */
  const hours = campaign ? campaignWindow(campaign).reason.replace(/\.$/, '') : '';

  const figure = (value: string) =>
    today ? value : day.isError ? 'Not available' : day.isPending ? 'Loading' : 'None yet';

  return (
    <div className="cx-dial-headrow">
      <button
        type="button"
        className="cx-dial-back"
        onClick={onBack}
        disabled={Boolean(backReason)}
        title={backReason || 'Back to My campaigns'}
        aria-label="Back to My campaigns"
      >
        <ArrowLeft aria-hidden="true" />
        <span>My campaigns</span>
      </button>

      <div className="cx-dial-title">
        <span className="cx-dial-tile" aria-hidden="true">
          <Megaphone />
        </span>
        <div className="min-w-0">
          <b title={name}>{name}</b>
          <span>
            <em className="cx-dial-modehi">{mode} dialler</em>
            {hours ? ` · ${hours}` : ''}
          </span>
        </div>
      </div>

      <div className="cx-dial-stats" aria-label="Your figures today">
        <div>
          <b>{figure(String(Number(today?.connected_calls) || 0))}</b>
          <span>Reached today</span>
        </div>
        <div>
          <b>{figure(clockText(today?.on_call_s))}</b>
          <span>Talk time</span>
        </div>
        <div>
          <b>{figure(clockText(today?.on_duty_s))}</b>
          <span>On duty</span>
        </div>
      </div>
    </div>
  );
};

export default DialpadCampaignCallHead;
