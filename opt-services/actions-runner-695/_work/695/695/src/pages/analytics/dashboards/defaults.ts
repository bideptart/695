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

export const defaultDashboards = (reach: Reach): Dashboard[] => (reach === 'self' ? OWN : SCOPED);

export const defaultsFor = (reach: Reach, section: DashSection) => defaultDashboards(reach).filter((d) => d.section === section);
