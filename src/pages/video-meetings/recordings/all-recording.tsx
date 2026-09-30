import { useMemo, useState } from 'react';
import { recordingList } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import ShareRecordingModal from './modal/share-recording-modal';
import { FolderOpen, Info, X } from 'lucide-react';
import { useUser } from '@/hooks/use-user';
import RecordingListingTable from './components/recording-listing-table';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getEnv } from '@/lib/utils';
import Chat from '@/pages/messenger/chat';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { chatEvents } from '@/context/socket-events';
import { buildRecordingChatUsers } from './recording-chat-utils';
import { AuthenticatedVideo } from '@/components/custom/authenticated-media';
import './recordings-polish.css';

const AllRecording = () => {
  const { user } = useUser();
  const { user_info, company_info } = user || {};
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid || '';
  const socketDomain = user?.sip_credentials?.domain || '';
  const { allChats, messageList, socketEventsManager, handleGetMessageByChatId } =
    useSocketEvents();

  const [selectedData, setSelectedData] = useState<any>(null);
  const [activeChatRecord, setActiveChatRecord] = useState<any>(null);
  const [visibleItems, setVisibleItems] = useState<number | null>(null);
  const [modalState, setModalState] = useState({
    shareRecordingModal: false,
    playRecordingModal: false,
    recordingChatModal: false,
  });

  const {
    data: recordingListData,
    isPending: isPendingRecordingList,
    isError: isErrorRecordingList,
    isRefetching: isRefetchingRecordingList,
    refetch: refetchRecordingList,
  } = useQuery({
    queryKey: ['recordingList', 'ALL'],
    queryFn: () => recordingList({ recordingType: 'ALL' }),
    select: (data) => data?.data?.data?.result,
  });

  const playbackUrl = selectedData?.fileUrl || '';

  const playbackTitle =
    selectedData?.meeting?.name ||
    selectedData?.meetName ||
    selectedData?.name ||
    'Meeting recording';
  const recordingChatId = useMemo(
    () => String(activeChatRecord?.meetingId || '').trim(),
    [activeChatRecord?.meetingId],
  );
  const recordingChatName =
    activeChatRecord?.meeting?.name || activeChatRecord?.meetName || 'Meeting Chat';
  const recordingChatDescription = `Meeting ID: ${recordingChatId || '--'}`;
  const recordingChatUsers = useMemo(
    () => buildRecordingChatUsers(activeChatRecord, user),
    [activeChatRecord, user],
  );

  const canShareRecording = (record: any) => {
    const doIHaveAccess = record?.meeting?.members?.some(
      (member: any) => member?.userId === user_info?.uuid && member?.type === 'ADMIN',
    );
    return doIHaveAccess;
  };
  const canOpenChat = (record: any) => {
    const doIHaveAccess = record?.meeting?.members?.some(
      (member: any) => member?.userId === user_info?.uuid,
    );
    return doIHaveAccess;
  };

  const handleOpenRecordingChat = (record: any) => {
    const chatId = String(record?.meetingId || '').trim();
    if (!chatId) return;

    setActiveChatRecord(record);
    setModalState((prev) => ({ ...prev, recordingChatModal: true }));

    const hasChatInList = Array.isArray(allChats)
      ? allChats.some((chatItem: any) => String(chatItem?.chatId || '').trim() === chatId)
      : false;
    const messageListForChat = Array.isArray(messageList)
      ? messageList.find((chatItem: any) => String(chatItem?.chatId || '').trim() === chatId)
      : null;
    const isMessageListEmptyForChat =
      !Array.isArray(messageListForChat?.messages) || messageListForChat.messages.length === 0;

    if (!hasChatInList && isMessageListEmptyForChat) {
      if (socketEventsManager && meetingActorUuid) {
        const chatPayload: any = { uuid: meetingActorUuid };
        if (socketDomain) chatPayload.domain = socketDomain;
        socketEventsManager.emit(chatEvents.GET_CHATS, chatPayload);
      }
      if (typeof handleGetMessageByChatId === 'function' && meetingActorUuid) {
        handleGetMessageByChatId({
          chatId,
          userId: meetingActorUuid,
        });
      }
    }
  };

  const totalItems = visibleItems ?? recordingListData?.totalItems;
  return (
    <>
      <section className="mcm-rec-page flex h-full min-h-0 w-full flex-1 flex-col gap-3 overflow-auto bg-gray-200/15 p-3 sm:p-4">
        <div className="mx-auto max-w-250 w-full flex min-h-0 flex-1 flex-col gap-3">
          <div className="mcm-rec-head flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-2.5">
                <FolderOpen className="mcm-rec-head-icon h-[26px] w-[26px] text-ucass-active sm:h-7 sm:w-7" />
                <h4 className="mcm-rec-title text-[22px] font-semibold leading-[1.08] tracking-[-0.01em] text-foreground">
                  All Recordings
                </h4>
                <Tooltip>
                  <TooltipTrigger
                    className="mcm-rec-infotip"
                    aria-label="About All Recordings"
                  >
                    <Info className="h-[15px] w-[15px] text-muted-foreground sm:h-4 sm:w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="start">
                    Every recording across the company that you have access to — yours, your
                    team's, and anything shared with you.
                  </TooltipContent>
                </Tooltip>
              </div>
              <p className="mcm-rec-sub text-[13px] leading-[1.4] text-muted-foreground">
                Manage recordings, archives, and meeting transcripts.
              </p>
            </div>
            <div className="mcm-rec-count inline-flex h-10 w-fit items-center rounded-xl border border-border bg-muted px-4 text-[13px] text-muted-foreground shadow-sm sm:px-5">
              <span className="mr-1.5 text-[13px] font-semibold text-foreground">{totalItems}</span>
              items found
            </div>
          </div>

          <RecordingListingTable
            records={recordingListData?.rows}
            isLoading={isPendingRecordingList}
            isError={isErrorRecordingList}
            isRetrying={isRefetchingRecordingList}
            onRetry={() => refetchRecordingList()}
            canShare={canShareRecording}
            canOpenChat={canOpenChat}
            onShare={(record) => {
              setModalState((prev) => ({ ...prev, shareRecordingModal: true }));
              setSelectedData(record);
            }}
            onPlay={(record) => {
              const mediaUrl = `${getEnv().VITE_API_BASE_URL}/api/media/${company_info?.uuid}/video_recording/${encodeURIComponent(record?.name || '')}`;
              setSelectedData({ ...record, fileUrl: mediaUrl });
              setModalState((prev) => ({ ...prev, playRecordingModal: true }));
            }}
            onFilteredCountChange={setVisibleItems}
            emptyTitle="No recordings available!"
            emptyDescription="Recorded meetings will appear here once available."
            onChat={handleOpenRecordingChat}
          />
        </div>
      </section>

      {modalState?.shareRecordingModal && (
        <ShareRecordingModal
          modalState={modalState?.shareRecordingModal}
          setModalState={(value) => {
            setModalState((prev) => ({ ...prev, shareRecordingModal: value }));
            setSelectedData(null);
          }}
          selectedData={selectedData}
        />
      )}

      <Dialog
        open={modalState?.playRecordingModal}
        onOpenChange={(value) => {
          setModalState((prev) => ({ ...prev, playRecordingModal: value }));
          if (!value) setSelectedData(null);
        }}
      >
        <DialogContent
          className="mcm-video-dialog mcm-video-dialog--player w-[96vw] max-w-[1040px] overflow-hidden border border-border p-0"
          showCloseButton
        >
          <div className="mcm-rec-player-head flex items-center justify-between border-b border-border px-4 py-3 sm:px-5">
            <h5 className="truncate pr-8 text-sm font-semibold text-foreground sm:text-base">
              {playbackTitle}
            </h5>
          </div>

          <div className="mcm-rec-player-stage flex w-full items-center justify-center bg-black px-3 py-3 sm:px-5 sm:py-5">
            <div className="w-full max-h-[72vh] overflow-hidden rounded-lg bg-black">
              {playbackUrl ? (
                <AuthenticatedVideo
                  controls
                  autoPlay
                  preload="metadata"
                  src={playbackUrl}
                  className="aspect-video h-full max-h-[72vh] w-full bg-black object-contain"
                />
              ) : (
                <div className="flex aspect-video items-center justify-center px-6 text-center text-sm text-white/75">
                  Recording file is not available for playback.
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={modalState?.recordingChatModal}
        onOpenChange={(value) => {
          setModalState((prev) => ({ ...prev, recordingChatModal: value }));
          if (!value) setActiveChatRecord(null);
        }}
      >
        <DialogContent
          className="mcm-video-dialog mcm-video-dialog--chat w-[96vw] max-w-[1100px] h-[88vh] overflow-hidden border border-border p-0"
          showCloseButton={false}
        >
          <button
            type="button"
            className="absolute top-3.5 right-3.5 z-20 cursor-pointer flex items-center justify-center rounded-full w-9 h-9 bg-gray-100 text-gray-900/80 hover:bg-ucass-active hover:text-white transition-colors duration-200"
            onClick={() => {
              setModalState((prev) => ({ ...prev, recordingChatModal: false }));
              setActiveChatRecord(null);
            }}
            aria-label="Close chat modal"
          >
            <X className="w-4 h-4" />
          </button>
          {recordingChatId ? (
            <div className="h-full min-h-0">
              <Chat
                chatId={recordingChatId}
                fromMeetChat={false}
                isAgentChat={false}
                allowFallbackChat={true}
                fallbackChat={{
                  name: recordingChatName,
                  description: recordingChatDescription,
                  users: recordingChatUsers,
                }}
                disableMessageHoverActions={true}
                disableRouteMaxHeight={true}
                hideFooter={true}
                disableCallActions={true}
                // hiddenHeaderActions={[
                //   'notes',
                //   'folders',
                //   'description',
                //   'files',
                //   'pinned',
                //   'edit-team',
                //   'delete-team',
                // ]}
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
    </>
  );
};

export default AllRecording;
