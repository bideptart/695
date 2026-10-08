import { useMemo } from 'react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { videoTierFromRole, VIDEO_TIER_LABEL, type VideoTier } from '@/lib/video-access';

/*
 * Role-based access for the Phone page, after the phone prototype's rules
 * (phone_dialer_prototype.html: ParkService.canRetrieve/visible, vmVisible,
 * vmCanAssign, vmCanDelete). Same four tiers as the Video area, from the same
 * 695 roles: ADMIN > MANAGER / CONTACT-CENTER-ADMIN (location admin) >
 * SUB-ADMIN / SUPERVISOR (manager) > everyone else (agent).
 *
 * The prototype scopes several rules to a department, and parks a call "for"
 * a named agent. 695 has neither: a parked call carries only its slot, caller
 * and the parker's extension, and the voicemail list carries no department.
 * So, as in video-access, those scopes collapse:
 *   - park: every tier sees and picks up every parked call in the company lot
 *     (the prototype's own rule for an unassigned call in your department);
 *   - voicemail assignment: an agent may assign a voicemail to themselves or
 *     clear it; managers and above may assign it to anyone.
 *
 * Features the prototype shows with no 695 service behind them (assign a park
 * to a person, notify only that person, unread state, delete a voicemail or a
 * recording, pause recording) are not offered at all.
 *
 * This is UI gating only; the server decides what it accepts.
 */

export type PhoneTier = VideoTier;

export const PHONE_TIER_LABEL = VIDEO_TIER_LABEL;

export const phoneTierFromRole = videoTierFromRole;

type Scope = 'all' | 'own' | 'never';
type Grant = Record<PhoneTier, Scope>;
const grant = (admin: Scope, location_admin: Scope, manager: Scope, agent: Scope): Grant => ({
  admin,
  location_admin,
  manager,
  agent,
});
const EVERYONE = grant('all', 'all', 'all', 'all');

export const PHONE_PERMISSIONS = {
  'park.view': EVERYONE,
  'park.pickup': EVERYONE,
  'voicemail.view': EVERYONE,
  /* 'own' = themselves or nobody */
  'voicemail.assign': grant('all', 'all', 'all', 'own'),
} as const satisfies Record<string, Grant>;

export type PhonePermission = keyof typeof PHONE_PERMISSIONS;

/** One sentence per tier for the Ready state card. */
export const PHONE_TIER_SCOPE: Record<PhoneTier, string> = {
  admin: 'Every parked call; assign voicemails to anyone',
  location_admin: 'Every parked call; assign voicemails to anyone',
  manager: 'Every parked call; assign voicemails to anyone',
  agent: 'Every parked call; assign voicemails to yourself',
};

const idOf = (v: unknown) => String(v ?? '').trim();

export const usePhoneAccess = () => {
  const { user_info, user } = useCompanyFeatures();
  const tier = phoneTierFromRole(user_info?.role);
  const myIds = useMemo(
    () => [idOf((user as any)?.uuid), idOf(user_info?.uuid)].filter(Boolean),
    [user, user_info],
  );

  return useMemo(() => {
    /** `subject` is the user uuid the action is about ('' for nobody). */
    const can = (perm: PhonePermission, subject?: string): boolean => {
      const scope = PHONE_PERMISSIONS[perm][tier];
      if (scope === 'never') return false;
      if (scope === 'all' || subject === undefined) return true;
      const who = idOf(subject);
      return !who || myIds.includes(who);
    };
    return {
      tier,
      tierLabel: PHONE_TIER_LABEL[tier],
      scopeLabel: PHONE_TIER_SCOPE[tier],
      myIds,
      can,
    };
  }, [tier, myIds]);
};

export type PhoneAccess = ReturnType<typeof usePhoneAccess>;
