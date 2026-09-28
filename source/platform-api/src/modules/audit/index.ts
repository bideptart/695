import type { Request, Response } from 'express';
import Joi from 'joi';
import type { ModuleDef } from '../../core/registry';
import { decodeCursor, encodeCursor, sendItem, sendList } from '../../core/responses';
import { control } from '../../db/pool';
import { rows } from '../../db/query';
import { verifyChain, type AuditRow } from '../../services/audit';

const filterSchema = Joi.object({
  actor_uuid: Joi.string().guid().optional(),
  permission_key: Joi.string().max(64).optional(),
  outcome: Joi.string().valid('allowed', 'refused', 'pending', 'error').optional(),
  company_uuid: Joi.string().guid().optional(),
  request_id: Joi.string().guid().optional(),
  route: Joi.string().max(255).optional(),
  from: Joi.date().iso().optional(),
  to: Joi.date().iso().optional(),
  reads_only: Joi.boolean().optional(),
  limit: Joi.number().integer().min(1).max(200).default(50),
  cursor: Joi.string().max(64).optional(),
});

export const auditModule: ModuleDef = {
  name: 'audit',
  basePath: '/audit',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'Read the audit log',
      permission: 'audit.view',
      validate: { query: filterSchema },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          actor_uuid?: string;
          permission_key?: string;
          outcome?: string;
          company_uuid?: string;
          request_id?: string;
          route?: string;
          from?: Date;
          to?: Date;
          reads_only?: boolean;
          limit: number;
          cursor?: string;
        };
        const where: string[] = [];
        const params: unknown[] = [];
        const add = (clause: string, value: unknown): void => {
          where.push(clause);
          params.push(value);
        };
        if (q.actor_uuid) add('actor_uuid = ?', q.actor_uuid);
        if (q.permission_key) add('permission_key = ?', q.permission_key);
        if (q.outcome) add('outcome = ?', q.outcome);
        if (q.company_uuid) add('company_uuid = ?', q.company_uuid);
        if (q.request_id) add('request_id = ?', q.request_id);
        if (q.route) add('route LIKE ?', `%${q.route}%`);
        if (q.from) add('occurred_at >= ?', q.from);
        if (q.to) add('occurred_at <= ?', q.to);
        if (q.reads_only === true) where.push('is_read = 1');
        if (q.cursor) {
          const decoded = decodeCursor(q.cursor);
          if (decoded !== null) add('id < ?', Number(decoded));
        }

        const sql = `SELECT * FROM admin_action_audit
                     ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
                     ORDER BY id DESC LIMIT ?`;
        const found = await rows<AuditRow>(control(), sql, [...params, q.limit]);
        const last = found.length === q.limit ? found[found.length - 1] : undefined;
        sendList(res, found, last ? encodeCursor(last.id) : null);
      },
    },
    {
      method: 'get',
      path: '/chain',
      summary: 'Recompute the audit hash chain and report any break',
      permission: 'audit.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendItem(res, await verifyChain(control()));
      },
    },
  ],
};
