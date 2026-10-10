/* The Call Park panel: opens from the Park button on a live call.
 *
 * Park used to be a single press that asked the switch for "any slot" and then
 * told the agent nothing useful. Here the agent sees the company's lot (slots
 * 71-79, the same lot the Parked calls bar reads), picks a slot or leaves the
 * choice to the switch, and parks. A slot that already holds a call cannot be
 * chosen: on the switch, sending a second caller to an occupied slot picks the
 * first one up, which would join two customers to each other.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { parkedCallLabel, type ParkedCall } from './parked-calls-strip';

export const PARK_SLOTS = ['71', '72', '73', '74', '75', '76', '77', '78', '79'] as const;

/** What the Park ID field holds, as a slot: '' for auto-assign, a slot number
 *  for *71-*79 (the star is optional), or null when it is neither. */
export const parkSlotFromInput = (value: string): string | null => {
  const text = String(value || '').trim();
  if (!text) return '';
  const match = /^\*?(7[1-9])$/.exec(text);
  return match ? match[1] : null;
};

interface Props {
  callerLabel: string;
  callerNumber: string;
  /** How long the call has been up, for the call card at the top. */
  callSeconds?: number;
  /** The agent's own extension. */
  extension?: string;
  /** 'Inbound' or 'Outbound'. */
  direction?: string;
  /** The lot as the switch last reported it. */
  parkedRows: ParkedCall[];
  /** False until the first lot snapshot has arrived. */
  rowsReady: boolean;
  /** A park request is on its way to the switch. */
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  /** '' asks the switch for the first free slot. */
  onPark: (slot: string) => void;
}

const initials = (text: string) =>
  String(text || '')
    .replace(/[^\p{L} ]/gu, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase() || '#';

const CallParkPanel = ({
  callerLabel,
  callerNumber,
  callSeconds,
  extension,
  direction,
  parkedRows,
  rowsReady,
  pending,
  error,
  onCancel,
  onPark,
}: Props) => {
  const [parkId, setParkId] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const occupied = useMemo(() => {
    const map = new Map<string, ParkedCall>();
    parkedRows.forEach((row) => map.set(String(row.slot), row));
    return map;
  }, [parkedRows]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, pending]);

  const slot = parkSlotFromInput(parkId);
  const isLotFull = rowsReady && PARK_SLOTS.every((s) => occupied.has(s));
  const freeCount = rowsReady ? PARK_SLOTS.filter((s) => !occupied.has(s)).length : 0;
  const fieldError =
    slot === null
      ? 'Enter a park ID from *71 to *79, or leave it empty.'
      : slot && occupied.has(slot)
        ? `*${slot} already holds a call. Choose a free slot.`
        : null;
  const canPark = rowsReady && !pending && !fieldError && !isLotFull;
  const clock = (total: number) =>
    `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

  return (
    <section className="console-park-panel" role="dialog" aria-label="Call park">
      <header className="console-park-head">
        <span className="console-park-badge" aria-hidden="true">P</span>
        <div className="console-park-titles">
          <h2>Call park</h2>
          <p>Park the current call on a free slot. Anyone in your company can pick it up.</p>
        </div>
        <button
          type="button"
          className="console-park-close"
          aria-label="Close"
          disabled={pending}
          onClick={onCancel}
        >
          ×
        </button>
      </header>

      <div className="console-park-call">
        <span className="console-park-av" aria-hidden="true">{initials(callerLabel)}</span>
        <div className="console-park-who">
          <strong>{callerLabel}</strong>
          {callerNumber && callerNumber !== callerLabel ? <span className="num">{callerNumber}</span> : null}
        </div>
        <dl className="console-park-facts">
          {typeof callSeconds === 'number' ? (
            <div>
              <dt>Call duration</dt>
              <dd className="num">{clock(callSeconds)}</dd>
            </div>
          ) : null}
          {extension ? (
            <div>
              <dt>Extension</dt>
              <dd className="num">{extension}</dd>
            </div>
          ) : null}
          {direction ? (
            <div>
              <dt>Call type</dt>
              <dd>{direction}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canPark && slot !== null) onPark(slot);
        }}
      >
        <label className="console-park-label" htmlFor="console-park-id">Park ID</label>
        <input
          id="console-park-id"
          ref={inputRef}
          className="console-park-input num"
          value={parkId}
          onChange={(event) => setParkId(event.target.value)}
          placeholder="Auto-assign (or enter *71 – *79)"
          autoComplete="off"
          inputMode="tel"
          maxLength={3}
          disabled={pending}
          aria-invalid={Boolean(fieldError)}
          aria-describedby="console-park-hint"
        />
        <p id="console-park-hint" className={`console-park-hint${fieldError ? ' is-error' : ''}`}>
          {fieldError || 'Leave empty to auto-assign an available park slot.'}
        </p>

        <div className="console-park-slots-head">
          <h3 className="console-park-label">
            {isLotFull ? 'Every park slot is in use' : 'Park slots'}
          </h3>
          <span className="console-park-count">
            {rowsReady ? `${freeCount} of ${PARK_SLOTS.length} available` : 'Checking…'}
          </span>
        </div>
        <div className="console-park-legend" aria-hidden="true">
          <span><i className="is-free" />Available</span>
          <span><i className="is-taken" />In use</span>
          <span><i className="is-picked" />Selected</span>
        </div>
        <div className="console-park-grid" role="group" aria-label="Park slots">
          {PARK_SLOTS.map((s) => {
            const row = occupied.get(s);
            const selected = slot === s;
            return (
              <button
                key={s}
                type="button"
                className={`console-park-slot${row ? ' is-taken' : ''}${selected ? ' is-selected' : ''}`}
                disabled={Boolean(row) || pending || !rowsReady}
                aria-pressed={selected}
                title={row ? `In use: ${parkedCallLabel(row)}` : `Park on *${s}`}
                onClick={() => setParkId(selected ? '' : `*${s}`)}
              >
                <strong className="num">*{s}</strong>
                <span>{!rowsReady ? 'Checking…' : row ? 'In use' : selected ? 'Selected' : 'Available'}</span>
                {row ? (
                  <small className="console-park-slot-who">
                    {row.caller_name || row.caller_number || 'Number withheld'}
                    {' · '}
                    <span className="num">{clock(row.seconds)}</span>
                  </small>
                ) : null}
              </button>
            );
          })}
        </div>

        {slot ? (
          <p className="console-park-note">
            The call waits on <b className="num">*{slot}</b>. Anyone can pick it up from Parked calls or by dialling *{slot}.
          </p>
        ) : null}

        {error ? <p className="console-park-error" role="alert">{error}</p> : null}

        <footer className="console-park-actions">
          <button type="button" className="console-park-cancel" disabled={pending} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="console-park-submit" disabled={!canPark}>
            <span className="console-park-submit-mark" aria-hidden="true">P</span>
            {pending ? 'Parking…' : slot ? `Park on *${slot}` : 'Park Call'}
          </button>
        </footer>
      </form>
    </section>
  );
};

export default CallParkPanel;
