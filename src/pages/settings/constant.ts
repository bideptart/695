export const NOTIFICATION_SETTINGS_INITIAL = {
  notification_settings: {
    voicemail: {
      email: false,
      socket: false,
      sms: false,
      push: false,
    },
    missed: {
      email: false,
      socket: false,
      sms: false,
      push: false,
    },
    sms: {
      email: false,
      socket: false,
      sms: false,
      push: false,
    },
    forgot_password: {
      email: true,
      socket: false,
      sms: true,
      push: false,
    },
  },
};

export const NOTIFICATION_SETTINGS_BREADCRUM = [{ label: 'Settings' }, { label: 'Notification' }];

/* THE ONE PLACE THAT SAYS WHAT REALLY DELIVERS.
 *
 * The page saves four channels for three events, and for a long time nothing
 * read them. The server now has one reader (default-api helpers/personNotify)
 * and three senders - voicemail (VoicemailProcess), missed calls (the CDR
 * ingester posts /api/internal/missed-call) and text arrival (getInboundSms).
 * They ship as staged patches; the owner applies them. Until that moment the
 * page must not claim more than is true, so each event x channel carries one
 * of:
 *
 *   'live'    the server reads this toggle today and delivers this way
 *   'staged'  the server update that reads it is written and proven on a copy,
 *             not yet applied - the toggle is saved and takes effect the moment
 *             it is
 *   'never'   nothing delivers this way; the toggle is saved and ignored
 *
 * When the owner applies the patches, flip 'staged' to 'live' HERE (one word per
 * cell) and nothing else on the page needs to change. Do not flip it before
 * `pm2 logs default-api | grep -E "voicemail-process|missed-call|SMS_NOTIFY"`
 * shows the new "sent=" lines.
 *
 * Why push is 'never': notification-api sends to the first FCM token on the
 * person, and on 15 Sep 2026 all 105 rows in devices_securities had an empty
 * token - no mobile app has ever registered for alerts. The plumbing is in the
 * same patches; the word changes to 'staged'/'live' when a device with a token
 * exists. Why sms is 'never' for the SMS event: the page keeps that toggle
 * disabled (nobody wants a text about a text). */
export type NotificationDelivery = 'live' | 'staged' | 'never';

export const NOTIFICATION_DELIVERY: Record<
  'voicemail' | 'missed' | 'sms',
  Record<'email' | 'socket' | 'sms' | 'push', NotificationDelivery>
> = {
  voicemail: { email: 'staged', socket: 'staged', sms: 'staged', push: 'never' },
  missed: { email: 'staged', socket: 'staged', sms: 'staged', push: 'never' },
  sms: { email: 'staged', socket: 'staged', sms: 'never', push: 'never' },
};

/* One line of wording per state, shown as a small badge in each channel box. */
export const NOTIFICATION_DELIVERY_LABEL: Record<NotificationDelivery, { badge: string; hint: string }> = {
  live: { badge: 'Live', hint: 'Delivers now, by this switch.' },
  staged: {
    badge: 'Switching on',
    hint: 'Applies as soon as the server update is applied. Your choice is saved.',
  },
  never: { badge: 'Not available', hint: 'Nothing delivers this way yet. Your choice is saved and ignored.' },
};

/* The line above the cards: computed from the map so it can never disagree with
   the badges. */
export const notificationDeliverySummary = (): string => {
  const cells = Object.values(NOTIFICATION_DELIVERY).flatMap((byChannel) => Object.values(byChannel));
  const live = cells.filter((s) => s === 'live').length;
  const staged = cells.filter((s) => s === 'staged').length;
  const never = cells.filter((s) => s === 'never').length;
  if (staged === 0 && never === 0) return 'Every channel below delivers now.';
  if (live === 0 && staged > 0) {
    return `Your choices are saved. E-mail, in-app and text alerts switch on as soon as the server update is applied; ${
      never === 1 ? 'one channel is' : 'the channels marked "Not available" are'
    } not delivered yet.`;
  }
  return `${live} of ${cells.length} channels deliver now; ${staged} switch on with the next server update; ${never} are not available yet.`;
};

/* Each channel gets a plain description. "Web Alert" and "Mobile Alert" are the
   stored names and say nothing about where the alert actually appears, which
   leaves someone guessing which one reaches them when they are away from a desk. */
/* All four hints are written to the same short length (25-30 characters) so
   that each fits on ONE line in a four-across row and the boxes sit level.
   They used to run from 34 to 54 characters, so two boxes were a line taller
   than the others. "Charged per message" has come off the SMS hint to make it
   fit: the charge is still stated, on the note that appears under the field
   the moment SMS is switched on, which is where it is read. */
export const NOTIFICATION_SETTINGS_LIST = [
  { label: 'Email', value: 'email', hint: 'Sent to your account e-mail.' },
  { label: 'Web Alert', value: 'socket', hint: 'Shown while this site is open.' },
  { label: 'SMS', value: 'sms', hint: 'Texted to the number below.' },
  { label: 'Mobile Alert', value: 'push', hint: 'Pushed to the mobile app.' },
];

export const NOTIFICATION_TYPES_LIST = [
  {
    id: 1,
    name: 'Voicemail Notifications',
    description: 'When somebody leaves you a voicemail.',
    value: 'voicemail',
    settingsType: NOTIFICATION_SETTINGS_LIST,
    /* A real voicemail icon. This was `w-4 h-4 border border-primary
       rounded-full` - a 16px hollow ring, which is exactly an unselected radio
       button, so each section looked like one option in a list you pick from
       and the ring looked clickable. Same fault, and same fix, as the rule dots
       on My Phone. */
    iconType: 'icon',
    iconName: 'VoicemailLineIcon',
    iconClass: 'h-5 w-5 text-primary',
  },
  {
    id: 2,
    name: 'Missed Calls Notifications',
    description: 'When a call rings you and nobody answers it.',
    value: 'missed',
    settingsType: NOTIFICATION_SETTINGS_LIST,
    iconType: 'icon',
    iconName: 'MissedCallStrokeIcon',
    iconClass: 'h-5 w-5 text-red-500',
  },
  {
    id: 3,
    name: 'SMS Notifications',
    description: 'When a text message arrives on one of your numbers.',
    value: 'sms',
    settingsType: NOTIFICATION_SETTINGS_LIST,
    iconType: 'icon',
    iconName: 'MessageStrokIcon',
    iconClass: 'h-5 w-5 text-green-500',
  },
] as const;
