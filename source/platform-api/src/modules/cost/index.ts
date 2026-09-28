// Cost and margin (pack W3.1, D5).

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { aiCostTotals, listStoredAiCost, recomputeAiCost } from './ai-cost';
import { coverage, marginBy, type MarginDimension } from './margin';
import { formatMicros } from './money';
import { dateParam, isoDate } from './request-helpers';

const dateOnly = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

export const costModule: ModuleDef = {
  name: 'cost',
  basePath: '/cost',
  routes: [
    {
      method: 'post',
      path: '/ai/recompute',
      summary: 'Recompute AI cost from the price book (dry run unless apply is sent)',
      permission: 'cost.edit',
      validate: {
        body: Joi.object({
          company_uuid: Joi.string().guid().allow(null),
          from: dateOnly.required(),
          to: dateOnly.required(),
          vendor: Joi.string().max(40),
          sku: Joi.string().max(80),
          apply: Joi.boolean().default(false),
        }),
      },
      target: (req) => {
        const body = req.body as { company_uuid?: string | null };
        return body.company_uuid
          ? { type: 'company', id: body.company_uuid, companyUuid: body.company_uuid }
          : null;
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          company_uuid?: string | null;
          from: string;
          to: string;
          vendor?: string;
          sku?: string;
          apply: boolean;
        };
        const report = await recomputeAiCost({
          companyUuid: body.company_uuid ?? null,
          from: body.from,
          to: body.to,
          ...(body.vendor === undefined ? {} : { vendor: body.vendor }),
          ...(body.sku === undefined ? {} : { sku: body.sku }),
          apply: body.apply,
          actorUuid: actor.uuid,
        });
        if (body.apply) {
          recordChanges(req, {
            ai_cost_rows_written: report.rows_written,
            from: body.from,
            to: body.to,
            sku: report.sku,
          });
        }
        sendItem(res, report, body.apply && report.rows_written > 0 ? 201 : 200);
      },
    },
    {
      method: 'get',
      path: '/ai',
      summary: 'Recomputed AI cost beside the vendor figure, with the variance',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid(),
          from: dateOnly,
          to: dateOnly,
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      target: (req) => {
        const q = req.query as { company_uuid?: string };
        return q.company_uuid ? { type: 'company', id: q.company_uuid, companyUuid: q.company_uuid } : null;
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          company_uuid?: string;
          from?: string;
          to?: string;
          limit: number;
        };
        const found = await listStoredAiCost({
          companyUuid: q.company_uuid ?? null,
          from: q.from ?? null,
          to: q.to ?? null,
          limit: q.limit,
        });
        sendList(
          res,
          found.map((r) => ({
            uuid: r.uuid,
            company_uuid: r.company_uuid,
            usage_date: r.usage_date instanceof Date ? isoDate(r.usage_date) : String(r.usage_date).slice(0, 10),
            agent_id: r.agent_id,
            channel: r.channel,
            total_tokens: r.total_tokens,
            recomputed_cost_micros: r.recomputed_cost_micros,
            recomputed_cost: formatMicros(r.recomputed_cost_micros, 4),
            vendor_cost_micros: r.vendor_cost_micros,
            vendor_cost: r.vendor_cost_micros === null ? null : formatMicros(r.vendor_cost_micros, 4),
            variance_micros: r.variance_micros,
            variance: r.variance_micros === null ? null : formatMicros(r.variance_micros, 4),
            currency: r.currency,
            token_sku: r.token_sku,
            token_price_micros: r.token_price_micros,
            token_price_uuid: r.token_price_uuid,
            token_split_known: r.token_split_known === 1,
            priced: r.priced === 1,
            unpriced_reason: r.unpriced_reason,
            computed_at: r.computed_at,
          })),
        );
      },
    },
    {
      method: 'get',
      path: '/ai/totals',
      summary: 'Totals of the recomputed AI cost against the vendor figure',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid(),
          from: dateOnly.required(),
          to: dateOnly.required(),
        }),
      },
      target: (req) => {
        const q = req.query as { company_uuid?: string };
        return q.company_uuid ? { type: 'company', id: q.company_uuid, companyUuid: q.company_uuid } : null;
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; from: string; to: string };
        const totals = await aiCostTotals({
          companyUuid: q.company_uuid ?? null,
          from: q.from,
          to: q.to,
        });
        sendItem(res, {
          ...totals,
          recomputed: formatMicros(totals.recomputed_micros, 4),
          vendor: formatMicros(totals.vendor_micros, 4),
          variance: formatMicros(totals.variance_micros, 4),
          note:
            totals.rows === 0
              ? 'Nothing has been recomputed for that period. Run the recompute first; this is not a bill of zero.'
              : 'Our figure and the vendor’s, side by side. Neither overwrites the other.',
        });
      },
    },
  ],
};

export const marginModule: ModuleDef = {
  name: 'margin',
  basePath: '/margin',
  routes: [
    {
      method: 'get',
      path: '/coverage',
      summary: 'What share of calls have a cost row at all',
      permission: 'margin.view',
      validate: { query: Joi.object({ from: Joi.string().isoDate(), to: Joi.string().isoDate() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from?: string; to?: string };
        const to = dateParam(q.to);
        const from = dateParam(q.from, new Date(to.getTime() - 30 * 24 * 3600 * 1000));
        sendItem(res, await coverage(from, to));
      },
    },
    {
      method: 'get',
      path: '/summary',
      summary: 'Margin by company, plan, destination country, carrier or day',
      permission: 'margin.view',
      validate: {
        query: Joi.object({
          by: Joi.string().valid('company', 'plan', 'country', 'carrier', 'day').default('company'),
          company_uuid: Joi.string().guid(),
          from: Joi.string().isoDate(),
          to: Joi.string().isoDate(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      target: (req) => {
        const q = req.query as { company_uuid?: string };
        return q.company_uuid ? { type: 'company', id: q.company_uuid, companyUuid: q.company_uuid } : null;
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          by: MarginDimension;
          company_uuid?: string;
          from?: string;
          to?: string;
          limit: number;
        };
        const to = dateParam(q.to);
        const from = dateParam(q.from, new Date(to.getTime() - 30 * 24 * 3600 * 1000));
        sendItem(
          res,
          await marginBy({
            dimension: q.by,
            from,
            to,
            companyUuid: q.company_uuid ?? null,
            limit: q.limit,
          }),
        );
      },
    },
  ],
};
