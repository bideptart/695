import { Inbox } from 'lucide-react';
import { MeetingCard } from '../hub/meeting-card';
import { EmptyState, ErrorState, LoadingState, SectionHeading } from '../hub/primitives';
import { useMeetingActions } from '../hub/use-meeting-actions';
import { useMeetingList, useTicker } from '../hub/use-meeting-list';

/**
 * Invited view. Accept / Decline from the prototype are left out: the API has
 * no endpoint to answer an invitation.
 */
const InvitedMeetings = () => {
  const list = useMeetingList('invited');
  const actions = useMeetingActions('invited');
  useTicker(30_000);

  return (
    <section className="vmx-view" aria-label="Invited Meetings">
      <SectionHeading
        title="Invited Meetings"
        info="Meetings other people invited you to"
        count={list.rows.length}
        className="is-page"
      />

      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState
          onRetry={() => list.refetch()}
          isRetrying={list.isRefetching}
          description="We couldn't load the meetings you've been invited to. Check your connection and try again."
        />
      ) : list.rows.length === 0 ? (
        <EmptyState
          icon={<Inbox size={40} strokeWidth={1.5} aria-hidden="true" />}
          title="No invited meetings"
          text="Meetings you're invited to will appear here."
        />
      ) : (
        <div className="vmx-meeting-list">
          {list.rows.map((m) => (
            <MeetingCard key={m.meetingId} meeting={m} list="invited" actions={actions} />
          ))}
        </div>
      )}

      {list.isFetchingNextPage && <LoadingState text="Loading more meetings..." />}
      <div ref={list.sentinelRef} className="vmx-sentinel" aria-hidden="true" />
      {actions.element}
    </section>
  );
};

export default InvitedMeetings;
