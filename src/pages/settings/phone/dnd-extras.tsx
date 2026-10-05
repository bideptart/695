/* My Phone, round 2 (5 Oct 2026): the Do Not Disturb schedule and priority
 * callers. Owner decision: "Build all, label honestly".
 *
 * Both live in the page's form (`dndSchedule`, `priorityCallers` — outside
 * `callRules`, so the shared Call Rules editor never sees them) and are saved
 * with "Save call handling" into `call_forwarding.dnd_schedule` and
 * `call_forwarding.priority_callers`. The server keeps them, and nothing on the
 * server reads them yet (checked on prod, 5 Oct 2026), so each carries the
 * amber not-applied flag and one sentence saying so. Neither is listed under
 * "What works today", and neither may be until the switch follows it.
 *
 * Pure helpers (mask, validation, normalising, payload) are in
 * src/lib/phone-dnd-extras.ts.
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { useFormContext } from 'react-hook-form';
import { Eye, EyeOff, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { NotAppliedFlag } from '@/pages/settings/not-applied-note';
import {
  DND_DAYS,
  DND_DAY_LABELS,
  PRIORITY_NAME_MAX,
  addPriorityCaller,
  callerInitials,
  defaultDndSchedule,
  defaultPriorityCallers,
  isOvernight,
  maskNumber,
  priorityChip,
  removePriorityCaller,
  toggleDay,
  validateDndSchedule,
  type DndSchedule,
  type PriorityCallers,
} from '@/lib/phone-dnd-extras';

export const NOT_FOLLOWED_FLAG = 'Saved — not followed by the phone system yet';

/* Inside the Do Not Disturb card, under its explanation. */
export const DndScheduleSection = () => {
  const { watch, setValue } = useFormContext();
  const schedule: DndSchedule = watch('dndSchedule') || defaultDndSchedule();
  const ids = useId();
  const switchId = `${ids}-dnd-schedule`;
  const errorId = `${ids}-dnd-schedule-err`;
  const error = validateDndSchedule(schedule);

  const update = (next: Partial<DndSchedule>) =>
    setValue('dndSchedule', { ...schedule, ...next }, { shouldDirty: true });

  return (
    <div className="acct-dnds">
      <div className="acct-dnds-h">
        <div className="acct-dnds-t">
          <h5>
            <label htmlFor={switchId} className="cursor-pointer">
              Turn on automatically on a schedule
            </label>
            <NotAppliedFlag>{NOT_FOLLOWED_FLAG}</NotAppliedFlag>
          </h5>
          <p>Do Not Disturb switches on and off by itself at these times.</p>
        </div>
        <Switch
          id={switchId}
          checked={schedule.enabled}
          onCheckedChange={(checked) => update({ enabled: checked === true })}
        />
      </div>
      {schedule.enabled ? (
        <div className="acct-dnds-b">
          <div className="acct-days" role="group" aria-label="Days">
            {DND_DAYS.map((day) => {
              const on = schedule.days.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className={`acct-day${on ? ' on' : ''}`}
                  aria-pressed={on}
                  aria-label={DND_DAY_LABELS[day].long}
                  onClick={() => update({ days: toggleDay(schedule.days, day) })}
                >
                  {DND_DAY_LABELS[day].short}
                </button>
              );
            })}
          </div>
          <div className="acct-times">
            <label className="acct-time">
              <span>from</span>
              <input
                type="time"
                value={schedule.start}
                aria-label="Turn on at"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => update({ start: event.target.value })}
              />
            </label>
            <span className="acct-times-arrow" aria-hidden="true">
              →
            </span>
            <label className="acct-time">
              <span>to</span>
              <input
                type="time"
                value={schedule.end}
                aria-label="Turn off at"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => update({ end: event.target.value })}
              />
            </label>
            {isOvernight(schedule) ? <span className="acct-times-hint">Ends the next morning.</span> : null}
          </div>
          {error ? (
            <p className="acct-field-err" id={errorId} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="acct-dnds-note">
        Saved when you press Save call handling. Your schedule is stored on your account and will
        take effect once the phone system supports it; until then, use the switch above.
      </p>
    </div>
  );
};

/* Its own card, straight after Do Not Disturb. */
export const PriorityCallersCard = () => {
  const { watch, setValue } = useFormContext();
  const value: PriorityCallers = watch('priorityCallers') || defaultPriorityCallers();
  const ids = useId();
  const switchId = `${ids}-priority`;
  const errorId = `${ids}-priority-err`;
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, boolean>>({});

  const update = (next: Partial<PriorityCallers>) =>
    setValue('priorityCallers', { ...value, ...next }, { shouldDirty: true });

  const add = () => {
    const result = addPriorityCaller(value.list, name, number);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    update({ list: result.list });
    setName('');
    setNumber('');
    setError(null);
  };

  /* These inputs sit inside the page's <form>; Enter must add a caller, not
     submit "Save call handling". */
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  };

  return (
    <div className="acct-mcard acct-prio">
      <div className="acct-mch">
        <span className={`acct-dot${value.enabled ? ' accent' : ''}`} aria-hidden="true" />
        <h4>
          <label htmlFor={switchId} className="cursor-pointer">
            Priority callers
          </label>
        </h4>
        <span className="acct-chip">{priorityChip(value)}</span>
        <NotAppliedFlag>{NOT_FOLLOWED_FLAG}</NotAppliedFlag>
        <div className="acct-push">
          <Switch
            id={switchId}
            checked={value.enabled}
            onCheckedChange={(checked) => update({ enabled: checked === true })}
          />
        </div>
      </div>
      <div className="acct-mcb">
        <p>
          Calls from these numbers still ring you when Do Not Disturb is on. Forward All Calls is
          checked first, so it still applies to them. Numbers are masked here; use the eye to show
          one.
        </p>
        <p className="acct-prio-note">
          Saved when you press Save call handling. Your list is stored on your account and will take
          effect once the phone system supports it.
        </p>
        <div
          className={`acct-prio-area${value.enabled ? '' : ' off'}`}
          inert={!value.enabled}
          aria-disabled={!value.enabled || undefined}
        >
          <div className="acct-prio-add">
            <input
              type="text"
              className="acct-input acct-prio-name"
              placeholder="Name (optional)"
              aria-label="Name (optional)"
              maxLength={PRIORITY_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={onEnter}
            />
            <input
              type="tel"
              className="acct-input acct-prio-num"
              placeholder="+12125550123"
              aria-label="Number"
              inputMode="tel"
              autoComplete="off"
              value={number}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setNumber(event.target.value);
                if (error) setError(null);
              }}
              onKeyDown={onEnter}
            />
            <Button type="button" variant="outline" size="sm" onClick={add}>
              Add
            </Button>
          </div>
          {error ? (
            <p className="acct-field-err" id={errorId} role="alert">
              {error}
            </p>
          ) : null}
          {value.list.length ? (
            <ul className="acct-prio-list">
              {value.list.map((row) => {
                const visible = shown[row.number] === true;
                return (
                  <li key={row.number} className="acct-prio-row">
                    <span className="acct-prio-av" aria-hidden="true">
                      {callerInitials(row.name)}
                    </span>
                    <span className="acct-prio-m">
                      <b>{row.name || 'Unnamed'}</b>
                      <span className="acct-prio-n">{visible ? row.number : maskNumber(row.number)}</span>
                    </span>
                    <button
                      type="button"
                      className="acct-chev"
                      aria-label={visible ? 'Hide number' : 'Show number'}
                      aria-pressed={visible}
                      onClick={() => setShown((prev) => ({ ...prev, [row.number]: !visible }))}
                    >
                      {visible ? <EyeOff /> : <Eye />}
                    </button>
                    <button
                      type="button"
                      className="acct-chev"
                      aria-label={`Remove ${row.name || 'this number'}`}
                      onClick={() => update({ list: removePriorityCaller(value.list, row.number) })}
                    >
                      <X />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="acct-empty acct-prio-empty">No priority callers yet.</p>
          )}
        </div>
      </div>
    </div>
  );
};
