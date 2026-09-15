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
export type NotificationDelivery = 'live' | 'staged' | 'unproven' | 'never';

export const NOTIFICATION_DELIVERY: Record<
  'voicemail' | 'missed' | 'sms',
  Record<'email' | 'socket' | 'sms' | 'push', NotificationDelivery>
> = {
  /* Server patches applied and default-api reloaded 15 Sep 2026 17:15 UTC.
     E-mail and in-app are 'live': both were proven by real test messages
     through the running path. The text channel is wired and switched on in
     the same change but no text has ever been confirmed delivered, so it is
     'unproven' rather than 'live' - a badge that outlives the proof is how
     this page came to be wrong in the first place. Move it to 'live' the day
     a real text arrives, not before. */
  voicemail: { email: 'live', socket: 'live', sms: 'unproven', push: 'never' },
  missed: { email: 'live', socket: 'live', sms: 'unproven', push: 'never' },
  sms: { email: 'live', socket: 'live', sms: 'never', push: 'never' },
};

/* One line of wording per state, shown as a small badge in each channel box. */
export const NOTIFICATION_DELIVERY_LABEL: Record<NotificationDelivery, { badge: string; hint: string }> = {
  live: { badge: 'Live', hint: 'Delivers now, by this switch.' },
  staged: {
    badge: 'Switching on',
    hint: 'Applies as soon as the server update is applied. Your choice is saved.',
  },
  unproven: {
    badge: 'On, not verified',
    hint: 'Switched on, but no message has been confirmed delivered this way yet.',
  },
  never: { badge: 'Not available', hint: 'Nothing delivers this way yet. Your choice is saved and ignored.' },
};

/* The line above the cards: computed from the map so it can never disagree with
   the badges. */
export const notificationDeliverySummary = (): string => {
  const cells = Object.values(NOTIFICATION_DELIVERY).flatMap((byChannel) => Object.values(byChannel));
  const count = (state: NotificationDelivery) => cells.filter((s) => s === state).length;
  const live = count('live');
  const staged = count('staged');
  const unproven = count('unproven');
  const never = count('never');

  if (live === cells.length) return 'Every channel below delivers now.';
  if (live === 0 && staged > 0) {
    return 'Your choices are saved. E-mail, in-app and text alerts switch on as soon as the server update is applied.';
  }

  /* One sentence per state that is actually present, so the line never
     mentions a state with nothing in it. */
  const parts = [`${live} of ${cells.length} channels deliver now`];
  if (staged) parts.push(`${staged} switch on with the next server update`);
  if (unproven) parts.push(`${unproven} are switched on but not yet verified`);
  if (never) parts.push(`${never} are not available yet`);
  return `${parts.join('; ')}.`;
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
