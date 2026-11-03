/* The Billing and Onboarding Status report, at a clean address:
   /reports/billing-onboarding-status. The report itself is the static page in
   public/reports/, shown here full screen so the address, the browser title and the back
   button behave like any other page. */

import { useEffect } from 'react';

const StatusReport = () => {
  useEffect(() => {
    const before = document.title;
    document.title = 'Billing and Onboarding Status';
    return () => {
      document.title = before;
    };
  }, []);
  return (
    <iframe
      title="Billing and Onboarding Status"
      src="/reports/billing-onboarding-status.html"
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', border: 0, background: 'transparent' }}
    />
  );
};

export default StatusReport;
