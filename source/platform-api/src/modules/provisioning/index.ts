// Provisioning: the observer, the failed sign-up list and the state machine.

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { one, rows } from '../../db/query';
import { parseJson } from '../rollups/pa8-common';
import { createJob, readJob, rollbackJob, runJob, STEP_ORDER } from './executor';
import { MANIFEST_VERSION } from './manifest';
import { observe, runObserver } from './observer';

export const provisioningModule: ModuleDef = {
  name: 'provisioning',
  basePath: '/provisioning',
  routes: [
    {
      method: 'post',
      path: '/observe',
      summary: 'Classify every tenant database against the companies rows. Read-only',
      permission: 'provisioning.retry',
      // No body is expected. An empty schema refuses one, rather than letting
      // an unread object through to a handler that ignores it.
      validate: { body: Joi.object({}).max(0) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const result = await runObserver(config().db.mainDatabase);
        recordChanges(req, { observation_run: result.run_uuid, counts: result.counts });
        sendItem(res, {
          run_uuid: result.run_uuid,
          host: result.host,
          manifest_version: result.manifest_version,
          companies_total: result.companies_total,
          companies_live: result.companies_live,
          databases_seen: result.databases_seen,
          counts: result.counts,
          control: result.control,
          note: result.note,
        });
      },
    },
    {
      method: 'get',
      path: '/observations',
      summary: 'The newest classification of every tenant database',
      permission: 'provisioning.view',
      validate: {
        query: Joi.object({
          run_uuid: Joi.string().guid().optional(),
          classification: Joi.string()
            .valid('healthy', 'half_built', 'orphan', 'missing_database', 'unreferenced')
            .optional(),
          limit: Joi.number().integer().min(1).max(500).default(200),
          live: Joi.boolean().default(false),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          run_uuid?: string;
          classification?: string;
          limit: number;
          live: boolean;
        };

        if (q.live) {
          const fresh = await observe(config().db.mainDatabase);
          const filtered = q.classification
            ? fresh.observations.filter((o) => o.classification === q.classification)
            : fresh.observations;
          res.status(200).json({
            data: filtered.slice(0, q.limit),
            row_count: filtered.length,
            data_as_of: new Date().toISOString(),
            counts: fresh.counts,
            host: fresh.host,
            manifest_version: fresh.manifest_version,
            control: fresh.control,
            source: 'information_schema, computed now',
          });
          return;
        }

        const runUuid =
          q.run_uuid ??
          ((await one<RowDataPacket>(
            control(),
            'SELECT uuid FROM tenant_observation_run ORDER BY started_at DESC LIMIT 1',
          ))?.['uuid'] as string | undefined);
        if (runUuid === undefined) {
          res.status(200).json({
            data: [],
            row_count: 0,
            data_as_of: null,
            note: 'The observer has never run here. POST /provisioning/observe first.',
          });
          return;
        }

        const where = ['run_uuid = ?'];
        const params: unknown[] = [runUuid];
        if (q.classification) {
          where.push('classification = ?');
          params.push(q.classification);
        }
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT * FROM tenant_observation WHERE ${where.join(' AND ')} ORDER BY db_name ASC LIMIT ?`,
          [...params, q.limit],
        );
        const run = await one<RowDataPacket>(
          control(),
          'SELECT * FROM tenant_observation_run WHERE uuid = ?',
          [runUuid],
        );
        res.status(200).json({
          data: found.map((r) => ({
            ...r,
            missing_tables: parseJson<string[]>(r['missing_tables'] as string | null, []),
            missing_columns: parseJson<string[]>(r['missing_columns'] as string | null, []),
            narrow_columns: parseJson<string[]>(r['narrow_columns'] as string | null, []),
          })),
          row_count: found.length,
          data_as_of: run === null ? null : new Date(run['finished_at'] as Date).toISOString(),
          run: run,
          source: 'tenant_observation',
        });
      },
    },
    {
      method: 'get',
      path: '/failed-signups',
      summary: 'Companies whose database is missing or half-built, and which migration is missing',
      permission: 'provisioning.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(200) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        const fresh = await observe(config().db.mainDatabase);
        const failed = fresh.observations.filter(
          (o) => o.classification === 'half_built' || o.classification === 'missing_database',
        );
        res.status(200).json({
          data: failed.slice(0, limit),
          row_count: failed.length,
          data_as_of: new Date().toISOString(),
          counts: fresh.counts,
          host: fresh.host,
          manifest_version: MANIFEST_VERSION,
          control: fresh.control,
          note:
            'A half-built database is a sign-up that stopped part way. missing_migration names the earliest ' +
            'migration whose result is absent. There is no migrations ledger inside a tenant database, so ' +
            'presence of the result is the only evidence there is.',
          source: 'information_schema with mycountrymobile_db.companies',
        });
      },
    },
    {
      method: 'get',
      path: '/observation-runs',
      summary: 'Every observer run and its counts, so drift over time is visible',
      permission: 'provisioning.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(200).default(50) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(
          res,
          await rows(control(), 'SELECT * FROM tenant_observation_run ORDER BY started_at DESC LIMIT ?', [limit]),
        );
      },
    },

    // The state machine
    {
      method: 'get',
      path: '/steps',
      summary: 'The ordered steps a sign-up has to complete',
      permission: 'provisioning.view',
      handler: (_req: Request, res: Response): void => {
        res.status(200).json({
          data: STEP_ORDER.map((key, index) => ({ seq: index + 1, step_key: key })),
          row_count: STEP_ORDER.length,
          data_as_of: new Date().toISOString(),
          note:
            'This is the shape the live sign-up should have. default-api is NOT changed by this lane: ' +
            'its createDatabase() still loops migrations and re-throws, and replacing it is the owner decision the pack reserves.',
        });
      },
    },
    {
      method: 'post',
      path: '/jobs',
      summary: 'Create a provisioning job. Ships with the executor disabled',
      permission: 'provisioning.retry',
      validate: {
        body: Joi.object({
          company_name: Joi.string().max(190).required(),
          request: Joi.object().unknown(true).default({}),
          executor: Joi.string().valid('disabled', 'test').default('disabled'),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          company_name: string;
          request: Record<string, unknown>;
          executor: 'disabled' | 'test';
        };
        const actor = adminOf(req);
        const uuid = await createJob({
          companyName: body.company_name,
          request: body.request,
          createdBy: actor.uuid,
          mode: body.executor,
        });
        recordChanges(req, { provisioning_job: uuid, executor: body.executor });
        sendItem(res, await readJob(uuid), 201);
      },
    },
    {
      method: 'get',
      path: '/jobs',
      summary: 'Provisioning jobs and where each one stopped',
      permission: 'provisioning.view',
      validate: {
        query: Joi.object({
          status: Joi.string().max(16).optional(),
          limit: Joi.number().integer().min(1).max(200).default(50),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { status?: string; limit: number };
        const where = q.status ? 'WHERE status = ?' : '';
        const params = q.status ? [q.status, q.limit] : [q.limit];
        sendList(
          res,
          await rows(control(), `SELECT * FROM provisioning_job ${where} ORDER BY created_at DESC LIMIT ?`, params),
        );
      },
    },
    {
      method: 'get',
      path: '/jobs/:uuid',
      summary: 'One job with every step, its attempts, its timings and its error',
      permission: 'provisioning.view',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const job = await readJob(req.params['uuid'] as string);
        if (job === null) throw ApiError.notFound('NOT_FOUND', 'No such provisioning job.');
        sendItem(res, job);
      },
    },
    {
      method: 'post',
      path: '/jobs/:uuid/run',
      summary: 'Run or resume a job from the first step that is not complete',
      permission: 'provisioning.retry',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }), body: Joi.object({}).max(0) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const result = await runJob(req.params['uuid'] as string);
        recordChanges(req, { ran: result.ran, stopped_at: result.stoppedAt, disabled: result.disabled });
        sendItem(res, result);
      },
    },
    {
      method: 'post',
      path: '/jobs/:uuid/rollback',
      summary: 'Undo the completed steps of a job, in reverse',
      permission: 'provisioning.retry',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }), body: Joi.object({ reason: Joi.string().max(255).allow('', null) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const result = await rollbackJob(req.params['uuid'] as string);
        recordChanges(req, { compensated: result.compensated, skipped: result.skipped });
        sendItem(res, result);
      },
    },
  ],
};
