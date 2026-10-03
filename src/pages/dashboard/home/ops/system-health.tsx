import { useMemo } from 'react';
import moment from 'moment';
import { Ic } from '@/components/mcm/icons';
import { clockText } from '@/lib/platform-clock';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { useCallStats } from '@/hooks/use-call-stats';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { dayKey } from './range';

/**
 * System status — the strip in the top right of the page header.
 *
 * The headline and the LIVE dot are this second: the live socket, your
 * softphone and whether the reports behind the page answered.
 *
 * The thirty segments behind it are the last thirty days, one each, read from
 * the call log — a day the switch put calls through is a day the platform was
 * serving. The call log is used rather than the tenant call graph because this
 * is the one feed whose shape the rest of the page already depends on: the
 * graph answered 200 but in a shape this card could not read, so every bar sat
 * pale as though nothing had been measured.
 *
 * It is not an uptime measurement and does not claim to be one. Nothing in
 * this platform records minute-by-minute availability, so the card reports the
 * days it can actually account for.
 */

const DAYS = 30;

const dayKeys = () => {
  const start = moment().subtract(DAYS - 1, 'days');
  return Array.from({ length: DAYS }, (_, index) =>
    start.clone().add(index, 'days').format('YYYY-MM-DD'),
  );
};

const SystemHealth = ({
  socketConnected,
  phoneRegistered,
  reportsOk,
}: {
  socketConnected: boolean;
  phoneRegistered: boolean;
  reportsOk: boolean;
}) => {
  const { now, timeZone } = usePlatformClock(30000);

  const services = [
    { key: 'live', label: 'Live connection', ok: socketConnected },
    { key: 'phone', label: 'Softphone', ok: phoneRegistered },
    { key: 'reports', label: 'Reports', ok: reportsOk },
  ];
  const down = services.filter((service) => !service.ok);
  const allOk = down.length === 0;

  const days = useMemo(dayKeys, []);
  /* The same call-log read the KPI cards use, so a 30-day range costs nothing
     extra while the header switch is on 30 days and one shared query
     otherwise. */
  const month = useMemo(() => handleDate('Last 30 Days'), []);
  const month30 = useCallStats(month);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    month30.rows.forEach((row: any) => {
      const day = dayKey(row?.start_stamp, timeZone);
      if (day) map.set(day, (map.get(day) || 0) + 1);
    });
    return map;
  }, [month30.rows, timeZone]);

  const segments = days.map((day, index) => {
    const isToday = index === days.length - 1;
    if (isToday) return { day, state: allOk ? 'ok' : 'warn' };
    if (month30.isPending) return { day, state: 'none' };
    return { day, state: (counts.get(day) || 0) > 0 ? 'ok' : 'quiet' };
  });
  const served = segments.filter((segment) => segment.state === 'ok').length;

  return (
    <section className={`ops-health${allOk ? ' is-ok' : ' is-warn'}`} aria-label="System status">
      <div className="ops-health-top">
        <span className="ops-health-mark" aria-hidden="true">
          <Ic n={allOk ? 'check' : 'alert'} size={13} />
        </span>
        <span className="ops-health-head">
          {allOk
            ? 'All systems operational'
            : `${down.map((service) => service.label).join(' and ')} need attention`}
        </span>
        <span className="ops-live">
          <i aria-hidden="true" />
          Live
        </span>
      </div>

      <div
        className="ops-health-bars"
        role="img"
        aria-label={`${served} of the last ${DAYS} days served calls`}
      >
        {segments.map((segment) => (
          <i
            key={segment.day}
            className={`is-${segment.state}`}
            title={`${moment(segment.day, 'YYYY-MM-DD').format('D MMM')} · ${
              segment.state === 'ok'
                ? 'serving'
                : segment.state === 'warn'
                  ? 'needs attention'
                  : segment.state === 'quiet'
                    ? 'no calls'
                    : 'still loading'
            }`}
          />
        ))}
      </div>

      <div className="ops-health-foot">
        <span>{DAYS} days ago</span>
        <span className="ops-health-read">
          <b>{served}</b> of {DAYS} days active · checked {clockText(now, timeZone, false)}
        </span>
        <span>Today</span>
      </div>
    </section>
  );
};

export default SystemHealth;
