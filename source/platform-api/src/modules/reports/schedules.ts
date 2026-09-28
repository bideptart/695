// Scheduled report definitions and the tick that renders them.
//
// The tick renders into report_outbox and stops. NOTHING here sends an email.
// report_outbox.delivered_at is always NULL, and it stays that way until
// somebody builds delivery on purpose.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { exec, rows } from '../../db/query';
import { canonicalJson, parseJson } from '../rollups/pa8-common';
import { renderCsv } from './csv';
import { getReport, type ReportParams } from './definitions';

export interface ScheduleRow extends RowDataPacket {
  uuid: string;
  name: string;
  report_key: string;
  params: string | null;
  cadence: 'daily' | 'weekly' | 'monthly';
  hour_utc: number;
  day_of_week: number | null;
  day_of_month: number | null;
  format: 'csv' | 'json';
  recipients: string | null;
  enabled: number;
  last_run_at: Date | null;
  next_run_at: Date | null;
}

/** When a schedule with this cadence next comes due after `after`. */
export function nextRunAt(schedule: {
  cadence: 'daily' | 'weekly' | 'monthly';
  hour_utc: number;
  day_of_week: number | null;
  day_of_month: number | null;
}, after: Date): Date {
  const next = new Date(after.getTime());
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(schedule.hour_utc);
  if (next.getTime() <= after.getTime()) next.setUTCDate(next.getUTCDate() + 1);

  if (schedule.cadence === 'daily') return next;

  if (schedule.cadence === 'weekly') {
    const want = schedule.day_of_week ?? 1;
    for (let i = 0; i < 8; i += 1) {
      const iso = next.getUTCDay() === 0 ? 7 : next.getUTCDay();
      if (iso === want) return next;
      next.setUTCDate(next.getUTCDate() + 1);
    }
    return next;
  }

  const want = schedule.day_of_month ?? 1;
  for (let i = 0; i < 70; i += 1) {
    if (next.getUTCDate() === want) return next;
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

/** The window a run covers: yesterday for daily, the last 7 or 30 days otherwise. */
export function windowFor(cadence: 'daily' | 'weekly' | 'monthly', now: Date): { from: string; to: string } {
  const to = new Date(now.getTime());
  to.setUTCDate(to.getUTCDate() - 1);
  const from = new Date(to.getTime());
  if (cadence === 'weekly') from.setUTCDate(from.getUTCDate() - 6);
  if (cadence === 'monthly') from.setUTCDate(from.getUTCDate() - 29);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

export interface TickResult {
  examined: number;
  rendered: number;
  failed: number;
  outboxUuids: string[];
  delivered: 0;
  note: string;
}

/** Renders every schedule that is due. Injectable clock so a test can drive it. */
export async function runScheduleTick(now: Date = new Date()): Promise<TickResult> {
  const due = await rows<ScheduleRow>(
    control(),
    `SELECT * FROM report_schedule
      WHERE enabled = 1 AND (next_run_at IS NULL OR next_run_at <= ?)
      ORDER BY uuid ASC`,
    [now],
  );

  let rendered = 0;
  let failed = 0;
  const outboxUuids: string[] = [];

  for (const schedule of due) {
    const outboxUuid = randomUUID();
    const definition = getReport(schedule.report_key);
    const stored = parseJson<Partial<ReportParams>>(schedule.params, {});
    const window = windowFor(schedule.cadence, now);
    const params: ReportParams = {
      from: stored.from ?? window.from,
      to: stored.to ?? window.to,
      company_uuid: stored.company_uuid,
      limit: stored.limit,
      source: stored.source,
    };

    if (definition === null) {
      await exec(
        control(),
        `INSERT INTO report_outbox (uuid, schedule_uuid, report_key, format, row_count, status, error)
         VALUES (?,?,?,?,0,'failed',?)`,
        [outboxUuid, schedule.uuid, schedule.report_key, schedule.format, 'no such report'],
      );
      failed += 1;
      outboxUuids.push(outboxUuid);
    } else {
      try {
        const result = await definition.run(params);
        const body =
          schedule.format === 'csv'
            ? renderCsv(result.columns, result.data, {
                report: definition.key,
                source: result.source,
                data_as_of: result.data_as_of ?? 'unknown',
                period: `${params.from} to ${params.to}`,
                available: result.available,
              })
            : canonicalJson({
                report: definition.key,
                source: result.source,
                available: result.available,
                reason: result.reason,
                data_as_of: result.data_as_of,
                data: result.data,
              });
        await exec(
          control(),
          `INSERT INTO report_outbox
             (uuid, schedule_uuid, report_key, format, data_as_of, row_count, body, status)
           VALUES (?,?,?,?,?,?,?, 'rendered')`,
          [
            outboxUuid,
            schedule.uuid,
            definition.key,
            schedule.format,
            result.data_as_of === null ? null : new Date(result.data_as_of),
            result.data.length,
            body,
          ],
        );
        rendered += 1;
        outboxUuids.push(outboxUuid);
      } catch (err) {
        await exec(
          control(),
          `INSERT INTO report_outbox (uuid, schedule_uuid, report_key, format, row_count, status, error)
           VALUES (?,?,?,?,0,'failed',?)`,
          [
            outboxUuid,
            schedule.uuid,
            schedule.report_key,
            schedule.format,
            (err instanceof Error ? err.message : String(err)).slice(0, 500),
          ],
        );
        failed += 1;
        outboxUuids.push(outboxUuid);
      }
    }

    await exec(
      control(),
      'UPDATE report_schedule SET last_run_at = ?, next_run_at = ? WHERE uuid = ?',
      [now, nextRunAt(schedule, now), schedule.uuid],
    );
  }

  return {
    examined: due.length,
    rendered,
    failed,
    outboxUuids,
    delivered: 0,
    note: 'Rendered into report_outbox. Nothing in this service delivers a report to anybody.',
  };
}
