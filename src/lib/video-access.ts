import { useMemo } from 'react';
import { useCompanyFeatures } from '@/hooks/rbac';

/*
 * Role-based access for the Video/Meetings area, after the Video-Meeting
 * prototype's PERMISSIONS table (Admin > Location Admin > Manager > Agent).
 *
 * Two gates must both pass:
 *   1. the plan/role keys the app already uses (`video.action.create` etc.)
 *   2. the tier rule below
 *
 * The prototype scopes Location Admins to a location and Managers to their
 * teams. Meetings here carry neither, and the API only returns meetings the
 * signed-in user is part of, so those scopes collapse to "own" (creator or
 * host). Admins act on every meeting they can see.
 *
 * This is UI gating only: the server does not enforce video permissions yet
 * (see lib/server-enforcement-truth.ts).
 */

export type VideoTier = 'admin' | 'location_admin' | 'manager' | 'agent';

export const VIDEO_TIER_LABEL: Record<VideoTier, string> = {
  admin: 'Admin',
  location_admin: 'Location Admin',
  manager: 'Manager',
  agent: 'Agent',
};

export const VIDEO_TIER_SCOPE: Record<VideoTier, string> = {
  admin: 'All meetings',
  location_admin: 'Your location',
  manager: 'Your team',
  agent: 'Your own meetings',
};

export const videoTierFromRole = (role?: string | null): VideoTier => {
  const r = String(role || '').toUpperCase();
  if (r === 'ADMIN') return 'admin';
  if (r === 'MANAGER' || r === 'CONTACT-CENTER-ADMIN') return 'location_admin';
  if (r === 'SUB-ADMIN' || r === 'SUPERVISOR') return 'manager';
  return 'agent';
};

/** all = any meeting in view, own = creator/host only, never = not at all. */
type Scope = 'all' | 'own' | 'never';
type Grant = Record<VideoTier, Scope>;
const grant = (admin: Scope, location_admin: Scope, manager: Scope, agent: Scope): Grant => ({
  admin,
  location_admin,
  manager,
  agent,
});
const EVERYONE = grant('all', 'all', 'all', 'all');

export const VIDEO_PERMISSIONS = {
  'meeting.view': EVERYONE,
  'meeting.join': EVERYONE,
  'meeting.create': grant('all', 'all', 'all', 'never'),
  'meeting.edit': grant('all', 'own', 'own', 'never'),
  'meeting.cancel': grant('all', 'own', 'own', 'never'),
  'meeting.delete': grant('all', 'own', 'never', 'never'),
  'meeting.invite': grant('all', 'own', 'own', 'never'),
  'meeting.settings': grant('all', 'own', 'own', 'never'),
  'meeting.end': grant('all', 'own', 'own', 'never'),
  'participants.viewDetails': grant('all', 'all', 'all', 'never'),
  'recording.view': EVERYONE,
  'recording.play': EVERYONE,
  'recording.download': grant('all', 'all', 'all', 'never'),
  'recording.share': grant('all', 'own', 'never', 'never'),
  'transcript.view': EVERYONE,
  'dashboard.view': EVERYONE,
  'directory.view': grant('all', 'all', 'all', 'never'),
  'analytics.view': grant('all', 'all', 'all', 'never'),
  'data.export': grant('all', 'all', 'all', 'never'),
  'settings.view': grant('all', 'all', 'never', 'never'),
  'room.settings': grant('all', 'never', 'never', 'never'),
} as const satisfies Record<string, Grant>;

export type VideoPermission = keyof typeof VIDEO_PERMISSIONS;

/** Plan/role key from `features.plan_features.video` that must also be on. */
const PLAN_KEY: Partial<Record<VideoPermission, string[]>> = {
  'meeting.view': ['action', 'view'],
  'meeting.create': ['action', 'create'],
  'meeting.edit': ['action', 'edit'],
  'meeting.cancel': ['action', 'edit'],
  'meeting.delete': ['action', 'delete'],
  'meeting.invite': ['action', 'invite'],
  'recording.view': ['access', 'RECORDING'],
  'recording.play': ['access', 'RECORDING'],
  'recording.download': ['access', 'RECORDING'],
  'recording.share': ['access', 'RECORDING'],
};

const idOf = (v: any) => String(v ?? '').trim();

/** Is `uuid` the creator or the host (member type ADMIN) of the meeting? */
export const isMeetingOwner = (meeting: any, uuid: string): boolean => {
  if (!meeting || !uuid) return false;
  if (idOf(meeting.createdById) === uuid) return true;
  const members: any[] = Array.isArray(meeting.members) ? meeting.members : [];
  return members.some(
    (m) =>
      String(m?.type || '').toUpperCase() === 'ADMIN' &&
      [m?.user_uuid, m?.userId, m?.uuid].some((v) => idOf(v) === uuid),
  );
};

export const useVideoAccess = () => {
  const { features, user_info, user, IS_ADMIN } = useCompanyFeatures();
  const tier = videoTierFromRole(user_info?.role);
  const video = features?.plan_features?.video;
  const uuids = useMemo(
    () => [idOf((user as any)?.uuid), idOf(user_info?.uuid)].filter(Boolean),
    [user, user_info],
  );

  return useMemo(() => {
    const planAllows = (perm: VideoPermission) => {
      if (IS_ADMIN) return true;
      const path = PLAN_KEY[perm];
      if (!path) return true;
      return path.reduce<any>((node, key) => node?.[key], video) === true;
    };
    const owns = (meeting: any) => uuids.some((u) => isMeetingOwner(meeting, u));

    /** Without `meeting`: does the user have the permission at all? */
    const can = (perm: VideoPermission, meeting?: any): boolean => {
      if (!planAllows(perm)) return false;
      const scope = VIDEO_PERMISSIONS[perm][tier];
      if (scope === 'never') return false;
      if (scope === 'all' || meeting === undefined) return true;
      return owns(meeting);
    };

    return {
      tier,
      tierLabel: VIDEO_TIER_LABEL[tier],
      scopeLabel: VIDEO_TIER_SCOPE[tier],
      isAdmin: tier === 'admin',
      can,
      owns,
      /* Inside the room only the meeting's host (or a co-host the host
         appointed) acts on other people: mute, stop video, remove, make host,
         admit from the lobby, lock, restrict sharing, end for all, record.
         An account role (even Admin) grants none of it in someone else's
         meeting; the receiving browsers also ignore such requests from a
         non-host (jitsi-context). */
      canModerate: (isHost: boolean) => isHost,
      canEndForAll: (isHost: boolean) => isHost,
      canRecord: (isHost: boolean) => isHost,
    };
  }, [IS_ADMIN, tier, uuids, video]);
};

export type VideoAccess = ReturnType<typeof useVideoAccess>;
