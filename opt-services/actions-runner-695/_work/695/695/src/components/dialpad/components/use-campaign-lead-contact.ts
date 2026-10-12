import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';

/**
 * The person behind a campaign lead, as their contact record has them.
 *
 * A lead row carries only what the dialler needs - a name, the number, an
 * e-mail, the campaign's own progress - so the call screen showed an agent
 * "Email" and nothing else about the person they were about to ring, while
 * their company, title, other numbers, address and the rest sat on the contact
 * the lead was made from.
 *
 * campaign-api already joins the two (`campaign-contact-details` on the
 * socket: the lead by its id with its contact looked up), so this asks for it
 * once per lead and keeps the answer. Read-only. Any failure is quiet - the
 * card then shows what the lead row itself carries, as it did before.
 */

const ASK_TIMEOUT_MS = 8000;

/** The first lead-shaped object in whatever envelope the socket hub used. */
export const leadWithContactFrom = (response: any): Record<string, any> | null => {
  const candidates = [
    response,
    response?.data,
    response?.data?.data,
    response?.data?.result,
    response?.result,
    response?.payload,
  ];
  for (const candidate of candidates) {
    const row = Array.isArray(candidate) ? candidate[0] : null;
    if (row && typeof row === 'object' && (Array.isArray(row.contacts) || row._id)) return row;
  }
  return null;
};

export const useCampaignLeadContact = (campaignNumberId: string | undefined | null) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const id = String(campaignNumberId || '').trim();
  const userDetail = useMemo(
    () => ({
      first_name: String(user?.user_info?.first_name || user?.first_name || '').trim(),
      last_name: String(user?.user_info?.last_name || user?.last_name || '').trim(),
      extension: String(user?.user_info?.extension || '').trim(),
      user_uuid: String(user?.uuid || '').trim(),
      company_uuid: String(user?.company_info?.uuid || user?.company_uuid || '').trim(),
      domain: String(user?.sip_credentials?.domain || user?.user_info?.domain || '').trim(),
      role: String(user?.role || user?.user_info?.role || '').trim(),
    }),
    [user],
  );

  const query = useQuery({
    queryKey: ['campaignLeadContact', id],
    queryFn: () =>
      new Promise<Record<string, any> | null>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          settled = true;
          resolve(null);
        }, ASK_TIMEOUT_MS);
        try {
          socketEventsManager?.emit(
            'campaign-contact-details',
            { body: { campaignNumberUuid: id, userDetail } },
            (response: any) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              resolve(leadWithContactFrom(response));
            },
          );
        } catch {
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      }),
    enabled:
      /^[0-9a-f]{24}$/i.test(id) &&
      Boolean(socketEventsManager) &&
      Boolean(userDetail.user_uuid && userDetail.company_uuid && userDetail.domain),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const contact = useMemo(() => {
    const list = query.data?.contacts;
    return Array.isArray(list) && list[0] && typeof list[0] === 'object' ? (list[0] as Record<string, any>) : null;
  }, [query.data]);

  return { contact, lead: query.data || null, isLoading: query.isLoading && query.fetchStatus !== 'idle' };
};
