import ActivityCallLogs from '@/pages/reports/call-logs/activity';

/* A person's status and calls through the day; ?person= names them. The
   screen draws its own title bar. */
const PhoneActivityPage = () => (
  <div className="ab-page">
    <ActivityCallLogs />
  </div>
);

export default PhoneActivityPage;
