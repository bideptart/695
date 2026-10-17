import { ChevronLeft, Megaphone } from 'lucide-react';
import { browserTimeZone, useAgentDay } from '@/hooks/use-agent-day';
import { useUser } from '@/hooks/use-user';
import { campaignWindow } from '@/lib/campaign-window';
import { dialModeOf } from '@/lib/campaign-role';
import DialpadCampaignModeBadge from './dialpad-campaign-mode-badge';
import { useInboundOfferLog, useInboundOfferTracker } from '@/hooks/use-inbound-offer-log';
import { setOfferStyle, useOfferStyle } from '@/hooks/use-offer-style';

/**
 * The bar across the top of the full-page campaign call screen: the way back
 * to My campaigns, which campaign this is and how it dials, and the agent's
 * own figures for today.
 *
 * Presentation only. The back button is the screen's existing Close (it calls
 * the same handler); it is refused while a call or its wrap-up is on screen,
 * with the reason as its tooltip, because closing then hid the call entirely.
 *
 * The figures are the prototype's: Skipped (Preview only), Handled, Reached
 * and Talk time - the agent's own, today, on THIS campaign. They are the
 * agent-day "preview" figures (campaign-api, scoped to the agent by the
 * server), which count per campaign: leads skipped by the agent, calls
 * placed, calls that connected and their talk time. Refreshed every minute
 * while no call is on screen; during a call the last answer stays.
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

const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const DialpadCampaignCallHead = ({
  campaign,
  onBack,
  backReason = '',
  refreshStats = true,
}: DialpadCampaignCallHeadProps) => {
  const { user } = useUser();
  const myUuid = String((user as any)?.uuid || (user as any)?.user_info?.uuid || '');
  const campaignId = String(campaign?._id || '').trim();
  const timeZone = browserTimeZone();
  const today = todayIn(timeZone);
  const day = useAgentDay(
    'preview',
    { date_from: today, date_to: today, timezone: timeZone, campaign_id: campaignId || undefined },
    { enabled: Boolean(campaignId), refetchInterval: refreshStats ? 60 * 1000 : undefined },
  );
  /* One row per campaign and person; the server scopes an agent to their own
     day, and the rows are summed for this person and this campaign only. */
  const mine = day.rows.filter(
    (row) =>
      (!myUuid || !row?.user_uuid || String(row.user_uuid) === myUuid) &&
      (!row?.campaign_id || String(row.campaign_id) === campaignId),
  );
  const sum = (key: string) => mine.reduce((total, row) => total + (Number(row?.[key]) || 0), 0);

  const name = String(campaign?.campaignName || campaign?.name || '').trim() || 'Campaign';
  const mode = dialModeOf(campaign?.dialMethod || campaign?.campaignType);
  /* Inbound: offers that ended unanswered on this session (prototype round
     20). Watched here because this bar is on screen for the whole session. */
  useInboundOfferTracker(mode === 'Inbound');
  const offerLog = useInboundOfferLog();
  const offerStyle = useOfferStyle();
  /* "Open 09:00-18:00." / "Closed on Sundays." - the campaign's own hours,
     read by the same rule the dialler uses to decide whether it may call. */
  const hours = campaign ? campaignWindow(campaign).reason.replace(/\.$/, '') : '';

  /* Nothing recorded today is a real zero once the answer is in; before it,
     and when it could not be read, the figure says so in words. */
  const figure = (value: string) =>
    day.isError ? 'Not available' : day.isPending && !day.rows.length ? 'Loading' : value;
  const stats: Array<{ label: string; value: string; title: string }> = [
    ...(mode === 'Preview'
      ? [
          {
            label: 'Skipped',
            value: figure(String(sum('skipped_by_agent'))),
            title: 'People you skipped today on this campaign',
          },
        ]
      : []),
    ...(mode === 'Inbound'
      ? [
          {
            label: 'Missed',
            value: String(offerLog.missed),
            title: 'Callers offered to you this session that you missed or declined',
          },
        ]
      : []),
    {
      label: 'Handled',
      value: figure(String(mode === 'Preview' ? sum('dialled') : sum('connected_calls'))),
      title:
        mode === 'Preview'
          ? 'People you called today on this campaign'
          : 'Calls put through to you today on this campaign',
    },
    {
      label: 'Reached',
      value: figure(String(sum('connected_calls'))),
      title: 'Calls that connected today on this campaign',
    },
    {
      label: 'Talk time',
      value: figure(clockText(sum('talk_seconds'))),
      title: 'Your talk time today on this campaign',
    },
  ];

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
        <ChevronLeft aria-hidden="true" />
        <span>My campaigns</span>
      </button>

      <div className="cx-dial-title">
        <span className="cx-dial-tile" aria-hidden="true">
          <Megaphone />
        </span>
        <div className="min-w-0">
          <div className="cx-dial-titlename">
            <b title={name}>{name}</b>
            {campaign ? <DialpadCampaignModeBadge campaign={campaign} /> : null}
          </div>
          <span>
            <em className="cx-dial-modehi">{mode} dialler</em>
            {hours ? ` · ${hours}` : ''}
          </span>
        </div>
      </div>

      {mode === 'Inbound' ? (
        /* How a caller is offered (prototype round 22): in the middle of the
           screen, or as a pop-up so the waiting room stays in view. */
        <div className="cx-dial-ofseg" role="group" aria-label="How an incoming caller is offered to you">
          <button type="button" aria-pressed={offerStyle === 'inline'} onClick={() => setOfferStyle('inline')}>
            On screen
          </button>
          <button type="button" aria-pressed={offerStyle === 'popup'} onClick={() => setOfferStyle('popup')}>
            Pop-up
          </button>
        </div>
      ) : null}

      <div className="cx-dial-stats" aria-label="Your figures today on this campaign">
        {stats.map((stat) => (
          <div key={stat.label} title={stat.title}>
            <b>{stat.value}</b>
            <span>{stat.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default DialpadCampaignCallHead;
