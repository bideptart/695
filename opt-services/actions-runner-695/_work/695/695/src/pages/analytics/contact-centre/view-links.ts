/* The old Performance screens switch views by key (`onView('agents')`). In
   Analytics each view is a page of its own, so the keys are mapped to paths.
   A key with no page in this release maps to null and its link goes nowhere. */
const CC = '/analytics/contact-centre';

const PATHS: Record<string, string | null> = {
  agents: `${CC}/agents-live`,
  'queues-activity': `${CC}/queues-live`,
  'live-interactions': `${CC}/monitoring`,
  callbacks: `${CC}/callbacks`,
  reports: '/analytics/library',
  /* Every queue, with its figures over the chosen range. */
  'queues-performance': `${CC}/queues`,
  dashboards: null,
};

export const viewPath = (key: string): string | null => PATHS[key] ?? null;
