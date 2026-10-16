import Adherence from '@/pages/reports/workforce/adherence';
import Coverage from '@/pages/reports/workforce/coverage';
import Schedules from '@/pages/reports/workforce/schedules';
import TimeOff from '@/pages/reports/workforce/time-off';
import { TabBar } from '../kit/ui';
import { useTab } from '../kit/range';

const TABS = ['adherence', 'coverage', 'schedules', 'time-off'] as const;

/* Each report draws its own header and filters, so only the tabs are added. */
const CcWorkforcePage = () => {
  const [tab, setTab] = useTab(TABS, 'adherence');
  return (
    <div className="ab-page">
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
      {tab === 'adherence' ? <Adherence /> : null}
      {tab === 'coverage' ? <Coverage /> : null}
      {tab === 'schedules' ? <Schedules /> : null}
      {tab === 'time-off' ? <TimeOff /> : null}
    </div>
  );
};

export default CcWorkforcePage;
