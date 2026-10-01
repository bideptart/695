import { useMemo } from 'react';
import { useVideoAccess } from '@/lib/video-access';
import {
  AccessDenied,
  ErrorBox,
  KpiCard,
  KpiGrid,
  PageTable,
  SectionTitle,
  VideoPage,
} from './components';
import {
  formatCount,
  formatWhen,
  hostOf,
  meetingKey,
  meetingStartMs,
  statusOf,
  useMeetingBuckets,
  useRecordingTotal,
} from './meeting-data';

const NEXT_LIMIT = 5;

const VideoDashboardPage = () => {
  const { can, tier, scopeLabel } = useVideoAccess();
  const allowed = can('dashboard.view');
  const canSeeRecordings = can('recording.view');
  const { buckets, isPending, isError, isRefetching, refetch } = useMeetingBuckets(allowed);
  const recordings = useRecordingTotal(allowed && canSeeRecordings);

  const nextMeetings = useMemo(() => {
    const seen = new Set<string>();
    return [...(buckets.ongoing?.rows || []), ...(buckets.upcoming_owned?.rows || [])]
      .filter((meeting) => {
        const key = meetingKey(meeting);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => meetingStartMs(a) - meetingStartMs(b))
      .slice(0, NEXT_LIMIT);
  }, [buckets.ongoing, buckets.upcoming_owned]);

  if (!allowed) return <AccessDenied pageKey="dashboard" />;

  const recordingTotal = Number(recordings.data?.totalItems);
  const recordingValue = recordings.isError
    ? '—'
    : Number.isFinite(recordingTotal)
      ? String(recordingTotal)
      : String(recordings.data?.rows?.length ?? 0);

  return (
    <VideoPage title="Dashboard" description={scopeLabel}>
      {isError ? (
        <ErrorBox
          text="Unable to load meetings."
          onRetry={refetch}
          retrying={isRefetching}
        />
      ) : (
        <>
          <KpiGrid>
            <KpiCard
              label="Upcoming meetings"
              value={formatCount(buckets.upcoming_owned)}
              loading={isPending}
            />
            <KpiCard label="Live now" value={formatCount(buckets.ongoing)} loading={isPending} />
            <KpiCard label="Invitations" value={formatCount(buckets.invited)} loading={isPending} />
            <KpiCard label="Past meetings" value={formatCount(buckets.past)} loading={isPending} />
            {canSeeRecordings ? (
              <KpiCard label="Recordings" value={recordingValue} loading={recordings.isPending} />
            ) : null}
          </KpiGrid>

          <SectionTitle>
            {tier === 'agent' ? 'My next meetings' : 'Next meetings in your scope'}
          </SectionTitle>
          <PageTable
            heads={['Meeting', 'When', 'Host', 'Status']}
            caption="Next meetings"
            isEmpty={!isPending && nextMeetings.length === 0}
            empty="No upcoming meetings."
          >
            {isPending ? (
              <tr>
                <td colSpan={4} className="td-empty">
                  Loading meetings...
                </td>
              </tr>
            ) : (
              nextMeetings.map((meeting) => {
                const status = statusOf(meeting);
                return (
                  <tr key={meetingKey(meeting)}>
                    <td>
                      <span className="rec-name-cell">{meeting?.name || 'Untitled meeting'}</span>
                    </td>
                    <td className="num">{formatWhen(meeting)}</td>
                    <td>{hostOf(meeting)}</td>
                    <td>
                      <span className={`vmx-chip ${status.chip}`}>{status.label}</span>
                    </td>
                  </tr>
                );
              })
            )}
          </PageTable>
        </>
      )}
    </VideoPage>
  );
};

export default VideoDashboardPage;
