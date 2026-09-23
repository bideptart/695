/* Does the server read `routing_options` yet? One hook, three editors.
 *
 * It answers false while the catalogue is still loading and false if the
 * request fails, because the safe answer is always "keep the control that
 * works". See src/lib/routing-capability.ts for the rule it feeds.
 */
import { useQuery } from '@tanstack/react-query';

import { readRoutingOptionsCapability } from '@/lib/routing-capability';
import {
  OFFICE_POLICY_CATALOG_QUERY_KEY,
  fetchOfficePolicyCatalog,
} from '@/lib/site-policy-api';

export const useRoutingOptionsCapability = (): boolean => {
  const { data } = useQuery({
    queryKey: OFFICE_POLICY_CATALOG_QUERY_KEY,
    queryFn: fetchOfficePolicyCatalog,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return readRoutingOptionsCapability(data);
};
