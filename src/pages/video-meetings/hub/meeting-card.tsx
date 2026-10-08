import type { ReactNode } from 'react';
import { Clock, Film, LogOut, MessageSquare, Star, UserCheck, Video } from 'lucide-react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { cn } from '@/lib/utils';
import MeetingMenu from './meeting-menu';
import { AvatarStack, StatusChip } from './primitives';
import type { MeetingActions } from './use-meeting-actions';
import {
  attendeesOf,
  avatarPeople,
  dateBadge,
  durationLabel,
  durationMinutes,
  elapsedLabel,
  hostNameOf,
  hubStatus,
  memberGuestLine,
  statusKey,
  timeOf,
  timeRange,
  tzAbbr,
  type ListKey,
} from './meeting-utils';

const NOT_STARTED = 'Meeting has not started yet';

/** A disabled control that still explains itself on hover/focus. */
const Locked = ({ tip, children }: { tip: string; children: ReactNode }) => (
  <CustomTooltip text={tip} side="top">
    <span className="vmx-locked-wrap" tabIndex={0}>
      {children}
    </span>
  </CustomTooltip>
);

export const JoinButton = ({
  meeting,
  actions,
  label = 'Join',
  icon = false,
}: {
  meeting: any;
  actions: MeetingActions;
  label?: string;
  icon?: boolean;
}) => {
  const status = hubStatus(meeting);
  if (status === 'Cancelled')
    return (
      <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" disabled>
        Cancelled
      </button>
    );
  if (!actions.can.join(meeting))
    return (
      <Locked tip={status === 'Ended' ? 'This meeting has ended' : NOT_STARTED}>
        <button type="button" className="vmx-btn vmx-btn-primary vmx-btn-sm" disabled aria-disabled="true">
          {icon && <Video size={13} aria-hidden="true" />}
          {label}
        </button>
      </Locked>
    );
  return (
    <button type="button" className="vmx-btn vmx-btn-primary vmx-btn-sm" onClick={() => actions.join(meeting)}>
      {icon && <Video size={13} aria-hidden="true" />}
      {label}
    </button>
  );
};

const hostLabel = (meeting: any, actions: MeetingActions) =>
  actions.access.owns(meeting) ? `${hostNameOf(meeting)} (you)` : hostNameOf(meeting);

/** List-view card (prototype `.meeting-card`). */
export const MeetingCard = ({
  meeting,
  list,
  actions,
  now,
  onFeedback,
}: {
  meeting: any;
  list: ListKey;
  actions: MeetingActions;
  now?: number;
  onFeedback?: (meeting: any) => void;
}) => {
  const badge = dateBadge(meeting);
  const status = hubStatus(meeting, list);
  const isOngoing = list === 'ongoing';
  const feedbackCount = Array.isArray(meeting?.feedback) ? meeting.feedback.length : 0;
  const tz = tzAbbr(meeting);

  return (
    <article className={cn('vmx-meeting-card', isOngoing && 'is-live')} aria-label={meeting?.name || 'Meeting'}>
      <div className="vmx-date-badge" aria-hidden="true">
        <span className="month">{badge.month}</span>
        <span className="day">{badge.day}</span>
      </div>
      <div className="vmx-meeting-main">
        <div className="vmx-meeting-title-row">
          <h4>{meeting?.name || 'Untitled meeting'}</h4>
          <StatusChip status={status} />
          {isOngoing && (
            <span className="vmx-elapsed" title="Time elapsed">
              {elapsedLabel(meeting, now)}
            </span>
          )}
        </div>
        <div className="vmx-meta-row">
          <span>
            <Clock size={12} aria-hidden="true" />
            {tz && `${tz} `}
            {timeRange(meeting)}
          </span>
          <span>{durationLabel(durationMinutes(meeting))}</span>
          <span>Host: {hostLabel(meeting, actions)}</span>
        </div>
        <div className="vmx-sub-row">
          <span>{memberGuestLine(meeting)}</span>
          <span>{String(meeting?.mode || '').toUpperCase() === 'CHAT' ? 'Chat Meeting' : 'Video Meeting'}</span>
          {list === 'past' && (
            <>
              <span>{attendeesOf(meeting).length} attended</span>
              {meeting?.recording === true && (
                <span>
                  <Film size={12} aria-hidden="true" />
                  Recorded
                </span>
              )}
              {feedbackCount > 0 && onFeedback && (
                <button type="button" className="vmx-sub-link" onClick={() => onFeedback(meeting)}>
                  <Star size={12} aria-hidden="true" />
                  {feedbackCount} feedback
                </button>
              )}
            </>
          )}
          {isOngoing && <AvatarStack names={avatarPeople(meeting)} />}
        </div>
      </div>
      <div className="vmx-meeting-actions">
        {list === 'upcoming' && <JoinButton meeting={meeting} actions={actions} />}
        {list === 'invited' && <JoinButton meeting={meeting} actions={actions} />}
        {list === 'ongoing' && (
          <>
            {actions.hasJoined(meeting) ? (
              <button
                type="button"
                className="vmx-btn vmx-btn-danger-outline vmx-btn-sm"
                onClick={() => actions.leaveOrEnd(meeting)}
              >
                <LogOut size={13} aria-hidden="true" />
                Leave
              </button>
            ) : (
              <JoinButton meeting={meeting} actions={actions} />
            )}
            <button
              type="button"
              className="vmx-btn vmx-btn-outline vmx-btn-sm"
              onClick={() => actions.openDetails(meeting)}
            >
              View
            </button>
          </>
        )}
        {list === 'past' && <PastActions meeting={meeting} actions={actions} />}
        <MeetingMenu entries={actions.menuFor(meeting)} />
      </div>
    </article>
  );
};

/* A past meeting's record on the card itself: who attended, the meeting chat
   and the recording were only reachable through the ⋮ menu, which reads as
   "missing". */
const PastActions = ({ meeting, actions }: { meeting: any; actions: MeetingActions }) => {
  const attended = attendeesOf(meeting).length;
  const playRecording = actions.viewRecording(meeting);
  return (
    <>
      <button
        type="button"
        className="vmx-btn vmx-btn-outline vmx-btn-sm"
        onClick={() => actions.showAttendees(meeting)}
        title="Who joined this meeting"
      >
        <UserCheck size={13} aria-hidden="true" />
        Attendees ({attended})
      </button>
      {actions.openChat && meeting?.meetingId && (
        <button
          type="button"
          className="vmx-btn vmx-btn-outline vmx-btn-sm"
          onClick={() => actions.openChat?.(meeting)}
          title="Messages sent during the meeting"
        >
          <MessageSquare size={13} aria-hidden="true" />
          Chat
        </button>
      )}
      {playRecording && (
        <button
          type="button"
          className="vmx-btn vmx-btn-outline vmx-btn-sm"
          onClick={playRecording}
          title="Open this meeting's recording"
        >
          <Film size={13} aria-hidden="true" />
          Recording
        </button>
      )}
    </>
  );
};

/** Calendar View card (prototype `.cal-card`). */
export const CalendarCard = ({ meeting, actions }: { meeting: any; actions: MeetingActions }) => {
  const status = hubStatus(meeting, 'upcoming');
  return (
    <article className="vmx-cal-card" data-status={statusKey(status)} aria-label={meeting?.name || 'Meeting'}>
      <div className="vmx-cal-card-top">
        <div className="vmx-cal-time">
          <span>{timeOf(meeting?.startTimeLocal)}</span>
          <span>{timeOf(meeting?.endTimeLocal)}</span>
        </div>
        <MeetingMenu entries={actions.menuFor(meeting)} />
      </div>
      <h4 className="vmx-cal-title">{meeting?.name || 'Untitled meeting'}</h4>
      <StatusChip status={status} />
      {meeting?.description && <p className="vmx-cal-desc">{meeting.description}</p>}
      <AvatarStack names={avatarPeople(meeting)} />
      <div className="vmx-cal-actions">
        <JoinButton
          meeting={meeting}
          actions={actions}
          icon
          label={actions.access.owns(meeting) ? 'Start' : 'Join'}
        />
        <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={() => actions.openDetails(meeting)}>
          View Details
        </button>
      </div>
    </article>
  );
};

/** Calendar View compact row (prototype `.cal-row`). */
export const CalendarRow = ({ meeting, actions }: { meeting: any; actions: MeetingActions }) => {
  const status = hubStatus(meeting, 'upcoming');
  return (
    <article className="vmx-cal-row" data-status={statusKey(status)} aria-label={meeting?.name || 'Meeting'}>
      <div className="vmx-cal-row-time">
        <span>{timeOf(meeting?.startTimeLocal)}</span>
        <span>{timeOf(meeting?.endTimeLocal)}</span>
      </div>
      <div className="vmx-cal-row-main">
        <div className="vmx-cal-row-top">
          <h4>{meeting?.name || 'Untitled meeting'}</h4>
          <StatusChip status={status} />
        </div>
        <div className="vmx-cal-row-bottom">
          {meeting?.description && <span className="vmx-cal-row-desc">{meeting.description}</span>}
          <AvatarStack names={avatarPeople(meeting)} />
        </div>
      </div>
      <div className="vmx-cal-row-actions">
        <JoinButton meeting={meeting} actions={actions} label={actions.access.owns(meeting) ? 'Start' : 'Join'} />
        <MeetingMenu entries={actions.menuFor(meeting)} />
      </div>
    </article>
  );
};

/** Ongoing Compact View tile. */
export const CompactLiveCard = ({
  meeting,
  actions,
  now,
}: {
  meeting: any;
  actions: MeetingActions;
  now?: number;
}) => (
  <article className="vmx-cal-card is-live" data-status="Live" aria-label={meeting?.name || 'Meeting'}>
    <div className="vmx-cal-card-top">
      <StatusChip status="Live" />
      <span className="vmx-elapsed" title="Time elapsed">
        {elapsedLabel(meeting, now)}
      </span>
      <MeetingMenu entries={actions.menuFor(meeting)} />
    </div>
    <h4 className="vmx-cal-title">{meeting?.name || 'Untitled meeting'}</h4>
    <p className="vmx-cal-desc">
      {timeRange(meeting)} • Host: {hostNameOf(meeting)}
    </p>
    <AvatarStack names={avatarPeople(meeting)} />
    <div className="vmx-cal-actions">
      {actions.hasJoined(meeting) ? (
        <button
          type="button"
          className="vmx-btn vmx-btn-danger-outline vmx-btn-sm"
          onClick={() => actions.leaveOrEnd(meeting)}
        >
          <LogOut size={13} aria-hidden="true" />
          Leave
        </button>
      ) : (
        <JoinButton meeting={meeting} actions={actions} />
      )}
      <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={() => actions.openDetails(meeting)}>
        View
      </button>
    </div>
  </article>
);

