/* ============================================================
   Campaign workspace — small data pieces the screen draws from.

   - useMyCampaignFigures: this person's own reached calls and talk time per
     campaign, today, read from the agent-day report (the same source as
     "My results"). An agent is answered with their own rows only; anybody
     else is asked for their own user and filtered again here, so a card
     never shows another person's figures as "yours".
   - useParkedCalls / ParkedCallsList: the company park lot read from the
     `park-lots` socket feed the park board already uses, drawn as the
     prototype's rows (slot, caller, number, who parked it, wait, Pick up).
   - UpdatesFeed: the campaign-related entries of the notification list that
     is already loaded for the bell. Nothing is invented: no entries, no rows.

   Presentation only: no join, leave, ring or duty logic lives here.
   ============================================================ */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Pause, Inbox, Megaphone, Phone, Play, Users } from 'lucide-react';
import { useAgentDay, browserTimeZone } from '@/hooks/use-agent-day';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { clockText } from '@/lib/agent-day';
import { byCampaign } from '@/pages/auto-dialer/reports/report-data';
import { PARK_POLL_MS, claimPickup, parkedRowsFrom, type ParkedCall } from '@/pages/phone/console/parked-calls-strip';
import { mmss } from '@/pages/phone/console/use-console-call';
import { Btn, Empty, Tag } from '@/pages/auto-dialer/shared/cx';

/* ---- my figures, today ---- */

export type MyFigures = { reached: number; talk: number; wrapup: number; talkText: string; wrapText: string };

const todayIn = (timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
      new Date(),
    );
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

export const useMyCampaignFigures = (userUuid: string, enabled: boolean) => {
  const timezone = browserTimeZone();
  const today = todayIn(timezone);
  const report = useAgentDay(
    'preview',
    { date_from: today, date_to: today, timezone, ...(userUuid ? { user_uuids: [userUuid] } : {}) },
    { enabled: enabled && Boolean(userUuid), refetchInterval: 60 * 1000 },
  );
  const byId = useMemo(() => {
    const mine = report.rows.filter((row) => !row?.user_uuid || String(row.user_uuid) === userUuid);
    const map = new Map<string, MyFigures>();
    byCampaign(mine).forEach((row) =>
      map.set(row.campaignId, {
        reached: row.reached,
        talk: row.talk,
        wrapup: row.wrapup,
        talkText: clockText(row.talk),
        wrapText: clockText(row.wrapup),
      }),
    );
    return map;
  }, [report.rows, userUuid]);
  return { byId, isPending: report.isPending, isError: report.isError, refetch: report.refetch };
};

/* ---- the park lot ---- */

export const useParkedCalls = (active: boolean) => {
  const { socketEventsManager } = useSocketEvents();
  const [rows, setRows] = useState<ParkedCall[]>([]);
  const [ready, setReady] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!socketEventsManager || typeof socketEventsManager.emit !== 'function') return;
    let alive = true;
    const ask = () => {
      try {
        socketEventsManager.emit('park-lots', { data: {} }, (resp: any) => {
          if (!alive) return;
          setRows(parkedRowsFrom(resp));
          setReady(resp?.ok === true);
          setTick(0);
        });
      } catch {
        /* the hub is away; keep what we last knew */
      }
    };
    ask();
    /* Open: as live as the park board. Closed: just often enough that the
       count on the link is not stale. */
    const timer = window.setInterval(ask, active ? PARK_POLL_MS : 20 * 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [socketEventsManager, active]);

  useEffect(() => {
    if (!active || rows.length === 0) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active, rows.length]);

  return { rows, ready, tick };
};

const callerTitle = (row: ParkedCall) =>
  (row.caller_name && row.caller_name !== row.caller_number ? row.caller_name : '') ||
  row.caller_number ||
  'Number withheld';

export const ParkedCallsList = ({
  rows,
  ready,
  tick,
  onPicked,
}: {
  rows: ParkedCall[];
  ready: boolean | null;
  tick: number;
  onPicked: () => void;
}) => {
  const dialpad = useDialpad();
  const navigate = useNavigate();

  /* The park board's own pick-up, step for step: the Phone screen takes the
     call by dialling the slot's code. */
  const pickUp = (row: ParkedCall) => {
    if (!dialpad.isRegistered) {
      toast.error('Your phone is not connected yet. Open Phone and try again.');
      navigate('/phone');
      return;
    }
    navigate('/phone');
    if (!claimPickup(row.pickup)) return;
    if (!dialpad.makeCall(row.pickup)) {
      toast.error(`Could not pick up the call on ${row.pickup}.`);
      return;
    }
    onPicked();
  };

  if (ready === null) return <p className="cx-ws-mlead">Checking the park lot…</p>;
  if (ready === false && !rows.length) return <p className="cx-ws-mlead">The park lot could not be read. Retrying.</p>;
  if (!rows.length) {
    return (
      <Empty
        icon={Inbox}
        title="No calls are parked"
        text="A parked call is one somebody put on the system to hold, not on their own phone — so anyone can pick it up."
      />
    );
  }
  return (
    <div className="cx-ws-pks">
      {rows.map((row) => {
        const title = callerTitle(row);
        return (
          <div key={`${row.slot}-${row.uuid}`} className="cx-ws-pk">
            <span className="cx-ws-pkslot">*{row.slot}</span>
            <div className="cx-ws-pkm">
              <b>{title}</b> <small>the caller</small>
              {row.caller_number && row.caller_number !== title ? <div className="cx-ws-pknum">{row.caller_number}</div> : null}
              <div className="cx-ws-pktags">
                {row.parked_by ? <Tag icon={Users}>Parked by {row.parked_by}</Tag> : <Tag icon={Users}>Parked on the system</Tag>}
              </div>
            </div>
            <div className="cx-ws-pkr">
              <span className="cx-ws-pkt">{mmss(row.seconds + tick)}</span>
              <Btn tone="good" icon={Phone} onClick={() => pickUp(row)}>
                Pick up
              </Btn>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ---- updates for you ---- */

const FEED_SHOWN = 5;

const feedIcon = (text: string) => {
  if (/paus|stop|ended|finish/i.test(text)) return { Icon: Pause, tone: 'warn' };
  if (/start|resum|running/i.test(text)) return { Icon: Play, tone: 'ok' };
  if (/added|assign|team|member/i.test(text)) return { Icon: Users, tone: 'acc' };
  return { Icon: Megaphone, tone: 'acc' };
};

const whenText = (value: unknown) => {
  const date = new Date(value as any);
  if (Number.isNaN(date.getTime())) return '';
  const same = new Date().toDateString() === date.toDateString();
  const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return same ? hhmm : `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${hhmm}`;
};

export const UpdatesFeed = () => {
  const { notificationArr } = useSocketEvents();
  const items = useMemo(
    () =>
      (Array.isArray(notificationArr) ? notificationArr : [])
        .filter((n: any) => /campaign/i.test(`${n?.type || ''} ${n?.description || ''}`))
        .slice(0, FEED_SHOWN),
    [notificationArr],
  );
  return (
    <>
      <div className="cx-section-h">
        <h3>Updates for you</h3>
        <span>also sent as notifications</span>
      </div>
      <div className="cx-card cx-ws-feed">
        {items.length ? (
          <div className="cx-list">
            {items.map((n: any, index: number) => {
              const text = String(n?.description || 'Campaign update');
              const { Icon, tone } = feedIcon(text);
              return (
                <div key={String(n?._id || index)} className="cx-row">
                  <div className={`cx-ws-feedic ${tone}`}>
                    <Icon aria-hidden="true" />
                  </div>
                  <div className="cx-ws-feedt">{text}</div>
                  <div className="cx-ws-feedw">{whenText(n?.createdAt)}</div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty
            icon={Megaphone}
            title="Nothing new about your campaigns"
            text="Campaign notices sent to your bell show here too."
          />
        )}
      </div>
    </>
  );
};
