// Serving endpoints for the rolled-up facts (pack W4.3, G2, G6).
//
// Every route here reads a fact table. Nothing here opens a tenant database,
// and this file deliberately does not import ./collector or ./tenant-pool.
// tests/unit/pa8-serving-path.test.ts fails if that ever changes.

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import {
  carrierQuality,
  collectorControl,
  companiesByState,
  dataAsOf,
  ledgerAvailability,
  listRuns,
  platformSummary,
  runSteps,
  statesOf,
  topCompanies,
  usageFacts,
} from './facts';

const dayRange = {
  from: Joi.date().iso().required(),
  to: Joi.date().iso().required(),
};

function day(value: unknown): string {
  return new Date(value as string).toISOString().slice(0, 10);
}

/** Contract 3.8 plus pack G6: a list says when it was computed and how many rows. */
function factList(
  res: Response,
  data: unknown[],
  computedAt: string | null,
  source: string,
): void {
  res.status(200).json({
    data,
    row_count: data.length,
    data_as_of: computedAt,
    source,
    next_cursor: null,
  });
}

export const rollupsModule: ModuleDef = {
  name: 'rollups',
  basePath: '/rollups',
  routes: [
    {
      method: 'get',
      path: '/usage',
      summary: 'Daily usage facts per company',
      permission: 'report.view',
      validate: {
        query: Joi.object({
          ...dayRange,
          company_uuid: Joi.string().guid().optional(),
          source: Joi.string().valid('usage_meter', 'tenant_call_history', 'mongo_ai').optional(),
          service: Joi.string().valid('CALL', 'SMS', 'MMS', 'FAX', 'AI').optional(),
          limit: Joi.number().integer().min(1).max(2000).default(500),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          from: Date;
          to: Date;
          company_uuid?: string;
          source?: string;
          service?: string;
          limit: number;
        };
        const from = day(q.from);
        const to = day(q.to);
        const data = await usageFacts({
          dayFrom: from,
          dayTo: to,
          companyUuid: q.company_uuid,
          source: q.source,
          service: q.service,
          limit: q.limit,
        });
        factList(res, data, await dataAsOf('fact_daily_company_usage', from, to), 'fact_daily_company_usage');
      },
    },
    {
      method: 'get',
      path: '/platform-summary',
      summary: 'One row a day for the whole platform',
      permission: 'dashboard.view',
      validate: { query: Joi.object(dayRange) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date };
        const from = day(q.from);
        const to = day(q.to);
        const found = await platformSummary(from, to);
        const data = found.map((row) => ({ ...row, companies_by_state: statesOf(row) }));
        factList(res, data, await dataAsOf('fact_daily_platform_summary', from, to), 'fact_daily_platform_summary');
      },
    },
    {
      method: 'get',
      path: '/companies-by-state',
      summary: 'Companies counted by service state, straight from the main database',
      permission: 'dashboard.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendItem(res, await companiesByState());
      },
    },
    {
      method: 'get',
      path: '/top-companies',
      summary: 'The companies with the most minutes in a period',
      permission: 'report.view',
      validate: {
        query: Joi.object({
          ...dayRange,
          limit: Joi.number().integer().min(1).max(200).default(20),
          source: Joi.string().valid('usage_meter', 'tenant_call_history').default('usage_meter'),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date; limit: number; source: string };
        const from = day(q.from);
        const to = day(q.to);
        const data = await topCompanies(from, to, q.limit, q.source);
        factList(res, data, await dataAsOf('fact_daily_company_usage', from, to), q.source);
      },
    },
    {
      method: 'get',
      path: '/carrier-quality',
      summary: 'ASR, ACD, PDD and MOS by carrier and day, where a real source exists',
      permission: 'carrier.view',
      validate: { query: Joi.object(dayRange) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date };
        const from = day(q.from);
        const to = day(q.to);
        const data = await carrierQuality(from, to);
        factList(res, data, await dataAsOf('fact_daily_carrier_quality', from, to), 'fact_daily_carrier_quality');
      },
    },
    {
      method: 'get',
      path: '/ledger-availability',
      summary: 'Whether revenue and cost ledgers exist yet, so a screen never prints a made-up zero',
      permission: 'report.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendItem(res, await ledgerAvailability());
      },
    },
    {
      method: 'get',
      path: '/runs',
      summary: 'Collection runs, with the peak tenant connections each one held',
      permission: 'rollup.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(200).default(50) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(res, await listRuns(limit));
      },
    },
    {
      method: 'get',
      path: '/runs/:uuid/steps',
      summary: 'What the collector did in each tenant, and where it stopped',
      permission: 'rollup.view',
      validate: {
        params: Joi.object({ uuid: Joi.string().guid().required() }),
        query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(200) }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(res, await runSteps(req.params['uuid'] as string, limit));
      },
    },
    {
      method: 'get',
      path: '/control',
      summary: 'The collector kill switch and its limits',
      permission: 'rollup.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendItem(res, await collectorControl());
      },
    },
  ],
};
