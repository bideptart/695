import CampaignActivityTab from '@/pages/performance/campaign-activity-tab';
import { FilterBar, PageHead } from '../kit/ui';
import { useAnalyticsRange } from '../kit/range';

const CcCampaignsLivePage = () => {
  const range = useAnalyticsRange();
  return (
    <div className="ab-page">
      <PageHead title="Campaigns" sub="Outbound campaigns: progress, contact rate and compliance" live />
      <FilterBar interval={false} />
      <CampaignActivityTab selectedRange={range.value} />
    </div>
  );
};

export default CcCampaignsLivePage;
