import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTACT_KIND,
  defaultKindForPath,
  groupLabel,
  isLeadKind,
  kindFromIsLead,
  kindLabel,
  kindRequiredForGroup,
  toContactKind,
} from './contact-kind';

test('the leads route defaults to LEAD, however it is spelled', () => {
  for (const path of [
    '/campaign/leads',
    '/campaign/leads/',
    '/campaign/leads/contact-logs',
    '/campaign/leads?tab=groups',
    '/CAMPAIGN/LEADS',
  ]) {
    assert.equal(defaultKindForPath(path), CONTACT_KIND.LEAD, path);
  }
});

test('every other route defaults to CONTACT', () => {
  for (const path of ['/contact', '/', '/campaign', '/campaign/campaigns', '']) {
    assert.equal(defaultKindForPath(path), CONTACT_KIND.CONTACT, path);
  }
});

test('a route that merely contains the word "lead" is not a lead route', () => {
  /* The old `pathname.includes('lead')` rule turned these into lead lists. */
  assert.equal(defaultKindForPath('/campaign/lead-scoring'), CONTACT_KIND.CONTACT);
  assert.equal(defaultKindForPath('/reports/leaderboard'), CONTACT_KIND.CONTACT);
  assert.equal(defaultKindForPath('/contact/leads-imported'), CONTACT_KIND.CONTACT);
});

test('missing and malformed paths fall back to CONTACT rather than throwing', () => {
  assert.equal(defaultKindForPath(undefined), CONTACT_KIND.CONTACT);
  assert.equal(defaultKindForPath(null), CONTACT_KIND.CONTACT);
});

test('toContactKind accepts what the API returns and rejects the rest', () => {
  assert.equal(toContactKind('LEAD'), CONTACT_KIND.LEAD);
  assert.equal(toContactKind('lead'), CONTACT_KIND.LEAD);
  assert.equal(toContactKind(' Lead '), CONTACT_KIND.LEAD);
  assert.equal(toContactKind('CONTACT'), CONTACT_KIND.CONTACT);
  assert.equal(toContactKind(undefined), CONTACT_KIND.CONTACT);
  assert.equal(toContactKind('nonsense'), CONTACT_KIND.CONTACT);
});

test('toContactKind honours an explicit fallback', () => {
  assert.equal(toContactKind(undefined, CONTACT_KIND.LEAD), CONTACT_KIND.LEAD);
  assert.equal(toContactKind('CONTACT', CONTACT_KIND.LEAD), CONTACT_KIND.LEAD);
});

test('isLead bridges to a kind', () => {
  assert.equal(kindFromIsLead(true), CONTACT_KIND.LEAD);
  assert.equal(kindFromIsLead(false), CONTACT_KIND.CONTACT);
  assert.equal(isLeadKind(CONTACT_KIND.LEAD), true);
  assert.equal(isLeadKind(CONTACT_KIND.CONTACT), false);
});

test('a record added to a lead list must itself be a LEAD', () => {
  /* The whole point: campaign-api drops CONTACT-typed records from a lead
     list without saying so. */
  assert.equal(kindRequiredForGroup(CONTACT_KIND.LEAD), CONTACT_KIND.LEAD);
  assert.equal(kindRequiredForGroup(CONTACT_KIND.CONTACT), CONTACT_KIND.CONTACT);
});

test('labels read the way the screens need them', () => {
  assert.equal(kindLabel(CONTACT_KIND.LEAD), 'Lead');
  assert.equal(kindLabel(CONTACT_KIND.LEAD, { plural: true }), 'Leads');
  assert.equal(kindLabel(CONTACT_KIND.CONTACT, { lower: true }), 'contact');
  assert.equal(kindLabel(CONTACT_KIND.CONTACT, { plural: true, lower: true }), 'contacts');
  assert.equal(groupLabel(CONTACT_KIND.LEAD), 'Lead list');
  assert.equal(groupLabel(CONTACT_KIND.CONTACT), 'Contact group');
});
