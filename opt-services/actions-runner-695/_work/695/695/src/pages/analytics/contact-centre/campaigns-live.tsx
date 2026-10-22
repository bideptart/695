import CampaignActivityTab from '@/pages/performance/campaign-activity-tab';
import { CompanyFiguresOnly, FilterBar, PageHead, SkelBlock } from '../kit/ui';
import { useAnalyticsRange } from '../kit/range';
import { useViewerLevel } from '../reach';

const CcCampaignsLivePage = () => {
  const range = useAnalyticsRange();
  /* Campaign totals are the whole company's; a viewer cut to their own calls does not see them. */
  const viewer = useViewerLevel();
  return (
    <div className="ab-page">
      <PageHead title="Campaigns" sub="Outbound campaigns: progress, contact rate and compliance" live />
      <FilterBar interval={false} />
      {!viewer.ready ? <SkelBlock /> : viewer.level === 'own' ? <CompanyFiguresOnly what="Campaign totals" /> : <CampaignActivityTab selectedRange={range.value} />}
    </div>
  );
};

export default CcCampaignsLivePage;
