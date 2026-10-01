import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Plus, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import NewSmsDialog from './new-sms-dialog';
import {
  getInboxApiConversations,
  getInboxApiInboxes,
  type InboxApiConversation,
  type InboxApiInbox,
} from '@/services/api/inbox-api';

/**
 * Chat > SMS: conversations from SMS inboxes (inbox-api
 * docs/sms-inbox-10dlc-plan.md) -- own numbers and Twilio alike.
 * One inbox-api list request per SMS inbox (the list endpoint filters by a
 * single inbox_id), merged newest first. Polls like the Website tab does; the
 * inbox-api socket events can replace the poll later.
 */
export const isSmsInbox = (inbox: InboxApiInbox) =>
  inbox.channel_type === 'Channel::Sms' ||
  (inbox.channel_type === 'Channel::TwilioSms' && inbox.channel?.medium !== 'whatsapp');

export type SmsChat = InboxApiConversation & { inbox: InboxApiInbox };

const STATUS_TABS = [
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
] as const;

export const smsContactLabel = (c: InboxApiConversation) => c.contact_display_name || 'Unknown number';

const SmsChats = ({
  setSelectedChat,
  selectedChat,
}: {
  setSelectedChat: (chat: any) => void;
  selectedChat?: any;
  isCompactLayout?: boolean;
}) => {
  const [status, setStatus] = useState<(typeof STATUS_TABS)[number]['value']>('open');
  const [inboxFilter, setInboxFilter] = useState<string>('all');
  const [composing, setComposing] = useState(false);

  const inboxesQuery = useQuery({
    queryKey: ['inbox-api', 'inboxes'],
    queryFn: () => getInboxApiInboxes(),
    select: (res: any) => ((res?.data?.data as InboxApiInbox[]) || []).filter(isSmsInbox),
  });
  const smsInboxes = useMemo(() => inboxesQuery.data || [], [inboxesQuery.data]);
  const inboxIds = smsInboxes.map((i) => i.id).join(',');

  const conversationsQuery = useQuery({
    queryKey: ['inbox-api', 'sms-conversations', status, inboxIds],
    enabled: smsInboxes.length > 0,
    refetchInterval: 5000,
    queryFn: async () => {
      const pages = await Promise.all(
        smsInboxes.map((inbox) =>
          getInboxApiConversations({ inbox_id: inbox.id, status, sort_by: 'last_activity_at' }).then((res) =>
            (res?.data?.data || []).map((c) => ({ ...c, inbox }) as SmsChat),
          ),
        ),
      );
      return pages.flat().sort((a, b) => moment(b.last_activity_at).valueOf() - moment(a.last_activity_at).valueOf());
    },
  });

  const rows = (conversationsQuery.data || []).filter(
    (c) => inboxFilter === 'all' || String(c.inbox_id) === inboxFilter,
  );

  if (inboxesQuery.isLoading) return <div className="p-4 text-sm text-gray-400">Loading…</div>;

  if (!smsInboxes.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 h-full text-center p-6">
        <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center">
          <Smartphone className="w-5 h-5" />
        </div>
        <p className="text-sm text-gray-500">No SMS inboxes yet</p>
        <p className="text-xs text-gray-400">An admin can add one under Channels › New Inbox › SMS.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-col gap-2 p-3 border-b border-gray-100">
        <div className="flex items-center gap-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatus(tab.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                status === tab.value ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <Button size="sm" variant="outline" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={() => setComposing(true)}>
            <Plus className="w-3.5 h-3.5" /> New text
          </Button>
        </div>
        {smsInboxes.length > 1 && (
          <select
            value={inboxFilter}
            onChange={(e) => setInboxFilter(e.target.value)}
            className="min-h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs text-gray-700"
          >
            <option value="all">All SMS inboxes</option>
            {smsInboxes.map((inbox) => (
              <option key={inbox.id} value={String(inbox.id)}>
                {inbox.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {composing && (
        <NewSmsDialog
          inboxes={smsInboxes}
          onClose={() => setComposing(false)}
          onCreated={(conversationId, inbox, number) => {
            setStatus('open');
            // Minimal row so the pane opens right away; the list refetch fills in the rest.
            setSelectedChat({ id: conversationId, inbox_id: inbox.id, inbox, status: 'open', contact_display_name: number });
          }}
        />
      )}

      <div className="flex-1 min-h-0 overflow-y-auto">
        {conversationsQuery.isLoading && <div className="p-4 text-sm text-gray-400">Loading…</div>}
        {!conversationsQuery.isLoading && rows.length === 0 && (
          <p className="p-6 text-center text-sm text-gray-500">No {status} SMS conversations.</p>
        )}
        {rows.map((c) => {
          const isActive = selectedChat?.id === c.id;
          const label = smsContactLabel(c);
          const preview = c.last_message_summary
            ? `${c.last_message_summary.outgoing ? 'You: ' : ''}${c.last_message_summary.content || ''}`
            : '';
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedChat(c)}
              className={`flex w-full items-center gap-3 p-3 text-left border-b border-gray-100 hover:bg-gray-50 ${
                isActive ? 'bg-indigo-50' : ''
              }`}
            >
              <div className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900 truncate">{label}</p>
                  <span className="text-[11px] text-gray-400 shrink-0">{moment(c.last_activity_at).fromNow()}</span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-xs text-gray-500 truncate">{preview || c.inbox.name}</span>
                  {c.unread_count > 0 && (
                    <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">
                      {c.unread_count}
                    </span>
                  )}
                </div>
                {preview && <span className="text-[11px] text-gray-400">{c.inbox.name}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default SmsChats;
