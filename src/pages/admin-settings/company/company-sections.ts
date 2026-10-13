/* The one list of company settings sections.
 *
 * The router builds its child routes from this, and the sub-navigation builds
 * its links from it, so a section cannot exist in one and be missing from the
 * other. Adding a section means adding one row here and one route.
 *
 * `path` is relative to /admin-settings/company — the layout links there and
 * the router mounts the sections there, so the two cannot drift apart.
 */

/* The three areas the sections are grouped under (owner's Company Rules
   prototype, 12 Oct 2026): a small switcher on top, and only that area's tabs
   below it, so seventeen tabs never have to share one row. */
export type CompanyArea = 'calls' | 'centre' | 'admin';

export const COMPANY_AREAS: { id: CompanyArea; label: string }[] = [
  { id: 'calls', label: 'Calls & communication' },
  { id: 'centre', label: 'Contact centre' },
  { id: 'admin', label: 'Administration' },
];

/* One searchable setting inside a section. `id` is the `data-setting`
   attribute on the block that holds it, so the settings search can scroll to
   it and flash it. */
export interface CompanySetting {
  id: string;
  label: string;
  keywords?: string;
}

export interface CompanySection {
  path: string;
  /** The section's name: its crumb and the heading over its content. */
  label: string;
  /** The tab's own, shorter wording. */
  short: string;
  area: CompanyArea;
  /** The sentence under the heading. */
  desc: string;
  /** Nothing on a call or in the app reads it yet; the tab says "Soon". */
  soon?: boolean;
  settings: CompanySetting[];
}

export const COMPANY_SECTIONS: CompanySection[] = [
  {
    path: 'phone-rules',
    label: 'Phone rules',
    short: 'Phone Rules',
    area: 'calls',
    desc: 'The rules everybody starts with: where the company works, when it is open, what is recorded and which number people see.',
    settings: [
      {
        id: 'location',
        label: 'Company location, country and time zone',
        keywords: 'timezone clock where company works',
      },
      {
        id: 'hours',
        label: 'Opening hours',
        keywords: 'schedule open closed 24 hours weekdays closed-hours destination',
      },
      { id: 'recording', label: 'Call recording', keywords: 'record automatic manual notice' },
      {
        id: 'transcription',
        label: 'Transcription',
        keywords: 'write calls out as text transcript',
      },
      {
        id: 'monitoring',
        label: 'Call monitoring',
        keywords: 'sentiment recap follow-ups topics transcripts',
      },
      {
        id: 'caller-id',
        label: 'Outbound caller ID (the number people see)',
        keywords: 'prefix suffix number display',
      },
      {
        id: 'voicemail',
        label: 'Voicemail card',
        keywords: 'email copy voicemail to text pin message length',
      },
      {
        id: 'supervision',
        label: 'Call supervision policy',
        keywords: 'monitor whisper barge takeover announce supervisor conference',
      },
    ],
  },
  {
    path: 'greetings',
    label: 'Greetings',
    short: 'Greetings',
    area: 'calls',
    desc: 'The recordings a caller hears. Each recording is off until you turn it on and choose a recording.',
    settings: [
      { id: 'greeting-welcome', label: 'Welcome message', keywords: 'recording greeting answered' },
      { id: 'greeting-hold', label: 'On-hold music', keywords: 'recording hold music' },
      { id: 'greeting-voicemail', label: 'Voicemail message', keywords: 'recording greeting beep' },
      { id: 'greeting-ringback', label: 'Ringback tone', keywords: 'recording ringing' },
    ],
  },
  /* Back by owner decision 21 Sep 2026: the only screen that sets company ring time. */
  {
    path: 'voicemail',
    label: 'Ringing & voicemail',
    short: 'Ringing & Voicemail',
    area: 'calls',
    desc: 'How long phones ring before a call moves on, who the setting applies to, and the voicemail options.',
    settings: [
      {
        id: 'ring-time',
        label: 'Default ring time',
        keywords: 'seconds rings voicemail drop call',
      },
      {
        id: 'ring-apply',
        label: 'Use ring time for people added from now on',
        keywords: 'new users existing users',
      },
      {
        id: 'ring-diagnostics',
        label: 'Show numbers that would drop a call',
        keywords: 'diagnostics numbers voicemail',
      },
    ],
  },
  {
    path: 'emergency-address',
    label: 'Emergency address (E911)',
    short: 'E911',
    area: 'calls',
    desc: 'The street address and callback number kept on record for emergency responders.',
    settings: [
      {
        id: 'e911-address',
        label: 'Emergency address (E911)',
        keywords: 'street city postal callback number 911 999 responders safety',
      },
    ],
  },
  {
    path: 'holidays',
    label: 'Holidays',
    short: 'Holidays',
    area: 'calls',
    desc: 'Days your company is closed. On a holiday the company is treated as closed, so calls follow the closed-hours behaviour.',
    settings: [
      {
        id: 'holidays',
        label: 'Company holidays',
        keywords: 'public holidays closed days add country year copy lines',
      },
    ],
  },
  /* Back by owner decision 21 Sep 2026: the only writer of international_calling. */
  {
    path: 'calling',
    label: 'Calling',
    short: 'Calling',
    area: 'calls',
    desc: 'Which countries your team can call, caller-ID options and call transfers. The main protection against costly or fraudulent calls.',
    settings: [
      {
        id: 'calling-countries',
        label: 'Calling other countries',
        keywords: 'international restrict allow list countries fraud',
      },
      {
        id: 'calling-cid',
        label: 'Outbound caller ID options',
        keywords: 'office number hide unknown anonymous',
      },
      {
        id: 'calling-transfer',
        label: 'Transferring a call outside the company',
        keywords: 'external transfer international both legs',
      },
      {
        id: 'calling-outbound-transfer',
        label: 'Transferring a call your team made',
        keywords: 'outbound transfer',
      },
      {
        id: 'calling-ivr',
        label: 'Sending a caller out of a phone menu',
        keywords: 'ivr menu forward outside number domestic',
      },
    ],
  },
  {
    path: 'messaging',
    label: 'Messaging',
    short: 'Messaging',
    area: 'calls',
    desc: 'Company SMS and MMS rules.',
    settings: [
      {
        id: 'sms-allow',
        label: 'Allow SMS and MMS',
        keywords: 'texting inbound outbound customers text messages',
      },
      {
        id: 'sms-unregistered',
        label: 'Allow texting from unregistered US numbers',
        keywords: '10dlc brand campaign registration us only',
      },
      {
        id: 'sms-help',
        label: 'HELP reply (auto-reply when someone texts HELP)',
        keywords: 'help message template segments stop opt out',
      },
    ],
  },
  {
    path: 'policies',
    label: 'Policies',
    short: 'Policies',
    area: 'calls',
    desc: 'Company-wide language, voicemail, recording, retention and dialling rules. The compliance centre.',
    settings: [
      {
        id: 'pol-language',
        label: 'Default language and default country',
        keywords: 'prompt language ivr voices number search',
      },
      {
        id: 'pol-access',
        label: 'Who may listen to call recordings',
        keywords: 'play own calls admins',
      },
      {
        id: 'pol-voicemail',
        label: 'Voicemail policy',
        keywords: 'minimum pin length maximum message minutes new people',
      },
      {
        id: 'pol-notice',
        label: 'Call recording notice',
        keywords: 'announce recording consent wording one-party two-party',
      },
      {
        id: 'pol-retention',
        label: 'Data retention',
        keywords: 'keep delete recordings voicemail days legal hold',
      },
      {
        id: 'pol-intl',
        label: 'International calling for new users',
        keywords: 'blocked allowed dial abroad default',
      },
    ],
  },
  /* What an agent picks when stepping away from the queues; soft allowances. */
  {
    path: 'break-reasons',
    label: 'Break reasons',
    short: 'Break Reasons',
    area: 'centre',
    desc: 'Activity codes agents can pick when off a call, and how long a dropped connection is tolerated.',
    settings: [
      {
        id: 'activity-codes',
        label: 'Activity codes (Break, Lunch, Busy, Training…)',
        keywords: 'break reasons allowance paid work agent may pick off-queue',
      },
      {
        id: 'lost-connection',
        label: 'Lost connection — grace before sign-out',
        keywords: 'seconds browser disconnect signed out',
      },
    ],
  },
  /* Whether agents may change their own duty, or their supervisor sets it. */
  {
    path: 'duty-policy',
    label: 'Duty policy',
    short: 'Duty',
    area: 'centre',
    desc: 'Who may set an agent’s duty — on duty (ready for queue calls) or off duty.',
    settings: [
      {
        id: 'duty-agents',
        label: 'Agents may change their own duty',
        keywords: 'on duty off duty agent',
      },
      {
        id: 'duty-supervisors',
        label: 'Supervisors may change an agent’s duty',
        keywords: 'supervisor',
      },
      {
        id: 'duty-signout',
        label: 'Sign out an idle agent',
        keywords: 'browser gone idle sign out',
      },
    ],
  },
  /* The four preview-dialer timers a new campaign starts with; contact_retry
     is company-only. Read by the campaign form and the agent's dialer. */
  {
    path: 'campaign-timers',
    label: 'Campaign timers',
    short: 'Campaigns',
    area: 'centre',
    desc: 'Defaults every new campaign starts with, a company-wide lead check, and guard rails every campaign is held to.',
    settings: [
      {
        id: 'camp-defaults',
        label: 'Defaults for new campaigns',
        keywords: 'preview time wrap-up wait after call',
      },
      {
        id: 'camp-company',
        label: 'Check for leads every (seconds)',
        keywords: 'polling lead interval company-wide',
      },
      {
        id: 'camp-limits',
        label: 'Campaign limits',
        keywords:
          'line ceiling lines all campaigns calls to one person per day per week guard rails',
      },
    ],
  },
  /* Queue metric alerts: who is told when a queue is in trouble. */
  {
    path: 'alerts',
    label: 'Alerts',
    short: 'Alerts',
    area: 'centre',
    desc: 'Who is told when a queue is in trouble.',
    settings: [
      {
        id: 'alert-rules',
        label: 'Alert rules',
        keywords: 'queue wait time service level abandon rate recipients',
      },
      { id: 'recent-alerts', label: 'Recent alerts', keywords: 'fired history refresh' },
    ],
  },
  {
    path: 'security',
    label: 'Security',
    short: 'Security',
    area: 'admin',
    desc: 'Sign-in rules for everyone in the company. A weak rule here exposes call logs, recordings, transcripts and billing.',
    settings: [
      {
        id: 'sec-mfa',
        label: 'Require multi-factor authentication',
        keywords: 'mfa 2fa emailed code exception trusted device',
      },
      { id: 'sec-idle', label: 'Idle timeout', keywords: 'sign people out inactive' },
      {
        id: 'sec-ip',
        label: 'IP allowlist / blocklist',
        keywords: 'network cidr emergency bypass lockout',
      },
      {
        id: 'sec-sso',
        label: 'Single sign-on (SAML)',
        keywords: 'saml sso identity provider okta azure',
      },
    ],
  },
  /* Extra details on a person's record - Employee ID, Start date and the like.
     This screen defines the SHAPE; an admin fills the values in on each person.
     It existed unreachable from 5 Sep to 19 Sep: the page was written and never
     added here or to the router, so nobody could open it even by typing the URL.
     The header of this file says a section needs a row here AND a route; that
     rule is why it was findable at all. */
  {
    path: 'profile-fields',
    label: 'Profile fields',
    short: 'Profile Fields',
    area: 'admin',
    desc: 'Extra details kept on each person, beyond the standard name, extension and role.',
    settings: [
      {
        id: 'profile-fields',
        label: 'Profile fields (extra details on each person)',
        keywords: 'employee id custom fields',
      },
    ],
  },
  /* C12. The business name outbound calls present. Saved here; not yet put on
     a call — the switch half is packaged in backend-patches/fs-xml-api/
     c12-caller-id-name/ and has never been installed. The screen says so. */
  {
    path: 'caller-id-name',
    label: 'Caller ID name',
    short: 'Caller ID',
    area: 'admin',
    desc: 'The business name sent on outbound calls.',
    settings: [
      {
        id: 'cid-name',
        label: 'Caller ID name (business name sent with calls)',
        keywords: 'cnam name outbound display 15 characters',
      },
    ],
  },
  /* Who changed which rule, and what it was before (audit row 9.10). */
  {
    path: 'change-log',
    label: 'Change log',
    short: 'Change Log',
    area: 'admin',
    desc: 'Change and propagation log — what changed, and whether each product received it.',
    settings: [
      {
        id: 'delivery',
        label: 'Delivery status per product',
        keywords: 'propagation delivered pending failed',
      },
      {
        id: 'history',
        label: 'Configuration history',
        keywords: 'audit who changed what export filter',
      },
    ],
  },
  /* Company-wide handset rules (admin password, self setup). The list of
     handsets is a separate screen, Company › Desk phones. */
  {
    path: 'desk-phone-settings',
    label: 'Desk phones',
    short: 'Desk Phones',
    area: 'admin',
    desc: 'Rules for every handset in the company.',
    settings: [
      {
        id: 'desk-password',
        label: 'Handset admin password',
        keywords: 'generate password factory reset handsets',
      },
      {
        id: 'desk-self',
        label: 'Self setup — people may set up their own desk phone',
        keywords: 'my phone provisioning',
      },
      {
        id: 'desk-list',
        label: 'Phone list and device status',
        keywords: 'handsets yealink poly online offline',
      },
    ],
  },
];

/* Where /admin-settings/company/rules-era links and the bare /company path
   should land. Kept as a constant so the redirects and the router agree. */
export const COMPANY_DEFAULT_SECTION = 'phone-rules';

/* The address of the phone rules section.
 *
 * The sidebar's "Company Rules" entry, the summary card's Edit button and the
 * setup guide's "Call handling" step all pointed at Policies, which holds
 * recording consent and data retention — not the hours, ring time and voicemail
 * those three describe. Anyone following them landed on the wrong screen. They
 * now share this one constant, so a future move cannot separate them again. */
/* The address this whole area hangs off. Exported so the layout, the trail and
   the section buttons all measure from the same string. */
export const COMPANY_ROOT = '/admin-settings/company';

export const COMPANY_RULES_PATH = `${COMPANY_ROOT}/${COMPANY_DEFAULT_SECTION}`;
