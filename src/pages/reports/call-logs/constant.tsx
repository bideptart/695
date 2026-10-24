import {
  Clock8,
  Disc,
  FileSliders,
  ListStart,
  PhoneIncoming,
  PhoneOutgoing,
  SquareActivity,
  Voicemail,
} from 'lucide-react';
export const handleStatus = (status: any) => {
  const statusClasses: any = {
    success: 'text-green-500 bg-green-50',
    answered: 'text-green-500 bg-green-50',
    failure: 'text-red-500 bg-red-50',
    cancel: 'text-red-500 bg-red-50',
    cancelled: 'text-red-500 bg-red-50',
    failed: 'text-red-500 bg-red-50',
    missed: 'text-red-500 bg-red-50',
    'user unavailable': 'text-red-500 bg-red-50',
    'user available': 'text-primary bg-primary-100',
    'user invalid destination': 'text-red-500 bg-red-50',
    'no answered': 'text-red-500 bg-red-50',
    'no answer': 'text-red-500 bg-red-50',
    'user busy': 'text-red-500 bg-red-50',
    unavailable: 'text-red-500 bg-red-50',
    voicemail: 'text-blue-500 bg-blue-50',
    'not answered': 'text-red-500 bg-red-50',
    transfer: 'text-blue-500 bg-blue-50',
    /* Stopped by the block list: red like a refusal, grey when it was
       merely filed as spam. */
    blocked: 'text-red-600 bg-red-50',
    spam: 'text-gray-600 bg-gray-100',
  };
  return statusClasses[status] || '';
};

/* Seconds of talk on a call-list row: the grouped total when the list sends
   one, else billsec ('00:00:18', '18' or 18). */
const talkSecondsOf = (row: any): number => {
  const total = Number(row?.billsectotal);
  if (Number.isFinite(total) && total > 0) return total;
  const raw = row?.billsec;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text);
  const parts = text.split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !Number.isFinite(p))) return 0;
  return parts.reduce((sum, p) => sum * 60 + p, 0);
};

/**
 * The word in a call row's Status pill. The recorder stores SUCCESS whenever
 * the switch answered the leg - an IVR, a queue or voicemail answering counts -
 * so SUCCESS alone does not mean a person talked. A voicemail reads Voicemail;
 * SUCCESS with no talk reads Missed on an incoming call and Not answered on any
 * other; every other stored status reads as before.
 */
export const callStatusLabel = (row: any): string => {
  const stored = String(row?.status || '');
  if (Number(row?.is_voicemail) === 1) return 'voicemail';
  if (stored !== 'SUCCESS') return stored.toLowerCase().replace(/_/g, ' ') || '---';
  if (talkSecondsOf(row) > 0) return 'answered';
  return String(row?.direction || '') === 'Inbound' ? 'missed' : 'not answered';
};

export const CALL_TYPE = [
  {
    label: 'Inbound',
    value: 'Inbound',
  },
  {
    label: 'Outbound',
    value: 'Outbound',
  },
  {
    label: 'Missed',
    value: 'Missed',
  },
];

export const SMS_TYPE = [
  {
    label: 'Inbound',
    value: 'Inbound',
  },
  {
    label: 'Outbound',
    value: 'Outbound',
  },
];

export const TYPE = [
  {
    label: 'Voicemail',
    value: 'voicemail',
  },
  {
    label: 'DID',
    value: 'did',
  },
  {
    label: 'Announcement',
    value: 'announcement',
  },
  {
    label: 'Extension',
    value: 'extension',
  },
  {
    label: 'IVR',
    value: 'ivr',
  },
  {
    label: 'Call Queue',
    value: 'call-queue',
  },
  {
    label: 'Group',
    value: 'department',
  },
];

export const FORWARD_TYPES_ARR = ['EXTENSION', 'DEPARTMENT', 'IVR', 'QUEUE'];

export const FORWARD_TYPES: any = {
  VOICEMAIL: 'VOICEMAIL',
  DID: 'DID',
  ANNOUNCEMENT: 'ANNOUNCEMENT',
  EXTENSION: 'EXTENSION',
  IVR: 'IVR',
  CALLQUEUE: 'CALLQUEUE',
  DEPARTMENT: 'DEPARTMENT',
};

export const STATUS_TYPE = [
  { label: 'Answered', value: 'SUCCESS' },
  { label: 'Cancel', value: 'CANCEL' },
  /* The stored value is NO_ANSWER, with an underscore - the backend matches
     `status` exactly, so the spaced version here found nothing, ever. */
  { label: 'No answer', value: 'NO_ANSWER' },
  { label: 'Unavailable', value: 'UNAVAILABLE' },
  { label: 'Voicemail', value: 'VOICEMAIL' },
  { label: 'User invalid destination', value: 'USER_INVALID_DESTINATION' },
  { label: 'Transfer', value: 'TRANSFER' },
  { label: 'Blocked', value: 'BLOCKED' },
  { label: 'Spam', value: 'SPAM' },
  // { label: 'OTHER', value: 'OTHER' },
];

export const tabList = [
  { name: 'Call History', icon: <Clock8 className="size-4 " /> },
  { name: 'Call Recording', icon: <Disc className="size-4 " /> },
  { name: 'Voicemail', icon: <Voicemail className="size-4.5" /> },
  { name: 'Call Volume', icon: <PhoneOutgoing className="size-4 " /> },
  { name: 'Queue', icon: <ListStart className="size-4 " /> },
  { name: 'Inbound', icon: <PhoneIncoming className="size-4 " /> },
  { name: 'Outbound', icon: <PhoneOutgoing className="size-4 " /> },
  { name: 'Activity', icon: <SquareActivity className="size-4 " /> },
  { name: 'Agent Reports', icon: <FileSliders className="size-4 " /> },
];
