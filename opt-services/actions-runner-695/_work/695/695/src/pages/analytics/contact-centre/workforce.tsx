import Adherence from '@/pages/reports/workforce/adherence';
import Coverage from '@/pages/reports/workforce/coverage';
import Schedules from '@/pages/reports/workforce/schedules';
import TimeOff from '@/pages/reports/workforce/time-off';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import { TabBar } from '../kit/ui';
import { useTab } from '../kit/range';
import TimeOffSummary from './time-off-summary';
import SchedulesSummary from './schedules-summary';

const TABS = ['adherence', 'coverage', 'schedules', 'time-off'] as const;

/* Each report draws its own header and filters, so only the tabs are added,
   with a headline row for the two tabs that have none of their own. */
const CcWorkforcePage = () => {
  const [tab, setTab] = useTab(TABS, 'adherence');
  return (
    <ReportTabsSlot.Provider
      value={
      <>
      <TabBar
        tabs={[
          { key: 'adherence', label: 'Adherence' },
          { key: 'coverage', label: 'Coverage' },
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
      {tab === 'adherence' ? <Adherence /> : null}
      {tab === 'coverage' ? <Coverage /> : null}
      {tab === 'schedules' ? <Schedules /> : null}
      {tab === 'time-off' ? <TimeOff /> : null}
    </ReportTabsSlot.Provider>
  );
};

export default CcWorkforcePage;
