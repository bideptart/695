import { Link } from 'react-router-dom';
import CallVolume from '@/pages/reports/call-logs/call-volumn';

/* This release has the Volume view only. That screen keeps its own title bar,
   so the explanation sits in a note beneath it. */
const PhoneCallsPage = () => (
  <div className="ab-page">
    <CallVolume />
    <p className="ab-ph-sub" style={{ padding: "8px 16px" }}>
      Call outcomes, repeat callers and numbers are in the <Link to="/analytics/library">Library</Link>.
    </p>
  </div>
);

export default PhoneCallsPage;
