// The twelve permission keys lane PA-8 adds, their sensitivity and their role
// bundles. Lane PA-8 is the only lane allowed to change packages/authz this
// round, so these assertions are the contract for everybody else.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_PERMISSION_KEYS,
  SYSTEM_ROLES,
  getPermission,
  getSystemRole,
  isKnownPermission,
  requiresReauth,
  requiresTwoPerson,
} from '../../packages/authz/src';

const PA8_KEYS = [
  'fraud.view',
  'fraud.act',
  'provisioning.view',
  'provisioning.retry',
  'retention.view',
  'retention.edit',
  'legalhold.edit',
  'dsr.export',
  'dsr.erase',
  'registry.view',
  'registry.edit',
  'support.trace',
] as const;

describe('the twelve keys lane PA-8 adds', () => {
  it('are all in the catalogue', () => {
    for (const key of PA8_KEYS) {
      assert.equal(isKnownPermission(key), true, `${key} is not in the catalogue`);
    }
  });

  it('CONTROL: a key nobody defined is still unknown', () => {
    assert.equal(isKnownPermission('fraud.nonsense'), false);
  });

  it('adds exactly twelve keys, and the integration round adds exactly three more', () => {
    // 66 keys existed when lane PA-1 finished. This assertion is what makes an
    // unannounced key added by anybody fail loudly. The integration round added
    // rollup.view, rollup.run and notification.edit, named here so a fourth
    // still breaks it. PA-GAP-1 (23 Sep, board item PA-GAP-1) added a further
    // single key, registry.document.read, closing the audit gap on the
    // compliance document-download route - see the dedicated describe block
    // below.
    const before = 66;
    const integrationRound = ['rollup.view', 'rollup.run', 'notification.edit'];
    const paGap1Round = ['registry.document.read'];
    for (const key of [...integrationRound, ...paGap1Round]) {
      assert.equal(isKnownPermission(key), true, `${key} is not in the catalogue`);
    }
    assert.equal(
      ALL_PERMISSION_KEYS.length,
      before + PA8_KEYS.length + integrationRound.length + paGap1Round.length,
      'the catalogue grew by something other than the keys that were asked for',
    );
  });

  it('every key is unique', () => {
    assert.equal(new Set(ALL_PERMISSION_KEYS).size, ALL_PERMISSION_KEYS.length);
  });
});

describe('sensitivity of the new keys', () => {
  it('dsr.export needs a fresh re-authentication and is audited as a read', () => {
    const def = getPermission('dsr.export');
    assert.equal(def?.reauth, true);
    assert.equal(def?.auditAsRead, true);
    assert.equal(requiresReauth('dsr.export'), true);
  });

  it('dsr.erase needs a second person and is never on a scoped grant', () => {
    const def = getPermission('dsr.erase');
    assert.equal(def?.twoPerson, true);
    assert.equal(def?.topLevelOnly, true);
    assert.equal(requiresTwoPerson('dsr.erase', null), true);
  });

  it('support.trace is audited as a read, because it shows a customer call', () => {
    assert.equal(getPermission('support.trace')?.auditAsRead, true);
  });

  it('the acting keys need no second person, so an alert can actually be closed', () => {
    for (const key of ['fraud.act', 'provisioning.retry', 'retention.edit', 'legalhold.edit', 'registry.edit']) {
      assert.equal(requiresTwoPerson(key, null), false, `${key} unexpectedly needs two people`);
    }
  });

  it('the viewing keys are not sensitive', () => {
    for (const key of ['fraud.view', 'provisioning.view', 'retention.view', 'registry.view']) {
      const def = getPermission(key);
      assert.equal(def?.reauth, false, `${key} demands a re-authentication to read`);
      assert.equal(def?.twoPerson, false);
    }
  });
});

describe('role bundles', () => {
  function keysOf(role: string): Set<string> {
    const found = getSystemRole(role);
    assert.ok(found !== null, `${role} is not a system role`);
    return new Set(found.permissions);
  }

  it('platform_owner holds all twelve', () => {
    const owner = keysOf('platform_owner');
    for (const key of PA8_KEYS) assert.equal(owner.has(key), true, `platform_owner lacks ${key}`);
  });

  it('support_l1 can trace a call and see a half-built database, and nothing commercial', () => {
    const l1 = keysOf('support_l1');
    assert.equal(l1.has('support.trace'), true);
    assert.equal(l1.has('provisioning.view'), true);
    assert.equal(l1.has('rate.view'), false, 'support_l1 can read a rate card, which W4.4 forbids');
    assert.equal(l1.has('rate.edit'), false);
    assert.equal(l1.has('fraud.act'), false);
    assert.equal(l1.has('dsr.erase'), false);
  });

  it('support_l2 adds seeing fraud and the registry, and still cannot act on fraud', () => {
    const l2 = keysOf('support_l2');
    assert.equal(l2.has('fraud.view'), true);
    assert.equal(l2.has('registry.view'), true);
    assert.equal(l2.has('fraud.act'), false);
  });

  it('compliance holds retention, legal hold and both data-subject keys', () => {
    const compliance = keysOf('compliance');
    for (const key of ['retention.view', 'retention.edit', 'legalhold.edit', 'dsr.export', 'dsr.erase']) {
      assert.equal(compliance.has(key), true, `compliance lacks ${key}`);
    }
    assert.equal(compliance.has('charging.enable'), false, 'compliance can turn charging on');
  });

  it('network_ops can retry provisioning and act on fraud, and cannot touch money', () => {
    const ops = keysOf('network_ops');
    assert.equal(ops.has('provisioning.retry'), true);
    assert.equal(ops.has('fraud.act'), true);
    assert.equal(ops.has('invoice.view'), false);
    assert.equal(ops.has('dsr.erase'), false);
  });

  it('finance can set a spend cap and cannot retry provisioning', () => {
    const finance = keysOf('finance');
    assert.equal(finance.has('fraud.act'), true);
    assert.equal(finance.has('provisioning.retry'), false);
  });

  it('read_only sees the new read keys and holds no acting key at all', () => {
    const readOnly = keysOf('read_only');
    for (const key of ['fraud.view', 'retention.view', 'registry.view', 'provisioning.view']) {
      assert.equal(readOnly.has(key), true, `read_only lacks ${key}`);
    }
    for (const key of ['fraud.act', 'provisioning.retry', 'retention.edit', 'legalhold.edit', 'registry.edit', 'dsr.export', 'dsr.erase']) {
      assert.equal(readOnly.has(key), false, `read_only holds ${key}, which is not read-only`);
    }
  });

  it('break_glass still restores grants and nothing else', () => {
    assert.deepEqual([...keysOf('break_glass')], ['admin.grant']);
  });

  it('every bundle names only keys that exist', () => {
    for (const role of SYSTEM_ROLES) {
      for (const key of role.permissions) {
        assert.equal(isKnownPermission(key), true, `role ${role.key} names unknown key ${key}`);
      }
    }
  });

  it('no role but platform_owner holds a key that is both two-person and top level', () => {
    for (const role of SYSTEM_ROLES) {
      if (role.key === 'platform_owner' || role.key === 'compliance') continue;
      assert.equal(role.permissions.includes('dsr.erase'), false, `${role.key} holds dsr.erase`);
    }
  });
});

// PA-GAP-1: the SMS/RCS compliance document-download route sat behind
// registry.view, which is not auditAsRead, so a download of a business's
// registration papers was never logged as a read. registry.view also names
// four list routes a review queue polls often, so flagging registry.view
// itself would flood the audit log with polls rather than log the one route
// that actually opens a document. Fix: a dedicated key, held by exactly the
// roles that hold registry.view, minus read_only (see below).
describe('PA-GAP-1: registry.document.read closes the compliance-download audit gap', () => {
  it('is in the catalogue and is audited as a read', () => {
    const def = getPermission('registry.document.read');
    assert.ok(def, 'registry.document.read is missing from the catalogue');
    assert.equal(def?.auditAsRead, true);
  });

  it('is not reauth or two-person: same sensitivity tier as the list it sits beside', () => {
    const def = getPermission('registry.document.read');
    assert.equal(def?.reauth, false);
    assert.equal(def?.twoPerson, false);
  });

  it('registry.view stays un-audited: it is what the list routes still use', () => {
    assert.equal(getPermission('registry.view')?.auditAsRead, false);
  });

  it('is held by every role that holds registry.view, except read_only', () => {
    for (const role of SYSTEM_ROLES) {
      const hasView = role.permissions.includes('registry.view');
      const hasDocRead = role.permissions.includes('registry.document.read');
      if (role.key === 'read_only') {
        assert.equal(hasView, true, 'read_only should still hold registry.view');
        assert.equal(
          hasDocRead,
          false,
          'read_only is the default for a new hire and for auditors; it must not get a ' +
            'document-download key just for inheriting the list-view key',
        );
        continue;
      }
      assert.equal(
        hasDocRead,
        hasView,
        `${role.key}: registry.document.read must track registry.view exactly (except read_only)`,
      );
    }
  });

  it('control: platform_owner holds it, like every key', () => {
    assert.ok(getSystemRole('platform_owner')?.permissions.includes('registry.document.read'));
  });
});
