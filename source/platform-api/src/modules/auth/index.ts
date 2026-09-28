import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendError, sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf } from '../../core/types';
import { control } from '../../db/pool';
import { rows } from '../../db/query';
import { findAdminByUuid, verifyPassword } from '../../services/admins';
import { heldKeys, heldRoleKeys, loadGrants } from '../../services/grants';
import {
  findSession,
  revokeSession,
  sessionIsLive,
  touchReauth,
} from '../../services/sessions';
import { bearerFrom, verifyPlatformToken } from '../../services/tokens';
import { generateSecret, otpauthUri, verifyTotp } from '../../services/totp';
import { openSecret } from '../../services/secret-box';
import {
  activateMfa,
  beginMfaEnrolment,
  completeMfa,
  login,
} from './service';

const loginSchema = Joi.object({
  email: Joi.string().email({ tlds: { allow: false } }).max(190).required(),
  password: Joi.string().min(1).max(512).required(),
  captcha_token: Joi.string().max(4096).allow(null, '').default(null),
});

const codeSchema = Joi.object({
  code: Joi.string().pattern(/^\d{6}$/).required(),
});

const reauthSchema = Joi.object({
  password: Joi.string().min(1).max(512).required(),
  code: Joi.string().pattern(/^\d{6}$/).allow(null, '').default(null),
});

/** Reads the pre-MFA token on the one route that runs before the gate has a session. */
async function adminFromPartialToken(req: Request): Promise<{ adminUuid: string; sessionUuid: string }> {
  const token = bearerFrom(req.headers.authorization);
  if (token === null) throw ApiError.unauthorised('NO_TOKEN', 'Sign in first.');
  const claims = verifyPlatformToken(token);
  const session = await findSession(claims.sid);
  if (session === null || !sessionIsLive(session)) {
    throw ApiError.unauthorised('SESSION_NOT_LIVE', 'This session has ended. Sign in again.');
  }
  if (session.admin_user_uuid !== claims.sub) {
    throw ApiError.unauthorised('SESSION_MISMATCH', 'This session does not belong to this token.');
  }
  return { adminUuid: claims.sub, sessionUuid: claims.sid };
}

export const authModule: ModuleDef = {
  name: 'auth',
  basePath: '/auth',
  routes: [
    {
      method: 'post',
      path: '/login',
      summary: 'Sign in with email, password and captcha',
      public: true,
      validate: { body: loginSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const ctx = ctxOf(req);
        const body = req.body as { email: string; password: string; captcha_token: string | null };
        const outcome = await login({
          email: body.email,
          password: body.password,
          captchaToken: body.captcha_token,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        ctx.reason = outcome.reason;
        if (!outcome.ok) {
          ctx.outcome = 'refused';
          sendError(res, outcome.status, outcome.reason, signInMessage(outcome.reason));
          return;
        }
        const admin = outcome.admin;
        if (admin) {
          ctx.admin = {
            uuid: admin.uuid,
            email: admin.email,
            status: admin.status,
            sessionUuid: '',
            lastReauthAt: null,
          };
        }
        ctx.outcome = 'allowed';
        sendItem(res, {
          token: outcome.token,
          expires_at: outcome.expiresAt?.toISOString() ?? null,
          mfa_required: outcome.mfaRequired === true,
        });
      },
    },
    {
      method: 'post',
      path: '/mfa/verify',
      summary: 'Finish sign-in with a one-time passcode',
      public: true,
      validate: { body: codeSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const ctx = ctxOf(req);
        const { adminUuid, sessionUuid } = await adminFromPartialToken(req);
        const admin = await findAdminByUuid(adminUuid);
        if (admin === null || admin.status !== 'active') {
          throw ApiError.unauthorised('ADMIN_NOT_ACTIVE', 'This account is not active.');
        }
        ctx.admin = {
          uuid: admin.uuid,
          email: admin.email,
          status: admin.status,
          sessionUuid,
          lastReauthAt: null,
        };
        const result = await completeMfa({
          admin,
          sessionUuid,
          code: (req.body as { code: string }).code,
        });
        ctx.reason = result.reason;
        if (!result.ok) {
          ctx.outcome = 'refused';
          sendError(res, 401, result.reason, 'That passcode was not accepted.');
          return;
        }
        ctx.outcome = 'allowed';
        sendItem(res, { token: result.token, expires_at: result.expiresAt?.toISOString() ?? null });
      },
    },
    {
      method: 'post',
      path: '/mfa/enrol',
      summary: 'Start one-time passcode enrolment for your own account',
      selfService: true,
      // No body is expected. An empty schema refuses one, rather than letting
      // an unread object through to a handler that ignores it.
      validate: { body: Joi.object({}).max(0) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const admin = adminOf(req);
        const existing = await findAdminByUuid(admin.uuid);
        if (existing !== null && existing.mfa_enrolled_at !== null) {
          throw ApiError.conflict('MFA_ALREADY_ENROLLED', 'A passcode app is already set up.');
        }
        const secret = generateSecret();
        await beginMfaEnrolment(admin.uuid, secret);
        sendItem(res, {
          secret,
          otpauth_uri: otpauthUri('MyCountryMobile Platform', admin.email, secret),
          next: 'Enter a code from your app at /auth/mfa/activate to finish.',
        });
      },
    },
    {
      method: 'post',
      path: '/mfa/activate',
      summary: 'Confirm one-time passcode enrolment for your own account',
      selfService: true,
      validate: { body: codeSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        const admin = await findAdminByUuid(identity.uuid);
        if (admin === null) throw ApiError.notFound('ADMIN_NOT_FOUND', 'Account not found.');
        const ok = await activateMfa(admin, (req.body as { code: string }).code);
        if (!ok) {
          ctxOf(req).reason = 'MFA_CODE_REJECTED';
          sendError(res, 400, 'MFA_CODE_REJECTED', 'That passcode was not accepted.');
          return;
        }
        sendItem(res, { mfa_enrolled: true });
      },
    },
    {
      method: 'post',
      path: '/reauth',
      summary: 'Confirm your password again to unlock a sensitive action',
      selfService: true,
      validate: { body: reauthSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        const body = req.body as { password: string; code: string | null };
        const admin = await findAdminByUuid(identity.uuid);
        if (admin === null || admin.password_hash === null) {
          throw ApiError.unauthorised('BAD_CREDENTIALS', 'That password was not accepted.');
        }
        if (!(await verifyPassword(admin.password_hash, body.password))) {
          ctxOf(req).reason = 'BAD_CREDENTIALS';
          sendError(res, 401, 'BAD_CREDENTIALS', 'That password was not accepted.');
          return;
        }
        if (admin.mfa_enrolled_at !== null && admin.mfa_secret_encrypted !== null) {
          const secret = openSecret(admin.mfa_secret_encrypted);
          if (body.code === null || !verifyTotp(secret, body.code)) {
            ctxOf(req).reason = 'MFA_CODE_REJECTED';
            sendError(res, 401, 'MFA_CODE_REJECTED', 'That passcode was not accepted.');
            return;
          }
        }
        await touchReauth(identity.sessionUuid);
        sendItem(res, {
          reauth_at: new Date().toISOString(),
          valid_for_minutes: 10,
        });
      },
    },
    {
      method: 'post',
      path: '/logout',
      summary: 'End your own session',
      selfService: true,
      // No body is expected. An empty schema refuses one, rather than letting
      // an unread object through to a handler that ignores it.
      validate: { body: Joi.object({}).max(0) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        await revokeSession(identity.sessionUuid, 'LOGOUT');
        sendItem(res, { signed_out: true });
      },
    },
    {
      method: 'get',
      path: '/me',
      summary: 'Who this token belongs to, and what it may do',
      selfService: true,
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        const grants = await loadGrants(identity.uuid);
        sendItem(res, {
          uuid: identity.uuid,
          email: identity.email,
          session_uuid: identity.sessionUuid,
          last_reauth_at: identity.lastReauthAt?.toISOString() ?? null,
          roles: [...heldRoleKeys(grants)],
          permissions: [...heldKeys(grants)].sort(),
        });
      },
    },
    {
      method: 'get',
      path: '/sessions',
      summary: 'Your own open sessions',
      selfService: true,
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        const found = await rows(
          control(),
          `SELECT uuid, issued_at, expires_at, last_reauth_at, mfa_passed, ip, user_agent, revoked_at
             FROM admin_session WHERE admin_user_uuid = ? ORDER BY id DESC LIMIT 100`,
          [identity.uuid],
        );
        sendList(res, found);
      },
    },
    {
      method: 'post',
      path: '/sessions/:uuid/revoke',
      summary: 'End one of your own sessions',
      selfService: true,
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }), body: Joi.object({}).max(0) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const identity = adminOf(req);
        const target = req.params['uuid'] as string;
        const session = await findSession(target);
        if (session === null || session.admin_user_uuid !== identity.uuid) {
          // Never confirm that somebody else's session id exists.
          throw ApiError.notFound('SESSION_NOT_FOUND', 'No such session.');
        }
        const revoked = await revokeSession(target, 'SELF_REVOKED');
        sendItem(res, { revoked });
      },
    },
  ],
};

function signInMessage(reason: string): string {
  switch (reason) {
    case 'TOO_MANY_ATTEMPTS':
      return 'Too many failed attempts. Wait a few minutes and try again.';
    case 'CAPTCHA_MISSING':
    case 'CAPTCHA_REJECTED':
      return 'The robot check did not pass. Reload the page and try again.';
    default:
      return 'That email address and password were not accepted.';
  }
}
