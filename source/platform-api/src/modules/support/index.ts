// The support console API (pack H1, H3, H4).

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { company360, findCompanyRecord, gatherDiagnosticInput } from './company-360';
import { DIAGNOSTICS, DIAGNOSTIC_KEYS, type DiagnosticKey } from './diagnostics';
import { traceCall } from './trace';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

async function companyTarget(req: Request): Promise<{
  type: string;
  id: string;
  companyUuid: string;
  organisationUuid: string | null;
}> {
  const uuid = String(req.params['uuid'] ?? '');
  const company = await findCompanyRecord(uuid);
  return {
    type: 'company',
    id: uuid,
    companyUuid: uuid,
    organisationUuid: company?.website_uuid ?? null,
  };
}

export const supportModule: ModuleDef = {
  name: 'support',
  basePath: '/support',
  routes: [
    {
      method: 'get',
      path: '/companies/:uuid/360',
      summary: 'Everything a support person needs about one customer, on one page',
      permission: 'company.view',
      validate: {
        params: uuidParam,
        query: Joi.object({ calls: Joi.number().integer().min(1).max(50).default(10) }),
      },
      target: companyTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const { calls } = req.query as unknown as { calls: number };
        const found = await company360(req.params['uuid'] as string, calls);
        if (found === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');
        sendItem(res, found);
      },
    },
    {
      method: 'get',
      path: '/calls/:call_uuid/trace',
      summary: 'One call, across every source that holds part of it',
      permission: 'support.trace',
      validate: {
        params: Joi.object({ call_uuid: Joi.string().max(64).required() }),
        query: Joi.object({ company_uuid: Joi.string().guid().optional() }),
      },
      target: (req) => {
        const companyUuid = (req.query as Record<string, unknown>)['company_uuid'];
        return {
          type: 'call',
          id: String(req.params['call_uuid'] ?? ''),
          companyUuid: typeof companyUuid === 'string' ? companyUuid : null,
        };
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const companyUuid = (req.query as Record<string, unknown>)['company_uuid'];
        sendItem(
          res,
          await traceCall(
            req.params['call_uuid'] as string,
            typeof companyUuid === 'string' ? companyUuid : null,
          ),
        );
      },
    },
    {
      method: 'get',
      path: '/diagnostics',
      summary: 'The scripted diagnostics this console can run',
      permission: 'company.view',
      handler: (_req: Request, res: Response): void => {
        sendList(
          res,
          DIAGNOSTIC_KEYS.map((key) => ({
            key,
            question:
              key === 'cannot_sign_in'
                ? 'I cannot sign in'
                : key === 'call_did_not_connect'
                  ? 'My call did not connect'
                  : 'What is this charge',
          })),
        );
      },
    },
    {
      method: 'post',
      path: '/companies/:uuid/diagnose',
      summary: 'Run one scripted diagnostic and get findings plus a next step',
      permission: 'company.view',
      validate: {
        params: uuidParam,
        body: Joi.object({
          scenario: Joi.string()
            .valid(...DIAGNOSTIC_KEYS)
            .required(),
          call_uuid: Joi.string().max(64).allow(null, '').default(null),
          now: Joi.date().iso().optional(),
        }),
      },
      target: companyTarget,
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { scenario: DiagnosticKey; call_uuid: string | null; now?: Date };
        const uuid = req.params['uuid'] as string;
        const input = await gatherDiagnosticInput(
          uuid,
          body.call_uuid === null || body.call_uuid === '' ? null : body.call_uuid,
          body.now ?? new Date(),
        );
        const answer = DIAGNOSTICS[body.scenario](input);
        sendItem(res, {
          ...answer,
          company_uuid: uuid,
          data_as_of: new Date().toISOString(),
        });
      },
    },
  ],
};
