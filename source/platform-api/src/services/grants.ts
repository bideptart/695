import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { GrantInput } from '../../packages/authz/src';
import { control } from '../db/pool';
import { rows } from '../db/query';

interface GrantRow extends RowDataPacket {
  uuid: string;
  admin_user_uuid: string;
  role_uuid: string;
  role_key: string;
  is_system: number;
  scope_kind: 'all' | 'organisation' | 'company';
  scope_organisations: unknown;
  scope_companies: unknown;
  includes_future: number;
  granted_at: Date;
  created_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
}

function toList(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Every live and dead grant for one admin, shaped for the decision function. */
export async function loadGrants(adminUuid: string, pool: Pool = control()): Promise<GrantInput[]> {
  const grantRows = await rows<GrantRow>(
    pool,
    `SELECT g.uuid, g.admin_user_uuid, g.role_uuid, r.role_key, r.is_system,
            g.scope_kind, g.scope_organisations, g.scope_companies, g.includes_future,
            g.granted_at, g.created_at, g.expires_at, g.revoked_at
       FROM admin_grant g
       JOIN admin_role r ON r.uuid = g.role_uuid
      WHERE g.admin_user_uuid = ?`,
    [adminUuid],
  );
  if (grantRows.length === 0) return [];

  const roleUuids = [...new Set(grantRows.map((g) => g.role_uuid))];
  const permRows = await rows<RowDataPacket & { role_uuid: string; permission_key: string }>(
    pool,
    `SELECT role_uuid, permission_key FROM admin_role_permission
      WHERE role_uuid IN (${roleUuids.map(() => '?').join(',')})`,
    roleUuids,
  );
  const byRole = new Map<string, string[]>();
  for (const p of permRows) {
    const list = byRole.get(p.role_uuid);
    if (list) list.push(p.permission_key);
    else byRole.set(p.role_uuid, [p.permission_key]);
  }

  return grantRows.map((g) => ({
    uuid: g.uuid,
    adminUuid: g.admin_user_uuid,
    role: {
      key: g.role_key,
      isSystem: g.is_system === 1,
      permissions: byRole.get(g.role_uuid) ?? [],
    },
    scopeKind: g.scope_kind,
    organisationUuids: toList(g.scope_organisations),
    companyUuids: toList(g.scope_companies),
    includesFuture: g.includes_future === 1,
    createdAtMs: (g.granted_at ?? g.created_at).getTime(),
    expiresAtMs: g.expires_at === null ? null : g.expires_at.getTime(),
    revokedAtMs: g.revoked_at === null ? null : g.revoked_at.getTime(),
  }));
}

export function liveGrants(grants: readonly GrantInput[], now = Date.now()): GrantInput[] {
  return grants.filter(
    (g) =>
      (g.revokedAtMs === null || g.revokedAtMs > now) &&
      (g.expiresAtMs === null || g.expiresAtMs > now),
  );
}

/** The union of permission keys an admin actually holds right now. */
export function heldKeys(grants: readonly GrantInput[], now = Date.now()): Set<string> {
  const keys = new Set<string>();
  for (const g of liveGrants(grants, now)) for (const k of g.role.permissions) keys.add(k);
  return keys;
}

export function heldRoleKeys(grants: readonly GrantInput[], now = Date.now()): Set<string> {
  return new Set(liveGrants(grants, now).map((g) => g.role.key));
}
