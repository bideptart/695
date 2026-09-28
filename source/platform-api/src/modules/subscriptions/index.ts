// Subscriptions and the migration tool (pack B2, W3.2).

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { legacyDriftReport } from './legacy-sync';
import { applyMigration, migrationBatch, previewMigration } from './migrate';
import {
  findSubscription,
  listSubscriptions,
  setSubscription,
  snapshotSubscriptions,
  subscriptionChanges,
  subscriptionView,
  type SubscriptionStatus,
} from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const selectionSchema = {
  to_plan_version_uuid: Joi.string().guid().required(),
  company_uuids: Joi.array().items(Joi.string().guid()).max(500),
  from_plan_version_uuid: Joi.string().guid().allow(null),
  limit: Joi.number().integer().min(1).max(500).default(500),
};

/**
 * The selection a migration request names, in one shape, used by the route's
 * target, its approval payload and its handler so all three agree exactly.
 */
function selectionOf(req: Request): {
  toPlanVersionUuid: string;
  companyUuids: string[] | null;
  fromPlanVersionUuid: string | null;
  limit: number;
} {
  const body = req.body as {
    to_plan_version_uuid: string;
    company_uuids?: string[];
    from_plan_version_uuid?: string | null;
    limit?: number;
  };
  return {
    toPlanVersionUuid: body.to_plan_version_uuid,
    companyUuids: body.company_uuids ?? null,
    fromPlanVersionUuid: body.from_plan_version_uuid ?? null,
    limit: body.limit ?? 500,
  };
}

/** The approval is keyed on the selection, not on the reason or the date. */
function migrationApprovalPayload(req: Request): Record<string, unknown> {
  const s = selectionOf(req);
  return {
    to_plan_version_uuid: s.toPlanVersionUuid,
    company_uuids: [...(s.companyUuids ?? [])].sort(),
    from_plan_version_uuid: s.fromPlanVersionUuid,
  };
}

export const subscriptionsModule: ModuleDef = {
  name: 'subscriptions',
  basePath: '/subscriptions',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'List subscriptions',
      permission: 'plan.view',
      validate: {
        query: Joi.object({
          plan_version_uuid: Joi.string().guid(),
          status: Joi.string().valid('trialing', 'active', 'suspended', 'cancelled'),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          plan_version_uuid?: string;
          status?: SubscriptionStatus;
          limit: number;
        };
        const found = await listSubscriptions({
          planVersionUuid: q.plan_version_uuid ?? null,
          status: q.status ?? null,
          limit: q.limit,
        });
        const out = [];
        for (const row of found) out.push(await subscriptionView(row));
        sendList(res, out);
      },
    },
    {
      method: 'get',
      path: '/company/:uuid',
      summary: 'The subscription of one customer',
      permission: 'plan.view',
      validate: { params: uuidParam },
      target: (req) => ({
        type: 'company',
        id: String(req.params['uuid']),
        companyUuid: String(req.params['uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const found = await findSubscription(req.params['uuid'] as string);
        if (found === null) {
          throw ApiError.notFound(
            'NO_SUBSCRIPTION',
            'This customer has no subscription row. Until the snapshot importer runs, companies.plan_uuid is still the whole of their subscription.',
          );
        }
        sendItem(res, await subscriptionView(found));
      },
    },
    {
      method: 'post',
      path: '/company/:uuid',
      summary: 'Put a customer on a plan version',
      permission: 'plan.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          plan_version_uuid: Joi.string().guid().required(),
          seats: Joi.number().integer().min(1),
          status: Joi.string().valid('trialing', 'active', 'suspended', 'cancelled'),
          started_at: Joi.date().allow(null),
          reason: Joi.string().max(255).allow(null, ''),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: String(req.params['uuid']),
        companyUuid: String(req.params['uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          plan_version_uuid: string;
          seats?: number;
          status?: SubscriptionStatus;
          started_at?: Date | null;
          reason?: string | null;
        };
        const result = await setSubscription({
          companyUuid: req.params['uuid'] as string,
          planVersionUuid: body.plan_version_uuid,
          ...(body.seats === undefined ? {} : { seats: body.seats }),
          ...(body.status === undefined ? {} : { status: body.status }),
          startedAt: body.started_at ?? null,
          changedBy: actor.uuid,
          reason: body.reason ?? null,
        });
        recordChanges(req, {
          company: req.params['uuid'],
          plan_version: { from: result.from_plan_version_uuid, to: result.to_plan_version_uuid },
          price_micros: { from: result.from_price_micros, to: result.to_price_micros },
          legacy_sync_applied: result.legacy_sync.applied,
        });
        sendItem(res, {
          subscription: await subscriptionView(result.subscription),
          change_uuid: result.change_uuid,
          price_change_micros: result.price_change_micros,
          legacy_sync: result.legacy_sync,
        });
      },
    },
    {
      method: 'post',
      path: '/snapshot',
      summary: 'Create a subscription per live company from companies.plan_uuid (dry run unless apply is sent)',
      permission: 'plan.edit',
      validate: {
        body: Joi.object({
          apply: Joi.boolean().default(false),
          limit: Joi.number().integer().min(1).max(1000).default(500),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { apply: boolean; limit: number };
        const report = await snapshotSubscriptions({
          apply: body.apply,
          actorUuid: actor.uuid,
          limit: body.limit,
        });
        if (body.apply) recordChanges(req, { subscriptions_created: report.created });
        sendItem(res, report, body.apply && report.created > 0 ? 201 : 200);
      },
    },
    {
      method: 'get',
      path: '/changes',
      summary: 'The change log: who moved whom, when, and who approved it',
      permission: 'plan.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid(),
          batch_uuid: Joi.string().guid(),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; batch_uuid?: string; limit: number };
        const found = await subscriptionChanges({
          companyUuid: q.company_uuid ?? null,
          batchUuid: q.batch_uuid ?? null,
          limit: q.limit,
        });
        sendList(res, found);
      },
    },
    {
      method: 'get',
      path: '/legacy-drift',
      summary: 'Where subscriptions and companies.plan_uuid disagree',
      permission: 'plan.view',
      validate: { query: Joi.object({ limit: Joi.number().integer().min(1).max(1000).default(500) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { limit } = req.query as unknown as { limit: number };
        sendItem(res, await legacyDriftReport(limit));
      },
    },
    {
      method: 'post',
      path: '/migrate/preview',
      summary: 'Who a migration would move, and what it would do to their bill',
      permission: 'plan.migrate',
      // A preview moves nobody and changes no price, so it never needs a second
      // administrator. It says so here, because plan.migrate is a conditional
      // two-person key and an unresolved target fails closed.
      target: (req: Request) => ({
        type: 'plan_version',
        id: (req.body as { to_plan_version_uuid?: string }).to_plan_version_uuid ?? null,
        raisesPrice: false,
      }),
      validate: { body: Joi.object(selectionSchema) },
      handler: async (req: Request, res: Response): Promise<void> => {
        sendItem(res, await previewMigration(selectionOf(req)));
      },
    },
    {
      method: 'post',
      path: '/migrate',
      summary: 'Move chosen customers to a plan version (two-person when it raises a price)',
      permission: 'plan.migrate',
      // The gate, not this handler, asks for the second person. plan.migrate is
      // `twoPerson: 'conditional'` in the catalogue and resolves against this
      // target, so the 202, the approval row and the audit outcome are the same
      // ones every other two-person key produces.
      target: async (req: Request) => {
        const preview = await previewMigration(selectionOf(req));
        return {
          type: 'plan_version',
          id: preview.to_plan_version_uuid,
          raisesPrice: preview.requires_two_person,
        };
      },
      approvalPayload: migrationApprovalPayload,
      validate: {
        body: Joi.object({
          ...selectionSchema,
          reason: Joi.string().min(1).max(255).required(),
          effective_at: Joi.date().allow(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const body = req.body as { reason: string; effective_at?: Date | null };
        const selection = selectionOf(req);
        const preview = await previewMigration(selection);

        const result = await applyMigration({
          ...selection,
          changedBy: actor.uuid,
          approvedBy: ctx.approvalApprovedBy,
          approvalUuid: ctx.approvalUuid,
          reason: body.reason,
          effectiveAt: body.effective_at ?? null,
        });
        recordChanges(req, {
          migration_batch: result.batch_uuid,
          moved: result.moved,
          to_plan_version: selection.toPlanVersionUuid,
          approved_by: ctx.approvalApprovedBy,
          raised_price_for: preview.raises_price_for,
        });
        sendItem(res, result, 201);
      },
    },
    {
      method: 'get',
      path: '/migrate/:uuid',
      summary: 'The change log rows one migration run wrote',
      permission: 'plan.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        sendList(res, await migrationBatch(req.params['uuid'] as string));
      },
    },
  ],
};
