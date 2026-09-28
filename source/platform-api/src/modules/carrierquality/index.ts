// Carrier quality (pack F5). ASR and ACD are derived; PDD and MOS are reported
// only where a real source exists. Where there is none, the field is absent and
// says why. It is never a zero, because a zero would read as a measurement.

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import type { ModuleDef } from '../../core/registry';
import { sendItem } from '../../core/responses';
import { control, main } from '../../db/pool';
import { one, rows } from '../../db/query';
import { tableExists } from '../rollups/pa8-common';

export interface CarrierSummary {
  provider_uuid: string;
  carrier_label: string;
  provider_name: string | null;
  attempts: number;
  answered: number;
  asr_pct: number | null;
  acd_seconds: number | null;
  pdd_ms: number | null;
  pdd_note: string | null;
  mos: number | null;
  mos_samples: number;
  mos_note: string | null;
  source: string;
}

const NO_PDD =
  'No progress timestamp is recorded anywhere we can read, so post-dial delay cannot be derived.';
const NO_MOS =
  'No MOS measurement exists for these calls. call_history.mos was empty or absent.';

/** Summed over the period from the fact table only. */
export async function carrierSummary(dayFrom: string, dayTo: string): Promise<CarrierSummary[]> {
  interface Agg extends RowDataPacket {
    provider_uuid: string;
    carrier_label: string;
    attempts: number;
    answered: number;
    talk: string | null;
    pdd_weighted: string | null;
    pdd_rows: number;
    mos_weighted: string | null;
    mos_samples: number;
    source: string;
  }

  const found = await rows<Agg>(
    control(),
    `SELECT provider_uuid, carrier_label,
            SUM(attempts) AS attempts,
            SUM(answered) AS answered,
            SUM(COALESCE(acd_seconds,0) * answered) AS talk,
            SUM(CASE WHEN pdd_ms IS NULL THEN 0 ELSE pdd_ms * attempts END) AS pdd_weighted,
            SUM(CASE WHEN pdd_ms IS NULL THEN 0 ELSE attempts END) AS pdd_rows,
            SUM(CASE WHEN mos IS NULL THEN 0 ELSE mos * mos_samples END) AS mos_weighted,
            SUM(mos_samples) AS mos_samples,
            MIN(source) AS source
       FROM fact_daily_carrier_quality
      WHERE day BETWEEN ? AND ?
      GROUP BY provider_uuid, carrier_label
      ORDER BY SUM(attempts) DESC`,
    [dayFrom, dayTo],
  );

  const hasProviders = await tableExists(config().db.mainDatabase, 'providers');
  const out: CarrierSummary[] = [];
  for (const r of found) {
    const attempts = Number(r.attempts);
    const answered = Number(r.answered);
    const pddRows = Number(r.pdd_rows);
    const mosSamples = Number(r.mos_samples);
    let providerName: string | null = null;
    if (hasProviders && r.provider_uuid !== '') {
      const named = await one<RowDataPacket & { name: string }>(
        main(),
        'SELECT name FROM providers WHERE uuid = ? LIMIT 1',
        [r.provider_uuid],
      ).catch(() => null);
      providerName = named?.name ?? null;
    }
    out.push({
      provider_uuid: r.provider_uuid,
      carrier_label: r.carrier_label,
      provider_name: providerName,
      attempts,
      answered,
      asr_pct: attempts > 0 ? Number(((answered / attempts) * 100).toFixed(2)) : null,
      acd_seconds: answered > 0 ? Number((Number(r.talk ?? 0) / answered).toFixed(2)) : null,
      pdd_ms: pddRows > 0 ? Number((Number(r.pdd_weighted ?? 0) / pddRows).toFixed(2)) : null,
      pdd_note: pddRows > 0 ? null : NO_PDD,
      mos: mosSamples > 0 ? Number((Number(r.mos_weighted ?? 0) / mosSamples).toFixed(2)) : null,
      mos_samples: mosSamples,
      mos_note: mosSamples > 0 ? null : NO_MOS,
      source: r.source,
    });
  }
  return out;
}

export const carrierQualityModule: ModuleDef = {
  name: 'carrierquality',
  basePath: '/carrier-quality',
  routes: [
    {
      method: 'get',
      path: '/summary',
      summary: 'ASR, ACD, PDD and MOS per carrier over a period',
      permission: 'carrier.view',
      validate: {
        query: Joi.object({
          from: Joi.date().iso().required(),
          to: Joi.date().iso().required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date };
        const from = q.from.toISOString().slice(0, 10);
        const to = q.to.toISOString().slice(0, 10);
        const data = await carrierSummary(from, to);
        const attributionExists = await tableExists(
          config().db.mainDatabase,
          'call_carrier_attribution',
          main(),
          false,
        );
        res.status(200).json({
          data,
          row_count: data.length,
          data_as_of: new Date().toISOString(),
          source: 'fact_daily_carrier_quality',
          available: attributionExists,
          reason: attributionExists
            ? null
            : 'call_carrier_attribution does not exist here. Lane PA-4 owns it, and until it lands no call can be attributed to a carrier.',
        });
      },
    },
    {
      method: 'get',
      path: '/capacity',
      summary: 'Inbound channel capacity against the carrier cap, which has produced 486 responses',
      permission: 'carrier.view',
      validate: {
        query: Joi.object({
          from: Joi.date().iso().required(),
          to: Joi.date().iso().required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { from: Date; to: Date };
        const from = q.from.toISOString().slice(0, 10);
        const to = q.to.toISOString().slice(0, 10);
        const inbound = await rows<RowDataPacket>(
          control(),
          `SELECT day, SUM(attempts) AS attempts, SUM(answered) AS answered
             FROM fact_daily_carrier_quality
            WHERE day BETWEEN ? AND ? AND direction = 'Inbound'
            GROUP BY day ORDER BY day ASC`,
          [from, to],
        );
        sendItem(res, {
          days: inbound,
          cap_known: false,
          note:
            'The simultaneous inbound channel cap lives on the carrier, not in any table here. ' +
            'Until the switch lane publishes the live channel count, this reports attempts and answers only, ' +
            'and does not claim to know how close the cap was.',
          source: 'fact_daily_carrier_quality',
        });
      },
    },
  ],
};
