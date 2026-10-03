/* The company's park lot as a board: one tile per slot (*71-*79).
 *
 * The Parked calls bar only exists inside the phone console, so a parked
 * caller was invisible to anyone looking at another screen. This board reads
 * the same feed (`park-lots`, answered by the call manager from the switch)
 * and can sit anywhere. A slot that holds a call shows who is waiting and for
 * how long; tapping it opens the phone and picks the call up there, which is
 * the same as dialling the slot's code.
 *
 * It is a view of the lot, not a control over it: every slot is always shown,
 * so "nothing parked" is a board of empty tiles rather than an absent widget.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { SquareParking } from 'lucide-react';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { mmss } from '@/pages/phone/console/use-console-call';
import {
  PARK_POLL_MS,
  claimPickup,
  parkedRowsFrom,
  type ParkedCall,
} from '@/pages/phone/console/parked-calls-strip';
import { PARK_SLOTS } from '@/pages/phone/console/call-park-panel';
import './call-park-board.css';

/** Who to show on a tile: the caller's name, else their number. */
export const parkedCallerTitle = (row: ParkedCall): string =>
  (row.caller_name && row.caller_name !== row.caller_number ? row.caller_name : '') ||
  row.caller_number ||
  'Number withheld';

/** Two characters for the avatar: initials of a name, last two digits of a number. */
export const parkedCallerInitials = (row: ParkedCall): string => {
  const name = row.caller_name && row.caller_name !== row.caller_number ? row.caller_name : '';
  const words = name.split(/[\s\-_.]+/).filter((word) => /[a-z]/i.test(word));
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  const digits = String(row.caller_number || '').replace(/\D/g, '');
  return digits ? digits.slice(-2) : '?';
};

interface Props {
  className?: string;
  /* 'board' (default): a tile per slot, as on the Call Park page.
     'strip': one compact bar for the dashboard - a chip per slot, a parked
     call's chip showing who and how long, and a link to the full page. */
  variant?: 'board' | 'strip';
  /* Pop a notice when a call lands in a slot while this is on screen (not for
     calls already parked when it first loads). */
  notify?: boolean;
}

const CallParkBoard = ({ className = '', variant = 'board', notify = false }: Props) => {
  const { socketEventsManager } = useSocketEvents();
  const dialpad = useDialpad();
  const navigate = useNavigate();
  const [rows, setRows] = useState<ParkedCall[]>([]);
  /** null until the lot has answered once; false when it could not be read */
  const [ready, setReady] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);
  /* Slots seen in the last answer, to tell a newly parked call from one that
     was already there; null until the first good answer. */
  const seenSlots = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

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
        /* the hub is away; keep whatever we last knew */
      }
    };
    ask();
    const timer = window.setInterval(ask, PARK_POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [socketEventsManager]);

  /* Wait times tick locally between polls so they read as live. */
  useEffect(() => {
    if (rows.length === 0) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [rows.length]);

  const bySlot = useMemo(() => {
    const map = new Map<string, ParkedCall>();
    rows.forEach((row) => map.set(String(row.slot), row));
    return map;
  }, [rows]);

  const retrieve = (row: ParkedCall) => {
    if (!dialpad.isRegistered) {
      toast.error('Your phone is not connected yet. Open Phone and try again.');
      navigate('/phone');
      return;
    }
    navigate('/phone');
    if (!claimPickup(row.pickup)) return; // a second tap on the same slot
    if (!dialpad.makeCall(row.pickup)) {
      toast.error(`Could not pick up the call on ${row.pickup}.`);
    }
  };

  /* A call that lands in a slot while the page is open: a notice with who and
     where (tap it to pick up), and the slot's chip pulses for a few seconds. */
  useEffect(() => {
    if (ready !== true) return;
    const now = new Set(rows.map((row) => String(row.slot)));
    const before = seenSlots.current;
    seenSlots.current = now;
    if (!before || !notify) return;
    const landed = rows.filter((row) => !before.has(String(row.slot)));
    if (!landed.length) return;
    landed.forEach((row) => {
      toast.info(`Call parked on *${row.slot}: ${parkedCallerTitle(row)}. Tap to pick up.`, {
        toastId: `park-${row.slot}-${row.pickup}`,
        onClick: () => retrieve(row),
      });
    });
    setFresh(new Set(landed.map((row) => String(row.slot))));
    const timer = window.setTimeout(() => setFresh(new Set()), 6000);
    return () => window.clearTimeout(timer);
  }, [rows, ready, notify]);

  const inUse = PARK_SLOTS.filter((slot) => bySlot.has(slot)).length;
  const status =
    ready === null
      ? 'Checking the park lot…'
      : ready === false
        ? 'The park lot could not be read. Retrying.'
        : `${inUse} of ${PARK_SLOTS.length} slots in use`;

  if (variant === 'strip') {
    return (
      <section className={`park-board park-strip ${className}`.trim()} aria-label="Call park">
        <div className="park-strip-title">
          <span className="park-strip-icon" aria-hidden="true">
            <SquareParking />
          </span>
          <span className="park-strip-words">
            <strong>Call Park</strong>
            <span role="status" className={inUse ? 'is-busy' : ''}>
              {ready === null
                ? 'Checking…'
                : ready === false
                  ? 'Retrying…'
                  : `${inUse} of ${PARK_SLOTS.length} in use`}
            </span>
          </span>
        </div>
        <ul className="park-strip-slots">
          {PARK_SLOTS.map((slot) => {
            const row = bySlot.get(slot);
            if (!row) {
              return (
                <li key={slot} className="park-chip is-empty" title={`*${slot} is free`}>
                  *{slot}
                </li>
              );
            }
            const title = parkedCallerTitle(row);
            return (
              <li key={slot}>
                <button
                  type="button"
                  className={`park-chip is-held${fresh.has(slot) ? ' is-fresh' : ''}`}
                  onClick={() => retrieve(row)}
                  title={`Pick up ${title} from ${row.pickup}`}
                >
                  <span className="park-chip-code">*{slot}</span>
                  <span className="park-chip-avatar" aria-hidden="true">
                    {parkedCallerInitials(row)}
                  </span>
                  <span className="park-chip-name">{title}</span>
                  <span className="park-chip-timer">{mmss(row.seconds + tick)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="park-strip-link" onClick={() => navigate('/call-park')}>
          Open Call Park
        </button>
      </section>
    );
  }

  return (
    <section className={`park-board ${className}`.trim()} aria-label="Call park">
      <header className="park-board-head">
        <h2>Call Park</h2>
        <p role="status">{status}</p>
      </header>
      <ul className="park-board-grid">
        {PARK_SLOTS.map((slot) => {
          const row = bySlot.get(slot);
          if (!row) {
            return (
              <li key={slot} className="park-tile is-empty">
                <span className="park-tile-code">*{slot}</span>
                <span className="park-tile-state">Empty</span>
              </li>
            );
          }
          const title = parkedCallerTitle(row);
          return (
            <li key={slot}>
              <button
                type="button"
                className="park-tile is-held"
                onClick={() => retrieve(row)}
                title={`Pick up ${title} from ${row.pickup}`}
              >
                <span className="park-tile-code">*{slot}</span>
                <span className="park-tile-avatar" aria-hidden="true">
                  {parkedCallerInitials(row)}
                </span>
                <strong className="park-tile-name">{title}</strong>
                {row.caller_number && row.caller_number !== title ? (
                  <span className="park-tile-number">{row.caller_number}</span>
                ) : null}
                <span className="park-tile-timer">{mmss(row.seconds + tick)}</span>
                {row.parked_by ? (
                  <span className="park-tile-by">parked by {row.parked_by}</span>
                ) : null}
                <span className="park-tile-action">Tap to retrieve</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default CallParkBoard;
