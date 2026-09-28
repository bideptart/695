// PA-7 dunning: the policy, the states, the scheduler tick and the human override.

import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { withJobLockOr409 } from '../../core/single-instance';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import {
  DEFAULT_STEPS,
  ensurePlatformPolicy,
  overrideState,
  replaceSteps,
  tick,
  type PolicyRow,
  type StateRow,
} from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const policyBody = Joi.object({
  scope: Joi.string().valid('platform', 'organisation', 'company').required(),
  organisation_uuid: Joi.string().guid().allow(null).default(null),
  company_uuid: Joi.string().guid().allow(null).default(null),
  name: Joi.string().min(2).max(120).required(),
  mode: Joi.string().valid('off', 'shadow', 'enforce').default('shadow'),
  grace_days: Joi.number().integer().min(0).max(90).default(0),
  steps: Joi.array()
    .items(
      Joi.object({
        step_no: Joi.number().integer().min(1).max(20).required(),
        action: Joi.string().valid('remind', 'warn', 'restrict', 'suspend').required(),
        day_offset: Joi.number().integer().min(0).max(365).required(),
        channel: Joi.string().max(24).default('email'),
        template_key: Joi.string().max(64).required(),
      }),
    )
    .min(1)
    .optional(),
  reason: Joi.string().max(500).allow(null, '').default(null),
  approval_reason: Joi.string().max(500).allow(null, '').default(null),
});

export const dunningModule: ModuleDef = {
  name: 'dunning',
  basePath: '/dunning',
  routes: [
    {
      method: 'get',
      path: '/policies',
      summary: 'Read the dunning policies and their steps',
      permission: 'billing.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        await ensurePlatformPolicy();
        const policies = await rows<PolicyRow>(
          control(),
          'SELECT * FROM dunning_policy ORDER BY scope, name',
        );
        const steps = await rows(
          control(),
          'SELECT * FROM dunning_policy_step ORDER BY policy_uuid, step_no',
        );
        sendList(
          res,
          policies.map((p) => ({
            ...p,
            steps: steps.filter((s) => (s as { policy_uuid: string }).policy_uuid === p.uuid),
          })),
        );
      },
    },
    {
      method: 'put',
      path: '/policies',
      summary: 'Create or amend a dunning policy and its ladder',
      permission: 'dunning.override',
      validate: { body: policyBody },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          scope: 'platform' | 'organisation' | 'company';
          organisation_uuid: string | null;
          company_uuid: string | null;
          name: string;
          mode: 'off' | 'shadow' | 'enforce';
          grace_days: number;
          steps?: {
            step_no: number;
            action: 'remind' | 'warn' | 'restrict' | 'suspend';
            day_offset: number;
            channel: string;
            template_key: string;
          }[];
        };
        const actor = adminOf(req);

        if (body.scope === 'organisation' && body.organisation_uuid === null) {
          throw ApiError.badRequest('ORGANISATION_REQUIRED', 'An organisation policy needs one.');
        }
        if (body.scope === 'company' && body.company_uuid === null) {
          throw ApiError.badRequest('COMPANY_REQUIRED', 'A company policy needs one.');
        }

        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO dunning_policy
             (uuid, scope, organisation_uuid, company_uuid, name, mode, grace_days, created_by)
           VALUES (?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE name = VALUES(name), mode = VALUES(mode), grace_days = VALUES(grace_days)`,
          [
            uuid,
            body.scope,
            body.organisation_uuid,
            body.company_uuid,
            body.name,
            body.mode,
            body.grace_days,
            actor.uuid,
          ],
        );

        const saved = await one<PolicyRow>(
          control(),
          `SELECT * FROM dunning_policy
            WHERE scope = ?
              AND organisation_uuid <=> ?
              AND company_uuid <=> ?`,
          [body.scope, body.organisation_uuid, body.company_uuid],
        );
        if (saved === null) throw new Error('The dunning policy could not be read back.');

        await replaceSteps(saved.uuid, body.steps ?? DEFAULT_STEPS);
        recordChanges(req, { dunning_policy: saved.uuid, mode: body.mode, scope: body.scope });

        const steps = await rows(
          control(),
          'SELECT * FROM dunning_policy_step WHERE policy_uuid = ? ORDER BY step_no',
          [saved.uuid],
        );
        sendItem(res, { ...saved, steps });
      },
    },
    {
      method: 'get',
      path: '/states',
      summary: 'Where every customer stands on the ladder',
      permission: 'billing.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          status: Joi.string().valid('active', 'paused', 'resolved', 'cancelled').optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          company_uuid?: string;
          status?: string;
          limit: number;
        };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid !== undefined) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.status !== undefined) {
          where.push('status = ?');
          params.push(q.status);
        }
        params.push(q.limit);
        sendList(
          res,
          await rows<StateRow>(
            control(),
            `SELECT * FROM dunning_state ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
            params,
          ),
        );
      },
    },
    {
      method: 'get',
      path: '/events',
      summary: 'Every step taken, and every step shadow mode would have taken',
      permission: 'billing.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; limit: number };
        const params: unknown[] = [];
        let where = '';
        if (q.company_uuid !== undefined) {
          where = 'WHERE company_uuid = ?';
          params.push(q.company_uuid);
        }
        params.push(q.limit);
        sendList(
          res,
          await rows(control(), `SELECT * FROM dunning_event ${where} ORDER BY id DESC LIMIT ?`, params),
        );
      },
    },
    {
      method: 'post',
      path: '/tick',
      summary: 'Advance every overdue customer one step, once',
      permission: 'dunning.override',
      validate: {
        body: Joi.object({
          limit: Joi.number().integer().min(1).max(1000).default(500),
          as_of: Joi.date().iso().optional(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { limit: number; as_of?: Date };
        const now = body.as_of ?? new Date();
        const result = await withJobLockOr409('dunning.tick', () =>
          tick(now, { limit: body.limit }),
        );
        recordChanges(req, {
          examined: result.examined,
          advanced: result.advanced,
          opened: result.opened,
        });
        sendItem(res, {
          ...result,
          as_of: now.toISOString(),
          note: 'A policy in shadow mode records what it would have done and changes no customer.',
        });
      },
    },
    {
      method: 'post',
      path: '/states/:uuid/override',
      summary: 'Pause, resume or cancel a ladder, with a reason',
      permission: 'dunning.override',
      validate: {
        params: uuidParam,
        body: Joi.object({
          action: Joi.string().valid('pause', 'resume', 'cancel').required(),
          reason: Joi.string().min(3).max(500).required(),
          paused_until: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null).default(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          action: 'pause' | 'resume' | 'cancel';
          reason: string;
          paused_until: string | null;
        };
        const actor = adminOf(req);
        const updated = await overrideState({
          stateUuid: req.params['uuid'] as string,
          action: body.action,
          reason: body.reason,
          pausedUntil: body.paused_until,
          actorUuid: actor.uuid,
        });
        recordChanges(req, {
          dunning_state: updated.uuid,
          action: body.action,
          reason: body.reason,
          paused_until: body.paused_until,
        });
        sendItem(res, updated);
      },
    },
  ],
};
