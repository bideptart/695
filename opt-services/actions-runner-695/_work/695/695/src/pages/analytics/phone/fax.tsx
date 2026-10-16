import { useQuery } from '@tanstack/react-query';
import { getFaxUsage } from '@/services/api';
import { readFaxUsage } from '@/lib/fax-billing';
import FaxHistory from '@/pages/admin-settings/billing/plan/fax-usage/fax-history';
import { PageHead } from '../kit/ui';
import { useAnalyticsAccess } from '../access';

/* Every fax sent and received: the same ledger Billing shows under Fax. The
   lines it may filter by are the ones the usage answer lists for this person. */
const PhoneFaxPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const { data: usage } = useQuery({
    queryKey: ['faxUsage'],
    queryFn: async () => readFaxUsage(await getFaxUsage({})),
    retry: false,
  });

  return (
    <div className="ab-page">
      <PageHead title={isAgent ? 'My faxes' : 'Fax log'} sub="Every fax sent and received" />
      <div className="mcm-soa">
        <FaxHistory lines={usage?.lines ?? []} />
      </div>
    </div>
  );
};

export default PhoneFaxPage;
