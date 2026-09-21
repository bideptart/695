/* A custom role may never exceed the built-in role it is based on.
 *
 * The owner's rule, stated on 20 September 2026: "custom roles may never
 * exceed their parent role". This file is the only place that rule is written
 * down as code.
 *
 * WHY IT IS NEEDED, from the running system (104.194.8.181, 20 Sep 2026)
 * ---------------------------------------------------------------------
 * `controllers/Roles/index.js` on 181 checks four things when a custom role is
 * saved: that the caller is not editing the role they are signed in as, that
 * the name is not a built-in name, that the parent is one of the built-in
 * roles, and that the row belongs to the caller's company. It then writes
 * `permission` through **verbatim**. Nothing compares the proposed tree with
 * the parent's tree, so the ceiling is intended but not enforced.
 *
 * `services/PermissionTreeService.js` on the same box reads
 * `custom_roles.permission` FIRST, ahead of the plan tree and ahead of
 * `roles.permission`. So whatever is written is what the route guards read.
 *
 * Measured on 181: all 16 custom roles across 13 companies carry a tree that
 * is not their parent's. One of them ("Company Admin", parent MANAGER, company
 * 33e9281b-…) grants `chat.access.DIRECT_MESSAGE` and
 * `integration.access.ZOHO`, which the account owner's own ADMIN tree sets to
 * false, plus 129 keys the parent tree does not carry at all.
 *
 * THE RULE, and why "absent" counts as "no"
 * -----------------------------------------
 * A leaf may be true in the child only if the same leaf is true in the parent.
 * A key the parent does not carry at all is NOT a free grant: the server's own
 * permission check records a missing key as `reason: "missing"` and refuses it
 * under enforcement. Reading absence as permission would invert that. So the
 * two ways to lose a grant are kept apart in the result, because they need
 * different fixes: `denied-by-parent` is a role design question, and
 * `absent-from-parent` means the built-in tree predates the feature and the
 * seeded tree is what needs updating.
 *
 * SHAPES
 * ------
 * Stored trees on 181 are wrapped: `{ plan_features: { chat: { … } } }`.
 * The trees this product builds in the browser (`buildDefaultPermission` in
 * role-permission-defaults.ts) are the module map on its own, unwrapped. Both
 * arrive here, so both are accepted and aligned before comparing. Getting that
 * wrong is not hypothetical — a check written against the unwrapped path
 * returned "nobody holds this" for every role on 181 when the truth was the
 * opposite, because the wrapper swallowed the lookup and the negative control
 * answered the same way.
 *
 * `IS_SHOW` is a display flag rather than a permission and is carried through
 * untouched, matching `collectLeaves` in role-permission-defaults.ts.
 *
 * Pure: no React, no network, no database.
 */

export type PermissionNode = { [key: string]: unknown };

export type CeilingReason =
  /** The parent carries this tick box and has it switched off. */
  | 'denied-by-parent'
  /** The parent tree has no such tick box, which every reader treats as off. */
  | 'absent-from-parent';

export interface CeilingRefusal {
  /** Dotted path, relative to the module map (no `plan_features.` prefix). */
  path: string;
  reason: CeilingReason;
}

export interface CeilingResult {
  /**
   * The proposed tree with every over-reach switched off. Returned in the same
   * shape it arrived in — wrapped if the input was wrapped — so a caller can
   * save it straight back.
   */
  permission: PermissionNode;
  /** Everything that was taken away, sorted by path. */
  refused: CeilingRefusal[];
  /** Whether anything at all was taken away. */
  changed: boolean;
}

const isPlainObject = (value: unknown): value is PermissionNode =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * How this product reads a tick box. `true`, the string `"true"` and `1` all
 * appear in live rows; everything else, including a missing key, is off.
 */
export const isGranted = (value: unknown): boolean =>
  value === true || value === 'true' || value === 1;

/**
 * The module map inside a tree, whether or not it arrived wrapped in
 * `plan_features`. A tree that carries `plan_features` alongside other keys is
 * left alone: that is not the wrapper shape and guessing would be worse than
 * doing nothing.
 */
export const planFeaturesOf = (tree: unknown): PermissionNode => {
  if (!isPlainObject(tree)) return {};
  const keys = Object.keys(tree);
  if (keys.length === 1 && keys[0] === 'plan_features' && isPlainObject(tree.plan_features)) {
    return tree.plan_features;
  }
  return tree;
};

/** Whether a tree arrived in the wrapped shape, so the result can match it. */
export const isPlanFeatureWrapped = (tree: unknown): boolean => {
  if (!isPlainObject(tree)) return false;
  const keys = Object.keys(tree);
  return keys.length === 1 && keys[0] === 'plan_features' && isPlainObject(tree.plan_features);
};

/**
 * Every tick box in a tree, as dotted paths against the module map, with the
 * value normalised to a boolean. Branches are walked; `IS_SHOW` is skipped,
 * because it decides whether a section appears, not what may be done in it.
 */
export const permissionLeaves = (tree: unknown): Map<string, boolean> => {
  const into = new Map<string, boolean>();
  const walk = (node: unknown, path: string[]): void => {
    if (!isPlainObject(node)) return;
    Object.keys(node).forEach((key) => {
      if (key === 'IS_SHOW') return;
      const value = node[key];
      const here = [...path, key];
      if (isPlainObject(value)) {
        walk(value, here);
        return;
      }
      into.set(here.join('.'), isGranted(value));
    });
  };
  walk(planFeaturesOf(tree), []);
  return into;
};

/**
 * What a proposed custom-role tree would grant that its parent does not.
 * Empty means the proposal sits inside the ceiling. Nothing is changed.
 */
export const exceedsParent = (proposed: unknown, parent: unknown): CeilingRefusal[] => {
  const parentLeaves = permissionLeaves(parent);
  const refused: CeilingRefusal[] = [];

  permissionLeaves(proposed).forEach((granted, path) => {
    if (!granted) return;
    if (!parentLeaves.has(path)) {
      refused.push({ path, reason: 'absent-from-parent' });
      return;
    }
    if (parentLeaves.get(path) !== true) {
      refused.push({ path, reason: 'denied-by-parent' });
    }
  });

  return refused.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
};

/** Convenience: does this proposal stay inside its parent? */
export const withinParent = (proposed: unknown, parent: unknown): boolean =>
  exceedsParent(proposed, parent).length === 0;

/**
 * The proposal, capped at its parent. Over-reaching tick boxes are set to
 * `false` rather than deleted, so the saved tree keeps the shape every screen
 * expects and an administrator can see the box is off rather than missing.
 *
 * A key the parent does not carry is also set to false, for the reason in the
 * header: absence is how this product spells "no".
 */
export const capToParent = (proposed: unknown, parent: unknown): CeilingResult => {
  const refused = exceedsParent(proposed, parent);
  const refusedPaths = new Set(refused.map((item) => item.path));
  const wrapped = isPlanFeatureWrapped(proposed);

  const walk = (node: unknown, path: string[]): unknown => {
    if (!isPlainObject(node)) return node;
    const out: PermissionNode = {};
    Object.keys(node).forEach((key) => {
      const value = node[key];
      const here = [...path, key];
      if (isPlainObject(value)) {
        out[key] = walk(value, here);
        return;
      }
      if (key === 'IS_SHOW') {
        out[key] = value;
        return;
      }
      out[key] = refusedPaths.has(here.join('.')) ? false : value;
    });
    return out;
  };

  const capped = walk(planFeaturesOf(proposed), []) as PermissionNode;

  return {
    permission: wrapped ? { plan_features: capped } : capped,
    refused,
    changed: refused.length > 0,
  };
};

/**
 * One sentence an administrator can read, for a screen that has just capped a
 * role. Plain English on purpose: this text is shown to a customer, not to us.
 */
export const describeRefusals = (refused: CeilingRefusal[]): string => {
  if (refused.length === 0) return 'This role stays inside what its base role allows.';
  const denied = refused.filter((item) => item.reason === 'denied-by-parent').length;
  const absent = refused.length - denied;
  const parts: string[] = [];
  if (denied > 0) {
    parts.push(`${denied} ${denied === 1 ? 'box the base role does not have' : 'boxes the base role does not have'}`);
  }
  if (absent > 0) {
    parts.push(`${absent} ${absent === 1 ? 'box that is not in the base role at all' : 'boxes that are not in the base role at all'}`);
  }
  return `Switched off ${parts.join(' and ')}. A role can never do more than the role it is based on.`;
};
