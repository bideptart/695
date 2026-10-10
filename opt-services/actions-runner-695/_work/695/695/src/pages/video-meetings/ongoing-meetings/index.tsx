import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutGrid, Video } from 'lucide-react';
import ListToolbar, { ONGOING_SORTS, useListControls } from '../hub/list-toolbar';
import { CompactLiveCard, MeetingCard } from '../hub/meeting-card';
import { EmptyState, ErrorState, LoadingState, SectionHeading, ViewToggle } from '../hub/primitives';
import { useMeetingActions } from '../hub/use-meeting-actions';
import { useMeetingList, useTicker } from '../hub/use-meeting-list';

/** Ongoing view: live meetings with elapsed timers, list or compact grid. */
const OngoingMeetings = () => {
  const navigate = useNavigate();
  const [view, setView] = useState<'list' | 'compact'>('list');
  const list = useMeetingList('ongoing');
  const actions = useMeetingActions('ongoing');
  const controls = useListControls(list.rows, ONGOING_SORTS, true);
  const now = useTicker(1000, list.rows.length > 0);
  const hasRows = list.rows.length > 0;

  return (
    <section className="vmx-view" aria-label="Ongoing Meetings">
      <SectionHeading title="Ongoing Meetings" count={list.rows.length} className="is-page">
        <span className="vmx-live-pill">
          <span className="vmx-live-dot" aria-hidden="true" />
          Live
        </span>
      </SectionHeading>

      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState
          onRetry={() => list.refetch()}
          isRetrying={list.isRefetching}
          description="We couldn't load the meetings that are running right now. Check your connection and try again."
        />
      ) : !hasRows ? (
        <EmptyState
          icon={<Video size={40} strokeWidth={1.5} aria-hidden="true" />}
          title="No ongoing meetings"
          text="There are currently no live meetings in your permitted scope."
          action={
            <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={() => navigate('/video')}>
              View Upcoming
            </button>
          }
        />
      ) : (
        <>
          <ListToolbar
            controls={controls}
            sorts={ONGOING_SORTS}
            placeholder="Search meetings, host, or participant..."
            canFilter={actions.access.can('directory.view')}
            clearable
          >
            <ViewToggle
              label="Ongoing meetings view"
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'List View' },
                {
                  value: 'compact',
                  label: <LayoutGrid size={14} aria-hidden="true" />,
                  ariaLabel: 'Compact View',
                },
              ]}
            />
          </ListToolbar>
          {controls.visible.length === 0 ? (
            <EmptyState
              title="No meetings match your filters"
              text="Try adjusting search, filters or sort options."
            />
          ) : view === 'compact' ? (
            <div className="vmx-compact-grid">
              {controls.visible.map((m) => (
                <CompactLiveCard key={m.meetingId} meeting={m} actions={actions} now={now} />
              ))}
            </div>
          ) : (
            <div className="vmx-meeting-list">
              {controls.visible.map((m) => (
                <MeetingCard key={m.meetingId} meeting={m} list="ongoing" actions={actions} now={now} />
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

export default OngoingMeetings;
