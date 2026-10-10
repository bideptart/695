import { useState } from 'react';
import Hero from '../hub/hero';
import CalendarView from '../hub/calendar-view';
import ListToolbar, { UPCOMING_SORTS, useListControls } from '../hub/list-toolbar';
import { MeetingCard } from '../hub/meeting-card';
import { EmptyState, ErrorState, LoadingState, SectionHeading, ViewToggle } from '../hub/primitives';
import { useMeetingActions } from '../hub/use-meeting-actions';
import { useMeetingList, useTicker } from '../hub/use-meeting-list';

/** Upcoming view: hero, List | Calendar toggle, toolbar, meeting cards. */
const UpcomingMeetings = () => {
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const list = useMeetingList('upcoming');
  const ongoing = useMeetingList('ongoing');
  const actions = useMeetingActions('upcoming');
  const controls = useListControls(list.rows, UPCOMING_SORTS);
  // Join enables itself when a meeting's window opens.
  useTicker(30_000);

  const hasRows = list.rows.length > 0;

  return (
    <section className="vmx-view" aria-label="Upcoming Meetings">
      <Hero ongoing={ongoing.rows} actions={actions} />

      <div className="vmx-section-toolbar">
        <SectionHeading title="Upcoming Meetings" info="Meetings scheduled for the future" count={list.rows.length} />
        <ViewToggle
          label="Upcoming meetings view"
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: 'List View' },
            { value: 'calendar', label: 'Calendar View' },
          ]}
        />
      </div>

      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState
          onRetry={() => list.refetch()}
          isRetrying={list.isRefetching}
          description="We couldn't load your upcoming meetings. Check your connection and try again."
        />
      ) : view === 'calendar' ? (
        <CalendarView rows={list.rows} actions={actions} />
      ) : (
        <>
          {hasRows && (
            <ListToolbar
              controls={controls}
              sorts={UPCOMING_SORTS}
              canFilter={actions.access.can('directory.view')}
            />
          )}
          {!hasRows ? (
            <EmptyState title="No upcoming meetings!" text="Start or schedule a meeting to see it appear here" />
          ) : controls.visible.length === 0 ? (
            <EmptyState
              title="No meetings match your filters"
              text="Try adjusting search, filters or sort options."
            />
          ) : (
            <div className="vmx-meeting-list">
              {controls.visible.map((m) => (
                <MeetingCard key={m.meetingId} meeting={m} list="upcoming" actions={actions} />
              ))}
            </div>
          )}
        </>
      )}

      {list.isFetchingNextPage && <LoadingState text="Loading more meetings..." />}
      <div ref={list.sentinelRef} className="vmx-sentinel" aria-hidden="true" />
      {actions.element}
    </section>
  );
};

export default UpcomingMeetings;
