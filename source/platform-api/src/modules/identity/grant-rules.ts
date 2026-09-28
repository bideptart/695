import type { GrantInput, GrantScopeKind } from '../../../packages/authz/src';
import { heldKeys, liveGrants } from '../../services/grants';

export interface ProposedGrant {
  roleKey: string;
  rolePermissions: readonly string[];
  scopeKind: GrantScopeKind;
  organisationUuids: readonly string[];
  companyUuids: readonly string[];
  includesFuture: boolean;
}

export interface RuleVerdict {
  ok: boolean;
  code: string;
  message: string;
}

const OK: RuleVerdict = { ok: true, code: 'OK', message: 'Allowed.' };

/**
 * Rule 1 (pack section 5): nobody grants a role they do not hold. Held means the
 * granter's own live grants cover every permission in the role being handed out,
 * which also covers the literal "same role" case.
 */
export function checkGranterHoldsRole(
  granterGrants: readonly GrantInput[],
  proposed: ProposedGrant,
  now = Date.now(),
): RuleVerdict {
  const held = heldKeys(granterGrants, now);
  const missing = proposed.rolePermissions.filter((k) => !held.has(k));
  if (missing.length === 0) return OK;
  return {
    ok: false,
    code: 'CANNOT_GRANT_ROLE_YOU_DO_NOT_HOLD',
    message: `You cannot grant "${proposed.roleKey}": it includes ${missing.length} capability/capabilities you do not have yourself (for example ${missing[0]}).`,
  };
}

/** Rule 2: nobody grants outside their own scope. */
export function checkGranterScopeCovers(
  granterGrants: readonly GrantInput[],
  proposed: ProposedGrant,
  now = Date.now(),
): RuleVerdict {
  const live = liveGrants(granterGrants, now);
  const covering = live.filter((g) =>
    proposed.rolePermissions.every((k) => g.role.permissions.includes(k)),
  );
  const pool = covering.length > 0 ? covering : live;

  const hasAll = pool.some((g) => g.scopeKind === 'all');
  if (hasAll) {
    if (proposed.includesFuture) {
      const futureCapable = pool.some((g) => g.scopeKind === 'all' && g.includesFuture);
      if (!futureCapable) {
        return {
          ok: false,
          code: 'CANNOT_GRANT_FUTURE_SCOPE',
          message:
            'Your own access does not include organisations created later, so you cannot pass that on.',
        };
      }
    }
    return OK;
  }

  if (proposed.scopeKind === 'all') {
    return {
      ok: false,
      code: 'CANNOT_GRANT_OUTSIDE_YOUR_SCOPE',
      message: 'Your own access is limited, so you cannot grant access to everything.',
    };
  }

  if (proposed.scopeKind === 'organisation') {
    const mine = new Set(pool.filter((g) => g.scopeKind === 'organisation').flatMap((g) => g.organisationUuids));
    const outside = proposed.organisationUuids.filter((o) => !mine.has(o));
    if (outside.length > 0) {
      return {
        ok: false,
        code: 'CANNOT_GRANT_OUTSIDE_YOUR_SCOPE',
        message: 'One or more of those brands is outside your own access.',
      };
    }
    return OK;
  }

  const mineCompanies = new Set(pool.filter((g) => g.scopeKind === 'company').flatMap((g) => g.companyUuids));
  const outsideCompanies = proposed.companyUuids.filter((c) => !mineCompanies.has(c));
  if (outsideCompanies.length > 0) {
    return {
      ok: false,
      code: 'CANNOT_GRANT_OUTSIDE_YOUR_SCOPE',
      message: 'One or more of those customers is outside your own access.',
    };
  }
  return OK;
}

/** Rule 4: break-glass is handed out by a platform owner only, and always alerts. */
export function checkBreakGlassRestriction(
  granterGrants: readonly GrantInput[],
  proposed: ProposedGrant,
  now = Date.now(),
): RuleVerdict {
  if (proposed.roleKey !== 'break_glass') return OK;
  const roles = new Set(liveGrants(granterGrants, now).map((g) => g.role.key));
  if (roles.has('platform_owner')) return OK;
  return {
    ok: false,
    code: 'BREAK_GLASS_RESTRICTED',
    message: 'Only a platform owner may hand out break-glass access.',
  };
}

/** Rule 3: the last platform owner cannot be revoked. */
export function checkLastPlatformOwner(input: {
  roleKeyBeingRevoked: string;
  livePlatformOwnerGrantCount: number;
}): RuleVerdict {
  if (input.roleKeyBeingRevoked !== 'platform_owner') return OK;
  if (input.livePlatformOwnerGrantCount > 1) return OK;
  return {
    ok: false,
    code: 'LAST_PLATFORM_OWNER',
    message: 'This is the last platform owner. Give somebody else that role first.',
  };
}

export function applyGrantRules(
  granterGrants: readonly GrantInput[],
  proposed: ProposedGrant,
  now = Date.now(),
): RuleVerdict {
  for (const check of [checkGranterHoldsRole, checkGranterScopeCovers, checkBreakGlassRestriction]) {
    const verdict = check(granterGrants, proposed, now);
    if (!verdict.ok) return verdict;
  }
  return OK;
}
