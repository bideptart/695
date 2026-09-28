// The vendor price book and DID cost (pack D3, D4).

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { parseMicros } from '../cost/money';
import { isoDate } from '../cost/request-helpers';
import {
  DID_TYPES,
  addDidCost,
  didCostCoverage,
  didCostInForce,
  didCostView,
  importPlaceholderDidCosts,
  listDidCosts,
  type DidType,
} from './did';
import {
  PRICE_UNITS,
  addPrice,
  endPrice,
  listPrices,
  priceInForce,
  priceView,
  type PriceUnit,
} from './service';

const dateOnly = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

export const priceBookModule: ModuleDef = {
  name: 'pricebook',
  basePath: '/pricebook',
  routes: [
    {
      method: 'get',
      path: '/entries',
      summary: 'List vendor prices',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          vendor: Joi.string().max(40),
          sku: Joi.string().max(80),
          on: dateOnly,
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { vendor?: string; sku?: string; on?: string; limit: number };
        const found = await listPrices({
          vendor: q.vendor ?? null,
          sku: q.sku ?? null,
          onDate: q.on ?? null,
          limit: q.limit,
        });
        sendList(res, found.map(priceView));
      },
    },
    {
      method: 'get',
      path: '/in-force',
      summary: 'The vendor price that applied on a given day',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          vendor: Joi.string().max(40).required(),
          sku: Joi.string().max(80).required(),
          on: dateOnly.required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { vendor: string; sku: string; on: string };
        const price = await priceInForce(q.vendor, q.sku, q.on);
        if (price === null) {
          sendItem(res, {
            vendor: q.vendor,
            sku: q.sku,
            on: q.on,
            priced: false,
            reason: 'NO_PRICE_IN_FORCE',
            note: 'No price in the book covers that day, so there is no figure. Nothing was guessed.',
          });
          return;
        }
        sendItem(res, { vendor: q.vendor, sku: q.sku, on: q.on, priced: true, price: priceView(price) });
      },
    },
    {
      method: 'post',
      path: '/entries',
      summary: 'Add a dated vendor price (a correction is a new row, never an edit)',
      permission: 'cost.edit',
      validate: {
        body: Joi.object({
          vendor: Joi.string().min(1).max(40).required(),
          sku: Joi.string().min(1).max(80).required(),
          unit: Joi.string().valid(...PRICE_UNITS).required(),
          price: Joi.alternatives(Joi.string(), Joi.number()).required(),
          currency: Joi.string().length(3).uppercase().default('USD'),
          effective_from: dateOnly.required(),
          note: Joi.string().max(255).allow(null, ''),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as {
          vendor: string;
          sku: string;
          unit: PriceUnit;
          price: string | number;
          currency: string;
          effective_from: string;
          note?: string | null;
        };
        const result = await addPrice({
          vendor: body.vendor,
          sku: body.sku,
          unit: body.unit,
          priceMicros: parseMicros(body.price),
          currency: body.currency,
          effectiveFrom: body.effective_from,
          note: body.note ?? null,
          createdBy: actor.uuid,
        });
        recordChanges(req, {
          added_price: result.price.uuid,
          vendor: body.vendor,
          sku: body.sku,
          price_micros: result.price.price_micros,
          effective_from: body.effective_from,
          supersedes: result.supersedes?.uuid ?? null,
          affects_history: result.affects_history,
        });
        sendItem(
          res,
          {
            price: priceView(result.price),
            supersedes: result.supersedes === null ? null : priceView(result.supersedes),
            affects_history: result.affects_history,
            note: result.note,
          },
          201,
        );
      },
    },
    {
      method: 'post',
      path: '/entries/:uuid/end',
      summary: 'Set the end date of a vendor price (allowed once)',
      permission: 'cost.edit',
      validate: {
        params: Joi.object({ uuid: Joi.string().guid().required() }),
        body: Joi.object({ effective_to: dateOnly.required() }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as { effective_to: string };
        const ended = await endPrice(req.params['uuid'] as string, body.effective_to);
        recordChanges(req, { ended_price: ended.uuid, effective_to: body.effective_to });
        sendItem(res, priceView(ended));
      },
    },
    {
      method: 'get',
      path: '/did',
      summary: 'List DID costs, with the placeholder flag on every row',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          country: Joi.string().max(10),
          did_type: Joi.string().valid(...DID_TYPES),
          on: dateOnly,
          placeholders_only: Joi.boolean().default(false),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as {
          country?: string;
          did_type?: DidType;
          on?: string;
          placeholders_only: boolean;
          limit: number;
        };
        const found = await listDidCosts({
          country: q.country ?? null,
          didType: q.did_type ?? null,
          onDate: q.on ?? null,
          placeholdersOnly: q.placeholders_only,
          limit: q.limit,
        });
        sendList(res, found.map(didCostView));
      },
    },
    {
      method: 'get',
      path: '/did/in-force',
      summary: 'The DID cost that applied for a country and type on a day',
      permission: 'cost.view',
      validate: {
        query: Joi.object({
          country: Joi.string().max(10).required(),
          did_type: Joi.string().valid(...DID_TYPES).required(),
          on: dateOnly.required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { country: string; did_type: DidType; on: string };
        const found = await didCostInForce(q.country, q.did_type, q.on);
        if (found === null) {
          sendItem(res, {
            country: q.country.toUpperCase(),
            did_type: q.did_type,
            on: q.on,
            priced: false,
            reason: 'NO_DID_COST_IN_FORCE',
            note: 'No dated cost covers that country, type and day. Nothing was guessed.',
          });
          return;
        }
        sendItem(res, { priced: true, cost: didCostView(found) });
      },
    },
    {
      method: 'get',
      path: '/did/coverage',
      summary: 'How much of the DID cost table is real and how much is placeholder',
      permission: 'cost.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendItem(res, await didCostCoverage());
      },
    },
    {
      method: 'post',
      path: '/did',
      summary: 'Add a dated DID cost for one country and type',
      permission: 'cost.edit',
      validate: {
        body: Joi.object({
          country_iso2: Joi.string().min(2).max(10).required(),
          country_name: Joi.string().max(60).allow(null, ''),
          dial_code: Joi.string().max(8).allow(null, ''),
          did_type: Joi.string().valid(...DID_TYPES).required(),
          monthly_cost: Joi.alternatives(Joi.string(), Joi.number()).required(),
          setup_cost: Joi.alternatives(Joi.string(), Joi.number()).default(0),
          currency: Joi.string().length(3).uppercase().default('USD'),
          effective_from: dateOnly.required(),
          is_placeholder: Joi.boolean().default(false),
          note: Joi.string().max(255).allow(null, ''),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as Record<string, unknown>;
        const created = await addDidCost({
          countryIso2: String(body['country_iso2']),
          countryName: (body['country_name'] as string | null) ?? null,
          dialCode: (body['dial_code'] as string | null) ?? null,
          didType: body['did_type'] as DidType,
          monthlyCostMicros: parseMicros(body['monthly_cost'] as string | number),
          setupCostMicros: parseMicros(body['setup_cost'] as string | number),
          currency: String(body['currency']),
          effectiveFrom: String(body['effective_from']),
          isPlaceholder: body['is_placeholder'] === true,
          note: (body['note'] as string | null) ?? null,
          createdBy: actor.uuid,
        });
        recordChanges(req, { added_did_cost: created.uuid, country: created.country_iso2, did_type: created.did_type });
        sendItem(res, didCostView(created), 201);
      },
    },
    {
      method: 'post',
      path: '/did/import',
      summary: 'Copy the existing placeholder DID costs into dated rows (dry run unless apply is sent)',
      permission: 'cost.edit',
      validate: {
        body: Joi.object({
          apply: Joi.boolean().default(false),
          effective_from: dateOnly.default(() => isoDate(new Date())),
          currency: Joi.string().length(3).uppercase().default('USD'),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const body = req.body as { apply: boolean; effective_from: string; currency: string };
        const report = await importPlaceholderDidCosts({
          apply: body.apply,
          effectiveFrom: body.effective_from,
          currency: body.currency,
          actorUuid: actor.uuid,
        });
        if (body.apply) recordChanges(req, { did_cost_rows_written: report.rows_written, placeholder: true });
        sendItem(res, report, body.apply && report.rows_written > 0 ? 201 : 200);
      },
    },
  ],
};

/** Exported for the tests: a price book with nothing in it must say so, not return zero. */
export function noPriceError(vendor: string, sku: string, on: string): ApiError {
  return ApiError.notFound(
    'NO_PRICE_IN_FORCE',
    `No price for ${vendor}/${sku} covers ${on}. A cost cannot be worked out without one, and one will not be invented.`,
  );
}
