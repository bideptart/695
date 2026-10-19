import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import Schedules from '@/pages/reports/workforce/schedules';
import TimeOff from '@/pages/reports/workforce/time-off';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import { TabBar } from '../kit/ui';
import { useTab } from '../kit/range';
import TimeOffSummary from './time-off-summary';
import SchedulesSummary from './schedules-summary';

/* The schedule and time-off editors - the Schedules and Time off tabs of what
   was Contact centre › Workforce, moved here unchanged. Writing and publishing
   a week, asking for time off and deciding it all happen on these two screens;
   the Workforce report pages (Schedules, Time off) open them. Its Adherence
   and Coverage tabs became Workforce › Adherence & conformance and Coverage &
   staffing. */

const TABS = ['schedules', 'time-off'] as const;

const WorkforceManagePage = () => {
  const [tab, setTab] = useTab(TABS, 'schedules');
  return (
    <ReportTabsSlot.Provider
      value={
        <>
          <div className="ab-ph-top">
            <Link to={tab === 'time-off' ? '/analytics/workforce/time-off' : '/analytics/workforce/schedules'} className="ab-back">
              <Ic n="chev" size={12} />
              Back to {tab === 'time-off' ? 'Time off' : 'Schedules'}
            </Link>
          </div>
          <TabBar
            tabs={[
              { key: 'schedules', label: 'Schedules' },
              { key: 'time-off', label: 'Time off' },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'schedules' ? <SchedulesSummary /> : null}
          {tab === 'time-off' ? <TimeOffSummary /> : null}
        </>
      }
    >
      {tab === 'schedules' ? <Schedules /> : null}
      {tab === 'time-off' ? <TimeOff /> : null}
    </ReportTabsSlot.Provider>
  );
};

export default WorkforceManagePage;
