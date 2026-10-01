import { useJitsi } from '@/hooks/use-jitsi';
import { useEffect, useState } from 'react';
import { LiveAvatar } from '../room-ui';

let timeout: any = null;

/** "Someone is waiting" toast for the host, with Admit / Deny. Same timing
    and actions as before; restyled with the room tokens. */
const LobbyAlerts = () => {
  const {
    setLobbyRequestNotification,
    lobbyRequestNotification = {},
    declineRoomAccessFromLobby,
    approveRoomAccessFromLobby,
  } = useJitsi();

  const [showAlert, setShowAlert] = useState(false);

  useEffect(() => {
    if (lobbyRequestNotification && Object.keys(lobbyRequestNotification).length > 0) {
      setShowAlert(true);
      timeout = setTimeout(() => {
        setLobbyRequestNotification({});
        setShowAlert(false);
      }, 4000);
    } else {
      setShowAlert(false);
    }
    return () => clearTimeout(timeout);
  }, [lobbyRequestNotification]);

  const { _displayName = '' } = lobbyRequestNotification || {};

  if (!showAlert) return null;
  return (
    <div className="live-lobby-toast" role="alert">
      <div className="live-lobby-toast-head">
        <LiveAvatar name={_displayName || 'Guest'} />
        <div className="live-row-text">
          <strong className="live-ellipsis">{_displayName || 'Guest'}</strong>
          <span className="live-desc">Wants to join this meeting</span>
        </div>
      </div>
      <div className="live-dialog-actions">
        <button
          type="button"
          className="live-btn"
          onClick={() => declineRoomAccessFromLobby(lobbyRequestNotification)}
        >
          Deny
        </button>
        <button
          type="button"
          className="live-btn live-btn-primary"
          onClick={() => approveRoomAccessFromLobby(lobbyRequestNotification)}
        >
          Admit
        </button>
      </div>
    </div>
  );
};

export default LobbyAlerts;
