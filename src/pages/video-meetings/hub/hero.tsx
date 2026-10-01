import { useState } from 'react';
import moment from 'moment';
import { useMutation } from '@tanstack/react-query';
import { CalendarPlus, MapPin, Plus, Users, Video } from 'lucide-react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { createMeeting } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { getApiErrorMessage } from '../lib/list-feedback';
import JoinMeetingModal from '../upcoming-meetings/join-meeting-modal';
import { AvatarStack } from './primitives';
import { avatarPeople, membersOf, openMeeting } from './meeting-utils';
import type { MeetingActions } from './use-meeting-actions';

const LockedButton = ({ tip, children }: { tip: string; children: React.ReactNode }) => (
  <CustomTooltip text={tip} side="bottom">
    <button type="button" className="vmx-btn vmx-btn-outline vmx-locked" aria-disabled="true" onClick={(e) => e.preventDefault()}>
      {children}
    </button>
  </CustomTooltip>
);

/** Prototype `.vm-hero` on the Upcoming view. Meta is computed from the live (ongoing) meetings. */
const Hero = ({ ongoing, actions }: { ongoing: any[]; actions: MeetingActions }) => {
  const [joinOpen, setJoinOpen] = useState(false);
  const { access } = actions;
  const canCreate = access.can('meeting.create');

  const { mutate: startInstant, isPending } = useMutation({
    mutationFn: createMeeting,
    onSuccess: (data: any) => {
      const meetingId = data?.data?.data?.result?.meetingId;
      if (!meetingId) {
        handleAlert({ text: "Couldn't start the meeting. Please try again.", type: 'error' });
        return;
      }
      openMeeting(meetingId);
    },
    onError: (error: any) =>
      handleAlert({
        text: getApiErrorMessage(error, "Couldn't start the meeting. Please try again."),
        type: 'error',
      }),
  });

  const start = () => {
    if (isPending) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    startInstant({
      name: '',
      startTime: moment().format('YYYY-MM-DD HH:mm:ss'),
      allowHost: 'Y',
      timezone: tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz,
      meetingType: 'INSTANT',
      mode: 'VIDEO',
      duration: 0,
    });
  };

  const liveNames = Array.from(new Set(ongoing.flatMap((m) => avatarPeople(m))));
  const participants = ongoing.reduce((n, m) => n + membersOf(m).filter((p: any) => p?.meetJoined).length, 0);

  return (
    <div className="vmx-hero">
      <div className="vmx-hero-glow" aria-hidden="true" />
      <div className="vmx-hero-icon" aria-hidden="true">
        <Video size={18} />
      </div>
      <div className="vmx-hero-main">
        <h1>Video Meetings</h1>
        <p>
          Connect securely with your team and clients. Start, schedule, or join high-quality video conferences
          instantly.
        </p>
        <div className="vmx-hero-meta">
          {liveNames.length > 0 && (
            <>
              <AvatarStack names={liveNames} max={5} className="is-hero" />
              <span className="vmx-hero-sep" aria-hidden="true" />
            </>
          )}
          <span className="vmx-hero-live">
            <span className="vmx-live-dot" aria-hidden="true" />
            {ongoing.length} Live
          </span>
          <span className="vmx-hero-sep" aria-hidden="true" />
          <span className="vmx-hero-stat">
            <Users size={14} aria-hidden="true" />
            {participants} Participants
          </span>
          <span className="vmx-hero-sep" aria-hidden="true" />
          <span className="vmx-hero-stat">
            <MapPin size={14} aria-hidden="true" />
            {access.isAdmin ? 'All Locations' : access.scopeLabel}
          </span>
        </div>
      </div>
      <div className="vmx-hero-actions">
        {canCreate ? (
          <button type="button" className="vmx-btn vmx-btn-primary" onClick={start} disabled={isPending}>
            <Video size={15} aria-hidden="true" />
            {isPending ? 'Starting…' : 'Start Meeting'}
          </button>
        ) : (
          <CustomTooltip text="Your role cannot start meetings." side="bottom">
            <button
              type="button"
              className="vmx-btn vmx-btn-primary vmx-locked"
              aria-disabled="true"
              onClick={(e) => e.preventDefault()}
            >
              <Video size={15} aria-hidden="true" />
              Start Meeting
            </button>
          </CustomTooltip>
        )}
        <button type="button" className="vmx-btn vmx-btn-outline" onClick={() => setJoinOpen(true)}>
          <Plus size={15} aria-hidden="true" />
          Join
        </button>
        {canCreate ? (
          <button type="button" className="vmx-btn vmx-btn-outline" onClick={actions.scheduleNew}>
            <CalendarPlus size={15} aria-hidden="true" />
            Schedule
          </button>
        ) : (
          <LockedButton tip="Your role cannot schedule meetings.">
            <CalendarPlus size={15} aria-hidden="true" />
            Schedule
          </LockedButton>
        )}
      </div>
      {joinOpen && <JoinMeetingModal modalState={joinOpen} setModalState={setJoinOpen} />}
    </div>
  );
};

export default Hero;
