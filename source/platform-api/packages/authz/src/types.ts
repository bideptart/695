// Contract 3.2. Zero dependencies: this file must not import anything.

export type PermissionKey = string;

export type Outcome = 'allow' | 'refuse' | 'pending';

export type GrantScopeKind = 'all' | 'organisation' | 'company';

export interface AdminInput {
  uuid: string;
  email: string;
  status: 'active' | 'invited' | 'disabled';
}

export interface RoleInput {
  key: string;
  isSystem: boolean;
  permissions: readonly PermissionKey[];
}

export interface GrantInput {
  uuid: string;
  adminUuid: string;
  role: RoleInput;
  scopeKind: GrantScopeKind;
  organisationUuids: readonly string[];
  companyUuids: readonly string[];
  includesFuture: boolean;
  createdAtMs: number;
  expiresAtMs: number | null;
  revokedAtMs: number | null;
}

export interface TargetInput {
  type: string;
  id: string | null;
  organisationUuid?: string | null;
  companyUuid?: string | null;
  createdAtMs?: number | null;
  amountMicros?: number | null;
  roleKey?: string | null;
  /** plan.migrate: true when this migration raises the price for at least one customer. */
  raisesPrice?: boolean | null;
}

export interface ApprovalInput {
  uuid: string;
  permissionKey: PermissionKey;
  requestedByUuid: string;
  approvedByUuid: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'consumed' | 'expired';
  expiresAtMs: number;
  consumedAtMs: number | null;
}

export interface DecisionRequest {
  admin: AdminInput | null;
  grants: readonly GrantInput[];
  permission: PermissionKey | null;
  target: TargetInput | null;
  now: number;
  reauthAt: number | null;
  approval: ApprovalInput | null;
}

export interface Decision {
  outcome: Outcome;
  status: 200 | 401 | 403 | 202;
  reason: string;
  grantUuid: string | null;
  requiresReauth: boolean;
  requiresTwoPerson: boolean;
  breakGlass: boolean;
}
