import { parseMaybeJson, unwrapResult } from '@/lib/company-settings-api';
import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';

export type VoicemailPinAdoptionStatus = 'configured' | 'missing' | 'weak';

export interface VoicemailPinRolloutPolicy {
  required: boolean;
  enforce_after: string | null;
  active: boolean;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
}

export interface VoicemailPinAdoptionUser {
  user_uuid: string;
  name: string;
  email: string;
  extension: string;
  site_uuid: string | null;
  site_name: string;
  status: VoicemailPinAdoptionStatus;
  reminder_count: number;
  last_reminded_at: string | null;
  reminder_eligible: boolean;
}

export interface VoicemailPinAdoptionReport {
  policy: VoicemailPinRolloutPolicy;
  summary: {
    total: number;
    configured: number;
    missing: number;
    weak: number;
    reminder_eligible: number;
    adoption_percent: number;
    minimum_pin_length: number;
  };
  sites: Array<{
    site_uuid: string | null;
    site_name: string;
    total: number;
    configured: number;
    missing: number;
    weak: number;
  }>;
  users: VoicemailPinAdoptionUser[];
}

export interface ReminderResult {
  preview: boolean;
  requested: number;
  eligible: number;
  skipped: number;
  users: Array<{ user_uuid: string; name: string; email: string }>;
  sent?: number;
  failed?: Array<{ user_uuid: string; message: string }>;
}

const quietPost = (url: string, data: unknown = {}) =>
  apiClient({ method: 'POST', url, data, hideToastOnError: true } as CustomAxiosRequestConfig);

export const describeVoicemailPinRolloutError = (error: any): string => {
  const body = error?.response?.data;
  const message = body?.message || body?.error?.message || body?.data?.message || error?.message;
  return typeof message === 'string' && message.trim()
    ? message
    : 'The voicemail PIN rollout request could not be completed.';
};

export const fetchVoicemailPinAdoption = async (): Promise<VoicemailPinAdoptionReport> => {
  const result = unwrapResult(await quietPost('/api/site/policy/voicemail-pin/adoption'));
  return {
    ...result,
    policy: { ...result.policy, version: Number(result?.policy?.version || 0) },
    users: Array.isArray(result?.users) ? result.users : [],
    sites: Array.isArray(result?.sites) ? result.sites : [],
  } as VoicemailPinAdoptionReport;
};

export const previewVoicemailPinReminders = async (userUuids: string[]) =>
  unwrapResult(
    await quietPost('/api/site/policy/voicemail-pin/remind', {
      user_uuids: userUuids,
      confirm: false,
    }),
  ) as ReminderResult;

export const sendVoicemailPinReminders = async (userUuids: string[]) =>
  unwrapResult(
    await quietPost('/api/site/policy/voicemail-pin/remind', {
      user_uuids: userUuids,
      confirm: true,
    }),
  ) as ReminderResult;

export const saveVoicemailPinRollout = async (input: {
  required: boolean;
  enforce_after: string | null;
  version: number;
}): Promise<VoicemailPinRolloutPolicy> => {
  const result = unwrapResult(await quietPost('/api/site/policy/voicemail-pin/save', input));
  return { ...result.policy, version: Number(result?.policy?.version || 0) };
};

export const fetchVoicemailPinRolloutHistory = async (limit = 50) => {
  const result = unwrapResult(
    await quietPost('/api/site/policy/voicemail-pin/history', { limit }),
  );
  return (Array.isArray(result?.rows) ? result.rows : []).map((row: any) => ({
    ...row,
    before_state: parseMaybeJson(row.before_state),
    after_state: parseMaybeJson(row.after_state),
    version: Number(row.version || 0),
  }));
};
