import {
  Bell,
  CallBackReschuledStrokeIcon,
  CallQueue,
  Chat,
  DepartmentIcon1,
  DialerIcon,
  EditIcon,
  Invite,
  InvitedIcon,
  ListIcon,
  MissedCallStrokeIcon,
  StarCircleLine,
  TrashLineIcon,
  VideocameraAdd,
  VoicemailLineIcon,
} from '@/assets/icons';
import { BellIcon, CreditCardIcon, Printer, VideoIcon } from 'lucide-react';
import BusyImage from '@/assets/images/status/busy.png';
import DNDImage from '@/assets/images/status/do-not-disturb.png';
import { PRESENCE_STATES } from '@/hooks/use-my-presence';
/* Names and behaviour text come from `use-my-presence`, the single place the
   three states are described. `title` is kept as the key because the header and
   the campaign screen both render it. */
export const presenceStatusArray = PRESENCE_STATES.map((state) => ({
  title: state.label,
  value: state.value,
  description: state.description,
}));

export const statusImageLookup: any = {
  online: <div className="w-3 h-3 rounded-full bg-green-500"></div>,
  busy: <img src={BusyImage} alt="BusyImage" className="min-w-3 min-h-3 max-w-3" />,
  dnd: <img src={DNDImage} alt="DNDImage" className="min-w-3 min-h-3 max-w-3" />,
};

export const notificationIconLookup: any = {
  sms: <Chat className="text-gray-700 w-full h-full" />,
  /* A fax that has arrived on the person's fax line. The same icon the Inbox's
     Fax tab carries. */
  fax_received: <Printer className="text-gray-700 w-full h-full" />,
  voicemail: <VoicemailLineIcon className="text-gray-700 w-full h-full" />,
  voicemailgroup: <VoicemailLineIcon className="text-gray-700 w-full h-full" />,
  missedcall: <MissedCallStrokeIcon className="text-gray-700 w-full h-full" />,
  payment_event_socket: <CreditCardIcon className="text-gray-700 w-full h-full" />,
  did_purchase: <CreditCardIcon className="text-gray-700 w-full h-full" />,
  account_invitation: <Invite className="text-gray-700 w-full h-full" />,
  change_plan_request: <StarCircleLine className="text-gray-700 w-full h-full" />,
  event_task_reminder: <ListIcon className="text-gray-700 w-full h-full" />,
  calendar_task: <ListIcon className="text-gray-700 w-full h-full" />,
  meeting_reminder: <VideocameraAdd className="text-gray-700 w-full h-full" />,
  meeting_invite: <InvitedIcon className="text-gray-700 w-full h-full" />,
  meeting_update: <EditIcon className="text-gray-700 w-full h-full" />,
  meeting_delete: <TrashLineIcon className="text-gray-700 w-full h-full" />,
  meeting_cancel: <VideocameraAdd className="text-gray-700 w-full h-full" />,
  TASK: <ListIcon className="text-gray-700 w-full h-full" />,
  EVENT: <VideocameraAdd className="text-gray-700 w-full h-full" />,
  campaign_callback_scheduled: (
    <CallBackReschuledStrokeIcon className="text-gray-700 w-full h-full" />
  ),
  new_campaign: <DialerIcon className="text-gray-700 w-full h-full" />,
  department_create: <DepartmentIcon1 className="text-gray-700 w-full h-full" />,
  call_queue_create: <CallQueue className="text-gray-700 w-full h-full" />,
  default: <BellIcon className="text-gray-700 w-full h-full" />,
};
export const notificationFilters: any = [
  {
    id: 1,
    label: 'All',
    value: ['all'],
    icon: <Bell className="text-gray-700 w-full h-full" />,
  },
  {
    id: 2,
    label: 'SMS',
    value: ['sms'],
    icon: <Chat className="text-gray-700 w-full h-full" />,
  },
  {
    id: 11,
    label: 'Fax',
    value: ['fax_received'],
    icon: <Printer className="text-gray-700 w-full h-full" />,
  },
  {
    id: 3,
    label: 'Voicemails',
    value: ['voicemail', 'voicemailgroup'],
    icon: <VoicemailLineIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 4,
    label: 'Missed Calls',
    value: ['missedcall'],
    icon: <MissedCallStrokeIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 5,
    label: 'Call Back Schedules',
    value: ['campaign_callback_scheduled'],
    icon: <CallBackReschuledStrokeIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 6,
    label: 'Event & Tasks',
    /* The server sends calendar reminders as `calendar_task`; filtering on
       `event_reminder` alone showed an empty list. */
    value: ['event_reminder', 'calendar_task'],
    icon: <ListIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 6,
    label: 'Meetings & Invites',
    value: ['meeting_invite', 'meeting_update', 'meeting_delete', 'meeting_reminder', 'meeting_cancel'],
    icon: <VideoIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 7,
    label: 'Payments',
    value: ['payment_event_socket', 'did_purchase', 'change_plan_request'],
    icon: <CreditCardIcon className="text-gray-700 w-full h-full" />,
  },
  {
    id: 8,
    label: 'Groups',
    value: ['department_create'],
    icon: <DepartmentIcon1 className="text-gray-700 w-full h-full" />,
  },
  {
    id: 9,
    label: 'Call queues',
    value: ['call_queue_create'],
    icon: <CallQueue className="text-gray-700 w-full h-full" />,
  },
  {
    id: 10,
    label: 'Campaign',
    value: ['new_campaign'],
    icon: <DialerIcon className="text-gray-700 w-full h-full" />,
  },
];

/* Where a notification came from, in the product's own words, and the page
   that holds it. The record carries no sender (`from` is always "INTERNAL"),
   so the source is the area of the product that raised it. `adminOnly` pages
   are only linked for administrators, so nobody is sent to a locked screen. */
export const notificationSources: Record<
  string,
  { label: string; to?: string; adminOnly?: boolean; page?: string }
> = {
  sms: { label: 'SMS', to: '/inbox', page: 'Inbox' },
  /* `tab=fax` opens the Inbox on its Fax tab (pages/inbox/index.tsx). */
  fax_received: { label: 'Fax', to: '/inbox?tab=fax', page: 'Inbox' },
  voicemail: { label: 'Voicemail', to: '/phone', page: 'Phone' },
  voicemailgroup: { label: 'Group voicemail', to: '/phone', page: 'Phone' },
  missedcall: { label: 'Missed call', to: '/phone', page: 'Phone' },
  campaign_callback_scheduled: { label: 'Campaign callback', to: '/calendar', page: 'Calendar' },
  calendar_task: { label: 'Calendar', to: '/calendar', page: 'Calendar' },
  event_reminder: { label: 'Calendar', to: '/calendar', page: 'Calendar' },
  event_task_reminder: { label: 'Calendar', to: '/calendar', page: 'Calendar' },
  meeting_invite: { label: 'Meetings', to: '/video', page: 'Meetings' },
  meeting_update: { label: 'Meetings', to: '/video', page: 'Meetings' },
  meeting_delete: { label: 'Meetings', to: '/video', page: 'Meetings' },
  meeting_cancel: { label: 'Meetings', to: '/video', page: 'Meetings' },
  meeting_reminder: { label: 'Meetings', to: '/video', page: 'Meetings' },
  payment_event_socket: { label: 'Billing', to: '/admin-settings/billing', adminOnly: true, page: 'Billing' },
  did_purchase: { label: 'Numbers', to: '/admin-settings/numbers/all', adminOnly: true, page: 'Numbers' },
  change_plan_request: { label: 'Plan', to: '/admin-settings/billing', adminOnly: true, page: 'Billing' },
  account_invitation: { label: 'Invitation' },
  new_campaign: { label: 'Campaigns', to: '/campaign', page: 'Campaigns' },
  department_create: { label: 'Groups', to: '/directory?view=groups', page: 'Groups' },
  call_queue_create: { label: 'Call queues', to: '/admin-settings/phone/queues', adminOnly: true, page: 'Call queues' },
};
