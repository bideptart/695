// Reports: the executive dashboard rebuilt on facts, saved views, CSV export
// and scheduled definitions (pack G1, G4, G5, G6).

import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { withJobLockOr409 } from '../../core/single-instance';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { auditGate } from '../../middleware/audit-writer';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import {
  carrierQuality,
  companiesByState,
  dataAsOf,
  ledgerAvailability,
  platformSummary,
  statesOf,
  topCompanies,
} from '../rollups/facts';
import { canonicalJson, parseJson } from '../rollups/pa8-common';
import { streamCsv } from './csv';
import { REPORTS, getReport, type ReportParams } from './definitions';
import { nextRunAt, runScheduleTick } from './schedules';

const dayRange = {
  from: Joi.date().iso().required(),
  to: Joi.date().iso().required(),
};

function day(value: unknown): string {
  return new Date(value as string).toISOString().slice(0, 10);
}

const paramsSchema = Joi.object({
  from: Joi.string().isoDate().optional(),
  to: Joi.string().isoDate().optional(),
  company_uuid: Joi.string().guid().optional(),
  limit: Joi.number().integer().min(1).max(20000).optional(),
  source: Joi.string().max(40).optional(),
});

async function runReport(key: string, params: ReportParams): Promise<{
  definition: ReturnType<typeof getReport>;
  result: Awaited<ReturnType<NonNullable<ReturnType<typeof getReport>>['run']>>;
}> {
  const definition = getReport(key);
  if (definition === null) throw ApiError.notFound('NO_SUCH_REPORT', `There is no report called "${key}".`);
  return { definition, result: await definition.run(params) };
}

export const reportsModule: ModuleDef = {
  name: 'reports',
  basePath: '/reports',
  routes: [
    {
      method: 'get',
      path: '/catalogue',
      summary: 'Every report this service can produce',
      permission: 'report.view',
      handler: (_req: Request, res: Response): void => {
        sendList(
          res,
          REPORTS.map((r) => ({
            key: r.key,
            title: r.title,
            description: r.description,
            personal_data: r.pii,
            export_permission: r.pii ? 'report.export.pii' : 'report.view',
          })),
        );
      },
    },
    {
      method: 'get',
      path: '/dashboard',
      summary: 'The executive dashboard, rebuilt entirely on rolled-up facts',
      permission: 'dashboard.view',
      validate: {
        query: Joi.object({
          ...dayRange,
          top: Joi.number().integer().min(1).max(50).default(10),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date; top: number };
        const from = day(q.from);
        const to = day(q.to);

        const summary = await platformSummary(from, to);
        const totals = summary.reduce(
          (acc, row) => ({
            calls: acc.calls + Number(row.calls),
            answered: acc.answered + Number(row.answered),
            failed: acc.failed + Number(row.failed),
            minutes: acc.minutes + Number(row.minutes),
            messages: acc.messages + Number(row.messages),
            ai_sessions: acc.ai_sessions + Number(row.ai_sessions),
            ai_tokens: acc.ai_tokens + Number(row.ai_tokens),
            would_charge_micros: acc.would_charge_micros + Number(row.would_charge_micros),
          }),
          {
            calls: 0,
            answered: 0,
            failed: 0,
            minutes: 0,
            messages: 0,
            ai_sessions: 0,
            ai_tokens: 0,
            would_charge_micros: 0,
          },
        );

        sendItem(res, {
          period: { from, to },
          companies: await companiesByState(),
          usage_trend: summary.map((row) => ({
            day: row.day,
            calls: Number(row.calls),
            answered: Number(row.answered),
            failed: Number(row.failed),
            minutes: Number(row.minutes),
            companies_by_state: statesOf(row),
          })),
          totals,
          top_companies: await topCompanies(from, to, q.top),
          carrier_quality: await carrierQuality(from, to),
          money: await ledgerAvailability(),
          data_as_of: {
            usage: await dataAsOf('fact_daily_company_usage', from, to),
            platform: await dataAsOf('fact_daily_platform_summary', from, to),
            carrier: await dataAsOf('fact_daily_carrier_quality', from, to),
          },
          sources: [
            'fact_daily_platform_summary',
            'fact_daily_company_usage',
            'fact_daily_carrier_quality',
            'mycountrymobile_db.companies',
          ],
        });
      },
    },
    {
      method: 'post',
      path: '/run',
      summary: 'Run one report and return its rows',
      permission: 'report.view',
      validate: {
        body: Joi.object({
          report_key: Joi.string().max(48).required(),
          params: paramsSchema.default({}),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { report_key: string; params: Partial<ReportParams> };
        const params: ReportParams = {
          from: body.params.from ?? new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10),
          to: body.params.to ?? new Date().toISOString().slice(0, 10),
          company_uuid: body.params.company_uuid,
          limit: body.params.limit,
          source: body.params.source,
        };
        const { definition, result } = await runReport(body.report_key, params);
        if (definition !== null && definition.pii) {
          throw ApiError.forbidden(
            'PII_REPORT',
            `"${definition.key}" contains personal data. Use the export that needs report.export.pii.`,
          );
        }
        res.status(200).json({
          data: result.data,
          columns: result.columns,
          row_count: result.data.length,
          data_as_of: result.data_as_of,
          source: result.source,
          available: result.available,
          reason: result.reason,
        });
      },
    },
    {
      method: 'get',
      path: '/export',
      summary: 'Stream a report as CSV. Refuses a report that carries personal data',
      permission: 'report.view',
      validate: {
        query: Joi.object({
          report_key: Joi.string().max(48).required(),
          ...dayRange,
          company_uuid: Joi.string().guid().optional(),
          limit: Joi.number().integer().min(1).max(20000).default(5000),
          source: Joi.string().max(40).optional(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          report_key: string;
          from: Date;
          to: Date;
          company_uuid?: string;
          limit: number;
          source?: string;
        };
        const { definition, result } = await runReport(q.report_key, {
          from: day(q.from),
          to: day(q.to),
          company_uuid: q.company_uuid,
          limit: q.limit,
          source: q.source,
        });
        if (definition !== null && definition.pii) {
          throw ApiError.forbidden(
            'PII_REPORT',
            `"${definition.key}" carries personal data. Use GET /reports/export-pii, which needs report.export.pii and is audited as a read.`,
          );
        }
        recordChanges(req, { exported: q.report_key, rows: result.data.length });
        // This route streams its body directly, so the generic res.json audit
        // gate in auditWriter never fires — write the row (or fail closed)
        // before the first byte of the CSV goes out.
        if (!(await auditGate(req, res))) return;
        streamCsv(
          res,
          {
            filename: `${q.report_key}-${day(q.from)}-to-${day(q.to)}.csv`,
            columns: result.columns,
            provenance: {
              report: q.report_key,
              source: result.source,
              data_as_of: result.data_as_of ?? 'unknown',
              period: `${day(q.from)} to ${day(q.to)}`,
              personal_data: 'no',
            },
          },
          result.data,
        );
      },
    },
    {
      method: 'get',
      path: '/export-pii',
      summary: 'Stream a report containing personal data. Audited as a read',
      permission: 'report.export.pii',
      validate: {
        query: Joi.object({
          report_key: Joi.string().max(48).required(),
          ...dayRange,
          company_uuid: Joi.string().guid().optional(),
          limit: Joi.number().integer().min(1).max(20000).default(5000),
        }),
      },
      target: (req) => {
        const companyUuid = (req.query as Record<string, unknown>)['company_uuid'];
        return {
          type: 'report',
          id: typeof (req.query as Record<string, unknown>)['report_key'] === 'string'
            ? ((req.query as Record<string, unknown>)['report_key'] as string)
            : '',
          companyUuid: typeof companyUuid === 'string' ? companyUuid : null,
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          report_key: string;
          from: Date;
          to: Date;
          company_uuid?: string;
          limit: number;
        };
        const { result } = await runReport(q.report_key, {
          from: day(q.from),
          to: day(q.to),
          company_uuid: q.company_uuid,
          limit: q.limit,
        });
        recordChanges(req, {
          exported: q.report_key,
          rows: result.data.length,
          personal_data: true,
        });
        // Same reason as the export route above: audit before the first byte.
        if (!(await auditGate(req, res))) return;
        streamCsv(
          res,
          {
            filename: `${q.report_key}-${day(q.from)}-to-${day(q.to)}.csv`,
            columns: result.columns,
            provenance: {
              report: q.report_key,
              source: result.source,
              data_as_of: result.data_as_of ?? 'unknown',
              period: `${day(q.from)} to ${day(q.to)}`,
              personal_data: 'yes',
              audited_as: 'read',
            },
          },
          result.data,
        );
      },
    },

    // Saved views
    {
      method: 'get',
      path: '/views',
      summary: 'Saved report views: the ones this administrator owns, plus shared ones',
      permission: 'report.view',
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT * FROM report_saved_view WHERE admin_uuid = ? OR shared = 1
            ORDER BY updated_at DESC LIMIT 500`,
          [actor.uuid],
        );
        sendList(
          res,
          found.map((r) => ({ ...r, params: parseJson<Record<string, unknown>>(r['params'] as string | null, {}) })),
        );
      },
    },
    {
      method: 'post',
      path: '/views',
      summary: 'Save a report view',
      permission: 'report.view',
      validate: {
        body: Joi.object({
          name: Joi.string().max(120).required(),
          report_key: Joi.string().max(48).required(),
          params: paramsSchema.default({}),
          shared: Joi.boolean().default(false),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          name: string;
          report_key: string;
          params: Record<string, unknown>;
          shared: boolean;
        };
        if (getReport(body.report_key) === null) {
          throw ApiError.badRequest('NO_SUCH_REPORT', `There is no report called "${body.report_key}".`);
        }
        const actor = adminOf(req);
        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO report_saved_view (uuid, admin_uuid, name, report_key, params, shared)
           VALUES (?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE report_key = VALUES(report_key), params = VALUES(params),
             shared = VALUES(shared), updated_at = NOW()`,
          [uuid, actor.uuid, body.name, body.report_key, canonicalJson(body.params), body.shared ? 1 : 0],
        );
        recordChanges(req, { saved_view: body.name, shared: body.shared });
        const saved = await one<RowDataPacket>(
          control(),
          'SELECT * FROM report_saved_view WHERE admin_uuid = ? AND name = ?',
          [actor.uuid, body.name],
        );
        sendItem(res, saved, 201);
      },
    },
    {
      method: 'delete',
      path: '/views/:uuid',
      summary: 'Delete a saved view. Only its owner may',
      permission: 'report.view',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const result = await exec(
          control(),
          'DELETE FROM report_saved_view WHERE uuid = ? AND admin_uuid = ?',
          [req.params['uuid'], actor.uuid],
        );
        if (result.affectedRows === 0) {
          throw ApiError.notFound('NO_SUCH_VIEW', 'No saved view of yours has that identifier.');
        }
        recordChanges(req, { deleted_view: req.params['uuid'] });
        sendItem(res, { deleted: true });
      },
    },

    // Scheduled reports
    {
      method: 'get',
      path: '/schedules',
      summary: 'Scheduled report definitions',
      permission: 'report.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        const found = await rows<RowDataPacket>(
          control(),
          'SELECT * FROM report_schedule ORDER BY created_at DESC LIMIT 500',
        );
        sendList(
          res,
          found.map((r) => ({
            ...r,
            params: parseJson<Record<string, unknown>>(r['params'] as string | null, {}),
            recipients: parseJson<string[]>(r['recipients'] as string | null, []),
            delivery: 'none. This service renders into an outbox and sends nothing',
          })),
        );
      },
    },
    {
      method: 'post',
      path: '/schedules',
      summary: 'Create a scheduled report. Nothing is ever sent to the recipients',
      permission: 'report.view',
      validate: {
        body: Joi.object({
          name: Joi.string().max(120).required(),
          report_key: Joi.string().max(48).required(),
          params: paramsSchema.default({}),
          cadence: Joi.string().valid('daily', 'weekly', 'monthly').default('daily'),
          hour_utc: Joi.number().integer().min(0).max(23).default(6),
          day_of_week: Joi.number().integer().min(1).max(7).allow(null).default(null),
          day_of_month: Joi.number().integer().min(1).max(28).allow(null).default(null),
          format: Joi.string().valid('csv', 'json').default('csv'),
          recipients: Joi.array().items(Joi.string().email()).max(50).default([]),
          enabled: Joi.boolean().default(true),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          name: string;
          report_key: string;
          params: Record<string, unknown>;
          cadence: 'daily' | 'weekly' | 'monthly';
          hour_utc: number;
          day_of_week: number | null;
          day_of_month: number | null;
          format: 'csv' | 'json';
          recipients: string[];
          enabled: boolean;
        };
        if (getReport(body.report_key) === null) {
          throw ApiError.badRequest('NO_SUCH_REPORT', `There is no report called "${body.report_key}".`);
        }
        const actor = adminOf(req);
        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO report_schedule (uuid, name, report_key, params, cadence, hour_utc,
             day_of_week, day_of_month, format, recipients, enabled, created_by, next_run_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            uuid,
            body.name,
            body.report_key,
            canonicalJson(body.params),
            body.cadence,
            body.hour_utc,
            body.day_of_week,
            body.day_of_month,
            body.format,
            canonicalJson(body.recipients),
            body.enabled ? 1 : 0,
            actor.uuid,
            nextRunAt(body, new Date()),
          ],
        );
        recordChanges(req, { schedule: body.name, report: body.report_key, cadence: body.cadence });
        sendItem(
          res,
          {
            uuid,
            delivery: 'none. Renders into report_outbox. Nothing here sends mail',
          },
          201,
        );
      },
    },
    {
      method: 'post',
      path: '/schedules/tick',
      summary: 'Render every schedule that is due into the outbox. Sends nothing',
      permission: 'report.view',
      validate: { body: Joi.object({ now: Joi.date().iso().optional() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { now?: Date };
        const result = await withJobLockOr409('report.tick', () =>
          runScheduleTick(body.now ?? new Date()),
        );
        recordChanges(req, { rendered: result.rendered, failed: result.failed });
        sendItem(res, result);
      },
    },
    {
      method: 'get',
      path: '/outbox',
      summary: 'What the scheduler rendered, and the fact that none of it was delivered',
      permission: 'report.view',
      validate: {
        query: Joi.object({
          limit: Joi.number().integer().min(1).max(200).default(50),
          with_body: Joi.boolean().default(false),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { limit: number; with_body: boolean };
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT uuid, schedule_uuid, report_key, format, rendered_at, data_as_of, row_count,
                  status, error, delivered_at${q.with_body ? ', body' : ''}
             FROM report_outbox ORDER BY rendered_at DESC LIMIT ?`,
          [q.limit],
        );
        sendList(res, found);
      },
    },
  ],
};
