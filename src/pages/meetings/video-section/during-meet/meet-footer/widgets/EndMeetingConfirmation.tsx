import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { removeEnvPrefix } from '@/lib/utils';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LiveDialog } from '../../room-ui';

/*
 * End / Leave confirmation (spec 3.4). Title is always "Please confirm".
 * Someone who may end the meeting for everyone gets "Leave Meeting" and
 * "End for all"; everyone else gets "Cancel" and "Leave Meeting".
 *
 * The leave/end side effects are the old dialog's: the nats leave/terminate
 * socket events, the presence update back to "not on a call", then the Jitsi
 * context's endMeetingForSelf / endMeetingForAll.
 */
const EndMeetingConfirmation = ({
  open = true,
  handleClose = () => null,
  canEndForAll = false,
}: {
  open?: boolean;
  handleClose: () => void;
  canEndForAll?: boolean;
}) => {
  const { endMeetingForSelf, endMeetingForAll, roomCode } = useJitsi();
  const { user } = useUser();
  const navigate = useNavigate();
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid;
  const { socketEventsManager, handleTerminateCall, handleMeetDecline } = useSocketEvents();
  const [pending, setPending] = useState<'' | 'leave' | 'end'>('');

  const handleSocketEvent = () => {
    socketEventsManager?.emit(
      'user-presence-update',
      {
        doc: {
          userId: user?.user_info?.extension,
          domain: user?.sip_credentials?.domain,
          uuid: user?.uuid,
          status: 'online',
          onCall: false,
          timeObj: {
            holiday_start_date: null,
            holiday_end_date: null,
          },
        },
      },
      (response: any) => {
        console.log('User-presence-update:', response);
      },
    );
  };

  const handleLeaveMeeting = async () => {
    if (pending) return;
    setPending('leave');
    // Emit nats-meet-leave — same as connect-web handleLeaveMeeting
    handleMeetDecline({
      chatId: roomCode || removeEnvPrefix(roomCode) || '',
      userID: meetingActorUuid,
    });
    if (user?.uuid) handleSocketEvent();
    try {
      // Await so all tracks are disposed before navigating away
      await endMeetingForSelf(false);
    } finally {
      setPending('');
      handleClose();
    }
  };

  const handleEndMeeting = async () => {
    if (pending) return;
    setPending('end');
    // Emit nats-meet-terminate — same as connect-web handleLeaveMeeting
    handleTerminateCall({
      chatId: roomCode,
      userID: meetingActorUuid,
    });
    if (user?.uuid) handleSocketEvent();
    try {
      // endMeetingForAll kicks all participants and disposes all local tracks
      await endMeetingForAll();
    } finally {
      setPending('');
      handleClose();
      /* endMeetingForAll never navigated, which left the host on an empty
         page. Send them back to their meetings. */
      if (user?.uuid) navigate('/video');
    }
  };

  return (
    <LiveDialog
      open={open}
      onClose={handleClose}
      title="Please confirm"
      size="sm"
      role="alertdialog"
      dismissible={!pending}
    >
      <p className="live-dialog-text">
        {canEndForAll
          ? 'Are you sure you want to end this meeting?'
          : 'Are you sure you want to leave this meeting?'}
      </p>
      <div className="live-dialog-actions">
        {canEndForAll ? (
          <>
            <button
              type="button"
              className="live-btn"
              disabled={Boolean(pending)}
              onClick={handleLeaveMeeting}
            >
              {pending === 'leave' ? 'Leaving…' : 'Leave Meeting'}
            </button>
            <button
              type="button"
              className="live-btn live-btn-danger"
              disabled={Boolean(pending)}
              onClick={handleEndMeeting}
            >
              {pending === 'end' ? 'Ending…' : 'End for all'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="live-btn"
              disabled={Boolean(pending)}
              onClick={handleClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="live-btn live-btn-danger"
              disabled={Boolean(pending)}
              onClick={handleLeaveMeeting}
            >
              {pending === 'leave' ? 'Leaving…' : 'Leave Meeting'}
            </button>
          </>
        )}
      </div>
    </LiveDialog>
  );
};

export default EndMeetingConfirmation;
