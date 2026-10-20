import { apiClient } from './axios';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';

/**
 * The server reports behind Analytics.
 *
 * Every call here is quiet (no red toast): a page asks for a report only when
 * `/api/analytics/capabilities` says the server has it, and a report that is
 * missing on an older server is the page's to explain, not a pop-up's.
 *
 * Bodies follow one shape - `{ from, to, tz, interval?, queue_uuids?,
 * user_uuids? }` - and the server scopes the answer to the caller (company,
 * their offices, their groups, or their own calls).
 */

export interface RangeBody {
  from: string;
  to: string;
  tz?: string;
  interval?: 'hour' | 'day';
  queue_uuids?: string[];
  user_uuids?: string[];
  [key: string]: unknown;
}

const quietPost = (url: string, data: unknown) =>
  apiClient({ method: 'POST', url, data, hideToastOnError: true } as any);
const quietGet = (url: string) => apiClient({ method: 'GET', url, hideToastOnError: true } as any);

/** Which optional reports this server has. 404 on servers without the kit. */
export const analyticsCapabilities = () => quietGet('/api/analytics/capabilities');

export const callsSummaryReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/summary', body);
export const callsRepeatCallersReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/repeat-callers', body);
export const callsDidsReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/dids', body);
export const callsQualityReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/quality', body);
export const callsCostReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/cost', body);
export const callsUsersReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/users', body);

/** The people in the caller's reach, as the server resolves it (gateway v5, capability `people-reach`):
    { scope: company|location|group|own, role, total, rows: [{ uuid, first_name, last_name, extension, site_uuid }] }. */
export const peopleInReach = () => quietPost('/api/analytics/people/reach', {});

/** One page of the exact call list (server/analytics-kits/CONTRACT-calls-list.md): the same calls the
    summary counts, internal included, searched, sorted and paged on the server. */
export interface CallsListBody extends RangeBody {
  page: number;
  limit: number;
  sort: 'time_desc' | 'time_asc' | 'talk_desc';
  direction: 'all' | 'in' | 'out' | 'internal' | 'missed' | 'voicemail';
  search?: string;
}
export const callsListReport = (body: CallsListBody) => quietPost('/api/tenant/report/calls/list', body);

/** Every leg of one call, by its sipcall_id: the route Call history expands a row with
    (tenant-api report/history/:uuid, scope-checked; out of reach reads as "Call not found"). */
export const callLegsById = (sipcallId: string) =>
  quietPost(`/api/tenant/report/history/${encodeURIComponent(sipcallId)}`, { page: 1, limit: 100 });
/* The reports that close the "Needs backend work" gaps
   (server/analytics-kits/CONTRACT-backend-gaps.md). Each is asked only while
   /api/analytics/capabilities names its key. */

/** Rings offered to a person and not answered, per queue / route ("calls-rings"). */
export const callsRingsReport = (body: RangeBody) => quietPost('/api/tenant/report/calls/rings', body);
/** Texts per person: sent, delivered, failed, received, cost ("sms-by-person"). */
export const smsByPersonReport = (body: RangeBody) => quietPost('/api/tenant/report/sms/by-person', body);
/** Monitoring sessions log: listen, whisper, barge, intercept, hang-up ("monitor-sessions"). */
export interface MonitorSessionsBody extends RangeBody {
  actor_uuids?: string[];
  target_uuids?: string[];
}
export const monitorSessionsReport = (body: MonitorSessionsBody) => quietPost('/api/call-queue/monitor/sessions', body);
/** What calls were about, from AI recaps ("ai-topics"). */
export const aiTopicsReport = (body: RangeBody) => quietPost('/api/ai/report/topics', body);

/** Coaching notes ("coaching-notes"). Writes say so with a toast-free error the page shows itself. */
export interface CoachingNote {
  id: string;
  user_uuid: string;
  author_uuid: string;
  author_name: string;
  sipcall_id: string | null;
  note: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}
export const coachingNotesList = (body: { user_uuid: string; from?: string; to?: string }) => quietPost('/api/tenant/coaching/notes/list', body);
export const coachingNoteCreate = (body: { user_uuid: string; note: string; sipcall_id?: string; tags?: string[] }) =>
  quietPost('/api/tenant/coaching/notes/create', body);
export const coachingNoteUpdate = (body: { id: string; note: string; tags?: string[] }) => quietPost('/api/tenant/coaching/notes/update', body);
export const coachingNoteDelete = (body: { id: string }) => quietPost('/api/tenant/coaching/notes/delete', body);

export const ivrFlowsReport = (body: RangeBody) => quietPost('/api/tenant/report/ivr/flows', body);
export const meetingsReport = (body: RangeBody) => quietPost('/api/video/report/meetings', body);
export const inboxConversationsReport = (body: RangeBody) => quietPost('/api/inbox/report/conversations', body);

export const getAnalyticsSettings = () => quietGet('/api/company/analytics-settings');
export const saveAnalyticsSettings = (data: Record<string, unknown>) =>
  apiClient({ method: 'PUT', url: '/api/company/analytics-settings', data } as any);

/**
 * Which Captain reports captain-api has. 404 until the server kit
 * (server/analytics-kits/apply-captain-reports.sh) is installed, which the
 * pages read as "none yet".
 */
export const captainCapabilities = async (): Promise<Record<string, unknown>> => {
  const response = await captainFetch(`${CAPTAIN_API_BASE}/reports/capabilities`);
  if (!response.ok) throw new Error(`captain capabilities: ${response.status}`);
  const json = await response.json();
  return (json?.data ?? json ?? {}) as Record<string, unknown>;
};

/** Captain's reports live on captain-api, which takes the same session token. */
export const captainReport = async (
  name: 'assistants' | 'chat' | 'knowledge' | 'tools' | 'guardrails' | 'copilot',
  body: RangeBody,
) => {
  const response = await captainFetch(`${CAPTAIN_API_BASE}/reports/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`captain report ${name}: ${response.status}`);
  return response.json();
};

/** The `result` inside the app's usual envelope, or the body itself. */
export const resultOf = <T = any>(response: any): T => {
  const data = response?.data ?? response;
  return (data?.data?.result ?? data?.result ?? data) as T;
};
