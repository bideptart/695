/* The one list of company settings sections.
 *
 * The router builds its child routes from this, and the sub-navigation builds
 * its links from it, so a section cannot exist in one and be missing from the
 * other. Adding a section means adding one row here and one route.
 *
 * `path` is relative to /admin-settings/company — the layout links there and
 * the router mounts the sections there, so the two cannot drift apart.
 */

export interface CompanySection {
  path: string;
  label: string;
}

export const COMPANY_SECTIONS: CompanySection[] = [
  { path: 'phone-rules', label: 'Phone rules' },
  { path: 'greetings', label: 'Greetings' },
  /* Back by owner decision 21 Sep 2026: the only screen that sets company ring time. */
  { path: 'voicemail', label: 'Ringing & voicemail' },
  { path: 'emergency-address', label: 'Emergency address' },
  { path: 'holidays', label: 'Holidays' },
  /* Back by owner decision 21 Sep 2026: the only writer of international_calling. */
  { path: 'calling', label: 'Calling' },
  { path: 'messaging', label: 'Messaging' },
  { path: 'policies', label: 'Policies' },
  /* What an agent picks when stepping away from the queues; soft allowances. */
  { path: 'break-reasons', label: 'Break reasons' },
  /* Whether agents may change their own duty, or their supervisor sets it. */
  { path: 'duty-policy', label: 'Duty policy' },
  /* The four preview-dialer timers a new campaign starts with; contact_retry
     is company-only. Read by the campaign form and the agent's dialer. */
  { path: 'campaign-timers', label: 'Campaign timers' },
  /* Queue metric alerts: who is told when a queue is in trouble. */
  { path: 'alerts', label: 'Alerts' },
  { path: 'security', label: 'Security' },
  /* Extra details on a person's record - Employee ID, Start date and the like.
     This screen defines the SHAPE; an admin fills the values in on each person.
     It existed unreachable from 5 Sep to 19 Sep: the page was written and never
     added here or to the router, so nobody could open it even by typing the URL.
     The header of this file says a section needs a row here AND a route; that
     rule is why it was findable at all. */
  { path: 'profile-fields', label: 'Profile fields' },
  /* C12. The business name outbound calls present. Saved here; not yet put on
     a call — the switch half is packaged in backend-patches/fs-xml-api/
     c12-caller-id-name/ and has never been installed. The screen says so. */
  { path: 'caller-id-name', label: 'Caller ID name' },
  /* Who changed which rule, and what it was before (audit row 9.10). */
  { path: 'change-log', label: 'Change log' },
  /* Company-wide handset rules (admin password, self setup). The list of
     handsets is a separate screen, Company › Desk phones. */
  { path: 'desk-phone-settings', label: 'Desk phones' },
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
