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
  MEETING_BUCKETS,
  MEETING_PAGE_LIMIT,
  hostKeyOf,
  hostOf,
  isLiveMeeting,
  meetingKey,
  meetingMembers,
  meetingMinutes,
  memberKey,
  useMeetingBuckets,
  useRecordingTotal,
  type BucketResult,
  type MeetingBucket,
} from './meeting-data';

interface HostRow {
  key: string;
  host: string;
  meetings: number;
  live: number;
  upcoming: number;
  past: number;
  minutes: number;
  people: Set<string>;
}

const formatHours = (minutes: number) => (minutes / 60).toFixed(1);

const VideoAnalyticsPage = () => {
  const { can, scopeLabel } = useVideoAccess();
  const allowed = can('analytics.view');
  const canSeeRecordings = can('recording.view');
  const { buckets, isPending, isError, isRefetching, refetch } = useMeetingBuckets(allowed);
  const recordings = useRecordingTotal(allowed && canSeeRecordings);

  const { upcoming_owned, ongoing, invited, past } = buckets;
  const stats = useMemo(() => {
    const loaded: Record<MeetingBucket, BucketResult | undefined> = {
      upcoming_owned,
      ongoing,
      invited,
      past,
    };
    // One entry per meeting: a meeting can sit in more than one list.
    const byKey = new Map<string, { meeting: any; bucket: MeetingBucket }>();
    MEETING_BUCKETS.forEach((bucket) => {
      (loaded[bucket]?.rows || []).forEach((meeting) => {
        const key = meetingKey(meeting);
        if (key && !byKey.has(key)) byKey.set(key, { meeting, bucket });
      });
    });
    const entries = Array.from(byKey.values());
    const people = new Set<string>();
    const hosts = new Map<string, HostRow>();
    let minutes = 0;
    let live = 0;

    entries.forEach(({ meeting, bucket }) => {
      const isLive = bucket === 'ongoing' || isLiveMeeting(meeting);
      const length = meetingMinutes(meeting);
      const members = meetingMembers(meeting).map(memberKey).filter(Boolean);
      members.forEach((key) => people.add(key));
      minutes += length;
      if (isLive) live += 1;

      const hostKey = hostKeyOf(meeting);
      const row: HostRow = hosts.get(hostKey) || {
        key: hostKey,
        host: hostOf(meeting),
        meetings: 0,
        live: 0,
        upcoming: 0,
        past: 0,
        minutes: 0,
        people: new Set<string>(),
      };
      row.meetings += 1;
      if (isLive) row.live += 1;
      else if (bucket === 'past') row.past += 1;
      else row.upcoming += 1;
      row.minutes += length;
      members.forEach((key) => row.people.add(key));
      hosts.set(hostKey, row);
    });

    return {
      meetings: entries.length,
      live,
      minutes,
      people: people.size,
      hosts: Array.from(hosts.values()).sort(
        (a, b) => b.meetings - a.meetings || a.host.localeCompare(b.host),
      ),
      partial: MEETING_BUCKETS.some((bucket) => loaded[bucket]?.hasMore),
    };
  }, [upcoming_owned, ongoing, invited, past]);

  if (!allowed) return <AccessDenied pageKey="analytics" />;

  const plus = stats.partial ? '+' : '';
  const recordingTotal = Number(recordings.data?.totalItems);
  const recordingValue = recordings.isError
    ? '—'
    : Number.isFinite(recordingTotal)
      ? String(recordingTotal)
      : String(recordings.data?.rows?.length ?? 0);

  return (
    <VideoPage title="Analytics" description={`Meeting analytics · ${scopeLabel}`}>
      {isError ? (
        <ErrorBox text="Unable to load meetings." onRetry={refetch} retrying={isRefetching} />
      ) : (
        <>
          <KpiGrid>
            <KpiCard label="Meetings" value={`${stats.meetings}${plus}`} loading={isPending} />
            <KpiCard label="Live now" value={stats.live} loading={isPending} />
            <KpiCard
              label="Meeting hours"
              value={`${formatHours(stats.minutes)}${plus}`}
              sub="Scheduled length"
              loading={isPending}
            />
            {canSeeRecordings ? (
              <KpiCard label="Recordings" value={recordingValue} loading={recordings.isPending} />
            ) : null}
            <KpiCard
              label="People involved"
              value={`${stats.people}${plus}`}
              sub="Hosts, members and guests"
              loading={isPending}
            />
          </KpiGrid>

          <SectionTitle>By host</SectionTitle>
          <PageTable
            heads={['Host', 'Meetings', 'Live', 'Upcoming', 'Past', 'Hours', 'People']}
            caption="Meetings by host"
            isEmpty={!isPending && stats.hosts.length === 0}
            empty="No meetings in your scope."
          >
            {isPending ? (
              <tr>
                <td colSpan={7} className="td-empty">
                  Loading meetings...
                </td>
              </tr>
            ) : (
              stats.hosts.map((row) => (
                <tr key={row.key}>
                  <td>
                    <span className="rec-name-cell">{row.host}</span>
                  </td>
                  <td className="num">{row.meetings}</td>
                  <td className="num">{row.live}</td>
                  <td className="num">{row.upcoming}</td>
                  <td className="num">{row.past}</td>
                  <td className="num">{formatHours(row.minutes)}</td>
                  <td className="num">{row.people.size}</td>
                </tr>
              ))
            )}
          </PageTable>
          {stats.partial ? (
            <p className="page-note">
              Based on the {MEETING_PAGE_LIMIT} most recent meetings in each list; “+” means the
              list has more.
            </p>
          ) : null}
        </>
      )}
    </VideoPage>
  );
};

export default VideoAnalyticsPage;
