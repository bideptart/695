import ScheduledReports from '@/pages/reports/scheduled';
import { PageHead } from '../kit/ui';
import '../phone/kpi.css';

/* Reports emailed on a schedule. Only administrators create, run or delete a
   schedule; the page itself enforces that, so it is not repeated here. */
const LibScheduledPage = () => (
  <div className="ab-page ab-sched-page">
    <PageHead title="Scheduled & exports" sub="Reports emailed on their own, as a link to a CSV file." />
    <ScheduledReports embedded />
  </div>
);

export default LibScheduledPage;
