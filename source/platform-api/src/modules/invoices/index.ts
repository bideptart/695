// PA-7 invoices: drafts, the run that builds them, issue and void.
// Replaces the POST /invoice/void placeholder that lane PA-1 left behind.

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { withJobLockOr409 } from '../../core/single-instance';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { one, rows, transaction, type Row } from '../../db/query';
import { writeOffInvoice } from '../credits/service';
import { toMicros } from './money';
import { monthPeriod, parsePeriod } from './period';
import {
  createOrResumeRun,
  executeRun,
  runSummary,
  type RunRow,
} from './run';
import {
  findInvoice,
  invoiceView,
  issueInvoice,
  refreshSettlement,
  voidInvoice,
  type InvoiceRow,
} from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const periodBody = Joi.object({
  month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  period_start: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
  period_end: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
  concurrency: Joi.number().integer().min(1).max(16).default(4),
  include_report_mode_usage: Joi.boolean().default(false),
  start_now: Joi.boolean().default(true),
}).or('month', 'period_start');

function periodFrom(body: { month?: string; period_start?: string; period_end?: string }): {
  start: string;
  end: string;
} {
  if (body.month !== undefined) return monthPeriod(body.month);
  if (body.period_start === undefined || body.period_end === undefined) {
    throw ApiError.badRequest('PERIOD_REQUIRED', 'Give a month, or both period_start and period_end.');
  }
  return parsePeriod(body.period_start, body.period_end);
}

async function invoiceTarget(req: Request): Promise<{
  type: string;
  id: string;
  companyUuid: string | null;
  organisationUuid: string | null;
  amountMicros: number | null;
}> {
  const uuid = String(req.params['uuid'] ?? '');
  const invoice = await findInvoice(uuid);
  return {
    type: 'invoice',
    id: uuid,
    companyUuid: invoice?.company_uuid ?? null,
    organisationUuid: invoice?.organisation_uuid ?? null,
    amountMicros: invoice === null ? null : toMicros(invoice.total_micros),
  };
}

export const invoicesModule: ModuleDef = {
  name: 'invoices',
  basePath: '/invoices',
  routes: [
    {
      method: 'post',
      path: '/runs',
      summary: 'Build draft invoices for every customer for a closed period',
      permission: 'invoice.issue',
      validate: { body: periodBody },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          month?: string;
          period_start?: string;
          period_end?: string;
          concurrency: number;
          include_report_mode_usage: boolean;
          start_now: boolean;
        };
        const period = periodFrom(body);
        const actor = adminOf(req);

        // The whole run, creation included, is one runner's work: two processes
        // creating a run for the same period would both build drafts.
        const { created, summary } = await withJobLockOr409('invoice.run', async () => {
          const made = await createOrResumeRun({
            period,
            requestedBy: actor.uuid,
            concurrency: body.concurrency,
          });
          let built = await runSummary(made.runUuid);
          if (body.start_now) {
            built = await executeRun(made.runUuid, {
              includeReportModeUsage: body.include_report_mode_usage,
            });
          }
          return { created: made, summary: built };
        });

        recordChanges(req, {
          invoice_run: created.runUuid,
          period,
          new_run: created.created,
          built: summary?.built ?? 0,
        });
        sendItem(res, { ...summary, period, new_run: created.created }, created.created ? 201 : 200);
      },
    },
    {
      method: 'get',
      path: '/runs',
      summary: 'List invoice runs',
      permission: 'invoice.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(200).default(50) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(
          res,
          await rows<RunRow>(control(), 'SELECT * FROM invoice_run ORDER BY id DESC LIMIT ?', [limit]),
        );
      },
    },
    {
      method: 'get',
      path: '/runs/:uuid',
      summary: 'Read one invoice run and its per-customer step state',
      permission: 'invoice.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const run = await one<RunRow>(control(), 'SELECT * FROM invoice_run WHERE uuid = ?', [uuid]);
        if (run === null) throw ApiError.notFound('RUN_NOT_FOUND', 'No such invoice run.');
        const steps = await rows(
          control(),
          'SELECT company_uuid, state, invoice_uuid, attempt, skip_reason, error FROM invoice_run_company WHERE run_uuid = ? ORDER BY id',
          [uuid],
        );
        sendItem(res, { run, steps, step_count: steps.length });
      },
    },
    {
      method: 'post',
      path: '/runs/:uuid/resume',
      summary: 'Resume an invoice run that stopped part way',
      permission: 'invoice.issue',
      validate: {
        params: uuidParam,
        body: Joi.object({ include_report_mode_usage: Joi.boolean().default(false) }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const body = req.body as { include_report_mode_usage: boolean };
        const summary = await executeRun(uuid, {
          includeReportModeUsage: body.include_report_mode_usage,
        });
        recordChanges(req, { resumed_run: uuid, built: summary.built, failed: summary.failed });
        sendItem(res, summary);
      },
    },
    {
      method: 'post',
      path: '/issue-bulk',
      summary: 'Issue many reviewed drafts at once',
      permission: 'invoice.issue',
      validate: {
        body: Joi.object({
          invoice_uuids: Joi.array().items(Joi.string().guid()).min(1).max(500).required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { invoice_uuids: uuids } = req.body as { invoice_uuids: string[] };
        const actor = adminOf(req);
        const issued: unknown[] = [];
        const refused: unknown[] = [];

        for (const uuid of uuids) {
          try {
            const result = await transaction(control(), (conn) =>
              issueInvoice(conn, uuid, actor.uuid),
            );
            issued.push({ invoice_uuid: uuid, invoice_number: result.invoiceNumber });
          } catch (err) {
            refused.push({
              invoice_uuid: uuid,
              code: err instanceof ApiError ? err.code : 'ISSUE_FAILED',
              message: err instanceof Error ? err.message : String(err),
            });
          }
        }

        recordChanges(req, { issued: issued.length, refused: refused.length });
        sendItem(res, { issued, refused, issued_count: issued.length, refused_count: refused.length });
      },
    },
    {
      method: 'get',
      path: '',
      summary: 'List invoices',
      permission: 'invoice.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          status: Joi.string()
            .valid('draft', 'issued', 'paid', 'partially_paid', 'void', 'uncollectible')
            .optional(),
          run_uuid: Joi.string().guid().optional(),
          period_start: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          company_uuid?: string;
          status?: string;
          run_uuid?: string;
          period_start?: string;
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
        if (q.run_uuid !== undefined) {
          where.push('run_uuid = ?');
          params.push(q.run_uuid);
        }
        if (q.period_start !== undefined) {
          where.push('period_start = ?');
          params.push(q.period_start);
        }
        params.push(q.limit);
        const found = await rows<InvoiceRow>(
          control(),
          `SELECT * FROM invoice ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
          params,
        );
        sendList(res, found.map(invoiceView));
      },
    },
    {
      method: 'get',
      path: '/:uuid',
      summary: 'Read one invoice',
      permission: 'invoice.view',
      validate: { params: uuidParam },
      target: invoiceTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const invoice = await findInvoice(req.params['uuid'] as string);
        if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
        sendItem(res, invoiceView(invoice));
      },
    },
    {
      method: 'get',
      path: '/:uuid/lines',
      summary: 'Read the lines of one invoice, each with the row it came from',
      permission: 'invoice.view',
      validate: { params: uuidParam },
      target: invoiceTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const invoice = await findInvoice(uuid);
        if (invoice === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');
        const lines = await rows<Row>(
          control(),
          'SELECT * FROM invoice_line WHERE invoice_uuid = ? ORDER BY line_no',
          [uuid],
        );
        sendList(res, lines);
      },
    },
    {
      method: 'post',
      path: '/:uuid/issue',
      summary: 'Issue a reviewed draft, which allocates its number',
      permission: 'invoice.issue',
      validate: { params: uuidParam, body: Joi.object({}).unknown(false) },
      target: invoiceTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const actor = adminOf(req);
        const result = await transaction(control(), (conn) => issueInvoice(conn, uuid, actor.uuid));
        recordChanges(req, {
          invoice: uuid,
          status: { from: 'draft', to: 'issued' },
          invoice_number: result.invoiceNumber,
        });
        sendItem(res, {
          invoice_uuid: uuid,
          invoice_number: result.invoiceNumber,
          issued_at: result.issuedAt,
          due_at: result.dueAt,
          journal_uuid: result.journalUuid,
        });
      },
    },
    {
      method: 'post',
      path: '/:uuid/void',
      summary: 'Void an issued invoice. It keeps its number and nothing is deleted',
      permission: 'invoice.void',
      validate: {
        params: uuidParam,
        body: Joi.object({
          reason: Joi.string().min(3).max(500).required(),
          approval_reason: Joi.string().max(500).allow(null, '').default(null),
        }),
      },
      target: invoiceTarget,
      approvalPayload: (req) => ({
        invoice_uuid: req.params['uuid'],
        reason: (req.body as { reason?: string }).reason,
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const { reason } = req.body as { reason: string };
        const before = await findInvoice(uuid);
        if (before === null) throw ApiError.notFound('INVOICE_NOT_FOUND', 'No such invoice.');

        const result = await transaction(control(), (conn) =>
          voidInvoice(conn, uuid, {
            reason,
            approvalUuid: ctx.approvalUuid,
            actorUuid: actor.uuid,
          }),
        );

        recordChanges(req, {
          invoice: uuid,
          status: { from: before.status, to: 'void' },
          invoice_number_kept: result.invoiceNumber,
          reason,
        });
        sendItem(res, {
          invoice_uuid: uuid,
          invoice_number: result.invoiceNumber,
          status: 'void',
          reversal_journal_uuid: result.journalUuid,
          note: 'The number is kept. A void invoice is never deleted and never renumbered.',
        });
      },
    },
    {
      method: 'post',
      path: '/:uuid/write-off',
      summary: 'Write an unpaid invoice off as uncollectible',
      permission: 'credit.issue',
      validate: {
        params: uuidParam,
        body: Joi.object({
          reason: Joi.string().min(3).max(500).required(),
          approval_reason: Joi.string().max(500).allow(null, '').default(null),
        }),
      },
      target: invoiceTarget,
      approvalPayload: (req) => ({
        invoice_uuid: req.params['uuid'],
        reason: (req.body as { reason?: string }).reason,
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const { reason } = req.body as { reason: string };

        const result = await transaction(control(), async (conn) => {
          const written = await writeOffInvoice(conn, uuid, {
            reason,
            approvalUuid: ctx.approvalUuid,
            actorUuid: actor.uuid,
          });
          await refreshSettlement(conn, uuid);
          return written;
        });

        recordChanges(req, { invoice: uuid, write_off_micros: result.amountMicros, reason });
        sendItem(res, result, 201);
      },
    },
  ],
};
