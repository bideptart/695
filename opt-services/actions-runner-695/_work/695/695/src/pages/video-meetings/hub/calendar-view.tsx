import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CalendarCard, CalendarRow } from './meeting-card';
import { CountBadge, EmptyState } from './primitives';
import { dayKey, dayKeyOf, startMs } from './meeting-utils';
import type { MeetingActions } from './use-meeting-actions';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Prototype Calendar View: a mini month (dots per meeting) beside the
 * selected day's meetings as cards or rows. Built from the loaded rows.
 */
const CalendarView = ({ rows, actions }: { rows: any[]; actions: MeetingActions }) => {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => dayKey(today));
  const [layout, setLayout] = useState<'card' | 'list'>('card');

  const byDay = useMemo(() => {
    const map = new Map<string, any[]>();
    rows.forEach((m) => {
      const key = dayKeyOf(m);
      if (!key) return;
      map.set(key, [...(map.get(key) || []), m]);
    });
    map.forEach((list) => list.sort((a, b) => startMs(a) - startMs(b)));
    return map;
  }, [rows]);

  const cells = useMemo(() => {
    const first = new Date(month);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [month]);

  const shift = (delta: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  const dayMeetings = byDay.get(selected) || [];
  const selectedDate = new Date(`${selected}T00:00:00`);
  const todayKey = dayKey(today);

  return (
    <div className="vmx-calendar-wrap">
      <div className="vmx-cal-mini">
        <div className="vmx-calendar-header">
          <button type="button" aria-label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <h4 aria-live="polite">{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h4>
          <button type="button" aria-label="Next month" onClick={() => shift(1)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="vmx-calendar-grid" role="group" aria-label="Choose a date">
          {DOW.map((d) => (
            <div key={d} className="vmx-calendar-dow" aria-hidden="true">
              {d}
            </div>
          ))}
          {cells.map((d) => {
            const key = dayKey(d);
            const outside = d.getMonth() !== month.getMonth();
            const count = byDay.get(key)?.length || 0;
            return (
              <button
                key={key}
                type="button"
                disabled={outside}
                aria-pressed={key === selected}
                aria-label={`${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}${count ? `, ${count} meeting${count === 1 ? '' : 's'}` : ''}`}
                className={cn(
                  'vmx-calendar-cell',
                  outside && 'is-outside',
                  key === todayKey && 'is-today',
                  key === selected && 'is-selected',
                )}
                onClick={() => setSelected(key)}
              >
                <span>{d.getDate()}</span>
                <span className="vmx-calendar-dots" aria-hidden="true">
                  {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                    <span key={i} className="vmx-calendar-dot" />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="vmx-cal-panel">
        <div className="vmx-cal-panel-header">
          <div>
            <h4>
              Meetings on{' '}
              {selectedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </h4>
            <CountBadge count={dayMeetings.length} />
          </div>
          <div className="vmx-cal-sub-toggle" role="group" aria-label="Layout">
            <button
              type="button"
              className={cn(layout === 'card' && 'is-active')}
              aria-pressed={layout === 'card'}
              aria-label="Card view"
              title="Card view"
              onClick={() => setLayout('card')}
            >
              <LayoutGrid size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={cn(layout === 'list' && 'is-active')}
              aria-pressed={layout === 'list'}
              aria-label="List view"
              title="List view"
              onClick={() => setLayout('list')}
            >
              <List size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        {dayMeetings.length === 0 ? (
          <EmptyState
            title="No meetings on this date"
            text="Pick another date on the calendar to see its meetings here."
          />
        ) : layout === 'card' ? (
          <div className="vmx-cal-card-grid">
            {dayMeetings.map((m) => (
              <CalendarCard key={m.meetingId} meeting={m} actions={actions} />
            ))}
          </div>
        ) : (
          <div className="vmx-cal-row-list">
            {dayMeetings.map((m) => (
              <CalendarRow key={m.meetingId} meeting={m} actions={actions} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CalendarView;
