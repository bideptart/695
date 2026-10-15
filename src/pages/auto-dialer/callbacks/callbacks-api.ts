/* ============================================================
   My callbacks — campaign-api's callbacks routes, through the gateway.

     POST /api/campaign/callbacks/list        { scope: 'mine' | 'team' } or { phone }
     POST /api/campaign/callbacks/reschedule  { id, at, note? }
     POST /api/campaign/callbacks/pass        { id, to: 'TEAM' | user_uuid }

   They arrive with server/services-104/apply-campaign-callbacks.sh (marker
   MCM_CAMPAIGN_CALLBACKS_V1). On a server without it the list answers 404:
   `isMissingRoute` reads that as "not installed", and the page falls back to
   the reminders alone instead of showing an error. The toasts are the page's
   own, so the client's generic error toast is switched off here.
   ============================================================ */
import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import type { CallbackList } from './callback-model';

const quiet = (url: string, data: object): CustomAxiosRequestConfig => ({
  method: 'POST',
  url,
  data,
  hideToastOnError: true,
});

const readList = (res: any, fallbackScope: CallbackList['scope']): CallbackList => {
  const result = res?.data?.data?.result;
  if (!result || !Array.isArray(result.rows)) throw new Error('The callbacks list came back empty.');
  return {
    scope: result.scope === 'team' || result.scope === 'phone' || result.scope === 'mine' ? result.scope : fallbackScope,
    reach: result.reach === 'company' ? 'company' : 'own',
    me: { user_uuid: String(result.me?.user_uuid || ''), extension: String(result.me?.extension || '') },
    rows: result.rows,
    campaigns: Array.isArray(result.campaigns) ? result.campaigns : [],
    truncated: Boolean(result.truncated),
    elsewhere: Number(result.elsewhere) || 0,
  };
};

export const listCampaignCallbacks = async (scope: 'mine' | 'team'): Promise<CallbackList> =>
  readList(await apiClient(quiet('/api/campaign/callbacks/list', { scope })), scope);

/** One number's leads, whatever their status (server V2): what a reminder that
    outlived its callback is booked back in with. */
export const lookupCampaignCallbacks = async (phone: string): Promise<CallbackList> =>
  readList(await apiClient(quiet('/api/campaign/callbacks/list', { phone })), 'phone');

export const rescheduleCampaignCallback = (data: { id: string; at: string; note?: string }) =>
  apiClient(quiet('/api/campaign/callbacks/reschedule', data));

export const passCampaignCallback = (data: { id: string; to: string }) =>
  apiClient(quiet('/api/campaign/callbacks/pass', data));

/** The route is not on this server yet (the update has not been applied). */
export const isMissingRoute = (error: any): boolean => Number(error?.response?.status) === 404;

/** The server's own sentence for a refusal, or a plain fallback. */
export const serverMessage = (error: any, fallback = 'the server refused'): string =>
  String(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback);
