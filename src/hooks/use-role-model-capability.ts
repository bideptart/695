/* One probe, shared by every screen that wires the C1 role model.
 *
 * The server half is NOT DEPLOYED, so /api/meta/role-model 404s today and every
 * feature reads false. The screens then render their controls read-only with
 * "Available after the next release" instead of a control that looks like it
 * saved and did not.
 *
 * Every failure is the same answer — 404, 403, 500, offline — so no screen has
 * to enumerate status codes, and none of them can accidentally treat a broken
 * probe as a yes. One query key, so four screens make one request.
 */

import { useQuery } from '@tanstack/react-query';

import { getRoleModelCapability } from '@/services/api';
import {
  NO_ROLE_MODEL,
  readRoleModelCapability,
  type RoleModelCapability,
} from '@/lib/role-model-capability';

export const ROLE_MODEL_CAPABILITY_KEY = ['roleModelCapability'];

export interface RoleModelCapabilityState {
  capability: RoleModelCapability;
  /** True while the first probe is in flight — controls stay disabled. */
  probing: boolean;
  /** The probe finished, whichever way. */
  settled: boolean;
}

export function useRoleModelCapability(): RoleModelCapabilityState {
  const { data, isLoading, isFetched } = useQuery({
    queryKey: ROLE_MODEL_CAPABILITY_KEY,
    queryFn: getRoleModelCapability,
    select: (response: unknown) => readRoleModelCapability(response),
    /* A 404 is the answer, not a fault worth retrying. */
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  return { capability: data ?? NO_ROLE_MODEL, probing: isLoading, settled: isFetched };
}

export default useRoleModelCapability;
