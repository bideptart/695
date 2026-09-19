export type VoicemailRetentionPolicy =
  | { mode: 'indefinite'; days: null }
  | { mode: 'days'; days: number }
  | { mode: 'immediate'; days: null };

const DEFAULT_POLICY: VoicemailRetentionPolicy = { mode: 'indefinite', days: null };
const MAX_DAYS = 3650;

const objectFrom = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
};

/** Read the same company policy that the server's nightly retention sweep enforces. */
export const readVoicemailRetention = (settings: unknown): VoicemailRetentionPolicy => {
  const root = objectFrom(settings);
  const policies = objectFrom(root.company_policies);
  const retention = objectFrom(policies.data_retention);
  const voicemail = objectFrom(retention.voicemails);

  if (voicemail.mode === 'immediate') return { mode: 'immediate', days: null };
  if (voicemail.mode !== 'days') return DEFAULT_POLICY;

  const days = Number(voicemail.days);
  if (!Number.isFinite(days) || days < 1) return DEFAULT_POLICY;
  return { mode: 'days', days: Math.min(MAX_DAYS, Math.floor(days)) };
};

export const voicemailRetentionSummary = (policy: VoicemailRetentionPolicy): string => {
  if (policy.mode === 'days') {
    return `Voicemail audio and transcripts are kept for ${policy.days} ${policy.days === 1 ? 'day' : 'days'}. The call remains in history after they are permanently deleted.`;
  }
  if (policy.mode === 'immediate') {
    return 'Voicemail audio and transcripts are permanently deleted during the next nightly cleanup. The call remains in history.';
  }
  return 'Voicemail audio and transcripts are kept until someone deletes them or an administrator sets a retention period.';
};

export const voicemailDeletionDate = (
  policy: VoicemailRetentionPolicy,
  startedAt: unknown,
): Date | null => {
  if (policy.mode !== 'days') return null;
  const started = new Date(String(startedAt ?? ''));
  if (Number.isNaN(started.getTime())) return null;
  return new Date(started.getTime() + policy.days * 86_400_000);
};

const formatDate = (date: Date, timeZone?: string): string => {
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  };
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    delete options.timeZone;
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }
};

export const voicemailDeletionLabel = (
  policy: VoicemailRetentionPolicy,
  startedAt: unknown,
  timeZone?: string,
  now = new Date(),
): string => {
  if (policy.mode === 'indefinite') return 'Kept until deleted';
  if (policy.mode === 'immediate') return 'Deletes during next nightly cleanup';

  const date = voicemailDeletionDate(policy, startedAt);
  if (!date) return `Deletes after ${policy.days} ${policy.days === 1 ? 'day' : 'days'}`;
  if (date.getTime() <= now.getTime()) return 'Scheduled for deletion';
  return `Deletes ${formatDate(date, timeZone)}`;
};
