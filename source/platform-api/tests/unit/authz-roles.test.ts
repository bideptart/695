import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_CATALOGUE,
  SYSTEM_ROLES,
  getPermission,
  getSystemRole,
  isKnownPermission,
  requiresTwoPerson,
  type TargetInput,
} from '../../packages/authz/src';
import { createApp } from '../../src/app';
import { MODULES } from '../../src/modules';

const { routes: ROUTES } = createApp(MODULES);

function keysOf(role: string): readonly string[] {
  const found = getSystemRole(role);
  assert.ok(found, `${role} is missing`);
  return found.permissions;
}

describe('permission catalogue', () => {
  it('has no duplicate keys', () => {
    assert.equal(new Set(ALL_PERMISSION_KEYS).size, ALL_PERMISSION_KEYS.length);
  });

  it('carries every key named in pack section 5', () => {
    const named = [
      'company.view', 'company.create', 'company.suspend', 'company.purge',
      'plan.view', 'plan.edit', 'plan.publish', 'plan.migrate',
      'rate.view', 'rate.edit', 'rate.publish',
      'cost.view', 'cost.edit', 'margin.view',
      'invoice.view', 'invoice.issue', 'invoice.void', 'credit.issue',
      'payment.retry', 'dunning.override',
      'number.order', 'number.assign', 'number.release', 'carrier.edit',
      'recording.play', 'recording.export',
      'impersonate.start',
      'report.view', 'report.export.pii',
      'admin.grant', 'admin.role.edit', 'audit.view',
    ];
    for (const key of named) assert.ok(isKnownPermission(key), `${key} is missing from the catalogue`);
  });

  it('marks exactly the contract 3.3 two-person keys', () => {
    const twoPerson = PERMISSION_CATALOGUE.filter((p) => p.twoPerson === true).map((p) => p.key).sort();
    // 'dsr.erase' was added by lane PA-8: erasing a person's data is as
    // dangerous as purging a company, so it takes two people too.
    assert.deepEqual(twoPerson, [
      'charging.enable', 'company.purge', 'dsr.erase', 'invoice.void', 'plan.publish', 'rate.publish',
    ]);
    const conditional = PERMISSION_CATALOGUE.filter((p) => p.twoPerson === 'conditional').map((p) => p.key).sort();
    // 'plan.migrate' joined them at the integration merge. Lane PA-6 enforced
    // the second person for a price rise in its own handler because the
    // catalogue was not its to change; it is the catalogue's job, and this is it.
    assert.deepEqual(conditional, ['admin.grant', 'credit.issue', 'plan.migrate']);
  });

  it('marks exactly the contract 3.3 re-auth keys', () => {
    const reauth = PERMISSION_CATALOGUE.filter((p) => p.reauth).map((p) => p.key).sort();
    // 'dsr.export' was added by lane PA-8, alongside the other keys that reach
    // personal data.
    assert.deepEqual(reauth, [
      'admin.role.edit', 'dsr.export', 'impersonate.start', 'otp.master',
      'recording.export', 'recording.play', 'report.export.pii',
    ]);
  });
});

describe('system role bundles', () => {
  it('has the eight roles the pack names', () => {
    assert.deepEqual(
      SYSTEM_ROLES.map((r) => r.key).sort(),
      ['break_glass', 'compliance', 'finance', 'network_ops', 'platform_owner', 'read_only', 'support_l1', 'support_l2'],
    );
  });

  it('gives platform_owner everything', () => {
    assert.deepEqual([...keysOf('platform_owner')].sort(), [...ALL_PERMISSION_KEYS].sort());
  });

  it('gives break_glass nothing but restoring access, and alerts', () => {
    assert.deepEqual(keysOf('break_glass'), ['admin.grant']);
    assert.equal(getSystemRole('break_glass')?.alertsOnUse, true);
  });

  it('keeps customer data and recordings away from finance', () => {
    const finance = keysOf('finance');
    for (const key of ['recording.play', 'recording.export', 'report.export.pii', 'impersonate.start', 'call.view']) {
      assert.ok(!finance.includes(key), `finance must not hold ${key}`);
    }
  });

  it('keeps commercial change away from support_l1', () => {
    const l1 = keysOf('support_l1');
    for (const key of ['plan.edit', 'rate.edit', 'invoice.void', 'credit.issue', 'cost.view', 'margin.view']) {
      assert.ok(!l1.includes(key), `support_l1 must not hold ${key}`);
    }
    assert.ok(l1.includes('impersonate.start'));
    assert.ok(l1.includes('company.view'));
  });

  it('gives support_l2 everything L1 has, plus numbers and a bounded credit', () => {
    const l1 = keysOf('support_l1');
    const l2 = keysOf('support_l2');
    for (const key of l1) assert.ok(l2.includes(key), `support_l2 lost ${key}`);
    assert.ok(l2.includes('credit.issue'));
    assert.ok(l2.includes('number.assign'));
    assert.ok(!l2.includes('rate.edit'));
  });

  it('keeps money and personal data away from network operations', () => {
    const ops = keysOf('network_ops');
    for (const key of ['invoice.view', 'credit.issue', 'recording.play', 'report.export.pii', 'cost.view']) {
      assert.ok(!ops.includes(key), `network_ops must not hold ${key}`);
    }
    assert.ok(ops.includes('carrier.edit'));
  });

  it('gives compliance the audit log and no change to the platform configuration', () => {
    const c = keysOf('compliance');
    assert.ok(c.includes('audit.view'));
    assert.ok(c.includes('recording.play'));

    // Retention, legal hold and the registries ARE compliance's own job, so
    // those three editing keys are theirs. Everything else that ends in .edit,
    // .create or .publish changes how the platform runs, and is not.
    const theirOwnWork = ['retention.edit', 'legalhold.edit', 'registry.edit'];
    for (const key of c) {
      if (theirOwnWork.includes(key)) continue;
      assert.ok(
        !key.endsWith('.edit') && !key.endsWith('.create') && !key.endsWith('.publish'),
        `compliance must not hold ${key}`,
      );
    }
    for (const key of ['plan.publish', 'rate.publish', 'carrier.edit', 'charging.enable', 'admin.role.edit']) {
      assert.ok(!c.includes(key), `compliance must not hold ${key}`);
    }
  });

  it('gives read_only nothing but views, and not the books or the audit log', () => {
    const r = keysOf('read_only');
    for (const key of r) assert.ok(key.endsWith('.view'), `read_only must not hold ${key}`);
    for (const key of ['audit.view', 'cost.view', 'margin.view', 'invoice.view']) {
      assert.ok(!r.includes(key), `read_only must not hold ${key}`);
    }
  });

  it('never names a key outside the catalogue', () => {
    for (const role of SYSTEM_ROLES) {
      for (const key of role.permissions) {
        assert.ok(isKnownPermission(key), `${role.key} names unknown key ${key}`);
      }
    }
  });
});

// The final catalogue round, added when the three lanes were merged.
describe('the keys the integration round added', () => {
  it('has rollup.view, rollup.run and notification.edit', () => {
    for (const key of ['rollup.view', 'rollup.run', 'notification.edit']) {
      assert.ok(isKnownPermission(key), `${key} is missing from the catalogue`);
    }
  });

  it('keeps the roll-up keys off a scoped grant: a collection is platform-wide', () => {
    for (const key of ['rollup.view', 'rollup.run']) {
      assert.equal(getPermission(key)?.topLevelOnly, true, `${key} should be top level only`);
    }
  });

  it('gives the collector keys to network operations and the read-only view', () => {
    assert.ok(keysOf('network_ops').includes('rollup.run'));
    assert.ok(keysOf('network_ops').includes('rollup.view'));
    assert.ok(keysOf('read_only').includes('rollup.view'));
    assert.ok(!keysOf('read_only').includes('rollup.run'), 'read_only starts nothing');
    assert.ok(!keysOf('support_l1').includes('rollup.run'));
    assert.ok(!keysOf('finance').includes('rollup.run'));
  });

  it('gives notification.edit to nobody but the platform owner', () => {
    for (const role of SYSTEM_ROLES) {
      if (role.key === 'platform_owner') {
        assert.ok(role.permissions.includes('notification.edit'));
        continue;
      }
      assert.ok(
        !role.permissions.includes('notification.edit'),
        `${role.key} should not author notification templates by default`,
      );
    }
  });

  it('no roll-up run, kill switch or run record is left on a provisioning key', () => {
    // The collector's own machinery. The endpoints that SERVE a figure out of a
    // fact table stay on report.view and dashboard.view, which is right: reading
    // yesterday's total is not operating the collector.
    const machinery = ROUTES.filter(
      (r) =>
        r.fullPath === '/rollups/collect' ||
        r.fullPath.startsWith('/rollups/control') ||
        r.fullPath.startsWith('/rollups/runs'),
    );
    assert.equal(machinery.length, 5, 'the collector routes are not all there');
    for (const route of machinery) {
      assert.ok(
        route.permission === 'rollup.view' || route.permission === 'rollup.run',
        `${route.fullPath} is still on ${String(route.permission)}`,
      );
    }
    assert.ok(
      ROUTES.some((r) => r.fullPath.startsWith('/rollups/') && r.permission === 'report.view'),
      'the control: a serving endpoint under /rollups still reads with report.view',
    );
    // Control: the provisioning routes themselves still carry their own keys.
    const provisioning = ROUTES.filter((r) => r.fullPath.startsWith('/provisioning'));
    assert.ok(provisioning.length > 0);
    assert.ok(provisioning.every((r) => String(r.permission).startsWith('provisioning.')));
  });
});

describe('plan.migrate needs a second person only when the price rises', () => {
  const target = (raisesPrice: boolean | null | undefined): TargetInput => ({
    type: 'plan_version',
    id: 'pv-1',
    ...(raisesPrice === undefined ? {} : { raisesPrice }),
  });

  it('asks for one when it raises a price', () => {
    assert.equal(requiresTwoPerson('plan.migrate', target(true)), true);
  });

  it('does not when it lowers or holds the price', () => {
    assert.equal(requiresTwoPerson('plan.migrate', target(false)), false);
  });

  it('fails closed when the target could not say', () => {
    assert.equal(requiresTwoPerson('plan.migrate', target(null)), true);
    assert.equal(requiresTwoPerson('plan.migrate', target(undefined)), true);
    assert.equal(requiresTwoPerson('plan.migrate', null), true);
  });

  // Control: the other conditional keys still resolve the way they always did.
  it('control: credit.issue and admin.grant are unchanged', () => {
    assert.equal(requiresTwoPerson('credit.issue', { type: 'c', id: null, amountMicros: 1 }), false);
    assert.equal(
      requiresTwoPerson('credit.issue', { type: 'c', id: null, amountMicros: 50_000_001 }),
      true,
    );
    assert.equal(requiresTwoPerson('admin.grant', { type: 'r', id: null, roleKey: 'finance' }), false);
    assert.equal(
      requiresTwoPerson('admin.grant', { type: 'r', id: null, roleKey: 'platform_owner' }),
      true,
    );
  });
});
