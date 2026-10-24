import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useAgentDay } from '@/hooks/use-agent-day';
import { useRecordingAccess } from '@/hooks/use-recording-access';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { listCoachingTeams, myCoachingTeams } from '@/services/api';
import { filterInboxApiConversations, getInboxApiInboxes, type InboxApiConversation } from '@/services/api/inbox-api';
import { useAnalyticsAccess } from '../access';
import { all, channelLabel, created, eq } from '../contact-centre/digital-data';
import { errorWords, monitorActionLabel, sessionSeconds, topicName, useAiTopics, useCoachingNotes, useMonitorSessions } from '../data/gap-reports';
import { dayLabel, dayOf, daysIn } from '../data/phone-data';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, fmtPhone, fmtTalk, hhmm, mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, Panel, Pill, SampleNote, SkelBlock } from '../kit/ui';
import { ITEM_BY_ID } from '../nav';
import CallDetails from '../phone/call-details';
import { presenceFor } from '../phone/presence-model';
import { useWfSummary } from '../workforce/data';
import { todayBody, useActiveCalls, useMeUuid, usePersonCallRows } from './data';
import { personPath } from './links';
import type { PersonCtx } from './person-ctx';
import { NeedsNote, Sources, clockOf } from './parts';

/* The per-person reports added on 20 Oct 2026: voicemail and recordings,
   missed calls to return, sign-ins and devices, campaign calls, inbox
   conversations by assignee, who monitored them, coaching notes, coaching
   teams and what their calls were about. Each one reads a source 695 has, or
   a report from CONTRACT-backend-gaps.md once the server says it has it. */

const datesOf = (range: PersonCtx['range']) => ({ from: range.value.from.slice(0, 10), to: range.value.to.slice(0, 10) });
const when = (at: unknown) => (at && moment(at as any).isValid() ? moment(at as any).format('D MMM, HH:mm') : '');
const partyOf = (s: any) => String(s?.name || '').trim() || fmtPhone(s?.number) || String(s?.extension || '').trim() || 'Number not sent';
const numberOf = (s: any) => String(s?.number || '').replace(/[^\d+]/g, '');
const isIn = (r: any) => String(r?.direction || '').toLowerCase() === 'in';
const isOut = (r: any) => String(r?.direction || '').toLowerCase() === 'out';
const talked = (r: any) => (Number(r?.talk_seconds) || 0) > 0;

/** ?call=<id> opens a call's details over the tab, as everywhere in Analytics. */
export const useCallParam = () => {
  const [params, setParams] = useSearchParams();
  const openId = params.get('call') || '';
  const open = useCallback(
    (id: string) => {
      const p = new URLSearchParams(params);
      p.set('call', id);
      setParams(p);
    },
    [params, setParams],
  );
  const close = useCallback(() => {
    const p = new URLSearchParams(params);
    p.delete('call');
    setParams(p, { replace: true });
  }, [params, setParams]);
  return { openId, open, close };
};

/** Was this unanswered call returned: a later call out to the number, or a later answered call from it. */
const returnedBy = (missed: any, rows: any[]) => {
  const num = numberOf(missed?.from);
  if (!num) return null;
  const at = Date.parse(String(missed?.start));
  return (
    rows
      .filter((r) => Date.parse(String(r?.start)) > at)
      .filter((r) => (isOut(r) && numberOf(r?.to) === num) || (isIn(r) && talked(r) && numberOf(r?.from) === num))
      .sort((a, b) => Date.parse(String(a.start)) - Date.parse(String(b.start)))[0] || null
  );
};

const OpenCall = ({ id, label, onOpen }: { id?: string; label: string; onOpen: (id: string) => void }) =>
  id ? (
    <button type="button" className="ab-ct-open" onClick={() => onOpen(String(id))}>
      {label}
    </button>
  ) : (
    <>{label}</>
  );

/* ======================================================================== Calls › missed calls to return */

export const MissedToReturn = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, range, first, own } = ctx;
  const calls = usePersonCallRows(uuid, range.body, { pages: 5 });
  const { openId, open, close } = useCallParam();
  const missed = useMemo(
    () =>
      calls.rows
        .filter((r: any) => isIn(r) && !talked(r) && ['missed', 'abandoned', 'voicemail', 'no_answer'].includes(String(r?.outcome || '').toLowerCase()))
        .map((r: any) => ({ r, back: returnedBy(r, calls.rows) })),
    [calls.rows],
  );
  const open_ = missed.filter((m) => !m.back);
  if (!calls.on) return null;
  return (
    <Panel
      title={`Missed calls to return (${calls.isPending ? '…' : fmtN(open_.length)})`}
      flush
      right={<span className="ab-muted ab-small">Unanswered calls to {own ? 'you' : first}, and whether the number was called back</span>}
    >
      {calls.isPending ? (
        <SkelBlock table rows={3} label="Loading missed calls…" />
      ) : missed.length ? (
        <div className="ab-tw">
          <table className="ab-table" data-testid="person-missed">
            <thead>
              <tr>
                <th>When</th>
                <th>From</th>
                <th>Number</th>
                <th>How it ended</th>
                <th>Returned</th>
              </tr>
            </thead>
            <tbody>
              {missed.slice(0, 15).map(({ r, back }) => (
                <tr key={r.id || r.sipcall_id}>
                  <td className="ab-tnum ab-small">
                    <OpenCall id={r.id || r.sipcall_id} label={when(r.start)} onOpen={open} />
                  </td>
                  <td>{partyOf(r.from)}</td>
                  <td className="pr-mono">{fmtPhone(r?.from?.number)}</td>
                  <td>{String(r.outcome || 'missed').toLowerCase() === 'voicemail' ? <Pill tone="mute">Left a voicemail</Pill> : <Pill tone="warn">Missed</Pill>}</td>
                  <td>{back ? <Pill tone="good">{isOut(back) ? `Called back ${when(back.start)}` : `Rang again, answered ${when(back.start)}`}</Pill> : <Pill tone="crit">Not yet</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
          No unanswered calls in these dates.
        </p>
      )}
      {calls.total > calls.rows.length ? (
        <div style={{ padding: '0 14px 10px' }}>
          <SampleNote shown={calls.rows.length} total={calls.total} />
        </div>
      ) : null}
      {openId ? <CallDetails id={openId} seed={null} showCost={ctx.reach === 'company' || ctx.reach === 'location'} onClose={close} /> : null}
    </Panel>
  );
};

/* ======================================================================== Voicemail & recordings */

export const VoicemailTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, ext, range, own, first } = ctx;
  const { features } = useCompanyFeatures();
  const { canPlayRecording } = useRecordingAccess();
  const vm = usePersonCallRows(uuid, range.body, { pages: 2, direction: 'voicemail' });
  const callsAll = usePersonCallRows(uuid, range.body, { pages: 5 });
  const { openId, open, close } = useCallParam();
  const recorded = useMemo(() => callsAll.rows.filter((r: any) => r?.has_recording), [callsAll.rows]);
  const voicemails = useMemo(() => vm.rows.map((r: any) => ({ r, back: returnedBy(r, callsAll.rows) })), [vm.rows, callsAll.rows]);
  const mayListen = Boolean(features?.plan_features?.reports?.action?.call_recording_listen);
  /* The same rule the call panel applies: the viewer's own calls against the company's recording policy. */
  const access = canPlayRecording({ extension: ext, direction: 'outbound' });
  const playWords = !mayListen
    ? 'Your plan or role does not include listening to recordings.'
    : !access.allowed
      ? access.message || 'The company’s recording policy does not let you play these.'
      : 'Open a call to play its recording or voicemail.';

  const byDay = useMemo(() => {
    const days = daysIn(range.value.from, range.value.to);
    const v = new Map<string, number>();
    const rec = new Map<string, number>();
    vm.rows.forEach((r: any) => v.set(dayOf(r.start), (v.get(dayOf(r.start)) || 0) + 1));
    recorded.forEach((r: any) => rec.set(dayOf(r.start), (rec.get(dayOf(r.start)) || 0) + 1));
    return days.map((d) => ({ label: dayLabel(d), vm: v.get(d) || 0, rec: rec.get(d) || 0 }));
  }, [vm.rows, recorded, range.value.from, range.value.to]);

  useExportRows(
    own ? 'my-voicemail-recordings' : 'person-voicemail-recordings',
    ['When', 'Kind', 'Direction', 'Other party', 'Number', 'Talk (s)', 'Returned'],
    vm.isPending || callsAll.isPending
      ? null
      : [
          ...voicemails.map(({ r, back }) => [String(r.start || ''), 'Voicemail', 'In', partyOf(r.from), fmtPhone(r?.from?.number), Number(r.talk_seconds) || 0, back ? String(back.start) : 'No']),
          ...recorded.map((r: any) => [String(r.start || ''), 'Recording', String(r.direction || ''), partyOf(isOut(r) ? r.to : r.from), fmtPhone(isOut(r) ? r?.to?.number : r?.from?.number), Number(r.talk_seconds) || 0, '']),
        ],
  );

  if (!vm.on && vm.ready)
    return <NeedsNote>Voicemail and recordings for one person are read from the exact call list (report/calls/list with user_uuids), which this server does not have yet.</NeedsNote>;

  const recTalk = recorded.reduce((s: number, r: any) => s + (Number(r.talk_seconds) || 0), 0);
  const unreturned = voicemails.filter((x) => !x.back).length;
  return (
    <>
      <Kpis
        items={[
          { label: 'Voicemails', icon: 'vm', value: vm.isPending ? 'Loading' : fmtN(vm.total), sub: `left for ${own ? 'you' : first}` },
          { label: 'Not returned', icon: 'miss', value: vm.isPending || callsAll.isPending ? 'Loading' : fmtN(unreturned), sub: 'no call back to the number yet', tone: unreturned ? 'warn' : '' },
          { label: 'Recorded calls', icon: 'rec', value: callsAll.isPending ? 'Loading' : fmtN(recorded.length), sub: `of ${fmtN(callsAll.rows.length)} calls read` },
          { label: 'Recorded talk', icon: 'clock', value: callsAll.isPending ? 'Loading' : fmtTalk(recTalk) },
          { label: 'Playback', icon: 'play', value: mayListen && access.allowed ? 'Allowed' : 'Not allowed', sub: mayListen && access.allowed ? 'from the call panel' : 'plan, role or policy', tone: mayListen && access.allowed ? '' : 'warn' },
        ]}
      />
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        {playWords}
      </p>
      {byDay.length > 1 ? (
        <Panel title="Voicemails and recorded calls by day">
          {vm.isPending || callsAll.isPending ? (
            <SkelBlock rows={3} />
          ) : (
            <StackBars
              data={byDay}
              grouped
              keys={[
                { key: 'vm', label: 'Voicemails' },
                { key: 'rec', label: 'Recorded calls' },
              ]}
              height={170}
            />
          )}
        </Panel>
      ) : null}
      <div className="ab-cols2">
        <Panel title={`Voicemail (${fmtN(vm.total)})`} flush>
          {vm.isPending ? (
            <SkelBlock table rows={3} label="Loading voicemail…" />
          ) : voicemails.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-voicemail">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>From</th>
                    <th>Returned</th>
                  </tr>
                </thead>
                <tbody>
                  {voicemails.slice(0, 20).map(({ r, back }) => (
                    <tr key={r.id || r.sipcall_id}>
                      <td className="ab-tnum ab-small">
                        <OpenCall id={r.id || r.sipcall_id} label={when(r.start)} onOpen={open} />
                      </td>
                      <td className="wrap-sm">
                        {partyOf(r.from)}
                        {r?.from?.number && r?.from?.name ? <small className="pr-mono" style={{ display: 'block' }}>{r.from.number}</small> : null}
                      </td>
                      <td>{back ? <Pill tone="good">{when(back.start)}</Pill> : <Pill tone="warn">Not yet</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No voicemail in these dates.
            </p>
          )}
        </Panel>
        <Panel title={`Recorded calls (${fmtN(recorded.length)})`} flush>
          {callsAll.isPending ? (
            <SkelBlock table rows={3} label="Loading recordings…" />
          ) : recorded.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-recordings">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>With</th>
                    <th className="n">Talk</th>
                  </tr>
                </thead>
                <tbody>
                  {recorded.slice(0, 20).map((r: any) => (
                    <tr key={r.id || r.sipcall_id}>
                      <td className="ab-tnum ab-small">
                        <OpenCall id={r.id || r.sipcall_id} label={when(r.start)} onOpen={open} />
                      </td>
                      <td className="wrap-sm">
                        {isOut(r) ? 'To ' : isIn(r) ? 'From ' : ''}
                        {partyOf(isOut(r) ? r.to : r.from)}
                      </td>
                      <td className="n">{mmss(Number(r.talk_seconds) || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No recorded calls in these dates.
            </p>
          )}
        </Panel>
      </div>
      {callsAll.total > callsAll.rows.length ? <SampleNote shown={callsAll.rows.length} total={callsAll.total} /> : null}
      <Sources>
        Voicemail from the exact call list asked for voicemail only (report/calls/list, direction voicemail, user_uuids); recorded calls are this person’s
        calls with a recording (has_recording). “Returned” is a later call out to the same number, or a later answered call from it, in the calls read.
        Playback follows the plan’s call-recording permission and the company’s recording policy, as in the call panel.
      </Sources>
      {openId ? <CallDetails id={openId} seed={null} showCost={ctx.reach === 'company' || ctx.reach === 'location'} onClose={close} /> : null}
    </>
  );
};

/* ======================================================================== Activity & sign-ins */

interface ActEvent {
  activity: string;
  timestamp: string;
  data?: any;
}

const ACT_WAIT_MS = 12000;

/** Why the presence service would not list the sessions: outside the viewer's reach, or it could not check. */
type Refusal = 'scope' | 'unavailable' | null;
const REFUSAL_WORDS: Record<'scope' | 'unavailable', string> = { scope: 'Not available to you', unavailable: 'Can’t check right now' };

/**
 * The person's sign-in and sign-out events, asked of the presence service over
 * the socket (user-activity-list). Asked with its own acknowledgement and its
 * own timer rather than through the shared activity list and loader, which
 * every page's asks overwrite: a long range whose answer arrived after another
 * ask, or never arrived, used to leave this page saying "Loading" for ever.
 */
const useActivitySessions = (userUuid: string, from: string, to: string) => {
  const { socketEventsManager, isSocketConnected } = useSocketEvents() as any;
  const { user } = useUser() as any;
  const domain = user?.sip_credentials?.domain;
  const timezone = user?.settings?.operational_hours?.regional?.timezone?.value || 'America/Denver';
  const canAsk = Boolean(domain && isSocketConnected && socketEventsManager && typeof socketEventsManager.emit === 'function');
  const [state, setState] = useState<{ asked: string; events: ActEvent[] | null; failed: boolean; refused: Refusal }>({ asked: '', events: null, failed: false, refused: null });
  const key = `${userUuid}|${from}|${to}`;
  useEffect(() => {
    if (!canAsk || !userUuid) return undefined;
    let done = false;
    setState({ asked: key, events: null, failed: false, refused: null });
    const finish = (events: ActEvent[] | null, refused: Refusal = null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      setState({ asked: key, events: refused ? null : events, failed: !refused && events === null, refused });
    };
    const timer = window.setTimeout(() => finish(null), ACT_WAIT_MS);
    try {
      socketEventsManager.emit(
        'user-activity-list',
        { userId: userUuid, domain, interval: 'custom', start: '12:00 AM', end: '11:59 PM', timezone, startDate: from, endDate: to, activity: 'session' },
        (res: any) => {
          /* The presence service's scope check (apply-activity-scope.sh) answers a refusal with
             data: [] - that is "not yours to see" or "cannot check", never "no sessions". */
          const status = Number(res?.status);
          const code = String(res?.error_code || '');
          if (status === 403 || /^ACTIVITY_(NOT_IN_SCOPE|REQUESTER_UNKNOWN)$/.test(code)) return finish(null, 'scope');
          if (status === 503 || code === 'ACTIVITY_SCOPE_UNAVAILABLE') return finish(null, 'unavailable');
          const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : null;
          finish(list ? (list.flatMap((d: any) => (Array.isArray(d?.activity) ? d.activity : [])) as ActEvent[]) : null);
        },
      );
    } catch {
      finish(null);
    }
    return () => {
      done = true;
      window.clearTimeout(timer);
    };
  }, [canAsk, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = state.asked === key;
  return { canAsk, events: mine ? state.events : null, failed: mine && state.failed, refused: mine ? state.refused : null };
};

/** online → offline pairs, oldest first; a session still open has no end. */
const sessionsOf = (events: ActEvent[]) => {
  const list = events
    .filter((e) => e?.activity === 'online' || e?.activity === 'offline')
    .map((e) => ({ ...e, at: moment.parseZone(e.timestamp).valueOf() }))
    .filter((e) => Number.isFinite(e.at))
    .sort((a, b) => a.at - b.at);
  const out: { start: number; end: number | null; device: string }[] = [];
  list.forEach((e) => {
    const device = String(e?.data?.device_type || e?.data?.device || e?.data?.deviceType || '').trim();
    const last = out[out.length - 1];
    if (e.activity === 'online') {
      if (last && last.end === null) return;
      out.push({ start: e.at, end: null, device });
    } else if (last && last.end === null) last.end = e.at;
  });
  return out;
};

const DEVICE: Record<string, string> = { browser: 'Web browser', desktop: 'Desktop app', mobile: 'Mobile app', ios: 'iPhone app', android: 'Android app', web: 'Web browser' };
const deviceWords = (d: string) => DEVICE[String(d || '').toLowerCase()] || (d ? d.charAt(0).toUpperCase() + d.slice(1) : 'Not said');

export const ActivityTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, ext, range, own, first, clock } = ctx;
  const { from, to } = datesOf(range);
  const { presence } = useActiveCalls();
  const now = presenceFor(presence, ext) as any;
  const devices: { device: string; since: number | null }[] = useMemo(
    () =>
      (Array.isArray(now?.sessions) ? now.sessions : []).map((s: any) => ({
        device: String(s?.device_type || s?.deviceType || ''),
        since: s?.joinTimestamp ? Date.parse(String(s.joinTimestamp)) || null : null,
      })),
    [now],
  );
  /* Live presence decides "signed in now"; a session it reports without a device list is still a sign-in. */
  const online = Boolean(now?.online);
  const summary = useWfSummary(from, to, clock.tz);
  const days = useMemo(
    () =>
      (summary.rows as any[])
        .filter((r) => String(r.user_uuid) === uuid)
        .sort((a, b) => String(b.date).localeCompare(String(a.date))),
    [summary.rows, uuid],
  );
  const act = useActivitySessions(uuid, range.value.from, range.value.to);
  const sessions = useMemo(() => (act.events ? sessionsOf(act.events) : []), [act.events]);
  /* The tiles read one source: the sessions from the activity log when the
     presence service answered, else the agent-day summary (shifts). An open
     session counts up to now only while presence says they are signed in. */
  const fromSessions = useMemo(() => {
    if (!act.events) return null;
    const nowMs = Date.now();
    /* The log answered for the range asked; only an open session is cut, at now. */
    const spans = sessions
      .map((x) => ({ a: x.start, b: Math.min(nowMs, x.end ?? (online ? nowMs : x.start)) }))
      .filter((x) => x.b > x.a)
      .sort((x, y) => x.a - y.a);
    const merged: { a: number; b: number }[] = [];
    spans.forEach((x) => {
      const last = merged[merged.length - 1];
      if (last && x.a <= last.b) last.b = Math.max(last.b, x.b);
      else merged.push({ ...x });
    });
    const dayKey = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: clock.tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
    const dayKeys = new Set<string>();
    sessions.forEach((x) => dayKeys.add(dayKey(x.start)));
    merged.forEach((x) => {
      for (let t = x.a; t < x.b; t += 6 * 3600 * 1000) dayKeys.add(dayKey(t));
      dayKeys.add(dayKey(x.b - 1));
    });
    return { days: dayKeys.size, seconds: merged.reduce((sum, x) => sum + (x.b - x.a) / 1000, 0) };
  }, [act.events, sessions, clock.tz, online]);
  const signedDays = days.filter((d) => Number(d.signed_in_s) > 0);
  const shiftTotal = signedDays.reduce((s, d) => s + (Number(d.signed_in_s) || 0), 0);
  const dayCount = fromSessions ? fromSessions.days : signedDays.length;
  const signedTotal = fromSessions ? fromSessions.seconds : shiftTotal;
  const tilesPending = fromSessions ? false : act.canAsk && !act.failed && !act.refused ? true : summary.isPending;
  const chart = useMemo(() => {
    const map = new Map(days.map((d) => [String(d.date), d]));
    return daysIn(from, to < clock.today ? to : clock.today).map((d) => {
      const r: any = map.get(d) || {};
      const onDuty = (Number(r.on_duty_s) || 0) / 3600;
      const brk = (Number(r.break_s) || 0) / 3600;
      const signed = (Number(r.signed_in_s) || 0) / 3600;
      return { label: dayLabel(d), duty: onDuty, brk, off: Math.max(0, signed - onDuty - brk) };
    });
  }, [days, from, to, clock.today]);

  useExportRows(
    own ? 'my-sign-ins' : 'person-sign-ins',
    ['Day', 'First sign-in', 'Last seen', 'Signed in (s)', 'On duty (s)', 'On break (s)'],
    summary.isPending ? null : days.map((d) => [d.date, d.first_start ? new Date(Number(d.first_start)).toISOString() : '', d.last_end ? new Date(Number(d.last_end)).toISOString() : '', Number(d.signed_in_s) || 0, Number(d.on_duty_s) || 0, Number(d.break_s) || 0]),
  );

  return (
    <>
      <Kpis
        items={[
          {
            label: 'Signed in now',
            icon: 'globe',
            value: online ? (devices.length ? `${devices.length} ${devices.length === 1 ? 'device' : 'devices'}` : 'Signed in') : 'Signed out',
            sub: online ? (devices.length ? devices.map((d) => deviceWords(d.device)).join(', ') : 'device not said') : 'no live session',
          },
          {
            label: 'Days signed in',
            icon: 'cal',
            value: tilesPending ? 'Loading' : fmtN(dayCount),
            sub: `${range.label.toLowerCase()} · ${fromSessions ? 'from the sign-in log' : 'from shifts'}`,
          },
          {
            label: 'Signed in, in all',
            icon: 'clock',
            value: tilesPending ? 'Loading' : hhmm(signedTotal),
            sub: dayCount ? `${hhmm(signedTotal / dayCount)} a day on average` : fromSessions ? 'from the sign-in log' : 'from shifts',
          },
          {
            label: 'Sessions',
            value: !act.canAsk ? 'Not available' : act.refused ? REFUSAL_WORDS[act.refused] : act.events ? fmtN(sessions.length) : act.failed ? 'No answer' : 'Loading',
            sub: 'app sessions started; a page reload starts a new one',
          },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="Signed in now" right={<span className="ab-live"><i aria-hidden="true" />Live</span>}>
          {online ? (
            <ul className="pp-dev" data-testid="person-devices">
              {devices.map((d, i) => (
                <li key={`${d.device}-${i}`}>
                  <b>{deviceWords(d.device)}</b>
                  <span className="ab-muted ab-small">{d.since ? `since ${when(d.since)}` : 'signed in'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ab-muted" style={{ margin: 0 }}>
              {own ? 'You are' : `${first} is`} not signed in on any device right now.
            </p>
          )}
        </Panel>
        <Panel title="Shift hours by day">
          {summary.isPending ? (
            <SkelBlock rows={3} />
          ) : chart.some((c) => c.duty || c.brk || c.off) ? (
            <StackBars
              data={chart}
              keys={[
                { key: 'duty', label: 'On duty' },
                { key: 'brk', label: 'On break' },
                { key: 'off', label: 'Signed in, off the queues' },
              ]}
              height={170}
              format={(v) => `${v.toFixed(1)} h`}
              whole={false}
            />
          ) : (
            <p className="ab-muted" style={{ margin: 0 }}>
              No signed-in time in these dates.
            </p>
          )}
        </Panel>
      </div>
      <div className="ab-cols2">
        <Panel title="Shifts, day by day" flush>
          {summary.isPending ? (
            <SkelBlock table rows={3} />
          ) : days.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-signin-days">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>First sign-in</th>
                    <th>Last seen</th>
                    <th className="n">Signed in</th>
                    <th className="n">On duty</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date}>
                      <td>
                        <b>{dayLabel(d.date)}</b>
                      </td>
                      <td className="ab-tnum">{d.first_start ? clockOf(Number(d.first_start), clock.tz) : ''}</td>
                      <td className="ab-tnum">{d.last_end ? clockOf(Number(d.last_end), clock.tz) : ''}</td>
                      <td className="n">{hhmm(Number(d.signed_in_s) || 0)}</td>
                      <td className="n">{hhmm(Number(d.on_duty_s) || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No shifts in these dates.
            </p>
          )}
        </Panel>
        <Panel title="Sign-in sessions" flush>
          {!act.canAsk ? (
            <p className="ab-muted ab-small" style={{ padding: '12px 16px', margin: 0 }}>
              Sessions are asked of the presence service over the live connection, which is not connected on this page.
            </p>
          ) : act.refused ? (
            <p className="ab-muted ab-small" style={{ padding: '12px 16px', margin: 0 }} data-testid="person-sessions-refused">
              {act.refused === 'scope'
                ? `${REFUSAL_WORDS.scope}: the presence service lists sign-ins only for people inside your reach.`
                : `${REFUSAL_WORDS.unavailable}: the presence service could not check who may see these sign-ins. Try again in a moment.`}
            </p>
          ) : act.failed ? (
            <p className="ab-muted ab-small" style={{ padding: '12px 16px', margin: 0 }}>
              The presence service did not answer. The day-by-day table beside this still shows each day’s first sign-in.
            </p>
          ) : !act.events ? (
            <SkelBlock table rows={3} label="Loading sessions…" />
          ) : sessions.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-sessions">
                <thead>
                  <tr>
                    <th>Signed in</th>
                    <th>Signed out</th>
                    <th className="n">Length</th>
                  </tr>
                </thead>
                <tbody>
                  {[...sessions]
                    .reverse()
                    .slice(0, 25)
                    .map((s, i) => (
                      <tr key={`${s.start}-${i}`}>
                        <td className="ab-tnum ab-small">
                          {when(s.start)}
                          {s.device ? <small className="ab-muted" style={{ display: 'block' }}>{deviceWords(s.device)}</small> : null}
                        </td>
                        <td className="ab-tnum ab-small">
                          {s.end ? when(s.end) : online && i === 0 ? <Pill tone="live">Still signed in</Pill> : <span className="ab-muted">No sign-out recorded</span>}
                        </td>
                        <td className="n">{s.end ? hhmm((s.end - s.start) / 1000) : ''}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No sign-in or sign-out in these dates.
            </p>
          )}
        </Panel>
      </div>
      <Sources>
        Signed in now from live presence (each device’s session). Days signed in, time signed in and sessions from the presence service’s
        activity log (user-activity-list, sessions only; every app load opens a session, so a page reload counts as one); when the log does not
        answer, the first two come from shifts. Shift hours and the day-by-day table are the agent-day summary (start shift to end shift: on duty, on break).
      </Sources>
    </>
  );
};

/* ======================================================================== Campaigns */

export const CampaignsTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, range, clock, own, first } = ctx;
  const { from, to } = datesOf(range);
  const preview = useAgentDay('preview', { date_from: from, date_to: to, timezone: clock.tz, user_uuids: [uuid] });
  const rows = useMemo(() => preview.rows.filter((r: any) => !r?.user_uuid || String(r.user_uuid) === uuid), [preview.rows, uuid]);
  const byCampaign = useMemo(() => {
    const acc = new Map<string, { id: string; name: string; reached: number; talk: number; wrapup: number; previewed: number }>();
    rows.forEach((r: any) => {
      const id = String(r?.campaign_id || '');
      if (!id) return;
      const cur = acc.get(id) || { id, name: String(r?.campaign_name || id), reached: 0, talk: 0, wrapup: 0, previewed: 0 };
      cur.reached += Number(r?.connected_calls) || 0;
      cur.talk += Number(r?.talk_seconds) || 0;
      cur.wrapup += Number(r?.wrapup_seconds) || 0;
      cur.previewed += Number(r?.leads_previewed) || 0;
      acc.set(id, cur);
    });
    return [...acc.values()].sort((a, b) => b.reached - a.reached);
  }, [rows]);
  const t = byCampaign.reduce((s, c) => ({ reached: s.reached + c.reached, talk: s.talk + c.talk, wrapup: s.wrapup + c.wrapup, previewed: s.previewed + c.previewed }), { reached: 0, talk: 0, wrapup: 0, previewed: 0 });

  useExportRows(
    own ? 'my-campaigns' : 'person-campaigns',
    ['Campaign', 'Calls connected', 'Talk (s)', 'Wrap-up (s)', 'Leads previewed', 'Avg handle (s)'],
    preview.isPending ? null : byCampaign.map((c) => [c.name, c.reached, c.talk, c.wrapup, c.previewed, c.reached ? Math.round((c.talk + c.wrapup) / c.reached) : '']),
  );

  return (
    <>
      <Kpis
        items={[
          { label: 'Campaigns worked', icon: 'mega', value: preview.isPending ? 'Loading' : fmtN(byCampaign.length) },
          { label: 'Calls connected', icon: 'phone', value: preview.isPending ? 'Loading' : fmtN(t.reached), sub: 'campaign calls that reached someone' },
          { label: 'Talk time', icon: 'clock', value: preview.isPending ? 'Loading' : hhmm(t.talk) },
          { label: 'Wrap-up', value: preview.isPending ? 'Loading' : hhmm(t.wrapup) },
          { label: 'Avg handle', value: preview.isPending ? 'Loading' : t.reached ? mmss((t.talk + t.wrapup) / t.reached) : 'No calls', sub: 'talk + wrap-up per call' },
          { label: 'Leads previewed', value: preview.isPending ? 'Loading' : fmtN(t.previewed) },
        ]}
      />
      {preview.truncated ? <p className="ab-small ab-muted" style={{ margin: 0 }}>The server cut this answer at its row limit; the figures are a part of the dates.</p> : null}
      <div className="ab-cols2">
        <Panel title="Calls connected, by campaign">
          {preview.isPending ? (
            <SkelBlock rows={3} />
          ) : byCampaign.length ? (
            <HBars items={byCampaign.map((c) => ({ label: c.name, value: c.reached }))} />
          ) : (
            <EmptyState title={`${own ? 'You' : first} made no campaign calls in these dates`} icon="mega" />
          )}
        </Panel>
        <Panel title="By campaign" flush>
          {preview.isPending ? (
            <SkelBlock table rows={3} />
          ) : preview.isError ? (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              The campaign figures could not be read.
            </p>
          ) : byCampaign.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-campaigns">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th className="n">Connected</th>
                    <th className="n">Talk</th>
                    <th className="n">Avg handle</th>
                  </tr>
                </thead>
                <tbody>
                  {byCampaign.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <b>{c.name}</b>
                      </td>
                      <td className="n">{fmtN(c.reached)}</td>
                      <td className="n">{hhmm(c.talk)}</td>
                      <td className="n">{c.reached ? mmss((c.talk + c.wrapup) / c.reached) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No campaign calls.
            </p>
          )}
        </Panel>
      </div>
      <Sources>From the agent-day campaign figures for this person (agent-day preview with user_uuids: campaign call logs by agent, connected calls, talk and wrap-up).</Sources>
    </>
  );
};

/* ======================================================================== Monitored by */

export const MonitoredBy = ({ ctx, compact }: { ctx: PersonCtx; compact?: boolean }) => {
  const { uuid, range, first, clock } = ctx;
  const today = useMemo(() => todayBody(), []);
  const body = compact ? { from: today.from, to: today.to, tz: today.tz, target_uuids: [uuid] } : { ...range.body, target_uuids: [uuid] };
  const s = useMonitorSessions(body);
  const rows = s.data?.rows || [];
  if (!s.on) {
    if (compact) return null;
    return (
      <Panel title="Monitored by">
        <NeedsNote>Who listened to, whisper-coached or barged into {first}’s calls is listed once the server logs monitoring sessions (call-queue monitor/sessions).</NeedsNote>
      </Panel>
    );
  }
  return (
    <Panel title={compact ? 'Monitored today' : 'Monitored by'} flush right={<span className="ab-muted ab-small">{compact ? 'Listen, whisper and barge on their calls today' : 'Every listen, whisper, barge or intercept on their calls'}</span>}>
      {s.isPending ? (
        <SkelBlock table rows={2} />
      ) : rows.length ? (
        <div className="ab-tw">
          <table className="ab-table" data-testid={compact ? 'person-monitored-today' : 'person-monitored'}>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th className="n">Length</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, compact ? 5 : 20).map((r) => {
                const secs = sessionSeconds(r);
                return (
                  <tr key={r.id}>
                    <td className="ab-tnum ab-small">{compact ? clockOf(r.started_at, clock.tz) : when(r.started_at)}</td>
                    <td>{r.actor_uuid ? <Link className="ab-plink" to={personPath(r.actor_uuid)}>{r.actor_name || 'A colleague'}</Link> : r.actor_name || 'A colleague'}</td>
                    <td>
                      <Pill tone="mute">{monitorActionLabel(r.action)}</Pill>
                    </td>
                    <td className="n">{secs == null ? (r.ended_at ? '' : <Pill tone="live">Now</Pill>) : mmss(secs)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
          Nobody monitored {first}’s calls {compact ? 'today' : 'in these dates'}.
        </p>
      )}
      {!compact && rows.length ? (
        <p className="pp-foot" style={{ padding: '8px 14px 12px' }}>
          A session is counted to the end of the call it joined: the switch does not say when the supervisor’s own leg hung up.
        </p>
      ) : null}
    </Panel>
  );
};

/* ======================================================================== Coaching: teams and notes */

const teamsOf = (res: any): any[] => {
  const r = res?.data?.data?.result;
  if (Array.isArray(r)) return r;
  if (Array.isArray(r?.rows)) return r.rows;
  return [...(Array.isArray(r?.coaching) ? r.coaching : []), ...(Array.isArray(r?.training) ? r.training : [])];
};
const inList = (list: any, uuid: string) => (Array.isArray(list) ? list : []).some((m: any) => String(m?.user_uuid || m?.uuid || '') === uuid);

export const CoachingPanel = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, own, first, reach } = ctx;
  const { isAdmin, levelOf } = useAnalyticsAccess();
  const me = useMeUuid();
  const allTeams = useQuery({ queryKey: ['coachingTeamsAll'], queryFn: () => listCoachingTeams({ page: 1, limit: 200 }), enabled: isAdmin, staleTime: 5 * 60 * 1000, retry: false });
  const mine = useQuery({ queryKey: ['myCoachingTeams'], queryFn: myCoachingTeams, staleTime: 5 * 60 * 1000, enabled: !isAdmin });
  const teams = useMemo(() => {
    const list = teamsOf(isAdmin ? allTeams.data : mine.data);
    const seen = new Set<string>();
    return list.filter((t) => {
      const k = String(t?.uuid || t?.name);
      if (seen.has(k)) return false;
      seen.add(k);
      return inList(t?.coaches, uuid) || inList(t?.trainees, uuid);
    });
  }, [isAdmin, allTeams.data, mine.data, uuid]);
  const iCoach = useMemo(() => teamsOf(mine.data).some((t) => inList(t?.coaches, me) && inList(t?.trainees, uuid)), [mine.data, me, uuid]);
  const notes = useCoachingNotes(uuid);
  /* The server's answer wins when it gives one (list access.write); else the contract's rule. */
  const canWrite = !own && (notes.write ?? (reach !== 'self' || iCoach));
  const canChange = (n: { author_uuid: string }) => isAdmin || String(n.author_uuid) === me;

  const [draft, setDraft] = useState('');
  const [tags, setTags] = useState('');
  const [editing, setEditing] = useState<{ id: string; note: string } | null>(null);
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const tagList = (s: string) =>
    s
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);

  const add = () => {
    const note = draft.trim();
    if (!note) return setError('Write the note first.');
    setError('');
    notes.create.mutate(
      { note, ...(tagList(tags).length ? { tags: tagList(tags) } : {}) },
      { onSuccess: () => { setDraft(''); setTags(''); }, onError: (e) => setError(errorWords(e, 'The note could not be saved.')) },
    );
  };

  return (
    <Panel
      title="Coaching"
      right={
        !own && levelOf(ITEM_BY_ID['cc-coaching']) !== 'none' ? (
          <Link to={ITEM_BY_ID['cc-coaching'].path} className="ab-btn sm">
            Open Coaching
          </Link>
        ) : null
      }
    >
      <div className="pp-coach" data-testid="person-coaching">
        <div className="pp-teams">
          <span className="ab-muted ab-small">Coaching teams</span>
          {(isAdmin ? allTeams.isPending : mine.isPending) ? (
            <SkelBlock rows={1} />
          ) : teams.length ? (
            <ul data-testid="person-coaching-teams">
              {teams.map((t) => (
                <li key={t.uuid || t.name}>
                  <b>{t.name}</b> <Pill tone={inList(t.coaches, uuid) ? 'good' : 'mute'}>{inList(t.coaches, uuid) ? 'Coach' : 'Trainee'}</Pill>
                  {inList(t.trainees, uuid) && Array.isArray(t.coaches) && t.coaches.length ? (
                    <small className="ab-muted"> coached by {t.coaches.map((c: any) => c?.name).filter(Boolean).join(', ')}</small>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ab-small" style={{ margin: 0 }}>
              {own ? 'You are' : `${first} is`} not in a coaching team{isAdmin ? '' : ' you can see'}.
            </p>
          )}
        </div>
        {!notes.on ? (
          notes.ready ? (
            <NeedsNote>Coaching notes about {own ? 'you' : first} are kept once the server has the coaching notes record (tenant coaching/notes); none are shown until then.</NeedsNote>
          ) : null
        ) : (
          <div className="pp-notes">
            <span className="ab-muted ab-small">Coaching notes{notes.rows.length ? ` (${notes.rows.length})` : ''}</span>
            {canWrite ? (
              <div className="pp-note-new">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={4000} placeholder={`A note for ${first}: what went well, what to work on`} aria-label="New coaching note" />
                <div className="pp-note-row">
                  <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags, comma separated (optional)" aria-label="Tags" />
                  <button type="button" className="ab-btn sm pri" onClick={add} disabled={notes.create.isPending}>
                    {notes.create.isPending ? 'Saving' : 'Add note'}
                  </button>
                </div>
              </div>
            ) : null}
            {error ? (
              <p className="pp-err" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            ) : null}
            {notes.isPending ? (
              <SkelBlock rows={2} />
            ) : notes.isError ? (
              <p className="ab-muted ab-small" style={{ margin: 0 }}>
                The notes could not be read.
              </p>
            ) : notes.rows.length ? (
              <ul className="pp-note-list" data-testid="person-notes">
                {notes.rows.map((n) => (
                  <li key={n.id} data-note={n.id}>
                    <div className="pp-note-h">
                      <b>{n.author_name || 'A colleague'}</b>
                      <span className="ab-muted ab-small">{when(n.created_at)}{n.updated_at && n.updated_at !== n.created_at ? ' · edited' : ''}</span>
                      {(n.tags || []).map((t) => (
                        <Pill key={t} tone="mute">
                          {t}
                        </Pill>
                      ))}
                    </div>
                    {editing?.id === n.id ? (
                      <div className="pp-note-new">
                        <textarea value={editing.note} rows={2} maxLength={4000} onChange={(e) => setEditing({ id: n.id, note: e.target.value })} aria-label="Edit coaching note" />
                        <div className="pp-note-row">
                          <button type="button" className="ab-btn sm" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="ab-btn sm pri"
                            disabled={notes.update.isPending || !editing.note.trim()}
                            onClick={() =>
                              notes.update.mutate(
                                { id: n.id, note: editing.note.trim(), ...(n.tags?.length ? { tags: n.tags } : {}) },
                                { onSuccess: () => setEditing(null), onError: (e) => setError(errorWords(e, 'The note could not be saved.')) },
                              )
                            }
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="pp-note-t">{n.note}</p>
                    )}
                    {n.sipcall_id ? (
                      <small className="ab-muted">About a call: <span className="pr-mono">{n.sipcall_id}</span></small>
                    ) : null}
                    {canChange(n) && editing?.id !== n.id ? (
                      confirm === n.id ? (
                        <div className="pp-note-row" role="group" aria-label="Delete this note?">
                          <span className="ab-small">Delete this note? It cannot be brought back.</span>
                          <button type="button" className="ab-btn sm" onClick={() => setConfirm('')}>
                            Keep it
                          </button>
                          <button
                            type="button"
                            className="ab-btn sm danger"
                            disabled={notes.remove.isPending}
                            onClick={() => notes.remove.mutate(n.id, { onSuccess: () => setConfirm(''), onError: (e) => setError(errorWords(e, 'The note could not be deleted.')) })}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <div className="pp-note-row">
                          <button type="button" className="ab-btn ghost sm" onClick={() => setEditing({ id: n.id, note: n.note })}>
                            Edit
                          </button>
                          <button type="button" className="ab-btn ghost sm" onClick={() => setConfirm(n.id)}>
                            Delete
                          </button>
                        </div>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ab-muted ab-small" style={{ margin: 0 }}>
                No coaching notes about {own ? 'you' : first} yet.
              </p>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
};

/* ======================================================================== What their calls were about */

export const TopicsPanel = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, range, own, first } = ctx;
  const t = useAiTopics({ ...range.body, user_uuids: [uuid] });
  if (!t.on)
    return t.ready ? (
      <Panel title="What their calls were about">
        <NeedsNote>Top topics for {own ? 'you' : first} come from the AI topics report (ai/report/topics), which this server does not have yet.</NeedsNote>
      </Panel>
    ) : null;
  const rows = t.data?.rows || [];
  const agent = (t.data?.by_agent || []).find((a) => String(a.user_uuid) === uuid);
  return (
    <Panel title={`What ${own ? 'your' : `${first}’s`} calls were about`} right={<Pill tone="ai">AI-generated · check before acting</Pill>}>
      {t.isPending ? (
        <SkelBlock rows={3} />
      ) : t.isError ? (
        <p className="ab-muted" style={{ margin: 0 }}>
          The topics could not be read.
        </p>
      ) : rows.length ? (
        <div data-testid="person-topics">
          <HBars items={rows.slice(0, 8).map((r) => ({ label: r.topic, value: Number(r.calls) || 0, tip: r.avg_sentiment == null ? undefined : `Average sentiment ${Number(r.avg_sentiment).toFixed(1)}` }))} />
          <p className="ab-small ab-muted" style={{ margin: '8px 0 0' }}>
            {agent?.top_topics?.length ? `Most often: ${agent.top_topics.map(topicName).filter(Boolean).slice(0, 3).join(', ')}. ` : ''}
            Counted from {fmtN(t.data?.measured_calls ?? agent?.calls ?? 0)} calls that have an AI recap; calls without one are not in these figures. A call
            can have more than one topic.
          </p>
        </div>
      ) : (
        <p className="ab-muted" style={{ margin: 0 }}>
          No calls with an AI recap in these dates.
        </p>
      )}
    </Panel>
  );
};

/* ======================================================================== Inbox conversations they are assigned */

const PAGE = 25;

export const PersonInbox = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, range, own, first } = ctx;
  const { from, to } = datesOf(range);
  const q = useQuery({
    queryKey: ['analyticsPersonInbox', uuid, from, to],
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const mine = eq('assignee_id', uuid);
      const inRange = created(from, to);
      const count = async (...c: any[]) => Number((await filterInboxApiConversations(all(inRange, mine, ...c))).data?.meta?.all_count) || 0;
      const [firstPage, resolved, pending, inboxes] = await Promise.all([
        filterInboxApiConversations(all(inRange, mine), 1),
        count(eq('status', 'resolved')),
        count(eq('status', 'pending')),
        getInboxApiInboxes().catch(() => null),
      ]);
      const total = Number(firstPage.data?.meta?.all_count) || 0;
      const names = new Map<number, string>();
      (Array.isArray((inboxes as any)?.data?.data) ? (inboxes as any).data.data : []).forEach((i: any) => names.set(Number(i.id), `${i.name}${channelLabel(i) ? ` · ${channelLabel(i)}` : ''}`));
      const list = firstPage.data?.data;
      return { total, resolved, pending, rows: (Array.isArray(list) ? list : []) as InboxApiConversation[], names };
    },
  });
  const d = q.data;
  const reply = (c: InboxApiConversation) => {
    const a = Date.parse(String(c.created_at));
    const b = c.first_reply_created_at ? Date.parse(String(c.first_reply_created_at)) : NaN;
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 1000 : null;
  };
  const replies = (d?.rows || []).map(reply).filter((v): v is number => v != null);
  const csat = (d?.rows || []).map((c) => Number(c.csat_rating)).filter((v) => Number.isFinite(v) && v > 0);
  const open = d ? Math.max(0, d.total - d.resolved - d.pending) : 0;
  return (
    <Panel title="Inbox conversations assigned to them" flush right={<span className="ab-muted ab-small">Customer channels in the Inbox: web chat, WhatsApp, e-mail and the rest</span>}>
      {q.isPending ? (
        <SkelBlock table rows={3} label="Loading conversations…" />
      ) : q.isError ? (
        <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
          The Inbox could not be read.
        </p>
      ) : (
        <>
          <div className="pp-strip" style={{ padding: '10px 14px' }} data-testid="person-inbox-counts">
            <div>
              <span>Assigned</span>
              <b>{fmtN(d!.total)}</b>
              <small>started in these dates</small>
            </div>
            <div>
              <span>Open</span>
              <b>{fmtN(open)}</b>
            </div>
            <div>
              <span>Pending</span>
              <b>{fmtN(d!.pending)}</b>
            </div>
            <div>
              <span>Resolved</span>
              <b>{fmtN(d!.resolved)}</b>
              <small>{d!.total ? fmtP((d!.resolved / d!.total) * 100) : ''}</small>
            </div>
            <div>
              <span>First reply</span>
              <b>{replies.length ? mmss(replies.reduce((a, b) => a + b, 0) / replies.length) : 'None'}</b>
              <small>latest {fmtN(d!.rows.length)} read</small>
            </div>
            <div>
              <span>CSAT</span>
              <b>{csat.length ? `${(csat.reduce((a, b) => a + b, 0) / csat.length).toFixed(1)} / 5` : 'None'}</b>
            </div>
          </div>
          {d!.rows.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-inbox">
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Inbox</th>
                    <th>Status</th>
                    <th className="n">First reply</th>
                  </tr>
                </thead>
                <tbody>
                  {d!.rows.slice(0, 10).map((c) => (
                    <tr key={c.id}>
                      <td className="ab-tnum ab-small">{when(c.created_at)}</td>
                      <td className="wrap-sm">{d!.names.get(Number(c.inbox_id)) || `Inbox ${c.inbox_id}`}</td>
                      <td>
                        <Pill tone={c.status === 'resolved' ? 'good' : c.status === 'pending' ? 'warn' : 'mute'}>{String(c.status || 'open').charAt(0).toUpperCase() + String(c.status || 'open').slice(1)}</Pill>
                      </td>
                      <td className="n">{reply(c) == null ? <span className="ab-muted ab-small">No reply yet</span> : mmss(reply(c))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '0 16px 12px', margin: 0 }}>
              No Inbox conversations assigned to {own ? 'you' : first} started in these dates.
            </p>
          )}
          {d!.total > PAGE ? (
            <div style={{ padding: '0 14px 10px' }}>
              <SampleNote shown={Math.min(PAGE, d!.rows.length)} total={d!.total} />
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
};
