import { useQueries, useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { isMeetingActive } from '@/lib/utils';
import { meetingList, recordingList } from '@/services/api';

/*
 * Real data behind the Dashboard and Analytics pages.
 *
 * `POST /api/v1/meeting/list` only returns meetings the signed-in user is part
 * of, one page at a time, and does not report a total. Each bucket is read as
 * its first page (25 rows, what the meeting lists themselves load first); when
 * the server says there are more pages the count is shown as "25+", never as a
 * guessed total.
 */

export const MEETING_PAGE_LIMIT = 25;

export const MEETING_BUCKETS = ['upcoming_owned', 'ongoing', 'invited', 'past'] as const;
export type MeetingBucket = (typeof MEETING_BUCKETS)[number];

export interface BucketResult {
  rows: any[];
  hasMore: boolean;
  total: number | null;
}

const toBucketResult = (response: any): BucketResult => {
  const result = response?.data?.data?.result || {};
  const rows: any[] = Array.isArray(result?.rows) ? result.rows : [];
  const currentPage = Number(result?.currentPage ?? 1) || 1;
  const totalPages = Number(result?.totalPages ?? 1) || 1;
  const reported = Number(result?.totalItems ?? result?.total);
  return {
    rows,
    hasMore: currentPage < totalPages,
    total: Number.isFinite(reported) && reported >= rows.length ? reported : null,
  };
};

/** First page of each meeting list, keyed by list type. */
export const useMeetingBuckets = (enabled = true) => {
  const queries = useQueries({
    queries: MEETING_BUCKETS.map((listType) => ({
      queryKey: ['vmxMeetingBucket', listType, MEETING_PAGE_LIMIT],
      queryFn: () => meetingList({ listType, page: 1, limit: MEETING_PAGE_LIMIT }),
      select: toBucketResult,
      enabled,
    })),
  });
  const buckets = Object.fromEntries(
    MEETING_BUCKETS.map((listType, index) => [listType, queries[index]?.data]),
  ) as Record<MeetingBucket, BucketResult | undefined>;
  return {
    buckets,
    isPending: queries.some((query) => query.isPending),
    isError: queries.some((query) => query.isError),
    isRefetching: queries.some((query) => query.isRefetching),
    refetch: () => queries.forEach((query) => query.refetch()),
  };
};

/** Total recordings the user can see (`recordingList` ALL reports `totalItems`). */
export const useRecordingTotal = (enabled: boolean) =>
  useQuery({
    queryKey: ['recordingList', 'ALL'],
    queryFn: () => recordingList({ recordingType: 'ALL' }),
    select: (data: any) => data?.data?.data?.result,
    enabled,
  });

/** "12", or "25+" when the server has more pages than were loaded. */
export const formatCount = (bucket?: BucketResult) => {
  if (!bucket) return '—';
  if (bucket.total !== null) return String(bucket.total);
  return bucket.hasMore ? `${bucket.rows.length}+` : String(bucket.rows.length);
};

export const meetingKey = (meeting: any) =>
  String(meeting?.meetingId || meeting?._id || meeting?.id || '');

export const meetingStart = (meeting: any) => meeting?.startUtc || meeting?.startTimeLocal || '';
export const meetingEnd = (meeting: any) => meeting?.endUtc || meeting?.endTimeLocal || '';

/** Start as epoch ms; meetings without a valid start sort last. */
export const meetingStartMs = (meeting: any) => {
  const start = moment(meetingStart(meeting));
  return start.isValid() ? start.valueOf() : Number.MAX_SAFE_INTEGER;
};

export const isLiveMeeting = (meeting: any) =>
  isMeetingActive(meetingStart(meeting), meetingEnd(meeting), meeting?.status);

/** Minutes between start and end, 0 when either is missing. */
export const meetingMinutes = (meeting: any) => {
  const start = moment(meetingStart(meeting));
  const end = moment(meetingEnd(meeting));
  if (!start.isValid() || !end.isValid()) return 0;
  return Math.max(0, end.diff(start, 'minutes'));
};

const memberType = (member: any) =>
  String(member?.type || '')
    .trim()
    .toUpperCase();

export const memberName = (member: any) =>
  String(member?.name || `${member?.first_name || ''} ${member?.last_name || ''}`).trim() ||
  String(member?.email || '').trim();

export const memberKey = (member: any) =>
  String(member?.userId || member?.user_uuid || member?.uuid || '').trim() ||
  String(member?.email || '')
    .trim()
    .toLowerCase();

export const meetingMembers = (meeting: any): any[] =>
  Array.isArray(meeting?.members) ? meeting.members.filter(Boolean) : [];

export const hostOf = (meeting: any) => {
  const host = meetingMembers(meeting).find((member) => memberType(member) === 'ADMIN');
  return String(meeting?.hostName || (host ? memberName(host) : '')).trim() || '—';
};

export const hostKeyOf = (meeting: any) => {
  const host = meetingMembers(meeting).find((member) => memberType(member) === 'ADMIN');
  return (host && memberKey(host)) || String(meeting?.createdById || '') || hostOf(meeting);
};

export const formatWhen = (meeting: any) => {
  const start = moment(meeting?.startTimeLocal || meetingStart(meeting));
  if (!start.isValid()) return '—';
  const end = moment(meeting?.endTimeLocal || meetingEnd(meeting));
  return end.isValid()
    ? `${start.format('MMM D, YYYY')} · ${start.format('h:mm A')} – ${end.format('h:mm A')}`
    : `${start.format('MMM D, YYYY')} · ${start.format('h:mm A')}`;
};

export type MeetingStatus = { label: string; chip: string };

/** Live / Starting soon (within 15 minutes) / Upcoming, as on the prototype's chips. */
export const statusOf = (meeting: any): MeetingStatus => {
  if (isLiveMeeting(meeting)) return { label: 'Live', chip: 'vmx-chip-live' };
  const start = moment(meetingStart(meeting));
  if (start.isValid()) {
    const minutes = start.diff(moment(), 'minutes', true);
    if (minutes >= 0 && minutes <= 15) return { label: 'Starting soon', chip: 'vmx-chip-soon' };
    if (minutes < 0) return { label: 'Ended', chip: 'vmx-chip-ended' };
  }
  return { label: 'Upcoming', chip: 'vmx-chip-upcoming' };
};

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || '?';
