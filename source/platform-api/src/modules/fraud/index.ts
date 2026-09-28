// Fraud and toll-fraud: the list, the rules, the alerts and the spend caps.

import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { withJobLockOr409 } from '../../core/single-instance';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { canonicalJson, parseJson } from '../rollups/pa8-common';
import { runFraudTick, seedDefaultRules } from './engine';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

export const fraudModule: ModuleDef = {
  name: 'fraud',
  basePath: '/fraud',
  routes: [
    {
      method: 'get',
      path: '/destinations',
      summary: 'The dated high-cost destination list the switch lanes read',
      permission: 'fraud.view',
      validate: {
        query: Joi.object({
          in_force_on: Joi.date().iso().optional(),
          limit: Joi.number().integer().min(1).max(1000).default(500),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { in_force_on?: Date; limit: number };
        const on = q.in_force_on ?? new Date();
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT * FROM fraud_destination_list
            WHERE effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
            ORDER BY prefix ASC LIMIT ?`,
          [on, on, q.limit],
        );
        res.status(200).json({
          data: found,
          row_count: found.length,
          data_as_of: new Date().toISOString(),
          in_force_on: on.toISOString().slice(0, 10),
          note:
            'This table is the data the switch lanes read. Nothing in platform-api changes the switch.',
        });
      },
    },
    {
      method: 'post',
      path: '/destinations',
      summary: 'Add a high-cost destination, dated from a day',
      permission: 'fraud.act',
      validate: {
        body: Joi.object({
          prefix: Joi.string().pattern(/^[0-9]{1,12}$/).required(),
          iso2: Joi.string().max(4).allow(null, '').default(null),
          label: Joi.string().max(80).default(''),
          risk: Joi.string().valid('high', 'blocked').default('blocked'),
          block_new_companies: Joi.boolean().default(true),
          effective_from: Joi.date().iso().default(() => new Date()),
          effective_to: Joi.date().iso().allow(null).default(null),
          note: Joi.string().max(255).allow(null, '').default(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        const uuid = randomUUID();
        const from = new Date(body['effective_from'] as string).toISOString().slice(0, 10);
        await exec(
          control(),
          `INSERT INTO fraud_destination_list (uuid, prefix, iso2, label, risk,
             block_new_companies, effective_from, effective_to, note, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE label = VALUES(label), risk = VALUES(risk),
             block_new_companies = VALUES(block_new_companies), effective_to = VALUES(effective_to),
             note = VALUES(note)`,
          [
            uuid,
            body['prefix'],
            body['iso2'] === '' ? null : body['iso2'],
            body['label'],
            body['risk'],
            body['block_new_companies'] === true ? 1 : 0,
            from,
            body['effective_to'] === null ? null : new Date(body['effective_to'] as string).toISOString().slice(0, 10),
            body['note'] === '' ? null : body['note'],
            actor.uuid,
          ],
        );
        recordChanges(req, { high_cost_prefix: body['prefix'], risk: body['risk'], from });
        sendItem(res, { uuid, prefix: body['prefix'], effective_from: from }, 201);
      },
    },
    {
      method: 'post',
      path: '/destinations/:uuid/retire',
      summary: 'Close a high-cost entry on a date rather than deleting its history',
      permission: 'fraud.act',
      validate: {
        params: uuidParam,
        body: Joi.object({ effective_to: Joi.date().iso().default(() => new Date()) }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const to = new Date((req.body as { effective_to: Date }).effective_to)
          .toISOString()
          .slice(0, 10);
        const result = await exec(
          control(),
          'UPDATE fraud_destination_list SET effective_to = ? WHERE uuid = ?',
          [to, req.params['uuid']],
        );
        if (result.affectedRows === 0) throw ApiError.notFound('NOT_FOUND', 'No such entry.');
        recordChanges(req, { retired: req.params['uuid'], effective_to: to });
        sendItem(res, { uuid: req.params['uuid'], effective_to: to });
      },
    },
    {
      method: 'get',
      path: '/rules',
      summary: 'The detection rules and their thresholds',
      permission: 'fraud.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        await seedDefaultRules();
        const found = await rows<RowDataPacket>(control(), 'SELECT * FROM fraud_rule ORDER BY rule_key');
        sendList(
          res,
          found.map((r) => ({
            ...r,
            params: parseJson<Record<string, number>>(r['params'] as string | null, {}),
            auto_restrict: Number(r['auto_restrict']) === 1,
          })),
        );
      },
    },
    {
      method: 'put',
      path: '/rules/:rule_key',
      summary: 'Amend a rule. Automatic restriction is per rule and ships off',
      permission: 'fraud.act',
      validate: {
        params: Joi.object({ rule_key: Joi.string().max(40).required() }),
        body: Joi.object({
          enabled: Joi.boolean().optional(),
          severity: Joi.string().valid('low', 'medium', 'high', 'critical').optional(),
          params: Joi.object().pattern(Joi.string(), Joi.number()).optional(),
          dedupe_minutes: Joi.number().integer().min(1).max(10080).optional(),
          auto_restrict: Joi.boolean().optional(),
        }).min(1),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        await seedDefaultRules();
        const key = req.params['rule_key'] as string;
        const body = req.body as Record<string, unknown>;
        const existing = await one<RowDataPacket>(
          control(),
          'SELECT * FROM fraud_rule WHERE rule_key = ?',
          [key],
        );
        if (existing === null) throw ApiError.notFound('NO_SUCH_RULE', `There is no rule "${key}".`);
        const actor = adminOf(req);
        await exec(
          control(),
          `UPDATE fraud_rule SET enabled = ?, severity = ?, params = ?, dedupe_minutes = ?,
             auto_restrict = ?, updated_by = ? WHERE rule_key = ?`,
          [
            body['enabled'] === undefined ? existing['enabled'] : body['enabled'] === true ? 1 : 0,
            body['severity'] ?? existing['severity'],
            body['params'] === undefined ? existing['params'] : canonicalJson(body['params']),
            body['dedupe_minutes'] ?? existing['dedupe_minutes'],
            body['auto_restrict'] === undefined
              ? existing['auto_restrict']
              : body['auto_restrict'] === true
                ? 1
                : 0,
            actor.uuid,
            key,
          ],
        );
        recordChanges(req, { rule: key, changed: Object.keys(body) });
        sendItem(res, await one(control(), 'SELECT * FROM fraud_rule WHERE rule_key = ?', [key]));
      },
    },
    {
      method: 'post',
      path: '/tick',
      summary: 'Evaluate the rules over a window and raise alerts',
      permission: 'fraud.act',
      validate: {
        body: Joi.object({
          now: Joi.date().iso().optional(),
          window_minutes: Joi.number().integer().min(1).max(10080).default(60),
          baseline_days: Joi.number().integer().min(1).max(90).default(14),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        await seedDefaultRules();
        const body = req.body as { now?: Date; window_minutes: number; baseline_days: number };
        const result = await withJobLockOr409('fraud.tick', () =>
          runFraudTick({
            now: body.now === undefined ? undefined : new Date(body.now),
            windowMinutes: body.window_minutes,
            baselineDays: body.baseline_days,
          }),
        );
        recordChanges(req, { alerts_raised: result.alertsRaised, run: result.runUuid });
        sendItem(res, result);
      },
    },
    {
      method: 'get',
      path: '/alerts',
      summary: 'Fraud alerts, newest first',
      permission: 'fraud.view',
      validate: {
        query: Joi.object({
          status: Joi.string().valid('open', 'acknowledged', 'resolved').optional(),
          company_uuid: Joi.string().guid().optional(),
          severity: Joi.string().valid('low', 'medium', 'high', 'critical').optional(),
          limit: Joi.number().integer().min(1).max(200).default(50),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          status?: string;
          company_uuid?: string;
          severity?: string;
          limit: number;
        };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.status) {
          where.push('status = ?');
          params.push(q.status);
        }
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.severity) {
          where.push('severity = ?');
          params.push(q.severity);
        }
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT * FROM fraud_alert ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY last_seen_at DESC LIMIT ?`,
          [...params, q.limit],
        );
        sendList(
          res,
          found.map((r) => ({ ...r, detail: parseJson<Record<string, unknown>>(r['detail'] as string | null, {}) })),
        );
      },
    },
    {
      method: 'post',
      path: '/alerts/:uuid/acknowledge',
      summary: 'Say somebody is looking at this alert',
      permission: 'fraud.act',
      validate: { params: uuidParam, body: Joi.object({ note: Joi.string().max(255).allow(null, '').default(null) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const result = await exec(
          control(),
          `UPDATE fraud_alert SET status = 'acknowledged', acknowledged_by = ?, acknowledged_at = NOW()
            WHERE uuid = ? AND status = 'open'`,
          [actor.uuid, req.params['uuid']],
        );
        if (result.affectedRows === 0) {
          throw ApiError.conflict('NOT_OPEN', 'That alert does not exist or is not open.');
        }
        await exec(
          control(),
          'INSERT INTO fraud_alert_event (alert_uuid, kind, actor_uuid, detail) VALUES (?,?,?,?)',
          [req.params['uuid'], 'acknowledged', actor.uuid, canonicalJson(req.body)],
        );
        recordChanges(req, { acknowledged: req.params['uuid'] });
        sendItem(res, await one(control(), 'SELECT * FROM fraud_alert WHERE uuid = ?', [req.params['uuid']]));
      },
    },
    {
      method: 'post',
      path: '/alerts/:uuid/resolve',
      summary: 'Close an alert with a reason',
      permission: 'fraud.act',
      validate: {
        params: uuidParam,
        body: Joi.object({ resolution: Joi.string().max(255).required() }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const { resolution } = req.body as { resolution: string };
        const result = await exec(
          control(),
          `UPDATE fraud_alert SET status = 'resolved', resolved_by = ?, resolved_at = NOW(),
             resolution = ? WHERE uuid = ? AND status <> 'resolved'`,
          [actor.uuid, resolution, req.params['uuid']],
        );
        if (result.affectedRows === 0) {
          throw ApiError.conflict('ALREADY_RESOLVED', 'That alert does not exist or is already resolved.');
        }
        await exec(
          control(),
          'INSERT INTO fraud_alert_event (alert_uuid, kind, actor_uuid, detail) VALUES (?,?,?,?)',
          [req.params['uuid'], 'resolved', actor.uuid, canonicalJson({ resolution })],
        );
        recordChanges(req, { resolved: req.params['uuid'], resolution });
        sendItem(res, await one(control(), 'SELECT * FROM fraud_alert WHERE uuid = ?', [req.params['uuid']]));
      },
    },
    {
      method: 'get',
      path: '/spend-caps',
      summary: 'Spend caps and spend alerts per company',
      permission: 'fraud.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendList(res, await rows(control(), 'SELECT * FROM company_spend_cap ORDER BY company_uuid LIMIT 1000'));
      },
    },
    {
      method: 'put',
      path: '/spend-caps/:uuid',
      summary: 'Set a spend cap for one company',
      permission: 'fraud.act',
      validate: {
        params: uuidParam,
        body: Joi.object({
          cap_micros: Joi.number().integer().min(0).required(),
          cap_window: Joi.string().valid('day', 'month').default('month'),
          alert_at_pct: Joi.number().integer().min(1).max(100).default(80),
          action: Joi.string().valid('alert', 'restrict').default('alert'),
          currency: Joi.string().length(3).default('USD'),
          enabled: Joi.boolean().default(true),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: String(req.params['uuid'] ?? ''),
        companyUuid: String(req.params['uuid'] ?? ''),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        await exec(
          control(),
          `INSERT INTO company_spend_cap (company_uuid, cap_micros, cap_window, alert_at_pct,
             action, currency, enabled, updated_by)
           VALUES (?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE cap_micros = VALUES(cap_micros), cap_window = VALUES(cap_window),
             alert_at_pct = VALUES(alert_at_pct), action = VALUES(action),
             currency = VALUES(currency), enabled = VALUES(enabled), updated_by = VALUES(updated_by)`,
          [
            req.params['uuid'],
            body['cap_micros'],
            body['cap_window'],
            body['alert_at_pct'],
            body['action'],
            body['currency'],
            body['enabled'] === true ? 1 : 0,
            actor.uuid,
          ],
        );
        recordChanges(req, { spend_cap: body['cap_micros'], window: body['cap_window'] });
        sendItem(res, await one(control(), 'SELECT * FROM company_spend_cap WHERE company_uuid = ?', [req.params['uuid']]));
      },
    },
    {
      method: 'get',
      path: '/runs',
      summary: 'When the detector last ran and what it looked at',
      permission: 'fraud.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(200).default(50) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(res, await rows(control(), 'SELECT * FROM fraud_run ORDER BY started_at DESC LIMIT ?', [limit]));
      },
    },
  ],
};
