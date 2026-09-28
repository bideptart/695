// System role bundles (contract 3.3, pack section 5). Seeded, not editable.

import type { PermissionKey } from './types';
import { ALL_PERMISSION_KEYS } from './permissions';

export type SystemRoleKey =
  | 'break_glass'
  | 'platform_owner'
  | 'finance'
  | 'support_l1'
  | 'support_l2'
  | 'network_ops'
  | 'compliance'
  | 'read_only';

export interface SystemRoleDef {
  key: SystemRoleKey;
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
  /** Every use of this role raises an alert. */
  alertsOnUse: boolean;
}

const SUPPORT_L1: readonly PermissionKey[] = [
  'company.view',
  'dashboard.view',
  'report.view',
  'call.view',
  'sms.view',
  'meeting.view',
  'did.view',
  'carrier.view',
  'alert.view',
  'notification.view',
  'organisation.view',
  'impersonate.start',
  'impersonate.stop',
  'impersonate.view',
  'support.trace',
  'provisioning.view',
];

const SUPPORT_L2: readonly PermissionKey[] = [
  ...SUPPORT_L1,
  'number.order',
  'number.assign',
  'number.release',
  'did.edit',
  'notification.send',
  'credit.issue',
  'payment.retry',
  'fraud.view',
  'registry.view',
  'registry.document.read',
];

export const SYSTEM_ROLES: readonly SystemRoleDef[] = Object.freeze([
  {
    key: 'break_glass',
    name: 'Break-glass owner',
    description: 'Restores admin rights and nothing else. Every use alerts.',
    permissions: ['admin.grant'],
    alertsOnUse: true,
  },
  {
    key: 'platform_owner',
    name: 'Platform owner',
    description: 'Everything, including granting roles.',
    permissions: ALL_PERMISSION_KEYS,
    alertsOnUse: false,
  },
  {
    key: 'finance',
    name: 'Finance',
    description: 'Plans, rates, cost, invoices, credits, dunning. No customer data, no recordings.',
    permissions: [
      'company.view',
      'dashboard.view',
      'report.view',
      'billing.view',
      'plan.view',
      'plan.edit',
      'plan.publish',
      'plan.migrate',
      'rate.view',
      'rate.edit',
      'rate.publish',
      'carrier.view',
      'cost.view',
      'cost.edit',
      'margin.view',
      'invoice.view',
      'invoice.issue',
      'invoice.void',
      'credit.issue',
      'payment.retry',
      'dunning.override',
      'charging.enable',
      'addon.view',
      'addon.edit',
      'fraud.view',
      'fraud.act',
    ],
    alertsOnUse: false,
  },
  {
    key: 'support_l1',
    name: 'Support L1',
    description: 'Reads a company and its calls, starts an impersonation. Changes nothing commercial.',
    permissions: SUPPORT_L1,
    alertsOnUse: false,
  },
  {
    key: 'support_l2',
    name: 'Support L2',
    description: 'Support L1 plus numbers, re-sends and a bounded credit.',
    permissions: SUPPORT_L2,
    alertsOnUse: false,
  },
  {
    key: 'network_ops',
    name: 'Network operations',
    description: 'Carriers, numbers, quality, alerts. No money, no personal data.',
    permissions: [
      'company.view',
      'dashboard.view',
      'report.view',
      'organisation.view',
      'carrier.view',
      'carrier.edit',
      'did.view',
      'did.edit',
      'did.import',
      'did.release',
      'number.order',
      'number.assign',
      'number.release',
      'alert.view',
      'alert.edit',
      'call.view',
      'fraud.view',
      'fraud.act',
      'provisioning.view',
      'provisioning.retry',
      'registry.view',
      'registry.edit',
      'registry.document.read',
      'support.trace',
      // The nightly collector is network operations' job, not a provisioning one.
      'rollup.view',
      'rollup.run',
    ],
    alertsOnUse: false,
  },
  {
    key: 'compliance',
    name: 'Compliance',
    description: 'Retention, legal hold, the audit log. Cannot change configuration.',
    permissions: [
      'audit.view',
      'company.view',
      'report.view',
      'report.export.pii',
      'recording.play',
      'recording.export',
      'dnc.view',
      'impersonate.view',
      'approval.view',
      'retention.view',
      'retention.edit',
      'legalhold.edit',
      'dsr.export',
      'dsr.erase',
      'registry.view',
      'registry.edit',
      'registry.document.read',
      'fraud.view',
    ],
    alertsOnUse: false,
  },
  {
    key: 'read_only',
    name: 'Read only',
    description: 'Sees; touches nothing. The default for a new hire and for auditors.',
    permissions: [
      'company.view',
      'dashboard.view',
      'report.view',
      'plan.view',
      'rate.view',
      'did.view',
      'carrier.view',
      'addon.view',
      'ai.view',
      'alert.view',
      'notification.view',
      'dnc.view',
      'organisation.view',
      'call.view',
      'sms.view',
      'meeting.view',
      'fraud.view',
      'retention.view',
      'registry.view',
      'provisioning.view',
      'rollup.view',
    ],
    alertsOnUse: false,
  },
]);

const SYSTEM_BY_KEY: ReadonlyMap<string, SystemRoleDef> = new Map(
  SYSTEM_ROLES.map((r) => [r.key, r]),
);

export function getSystemRole(key: string): SystemRoleDef | null {
  return SYSTEM_BY_KEY.get(key) ?? null;
}

export function isSystemRole(key: string): boolean {
  return SYSTEM_BY_KEY.has(key);
}
