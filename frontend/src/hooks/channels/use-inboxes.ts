import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createInboxApiInbox,
  deleteInboxApiInbox,
  getInboxApiInboxes,
  setInboxApiMembers,
} from '@/services/api/inbox-api';
import { mapInboxApiInboxToInbox } from '@/lib/channels/channel-type-mapping';
import { getChannelTypeDefinition } from '@/mock/inbox/channel-types';
import type { Inbox } from '@/interfaces/channel-interface';

/**
 * Real, inbox-api-backed state for the Activity → Channels area. GET
 * /api/inboxes (via the same `['inbox-api', 'inboxes']` query key
 * hooks/messenger/use-chat-nav.ts already uses, so creating an inbox here
 * refreshes the Chat sidebar's CHANNELS section too, and vice versa) plus
 * POST /api/inboxes for create and DELETE /api/inboxes/:id for delete.
 */
export interface AddInboxSubmission {
  name: string;
  /** Rails STI class name, e.g. "Channel::Whatsapp" or "Channel::TwilioSms"
   * — the routed wizard's add-agents-step.tsx works this out itself
   * (CHANNEL_TYPE_KEY_TO_STI for every generic channel + WhatsApp Cloud/
   * Embedded, or a literal "Channel::TwilioSms" for WhatsApp via Twilio)
   * rather than this hook re-deriving it from a channelType key, since
   * Twilio doesn't have a ChannelTypeKey of its own — see
   * lib/channels/channel-type-mapping.ts's header comment. */
  channelTypeSTI: string;
  channelAttributes: Record<string, any>;
  agentIds: string[];
  /** Inbox-level (not channel-level) attributes — currently just the
   * Website step's "Enable channel greeting" toggle, which maps to
   * Inbox#greeting_enabled/#greeting_message rather than a
   * Channel::WebWidget column (see channel-type-mapping.ts's
   * buildInboxAttributes). Optional; other channel types omit it. */
  inboxAttributes?: {
    greeting_enabled?: boolean;
    greeting_message?: string;
  };
}

export const useInboxes = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  const inboxesQuery = useQuery({
    queryKey: ['inbox-api', 'inboxes'],
    queryFn: () => getInboxApiInboxes(),
    select: (res) => res.data?.data ?? [],
  });

  const inboxes: Inbox[] = useMemo(
    () => (inboxesQuery.data ?? []).map(mapInboxApiInboxToInbox),
    [inboxesQuery.data],
  );

  const filteredInboxes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inboxes;
    return inboxes.filter((inbox) => {
      const label = getChannelTypeDefinition(inbox.channelType)?.label || inbox.channelType;
      return (
        inbox.name.toLowerCase().includes(q) ||
        (inbox.identifier || '').toLowerCase().includes(q) ||
        label.toLowerCase().includes(q)
      );
    });
  }, [inboxes, search]);

  const groupedInboxes = useMemo(() => {
    const groups: Record<string, Inbox[]> = {};
    filteredInboxes.forEach((inbox) => {
      groups[inbox.channelType] = groups[inbox.channelType] || [];
      groups[inbox.channelType].push(inbox);
    });
    return groups;
  }, [filteredInboxes]);

  const invalidateInboxes = () =>
    queryClient.invalidateQueries({ queryKey: ['inbox-api', 'inboxes'] });

  const createMutation = useMutation({
    mutationFn: (submission: AddInboxSubmission) =>
      createInboxApiInbox({
        inbox: {
          name: submission.name,
          channel_type: submission.channelTypeSTI,
          channel_attributes: submission.channelAttributes,
          ...submission.inboxAttributes,
        },
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteInboxApiInbox(id),
    onSuccess: invalidateInboxes,
  });

  /** Creates the inbox, then (if any agents were picked in the wizard's
   * "Add Agents" step) sets its member list in one follow-up call — see
   * setInboxApiMembers's header comment. Both calls' failures propagate as
   * a thrown/rejected promise so add-agents-step.tsx can show a real error
   * instead of silently pretending success. */
  const submitInbox = async (submission: AddInboxSubmission): Promise<Inbox | null> => {
    // name is intentionally blank for channel types (e.g. Telegram) whose
    // display name is derived server-side (Api::InboxesController#default_inbox_name)
    // rather than collected in the wizard — only channelTypeSTI is required here.
    if (!submission.channelTypeSTI) return null;
    const created = await createMutation.mutateAsync(submission);
    const newInbox = created.data?.data;
    if (newInbox && submission.agentIds.length > 0) {
      await setInboxApiMembers(newInbox.id, submission.agentIds);
    }
    await invalidateInboxes();
    return newInbox ? mapInboxApiInboxToInbox(newInbox) : null;
  };

  const deleteInbox = (id: string) => deleteMutation.mutateAsync(id);

  return {
    inboxes: filteredInboxes,
    groupedInboxes,
    totalCount: inboxes.length,
    search,
    setSearch,
    submitInbox,
    deleteInbox,
    isLoading: inboxesQuery.isLoading,
    isCreating: createMutation.isPending,
    createError: createMutation.error as Error | null,
  };
};

export default useInboxes;
