import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, X } from 'lucide-react';
import { recordingList } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { useVideoAccess } from '@/lib/video-access';
import { formatFileSize, getEnv } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { AuthenticatedVideo } from '@/components/custom/authenticated-media';
import Chat from '@/pages/messenger/chat';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { chatEvents } from '@/context/socket-events';
import ShareRecordingModal from './modal/share-recording-modal';
import RecordingListingTable, {
  formatRecordedOn,
  getFlatMeetingMembers,
  getOwnerLabel,
  recordingSizeBytes,
  recordingTitle,
  useRecordingDownload,
} from './components/recording-listing-table';
import { buildRecordingChatUsers } from './recording-chat-utils';
import { AccessDenied } from '../pages/components';
import '@/styles/video-redesign.css';
import '../pages/pages.css';
import './recordings-polish.css';

export type RecordingType = 'ALL' | 'USER' | 'SHARED';

const TITLES: Record<RecordingType, string> = {
  ALL: 'All Recordings',
  USER: 'My Recordings',
  SHARED: 'Shared with me',
};
const PAGE_KEYS: Record<RecordingType, string> = {
  ALL: 'recordings/all',
  USER: 'recordings/my',
  SHARED: 'recordings/shared-with-me',
};

const idOf = (value: unknown) => String(value ?? '').trim();

/** One Recordings sub-view (All / My / Shared with me) on real data. */
const RecordingsView = ({ recordingType }: { recordingType: RecordingType }) => {
  const { user } = useUser();
  const { user_info, company_info } = user || {};
  const { can } = useVideoAccess();
  const myIds = useMemo(
    () => [idOf(user_info?.uuid), idOf(user?.uuid)].filter(Boolean),
    [user_info?.uuid, user?.uuid],
  );
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid || '';
  const socketDomain = user?.sip_credentials?.domain || '';
  const { allChats, messageList, socketEventsManager, handleGetMessageByChatId } =
    useSocketEvents();

  const [selectedData, setSelectedData] = useState<any>(null);
  const [activeChatRecord, setActiveChatRecord] = useState<any>(null);
  const [modalState, setModalState] = useState({
    shareRecordingModal: false,
    playRecordingModal: false,
    recordingChatModal: false,
  });

  const { download, downloadingRecordId } = useRecordingDownload();
  const allowed = can('recording.view');
  const {
    data: recordingListData,
    isPending,
    isError,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ['recordingList', recordingType],
    queryFn: () => recordingList({ recordingType }),
    select: (data: any) => data?.data?.data?.result,
    enabled: allowed,
  });

  const recordingChatId = useMemo(
    () => String(activeChatRecord?.meetingId || '').trim(),
    [activeChatRecord?.meetingId],
  );
  const recordingChatUsers = useMemo(
    () => buildRecordingChatUsers(activeChatRecord, user),
    [activeChatRecord, user],
  );

  if (!allowed) return <AccessDenied pageKey={PAGE_KEYS[recordingType]} />;

  /** The meeting as `useVideoAccess().can()` reads it: creator plus flat members. */
  const meetingOf = (record: any) => ({
    ...(record?.meeting || {}),
    createdById: record?.meeting?.createdById ?? record?.createdById,
    members: getFlatMeetingMembers(record),
  });
  const isMember = (record: any, hostOnly: boolean) =>
    (Array.isArray(record?.meeting?.members) ? record.meeting.members : []).some(
      (member: any) =>
        myIds.includes(idOf(member?.userId)) && (!hostOnly || member?.type === 'ADMIN'),
    );

  // Sharing needs both the video role rule and the original rule: only the
  // meeting's host (member type ADMIN) can share its recording. "Shared with
  // me" used to allow Share on every row; it now follows the same rule.
  const canShare = (record: any) =>
    can('recording.share', meetingOf(record)) && isMember(record, true);
  const canOpenChat = (record: any) => isMember(record, false);

  const playbackUrl = selectedData?.fileUrl || '';
  const closePlayer = () => {
    setModalState((prev) => ({ ...prev, playRecordingModal: false }));
    setSelectedData(null);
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
        handleGetMessageByChatId({ chatId, userId: meetingActorUuid });
      }
    }
  };


  const selectedSize = recordingSizeBytes(selectedData);
  const selectedMembers = Array.isArray(selectedData?.meeting?.members)
    ? selectedData.meeting.members.length
    : 0;

  return (
    <>
      <section className="vmx vmx-page" aria-label={TITLES[recordingType]}>
        <div className="vmx-page-inner">
          <RecordingListingTable
            title={TITLES[recordingType]}
            records={recordingListData?.rows}
            isLoading={isPending}
            isError={isError}
            isRetrying={isRefetching}
            onRetry={() => refetch()}
            canPlay={() => can('recording.play')}
            canDownload={() => can('recording.download')}
            canShare={canShare}
            canOpenChat={canOpenChat}
            canViewTranscript={() => can('transcript.view')}
            onShare={(record) => {
              setSelectedData(record);
              setModalState((prev) => ({ ...prev, shareRecordingModal: true }));
            }}
            onPlay={(record) => {
              const mediaUrl = `${getEnv().VITE_API_BASE_URL}/api/media/${company_info?.uuid}/video_recording/${encodeURIComponent(record?.name || '')}`;
              setSelectedData({ ...record, fileUrl: mediaUrl });
              setModalState((prev) => ({ ...prev, playRecordingModal: true }));
            }}
            onChat={handleOpenRecordingChat}
          />
        </div>
      </section>

      {modalState.shareRecordingModal && (
        <ShareRecordingModal
          modalState={modalState.shareRecordingModal}
          setModalState={(value) => {
            setModalState((prev) => ({ ...prev, shareRecordingModal: value }));
            setSelectedData(null);
          }}
          selectedData={selectedData}
        />
      )}

      <Dialog
        open={modalState.playRecordingModal}
        onOpenChange={(value) => {
          if (!value) closePlayer();
        }}
      >
        <DialogContent
          className="mcm-video-dialog mcm-video-dialog--player w-[96vw] max-w-[1040px] overflow-hidden border border-border p-0"
          showCloseButton
        >
          <div className="mcm-rec-player-head flex items-center justify-between border-b border-border px-4 py-3 sm:px-5">
            <h5 className="truncate pr-8 text-sm font-semibold text-foreground sm:text-base">
              {recordingTitle(selectedData)}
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

          {selectedData ? (
            <div className="vmx-rec-player-meta text-muted-foreground">
              <span>
                {selectedSize ? formatFileSize(selectedSize) : 'Size unknown'} • Recorded{' '}
                {formatRecordedOn(selectedData?.createdAt)}
              </span>
              <span>
                Owner: <strong className="text-foreground">{getOwnerLabel(selectedData)}</strong>
                {' • '}
                {selectedMembers} {selectedMembers === 1 ? 'member' : 'members'}
              </span>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-muted"
                  onClick={closePlayer}
                >
                  Close
                </button>
                {can('recording.download') ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
                    onClick={() => download(selectedData)}
                    disabled={downloadingRecordId === String(selectedData?._id || '')}
                  >
                    <Download size={14} aria-hidden="true" />
                    {downloadingRecordId === String(selectedData?._id || '')
                      ? 'Downloading…'
                      : 'Download'}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={modalState.recordingChatModal}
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
                  name:
                    activeChatRecord?.meeting?.name || activeChatRecord?.meetName || 'Meeting Chat',
                  description: `Meeting ID: ${recordingChatId || '--'}`,
                  users: recordingChatUsers,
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
    </>
  );
};

export default RecordingsView;
