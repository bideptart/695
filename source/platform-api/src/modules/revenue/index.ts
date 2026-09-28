// PA-7 revenue metrics. Every response carries the formula that produced it.

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { MICROS_PER_UNIT } from '../invoices/money';
import { monthPeriod, parsePeriod, type Period } from '../invoices/period';
import { FORMULAS, ageing, legacyRevenue, revenueMetrics, threePaths } from './service';

const monthQuery = Joi.object({
  month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  period_start: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
  period_end: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).or('month', 'period_start');

function periodFromQuery(q: {
  month?: string;
  period_start?: string;
  period_end?: string;
}): Period {
  if (q.month !== undefined) return monthPeriod(q.month);
  return parsePeriod(q.period_start as string, q.period_end as string);
}

/** The month before a period, for churn. Only defined for a whole calendar month. */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const at = new Date(Date.UTC(y, m - 2, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const revenueModule: ModuleDef = {
  name: 'revenue',
  basePath: '/revenue',
  routes: [
    {
      method: 'get',
      path: '/metrics',
      summary: 'MRR, ARR, ARPU, churn, collected against billed, failed payments',
      permission: 'report.view',
      validate: { query: monthQuery },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          month?: string;
          period_start?: string;
          period_end?: string;
        };
        const period = periodFromQuery(q);
        const previous = q.month === undefined ? null : monthPeriod(previousMonth(q.month));
        const metrics = await revenueMetrics(period, previous);
        sendItem(res, { ...metrics, micros_per_unit: MICROS_PER_UNIT, previous_period: previous });
      },
    },
    {
      method: 'get',
      path: '/three-paths',
      summary: 'The W4.2 proof: invoice totals, the revenue metric and the ledger, side by side',
      permission: 'report.view',
      validate: { query: monthQuery },
      handler: async (req: Request, res: Response): Promise<void> => {
        const period = periodFromQuery(req.query);
        sendItem(res, await threePaths(period));
      },
    },
    {
      method: 'get',
      path: '/ageing',
      summary: 'What is outstanding, by how far past due',
      permission: 'report.view',
      validate: { query: Joi.object({ as_of: Joi.date().iso().optional() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { as_of: asOf } = req.query as unknown as { as_of?: Date };
        sendList(res, await ageing(asOf ?? new Date()));
      },
    },
    {
      method: 'get',
      path: '/legacy',
      summary: 'Billed against collected against failed, from the charge rows, labelled legacy',
      permission: 'report.view',
      validate: { query: monthQuery },
      handler: async (req: Request, res: Response): Promise<void> => {
        const period = periodFromQuery(req.query);
        sendItem(res, { ...(await legacyRevenue(period)), micros_per_unit: MICROS_PER_UNIT });
      },
    },
    {
      method: 'get',
      path: '/dashboard-explained',
      summary: 'What the old revenue tile was actually counting, and what it left out',
      permission: 'report.view',
      validate: { query: monthQuery },
      handler: async (req: Request, res: Response): Promise<void> => {
        const period = periodFromQuery(req.query);
        const legacy = await legacyRevenue(period);
        const modern = await revenueMetrics(period, null);
        sendItem(res, {
          period,
          micros_per_unit: MICROS_PER_UNIT,
          from_charge_rows: {
            billed_micros: legacy.billed_micros,
            collected_micros: legacy.collected_micros,
            failed_micros: legacy.failed_micros,
            failed_rate_by_value: legacy.failed_rate_by_value,
            plan_payment_failures: legacy.plan_payment_failures,
            by_status: legacy.by_status,
          },
          from_invoices: {
            billed_total_micros: modern.billed_total_micros,
            net_revenue_micros: modern.net_revenue_micros,
            collected_micros: modern.collected_micros,
            invoices_issued: modern.invoices_issued,
          },
          why_they_differ:
            'The charge rows are individual payments, raised whenever something was bought or renewed. ' +
            'The invoice figures are periods with lines, and only exist from the moment invoicing was switched on. ' +
            'Before that date the invoice figures are legitimately zero, which is not the same thing as no revenue.',
          the_old_tile:
            'The tile read "0 — Payment not settled". It was reporting settled charges only, and most charges were failing, ' +
            'so it showed nothing while money was genuinely being billed. Billed, collected and failed are three different numbers and it showed one of them.',
          formulas: FORMULAS,
        });
      },
    },
  ],
};
