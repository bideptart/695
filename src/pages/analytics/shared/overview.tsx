import { useContext, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ic, type McmIconName } from '@/components/mcm/icons';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { SocketEvents } from '@/context/socket-events-context';
import { useCallStats } from '@/hooks/use-call-stats';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useMyPresence } from '@/hooks/use-my-presence';
import { useUser } from '@/hooks/use-user';
import { describeDuty, dutyTone } from '@/lib/agent-duty';
import { isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { buildAttentionItems, type AttentionItem } from '@/pages/dashboard/home/attention';
import { fetchPhone, getCallQueueInvolvements } from '@/services/api';
import { useAnalyticsAccess } from '../access';
import { ANALYTICS_ITEMS, ITEM_BY_ID, PRODUCTS, type ProductKey } from '../nav';
import { fmtN, fmtP, mmss } from '../kit/format';
import { EmptyState, Pill, PageHead, Panel } from '../kit/ui';

/**
 * Overview: a summary only. One health line, one card per product the person
 * can see, what needs attention, and the way into the Library. Every figure is
 * read from the feeds the product already runs (call log, live queue feed, AI
 * wallboard socket); a card whose feed is not there says so instead of
 * showing a number. Agents get "My day" instead, with only their own figures.
 */

const TODAY = handleDate('Today');
const KPI_POLL = 30000;

type Fig = { label: string; value: ReactNode; tone?: 'warn' | 'crit' | 'good' };

const Card = ({
  product,
  to,
  figs,
  note,
}: {
  product: ProductKey;
  to: string;
  figs: Fig[];
  note?: ReactNode;
}) => {
  const p = PRODUCTS.find((x) => x.key === product)!;
  return (
    <Link to={to} className="ab-ov-prod">
      <span className="ab-ov-ph">
        <span className={`ab-ptag ${p.key}`}>
          <Ic n={p.icon} size={12} />
          {p.label} · {p.tag}
        </span>
        <span className="ab-ov-open">
          Open <Ic n="chev" size={12} />
        </span>
      </span>
      <span className="ab-ov-f">
        {figs.map((f) => (
          <span key={f.label}>
            <small>{f.label}</small>
            <b className={f.tone || ''}>{f.value}</b>
          </span>
        ))}
      </span>
      {note ? <span className="ab-ov-note">{note}</span> : null}
    </Link>
  );
};

const AttentionList = ({ items }: { items: AttentionItem[] }) => (
  <div className="ab-ov-att">
    {items.slice(0, 6).map((a) => (
      <Link key={a.id} to={a.action.to}>
        <span className={`ab-ov-attic ${a.level}`}>
          <Ic n={a.icon} size={14} />
        </span>
        <span>
          <b>{a.title}</b>
          <small>{a.detail}</small>
        </span>
        <span className="ab-ov-go">{a.action.label}</span>
      </Link>
    ))}
  </div>
);

/** First page of a product this person may open, in menu order. */
const useFirstPage = () => {
  const { levelOf } = useAnalyticsAccess();
  return (product: ProductKey) => ANALYTICS_ITEMS.find((i) => i.product === product && levelOf(i) !== 'none')?.path;
};

const OverviewPage = () => {
  const { isAgent } = useAnalyticsAccess();
  return isAgent ? <MyDay /> : <CompanyOverview />;
};

/* ---------- admins, location and group managers ---------- */

const CompanyOverview = () => {
  const { productOn, levelOf } = useAnalyticsAccess();
  const firstPage = useFirstPage();

  const phoneOn = productOn('phone') && Boolean(firstPage('phone'));
  const ccOn = productOn('cc') && levelOf(ITEM_BY_ID['cc-queues-live']) !== 'none';
  const captainOn = productOn('captain') && Boolean(firstPage('captain'));

  /* Both hooks share their cache with Home and Performance, so opening
     Overview after them costs no extra request. */
  const calls = useCallStats(TODAY);
  const live = useLiveContactCentre(TODAY, { enabled: ccOn });
  const { data: voicemails } = useQuery({
    queryKey: ['analyticsOverviewVoicemails', TODAY.from, TODAY.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: TODAY.from, to: TODAY.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) =>
      Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: KPI_POLL,
    enabled: phoneOn,
  });

  const attention = useMemo(
    () =>
      ccOn
        ? buildAttentionItems({
            queues: live.queues,
            activeQueueCalls: live.activeQueueCalls,
            waitingCalls: live.waitingCalls,
            longestWaitSecs: live.longestWaitSecs,
            liveSlaByName: live.liveSlaByName,
            usersOnlineStatus: live.usersOnlineStatus,
            onlineAgentsCount: live.onlineAgentsCount,
          })
        : [],
    [ccOn, live],
  );
  const crit = attention.filter((a) => a.level === 'crit').length;

  /* Captain: the AI wallboard feed the socket already carries. */
  const { campaignAiLiveCallData, liveCalls } = useContext(SocketEvents);
  const ai = campaignAiLiveCallData?.data?.result;
  const aiLiveNow = Array.isArray(liveCalls)
    ? liveCalls.filter((c: any) => String(c?.call_type || '').toLowerCase() === 'ai').length
    : 0;
  const aiFigs: Fig[] = [{ label: 'AI calls live now', value: fmtN(aiLiveNow) }];
  if (typeof ai?.total_ai_calls === 'number') aiFigs.push({ label: 'AI calls today', value: fmtN(ai.total_ai_calls) });
  if (typeof ai?.ai_containment_percent === 'number')
    aiFigs.push({ label: 'Solved by AI', value: fmtP(ai.ai_containment_percent, 0) });

  const sl = live.serviceLevel;
  const slGoal = sl.targetPercent;
  const slTone = sl.percent == null || slGoal == null ? undefined : sl.percent >= slGoal ? 'good' : sl.percent >= slGoal - 8 ? 'warn' : 'crit';

  const anyProduct = phoneOn || ccOn || captainOn;

  return (
    <div className="ab-page">
      <PageHead title="Overview" sub="Today so far, with what needs attention. Open a product to see the detail." />

      {ccOn ? (
        <div className={`ab-ov-banner ${crit ? 'crit' : attention.length ? 'warn' : 'good'}`}>
          <span className="ab-ov-ic">
            <Ic n={attention.length ? 'alert' : 'check'} size={18} />
          </span>
          <span className="ab-ov-bt">
            <b>
              {attention.length === 0
                ? 'Nothing needs attention right now'
                : `${attention.length} ${attention.length === 1 ? 'thing needs' : 'things need'} attention`}
            </b>
            <span>
              {attention.length === 0
                ? 'Every queue is within its goals and nobody is waiting too long.'
                : crit
                  ? `${crit} urgent. The most urgent is listed first below.`
                  : 'None is urgent yet.'}
            </span>
          </span>
        </div>
      ) : null}

      {!anyProduct ? (
        <EmptyState title="Nothing to show yet" icon="chart">
          Your role or your company’s plan does not include a product with live figures.
        </EmptyState>
      ) : (
        <div className="ab-ov-prods">
          {phoneOn ? (
            <Card
              product="phone"
              to={firstPage('phone')!}
              figs={[
                { label: 'Calls today', value: fmtN(calls.totalCalls) },
                { label: 'Missed', value: fmtN(calls.missedCalls), tone: calls.missedCalls > 0 ? 'warn' : undefined },
                { label: 'Voicemails', value: voicemails === undefined ? 'Loading' : fmtN(voicemails) },
              ]}
              note={calls.isPending ? 'Loading today’s calls' : undefined}
            />
          ) : null}
          {ccOn ? (
            <Card
              product="cc"
              to={firstPage('cc')!}
              figs={[
                {
                  label: 'Service level',
                  value: fmtP(sl.percent, 0, 'No calls yet'),
                  tone: slTone,
                },
                { label: 'Abandon rate', value: fmtP(live.abandonRate, 1, 'No calls yet') },
                {
                  label: 'Waiting now',
                  value: fmtN(live.waitingCalls.length),
                  tone: live.waitingCalls.length > 0 ? 'warn' : undefined,
                },
              ]}
              note={
                sl.source === 'call-log' && live.isCdrSampled
                  ? `Service level counted from the latest ${fmtN(calls.sampledRowCount)} calls today`
                  : sl.targetPercent != null
                    ? `Service level goal ${sl.targetPercent}%`
                    : undefined
              }
            />
          ) : null}
          {captainOn ? (
            <Card
              product="captain"
              to={firstPage('captain')!}
              figs={aiFigs}
              note={
                typeof ai?.total_ai_calls === 'number'
                  ? undefined
                  : 'Today’s totals appear once the AI board has reported. Open it to load them.'
              }
            />
          ) : null}
        </div>
      )}

      {/* As the prototype: what needs attention beside the way into the Library. */}
      <div className={ccOn ? 'ab-ov-grid' : 'ab-ov-grid one'}>
        {ccOn ? (
          <Panel
            title="Needs attention"
            right={<Pill tone={attention.length ? (crit ? 'crit' : 'warn') : 'good'}>{attention.length} {attention.length === 1 ? 'item' : 'items'}</Pill>}
          >
            {attention.length ? <AttentionList items={attention} /> : <p className="ab-muted">Nothing needs attention right now.</p>}
          </Panel>
        ) : null}
        <Shortcuts />
      </div>
    </div>
  );
};

const Shortcuts = () => {
  const { levelOf } = useAnalyticsAccess();
  const ids = ['lib-all', 'lib-scheduled', 'set-definitions'];
  const links = ids.map((id) => ITEM_BY_ID[id]).filter((i) => i && levelOf(i) !== 'none');
  if (!links.length) return null;
  return (
    <Panel title="Shortcuts">
      <div className="ab-ov-short">
        {links.map((i) => (
          <Link key={i.id} to={i.path} className="ab-chip">
            <Ic n={i.icon} size={12} />
            {i.label}
          </Link>
        ))}
      </div>
    </Panel>
  );
};

/* ---------- agents: My day ---------- */

const MyDay = () => {
  const { productOn, levelOf } = useAnalyticsAccess();
  const { user } = useUser();
  const ccOn = productOn('cc') && levelOf(ITEM_BY_ID['cc-queues-live']) !== 'none';
  const phoneOn = levelOf(ITEM_BY_ID['phone-history']) !== 'none';

  const presence = useMyPresence();
  const { mine: myDuty } = useAgentDuty();
  /* The server cuts the call log to this person, so these are their own calls. */
  const calls = useCallStats(TODAY);
  const live = useLiveContactCentre(TODAY, { enabled: ccOn });

  const { data: voicemails } = useQuery({
    queryKey: ['analyticsMyDayVoicemails', TODAY.from, TODAY.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: TODAY.from, to: TODAY.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) =>
      Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: KPI_POLL,
    enabled: phoneOn,
  });

  /* The queues this person belongs to - same cached read the work list uses. */
  const involvement = useQuery({
    queryKey: ['agent-work-list', 'queue-involvement'],
    queryFn: () => getCallQueueInvolvements({}),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: ccOn,
  });
  const myQueues = useMemo(() => {
    const payload: any = involvement.data;
    const rows: any[] =
      payload?.data?.data?.rows || payload?.data?.data || payload?.data?.result || payload?.data || [];
    return (Array.isArray(rows) ? rows : [])
      .map((r: any) => ({ id: String(r?.uuid || r?._id || '').trim(), name: String(r?.name || '').trim() }))
      .filter((q) => q.id);
  }, [involvement.data]);

  const waitingMine = useMemo(
    () => live.waitingCalls.filter((c: any) => myQueues.some((q) => isMonitoringCallForForwardValue(c, q.id))),
    [live.waitingCalls, myQueues],
  );
  const callbacksMine = myQueues.reduce((sum, q) => sum + (Number(live.callbacksByQueueUuid?.[q.id]) || 0), 0);

  const firstName = String(user?.user_info?.first_name || '').trim();
  const dutyWords = describeDuty(myDuty);
  const tone = dutyTone(myDuty);

  const todo: { id: string; icon: McmIconName; title: string; detail: string; to: string }[] = [];
  if (ccOn && callbacksMine > 0)
    todo.push({
      id: 'callbacks',
      icon: 'refresh',
      title: `${callbacksMine} ${callbacksMine === 1 ? 'callback is' : 'callbacks are'} waiting in your queues`,
      detail: 'Callers who asked to be called back and are keeping their place.',
      to: '/analytics/contact-centre/callbacks',
    });
  if (phoneOn && calls.missedCalls > 0)
    todo.push({
      id: 'missed',
      icon: 'phone',
      title: `${calls.missedCalls} missed ${calls.missedCalls === 1 ? 'call' : 'calls'} today`,
      detail: 'Call the person back from your call history.',
      to: '/analytics/phone/history?tab=missed',
    });
  if (phoneOn && voicemails)
    todo.push({
      id: 'voicemail',
      icon: 'note',
      title: `${voicemails} ${voicemails === 1 ? 'voicemail' : 'voicemails'} today`,
      detail: 'Listen to them and call back.',
      to: '/analytics/phone/history?tab=voicemail',
    });

  return (
    <div className="ab-page">
      <PageHead title="My day" sub={`${firstName ? `${firstName}, here` : 'Here'} are your calls and queues today. Only you see this.`} />

      <div className="ab-ov-prods">
        <div className="ab-ov-prod ab-ov-static">
          <span className="ab-ov-ph">
            <span className="ab-pl">
              <b>My status</b>
              <small>NOW</small>
            </span>
          </span>
          <span className="ab-ov-f two">
            <span>
              <small>Phone</small>
              <b>{presence.label}</b>
            </span>
            {ccOn ? (
              <span>
                <small>Queues</small>
                <b className={tone === 'warn' ? 'warn' : tone === 'good' ? 'good' : ''}>{dutyWords}</b>
              </span>
            ) : null}
          </span>
        </div>

        {phoneOn ? (
          <div className="ab-ov-prod ab-ov-static">
            <span className="ab-ov-ph">
              <span className="ab-pl">
                <b>My calls today</b>
                <small>BUSINESS PHONE</small>
              </span>
            </span>
            <span className="ab-ov-f">
              <span>
                <small>Calls</small>
                <b>{fmtN(calls.totalCalls)}</b>
              </span>
              <span>
                <small>Missed</small>
                <b className={calls.missedCalls > 0 ? 'warn' : ''}>{fmtN(calls.missedCalls)}</b>
              </span>
              <span>
                <small>Avg handle time</small>
                <b>{calls.avgHandleSec == null ? 'No calls yet' : mmss(calls.avgHandleSec)}</b>
              </span>
            </span>
          </div>
        ) : null}

        {ccOn ? (
          <div className="ab-ov-prod ab-ov-static">
            <span className="ab-ov-ph">
              <span className="ab-pl">
                <b>My queues</b>
                <small>CONTACT CENTRE</small>
              </span>
              <Link to="/analytics/contact-centre/queues-live" className="ab-ov-open">
                Open <Ic n="chev" size={12} />
              </Link>
            </span>
            <span className="ab-ov-f two">
              <span>
                <small>Waiting now</small>
                <b className={waitingMine.length > 0 ? 'warn' : ''}>{fmtN(waitingMine.length)}</b>
              </span>
              <span>
                <small>Queues you are in</small>
                <b>{fmtN(myQueues.length)}</b>
              </span>
            </span>
          </div>
        ) : null}
      </div>

      <Panel title="To do" right={<Pill tone={todo.length ? 'warn' : 'good'}>{todo.length} {todo.length === 1 ? 'item' : 'items'}</Pill>}>
        {todo.length ? (
          <div className="ab-ov-att">
            {todo.map((a) => (
              <Link key={a.id} to={a.to}>
                <span className="ab-ov-attic warn">
                  <Ic n={a.icon} size={14} />
                </span>
                <span>
                  <b>{a.title}</b>
                  <small>{a.detail}</small>
                </span>
                <span className="ab-ov-go">Open</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="ab-muted">Nothing waiting for you.</p>
        )}
      </Panel>

      <Shortcuts />
    </div>
  );
};

export default OverviewPage;
