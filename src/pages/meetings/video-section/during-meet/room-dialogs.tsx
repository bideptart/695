import { useState } from 'react';
import InviteParticipants from './meet-footer/widgets/InviteParticipants';
import EndMeetingConfirmation from './meet-footer/widgets/EndMeetingConfirmation';
import MeetingInfo from './meet-footer/widgets/MeetingInfo';
import VirtualBackgroundModal from './meet-footer/widgets/VirtualBackgroundModal';
import { useRoom } from './room-context';
import { LiveDialog } from './room-ui';

/** Generic confirm (prototype dlgConfirm). */
const ConfirmDialog = () => {
  const { confirmState, closeConfirm } = useRoom();
  const [busy, setBusy] = useState(false);
  if (!confirmState) return null;

  const run = async () => {
    setBusy(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setBusy(false);
      closeConfirm();
    }
  };

  return (
    <LiveDialog
      open
      onClose={closeConfirm}
      title={confirmState.title}
      size="sm"
      role="alertdialog"
      dismissible={!busy}
    >
      {confirmState.text ? <p className="live-dialog-text">{confirmState.text}</p> : null}
      <div className="live-dialog-actions">
        <button type="button" className="live-btn" disabled={busy} onClick={closeConfirm}>
          Cancel
        </button>
        <button
          type="button"
          className={`live-btn ${confirmState.danger ? 'live-btn-danger' : 'live-btn-primary'}`}
          disabled={busy}
          onClick={run}
          autoFocus
        >
          {confirmState.confirmLabel || 'Confirm'}
        </button>
      </div>
    </LiveDialog>
  );
};

/** Every in-room dialog, driven by the room context. */
const RoomDialogs = () => {
  const {
    dialog,
    setDialog,
    canEndForAll,
    invite,
    setInvite,
    meetState,
    canInvite,
    bumpLocalVideo,
  } = useRoom();
  const close = () => setDialog(null);

  return (
    <>
      <MeetingInfo open={dialog === 'info'} onClose={close} />
      {dialog === 'end' ? (
        <EndMeetingConfirmation open handleClose={close} canEndForAll={canEndForAll} />
      ) : null}
      {dialog === 'effects' ? (
        <VirtualBackgroundModal handleClose={close} onApplied={bumpLocalVideo} />
      ) : null}
      <ConfirmDialog />
      {canInvite && invite ? (
        <InviteParticipants
          key={invite}
          meetState={meetState}
          directModalType={invite}
          onClose={() => setInvite('')}
        />
      ) : null}
    </>
  );
};

export default RoomDialogs;
