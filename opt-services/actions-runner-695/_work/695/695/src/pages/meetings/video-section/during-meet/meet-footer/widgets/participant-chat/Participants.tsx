import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useJitsi } from '@/hooks/use-jitsi';
import { Copy, Hand, Mic, MicOff, Search, UserPlus, Video, VideoOff } from 'lucide-react';
import { useState } from 'react';
import { useLocalTileModel } from '../../../local-track-container';
import { useRemoteTileModel } from '../../../remote-track-container/individual-track';
import { useRoom } from '../../../room-context';
import { LiveAvatar, ROOM_MENU } from '../../../room-ui';
import { TileMenu, type TileModel } from '../../../stage/tile';

const matches = (name: string, query: string) =>
  !query ||
  String(name || '')
    .toLowerCase()
    .includes(query.trim().toLowerCase());

const PersonRow = ({ tile }: { tile: TileModel }) => {
  const { muteLocalAudioTrack, muteLocalVideoTrack, muteParticipantMic, muteParticipantCam } =
    useJitsi();
  const { canModerate, pinnedId } = useRoom();

  /* Your own row toggles your own mic/camera. On someone else's row a
     moderator can mute them (there is no remote unmute); everyone else just
     sees the state. */
  const canToggleMic = tile.isLocal || (canModerate && !tile.audioMuted);
  const canToggleCam = tile.isLocal || (canModerate && !tile.videoMuted);
  const onMic = () => {
    if (tile.isLocal) muteLocalAudioTrack();
    else if (canModerate) muteParticipantMic(tile.id);
  };
  const onCam = () => {
    if (tile.isLocal) muteLocalVideoTrack();
    else if (canModerate) muteParticipantCam(tile.id);
  };
  const micLabel = tile.isLocal
    ? tile.audioMuted
      ? 'Unmute'
      : 'Mute'
    : tile.audioMuted
      ? `${tile.name} is muted`
      : `Mute ${tile.name}`;
  const camLabel = tile.isLocal
    ? tile.videoMuted
      ? 'Start video'
      : 'Stop video'
    : tile.videoMuted
      ? `${tile.name}'s camera is off`
      : `Stop ${tile.name}'s video`;

  return (
    <li className="live-person">
      <LiveAvatar name={tile.name} />
      <div className="live-person-name">
        <span className="live-ellipsis">
          {tile.name}
          {tile.isLocal ? ' (You)' : ''}
        </span>
        {tile.isParticipantHost ? <span className="live-host-badge">Host</span> : null}
      </div>
      <div className="live-person-state">
        {tile.handRaised ? (
          <Hand className="live-hand-flag h-4 w-4" aria-label="Hand raised" />
        ) : null}
        <button
          type="button"
          className="live-icon-btn live-toggle-btn"
          aria-label={micLabel}
          title={micLabel}
          disabled={!canToggleMic}
          onClick={onMic}
        >
          {tile.audioMuted ? (
            <MicOff className="live-ic-off h-4 w-4" />
          ) : (
            <Mic className="live-ic-mic h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          className="live-icon-btn live-toggle-btn"
          aria-label={camLabel}
          title={camLabel}
          disabled={!canToggleCam}
          onClick={onCam}
        >
          {tile.videoMuted ? (
            <VideoOff className="h-4 w-4" />
          ) : (
            <Video className="live-ic-cam h-4 w-4" />
          )}
        </button>
        <TileMenu tile={tile} pinned={pinnedId === tile.id} triggerClassName="live-icon-btn" />
      </div>
    </li>
  );
};

const RemoteRow = ({ id, query }: { id: string; query: string }) => {
  const tile = useRemoteTileModel(id);
  if (!matches(tile.name, query)) return null;
  return <PersonRow tile={tile} />;
};

const SelfRow = ({ query }: { query: string }) => {
  const tile = useLocalTileModel();
  if (!matches(tile.name, query)) return null;
  return <PersonRow tile={tile} />;
};

/** Participants tab (prototype 2.4): search, people, lobby, moderator footer. */
const Participants = () => {
  const {
    participantsIds,
    muteEveryone,
    roomAccessRequests,
    approveRoomAccessFromLobby,
    declineRoomAccessFromLobby,
  } = useJitsi();
  const { canModerate, canInvite, setInvite, copy, meetingLink } = useRoom();
  const [query, setQuery] = useState('');
  const remoteIds = Array.from(participantsIds || []);
  const lobby = canModerate ? roomAccessRequests || [] : [];

  return (
    <div className="live-people">
      <label className="live-side-search">
        <Search className="h-4 w-4 shrink-0" />
        <input
          type="text"
          className="live-plain-input"
          placeholder="Search participants…"
          aria-label="Search participants"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      <div className="live-people-body">
        {lobby.length ? (
          <section className="live-lobby" aria-label="Waiting in the lobby">
            <h3 className="live-dlg-h">Waiting to join ({lobby.length})</h3>
            <ul>
              {lobby.map((item: any, index: number) => (
                <li key={item?._id || item?.id || index} className="live-person">
                  <LiveAvatar name={item?._displayName || 'Guest'} />
                  <div className="live-person-name">
                    <span className="live-ellipsis">{item?._displayName || 'Guest'}</span>
                  </div>
                  <div className="live-person-state">
                    <button
                      type="button"
                      className="live-mini-btn"
                      onClick={() => declineRoomAccessFromLobby(item)}
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      className="live-mini-btn live-mini-primary"
                      onClick={() => approveRoomAccessFromLobby(item)}
                    >
                      Admit
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <h3 className="live-dlg-h">In the meeting ({remoteIds.length + 1})</h3>
        <ul className="live-people-list">
          <SelfRow query={query} />
          {remoteIds.map((id) => (
            <RemoteRow key={id} id={id} query={query} />
          ))}
        </ul>
      </div>

      {(canModerate && remoteIds.length > 0) || canInvite ? (
        <div className="live-people-foot">
          {canModerate && remoteIds.length > 0 ? (
            <button type="button" className="live-btn" onClick={() => muteEveryone()}>
              <MicOff className="h-4 w-4" />
              Mute everyone
            </button>
          ) : null}
          {canInvite ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="live-btn live-btn-primary">
                <UserPlus className="h-4 w-4" />
                Invite People
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" className={ROOM_MENU}>
                <DropdownMenuItem onSelect={() => setInvite('members')}>
                  <UserPlus /> Invite members
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setInvite('others')}>
                  <UserPlus /> Invite others
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => copy(meetingLink, 'Meeting link copied')}>
                  <Copy /> Copy meeting link
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default Participants;
