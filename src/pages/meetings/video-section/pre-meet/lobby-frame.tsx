import '@/styles/video-redesign.css';
import '../room.css';
import { Video } from 'lucide-react';
import type { ReactNode } from 'react';

/** The narrow lobby card used by the waiting and lobby screens, in the same
    room tokens as the pre-join screen and the call. */
const LobbyFrame = ({
  status,
  meetingName,
  hostName,
  meetingCode,
  children,
}: {
  status: string;
  meetingName?: string;
  hostName?: string;
  meetingCode?: string;
  children: ReactNode;
}) => (
  <div className="vmx-room vmx-lobby-page">
    <div className="lobby-card lobby-card-narrow" role="region" aria-labelledby="lobbyFrameTitle">
      <div className="lobby-head">
        <div className="lobby-brand-col">
          <span className="lobby-header-icon" aria-hidden="true">
            <Video className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="lobby-sub">{status}</p>
            <h1 className="lobby-title live-ellipsis" id="lobbyFrameTitle">
              {meetingName || 'Meeting'}
            </h1>
            {hostName ? <p className="lobby-sub live-ellipsis">Hosted by {hostName}</p> : null}
          </div>
        </div>
        {meetingCode ? (
          <span className="lobby-id-badge" title={meetingCode}>
            ID <strong>{meetingCode}</strong>
          </span>
        ) : null}
      </div>
      {children}
    </div>
  </div>
);

export default LobbyFrame;
