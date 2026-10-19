import { getSmsLogList } from '@/services/api';
import type { RangeValue } from '../kit/range';
import { smsDateFilter } from '../data/sms-figures';

/* The SMS log Usage & cost counts text charges from (the cost report counts
   calls only). Apart from the page so the menu can ask for it on hover. */
const SMS_LIMIT = 1000;

export const costSmsQuery = (range: RangeValue) => ({
  queryKey: ['analyticsPhoneCostSms', range.from, range.to] as const,
  queryFn: () =>
    getSmsLogList({
      page: 1,
      limit: SMS_LIMIT,
      filter_date: { from: range.from, to: range.to, timezone: range.timezone },
      filter: smsDateFilter(range.from, range.to),
    }),
  staleTime: 60 * 1000,
});
