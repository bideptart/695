import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { raiseAlert } from '../../services/alerts';
import { TicketError, hashTicket, mintTicket, verifyTicket } from './ticket';

interface SessionRow extends RowDataPacket {
  uuid: string;
  admin_user_uuid: string;
  company_uuid: string;
  target_user_uuid: string;
  reason: string;
  started_at: Date;
  expires_at: Date;
  ended_at: Date | null;
  ticket_redeemed_at: Date | null;
}

const startSchema = Joi.object({
  company_uuid: Joi.string().guid().required(),
  target_user_uuid: Joi.string().guid().required(),
  reason: Joi.string().min(8).max(500).required(),
  minutes: Joi.number().integer().min(1).max(30).default(30),
});

export const impersonationModule: ModuleDef = {
  name: 'impersonation',
  basePath: '/impersonation',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'List impersonation sessions',
      permission: 'impersonate.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          open_only: Joi.boolean().default(false),
          limit: Joi.number().integer().min(1).max(200).default(50),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; open_only: boolean; limit: number };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.open_only) where.push('ended_at IS NULL AND expires_at > NOW()');
        const found = await rows(
          control(),
          `SELECT uuid, admin_user_uuid, company_uuid, target_user_uuid, reason, started_at,
                  expires_at, ended_at, end_reason, ticket_redeemed_at, ip
             FROM impersonation_session
            ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY id DESC LIMIT ?`,
          [...params, q.limit],
        );
        sendList(res, found);
      },
    },
    {
      method: 'post',
      path: '',
      summary: 'Start a governed impersonation and get a one-time ticket',
      permission: 'impersonate.start',
      validate: { body: startSchema },
      target: (req) => {
        const body = req.body as { company_uuid?: string; target_user_uuid?: string };
        return {
          type: 'impersonation',
          id: body.target_user_uuid ?? null,
          companyUuid: body.company_uuid ?? null,
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const body = req.body as {
          company_uuid: string;
          target_user_uuid: string;
          reason: string;
          minutes: number;
        };
        const cap = config().impersonation.maxSessionMinutes;
        const minutes = Math.min(body.minutes, cap);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + minutes * 60 * 1000);
        const uuid = randomUUID();

        const minted = mintTicket({
          sessionUuid: uuid,
          adminUuid: actor.uuid,
          adminSessionUuid: actor.sessionUuid,
          companyUuid: body.company_uuid,
          targetUserUuid: body.target_user_uuid,
        });

        await exec(
          control(),
          `INSERT INTO impersonation_session
             (uuid, admin_user_uuid, admin_session_uuid, company_uuid, target_user_uuid, reason,
              ticket_hash, ticket_expires_at, started_at, expires_at, ip, user_agent)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            uuid,
            actor.uuid,
            actor.sessionUuid,
            body.company_uuid,
            body.target_user_uuid,
            body.reason,
            minted.hash,
            minted.expiresAt,
            now,
            expiresAt,
            ctx.ip,
            ctx.userAgent,
          ],
        );

        ctx.impersonationUuid = uuid;
        recordChanges(req, {
          impersonation_started: uuid,
          company: body.company_uuid,
          target_user: body.target_user_uuid,
          reason: body.reason,
          expires_at: expiresAt.toISOString(),
        });
        await raiseAlert({
          kind: 'impersonation_started',
          message: `${actor.email} started an impersonation in company ${body.company_uuid}`,
          actorUuid: actor.uuid,
          actorEmail: actor.email,
          details: { session: uuid, target_user: body.target_user_uuid, reason: body.reason },
        });

        sendItem(
          res,
          {
            impersonation_session_uuid: uuid,
            ticket: minted.ticket,
            ticket_expires_at: minted.expiresAt.toISOString(),
            ticket_lifetime_seconds: minted.lifetimeSeconds,
            session_expires_at: expiresAt.toISOString(),
            redeem_at: 'default-api, or POST /api/platform/v1/impersonation/redeem',
          },
          201,
        );
      },
    },
    {
      method: 'post',
      path: '/:uuid/stop',
      summary: 'End an impersonation session',
      permission: 'impersonate.stop',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }), body: Joi.object({ reason: Joi.string().max(255).allow('', null) }) },
      target: (req) => ({ type: 'impersonation', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const session = await one<SessionRow>(
          control(),
          'SELECT * FROM impersonation_session WHERE uuid = ?',
          [uuid],
        );
        if (session === null) throw ApiError.notFound('IMPERSONATION_NOT_FOUND', 'No such session.');
        ctxOf(req).impersonationUuid = uuid;
        ctxOf(req).target = { type: 'impersonation', id: uuid, companyUuid: session.company_uuid };
        if (session.ended_at !== null) {
          sendItem(res, { uuid, ended: true, already_ended: true });
          return;
        }
        await exec(
          control(),
          `UPDATE impersonation_session SET ended_at = NOW(), end_reason = 'explicit' WHERE uuid = ?`,
          [uuid],
        );
        recordChanges(req, { impersonation_ended: uuid });
        sendItem(res, { uuid, ended: true });
      },
    },
    {
      method: 'post',
      path: '/redeem',
      summary: 'Exchange a one-time ticket for the session it names (called by default-api)',
      // The ticket is the credential: unforgeable, short-lived and single use.
      public: true,
      validate: { body: Joi.object({ ticket: Joi.string().max(4096).required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const ctx = ctxOf(req);
        const ticket = (req.body as { ticket: string }).ticket;
        let claims;
        try {
          claims = verifyTicket(ticket);
        } catch (err) {
          const code = err instanceof TicketError ? err.code : 'TICKET_MALFORMED';
          ctx.outcome = 'refused';
          ctx.reason = code;
          throw new ApiError(401, code, 'That ticket was not accepted.');
        }

        ctx.impersonationUuid = claims.sid;
        ctx.target = { type: 'impersonation', id: claims.sid, companyUuid: claims.company_uuid };

        const redeemed = await exec(
          control(),
          `UPDATE impersonation_session
              SET ticket_redeemed_at = NOW(3)
            WHERE ticket_hash = ? AND ticket_redeemed_at IS NULL
              AND ticket_expires_at > NOW(3) AND ended_at IS NULL AND expires_at > NOW()`,
          [hashTicket(ticket)],
        );
        if (redeemed.affectedRows !== 1) {
          ctx.outcome = 'refused';
          ctx.reason = 'TICKET_ALREADY_USED_OR_CLOSED';
          throw new ApiError(409, 'TICKET_ALREADY_USED_OR_CLOSED', 'That ticket cannot be used.');
        }

        const session = await one<SessionRow>(
          control(),
          'SELECT * FROM impersonation_session WHERE uuid = ?',
          [claims.sid],
        );
        if (session === null) throw ApiError.notFound('IMPERSONATION_NOT_FOUND', 'No such session.');

        ctx.outcome = 'allowed';
        ctx.reason = 'TICKET_REDEEMED';
        sendItem(res, {
          impersonation_session_uuid: session.uuid,
          admin_user_uuid: session.admin_user_uuid,
          admin_session_uuid: claims.admin_session_uuid,
          company_uuid: session.company_uuid,
          target_user_uuid: session.target_user_uuid,
          reason: session.reason,
          session_expires_at: session.expires_at.toISOString(),
        });
      },
    },
  ],
};

/** Closes sessions whose clock ran out. Called by the scheduler and by tests. */
export async function expireImpersonations(): Promise<number> {
  const result = await exec(
    control(),
    `UPDATE impersonation_session SET ended_at = expires_at, end_reason = 'expired'
      WHERE ended_at IS NULL AND expires_at <= NOW()`,
  );
  return result.affectedRows;
}
