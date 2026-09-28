// Call trace (pack H3). One call identifier, every source that holds part of it.
//
// The honest part is the "not found in X" answer. A source that has nothing for
// this call says so by name. A source that does not exist at all says that
// instead, and neither is reported as a zero.

import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { main } from '../../db/pool';
import { one, rows } from '../../db/query';
import { collate, tableExists } from '../rollups/pa8-common';
import { callByUuid } from './tenant-peek';

export interface TraceSource {
  source: string;
  state: 'found' | 'not_found' | 'absent' | 'unreadable';
  note: string;
  data: unknown;
}

export interface CallTrace {
  call_uuid: string;
  company_uuid: string | null;
  tenant_db: string | null;
  legs: { a_leg_uuid: string | null; b_leg_uuid: string | null; bridge_uuid: string | null };
  sources: TraceSource[];
  found_anywhere: boolean;
  data_as_of: string;
}

function absent(source: string, whose: string): TraceSource {
  return {
    source,
    state: 'absent',
    note: `${source} does not exist in this database. ${whose}`,
    data: null,
  };
}

function notFound(source: string): TraceSource {
  return { source, state: 'not_found', note: `not found in ${source}`, data: null };
}

/**
 * The tenant is found from the meter or from the company row, never by opening
 * all 83 and looking. If no company is named, nothing is opened at all.
 */
export async function traceCall(callUuid: string, companyUuid: string | null): Promise<CallTrace> {
  const mainDb = config().db.mainDatabase;
  const sources: TraceSource[] = [];
  let tenantDb: string | null = null;
  let resolvedCompany = companyUuid;
  let callHistoryId: number | null = null;

  // 1. usage_meter — the priced row, in the main database.
  if (await tableExists(mainDb, 'usage_meter')) {
    const meter = await one<RowDataPacket>(
      main(),
      `SELECT id, db_name, call_history_id, company_uuid, plan_uuid, start_stamp, direction,
              destination, iso2, dest_type, klass, billsec, billed_sec, minutes, rate,
              covered_min, would_charge, mode
         FROM usage_meter WHERE xml_cdr_uuid = ? LIMIT 1`,
      [callUuid],
    );
    if (meter === null) {
      sources.push(notFound('mycountrymobile_db.usage_meter'));
    } else {
      tenantDb = (meter['db_name'] as string | null) ?? null;
      callHistoryId = meter['call_history_id'] === null ? null : Number(meter['call_history_id']);
      resolvedCompany = resolvedCompany ?? ((meter['company_uuid'] as string | null) ?? null);
      sources.push({
        source: 'mycountrymobile_db.usage_meter',
        state: 'found',
        note: 'the priced row for this call',
        data: meter,
      });
    }
  } else {
    sources.push(absent('mycountrymobile_db.usage_meter', 'The metering lane owns it.'));
  }

  // 2. The company row, which names the tenant database.
  if (tenantDb === null && resolvedCompany !== null) {
    const company = await one<RowDataPacket>(
      main(),
      `SELECT uuid, name, db_name FROM companies WHERE ${collate('uuid')} = ${collate('?')}`,
      [resolvedCompany],
    );
    tenantDb = company === null ? null : ((company['db_name'] as string | null) ?? null);
  }

  // 3. The tenant call_history row, through the bounded pool.
  if (tenantDb === null) {
    sources.push({
      source: 'tenant call_history',
      state: 'not_found',
      note:
        'No company was named and no meter row pointed at one, so no tenant database was opened. ' +
        'Supply company_uuid to reach the switch record.',
      data: null,
    });
  } else {
    const peek = await callByUuid(tenantDb, callUuid);
    if (!peek.readable) {
      sources.push({
        source: `${tenantDb}.call_history`,
        state: 'unreadable',
        note: peek.note ?? 'the tenant read did not come back',
        data: null,
      });
    } else if (peek.data === null) {
      sources.push(notFound(`${tenantDb}.call_history`));
    } else {
      sources.push({
        source: `${tenantDb}.call_history`,
        state: 'found',
        note: 'the switch record',
        data: peek.data,
      });
      if (callHistoryId === null) callHistoryId = Number(peek.data.id);
    }
  }

  // 4. Carrier attribution — which carrier actually carried the leg.
  if (!(await tableExists(mainDb, 'call_carrier_attribution'))) {
    sources.push(
      absent(
        'mycountrymobile_db.call_carrier_attribution',
        'Lane PA-4 owns it. Until it lands, no call can be attributed to a carrier.',
      ),
    );
  } else if (tenantDb === null || callHistoryId === null) {
    sources.push({
      source: 'mycountrymobile_db.call_carrier_attribution',
      state: 'not_found',
      note: 'no tenant row identifier was resolved, so the attribution could not be looked up',
      data: null,
    });
  } else {
    const attribution = await one<RowDataPacket>(
      main(),
      `SELECT * FROM call_carrier_attribution WHERE db_name = ? AND call_history_id = ?`,
      [tenantDb, callHistoryId],
    );
    sources.push(
      attribution === null
        ? notFound('mycountrymobile_db.call_carrier_attribution')
        : {
            source: 'mycountrymobile_db.call_carrier_attribution',
            state: 'found',
            note: 'the carrier that carried the leg',
            data: attribution,
          },
    );
  }

  // 5. The rating snapshot — the evidence behind the price.
  if (!(await tableExists(mainDb, 'usage_meter_rating_snapshots'))) {
    sources.push(absent('mycountrymobile_db.usage_meter_rating_snapshots', 'The metering lane owns it.'));
  } else if (tenantDb === null || callHistoryId === null) {
    sources.push(notFound('mycountrymobile_db.usage_meter_rating_snapshots'));
  } else {
    const snapshot = await one<RowDataPacket>(
      main(),
      'SELECT * FROM usage_meter_rating_snapshots WHERE db_name = ? AND call_history_id = ? LIMIT 1',
      [tenantDb, callHistoryId],
    ).catch(() => null);
    sources.push(
      snapshot === null
        ? notFound('mycountrymobile_db.usage_meter_rating_snapshots')
        : {
            source: 'mycountrymobile_db.usage_meter_rating_snapshots',
            state: 'found',
            note: 'the tamper-evident record of the rate used',
            data: snapshot,
          },
    );
  }

  // 6. An admission refusal, if the switch lane records one.
  const refusalTable = (await tableExists(mainDb, 'call_admission_refusal'))
    ? 'call_admission_refusal'
    : (await tableExists(mainDb, 'admission_refusal'))
      ? 'admission_refusal'
      : null;
  if (refusalTable === null) {
    sources.push(
      absent(
        'mycountrymobile_db.call_admission_refusal',
        'Lane PA-3 owns the switch refusal log. Until it lands, a refused call leaves no row here.',
      ),
    );
  } else {
    const refusals = await rows<RowDataPacket>(
      main(),
      `SELECT * FROM \`${refusalTable}\` WHERE call_uuid = ? ORDER BY id DESC LIMIT 5`,
      [callUuid],
    ).catch(() => []);
    sources.push(
      refusals.length === 0
        ? notFound(`mycountrymobile_db.${refusalTable}`)
        : {
            source: `mycountrymobile_db.${refusalTable}`,
            state: 'found',
            note: 'the switch refused this call and said why',
            data: refusals,
          },
    );
  }

  const switchRow = sources.find((s) => s.source.endsWith('.call_history') && s.state === 'found');
  const row = (switchRow?.data ?? null) as RowDataPacket | null;

  return {
    call_uuid: callUuid,
    company_uuid: resolvedCompany,
    tenant_db: tenantDb,
    legs: {
      a_leg_uuid: callUuid,
      b_leg_uuid: row === null ? null : ((row['bridge_uuid'] as string | null) ?? null),
      bridge_uuid: row === null ? null : ((row['bridge_uuid'] as string | null) ?? null),
    },
    sources,
    found_anywhere: sources.some((s) => s.state === 'found'),
    data_as_of: new Date().toISOString(),
  };
}
