import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useUser } from '@/hooks/use-user';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { fetchPhone } from '@/services/api';
import { pickRecentCallNumbers } from './recent-call-number-model';
import { useCallerName } from './use-caller-name';

export { type RecentCallNumber } from './recent-call-number-model';

export const useRecentCallNumbers = (query: string, excludeNumbers: string[] = []) => {
  const { user } = useUser();
  const { timeZone } = useCompanyTimeZone();
  const { callHistoryLiveUpdate } = useSocketEvents();
  const { resolveName } = useCallerName();
  const extension = String(user?.user_info?.extension || (user as any)?.sip_credentials?.extension || '').trim();
  const userId = String(user?.uuid || '').trim();
  const companyId = String(user?.company_info?.uuid || user?.company_uuid || '').trim();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['console-own-recent-calls', companyId, userId, extension, timeZone],
    enabled: Boolean(companyId && userId && extension),
    queryFn: () => fetchPhone({
      page: 1,
      limit: 20,
      type: 'call',
      self_only: true,
      filter: [],
      filter_date: {
        from: moment().subtract(90, 'days').format('YYYY-MM-DD'),
        to: moment().format('YYYY-MM-DD'),
        timezone: timeZone,
      },
      sort: { key: 'start_stamp', desc: true },
    }),
    staleTime: 15_000,
    retry: 1,
  });

  useEffect(() => {
    if (callHistoryLiveUpdate) void refetch();
  }, [callHistoryLiveUpdate?.receivedAt, refetch]);

  const numbers = useMemo(() => pickRecentCallNumbers(
    data?.data?.data?.result?.rows, extension, query, excludeNumbers, timeZone, resolveName,
  ), [data, extension, query, excludeNumbers, timeZone, resolveName]);

  return { numbers, isPending: Boolean(companyId && userId && extension) && isPending, isError, refetch };
};
