import type { IconType } from '@/assets/icons/type';
import type {
  ConversationChannel,
  ConversationPriority,
} from '@/interfaces/conversation-interface';

/** Icon + label + badge color for the small channel indicator on each
 * conversation's avatar. Keys line up with ConversationChannel. */
export const CHANNEL_META: Record<
  ConversationChannel,
  { icon: IconType; label: string; badgeClass: string }
> = {
  whatsapp: { icon: 'WhatsappIcon', label: 'WhatsApp', badgeClass: 'bg-[#25D366] text-white' },
  website: { icon: 'GlobeIcon', label: 'Website', badgeClass: 'bg-sky-500 text-white' },
  sms: { icon: 'ChatLine', label: 'SMS', badgeClass: 'bg-indigo-500 text-white' },
  rcs: { icon: 'ChatLine', label: 'RCS', badgeClass: 'bg-violet-500 text-white' },
  email: { icon: 'MailIcon', label: 'Email', badgeClass: 'bg-amber-500 text-white' },
  facebook: { icon: 'FacebookIcon', label: 'Facebook', badgeClass: 'bg-[#0866FF] text-white' },
  instagram: {
    icon: 'InstagramLineIcon',
    label: 'Instagram',
    badgeClass: 'bg-[#E1306C] text-white',
  },
  telegram: { icon: 'TelegramIcon', label: 'Telegram', badgeClass: 'bg-[#26A5E4] text-white' },
};

/** Dot color + label for the priority indicator, same palette as the
 * Captain conversation list (src/pages/admin-settings/captain) so priority
 * reads consistently across the app. */
export const PRIORITY_META: Record<
  Exclude<ConversationPriority, null>,
  { label: string; dotClass: string }
> = {
  urgent: { label: 'Urgent', dotClass: 'bg-red-500' },
  high: { label: 'High', dotClass: 'bg-orange-500' },
  medium: { label: 'Medium', dotClass: 'bg-amber-400' },
  low: { label: 'Low', dotClass: 'bg-sky-400' },
};

export const priorityMeta = (priority: ConversationPriority) =>
  priority ? PRIORITY_META[priority] : null;

/** PRIORITY_META plus the null ("None") case, as a flat ordered list — for
 * the Contact panel's Priority select (conversation-workspace/contact-panel.tsx),
 * which needs to offer clearing a priority as well as setting one. */
export const PRIORITY_OPTIONS: { value: ConversationPriority; label: string; dotClass: string }[] =
  [
    { value: null, label: 'None', dotClass: 'bg-gray-300 dark:bg-gray-600' },
    { value: 'urgent', label: PRIORITY_META.urgent.label, dotClass: PRIORITY_META.urgent.dotClass },
    { value: 'high', label: PRIORITY_META.high.label, dotClass: PRIORITY_META.high.dotClass },
    { value: 'medium', label: PRIORITY_META.medium.label, dotClass: PRIORITY_META.medium.dotClass },
    { value: 'low', label: PRIORITY_META.low.label, dotClass: PRIORITY_META.low.dotClass },
  ];
