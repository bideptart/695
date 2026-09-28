import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef, RouteDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec } from '../../db/query';
import { findCompany, listCompanies, purgeDryRun, setServiceStatus, type ServiceStatus } from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });
const reasonBody = Joi.object({
  reason: Joi.string().max(64).allow(null, '').default(null),
  approval_reason: Joi.string().max(500).allow(null, '').default(null),
});

/** Scope needs the company's brand, so the target is resolved from the database. */
async function companyTarget(req: Request): Promise<{
  type: string;
  id: string;
  companyUuid: string;
  organisationUuid: string | null;
  createdAtMs: number | null;
}> {
  const uuid = String(req.params['uuid'] ?? '');
  const company = await findCompany(uuid);
  return {
    type: 'company',
    id: uuid,
    companyUuid: uuid,
    organisationUuid: company?.website_uuid ?? null,
    createdAtMs: company?.created_at ? company.created_at.getTime() : null,
  };
}

function stateRoute(path: string, status: ServiceStatus, summary: string): RouteDef {
  return {
    method: 'post',
    path,
    summary,
    permission: 'company.suspend',
    validate: { params: uuidParam, body: reasonBody },
    target: companyTarget,
    handler: async (req: Request, res: Response): Promise<void> => {
      const uuid = req.params['uuid'] as string;
      const company = await findCompany(uuid);
      if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');
      const reason = (req.body as { reason: string | null }).reason;
      const changed = await setServiceStatus({ uuid, status, reason });
      if (!changed) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');
      recordChanges(req, { service_status: { from: company.service_status, to: status }, reason });
      sendItem(res, {
        uuid,
        name: company.name,
        service_status: status,
        previous_service_status: company.service_status,
        reason,
      });
    },
  };
}

export const companyModule: ModuleDef = {
  name: 'company',
  basePath: '/companies',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'List customers and their service state',
      permission: 'company.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(100) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendList(res, await listCompanies(limit));
      },
    },
    {
      method: 'get',
      path: '/:uuid',
      summary: 'Read one customer',
      permission: 'company.view',
      validate: { params: uuidParam },
      target: companyTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const company = await findCompany(req.params['uuid'] as string);
        if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');
        sendItem(res, company);
      },
    },
    stateRoute('/:uuid/restrict', 'RESTRICTED', 'Refuse chargeable outbound calls for this customer'),
    stateRoute('/:uuid/suspend', 'SUSPENDED', 'Refuse all non-emergency outbound calls for this customer'),
    stateRoute('/:uuid/cancel', 'CANCELLED', 'Close this customer down'),
    stateRoute('/:uuid/reactivate', 'ACTIVE', 'Put this customer back into normal service'),
    {
      method: 'post',
      path: '/:uuid/purge-request',
      summary: 'Record an approved purge and report what it would drop (dry run only)',
      permission: 'company.purge',
      validate: { params: uuidParam, body: reasonBody },
      target: companyTarget,
      approvalPayload: (req) => ({ company_uuid: req.params['uuid'] }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const uuid = req.params['uuid'] as string;
        const company = await findCompany(uuid);
        if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');
        if (company.service_status !== 'CANCELLED') {
          throw ApiError.conflict(
            'COMPANY_NOT_CANCELLED',
            'A customer must be cancelled before it can be purged.',
          );
        }

        const report = await purgeDryRun(company);
        const jobUuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO company_purge_job
             (uuid, company_uuid, approval_uuid, reason, requested_by, requested_at, status, dry_run_report)
           VALUES (?,?,?,?,?,NOW(),'dry_run_complete',?)`,
          [
            jobUuid,
            uuid,
            ctx.approvalUuid ?? '',
            (req.body as { reason: string | null }).reason ?? 'not stated',
            actor.uuid,
            JSON.stringify(report),
          ],
        );
        recordChanges(req, { purge_job: jobUuid, dry_run: true, executed: false });
        sendItem(res, { purge_job_uuid: jobUuid, approval_uuid: ctx.approvalUuid, dry_run: report }, 201);
      },
    },
  ],
};
