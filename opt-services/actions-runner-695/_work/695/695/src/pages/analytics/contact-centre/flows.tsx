import FlowsTab from '@/pages/performance/flows-tab';
import { FilterBar, PageHead } from '../kit/ui';
import { useAnalyticsRange } from '../kit/range';

const CcFlowsPage = () => {
  const range = useAnalyticsRange();
  return (
    <div className="ab-page">
      <PageHead saveView title="Call flows" sub="How calls moved through your call flows" />
      <FilterBar interval={false} />
      <FlowsTab selectedRange={range.value} />
    </div>
  );
};

export default CcFlowsPage;
