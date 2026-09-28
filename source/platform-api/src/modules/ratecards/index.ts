// Rate cards, their versions, and the bulk import (pack B6, B7, D1, D-3).

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { formatMicros, parseMicros, billedSeconds, callCostMicros } from '../cost/money';
import { approverUuid, dateParam } from '../cost/request-helpers';
import {
  bindProviderToCard,
  bindingReport,
  createBuyCard,
} from './buy';
import {
  confirmImport,
  diffFor,
  discardImport,
  findBatch,
  stageImport,
} from './import';
import { snapshotCardToVersionOne } from './snapshot';
import {
  createDraft,
  deleteRate,
  discardDraft,
  findCard,
  findVersion,
  listCards,
  listRates,
  listVersions,
  publishVersion,
  rateInForce,
  requireDraft,
  retireVersion,
  upsertRate,
  versionSummaries,
  type RateCardVersionRow,
  type VersionRateRow,
} from './service';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

const roundingSchema = Joi.object({
  first_block_sec: Joi.number().integer().min(1).max(3600),
  next_block_sec: Joi.number().integer().min(1).max(3600),
  round: Joi.string().valid('up', 'nearest'),
});

function versionView(version: RateCardVersionRow): Record<string, unknown> {
  return {
    uuid: version.uuid,
    card_uuid: version.card_uuid,
    card_type: version.card_type,
    service: version.service,
    provider_uuid: version.provider_uuid,
    version_no: version.version_no,
    status: version.status,
    effective_from: version.effective_from,
    rounding: {
      first_block_sec: version.first_block_sec,
      next_block_sec: version.next_block_sec,
      round: version.rounding,
    },
    currency: version.currency,
    rate_count: version.rate_count,
    checksum: version.checksum,
    note: version.note,
    source: version.source,
    created_by: version.created_by,
    created_at: version.created_at,
    published_by: version.published_by,
    approved_by: version.approved_by,
    published_at: version.published_at,
    retired_at: version.retired_at,
    immutable: version.status !== 'draft',
  };
}

function rateView(rate: VersionRateRow): Record<string, unknown> {
  return {
    dialprefix: rate.dialprefix,
    destination: rate.destination,
    country_prefix: rate.country_prefix,
    alpha2code: rate.alpha2code,
    dest_type: rate.dest_type,
    rate_micros: rate.rate_micros,
    rate: formatMicros(rate.rate_micros, 4),
    first_block_sec: rate.first_block_sec,
    next_block_sec: rate.next_block_sec,
  };
}

async function requireVersion(uuid: string): Promise<RateCardVersionRow> {
  const version = await findVersion(uuid);
  if (version === null) throw ApiError.notFound('VERSION_NOT_FOUND', 'No such rate card version.');
  return version;
}

export const rateCardsModule: ModuleDef = {
  name: 'ratecards',
  basePath: '/rates',
  routes: [
    {
      method: 'get',
      path: '/cards',
      summary: 'List rate cards with their version history',
      permission: 'rate.view',
      validate: {
        query: Joi.object({
          type: Joi.string().valid('Buy', 'Sell'),
          limit: Joi.number().integer().min(1).max(200).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { type, limit } = req.query as unknown as { type?: 'Buy' | 'Sell'; limit: number };
        const cards = await listCards(type === undefined ? { limit } : { type, limit });
        const summaries = await versionSummaries(cards.map((c) => c.uuid));
        sendList(
          res,
          cards.map((c) => ({
            uuid: c.uuid,
            name: c.name,
            service: c.service,
            type: c.type,
            in_place_rate_count: c.total_rates,
            versions: summaries.get(c.uuid)?.versions ?? 0,
            published_versions: summaries.get(c.uuid)?.published ?? 0,
            latest_version_no: summaries.get(c.uuid)?.latest_version_no ?? null,
            version_in_force_uuid: summaries.get(c.uuid)?.in_force_uuid ?? null,
          })),
        );
      },
    },
    {
      method: 'get',
      path: '/cards/:uuid/versions',
      summary: 'List the versions of one rate card',
      permission: 'rate.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const cardUuid = req.params['uuid'] as string;
        const card = await findCard(cardUuid);
        if (card === null) throw ApiError.notFound('RATE_CARD_NOT_FOUND', 'No such rate card.');
        sendList(res, (await listVersions(cardUuid)).map(versionView));
      },
    },
    {
      method: 'post',
      path: '/cards/:uuid/versions',
      summary: 'Start a draft version of a rate card',
      permission: 'rate.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          copy_from_version_uuid: Joi.string().guid().allow(null),
          effective_from: Joi.date().allow(null),
          rounding: roundingSchema,
          currency: Joi.string().length(3).uppercase(),
          note: Joi.string().max(255).allow(null, ''),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          copy_from_version_uuid?: string | null;
          effective_from?: Date | null;
          rounding?: { first_block_sec?: number; next_block_sec?: number; round?: 'up' | 'nearest' };
          currency?: string;
          note?: string | null;
        };
        const version = await createDraft({
          cardUuid: req.params['uuid'] as string,
          copyFromVersionUuid: body.copy_from_version_uuid ?? null,
          effectiveFrom: body.effective_from ?? null,
          rounding: body.rounding ?? {},
          currency: body.currency ?? 'USD',
          note: body.note ?? null,
          createdBy: actor.uuid,
        });
        recordChanges(req, { created_version: version.uuid, version_no: version.version_no });
        sendItem(res, versionView(version), 201);
      },
    },
    {
      method: 'post',
      path: '/cards/:uuid/snapshot',
      summary: 'Copy a card’s current in-place rates into version 1 (dry run unless apply is sent)',
      permission: 'rate.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          apply: Joi.boolean().default(false),
          publish: Joi.boolean().default(true),
          effective_from: Joi.date().allow(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { apply: boolean; publish: boolean; effective_from?: Date | null };
        const report = await snapshotCardToVersionOne({
          cardUuid: req.params['uuid'] as string,
          apply: body.apply,
          publish: body.publish,
          effectiveFrom: body.effective_from ?? null,
          actorUuid: actor.uuid,
        });
        if (body.apply) {
          recordChanges(req, {
            snapshot: report.version_uuid,
            rates_written: report.rates_written,
            already_done: report.already_snapshotted,
          });
        }
        sendItem(res, report, body.apply && !report.already_snapshotted ? 201 : 200);
      },
    },
    {
      method: 'get',
      path: '/versions/:uuid',
      summary: 'Read one rate card version',
      permission: 'rate.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        sendItem(res, versionView(await requireVersion(req.params['uuid'] as string)));
      },
    },
    {
      method: 'get',
      path: '/versions/:uuid/rates',
      summary: 'List the rates inside a version',
      permission: 'rate.view',
      validate: {
        params: uuidParam,
        query: Joi.object({
          after_prefix: Joi.string().max(32).allow(''),
          prefix: Joi.string().max(32).allow(''),
          limit: Joi.number().integer().min(1).max(1000).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requireVersion(req.params['uuid'] as string);
        const q = req.query as unknown as { after_prefix?: string; prefix?: string; limit: number };
        const found = await listRates(version.uuid, {
          afterPrefix: q.after_prefix ?? null,
          prefix: q.prefix ?? null,
          limit: q.limit,
        });
        const last = found.length === q.limit ? (found[found.length - 1]?.dialprefix ?? null) : null;
        sendList(res, found.map(rateView), last);
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/rates',
      summary: 'Add or amend one rate in a draft version',
      permission: 'rate.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({
          dialprefix: Joi.string().pattern(/^\d{1,32}$/).required(),
          rate: Joi.alternatives(Joi.string(), Joi.number()).required(),
          destination: Joi.string().max(100).allow(null, ''),
          country_prefix: Joi.string().max(16).allow(null, ''),
          alpha2code: Joi.string().max(10).allow(null, ''),
          dest_type: Joi.string().max(16).allow(null, ''),
          first_block_sec: Joi.number().integer().min(1).max(3600).allow(null),
          next_block_sec: Joi.number().integer().min(1).max(3600).allow(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requireDraft(req.params['uuid'] as string);
        const body = req.body as Record<string, unknown>;
        const micros = parseMicros(body['rate'] as string | number);
        const outcome = await upsertRate(version.uuid, {
          dialprefix: String(body['dialprefix']),
          destination: (body['destination'] as string | null) ?? null,
          country_prefix: (body['country_prefix'] as string | null) ?? null,
          alpha2code: (body['alpha2code'] as string | null) ?? null,
          dest_type: (body['dest_type'] as string | null) ?? null,
          rate_micros: micros,
          first_block_sec: (body['first_block_sec'] as number | null) ?? null,
          next_block_sec: (body['next_block_sec'] as number | null) ?? null,
        });
        recordChanges(req, {
          version_uuid: version.uuid,
          dialprefix: String(body['dialprefix']),
          rate_micros: micros,
          outcome,
        });
        sendItem(
          res,
          { version_uuid: version.uuid, dialprefix: String(body['dialprefix']), rate_micros: micros, outcome },
          outcome === 'inserted' ? 201 : 200,
        );
      },
    },
    {
      method: 'delete',
      path: '/versions/:uuid/rates/:dialprefix',
      summary: 'Remove one rate from a draft version',
      permission: 'rate.edit',
      validate: {
        params: Joi.object({
          uuid: Joi.string().guid().required(),
          dialprefix: Joi.string().pattern(/^\d{1,32}$/).required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requireDraft(req.params['uuid'] as string);
        const prefix = req.params['dialprefix'] as string;
        const removed = await deleteRate(version.uuid, prefix);
        if (!removed) throw ApiError.notFound('RATE_NOT_FOUND', 'That dial prefix is not in this version.');
        recordChanges(req, { version_uuid: version.uuid, removed_dialprefix: prefix });
        sendItem(res, { version_uuid: version.uuid, dialprefix: prefix, removed: true });
      },
    },
    {
      method: 'delete',
      path: '/versions/:uuid',
      summary: 'Discard a draft version',
      permission: 'rate.edit',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const version = await requireDraft(req.params['uuid'] as string);
        await discardDraft(version.uuid);
        recordChanges(req, { discarded_version: version.uuid, version_no: version.version_no });
        sendItem(res, { uuid: version.uuid, discarded: true });
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/publish',
      summary: 'Publish a rate card version, making it immutable',
      permission: 'rate.publish',
      validate: {
        params: uuidParam,
        body: Joi.object({
          effective_from: Joi.date().allow(null),
          approval_reason: Joi.string().max(500).allow(null, ''),
        }),
      },
      approvalPayload: (req) => ({ version_uuid: req.params['uuid'] }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { effective_from?: Date | null };
        const published = await publishVersion({
          versionUuid: req.params['uuid'] as string,
          effectiveFrom: body.effective_from ?? null,
          publishedBy: actor.uuid,
          approvedBy: await approverUuid(req),
        });
        recordChanges(req, {
          published_version: published.uuid,
          version_no: published.version_no,
          rate_count: published.rate_count,
          checksum: published.checksum,
          effective_from: published.effective_from,
        });
        sendItem(res, versionView(published));
      },
    },
    {
      method: 'post',
      path: '/versions/:uuid/retire',
      summary: 'Retire a published rate card version',
      permission: 'rate.publish',
      validate: { params: uuidParam, body: Joi.object({ approval_reason: Joi.string().max(500).allow(null, '') }) },
      approvalPayload: (req) => ({ retire_version_uuid: req.params['uuid'] }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const retired = await retireVersion(req.params['uuid'] as string);
        recordChanges(req, { retired_version: retired.uuid, version_no: retired.version_no });
        sendItem(res, versionView(retired));
      },
    },
    {
      method: 'get',
      path: '/in-force',
      summary: 'The rate in force on a card at a moment, by longest prefix match',
      permission: 'rate.view',
      validate: {
        query: Joi.object({
          card_uuid: Joi.string().guid().required(),
          number: Joi.string().pattern(/^[\d+\- ]{1,32}$/).required(),
          at: Joi.string().isoDate(),
          billsec: Joi.number().integer().min(0).max(86400),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { card_uuid: string; number: string; at?: string; billsec?: number };
        const at = dateParam(q.at);
        const lookup = await rateInForce(q.card_uuid, q.number, at);
        if (lookup === null) {
          sendItem(res, {
            card_uuid: q.card_uuid,
            number: q.number,
            at: at.toISOString(),
            rated: false,
            reason: 'NO_VERSION_IN_FORCE',
            note: 'This card has no published version in force at that moment, so there is no rate to give. Nothing was guessed.',
          });
          return;
        }
        if (lookup.rate === null) {
          sendItem(res, {
            card_uuid: q.card_uuid,
            number: q.number,
            at: at.toISOString(),
            version: versionView(lookup.version),
            rated: false,
            reason: 'UNRATED',
            note: 'No dial prefix in that version matches this number. UNRATED is the honest answer; a guessed rate is not.',
          });
          return;
        }
        const billsec = q.billsec;
        const billed = billsec === undefined ? null : billedSeconds(billsec, lookup.rounding);
        sendItem(res, {
          card_uuid: q.card_uuid,
          number: q.number,
          at: at.toISOString(),
          rated: true,
          version: versionView(lookup.version),
          matched_prefix: lookup.matched_prefix,
          rate: rateView(lookup.rate),
          rounding: lookup.rounding,
          billsec: billsec ?? null,
          billed_seconds: billed,
          cost_micros: billed === null ? null : callCostMicros(lookup.rate.rate_micros, billed),
          cost: billed === null ? null : formatMicros(callCostMicros(lookup.rate.rate_micros, billed), 6),
        });
      },
    },
    {
      method: 'post',
      path: '/imports',
      summary: 'Upload a rate file (text/csv body). It is staged and diffed, never applied',
      permission: 'rate.edit',
      validate: {
        query: Joi.object({
          card_uuid: Joi.string().guid().required(),
          filename: Joi.string().max(190).allow(''),
          currency: Joi.string().length(3).uppercase().default('USD'),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const q = req.query as unknown as { card_uuid: string; filename?: string; currency: string };
        const staged = await stageImport({
          cardUuid: q.card_uuid,
          stream: req,
          filename: q.filename ?? null,
          currency: q.currency,
          uploadedBy: actor.uuid,
        });
        const batch = await findBatch(staged.batch_uuid);
        if (batch === null) throw new Error('the import batch vanished immediately after staging');
        recordChanges(req, { staged_batch: staged.batch_uuid, rows: staged.total_rows, applied: false });
        sendItem(res, { ...staged, diff: await diffFor(batch) }, 201);
      },
    },
    {
      method: 'get',
      path: '/imports/:uuid',
      summary: 'The dry-run diff for a staged rate import',
      permission: 'rate.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const batch = await findBatch(req.params['uuid'] as string);
        if (batch === null) throw ApiError.notFound('IMPORT_NOT_FOUND', 'No such rate import.');
        sendItem(res, await diffFor(batch));
      },
    },
    {
      method: 'post',
      path: '/imports/:uuid/confirm',
      summary: 'Turn a staged import into a draft version',
      permission: 'rate.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({ effective_from: Joi.date().allow(null), note: Joi.string().max(255).allow(null, '') }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { effective_from?: Date | null; note?: string | null };
        const result = await confirmImport({
          batchUuid: req.params['uuid'] as string,
          actorUuid: actor.uuid,
          effectiveFrom: body.effective_from ?? null,
          note: body.note ?? null,
        });
        recordChanges(req, {
          confirmed_batch: result.batch.uuid,
          created_version: result.version.uuid,
          rates_written: result.rates_written,
        });
        sendItem(
          res,
          {
            batch_uuid: result.batch.uuid,
            version: versionView(result.version),
            rates_written: result.rates_written,
            note: 'This is a draft. Publishing it is a separate, two-person act.',
          },
          201,
        );
      },
    },
    {
      method: 'post',
      path: '/imports/:uuid/discard',
      summary: 'Throw away a staged rate import',
      permission: 'rate.edit',
      validate: { params: uuidParam, body: Joi.object({}) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const batch = await discardImport(req.params['uuid'] as string, actor.uuid);
        recordChanges(req, { discarded_batch: batch.uuid });
        sendItem(res, { uuid: batch.uuid, status: batch.status });
      },
    },
    {
      method: 'get',
      path: '/carrier-bindings',
      summary: 'Every carrier, the rate card it names, and whether that card exists (defect D-3)',
      permission: 'carrier.view',
      validate: { query: Joi.object({ include_inactive: Joi.boolean().default(false) }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { include_inactive } = req.query as unknown as { include_inactive: boolean };
        sendItem(res, await bindingReport(include_inactive));
      },
    },
    {
      method: 'post',
      path: '/carrier-bindings/:uuid',
      summary: 'Bind a carrier to a Buy rate card',
      permission: 'carrier.edit',
      validate: {
        params: uuidParam,
        body: Joi.object({ card_uuid: Joi.string().guid().required() }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { card_uuid: string };
        const result = await bindProviderToCard(req.params['uuid'] as string, body.card_uuid);
        recordChanges(req, { provider: result.provider_uuid, ratecard_uuid: { from: result.from, to: result.to } });
        sendItem(res, result);
      },
    },
    {
      method: 'post',
      path: '/buy-cards',
      summary: 'Create an empty Buy rate card, optionally bound to a carrier',
      permission: 'carrier.edit',
      validate: {
        body: Joi.object({
          name: Joi.string().min(1).max(40).required(),
          service: Joi.string().valid('CALL', 'SMS', 'MMS', 'FAX', 'DID').default('CALL'),
          provider_uuid: Joi.string().guid().allow(null),
          bind_provider: Joi.boolean().default(false),
          currency: Joi.string().length(3).uppercase().default('USD'),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          name: string;
          service: string;
          provider_uuid?: string | null;
          bind_provider: boolean;
          currency: string;
        };
        const created = await createBuyCard({
          name: body.name,
          service: body.service,
          providerUuid: body.provider_uuid ?? null,
          bindProvider: body.bind_provider,
          currency: body.currency,
          actorUuid: actor.uuid,
        });
        recordChanges(req, {
          created_buy_card: created.card_uuid,
          bound_provider: created.bound_provider_uuid,
        });
        sendItem(res, { ...created, version: versionView(created.version) }, 201);
      },
    },
  ],
};

// The PA-1 placeholder this lane replaces. Same path, same capability, real behaviour.
export const rateLegacyModule: ModuleDef = {
  name: 'rate-legacy',
  basePath: '',
  routes: [
    {
      method: 'post',
      path: '/rate/insert',
      summary: 'Add a rate to a draft rate card version',
      permission: 'rate.edit',
      validate: {
        body: Joi.object({
          version_uuid: Joi.string().guid().required(),
          dialprefix: Joi.string().pattern(/^\d{1,32}$/).required(),
          rate: Joi.alternatives(Joi.string(), Joi.number()).required(),
          destination: Joi.string().max(100).allow(null, ''),
          dest_type: Joi.string().max(16).allow(null, ''),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const version = await requireDraft(String(body['version_uuid']));
        const micros = parseMicros(body['rate'] as string | number);
        const outcome = await upsertRate(version.uuid, {
          dialprefix: String(body['dialprefix']),
          destination: (body['destination'] as string | null) ?? null,
          dest_type: (body['dest_type'] as string | null) ?? null,
          rate_micros: micros,
        });
        recordChanges(req, { version_uuid: version.uuid, dialprefix: String(body['dialprefix']), outcome });
        sendItem(
          res,
          { version_uuid: version.uuid, dialprefix: String(body['dialprefix']), rate_micros: micros, outcome },
          outcome === 'inserted' ? 201 : 200,
        );
      },
    },
  ],
};
