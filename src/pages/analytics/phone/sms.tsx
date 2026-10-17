import SMSLogs from '@/pages/reports/sms-logs';
import { ReportRangeSink, ReportTopSlot } from '@/pages/reports/reports-content-layout';
import { SmsKpis, useReportRangeState } from './record-kpis';

/* Every text sent and received. The screen draws its own title bar; the
   page hands it the KPI row for the dates the screen shows, which sits
   between the title and the list. */
const PhoneSmsPage = () => {
  const [range, takeRange] = useReportRangeState();
  return (
    <div className="ab-page">
      <ReportRangeSink.Provider value={takeRange}>
        <ReportTopSlot.Provider value={<SmsKpis range={range} />}>
          <SMSLogs />
        </ReportTopSlot.Provider>
      </ReportRangeSink.Provider>
    </div>
  );
};

export default PhoneSmsPage;
