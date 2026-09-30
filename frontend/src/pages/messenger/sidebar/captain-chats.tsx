import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Bot } from 'lucide-react';
import { useUser } from '@/hooks/use-user';
import CustomAvatar from '@/components/custom/custom-avatar';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import Loader from '@/components/custom/loader';

type CaptainConversation = {
  id: string;
  visitor_name: string | null;
  visitor_email: string | null;
  page_url: string | null;
  status: 'open' | 'resolved' | 'pending' | 'snoozed';
  owner: 'ai' | 'human' | null;
  last_message: string | null;
  last_message_at: string | null;
  last_message_role?: 'visitor' | 'assistant' | 'agent' | 'note' | 'activity' | null;
  unread_count?: number;
  // null when neither the conversation nor its inbox has an assistant
  assistant_id: string | null;
  assistant_name: string | null;
};

const CaptainChats = ({
  setSelectedChat,
  selectedChat,
}: {
  setSelectedChat: (chat: any) => void;
  selectedChat?: any;
  isCompactLayout?: boolean;
}) => {
  const { user } = useUser();

  const { data: conversations = [], isLoading } = useQuery({
    queryKey: ['captainConversations', user?.uuid],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (user?.uuid) params.set('agent_user_id', user.uuid);
      const res = await captainFetch(`${CAPTAIN_API_BASE}/messenger-conversations?${params.toString()}`);
      return res.json();
    },
    // Same lightweight polling approach as the native Website channel — no
    // dedicated realtime channel for Captain conversations yet.
    refetchInterval: 5000,
    select: (json: any) => (json?.data as CaptainConversation[]) ?? [],
  });

  if (isLoading) {
    return <div className="flex items-center justify-center p-6"><Loader variant="blue" size="md" /></div>;
  }

  if (!conversations.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 h-full text-center p-6">
        <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center">
          <Bot className="w-5 h-5" />
        </div>
        <p className="text-sm text-gray-500 dark:text-muted-foreground">No Captain conversations yet</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto">
      {conversations.map((c) => {
        const isActive = selectedChat?.id === c.id;
        const label = c.visitor_name || c.visitor_email || 'Website visitor';
        const unread = isActive ? 0 : (c.unread_count || 0);
        const waiting = unread > 0;
        const preview = (c.last_message || '').replace(/\s+/g, ' ').trim();
        const previewText = !preview
          ? 'No messages yet'
          : c.last_message_role === 'agent'
            ? `You: ${preview}`
            : c.last_message_role === 'assistant'
              ? `AI: ${preview}`
              : preview;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedChat(c)}
            aria-label={waiting ? `${label}, ${unread} unread, ${previewText}` : `${label}, ${previewText}`}
            className={`flex items-center gap-3 p-3 text-left border-b border-gray-100 dark:border-border hover:bg-gray-50 dark:hover:bg-muted ${
              isActive ? 'bg-indigo-50' : ''
            }`}
          >
            <CustomAvatar name={label} size="36" showPresence={false} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-sm truncate ${
                    waiting ? 'font-semibold text-gray-950 dark:text-foreground' : 'font-medium text-gray-900 dark:text-foreground'
                  }`}
                >
                  {label}
                </p>
                <span
                  className={`text-[11px] shrink-0 tabular-nums ${
                    waiting ? 'font-semibold text-primary' : 'text-gray-400 dark:text-muted-foreground'
                  }`}
                >
                  {moment(c.last_message_at).fromNow()}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                    c.owner === 'human' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {c.owner === 'human' ? 'You' : 'AI'}
                </span>
                <span
                  className={`text-xs truncate min-w-0 flex-1 ${
                    waiting ? 'font-medium text-gray-700 dark:text-gray-200' : 'text-gray-400 dark:text-muted-foreground'
                  }`}
                >
                  {previewText}
                </span>
                {waiting && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums leading-none text-primary-foreground">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default CaptainChats;
