import {api, unwrap} from './client';

/* Every path here was read from the web console's own route table
   (src/services/api/routes.tsx in the web repository), not guessed. Where the
   handset needs something the console does not have an endpoint for, that is
   said plainly in the comment rather than papered over with an invented URL. */

export interface CallLogRow {
  uuid?: string;
  direction?: string;
  caller_id_number?: string;
  caller_id_name?: string;
  destination_number?: string;
  start_stamp?: string;
  duration?: number;
  billsec?: number;
  hangup_cause?: string;
  recording_url?: string;
  [key: string]: unknown;
}

export interface SmsThread {
  uuid?: string;
  did?: string;
  contact_number?: string;
  contact_name?: string;
  last_message?: string;
  last_message_at?: string;
  unread?: number;
  [key: string]: unknown;
}

export interface SmsMessage {
  uuid?: string;
  body?: string;
  direction?: 'inbound' | 'outbound' | string;
  created_at?: string;
  from_number?: string;
  to_number?: string;
  [key: string]: unknown;
}

export interface VoicemailRow {
  uuid?: string;
  caller_id_number?: string;
  caller_id_name?: string;
  created_at?: string;
  duration?: number;
  listened?: boolean;
  transcription?: string;
  audio_url?: string;
  [key: string]: unknown;
}

export interface ContactRow {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  phone?: string;
  phones?: Array<{number?: string; type?: string}>;
  email?: string;
  extension?: string;
  [key: string]: unknown;
}

const asArray = <T,>(v: any): T[] => {
  if (Array.isArray(v)) {
    return v as T[];
  }
  if (Array.isArray(v?.rows)) {
    return v.rows as T[];
  }
  if (Array.isArray(v?.data)) {
    return v.data as T[];
  }
  if (Array.isArray(v?.list)) {
    return v.list as T[];
  }
  return [];
};

/* Recents ------------------------------------------------------------------ */

export async function fetchCallLogs(domain: string, limit = 50): Promise<CallLogRow[]> {
  const {data} = await api.post('/api/tenant/xml/call-logs', {domain, limit, page: 1});
  return asArray<CallLogRow>(unwrap(data));
}

/* Messages ----------------------------------------------------------------- */

export async function fetchSmsThreads(limit = 50): Promise<SmsThread[]> {
  const {data} = await api.post('/api/v1/sms/list', {limit, page: 1});
  return asArray<SmsThread>(unwrap(data));
}

export async function fetchSmsNumbers(): Promise<Array<{did?: string}>> {
  const {data} = await api.get('/api/v1/sms/did-list');
  return asArray<{did?: string}>(unwrap(data));
}

export async function sendSms(from: string, to: string, body: string): Promise<void> {
  await api.post('/api/v1/sms/send', {from, to, message: body, body});
}

/* Voicemail ---------------------------------------------------------------- */

/* One endpoint takes an action name rather than there being a route per verb.
   `list` is the read; `delete` and `mark_read` are the writes. */
export async function fetchVoicemail(domain: string, extension: string): Promise<VoicemailRow[]> {
  const {data} = await api.post('/api/tenant/voicemail/action', {
    action: 'list',
    domain,
    extension,
  });
  return asArray<VoicemailRow>(unwrap(data));
}

export async function voicemailAction(
  action: 'delete' | 'mark_read',
  domain: string,
  extension: string,
  uuid: string,
): Promise<void> {
  await api.post('/api/tenant/voicemail/action', {action, domain, extension, uuid});
}

/* Contacts and directory --------------------------------------------------- */

export async function fetchContacts(limit = 200): Promise<ContactRow[]> {
  const {data} = await api.post('/api/contact/list', {limit, page: 1});
  return asArray<ContactRow>(unwrap(data));
}

export async function fetchColleagues(limit = 200): Promise<ContactRow[]> {
  const {data} = await api.post('/api/user/list', {limit, page: 1});
  return asArray<ContactRow>(unwrap(data));
}

/* Me ----------------------------------------------------------------------- */

export async function updateStatus(status: string): Promise<void> {
  await api.post('/api/user/update-status', {status});
}
