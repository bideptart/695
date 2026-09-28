// Plans, their versions, entitlements, rate bindings and quotes (pack B2, B8, W3.2).

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { rows as queryRows, scalar } from '../../db/query';
import { parseMicros } from '../cost/money';
import { approverUuid } from '../cost/request-helpers';
import {
  BINDING_SERVICES,
  createPlanVersion,
  discardPlanDraft,
  findPlan,
  findPlanVersion,
  listPlanVersions,
  listPlans,
  planVersionDetail,
  planVersionInForce,
  planVersionView,
  publishPlanVersion,
  retirePlanVersion,
  requirePlanDraft,
  setBindings,
  setEntitlements,
  type BindingInput,
  type BindingService,
  type EntitlementInput,
  type PlanVersionRow,
} from './service';
import { monthlyPriceMicros, parseTerms, snapshotPlans } from './snapshot';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const entitlementSchema = Joi.object({
  code: Joi.string().min(1).max(64).required(),
  kind: Joi.string().valid('allowance', 'feature', 'limit').default('allowance'),
  value_numeric: Joi.number().integer().allow(null),
  value_text: Joi.string().max(190).allow(null, ''),
  unit: Joi.string().max(24).allow(null, ''),
});

const bindingSchema = Joi.object({
  service: Joi.string().valid(...BINDING_SERVICES).required(),
  rate_card_version_uuid: Joi.string().guid().allow(null),
  card_uuid: Joi.string().guid().allow(null),
});

async function requireVersion(uuid: string): Promise<PlanVersionRow> {
  const version = await findPlanVersion(uuid);
  if (version === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  return version;
}

export const plansModule: ModuleDef = {
  name: 'plans',
  basePath: '/plans',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'List plans and their version history',
      permission: 'plan.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(200) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        const plans = await listPlans(limit);
        const out: Record<string, unknown>[] = [];
        for (const plan of plans) {
          const versions = await listPlanVersions(plan.uuid);
          const inForce = await planVersionInForce(plan.uuid, new Date());
          out.push({
            uuid: plan.uuid,
            plan_name: plan.plan_name,
            status: plan.status,
            billing_model: plan.billing_model,
            tier: plan.tier,
            product_line: plan.product_line,
            legacy_monthly_price_micros: monthlyPriceMicros(parseTerms(plan.cost)),
            versions: versions.length,
            published_versions: versions.filter((v) => v.status === 'published').length,
            latest_version_no: versions[0]?.version_no ?? null,
            version_in_force_uuid: inForce?.uuid ?? null,
            versioned: versions.length > 0,
          });
        }
        sendList(res, out);
      },
    },
    {
      method: 'post',
      path: '/snapshot',
      summary: 'Turn every existing plan into version 1 of itself (dry run unless apply is sent)',
      permission: 'plan.edit',
      validate: {
        body: Joi.object({
          apply: Joi.boolean().default(false),
          plan_uuid: Joi.string().guid().allow(null),
          effective_from: Joi.date().allow(null),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          apply: boolean;
          plan_uuid?: string | null;
          effective_from?: Date | null;
          limit: number;
        };
        const report = await snapshotPlans({
          apply: body.apply,
          planUuid: body.plan_uuid ?? null,
          effectiveFrom: body.effective_from ?? null,
          actorUuid: actor.uuid,
          limit: body.limit,
        });
        if (body.apply) recordChanges(req, { plans_snapshotted: report.plans_snapshotted });
        sendItem(res, report, body.apply && report.plans_snapshotted > 0 ? 201 : 200);
      },
    },
    {
      method: 'get',
      path: '/:uuid/versions',
      summary: 'List the versions of one plan',
      permission: 'plan.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const planUuid = req.params['uuid'] as string;
        if ((await findPlan(planUuid)) === null) throw ApiError.notFound('PLAN_NOT_FOUND', 'No such plan.');
        sendList(res, (await listPlanVersions(planUuid)).map(planVersionView));
      },
    },
    {
      method: 'post',
      path: '/:uuid/versions',
      summary: 'Start a draft plan version',
      permission: 'plan.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          copy_from_version_uuid: Joi.string().guid().allow(null),
          name: Joi.string().max(80).allow(null, ''),
          effective_from: Joi.date().allow(null),
          price: Joi.alternatives(Joi.string(), Joi.number()),
          price_terms: Joi.array().items(Joi.object().unknown(true)),
          currency: Joi.string().length(3).uppercase(),
          billing_model: Joi.string().valid('PER_SEAT', 'POOL', 'QUOTE'),
          min_seats: Joi.number().integer().min(1),
          pool_size: Joi.number().integer().min(0).allow(null),
          trial_days: Joi.number().integer().min(0).allow(null),
          note: Joi.string().max(255).allow(null, ''),
          entitlements: Joi.array().items(entitlementSchema),
          rate_bindings: Joi.array().items(bindingSchema),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as Record<string, unknown>;
        const version = await createPlanVersion({
          planUuid: req.params['uuid'] as string,
          copyFromVersionUuid: (body['copy_from_version_uuid'] as string | null) ?? null,
          name: (body['name'] as string | null) ?? null,
          effectiveFrom: (body['effective_from'] as Date | null) ?? null,
          ...(body['price'] === undefined ? {} : { priceMicros: parseMicros(body['price'] as string | number) }),
          ...(body['price_terms'] === undefined ? {} : { priceTerms: body['price_terms'] }),
          ...(typeof body['currency'] !== 'string' ? {} : { currency: body['currency'] }),
          ...(body['billing_model'] === undefined
            ? {}
            : { billingModel: body['billing_model'] as 'PER_SEAT' | 'POOL' | 'QUOTE' }),
          ...(body['min_seats'] === undefined ? {} : { minSeats: Number(body['min_seats']) }),
          ...(body['pool_size'] === undefined ? {} : { poolSize: body['pool_size'] as number | null }),
          ...(body['trial_days'] === undefined ? {} : { trialDays: body['trial_days'] as number | null }),
          note: (body['note'] as string | null) ?? null,
          createdBy: actor.uuid,
          ...(body['entitlements'] === undefined
            ? {}
            : { entitlements: body['entitlements'] as EntitlementInput[] }),
          ...(body['rate_bindings'] === undefined ? {} : { bindings: body['rate_bindings'] as BindingInput[] }),
        });
        recordChanges(req, { created_plan_version: version.uuid, version_no: version.version_no });
        sendItem(res, await planVersionDetail(version), 201);
      },
    },
    {
      method: 'get',
      path: '/versions/:uuid',
      summary: 'Read one plan version with its entitlements and rate bindings',
      permission: 'plan.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        sendItem(res, await planVersionDetail(await requireVersion(req.params['uuid'] as string)));
      },
    },
    {
      method: 'put',
      path: '/versions/:uuid/entitlements',
      summary: 'Replace the entitlements of a draft plan version',
      permission: 'plan.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({ entitlements: Joi.array().items(entitlementSchema).required() }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requirePlanDraft(req.params['uuid'] as string);
        const body = req.body as { entitlements: EntitlementInput[] };
        const n = await setEntitlements(version.uuid, body.entitlements);
        recordChanges(req, { plan_version: version.uuid, entitlements: n });
        sendItem(res, await planVersionDetail(await requireVersion(version.uuid)));
      },
    },
    {
      method: 'put',
      path: '/versions/:uuid/rate-bindings',
      summary: 'Replace the rate card bindings of a draft plan version',
      permission: 'plan.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({ rate_bindings: Joi.array().items(bindingSchema).required() }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requirePlanDraft(req.params['uuid'] as string);
        const body = req.body as { rate_bindings: BindingInput[] };
        const n = await setBindings(version.uuid, body.rate_bindings);
        recordChanges(req, { plan_version: version.uuid, rate_bindings: n });
        sendItem(res, await planVersionDetail(await requireVersion(version.uuid)));
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/publish',
      summary: 'Publish a plan version, making it immutable',
      permission: 'plan.publish',
      validate: {
        params: uuidParam,
        body: Joi.object({
          effective_from: Joi.date().allow(null),
          approval_reason: Joi.string().max(500).allow(null, ''),
        }),
      },
      approvalPayload: (req) => ({ plan_version_uuid: req.params['uuid'] }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { effective_from?: Date | null };
        const published = await publishPlanVersion({
          versionUuid: req.params['uuid'] as string,
          effectiveFrom: body.effective_from ?? null,
          publishedBy: actor.uuid,
          approvedBy: await approverUuid(req),
        });
        // Grandfathering, stated as a number: everybody on an older version of
        // this same plan, who has NOT been moved by publishing it.
        const subscriptionsOnOtherVersions = Number(
          (await scalar<number>(
            control(),
            `SELECT COUNT(*) AS n FROM subscription s
               JOIN plan_version v ON v.uuid = s.plan_version_uuid
              WHERE v.plan_uuid = ? AND s.plan_version_uuid <> ?`,
            [published.plan_uuid, published.uuid],
          )) ?? 0,
        );
        recordChanges(req, {
          published_plan_version: published.uuid,
          version_no: published.version_no,
          price_micros: published.price_micros,
          checksum: published.checksum,
        });
        sendItem(res, {
          ...(await planVersionDetail(published)),
          grandfathering: {
            subscriptions_left_where_they_were: subscriptionsOnOtherVersions,
            note: 'Publishing a version moves nobody. Existing subscriptions stay on the version they are on until somebody migrates them deliberately.',
          },
        });
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/retire',
      summary: 'Retire a published plan version',
      permission: 'plan.publish',
      validate: { params: uuidParam, body: Joi.object({ approval_reason: Joi.string().max(500).allow(null, '') }) },
      approvalPayload: (req) => ({ retire_plan_version_uuid: req.params['uuid'] }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const retired = await retirePlanVersion(req.params['uuid'] as string);
        recordChanges(req, { retired_plan_version: retired.uuid });
        sendItem(res, await planVersionDetail(retired));
      },
    },
    {
      method: 'delete',
      path: '/versions/:uuid',
      summary: 'Discard a draft plan version',
      permission: 'plan.edit',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requirePlanDraft(req.params['uuid'] as string);
        await discardPlanDraft(version.uuid);
        recordChanges(req, { discarded_plan_version: version.uuid });
        sendItem(res, { uuid: version.uuid, discarded: true });
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/quote',
      summary: 'Make a private plan version for one customer, from this one (pack B8)',
      permission: 'plan.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          company_uuid: Joi.string().guid().required(),
          price: Joi.alternatives(Joi.string(), Joi.number()),
          name: Joi.string().max(80).allow(null, ''),
          effective_from: Joi.date().allow(null),
          note: Joi.string().max(255).allow(null, ''),
        }),
      },
      target: (req) => {
        const body = req.body as { company_uuid?: string };
        return body.company_uuid
          ? { type: 'company', id: body.company_uuid, companyUuid: body.company_uuid }
          : null;
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const base = await requireVersion(req.params['uuid'] as string);
        const body = req.body as {
          company_uuid: string;
          price?: string | number;
          name?: string | null;
          effective_from?: Date | null;
          note?: string | null;
        };
        const quote = await createPlanVersion({
          planUuid: base.plan_uuid,
          copyFromVersionUuid: base.uuid,
          name: body.name ?? `${base.name ?? 'Plan'} (quote)`,
          effectiveFrom: body.effective_from ?? null,
          ...(body.price === undefined ? {} : { priceMicros: parseMicros(body.price) }),
          isPrivate: true,
          privateCompanyUuid: body.company_uuid,
          note: body.note ?? `Quote for ${body.company_uuid}, based on version ${String(base.version_no)}`,
          source: 'quote',
          createdBy: actor.uuid,
        });
        recordChanges(req, {
          quote_version: quote.uuid,
          for_company: body.company_uuid,
          based_on: base.uuid,
          price_micros: quote.price_micros,
        });
        sendItem(
          res,
          {
            ...(await planVersionDetail(quote)),
            note: 'A private draft, visible to one customer. Publish it like any other version before anybody is put on it.',
          },
          201,
        );
      },
    },
    {
      method: 'get',
      path: '/quotes',
      summary: 'List private plan versions and the customer each is for',
      permission: 'plan.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid(),
          limit: Joi.number().integer().min(1).max(200).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; limit: number };
        const params: unknown[] = [];
        let where = 'is_private = 1';
        if (q.company_uuid) {
          where += ' AND private_company_uuid = ?';
          params.push(q.company_uuid);
        }
        params.push(q.limit);
        const found = await queryRows<PlanVersionRow>(
          control(),
          `SELECT * FROM plan_version WHERE ${where} ORDER BY created_at DESC LIMIT ?`,
          params,
        );
        sendList(res, found.map(planVersionView));
      },
    },
  ],
};

// The PA-1 placeholder this lane replaces. Same path, same capability, real behaviour.
export const planLegacyModule: ModuleDef = {
  name: 'plan-legacy',
  basePath: '',
  routes: [
    {
      method: 'post',
      path: '/plan/upsert',
      summary: 'Create or amend a draft plan version',
      permission: 'plan.edit',
      validate: {
        body: Joi.object({
          plan_uuid: Joi.string().guid().required(),
          version_uuid: Joi.string().guid().allow(null),
          name: Joi.string().max(80).allow(null, ''),
          price: Joi.alternatives(Joi.string(), Joi.number()),
          currency: Joi.string().length(3).uppercase(),
          note: Joi.string().max(255).allow(null, ''),
          entitlements: Joi.array().items(entitlementSchema),
          rate_bindings: Joi.array().items(bindingSchema),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as Record<string, unknown>;

        if (typeof body['version_uuid'] === 'string' && body['version_uuid'].length > 0) {
          const version = await requirePlanDraft(body['version_uuid']);
          if (body['entitlements'] !== undefined) {
            await setEntitlements(version.uuid, body['entitlements'] as EntitlementInput[]);
          }
          if (body['rate_bindings'] !== undefined) {
            await setBindings(version.uuid, body['rate_bindings'] as BindingInput[]);
          }
          recordChanges(req, { amended_plan_version: version.uuid });
          sendItem(res, await planVersionDetail(await requireVersion(version.uuid)));
          return;
        }

        const created = await createPlanVersion({
          planUuid: String(body['plan_uuid']),
          name: (body['name'] as string | null) ?? null,
          ...(body['price'] === undefined ? {} : { priceMicros: parseMicros(body['price'] as string | number) }),
          ...(typeof body['currency'] !== 'string' ? {} : { currency: body['currency'] }),
          note: (body['note'] as string | null) ?? null,
          createdBy: actor.uuid,
          ...(body['entitlements'] === undefined
            ? {}
            : { entitlements: body['entitlements'] as EntitlementInput[] }),
          ...(body['rate_bindings'] === undefined ? {} : { bindings: body['rate_bindings'] as BindingInput[] }),
        });
        recordChanges(req, { created_plan_version: created.uuid, version_no: created.version_no });
        sendItem(res, await planVersionDetail(created), 201);
      },
    },
  ],
};

export type { BindingService };
