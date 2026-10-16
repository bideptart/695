import type { Dashboard, DashSection } from '../shared/analytics-store';

/**
 * The dashboards a person sees before they have saved any of their own. They
 * are built here, not stored: a widget the person cannot open is left out by
 * the caller, so each role gets the part of these that its access allows.
 */
const w = (id: string, size: 's' | 'm' | 'l') => ({ id, size });

export const DEFAULT_DASHBOARDS: Dashboard[] = [
  {
    id: 'default-phone',
    name: 'Business Phone today',
    section: 'phone',
    range: 'today',
    widgets: [w('ph-calls', 's'), w('ph-missed', 's'), w('ph-voicemail', 's'), w('ph-return', 'm'), w('ph-by-hour', 'm')],
  },
  {
    id: 'default-cc-floor',
    name: 'Contact centre floor',
    section: 'cc',
    range: 'today',
    widgets: [w('cc-waiting', 's'), w('cc-online', 's'), w('cc-callbacks', 's'), w('cc-queues', 'm'), w('cc-team', 'm')],
  },
  {
    id: 'default-cc-week',
    name: 'Contact centre this week',
    section: 'cc',
    range: '7d',
    widgets: [w('cc-sl', 's'), w('cc-abandon', 's'), w('cc-sl-trend', 'm'), w('cc-top', 'm')],
  },
  {
    id: 'default-captain',
    name: 'Captain today',
    section: 'captain',
    range: 'today',
    widgets: [w('ai-now', 's'), w('ai-today', 's'), w('ai-solved', 's')],
  },
];

export const defaultsFor = (section: DashSection) => DEFAULT_DASHBOARDS.filter((d) => d.section === section);
