import CallParkReportPage from '@/pages/reports/call-logs/call-park';
import './kpi.css';

/* Who parked a call and who picked it up. The screen draws its own title bar,
   period switch and count tiles (from /api/park/report's totals); inside
   Analytics the tiles take the KPI tile look (kpi.css). */
const PhoneParkPage = () => (
  <div className="ab-page ab-park">
    <CallParkReportPage />
  </div>
);

export default PhoneParkPage;
