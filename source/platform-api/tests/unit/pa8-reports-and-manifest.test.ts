// CSV rendering, the schedule clock, and the tenant manifest.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { csvCell, csvRow, renderCsv } from '../../src/modules/reports/csv';
import { nextRunAt, windowFor } from '../../src/modules/reports/schedules';
import {
  EXPECTED_COLUMNS,
  EXPECTED_TABLES,
  MIGRATION_ORDER,
  MINIMUM_WIDTHS,
  earliestMigration,
} from '../../src/modules/provisioning/manifest';
import { canonicalJson, parseJson, toMicros, fromMicros, isoDay } from '../../src/modules/rollups/pa8-common';

describe('CSV cells', () => {
  it('quotes a value containing a comma, a quote or a newline', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hello"'), '"say ""hello"""');
    assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
  });

  it('leaves a plain value alone', () => {
    assert.equal(csvCell('DOMESTIC'), 'DOMESTIC');
    assert.equal(csvCell(42), '42');
  });

  it('empties a null rather than printing the word', () => {
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
  });

  it('defuses a value a spreadsheet would execute', () => {
    assert.equal(csvCell('=1+1'), "'=1+1");
    assert.equal(csvCell('+SUM(A1)'), "'+SUM(A1)");
    assert.equal(csvCell('-2'), "'-2");
    assert.equal(csvCell('@import'), "'@import");
  });

  it('writes a date as an unambiguous timestamp', () => {
    assert.equal(csvCell(new Date('2026-09-20T12:00:00.000Z')), '2026-09-20T12:00:00.000Z');
  });

  it('ends every row with CRLF', () => {
    assert.equal(csvRow(['a', 'b']), 'a,b\r\n');
  });
});

describe('a rendered report says where it came from', () => {
  it('puts the provenance above the header', () => {
    const csv = renderCsv(['day', 'calls'], [{ day: '2026-09-20', calls: 3 }], {
      report: 'company_usage',
      source: 'fact_daily_company_usage',
      data_as_of: '2026-09-20T12:00:00.000Z',
    });
    const lines = csv.split('\r\n');
    assert.equal(lines[0], '# report: company_usage');
    assert.equal(lines[1], '# source: fact_daily_company_usage');
    assert.equal(lines[2], '# data_as_of: 2026-09-20T12:00:00.000Z');
    assert.equal(lines[3], 'day,calls');
    assert.equal(lines[4], '2026-09-20,3');
  });

  it('renders a header even when there are no rows, so an empty report is still readable', () => {
    assert.equal(renderCsv(['day'], []), 'day\r\n');
  });
});

describe('the schedule clock', () => {
  const daily = { cadence: 'daily' as const, hour_utc: 6, day_of_week: null, day_of_month: null };

  it('moves a daily schedule to the next occurrence of its hour', () => {
    const next = nextRunAt(daily, new Date('2026-09-20T07:00:00.000Z'));
    assert.equal(next.toISOString(), '2026-09-21T06:00:00.000Z');
  });

  it('does not schedule a run in the past', () => {
    const after = new Date('2026-09-20T05:00:00.000Z');
    assert.ok(nextRunAt(daily, after).getTime() > after.getTime());
  });

  it('lands a weekly schedule on the asked-for weekday', () => {
    const next = nextRunAt(
      { cadence: 'weekly', hour_utc: 6, day_of_week: 1, day_of_month: null },
      new Date('2026-09-20T07:00:00.000Z'),
    );
    assert.equal(next.getUTCDay(), 1);
    assert.equal(next.getUTCHours(), 6);
  });

  it('lands a monthly schedule on the asked-for day of the month', () => {
    const next = nextRunAt(
      { cadence: 'monthly', hour_utc: 3, day_of_week: null, day_of_month: 5 },
      new Date('2026-09-20T07:00:00.000Z'),
    );
    assert.equal(next.getUTCDate(), 5);
    assert.equal(next.getUTCHours(), 3);
  });
});

describe('the window a scheduled run covers', () => {
  const now = new Date('2026-09-20T06:00:00.000Z');

  it('a daily run covers yesterday, not today, because today is not finished', () => {
    assert.deepEqual(windowFor('daily', now), { from: '2026-09-19', to: '2026-09-19' });
  });

  it('a weekly run covers seven finished days', () => {
    assert.deepEqual(windowFor('weekly', now), { from: '2026-09-13', to: '2026-09-19' });
  });

  it('a monthly run covers thirty finished days', () => {
    assert.deepEqual(windowFor('monthly', now), { from: '2026-08-21', to: '2026-09-19' });
  });
});

describe('the tenant manifest', () => {
  it('names a migration for every table and column it expects', () => {
    for (const spec of [...EXPECTED_TABLES, ...EXPECTED_COLUMNS, ...MINIMUM_WIDTHS]) {
      assert.match(spec.migration, /^\d{14}-/, `${JSON.stringify(spec)} has no migration name`);
    }
  });

  it('names the earliest migration whose result is missing, not the newest', () => {
    const earliest = earliestMigration([
      '20260915000000-call-history-ingest-columns',
      '20241206080341-create-call_history-table',
    ]);
    assert.equal(earliest, '20241206080341-create-call_history-table');
  });

  it('answers nothing when nothing is missing', () => {
    assert.equal(earliestMigration([]), null);
  });

  it('keeps the migration order sorted, which is what makes earliest meaningful', () => {
    const sorted = [...MIGRATION_ORDER].sort();
    assert.deepEqual([...MIGRATION_ORDER], sorted);
  });

  it('expects the six ingest columns whose absence stalled call history on 15 September', () => {
    const columns = EXPECTED_COLUMNS.filter(
      (c) => c.migration === '20260915000000-call-history-ingest-columns',
    ).map((c) => c.column);
    assert.deepEqual(columns.sort(), [
      'jitter_ms',
      'mos',
      'packet_loss_pct',
      'quality_percentage',
      'rtp_packets',
      'vm_target_extension',
    ]);
  });

  it('knows the three columns that are too narrow in a tenant born from the base migration', () => {
    assert.deepEqual(
      MINIMUM_WIDTHS.map((c) => `${c.column}:${c.minLength ?? 0}`).sort(),
      ['caller_id_number:100', 'display_caller_number:100', 'hangup_cause:30'],
    );
  });
});

describe('shared helpers', () => {
  it('canonical JSON sorts keys, so the same content always stores the same', () => {
    assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
    assert.equal(canonicalJson({ a: { d: 1, c: 2 } }), '{"a":{"c":2,"d":1}}');
  });

  it('parseJson gives the fallback rather than throwing on rubbish', () => {
    assert.deepEqual(parseJson<Record<string, number>>('not json', {}), {});
    assert.deepEqual(parseJson<number[]>(null, []), []);
    assert.deepEqual(parseJson<number[]>('[1,2]', []), [1, 2]);
  });

  it('micros are integers, both ways, and never a float in a column', () => {
    assert.equal(toMicros('0.0040'), 4000);
    assert.equal(toMicros(1.5), 1_500_000);
    assert.equal(toMicros(null), 0);
    assert.equal(toMicros('not a number'), 0);
    assert.equal(fromMicros(1_500_000), 1.5);
    assert.ok(Number.isInteger(toMicros('12.3456789')));
  });

  it('a day is a day, whatever it arrives as', () => {
    assert.equal(isoDay(new Date('2026-09-20T23:30:00.000Z')), '2026-09-20');
    assert.equal(isoDay('2026-09-20'), '2026-09-20');
  });
});
