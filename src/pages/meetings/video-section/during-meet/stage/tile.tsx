import ConnectionStateBadge from '@/components/custom/connection-state-badge';
import {
  pipSupported,
  togglePictureInPicture,
  useAutoPictureInPicture,
  usePictureInPictureActive,
} from '@/lib/picture-in-picture';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useJitsi } from '@/hooks/use-jitsi';
import {
  AudioLines,
  EllipsisVertical,
  EyeOff,
  Hand,
  Maximize2,
  PictureInPicture2,
  Mic,
  MicOff,
  Minimize2,
  Pin,
  PinOff,
  ShieldPlus,
  UserX,
  VideoOff,
} from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRoom } from '../room-context';
import { ROOM_MENU } from '../room-ui';
import { hueOf, initialsOf } from '../room-utils';

export type TileVariant = 'main' | 'strip' | 'gallery';

export type TileModel = {
  id: string;
  name: string;
  isLocal: boolean;
  isParticipantHost: boolean;
  stream: MediaStream | null;
  hasVideo: boolean;
  mirrored: boolean;
  /** Screen content: letterbox instead of crop. */
  contain: boolean;
  audioMuted: boolean;
  videoMuted: boolean;
  handRaised: boolean;
  speaking: boolean;
  stats: any;
  cameraCaption: string;
};

/* Looks a participant up in the connection-quality map the way the old tiles
   did: exact id, then the resource part, then any key ending in it. */
export const findConnectionStats = (map: Record<string, any> = {}, id = '') => {
  if (!id) return null;
  if (map?.[id]) return map[id];
  const normalized = id.split('/').pop() || id;
  if (map?.[normalized]) return map[normalized];
  const key = Object.keys(map || {}).find(
    (k) => k === id || k === normalized || k.endsWith(`/${normalized}`) || k.endsWith(normalized),
  );
  return key ? map[key] : null;
};

/* Attaches a MediaStream to a <video> by srcObject, exactly as the old tiles
   did (no track.attach, so Jitsi's own container bookkeeping is untouched). */
const useStreamAttach = (stream: MediaStream | null, enabled: boolean, version = 0) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!enabled || !stream) {
      if (video.srcObject) video.srcObject = null;
      return;
    }
    try {
      if (video.srcObject !== stream) video.srcObject = stream;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => video.pause());
      }
    } catch (err) {
      console.warn('Tile video attach error', err);
    }
  }, [stream, enabled, version]);
  return ref;
};

export const TileMenu = ({
  tile,
  pinned,
  triggerClassName = 'live-solid-btn',
}: {
  tile: TileModel;
  pinned: boolean;
  triggerClassName?: string;
}) => {
  const {
    muteParticipantMic,
    muteParticipantCam,
    assignCoHost,
    kickParticipant,
    toggleSelfView,
    sendHandRaisedEvent,
  } = useJitsi();
  const { canModerate, togglePin, confirm } = useRoom();
  const showModeration = canModerate && !tile.isLocal;
  const showHostActions = showModeration && !tile.isParticipantHost;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={triggerClassName}
        aria-label={`Options for ${tile.name}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
        }}
      >
        <EllipsisVertical className="h-4 w-4" />
      </DropdownMenuTrigger>
      {/* Portalled, but React events still bubble to the tile: stop them so
          choosing an item does not also pin the tile. */}
      <DropdownMenuContent
        align="end"
        className={ROOM_MENU}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
        }}
      >
        {showModeration && !tile.audioMuted ? (
          <DropdownMenuItem onSelect={() => muteParticipantMic(tile.id)}>
            <MicOff /> Mute
          </DropdownMenuItem>
        ) : null}
        {showModeration && !tile.videoMuted ? (
          <DropdownMenuItem onSelect={() => muteParticipantCam(tile.id)}>
            <VideoOff /> Stop video
          </DropdownMenuItem>
        ) : null}
        {tile.isLocal && tile.handRaised ? (
          <DropdownMenuItem onSelect={() => sendHandRaisedEvent()}>
            <Hand /> Lower my hand
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => togglePin(tile.id)}>
          {pinned ? <PinOff /> : <Pin />} {pinned ? 'Unpin' : 'Pin'}
        </DropdownMenuItem>
        {tile.isLocal ? (
          <DropdownMenuItem onSelect={() => toggleSelfView()}>
            <EyeOff /> Hide my tile
          </DropdownMenuItem>
        ) : null}
        {showHostActions ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => assignCoHost(tile.id)}>
              <ShieldPlus /> Make host
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() =>
                confirm({
                  title: 'Remove participant?',
                  text: `${tile.name || 'This participant'} will be removed from the meeting.`,
                  confirmLabel: 'Remove',
                  danger: true,
                  onConfirm: () => kickParticipant(tile.id, 'Removed by host'),
                })
              }
            >
              <UserX /> Remove participant
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const MicState = ({ muted }: { muted: boolean }) =>
  muted ? (
    <MicOff className="live-ic-off h-3.5 w-3.5 shrink-0" aria-label="Muted" />
  ) : (
    <Mic className="live-ic-mic h-3.5 w-3.5 shrink-0" aria-label="Mic on" />
  );

export const LiveTile = ({
  tile,
  variant,
  selected = false,
  videoVersion = 0,
  videoId,
}: {
  tile: TileModel;
  variant: TileVariant;
  selected?: boolean;
  videoVersion?: number;
  videoId?: string;
}) => {
  const { pinnedId, pin } = useRoom();
  const pinned = pinnedId === tile.id;
  const showVideo = tile.hasVideo && Boolean(tile.stream);
  const videoRef = useStreamAttach(tile.stream, showVideo, videoVersion);
  const tileRef = useRef<HTMLDivElement | null>(null);
  const [isTileFullscreen, setIsTileFullscreen] = useState(false);
  const label = `${tile.name || 'Guest'}${tile.isLocal ? ' (You)' : ''}`;

  useEffect(() => {
    const onChange = () => setIsTileFullscreen(document.fullscreenElement === tileRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleTileFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await tileRef.current?.requestFullscreen?.();
    } catch (err) {
      console.warn('Tile fullscreen failed', err);
    }
  };

  const isMain = variant === 'main';
  /* Picture-in-picture of the main stage video: the button below, and the
     browser's automatic PiP when you switch tabs. */
  const pipActive = usePictureInPictureActive(videoRef);
  useAutoPictureInPicture(videoRef, isMain && showVideo);
  const select = () => {
    if (isMain) return;
    pin(tile.id);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isMain) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select();
    }
  };

  const classes = [
    'live-tile',
    isMain ? 'main' : '',
    showVideo ? 'has-video' : '',
    tile.mirrored ? 'mirrored' : '',
    tile.contain ? 'contain' : '',
    tile.speaking ? 'speaking' : '',
    selected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={tileRef}
      className={classes}
      style={{ ['--hue' as any]: hueOf(tile.name) }}
      role={isMain ? 'group' : 'button'}
      tabIndex={isMain ? -1 : 0}
      aria-label={isMain ? label : `${label}. ${pinned ? 'Pinned' : 'Pin to the main view'}`}
      onClick={select}
      onKeyDown={onKeyDown}
      data-participant-id={tile.id}
    >
      <video
        ref={videoRef}
        id={videoId}
        className="live-tile-video"
        autoPlay
        playsInline
        muted
        aria-hidden="true"
      />
      <div className="live-tile-face" aria-hidden={showVideo}>
        <span className="live-tile-avatar">{initialsOf(tile.name)}</span>
        {isMain && tile.cameraCaption ? (
          <span className="live-tile-caption">{tile.cameraCaption}</span>
        ) : null}
      </div>

      {isMain ? (
        <>
          <div className="live-badge">
            {pinned ? (
              <>
                <Pin className="live-ic-pin h-3.5 w-3.5 shrink-0" />
                <span>Pinned</span>
                <span className="live-badge-sep" />
              </>
            ) : tile.speaking ? (
              <>
                <AudioLines className="h-3.5 w-3.5 shrink-0" />
                <span>Speaking</span>
                <span className="live-badge-sep" />
              </>
            ) : null}
            <span className="live-badge-name">{label}</span>
            {tile.handRaised ? (
              <Hand className="live-ic-hand h-3.5 w-3.5 shrink-0" aria-label="Hand raised" />
            ) : null}
          </div>
          <div className="live-tile-tools" onClick={(e) => e.stopPropagation()}>
            {showVideo && pipSupported() ? (
              <button
                type="button"
                className={`live-solid-btn${pipActive ? ' is-on' : ''}`}
                aria-label={pipActive ? 'Close picture-in-picture' : 'Picture-in-picture'}
                aria-pressed={pipActive}
                title={pipActive ? 'Close picture-in-picture' : 'Picture-in-picture'}
                onClick={() => void togglePictureInPicture(videoRef.current)}
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              className="live-solid-btn"
              aria-label={isTileFullscreen ? 'Exit full screen' : 'Full screen'}
              onClick={toggleTileFullscreen}
            >
              {isTileFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
            <TileMenu tile={tile} pinned={pinned} />
          </div>
          <div className="live-audio-pill">
            <MicState muted={tile.audioMuted} />
            <span className="bars" aria-hidden="true">
              <i className="bar" />
              <i className="bar" />
              <i className="bar" />
            </span>
          </div>
          <div className="live-conn">
            <ConnectionStateBadge participantId={tile.id || 'local'} stats={tile.stats} />
          </div>
        </>
      ) : (
        <>
          <div className="live-chip">
            {tile.handRaised ? <Hand className="live-ic-hand h-3 w-3 shrink-0" /> : null}
            <span>{label}</span>
            {tile.videoMuted ? <VideoOff className="live-ic-muted h-3 w-3 shrink-0" /> : null}
            <MicState muted={tile.audioMuted} />
          </div>
          <span className="live-eq" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {variant === 'gallery' ? (
            <div
              className="live-tile-tools live-tile-tools-hover"
              onClick={(e) => e.stopPropagation()}
            >
              <TileMenu tile={tile} pinned={pinned} />
            </div>
          ) : null}
          {variant === 'gallery' ? (
            <div className="live-conn live-conn-sm">
              <ConnectionStateBadge participantId={tile.id || 'local'} stats={tile.stats} />
            </div>
          ) : null}
          {pinned ? <Pin className="live-thumb-pin h-3 w-3" aria-label="Pinned" /> : null}
        </>
      )}
    </div>
  );
};
