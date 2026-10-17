import { useQuery } from '@tanstack/react-query';
import { getFaxUsage } from '@/services/api';
import { readFaxUsage } from '@/lib/fax-billing';
import FaxHistory from '@/pages/admin-settings/billing/plan/fax-usage/fax-history';
import { ReportRangeSink } from '@/pages/reports/report-range';
import { PageHead } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { FaxKpis, defaultFaxRange, useReportRangeState } from './record-kpis';

/* Every fax sent and received: the same ledger Billing shows under Fax. The
   lines it may filter by are the ones the usage answer lists for this person.
   The KPI row counts the same ledger for the days the list below is set to. */
const PhoneFaxPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const [range, takeRange] = useReportRangeState(defaultFaxRange);
  const { data: usage } = useQuery({
    queryKey: ['faxUsage'],
    queryFn: async () => readFaxUsage(await getFaxUsage({})),
    retry: false,
  });

  return (
    <div className="ab-page ab-fax">
      <PageHead title={isAgent ? 'My faxes' : 'Fax log'} sub="Every fax sent and received" />
      <FaxKpis range={range} />
      <div className="mcm-soa">
        <ReportRangeSink.Provider value={takeRange}>
          <FaxHistory lines={usage?.lines ?? []} />
        </ReportRangeSink.Provider>
      </div>
    </div>
  );
};

export default PhoneFaxPage;
