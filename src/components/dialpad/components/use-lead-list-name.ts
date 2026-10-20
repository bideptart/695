import { useQuery } from '@tanstack/react-query';
import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import { routes } from '@/services/api/routes';
import { leadListNames, listLabel } from '@/lib/inbound-lead-screen';

/**
 * The lead list a campaign lead is on, by name ("Q4 renewals"), for the cards
 * that show a lead calling in.
 *
 * The lead's row has no list; its campaign was made from lead lists
 * (campaign.groupId), and the company's lead lists give the names
 * (lib/inbound-lead-screen.ts). Both are read once and kept. Quiet on any
 * failure - an agent's ringing card must never toast an error about a list -
 * and the card then simply leaves the list out.
 */

const isId = (value: string) => /^[0-9a-f]{24}$/i.test(value);

const quiet = (config: CustomAxiosRequestConfig) => apiClient({ ...config, hideToastOnError: true } as CustomAxiosRequestConfig);

export const useLeadListName = (
  leadCampaignId: string | null | undefined,
  contact?: Record<string, any> | null,
): string => {
  const id = String(leadCampaignId || '').trim();
  const enabled = isId(id);
  const campaign = useQuery({
    queryKey: ['leadCallCampaign', id],
    queryFn: () =>
      quiet({ method: routes.CAMPAIGN_DETAIL.METHOD, url: routes.CAMPAIGN_DETAIL.URL, data: { campaignId: id } }),
    select: (res: any) => res?.data?.data?.result || null,
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const groups = useQuery({
    queryKey: ['leadCallLeadLists'],
    queryFn: () =>
      quiet({
        method: routes.GROUP_LIST.METHOD,
        url: routes.GROUP_LIST.URL,
        data: { page: 1, limit: 200, type: 'LEAD', generatedBy: null },
      }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: enabled && Boolean(campaign.data),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return listLabel(
    leadListNames({
      campaignGroupIds: campaign.data?.groupId,
      groups: groups.data,
      contactGroupIds: contact?.groupMeta ?? contact?.groupId,
    }),
  );
};
