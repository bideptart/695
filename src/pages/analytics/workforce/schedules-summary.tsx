import { hoursText, onQueueMinutes, type ScheduleRow } from '@/lib/workforce';
import { fmtN } from '../kit/format';
import { Kpis } from '../kit/ui';
import { useCachedAnswer } from '../contact-centre/use-cached-answer';
import '../contact-centre/kpi.css';

/* The headline row for Workforce › Schedules: the week the grid below shows,
   read from the answer the grid already fetched (shared cache, same key), so
   it follows Previous / Next week and adds no request. */

const KEY = ['workforce', 'schedules'];

const dayText = (ymd?: string) => {
  const [y, m, d] = String(ymd || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const SchedulesSummary = () => {
  const answer = useCachedAnswer(KEY);
  if (!answer) return null;
  const rows: ScheduleRow[] = Array.isArray(answer.data?.rows) ? answer.data.rows : [];
  const params = (answer.queryKey[2] || {}) as { date_from?: string; date_to?: string };
  const week = params.date_from ? `${dayText(params.date_from)} – ${dayText(params.date_to)}` : 'this week';
  const people = new Set(rows.map((r) => r.user_uuid)).size;
  const drafts = rows.filter((r) => !r.published).length;
  const published = rows.length - drafts;
  const minutes = rows.filter((r) => r.published).reduce((n, r) => n + onQueueMinutes(r.blocks || []), 0);
  return (
    <div className="cck-block" data-testid="cc-schedules-summary">
      <Kpis
        items={[
          { label: 'People scheduled', icon: 'users', value: fmtN(people), sub: week },
          { label: 'Published days', icon: 'check', value: fmtN(published), sub: 'adherence measures these', tone: published ? 'good' : '' },
          {
            label: 'Drafts',
            icon: 'note',
            value: fmtN(drafts),
            tone: drafts ? 'warn' : '',
            sub: drafts ? 'private until you publish the week' : 'nothing unpublished',
          },
          { label: 'Hours on queue', icon: 'clock', value: hoursText(minutes), sub: 'published days only' },
        ]}
      />
    </div>
  );
};

export default SchedulesSummary;
