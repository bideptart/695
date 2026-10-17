import ActivityCallLogs from '@/pages/reports/call-logs/activity';
import { ReportTopSlot } from '@/pages/reports/reports-content-layout';
import { ActivityKpis } from './record-kpis';

/* A person's status and calls through the day; ?person= names them. The
   screen draws its own title bar; the page hands it a KPI row counted from
   the same activity list the timeline draws. */
const PhoneActivityPage = () => (
  <div className="ab-page">
    <ReportTopSlot.Provider value={<ActivityKpis />}>
      <ActivityCallLogs />
    </ReportTopSlot.Provider>
  </div>
);

export default PhoneActivityPage;
