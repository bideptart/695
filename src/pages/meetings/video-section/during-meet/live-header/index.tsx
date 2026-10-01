import ThemeToggle from '@/components/custom/theme-toggle';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useJitsi } from '@/hooks/use-jitsi';
import { useOrganization } from '@/hooks/use-organisation';
import { getEnv, handleAlert } from '@/lib/utils';
import {
  Captions,
  Check,
  ChevronDown,
  EllipsisVertical,
  Fullscreen,
  Grid3x3,
  Hash,
  Info,
  LayoutGrid,
  Link2,
  Lock,
  RectangleHorizontal,
  SquareUser,
  UserLock,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import MeetingTimer from '../timer';
import { useRoom, type RoomLayout } from '../room-context';
import { ROOM_MENU } from '../room-ui';
import { firstNameOf, formatClock, hueOf, initialsOf } from '../room-utils';

const LAYOUTS: Array<{ value: RoomLayout; label: string; Icon: typeof SquareUser }> = [
  { value: 'speaker', label: 'Speaker View', Icon: SquareUser },
  { value: 'gallery', label: 'Gallery View', Icon: Grid3x3 },
  { value: 'focus', label: 'Focus View', Icon: RectangleHorizontal },
];

const LiveHeader = () => {
  const {
    participantsListing,
    isActiveRecording,
    isHost,
    isRoomLocked,
    isScreenShareRestricted,
    isUserSubtitlesOn,
    subtitleLanguage,
  } = useJitsi();
  const {
    meetingName,
    meetingId,
    meetingLink,
    startUtc,
    endUtc,
    layout,
    setLayout,
    setDialog,
    copy,
    canInvite,
    toggleFullscreen,
    isFullscreen,
    selfName,
    recording,
  } = useRoom();
  const { mainSiteInfo } = useOrganization();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  /* Kept from the old header: a participant is told outright that they are
     being recorded. Fires once per transition, not for the host who pressed
     the button. */
  const wasRecording = useRef(isActiveRecording);
  useEffect(() => {
    if (isActiveRecording && !wasRecording.current && !isHost) {
      handleAlert({ type: 'info', text: 'This meeting is now being recorded.' });
    }
    wasRecording.current = isActiveRecording;
  }, [isActiveRecording, isHost]);

  const brand = (mainSiteInfo || {}) as {
    site_name?: string;
    company_name?: string;
    source_name?: string;
    small_logo?: string;
  };
  const brandName = brand.site_name || brand.company_name || brand.source_name || 'Meetings';
  const participantCount = (participantsListing?.length || 0) + 1;
  const remainingTone =
    secondsLeft == null || secondsLeft > 300 ? '' : secondsLeft > 60 ? ' warn' : ' danger';

  return (
    <header className="live-header">
      <div className="live-brand">
        <span className="live-brand-mark" aria-hidden="true">
          {brand.small_logo ? (
            <img src={`${getEnv().VITE_API_BASE_URL}/${brand.small_logo}`} alt="" />
          ) : (
            brandName.charAt(0).toUpperCase()
          )}
        </span>
        <span className="live-brand-name live-sm-up">{brandName}</span>
      </div>
      <span className="live-divider live-md-up" aria-hidden="true" />

      <div className="live-title-block">
        <DropdownMenu>
          <DropdownMenuTrigger className="live-title-btn" aria-label="Meeting menu">
            <span className="live-title-text" id="liveMeetingTitle">
              {meetingName}
            </span>
            <ChevronDown className="chevron h-3.5 w-3.5 shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={ROOM_MENU}>
            <DropdownMenuItem onSelect={() => setDialog('info')}>
              <Info /> Meeting details
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(meetingId, 'Meeting ID copied')}>
              <Hash /> Copy meeting ID
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="live-subtitle">
          <span className="live-status">
            <span className="live-status-dot" />
            Live
          </span>
          <span className="live-sep" aria-hidden="true">
            |
          </span>
          <span>
            {participantCount} participant{participantCount === 1 ? '' : 's'}
          </span>
          <span className="live-sep" aria-hidden="true">
            |
          </span>
          <MeetingTimer startTime={startUtc} className="live-tabular" />
        </div>
      </div>

      <div className="live-header-actions">
        {isActiveRecording ? (
          <span className="live-rec" role="status" aria-label="Recording">
            <span className="live-rec-dot" />
            REC
            <span className="live-tabular">{formatClock(recording.recordingElapsedSeconds)}</span>
          </span>
        ) : null}
        {isUserSubtitlesOn ? (
          <span className="live-flag live-lg-up-flex" title="Live captions">
            <Captions className="h-3.5 w-3.5" />
            <span className="live-xl-up">
              Captions · {String(subtitleLanguage || 'en').toUpperCase()}
            </span>
          </span>
        ) : null}
        {isScreenShareRestricted ? (
          <span className="live-flag live-sm-up-flex" title="Only the host can share">
            <UserLock className="h-3.5 w-3.5" />
            <span className="live-xl-up">Host-only sharing</span>
          </span>
        ) : null}
        {isRoomLocked ? (
          <span className="live-flag live-flag-warn" title="Meeting locked">
            <Lock className="h-3.5 w-3.5" />
            <span className="live-lg-up">Locked</span>
          </span>
        ) : null}
        {endUtc ? (
          <span className={`live-flag live-remaining${remainingTone}`} title="Time left">
            <MeetingTimer
              endUtc={endUtc}
              variant="remaining"
              className="live-tabular"
              onSecondsLeft={setSecondsLeft}
            />
            <span className="live-lg-up">left</span>
          </span>
        ) : null}

        {canInvite ? (
          <button
            type="button"
            className="live-pill live-sm-up-flex"
            aria-label="Share link"
            onClick={() => copy(meetingLink, 'Meeting link copied')}
          >
            <Link2 className="h-4 w-4" />
            <span className="live-lg-up">Share Link</span>
          </button>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger className="live-pill" aria-label="Layout">
            <LayoutGrid className="h-4 w-4" />
            <span className="live-lg-up">Layout</span>
            <ChevronDown className="chevron h-3.5 w-3.5 live-sm-up" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={ROOM_MENU}>
            {LAYOUTS.map(({ value, label, Icon }) => (
              <DropdownMenuItem
                key={value}
                onSelect={() => setLayout(value)}
                aria-checked={layout === value}
                role="menuitemradio"
              >
                <Icon /> {label}
                <Check className={`ml-auto live-check${layout === value ? ' on' : ''}`} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger className="live-pill live-pill-icon" aria-label="More options">
            <EllipsisVertical className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={ROOM_MENU}>
            {canInvite ? (
              <DropdownMenuItem
                className="live-xs-only"
                onSelect={() => copy(meetingLink, 'Meeting link copied')}
              >
                <Link2 /> Copy invite link
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={toggleFullscreen}>
              <Fullscreen /> {isFullscreen ? 'Exit full screen' : 'Full screen'}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(meetingId, 'Meeting ID copied')}>
              <Hash /> Copy meeting ID
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog('info')}>
              <Info /> Meeting details
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <span className="live-theme-wrap">
          <ThemeToggle />
        </span>

        <span className="live-me live-md-up-flex" title={selfName}>
          <span className="live-avatar-sm" style={{ ['--hue' as any]: hueOf(selfName) }}>
            {initialsOf(selfName)}
          </span>
          <span className="live-xl-up live-me-name">{firstNameOf(selfName)}</span>
        </span>
      </div>
    </header>
  );
};

export default LiveHeader;
