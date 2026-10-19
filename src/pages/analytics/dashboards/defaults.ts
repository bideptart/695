import type { Reach } from '../nav';
import type { Dashboard, DashSection } from '../shared/analytics-store';

/**
 * The dashboards a person sees before they have saved any of their own, laid
 * out as the owner-approved prototype. They are built here, not stored: a
 * widget the person cannot open is left out by the caller, so each role gets
 * the part of these that its access allows. People who see only their own
 * figures get their own set ("My phone", "My contact centre", "My Copilot").
 */
const w = (id: string, size: 's' | 'm' | 'l') => ({ id, size });

const SCOPED: Dashboard[] = [
  {
    id: 'default-phone',
    name: 'Business Phone today',
    section: 'phone',
    range: 'today',
    widgets: [
      w('ph-calls', 's'), w('ph-missed', 's'), w('ph-voicemail', 's'), w('ph-quality', 's'),
      w('ph-by-hour', 'm'), w('ph-presence', 'm'),
      w('ph-return', 'm'), w('ph-cost', 's'), w('ph-meetings', 's'),
      w('ph-sms', 's'),
    ],
  },
  {
    id: 'default-cc-floor',
    name: 'Contact centre floor',
    section: 'cc',
    range: 'today',
    widgets: [
      w('cc-waiting', 's'), w('cc-online', 's'), w('cc-callbacks', 's'), w('cc-open', 's'),
      w('cc-queues', 'm'), w('cc-team', 'm'),
      w('cc-campaigns', 'm'),
    ],
  },
  {
    id: 'default-cc-week',
    name: 'Contact centre this week',
    section: 'cc',
    range: '7d',
    widgets: [
      w('cc-offered', 's'), w('cc-sl', 's'), w('cc-abandon', 's'), w('cc-asa', 's'),
      w('cc-sl-trend', 'm'), w('cc-queuesl', 'm'),
      w('cc-top', 'l'),
    ],
  },
  {
    id: 'default-captain',
    name: 'Captain AI',
    section: 'captain',
    range: 'today',
    widgets: [
      w('ai-solved', 's'), w('ai-hand', 's'), w('ai-leads', 's'), w('ai-copilot', 's'),
      w('ai-assist', 'm'), w('ai-gaps', 'm'),
      w('ai-sent', 'l'),
    ],
  },
];

const OWN: Dashboard[] = [
  {
    id: 'default-my-phone',
    name: 'My phone',
    section: 'phone',
    range: 'today',
    widgets: [w('ph-calls', 's'), w('ph-missed', 's'), w('ph-voicemail', 's'), w('ph-sms', 's'), w('ph-return', 'm'), w('ph-latest', 'm')],
  },
  {
    id: 'default-my-cc',
    name: 'My contact centre',
    section: 'cc',
    range: 'today',
    widgets: [w('cc-waiting', 's'), w('my-calls', 's'), w('my-aht', 's'), w('cc-callbacks', 's'), w('cc-queues', 'm'), w('cc-open', 's'), w('my-trend', 'l')],
  },
  {
    id: 'default-my-copilot',
    name: 'My Copilot',
    section: 'captain',
    range: 'today',
    widgets: [w('ai-copilot', 's')],
  },
];

/* Workforce, as the prototype (v7): a live board and a weekly review for the
   whole company, one board for an office or a group manager, and "My
   schedule" for a person who sees only their own figures. */
const WF_COMPANY: Dashboard[] = [
  {
    id: 'default-wf',
    name: 'Workforce today',
    section: 'wfm',
    range: 'today',
    widgets: [
      w('wf-k-now', 's'), w('wf-k-out', 's'), w('wf-k-gap', 's'), w('wf-k-brk', 's'),
      w('wf-c-cov', 'm'), w('wf-t-out', 'm'),
      w('wf-c-brk', 'm'), w('wf-t-to', 'm'),
    ],
  },
  {
    id: 'default-wf-week',
    name: 'Workforce this week',
    section: 'wfm',
    range: '7d',
    widgets: [w('wf-k-adh', 's'), w('wf-k-conf', 's'), w('wf-k-occ', 's'), w('wf-k-brk', 's'), w('wf-c-adh', 'm'), w('wf-c-brk', 'm')],
  },
];
const WF_LOCATION: Dashboard[] = [
  {
    id: 'default-wf',
    name: 'Office workforce',
    section: 'wfm',
    range: 'today',
    widgets: [w('wf-k-now', 's'), w('wf-k-out', 's'), w('wf-k-adh', 's'), w('wf-k-brk', 's'), w('wf-t-out', 'm'), w('wf-t-to', 'm')],
  },
];
const WF_GROUP: Dashboard[] = [
  {
    id: 'default-wf',
    name: 'Team workforce',
    section: 'wfm',
    range: 'today',
    widgets: [w('wf-k-now', 's'), w('wf-k-out', 's'), w('wf-k-adh', 's'), w('wf-k-occ', 's'), w('wf-t-out', 'm'), w('wf-c-brk', 'm')],
  },
];
const WF_OWN: Dashboard[] = [
  {
    id: 'default-my-wf',
    name: 'My schedule',
    section: 'wfm',
    range: 'today',
    widgets: [w('wf-k-adh', 's'), w('wf-my-next', 's'), w('wf-my-to', 's'), w('wf-my-sched', 'l')],
  },
];

export const defaultDashboards = (reach: Reach): Dashboard[] =>
  reach === 'self'
    ? [...OWN, ...WF_OWN]
    : [...SCOPED, ...(reach === 'company' ? WF_COMPANY : reach === 'location' ? WF_LOCATION : WF_GROUP)];

export const defaultsFor = (reach: Reach, section: DashSection) => defaultDashboards(reach).filter((d) => d.section === section);
