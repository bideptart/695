import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { useVideoAccess } from '@/lib/video-access';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRecordingControl, type RecordingControl } from './meet-footer/use-recording';
import { copyToClipboard, meetingLinkFor } from './room-utils';

/*
 * UI state of the in-meeting room (layout, pin, side panel, dialogs) plus the
 * values several room components derive the same way (who may moderate, the
 * meeting link, feature flags). Media and signalling stay in the Jitsi
 * context; nothing here talks to Jitsi except through its actions.
 */

export type RoomLayout = 'speaker' | 'gallery' | 'focus';
export type RoomPanel = 'chat' | 'participants' | 'captions' | 'more' | null;
export type RoomDialog = 'info' | 'end' | 'effects' | null;
export type InviteMode = '' | 'members' | 'others';

export type ConfirmOptions = {
  title: string;
  text?: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
};

type FeatureAccess = {
  SCREEN_SHARING: boolean;
  CHAT: boolean;
  RECORDING: boolean;
  TEAM_INVITE: boolean;
  TRANSCRIPTION: boolean;
  RAISE_HAND: boolean;
  WHITEBOARD: boolean;
};

type RoomContextValue = {
  meetState: any;
  apiMeetingData: any;
  viewType: string;
  setViewType: (value: any) => void;

  layout: RoomLayout;
  setLayout: (layout: RoomLayout) => void;
  pinnedId: string;
  setPinnedId: (id: string) => void;
  togglePin: (id: string) => void;
  /** Pin (never unpin) and leave gallery for speaker view. */
  pin: (id: string) => void;

  panel: RoomPanel;
  setPanel: (panel: RoomPanel) => void;
  togglePanel: (panel: Exclude<RoomPanel, null>) => void;

  dialog: RoomDialog;
  setDialog: (dialog: RoomDialog) => void;
  confirmState: ConfirmOptions | null;
  confirm: (options: ConfirmOptions) => void;
  closeConfirm: () => void;

  invite: InviteMode;
  setInvite: (mode: InviteMode) => void;

  meetingId: string;
  meetingName: string;
  meetingLink: string;
  hostName: string;
  startUtc: string;
  endUtc: string;
  access: FeatureAccess;

  canModerate: boolean;
  canEndForAll: boolean;
  canRecord: boolean;
  canInvite: boolean;
  canMeetingSettings: boolean;

  selfName: string;
  recording: RecordingControl;
  unreadCount: number;

  copy: (text: string, successText: string) => void;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  /* Bumped after something replaces the local camera stream (a background
     effect), so the self tile re-reads `localVideoTrack.stream`. */
  localVideoVersion: number;
  bumpLocalVideo: () => void;
};

const RoomContext = createContext<RoomContextValue | null>(null);

export const useRoom = () => {
  const value = useContext(RoomContext);
  if (!value) throw new Error('useRoom must be used inside <RoomProvider>');
  return value;
};

export const RoomProvider = ({
  children,
  meetState,
  apiMeetingData,
  meetingData,
  viewType,
  setViewType,
}: {
  children: ReactNode;
  meetState: any;
  apiMeetingData: any;
  meetingData: any;
  viewType: string;
  setViewType: (value: any) => void;
}) => {
  const { isHost, participantsListing, roomCode, userName } = useJitsi();
  const { allChats, handleUnread } = useSocketEvents();
  const { user } = useUser();
  const videoAccess = useVideoAccess();
  const recording = useRecordingControl();

  const [layout, setLayout] = useState<RoomLayout>('speaker');
  const [pinnedId, setPinnedId] = useState('');
  const [panel, setPanel] = useState<RoomPanel>(null);
  const [dialog, setDialog] = useState<RoomDialog>(null);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const [invite, setInvite] = useState<InviteMode>('');
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [localVideoVersion, setLocalVideoVersion] = useState(0);

  const details = meetingData || apiMeetingData || {};
  const features = apiMeetingData?.videoFeatures || details?.videoFeatures || {};
  const featureAccess = features?.access || {};
  const access: FeatureAccess = {
    SCREEN_SHARING: Boolean(featureAccess?.SCREEN_SHARING),
    CHAT: Boolean(featureAccess?.CHAT),
    RECORDING: Boolean(featureAccess?.RECORDING),
    TEAM_INVITE: Boolean(featureAccess?.TEAM_INVITE),
    TRANSCRIPTION: Boolean(featureAccess?.TRANSCRIPTION),
    RAISE_HAND: Boolean(featureAccess?.RAISE_HAND),
    WHITEBOARD: Boolean(features?.IS_SHOW),
  };

  const meetingId = String(meetState?.meetUniqueKey || roomCode || '');
  const meetingName =
    details?.name || details?.meetName || details?.subject || meetState?.meetName || 'Meeting';
  const meetingLink = meetingLinkFor(meetingId);

  const hostParticipant = participantsListing?.find(
    (p: any) => p?.getProperty?.('isHost') === 'true',
  );
  const hostName = isHost
    ? userName || meetState?.hostName || ''
    : hostParticipant?._displayName || meetState?.hostName || '';

  const startUtc = details?.startUtc || apiMeetingData?.startUtc || '';
  const endUtc =
    details?.endUtc ||
    (details?.startUtc && details?.duration
      ? new Date(new Date(details.startUtc).getTime() + details.duration * 60000).toISOString()
      : '');

  const host = Boolean(isHost);
  const canModerate = videoAccess.canModerate(host);
  const canEndForAll = videoAccess.canEndForAll(host);
  const canRecord = videoAccess.canRecord(host) && access.RECORDING;
  /* As before: the host, with the plan's TEAM_INVITE; now also the role's
     meeting.invite permission. */
  const canInvite = host && access.TEAM_INVITE && videoAccess.can('meeting.invite');
  const canMeetingSettings = videoAccess.can('room.settings');

  const selfName =
    userName ||
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim() ||
    user?.guest_info?.name ||
    'You';

  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid;
  const currentChat = allChats?.find((chat: any) => chat?.chatId === roomCode);
  const myChatData = currentChat?.users?.find(
    (chatUser: any) => chatUser?.uuid === meetingActorUuid,
  );
  const unreadCount = Number(myChatData?.unreadMsg || 0);

  /* Same read receipt as the old footer: opening the chat clears the count. */
  useEffect(() => {
    if (panel === 'chat' && unreadCount > 0 && currentChat?.chatId) {
      handleUnread({ chatId: currentChat.chatId, type: 'read' }, true);
    }
  }, [panel, unreadCount, currentChat?.chatId]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const togglePin = useCallback((id: string) => {
    setPinnedId((current) => (current === id ? '' : id));
    setLayout((current) => (current === 'gallery' ? 'speaker' : current));
  }, []);

  const pin = useCallback((id: string) => {
    setPinnedId(id);
    setLayout((current) => (current === 'gallery' ? 'speaker' : current));
  }, []);

  const togglePanel = useCallback((next: Exclude<RoomPanel, null>) => {
    setPanel((current) => (current === next ? null : next));
  }, []);

  const copy = useCallback((text: string, successText: string) => {
    void copyToClipboard(text).then((ok) => {
      handleAlert({ text: ok ? successText : 'Failed to copy', type: ok ? 'success' : 'error' });
    });
  }, []);

  /* The whole document goes fullscreen, not the room element: menus and
     dialogs are portalled to <body> and would vanish under an element-level
     fullscreen. */
  const toggleFullscreen = useCallback(() => {
    const run = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (err) {
        console.warn('Fullscreen toggle failed', err);
      }
    };
    void run();
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => setConfirmState(options), []);
  const closeConfirm = useCallback(() => setConfirmState(null), []);
  const bumpLocalVideo = useCallback(() => setLocalVideoVersion((v) => v + 1), []);

  /* Not memoised: the recording control and Jitsi state change every second
     while a meeting runs, so a memo would recompute on every render anyway. */
  const value: RoomContextValue = {
    meetState,
    apiMeetingData,
    viewType,
    setViewType,
    layout,
    setLayout,
    pinnedId,
    setPinnedId,
    togglePin,
    pin,
    panel,
    setPanel,
    togglePanel,
    dialog,
    setDialog,
    confirmState,
    confirm,
    closeConfirm,
    invite,
    setInvite,
    meetingId,
    meetingName,
    meetingLink,
    hostName,
    startUtc,
    endUtc,
    access,
    canModerate,
    canEndForAll,
    canRecord,
    canInvite,
    canMeetingSettings,
    selfName,
    recording,
    unreadCount,
    copy,
    isFullscreen,
    toggleFullscreen,
    localVideoVersion,
    bumpLocalVideo,
  };

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
};
