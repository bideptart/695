import ReportsTab from '@/pages/performance/reports-tab';
import { useAnalyticsRange } from '../kit/range';
import { FilterBar, PageHead } from '../kit/ui';

/* The full catalogue of reports, the same one the old Performance › Reports
   view held. The date range sits in the address like every other page, and a
   link with ?report=<id> still opens that report directly. */
const LibAllPage = () => {
  const range = useAnalyticsRange('7d');
  return (
    <div className="ab-page">
      <PageHead saveView title="All reports" sub="Every report you can open, searchable. Pick a report, then a date range." />
      <FilterBar interval={false} />
      <ReportsTab selectedRange={{ from: range.value.from, to: range.value.to }} />
    </div>
  );
};

export default LibAllPage;
