import type { ApprovalStatus, CampaignStatus, RecipientStatus } from '@/mock/broadcasting/sms';

/**
 * Badge styling for the three status vocabularies broadcasting uses.
 *
 * The reference app carried these as inline hex colours, which meant its
 * badges did not react to dark mode. Expressed as Tailwind classes instead,
 * they inherit the theme like every other surface in the console.
 */

interface StatusMeta {
  label: string;
  /** Applied to the badge itself. */
  badge: string;
  /** Applied to the leading dot, where one is shown. */
  dot: string;
}

const UNKNOWN: StatusMeta = {
  label: 'Unknown',
  badge: 'bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground',
  dot: 'bg-gray-400',
};

const GREEN = 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400';
const AMBER = 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400';
const RED = 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400';
const SLATE = 'bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground';
const BLUE = 'bg-blue-100 text-primary dark:bg-primary/15';
const PURPLE = 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400';

const APPROVAL: Record<ApprovalStatus, StatusMeta> = {
  approved: { label: 'Approved', badge: GREEN, dot: 'bg-green-500' },
  pending: { label: 'Pending', badge: AMBER, dot: 'bg-amber-500' },
  rejected: { label: 'Rejected', badge: RED, dot: 'bg-red-500' },
};

const CAMPAIGN: Record<CampaignStatus, StatusMeta> = {
  draft: { label: 'Draft', badge: SLATE, dot: 'bg-gray-400' },
  queued: { label: 'Queued', badge: BLUE, dot: 'bg-primary' },
  preparing: { label: 'Preparing', badge: AMBER, dot: 'bg-amber-500' },
  sending: { label: 'Sending', badge: AMBER, dot: 'bg-amber-500' },
  sent: { label: 'Completed', badge: GREEN, dot: 'bg-green-500' },
  failed: { label: 'Failed', badge: RED, dot: 'bg-red-500' },
  scheduled: { label: 'Scheduled', badge: PURPLE, dot: 'bg-purple-500' },
  paused: { label: 'Paused', badge: SLATE, dot: 'bg-gray-400' },
  cancelled: { label: 'Cancelled', badge: SLATE, dot: 'bg-gray-400' },
};

const RECIPIENT: Record<RecipientStatus, StatusMeta> = {
  pending: { label: 'Pending', badge: SLATE, dot: 'bg-gray-400' },
  queued: { label: 'Queued', badge: SLATE, dot: 'bg-gray-400' },
  sending: { label: 'Sending', badge: AMBER, dot: 'bg-amber-500' },
  sent: { label: 'Sent', badge: BLUE, dot: 'bg-primary' },
  delivered: { label: 'Delivered', badge: GREEN, dot: 'bg-green-500' },
  failed: { label: 'Failed', badge: RED, dot: 'bg-red-500' },
  blocked: { label: 'Blocked', badge: RED, dot: 'bg-red-500' },
  unsubscribed: { label: 'Unsubscribed', badge: SLATE, dot: 'bg-gray-400' },
};

/** Statuses that are still moving, and so deserve a live pulse in the UI. */
export const LIVE_CAMPAIGN_STATUSES: CampaignStatus[] = ['queued', 'preparing', 'sending'];

export const approvalMeta = (status: string) => APPROVAL[status as ApprovalStatus] ?? UNKNOWN;
export const campaignMeta = (status: string) => CAMPAIGN[status as CampaignStatus] ?? UNKNOWN;
export const recipientMeta = (status: string) => RECIPIENT[status as RecipientStatus] ?? UNKNOWN;

// Cascade Broadcasting has its own status vocabulary — a campaign's chain
// keeps running across multiple channels rather than sending once, so
// "sent"/"delivered" here mean the whole cascade's outcome per recipient,
// not a single message's. Kept as its own map rather than reusing
// CampaignStatus above (different value set entirely: draft/running/
// completed/failed/cancelled/scheduled/paused).
export type CascadeCampaignStatusName = 'draft' | 'running' | 'completed' | 'failed' | 'cancelled' | 'scheduled' | 'paused';

const CASCADE_CAMPAIGN: Record<CascadeCampaignStatusName, StatusMeta> = {
  draft: { label: 'Draft', badge: SLATE, dot: 'bg-gray-400' },
  running: { label: 'Running', badge: AMBER, dot: 'bg-amber-500' },
  completed: { label: 'Completed', badge: GREEN, dot: 'bg-green-500' },
  failed: { label: 'Failed', badge: RED, dot: 'bg-red-500' },
  cancelled: { label: 'Cancelled', badge: SLATE, dot: 'bg-gray-400' },
  scheduled: { label: 'Scheduled', badge: PURPLE, dot: 'bg-purple-500' },
  paused: { label: 'Paused', badge: SLATE, dot: 'bg-gray-400' },
};

export const LIVE_CASCADE_CAMPAIGN_STATUSES: CascadeCampaignStatusName[] = ['running'];

export const cascadeCampaignMeta = (status: string) => CASCADE_CAMPAIGN[status as CascadeCampaignStatusName] ?? UNKNOWN;
