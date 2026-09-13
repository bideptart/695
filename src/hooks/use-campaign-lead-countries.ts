import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getGroupContactsById } from '@/services/api';
import { tallyLeadCountries, type LeadCountryTally } from '@/lib/campaign-lead-countries';

/**
 * Where a campaign's leads actually are.
 *
 * The wizard knows which lead groups a campaign calls; it does not know a
 * single lead number, and nothing it already fetches carries one - the group
 * list returns names and counts, and the group-contact endpoint returns ids.
 * So the numbers have to be asked for, and this asks for as few as it can:
 * one page from at most the first two groups, never while the drawer is on a
 * step that does not show the answer.
 *
 * That is a sample, not an audit. It is enough to notice that a campaign set
 * to call the United States is pointed at a list of Indian numbers, which is
 * the mistake it exists to catch; it is not used to block anything.
 */

/** How many groups are sampled, and how many leads from each. */
export const LEAD_SAMPLE_GROUPS = 2;
export const LEAD_SAMPLE_PER_GROUP = 200;

export type CampaignLeadCountries = {
  tally: LeadCountryTally;
  /** True once at least one group has answered. */
  isReady: boolean;
  /** How many of the campaign's groups the tally covers. */
  groupsSampled: number;
  groupsTotal: number;
};

const EMPTY_TALLY: LeadCountryTally = {
  sampled: 0,
  readable: 0,
  topIso2: '',
  topCount: 0,
  topShare: 0,
  withoutCountryCode: 0,
};

export const useCampaignLeadCountries = (
  groupIds: string[],
  enabled = true,
): CampaignLeadCountries => {
  const ids = useMemo(
    () =>
      Array.from(new Set((groupIds || []).map((id) => String(id || '').trim()).filter(Boolean)))
        .slice(0, LEAD_SAMPLE_GROUPS),
    [groupIds],
  );

  const results = useQueries({
    queries: ids.map((groupId) => ({
      queryKey: ['campaign-lead-sample', groupId],
      queryFn: async () => {
        const response: any = await getGroupContactsById({
          page: 1,
          limit: LEAD_SAMPLE_PER_GROUP,
          isLeadList: true,
          groupId,
          filters: [],
        });
        const rows: any[] = response?.data?.data?.result?.rows || [];
        return rows.map((row) => row?.contact?.phone ?? row?.phone ?? '');
      },
      enabled: enabled && Boolean(groupId),
      staleTime: 10 * 60 * 1000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const numbers = results.flatMap((result) => (result.data as string[]) || []);
  const answered = results.filter((result) => result.isSuccess).length;

  return {
    tally: answered ? tallyLeadCountries(numbers) : EMPTY_TALLY,
    isReady: answered > 0,
    groupsSampled: answered,
    groupsTotal: (groupIds || []).filter(Boolean).length,
  };
};
