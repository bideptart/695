import { useState } from 'react';
import type { ChatNavState } from '@/hooks/messenger/use-chat-nav';
import type { ConversationListState } from '@/hooks/messenger/use-conversation-list';
import { useContactPanelWidth } from '@/hooks/messenger/use-contact-panel-width';
import AiAssistantPanel from './ai-assistant-panel';
import ContactPanel from './contact-panel';
import ContactPanelToggle from './contact-panel-toggle';
import MessageThread, { type ComposerTab } from './message-thread';

interface ConversationWorkspaceProps {
  /** Shared with the Conversation List — see src/pages/messenger/index.tsx,
   * which owns the single useConversationList instance both are given. */
  list: ConversationListState;
  /** Shared with the Chat nav sidebar — same useChatNav() instance, passed
   * down so the Contact panel's Agent/Team selects and Conversation Labels
   * section, and the message thread's header subtitle, resolve real
   * team/label ids to names against the same data the sidebar itself
   * renders from (see ./contact-panel.tsx, ./message-thread.tsx). */
  nav: ChatNavState;
  /** Shows a back arrow in the message thread's header, visible only below
   * `lg` -- see src/pages/messenger/index.tsx, which passes a handler that
   * clears the selected conversation so the mobile drill-down (rail+list ->
   * this workspace) can return to the Conversation List. Undefined on
   * desktop call sites that never collapse to a single pane. */
  onBackToList?: () => void;
}

/**
 * Conversation Workspace: the message thread + composer (./message-thread.tsx)
 * and the Contact panel (./contact-panel.tsx), shown in place of the
 * existing omni-channel Content component once a conversation is opened
 * from the mock Conversation List (see ../conversation-list). Mock data
 * only — see src/mock/messenger/conversations.ts.
 *
 * Renders nothing when nothing is selected; the page decides whether to
 * mount this or the real Content component based on
 * `list.selectedConversationId`, so this component only has to handle the
 * "briefly nothing is selected yet" edge case defensively.
 */
const ConversationWorkspaceInner = ({ list, nav, onBackToList }: ConversationWorkspaceProps) => {
  const conversation = list.selectedConversation;
  const [composerTab, setComposerTab] = useState<ComposerTab>('reply');
  // Below ~1440px the rail + Conversation List + message thread already
  // claim most of the available width (see use-chat-sidebar-width.ts) --
  // opening the Contact panel (350-600px) by default there is what
  // squeezed the thread's header into illegible truncation. Just a
  // one-time initial value: the floating ContactPanelToggle pill below
  // still lets anyone open/close it regardless of viewport.
  const [isContactPanelOpen, setIsContactPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1440 : true,
  );
  // Mutually exclusive with the Contact panel -- opening the AI Assistant
  // takes over the same right-rail slot (matches the reference: only one
  // of the two is visible at a time). See ./ai-assistant-panel.tsx.
  const [isAiAssistOpen, setIsAiAssistOpen] = useState(false);
  // Shared with both ContactPanel (the resize handle lives on the panel
  // itself) and ContactPanelToggle (the floating open/close pill, which
  // needs the *same* live width to track the panel's left edge while it's
  // being dragged) -- see ./contact-panel.tsx and ./contact-panel-toggle.tsx.
  const contactPanelWidth = useContactPanelWidth();

  if (!conversation) return null;

  return (
    <div className="relative flex h-full min-h-0 w-full">
      <MessageThread
        conversation={conversation}
        teams={nav.teams}
        onSendMessage={(message) => list.appendMessage(conversation.id, message)}
        onSendReply={async ({ files, ...payload }) => {
          await list.sendMessage(conversation.id, payload, files);
        }}
        isSendingReply={list.isSendingMessage}
        onDeleteMessage={list.deleteMessage}
        onTranslateMessage={list.translateMessage}
        onDeleteConversation={list.deleteConversation}
        composerTab={composerTab}
        onComposerTabChange={setComposerTab}
        onOpenAiAssist={() => setIsAiAssistOpen((prev) => !prev)}
        onBackToList={onBackToList}
        onStatusChange={(status, snoozedUntil) =>
          list.updateConversationStatus(conversation.id, status, snoozedUntil)
        }
        onTypingStatusChange={(isTyping) => list.sendTypingStatus(conversation.id, isTyping)}
        onAssigneeChange={(assignee) =>
          list.updateConversationAssignee(conversation.id, assignee)
        }
      />
      {isAiAssistOpen ? (
        <AiAssistantPanel onClose={() => setIsAiAssistOpen(false)} conversation={conversation} />
      ) : (
        <>
          {isContactPanelOpen && (
            <ContactPanel
              conversation={conversation}
              teams={nav.teams}
              chatLabels={nav.labels}
              onAddNoteClick={() => setComposerTab('note')}
              onAssigneeChange={(assignee) =>
                list.updateConversationAssignee(conversation.id, assignee)
              }
              onTeamChange={(team) => list.updateConversationTeam(conversation.id, team)}
              onPriorityChange={(priority) =>
                list.updateConversationPriority(conversation.id, priority)
              }
              onAddLabel={(labelId) => list.addConversationLabel(conversation.id, labelId)}
              onRemoveLabel={(labelId) => list.removeConversationLabel(conversation.id, labelId)}
              onCustomAttributesChange={(attributes) =>
                list.updateConversationCustomAttributes(conversation.id, attributes)
              }
              participantUuids={list.conversationParticipantUuids}
              onParticipantsChange={(userUuids) =>
                list.setConversationParticipants(conversation.id, userUuids)
              }
              isParticipantsLoading={list.isParticipantsLoading}
              onClose={() => setIsContactPanelOpen(false)}
              {...contactPanelWidth}
            />
          )}
          {/* Floating open/close pill for the Contact panel -- sits on the
              divider between the message thread and the panel (or near the
              thread's own right edge when closed) instead of living in the
              conversation header. See ./contact-panel-toggle.tsx. Hidden
              while the AI Assistant panel is showing in the same slot,
              since this pill's position only makes sense relative to the
              Contact panel's own width. */}
          <ContactPanelToggle
            isOpen={isContactPanelOpen}
            width={contactPanelWidth.width}
            onToggle={() => setIsContactPanelOpen((prev) => !prev)}
          />
        </>
      )}
    </div>
  );
};

/** Keyed by the open conversation's id so per-conversation local UI state
 * (the composer's draft text and Reply/Private Note tab, the Contact
 * panel's Pinned toggle) resets cleanly instead of leaking a draft typed
 * for one contact into another when the agent switches conversations. */
const ConversationWorkspace = ({ list, nav, onBackToList }: ConversationWorkspaceProps) => {
  if (!list.selectedConversation) return null;
  return (
    <ConversationWorkspaceInner
      key={list.selectedConversation.id}
      list={list}
      nav={nav}
      onBackToList={onBackToList}
    />
  );
};

export default ConversationWorkspace;
