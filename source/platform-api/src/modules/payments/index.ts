// PA-7 payments: attempts, an idempotent retry, and the read-only reconciler.

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { rows } from '../../db/query';
import { toMicros } from '../invoices/money';
import { findInvoice } from '../invoices/service';
import {
  attemptPayment,
  invoiceForRetry,
  outstandingFor,
  reconcile,
  type AttemptRow,
} from './service';

const dateOnly = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

const retryBody = Joi.object({
  invoice_uuid: Joi.string().guid().required(),
  idempotency_key: Joi.string().min(8).max(120).required(),
  amount_micros: Joi.number().integer().min(1).optional(),
});

async function invoiceTargetFromBody(req: Request): Promise<{
  type: string;
  id: string | null;
  companyUuid: string | null;
  amountMicros: number | null;
}> {
  const body = (req.body ?? {}) as { invoice_uuid?: unknown; amount_micros?: unknown };
  const uuid = typeof body.invoice_uuid === 'string' ? body.invoice_uuid : null;
  const invoice = uuid === null ? null : await findInvoice(uuid);
  return {
    type: 'invoice',
    id: uuid,
    companyUuid: invoice?.company_uuid ?? null,
    amountMicros:
      typeof body.amount_micros === 'number'
        ? body.amount_micros
        : invoice === null
          ? null
          : toMicros(invoice.amount_due_micros),
  };
}

export const paymentsModule: ModuleDef = {
  name: 'payments',
  basePath: '/payments',
  routes: [
    {
      method: 'get',
      path: '/attempts',
      summary: 'List payment attempts, with the failure reason where there is one',
      permission: 'billing.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          invoice_uuid: Joi.string().guid().optional(),
          status: Joi.string().valid('pending', 'succeeded', 'failed', 'cancelled').optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          company_uuid?: string;
          invoice_uuid?: string;
          status?: string;
          limit: number;
        };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid !== undefined) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.invoice_uuid !== undefined) {
          where.push('invoice_uuid = ?');
          params.push(q.invoice_uuid);
        }
        if (q.status !== undefined) {
          where.push('status = ?');
          params.push(q.status);
        }
        params.push(q.limit);
        sendList(
          res,
          await rows<AttemptRow>(
            control(),
            `SELECT * FROM payment_attempt ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
            params,
          ),
        );
      },
    },
    {
      method: 'post',
      path: '/retry',
      summary: 'Retry a payment against an invoice, once per idempotency key',
      permission: 'payment.retry',
      validate: { body: retryBody },
      target: invoiceTargetFromBody,
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          invoice_uuid: string;
          idempotency_key: string;
          amount_micros?: number;
        };
        const actor = adminOf(req);
        const invoice = await invoiceForRetry(body.invoice_uuid);
        const outstanding = await outstandingFor(invoice);
        const amount = body.amount_micros ?? outstanding;

        if (amount > outstanding) {
          throw ApiError.badRequest(
            'AMOUNT_EXCEEDS_OUTSTANDING',
            `That invoice has ${outstanding} micros outstanding.`,
          );
        }

        const result = await attemptPayment({
          companyUuid: invoice.company_uuid,
          invoiceUuid: invoice.uuid,
          amountMicros: amount,
          currency: invoice.currency,
          idempotencyKey: body.idempotency_key,
          description: `Invoice ${invoice.invoice_number ?? invoice.uuid}`,
          requestedBy: actor.uuid,
        });

        recordChanges(req, {
          invoice: invoice.uuid,
          payment_attempt: result.attempt.uuid,
          replayed: result.replayed,
          status: result.attempt.status,
        });

        sendItem(
          res,
          {
            attempt: result.attempt,
            replayed: result.replayed,
            journal_uuid: result.journalUuid,
            note: result.replayed
              ? 'This idempotency key had already been used. Nothing was charged; the first attempt is returned.'
              : 'Charged once against this idempotency key.',
          },
          result.replayed ? 200 : 201,
        );
      },
    },
    {
      method: 'post',
      path: '/reconcile/dry-run',
      summary: 'Report what the payment records say that this service has never seen',
      permission: 'billing.view',
      validate: {
        body: Joi.object({
          from: dateOnly.required(),
          to: dateOnly.required(),
          limit: Joi.number().integer().min(1).max(5000).default(2000),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { from: string; to: string; limit: number };
        const actor = adminOf(req);
        sendItem(
          res,
          await reconcile({
            from: body.from,
            to: body.to,
            dryRun: true,
            createdBy: actor.uuid,
            limit: body.limit,
          }),
        );
      },
    },
    {
      method: 'post',
      path: '/reconcile/apply',
      summary: 'Record settled legacy charges this service had never seen',
      permission: 'payment.retry',
      validate: {
        body: Joi.object({
          from: dateOnly.required(),
          to: dateOnly.required(),
          limit: Joi.number().integer().min(1).max(5000).default(2000),
          confirm: Joi.boolean().valid(true).required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { from: string; to: string; limit: number };
        const actor = adminOf(req);
        const report = await reconcile({
          from: body.from,
          to: body.to,
          dryRun: false,
          createdBy: actor.uuid,
          limit: body.limit,
        });
        recordChanges(req, { reconcile_run: report.run_uuid, rows_applied: report.rows_applied });
        sendItem(res, report);
      },
    },
    {
      method: 'get',
      path: '/reconcile/runs',
      summary: 'List reconciliation runs',
      permission: 'billing.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(200).default(50) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(
          res,
          await rows(control(), 'SELECT * FROM payment_reconcile_run ORDER BY id DESC LIMIT ?', [
            limit,
          ]),
        );
      },
    },
  ],
};
