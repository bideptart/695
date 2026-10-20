import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useMyFaxLines } from '@/hooks/use-my-fax-lines';
import { passesFeatureGate, type FeatureGuard } from '@/lib/feature-gate';
import { ROLE_REACH, isSystemRole } from '@/lib/role-model';
import { myCoachingTeams } from '@/services/api';
import { useAnalyticsCapabilities } from './capabilities';
import {
  ANALYTICS_ITEMS,
  PRODUCTS,
  accessFor,
  type AccessLevel,
  type AnalyticsItem,
  type ProductKey,
  type Reach,
} from './nav';

/**
 * Who may see what in Analytics.
 *
 * Three questions, in this order, for every page:
 *  1. Does the company have the product (Business Phone, Contact centre, Captain)?
 *  2. Does the role reach the page at all (the access table in nav.ts)?
 *  3. Does the person hold the plan feature or permission the page needs?
 *
 * A page whose exact server report is not installed yet is still listed: it
 * shows what today's sources hold and says which figures wait for the report.
 *
 * Every key below is one the app already reads elsewhere, through the same
 * `passesFeatureGate` the routes use, so a menu row and its route cannot
 * disagree. The client only decides what to show; the server scopes the data.
 */

const GUARDS: Record<string, FeatureGuard | FeatureGuard[]> = {
  /* Contact centre is sold as queues and/or the outbound dialler. */
  'product.cc': [{ feature: 'phone_system_action.access.QUEUE' }, { feature: 'campaign.IS_SHOW' }],
  'product.captain': { feature: 'ai.IS_SHOW' },
  reports: { feature: 'reports.IS_SHOW', permission: 'reports.IS_SHOW' },
  sms: { feature: 'reports.IS_SHOW', permission: 'reports.action.sms' },
  monitoring: { permission: 'monitoring.action.view' },
  video: { feature: 'video.IS_SHOW', permission: 'video.action.view' },
  queue: { feature: 'phone_system_action.access.QUEUE', permission: 'phone_system_action.action.view' },
  campaign: { feature: 'campaign.IS_SHOW', permission: 'campaign.action.view' },
  ivr: { feature: 'phone_system_action.access.IVR', permission: 'phone_system_action.action.view' },
  inbox: { permission: 'omni_channel.action.view' },
};

export const reachForRole = (role: unknown): Reach => {
  const key = String(role || '').toUpperCase();
  return isSystemRole(key) ? (ROLE_REACH[key] as Reach) : 'self';
};

export const useAnalyticsAccess = () => {
  const { features, companyFeatures, IS_ADMIN, user_info } = useCompanyFeatures();
  const { hasFaxLine } = useMyFaxLines();
  const caps = useAnalyticsCapabilities();
  const reach = reachForRole(user_info?.role);

  const trees = useMemo(() => ({ features, companyFeatures, IS_ADMIN }), [features, companyFeatures, IS_ADMIN]);

  /* Coaching is open to anyone named a coach; everyone else does not see it. */
  const { data: coachTeams } = useQuery({
    queryKey: ['myCoachingTeams'],
    queryFn: myCoachingTeams,
    staleTime: 5 * 60 * 1000,
    enabled: reach !== 'company',
  });
  const isCoach = useMemo(() => {
    /* /coaching-team/mine answers { coaching: [teams I coach], training: [teams I am in] };
       older shapes were a plain list or { rows }. Only teams the person COACHES count. */
    const result = (coachTeams as any)?.data?.data?.result;
    const list = Array.isArray(result?.coaching)
      ? result.coaching
      : Array.isArray(result)
        ? result
        : Array.isArray(result?.rows)
          ? result.rows
          : [];
    return list.length > 0;
  }, [coachTeams]);

  const passes = (gate?: string): boolean => {
    if (!gate) return true;
    if (gate === 'product.phone') return true;
    /* Managers read the fax log of the people they look after; an agent needs a line of their own. */
    if (gate === 'fax') return reach !== 'self' || hasFaxLine || passesFeatureGate({ permission: 'messages.action.send_fax' }, trees);
    if (gate === 'coach') return IS_ADMIN || reach !== 'self' || isCoach;
    const guard = GUARDS[gate];
    if (!guard) return false;
    return Array.isArray(guard) ? guard.some((g) => passesFeatureGate(g, trees)) : passesFeatureGate(guard, trees);
  };

  const productOn = (product?: ProductKey): boolean => {
    if (!product) return true;
    const p = PRODUCTS.find((x) => x.key === product);
    return passes(p?.gate);
  };

  /** The level this person has on a page, after product, role, gate and backend. */
  const levelOf = (item: AnalyticsItem | undefined): AccessLevel => {
    if (!item) return 'none';
    if (item.planned) return 'none';
    if (!productOn(item.product)) return 'none';
    const level = accessFor(item, reach);
    if (level === 'none') return 'none';
    if (!passes(item.gate)) return 'none';
    return level;
  };

  /* Pages opened from another page (an editor) are not listed in the Library or the search. */
  const visibleItems = ANALYTICS_ITEMS.filter((item) => !item.hidden && levelOf(item) !== 'none');

  return {
    reach,
    isAgent: reach === 'self',
    isAdmin: IS_ADMIN,
    productOn,
    passes,
    levelOf,
    visibleItems,
    capsReady: caps.ready,
  };
};
