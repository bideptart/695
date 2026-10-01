import Chat from '@/pages/messenger/chat';
import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useMemo } from 'react';

const normalizeParticipantId = (value: any) =>
  String(value || '')
    .trim()
    .split('/')
    .pop()
    ?.toLowerCase() || '';

const getChatUserParticipantIds = (chatUser: any) =>
  [
    chatUser?.jid,
    chatUser?.user_jid,
    chatUser?.meeting_jid,
    chatUser?.jitsi_jid,
    chatUser?.jitsiJid,
  ]
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .map(normalizeParticipantId)
    .filter(Boolean);

/*
 * The meeting chat tab: the messenger's own Chat over the socket, keyed by the
 * meeting code, with @mentions limited to people currently in the call.
 */
const MeetingChat = () => {
  const params = new URLSearchParams(window.location.search);
  const chatId = params.get('meetCode');
  const { participantsListing = [], roomCode } = useJitsi();
  const { allChats = [] } = useSocketEvents();
  const meetingChatId = chatId || roomCode;
  const joinedMentionUsers = useMemo(() => {
    const joinedParticipantIds = new Set(
      (Array.isArray(participantsListing) ? participantsListing : [])
        .map((participant: any) => normalizeParticipantId(participant?._id))
        .filter(Boolean),
    );
    const meetingUsers =
      (Array.isArray(allChats) ? allChats : []).find((chat: any) => chat?.chatId === meetingChatId)
        ?.users || [];

    return (Array.isArray(meetingUsers) ? meetingUsers : []).filter((chatUser: any) =>
      getChatUserParticipantIds(chatUser).some((participantId) =>
        joinedParticipantIds.has(participantId),
      ),
    );
  }, [allChats, meetingChatId, participantsListing]);

  return (
    <div className="live-chat-host">
      <Chat chatId={meetingChatId || ''} fromMeetChat={true} mentionUsers={joinedMentionUsers} />
    </div>
  );
};

export default MeetingChat;
