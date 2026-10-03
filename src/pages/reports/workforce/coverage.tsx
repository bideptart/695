import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ReportsPageLayout } from '../reports-content-layout';
import { Input } from '@/components/ui/input';
import CalendarDateInput from '@/components/custom/calendar-date-input';
import { WF } from './workforce-ui';
import { browserTimeZone } from '@/hooks/use-agent-day';
import { useCoverage } from '@/hooks/use-workforce';
import {
  coverageScale,
  coverageSummary,
  dayLabel,
  todayIn,
  type CoverageBucket,
} from '@/lib/workforce';

/* Reports › Coverage: for one day, how many people are scheduled on queue in
   each half hour against how many the campaign call history says are needed
   (the average of the last four same weekdays × handle time ÷ 30 min ÷ the
   occupancy target). A short bucket is red; the numbers are the forecast's
   inputs so a supervisor can see why. */

const Coverage = () => {
  const timeZone = browserTimeZone();
  const [date, setDate] = useState(todayIn(timeZone));
  const [handle, setHandle] = useState('');
  const [occupancy, setOccupancy] = useState('85');
  const params = useMemo(
    () => ({
      date,
      timezone: timeZone,
      ...(Number(handle) >= 30 ? { handle_seconds: Math.round(Number(handle)) } : {}),
      ...(Number(occupancy) >= 50 && Number(occupancy) <= 100
        ? { occupancy: Number(occupancy) / 100 }
        : {}),
    }),
    [date, timeZone, handle, occupancy],
  );
  const query = useCoverage(params);
  const data = query.data || {};
  const buckets: CoverageBucket[] = data.buckets || [];
  const scale = coverageScale(buckets);
  const summary = coverageSummary(buckets);

  /* Number boxes: `!pl-2.5` because the Directory toolbar rule leaves 30px
     on the left for a search magnifier these do not have. */
  const filters = (
    <div className="filters flex flex-wrap items-center gap-2">
      <CalendarDateInput value={date} onChange={setDate} ariaLabel="Day" />
      <label className="flex items-center gap-1.5">
        Handle time (s)
        <Input
          type="number"
          className="h-9 w-24 !pl-2.5"
          placeholder={String(data.handle_seconds || 300)}
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-1.5">
        Occupancy %
        <Input
          type="number"
          className="h-9 w-20 !pl-2.5"
          value={occupancy}
          min={50}
          max={100}
          onChange={(e) => setOccupancy(e.target.value)}
        />
      </label>
      <span className={WF.zone}>{timeZone}</span>
    </div>
  );

  return (
    <ReportsPageLayout filters={filters}>
      <div className="space-y-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [
              'Scheduled people',
              String(data.scheduled_people ?? 0),
              `with a published day on ${dayLabel(date)}`,
            ],
            ['Peak need', String(summary.peakNeed), `people at the busiest half hour`],
            ['Short half-hours', String(summary.short), 'need above scheduled'],
            ['History used', `${data.weeks_used ?? 0} of 4`, 'same weekdays with campaign calls'],
          ].map(([label, value, hint]) => (
            <div key={label} className={WF.stat}>
              <div className={WF.statLabel}>{label}</div>
              <div className={WF.statValue}>{value}</div>
              <div className={WF.statHint}>{hint}</div>
            </div>
          ))}
        </div>
        <p className={WF.note}>
          {data.note ||
            'Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target.'}
        </p>
        {query.isError && (
          <div className={WF.error}>{(query.error as any)?.message || 'Could not load.'}</div>
        )}
        <div className={WF.card}>
          {query.isPending ? (
            <div className="text-sm text-gray-500">
              <Loader2 className="inline h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex h-56 min-w-[960px] items-end gap-[3px]">
                {buckets.map((b) => (
                  <div
                    key={b.start}
                    className="group relative flex h-full flex-1 flex-col justify-end"
                    title={`${b.start}: ${b.scheduled} scheduled, ${b.need} needed (${b.calls} calls avg)`}
                  >
                    <div
                      className="absolute inset-x-0 border-t-2 border-dashed border-gray-500"
                      style={{ bottom: `${(b.need / scale) * 100}%` }}
                    />
                    <div
                      className={`w-full rounded-t ${b.gap < 0 ? 'bg-rose-400' : b.need > 0 ? 'bg-emerald-400' : 'bg-blue-200'}`}
                      style={{ height: `${(b.scheduled / scale) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex min-w-[960px] gap-[3px] text-[10px] text-gray-500">
                {buckets.map((b, i) => (
                  <div key={b.start} className="flex-1 text-center">
                    {i % 4 === 0 ? b.start : ''}
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-gray-600">
                Bars: people scheduled on queue. Dashed line: people needed. Red: short. Green:
                covered. Blue: scheduled with no calls expected.
              </p>
            </div>
          )}
        </div>
      </div>
    </ReportsPageLayout>
  );
};

export default Coverage;
