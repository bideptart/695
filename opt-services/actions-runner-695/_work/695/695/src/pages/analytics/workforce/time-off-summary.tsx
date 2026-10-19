import { useTimeOff } from '@/hooks/use-workforce';
import { browserTimeZone } from '@/hooks/use-agent-day';
import { daysBetween, todayIn } from '@/lib/workforce';
import { fmtN } from '../kit/format';
import { Kpis } from '../kit/ui';
import '../contact-centre/kpi.css';

/* The headline row for Workforce › Time off: the same request and key the
   list below makes when it shows every request (shared cache), so it adds
   no load and always counts the same rows. */
const TimeOffSummary = () => {
  const list = useTimeOff({});
  const rows: any[] = list.data?.rows || [];
  if (!list.data) return null;
  const today = todayIn(browserTimeZone());
  const by = (s: string) => rows.filter((r) => r?.status === s);
  const approved = by('approved');
  const ahead = approved.filter((r) => String(r?.date_to || '') >= today);
  const daysAhead = ahead.reduce((n, r) => n + Math.max(0, daysBetween(r.date_from > today ? r.date_from : today, r.date_to)), 0);
  const pending = by('pending').length;
  return (
    <div className="cck-block" data-testid="cc-timeoff-summary">
      <Kpis
        items={[
          {
            label: 'Waiting for a decision',
            icon: 'clock',
            value: fmtN(pending),
            tone: pending ? 'warn' : '',
            sub: pending ? 'approve or decline below' : 'nothing to decide',
          },
          { label: 'Approved', icon: 'check', value: fmtN(approved.length), sub: 'requests', tone: approved.length ? 'good' : '' },
          { label: 'Declined', icon: 'x', value: fmtN(by('declined').length), sub: 'requests' },
          {
            label: 'Approved days ahead',
            icon: 'cal',
            value: fmtN(daysAhead),
            sub: `${fmtN(ahead.length)} ${ahead.length === 1 ? 'request' : 'requests'} from today on`,
          },
        ]}
      />
    </div>
  );
};

export default TimeOffSummary;
