// PA-7 credits, refunds and write-offs.
//
// credit.issue is conditionally two-person: at or below
// CREDIT_TWO_PERSON_BOUND_MICROS one approver is enough, above it a second
// administrator must agree. The gate resolves that from the target's
// amountMicros, which is why the target reads the amount off the request.

import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import { CREDIT_TWO_PERSON_BOUND_MICROS } from '../../../packages/authz/src';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows, transaction, type Row } from '../../db/query';
import { PLATFORM_SCOPE } from '../invoices/numbering';
import { companyForInvoice } from '../invoices/service';
import { paymentProvider } from '../payments/provider';
import { issueCreditNote } from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const creditBody = Joi.object({
  company_uuid: Joi.string().guid().required(),
  destination: Joi.string().valid('invoice', 'wallet').required(),
  invoice_uuid: Joi.string().guid().allow(null).default(null),
  currency: Joi.string().length(3).uppercase().default('USD'),
  reason: Joi.string().min(3).max(500).required(),
  lines: Joi.array()
    .items(
      Joi.object({
        description: Joi.string().min(1).max(255).required(),
        amount_micros: Joi.number().integer().min(1).required(),
        tax_micros: Joi.number().integer().min(0).default(0),
        source_invoice_line_uuid: Joi.string().guid().allow(null).default(null),
      }),
    )
    .min(1)
    .required(),
  approval_reason: Joi.string().max(500).allow(null, '').default(null),
});

/** The gate runs before validation, so this reads the raw body defensively. */
function creditTarget(req: Request): {
  type: string;
  id: string | null;
  companyUuid: string | null;
  amountMicros: number;
} {
  const body = (req.body ?? {}) as {
    company_uuid?: unknown;
    lines?: { amount_micros?: unknown; tax_micros?: unknown }[];
  };
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const total = lines.reduce((sum, line) => {
    const amount = Number(line?.amount_micros ?? 0);
    const tax = Number(line?.tax_micros ?? 0);
    return sum + (Number.isFinite(amount) ? amount : 0) + (Number.isFinite(tax) ? tax : 0);
  }, 0);
  return {
    type: 'credit_note',
    id: null,
    companyUuid: typeof body.company_uuid === 'string' ? body.company_uuid : null,
    amountMicros: Math.trunc(total),
  };
}

export const creditsModule: ModuleDef = {
  name: 'credits',
  basePath: '/credits',
  routes: [
    {
      method: 'post',
      path: '/notes',
      summary: 'Issue a credit note against an invoice or into the wallet',
      permission: 'credit.issue',
      validate: { body: creditBody },
      target: creditTarget,
      approvalPayload: (req) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        return {
          company_uuid: body['company_uuid'],
          destination: body['destination'],
          invoice_uuid: body['invoice_uuid'] ?? null,
          lines: body['lines'],
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          company_uuid: string;
          destination: 'invoice' | 'wallet';
          invoice_uuid: string | null;
          currency: string;
          reason: string;
          lines: {
            description: string;
            amount_micros: number;
            tax_micros: number;
            source_invoice_line_uuid: string | null;
          }[];
        };
        const actor = adminOf(req);
        const ctx = ctxOf(req);

        const company = await companyForInvoice(body.company_uuid);
        if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');

        const total = body.lines.reduce((a, l) => a + l.amount_micros + l.tax_micros, 0);

        const result = await transaction(control(), (conn) =>
          issueCreditNote(conn, {
            companyUuid: body.company_uuid,
            organisationUuid: company.website_uuid ?? PLATFORM_SCOPE,
            invoiceUuid: body.destination === 'invoice' ? body.invoice_uuid : null,
            destination: body.destination,
            currency: body.currency,
            reason: body.reason,
            lines: body.lines.map((l) => ({
              description: l.description,
              amountMicros: l.amount_micros,
              taxMicros: l.tax_micros,
              sourceInvoiceLineUuid: l.source_invoice_line_uuid,
            })),
            approvalUuid: ctx.approvalUuid,
            twoPerson: total > CREDIT_TWO_PERSON_BOUND_MICROS,
            actorUuid: actor.uuid,
          }),
        );

        recordChanges(req, {
          credit_note: result.credit_note_uuid,
          credit_number: result.credit_number,
          total_micros: result.total_micros,
          destination: result.destination,
          two_person: total > CREDIT_TWO_PERSON_BOUND_MICROS,
        });
        sendItem(
          res,
          { ...result, two_person_bound_micros: CREDIT_TWO_PERSON_BOUND_MICROS },
          201,
        );
      },
    },
    {
      method: 'get',
      path: '/notes',
      summary: 'List credit notes',
      permission: 'billing.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          invoice_uuid: Joi.string().guid().optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          company_uuid?: string;
          invoice_uuid?: string;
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
        params.push(q.limit);
        sendList(
          res,
          await rows(
            control(),
            `SELECT * FROM credit_note ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
            params,
          ),
        );
      },
    },
    {
      method: 'get',
      path: '/notes/:uuid',
      summary: 'Read one credit note and its lines',
      permission: 'billing.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const note = await one(control(), 'SELECT * FROM credit_note WHERE uuid = ?', [uuid]);
        if (note === null) throw ApiError.notFound('CREDIT_NOTE_NOT_FOUND', 'No such credit note.');
        const lines = await rows(
          control(),
          'SELECT * FROM credit_note_line WHERE credit_note_uuid = ? ORDER BY line_no',
          [uuid],
        );
        sendItem(res, { ...note, lines });
      },
    },
    {
      method: 'post',
      path: '/refunds',
      summary: 'Record a refund request against a payment',
      permission: 'credit.issue',
      validate: {
        body: Joi.object({
          company_uuid: Joi.string().guid().required(),
          invoice_uuid: Joi.string().guid().allow(null).default(null),
          payment_attempt_uuid: Joi.string().guid().allow(null).default(null),
          amount_micros: Joi.number().integer().min(1).required(),
          currency: Joi.string().length(3).uppercase().default('USD'),
          reason: Joi.string().min(3).max(500).required(),
          approval_reason: Joi.string().max(500).allow(null, '').default(null),
        }),
      },
      target: (req) => {
        const body = (req.body ?? {}) as { company_uuid?: unknown; amount_micros?: unknown };
        const amount = Number(body.amount_micros ?? 0);
        return {
          type: 'refund_request',
          id: null,
          companyUuid: typeof body.company_uuid === 'string' ? body.company_uuid : null,
          amountMicros: Number.isFinite(amount) ? Math.trunc(amount) : 0,
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          company_uuid: string;
          invoice_uuid: string | null;
          payment_attempt_uuid: string | null;
          amount_micros: number;
          currency: string;
          reason: string;
        };
        const actor = adminOf(req);
        const uuid = randomUUID();
        const key = `refund:${uuid}`;

        await exec(
          control(),
          `INSERT INTO refund_request
             (uuid, company_uuid, invoice_uuid, payment_attempt_uuid, amount_micros, currency,
              status, provider, idempotency_key, reason, requested_by)
           VALUES (?,?,?,?,?,?, 'requested', ?, ?, ?, ?)`,
          [
            uuid,
            body.company_uuid,
            body.invoice_uuid,
            body.payment_attempt_uuid,
            body.amount_micros,
            body.currency,
            paymentProvider().name,
            key,
            body.reason.slice(0, 500),
            actor.uuid,
          ],
        );

        recordChanges(req, { refund_request: uuid, amount_micros: body.amount_micros });
        sendItem(
          res,
          {
            refund_request_uuid: uuid,
            status: 'requested',
            idempotency_key: key,
            note: 'Recorded only. Execution goes through the payment provider, and this build carries the deterministic fake.',
          },
          201,
        );
      },
    },
    {
      method: 'post',
      path: '/refunds/:uuid/execute',
      summary: 'Execute a refund through the payment provider',
      permission: 'credit.issue',
      validate: { params: uuidParam, body: Joi.object({}).unknown(false) },
      target: async (req) => {
        const uuid = String(req.params['uuid'] ?? '');
        const found = await one<Row & { company_uuid: string; amount_micros: number | string }>(
          control(),
          'SELECT company_uuid, amount_micros FROM refund_request WHERE uuid = ?',
          [uuid],
        );
        return {
          type: 'refund_request',
          id: uuid,
          companyUuid: found?.company_uuid ?? null,
          amountMicros: found === null ? 0 : Number(found.amount_micros),
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const request = await one<
          Row & {
            uuid: string;
            company_uuid: string;
            amount_micros: number | string;
            currency: string;
            status: string;
            idempotency_key: string;
            reason: string;
            payment_attempt_uuid: string | null;
          }
        >(control(), 'SELECT * FROM refund_request WHERE uuid = ?', [uuid]);
        if (request === null) throw ApiError.notFound('REFUND_NOT_FOUND', 'No such refund request.');
        if (request.status !== 'requested' && request.status !== 'approved') {
          throw ApiError.conflict('REFUND_ALREADY_DECIDED', `This refund is ${request.status}.`);
        }

        let providerRef: string | null = null;
        if (request.payment_attempt_uuid !== null) {
          const attempt = await one<Row & { provider_ref: string | null }>(
            control(),
            'SELECT provider_ref FROM payment_attempt WHERE uuid = ?',
            [request.payment_attempt_uuid],
          );
          providerRef = attempt?.provider_ref ?? null;
        }

        const result = await paymentProvider().refund({
          idempotencyKey: request.idempotency_key,
          companyUuid: request.company_uuid,
          providerRef,
          amountMicros: Number(request.amount_micros),
          currency: request.currency,
          reason: request.reason,
        });

        await exec(
          control(),
          `UPDATE refund_request
              SET status = ?, provider_ref = ?, failure_code = ?, decided_by = ?, completed_at = NOW()
            WHERE uuid = ?`,
          [
            result.ok ? 'succeeded' : 'failed',
            result.providerRef,
            result.failureCode,
            adminOf(req).uuid,
            uuid,
          ],
        );

        recordChanges(req, { refund_request: uuid, outcome: result.ok ? 'succeeded' : 'failed' });
        sendItem(res, {
          refund_request_uuid: uuid,
          status: result.ok ? 'succeeded' : 'failed',
          provider: paymentProvider().name,
          provider_ref: result.providerRef,
          failure_code: result.failureCode,
        });
      },
    },
    {
      method: 'get',
      path: '/refunds',
      summary: 'List refund requests',
      permission: 'billing.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(100) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(
          res,
          await rows(control(), 'SELECT * FROM refund_request ORDER BY id DESC LIMIT ?', [limit]),
        );
      },
    },
    {
      method: 'get',
      path: '/write-offs',
      summary: 'List invoices written off as uncollectible',
      permission: 'billing.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(100) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(
          res,
          await rows(control(), 'SELECT * FROM invoice_write_off ORDER BY id DESC LIMIT ?', [limit]),
        );
      },
    },
  ],
};
