import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  Copy,
  CopyPlus,
  Download,
  Eye,
  Film,
  Info,
  LogIn,
  MessageSquare,
  Pencil,
  Settings,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  canDeleteMeeting,
  canEditMeeting,
  canEndMeetingBeforeStart,
  handleAlert,
} from '@/lib/utils';
import { createMeeting, deleteEventAndTask, meetingDelete } from '@/services/api';
import { useVideoAccess } from '@/lib/video-access';
import { useUser } from '@/hooks/use-user';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { getApiErrorMessage } from '../lib/list-feedback';
import { ScheduleMeetingModal, type ScheduleMode } from '../schedule-meeting';
import MeetingMembersModal from '../meeting-members-modal';
import ConfirmDialog from './confirm-dialog';
import DetailsModal, { type DetailsTab } from './details-modal';
import InviteModal from './invite-modal';
import MeetingLobby from './meeting-lobby';
import type { MenuEntry } from './meeting-menu';
import {
  copyMeetingLink,
  exportMeetingCsv,
  isActiveNow,
  isCancelled,
  isHostMember,
  LIST_QUERY_KEY,
  hasAttended,
  membersOf,
  type ListKey,
} from './meeting-utils';

interface Options {
  onChat?: (meeting: any) => void;
  onFeedback?: (meeting: any) => void;
}

/**
 * Every action a meeting card can trigger (⋮ menu, buttons, details footer)
 * and the modals they open. Each list page renders `actions.element` once.
 */
export const useMeetingActions = (list: ListKey, options: Options = {}) => {
  const access = useVideoAccess();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useUser() || ({} as any);
  const { handleTerminateCall, handleMeetLeave } = useSocketEvents();

  const [details, setDetails] = useState<{ meeting: any; tab: DetailsTab } | null>(null);
  const [schedule, setSchedule] = useState<{ meeting?: any; mode: ScheduleMode } | null>(null);
  const [invite, setInvite] = useState<any>(null);
  const [toCancel, setToCancel] = useState<any>(null);
  const [toDelete, setToDelete] = useState<any>(null);
  const [endLeave, setEndLeave] = useState<any>(null);
  const [attendees, setAttendees] = useState<any>(null);
  const [ending, setEnding] = useState(false);
  /* The start / join popup: devices and background first, then a new tab. */
  const [lobby, setLobby] = useState<{ mode: 'start' | 'join'; meeting?: any } | null>(null);

  const refresh = (...extra: string[]) => {
    queryClient.invalidateQueries({ queryKey: [LIST_QUERY_KEY[list]] });
    extra.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
  };

  /* ---------- permissions per meeting ---------- */
  const isChat = (m: any) => String(m?.mode || '').toUpperCase() === 'CHAT';
  const can = {
    join: (m: any) => list !== 'past' && !isCancelled(m) && access.can('meeting.join', m) && isActiveNow(m),
    edit: (m: any) =>
      list !== 'past' &&
      !isChat(m) &&
      !isCancelled(m) &&
      canEditMeeting(m?.startTimeLocal) &&
      access.can('meeting.edit', m),
    cancel: (m: any) =>
      list === 'upcoming' &&
      !isChat(m) &&
      !isCancelled(m) &&
      canEndMeetingBeforeStart(m?.startUtc) &&
      access.can('meeting.cancel', m),
    remove: (m: any) =>
      !isChat(m) &&
      access.can('meeting.delete', m) &&
      (list === 'past' || isCancelled(m) || canDeleteMeeting(m?.startTimeLocal, m?.endTimeLocal)),
    invite: (m: any) =>
      (list === 'upcoming' || list === 'ongoing') && !isChat(m) && !isCancelled(m) && access.can('meeting.invite', m),
    duplicate: (m: any) => !isChat(m) && access.can('meeting.create'),
    settings: (m: any) => access.can('meeting.settings', m),
    exportData: () => access.can('data.export'),
  };

  /* ---------- actions ---------- */
  const join = (m: any) => {
    if (!m?.meetingId) return;
    setDetails(null);
    setLobby({ mode: 'join', meeting: m });
  };
  const startNew = () => setLobby({ mode: 'start' });
  const openDetails = (m: any, tab: DetailsTab = 'overview') => setDetails({ meeting: m, tab });
  const edit = (m: any) => {
    setDetails(null);
    setSchedule({ meeting: m, mode: 'edit' });
  };
  const duplicate = (m: any) => setSchedule({ meeting: m, mode: 'duplicate' });
  const scheduleNew = () => setSchedule({ mode: 'create' });

  const { mutate: cancelMutate, isPending: cancelling } = useMutation({
    mutationFn: (payload: { meetingId: string; status: string }) => createMeeting(payload),
    onSuccess: () => {
      handleAlert({ text: 'Meeting cancelled', type: 'success' });
      setToCancel(null);
      setDetails(null);
      refresh('upcomingList', 'calendarMeetingList');
    },
    onError: (error: any) =>
      handleAlert({
        text: getApiErrorMessage(error, "Couldn't cancel the meeting. Please try again."),
        type: 'error',
      }),
  });

  const { mutate: deleteMutate, isPending: deleting } = useMutation({
    mutationFn: (m: any) => meetingDelete(m?.meetingId),
    onSuccess: async (_res, m: any) => {
      // Best-effort: also remove the linked calendar event (by its event-task id).
      const eventTaskId = m?.eventTaskId || m?.eventTask?._id;
      if (eventTaskId) {
        try {
          await deleteEventAndTask({ eventTaskId });
        } catch {
          /* the meeting itself is already deleted */
        }
      }
      handleAlert({ text: 'Meeting deleted', type: 'success' });
      setToDelete(null);
      setDetails(null);
      refresh('calendarMeetingList');
    },
    onError: (error: any) =>
      handleAlert({
        text: getApiErrorMessage(error, "Couldn't delete the meeting. Please try again."),
        type: 'error',
      }),
  });

  // Socket emits with an ack: wait for it, warn if it never comes, always refetch.
  const runSocketAction = (
    emit: (payload: any, cb: (response: any) => void) => void,
    meetingId: string,
    successText: string,
    failureText: string,
  ) => {
    if (!meetingId || !user?.uuid) return;
    setEnding(true);
    let settled = false;
    const finish = (alert: { text: string; type: any }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      handleAlert(alert);
      setEnding(false);
      setEndLeave(null);
      refresh('pastMeetingList');
    };
    const timer = window.setTimeout(
      () =>
        finish({
          text: "The request was sent but we couldn't confirm it. Refreshing the list.",
          type: 'warning',
        }),
      6000,
    );
    emit({ chatId: meetingId, userID: user.uuid }, (response: any) => {
      const failed = response?.error || response?.success === false || response?.status === 'error';
      finish(
        failed
          ? { text: response?.error?.message || response?.message || failureText, type: 'error' }
          : { text: successText, type: 'success' },
      );
    });
  };

  const selfMember = (m: any) =>
    membersOf(m).find(
      (p: any) =>
        (user?.uuid && (p?.userId === user.uuid || p?.user_uuid === user.uuid)) ||
        (user?.email && p?.email === user.email),
    );
  const hasJoined = (m: any) => String(selfMember(m)?.joinStatus || '').toUpperCase() === 'YES';
  const canEndForAll = (m: any) => access.can('meeting.end', m) || isHostMember(selfMember(m));

  /* ---------- ⋮ menu ---------- */
  const menuFor = (m: any): MenuEntry[] => {
    const view = { key: 'view', label: 'View Details', icon: Eye, onSelect: () => openDetails(m) };
    const copy = { key: 'copy', label: 'Copy Meeting Link', icon: Copy, onSelect: () => copyMeetingLink(m) };
    const joinItem = can.join(m) && { key: 'join', label: 'Join Meeting', icon: LogIn, onSelect: () => join(m) };
    const inviteItem = can.invite(m) && {
      key: 'invite',
      label: 'Invite Participants',
      icon: UserPlus,
      onSelect: () => setInvite(m),
    };
    const del = can.remove(m) && {
      key: 'delete',
      label: 'Delete Meeting',
      icon: Trash2,
      danger: true,
      onSelect: () => setToDelete(m),
    };
    const dup = can.duplicate(m) && {
      key: 'duplicate',
      label: 'Duplicate Meeting',
      icon: CopyPlus,
      onSelect: () => duplicate(m),
    };
    let entries: (MenuEntry | false | undefined)[] = [];
    if (list === 'upcoming') {
      entries = isCancelled(m)
        ? [view, copy, dup, 'separator', del]
        : [
            view,
            joinItem,
            can.edit(m) && { key: 'edit', label: 'Edit Meeting', icon: Pencil, onSelect: () => edit(m) },
            can.edit(m) && {
              key: 'reschedule',
              label: 'Reschedule',
              icon: CalendarClock,
              onSelect: () => edit(m),
            },
            copy,
            inviteItem,
            dup,
            'separator',
            can.cancel(m) && {
              key: 'cancel',
              label: 'Cancel Meeting',
              icon: XCircle,
              danger: true,
              onSelect: () => setToCancel(m),
            },
            del,
          ];
    } else if (list === 'ongoing') {
      entries = [
        view,
        joinItem,
        copy,
        inviteItem,
        can.settings(m) && {
          key: 'settings',
          label: 'Meeting Settings',
          icon: Settings,
          onSelect: () => openDetails(m, 'settings'),
        },
      ];
    } else if (list === 'invited') {
      entries = [view, joinItem, copy];
    } else {
      const feedbackCount = Array.isArray(m?.feedback) ? m.feedback.length : 0;
      entries = [
        { key: 'info', label: 'Info', icon: Info, onSelect: () => openDetails(m) },
        {
          key: 'invited',
          label: 'Invited Members',
          icon: Users,
          onSelect: () => openDetails(m, 'participants'),
        },
        { key: 'attendees', label: 'Attendees', icon: UserCheck, onSelect: () => setAttendees(m) },
        !!options.onChat &&
          !!m?.meetingId && {
            key: 'chat',
            label: 'Chat',
            icon: MessageSquare,
            onSelect: () => options.onChat?.(m),
          },
        m?.recording === true &&
          access.can('recording.view') && {
            key: 'recording',
            label: 'View Recording',
            icon: Film,
            onSelect: () => navigate(`/video/recordings/all?search=${encodeURIComponent(m?.name || '')}`),
          },
        !!options.onFeedback &&
          feedbackCount > 0 && {
            key: 'feedback',
            label: `Feedback (${feedbackCount})`,
            icon: Star,
            onSelect: () => options.onFeedback?.(m),
          },
        copy,
        'separator',
        can.exportData() && {
          key: 'export',
          label: 'Export Meeting Data (CSV)',
          icon: Download,
          onSelect: () => exportMeetingCsv(m),
        },
        del,
      ];
    }
    return entries.filter(Boolean) as MenuEntry[];
  };

  const detailsMeeting = details?.meeting;

  const element = (
    <>
      {lobby && (
        <MeetingLobby
          mode={lobby.mode}
          meeting={lobby.meeting}
          onClose={() => setLobby(null)}
          onOpened={() => refresh('ongoingMeetingList', 'upcomingList')}
        />
      )}
      {details && (
        <DetailsModal
          meeting={detailsMeeting}
          list={list}
          initialTab={details.tab}
          onClose={() => setDetails(null)}
          actions={{
            join: can.join(detailsMeeting) ? () => join(detailsMeeting) : undefined,
            edit: can.edit(detailsMeeting) ? () => edit(detailsMeeting) : undefined,
            cancel: can.cancel(detailsMeeting) ? () => setToCancel(detailsMeeting) : undefined,
          }}
        />
      )}
      {schedule && (
        <ScheduleMeetingModal
          mode={schedule.mode}
          initialData={schedule.meeting}
          onClose={() => setSchedule(null)}
          onSuccess={() => refresh()}
        />
      )}
      {invite && <InviteModal meeting={invite} onClose={() => setInvite(null)} onSent={() => refresh()} />}
      {attendees && (
        <MeetingMembersModal
          modalState
          setModalState={(open: any) => !open && setAttendees(null)}
          members={membersOf(attendees)}
          title="Attendees"
          filterFn={hasAttended}
        />
      )}
      <ConfirmDialog
        open={!!toCancel}
        onOpenChange={(open) => !open && setToCancel(null)}
        title="Cancel Meeting?"
        text="Are you sure you want to cancel this meeting? Participants may receive a cancellation notification."
        cancelLabel="Keep Meeting"
        confirmLabel="Cancel Meeting"
        busy={cancelling}
        onConfirm={() => toCancel?.meetingId && cancelMutate({ meetingId: toCancel.meetingId, status: 'CANCEL' })}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Delete Meeting?"
        text={
          <>
            “{toDelete?.name || 'This meeting'}” will be permanently removed.
            {list === 'past' && toDelete?.recording ? ' Its recording will also be deleted.' : ''} This action
            cannot be undone.
          </>
        }
        confirmLabel="Delete Meeting"
        busy={deleting}
        onConfirm={() => toDelete && deleteMutate(toDelete)}
      />
      {endLeave &&
        (canEndForAll(endLeave) ? (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setEndLeave(null)}
            title="Please confirm"
            text="Are you sure you want to end this meeting?"
            cancelLabel={null}
            showClose
            extraAction={{
              label: 'Leave Meeting',
              variant: 'outline',
              onClick: () =>
                runSocketAction(
                  handleMeetLeave,
                  endLeave.meetingId,
                  'You left the meeting',
                  "Couldn't leave the meeting. Please try again.",
                ),
            }}
            confirmLabel="End for all"
            busy={ending}
            onConfirm={() =>
              runSocketAction(
                handleTerminateCall,
                endLeave.meetingId,
                'Meeting ended for all',
                "Couldn't end the meeting. Please try again.",
              )
            }
          />
        ) : (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setEndLeave(null)}
            title="Please confirm"
            text="Are you sure you want to leave this meeting?"
            confirmLabel="Leave Meeting"
            busy={ending}
            onConfirm={() =>
              runSocketAction(
                handleMeetLeave,
                endLeave.meetingId,
                'You left the meeting',
                "Couldn't leave the meeting. Please try again.",
              )
            }
          />
        ))}
    </>
  );

  return {
    access,
    can,
    join,
    openDetails,
    edit,
    scheduleNew,
    startNew,
    /* Past meetings: shown as buttons on the card, not only in the ⋮ menu. */
    showAttendees: (m: any) => setAttendees(m),
    openChat: options.onChat,
    viewRecording: (m: any) =>
      m?.recording === true && access.can('recording.view')
        ? () => navigate(`/video/recordings/all?search=${encodeURIComponent(m?.name || '')}`)
        : undefined,
    menuFor,
    hasJoined,
    leaveOrEnd: (m: any) => setEndLeave(m),
    element,
  };
};

export type MeetingActions = ReturnType<typeof useMeetingActions>;
