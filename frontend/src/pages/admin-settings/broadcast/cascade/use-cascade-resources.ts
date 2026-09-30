import { useQuery } from '@tanstack/react-query';
import { MessageCircle, MessageSquare, Radio, type LucideIcon } from 'lucide-react';
import { getInboxApiRcsTemplateBrands, getInboxApiRcsTemplates } from '@/services/api/inbox-api';
import { listWhatsappBroadcastChannels, listWhatsappBroadcastTemplates } from '@/services/api/whatsapp-broadcast-api';
import { fetchSenderIds, fetchSmsTemplates } from '@/mock/broadcasting/sms-api';
import type { CascadeChannel, CascadeStack } from '@/services/api/cascade-broadcast-api';

/**
 * Port of Floatchat-web-app's
 * app/javascript/dashboard/routes/dashboard/broadcasting/components/cascade/useCascadeResources.js —
 * same constants/logic, adapted to this app's data (bc_ tables via inbox-api)
 * instead of the reference's own account-scoped resources.
 */

// Order matches the reference's own CHANNELS constant exactly (affects the
// channel picker's option order) -- Email is deliberately excluded, see
// this feature's own note on why the reference never exposes it either.
export const CHANNELS: CascadeChannel[] = ['sms', 'whatsapp', 'rcs'];

export const CHANNEL_META: Record<CascadeChannel, { label: string; icon: LucideIcon; iconBg: string; iconText: string }> = {
  sms: { label: 'SMS', icon: MessageSquare, iconBg: 'bg-emerald-50 dark:bg-emerald-950', iconText: 'text-emerald-700 dark:text-emerald-400' },
  whatsapp: { label: 'WhatsApp', icon: MessageCircle, iconBg: 'bg-green-50 dark:bg-green-950', iconText: 'text-green-700 dark:text-green-400' },
  rcs: { label: 'RCS', icon: Radio, iconBg: 'bg-blue-50 dark:bg-blue-950', iconText: 'text-blue-700 dark:text-blue-400' },
  email: { label: 'Email', icon: MessageSquare, iconBg: 'bg-gray-50 dark:bg-muted', iconText: 'text-gray-700 dark:text-muted-foreground' },
};

export const DEFAULT_TIMEOUT = 15;

export type CascadeCategory = 'authentication' | 'utility' | 'marketing';

export interface CascadeCategoryConfig {
  id: CascadeCategory;
  label: string;
  timeout_minutes: number;
  description: string;
}

export const CASCADE_CATEGORIES: CascadeCategoryConfig[] = [
  { id: 'authentication', label: 'Authentication', timeout_minutes: 1, description: '1 min (OTPs & verification)' },
  { id: 'utility', label: 'Utility', timeout_minutes: 5, description: '5 mins (Orders & account updates)' },
  { id: 'marketing', label: 'Marketing', timeout_minutes: 15, description: '15 mins (Promotions & campaigns)' },
];

export const getCategoryForTimeout = (minutes?: number): CascadeCategory => {
  if (!minutes || minutes >= 15) return 'marketing';
  if (minutes <= 1) return 'authentication';
  return 'utility';
};

// A new step already carries `failed`+`timed_out` (+ auto `error`, see
// withAutoError below) -- NOT empty by default. Matches the reference's own
// DEFAULT_FALLBACK (useCascadeResources.js).
export const DEFAULT_FALLBACK = ['failed', 'timed_out', 'error'];

// The only chip values a user can actually pick in the UI -- 'error' is
// deliberately excluded here, see withAutoError's own comment.
export const VISIBLE_FALLBACK_STATUSES = ['delivered', 'failed', 'timed_out'] as const;

export const FALLBACK_LABELS: Record<string, string> = {
  delivered: 'Delivered',
  failed: 'Failed',
  // The reference's own display label for `timed_out` is "Pending", not
  // "Timed out" -- confirmed against its i18n source, not a guess.
  timed_out: 'Pending',
};

export const makeStack = (channel: CascadeChannel, position: number): CascadeStack => ({
  position,
  channel,
  config: {},
  fallback_on_statuses: [...DEFAULT_FALLBACK],
  timeout_minutes: DEFAULT_TIMEOUT,
});

// `error` is never a chip the user sees or picks directly -- it's silently
// kept in sync with whether `failed`/`timed_out` are selected, exactly
// matching CascadeNode.vue's own onFallbackChange behavior. Always call
// this with the *visible* selection (never include 'error' in `next`).
export const withAutoError = (next: string[]): string[] => {
  const visible = next.filter((s) => s !== 'error');
  const needsError = visible.some((s) => s === 'failed' || s === 'timed_out');
  return needsError ? [...visible, 'error'] : visible;
};

export const visibleFallbackStatuses = (stack: CascadeStack): string[] => (stack.fallback_on_statuses || []).filter((s) => s !== 'error');

// A step counts as configured once its channel-specific selections are
// made; the last step never needs a fallback rule (nothing to fall through
// to). Matches useCascadeResources.js's isStackConfigured exactly.
export const isStackConfigured = (stack: CascadeStack, { isLast }: { isLast: boolean }): boolean => {
  const config = stack.config || {};
  let channelReady = false;
  if (stack.channel === 'sms') channelReady = Boolean(config.sms_sender_id_id) && Boolean(config.sms_template_id);
  else if (stack.channel === 'whatsapp') channelReady = Boolean(config.channel_whatsapp_id || config.channel_twilio_sms_id) && Boolean(config.template_id);
  else if (stack.channel === 'rcs') channelReady = Boolean(config.inbox_id) && Boolean(config.template_id);

  if (!channelReady) return false;
  if (isLast) return true;
  return visibleFallbackStatuses(stack).length > 0;
};

export const areStacksConfigured = (stacks: CascadeStack[]): boolean =>
  stacks.every((stack, index) => isStackConfigured(stack, { isLast: index === stacks.length - 1 }));

export interface CascadePreset {
  id: string;
  name: string;
  description: string;
  channels: CascadeChannel[];
}

// Exact copy (id/name/description/channels) of the reference's own PRESETS
// array -- text-only cards, no per-preset icon (the reference defines one
// but never actually renders it).
export const PRESETS: CascadePreset[] = [
  { id: 'promo-sms-wa', name: 'Promo fallback', description: 'SMS first, then WhatsApp.', channels: ['sms', 'whatsapp'] },
  { id: 'otp-rcs-sms', name: 'OTP delivery', description: 'Try RCS, fall back to SMS.', channels: ['rcs', 'sms'] },
  { id: 'marketing-rcs-wa-sms', name: 'Marketing waterfall', description: 'RCS, then WhatsApp, then SMS for maximum reach.', channels: ['rcs', 'whatsapp', 'sms'] },
  { id: 'wa-sms', name: 'WhatsApp-first', description: 'WhatsApp first, fall back to SMS.', channels: ['whatsapp', 'sms'] },
];

// ---------------------------------------------------------------------
// Resource-list hooks shared by every step's channel-specific picker.
// ---------------------------------------------------------------------

export const useRcsBrands = () => {
  const { data } = useQuery({ queryKey: ['getRcsTemplateBrandsForCascade'], queryFn: () => getInboxApiRcsTemplateBrands() });
  return (data?.data?.data || []).filter((b) => b.configured);
};

export const useRcsTemplates = (channelRcsInfobipId?: number) => {
  const { data } = useQuery({
    queryKey: ['getRcsTemplatesForCascade', channelRcsInfobipId],
    queryFn: () => getInboxApiRcsTemplates({ channel_rcs_infobip_id: channelRcsInfobipId, template_type: 'text' }),
    enabled: Boolean(channelRcsInfobipId),
  });
  return (data?.data?.data || []).filter((t) => t.status === 'approved');
};

export const useWhatsappChannels = () => {
  const { data } = useQuery({ queryKey: ['getWhatsappChannelsForCascade'], queryFn: () => listWhatsappBroadcastChannels() });
  return data?.data?.data || [];
};

export const useWhatsappTemplates = (provider?: 'meta' | 'twilio', channelWhatsappId?: number, channelTwilioSmsId?: number) => {
  const { data } = useQuery({
    queryKey: ['getWhatsappTemplatesForCascade', provider, channelWhatsappId, channelTwilioSmsId],
    queryFn: () => listWhatsappBroadcastTemplates({ provider, channel_whatsapp_id: channelWhatsappId, channel_twilio_sms_id: channelTwilioSmsId }),
    enabled: Boolean(channelWhatsappId || channelTwilioSmsId),
  });
  return (data?.data?.data || []).filter((t) => t.status === 'approved');
};

export const useApprovedSmsSenders = () => {
  const { data } = useQuery({ queryKey: ['getSmsSenderIdsForCascade'], queryFn: () => fetchSenderIds() });
  return (data || []).filter((s) => s.status === 'approved');
};

export const useSmsTemplates = (senderId?: number) => {
  const { data } = useQuery({ queryKey: ['getSmsTemplatesForCascade'], queryFn: () => fetchSmsTemplates({ status: 'approved' }) });
  return (data || []).filter((t) => t.status === 'approved' && Boolean(t.dlt_template_id) && (senderId ? t.sms_sender_id_id === senderId : false));
};
