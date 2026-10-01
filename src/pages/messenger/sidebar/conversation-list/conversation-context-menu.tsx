import {
  AlarmClock,
  Check,
  CircleDotDashed,
  Copy,
  ExternalLink,
  Flag,
  Mail,
  MailOpen,
  Tag,
  Trash2,
  Users,
  UsersRound,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { handleAlert } from '@/lib/utils';
import { SNOOZE_PRESETS } from '@/lib/messenger/snooze-options';
import { PRIORITY_OPTIONS } from './constants';
import type { Conversation, ConversationPriority } from '@/interfaces/conversation-interface';
import type { ConversationListState } from '@/hooks/messenger/use-conversation-list';
import type { ChatNavTeamItem, ChatNavLabelItem } from '@/interfaces/chat-nav-interface';

/**
 * Conversation List's right-click menu -- Chat features spec §3
 * ("Conversation Context Menu"). Right-click (or a row's own kebab
 * button, wired the same way) on a Conversation List row instead of only
 * being reachable from inside an opened conversation's header, which is
 * where every one of these actions already lived (Resolve/Snooze/Priority
 * in message-thread.tsx's header dropdown, Assign agent/label in
 * contact-panel.tsx). This menu is a second entry point to those same
 * mutators (see `list` prop), not a second implementation of them --
 * "Optimistic UI" per the spec is already what those mutators do
 * (setLocalOverrides before the request resolves).
 *
 * Positioned at the click's own viewport coordinates via an invisible
 * 0-size DropdownMenuTrigger (Radix positions DropdownMenuContent
 * relative to its trigger element, not arbitrary x/y, so this is the
 * standard way to get a "right-click here" menu out of a component that's
 * normally anchored to a visible button).
 */
export interface ConversationContextMenuTarget {
  x: number;
  y: number;
  conversation: Conversation;
}

interface ConversationContextMenuProps {
  target: ConversationContextMenuTarget | null;
  onClose: () => void;
  list: ConversationListState;
  teams: ChatNavTeamItem[];
  labels: ChatNavLabelItem[];
  /** Full company directory -- same source contact-panel.tsx's own
   * "Assign agent" picker already uses (see that file's own comment on
   * why it isn't filtered to inbox members: participants are, assignees
   * aren't, in this build). */
  agentOptions: { id: string; name: string }[];
}

const ConversationContextMenu = ({
  target,
  onClose,
  list,
  teams,
  labels,
  agentOptions,
}: ConversationContextMenuProps) => {
  // Controlled directly via Radix's own `open` prop on the Root -- the
  // earlier version tried to "open" this by synthetically `.click()`-ing
  // an invisible trigger the instant a target landed, which never
  // actually opened anything: Radix's trigger opens on pointerdown, not a
  // programmatically dispatched `click` event, so the menu silently never
  // appeared on any right-click at all. `open`/`onOpenChange` on the Root
  // is the supported way to drive this without a real user gesture on the
  // trigger itself.
  const open = Boolean(target);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      {/* Kept mounted (not conditionally rendered) even while closed --
          Radix positions DropdownMenuContent relative to this trigger via
          Popper, so it has to already exist at the target's coordinates
          the moment `open` flips true, not be created alongside it. */}
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-hidden
          tabIndex={-1}
          style={{ position: 'fixed', top: target?.y ?? 0, left: target?.x ?? 0, width: 1, height: 1 }}
          className="pointer-events-none opacity-0"
        />
      </DropdownMenuTrigger>
      {target && <ConversationContextMenuBody target={target} onClose={onClose} list={list} teams={teams} labels={labels} agentOptions={agentOptions} />}
    </DropdownMenu>
  );
};

const ConversationContextMenuBody = ({
  target,
  list,
  teams,
  labels,
  agentOptions,
}: ConversationContextMenuProps & { target: ConversationContextMenuTarget }) => {
  const { conversation } = target;
  const isResolved = conversation.status === 'resolved';
  const isLabelApplied = (labelId: string) => conversation.labels.includes(labelId);
  const isOpen = list.selectedConversationId === conversation.id;
  const isUnread = conversation.unreadCount > 0;

  return (
      <DropdownMenuContent align="start" className="w-56">
        {isUnread ? (
          <DropdownMenuItem
            className="gap-2.5"
            onClick={() => {
              // Opening it is what actually marks it read server-side --
              // selecting a conversation already fires
              // markInboxApiConversationSeen (see use-conversation-list.ts's
              // own selectedConversationId effect), so there's no separate
              // "mark read" call to make here.
              list.setSelectedConversationId(conversation.id);
            }}
          >
            <MailOpen className="size-4 text-gray-500 dark:text-gray-400" />
            Mark as read
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className="gap-2.5"
            onClick={() => {
              list.markConversationUnread(conversation.id);
              // Reading a conversation and marking it unread are
              // contradictory states -- closing the thread if it's the one
              // currently open avoids showing a conversation the sidebar
              // now says is unread while its own messages sit fully
              // visible on screen (same reasoning Gmail/Chatwoot's own
              // "mark unread" closes the open thread for).
              if (isOpen) list.setSelectedConversationId(null);
            }}
          >
            <Mail className="size-4 text-gray-500 dark:text-gray-400" />
            Mark as unread
          </DropdownMenuItem>
        )}

        <DropdownMenuSeparator />

        {/* State constraint (spec §3): an already-resolved conversation
            offers Reopen instead of a second "Mark as resolved" -- same
            resolve/reopen toggle the workspace header's own
            primaryStatusAction already switches on. */}
        {isResolved ? (
          <DropdownMenuItem
            className="gap-2.5"
            onClick={() => list.updateConversationStatus(conversation.id, 'open')}
          >
            <Check className="size-4 text-gray-500 dark:text-gray-400" />
            Reopen conversation
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className="gap-2.5"
            onClick={() => list.updateConversationStatus(conversation.id, 'resolved')}
          >
            <Check className="size-4 text-gray-500 dark:text-gray-400" />
            Mark as resolved
          </DropdownMenuItem>
        )}
        {conversation.status !== 'pending' && (
          <DropdownMenuItem
            className="gap-2.5"
            onClick={() => list.updateConversationStatus(conversation.id, 'pending')}
          >
            <CircleDotDashed className="size-4 text-gray-500 dark:text-gray-400" />
            Mark as pending
          </DropdownMenuItem>
        )}

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2.5">
            <AlarmClock className="size-4 text-gray-500 dark:text-gray-400" />
            Snooze
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            {SNOOZE_PRESETS.map((preset) => (
              <DropdownMenuItem
                key={preset.value}
                onClick={() => {
                  const until = preset.resolve(new Date());
                  list.updateConversationStatus(
                    conversation.id,
                    'snoozed',
                    until ? until.toISOString() : null,
                  );
                }}
              >
                {preset.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2.5">
            <Flag className="size-4 text-gray-500 dark:text-gray-400" />
            Priority
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            {PRIORITY_OPTIONS.map((opt) => (
              <DropdownMenuItem
                key={String(opt.value)}
                className="gap-2.5"
                onClick={() => list.updateConversationPriority(conversation.id, opt.value as ConversationPriority)}
              >
                <span className={`size-2 shrink-0 rounded-full ${opt.dotClass}`} />
                {opt.label}
                {conversation.priority === opt.value && (
                  <Check className="ml-auto size-3.5 shrink-0 text-primary" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2.5" disabled={labels.length === 0}>
            <Tag className="size-4 text-gray-500 dark:text-gray-400" />
            Assign label
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-56">
            {labels.map((label) => (
              <DropdownMenuItem
                key={label.id}
                className="gap-2.5"
                onClick={() =>
                  isLabelApplied(label.id)
                    ? list.removeConversationLabel(conversation.id, label.id)
                    : list.addConversationLabel(conversation.id, label.id)
                }
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: label.color }}
                />
                {label.name}
                {isLabelApplied(label.id) && (
                  <Check className="ml-auto size-3.5 shrink-0 text-primary" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2.5" disabled={agentOptions.length === 0}>
            <Users className="size-4 text-gray-500 dark:text-gray-400" />
            Assign agent
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 w-56 overflow-y-auto">
            <DropdownMenuItem
              className="gap-2.5"
              onClick={() => list.updateConversationAssignee(conversation.id, null)}
            >
              Unassigned
              {!conversation.assignee && <Check className="ml-auto size-3.5 shrink-0 text-primary" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {agentOptions.map((agent) => (
              <DropdownMenuItem
                key={agent.id}
                className="gap-2.5"
                onClick={() => list.updateConversationAssignee(conversation.id, agent)}
              >
                {agent.name}
                {conversation.assignee?.id === agent.id && (
                  <Check className="ml-auto size-3.5 shrink-0 text-primary" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2.5" disabled={teams.length === 0}>
            <UsersRound className="size-4 text-gray-500 dark:text-gray-400" />
            Assign team
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            <DropdownMenuItem
              className="gap-2.5"
              onClick={() => list.updateConversationTeam(conversation.id, null)}
            >
              Unassigned
              {!conversation.team && <Check className="ml-auto size-3.5 shrink-0 text-primary" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {teams.map((team) => (
              <DropdownMenuItem
                key={team.id}
                className="gap-2.5"
                onClick={() => list.updateConversationTeam(conversation.id, team.id)}
              >
                {team.name}
                {conversation.team === team.id && (
                  <Check className="ml-auto size-3.5 shrink-0 text-primary" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          className="gap-2.5"
          onClick={() => window.open(`/messenger?chatId=${conversation.id}`, '_blank', 'noopener')}
        >
          <ExternalLink className="size-4 text-gray-500 dark:text-gray-400" />
          Open in new tab
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2.5"
          onClick={async () => {
            const url = `${window.location.origin}/messenger?chatId=${conversation.id}`;
            try {
              await navigator.clipboard.writeText(url);
              handleAlert({ type: 'success', text: 'Conversation link copied' });
            } catch {
              handleAlert({ type: 'error', text: 'Could not copy the link' });
            }
          }}
        >
          <Copy className="size-4 text-gray-500 dark:text-gray-400" />
          Copy conversation link
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          className="gap-2.5 text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
          onClick={() => list.deleteConversation(conversation.id)}
        >
          <Trash2 className="size-4" />
          Delete conversation
        </DropdownMenuItem>
      </DropdownMenuContent>
  );
};

export default ConversationContextMenu;
