import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_PERMISSION_KEYS,
  CREDIT_TWO_PERSON_BOUND_MICROS,
  REAUTH_FUTURE_SKEW_MS,
  REAUTH_WINDOW_MS,
  decide,
  getPermission,
  requiresTwoPerson,
  targetInScope,
  type ApprovalInput,
  type DecisionRequest,
  type GrantInput,
} from '../../packages/authz/src';

const NOW = 1_758_000_000_000;

function grant(over: Partial<GrantInput> = {}): GrantInput {
  return {
    uuid: 'grant-1',
    adminUuid: 'admin-1',
    role: { key: 'platform_owner', isSystem: true, permissions: [...ALL_PERMISSION_KEYS] },
    scopeKind: 'all',
    organisationUuids: [],
    companyUuids: [],
    includesFuture: true,
    createdAtMs: NOW - 86_400_000,
    expiresAtMs: null,
    revokedAtMs: null,
    ...over,
  };
}

function request(over: Partial<DecisionRequest> = {}): DecisionRequest {
  return {
    admin: { uuid: 'admin-1', email: 'a@example.com', status: 'active' },
    grants: [grant()],
    permission: 'company.view',
    target: { type: 'company', id: 'c1', companyUuid: 'c1' },
    now: NOW,
    reauthAt: NOW - 1000,
    approval: null,
    ...over,
  };
}

function approval(over: Partial<ApprovalInput> = {}): ApprovalInput {
  return {
    uuid: 'ap-1',
    permissionKey: 'invoice.void',
    requestedByUuid: 'admin-1',
    approvedByUuid: 'admin-2',
    status: 'approved',
    expiresAtMs: NOW + 600_000,
    consumedAtMs: null,
    ...over,
  };
}

describe('arrow 1: who is calling', () => {
  it('refuses 401 when there is no admin', () => {
    const d = decide(request({ admin: null }));
    assert.equal(d.status, 401);
    assert.equal(d.reason, 'NO_ADMIN');
    assert.equal(d.outcome, 'refuse');
  });

  it('refuses 401 when the admin has no uuid', () => {
    const d = decide(request({ admin: { uuid: '', email: 'x', status: 'active' } }));
    assert.equal(d.reason, 'NO_ADMIN');
  });

  it('refuses a disabled admin', () => {
    const d = decide(request({ admin: { uuid: 'admin-1', email: 'a', status: 'disabled' } }));
    assert.equal(d.status, 401);
    assert.equal(d.reason, 'ADMIN_NOT_ACTIVE');
  });

  it('refuses an invited admin who has not set a password', () => {
    const d = decide(request({ admin: { uuid: 'admin-1', email: 'a', status: 'invited' } }));
    assert.equal(d.reason, 'ADMIN_NOT_ACTIVE');
  });
});

describe('arrow 2: which capability is this route', () => {
  it('refuses when the route declared no key', () => {
    const d = decide(request({ permission: null }));
    assert.equal(d.status, 403);
    assert.equal(d.reason, 'ROUTE_HAS_NO_PERMISSION_KEY');
  });

  it('refuses a key that is not in the catalogue', () => {
    const d = decide(request({ permission: 'company.teleport' }));
    assert.equal(d.reason, 'UNKNOWN_PERMISSION_KEY');
  });
});

describe('arrow 3: do their grants include it', () => {
  it('refuses when the admin has no grants at all', () => {
    const d = decide(request({ grants: [] }));
    assert.equal(d.status, 403);
    assert.equal(d.reason, 'NO_LIVE_GRANT');
  });

  it('refuses when the role does not hold the key', () => {
    const d = decide(
      request({
        permission: 'invoice.issue',
        grants: [grant({ role: { key: 'support_l1', isSystem: true, permissions: ['company.view'] } })],
      }),
    );
    assert.equal(d.reason, 'NO_GRANT_FOR_PERMISSION');
  });

  it('ignores a revoked grant', () => {
    const d = decide(request({ grants: [grant({ revokedAtMs: NOW - 1 })] }));
    assert.equal(d.reason, 'NO_LIVE_GRANT');
  });

  it('ignores an expired grant', () => {
    const d = decide(request({ grants: [grant({ expiresAtMs: NOW - 1 })] }));
    assert.equal(d.reason, 'NO_LIVE_GRANT');
  });

  it('accepts a grant that expires in the future', () => {
    const d = decide(request({ grants: [grant({ expiresAtMs: NOW + 1000 })] }));
    assert.equal(d.outcome, 'allow');
  });

  it('ignores a grant belonging to somebody else', () => {
    const d = decide(request({ grants: [grant({ adminUuid: 'admin-9' })] }));
    assert.equal(d.reason, 'NO_LIVE_GRANT');
  });
});

describe('arrow 4: is the target inside their scope', () => {
  const scoped = grant({
    scopeKind: 'company',
    companyUuids: ['c1', 'c2'],
    role: { key: 'support_l1', isSystem: true, permissions: ['company.view', 'invoice.view'] },
  });

  it('allows a company inside the list', () => {
    const d = decide(request({ grants: [scoped], target: { type: 'company', id: 'c2', companyUuid: 'c2' } }));
    assert.equal(d.outcome, 'allow');
  });

  it('refuses a company outside the list', () => {
    const d = decide(request({ grants: [scoped], target: { type: 'company', id: 'c9', companyUuid: 'c9' } }));
    assert.equal(d.status, 403);
    assert.equal(d.reason, 'TARGET_OUT_OF_SCOPE');
  });

  it('refuses a scoped grant with no target at all', () => {
    const d = decide(request({ grants: [scoped], target: null }));
    assert.equal(d.reason, 'TARGET_OUT_OF_SCOPE');
  });

  it('refuses an organisation grant when the target names no organisation', () => {
    const org = grant({ scopeKind: 'organisation', organisationUuids: ['o1'] });
    const d = decide(request({ grants: [org], target: { type: 'company', id: 'c1', companyUuid: 'c1' } }));
    assert.equal(d.reason, 'TARGET_OUT_OF_SCOPE');
  });

  it('allows an organisation grant when the target names that organisation', () => {
    const org = grant({ scopeKind: 'organisation', organisationUuids: ['o1'] });
    const d = decide(
      request({ grants: [org], target: { type: 'company', id: 'c1', companyUuid: 'c1', organisationUuid: 'o1' } }),
    );
    assert.equal(d.outcome, 'allow');
  });

  it('keeps the books and the audit trail away from a scoped grant', () => {
    for (const key of ['invoice.view', 'cost.view', 'margin.view', 'audit.view']) {
      const d = decide(
        request({
          permission: key,
          grants: [
            grant({
              scopeKind: 'company',
              companyUuids: ['c1'],
              role: { key: 'custom', isSystem: false, permissions: [key] },
            }),
          ],
          target: { type: 'company', id: 'c1', companyUuid: 'c1' },
        }),
      );
      assert.equal(d.outcome, 'refuse', `${key} should not be reachable on a scoped grant`);
      assert.equal(d.reason, 'SCOPED_GRANT_CANNOT_HOLD_KEY');
    }
  });

  it('allows those same keys on an all-scope grant', () => {
    const d = decide(request({ permission: 'audit.view', target: null }));
    assert.equal(d.outcome, 'allow');
  });

  it('treats scope all without includes_future as excluding later customers', () => {
    const g = grant({ includesFuture: false, createdAtMs: NOW - 1000 });
    const older = decide(
      request({ grants: [g], target: { type: 'company', id: 'c1', companyUuid: 'c1', createdAtMs: NOW - 5000 } }),
    );
    assert.equal(older.outcome, 'allow');
    const newer = decide(
      request({ grants: [g], target: { type: 'company', id: 'c2', companyUuid: 'c2', createdAtMs: NOW - 500 } }),
    );
    assert.equal(newer.outcome, 'refuse');
    assert.equal(newer.reason, 'TARGET_OUT_OF_SCOPE');
  });

  it('includes later customers when includes_future is set', () => {
    const g = grant({ includesFuture: true, createdAtMs: NOW - 1000 });
    const d = decide(
      request({ grants: [g], target: { type: 'company', id: 'c2', companyUuid: 'c2', createdAtMs: NOW - 500 } }),
    );
    assert.equal(d.outcome, 'allow');
  });

  it('fails closed on an unknown scope kind', () => {
    const broken = { ...grant(), scopeKind: 'galaxy' } as unknown as GrantInput;
    assert.equal(targetInScope(broken, { type: 'company', id: 'c1', companyUuid: 'c1' }, false), false);
  });

  it('prefers the widest grant when several qualify', () => {
    const wide = grant({ uuid: 'wide', scopeKind: 'all' });
    const narrow = grant({ uuid: 'narrow', scopeKind: 'company', companyUuids: ['c1'] });
    const d = decide(request({ grants: [narrow, wide] }));
    assert.equal(d.grantUuid, 'wide');
  });
});

describe('arrow 5a: sensitive capabilities need fresh re-authentication', () => {
  it('refuses when there is no re-auth at all', () => {
    const d = decide(request({ permission: 'recording.play', reauthAt: null }));
    assert.equal(d.status, 403);
    assert.equal(d.reason, 'REAUTH_REQUIRED');
    assert.equal(d.requiresReauth, true);
  });

  it('refuses when the re-auth is older than the window', () => {
    const d = decide(request({ permission: 'recording.play', reauthAt: NOW - REAUTH_WINDOW_MS - 1 }));
    assert.equal(d.reason, 'REAUTH_REQUIRED');
  });

  it('allows inside the window', () => {
    const d = decide(request({ permission: 'recording.play', reauthAt: NOW - REAUTH_WINDOW_MS + 1000 }));
    assert.equal(d.outcome, 'allow');
  });

  // A whole-second DATETIME column rounds up, so a re-auth made a moment ago can
  // be stamped a fraction of a second ahead. That is a clock, not an attack.
  it('tolerates a re-auth stamped slightly ahead of us', () => {
    for (const ahead of [1, 500, REAUTH_FUTURE_SKEW_MS]) {
      const d = decide(request({ permission: 'recording.play', reauthAt: NOW + ahead }));
      assert.equal(d.outcome, 'allow', `${ahead}ms ahead should still be fresh`);
    }
  });

  it('refuses a re-auth stamped far in the future', () => {
    const d = decide(request({ permission: 'recording.play', reauthAt: NOW + REAUTH_FUTURE_SKEW_MS + 1 }));
    assert.equal(d.reason, 'REAUTH_REQUIRED');
  });

  it('marks recording.play as a read for the audit row', () => {
    assert.equal(getPermission('recording.play')?.auditAsRead, true);
    assert.equal(getPermission('company.view')?.auditAsRead, false);
  });
});

describe('arrow 5b: two-person capabilities', () => {
  it('returns 202 pending with no approval', () => {
    const d = decide(request({ permission: 'invoice.void', target: null }));
    assert.equal(d.outcome, 'pending');
    assert.equal(d.status, 202);
    assert.equal(d.reason, 'SECOND_APPROVER_REQUIRED');
  });

  it('allows with an approval from a different admin', () => {
    const d = decide(request({ permission: 'invoice.void', target: null, approval: approval() }));
    assert.equal(d.outcome, 'allow');
  });

  it('refuses a self-approval', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ approvedByUuid: 'admin-1' }) }),
    );
    assert.equal(d.outcome, 'pending');
    assert.equal(d.reason, 'SELF_APPROVAL_REFUSED');
  });

  it('refuses an approval that is already used', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ consumedAtMs: NOW - 1 }) }),
    );
    assert.equal(d.reason, 'APPROVAL_ALREADY_USED');
  });

  it('refuses an expired approval', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ expiresAtMs: NOW - 1 }) }),
    );
    assert.equal(d.reason, 'APPROVAL_EXPIRED');
  });

  it('refuses an approval for a different key', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ permissionKey: 'plan.publish' }) }),
    );
    assert.equal(d.reason, 'APPROVAL_FOR_ANOTHER_KEY');
  });

  it('refuses an approval raised by somebody else', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ requestedByUuid: 'admin-7' }) }),
    );
    assert.equal(d.reason, 'APPROVAL_BELONGS_TO_ANOTHER_ADMIN');
  });

  it('refuses a rejected approval', () => {
    const d = decide(
      request({ permission: 'invoice.void', target: null, approval: approval({ status: 'rejected' }) }),
    );
    assert.equal(d.reason, 'APPROVAL_REJECTED');
  });

  it('needs a second approver for a credit above the bound but not below it', () => {
    const big = { type: 'company', id: 'c1', companyUuid: 'c1', amountMicros: CREDIT_TWO_PERSON_BOUND_MICROS + 1 };
    const small = { type: 'company', id: 'c1', companyUuid: 'c1', amountMicros: CREDIT_TWO_PERSON_BOUND_MICROS };
    assert.equal(decide(request({ permission: 'credit.issue', target: big })).outcome, 'pending');
    assert.equal(decide(request({ permission: 'credit.issue', target: small })).outcome, 'allow');
  });

  it('fails closed when a credit names no amount', () => {
    assert.equal(requiresTwoPerson('credit.issue', { type: 'company', id: 'c1' }), true);
  });

  it('needs a second approver only when granting platform_owner', () => {
    const owner = { type: 'admin_grant', id: 'admin-2', roleKey: 'platform_owner' };
    const support = { type: 'admin_grant', id: 'admin-2', roleKey: 'support_l1' };
    assert.equal(decide(request({ permission: 'admin.grant', target: owner })).outcome, 'pending');
    assert.equal(decide(request({ permission: 'admin.grant', target: support })).outcome, 'allow');
  });

  it('fails closed for an unknown key', () => {
    assert.equal(requiresTwoPerson('nonsense.key', null), true);
  });
});

describe('break glass', () => {
  it('flags the decision so the caller can alert', () => {
    const d = decide(
      request({
        permission: 'admin.grant',
        target: { type: 'admin_grant', id: 'admin-2', roleKey: 'support_l1' },
        grants: [grant({ role: { key: 'break_glass', isSystem: true, permissions: ['admin.grant'] } })],
      }),
    );
    assert.equal(d.outcome, 'allow');
    assert.equal(d.breakGlass, true);
  });

  it('carries nothing but admin.grant', () => {
    const d = decide(
      request({
        permission: 'company.view',
        grants: [grant({ role: { key: 'break_glass', isSystem: true, permissions: ['admin.grant'] } })],
      }),
    );
    assert.equal(d.outcome, 'refuse');
  });
});

describe('the allow path', () => {
  it('returns 200 and names the grant relied on', () => {
    const d = decide(request());
    assert.equal(d.outcome, 'allow');
    assert.equal(d.status, 200);
    assert.equal(d.reason, 'ALLOWED');
    assert.equal(d.grantUuid, 'grant-1');
  });
});
