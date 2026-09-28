import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { PERMISSION_CATALOGUE, isSystemRole } from '../../../packages/authz/src';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows, scalar } from '../../db/query';
import { findAdminByUuid, hashPassword } from '../../services/admins';
import { raiseAlert } from '../../services/alerts';
import { loadGrants } from '../../services/grants';
import { revokeAllSessionsFor } from '../../services/sessions';
import { applyGrantRules, checkLastPlatformOwner } from './grant-rules';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const inviteSchema = Joi.object({
  email: Joi.string().email({ tlds: { allow: false } }).max(190).required(),
  full_name: Joi.string().max(190).allow(null, '').default(null),
});

const grantSchema = Joi.object({
  admin_user_uuid: Joi.string().guid().required(),
  role_key: Joi.string().max(64).required(),
  scope_kind: Joi.string().valid('all', 'organisation', 'company').required(),
  organisation_uuids: Joi.array().items(Joi.string().guid()).default([]),
  company_uuids: Joi.array().items(Joi.string().guid()).default([]),
  includes_future: Joi.boolean().default(false),
  expires_at: Joi.date().iso().allow(null).default(null),
  approval_reason: Joi.string().max(500).allow(null, '').default(null),
});

const roleSchema = Joi.object({
  role_key: Joi.string().pattern(/^[a-z0-9_]{3,64}$/).required(),
  name: Joi.string().max(190).required(),
  description: Joi.string().max(255).allow(null, '').default(null),
  permissions: Joi.array().items(Joi.string().max(64)).min(1).required(),
});

interface RoleRow extends RowDataPacket {
  uuid: string;
  role_key: string;
  name: string;
  description: string | null;
  is_system: number;
  alerts_on_use: number;
}

async function roleByKey(key: string): Promise<RoleRow | null> {
  return one<RoleRow>(control(), 'SELECT * FROM admin_role WHERE role_key = ?', [key]);
}

async function permissionsOfRole(roleUuid: string): Promise<string[]> {
  const found = await rows<RowDataPacket & { permission_key: string }>(
    control(),
    'SELECT permission_key FROM admin_role_permission WHERE role_uuid = ?',
    [roleUuid],
  );
  return found.map((r) => r.permission_key);
}

export const identityModule: ModuleDef = {
  name: 'identity',
  basePath: '/identity',
  routes: [
    {
      method: 'get',
      path: '/permissions',
      summary: 'The permission catalogue',
      permission: 'admin.view',
      handler: (_req: Request, res: Response): void => {
        sendList(res, PERMISSION_CATALOGUE.map((p) => ({ ...p })));
      },
    },
    {
      method: 'get',
      path: '/admins',
      summary: 'List platform administrators',
      permission: 'admin.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        const found = await rows(
          control(),
          `SELECT uuid, email, full_name, status, legacy_admin_uuid, mfa_enrolled_at,
                  last_login_at, locked_until, created_at
             FROM admin_user ORDER BY id ASC`,
        );
        sendList(res, found);
      },
    },
    {
      method: 'post',
      path: '/admins',
      summary: 'Invite a platform administrator',
      permission: 'admin.invite',
      validate: { body: inviteSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { email: string; full_name: string | null };
        const email = body.email.toLowerCase();
        const existing = await one(control(), 'SELECT uuid FROM admin_user WHERE email = ?', [email]);
        if (existing !== null) throw ApiError.conflict('ADMIN_EXISTS', 'That email already has an account.');

        const uuid = randomUUID();
        const inviteToken = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256').update(inviteToken).digest('hex');
        await exec(
          control(),
          `INSERT INTO admin_user (uuid, email, full_name, status, invite_token_hash, invite_expires_at, created_by)
           VALUES (?,?,?, 'invited', ?, DATE_ADD(NOW(), INTERVAL 7 DAY), ?)`,
          [uuid, email, body.full_name, tokenHash, actor.uuid],
        );
        recordChanges(req, { invited: email, uuid });
        ctxOf(req).target = { type: 'admin_user', id: uuid };
        sendItem(res, { uuid, email, status: 'invited', invite_token: inviteToken }, 201);
      },
    },
    {
      method: 'post',
      path: '/admins/accept-invite',
      summary: 'Set a password with an invite token',
      public: true,
      validate: {
        body: Joi.object({
          invite_token: Joi.string().max(256).required(),
          password: Joi.string().min(12).max(512).required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { invite_token: string; password: string };
        const tokenHash = createHash('sha256').update(body.invite_token).digest('hex');
        const admin = await one<RowDataPacket & { uuid: string; email: string }>(
          control(),
          `SELECT uuid, email FROM admin_user
            WHERE invite_token_hash = ? AND status = 'invited' AND invite_expires_at > NOW()`,
          [tokenHash],
        );
        if (admin === null) throw ApiError.badRequest('INVITE_NOT_VALID', 'That invitation is not valid any more.');
        await exec(
          control(),
          `UPDATE admin_user
              SET password_hash = ?, status = 'active', invite_token_hash = NULL, invite_expires_at = NULL
            WHERE uuid = ?`,
          [await hashPassword(body.password), admin.uuid],
        );
        ctxOf(req).target = { type: 'admin_user', id: admin.uuid };
        sendItem(res, { uuid: admin.uuid, status: 'active' });
      },
    },
    {
      method: 'post',
      path: '/admins/:uuid/disable',
      summary: 'Disable a platform administrator and end their sessions',
      permission: 'admin.disable',
      validate: { params: uuidParam, body: Joi.object({ reason: Joi.string().max(255).allow('', null) }) },
      target: (req) => ({ type: 'admin_user', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const uuid = req.params['uuid'] as string;
        const admin = await findAdminByUuid(uuid);
        if (admin === null) throw ApiError.notFound('ADMIN_NOT_FOUND', 'No such administrator.');

        const ownerGrants = await scalar<number>(
          control(),
          `SELECT COUNT(*) AS c FROM admin_grant g JOIN admin_role r ON r.uuid = g.role_uuid
            WHERE r.role_key = 'platform_owner' AND g.revoked_at IS NULL
              AND (g.expires_at IS NULL OR g.expires_at > NOW())
              AND g.admin_user_uuid IN (SELECT uuid FROM admin_user WHERE status = 'active')`,
        );
        const theirOwnerGrants = await scalar<number>(
          control(),
          `SELECT COUNT(*) AS c FROM admin_grant g JOIN admin_role r ON r.uuid = g.role_uuid
            WHERE r.role_key = 'platform_owner' AND g.revoked_at IS NULL
              AND (g.expires_at IS NULL OR g.expires_at > NOW()) AND g.admin_user_uuid = ?`,
          [uuid],
        );
        if ((theirOwnerGrants ?? 0) > 0 && (ownerGrants ?? 0) <= (theirOwnerGrants ?? 0)) {
          throw ApiError.conflict(
            'LAST_PLATFORM_OWNER',
            'This is the last platform owner. Give somebody else that role first.',
          );
        }

        await exec(
          control(),
          `UPDATE admin_user SET status = 'disabled', disabled_at = NOW(), disabled_by = ? WHERE uuid = ?`,
          [actor.uuid, uuid],
        );
        const ended = await revokeAllSessionsFor(uuid, 'ADMIN_DISABLED');
        recordChanges(req, { status: 'disabled', sessions_ended: ended });
        sendItem(res, { uuid, status: 'disabled', sessions_ended: ended });
      },
    },
    {
      method: 'post',
      path: '/admins/:uuid/enable',
      summary: 'Let a disabled administrator sign in again',
      permission: 'admin.disable',
      validate: { params: uuidParam, body: Joi.object({ reason: Joi.string().max(255).allow('', null) }) },
      target: (req) => ({ type: 'admin_user', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const admin = await findAdminByUuid(uuid);
        if (admin === null) throw ApiError.notFound('ADMIN_NOT_FOUND', 'No such administrator.');
        const status = admin.password_hash === null ? 'invited' : 'active';
        await exec(
          control(),
          'UPDATE admin_user SET status = ?, disabled_at = NULL, disabled_by = NULL WHERE uuid = ?',
          [status, uuid],
        );
        recordChanges(req, { status });
        sendItem(res, { uuid, status });
      },
    },
    {
      method: 'get',
      path: '/roles',
      summary: 'List system and custom roles',
      permission: 'admin.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        const roleRows = await rows<RoleRow>(control(), 'SELECT * FROM admin_role ORDER BY is_system DESC, id ASC');
        const out = [];
        for (const role of roleRows) {
          out.push({
            uuid: role.uuid,
            role_key: role.role_key,
            name: role.name,
            description: role.description,
            is_system: role.is_system === 1,
            alerts_on_use: role.alerts_on_use === 1,
            permissions: (await permissionsOfRole(role.uuid)).sort(),
          });
        }
        sendList(res, out);
      },
    },
    {
      method: 'post',
      path: '/roles',
      summary: 'Create a custom role',
      permission: 'admin.role.edit',
      validate: { body: roleSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { role_key: string; name: string; description: string | null; permissions: string[] };
        if (isSystemRole(body.role_key)) {
          throw ApiError.conflict('SYSTEM_ROLE', 'That name belongs to a built-in role.');
        }
        const known = new Set(PERMISSION_CATALOGUE.map((p) => p.key));
        const unknown = body.permissions.filter((k) => !known.has(k));
        if (unknown.length > 0) {
          throw ApiError.badRequest('UNKNOWN_PERMISSION_KEY', `Not in the catalogue: ${unknown.join(', ')}`);
        }
        // A custom role may not carry a capability its author does not hold.
        const grants = await loadGrants(actor.uuid);
        const verdict = applyGrantRules(grants, {
          roleKey: body.role_key,
          rolePermissions: body.permissions,
          scopeKind: 'all',
          organisationUuids: [],
          companyUuids: [],
          includesFuture: false,
        });
        if (!verdict.ok) throw ApiError.forbidden(verdict.code, verdict.message);

        const existing = await roleByKey(body.role_key);
        if (existing !== null) throw ApiError.conflict('ROLE_EXISTS', 'A role with that name already exists.');

        const uuid = randomUUID();
        await exec(
          control(),
          'INSERT INTO admin_role (uuid, role_key, name, description, is_system, created_by) VALUES (?,?,?,?,0,?)',
          [uuid, body.role_key, body.name, body.description, actor.uuid],
        );
        for (const key of [...new Set(body.permissions)]) {
          await exec(
            control(),
            'INSERT INTO admin_role_permission (role_uuid, permission_key) VALUES (?,?)',
            [uuid, key],
          );
        }
        recordChanges(req, { role_key: body.role_key, permissions: body.permissions.length });
        ctxOf(req).target = { type: 'admin_role', id: uuid };
        sendItem(res, { uuid, role_key: body.role_key }, 201);
      },
    },
    {
      method: 'delete',
      path: '/roles/:uuid',
      summary: 'Delete a custom role that nobody holds',
      permission: 'admin.role.edit',
      validate: { params: uuidParam },
      target: (req) => ({ type: 'admin_role', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const role = await one<RoleRow>(control(), 'SELECT * FROM admin_role WHERE uuid = ?', [uuid]);
        if (role === null) throw ApiError.notFound('ROLE_NOT_FOUND', 'No such role.');
        if (role.is_system === 1) throw ApiError.conflict('SYSTEM_ROLE', 'Built-in roles cannot be deleted.');
        const inUse = await scalar<number>(
          control(),
          'SELECT COUNT(*) AS c FROM admin_grant WHERE role_uuid = ? AND revoked_at IS NULL',
          [uuid],
        );
        if ((inUse ?? 0) > 0) throw ApiError.conflict('ROLE_IN_USE', 'Somebody still holds that role.');
        await exec(control(), 'DELETE FROM admin_role_permission WHERE role_uuid = ?', [uuid]);
        await exec(control(), 'DELETE FROM admin_role WHERE uuid = ?', [uuid]);
        recordChanges(req, { deleted_role: role.role_key });
        sendItem(res, { deleted: true });
      },
    },
    {
      method: 'get',
      path: '/grants',
      summary: 'List grants',
      permission: 'admin.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        const found = await rows(
          control(),
          `SELECT g.uuid, g.admin_user_uuid, u.email AS admin_email, r.role_key, g.scope_kind,
                  g.scope_organisations, g.scope_companies, g.includes_future, g.granted_by,
                  g.granted_at, g.expires_at, g.revoked_at, g.revoke_reason
             FROM admin_grant g
             JOIN admin_role r ON r.uuid = g.role_uuid
             JOIN admin_user u ON u.uuid = g.admin_user_uuid
            ORDER BY g.id DESC LIMIT 500`,
        );
        sendList(res, found);
      },
    },
    {
      method: 'post',
      path: '/grants',
      summary: 'Grant a role over a scope',
      permission: 'admin.grant',
      validate: { body: grantSchema },
      target: (req) => {
        const body = req.body as { role_key?: string; admin_user_uuid?: string };
        return { type: 'admin_grant', id: body.admin_user_uuid ?? null, roleKey: body.role_key ?? null };
      },
      approvalPayload: (req) => {
        const b = req.body as Record<string, unknown>;
        return {
          admin_user_uuid: b['admin_user_uuid'],
          role_key: b['role_key'],
          scope_kind: b['scope_kind'],
          organisation_uuids: b['organisation_uuids'],
          company_uuids: b['company_uuids'],
          includes_future: b['includes_future'],
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          admin_user_uuid: string;
          role_key: string;
          scope_kind: 'all' | 'organisation' | 'company';
          organisation_uuids: string[];
          company_uuids: string[];
          includes_future: boolean;
          expires_at: Date | null;
        };

        const subject = await findAdminByUuid(body.admin_user_uuid);
        if (subject === null) throw ApiError.notFound('ADMIN_NOT_FOUND', 'No such administrator.');
        const role = await roleByKey(body.role_key);
        if (role === null) throw ApiError.notFound('ROLE_NOT_FOUND', 'No such role.');

        const rolePermissions = await permissionsOfRole(role.uuid);
        const granterGrants = await loadGrants(actor.uuid);
        const verdict = applyGrantRules(granterGrants, {
          roleKey: role.role_key,
          rolePermissions,
          scopeKind: body.scope_kind,
          organisationUuids: body.organisation_uuids,
          companyUuids: body.company_uuids,
          includesFuture: body.includes_future,
        });
        if (!verdict.ok) throw ApiError.forbidden(verdict.code, verdict.message);

        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO admin_grant
             (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations, scope_companies,
              includes_future, granted_by, granted_at, expires_at)
           VALUES (?,?,?,?,?,?,?,?,NOW(),?)`,
          [
            uuid,
            body.admin_user_uuid,
            role.uuid,
            body.scope_kind,
            JSON.stringify(body.organisation_uuids),
            JSON.stringify(body.company_uuids),
            body.includes_future ? 1 : 0,
            actor.uuid,
            body.expires_at,
          ],
        );

        if (role.role_key === 'break_glass' || role.alerts_on_use === 1) {
          await raiseAlert({
            kind: 'break_glass_granted',
            message: `break-glass granted to ${subject.email}`,
            actorUuid: actor.uuid,
            actorEmail: actor.email,
            details: { grant: uuid, subject: subject.uuid },
          });
        }

        recordChanges(req, {
          granted_role: role.role_key,
          to: subject.email,
          scope: body.scope_kind,
          includes_future: body.includes_future,
        });
        sendItem(res, { uuid, role_key: role.role_key, admin_user_uuid: body.admin_user_uuid }, 201);
      },
    },
    {
      method: 'post',
      path: '/grants/:uuid/revoke',
      summary: 'Revoke a grant',
      permission: 'admin.grant',
      validate: {
        params: uuidParam,
        body: Joi.object({ reason: Joi.string().max(190).allow(null, '').default(null) }),
      },
      target: (req) => ({ type: 'admin_grant', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const uuid = req.params['uuid'] as string;
        const grant = await one<RowDataPacket & { uuid: string; role_key: string; revoked_at: Date | null }>(
          control(),
          `SELECT g.uuid, r.role_key, g.revoked_at FROM admin_grant g
             JOIN admin_role r ON r.uuid = g.role_uuid WHERE g.uuid = ?`,
          [uuid],
        );
        if (grant === null) throw ApiError.notFound('GRANT_NOT_FOUND', 'No such grant.');
        if (grant.revoked_at !== null) throw ApiError.conflict('ALREADY_REVOKED', 'That grant is already revoked.');

        const liveOwners = await scalar<number>(
          control(),
          `SELECT COUNT(*) AS c FROM admin_grant g
             JOIN admin_role r ON r.uuid = g.role_uuid
             JOIN admin_user u ON u.uuid = g.admin_user_uuid
            WHERE r.role_key = 'platform_owner' AND g.revoked_at IS NULL
              AND (g.expires_at IS NULL OR g.expires_at > NOW()) AND u.status = 'active'`,
        );
        const verdict = checkLastPlatformOwner({
          roleKeyBeingRevoked: grant.role_key,
          livePlatformOwnerGrantCount: liveOwners ?? 0,
        });
        if (!verdict.ok) throw ApiError.conflict(verdict.code, verdict.message);

        const reason = (req.body as { reason: string | null }).reason;
        await exec(
          control(),
          'UPDATE admin_grant SET revoked_at = NOW(), revoked_by = ?, revoke_reason = ? WHERE uuid = ?',
          [actor.uuid, reason, uuid],
        );
        recordChanges(req, { revoked_role: grant.role_key, reason });
        sendItem(res, { uuid, revoked: true });
      },
    },
  ],
};
