import { useQuery } from '@tanstack/react-query';
import { analyticsCapabilities, resultOf } from '@/services/api/analytics-api';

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
] as const;

export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export const useAnalyticsCapabilities = () => {
  const { data, isFetched } = useQuery({
    queryKey: ['analyticsCapabilities'],
    queryFn: async () => {
      try {
        const result = resultOf<Record<string, boolean>>(await analyticsCapabilities());
        return result && typeof result === 'object' ? result : {};
      } catch {
        return {};
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const map = data || {};
  return {
    ready: isFetched,
    has: (key: string) => map[key] === true,
    map,
  };
};
