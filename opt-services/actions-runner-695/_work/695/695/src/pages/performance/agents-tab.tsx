import TableManager from '@/components/custom/table-manager';
import buildAgentRows, { AGENT_STATUS_STYLES } from './agent-rows';
import Timer from '@/components/timer';
import CustomAvatar from '@/components/custom/custom-avatar';

import PerfStatCard from './stat-card';
import { formatSecsToClock } from './format';
import { useEffect, useState } from 'react';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import { pickableReasons } from '@/lib/break-reasons';
import { useAgentDayToday } from '@/hooks/use-agent-day';
import { clockText } from '@/lib/agent-day';
import { clock, describeDuty, describePending, dutyTone, isWorkingAway, overBy, secondsInState } from '@/lib/agent-duty';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/* The duty cell and the supervisor's actions on it. Duty (on duty / on break
   with a reason / off duty) is a different axis from the live status beside
   it (on a call, ringing, free): a person can be on duty and on a call, or
   on break and still finishing a call. The clock is the time in the current
   duty; past a reason's allowance it turns amber with "over by N" - shown,
   counted, never enforced. Managers change it from here; the change is
   parked while the person is on a queue call and applied when it ends. */
const DUTY_TONE_CLASS: Record<string, string> = {
  /* dark: a deep wash with light text, as the top bar's duty chip (light boxes on a dark page read 4.2:1). */
  good: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300',
  warn: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  busy: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  /* Working away from the queues (Busy, a meeting, training) is neither a
     rest break nor a fault, so it is neither amber nor red. */
  work: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  idle: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
};

export const DutyCell = ({ userUuid, now }: { userUuid: string; now: number }) => {
  const { byUser, setDuty, isSaving, canManageOthers, canChangeOwn, ownRefusal, othersRefusal, myUuid } = useAgentDuty();
  const { reasons } = useBreakReasons();
  const [open, setOpen] = useState(false);
  const duty = byUser[userUuid];
  if (!duty) return <span className="text-xs" style={{ color: 'var(--ink-4)' }}>Not on a queue</span>;
  const reason = reasons.find((r) => r.id === duty.reason_id || r.name === duty.reason);
  const over = overBy(duty, reason?.limit_minutes ?? null, now);
  const tone = over ? 'warn' : dutyTone(duty, reason);
  /* The pending state carries its own reason, which need not be the one the
     person is in now - "on a break, going Busy next" is an ordinary thing. */
  const pendingReason = reasons.find((r) => r.id === duty.pending?.reason_id || r.name === duty.pending?.reason);
  const pending = describePending(duty, pendingReason);
  /* My own row asks duty.own (refused for an agent under the company lock);
     anybody else's asks duty.others. The same two answers the server gives. */
  const isMe = userUuid === myUuid;
  const canAct = isMe ? canChangeOwn : canManageOthers;
  /* The server's own sentence for a cell that is read-only: the lock on my
     row ("Your supervisor sets your status."), the role or the company
     switch on anybody else's. */
  const refusal = isMe ? ownRefusal : othersRefusal;
  const act = (action: 'start' | 'break' | 'end' | 'ready', r?: { id: string; name: string }) => {
    setDuty({ action, ...(userUuid !== myUuid ? { user_uuid: userUuid } : {}), ...(r ? { reason_id: r.id, reason: r.name } : {}) });
    setOpen(false);
  };
  const chip = (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${DUTY_TONE_CLASS[tone]}`}>
      {describeDuty(duty, reason)}
      {duty.since ? <span className="tabular-nums font-normal opacity-80">{clock(secondsInState(duty, now))}</span> : null}
    </span>
  );
  return (
    <div className="flex flex-col gap-0.5">
      {canAct ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger className="text-left" title="Change this person's duty">{chip}</PopoverTrigger>
          <PopoverContent className="w-60 p-2 flex flex-col gap-0.5 shadow-xl ring-1 ring-black/5">
            {duty.missed_too_many ? (
              <button type="button" className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100" disabled={isSaving} onClick={() => act('ready')}>
                Ready again
              </button>
            ) : null}
            {duty.duty !== 'on_duty' ? (
              <button type="button" className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100" disabled={isSaving} onClick={() => act('start')}>
                {duty.duty === 'on_break' ? (isWorkingAway(reason) ? 'Back on duty' : 'Back from break') : 'Set on duty'}
              </button>
            ) : null}
            {duty.duty !== 'off_duty' ? (
              <>
                {/* Break, Lunch and Busy all live in this one list: every
                    reason the person is signed in but must not be rung. */}
                <span className="text-[10px] uppercase tracking-widest text-gray-500 px-2 pt-1">Stop taking calls</span>
                {pickableReasons(reasons).map((r) => (
                  <button key={r.id} type="button" className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100" disabled={isSaving || (duty.duty === 'on_break' && duty.reason_id === r.id)} onClick={() => act('break', r)}>
                    {r.name}
                  </button>
                ))}
                <button type="button" className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100 text-gray-700" disabled={isSaving} onClick={() => act('end')}>
                  End shift
                </button>
              </>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : (
        <span title={refusal || undefined} aria-disabled="true">{chip}</span>
      )}
      {!canAct && isMe && refusal ? (
        <span className="text-[11px]" style={{ color: 'var(--ink-4)' }}>{refusal}</span>
      ) : null}
      {over ? <span className="text-[11px] text-amber-700">over the {reason?.limit_minutes} min allowance by {over} min</span> : null}
      {pending ? <span className="text-[11px] text-amber-700">{pending}</span> : null}
      {duty.missed_too_many ? <span className="text-[11px] text-red-700">missed {duty.no_answer_count} calls in a row — not being offered</span> : null}
    </div>
  );
};

export type QueueMembership = {
  uuid?: string;
  name?: string;
  memberKeys: string[];
};

/* "Today so far" for one person: on calls and on breaks today, from the
   agent-day summary (one request for everyone, refreshed every minute). Live
   status stays in the columns to the left; this is the day's running total.
   On calls is every call that reached them - queue, direct and campaign. The
   ≈ is wrap-up: only a campaign call reports it, so a queue agent's day
   reads a little low. */
export const TodayCell = ({ row }: { row: any }) => {
  if (!row) return <span className="text-xs" style={{ color: 'var(--ink-4)' }}>Nothing yet today</span>;
  const breaks = (row.breaks || []) as { reason: string; count: number; seconds: number }[];
  return (
    <div className="flex flex-col" style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>
      <span>On duty: {clockText(row.on_duty_s)}</span>
      <span>On calls: ≈{clockText(row.on_call_s)}</span>
      {/* Wrap-up was measured on every campaign call and shown nowhere until
          21 Sep 2026. It is half of occupancy, so it earns its own line. */}
      <span title="After-call work on campaign calls, today so far">Wrap-up: {clockText(row.wrapup_s)}</span>
      {/* Occupancy = time on calls over time on duty. The reference products
          include wrap-up in the numerator; ours holds it only for campaign
          calls, because nothing records when a queue wrap-up started or
          ended, so it is marked ≈ and reads a little low rather than being
          invented. Adherence needs a schedule we do not hold, so it is not
          shown at all. */}
      {Number(row.on_duty_s) > 0 ? (
        <span title="Time on calls divided by time on duty, today so far">
          Occupancy: ≈{Math.min(100, Math.round((100 * Number(row.on_call_s || 0)) / Number(row.on_duty_s)))}%
        </span>
      ) : null}
      <span title={breaks.map((b) => `${b.reason} ×${b.count} ${clockText(b.seconds)}`).join(', ') || 'No breaks yet'}>
        Breaks: {clockText(row.break_s)}
        {breaks.length ? ` (${breaks.map((b) => `${b.reason} ${clockText(b.seconds)}`).join(', ')})` : ''}
      </span>
    </div>
  );
};

const AgentsTab = ({
  agentRows,
  usersOnlineStatus,
  activeQueueCalls,
  queues,
  isLoading,
  selectedRange,
}: {
  agentRows: any[];
  usersOnlineStatus: any[];
  activeQueueCalls: any[];
  queues: QueueMembership[];
  isLoading: boolean;
  /* `agentRows` (and everything derived from it below — handledToday, aht,
     incoming/outgoing, talk time) follows this range, not literally "today".
     The labels used to say "today"/"Daily" unconditionally, which went wrong
     the moment somebody picked "This week" — right beside "Today so far",
     which genuinely always is today. */
  selectedRange: { from: string; to: string };
}) => {
  const rangeLabel = `${selectedRange.from} – ${selectedRange.to}`;
  const rows = buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls });
  const today = useAgentDayToday();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const onlineCount = rows.filter((row) => row.isOnline).length;
  const onCallCount = rows.filter(
    (row) => row.status === 'On Call' || row.status === 'Ringing' || row.status === 'On Hold',
  ).length;
  const zeroActivityCount = rows.filter((row) => row.isOnline && row.handledToday === 0).length;
  const noQueueCount = rows.filter((row) => row.queuesCount === 0).length;
  const ahtValues = rows.filter((row) => row.aht !== null && row.handledToday > 0);
  const weightedAhtTotal = ahtValues.reduce(
    (sum, row) => sum + (row.aht as number) * row.handledToday,
    0,
  );
  const weightedAhtCalls = ahtValues.reduce((sum, row) => sum + row.handledToday, 0);
  const avgAht = weightedAhtCalls ? weightedAhtTotal / weightedAhtCalls : null;
  const totalIncoming = rows.reduce((sum, row) => sum + row.incomingCalls, 0);
  const totalOutgoing = rows.reduce((sum, row) => sum + row.outgoingCalls, 0);
  const topPerformer = rows.reduce(
    (top: (typeof rows)[number] | null, row) =>
      !top || row.handledToday > top.handledToday ? row : top,
    null,
  );
  const totalTalkMinutes = rows.reduce((sum, row) => sum + row.timeOnCallsMinutes, 0);

  const columns = [
    {
      header: 'Agent Info',
      accessorKey: 'name',
      cell: ({ row }: any) => {
        const data = row.original;
        return (
          <div className="flex items-center gap-2">
            <CustomAvatar
              name={data.name}
              image={data.image}
              extension={data.extension}
              showPresence
              isActivityInfo={false}
              size="36"
            />
            <div className="flex flex-col">
              <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '-.01em' }}>
                {data.name}
              </span>
              <span className="num" style={{ fontSize: 11, color: 'var(--ink-3)' }}>
                Ext: {data.extension || '—'}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      header: 'Live Status',
      accessorKey: 'status',
      cell: ({ row }: any) => (
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium uppercase ${AGENT_STATUS_STYLES[row.original.status as keyof typeof AGENT_STATUS_STYLES] || AGENT_STATUS_STYLES.Offline}`}
        >
          {row.original.status}
        </span>
      ),
    },
    {
      header: 'Time in State',
      accessorKey: 'timeInStatus',
      /* Leaderboard (8.2 / 10.5): click the header to rank by how long each
         person has been in their state. The timer starts at callStart, so an
         earlier start means longer in state - sort on the timestamp. */
      enableSorting: true,
      sortingFn: (a: any, b: any) => Number(b.original.callStart || 0) - Number(a.original.callStart || 0),
      cell: ({ row }: any) =>
        row.original.callStart ? (
          <Timer startTime={row.original.callStart} />
        ) : (
          <span style={{ color: 'var(--ink-4)' }}>00:00:00</span>
        ),
    },
    {
      header: 'Duty',
      accessorKey: 'duty',
      cell: ({ row }: any) => (
        <DutyCell userUuid={String(row.original.uuid || row.original.user_uuid || '')} now={now} />
      ),
    },
    {
      /* Today is this browser's today (the person looking wants their own
         day); the header says which zone so nobody reads it as the company's. */
      header: `Today so far (${today.timeZone})`,
      accessorKey: 'todaySoFar',
      /* Ranks by time on duty today; ties by time on calls. */
      enableSorting: true,
      sortingFn: (a: any, b: any) => {
        const ra = today.byUser[String(a.original.uuid || a.original.user_uuid || '')] || {};
        const rb = today.byUser[String(b.original.uuid || b.original.user_uuid || '')] || {};
        return (Number(ra.on_duty_s) || 0) - (Number(rb.on_duty_s) || 0) || (Number(ra.on_call_s) || 0) - (Number(rb.on_call_s) || 0);
      },
      cell: ({ row }: any) => (
        <TodayCell row={today.byUser[String(row.original.uuid || row.original.user_uuid || '')]} />
      ),
    },
    { header: 'Queue / Campaign', accessorKey: 'queueOrCampaign' },
    { header: 'Caller ID', accessorKey: 'callerId' },
    {
      header: 'Utilization',
      accessorKey: 'isOnCall',
      cell: ({ row }: any) => (
        <div className="flex w-28 items-center gap-2">
          <div className="hbar-t" style={{ flex: 1 }}>
            <i
              style={{
                background: row.original.isOnCall ? 'var(--accent)' : 'var(--surface-3)',
                width: row.original.isOnCall ? '100%' : '0%',
              }}
            />
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
            {row.original.isOnCall ? '100%' : '0%'}
          </span>
        </div>
      ),
    },
    {
      header: `Stats (${rangeLabel})`,
      accessorKey: 'handledToday',
      cell: ({ row }: any) => (
        <div className="flex flex-col" style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>
          <span>Calls: {row.original.handledToday}</span>
          <span>AHT: {row.original.aht === null ? '—' : formatSecsToClock(row.original.aht)}</span>
        </div>
      ),
    },
    { header: 'Queues', accessorKey: 'queuesCount' },
  ];

  return (
    <div className="flex flex-col gap-3 px-[22px] py-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        {/* "Online" read as "signed in", which is a different question and a
            much larger number - somebody signed in with the tab closed counts
            here as Offline within seconds. Named for what it measures. */}
        <PerfStatCard
          label="App open now"
          value={String(onlineCount)}
          sub={`of ${rows.length} people`}
        />
        <PerfStatCard
          label="Top performer"
          value={topPerformer && topPerformer.handledToday > 0 ? topPerformer.name : '—'}
          sub={
            topPerformer && topPerformer.handledToday > 0
              ? `${topPerformer.handledToday} handled in range`
              : undefined
          }
        />
        <PerfStatCard
          label="On a call"
          value={String(onCallCount)}
          sub={`of ${onlineCount} online`}
        />
        <PerfStatCard
          label="Zero activity"
          value={String(zeroActivityCount)}
          sub="online, nothing handled"
        />
        <PerfStatCard label="Avg AHT" value={avgAht === null ? '—' : formatSecsToClock(avgAht)} />
        <PerfStatCard
          label="In / out calls"
          value={`${totalIncoming} / ${totalOutgoing}`}
          sub="incoming / outgoing"
        />
        <PerfStatCard
          label="No queue assigned"
          value={String(noQueueCount)}
          tone={noQueueCount > 0 ? 'warning' : 'default'}
        />
        <PerfStatCard
          label="Talk time in range"
          value={formatSecsToClock(totalTalkMinutes * 60)}
          sub="combined, all agents"
        />
      </div>
      {/* The commonest misreading of this screen: a grey pill is taken for
          "has not signed in", and an admin goes looking for people who are in
          fact working with the tab closed. Live Status follows the console
          connection, which drops within seconds of closing the tab, sleeping a
          laptop or losing wifi, while the person stays signed in. */}
      <p className="px-1 pb-1 text-xs" style={{ color: 'var(--ink-3)' }}>
        Live Status follows whether someone has the console open right now, not
        whether they are signed in. Close the tab and it turns Offline within
        seconds, though the sign-in itself is still valid.
      </p>
      <TableManager
        columns={columns}
        staticData={rows}
        sortable
        loading={isLoading}
        showPagination={false}
        emptyTablePlaceholder="No agent activity yet"
        descriptionEmptyTable="Agent stats appear once calls are handled today."
      />
    </div>
  );
};

export default AgentsTab;
