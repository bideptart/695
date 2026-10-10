import { useMemo, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import Chat from '@/pages/messenger/chat';
import { useUser } from '@/hooks/use-user';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { chatEvents } from '@/context/socket-events';
import { buildRecordingChatUsers } from '../recordings/recording-chat-utils';
import MeetingFeedback from '../meeting-feedback-modal';
import { MeetingCard } from '../hub/meeting-card';
import { EmptyState, ErrorState, HubModal, LoadingState, SectionHeading } from '../hub/primitives';
import { useMeetingActions } from '../hub/use-meeting-actions';
import { useMeetingList } from '../hub/use-meeting-list';

/** Past view: ended meetings, with chat history, attendees, feedback and export. */
const PastMeetings = () => {
  const { user } = useUser() || ({} as any);
  const actorUuid = user?.uuid || user?.guest_info?.uuid || '';
  const socketDomain = user?.sip_credentials?.domain || '';
  const { allChats, messageList, socketEventsManager, handleGetMessageByChatId } = useSocketEvents();
  const [chatMeeting, setChatMeeting] = useState<any>(null);
  const [feedbackMeeting, setFeedbackMeeting] = useState<any>(null);

  const openChat = (meeting: any) => {
    const chatId = String(meeting?.meetingId || '').trim();
    if (!chatId) return;
    setChatMeeting(meeting);
    const known = Array.isArray(allChats) && allChats.some((c: any) => String(c?.chatId || '').trim() === chatId);
    const cached = Array.isArray(messageList)
      ? messageList.find((c: any) => String(c?.chatId || '').trim() === chatId)
      : null;
    const empty = !Array.isArray(cached?.messages) || cached.messages.length === 0;
    if (!known && empty && actorUuid) {
      if (socketEventsManager) {
        socketEventsManager.emit(chatEvents.GET_CHATS, {
          uuid: actorUuid,
          ...(socketDomain && { domain: socketDomain }),
        });
      }
      if (typeof handleGetMessageByChatId === 'function') {
        handleGetMessageByChatId({ chatId, userId: actorUuid });
      }
    }
  };

  const list = useMeetingList('past');
  const actions = useMeetingActions('past', { onChat: openChat, onFeedback: setFeedbackMeeting });

  const chatId = String(chatMeeting?.meetingId || '').trim();
  const chatUsers = useMemo(() => buildRecordingChatUsers({ meeting: chatMeeting }, user), [chatMeeting, user]);

  return (
    <section className="vmx-view" aria-label="Past Meetings">
      <SectionHeading
        title="Past Meetings"
        info="Meetings that have ended"
        count={list.rows.length}
        className="is-page"
      />

      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState
          onRetry={() => list.refetch()}
          isRetrying={list.isRefetching}
          description="We couldn't load your meeting history. Check your connection and try again."
        />
      ) : list.rows.length === 0 ? (
        <EmptyState
          icon={<Clock size={40} strokeWidth={1.5} aria-hidden="true" />}
          title="No past meetings"
          text="Ended meetings will appear here."
        />
      ) : (
        <div className="vmx-meeting-list">
          {list.rows.map((m) => (
            <MeetingCard key={m.meetingId} meeting={m} list="past" actions={actions} onFeedback={setFeedbackMeeting} />
          ))}
        </div>
      )}

      {list.isFetchingNextPage && <LoadingState text="Loading more meetings..." />}
      <div ref={list.sentinelRef} className="vmx-sentinel" aria-hidden="true" />
      {actions.element}

      {feedbackMeeting && (
        <HubModal
          open
          onOpenChange={(open) => !open && setFeedbackMeeting(null)}
          title="Feedback"
          subtitle={feedbackMeeting?.name}
          size="md"
        >
          <MeetingFeedback feedback={Array.isArray(feedbackMeeting?.feedback) ? feedbackMeeting.feedback : []} />
        </HubModal>
      )}

      {/* Read-only meeting chat history (messenger Chat). */}
      <Dialog open={!!chatMeeting} onOpenChange={(open) => !open && setChatMeeting(null)}>
        <DialogContent
          className="w-[96vw] max-w-[1100px] h-[88vh] overflow-hidden border border-border p-0"
          showCloseButton={false}
        >
          <DialogTitle className="sr-only">{chatMeeting?.name || 'Meeting chat'}</DialogTitle>
          <button
            type="button"
            className="absolute top-3.5 right-3.5 z-20 cursor-pointer flex items-center justify-center rounded-full w-9 h-9 bg-gray-100 text-gray-900/80 hover:bg-ucass-active hover:text-white transition-colors duration-200"
            onClick={() => setChatMeeting(null)}
            aria-label="Close chat"
          >
            <X className="w-4 h-4" />
          </button>
          {chatId ? (
            <div className="h-full min-h-0">
              <Chat
                chatId={chatId}
                fromMeetChat={false}
                isAgentChat={false}
                allowFallbackChat={true}
                fallbackChat={{
                  name: chatMeeting?.name || 'Meeting Chat',
                  description: `Meeting ID: ${chatId}`,
                  users: chatUsers,
                }}
                disableMessageHoverActions={true}
                disableRouteMaxHeight={true}
                hideFooter={true}
                disableCallActions={true}
                hiddenHeaderActions={['notes', 'folders', 'description']}
                disableInitialMessageFetch={true}
              />
            </div>
          ) : (
            <div className="h-full flex items-center justify-center px-6 text-sm text-gray-600">
              Meeting chat is not available.
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default PastMeetings;
