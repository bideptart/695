import { useMemo } from 'react';
import { useCompanyFeatures } from './rbac';
import {
  campaignCan,
  campaignTierFor,
  campaignWhy,
  TIER_LABEL,
  type CampaignAbility,
  type CampaignTier,
} from '@/lib/campaign-role';

/** The Campaign area's role layer for the signed-in person. See
    lib/campaign-role.ts for the rules. */
export const useCampaignAccess = () => {
  const { features, user_info, IS_ADMIN } = useCompanyFeatures();
  const tree = features?.plan_features?.campaign;
  const role = user_info?.role;

  return useMemo(() => {
    const tier: CampaignTier = IS_ADMIN ? 'owner' : campaignTierFor(role, tree);
    const can = (key: CampaignAbility) => campaignCan(tier, key, tree, IS_ADMIN);
    /** A reason for a disabled control, or '' when it is allowed. */
    const why = (key: CampaignAbility) => (can(key) ? '' : campaignWhy(tier, key));
    return {
      tier,
      tierLabel: TIER_LABEL[tier],
      isOwner: tier === 'owner',
      isSupervisor: tier === 'supervisor',
      isAgent: tier === 'agent',
      can,
      why,
      me: {
        uuid: (user_info?.user_uuid || user_info?.uuid || '') as string,
        extension: String(user_info?.extension ?? ''),
        name: [user_info?.first_name, user_info?.last_name].filter(Boolean).join(' '),
      },
    };
  }, [IS_ADMIN, role, tree, user_info]);
};

export type CampaignAccess = ReturnType<typeof useCampaignAccess>;
