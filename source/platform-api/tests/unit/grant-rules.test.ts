import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL_PERMISSION_KEYS, type GrantInput } from '../../packages/authz/src';
import {
  applyGrantRules,
  checkBreakGlassRestriction,
  checkGranterHoldsRole,
  checkGranterScopeCovers,
  checkLastPlatformOwner,
  type ProposedGrant,
} from '../../src/modules/identity/grant-rules';

const NOW = 1_758_000_000_000;

function granterGrant(over: Partial<GrantInput> = {}): GrantInput {
  return {
    uuid: 'g1',
    adminUuid: 'granter',
    role: { key: 'platform_owner', isSystem: true, permissions: [...ALL_PERMISSION_KEYS] },
    scopeKind: 'all',
    organisationUuids: [],
    companyUuids: [],
    includesFuture: true,
    createdAtMs: NOW - 1000,
    expiresAtMs: null,
    revokedAtMs: null,
    ...over,
  };
}

function proposed(over: Partial<ProposedGrant> = {}): ProposedGrant {
  return {
    roleKey: 'support_l1',
    rolePermissions: ['company.view', 'call.view'],
    scopeKind: 'all',
    organisationUuids: [],
    companyUuids: [],
    includesFuture: false,
    ...over,
  };
}

describe('rule 1: nobody grants a role they do not hold', () => {
  it('allows a platform owner to grant anything', () => {
    assert.equal(checkGranterHoldsRole([granterGrant()], proposed(), NOW).ok, true);
  });

  it('refuses a role carrying a capability the granter lacks', () => {
    const finance = granterGrant({
      role: { key: 'finance', isSystem: true, permissions: ['invoice.view', 'plan.edit'] },
    });
    const verdict = checkGranterHoldsRole([finance], proposed(), NOW);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'CANNOT_GRANT_ROLE_YOU_DO_NOT_HOLD');
  });

  it('allows granting the very same role the granter holds', () => {
    const l1 = granterGrant({
      role: { key: 'support_l1', isSystem: true, permissions: ['company.view', 'call.view'] },
    });
    assert.equal(checkGranterHoldsRole([l1], proposed(), NOW).ok, true);
  });

  it('allows granting a strict subset', () => {
    const l1 = granterGrant({
      role: { key: 'support_l1', isSystem: true, permissions: ['company.view', 'call.view'] },
    });
    assert.equal(
      checkGranterHoldsRole([l1], proposed({ roleKey: 'reader', rolePermissions: ['company.view'] }), NOW).ok,
      true,
    );
  });

  it('ignores the granter\'s own revoked and expired grants', () => {
    const revoked = granterGrant({ revokedAtMs: NOW - 1 });
    assert.equal(checkGranterHoldsRole([revoked], proposed(), NOW).ok, false);
    const expired = granterGrant({ expiresAtMs: NOW - 1 });
    assert.equal(checkGranterHoldsRole([expired], proposed(), NOW).ok, false);
  });
});

describe('rule 2: nobody grants outside their own scope', () => {
  it('refuses scope all from a scoped granter', () => {
    const scoped = granterGrant({ scopeKind: 'company', companyUuids: ['c1'] });
    const verdict = checkGranterScopeCovers([scoped], proposed({ scopeKind: 'all' }), NOW);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'CANNOT_GRANT_OUTSIDE_YOUR_SCOPE');
  });

  it('refuses a customer the granter does not hold', () => {
    const scoped = granterGrant({ scopeKind: 'company', companyUuids: ['c1'] });
    const verdict = checkGranterScopeCovers(
      [scoped],
      proposed({ scopeKind: 'company', companyUuids: ['c1', 'c9'] }),
      NOW,
    );
    assert.equal(verdict.ok, false);
  });

  it('allows a subset of the granter\'s own customers', () => {
    const scoped = granterGrant({ scopeKind: 'company', companyUuids: ['c1', 'c2'] });
    assert.equal(
      checkGranterScopeCovers([scoped], proposed({ scopeKind: 'company', companyUuids: ['c2'] }), NOW).ok,
      true,
    );
  });

  it('refuses a brand the granter does not hold', () => {
    const scoped = granterGrant({ scopeKind: 'organisation', organisationUuids: ['o1'] });
    assert.equal(
      checkGranterScopeCovers([scoped], proposed({ scopeKind: 'organisation', organisationUuids: ['o2'] }), NOW).ok,
      false,
    );
  });

  it('refuses passing on "includes organisations created later" when the granter does not have it', () => {
    const noFuture = granterGrant({ includesFuture: false });
    const verdict = checkGranterScopeCovers([noFuture], proposed({ includesFuture: true }), NOW);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'CANNOT_GRANT_FUTURE_SCOPE');
  });

  it('allows passing it on when the granter does have it', () => {
    assert.equal(checkGranterScopeCovers([granterGrant()], proposed({ includesFuture: true }), NOW).ok, true);
  });
});

describe('rule 3: the last platform owner cannot be revoked', () => {
  it('refuses when one live owner grant is left', () => {
    const verdict = checkLastPlatformOwner({ roleKeyBeingRevoked: 'platform_owner', livePlatformOwnerGrantCount: 1 });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'LAST_PLATFORM_OWNER');
  });

  it('allows when a second owner exists', () => {
    assert.equal(
      checkLastPlatformOwner({ roleKeyBeingRevoked: 'platform_owner', livePlatformOwnerGrantCount: 2 }).ok,
      true,
    );
  });

  it('does not stand in the way of revoking any other role', () => {
    assert.equal(
      checkLastPlatformOwner({ roleKeyBeingRevoked: 'support_l1', livePlatformOwnerGrantCount: 1 }).ok,
      true,
    );
  });
});

describe('rule 4: break-glass is restricted', () => {
  const bundle = proposed({ roleKey: 'break_glass', rolePermissions: ['admin.grant'] });

  it('allows a platform owner to hand it out', () => {
    assert.equal(checkBreakGlassRestriction([granterGrant()], bundle, NOW).ok, true);
  });

  it('refuses anybody else, even one holding admin.grant', () => {
    const other = granterGrant({
      role: { key: 'custom_admin', isSystem: false, permissions: ['admin.grant'] },
    });
    const verdict = checkBreakGlassRestriction([other], bundle, NOW);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'BREAK_GLASS_RESTRICTED');
  });
});

describe('the rules applied together', () => {
  it('reports the first rule that fails', () => {
    const scoped = granterGrant({
      scopeKind: 'company',
      companyUuids: ['c1'],
      role: { key: 'support_l1', isSystem: true, permissions: ['company.view'] },
    });
    const verdict = applyGrantRules([scoped], proposed({ scopeKind: 'all' }), NOW);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.code, 'CANNOT_GRANT_ROLE_YOU_DO_NOT_HOLD');
  });

  it('allows a clean grant', () => {
    assert.equal(applyGrantRules([granterGrant()], proposed(), NOW).ok, true);
  });
});
