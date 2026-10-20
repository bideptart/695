import { useQuery } from '@tanstack/react-query';
import { analyticsCapabilities, resultOf } from '@/services/api/analytics-api';
import { keepTabAnswer, readTabAnswer } from './speed';

/**
 * Which optional server reports are installed.
 *
 * Some Analytics pages need a report the server gains through a separate
 * backend release (Captain's knowledge gaps, the IVR key-press report...).
 * Rather than show an empty page or a made-up figure, the menu leaves such a
 * page out until the server says it has the report, and pages that can fall
 * back to today's sources (the latest calls) use the server's exact figures
 * as soon as they exist. A server without the capability list answers 404,
 * which simply means "none of them yet".
 */
export const CAPABILITY_KEYS = [
  'queue-series',
  'calls-summary',
  'calls-dids',
  'calls-repeat',
  'calls-quality',
  'calls-cost',
  'calls-users',
  /* Gateway v5 (apply-gateway-scope.sh): the people in the caller's reach, and deleted queues in the series. */
  'people-reach',
  'people-scope',
  'queue-series-deleted',
  'calls-list',
  'meetings-report',
  'inbox-report',
  'captain-reports',
  'captain-knowledge',
  'captain-tools',
  'captain-guardrails',
  'captain-copilot',
  'ivr-report',
  'script-answers-report',
  'analytics-targets',
  /* server/analytics-kits/CONTRACT-backend-gaps.md */
  'calls-rings',
  'coaching-notes',
  'report-schedules-person',
  'report-schedules-webhook',
  'sms-by-person',
  'calls-quality-targets',
  'captain-copilot-person',
  'monitor-sessions',
  'ai-topics',
] as const;

export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

const TAB_ANSWER = 'capabilities';

/* The answer this tab already had is where every page starts, so a page asks
   for its report at once instead of waiting for this question first. A new
   page load still asks again, beside the page's own requests (the kept answer
   counts as old), so a report installed or removed shows on the next load;
   a failed answer is never kept for the tab. */
export const capabilitiesQuery = {
  queryKey: ['analyticsCapabilities'],
  queryFn: async (): Promise<Record<string, boolean>> => {
    try {
      const result = resultOf<Record<string, boolean>>(await analyticsCapabilities());
      const map = result && typeof result === 'object' ? result : {};
      keepTabAnswer(TAB_ANSWER, map);
      return map;
    } catch {
      return {};
    }
  },
  initialData: () => readTabAnswer<Record<string, boolean>>(TAB_ANSWER)?.value,
  initialDataUpdatedAt: 0,
  staleTime: 5 * 60 * 1000,
  retry: false,
} as const;

export const useAnalyticsCapabilities = () => {
  const { data, isFetched } = useQuery(capabilitiesQuery);
  const map = data || {};
  return {
    ready: isFetched || data !== undefined,
    has: (key: string) => map[key] === true,
    map,
  };
};
