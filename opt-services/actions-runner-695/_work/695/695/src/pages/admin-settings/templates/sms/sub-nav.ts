import type { IconType } from '@/assets/icons/type';

/**
 * The SMS broadcasting workspace's own navigation, ported from the reference
 * app's `broadcastingSidebarConfig.js` (the `sms` entry).
 *
 * It lives here rather than in the Admin Hub sidebar because that sidebar is
 * two levels deep by construction — its `Tile` is a leaf that navigates on
 * click, and the `children` it receives is the parent accordion's array, used
 * only to indent. Broadcasting > SMS therefore stays a single link, and the six
 * screens behind it are grouped by this rail instead.
 *
 * Paths are relative to /admin-settings/templates/sms so the route table and
 * this list cannot drift apart.
 */

export type SmsNavLink = {
  key: string;
  label: string;
  icon: IconType;
  /** Relative to the SMS workspace root. */
  to: string;
};

export type SmsNavGroup = {
  label: string;
  links: SmsNavLink[];
};

export const SMS_NAV_GROUPS: SmsNavGroup[] = [
  {
    label: 'Compose',
    links: [{ key: 'compose', label: 'Send SMS', icon: 'Send', to: 'compose' }],
  },
  {
    /* Both links land on the same screen in the reference app, which opens a
       tab per entity type. Kept as two links so the rail reads the same. */
    label: 'Compliance',
    links: [
      { key: 'dlt-verify', label: 'DLT Verify', icon: 'SecurityCheckLine', to: 'dlt-verify' },
      { key: 'sender-ids', label: 'Sender ID Verify', icon: 'VerifiedCheck', to: 'sender-ids' },
    ],
  },
  {
    label: 'Templates',
    links: [{ key: 'templates', label: 'SMS Templates', icon: 'Templates', to: 'templates' }],
  },
  {
    label: 'Reports',
    links: [
      { key: 'delivery', label: 'Delivery Reports', icon: 'ReportsLineIcon', to: 'delivery' },
      { key: 'scheduled', label: 'Scheduled', icon: 'CalendarLine', to: 'scheduled' },
    ],
  },
];
