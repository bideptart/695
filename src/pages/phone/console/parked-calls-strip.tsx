/* The company's parked calls, shown where people park them.
 *
 * Park puts the other party in a slot (71-79) in the company's lot and the
 * switch reads the slot number to whoever parked it; until now a colleague had
 * to be told "dial *7 and 3" by voice. This strip asks the socket hub for the
 * lot every few seconds (`park-lots`, answered by the call manager from the
 * switch's own valet_info, read-only) and lists each parked call with who it
 * is, how long it has waited and a Pick up button that dials *<slot> (slots are 71-79).
 *
 * The bar was also meant to show calls that colleagues have ON HOLD
 * (`held-calls`) with a Take button. Nothing on 695's call manager answers that
 * request (`callcenter.held.calls` has no responder), so the held half was
 * always empty and every open strip sent a request every 5 s that timed out
 * after 8 s in socket-api (about 2,000-3,000 a day; Call Park spec, section g.4).
 * Until a responder exists the held feed is OFF: no request is sent, and the
 * held cards and their Take button are not shown (HELD_CALLS_FEED).
 *
 * Nothing is shown when nothing is parked, or the feed is unavailable: an
 * empty bar would be noise on every call. Polling stops when the strip unmounts. */
import { useEffect, useMemo, useState } from 'react';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { mmss } from './use-console-call';
import { Ic } from './icons';

export interface ParkedCall {
  slot: string;
  uuid: string;
  caller_number: string;
  caller_name: string;
  seconds: number;
  pickup: string;
  /** the extension that parked it; '' when the switch did not say */
  parked_by: string;
}

export const PARK_POLL_MS = 5000;

/** Whether the strip asks for colleagues' held calls (`held-calls`) and shows
 *  them with a Take button. Off: 695's call manager does not answer the
 *  request (no `callcenter.held.calls` responder), so it only ever timed out.
 *  Turn back on when the switch side exists. */
export const HELD_CALLS_FEED = false as boolean;

/** A call somebody in the company has on hold: the caller is invisible to
 *  everyone else until it shows here. Take moves the caller to whoever
 *  presses it (the server refuses unless the call really is on hold). */
export interface HeldCall {
  holder_uuid: string;
  holder_extension: string;
  caller_uuid: string;
  caller_number: string;
  caller_name: string;
  seconds: number;
}

export const heldRowsFrom = (resp: any, ownExtension: string): HeldCall[] => {
  if (!resp || resp.ok !== true || !Array.isArray(resp.rows)) return [];
  const own = String(ownExtension || '').trim();
  return resp.rows
    .filter((r: any) => r && r.holder_uuid && r.holder_extension && String(r.holder_extension) !== own)
    .map((r: any) => ({
      holder_uuid: String(r.holder_uuid),
      holder_extension: String(r.holder_extension),
      caller_uuid: String(r.caller_uuid || ''),
      caller_number: String(r.caller_number || ''),
      caller_name: String(r.caller_name || ''),
      seconds: Number.isFinite(Number(r.seconds)) ? Math.max(0, Math.floor(Number(r.seconds))) : 0,
    }));
};

/** What the feed answered, as rows; anything unexpected is "no rows". */
export const parkedRowsFrom = (resp: any): ParkedCall[] => {
  if (!resp || resp.ok !== true || !Array.isArray(resp.rows)) return [];
  return resp.rows
    .filter((r: any) => r && typeof r.slot === 'string' && r.slot)
    .map((r: any) => ({
      slot: String(r.slot),
      uuid: String(r.uuid || ''),
      caller_number: String(r.caller_number || ''),
      caller_name: String(r.caller_name || ''),
      seconds: Number.isFinite(Number(r.seconds)) ? Math.max(0, Math.floor(Number(r.seconds))) : 0,
      pickup: String(r.pickup || `*${r.slot}`),
      parked_by: String(r.parked_by || ''),
    }));
};

/* One pickup per slot at a time. A double click sent two calls to the same
   slot 0.4 s apart: the first took the caller, the second was told "nothing
   is parked there" and showed up in the call list as a call to *71. */
const PICKUP_GUARD_MS = 4000;
const lastPickupAt = new Map<string, number>();
export const claimPickup = (code: string, now = Date.now()): boolean => {
  const key = String(code || '').trim();
  if (!key) return false;
  if (now - (lastPickupAt.get(key) ?? 0) < PICKUP_GUARD_MS) return false;
  lastPickupAt.set(key, now);
  return true;
};

export const parkedCallLabel = (row: ParkedCall): string =>
  row.caller_name && row.caller_name !== row.caller_number
    ? `${row.caller_name} (${row.caller_number || 'number withheld'})`
    : row.caller_number || 'Number withheld';

interface Props {
  socketEventsManager: any;
  onPickup: (code: string) => void;
  /** the viewer's own extension: their own held calls are already on their stage */
  ownExtension?: string;
  onTaken?: (ok: boolean, error?: string) => void;
  /** Fresh switch rows let the stage confirm a fire-and-forget Park request. */
  onRowsChange?: (rows: ParkedCall[]) => void;
  /** Shown instead of nothing when no call is parked or held (Phone › Parked tab). */
  emptyText?: string;
}

const ParkedCallsStrip = ({
  socketEventsManager,
  onPickup,
  ownExtension = '',
  onTaken,
  onRowsChange,
  emptyText,
}: Props) => {
  const [rows, setRows] = useState<ParkedCall[]>([]);
  const [held, setHeld] = useState<HeldCall[]>([]);
  const [taking, setTaking] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  /* "Parked by 1000" means little; the directory turns it into a name. */
  const { users } = useUsersDirectory();
  const nameByExtension = useMemo(() => {
    const map = new Map<string, string>();
    (users || []).forEach((u: any) => {
      const ext = String(u?.extension || u?.user_info?.extension || '').trim();
      const name = `${u?.first_name || ''} ${u?.last_name || ''}`.trim();
      if (ext && name) map.set(ext, name);
    });
    return map;
  }, [users]);
  const who = (extension: string) => {
    const ext = String(extension || '').trim();
    if (!ext) return '';
    if (ext === String(ownExtension || '').trim()) return 'You';
    const name = nameByExtension.get(ext);
    return name ? `${name} (${ext})` : `Ext ${ext}`;
  };

  useEffect(() => {
    if (!socketEventsManager || typeof socketEventsManager.emit !== 'function') return;
    let alive = true;
    const ask = () => {
      try {
        socketEventsManager.emit('park-lots', { data: {} }, (resp: any) => {
          if (!alive) return;
          const nextRows = parkedRowsFrom(resp);
          setRows(nextRows);
          onRowsChange?.(nextRows);
        });
        if (HELD_CALLS_FEED) {
          socketEventsManager.emit('held-calls', { data: {} }, (resp: any) => {
            if (alive) setHeld(heldRowsFrom(resp, ownExtension));
          });
        }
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
  }, [socketEventsManager, ownExtension, onRowsChange]);

  /* Wait times tick locally between polls so they read as live. */
  useEffect(() => {
    if (rows.length === 0 && held.length === 0) return;
    const t = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(t);
  }, [rows.length, held.length]);

  const take = (row: HeldCall) => {
    if (!socketEventsManager || taking) return;
    setTaking(row.holder_uuid);
    try {
      socketEventsManager.emit(
        'call-monitor',
        { data: { mode: 'takeover', call_uuid: row.holder_uuid, require_held: true } },
        (resp: any) => {
          setTaking(null);
          onTaken?.(Boolean(resp?.ok), resp?.error);
        },
      );
    } catch {
      setTaking(null);
      onTaken?.(false, 'Could not reach the call manager.');
    }
  };

  if (rows.length === 0 && held.length === 0) {
    if (!emptyText) return null;
    return (
      <section className="pc-parked is-empty" role="status" aria-label={HELD_CALLS_FEED ? 'Parked and held calls' : 'Parked calls'}>
        <div className="pc-parked-head">
          <Ic n="park" size={14} />
          <span>Parked calls</span>
          <span className="pc-parked-n">0</span>
        </div>
        <p className="pc-parked-empty">{emptyText}</p>
      </section>
    );
  }

  const count = rows.length + held.length;
  return (
    <section className="pc-parked" role="status" aria-label={HELD_CALLS_FEED ? 'Parked and held calls' : 'Parked calls'}>
      <div className="pc-parked-head">
        <Ic n="park" size={14} />
        <span>{rows.length && held.length ? 'Parked and held calls' : rows.length ? 'Parked calls' : 'Calls on hold'}</span>
        <span className="pc-parked-n">{count}</span>
      </div>
      <div className="pc-parked-list">
        {rows.map((row) => (
          <article key={row.uuid || row.slot} className="pc-pk">
            <div className="pc-pk-top">
              <div className="pc-pk-who">
                <strong>{row.caller_name && row.caller_name !== row.caller_number ? row.caller_name : row.caller_number || 'Number withheld'}</strong>
                {row.caller_name && row.caller_name !== row.caller_number ? (
                  <span className="num">{row.caller_number || 'number withheld'}</span>
                ) : null}
              </div>
              <span className="pc-pk-id num" title={`Dial ${row.pickup} to take this call`}>{row.pickup}</span>
            </div>
            <div className="pc-pk-meta">
              <span>{row.parked_by ? `Parked by: ${who(row.parked_by)}` : 'Parked'}</span>
              <span>
                Waiting <b className="num">{mmss(row.seconds + tick)}</b>
              </span>
            </div>
            <button
              type="button"
              className="pc-pk-take"
              title={`Dial ${row.pickup} to take this call`}
              aria-label={`Pick up ${parkedCallLabel(row)}`}
              onClick={() => {
                if (claimPickup(row.pickup)) onPickup(row.pickup);
              }}
            >
              <Ic n="phone" size={14} />
              Pick up
            </button>
          </article>
        ))}
        {(HELD_CALLS_FEED ? held : []).map((row) => (
          <article key={row.holder_uuid} className="pc-pk held">
            <div className="pc-pk-top">
              <div className="pc-pk-who">
                <strong>
                  {row.caller_name && row.caller_name !== row.caller_number
                    ? row.caller_name
                    : row.caller_number || 'Number withheld'}
                </strong>
                {row.caller_name && row.caller_name !== row.caller_number ? (
                  <span className="num">{row.caller_number || 'number withheld'}</span>
                ) : null}
              </div>
              <span className="pc-pk-id hold">On hold</span>
            </div>
            <div className="pc-pk-meta">
              <span>Held by: {who(row.holder_extension)}</span>
              <span>
                Waiting <b className="num">{mmss(row.seconds + tick)}</b>
              </span>
            </div>
            <button
              type="button"
              className="pc-pk-take hold"
              title={`Move this caller to you; ${row.holder_extension}'s leg ends`}
              disabled={taking !== null}
              onClick={() => take(row)}
            >
              <Ic n="phone" size={14} />
              {taking === row.holder_uuid ? 'Taking…' : 'Take'}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
};

export default ParkedCallsStrip;
