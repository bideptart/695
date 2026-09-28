import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { PERMISSION_CATALOGUE, SYSTEM_ROLES } from '../../packages/authz/src';
import { control } from './pool';
import { exec, one } from './query';

export interface SeedReport {
  permissions: number;
  roles: number;
  rolePermissions: number;
  removedPermissions: string[];
}

/**
 * Makes the database agree with the catalogue in packages/authz. Safe to re-run:
 * it is the authz package that is authoritative, never the table.
 */
export async function seedCatalogue(pool: Pool = control()): Promise<SeedReport> {
  for (const p of PERMISSION_CATALOGUE) {
    await exec(
      pool,
      `INSERT INTO admin_permission (permission_key, description, reauth, two_person, top_level_only, audit_as_read)
       VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE description = VALUES(description), reauth = VALUES(reauth),
         two_person = VALUES(two_person), top_level_only = VALUES(top_level_only),
         audit_as_read = VALUES(audit_as_read)`,
      [
        p.key,
        p.description,
        p.reauth ? 1 : 0,
        p.twoPerson === true ? 'yes' : p.twoPerson === 'conditional' ? 'conditional' : 'no',
        p.topLevelOnly ? 1 : 0,
        p.auditAsRead ? 1 : 0,
      ],
    );
  }

  const keys = PERMISSION_CATALOGUE.map((p) => p.key);
  const stale = await exec(
    pool,
    `DELETE FROM admin_permission WHERE permission_key NOT IN (${keys.map(() => '?').join(',')})`,
    keys,
  );

  let rolePermissions = 0;
  for (const role of SYSTEM_ROLES) {
    const existing = await one<{ uuid: string } & import('mysql2/promise').RowDataPacket>(
      pool,
      'SELECT uuid FROM admin_role WHERE role_key = ?',
      [role.key],
    );
    const uuid = existing?.uuid ?? randomUUID();
    await exec(
      pool,
      `INSERT INTO admin_role (uuid, role_key, name, description, is_system, alerts_on_use)
       VALUES (?,?,?,?,1,?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description),
         is_system = 1, alerts_on_use = VALUES(alerts_on_use)`,
      [uuid, role.key, role.name, role.description, role.alertsOnUse ? 1 : 0],
    );
    await exec(pool, 'DELETE FROM admin_role_permission WHERE role_uuid = ?', [uuid]);
    for (const key of role.permissions) {
      await exec(
        pool,
        'INSERT INTO admin_role_permission (role_uuid, permission_key) VALUES (?,?)',
        [uuid, key],
      );
      rolePermissions += 1;
    }
  }

  return {
    permissions: PERMISSION_CATALOGUE.length,
    roles: SYSTEM_ROLES.length,
    rolePermissions,
    removedPermissions: stale.affectedRows > 0 ? [`${stale.affectedRows} stale key(s)`] : [],
  };
}
