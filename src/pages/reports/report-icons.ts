import {
  Activity,
  CalendarClock,
  CalendarDays,
  ChartColumnIncreasing,
  Disc,
  History,
  ListOrdered,
  MessageSquareText,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  Target,
  TreePalm,
  UserRoundCheck,
  UsersRound,
  Voicemail,
  type LucideIcon,
} from 'lucide-react';

/* The picture each report shows beside its title: the same one it has in the
   Reports sidebar (reports/sidebar/index.tsx), so the header and the rail
   agree. Keyed by route; pages not listed show no picture. */
export const REPORT_ICONS: Record<string, LucideIcon> = {
  '/reports/call-history': History,
  '/reports/local-call-list': PhoneCall,
  '/reports/outbound': PhoneOutgoing,
  '/reports/inbound': PhoneIncoming,
  '/reports/voicemail': Voicemail,
  '/reports/call-recording': Disc,
  '/reports/call-volume': ChartColumnIncreasing,
  '/reports/activity': Activity,
  '/reports/agent-reports': UserRoundCheck,
  '/reports/workforce/schedules': CalendarDays,
  '/reports/workforce/adherence': Target,
  '/reports/workforce/time-off': TreePalm,
  '/reports/workforce/coverage': UsersRound,
  '/reports/scheduled': CalendarClock,
  '/reports/sms-log': MessageSquareText,
  '/reports/queue': ListOrdered,
};

export const reportIconFor = (pathname: string): LucideIcon | undefined =>
  REPORT_ICONS[pathname.replace(/\/+$/, '')];
