import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  type CompanyDefaultTemplate,
} from '@/lib/company-defaults';
import { readVoicemailRetention } from '@/lib/voicemail-retention';

export const useVoicemailRetention = () => {
  const query = useQuery<CompanyDefaultTemplate | null>({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });

  const policy = useMemo(() => readVoicemailRetention(query.data?.settings), [query.data]);

  return { policy, isLoading: query.isLoading };
};
