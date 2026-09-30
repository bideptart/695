import { useEffect, useRef } from 'react';
import {
  AlertTriangle, Bot, UserRound, Lock, ChevronDown, MoreHorizontal,
  CheckCheck, MessagesSquare, PanelLeftOpen, Link2, Globe, Ban, FileText,
} from 'lucide-react';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { getInitials } from '@/lib/utils';
import { FormattedMessage } from '@/components/captain/FormattedMessage';
import { Conversation, ThreadMessage, messageTime, isOutgoing, isOnline } from './conversation-helpers';

// Snooze durations. `until` is undefined for the open-ended case, which is the
// only behaviour that existed before — the conversation came back only when the
// customer wrote again.
const SNOOZE_OPTIONS: { label: string; until: () => string | undefined }[] = [
  {
    label: 'For an hour',
    until: () => new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  },
  {
    label: 'Until tomorrow',
    until: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d.toISOString();
    },
  },
  {
    label: 'Until next week',
    until: () => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      d.setHours(9, 0, 0, 0);
      return d.toISOString();
    },
  },
  { label: 'Until the customer replies', until: () => undefined },
];

type Props = {
  conversation: Conversation | null;
  messages: ThreadMessage[];
  isAllScope: boolean;
  listCollapsed: boolean;
  onExpandList: () => void;
  onToggleResolved: () => void;
  onMarkOpen: () => void;
  onSnooze: (until?: string) => void;
  onMarkPending: () => void;
  onAssignToMe: () => void;
  onHandBackToAi: () => void;
  onCopyLink: () => void;
  onToggleBlock: () => void;
  onSendTranscript: () => void;
};

const ActivityLine = ({ text }: { text: string }) => {
  const isError = /fail|error|block/i.test(text);
  return (
    <div className="my-2.5 flex items-center justify-center gap-3">
      <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700/60" />
      <span
        className={`shrink-0 rounded-full px-3 py-0.5 text-[11px] font-medium border ${
          isError
            ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
            : 'border-gray-200/80 bg-gray-100/80 text-gray-600 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-300'
        }`}
      >
        {text}
      </span>
      <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700/60" />
    </div>
  );
};

const NoteCard = ({ m }: { m: ThreadMessage }) => (
  <div className="my-2 rounded-xl border border-amber-300/60 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-100">
    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
      <Lock className="size-3" />
      {m.author_name || 'Private note'}
      <span className="font-normal opacity-80">· {messageTime(m.created_at)}</span>
    </div>
    <p className="whitespace-pre-wrap">{m.content}</p>
  </div>
);

const Bubble = ({ m }: { m: ThreadMessage }) => {
  const out = isOutgoing(m.role);
  const isAgent = m.role === 'agent';
  return (
    <div className={`flex items-end gap-2 ${out ? 'justify-end' : 'justify-start'}`}>
      {!out && (
        <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300">
          <UserRound className="size-3.5" />
        </div>
      )}
      <div className="min-w-0 max-w-[70%]">
        <div
          className={`rounded-2xl px-3.5 py-2 text-sm shadow-xs ${
            !out
              ? 'rounded-bl-md border border-gray-200 bg-gray-100 text-gray-900 dark:border-gray-700 dark:bg-gray-700 dark:text-gray-100'
              : 'rounded-br-md text-white'
          }`}
          style={out ? { background: 'var(--accent, #2563eb)', color: '#ffffff' } : undefined}
        >
          <FormattedMessage content={m.content} isUser={!out} />
          <div className={`mt-1 flex items-center gap-1 text-[10px] ${out ? 'text-white/80' : 'text-gray-500 dark:text-gray-400'}`}>
            <span>{messageTime(m.created_at)}</span>
            {out && !m.pending && <CheckCheck className="size-3" />}
          </div>
        </div>
      </div>
      {out && (
        <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
          {isAgent ? 'A' : <Bot className="size-3.5" />}
        </div>
      )}
    </div>
  );
};

const ConversationThread = (props: Props) => {
  const {
    conversation: c, messages, isAllScope, listCollapsed, onExpandList,
    onToggleResolved, onMarkOpen, onSnooze, onMarkPending, onAssignToMe, onHandBackToAi,
    onCopyLink, onToggleBlock, onSendTranscript,
  } = props;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, c?.id]);

  const resolved = c?.status === 'resolved';

  return (
    <div className="flex min-h-0 flex-1 flex-col border-r border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-850">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-gray-200 bg-gray-50/80 px-4 py-2.5 dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center gap-2.5">
          {listCollapsed && (
            <button
              type="button"
              onClick={onExpandList}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-gray-200 dark:hover:bg-gray-800 hover:text-foreground"
              title="Show list"
            >
              <PanelLeftOpen className="size-4" />
            </button>
          )}
          {c && (
            <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary dark:text-blue-400">
              {getInitials(c.visitor_name || 'Visitor') || <UserRound className="size-4" />}
              {isOnline(c.last_message_at) && (
                <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-green-500" />
              )}
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-semibold capitalize text-gray-900 dark:text-gray-100">
                {c ? c.visitor_name || 'Visitor' : 'Select a conversation'}
              </h3>
              {c && !c.visitor_email && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <AlertTriangle className="size-3.5 text-amber-500" />
                    </TooltipTrigger>
                    <TooltipContent>Visitor identity not verified (no email)</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
            {c && (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Globe className="size-3" />
                {isAllScope && c.inbox_name ? c.inbox_name : 'Website'}
              </p>
            )}
          </div>
        </div>

        {c && (
          <div className="flex items-center gap-1.5">
            {/* Resolve split-button */}
            <div className="flex overflow-hidden rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xs">
              <button
                type="button"
                onClick={onToggleResolved}
                className="px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer"
              >
                {resolved ? 'Reopen' : 'Resolve'}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger className="border-l border-gray-300 dark:border-gray-600 px-1.5 text-gray-700 dark:text-gray-200 transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer">
                  <ChevronDown className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={onToggleResolved}>
                    {resolved ? 'Reopen conversation' : 'Resolve conversation'}
                  </DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger disabled={c.status === 'snoozed'}>
                      Snooze
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {SNOOZE_OPTIONS.map((opt) => (
                        <DropdownMenuItem key={opt.label} onClick={() => onSnooze(opt.until())}>
                          {opt.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem onClick={onMarkPending} disabled={c.status === 'pending'}>
                    Mark as pending
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onMarkOpen} disabled={c.status === 'open'}>
                    Mark open
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger className="rounded-lg border border-gray-300 dark:border-gray-600 p-1.5 text-muted-foreground hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-foreground cursor-pointer">
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onAssignToMe} disabled={!!c.assigned_agent_uuid}>
                  Assign to me
                </DropdownMenuItem>
                {c.owner === 'human' && (
                  <DropdownMenuItem onClick={onHandBackToAi}>Hand back to AI</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onToggleBlock} className={c.blocked ? '' : 'text-red-600'}>
                  <Ban className="mr-2 size-3.5" /> {c.blocked ? 'Unblock contact' : 'Block contact'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onSendTranscript}>
                  <FileText className="mr-2 size-3.5" /> Send transcript
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onCopyLink}>
                  <Link2 className="mr-2 size-3.5" /> Copy conversation link
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-6 py-4">
        {!c ? (
          <div className="flex h-full flex-col items-center justify-center gap-2">
            <MessagesSquare className="size-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">Please select a conversation from left pane</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="pt-10 text-center text-xs text-muted-foreground">No messages yet.</div>
        ) : (
          messages.map((m) =>
            m.message_type === 'activity' ? (
              <ActivityLine key={m.id} text={m.content} />
            ) : m.message_type === 'note' ? (
              <NoteCard key={m.id} m={m} />
            ) : (
              <Bubble key={m.id} m={m} />
            ),
          )
        )}
      </div>
    </div>
  );
};

export default ConversationThread;
