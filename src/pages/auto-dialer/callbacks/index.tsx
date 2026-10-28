/* ============================================================
   My callbacks (/campaign/callbacks) — the owner's campaigns-role prototype
   (scrCallbacks, cbResModal, cbPassModal).

   Where the rows come from (see ./callback-model.ts):
   - a CAMPAIGN callback is read from its lead, through campaign-api's
     `callbacks/list` (./callbacks-api.ts); the calendar reminder booked with
     it is matched to it and carried along;
   - a queue or direct-call callback is its calendar reminder
     (`calendarMeetingList`, category TASK), as before.

   What each control does:
   - Mine | Team (owners and supervisors): `callbacks/list` with scope team -
     every open campaign callback in the company. An agent sees only their
     own; the server refuses them the team list.
   - Reschedule, campaign callback: `callbacks/reschedule` moves the lead's
     `startExecutionDate` - when the dialler offers it - and the reminder is
     moved with it. Queue / direct call: the calendar's own save, as before.
   - Pass it on: `callbacks/pass` sets the lead's `ownerExtension` - nobody
     (anyone on the team) or one person on the campaign's team - and turns
     the passer's own reminder off. "Take it back" is the same call to oneself.
   - Call now: the callback reminder's path - mark the reminder done, then
     dial the number from this phone.

   A reminder whose lead is no longer waiting (stale: called, closed, out of
   attempts) can be booked back in: the dialog finds the lead by the
   reminder's number (`callbacks/list {phone}`) and Reschedule / Pass it on
   re-book it as a callback (server V2).

   On a server without the callbacks update the list answers 404; the page
   then shows the reminders alone and says what is missing, instead of
   calling routes that are not there.
   ============================================================ */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Megaphone,
  Phone,
  Redo2,
  Shield,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { calendarMeetingList, createEventAndTask, updateEventTaskStatus } from '@/services/api';
import { useDialpad } from '@/hooks/use-dialpad';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { DUTY_LABEL, type AgentDuty } from '@/lib/agent-duty';
import { handleAlert } from '@/lib/utils';
import { Btn, Card, CxPage, Empty, KV, Kpis, Modal, Notice, PageHead, Seg, Tag, initials } from '../shared/cx';
import {
  MAX_AHEAD_MS,
  SOURCE_WORDS,
  STATE_PILL,
  attemptWords,
  bookedZoneWords,
  campaignNotRunningWords,
  changeRefusal,
  dueWords,
  lastChangeWords,
  leadRowOf,
  leadStatusWords,
  mergeCallbacks,
  quickTimes,
  serverDials,
  startOfWeek,
  wallTimeIn,
  whenWords,
  type CallbackList,
  type CallbackMe,
  type CallbackRow,
} from './callback-model';
import {
  isMissingRoute,
  listCampaignCallbacks,
  lookupCampaignCallbacks,
  passCampaignCallback,
  rescheduleCampaignCallback,
  serverMessage,
} from './callbacks-api';
import './callbacks.css';

type Filter = 'due' | 'up' | 'done' | 'all';
type Scope = 'mine' | 'team';

const NEEDS_SERVER =
  'Needs the callbacks update on the server (apply-campaign-callbacks.sh), which is not installed yet.';
const STALE_WHY =
  'No longer waiting in the dialler for you — it has been called, closed or given to someone else. Reschedule or Pass it on books them back in.';
const NOT_CAMPAIGN_PASS = 'A queue or direct-call callback is your own reminder; there is no campaign team to hand it to.';
const REBOOK_REFUSAL = 'Book a new callback from the wrap-up screen on a call to them.';
const HELD = 'Somebody has this contact on screen right now.';

const SOURCE_ICON: Record<CallbackRow['source'], LucideIcon> = {
  LEAD: Megaphone,
  QUEUE: Users,
  CONTACT: Phone,
  OTHER: Phone,
};

const browserZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
})();

const bookedFor = (row: CallbackRow, now: Date) =>
  `${whenWords(row.at, now)}${row.at ? ` · ${bookedZoneWords(row.at, row.zone, browserZone)}` : ''}`;

const hhmm = (d: Date | null) =>
  d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : 'its time';

const invalidateAll = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['campaignCallbacks'] });
  queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'] });
  queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTodayEvents'] });
  queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTaskList'] });
};

/* The calendar's own edit of a reminder: `eventTaskId` makes the save an
   update. What the task already carries is sent back unchanged except what
   is overridden. `members` is left out on purpose: without it the server
   keeps the task's people as they are. */
const saveReminder = (task: any, over: { at?: Date; description?: string; reminder?: boolean }) => {
  const zone = String(task?.timezone || '') || browserZone;
  const at = over.at || new Date(task?.startTime);
  const reminder = over.reminder ?? Boolean(task?.reminder);
  return createEventAndTask({
    eventTaskId: String(task?._id || ''),
    name: task?.name,
    startTime: wallTimeIn(at, zone),
    timezone: zone,
    description: over.description ?? task?.description,
    category: 'TASK',
    mode: task?.mode || 'CALL',
    reminder,
    reminderMode: reminder
      ? Array.isArray(task?.reminderMode) && task.reminderMode.length
        ? task.reminderMode
        : ['EMAIL', 'NOTIFICATION']
      : [],
    /* So the reminder fires again at the (new) time. */
    ...(reminder ? { reminderStatus: 'PENDING' } : {}),
    requestStatus: 'CALLBACK_SCHEDULED',
    source: task?.source,
    sipCallId: task?.sipCallId ?? null,
    didNumber: task?.didNumber || '',
    details: task?.details,
  });
};

const CallbacksPage = () => {
  const access = useCampaignAccess();
  const queryClient = useQueryClient();
  const { makeCall, isRegistered } = useDialpad();
  const { mine: myDuty, byUser: dutyByUser } = useAgentDuty();

  const [filter, setFilter] = useState<Filter>('due');
  const [scopeChoice, setScopeChoice] = useState<Scope>('mine');
  const [moving, setMoving] = useState<CallbackRow | null>(null);
  const [passing, setPassing] = useState<CallbackRow | null>(null);

  /* Due / overdue move with the clock, not only with a refetch. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30 * 1000);
    return () => window.clearInterval(id);
  }, []);
  const now = useMemo(() => new Date(nowMs), [nowMs]);

  /* The reminders. Keyed under 'calendarMeetingList' so the reminder's and
     the calendar's own invalidations refresh this list too. */
  const tasksQuery = useQuery({
    queryKey: ['calendarMeetingList', 'campaign-callbacks'],
    queryFn: () => calendarMeetingList({ page: 1, limit: 500, filters: [{ key: 'category', value: 'TASK' }] }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: 30 * 1000,
  });

  /* The dialler's own callbacks. A 404 means the server has not had the
     update: no retry, no polling, the page falls back to the reminders. */
  const mineQuery = useQuery({
    queryKey: ['campaignCallbacks', 'mine'],
    queryFn: () => listCampaignCallbacks('mine'),
    retry: (count, error) => !isMissingRoute(error) && count < 1,
    refetchInterval: (q) => (q.state.error && isMissingRoute(q.state.error) ? false : 30 * 1000),
  });
  const missing = mineQuery.isError && isMissingRoute(mineQuery.error);
  const live = mineQuery.isSuccess;
  const reach: 'company' | 'own' = mineQuery.data?.reach || (access.isAgent ? 'own' : 'company');
  const canTeam = !access.isAgent && reach === 'company';
  const scope: Scope = canTeam && live ? scopeChoice : 'mine';
  const team = scope === 'team';

  const teamQuery = useQuery({
    queryKey: ['campaignCallbacks', 'team'],
    queryFn: () => listCampaignCallbacks('team'),
    enabled: team,
    retry: 1,
    refetchInterval: 30 * 1000,
  });

  const meUuid = mineQuery.data?.me.user_uuid || access.me.uuid;
  const meExt = mineQuery.data?.me.extension || access.me.extension;
  const me: CallbackMe = useMemo(() => ({ uuid: meUuid, extension: meExt }), [meUuid, meExt]);
  const tasks = tasksQuery.data;
  const list: CallbackList | null = team ? teamQuery.data || null : live ? mineQuery.data || null : null;

  const rows = useMemo(
    () =>
      mergeCallbacks(tasks || [], list, me, now, scope).sort((a, b) => {
        const order = { over: 0, due: 1, up: 2, done: 3 } as const;
        if (order[a.state] !== order[b.state]) return order[a.state] - order[b.state];
        const at = a.at?.getTime() ?? 0;
        const bt = b.at?.getTime() ?? 0;
        return a.state === 'done' ? bt - at : at - bt;
      }),
    [tasks, list, me, now, scope],
  );

  const isLoading = team ? teamQuery.isLoading : tasksQuery.isLoading || (mineQuery.isLoading && !missing);
  const isError = team ? teamQuery.isError : tasksQuery.isError;
  const refetch = () => {
    void tasksQuery.refetch();
    void mineQuery.refetch();
    if (team) void teamQuery.refetch();
  };
  /* The leads could not be read for a reason other than "not installed". */
  const leadReadFailed = !team && mineQuery.isError && !missing;

  const weekStart = startOfWeek(now).getTime();
  const counts = {
    due: rows.filter((r) => r.state === 'due').length,
    over: rows.filter((r) => r.state === 'over').length,
    up: rows.filter((r) => r.state === 'up').length,
    done: rows.filter((r) => r.state === 'done').length,
    doneWeek: rows.filter((r) => r.state === 'done' && (r.closedAt?.getTime() ?? 0) >= weekStart).length,
    pool: rows.filter((r) => r.owner === 'team').length,
  };
  const activeFilter: Filter = team && filter === 'done' ? 'due' : filter;
  const shown = rows.filter((r) =>
    activeFilter === 'all'
      ? true
      : activeFilter === 'due'
        ? r.state === 'due' || r.state === 'over'
        : r.state === activeFilter,
  );

  const { mutate: markDone } = useMutation({
    mutationFn: updateEventTaskStatus,
    onSuccess: () => invalidateAll(queryClient),
    onError: () =>
      handleAlert({ text: 'The call was started, but the callback could not be marked done.', type: 'error' }),
  });

  const { mutate: takeBack, isPending: taking } = useMutation({
    mutationFn: async (row: CallbackRow) => {
      await passCampaignCallback({ id: row.id, to: me.uuid });
      if (row.raw) await saveReminder(row.raw, { reminder: true }).catch(() => undefined);
    },
    onSuccess: (_d, row) => {
      handleAlert({
        text: serverDials(row.campaign)
          ? `It's yours again. ${row.campaign?.name || 'This campaign'} dials by itself, so at its time it rings whoever is free.`
          : "It's yours again — at its time you'll be the one offered it.",
        type: 'success',
      });
      invalidateAll(queryClient);
    },
    onError: (error) => handleAlert({ text: `Could not take it back: ${serverMessage(error)}.`, type: 'error' }),
  });

  /* Duty, as the workspace reads it: only a duty the server has reported
     refuses; a person with no duty row keeps the button. */
  const dutyRefusal =
    myDuty?.duty === 'on_break' || myDuty?.duty === 'off_duty'
      ? 'Go on duty first — campaign callbacks are taken while you are on duty.'
      : '';

  const heldByOther = (row: CallbackRow) => Boolean(row.lead?.heldBy && row.lead.heldBy !== me.uuid);

  const callRefusal = (row: CallbackRow): string => {
    if (!row.phone) return 'No number was saved with this callback.';
    if (row.kind === 'lead' && !row.onTeam) return `You're not on ${row.campaign?.name || 'this campaign'}'s team.`;
    if (!isRegistered) return 'Your phone is not connected yet. Open Phone and wait for it to connect.';
    return dutyRefusal;
  };

  /* The callback reminder's own path, step for step. */
  const callNow = (row: CallbackRow) => {
    if (callRefusal(row)) return;
    if (row.taskId) markDone({ eventTaskId: row.taskId, status: 'COMPLETED' });
    const started = makeCall(row.phone, {
      extraHeaders: [
        `X-ContactName: ${row.raw?.details?.contactName || row.name || ' '}`,
        `X-CallerId: ${row.raw?.didNumber || ''}`,
      ],
    });
    if (!started) handleAlert({ text: `Could not call ${row.phone}.`, type: 'error' });
  };

  const moveRefusal = (row: CallbackRow): string => {
    if (row.kind === 'lead') return changeRefusal(row, reach) || (heldByOther(row) ? HELD : '');
    if (row.source !== 'LEAD') return '';
    return row.stale ? '' : NEEDS_SERVER;
  };

  const passRefusal = (row: CallbackRow): string => {
    if (row.kind === 'lead') {
      if (changeRefusal(row, reach)) return 'Only its owner can pass it on.';
      return heldByOther(row) ? HELD : '';
    }
    if (row.source !== 'LEAD') return NOT_CAMPAIGN_PASS;
    return row.stale ? '' : NEEDS_SERVER;
  };

  /* Prototype (scrCallbacks): a callback its passer gave to someone, or left
     with the team, offers that person "Take it back" instead of "Pass it on" -
     whatever their role (13 Oct 2026: an owner who had passed one on saw only
     Pass it on). Anyone else's, or one of their own, is passed on. */
  const offersTakeBack = (row: CallbackRow) =>
    row.kind === 'lead' &&
    row.owner !== 'me' &&
    (row.passedByMe || (row.owner === 'team' && row.bookedByMe)) &&
    !changeRefusal(row, reach);

  const takeBackRefusal = (row: CallbackRow): string => {
    if (!row.onTeam) return `You're not on ${row.campaign?.name || 'this campaign'}'s team.`;
    if (!me.extension) return "You have no extension, so the dialler can't offer it to you.";
    return heldByOther(row) ? HELD : '';
  };

  return (
    <CxPage className="cx-cb">
      <PageHead
        title={team ? 'Team callbacks' : 'My callbacks'}
        actions={
          !access.isAgent ? (
            <div className="cx-seg" role="group" aria-label="Whose callbacks">
              <button type="button" aria-pressed={!team} onClick={() => setScopeChoice('mine')}>
                Mine
              </button>
              <button
                type="button"
                aria-pressed={team}
                disabled={!live || !canTeam}
                title={
                  missing
                    ? NEEDS_SERVER
                    : live && !canTeam
                      ? 'Only owners and supervisors see the team.'
                      : !live
                        ? 'Reading the dialler…'
                        : undefined
                }
                onClick={() => setScopeChoice('team')}
              >
                Team
              </button>
            </div>
          ) : null
        }
      />

      {missing ? (
        <Notice tone="warn">
          <span>
            <b>This list shows your reminders only.</b> The callbacks update is not on this server yet, so a campaign
            callback can't be moved or passed on here{access.isAgent ? '' : ' and there is no Team view'}.{' '}
            {access.isAgent
              ? 'Ask your account owner to install it.'
              : 'It is installed with server/services-104/apply-campaign-callbacks.sh.'}
          </span>
        </Notice>
      ) : leadReadFailed ? (
        <Notice
          tone="warn"
          action={
            <Btn small onClick={refetch}>
              Try again
            </Btn>
          }
        >
          <span>
            Your campaign callbacks could not be read from the dialler ({serverMessage(mineQuery.error)}). Showing your
            reminders meanwhile.
          </span>
        </Notice>
      ) : null}

      <Kpis
        cols={4}
        items={[
          /* A colour only when there is something to see: a red 0 alarms. */
          {
            label: 'Due soon',
            icon: AlarmClock,
            value: counts.due,
            tone: counts.due ? 'acc' : undefined,
            sub: 'in the next hour',
          },
          {
            label: 'Overdue',
            icon: AlertTriangle,
            value: counts.over,
            tone: counts.over ? 'bad' : undefined,
            sub: 'past their time, not done',
          },
          { label: 'Upcoming', icon: CalendarClock, value: counts.up, sub: 'later than the next hour' },
          team
            ? {
                label: 'With the team',
                icon: Users,
                value: counts.pool,
                tone: counts.pool ? 'acc' : undefined,
                sub: 'no owner — first one free takes it',
              }
            : {
                label: 'Done this week',
                icon: CheckCircle2,
                value: counts.doneWeek,
                tone: counts.doneWeek ? 'ok' : undefined,
                sub: 'since Monday',
              },
        ]}
      />

      <Card>
        {/* The filter heads the list it filters. */}
        <div className="cx-toolbar cx-cardbar">
          <Seg<Filter>
            label="Show"
            value={activeFilter}
            onChange={setFilter}
            options={[
              { value: 'due', label: 'Due now', count: counts.due + counts.over },
              { value: 'up', label: 'Upcoming', count: counts.up },
              ...(team ? [] : [{ value: 'done' as Filter, label: 'Done', count: counts.done }]),
              { value: 'all', label: 'All', count: rows.length },
            ]}
          />
        </div>
        {isLoading ? (
          <Empty title={team ? "Reading the team's callbacks…" : 'Reading your callbacks…'} />
        ) : isError ? (
          <div className="cx-card-b">
            <Notice
              tone="warn"
              style={{ marginBottom: 0 }}
              action={
                <Btn small onClick={refetch}>
                  Try again
                </Btn>
              }
            >
              {team
                ? `The team's callbacks could not be loaded (${serverMessage(teamQuery.error)}).`
                : 'Your callbacks could not be loaded.'}
            </Notice>
          </div>
        ) : shown.length ? (
          <div className="cx-list">
            {shown.map((row) => {
              const pill = STATE_PILL[row.state];
              const SourceIcon = SOURCE_ICON[row.source];
              const pool = row.kind === 'lead' ? row.owner === 'team' : row.team;
              const given = row.kind === 'lead' && row.owner === 'other';
              const log = lastChangeWords(row, now);
              const attempts = attemptWords(row.lead);
              return (
                <div
                  key={`${row.kind}-${row.id}`}
                  className={`cx-cb-row${row.state === 'over' ? ' over' : ''}${
                    pool && row.state !== 'done' ? ' pool' : ''
                  }`}
                >
                  <div className="cx-av cx-cb-av">{initials(row.name)}</div>
                  <div className="cx-cb-m">
                    <div className="cx-cb-head">
                      <b>{row.name}</b>
                      <Tag tone={pill.tone}>{pill.label}</Tag>
                      {pool ? (
                        <Tag tone="warn" icon={Users} title="No owner: at its time whoever is free gets it">
                          {row.campaign ? `With the ${row.campaign.name} team` : 'Anyone on the team'}
                        </Tag>
                      ) : given && !team ? (
                        <Tag tone="warn">Given to {row.ownerName}</Tag>
                      ) : null}
                      {row.stale ? (
                        <Tag tone="hold" title={STALE_WHY}>
                          Reminder only
                        </Tag>
                      ) : null}
                    </div>
                    <div className="cx-cb-tags">
                      <Tag tone={row.source === 'LEAD' ? 'acc' : undefined} icon={SourceIcon}>
                        {row.campaign?.name || SOURCE_WORDS[row.source]}
                      </Tag>
                      {row.phone ? (
                        <Tag icon={Phone}>
                          <span className="mono">{row.phone}</span>
                        </Tag>
                      ) : null}
                      {attempts ? <Tag>{attempts}</Tag> : null}
                    </div>
                    <span>
                      {bookedFor(row, now)}
                      {team && row.kind === 'lead' && !pool ? ` · owner ${row.owner === 'me' ? 'you' : row.ownerName}` : ''}
                    </span>
                    {row.note ? <span className="q">{row.note}</span> : null}
                    {log ? <span className="log">{log}</span> : null}
                  </div>
                  <div className="cx-cb-r">
                    <span className={`due${row.state === 'over' ? ' bad' : ''}`}>{dueWords(row, now)}</span>
                    {row.state === 'done' ? (
                      <Btn icon={Redo2} reason={REBOOK_REFUSAL}>
                        Book another
                      </Btn>
                    ) : (
                      <>
                        <Btn icon={CalendarClock} reason={moveRefusal(row)} onClick={() => setMoving(row)}>
                          Reschedule
                        </Btn>
                        {offersTakeBack(row) ? (
                          <Btn icon={Users} reason={takeBackRefusal(row)} disabled={taking} onClick={() => takeBack(row)}>
                            Take it back
                          </Btn>
                        ) : (
                          <Btn icon={ArrowRightLeft} reason={passRefusal(row)} onClick={() => setPassing(row)}>
                            Pass it on
                          </Btn>
                        )}
                        <Btn
                          tone="good"
                          icon={Phone}
                          reason={callRefusal(row)}
                          title={
                            row.kind === 'lead'
                              ? 'Calls them now from your phone. The dialler still offers it at its time unless you move it.'
                              : 'Calls them now from your phone and marks this callback done'
                          }
                          onClick={() => callNow(row)}
                        >
                          Call now
                        </Btn>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty
            icon={Check}
            title="Nothing here"
            text={
              rows.length
                ? 'No callbacks in this view. Try another one above.'
                : team
                  ? 'No campaign callbacks are waiting in the dialler.'
                  : live && !access.isAgent
                    ? "You don't own any callbacks. Switch to Team to see your teams'."
                    : 'Callbacks you book at wrap-up appear here.'
            }
          />
        )}
      </Card>

      <MoveCallbackModal
        row={moving}
        now={now}
        me={me}
        reach={reach}
        onClose={() => setMoving(null)}
        onMoved={() => {
          setMoving(null);
          invalidateAll(queryClient);
        }}
      />
      <PassCallbackModal
        row={passing}
        now={now}
        me={me}
        reach={reach}
        duty={dutyByUser}
        onClose={() => setPassing(null)}
        onPassed={() => {
          setPassing(null);
          invalidateAll(queryClient);
        }}
      />
    </CxPage>
  );
};

/* ---- A reminder that outlived its callback: find its lead to book it back in ---- */
const NO_LEAD = 'No campaign lead has this number any more — Call now, or book a new callback from a call.';
const OLD_SERVER =
  'Booking a callback back in needs the newer callbacks update on the server (apply-campaign-callbacks.sh --apply).';

/** For a stale reminder: its lead, found by number. For any other row: the row itself. */
type LeadChoice = { id: string; label: string };

const useResolvedLead = (
  row: CallbackRow | null,
  me: CallbackMe,
  now: Date,
): {
  stale: boolean;
  resolved: CallbackRow | null;
  why: string;
  leads: LeadChoice[];
  pickId: string;
  setPickId: (id: string) => void;
  loading: boolean;
} => {
  const stale = Boolean(row && row.kind === 'task' && row.stale);
  const phone = row?.phone || '';
  const query = useQuery({
    queryKey: ['campaignCallbacks', 'phone', phone],
    queryFn: () => lookupCampaignCallbacks(phone),
    enabled: stale && Boolean(phone),
    retry: false,
    staleTime: 0,
  });
  const [pickId, setPickId] = useState('');
  useEffect(() => setPickId(''), [row]);

  if (!row || !stale) return { stale: false, resolved: row, why: '', leads: [], pickId: '', setPickId, loading: false };
  if (!phone) return { stale, resolved: null, why: 'No number was saved with this reminder.', leads: [], pickId: '', setPickId, loading: false };
  if (query.isLoading) return { stale, resolved: null, why: 'Finding the lead…', leads: [], pickId: '', setPickId, loading: true };
  if (query.isError) {
    return {
      stale,
      resolved: null,
      why: `The lead could not be found: ${serverMessage(query.error)}.`,
      leads: [],
      pickId: '',
      setPickId,
      loading: false,
    };
  }
  const data = query.data;
  /* A V1 server ignores `phone` and answers with the person's own list. */
  if (!data || data.scope !== 'phone') return { stale, resolved: null, why: OLD_SERVER, leads: [], pickId: '', setPickId, loading: false };
  const leads = data.rows;
  if (!leads.length) {
    return {
      stale,
      resolved: null,
      why: data.elsewhere
        ? "This number's lead is on a campaign you're not on, so you can't book them back in. Ask your supervisor."
        : NO_LEAD,
      leads: [],
      pickId: '',
      setPickId,
      loading: false,
    };
  }
  const lead = leads.find((l) => l.id === pickId) || leads[0];
  const campaign = data.campaigns.find((c) => c.id === lead.campaignId) || null;
  const resolved = leadRowOf(lead, campaign, me, now, row.raw);
  return {
    stale,
    resolved,
    why: '',
    leads: leads.map((l) => ({ id: l.id, label: `${data.campaigns.find((c) => c.id === l.campaignId)?.name || 'Campaign'} · ${leadStatusWords(l.requestStatus)}` })),
    pickId: lead.id,
    setPickId,
    loading: false,
  };
};

/** What a stale reminder's dialog shows about the lead it found. */
const StaleLeadPart = ({
  found,
  verb,
}: {
  found: ReturnType<typeof useResolvedLead>;
  verb: 'move' | 'pass';
}) => {
  if (!found.stale) return null;
  const r = found.resolved;
  return (
    <>
      {found.leads.length > 1 ? (
        <>
          <p className="cx-ruleh">Which lead?</p>
          <div className="cx-cb-q">
            {found.leads.map((l) => (
              <button
                key={l.id}
                type="button"
                className={`cx-chip${found.pickId === l.id ? ' on' : ''}`}
                aria-pressed={found.pickId === l.id}
                onClick={() => found.setPickId(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {r?.lead ? <KV k="In the dialler now" v={leadStatusWords(r.lead.requestStatus)} /> : null}
      {found.why ? (
        <Notice tone="warn" style={{ marginTop: 12 }}>
          <span>{found.why}</span>
        </Notice>
      ) : r?.lead?.closed ? (
        <Notice tone="edit" icon={Redo2} style={{ marginTop: 12 }}>
          <span>
            <b>This books them back into the dialler.</b>{' '}
            {verb === 'move'
              ? 'The reminder had outlived its callback; moving it makes it a callback again — yours, at the time you pick.'
              : 'The reminder had outlived its callback; passing it on makes it a callback again for whoever you pick — at its time, or now if that has passed.'}
            {campaignNotRunningWords(r.campaign) ? ` ${campaignNotRunningWords(r.campaign)}` : ''}
          </span>
        </Notice>
      ) : null}
    </>
  );
};

/* ---- Reschedule (cbResModal) ---- */
const MoveCallbackModal = ({
  row,
  now,
  me,
  reach,
  onClose,
  onMoved,
}: {
  row: CallbackRow | null;
  now: Date;
  me: CallbackMe;
  reach: 'company' | 'own';
  onClose: () => void;
  onMoved: () => void;
}) => {
  const [pick, setPick] = useState<string>('h2');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [why, setWhy] = useState('');
  const [saving, setSaving] = useState(false);
  const found = useResolvedLead(row, me, now);

  useEffect(() => {
    if (!row) return;
    setPick('h2');
    setDate('');
    setTime('10:00');
    setWhy('');
  }, [row]);

  const choices = useMemo(() => quickTimes(now), [now]);

  if (!row) return null;

  /* The row the action is about: a stale reminder's lead once found. */
  const subjectRow = found.resolved;
  const rebook = Boolean(found.stale && subjectRow?.lead?.closed);
  const target: Date | null =
    pick === 'custom'
      ? date
        ? new Date(`${date}T${time || '10:00'}`)
        : null
      : choices.find((c) => c.key === pick)?.at || null;
  const timeRefusal = !target
    ? 'Pick a date first.'
    : Number.isNaN(target.getTime())
      ? 'That date cannot be read.'
      : target.getTime() <= Date.now()
        ? 'Pick a time in the future.'
        : target.getTime() - Date.now() > MAX_AHEAD_MS
          ? 'Up to 30 days ahead.'
          : '';
  const leadRefusal = !subjectRow
    ? found.why
    : found.stale && subjectRow.kind === 'lead' && !rebook
      ? changeRefusal(subjectRow, reach) ||
        (subjectRow.lead?.heldBy && subjectRow.lead.heldBy !== me.uuid ? HELD : '')
      : '';
  const refusal = leadRefusal || timeRefusal;
  const isLead = Boolean(subjectRow && subjectRow.kind === 'lead');
  const shown = subjectRow || row;
  const zone = row.zone || browserZone;
  const toMe = rebook || shown.owner === 'me' || (shown.lead?.ownerUuid && shown.lead.ownerUuid === me.uuid);

  const save = async () => {
    if (refusal || !target || saving || !subjectRow) return;
    const note = why.trim();
    setSaving(true);
    try {
      if (isLead) {
        /* The dialler's time, on the lead (booking it back in when it had closed). */
        await rescheduleCampaignCallback({ id: subjectRow.id, at: target.toISOString(), ...(note ? { note } : {}) });
        /* Then the reminder, so it fires at the new time too. */
        let reminderMoved = true;
        if (row.raw) {
          reminderMoved = await saveReminder(row.raw, { at: target, ...(note ? { description: note } : {}) })
            .then(() => true)
            .catch(() => false);
        }
        const offered = serverDials(subjectRow.campaign)
          ? 'The dialler rings it then.'
          : subjectRow.owner === 'team' && !rebook
            ? 'The first one free on the team is offered it then.'
            : toMe
              ? `${row.name} will be offered to you then.`
              : `${row.name} will be offered to ${subjectRow.ownerName} then.`;
        handleAlert({
          text: `${rebook ? 'Booked back into the dialler for' : 'Moved to'} ${whenWords(target, new Date())}. ${offered}${
            reminderMoved ? '' : ' Your reminder could not be moved — it still shows the old time.'
          }`,
          type: reminderMoved ? 'success' : 'warning',
        });
      } else {
        await saveReminder(row.raw, { at: target, ...(note ? { description: note } : {}) });
        handleAlert({ text: `Moved to ${whenWords(target, new Date())}. You will be reminded then.`, type: 'success' });
      }
      onMoved();
    } catch (error: any) {
      handleAlert({ text: `Could not move the callback: ${serverMessage(error)}.`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(row)}
      onClose={() => (!saving ? onClose() : undefined)}
      title={`Move ${row.name}'s callback`}
      icon={CalendarClock}
      width={680}
      label="Reschedule callback"
      foot={
        <>
          <span className="grow" />
          <Btn disabled={saving} onClick={onClose}>
            Cancel
          </Btn>
          <Btn tone="primary" icon={Check} reason={refusal} disabled={saving} onClick={() => void save()}>
            {saving ? 'Moving…' : rebook ? 'Book them back in' : 'Move the callback'}
          </Btn>
        </>
      }
    >
      {isLead || found.stale ? (
        <>
          <KV k="Campaign" v={shown.campaign?.name || (found.loading ? 'Finding…' : 'No campaign lead')} />
          <KV k="Contact" v={row.phone ? `${row.name} · ${row.phone}` : row.name} />
        </>
      ) : (
        <>
          <KV k="Contact" v={row.phone ? `${row.name} · ${row.phone}` : row.name} />
          <KV k="Booked on" v={SOURCE_WORDS[row.source]} />
        </>
      )}
      <KV k="Booked for" v={bookedFor(row, now)} />
      <StaleLeadPart found={found} verb="move" />

      <p className="cx-ruleh">When should they come back?</p>
      <div className="cx-cb-q">
        {choices.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`cx-chip big${pick === c.key ? ' on' : ''}`}
            aria-pressed={pick === c.key}
            onClick={() => setPick(c.key)}
          >
            {c.label}
            <small>{whenWords(c.at, now)}</small>
          </button>
        ))}
        <button
          type="button"
          className={`cx-chip big${pick === 'custom' ? ' on' : ''}`}
          aria-pressed={pick === 'custom'}
          onClick={() => setPick('custom')}
        >
          Pick a date
        </button>
      </div>
      {pick === 'custom' ? (
        <div className="cx-cb-dt">
          <input className="cx-inp" type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input className="cx-inp" type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      ) : null}

      <p className="cx-ruleh">
        {isLead || found.stale
          ? 'Why (the customer sees nothing, your supervisor does)'
          : 'Why (saved on the reminder — the customer sees nothing)'}
      </p>
      <input
        className="cx-inp"
        placeholder="Asked for a later time"
        value={why}
        maxLength={500}
        onChange={(e) => setWhy(e.target.value)}
      />

      <Notice icon={Shield} style={{ marginTop: 12, marginBottom: 0 }}>
        Up to 30 days ahead. The time you pick is your own time{browserZone ? ` (${browserZone})` : ''}
        {zone && zone !== browserZone ? `; the booking's zone is ${zone}` : ''}.
        {isLead || found.stale
          ? " This moves when the dialler offers it; outside the campaign's calling hours it waits for the next opening."
          : ''}
      </Notice>
    </Modal>
  );
};

/* ---- Pass it on (cbPassModal) ---- */
const dutyWords = (d: AgentDuty | undefined): { label: string; tone: string } | null => {
  if (!d) return null;
  if (d.duty === 'on_break') return { label: d.reason ? `On a break · ${d.reason}` : DUTY_LABEL.on_break, tone: 'brk' };
  return { label: DUTY_LABEL[d.duty] || '', tone: d.duty === 'on_duty' ? 'on' : 'off' };
};

const PassCallbackModal = ({
  row,
  now,
  me,
  reach,
  duty,
  onClose,
  onPassed,
}: {
  row: CallbackRow | null;
  now: Date;
  me: CallbackMe;
  reach: 'company' | 'own';
  duty: Record<string, AgentDuty>;
  onClose: () => void;
  onPassed: () => void;
}) => {
  const [pick, setPick] = useState<string>('TEAM');
  const [saving, setSaving] = useState(false);
  const found = useResolvedLead(row, me, now);
  const subject = found.resolved;
  const rebook = Boolean(found.stale && subject?.lead?.closed);

  useEffect(() => {
    if (!subject) return;
    setPick(subject.owner === 'team' && !rebook ? '' : 'TEAM');
  }, [subject?.id, subject?.owner, rebook]);

  if (!row || (row.kind !== 'lead' && !found.stale)) return null;

  const lead = subject && subject.kind === 'lead' ? subject : null;
  const campaign = lead?.campaign || null;
  const campaignName = campaign?.name || 'this campaign';
  const members = campaign?.members || [];
  const ownerExt = String(lead?.lead?.ownerExtension || '');
  const alreadyTeam = Boolean(lead && lead.owner === 'team' && !rebook);
  const dials = serverDials(campaign);

  const memberRefusal = (m: { user_uuid: string; extension: string | null }) => {
    if (!m.extension) return "No extension — the dialler can't offer it to them.";
    if (!rebook && ownerExt && m.extension === ownerExt)
      return m.user_uuid === me.uuid ? 'It is already yours.' : 'It is already theirs.';
    return '';
  };
  const chosen = members.find((m) => m.user_uuid === pick);
  /* An open callback found for a stale reminder keeps the open-callback rules. */
  const leadRefusal = !lead
    ? found.why
    : found.stale && !rebook
      ? (changeRefusal(lead, reach) ? 'Only its owner can pass it on.' : '') ||
        (lead.lead?.heldBy && lead.lead.heldBy !== me.uuid ? HELD : '')
      : '';
  const refusal =
    leadRefusal ||
    (!pick ? 'Pick who should take it.' : pick === 'TEAM' && alreadyTeam ? 'It is already with the team.' : '');
  const dueAt = lead?.at && lead.at.getTime() > Date.now() ? lead.at : null;

  const save = async () => {
    if (refusal || saving || !lead) return;
    setSaving(true);
    try {
      await passCampaignCallback({ id: lead.id, to: pick });
      /* The passer's own reminder: off when it leaves them, on when they take it. */
      if (row.raw) await saveReminder(row.raw, { reminder: pick === me.uuid }).catch(() => undefined);
      const who = chosen?.user_uuid === me.uuid ? 'You are' : `${chosen?.name || 'They'} is`;
      const when = rebook && !dueAt ? 'now' : `at ${whenWords(rebook ? dueAt : lead.at, new Date())}`;
      handleAlert({
        text:
          (rebook ? 'Booked back into the dialler. ' : '') +
          (pick === 'TEAM'
            ? `${rebook ? 'With' : 'Passed to'} the ${campaignName} team — ${when} the first free agent gets it.`
            : dials
              ? `${who} now its owner. ${campaignName} dials by itself, so ${when} it rings whoever is free.`
              : `${who} now its owner and offered it ${when}.`),
        type: 'success',
      });
      onPassed();
    } catch (error: any) {
      handleAlert({ text: `Could not pass it on: ${serverMessage(error)}.`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(row)}
      onClose={() => (!saving ? onClose() : undefined)}
      title={`Pass ${row.name}'s callback on`}
      icon={ArrowRightLeft}
      width={680}
      label="Pass the callback on"
      foot={
        <>
          <span className="grow" />
          <Btn disabled={saving} onClick={onClose}>
            Cancel
          </Btn>
          <Btn tone="primary" icon={Check} reason={refusal} disabled={saving} onClick={() => void save()}>
            {saving ? 'Passing…' : rebook ? 'Book them back in' : 'Pass it on'}
          </Btn>
        </>
      }
    >
      <KV k="Campaign" v={campaign?.name || (found.loading ? 'Finding…' : 'No campaign lead')} />
      <KV k="Contact" v={row.phone ? `${row.name} · ${row.phone}` : row.name} />
      <KV k="Due" v={found.stale ? (dueAt ? bookedFor(lead!, now) : `Now — ${whenWords(row.at, now)} has passed`) : bookedFor(row, now)} />
      {lead && !found.stale && lead.owner !== 'team' ? (
        <KV k="With" v={lead.owner === 'me' ? 'You' : lead.ownerName} />
      ) : null}
      <StaleLeadPart found={found} verb="pass" />

      {lead ? (
        <>
          <p className="cx-ruleh">Who should take it?</p>
          <button
            type="button"
            className={`cx-prow${pick === 'TEAM' ? ' on' : ''}`}
            aria-pressed={pick === 'TEAM'}
            disabled={alreadyTeam}
            title={alreadyTeam ? 'It is already with the team.' : undefined}
            onClick={() => setPick('TEAM')}
          >
            <span className="cx-av">
              <Users aria-hidden="true" width={16} height={16} />
            </span>
            <div>
              <b>Anyone on the {campaignName} team</b>
              <span>
                {members.length} {members.length === 1 ? 'person' : 'people'} · the first one free{' '}
                {found.stale && !dueAt ? 'now' : `at ${hhmm(lead.at)}`} gets it
              </span>
            </div>
            {pick === 'TEAM' ? (
              <span className="end">
                <Tag tone="acc">Chosen</Tag>
              </span>
            ) : alreadyTeam ? (
              <span className="end">
                <Tag>With the team now</Tag>
              </span>
            ) : null}
          </button>

          <p className="cx-ruleh">Or one person on {campaignName}</p>
          {members.length ? (
            members.map((m) => {
              const why = memberRefusal(m);
              const d = dutyWords(duty[m.user_uuid]);
              return (
                <button
                  key={m.user_uuid}
                  type="button"
                  className={`cx-prow${pick === m.user_uuid ? ' on' : ''}`}
                  aria-pressed={pick === m.user_uuid}
                  disabled={Boolean(why)}
                  title={why || undefined}
                  onClick={() => setPick(m.user_uuid)}
                >
                  <span className="cx-av">{initials(m.name)}</span>
                  <div>
                    <b>
                      {m.name}
                      {m.user_uuid === me.uuid ? ' (you)' : ''}
                    </b>
                    <span>{m.extension ? `${campaignName} team · ext ${m.extension}` : 'No extension'}</span>
                  </div>
                  {pick === m.user_uuid ? (
                    <span className="end">
                      <Tag tone="acc">Chosen</Tag>
                    </span>
                  ) : d ? (
                    <span className={`end cx-cb-duty ${d.tone}`}>{d.label}</span>
                  ) : null}
                </button>
              );
            })
          ) : (
            <p className="cx-cb-none">Nobody is on this campaign's team yet.</p>
          )}

          <Notice icon={Shield} style={{ marginTop: 6, marginBottom: 0 }}>
            {dials ? (
              <span>
                {campaignName} dials by itself: at its time the dialler rings this callback to whoever on the team is
                free. The owner is who has it in My callbacks and gets its reminder.
              </span>
            ) : (
              <span>
                Whoever you pick is the only one offered it at its time — if they are away, it waits for them. Left
                with the team, the first one free gets it.
              </span>
            )}
          </Notice>
        </>
      ) : null}
    </Modal>
  );
};

export default CallbacksPage;
