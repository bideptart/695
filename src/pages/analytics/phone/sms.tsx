import SMSLogs from '@/pages/reports/sms-logs';

/* Every text sent and received. The screen draws its own title bar. */
const PhoneSmsPage = () => (
  <div className="ab-page">
    <SMSLogs />
  </div>
);

export default PhoneSmsPage;
