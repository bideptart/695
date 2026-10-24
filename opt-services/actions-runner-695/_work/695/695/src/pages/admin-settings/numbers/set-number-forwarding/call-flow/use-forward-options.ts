/* The lists a destination step can pick from: the same people, greetings,
   groups, menus, queues and AI receptionists the Call Handling tab offers
   (call-handling/index.tsx and hours/index.tsx read them the same way). */
import { useQueries, useQuery } from '@tanstack/react-query';
import { useFormContext } from 'react-hook-form';
import { forwardActionType, getAIReceptionistList, getDepartmentList, getUserList, ivrList } from '@/services/api';
import { PEOPLE_MAX_PAGES, fetchAllPages } from '@/lib/fetch-all-pages';
import { mergeByUuid, mergePeopleByExtension } from '@/lib/forwarding-people';
import { useGetGreetings, useGetQueueList } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';

export interface DestinationOption {
  label: string;
  value: string;
  name?: string;
}

const SITE_TYPES = ['EXTENSION', 'DEPARTMENT', 'IVR', 'QUEUE'];

export function useForwardOptions() {
  const { watch } = useFormContext();
  const { user } = useUser();
  const siteUuid = watch('did_info')?.site?.value || user?.user_info?.site_uuid;

  const siteLists = useQueries({
    queries: SITE_TYPES.map((type) => ({
      queryKey: [`forwardActionType-call-forwarding-${type}`, siteUuid, type],
      queryFn: () => forwardActionType({ page: 1, limit: 1000, filters: [], search: '', site_uuid: siteUuid, type }),
      enabled: !!siteUuid,
      select: (data: any) => data?.data?.data?.result?.rows || [],
    })),
  });
  const { data: companyPeople = [] } = useQuery({
    queryKey: ['forwardingCompanyPeople'],
    queryFn: () => fetchAllPages((payload: any) => getUserList(payload, { hideToastOnError: true }), {}, { maxPages: PEOPLE_MAX_PAGES }),
    staleTime: 60_000,
    retry: false,
  });
  const { data: companyGroups = [] } = useQuery({
    queryKey: ['getDepartmentList', 'forwardingCompanyGroups'],
    queryFn: () => getDepartmentList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    staleTime: 60_000,
    retry: false,
  });
  const { data: companyMenus = [] } = useQuery({
    queryKey: ['forwardingCompanyMenus'],
    queryFn: () => ivrList({ page: 1, limit: 1000 } as any),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    staleTime: 60_000,
    retry: false,
  });
  const { data: aiAgents = [] } = useQuery({
    queryKey: ['getAIReceptionistList'],
    queryFn: () => getAIReceptionistList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });
  const { greetingList } = useGetGreetings();
  const { data: queues = [] } = useGetQueueList();

  const people = mergePeopleByExtension(siteLists[0]?.data as any, companyPeople as any);
  const groups = mergeByUuid(siteLists[1]?.data as any, companyGroups as any);
  const menus = mergeByUuid(siteLists[2]?.data as any, companyMenus as any);

  const name = (p: any) => `${p?.first_name || ''}${p?.last_name ? ` ${p.last_name}` : ''}`.trim();
  const lists: Record<string, DestinationOption[]> = {
    EXTENSION: people.map((p: any) => ({ label: `${name(p)} (${p.extension})`, value: String(p.extension), name: name(p) })),
    VOICEMAIL: people.map((p: any) => ({ label: `${name(p)} (${p.extension})`, value: String(p.extension), name: name(p) })),
    GREETING: (greetingList || []).map((g: any) => ({ label: g?.name, value: g?.filename, name: g?.name })),
    MESSAGE: (greetingList || []).map((g: any) => ({ label: g?.name, value: g?.filename, name: g?.name })),
    DEPARTMENT: groups.map((d: any) => ({ label: d?.name, value: String(d?.uuid), name: d?.name })),
    IVR: menus.map((m: any) => ({ label: m?.name, value: String(m?.uuid), name: m?.name })),
    QUEUE: (queues as any[]).map((q: any) => ({ label: q?.name, value: String(q?._id), name: q?.name })),
    AI: (aiAgents as any[]).map((a: any) => ({ label: a?.agentName, value: String(a?.agent_uuid || a?.id), name: a?.agentName })),
  };

  /* An empty list says where the first one is made, not just "No options". */
  const emptyMessage: Record<string, string> = {
    DEPARTMENT: 'No groups yet. Create a group first, then choose it here.',
    IVR: 'No IVR menus yet. Create an IVR menu first, then choose it here.',
    QUEUE: 'No call queues yet. Create a queue first, then choose it here.',
    AI: 'No AI receptionists yet.',
    GREETING: 'No announcements yet. Upload one under Media first.',
    MESSAGE: 'No announcements yet. Upload one under Media first.',
  };

  return {
    optionsFor: (type: string): DestinationOption[] => lists[type] || [],
    emptyMessageFor: (type: string): string => emptyMessage[type] || 'No options',
  };
}
