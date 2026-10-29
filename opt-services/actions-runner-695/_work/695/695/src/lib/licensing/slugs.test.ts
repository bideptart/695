import test from 'node:test';
import assert from 'node:assert/strict';
import { LICENSING_SLUGS, slugOf, tabOfSlug, tabPath, tabSlugFromPath } from '../../pages/admin-settings/licensing/slugs';

test('every Billing tab has its own address and it reads back to the same tab', () => {
  for (const id of ['my-plans', 'subscription', 'locations', 'license-assignment', 'add-ons', 'usage', 'billing-orders']) {
    const path = tabPath(id);
    assert.equal(tabOfSlug(tabSlugFromPath(path)), id, path);
    assert.equal(tabOfSlug(tabSlugFromPath(`${path}/people`)), id, `${path}/people`);
  }
});

test('the two tabs whose names belong to older billing pages use their own word', () => {
  assert.equal(slugOf('usage'), 'usage-limits');
  assert.equal(slugOf('add-ons'), 'addons');
  assert.ok(!LICENSING_SLUGS.includes('usage') && !LICENSING_SLUGS.includes('add-ons'));
});

test('an address outside Billing has no tab', () => {
  assert.equal(tabSlugFromPath('/admin-settings/people'), '');
  assert.equal(tabSlugFromPath('/admin-settings/billing'), '');
});
