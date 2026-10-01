/* One gate, asked the same way by the route and by the menu row that opens it.
 *
 * -----------------------------------------------------------------------------
 * THE FAULT (MA-3-a)
 *
 * `useCompanyFeatures` hands back TWO permission trees and they are not the same
 * object for a non-administrator (`src/hooks/rbac.tsx`):
 *
 *   const planFeatures = IS_ADMIN ? companyPlanFeatures : rolePlanFeatures;
 *   features:        { plan_features: planFeatures }        // the ROLE tree
 *   companyFeatures: { plan_features: companyPlanFeatures } // the COMPANY plan
 *
 * `ProtectedRoute` reads the plan gate (`video.IS_SHOW`) from `companyFeatures`
 * and the permission gate (`video.action.view`) from `features`. That split is
 * correct and deliberate: what the company BOUGHT is a company fact, and what
 * this person may DO is a role fact.
 *
 * The My Account menu read BOTH from `features`. So a non-admin whose role tree
 * grants `video.action.view` but carries no `IS_SHOW` key got a screen the route
 * admits and no row to click — routed and unreachable, which is the exact fault
 * MA-3 was opened to fix, surviving for the people most likely to hit it.
 *
 * -----------------------------------------------------------------------------
 * WHY A MODULE RATHER THAN PASSING ONE MORE OBJECT
 *
 * Passing `companyFeatures` into the menu as well would have fixed the Video row
 * and left the next row to be written free to get it wrong again. The two places
 * now call ONE function with ONE argument shape, so "the row and the route
 * disagree" stops being something a person has to remember.
 *
 * Pure. No React, no hooks. See tests/feature-gate-test.cjs.
 */

export interface FeatureGuard {
  /** Plan level. Always answered from the COMPANY plan, never the role tree. */
  feature?: string;
  /** Person level. Answered from the role tree for a non-administrator. */
  permission?: string;
  /**
   * For pages that must be administrator-only but have no permission key yet.
   * A permission string the backend does not return reads as "no permission"
   * and locks everyone out, so a page cannot be given its own key until the API
   * ships it. This gate depends on nothing the backend has to add.
   */
  adminOnly?: boolean;
}

export interface FeatureTrees {
  /** `features` from `useCompanyFeatures`: the ROLE tree for a non-admin. */
  features: { plan_features?: unknown } | null | undefined;
  /** `companyFeatures` from `useCompanyFeatures`: always the COMPANY plan. */
  companyFeatures: { plan_features?: unknown } | null | undefined;
  IS_ADMIN: boolean;
}

export type GateRefusal = 'adminOnly' | 'feature' | 'permission';

export type GateOutcome =
  | { allowed: true; refusedBy: null; key: null }
  | { allowed: false; refusedBy: GateRefusal; key: string | null };

/** Walk a dotted path, returning undefined rather than throwing on a gap. */
export const resolveFeaturePath = (obj: unknown, path?: string): unknown => {
  if (!path) return undefined;
  return path
    .split('.')
    .reduce<unknown>(
      (acc, key) =>
        acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined,
      obj,
    );
};

const ALLOWED: GateOutcome = { allowed: true, refusedBy: null, key: null };

/**
 * May this person open this screen?
 *
 * The order matters and is the route's order, kept so the menu cannot disagree
 * about WHY as well as whether: administrator-only first (it is not an upgrade
 * problem and must not offer a bigger plan), then the company plan, then the
 * person's own permission.
 *
 * A missing key is NOT permission. `!== true` rather than a falsy test, because
 * a stale or misspelt path resolves to `undefined` and a falsy test would let a
 * typo open a protected page.
 */
export const checkFeatureGate = (
  guard: FeatureGuard | undefined,
  { features, companyFeatures, IS_ADMIN }: FeatureTrees,
): GateOutcome => {
  if (!guard) return ALLOWED;

  if (guard.adminOnly && !IS_ADMIN) {
    return { allowed: false, refusedBy: 'adminOnly', key: null };
  }

  if (guard.feature) {
    const available = resolveFeaturePath(companyFeatures?.plan_features, guard.feature);
    if (available !== true) {
      return { allowed: false, refusedBy: 'feature', key: guard.feature };
    }
  }

  if (guard.permission) {
    const permitted = resolveFeaturePath(features?.plan_features, guard.permission);
    if (permitted !== true) {
      return { allowed: false, refusedBy: 'permission', key: guard.permission };
    }
  }

  return ALLOWED;
};

/** The boolean a menu row wants. Same question, same answer, shorter. */
export const passesFeatureGate = (
  guard: FeatureGuard | undefined,
  trees: FeatureTrees,
): boolean => checkFeatureGate(guard, trees).allowed;

/**
 * The guards the My Account menu shares with its routes.
 *
 * Declared here rather than inline in the menu so that the row and the route
 * cannot be given different guards by two people on two days. `src/router/index.tsx`
 * carries the same object for the same path, and `tests/feature-gate-test.cjs`
 * reads the router source and asserts they match.
 */
export const ACCOUNT_SCREEN_GUARDS: Record<string, FeatureGuard> = {
  '/admin-settings/account/video': {
    feature: 'video.IS_SHOW',
    permission: 'video.action.view',
  },
};
