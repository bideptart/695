#!/usr/bin/env node
// Creates the first platform owner. Prints no password, token or secret.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import type { RowDataPacket } from 'mysql2/promise';
import { closePools, control, main } from '../db/pool';
import { exec, one, scalar } from '../db/query';
import { seedCatalogue } from '../db/seed';
import { hashPassword } from '../services/admins';

/** A flag with a value: --email someone@example.com */
function flag(name: string): string | null {
  const at = process.argv.indexOf(`--${name}`);
  if (at === -1) return null;
  const value = process.argv[at + 1];
  return value === undefined || value.startsWith('--') ? null : value;
}

/** A flag on its own: --force */
function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function findLegacyAdminUuid(): Promise<string | null> {
  const given = flag('legacy-admin-uuid');
  if (given !== null) return given;
  try {
    const found = await one<RowDataPacket & { uuid: string }>(
      main(),
      'SELECT uuid FROM admins ORDER BY id ASC LIMIT 1',
    );
    return found?.uuid ?? null;
  } catch {
    return null;
  }
}

async function run(): Promise<void> {
  const email = flag('email');
  if (email === null) {
    throw new Error('--email is required. Example: npm run bootstrap -- --email owner@example.com');
  }

  const seeded = await seedCatalogue();
  process.stdout.write(
    `catalogue seeded: ${seeded.permissions} permissions, ${seeded.roles} system roles, ${seeded.rolePermissions} role links\n`,
  );

  const existingOwners = await scalar<number>(
    control(),
    `SELECT COUNT(*) AS c FROM admin_grant g JOIN admin_role r ON r.uuid = g.role_uuid
      WHERE r.role_key = 'platform_owner' AND g.revoked_at IS NULL`,
  );
  if ((existingOwners ?? 0) > 0 && !hasFlag('force')) {
    process.stdout.write('a platform owner already exists; nothing to do (pass --force to add another)\n');
    return;
  }

  const legacyUuid = await findLegacyAdminUuid();
  const password = process.env['BOOTSTRAP_PASSWORD'] ?? null;
  const inviteOut = flag('invite-out');

  const existing = await one<RowDataPacket & { uuid: string }>(
    control(),
    'SELECT uuid FROM admin_user WHERE email = ?',
    [email.toLowerCase()],
  );
  let adminUuid = existing?.uuid ?? randomUUID();

  if (existing === null) {
    if (password !== null) {
      await exec(
        control(),
        `INSERT INTO admin_user (uuid, email, full_name, password_hash, status, legacy_admin_uuid)
         VALUES (?,?,?,?, 'active', ?)`,
        [adminUuid, email.toLowerCase(), flag('name'), await hashPassword(password), legacyUuid],
      );
    } else {
      if (inviteOut === null) {
        throw new Error(
          'Set BOOTSTRAP_PASSWORD in the environment, or pass --invite-out <file> to write a one-time invitation.',
        );
      }
      const token = randomBytes(32).toString('base64url');
      await exec(
        control(),
        `INSERT INTO admin_user (uuid, email, full_name, status, invite_token_hash, invite_expires_at, legacy_admin_uuid)
         VALUES (?,?,?, 'invited', ?, DATE_ADD(NOW(), INTERVAL 2 DAY), ?)`,
        [
          adminUuid,
          email.toLowerCase(),
          flag('name'),
          createHash('sha256').update(token).digest('hex'),
          legacyUuid,
        ],
      );
      writeFileSync(inviteOut, `${token}\n`, { mode: 0o600 });
      process.stdout.write(`invitation written to ${inviteOut} (mode 0600)\n`);
    }
  } else {
    adminUuid = existing.uuid;
    if (legacyUuid !== null) {
      await exec(control(), 'UPDATE admin_user SET legacy_admin_uuid = ? WHERE uuid = ?', [legacyUuid, adminUuid]);
    }
    process.stdout.write('account already existed; it was linked and left as it is\n');
  }

  const role = await one<RowDataPacket & { uuid: string }>(
    control(),
    `SELECT uuid FROM admin_role WHERE role_key = 'platform_owner'`,
  );
  if (role === null) throw new Error('platform_owner role is missing after seeding');

  const grantUuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO admin_grant (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations,
       scope_companies, includes_future, granted_by, granted_at)
     VALUES (?,?,?, 'all', '[]', '[]', 1, ?, NOW())`,
    [grantUuid, adminUuid, role.uuid, adminUuid],
  );

  process.stdout.write(
    `platform owner ready\n  admin uuid: ${adminUuid}\n  email: ${email.toLowerCase()}\n` +
      `  legacy admins row: ${legacyUuid ?? 'not found — pass --legacy-admin-uuid'}\n` +
      `  grant: ${grantUuid} (scope all, includes future)\n`,
  );
}

run()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void closePools();
  });
