/* Company opening hours, edited in place (owner's prototype, 12 Oct 2026).
 *
 * The prototype's ScheduleEditor: "Open 24 hours", "Weekdays" or a custom
 * schedule, with a week preview. It writes the record the old Business Hours
 * dialog wrote, field for field — `type` is still '24_hours' or 'weekly', and
 * a day is still `{ open, start, end, is_checked, periods? }`. "Weekdays" is
 * not a third stored type: it is a weekly schedule with Monday to Friday open
 * on the same hours and the weekend closed, which is what the default week
 * already is, so it is picked by looking at the stored days.
 *
 * The parts of that dialog the prototype has no place for — the closed-hours
 * action and the extra closed days — are still reachable through it, under
 * "Closed-hours action and extra closed days".
 */

import { useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { Clock, Copy, Info, Plus, X } from 'lucide-react';

import BussinessHoursModal from '@/components/custom/bussiness-hours-dialog';
import { CUSTOM_HOURS_SCHEDULE_OPTIONS } from '@/constants/forwarding-consts';
import {
  DAY_KEYS,
  DAY_LABELS,
  MAX_PERIODS_PER_DAY,
  buildDayEntry,
  checkWeeklyHours,
  readDayPeriods,
  readWeeklyHours,
  toMinutes,
  type DayKey,
} from '@/lib/location-hours';
import { buildTemplatePayload } from '@/lib/user-settings-template-form';
import { COMPANY_DEFAULT_TEMPLATE_NAME } from '@/lib/company-defaults';

import { CrBanner, CrSeg } from './rules-kit';

export type HoursMode = '24h' | 'weekdays' | 'custom';

const WEEKDAYS: DayKey[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const WEEKEND: DayKey[] = ['saturday', 'sunday'];
const PATH = 'settings.operational_hours';

/* Which of the three the stored hours are. */
export const detectHoursMode = (hours: any): HoursMode => {
  if (hours?.type !== 'weekly') return '24h';
  const days = hours?.value || {};
  const mon = days.monday;
  const plain = (d: any) =>
    d?.open === true &&
    !d?.is_checked &&
    !(Array.isArray(d?.periods) && d.periods.length > 1) &&
    toMinutes(d?.start) !== null &&
    d?.start === mon?.start &&
    d?.end === mon?.end;
  const weekdaysShape = WEEKDAYS.every((k) => plain(days[k])) && WEEKEND.every((k) => !days[k]?.open);
  return weekdaysShape ? 'weekdays' : 'custom';
};

/* "Mon–Fri 09:00–18:00 · Sat–Sun closed", for the glance tile and the review drawer. */
export const hoursSummary = (hours: any): string => {
  if (hours?.type !== 'weekly') return 'Open 24 hours, every day';
  if (detectHoursMode(hours) === 'weekdays') {
    const mon = hours.value.monday;
    return `Mon–Fri ${mon.start}–${mon.end} · Sat–Sun closed`;
  }
  const week = readWeeklyHours(hours);
  const open = DAY_KEYS.filter((d) => week.days[d].length);
  if (!open.length) return 'Closed every day';
  return `Open ${open.length} ${open.length === 1 ? 'day' : 'days'} a week, custom hours`;
};

/* The first blocking problem with the hours, in the prototype's words where
   they differ from the location wording the checker uses. */
export const hoursProblem = (hours: any): string | null => {
  if (hours?.type !== 'weekly') return null;
  const problem = checkWeeklyHours(readWeeklyHours(hours)).find((p) => p.blocking);
  if (!problem) return null;
  if (problem.field === 'week') {
    return 'Every day is closed. Choose at least one open day, or use “Open 24 hours”.';
  }
  return problem.message;
};

const mins = (t: string) => toMinutes(t);

const Bar = ({ periods, allDay }: { periods: { start: string; end: string }[]; allDay?: boolean }) => (
  <div className="cra-wk-track" aria-hidden>
    {allDay ? <span className="cra-wk-seg" style={{ left: 0, width: '100%' }} /> : null}
    {!allDay
      ? periods.map((p, i) => {
          const a = mins(p.start);
          let b = mins(p.end);
          if (b === 1439) b = 1440;
          if (a === null || b === null || b <= a) return null;
          return (
            <span
              key={i}
              className="cra-wk-seg"
              style={{ left: `${a / 14.4}%`, width: `${(b - a) / 14.4}%` }}
            />
          );
        })
      : null}
  </div>
);

interface ScheduleProps {
  /** Re-reads the mode after a load or a discard. */
  loadKey: number;
  timezoneLabel: React.ReactNode;
  /** Who a closed-hours voicemail goes to when weekly hours are first chosen — the old dialog used the signed-in admin's extension. */
  fallbackExtension?: string;
}

const CraSchedule = ({ loadKey, timezoneLabel, fallbackExtension }: ScheduleProps) => {
  const { watch, setValue, getValues } = useFormContext();
  const hours = watch(PATH) || {};
  const [mode, setMode] = useState<HoursMode>(() => detectHoursMode(hours));
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreData, setMoreData] = useState<any>(null);

  useEffect(() => {
    setMode(detectHoursMode(getValues(PATH)));
  }, [loadKey]);

  const set = (path: string, value: unknown) => setValue(`${PATH}.${path}`, value);

  /* Switching between 24 hours and a weekly schedule does exactly what the old
     dialog's two radio buttons did, closed-hours action and all. */
  const toWeekly = () => {
    set('type', 'weekly');
    set('value', CUSTOM_HOURS_SCHEDULE_OPTIONS);
    set('holidays', []);
    set('closed_hour_action', {
      type: { label: 'Send to Voicemail', value: 'VOICEMAIL' },
      value: { label: '', value: fallbackExtension },
      personal: true,
      enabled: true,
    });
  };
  const to24 = () => {
    set('type', '24_hours');
    set('value', '');
    set('holidays', []);
    set('closed_hour_action', {
      type: { label: 'Send to Voicemail', value: '' },
      value: { label: '', value: '' },
      personal: false,
      enabled: false,
    });
  };

  const onMode = (next: HoursMode) => {
    if (next === mode) return;
    if (next === '24h') to24();
    else if (hours?.type !== 'weekly') toWeekly();
    if (next === 'weekdays' && hours?.type === 'weekly') {
      /* A custom week folded back to plain weekdays keeps Monday's first hours. */
      const mon = readDayPeriods(hours?.value?.monday)[0];
      const start = mon?.start || '09:00';
      const end = mon?.end || '18:00';
      const value = { ...(hours.value || {}) };
      WEEKDAYS.forEach((k) => {
        value[k] = { open: true, start, end, is_checked: false };
      });
      WEEKEND.forEach((k) => {
        value[k] = { open: false, start: '', end: '', is_checked: false };
      });
      set('value', value);
    }
    setMode(next);
  };

  const days = hours?.value || {};
  const setDay = (day: DayKey, entry: any) => set(`value.${day}`, entry);

  const setWeekdayTime = (which: 'start' | 'end', time: string) => {
    const value = { ...(days || {}) };
    WEEKDAYS.forEach((k) => {
      value[k] = { ...(value[k] || {}), open: true, is_checked: false, [which]: time };
    });
    set('value', value);
  };

  /* The old dialog's day switch: 10:00 to 23:00 when opened, blank when closed. */
  const toggleDay = (day: DayKey, open: boolean) =>
    setDay(day, {
      ...(days[day] || {}),
      open,
      start: open ? '10:00' : '',
      end: open ? '23:00' : '',
      periods: undefined,
    });

  const setAllDay = (day: DayKey, on: boolean) =>
    setDay(day, {
      ...(days[day] || {}),
      is_checked: on,
      periods: undefined,
      start: on ? '00:00' : '10:00',
      end: on ? '23:59' : '23:00',
    });

  const setPeriod = (day: DayKey, index: number, which: 'start' | 'end', time: string) => {
    const entry = days[day] || {};
    const periods = readDayPeriods(entry);
    periods[index] = { ...periods[index], [which]: time };
    setDay(day, periods.length > 1 ? buildDayEntry(entry, periods) : { ...entry, [which]: time });
  };

  const addPeriod = (day: DayKey) => {
    const entry = days[day] || {};
    const periods = readDayPeriods(entry);
    if (periods.length >= MAX_PERIODS_PER_DAY) return;
    const lastEnd = periods[periods.length - 1]?.end;
    const h = /^\d{2}:\d{2}$/.test(lastEnd || '') ? Number(lastEnd.slice(0, 2)) : 12;
    const startH = Math.min(h + 1, 22);
    const pad = (n: number) => `${n}`.padStart(2, '0');
    setDay(
      day,
      buildDayEntry({ ...entry, is_checked: false }, [
        ...periods,
        { start: `${pad(startH)}:00`, end: `${pad(Math.min(startH + 2, 23))}:59` },
      ]),
    );
  };

  const removePeriod = (day: DayKey, index: number) => {
    const entry = days[day] || {};
    setDay(day, buildDayEntry(entry, readDayPeriods(entry).filter((_, i) => i !== index)));
  };

  const copyMonday = () => {
    const value = { ...(days || {}) };
    ['tuesday', 'wednesday', 'thursday', 'friday'].forEach((k) => {
      value[k] = JSON.parse(JSON.stringify(days.monday || {}));
    });
    set('value', value);
  };

  /* Not memoised: react-hook-form updates nested values in place, so the
     object watched here keeps its identity across edits. */
  const week = readWeeklyHours(hours);
  const problems = hours?.type === 'weekly' ? checkWeeklyHours(week) : [];
  const dayProblem = (day: DayKey) =>
    problems.find((p) => p.field.startsWith(`${day}.`))?.message ?? null;
  const weekProblem = problems.find((p) => p.field === 'week') ? hoursProblem(hours) : null;

  const mon = days.monday || {};

  const openMore = () => {
    /* The dialog's Cancel puts back what it was handed: the hours as they are
       on screen now, in the stored shape it reads. */
    const v = getValues();
    setMoreData({
      settings: buildTemplatePayload({
        name: COMPANY_DEFAULT_TEMPLATE_NAME,
        settings: v?.settings ?? {},
        greetings: v?.greetings ?? {},
      }).settings,
    });
    setMoreOpen(true);
  };

  return (
    <div className="cra-sched">
      <div className="cra-sched-top">
        <CrSeg<HoursMode>
          label="Opening hours mode"
          value={mode}
          onChange={onMode}
          options={[
            { value: '24h', label: 'Open 24 hours' },
            { value: 'weekdays', label: 'Weekdays' },
            { value: 'custom', label: 'Custom schedule' },
          ]}
        />
        {timezoneLabel}
      </div>

      {mode === '24h' ? (
        <CrBanner tone="warn" compact title="Nothing is ever treated as out of hours">
          While hours are 24/7, closed-hours destinations on numbers and queues never trigger.
        </CrBanner>
      ) : null}

      {mode === 'weekdays' ? (
        <div className="cra-sched-wd">
          <span className="cra-sched-lbl">Monday – Friday</span>
          <input
            type="time"
            className="cr-inp cra-time"
            aria-label="Opens at (weekdays)"
            value={mon.start || ''}
            aria-invalid={dayProblem('monday') ? true : undefined}
            onChange={(e) => setWeekdayTime('start', e.target.value)}
          />
          <span className="cr-mut">to</span>
          <input
            type="time"
            className="cr-inp cra-time"
            aria-label="Closes at (weekdays)"
            value={mon.end || ''}
            aria-invalid={dayProblem('monday') ? true : undefined}
            onChange={(e) => setWeekdayTime('end', e.target.value)}
          />
          <span className="cr-mut">Saturday and Sunday are closed</span>
        </div>
      ) : null}
      {mode === 'weekdays' && dayProblem('monday') ? (
        <div className="cr-fld-e" role="alert">
          Closing time must be later than opening time.
        </div>
      ) : null}

      {mode === 'custom' ? (
        <div className="cra-sched-days">
          {weekProblem ? (
            <div className="cr-fld-e cra-sched-weekerr" role="alert">
              {weekProblem}
            </div>
          ) : null}
          {DAY_KEYS.map((day) => {
            const entry = days[day] || {};
            const open = !!entry.open;
            const periods = readDayPeriods(entry);
            const problem = dayProblem(day);
            const label = DAY_LABELS[day];
            return (
              <div key={day} className={`cra-sched-day${problem ? ' bad' : ''}`}>
                <div className="cra-sched-dn">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={open}
                    aria-label={`${label} open`}
                    className={`cr-tgl${open ? ' on' : ''}`}
                    onClick={() => toggleDay(day, !open)}
                  >
                    <span className="cr-tgl-knob" />
                  </button>
                  <span>{label}</span>
                  {day === 'monday' && open ? (
                    <button type="button" className="cr-btn ghost sm" onClick={copyMonday}>
                      <Copy size={13} aria-hidden />
                      Copy to weekdays
                    </button>
                  ) : null}
                </div>
                <div className="cra-sched-dr">
                  {!open ? <span className="cra-sched-closed">Closed</span> : null}
                  {open && entry.is_checked ? (
                    <span className="cr-mut">All day (00:00 to 23:59)</span>
                  ) : null}
                  {open && !entry.is_checked
                    ? periods.map((p, i) => (
                        <div key={i} className="cra-sched-range">
                          <input
                            type="time"
                            className="cr-inp cra-time"
                            aria-label={`${label} opening time ${i + 1} opens`}
                            value={p.start}
                            aria-invalid={problem ? true : undefined}
                            onChange={(e) => setPeriod(day, i, 'start', e.target.value)}
                          />
                          <span className="cr-mut">to</span>
                          <input
                            type="time"
                            className="cr-inp cra-time"
                            aria-label={`${label} opening time ${i + 1} closes`}
                            value={p.end}
                            aria-invalid={problem ? true : undefined}
                            onChange={(e) => setPeriod(day, i, 'end', e.target.value)}
                          />
                          {i > 0 ? (
                            <button
                              type="button"
                              className="cr-btn ghost sm sq"
                              aria-label={`Remove opening time ${i + 1} on ${label}`}
                              onClick={() => removePeriod(day, i)}
                            >
                              <X size={14} aria-hidden />
                            </button>
                          ) : null}
                        </div>
                      ))
                    : null}
                  {open ? (
                    <div className="cra-sched-acts">
                      {!entry.is_checked && periods.length < MAX_PERIODS_PER_DAY ? (
                        <button type="button" className="cr-btn ghost sm" onClick={() => addPeriod(day)}>
                          <Plus size={13} aria-hidden />
                          Add range
                        </button>
                      ) : null}
                      <label className="cra-check">
                        <input
                          type="checkbox"
                          checked={!!entry.is_checked}
                          onChange={(e) => setAllDay(day, e.target.checked)}
                        />
                        24 hours
                      </label>
                    </div>
                  ) : null}
                  {problem ? (
                    <div className="cr-fld-e" role="alert">
                      {problem}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div
        className="cra-wk"
        role="img"
        aria-label={`Weekly preview: ${DAY_KEYS.map((d) =>
          week.alwaysOpen
            ? `${DAY_LABELS[d]} open all day`
            : week.days[d].length
              ? `${DAY_LABELS[d]} ${week.days[d].map((p) => `${p.start} to ${p.end}`).join(', ')}`
              : `${DAY_LABELS[d]} closed`,
        ).join('; ')}`}
      >
        <div className="cra-wk-head">Week preview</div>
        <div className="cra-wk-row" aria-hidden>
          <span />
          <span className="cra-wk-scale">
            <i>00</i>
            <i>06</i>
            <i>12</i>
            <i>18</i>
            <i>24</i>
          </span>
          <span />
        </div>
        {DAY_KEYS.map((d) => (
          <div key={d} className="cra-wk-row">
            <span className="cra-wk-d">{DAY_LABELS[d].slice(0, 3)}</span>
            <Bar periods={week.days[d]} allDay={week.alwaysOpen} />
            <span className="cra-wk-s">
              {week.alwaysOpen
                ? '00:00–24:00'
                : week.days[d].length
                  ? week.days[d].map((p) => `${p.start}–${p.end}`).join(', ')
                  : 'Closed'}
            </span>
          </div>
        ))}
      </div>

      <div className="cra-note">
        <Info size={14} aria-hidden />
        <span>
          <b>When closed: </b>a call goes to the closed-hours destination set on the number that was
          dialled. A number that rings a person and has no destination goes to that person’s
          voicemail. A number, menu or queue can also keep its own hours and close on its own even
          while the company is open.
        </span>
      </div>

      {mode !== '24h' ? (
        <div className="cra-more">
          <button type="button" className="cr-btn sm" onClick={openMore}>
            <Clock size={14} aria-hidden />
            Closed-hours action and extra closed days
          </button>
          <span className="cr-mut">
            The company’s own closed-hours action and one-off closed days, kept on these hours.
          </span>
        </div>
      ) : null}

      {moreOpen ? (
        <BussinessHoursModal
          modalState={moreOpen}
          setModalState={(open: boolean) => {
            setMoreOpen(open);
            /* The dialog can switch between 24 hours and a weekly schedule too. */
            if (!open) setMode(detectHoursMode(getValues(PATH)));
          }}
          setError={() => undefined}
          data={moreData}
          selectedUserExt={fallbackExtension ?? null}
        />
      ) : null}
    </div>
  );
};

export default CraSchedule;
