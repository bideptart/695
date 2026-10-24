import TableManager from '@/components/custom/table-manager';
import Timer from '@/components/timer';
import PerfStatCard from './stat-card';
import type { QueueCallStats } from '@/hooks/use-call-stats';
import { CDR_LIMIT } from '@/hooks/use-call-stats';
import { formatSecsToClock } from './format';
import buildQueueRows from './queue-rows';
import type { QueueRow, QueueStats, LiveQueueStats } from './queue-rows';
import { getAgentLiveState, AGENT_STATUS_STYLES } from './agent-rows';
import { slaTone } from '@/lib/queue-series';
import { emptyFigure } from '@/lib/empty-figure';

export type { QueueRow } from './queue-rows';

/** Totals run to hours, where a mm:ss clock stops being readable. */
const formatTotal = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return emptyFigure('time', false);
  const hours = Math.floor(seconds / 3600);
  return hours ? `${hours}h ${Math.floor((seconds % 3600) / 60)}m` : formatSecsToClock(seconds);
};

/* Presence is keyed by EXTENSION, not by user uuid — and it carries more than
   online/offline: Busy and Do Not Disturb are real declared states, not just
   "online". This used to be its own local copy that only ever answered On
   Call / Available / Offline, so a Busy or DND agent here read as plainly
   "Available" while the same person correctly read "Busy"/"Do Not Disturb"
   on Performance ▸ Agents and Home — two screens disagreeing about the same
   person at the same moment. `getAgentLiveState` is the one place this is
   worked out; every screen that shows a live status reads through it. */
const getMemberStatus = (member: any, usersOnlineStatus: any[], activeQueueCalls: any[]) =>
  getAgentLiveState(member?.extension, usersOnlineStatus, activeQueueCalls).status;

const QueuesActivityTab = ({
  queues,
  activeQueueCalls,
  queueStatsByUuid,
  liveSlaByName,
  liveQueueStatsByName,
  cdrByQueueUuid,
  cdrLoaded,
  isCdrSampled,
  usersOnlineStatus,
  isLoading,
  selectedQueueUuid,
  setSelectedQueueUuid,
  callbacksWaitingCount,
  callbacksByQueueUuid,
  rangeWord = 'today',
  onOpenView,
}: {
  queues: QueueRow[];
  activeQueueCalls: any[];
  queueStatsByUuid: Record<string, QueueStats>;
  liveSlaByName: Record<string, number>;
  liveQueueStatsByName: Record<string, LiveQueueStats>;
  cdrByQueueUuid?: Record<string, QueueCallStats>;
  /** The range's call log has loaded, so a queue it does not mention took no calls. */
  cdrLoaded?: boolean;
  isCdrSampled?: boolean;
  usersOnlineStatus: any[];
  isLoading: boolean;
  selectedQueueUuid: string | null;
  setSelectedQueueUuid: (uuid: string | null) => void;
  /* Callers keeping a place to be called back: not on a channel, so not in
     activeQueueCalls; counted from the queue service's ledger instead. */
  callbacksWaitingCount?: number;
  callbacksByQueueUuid?: Record<string, number>;
  /* "today", "yesterday" or "in this range" - the figures below follow the
     date picker, so their captions must not say "today" for last month. */
  rangeWord?: string;
  /** Opens another Performance view (Live, Callbacks, Agents). */
  onOpenView?: (key: string) => void;
}) => {
  const rows = buildQueueRows({
    queues,
    activeQueueCalls,
    queueStatsByUuid,
    liveSlaByName,
    liveQueueStatsByName,
    cdrByQueueUuid,
    cdrLoaded,
  });
  /* A cell with no figure says why: a count not yet known is "Not measured";
     an average or rate over a queue that took no calls is "No calls". */
  const countOr = (v: number | null | undefined) => (v === null || v === undefined ? emptyFigure('count', false) : v);
  const noCalls = (row: { offered: number | null }) => row.offered === 0;

  const selectedRow = rows.find((row) => row.uuid === selectedQueueUuid) || null;

  // Prefer the queue with a live interacting call; when nothing is in progress
  // right now (common outside peak hours) fall back to who handled the most
  // today instead of always reading "—".
  const queuesWithInteracting = rows.filter((row) => row.interacting > 0);
  const busiestQueue = queuesWithInteracting.length
    ? queuesWithInteracting.reduce((top, row) => (row.interacting > top.interacting ? row : top))
    : rows.reduce((top: (typeof rows)[number] | null, row) => {
        /* A queue that handled nothing is not the busiest - with every queue
           at 0 this used to name the first one "busiest" with "0 handled". */
        if (row.handledToday === null || row.handledToday <= 0) return top;
        if (!top || (top.handledToday ?? -1) < row.handledToday) return row;
        return top;
      }, null);

  const longestWaitingQueue = rows.reduce((top: (typeof rows)[number] | null, row) => {
    if (row.longestWaitTimestamp === null) return top;
    if (!top || top.longestWaitTimestamp === null) return row;
    return row.longestWaitTimestamp < top.longestWaitTimestamp ? row : top;
  }, null);
  const slaRows = rows.filter((row) => row.sla !== null);
  const lowestSlaQueue = slaRows.reduce(
    (worst: (typeof rows)[number] | null, row) =>
      !worst || (row.sla as number) < (worst.sla as number) ? row : worst,
    null,
  );
  const totalMembers = new Set(rows.flatMap((row) => row.memberKeys)).size;

  // Available Now — dedupe by agent, not by queue: an agent on 3 queues was
  // getting counted 3x by summing each queue's available_count directly.
  const distinctMembersByKey = new Map<string, any>();
  queues.forEach((queue) => {
    (queue.members || []).forEach((member: any) => {
      const key = member?.user_uuid || member?.extension || member?.uuid;
      if (key && !distinctMembersByKey.has(String(key)))
        distinctMembersByKey.set(String(key), member);
    });
  });
  const totalAvailable = Array.from(distinctMembersByKey.values()).filter(
    (member) => getMemberStatus(member, usersOnlineStatus, activeQueueCalls) === 'Available',
  ).length;

  const totalInteracting = rows.reduce((sum, row) => sum + row.interacting, 0);

  const columns = [
    {
      header: 'Queue',
      accessorKey: 'name',
      cell: ({ row }: any) => (
        <button
          type="button"
          className="cursor-pointer text-left font-semibold text-primary hover:underline"
          onClick={() => setSelectedQueueUuid(row.original.uuid)}
          title={`Open ${row.original.name}`}
        >
          {row.original.name}
        </button>
      ),
    },
    {
      header: 'Media',
      accessorKey: 'media',
      cell: () => <span style={{ color: 'var(--ink-2)' }}>Voice</span>,
    },
    { header: 'Waiting', accessorKey: 'waiting' },
    {
      header: 'Longest',
      accessorKey: 'longestWaitTimestamp',
      cell: ({ row }: any) =>
        row.original.longestWaitTimestamp ? (
          <Timer startTime={row.original.longestWaitTimestamp} />
        ) : (
          '00:00'
        ),
    },
    { header: 'Members', accessorKey: 'membersCount' },
    {
      header: () => <span title="People from this queue on a call right now">On a call</span>,
      accessorKey: 'interacting',
    },
    {
      header: () => <span title="Calls that reached this queue">Offered</span>,
      accessorKey: 'offered',
      cell: ({ row }: any) => countOr(row.original.offered),
    },
    {
      header: () => <span title="Calls an agent answered">Handled</span>,
      accessorKey: 'handledToday',
      cell: ({ row }: any) => countOr(row.original.handledToday),
    },
    {
      header: () => <span title="Callers who hung up before anyone answered">Abandoned</span>,
      accessorKey: 'abandoned',
      cell: ({ row }: any) => countOr(row.original.abandoned),
    },
    {
      header: () => (
        <span title="Service level: share of calls answered within this queue's target seconds">
          Service level
        </span>
      ),
      accessorKey: 'sla',
      /* Measured against this queue's own seconds, which may differ from the
         next row's — so the seconds travel with the figure. */
      cell: ({ row }: any) =>
        row.original.sla === null ? (
          emptyFigure('rate', noCalls(row.original))
        ) : (
          <span
            title={`Answered within ${row.original.slaTargetSec}s${
              row.original.slaTargetPct !== null ? ` · target ${row.original.slaTargetPct}%` : ''
            }`}
          >
            {Math.round(row.original.sla)}%
            <small className="ml-1 text-gray-500">/{row.original.slaTargetSec}s</small>
          </span>
        ),
    },
    {
      header: () => <span title="Average speed of answer: how long callers waited before someone picked up">Avg wait</span>,
      accessorKey: 'asa',
      cell: ({ row }: any) =>
        row.original.asa === null || row.original.asa === undefined
          ? emptyFigure('rate', noCalls(row.original))
          : formatSecsToClock(row.original.asa),
    },
    {
      header: () => <span title="Average handle time: how long an answered call lasted">Avg handle</span>,
      accessorKey: 'aht',
      cell: ({ row }: any) =>
        row.original.aht === null ? emptyFigure('rate', noCalls(row.original)) : formatSecsToClock(row.original.aht),
    },
    {
      header: () => <span title="Abandoned calls as a share of offered calls">Abandon rate</span>,
      accessorKey: 'abandonRate',
    },
  ];

  if (selectedRow) {
    /* Live status answers "who can take a call right now"; the call log answers
       "who actually did, and how well". Neither is the whole picture on its
       own, so the agent list carries both — one row per person, per queue. */
    const perfByExtension = new Map(
      (selectedRow.agents || []).map((agent) => [String(agent.extension).trim(), agent]),
    );

    const memberRows: any[] = (selectedRow.members || []).map((member: any) => {
      const extension = String(member?.extension ?? '').trim();
      const perf = extension ? perfByExtension.get(extension) : undefined;
      if (perf) perfByExtension.delete(extension);
      return {
        /* Members saved by older forms carry first/last name or a label, not `name`. */
        name: member?.name || [member?.first_name, member?.last_name].filter(Boolean).join(' ') || member?.label || 'Unknown',
        extension: extension || 'No extension',
        status: getMemberStatus(member, usersOnlineStatus, activeQueueCalls),
        handled: perf?.handled ?? 0,
        talkSec: perf?.talkSec ?? 0,
        avgHandleSec: perf?.avgHandleSec ?? null,
        avgWaitSec: perf?.avgWaitSec ?? null,
        longestWaitSec: perf?.longestWaitSec ?? null,
      };
    });

    /* Somebody can answer for a queue and be taken off it later. Dropping their
       calls would leave the per-agent rows adding up to less than the queue's
       own Handled, and the difference unexplained — so they stay, labelled. */
    perfByExtension.forEach((perf, extension) => {
      memberRows.push({
        name: extension,
        extension,
        status: 'Left the queue',
        handled: perf.handled,
        talkSec: perf.talkSec,
        avgHandleSec: perf.avgHandleSec,
        avgWaitSec: perf.avgWaitSec,
        longestWaitSec: perf.longestWaitSec,
      });
    });

    memberRows.sort((a, b) => b.handled - a.handled || a.name.localeCompare(b.name));

    /* none: nothing to average (no calls), so "No calls"; otherwise the switch did not measure it. */
    const clock = (seconds: number | null | undefined, none: boolean) =>
      seconds === null || seconds === undefined ? emptyFigure('rate', none) : formatSecsToClock(seconds);

    const memberColumns = [
      { header: 'Agent', accessorKey: 'name' },
      { header: 'Ext', accessorKey: 'extension' },
      {
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }: any) => (
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${AGENT_STATUS_STYLES[row.original.status as keyof typeof AGENT_STATUS_STYLES] || AGENT_STATUS_STYLES.Offline}`}
          >
            {row.original.status}
          </span>
        ),
      },
      { header: 'Handled', accessorKey: 'handled' },
      {
        header: 'Talk time',
        accessorKey: 'talkSec',
        cell: ({ row }: any) => (row.original.handled ? formatTotal(row.original.talkSec) : '00:00'),
      },
      {
        header: 'Avg handle',
        accessorKey: 'avgHandleSec',
        cell: ({ row }: any) => clock(row.original.avgHandleSec, !row.original.handled),
      },
      {
        header: 'Avg wait',
        accessorKey: 'avgWaitSec',
        cell: ({ row }: any) => clock(row.original.avgWaitSec, !row.original.handled),
      },
      {
        header: 'Longest wait',
        accessorKey: 'longestWaitSec',
        cell: ({ row }: any) => clock(row.original.longestWaitSec, !row.original.handled),
      },
    ];

    const detailKpis = [
      {
        label: 'Offered',
        value: String(countOr(selectedRow.offered)),
        sub: 'calls that reached the queue',
      },
      {
        label: 'Handled',
        value: String(countOr(selectedRow.handledToday)),
        sub: 'an agent came on the line',
      },
      {
        label: 'Abandoned',
        value: String(countOr(selectedRow.abandoned)),
        sub: 'caller gave up waiting',
      },
      {
        label: 'Abandon rate',
        value: selectedRow.abandonRate,
        tone:
          selectedRow.offered && (selectedRow.abandoned ?? 0) / selectedRow.offered > 0.1
            ? 'danger'
            : 'default',
      },
      {
        label: 'Service level',
        value: selectedRow.sla === null ? emptyFigure('rate', noCalls(selectedRow)) : `${Math.round(selectedRow.sla)}%`,
        sub:
          selectedRow.slaTargetPct === null
            ? `answered within ${selectedRow.slaTargetSec}s · no target set`
            : `answered within ${selectedRow.slaTargetSec}s · target ${selectedRow.slaTargetPct}%`,
        /* Red means "below what this queue asked for". A queue that set no
           goal is judged against the platform's 80% default, same band the
           KPI header above uses — this used to hardcode a 60% floor, which
           read a queue breaching its real 80% target as a plain, unflagged
           number. */
        tone: slaTone(selectedRow.sla, selectedRow.slaTargetPct),
      },
      {
        label: 'Avg wait',
        value: clock(selectedRow.asa, noCalls(selectedRow)),
        sub: 'average wait before an answer',
      },
      { label: 'Avg handle', value: clock(selectedRow.aht, noCalls(selectedRow)), sub: 'average time on the call' },
      {
        label: 'Talk time',
        value: selectedRow.talkSec === null ? emptyFigure('time', false) : formatTotal(selectedRow.talkSec),
        sub: 'total, all agents',
      },
      { label: 'Waiting', value: String(selectedRow.waiting), sub: 'in the queue now' },
      {
        label: 'Callbacks',
        value: String(callbacksByQueueUuid?.[selectedRow.uuid] ?? 0),
        sub: 'keeping their place to be called back',
      },
      {
        label: 'Longest wait now',
        value: selectedRow.longestWaitTimestamp ? (
          <Timer startTime={selectedRow.longestWaitTimestamp} />
        ) : (
          '00:00'
        ),
      },
      {
        label: 'Longest wait',
        value: clock(selectedRow.longestWaitInRange, noCalls(selectedRow)),
        sub: 'worst of the range',
      },
      {
        label: 'Members',
        value: String(selectedRow.membersCount),
        sub: `${selectedRow.interacting} on a call now`,
      },
    ];

    return (
      <div className="flex flex-col gap-3 px-[22px] py-4">
        <div
          className="flex items-center gap-1.5"
          style={{ fontSize: 11.5, color: 'var(--ink-3)' }}
        >
          <button
            type="button"
            onClick={() => setSelectedQueueUuid(null)}
            className="cursor-pointer text-primary hover:underline"
          >
            Queues Activity
          </button>
          <span>›</span>
          <span style={{ fontWeight: 700, color: 'var(--ink-2)' }}>{selectedRow.name}</span>
        </div>
        <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '-.035em' }}>
          {selectedRow.name}
        </h2>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {detailKpis.map((kpi: any) => (
            <PerfStatCard
              key={kpi.label}
              label={kpi.label}
              value={kpi.value}
              sub={kpi.sub}
              tone={kpi.tone}
            />
          ))}
        </div>

        <div>
          <h3 className="sect-title" style={{ marginBottom: 8 }}>
            Agents — status now, performance over the range
          </h3>
          {/* 10.4: every figure on this tab is defined once, in Reports >
              Definitions (ASA, AHT, abandon, service level). Say where. */}
          <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--ink-3)' }}>
            Avg handle, abandon rate and service level are explained under “How figures are counted” in Analytics › Targets & settings.
          </p>
          <TableManager
            columns={memberColumns}
            staticData={memberRows}
            showPagination={false}
            emptyTablePlaceholder="No members in this queue"
            descriptionEmptyTable="Add people to this queue and their calls will be reported here."
          />
          <p className="page-note">
            Status is live. Handled, talk time and the wait figures cover the selected date
            range, and count only calls this queue put through to the agent.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-[22px] py-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 min-[1600px]:grid-cols-7">
        <PerfStatCard
          label="Busiest queue"
          value={busiestQueue ? busiestQueue.name : 'None'}
          sub={
            busiestQueue
              ? busiestQueue.interacting > 0
                ? `${busiestQueue.interacting} on a call now`
                : `${busiestQueue.handledToday} handled ${rangeWord}`
              : `no calls handled ${rangeWord}`
          }
          hint="The queue with the most people on a call now, or else the most calls handled in the selected range."
          onClick={busiestQueue ? () => setSelectedQueueUuid(busiestQueue.uuid) : undefined}
          actionLabel={busiestQueue ? `Opens ${busiestQueue.name}` : undefined}
        />
        <PerfStatCard
          label="Callbacks waiting"
          value={String(callbacksWaitingCount ?? 0)}
          sub={(callbacksWaitingCount ?? 0) > 0 ? 'keeping their place to be called back' : 'nobody asked to be called back'}
          hint="Callers who chose to be called back instead of holding. They keep their place in the queue."
          onClick={onOpenView ? () => onOpenView('callbacks') : undefined}
          actionLabel="Opens Callbacks"
        />
        <PerfStatCard
          label="Longest-waiting queue"
          value={
            longestWaitingQueue && longestWaitingQueue.longestWaitTimestamp !== null
              ? longestWaitingQueue.name
              : 'None'
          }
          sub={
            longestWaitingQueue && longestWaitingQueue.longestWaitTimestamp !== null ? (
              <>
                holding <Timer startTime={longestWaitingQueue.longestWaitTimestamp} />
              </>
            ) : (
              'nobody waiting'
            )
          }
          hint="The queue whose caller has been on hold the longest right now."
          onClick={
            longestWaitingQueue && longestWaitingQueue.longestWaitTimestamp !== null
              ? () => setSelectedQueueUuid(longestWaitingQueue.uuid)
              : undefined
          }
          actionLabel={longestWaitingQueue ? `Opens ${longestWaitingQueue.name}` : undefined}
        />
        <PerfStatCard
          label="Lowest service level"
          value={lowestSlaQueue ? `${Math.round(lowestSlaQueue.sla as number)}%` : 'No calls'}
          sub={lowestSlaQueue ? lowestSlaQueue.name : `no answered calls ${rangeWord}`}
          tone={lowestSlaQueue ? slaTone(lowestSlaQueue.sla, lowestSlaQueue.slaTargetPct) : 'default'}
          hint="The queue answering the smallest share of calls within its target seconds, in the selected range."
          onClick={lowestSlaQueue ? () => setSelectedQueueUuid(lowestSlaQueue.uuid) : undefined}
          actionLabel={lowestSlaQueue ? `Opens ${lowestSlaQueue.name}` : undefined}
        />
        <PerfStatCard
          label="Total members"
          value={String(totalMembers)}
          sub="across all queues"
          hint="Everyone who belongs to at least one queue, counted once even if they are on several."
          onClick={onOpenView ? () => onOpenView('agents') : undefined}
          actionLabel="Opens Agents"
        />
        <PerfStatCard
          label="Available now"
          value={String(totalAvailable)}
          sub="free to take a call"
          hint="Queue members who are online, not on a call, and not set to Busy or Do Not Disturb."
          onClick={onOpenView ? () => onOpenView('agents') : undefined}
          actionLabel="Opens Agents"
        />
        <PerfStatCard
          label="On a call now"
          value={String(totalInteracting)}
          sub="queue calls in progress"
          hint="Queue calls an agent is on right now."
          onClick={onOpenView ? () => onOpenView('live-interactions') : undefined}
          actionLabel="Opens Live"
        />
      </div>
      {isCdrSampled && (
        <p className="page-note">
          Offered, Handled, Abandoned, SL, ASA and AHT are counted from the most recent{' '}
          {CDR_LIMIT.toLocaleString()} calls in this range — older calls in the range aren't
          included in these columns.
        </p>
      )}
      <TableManager
        columns={columns}
        staticData={rows}
        loading={isLoading}
        showPagination={false}
        emptyTablePlaceholder="No queues configured"
        descriptionEmptyTable="Call queues you create will show live activity here."
      />
    </div>
  );
};

export default QueuesActivityTab;
