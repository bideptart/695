/* ============================================================
   My callbacks (/campaign/callbacks) — the owner's campaigns-role prototype
   (scrCallbacks, cbResModal, cbPassModal).

   Read from the calendar tasks the wrap-up screen books (see
   ./callback-model.ts for why the task, and what it does not record).

   What is wired:
   - the list: `calendarMeetingList` (category TASK), the same read the
     Performance › Callbacks tab makes;
   - Call now: exactly the callback reminder's path
     (components/custom/callback-reminder/global-callback-reminder.tsx) -
     mark the task COMPLETED, then dial the saved number from this phone;
   - Reschedule, for a callback booked on a queue or direct call: the
     calendar's own save with `eventTaskId`, which moves the task's time.

   What is not live, and says so:
   - Reschedule for a CAMPAIGN callback. The dialler's due time sits on the
     lead (`callback_scheduled_date`), and the task does not carry the lead or
     the campaign, so moving the task would move only the reminder.
   - Pass it on, Book another, and the Team view.
   ============================================================ */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  CalendarClock,
  Check,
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
import { handleAlert } from '@/lib/utils';
import {
  Btn,
  Card,
  CxPage,
  Empty,
  KV,
  Kpis,
  Modal,
  Notice,
  PageHead,
  Seg,
  Soon,
  Tag,
  initials,
} from '../shared/cx';
import {
  MAX_AHEAD_MS,
  SOURCE_WORDS,
  STATE_PILL,
  bookedZoneWords,
  callbackRowOf,
  dueWords,
  isCallbackTask,
  quickTimes,
  startOfWeek,
  wallTimeIn,
  whenWords,
  type CallbackRow,
} from './callback-model';
import './callbacks.css';

type Filter = 'due' | 'up' | 'done' | 'all';

const CAMPAIGN_MOVE_REFUSAL =
  "Not live yet — a campaign callback's time is kept on the lead, which this list can't reach. Moving it here would move only the reminder, not when the dialler offers it.";
const PASS_REFUSAL =
  'Not live yet — needs the server. A callback stays with whoever booked it; at wrap-up, “Anyone on the team” leaves it to whoever is free.';
const REBOOK_REFUSAL = 'Not live yet — needs the server. Book a new callback from the wrap-up screen on a call.';
const TEAM_REFUSAL = 'Not live yet — needs the server. It lists only the callbacks you booked or were given.';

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

const CallbacksPage = () => {
  const access = useCampaignAccess();
  const queryClient = useQueryClient();
  const { makeCall, isRegistered } = useDialpad();
  const { mine: myDuty } = useAgentDuty();

  const [filter, setFilter] = useState<Filter>('due');
  const [moving, setMoving] = useState<CallbackRow | null>(null);
  const [passing, setPassing] = useState<CallbackRow | null>(null);

  /* Due / overdue move with the clock, not only with a refetch. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30 * 1000);
    return () => window.clearInterval(id);
  }, []);
  const now = useMemo(() => new Date(nowMs), [nowMs]);

  /* Keyed under 'calendarMeetingList' so the reminder's and the calendar's
     own invalidations refresh this list too. The server returns every task
     this person made or was given, unpaged. */
  const {
    data: tasks = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['calendarMeetingList', 'campaign-callbacks'],
    queryFn: () => calendarMeetingList({ page: 1, limit: 500, filters: [{ key: 'category', value: 'TASK' }] }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: 30 * 1000,
  });

  const rows = useMemo(
    () =>
      tasks
        .filter(isCallbackTask)
        .map((task) => callbackRowOf(task, now))
        .sort((a, b) => {
          const order = { over: 0, due: 1, up: 2, done: 3 } as const;
          if (order[a.state] !== order[b.state]) return order[a.state] - order[b.state];
          const at = a.at?.getTime() ?? 0;
          const bt = b.at?.getTime() ?? 0;
          return a.state === 'done' ? bt - at : at - bt;
        }),
    [tasks, now],
  );

  const weekStart = startOfWeek(now).getTime();
  const counts = {
    due: rows.filter((r) => r.state === 'due').length,
    over: rows.filter((r) => r.state === 'over').length,
    up: rows.filter((r) => r.state === 'up').length,
    done: rows.filter((r) => r.state === 'done').length,
    doneWeek: rows.filter((r) => r.state === 'done' && (r.closedAt?.getTime() ?? 0) >= weekStart).length,
  };
  const shown = rows.filter((r) =>
    filter === 'all' ? true : filter === 'due' ? r.state === 'due' || r.state === 'over' : r.state === filter,
  );

  const { mutate: markDone } = useMutation({
    mutationFn: updateEventTaskStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTodayEvents'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTaskList'] });
    },
    onError: () =>
      handleAlert({ text: 'The call was started, but the callback could not be marked done.', type: 'error' }),
  });

  /* Duty, as the workspace reads it: only a duty the server has reported
     refuses; a person with no duty row keeps the button. */
  const dutyRefusal =
    myDuty?.duty === 'on_break' || myDuty?.duty === 'off_duty'
      ? 'Go on duty first — campaign callbacks are taken while you are on duty.'
      : '';

  const callRefusal = (row: CallbackRow): string => {
    if (!row.phone) return 'No number was saved with this callback.';
    if (!isRegistered) return 'Your phone is not connected yet. Open Phone and wait for it to connect.';
    return dutyRefusal;
  };

  /* The callback reminder's own path, step for step. */
  const callNow = (row: CallbackRow) => {
    if (callRefusal(row)) return;
    markDone({ eventTaskId: row.id, status: 'COMPLETED' });
    const started = makeCall(row.phone, {
      extraHeaders: [
        `X-ContactName: ${row.raw?.details?.contactName || ' '}`,
        `X-CallerId: ${row.raw?.didNumber || ''}`,
      ],
    });
    if (!started) handleAlert({ text: `Could not call ${row.phone}.`, type: 'error' });
  };

  return (
    <CxPage className="cx-cb">
      <PageHead
        eyebrow="Campaign · your work"
        title="My callbacks"
        desc="People who asked to be called back, booked at wrap-up. At its time a campaign callback comes due in the dialler again; this list is your reminder for each one."
        actions={
          !access.isAgent ? (
            <div className="cx-seg" role="group" aria-label="Whose callbacks">
              <button type="button" aria-pressed="true">
                Mine
              </button>
              <button type="button" aria-pressed="false" disabled title={TEAM_REFUSAL}>
                Team <Soon title={TEAM_REFUSAL} />
              </button>
            </div>
          ) : null
        }
      />

      <Kpis
        cols={4}
        items={[
          { label: 'Due soon', value: counts.due, tone: 'acc', sub: 'in the next hour' },
          { label: 'Overdue', value: counts.over, tone: 'bad', sub: 'past their time, not done' },
          { label: 'Upcoming', value: counts.up, sub: 'later than the next hour' },
          { label: 'Done this week', value: counts.doneWeek, tone: 'ok', sub: 'since Monday' },
        ]}
      />

      <div className="cx-toolbar">
        <Seg<Filter>
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'due', label: 'Due now', count: counts.due + counts.over },
            { value: 'up', label: 'Upcoming', count: counts.up },
            { value: 'done', label: 'Done', count: counts.done },
            { value: 'all', label: 'All', count: rows.length },
          ]}
        />
      </div>

      <Card>
        {isLoading ? (
          <Empty title="Reading your callbacks…" />
        ) : isError ? (
          <div className="cx-card-b">
            <Notice
              tone="warn"
              style={{ marginBottom: 0 }}
              action={
                <Btn small onClick={() => void refetch()}>
                  Try again
                </Btn>
              }
            >
              Your callbacks could not be loaded.
            </Notice>
          </div>
        ) : shown.length ? (
          <div className="cx-list">
            {shown.map((row) => {
              const pill = STATE_PILL[row.state];
              const SourceIcon = SOURCE_ICON[row.source];
              return (
                <div
                  key={row.id}
                  className={`cx-cb-row${row.state === 'over' ? ' over' : ''}${
                    row.team && row.state !== 'done' ? ' pool' : ''
                  }`}
                >
                  <div className="cx-av cx-cb-av">{initials(row.name)}</div>
                  <div className="cx-cb-m">
                    <div className="cx-cb-head">
                      <b>{row.name}</b>
                      <Tag tone={pill.tone}>{pill.label}</Tag>
                      {row.team ? (
                        <Tag tone="warn" icon={Users} title="Booked as “Anyone on the team”">
                          Anyone on the team
                        </Tag>
                      ) : null}
                    </div>
                    <div className="cx-cb-tags">
                      <Tag tone={row.source === 'LEAD' ? 'acc' : undefined} icon={SourceIcon}>
                        {SOURCE_WORDS[row.source]}
                      </Tag>
                      {row.phone ? (
                        <Tag icon={Phone}>
                          <span className="mono">{row.phone}</span>
                        </Tag>
                      ) : null}
                    </div>
                    <span>{bookedFor(row, now)}</span>
                    {row.note ? <span className="q">{row.note}</span> : null}
                  </div>
                  <div className="cx-cb-r">
                    <span className={`due${row.state === 'over' ? ' bad' : ''}`}>{dueWords(row, now)}</span>
                    {row.state === 'done' ? (
                      <Btn icon={Redo2} reason={REBOOK_REFUSAL}>
                        Book another
                      </Btn>
                    ) : (
                      <>
                        <Btn icon={CalendarClock} onClick={() => setMoving(row)}>
                          Reschedule
                        </Btn>
                        <Btn icon={ArrowRightLeft} onClick={() => setPassing(row)}>
                          Pass it on
                        </Btn>
                        <Btn
                          tone="good"
                          icon={Phone}
                          reason={callRefusal(row)}
                          title="Calls them now from your phone and marks this callback done"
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
              rows.length ? 'No callbacks in this view. Try another one above.' : 'Callbacks you book at wrap-up appear here.'
            }
          />
        )}
      </Card>

      <MoveCallbackModal
        row={moving}
        now={now}
        onClose={() => setMoving(null)}
        onMoved={() => {
          setMoving(null);
          queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'] });
          queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTodayEvents'] });
        }}
      />
      <PassCallbackModal row={passing} now={now} onClose={() => setPassing(null)} />
    </CxPage>
  );
};

/* ---- Reschedule (cbResModal) ---- */
const MoveCallbackModal = ({
  row,
  now,
  onClose,
  onMoved,
}: {
  row: CallbackRow | null;
  now: Date;
  onClose: () => void;
  onMoved: () => void;
}) => {
  const [pick, setPick] = useState<string>('h2');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [why, setWhy] = useState('');

  useEffect(() => {
    if (!row) return;
    setPick('h2');
    setDate('');
    setTime('10:00');
    setWhy('');
  }, [row]);

  const choices = useMemo(() => quickTimes(now), [now]);

  const { mutateAsync, isPending } = useMutation({ mutationFn: createEventAndTask });

  if (!row) return null;

  const target: Date | null =
    pick === 'custom'
      ? date
        ? new Date(`${date}T${time || '10:00'}`)
        : null
      : choices.find((c) => c.key === pick)?.at || null;
  const targetProblem = !target
    ? 'Pick a date first.'
    : Number.isNaN(target.getTime())
      ? 'That date cannot be read.'
      : target.getTime() <= Date.now()
        ? 'Pick a time in the future.'
        : target.getTime() - Date.now() > MAX_AHEAD_MS
          ? 'Up to 30 days ahead.'
          : '';
  const isCampaign = row.source === 'LEAD';
  const refusal = isCampaign ? CAMPAIGN_MOVE_REFUSAL : targetProblem;
  const zone = row.zone || browserZone;

  const save = async () => {
    if (refusal || !target) return;
    const task = row.raw || {};
    /* The calendar's own edit: `eventTaskId` makes the save an update of
       that task. What the task already carries is sent back unchanged except
       the time (and the note, when one is given). `members` is left out on
       purpose: without it the server keeps the task's people as they are. */
    try {
      await mutateAsync({
        eventTaskId: row.id,
        name: task.name,
        startTime: wallTimeIn(target, zone),
        timezone: zone,
        description: why.trim() ? why.trim() : task.description,
        category: 'TASK',
        mode: task.mode || 'CALL',
        reminder: task.reminder,
        reminderMode: Array.isArray(task.reminderMode) ? task.reminderMode : [],
        /* So the reminder fires again at the new time. */
        ...(task.reminder ? { reminderStatus: 'PENDING' } : {}),
        requestStatus: 'CALLBACK_SCHEDULED',
        source: task.source,
        sipCallId: task.sipCallId ?? null,
        didNumber: task.didNumber || '',
        details: task.details,
      });
      handleAlert({ text: `Moved to ${whenWords(target, new Date())}. You will be reminded then.`, type: 'success' });
      onMoved();
    } catch (error: any) {
      handleAlert({
        text: `Could not move the callback: ${
          error?.response?.data?.error?.message || error?.message || 'the server refused'
        }.`,
        type: 'error',
      });
    }
  };

  return (
    <Modal
      open={Boolean(row)}
      onClose={() => (!isPending ? onClose() : undefined)}
      title={`Move ${row.name}'s callback`}
      icon={CalendarClock}
      width={520}
      label="Reschedule callback"
      foot={
        <>
          <span className="grow" />
          <Btn disabled={isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn tone="primary" icon={Check} reason={refusal} disabled={isPending} onClick={() => void save()}>
            {isPending ? 'Moving…' : 'Move the callback'}
          </Btn>
        </>
      }
    >
      <KV k="Contact" v={row.phone ? `${row.name} · ${row.phone}` : row.name} />
      <KV k="Booked on" v={SOURCE_WORDS[row.source]} />
      <KV k="Booked for" v={bookedFor(row, now)} />

      {isCampaign ? (
        <Notice tone="warn" style={{ marginTop: 12 }}>
          <span>
            <b>Not live yet for campaign callbacks.</b> Its time in the dialler is kept on the lead, which this list
            can't reach — moving it here would move only your reminder. <Soon />
          </span>
        </Notice>
      ) : null}

      <p className="cx-ruleh">When should they come back?</p>
      <div className="cx-cb-q">
        {choices.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`cx-chip big${pick === c.key ? ' on' : ''}`}
            aria-pressed={pick === c.key}
            disabled={isCampaign}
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
          disabled={isCampaign}
          onClick={() => setPick('custom')}
        >
          Pick a date
        </button>
      </div>
      {pick === 'custom' && !isCampaign ? (
        <div className="cx-cb-dt">
          <input className="cx-inp" type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input className="cx-inp" type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      ) : null}

      <p className="cx-ruleh">Why (saved on the callback — the customer sees nothing)</p>
      <input
        className="cx-inp"
        placeholder="Asked for a later time"
        value={why}
        disabled={isCampaign}
        onChange={(e) => setWhy(e.target.value)}
      />

      <Notice icon={Shield} style={{ marginTop: 12, marginBottom: 0 }}>
        Up to 30 days ahead. The time you pick is your own time{browserZone ? ` (${browserZone})` : ''}
        {zone && zone !== browserZone ? `; it is saved in ${zone}, the zone it was booked in` : ''}.
      </Notice>
    </Modal>
  );
};

/* ---- Pass it on (cbPassModal) ---- */
const PassCallbackModal = ({ row, now, onClose }: { row: CallbackRow | null; now: Date; onClose: () => void }) => {
  if (!row) return null;
  return (
    <Modal
      open={Boolean(row)}
      onClose={onClose}
      title={`Pass ${row.name}'s callback on`}
      icon={ArrowRightLeft}
      width={500}
      label="Pass the callback on"
      foot={
        <>
          <Soon />
          <span className="grow" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="primary" icon={Check} reason={PASS_REFUSAL}>
            Pass it on
          </Btn>
        </>
      }
    >
      <KV k="Contact" v={row.phone ? `${row.name} · ${row.phone}` : row.name} />
      <KV k="Booked on" v={SOURCE_WORDS[row.source]} />
      <KV k="Due" v={bookedFor(row, now)} />

      <p className="cx-ruleh">Who should take it?</p>
      <button type="button" className="cx-prow" disabled title={PASS_REFUSAL}>
        <span className="cx-av">
          <Users aria-hidden="true" width={16} height={16} />
        </span>
        <div>
          <b>Anyone on the team</b>
          <span>The first one free at its time gets it</span>
        </div>
      </button>
      <button type="button" className="cx-prow dashed" disabled title={PASS_REFUSAL}>
        <span className="cx-av">
          <Phone aria-hidden="true" width={16} height={16} />
        </span>
        <div>
          <b>One person on the team</b>
          <span>The callback doesn't record its campaign's team, so nobody can be listed here yet</span>
        </div>
      </button>

      <Notice tone="warn" style={{ marginTop: 6, marginBottom: 0 }}>
        <span>
          <b>Not live yet.</b> A callback stays with whoever booked it. To leave one to the team, choose “Anyone on
          the team” when you book it at wrap-up.
        </span>
      </Notice>
    </Modal>
  );
};

export default CallbacksPage;
